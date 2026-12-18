<script lang="ts">
  // Every quantity and size in the checklist in one list: to print, or to save for Excel for ordering.
  import { save } from '@tauri-apps/plugin-dialog';
  import { app } from './app.svelte';
  import { api } from './api';
  import { partRows, partsCsv } from './parts';
  import Icon from './Icon.svelte';

  const saved = JSON.parse(localStorage.getItem('btb.parts') ?? '{}');
  let left = $state(!!saved.left);
  let combine = $state(saved.combine !== false);
  $effect(() => localStorage.setItem('btb.parts', JSON.stringify({ left, combine })));
  const rows = $derived(partRows(app.doc!, left, combine));
  const close = () => (app.partsOpen = false);

  async function csv() {
    const dest = await save({ defaultPath: `${app.doc!.name.replace(/[<>:"/\\|?*]/g, '_')} - parts.csv`, filters: [{ name: 'Spreadsheet (CSV)', extensions: ['csv'] }] });
    if (!dest) return;
    try { await api.writeFile(dest, new TextEncoder().encode(partsCsv(rows))); app.say('Parts list saved.'); } catch (e) { app.fail(e); }
  }
  function print() { close(); app.print({ progress: true, details: true, notes: false, pictures: false, photos: false, only: 'parts', left, combine }); }
  function key(e: KeyboardEvent) { if (e.key === 'Escape' && !app.ask) close(); }
</script>

<svelte:window onkeydown={key} />

<div class="scrim" role="presentation" onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="dlg" role="dialog" aria-modal="true" aria-label="Parts list">
    <header>
      <h2><Icon name="parts" size={18} />Parts list</h2>
      <label><input type="checkbox" bind:checked={combine} />Combine the same parts</label>
      <label><input type="checkbox" bind:checked={left} />Only lines not done yet</label>
      <button class="btn ghost" aria-label="Close" onclick={close}><Icon name="x" /></button>
    </header>
    <div class="tbl">
      <div class="th"><span>Part / line</span><span>Quantity</span><span>Size</span><span>Spec</span><span>Where</span></div>
      {#each rows as r, i (i)}
        <div class="tr" class:done={r.done}>
          <span class="t">{r.text}</span><span class="q">{r.qty}</span><span>{r.size}</span><span class="muted">{r.spec}</span>
          <span class="w muted" title={r.where.join(', ')}>{r.where.length > 3 ? `${r.where.slice(0, 3).join(', ')} +${r.where.length - 3}` : r.where.join(', ')}</span>
        </div>
      {:else}
        <p class="muted none">No lines have a quantity or a size{left ? ' that is not done yet' : ''}. Add them in Edit mode, in the Details tab.</p>
      {/each}
    </div>
    <footer>
      <span class="muted">{rows.length} {rows.length === 1 ? 'row' : 'rows'}{combine ? ', the same parts combined' : ''}</span>
      <button class="btn" onclick={csv} disabled={!rows.length}><Icon name="save" size={15} />Save for Excel (CSV)</button>
      <button class="btn primary" onclick={print} disabled={!rows.length}><Icon name="print" size={15} />Print…</button>
    </footer>
  </div>
</div>

<style>
  .scrim { z-index: 80; }
  .dlg { width: min(940px, 94vw); height: min(680px, 88vh); display: flex; flex-direction: column; overflow: hidden; }
  header { display: flex; align-items: center; gap: 16px; padding: 14px 18px; border-bottom: 1px solid var(--rule); flex-wrap: wrap; }
  h2 { font-size: 19px; display: flex; align-items: center; gap: 8px; margin-right: auto; }
  header label { display: flex; align-items: center; gap: 6px; font-size: 13.5px; }
  .tbl { flex: 1; overflow: auto; padding: 0 18px 12px; }
  .th, .tr { display: grid; grid-template-columns: minmax(0, 2.4fr) 1fr 1fr 1.2fr 1fr; gap: 12px; padding: 7px 0; border-bottom: 1px solid var(--rule); font-size: 13.5px; align-items: baseline; }
  .th { position: sticky; top: 0; background: var(--sheet); font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-3); padding-top: 12px; z-index: 1; }
  .tr.done { color: var(--ink-3); }
  .tr.done .t { text-decoration: line-through; }
  .t { font-weight: 600; overflow-wrap: anywhere; }
  .q { font-variant-numeric: tabular-nums; font-weight: 600; }
  .w { font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .none { padding: 20px 0; }
  footer { display: flex; align-items: center; gap: 8px; padding: 12px 18px; border-top: 1px solid var(--rule); }
  footer .muted { margin-right: auto; font-size: 13px; }
</style>
