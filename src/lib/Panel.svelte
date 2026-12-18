<script lang="ts">
  import { tick } from 'svelte';
  // Right side: details, pictures and the PDF manual for the selected line.
  import { app, type Tab } from './app.svelte';
  import { api, mediaUrl, thumbUrl } from './api';
  import { fmtTime, fmtEst, parseEst, estOf } from './model';
  import type { PhotoRef } from './app.svelte';
  import Icon from './Icon.svelte';
  import PdfViewer from './PdfViewer.svelte';
  import AnnPic from './AnnPic.svelte';
  import ClipView from './ClipView.svelte';
  import { PEN_COLORS, FONTS } from './annot';

  const w = $derived(app.selected);
  const it = $derived(w?.item ?? null);
  const ro = $derived(!app.editing);
  let pic = $state(0);
  let view = $state<'fit' | 'stack' | 'grid'>((localStorage.getItem('btb.picView') as 'fit' | 'stack' | 'grid') || 'fit');
  $effect(() => { localStorage.setItem('btb.picView', view); });
  let tool = $state<'' | 'draw' | 'text'>('');
  let pen = $state(localStorage.getItem('btb.pen') || PEN_COLORS[0]);
  let size = $state(Number(localStorage.getItem('btb.penSize')) || 3);
  let font = $state(localStorage.getItem('btb.font') || FONTS[0]);
  let bold = $state(localStorage.getItem('btb.bold') === '1');
  $effect(() => { localStorage.setItem('btb.font', font); localStorage.setItem('btb.bold', bold ? '1' : '0'); });
  $effect(() => { localStorage.setItem('btb.pen', pen); localStorage.setItem('btb.penSize', String(size)); });
  $effect(() => { if (!app.editing || view !== 'fit' || app.tab !== 'images') tool = ''; });
  let stageW = $state(0), stageH = $state(0), listW = $state(0);

  // Double-click a picture (Fit view) to see it twice as big around that spot; drag or scroll to move around.
  let zoomed = $state(false);
  let stageEl: HTMLDivElement | undefined = $state();
  $effect(() => { void pic; void it?.id; zoomed = false; });
  $effect(() => { if (tool) zoomed = false; });
  async function zoomAt(e: MouseEvent) {
    if (tool || !stageEl || it?.media[pic]?.kind === 'video') return;
    const img = (e.target as HTMLElement).closest('.pic');
    if (!img && !zoomed) return;
    const r = (img ?? stageEl).getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    zoomed = !zoomed;
    await tick();
    const p = stageEl.querySelector('.pic') as HTMLElement | null;
    if (zoomed && p) {
      stageEl.scrollLeft = p.offsetLeft + fx * p.offsetWidth - stageEl.clientWidth / 2;
      stageEl.scrollTop = p.offsetTop + fy * p.offsetHeight - stageEl.clientHeight / 2;
    }
  }
  let pan: { x: number; y: number; l: number; t: number } | null = null;
  function panDown(e: PointerEvent) {
    if (!zoomed || tool || e.button !== 0 || !stageEl) return;
    pan = { x: e.clientX, y: e.clientY, l: stageEl.scrollLeft, t: stageEl.scrollTop };
    stageEl.setPointerCapture(e.pointerId);
  }
  function panMove(e: PointerEvent) {
    if (!pan || !stageEl) return;
    stageEl.scrollLeft = pan.l - (e.clientX - pan.x);
    stageEl.scrollTop = pan.t - (e.clientY - pan.y);
  }

  function undoMark() {
    const m = it?.media[pic];
    if (!m?.ann?.length) return;
    app.umark();
    m.ann = m.ann.slice(0, -1);
    if (!m.ann.length) delete m.ann;
    app.touch();
  }
  async function clearMarks() {
    const m = it?.media[pic];
    if (!m?.ann?.length || !(await app.confirm('Remove all drawings and text from this picture?', 'The picture itself stays. Ctrl+Z brings them back.', 'Remove', true))) return;
    app.umark();
    delete m.ann;
    app.touch();
  }

  $effect(() => { app.sel; pic = 0; });

  const tabs: { id: Tab; t: string }[] = [
    { id: 'details', t: 'Details' },
    { id: 'images', t: 'Pictures' },
    { id: 'pdf', t: 'PDF' },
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
    if (app.tab !== 'images' || app.pdfBig || app.viewer || app.ask || app.keysOpen || app.settingsOpen || !it?.media.length || (e.target as HTMLElement).closest('input,textarea')) return;
    if (e.key === 'Escape' && tool) { tool = ''; return; }
    if (e.key === 'Escape' && zoomed) { zoomed = false; return; }
    if (e.key === 'ArrowRight') pic = Math.min(it.media.length - 1, pic + 1);
    if (e.key === 'ArrowLeft') pic = Math.max(0, pic - 1);
  }
