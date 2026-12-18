// The parts list: every line with a quantity or a size, for ordering and pulling parts.
import { isParts, lineNo, type Doc, type Item } from './model';

export type PartRow = { text: string; qty: string; size: string; spec: string; where: string[]; done: boolean; n: number };

/** "6 qt" → [6, "qt"], "4" → [4, ""], "5 pairs" → [5, "pairs"]; null when it does not start with a number. */
function amount(q: string): [number, string] | null {
  const m = q.trim().match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  return m ? [Number(m[1].replace(',', '.')), m[2].trim().toLowerCase()] : null;
}

/** `left`: only lines not done yet. `combine`: the same part (same words and size) on one row, numbers added up. */
export function partRows(d: Doc, left = false, combine = false): PartRow[] {
  const out: PartRow[] = [];
  d.sections.forEach((s, si) => s.items.forEach((it, ii) => {
    // Every part in the parts list counts, with or without a quantity; elsewhere only lines with one.
    const always = isParts(s);
    const add = (x: Item, where: string, done: boolean, main = false) => {
      if (!(always && main && x.text.trim()) && !x.qty.trim() && !x.size.trim()) return;
      if (left && done) return;
      out.push({ text: x.text || 'Untitled', qty: x.qty.trim(), size: x.size.trim(), spec: x.spec.trim(), where: [where], done, n: 1 });
    };
    add(it, lineNo(d, si, ii), it.done, true);
    it.steps.forEach((st, k) => add(st, lineNo(d, si, ii, k), st.done || it.done));
  }));
  if (!combine) return out;
  const by = new Map<string, PartRow>();
  const rest: PartRow[] = [];
  for (const r of out) {
    const a = amount(r.qty || '1');
    const key = `${r.text.toLowerCase().trim()}|${r.size.toLowerCase()}|${a ? a[1] : r.qty.toLowerCase()}`;
    const had = by.get(key);
    if (!had) { by.set(key, { ...r, where: [...r.where] }); continue; }
    const b = amount(had.qty || '1');
    if (a && b) {
      const sum = Math.round((a[0] + b[0]) * 1000) / 1000;
      had.qty = `${sum}${a[1] ? ` ${a[1]}` : ''}`;
    } else rest.push(r);
    if (a && b) { had.where.push(...r.where); had.n++; had.done = had.done && r.done; if (!had.spec && r.spec) had.spec = r.spec; }
  }
  return [...by.values(), ...rest];
}

/** The rows as a CSV file that opens in Excel. */
export function partsCsv(rows: PartRow[]): string {
  const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [['Part / line', 'Quantity', 'Size', 'Spec', 'Where', 'Done'],
    ...rows.map((r) => [r.text, r.qty, r.size, r.spec, r.where.join(' '), r.done ? 'yes' : ''])];
  return '\ufeff' + lines.map((l) => l.map(cell).join(',')).join('\r\n') + '\r\n';
}
