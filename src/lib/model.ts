// The checklist as the screens use it. Saved as JSON in the `doc` table of the .btb file.

/** A drawing on a picture, kept apart from the picture itself. Positions and sizes are fractions of the picture's
 * width (x, w, z) and height (y). `l`: a pen line through points [x0, y0, x1, y1, …]; `t`: text. */
export type Mark =
  | { k: 'l'; c: string; w: number; p: number[] }
  | { k: 't'; c: string; z: number; x: number; y: number; s: string; b?: boolean; f?: string };
/** A picture or video clip on a line. A video clip has `kind: 'video'`: either its own copy in the file (installed:
 * `id` is the media record), or a part of a checklist video played straight from it (called: `vid` + `t0`/`t1` seconds). */
export type Media = { id: string; name: string; mime: string; cap: string; ann?: Mark[]; kind?: 'video'; vid?: string; t0?: number; t1?: number };
/** A video of the checklist: copied into the file (`id` is its media record) or linked (`path` on disk). */
export type Video = { id: string; name: string; size: number; mime?: string; path?: string };

function fixMarks(a: any): Mark[] | undefined {
  if (!Array.isArray(a)) return undefined;
  const n = (v: any, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const out: Mark[] = [];
  for (const m of a) {
    if (m?.k === 'l' && Array.isArray(m.p) && m.p.length >= 2) out.push({ k: 'l', c: String(m.c || '#e53935'), w: n(m.w, 0.006), p: m.p.map((v: any) => n(v)) });
    else if (m?.k === 't' && m.s) out.push({ k: 't', c: String(m.c || '#e53935'), z: n(m.z, 0.04), x: n(m.x), y: n(m.y), s: String(m.s), ...(m.b ? { b: true } : {}), ...(m.f ? { f: String(m.f) } : {}) });
  }
  return out.length ? out : undefined;
}
/** A problem found on a line (reported in any mode, like a check-off: kept as a record, not undone). */
export type Issue = { id: string; text: string; by: string; at: number; fix?: { by: string; at: number; note: string } };

/** Proof photo of work done: `id` the photo, `tid` its small preview. */
export type WorkPhoto = { id: string; tid: string; name: string; by: string; at: number };

export type Item = {
  id: string;
  text: string;
  qty: string;
  size: string;
  spec: string;
  desc: string;
  page: string; // ref. page in the PDF ("12" or "12-14")
  pdf: string; // id of a PDF in Doc.pdfs, '' = the first one
  pdfn: string; // a PDF named on import that is not attached yet
  src: 'manual' | 'custom';
  srcn: string; // where a custom item came from
  media: Media[];
  wp: WorkPhoto[]; // work photos (progress, not content)
  done: boolean;
  by: string;
  at: number; // when it was checked (ms), 0 = not checked
  steps: Item[]; // only main items have steps
  open: boolean; // main item unfolded
  sign: { by: string; at: number } | null; // sign-off of a main item
  est: number; // estimated time in minutes, 0 = none
  issues: Issue[]; // problems found on this line
};

/** `kind: 'parts'`: the parts list, always the first section, numbered P1, P2… `shut`: it is minimized. */
export type Section = { id: string; title: string; sign: boolean; kind?: 'parts'; shut?: boolean; items: Item[] };
/** `marks`: the person's own bookmarks in this PDF. */
/** A highlighter box on a page, as fractions of the page's width and height. */
export type Hl = { p: number; x: number; y: number; w: number; h: number; c?: string };
/** `marks` page names, `hl` highlights on pages, `ch` your own chapters (from page p), `rc` coloured rows in the page list. */
export type Pdf = { id: string; name: string; marks?: { p: number; t: string }[]; hl?: Hl[]; ch?: { p: number; t: string }[]; rc?: { p: number; c: string }[] };
export type Doc = { v: 1; name: string; manual: string; mech: boolean; pdfs: Pdf[]; videos: Video[]; sections: Section[] };

export const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);

export function mkItem(text = '', o: Partial<Item> = {}): Item {
  return {
    id: uid(), text, qty: '', size: '', spec: '', desc: '', page: '', pdf: '', pdfn: '',
    src: 'manual', srcn: '', media: [], wp: [], done: false, by: '', at: 0, steps: [], open: true, sign: null, est: 0, issues: [], ...o,
  };
}
export const mkSection = (title = '', sign = false): Section => ({ id: uid(), title, sign, items: [] });
export const mkParts = (): Section => ({ id: uid(), title: 'Parts list', sign: false, kind: 'parts', shut: false, items: [] });
export const isParts = (s: Section | undefined) => s?.kind === 'parts';

