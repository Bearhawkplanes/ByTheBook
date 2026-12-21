// App state and every action that changes a checklist. Components read `app` and call its methods.
import { tick } from 'svelte';
import { open as pick } from './pick';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { VIDEO_EXT, isVideoPath } from './video';
import { docJsonSoft, undoJson } from './serial';
import { api, type Summary, type LogEntry, type Folders, type Folder } from './api';
import { type Doc, type Item, type Section, type WorkPhoto, type Issue, uid, mkItem, mkSection, mkParts, lineNo, mkDoc, fixDoc, progress, usedMedia, clearProgress, complete, pageList, addPage, removePage, pdfOf } from './model';

import type { PrintOpts } from './printdoc';
export type { PrintOpts };
export type Tab = 'details' | 'images' | 'pdf' | 'photos';
export type PhotoRef = { p: WorkPhoto; sec: Section; main: Item; step: Item | null };
export type Ask = {
  title: string;
  text?: string;
  input?: string; // shows a text box with this value
  options?: { v: string; t: string }[]; // with `input`: a list to pick from instead of a text box
  ok?: string;
  cancel?: string;
  alt?: string; // a third button; answers 'alt'
  danger?: boolean;
  resolve: (v: string | null) => void;
};
type Where = { sec: Section; si: number; item: Item; parent: Item | null; list: Item[]; index: number };

const SAVE_DELAY = 1200;

