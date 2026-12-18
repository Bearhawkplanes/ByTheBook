// The checklist laid out for paper, as one HTML page. Used for printing and for saving a PDF.
import { progress, complete, fmtTime, fmtDate, fmtEst, estOfSection, secNo, lineNo, isParts, type Doc, type Item, type Section } from './model';
import { partRows } from './parts';

export type PrintOpts = {
  progress: boolean; details: boolean; notes: boolean; pictures: boolean; photos: boolean;
  paper?: 'letter' | 'A4';
  /** Print only the parts list (with `left`: lines not done; `combine`: the same parts on one row). */
  only?: 'parts';
  left?: boolean;
  combine?: boolean;
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** Text inside a CSS string, for the page headers. */
const cssStr = (s: string) => `"${s.replace(/["\\]/g, '\\$&').replace(/\n/g, ' ')}"`;

/** The printable page in three parts: the paper rules, the styles (only for `.sheet`), and the body.
 *  `src` turns a picture id into an address the page can load. */
export function printParts(doc: Doc, o: PrintOpts, src: (id: string) => string, now = Date.now()) {
  const prog = progress(doc);
  const signWord = doc.mech ? 'Inspector sign-off' : 'Sign-off';
  const many = doc.pdfs.length > 1;
  const pdfOf = (i: Item, p: Item | null) => doc.pdfs.find((x) => x.id === (i.pdf || p?.pdf))?.name ?? '';

  const meta = (i: Item, p: Item | null) => {
    if (!o.details) return '';
    const bits: [string, string][] = [];
    if (i.qty) bits.push(['Qty', i.qty]);
    if (i.size) bits.push(['Size', i.size]);
    if (i.spec) bits.push(['Spec', i.spec]);
    if (i.page) bits.push(['Manual', `p.${i.page}${many && pdfOf(i, p) ? `, ${pdfOf(i, p)}` : ''}`]);
    if (i.est) bits.push(['Est.', fmtEst(i.est)]);
    return bits.length ? `<div class="meta">${bits.map(([k, v]) => `<span><i>${k}</i>${esc(v)}</span>`).join('')}</div>` : '';
  };

  const pics = (i: Item) => {
    const out: string[] = [];
    if (o.pictures) for (const m of i.media) if (m.mime.startsWith('image/'))
      out.push(`<figure><img src="${esc(src(m.id))}" alt="">${m.cap ? `<figcaption>${esc(m.cap)}</figcaption>` : ''}</figure>`);
    if (o.photos && o.progress) for (const w of i.wp)
      out.push(`<figure><img src="${esc(src(w.id))}" alt=""><figcaption>Work photo · ${esc(w.by)}, ${esc(fmtTime(w.at))}</figcaption></figure>`);
    return out.length ? `<div class="pics">${out.join('')}</div>` : '';
  };

  // Problems are records like check-offs: printed with them, left off a blank copy.
  const probs = (i: Item) => !o.progress || !i.issues.length ? '' : `<div class="probs">${i.issues.map((x) =>
    `<div class="prob${x.fix ? ' fixed' : ''}"><i>${x.fix ? 'Fixed' : 'Problem'}</i>${esc(x.text)} <small>${esc(x.by)}, ${esc(fmtTime(x.at))}${x.fix ? ` · fixed by ${esc(x.fix.by)}, ${esc(fmtTime(x.fix.at))}${x.fix.note ? `: ${esc(x.fix.note)}` : ''}` : ''}</small></div>`).join('')}</div>`;

  const who = (i: Item) =>
    o.progress && i.done
      ? `<div class="who"><b>${esc(i.by)}</b><small>${esc(fmtTime(i.at))}</small></div>`
      : `<div class="who blank"><span></span><small>Initials · date</small></div>`;

  const row = (i: Item, n: string, p: Item | null) => `
    <div class="r ${p ? 'st' : 'main'}${o.progress && i.done ? ' done' : ''}">
      <span class="box"></span><span class="no">${n}</span>
      <div class="t"><div class="txt">${esc(i.text || '(untitled)')}</div>${meta(i, p)}${o.notes && i.desc ? `<div class="desc">${esc(i.desc)}</div>` : ''}${probs(i)}${pics(i)}</div>
      ${who(i)}
    </div>`;

  const sign = (s: Section, it: Item) => {
    if (!s.sign) return '';
    if (o.progress && it.sign)
      return `<div class="sign ok"><i>${signWord}</i><b>${esc(it.sign.by)}</b> ${esc(fmtTime(it.sign.at))}${complete(s, it) ? ' ✓' : ''}</div>`;
    return `<div class="sign"><i>${signWord}</i><span class="ln"></span><i>Date</i><span class="ln short"></span></div>`;
  };

  const doneIn = (s: Section) => s.items.filter((it) => complete(s, it)).length;

  const fields = doc.mech
    ? ['Project', 'Serial no.', 'Technician', 'Inspector', 'Started', 'Completed']
    : ['Name', 'Started', 'Completed'];

  const anyEst = doc.sections.some((s) => estOfSection(s).all > 0);
  const estAll = doc.sections.reduce((a, s) => a + estOfSection(s).all, 0);
  const summary = `
    <table class="sum">
      <thead><tr><th></th><th>Section</th><th>Items</th><th>Done</th>${anyEst ? '<th>Est. time</th>' : ''}<th>${doc.mech ? 'Inspector' : 'Sign-off'}</th></tr></thead>
      <tbody>${doc.sections.map((s, k) => `
        <tr><td class="n">${secNo(doc, k)}</td><td>${esc(s.title || 'Untitled section')}</td><td class="n">${s.items.length}</td>
        <td class="n">${o.progress ? `${doneIn(s)}${doneIn(s) === s.items.length && s.items.length ? ' ✓' : ''}` : '<span class="ln tiny"></span>'}</td>
        ${anyEst ? `<td class="n">${fmtEst(estOfSection(s).all)}</td>` : ''}
        <td>${s.sign ? 'Required' : '<span class="dim">Not needed</span>'}</td></tr>`).join('')}
      </tbody>
    </table>`;

  const body = `
    <header class="cover">
      <div class="top">
        <div>
          <div class="kicker">${doc.mech ? 'Work checklist' : 'Checklist'}${doc.manual ? ` · ${esc(doc.manual)}` : ''}</div>
          <h1>${esc(doc.name)}</h1>
          ${estAll ? `<div class="est">Estimated time ${fmtEst(estAll)}${o.progress && prog.left ? ` · ${fmtEst(prog.left)} left` : ''}${o.progress && prog.problems ? ` · <b>${prog.problems} open problem${prog.problems > 1 ? 's' : ''}</b>` : ''}</div>`
            : o.progress && prog.problems ? `<div class="est"><b>${prog.problems} open problem${prog.problems > 1 ? 's' : ''}</b></div>` : ''}
        </div>
        ${o.progress ? `<div class="prog"><b>${prog.done}<span>/${prog.total}</span></b><small>items complete</small>
          <div class="bar"><i style="width:${prog.total ? Math.round((prog.done / prog.total) * 100) : 0}%"></i></div></div>` : ''}
      </div>
      <div class="fields">${fields.map((f) => `<div class="fld"><span></span><i>${f}</i></div>`).join('')}</div>
      ${summary}
    </header>
    ${doc.sections.map((s, k) => `
      <section>
        <div class="sh"><span class="sn">${secNo(doc, k)}</span><h2>${esc(s.title || 'Untitled section')}</h2>
          ${s.sign ? `<span class="tag">${signWord} required</span>` : ''}
          ${o.progress ? `<span class="cnt">${doneIn(s)} of ${s.items.length} done</span>` : ''}</div>
        <div class="cols"><span></span><span></span><span>${isParts(s) ? 'Part' : 'Step'}</span><span>Done by</span></div>
        ${s.items.map((it, ii) => `
          <div class="item">
            ${row(it, lineNo(doc, k, ii), null)}
            ${it.steps.map((st, j) => row(st, `${String.fromCharCode(97 + (j % 26))}`, it)).join('')}
            ${sign(s, it)}
          </div>`).join('')}
      </section>`).join('')}
    <footer class="end">
      <h3>Remarks</h3>
      <div class="lines">${'<span></span>'.repeat(5)}</div>
      <div class="final">
        <div class="fld"><span></span><i>${doc.mech ? 'Final inspection, signature' : 'Signature'}</i></div>
        <div class="fld"><span></span><i>Date</i></div>
      </div>
    </footer>`;

  const page = `@page {
  size: ${o.paper === 'A4' ? 'A4' : 'letter'};
  margin: 16mm 14mm 16mm;
  @top-left { content: ${cssStr(doc.name)}; font: 600 8pt Bahnschrift, 'Segoe UI', sans-serif; color: #666; }
  @top-right { content: "Page " counter(page) " of " counter(pages); font: 8pt Bahnschrift, 'Segoe UI', sans-serif; color: #666; }
  @bottom-left { content: ${cssStr(`Printed ${fmtDate(now)}${o.progress ? '' : ' · blank copy'}`)}; font: 7.5pt 'Segoe UI', sans-serif; color: #888; }
  @bottom-right { content: "ByTheBook"; font: 7.5pt Bahnschrift, 'Segoe UI', sans-serif; color: #aaa; }
}
@page :first { @top-left { content: none; } }`;
  if (o.only === 'parts') {
    const rows = partRows(doc, o.left, o.combine);
    const parts = `
      <header class="top plain"><div><div class="kicker">Parts list${o.left ? ' · lines not done yet' : ''}</div><h1>${esc(doc.name)}</h1></div></header>
      <table class="sum parts"><thead><tr><th></th><th>Part / line</th><th>Quantity</th><th>Size</th><th>Spec</th><th>Where</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><span class="box sm"></span></td><td><b>${esc(r.text)}</b></td><td class="n">${esc(r.qty)}</td><td>${esc(r.size)}</td><td>${esc(r.spec)}</td><td class="w">${esc(r.where.join(', '))}</td></tr>`).join('')}
      </tbody></table>`;
    return { page, css: PRINT_CSS, body: `<div class="sheet">${parts}</div>` };
  }
  return { page, css: PRINT_CSS, body: `<div class="sheet">${body}</div>` };
}

/** The same, as a page of its own. */
export function printHtml(doc: Doc, o: PrintOpts, src: (id: string) => string, now = Date.now()): string {
  const p = printParts(doc, o, src, now);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(doc.name)}</title>
<style>html, body { margin: 0; background: #fff; }
${p.page}
${p.css}</style></head><body>${p.body}</body></html>`;
}

