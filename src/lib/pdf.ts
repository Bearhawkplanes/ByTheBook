// PDFs of the open checklist: loading, their contents list, and searching their text.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { api, mediaUrl } from './api';
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export { pdfjs };

// pdf.js's add-ons, shipped in static/pdfjs (scripts/copy_pdfjs_assets.mjs). Without them, scanned pages
// (JBIG2 / JPEG 2000 pictures of pages) draw blank and PDFs without their own fonts lose their text.
const at = (dir: string) => (typeof location === 'undefined' ? `/pdfjs/${dir}/` : new URL(`/pdfjs/${dir}/`, location.href).href);
const ADDONS = { wasmUrl: at('wasm'), standardFontDataUrl: at('standard_fonts'), cMapUrl: at('cmaps'), cMapPacked: true, iccUrl: at('iccs') };

// Loaded PDFs stay loaded while the checklist is open (keyed by media id).
const docs = new Map<string, Promise<pdfjs.PDFDocumentProxy>>();
const texts = new Map<string, Promise<string[]>>();

const CHUNK = 1 << 20;
const PIECE = 4 << 20; // the most the app's media server sends per request

/** Bytes [a, b) of a file in the checklist, asked for in pieces. */
async function bytes(url: string, a: number, b: number): Promise<Uint8Array> {
  const out = new Uint8Array(b - a);
  let at = a;
  while (at < b) {
    const r = await fetch(url, { headers: { Range: `bytes=${at}-${Math.min(b, at + PIECE) - 1}` } });
    if (r.status !== 206) throw new Error(`range ${r.status}`);
    const got = new Uint8Array(await r.arrayBuffer());
    if (!got.length) throw new Error('empty range');
    out.set(got.subarray(0, b - at), at - a);
    at += got.length;
  }
  return out;
}

/** Opens a big PDF a piece at a time, so the first page shows without reading the whole file. */
async function open(id: string): Promise<pdfjs.PDFDocumentProxy> {
  const url = mediaUrl(id);
  try {
    const first = await fetch(url, { headers: { Range: `bytes=0-${CHUNK - 1}` } });
    const total = Number(first.headers.get('Content-Range')?.split('/')[1]);
    const head = new Uint8Array(await first.arrayBuffer());
    if (first.status === 206 && total > 0) {
      if (total <= head.length) return await pdfjs.getDocument({ data: head, ...ADDONS }).promise;
      const t = new pdfjs.PDFDataRangeTransport(total, head);
      t.requestDataRange = (a: number, b: number) => {
        bytes(url, a, b).then((d) => t.onDataRange(a, d)).catch((e) => console.error('PDF piece', e));
      };
      return await pdfjs.getDocument({ range: t, rangeChunkSize: CHUNK, disableAutoFetch: true, ...ADDONS }).promise;
    }
  } catch (e) { console.warn('PDF pieces not available, reading it whole', e); }
  const buf = await api.mediaBytes(id);
  return pdfjs.getDocument({ data: new Uint8Array(buf), ...ADDONS }).promise;
}

export function load(id: string) {
  let p = docs.get(id);
  if (!p) {
    p = open(id);
    p.catch(() => docs.delete(id));
    docs.set(id, p);
  }
  return p;
}

/** Forget everything (a checklist was closed, or a PDF removed). */
export function forget(id?: string) {
  // Also frees the memory pdf.js holds for them.
  const drop = (p?: Promise<pdfjs.PDFDocumentProxy>) => p?.then((d) => d.loadingTask.destroy()).catch(() => {});
  if (id) { drop(docs.get(id)); docs.delete(id); texts.delete(id); }
  else { docs.forEach((p) => drop(p)); docs.clear(); texts.clear(); }
}

export type OutlineEntry = { t: string; p: number; depth: number };

/** The PDF's own bookmarks, flattened, with the page each points to. */
export async function outline(id: string): Promise<OutlineEntry[]> {
  const doc = await load(id);
  const top = (await doc.getOutline()) ?? [];
  const out: OutlineEntry[] = [];
  const walk = async (items: typeof top, depth: number) => {
    for (const o of items) {
      let p = 0;
      try {
        const dest = typeof o.dest === 'string' ? await doc.getDestination(o.dest) : o.dest;
        if (dest?.[0]) p = typeof dest[0] === 'number' ? dest[0] + 1 : (await doc.getPageIndex(dest[0])) + 1;
      } catch { /* a bookmark to nowhere */ }
      out.push({ t: o.title, p, depth });
      if (o.items?.length && out.length < 2000) await walk(o.items, depth + 1);
    }
  };
  await walk(top, 0);
  return out;
}

