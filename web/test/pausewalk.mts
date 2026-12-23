// The page's own survivor while the game stands still (src/state.ts and src/predict.ts): with
// the game paused, and after it is over, the host goes on acking steers but walks nobody, so
// the page must hold its hero where the host has it, W held or not. A page that predicted on
// walked off and was pulled back at every ack, a saw of 0.7 tile seven times a second. A
// stand-in host at the real one's tick rate, a link's delay away, takes the page's steers and
// answers as internal/netplay does; the hero is watched where he is drawn. Run by
// `npm run check`.
import { load } from './bundle.mts';
import { type Me, type Step, type World, lapseTicks, steerTurns, walkTick } from '../src/predict.ts';

const { Game } = await load<typeof import('../src/state.ts')>('state.ts');

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { bad++; console.error(`pausewalk: ${what}`); }
}

const RATE = 30, TICK = 1000 / RATE, DT = Math.fround(1 / RATE), LAPSE = lapseTicks(DT);
const STEER_EVERY = 120; // input.ts
const W = 256, START = 20;
const WAVE = 1, OVER = 2; // protocol.ts Phase, a const enum

// The page reads the clock itself when an ack arrives.
let clock = 0;
performance.now = () => clock;

const open: World = { blocked: () => false, wreck: () => false, weather: 0, amt: 0, fence: null };

interface Sample { t: number; x: number; host: number }
interface Plan {
  ms: number; // how long to run
  oneWay: number; // the link's delay each way, ms
  held: [number, number][]; // when W is held, from and to
  paused?: [number, number]; // when the host has the game paused
  over?: number; // when the game is over
}

// run plays the plan and returns where the hero was drawn, 60 times a second, and where the
// host had him then.
function run(plan: Plan): Sample[] {
  const g = new Game();
  g.reset({ t: 'welcome', w: W, h: 64, tickRate: RATE, sites: [], you: 0 } as unknown as Parameters<typeof g.reset>[0]);
  g.setTerrain(new Uint8Array(W * 64));

  // The host: its survivor, the steer they walk by and the ticks since it came.
  const s: Step = { x: START, y: 20, st: 1, winded: false };
  let tick = 100, steering = false, turns = 0, since = 0, applied = 0, dirty = false;
  const me: Me = {
    x: 0, y: 0, stamina: 1, winded: false, slow: 0, buff: 0, buffLeft: 0, cur: 0, gear: [0, 0, 0, 0],
    alive: true, stunned: false, held: false, airborne: false, aboard: false, art: 0, look: 0,
  };
  const up: { at: number; seq: number; on: boolean; turns: number }[] = [];
  const down: { at: number; go: () => void }[] = [];

  const out: Sample[] = [];
  let seq = 0, sentAt = -1e9, walking = false, nextTick = 7, nextDraw = 0, n = 0;
  const send = (on: boolean) => {
    g.predict.sent('steer', ++seq, clock, 0, on);
    up.push({ at: clock + plan.oneWay, seq, on, turns: steerTurns(0) });
  };
  for (let t = 0; t < plan.ms; t++) {
    clock = 5000 + t;
    // The page: a held key is sent again every STEER_EVERY, a release once.
    const held = plan.held.some(([a, b]) => t >= a && t < b);
    if (held && (!walking || clock - sentAt > STEER_EVERY)) { send(true); sentAt = clock; }
    if (!held && walking) send(false);
    walking = held;
    if (t >= nextTick) {
      nextTick += TICK;
      while (up.length && up[0].at <= clock) {
        const c = up.shift()!;
        steering = c.on; applied = c.seq; dirty = true;
        if (c.on) { turns = c.turns; since = 0; }
      }
      const paused = !!plan.paused && t >= plan.paused[0] && t < plan.paused[1], over = plan.over !== undefined && t >= plan.over;
      if (!paused) tick++;
      if (!paused && !over) walkTick(me, 0, steering && since++ < LAPSE, turns, false, open, DT, s);
      const k = tick, x = Math.round(s.x * 8) / 8, y = Math.round(s.y * 8) / 8, ack = dirty ? applied : -1;
      dirty = false;
      // Frames do not come evenly: up to 6 ms late, never out of order.
      const at = clock + plan.oneWay + (n++ * 5) % 7;
      down.push({ at, go: () => {
        const f = g.pending, p = f.players[0];
        f.tick = k; f.phase = over ? OVER : WAVE; f.wave = 3; f.pausedBy = paused ? 1 : -1; f.nPlayers = 1;
        p.id = 0; p.flags = 1 | 2; p.x = x; p.y = y; p.stamina = 1; p.cur = 0; p.look = 0;
        g.advance(clock);
        if (ack >= 0) g.onAck({ t: 'ack', seq: ack, tick: k } as unknown as Parameters<typeof g.onAck>[0]);
      } });
    }
    while (down.length && down[0].at <= clock) down.shift()!.go();
    if (t >= nextDraw && g.cur.nPlayers > 0) {
      nextDraw += 1000 / 60;
      g.interpolate(clock);
      out.push({ t, x: g.prx[0], host: s.x });
    }
  }
  return out;
}

