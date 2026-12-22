<script lang="ts">
  import { app } from './app.svelte';
  import { open as pick } from './pick';
  import { api, type SavesInfo } from './api';
  import { theme, COLORS, DEFAULTS, type Scheme, type Mode } from './theme.svelte';
  import { updates } from './update.svelte';
  import Icon from './Icon.svelte';
  import KeysList from './KeysList.svelte';
  import PeopleList from './PeopleList.svelte';
  import { keys } from './keys.svelte';

  // The sections, down the left side. "This checklist" only while one is open.
  type Pane = 'look' | 'people' | 'keys' | 'pictures' | 'checklist' | 'files' | 'updates';
  const PANES = $derived([
    { id: 'look', t: 'Appearance', i: 'sun', d: 'Theme, size and colours' },
    { id: 'people', t: 'You and people', i: 'user', d: 'Who is working' },
    { id: 'keys', t: 'Shortcuts', i: 'keyboard', d: 'Change any key' },
    { id: 'pictures', t: 'Pictures', i: 'image', d: 'Shrinking photos' },
    ...(app.doc ? [{ id: 'checklist', t: 'This checklist', i: 'file', d: 'Wording and storage' }] : []),
    { id: 'files', t: 'Save folder', i: 'folder', d: 'Where checklists live' },
    { id: 'updates', t: 'Updates', i: 'import', d: 'New versions' },
  ] as { id: Pane; t: string; i: string; d: string }[]);
  let pane = $state<Pane>((sessionStorage.getItem('btb.setPane') as Pane) || 'look');
  $effect(() => { if (!PANES.some((p) => p.id === pane)) pane = 'look'; sessionStorage.setItem('btb.setPane', pane); });
  let size = $state<number | null>(null);
  $effect(() => { if (pane === 'checklist' && app.id) api.checklistSize(app.id).then((n) => (size = n)).catch(() => (size = null)); });
  const mb = (n: number) => (n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(n >= 100 << 20 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const counts = $derived.by(() => {
    const d = app.doc;
    if (!d) return { pics: 0, clips: 0, photos: 0 };
    let pics = 0, clips = 0, photos = 0;
    const walk = (i: import('./model').Item) => { for (const m of i.media) m.kind === 'video' ? clips++ : pics++; photos += i.wp.length; i.steps.forEach(walk); };
    d.sections.forEach((s) => s.items.forEach(walk));
    return { pics, clips, photos };
  });

  let editing = $state<Scheme>(theme.scheme);
  let saves = $state<SavesInfo | null>(null);
  let shrink = $state(localStorage.getItem('btb.shrink') !== '0');
  $effect(() => { localStorage.setItem('btb.shrink', shrink ? '1' : '0'); });
  api.saves().then((p) => (saves = p)).catch(() => {});

  const kinds: Record<SavesInfo['kind'], string> = {
    default: 'The usual folder, in Documents.',
    custom: 'A folder you picked.',
    portable: 'Portable: the "Checklists" folder next to ByTheBook.exe (for a USB drive). Delete or rename that folder to stop.',
    test: 'Set by the BTB_SAVES setting (testing).',
  };

  async function changeSaves(to: string | null) {
    let path = to;
    if (to === '') {
      const f = await pick({ directory: true, title: 'Folder for your checklists' });
      if (!f) return;
      path = f as string;
    }
    const where = path ?? saves?.default ?? '';
    const ans = await app.choose('Use this folder for checklists?', `${where}\n\nCopy your checklists there as well? The old folder is left exactly as it is.`,
      'Copy them over', 'Just switch');
    if (!ans) return;
    try {
      if (app.doc && !(await app.leave(true))) return;
      saves = await api.setSaves(path, ans === 'ok');
      app.folder = null;
      await app.refresh();
      app.say('Save folder changed.');
    } catch (e) { app.fail(e); }
  }

  const modes: { m: Mode; t: string }[] = [
    { m: 'light', t: 'Light' },
    { m: 'dark', t: 'Dark' },
    { m: 'system', t: 'Match Windows' },
  ];

  function pickMode(m: Mode) {
    theme.setMode(m);
    editing = theme.scheme;
  }
  function close() {
    app.settingsOpen = false;
  }
  function key(e: KeyboardEvent) { if (e.key === 'Escape' && !app.ask && !app.keysOpen && !app.peopleOpen && !keys.rec) { e.preventDefault(); close(); } }

</script>

<svelte:window onkeydown={key} />

<div class="scrim" role="presentation" onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="dlg" role="dialog" aria-modal="true" aria-label="Settings">
    <header>
      <h2>Settings</h2>
      <button class="btn ghost" aria-label="Close" onclick={close}><Icon name="x" /></button>
    </header>

    <div class="cols">
      <nav class="rail" aria-label="Settings sections">
        {#each PANES as p (p.id)}
          <button class:on={pane === p.id} aria-current={pane === p.id} onclick={() => (pane = p.id)}>
            <Icon name={p.i} size={18} /><span><b>{p.t}</b><small>{p.d}</small></span>
          </button>
        {/each}
      </nav>

      <div class="body">
        {#if pane === 'look'}
          <h3>Appearance</h3>
          <div class="card">
            <div class="line"><span class="lab">Theme</span>
              <div class="seg" role="radiogroup" aria-label="Theme">
                {#each modes as o}
                  <button role="radio" aria-checked={theme.mode === o.m} class:on={theme.mode === o.m} onclick={() => pickMode(o.m)}>{o.t}</button>
                {/each}
              </div>
            </div>
            <div class="line"><span class="lab">Size of everything</span>
              <div class="zoom">
                <button class="btn sm" onclick={() => app.setZoom(app.zoom - 0.1)} disabled={app.zoom <= 0.6} aria-label="Smaller">−</button>
                <button class="btn sm ghost z" onclick={() => app.setZoom(1)} title="Back to 100%">{Math.round(app.zoom * 100)}%</button>
                <button class="btn sm" onclick={() => app.setZoom(app.zoom + 0.1)} disabled={app.zoom >= 2} aria-label="Bigger">+</button>
              </div>
            </div>
            <p class="muted small">Ctrl + and Ctrl − anywhere, Ctrl 0 to reset.</p>
            <label class="line shop"><span class="lab">Shop-floor mode</span>
              <input type="checkbox" checked={app.shop} onchange={(e) => app.setShop(e.currentTarget.checked)} />
            </label>
            <p class="muted small">Bigger check boxes, rows and buttons, for a touch screen or working with gloves on. Also in the checklist's Menu.</p>
          </div>

          <div class="colhead">
            <h4>Colours</h4>
            <div class="seg small" role="tablist" aria-label="Which theme to edit">
              <button role="tab" aria-selected={editing === 'light'} class:on={editing === 'light'} onclick={() => (editing = 'light')}>Light theme</button>
              <button role="tab" aria-selected={editing === 'dark'} class:on={editing === 'dark'} onclick={() => (editing = 'dark')}>Dark theme</button>
            </div>
          </div>
          {#if editing !== theme.scheme}
            <p class="note">You are using the {theme.scheme} theme. Changes to the {editing} theme show when you switch to it.</p>
          {/if}
          <div class="colors">
            {#each COLORS as c (c.k)}
              {@const v = theme.color(editing, c.k)}
              {@const changed = v !== DEFAULTS[editing][c.k]}
              <div class="crow">
                <label class="swatch" style:background={v}>
                  <input type="color" value={v} aria-label={c.t} oninput={(e) => theme.set(editing, c.k, e.currentTarget.value)} />
                </label>
                <div class="ct"><b>{c.t}</b>{#if c.d}<span>{c.d}</span>{/if}</div>
                <input class="input hex" value={v} spellcheck="false" aria-label="{c.t} colour code"
                  onchange={(e) => theme.set(editing, c.k, e.currentTarget.value.trim().startsWith('#') ? e.currentTarget.value.trim() : `#${e.currentTarget.value.trim()}`)} />
                <button class="btn sm ghost" disabled={!changed} onclick={() => theme.reset(editing, c.k)} title="Back to the original colour">Reset</button>
              </div>
            {/each}
          </div>
          <button class="btn sm" disabled={!theme.changed(editing)} onclick={() => theme.reset(editing)}>Reset all {editing} colours</button>

        {:else if pane === 'people'}
          <h3>You and people</h3>
          <p class="muted small">Check-offs, sign-offs and work photos are recorded under the name of whoever is working. Pick yourself, or add someone.</p>
          <PeopleList />

        {:else if pane === 'keys'}
          <h3>Shortcuts</h3>
          <KeysList />

        {:else if pane === 'pictures'}
          <h3>Pictures</h3>
          <div class="card">
            <label class="check"><input type="checkbox" bind:checked={shrink} /><span><b>Shrink big pictures when adding them</b><br />
              <span class="muted">Phone photos go to 2560 pixels (about 0.5 MB each) and are turned the right way up. Work photos are always shrunk.</span></span></label>
          </div>

        {:else if pane === 'checklist' && app.doc}
          <h3>This checklist</h3>
          <div class="card">
            <div class="line"><span class="lab">Storage</span><b>{size == null ? '…' : mb(size)}</b></div>
            <p class="muted small">{app.doc.pdfs.length} PDF{app.doc.pdfs.length === 1 ? '' : 's'} · {(app.doc.videos ?? []).length} video{(app.doc.videos ?? []).length === 1 ? '' : 's'} ({(app.doc.videos ?? []).filter((v) => v.path).length} linked) · {counts.pics} pictures · {counts.clips} clips · {counts.photos} work photos.
              Everything is kept in one file; linked videos stay where they are and are not counted.</p>
          </div>
          <div class="card">
            <label class="check"><input type="checkbox" checked={app.doc.mech} onchange={(e) => { app.doc!.mech = e.currentTarget.checked; app.touch(); }} />
              <span><b>Mechanical wording</b><br /><span class="muted">Project, serial no., technician and inspector boxes on the printout, and “inspector” on sign-offs.</span></span></label>
          </div>

        {:else if pane === 'files'}
          <h3>Save folder</h3>
          {#if saves}
            <div class="card">
              <div class="saves">
                <code>{saves.path}</code>
                <button class="btn sm" onclick={() => api.openSaves()}><Icon name="folder" size={15} />Open</button>
              </div>
              <p class="muted kind">{kinds[saves.kind]}</p>
              {#if saves.kind !== 'test'}
                <div class="row">
                  <button class="btn sm" onclick={() => changeSaves('')}>Change…</button>
                  {#if saves.kind === 'custom'}<button class="btn sm ghost" onclick={() => changeSaves(null)}>Use the usual folder</button>{/if}
                </div>
              {/if}
            </div>
          {/if}

        {:else if pane === 'updates'}
          <h3>Updates</h3>
          <div class="card">
            <div class="line"><span class="lab">This version</span><b>{__APP_VERSION__}</b>
              <button class="btn sm" onclick={() => updates.check()} disabled={updates.state === 'looking'}>Check now</button></div>
            <p class="muted small" role="status">
              {#if updates.state === 'looking'}Checking…
              {:else if updates.newer}Version {updates.newer.version} is available.
              {:else if updates.state === 'latest'}You have the newest version.
              {:else if updates.state === 'offline'}Could not check. Is this computer online?
              {/if}</p>
            {#if updates.newer}<button class="btn primary getit" onclick={() => updates.open().catch((e) => app.fail(e))}><Icon name="import" size={16} />Open the download page</button>{/if}
          </div>
          <div class="card">
            <label class="check"><input type="checkbox" checked={updates.on} onchange={(e) => updates.setOn(e.currentTarget.checked)} /><span><b>Tell me when a new version is out</b><br />
              <span class="muted">Looks on GitHub when the app starts and once a day. Nothing about you or your checklists is sent, and nothing is downloaded by itself.</span></span></label>
          </div>
          <p class="muted small">Installing a new version keeps your checklists, pictures, backups and settings.</p>
        {/if}
      </div>
    </div>
  </div>
</div>

<style>
  .dlg { width: min(900px, 95vw); height: min(680px, 90vh); display: flex; flex-direction: column; }
  header { display: flex; align-items: center; padding: 14px 18px 12px 22px; border-bottom: 1px solid var(--rule); }
  h2 { font-size: 20px; margin-right: auto; }
  .cols { flex: 1; min-height: 0; display: grid; grid-template-columns: 230px minmax(0, 1fr); }
  .rail { border-right: 1px solid var(--rule); padding: 10px; display: flex; flex-direction: column; gap: 3px; background: var(--paper); overflow: auto; }
  .rail button { display: flex; align-items: center; gap: 11px; padding: 9px 11px; border: 1px solid transparent; border-radius: var(--radius); background: none; color: var(--ink-2); text-align: left; }
  .rail button:hover { background: var(--hover); color: var(--ink); }
  .rail button.on { background: var(--sheet); border-color: var(--rule-2); color: var(--ink); box-shadow: inset 3px 0 0 var(--accent); }
  .rail button.on :global(svg) { color: var(--accent); }
  .rail span { display: flex; flex-direction: column; min-width: 0; }
  .rail b { font-weight: 600; font-size: 14px; }
  .rail small { font-size: 12px; color: var(--ink-3); }
  .body { overflow: auto; padding: 18px 26px 26px; }
  h3 { font: 600 18px var(--font-display); margin: 0 0 14px; }
  h4 { font: 600 15px var(--font-display); margin: 0; }
  .card { border: 1px solid var(--rule-2); border-radius: 10px; background: var(--paper); padding: 14px 16px; margin-bottom: 14px; }
  .line { display: flex; align-items: center; gap: 14px; min-height: 40px; }
  .lab { min-width: 150px; font-weight: 600; }
  .small { font-size: 12.5px; margin: 6px 0 0; }
  .seg { display: inline-flex; border: 1px solid var(--rule-2); border-radius: var(--radius); overflow: hidden; }
  .seg button { border: 0; background: var(--sheet); padding: 7px 16px; color: var(--ink-2); }
  .seg button + button { border-left: 1px solid var(--rule-2); }
  .seg button.on { background: var(--primary-bg); color: var(--primary-ink); font-weight: 600; }
  .seg.small button { padding: 4px 12px; font-size: 13px; }
  .colhead { display: flex; align-items: center; justify-content: space-between; margin: 22px 0 8px; }
  .note { margin: 0 0 8px; font-size: 13px; color: var(--ink-3); }
  .colors { display: flex; flex-direction: column; margin-bottom: 12px; border-top: 1px solid var(--rule); }
  .crow { display: grid; grid-template-columns: 34px 1fr 96px auto; gap: 12px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--rule); }
  .swatch { position: relative; width: 34px; height: 34px; border-radius: 50%; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 25%, transparent); cursor: pointer; overflow: hidden; }
  .swatch input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; height: 100%; }
  .ct { display: flex; flex-direction: column; min-width: 0; }
  .ct b { font-weight: 600; }
  .ct span { font-size: 12.5px; color: var(--ink-3); }
  .hex { font: 13px var(--mono); padding: 5px 8px; }
  .check { display: flex; gap: 10px; align-items: flex-start; }
  .check input { margin-top: 4px; }
  .check .muted { font-size: 13px; }
  .zoom { display: flex; align-items: center; gap: 6px; }
  .zoom .z { min-width: 56px; justify-content: center; }
  .line > .btn { margin-left: auto; }
  .getit { margin-top: 10px; }
  .kind { font-size: 13px; margin: 6px 0 8px; }
  .row { display: flex; gap: 8px; }
  .saves { display: flex; align-items: center; gap: 10px; }
  .saves code { flex: 1; font: 12.5px var(--mono); color: var(--ink-2); overflow-wrap: anywhere; }
</style>
