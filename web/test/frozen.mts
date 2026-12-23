// What the page plays while the world stands still (src/sound/sound.ts, ambience.ts). The host
// sends a frame every tick of a pause and after the end, each with the flags its creeps froze
// with: a blow that was landing is heard once, not again and again, and the dead's groans, a
// boss's roar and your heart wait for the world to go on. Run by `npm run check`.
import { load } from './bundle.mts';
import type { Frame } from '../src/protocol.ts';

let now = 1000;
Object.assign(globalThis, { window: { addEventListener() {} }, document: { hidden: false } });
performance.now = () => now;

const { Sound } = await load<typeof import('../src/sound/sound.ts')>('sound/sound.ts');
const { Game } = await load<typeof import('../src/state.ts')>('state.ts');

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`frozen: ${what}`); bad++; }
}

// protocol.ts's, const enums and flags the bundles do not export.
const WAVE = 1, OVER = 2, STRIKE = 128, CONNECTED = 1, ALIVE = 2;
// Creep kinds: a small one that strikes, a big one, a boss.
const SHAMBLER = 0, BRUTE = 3, ABOMINATION = 5;
const TICK = 50;

interface Creep { id: number; kind?: number; x?: number; flags?: number }
interface Scene { creeps: Creep[]; hp?: number; phase?: number; paused?: boolean }

// A page with its sound on, which counts what it is asked to play.
function page() {
  const game = new Game(), sound = new Sound(70), plays = new Map<string, number>();
  game.reset({ t: 'welcome', w: 100, h: 100, tickRate: 20, you: 1, sites: [], weapons: [], creeps: [], core: { x: 50, y: 50 } } as unknown as Parameters<typeof game.reset>[0]);
  Object.defineProperty(sound.synth, 'ready', { value: true });
  sound.synth.play = (name: string) => { plays.set(name, (plays.get(name) ?? 0) + 1); };
  sound.synth.loop = () => null;
  const look = (x: number) => { Object.assign(sound, { lx: x, ly: 50 }); };
  look(50);
  return {
    look,
    // Sends the scene for n ticks.
    send(s: Scene, n = 1): void {
      for (let k = 0; k < n; k++) {
        const f: Frame = game.pending;
        f.phase = s.phase ?? WAVE; f.pausedBy = s.paused ? 1 : -1;
        // After the end the host's tick still counts; in a pause it stands.
        f.tick = game.cur.tick + (s.paused ? 0 : 1);
        f.nPlayers = 1;
        Object.assign(f.players[0], { id: 1, flags: ALIVE | CONNECTED, x: 50, y: 50, hp: s.hp ?? 100, maxHp: 100 });
        f.nCreeps = s.creeps.length;
        s.creeps.forEach((c, i) => {
          f.cId[i] = c.id; f.cKind[i] = c.kind ?? SHAMBLER; f.cX[i] = c.x ?? 52; f.cY[i] = 50; f.cHp[i] = 255; f.cFlags[i] = c.flags ?? 0;
        });
        now += TICK;
        game.advance(now);
        sound.onFrame(game);
      }
    },
    count: (name: string) => plays.get(name) ?? 0,
    // Every play whose name starts with prefix: groans and roars are named by kind.
    sum: (prefix: string) => [...plays].reduce((n, [k, v]) => n + (k.startsWith(prefix) ? v : 0), 0),
  };
}

const FROZEN: [string, Partial<Scene>][] = [['in a pause', { paused: true }], ['after the end', { phase: OVER }]];
for (const [when, still] of FROZEN) {
  for (const [kind, name] of [[SHAMBLER, 'strike'], [BRUTE, 'strikeBig']] as const) {
    // A blow landing in the last tick before the world stood still.
    const p = page(), blow = { creeps: [{ id: 7, kind, flags: STRIKE }] };
    p.send({ creeps: [{ id: 7, kind }] }, 5);
    p.send(blow);
    want(`${name} plays ${p.count(name)} times as it lands, not once`, p.count(name) === 1);
    p.send({ ...blow, ...still }, 100);
    want(`${name} plays ${p.count(name)} times over 5 s ${when}, not once`, p.count(name) === 1);
  }
  {
    // The blow lands in the first still frame the page gets: the one that ends the game (the
    // generator falling to it), or the last before a pause lost on the way.
    const p = page();
    p.send({ creeps: [{ id: 7 }] }, 5);
    p.send({ creeps: [{ id: 7, flags: STRIKE }], ...still }, 100);
    want(`a blow first seen ${when} plays ${p.count('strike')} times, not once`, p.count('strike') === 1);
  }
  {
    // One that landed out of earshot, and the camera brought to it.
    const p = page(), blow = { creeps: [{ id: 7, flags: STRIKE }] };
    p.look(1000);
    p.send({ creeps: [{ id: 7 }] }, 5);
    p.send(blow);
    p.look(50);
    p.send({ ...blow, ...still }, 100);
    want(`a blow out of earshot plays ${p.count('strike')} times once the camera is there ${when}`, p.count('strike') === 0);
  }
  {
    // A page opened with the world already still.
    const p = page();
    p.send({ creeps: [{ id: 7, flags: STRIKE }], ...still }, 100);
    want(`a page opened ${when} plays an old blow ${p.count('strike')} times`, p.count('strike') === 0);
  }
  {
    // A minute of a boss close by and you nearly dead: heard while the world runs, then not.
    const p = page(), scene = { creeps: [{ id: 7, kind: ABOMINATION }, { id: 8 }], hp: 10 };
    p.send(scene, 1200);
    const groans = p.sum('groan'), roars = p.sum('roar'), hearts = p.count('heart');
    want(`${groans} groans, ${roars} roars and ${hearts} heartbeats in a minute's play`, groans > 5 && roars > 2 && hearts > 20);
    p.send({ ...scene, ...still }, 1200);
    want(`${p.sum('groan') - groans} groans in a minute ${when}`, p.sum('groan') === groans);
    want(`${p.sum('roar') - roars} roars in a minute ${when}`, p.sum('roar') === roars);
    want(`${p.count('heart') - hearts} heartbeats in a minute ${when}`, p.count('heart') === hearts);
    // Resumed, they come again.
    if (still.paused) {
      p.send(scene, 1200);
      want('no groan, roar or heartbeat after a pause', p.sum('groan') > groans && p.sum('roar') > roars && p.count('heart') > hearts);
    }
  }
}

{
  // Every new blow is heard: the same creep's next, after a pause too; a creep first seen as it
  // strikes; and one that has the id of a creep that died striking.
  const p = page(), blow = { creeps: [{ id: 7, flags: STRIKE }] }, rest = { creeps: [{ id: 7 }] };
  p.send({ creeps: [] }, 5);
  p.send(blow);
  want(`a creep first seen striking plays ${p.count('strike')} times`, p.count('strike') === 1);
  p.send({ ...blow, paused: true }, 40);
  p.send(rest, 19);
  p.send(blow);
  want(`its next blow makes ${p.count('strike')} plays, not 2`, p.count('strike') === 2);
  p.send({ creeps: [] }, 10);
  p.send(blow);
  want(`a new creep under its id makes ${p.count('strike')} plays, not 3`, p.count('strike') === 3);
}

if (bad) { console.error(`frozen: ${bad} failed`); process.exit(1); }
console.log('frozen: a blow is heard once, and the dead, a boss and your heart keep quiet while the world stands still');
