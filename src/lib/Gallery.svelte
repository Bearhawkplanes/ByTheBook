<script lang="ts">
  // Every work photo of the checklist, grouped by section.
  import { app, type PhotoRef } from './app.svelte';
  import { mediaUrl } from './api';
  import { fmtTime } from './model';
  import Icon from './Icon.svelte';

  const all = $derived(app.photos());
  const groups = $derived.by(() => {
    const g: { title: string; list: { r: PhotoRef; i: number }[] }[] = [];
    all.forEach((r, i) => {
      const t = r.sec.title || 'Untitled';
      if (g.at(-1)?.title !== t) g.push({ title: t, list: [] });
      g.at(-1)!.list.push({ r, i });
    });
    return g;
  });

  function key(e: KeyboardEvent) {
    if (e.key === 'Escape' && !app.viewer && !app.ask) { e.preventDefault(); app.galleryOpen = false; }
  }
</script>

<svelte:window onkeydown={key} />

<div class="page" role="dialog" aria-modal="true" aria-label="Work photos">
  <header>
    <button class="back" onclick={() => (app.galleryOpen = false)}><Icon name="back" />Back to the checklist</button>
    <h1>Work photos</h1>
    <span class="muted">{all.length} {all.length === 1 ? 'photo' : 'photos'}</span>
  </header>
  <div class="body">
    {#each groups as g}
      <section>
        <h2>{g.title}</h2>
        <div class="grid">
          {#each g.list as { r, i } (r.p.id)}
            <button class="tile" onclick={() => (app.viewer = { list: all, i })}>
              <img src={mediaUrl(r.p.tid)} alt={r.p.name} loading="lazy" data-media={r.p.id} data-name={r.p.name} />
              <span class="cap"><b>{r.main.text}</b>{#if r.step}<span>{r.step.text}</span>{/if}<span class="muted">{r.p.by} · {fmtTime(r.p.at)}</span></span>
            </button>
          {/each}
        </div>
      </section>
    {:else}
      <div class="empty">
        <Icon name="camera" size={30} />
        <h2>No work photos yet</h2>
        <p>Select a line and open its Work photos tab to add proof that the work was done.</p>
      </div>
    {/each}
  </div>
</div>

<style>
  .page { position: fixed; inset: 0; z-index: 60; background: var(--paper); display: flex; flex-direction: column; }
  header { display: flex; align-items: center; gap: 16px; padding: 10px 24px 10px 10px; background: var(--bar); color: var(--bar-ink); }
  header h1 { font-size: 19px; }
  header .muted { color: var(--bar-ink-2); }
  .back { display: inline-flex; align-items: center; gap: 4px; height: 34px; padding: 0 10px 0 6px; border: 0; background: none; color: var(--bar-ink-2); border-radius: var(--radius); }
  .back:hover { background: var(--bar-2); color: var(--bar-ink); }
  .body { flex: 1; overflow: auto; padding: 10px 28px 40px; }
  section h2 { font-size: 17px; margin: 22px 0 12px; padding-bottom: 6px; border-bottom: 1.5px solid var(--ink); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 14px; }
  .tile { display: flex; flex-direction: column; padding: 0; border: 0; background: var(--sheet); border-radius: var(--radius); overflow: hidden; text-align: left; box-shadow: 0 1px 2px var(--shadow); }
  .tile:hover { outline: 2px solid var(--accent); }
  .tile img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; display: block; background: var(--sunk); }
  .cap { display: flex; flex-direction: column; padding: 8px 10px 10px; font-size: 13px; gap: 1px; }
  .cap b { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cap span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--ink-2); }
  .cap .muted { color: var(--ink-3); font-size: 12px; margin-top: 2px; }
  .empty { margin: 90px auto; max-width: 380px; text-align: center; color: var(--ink-2); }
  .empty h2 { margin: 10px 0 6px; font-size: 19px; color: var(--ink); }
</style>
