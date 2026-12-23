// The windows the HUD redraws under the pointer (patch in src/hud/dom.ts): an element pressed
// before a redraw must not do something else after it. A wall mended under a press on Repair is
// not sold, the generator's last tier paid for does not set off the Overload, a gun bought does
// not move the next gun's Buy onto another; and Sell asks before it sells. The real Hud,
// Controller and Armory on a small stand-in DOM. Run by `npm run check`.
import { load } from './bundle.mts';

let bad = 0;
function want(what: string, got: unknown, wanted: unknown): void {
  const g = JSON.stringify(got), w = JSON.stringify(wanted);
  if (g !== w) { console.error(`card: ${what}: ${g}, want ${w}`); bad++; }
}

type Any = any;
// Enough of a DOM for el and patch. Markup set as innerHTML stays one text node.
class Txt {
  nodeName = '#text';
  parent: Elem | null = null;
  nodeValue: string;
  constructor(s: string) { this.nodeValue = s; }
  get textContent() { return this.nodeValue; }
  remove() { this.parent?.drop(this); }
}
type Kid = Elem | Txt;
class Elem {
  nodeName: string;
  parent: Elem | null = null;
  childNodes: Kid[] = [];
  attrs = new Map<string, string>();
  onclick: (() => void) | null = null;
  style = {};
  dataset = new Proxy({}, {
    get: (_t, k) => this.attrs.get(`data-${String(k)}`),
    set: (_t, k, v) => { this.attrs.set(`data-${String(k)}`, String(v)); return true; },
  });
  classList = {
    contains: (c: string) => this.className.split(' ').includes(c),
    add: (c: string) => { this.classList.toggle(c, true); },
    toggle: (c: string, on: boolean) => {
      const s = new Set(this.className.split(' ').filter(Boolean));
      if (on) s.add(c); else s.delete(c);
      this.className = [...s].join(' ');
    },
  };
  constructor(tag: string) { this.nodeName = tag.toUpperCase(); }
  get attributes() { return [...this.attrs].map(([name, value]) => ({ name, value })); }
  hasAttribute(n: string) { return this.attrs.has(n); }
  getAttribute(n: string) { return this.attrs.get(n) ?? null; }
  setAttribute(n: string, v: string) { this.attrs.set(n, v); }
  removeAttribute(n: string) { this.attrs.delete(n); }
  get className() { return this.attrs.get('class') ?? ''; }
  set className(v: string) { this.attrs.set('class', v); }
  get title() { return this.attrs.get('title') ?? ''; }
  set title(v: string) { this.attrs.set('title', v); }
  get disabled() { return this.attrs.has('disabled'); }
  set disabled(on: boolean) { if (on) this.attrs.set('disabled', ''); else this.attrs.delete('disabled'); }
  get textContent(): string { return this.childNodes.map((k) => k.textContent).join(''); }
  set textContent(s: string) { for (const k of [...this.childNodes]) k.remove(); if (s) this.insertBefore(new Txt(s), null); }
  set innerHTML(s: string) { this.textContent = s; }
  get lastChild(): Kid | null { return this.childNodes.at(-1) ?? null; }
  drop(k: Kid) { this.childNodes.splice(this.childNodes.indexOf(k), 1); k.parent = null; }
  remove() { this.parent?.drop(this); }
  appendChild(k: Kid) { this.insertBefore(k, null); }
  insertBefore(k: Kid, at: Kid | null) {
    k.remove();
    this.childNodes.splice(at ? this.childNodes.indexOf(at) : this.childNodes.length, 0, k);
    k.parent = this;
  }
  replaceChild(k: Kid, old: Kid) { this.insertBefore(k, old); old.remove(); }
  buttons(): Elem[] {
    return this.childNodes.flatMap((k) => k instanceof Txt ? [] : k.nodeName === 'BUTTON' ? [k] : k.buttons());
  }
}

const g = globalThis as Any;
const page = new EventTarget() as Any;
Object.assign(page, { innerWidth: 1600, innerHeight: 900, matchMedia: () => ({ matches: false, addEventListener() {} }) });
g.window = page;
g.localStorage = { getItem: () => null, setItem() {} };
g.location = { hash: '', search: '' };
g.HTMLElement = Elem;
g.document = { createElement: (t: string) => new Elem(t), body: new Elem('body') };
let now = 10_000;
performance.now = () => now;

const { Controller } = await load<typeof import('../src/controller.ts')>('controller.ts');
page.__THREE__ = page.__THREE_NODES__ = undefined; // each bundle brings its own three, which warns of the last
const { Hud } = await load<typeof import('../src/hud/hud.ts')>('hud/hud.ts');
const { Armory } = await load<typeof import('../src/hud/armory.ts')>('hud/armory.ts');

// A click whose press came before the redraw: the browser gives it to the element only if it is
// still on the page, and to no button that is disabled.
function release(b: Elem, root: Elem): void { if (root.buttons().includes(b) && !b.disabled) b.onclick?.(); }
function find(root: Elem, word: string): Elem {
  const b = root.buttons().find((x) => x.textContent.startsWith(word));
  if (!b) throw new Error(`no ${word} button`);
  return b;
}
const words = (root: Elem): string[] => root.buttons().map((b) => b.textContent.split(' ')[0]);

