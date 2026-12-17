// Light / dark mode and the colours a person changed in Settings. Saved on this computer.
export type Mode = 'light' | 'dark' | 'system';
export type Scheme = 'light' | 'dark';

export const COLORS = [
  { k: 'paper', t: 'Background', d: 'Behind everything, and the right-hand panel' },
  { k: 'sheet', t: 'Lists and boxes', d: 'The checklist, text boxes and pop-ups' },
  { k: 'ink', t: 'Text', d: 'Also sets lines, borders and grey text' },
  { k: 'bar', t: 'Top bar and sidebar', d: 'Its text turns light or dark to stay readable' },
  { k: 'accent', t: 'Accent', d: 'Selected row, active tab, focus' },
  { k: 'go', t: 'Done', d: 'Check marks, progress, sign-offs' },
  { k: 'stop', t: 'Delete and warnings', d: '' },
] as const;
export type ColorKey = (typeof COLORS)[number]['k'];

export const DEFAULTS: Record<Scheme, Record<ColorKey, string>> = {
  light: { paper: '#f2f0eb', sheet: '#ffffff', ink: '#17191c', bar: '#1c2026', accent: '#b6470f', go: '#2b7448', stop: '#b0261b' },
  dark: { paper: '#141619', sheet: '#1b1e22', ink: '#e6e4df', bar: '#0d0f11', accent: '#e07a44', go: '#55ad79', stop: '#ec6a5a' },
};

const KEY = 'btb.theme';
type Saved = { mode: Mode; custom: Record<Scheme, Partial<Record<ColorKey, string>>> };

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '');
    return { mode: s.mode ?? 'dark', custom: { light: s.custom?.light ?? {}, dark: s.custom?.dark ?? {} } };
  } catch { return { mode: 'dark', custom: { light: {}, dark: {} } }; }
}

/** Light or dark text for a background colour. */
function onColor(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.32 ? '#17191c' : '#eeece7';
}

class Theme {
  mode = $state<Mode>('dark');
  custom = $state<Saved['custom']>({ light: {}, dark: {} });
  osDark = $state(false);

  constructor() {
    const s = load();
    this.mode = s.mode;
    this.custom = s.custom;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    this.osDark = mq.matches;
    mq.addEventListener('change', (e) => { this.osDark = e.matches; this.apply(); });
    this.apply();
  }

  get scheme(): Scheme { return this.mode === 'system' ? (this.osDark ? 'dark' : 'light') : this.mode; }

  color(s: Scheme, k: ColorKey) { return this.custom[s][k] ?? DEFAULTS[s][k]; }
  changed(s: Scheme) { return Object.keys(this.custom[s]).length > 0; }

  setMode(m: Mode) { this.mode = m; this.save(); }
  set(s: Scheme, k: ColorKey, v: string) {
    if (!/^#[0-9a-f]{6}$/i.test(v)) return;
    if (v.toLowerCase() === DEFAULTS[s][k]) delete this.custom[s][k];
    else this.custom[s][k] = v.toLowerCase();
    this.save();
  }
  reset(s: Scheme, k?: ColorKey) {
    if (k) delete this.custom[s][k];
    else this.custom[s] = {};
    this.save();
  }

  private save() {
    localStorage.setItem(KEY, JSON.stringify({ mode: this.mode, custom: $state.snapshot(this.custom) }));
    this.apply();
  }

  apply() {
    const root = document.documentElement;
    const s = this.scheme;
    root.dataset.theme = s;
    for (const { k } of COLORS) {
      const v = this.custom[s][k];
      if (v) root.style.setProperty(`--${k}`, v);
      else root.style.removeProperty(`--${k}`);
    }
    const bar = this.custom[s].bar;
    if (bar) root.style.setProperty('--bar-ink', onColor(bar));
    else root.style.removeProperty('--bar-ink');
  }
}

export const theme = new Theme();
