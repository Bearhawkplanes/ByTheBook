// Keyboard shortcuts the person can change (Menu > Shortcuts…). Saved on this computer.

export type Action = { id: string; t: string; def: string; group: string };

export const ACTIONS: Action[] = [
  { id: 'save', t: 'Save now', def: 'Ctrl+S', group: 'Checklist' },
  { id: 'undo', t: 'Undo (building the checklist)', def: 'Ctrl+Z', group: 'Checklist' },
  { id: 'redo', t: 'Redo', def: 'Ctrl+Shift+Z', group: 'Checklist' },
  { id: 'redo2', t: 'Redo (second key)', def: 'Ctrl+Y', group: 'Checklist' },
  { id: 'edit', t: 'Edit mode on / off', def: 'Ctrl+E', group: 'Checklist' },
  { id: 'search', t: 'Search the checklist', def: 'Ctrl+F', group: 'Checklist' },
  { id: 'check', t: 'Check / uncheck the selected line', def: 'Space', group: 'Checklist' },
  { id: 'fold', t: 'Open / close the selected main item', def: '', group: 'Checklist' },
  { id: 'addsec', t: 'New section (after the current one)', def: 'Ctrl+B', group: 'Building' },
  { id: 'additem', t: 'New main item', def: 'Ctrl+N', group: 'Building' },
  { id: 'addstep', t: 'New step', def: 'Ctrl+M', group: 'Building' },
  { id: 'rename', t: 'Rename the selected line', def: 'R', group: 'Building' },
  { id: 'selall', t: 'Select every line (Edit mode)', def: 'Ctrl+A', group: 'Building' },
  { id: 'addImg', t: 'Add pictures to the selected line', def: '', group: 'Building' },
  { id: 'addWp', t: 'Add work photos to the selected line', def: '', group: 'Building' },
  { id: 'tabDetails', t: 'Show the Details tab', def: '', group: 'Right side' },
  { id: 'tabImages', t: 'Show the Pictures tab', def: '', group: 'Right side' },
  { id: 'tabPdf', t: 'Show the PDF tab', def: '', group: 'Right side' },
  { id: 'tabPhotos', t: 'Show the Work photos tab', def: '', group: 'Right side' },
  { id: 'nextTab', t: 'Next tab on the right', def: '', group: 'Right side' },
  { id: 'prevTab', t: 'Previous tab on the right', def: '', group: 'Right side' },
  { id: 'hideMarks', t: 'Hide / show drawings on pictures', def: '', group: 'Right side' },
  { id: 'pdf', t: 'Open the PDF screen', def: '', group: 'Screens' },
  { id: 'video', t: 'Open the video player', def: '', group: 'Screens' },
  { id: 'gallery', t: 'Open the work photos page', def: '', group: 'Screens' },
  { id: 'log', t: 'Activity log', def: '', group: 'Screens' },
  { id: 'export', t: 'Print or export', def: 'Ctrl+P', group: 'Screens' },
  { id: 'settings', t: 'Settings', def: '', group: 'Screens' },
  { id: 'menu', t: 'Open the menu', def: '', group: 'Screens' },
  { id: 'home', t: 'Back to all checklists', def: '', group: 'Screens' },
  ...Array.from({ length: 10 }, (_, i) => ({ id: `sec${i + 1}`, t: `Go to section ${i + 1}`, def: '', group: 'Sections' })),
];

/** Keys that always do the same thing (listed in the Shortcuts window, cannot be given to an action). */
export const FIXED: [string, string][] = [
  ['Tab', 'Switch between the checklist and the right-hand side (an orange line marks the active one)'],
  ['↑ / ↓', 'Checklist side: previous / next line. Right side: previous / next tab'],
  ['Shift+↑ / Shift+↓', 'Previous / next section'],
  ['Ctrl+↑ / Ctrl+↓', 'Previous / next main item'],
  ['← / →', 'Previous / next picture (Pictures tab), otherwise close / open the main item'],
  ['Delete', 'Delete the selected lines (Edit mode)'],
  ['Enter', 'While typing a line: start the next one'],
  ['Esc', 'Leave the box you are typing in, or close the window on top'],
  ['Ctrl + / Ctrl − / Ctrl+0', 'Everything bigger / smaller / normal size'],
];
const RESERVED = new Set(['Tab', 'Shift+Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Shift+ArrowUp', 'Shift+ArrowDown', 'Ctrl+ArrowUp', 'Ctrl+ArrowDown',
  'Delete', 'Enter', 'Escape', 'Ctrl+=', 'Ctrl+-', 'Ctrl+0', 'Ctrl++', 'Ctrl+Shift+=', 'Ctrl+Shift++']);

/** The name of the keys pressed, like "Ctrl+Shift+S". Letters and digits by key position, so Shift+1 is "Shift+1". */
export function comboOf(e: KeyboardEvent): string {
  const c = e.code ?? '';
  const k = /^Key[A-Z]$/.test(c) ? c.slice(3) : /^Digit\d$/.test(c) ? c.slice(5) : /^Numpad\d$/.test(c) ? 'Num' + c.slice(6)
    : e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', k].filter(Boolean).join('+');
}

const load = (): Record<string, string> => {
  try { return JSON.parse(localStorage.getItem('btb.keys') ?? '{}') ?? {}; } catch { return {}; }
};

class Keys {
  mine = $state<Record<string, string>>(load());
  rec = $state<string | null>(null); // the action waiting for its new keys (Shortcuts list)
  keyOf(id: string): string {
    if (Object.prototype.hasOwnProperty.call(this.mine, id)) return this.mine[id];
    return ACTIONS.find((a) => a.id === id)?.def ?? '';
  }
  /** The action for these keys, if any. */
  find(combo: string): Action | undefined {
    return ACTIONS.find((a) => this.keyOf(a.id) === combo);
  }
  /** Gives `combo` to action `id` (taking it from any other action). Returns the action it was taken from. */
  set(id: string, combo: string): Action | undefined | 'reserved' {
    if (combo && RESERVED.has(combo)) return 'reserved';
    const other = combo ? ACTIONS.find((a) => a.id !== id && this.keyOf(a.id) === combo) : undefined;
    const next = { ...this.mine, [id]: combo };
    if (other) next[other.id] = '';
    this.mine = next;
    this.save();
    return other;
  }
  reset() { this.mine = {}; this.save(); }
  private save() { localStorage.setItem('btb.keys', JSON.stringify(this.mine)); }
}
export const keys = new Keys();

/** Shown in the app: "Ctrl+S", or "" when the action has no key. */
export const keyText = (id: string) => keys.keyOf(id);
