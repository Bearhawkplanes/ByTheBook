<script lang="ts">
  import { app } from './app.svelte';
  import { open as pick } from '@tauri-apps/plugin-dialog';
  import { api, type SavesInfo } from './api';
  import { theme, COLORS, DEFAULTS, type Scheme, type Mode } from './theme.svelte';
  import Icon from './Icon.svelte';

  let editing = $state<Scheme>(theme.scheme);
  let name = $state(app.who);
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
      if (app.doc) await app.leave(true);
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
    if (name.trim() && name.trim() !== app.who) app.setWho(name.trim());
    app.settingsOpen = false;
  }
  function key(e: KeyboardEvent) { if (e.key === 'Escape' && !app.ask) { e.preventDefault(); close(); } }
</script>

<svelte:window onkeydown={key} />

<div class="scrim" role="presentation" onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="dlg" role="dialog" aria-modal="true" aria-label="Settings">
    <header>
      <h2>Settings</h2>
      <button class="btn ghost" aria-label="Close" onclick={close}><Icon name="x" /></button>
    </header>

    <div class="body">
      <section>
        <h3>Appearance</h3>
        <div class="seg" role="radiogroup" aria-label="Theme">
          {#each modes as o}
            <button role="radio" aria-checked={theme.mode === o.m} class:on={theme.mode === o.m} onclick={() => pickMode(o.m)}>{o.t}</button>
          {/each}
        </div>
        <div class="zoom">
          <span>Size</span>
          <button class="btn sm" onclick={() => app.setZoom(app.zoom - 0.1)} disabled={app.zoom <= 0.6} aria-label="Smaller">−</button>
          <button class="btn sm ghost z" onclick={() => app.setZoom(1)} title="Back to 100%">{Math.round(app.zoom * 100)}%</button>
          <button class="btn sm" onclick={() => app.setZoom(app.zoom + 0.1)} disabled={app.zoom >= 2} aria-label="Bigger">+</button>
          <span class="muted">Ctrl + and Ctrl − anywhere, Ctrl 0 to reset</span>
        </div>
      </section>

      <section>
        <div class="colhead">
          <h3>Colours</h3>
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
      </section>

      <section>
        <h3>Pictures</h3>
        <label class="check"><input type="checkbox" bind:checked={shrink} /><span><b>Shrink big pictures when adding them</b><br />
          <span class="muted">Phone photos go to 2560 pixels (about 0.5 MB each) and are turned the right way up. Work photos are always shrunk.</span></span></label>
      </section>

      <section>
        <h3>You</h3>
        <label class="field"><span>Your name (recorded on check-offs)</span><input bind:value={name} placeholder="Name" /></label>
      </section>

      <section>
        <h3>Save folder</h3>
        {#if saves}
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
        {/if}
      </section>
    </div>
  </div>
</div>

<style>
  .dlg { width: min(620px, 94vw); max-height: 90vh; display: flex; flex-direction: column; }
  header { display: flex; align-items: center; padding: 16px 18px 6px 22px; }
  h2 { font-size: 20px; margin-right: auto; }
  .body { overflow: auto; padding: 4px 22px 22px; display: flex; flex-direction: column; gap: 22px; }
  h3 { font-size: 14px; margin-bottom: 10px; }
  .seg { display: inline-flex; border: 1px solid var(--rule-2); border-radius: var(--radius); overflow: hidden; }
  .seg button { border: 0; background: var(--sheet); padding: 7px 16px; color: var(--ink-2); }
  .seg button + button { border-left: 1px solid var(--rule-2); }
  .seg button.on { background: var(--primary-bg); color: var(--primary-ink); font-weight: 600; }
  .seg.small button { padding: 4px 12px; font-size: 13px; }
  .colhead { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
  .colhead h3 { margin: 0; }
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
  .zoom { display: flex; align-items: center; gap: 6px; margin-top: 12px; }
  .zoom > span:first-child { margin-right: 6px; }
  .zoom .z { min-width: 56px; justify-content: center; }
  .zoom .muted { font-size: 12.5px; margin-left: 8px; }
  .kind { font-size: 13px; margin: 6px 0 8px; }
  .row { display: flex; gap: 8px; }
  .saves { display: flex; align-items: center; gap: 10px; }
  .saves code { flex: 1; font: 12.5px var(--mono); color: var(--ink-2); overflow-wrap: anywhere; }
</style>
