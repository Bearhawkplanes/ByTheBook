<script lang="ts">
  // Right-click menu for any picture tagged with data-media (pictures, work photos).
  import { save } from '@tauri-apps/plugin-dialog';
  import { app } from './app.svelte';
  import { api, mediaUrl } from './api';
  import Icon from './Icon.svelte';
  import { withMarks } from './annot';
  import type { Item, Media } from './model';

  let menu = $state<{ x: number; y: number; id: string; name: string; m: Media | null } | null>(null);

  /** The checklist picture with this id (work photos have no drawings). */
  function find(id: string): Media | null {
    let found: Media | null = null;
    const walk = (i: Item) => { for (const m of i.media) if (m.id === id) found = m; i.steps.forEach(walk); };
    app.doc?.sections.forEach((s) => s.items.forEach(walk));
    return found;
  }
  const marked = $derived(!!menu?.m?.ann?.length);
  const clean = (n: string) => n.replace(/[<>:"/\\|?*]/g, '_');

  function open(e: MouseEvent) {
    const img = (e.target as HTMLElement).closest<HTMLElement>('[data-media]');
    if (!img) {
      menu = null;
      // No browser menu (Back, Reload…) outside typing boxes.
      if (!(e.target as HTMLElement).closest('input,textarea,[contenteditable]')) e.preventDefault();
      return;
    }
    e.preventDefault();
    const x = Math.min(e.clientX, window.innerWidth - 250), y = Math.min(e.clientY, window.innerHeight - 170);
    const id = img.dataset.media!;
    menu = { x, y, id, name: img.dataset.name || 'picture.jpg', m: find(id) };
  }

  /** Saves the picture; with drawings (if it has any and `plain` is false) it is saved as a PNG. */
  async function saveAs(plain = false) {
    const m = menu!;
    menu = null;
    const draw = !plain && !!m.m?.ann?.length;
    const base = m.name.replace(/\.[^.]+$/, '');
    const ext = draw ? 'png' : m.name.split('.').pop()?.toLowerCase() || 'jpg';
    const dest = await save({ defaultPath: clean(draw ? `${base} (marked).png` : m.name), filters: [{ name: 'Picture', extensions: [ext] }] });
    if (!dest) return;
    try {
      if (draw) await api.writeFile(dest, new Uint8Array(await (await withMarks(m.m!)).arrayBuffer()));
      else await api.mediaSave(m.id, dest);
      app.say(draw ? 'Picture saved with its drawings.' : 'Picture saved.');
    } catch (e) { app.fail(e); }
  }

  async function copy() {
    const m = menu!;
    menu = null;
    try {
      // The clipboard takes PNG only: redraw the picture as PNG (with its drawings, unless they are hidden).
      const png = await withMarks(m.m && !app.annHidden ? m.m : { id: m.id, name: m.name, mime: '', cap: '' });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      app.say('Picture copied. Paste it into an email or document.');
    } catch (e) { app.fail(e); }
  }

</script>

<svelte:window oncontextmenu={open} onmousedown={(e) => { if (menu && !(e.target as HTMLElement).closest('.pmenu')) menu = null; }}
  onkeydown={(e) => { if (menu && e.key === 'Escape') { e.stopPropagation(); menu = null; } }} onblur={() => (menu = null)} />

{#if menu}
  <div class="pmenu" role="menu" style:left="{menu.x}px" style:top="{menu.y}px">
    <button role="menuitem" onclick={copy}><Icon name="copy" size={16} />Copy picture{marked && !app.annHidden ? ' (with drawings)' : ''}</button>
    <button role="menuitem" onclick={() => saveAs()}><Icon name="save" size={16} />{marked ? 'Download with drawings…' : 'Download picture…'}</button>
    {#if marked}<button role="menuitem" onclick={() => saveAs(true)}><Icon name="save" size={16} />Download without drawings…</button>{/if}
  </div>
{/if}

<style>
  .pmenu { position: fixed; z-index: 130; background: var(--sheet); border: 1px solid var(--rule-2); border-radius: var(--radius); box-shadow: 0 10px 30px var(--shadow); padding: 4px; min-width: 200px; display: flex; flex-direction: column; }
  .pmenu button { display: flex; align-items: center; gap: 10px; background: none; border: 0; padding: 7px 10px; border-radius: 4px; color: var(--ink); text-align: left; }
  .pmenu button:hover { background: var(--hover); }
</style>
