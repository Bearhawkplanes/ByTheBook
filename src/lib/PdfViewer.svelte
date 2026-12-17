<script lang="ts">
  import { app } from './app.svelte';
  import { forget, outline, pageTexts, findIn, type OutlineEntry, type Hit } from './pdf';
  import PdfPage from './PdfPage.svelte';
  import Icon from './Icon.svelte';

  let pdfId = $state(app.pdfFor.pdf || app.doc?.pdfs[0]?.id || '');
  let page = $state(app.pdfFor.page || 1);
  let pages = $state(0);
  let zoom = $state(1); // 1 = page fits the width
  let pageBox = $state('');
  let side = $state<'' | 'contents' | 'search'>('');

  const pdfs = $derived(app.doc?.pdfs ?? []);
  const cur = $derived(pdfs.find((p) => p.id === pdfId));

  // A step asked for its page.
  $effect(() => {
    const r = app.pdfFor;
    if (r.n && r.pdf) { pdfId = r.pdf; page = r.page; }
  });
  $effect(() => { if (!pdfs.find((p) => p.id === pdfId)) pdfId = pdfs[0]?.id ?? ''; });
  $effect(() => { pageBox = String(page); });

  function go(n: number) {
    if (!pages) return;
    page = Math.max(1, Math.min(pages, n));
  }
  function goTo(pdf: string, n: number) {
    if (pdf !== pdfId) { pdfId = pdf; page = n; } else go(n);
  }

  async function addPdf() {
    const id = await app.addPdfs();
    if (id) { pdfId = id; page = 1; }
  }

  async function removePdf() {
    const p = cur;
    if (!p || !app.doc || !(await app.confirm(`Remove "${p.name}" from this checklist?`, 'Lines that point to it keep their page numbers.', 'Remove', true))) return;
    app.umark();
    app.doc.pdfs = app.doc.pdfs.filter((x) => x.id !== p.id);
    forget(p.id);
    app.touch();
  }

  // ---------- contents: the PDF's own and the person's bookmarks ----------
  let toc = $state<OutlineEntry[] | null>(null);
  $effect(() => {
    const id = pdfId;
    toc = null;
    if (!id || side !== 'contents') return;
    let stop = false;
    outline(id).then((o) => { if (!stop) toc = o; }).catch(() => { if (!stop) toc = []; });
    return () => { stop = true; };
  });

  async function addMark() {
    if (!cur) return;
    const t = (await app.prompt(`Bookmark page ${page}`, '', 'Add', 'A name for this page, like "Torque table" or "Chapter 4: Brakes".'))?.trim();
    if (!t || !cur) return;
    app.umark();
    cur.marks = [...(cur.marks ?? []), { p: page, t }].sort((a, b) => a.p - b.p);
    app.touch();
  }
  function removeMark(i: number) {
    if (!cur?.marks) return;
    app.umark();
    cur.marks = cur.marks.filter((_, k) => k !== i);
    app.touch();
  }

  // ---------- search across every PDF ----------
  let hits = $state<Hit[]>([]);
  let reading = $state('');
  let searchEl: HTMLInputElement | undefined = $state();
  $effect(() => {
    const q = app.pdfQuery.trim();
    const list = pdfs.map((p) => ({ ...p }));
    if (side !== 'search') return;
    if (q.length < 2) { hits = []; reading = ''; return; }
    let stop = false;
    const t = setTimeout(async () => {
      const out: Hit[] = [];
      for (const p of list) {
        try {
          const txt = await pageTexts(p.id, (d, of) => { if (!stop) reading = `Reading “${p.name}”, page ${d} of ${of}…`; });
          if (stop) return;
          out.push(...findIn(p.id, txt, q));
        } catch (e) { console.error(e); }
      }
      if (!stop) { hits = out; reading = ''; }
    }, 250);
    return () => { stop = true; clearTimeout(t); };
  });
  const nameOf = (id: string) => pdfs.find((p) => p.id === id)?.name ?? '';

  function openSide(s: 'contents' | 'search') {
    side = side === s ? '' : s;
    if (side === 'search') setTimeout(() => { searchEl?.focus(); searchEl?.select(); });
  }

  function openScreen() {
    app.pdfFor = { pdf: pdfId, page, n: app.pdfFor.n + 1 };
    app.pdfBig = true;
  }

  function key(e: KeyboardEvent) {
    if (app.ask || app.tab !== 'pdf' || app.pdfBig) return;
    if ((e.target as HTMLElement).closest('input,textarea,select')) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); go(page + 1); }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(page - 1); }
  }
