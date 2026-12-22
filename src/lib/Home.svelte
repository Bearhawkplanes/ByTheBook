<script lang="ts">
  import { open as pick } from './pick';
  import { app } from './app.svelte';
  import { api, type Summary, type Folder, type Hit } from './api';
  import { fmtDate, fmtEst } from './model';
  import { updates } from './update.svelte';
  import Icon from './Icon.svelte';

  const rows = $derived(app.shown());

  // Words found inside the checklists, not only in their names. Asked for a moment after typing stops.
  let hits = $state<Hit[]>([]);
  let searching = $state(false);
  let showAll = $state(false);
  $effect(() => {
    const q = app.homeQuery.trim();
    void app.list; // search again after files change
    showAll = false;
    if (q.length < 2) { hits = []; searching = false; return; }
    searching = true;
    let live = true;
    const t = setTimeout(() => api.searchAll(q).then((h) => { if (live) { hits = h; searching = false; } }).catch(() => { if (live) searching = false; }), 250);
    return () => { live = false; clearTimeout(t); };
  });
  const inside = $derived(app.folder ? app.folderAndBelow(app.folder) : null);
  const shownHits = $derived(hits.filter((h) => !inside || inside.has(app.folders.m[h.id] ?? '')));
  const groups = $derived.by(() => {
    const m = new Map<string, { id: string; name: string; hits: Hit[] }>();
    for (const h of shownHits) { let g = m.get(h.id); if (!g) m.set(h.id, (g = { id: h.id, name: h.name, hits: [] })); g.hits.push(h); }
    return [...m.values()];
  });
  /** The words around the match, with the match marked. */
  function around(t: string, q: string) {
    const flat = t.replace(/\s+/g, ' ');
    const i = flat.toLowerCase().indexOf(q.toLowerCase());
    if (i < 0) return { a: flat.slice(0, 140), b: '', c: '' };
    const from = Math.max(0, i - 50);
    return { a: (from ? '…' : '') + flat.slice(from, i), b: flat.slice(i, i + q.length), c: flat.slice(i + q.length, i + q.length + 90) };
  }
  const FIELD: Record<string, string> = { line: '', notes: 'in the notes', details: 'in the details', problem: 'in a problem' };
  const picked = $derived(app.list.filter((s) => app.homePick.includes(s.id)));
  const one = $derived(picked.length === 1 ? picked[0] : null);
  const path = $derived(app.folderPath(app.folder));
  const mb = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`);
  const count = (fid: string) => {
    const all = app.folderAndBelow(fid);
    return app.list.filter((s) => all.has(app.folders.m[s.id] ?? '')).length;
  };

  /** Folders as a flat list with their depth, for the "Move to" list. */
  function flat(parent: string | null = null, depth = 0): { f: Folder; depth: number }[] {
    return app.folderKids(parent).flatMap((f) => [{ f, depth }, ...flat(f.id, depth + 1)]);
  }

  async function importFile() {
    const f = await pick({ multiple: true, filters: [
      { name: 'Checklists, outlines and spreadsheets', extensions: ['btb', 'txt', 'md', 'json', 'xlsx', 'xlsm', 'xls', 'ods', 'csv', 'tsv'] },
      { name: 'Spreadsheets (Excel, CSV)', extensions: ['xlsx', 'xlsm', 'xls', 'ods', 'csv', 'tsv'] },
    ] });
    const paths = Array.isArray(f) ? f : f ? [f] : [];
    if (paths.length) await app.importFiles(paths);
  }

  function moveSel(e: Event) {
    const el = e.currentTarget as HTMLSelectElement;
    const v = el.value;
    el.value = '';
    if (v) app.moveTo(app.homePick, v === 'none' ? null : v);
  }

  // The ⋯ menu of the selected checklist (also on right-click).
  let more = $state<string | null>(null);
  function openMore(id: string) {
    if (!app.homePick.includes(id)) { app.homePick = [id]; app.homeSel = id; }
    more = more === id ? null : id;
  }
  function act(run: () => unknown) { more = null; run(); }

  function key(e: KeyboardEvent) {
    if (more && e.key === 'Escape') { more = null; return; }
    if (app.ask || app.importOpen || app.sheetFrom || app.settingsOpen || app.backupsFor || app.keysOpen || app.peopleOpen || app.logFor || (e.target as HTMLElement).closest('input,textarea,select')) return;
    const list = rows;
    const i = list.findIndex((s) => s.id === app.homeSel);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
      const id = list[n]?.id;
      if (!id) return;
      if (e.shiftKey) { app.homeClick(id, e); app.homeSel = id; }
      else { app.homeSel = id; app.homePick = [id]; }
      document.querySelector(`[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'a' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); app.homePick = list.map((s) => s.id); }
    else if (e.key === 'Enter' && one) app.open(one.id);
    else if (e.key === 'Delete' && picked.length) app.deleteFile(picked);
    else if (e.key === 'F2' && one) app.renameFile(one);
    else if (e.key === 'n' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); app.createNew(); }
    else if (e.key === 'Escape') app.homePick = [];
    else if (e.key === 'Backspace' && app.folder) app.folder = path.at(-2)?.id ?? null;
  }

  // ---------- dragging checklists (and folders) onto folders ----------
  // Pointer-based: the window's own file drop handling turns off HTML drag and drop.
  let drag = $state<{ ids: string[]; folder?: string; label: string; x: number; y: number; over: string | null } | null>(null);
  let start: { x: number; y: number; ids: string[]; folder?: string; label: string } | null = null;

  function down(e: PointerEvent, s: Summary | null, f?: Folder) {
    if (e.button !== 0 || e.ctrlKey || e.shiftKey || e.metaKey) return;
    if (s) {
      const ids = app.homePick.includes(s.id) ? app.homePick : [s.id];
      start = { x: e.clientX, y: e.clientY, ids, label: ids.length > 1 ? `${ids.length} checklists` : s.name };
    } else if (f) start = { x: e.clientX, y: e.clientY, ids: [], folder: f.id, label: f.name };
  }
  function move(e: PointerEvent) {
    if (!start) return;
    if (!drag && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
    const t = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-folder]');
    drag = { ...start, x: e.clientX, y: e.clientY, over: t?.dataset.folder ?? null };
  }
  function up() {
    const d = drag;
    start = null;
    drag = null;
    if (!d || !d.over) return;
    const to = d.over === 'root' ? null : d.over;
    if (d.folder) { if (d.folder !== to) app.moveFolder(d.folder, to); }
    else app.moveTo(d.ids, to);
  }
