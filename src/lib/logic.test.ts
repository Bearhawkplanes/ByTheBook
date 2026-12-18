// Unit tests of the screen logic (run with `npm test`). The Rust side has its own tests (`cargo test`).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { tick } from 'svelte';

// No Rust side here: every call to it succeeds and does nothing.
const calls: { name: string; args: unknown[] }[] = [];
vi.mock('./api', () => {
  const api = new Proxy({}, {
    get: (_t, name: string) => (...args: unknown[]) => {
      calls.push({ name, args });
      if (name === 'setFolders') return Promise.resolve(args[0]);
      if (name === 'list') return Promise.resolve([]);
      if (name === 'folders') return Promise.resolve({ f: [], m: {} });
      return Promise.resolve(undefined);
    },
  });
  return { api, mediaUrl: (id: string) => `media://${id}` };
});
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: () => ({ setZoom: () => Promise.resolve() }) }));

import { app } from './app.svelte';
import { fixDoc, mkDoc, mkItem, mkSection, progress, usedMedia, clearProgress, type Doc } from './model';
import { parseOutline } from './outline';
import { findIn } from './pdf';

const summary = (id: string) => ({ id, name: id, done: 0, total: 1, updated: 0, size: 1000 });
const click = (o: Partial<MouseEvent> = {}) => ({ ctrlKey: false, metaKey: false, shiftKey: false, preventDefault() {}, ...o }) as MouseEvent;

/** Answers the question box the app is showing (like clicking OK). */
async function answer(v: string | null = 'ok') {
  for (let i = 0; i < 20 && !app.ask; i++) await tick();
  const a = app.ask!;
  app.ask = null;
  a.resolve(v);
}

function sample(): Doc {
  const d = mkDoc('Job');
  const s1 = mkSection('Prep'), s2 = mkSection('Build', true);
  const a = mkItem('A', { media: [{ id: 'pic1', name: 'a.jpg', mime: 'image/jpeg', cap: '' }] });
  a.steps = [mkItem('A1'), mkItem('A2', { wp: [{ id: 'w1', tid: 'w1t', name: 'p.jpg', by: 'Sam', at: 1 }] })];
  const b = mkItem('B');
  s1.items = [a, b];
  s2.items = [mkItem('C', { done: true, by: 'Sam', at: 5 })];
  d.sections = [s1, s2];
  d.pdfs = [{ id: 'pdf1', name: 'Manual', marks: [{ p: 3, t: 'Torque table' }] }];
  return d;
}

describe('model', () => {
  it('keeps PDF bookmarks through save and load', () => {
    const d = fixDoc(JSON.parse(JSON.stringify(sample())));
    expect(d.pdfs[0].marks).toEqual([{ p: 3, t: 'Torque table' }]);
    const bad = fixDoc({ pdfs: [{ id: 'x', marks: [{ p: 0, t: 'no page' }, { p: '7', t: 'ok' }] }] });
    expect(bad.pdfs[0].marks).toEqual([{ p: 7, t: 'ok' }]);
  });

  it('counts progress, sign-off sections need a sign-off', () => {
    const d = sample();
    expect(progress(d)).toEqual({ name: 'Job', done: 0, total: 3, problems: 0, left: 0 });
    d.sections[1].items[0].sign = { by: 'Inspector', at: 9 };
    expect(progress(d).done).toBe(1);
  });

  it('lists every media id in use, and a fresh copy drops work photos', () => {
    const d = sample();
    expect(usedMedia(d).sort()).toEqual(['pdf1', 'pic1', 'w1', 'w1t']);
    clearProgress(d);
    expect(usedMedia(d).sort()).toEqual(['pdf1', 'pic1']);
    expect(d.sections[1].items[0].done).toBe(false);
  });
});

