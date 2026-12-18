import { describe, it, expect } from 'vitest';
import { printParts, printHtml } from './printdoc';
import { demoDoc, DEMO_FILES } from './demo';

const files = DEMO_FILES.map((n) => ({ id: n, name: n, mime: n.endsWith('.pdf') ? 'application/pdf' : 'image/png' }));
const doc = demoDoc(files, 'J. Carter');
const all = { progress: true, details: true, notes: true, pictures: true, photos: false };

describe('print layout', () => {
  it('keeps its styles to the sheet', () => {
    const { css } = printParts(doc, all, (id) => id);
    const sels = [...css.matchAll(/(?:^|})\s*([^{}@]+)\{/g)].flatMap((m) => m[1].split(',').map((x) => x.trim()));
    expect(sels.length).toBeGreaterThan(40);
    expect(sels.filter((x) => !x.startsWith('.sheet'))).toEqual([]);
  });
  it('has a cover, every section and the paper size', () => {
    const p = printParts(doc, { ...all, paper: 'A4' }, (id) => 'pic/' + id);
    expect(p.page).toContain('size: A4');
    expect(p.body.match(/<section>/g)).toHaveLength(doc.sections.length);
    expect(p.body).toContain('class="cover"');
    expect(p.body).toContain('J. Carter');
    expect(p.body).toContain('src="pic/crank.png"');
  });
  it('blank copy: no names, no pictures', () => {
    const h = printHtml(doc, { ...all, progress: false, pictures: false }, (id) => id);
    expect(h).not.toContain('J. Carter');
    expect(h).not.toContain('<img');
    expect(h).toContain('blank copy');
  });
  it('escapes text', () => {
    const d = demoDoc(files);
    d.name = 'A <b>"bold"</b> name';
    const h = printHtml(d, all, (id) => id);
    expect(h).toContain('A &lt;b&gt;&quot;bold&quot;&lt;/b&gt; name');
    expect(h).toContain('content: "A <b>\\"bold\\"</b> name"');
  });
});
