// The PDF screen, opened in a pretend browser with a pretend 9-page manual:
// naming pages, searching, and adding pages to steps.
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { mount, tick, flushSync } from 'svelte';

vi.mock('./api', () => {
  const api = new Proxy({}, { get: () => () => Promise.resolve(undefined) });
  return { api, mediaUrl: (id: string) => `media://${id}` };
});
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: () => ({ setZoom: () => Promise.resolve() }) }));
vi.mock('./pdf', async () => {
  const real = await vi.importActual<typeof import('./pdf')>('./pdf');
  const page = {
    getViewport: () => ({ width: 600, height: 800, transform: [1, 0, 0, 1, 0, 0], scale: 1 }),
    render: () => ({ promise: Promise.resolve(), cancel() {} }),
    getTextContent: () => Promise.resolve({ items: [] }),
  };
  const texts = Array.from({ length: 9 }, (_, i) => `${i + 1}\nChapter page ${i + 1} heading\nTighten the bolts to spec on page ${i + 1}.`);
  return {
    ...real,
    load: () => Promise.resolve({ numPages: 9, getPage: () => Promise.resolve(page) }),
    forget: () => {},
    outline: () => Promise.resolve([{ t: 'Teardown', p: 3, depth: 0 }, { t: 'Torque', p: 8, depth: 0 }]),
    pageTexts: () => Promise.resolve(texts),
    marks: () => Promise.resolve([]),
  };
});

import { app } from './app.svelte';
import { mkDoc, mkItem, mkSection } from './model';
import PdfScreen from './PdfScreen.svelte';

beforeAll(() => {
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  (globalThis as any).IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.scrollTo ??= () => {};
  (HTMLCanvasElement.prototype as any).getContext = () => ({ drawImage() {} });
});

const settle = async () => { for (let i = 0; i < 8; i++) { await tick(); await new Promise((r) => setTimeout(r, 0)); } flushSync(); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const btn = (text: string) => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.replace(/\s+/g, ' ').trim().startsWith(text));
  if (!b) throw new Error(`no button "${text}"`);
  return b as HTMLButtonElement;
};
const row = (p: number) => document.querySelector(`[data-p="${p}"]`) as HTMLButtonElement;
const type = (el: HTMLInputElement, v: string) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
const press = (key: string, o: KeyboardEventInit = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...o }));

describe('PDF screen', () => {
  const start = mkDoc('Engine');
  const s = mkSection('Build');
  const a = mkItem('Fit the crank');
  a.steps = [mkItem('Main bearings'), mkItem('End play')];
  s.items = [a, mkItem('Torque the head')];
  start.sections = [s];
  start.pdfs = [{ id: 'm1', name: 'Manual' }];
  // The app keeps its own live copy: read the results from there.
  const d = () => app.doc!;
  const A = () => d().sections[0].items[0];

  beforeAll(async () => {
    app.doc = start;
    app.id = 'x';
    app.editing = true;
    app.sel = null;
    app.pdfFor = { pdf: 'm1', page: 1, n: 0 };
    mount(PdfScreen, { target: document.body });
    await settle();
  });

  it('lists every page under the PDF\'s own chapters, with words from the page', () => {
    expect(document.querySelectorAll('[data-p]').length).toBe(9);
    expect([...document.querySelectorAll('.grp .gt')].map((g) => g.textContent)).toEqual(['Teardown', 'Torque']);
    expect(row(3).textContent).toContain('Chapter page 3 heading');
    expect(document.querySelector('.idx')?.textContent).toBe('Indexed');
  });

  it('names a page', async () => {
    row(8).click();
    await settle();
    type(document.querySelector('.nm') as HTMLInputElement, 'Torque table');
    await settle();
    btn('Name').click();
    await settle();
    expect(d().pdfs[0].marks).toEqual([{ p: 8, t: 'Torque table' }]);
    expect(row(8).textContent).toContain('Torque table');
  });

  it('adds a page to a step: Add to step, then click the step', async () => {
    app.pdfBig = true;
    row(3).click();
    await settle();
    const head = document.querySelector('[data-page="3"]')!;
    (head.querySelector('.btn.accent') as HTMLElement).click();
    await settle();
    expect(app.pickPage).toEqual({ pdf: 'm1', page: 3 });
    expect(app.pdfBig).toBe(false);
    app.rowClick(A().id, new MouseEvent('click'));
    expect(A().page).toBe('3');
    expect(A().pdf).toBe('m1');
    expect(app.pickPage).toBeNull();
    expect(app.sel).toBe(A().id);
    expect(app.tab).toBe('pdf');

    // A second page: the step keeps both.
    app.pdfBig = true;
    await settle();
    press('ArrowRight'); press('ArrowRight');
    await settle();
    press('a');
    await settle();
    app.rowClick(A().id, new MouseEvent('click'));
    expect(A().page).toBe('3, 5');
    await settle();
    expect(row(5).querySelector('.ln')?.textContent).toBe('1');
    expect([...document.querySelector('[data-page="3"]')!.querySelectorAll('.chip')].map((c) => c.textContent)).toEqual(['Fit the crank']);
  });

  it('removes a page from a step', () => {
    app.removePageFrom(A().id, 3);
    expect(A().page).toBe('5');
  });

  it('searches page numbers, page names and words', async () => {
    type(document.querySelector('.find input') as HTMLInputElement, '7');
    await wait(300);
    await settle();
    expect(btn('p.7').textContent).toContain('Go to page 7');
    type(document.querySelector('.find input') as HTMLInputElement, 'torque');
    await wait(300);
    await settle();
    const res = [...document.querySelectorAll('.res')].map((r) => r.textContent?.replace(/\s+/g, ' ').trim());
    expect(res[0]).toContain('Page name');
    expect(res[0]).toContain('Torque table');
    btn('Page name').click();
    await settle();
    expect(document.querySelector('.pg')).toHaveProperty('value', '8');
  });


  it('steps through each match, one word at a time', async () => {
    type(document.querySelector('.find input') as HTMLInputElement, 'bolts');
    await wait(300);
    await settle();
    expect(document.querySelector('.hits')?.textContent).toContain('– of 9');
    const box = document.querySelector('.find input') as HTMLInputElement;
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(document.querySelector('.hits')?.textContent).toContain('2 of 9');
    expect(document.querySelector('.res.cur')?.textContent).toContain('p.2');
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));
    await settle();
    expect(document.querySelector('.hits')?.textContent).toContain('1 of 9');
    type(box, '');
    await wait(300);
    await settle();
  });

  it('adds your own chapters, which replace the PDF\'s, and colours a page row', async () => {
    row(4).click();
    await settle();
    btn('Options').click();
    await settle();
    btn('Add chapter at page 4').click();
    await settle();
    app.ask!.resolve('cylinder head');
    await settle();
    expect(d().pdfs[0].ch).toEqual([{ p: 4, t: 'cylinder head' }]);
    expect([...document.querySelectorAll('.grp .gt')].map((g) => g.textContent)).toEqual(['Chapter 1: Cylinder Head']);
    // The PDF's own bookmarks now show as names on their pages.
    expect(row(3).textContent).toContain('Teardown');
    btn('Options').click();
    await settle();
    (document.querySelector('.cdot[aria-label="Red"]') as HTMLButtonElement).click();
    await settle();
    expect(d().pdfs[0].rc).toEqual([{ p: 4, c: '#e5484d' }]);
    expect(row(4).classList.contains('colored')).toBe(true);
  });

});
