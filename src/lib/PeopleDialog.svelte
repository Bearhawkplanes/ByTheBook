<script lang="ts">
  // Who is working (the name badge, Menu > People…).
  import { app } from './app.svelte';
  import PeopleList from './PeopleList.svelte';
  import Icon from './Icon.svelte';

  const close = () => (app.peopleOpen = false);
  function key(e: KeyboardEvent) { if (e.key === 'Escape' && !app.ask) { e.preventDefault(); close(); } }
</script>

<svelte:window onkeydown={key} />

<div class="scrim" role="presentation" onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="dlg" role="dialog" aria-modal="true" aria-label="Who is working">
    <header>
      <h2>Who is working?</h2>
      <button class="btn ghost" aria-label="Close" onclick={close}><Icon name="x" /></button>
    </header>
    <p class="muted">Check-offs, sign-offs and work photos are recorded under this name.</p>
    <PeopleList onpick={close} />
  </div>
</div>

<style>
  .dlg { width: min(440px, 94vw); padding: 16px 22px 18px; }
  header { display: flex; align-items: center; gap: 10px; }
  header h2 { flex: 1; }
  .muted { font-size: 13px; margin: 6px 0 12px; }
</style>
