<script lang="ts">
  // The video player (top bar > Video): the checklist's videos, a player with a time bar, and clips:
  // Select Timestamps, then Assign to… puts that part on a step, copied in ("Install selection") or played
  // straight from the video ("Call to timestamps").
  import { open as pickFiles } from './pick';
  import { app } from './app.svelte';
  import { api } from './api';
  import { uid, type Item, type Video } from './model';
  import { fmtT, parseT, mb, videoUrl, VIDEO_EXT, QUALITIES, sizeFor, cutClip, clipType, type Quality } from './video';
  import StepPicker from './StepPicker.svelte';
  import Icon from './Icon.svelte';

  const videos = $derived(app.doc?.videos ?? []);
  let curId = $state(app.doc?.videos?.[0]?.id ?? '');
  const cur = $derived(videos.find((v) => v.id === curId) ?? null);
  $effect(() => { if (!cur && videos.length) curId = videos[0].id; });

  let el: HTMLVideoElement | undefined = $state();
  let time = $state(0), dur = $state(0), paused = $state(true), rate = $state(1);
  let broken = $state('');
  let selecting = $state(false);
  let a = $state(0), b = $state(0);
  let playSel = false;
  let finding = false; // reading to the end to learn the length
  $effect(() => { void curId; finding = false; time = 0; dur = 0; selecting = false; broken = ''; });

  const pct = (t: number) => (dur ? Math.max(0, Math.min(100, (t / dur) * 100)) : 0);
  const close = () => { el?.pause(); app.videoOpen = false; };

  // ---------- adding videos ----------
  let adding = $state<{ path: string; name: string; size: number } | null>(null);
  let busy = $state('');
  async function addVideo(given?: string) {
    let path = given;
    if (!path) {
      const f = await pickFiles({ multiple: false, title: 'Add a video', filters: [{ name: 'Videos', extensions: VIDEO_EXT }] });
      if (!f) return;
      path = f as string;
    }
    try {
      const size = await api.fileSize(path);
      adding = { path, name: path.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, ''), size };
    } catch (e) { app.fail(e); }
  }
  // A video picked on a line's Pictures tab comes here to be added.
  $effect(() => { const p = app.videoAdd; if (p) { app.videoAdd = null; addVideo(p); } });

  async function addAs(copy: boolean) {
    const ad = adding!;
    adding = null;
    const ext = ad.path.split('.').pop()?.toLowerCase() ?? '';
    const mime = ['webm', 'mkv'].includes(ext) ? 'video/webm' : ext === 'ogv' ? 'video/ogg' : 'video/mp4';
    let v: Video;
    if (copy) {
      busy = `Copying “${ad.name}” into the checklist…`;
      try { const info = await api.addVideo(ad.path); v = { id: info.id, name: ad.name, size: info.size, mime }; }
      catch (e) { busy = ''; app.fail(e); return; }
      busy = '';
    } else v = { id: uid(), name: ad.name, size: ad.size, mime, path: ad.path };
    app.umark();
    app.doc!.videos = [...(app.doc!.videos ?? []), v];
    app.touch();
    curId = v.id;
    app.say(copy ? `“${v.name}” copied into the checklist.` : `“${v.name}” linked.`);
  }

  async function removeVideo(v: Video) {
    const d = app.doc!;
    let n = 0;
    const walk = (i: Item) => { n += i.media.filter((m) => m.vid === v.id).length; i.steps.forEach(walk); };
    d.sections.forEach((s) => s.items.forEach(walk));
    const more = n ? `\n${n} clip${n === 1 ? '' : 's'} on steps play${n === 1 ? 's' : ''} from it and will be taken off too. Installed clips stay.` : '';
    if (!(await app.confirm(`Remove “${v.name}” from this checklist?`, (v.path ? 'The video file itself stays where it is.' : 'Its copy in the checklist file is removed.') + more, 'Remove', true))) return;
    app.umark();
    const strip = (i: Item) => { i.media = i.media.filter((m) => m.vid !== v.id); i.steps.forEach(strip); };
    d.sections.forEach((s) => s.items.forEach(strip));
    d.videos = d.videos.filter((x) => x.id !== v.id);
    app.touch();
  }

  // ---------- playing ----------
  function toggle() {
    if (!el) return;
    if (el.paused) el.play().catch((e) => app.fail(e)); else el.pause();
  }
  /** Some videos (recorded in a browser) do not say how long they are until they are read to the end. */
  function gotLength() {
    if (!el) return;
    if (Number.isFinite(el.duration)) measured(el.duration);
    else if (el.duration === Infinity && !finding) { finding = true; el.currentTime = 1e9; } // NaN: nothing loaded yet
  }
  function measured(d: number) {
    dur = d;
    if (finding) { finding = false; el!.currentTime = 0; }
  }
  function seek(t: number) {
    if (!el || !dur) return;
    el.currentTime = Math.max(0, Math.min(dur, t));
    time = el.currentTime;
  }
  function onTime() {
    if (!el) return;
    if (finding) { if (!el.seeking) measured(Number.isFinite(el.duration) ? el.duration : el.currentTime); return; }
    time = el.currentTime;
    if (playSel && time >= b) { el.pause(); playSel = false; }
  }
  function playSelection() {
    if (!el) return;
    playSel = true;
    el.currentTime = a;
    el.play().catch((e) => app.fail(e));
  }
  function startSelecting() {
    selecting = !selecting;
    if (selecting) {
      // Start around where the video is.
      a = Math.max(0, Math.min(time, dur - 1));
      b = Math.min(dur, a + Math.min(10, dur / 4 || 10));
    }
  }

  // ---------- the time bar ----------
  let barEl: HTMLDivElement | undefined = $state();
  let dragging: 'seek' | 'a' | 'b' | null = null;
  const tAt = (x: number) => { const r = barEl!.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)) * dur; };
  function barDown(e: PointerEvent, what: 'seek' | 'a' | 'b' = 'seek') {
    if (!barEl || !dur || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragging = what;
    barEl.setPointerCapture(e.pointerId);
    if (what === 'seek') seek(tAt(e.clientX));
  }
  function barMove(e: PointerEvent) {
    if (!dragging) return;
    const t = tAt(e.clientX);
    if (dragging === 'seek') seek(t);
    else if (dragging === 'a') { a = Math.min(t, b - 0.1); seek(a); }
    else { b = Math.max(t, a + 0.1); seek(b); }
  }

  function setBox(which: 'a' | 'b', v: string, input: HTMLInputElement) {
    const t = parseT(v);
    if (t == null) { input.value = fmtT(which === 'a' ? a : b); app.say('Type a time like 1:23.5, 0:45 or 83.'); return; }
    const c = Math.max(0, Math.min(dur, t));
    if (which === 'a') a = Math.min(c, b - 0.1); else b = Math.max(c, a + 0.1);
    input.value = fmtT(which === 'a' ? a : b);
  }

  // ---------- assigning ----------
  let assignHow = $state(false);
  let picker = $state<'install' | 'call' | null>(null);
  let making = $state<{ step: string } | null>(null);
  const startStep = $derived(app.lastClipStep ?? app.sel);
  const span = $derived(`${fmtT(a)}–${fmtT(b)}`);

  function itemOf(id: string) { return app.find(id)?.item ?? null; }
  function picked(id: string) {
    const how = picker;
    picker = null;
    app.lastClipStep = id;
    if (how === 'call') {
      const it = itemOf(id);
      if (!it || !cur) return;
      app.umark();
      it.media.push({ id: uid(), name: `${cur.name} ${span}`, mime: cur.mime ?? 'video/mp4', cap: '', kind: 'video', vid: cur.id, t0: +a.toFixed(2), t1: +b.toFixed(2) });
      app.touch();
      app.say(`Clip ${span} added to “${it.text}”.`);
    } else making = { step: id };
  }

  // ---------- making an installed clip ----------
  let mkEl: HTMLVideoElement | undefined = $state();
  let sound = $state(true);
  let made = $state<{ q: Quality; blob: Blob; w: number; h: number }[]>([]);
  let choice = $state<Quality['key']>('medium');
  let progress = $state(-1); // seconds made, -1 before starting
  let stop = { now: false };
  const kinds = $derived.by(() => {
    // Only the sizes that differ (a 720p video has no separate Medium).
    const W = mkEl?.videoWidth || 1920, H = mkEl?.videoHeight || 1080;
    const seen = new Set<string>();
    return QUALITIES.filter((q) => { const s = sizeFor(q, W, H); const k = `${s.w}x${s.h}`; if (seen.has(k)) return false; seen.add(k); return true; });
  });
  async function make() {
    if (!mkEl || !cur) return;
    made = [];
    stop = { now: false };
    progress = 0;
    try {
      const qs = kinds;
      const blobs = await cutClip(mkEl, a, b, qs, sound, (s) => (progress = s), stop);
      if (stop.now) { progress = -1; return; }
      made = qs.map((q, i) => ({ q, blob: blobs[i], ...sizeFor(q, mkEl!.videoWidth, mkEl!.videoHeight) }));
      if (!made.some((m) => m.q.key === choice)) choice = made[0].q.key;
    } catch (e) { app.fail(e); progress = -1; }
  }
  async function install() {
    const m = made.find((x) => x.q.key === choice);
    const it = making && itemOf(making.step);
    if (!m || !it || !cur) return;
    busy = 'Adding the clip…';
    try {
      const ext = m.blob.type.includes('mp4') ? 'mp4' : 'webm';
      const name = `${cur.name} ${span}.${ext}`.replace(/:/g, '.');
      const info = await api.addMediaData(name, m.blob.type || clipType().split(';')[0], new Uint8Array(await m.blob.arrayBuffer()));
      app.umark();
      it.media.push({ id: info.id, name, mime: info.mime, cap: '', kind: 'video' });
      app.touch();
      app.say(`Clip ${span} installed on “${it.text}” (${mb(info.size)}).`);
      closeMaking();
    } catch (e) { app.fail(e); }
    busy = '';
  }
  function closeMaking() { stop.now = true; making = null; made = []; progress = -1; }

  function key(e: KeyboardEvent) {
    if (app.ask || picker || app.settingsOpen) return;
    const t = e.target as HTMLElement;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (t.closest?.('input')) { t.blur(); return; }
      if (making) { closeMaking(); return; }
      if (adding) { adding = null; return; }
      if (assignHow) { assignHow = false; return; }
      close();
      return;
    }
    if (making || adding || assignHow || t.closest?.('input,select,textarea') || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === ' ' || e.key === 'k') { e.preventDefault(); toggle(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); seek(time + (e.shiftKey ? 1 : 5)); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); seek(time - (e.shiftKey ? 1 : 5)); }
    else if (selecting && e.key.toLowerCase() === 'i') { a = Math.min(time, b - 0.1); }
    else if (selecting && e.key.toLowerCase() === 'o') { b = Math.max(time, a + 0.1); }
  }
