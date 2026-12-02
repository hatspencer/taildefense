// The survivor's torso on its aim spring (src/scene/spring.ts, as heroes.ts sets it): after
// quick jumps of the aim it settles on the aim, where the old spring, its goal unwrapped against
// its own output, spun on without end; random runs of jumps at frame rates from 20 to 240 Hz
// all settle; and a survivor turning round and round for a long game keeps its numbers near ±π.
// Run by `npm run check`.
import { AngleSpring, Spring, wrapAngle } from '../src/scene/spring.ts';

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`spring: ${what}`); bad++; }
}

// The aim spring's constants in heroes.ts.
const F = 4.5, Z = 0.75, R = 1.6;
// The old way: the goal unwrapped against the spring's own output.
const old = (s: Spring, dt: number, a: number) => s.update(dt, s.y + wrapAngle(a - s.y));
const now = (s: AngleSpring, dt: number, a: number) => s.update(dt, a);

// Steps of [aim, frames held], then the last aim held 3 s; whether it settled on the aim.
function settles<S extends Spring>(s: S, step: (s: S, dt: number, a: number) => number, hz: number, seq: [number, number][]): boolean {
  const dt = 1 / hz;
  for (const [a, n] of seq) for (let i = 0; i < n; i++) step(s, dt, a);
  const a = seq[seq.length - 1][0];
  for (let i = 0; i < 3 * hz; i++) step(s, dt, a);
  return Number.isFinite(s.y) && Math.abs(s.v) < 0.01 && Math.abs(wrapAngle(s.y - a)) < 0.01;
}

const cases: [string, number, [number, number][]][] = [
  ['0, 2.52 for 3 frames, -1.82 at 144 Hz', 144, [[0, 30], [2.52, 3], [-1.82, 1]]],
  ['2.13, 2.13, 1.87, 1.87, -1.81, -1.81, -0.25 at 120 Hz', 120, [[2.13, 2], [1.87, 2], [-1.81, 2], [-0.25, 1]]],
];
for (const [what, hz, seq] of cases) {
  // The case must be one that caught the old spring, or it tests nothing.
  want(`${what}: the old spring settles, so the case no longer shows the spin`, !settles(new Spring(F, Z, R), old, hz, seq));
  want(`${what}: does not settle`, settles(new AngleSpring(F, Z, R), now, hz, seq));
}

// Random runs of four jumps, each held 1 to 6 frames, from a seeded generator.
let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 2 ** 32; };
const spun: string[] = [];
for (const hz of [20, 30, 60, 144, 240]) {
  let n = 0;
  for (let k = 0; k < 600; k++) {
    const seq: [number, number][] = [[0, 10]];
    for (let j = 0; j < 4; j++) seq.push([(rnd() * 2 - 1) * Math.PI, 1 + Math.floor(rnd() * 6)]);
    if (!settles(new AngleSpring(F, Z, R), now, hz, seq)) n++;
  }
  if (n) spun.push(`${n} at ${hz} Hz`);
}
want(`random jumps left it spinning: ${spun.join(', ')}`, spun.length === 0);

// An hour of turning one way at a turn a second, the aim given unwrapped: the spring's numbers
// stay within a turn of zero, and it follows.
{
  const s = new AngleSpring(F, Z, R);
  const dt = 1 / 60;
  let most = 0, a = 0;
  for (let i = 0; i < 3600 * 60; i++) { a += 2 * Math.PI * dt; s.update(dt, a); most = Math.max(most, Math.abs(s.y)); }
  want(`turning for an hour took y to ${most.toFixed(1)}`, most < 2 * Math.PI);
  want(`turning for an hour left it ${wrapAngle(s.y - a).toFixed(2)} off the aim`, Math.abs(wrapAngle(s.y - a)) < 0.5);
}

if (bad) process.exit(1);
console.log('spring: the aim spring settles after quick jumps of the aim at 20 to 240 Hz, and stays near ±π turning for an hour');
