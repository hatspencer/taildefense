// The detail governor (src/scene/detail.ts) against made-up frame times: a machine that keeps
// up stays at full detail, one that is too slow steps down until it keeps up without
// see-sawing, and one that detail cannot help keeps its picture. Run by `npm run check`.
import { Detail } from '../src/scene/detail.ts';

(globalThis as unknown as { window: { devicePixelRatio: number } }).window = { devicePixelRatio: 2 };

function rig(pin?: number) {
  const creeps = { farFrom: 45, farShadows: true, nearShadows: true, drawnNear: 0, drawnFar: 0 };
  const size = { x: 2048, y: 2048, set(a: number, b: number) { this.x = a; this.y = b; } };
  const world = {
    pixel: 0, dpr: 2, night: 0, sun: { shadow: { mapSize: size } }, setDprCap(c: number) { this.dpr = c; },
    mates: true, lamp: true, beamMap: 1024,
    setNightShadows(m: boolean, l: boolean, b: number) { this.mates = m; this.lamp = l; this.beamMap = b; },
  };
  // The governor only reads and sets these fields; the casts stand in for the real classes.
  const d = new Detail(world as never, creeps as never, pin);
  return { d, creeps, world };
}

// Runs for secs of simulated time, each frame as long as ms(level) says; returns the share of
// frames spent at each level and the number of level changes.
function run(d: Detail, secs: number, ms: (level: number) => number) {
  let t = 0, changes = 0, last = d.level;
  const at = new Map<number, number>();
  let n = 0;
  while (t < secs * 1000) {
    const dt = ms(d.level);
    t += dt;
    d.frame(t, dt);
    at.set(d.level, (at.get(d.level) ?? 0) + 1); n++;
    if (d.level !== last) { changes++; last = d.level; }
  }
  for (const [k, v] of at) at.set(k, v / n);
  return { at, changes };
}

// The steps that act by day, below level l: the night's (1 to 3) do nothing then, so the
// made-up frame times go by these.
const day = (l: number) => Math.max(0, l - 3);

let failed = 0;
const check = (ok: boolean, what: string) => { if (!ok) { failed++; console.error(`detail: FAIL ${what}`); } };

