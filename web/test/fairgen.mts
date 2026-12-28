// The fair's generator by ear (src/sound/sound.ts). It is a switch: while it runs its site's
// searched bit is up, and the host sends a BlastKind.Fair every 20 s for the dead it draws, the
// same blast as the one it is switched on with. The page once rang the church's bell for each, all
// game. Now the engine is a loop, heard near it while the bit is up and the world runs; the switch
// and the start are heard as the bit goes up, never for a pulse nor for a generator already
// running when the page joins. Run by `npm run check`.
import { load } from './bundle.mts';
import type { Frame } from '../src/protocol.ts';

let now = 1000;
Object.assign(globalThis, { window: { addEventListener() {} }, document: { hidden: false } });
performance.now = () => now;

const { Sound } = await load<typeof import('../src/sound/sound.ts')>('sound/sound.ts');
const { Game } = await load<typeof import('../src/state.ts')>('state.ts');
const { LOOPS, RECIPES } = await load<typeof import('../src/sound/bank.ts')>('sound/bank.ts');

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`fairgen: ${what}`); bad++; }
}

// protocol.ts's const enums, which the bundles do not export.
const WAVE = 1, OVER = 2, BELL = 11, FAIR = 27, CHURCH = 17, FAIRGEN = 51;
const TICK = 50, PULSE = 400;
// The generator, the second of the map's sites, and the base far from it.
const GEN = { x: 50, y: 50 };

interface Say { on?: boolean; blast?: number; phase?: number; paused?: boolean }

// A page with its sound on, which counts what it is asked to play and the loops it keeps.
function page(first: Say = {}) {
  const game = new Game(), sound = new Sound(70), plays = new Map<string, number>();
  const loops: { name: string; vol: number; on: boolean }[] = [];
  let ear = GEN.x;
  const welcome = () => game.reset({
    t: 'welcome', w: 200, h: 200, tickRate: 20, you: 1, weapons: [], creeps: [], core: { x: 190, y: 190 },
    sites: [
      { kind: CHURCH, x: 20, y: 20, w: 4, h: 6, sx: 22, sy: 22, tier: 0, guard: 0 },
      { kind: FAIRGEN, x: GEN.x - 0.3, y: GEN.y - 0.25, w: 0.6, h: 0.5, sx: GEN.x, sy: GEN.y + 0.8, tier: 0, guard: 0 },
    ],
  } as unknown as Parameters<typeof game.reset>[0]);
  welcome();
  Object.defineProperty(sound.synth, 'ready', { value: true });
  Object.defineProperty(sound.synth, 'now', { get: () => now / 1000 });
  // Whether the engine's start is still sounding, were it left to run.
  let starting = false;
  sound.synth.play = (name: string) => { plays.set(name, (plays.get(name) ?? 0) + 1); if (name === 'fairStart') starting = true; };
  sound.synth.cut = (name: string) => { if (name === 'fairStart') starting = false; };
  sound.synth.loop = (name: string) => {
    const l = { name, vol: 0, on: true };
    loops.push(l);
    return { set: (p) => { l.vol = p.vol; }, stop: () => { l.on = false; } };
  };
  const running = () => loops.filter((l) => l.name === 'fairgen' && l.on);
  const p = {
    sound, welcome,
    // Moves the ears d tiles from the generator.
    stand(d: number): void { ear = GEN.x + d; },
    // Sends n ticks of the generator on or off, the first with a blast at it, each drawn once.
    send(s: Say, n = 1): void {
      for (let k = 0; k < n; k++) {
        const f: Frame = game.pending;
        f.phase = s.phase ?? WAVE; f.pausedBy = s.paused ? 1 : -1;
        f.tick = game.cur.tick + (s.paused ? 0 : 1);
        f.nSites = 2; f.sites[0] = 0; f.sites[1] = s.on ? 0x80 : 0;
        f.nBlasts = k === 0 && s.blast ? 1 : 0;
        if (f.nBlasts) { f.bKind[0] = s.blast!; f.bX[0] = GEN.x; f.bY[0] = GEN.y + 0.8; f.bR[0] = 40; }
        now += TICK;
        game.advance(now);
        sound.onFrame(game);
        // No camera: a sound is placed by its distance alone, in the middle.
        sound.listen(game, null as unknown as Parameters<typeof sound.listen>[1], ear, GEN.y, 30);
      }
    },
    count: (name: string) => plays.get(name) ?? 0,
    starting: () => starting,
    // How many engines are heard, and how loud.
    engines: () => running().length,
    vol: () => running().reduce((v, l) => v + l.vol, 0),
  };
  p.send(first);
  return p;
}

want('the bank has no fairgen loop', LOOPS.has('fairgen') && !!RECIPES.fairgen);
want('the bank has no fairStart', !!RECIPES.fairStart && !LOOPS.has('fairStart'));

