<script lang="ts">
  // Taking photos with a webcam (or a tablet's camera) straight into the checklist.
  // Space or the round button takes a photo; several can be taken, then "Add".
  import { untrack } from 'svelte';
  import { app } from './app.svelte';
  import Icon from './Icon.svelte';

  const req = app.camera!;
  const line = app.find(req.id);
  let video: HTMLVideoElement | undefined = $state();
  let stream: MediaStream | null = null;
  let cams = $state<MediaDeviceInfo[]>([]);
  let cam = $state(localStorage.getItem('btb.cam') ?? '');
  let error = $state('');
  let shots = $state<{ blob: Blob; url: string }[]>([]);
  let flash = $state(false);
  let busy = $state(false);

  async function start() {
    stop();
    error = '';
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { ...(cam ? { deviceId: { exact: cam } } : {}), width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false,
      });
      if (video) { video.srcObject = stream; await video.play().catch(() => {}); }
      cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      const now = stream.getVideoTracks()[0]?.getSettings().deviceId;
      if (now && !cam) cam = now;
    } catch (e) {
      const n = (e as DOMException)?.name;
      error = n === 'NotAllowedError' ? 'The camera was not allowed. Allow it when Windows or the app asks, then try again.'
        : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'No camera was found. Plug one in, then try again.'
        : n === 'NotReadableError' ? 'The camera is busy in another program. Close it there, then try again.'
        : `The camera could not start: ${e}`;
    }
  }
  function stop() { stream?.getTracks().forEach((t) => t.stop()); stream = null; }
  // Not tracked: start() sets `cam` itself, which would start the camera a second time and lose a photo taken just then.
  $effect(() => { if (video) untrack(start); return stop; });
  $effect(() => () => shots.forEach((s) => URL.revokeObjectURL(s.url)));

  function pickCam(id: string) { cam = id; localStorage.setItem('btb.cam', id); start(); }

  async function shoot() {
    if (!video || !video.videoWidth || busy) return;
    const c = document.createElement('canvas');
    c.width = video.videoWidth; c.height = video.videoHeight;
    c.getContext('2d')!.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
    if (!blob) return;
    shots = [...shots, { blob, url: URL.createObjectURL(blob) }];
    flash = true;
    setTimeout(() => (flash = false), 140);
  }
  function drop(i: number) { URL.revokeObjectURL(shots[i].url); shots = shots.filter((_, k) => k !== i); }
  const close = () => { stop(); app.camera = null; };
  async function add() {
    busy = true;
    const b = shots.map((s) => s.blob);
    close();
    await app.addCameraShots(req.id, req.kind, b);
  }
  function key(e: KeyboardEvent) {
    if (app.ask) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === ' ' || e.key === 'Enter') {
      if ((e.target as HTMLElement).closest('select')) return;
      e.preventDefault();
      if (e.key === ' ') shoot(); else if (shots.length) add();
    }
  }
</script>

<svelte:window onkeydown={key} />

<div class="scrim" role="presentation">
  <div class="dlg" role="dialog" aria-modal="true" aria-label="Camera">
    <header>
      <h2><Icon name="camera" size={18} />{req.kind === 'wp' ? 'Work photos' : 'Pictures'} from the camera</h2>
      <span class="ln muted">{line?.item.text || 'Untitled'}</span>
      {#if cams.length > 1}
        <select class="input" value={cam} onchange={(e) => pickCam(e.currentTarget.value)} aria-label="Camera">
          {#each cams as c, i (c.deviceId)}<option value={c.deviceId}>{c.label || `Camera ${i + 1}`}</option>{/each}
        </select>
      {/if}
      <button class="btn ghost" aria-label="Close" onclick={close}><Icon name="x" /></button>
    </header>
    <div class="stage" class:flash>
      <!-- svelte-ignore a11y_media_has_caption -->
      <video bind:this={video} playsinline muted></video>
      {#if error}<div class="err"><p>{error}</p><button class="btn" onclick={start}>Try again</button></div>{/if}
      <button class="shutter" onclick={shoot} disabled={!!error} aria-label="Take a photo (Space)" title="Take a photo (Space)"></button>
    </div>
    <footer>
      <div class="shots">
        {#each shots as s, i (s.url)}
          <span class="shot"><img src={s.url} alt="Photo {i + 1}" /><button aria-label="Remove photo {i + 1}" onclick={() => drop(i)}><Icon name="x" size={12} /></button></span>
        {:else}
          <span class="muted hint">Space or the round button takes a photo. Take as many as you need.</span>
        {/each}
      </div>
      <button class="btn" onclick={close}>Cancel</button>
      <button class="btn primary" onclick={add} disabled={!shots.length || busy}>Add {shots.length || ''} photo{shots.length === 1 ? '' : 's'}</button>
    </footer>
  </div>
</div>

<style>
  .scrim { z-index: 90; }
  .dlg { width: min(1100px, 96vw); height: min(820px, 92vh); display: flex; flex-direction: column; overflow: hidden; }
  header { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--rule); }
  h2 { font-size: 18px; display: flex; align-items: center; gap: 8px; white-space: nowrap; }
  .ln { margin-right: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13.5px; }
  header select { width: auto; max-width: 260px; }
  .stage { position: relative; flex: 1; min-height: 0; background: #000; display: grid; place-items: center; }
  .stage::after { content: ''; position: absolute; inset: 0; background: #fff; opacity: 0; pointer-events: none; transition: opacity 0.14s; }
  .stage.flash::after { opacity: 0.6; transition: none; }
  video { max-width: 100%; max-height: 100%; }
  .err { position: absolute; inset: 0; display: grid; place-content: center; gap: 12px; text-align: center; color: #eee; padding: 24px; }
  .err .btn { justify-self: center; }
  .shutter { position: absolute; bottom: 18px; left: 50%; translate: -50% 0; width: 68px; height: 68px; border-radius: 50%; border: 4px solid #fff; background: rgb(255 255 255 / 0.25); box-shadow: 0 2px 12px rgb(0 0 0 / 0.5); }
  .shutter:hover { background: rgb(255 255 255 / 0.45); }
  .shutter:active { scale: 0.94; }
  .shutter:disabled { opacity: 0.3; }
  footer { display: flex; align-items: center; gap: 8px; padding: 10px 16px; border-top: 1px solid var(--rule); }
  .shots { flex: 1; display: flex; gap: 8px; overflow-x: auto; min-height: 56px; align-items: center; }
  .shot { position: relative; flex: none; }
  .shot img { height: 56px; border-radius: 4px; display: block; }
  .shot button { position: absolute; top: 2px; right: 2px; width: 20px; height: 20px; border-radius: 50%; border: 0; background: rgb(0 0 0 / 0.65); color: #fff; display: grid; place-items: center; padding: 0; }
  .hint { font-size: 13px; }
</style>
