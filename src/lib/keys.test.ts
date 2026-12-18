// Changeable shortcuts and the people list.
import { describe, it, expect, beforeEach, vi } from 'vitest';
vi.mock('./api', () => ({ api: {}, mediaUrl: (id: string) => `media://${id}` }));
import { keys, comboOf } from './keys.svelte';
import { app } from './app.svelte';

const ev = (code: string, key: string, mods: Partial<KeyboardEvent> = {}) => new KeyboardEvent('keydown', { code, key, ...mods });

describe('shortcuts', () => {
  beforeEach(() => keys.reset());
  it('names keys by position', () => {
    expect(comboOf(ev('KeyS', 's', { ctrlKey: true }))).toBe('Ctrl+S');
    expect(comboOf(ev('Digit1', '!', { shiftKey: true }))).toBe('Shift+1');
    expect(comboOf(ev('Space', ' '))).toBe('Space');
    expect(comboOf(ev('KeyZ', 'Z', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+Z');
  });
  it('starts with the usual keys, and a key moves from one action to another', () => {
    expect(keys.find('Ctrl+S')?.id).toBe('save');
    expect(keys.find('Ctrl+B')?.id).toBe('addsec');
    const was = keys.set('pdf', 'Ctrl+B');
    expect(was && was !== 'reserved' && was.id).toBe('addsec');
    expect(keys.find('Ctrl+B')?.id).toBe('pdf');
    expect(keys.keyOf('addsec')).toBe('');
    expect(JSON.parse(localStorage.getItem('btb.keys')!).pdf).toBe('Ctrl+B');
  });
  it('keeps the arrows and Delete', () => {
    expect(keys.set('pdf', 'ArrowDown')).toBe('reserved');
    expect(keys.keyOf('pdf')).toBe('');
  });
  it('resets', () => {
    keys.set('save', '');
    expect(keys.find('Ctrl+S')).toBeUndefined();
    keys.reset();
    expect(keys.find('Ctrl+S')?.id).toBe('save');
  });
});

describe('people', () => {
  it('remembers everyone who worked here, once each', () => {
    app.setPeople([]);
    app.setWho('Sam');
    app.setWho('Alex');
    app.setWho('sam');
    expect(app.people).toEqual(['Sam', 'Alex']);
    expect(app.who).toBe('Sam');
    expect(JSON.parse(localStorage.getItem('btb.people')!)).toEqual(['Sam', 'Alex']);
  });
});
