// Copies pdf.js's add-ons into static/pdfjs, so the app ships them:
// image decoders for scanned pages (JBIG2, JPEG 2000), colour profiles, and the fonts and character maps
// that PDFs without embedded fonts need. Runs before `npm run dev` and `npm run build`.
import fs from 'fs';
import path from 'path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const from = path.join(root, 'node_modules', 'pdfjs-dist');
const to = path.join(root, 'static', 'pdfjs');
const skip = (f) => f.startsWith('quickjs'); // PDF scripting: not used

for (const dir of ['wasm', 'standard_fonts', 'cmaps', 'iccs']) {
  fs.mkdirSync(path.join(to, dir), { recursive: true });
  for (const f of fs.readdirSync(path.join(from, dir))) {
    if (skip(f) || f.startsWith('LICENSE')) continue;
    fs.copyFileSync(path.join(from, dir, f), path.join(to, dir, f));
  }
}
console.log('pdf.js add-ons copied to static/pdfjs');
