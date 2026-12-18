<script lang="ts">
  // The PDF tab on the right: the selected line's pages stacked, or the whole PDF a page at a time
  // (◀ ▶, ←/→) with "Add to step". The highlighter marks text on any page, scanned or not.
  import { app } from './app.svelte';
  import { load, forget } from './pdf';
  import { pageList, pdfOf } from './model';
  import PdfSheet from './PdfSheet.svelte';
  import Icon from './Icon.svelte';

  const pdfs = $derived(app.doc?.pdfs ?? []);
  const w = $derived(app.selected);
  const it = $derived(w?.item ?? null);

  // The line's own pages, else its main item's.
  const own = $derived(it ? pageList(it.page) : []);
  const fromMain = $derived(!own.length && w?.parent ? pageList(w.parent.page) : []);
  const linked = $derived(own.length ? own : fromMain);
  const linkedPdf = $derived(w && app.doc ? pdfOf(app.doc, w.item, w.parent) : '');

  let mode = $state<'step' | 'all'>('all');
  let pdfId = $state(app.pdfFor.pdf || app.doc?.pdfs[0]?.id || '');
  let pages = $state(0);
  let ratio = $state(11 / 8.5);
  let marking = $state(false);
  let wrap: HTMLDivElement | undefined = $state();
  let shown = $state(1);
  let goBox = $state('');
  let sw = $state(0), sh = $state(0);
  // The whole page fits: as wide as the space allows, unless that makes it too tall.
  const fitW = $derived(Math.max(200, Math.min(sw - 36, (sh - 56) / ratio)));
  $effect(() => { app.pdfAll = mode === 'all' && pdfs.length > 0; return () => { app.pdfAll = false; }; });
  $effect(() => { goBox = String(shown); });
  function show(n: number) { shown = Math.max(1, Math.min(pages || 1, n)); }
  function key(e: KeyboardEvent) {
    if (!app.pdfAll || app.tab !== 'pdf' || app.pdfBig || app.ask || app.settingsOpen || app.keysOpen || e.ctrlKey || e.altKey || e.metaKey) return;
    if ((e.target as HTMLElement).closest?.('input,textarea,select')) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); show(shown + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); show(shown - 1); }
  }

  // A new line: show its pages if it has some.
  $effect(() => {
    app.sel;
    mode = linked.length ? 'step' : 'all';
    if (linked.length && linkedPdf) pdfId = linkedPdf;
  });
  $effect(() => { if (!pdfs.find((p) => p.id === pdfId)) pdfId = pdfs[0]?.id ?? ''; });
  $effect(() => {
    const id = pdfId;
    pages = 0;
    if (!id) return;
    let stop = false;
    load(id).then(async (d) => {
      if (stop) return;
      pages = d.numPages;
      const v = (await d.getPage(1)).getViewport({ scale: 1 });
      if (!stop) ratio = v.height / v.width;
    }).catch(() => {});
    return () => { stop = true; };
  });

  // Something asked for a page (a line's "open page", the PDF screen closing): go there.
  $effect(() => {
    const r = app.pdfFor;
    if (!r.n || !r.pdf) return;
    pdfId = r.pdf;
    if (mode === 'all' || !linked.includes(r.page)) mode = 'all';
    if (mode === 'all') shown = r.page;
    else setTimeout(() => scrollTo(r.page), 60);
  });

  function scrollTo(n: number) {
    const el = wrap?.querySelector<HTMLElement>(`[data-page="${n}"]`);
    if (el && wrap) wrap.scrollTo({ top: wrap.scrollTop + el.getBoundingClientRect().top - wrap.getBoundingClientRect().top - 8 });
  }
  function onScroll() {
    if (!wrap) return;
    const mid = wrap.getBoundingClientRect().top + wrap.clientHeight * 0.35;
    let n = shown;
    for (const el of wrap.querySelectorAll<HTMLElement>('[data-page]')) {
      if (el.getBoundingClientRect().top <= mid) n = Number(el.dataset.page);
      else break;
    }
    shown = n;
  }
  function go() {
    const n = parseInt(goBox, 10);
    if (!n) { goBox = String(shown); return; }
    mode = 'all';
    show(n);
  }

  const onStep = (n: number) => !!it && own.includes(n) && linkedPdf === pdfId;
  function add(n: number) { if (it) app.addPageTo(it.id, pdfId, n); }
  function remove(n: number) { if (it) app.removePageFrom(it.id, n); }

  async function addPdf() {
    const id = await app.addPdfs();
    if (id) { pdfId = id; mode = 'all'; }
  }
  async function removePdf() {
    const p = pdfs.find((x) => x.id === pdfId);
    if (!p || !app.doc || !(await app.confirm(`Remove "${p.name}" from this checklist?`, 'Lines that point to it keep their page numbers.', 'Remove', true))) return;
    app.umark();
    app.doc.pdfs = app.doc.pdfs.filter((x) => x.id !== p.id);
    forget(p.id);
    app.touch();
  }
  function openScreen() {
    app.pdfFor = { pdf: pdfId, page: mode === 'all' ? shown : linked[0] ?? 1, n: app.pdfFor.n + 1 };
    app.pdfBig = true;
  }
  const nameOf = (id: string) => pdfs.find((p) => p.id === id)?.name ?? '';
  const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