/** The number shown for a section: "P" for the parts list, the others count from 1 after it. */
export function secNo(d: Doc, si: number): string {
  if (isParts(d.sections[si])) return 'P';
  return String(isParts(d.sections[0]) ? si : si + 1);
}
/** The number of a main item (and step): 2.3 and 2.3.1, or P3 and P3.1 in the parts list. */
export function lineNo(d: Doc, si: number, ii: number, k?: number): string {
  const n = isParts(d.sections[si]) ? `P${ii + 1}` : `${secNo(d, si)}.${ii + 1}`;
  return k == null ? n : `${n}.${k + 1}`;
}
export const mkDoc = (name: string): Doc => ({ v: 1, name, manual: '', mech: false, pdfs: [], videos: [], sections: [] });

/** Fill in fields missing from older or hand-written JSON. */
export function fixDoc(d: any): Doc {
  const it = (x: any, main: boolean): Item => {
    const i = mkItem(String(x?.text ?? ''), {});
    for (const k of ['qty', 'size', 'spec', 'desc', 'page', 'pdf', 'pdfn', 'srcn', 'by'] as const)
      if (x?.[k] != null) (i as any)[k] = String(x[k]);
    if (x?.id) i.id = String(x.id);
    i.src = x?.src === 'custom' ? 'custom' : 'manual';
    i.done = !!x?.done;
    i.at = Number(x?.at) || 0;
    i.open = x?.open !== false;
    i.sign = x?.sign?.by ? { by: String(x.sign.by), at: Number(x.sign.at) || 0 } : null;
    i.media = Array.isArray(x?.media) ? x.media.filter((m: any) => m?.id).map((m: any) => {
      const ann = fixMarks(m.ann);
      const vid = m.kind === 'video' ? {
        kind: 'video' as const,
        ...(m.vid ? { vid: String(m.vid), t0: Math.max(0, Number(m.t0) || 0), t1: Math.max(0, Number(m.t1) || 0) } : {}),
      } : {};
      return { id: m.id, name: m.name ?? '', mime: m.mime ?? '', cap: m.cap ?? '', ...(ann ? { ann } : {}), ...vid };
    }) : [];
    i.wp = Array.isArray(x?.wp) ? x.wp.filter((w: any) => w?.id).map((w: any) => ({ id: w.id, tid: w.tid || w.id, name: w.name ?? '', by: w.by ?? '', at: Number(w.at) || 0 })) : [];
    i.steps = main && Array.isArray(x?.steps) ? x.steps.map((s: any) => it(s, false)) : [];
    i.est = Math.max(0, Math.round(Number(x?.est) || 0));
    i.issues = Array.isArray(x?.issues) ? x.issues.filter((p: any) => p?.text).map((p: any) => ({
      id: String(p.id || uid()), text: String(p.text), by: String(p.by ?? ''), at: Number(p.at) || 0,
      ...(p.fix?.by ? { fix: { by: String(p.fix.by), at: Number(p.fix.at) || 0, note: String(p.fix.note ?? '') } } : {}),
    })) : [];
    return i;
  };
  return {
    v: 1,
    name: String(d?.name ?? 'Untitled'),
    manual: String(d?.manual ?? ''),
    mech: !!d?.mech,
    pdfs: Array.isArray(d?.pdfs) ? d.pdfs.filter((p: any) => p?.id).map((p: any) => ({
      id: p.id, name: p.name ?? 'PDF',
      ...(Array.isArray(p.marks) ? { marks: p.marks.filter((m: any) => Number(m?.p) > 0).map((m: any) => ({ p: Number(m.p), t: String(m.t ?? '') })) } : {}),
      ...(Array.isArray(p.ch) ? { ch: p.ch.filter((c: any) => Number(c?.p) > 0 && c?.t).map((c: any) => ({ p: Number(c.p), t: String(c.t) })).sort((a: any, b: any) => a.p - b.p) } : {}),
      ...(Array.isArray(p.rc) ? { rc: p.rc.filter((c: any) => Number(c?.p) > 0 && c?.c).map((c: any) => ({ p: Number(c.p), c: String(c.c) })) } : {}),
      ...(Array.isArray(p.hl) ? { hl: p.hl.filter((h: any) => Number(h?.p) > 0 && Number(h?.w) > 0 && Number(h?.h) > 0).map((h: any) => ({ p: Number(h.p), x: Number(h.x) || 0, y: Number(h.y) || 0, w: Number(h.w), h: Number(h.h), ...(h.c ? { c: String(h.c) } : {}) })) } : {}),
    })) : [],
    videos: Array.isArray(d?.videos) ? d.videos.filter((v: any) => v?.id).map((v: any) => ({
      id: String(v.id), name: String(v.name ?? 'Video'), size: Number(v.size) || 0,
      ...(v.mime ? { mime: String(v.mime) } : {}), ...(v.path ? { path: String(v.path) } : {}),
    })) : [],
    sections: partsFirst((Array.isArray(d?.sections) ? d.sections : []).map((s: any) => ({
      id: s?.id ? String(s.id) : uid(),
      title: String(s?.title ?? ''),
      sign: !!s?.sign,
      ...(s?.kind === 'parts' ? { kind: 'parts' as const, shut: !!s.shut } : {}),
      items: (Array.isArray(s?.items) ? s.items : Array.isArray(s?.cards) ? s.cards : []).map((x: any) => it(x, true)),
    }))),
  };
}

