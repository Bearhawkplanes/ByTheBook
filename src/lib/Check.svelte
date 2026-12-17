<script lang="ts">
  import Icon from './Icon.svelte';
  let { checked, disabled = false, label, onclick, big = false }:
    { checked: boolean; disabled?: boolean; label: string; onclick: () => void; big?: boolean } = $props();
</script>

<button class="ck" class:on={checked} class:big role="checkbox" aria-checked={checked} aria-label={label} {disabled}
  onclick={(e) => { e.stopPropagation(); onclick(); }}>
  {#if checked}<Icon name="check" size={big ? 16 : 14} stroke={2.4} />{/if}
</button>

<style>
  .ck {
    flex: none; width: 20px; height: 20px; padding: 0; display: grid; place-items: center;
    border: 1.5px solid var(--ink-3); border-radius: 4px; background: var(--sheet); color: #fff;
  }
  .ck.big { width: 22px; height: 22px; }
  .ck:hover:not(:disabled) { border-color: var(--ink); }
  .ck.on { background: var(--go); border-color: var(--go); }
  .ck:disabled { cursor: default; opacity: 0.5; }
</style>
