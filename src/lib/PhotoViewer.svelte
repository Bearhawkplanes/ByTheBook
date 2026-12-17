<script lang="ts">
  // Full-screen work photo with who added it and when; ←/→ through the list, Esc closes.
  import { app } from './app.svelte';
  import { mediaUrl } from './api';
  import Icon from './Icon.svelte';

  const v = $derived(app.viewer!);
  const r = $derived(v.list[v.i]);
  const when = (ms: number) => new Date(ms).toLocaleString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  function step(d: number) {
    if (!app.viewer) return;
    const i = app.viewer.i + d;
    if (i >= 0 && i < app.viewer.list.length) app.viewer.i = i;
  }
  function key(e: KeyboardEvent) {
    if (app.ask) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); step(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); step(-1); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); app.viewer = null; }
  }
</script>

<svelte:window onkeydowncapture={key} />

{#if r}
  <div class="lb" role="dialog" aria-modal="true" aria-label="Work photo">
    <img src={mediaUrl(r.p.id)} alt={r.p.name} data-media={r.p.id} data-name={r.p.name} />
    <button class="x" aria-label="Close" onclick={() => (app.viewer = null)}><Icon name="x" size={22} /></button>
    {#if v.i > 0}<button class="nav l" aria-label="Previous photo" onclick={() => step(-1)}><Icon name="back" size={28} /></button>{/if}
    {#if v.i < v.list.length - 1}<button class="nav r" aria-label="Next photo" onclick={() => step(1)}><Icon name="chev" size={28} /></button>{/if}
    <div class="info">
      <div class="where">
        <span class="label">{r.sec.title || 'Untitled'}</span>
        <b>{r.main.text}</b>{#if r.step}<span> › {r.step.text}</span>{/if}
      </div>
      <div class="who">Added by <b>{r.p.by}</b>, {when(r.p.at)}</div>
      <span class="count">{v.i + 1} of {v.list.length}</span>
      <button class="btn" onclick={() => app.jumpTo((r.step ?? r.main).id)}>Jump to this step</button>
    </div>
  </div>
{/if}

<style>
  .lb { position: fixed; inset: 0; z-index: 95; background: rgba(8, 9, 11, 0.94); display: flex; flex-direction: column; color: #eeece7; }
  img { flex: 1; min-height: 0; object-fit: contain; padding: 24px 80px 12px; width: 100%; }
  .x { position: absolute; top: 14px; right: 16px; width: 40px; height: 40px; border: 0; border-radius: 50%; background: rgba(255,255,255,0.08); color: inherit; display: grid; place-items: center; }
  .nav { position: absolute; top: 50%; transform: translateY(-50%); width: 52px; height: 72px; border: 0; border-radius: 8px; background: rgba(255,255,255,0.06); color: inherit; display: grid; place-items: center; }
  .x:hover, .nav:hover { background: rgba(255,255,255,0.16); }
  .nav.l { left: 14px; }
  .nav.r { right: 14px; }
  .info { display: flex; align-items: center; gap: 24px; padding: 14px 24px 18px; border-top: 1px solid rgba(255,255,255,0.1); font-size: 14px; }
  .where { display: flex; flex-direction: column; min-width: 0; }
  .where .label { color: #9aa0a8; }
  .who { color: #c9c7c2; }
  .count { margin-left: auto; color: #9aa0a8; }
  .btn { background: #eeece7; color: #17191c; border-color: #eeece7; }
</style>
