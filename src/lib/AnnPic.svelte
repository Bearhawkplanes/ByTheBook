<script lang="ts">
  // A picture with its drawings and text on top, sized to fit `maxW` × `maxH`.
  // With `tool` set (Edit mode): 'draw' draws with the pen; 'text' places text (click a text to change or remove it).
  import { app } from './app.svelte';
  import { mediaUrl, thumbUrl } from './api';
  import type { Media, Mark } from './model';
  import { fontOf } from './annot';

  let { m, maxW, maxH = Infinity, tool = '', color = '#e53935', size = 3, font = '', bold = false, thumb = false }:
    { m: Media; maxW: number; maxH?: number; tool?: '' | 'draw' | 'text'; color?: string; size?: number; font?: string; bold?: boolean; thumb?: boolean } = $props();

  let ar = $state(4 / 3); // width / height, until the picture is loaded
  const box = $derived.by(() => {
    let w = Math.max(40, maxW);
    let h = w / ar;
    if (h > maxH) { h = maxH; w = h * ar; }
    return { w: Math.floor(w), h: Math.floor(h) };
  });
  const VW = 1000;
  const VH = $derived(VW / ar);
  const marks = $derived(app.annHidden ? [] : m.ann ?? []);

  let svg: SVGSVGElement | undefined = $state();
  let draft = $state<number[] | null>(null);
  // Text mode: dragging a text moves it; a click without moving changes it.
  let drag = $state<{ i: number; x0: number; y0: number; dx: number; dy: number; moved: boolean } | null>(null);

  function at(e: PointerEvent): [number, number] {
    const r = svg!.getBoundingClientRect();
    return [+Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)).toFixed(4), +Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)).toFixed(4)];
  }
  function add(mark: Mark) {
    app.umark();
    m.ann = [...(m.ann ?? []), mark];
    app.touch();
  }

  async function down(e: PointerEvent) {
    if (!tool || e.button !== 0 || !svg) return;
    e.preventDefault();
    e.stopPropagation();
    if (tool === 'draw') {
      svg.setPointerCapture(e.pointerId);
      draft = at(e);
      return;
    }
    // Text: on an existing text, change it; elsewhere, add one.
    const hit = (e.target as Element).closest<SVGTextElement>('[data-mark]');
    const [x, y] = at(e);
    if (hit) {
      svg.setPointerCapture(e.pointerId);
      drag = { i: Number(hit.dataset.mark), x0: x, y0: y, dx: 0, dy: 0, moved: false };
      return;
    }
    const s = (await app.prompt('Text on the picture', '', 'Add', 'Shown in the colour picked. Hide all drawings and text with the eye.'))?.trim();
    if (s) add({ k: 't', c: color, z: +(0.02 + size * 0.006).toFixed(4), x, y, s, ...(bold ? { b: true } : {}), ...(font ? { f: font } : {}) });
  }
  function move(e: PointerEvent) {
    if (drag) {
      const [x, y] = at(e);
      drag.dx = x - drag.x0;
      drag.dy = y - drag.y0;
      if (Math.hypot(drag.dx, drag.dy) > 0.006) drag.moved = true;
      return;
    }
    if (!draft) return;
    const [x, y] = at(e);
    const lx = draft[draft.length - 2], ly = draft[draft.length - 1];
    if (Math.hypot(x - lx, (y - ly) / ar) > 0.003) draft = [...draft, x, y];
  }
  function up() {
    if (drag) {
      const d = drag;
      drag = null;
      const t = m.ann?.[d.i];
      if (!t || t.k !== 't') return;
      if (!d.moved) { editText(d.i); return; }
      app.umark();
      m.ann = m.ann!.map((x, k) => (k === d.i ? { ...t, x: +Math.max(0, Math.min(0.98, t.x + d.dx)).toFixed(4), y: +Math.max(0, Math.min(0.98, t.y + d.dy)).toFixed(4) } : x));
      app.touch();
      return;
    }
    const p = draft;
    draft = null;
    if (p && p.length >= 2) add({ k: 'l', c: color, w: +(size * 0.0025).toFixed(4), p });
  }
  async function editText(i: number) {
    const t = m.ann?.[i];
    if (!t || t.k !== 't') return;
    const s = await app.prompt('Change the text', t.s, 'Save', 'Leave it empty to remove this text.');
    if (s == null) return;
    app.umark();
    if (s.trim()) m.ann = m.ann!.map((x, k) => (k === i ? { ...t, s: s.trim() } : x));
    else m.ann = m.ann!.filter((_, k) => k !== i);
    if (!m.ann.length) delete m.ann;
    app.touch();
  }
  const path = (p: number[]) => {
    let d = '';
    for (let i = 0; i + 1 < p.length; i += 2) d += `${i ? 'L' : 'M'}${(p[i] * VW).toFixed(1)} ${(p[i + 1] * VH).toFixed(1)}`;
    return p.length === 2 ? d + 'l0.1 0' : d;
  };
</script>

<div class="pic" class:thumb style:width="{box.w}px" style:height="{box.h}px">
  <img src={thumb ? thumbUrl(m.id) : mediaUrl(m.id)} alt={m.cap || m.name} data-media={m.id} data-name={m.name} draggable="false" loading={thumb ? 'lazy' : 'eager'}
    onload={(e) => { const i = e.currentTarget as HTMLImageElement; if (i.naturalWidth && i.naturalHeight) ar = i.naturalWidth / i.naturalHeight; }} />
  {#if marks.length || tool || draft}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <svg bind:this={svg} viewBox="0 0 {VW} {VH}" preserveAspectRatio="none" class:active={!!tool} class:texting={tool === 'text'} data-media={m.id} data-name={m.name}
      onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={() => { draft = null; drag = null; }}>
      {#each marks as k, i (i)}
        {#if k.k === 'l'}
          <path d={path(k.p)} stroke={k.c} stroke-width={Math.max(1, k.w * VW)} />
        {:else}
          <text data-mark={i} x={k.x * VW} y={k.y * VH} transform={drag?.i === i && drag.moved ? `translate(${drag.dx * VW} ${drag.dy * VH})` : undefined} fill={k.c} font-size={k.z * VW} font-weight={k.b ? 700 : 500} font-family={fontOf(k.f)} dominant-baseline="hanging"
            stroke={k.c === '#111111' ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.6)'} stroke-width={k.z * VW / 7} paint-order="stroke">
            {#each k.s.split('\n') as line, j (j)}<tspan x={k.x * VW} dy={j ? k.z * VW * 1.2 : 0}>{line}</tspan>{/each}
          </text>
        {/if}
      {/each}
      {#if draft}<path d={path(draft)} stroke={color} stroke-width={Math.max(1, size * 0.0025 * VW)} />{/if}
    </svg>
  {/if}
</div>

<style>
  .pic { position: relative; flex: none; background: var(--sheet); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.18); }
  .pic.thumb { box-shadow: none; }
  img { display: block; width: 100%; height: 100%; object-fit: contain; user-select: none; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
  svg.active { pointer-events: auto; cursor: crosshair; touch-action: none; }
  svg.texting { cursor: text; }
  path { fill: none; stroke-linecap: round; stroke-linejoin: round; }
  text { user-select: none; }
  svg.texting text { cursor: move; }
</style>
