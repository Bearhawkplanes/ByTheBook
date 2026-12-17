<script lang="ts">
  // The PDF screen: the checklist's PDFs and search on the left, the page in the middle, every page on the right.
  // The step box on the left links the page you are looking at to a step of the checklist.
  import { app } from './app.svelte';
  import { forget, outline, pageTexts, findIn, type OutlineEntry } from './pdf';
  import { linkedPages, allLines, pdfOf, pageRange, widenRange, pageLabel, type Item, type Linked } from './model';
  import PdfPage from './PdfPage.svelte';
  import Icon from './Icon.svelte';

  const pdfs = $derived(app.doc?.pdfs ?? []);
  let pdfId = $state(app.pdfFor.pdf || app.doc?.pdfs[0]?.id || '');
  let page = $state(app.pdfFor.page || 1);
  let pages = $state(0);
  let zoom = $state(1);
  let pageBox = $state('');
  let nameBox = $state('');
  let searchEl: HTMLInputElement | undefined = $state();
  let listEl: HTMLDivElement | undefined = $state();
  let nextAfter = $state(localStorage.getItem('btb.linkNext') !== '0');

  const cur = $derived(pdfs.find((p) => p.id === pdfId));
  $effect(() => { if (!pdfs.find((p) => p.id === pdfId)) pdfId = pdfs[0]?.id ?? ''; });
  $effect(() => {
    const r = app.pdfFor;
    if (r.n && r.pdf) { pdfId = r.pdf; page = r.page; }
  });
  $effect(() => { pageBox = String(page); });
  const nameOfPage = (p: number) => cur?.marks?.find((m) => m.p === p)?.t ?? '';
  $effect(() => { nameBox = nameOfPage(page); });

  function go(n: number) { if (pages) page = Math.max(1, Math.min(pages, n)); }
  function goTo(pdf: string, n: number) { if (pdf !== pdfId) pdfId = pdf; page = n; }
  function close() {
    app.pdfFor = { pdf: pdfId, page, n: app.pdfFor.n + 1 };
    app.pdfBig = false;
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
  type Group = { t: string; from: number; to: number };
  const groups = $derived.by((): Group[] => {
    const n = pages;
    if (!n) return [];
    const heads = toc.filter((o) => o.depth === 0 && o.p > 0).sort((a, b) => a.p - b.p);
    const out: Group[] = [];
    let start = 1;
    if (heads.length && heads[0].p > 1) out.push({ t: '', from: 1, to: heads[0].p - 1 });
    heads.forEach((h, i) => {
      if (h.p < start) return; // two bookmarks on one page: keep the first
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
  const label = (p: number) => nameOfPage(p) || pageLabel(texts[pdfId]?.[p - 1] ?? '');

  // Keep the current page in view in the list.
  $effect(() => {
    const p = page;
    pages;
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
    const list = pdfs.map((p) => ({ id: p.id, marks: [...(p.marks ?? [])] }));
    const id = pdfId, n = pages;
    if (!q) { results = []; searching = false; return; }
    let stop = false;
    const t = setTimeout(async () => {
      const out: Res[] = [];
      const num = /^\d+$/.test(q) ? parseInt(q, 10) : 0;
      if (num && id && num <= (n || num)) out.push({ pdf: id, page: num, kind: 'page', text: `Go to page ${num}` });
      const low = q.toLowerCase();
      for (const p of list) for (const m of p.marks) if (m.t.toLowerCase().includes(low)) out.push({ pdf: p.id, page: m.p, kind: 'name', text: m.t });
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
      if (!stop) { results = out; searching = false; }
    }, 220);
    return () => { stop = true; clearTimeout(t); };
  });
  const pdfName = (id: string) => pdfs.find((p) => p.id === id)?.name ?? '';

  // ---------- linking pages to steps ----------
  const lines = $derived(app.doc ? allLines(app.doc) : []);
  const at = $derived(lines.findIndex((l) => l.item.id === app.sel));
  const line = $derived(at >= 0 ? lines[at] : null);
  const own = $derived(line ? pageRange(line.item.page) : null);
  const ownPdf = $derived(line && app.doc ? pdfOf(app.doc, line.item, line.parent) : '');
  const inherited = $derived(line && !line.item.page && line.parent?.page ? line.parent.page : '');
  const linkedHere = $derived(linked.get(page) ?? []);
  const isHere = $derived(!!own && ownPdf === pdfId && page >= own[0] && page <= own[1]);

  function step(d: number, jump = true) {
    if (!lines.length) return;
    const i = at < 0 ? (d > 0 ? 0 : lines.length - 1) : Math.max(0, Math.min(lines.length - 1, at + d));
    const l = lines[i];
    app.sel = l.item.id;
    if (l.parent) l.parent.open = true;
    const r = pageRange(l.item.page);
    if (jump && r && app.doc) { const p = pdfOf(app.doc, l.item, l.parent); if (p) goTo(p, r[0]); }
  }
  function pick(id: string) {
    app.sel = id;
    const l = lines.find((x) => x.item.id === id);
    if (l?.parent) l.parent.open = true;
  }
  function setPage(it: Item, v: string) {
    app.umark();
    it.page = v;
    if (v) { it.pdf = pdfId; it.pdfn = ''; }
    app.touch();
  }
  function link() {
    if (!line || !app.editing || !pdfId) return;
    setPage(line.item, String(page));
    app.say(`“${line.item.text || 'Line'}” → page ${page}.`);
    if (nextAfter && at < lines.length - 1) step(1, false);
  }
  function widen() {
    if (!line || !app.editing || !pdfId) return;
    const v = ownPdf === pdfId ? widenRange(line.item.page, page) : String(page);
    setPage(line.item, v);
    app.say(`“${line.item.text || 'Line'}” → pages ${v}.`);
  }
  function unlink() { if (line && app.editing) setPage(line.item, ''); }
  const where = (it: Item, parent: Item | null) => {
    const r = pageRange(it.page);
    if (!r) return '';
    const p = app.doc ? pdfOf(app.doc, it, parent) : '';
    return (r[0] === r[1] ? `page ${r[0]}` : `pages ${r[0]}–${r[1]}`) + (pdfs.length > 1 && p ? ` · ${pdfName(p)}` : '');
  };

  function key(e: KeyboardEvent) {
    if (app.ask || app.settingsOpen) return;
    const k = e.key;
    const t = e.target instanceof Element ? e.target : null;
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'f') { e.preventDefault(); searchEl?.focus(); searchEl?.select(); return; }
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'e') { e.preventDefault(); app.editing = !app.editing; return; }
    if (k === 'Escape') {
      e.preventDefault();
      if (t?.closest('input')) { (t as HTMLElement).blur(); return; }
      close();
      return;
    }
    if (t?.closest('input,textarea,select') || e.ctrlKey || e.altKey || e.metaKey) return;
    if (k === 'ArrowRight' || k === 'PageDown') { e.preventDefault(); go(page + 1); }
    else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); go(page - 1); }
    else if (k === 'Home' || k === 'End') { e.preventDefault(); go(k === 'Home' ? 1 : pages); }
    else if (k === ']' ) { e.preventDefault(); step(1); }
    else if (k === '[') { e.preventDefault(); step(-1); }
    else if (k.toLowerCase() === 'l' && app.editing) { e.preventDefault(); if (e.shiftKey) widen(); else link(); }
  }
</script>

<svelte:window onkeydown={key} />

<div class="screen">
  <header class="top">
    <button class="back" onclick={close} title="Back to the checklist (Esc)"><Icon name="back" size={16} />Checklist</button>
    <div class="ttl"><b>{app.doc?.name}</b><span>PDFs</span></div>
    <span class="sp"></span>
    <button class="tool" class:on={app.editing} aria-pressed={app.editing} onclick={() => (app.editing = !app.editing)}
      title={app.editing ? 'Stop editing (Ctrl+E)' : 'Edit, to link pages to steps (Ctrl+E)'}>
      <Icon name={app.editing ? 'check' : 'pencil'} size={15} />{app.editing ? 'Done editing' : 'Edit'}
    </button>
    <button class="tool" onclick={() => (app.settingsOpen = true)}><Icon name="gear" size={16} />Settings</button>
  </header>

  <div class="cols">
    <!-- left: PDFs, the step to link, search results -->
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

      <div class="h">Link pages to steps</div>
      <div class="stepbox">
        {#if !lines.length}
          <p class="muted">This checklist has no steps yet.</p>
        {:else if !line}
          <p class="muted">Pick a step to link: use the arrows, or select one in the checklist first.</p>
          <div class="row"><button class="btn sm" onclick={() => step(1)}>Start at the first step</button></div>
        {:else}
          <div class="where">
            <span>{line.sec.title || 'Section'}{line.parent ? ` › ${line.parent.text}` : ''}</span>
            <span>{at + 1} / {lines.length}</span>
          </div>
          <div class="stext">{line.item.text || '(no text)'}</div>
          <div class="now">
            {#if own}
              <button class="lnk" onclick={() => goTo(ownPdf || pdfId, own[0])} title="Go to it">
                <Icon name="book" size={13} />{where(line.item, line.parent)}
              </button>
            {:else if inherited}<span class="muted">Uses its main item's page {inherited}</span>
            {:else}<span class="muted">No page linked</span>{/if}
          </div>
          {#if app.editing}
            <div class="row">
              <button class="btn sm accent" onclick={link} disabled={!pdfId} title="Link page {page} to this step (L)"><Icon name="check" size={14} />{isHere && own && own[0] === own[1] ? 'Linked' : `Link page ${page}`}</button>
              {#if own && ownPdf === pdfId && !isHere}
                <button class="btn sm" onclick={widen} title="Make it a range that takes in page {page} (Shift+L)">Add page {page}</button>
              {/if}
              {#if own}<button class="btn sm ghost" onclick={unlink} title="Take the page off this step">Unlink</button>{/if}
            </div>
            <label class="chk"><input type="checkbox" bind:checked={nextAfter} onchange={() => localStorage.setItem('btb.linkNext', nextAfter ? '1' : '0')} />Go to the next step after linking</label>
          {:else}
            <div class="row"><button class="btn sm" onclick={() => (app.editing = true)}><Icon name="pencil" size={13} />Edit to link pages</button></div>
          {/if}
          <div class="row nav2">
            <button class="btn sm ghost" onclick={() => step(-1)} disabled={at <= 0} title="Previous step ([)"><Icon name="back" size={14} />Previous</button>
            <button class="btn sm ghost" onclick={() => step(1)} disabled={at >= lines.length - 1} title="Next step (])">Next<Icon name="chev" size={14} /></button>
          </div>
        {/if}
      </div>

      {#if app.pdfQuery.trim()}
        <div class="h">Search results <span class="muted">(all PDFs)</span></div>
        {#if searching}<p class="muted note">Searching…</p>
        {:else if !results.length}<p class="muted note">Nothing found. Scanned PDFs (pictures of pages) have no words to search.</p>
        {:else}<p class="muted note">{results.length >= 200 ? '200+' : results.length} found</p>{/if}
        <div class="results">
          {#each results as r, i (i)}
            <button class="res" class:at={r.pdf === pdfId && r.page === page} onclick={() => goTo(r.pdf, r.page)}>
              <span class="rw">{r.kind === 'name' ? 'Page name · ' : ''}{pdfs.length > 1 ? `${pdfName(r.pdf)} · ` : ''}p.{r.page}</span>
              {#if r.kind === 'word'}<span class="snip">{r.before}<mark>{r.text}</mark>{r.after}</span>
              {:else}<span class="snip strong">{r.text}</span>{/if}
            </button>
          {/each}
        </div>
      {:else}
        <div class="h">Search results <span class="muted">(all PDFs)</span></div>
        <p class="muted note">Search the page numbers, page names and words of every PDF in this checklist.</p>
      {/if}
    </aside>

    <!-- middle: the page -->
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
          <input bind:this={searchEl} bind:value={app.pdfQuery} placeholder="Search page numbers, names and words…" aria-label="Search the PDFs" />
          {#if app.pdfQuery}<button class="clr" onclick={() => (app.pdfQuery = '')} aria-label="Clear the search"><Icon name="x" size={14} /></button>{/if}
          <span class="idx">{reading[pdfId] ?? (texts[pdfId] ? 'Indexed' : '')}</span>
        </div>
        <div class="tools">
          <button class="btn" onclick={() => go(page - 1)} disabled={page <= 1} aria-label="Previous page" title="Previous page (←)"><Icon name="back" size={16} /></button>
          <input class="input pg" bind:value={pageBox} aria-label="Page number"
            onkeydown={(e) => { if (e.key === 'Enter') { go(parseInt(pageBox, 10) || page); (e.target as HTMLInputElement).blur(); } }}
            onblur={() => (pageBox = String(page))} />
          <button class="btn" onclick={() => go(parseInt(pageBox, 10) || page)}>Go</button>
          <button class="btn" onclick={() => go(page + 1)} disabled={page >= pages} aria-label="Next page" title="Next page (→)"><Icon name="chev" size={16} /></button>
          <span class="gap"></span>
          <button class="btn" onclick={() => (zoom = Math.max(0.5, +(zoom - 0.25).toFixed(2)))} aria-label="Zoom out"><Icon name="zoomout" size={16} /></button>
          <button class="btn zl" onclick={() => (zoom = 1)} title="Fit the width">{Math.round(zoom * 100)}%</button>
          <button class="btn" onclick={() => (zoom = Math.min(4, +(zoom + 0.25).toFixed(2)))} aria-label="Zoom in"><Icon name="zoomin" size={16} /></button>
          <span class="gap"></span>
          <input class="input nm" bind:value={nameBox} placeholder="Name this page" aria-label="Name of this page"
            onkeydown={(e) => { if (e.key === 'Enter') { nameIt(); (e.target as HTMLInputElement).blur(); } }} />
          <button class="btn" onclick={nameIt} disabled={nameBox.trim() === nameOfPage(page)}>{nameOfPage(page) && !nameBox.trim() ? 'Clear' : 'Name'}</button>
        </div>
        <div class="info">
          <span>{cur?.name} · page {page} of {pages || '…'} · {(cur?.marks ?? []).length} named {(cur?.marks ?? []).length === 1 ? 'page' : 'pages'}</span>
          {#if linkedHere.length}
            <span class="here">Linked here:
              {#each linkedHere as l (l.id)}<button class="chip" class:on={l.id === app.sel} onclick={() => pick(l.id)} title={l.sec}>{l.text}</button>{/each}
            </span>
          {/if}
        </div>
        <PdfPage pdf={pdfId} bind:page bind:pages {zoom} query={app.pdfQuery} />
      {/if}
    </main>

    <!-- right: every page -->
    <aside class="right">
      <div class="h">Pages</div>
      <div class="plist" bind:this={listEl}>
        {#each groups as g (g.from)}
          {#if g.t}
            <button class="grp" class:in={page >= g.from && page <= g.to} onclick={() => (folded[pdfId + g.from] = !folded[pdfId + g.from])} aria-expanded={!folded[pdfId + g.from]}>
              <span class="tw" class:shut={folded[pdfId + g.from]}><Icon name="chev" size={13} /></span>
              <span class="gt">{g.t}</span><span class="gp">p.{g.from}</span>
            </button>
          {/if}
          {#if !folded[pdfId + g.from]}
            {#each range(g.from, g.to) as p (p)}
              {@const n = linked.get(p)?.length ?? 0}
              <button class="pg-row" class:sub={!!g.t} class:at={p === page} class:named={!!nameOfPage(p)} data-p={p} onclick={() => (page = p)}>
                <span class="pn">p.{p}</span><span class="pl">{label(p)}</span>
                {#if n}<span class="ln" title={linked.get(p)?.map((l) => l.text).join('\n')}><Icon name="check" size={11} />{n}</span>{/if}
              </button>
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
  .tool { display: inline-flex; align-items: center; gap: 7px; height: 34px; padding: 0 13px; border: 1px solid color-mix(in srgb, var(--bar-ink) 22%, transparent); border-radius: var(--radius); background: none; color: var(--bar-ink); font-weight: 500; }
  .tool:hover { background: var(--bar-2); }
  .tool.on { border-color: var(--bar-accent); background: color-mix(in srgb, var(--bar-accent) 16%, var(--bar)); color: color-mix(in srgb, var(--bar-accent) 55%, var(--bar-ink)); }

  .cols { flex: 1; display: grid; grid-template-columns: 290px minmax(0, 1fr) 310px; min-height: 0; }
  .left, .right { background: var(--sheet); display: flex; flex-direction: column; min-height: 0; }
  .left { border-right: 1px solid var(--rule-2); overflow: auto; padding-bottom: 16px; }
  .right { border-left: 1px solid var(--rule-2); }
  .h { font: 600 15px var(--font-display); padding: 16px 14px 8px; }
  .h .muted { font: 400 12.5px var(--font); }
  .note { font-size: 12.5px; padding: 0 14px; margin: 0 0 6px; }

  .doc { display: flex; align-items: center; margin: 0 8px 3px; border-radius: var(--radius); }
  .doc:hover { background: var(--hover); }
  .doc.on { background: var(--accent); color: #fff; }
  .dn { flex: 1; display: flex; align-items: center; gap: 8px; min-width: 0; height: 36px; padding: 0 10px; border: 0; background: none; color: inherit; text-align: left; font-weight: 500; }
  .dn span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dx { flex: none; width: 28px; height: 28px; display: grid; place-items: center; border: 0; border-radius: 4px; background: none; color: inherit; opacity: 0.75; margin-right: 3px; }
  .dx:hover { opacity: 1; background: color-mix(in srgb, currentColor 16%, transparent); }
  .addp { margin: 4px 14px 0; align-self: flex-start; }

  .stepbox { margin: 0 12px; padding: 10px 12px 12px; border: 1px solid var(--rule-2); border-radius: 8px; background: var(--paper); display: flex; flex-direction: column; gap: 7px; }
  .stepbox p { margin: 0; font-size: 13px; }
  .where { display: flex; justify-content: space-between; gap: 8px; font-size: 11.5px; color: var(--ink-3); font-weight: 600; }
  .where span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .stext { font-weight: 600; font-size: 14.5px; line-height: 1.3; }
  .now { font-size: 13px; }
  .lnk { display: inline-flex; align-items: center; gap: 5px; border: 0; background: var(--go-tint); color: var(--go); border-radius: 4px; padding: 2px 8px; font-weight: 600; font-size: 12.5px; }
  .row { display: flex; gap: 6px; flex-wrap: wrap; }
  .nav2 { justify-content: space-between; border-top: 1px solid var(--rule); padding-top: 7px; }
  .chk { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-2); }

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
  .tools { display: flex; align-items: center; gap: 6px; padding: 10px 14px 0; flex-wrap: wrap; }
  .tools .btn { padding: 0 10px; }
  .pg { width: 64px; height: 34px; text-align: center; }
  .nm { width: 180px; height: 34px; }
  .zl { min-width: 58px; justify-content: center; }
  .gap { width: 8px; }
  .info { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 16px; font-size: 12.5px; color: var(--ink-3); border-bottom: 1px solid var(--rule); }
  .here { display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap; color: var(--go); font-weight: 600; }
  .chip { border: 1px solid color-mix(in srgb, var(--go) 40%, transparent); background: var(--go-tint); color: var(--ink); border-radius: 11px; padding: 1px 9px; font-size: 12px; max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .chip.on { border-color: var(--accent); background: var(--accent-tint); }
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
  .pl { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-transform: none; }
  .ln { flex: none; display: inline-flex; align-items: center; gap: 2px; font-size: 11px; font-weight: 700; color: var(--go); background: var(--go-tint); border-radius: 8px; padding: 1px 6px; }
</style>
