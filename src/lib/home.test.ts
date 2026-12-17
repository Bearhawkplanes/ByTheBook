// The main menu, opened in a pretend browser: Open on the selected row, its ⋯ menu, and folders only in the sidebar.
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { mount, tick, flushSync } from 'svelte';

vi.mock('./api', () => {
  const api = new Proxy({}, { get: () => () => Promise.resolve(undefined) });
  return { api, mediaUrl: (id: string) => `media://${id}` };
});
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: () => ({ setZoom: () => Promise.resolve() }) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: () => Promise.resolve(null), save: () => Promise.resolve(null) }));

import { app } from './app.svelte';
import Home from './Home.svelte';

const settle = async () => { for (let i = 0; i < 5; i++) await tick(); flushSync(); };
const sum = (id: string, name: string) => ({ id, name, done: 1, total: 4, updated: Date.now(), size: 20000 });

describe('main menu', () => {
  beforeAll(async () => {
    app.list = [sum('a', 'Engine A'), sum('b', 'Engine B')];
    app.folders = { f: [{ id: 'f1', name: 'Hangar 2', parent: null }], m: { b: 'f1' } };
    app.folder = null;
    app.homePick = [];
    mount(Home, { target: document.body });
    await settle();
  });

  it('keeps folders in the sidebar only', () => {
    expect(document.querySelector('aside')?.textContent).toContain('Hangar 2');
    const rows = [...document.querySelectorAll('.table .tr')].map((r) => r.querySelector('.nm')?.textContent);
    expect(rows).toEqual(['Engine A', 'Engine B']);
  });

  it('shows Open and ⋯ on the selected checklist only', async () => {
    expect(document.querySelector('.openbtn')).toBeNull();
    (document.querySelector('[data-id="b"]') as HTMLElement).click();
    await settle();
    const row = document.querySelector('[data-id="b"]')!;
    expect(row.querySelector('.openbtn')?.textContent).toBe('Open');
    expect(document.querySelectorAll('.openbtn').length).toBe(1);

    (row.querySelector('.morebtn') as HTMLElement).click();
    await settle();
    const items = [...document.querySelectorAll('.more button')].map((b) => b.textContent?.trim());
    expect(items).toContain('Backups');
    expect(items.some((t) => t?.startsWith('Delete'))).toBe(true);
    (document.querySelectorAll('.more button')[0] as HTMLElement).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle();
    expect(document.querySelector('.more')).toBeNull();
  });

  it('shows a small bar when several are selected', async () => {
    app.homePick = ['a', 'b'];
    await settle();
    expect(document.querySelector('.multi')?.textContent).toContain('2 checklists selected');
    expect(document.querySelector('.openbtn')).toBeNull();
  });
});