describe('outline import', () => {
  it('reads sections, items, steps and fields', () => {
    const p = parseOutline('# Prep [sign-off]\n## Fit plates | p. 12\n- Torque | spec: 25 Nm | qty: 4\n  > cross pattern\n', 'X');
    expect(p.doc.sections).toHaveLength(1);
    expect(p.doc.sections[0].sign).toBe(true);
    const it = p.doc.sections[0].items[0];
    expect(it.page).toBe('12');
    expect(it.steps[0]).toMatchObject({ text: 'Torque', spec: '25 Nm', qty: '4', desc: 'cross pattern' });
  });
});

describe('PDF search', () => {
  it('finds every match with the text around it', () => {
    const hits = findIn('p', ['Nothing here', 'Torque to 25 Nm. Re-torque after 10 hours.'], 'torque');
    expect(hits.map((h) => h.page)).toEqual([2, 2]);
    expect(hits[0].match).toBe('Torque');
    expect(hits[1].before.endsWith('Re-')).toBe(true);
    expect(findIn('p', ['abc'], ' ')).toEqual([]);
  });
});

describe('folders on the main menu', () => {
  beforeEach(() => {
    app.list = ['a', 'b', 'c', 'd'].map(summary);
    app.folders = {
      f: [
        { id: 'bike', name: 'Bicycle', parent: null },
        { id: 'tires', name: 'Tires', parent: 'bike' },
        { id: 'car', name: 'Car', parent: null },
      ],
      m: { a: 'bike', b: 'tires', c: 'car' },
    };
    app.folder = null;
    app.homeQuery = '';
    app.homePick = [];
    app.homeSel = null;
  });

  it('shows a folder with the checklists of its sub-folders', () => {
    expect(app.shown().map((s) => s.id)).toEqual(['a', 'b', 'c', 'd']);
    app.folder = 'bike';
    expect(app.shown().map((s) => s.id)).toEqual(['a', 'b']);
    app.folder = 'tires';
    expect(app.shown().map((s) => s.id)).toEqual(['b']);
    expect(app.folderPath('tires').map((f) => f.name)).toEqual(['Bicycle', 'Tires']);
    expect(app.folderName('b')).toBe('Bicycle / Tires');
  });

  it('searches by name inside the folder', () => {
    app.folder = 'bike';
    app.homeQuery = 'B';
    expect(app.shown().map((s) => s.id)).toEqual(['b']);
  });

  it('picks rows with Ctrl and Shift', () => {
    app.homeClick('a', click());
    app.homeClick('c', click({ shiftKey: true }));
    expect(app.homePick).toEqual(['a', 'b', 'c']);
    app.homeClick('b', click({ ctrlKey: true }));
    expect(app.homePick).toEqual(['a', 'c']);
    app.homeClick('d', click());
    expect(app.homePick).toEqual(['d']);
  });

  it('moves checklists, and refuses a folder inside itself', async () => {
    await app.moveTo(['d', 'c'], 'tires');
    expect(app.folders.m).toMatchObject({ c: 'tires', d: 'tires' });
    await app.moveTo(['d'], null);
    expect(app.folders.m.d).toBeUndefined();
    await app.moveFolder('bike', 'tires');
    expect(app.folders.f.find((f) => f.id === 'bike')!.parent).toBe(null);
    await app.moveFolder('car', 'tires');
    expect(app.folders.f.find((f) => f.id === 'car')!.parent).toBe('tires');
  });

  it('deleting a folder keeps its checklists, one level up', async () => {
    const p = app.deleteFolder('bike');
    await answer();
    await p;
    expect(app.folders.f.map((f) => f.id).sort()).toEqual(['car', 'tires']);
    expect(app.folders.f.find((f) => f.id === 'tires')!.parent).toBe(null);
    expect(app.folders.m.a).toBeUndefined(); // was in Bicycle, now in no folder
    expect(app.folders.m.b).toBe('tires');
  });
});

