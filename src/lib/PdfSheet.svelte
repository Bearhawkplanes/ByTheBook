<script lang="ts">
  // One PDF page in a scrolling stack: drawn to the stack's width once it comes near the screen,
  // with its highlighter boxes. With `marking` on, drag on the page to highlight; click a highlight to remove it.
  import type { Snippet } from 'svelte';
  import { app } from './app.svelte';
  import { load, marks, type Box } from './pdf';
  import type { Hl } from './model';

  let { pdf, page, marking = false, query = '', cur = -1, head }:
    { pdf: string; page: number; marking?: boolean; query?: string; cur?: number; head?: Snippet } = $props();

  let el: HTMLDivElement | undefined = $state();
  let canvas: HTMLCanvasElement | undefined = $state();
  let width = $state(0);
  let near = $state(false);
  let ratio = $state(11 / 8.5); // height / width, until the page is loaded
  let drawn = $state(false);
  let err = $state('');
  let boxes = $state<Box[]>([]);

  $effect(() => {
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { near = e.isIntersecting; }, { rootMargin: '900px 0px' });
    io.observe(el);
    return () => io.disconnect();
  });

  $effect(() => {
    const id = pdf, n = page, w = Math.round(width / 40) * 40, cv = canvas, go = near, q = query;
    if (!id || !cv || !w || !go) return;
    let stop = false;
    (async () => {
      try {
        const doc = await load(id);
        if (stop || n > doc.numPages) return;
        const pg = await doc.getPage(n);
        const base = pg.getViewport({ scale: 1 });
        ratio = base.height / base.width;
        const css = width / base.width;
        const dpr = window.devicePixelRatio || 1;
        const vp = pg.getViewport({ scale: css * dpr });
        const off = document.createElement('canvas');
        off.width = Math.floor(vp.width);
        off.height = Math.floor(vp.height);
        await pg.render({ canvas: off, viewport: vp }).promise;
        if (stop) return;
        cv.width = off.width;
        cv.height = off.height;
        cv.getContext('2d')?.drawImage(off, 0, 0);
        drawn = true;
        boxes = q.trim() ? await marks(pg, pg.getViewport({ scale: css }), q) : [];
      } catch (e: any) {
        if (!stop && e?.name !== 'RenderingCancelledException') err = String(e?.message ?? e);
      }
    })();
    return () => { stop = true; };
  });

  // ---------- highlighter ----------
  const src = $derived(app.doc?.pdfs.find((p) => p.id === pdf));
  // The current search match on this page: bring it into view.
  $effect(() => { if (cur >= 0 && boxes[cur]) queueMicrotask(() => el?.querySelector('.find.cur')?.scrollIntoView({ block: 'center', behavior: 'smooth' })); });
  const hls = $derived((src?.hl ?? []).filter((h) => h.p === page));
  let draft = $state<Hl | null>(null);
  let from: { x: number; y: number } | null = null;

  function at(e: PointerEvent) {
    const r = el!.querySelector('.paper')!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
  }
  function down(e: PointerEvent) {
    if (!marking || e.button !== 0 || (e.target as HTMLElement).closest('.hl')) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    from = at(e);
    draft = { p: page, x: from.x, y: from.y, w: 0, h: 0 };
  }
  function move(e: PointerEvent) {
    if (!from) return;
    const b = at(e);
    draft = { p: page, x: Math.min(from.x, b.x), y: Math.min(from.y, b.y), w: Math.abs(b.x - from.x), h: Math.abs(b.y - from.y) };
  }
  function up() {
    const d = draft;
    from = null;
    draft = null;
    if (!d || !src || d.w < 0.01 || d.h < 0.004) return;
    app.umark();
    src.hl = [...(src.hl ?? []), { p: d.p, x: +d.x.toFixed(4), y: +d.y.toFixed(4), w: +d.w.toFixed(4), h: +d.h.toFixed(4) }];
    app.touch();
  }
  function drop(h: Hl) {
    if (!marking || !src?.hl) return;
    app.umark();
    src.hl = src.hl.filter((x) => x !== h && !(x.p === h.p && x.x === h.x && x.y === h.y && x.w === h.w));
    app.touch();
  }
  const pct = (v: number) => `${v * 100}%`;
</script>

<div class="sheet" bind:this={el} data-page={page}>
  {#if head}{@render head()}{/if}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="paper" class:marking bind:clientWidth={width} style:aspect-ratio="1 / {ratio}"
    onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={() => { from = null; draft = null; }}>
    <canvas bind:this={canvas} class:show={drawn}></canvas>
    {#if !drawn}<span class="wait">{err ? `Could not show page ${page}: ${err}` : `Page ${page}`}</span>{/if}
    {#each boxes as b, i (i)}<i class="find" class:cur={i === cur} style:left="{b.x}px" style:top="{b.y}px" style:width="{b.w}px" style:height="{b.h}px"></i>{/each}
    {#each hls as h, i (i)}
      <button class="hl" style:left={pct(h.x)} style:top={pct(h.y)} style:width={pct(h.w)} style:height={pct(h.h)}
        tabindex={marking ? 0 : -1} aria-label="Highlight" title={marking ? 'Click to remove this highlight' : ''} onclick={() => drop(h)}></button>
    {/each}
    {#if draft}<i class="hl draft" style:left={pct(draft.x)} style:top={pct(draft.y)} style:width={pct(draft.w)} style:height={pct(draft.h)}></i>{/if}
  </div>
</div>

<style>
  .sheet { display: flex; flex-direction: column; gap: 6px; }
  .paper { position: relative; width: 100%; background: #fff; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.2); overflow: hidden; }
  .paper.marking { cursor: crosshair; touch-action: none; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; opacity: 0; transition: opacity 0.15s; }
  canvas.show { opacity: 1; }
  .wait { position: absolute; inset: 0; display: grid; place-items: center; color: #8a8780; font-size: 13px; padding: 20px; text-align: center; }
  .find { position: absolute; background: rgba(255, 140, 0, 0.35); mix-blend-mode: multiply; border-radius: 2px; pointer-events: none; }
  .hl { position: absolute; padding: 0; border: 0; border-radius: 2px; background: rgba(255, 221, 0, 0.45); mix-blend-mode: multiply; cursor: default; }
  .marking .hl { cursor: pointer; }
  .marking .hl:hover { outline: 2px solid rgba(220, 60, 30, 0.8); }
  .hl.draft { pointer-events: none; outline: 1px dashed rgba(160, 120, 0, 0.8); }
  .find.cur { background: rgba(255, 120, 0, 0.55) !important; outline: 2px solid #ff6a00; }
</style>
