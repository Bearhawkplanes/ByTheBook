<script lang="ts">
  // Every problem reported in this checklist. Click one to go to its line.
  import { app } from './app.svelte';
  import { fmtTime } from './model';
  import Icon from './Icon.svelte';

  let all = $state(false);
  const list = $derived(app.problems().filter((x) => all || !x.p.fix));
  const open = $derived(app.problems().filter((x) => !x.p.fix).length);
  const close = () => (app.problemsOpen = false);
  function go(id: string) { close(); app.jumpTo(id); app.tab = 'details'; }
  function key(e: KeyboardEvent) { if (e.key === 'Escape' && !app.ask) close(); }
</script>

<svelte:window onkeydown={key} />

<div class="scrim" role="presentation" onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="dlg" role="dialog" aria-modal="true" aria-label="Problems">
    <header>
      <h2><Icon name="flag" size={18} />Problems</h2>
      <div class="seg">
        <button class:on={!all} onclick={() => (all = false)}>Open ({open})</button>
        <button class:on={all} onclick={() => (all = true)}>All, with fixed</button>
      </div>
      <button class="btn ghost" aria-label="Close" onclick={close}><Icon name="x" /></button>
    </header>
    <div class="list">
      {#each list as x (x.p.id)}
        {@const line = x.step ?? x.main}
        <div class="p" class:fixed={!!x.p.fix}>
          <button class="where" onclick={() => go(line.id)} title="Go to this line">
            <span class="n">{x.where}</span>
            <span class="ln">{x.sec.title || 'Untitled'} › {x.main.text || 'Untitled'}{x.step ? ` › ${x.step.text || 'Untitled'}` : ''}</span>
          </button>
          <div class="t">{x.p.text}</div>
          <div class="m">Reported by <b>{x.p.by}</b>, {fmtTime(x.p.at)}</div>
          {#if x.p.fix}
            <div class="m fx"><Icon name="check" size={14} stroke={2.2} />Fixed by <b>{x.p.fix.by}</b>, {fmtTime(x.p.fix.at)}{#if x.p.fix.note}: {x.p.fix.note}{/if}</div>
          {:else}
            <button class="btn sm go" onclick={() => app.fixProblem(line.id, x.p.id)}><Icon name="check" size={14} />Mark fixed</button>
          {/if}
        </div>
      {:else}
        <p class="muted none">{all ? 'No problems have been reported in this checklist.' : 'No open problems.'}</p>
      {/each}
    </div>
  </div>
</div>

<style>
  .scrim { z-index: 80; }
  .dlg { width: min(760px, 94vw); height: min(640px, 86vh); display: flex; flex-direction: column; overflow: hidden; }
  header { display: flex; align-items: center; gap: 12px; padding: 14px 18px; border-bottom: 1px solid var(--rule); }
  h2 { font-size: 19px; display: flex; align-items: center; gap: 8px; margin-right: auto; }
  .seg { display: inline-flex; border: 1px solid var(--rule-2); border-radius: var(--radius); overflow: hidden; }
  .seg button { border: 0; background: none; padding: 5px 12px; color: var(--ink-2); font-size: 13px; }
  .seg button + button { border-left: 1px solid var(--rule-2); }
  .seg button.on { background: var(--primary-bg); color: var(--primary-ink); }
  .list { flex: 1; overflow: auto; padding: 12px 18px 18px; display: flex; flex-direction: column; gap: 10px; }
  .p { border: 1px solid var(--rule-2); border-left: 4px solid var(--stop); border-radius: var(--radius); padding: 10px 14px; background: var(--sheet); display: flex; flex-direction: column; gap: 3px; align-items: flex-start; }
  .p.fixed { border-left-color: var(--go); }
  .p.fixed .t { color: var(--ink-2); }
  .where { display: flex; gap: 8px; border: 0; background: none; padding: 0; color: var(--accent); font-size: 12.5px; text-align: left; }
  .where:hover .ln { text-decoration: underline; }
  .n { font-weight: 700; }
  .t { font-weight: 600; white-space: pre-wrap; }
  .m { font-size: 12.5px; color: var(--ink-3); }
  .m.fx { color: var(--go); display: flex; align-items: center; gap: 5px; }
  .go { margin-top: 6px; background: var(--go); border-color: var(--go); color: #fff; }
  .none { padding: 20px 0; }
</style>