// --- the structure card: 0 the generator, 3 a wall, 4 another, 5 a gate ---
const CORE = 0, WALL = 3, WALL2 = 4, GATE = 5, K_CORE = 1, K_WALL = 3, K_GATE = 4;
const def = (name: string): Any => ({ name, desc: '', price: 20, upgrade: [30, 40, 50], upgradable: name !== 'Generator', w: 1, h: 1 });
const kinds = [K_CORE, 2, 2, K_WALL, K_WALL, K_GATE];
const f: Any = {
  phase: 1, tier: 2, tierPaid: 1550, tierCost: 1600, overloadReady: true, coreWait: 0, fixWait: 0,
  nStructs: 6, sKind: kinds, sAlive: kinds.map(() => 1), sGhost: kinds.map(() => 0), sOwner: kinds.map(() => 1),
  sHp: kinds.map(() => 300), sMaxHp: kinds.map(() => 300), sLevel: kinds.map(() => 0), sOpen: kinds.map(() => 0), sEvo: kinds.map(() => 0),
  sX: kinds.map(() => 0), sY: kinds.map(() => 0), sLv: new Uint8Array(64), player: () => ({ name: 'ann' }),
};
const me: Any = { id: 1, gold: 5000, flags: 0xff };
const wd: Any = {
  you: 1, structs: [def(''), def('Generator'), def('Armory'), def('Wall'), def('Gate')],
  maxStructLevel: 3, repairCostPerHP: 0.1, repairShare: 0.5, sellFraction: 0.5, maxLevel: 5,
  tiers: { step: 100, max: 3, pylon: 2, evolve: 3, evolveAt: 12, overload: 3, overloadReach: 9 },
};
const sent: Any[] = [], said: string[] = [];
const ctl = new Controller({ me: () => me, welcome: wd, cur: f } as Any, (c) => sent.push(c), {} as Any, { ping() {} } as Any);
ctl.onToast = (t) => { said.push(t); };
const hud: Any = Object.create(Hud.prototype);
const card = new Elem('div');
Object.assign(hud, { ctl, card, cardKey: '', buildCard: false });
const draw = (): void => hud.updateCard();
function select(id: number): void { ctl.sel = { t: 'struct', id }; sent.length = said.length = 0; now += 10_000; draw(); }

for (const [name, id] of [['wall', WALL], ['gate', GATE]] as const) {
  f.sHp[id] = 200;
  select(id);
  const slots = words(card), rp = find(card, 'Repair'), at = card.buttons().indexOf(rp);
  release(rp, card);
  want(`${name}: Repair repairs`, sent, [{ op: 'repair', s: id }]);
  sent.length = 0;
  f.sHp[id] = 300; draw();
  release(rp, card);
  want(`${name}: mended under a press on Repair, nothing is sent`, sent, []);
  release(card.buttons()[at], card);
  want(`${name}: nor by a click on that place a moment late`, [sent, said], [[], []]);
  want(`${name}: every button keeps its place`, words(card), slots);
  want(`${name}: Repair is off while it is whole`, find(card, 'Repair').disabled, true);
}

// Sell asks, and says so on the button; a second click soon after sells.
select(WALL);
const sl = find(card, 'Sell');
release(sl, card); draw();
want('the first click on Sell only asks', sent, []);
want('it says what the second does', said, ['Click again to sell the wall for 10g']);
want('the button asks', [find(card, 'Sell') === sl, sl.classList.contains('armed'), sl.textContent.startsWith('Sell?')], [true, true, true]);
now += 1600; draw();
want('it stops asking', [sl.classList.contains('armed'), sl.textContent.startsWith('Sell?')], [false, false]);
release(sl, card); draw();
want('a second click too late asks again', [sent.length, said.length], [0, 2]);
select(WALL); release(find(card, 'Sell'), card);
ctl.sel = { t: 'struct', id: WALL2 }; draw();
release(find(card, 'Sell'), card); draw();
want('asked about one wall, a click does not sell another', sent, []);
now += 300;
release(find(card, 'Sell'), card);
want('a second click sells', [sent, ctl.sel], [[{ op: 'sell', s: WALL2 }], null]);

// The last tier paid in, Pay in goes and the Overload is alone in its row.
select(CORE);
f.tier = 2; draw();
const pay = find(card, 'Pay');
f.tier = 3; draw();
want('the last tier brings the Overload', words(card).includes('Overload'), true);
release(pay, card);
want('the last tier paid under a press on Pay in, the Overload is not set off', sent, []);

// --- the armory: a gun bought puts its evolution's row in above the guns after it ---
const gun = (name: string): Any => ({ name, fire: 'auto', range: 9, price: 100, ult: { name: 'x' }, costs: [], values: [], evolve: [{ name: 'a', desc: '' }, { name: 'b', desc: '' }], evoCost: 100 });
const shopMe: Any = { ...me, flags: 0xffff, owned: 1, cur: 0, look: 0, levels: new Array(64).fill(0), evo: new Array(16).fill(0), gear: [], abLevel: [], medkits: 0, flares: 0, ult: 0 };
const shopWd: Any = { ...wd, difficulty: { id: 0 }, tracks: ['damage'], weapons: ['Pistol', 'Shotgun', 'Rifle', 'SMG'].map(gun), abilities: [], gear: [] };
const shop: Any = { me: () => shopMe, armoryOpen: true, openArmory() {}, send: (c: Any) => sent.push(c), game: { welcome: shopWd, cur: { phase: 1 } } };
const root = new Elem('div');
const armory = new Armory(root as Any, shop);
armory.update();
const buys = root.buttons().filter((b) => b.textContent.startsWith('Buy'));
want('three guns to buy', buys.length, 3);
sent.length = 0;
shopMe.owned |= 1 << 1; armory.update();
release(buys[1], root); release(buys[2], root);
want('a gun bought, a press on the next ones still buys them', sent, [{ op: 'buyWeapon', w: 2 }, { op: 'buyWeapon', w: 3 }]);

if (bad) process.exit(1);
console.log('card: a redraw never turns one button into another, and Sell asks first');
process.exit(0);