// How far apart the hero was drawn between from and to.
function spread(d: Sample[], from: number, to: number): number {
  const xs = d.filter((s) => s.t >= from && s.t < to).map((s) => s.x);
  return Math.max(...xs) - Math.min(...xs);
}
// The biggest steps between two draws from from to to, back (below 0) and on.
function steps(d: Sample[], from: number, to: number): { back: number; on: number } {
  let back = 0, on = 0;
  for (let i = 1; i < d.length; i++) {
    if (d[i].t < from || d[i].t >= to) continue;
    back = Math.min(back, d[i].x - d[i - 1].x); on = Math.max(on, d[i].x - d[i - 1].x);
  }
  return { back, on };
}
const at = (d: Sample[], t: number) => d.find((s) => s.t >= t)!;

// How long the hero has to settle where the host stopped him, ms; a drawn frame's step while he
// walks is 0.1 tile, and easing over a link's delay of walking makes it more for a moment.
const SETTLE = 800, STILL = 0.005, HOP = 0.3, POS = 1 / 16 + 0.005;

for (const oneWay of [5, 40]) {
  const link = `${2 * oneWay} ms round trip`;

  // W held into a pause, through it and out of it; the second pause outlasts the replay's ring.
  for (const long of [2000, 9000]) {
    const from = 1000, to = from + long, what = `W held through a ${long / 1000} s pause, ${link}`;
    const d = run({ ms: to + 1500, oneWay, held: [[200, 1e9]], paused: [from, to] });
    const s = spread(d, from + SETTLE, to);
    want(`${what}: the hero moves over ${s.toFixed(3)} tiles, want him still`, s < STILL);
    const p = at(d, to - 50);
    want(`${what}: drawn at ${p.x.toFixed(3)}, the host has him at ${p.host.toFixed(3)}`, Math.abs(p.x - p.host) < POS);
    const r = steps(d, to - 50, to + 1500);
    want(`${what}: on resuming he is drawn ${r.back.toFixed(3)} back and ${r.on.toFixed(3)} on in one frame, want no hop`, r.back > -STILL && r.on < HOP);
    const e = at(d, to + 1400);
    want(`${what}: he walks again, ${(e.x - p.x).toFixed(2)} tiles in 1.4 s`, e.x - p.x > 7 && e.x >= e.host - POS);
  }

  // W pressed and let go while the game is paused is no step, then or after.
  {
    const d = run({ ms: 4500, oneWay, held: [[1500, 2500]], paused: [1000, 3000] });
    const s = spread(d, 500, 4500);
    want(`W tapped in a pause, ${link}: the hero moves over ${s.toFixed(3)} tiles, want him still`, s < STILL);
  }

  // W let go in a pause: he stands where the pause caught him once it ends.
  {
    const d = run({ ms: 4500, oneWay, held: [[200, 2000]], paused: [1000, 3000] });
    const s = spread(d, 1000 + SETTLE, 4500);
    want(`W let go in a pause, ${link}: the hero moves over ${s.toFixed(3)} tiles, want him still`, s < POS);
  }

  // The game over with W held: the host's ticks go on, its survivors do not.
  {
    const d = run({ ms: 4000, oneWay, held: [[200, 1e9]], over: 1000 });
    const s = spread(d, 1000 + SETTLE, 4000);
    want(`W held after the game is over, ${link}: the hero moves over ${s.toFixed(3)} tiles, want him still`, s < STILL);
  }
}

if (bad > 0) process.exit(1);
console.log('pausewalk: the hero stands while the game is paused or over, and walks on from there');