async function saveAs(name: string, filters: { name: string; extensions: string[] }[]): Promise<string | null> {
  const { save } = await import('./pick');
  return save({ defaultPath: name.replace(/[<>:"/\\|?*]/g, '_'), filters });
}
const UNDO_MAX = 100;
export const PHOTO_EXT = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'];
export const PIC_EXT = [...PHOTO_EXT, 'avif', 'svg'];

class AppState {
  screen = $state<'home' | 'checklist'>('home');
  list = $state<Summary[]>([]);
  homeSel = $state<string | null>(null); // the main menu's current row
  homePick = $state<string[]>([]); // every selected row (Ctrl/Shift click)
  homeQuery = $state('');
  folders = $state<Folders>({ f: [], m: {} });
  folder = $state<string | null>(null); // folder shown on the main menu; null = all checklists
  backupsFor = $state<Summary | null>(null);
  exportOpen = $state(false);
  printing = $state<PrintOpts | null>(null);
  /** The loading screen (Busy.svelte): what is happening, while something slow runs. */
  busy = $state.raw<{ title: string; detail?: string } | null>(null);
  zoom = $state(Number(localStorage.getItem('btb.zoom')) || 1);
  /** Shop-floor mode: bigger check boxes, rows and buttons, for touch screens and gloves (app.css html.shop). */
  shop = $state(localStorage.getItem('btb.shop') === '1');
  setShop(on: boolean) {
    this.shop = on;
    localStorage.setItem('btb.shop', on ? '1' : '0');
    document.documentElement.classList.toggle('shop', on);
  }
  dropHint = $state<string | null>(null);
  multi = $state<string[]>([]); // lines picked together with Ctrl/Shift click (Edit mode)
  multiSet = $derived(new Set(this.multi));
  pdfBig = $state(false); // the manual fills the window
  videoOpen = $state(false); // the video player screen
  videoAdd = $state<string | null>(null); // a video file picked on a line's Pictures tab, to add in the player
  lastClipStep = $state<string | null>(null); // the step the last clip went to (the step picker starts there)
  side = $state<'list' | 'right'>('list'); // which half the arrow keys drive (Tab switches)
  pdfAll = $state(false); // the PDF tab shows the whole PDF a page at a time (its ←/→ turn pages)
  annHidden = $state(false); // the eye: hide drawings and text on pictures (they stay saved)
  pickPage = $state<{ pdf: string; page: number } | null>(null); // "Add to step" from the PDF screen: the next line clicked gets it
  pdfQuery = $state(''); // search in the PDFs
  doc = $state<Doc | null>(null);
  id = $state<string | null>(null);
  sel = $state<string | null>(null); // selected item id
  tab = $state<Tab>('details');
  editing = $state(false);
  pdfFor = $state<{ pdf: string; page: number; n: number }>({ pdf: '', page: 1, n: 0 }); // PDF tab request
  who = $state(localStorage.getItem('btb.who') ?? '');
  ask = $state<Ask | null>(null);
  importOpen = $state(false);
  logOpen = $state(false);
  logFor = $state<{ id: string; name: string } | null>(null); // the log of a checklist that is not open (main menu)
  settingsOpen = $state(false);
  galleryOpen = $state(false);
  keysOpen = $state(false); // Menu > Shortcuts…
  peopleOpen = $state(false); // who is working: pick from the people list
  viewer = $state<{ list: PhotoRef[]; i: number } | null>(null);
  search = $state('');
  hitAt = $state(0);
  hits = $derived.by(() => this.findHits());
  hitSet = $derived(new Set(this.hits));
  canUndo = $state(false);
  canRedo = $state(false);
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private pend: string | null = null;
  private pendEl: EventTarget | null = null;
  toast = $state<{ text: string; n: number } | null>(null);
  savedAt = $state(0);
  dirty = false;
  /** Why the last save failed; empty while saving works. */
  saveError = $state('');
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> = Promise.resolve();

  // ---------- small helpers ----------
  /** Runs `f` with the loading screen up. The screen is drawn before `f` starts, so it shows even if `f` blocks. */
  async withBusy<T>(title: string, detail: string | undefined, f: () => Promise<T>): Promise<T> {
    const mine = { title, detail };
    this.busy = mine;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    try { return await f(); } finally { if (this.busy === mine) this.busy = null; }
  }

  private toastN = 0;
  say(text: string) {
    const n = ++this.toastN;
    this.toast = { text, n };
    setTimeout(() => { if (this.toast?.n === n) this.toast = null; }, 3200);
  }
  fail(e: unknown) { console.error(e); this.say(String(e)); }

  prompt(title: string, input = '', ok = 'OK', text?: string): Promise<string | null> {
    return new Promise((resolve) => { this.ask = { title, input, ok, text, resolve }; });
  }
  /** Pick one of `options`: its value, or null when cancelled. */
  pick(title: string, options: { v: string; t: string }[], ok = 'OK', text?: string): Promise<string | null> {
    return new Promise((resolve) => { this.ask = { title, input: options[0]?.v ?? '', options, ok, text, resolve }; });
  }
  confirm(title: string, text?: string, ok = 'OK', danger = false): Promise<boolean> {
    return new Promise((resolve) => { this.ask = { title, text, ok, danger, resolve: (v) => resolve(v !== null) }; });
  }

  /** A question with three answers: 'ok', 'alt' or null (cancelled). */
  choose(title: string, text: string, ok: string, alt: string, cancel = 'Cancel'): Promise<'ok' | 'alt' | null> {
    return new Promise((resolve) => {
      this.ask = { title, text, ok, alt, cancel, resolve: (v) => resolve(v === 'alt' ? 'alt' : v === null ? null : 'ok') };
    });
  }

  async name(): Promise<string | null> {
    if (this.who) return this.who;
    const n = (await this.prompt('Your name', '', 'Save', 'Check-offs and sign-offs are recorded under this name.'))?.trim();
    if (!n) return null;
    this.setWho(n);
    return n;
  }
  changeWho() { this.peopleOpen = true; }
  /** Everyone who works on this computer (names only, no PINs yet). */
  people = $state<string[]>((() => { try { const p = JSON.parse(localStorage.getItem('btb.people') ?? '[]'); return Array.isArray(p) ? p.filter((x) => typeof x === 'string' && x) : []; } catch { return []; } })());
  setWho(n: string) {
    n = this.people.find((p) => p.toLowerCase() === n.toLowerCase()) ?? n; // the spelling already on the list
    this.who = n;
    localStorage.setItem('btb.who', n);
    if (n && !this.people.some((p) => p.toLowerCase() === n.toLowerCase())) this.setPeople([...this.people, n]);
  }
  setPeople(list: string[]) {
    this.people = list;
    localStorage.setItem('btb.people', JSON.stringify(list));
  }

  // ---------- main menu ----------
  async refresh() {
    try {
      const [l, f] = await Promise.all([api.list(), api.folders()]);
      this.list = l;
      this.folders = f;
      if (this.folder && !f.f.some((x) => x.id === this.folder)) this.folder = null;
      const ids = new Set(l.map((x) => x.id));
      this.homePick = this.homePick.filter((x) => ids.has(x));
      if (this.homeSel && !ids.has(this.homeSel)) this.homeSel = null;
    } catch (e) { this.fail(e); }
  }

  /** Rows the main menu shows: the open folder (and its sub-folders) and the search. */
  shown(): Summary[] {
    const q = this.homeQuery.trim().toLowerCase();
    const inside = this.folder ? this.folderAndBelow(this.folder) : null;
    return this.list.filter((s) => (!inside || inside.has(this.folders.m[s.id] ?? '')) && (!q || s.name.toLowerCase().includes(q)));
  }

  homeClick(id: string, e: MouseEvent | KeyboardEvent) {
    if (e.ctrlKey || e.metaKey) {
      this.homePick = this.homePick.includes(id) ? this.homePick.filter((x) => x !== id) : [...this.homePick, id];
      this.homeSel = id;
    } else if (e.shiftKey && this.homeSel) {
      const rows = this.shown().map((s) => s.id);
      const [a, b] = [rows.indexOf(this.homeSel), rows.indexOf(id)].sort((x, y) => x - y);
      if (a >= 0) this.homePick = rows.slice(a, b + 1);
    } else {
      this.homeSel = id;
      this.homePick = [id];
    }
  }

  picked(): Summary[] {
    return this.list.filter((s) => this.homePick.includes(s.id));
  }

  // ---------- folders ----------
  folderKids(parent: string | null): Folder[] {
    return this.folders.f.filter((f) => (f.parent ?? null) === parent).sort((a, b) => a.name.localeCompare(b.name));
  }
  folderPath(id: string | null): Folder[] {
    const out: Folder[] = [];
    for (let f = this.folders.f.find((x) => x.id === id); f && out.length < 50; f = this.folders.f.find((x) => x.id === f!.parent)) out.unshift(f);
    return out;
  }
  folderAndBelow(id: string): Set<string> {
    const out = new Set([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const f of this.folders.f) if (f.parent && out.has(f.parent) && !out.has(f.id)) { out.add(f.id); grew = true; }
    }
    return out;
  }
  folderName(checklist: string): string {
    return this.folderPath(this.folders.m[checklist] ?? null).map((f) => f.name).join(' / ');
  }
  private async saveFolders(f: Folders) {
    try { this.folders = await api.setFolders(f); } catch (e) { this.fail(e); }
  }
  async newFolder(parent: string | null = this.folder) {
    const where = parent ? ` inside "${this.folderPath(parent).at(-1)?.name}"` : '';
    const name = (await this.prompt(`New folder${where}`, '', 'Create'))?.trim();
    if (!name) return;
    const id = crypto.randomUUID().slice(0, 8);
    await this.saveFolders({ ...this.folders, f: [...this.folders.f, { id, name, parent }] });
    this.folder = id;
  }
  async renameFolder(id: string) {
    const f = this.folders.f.find((x) => x.id === id);
    const name = f && (await this.prompt('Rename folder', f.name, 'Rename'))?.trim();
    if (!f || !name) return;
    await this.saveFolders({ ...this.folders, f: this.folders.f.map((x) => (x.id === id ? { ...x, name } : x)) });
  }
  async deleteFolder(id: string) {
    const f = this.folders.f.find((x) => x.id === id);
    if (!f) return;
    const n = Object.values(this.folders.m).filter((v) => v === id).length;
    const up = f.parent ? `"${this.folderPath(f.parent).at(-1)?.name}"` : 'the main list';
    const ok = await this.confirm(`Delete the folder "${f.name}"?`,
      `No checklists are deleted: ${n ? `its ${n} checklist${n > 1 ? 's' : ''} and ` : ''}any folders inside it move up to ${up}.`, 'Delete folder', true);
    if (!ok) return;
    const m: Record<string, string> = {};
    for (const [k, v] of Object.entries(this.folders.m)) {
      if (v !== id) m[k] = v;
      else if (f.parent) m[k] = f.parent;
    }
    const fs = this.folders.f.filter((x) => x.id !== id).map((x) => (x.parent === id ? { ...x, parent: f.parent } : x));
    await this.saveFolders({ f: fs, m });
    if (this.folder === id) this.folder = f.parent;
  }
  async moveFolder(id: string, parent: string | null) {
    if (parent && this.folderAndBelow(id).has(parent)) { this.say('A folder cannot go inside itself.'); return; }
    await this.saveFolders({ ...this.folders, f: this.folders.f.map((x) => (x.id === id ? { ...x, parent } : x)) });
  }
  async moveTo(ids: string[], folder: string | null) {
    const m = { ...this.folders.m };
    for (const id of ids) { if (folder) m[id] = folder; else delete m[id]; }
    await this.saveFolders({ ...this.folders, m });
    const where = folder ? `"${this.folderPath(folder).at(-1)?.name}"` : 'no folder';
    this.say(ids.length > 1 ? `Moved ${ids.length} checklists to ${where}.` : `Moved to ${where}.`);
  }

  // ---------- backups, export ----------
  async exportFile(s: Summary) {
    const dest = await saveAs(`${s.name}.btb`, [{ name: 'ByTheBook checklist', extensions: ['btb'] }]);
    if (!dest) return;
    try { await api.exportCopy({ id: s.id, dest }); this.say('Copy saved.'); } catch (e) { this.fail(e); }
  }

  /** From inside a checklist: a full copy, or a blank one (nothing checked, no work photos, no log). */
  /** Lays the checklist out for paper (PrintView) and waits for its pictures. */
  async layOutForPaper(o: PrintOpts) {
    this.printing = { ...o };
    await tick();
    const imgs = [...document.querySelectorAll<HTMLImageElement>('.print-root img')];
    await Promise.all(imgs.map((i) => i.decode().catch(() => {})));
  }

  async print(o: PrintOpts) {
    await this.withBusy('Laying out for printing', this.doc?.name, () => this.layOutForPaper(o));
    window.print();
    this.printing = null;
  }

  /** Writes the print layout straight to a PDF file, no printer dialog. */
  async savePdf(o: PrintOpts) {
    if (!this.doc) return;
    const name = o.progress ? this.doc.name : `${this.doc.name} - blank`;
    const dest = await saveAs(`${name}.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
    if (!dest) return;
    try {
      await this.withBusy('Making the PDF', name, async () => {
        await this.layOutForPaper(o);
        await api.savePdf(dest, o.paper === 'A4');
      });
      this.say(`PDF saved: ${dest.split(/[\\/]/).pop()}`);
    } catch (e) { this.fail(e); }
    finally { this.printing = null; }
  }

  async exportOpenCopy(blank: boolean) {
    if (!this.doc) return;
    await this.flush();
    const name = blank ? `${this.doc.name} - blank` : this.doc.name;
    const dest = await saveAs(`${name}.btb`, [{ name: 'ByTheBook checklist', extensions: ['btb'] }]);
    if (!dest) return;
    try {
      if (blank) {
        const src = this.doc;
        await this.withBusy('Saving a blank copy', name, async () => {
          const d: Doc = JSON.parse(await docJsonSoft(src));
          clearProgress(d);
          await api.exportCopy({ dest, json: JSON.stringify(d), progress: progress(d), keep: usedMedia(d), clearLog: true });
        });
      } else await this.withBusy('Saving a copy', name, () => api.exportCopy({ dest }));
      this.say('Copy saved.');
    } catch (e) { this.fail(e); }
  }

  /** Opens .btb files as checklists and outline text files as new checklists. */
  async importFiles(paths: string[]) {
    let last: string | null = null;
    let n = 0;
    const sheets = paths.filter((p) => SHEET_EXT.test(p));
    paths = paths.filter((p) => !SHEET_EXT.test(p));
    if (sheets.length) this.sheetFrom = sheets[0];
    if (sheets.length > 1) this.say('Spreadsheets are imported one at a time.');
    for (const p of paths) {
      try {
        if (/\.btb$/i.test(p)) { last = (await api.importFile(p, this.folder)).id; n++; }
        else if (/\.(txt|md|json)$/i.test(p)) {
          const { parseOutline } = await import('./outline');
          const name = p.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, '');
          const r = parseOutline(await api.readText(p), name);
          if (!r.doc.sections.length) { this.say(`Nothing to import in ${name}.`); continue; }
          last = (await api.create(JSON.stringify(r.doc), progress(r.doc), this.folder)).id;
          n++;
        } else this.say(`Can't import ${p.split(/[\\/]/).pop()}: use a .btb, .txt, .md, .json, Excel or CSV file.`);
      } catch (e) { this.fail(e); }
    }
    await this.refresh();
    if (last) { this.homeSel = last; this.homePick = [last]; }
    if (n > 1) this.say(`Imported ${n} checklists.`);
    else if (n === 1) this.say('Imported.');
  }

  // ---------- zoom ----------
  setZoom(z: number) {
    this.zoom = Math.max(0.6, Math.min(2, Math.round(z * 10) / 10));
    localStorage.setItem('btb.zoom', String(this.zoom));
    getCurrentWebview().setZoom(this.zoom).catch((e) => console.error(e));
  }

  async createNew(doc?: Doc) {
    let d = doc;
    if (!d) {
      const name = (await this.prompt('New checklist', '', 'Create'))?.trim();
      if (!name) return;
      d = mkDoc(name);
    }
    try {
      const s = await api.create(JSON.stringify(d), progress(d), this.folder);
      await this.open(s.id, !doc || d.sections.length === 0);
    } catch (e) { this.fail(e); }
  }

  /** Makes the demo engine checklist in the current folder and opens it. */
  async createDemo() {
    try {
      const blank = mkDoc('Demo: engine build');
      const s = await api.create(JSON.stringify(blank), progress(blank), this.folder);
      await this.open(s.id);
      if (this.id !== s.id) return;
      const files = await api.addDemoMedia();
      const { demoDoc } = await import('./demo');
      this.doc = demoDoc(files, 'Demo');
      this.uclear();
      this.touch();
      await this.flush();
      // The steps already done in the demo, in the activity log too.
      const done: LogEntry[] = [];
      const line = (it: Item) => {
        if (it.done) done.push({ at: it.at, who: it.by, event: 'checked', item: it.text, detail: '' });
        if (it.sign) done.push({ at: it.sign.at, who: it.sign.by, event: 'signed off', item: it.text, detail: '' });
        for (const p of it.issues) {
          done.push({ at: p.at, who: p.by, event: 'problem reported', item: it.text, detail: p.text });
          if (p.fix) done.push({ at: p.fix.at, who: p.fix.by, event: 'problem fixed', item: it.text, detail: `${p.text}${p.fix.note ? ` → ${p.fix.note}` : ''}` });
        }
      };
      for (const sec of this.doc.sections) for (const it of sec.items) { line(it); it.steps.forEach(line); }
      done.sort((a, b) => a.at - b.at);
      if (done.length) await api.logAdd(done);
      this.say('Demo checklist added. It has a parts list at the top, estimated times, and problems (see the red flags). Delete it from the main menu when you are done.');
    } catch (e) { this.fail(e); }
  }

  async open(id: string, edit = false) {
    const s = this.list.find((x) => x.id === id);
    const big = (s?.size ?? 0) > 50e6 ? `${(s!.size / 1e9 >= 1 ? (s!.size / 1e9).toFixed(1) + ' GB' : Math.round(s!.size / 1e6) + ' MB')}` : '';
    return this.withBusy(`Opening ${s?.name ?? 'checklist'}`, s ? [s.total ? `${s.total.toLocaleString()} items` : '', big].filter(Boolean).join(' · ') || undefined : undefined,
      () => this.openNow(id, edit));
  }

  /** Opens a checklist at one line (a search result from the main menu). */
  async openAt(id: string, item: string) {
    await this.open(id);
    if (this.id === id && this.find(item)) { this.jumpTo(item); }
  }

  private async openNow(id: string, edit: boolean) {
    if (!(await this.leave(false))) return;
    try {
      const o = await api.open(id);
      const d = fixDoc(JSON.parse(o.json));
      if (o.name) d.name = o.name; // a rename on the main menu changes only this one
      // Media records carry the type; refresh it from the file in case the JSON lacks it.
      const mime = new Map(o.media.map((m) => [m.id, m.mime]));
      const walk = (i: Item) => { i.media.forEach((m) => { m.mime = mime.get(m.id) ?? m.mime; }); i.steps.forEach(walk); };
      d.sections.forEach((s) => s.items.forEach(walk));
      // Main items start unfolded, so every step shows.
      d.sections.forEach((s) => s.items.forEach((i) => { i.open = true; }));
      this.doc = d;
      this.id = o.id;
      this.sel = null;
      this.search = '';
      this.pdfQuery = '';
      this.pdfBig = false;
      this.pickPage = null;
      this.videoOpen = false;
      this.multi = [];
      this.uclear();
      this.tab = 'details';
      this.editing = edit || d.sections.length === 0;
      this.pdfFor = { pdf: d.pdfs[0]?.id ?? '', page: 1, n: 0 };
      this.screen = 'checklist';
    } catch (e) { this.fail(e); this.screen = 'home'; }
  }

  /** Saves; if that fails, asks what to do. False: stay in the checklist. */
  private async savedOrAsk(): Promise<boolean> {
    for (;;) {
      await this.flush();
      if (this.dirty) await this.flush();
      if (!this.dirty) return true;
      const busy = this.busy;
      this.busy = null;
      const a = await this.choose('Your last changes are not saved',
        `${this.saveError}\n\nIs the drive full, unplugged or write-protected? Fix that, then try again.`, 'Try again', 'Leave without saving', 'Stay here');
      if (a === null) return false;
      this.busy = busy;
      if (a === 'alt') { this.dirty = false; return true; }
    }
  }

  /** Saves and closes the open checklist. False when it stays open (it could not be saved). */
  async leave(toHome = true): Promise<boolean> {
    if (this.doc) {
      const doc = this.doc;
      // A box still being typed in hands over its text when it loses the focus.
      if (typeof document !== 'undefined') (document.activeElement as HTMLElement | null)?.blur?.();
      let go = true;
      const work = async () => {
        go = await this.savedOrAsk();
        if (!go) return;
        try { await api.close(usedMedia(doc)); } catch (e) { console.error(e); }
      };
      // Only worth a loading screen when going back to the main menu (opening another has its own).
      if (toHome && !this.busy) await this.withBusy(`Closing ${doc.name}`, 'Saving and tidying up the file', work);
      else await work();
      if (!go) return false;
      import('./pdf').then((m) => m.forget());
      this.uclear();
    }
    this.pdfBig = false;
    this.pickPage = null;
    this.videoOpen = false;
    this.doc = null;
    this.id = null;
    this.sel = null;
    if (toHome) { this.screen = 'home'; await this.refresh(); }
    return true;
  }

  async renameFile(s: Summary) {
    const name = (await this.prompt('Rename checklist', s.name, 'Rename'))?.trim();
    if (!name || name === s.name) return;
    try { const r = await api.rename(s.id, name); this.homeSel = r.id; this.homePick = [r.id]; await this.refresh(); } catch (e) { this.fail(e); }
  }

  async duplicateFile(s: Summary, freshJob: boolean) {
    const name = (await this.prompt(freshJob ? 'Start a new job from this checklist' : 'Duplicate checklist',
      `${s.name} - ${freshJob ? 'new job' : 'copy'}`, freshJob ? 'Start job' : 'Duplicate',
      freshJob ? 'A copy with every section, step, picture and PDF, and nothing checked off.' : undefined))?.trim();
    if (!name) return;
    try {
      const c = await api.duplicate(s.id, name, freshJob);
      if (freshJob) {
        await this.open(c.id);
        if (this.doc && this.id === c.id) {
          this.doc.name = name;
          clearProgress(this.doc);
          this.log('new job', '', `Started from "${s.name}"`);
          this.touch();
        }
      } else { this.homeSel = c.id; this.homePick = [c.id]; await this.refresh(); }
    } catch (e) { this.fail(e); }
  }

  async deleteFile(s: Summary | Summary[]) {
    const all = Array.isArray(s) ? s : [s];
    if (!all.length) return;
    const title = all.length > 1 ? `Delete ${all.length} checklists?` : `Delete "${all[0].name}"?`;
    if (!(await this.confirm(title, all.length > 1 ? 'They go to the Recycle Bin.' : 'It goes to the Recycle Bin.', 'Delete', true))) return;
    try {
      for (const x of all) await api.remove(x.id);
      this.homeSel = null;
      this.homePick = [];
      await this.refresh();
    } catch (e) { this.fail(e); await this.refresh(); }
  }

  // ---------- saving ----------
  /** Call after any change to the open checklist: saves a moment later. */
  touch() {
    if (!this.doc) return;
    this.dirty = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), SAVE_DELAY);
  }

  flush(): Promise<void> {
    clearTimeout(this.timer);
    if (!this.dirty || !this.doc) return this.saving;
    this.dirty = false;
    const doc = this.doc;
    // Turned into text a slice at a time (serial.ts), so saving a big checklist never freezes the screen.
    // A change made meanwhile marks it dirty again and saves once more afterwards.
    this.saving = this.saving
      .then(async () => { const json = await docJsonSoft(doc); if (this.doc === doc) await api.save(json, progress(doc)); })
      .then(() => { this.savedAt = Date.now(); this.saveError = ''; })
      .catch((e) => { this.dirty = true; this.saveError = String(e); this.fail(`Not saved: ${e}`); });
    return this.saving;
  }

  log(event: string, item: string, detail = '') {
    const e: LogEntry = { at: Date.now(), who: this.who || '', event, item, detail };
    api.logAdd([e]).catch((err) => console.error(err));
  }

  // ---------- finding items ----------
  find(id: string | null): Where | null {
    if (!this.doc || !id) return null;
    const secs = this.doc.sections;
    for (let si = 0; si < secs.length; si++) {
      const sec = secs[si];
      for (let i = 0; i < sec.items.length; i++) {
        const it = sec.items[i];
        if (it.id === id) return { sec, si, item: it, parent: null, list: sec.items, index: i };
        const j = it.steps.findIndex((s) => s.id === id);
        if (j >= 0) return { sec, si, item: it.steps[j], parent: it, list: it.steps, index: j };
      }
    }
    return null;
  }
  get selected() { return this.find(this.sel); }

  /** Rows in the order they appear: main items and the steps of open ones. */
  rowOrder(): string[] {
    const out: string[] = [];
    for (const s of this.doc?.sections ?? []) for (const it of s.items) { out.push(it.id); if (it.open) it.steps.forEach((st) => out.push(st.id)); }
    return out;
  }

  /** A click on a row: Ctrl adds or removes it, Shift picks the run from the current row (Edit mode). */
  rowClick(id: string, e: MouseEvent) {
    if (this.pickPage) {
      const { pdf, page } = this.pickPage;
      this.pickPage = null;
      this.multi = [];
      this.addPageTo(id, pdf, page);
      this.sel = id;
      this.tab = 'pdf';
      return;
    }
    if (this.editing && (e.ctrlKey || e.metaKey || e.shiftKey)) {
      e.preventDefault();
      const base = this.multi.length ? this.multi : this.sel ? [this.sel] : [];
      if (e.shiftKey && this.sel) {
        const rows = this.rowOrder();
        const [a, b] = [rows.indexOf(this.sel), rows.indexOf(id)].sort((x, y) => x - y);
        if (a >= 0 && b >= 0) this.multi = rows.slice(a, b + 1);
        this.sel = id;
        return;
      }
      this.multi = base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
      this.sel = id;
      return;
    }
    if (this.multi.length) this.multi = [];
    this.select(id);
  }

  async removeMany(ids: string[]) {
    const all = ids.map((id) => this.find(id)).filter((w): w is Where => !!w);
    // A step goes with its main item anyway.
    const mains = new Set(all.filter((w) => !w.parent).map((w) => w.item.id));
    const del = all.filter((w) => !w.parent || !mains.has(w.parent.id));
    if (!del.length) return;
    const steps = del.filter((w) => !w.parent).reduce((n, w) => n + w.item.steps.length, 0);
    if (!(await this.confirm(`Delete ${del.length} line${del.length > 1 ? 's' : ''}?`,
      steps ? `${steps} steps under them go too. Ctrl+Z brings them back.` : 'Ctrl+Z brings them back.', 'Delete', true))) return;
    this.umark();
    for (const w of del) {
      const live = this.find(w.item.id);
      if (!live) continue;
      live.list.splice(live.index, 1);
      if (live.parent) this.syncMain(live.parent);
    }
    this.multi = [];
    if (this.sel && !this.find(this.sel)) this.sel = null;
    this.touch();
  }

  /** Lines (main items and steps) with no PDF of their own and none from their main item. */
  linesWithoutPdf(): string[] {
    const out: string[] = [];
    for (const s of this.doc?.sections ?? []) for (const it of s.items) {
      if (!it.pdf) out.push(it.id);
      for (const st of it.steps) if (!st.pdf && !it.pdf) out.push(st.id);
    }
    return out;
  }
  async pdfForUnlinked() {
    const pdfs = this.doc?.pdfs ?? [];
    const ids = this.linesWithoutPdf();
    if (!pdfs.length) { this.say('Add a PDF first.'); return; }
    if (!ids.length) { this.say('Every line already has a PDF.'); return; }
    const v = await this.pick('Set PDF for lines without one', pdfs.map((p) => ({ v: p.id, t: p.name })), 'Set',
      `${ids.length} ${ids.length === 1 ? 'line has' : 'lines have'} no PDF yet. Lines that have one keep it.`);
    if (!v) return;
    this.setMany(ids, (it) => { it.pdf = v; it.pdfn = ''; });
    this.say(`PDF set on ${ids.length} ${ids.length === 1 ? 'line' : 'lines'}. Ctrl+Z takes it back.`);
  }

  /** Sets a field on every picked line. */
  setMany(ids: string[], f: (it: Item) => void) {
    this.umark();
    for (const id of ids) { const w = this.find(id); if (w) f(w.item); }
    this.touch();
  }

  select(id: string | null) {
    this.sel = id;
    const w = this.find(id);
    if (w && this.tab === 'pdf') this.showPdfOf(w.item, w.parent);
  }

  /** Adds PDF page `n` to a line's pages. A line points into one PDF: pages from another PDF replace its old ones. */
  addPageTo(id: string, pdf: string, n: number) {
    const w = this.find(id);
    if (!w || !this.doc || !pdf || !n) return;
    const it = w.item;
    const had = pageList(it.page).length ? pdfOf(this.doc, it, w.parent) : pdf;
    const name = this.doc.pdfs.find((p) => p.id === pdf)?.name ?? 'the PDF';
    this.umark();
    it.page = had === pdf ? addPage(it.page, n) : String(n);
    it.pdf = pdf;
    it.pdfn = '';
    this.touch();
    this.say(had === pdf ? `Page ${n} added to “${it.text || 'this line'}”.` : `“${it.text || 'This line'}” now points to page ${n} of ${name} (its pages from the other PDF were replaced).`);
  }

  removePageFrom(id: string, n: number) {
    const w = this.find(id);
    if (!w) return;
    this.umark();
    w.item.page = removePage(w.item.page, n);
    this.touch();
  }

  /** Point the PDF tab at an item's ref. page (steps fall back to their main item's). */
  showPdfOf(item: Item, parent: Item | null) {
    if (!this.doc) return;
    const page = item.page || parent?.page || '';
    const pdf = item.pdf || parent?.pdf || this.doc.pdfs[0]?.id || '';
    const n = parseInt(/\d+/.exec(page)?.[0] ?? '', 10);
    if (pdf && n) this.pdfFor = { pdf, page: n, n: this.pdfFor.n + 1 };
    else if (pdf && pdf !== this.pdfFor.pdf) this.pdfFor = { pdf, page: 1, n: this.pdfFor.n + 1 };
  }

  /** Focus the text box of a row (or section) once it is on screen. */
  focusLater(id: string) {
    tick().then(() => {
      const el = document.querySelector<HTMLInputElement>(`[data-input="${id}"]`);
      el?.focus();
      el?.scrollIntoView({ block: 'nearest' });
    });
  }

  // ---------- building ----------
  addSection(after?: number) {
    if (!this.doc) return;
    this.umark();
    const s = mkSection('');
    const at = after == null ? this.doc.sections.length : after + 1;
    this.doc.sections.splice(at, 0, s);
    this.touch();
    return s;
  }

  /** Adds the parts list at the very top (one per checklist), with a first empty part. */
  addParts() {
    if (!this.doc) return;
    const had = this.doc.sections.find((x) => x.kind === 'parts');
    if (had) { had.shut = false; return had.items[0] ?? null; }
    this.umark();
    const s = mkParts();
    const it = mkItem('');
    s.items.push(it);
    this.doc.sections.unshift(s);
    this.sel = it.id;
    this.touch();
    return it;
  }

  addItem(sec: Section, after?: number) {
    this.umark();
    const it = mkItem('');
    sec.items.splice(after == null ? sec.items.length : after + 1, 0, it);
    this.sel = it.id;
    this.touch();
    return it;
  }

  addStep(main: Item, after?: number) {
    this.umark();
    const st = mkItem('', { open: false });
    main.steps.splice(after == null ? main.steps.length : after + 1, 0, st);
    main.open = true;
    this.syncMain(main);
    this.sel = st.id;
    this.touch();
    return st;
  }

  async removeItem(id: string) {
    const w = this.find(id);
    if (!w) return;
    const empty = !w.item.text && !w.item.steps.length && !w.item.media.length;
    if (!empty && !(await this.confirm(`Delete "${w.item.text || 'this line'}"?`,
      w.item.steps.length ? `Its ${w.item.steps.length} steps go with it.` : undefined, 'Delete', true))) return;
    this.umark();
    w.list.splice(w.index, 1);
    if (w.parent) this.syncMain(w.parent);
    if (this.sel === id) this.sel = w.parent?.id ?? null;
    this.touch();
  }

  async removeSection(si: number) {
    if (!this.doc) return;
    const s = this.doc.sections[si];
    if (s.items.length && !(await this.confirm(`Delete the section "${s.title || 'Untitled'}"?`,
      `Its ${s.items.length} main items go with it.`, 'Delete', true))) return;
    this.umark();
    this.doc.sections.splice(si, 1);
    this.touch();
  }

  move<T>(list: T[], i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    this.umark();
    [list[i], list[j]] = [list[j], list[i]];
    this.touch();
  }

  // ---------- doing the work ----------
  /** A main item with steps is checked when every step is. */
  syncMain(main: Item) {
    if (!main.steps.length) return;
    const all = main.steps.every((s) => s.done);
    if (all && !main.done) {
      main.done = true;
      main.at = Math.max(...main.steps.map((s) => s.at));
      main.by = main.steps[main.steps.length - 1].by;
    } else if (!all && main.done) {
      main.done = false; main.at = 0; main.by = '';
      main.sign = null;
    }
  }

  async toggle(id: string) {
    const w = this.find(id);
    if (!w || this.editing) return;
    const it = w.item;
    if (!w.parent && it.steps.length) { it.open = !it.open; return; } // checked through its steps
    const main = w.parent ?? it;
    if (main.sign) { this.say('Signed off: remove the sign-off first.'); return; }
    if (!it.done) {
      const who = await this.name();
      if (!who) return;
      this.uclear();
      it.done = true; it.by = who; it.at = Date.now();
      this.log('checked', it.text);
    } else {
      this.uclear();
      it.done = false; it.by = ''; it.at = 0;
      this.log('unchecked', it.text);
    }
    if (w.parent) this.syncMain(w.parent);
    this.touch();
  }

  async signOff(id: string) {
    const w = this.find(id);
    if (!w || w.parent) return;
    const it = w.item;
    if (it.sign) {
      if (!(await this.confirm(`Remove the sign-off on "${it.text}"?`, `Signed by ${it.sign.by}.`, 'Remove', true))) return;
      this.uclear();
      this.log('sign-off removed', it.text, `was ${it.sign.by}`);
      it.sign = null;
    } else {
      if (!it.done) { this.say('Finish every step before signing off.'); return; }
      const who = (await this.prompt('Sign off', this.who, 'Sign off', `"${it.text}" is complete and correct.`))?.trim();
      if (!who) return;
      this.uclear();
      it.sign = { by: who, at: Date.now() };
      this.log('signed off', it.text);
    }
    this.touch();
  }

  isComplete(sec: Section, it: Item) { return complete(sec, it); }

  // ---------- search ----------
  private findHits(): string[] {
    const q = this.search.trim().toLowerCase();
    if (!this.doc || !q) return [];
    const out: string[] = [];
    const m = (i: Item) => [i.text, i.desc, i.qty, i.size, i.spec, i.page ? `p.${i.page} p ${i.page} page ${i.page}` : ''].join('\n').toLowerCase().includes(q);
    for (const s of this.doc.sections) for (const it of s.items) {
      if (m(it)) out.push(it.id);
      for (const st of it.steps) if (m(st)) out.push(st.id);
    }
    return out;
  }

  /** Go to the next (1), previous (-1) or first (0) search hit. */
  searchGo(d: 1 | -1 | 0) {
    const h = this.hits;
    if (!h.length) return;
    this.hitAt = d === 0 ? 0 : (this.hitAt + d + h.length) % h.length;
    const id = h[this.hitAt];
    const w = this.find(id);
    if (w?.parent) w.parent.open = true;
    this.select(id);
    tick().then(() => document.querySelector(`[data-row="${id}"]`)?.scrollIntoView({ block: 'center' }));
  }

  // ---------- undo / redo (building only: check-offs, sign-offs and work photos are evidence) ----------
  private snap() {
    const d = this.doc!;
    return undoJson(d, this.sel);
  }
  private restore(s: string) {
    const o = JSON.parse(s), d = this.doc!;
    d.name = o.name; d.pdfs = o.pdfs; d.videos = o.videos; d.sections = o.sections;
    this.sel = this.find(o.sel) ? o.sel : null;
    this.pend = null;
    this.touch();
  }
  /** Keeps undo within ~150 MB: 100 steps on a normal checklist, fewer on a huge one. */
  private trimUndo() {
    let total = 0;
    for (let i = this.undoStack.length - 1; i >= 0; i--) {
      total += this.undoStack[i].length;
      if (total > 75_000_000 && i < this.undoStack.length - 1) { this.undoStack.splice(0, i + 1); break; }
    }
    if (this.undoStack.length > UNDO_MAX) this.undoStack.splice(0, this.undoStack.length - UNDO_MAX);
  }
  private syncUndo() { this.canUndo = this.undoStack.length > 0; this.canRedo = this.redoStack.length > 0; }
  /** Call before a building change. */
  umark() {
    if (!this.doc) return;
    this.undoStack.push(this.snap());
    this.trimUndo();
    this.redoStack = [];
    this.pend = null;
    this.syncUndo();
  }
  uclear() { this.undoStack = []; this.redoStack = []; this.pend = null; this.syncUndo(); }
  undo() {
    if (!this.doc || !this.undoStack.length) return;
    this.redoStack.push(this.snap());
    this.restore(this.undoStack.pop()!);
    this.syncUndo();
  }
  redo() {
    if (!this.doc || !this.redoStack.length) return;
    this.undoStack.push(this.snap());
    this.restore(this.redoStack.pop()!);
    this.syncUndo();
  }
  /** A text box or list got focus while editing: remember the state before it changes. */
  pendFrom(el: EventTarget | null) {
    if (!this.editing || !this.doc) return;
    this.pend = this.snap();
    this.pendEl = el;
  }
  /** First change in that box: one undo step for all the typing in it. */
  pendCommit(el: EventTarget | null) {
    if (!this.pend || el !== this.pendEl) return;
    this.undoStack.push(this.pend);
    this.trimUndo();
    this.redoStack = [];
    this.pend = null;
    this.syncUndo();
  }

  // ---------- problems (records, like check-offs: logged, never undone) ----------
  problemsOpen = $state(false);
  partsOpen = $state(false);
  /** A spreadsheet being imported (SheetDialog). */
  sheetFrom = $state<string | null>(null);

  async reportProblem(id: string) {
    const w = this.find(id);
    if (!w) return;
    const text = (await this.prompt('Report a problem', '', 'Report',
      `On “${w.item.text || 'Untitled'}”. It stays on the line, with a flag, until someone marks it fixed.`))?.trim();
    if (!text) return;
    const who = await this.name();
    if (!who) return;
    const live = this.find(id);
    if (!live) return;
    live.item.issues.push({ id: uid(), text, by: who, at: Date.now() });
    this.uclear();
    this.log('problem reported', live.item.text, text);
    this.touch();
  }

  async fixProblem(id: string, pid: string) {
    const w = this.find(id);
    const p = w?.item.issues.find((x) => x.id === pid);
    if (!w || !p || p.fix) return;
    const note = await this.prompt('Mark the problem fixed', '', 'Mark fixed', `“${p.text}”. What was done? (You can leave this empty.)`);
    if (note === null) return;
    const who = await this.name();
    if (!who) return;
    p.fix = { by: who, at: Date.now(), note: note.trim() };
    this.uclear();
    this.log('problem fixed', w.item.text, `${p.text}${note.trim() ? ` → ${note.trim()}` : ''}`);
    this.touch();
  }

  /** Taking back a problem reported by mistake (Edit mode). */
  async removeProblem(id: string, pid: string) {
    const w = this.find(id);
    const p = w?.item.issues.find((x) => x.id === pid);
    if (!w || !p) return;
    if (!(await this.confirm('Remove this problem?', `“${p.text}”. The removal is recorded in the activity log.`, 'Remove', true))) return;
    w.item.issues = w.item.issues.filter((x) => x.id !== pid);
    this.uclear();
    this.log('problem removed', w.item.text, p.text);
    this.touch();
  }

  /** Every problem in checklist order, with where it is. */
  problems(): { p: Issue; sec: Section; main: Item; step: Item | null; where: string }[] {
    const out: { p: Issue; sec: Section; main: Item; step: Item | null; where: string }[] = [];
    this.doc?.sections.forEach((sec, si) => sec.items.forEach((main, ii) => {
      const d = this.doc!;
      main.issues.forEach((p) => out.push({ p, sec, main, step: null, where: lineNo(d, si, ii) }));
      main.steps.forEach((st, k) => st.issues.forEach((p) => out.push({ p, sec, main, step: st, where: lineNo(d, si, ii, k) })));
    }));
    return out;
  }

  // ---------- work photos ----------
  async addWorkPhotos(id: string, given?: string[]) {
    const w = this.find(id);
    if (!w) return;
    let paths = given ?? [];
    if (!given) {
      const f = await pick({ multiple: true, filters: [{ name: 'Photos', extensions: PHOTO_EXT }] });
      paths = Array.isArray(f) ? f : f ? [f] : [];
    }
    if (!paths.length) return;
    const who = await this.name();
    if (!who) return;
    try {
      this.say(paths.length > 1 ? `Adding ${paths.length} photos…` : 'Adding photo…');
      const added = await api.addPhotos(paths);
      const live = this.find(id);
      if (!live) return;
      const at = Date.now();
      live.item.wp.push(...added.map((p) => ({ ...p, by: who, at })));
      const main = live.parent ?? live.item;
      this.uclear();
      this.log('work photo added', live.item.text, `${added.length} photo${added.length > 1 ? 's' : ''}${main.sign ? ', after sign-off' : ''}`);
      this.touch();
      this.say(added.length > 1 ? `${added.length} photos added.` : 'Photo added.');
    } catch (e) { this.fail(e); }
  }

  /** The webcam window (CameraDialog): photos for a line, as work photos or as its pictures. */
  camera = $state<{ id: string; kind: 'wp' | 'pic' } | null>(null);

  /** Photos taken with the webcam, as JPEG files in memory. */
  async addCameraShots(id: string, kind: 'wp' | 'pic', shots: Blob[]) {
    if (!shots.length) return;
    const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '-');
    const name = (k: number) => `Camera ${stamp}${shots.length > 1 ? ` (${k + 1})` : ''}.jpg`;
    try {
      if (kind === 'wp') {
        const who = await this.name();
        if (!who) return;
        const added = [];
        for (let k = 0; k < shots.length; k++) added.push(await api.addPhotoData(name(k), new Uint8Array(await shots[k].arrayBuffer())));
        const live = this.find(id);
        if (!live) return;
        const at = Date.now();
        live.item.wp.push(...added.map((p) => ({ ...p, by: who, at })));
        this.uclear();
        this.log('work photo added', live.item.text, `${added.length} from the camera${(live.parent ?? live.item).sign ? ', after sign-off' : ''}`);
      } else {
        const added = [];
        for (let k = 0; k < shots.length; k++) added.push(await api.addMediaData(name(k), 'image/jpeg', new Uint8Array(await shots[k].arrayBuffer())));
        const live = this.find(id);
        if (!live) return;
        this.umark();
        live.item.media.push(...added.map((m) => ({ id: m.id, name: m.name, mime: m.mime, cap: '' })));
      }
      this.touch();
      this.say(shots.length > 1 ? `${shots.length} photos added.` : 'Photo added.');
    } catch (e) { this.fail(e); }
  }

  async removeWorkPhoto(itemId: string, photoId: string) {
    const w = this.find(itemId);
    if (!w) return;
    if ((w.parent ?? w.item).sign) { this.say('Signed off: its work photos can no longer be removed.'); return; }
    if (!(await this.confirm('Remove this work photo?', 'The removal is recorded in the activity log.', 'Remove', true))) return;
    const p = w.item.wp.find((x) => x.id === photoId);
    w.item.wp = w.item.wp.filter((x) => x.id !== photoId);
    this.uclear();
    this.log('work photo removed', w.item.text, p ? `${p.name}, added by ${p.by}` : '');
    this.touch();
  }

  /** Work photos in checklist order, with where each belongs. `only` limits it to one main item. */
  photos(only?: Item): PhotoRef[] {
    const out: PhotoRef[] = [];
    if (!this.doc) return out;
    for (const sec of this.doc.sections) for (const main of sec.items) {
      if (only && main !== only) continue;
      main.wp.forEach((p) => out.push({ p, sec, main, step: null }));
      for (const st of main.steps) st.wp.forEach((p) => out.push({ p, sec, main, step: st }));
    }
    return out;
  }

  /** From the photo viewer: back to the checklist with that line selected. */
  jumpTo(id: string) {
    const w = this.find(id);
    if (w?.parent) w.parent.open = true;
    this.viewer = null;
    this.galleryOpen = false;
    this.select(id);
    tick().then(() => document.querySelector(`[data-row="${id}"]`)?.scrollIntoView({ block: 'center' }));
  }

  // ---------- pictures, PDFs, dropped files ----------
  /** Adds pictures to a line (picked, or `given` paths). Returns how many were added. */
  async addPictures(id: string, given?: string[]): Promise<number> {
    let paths = given ?? [];
    if (!given) {
      const f = await pick({ multiple: true, filters: [{ name: 'Pictures and videos', extensions: [...PIC_EXT, ...VIDEO_EXT] }, { name: 'Pictures', extensions: PIC_EXT }] });
      paths = Array.isArray(f) ? f : f ? [f] : [];
    }
    // A video goes to the video player: add it there, then cut the part for this line.
    const vid = paths.find(isVideoPath);
    if (vid) {
      paths = paths.filter((p) => !isVideoPath(p));
      this.lastClipStep = id;
      this.videoAdd = vid;
      this.videoOpen = true;
      if (!paths.length) return 0;
    }
    if (!paths.length || !this.find(id)) return 0;
    try {
      const added = await api.addMedia(paths);
      const live = this.find(id);
      if (!live) return 0;
      this.umark();
      live.item.media.push(...added.map((m) => ({ id: m.id, name: m.name, mime: m.mime, cap: '' })));
      this.touch();
      return added.length;
    } catch (e) { this.fail(e); return 0; }
  }

  /** Adds PDFs to the checklist; returns the last one's id. */
  async addPdfs(given?: string[]): Promise<string | null> {
    let paths = given ?? [];
    if (!given) {
      const f = await pick({ multiple: true, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      paths = Array.isArray(f) ? f : f ? [f] : [];
    }
    if (!paths.length || !this.doc) return null;
    try {
      const added = await api.addMedia(paths);
      if (!this.doc) return null;
      this.umark();
      for (const m of added) this.doc.pdfs.push({ id: m.id, name: m.name.replace(/\.pdf$/i, '') });
      this.linkPdfNames();
      this.touch();
      return added.at(-1)?.id ?? null;
    } catch (e) { this.fail(e); return null; }
  }

  /** Files dropped on the window. */
  async dropFiles(paths: string[]) {
    const ext = (p: string) => p.split('.').pop()?.toLowerCase() ?? '';
    if (this.screen === 'home' || !this.doc) {
      const ok = paths.filter((p) => ['btb', 'txt', 'md', 'json'].includes(ext(p)) || SHEET_EXT.test(p));
      if (ok.length) await this.importFiles(ok);
      else this.say('Drop .btb checklist files, outline text files or spreadsheets here to import them.');
      return;
    }
    const pics = paths.filter((p) => PIC_EXT.includes(ext(p)));
    const pdfs = paths.filter((p) => ext(p) === 'pdf');
    const vids = paths.filter(isVideoPath);
    if (vids.length) {
      // Videos go to the video player, which asks whether to copy or link it.
      if (this.sel) this.lastClipStep = this.sel;
      this.videoAdd = vids[0];
      this.videoOpen = true;
      if (vids.length > 1) this.say('Add the other videos one at a time with “Add video…”.');
      if (!pics.length && !pdfs.length) return;
    }
    if (!pics.length && !pdfs.length) { this.say('Drop pictures or PDFs here. Checklist files are imported from the main menu.'); return; }
    if (pdfs.length) {
      if (!this.editing) this.say('Switch to Edit to add a PDF manual.');
      else {
        const id = await this.addPdfs(pdfs);
        if (id) { this.pdfFor = { pdf: id, page: 1, n: this.pdfFor.n + 1 }; this.tab = 'pdf'; this.say(pdfs.length > 1 ? `${pdfs.length} PDFs added.` : 'PDF added.'); }
      }
    }
    if (pics.length) {
      const w = this.sel ? this.find(this.sel) : null;
      if (!w) { this.say('Select a line first, then drop the pictures on the window.'); return; }
      if (this.editing && this.tab !== 'photos') {
        const n = await this.addPictures(w.item.id, pics);
        if (n) { this.tab = 'images'; this.say(n > 1 ? `${n} pictures added to "${w.item.text}".` : `Picture added to "${w.item.text}".`); }
      } else {
        this.tab = 'photos';
        await this.addWorkPhotos(w.item.id, pics.filter((p) => PHOTO_EXT.includes(ext(p))));
      }
    }
  }

  /** What dropping files would do right now (shown while dragging over the window). */
  dropText(): string {
    if (this.screen === 'home' || !this.doc) return 'Drop checklist files to import them';
    if (this.videoOpen) return 'Drop a video to add it';
    const w = this.sel ? this.find(this.sel) : null;
    if (!w) return this.editing ? 'Drop PDFs to add a manual · select a line to add pictures' : 'Select a line first to add work photos';
    const name = w.item.text || 'this line';
    return this.editing && this.tab !== 'photos' ? `Drop pictures on “${name}” · PDFs as a manual` : `Drop photos as work photos for “${name}”`;
  }

  // ---------- PDFs ----------
  /** Links items whose imported "pdf: name" matches an attached PDF. */
  linkPdfNames() {
    if (!this.doc) return;
    const key = (s: string) => s.toLowerCase().replace(/\.pdf$/, '').replace(/[^a-z0-9]+/g, '');
    const by = new Map(this.doc.pdfs.map((p) => [key(p.name), p.id]));
    let n = 0;
    const walk = (i: Item) => {
      if (i.pdfn) { const id = by.get(key(i.pdfn)); if (id) { i.pdf = id; i.pdfn = ''; n++; } }
      i.steps.forEach(walk);
    };
    this.doc.sections.forEach((s) => s.items.forEach(walk));
    if (n) this.touch();
  }

  pdfName(item: Item, parent: Item | null): string {
    if (!this.doc) return '';
    const id = item.pdf || parent?.pdf;
    const p = this.doc.pdfs.find((x) => x.id === id) ?? (!item.pdfn && !parent?.pdfn ? this.doc.pdfs[0] : undefined);
    if (p) return p.name;
    const n = item.pdfn || parent?.pdfn;
    return n ? `${n} (not added yet)` : '';
  }

  // ---------- import ----------
  async importDoc(d: Doc, mode: 'new' | 'append', from = 'from text') {
    if (mode === 'append' && this.doc) {
      this.umark();
      this.doc.sections.push(...d.sections);
      this.linkPdfNames();
      this.log('imported', '', `${d.sections.length} sections ${from}`);
      this.touch();
      this.say(`Added ${d.sections.length} sections.`);
    } else {
      await this.createNew(d);
    }
    this.importOpen = false;
  }
}

const SHEET_EXT = /\.(xlsx|xlsm|xlsb|xls|ods|csv|tsv)$/i;

export const app = new AppState();
