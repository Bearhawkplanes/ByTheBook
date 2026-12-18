<script lang="ts">
  // Menu > Shortcuts…
  import { app } from './app.svelte';
  import { keys } from './keys.svelte';
  import KeysList from './KeysList.svelte';
  import Icon from './Icon.svelte';

  const close = () => (app.keysOpen = false);
  function key(e: KeyboardEvent) { if (e.key === 'Escape' && !app.ask && !keys.rec) { e.preventDefault(); close(); } }
</script>

<svelte:window onkeydown={key} />

<div class="scrim" role="presentation" onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="dlg" role="dialog" aria-modal="true" aria-label="Shortcuts">
    <header>
      <h2>Shortcuts</h2>
      <button class="btn ghost" aria-label="Close" onclick={close}><Icon name="x" /></button>
    </header>
    <div class="body"><KeysList /></div>
    <footer><button class="btn primary" onclick={close}>Done</button></footer>
  </div>
</div>

<style>
  .dlg { width: min(620px, 94vw); max-height: 88vh; display: flex; flex-direction: column; padding: 16px 22px 18px; }
  header { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
  header h2 { flex: 1; }
  .body { overflow: auto; flex: 1; min-height: 0; padding-right: 6px; }
  footer { display: flex; justify-content: flex-end; margin-top: 14px; }
</style>