{
  const { d } = rig();
  const r = run(d, 120, () => 16.7);
  check(d.level === 0 && r.changes === 0, `a machine at 60 fps stays at full detail (level ${d.level}, ${r.changes} changes)`);
}
{
  // 32 ms at full detail, 4 ms less a step: it keeps up from the third.
  const { d, creeps, world } = rig();
  const r = run(d, 300, (l) => 32 - 4 * day(l));
  check(day(d.level) >= 3, `a slow machine steps down until it keeps up (level ${d.level})`);
  if (process.env.VERBOSE) console.log('slow machine', d.level, r.changes, [...r.at]);
  check(r.changes <= 8, `and does not see-saw (${r.changes} changes in 5 minutes)`);
  check(creeps.farFrom < 45 && world.dpr < 2, 'its levels take effect');
}
{
  // 34 ms whatever the detail: a 30 Hz display, or a CPU held up elsewhere.
  const { d } = rig();
  const r = run(d, 600, () => 34);
  check((r.at.get(0) ?? 0) > 0.9, `a machine detail cannot help keeps full detail most of the time (${((r.at.get(0) ?? 0) * 100).toFixed(0)}%)`);
}
{
  // Slow for a minute (a big fight), then fast again: back to full detail.
  const { d } = rig();
  let t = 0;
  run(d, 300, (l) => { t += 1; return t < 2000 ? 32 - 4 * day(l) : 12; });
  check(d.level === 0, `detail comes back once there is headroom (level ${d.level})`);
}
{
  const { d, creeps } = rig(6);
  run(d, 60, () => 50);
  check(d.level === 6 && creeps.nearShadows === false, `#detail=6 pins the level (level ${d.level})`);
}
{
  // The first step reaches creeps at the default zoom (the camera about 25 back on 1080p, the
  // creeps on screen 22 to 28 from it), or it buys nothing but the far shadows.
  const { creeps } = rig(4);
  check(creeps.farFrom + 2 < 25 && creeps.farShadows === false, `#detail=4 puts the far model inside the default view (from ${creeps.farFrom})`);
}
{
  // The props thin out one step with each of the day's steps, as when those were the
  // governor's levels 1 to 5 (wasteland.ts KEEP), and the night's steps leave them alone.
  const want = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 1], [5, 2], [6, 3], [7, 4], [8, 5]];
  for (const [level, props] of want) {
    const { d } = rig(level);
    check(d.current.props === props && d.current.propShadows === props < 3,
      `#detail=${level} keeps props step ${props} (got ${d.current.props}, shadows ${d.current.propShadows})`);
  }
}
{
  // The pixel view draws one to one already: the drawing-buffer steps still thin the props.
  const { d, world } = rig();
  world.pixel = 3;
  run(d, 300, (l) => 32 - 4 * day(l));
  check(day(d.level) >= 3 && d.current.props >= 3, `under the pixel view the governor still steps down (level ${d.level})`);
}
{
  // By day the night's shadow steps do nothing and are passed by.
  const { d } = rig();
  const r = run(d, 300, (l) => 32 - 4 * day(l));
  check(!r.at.has(1) && !r.at.has(2) && !r.at.has(3), `by day the night's shadow steps are passed by (levels ${[...r.at.keys()]})`);
}
{
  // At night the teammates' beams' shadows go first, then the lamp's, and your own beam's
  // map last of the night's.
  const { d, world } = rig();
  world.night = 1;
  // Each step buys 4 ms of a 32 ms frame.
  let t = 0;
  const step = () => { const ms = 32 - 4 * d.level; t += ms; d.frame(t, ms); };
  while (t < 120000 && d.level < 1) step();
  check(d.level === 1 && !world.mates && world.lamp && world.beamMap === 1024, `at night the teammates' shadows go first (level ${d.level})`);
  while (t < 240000 && d.level < 2) step();
  check(d.level === 2 && !world.lamp && world.beamMap === 1024, `then the lamp's (level ${d.level})`);
  while (t < 360000 && d.level < 3) step();
  check(d.level === 3 && world.beamMap === 512, `then your own beam's map (level ${d.level})`);
}
{
  // A machine slowed only by the night's shadows: the night's steps are reached and kept, and
  // the day's, which buy nothing, are not.
  const { d, world } = rig();
  world.night = 1;
  const r = run(d, 600, (l) => 34 - 4 * Math.min(l, 3));
  check(d.level === 3 && (r.at.get(3) ?? 0) > 0.8, `at night the night's steps are reached when only they help (level ${d.level}, ${(((r.at.get(3) ?? 0)) * 100).toFixed(0)}% at 3)`);
}
{
  // A step taken just before nightfall is not judged on the night's dearer frames.
  const { d, world } = rig();
  let t = 0, low = Infinity, fell = -1;
  while (t < 120000) {
    const ms = (world.night ? 30 : 26) - 4 * day(d.level);
    t += ms; d.frame(t, ms);
    if (fell < 0 && d.level > 0) { fell = t; world.night = 1; }
    if (fell >= 0 && t - fell < 20000) low = Math.min(low, d.level);
  }
  check(fell >= 0 && low >= 4, `a step judged across nightfall is not taken back for it (lowest level after ${low})`);
}
{
  // Day after a night spent at level 3 (the teammates' and the lamp's shadows off): neither stuck
  // there nor stepping on a level that changes nothing by day, whether there is headroom or not.
  for (const fast of [true, false]) {
    const { d, world } = rig();
    world.night = 1;
    let t = 0;
    while (t < 360000 && d.level < 3) { const ms = 32 - 4 * d.level; t += ms; d.frame(t, ms); }
    world.night = 0;
    // The first frame of day drops the night's steps, which look the same as none by day.
    t += 16; d.frame(t, 16);
    check(d.level === 0, `at dawn the night's steps fall away (level ${d.level})`);
    let idle = 0, last = d.level;
    const end = t + 300000;
    while (t < end) {
      const ms = fast ? 12 : 40 - 5 * day(d.level);
      t += ms; d.frame(t, ms);
      if (d.level !== last) { if (day(d.level) === day(last)) idle++; last = d.level; }
    }
    check(idle === 0 && (fast ? d.level === 0 : day(d.level) > 0),
      `by day after a night at level 3, ${fast ? 'with headroom' : 'too slow'}: level ${d.level}, ${idle} steps that change nothing`);
  }
}
if (failed) process.exit(1);
console.log('detail: governor holds on its runs');
