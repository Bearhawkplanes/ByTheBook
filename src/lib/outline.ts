// Reads a checklist written as an outline (by hand or by an AI chatbot), or as JSON.
//
//   # Section [sign-off]
//   ## Main item | p. 12
//   - Step | qty: 2 | size: M8 | spec: 25 Nm | p. 13 | pdf: Engine manual
//     > a note for the line above
import { type Doc, type Item, type Section, mkDoc, mkItem, mkSection, fixDoc } from './model';

export type Warning = { line: number; kind: 'skip' | 'field' | 'note' | 'nopage'; text: string };
export type Parsed = { doc: Doc; warnings: Warning[]; lineOf: Map<Item | Section, number>; count: { sections: number; items: number; steps: number } };

const FIELD = /^(qty|quantity|size|spec|values?|torque|p\.?|page|pdf|note|notes)\s*[:.]?\s*(.*)$/i;

function applyFields(it: Item, parts: string[], ln: number, w: Warning[]) {
  for (const raw of parts) {
    const f = raw.trim();
    if (!f) continue;
    const m = FIELD.exec(f);
    if (!m) { w.push({ line: ln, kind: 'field', text: f }); continue; }
    const k = m[1].toLowerCase().replace('.', ''), v = m[2].trim();
    if (k === 'qty' || k === 'quantity') it.qty = v;
    else if (k === 'size') it.size = v;
    else if (k === 'spec' || k === 'value' || k === 'values' || k === 'torque') it.spec = v;
    else if (k === 'p' || k === 'page') it.page = v;
    else if (k === 'pdf') it.pdfn = v;
    else it.desc = it.desc ? `${it.desc}\n${v}` : v;
  }
}

export function parseOutline(text: string, name = 'Imported checklist'): Parsed {
  const t = text.trim();
  if (t.startsWith('{')) {
    try {
      const doc = fixDoc(JSON.parse(t));
      if (!doc.name || doc.name === 'Untitled') doc.name = name;
      return { doc, warnings: [], lineOf: new Map(), count: countOf(doc) };
    } catch { /* not JSON after all: read as an outline */ }
  }
  const doc = mkDoc(name);
  const w: Warning[] = [];
  const lineOf = new Map<Item | Section, number>();
  let sec: Section | null = null, main: Item | null = null, last: Item | null = null;
  let fence = false;

  const ensureSec = (ln: number) => {
    if (!sec) { sec = mkSection('Checklist'); doc.sections.push(sec); lineOf.set(sec, ln); }
    return sec;
  };

  text.split(/\r?\n/).forEach((rawLine, ln) => {
    let line = rawLine.replace(/\*\*/g, '').trimEnd();
    if (/^\s*```/.test(line)) { fence = !fence; return; }
    if (!line.trim()) return;
    const trimmed = line.trim();

    if (/^#\s/.test(trimmed) || trimmed === '#') {
      let title = trimmed.replace(/^#\s*/, '');
      const sign = /\[sign-?off\]/i.test(title);
      title = title.replace(/\[sign-?off\]/i, '').trim();
      sec = mkSection(title || 'Section', sign);
      doc.sections.push(sec);
      lineOf.set(sec, ln);
      main = last = null;
      return;
    }
    const mMain = /^##+\s*(.*)$/.exec(trimmed);
    const mStep = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(trimmed);
    if (mMain || mStep) {
      const [head, ...fields] = (mMain ?? mStep)![1].split('|');
      const it = mkItem(head.trim());
      applyFields(it, fields, ln, w);
      lineOf.set(it, ln);
      if (mMain) {
        ensureSec(ln).items.push(it);
        main = it;
      } else {
        if (!main) { main = mkItem('General'); ensureSec(ln).items.push(main); lineOf.set(main, ln); }
        it.open = false;
        if (!it.pdfn) it.pdfn = '';
        main.steps.push(it);
      }
      last = it;
      return;
    }
    if (trimmed.startsWith('>')) {
      const note = trimmed.replace(/^>\s?/, '');
      if (last) last.desc = last.desc ? `${last.desc}\n${note}` : note;
      else w.push({ line: ln, kind: 'skip', text: trimmed });
      return;
    }
    if (last && !fence) {
      // An unmarked line under an item: most likely a note that lost its ">".
      last.desc = last.desc ? `${last.desc}\n${trimmed}` : trimmed;
      w.push({ line: ln, kind: 'note', text: trimmed });
    } else {
      w.push({ line: ln, kind: 'skip', text: trimmed });
    }
  });

  // Steps use their main item's PDF unless they name their own.
  const withPage = doc.sections.flatMap((s) => s.items).filter((i) => i.page).length;
  for (const s of doc.sections) for (const it of s.items) {
    for (const st of it.steps) if (!st.pdfn) st.pdfn = it.pdfn;
    if (withPage && !it.page) w.push({ line: lineOf.get(it) ?? 0, kind: 'nopage', text: it.text });
  }
  return { doc, warnings: w, lineOf, count: countOf(doc) };
}

function countOf(d: Doc) {
  let items = 0, steps = 0;
  for (const s of d.sections) for (const i of s.items) { items++; steps += i.steps.length; }
  return { sections: d.sections.length, items, steps };
}

export const AI_PROMPT = `You are helping me build a step-by-step checklist for the ByTheBook app from a manual, a few pages, or a job I describe.

Reply with ONLY the checklist outline, nothing before or after it. If I send these instructions on their own, reply "Ready. Send the manual or the pages, paste text, or describe the job." and wait.

Format:
# Section title            (add [sign-off] after the title when a supervisor should sign each main item)
## Main item | p. 12       (one task or procedure)
- Step | qty: 2 | size: M8 x 1.25 | spec: 25 Nm | p. 13
  > A note for the line above (warnings, tools, tips)

Rules:
- One main item per task in the manual; its steps are the actions, in order, short and active ("Fit the gasket").
- Fields go after | on the same line: qty, size, spec (values with units), p. (the PDF page number), pdf: (the PDF's file name, only when there are several PDFs). Leave out fields that do not apply.
- Copy values exactly, with units. Never guess. Write (check) after anything unclear.
- Start with a "Prep" section for required tools and parts when the job needs them.
- For a long manual, work one chapter at a time. On "continue", write only the next part; never repeat sections already written.
- When I ask for a change, reply with only the corrected part.`;