</script>

<svelte:window onkeydown={key} onpointermove={move} onpointerup={up}
  onmousedown={(e) => { if (more && !(e.target as HTMLElement).closest('.more, .morebtn')) more = null; }} />

{#snippet tree(parent: string | null, depth: number)}
  {#each app.folderKids(parent) as f (f.id)}
    <button class="nav fold" class:on={app.folder === f.id} class:over={drag?.over === f.id} data-folder={f.id}
      style:padding-left="{10 + depth * 16}px" onclick={() => { app.folder = f.id; app.homeQuery = ''; }}
      onpointerdown={(e) => down(e, null, f)} ondblclick={() => app.renameFolder(f.id)} title="Double-click to rename">
      <Icon name="folder" size={17} /><span class="fname">{f.name}</span><span class="n">{count(f.id) || ''}</span>
    </button>
    {@render tree(f.id, depth + 1)}
  {/each}
{/snippet}

<div class="home" class:dragging={!!drag}>
  <aside>
    <div class="mark">By<b>The</b>Book</div>
    <div class="fhead">
      <span>Folders</span>
      <button class="mini" onclick={() => app.newFolder(app.folder)} title="New folder"><Icon name="plus" size={15} /></button>
    </div>
    <div class="folders">
      <button class="nav fold" class:on={app.folder === null} class:over={drag?.over === 'root'} data-folder="root"
        onclick={() => (app.folder = null)}>
        <Icon name="list" size={17} /><span class="fname">All checklists</span><span class="n">{app.list.length || ''}</span>
      </button>
      {@render tree(null, 0)}
      {#if !app.folders.f.length}
        <p class="hint">Folders group checklists by aircraft, customer or job. Drag checklists onto a folder to file them.</p>
      {/if}
    </div>

    <div class="foot">
      <button class="nav quiet" onclick={() => app.createDemo()}><Icon name="book" />Add the demo checklist</button>
      <button class="nav quiet" onclick={() => api.openSaves()}><Icon name="folder" />Open save folder</button>
      <div class="me">
        <button class="who" onclick={() => app.changeWho()} title="Change who is working">
          <span class="av" aria-hidden="true">{(app.who || '?').trim().charAt(0).toUpperCase()}</span><span class="wn">{app.who || 'Set your name'}</span>
        </button>
        <button class="gear" onclick={() => (app.settingsOpen = true)} title="Settings" aria-label="Settings"><Icon name="gear" size={24} stroke={1.75} /></button>
      </div>
      {#if updates.newer}
        <button class="newver" onclick={() => updates.open().catch((e) => app.fail(e))} title="Opens the download page in your browser">
          <Icon name="import" size={17} /><span><b>Version {updates.newer.version} is available</b><small>See what's new and download it</small></span>
        </button>
      {/if}
      <span class="ver">Version {__APP_VERSION__}</span>
    </div>
  </aside>

  <main>
    <div class="col">
      <header>
        <div class="crumbs">
          {#if path.length}
            <button class="crumb" onclick={() => (app.folder = null)}>All checklists</button>
            {#each path as f, i (f.id)}
              <Icon name="chev" size={16} />
              {#if i < path.length - 1}<button class="crumb" onclick={() => (app.folder = f.id)}>{f.name}</button>
              {:else}<h1>{f.name}</h1>{/if}
            {/each}
          {:else}
            <h1>Checklists</h1>
          {/if}
        </div>
        <div class="acts">
          <button class="btn accent big" onclick={() => app.createNew()}><Icon name="plus" size={17} />New checklist</button>
          <button class="btn big" onclick={() => (app.importOpen = true)}><Icon name="import" size={17} />Import from text</button>
          <button class="btn big" onclick={importFile}><Icon name="file" size={17} />Import a file…</button>
        </div>
        <div class="bar2">
          <label class="find">
            <Icon name="search" size={16} />
            <input bind:value={app.homeQuery} placeholder={app.folder ? 'Search this folder, names and steps' : 'Search names and steps in every checklist'} aria-label="Search checklists"
              onkeydown={(e) => { if (e.key === 'Escape') { app.homeQuery = ''; (e.target as HTMLElement).blur(); } }} />
          </label>
          <span class="muted cnt">{rows.length} {rows.length === 1 ? 'checklist' : 'checklists'}</span>
          {#if app.folder}
            {@const fid = app.folder}
            <span class="ftools">
              <button class="btn sm ghost" onclick={() => app.newFolder(fid)}><Icon name="newfolder" size={15} />Folder inside</button>
              <button class="btn sm ghost" onclick={() => app.renameFolder(fid)}><Icon name="pencil" size={14} />Rename folder</button>
              <button class="btn sm ghost danger" onclick={() => app.deleteFolder(fid)}><Icon name="trash" size={14} />Delete folder</button>
            </span>
          {/if}
        </div>
      </header>

      {#if app.list.length === 0}
        <div class="empty">
          <h2>No checklists yet</h2>
          <p>Start one from scratch, or paste an outline written by hand or by an AI chatbot. You can also drop .btb files on this window. Or use "Add the demo checklist" on the left: an engine build with pictures and a manual, to look around.</p>
        </div>
      {:else}
        <div class="table" role="listbox" aria-label="Checklists" aria-multiselectable="true">
          <div class="th"><span>Name</span><span>Progress</span><span title="Problems not fixed yet">Problems</span><span title="Estimated time of the work not done yet">Time left</span><span>Last changed</span><span>Size</span><span></span></div>
          {#each rows as s (s.id)}
            {@const pct = s.total ? Math.round((s.done / s.total) * 100) : 0}
            {@const fold = app.folders.m[s.id] !== app.folder ? app.folderName(s.id) : ''}
            {@const on = app.homePick.includes(s.id)}
            <div class="tr" class:on class:cur={s.id === app.homeSel} data-id={s.id} role="option"
              aria-selected={on} tabindex="-1"
              onclick={(e) => app.homeClick(s.id, e)} ondblclick={() => app.open(s.id)} onkeydown={() => {}} onpointerdown={(e) => down(e, s)}
              oncontextmenu={(e) => { e.preventDefault(); openMore(s.id); }}>
              <span class="name">
                <span class="nm">{s.name}</span>
                {#if fold}<span class="in"><Icon name="folder" size={13} />{fold}</span>{/if}
              </span>
              <span class="prog">
                <span class="meter"><i style:width="{pct}%"></i></span>
                <span class:full={s.total && s.done === s.total}>{s.done} of {s.total}</span>
              </span>
              <span>{#if s.problems}<span class="pflag" title="{s.problems} open problem{s.problems > 1 ? 's' : ''}"><Icon name="flag" size={13} />{s.problems}</span>{/if}</span>
              <span class="muted">{s.left ? `~${fmtEst(s.left)}` : ''}</span>
              <span class="muted">{fmtDate(s.updated)}</span>
              <span class="muted">{mb(s.size)}</span>
              <span class="ract">
                {#if on && picked.length === 1}
                  <button class="openbtn" onclick={(e) => { e.stopPropagation(); app.open(s.id); }} onpointerdown={(e) => e.stopPropagation()}>Open</button>
                  <button class="morebtn" class:open={more === s.id} aria-label="More for {s.name}" aria-haspopup="menu" aria-expanded={more === s.id}
                    onclick={(e) => { e.stopPropagation(); openMore(s.id); }} onpointerdown={(e) => e.stopPropagation()}><Icon name="more" size={18} /></button>
                  {#if more === s.id}
                    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
                    <div class="more" role="menu" tabindex="-1" onclick={(e) => e.stopPropagation()} onpointerdown={(e) => e.stopPropagation()}>
                      <button role="menuitem" onclick={() => act(() => app.duplicateFile(s, true))}><Icon name="plus" size={15} />Start a new job from it</button>
                      <button role="menuitem" onclick={() => act(() => app.duplicateFile(s, false))}><Icon name="file" size={15} />Duplicate</button>
                      <button role="menuitem" onclick={() => act(() => app.renameFile(s))}><Icon name="pencil" size={15} />Rename <kbd>F2</kbd></button>
                      <label class="mv"><Icon name="move" size={15} />
                        <select onchange={(e) => { moveSel(e); more = null; }} aria-label="Move to folder" value="">
                          <option value="" disabled hidden>Move to folder…</option>
                          <option value="none">No folder</option>
                          {#each flat() as { f, depth } (f.id)}<option value={f.id}>{' '.repeat(depth * 3)}{f.name}</option>{/each}
                        </select>
                      </label>
                      <hr />
                      <button role="menuitem" onclick={() => act(() => app.exportFile(s))}><Icon name="share" size={15} />Export a copy…</button>
                      <button role="menuitem" onclick={() => act(() => (app.logFor = { id: s.id, name: s.name }))}><Icon name="log" size={15} />Activity log</button>
                      <button role="menuitem" onclick={() => act(() => (app.backupsFor = s))}><Icon name="history" size={15} />Backups</button>
                      <hr />
                      <button role="menuitem" class="del" onclick={() => act(() => app.deleteFile([s]))}><Icon name="trash" size={15} />Delete <kbd>Del</kbd></button>
                    </div>
                  {/if}
                {/if}
              </span>
            </div>
          {/each}
          {#if !rows.length && !(app.homeQuery && (groups.length || searching))}
            <p class="none">{app.homeQuery ? 'Nothing matches that search.' : 'This folder is empty. Drag checklists onto it in the list on the left, or use "Move to folder" in a checklist\'s ⋯ menu.'}</p>
          {/if}
        </div>
        {#if app.homeQuery.trim().length >= 2 && (groups.length || searching)}
          {@const q = app.homeQuery.trim()}
          <section class="hits" aria-label="Found inside checklists">
            <h2>Inside the checklists {#if searching}<span class="muted">searching…</span>{:else}<span class="muted">{shownHits.length}{shownHits.length >= 300 ? '+' : ''} {shownHits.length === 1 ? 'line' : 'lines'}</span>{/if}</h2>
            {#each showAll ? groups : groups.slice(0, 8) as g (g.id)}
              <div class="hg">
                <div class="hn"><Icon name="file" size={15} />{g.name}<span class="muted">{g.hits.length}{g.hits.length >= 50 ? '+' : ''}</span></div>
                {#each g.hits.slice(0, showAll ? 50 : 5) as h (h.item + h.field)}
                  {@const t = around(h.text, q)}
                  <button class="hit" onclick={() => app.openAt(h.id, h.item)} title="Open at this line">
                    <span class="hnum">{h.num}</span>
                    <span class="hbody">
                      <span class="htxt">{t.a}<mark>{t.b}</mark>{t.c}</span>
                      <span class="hpath">{h.path}{FIELD[h.field] ? ` · ${FIELD[h.field]}` : ''}</span>
                    </span>
                  </button>
                {/each}
                {#if !showAll && g.hits.length > 5}<button class="hmore" onclick={() => (showAll = true)}>{g.hits.length - 5} more in this checklist</button>{/if}
              </div>
            {/each}
            {#if !showAll && groups.length > 8}<button class="btn sm" onclick={() => (showAll = true)}>Show all {groups.length} checklists</button>{/if}
          </section>
        {/if}
      {/if}
    </div>

    {#if picked.length > 1}
      <div class="multi">
        <strong>{picked.length} checklists selected</strong>
        <select class="btn sm movesel" onchange={moveSel} aria-label="Move to folder" value="">
          <option value="" disabled hidden>Move to folder…</option>
          <option value="none">No folder</option>
          {#each flat() as { f, depth } (f.id)}<option value={f.id}>{' '.repeat(depth * 3)}{f.name}</option>{/each}
        </select>
        <button class="btn sm danger" onclick={() => app.deleteFile(picked)}><Icon name="trash" size={14} />Delete</button>
        <button class="btn sm ghost" onclick={() => (app.homePick = [])}>Clear</button>
      </div>
    {/if}
  </main>
</div>

{#if drag}
  <div class="dragghost" style:left="{drag.x + 14}px" style:top="{drag.y + 10}px">
    <Icon name={drag.folder ? 'folder' : 'file'} size={15} />{drag.label}
    {#if drag.over}<span class="to">→ {drag.over === 'root' ? 'no folder' : app.folderPath(drag.over).at(-1)?.name}</span>{/if}
  </div>
{/if}

<style>
  .home { display: grid; grid-template-columns: 260px 1fr; height: 100vh; }
  .home.dragging { cursor: grabbing; user-select: none; }
  aside { background: var(--bar); color: var(--bar-ink); display: flex; flex-direction: column; padding: 22px 14px 16px; min-height: 0; }
  .mark { font-family: var(--font-display); font-size: 22px; letter-spacing: -0.02em; padding: 0 10px 26px; font-weight: 400; }
  .mark b { font-weight: 700; color: var(--bar-accent); }
  .foot { display: flex; flex-direction: column; gap: 2px; }
  .foot { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--bar-2); }
  .nav {
    display: flex; align-items: center; gap: 10px; text-align: left; height: 38px; padding: 0 10px;
    background: none; border: 0; border-radius: var(--radius); color: var(--bar-ink); flex: none;
  }
  .nav:hover { background: var(--bar-2); }
  .nav.quiet { color: var(--bar-ink-2); }
  .fhead { display: flex; align-items: center; justify-content: space-between; margin: 0 0 4px; padding: 0 4px 0 10px; font-size: 12px; font-weight: 600; color: var(--bar-ink-2); text-transform: uppercase; letter-spacing: 0.06em; }
  .mini { background: none; border: 0; color: var(--bar-ink-2); width: 26px; height: 26px; border-radius: var(--radius); display: grid; place-items: center; }
  .mini:hover { background: var(--bar-2); color: var(--bar-ink); }
  .folders { flex: 1; overflow: auto; display: flex; flex-direction: column; gap: 1px; min-height: 0; }
  .fold { height: 34px; font-size: 14px; }
  .fold.on { background: var(--bar-2); font-weight: 600; box-shadow: inset 3px 0 0 var(--bar-accent); }
  .fold.over { outline: 2px solid var(--bar-accent); outline-offset: -2px; }
  .fname { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .n { font-size: 12px; color: var(--bar-ink-2); font-variant-numeric: tabular-nums; }
  .hint { font-size: 12.5px; color: var(--bar-ink-2); padding: 6px 10px; margin: 0; line-height: 1.45; }
  .me { display: flex; align-items: center; gap: 4px; margin-top: 6px; }
  .who { flex: 1; min-width: 0; display: flex; align-items: center; gap: 9px; height: 40px; padding: 0 10px 0 6px; border: 1px solid var(--bar-2); border-radius: 20px; background: none; color: var(--bar-ink); text-align: left; }
  .who:hover { background: var(--bar-2); }
  .av { flex: none; width: 26px; height: 26px; border-radius: 50%; background: var(--bar-accent); color: var(--bar); display: grid; place-items: center; font-size: 12.5px; font-weight: 700; }
  .wn { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .gear { flex: none; width: 42px; height: 42px; display: grid; place-items: center; border: 0; border-radius: var(--radius); background: none; color: var(--bar-ink-2); }
  .gear:hover { background: var(--bar-2); color: var(--bar-ink); }
  .newver { display: flex; align-items: center; gap: 10px; margin: 8px 0 2px; padding: 9px 10px; text-align: left; border: 1px solid var(--bar-go); border-radius: var(--radius); background: none; color: var(--bar-ink); }
  .newver:hover { background: var(--bar-2); }
  .newver :global(svg) { color: var(--bar-go); flex: none; }
  .newver span { display: flex; flex-direction: column; min-width: 0; }
  .newver b { font-size: 13px; font-weight: 600; }
  .newver small { font-size: 11.5px; color: var(--bar-ink-2); }
  .ver { font-size: 11.5px; color: var(--bar-ink-2); padding: 8px 10px 0; opacity: 0.8; }

  main { position: relative; overflow: auto; min-width: 0; background: var(--paper); }
  .col { max-width: 1160px; margin: 0 auto; padding: 44px 32px 90px; }
  header { display: flex; flex-direction: column; align-items: center; gap: 20px; margin-bottom: 26px; }
  .crumbs { display: flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; color: var(--ink-3); }
  .crumb { background: none; border: 0; padding: 2px 6px; font-size: 16px; color: var(--ink-2); border-radius: 4px; }
  .crumb:hover { background: var(--hover); color: var(--ink); }
  h1 { font-size: 30px; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .acts { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; }
  .btn.big { height: 44px; padding: 0 18px; font-size: 15px; }
  .bar2 { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; justify-content: center; width: 100%; }
  .cnt { white-space: nowrap; font-size: 13px; }
  .ftools { display: flex; gap: 4px; }
  .find { display: flex; align-items: center; gap: 6px; border: 1px solid var(--rule-2); border-radius: var(--radius); padding: 0 10px; background: var(--sheet); color: var(--ink-3); }
  .find input { border: 0; background: none; outline: none; height: 34px; width: 300px; color: var(--ink); font: inherit; }
  .find:focus-within { border-color: var(--accent); }
  .table { background: var(--sheet); border: 1px solid var(--rule-2); border-radius: 10px; padding: 4px 6px 6px; }
  .th, .tr { display: grid; grid-template-columns: minmax(180px, 1fr) 180px 70px 74px 110px 64px 150px; gap: 14px; align-items: center; }
  .pflag { display: inline-flex; align-items: center; gap: 3px; padding: 1px 8px; border-radius: 10px; background: var(--stop); color: #fff; font-weight: 700; font-size: 12px; }
  .hits { margin-top: 22px; display: flex; flex-direction: column; gap: 12px; align-items: flex-start; }
  .hits h2 { font-size: 17px; display: flex; gap: 10px; align-items: baseline; }
  .hits h2 .muted { font-size: 13px; font-weight: 400; }
  .hg { width: 100%; background: var(--sheet); border: 1px solid var(--rule-2); border-radius: 10px; padding: 6px; }
  .hn { display: flex; align-items: center; gap: 8px; font-weight: 600; padding: 6px 8px; color: var(--ink); }
  .hn .muted { font-weight: 400; font-size: 12.5px; }
  .hit { display: flex; gap: 12px; width: 100%; border: 0; background: none; text-align: left; padding: 7px 8px; border-radius: 6px; color: var(--ink); }
  .hit:hover { background: var(--hover); }
  .hnum { flex: none; min-width: 48px; color: var(--ink-3); font-size: 12.5px; font-variant-numeric: tabular-nums; padding-top: 1px; }
  .hbody { display: flex; flex-direction: column; min-width: 0; }
  .htxt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .htxt mark { background: var(--hit); color: inherit; border-radius: 2px; padding: 0 1px; }
  .hpath { font-size: 12px; color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hmore { border: 0; background: none; color: var(--accent); font-size: 13px; padding: 4px 8px 6px 68px; }
  .th { font-size: 12px; color: var(--ink-3); font-weight: 600; padding: 10px 12px 8px; border-bottom: 1px solid var(--rule); }
  .tr { position: relative; min-height: 54px; padding: 6px 12px; border-radius: 7px; margin-top: 3px; cursor: default; user-select: none; }
  .tr:hover { background: var(--hover); }
  .tr.on { background: var(--accent-tint); box-shadow: inset 3px 0 0 var(--accent); }
  .name { display: flex; flex-direction: column; min-width: 0; font-weight: 600; font-size: 15px; }
  .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .in { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 400; color: var(--ink-3); }
  .prog { display: grid; grid-template-columns: 90px auto; gap: 10px; align-items: center; font-size: 13px; color: var(--ink-2); }
  .full { color: var(--go); font-weight: 600; }
  .ract { display: flex; justify-content: flex-end; align-items: center; gap: 6px; position: relative; }
  .openbtn { height: 34px; padding: 0 20px; border: 0; border-radius: var(--radius); background: var(--go); color: #fff; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; font-size: 13px; }
  .openbtn:hover { filter: brightness(1.1); }
  .morebtn { width: 34px; height: 34px; display: grid; place-items: center; border: 1px solid var(--rule-2); border-radius: var(--radius); background: var(--sheet); color: var(--ink-2); }
  .morebtn:hover, .morebtn.open { border-color: var(--ink-3); color: var(--ink); }
  .more { position: absolute; top: calc(100% + 6px); right: 0; width: 240px; z-index: 40; background: var(--sheet); border: 1px solid var(--rule-2); border-radius: 8px; box-shadow: 0 16px 40px var(--shadow); padding: 6px; display: flex; flex-direction: column; }
  .more button, .mv { display: flex; align-items: center; gap: 10px; height: 34px; padding: 0 10px; border: 0; border-radius: 5px; background: none; color: var(--ink); text-align: left; font-size: 14px; }
  .more button:hover, .mv:hover { background: var(--hover); }
  .more :global(svg) { color: var(--ink-3); flex: none; }
  .more kbd { margin-left: auto; font: 12px var(--font); color: var(--ink-3); }
  .more .del { color: var(--stop); }
  .more .del :global(svg) { color: var(--stop); }
  .mv select { flex: 1; min-width: 0; border: 0; background: none; color: var(--ink); font: inherit; padding: 0; outline: none; cursor: pointer; }
  .more hr { border: 0; border-top: 1px solid var(--rule); margin: 5px 4px; }
  .none { color: var(--ink-3); padding: 30px 14px; margin: 0; text-align: center; }
  .empty { margin: 30px auto; max-width: 480px; text-align: center; }
  .empty h2 { font-size: 20px; margin-bottom: 8px; }
  .empty p { color: var(--ink-2); margin: 0; }
  .multi { position: sticky; bottom: 18px; margin: -60px auto 0; width: max-content; max-width: calc(100% - 40px); display: flex; align-items: center; gap: 8px; padding: 8px 10px 8px 16px; background: var(--sheet); border: 1px solid var(--rule-2); border-radius: 10px; box-shadow: 0 12px 34px var(--shadow); }
  .movesel { appearance: auto; padding-right: 6px; }
  .dragghost {
    position: fixed; z-index: 120; pointer-events: none; display: flex; align-items: center; gap: 6px;
    background: var(--bar); color: var(--bar-ink); padding: 6px 10px; border-radius: var(--radius); font-size: 13px;
    box-shadow: 0 6px 20px var(--shadow); max-width: 320px; white-space: nowrap;
  }
  .dragghost .to { color: var(--bar-accent); }
</style>
