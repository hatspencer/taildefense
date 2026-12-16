// The feedback player: one named moment plays one recipe of small independent feedbacks, after
// More Mountains' Feel. No three.js and no DOM, so test/feel.mts runs it on a fake clock.
//
// play(moment, {intensity, x, y}) looks the moment up in the recipes (recipes.ts) and, unless
// the moment is cooling down, gives each feedback of it to the handlers registered for its
// kind. Per feedback, in order: the intensity band (min..max) must hold the intensity, the
// chance must come up, the range's falloff from the listener must leave something; then the
// feedback is played at once or after its delay. Every feedback runs on its own: nothing waits
// for another.
//
// Handlers are how a feedback reaches the screen or the speakers. The camera's shake, kick and
// hold (shake.ts) are handlers like any other; the scene, the HUD and the sound subscribe to
// their own kinds with on() and never edit this file.
import { type Moment, RECIPES, type Recipe } from './recipes';

// The kinds of feedback and what each carries beyond the common fields. A module adding a kind
// of its own extends this interface (declaration merging) and registers a handler for it.
export interface Feedbacks {
  // Adds trauma to the camera's shake, 0..1, times the intensity (shake.ts).
  shake: { trauma: number };
  // Pushes the view away from the moment's place by px scene pixels, times the intensity, on a
  // damped spring (shake.ts). Without a place, a straight drop down the screen.
  kick: { px: number };
  // Holds the picture for ms (at most HOLD_MAX): the world goes on, the screen waits (shake.ts).
  hold: { ms: number };
  // A large or full-screen flash: color 0xRRGGBB at alpha times the intensity, for ms. The
  // player passes it through the flash limiter first (FlashLimiter), so a handler only draws.
  flash: { color: number; alpha: number; ms: number };
  // The open channels: a named effect the scene, the HUD or the sound plays its own way. A
  // name nobody has subscribed to costs nothing.
  scene: { name: string };
  hud: { name: string };
  sound: { name: string };
}
export type Kind = keyof Feedbacks;

// What every feedback may say, after Feel's common settings.
export interface Common {
  // Played only for an intensity in min..max (both inclusive), so a light and a heavy hit
  // share one recipe. Unset: any.
  min?: number; max?: number;
  // 0..1, the chance it plays at all. Unset: always.
  chance?: number;
  // ms after the moment, on the player's clock. Unset: at once.
  delay?: number;
  // Tiles from the listener (the view's target) at which it fades to nothing; full within near
  // (default a quarter of range), linear between. Needs the moment's place; unset, any distance.
  range?: number; near?: number;
}
export type Feedback = { [K in Kind]: { kind: K } & Feedbacks[K] & Common }[Kind];
export type FeedbackOf<K extends Kind> = { kind: K } & Feedbacks[K] & Common;

export interface PlayOpts { intensity?: number; x?: number; y?: number }
// Where and what a feedback was played for, handed to its handler.
export interface Ctx { moment: Moment; x: number; y: number; placed: boolean }
// amount: the intensity after the falloff, > 0; for a flash, the alpha to draw (alpha times
// that, at most 1), after the limiter.
export type Handler<K extends Kind> = (fb: FeedbackOf<K>, amount: number, ctx: Ctx) => void;

// The machine's settings and the browser's, as the page knows them.
export interface FeelSettings {
  // SCREEN_SHAKE, 0..1: scales shake and kick; 0 also turns the hold off.
  shake: number;
  // FLASHES: false stops every large flash.
  flashes: boolean;
  // prefers-reduced-motion: shake, kick and hold off whatever SCREEN_SHAKE says.
  reduced: boolean;
}

// WCAG 2.3.1: no more than three flashes in any one second. A flash below FLASH_FREE (alpha
// times intensity) is too faint to count as one and passes freely.
export const FLASH_MAX = 3, FLASH_WINDOW = 1000, FLASH_FREE = 0.1;

// The large-flash limiter, also usable on its own by a flash that is not a recipe's.
export class FlashLimiter {
  private at = new Float64Array(FLASH_MAX).fill(-Infinity);
  private i = 0;
  // pass returns the strength the flash may have now: s itself, or 0 when FLASHES is off or the
  // last second already had FLASH_MAX flashes. A strength over FLASH_FREE that passes counts.
  pass(s: number, now: number, on: boolean): number {
    if (!on || s <= 0) return 0;
    if (s < FLASH_FREE) return s;
    // The oldest of the last FLASH_MAX: within the window, this one would be one too many.
    if (now - this.at[this.i] < FLASH_WINDOW) return 0;
    this.at[this.i] = now;
    this.i = (this.i + 1) % FLASH_MAX;
    return s;
  }
  reset(): void { this.at.fill(-Infinity); this.i = 0; }
}

// safeColor keeps a flash's colour out of saturated red (WCAG's red flash): a colour whose red
// is 80% or more of its channels' sum is mixed towards grey until it is just under.
export function safeColor(c: number): number {
  let r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
  const sum = r + g + b;
  if (sum === 0 || r / sum < 0.8) return c;
  // Mix t of the way to the mean m: r' / sum stays sum-preserving, so solve r' = 0.79 * sum.
  const m = sum / 3, t = (r - 0.79 * sum) / (r - m);
  r = Math.round(r + (m - r) * t); g = Math.round(g + (m - g) * t); b = Math.round(b + (m - b) * t);
  return (r << 16) | (g << 8) | b;
}

