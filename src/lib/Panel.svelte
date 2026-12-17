<script lang="ts">
  // Right side: details, pictures and the PDF manual for the selected line.
  import { app, type Tab } from './app.svelte';
  import { api, mediaUrl } from './api';
  import { fmtTime } from './model';
  import type { PhotoRef } from './app.svelte';
  import Icon from './Icon.svelte';
  import PdfViewer from './PdfViewer.svelte';

  const w = $derived(app.selected);
  const it = $derived(w?.item ?? null);
  const ro = $derived(!app.editing);
  let pic = $state(0);
  let view = $state<'one' | 'grid'>('one');

  $effect(() => { app.sel; pic = 0; });

  const tabs: { id: Tab; t: string }[] = [
    { id: 'details', t: 'Details' },
    { id: 'images', t: 'Pictures' },
    { id: 'pdf', t: 'Manual' },
    { id: 'photos', t: 'Work photos' },
  ];

  // A main item's tab also shows its steps' photos.
  const wps = $derived<PhotoRef[]>(!w ? [] : w.parent ? app.photos(w.parent).filter((r) => r.step === w.item) : app.photos(w.item));
  const signed = $derived(!!(w?.parent ?? w?.item)?.sign);

  function setTab(t: Tab) {
    app.tab = t;
    if (t === 'pdf' && w) app.showPdfOf(w.item, w.parent);
  }

  async function addPictures() {
    if (!it) return;
    if (await app.addPictures(it.id)) pic = it.media.length - 1;
  }

  async function removePicture(i: number) {
    if (!it || !(await app.confirm('Remove this picture?', it.media[i].name, 'Remove', true))) return;
    app.umark();
    it.media.splice(i, 1);
    pic = Math.max(0, Math.min(pic, it.media.length - 1));
    app.touch();
  }

  function key(e: KeyboardEvent) {
    if (app.tab !== 'images' || app.pdfBig || app.viewer || app.ask || !it?.media.length || (e.target as HTMLElement).closest('input,textarea')) return;
    if (e.key === 'ArrowRight') pic = Math.min(it.media.length - 1, pic + 1);
    if (e.key === 'ArrowLeft') pic = Math.max(0, pic - 1);
  }
</script>

<svelte:window onkeydown={key} />

