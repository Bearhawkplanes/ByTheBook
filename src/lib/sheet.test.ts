import { describe, expect, it } from 'vitest';
import { guessRoles, looksLikeHeadings, parseCsv, rowsToDoc } from './sheet';
import { parseEst, fmtEst } from './model';

describe('importing a spreadsheet', () => {
  it('guesses the job of each column from its heading', () => {
    expect(guessRoles(['Section', 'Task', 'Sub-step', 'Qty', 'Torque', 'Notes', 'Est. time', 'Colour']))
      .toEqual(['section', 'main', 'step', 'qty', 'spec', 'notes', 'est', 'skip']);
    expect(looksLikeHeadings(['Remove the cowl', 'Two screws'])).toBe(false);
  });

  it('builds sections, main items and steps from the rows', () => {
    const rows = [
      ['Engine', 'Remove the cowl', '', '', '', '15m'],
      ['', '', 'Undo the top screws', '6', '', ''],
      ['', '', 'Lift it off', '', '', '5'],
      ['', 'Drain the oil', '', '6 qt', 'Hot', '0:30'],
      ['Wings', 'Check the spar', '', '', '', '2h'],
      ['', '', '', '', 'Look for corrosion', ''],
    ];
    const r = rowsToDoc(rows, ['section', 'main', 'step', 'qty', 'notes', 'est'], 'Test');
    expect(r).toMatchObject({ sections: 2, mains: 3, steps: 2 });
    const [eng, wing] = r.doc.sections;
    expect(eng.title).toBe('Engine');
    expect(eng.items[0].est).toBe(15);
    expect(eng.items[0].steps.map((s) => s.text)).toEqual(['Undo the top screws', 'Lift it off']);
    expect(eng.items[0].steps[0].qty).toBe('6');
    expect(eng.items[0].steps[1].est).toBe(5);
    expect(eng.items[1]).toMatchObject({ qty: '6 qt', desc: 'Hot', est: 30 });
    expect(wing.items[0]).toMatchObject({ est: 120, desc: 'Look for corrosion' });
  });

  it('reads plain numbers as hours in an hours column', () => {
    const r = rowsToDoc([['A', '1.5']], ['main', 'est'], 'T', true);
    expect(r.doc.sections[0].items[0].est).toBe(90);
  });

  it('reads CSV with quotes, commas and line breaks', () => {
    expect(parseCsv('﻿Name,Notes\r\n"Bolt, 1/4""","two\nlines"\r\n\r\nNut,\n')).toEqual([
      ['Name', 'Notes'], ['Bolt, 1/4"', 'two\nlines'], ['Nut', ''],
    ]);
    expect(parseCsv('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('estimated time', () => {
  it('reads the ways people write a time', () => {
    expect(parseEst('90')).toBe(90);
    expect(parseEst('1:30')).toBe(90);
    expect(parseEst('1h 30m')).toBe(90);
    expect(parseEst('1.5h')).toBe(90);
    expect(parseEst('2 hours')).toBe(120);
    expect(parseEst('45 min')).toBe(45);
    expect(parseEst('1 day')).toBe(480);
    expect(parseEst('')).toBe(0);
    expect(parseEst('soon')).toBeNull();
    expect(parseEst('2h then')).toBeNull();
  });
  it('writes it short', () => {
    expect(fmtEst(95)).toBe('1h 35m');
    expect(fmtEst(45)).toBe('45m');
    expect(fmtEst(120)).toBe('2h');
    expect(fmtEst(0)).toBe('');
  });
});