</script>

<svelte:window onkeydown={key} />

<div class="pdf">
  <div class="bar">
    {#if pdfs.length}
      <div class="seg">
        <button class:on={mode === 'step'} disabled={!linked.length} onclick={() => (mode = 'step')}
          title={linked.length ? 'The pages linked to the selected line' : 'The selected line has no pages yet'}>
          {w?.parent ? 'This step' : 'This item'}{#if linked.length}<span class="n">{linked.length}</span>{/if}
        </button>
        <button class:on={mode === 'all'} onclick={() => (mode = 'all')}>Whole PDF</button>
      </div>
      {#if pdfs.length > 1}
        <select class="input sel" bind:value={pdfId} aria-label="PDF" onchange={() => { mode = 'all'; shown = 1; }}>
          {#each pdfs as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
        </select>
      {/if}
      {#if mode === 'all'}
        <span class="nav">
          <button class="btn sm" onclick={() => show(shown - 1)} disabled={shown <= 1} aria-label="Previous page" title="Previous page (←)"><Icon name="back" size={15} /></button>
          <input class="input pg" bind:value={goBox} aria-label="Page number" onkeydown={(e) => { if (e.key === 'Enter') { go(); (e.target as HTMLInputElement).blur(); } }} onblur={go} />
          <span class="where">of {pages || '…'}</span>
          <button class="btn sm" onclick={() => show(shown + 1)} disabled={shown >= pages} aria-label="Next page" title="Next page (→)"><Icon name="chev" size={15} /></button>
        </span>
      {/if}
      <span class="sp"></span>
      <button class="btn sm" class:on={marking} aria-pressed={marking} onclick={() => (marking = !marking)}
        title={marking ? 'Stop highlighting' : 'Highlighter: drag over text on a page. Click a highlight to remove it.'}>
        <Icon name="pencil" size={14} />{marking ? 'Highlighting' : 'Highlight'}
      </button>
      {#if app.editing}
        <button class="btn sm ghost danger" onclick={removePdf} title="Remove this PDF from the checklist" aria-label="Remove this PDF"><Icon name="trash" size={15} /></button>
        <button class="btn sm ghost" onclick={addPdf} title="Add a PDF"><Icon name="plus" size={14} />PDF</button>
      {/if}
      <button class="btn sm ghost" onclick={openScreen} title="Open the PDF screen: page list, page names, search" aria-label="Open the PDF screen"><Icon name="expand" size={17} /></button>
    {/if}
  </div>

  {#if !pdfs.length}
    <div class="none">
      <Icon name="book" size={28} />
      <p>No PDF in this checklist yet.</p>
      <button class="btn primary" onclick={addPdf}><Icon name="plus" size={16} />Add a PDF</button>
    </div>
  {:else}
    {#if mode === 'all' && !it}
      <p class="tip">Select a step on the left, then press <b>Add to step</b> on its page here.</p>
    {:else if mode === 'step' && fromMain.length}
      <p class="tip">These are the main item's pages. Use <b>Whole PDF</b> to give this step its own.</p>
    {/if}
    {#if mode === 'step'}
    <div class="pages" bind:this={wrap} onscroll={onScroll}>
        {#each linked as n (linkedPdf + n)}
          <PdfSheet pdf={linkedPdf} page={n} {marking}>
            {#snippet head()}
              <div class="ph">
                <b>Page {n}</b>{#if pdfs.length > 1}<span class="muted">{nameOf(linkedPdf)}</span>{/if}
                <span class="sp"></span>
                {#if own.length}<button class="btn sm ghost" onclick={() => remove(n)} title="Take this page off the line"><Icon name="x" size={13} />Remove from step</button>{/if}
              </div>
            {/snippet}
          </PdfSheet>
        {/each}
    </div>
    {/if}
    {#if mode === 'all'}
      <div class="one" bind:clientWidth={sw} bind:clientHeight={sh}>
        {#if pages && sw}
          {@const n = shown}
          <div class="fit" style:width="{fitW}px">
            {#key pdfId + n}
              <PdfSheet pdf={pdfId} page={n} {marking}>
                {#snippet head()}
                  <div class="ph">
                    <b>Page {n}</b>
                    <span class="sp"></span>
                    {#if it}
                      {#if onStep(n)}
                        <span class="on-step"><Icon name="check" size={13} />On this step</span>
                        <button class="btn sm ghost" onclick={() => remove(n)}>Remove</button>
                      {:else}
                        <button class="btn sm accent" onclick={() => add(n)} title="Add page {n} to “{it.text}”"><Icon name="plus" size={13} />Add to step</button>
                      {/if}
                    {/if}
                  </div>
                {/snippet}
              </PdfSheet>
            {/key}
          </div>
        {:else}
          <p class="muted tip">Loading…</p>
        {/if}
      </div>
    {/if}
  {/if}
</div>

<style>
  .pdf { flex: 1; display: flex; flex-direction: column; min-height: 0; }
  .bar { display: flex; align-items: center; gap: 8px; padding: 8px 14px; border-bottom: 1px solid var(--rule); flex: none; flex-wrap: wrap; }
  .seg { display: flex; border: 1px solid var(--rule-2); border-radius: var(--radius); overflow: hidden; }
  .seg button { display: inline-flex; align-items: center; gap: 6px; border: 0; background: var(--sheet); padding: 5px 11px; font-size: 13px; color: var(--ink-2); }
  .seg button.on { background: var(--primary-bg); color: var(--primary-ink); font-weight: 600; }
  .seg button:disabled { opacity: 0.5; cursor: default; }
  .n { font-size: 11px; background: color-mix(in srgb, currentColor 18%, transparent); padding: 0 6px; border-radius: 8px; }
  .sel { width: auto; max-width: 200px; padding: 4px 8px; }
  .where { font-size: 13px; color: var(--ink-3); white-space: nowrap; }
  .pg { width: 52px; padding: 4px 6px; text-align: center; }
  .sp { flex: 1; }
  .tip { margin: 0; padding: 8px 16px; font-size: 13px; color: var(--ink-2); background: var(--accent-tint); border-bottom: 1px solid var(--rule); }
  .pages { flex: 1; overflow: auto; padding: 14px 18px 40vh; background: var(--pdf-bg); display: flex; flex-direction: column; gap: 22px; min-height: 0; }
  .one { flex: 1; min-height: 0; overflow: auto; background: var(--pdf-bg); display: flex; justify-content: center; align-items: flex-start; padding: 8px 18px 14px; }
  .fit { flex: none; }
  .nav { display: inline-flex; align-items: center; gap: 5px; }
  .nav .btn { padding: 0 7px; }
  .ph { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--ink); min-height: 30px; }
  .ph .muted { font-size: 12.5px; }
  .on-step { display: inline-flex; align-items: center; gap: 4px; color: var(--go); font-weight: 600; font-size: 12.5px; }
  .none { margin: auto; text-align: center; color: var(--ink-2); display: flex; flex-direction: column; align-items: center; gap: 6px; }
</style>
