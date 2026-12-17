<script lang="ts">
  // Right-click menu for any picture tagged with data-media (pictures, work photos).
  import { save } from '@tauri-apps/plugin-dialog';
  import { app } from './app.svelte';
  import { api, mediaUrl } from './api';
  import Icon from './Icon.svelte';

  let menu = $state<{ x: number; y: number; id: string; name: string } | null>(null);

  function open(e: MouseEvent) {
    const img = (e.target as HTMLElement).closest<HTMLElement>('[data-media]');
    if (!img) {
      menu = null;
      // No browser menu (Back, Reload…) outside typing boxes.
      if (!(e.target as HTMLElement).closest('input,textarea,[contenteditable]')) e.preventDefault();
      return;
    }
    e.preventDefault();
    const x = Math.min(e.clientX, window.innerWidth - 210), y = Math.min(e.clientY, window.innerHeight - 130);
    menu = { x, y, id: img.dataset.media!, name: img.dataset.name || 'picture.jpg' };
  }

  async function saveAs() {
    const m = menu!;
    menu = null;
    const ext = m.name.split('.').pop()?.toLowerCase() || 'jpg';
    const dest = await save({ defaultPath: m.name.replace(/[<>:"/\\|?*]/g, '_'), filters: [{ name: 'Picture', extensions: [ext] }] });
    if (!dest) return;
    try { await api.mediaSave(m.id, dest); app.say('Picture saved.'); } catch (e) { app.fail(e); }
  }

  async function copy() {
    const m = menu!;
    menu = null;
    try {
      // The clipboard takes PNG only: redraw the picture as PNG.
      const blob = await (await fetch(mediaUrl(m.id))).blob();
      const bmp = await createImageBitmap(blob);
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      c.getContext('2d')!.drawImage(bmp, 0, 0);
      const png = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Could not copy'))), 'image/png'));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      app.say('Picture copied. Paste it into an email or document.');
    } catch (e) { app.fail(e); }
  }

  async function openOutside() {
    const m = menu!;
    menu = null;
    // Write a temporary copy and open it in the person's picture viewer.
    try {
      const { tempDir, join } = await import('@tauri-apps/api/path');
      const dest = await join(await tempDir(), `ByTheBook ${m.id.slice(0, 6)} ${m.name.replace(/[<>:"/\\|?*]/g, '_')}`);
      await api.mediaSave(m.id, dest);
      await api.openPath(dest);
    } catch (e) { app.fail(e); }
  }
</script>

<svelte:window oncontextmenu={open} onmousedown={(e) => { if (menu && !(e.target as HTMLElement).closest('.pmenu')) menu = null; }}
  onkeydown={(e) => { if (menu && e.key === 'Escape') { e.stopPropagation(); menu = null; } }} onblur={() => (menu = null)} />

{#if menu}
  <div class="pmenu" role="menu" style:left="{menu.x}px" style:top="{menu.y}px">
    <button role="menuitem" onclick={saveAs}><Icon name="save" size={16} />Save picture as…</button>
    <button role="menuitem" onclick={copy}><Icon name="copy" size={16} />Copy picture</button>
    <button role="menuitem" onclick={openOutside}><Icon name="image" size={16} />Open in another program</button>
  </div>
{/if}

<style>
  .pmenu { position: fixed; z-index: 130; background: var(--sheet); border: 1px solid var(--rule-2); border-radius: var(--radius); box-shadow: 0 10px 30px var(--shadow); padding: 4px; min-width: 200px; display: flex; flex-direction: column; }
  .pmenu button { display: flex; align-items: center; gap: 10px; background: none; border: 0; padding: 7px 10px; border-radius: 4px; color: var(--ink); text-align: left; }
  .pmenu button:hover { background: var(--hover); }
</style>
