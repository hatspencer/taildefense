// The WebGPU device's first frames (src/gpu.ts): the trial passes, or says what the device was
// lost to; the records of a browser that passed or lost, when they stop to count, and a page
// whose storage is blocked. Then a loss in the game: World hears it on both back ends, and
// what the page does about it.
// Run by `npm run check`.
import { load } from './bundle.mts';

const { afterLoss, firstFrame, markFailed, markProven, webgpuFailed, webgpuProven } = await load<typeof import('../src/gpu.ts')>('gpu.ts');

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
function session(value: () => unknown): void {
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get: value });
}
function store() {
  const m = new Map<string, string>();
  return { m, s: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } } };
}
function empty(): Map<string, string> {
  const { m, s } = store();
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

// td keeps one record of each for every browser on the machine: one's loss is not the other's.
ua = 'Firefox/150';
markProven();
ua = 'Chrome/161';
markFailed();
ua = 'Firefox/150';
want("another browser's loss leaves the proof", webgpuProven(), true);
want("another browser's loss is not this one's", webgpuFailed(), false);
ua = 'Chrome/161';

for (const junk of ['{', '1', 'null', '{"ua":"Chrome/161"}']) {
  empty().set('td.webgpu-failed', junk);
  want(`a record of ${junk}`, webgpuFailed(), false);
}

storage(() => { throw new Error('blocked'); });
markProven();
markFailed();
want('blocked storage: not proven', webgpuProven(), false);
want('blocked storage: not failed', webgpuFailed(), false);

// A loss in the game, on World's own onDeviceLost with a stand-in for three's renderer.
const { World } = await load<typeof import('../src/scene/world.ts')>('scene/world.ts');
const settle = () => new Promise<void>((ok) => { setTimeout(ok, 0); });
function hear(renderer: unknown): string[] {
  const heard: string[] = [];
  World.prototype.onDeviceLost.call({ renderer } as never, (msg) => heard.push(msg));
  return heard;
}
function lostEvent(statusMessage: string): Event {
  return Object.assign(new Event('webglcontextlost', { cancelable: true }), { statusMessage });
}
{
  const canvas = new EventTarget();
  const heard = hear({ domElement: canvas, backend: { gl: { isContextLost: () => false } } });
  await settle();
  want('WebGL2 that lives', heard.length, 0);
  canvas.dispatchEvent(lostEvent('driver reset'));
  await settle();
  want('WebGL2 lost', heard.join(), 'driver reset');
}
{
  // Lost while the page still loads, before anyone listens; its event may be yet to come.
  const canvas = new EventTarget();
  const heard = hear({ domElement: canvas, backend: { gl: { isContextLost: () => true } } });
  canvas.dispatchEvent(lostEvent(''));
  await settle();
  want('WebGL2 lost before the page listens, told once', heard.join(), 'unknown reason');
}
for (const [reason, times] of [['unknown', 1], ['destroyed', 0]] as const) {
  const heard = hear({ domElement: new EventTarget(), backend: { device: { lost: Promise.resolve({ reason, message: 'gone' }) } } });
  await settle();
  want(`WebGPU lost, ${reason}`, heard.length, times);
}

// What the page does about it.
{
  const local = empty(), tab = store();
  session(() => tab.s);
  markProven();
  want('WebGL2 lost: reloads', afterLoss('WebGL2'), true);
  want('WebGL2 lost: nothing held against WebGPU', webgpuFailed(), false);
  want('WebGL2 lost: the proof stays', webgpuProven(), true);
  now += 30_000;
  want('WebGL2 lost again after the reload: no loop', afterLoss('WebGL2'), false);
  now += 30_000;
  want('and again after the player reloads', afterLoss('WebGL2'), false);
  now += 10 * 60_000;
  want('WebGL2 lost much later: reloads', afterLoss('WebGL2'), true);
  want('WebGL2 losses kept out of localStorage', [...local.keys()].join(), 'td.webgpu-proven');

  // The back end below is another matter: WebGPU's loss does not use up WebGL2's reload.
  const other = store();
  session(() => other.s);
  want('WebGPU lost: reloads', afterLoss('WebGPU'), true);
  want('WebGPU lost: is kept', webgpuFailed(), true);
  want('then WebGL2 lost: reloads', afterLoss('WebGL2'), true);

  session(() => { throw new Error('blocked'); });
  want('WebGL2 lost, storage blocked: a loop would go unseen', afterLoss('WebGL2'), false);
}

if (bad) process.exit(1);
console.log('gpu: ok');