/** The page numbers printed in the PDF itself ("ii", "2"), one per page, or null when it has none of its own. */
export async function pageLabels(id: string): Promise<string[] | null> {
  try {
    const l = await (await load(id)).getPageLabels();
    if (!l?.length || l.every((x, i) => !x || x === String(i + 1))) return null;
    return l.map((x) => x ?? '');
  } catch { return null; }
}

/** Pages whose own number matches what was typed: "2", "p.2", "p 2", "page ii". */
export function pagesByLabel(labels: string[] | null, q: string): number[] {
  if (!labels) return [];
  const m = q.trim().toLowerCase().match(/^(?:p(?:age)?\.?\s*)?([0-9ivxlcdm]+|[a-z]?-?\d+)$/);
  if (!m) return [];
  const want = m[1];
  const out: number[] = [];
  labels.forEach((l, i) => { if (l.toLowerCase() === want) out.push(i + 1); });
  return out;
}

function itemsText(items: any[]): string {
  let s = '';
  for (const it of items) if ('str' in it) s += it.str + (it.hasEOL ? '\n' : ' ');
  return s.replace(/[ \t]+/g, ' ');
}

/** The words of every page. Read once, then kept in the checklist file. */
export function pageTexts(id: string, progress?: (done: number, of: number) => void): Promise<string[]> {
  let p = texts.get(id);
  if (!p) {
    p = (async () => {
      const saved = await api.pdfText(id).catch(() => [] as string[]);
      if (saved.length) return saved;
      const doc = await load(id);
      const out: string[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const pg = await doc.getPage(n);
        out.push(itemsText((await pg.getTextContent()).items));
        pg.cleanup();
        if (n % 5 === 0 || n === doc.numPages) progress?.(n, doc.numPages);
      }
      api.setPdfText(id, out).catch((e) => console.error(e));
      return out;
    })();
    p.catch(() => texts.delete(id));
    texts.set(id, p);
  }
  return p;
}

export type Hit = { pdf: string; page: number; before: string; match: string; after: string };

/** Every place `q` appears (case ignored), at most `max`. */
export function findIn(pdf: string, pages: string[], q: string, max = 300): Hit[] {
  const needle = q.trim().toLowerCase();
  const out: Hit[] = [];
  if (!needle) return out;
  pages.forEach((text, i) => {
    const low = text.toLowerCase();
    for (let at = low.indexOf(needle); at >= 0 && out.length < max; at = low.indexOf(needle, at + needle.length)) {
      const b = Math.max(0, at - 50);
      out.push({
        pdf, page: i + 1,
        before: (b > 0 ? '…' : '') + text.slice(b, at).replace(/\s+/g, ' '),
        match: text.slice(at, at + needle.length),
        after: text.slice(at + needle.length, at + needle.length + 60).replace(/\s+/g, ' ') + '…',
      });
    }
  });
  return out;
}

export type Box = { x: number; y: number; w: number; h: number };

/** Boxes (in CSS pixels of `vp`) around each place `q` appears on a page. */
export async function marks(pg: pdfjs.PDFPageProxy, vp: pdfjs.PageViewport, q: string): Promise<Box[]> {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  const out: Box[] = [];
  for (const it of (await pg.getTextContent()).items as any[]) {
    const str: string = it.str ?? '';
    const low = str.toLowerCase();
    if (!str || !low.includes(needle)) continue;
    const tx = pdfjs.Util.transform(vp.transform, it.transform);
    const h = Math.hypot(tx[2], tx[3]);
    const w = it.width * vp.scale;
    for (let at = low.indexOf(needle); at >= 0; at = low.indexOf(needle, at + needle.length)) {
      out.push({ x: tx[4] + (w * at) / str.length, y: tx[5] - h, w: Math.max(4, (w * needle.length) / str.length), h: h * 1.15 });
    }
  }
  return out;
}
