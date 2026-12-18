<script lang="ts">
  // One main item with its steps.
  import { app } from './app.svelte';
  import { type Item, type Section, fmtTime, fmtEst, openIssues } from './model';
  import Check from './Check.svelte';
  import Icon from './Icon.svelte';

  let { sec, item, n }: { sec: Section; item: Item; n: string } = $props();

  const stepsDone = $derived(item.steps.filter((s) => s.done).length);
  // In the parts list, quantity and size are typed right on the row while editing.
  const parts = $derived(sec.kind === 'parts');
  const complete = $derived(app.isComplete(sec, item));

  function enter(e: KeyboardEvent, it: Item, parent: Item | null, index: number) {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    // Enter on a line starts the next one of the same kind.
    const next = parent ? app.addStep(parent, index) : app.addItem(sec, sec.items.indexOf(it));
    if (next) app.focusLater(next.id);
  }
  // Ctrl/Shift click picks rows; keep the typing box from taking the click.
  function pickDown(e: MouseEvent) {
    if (app.editing && (e.ctrlKey || e.metaKey || e.shiftKey)) e.preventDefault();
  }
  function key(e: KeyboardEvent, it: Item) {
    if ((e.key === 'Backspace' || e.key === 'Delete') && !it.text && (e.target as HTMLInputElement).value === '') {
      e.preventDefault();
      app.removeItem(it.id);
    }
  }
</script>

