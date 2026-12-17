<script lang="ts">
  import { tick } from 'svelte';
  import { app, type PrintOpts } from './app.svelte';
  import { progress } from './model';
  import Icon from './Icon.svelte';

  const started = progress(app.doc!).done > 0 || JSON.stringify(app.doc).includes('"done":true');
  const saved = JSON.parse(localStorage.getItem('btb.print') ?? '{}');
  let o = $state<PrintOpts>({ progress: started, details: true, notes: true, pictures: false, photos: false, ...saved });

  async function print() {
    localStorage.setItem('btb.print', JSON.stringify({ details: o.details, notes: o.notes, pictures: o.pictures, photos: o.photos }));
    app.exportOpen = false;
    app.printing = { ...o };
    await tick();
    // Pictures must be loaded before the print window takes its snapshot.
    const imgs = [...document.querySelectorAll<HTMLImageElement>('.print-root img')];
    await Promise.all(imgs.map((i) => i.decode().catch(() => {})));
    window.print();
    app.printing = null;
  }
  function key(e: KeyboardEvent) { if (e.key === 'Escape' && !app.ask) { e.preventDefault(); app.exportOpen = false; } }
</script>

<svelte:window onkeydown={key} />

<div class="scrim" role="presentation" onmousedown={(e) => e.target === e.currentTarget && (app.exportOpen = false)}>
  <div class="dlg" role="dialog" aria-modal="true" aria-label="Print or export">
    <header>
      <h2>Print or export</h2>
      <button class="btn ghost" aria-label="Close" onclick={() => (app.exportOpen = false)}><Icon name="x" /></button>
    </header>

    <section>
      <h3><Icon name="print" size={17} />Print, or save as a PDF</h3>
      <div class="opts">
        <label><input type="checkbox" bind:checked={o.progress} /><span><b>Show check-offs</b><br /><span class="muted">Ticks with who and when. Turn off for a blank sheet to fill in by hand.</span></span></label>
        <label><input type="checkbox" bind:checked={o.details} /><span><b>Quantities, sizes, values and pages</b></span></label>
        <label><input type="checkbox" bind:checked={o.notes} /><span><b>Notes</b></span></label>
        <label><input type="checkbox" bind:checked={o.pictures} /><span><b>Pictures</b></span></label>
        <label class:off={!o.progress}><input type="checkbox" bind:checked={o.photos} disabled={!o.progress} /><span><b>Work photos</b></span></label>
        <label><input type="checkbox" checked={app.doc!.mech} onchange={(e) => { app.doc!.mech = e.currentTarget.checked; app.touch(); }} />
          <span><b>Mechanical wording</b><br /><span class="muted">Project, serial no., technician and inspector boxes on the first page, and “inspector” on sign-offs. Saved with this checklist.</span></span></label>
      </div>
      <p class="muted tip">To make a PDF file, pick “Microsoft Print to PDF” or “Save as PDF” as the printer.</p>
      <button class="btn primary" onclick={print}><Icon name="print" size={16} />Print…</button>
    </section>

    <section>
      <h3><Icon name="share" size={17} />Save a copy of the checklist file</h3>
      <p class="muted">For sending to someone else or keeping somewhere safe. It opens in ByTheBook with “Import a file”.</p>
      <div class="two">
        <button class="choice" onclick={() => { app.exportOpen = false; app.exportOpenCopy(false); }}>
          <b>Full copy</b><span>Everything, including check-offs, work photos and the activity log.</span>
        </button>
        <button class="choice" onclick={() => { app.exportOpen = false; app.exportOpenCopy(true); }}>
          <b>Blank copy</b><span>Same steps, pictures and PDFs, with nothing checked off, no work photos and an empty log.</span>
        </button>
      </div>
    </section>
  </div>
</div>

<style>
  .dlg { width: min(560px, 94vw); padding: 16px 22px 20px; }
  header { display: flex; align-items: center; }
  h2 { font-size: 19px; margin-right: auto; }
  section { padding-top: 16px; }
  section + section { margin-top: 18px; border-top: 1px solid var(--rule); }
  h3 { font-size: 15px; display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
  .opts { display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; }
  .opts label { display: flex; gap: 10px; align-items: flex-start; }
  .opts input { margin-top: 4px; }
  .opts .muted { font-size: 13px; }
  .off { opacity: 0.5; }
  .tip { font-size: 13px; margin: 0 0 12px; }
  p { margin: 0 0 10px; font-size: 13.5px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .choice { text-align: left; background: var(--paper); border: 1px solid var(--rule-2); border-radius: var(--radius); padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; color: var(--ink); }
  .choice:hover { border-color: var(--accent); }
  .choice span { font-size: 12.5px; color: var(--ink-2); }
</style>
