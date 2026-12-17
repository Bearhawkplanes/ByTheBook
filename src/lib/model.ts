// The checklist as the screens use it. Saved as JSON in the `doc` table of the .btb file.

export type Media = { id: string; name: string; mime: string; cap: string };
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
};

export type Section = { id: string; title: string; sign: boolean; items: Item[] };
/** `marks`: the person's own bookmarks in this PDF. */
export type Pdf = { id: string; name: string; marks?: { p: number; t: string }[] };
export type Doc = { v: 1; name: string; manual: string; mech: boolean; pdfs: Pdf[]; sections: Section[] };

export const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);

export function mkItem(text = '', o: Partial<Item> = {}): Item {
  return {
    id: uid(), text, qty: '', size: '', spec: '', desc: '', page: '', pdf: '', pdfn: '',
    src: 'manual', srcn: '', media: [], wp: [], done: false, by: '', at: 0, steps: [], open: true, sign: null, ...o,
  };
}
export const mkSection = (title = '', sign = false): Section => ({ id: uid(), title, sign, items: [] });
export const mkDoc = (name: string): Doc => ({ v: 1, name, manual: '', mech: false, pdfs: [], sections: [] });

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
    i.media = Array.isArray(x?.media) ? x.media.filter((m: any) => m?.id).map((m: any) => ({ id: m.id, name: m.name ?? '', mime: m.mime ?? '', cap: m.cap ?? '' })) : [];
    i.wp = Array.isArray(x?.wp) ? x.wp.filter((w: any) => w?.id).map((w: any) => ({ id: w.id, tid: w.tid || w.id, name: w.name ?? '', by: w.by ?? '', at: Number(w.at) || 0 })) : [];
    i.steps = main && Array.isArray(x?.steps) ? x.steps.map((s: any) => it(s, false)) : [];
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
    })) : [],
    sections: (Array.isArray(d?.sections) ? d.sections : []).map((s: any) => ({
      id: s?.id ? String(s.id) : uid(),
      title: String(s?.title ?? ''),
      sign: !!s?.sign,
      items: (Array.isArray(s?.items) ? s.items : Array.isArray(s?.cards) ? s.cards : []).map((x: any) => it(x, true)),
    })),
  };
}

/** A main item counts as complete when it is checked and, in a sign-off section, signed. */
export const complete = (sec: Section, it: Item) => it.done && (!sec.sign || !!it.sign);

export function progress(d: Doc) {
  let done = 0, total = 0;
  for (const s of d.sections) for (const it of s.items) { total++; if (complete(s, it)) done++; }
  return { name: d.name, done, total };
}

export function sectionProgress(s: Section) {
  let done = 0;
  for (const it of s.items) if (complete(s, it)) done++;
  return { done, total: s.items.length };
}

/** Every media id the checklist still uses (the rest is removed from the file on close). */
export function usedMedia(d: Doc): string[] {
  const ids = new Set(d.pdfs.map((p) => p.id));
  const walk = (i: Item) => { i.media.forEach((m) => ids.add(m.id)); i.wp.forEach((w) => { ids.add(w.id); ids.add(w.tid); }); i.steps.forEach(walk); };
  d.sections.forEach((s) => s.items.forEach(walk));
  return [...ids];
}

/** Fresh copy for a new job: same content, nothing checked or signed. */
export function clearProgress(d: Doc) {
  const walk = (i: Item) => { i.done = false; i.by = ''; i.at = 0; i.sign = null; i.wp = []; i.steps.forEach(walk); };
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
    const r = pageRange(it.page);
    if (!r || pdfOf(d, it, parent) !== pdf) return;
    for (let p = r[0]; p <= Math.min(r[1], r[0] + 500); p++) {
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
