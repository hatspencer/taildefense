import type { Creeps } from './creeps';
import type { World } from './world';

// Past this far from the camera a creep is drawn in its far model, at full detail.
export const FAR = 45;

// A step down in detail, and what it does. Each level keeps the ones before it.
interface Step { name: string; apply(s: Settings): void }
export interface Settings {
  far: number; farShadows: boolean; nearShadows: boolean; dpr: number; shadowMap: number;
  mateShadows: boolean; lampShadow: boolean; beamMap: number;
  // The props' step (wasteland.ts KEEP: their share, 0 all to 5 the fewest), and whether the
  // low ones throw a shadow.
  props: number; propShadows: boolean;
}

const FULL: Settings = { far: FAR, farShadows: true, nearShadows: true, dpr: 2, shadowMap: 2048, mateShadows: true, lampShadow: true, beamMap: 1024, props: 0, propShadows: true };
// The props thin out one step with each of the day's steps, as they did when those were the
// governor's levels 1 to 5, and the low ones stop throwing a shadow from the third.
const fewerProps = (s: Settings) => { s.props++; s.propShadows = s.props < 3; };
// The night's steps come first: at night they are what costs, and by day they do nothing and
// are passed by, so the day's steps follow each other as before.
const STEPS: Step[] = [
  // At night: the teammates' flashlights throw no shadow (their light stays), then the
  // generator's lamp, then your own beam's map at a quarter of the pixels.
  { name: 'no mates\' shadows', apply: (s) => { s.mateShadows = false; } },
  { name: 'no lamp shadow', apply: (s) => { s.lampShadow = false; } },
  { name: 'beam map 512', apply: (s) => { s.beamMap = 512; } },
  // Creeps past 22 in their far model, and those throwing no shadow. The default zoom looks
  // from about 18 (an 800-pixel window) to 25 (1080p) and FAR is 45, so the near model is all
  // there is on screen there: from 30, as this step was, it changed next to nothing.
  { name: 'far creeps', apply: (s) => { s.far = 22; s.farShadows = false; fewerProps(s); } },
  // A sharp screen's drawing buffer at 1.5 pixels a CSS pixel rather than 2.
  { name: 'dpr 1.5', apply: (s) => { s.dpr = 1.5; fewerProps(s); } },
  // The far model from 20, and no creep throws a shadow.
  { name: 'no creep shadows', apply: (s) => { s.far = 20; s.nearShadows = false; fewerProps(s); } },
  // One drawing-buffer pixel to a CSS pixel.
  { name: 'dpr 1', apply: (s) => { s.dpr = 1; fewerProps(s); } },
  // The sun's shadow map at a quarter of the pixels.
  { name: 'shadow map 1024', apply: (s) => { s.shadowMap = 1024; fewerProps(s); } },
];

// Over a window this long the frame time is judged, ms.
const WINDOW = 2500;
// Slower than this on average and detail steps down; this fast and it may step back up, ms.
const SLOW = 22, FAST = 18;
// How long frames must stay fast before a step back up, at first and at most, ms. A step up
// that is soon undone doubles the wait, so a machine on the edge does not see-saw.
const UP_WAIT = 8000, UP_WAIT_MAX = 64000;
// A step down that bought less than this share of the frame time is taken back, and nothing
// more is tried for a while, HOLD at first and twice as long each time after, up to HOLD_MAX:
// a machine held back by something detail does not touch (a display that runs at 30 Hz, a
// busy CPU) keeps its picture, and is not tried on every half minute.
const GAIN = 0.08, HOLD = 30000, HOLD_MAX = 480000;

// The detail governor: when the frames stay slower than the budget, detail comes down a step
// at a time, cheapest-looking first; when there is headroom again it goes back up. A machine
// that keeps up never leaves level 0, so its picture is the full one. #detail=N pins a level.
export class Detail {
  level = 0;
  readonly max = STEPS.length;
  private pinned: boolean;
  private sum = 0; private n = 0; private since = 0;
  private fastSince = -1;
  private upWait = UP_WAIT;
  private lastDown = -Infinity; private lastUp = -Infinity;
  // The frame time before the last step down, to see what it bought; 0 when none is pending.
  private before = 0;
  private holdUntil = 0;
  private hold = HOLD;
  // Whether the last frame was at night: the night's steps act only then.
  private dark = false;
  // The last window's mean frame time, ms.
  mean = 0;

  private world: World;
  private creeps: Creeps;

  constructor(world: World, creeps: Creeps, pin?: number) {
    this.world = world;
    this.creeps = creeps;
    this.pinned = pin !== undefined && Number.isFinite(pin);
    if (this.pinned) this.set(Math.max(0, Math.min(this.max, Math.round(pin!))));
  }

