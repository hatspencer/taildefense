// The night's light (src/nightlight.ts): by day the lights are the day's exactly; each
// difficulty's night is darker than the one before; a flashlight on hard and brutal reaches no
// further than its holder sees; and the teammates' beams go to the nearest two that can reach
// the view, without swapping back and forth or jumping from one to another. Run by
// `npm run check`.
import { BeamPicker, beamReach, ease, FILL_DAY, FLASH_REACH, HEMI_DAY, type Holder, mood, nightDepth, POOL_REACH, poolReach, SUN_DAY } from '../src/nightlight.ts';
import { survivorSight } from '../src/sight.ts';

let bad = 0;
const check = (ok: boolean, what: string) => { if (!ok) { bad++; console.error(`nightlight: FAIL ${what}`); } };

// Day is the day as it was, on every difficulty.
for (const depth of [0, 0.5, 1, 2]) {
  const d = mood(0, depth);
  check(d.sun === SUN_DAY && d.hemi === HEMI_DAY && d.fill === FILL_DAY && d.grade === 0 && d.flash === 0 && d.lamp === 0,
    `by day at depth ${depth} the lights are the day's (${JSON.stringify(d)})`);
}
// Easy and normal, hard, brutal: each darker, and the beams the light.
check(nightDepth(0, 0) === 0 && nightDepth(7, 0) === 1 && nightDepth(3, 11) === 2, 'normal, hard and brutal have depths 0, 1 and 2');
const [normal, hard, brutal] = [0, 1, 2].map((d) => mood(1, d));
const ambient = (m: ReturnType<typeof mood>) => m.sun + m.hemi + m.fill;
check(ambient(normal) < ambient(mood(0, 0)) * 0.5, 'a normal night is well darker than the day');
check(ambient(hard) < ambient(normal) * 0.7 && ambient(brutal) < ambient(hard) * 0.6, 'hard is darker than normal, brutal darker still');
// The night ends: from a full night (and brutal's depth) the break reaches day exactly, at
// any frame rate, in a few seconds, and stays there; and night falls all the way too.
for (const hz of [30, 60, 144, 240]) {
  let m = 1, depth = 2, t = 0;
  while ((m !== 0 || depth !== 0) && t < 30) { m = ease(m, 0, 1 / hz); depth = ease(depth, 0, 1 / hz); t += 1 / hz; }
  check(m === 0 && depth === 0 && t < 8, `at ${hz} Hz day comes in ${t.toFixed(2)} s (m ${m}, depth ${depth})`);
  for (let i = 0; i < 100; i++) m = ease(m, 0, 1 / hz);
  check(m === 0, `at ${hz} Hz day stays day`);
  let n = 0; t = 0;
  while (n !== 1 && t < 30) { n = ease(n, 1, 1 / hz); t += 1 / hz; }
  check(n === 1 && t < 8, `at ${hz} Hz night falls in ${t.toFixed(2)} s`);
}
check(ease(0.3, 0.3, 0) === 0.3 && ease(1, 0, 10) === 0, 'easing holds at the goal and a long frame arrives');
check(mood(1, 0).pool > 0 && mood(0, 2).pool === 0, 'the light round a survivor is night only');
// The floor: a creep in sight on brutal still gets some light from the sky and the camera's fill.
check(brutal.hemi + brutal.fill > 0.15, `brutal keeps a floor of light (${brutal.hemi + brutal.fill})`);
check(normal.flash > 0 && hard.flash > 0 && brutal.flash > 0, 'the beams are on at night on every difficulty');
check(brutal.flash / ambient(brutal) > hard.flash / ambient(hard) && hard.flash / ambient(hard) > normal.flash / ambient(normal),
  'the darker the night, the more the beams are the light');
// A change of difficulty eases: half way from normal to hard is between the two.
const mid = mood(1, 0.5);
check(mid.sun < normal.sun && mid.sun > hard.sun, 'between two depths the light is between theirs');

