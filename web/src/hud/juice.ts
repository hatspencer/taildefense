// The HUD's feedbacks, drawn: bumps, shudders, pops, the refused press, announcements landing
// and the edge flash (docs/game-feel.md, "The HUD"). Each is a Web Animation of transform and
// opacity on a spring curve (tally.ts), so nothing runs and nothing is read when the HUD is idle,
// and a redraw that patches an element (dom.ts patch) does not stop one under way. Movement
// asks motion() first: at 0 (SCREEN_SHAKE off or prefers-reduced-motion) nothing moves, and
// what has a colour or opacity part keeps that.
import { el } from './dom';
import { impulseCurve, linearEasing, settleCurve, snapCurve } from './tally';

const LINEAR = typeof CSS !== 'undefined' && CSS.supports?.('transition-timing-function', 'linear(0, 1)');

// The curves, worked out once. A browser without linear() gets plain easings.
// A bump peaks at about a quarter of its period, 80 ms, and is back by 200 ms.
const BUMP = impulseCurve(3.2, 0.45, 380);
const SHUDDER = impulseCurve(8, 0.25, 360);
const LAND = settleCurve(3.6, 0.55, 420);
const POP = settleCurve(5, 0.6, 300);
const bumpEase = LINEAR ? linearEasing(BUMP) : 'ease-out';
const landEase = LINEAR ? linearEasing(LAND) : 'cubic-bezier(.2,1.4,.4,1)';
const popEase = LINEAR ? linearEasing(POP) : 'ease-out';
// A curve snapped for a move of px pixels, kept per px.
const snapped = new Map<string, string>();
function pxEase(c: number[], name: string, px: number): string {
  if (!LINEAR) return 'ease-out';
  const k = `${name}:${Math.round(Math.abs(px))}`;
  let e = snapped.get(k);
  if (!e) snapped.set(k, e = linearEasing(snapCurve(c, px), true));
  return e;
}

// The press's release: buttons pressed 2px spring back on whole pixels (app.css --ease-press).
export function pressEasing(): string { return LINEAR ? linearEasing(snapCurve(settleCurve(9, 0.5, 200, 12), 2), true) : 'ease-out'; }

export class Juice {
  // How much the HUD may move, 0..1; 0 stops every movement (feel/hud.ts sets it).
  motion: () => number = () => 1;
  private running = new WeakMap<Element, Animation>();
  private edge: HTMLElement;

  constructor(private root: HTMLElement) {
    // Under everything else the HUD shows, as the hurt edge is.
    this.edge = el('div', 'edgeflash', root);
    this.edge.setAttribute('aria-hidden', 'true');
    root.prepend(this.edge);
  }

  moving(): boolean { return this.motion() > 0; }

  // One animation per element at a time: a new one takes the old one's place.
  private play(e: Element, k: Keyframe[], o: KeyframeAnimationOptions): void {
    if (typeof e.animate !== 'function') return;
    this.running.get(e)?.cancel();
    const a = e.animate(k, o);
    this.running.set(e, a);
    a.onfinish = () => { if (this.running.get(e) === a) this.running.delete(e); };
  }

  // bump: a quick swell of scale s (1.2 is a fifth bigger) and back, on a spring.
  bump(e: Element, s: number): void {
    if (!this.moving()) return;
    this.play(e, [{ transform: 'none' }, { transform: `scale(${s.toFixed(3)})` }], { duration: 380, easing: bumpEase });
  }

  // dip: a drop of px whole pixels and back, for a number going down.
  dip(e: Element, px: number): void {
    if (!this.moving()) return;
    this.play(e, [{ transform: 'none' }, { transform: `translateY(${px}px)` }], { duration: 380, easing: pxEase(BUMP, 'bump', px) });
  }

  // shudder: a sideways shake of px whole pixels, swinging smaller.
  shudder(e: Element, px: number): void {
    if (!this.moving()) return;
    px = Math.max(1, Math.round(px));
    this.play(e, [{ transform: 'none' }, { transform: `translateX(${px}px)` }], { duration: 360, easing: pxEase(SHUDDER, 'shudder', px) });
  }

  // refuse: the small "no" of a press that cannot be taken. Without motion, a blink instead.
  refuse(e: Element): void {
    if (!this.moving()) { this.play(e, [{ opacity: 1 }, { opacity: 0.4 }, { opacity: 1 }], { duration: 240, easing: 'steps(3)' }); return; }
    this.play(e, [{ transform: 'none' }, { transform: 'translateX(2px)' }], { duration: 360, easing: pxEase(SHUDDER, 'shudder', 2) });
  }

  // land: an announcement arriving, in fast from bigger and above, a small overshoot, settled.
  // size 1 lands from further; 2 is a whole sheet, which comes down without growing. Without
  // motion it is simply there.
  land(e: Element, size: 0 | 1 | 2 = 0): void {
    if (!this.moving()) return;
    const from = size === 2 ? 'translateY(-28px)' : size === 1 ? 'translateY(-10px) scale(1.6)' : 'translateY(-6px) scale(1.3)';
    this.play(e, [{ transform: from, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: landEase });
  }

  // pop: a ring that springs out from round e and fades, drawn over it, so e itself, and the
  // hit area under the cursor, never move. Without motion the ring only fades.
  pop(e: Element, color = 'var(--amber)'): void {
    const r = e.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const ring = el('div', 'popring', this.root);
    ring.setAttribute('aria-hidden', 'true');
    Object.assign(ring.style, { left: `${Math.round(r.left) - 3}px`, top: `${Math.round(r.top) - 3}px`, width: `${Math.round(r.width) + 6}px`, height: `${Math.round(r.height) + 6}px`, borderColor: color });
    if (typeof ring.animate !== 'function') { ring.remove(); return; }
    // Grow by about 6px a side whatever the size, so a big tile's ring does not fly off.
    const sx = 1 + 12 / (r.width + 6), sy = 1 + 12 / (r.height + 6);
    // The ring springs out while it fades: held bright for a third, then gone in four steps.
    if (this.moving()) ring.animate([{ transform: 'none' }, { transform: `scale(${sx.toFixed(3)}, ${sy.toFixed(3)})` }], { duration: 420, easing: popEase, fill: 'forwards' });
    const a = ring.animate([{ opacity: 1 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], { duration: 420, easing: 'steps(6, end)', fill: 'forwards' });
    a.onfinish = a.oncancel = () => ring.remove();
  }

  // flash: the edge of the screen in color at alpha for ms, then gone; the fight in the middle is
  // never covered. alpha has passed the flash limiter and FLASHES (feel/core.ts) already.
  flash(color: number, alpha: number, ms: number): void {
    const e = this.edge;
    e.style.setProperty('--fc', `#${color.toString(16).padStart(6, '0')}`);
    if (typeof e.animate !== 'function') return;
    this.running.get(e)?.cancel();
    const a = e.animate([{ opacity: Math.min(1, alpha) }, { opacity: Math.min(1, alpha) * 0.6, offset: 0.3 }, { opacity: 0 }], { duration: Math.max(60, ms), easing: 'steps(5, end)' });
    this.running.set(e, a);
  }
}
