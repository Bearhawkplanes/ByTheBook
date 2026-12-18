<script lang="ts">
  // The PDF screen: the checklist's PDFs and search on the left, every page in a scrolling stack in the
  // middle, the page list on the right. "Add to step" on a page goes back to the checklist to pick the step.
  import { app } from './app.svelte';
  import { load, forget, outline, pageTexts, findIn, pageLabels, pagesByLabel, type OutlineEntry } from './pdf';
  import { linkedPages, pageLabel, type Linked } from './model';
  import PdfSheet from './PdfSheet.svelte';
  import Icon from './Icon.svelte';

  const pdfs = $derived(app.doc?.pdfs ?? []);
  let pdfId = $state(app.pdfFor.pdf || app.doc?.pdfs[0]?.id || '');
  let page = $state(app.pdfFor.page || 1); // the page in view
  let pages = $state(0);
  let zoom = $state(1);
  let marking = $state(false);
  let pageBox = $state('');
  let nameBox = $state('');
  let searchEl: HTMLInputElement | undefined = $state();
  let listEl: HTMLDivElement | undefined = $state();
  let stackEl: HTMLDivElement | undefined = $state();

  const cur = $derived(pdfs.find((p) => p.id === pdfId));
  $effect(() => { if (!pdfs.find((p) => p.id === pdfId)) pdfId = pdfs[0]?.id ?? ''; });
  $effect(() => {
    const id = pdfId;
    pages = 0;
    if (!id) return;
    let stop = false;
    load(id).then((d) => { if (!stop) pages = d.numPages; }).catch(() => {});
    return () => { stop = true; };
  });
  // Opened at a page (or asked for one while open).
  $effect(() => {
    const r = app.pdfFor;
    if (r.n && r.pdf) { pdfId = r.pdf; page = r.page; setTimeout(() => show(r.page), 80); }
  });
  $effect(() => { pageBox = String(page); });
  const nameOfPage = (p: number) => cur?.marks?.find((m) => m.p === p)?.t ?? '';
  $effect(() => { nameBox = nameOfPage(page); });

  let holdUntil = 0;
  /** Scrolls the stack to page `n`. */
  function show(n: number) {
    if (pages) n = Math.max(1, Math.min(pages, n));
    page = n;
    holdUntil = performance.now() + 400;
    const el = stackEl?.querySelector<HTMLElement>(`[data-page="${n}"]`);
    if (el && stackEl) stackEl.scrollTo({ top: stackEl.scrollTop + el.getBoundingClientRect().top - stackEl.getBoundingClientRect().top - 10 });
  }
  function goTo(pdf: string, n: number) {
    if (pdf !== pdfId) { pdfId = pdf; page = n; setTimeout(() => show(n), 120); } else show(n);
  }
  function onScroll() {
    if (!stackEl || performance.now() < holdUntil) return;
    const mid = stackEl.getBoundingClientRect().top + stackEl.clientHeight * 0.3;
    let n = 1;
    for (const el of stackEl.querySelectorAll<HTMLElement>('[data-page]')) {
      if (el.getBoundingClientRect().top <= mid) n = Number(el.dataset.page);
      else break;
    }
    if (n !== page) page = n;
  }
  function close() {
    app.pdfFor = { pdf: pdfId, page, n: app.pdfFor.n + 1 };
    app.pdfBig = false;
  }

  /** "Add to step": back to the checklist, where the next line clicked gets this page. */
  function addToStep(n: number) {
    if (!pdfId) return;
    app.pickPage = { pdf: pdfId, page: n };
    close();
  }

  // ---------- the words of each page (read once, kept in the checklist file) ----------
  let texts = $state<Record<string, string[]>>({});
  let reading = $state<Record<string, string>>({});
  function index(id: string) {
    if (texts[id] || reading[id]) return;
    reading[id] = 'Reading…';
    pageTexts(id, (d, of) => (reading[id] = `Reading page ${d} of ${of}…`))
      .then((t) => { texts[id] = t; })
      .catch(() => { texts[id] = []; })
      .finally(() => { delete reading[id]; });
  }
  $effect(() => { if (pdfId) index(pdfId); });

  // ---------- the PDF's own contents, for the page list's groups ----------
  let toc = $state<OutlineEntry[]>([]);
  $effect(() => {
    const id = pdfId;
    toc = [];
    if (!id) return;
    let stop = false;
    outline(id).then((o) => { if (!stop) toc = o; }).catch(() => {});
    return () => { stop = true; };
  });
  // The PDF's own page numbers ("ii", "2"), and how rows are numbered (remembered).
  let labels = $state<string[] | null>(null);
  $effect(() => {
    const id = pdfId;
    labels = null;
    if (!id) return;
    let stop = false;
    pageLabels(id).then((l) => { if (!stop) labels = l; });
    return () => { stop = true; };
  });
  let numMode = $state<'both' | 'book' | 'file'>((localStorage.getItem('btb.pageNums') as 'both' | 'book' | 'file') || 'both');
  $effect(() => { localStorage.setItem('btb.pageNums', numMode); });
  const own = (p: number) => { const l = labels?.[p - 1]; return l && l !== String(p) ? l : ''; };
  const pn = (p: number) => numMode === 'file' ? `p.${p}` : numMode === 'book' ? `p.${labels?.[p - 1] || p}` : own(p) ? `p.${p} (${own(p)})` : `p.${p}`;

  // Your own chapters win over the PDF's bookmarks; then every bookmark shows as a name on its page.
  const mine = $derived(cur?.ch ?? []);
  const bookmarkOn = (p: number) => (mine.length ? toc : toc.filter((o) => o.depth > 0)).filter((o) => o.p === p).map((o) => o.t)[0] ?? '';
  type Group = { t: string; from: number; to: number; own?: number };
  const groups = $derived.by((): Group[] => {
    const n = pages;
    if (!n) return [];
    if (mine.length) {
      const out: Group[] = [];
      if (mine[0].p > 1) out.push({ t: '', from: 1, to: Math.min(n, mine[0].p - 1) });
      mine.forEach((c, i) => {
        if (c.p > n) return;
        const to = Math.min(n, (mine[i + 1]?.p ?? n + 1) - 1);
        const t = c.t.replace(/\b\w/g, (x) => x.toUpperCase());
        out.push({ t: `Chapter ${i + 1}: ${t}`, from: c.p, to, own: i });
      });
      return out;
    }
    const heads = toc.filter((o) => o.depth === 0 && o.p > 0).sort((a, b) => a.p - b.p);
    const out: Group[] = [];
    let start = 1;
    if (heads.length && heads[0].p > 1) out.push({ t: '', from: 1, to: heads[0].p - 1 });
    heads.forEach((h, i) => {
      if (h.p < start) return;
      const end = (heads.slice(i + 1).find((x) => x.p > h.p)?.p ?? n + 1) - 1;
      out.push({ t: h.t, from: h.p, to: Math.min(end, n) });
      start = end + 1;
    });
    if (!out.length) out.push({ t: '', from: 1, to: n });
    return out;
  });
  let folded = $state<Record<string, boolean>>({});
  const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

  const linked = $derived(app.doc && pdfId ? linkedPages(app.doc, pdfId) : new Map<number, Linked[]>());
  const label = (p: number) => nameOfPage(p) || bookmarkOn(p) || pageLabel(texts[pdfId]?.[p - 1] ?? '');

  $effect(() => {
    const p = page;
    const g = groups.find((x) => p >= x.from && p <= x.to);
    if (g && folded[pdfId + g.from]) folded[pdfId + g.from] = false;
    queueMicrotask(() => listEl?.querySelector(`[data-p="${p}"]`)?.scrollIntoView({ block: 'nearest' }));
  });

  // ---------- naming pages ----------
  function nameIt() {
    if (!cur) return;
    const t = nameBox.trim();
    if (t === nameOfPage(page)) return;
    app.umark();
    const rest = (cur.marks ?? []).filter((m) => m.p !== page);
    cur.marks = t ? [...rest, { p: page, t }].sort((a, b) => a.p - b.p) : rest;
    app.touch();
    app.say(t ? `Page ${page} named “${t}”.` : `Name taken off page ${page}.`);
  }

  // ---------- your own chapters, coloured rows ----------
  const ROW_COLORS = [['#f5d90a', 'Yellow'], ['#e5484d', 'Red'], ['#3e8ef7', 'Blue'], ['#30a46c', 'Green'], ['#c264d6', 'Purple']];
  const rowColor = (p: number) => cur?.rc?.find((r) => r.p === p)?.c ?? '';
  function colorPage(p: number, c: string) {
    if (!cur) return;
    app.umark();
    const rest = (cur.rc ?? []).filter((r) => r.p !== p);
    cur.rc = c ? [...rest, { p, c }] : rest;
    if (!cur.rc.length) delete cur.rc;
    app.touch();
  }
  async function addChapter() {
    if (!cur) return;
    const t = (await app.prompt(`Chapter starting at page ${page}`, '', 'Add', 'It runs until the next chapter. Your chapters replace the PDF\'s own in the page list.'))?.trim();
    if (!t) return;
    app.umark();
    cur.ch = [...(cur.ch ?? []).filter((c) => c.p !== page), { p: page, t }].sort((a, b) => a.p - b.p);
    app.touch();
  }
  let chMenu = $state<{ x: number; y: number; i: number } | null>(null);
  async function chapterDo(what: 'rename' | 'move' | 'delete') {
    const i = chMenu!.i;
    chMenu = null;
    const c = cur?.ch?.[i];
    if (!cur || !c) return;
    if (what === 'rename') {
      const t = (await app.prompt('Rename chapter', c.t, 'Rename'))?.trim();
      if (!t || t === c.t) return;
      app.umark();
      cur.ch = cur.ch!.map((x, k) => (k === i ? { ...x, t } : x));
    } else if (what === 'move') {
      app.umark();
      cur.ch = cur.ch!.map((x, k) => (k === i ? { ...x, p: page } : x)).sort((a, b) => a.p - b.p);
    } else {
      if (!(await app.confirm(`Delete the chapter “${c.t}”?`, 'Its pages stay; they join the chapter before it.', 'Delete', true))) return;
      app.umark();
      cur.ch = cur.ch!.filter((_, k) => k !== i);
      if (!cur.ch.length) delete cur.ch;
    }
    app.touch();
  }
  let optsOpen = $state(false);
  let onlyMatches = $state(localStorage.getItem('btb.onlyMatches') === '1');
  $effect(() => { localStorage.setItem('btb.onlyMatches', onlyMatches ? '1' : '0'); });

  // ---------- the PDFs ----------
  async function addPdf() {
    const id = await app.addPdfs();
    if (id) { pdfId = id; page = 1; }
  }
  async function removePdf(id: string) {
    const p = pdfs.find((x) => x.id === id);
    if (!p || !app.doc || !(await app.confirm(`Remove "${p.name}" from this checklist?`, 'Lines that point to it keep their page numbers.', 'Remove', true))) return;
    app.umark();
    app.doc.pdfs = app.doc.pdfs.filter((x) => x.id !== id);
    forget(id);
    app.touch();
  }
  async function renamePdf(id: string) {
    const p = pdfs.find((x) => x.id === id);
    const t = (await app.prompt('Rename PDF', p?.name ?? '', 'Rename'))?.trim();
    if (!t || !p || t === p.name) return;
    app.umark();
    p.name = t;
    app.touch();
  }

  // ---------- search: page numbers, page names and words, in every PDF ----------
  type Res = { pdf: string; page: number; kind: 'page' | 'name' | 'word'; text: string; before?: string; after?: string };
  let results = $state<Res[]>([]);
  let searching = $state(false);
  $effect(() => {
    const q = app.pdfQuery.trim();
    const list = pdfs.map((p) => ({ id: p.id, marks: [...(p.marks ?? [])], ch: [...(p.ch ?? [])] }));
    const id = pdfId, n = pages, lab = labels, tocNow = [...toc];
    if (!q) { results = []; searching = false; return; }
    let stop = false;
    const t = setTimeout(async () => {
      const out: Res[] = [];
      const num = /^\d+$/.test(q) ? parseInt(q, 10) : 0;
      if (num && id && num <= (n || num)) out.push({ pdf: id, page: num, kind: 'page', text: `Go to page ${num}` });
      for (const p of pagesByLabel(lab, q)) if (p !== num) out.push({ pdf: id, page: p, kind: 'page', text: `Printed page ${lab![p - 1]} (p.${p})` });
      const low = q.toLowerCase();
      for (const p of list) for (const m of p.marks) if (m.t.toLowerCase().includes(low)) out.push({ pdf: p.id, page: m.p, kind: 'name', text: m.t });
      for (const p of list) for (const c of p.ch) if (c.t.toLowerCase().includes(low)) out.push({ pdf: p.id, page: c.p, kind: 'name', text: `Chapter: ${c.t}` });
      for (const o of tocNow) if (o.p > 0 && o.t.toLowerCase().includes(low)) out.push({ pdf: id, page: o.p, kind: 'name', text: `Bookmark: ${o.t}` });
      if (q.length >= 2) {
        searching = true;
        for (const p of list) {
          index(p.id);
          try {
            const txt = await pageTexts(p.id);
            if (stop) return;
            for (const h of findIn(p.id, txt, q, 200)) out.push({ pdf: p.id, page: h.page, kind: 'word', text: h.match, before: h.before, after: h.after });
          } catch (e) { console.error(e); }
        }
      }
      if (!stop) { results = out; searching = false; hit = -1; }
    }, 220);
    return () => { stop = true; clearTimeout(t); };
  });
  const pdfName = (id: string) => pdfs.find((p) => p.id === id)?.name ?? '';

  // ---------- stepping through the matches, one word at a time ----------
  let hit = $state(-1);
  const words = $derived(results.filter((r) => r.kind === 'word'));
  function stepHit(d: number) {
    if (!words.length) return;
    hit = hit < 0 ? (d > 0 ? 0 : words.length - 1) : (hit + d + words.length) % words.length;
    const r = words[hit];
    goTo(r.pdf, r.page);
  }
  /** Which match on page `p` is the current one (its place among that page's matches), or -1. */
  const curOn = (p: number) => {
    const r = words[hit];
    if (!r || r.pdf !== pdfId || r.page !== p) return -1;
    return words.slice(0, hit).filter((x) => x.pdf === r.pdf && x.page === r.page).length;
  };
  const matchPages = $derived(new Set(results.filter((r) => r.pdf === pdfId).map((r) => r.page)));
  const searchingNow = $derived(!!app.pdfQuery.trim() && results.length > 0);

  /** A step linked to a page: open it in the checklist. */
  function pick(id: string) {
    app.select(id);
    close();
  }

  function key(e: KeyboardEvent) {
    if (app.ask || app.settingsOpen) return;
    const k = e.key;
    const t = e.target instanceof Element ? e.target : null;
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'f') { e.preventDefault(); searchEl?.focus(); searchEl?.select(); return; }
    if (k === 'Escape') {
      e.preventDefault();
      if (t?.closest('input')) { (t as HTMLElement).blur(); return; }
      if (marking) { marking = false; return; }
      close();
      return;
    }
    if (t?.closest('input,textarea,select') || e.ctrlKey || e.altKey || e.metaKey) return;
    if (k === 'ArrowRight' || k === 'PageDown') { e.preventDefault(); show(page + 1); }
    else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); show(page - 1); }
    else if (k === 'Home' || k === 'End') { e.preventDefault(); show(k === 'Home' ? 1 : pages); }
    else if (k.toLowerCase() === 'a') { e.preventDefault(); addToStep(page); }
    else if (k.toLowerCase() === 'h') { e.preventDefault(); marking = !marking; }
  }
