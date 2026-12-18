<script lang="ts">
  // Pick a line of the checklist (video clips): the whole checklist in one list, a search box, a tab per section.
  // Click a line, then "Assign here" beside it. ↑/↓ move, Enter assigns, Esc closes.
  import { app } from './app.svelte';
  import { isParts, type Item } from './model';
  import Icon from './Icon.svelte';

  let { title, start = null, onpick, onclose }: { title: string; start?: string | null; onpick: (id: string) => void; onclose: () => void } = $props();

  type Row = { id: string; it: Item; main: boolean; n: string; si: number };
  const rows = $derived.by((): Row[] => {
    const out: Row[] = [];
    (app.doc?.sections ?? []).forEach((s, si) => s.items.forEach((it, i) => {
      const pre = isParts(s) ? 'P' : '';
      out.push({ id: it.id, it, main: true, n: `${pre}${i + 1}`, si });
      it.steps.forEach((st, j) => out.push({ id: st.id, it: st, main: false, n: `${pre}${i + 1}.${j + 1}`, si }));
    }));
    return out;
  });
  let q = $state('');
  const shown = $derived(q.trim() ? rows.filter((r) => r.it.text.toLowerCase().includes(q.trim().toLowerCase())) : rows);
  // svelte-ignore state_referenced_locally
  let pick = $state<string | null>(start);
  let listEl: HTMLDivElement | undefined = $state();
  let searchEl: HTMLInputElement | undefined = $state();
  const clips = (it: Item) => it.media.filter((m) => m.kind === 'video').length;

  // Only the lines in view are drawn: a huge checklist has tens of thousands. Every line has a fixed height,
  // so where each one sits is worked out instead of measured.
  const HH = 34, RH = 36, MH = 40; // section heading, step, main item
  type Ent = { y: number; h: number; head?: number; r?: Row };
  const ents = $derived.by((): Ent[] => {
    const out: Ent[] = [];
    const heads = !q.trim();
    let y = 0;
    shown.forEach((r, i) => {
      if (heads && (i === 0 || shown[i - 1].si !== r.si)) { out.push({ y, h: HH, head: r.si }); y += HH; }
      const h = r.main ? MH : RH;
      out.push({ y, h, r });
      y += h;
    });
    return out;
  });
  const total = $derived(ents.length ? ents[ents.length - 1].y + ents[ents.length - 1].h : 0);
  let top = $state(0);
  let viewH = $state(600);
  /** The last line starting at or above `y`. */
  function at(y: number) {
    let lo = 0, hi = ents.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ents[m].y <= y) lo = m; else hi = m - 1; }
    return lo;
  }
  const vis = $derived(ents.length ? ents.slice(at(top - 600), at(top + viewH + 600) + 1) : []);
  const curSec = $derived.by(() => { const e = ents[at(top + (q.trim() ? 0 : HH))]; return e?.head ?? e?.r?.si ?? 0; });

  $effect(() => { searchEl?.focus(); if (start) queueMicrotask(() => show(start, 'center')); });
  function show(id: string | null, block: ScrollLogicalPosition = 'nearest') {
    const e = id ? ents.find((x) => x.r?.id === id) : null;
    if (!e || !listEl) return;
    const pad = q.trim() ? 0 : HH;
    if (block === 'center') listEl.scrollTop = e.y - viewH / 2;
    else if (e.y < listEl.scrollTop + pad) listEl.scrollTop = e.y - pad;
    else if (e.y + e.h > listEl.scrollTop + viewH) listEl.scrollTop = e.y + e.h - viewH;
  }
  function jump(si: number) {
    const e = ents.find((x) => x.head === si);
    if (e && listEl) listEl.scrollTop = e.y;
  }
  function key(e: KeyboardEvent) {
    if (app.ask) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onclose(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const i = shown.findIndex((r) => r.id === pick);
      const n = i < 0 ? 0 : Math.max(0, Math.min(shown.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
      pick = shown[n]?.id ?? null;
      show(pick);
    } else if (e.key === 'Enter' && pick) { e.preventDefault(); onpick(pick); }
  }
</script>

<svelte:window onkeydowncapture={key} />

<div class="scrim" role="presentation" onmousedown={(e) => { if (e.target === e.currentTarget) onclose(); }}>
  <div class="dlg" role="dialog" aria-modal="true" aria-label={title}>
    <header>
      <h2>{title}</h2>
      <button class="btn ghost" aria-label="Close" onclick={onclose}><Icon name="x" /></button>
    </header>
    <input class="input search" bind:this={searchEl} bind:value={q} placeholder="Search steps…" aria-label="Search steps" />
    {#if !q.trim()}
      <nav class="tabs" onwheel={(e) => { if (e.deltaY) { e.currentTarget.scrollLeft += e.deltaY; e.preventDefault(); } }}>
        {#each app.doc?.sections ?? [] as s, si (s.id)}
          <button class:on={curSec === si} onclick={() => jump(si)}>{s.title || 'Untitled section'}</button>
        {/each}
      </nav>
    {/if}
    <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
    <div class="list" bind:this={listEl} bind:clientHeight={viewH} onscroll={() => (top = listEl?.scrollTop ?? 0)}
      onclick={(e) => { if (!(e.target as HTMLElement).closest('[data-pick]')) pick = null; }}>
      {#if !q.trim() && shown.length}<div class="sh pin">{app.doc?.sections[curSec]?.title || 'Untitled section'}</div>{/if}
      <div class="space" style:height="{total}px">
        {#each vis as e (e.head != null ? `h${e.head}` : e.r!.id)}
          {#if e.head != null}
            <div class="sh" style:top="{e.y}px" data-sec={e.head}>{app.doc?.sections[e.head].title || 'Untitled section'}</div>
          {:else}
            {@const r = e.r!}
            <div class="row" class:main={r.main} class:on={pick === r.id} style:top="{e.y}px" style:height="{e.h}px" data-pick={r.id}
              role="option" aria-selected={pick === r.id} tabindex="-1" onclick={() => (pick = r.id)} ondblclick={() => onpick(r.id)} onkeydown={() => {}}>
              <span class="n">{r.n}</span>
              <span class="t">{r.it.text || 'Untitled'}</span>
              {#if clips(r.it)}<span class="has"><Icon name="video" size={13} />{clips(r.it)}</span>{/if}
              {#if pick === r.id}<button class="btn sm go" onclick={(ev) => { ev.stopPropagation(); onpick(r.id); }}>Assign here</button>{/if}
            </div>
          {/if}
        {/each}
      </div>
      {#if !shown.length}<p class="muted none">No steps match.</p>{/if}
    </div>
    <footer class="muted">{shown.length} {shown.length === 1 ? 'line' : 'lines'} · ↑/↓ move, Enter assigns, Esc closes</footer>
  </div>
</div>

<style>
  .scrim { z-index: 80; }
  .dlg { width: min(780px, 94vw); height: min(760px, 90vh); display: flex; flex-direction: column; padding: 16px 18px 12px; gap: 10px; }
  header { display: flex; align-items: center; gap: 10px; }
  header h2 { flex: 1; font-size: 17px; }
  .search { height: 36px; }
  .tabs { display: flex; gap: 4px; overflow-x: auto; flex: none; scrollbar-width: thin; padding-bottom: 4px; }
  .tabs button { flex: none; padding: 6px 16px; border: 1px solid var(--rule-2); border-radius: var(--radius); background: var(--paper); color: var(--ink-2); font-size: 13px; white-space: nowrap; }
  .tabs button.on { border-color: var(--accent); color: var(--ink); box-shadow: inset 0 -2px 0 var(--accent); }
  .list { flex: 1; min-height: 0; overflow: auto; border: 1px solid var(--rule); border-radius: var(--radius); position: relative; }
  .space { position: relative; }
  .sh { position: absolute; left: 0; right: 0; height: 34px; box-sizing: border-box; padding: 8px 12px; font: 600 14px var(--font-display); background: var(--sheet); border-bottom: 1px solid var(--rule); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sh.pin { position: sticky; top: 0; z-index: 2; margin-bottom: -34px; }
  .row { position: absolute; left: 0; right: 0; box-sizing: border-box; display: flex; align-items: center; gap: 10px; padding: 0 12px 0 36px; cursor: pointer; font-size: 14px; }
  .row.main { padding: 4px 12px 0; font-weight: 600; }
  .row:hover { background: var(--hover); }
  .row.on { background: var(--accent-tint); box-shadow: inset 3px 0 0 var(--accent); }
  .n { flex: none; min-width: 34px; color: var(--ink-3); font-size: 12.5px; font-weight: 400; }
  .t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .has { display: inline-flex; align-items: center; gap: 3px; font-size: 12px; color: var(--ink-3); font-weight: 400; }
  .go { background: var(--go); border-color: var(--go); color: #fff; font-weight: 600; }
  .none { padding: 16px; }
  footer { font-size: 12.5px; }
</style>