// The last moments played, for the F3 readout.
export const RECENT = 4;

interface Pending { due: number; fb: Feedback; amount: number; ctx: Ctx }

export class FeelPlayer {
  readonly settings: FeelSettings = { shake: 1, flashes: true, reduced: false };
  // The listener: the view's target on the map, set every drawn frame (listen).
  lx = 0; ly = 0;
  // The last RECENT moments played, newest at recent[(head + RECENT - 1) % RECENT]; '' unused.
  readonly recent: string[] = new Array<string>(RECENT).fill('');
  private head = 0;
  private handlers = new Map<Kind, Handler<Kind>[]>();
  private last = new Map<Moment, number>();
  private pending: Pending[] = [];
  private flashes = new FlashLimiter();
  private recipes: Record<Moment, Recipe>;

  // now: the clock in ms (performance.now on the page); random: 0..1 (Math.random). Injected
  // so a test runs the same every time. recipes: the table, RECIPES unless a test gives one.
  constructor(readonly now: () => number, private random: () => number, recipes?: Record<Moment, Recipe>) {
    this.recipes = recipes ?? RECIPES;
  }

  // motion is how much the camera may move, 0..1: SCREEN_SHAKE, or 0 for reduced motion.
  motion(): number { return this.settings.reduced ? 0 : Math.min(1, Math.max(0, this.settings.shake)); }

  // on registers a handler for a kind; several may share one. Returns a function that removes it.
  on<K extends Kind>(kind: K, h: Handler<K>): () => void {
    let list = this.handlers.get(kind);
    if (!list) this.handlers.set(kind, list = []);
    list.push(h as unknown as Handler<Kind>);
    return () => { const i = list!.indexOf(h as unknown as Handler<Kind>); if (i >= 0) list!.splice(i, 1); };
  }

  listen(x: number, y: number): void { this.lx = x; this.ly = y; }

  // play plays a moment's recipe. False when it was cooling down (nothing played).
  play(moment: Moment, o?: PlayOpts): boolean {
    const r = this.recipes[moment];
    if (!r) return false;
    const now = this.now();
    const was = this.last.get(moment);
    if (was !== undefined && now - was < (r.cooldown ?? 0)) return false;
    this.last.set(moment, now);
    this.recent[this.head] = moment;
    this.head = (this.head + 1) % RECENT;
    const intensity = o?.intensity ?? 1;
    const placed = o?.x !== undefined && o?.y !== undefined;
    const x = placed ? o!.x! : this.lx, y = placed ? o!.y! : this.ly;
    let ctx: Ctx | null = null;
    for (const fb of r.feedbacks) {
      if (fb.min !== undefined && intensity < fb.min) continue;
      if (fb.max !== undefined && intensity > fb.max) continue;
      if (fb.chance !== undefined && fb.chance < 1 && !(this.random() < fb.chance)) continue;
      const amount = intensity * (placed ? falloff(fb, x - this.lx, y - this.ly) : 1);
      if (amount <= 0) continue;
      ctx ??= { moment, x, y, placed };
      if (fb.delay && fb.delay > 0) this.pending.push({ due: now + fb.delay, fb, amount, ctx });
      else this.fire(fb, amount, ctx, now);
    }
    return true;
  }

  // update plays the delayed feedbacks that are due; call it every drawn frame.
  update(): void {
    const p = this.pending;
    if (p.length === 0) return;
    const now = this.now();
    for (let i = 0; i < p.length;) {
      if (p[i].due > now) { i++; continue; }
      const e = p[i];
      p.splice(i, 1);
      this.fire(e.fb, e.amount, e.ctx, now);
    }
  }

  // flash passes a flash's strength through FLASHES and the limiter: the strength it may have.
  flash(s: number): number { return this.flashes.pass(s, this.now(), this.settings.flashes); }

  // The last moments played, newest first, for F3.
  readout(): string {
    let s = '';
    for (let k = 1; k <= RECENT; k++) {
      const m = this.recent[(this.head + RECENT - k) % RECENT];
      if (m) s += (s ? ' ' : '') + m;
    }
    return s || '-';
  }

  // reset forgets the cooldowns, what waits and the flashes counted: a new game.
  reset(): void {
    this.last.clear();
    this.pending.length = 0;
    this.flashes.reset();
  }

  private fire(fb: Feedback, amount: number, ctx: Ctx, now: number): void {
    const list = this.handlers.get(fb.kind);
    if (!list || list.length === 0) return;
    if (fb.kind === 'flash') {
      // A flash's handler is given the alpha to draw as its amount, and a colour that is not
      // saturated red.
      amount = this.flashes.pass(Math.min(1, fb.alpha * amount), now, this.settings.flashes);
      if (amount <= 0) return;
      const c = safeColor(fb.color);
      if (c !== fb.color) fb = { ...fb, color: c };
    }
    for (const h of list) h(fb, amount, ctx);
  }
}

// falloff is how much of a feedback is left at (dx, dy) tiles from the listener: 1 within near,
// 0 at range and past it, linear between; 1 when it has no range.
export function falloff(fb: Common, dx: number, dy: number): number {
  const r = fb.range;
  if (r === undefined || r <= 0) return 1;
  const near = Math.min(r, fb.near ?? r / 4);
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d <= near) return 1;
  if (d >= r) return 0;
  return (r - d) / (r - near);
}
