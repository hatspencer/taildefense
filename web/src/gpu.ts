// What this browser's WebGPU has shown of itself, and the trial of its first frames. Some
// browser and driver pairs (Chrome on Linux) hand out a device that starts well and is lost
// just after it first draws. Found out behind the splash, that costs a moment and the page goes
// on with WebGL2; found out later, it costs a reload and a second splash.

import { flags } from './flags';

const FAILED = 'td.webgpu-failed', PROVEN = 'td.webgpu-proven';
// How long a loss is held against WebGPU: a new driver can cure it without a new browser.
const FAILED_FOR = 30 * 24 * 3600 * 1000;
// How long after its first frame is done a device is watched.
const TRIAL_MS = 200;

// Both records are kept from game to game (flags.ts), one of each for every browser on this
// machine. They name the browser's version, whose update may bring or cure the fault.
export function webgpuFailed(): boolean {
  try {
    const r = JSON.parse(flags.getItem(FAILED) ?? 'null') as { ua: string; at: number } | null;
    return !!r && r.ua === navigator.userAgent && Math.abs(Date.now() - r.at) < FAILED_FOR;
  } catch { return false; } // storage blocked, or not ours
}

export function webgpuProven(): boolean {
  try { return flags.getItem(PROVEN) === navigator.userAgent; } catch { return false; }
}

// A loss takes back the proof too: when the 30 days are over, WebGPU goes on trial again.
export function markFailed(): void {
  try {
    // Another browser's proof stands.
    if (webgpuProven()) flags.removeItem(PROVEN);
    flags.setItem(FAILED, JSON.stringify({ ua: navigator.userAgent, at: Date.now() }));
  } catch { /* storage blocked */ }
}

export function markProven(): void {
  try { flags.setItem(PROVEN, navigator.userAgent); } catch { /* storage blocked */ }
}

// When this tab last lost its WebGL2 context, and how soon after that a loss counts as again.
const CONTEXT_LOST = 'td.webgl-lost', AGAIN_MS = 2 * 60 * 1000;

// Notes a GPU lost in the game, and says whether the page reloads by itself. WebGPU's record
// puts the reload on WebGL2, so it cannot loop. WebGL2 has nothing below it and says nothing of
// WebGPU: it reloads as it is, but not when this tab lost its context a moment ago too.
// sessionStorage, since the loop would be this tab's; with storage blocked a loop would go
// unseen, so then the player reloads.
export function afterLoss(backend: 'WebGPU' | 'WebGL2'): boolean {
  if (backend === 'WebGPU') { markFailed(); return true; }
  try {
    const last = Number(sessionStorage.getItem(CONTEXT_LOST) ?? NaN);
    sessionStorage.setItem(CONTEXT_LOST, String(Date.now()));
    return !(Math.abs(Date.now() - last) < AGAIN_MS);
  } catch { return false; } // storage blocked
}

// The parts of a GPUDevice the trial needs.
export interface TrialDevice {
  lost: Promise<{ message: string }>;
  queue: { onSubmittedWorkDone(): Promise<unknown> };
}

// Draws once on dev and watches it until ms after the GPU is done with that. Resolves to
// what the device was lost to, or null when it lives.
export async function firstFrame(dev: TrialDevice, draw: () => void, ms = TRIAL_MS): Promise<string | null> {
  draw();
  // A lost device may fail the wait, and says so in lost as well.
  const lived = dev.queue.onSubmittedWorkDone().catch(() => {})
    .then(() => new Promise<null>((ok) => { setTimeout(() => ok(null), ms); }));
  return Promise.race([dev.lost.then((i) => i.message || 'unknown reason'), lived]);
}
