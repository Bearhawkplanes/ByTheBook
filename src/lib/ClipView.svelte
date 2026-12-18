<script lang="ts">
  // A video clip on a line (Pictures tab): a still until clicked, then it plays just its part, on a loop.
  import { app } from './app.svelte';
  import type { Media } from './model';
  import { clipSource, fmtT } from './video';
  import Icon from './Icon.svelte';

  let { m, maxW, maxH = Infinity, thumb = false }: { m: Media; maxW: number; maxH?: number; thumb?: boolean } = $props();

  const src = $derived(clipSource(app.doc, m));
  let ar = $state(16 / 9);
  let playing = $state(false);
  let el: HTMLVideoElement | undefined = $state();
  const box = $derived.by(() => {
    let w = Math.max(40, maxW);
    let h = w / ar;
    if (h > maxH) { h = maxH; w = h * ar; }
    return { w: Math.floor(w), h: Math.floor(h) };
  });
  // The part to play: a called clip's times, or all of an installed one.
  const url = $derived(src.url ? (src.t1 > src.t0 ? `${src.url}#t=${src.t0.toFixed(2)},${src.t1.toFixed(2)}` : src.url) : '');

  function loop() {
    if (!el || !(src.t1 > src.t0)) return;
    if (el.currentTime >= src.t1 - 0.05 || el.currentTime < src.t0 - 0.5) { el.currentTime = src.t0; if (playing) el.play().catch(() => {}); }
  }
  function start(e: MouseEvent) {
    if (thumb || !el) return;
    e.stopPropagation();
    playing = true;
    if (src.t1 > src.t0 && (el.currentTime < src.t0 || el.currentTime >= src.t1)) el.currentTime = src.t0;
    el.play().catch((err) => app.fail(err));
  }
</script>

<div class="clip" class:thumb style:width="{box.w}px" style:height="{box.h}px">
  {#if src.missing}
    <div class="gone"><Icon name="video" size={22} /><span>The video this clip plays from was removed.</span></div>
  {:else}
    <!-- svelte-ignore a11y_media_has_caption -->
    <video bind:this={el} src={url} preload="metadata" playsinline controls={playing && !thumb} loop={!(src.t1 > src.t0)}
      onloadedmetadata={() => { if (el?.videoWidth && el.videoHeight) ar = el.videoWidth / el.videoHeight; }}
      ontimeupdate={loop} onended={() => { if (src.t1 > src.t0 && el) { el.currentTime = src.t0; el.play().catch(() => {}); } }}></video>
    {#if !playing}
      <button class="play" onclick={start} aria-label="Play {m.name}" tabindex={thumb ? -1 : 0}>
        <span class="ring"><Icon name="play" size={thumb ? 18 : 26} /></span>
        {#if src.t1 > src.t0}<span class="len">{fmtT(src.t1 - src.t0)}</span>{/if}
      </button>
    {/if}
  {/if}
</div>

<style>
  .clip { position: relative; flex: none; background: #000; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.18); }
  video { display: block; width: 100%; height: 100%; object-fit: contain; background: #000; }
  .play { position: absolute; inset: 0; display: grid; place-items: center; border: 0; background: rgba(0, 0, 0, 0.15); color: #fff; cursor: pointer; }
  .thumb .play { pointer-events: none; }
  .ring { display: grid; place-items: center; width: 56px; height: 56px; border-radius: 50%; background: rgba(0, 0, 0, 0.55); border: 2px solid rgba(255, 255, 255, 0.85); padding-left: 4px; }
  .thumb .ring { width: 36px; height: 36px; }
  .len { position: absolute; right: 8px; bottom: 8px; background: rgba(0, 0, 0, 0.7); padding: 1px 7px; border-radius: 4px; font-size: 12px; font-variant-numeric: tabular-nums; }
  .gone { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; color: #bbb; font-size: 13px; text-align: center; padding: 10px; }
</style>
