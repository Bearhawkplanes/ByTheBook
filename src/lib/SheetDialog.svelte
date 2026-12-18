<script lang="ts">
  // Importing a checklist from Excel or a CSV file: choose what each column is, see the result, create it.
  import { app } from './app.svelte';
  import { api } from './api';
  import { ROLES, guessRoles, looksLikeHeadings, parseCsv, plainRoles, rowsToDoc, type Role } from './sheet';
  import { fmtEst, estOfSection } from './model';
  import Icon from './Icon.svelte';

  const path = app.sheetFrom!;
  const file = path.split(/[\\/]/).pop()!;
  let sheets = $state<{ name: string; rows: string[][] }[]>([]);
  let si = $state(0);
  let heads = $state(true);
  let roles = $state<Role[]>([]);
  let name = $state(file.replace(/\.[^.]+$/, ''));
  let error = $state('');
  let loading = $state(true);

  async function load() {
    try {
      sheets = /\.(csv|tsv|txt)$/i.test(path) ? [{ name: file, rows: parseCsv(await api.readText(path)) }] : await api.readSheets(path);
      if (!sheets.length) error = 'There is nothing in this spreadsheet.';
      else pickSheet(0);
    } catch (e) { error = String(e); }
    loading = false;
  }
  load();

  function pickSheet(i: number) {
    si = i;
    const rows = sheets[i].rows;
    heads = rows.length > 1 && looksLikeHeadings(rows[0]);
    roles = heads ? guessRoles(rows[0]) : plainRoles(rows);
    if (!roles.some((r) => r === 'main' || r === 'step')) roles = plainRoles(rows.slice(heads ? 1 : 0));
    if (sheets.length > 1 && i > 0) name = `${file.replace(/\.[^.]+$/, '')} - ${sheets[i].name}`;
  }

  const rows = $derived(sheets[si]?.rows ?? []);
  const width = $derived(Math.max(0, ...rows.slice(0, 200).map((r) => r.length)));
  const body = $derived(heads ? rows.slice(1) : rows);
  const hoursCol = $derived.by(() => { const c = roles.indexOf('est'); return heads && c >= 0 && /hour|hrs/i.test(rows[0]?.[c] ?? ''); });
  const result = $derived(roles.length ? rowsToDoc(body, roles, name.trim() || 'Imported checklist', hoursCol) : null);
  const total = $derived(result ? result.doc.sections.reduce((a, s) => a + estOfSection(s).all, 0) : 0);
  const ok = $derived(!!result && result.mains > 0);

  function setRole(c: number, r: Role) {
    const next = [...roles];
    while (next.length < width) next.push('skip');
    // One column per job, except "Leave out".
    if (r !== 'skip') next.forEach((x, k) => { if (x === r) next[k] = 'skip'; });
    next[c] = r;
    roles = next;
  }

  const close = () => (app.sheetFrom = null);
  async function make(mode: 'new' | 'append') {
    if (!result) return;
    close();
    await app.importDoc(result.doc, mode, `from ${file}`);
  }
  function key(e: KeyboardEvent) { if (e.key === 'Escape' && !app.ask) close(); }
</script>

<svelte:window onkeydown={key} />

