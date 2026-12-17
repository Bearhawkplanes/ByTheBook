// The PDF screen, opened in a pretend browser with a pretend 9-page manual: naming pages, searching and linking pages to steps.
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
  const B = () => d().sections[0].items[1];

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

  it('links pages to steps, one after another', async () => {
    btn('Start at the first step').click();
    await settle();
    expect(app.sel).toBe(A().id);
    row(3).click();
    await settle();
    btn('Link page 3').click();
    await settle();
    expect(A().page).toBe('3');
    expect(A().pdf).toBe('m1');
    expect(app.sel).toBe(A().steps[0].id); // went on to the next step, page stayed
    expect(document.querySelector('.pg')).toHaveProperty('value', '3');

    row(4).click();
    await settle();
    press('l');
    await settle();
    expect(A().steps[0].page).toBe('4');
    expect(app.sel).toBe(A().steps[1].id);

    // Stretch the main item over pages 3-5.
    app.sel = A().id;
    row(5).click();
    await settle();
    btn('Add page 5').click();
    await settle();
    expect(A().page).toBe('3-5');

    row(4).click();
    await settle();
    const here = [...document.querySelectorAll('.here .chip')].map((c) => c.textContent);
    expect(here).toEqual(['Fit the crank', 'Main bearings']);
    expect(row(4).querySelector('.ln')?.textContent).toBe('2');
  });

  it('jumps to a step\'s page when stepping to it', async () => {
    app.sel = B().id;
    press('[');
    await settle();
    expect(app.sel).toBe(A().steps[1].id);
    press('[');
    await settle();
    expect(app.sel).toBe(A().steps[0].id);
    expect(document.querySelector('.pg')).toHaveProperty('value', '4');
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

  it('does not link while not editing', async () => {
    app.editing = false;
    await settle();
    const before = B().page;
    app.sel = B().id;
    press('l');
    await settle();
    expect(B().page).toBe(before);
    expect(btn('Edit to link pages')).toBeTruthy();
  });
});