</script>

<svelte:window onkeydown={key} onmousedown={(e) => { const t = e.target as HTMLElement; if (optsOpen && !t.closest('.optwrap')) optsOpen = false; if (chMenu && !t.closest('.chmenu')) chMenu = null; }} />

{#if chMenu}
  <div class="chmenu" role="menu" style:left="{chMenu.x}px" style:top="{chMenu.y}px">
    <button role="menuitem" onclick={() => chapterDo('rename')}><Icon name="pencil" size={14} />Rename…</button>
    <button role="menuitem" onclick={() => chapterDo('move')}><Icon name="book" size={14} />Start it at page {page}</button>
    <button role="menuitem" class="del" onclick={() => chapterDo('delete')}><Icon name="trash" size={14} />Delete</button>
  </div>
{/if}

<div class="screen">
  <header class="top">
    <button class="back" onclick={close} title="Back to the checklist (Esc)"><Icon name="back" size={16} />Checklist</button>
    <div class="ttl"><b>{app.doc?.name}</b><span>PDFs</span></div>
    <span class="sp"></span>
    <button class="tool cog" onclick={() => (app.settingsOpen = true)} title="Settings" aria-label="Settings"><Icon name="gear" size={24} stroke={1.75} /></button>
  </header>

  <div class="cols">
    <aside class="left">
      <div class="h">PDFs in this checklist</div>
      {#each pdfs as p (p.id)}
        <div class="doc" class:on={p.id === pdfId}>
          <button class="dn" onclick={() => { if (p.id !== pdfId) { pdfId = p.id; page = 1; } }} title={p.name}>
            <Icon name="book" size={15} /><span>{p.name}</span>
          </button>
          {#if app.editing}
            <button class="dx" onclick={() => renamePdf(p.id)} title="Rename" aria-label="Rename {p.name}"><Icon name="pencil" size={13} /></button>
            <button class="dx" onclick={() => removePdf(p.id)} title="Remove from this checklist" aria-label="Remove {p.name}"><Icon name="x" size={14} /></button>
          {/if}
        </div>
      {/each}
      <button class="btn sm addp" onclick={addPdf}><Icon name="plus" size={14} />Add PDF…</button>

      <div class="h">Search results <span class="muted">(all PDFs)</span></div>
      {#if app.pdfQuery.trim()}
        {#if searching}<p class="muted note">Searching…</p>
        {:else if !results.length}<p class="muted note">Nothing found. Scanned PDFs (pictures of pages) have no words to search: name their pages to find them.</p>
        {:else}<p class="muted note">{results.length >= 200 ? '200+' : results.length} found</p>{/if}
        <div class="results">
          {#each results as r, i (i)}
            <button class="res" class:at={r.pdf === pdfId && r.page === page} class:cur={r.kind === 'word' && words[hit] === r} onclick={() => { if (r.kind === 'word') hit = words.indexOf(r); goTo(r.pdf, r.page); }}>
              <span class="rw">{r.kind === 'name' ? 'Page name · ' : ''}{pdfs.length > 1 ? `${pdfName(r.pdf)} · ` : ''}p.{r.page}</span>
              {#if r.kind === 'word'}<span class="snip">{r.before}<mark>{r.text}</mark>{r.after}</span>
              {:else}<span class="snip strong">{r.text}</span>{/if}
            </button>
          {/each}
        </div>
      {:else}
        <p class="muted note">Search the page numbers, page names and words of every PDF in this checklist.</p>
      {/if}
      <div class="h">Adding pages to steps</div>
      <p class="muted note">Scroll to the page and press <b>Add to step</b> (or A), then click the step in the checklist. Or select a step first and use the PDF tab beside the checklist.</p>
    </aside>

    <main class="mid">
      {#if !pdfs.length}
        <div class="none">
          <Icon name="book" size={30} />
          <p>No PDF in this checklist yet.</p>
          <button class="btn primary" onclick={addPdf}><Icon name="plus" size={16} />Add a PDF</button>
        </div>
      {:else}
        <div class="find">
          <Icon name="search" size={16} />
          <input bind:this={searchEl} bind:value={app.pdfQuery} placeholder="Search page numbers, names and words…" aria-label="Search the PDFs"
            onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); stepHit(e.shiftKey ? -1 : 1); } }} />
          {#if words.length}
            <span class="hits">
              <button class="clr" onclick={() => stepHit(-1)} aria-label="Previous match" title="Previous match (Shift+Enter)"><Icon name="back" size={14} /></button>
              <span>{hit < 0 ? '–' : hit + 1} of {words.length >= 200 ? '200+' : words.length}</span>
              <button class="clr" onclick={() => stepHit(1)} aria-label="Next match" title="Next match (Enter)"><Icon name="chev" size={14} /></button>
            </span>
          {/if}
          {#if app.pdfQuery}<button class="clr" onclick={() => (app.pdfQuery = '')} aria-label="Clear the search"><Icon name="x" size={14} /></button>{/if}
          <span class="idx">{reading[pdfId] ?? (texts[pdfId] ? (texts[pdfId].some((t) => t.trim()) ? 'Indexed' : 'Scanned: no words') : '')}</span>
        </div>
        <div class="tools">
          <button class="btn" onclick={() => show(page - 1)} disabled={page <= 1} aria-label="Previous page" title="Previous page (←)"><Icon name="back" size={16} /></button>
          <input class="input pg" bind:value={pageBox} aria-label="Page number"
            onkeydown={(e) => { if (e.key === 'Enter') { show(parseInt(pageBox, 10) || page); (e.target as HTMLInputElement).blur(); } }}
            onblur={() => (pageBox = String(page))} />
          <span class="of">of {pages || '…'}</span>
          <button class="btn" onclick={() => show(page + 1)} disabled={page >= pages} aria-label="Next page" title="Next page (→)"><Icon name="chev" size={16} /></button>
          <span class="gap"></span>
          <button class="btn" onclick={() => (zoom = Math.max(0.5, +(zoom - 0.25).toFixed(2)))} aria-label="Zoom out"><Icon name="zoomout" size={16} /></button>
          <button class="btn zl" onclick={() => (zoom = 1)} title="Fit the width">{Math.round(zoom * 100)}%</button>
          <button class="btn" onclick={() => (zoom = Math.min(3, +(zoom + 0.25).toFixed(2)))} aria-label="Zoom in"><Icon name="zoomin" size={16} /></button>
          <span class="gap"></span>
          <button class="btn" class:on={marking} aria-pressed={marking} onclick={() => (marking = !marking)} title="Highlighter (H): drag over text on a page, click a highlight to remove it">
            <Icon name="pencil" size={14} />{marking ? 'Highlighting' : 'Highlight'}
          </button>
          <span class="gap"></span>
          <input class="input nm" bind:value={nameBox} placeholder="Name page {page}" aria-label="Name of page {page}"
            onkeydown={(e) => { if (e.key === 'Enter') { nameIt(); (e.target as HTMLInputElement).blur(); } }} />
          <button class="btn" onclick={nameIt} disabled={nameBox.trim() === nameOfPage(page)}>{nameOfPage(page) && !nameBox.trim() ? 'Clear' : 'Name'}</button>
        </div>
        <div class="stack" bind:this={stackEl} onscroll={onScroll}>
          <div class="col" style:width="{Math.round(zoom * 100)}%">
            {#each range(1, pages) as n (pdfId + n)}
              {@const here = linked.get(n) ?? []}
              <PdfSheet pdf={pdfId} page={n} {marking} query={app.pdfQuery} cur={curOn(n)}>
                {#snippet head()}
                  <div class="ph">
                    <b>Page {n}</b>{#if own(n)}<span class="muted">printed {own(n)}</span>{/if}
                    {#if nameOfPage(n)}<span class="pname">{nameOfPage(n)}</span>{/if}
                    {#each here as l (l.id)}<button class="chip" onclick={() => pick(l.id)} title="{l.sec}: open this step">{l.text}</button>{/each}
                    <span class="sp"></span>
                    <button class="btn sm accent" onclick={() => addToStep(n)} title="Add page {n} to a step: pick the step in the checklist next (A)"><Icon name="plus" size={13} />Add to step</button>
                  </div>
                {/snippet}
              </PdfSheet>
            {/each}
          </div>
        </div>
      {/if}
    </main>

    <aside class="right">
      <div class="h rh">
        <span>Pages</span>
        <div class="optwrap">
          <button class="btn sm" class:open={optsOpen} onclick={() => (optsOpen = !optsOpen)} aria-haspopup="menu" aria-expanded={optsOpen}>Options<Icon name="down" size={14} /></button>
          {#if optsOpen}
            <div class="opts" role="menu">
              <button role="menuitem" onclick={() => { optsOpen = false; addChapter(); }}><Icon name="plus" size={15} />Add chapter at page {page}…</button>
              <div class="orow"><span>Colour page {page}</span>
                {#each ROW_COLORS as [c, t] (c)}<button class="cdot" style:background={c} class:on={rowColor(page) === c} aria-label={t} title={t} onclick={() => colorPage(page, c)}></button>{/each}
                <button class="cdot none" aria-label="No colour" title="No colour" onclick={() => colorPage(page, '')}><Icon name="x" size={11} /></button>
              </div>
              <hr />
              <button role="menuitem" onclick={() => { for (const g of groups) if (g.t) folded[pdfId + g.from] = true; optsOpen = false; }}>Fold all chapters</button>
              <button role="menuitem" onclick={() => { for (const g of groups) folded[pdfId + g.from] = false; optsOpen = false; }}>Unfold all chapters</button>
              <hr />
              <div class="orow"><span>Page numbers</span>
                <div class="seg">
                  {#each [['both', 'Both'], ['book', 'Book'], ['file', 'File']] as [k, t] (k)}<button class:on={numMode === k} onclick={() => (numMode = k as 'both' | 'book' | 'file')} title={k === 'both' ? 'p.4 (2): the file\'s page, then the printed number' : k === 'book' ? 'The numbers printed in the PDF' : 'Counted from the first page of the file'}>{t}</button>{/each}
                </div>
              </div>
              <label class="orow chk"><input type="checkbox" bind:checked={onlyMatches} /> Only pages that match the search</label>
            </div>
          {/if}
        </div>
      </div>
      <div class="plist" bind:this={listEl}>
        {#each groups as g (g.from)}
          {@const gHits = searchingNow ? range(g.from, g.to).filter((p) => matchPages.has(p)).length : -1}
          {#if g.t && !(onlyMatches && gHits === 0)}
            <button class="grp" class:in={page >= g.from && page <= g.to} class:faded={gHits === 0} onclick={() => (folded[pdfId + g.from] = !folded[pdfId + g.from])} aria-expanded={!folded[pdfId + g.from]}
              oncontextmenu={(e) => { if (g.own != null) { e.preventDefault(); chMenu = { x: Math.min(e.clientX, innerWidth - 230), y: e.clientY, i: g.own }; } }}
              title={g.own != null ? 'Right-click to rename, move or delete' : undefined}>
              <span class="tw" class:shut={searchingNow ? gHits === 0 : folded[pdfId + g.from]}><Icon name="chev" size={13} /></span>
              <span class="gt">{g.t}</span><span class="gp">{pn(g.from)}</span>
            </button>
          {/if}
          {#if searchingNow ? gHits !== 0 || !g.t : !folded[pdfId + g.from]}
            {#each range(g.from, g.to) as p (p)}
              {@const n = linked.get(p)?.length ?? 0}
              {#if !(onlyMatches && searchingNow && !matchPages.has(p))}
              <button class="pg-row" class:sub={!!g.t} class:at={p === page} class:named={!!nameOfPage(p)} class:faded={searchingNow && !matchPages.has(p)} data-p={p} onclick={() => show(p)}
                style:--rc={rowColor(p) || null} class:colored={!!rowColor(p)}>
                <span class="pn">{pn(p)}</span><span class="pl" title={label(p)}>{label(p)}</span>
                {#if n}<span class="ln" title={linked.get(p)?.map((l) => l.text).join('\n')}><Icon name="check" size={11} />{n}</span>{/if}
              </button>
              {/if}
            {/each}
          {/if}
        {/each}
      </div>
    </aside>
  </div>
</div>

<style>
  .screen { display: flex; flex-direction: column; height: 100%; background: var(--paper); }
  .top { display: flex; align-items: center; gap: 10px; height: 54px; padding: 0 14px; background: var(--bar); color: var(--bar-ink); flex: none; }
  .back { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 12px; border: 1px solid color-mix(in srgb, var(--bar-ink) 22%, transparent); border-radius: var(--radius); background: none; color: var(--bar-ink); }
  .back:hover { background: var(--bar-2); }
  .ttl { display: flex; align-items: baseline; gap: 10px; min-width: 0; margin-left: 6px; }
  .ttl b { font: 600 16px var(--font-display); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ttl span { color: var(--bar-ink-2); font-size: 13px; }
  .sp { flex: 1; }
  .tool { display: inline-flex; align-items: center; justify-content: center; height: 34px; border: 1px solid color-mix(in srgb, var(--bar-ink) 22%, transparent); border-radius: var(--radius); background: none; color: var(--bar-ink); }
  .tool:hover { background: var(--bar-2); }
  .cog { width: 40px; }

  .cols { flex: 1; display: grid; grid-template-columns: 280px minmax(0, 1fr) 300px; min-height: 0; }
  .left, .right { background: var(--sheet); display: flex; flex-direction: column; min-height: 0; }
  .left { border-right: 1px solid var(--rule-2); overflow: auto; padding-bottom: 16px; }
  .right { border-left: 1px solid var(--rule-2); }
  .h { font: 600 15px var(--font-display); padding: 16px 14px 8px; }
  .h .muted { font: 400 12.5px var(--font); }
  .note { font-size: 12.5px; padding: 0 14px; margin: 0 0 6px; line-height: 1.45; }

  .doc { display: flex; align-items: center; margin: 0 8px 3px; border-radius: var(--radius); }
  .doc:hover { background: var(--hover); }
  .doc.on { background: var(--accent); color: #fff; }
  .dn { flex: 1; display: flex; align-items: center; gap: 8px; min-width: 0; height: 36px; padding: 0 10px; border: 0; background: none; color: inherit; text-align: left; font-weight: 500; }
  .dn span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dx { flex: none; width: 28px; height: 28px; display: grid; place-items: center; border: 0; border-radius: 4px; background: none; color: inherit; opacity: 0.75; margin-right: 3px; }
  .dx:hover { opacity: 1; background: color-mix(in srgb, currentColor 16%, transparent); }
  .addp { margin: 4px 14px 0; align-self: flex-start; }

  .results { display: flex; flex-direction: column; padding: 0 8px; }
  .res { text-align: left; background: none; border: 0; border-radius: 4px; padding: 6px 8px; display: flex; flex-direction: column; gap: 2px; color: var(--ink); }
  .res:hover { background: var(--hover); }
  .res.at { background: var(--accent-tint); }
  .rw { font-size: 11.5px; font-weight: 600; color: var(--ink-3); }
  .snip { font-size: 12.5px; color: var(--ink-2); line-height: 1.35; overflow-wrap: anywhere; }
  .snip.strong { color: var(--ink); font-weight: 600; }
  mark { background: color-mix(in srgb, var(--accent) 35%, transparent); color: var(--ink); border-radius: 2px; }

  .mid { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .find { display: flex; align-items: center; gap: 8px; margin: 12px 14px 0; padding: 0 10px; height: 36px; border: 1px solid var(--rule-2); border-radius: var(--radius); background: var(--sheet); color: var(--ink-3); }
  .find:focus-within { border-color: var(--accent); }
  .find input { flex: 1; border: 0; background: none; outline: none; color: var(--ink); font: inherit; min-width: 0; height: 100%; }
  .clr { border: 0; background: none; color: var(--ink-3); display: grid; place-items: center; padding: 4px; }
  .idx { font-size: 12px; white-space: nowrap; }
  .tools { display: flex; align-items: center; gap: 6px; padding: 10px 14px; flex-wrap: wrap; border-bottom: 1px solid var(--rule); }
  .tools .btn { padding: 0 10px; }
  .of { font-size: 13px; color: var(--ink-3); }
  .pg { width: 60px; height: 34px; text-align: center; }
  .nm { width: 170px; height: 34px; }
  .zl { min-width: 58px; justify-content: center; }
  .gap { width: 6px; }
  .stack { flex: 1; overflow: auto; background: var(--pdf-bg); padding: 16px 24px 40vh; min-height: 0; }
  .col { margin: 0 auto; min-width: 320px; display: flex; flex-direction: column; gap: 24px; }
  .ph { display: flex; align-items: center; gap: 8px; min-height: 30px; font-size: 13px; flex-wrap: wrap; }
  .pname { color: var(--accent); font-weight: 600; }
  .chip { border: 1px solid color-mix(in srgb, var(--go) 40%, transparent); background: var(--go-tint); color: var(--ink); border-radius: 11px; padding: 1px 9px; font-size: 12px; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .none { margin: auto; text-align: center; color: var(--ink-2); display: flex; flex-direction: column; align-items: center; gap: 6px; }

  .plist { flex: 1; overflow: auto; padding: 0 8px 16px; }
  .grp { display: flex; align-items: center; gap: 6px; width: 100%; margin: 6px 0 2px; padding: 7px 8px; border: 1px solid var(--rule-2); border-radius: var(--radius); background: var(--paper); color: var(--ink); text-align: left; font-weight: 600; font-size: 13px; }
  .grp.in { border-color: color-mix(in srgb, var(--accent) 50%, var(--rule-2)); }
  .tw { display: inline-grid; transform: rotate(90deg); transition: transform 0.12s; color: var(--ink-3); }
  .tw.shut { transform: none; }
  .gt { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .gp { color: var(--ink-3); font-weight: 400; font-size: 12px; }
  .pg-row { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 29px; padding: 3px 8px; border: 0; border-radius: 4px; background: none; color: var(--ink-2); text-align: left; font-size: 13px; }
  .pg-row.sub { padding-left: 22px; }
  .pg-row:hover { background: var(--hover); }
  .pg-row.at { background: var(--accent-tint); color: var(--ink); box-shadow: inset 3px 0 0 var(--accent); }
  .pg-row.named .pl { color: var(--ink); font-weight: 600; }
  .pn { flex: none; color: var(--ink-3); font-variant-numeric: tabular-nums; min-width: 34px; }
  .pl { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ln { flex: none; display: inline-flex; align-items: center; gap: 2px; font-size: 11px; font-weight: 700; color: var(--go); background: var(--go-tint); border-radius: 8px; padding: 1px 6px; }
  .rh { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .optwrap { position: relative; }
  .optwrap .btn { gap: 4px; }
  .opts { position: absolute; right: 0; top: calc(100% + 4px); z-index: 20; width: 290px; background: var(--sheet); border: 1px solid var(--rule-2); border-radius: var(--radius); box-shadow: 0 10px 30px var(--shadow); padding: 5px; font: 400 13.5px var(--font); }
  .opts > button, .chmenu button { display: flex; align-items: center; gap: 9px; width: 100%; padding: 7px 9px; border: 0; border-radius: 4px; background: none; color: var(--ink); text-align: left; }
  .opts > button:hover, .chmenu button:hover { background: var(--hover); }
  .opts hr { border: 0; border-top: 1px solid var(--rule); margin: 4px 0; }
  .orow { display: flex; align-items: center; gap: 6px; padding: 6px 9px; }
  .orow > span { flex: 1; }
  .orow.chk { gap: 8px; cursor: pointer; }
  .cdot { width: 18px; height: 18px; padding: 0; border-radius: 50%; border: 1px solid var(--rule-2); display: grid; place-items: center; color: var(--ink-3); background: var(--paper); }
  .cdot.on { box-shadow: 0 0 0 2px var(--sheet), 0 0 0 4px var(--accent); }
  .seg { display: inline-flex; border: 1px solid var(--rule-2); border-radius: var(--radius); overflow: hidden; }
  .seg button { border: 0; background: var(--paper); padding: 3px 9px; font-size: 12.5px; color: var(--ink-2); }
  .seg button + button { border-left: 1px solid var(--rule-2); }
  .seg button.on { background: var(--primary-bg); color: var(--primary-ink); }
  .chmenu { position: fixed; z-index: 130; min-width: 210px; background: var(--sheet); border: 1px solid var(--rule-2); border-radius: var(--radius); box-shadow: 0 10px 30px var(--shadow); padding: 4px; }
  .chmenu .del { color: var(--stop); }
  .hits { display: inline-flex; align-items: center; gap: 2px; font-size: 12.5px; color: var(--ink-2); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .res.cur { box-shadow: inset 3px 0 0 #ff6a00; background: var(--accent-tint); }
  .faded { opacity: 0.45; }
  .pg-row.colored { box-shadow: inset 4px 0 0 var(--rc); background: color-mix(in srgb, var(--rc) 16%, transparent); }
  .pg-row.colored.at { box-shadow: inset 4px 0 0 var(--rc), inset 0 0 0 1px var(--accent); }
</style>
