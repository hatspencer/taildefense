// What this browser's WebGPU has shown of itself, and the trial of its first frames. Some
// browser and driver pairs (Chrome on Linux) hand out a device that starts well and is lost
// just after it first draws. Found out behind the splash, that costs a moment and the page goes
// on with WebGL2; found out later, it costs a reload and a second splash.

const FAILED = 'td.webgpu-failed', PROVEN = 'td.webgpu-proven';
// How long a loss is held against WebGPU: a new driver can cure it without a new browser.
const FAILED_FOR = 30 * 24 * 3600 * 1000;
// How long after its first frame is done a device is watched.
const TRIAL_MS = 200;

// Kept in localStorage, not sessionStorage: that is the tab's own, so each new tab would find
// the fault again. Both records name the browser's version, whose update may bring or cure it.
export function webgpuFailed(): boolean {
  try {
    const r = JSON.parse(localStorage.getItem(FAILED) ?? 'null') as { ua: string; at: number } | null;
    return !!r && r.ua === navigator.userAgent && Math.abs(Date.now() - r.at) < FAILED_FOR;
  } catch { return false; } // storage blocked, or not ours
}

export function webgpuProven(): boolean {
  try { return localStorage.getItem(PROVEN) === navigator.userAgent; } catch { return false; }
}

// A loss takes back the proof too: when the 30 days are over, WebGPU goes on trial again.
export function markFailed(): void {
  try {
    localStorage.removeItem(PROVEN);
    localStorage.setItem(FAILED, JSON.stringify({ ua: navigator.userAgent, at: Date.now() }));
  } catch { /* storage blocked */ }
}

export function markProven(): void {
  try { localStorage.setItem(PROVEN, navigator.userAgent); } catch { /* storage blocked */ }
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
