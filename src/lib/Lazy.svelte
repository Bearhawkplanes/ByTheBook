<script lang="ts">
  // Draws its contents only when near the screen (see lazy.ts). `force` draws it anyway (the selected row).
  import type { Snippet } from 'svelte';
  import { useLazy, heights } from './lazy';

  let { key, est, force = false, children }: { key: string; est: number; force?: boolean; children: Snippet } = $props();
  const watch = useLazy();
  let el: HTMLElement | undefined = $state();
  let near = $state(!watch);

  $effect(() => {
    if (!el || !watch) return;
    const box = el;
    return watch(box, (v) => {
      if (!v && near) heights.set(key, box.offsetHeight);
      near = v;
    });
  });
  const show = $derived(near || force);
</script>

<div bind:this={el} class="lz" style:height={show ? null : `${heights.get(key) ?? est}px`}>
  {#if show}{@render children()}{/if}
</div>
