<script lang="ts">
  // The loading screen: shown while a checklist opens or closes, a PDF is made, files come in.
  // It fades in only after a moment, so quick jobs never flash it. The bar is animated by the
  // compositor, so it keeps moving even while the page itself is busy.
  import { app } from './app.svelte';
</script>

{#if app.busy}
  <div class="busy" role="status" aria-live="polite">
    <div class="card">
      <div class="t">{app.busy.title}</div>
      {#if app.busy.detail}<div class="d">{app.busy.detail}</div>{/if}
      <div class="bar"><i></i></div>
    </div>
  </div>
{/if}

<style>
  .busy {
    position: fixed; inset: 0; z-index: 200; display: grid; place-items: center;
    background: color-mix(in srgb, var(--paper) 86%, transparent);
    animation: show 0.18s 0.15s both;
    cursor: progress;
  }
  .card {
    min-width: 320px; max-width: min(520px, 90vw); padding: 20px 24px 22px;
    background: var(--sheet); border: 1px solid var(--rule-2); border-radius: var(--radius);
    box-shadow: 0 12px 40px rgb(0 0 0 / 0.18);
  }
  .t { font: 600 17px/1.3 var(--font-display); color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .d { margin-top: 3px; font-size: 13px; color: var(--ink-3); }
  .bar { position: relative; height: 3px; margin-top: 16px; background: var(--rule); overflow: hidden; border-radius: 2px; }
  .bar i { position: absolute; inset: 0 auto 0 0; width: 34%; background: var(--accent); border-radius: 2px; animation: slide 1.15s cubic-bezier(0.45, 0, 0.35, 1) infinite; will-change: transform; }
  @keyframes slide { from { transform: translateX(-100%); } to { transform: translateX(300%); } }
  @keyframes show { from { opacity: 0; } to { opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .bar i { animation-duration: 2.4s; } }
</style>