describe('picking several lines in a checklist', () => {
  beforeEach(() => {
    app.doc = sample();
    app.editing = true;
    app.multi = [];
    app.sel = null;
  });
  const ids = () => app.doc!.sections.flatMap((s) => s.items.flatMap((i) => [i, ...i.steps])).map((i) => i.text);
  const idOf = (t: string) => app.doc!.sections.flatMap((s) => s.items.flatMap((i) => [i, ...i.steps])).find((i) => i.text === t)!.id;

  it('Shift picks a run of rows in screen order', () => {
    app.rowClick(idOf('A1'), click());
    app.rowClick(idOf('C'), click({ shiftKey: true }));
    expect(app.multi.map((id) => app.find(id)!.item.text)).toEqual(['A1', 'A2', 'B', 'C']);
  });

  it('a plain click clears the picks; Work mode never picks', () => {
    app.rowClick(idOf('A'), click());
    app.rowClick(idOf('B'), click({ ctrlKey: true }));
    expect(app.multi).toHaveLength(2);
    app.rowClick(idOf('C'), click());
    expect(app.multi).toEqual([]);
    app.editing = false;
    app.rowClick(idOf('A'), click({ ctrlKey: true }));
    expect(app.multi).toEqual([]);
  });

  it('sets a page on all of them, and deletes them in one undo step', async () => {
    const pick = [idOf('A2'), idOf('B')];
    app.setMany(pick, (it) => (it.page = '44'));
    expect(app.find(pick[0])!.item.page).toBe('44');
    app.multi = [idOf('A'), idOf('A1'), idOf('C')];
    const p = app.removeMany(app.multi);
    await answer();
    await p;
    expect(ids()).toEqual(['B']);
    app.undo();
    expect(ids()).toEqual(['A', 'A1', 'A2', 'B', 'C']);
  });
});