<div class="scrim" role="presentation" onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="dlg" role="dialog" aria-modal="true" aria-label="Import a spreadsheet">
    <header>
      <h2><Icon name="sheet" size={18} />Import a spreadsheet</h2>
      <span class="muted fn">{file}</span>
      <button class="btn ghost" aria-label="Close" onclick={close}><Icon name="x" /></button>
    </header>

    {#if loading}
      <p class="msg muted">Reading the file…</p>
    {:else if error}
      <p class="msg">{error}</p>
    {:else}
      <div class="opts">
        {#if sheets.length > 1}
          <label class="field"><span>Sheet</span>
            <select class="input" value={si} onchange={(e) => pickSheet(Number(e.currentTarget.value))}>
              {#each sheets as s, i (i)}<option value={i}>{s.name} ({s.rows.length} rows)</option>{/each}
            </select>
          </label>
        {/if}
        <label class="field grow"><span>Checklist name</span><input class="input" bind:value={name} /></label>
        <label class="chk"><input type="checkbox" bind:checked={heads} />The first row is headings</label>
      </div>
      <p class="tip muted">Choose what each column holds. A row with a <b>Section</b> starts a section, a row with a <b>Main item</b> starts a main item, and a <b>Step</b> goes under the main item above it. Times like 45m, 1:30 or 2h are read as estimated time.</p>

      <div class="grid">
        <table>
          <thead>
            <tr>
              {#each Array(width) as _, c (c)}
                <th class:skip={(roles[c] ?? 'skip') === 'skip'}>
                  <select value={roles[c] ?? 'skip'} onchange={(e) => setRole(c, e.currentTarget.value as Role)} aria-label="Column {c + 1}">
                    {#each ROLES as o (o.r)}<option value={o.r}>{o.t}</option>{/each}
                  </select>
                  {#if heads}<div class="hd">{rows[0]?.[c] ?? ''}</div>{/if}
                </th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each body.slice(0, 12) as r, i (i)}
              <tr>{#each Array(width) as _, c (c)}<td class:skip={(roles[c] ?? 'skip') === 'skip'}>{r[c] ?? ''}</td>{/each}</tr>
            {/each}
          </tbody>
        </table>
        {#if body.length > 12}<p class="more muted">and {body.length - 12} more rows</p>{/if}
      </div>
    {/if}

    <footer>
      <span class="sum">
        {#if result && ok}
          <b>{result.sections}</b> {result.sections === 1 ? 'section' : 'sections'}, <b>{result.mains}</b> main {result.mains === 1 ? 'item' : 'items'}, <b>{result.steps}</b> {result.steps === 1 ? 'step' : 'steps'}{#if total} · {fmtEst(total)} estimated{/if}
        {:else if !loading && !error}
          <span class="muted">Set a column to Main item (or Step) to import.</span>
        {/if}
      </span>
      <button class="btn" onclick={close}>Cancel</button>
      {#if app.doc}<button class="btn" disabled={!ok} onclick={() => make('append')}>Add to this checklist</button>{/if}
      <button class="btn primary" disabled={!ok} onclick={() => make('new')}>Create checklist</button>
    </footer>
  </div>
</div>

<style>
  .scrim { z-index: 80; }
  .dlg { width: min(1100px, 95vw); height: min(760px, 90vh); display: flex; flex-direction: column; overflow: hidden; }
  header { display: flex; align-items: center; gap: 12px; padding: 14px 18px; border-bottom: 1px solid var(--rule); }
  h2 { font-size: 19px; display: flex; align-items: center; gap: 8px; }
  .fn { margin-right: auto; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .msg { padding: 30px 18px; }
  .opts { display: flex; gap: 14px; align-items: flex-end; padding: 14px 18px 0; flex-wrap: wrap; }
  .opts .grow { flex: 1; min-width: 240px; }
  .opts select { width: auto; }
  .chk { display: flex; align-items: center; gap: 6px; font-size: 13.5px; height: 36px; }
  .tip { padding: 10px 18px 0; font-size: 13px; margin: 0; }
  .grid { flex: 1; min-height: 0; overflow: auto; margin: 12px 18px 0; border: 1px solid var(--rule-2); border-radius: 8px; }
  table { border-collapse: collapse; font-size: 13px; min-width: 100%; }
  th, td { border-bottom: 1px solid var(--rule); border-right: 1px solid var(--rule); padding: 6px 8px; text-align: left; vertical-align: top; max-width: 280px; }
  td { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  th { position: sticky; top: 0; background: var(--paper); z-index: 1; font-weight: 400; min-width: 130px; }
  th select { width: 100%; font: inherit; font-weight: 600; padding: 4px 6px; border: 1px solid var(--accent); border-radius: 5px; background: var(--sheet); color: var(--ink); }
  th.skip select { border-color: var(--rule-2); font-weight: 400; color: var(--ink-3); }
  .hd { margin-top: 4px; font-size: 12px; color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  td.skip { color: var(--ink-3); opacity: 0.55; }
  .more { padding: 8px; margin: 0; font-size: 12.5px; }
  footer { display: flex; align-items: center; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--rule); margin-top: 12px; }
  .sum { margin-right: auto; font-size: 13.5px; }
</style>