</script>

<svelte:window onkeydown={key} />

<div class="screen">
  <header class="top">
    <button class="back" onclick={close} title="Back to the checklist (Esc)"><Icon name="back" size={16} />Return</button>
    <div class="ttl"><b>{app.doc?.name}</b><span>Videos</span></div>
    <span class="sp"></span>
    <button class="tool cog" onclick={() => (app.settingsOpen = true)} title="Settings" aria-label="Settings"><Icon name="gear" size={24} stroke={1.75} /></button>
  </header>

  <div class="cols">
    <aside class="left">
      <div class="h">Videos in this checklist</div>
      {#each videos as v (v.id)}
        <div class="vid" class:on={v.id === curId}>
          <button class="vn" onclick={() => (curId = v.id)} title={v.path ?? v.name}>
            <span class="nm">{v.name}</span>
            <span class="sub">{v.path ? 'linked' : 'in the file'} · {mb(v.size)}</span>
          </button>
          <button class="vx" onclick={() => removeVideo(v)} title="Remove from this checklist" aria-label="Remove {v.name}"><Icon name="x" size={15} /></button>
        </div>
      {:else}
        <p class="muted note">No videos yet.</p>
      {/each}
      <button class="btn sm addv" onclick={() => addVideo()}><Icon name="plus" size={14} />Add video…</button>
      <p class="muted note">Plays <b>MP4</b> and <b>WebM</b> videos, and most <b>MOV</b> files from phones and cameras. Other kinds (AVI, WMV, MPG, many MKV files, iPhone videos saved as “High Efficiency”) usually need converting to MP4 first, for example with the free program HandBrake.</p>
      <p class="muted note">Select Timestamps, then <b>Assign to…</b> to put that part of the video on a step.</p>
      <p class="muted note keys">Space play / pause · ←/→ 5 s (Shift: 1 s) · I / O set start / end</p>
    </aside>

    <main class="mid">
      <div class="stage">
        {#if cur}
          <!-- svelte-ignore a11y_media_has_caption -->
          {#key cur.id}
            <video bind:this={el} src={videoUrl(cur)} preload="auto" playsinline bind:paused bind:playbackRate={rate}
              onloadedmetadata={gotLength} ondurationchange={gotLength} ontimeupdate={onTime} onclick={toggle}
              onerror={() => (broken = cur?.path ? 'This video cannot be played. It may have been moved or renamed, or it is a kind this player cannot read (convert it to MP4).' : 'This video cannot be played: it is a kind this player cannot read. Convert it to MP4 and add it again.')}></video>
          {/key}
          {#if broken}<div class="broken"><Icon name="video" size={26} /><p>{broken}</p></div>{/if}
        {:else}
          <div class="broken"><Icon name="video" size={30} /><p>No video yet.</p><button class="btn primary" onclick={() => addVideo()}><Icon name="plus" size={16} />Add a video</button></div>
        {/if}
      </div>

      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="bar" class:off={!dur} bind:this={barEl} onpointerdown={(e) => barDown(e)} onpointermove={barMove} onpointerup={() => (dragging = null)} onpointercancel={() => (dragging = null)}>
        <div class="track"></div>
        <div class="played" style:width="{pct(time)}%"></div>
        {#if selecting}
          <div class="selr" style:left="{pct(a)}%" style:width="{pct(b) - pct(a)}%"></div>
          <button class="hdl" style:left="{pct(a)}%" aria-label="Start of the selection" onpointerdown={(e) => barDown(e, 'a')}></button>
          <button class="hdl" style:left="{pct(b)}%" aria-label="End of the selection" onpointerdown={(e) => barDown(e, 'b')}></button>
        {/if}
        <div class="head" style:left="{pct(time)}%"></div>
      </div>

      <div class="ctl">
        <button class="btn" onclick={toggle} disabled={!dur}><Icon name={paused ? 'play' : 'pause'} size={15} />{paused ? 'Play' : 'Pause'}</button>
        <button class="btn" onclick={() => seek(time - 5)} disabled={!dur}>−5 s</button>
        <button class="btn" onclick={() => seek(time + 5)} disabled={!dur}>+5 s</button>
        <span class="tm">{fmtT(time)} / {fmtT(dur)}</span>
        <select class="input speed" bind:value={rate} aria-label="Speed">
          {#each [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as r (r)}<option value={r}>{r}×</option>{/each}
        </select>
        <span class="sp"></span>
        <button class="btn selbtn" class:on={selecting} onclick={startSelecting} disabled={!dur}>{selecting ? 'Stop selecting' : 'Select Timestamps'}</button>
      </div>
      {#if selecting}
        <div class="ctl">
          <label class="tb"><span>Start</span><input class="input" value={fmtT(a)} onchange={(e) => setBox('a', e.currentTarget.value, e.currentTarget)} /></label>
          <label class="tb"><span>End</span><input class="input" value={fmtT(b)} onchange={(e) => setBox('b', e.currentTarget.value, e.currentTarget)} /></label>
          <span class="muted len">Length {fmtT(b - a)}</span>
          <button class="btn" onclick={playSelection}><Icon name="play" size={14} />Play selection</button>
          <span class="sp"></span>
          <button class="btn primary" onclick={() => (assignHow = true)} disabled={!app.doc?.sections.length}>Assign to…</button>
        </div>
      {/if}
    </main>
  </div>
</div>

{#if adding}
  {@const big = adding.size > 300 * 1024 * 1024}
  <div class="scrim" role="presentation" onmousedown={(e) => { if (e.target === e.currentTarget) adding = null; }}>
    <div class="dlg choose" role="dialog" aria-modal="true" aria-label="Add a video">
      <h2>Add “{adding.name}” ({mb(adding.size)})</h2>
      <button class="card" disabled={big} onclick={() => addAs(true)}>
        <b>Import the entire video</b>
        <span>{big ? 'Only for videos up to 300 MB. Link this one instead, or cut clips from it.' : `Copies the whole video into this checklist file, so it works on any computer. Adds ${mb(adding.size)} to the file.`}</span>
      </button>
      <button class="card" onclick={() => addAs(false)}>
        <b>Call to the existing file</b>
        <span>The checklist only remembers where the video is. Nothing is added to the file, but if the video is moved, renamed or changed it will not play properly.</span>
      </button>
      <div class="foot"><button class="btn" onclick={() => (adding = null)}>Cancel</button></div>
    </div>
  </div>
{/if}

{#if assignHow}
  <div class="scrim" role="presentation" onmousedown={(e) => { if (e.target === e.currentTarget) assignHow = false; }}>
    <div class="dlg choose" role="dialog" aria-modal="true" aria-label="Assign the selection">
      <h2>Assign {span} ({fmtT(b - a)})</h2>
      <p class="muted">Choose how, then pick the step.</p>
      <button class="card" onclick={() => { assignHow = false; picker = 'install'; }}>
        <b>Install selection</b>
        <span>Copies just this part into the checklist, so it plays anywhere. This makes the file bigger; you choose the quality next.</span>
      </button>
      <button class="card" onclick={() => { assignHow = false; picker = 'call'; }}>
        <b>Call to timestamps</b>
        <span>{cur?.path ? "Plays this part straight from the video file. Nothing is copied, but if the video file is moved or changed it won't function properly." : 'Plays this part straight from the video already in the checklist. Nothing more is added to the file.'}</span>
      </button>
      <div class="foot"><button class="btn" onclick={() => (assignHow = false)}>Cancel</button></div>
    </div>
  </div>
{/if}

{#if picker}
  <StepPicker title="{picker === 'install' ? 'Install selection' : 'Call to timestamps'} {span}: pick the step" start={startStep}
    onpick={picked} onclose={() => (picker = null)} />
{/if}

{#if making && cur}
  {@const it = itemOf(making.step)}
  <div class="scrim" role="presentation">
    <div class="dlg make" role="dialog" aria-modal="true" aria-label="Install the clip">
      <header class="mh">
        <h2>Install {span} on “{it?.text}”</h2>
        <button class="btn ghost" aria-label="Close" onclick={closeMaking}><Icon name="x" /></button>
      </header>
      <!-- svelte-ignore a11y_media_has_caption -->
      <video class="mkv" bind:this={mkEl} src="{videoUrl(cur)}#t={a.toFixed(2)}" crossorigin="anonymous" preload="auto" playsinline></video>
      {#if progress < 0}
        <label class="snd"><input type="checkbox" bind:checked={sound} /> Include sound</label>
        <p class="muted">The clip plays once while {kinds.length > 1 ? `${kinds.length} versions are` : 'it is'} made ({fmtT(b - a)}). Then pick one by its size.</p>
        <div class="foot"><button class="btn" onclick={closeMaking}>Cancel</button><button class="btn primary" onclick={make}>Make the versions</button></div>
      {:else if !made.length}
        <div class="prog"><i style:width="{Math.min(100, (progress / Math.max(0.1, b - a)) * 100)}%"></i></div>
        <p class="muted">Making… {fmtT(progress)} of {fmtT(b - a)}</p>
        <div class="foot"><button class="btn" onclick={closeMaking}>Cancel</button></div>
      {:else}
        <div class="qs" role="radiogroup" aria-label="Quality">
          {#each made as m (m.q.key)}
            <label class="q" class:on={choice === m.q.key}>
              <input type="radio" name="q" value={m.q.key} bind:group={choice} />
              <b>{m.q.key === 'native' ? 'Native' : m.q.t}</b><span class="muted">{m.w}×{m.h}</span><span class="sz">{mb(m.blob.size)}</span>
            </label>
          {/each}
        </div>
        <div class="foot"><button class="btn" onclick={() => { made = []; progress = -1; }}>Make again</button><button class="btn primary" disabled={!!busy} onclick={install}>Install</button></div>
      {/if}
    </div>
  </div>
{/if}

{#if busy}<div class="busy" role="status">{busy}</div>{/if}

<style>
  .screen { display: flex; flex-direction: column; height: 100%; background: var(--paper); }
  .top { display: flex; align-items: center; gap: 10px; height: 54px; padding: 0 14px; background: var(--bar); color: var(--bar-ink); flex: none; }
  .back { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 12px; border: 1px solid color-mix(in srgb, var(--bar-ink) 22%, transparent); border-radius: var(--radius); background: none; color: var(--bar-ink); }
  .back:hover, .tool:hover { background: var(--bar-2); }
  .ttl { display: flex; align-items: baseline; gap: 10px; margin-left: 6px; min-width: 0; }
  .ttl b { font: 600 16px var(--font-display); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ttl span { color: var(--bar-ink-2); font-size: 13px; }
  .sp { flex: 1; }
  .tool { display: inline-flex; align-items: center; justify-content: center; height: 34px; border: 1px solid color-mix(in srgb, var(--bar-ink) 22%, transparent); border-radius: var(--radius); background: none; color: var(--bar-ink); }
  .cog { width: 40px; }
  .cols { flex: 1; display: grid; grid-template-columns: 280px minmax(0, 1fr); min-height: 0; }
  .left { background: var(--sheet); border-right: 1px solid var(--rule-2); overflow: auto; padding-bottom: 16px; }
  .h { font: 600 15px var(--font-display); padding: 16px 14px 10px; }
  .note { font-size: 12.5px; padding: 0 14px; margin: 10px 0 0; line-height: 1.45; }
  .keys { color: var(--ink-3); }
  .vid { display: flex; align-items: center; margin: 0 8px 4px; border: 1px solid var(--rule-2); border-radius: var(--radius); background: var(--paper); }
  .vid.on { background: var(--accent); border-color: var(--accent); color: #fff; }
  .vn { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 8px 10px; border: 0; background: none; color: inherit; text-align: left; }
  .nm { font-weight: 600; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sub { font-size: 12px; opacity: 0.8; }
  .vx { flex: none; width: 30px; height: 30px; margin-right: 6px; display: grid; place-items: center; border: 0; border-radius: 6px; background: color-mix(in srgb, currentColor 12%, transparent); color: inherit; }
  .vx:hover { background: color-mix(in srgb, currentColor 24%, transparent); }
  .addv { margin: 6px 14px 0; }
  .mid { display: flex; flex-direction: column; min-width: 0; min-height: 0; padding: 12px 14px 12px; gap: 10px; }
  .stage { flex: 1; min-height: 0; background: #000; border-radius: 6px; position: relative; display: grid; place-items: center; overflow: hidden; }
  .stage video { width: 100%; height: 100%; object-fit: contain; display: block; }
  .broken { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: #bbb; text-align: center; padding: 20px; }
  .bar { position: relative; height: 22px; flex: none; cursor: pointer; touch-action: none; }
  .bar.off { opacity: 0.4; pointer-events: none; }
  .track, .played, .selr { position: absolute; top: 8px; height: 6px; border-radius: 3px; }
  .track { left: 0; right: 0; background: var(--rule-2); }
  .played { left: 0; background: var(--accent); }
  .selr { background: var(--go); opacity: 0.9; }
  .head { position: absolute; top: 3px; width: 4px; height: 16px; margin-left: -2px; border-radius: 2px; background: var(--ink); pointer-events: none; }
  .hdl { position: absolute; top: 0; width: 10px; height: 22px; margin-left: -5px; padding: 0; border: 2px solid var(--sheet); border-radius: 3px; background: var(--go); cursor: ew-resize; z-index: 1; }
  .ctl { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex: none; }
  .tm { font-variant-numeric: tabular-nums; font-size: 13.5px; margin: 0 4px; }
  .speed { width: auto; height: 34px; padding: 0 8px; appearance: auto; }
  .selbtn { background: var(--go); border-color: var(--go); color: #fff; font-weight: 600; }
  .selbtn.on { background: var(--go-tint); color: var(--go); }
  .tb { display: inline-flex; align-items: center; gap: 6px; font-size: 13.5px; }
  .tb .input { width: 96px; height: 34px; font-variant-numeric: tabular-nums; }
  .len { font-size: 13px; }
  .dlg.choose { width: min(560px, 94vw); padding: 18px 20px 16px; display: flex; flex-direction: column; gap: 10px; }
  .dlg h2 { font-size: 18px; }
  .card { display: flex; flex-direction: column; gap: 4px; text-align: left; padding: 12px 14px; border: 1px solid var(--rule-2); border-radius: 10px; background: var(--paper); color: var(--ink); }
  .card:hover:not(:disabled) { border-color: var(--accent); background: var(--accent-tint); }
  .card:disabled { opacity: 0.55; cursor: default; }
  .card span { font-size: 13px; color: var(--ink-2); line-height: 1.4; }
  .foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
  .dlg.make { width: min(640px, 94vw); padding: 16px 20px; display: flex; flex-direction: column; gap: 10px; }
  .mh { display: flex; align-items: center; gap: 10px; }
  .mh h2 { flex: 1; font-size: 17px; }
  .mkv { width: 100%; max-height: 320px; background: #000; border-radius: 6px; }
  .snd { display: flex; align-items: center; gap: 8px; }
  .prog { height: 8px; border-radius: 4px; background: var(--rule-2); overflow: hidden; }
  .prog i { display: block; height: 100%; background: var(--accent); transition: width 0.2s linear; }
  .qs { display: flex; flex-direction: column; gap: 6px; }
  .q { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border: 1px solid var(--rule-2); border-radius: var(--radius); cursor: pointer; }
  .q.on { border-color: var(--accent); background: var(--accent-tint); }
  .q b { min-width: 120px; }
  .sz { margin-left: auto; font-weight: 600; font-variant-numeric: tabular-nums; }
  .busy { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); background: var(--bar); color: var(--bar-ink); padding: 10px 16px; border-radius: var(--radius); z-index: 120; }
</style>
