<script lang="ts">
  import { app } from './app.svelte';
  import { progress, sectionProgress } from './model';
  import ItemRow from './ItemRow.svelte';
  import Panel from './Panel.svelte';
  import Icon from './Icon.svelte';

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

  // Section tabs follow the scroll position.
  $effect(() => {
    if (!listEl) return;
    doc.sections.length;
    const io = new IntersectionObserver((es) => {
      const vis = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (vis[0]) current = (vis[0].target as HTMLElement).dataset.sec ?? '';
    }, { root: listEl, rootMargin: '0px 0px -70% 0px' });
    listEl.querySelectorAll('[data-sec]').forEach((el) => io.observe(el));
    return () => io.disconnect();
  });

  function jump(id: string) {
    current = id;
    listEl?.querySelector(`[data-sec="${id}"]`)?.scrollIntoView({ block: 'start' });
  }

  function newSection(after?: number) {
    const s = app.addSection(after);
    if (s) app.focusLater(s.id);
  }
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

  function key(e: KeyboardEvent) {
    if (menuOpen && e.key === 'Escape') { e.preventDefault(); menuOpen = false; return; }
    if (app.ask || app.importOpen || app.logOpen || app.settingsOpen || app.galleryOpen || app.viewer || app.exportOpen || app.printing || app.pdfBig || app.backupsFor) return;
    const t = e.target as HTMLElement;
    const typing = !!t.closest('input,textarea,select,[contenteditable]');
    const k = e.key.toLowerCase();
    if (e.ctrlKey && k === 'f') { e.preventDefault(); searchEl?.focus(); searchEl?.select(); return; }
    if (e.key === 'Escape' && t === searchEl) { app.search = ''; t.blur(); return; }
    if (e.key === 'Escape' && typing) { t.blur(); return; }
    if (e.ctrlKey && !e.shiftKey && !e.altKey) {
      if (k === 's') { e.preventDefault(); app.dirty = true; app.flush(); return; }
      if (k === 'p') { e.preventDefault(); app.exportOpen = true; return; }
      if (k === 'b' || k === 'n' || k === 'm') { e.preventDefault(); build(k); return; }
    }
    if (typing) return; // inside a box, Ctrl+Z undoes the typing in that box
    if (e.ctrlKey && ((k === 'z' && e.shiftKey) || k === 'y')) { e.preventDefault(); app.redo(); return; }
    if (e.ctrlKey && k === 'z') { e.preventDefault(); app.undo(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const rows = flat();
      const i = rows.indexOf(app.sel ?? '');
      const n = i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
      if (rows[n]) {
        app.select(rows[n]);
        listEl?.querySelector(`[data-row="${rows[n]}"]`)?.scrollIntoView({ block: 'nearest' });
      }
    } else if (e.key === ' ' && app.sel) { e.preventDefault(); app.toggle(app.sel); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const w = app.selected;
      if (w && !w.parent && w.item.steps.length) w.item.open = e.key === 'ArrowRight';
    } else if (e.key === 'Delete' && app.editing && app.multi.length > 1) app.removeMany(app.multi);
    else if (e.key === 'Delete' && app.sel && app.editing) app.removeItem(app.sel);
    else if (e.key === 'Escape' && app.multi.length) app.multi = [];
    else if (k === 'a' && e.ctrlKey && app.editing) { e.preventDefault(); app.multi = app.rowOrder(); }
    else if (e.key === 'e' && e.ctrlKey) { e.preventDefault(); app.editing = !app.editing; }
    else if (k === 'r' && !e.ctrlKey && !e.altKey && app.editing && app.sel) { e.preventDefault(); rename(app.sel); }
    else if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      const order = ['details', 'images', 'pdf', 'photos'] as const;
      const i = order.indexOf(app.tab);
      app.tab = order[(i + (e.shiftKey ? order.length - 1 : 1)) % order.length];
      const w = app.selected;
      if (app.tab === 'pdf' && w) app.showPdfOf(w.item, w.parent);
    }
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

  async function changeWho() {
    const n = (await app.prompt('Who is working?', app.who, 'Save', 'Check-offs are recorded under this name.'))?.trim();
    if (n) app.setWho(n);
  }
</script>

<svelte:window onkeydown={key} onmousedown={(e) => { if (menuOpen && !(e.target as HTMLElement).closest('.menuwrap')) menuOpen = false; }} />

<div class="screen" role="presentation"
  onfocusin={(e) => { if ((e.target as HTMLElement).matches('input:not(.search),textarea,select')) app.pendFrom(e.target); }}
  oninput={(e) => { if (!(e.target as HTMLElement).matches('.search')) { app.pendCommit(e.target); app.touch(); } }}
  onchange={(e) => { if (!(e.target as HTMLElement).matches('.search')) { app.pendCommit(e.target); app.touch(); } }}>
  <header>
    <div class="lft">
      <button class="back" onclick={() => app.leave()} title="Back to all checklists"><Icon name="back" />Checklists</button>
      <div class="menuwrap">
        <button class="tool" class:open={menuOpen} aria-haspopup="menu" aria-expanded={menuOpen} onclick={() => (menuOpen = !menuOpen)}>
          <Icon name="list" size={16} />Menu
        </button>
        {#if menuOpen}
          <div class="menu" role="menu">
            <button role="menuitem" onclick={() => menu(() => (app.galleryOpen = true))}><Icon name="camera" size={16} /><span>Work photos</span><kbd>{photoCount || ''}</kbd></button>
            <button role="menuitem" onclick={() => menu(() => (app.logOpen = true))}><Icon name="log" size={16} /><span>Activity log</span><kbd></kbd></button>
            <button role="menuitem" onclick={() => menu(() => (app.exportOpen = true))}><Icon name="print" size={16} /><span>Print or export</span><kbd>Ctrl+P</kbd></button>
            <hr />
            <button role="menuitem" onclick={() => menu(() => (app.importOpen = true))}><Icon name="import" size={16} /><span>Import text</span><kbd></kbd></button>
            <button role="menuitem" onclick={() => menu(() => (app.backupsFor = { id: app.id!, name: doc.name, done: prog.done, total: prog.total, updated: 0, size: 0 }))}><Icon name="history" size={16} /><span>Backups</span><kbd></kbd></button>
            <button role="menuitem" onclick={() => menu(() => app.exportOpenCopy(false))}><Icon name="share" size={16} /><span>Save a copy…</span><kbd></kbd></button>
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
        <span>{prog.done} of {prog.total} items</span><span class="sep">·</span>
        <span>{secsDone} of {doc.sections.length} sections</span>
        <span class="saved" class:show={savedShow}>Saved</span>
      </div>
    </div>
    <div class="right">
      {#if app.editing}
        <button class="hbtn icon" onclick={() => app.undo()} disabled={!app.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon name="undo" size={17} /></button>
        <button class="hbtn icon" onclick={() => app.redo()} disabled={!app.canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Icon name="redo" size={17} /></button>
      {/if}
      <button class="who" onclick={changeWho} title="Change who is working">
        <span class="av" aria-hidden="true">{(app.who || '?').trim().charAt(0).toUpperCase()}</span><span class="wn">{app.who || 'Set your name'}</span>
      </button>
      <button class="tool" class:on={app.editing} aria-pressed={app.editing} onclick={() => (app.editing = !app.editing)}
        title={app.editing ? 'Back to checking off work (Ctrl+E)' : 'Change the steps, pictures and PDFs (Ctrl+E)'}>
        <Icon name={app.editing ? 'check' : 'pencil'} size={15} />{app.editing ? 'Done editing' : 'Edit'}
      </button>
      <button class="tool" onclick={openPdf} title="The PDF screen: read the manual, name pages and link pages to steps"><Icon name="book" size={16} />PDF</button>
      <button class="tool cog" onclick={() => (app.settingsOpen = true)} title="Settings" aria-label="Settings"><Icon name="gear" size={19} /></button>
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
        <nav class="tabs" onwheel={(e) => { if (e.deltaY) { e.currentTarget.scrollLeft += e.deltaY; e.preventDefault(); } }}>
          {#each doc.sections as s, i (s.id)}
            {@const p = sectionProgress(s)}
            <button class:on={current === s.id} class:done={p.total > 0 && p.done === p.total} onclick={() => jump(s.id)}>
              <span class="tn">{i + 1}</span>{s.title || 'Untitled'}
            </button>
          {/each}
        </nav>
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
          <button class="btn sm" onclick={async () => { const v = await app.prompt('Ref. page for the selected lines', '', 'Set', 'Like 12 or 12-14. Leave empty to clear it.'); if (v != null) app.setMany(app.multi, (it) => (it.page = v.trim())); }}>Set page…</button>
          <button class="btn sm danger" onclick={() => app.removeMany(app.multi)}><Icon name="trash" size={14} />Delete</button>
          <span class="sp"></span>
          <button class="btn sm ghost" onclick={() => (app.multi = [])}>Clear (Esc)</button>
        </div>
      {/if}
      <div class="list" bind:this={listEl} role="tree" aria-label="Checklist">
        {#each doc.sections as s, si (s.id)}
          {@const p = sectionProgress(s)}
          <div class="sec" data-sec={s.id}>
            <div class="sechead">
              <div class="sl">
                <span class="label">Section {si + 1}{s.sign ? ' · sign-off' : ''}</span>
                {#if app.editing}
                  <input class="sectitle" data-input={s.id} bind:value={s.title} placeholder="Section name"
                    onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); newItem(si); } }} />
                {:else}
                  <h2>{s.title || 'Untitled'}</h2>
                {/if}
              </div>
              {#if app.editing}
                <span class="sectools">
                  <label class="signopt"><input type="checkbox" bind:checked={s.sign} />Sign-off</label>
                  <button class="btn sm ghost" title="Move section up" onclick={() => app.move(doc.sections, si, -1)}><Icon name="up" size={15} /></button>
                  <button class="btn sm ghost" title="Move section down" onclick={() => app.move(doc.sections, si, 1)}><Icon name="dn" size={15} /></button>
                  <button class="btn sm ghost danger" title="Delete section" onclick={() => app.removeSection(si)}><Icon name="trash" size={15} /></button>
                </span>
              {:else if p.total}
                <span class="secprog" class:full={p.done === p.total}>{p.done} / {p.total}</span>
              {/if}
            </div>
            {#each s.items as it, ii (it.id)}
              <ItemRow sec={s} item={it} n={String(ii + 1)} />
            {/each}
            {#if app.editing}
              <div class="adds">
                <button class="add" onclick={() => newItem(si)}><Icon name="plus" size={15} />Main item</button>
              </div>
            {:else if !s.items.length}
              <p class="muted pad">No items in this section yet. Switch to Edit to add some.</p>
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
          <button class="add bottom" onclick={() => newSection()}><Icon name="plus" size={15} />Section</button>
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
  .cog { width: 36px; padding: 0; justify-content: center; }
  .back { display: inline-flex; align-items: center; gap: 4px; height: 34px; padding: 0 10px 0 6px; border: 0; background: none; color: var(--bar-ink-2); border-radius: var(--radius); }
  .back:hover { background: var(--bar-2); color: var(--bar-ink); }
  .title { min-width: 0; max-width: 560px; text-align: center; display: flex; flex-direction: column; align-items: center; }
  .name { font-family: var(--font-display); font-size: 19px; font-weight: 600; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
  input.name { width: 420px; max-width: 100%; text-align: center; background: var(--bar-2); border: 1px solid transparent; color: var(--bar-ink); border-radius: 4px; padding: 1px 6px; }
  input.name:focus { outline: none; border-color: var(--bar-accent); }
  .stats { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--bar-ink-2); margin-top: 2px; }
  .stats .meter { width: 90px; background: var(--bar-2); }
  .stats .meter i { background: var(--bar-go); }
  .sep { opacity: 0.6; }
  .saved { margin-left: 8px; color: var(--bar-go); opacity: 0; transition: opacity 0.4s; }
  .saved.show { opacity: 1; transition: none; }
  .right { display: flex; align-items: center; justify-content: flex-end; gap: 8px; min-width: 0; }
  .hbtn { display: inline-flex; align-items: center; height: 34px; padding: 0 8px; border: 0; background: none; color: var(--bar-ink); border-radius: var(--radius); }
  .hbtn:hover { background: var(--bar-2); }
  .hbtn:disabled { opacity: 0.35; cursor: default; background: none; }
  .who { display: inline-flex; align-items: center; gap: 8px; height: 34px; padding: 0 12px 0 5px; border: 1px solid var(--bar-2); border-radius: 17px; background: none; color: var(--bar-ink); font-size: 13.5px; margin: 0 4px; }
  .who:hover { background: var(--bar-2); }
  .av { width: 24px; height: 24px; border-radius: 50%; background: var(--bar-accent); color: var(--bar); display: grid; place-items: center; font-size: 12px; font-weight: 700; }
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
  .tabs { display: flex; gap: 2px; padding: 0 12px; border-bottom: 1px solid var(--rule-2); overflow-x: auto; scrollbar-width: none; flex: none; }
  .tabs button { flex: none; display: inline-flex; align-items: center; gap: 7px; height: 40px; padding: 0 12px; border: 0; background: none; color: var(--ink-2); border-bottom: 2px solid transparent; font-size: 13.5px; }
  .tabs button:hover { color: var(--ink); }
  .tabs button.on { color: var(--ink); border-bottom-color: var(--accent); font-weight: 600; }
  .tn { font-size: 11px; color: var(--ink-3); font-weight: 700; }
  .tabs button.done .tn { color: var(--go); }

  .list { flex: 1; overflow: auto; padding-bottom: 40vh; }
  .sec { content-visibility: auto; contain-intrinsic-size: auto 600px; }
  .sechead { display: flex; align-items: flex-end; gap: 12px; padding: 22px 18px 10px; border-bottom: 1.5px solid var(--ink); position: sticky; top: 0; background: var(--sheet); z-index: 2; }
  .sl { flex: 1; min-width: 0; }
  .sechead h2 { font-size: 20px; }
  .sectitle { font-family: var(--font-display); font-size: 20px; font-weight: 600; width: 100%; border: 1px solid transparent; background: none; padding: 0 6px; margin-left: -7px; border-radius: 4px; }
  .sectitle:hover { border-color: var(--rule-2); }
  .sectitle:focus { outline: none; border-color: var(--accent); }
  .secprog { font-size: 13px; color: var(--ink-2); font-weight: 600; }
  .secprog.full { color: var(--go); }
  .sectools { display: flex; align-items: center; gap: 2px; }
  .signopt { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--ink-2); margin-right: 8px; }
  .adds { display: flex; gap: 4px; padding: 8px 10px 4px; }
  .add { display: inline-flex; align-items: center; gap: 5px; padding: 6px 10px; border: 0; background: none; color: var(--ink-2); font-size: 13.5px; border-radius: var(--radius); }
  .add:hover { background: var(--hover-2); color: var(--ink); }
  .add.bottom { margin: 18px 10px; border: 1px dashed var(--rule-2); }
  .pad { padding: 14px 18px; margin: 0; }
  .empty { max-width: 420px; margin: 80px auto; text-align: center; }
  .empty h2 { font-size: 20px; margin-bottom: 8px; }
  .empty p { color: var(--ink-2); margin: 0 0 20px; }
  .empty .row { display: flex; gap: 8px; justify-content: center; }
  .bulk { display: flex; align-items: center; gap: 8px; padding: 8px 14px; background: var(--accent-tint); border-bottom: 1px solid var(--rule); font-size: 13.5px; flex-wrap: wrap; }
  .bulk .sp { flex: 1; }
  .bulk select { appearance: auto; }
  @media (max-width: 1280px) { .wn { display: none; } .who { padding-right: 5px; } }
</style>
