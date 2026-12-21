// Save and export test inside the real app: makes checklists, uses every way of saving, exporting and importing,
// closes and opens them again, and compares. Only runs when the app is started with BTB_STRESS=<report file>,
// BTB_RUN=save and BTB_SAVES=<folder>/saves. Test files come from <folder>/in, exports go to <folder>/out.
// It uses the screens' own buttons where the work is done there; the Windows file windows are answered by pick.ts.
import { tick } from 'svelte';
import { invoke } from '@tauri-apps/api/core';
import { app, type PrintOpts } from './app.svelte';
import { api, mediaUrl, thumbUrl, type Summary } from './api';
import { clearProgress, usedMedia, type Doc, type Item } from './model';
import { docJson } from './serial';
import { scripted } from './pick';

const note = (s: string) => invoke('stress_note', { line: s }).catch(() => {});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => unknown, what: string, max = 20_000) {
  const t = performance.now();
  while (!ok()) { if (performance.now() - t > max) throw new Error(`waited too long for ${what} (window ${document.visibilityState}${document.hasFocus() ? ', in front' : ''}${await drawing() ? '' : ', NOT being drawn'})`); await wait(25); }
}
/** Windows stops drawing a window that is fully covered or minimized; steps that need a picture on screen then wait. */
const drawing = () => Promise.race([new Promise<boolean>((r) => requestAnimationFrame(() => r(true))), wait(1500).then(() => false)]);
let good = 0, bad = 0;
async function ok(name: string, pass: unknown, extra: unknown = '') {
  if (pass) good++; else bad++;
  await note(`${pass ? '   ok   ' : '  FAILED'}  ${name}${!pass && extra !== '' ? `  [${String(extra).slice(0, 400)}]` : ''}`);
}
async function part(name: string, f: () => Promise<void>) {
  await note(`\n== ${name}`);
  try { await f(); } catch (e) { bad++; await note(`  FAILED  ${name} stopped: ${(e as Error)?.stack ?? e}`); app.ask = null; app.busy = null; }
}

/** The app's last message. */
const said = (): string => (app.toast as { text: string } | null)?.text ?? '';

/** Answers the app's own question window. */
async function answer(v: string | null) {
  await until(() => app.ask, 'a question');
  const a = app.ask!;
  app.ask = null;
  a.resolve(v);
  await tick();
}
/** Runs `f` and answers its questions in order. */
async function run<T>(f: () => Promise<T>, ...answers: (string | null)[]): Promise<T> {
  const p = f();
  for (const v of answers) await answer(v);
  return p;
}
function button(text: string, root: ParentNode = document): HTMLButtonElement {
  const b = [...root.querySelectorAll<HTMLButtonElement>('button')].find((x) => x.textContent!.replace(/\s+/g, ' ').trim().startsWith(text) && !x.disabled);
  if (!b) throw new Error(`no button "${text}"`);
  return b;
}
async function click(text: string, root?: ParentNode) {
  await until(() => { try { return button(text, root); } catch { return false; } }, `the button "${text}"`);
  button(text, root).click();
  await tick();
}
function type(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, v: string) {
  el.focus();
  el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
const field = (label: string) => [...document.querySelectorAll('label.field')].find((l) => l.querySelector('span')?.textContent?.trim() === label)?.querySelector<HTMLInputElement>('input,textarea,select');

/** The checklist as text, with main items unfolded (opening always unfolds them). */
function flat(d: Doc | string): string {
  const x: Doc = JSON.parse(typeof d === 'string' ? d : docJson(d));
  for (const s of x.sections) for (const i of s.items) i.open = true;
  return JSON.stringify(x);
}
function firstDiff(a: string, b: string) {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return `differs at ${i}: …${a.slice(Math.max(0, i - 60), i + 60)}…  vs  …${b.slice(Math.max(0, i - 60), i + 60)}…`;
}
/** Closes the open checklist, opens it again and compares everything. */
async function reopen(name: string) {
  const id = app.id!, want = flat(app.doc!);
  await app.leave();
  await app.open(id);
  const got = app.doc ? flat(app.doc) : '(did not open)';
  await ok(name, got === want, got === want ? '' : firstDiff(want, got));
}
async function sha(b: ArrayBuffer) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const hashOf = async (id: string) => sha(await api.mediaBytes(id));
const has = async (id: string) => api.mediaBytes(id).then(() => true, () => false);
async function shows(url: string) {
  const i = new Image();
  i.src = url;
  return i.decode().then(() => i.naturalWidth, () => 0);
}
async function put(path: string, b: Blob) { await api.writeFile(path, new Uint8Array(await b.arrayBuffer())); }

/** A short video with sound, made here (the test computer may have none). */
async function makeVideo(): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = 1280; c.height = 720;
  const g = c.getContext('2d')!;
  const ac = new AudioContext(), osc = ac.createOscillator(), dest = ac.createMediaStreamDestination();
  osc.connect(dest); osc.start();
  const st = c.captureStream(30);
  st.addTrack(dest.stream.getAudioTracks()[0]);
  const rec = new MediaRecorder(st, { mimeType: 'video/webm' });
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  const done = new Promise<void>((r) => (rec.onstop = () => r()));
  rec.start(200);
  const t0 = performance.now();
  while (performance.now() - t0 < 5000) { g.fillStyle = `hsl(${(performance.now() - t0) / 14} 80% 50%)`; g.fillRect(0, 0, 1280, 720); await wait(30); }
  rec.stop(); await done; osc.stop(); await ac.close();
  return new Blob(parts, { type: 'video/webm' });
}

