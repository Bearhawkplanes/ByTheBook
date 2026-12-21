<script lang="ts">
  import { app } from './app.svelte';
  import { api, type Backup, type Summary } from './api';
  import { fmtDate, fmtTime } from './model';
  import Icon from './Icon.svelte';

  let { s }: { s: Summary } = $props();
  let list = $state<Backup[] | null>(null);
  let busy = $state(false);

  const load = () => api.backups(s.id).then((b) => (list = b)).catch((e) => app.fail(e));
  load();

  const kb = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`);
  const folderOf = (p: string) => p.replace(/[\\/][^\\/]+$/, '');

  async function now() {
    busy = true;
    try { await api.backupNow(s.id); await load(); app.say('Backup made.'); } catch (e) { app.fail(e); }
    busy = false;
  }
  async function restore(b: Backup) {
    const ok = await app.confirm('Restore this backup?',
      `It opens as a new checklist next to "${s.name}", which is left exactly as it is. Delete whichever one you don't need afterwards.`, 'Restore');
    if (!ok) return;
    busy = true;
    try {
      const r = await api.restore(b.path);
      app.backupsFor = null;
      if (app.screen === 'checklist' && !(await app.leave())) { busy = false; return; }
      await app.refresh();
      app.homeSel = r.id;
      app.homePick = [r.id];
      app.say(`Restored as "${r.name}".`);
    } catch (e) { app.fail(e); }
    busy = false;
  }
  function key(e: KeyboardEvent) { if (e.key === 'Escape' && !app.ask) { e.preventDefault(); app.backupsFor = null; } }
</script>

<svelte:window onkeydown={key} />

<div class="scrim" role="presentation" onmousedown={(e) => e.target === e.currentTarget && (app.backupsFor = null)}>
  <div class="dlg" role="dialog" aria-modal="true" aria-label="Backups">
    <header>
      <h2>Backups of “{s.name}”</h2>
      <button class="btn ghost" aria-label="Close" onclick={() => (app.backupsFor = null)}><Icon name="x" /></button>
    </header>
    <p class="muted">A copy is made automatically every 10 minutes while the checklist is being changed, and when you close it. The newest 3 are kept.</p>

    {#if list === null}
      <p class="muted">Loading…</p>
    {:else if !list.length}
      <p class="none">No backups yet. One is made the first time this checklist is changed.</p>
    {:else}
      <div class="rows">
        {#each list as b, i (b.path)}
          <div class="row">
            <Icon name="history" size={17} />
            <span class="when"><b>{fmtDate(b.at)}</b> {fmtTime(b.at)}{#if i === 0}<span class="tag">newest</span>{/if}</span>
            <span class="muted">{kb(b.size)}</span>
            <button class="btn sm" disabled={busy} onclick={() => restore(b)}>Restore</button>
          </div>
        {/each}
      </div>
    {/if}

    <footer>
      {#if list?.length}<button class="btn ghost" onclick={() => api.openPath(folderOf(list![0].path))}><Icon name="folder" size={16} />Show the files</button>{/if}
      <span class="sp"></span>
      <button class="btn" disabled={busy} onclick={now}><Icon name="save" size={16} />Back up now</button>
    </footer>
  </div>
</div>

<style>
  .dlg { width: min(520px, 94vw); padding: 16px 22px 18px; }
  header { display: flex; align-items: center; gap: 10px; }
  h2 { font-size: 18px; margin-right: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  p { margin: 6px 0 14px; font-size: 13.5px; }
  .none { color: var(--ink-2); padding: 14px 0; }
  .rows { border-top: 1px solid var(--rule); }
  .row { display: grid; grid-template-columns: 20px 1fr auto auto; gap: 12px; align-items: center; padding: 10px 2px; border-bottom: 1px solid var(--rule); color: var(--ink-2); }
  .when { color: var(--ink); display: flex; gap: 8px; align-items: center; }
  .tag { font-size: 11px; font-weight: 600; color: var(--go); background: var(--go-tint); padding: 1px 6px; border-radius: 4px; }
  footer { display: flex; align-items: center; gap: 8px; margin-top: 16px; }
  .sp { flex: 1; }
</style>