describe('demo checklist', async () => {
  const { demoDoc, DEMO_FILES } = await import('./demo');
  const { fixDoc, progress, usedMedia } = await import('./model');
  const files = DEMO_FILES.map((n, i) => ({ id: `m${i}`, name: n, mime: n.endsWith('.pdf') ? 'application/pdf' : 'image/png' }));
  const d = demoDoc(files);

  it('uses every demo file and points steps at real manual pages', () => {
    expect(new Set(usedMedia(d))).toEqual(new Set(files.map((f) => f.id)));
    expect(d.pdfs[0].id).toBe('m0');
    for (const s of d.sections.filter((x) => x.kind !== 'parts')) for (const it of s.items) {
      expect(Number(it.page)).toBeGreaterThanOrEqual(3);
      expect(Number(it.page)).toBeLessThanOrEqual(9);
      for (const m of it.media) expect(m.mime).toBe('image/png');
    }
  });

  it('starts part done and survives a save and reload', () => {
    const p = progress(d);
    expect(p.total).toBeGreaterThan(20);
    expect(p.done).toBeGreaterThan(0);
    expect(p.done).toBeLessThan(p.total);
    expect(fixDoc(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });
});

describe('page links', async () => {
  const m = await import('./model');
  it('reads and widens page ranges', () => {
    expect(m.pageRange('12')).toEqual([12, 12]);
    expect(m.pageRange(' 14 - 12 ')).toEqual([12, 14]);
    expect(m.pageRange('see 4')).toBeNull();
    expect(m.pageRange('')).toBeNull();
    expect(m.widenRange('5', 7)).toBe('5-7');
    expect(m.widenRange('5-7', 3)).toBe('3-7');
    expect(m.widenRange('', 9)).toBe('9');
    expect(m.widenRange('6', 6)).toBe('6');
  });
  it('knows which lines point at each page of a PDF', () => {
    const d = m.mkDoc('x');
    d.pdfs = [{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }];
    const s = m.mkSection('S');
    const main = m.mkItem('Main', { page: '4-5' });
    main.steps = [m.mkItem('Step on B', { page: '2', pdf: 'B' }), m.mkItem('Step, own page', { page: '5' }), m.mkItem('Step, no page')];
    s.items = [main, m.mkItem('Not added yet', { page: '4', pdfn: 'Other' })];
    d.sections = [s];
    const a = m.linkedPages(d, 'A');
    expect(a.get(4)?.map((x) => x.text)).toEqual(['Main']);
    expect(a.get(5)?.map((x) => x.text)).toEqual(['Main', 'Step, own page']);
    expect(m.linkedPages(d, 'B').get(2)?.map((x) => x.text)).toEqual(['Step on B']);
    expect(m.allLines(d).map((l) => l.item.text)).toEqual(['Main', 'Step on B', 'Step, own page', 'Step, no page', 'Not added yet']);
  });
  it('labels pages from their words', () => {
    expect(m.pageLabel('  12 \n  •\nSECTION 3.  Crankshaft\nmore')).toBe('SECTION 3. Crankshaft');
    expect(m.pageLabel('7\n')).toBe('');
  });
});

describe('page lists', async () => {
  const m = await import('./model');
  it('reads, adds and removes pages', () => {
    expect(m.pageList('12, 15, 20-22')).toEqual([12, 15, 20, 21, 22]);
    expect(m.pageList('5-3; 4')).toEqual([3, 4, 5]);
    expect(m.pageList('see 4')).toEqual([]);
    expect(m.pagesText([9, 3, 4, 5, 5])).toBe('3-5, 9');
    expect(m.addPage('3-5', 9)).toBe('3-5, 9');
    expect(m.addPage('3, 5', 4)).toBe('3-5');
    expect(m.addPage('', 7)).toBe('7');
    expect(m.removePage('3-5, 9', 4)).toBe('3, 5, 9');
    expect(m.removePage('7', 7)).toBe('');
  });
  it('counts every listed page as linked', () => {
    const d = m.mkDoc('x');
    d.pdfs = [{ id: 'A', name: 'A' }];
    const s = m.mkSection('S');
    s.items = [m.mkItem('Main', { page: '2, 6-7' })];
    d.sections = [s];
    expect([...m.linkedPages(d, 'A').keys()]).toEqual([2, 6, 7]);
  });
  it('keeps highlights through save and load', () => {
    const d = m.fixDoc({ pdfs: [{ id: 'A', name: 'A', hl: [{ p: 2, x: 0.1, y: 0.2, w: 0.3, h: 0.05 }, { p: 0, x: 0, y: 0, w: 1, h: 1 }] }] });
    expect(d.pdfs[0].hl).toEqual([{ p: 2, x: 0.1, y: 0.2, w: 0.3, h: 0.05 }]);
  });
});

describe('drawings on pictures', async () => {
  const m = await import('./model');
  it('keep through save and load, and bad ones are dropped', () => {
    const ann = [
      { k: 'l', c: '#e53935', w: 0.008, p: [0.1, 0.2, 0.3, 0.4] },
      { k: 't', c: '#ffffff', z: 0.04, x: 0.5, y: 0.5, s: 'Check here' },
      { k: 'l', c: '#000', w: 0.01, p: [] },
      { k: 't', c: '#000', z: 0.04, x: 0, y: 0, s: '' },
    ];
    const d = m.fixDoc({ sections: [{ title: 'S', items: [{ text: 'A', media: [{ id: 'p1', name: 'a.jpg', ann }, { id: 'p2', name: 'b.jpg' }] }] }] });
    const media = d.sections[0].items[0].media;
    expect(media[0].ann).toEqual(ann.slice(0, 2));
    expect('ann' in media[1]).toBe(false);
  });
});

describe('PDF page numbers', async () => {
  const { pagesByLabel } = await import('./pdf');
  it('finds pages by the number printed on them', () => {
    const labels = ['i', 'ii', '1', '2', '3'];
    expect(pagesByLabel(labels, '2')).toEqual([4]);
    expect(pagesByLabel(labels, 'p.2')).toEqual([4]);
    expect(pagesByLabel(labels, 'page ii')).toEqual([2]);
    expect(pagesByLabel(labels, 'torque')).toEqual([]);
    expect(pagesByLabel(null, '2')).toEqual([]);
  });
});
