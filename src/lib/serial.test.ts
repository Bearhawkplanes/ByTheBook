import { describe, it, expect } from 'vitest';
import { docJson, docJsonSoft, undoJson } from './serial';
import { demoDoc, DEMO_FILES } from './demo';
import { fixDoc, mkItem, type Doc } from './model';

const files = DEMO_FILES.map((n) => ({ id: n, name: n, mime: n.endsWith('.pdf') ? 'application/pdf' : 'image/png' }));

/** A checklist that uses every field, including the optional ones. */
function full(): Doc {
  const d = demoDoc(files, 'Pat');
  d.videos = [{ id: 'v1', name: 'clip "one"', size: 5, mime: 'video/mp4' }, { id: 'v2', name: 'linked', size: 9, path: 'C:\\x\\y.mp4' }];
  d.pdfs[0].hl = [{ p: 2, x: 0.1, y: 0.2, w: 0.3, h: 0.05, c: '#ff0' }];
  d.pdfs[0].ch = [{ p: 1, t: 'Start' }];
  d.pdfs[0].rc = [{ p: 3, c: 'red' }];
  const it = d.sections[0].items[0];
  it.media = [
    { id: 'a', name: 'a.png', mime: 'image/png', cap: 'Line\nbreak "quoted" ✓', ann: [{ k: 'l', c: '#f00', w: 0.01, p: [0, 0, 1, 1] }, { k: 't', c: '#0f0', z: 0.04, x: 0.5, y: 0.5, s: 'hi', b: true, f: 'Arial' }] },
    { id: 'c', name: 'clip', mime: 'video/mp4', cap: '', kind: 'video', vid: 'v1', t0: 1.5, t1: 4 },
  ];
  it.wp = [{ id: 'w', tid: 'wt', name: 'w.jpg', by: 'Pat', at: 123 }];
  it.sign = { by: 'Insp', at: 456 };
  it.est = 95;
  it.issues = [{ id: 'p1', text: 'Cracked "boss"\nsee photo', by: 'Pat', at: 7 }, { id: 'p2', text: 'Loose', by: 'Sam', at: 8, fix: { by: 'Pat', at: 9, note: '' } }];
  it.steps.push(mkItem('Tab\there \\ back\u2028slash', { src: 'custom', srcn: 'Notes' }));
  return d;
}

describe('fast checklist text', () => {
  it('is exactly what JSON.stringify makes', () => {
    for (const d of [demoDoc(files), full(), fixDoc({ name: 'empty' })]) {
      expect(docJson(d)).toBe(JSON.stringify(d));
    }
  });
  it('a slice at a time gives the same text', async () => {
    const d = full();
    expect(await docJsonSoft(d, 0)).toBe(JSON.stringify(d));
  });
  it('undo text has the building parts and the selection', () => {
    const d = full();
    expect(JSON.parse(undoJson(d, 'x'))).toEqual(JSON.parse(JSON.stringify({ name: d.name, pdfs: d.pdfs, videos: d.videos, sections: d.sections, sel: 'x' })));
  });
});
