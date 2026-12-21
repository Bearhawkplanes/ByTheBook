// Turning the checklist into text for saving and undo, fast.
// The open checklist lives in Svelte's live state, where every read goes through a proxy. JSON.stringify asks each
// object several extra questions (its keys, each key's details, a toJSON method), so on a big checklist it takes
// half a second. Here every field is read once, by name, and saving can be spread over several frames.
// Keep in step with the types in model.ts (logic.test.ts checks the result equals JSON.stringify).
import type { Doc, Issue, Item, Media, Section, WorkPhoto } from './model';

const s = JSON.stringify;

function media(m: Media): string {
  let o = `{"id":${s(m.id)},"name":${s(m.name)},"mime":${s(m.mime)},"cap":${s(m.cap)}`;
  if (m.ann !== undefined) o += `,"ann":${s(m.ann)}`;
  if (m.kind !== undefined) o += `,"kind":${s(m.kind)}`;
  if (m.vid !== undefined) o += `,"vid":${s(m.vid)}`;
  if (m.t0 !== undefined) o += `,"t0":${s(m.t0)}`;
  if (m.t1 !== undefined) o += `,"t1":${s(m.t1)}`;
  return o + '}';
}

const issue = (p: Issue) => `{"id":${s(p.id)},"text":${s(p.text)},"by":${s(p.by)},"at":${s(p.at)}` +
  (p.fix !== undefined ? `,"fix":{"by":${s(p.fix.by)},"at":${s(p.fix.at)},"note":${s(p.fix.note)}}` : '') + '}';

const wp = (w: WorkPhoto) => `{"id":${s(w.id)},"tid":${s(w.tid)},"name":${s(w.name)},"by":${s(w.by)},"at":${s(w.at)}}`;

function list<T>(a: T[], f: (x: T) => string): string {
  let o = '[';
  for (let i = 0; i < a.length; i++) o += (i ? ',' : '') + f(a[i]);
  return o + ']';
}

export function item(i: Item): string {
  const g = i.sign;
  return `{"id":${s(i.id)},"text":${s(i.text)},"qty":${s(i.qty)},"size":${s(i.size)},"spec":${s(i.spec)},"desc":${s(i.desc)},` +
    `"page":${s(i.page)},"pdf":${s(i.pdf)},"pdfn":${s(i.pdfn)},"src":${s(i.src)},"srcn":${s(i.srcn)},` +
    `"media":${list(i.media, media)},"wp":${list(i.wp, wp)},"done":${i.done ? 'true' : 'false'},"by":${s(i.by)},"at":${s(i.at)},` +
    `"steps":${list(i.steps, item)},"open":${i.open ? 'true' : 'false'},"sign":${g ? `{"by":${s(g.by)},"at":${s(g.at)}}` : 'null'},` +
    `"est":${s(i.est)},"issues":${list(i.issues, issue)}}`;
}

const secHead = (x: Section) => `{"id":${s(x.id)},"title":${s(x.title)},"sign":${x.sign ? 'true' : 'false'}` +
  (x.kind !== undefined ? `,"kind":${s(x.kind)}` : '') + (x.shut !== undefined ? `,"shut":${x.shut ? 'true' : 'false'}` : '') + ',"items":[';
const docHead = (d: Doc) =>
  `{"v":${s(d.v)},"name":${s(d.name)},"manual":${s(d.manual)},"mech":${d.mech ? 'true' : 'false'},"pdfs":${s(d.pdfs)},"videos":${s(d.videos ?? [])},"sections":[`;

export function section(x: Section): string {
  return secHead(x) + list(x.items, item).slice(1) + '}';
}

/** The whole checklist as JSON, at once. */
export function docJson(d: Doc): string {
  return docHead(d) + list(d.sections, section).slice(1) + '}';
}

/** The same, a slice at a time: hands the screen back about every `budget` ms so nothing freezes. */
export async function docJsonSoft(d: Doc, budget = 8): Promise<string> {
  const parts: string[] = [docHead(d)];
  let t = performance.now();
  for (let si = 0; si < d.sections.length; si++) {
    const x = d.sections[si];
    parts.push((si ? ',' : '') + secHead(x));
    for (let k = 0; k < x.items.length; k++) {
      parts.push((k ? ',' : '') + item(x.items[k]));
      if (performance.now() - t > budget) { await new Promise((r) => setTimeout(r, 0)); t = performance.now(); }
    }
    parts.push(']}');
  }
  parts.push(']}');
  return parts.join('');
}

/** What undo keeps: the parts of the checklist that building changes, plus the selection. */
export function undoJson(d: Doc, sel: string | null): string {
  return `{"name":${s(d.name)},"pdfs":${s(d.pdfs)},"videos":${s(d.videos ?? [])},"sections":${list(d.sections, section)},"sel":${s(sel)}}`;
}
