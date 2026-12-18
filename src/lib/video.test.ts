// Videos: times, sizes, where clips play from, the step picker and "Call to timestamps".
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { mount, tick, flushSync, unmount } from 'svelte';

vi.mock('./api', () => {
  const api = new Proxy({}, { get: () => () => Promise.resolve(undefined) });
  return { api, mediaUrl: (id: string) => `media://${id}`, fileUrl: (p: string) => `vfile://${encodeURIComponent(p)}` };
});
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: () => ({ setZoom: () => Promise.resolve() }) }));

import { fmtT, parseT, sizeFor, QUALITIES, clipSource, isVideoPath } from './video';
import { fixDoc, usedMedia, mkDoc, mkItem, mkSection } from './model';
import { app } from './app.svelte';
import StepPicker from './StepPicker.svelte';

beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
const settle = async () => { for (let i = 0; i < 5; i++) { await tick(); await new Promise((r) => setTimeout(r, 0)); } flushSync(); };

describe('times', () => {
  it('writes and reads times', () => {
    expect(fmtT(83.46)).toBe('1:23.5');
    expect(fmtT(3723)).toBe('1:02:03.0');
    expect(fmtT(-1)).toBe('0:00.0');
    expect(parseT('1:23.5')).toBe(83.5);
    expect(parseT('1:02:03')).toBe(3723);
    expect(parseT('83')).toBe(83);
    expect(parseT('0:33.0')).toBe(33);
    expect(parseT('1:75')).toBeNull();
    expect(parseT('abc')).toBeNull();
  });
  it('knows video files', () => {
    expect(isVideoPath('C:/a/GoPro.MOV')).toBe(true);
    expect(isVideoPath('C:/a/b.png')).toBe(false);
  });
});

describe('clip sizes', () => {
  it('never makes a clip bigger than the video', () => {
    const [native, medium, low] = QUALITIES;
    expect(sizeFor(native, 1920, 1080)).toEqual({ w: 1920, h: 1080 });
    expect(sizeFor(medium, 1920, 1080)).toEqual({ w: 1280, h: 720 });
    expect(sizeFor(low, 1920, 1080)).toEqual({ w: 854, h: 480 });
    expect(sizeFor(medium, 640, 360)).toEqual({ w: 640, h: 360 });
  });
});

describe('videos in the checklist file', () => {
  const d = fixDoc({
    videos: [{ id: 'v1', name: 'gopro', size: 100, path: 'D:/clips/gopro.mp4' }, { id: 'v2', name: 'in file', size: 5 }, { name: 'no id' }],
    sections: [{ title: 'S', items: [{ text: 'A', media: [
      { id: 'c1', name: 'called', kind: 'video', vid: 'v1', t0: 33, t1: '52.5' },
      { id: 'm9', name: 'installed', kind: 'video' },
      { id: 'c2', name: 'orphan', kind: 'video', vid: 'gone', t0: 1, t1: 2 },
    ] }] }],
  });
  it('keeps videos and clips', () => {
    expect(d.videos.map((v) => v.id)).toEqual(['v1', 'v2']);
    const [called, installed] = d.sections[0].items[0].media;
    expect(called).toMatchObject({ kind: 'video', vid: 'v1', t0: 33, t1: 52.5 });
    expect(installed.kind).toBe('video');
    expect(installed.vid).toBeUndefined();
  });
  it('plays clips from the right place', () => {
    const [called, installed, orphan] = d.sections[0].items[0].media;
    expect(clipSource(d, called)).toEqual({ url: 'vfile://D%3A%2Fclips%2Fgopro.mp4', t0: 33, t1: 52.5 });
    expect(clipSource(d, installed).url).toBe('media://m9');
    expect(clipSource(d, orphan).missing).toBe(true);
  });
  it('keeps copied videos and installed clips in the file, not linked ones', () => {
    const used = usedMedia(d);
    expect(used).toContain('v2');
    expect(used).toContain('m9');
    expect(used).not.toContain('v1');
    expect(used).not.toContain('c1');
  });
});

describe('step picker', () => {
  it('picks a step with Assign here, and by keys', async () => {
    const doc = mkDoc('Engine');
    const s = mkSection('Prep');
    const a = mkItem('Required tools', { steps: [mkItem('Torque wrench'), mkItem('Feeler gauge set')] });
    s.items.push(a);
    doc.sections.push(s, mkSection('Final inspection'));
    app.doc = doc;
    const picks: string[] = [];
    let closed = 0;
    const c = mount(StepPicker, { target: document.body, props: { title: 'Pick', start: null, onpick: (id: string) => picks.push(id), onclose: () => closed++ } });
    await settle();
    expect([...document.querySelectorAll('.tabs button')].map((b) => b.textContent)).toEqual(['Prep', 'Final inspection']);
    const rows = [...document.querySelectorAll<HTMLElement>('[data-pick]')];
    expect(rows.map((r) => r.querySelector('.t')!.textContent)).toEqual(['Required tools', 'Torque wrench', 'Feeler gauge set']);
    rows[2].click();
    await settle();
    (document.querySelector('.go') as HTMLButtonElement).click();
    expect(picks).toEqual([app.doc!.sections[0].items[0].steps[1].id]);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(picks[1]).toBe(app.doc!.sections[0].items[0].steps[0].id);
    // Search narrows the list.
    const q = document.querySelector('.search') as HTMLInputElement;
    q.value = 'feeler';
    q.dispatchEvent(new Event('input'));
    await settle();
    expect(document.querySelectorAll('[data-pick]').length).toBe(1);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closed).toBe(1);
    unmount(c);
  });
});
