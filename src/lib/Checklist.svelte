<script lang="ts">
  import { tick } from 'svelte';
  import { app } from './app.svelte';
  import { progress, sectionProgress, estOfSection, fmtEst, isParts, secNo, type Item } from './model';
  import Lazy from './Lazy.svelte';
  import { provideLazy } from './lazy';
  import ItemRow from './ItemRow.svelte';
  import Panel from './Panel.svelte';
  import Icon from './Icon.svelte';
  import { keys, comboOf, keyText } from './keys.svelte';

  const doc = $derived(app.doc!);
  const prog = $derived(progress(doc));
  const pct = $derived(prog.total ? Math.round((prog.done / prog.total) * 100) : 0);
  const secsDone = $derived(doc.sections.filter((s) => s.items.length && sectionProgress(s).done === s.items.length).length);
  let listEl: HTMLElement | undefined = $state();
  let current = $state('');
  let savedShow = $state(false);
  let searchEl: HTMLInputElement | undefined = $state();
  let searchT: ReturnType<typeof setTimeout>;
  const photoCount = $derived(app.photos().length);
  $effect(() => { if (!app.editing) app.multi = []; });

  // Jump to the first hit shortly after typing stops.
  $effect(() => {
    const q = app.search;
    clearTimeout(searchT);
    if (q.trim()) searchT = setTimeout(() => app.searchGo(0), 250);
  });

  $effect(() => {
    if (!app.savedAt) return;
    savedShow = true;
    const t = setTimeout(() => (savedShow = false), 1600);
    return () => clearTimeout(t);
  });

  // Section tabs follow the scroll position: the current section is the last one whose top has
  // reached the top of the list. A tab click holds that still until its own scroll has finished.
  let tabsEl: HTMLElement | undefined = $state();
  let ind = $state({ x: 0, w: 0 });
  let holdUntil = 0;
  function spy() {
    if (!listEl || performance.now() < holdUntil) return;
    const top = listEl.getBoundingClientRect().top + 12;
    let id = '';
    for (const el of listEl.querySelectorAll<HTMLElement>('[data-sec]')) {
      if (el.getBoundingClientRect().top <= top) id = el.dataset.sec ?? '';
      else break;
    }
    if (!id) id = doc.sections[0]?.id ?? '';
    // At the very bottom, the last section counts even if its top never reaches the top.
    if (listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 4) {
      const secs = listEl.querySelectorAll<HTMLElement>('[data-sec]');
      const last = secs[secs.length - 1];
      if (last && last.getBoundingClientRect().top < listEl.getBoundingClientRect().bottom - 120) id = last.dataset.sec ?? id;
    }
    if (id !== current) current = id;
  }
  let spyFrame = 0;
  function onScroll() {
    cancelAnimationFrame(spyFrame);
    spyFrame = requestAnimationFrame(spy);
  }
  $effect(() => { doc.sections.length; queueMicrotask(spy); });

  // The orange bar slides under the current tab, and the tab strip keeps it in view.
  $effect(() => {
    const id = current;
    doc.sections.length;
    const b = tabsEl?.querySelector<HTMLElement>(`[data-tab="${id}"]`);
    if (!b || !tabsEl) return;
    ind = { x: b.offsetLeft, w: b.offsetWidth };
    const l = b.offsetLeft - 12, r = b.offsetLeft + b.offsetWidth + 12;
    if (l < tabsEl.scrollLeft) tabsEl.scrollTo({ left: l, behavior: 'smooth' });
    else if (r > tabsEl.scrollLeft + tabsEl.clientWidth) tabsEl.scrollTo({ left: r - tabsEl.clientWidth, behavior: 'smooth' });
  });

  // Main items are drawn only near the screen (lazy.ts); the selected one always is.
  const lazy = provideLazy(() => listEl);
  $effect(() => { if (listEl) lazy.start(); return () => lazy.stop(); });
  const rowGuess = (it: Item) => (app.editing ? 70 : 54) + (it.open ? it.steps.length * (app.editing ? 44 : 37) : 0);
  const holds = (it: Item) => !!app.sel && (it.id === app.sel || (it.open && it.steps.some((st) => st.id === app.sel)));

  function jump(id: string) {
    current = id;
    holdUntil = performance.now() + 600;
    const el = listEl?.querySelector<HTMLElement>(`[data-sec="${id}"]`);
    if (!el || !listEl) return;
    const to = () => listEl!.scrollTop + el.getBoundingClientRect().top - listEl!.getBoundingClientRect().top;
    listEl.scrollTo({ top: to() });
    // Sections further up may change size as they come into view: settle on the right spot.
    requestAnimationFrame(() => { if (listEl && el.isConnected) listEl.scrollTo({ top: to() }); holdUntil = performance.now() + 150; });
  }

  function newSection(after?: number) {
    const s = app.addSection(after);
    if (s) app.focusLater(s.id);
  }
  // The "More…" menu next to "+ Section": special sections. Only the parts list for now.
  let moreOpen = $state(false);
  const hasParts = $derived(isParts(doc.sections[0]));
  function newParts() {
    moreOpen = false;
    const it = app.addParts();
    if (it) app.focusLater(it.id);
    tick().then(() => listEl?.scrollTo({ top: 0 }));
  }
  function toggleParts(s: (typeof doc.sections)[number]) { s.shut = !s.shut; app.touch(); }

  function newItem(si: number) {
    const it = app.addItem(doc.sections[si]);
    app.focusLater(it.id);
  }

  /** Rows in the order they appear: main items and the steps of open ones. */
  function flat(): string[] {
    const out: string[] = [];
    for (const s of doc.sections) for (const it of s.items) { out.push(it.id); if (it.open) it.steps.forEach((st) => out.push(st.id)); }
    return out;
  }

  /** Moves the selection to row `id` and shows it. */
  function goRow(id: string | undefined, top = false) {
    if (!id) return;
    app.select(id);
    queueMicrotask(() => listEl?.querySelector(`[data-row="${id}"]`)?.scrollIntoView({ block: top ? 'center' : 'nearest' }));
  }
  /** ↑/↓ by line, Shift by section, Ctrl by main item. */
  function step(d: 1 | -1, unit: 'row' | 'sec' | 'main') {
    const rows = flat();
    const i = rows.indexOf(app.sel ?? '');
    if (unit === 'row') { goRow(rows[i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + d))]); return; }
    if (unit === 'main') {
      const mains = doc.sections.flatMap((s) => s.items.map((it) => it.id));
      const w = app.selected;
      const here = w ? (w.parent ?? w.item).id : '';
      const k = mains.indexOf(here);
      // From a step, ↑ goes to its own main item first.
      goRow(k < 0 ? mains[d > 0 ? 0 : mains.length - 1] : d < 0 && w?.parent ? here : mains[Math.max(0, Math.min(mains.length - 1, k + d))]);
      return;
    }
    const w = app.selected;
    const si = w ? w.si : Math.max(0, doc.sections.findIndex((s) => s.id === current));
    let n = w && d < 0 && doc.sections[si].items[0]?.id !== (w.parent ?? w.item).id ? si : si + d;
    n = Math.max(0, Math.min(doc.sections.length - 1, n));
    const sec = doc.sections[n];
    if (sec?.items[0]) goRow(sec.items[0].id, true);
    else if (sec) jump(sec.id);
  }
  function setTab(t: 'details' | 'images' | 'pdf' | 'photos') {
    app.tab = t;
    const w = app.selected;
    if (t === 'pdf' && w) app.showPdfOf(w.item, w.parent);
  }
  const TABS = ['details', 'images', 'pdf', 'photos'] as const;

  /** What each changeable shortcut does here (see keys.svelte.ts). */
  const run: Record<string, () => void> = {
    save: () => { app.dirty = true; app.flush().then(() => { if (!app.saveError) app.say('Saved.'); }); },
    undo: () => app.undo(),
    redo: () => app.redo(),
    redo2: () => app.redo(),
    edit: () => (app.editing = !app.editing),
    search: () => { searchEl?.focus(); searchEl?.select(); },
    check: () => { if (app.sel) app.toggle(app.sel); },
    fold: () => { const w = app.selected; if (w) { const m = w.parent ?? w.item; m.open = !m.open; if (!m.open && w.parent) app.select(m.id); } },
    addsec: () => build('b'),
    additem: () => build('n'),
    addstep: () => build('m'),
    rename: () => { if (app.editing && app.sel) rename(app.sel); },
    selall: () => { if (app.editing) app.multi = app.rowOrder(); },
    addImg: () => { if (app.sel) { app.editing = true; app.tab = 'images'; app.addPictures(app.sel); } },
    addWp: () => { if (app.sel) { app.tab = 'photos'; app.addWorkPhotos(app.sel); } },
    tabDetails: () => setTab('details'),
    tabImages: () => setTab('images'),
    tabPdf: () => setTab('pdf'),
    tabPhotos: () => setTab('photos'),
    nextTab: () => setTab(TABS[(TABS.indexOf(app.tab) + 1) % TABS.length]),
    prevTab: () => setTab(TABS[(TABS.indexOf(app.tab) + TABS.length - 1) % TABS.length]),
    hideMarks: () => { app.annHidden = !app.annHidden; app.say(app.annHidden ? 'Drawings hidden.' : 'Drawings shown.'); },
    pdf: () => openPdf(),
    video: () => (app.videoOpen = true),
    gallery: () => (app.galleryOpen = true),
    log: () => (app.logOpen = true),
    export: () => (app.exportOpen = true),
    settings: () => (app.settingsOpen = true),
    menu: () => (menuOpen = !menuOpen),
    home: () => app.leave(),
    ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`sec${i + 1}`, () => { const s = doc.sections[isParts(doc.sections[0]) ? i + 1 : i]; if (s) { if (s.items[0]) goRow(s.items[0].id, true); jump(s.id); } }])),
  };

  function key(e: KeyboardEvent) {
    if (e.defaultPrevented || e.isComposing) return;
    if (menuOpen && e.key === 'Escape') { e.preventDefault(); menuOpen = false; return; }
    if (app.pickPage && e.key === 'Escape' && !app.pdfBig) { e.preventDefault(); app.pickPage = null; return; }
    if (app.ask || app.importOpen || app.logOpen || app.settingsOpen || app.galleryOpen || app.viewer || app.exportOpen || app.printing || app.pdfBig || app.videoOpen || app.backupsFor || app.keysOpen || app.peopleOpen || app.problemsOpen || app.partsOpen || app.camera || app.sheetFrom) return;
    const t = e.target as HTMLElement;
    const typing = !!t.closest?.('input,textarea,select,[contenteditable]');
    if (e.key === 'Escape' && t === searchEl) { app.search = ''; t.blur(); return; }
    if (e.key === 'Escape' && typing) { t.blur(); return; }
    const combo = comboOf(e);
    const act = keys.find(combo);
    // While typing, only shortcuts with Ctrl or Alt work, and never undo/redo (they undo the typing in that box).
    if (act && run[act.id] && (!typing || (/^(Ctrl|Alt)\+/.test(combo) && !['undo', 'redo', 'redo2', 'selall'].includes(act.id)))) {
      e.preventDefault();
      if (typing && !['search', 'save'].includes(act.id)) t.blur();
      run[act.id]();
      return;
    }
    if (typing || e.altKey) return;
    const k = e.key;
    if (k === 'Tab' && !e.ctrlKey) { e.preventDefault(); app.side = app.side === 'list' ? 'right' : 'list'; return; }
    if ((k === 'ArrowDown' || k === 'ArrowUp') && app.side === 'right' && !e.shiftKey && !e.ctrlKey) {
      // The right side: ↑/↓ go through its tabs, stopping at the ends.
      e.preventDefault();
      const i = TABS.indexOf(app.tab), j = Math.max(0, Math.min(TABS.length - 1, i + (k === 'ArrowDown' ? 1 : -1)));
      if (j !== i) setTab(TABS[j]);
      return;
    }
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault();
      step(k === 'ArrowDown' ? 1 : -1, e.shiftKey ? 'sec' : e.ctrlKey || e.metaKey ? 'main' : 'row');
    } else if ((k === 'ArrowRight' || k === 'ArrowLeft') && !e.ctrlKey && !e.shiftKey) {
      const w = app.selected;
      // On the Pictures tab with more than one picture, the arrows go through the pictures (Panel does it).
      if (app.tab === 'images' && (w?.item.media.length ?? 0) > 1) return;
      if (app.tab === 'pdf' && app.pdfAll) return; // the PDF tab turns pages
      if (w && !w.parent && w.item.steps.length) w.item.open = k === 'ArrowRight';
      else if (w?.parent && k === 'ArrowLeft') { w.parent.open = false; app.select(w.parent.id); }
    } else if (k === 'Delete' && app.editing && app.multi.length > 1) app.removeMany(app.multi);
    else if (k === 'Delete' && app.sel && app.editing) app.removeItem(app.sel);
    else if (k === 'Escape' && app.multi.length) app.multi = [];
  }

  function rename(id: string) {
    const el = document.querySelector<HTMLInputElement>(`[data-input="${id}"]`);
    el?.focus();
    el?.select();
  }

  /** Building keys: Ctrl+B section, Ctrl+N main item, Ctrl+M step, each after the current one. */
  function build(k: string) {
    (document.activeElement as HTMLElement | null)?.blur();
    app.editing = true;
    const w = app.selected;
    const cur = doc.sections.findIndex((s) => s.id === current);
    if (k === 'b' || !doc.sections.length) { newSection(w ? w.si : cur < 0 ? undefined : cur); return; }
    if (k === 'n') {
      const sec = doc.sections[w ? w.si : Math.max(0, cur)];
      const main = w ? (w.parent ?? w.item) : null;
      app.focusLater(app.addItem(sec, main ? sec.items.indexOf(main) : undefined).id);
    } else {
      if (!w) { app.say('Select a main item or a step first.'); return; }
      app.focusLater(app.addStep(w.parent ?? w.item, w.parent ? w.index : -1).id);
    }
  }

  let menuOpen = $state(false);
  function openPdf() {
    const w = app.selected;
    if (w) app.showPdfOf(w.item, w.parent);
    app.pdfBig = true;
  }
  function menu(run: () => void) { menuOpen = false; run(); }

  async function importSheet() {
    const { open } = await import('./pick');
    const f = await open({ filters: [{ name: 'Spreadsheets (Excel, CSV)', extensions: ['xlsx', 'xlsm', 'xls', 'ods', 'csv', 'tsv'] }] });
    if (typeof f === 'string') app.sheetFrom = f;
  }

  // The bar between the list and the right-hand side: drag it, or use ←/→ on it.
  const MIN_LEFT = 380, MIN_RIGHT = 340;
  let bodyEl: HTMLDivElement | undefined = $state();
  let bodyW = $state(0);
  // The right-hand side's share of the width; half and half until moved.
  let share = $state(Number(localStorage.getItem('btb.split')) || 0.5);
  const paneW = $derived.by(() => {
    if (!bodyW) return 560;
    const want = Math.round((bodyW - 7) * share);
    return Math.max(MIN_RIGHT, Math.min(bodyW - 7 - MIN_LEFT, want));
  });
  let dragging = $state(false);
  function setPane(w: number) {
    if (!bodyW) return;
    share = Math.max(0.15, Math.min(0.85, w / (bodyW - 7)));
    localStorage.setItem('btb.split', share.toFixed(4));
  }
  function resetSplit() { share = 0.5; localStorage.removeItem('btb.split'); }
  function splitDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragging = true;
  }
  function splitMove(e: PointerEvent) {
    if (!dragging || !bodyEl) return;
    setPane(bodyEl.getBoundingClientRect().right - e.clientX);
  }
  function splitKey(e: KeyboardEvent) {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      setPane(paneW + (e.key === 'ArrowLeft' ? 40 : -40));
    } else if (e.key === 'Home' || e.key === 'Enter') { e.preventDefault(); resetSplit(); }
  }

  const changeWho = () => (app.peopleOpen = true);
