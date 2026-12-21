// Turning spreadsheet rows (Excel or CSV) into a checklist. Each column is given a job; a row with a
// section starts a section, a row with a main item starts a main item, a row with a step adds a step.
import { mkDoc, mkItem, mkSection, parseEst, type Doc, type Item } from './model';

export type Role = 'skip' | 'section' | 'main' | 'step' | 'qty' | 'size' | 'spec' | 'notes' | 'page' | 'est';

export const ROLES: { r: Role; t: string }[] = [
  { r: 'skip', t: 'Leave out' }, { r: 'section', t: 'Section' }, { r: 'main', t: 'Main item' }, { r: 'step', t: 'Step' },
  { r: 'qty', t: 'Quantity' }, { r: 'size', t: 'Size' }, { r: 'spec', t: 'Torque / spec' }, { r: 'notes', t: 'Notes' },
  { r: 'page', t: 'PDF pages' }, { r: 'est', t: 'Estimated time' },
];

const WORDS: [Role, RegExp][] = [
  ['section', /^(section|area|group|phase|stage|chapter|zone|system)s?$/],
  ['step', /^(steps?|sub ?steps?|sub ?items?|sub ?tasks?|actions?|instructions?)$/],
  ['main', /^(main ?items?|items?|tasks?|operations?|jobs?|description|work|check|checks|title|name|line)$/],
  ['qty', /^(qty|qnty|quantity|quantities|count|amount|no\.?|#)$/],
  ['size', /^(size|sizes|dimension|dimensions|dim|length|part ?no\.?|part ?number|p\/?n)$/],
  ['spec', /^(spec|specs|specification|torque|value|setting|tolerance|limits?)$/],
  ['notes', /^(notes?|remarks?|comments?|details?|info|information|instructions? ?notes?)$/],
  ['page', /^(page|pages|pg|ref|reference|manual ?page|manual|pdf ?page)s?$/],
  ['est', /^(est\.?|estimate|estimated|est\.? ?time|estimated ?time|time|hours?|hrs|minutes|mins|duration|labou?r)$/],
];

/** A job for each column, from its heading. Unknown headings are left out. */
export function guessRoles(head: string[]): Role[] {
  const used = new Set<Role>();
  return head.map((h) => {
    const t = h.trim().toLowerCase().replace(/[_\-]+/g, ' ').replace(/\s*\(.*\)$/, '').trim();
    for (const [r, re] of WORDS) if (!used.has(r) && re.test(t)) { used.add(r); return r; }
    return 'skip';
  });
}

/** Whether the first row looks like headings (some of it matches a known heading). */
export const looksLikeHeadings = (row: string[]) => guessRoles(row).some((r) => r !== 'skip');

/** For a sheet without headings: the first text column is the main item, the next ones steps, etc. */
export function plainRoles(rows: string[][]): Role[] {
  const n = Math.max(0, ...rows.slice(0, 50).map((r) => r.length));
  const filled = Array.from({ length: n }, (_, c) => rows.slice(0, 50).filter((r) => (r[c] ?? '').trim()).length);
  const roles: Role[] = Array(n).fill('skip');
  const textCols = filled.map((f, c) => [f, c]).filter(([f]) => f > 0).map(([, c]) => c);
  if (textCols[0] !== undefined) roles[textCols[0]] = 'main';
  if (textCols[1] !== undefined) roles[textCols[1]] = 'notes';
  return roles;
}

/** Hours written as a plain number in a column called hours or hrs. */
function est(v: string, hours: boolean): number {
  const t = v.trim();
  if (!t) return 0;
  if (hours && /^\d+(?:[.,]\d+)?$/.test(t)) return Math.round(Number(t.replace(',', '.')) * 60);
  return parseEst(t) ?? 0;
}

export function rowsToDoc(rows: string[][], roles: Role[], name: string, hoursCol = false): { doc: Doc; sections: number; mains: number; steps: number } {
  const doc = mkDoc(name);
  let sec = null as ReturnType<typeof mkSection> | null;
  let main: Item | null = null;
  let mains = 0, steps = 0;
  const col = (r: Role) => roles.indexOf(r);
  const cS = col('section'), cM = col('main'), cT = col('step');
  const cell = (row: string[], c: number) => (c < 0 ? '' : (row[c] ?? '').trim());
  const section = () => { if (!sec) { sec = mkSection(''); doc.sections.push(sec); } return sec; };
  for (const row of rows) {
    const sv = cell(row, cS), mv = cell(row, cM), tv = cell(row, cT);
    if (sv && sv !== sec?.title) { sec = mkSection(sv); doc.sections.push(sec); main = null; }
    let target: Item | null = null;
    if (mv) { main = mkItem(mv); section().items.push(main); mains++; target = main; }
    if (tv) {
      if (main) { const st = mkItem(tv); main.steps.push(st); steps++; target = st; }
      else { main = mkItem(tv); section().items.push(main); mains++; target = main; }
    }
    if (!target) {
      // A row with only details and no line of its own: add notes to the last line.
      const last = main ? (main.steps.at(-1) ?? main) : null;
      const extra = cell(row, col('notes'));
      if (last && extra) last.desc = last.desc ? `${last.desc}\n${extra}` : extra;
      continue;
    }
    target.qty = cell(row, col('qty'));
    target.size = cell(row, col('size'));
    target.spec = cell(row, col('spec'));
    target.desc = cell(row, col('notes'));
    target.page = cell(row, col('page')).replace(/^p(?:age|g)?\.?\s*/i, '');
    target.est = est(cell(row, col('est')), hoursCol);
  }
  for (const s of doc.sections as ReturnType<typeof mkSection>[]) if (!s.title) s.title = doc.sections.length > 1 ? 'Untitled section' : 'Steps';
  return { doc, sections: doc.sections.length, mains, steps };
}

/** A CSV (or tab-separated) file as rows of cells. Handles quotes, commas and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, '');
  const first = t.slice(0, t.indexOf('\n') < 0 ? t.length : t.indexOf('\n'));
  const sep = (first.match(/\t/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? '\t'
    : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  // ="3/8" is how this app (and others) keep Excel from changing a cell: only the 3/8 counts.
  const done = (c: string) => { const m = /^="([^]*)"$/.exec(c.trim()); return m ? m[1].replace(/""/g, '"') : c.trim(); };
  const rows: string[][] = [];
  let row: string[] = [], cur = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += ch;
    } else if (ch === '"' && !cur) q = true;
    else if (ch === sep) { row.push(done(cur)); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(done(cur)); cur = '';
      if (row.some((c) => c)) rows.push(row);
      row = [];
    } else cur += ch;
  }
  row.push(done(cur));
  if (row.some((c) => c)) rows.push(row);
  return rows;
}
