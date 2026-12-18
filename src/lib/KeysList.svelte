<script lang="ts">
  // Every shortcut with its key: click a key box, then press the keys. Used by Settings and Menu > Shortcuts…
  import { app } from './app.svelte';
  import { ACTIONS, FIXED, keys, comboOf } from './keys.svelte';
  import Icon from './Icon.svelte';

  const groups = [...new Set(ACTIONS.map((a) => a.group))];

  function key(e: KeyboardEvent) {
    if (!keys.rec || app.ask) return;
    e.preventDefault();
    e.stopPropagation();
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return; // wait for the rest
    const id = keys.rec;
    if (e.key === 'Escape') { keys.rec = null; return; }
    keys.rec = null;
    if (e.key === 'Delete' || e.key === 'Backspace') { keys.set(id, ''); return; }
    const combo = comboOf(e);
    const was = keys.set(id, combo);
    if (was === 'reserved') app.say(`${combo} always does the same thing, so it can't be changed.`);
    else if (was) app.say(`${combo} was taken from “${was.t}”.`);
  }
  $effect(() => () => { keys.rec = null; });
</script>

<svelte:window onkeydowncapture={key} />

<p class="muted intro">Click a key box, then press the keys you want. Esc cancels, Delete clears it. Saved on this computer. Keys without Ctrl or Alt do nothing while you type in a box.</p>
<section>
  <h4>Always</h4>
  {#each FIXED as [k, t] (k)}
    <div class="krow"><span>{t}</span><kbd>{k}</kbd></div>
  {/each}
</section>
{#each groups as g (g)}
  <section>
    <h4>{g}</h4>
    {#each ACTIONS.filter((a) => a.group === g) as a (a.id)}
      {@const k = keys.keyOf(a.id)}
      <div class="krow">
        <span>{a.t}</span>
        <button class="kbtn" class:none={!k} class:rec={keys.rec === a.id} onclick={() => (keys.rec = keys.rec === a.id ? null : a.id)}>
          {keys.rec === a.id ? 'Press the keys…' : k || 'Not set'}
        </button>
        <button class="kx" disabled={!k} title="Remove this shortcut" aria-label="Remove the shortcut for {a.t}" onclick={() => keys.set(a.id, '')}><Icon name="x" size={13} /></button>
      </div>
    {/each}
  </section>
{/each}
<button class="btn sm reset" onclick={async () => { if (await app.confirm('Put every shortcut back to how it started?', '', 'Reset')) keys.reset(); }}>Reset to how they started</button>

<style>
  .intro { font-size: 13px; margin: 0 0 8px; }
  h4 { font: 600 13.5px var(--font-display); margin: 16px 0 6px; color: var(--ink-2); }
  section:first-of-type h4 { margin-top: 4px; }
  .krow { display: flex; align-items: center; gap: 8px; min-height: 34px; border-bottom: 1px solid var(--rule); font-size: 13.5px; }
  .krow > span { flex: 1; }
  kbd { font: 600 12px var(--font); color: var(--ink-2); background: var(--paper); border: 1px solid var(--rule-2); border-radius: 4px; padding: 2px 8px; }
  .kbtn { min-width: 130px; height: 28px; border: 1px solid var(--rule-2); border-radius: var(--radius); background: var(--paper); color: var(--ink); font: 600 12.5px var(--font); }
  .kbtn:hover { border-color: var(--ink-3); }
  .kbtn.none { color: var(--ink-3); font-weight: 400; }
  .kbtn.rec { border-color: var(--accent); background: var(--accent-tint); color: var(--ink); }
  .kx { width: 26px; height: 26px; display: grid; place-items: center; border: 0; border-radius: 4px; background: none; color: var(--ink-3); }
  .kx:hover:not(:disabled) { background: var(--hover-2); color: var(--stop); }
  .kx:disabled { opacity: 0.3; }
  .reset { margin-top: 14px; }
</style>