<aside class="panel">
  <nav class="ptabs">
    {#each tabs as t}
      <button class:on={app.tab === t.id} onclick={() => setTab(t.id)}>
        {t.t}{#if t.id === 'images' && it?.media.length}<span class="n">{it.media.length}</span>{/if}{#if t.id === 'photos' && wps.length}<span class="n">{wps.length}</span>{/if}
      </button>
    {/each}
  </nav>

  {#if app.tab === 'pdf'}
    <PdfViewer />
  {:else if !it || !w}
    <div class="none">
      <p>Select a line on the left to see its details, pictures and manual page.</p>
      <p class="keys"><kbd>↑</kbd> <kbd>↓</kbd> move · <kbd>Space</kbd> check off · <kbd>Ctrl</kbd>+<kbd>E</kbd> edit mode</p>
    </div>
  {:else if app.tab === 'details'}
    <div class="scroll details">
      <div class="crumb label">{w.sec.title || 'Untitled'}{w.parent ? ` › ${w.parent.text || 'Untitled'}` : ''}</div>
      {#if ro}
        <h2>{it.text || 'Untitled'}</h2>
      {:else}
        <label class="field"><span>{w.parent ? 'Step' : 'Main item'}</span><input bind:value={it.text} /></label>
      {/if}

      {#if it.done}
        <div class="status ok"><Icon name="check" size={16} stroke={2.2} /><span>Done by <b>{it.by}</b>, {fmtTime(it.at)}</span></div>
      {/if}
      {#if it.sign}
        <div class="status ok"><Icon name="sign" size={16} /><span>Signed off by <b>{it.sign.by}</b>, {fmtTime(it.sign.at)}</span></div>
      {/if}

      {#if ro && it.desc}
        <p class="notes">{it.desc}</p>
      {:else if !ro}
        <label class="field"><span>Notes</span><textarea bind:value={it.desc} rows="5" placeholder="Instructions, warnings, tools…"></textarea></label>
      {/if}

      <div class="grid">
        <label class="field"><span>Quantity</span><input bind:value={it.qty} readonly={ro} /></label>
        <label class="field"><span>Size</span><input bind:value={it.size} readonly={ro} /></label>
        <label class="field wide"><span>{app.doc?.mech ? 'Torque / spec / limits' : 'Values / limits'}</span><input bind:value={it.spec} readonly={ro} /></label>
        <label class="field"><span>Ref. page</span><input bind:value={it.page} readonly={ro} placeholder={w.parent?.page ? `${w.parent.page} (main item)` : ''} /></label>
        <label class="field">
          <span>PDF</span>
          {#if ro || !app.doc?.pdfs.length}
            <input value={app.pdfName(it, w.parent) || 'None'} readonly />
          {:else}
            <select bind:value={it.pdf}>
              <option value="">{w.parent ? 'Same as main item' : 'First PDF'}</option>
              {#each app.doc.pdfs as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
            </select>
          {/if}
        </label>
        <label class="field">
          <span>Source</span>
          <select bind:value={it.src} disabled={ro}><option value="manual">From the manual</option><option value="custom">Custom</option></select>
        </label>
        {#if it.src === 'custom'}
          <label class="field"><span>Where it came from</span><input bind:value={it.srcn} readonly={ro} placeholder="Customer request, shop practice…" /></label>
        {/if}
      </div>

      <div class="pdfbtns">
        {#if it.page || w.parent?.page}
          <button class="btn" onclick={() => setTab('pdf')}><Icon name="book" size={16} />Open page {it.page || w.parent?.page} in the manual</button>
        {/if}
        {#if !ro && app.doc?.pdfs.length}
          <button class="btn" onclick={() => { app.showPdfOf(it, w.parent); app.pdfBig = true; }} title="Open the PDF screen to find the page and link it to this line">
            <Icon name="expand" size={16} />{it.page ? 'Change the page in the PDF screen' : 'Pick the page in the PDF screen'}
          </button>
        {/if}
      </div>
    </div>
  {:else if app.tab === 'photos'}
    <div class="pics">
      <div class="pbar">
        <span class="muted">{signed ? 'Signed off: photos can still be added, not removed.' : 'Proof that the work was done, with who added it and when.'}</span>
        <span class="sp"></span>
        <button class="btn sm primary" onclick={() => app.addWorkPhotos(it.id)}><Icon name="camera" size={15} />Add work photos</button>
      </div>
      {#if !wps.length}
        <div class="none">
          <Icon name="camera" size={28} />
          <p>No work photos on this line yet.</p>
        </div>
      {:else}
        <div class="grid-view wp">
          {#each wps as r, i (r.p.id)}
            <div class="wpt">
              <button class="wimg" onclick={() => (app.viewer = { list: wps, i })}><img src={mediaUrl(r.p.tid)} alt={r.p.name} loading="lazy" data-media={r.p.id} data-name={r.p.name} /></button>
              <div class="wcap">
                {#if r.step && !w.parent}<b>{r.step.text}</b>{/if}
                <span>{r.p.by} · {fmtTime(r.p.at)}</span>
              </div>
              {#if !signed}
                <button class="wdel" title="Remove photo" onclick={() => app.removeWorkPhoto((r.step ?? r.main).id, r.p.id)}><Icon name="x" size={14} /></button>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {:else}
    <div class="pics">
      <div class="pbar">
        <div class="seg">
          <button class:on={view === 'one'} onclick={() => (view = 'one')}>Large</button>
          <button class:on={view === 'grid'} onclick={() => (view = 'grid')}>Grid</button>
        </div>
        {#if it.media.length}<span class="muted">{pic + 1} of {it.media.length}</span>{/if}
        <span class="sp"></span>
        {#if app.editing}<button class="btn sm" onclick={addPictures}><Icon name="plus" size={14} />Add pictures</button>{/if}
      </div>
      {#if !it.media.length}
        <div class="none">
          <p>No pictures on this line.</p>
          {#if app.editing}<button class="btn" onclick={addPictures}><Icon name="image" size={16} />Add pictures</button>
          {:else}<p class="muted">Switch to Edit to add some.</p>{/if}
        </div>
      {:else if view === 'one'}
        {@const m = it.media[pic]}
        <div class="stage">
          <img src={mediaUrl(m.id)} alt={m.cap || m.name} data-media={m.id} data-name={m.name} />
        </div>
        <div class="under">
          {#if app.editing}
            <input class="input" bind:value={m.cap} placeholder="Description of this picture" />
            <button class="btn danger" title="Remove picture" onclick={() => removePicture(pic)}><Icon name="trash" size={16} /></button>
          {:else if m.cap}<p>{m.cap}</p>{/if}
        </div>
        {#if it.media.length > 1}
          <div class="strip">
            {#each it.media as mm, i (mm.id)}
              <button class:on={i === pic} onclick={() => (pic = i)}><img src={mediaUrl(mm.id)} alt="" loading="lazy" data-media={mm.id} data-name={mm.name} /></button>
            {/each}
          </div>
        {/if}
      {:else}
        <div class="grid-view">
          {#each it.media as mm, i (mm.id)}
            <button onclick={() => { pic = i; view = 'one'; }}>
              <img src={mediaUrl(mm.id)} alt={mm.cap || mm.name} loading="lazy" data-media={mm.id} data-name={mm.name} />
              {#if mm.cap}<span>{mm.cap}</span>{/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</aside>

<style>
  .panel { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--paper); }
  .ptabs { display: flex; gap: 2px; padding: 0 14px; border-bottom: 1px solid var(--rule-2); flex: none; background: var(--paper); }
  .ptabs button { height: 40px; padding: 0 14px; border: 0; background: none; color: var(--ink-2); border-bottom: 2px solid transparent; font-size: 13.5px; display: inline-flex; align-items: center; gap: 6px; }
  .ptabs button.on { color: var(--ink); border-bottom-color: var(--accent); font-weight: 600; }
  .n { font-size: 11px; background: var(--rule); color: var(--ink-2); padding: 0 6px; border-radius: 8px; font-weight: 600; }
  .none { margin: auto; text-align: center; color: var(--ink-2); padding: 40px; max-width: 360px; }
  .keys { font-size: 12.5px; color: var(--ink-3); margin-top: 18px; }
  kbd { font: 11.5px var(--font); padding: 1px 5px; border: 1px solid var(--rule-2); border-bottom-width: 2px; border-radius: 4px; background: var(--sheet); }
  .scroll { flex: 1; overflow: auto; }
  .details { padding: 22px 26px 40px; display: flex; flex-direction: column; gap: 14px; }
  .details h2 { font-size: 22px; line-height: 1.25; }
  .crumb { margin-bottom: -6px; }
  .notes { margin: 0; white-space: pre-wrap; font-size: 15px; line-height: 1.55; padding: 12px 14px; background: var(--sheet); border-left: 3px solid var(--rule-2); }
  .status { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: var(--radius); font-size: 13.5px; }
  .status.ok { background: var(--go-tint); color: var(--go); }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 14px; }
  .grid .wide { grid-column: 1 / -1; }
  .pdfbtns .btn { align-self: flex-start; }

  .pics { flex: 1; display: flex; flex-direction: column; min-height: 0; }
  .pbar { display: flex; align-items: center; gap: 12px; padding: 10px 16px; }
  .sp { flex: 1; }
  .seg { display: flex; border: 1px solid var(--rule-2); border-radius: var(--radius); overflow: hidden; }
  .seg button { border: 0; background: var(--sheet); padding: 4px 10px; font-size: 13px; color: var(--ink-2); }
  .seg button.on { background: var(--primary-bg); color: var(--primary-ink); }
  .stage { flex: 1; min-height: 0; display: grid; place-items: center; padding: 0 16px; }
  .stage img { max-width: 100%; max-height: 100%; object-fit: contain; background: var(--sheet); box-shadow: 0 1px 3px rgba(0,0,0,0.12); }
  .under { display: flex; gap: 8px; padding: 10px 16px 0; }
  .under p { margin: 0; color: var(--ink-2); }
  .strip { display: flex; gap: 6px; padding: 10px 16px 14px; overflow-x: auto; flex: none; }
  .strip button { flex: none; width: 72px; height: 54px; padding: 0; border: 2px solid transparent; border-radius: 4px; overflow: hidden; background: var(--sheet); }
  .strip button.on { border-color: var(--accent); }
  .strip img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .grid-view { flex: 1; overflow: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 10px; padding: 0 16px 20px; align-content: start; }
  .grid-view button { position: relative; aspect-ratio: 4 / 3; padding: 0; border: 0; border-radius: 4px; overflow: hidden; background: var(--sheet); }
  .grid-view img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .grid-view.wp { grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); }
  .wpt { position: relative; background: var(--sheet); border-radius: var(--radius); overflow: hidden; box-shadow: 0 1px 2px var(--shadow); }
  .wimg { display: block; width: 100%; padding: 0; border: 0; background: var(--sunk); }
  .wimg img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; display: block; }
  .wcap { display: flex; flex-direction: column; padding: 6px 9px 8px; font-size: 12.5px; color: var(--ink-3); }
  .wcap b { color: var(--ink); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .wdel { position: absolute; top: 6px; right: 6px; width: 26px; height: 26px; border: 0; border-radius: 50%; background: rgba(10, 11, 13, 0.6); color: #fff; display: grid; place-items: center; opacity: 0; }
  .wpt:hover .wdel { opacity: 1; }
  .wdel:hover { background: var(--stop); }
  .grid-view span { position: absolute; left: 0; right: 0; bottom: 0; padding: 4px 8px; background: rgba(20,22,26,0.72); color: #fff; font-size: 12px; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pdfbtns { display: flex; gap: 8px; flex-wrap: wrap; }
</style>