</script>

<svelte:window onkeydown={key} onmousedowncapture={(e) => {
  const t = e.target as HTMLElement;
  if (t.closest?.('.panel')) app.side = 'right'; else if (t.closest?.('.list, .tabs')) app.side = 'list';
}} onmousedown={(e) => {
  if (menuOpen && !(e.target as HTMLElement).closest('.menuwrap')) menuOpen = false;
  if (moreOpen && !(e.target as HTMLElement).closest('.morewrap')) moreOpen = false;
}} />

<div class="screen" role="presentation"
  onfocusin={(e) => { if ((e.target as HTMLElement).matches('input:not(.search),textarea,select')) app.pendFrom(e.target); }}
  oninput={(e) => { if (!(e.target as HTMLElement).matches('.search')) { app.pendCommit(e.target); app.touch(); } }}
  onchange={(e) => { if (!(e.target as HTMLElement).matches('.search')) { app.pendCommit(e.target); app.touch(); } }}>
  <header>
    <div class="lft">
      <button class="back" onclick={() => app.leave()} title="Back to all checklists"><Icon name="back" /><span class="tl">Checklists</span></button>
      <div class="menuwrap">
        <button class="tool" class:open={menuOpen} aria-haspopup="menu" aria-expanded={menuOpen} onclick={() => (menuOpen = !menuOpen)}>
          <Icon name="list" size={16} />Menu
        </button>
        {#if menuOpen}
          <div class="menu" role="menu">
            <button role="menuitem" onclick={() => menu(() => (app.galleryOpen = true))}><Icon name="camera" size={16} /><span>Work photos</span><kbd>{photoCount || ''}</kbd></button>
            <button role="menuitem" onclick={() => menu(() => (app.problemsOpen = true))}><Icon name="flag" size={16} /><span>Problems</span><kbd>{prog.problems || ''}</kbd></button>
            <button role="menuitem" onclick={() => menu(() => (app.partsOpen = true))}><Icon name="parts" size={16} /><span>Parts list</span><kbd></kbd></button>
            <button role="menuitem" onclick={() => menu(() => (app.logOpen = true))}><Icon name="log" size={16} /><span>Activity log</span><kbd>{keyText('log')}</kbd></button>
            <button role="menuitem" onclick={() => menu(() => (app.exportOpen = true))}><Icon name="print" size={16} /><span>Print or export</span><kbd>{keyText('export')}</kbd></button>
            <hr />
            <button role="menuitem" onclick={() => menu(() => (app.importOpen = true))}><Icon name="import" size={16} /><span>Import text</span><kbd></kbd></button>
            <button role="menuitem" onclick={() => menu(importSheet)}><Icon name="sheet" size={16} /><span>Import a spreadsheet</span><kbd></kbd></button>
            <button role="menuitem" onclick={() => menu(() => (app.backupsFor = { id: app.id!, name: doc.name, done: prog.done, total: prog.total, updated: 0, size: 0 }))}><Icon name="history" size={16} /><span>Backups</span><kbd></kbd></button>
            <button role="menuitem" onclick={() => menu(() => app.exportOpenCopy(false))}><Icon name="share" size={16} /><span>Save a copy…</span><kbd></kbd></button>
            <hr />
            {#if app.editing && doc.pdfs.length}
              <button role="menuitem" onclick={() => menu(() => app.pdfForUnlinked())}><Icon name="book" size={16} /><span>Set PDF for lines without one…</span><kbd></kbd></button>
            {/if}
            <button role="menuitem" onclick={() => menu(() => app.setShop(!app.shop))}><Icon name="hand" size={16} /><span>Shop-floor mode</span><kbd>{app.shop ? 'On' : ''}</kbd></button>
            <button role="menuitem" onclick={() => menu(() => (app.keysOpen = true))}><Icon name="keyboard" size={16} /><span>Shortcuts…</span><kbd></kbd></button>
            <button role="menuitem" onclick={() => menu(() => (app.peopleOpen = true))}><Icon name="user" size={16} /><span>People…</span><kbd></kbd></button>
            <hr />
            <button role="menuitem" onclick={() => menu(() => app.leave())}><Icon name="back" size={16} /><span>Close checklist</span><kbd></kbd></button>
          </div>
        {/if}
      </div>
  </div>
    <div class="title">
      {#if app.editing}
        <input class="name" bind:value={doc.name} aria-label="Checklist name" />
      {:else}
        <h1 class="name">{doc.name}</h1>
      {/if}
      <div class="stats">
        <span class="meter"><i style:width="{pct}%"></i></span>
        <span>{prog.done} of {prog.total} items</span>
        <span class="sep s-sec">·</span><span class="s-sec">{secsDone} of {doc.sections.length} sections</span>
        {#if prog.left}<span class="sep s-left">·</span><span class="s-left" title="Estimated time of the work not done yet">~{fmtEst(prog.left)} left</span>{/if}
        {#if prog.problems}<button class="probbtn" onclick={() => (app.problemsOpen = true)} title="{prog.problems} open problem{prog.problems > 1 ? 's' : ''}"><Icon name="flag" size={13} />{prog.problems}<span class="pw"> problem{prog.problems > 1 ? 's' : ''}</span></button>{/if}
        {#if app.saveError}<span class="saved show notsaved" title={app.saveError}>Not saved</span>{:else}<span class="saved" class:show={savedShow}>Saved</span>{/if}
      </div>
    </div>
    <div class="right">
      <button class="who" onclick={changeWho} title="Change who is working">
        <span class="av" aria-hidden="true">{(app.who || '?').trim().charAt(0).toUpperCase()}</span><span class="wn">{app.who || 'Set your name'}</span>
      </button>
      <button class="tool" class:on={app.editing} aria-pressed={app.editing} onclick={() => (app.editing = !app.editing)}
        title={app.editing ? 'Back to checking off work (Ctrl+E)' : 'Change the steps, pictures and PDFs (Ctrl+E)'}>
        <Icon name={app.editing ? 'check' : 'pencil'} size={15} />{#if app.editing}<span class="long">Done editing</span><span class="short">Done</span>{:else}Edit{/if}
      </button>
      <button class="tool" onclick={openPdf} title="The PDF screen: read the manual, name pages and link pages to steps"><Icon name="book" size={16} /><span class="tl">PDF</span></button>
      <button class="tool" onclick={() => (app.videoOpen = true)} title="The video player: add videos and put clips on steps"><Icon name="video" size={17} /><span class="tl">Video</span></button>
      <button class="tool cog" onclick={() => (app.settingsOpen = true)} title="Settings" aria-label="Settings"><Icon name="gear" size={24} stroke={1.75} /></button>
    </div>
  </header>

  <div class="body" class:dragging bind:this={bodyEl} bind:clientWidth={bodyW} style:grid-template-columns="minmax(0, 1fr) 7px {paneW}px">
    <section class="left">
      <div class="find">
        <Icon name="search" size={16} />
        <input class="search" bind:this={searchEl} bind:value={app.search} placeholder="Search this checklist (Ctrl+F)"
          onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); app.searchGo(e.shiftKey ? -1 : 1); } }} />
        {#if app.search.trim()}
          <span class="hits">{app.hits.length ? `${app.hitAt + 1} of ${app.hits.length}` : 'No matches'}</span>
          <button class="btn sm ghost" disabled={!app.hits.length} onclick={() => app.searchGo(-1)} aria-label="Previous match"><Icon name="up" size={15} /></button>
          <button class="btn sm ghost" disabled={!app.hits.length} onclick={() => app.searchGo(1)} aria-label="Next match"><Icon name="dn" size={15} /></button>
          <button class="btn sm ghost" onclick={() => { app.search = ''; }} aria-label="Clear search"><Icon name="x" size={15} /></button>
        {/if}
      </div>
      {#if doc.sections.length}
        <nav class="tabs" bind:this={tabsEl} onwheel={(e) => { if (e.deltaY) { e.currentTarget.scrollLeft += e.deltaY; e.preventDefault(); } }}>
          {#each doc.sections as s, i (s.id)}
            {@const p = sectionProgress(s)}
            <button data-tab={s.id} class:on={current === s.id} class:done={p.total > 0 && p.done === p.total} onclick={() => jump(s.id)}>
              <span class="tn">{#if p.total > 0 && p.done === p.total}<Icon name="check" size={12} />{:else if isParts(s)}<Icon name="parts" size={13} />{:else}{secNo(doc, i)}{/if}</span>{s.title || 'Untitled'}
            </button>
          {/each}
          <i class="ind" style:transform="translateX({ind.x}px)" style:width="{ind.w}px"></i>
        </nav>
      {/if}

      {#if app.pickPage}
        {@const pp = app.pickPage}
        <div class="pickbar" role="status">
          <Icon name="book" size={16} />
          <span>Click the step to add <b>page {pp.page}</b>{doc.pdfs.length > 1 ? ` of ${doc.pdfs.find((p) => p.id === pp.pdf)?.name ?? 'the PDF'}` : ''} to.</span>
          <span class="sp"></span>
          <button class="btn sm" onclick={() => { app.pdfFor = { pdf: pp.pdf, page: pp.page, n: app.pdfFor.n + 1 }; app.pickPage = null; app.pdfBig = true; }}>Back to the PDF</button>
          <button class="btn sm ghost" onclick={() => (app.pickPage = null)}>Cancel (Esc)</button>
        </div>
      {/if}
      {#if app.editing && app.multi.length > 1}
        <div class="bulk">
          <b>{app.multi.length} lines selected</b>
          {#if doc.pdfs.length > 1}
            <select class="btn sm" aria-label="Set the PDF of the selected lines" value=""
              onchange={(e) => { const v = e.currentTarget.value; e.currentTarget.value = ''; if (v) app.setMany(app.multi, (it) => { it.pdf = v; it.pdfn = ''; }); }}>
              <option value="" disabled hidden>Set PDF…</option>
              {#each doc.pdfs as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
            </select>
          {/if}
          <button class="btn sm" onclick={async () => { const v = await app.prompt('PDF pages for the selected lines', '', 'Set', 'Like 12, or 12-14, or 3, 7, 12-14. Leave empty to clear it.'); if (v != null) app.setMany(app.multi, (it) => (it.page = v.trim())); }}>Set pages…</button>
          <button class="btn sm danger" onclick={() => app.removeMany(app.multi)}><Icon name="trash" size={14} />Delete</button>
          <span class="sp"></span>
          <button class="btn sm ghost" onclick={() => (app.multi = [])}>Clear (Esc)</button>
        </div>
      {/if}
      <div class="list" class:kside={app.side === 'list'} class:picking={!!app.pickPage} bind:this={listEl} onscroll={onScroll} role="tree" aria-label="Checklist">
        {#each doc.sections as s, si (s.id)}
          {@const p = sectionProgress(s)}
          {@const parts = isParts(s)}
          <div class="sec" class:parts class:shut={parts && s.shut} class:done={p.total > 0 && p.done === p.total} data-sec={s.id}>
            <div class="sechead">
              {#if parts}
                <button class="secfold" class:shut={s.shut} onclick={() => toggleParts(s)} aria-expanded={!s.shut}
                  title={s.shut ? 'Show the parts list' : 'Minimize the parts list'}><Icon name="down" size={18} /></button>
              {/if}
              <div class="sl">
                <span class="label">{#if parts}{s.items.length} {s.items.length === 1 ? 'part' : 'parts'}{:else}Section {secNo(doc, si)}{s.sign ? ' · sign-off' : ''}{/if}</span>
                {#if app.editing}
                  <input class="sectitle" data-input={s.id} bind:value={s.title} placeholder="Section name"
                    onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); newItem(si); } }} />
                {:else}
                  <h2>{s.title || 'Untitled'}</h2>
                  {#if p.total}
                    {@const e = estOfSection(s)}
                    <span class="secmeta">
                      <span class="secprog" class:full={p.done === p.total}>{#if p.done === p.total}<Icon name="check" size={13} stroke={2.4} />{/if}{p.done} of {p.total} done</span>
                      {#if e.left}<span class="dot">·</span><span class="secest" title="Estimated time left in this section"><Icon name="clock" size={13} />{fmtEst(e.left)} left</span>{/if}
                    </span>
                  {/if}
                {/if}
              </div>
              {#if app.editing}
                <span class="sectools">
                  {#if !parts}
                    <label class="signopt"><input type="checkbox" bind:checked={s.sign} />Sign-off</label>
                    <button class="btn sm ghost" title="Move section up" disabled={si === 0 || isParts(doc.sections[si - 1])} onclick={() => app.move(doc.sections, si, -1)}><Icon name="up" size={15} /></button>
                    <button class="btn sm ghost" title="Move section down" disabled={si === doc.sections.length - 1} onclick={() => app.move(doc.sections, si, 1)}><Icon name="dn" size={15} /></button>
                  {/if}
                  <button class="btn sm ghost danger" title={parts ? 'Delete the parts list' : 'Delete section'} onclick={() => app.removeSection(si)}><Icon name="trash" size={15} /></button>
                </span>
              {/if}
            </div>
            {#if !(parts && s.shut)}
              {#each s.items as it, ii (it.id)}
                <Lazy key="{it.id}:{app.editing ? 'e' : 'v'}" est={rowGuess(it)} force={holds(it)}>
                  <ItemRow sec={s} item={it} n={parts ? `P${ii + 1}` : String(ii + 1)} />
                </Lazy>
              {/each}
              {#if app.editing}
                <div class="adds">
                  <button class="add" onclick={() => newItem(si)}><Icon name="plus" size={15} />{parts ? 'Part' : 'Main item'}</button>
                </div>
              {:else if !s.items.length}
                <p class="muted pad">{parts ? 'No parts yet. Switch to Edit to add some.' : 'No items in this section yet. Switch to Edit to add some.'}</p>
              {/if}
            {/if}
          </div>
        {/each}

        {#if !doc.sections.length}
          <div class="empty">
            <h2>This checklist is empty</h2>
            <p>Add a section, then main items and their steps. Or paste an outline with Import text.</p>
            <div class="row">
              <button class="btn primary" onclick={() => { app.editing = true; newSection(); }}><Icon name="plus" size={16} />Add a section</button>
              <button class="btn" onclick={() => (app.importOpen = true)}><Icon name="import" size={16} />Import text</button>
            </div>
          </div>
        {:else if app.editing}
          <div class="bottomadds">
            <button class="add bottom" onclick={() => newSection()}><Icon name="plus" size={15} />Section</button>
            <div class="morewrap">
              <button class="add bottom" class:open={moreOpen} aria-haspopup="menu" aria-expanded={moreOpen} onclick={() => (moreOpen = !moreOpen)}>More…<Icon name="down" size={14} /></button>
              {#if moreOpen}
                <div class="menu up" role="menu">
                  <button role="menuitem" onclick={newParts}>
                    <Icon name="parts" size={16} /><span>Parts list<small>{hasParts ? 'Already added: go to it' : 'Goes at the very top'}</small></span>
                  </button>
                </div>
              {/if}
            </div>
          </div>
        {/if}
      </div>
    </section>

    <!-- A focusable separator is the standard resizable splitter (ARIA window splitter). -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div class="split" class:dragging role="separator" aria-orientation="vertical" aria-label="Resize the two sides"
      aria-valuenow={paneW} aria-valuemin={MIN_RIGHT} aria-valuemax={Math.max(MIN_RIGHT, bodyW - 7 - MIN_LEFT)} tabindex="0"
      title="Drag to resize · double-click for half and half"
      onpointerdown={splitDown} onpointermove={splitMove} onpointerup={() => (dragging = false)} onpointercancel={() => (dragging = false)}
      ondblclick={resetSplit} onkeydown={splitKey}><i></i></div>

    <Panel />
  </div>
</div>

<style>
  .screen { display: flex; flex-direction: column; height: 100vh; }
  header { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, auto) minmax(0, 1fr); align-items: center; gap: 18px; padding: 10px 16px 10px 10px; background: var(--bar); color: var(--bar-ink); }
  .lft { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .cog { width: 40px; padding: 0; justify-content: center; }
  .back { display: inline-flex; align-items: center; gap: 4px; height: 34px; padding: 0 10px 0 6px; border: 0; background: none; color: var(--bar-ink-2); border-radius: var(--radius); }
  .back:hover { background: var(--bar-2); color: var(--bar-ink); }
  .title { min-width: 0; max-width: 560px; text-align: center; display: flex; flex-direction: column; align-items: center; }
  .name { font-family: var(--font-display); font-size: 19px; font-weight: 600; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
  input.name { width: clamp(200px, 32vw, 420px); max-width: 100%; text-align: center; background: var(--bar-2); border: 1px solid transparent; color: var(--bar-ink); border-radius: 4px; padding: 1px 6px; }
  input.name:focus { outline: none; border-color: var(--bar-accent); }
  .stats { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--bar-ink-2); margin-top: 2px; }
  .stats .meter { width: 90px; background: var(--bar-2); }
  .stats .meter i { background: var(--bar-go); }
  .sep { opacity: 0.6; }
  .saved { margin-left: 8px; color: var(--bar-go); opacity: 0; transition: opacity 0.4s; }
  .saved.show { opacity: 1; transition: none; }
  .saved.notsaved { background: #c62828; color: #fff; padding: 1px 8px; border-radius: 4px; font-weight: 600; }
  .right { display: flex; align-items: center; justify-content: flex-end; gap: 8px; min-width: 0; }
  .who { display: inline-flex; align-items: center; gap: 8px; height: 34px; padding: 0 12px 0 5px; border: 1px solid var(--bar-2); border-radius: 17px; background: none; color: var(--bar-ink); font-size: 13.5px; margin: 0 4px; }
  .who:hover { background: var(--bar-2); }
  .av { width: 24px; height: 24px; border-radius: 50%; background: var(--bar-accent); color: var(--bar); display: grid; place-items: center; font-size: 12px; font-weight: 700; }
  .tool, .who, .back { flex: none; white-space: nowrap; }
  .tool .short { display: none; }
  .stats { white-space: nowrap; }
  .stats .probbtn { margin-left: 4px; }
  .tool { display: inline-flex; align-items: center; gap: 7px; height: 34px; padding: 0 13px; border: 1px solid color-mix(in srgb, var(--bar-ink) 22%, transparent); border-radius: var(--radius); background: none; color: var(--bar-ink); font-weight: 500; }
  .tool:hover { background: var(--bar-2); }
  .tool.on, .tool.open { border-color: var(--bar-accent); background: color-mix(in srgb, var(--bar-accent) 16%, var(--bar)); color: color-mix(in srgb, var(--bar-accent) 55%, var(--bar-ink)); }
  .menuwrap { position: relative; }
  .menu { position: absolute; top: calc(100% + 6px); left: 0; width: 260px; z-index: 50; background: var(--sheet); color: var(--ink); border: 1px solid var(--rule-2); border-radius: 8px; box-shadow: 0 16px 40px var(--shadow); padding: 6px; display: flex; flex-direction: column; }
  .menu button { display: flex; align-items: center; gap: 10px; height: 36px; padding: 0 10px; border: 0; border-radius: 5px; background: none; color: var(--ink); text-align: left; }
  .menu button:hover, .menu button:focus-visible { background: var(--hover); outline: none; }
  .menu button :global(svg) { color: var(--ink-3); }
  .menu span { flex: 1; }
  .menu kbd { font: 12px var(--font, inherit); color: var(--ink-3); }
  .menu hr { border: 0; border-top: 1px solid var(--rule); margin: 5px 4px; }
  .find { display: flex; align-items: center; gap: 6px; padding: 6px 12px 6px 16px; border-bottom: 1px solid var(--rule); color: var(--ink-3); flex: none; }
  .search { flex: 1; min-width: 0; border: 0; background: none; padding: 6px 4px; outline: none; }
  .search::placeholder { color: var(--ink-3); }
  .hits { font-size: 12.5px; white-space: nowrap; }

  .body { flex: 1; display: grid; min-height: 0; }
  .body.dragging { cursor: col-resize; user-select: none; }
  .left { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--sheet); }
  .split { position: relative; cursor: col-resize; background: var(--rule-2); touch-action: none; outline: none; }
  .split i { position: absolute; top: 50%; left: 50%; width: 3px; height: 36px; margin: -18px 0 0 -1.5px; border-radius: 2px; background: var(--ink-3); opacity: 0.45; transition: opacity 0.15s; }
  .split:hover, .split.dragging, .split:focus-visible { background: color-mix(in srgb, var(--accent) 45%, var(--rule-2)); }
  .split:hover i, .split.dragging i, .split:focus-visible i { opacity: 0.9; }
  .tabs { position: relative; display: flex; gap: 6px; padding: 8px 12px 10px; border-bottom: 1px solid var(--rule-2); overflow-x: auto; flex: none; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--ink) 30%, transparent) transparent; }
  .tabs::-webkit-scrollbar { height: 8px; }
  .tabs::-webkit-scrollbar-thumb { border-width: 2px; }
  .tabs button { flex: none; display: inline-flex; align-items: center; gap: 7px; height: 34px; padding: 0 12px; border: 1px solid var(--rule-2); border-radius: var(--radius); background: var(--paper); color: var(--ink-2); font-size: 13.5px; transition: border-color 0.15s, background 0.15s, color 0.15s; }
  .tabs button:hover { color: var(--ink); border-color: var(--ink-3); }
  .tabs button.on { color: var(--ink); border-color: var(--accent); background: var(--accent-tint); font-weight: 600; }
  .tabs button.done { border-color: color-mix(in srgb, var(--go) 55%, var(--rule-2)); }
  .tabs button.done.on { border-color: var(--accent); }
  .tn { display: inline-grid; place-items: center; min-width: 14px; font-size: 11px; color: var(--ink-3); font-weight: 700; }
  .tabs button.done .tn { color: var(--go); }
  .ind { position: absolute; left: 0; bottom: 4px; height: 3px; border-radius: 2px; background: var(--accent); transition: transform 0.22s ease, width 0.22s ease; pointer-events: none; }
  @media (prefers-reduced-motion: reduce) { .ind, .tabs button { transition: none; } }

  .list { flex: 1; overflow: auto; padding-bottom: 40vh; border-top: 2px solid transparent; }
  .list.kside { border-top-color: var(--accent); }
  .sec { content-visibility: auto; contain-intrinsic-size: auto 600px; border-left: 4px solid transparent; transition: border-color 0.2s; }
  .sec.done { border-left-color: var(--go); }
  /* A band of its own, with room above it, so a heading is never read as the end of the section above. */
  .sec + .sec { margin-top: 34px; }
  .sechead { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, auto) minmax(0, 1fr); align-items: center; gap: 12px; padding: 14px 18px 12px;
    border-top: 1px solid var(--rule-2); border-bottom: 2px solid var(--ink); position: sticky; top: 0; z-index: 2;
    background: color-mix(in srgb, var(--ink) 5%, var(--sheet)); box-shadow: 0 6px 12px -10px var(--shadow); }
  .sec:first-child .sechead { border-top-color: transparent; }
  .secmeta { display: inline-flex; align-items: center; gap: 8px; margin-top: 4px; font-size: 13px; color: var(--ink-3); }
  .secmeta .dot { opacity: 0.6; }
  .sechead::before { content: ''; }
  .sec.parts .sechead::before { display: none; }
  .secfold { justify-self: start; align-self: center; width: 34px; height: 34px; display: grid; place-items: center; border: 1px solid var(--rule-2); border-radius: var(--radius); background: var(--paper); color: var(--ink-2); transition: transform 0.15s; }
  .secfold:hover { color: var(--ink); border-color: var(--ink-3); }
  .secfold.shut { transform: rotate(-90deg); }
  .sec.parts { border-left-color: color-mix(in srgb, var(--accent) 55%, transparent); }
  .sec.parts.done { border-left-color: var(--go); }
  .sec.parts.shut { contain-intrinsic-size: auto 80px; }
  .sec.parts.shut .sechead { border-bottom-width: 1px; padding-bottom: 12px; }
  .sl { min-width: 0; text-align: center; display: flex; flex-direction: column; align-items: center; }
  .sectools { justify-self: end; }
  .sechead h2 { font-size: 20px; }
  .sectitle { font-family: var(--font-display); font-size: 20px; font-weight: 600; width: min(420px, 100%); text-align: center; border: 1px solid transparent; background: none; padding: 0 6px; border-radius: 4px; }
  .sectitle:hover { border-color: var(--rule-2); }
  .sectitle:focus { outline: none; border-color: var(--accent); }
  .secprog { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; color: var(--ink-2); font-weight: 600; }
  .secprog.full { color: var(--go); }
  .secest { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; color: var(--ink-3); }
  .probbtn { display: inline-flex; align-items: center; gap: 4px; border: 0; border-radius: 10px; padding: 1px 8px; background: var(--stop); color: #fff; font-weight: 700; font-size: 12px; }
  .sectools { display: flex; align-items: center; gap: 2px; }
  .signopt { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--ink-2); margin-right: 8px; }
  .adds { display: flex; gap: 4px; padding: 4px 14px 10px; justify-content: center; }
  .bottomadds { display: flex; justify-content: center; gap: 10px; margin: 18px 10px; }
  .bottomadds .add.bottom { margin: 0; }
  .add.open { background: var(--hover-2); color: var(--ink); }
  .morewrap { position: relative; }
  .menu.up { top: auto; bottom: calc(100% + 6px); left: 50%; translate: -50% 0; }
  .menu small { display: block; font-size: 12px; color: var(--ink-3); }
  .menu.up button { height: auto; padding: 7px 10px; }
  .add { display: inline-flex; align-items: center; gap: 5px; padding: 6px 10px; border: 0; background: none; color: var(--ink-2); font-size: 13.5px; border-radius: var(--radius); }
  .add:hover { background: var(--hover-2); color: var(--ink); }
  .add.bottom { margin: 18px 10px; border: 1px dashed var(--rule-2); }
  .pad { padding: 14px 18px; margin: 0; }
  .empty { max-width: 420px; margin: 80px auto; text-align: center; }
  .empty h2 { font-size: 20px; margin-bottom: 8px; }
  .empty p { color: var(--ink-2); margin: 0 0 20px; }
  .empty .row { display: flex; gap: 8px; justify-content: center; }
  .pickbar { display: flex; align-items: center; gap: 10px; padding: 9px 14px; background: var(--accent); color: #fff; font-size: 13.5px; flex: none; }
  .pickbar .btn { background: rgba(255, 255, 255, 0.95); color: #222; border-color: transparent; }
  .pickbar .btn.ghost { background: transparent; color: #fff; }
  .pickbar .sp { flex: 1; }
  .list.picking :global([data-row]) { cursor: copy; }
  .bulk { display: flex; align-items: center; gap: 8px; padding: 8px 14px; background: var(--accent-tint); border-bottom: 1px solid var(--rule); font-size: 13.5px; flex-wrap: wrap; }
  .bulk .sp { flex: 1; }
  .bulk select { appearance: auto; }
  @media (max-width: 1280px) { .wn { display: none; } .who { padding-right: 5px; } .s-sec { display: none; } }
  /* Smaller screens: shorter words, then icons only (each button still says what it does when pointed at). */
  @media (max-width: 1150px) {
    .tool .long { display: none; } .tool .short { display: inline; }
    .s-left, .pw { display: none; }
    .stats .meter { width: 60px; }
  }
  @media (max-width: 980px) {
    .tl { display: none; }
    .tool { padding: 0 9px; }
    .back { padding: 0 6px; }
    header { gap: 10px; }
  }
</style>
