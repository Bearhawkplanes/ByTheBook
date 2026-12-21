// Videos: times, where a video plays from, and cutting a clip out of one (no ffmpeg: the clip is
// played once and recorded, at the sizes asked for).
import { mediaUrl, fileUrl } from './api';
import type { Doc, Media, Video } from './model';

export const VIDEO_EXT = ['mp4', 'webm', 'mov', 'm4v', 'mkv', 'ogv'];
export const isVideoPath = (p: string) => VIDEO_EXT.includes(p.split('.').pop()?.toLowerCase() ?? '');

/** 83.5 → "1:23.5"; 3723 → "1:02:03.0". */
export function fmtT(s: number): string {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const t = Math.round(s * 10) / 10;
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  const ss = sec.toFixed(1).padStart(4, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** "1:23.5", "1:02:03", "83" or "83.5" → seconds; null when it is not a time. */
export function parseT(v: string): number | null {
  const t = v.trim();
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(t)) return null;
  const parts = t.split(':').map(Number);
  if (parts.slice(1).some((p) => p >= 60)) return null;
  return parts.reduce((a, p) => a * 60 + p, 0);
}

export const mb = (n: number) => (n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(n >= 100 << 20 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Where a checklist video plays from: its copy in the file, or the linked file on disk. */
export const videoUrl = (v: Video) => (v.path ? fileUrl(v.path) : mediaUrl(v.id));

/** Where a clip on a line plays from, and which part of it (whole file for an installed clip). */
export function clipSource(d: Doc | null, m: Media): { url: string; t0: number; t1: number; missing?: boolean } {
  if (!m.vid) return { url: mediaUrl(m.id), t0: 0, t1: 0 };
  const v = d?.videos?.find((x) => x.id === m.vid);
  if (!v) return { url: '', t0: m.t0 ?? 0, t1: m.t1 ?? 0, missing: true };
  return { url: videoUrl(v), t0: m.t0 ?? 0, t1: m.t1 ?? 0 };
}

/** The best kind of file this computer can record clips as. */
export function clipType(): string {
  const types = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  if (typeof MediaRecorder === 'undefined') return 'video/webm';
  return types.find((t) => MediaRecorder.isTypeSupported(t)) ?? 'video/webm';
}

export type Quality = { key: 'native' | 'medium' | 'low'; t: string; h: number | null; bps: number };
export const QUALITIES: Quality[] = [
  { key: 'native', t: 'Native', h: null, bps: 8_000_000 },
  { key: 'medium', t: 'Medium (720p)', h: 720, bps: 2_500_000 },
  { key: 'low', t: 'Low (480p)', h: 480, bps: 1_000_000 },
];

/** The size a version is made at: never bigger than the video, even numbers. */
export function sizeFor(q: Quality, w: number, h: number): { w: number; h: number } {
  const k = q.h && h > q.h ? q.h / h : 1;
  const even = (n: number) => Math.max(2, Math.round((n * k) / 2) * 2);
  return { w: even(w), h: even(h) };
}

/**
 * Plays `video` from t0 to t1 once and records it at every quality asked for at the same time.
 * The video element must have crossOrigin="anonymous" (the app's own addresses allow it).
 * Returns one recording per quality; `onTime` follows the playing (seconds from t0).
 */
export async function cutClip(video: HTMLVideoElement, t0: number, t1: number, qualities: Quality[], sound: boolean,
  onTime: (s: number) => void, stop: { now: boolean }): Promise<Blob[]> {
  const type = clipType();
  const W = video.videoWidth || 1280, H = video.videoHeight || 720;
  let audio: MediaStreamTrack | null = null;
  let ctx: AudioContext | null = null;
  if (sound) {
    // The sound goes to the recordings only, not the speakers.
    ctx = new AudioContext();
    const src = ctx.createMediaElementSource(video);
    const dest = ctx.createMediaStreamDestination();
    src.connect(dest);
    audio = dest.stream.getAudioTracks()[0] ?? null;
  }
  const outs = qualities.map((q) => {
    const sz = sizeFor(q, W, H);
    const c = document.createElement('canvas');
    c.width = sz.w;
    c.height = sz.h;
    const g = c.getContext('2d')!;
    const stream = c.captureStream(30);
    if (audio) stream.addTrack(audio);
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: q.bps, audioBitsPerSecond: 128_000 });
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    const done = new Promise<Blob>((ok) => (rec.onstop = () => ok(new Blob(parts, { type: type.split(';')[0] }))));
    return { c, g, rec, done };
  });

  video.pause();
  video.muted = !sound; // with sound, Web Audio takes it away from the speakers
  video.playbackRate = 1;
  video.currentTime = t0;
  await new Promise<void>((ok) => { video.onseeked = () => { video.onseeked = null; ok(); }; });
  const draw = () => { for (const o of outs) o.g.drawImage(video, 0, 0, o.c.width, o.c.height); };
  draw();
  for (const o of outs) o.rec.start(500);
  await video.play();
  await new Promise<void>((ok) => {
    let over = false;
    const end = () => {
      if (over) return;
      over = true;
      clearInterval(watch);
      video.removeEventListener('ended', end);
      video.pause();
      ok();
    };
    // A clip that runs to the end of the video gets no more frames after the last one, so `tick` alone would wait forever.
    video.addEventListener('ended', end);
    const watch = setInterval(() => { if (stop.now || video.ended) end(); }, 200);
    const tick = () => {
      if (over) return;
      draw();
      onTime(video.currentTime - t0);
      if (video.currentTime >= t1 || video.ended || stop.now) { end(); return; }
      if ('requestVideoFrameCallback' in video) (video as any).requestVideoFrameCallback(tick);
      else requestAnimationFrame(tick);
    };
    tick();
  });
  for (const o of outs) o.rec.stop();
  const blobs = await Promise.all(outs.map((o) => o.done));
  await ctx?.close();
  return blobs;
}
