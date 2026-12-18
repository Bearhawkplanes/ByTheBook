<script lang="ts">
  import { save } from '@tauri-apps/plugin-dialog';
  import { app } from './app.svelte';
  import { api, type LogEntry } from './api';
  import Icon from './Icon.svelte';

  let rows = $state<LogEntry[]>([]);
  let q = $state('');
  let who = $state('');
  let ev = $state('');
  const people = $derived([...new Set(rows.map((r) => r.who).filter(Boolean))].sort());
  const events = $derived([...new Set(rows.map((r) => r.event))].sort());
  const shown = $derived(rows.filter((r) =>
    (!who || r.who === who) && (!ev || r.event === ev) &&
    (!q.trim() || `${r.who} ${r.event} ${r.item} ${r.detail}`.toLowerCase().includes(q.trim().toLowerCase()))));

  // The open checklist's log, or (from the main menu) one read straight from its file.
  const other = app.logFor;
  const title = other?.name ?? app.doc?.name ?? 'Checklist';
  $effect(() => {
    (other ? api.logList(other.id) : app.flush().then(() => api.logList())).then((r) => (rows = r)).catch((e) => app.fail(e));
  });
  const close = () => { app.logOpen = false; app.logFor = null; };

  const fmt = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const when = (ms: number) => fmt.format(ms);
  // A long log is drawn 300 rows at a time (searching and saving still cover all of it).
  const PAGE = 300;
  let limit = $state(PAGE);
  $effect(() => { q; who; ev; limit = PAGE; });

  /** The rows shown, as a CSV file that opens in Excel. */
  async function saveCsv() {
    const dest = await save({ defaultPath: `${title.replace(/[<>:"/\\|?*]/g, '_')} - activity log.csv`, filters: [{ name: 'Spreadsheet (CSV)', extensions: ['csv'] }] });
    if (!dest) return;
    const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const iso = (ms: number) => { const d = new Date(ms); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
    const lines = [['When', 'Who', 'What', 'Line', 'Details'], ...shown.map((r) => [iso(r.at), r.who, r.event, r.item, r.detail])];
    const text = '﻿' + lines.map((l) => l.map(cell).join(',')).join('\r\n') + '\r\n';
    try { await api.writeFile(dest, new TextEncoder().encode(text)); app.say('Log saved.'); } catch (e) { app.fail(e); }
  }
  function key(e: KeyboardEvent) { if (e.key === 'Escape' && !app.ask) close(); }
</script>

<svelte:window onkeydown={key} />

<div class="scrim" role="presentation" onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="dlg" role="dialog" aria-modal="true" aria-label="Activity log">
    <header>
      <h2>Activity log{#if other}<span class="of"> · {title}</span>{/if}</h2>
      <select class="input sel" bind:value={who} aria-label="Person">
        <option value="">Everyone</option>
        {#each people as p (p)}<option value={p}>{p}</option>{/each}
      </select>
      <select class="input sel" bind:value={ev} aria-label="Kind of entry">
        <option value="">Everything</option>
        {#each events as x (x)}<option value={x}>{x}</option>{/each}
      </select>
      <input class="input" bind:value={q} placeholder="Search" aria-label="Search the log" />
      <button class="btn sm" onclick={saveCsv} disabled={!shown.length} title="Save the entries shown as a spreadsheet (CSV)"><Icon name="save" size={15} />Save as CSV</button>
      <button class="btn ghost" aria-label="Close" onclick={close}><Icon name="x" /></button>
    </header>
    <div class="tbl">
      {#each shown.slice(0, limit) as r, i (i)}
        <div class="r"><span class="muted">{when(r.at)}</span><b>{r.who || '—'}</b><span class="ev">{r.event}</span><span>{r.item}{#if r.detail} <i class="muted">{r.detail}</i>{/if}</span></div>
      {:else}
        <p class="muted">{rows.length ? 'Nothing matches.' : 'Nothing recorded yet.'}</p>
      {/each}
      {#if shown.length > limit}
        <button class="btn more" onclick={() => (limit += PAGE * 3)}>Show more ({(shown.length - limit).toLocaleString()} older)</button>
      {/if}
    </div>
    <footer class="muted">{shown.length.toLocaleString()} of {rows.length.toLocaleString()} entries</footer>
  </div>
</div>

<style>
  .scrim { z-index: 80; }
  .dlg { width: min(980px, 94vw); height: min(660px, 88vh); display: flex; flex-direction: column; overflow: hidden; }
  header { display: flex; gap: 8px; align-items: center; padding: 14px 18px; border-bottom: 1px solid var(--rule); flex-wrap: wrap; }
  h2 { font-size: 20px; margin-right: auto; }
  .of { color: var(--ink-3); font-weight: 400; }
  .sel { width: auto; max-width: 160px; padding: 5px 8px; }
  header input { width: 200px; }
  .tbl { flex: 1; overflow: auto; padding: 4px 18px 18px; }
  .r { display: grid; grid-template-columns: 190px 120px 140px 1fr; gap: 12px; padding: 7px 0; border-bottom: 1px solid var(--rule); font-size: 13.5px; }
  .ev { color: var(--ink-2); }
  .more { margin: 14px auto 0; display: flex; }
  i { font-style: normal; }
  footer { padding: 8px 18px; border-top: 1px solid var(--rule); font-size: 12.5px; }
</style>
