import { describe, it, expect, vi, beforeEach } from 'vitest';
const opened: string[] = [];
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: (u: string) => { opened.push(u); return Promise.resolve(); } }));
import { isNewer, updates } from './update.svelte';

const PAGE = 'https://github.com/Bearhawkplanes/ByTheBook/releases/tag/v2.1.0';
const reply = (body: unknown, ok = true) => vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok, status: ok ? 200 : 403, json: () => Promise.resolve(body) })));

describe('update notice', () => {
  beforeEach(() => { updates.newer = null; opened.length = 0; });

  it('compares version numbers', () => {
    for (const [a, b] of [['2.0.3', '2.0.2'], ['v2.0.10', '2.0.9'], ['2.1.0', '2.0.99'], ['3.0.0', '2.9.9']]) {
      expect(isNewer(a, b)).toBe(true);
      expect(isNewer(b, a)).toBe(false);
    }
    expect(isNewer('2.0.2', 'v2.0.2')).toBe(false);
    for (const odd of ['', 'latest', '2.1', '3.0.0-beta']) expect(isNewer(odd, '2.0.2')).toBe(false);
  });
  it('shows a newer release and opens its own page', async () => {
    reply({ tag_name: 'v2.1.0', html_url: PAGE });
    await updates.check('2.0.2');
    expect(updates.newer).toEqual({ version: '2.1.0', url: PAGE });
    await updates.open();
    expect(opened).toEqual([PAGE]);
  });
  it('never opens a page that is not this app\'s', async () => {
    reply({ tag_name: 'v2.1.0', html_url: 'https://example.com/x' });
    await updates.check('2.0.2');
    expect(updates.newer?.url).toBe('https://github.com/Bearhawkplanes/ByTheBook/releases/latest');
  });
  it('says nothing when up to date, with an older release, or without internet', async () => {
    for (const tag of ['v2.0.2', '1.1.1']) { reply({ tag_name: tag, html_url: PAGE }); await updates.check('2.0.2'); expect(updates.newer).toBeNull(); expect(updates.state).toBe('latest'); }
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
    await updates.check('2.0.2');
    expect(updates.newer).toBeNull();
    expect(updates.state).toBe('offline');
    reply({}, false);
    await updates.check('2.0.2');
    expect(updates.state).toBe('offline');
  });
  it('does not look when turned off', () => {
    updates.setOn(false);
    const f = vi.fn(); vi.stubGlobal('fetch', f);
    updates.start()();
    expect(f).not.toHaveBeenCalled();
    expect(localStorage.getItem('btb.updates')).toBe('0');
  });
});
