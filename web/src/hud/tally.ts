// The HUD's moving numbers and bars, and the spring curves its animations ease by. Pure: no DOM,
// so test/hudfeel.mts runs them on a fake clock. juice.ts draws them.
import { Spring } from '../scene/spring';

// How long a counting number takes to reach its value after the last change, in ms.
export const TALLY_MS = 400;
// The counting spring's angular frequency: critically damped, it has (1 + wT)e^-wT of the way
// left at T = TALLY_MS, about 1%, and the last step is taken at T exactly.
const TALLY_W = 6.6 / (TALLY_MS / 1000);

// Tally is a number shown counting towards its value on a critically damped spring: it never
// passes the value, it carries its speed over a new change, and it shows the value itself
// TALLY_MS after the last change. Only what is drawn counts; the value is always `value`.
export class Tally {
  // The true value, the last one set.
  value = 0;
  private x0 = 0; private v0 = 0; private at = 0; private moving = false; private known = false;

  // set gives the tally its value at now (ms). It counts there only with motion; without, or on
  // the first value, it is there at once. Returns the change's sign: 1 up, -1 down, 0 none.
  set(v: number, now: number, motion = true): number {
    if (!this.known) { this.known = true; this.value = v; return 0; }
    if (v === this.value) return 0;
    const dir = v > this.value ? 1 : -1;
    if (!motion) { this.value = v; this.moving = false; return dir; }
    // Carry the shown value and its speed into the new count.
    const [x, s] = this.state(now);
    this.x0 = x; this.v0 = s; this.at = now; this.value = v; this.moving = true;
    return dir;
  }

  // shown is the whole number to draw at now.
  shown(now: number): number {
    if (!this.moving) return this.value;
    const [x] = this.state(now);
    return Math.round(x);
  }

  // busy while the drawn number differs from the value; it stops for good at TALLY_MS.
  busy(now: number): boolean { return this.moving && now - this.at < TALLY_MS; }

  // reset forgets the value: the next set is there at once (a new game, a reconnect).
  reset(): void { this.known = false; this.moving = false; }

  // The spring's position and speed at now, from the last change: x(t) = g + (c1 + c2 t)e^-wt.
  private state(now: number): [number, number] {
    if (!this.moving) return [this.value, 0];
    const t = (now - this.at) / 1000;
    if (t * 1000 >= TALLY_MS) return [this.value, 0];
    const g = this.value, w = TALLY_W, c1 = this.x0 - g, c2 = this.v0 + w * c1, e = Math.exp(-w * t);
    let x = g + (c1 + c2 * t) * e;
    const s = (c2 - w * (c1 + c2 * t)) * e;
    // Never past the value, nor back past where this count began.
    const lo = Math.min(this.x0, g), hi = Math.max(this.x0, g);
    x = Math.min(hi, Math.max(lo, x));
    return [x, s];
  }
}

// How long the lost segment of a bar holds what was lost before it drains, and how long the
// drain takes, in ms.
export const LAG_HOLD = 320, LAG_DRAIN = 360, BASE_HOLD = 600;

// LagBar is the lost segment behind a bar: when the bar falls it keeps showing where the bar was
// for LAG_HOLD (or the hold it is made with), then drains down to the bar on a critically damped curve over LAG_DRAIN. A fall
// while it shows adds to it, from where it is. A rise covers it at once.
export class LagBar {
  // The bar, 0..1.
  frac = 1;
  private from = 1; private at = 0; private known = false;
  private moving = true;
  // hold: ms the segment holds before it drains.
  constructor(private hold = LAG_HOLD) {}

  // set gives the bar's fill at now. motion false: the segment holds, then is gone at once.
  // Returns true when the bar fell.
  set(frac: number, now: number, motion = true): boolean {
    this.moving = motion;
    if (!this.known) { this.known = true; this.frac = this.from = frac; return false; }
    if (frac === this.frac) return false;
    const fell = frac < this.frac;
    if (fell) {
      // From what shows now: a second hit while it drains keeps the segment from jumping back.
      this.from = Math.max(this.lost(now), this.frac);
      this.at = now;
    }
    this.frac = frac;
    if (!fell && frac >= this.lost(now)) this.from = frac;
    return fell;
  }

  // lost is the segment's right edge at now, at least the bar's own.
  lost(now: number): number {
    const t = now - this.at - this.hold;
    if (t <= 0) return Math.max(this.frac, this.from);
    if (t >= LAG_DRAIN || !this.moving) return this.frac;
    // Critically damped from rest, with 1% left at LAG_DRAIN, and the bar exactly at its end.
    const w = 6.6 / LAG_DRAIN, k = (1 + w * t) * Math.exp(-w * t);
    return Math.max(this.frac, this.frac + (this.from - this.frac) * k);
  }

  // busy while a segment shows.
  busy(now: number): boolean { return this.lost(now) > this.frac; }

  reset(): void { this.known = false; }
}

// Meters are what the HUD counts and lags for one game: this player's gold, their health bar
// and the generator's. reset forgets them all, on every welcome (a join, a restart, a rejoin),
// so a new game's first values are simply shown: no count down from the last game's gold, no
// segment for the health it ended on.
export class Meters {
  readonly gold = new Tally();
  readonly hp = new LagBar();
  // The generator's holds past the chip's own 450 ms hit flash, which hides it while it shows.
  readonly base = new LagBar(BASE_HOLD);
  reset(): void { this.gold.reset(); this.hp.reset(); this.base.reset(); }
}

// --- spring curves, for CSS linear() and the Web Animations API ---

// settleCurve is a spring's step response from 0 to 1 (f Hz, damping z), sampled n times over
// ms: past 1 by its overshoot, then settling on 1, which the last sample is.
export function settleCurve(f: number, z: number, ms: number, n = 24): number[] {
  const s = new Spring(f, z, 0, 0), dt = ms / 1000 / n, out = [0];
  for (let i = 1; i < n; i++) out.push(s.update(dt, 1));
  out.push(1);
  return out;
}

// impulseCurve is a spring kicked from rest at 0 (f Hz, damping z), sampled n times over ms and
// scaled so its peak is 1: out to 1, back through 0 and swinging smaller, ending at 0.
export function impulseCurve(f: number, z: number, ms: number, n = 24): number[] {
  const s = new Spring(f, z, 0, 0), dt = ms / 1000 / n, out = [0];
  s.kick(1);
  for (let i = 1; i < n; i++) out.push(s.update(dt, 0));
  out.push(0);
  let peak = 0;
  for (const v of out) peak = Math.max(peak, v);
  return out.map((v) => (peak > 0 ? v / peak : 0));
}

// snapCurve rounds a curve to whole steps of 1/px: a move of px pixels eased by it lands on
// whole pixels only.
export function snapCurve(c: number[], px: number): number[] {
  const k = Math.max(1, Math.round(Math.abs(px)));
  return c.map((v) => Math.round(v * k) / k);
}

// linearEasing writes a curve as a CSS linear() easing. stepped holds each value until the
// next sample instead of sliding to it, so a snapped curve stays on whole pixels between them.
export function linearEasing(c: number[], stepped = false): string {
  const n = c.length - 1, pc = (i: number) => `${+(i / n * 100).toFixed(2)}%`, v = (x: number) => +x.toFixed(4);
  if (!stepped) return `linear(${c.map(v).join(', ')})`;
  const parts: string[] = [];
  for (let i = 0; i < n; i++) parts.push(`${v(c[i])} ${pc(i)} ${pc(i + 1)}`);
  parts.push(`${v(c[n])} 100%`);
  return `linear(${parts.join(', ')})`;
}