/** One parts list at most, and it goes first. */
function partsFirst(secs: Section[]): Section[] {
  const i = secs.findIndex(isParts);
  if (i < 0) return secs;
  for (const s of secs.slice(i + 1)) if (isParts(s)) { delete s.kind; delete s.shut; }
  return [secs[i], ...secs.filter((_, k) => k !== i)];
}

/** A main item counts as complete when it is checked and, in a sign-off section, signed. */
export const complete = (sec: Section, it: Item) => it.done && (!sec.sign || !!it.sign);

export function progress(d: Doc) {
  let done = 0, total = 0, problems = 0, left = 0;
  const line = (i: Item) => { problems += openIssues(i); if (!i.done) left += i.est; };
  for (const s of d.sections) for (const it of s.items) {
    total++; if (complete(s, it)) done++;
    line(it); it.steps.forEach(line);
  }
  return { name: d.name, done, total, problems, left };
}

export const openIssues = (i: Item) => { let n = 0; for (const p of i.issues) if (!p.fix) n++; return n; };

/** Estimated minutes of a main item and its steps: all of it, and what is not done yet. */
export function estOf(it: Item) {
  let all = it.est, left = it.done ? 0 : it.est;
  for (const st of it.steps) { all += st.est; if (!st.done && !it.done) left += st.est; }
  return { all, left };
}
export function estOfSection(s: Section) {
  let all = 0, left = 0;
  for (const it of s.items) { const e = estOf(it); all += e.all; left += e.left; }
  return { all, left };
}

