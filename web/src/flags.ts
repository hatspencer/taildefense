// The few things the page remembers from one game to the next: that the first steps were shown,
// the pixel view, and what this browser's WebGPU has done. In a game td keeps them (/flags in
// web/PROTOCOL.md): it serves every game on a new port, and localStorage goes by the port too,
// so what the page kept there was gone the next game. The demo has no td and keeps them in
// localStorage, as does a page td does not answer.

// The keys td takes (internal/config/page.go); it refuses any other.
export type FlagKey = 'td.firstrun' | 'td.pixel' | 'td.webgpu-failed' | 'td.webgpu-proven';

// td's flags as this page last knew them; null where localStorage keeps them.
let kept: Map<string, string> | null = null;
let url = '';
// The last write to td: each waits for the one before, so two of one key land in order.
let last: Promise<unknown> = Promise.resolve();

// loadFlags takes this machine's flags from td. Before it, and when td gives none, they are
// localStorage's.
export async function loadFlags(token: string): Promise<void> {
  kept = null;
  url = `/flags?token=${encodeURIComponent(token)}`;
  try {
    const r = await fetch(url);
    if (r.ok) kept = new Map(Object.entries((await r.json()) as Record<string, string>));
  } catch { /* td is away: the socket says so to the player */ }
}

function save(key: FlagKey, value: string): void {
  const to = url;
  // keepalive: the page may reload right after a lost WebGPU device. A write that fails costs
  // the next game the flag, no more.
  last = last.then(() => fetch(to, { method: 'POST', body: JSON.stringify({ key, value }), headers: { 'Content-Type': 'application/json' }, keepalive: true })).catch(() => {});
}

// Storage's own calls. Like it, they throw where the browser blocks localStorage.
export const flags = {
  getItem(key: FlagKey): string | null { return kept ? kept.get(key) ?? null : localStorage.getItem(key); },
  setItem(key: FlagKey, value: string): void {
    if (!kept) { localStorage.setItem(key, value); return; }
    kept.set(key, value);
    save(key, value);
  },
  removeItem(key: FlagKey): void {
    if (!kept) { localStorage.removeItem(key); return; }
    kept.delete(key);
    save(key, '');
  },
};
