// Drawings and text on pictures: drawing them onto a canvas, to copy or save the picture with them.
import { mediaUrl } from './api';
import type { Mark, Media } from './model';

export const PEN_COLORS = ['#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5', '#8e24aa', '#ffffff', '#111111'];
/** Fonts for text on pictures: ones every Windows computer has, so text looks the same everywhere. */
export const FONTS = ['Segoe UI', 'Arial', 'Verdana', 'Georgia', 'Bahnschrift', 'Consolas', 'Impact'];
export const fontOf = (f?: string) => `'${f || 'Segoe UI'}', system-ui, sans-serif`;

/** Draws the marks onto a canvas of the picture's size. */
export function drawMarks(ctx: CanvasRenderingContext2D, marks: Mark[], W: number, H: number) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const m of marks) {
    if (m.k === 'l') {
      ctx.strokeStyle = m.c;
      ctx.lineWidth = Math.max(1, m.w * W);
      ctx.beginPath();
      for (let i = 0; i + 1 < m.p.length; i += 2) {
        const x = m.p[i] * W, y = m.p[i + 1] * H;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      if (m.p.length === 2) ctx.lineTo(m.p[0] * W + 0.1, m.p[1] * H);
      ctx.stroke();
    } else {
      const size = Math.max(6, m.z * W);
      ctx.font = `${m.b ? '700 ' : '500 '}${size}px ${fontOf(m.f)}`;
      ctx.textBaseline = 'top';
      ctx.lineWidth = Math.max(2, size / 7);
      ctx.strokeStyle = m.c === '#111111' ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.6)';
      ctx.fillStyle = m.c;
      m.s.split('\n').forEach((line, i) => {
        ctx.strokeText(line, m.x * W, m.y * H + i * size * 1.2);
        ctx.fillText(line, m.x * W, m.y * H + i * size * 1.2);
      });
    }
  }
  ctx.restore();
}

/** A drawing file (SVG) as a picture: the browser only turns those into pixels through an <img>. */
async function drawn(blob: Blob): Promise<ImageBitmap> {
  const url = URL.createObjectURL(blob);
  try {
    const i = new Image();
    i.src = url;
    await i.decode();
    const w = i.naturalWidth || 800, h = i.naturalHeight || 600, k = Math.max(1, 1600 / Math.max(w, h)); // sharp enough to print
    const c = document.createElement('canvas');
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    c.getContext('2d')!.drawImage(i, 0, 0, c.width, c.height);
    return await createImageBitmap(c);
  } finally { URL.revokeObjectURL(url); }
}

/** The picture with its drawings, as a PNG. */
export async function withMarks(m: Media): Promise<Blob> {
  const blob = await (await fetch(mediaUrl(m.id))).blob();
  const bmp = await createImageBitmap(blob).catch(() => drawn(blob));
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0);
  drawMarks(ctx, m.ann ?? [], bmp.width, bmp.height);
  return new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Could not draw the picture'))), 'image/png'));
}
