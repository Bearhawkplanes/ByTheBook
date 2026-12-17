// Turns the demo drawings (scripts/demo-art/*.svg) into the PNG pictures the demo checklist ships with.
// Run: node scripts/render_demo_pictures.mjs
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'fs';
import path from 'path';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const src = path.join(here, 'demo-art');
const out = path.join(here, '..', 'src-tauri', 'demo');
for (const f of fs.readdirSync(src).filter((f) => f.endsWith('.svg'))) {
  const im = await loadImage(fs.readFileSync(path.join(src, f)));
  const c = createCanvas(1200, 900);
  c.getContext('2d').drawImage(im, 0, 0, 1200, 900);
  const dest = path.join(out, f.replace(/\.svg$/, '.png'));
  fs.writeFileSync(dest, c.toBuffer('image/png'));
  console.log(dest, fs.statSync(dest).size);
}