</script>

<svelte:window onkeydown={key} />

<div class="pdf">
  <div class="bar">
    {#if pdfs.length > 1}
      <select class="input sel" bind:value={pdfId} onchange={() => (page = 1)} aria-label="PDF">
        {#each pdfs as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
      </select>
    {:else if pdfs.length}
      <span class="pname" title={pdfs[0].name}>{pdfs[0].name}</span>
    {/if}
    {#if pdfs.length}
      <span class="nav">
        <button class="btn sm ghost" onclick={() => go(page - 1)} disabled={page <= 1} aria-label="Previous page"><Icon name="back" size={16} /></button>
        <input class="input pg" bind:value={pageBox} aria-label="Page"
          onkeydown={(e) => { if (e.key === 'Enter') { go(parseInt(pageBox, 10) || page); (e.target as HTMLInputElement).blur(); } }}
          onblur={() => (pageBox = String(page))} />
        <span class="muted">of {pages || '…'}</span>
        <button class="btn sm ghost" onclick={() => go(page + 1)} disabled={page >= pages} aria-label="Next page"><Icon name="chev" size={16} /></button>
      </span>
      <span class="nav">
        <button class="btn sm ghost" onclick={() => (zoom = Math.max(0.5, +(zoom - 0.25).toFixed(2)))} aria-label="Zoom out"><Icon name="zoomout" size={17} /></button>
        <button class="btn sm ghost" onclick={() => (zoom = 1)} title="Fit width">{Math.round(zoom * 100)}%</button>
        <button class="btn sm ghost" onclick={() => (zoom = Math.min(4, +(zoom + 0.25).toFixed(2)))} aria-label="Zoom in"><Icon name="zoomin" size={17} /></button>
      </span>
      <span class="nav">
        <button class="btn sm ghost" class:on={side === 'contents'} onclick={() => openSide('contents')} title="Contents and bookmarks"><Icon name="list" size={17} /></button>
        <button class="btn sm ghost" class:on={side === 'search'} onclick={() => openSide('search')} title="Search every PDF"><Icon name="search" size={17} /></button>
      </span>
    {/if}
    <span class="sp"></span>
    {#if app.editing}
      {#if pdfs.length}<button class="btn sm ghost danger" onclick={removePdf} title="Remove this PDF"><Icon name="trash" size={15} /></button>{/if}
      <button class="btn sm" onclick={addPdf}><Icon name="plus" size={14} />Add PDF</button>
    {/if}
    {#if pdfs.length}
      <button class="btn sm ghost" onclick={openScreen} title="Open the PDF screen: page list, page names and linking pages to steps">
        <Icon name="expand" size={17} />
      </button>
    {/if}
  </div>

  {#if !pdfs.length}
    <div class="none">
      <Icon name="book" size={28} />
      <p>No manual attached to this checklist.</p>
      {#if app.editing}<button class="btn primary" onclick={addPdf}><Icon name="plus" size={16} />Add a PDF</button>
      {:else}<p class="muted">Switch to Edit to add one.</p>{/if}
    </div>
  {:else}
    <div class="main">
      {#if side}
        <aside class="side">
          {#if side === 'contents'}
            <div class="sh">Your bookmarks</div>
            {#each cur?.marks ?? [] as m, i (i)}
              <div class="ent mine" class:at={m.p === page}>
                <button onclick={() => go(m.p)}><span class="t">{m.t}</span><span class="p">{m.p}</span></button>
                <button class="rm" onclick={() => removeMark(i)} aria-label="Remove bookmark"><Icon name="x" size={13} /></button>
              </div>
            {/each}
            <button class="btn sm addm" onclick={addMark}><Icon name="plus" size={13} />Bookmark page {page}</button>
            <div class="sh">In the PDF</div>
            {#if toc === null}<p class="muted">Loading…</p>
            {:else if !toc.length}<p class="muted">This PDF has no contents list of its own.</p>
            {:else}
              {#each toc as o, i (i)}
                <button class="ent" style:padding-left="{8 + o.depth * 12}px" disabled={!o.p} onclick={() => go(o.p)}>
                  <span class="t">{o.t}</span><span class="p">{o.p || ''}</span>
                </button>
              {/each}
            {/if}
          {:else}
            <label class="q">
              <Icon name="search" size={15} />
              <input bind:this={searchEl} bind:value={app.pdfQuery} placeholder="Search every PDF" aria-label="Search the PDFs" />
            </label>
            {#if reading}<p class="muted">{reading}</p>
            {:else if app.pdfQuery.trim().length >= 2}
              <p class="muted cnt">{hits.length >= 300 ? '300+' : hits.length} {hits.length === 1 ? 'match' : 'matches'}{pdfs.length > 1 ? ` in ${pdfs.length} PDFs` : ''}</p>
            {/if}
            {#each hits as h, i (i)}
              <button class="hit" class:at={h.pdf === pdfId && h.page === page} onclick={() => goTo(h.pdf, h.page)}>
                <span class="where">{pdfs.length > 1 ? `${nameOf(h.pdf)} · ` : ''}page {h.page}</span>
                <span class="snip">{h.before}<mark>{h.match}</mark>{h.after}</span>
              </button>
            {/each}
            {#if !reading && app.pdfQuery.trim().length >= 2 && !hits.length}
              <p class="muted">No matches. Scanned PDFs (pictures of pages) have no words to search.</p>
            {/if}
          {/if}
        </aside>
      {/if}
      <PdfPage pdf={pdfId} bind:page bind:pages {zoom} query={side === 'search' ? app.pdfQuery : ''} />
    </div>
  {/if}
</div>

<style>
  .pdf { flex: 1; display: flex; flex-direction: column; min-height: 0; }
  .bar { display: flex; align-items: center; gap: 10px; padding: 8px 14px; border-bottom: 1px solid var(--rule); flex: none; flex-wrap: wrap; }
  .sel { width: auto; max-width: 220px; padding: 4px 8px; }
  .pname { max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; font-size: 13.5px; }
  .nav { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; }
  .nav .on { background: var(--accent-tint); color: var(--accent); }
  .pg { width: 52px; padding: 3px 6px; text-align: center; }
  .sp { flex: 1; }
  .main { flex: 1; display: flex; min-height: 0; }
  .side { width: 250px; flex: none; overflow: auto; border-right: 1px solid var(--rule); padding: 8px 8px 16px; display: flex; flex-direction: column; gap: 1px; background: var(--sheet); }
  .sh { font-size: 11.5px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-3); padding: 10px 8px 4px; }
  .ent { display: flex; align-items: baseline; gap: 8px; width: 100%; text-align: left; background: none; border: 0; border-radius: 4px; padding: 5px 8px; color: var(--ink); font-size: 13px; }
  .ent:hover:not(:disabled) { background: var(--hover); }
  .ent:disabled { color: var(--ink-3); }
  .ent.at, .hit.at { background: var(--accent-tint); }
  .ent .t { flex: 1; overflow: hidden; text-overflow: ellipsis; }
  .ent .p { color: var(--ink-3); font-variant-numeric: tabular-nums; font-size: 12px; }
  .mine { padding: 0; }
  .mine > button:first-child { flex: 1; display: flex; gap: 8px; background: none; border: 0; text-align: left; padding: 5px 8px; color: var(--ink); font-size: 13px; min-width: 0; }
  .mine .rm { background: none; border: 0; color: var(--ink-3); padding: 4px 6px; visibility: hidden; }
  .mine:hover .rm { visibility: visible; }
  .mine:hover { background: var(--hover); }
  .addm { align-self: flex-start; margin: 4px 8px; }
  .side p { font-size: 13px; padding: 4px 8px; margin: 0; }
  .q { display: flex; align-items: center; gap: 6px; border: 1px solid var(--rule-2); border-radius: var(--radius); padding: 0 8px; color: var(--ink-3); margin: 2px 0 6px; background: var(--paper); }
  .q:focus-within { border-color: var(--accent); }
  .q input { flex: 1; border: 0; background: none; outline: none; height: 30px; color: var(--ink); font: inherit; min-width: 0; }
  .cnt { font-size: 12.5px; }
  .hit { text-align: left; background: none; border: 0; border-radius: 4px; padding: 6px 8px; display: flex; flex-direction: column; gap: 2px; color: var(--ink); }
  .hit:hover { background: var(--hover); }
  .where { font-size: 11.5px; font-weight: 600; color: var(--ink-3); }
  .snip { font-size: 12.5px; color: var(--ink-2); line-height: 1.35; overflow-wrap: anywhere; }
  mark { background: color-mix(in srgb, var(--accent) 35%, transparent); color: var(--ink); border-radius: 2px; }
  .none { margin: auto; text-align: center; color: var(--ink-2); display: flex; flex-direction: column; align-items: center; gap: 4px; }
</style>
