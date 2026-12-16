// The HUD's moving numbers and bars (src/hud/tally.ts) on a fake clock: the gold counting to its
// value never passes it and lands on it within TALLY_MS of the last change, also under a steady
// income; without motion it is there at once; the lost segment of a bar holds, drains and covers
// on a rise; and the spring curves for the animations start, peak and end where they should.
// Run by `npm run check`.
import { load } from './bundle.mts';

const { LAG_DRAIN, LAG_HOLD, LagBar, Meters, TALLY_MS, Tally, impulseCurve, linearEasing, settleCurve, snapCurve } = await load<typeof import('../src/hud/tally.ts')>('hud/tally.ts');

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`hudfeel: ${what}`); bad++; }
}

// The first value is there at once; a gain counts up, monotonic, never past it, and is the
// value at TALLY_MS.
{
  const t = new Tally();
  want('the first value counted', t.set(100, 0) === 0 && t.shown(0) === 100 && !t.busy(0));
  want('a gain not said as one', t.set(250, 1000) === 1);
  want('the value is not the true one at once', t.value === 250);
  let last = 100, mono = true, past = false;
  for (let ms = 1000; ms <= 1000 + TALLY_MS; ms += 8) {
    const s = t.shown(ms);
    if (s < last) mono = false;
    if (s > 250) past = true;
    last = s;
  }
  want('the count went back down', mono);
  want('the count passed the value', !past);
  want('the count did not start from the old value', t.shown(1000) === 100);
  want(`not at the value at ${TALLY_MS} ms: ${t.shown(1000 + TALLY_MS)}`, t.shown(1000 + TALLY_MS) === 250 && !t.busy(1000 + TALLY_MS));
  want('halfway already there: no count to see', t.shown(1000 + TALLY_MS / 4) < 250);
}

// A purchase counts down, and a fall while counting up turns without passing either end.
{
  const t = new Tally();
  t.set(500, 0);
  want('a fall not said as one', t.set(300, 10) === -1);
  let ok = true;
  for (let ms = 10; ms <= 10 + TALLY_MS; ms += 5) { const s = t.shown(ms); if (s > 500 || s < 300) ok = false; }
  want('the count down left 300..500', ok && t.shown(10 + TALLY_MS) === 300);
  t.set(900, 1000);
  t.set(400, 1100);
  let in1 = true;
  for (let ms = 1100; ms <= 1100 + TALLY_MS; ms += 5) { const s = t.shown(ms); if (s < 400 || s > 900) in1 = false; }
  want('a turn mid-count left what it was counting between', in1 && t.shown(1100 + TALLY_MS) === 400);
}

// A steady income, a change every 100 ms: the count keeps close behind and is the value
// TALLY_MS after the last one.
{
  const t = new Tally();
  t.set(0, 0);
  let worst = 0;
  for (let k = 1; k <= 30; k++) {
    t.set(k * 10, k * 100);
    for (let ms = k * 100; ms < (k + 1) * 100; ms += 10) worst = Math.max(worst, t.value - t.shown(ms));
  }
  want(`a steady income left the count ${worst} behind`, worst <= 25);
  want('not at the value after the income stopped', t.shown(3000 + TALLY_MS) === 300);
}

// Without motion, the value at once, and reset makes the next value the first.
{
  const t = new Tally();
  t.set(10, 0);
  t.set(90, 5, false);
  want('without motion a count was drawn', t.shown(5) === 90 && !t.busy(5));
  t.reset();
  want('after a reset the next value counted', t.set(5, 10) === 0 && t.shown(10) === 5);
}