  // One rendered frame, dtMs after the last. Long gaps (a hidden tab, a stall) say nothing
  // about the steady frame time and start the window afresh.
  frame(now: number, dtMs: number): void {
    if (this.pinned) return;
    const dark = this.world.night > 0;
    if (dark !== this.dark) {
      // Nightfall or dawn changes what a frame costs and what each level does: the window
      // starts afresh, a step pending judgement is neither kept for it nor held against it,
      // and by day a level the night's steps raised falls to the lowest that looks the same.
      this.dark = dark;
      this.sum = 0; this.n = 0; this.since = now; this.before = 0; this.fastSince = -1;
      const l = this.lowest(this.level);
      if (l !== this.level) this.set(l);
      return;
    }
    if (dtMs > 200) { this.sum = 0; this.n = 0; this.since = now; return; }
    if (this.n === 0) this.since = now;
    this.sum += dtMs; this.n++;
    if (now - this.since < WINDOW) return;
    const mean = this.mean = this.sum / this.n;
    this.sum = 0; this.n = 0; this.since = now;
    if (this.before > 0) {
      // The window after a step down: did it help?
      const gained = 1 - mean / this.before;
      this.before = 0;
      if (gained < GAIN && this.level > 0) {
        this.set(this.up());
        this.holdUntil = now + this.hold;
        this.hold = Math.min(HOLD_MAX, this.hold * 2);
        return;
      }
    }
    if (mean > SLOW) {
      this.fastSince = -1;
      const down = this.down();
      if (down === this.level || now < this.holdUntil) return;
      // Undoing a step up soon after it: wait longer before the next.
      if (now - this.lastUp < 2 * WINDOW + 1000) this.upWait = Math.min(UP_WAIT_MAX, this.upWait * 2);
      this.before = mean;
      this.lastDown = now;
      this.set(down);
      return;
    }
    if (mean <= FAST && this.level > 0) {
      if (this.fastSince < 0) this.fastSince = now;
      if (now - this.fastSince >= this.upWait && now - this.lastDown >= this.upWait) {
        this.lastUp = now;
        this.fastSince = -1;
        this.set(this.up());
      }
      return;
    }
    this.fastSince = -1;
  }

  private settings(level: number): Settings {
    const s = { ...FULL };
    for (let i = 0; i < level; i++) STEPS[i].apply(s);
    return s;
  }

  // What a level does on this screen: a cap on the drawing buffer above the screen's own
  // pixels, or under the pixel view's one to one, does nothing, and the level is passed by. So
  // by day does a step for the night's shadows.
  private effect(level: number): string {
    const s = this.settings(level), w = this.world;
    const dpr = w.pixel > 0 ? 1 : Math.min(window.devicePixelRatio, s.dpr);
    const night = w.night > 0 ? [s.mateShadows, s.lampShadow, s.beamMap] : [];
    return [s.far, s.farShadows, s.nearShadows, dpr, s.shadowMap, s.props, s.propShadows, ...night].join();
  }

  // The next level down that changes something, or this one when none does.
  private down(): number {
    const now = this.effect(this.level);
    for (let l = this.level + 1; l <= this.max; l++) if (this.effect(l) !== now) return l;
    return this.level;
  }

  // The next level up that changes something, and the lowest of the levels that look the same
  // as that one (by day the night's steps between them).
  private up(): number {
    const now = this.effect(this.level);
    let l = this.level - 1;
    while (l > 0 && this.effect(l) === now) l--;
    return this.lowest(Math.max(0, l));
  }

  // The lowest level that looks the same as this one.
  private lowest(level: number): number {
    let l = level;
    while (l > 0 && this.effect(l - 1) === this.effect(l)) l--;
    return l;
  }

  // What the current level does: main.ts hands the props' part to the wasteland.
  current: Settings = { ...FULL };

  private set(level: number): void {
    this.level = level;
    const s = this.current = this.settings(level);
    const c = this.creeps;
    c.farFrom = s.far; c.farShadows = s.farShadows; c.nearShadows = s.nearShadows;
    this.world.setDprCap(s.dpr);
    const map = this.world.sun.shadow.mapSize;
    if (map.x !== s.shadowMap) map.set(s.shadowMap, s.shadowMap);
    this.world.setNightShadows(s.mateShadows, s.lampShadow, s.beamMap);
  }

  // F3's line: the level, what the last step did, and the creeps in each model.
  readout(): string {
    const what = this.level ? STEPS[this.level - 1].name : 'full';
    return `detail ${this.level}/${this.max} ${this.pinned ? 'pinned' : 'auto'} · ${what} · creeps near ${this.creeps.drawnNear} far ${this.creeps.drawnFar} (from ${this.creeps.farFrom})`;
  }
}
