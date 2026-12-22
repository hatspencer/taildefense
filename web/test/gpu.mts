// The WebGPU device's first frames (src/gpu.ts): the trial passes, or says what the device was
// lost to; the records of a browser that passed or lost, when they stop to count, and a page
// whose storage is blocked. Run by `npm run check`.
import { firstFrame, markFailed, markProven, webgpuFailed, webgpuProven } from '../src/gpu.ts';

let bad = 0;
function want(what: string, got: unknown, wanted: unknown): void {
  if (got !== wanted) { console.error(`gpu: ${what}: ${got}, want ${wanted}`); bad++; }
}

const DAY = 24 * 3600 * 1000;
let now = Date.now(), ua = 'Chrome/159';
Date.now = () => now;
Object.defineProperty(globalThis, 'navigator', { configurable: true, get: () => ({ userAgent: ua }) });
function storage(value: () => unknown): void {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: value });
}
function empty(): Map<string, string> {
  const m = new Map<string, string>();
  const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
  storage(() => s);
  return m;
}

// A device whose GPU is done with the frame when done settles, and that lose loses.
function device(done: Promise<unknown> = Promise.resolve()) {
  let lose!: (message: string) => void;
  const lost = new Promise<{ message: string }>((ok) => { lose = (message) => ok({ message }); });
  return { dev: { lost, queue: { onSubmittedWorkDone: () => done } }, lose };
}
const after = (ms: number, f: () => void) => { setTimeout(f, ms); };

{
  let drawn = 0;
  want('a device that lives', await firstFrame(device().dev, () => { drawn++; }, 5), null);
  want('frames drawn on trial', drawn, 1);
}
{
  const d = device();
  want('a device lost as it draws', await firstFrame(d.dev, () => d.lose('bad image'), 1000), 'bad image');
}
{
  const d = device();
  want('a device lost some ms later', await firstFrame(d.dev, () => after(20, () => d.lose('')), 1000), 'unknown reason');
}
{
  // The GPU is slow with the first frame: the watch starts when it is done with it.
  let done!: () => void;
  const d = device(new Promise<void>((ok) => { done = ok; }));
  want('a slow device lost after its frame', await firstFrame(d.dev, () => { after(60, done); after(80, () => d.lose('late')); }, 50), 'late');
}
{
  const d = device(Promise.reject(new Error('lost')));
  want('a wait that fails with the loss', await firstFrame(d.dev, () => after(5, () => d.lose('gone')), 1000), 'gone');
}

empty();
want('a new browser is not proven', webgpuProven(), false);
want('a new browser has not failed', webgpuFailed(), false);
markProven();
want('proven, the next load skips the trial', webgpuProven(), true);
ua = 'Chrome/160';
want('a new version is on trial again', webgpuProven(), false);

markProven();
markFailed();
want('a loss is kept', webgpuFailed(), true);
want('a loss takes back the proof', webgpuProven(), false);
now += 29 * DAY;
want('29 days on', webgpuFailed(), true);
now += 2 * DAY;
want('31 days on', webgpuFailed(), false);
markFailed();
ua = 'Chrome/161';
want('a new version gets another try', webgpuFailed(), false);

for (const junk of ['{', '1', 'null', '{"ua":"Chrome/161"}']) {
  empty().set('td.webgpu-failed', junk);
  want(`a record of ${junk}`, webgpuFailed(), false);
}

storage(() => { throw new Error('blocked'); });
markProven();
markFailed();
want('blocked storage: not proven', webgpuProven(), false);
want('blocked storage: not failed', webgpuFailed(), false);

if (bad) process.exit(1);
console.log('gpu: ok');