</script>

<svelte:window onkeydown={key} />

<aside class="panel" class:kside={app.side === 'right'}>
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
        <label class="field">
          <span>Estimated time</span>
          {#key it.est}
            <input value={fmtEst(it.est)} readonly={ro} placeholder={ro ? '' : 'Like 45m or 1h 30m'}
              onchange={(e) => {
                const v = parseEst(e.currentTarget.value);
                if (v === null) { app.say('Write the time like 45m, 1h 30m, 1:30 or 2h.'); e.currentTarget.value = fmtEst(it.est); return; }
                it.est = v; app.touch();
              }} />
          {/key}
          {#if !w.parent && it.steps.some((x) => x.est)}<small class="muted">With its steps: {fmtEst(estOf(it).all)}{estOf(it).left !== estOf(it).all ? `, ${fmtEst(estOf(it).left) || 'nothing'} left` : ''}</small>{/if}
        </label>
        <label class="field wide"><span>{app.doc?.mech ? 'Torque / spec / limits' : 'Values / limits'}</span><input bind:value={it.spec} readonly={ro} /></label>
        <label class="field"><span>PDF pages</span><input bind:value={it.page} readonly={ro} placeholder={w.parent?.page ? `${w.parent.page} (main item)` : 'Like 12, or 3, 7-9'} /></label>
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

      <div class="probs">
        <div class="ph"><Icon name="flag" size={16} /><b>Problems</b>
          <button class="btn sm" onclick={() => app.reportProblem(it.id)}><Icon name="plus" size={14} />Report a problem</button>
        </div>
        {#each it.issues as p (p.id)}
          <div class="prob" class:fixed={!!p.fix}>
            <div class="pt">{p.text}</div>
            <div class="pm">Reported by <b>{p.by}</b>, {fmtTime(p.at)}</div>
            {#if p.fix}
              <div class="pm fx"><Icon name="check" size={14} stroke={2.2} />Fixed by <b>{p.fix.by}</b>, {fmtTime(p.fix.at)}{#if p.fix.note}: {p.fix.note}{/if}</div>
            {:else}
              <div class="pa"><button class="btn sm go" onclick={() => app.fixProblem(it.id, p.id)}><Icon name="check" size={14} />Mark fixed</button>
                {#if app.editing}<button class="btn sm ghost danger" onclick={() => app.removeProblem(it.id, p.id)}>Remove</button>{/if}</div>
            {/if}
          </div>
        {:else}
          <p class="muted none">None. Found something wrong while doing this? Report it, and it is flagged until fixed.</p>
        {/each}
      </div>

      <div class="pdfbtns">
        {#if app.doc?.pdfs.length}
          <button class="btn" onclick={() => setTab('pdf')}><Icon name="book" size={16} />{it.page || w.parent?.page ? `Show page ${it.page || w.parent?.page} in the PDF tab` : 'Add PDF pages to this line'}</button>
        {/if}
      </div>
    </div>
  {:else if app.tab === 'photos'}
    <div class="pics">
      <div class="pbar">
        <span class="muted">{signed ? 'Signed off: photos can still be added, not removed.' : 'Proof that the work was done, with who added it and when.'}</span>
        <span class="sp"></span>
        <button class="btn sm" onclick={() => (app.camera = { id: it.id, kind: 'wp' })} title="Take photos with a webcam or a tablet's camera"><Icon name="camera" size={15} />Camera</button>
        <button class="btn sm primary" onclick={() => app.addWorkPhotos(it.id)}><Icon name="file" size={15} />Add from files</button>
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
          <button class:on={view === 'fit'} onclick={() => (view = 'fit')}>Fit</button>
          <button class:on={view === 'stack'} onclick={() => (view = 'stack')}>Stack</button>
          <button class:on={view === 'grid'} onclick={() => (view = 'grid')}>Grid</button>
        </div>
        {#if it.media.length}<span class="muted">{view === 'fit' ? `${pic + 1} of ${it.media.length}` : `${it.media.length} ${it.media.length === 1 ? 'picture or clip' : 'pictures and clips'}`}</span>{/if}
        <span class="sp"></span>
        {#if app.editing}<button class="btn sm" onclick={() => (app.camera = { id: it.id, kind: 'pic' })} title="Take pictures with a webcam"><Icon name="camera" size={14} />Camera</button><button class="btn sm" onclick={addPictures}><Icon name="plus" size={14} />Add pictures</button>{/if}
      </div>
      {#snippet eye()}
        <button class="btn sm eye" class:on={app.annHidden} aria-pressed={app.annHidden} onclick={() => (app.annHidden = !app.annHidden)}
          title={app.annHidden ? 'Show drawings and text' : 'Hide drawings and text (they stay saved)'}><Icon name={app.annHidden ? 'eyeoff' : 'eye'} size={16} /></button>
      {/snippet}
      {#if !app.editing && it.media.some((m) => m.ann?.length)}
        <div class="draw">{@render eye()}<span class="muted hint">{app.annHidden ? 'Drawings and text hidden' : ''}</span></div>
      {:else if app.editing && view === 'fit' && it.media.length && it.media[Math.min(pic, it.media.length - 1)]?.kind !== 'video'}
        <div class="draw">
          <button class="btn sm" class:on={tool === 'draw'} aria-pressed={tool === 'draw'} onclick={() => (tool = tool === 'draw' ? '' : 'draw')} title="Draw on the picture"><Icon name="pencil" size={14} />Draw</button>
          <button class="btn sm" class:on={tool === 'text'} aria-pressed={tool === 'text'} onclick={() => (tool = tool === 'text' ? '' : 'text')} title="Click the picture to add text; click a text to change it"><b class="tt">T</b>Text</button>
          {@render eye()}
          {#if tool}
            <span class="sw">
              {#each PEN_COLORS as c (c)}<button class="dot" class:on={pen === c} style:background={c} aria-label="Colour {c}" onclick={() => (pen = c)}></button>{/each}
              <label class="dot any" class:on={!PEN_COLORS.includes(pen)} style:background={PEN_COLORS.includes(pen) ? null : pen} title="Any colour">
                <input type="color" value={pen} oninput={(e) => (pen = e.currentTarget.value)} aria-label="Any colour" />
              </label>
            </span>
            {#if tool === 'text'}
              <select class="input fsel" bind:value={font} aria-label="Font" style:font-family="'{font}'">
                {#each FONTS as f (f)}<option value={f} style:font-family="'{f}'">{f}</option>{/each}
              </select>
              <button class="btn sm" class:on={bold} aria-pressed={bold} onclick={() => (bold = !bold)} title="Bold"><b>B</b></button>
            {/if}
            <label class="sz" title="Size"><span>Size</span><input type="range" min="1" max="10" bind:value={size} /></label>
          {/if}
          <span class="sp"></span>
          <button class="btn sm ghost" disabled={!it.media[pic]?.ann?.length} onclick={undoMark} title="Take off the last drawing or text"><Icon name="undo" size={15} /></button>
          <button class="btn sm ghost danger" disabled={!it.media[pic]?.ann?.length} onclick={clearMarks} title="Remove all drawings and text"><Icon name="trash" size={15} /></button>
        </div>
      {/if}
      {#if !it.media.length}
        <div class="none">
          <p>No pictures on this line.</p>
          {#if app.editing}<button class="btn" onclick={addPictures}><Icon name="image" size={16} />Add pictures</button><button class="btn" onclick={() => (app.camera = { id: it.id, kind: 'pic' })}><Icon name="camera" size={16} />Camera</button>
          {:else}<p class="muted">Switch to Edit to add some.</p>{/if}
        </div>
      {:else if view === 'fit'}
        {@const m = it.media[Math.min(pic, it.media.length - 1)]}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="stage" class:zoomed bind:this={stageEl} bind:clientWidth={stageW} bind:clientHeight={stageH}
          ondblclick={zoomAt} onpointerdown={panDown} onpointermove={panMove} onpointerup={() => (pan = null)}
          title={tool ? undefined : zoomed ? 'Double-click or Esc to fit; drag to move around' : 'Double-click to zoom in'}>
          {#if stageW}{#key m.id}{#if m.kind === 'video'}<ClipView {m} maxW={stageW - 32} maxH={stageH} />{:else}<AnnPic {m} maxW={(stageW - 32) * (zoomed ? 2 : 1)} maxH={stageH * (zoomed ? 2 : 1)} {tool} color={pen} {size} {font} {bold} />{/if}{/key}{/if}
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
              <button class:on={i === pic} onclick={() => (pic = i)}>{#if mm.kind === 'video'}<span class="vt"><Icon name="video" size={20} /></span>{:else}<img src={thumbUrl(mm.id)} alt="" loading="lazy" data-media={mm.id} data-name={mm.name} />{/if}</button>
            {/each}
          </div>
        {/if}
      {:else if view === 'stack'}
        <div class="stackv" bind:clientWidth={listW}>
          {#each it.media as mm, i (mm.id)}
            <figure>
              {#if listW}{#if mm.kind === 'video'}<ClipView m={mm} maxW={listW - 32} maxH={520} />{:else}<AnnPic m={mm} maxW={listW - 32} />{/if}{/if}
              <figcaption>
                <span class="muted">{i + 1}.</span>
                {#if app.editing}<input class="input" bind:value={mm.cap} placeholder="Description of this picture" />
                {:else}<span>{mm.cap}</span>{/if}
                <button class="btn sm ghost" onclick={() => { pic = i; view = 'fit'; }} title="Show this picture alone"><Icon name="expand" size={14} /></button>
              </figcaption>
            </figure>
          {/each}
        </div>
      {:else}
        <div class="grid-view">
          {#each it.media as mm, i (mm.id)}
            <button onclick={() => { pic = i; view = 'fit'; }}>
              <span class="gpic">{#if mm.kind === 'video'}<ClipView m={mm} maxW={200} maxH={150} thumb />{:else}<AnnPic m={mm} maxW={200} maxH={150} thumb />{/if}</span>
              {#if mm.cap}<span class="gcap">{mm.cap}</span>{/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</aside>

<style>
  .panel { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--paper); border-top: 2px solid transparent; }
  .panel.kside { border-top-color: var(--accent); }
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
  .probs { display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--rule); padding-top: 12px; }
  .ph { display: flex; align-items: center; gap: 8px; color: var(--ink); }
  .ph .btn { margin-left: auto; }
  .prob { border: 1px solid color-mix(in srgb, var(--stop) 45%, var(--rule)); border-left: 4px solid var(--stop); border-radius: var(--radius); padding: 8px 12px; background: color-mix(in srgb, var(--stop) 7%, var(--sheet)); }
  .prob.fixed { border-color: var(--rule); border-left-color: var(--go); background: var(--sheet); }
  .prob.fixed .pt { color: var(--ink-2); }
  .pt { font-weight: 600; white-space: pre-wrap; }
  .pm { font-size: 12.5px; color: var(--ink-3); margin-top: 2px; }
  .pm.fx { color: var(--go); display: flex; align-items: center; gap: 5px; }
  .pa { display: flex; gap: 6px; margin-top: 8px; }
  .btn.go { background: var(--go); border-color: var(--go); color: #fff; }
  .probs .none { margin: 0; font-size: 13px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 14px; }
  .grid .wide { grid-column: 1 / -1; }
  .pdfbtns .btn { align-self: flex-start; }

  .pics { flex: 1; display: flex; flex-direction: column; min-height: 0; }
  .pbar { display: flex; align-items: center; gap: 12px; padding: 10px 16px; }
  .sp { flex: 1; }
  .seg { display: flex; border: 1px solid var(--rule-2); border-radius: var(--radius); overflow: hidden; }
  .seg button { border: 0; background: var(--sheet); padding: 4px 10px; font-size: 13px; color: var(--ink-2); }
  .seg button.on { background: var(--primary-bg); color: var(--primary-ink); }
  .btn.on { border-color: var(--accent); background: var(--accent-tint); color: var(--ink); }
  .stage { flex: 1; min-height: 0; display: grid; place-items: center; padding: 0 16px; }
  .stage { overflow: hidden; }
  .stage.zoomed { overflow: auto; place-items: start; cursor: grab; }
  .stage.zoomed:active { cursor: grabbing; }
  .draw { display: flex; align-items: center; gap: 8px; padding: 0 16px 10px; flex-wrap: wrap; }
  .eye { padding: 0 9px; }
  .hint { font-size: 12.5px; }
  .tt { font: 700 14px var(--font); width: 14px; text-align: center; }
  .sw { display: inline-flex; gap: 4px; }
  .dot { width: 20px; height: 20px; padding: 0; border-radius: 50%; border: 2px solid var(--rule-2); }
  .dot.on { box-shadow: 0 0 0 2px var(--sheet), 0 0 0 4px var(--accent); }
  .dot.any { position: relative; overflow: hidden; background: conic-gradient(red, yellow, lime, cyan, blue, magenta, red); cursor: pointer; }
  .dot.any input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .fsel { width: auto; height: 30px; padding: 0 6px; appearance: auto; }
  .sz { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-3); }
  .sz input { width: 90px; }
  .stackv { flex: 1; overflow: auto; padding: 0 16px 30px; display: flex; flex-direction: column; gap: 18px; }
  .stackv figure { margin: 0; display: flex; flex-direction: column; gap: 6px; }
  .stackv figcaption { display: flex; align-items: center; gap: 8px; font-size: 13.5px; color: var(--ink-2); }
  .stackv figcaption .input { flex: 1; }
  .stackv figcaption span:not(.muted) { flex: 1; }
  .vt { display: grid; place-items: center; width: 100%; height: 100%; background: #111; color: #ddd; }
  .gpic { display: grid; place-items: center; width: 100%; height: 100%; }
  .gcap { position: absolute; left: 0; right: 0; bottom: 0; padding: 4px 8px; background: rgba(20,22,26,0.72); color: #fff; font-size: 12px; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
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
  .pdfbtns { display: flex; gap: 8px; flex-wrap: wrap; }
</style>