/** Puts `.sheet` in front of every rule, so the print styles touch nothing else in the window. */
const scope = (css: string) =>
  css.replace(/(^|})\s*([^{}@]+)\{/g, (_, end, sel: string) =>
    `${end}\n${sel.split(',').map((x) => x.trim()).map((x) => (x.startsWith('.sheet') ? x : `.sheet ${x === '*' ? '*' : x}`)).join(', ')} {`);

const PRINT_CSS = scope(`
* { box-sizing: border-box; }
.sheet { background: #fff; color: #111; font: 9.5pt/1.38 'Segoe UI', system-ui, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.sheet b { font-weight: 600; }
h1, h2, h3, .kicker, .sn, .cols, .meta i, .tag, .cnt, .no, .prog, .fld i, .sum th, .sign i, .who small { font-family: Bahnschrift, 'Segoe UI', sans-serif; }

.cover { break-after: page; }
.top { display: flex; align-items: flex-end; gap: 16pt; padding-bottom: 8pt; border-bottom: 2.5pt solid #111; }
.top > div:first-child { flex: 1; }
.kicker { font-size: 8pt; letter-spacing: 0.12em; text-transform: uppercase; color: #666; margin-bottom: 2pt; }
h1 { font-size: 22pt; font-weight: 600; line-height: 1.1; margin: 0; letter-spacing: -0.01em; }
.prog { text-align: right; min-width: 92pt; }
.prog b { font-size: 20pt; font-weight: 600; line-height: 1; }
.prog b span { font-size: 11pt; color: #666; font-weight: 400; }
.prog small { display: block; font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.08em; color: #666; margin: 2pt 0 4pt; }
.bar { height: 4pt; background: #e4e4e4; }
.bar i { display: block; height: 100%; background: #111; }

.est { font-size: 9pt; color: #333; margin-top: 3pt; }
.top.plain { margin-bottom: 10pt; }
.parts td { vertical-align: top; }
.parts td.n { width: auto; }
.parts td.w { color: #555; font-size: 8pt; }
.box.sm { display: inline-block; width: 9pt; height: 9pt; margin: 0; }
.probs { margin-top: 3pt; display: flex; flex-direction: column; gap: 2pt; }
.prob { font-size: 8.5pt; border-left: 2pt solid #111; padding: 1pt 0 1pt 5pt; }
.prob.fixed { border-left-color: #999; color: #555; }
.prob i { font-style: normal; font-weight: 600; font-size: 6.5pt; text-transform: uppercase; letter-spacing: 0.08em; margin-right: 5pt; }
.prob small { color: #666; font-size: 7.5pt; }
.fields { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10pt 18pt; margin: 14pt 0 14pt; }
.fld span { display: block; height: 16pt; border-bottom: 0.75pt solid #111; }
.fld i { display: block; font-style: normal; font-size: 7pt; text-transform: uppercase; letter-spacing: 0.08em; color: #666; margin-top: 2pt; }

.sum { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
.sum th { text-align: left; font-weight: 600; font-size: 7pt; text-transform: uppercase; letter-spacing: 0.08em; color: #666; border-bottom: 0.75pt solid #111; padding: 0 6pt 3pt 0; }
.sum td { border-bottom: 0.5pt solid #d6d6d6; padding: 3pt 6pt 3pt 0; }
.sum td.n { font-variant-numeric: tabular-nums; width: 46pt; }
.sum td:first-child, .sum th:first-child { width: 18pt; color: #666; }
.dim { color: #999; }
.ln { display: inline-block; width: 120pt; border-bottom: 0.75pt solid #111; height: 11pt; vertical-align: -2pt; }
.ln.short { width: 64pt; }
.ln.tiny { width: 26pt; }

section { break-before: page; }
.sh { display: flex; align-items: center; gap: 8pt; border-bottom: 1.25pt solid #111; padding-bottom: 4pt; break-after: avoid; }
.sn { display: grid; place-items: center; width: 17pt; height: 17pt; background: #111; color: #fff; font-size: 10pt; font-weight: 600; }
h2 { font-size: 13pt; font-weight: 600; margin: 0; flex: 1; }
.tag { font-size: 7pt; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; border: 0.75pt solid #111; padding: 1pt 5pt; }
.cnt { font-size: 8pt; color: #666; }
.cols, .r { display: grid; grid-template-columns: 13pt 26pt 1fr 104pt; column-gap: 6pt; }
.cols { font-size: 6.5pt; text-transform: uppercase; letter-spacing: 0.1em; color: #888; padding: 3pt 0 1pt; break-after: avoid; }

.item { break-inside: avoid; border-bottom: 0.5pt solid #cfcfcf; padding: 4pt 0 5pt; }
.r { align-items: start; padding: 1.5pt 0; }
.r.st { padding-left: 0; }
.r.st .box { width: 9pt; height: 9pt; margin: 2pt 0 0 3pt; border-width: 0.75pt; }
.r.st .no { padding-left: 10pt; color: #888; }
.r.st .txt { color: #222; }
.r.main .txt { font-weight: 600; font-size: 10pt; }
.box { width: 11pt; height: 11pt; border: 1pt solid #111; margin-top: 1pt; position: relative; }
.done .box::after { content: ''; position: absolute; left: 28%; top: 6%; width: 30%; height: 58%; border: solid #111; border-width: 0 1.6pt 1.6pt 0; transform: rotate(45deg); }
.no { font-size: 8.5pt; color: #555; font-variant-numeric: tabular-nums; padding-top: 1pt; }
.meta { display: flex; flex-wrap: wrap; gap: 2pt 12pt; margin-top: 1pt; font-size: 8.5pt; font-variant-numeric: tabular-nums; }
.meta i { font-style: normal; font-size: 6.5pt; text-transform: uppercase; letter-spacing: 0.08em; color: #777; margin-right: 4pt; }
.desc { font-size: 8.5pt; color: #3a3a3a; white-space: pre-wrap; margin-top: 2pt; max-width: 420pt; }
.who { font-size: 8.5pt; line-height: 1.25; }
.who b { display: block; }
.who small { font-size: 7.5pt; color: #666; }
.who.blank span { display: block; height: 13pt; border-bottom: 0.75pt solid #888; }
.who.blank small { font-size: 6.5pt; text-transform: uppercase; letter-spacing: 0.08em; color: #999; }
.sign { display: flex; align-items: flex-end; gap: 6pt; font-size: 8.5pt; margin: 5pt 0 0 45pt; padding: 4pt 6pt; background: #f2f2f2; }
.sign i { font-style: normal; font-size: 7pt; text-transform: uppercase; letter-spacing: 0.08em; color: #555; }
.sign .ln { flex: 0 0 150pt; background: #fff; }
.sign .ln.short { flex-basis: 70pt; }
.pics { display: flex; flex-wrap: wrap; gap: 8pt; margin: 5pt 0 2pt; }
figure { margin: 0; break-inside: avoid; }
img { display: block; max-height: 120pt; max-width: 200pt; border: 0.5pt solid #bbb; }
figcaption { font-size: 7.5pt; color: #555; max-width: 200pt; margin-top: 2pt; }

.end { margin-top: 20pt; break-inside: avoid; }
h3 { font-size: 10pt; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; margin: 0 0 2pt; }
.lines span { display: block; height: 20pt; border-bottom: 0.5pt solid #999; }
.final { display: grid; grid-template-columns: 2fr 1fr; gap: 18pt; margin-top: 18pt; }
`);
