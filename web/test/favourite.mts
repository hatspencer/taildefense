// The favourite taunt (TAUNT_FAVOURITE, the welcome's tauntFavourite): what a double tap of J
// and a click on the HUD's taunt slot send, and what the hint after one tap and the slot's
// tooltip say. The real Input, Controller and Hud, on a stand-in page: J goes down and up as
// window events. Run by `npm run check`.
import { load } from './bundle.mts';

let bad = 0;
function want(what: string, got: unknown, wanted: unknown): void {
  const g = JSON.stringify(got), w = JSON.stringify(wanted);
  if (g !== w) { console.error(`favourite: ${what}: ${g}, want ${w}`); bad++; }
}

// An element that takes whatever the HUD does to it: a property set is kept, one never set is
// a further element, and a call gives an element.
type Any = any;
function fake(own: Record<string | symbol, unknown> = {}): Any {
  const f = new Proxy(function () {} as Any, {
    get(_t, k) {
      if (k in own) return own[k];
      if (k === Symbol.toPrimitive) return () => '';
      if (k === Symbol.iterator) return function* () {};
      if (k === 'then') return undefined;
      return own[k] = fake();
    },
    set(_t, k, v) { own[k] = v; return true; },
    has: () => true,
    apply: () => fake(),
    construct: () => fake(),
  });
  return f;
}
const page = new EventTarget() as Any;
Object.assign(page, { innerWidth: 1600, innerHeight: 900, matchMedia: () => fake() });
const g = globalThis as Any;
g.window = page;
g.addEventListener = page.addEventListener.bind(page);
g.localStorage = { getItem: () => null, setItem() {} };
g.location = { hash: '', search: '' };
g.document = fake({ createElement: () => fake(), activeElement: null });
g.ResizeObserver = g.MutationObserver = class { observe() {} disconnect() {} };
g.requestAnimationFrame = () => 0;
g.setInterval = () => 0; // the HUD's own clocks would keep the test alive

const { Controller } = await load<typeof import('../src/controller.ts')>('controller.ts');
page.__THREE__ = page.__THREE_NODES__ = undefined; // each bundle brings its own three, which warns of the last
const { Input } = await load<typeof import('../src/input.ts')>('input.ts');
page.__THREE__ = page.__THREE_NODES__ = undefined;
const { Hud } = await load<typeof import('../src/hud/hud.ts')>('hud/hud.ts');

const SCUM = 6, ON = 1 << SCUM | 1 << 1;

function key(type: string, at: number): void {
  const e = new Event(type) as Any;
  Object.assign(e, { key: 'j', code: 'KeyJ', repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false });
  Object.defineProperty(e, 'timeStamp', { value: at });
  page.dispatchEvent(e);
}

const me = { id: 1, x: 5, y: 5, flags: 3, aboard: false, tauntLines: ON, tauntCool: 0 };
const welcome: Any = { taunt: { cool: 12, radius: 12, time: 5 } };
const sent: unknown[] = [], toasts: string[] = [], hints: string[] = [], cues: unknown[] = [];
const game: Any = { me: () => me, welcome, cur: { phase: 1, evac: {} }, prx: [], pry: [], evac: {} };
const ctl = new Controller(game, (c) => sent.push(c), fake(), fake());
ctl.onToast = (t: string) => { toasts.push(t); };
ctl.onCue = ((name: string, _x: number, _y: number, _k: unknown, line?: number) => cues.push([name, line ?? null])) as Any;
const input = new Input(fake(), ctl, fake(), fake({ flash: (t: string) => hints.push(t), windowsShown: () => 0, chatOpen: () => false, navKey: () => false, buildCard: false }));
const hud = new Hud(fake(), ctl) as Any;
const slot = hud.taunt.root;

let t = 1000;
function twice(): unknown[] {
  sent.length = cues.length = toasts.length = 0;
  t += 5000;
  key('keydown', t); key('keyup', t + 60); key('keydown', t + 200); key('keyup', t + 260);
  return [...sent];
}
function click(): unknown[] { sent.length = 0; slot.onclick(); return [...sent]; }
// One tap, and the clock run past the double tap's window.
function hint(): string {
  hints.length = 0; t += 5000;
  key('keydown', t); key('keyup', t + 60);
  (input as Any).tauntTick(t + 450);
  return hints.join('|');
}
const tip = (): string => hud.tauntTip();

for (const [name, fav, mask, cmd, words] of [
  ['no favourite, or an older td', undefined, ON, { op: 'taunt' }, 'a random taunt'],
  ['a favourite', 'scum', ON, { op: 'taunt', line: SCUM }, 'your favourite taunt (scum)'],
  ['the first line', 'fuck-you', 1, { op: 'taunt', line: 0 }, 'your favourite taunt (fuck-you)'],
  ['a favourite that is off', 'scum', 1 << 1, { op: 'taunt' }, 'a random taunt (your favourite, scum, is off)'],
  ['a line this page does not know', 'headshot', ON, { op: 'taunt' }, 'a random taunt'],
] as const) {
  welcome.tauntFavourite = fav; me.tauntLines = mask;
  want(`${name}: J twice`, twice(), [cmd]);
  want(`${name}: shouted on the key as sent`, cues, [['taunt', 'line' in cmd ? cmd.line : null]]);
  want(`${name}: a click on the slot`, click(), [cmd]);
  want(`${name}: the hint`, hint(), `J again for ${words}, hold to pick one`);
  want(`${name}: the tooltip`, tip().includes(`or click here, for ${words}.`), true);
  want(`${name}: one tap sends nothing`, sent.length, 1);
}
// No line on: nothing sent, and a word of where to turn one on, favourite or not.
welcome.tauntFavourite = 'scum'; me.tauntLines = 0;
want('no line on: J twice sends nothing', twice(), []);
want('no line on: it says so', toasts.length === 1 && toasts[0].startsWith('no taunt lines on'), true);
want('no line on: a click sends nothing', click(), []);
want('no line on: the hint', hint().startsWith('no taunt lines on'), true);

if (bad) process.exit(1);
console.log('favourite: a double tap, the slot, the hint and the tooltip agree');
process.exit(0);