// Reach: no further than the holder sees at night on hard and brutal, the scope included, and
// shortened by the weather.
const night = (dark: number, cone: number, rifle: boolean) => survivorSight(dark, cone, true, false, rifle);
check(beamReach(0, night(0, 0, false), 1) === FLASH_REACH, 'easy and normal: the full reach');
check(poolReach(0, night(0, 0, false), 1) === POOL_REACH && poolReach(7, night(7, 0, false), 1) === 7 && poolReach(3, night(3, 11, false), 1) === 3,
  'the light round a survivor is their pool of sight on hard and brutal');
check(poolReach(3, night(3, 11, false), 0.5) === 1.5, 'and shrinks with the weather');
check(beamReach(7, night(7, 0, false), 1) === 7, 'hard: the pool');
check(beamReach(3, night(3, 11, false), 1) === 11 && beamReach(3, night(3, 11, true), 1) === Math.min(FLASH_REACH, 22), 'brutal: the beam, the scope too');
check(beamReach(3, night(3, 11, false), 0.5) === 5.5, 'brutal in fog: the beam shortened');

// The picker.
const view = { x: 0, y: 0, r: 20 };
const mate = (id: number, x: number, ok = true): Holder => ({ id, x, y: 0, ok, reach: 20 });
function settle(p: BeamPicker, mates: Holder[], secs = 2, near = { x: 0, y: 0 }) {
  for (let t = 0; t < secs; t += 1 / 60) p.update(mates, near, view, 1 / 60);
}
const ids = (p: BeamPicker) => p.slots.filter((s) => s.id >= 0 && s.w === 1).map((s) => s.id).sort((a, b) => a - b);
{
  const p = new BeamPicker();
  settle(p, [mate(1, 5), mate(2, 10), mate(3, 15)]);
  check(ids(p).join() === '1,2', `the nearest two get beams (${ids(p)})`);
  // One just nearer than a holder does not take the beam: hysteresis.
  settle(p, [mate(1, 5), mate(2, 10), mate(3, 8)]);
  check(ids(p).join() === '1,2', `one 2 tiles nearer does not take a beam (${ids(p)})`);
  // Clearly nearer, it does, and the old holder's light fades out before the slot moves.
  const mates = [mate(1, 5), mate(2, 10), mate(3, 2)];
  p.update(mates, { x: 0, y: 0 }, view, 1 / 60);
  const slot = p.slots.find((s) => s.id === 2);
  check(!!slot && slot.w < 1 && !p.slots.some((s) => s.id === 3), 'the old holder fades out first, and the slot is not yet the new one\'s');
  settle(p, mates);
  check(ids(p).join() === '1,3', `then the nearer one has it (${ids(p)})`);
}
{
  const p = new BeamPicker();
  settle(p, [mate(1, 5), mate(2, 10)]);
  // Downed, in goggles or aboard: the light fades out and nobody takes it.
  settle(p, [mate(1, 5, false), mate(2, 10)]);
  check(ids(p).join() === '2' && p.slots.filter((s) => s.id >= 0).length === 1, `a downed teammate's beam goes out (${ids(p)})`);
  // Far out of view, with a light that cannot reach it: no beam.
  settle(p, [mate(1, 5), mate(2, 60)]);
  check(ids(p).join() === '1', `a teammate whose light cannot reach the view has none (${ids(p)})`);
  // At the edge of reach, coming and going by a tile, it keeps its beam once it has one.
  settle(p, [mate(1, 5), mate(2, 39)]);
  check(ids(p).join() === '1,2', `one whose light just reaches the view gets a beam (${ids(p)})`);
  settle(p, [mate(1, 5), mate(2, 41)]);
  check(ids(p).join() === '1,2', `and keeps it a tile further out (${ids(p)})`);
}

if (bad) process.exit(1);
console.log('nightlight: ok');
