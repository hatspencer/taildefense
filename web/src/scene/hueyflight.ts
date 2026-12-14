import type { EvacPose } from '../state';

// How the evac Huey moves on screen, apart from its model (heli.ts), so a test can fly it. Its
// path is where the snapshot timeline has it (Game.evac), followed by a critically damped
// spring: the frames' positions come in steps of an eighth of a tile, so a slow Huey would
// otherwise move in jerks, and the timeline's corners between frames would shake the camera
// riding it. Its speed and turn come off the spring, smooth, for its pitch and bank. Once the
// host has it gone, it flies on from where and as fast as it was drawn, climbing away, for
// OUTRO seconds. It bobs and sways while it is off the ground, and sits still on the pad.

export const CRUISE = 10; // the evac's cruising height, alt 1
export const OUTRO = 3.5; // seconds the Huey flies on, climbing away, once the host has it gone
// How far behind the timeline the spring keeps a steady motion, in seconds: its place and
// height, and its heading.
const PATH_TC = 0.2, YAW_TC = 0.15;

const smooth = (k: number): number => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };

// One coordinate chasing a target with velocity v, critically damped (the SmoothDamp of Game
// Programming Gems 4): tc seconds behind a steady motion, and never past one that moves one
// way, as the height coming down onto the pad does.
class Spring {
  p = 0; v = 0;
  set(p: number): void { this.p = p; this.v = 0; }
  to(target: number, tc: number, dt: number): void {
    const w = 2 / tc, x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const off = this.p - target, k = (this.v + w * off) * dt;
    this.v = (this.v - w * k) * e;
    this.p = target + (off + k) * e;
  }
}

export class HueyFlight {
  // The pose drawn: the root on the map (x, y), its height h, its heading (the model's yaw,
  // -yaw), its body's pitch (nose down) and its roll about x, the sway in.
  x = 0; y = 0; h = 0; heading = 0; pitch = 0; roll = 0;
  // The path without the bob: where, how high and which way, and how fast each changes.
  private px = new Spring(); private py = new Spring(); private ph = new Spring(); private yaw = new Spring();
  private started = false;
  private outroAt = 0; private outroV = 0; // when the outro began (0 before), and its speed then

  // Starts over for a new Huey.
  reset(): void { this.started = false; this.outroAt = 0; }

  // Flies along the timeline's pose s at time t (seconds), dt after the last.
  fly(s: EvacPose, t: number, dt: number): void {
    const h = s.alt * CRUISE;
    if (!this.started) {
      this.started = true;
      this.px.set(s.x); this.py.set(s.y); this.ph.set(h); this.yaw.set(s.yaw);
    } else if (dt > 0) {
      this.px.to(s.x, PATH_TC, dt); this.py.to(s.y, PATH_TC, dt);
      this.ph.to(h, PATH_TC, dt); this.yaw.to(s.yaw, YAW_TC, dt);
      if (this.ph.p < 0) this.ph.p = this.ph.v = 0;
    }
    this.outroAt = 0;
    this.draw(t);
  }

  // Flies on after the host has it gone; false once it is out of sight.
  outro(t: number, dt: number): boolean {
    if (!this.outroAt) { this.outroAt = t; this.outroV = Math.hypot(this.px.v, this.py.v); }
    const s = t - this.outroAt;
    if (s > OUTRO) return false;
    // On along its heading at its speed, picking up to 12 tiles a second at least and on from
    // there; climbing from level, faster and faster; the turn, if any, let go.
    const v0 = this.outroV, sp = (v0 + (Math.max(v0, 12) - v0) * smooth(s / 1.5)) * (1 + s * 0.15);
    const yaw = this.yaw.p;
    this.px.v = Math.cos(yaw) * sp; this.py.v = Math.sin(yaw) * sp;
    this.px.p += this.px.v * dt; this.py.p += this.py.v * dt;
    this.ph.v = 4 * s; this.ph.p += this.ph.v * dt;
    this.yaw.v *= Math.exp(-dt / YAW_TC);
    this.draw(t);
    return true;
  }

  private draw(t: number): void {
    const h = this.ph.p, speed = Math.hypot(this.px.v, this.py.v);
    this.x = this.px.p; this.y = this.py.p;
    // The hover's bob and sway, none with the skids on the pad, eased in and out with the height.
    const hover = smooth(h);
    this.h = h + Math.sin(t * 2.1) * 0.12 * hover;
    this.heading = -this.yaw.p;
    // Nose down while it flies, the more the faster; level as it settles onto the pad.
    this.pitch = Math.min(0.32, h * 0.025 + speed * 0.012);
    // Banked into a turn once it is off the ground, not pivoting on its skids.
    const bank = 0.35 * Math.tanh(this.yaw.v * 0.45 / 0.35) * smooth(h / 4);
    this.roll = Math.sin(t * 1.3) * 0.03 * hover + bank;
  }
}

// A supply drop's clock, seconds until its crate is down, drawn from the frames' count of it:
// that is in tenths, rounded up, so it holds still for three frames and then drops by a tenth,
// and drawn as it came (less the time since the frame) it ran back and forth by up to a tenth of
// a second, and the Huey with it. This one runs on at a second a second, and is eased back only
// when it falls outside what the frames allow: the true count lies within a tenth below theirs,
// less `since` seconds since the frame came. Starts (NaN) or a second off, it is set.
export function dropClock(left: number, tenths: number, since: number, dt: number): number {
  const hi = tenths - since, lo = hi - 0.1;
  if (!(Math.abs(left - (hi - 0.05)) < 1)) return Math.max(0, hi - 0.05);
  left -= dt;
  const want = Math.min(hi, Math.max(lo, left));
  return Math.max(0, left + (want - left) * Math.min(1, dt * 4));
}