{
  // Switched on beside it, then five minutes of its pulses, then off.
  const p = page();
  p.send({}, 20);
  want('an engine is heard with the generator off', p.engines() === 0);
  p.send({ on: true, blast: FAIR });
  want(`switched on, the switch plays ${p.count('switch')} times, not once`, p.count('switch') === 1);
  want(`switched on, the engine's start plays ${p.count('fairStart')} times, not once`, p.count('fairStart') === 1);
  want(`switched on, the bell rings ${p.count('bell')} times`, p.count('bell') === 0);
  p.send({ on: true }, PULSE - 1);
  for (let k = 0; k < 15; k++) p.send({ on: true, blast: FAIR }, PULSE);
  want(`the bell rings ${p.count('bell')} times in 15 pulses`, p.count('bell') === 0);
  want(`the switch plays ${p.count('switch') - 1} times in 15 pulses`, p.count('switch') === 1);
  want(`the start plays ${p.count('fairStart') - 1} times in 15 pulses`, p.count('fairStart') === 1);
  want(`${p.engines()} engines run while it does, not one`, p.engines() === 1 && p.vol() > 0);
  p.send({ on: false });
  want(`${p.engines()} engines run once it is off`, p.engines() === 0);
  want(`switched off, the switch has played ${p.count('switch')} times, not twice`, p.count('switch') === 2);
  want('switched off, the start plays', p.count('fairStart') === 1);
}
{
  // The loop comes in under the start, not at full level with it.
  const p = page();
  p.send({ on: true, blast: FAIR });
  const at = p.vol();
  p.send({ on: true }, 100);
  want(`the loop is at ${at.toFixed(3)} as the engine starts and ${p.vol().toFixed(3)} once it runs`, at < p.vol() * 0.1 && p.vol() > 0);
}
{
  // A page that joins with it running: the engine at once, no switch, no start.
  const p = page({ on: true });
  p.send({ on: true });
  const v = p.vol();
  p.send({ on: true }, 200);
  want('no engine for one who joins', p.engines() === 1 && v > 0 && Math.abs(v - p.vol()) < 1e-6);
  p.send({ on: true, blast: FAIR }, PULSE);
  want(`joining plays ${p.count('switch')} switches, ${p.count('fairStart')} starts and ${p.count('bell')} bells`, p.count('switch') + p.count('fairStart') + p.count('bell') === 0);
}
{
  // Nearby only: quieter by the tile, gone past the fair, back on the way back with no start.
  const p = page({ on: true }), at = (d: number) => { p.stand(d); p.send({ on: true }, 2); return p.vol(); };
  const v = [0, 5, 10, 15, 20].map(at);
  want(`the engine does not fade with distance: ${v.map((x) => x.toFixed(4)).join(' ')}`, v.every((x, i) => i === 0 || x < v[i - 1]));
  want(`at 10 tiles it is ${(v[2] / v[0]).toFixed(3)} of itself, at 20 ${(v[4] / v[0]).toFixed(3)}`, v[2] / v[0] > 0.15 && v[4] / v[0] < 0.05);
  for (const d of [25, 30, 60]) { at(d); want(`an engine is kept ${d} tiles off`, p.engines() === 0); }
  want('no engine on coming back', at(3) > 0 && p.engines() === 1);
  want('coming back plays a switch or a start', p.count('switch') + p.count('fairStart') === 0);
}
{
  // Quiet in a pause and after the end, and silent once a new game is told.
  const p = page({ on: true });
  p.send({ on: true }, 5);
  p.send({ on: true, paused: true }, 5);
  want('the engine runs on in a pause', p.engines() === 0);
  p.send({ on: true }, 5);
  want('the engine does not come back after a pause', p.engines() === 1 && p.count('fairStart') === 0);
  p.send({ on: true, phase: OVER }, 5);
  want('the engine runs on after the end', p.engines() === 0);
  p.send({ on: true }, 5);
  p.sound.reset(); p.welcome();
  want('the engine runs on into a new game', p.engines() === 0);
  p.send({}, 5);
  want('a dark fair in a new game is heard', p.engines() === 0 && p.count('switch') === 0);
}
{
  // What stops the engine stops its start too: switched off again at once (a second survivor's
  // hand on it), a pause, the end, a new game.
  const stops: [string, (p: ReturnType<typeof page>) => void][] = [
    ['switched off', (p) => p.send({ on: false })],
    ['paused', (p) => p.send({ on: true, paused: true })],
    ['the game over', (p) => p.send({ on: true, phase: OVER })],
    ['a new game told', (p) => p.sound.reset()],
  ];
  for (const [when, stop] of stops) {
    const p = page();
    p.send({ on: true, blast: FAIR }, 4);
    want(`the start does not run its course (${when} later)`, p.starting());
    stop(p);
    want(`the start plays on with the fair ${when}`, !p.starting());
  }
}
{
  // The church's bell is still a bell.
  const p = page();
  p.send({ blast: BELL });
  want(`the church's bell rings ${p.count('bell')} times, not once`, p.count('bell') === 1);
}

if (bad) { console.error(`fairgen: ${bad} failed`); process.exit(1); }
console.log('fairgen: the fair\'s generator is an engine heard near it while it runs, and never a bell');
