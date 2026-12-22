<script lang="ts">
  import '../app.css';
  import { onMount } from 'svelte';
  import { invoke } from '@tauri-apps/api/core';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { getCurrentWebview } from '@tauri-apps/api/webview';
  import { app } from '$lib/app.svelte';
  import Home from '$lib/Home.svelte';
  import Checklist from '$lib/Checklist.svelte';
  import AskDialog from '$lib/AskDialog.svelte';
  import ImportDialog from '$lib/ImportDialog.svelte';
  import LogDialog from '$lib/LogDialog.svelte';
  import SettingsDialog from '$lib/SettingsDialog.svelte';
  import Gallery from '$lib/Gallery.svelte';
  import PhotoViewer from '$lib/PhotoViewer.svelte';
  import BackupsDialog from '$lib/BackupsDialog.svelte';
  import ExportDialog from '$lib/ExportDialog.svelte';
  import PrintView from '$lib/PrintView.svelte';
  import PdfScreen from '$lib/PdfScreen.svelte';
  import VideoScreen from '$lib/VideoScreen.svelte';
  import PictureMenu from '$lib/PictureMenu.svelte';
  import KeysDialog from '$lib/KeysDialog.svelte';
  import PeopleDialog from '$lib/PeopleDialog.svelte';
  import Busy from '$lib/Busy.svelte';
  import ProblemsDialog from '$lib/ProblemsDialog.svelte';
  import CameraDialog from '$lib/CameraDialog.svelte';
  import SheetDialog from '$lib/SheetDialog.svelte';
  import PartsDialog from '$lib/PartsDialog.svelte';
  import { updates } from '$lib/update.svelte';
  import { theme } from '$lib/theme.svelte';
  theme.apply();

  onMount(() => {
    app.refresh();
    // Stress or save test run (only when the app was started for one).
    invoke<string | null>('stress_info').then((run) => {
      if (run === 'save') import('$lib/savetest').then((m) => m.saveTest());
      else if (run) import('$lib/stress').then((m) => m.stressRun());
    }).catch(() => {});
    // Save before the window closes.
    const un = getCurrentWindow().onCloseRequested(async (e) => { if (!(await app.leave(false))) e.preventDefault(); });
    const save = setInterval(() => app.flush(), 60_000);
    if (app.zoom !== 1) app.setZoom(app.zoom);
    if (app.shop) app.setShop(true);
    // Files dragged onto the window from Explorer.
    const drop = getCurrentWebview().onDragDropEvent((ev) => {
      const p = ev.payload;
      if (p.type === 'enter' || p.type === 'over') { if (!app.ask) app.dropHint = app.dropText(); }
      else if (p.type === 'leave') app.dropHint = null;
      else if (p.type === 'drop') { app.dropHint = null; if (!app.ask && p.paths.length) app.dropFiles(p.paths); }
    });
    const noLooking = updates.start();
    return () => { noLooking(); un.then((f) => f()); drop.then((f) => f()); clearInterval(save); };
  });

  // Ctrl + / Ctrl − / Ctrl 0 zoom the whole window.
  function key(e: KeyboardEvent) {
    if (!e.ctrlKey || e.altKey) return;
    if (e.key === '=' || e.key === '+') { e.preventDefault(); app.setZoom(app.zoom + 0.1); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); app.setZoom(app.zoom - 0.1); }
    else if (e.key === '0') { e.preventDefault(); app.setZoom(1); }
  }
</script>

<svelte:window onkeydown={key} />

<div class="shell">
{#if app.screen === 'home'}
  <Home />
{:else if app.doc}
  <Checklist />
{/if}

{#if app.pdfBig && app.doc}<div class="bigpdf"><PdfScreen /></div>{/if}
{#if app.videoOpen && app.doc}<div class="bigpdf"><VideoScreen /></div>{/if}
{#if app.importOpen}<ImportDialog />{/if}
{#if app.logOpen || app.logFor}<LogDialog />{/if}
{#if app.galleryOpen && app.doc}<Gallery />{/if}
{#if app.viewer}<PhotoViewer />{/if}
{#if app.settingsOpen}<SettingsDialog />{/if}
{#if app.backupsFor}<BackupsDialog s={app.backupsFor} />{/if}
{#if app.exportOpen && app.doc}<ExportDialog />{/if}
{#if app.keysOpen}<KeysDialog />{/if}
{#if app.peopleOpen}<PeopleDialog />{/if}
{#if app.problemsOpen && app.doc}<ProblemsDialog />{/if}
{#if app.partsOpen && app.doc}<PartsDialog />{/if}
{#if app.camera && app.doc}<CameraDialog />{/if}
{#key app.sheetFrom}{#if app.sheetFrom}<SheetDialog />{/if}{/key}
<Busy />
{#if app.ask}<AskDialog ask={app.ask} />{/if}
{#if app.toast}
  {#key app.toast.n}<div class="toast" role="status">{app.toast.text}</div>{/key}
{/if}
{#if app.dropHint}<div class="drop"><span>{app.dropHint}</span></div>{/if}
<PictureMenu />
</div>
{#if app.printing && app.doc}<PrintView />{/if}

<style>
  .toast {
    position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%);
    background: var(--bar); color: var(--bar-ink); padding: 10px 16px; border-radius: var(--radius);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25); z-index: 100; max-width: 70vw;
    animation: up 0.16s ease-out;
  }
  .bigpdf { position: fixed; inset: 0; z-index: 60; display: flex; flex-direction: column; background: var(--sheet); }
  .drop {
    position: fixed; inset: 0; z-index: 110; pointer-events: none; display: grid; place-items: center;
    background: color-mix(in srgb, var(--paper) 55%, transparent); box-shadow: inset 0 0 0 4px var(--accent);
  }
  .drop span { background: var(--bar); color: var(--bar-ink); padding: 14px 22px; border-radius: 10px; font-size: 16px; font-weight: 600; box-shadow: 0 10px 40px var(--shadow); }
  @keyframes up { from { opacity: 0; transform: translate(-50%, 6px); } }
</style>
