import { describe, expect, it } from 'vitest';
import { csvCell, partRows, partsCsv } from './parts';
import { parseCsv } from './sheet';
import { mkDoc, mkItem, mkSection, progress, estOf } from './model';

function doc() {
  const d = mkDoc('P');
  const s = mkSection('One');
  const a = mkItem('Bolt', { qty: '4', size: 'AN3-5A' });
  a.steps.push(mkItem('Washer', { qty: '8', size: 'AN960-10', est: 5 }), mkItem('Look', { est: 10 }));
  const b = mkItem('Bolt', { qty: '2', size: 'AN3-5A', done: true, est: 30 });
  const c = mkItem('Oil', { qty: '6 qt', issues: [{ id: 'x', text: 'leak', by: 'A', at: 1 }, { id: 'y', text: 'old', by: 'A', at: 1, fix: { by: 'B', at: 2, note: '' } }] });
  s.items.push(a, b, c);
  d.sections.push(s);
  return d;
}

describe('parts list', () => {
  it('lists every line with a quantity or size', () => {
    expect(partRows(doc()).map((r) => `${r.where[0]} ${r.text} ${r.qty}`)).toEqual(['1.1 Bolt 4', '1.1.1 Washer 8', '1.2 Bolt 2', '1.3 Oil 6 qt']);
  });
  it('combines the same parts and adds up the numbers', () => {
    const r = partRows(doc(), false, true);
    expect(r.find((x) => x.text === 'Bolt')).toMatchObject({ qty: '6', where: ['1.1', '1.2'] });
  });
  it('leaves out done lines when asked', () => {
    expect(partRows(doc(), true).map((r) => r.where[0])).toEqual(['1.1', '1.1.1', '1.3']);
  });
  it('saves a CSV that Excel opens', () => {
    const csv = partsCsv([{ text: 'Bolt, "hex"', qty: '2', size: '', spec: '', where: ['1.1'], done: false, n: 1 }]);
    expect(csv).toBe('﻿Part / line,Quantity,Size,Spec,Where,Done\r\n"Bolt, ""hex""",2,,,1.1,\r\n');
  });
});

describe('cells for Excel', () => {
  it('keeps what Excel would change', () => {
    for (const v of ['3/8', '1-8', '0050', '1.10', '1:30', '=1+1', '+0.5 mm', '-3 AN', '@x', '1.2.3', 'Mar 5', '5-Dec', '12e4', '3, 7-9', '1/4']) {
      expect(csvCell(v)).toBe(`"=""${v}"""`);
      expect(parseCsv(`a,${csvCell(v)},b`)).toEqual([['a', v, 'b']]);
    }
  });
  it('leaves the rest alone', () => {
    for (const v of ['', '5', '-2', '0.25', '1.1', 'M8', 'AN3-5A', '52 mm', '1/4-20 bolt', 'Marker', 'March on the spot 5x']) expect(csvCell(v)).toBe(v);
    expect(csvCell('3/8" bolt')).toBe('"3/8"" bolt"');
  });
});

describe('progress with problems and time', () => {
  it('counts open problems and the time left', () => {
    const d = doc();
    expect(progress(d)).toMatchObject({ problems: 1, left: 15 });
    expect(estOf(d.sections[0].items[0])).toEqual({ all: 15, left: 15 });
  });
});

describe('the parts list section', () => {
  it('stays first, one at most, and numbers P1, P2', async () => {
    const { fixDoc, secNo, lineNo } = await import('./model');
    const d = fixDoc({ name: 'x', sections: [
      { title: 'Engine', items: [{ text: 'a' }] },
      { title: 'Parts list', kind: 'parts', shut: true, items: [{ text: 'Bolt' }, { text: 'Nut', qty: '4' }] },
      { title: 'More parts', kind: 'parts', items: [] },
    ] });
    expect(d.sections.map((s) => [s.title, s.kind, s.shut])).toEqual([['Parts list', 'parts', true], ['Engine', undefined, undefined], ['More parts', undefined, undefined]]);
    expect([secNo(d, 0), secNo(d, 1), secNo(d, 2)]).toEqual(['P', '1', '2']);
    expect([lineNo(d, 0, 1), lineNo(d, 0, 1, 0), lineNo(d, 1, 0)]).toEqual(['P2', 'P2.1', '1.1']);
    // Every part is listed, with or without a quantity.
    expect(partRows(d).map((r) => `${r.where[0]} ${r.text}`)).toEqual(['P1 Bolt', 'P2 Nut']);
    const { docJson } = await import('./serial');
    expect(docJson(d)).toBe(JSON.stringify(d));
  });
});

describe('the demo checklist', () => {
  it('shows the parts list, times and problems', async () => {
    const { demoDoc, DEMO_FILES } = await import('./demo');
    const { fixDoc } = await import('./model');
    const d = demoDoc(DEMO_FILES.map((n) => ({ id: n, name: n, mime: 'image/png' })));
    expect(d.sections[0]).toMatchObject({ kind: 'parts', title: 'Parts list' });
    const p = progress(d);
    expect(p.problems).toBe(2);
    expect(p.left).toBeGreaterThan(10 * 60);
    expect(JSON.stringify(fixDoc(JSON.parse(JSON.stringify(d))))).toBe(JSON.stringify(d));
  });
});