/** 95 → "1h 35m", 45 → "45m", 120 → "2h". */
export function fmtEst(min: number): string {
  if (!min) return '';
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

/** "1h 30m", "1:30", "1.5h", "90", "90 min", "2 hours" → minutes. Plain numbers are minutes. null if unreadable; 0 for empty. */
export function parseEst(s: string): number | null {
  const t = s.trim().toLowerCase().replace(/,/g, '.');
  if (!t) return 0;
  let m = t.match(/^(\d+):(\d{1,2})$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = t.match(/^(\d+(?:\.\d+)?)$/);
  if (m) return Math.round(Number(m[1]));
  let total = 0, any = false;
  const re = /(\d+(?:\.\d+)?)\s*(d|days?|h|hrs?|hours?|m|mins?|minutes?)\b/g;
  let rest = t;
  for (const x of t.matchAll(re)) {
    any = true;
    const n = Number(x[1]), u = x[2][0];
    total += u === 'd' ? n * 8 * 60 : u === 'h' ? n * 60 : n;
    rest = rest.replace(x[0], '');
  }
  if (!any || rest.trim()) return null;
  return Math.round(total);
}

export function sectionProgress(s: Section) {
  let done = 0;
  for (const it of s.items) if (complete(s, it)) done++;
  return { done, total: s.items.length };
}

/** Every media id the checklist still uses (the rest is removed from the file on close). */
export function usedMedia(d: Doc): string[] {
  const ids = new Set(d.pdfs.map((p) => p.id));
  for (const v of d.videos ?? []) if (!v.path) ids.add(v.id);
  const walk = (i: Item) => { i.media.forEach((m) => { if (!m.vid) ids.add(m.id); }); i.wp.forEach((w) => { ids.add(w.id); ids.add(w.tid); }); i.steps.forEach(walk); };
  d.sections.forEach((s) => s.items.forEach(walk));
  return [...ids];
}

/** Fresh copy for a new job: same content, nothing checked or signed. */
export function clearProgress(d: Doc) {
  const walk = (i: Item) => { i.done = false; i.by = ''; i.at = 0; i.sign = null; i.wp = []; i.issues = []; i.steps.forEach(walk); };
  d.sections.forEach((s) => s.items.forEach(walk));
}

export function firstPage(page: string): number {
  const m = /\d+/.exec(page || '');
  return m ? parseInt(m[0], 10) : 0;
}

export const fmtTime = (ms: number) =>
  ms ? new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';

export const fmtDate = (ms: number) =>
  ms ? new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';

/** Every page a line points to: "12, 15, 20-22" → [12, 15, 20, 21, 22]. Sorted, no repeats, at most 500. */
export function pageList(page: string): number[] {
  const out = new Set<number>();
  for (const part of (page || '').split(/[,;]+/)) {
    const m = /^\s*(\d+)\s*(?:[-–]\s*(\d+))?\s*$/.exec(part);
    if (!m) continue;
    const a = parseInt(m[1], 10), b = m[2] ? parseInt(m[2], 10) : a;
    for (let p = Math.min(a, b); p <= Math.max(a, b) && out.size < 500; p++) if (p > 0) out.add(p);
  }
  return [...out].sort((x, y) => x - y);
}

/** Pages written back short: [3, 4, 5, 9] → "3-5, 9". */
export function pagesText(pages: number[]): string {
  const ps = [...new Set(pages)].filter((p) => p > 0).sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < ps.length; ) {
    let j = i;
    while (j + 1 < ps.length && ps[j + 1] === ps[j] + 1) j++;
    out.push(j > i ? `${ps[i]}-${ps[j]}` : String(ps[i]));
    i = j + 1;
  }
  return out.join(', ');
}

export const addPage = (page: string, n: number) => pagesText([...pageList(page), n]);
export const removePage = (page: string, n: number) => pagesText(pageList(page).filter((p) => p !== n));

/** "12" → [12, 12], "12-14" → [12, 14], anything else → null. */
export function pageRange(page: string): [number, number] | null {
  const m = /^\s*(\d+)\s*(?:[-–]\s*(\d+))?\s*$/.exec(page || '');
  if (!m) return null;
  const a = parseInt(m[1], 10), b = m[2] ? parseInt(m[2], 10) : a;
  return a > 0 ? [Math.min(a, b), Math.max(a, b)] : null;
}

/** `page` stretched to take in page `n` too ("5" + 7 → "5-7"). */
export function widenRange(page: string, n: number): string {
  const r = pageRange(page);
  if (!r) return String(n);
  const a = Math.min(r[0], n), b = Math.max(r[1], n);
  return a === b ? String(a) : `${a}-${b}`;
}

/** The PDF a line points to: its own, its main item's, else the first one (unless it names one not added yet). */
export function pdfOf(d: Doc, item: Item, parent: Item | null): string {
  const id = item.pdf || parent?.pdf || '';
  if (id && d.pdfs.some((p) => p.id === id)) return id;
  return item.pdfn || parent?.pdfn ? '' : d.pdfs[0]?.id ?? '';
}

export type Linked = { id: string; text: string; sec: string };

/** For one PDF: which lines point at each page (only lines with a page of their own). */
export function linkedPages(d: Doc, pdf: string): Map<number, Linked[]> {
  const out = new Map<number, Linked[]>();
  const add = (it: Item, parent: Item | null, sec: string) => {
    const ps = pageList(it.page);
    if (!ps.length || pdfOf(d, it, parent) !== pdf) return;
    for (const p of ps) {
      const list = out.get(p) ?? [];
      list.push({ id: it.id, text: it.text || '(no text)', sec });
      out.set(p, list);
    }
  };
  for (const s of d.sections) for (const it of s.items) { add(it, null, s.title); it.steps.forEach((st) => add(st, it, s.title)); }
  return out;
}

/** Every line in reading order (main items, then their steps), open or folded. */
export function allLines(d: Doc): { item: Item; parent: Item | null; sec: Section }[] {
  const out: { item: Item; parent: Item | null; sec: Section }[] = [];
  for (const s of d.sections) for (const it of s.items) { out.push({ item: it, parent: null, sec: s }); it.steps.forEach((st) => out.push({ item: st, parent: it, sec: s })); }
  return out;
}

/** A short label for a PDF page from its words: the first line with some letters in it. */
export function pageLabel(text: string): string {
  for (const raw of (text || '').split('\n')) {
    const l = raw.replace(/\s+/g, ' ').trim();
    if (/[a-z]{3}/i.test(l) && l.length > 3) return l.length > 70 ? l.slice(0, 70) + '…' : l;
  }
  return '';
}
