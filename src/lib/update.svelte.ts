// Tells the person when a newer version is out: asks GitHub for the newest published release, at start and once a day.
// Nothing about the person or their checklists is sent. Never downloads or installs anything: the notice opens the
// release's page in the browser. Can be turned off in Settings > Updates.
import { openUrl } from '@tauri-apps/plugin-opener';

const REPO = 'Bearhawkplanes/ByTheBook';
const PAGES = `https://github.com/${REPO}/releases`;
const DAY = 24 * 60 * 60 * 1000;

/** "v2.0.10" is newer than "2.0.9". Anything that is not a plain version number is never newer. */
export function isNewer(a: string, b: string): boolean {
  const parts = (v: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim())?.slice(1).map(Number);
  const x = parts(a), y = parts(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

class Updates {
  /** Whether to look by itself. */
  on = $state(localStorage.getItem('btb.updates') !== '0');
  newer = $state<{ version: string; url: string } | null>(null);
  state = $state<'idle' | 'looking' | 'latest' | 'offline'>('idle');

  setOn(v: boolean) {
    this.on = v;
    localStorage.setItem('btb.updates', v ? '1' : '0');
    if (v) this.check(); else this.newer = null;
  }

  /** Looks now and then once a day (the app may stay open for weeks). Returns how to stop. */
  start(): () => void {
    const look = () => { if (this.on) this.check(); };
    look();
    const t = setInterval(look, DAY);
    return () => clearInterval(t);
  }

  async check(current = __APP_VERSION__) {
    this.state = 'looking';
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      const version = String(d.tag_name ?? '').replace(/^v/, '');
      // The page of that very release; only ever a page of this app.
      const url = String(d.html_url ?? '').startsWith(`${PAGES}/`) ? String(d.html_url) : `${PAGES}/latest`;
      this.newer = isNewer(version, current) ? { version, url } : null;
      this.state = 'latest';
    } catch { this.state = 'offline'; } // no internet: say nothing, keep what is known
  }

  open() { return openUrl(this.newer?.url ?? `${PAGES}/latest`); }
}

export const updates = new Updates();