export async function saveTest() {
  const saves = (await api.saves());
  if (saves.kind !== 'test') { await note('BTB_SAVES is not set: nothing done.'); return; }
  const base = saves.path.replace(/[\\/]saves[\\/]?$/, '').replace(/\\/g, '/');
  const I = (f: string) => `${base}/in/${f}`, O = (f: string) => `${base}/out/${f}`;
  await note(`save and export test ${new Date().toISOString()}`);
  const errors: string[] = [];
  const oldErr = console.error;
  console.error = (...a) => { errors.push(a.map(String).join(' ')); oldErr(...a); };
  window.addEventListener('unhandledrejection', (e) => errors.push(`unhandled: ${e.reason}`));
  window.addEventListener('error', (e) => errors.push(`error: ${e.message}`));
  scripted.answers = [];
  const files = (...a: (string | string[] | null)[]) => { scripted.answers = a; scripted.asked = []; };
  const expect: Record<string, unknown> = {};
  let main!: Summary;
  const find = (name: string) => app.list.find((s) => s.name === name);

  await part('Settings kept between starts', async () => {
    const before = localStorage.getItem('btb.savetest');
    if (before) {
      await ok('second start: name remembered', app.who === 'Zoë Test', app.who);
      await ok('second start: people list remembered', app.people.includes('Zoë Test') && app.people.includes('Bob "The Wrench" O\'Neil'), app.people);
      await ok('second start: zoom remembered', app.zoom === 1.1, app.zoom);
      await ok('second start: colours remembered', (localStorage.getItem('btb.theme') ?? JSON.stringify({ ...localStorage })).includes('light'));
      app.setZoom(1);
    }
    app.setWho('Bob "The Wrench" O\'Neil');
    app.setWho('Zoë Test');
    const { theme } = await import('./theme.svelte');
    theme.setMode(before ? 'dark' : 'light');
    localStorage.setItem('btb.savetest', '1');
  });

  await part('A new checklist, every box typed in', async () => {
    const S = 'Émile\'s "engine" <1/2> & Größe 日本 🔧\\n';
    await run(() => app.createNew(), 'Save test: main');
    await ok('created and open in Edit mode', app.screen === 'checklist' && app.editing);
    const s = app.addSection()!; s.title = `Section ${S}`;
    const live = app.doc!.sections[0];
    const it = app.addItem(live);
    app.find(it.id)!.item.text = `Main ${S}`;
    app.addStep(app.find(it.id)!.item);
    app.addStep(app.find(it.id)!.item);
    app.tab = 'details';
    await tick();
    for (const [k, id] of [it.id, app.doc!.sections[0].items[0].steps[0].id].entries()) {
      app.select(id);
      await until(() => field('Quantity') ?? field('Qty') ?? field('PDF pages'), 'the Details tab');
      const labels = [...document.querySelectorAll('label.field > span')].map((x) => x.textContent!.trim());
      if (!k) await note(`          boxes on the Details tab: ${labels.join(' | ')}`);
      for (const l of labels) {
        const f = field(l);
        if (!f || f.readOnly || f instanceof HTMLSelectElement) continue;
        type(f, l.startsWith('Estimated') || l.startsWith('Time') ? '1h 35m' : l === 'PDF pages' ? '3, 7-9' : `${l} ${S}${k}`);
        await tick();
      }
      const src = field('Source') as unknown as HTMLSelectElement;
      type(src, 'custom'); await tick();
      const from = field('Where it came from');
      if (from) type(from, `Customer ${S}`);
      await tick();
      const got = app.find(id)!.item;
      await ok(`${k ? 'step' : 'main item'}: every box reached the checklist`, got.qty && got.size && got.spec && got.page === '3, 7-9' && got.est === 95 && got.src === 'custom' && got.srcn, JSON.stringify(got));
    }
    app.doc!.sections[0].items[0].desc = 'Line one\nLine two\ttab\r\n' + S;
    app.doc!.mech = true; app.doc!.manual = 'Manual ' + S;
    app.touch();
    await reopen('everything the same after closing and opening');
    // Typing directly in the list, then leaving at once (before the timed save).
    app.editing = true; await tick();
    const box = () => document.querySelector<HTMLInputElement>(`[data-input="${app.doc!.sections[0].items[0].steps[1].id}"]`);
    await until(box, 'the row to type in');
    type(box()!, 'typed and left at once');
    await ok('typed text reached the checklist', app.doc!.sections[0].items[0].steps[1].text === 'typed and left at once');
    await reopen('typing just before leaving is kept');
    await app.refresh(); main = app.list.find((x) => x.id === app.id)!;
  });

  await part('Parts list and its folded state', async () => {
    app.editing = true;
    app.addParts();
    const p = app.doc!.sections[0];
    await ok('parts list is first', p.kind === 'parts');
    Object.assign(p.items[0], { text: 'Bolt, "long"', qty: '12', size: '3/8', spec: '=1+1', est: 5 });
    const n = app.addItem(p); Object.assign(app.find(n.id)!.item, { text: 'Gasket', qty: '1', size: '' });
    app.touch();
    app.editing = false; await tick();
    p.shut = true; app.touch();
    await reopen('parts list and folded state kept');
    await ok('still folded', app.doc!.sections[0].shut === true);
    app.doc!.sections[0].shut = false; app.touch();
  });

  await part('Pictures, drawings, PDFs', async () => {
    app.editing = true;
    const id = app.doc!.sections[1].items[0].id;
    const kinds = ['small.png', 'see-through.png', 'web.webp', 'anim.gif', 'old.bmp', 'drawing.svg', 'big shot.jpg', 'phone photo.jpg', 'Ölwanne – Größe 日本 #1 (50%).png'];
    localStorage.setItem('btb.shrink', '0');
    files(kinds.map(I));
    const n = await app.addPictures(id);
    await ok('nine kinds of picture added', n === kinds.length, n);
    const it = app.find(id)!.item;
    expect.originals = {};
    for (const [k, m] of it.media.entries()) {
      (expect.originals as any)[kinds[k]] = m.id;
      await ok(`shows: ${m.name}`, (await shows(mediaUrl(m.id))) > 0 && (await shows(thumbUrl(m.id))) > 0);
      m.cap = `Caption ${k} "é"`;
    }
    localStorage.setItem('btb.shrink', '1');
    await app.addPictures(id, [I('big shot.jpg'), I('phone photo.jpg'), I('drawing.svg')]);
    const [sh, ph] = app.find(id)!.item.media.slice(-3);
    const w = await shows(mediaUrl(sh.id));
    await ok('shrinking makes a big picture smaller', w > 500 && w < 4000, w);
    const im = new Image(); im.src = mediaUrl(ph.id); await im.decode();
    await ok('a sideways phone photo stands up', im.naturalHeight > im.naturalWidth, `${im.naturalWidth}x${im.naturalHeight}`);
    for (const m of [it.media[0], it.media[5]]) m.ann = [{ k: 'l', c: '#e53935', w: 0.02, p: [0.1, 0.1, 0.9, 0.9] }, { k: 't', c: '#1e88e5', z: 0.06, x: 0.2, y: 0.4, s: 'Größe "A"', b: true, f: 'Impact' }];
    files([I('Manual A.pdf')]);
    const pdf = await app.addPdfs();
    const P = app.doc!.pdfs[0];
    P.marks = [{ p: 1, t: 'Cover "x"' }]; P.ch = [{ p: 1, t: 'Mine é' }]; P.rc = [{ p: 2, c: '#30a46c' }]; P.hl = [{ p: 2, x: 0.1, y: 0.2, w: 0.3, h: 0.05, c: '#f5d90a' }];
    app.addPageTo(app.doc!.sections[1].items[0].steps[0].id, pdf!, 2);
    app.touch();
    const hashes = await Promise.all(usedMedia(app.doc!).map(async (x) => [x, await hashOf(x)]));
    await reopen('pictures, captions, drawings, PDF names, chapters, colours and highlights kept');
    let same = 0;
    for (const [x, h] of hashes) if ((await hashOf(x).catch(() => '')) === h) same++;
    await ok('every picture and PDF is byte for byte the same', same === hashes.length, `${same} of ${hashes.length}`);
    // One bad file in a pick.
    app.editing = true;
    const before = app.find(id)!.item.media.length;
    await app.addPictures(id, [I('small.png'), I('missing.png')]);
    await ok('a missing file is reported', /missing/.test(said()), said());
    await ok('…and the line is not left half changed', [before, before + 1].includes(app.find(id)!.item.media.length));
  });

  await part('Undo and redo, then saving', async () => {
    app.editing = true;
    const a = flat(app.doc!);
    const it = app.addItem(app.doc!.sections[1]); app.find(it.id)!.item.text = 'to be undone';
    app.undo();
    await ok('undo gives the checklist back exactly', flat(app.doc!) === a, firstDiff(a, flat(app.doc!)));
    await reopen('undone state is what is saved');
    app.editing = true;
    const k = app.addItem(app.doc!.sections[1]); app.find(k.id)!.item.text = 'kept by redo';
    app.undo(); app.redo();
    await ok('redo brings it back', app.find(k.id)?.item.text === 'kept by redo');
    await reopen('redone state is what is saved');
    // Removing a picture and undoing it must keep the picture's data.
    app.editing = true;
    const m = app.doc!.sections[1].items[0];
    const pid = m.media[1].id;
    app.umark(); m.media.splice(1, 1); app.touch(); await app.flush();
    app.undo();
    await reopen('a removed and undone picture is still in the file');
    await ok('…and still shows', (await shows(mediaUrl(pid))) > 0);
  });

  await part('Doing the work: check-offs, sign-off, problems, work photos', async () => {
    app.editing = false;
    const sec = app.doc!.sections[1]; sec.sign = true;
    const it = sec.items[0];
    for (const st of it.steps) await app.toggle(st.id);
    await ok('main item checks itself when its steps are done', app.find(it.id)!.item.done);
    await run(() => app.reportProblem(it.id), 'Bore scratched "deep", 0.1 mm\nsee photo');
    await run(() => app.reportProblem(it.steps[0].id), 'Second one é');
    await run(() => app.fixProblem(it.id, app.find(it.id)!.item.issues[0].id), 'Honed; = OK');
    files([I('phone photo.jpg'), I('small.png')]);
    await app.addWorkPhotos(it.steps[0].id);
    const wp = app.find(it.steps[0].id)!.item.wp;
    await ok('work photos added with name and time', wp.length === 2 && wp[0].by === 'Zoë Test' && wp[0].at > 0, JSON.stringify(wp));
    await ok('work photos and their previews show', (await shows(mediaUrl(wp[0].id))) > 0 && (await shows(mediaUrl(wp[0].tid))) > 0);
    await run(() => app.signOff(it.id), 'Ins Pector');
    await ok('signed', app.find(it.id)!.item.sign?.by === 'Ins Pector');
    await reopen('check-offs, sign-off, problems and work photos kept');
    const log = await api.logList();
    for (const e of ['checked', 'problem reported', 'problem fixed', 'work photo added', 'signed off'])
      await ok(`activity log has "${e}"`, log.some((l) => l.event === e && l.who));
    await app.leave();
    const s = app.list.find((x) => x.id === main.id)!;
    await ok('main menu shows the right counts', s.done === 1 && s.problems === 1, JSON.stringify(s));
    await app.open(main.id);
  });

  await part('Camera (the browser\'s pretend camera)', async () => {
    const id = app.doc!.sections[1].items[0].id;
    for (const kind of ['wp', 'pic'] as const) {
      const count = () => { const i = app.find(id)!.item; return kind === 'wp' ? i.wp.length : i.media.length; };
      const n = count();
      app.camera = { id, kind };
      await until(() => document.querySelector<HTMLVideoElement>('.stage video')?.videoWidth, 'the camera picture', 15_000);
      document.querySelector<HTMLButtonElement>('.shutter')!.click();
      await until(() => document.querySelectorAll('.shot').length === 1, 'the first photo');
      document.querySelector<HTMLButtonElement>('.shutter')!.click();
      await until(() => document.querySelectorAll('.shot').length === 2, 'the second photo');
      await click('Add 2 photos');
      await until(() => count() === n + 2, 'the photos on the line');
      const i = app.find(id)!.item;
      await ok(`camera photos added as ${kind === 'wp' ? 'work photos' : 'pictures'}`, (await shows(mediaUrl(kind === 'wp' ? i.wp.at(-1)!.id : i.media.at(-1)!.id))) > 0);
    }
    await reopen('camera photos kept');
  });

  await part('Videos and clips', async () => {
    app.editing = true;
    await put(I('film.webm'), await makeVideo());
    const line = app.doc!.sections[1].items[0].steps[1].id;
    app.select(line);
    for (const how of ['Import the entire video', 'Call to the existing file']) {
      const n = app.doc!.videos.length;
      app.videoAdd = I('film.webm'); app.videoOpen = true;
      await click(how);
      await until(() => app.doc!.videos.length === n + 1, how);
    }
    const [copied, linked] = app.doc!.videos;
    await ok('one copied, one linked', !copied.path && !!linked.path, JSON.stringify(app.doc!.videos));
    const player = () => document.querySelector<HTMLVideoElement>('.bigpdf video');
    await until(() => (player()?.readyState ?? 0) >= 1, 'the linked video to play');
    for (const [how, card] of [['call', 'Call to timestamps'], ['install', 'Install selection']]) {
      const n = app.find(line)!.item.media.length;
      if (![...document.querySelectorAll('button')].some((x) => x.textContent!.includes('Stop selecting'))) await click('Select Timestamps');
      await click('Assign to…'); await click(card);
      await until(() => document.querySelector('[role=option]'), 'the step list');
      const opt = [...document.querySelectorAll<HTMLElement>('[role=option]')].find((o) => o.textContent!.includes('typed and left'))!;
      opt.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      if (how === 'install') {
        await click('Make the versions');
        await until(() => document.querySelector('input[name=q]'), 'the versions', 60_000);
        await click('Install');
      }
      await until(() => app.find(line)!.item.media.length === n + 1, `the clip (${how})`, 60_000);
      await ok(how === 'call' ? 'clip played from the video added' : 'cut clip added', true);
    }
    app.videoOpen = false;
    await reopen('videos and clips kept');
    const m = app.find(line)!.item.media;
    const clip = m.find((x) => x.kind === 'video' && !x.vid)!;
    const v = document.createElement('video'); v.src = mediaUrl(clip.id);
    await new Promise((r) => { v.onloadeddata = r; v.onerror = r; setTimeout(r, 8000); });
    await ok('the cut clip plays', v.videoWidth > 0, v.error?.message);
    // Undo after removing a video.
    app.editing = true;
    const before = flat(app.doc!);
    app.videoOpen = true;
    await until(() => document.querySelector('.vx'), 'the video list');
    [...document.querySelectorAll<HTMLButtonElement>('.vx')][1].click();
    await answer('ok');
    await until(() => app.doc!.videos.length === 1, 'the video to go');
    app.undo();
    await ok('undo brings a removed video back with its clips', flat(app.doc!) === before, firstDiff(before, flat(app.doc!)));
    if (app.doc!.videos.length < 2) { app.doc!.videos = JSON.parse(before).videos; app.touch(); }
    app.videoOpen = false;
    await reopen('and it is saved');
  });

  await part('Unused pictures leave the file, used ones stay', async () => {
    app.editing = true;
    const it = app.doc!.sections[1].items[0];
    const gone = it.media[2].id;
    app.umark(); it.media.splice(2, 1); app.touch();
    await reopen('after removing a picture');
    await ok('its data is gone from the file', !(await has(gone)));
    let n = 0; const u = usedMedia(app.doc!);
    for (const x of u) if (await has(x)) n++;
    await ok('everything still used is there', n === u.length, `${n} of ${u.length}`);
  });

  await part('Export: full copy and blank copy, from the window', async () => {
    expect.name = app.doc!.name;
    for (const [btn, f] of [['Full copy', 'full.btb'], ['Blank copy', 'blank – ü.btb']]) {
      app.exportOpen = true; await tick();
      app.toast = null;
      // The newest change must be in the copy even though the timed save has not run.
      app.doc!.manual = `edited just before ${btn}`; app.touch();
      files(O(f));
      await click(btn);
      await until(() => app.toast && !app.busy, 'the copy', 60_000);
      await ok(`${btn}: saved`, said() === 'Copy saved.', said());
    }
    const want = flat(app.doc!);
    const d: Doc = JSON.parse(want); clearProgress(d);
    const back = app.id!;
    await app.leave();
    for (const [f, w] of [['full.btb', want], ['blank – ü.btb', JSON.stringify(d)]]) {
      await app.importFiles([O(f)]);
      const id = app.homeSel!;
      await app.open(id);
      const got = flat(app.doc!), w2 = w.replace(/edited just before (Full|Blank) copy/, app.doc!.manual);
      await ok(`${f}: opens with everything in it`, got === w2, firstDiff(w2, got));
      let n = 0; const u = usedMedia(app.doc!);
      for (const x of u) if (await has(x)) n++;
      await ok(`${f}: all ${u.length} pictures, PDFs and clips are inside`, n === u.length, n);
      const log = await api.logList();
      await ok(`${f}: ${f[0] === 'f' ? 'activity log came along' : 'activity log empty'}`, f[0] === 'f' ? log.length > 5 : log.length === 0, log.length);
      await app.leave();
      await run(() => app.deleteFile(app.list.find((x) => x.id === id)!), 'ok');
      await ok('deleted again', !app.list.some((x) => x.id === id));
    }
    // The same from the main menu, over an older export.
    const s = app.list.find((x) => x.id === back)!;
    files(O('full.btb')); await app.exportFile(s);
    await ok('main menu export over an older copy', said() === 'Copy saved.', said());
    // Exporting onto the checklist's own file must never lose it.
    files(`${saves.path}/${back}.btb`); await app.exportFile(s);
    await note(`          exporting onto itself said: ${said()}`);
    await app.refresh();
    await ok('exporting a checklist onto its own file does not destroy it', app.list.some((x) => x.id === back));
    if (!app.list.some((x) => x.id === back)) { await app.importFiles([O('full.btb')]); main = app.list.find((x) => x.id === app.homeSel)!; }
    // A folder that is not there.
    files(`${base}/nowhere/x.btb`); app.toast = null; await app.exportFile(app.list.find((x) => x.id === main.id)!);
    await ok('an export that cannot be written says so', said() !== 'Copy saved.', app.toast);
    await app.open(main.id);
    files(`${saves.path}/${main.id}.btb`); app.toast = null; await app.exportOpenCopy(true);
    await note(`          blank copy onto the open checklist said: ${said()}`);
    await reopen('blank copy onto the open checklist does not change it');
    await ok('…its check-offs are still there', app.doc!.sections[1].items[0].done);
  });

  await part('Save as PDF', async () => {
    expect.pdf = { steps: app.doc!.sections.flatMap((s) => s.items.flatMap((i) => [i.text, ...i.steps.map((x) => x.text)])) };
    const all: PrintOpts = { progress: true, details: true, notes: true, pictures: true, photos: true, paper: 'letter' };
    const sets: [string, PrintOpts][] = [
      ['filled letter.pdf', all], ['filled A4 größe.pdf', { ...all, paper: 'A4' }],
      ['blank.pdf', { ...all, progress: false, photos: false }],
      ['plain.pdf', { ...all, details: false, notes: false, pictures: false, photos: false }],
      ['parts.pdf', { ...all, only: 'parts', left: false, combine: true } as PrintOpts],
    ];
    for (const [f, o] of sets) {
      files(O(f)); app.toast = null;
      await app.savePdf(o);
      await ok(f, said().startsWith('PDF saved'), said());
      await ok('…screen back to normal', app.printing === null);
    }
    // From the window's own button.
    app.exportOpen = true; await tick();
    files(O('from window.pdf')); app.toast = null;
    await click('Save as PDF…'); await until(() => app.toast, 'the PDF', 60_000);
    await ok('from the window', said().startsWith('PDF saved'), said());
    files(`${base}/nowhere/x.pdf`); app.toast = null; await app.savePdf(all);
    await ok('a PDF that cannot be written says so', app.toast && !said().startsWith('PDF saved'), said());
  });

  await part('Parts list and activity log for Excel', async () => {
    app.partsOpen = true; await tick();
    files(O('parts.csv')); app.toast = null;
    await click('Save for Excel (CSV)'); await until(() => app.toast, 'the CSV');
    await ok('parts CSV', said() === 'Parts list saved.', said());
    app.partsOpen = false;
    app.logOpen = true; await tick();
    files(O('log.csv')); app.toast = null;
    await click('Save as CSV'); await until(() => app.toast, 'the CSV');
    await ok('log CSV', said() === 'Log saved.', said());
    expect.log = await api.logList();
    app.logOpen = false; await tick();
  });

  await part('Downloading pictures (right-click)', async () => {
    app.editing = true;
    const it = app.doc!.sections[1].items[0];
    app.select(it.id); app.tab = 'images'; await tick();
    await click('Grid');
    await until(() => document.querySelector(`.pics [data-media="${it.media[0].id}"]`), 'the pictures');
    const svg = it.media.find((m) => m.name.endsWith('.svg') && m.ann)!;
    const jobs: [string, string, string][] = [
      [it.media[0].id, 'Download with drawings…', 'marked.png'], [it.media[0].id, 'Download without drawings…', 'unmarked.png'],
      [it.media[1].id, 'Download picture…', 'plain.png'], [svg.id, 'Download with drawings…', 'marked svg.png'],
    ];
    for (const [id, b, f] of jobs) {
      const el = document.querySelector(`.pics [data-media="${id}"]`)!;
      el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 }));
      await tick();
      files(O(f)); app.toast = null;
      await click(b); await until(() => app.toast, 'the picture');
      await ok(`${b.slice(0, -1)} → ${f} (offered as "${scripted.asked[0]}")`, /^Picture saved/.test(said()), said());
    }
    expect.plain = it.media[1].id;
  });

  await part('Imports', async () => {
    await app.leave();
    await app.importFiles([I('outline.txt')]);
    await app.open(app.homeSel!);
    await ok('text outline', app.doc!.sections.length === 2 && app.doc!.sections[0].items[0].steps.length === 2 && app.doc!.sections[0].items[1].text.includes('Ölfilter'), docJson(app.doc!));
    await reopen('text outline kept');
    for (const f of ['plan.xlsx', 'plan.csv', 'plan-ansi.csv', 'plan-utf16.csv']) {
      await app.leave();
      const n = app.list.length;
      await app.importFiles([I(f)]);
      await until(() => document.querySelector('[aria-label="Import a spreadsheet"]'), 'the spreadsheet window');
      try { await click('Create checklist', document.querySelector('[aria-label="Import a spreadsheet"]')!); }
      catch { await ok(f, false, document.querySelector('[aria-label="Import a spreadsheet"] .msg')?.textContent ?? 'no result'); app.sheetFrom = null; await tick(); continue; }
      await until(() => app.screen === 'checklist' && !app.busy, 'the new checklist');
      const i = app.doc!.sections[0]?.items[0];
      await ok(`${f}: sections, items, steps and boxes`, i && i.steps.length >= 1 && i.qty && (f.startsWith('plan-') ? i.text === 'Kühler prüfen' : i.text.startsWith('Fit crank')), docJson(app.doc!));
      if (f === 'plan.xlsx') await ok('times and dates read', i.est === 90 && app.doc!.sections[1].items[0].desc.includes('2026-12-20'), `${i.est} ${app.doc!.sections[1]?.items[0]?.desc}`);
      await reopen(`${f} kept`);
      await app.refresh();
      await ok('one checklist more', app.list.length === n + 1, `${n} → ${app.list.length}`);
    }
    await app.leave();
    app.toast = null; const n = app.list.length;
    await app.importFiles([I('not a checklist.btb')]);
    await ok('a file that is not a checklist is refused', app.list.length === n && app.toast, said());
  });

  await part('Rename, duplicate, new job, delete', async () => {
    let s = app.list.find((x) => x.id === main.id)!;
    await run(() => app.renameFile(s), 'Save test: renamed é');
    s = find('Save test: renamed é')!;
    await ok('renamed on the main menu', s, app.list.map((x) => x.name));
    main = s;
    await app.open(s.id);
    await ok('the new name shows inside', app.doc!.name === 'Save test: renamed é', app.doc!.name);
    app.doc!.manual = 'after rename'; app.touch();
    await app.leave();
    await ok('the new name survives the next save', !!find('Save test: renamed é'), app.list.map((x) => x.name));
    await run(() => app.duplicateFile(app.list.find((x) => x.id === main.id)!, false), 'Copy of it');
    const c = find('Copy of it')!;
    await app.open(c.id);
    await ok('duplicate has its own name inside', app.doc!.name === 'Copy of it', app.doc!.name);
    await ok('duplicate has the check-offs', app.doc!.sections[1].items[0].done);
    await app.leave();
    await run(() => app.duplicateFile(app.list.find((x) => x.id === main.id)!, true), 'Job 2');
    await app.flush();
    const i = app.doc!.sections[1].items[0];
    await ok('new job starts with nothing checked, no problems, no work photos', app.doc!.name === 'Job 2' && !i.done && !i.sign && !i.issues.length && !i.wp.length);
    const log = await api.logList();
    await ok('new job has a fresh activity log', log.length === 1 && log[0].event === 'new job', `${log.length} entries: ${log.slice(0, 4).map((l) => l.event)}`);
    await reopen('new job kept');
    await app.leave();
    for (const n of ['Wait... what', '...', 'CON', 'nul.txt', 'a/b\\c:d*e?"f<g>h|i', 'x'.repeat(200), 'ends with dot.', ' spaces ', '1.5 engine', 'Größe 日本 🔧', 'Copy of it']) {
      try {
        const r = await run(async () => { await app.createNew(); return app.doc?.name; }, n);
        const name = n.trim();
        await ok(`a checklist named "${n.slice(0, 40)}"`, app.screen === 'checklist' && r === name, `${r}; ${said()}`);
        if (app.screen === 'checklist') { app.addSection(); app.doc!.sections[0].title = 'T'; app.touch(); await reopen('…saves and opens'); }
        await app.leave();
        const x = app.list.find((y) => y.name === name && y.total === 0);
        if (x) { await run(() => app.renameFile(x), 'tmp name'); await run(() => app.renameFile(find('tmp name')!), n); await ok('…renames both ways', app.list.some((y) => y.name === name)); }
      } catch (e) { await ok(`a checklist named "${n.slice(0, 40)}"`, false, e); app.ask = null; if (app.doc) await app.leave(); }
    }
  });

  await part('Folders', async () => {
    app.folder = null;
    await run(() => app.newFolder(null), 'Outer é');
    const a = app.folder!;
    await run(() => app.newFolder(a), 'Inner');
    const b = app.folder!;
    await app.moveTo([main.id], b);
    await run(() => app.renameFolder(b), 'Inner 2');
    app.folder = null; app.folders = { f: [], m: {} };
    await app.refresh();
    await ok('folders and what is in them are read back', app.folderName(main.id) === 'Outer é / Inner 2', app.folderName(main.id));
    await run(() => app.renameFile(app.list.find((x) => x.id === main.id)!), 'Moved and renamed');
    main = find('Moved and renamed')!;
    await ok('a renamed checklist stays in its folder', app.folderName(main.id) === 'Outer é / Inner 2');
    await run(() => app.deleteFolder(b), 'ok');
    await app.refresh();
    await ok('deleting a folder moves its checklists up', app.folderName(main.id) === 'Outer é', app.folderName(main.id));
  });

  await part('Backups', async () => {
    await app.open(main.id);
    const want = flat(app.doc!);
    await app.leave();
    for (let k = 0; k < 4; k++) { await api.backupNow(main.id); await wait(1100); }
    const l = await api.backups(main.id);
    await ok('the newest 3 are kept', l.length === 3, l.length);
    app.backupsFor = app.list.find((x) => x.id === main.id)!; await tick();
    const n = app.list.length;
    await click('Restore'); await answer('ok');
    await until(() => !app.backupsFor && app.list.length === n + 1, 'the restored checklist');
    const r = app.list.find((x) => x.id === app.homeSel)!;
    await app.open(r.id);
    await ok('restored under its own name', app.doc!.name === r.name && /restored/.test(r.name), `${app.doc!.name} / ${r.name}`);
    const got = JSON.parse(flat(app.doc!)); got.name = JSON.parse(want).name;
    await ok('restored checklist is complete', JSON.stringify(got) === want, firstDiff(want, JSON.stringify(got)));
    let k = 0; const u = usedMedia(app.doc!); for (const x of u) if (await has(x)) k++;
    await ok('restored pictures are there', k === u.length, `${k} of ${u.length}`);
    // Change, close, and at once rename: the backup made on closing must not get in the way.
    app.touch(); await app.leave();
    await run(() => app.renameFile(app.list.find((x) => x.id === r.id)!), 'Renamed right after closing');
    await ok('rename right after closing', !!find('Renamed right after closing'), said());
    const q = find('Renamed right after closing') ?? app.list.find((x) => x.id === r.id)!;
    await app.open(q.id); app.touch(); await app.leave();
    await run(() => app.deleteFile(app.list.find((x) => x.id === q.id)!), 'ok');
    await ok('delete right after closing', !app.list.some((x) => x.id === q.id), said());
  });

  await part('Many quick changes, and a save that fails', async () => {
    await app.open(main.id);
    app.editing = true;
    const it: Item = app.doc!.sections[1].items[0];
    for (let k = 0; k < 60; k++) { it.desc = `change ${k}`; app.touch(); if (k % 7 === 0) app.flush(); await wait(5); }
    await reopen('the last of 60 quick changes is what is saved');
    await ok('…', app.doc!.sections[1].items[0].desc === 'change 59');
    // Make one save fail and see that the change is not lost quietly.
    const real = api.save; let failed = 0;
    api.save = () => { failed++; return Promise.reject('disk full (pretend)'); };
    app.doc!.sections[1].items[0].desc = 'must not be lost'; app.touch();
    await app.flush();
    await ok('a failed save is reported', /Not saved/.test(said()), said());
    const id = app.id!;
    const p = app.leave();
    await Promise.race([p, wait(1500)]);
    const stays = !!app.doc;
    await ok('leaving after a failed save does not throw the change away without asking', stays && !!app.ask, `asked: ${!!app.ask}, still open: ${stays}`);
    if (app.ask) {
      await answer(null); await p;
      await ok('"Stay here" stays, with the change and a "Not saved" sign', app.screen === 'checklist' && app.doc!.sections[1].items[0].desc === 'must not be lost' && document.querySelector('.notsaved'));
      const p2 = app.leave();
      await until(() => app.ask, 'the question again');
      api.save = real;
      await answer('ok'); await p2;
      await ok('"Try again" saves and leaves', app.screen === 'home');
    }
    api.save = real;
    if (!app.doc) await app.open(id);
    await ok('the change got saved in the end', app.doc!.sections[1].items[0].desc === 'must not be lost', app.doc!.sections[1].items[0].desc);
    await app.leave();
    void failed;
  });

  await part('The demo checklist', async () => {
    await app.createDemo();
    await reopen('demo kept');
    files(O('demo.pdf')); app.toast = null;
    await app.savePdf({ progress: true, details: true, notes: true, pictures: true, photos: true, paper: 'letter' });
    await ok('demo PDF', said().startsWith('PDF saved'), said());
    expect.demo = app.doc!.sections.map((s) => s.title);
    await app.leave();
  });

  await part('Finish', async () => {
    await app.refresh();
    await app.open(main.id);
    expect.main = { id: main.id, doc: JSON.parse(flat(app.doc!)), used: usedMedia(app.doc!) };
    app.setZoom(1.1);
    await api.writeFile(O('expect.json'), new TextEncoder().encode(JSON.stringify(expect)));
    // Left open with a change that has not been saved yet: closing the window must save it.
    app.doc!.manual = 'typed just before the window closed'; app.touch();
    const meant = /missing\.png|own file|nowhere|disk full|not a ByTheBook|could not be written/;
    const other = errors.filter((e) => !meant.test(e));
    await ok('no other errors in the background', other.length === 0, other.join(' || '));
  });
  await note(`\n${good} ok, ${bad} FAILED`);
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().close();
  await wait(8000);
  await note('  FAILED  the window did not close');
  invoke('stress_quit');
}

