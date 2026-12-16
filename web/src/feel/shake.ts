// The camera's feedbacks: shake by trauma, a directional kick and the held picture. Pure, like
// core.ts: apply.ts moves the three.js camera by what offset() gives.
//
// Shake follows Squirrel Eiserloh's "Math for Game Programmers: Juicing Your Cameras With
// Math" (GDC 2016): events add trauma, 0..1 and capped; trauma decays linearly; the shake is
// trauma squared, so a little trauma barely moves and a lot moves hard; each axis reads smooth
// noise of its own seed, so the motion wanders rather than jitters. Translation only, in the
// view plane: the retro pass's outlines would shimmer under a rotation.
import { Spring } from '../scene/spring';
import type { FeelPlayer } from './core';

// The most the shake moves the view, in scene pixels, at trauma 1 on either axis; the kick and
// the shake together are clamped to OFFSET_MAX.
export const SHAKE_PX = 5, OFFSET_MAX = 6;
// Trauma lost per second: a full shake is over in 1.25 s.
export const TRAUMA_DECAY = 0.8;
// How fast the noise wanders, in Hz.
const SHAKE_HZ = 14;
// The hold's limits: at most HOLD_MAX ms, and HOLD_GAP ms from the end of one to the start of
// the next, whatever moments asked for them.
export const HOLD_MAX = 70, HOLD_GAP = 600;
// The kick's spring: KICK_HZ, damped by KICK_Z, so it springs back with a small overshoot. A
// kick of px starts it at px * KICK_V scene pixels a second, which peaks near px (test/feel.mts).
const KICK_HZ = 7, KICK_Z = 0.45, KICK_V = 2 * Math.PI * KICK_HZ * 1.45;

// Smooth 1D value noise in -1..1: a random value at every whole t, eased between.
export function noise(seed: number, t: number): number {
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  const a = hash(seed, i), b = hash(seed, i + 1);
  return a + (b - a) * u;
}
function hash(seed: number, i: number): number {
  let h = (Math.imul(i, 0x27d4eb2d) ^ Math.imul(seed + 1, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 0x7fffffff - 1;
}

export class Trauma {
  t = 0;
  add(a: number): void { if (a > 0) this.t = Math.min(1, this.t + a); }
  update(dt: number): void { if (this.t > 0) this.t = Math.max(0, this.t - TRAUMA_DECAY * dt); }
  get shake(): number { return this.t * this.t; }
}

// The held picture: request asks for ms of it from now; holding says whether now is in one.
export class Hold {
  private until = -Infinity;
  // The end of the last hold: the next may start HOLD_GAP after it.
  request(ms: number, now: number): boolean {
    if (ms <= 0 || now < this.until + HOLD_GAP) return false;
    this.until = now + Math.min(HOLD_MAX, ms);
    return true;
  }
  holding(now: number): boolean { return now < this.until; }
  reset(): void { this.until = -Infinity; }
}

// The camera's state: trauma, the kick's springs on the map's axes, the hold. attach() makes
// the player's shake, kick and hold handlers play into it.
export class CameraFeel {
  readonly trauma = new Trauma();
  readonly hold = new Hold();
  // The kick, in scene pixels along the map's x and y (apply.ts turns it to the screen's).
  private kx = new Spring(KICK_HZ, KICK_Z, 0); private ky = new Spring(KICK_HZ, KICK_Z, 0);
  // The kick with no place: straight down the screen.
  private kdown = new Spring(KICK_HZ, KICK_Z, 0);
  private time = 0;
  // offset() writes here: scene pixels on the screen's x (right) and y (up) from the noise and
  // the drop, and on the map's x and y from the directional kick. All 0 when still.
  readonly out = { sx: 0, sy: 0, mx: 0, my: 0 };

  constructor(private player: FeelPlayer) {}

  attach(): void {
    const p = this.player;
    p.on('shake', (fb, amount) => { if (p.motion() > 0) this.trauma.add(fb.trauma * amount); });
    p.on('kick', (fb, amount, ctx) => {
      if (p.motion() <= 0) return;
      const v = fb.px * amount * KICK_V;
      const dx = p.lx - ctx.x, dy = p.ly - ctx.y, d = Math.hypot(dx, dy);
      if (!ctx.placed || d < 0.01) { this.kdown.kick(-v); return; }
      this.kx.kick(v * dx / d); this.ky.kick(v * dy / d);
    });
    // A far one is shorter, as its shake is smaller; a heavy one is no longer.
    p.on('hold', (fb, amount) => { if (p.motion() > 0) this.hold.request(fb.ms * Math.min(1, amount), p.now()); });
  }

  // still says whether nothing moves the view: no trauma and every spring at rest.
  still(): boolean {
    return this.trauma.t === 0 && rest(this.kx) && rest(this.ky) && rest(this.kdown);
  }

  // update moves it all on by dt seconds and returns the offset, scaled by the player's motion.
  // Allocates nothing.
  update(dt: number): typeof this.out {
    const o = this.out;
    if (this.still()) { o.sx = o.sy = o.mx = o.my = 0; return o; }
    this.time += dt;
    this.trauma.update(dt);
    this.kx.update(dt, 0); this.ky.update(dt, 0); this.kdown.update(dt, 0);
    settle(this.kx); settle(this.ky); settle(this.kdown);
    const m = this.player.motion(), a = SHAKE_PX * this.trauma.shake * m, t = this.time * SHAKE_HZ;
    o.sx = a * noise(1, t);
    o.sy = a * noise(2, t) + this.kdown.y * m;
    o.mx = this.kx.y * m; o.my = this.ky.y * m;
    return o;
  }

  reset(): void {
    this.trauma.t = 0;
    this.kx.reset(0); this.ky.reset(0); this.kdown.reset(0);
    this.hold.reset();
  }
}

function rest(s: Spring): boolean { return Math.abs(s.y) < 0.05 && Math.abs(s.v) < 0.5; }
// A spring all but at rest is put to rest, so still() comes true and the frame costs nothing.
function settle(s: Spring): void { if (rest(s) && (s.y !== 0 || s.v !== 0)) s.reset(0); }

// snap rounds an offset in scene pixels to a whole one and clamps it to OFFSET_MAX, so the
// picture moves by whole scene pixels and the outlines do not shimmer.
export function snap(px: number): number {
  return Math.max(-OFFSET_MAX, Math.min(OFFSET_MAX, Math.round(px)));
}
