<script lang="ts">
  import { app, type Ask } from './app.svelte';
  let { ask }: { ask: Ask } = $props();
  let value = $state(ask.input ?? '');
  let box: HTMLInputElement | undefined = $state();
  let okBtn: HTMLButtonElement | undefined = $state();

  $effect(() => { (box ?? okBtn)?.focus(); box?.select(); });

  function done(ok: boolean | 'alt') {
    // Read everything before closing: `ask` comes from app.ask, which closing clears.
    const { resolve, input } = ask;
    const answer = ok === 'alt' ? 'alt' : ok ? (input != null ? value : 'ok') : null;
    app.ask = null;
    resolve(answer);
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'Escape') { e.preventDefault(); done(false); }
    if (e.key === 'Enter') { e.preventDefault(); done(true); }
  }
</script>

<div class="scrim" role="presentation" onmousedown={(e) => e.target === e.currentTarget && done(false)}>
  <div class="dlg" role="dialog" aria-modal="true" aria-label={ask.title} tabindex="-1" onkeydown={key}>
    <h2>{ask.title}</h2>
    {#if ask.text}<p>{ask.text}</p>{/if}
    {#if ask.options}
      <select class="input" bind:value aria-label={ask.title}>
        {#each ask.options as o (o.v)}<option value={o.v}>{o.t}</option>{/each}
      </select>
    {:else if ask.input != null}<input class="input" bind:this={box} bind:value />{/if}
    <div class="row">
      <button class="btn" onclick={() => done(false)}>{ask.cancel ?? 'Cancel'}</button>
      {#if ask.alt}<button class="btn" onclick={() => done('alt')}>{ask.alt}</button>{/if}
      <button class="btn primary" class:danger={ask.danger} bind:this={okBtn} onclick={() => done(true)}>{ask.ok ?? 'OK'}</button>
    </div>
  </div>
</div>

<style>
  .scrim { z-index: 90; }
  .dlg { width: min(440px, 92vw); padding: 22px 22px 18px; }
  select.input { width: 100%; height: 36px; appearance: auto; margin-bottom: 4px; }
  h2 { font-size: 18px; margin-bottom: 8px; }
  p { margin: 0 0 14px; color: var(--ink-2); white-space: pre-line; overflow-wrap: anywhere; }
  input { margin: 4px 0 4px; font-size: 15px; }
  .row { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
</style>
