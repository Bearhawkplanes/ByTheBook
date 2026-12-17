<script lang="ts">
  // One PDF page, drawn to fit the width (times `zoom`), with the search words highlighted.
  // Used by the small viewer on the right-hand side and by the full PDF screen.
  import { load, marks, type Box, type pdfjs } from './pdf';

  let { pdf, page = $bindable(1), pages = $bindable(0), zoom = 1, query = '' }:
    { pdf: string; page?: number; pages?: number; zoom?: number; query?: string } = $props();

  let wrap: HTMLDivElement | undefined = $state();
  let canvas: HTMLCanvasElement | undefined = $state();
  let width = $state(0);
  let size = $state({ w: 0, h: 0 });
  let err = $state('');
  let loading = $state(false);
  let boxes = $state<Box[]>([]);
  let rendered = $state(0);
  let task: pdfjs.RenderTask | null = null;
  let shown: { pg: pdfjs.PDFPageProxy; vp: pdfjs.PageViewport } | null = null;

  // The page count, as soon as the PDF is loaded (before any page is drawn).
  $effect(() => {
    const id = pdf;
    if (!id) return;
    let stop = false;
    load(id).then((d) => { if (!stop) pages = d.numPages; }).catch(() => {});
    return () => { stop = true; };
  });

  // A new page starts at its top.
  $effect(() => { page; pdf; wrap?.scrollTo({ top: 0 }); });

  $effect(() => {
    const id = pdf, want = page, w = width, z = zoom, cv = canvas;
    if (!id || !cv || !w) return;
    let stop = false;
    loading = true;
    err = '';
    (async () => {
      try {
        const doc = await load(id);
        if (stop) return;
        pages = doc.numPages;
        const n = Math.max(1, Math.min(doc.numPages, want || 1));
        if (n !== want) { page = n; return; }
        const pg = await doc.getPage(n);
        if (stop) return;
        const base = pg.getViewport({ scale: 1 });
        const css = (Math.max(100, w - 32) / base.width) * z;
        const dpr = window.devicePixelRatio || 1;
        const vp = pg.getViewport({ scale: css * dpr });
        task?.cancel();
        const off = document.createElement('canvas');
        off.width = Math.floor(vp.width);
        off.height = Math.floor(vp.height);
        task = pg.render({ canvas: off, viewport: vp });
        await task.promise;
        if (stop) return;
        // Swap in the finished page at once (no blank flash while drawing).
        cv.width = off.width;
        cv.height = off.height;
        size = { w: Math.floor(vp.width / dpr), h: Math.floor(vp.height / dpr) };
        cv.getContext('2d')!.drawImage(off, 0, 0);
        shown = { pg, vp: pg.getViewport({ scale: css }) };
        rendered++;
        loading = false;
      } catch (e: any) {
        if (e?.name !== 'RenderingCancelledException' && !stop) { err = String(e?.message ?? e); loading = false; }
      }
    })();
    return () => { stop = true; };
  });

  $effect(() => {
    const q = query;
    rendered;
    const s = shown;
    if (!s || !q.trim()) { boxes = []; return; }
    let stop = false;
    marks(s.pg, s.vp, q).then((b) => { if (!stop) boxes = b; }).catch(() => (boxes = []));
    return () => { stop = true; };
  });
</script>

<div class="view" bind:this={wrap} bind:clientWidth={width}>
  {#if err}<p class="err">Could not show this PDF: {err}</p>{/if}
  <div class="page" style:width="{size.w}px" style:height="{size.h}px" class:dim={loading}>
    <canvas bind:this={canvas} style:width="{size.w}px" style:height="{size.h}px"></canvas>
    {#each boxes as b, i (i)}<i class="hl" style:left="{b.x}px" style:top="{b.y}px" style:width="{b.w}px" style:height="{b.h}px"></i>{/each}
  </div>
</div>

<style>
  .view { flex: 1; overflow: auto; padding: 16px; background: var(--pdf-bg); text-align: center; min-width: 0; min-height: 0; }
  .page { position: relative; display: inline-block; text-align: left; transition: opacity 0.15s; }
  .page.dim { opacity: 0.75; }
  canvas { display: block; background: #fff; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.18); }
  .hl { position: absolute; background: rgba(255, 196, 0, 0.42); mix-blend-mode: multiply; border-radius: 2px; pointer-events: none; }
  .err { color: var(--stop); }
</style>
