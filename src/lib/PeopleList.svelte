<script lang="ts">
  // Everyone who works on this computer: pick who is working, add or take off names. Names only (no PINs yet).
  import { app } from './app.svelte';
  import Icon from './Icon.svelte';

  let { onpick }: { onpick?: () => void } = $props();
  let name = $state('');
  const pick = (n: string) => { app.setWho(n); app.say(`Now working: ${n}.`); onpick?.(); };
  function add() {
    const n = name.trim();
    if (!n) return;
    name = '';
    pick(n);
  }
  async function remove(n: string) {
    if (!(await app.confirm(`Take ${n} off the list?`, 'Their check-offs and log entries stay as they are.', 'Take off', true))) return;
    app.setPeople(app.people.filter((p) => p !== n));
    if (app.who === n) app.setWho('');
  }
</script>

{#if app.people.length}
  <div class="list">
    {#each app.people as p (p)}
      <div class="person" class:on={p === app.who}>
        <button class="pick" onclick={() => pick(p)}>
          <span class="av">{p.slice(0, 1).toUpperCase()}</span><span class="nm">{p}</span>
          {#if p === app.who}<span class="now"><Icon name="check" size={13} />working</span>{/if}
        </button>
        <button class="x" title="Take off the list" aria-label="Take {p} off the list" onclick={() => remove(p)}><Icon name="x" size={14} /></button>
      </div>
    {/each}
  </div>
{/if}
<form class="add" onsubmit={(e) => { e.preventDefault(); add(); }}>
  <input class="input" bind:value={name} placeholder={app.people.length ? 'Someone else' : 'Your name'} aria-label="Name" />
  <button class="btn primary" disabled={!name.trim()}><Icon name="plus" size={15} />Add and pick</button>
</form>

<style>
  .list { display: flex; flex-direction: column; gap: 4px; max-height: 50vh; overflow: auto; margin-bottom: 12px; }
  .person { display: flex; align-items: center; border: 1px solid var(--rule-2); border-radius: var(--radius); background: var(--paper); }
  .person.on { border-color: var(--go); background: var(--go-tint); }
  .pick { flex: 1; display: flex; align-items: center; gap: 10px; min-width: 0; padding: 7px 10px; border: 0; background: none; color: var(--ink); text-align: left; font-size: 14px; }
  .av { width: 28px; height: 28px; flex: none; display: grid; place-items: center; border-radius: 50%; background: var(--accent); color: #fff; font-weight: 700; font-size: 13px; }
  .nm { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .now { display: inline-flex; align-items: center; gap: 3px; color: var(--go); font-size: 12px; font-weight: 600; }
  .x { width: 30px; height: 30px; margin-right: 4px; display: grid; place-items: center; border: 0; border-radius: 4px; background: none; color: var(--ink-3); }
  .x:hover { background: var(--hover-2); color: var(--stop); }
  .add { display: flex; gap: 8px; }
  .add .input { flex: 1; height: 36px; }
</style>