{#snippet qs(it: Item)}
  <span class="qs">
    <input class="q" bind:value={it.qty} placeholder="Qty" aria-label="Quantity" onfocus={() => app.select(it.id)} onclick={(e) => e.stopPropagation()} />
    <input class="z" bind:value={it.size} placeholder="Size / part no." aria-label="Size or part number" onfocus={() => app.select(it.id)} onclick={(e) => e.stopPropagation()} />
  </span>
{/snippet}

{#snippet meta(it: Item)}
  <span class="meta">
    {#if !(parts && app.editing)}
      {#if it.qty}<span class:qty={parts} title="Quantity">×{it.qty}</span>{/if}
      {#if it.size}<span title="Size">{it.size}</span>{/if}
    {/if}
    {#if it.spec}<span class="spec" title="Values / limits">{it.spec}</span>{/if}
    {#if it.page}<span class="pg" title="PDF pages">p.{it.page}</span>{/if}
    {#if it.est}<span class="est" title="Estimated time"><Icon name="clock" size={13} />{fmtEst(it.est)}</span>{/if}
    {#if openIssues(it)}<span class="flag" title="{openIssues(it)} open problem{openIssues(it) > 1 ? 's' : ''}: see the Details tab"><Icon name="flag" size={14} />{openIssues(it)}</span>{/if}
    {#if it.media.length}<span class="pics" title="{it.media.length} pictures"><Icon name="image" size={15} />{it.media.length}</span>{/if}
    {#if it.wp.length}<span class="pics wpc" title="{it.wp.length} work photos"><Icon name="camera" size={15} />{it.wp.length}</span>{/if}
  </span>
{/snippet}

<div class="item" class:done={complete} data-row={item.id}>
  <div class="row main" class:on={app.sel === item.id || app.multiSet.has(item.id)} class:hit={app.hitSet.has(item.id)} role="treeitem" aria-selected={app.sel === item.id} tabindex="-1"
    onclick={(e) => app.rowClick(item.id, e)} onmousedown={pickDown} onkeydown={() => {}}>
    <button class="fold" class:shut={!item.open} aria-label={item.open ? 'Fold steps' : 'Show steps'}
      style:visibility={item.steps.length || app.editing ? 'visible' : 'hidden'}
      onclick={(e) => { e.stopPropagation(); item.open = !item.open; }}><Icon name="down" size={16} /></button>
    {#if item.steps.length}
      <span class="count" class:all={item.done} title="{stepsDone} of {item.steps.length} steps done">
        {#if item.done}<Icon name="check" size={14} stroke={2.4} />{:else}{stepsDone}/{item.steps.length}{/if}
      </span>
    {:else}
      <Check big checked={item.done} disabled={app.editing || !!item.sign} label="Done: {item.text}" onclick={() => app.toggle(item.id)} />
    {/if}
    <span class="num">{n}</span>
    {#if app.editing}
      <input class="txt" data-input={item.id} bind:value={item.text} placeholder={parts ? 'Part' : 'Main item'}
        onkeydown={(e) => { enter(e, item, null, 0); key(e, item); }} onfocus={() => app.select(item.id)} />
      {#if parts}{@render qs(item)}{/if}
    {:else}
      <span class="txt">{item.text || 'Untitled'}</span>
    {/if}
    {@render meta(item)}
    {#if item.done && !app.editing && !item.steps.length}<span class="by">{item.by} · {fmtTime(item.at)}</span>{/if}
    {#if sec.sign && !app.editing}
      <button class="sign" class:signed={!!item.sign} disabled={!item.done && !item.sign}
        title={item.sign ? `Signed by ${item.sign.by}, ${fmtTime(item.sign.at)}` : 'Sign off when every step is done'}
        onclick={(e) => { e.stopPropagation(); app.signOff(item.id); }}>
        <Icon name="sign" size={15} />{item.sign ? item.sign.by : 'Sign off'}
      </button>
    {/if}
    {#if app.editing}
      <span class="tools">
        <button title="Add a step" onclick={(e) => { e.stopPropagation(); const s = app.addStep(item); app.focusLater(s.id); }}><Icon name="plus" size={15} /></button>
        <button title="Move up" onclick={(e) => { e.stopPropagation(); app.move(sec.items, sec.items.indexOf(item), -1); }}><Icon name="up" size={15} /></button>
        <button title="Move down" onclick={(e) => { e.stopPropagation(); app.move(sec.items, sec.items.indexOf(item), 1); }}><Icon name="dn" size={15} /></button>
        <button title="Delete" class="del" onclick={(e) => { e.stopPropagation(); app.removeItem(item.id); }}><Icon name="trash" size={15} /></button>
      </span>
    {/if}
  </div>

  {#if item.open && (item.steps.length || app.editing)}
    <div class="steps">
    {#each item.steps as st, j (st.id)}
      <div class="row step" class:on={app.sel === st.id || app.multiSet.has(st.id)} class:hit={app.hitSet.has(st.id)} class:done={st.done} data-row={st.id} role="treeitem" aria-selected={app.sel === st.id}
        tabindex="-1" onclick={(e) => app.rowClick(st.id, e)} onmousedown={pickDown} onkeydown={() => {}}>
        <Check checked={st.done} disabled={app.editing || !!item.sign} label="Done: {st.text}" onclick={() => app.toggle(st.id)} />
        <span class="num">{n}.{j + 1}</span>
        {#if app.editing}
          <input class="txt" data-input={st.id} bind:value={st.text} placeholder="Step"
            onkeydown={(e) => { enter(e, st, item, j); key(e, st); }} onfocus={() => app.select(st.id)} />
          {#if parts}{@render qs(st)}{/if}
        {:else}
          <span class="txt">{st.text || 'Untitled'}</span>
        {/if}
        {@render meta(st)}
        {#if st.done && !app.editing}<span class="by">{st.by} · {fmtTime(st.at)}</span>{/if}
        {#if app.editing}
          <span class="tools">
            <button title="Move up" onclick={(e) => { e.stopPropagation(); app.move(item.steps, j, -1); }}><Icon name="up" size={15} /></button>
            <button title="Move down" onclick={(e) => { e.stopPropagation(); app.move(item.steps, j, 1); }}><Icon name="dn" size={15} /></button>
            <button title="Delete" class="del" onclick={(e) => { e.stopPropagation(); app.removeItem(st.id); }}><Icon name="trash" size={15} /></button>
          </span>
        {/if}
      </div>
    {/each}
    {#if app.editing}
      <button class="addstep" onclick={() => { const s = app.addStep(item); app.focusLater(s.id); }}><Icon name="plus" size={14} />Add step</button>
    {/if}
    </div>
  {/if}
</div>

<style>
  .item { margin: 10px 14px; border: 1px solid var(--rule-2); border-radius: 10px; background: var(--paper); overflow: hidden; transition: border-color 0.2s; }
  .item.done { border-color: color-mix(in srgb, var(--go) 45%, var(--rule-2)); }
  .row { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 4px 12px 4px 8px; cursor: default; }
  .row:hover { background: var(--hover); }
  .row.hit { background: var(--hit); }
  .wpc { color: var(--go); }
  .row.on { background: var(--accent-tint); box-shadow: inset 3px 0 0 var(--accent); }
  .steps { margin: 0 10px 8px 40px; border-left: 2px solid var(--rule-2); }
  .steps .row { border-top: 1px solid var(--rule); border-radius: 0 6px 6px 0; }
  .steps .row:first-child { border-top: 0; }
  .main .txt { font-weight: 600; font-size: 15px; }
  .step { padding-left: 12px; min-height: 38px; }
  .step .txt { font-size: 14.5px; }
  .item.done .main .txt, .step.done .txt { color: var(--ink-3); }
  .num { flex: none; min-width: 26px; color: var(--ink-3); font-size: 12.5px; }
  .txt { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* In Edit mode the box is as wide as what is typed (or its placeholder), not the whole row. */
  input.txt { flex: 0 1 auto; field-sizing: content; min-width: 6ch; max-width: 100%; border: 1px solid var(--rule-2); background: transparent; padding: 3px 8px; margin-left: -4px; border-radius: 5px; }
  input.txt:hover { border-color: var(--ink-3); }
  input.txt:focus { outline: none; border-color: var(--accent); background: var(--sheet); }
  .fold { flex: none; width: 24px; height: 24px; padding: 0; border: 0; background: none; color: var(--ink-3); display: grid; place-items: center; border-radius: 4px; transition: transform 0.12s; }
  .fold:hover { background: var(--hover-2); color: var(--ink); }
  .fold.shut { transform: rotate(-90deg); }
  .count { flex: none; width: 22px; height: 22px; display: grid; place-items: center; font-size: 10.5px; font-weight: 700; color: var(--ink-2); border-radius: 50%; box-shadow: inset 0 0 0 1.5px var(--rule-2); }
  .count.all { background: var(--go); color: #fff; box-shadow: none; }
  .meta { display: flex; gap: 6px; flex: none; color: var(--ink-3); font-size: 12.5px; }
  .meta > span { display: inline-flex; align-items: center; gap: 3px; height: 22px; padding: 0 8px; border: 1px solid var(--rule-2); border-radius: 11px; white-space: nowrap; }
  .meta .spec { color: var(--ink-2); font-weight: 600; }
  .meta .pg { color: var(--accent); border-color: color-mix(in srgb, var(--accent) 55%, transparent); font-weight: 600; }
  .qs { display: flex; gap: 6px; flex: none; }
  /* A narrow list: quantity and size go on a second line under the part's name. */
  .item { container-type: inline-size; }
  @container (max-width: 560px) {
    .row:has(.qs) { flex-wrap: wrap; row-gap: 4px; }
    .row:has(.qs) input.txt { flex: 1 1 auto; }
    .row:has(.qs) .qs { order: 10; flex: 1 1 100%; padding-left: 66px; }
    .step:has(.qs) .qs { padding-left: 46px; }
  }
  .qs input { height: 30px; border: 1px solid var(--rule-2); border-radius: 6px; background: var(--sheet); color: var(--ink); padding: 0 8px; font: inherit; font-size: 13.5px; }
  .qs input:focus { outline: none; border-color: var(--accent); }
  .qs .q { width: 60px; text-align: center; font-weight: 600; }
  .qs .z { width: 150px; }
  .meta .qty { color: var(--ink); font-weight: 700; border-color: var(--ink-3); }
  .meta .flag { color: #fff; background: var(--stop); border-color: var(--stop); font-weight: 700; }
  .by { flex: none; color: var(--go); font-size: 12.5px; }
  .sign { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border: 1px dashed var(--ink-3); border-radius: var(--radius); background: none; font-size: 13px; color: var(--ink-2); }
  .sign:hover:not(:disabled) { border-style: solid; border-color: var(--ink); color: var(--ink); }
  .sign:disabled { opacity: 0.4; cursor: default; }
  .sign.signed { border: 1px solid var(--go); background: var(--go-tint); color: var(--go); font-weight: 600; }
  .tools { display: flex; gap: 2px; flex: none; opacity: 0; margin-left: auto; }
  .row:hover .tools, .row.on .tools { opacity: 1; }
  .tools button { width: 28px; height: 28px; padding: 0; border: 0; background: none; color: var(--ink-3); display: grid; place-items: center; border-radius: 4px; }
  .tools button:hover { background: var(--hover-2); color: var(--ink); }
  .tools .del:hover { color: var(--stop); }
  .addstep { display: inline-flex; align-items: center; gap: 4px; margin: 6px 0 2px 10px; padding: 4px 10px; border: 1px solid var(--rule-2); background: var(--sheet); color: var(--ink-2); font-size: 13px; border-radius: var(--radius); }
  .addstep:hover { color: var(--ink); background: var(--hover-2); }
</style>