// The lost segment: held at the old fill for LAG_HOLD, drained down to the bar by LAG_HOLD +
// LAG_DRAIN, never under the bar; a second hit while it drains grows it from where it is; a
// rise covers it.
{
  const b = new LagBar();
  b.set(1, 0);
  want('a first value showed a segment', !b.busy(0));
  want('a fall not said as one', b.set(0.6, 100));
  want('the segment did not hold', b.lost(100) === 1 && b.lost(100 + LAG_HOLD) === 1);
  let mono = true, last = 1;
  for (let ms = 100 + LAG_HOLD; ms <= 100 + LAG_HOLD + LAG_DRAIN; ms += 6) {
    const l = b.lost(ms);
    if (l > last || l < 0.6) mono = false;
    last = l;
  }
  want('the drain went up or under the bar', mono);
  want('the drain did not end on the bar', b.lost(100 + LAG_HOLD + LAG_DRAIN) === 0.6 && !b.busy(100 + LAG_HOLD + LAG_DRAIN));
  // Hit again mid-drain: from where it was, not from the top.
  b.set(1, 2000); b.set(0.7, 3000);
  const mid = 3000 + LAG_HOLD + LAG_DRAIN / 3, was = b.lost(mid);
  b.set(0.4, mid);
  want('a second hit jumped the segment back up', Math.abs(b.lost(mid) - was) < 1e-9 && was < 1 && was > 0.7);
  want('a second hit did not hold again', b.lost(mid + LAG_HOLD - 1) === was);
  // A rise past it covers it at once.
  b.set(0.95, mid + 10);
  want('a heal left a segment', !b.busy(mid + 10));
  // Without motion: held, then gone at once.
  const c = new LagBar();
  c.set(1, 0); c.set(0.5, 0, false);
  want('without motion the segment did not hold', c.lost(LAG_HOLD - 1) === 1);
  want('without motion the segment drained', c.lost(LAG_HOLD + 1) === 0.5);
}

// A new game or a rejoin (Meters.reset on the welcome): the last game's 3000 gold does not count
// down to the new game's 200, and the health and generator it ended on leave no segment.
{
  const m = new Meters();
  m.gold.set(3000, 0); m.hp.set(1, 0); m.base.set(1, 0);
  m.gold.set(3100, 50); m.hp.set(0.2, 60); m.base.set(0.4, 60);
  m.reset();
  want('a new game\'s gold said as a fall', m.gold.set(200, 100) === 0);
  want(`a new game's gold counted: ${m.gold.shown(100)}`, m.gold.shown(100) === 200 && !m.gold.busy(100));
  want('a new game\'s health said as a fall', !m.hp.set(1, 100) && !m.hp.busy(100));
  want('a new game\'s generator kept the last game\'s segment', !m.base.set(0.5, 100) && !m.base.busy(100) && m.base.lost(100) === 0.5);
  // Without the reset, the same values would have counted and lagged: the test sees the change.
  const n = new Meters();
  n.gold.set(3000, 0); n.hp.set(0.2, 0);
  want('without a reset the gold did not count', n.gold.set(200, 100) === -1 && n.gold.busy(100));
}

// The curves: a settle starts at 0, overshoots a little and ends on 1; an impulse starts and
// ends at 0 and peaks at 1; snapped to 2px, only halves; linear() written with every sample.
{
  const s = settleCurve(3.6, 0.55, 420);
  const peak = Math.max(...s);
  want(`a settle curve's ends: ${s[0]}, ${s[s.length - 1]}`, s[0] === 0 && s[s.length - 1] === 1);
  want(`a settle overshoots ${peak}`, peak > 1.02 && peak < 1.3);
  const i = impulseCurve(3.2, 0.45, 380);
  want(`an impulse curve's ends and peak: ${i[0]} ${i[i.length - 1]} ${Math.max(...i)}`, i[0] === 0 && i[i.length - 1] === 0 && Math.max(...i) === 1);
  want('an impulse that does not swing back', Math.min(...i) < 0);
  const p = snapCurve(i, 2);
  want('a snapped curve off the half pixels', p.every((v) => Number.isInteger(v * 2)));
  const e = linearEasing([0, 0.5, 1]);
  want(`linear(): ${e}`, e === 'linear(0, 0.5, 1)');
  const st = linearEasing([0, 0.5, 1], true);
  want(`stepped linear(): ${st}`, st === 'linear(0 0% 50%, 0.5 50% 100%, 1 100%)');
}

if (bad) { console.error(`hudfeel: ${bad} failed`); process.exit(1); }
console.log('hudfeel: the gold counts and lands, the lost segment holds and drains, and the springs end where they should');
