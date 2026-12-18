// Stress run inside the real app: opens the huge test checklist, uses it like a person would, and writes how
// long each thing took to a report file. Only runs when the app is started with BTB_STRESS=<report file>
// (and BTB_SAVES pointing at the stress folder). See src-tauri/src/stress.rs for making the test files.
import { tick } from 'svelte';
import { invoke } from '@tauri-apps/api/core';
import { app } from './app.svelte';
import { api } from './api';
import { fixDoc, usedMedia } from './model';
import { printParts } from './printdoc';
import { mediaUrl, thumbUrl } from './api';
import { docJson } from './serial';

const note = (s: string) => invoke('stress_note', { line: s }).catch(() => {});
/** After the next paint. */
const painted = () => new Promise<number>((r) => requestAnimationFrame(() => setTimeout(() => r(performance.now()), 0)));
const ms = (t: number) => `${(performance.now() - t).toFixed(0).padStart(7)} ms`;
const heap = () => {
  const m = (performance as any).memory;
  return m ? `${Math.round(m.usedJSHeapSize / 1e6)} MB` : '?';
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, max = 120_000) {
  const t = performance.now();
  while (!ok()) { if (performance.now() - t > max) return false; await wait(16); }
  return true;
}

/** Frame times while `f` runs (requestAnimationFrame gaps). */
async function frames(f: () => Promise<void>) {
  const gaps: number[] = [];
  let last = performance.now(), on = true;
  const loop = () => { const n = performance.now(); gaps.push(n - last); last = n; if (on) requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  await f();
  on = false;
  gaps.sort((a, b) => a - b);
  const slow = gaps.filter((g) => g > 50).length;
  return `${gaps.length} frames, median ${gaps[gaps.length >> 1]?.toFixed(0)} ms, worst ${gaps.at(-1)?.toFixed(0)} ms, ${slow} over 50 ms`;
}

async function step(name: string, f: () => Promise<string | void>) {
  const t = performance.now();
  try {
    const extra = await f();
    await note(`${ms(t)}  ${name}${extra ? `  (${extra})` : ''}`);
  } catch (e) {
    await note(`  FAILED  ${name}: ${e}`);
  }
}

export async function stressRun() {
  await note(`--- stress run ${new Date().toISOString()} ---`);
  app.who = 'Stress Tester';
  await step('main menu list', async () => { await app.refresh(); await painted(); return `${app.list.length} checklists`; });
  const huge = app.list.find((s) => s.name === 'Stress: huge');
  if (!huge) { await note('no "Stress: huge" checklist'); return invoke('stress_quit'); }

  let raw = '';
  await step('search inside every checklist', async () => { const h = await api.searchAll('torque'); return `${h.length} lines found`; });
  await step('search inside every checklist, no match', async () => { const h = await api.searchAll('zzqx'); return `${h.length} lines found`; });
  await step('  read the file (Rust)', async () => { raw = (await api.open(huge.id)).json; return `${(raw.length / 1e6).toFixed(1)} MB`; });
  await step('  JSON.parse', async () => { JSON.parse(raw); });
  await step('  JSON.parse + fixDoc', async () => { fixDoc(JSON.parse(raw)); });
  await api.close().catch(() => {});
  await step('open the huge checklist, until drawn', async () => {
    const going = app.open(huge.id);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const card = document.querySelector('.busy .t')?.textContent ?? '';
    await going; await tick(); await painted();
    return card ? `loading screen said "${card}"` : 'NO loading screen';
  });
  await step('  …and settled', async () => { await wait(300); await painted(); });
  await note(`         page elements: ${document.querySelectorAll('*').length}, memory ${heap()}`);

  const list = document.querySelector<HTMLElement>('.list');
  if (list) {
    await step('scroll top to bottom (60 steps)', async () => frames(async () => {
      for (let k = 1; k <= 60; k++) { list.scrollTop = (list.scrollHeight * k) / 60; await painted(); }
    }));
    list.scrollTop = 0;
  }

  // Check off 20 steps in sections that are not done yet.
  const d = app.doc!;
  const steps = d.sections.slice(30, 50).map((s) => s.items[3].steps[2]);
  await step('check off 20 steps, one at a time', async () => {
    const each: number[] = [];
    for (const s of steps) { const t = performance.now(); await app.toggle(s.id); await tick(); await painted(); each.push(performance.now() - t); }
    each.sort((a, b) => a - b);
    return `median ${each[10].toFixed(0)} ms, worst ${each.at(-1)!.toFixed(0)} ms`;
  });
  await step('  save: JSON.stringify of the checklist (old way)', async () => { JSON.stringify(app.doc); });
  await step('  save: fast checklist text (new way)', async () => { docJson(app.doc!); });
  await step('  save: whole save', async () => { app.touch(); await app.flush(); });
  await step('select a line', async () => { app.select(d.sections[40].items[5].id); await tick(); await painted(); });
  await step('search for one step', async () => { app.search = 'Step 55.30.3'; await tick(); await painted(); });
  await step('clear the search', async () => { app.search = ''; await tick(); await painted(); });
  await step('turn on Edit mode', async () => { app.editing = true; await tick(); await painted(); });
  await step('  undo point (snapshot)', async () => { app.umark(); });
  await step('  add a step', async () => { app.addStep(d.sections[2].items[2]); await tick(); await painted(); });
  await step('  undo it', async () => { app.undo(); await tick(); await painted(); });
  await step('turn off Edit mode', async () => { app.editing = false; await tick(); await painted(); });

  await step('pictures tab, item with 60 pictures (drawn)', async () => {
    app.select(d.sections[1].items[0].id); app.tab = 'images'; await tick(); await painted();
  });
  await step('  …the big picture loaded', async () => {
    const ok = await until(() => { const im = document.querySelector<HTMLImageElement>('.panel .stage img, .panel img'); return !!im && im.complete; }, 30_000);
    return ok ? '' : 'TIMED OUT';
  });
  const ids = d.sections[1].items[0].media.map((m) => m.id);
  await step('  60 small previews, first time (made)', async () => { await Promise.all(ids.map((id) => fetch(thumbUrl(id)).then((r) => r.arrayBuffer()))); });
  await step('  60 small previews, again (kept in the file)', async () => { await Promise.all(ids.map((id) => fetch(thumbUrl(id)).then((r) => r.arrayBuffer()))); });
  app.tab = 'details';

  // The big manual.
  const pdfId = d.pdfs[0]?.id;
  if (pdfId) {
    await step('open the PDF screen, first page drawn', async () => {
      app.pdfBig = true; await tick();
      const ok = await until(() => !!document.querySelector('.bigpdf canvas'), 60_000);
      return ok ? '' : 'TIMED OUT';
    });
    await note(`         memory ${heap()}`);
    const { pageTexts } = await import('./pdf');
    await step('read the words of all 1,500 pages', async () => { const t = await pageTexts(pdfId); return `${t.length} pages`; });
    await note(`         memory ${heap()}`);
    await step('PDF search for "gasket"', async () => {
      const input = document.querySelector<HTMLInputElement>('.bigpdf input[type=search], .bigpdf input');
      if (input) { input.value = 'gasket'; input.dispatchEvent(new Event('input', { bubbles: true })); }
      await tick(); await painted();
    });
    const pl = document.querySelector<HTMLElement>('.bigpdf .pages, .bigpdf .scroll, .bigpdf main');
    if (pl) await step('scroll the PDF pages (40 steps)', async () => frames(async () => {
      for (let k = 1; k <= 40; k++) { pl.scrollTop = (pl.scrollHeight * k) / 40; await painted(); }
    }));
    await step('close the PDF screen', async () => { app.pdfBig = false; await tick(); await painted(); });
  }

  await step('print layout: build the page', async () => {
    const p = printParts(app.doc!, { progress: true, details: true, notes: true, pictures: true, photos: true }, mediaUrl);
    return `${(p.body.length / 1e6).toFixed(1)} MB of page`;
  });
  await step('print layout: put on the page', async () => {
    app.printing = { progress: true, details: true, notes: true, pictures: false, photos: false }; await tick(); await painted();
  });
  app.printing = null;
  await step('activity log (50,000 entries) opens', async () => {
    app.logOpen = true; await tick(); await until(() => !!document.querySelector('.tbl .r'), 60_000); await painted();
  });
  app.logOpen = false;
  await step('  usedMedia', async () => { usedMedia(app.doc!); });
  await step('close the checklist (back to the main menu)', async () => { await app.leave(); await painted(); });
  await note(`         memory ${heap()}`);
  await note('--- done ---');
  await invoke('stress_quit');
}
