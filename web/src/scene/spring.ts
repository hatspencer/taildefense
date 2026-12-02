// The puppets' springs and angle helpers, without three.js so the tests can load them
// (test/spring.mts); rig.ts passes them on.

// Critically damped-ish second-order motion towards a goal (after t3ssel8r): f is how fast it
// follows in Hz, z its damping (below 1 overshoots), r its response (above 1 anticipates,
// below 0 winds up the wrong way first).
export class Spring {
  y: number; v = 0;
  protected xp: number;
  private k1: number; private k2: number; private k3: number;
  constructor(f: number, z: number, r: number, x0 = 0) {
    this.k1 = z / (Math.PI * f);
    this.k2 = 1 / ((2 * Math.PI * f) ** 2);
    this.k3 = (r * z) / (2 * Math.PI * f);
    this.y = x0; this.xp = x0;
  }
  update(dt: number, x: number): number {
    if (dt <= 0) return this.y;
    const xd = (x - this.xp) / dt;
    this.xp = x;
    // Sub-steps keep it stable when a frame is long.
    const k2 = Math.max(this.k2, dt * dt / 2 + dt * this.k1 / 2, dt * this.k1);
    this.y += dt * this.v;
    this.v += dt * (x + this.k3 * xd - this.y - this.k1 * this.v) / k2;
    return this.y;
  }
  // A kick, in units per second.
  kick(v: number): void { this.v += v; }
  reset(x: number): void { this.y = x; this.xp = x; this.v = 0; }
}

// A spring on an angle, given any turn of it (wrapped or not). Its goal is kept continuous by
// unwrapping each new angle against the goal before it, never against the spring's own output:
// unwrapped against y, the goal stepped a whole turn in one frame whenever y swung more than
// half a turn from the angle, the response term read that as a huge speed, and the kick carried
// y round past the far side again, so the torso spun until a lucky jump of the aim broke it.
// Goal, y and the last goal are moved back together by whole turns, so they stay near ±π.
export class AngleSpring extends Spring {
  private goal: number;
  constructor(f: number, z: number, r: number, a0 = 0) { super(f, z, r, a0); this.goal = a0; }
  override update(dt: number, a: number): number {
    const d = wrapAngle(a - this.goal);
    if (Number.isFinite(d)) this.goal += d;
    if (Math.abs(this.goal) > Math.PI) {
      const s = Math.round(this.goal / (2 * Math.PI)) * 2 * Math.PI;
      this.goal -= s; this.y -= s; this.xp -= s;
    }
    return super.update(dt, this.goal);
  }
  override reset(a: number): void { super.reset(a); this.goal = a; }
}

// The shortest signed turn from a to b.
export function wrapAngle(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }
// a turned towards b by at most k of the way.
export function turnTowards(a: number, b: number, k: number): number { return a + wrapAngle(b - a) * Math.min(1, k); }
