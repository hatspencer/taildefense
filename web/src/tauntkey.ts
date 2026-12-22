// J: the taunt. Held, the taunt wheel (hud/wheel.ts) opens in the middle of the window, always
// in the same place, and the way the pointer moves from then on picks a line with no click, like
// a slice of pizza; letting go shouts it. Tapped twice, the favourite taunt or a random one
// (Controller.tauntTwice), at once on the second press; tapped once, a hint, once a second tap can no
// longer come. Nothing here touches the page: input.ts feeds it the keys, the pointer and the
// clock, and acts on what it says. Checked by test/tauntkey.mts.

// How long J is held before the wheel opens, ms.
export const WHEEL_HOLD = 200;
// Within how long of the first press a second is a double tap, ms: as E, N and Space have it.
export const DOUBLE_TAP = 400;
// How far the pointer must be from the origin (TauntKey) to pick a slice, px.
export const WHEEL_DEAD = 22;
// How far the pointer must move after the wheel opens before anything is picked, px: a still
// pointer picks nothing until the player points.
export const WHEEL_MOVE = 5;
// How far the pointer may get from the origin before the origin is dragged along behind it, px:
// a change of mind to the other side is a short flick, not the whole way back.
export const WHEEL_LEASH = 90;
// How far inside the window the origin starts, px: a pointer against an edge cannot move out of
// it, so a nudge any way from there picks outward. The difference fades as the pointer travels,
// gone after WHEEL_EDGE_FADE px, so a real move along the edge picks its own way.
export const WHEEL_EDGE = 60;
export const WHEEL_EDGE_FADE = 48;

// What a key, the clock or a release asks of input.ts: a double tap's taunt now,
// the wheel opened (input.ts places it, or cancels when no taunt can be sent), the hint for a
// single tap, or the wheel let go (pick says which slice).
export type TauntAct = 'twice' | 'open' | 'hint' | 'release' | null;

// The slice of a wheel of n equal slices, the first centred at the top and going clockwise, that
// the pointer dx, dy px from its middle points at (y down, as on screen); -1 within dead px of
// the middle, or with no slices. Only the angle counts past the dead zone, past the rim too. One
// slice is the whole disc.
export function wheelSlice(n: number, dx: number, dy: number, dead = WHEEL_DEAD): number {
  if (n <= 0 || dx * dx + dy * dy < dead * dead) return -1;
  if (n === 1) return 0;
  let a = Math.atan2(dx, -dy); // 0 up, clockwise
  if (a < 0) a += 2 * Math.PI;
  const step = 2 * Math.PI / n;
  return Math.floor((a + step / 2) / step) % n;
}

// Where the origin starts for a pointer at x, y in a w by h window: there, held at least edge px
// inside the window; the middle of a window too small for that.
export function wheelOrigin(x: number, y: number, w: number, h: number, edge = WHEEL_EDGE): [number, number] {
  const c = (v: number, size: number) => (size < 2 * edge ? size / 2 : Math.min(Math.max(v, edge), size - edge));
  return [c(x, w), c(y, h)];
}

// Why J opens no wheel for a player with mask lines on and the taunt cooling cool s more: 'none'
// with no line on, the whole seconds to wait while it cools, or null when it opens.
export function wheelRefusal(mask: number, cool: number): 'none' | number | null {
  if (!mask) return 'none';
  return cool > 0 ? Math.ceil(cool) : null;
}

// The command a taunt sends for a player with mask lines on: line i (from 0) picked on the wheel
// or the favourite, or none for the walk over them. Nothing with no line on: the host would
// pull in silence and spend the cooldown unheard.
export function tauntCmd(mask: number, line?: number): { op: 'taunt'; line?: number } | null {
  if (!mask) return null;
  return line === undefined ? { op: 'taunt' } : { op: 'taunt', line };
}

// The pick is the way the pointer has moved since the wheel opened, not where it is: the vector
// from an origin to the pointer. The origin starts where the pointer was, or where it is first
// seen when it was off the page, moved inside the window (wheelOrigin) by an offset that fades
// as the pointer travels, and trails WHEEL_LEASH px behind it.
export class TauntKey {
  // Whether the wheel is open.
  open = false;
  private held = false;
  private code = ''; // the physical key held, so its keyup lets go even if read otherwise
  private downAt = 0;
  private lastTap = -Infinity; // the first press of a possible double tap
  private second = false; // the press held is a double tap's second: it opens nothing
  private hintAt = 0; // when to show a single tap's hint, 0 for none
  private w = 0; private h = 0; // the window, px
  private px = 0; private py = 0; // the pointer, px
  private ox = 0; private oy = 0; // the origin without the edge's offset, px
  private ex = 0; private ey = 0; // the edge's offset at the start, px
  private travel = 0; // the furthest the pointer has been from where it started, px
  private sx = 0; private sy = 0; // the pointer when the wheel opened (or was first seen)
  private seen = false; // whether the pointer has been seen since the wheel opened
  private moved = false;

  // A key went down at now (ms): name is the game's name for it (keys.ts), typing whether the
  // chat has the keyboard or a modifier is down. Auto-repeat changes nothing.
  down(name: string, code: string, repeat: boolean, typing: boolean, now: number): TauntAct {
    if (name !== 'J' || repeat || typing || this.held) return null;
    this.held = true; this.code = code;
    if (now - this.lastTap < DOUBLE_TAP) {
      this.lastTap = -Infinity; this.hintAt = 0; this.second = true;
      return 'twice';
    }
    this.lastTap = now; this.downAt = now; this.second = false;
    return null;
  }

  // A key came up: J, or the key that held it. 'release' when it lets go of the open wheel.
  up(name: string, code: string): TauntAct {
    if (!this.held || (name !== 'J' && (this.code === '' || code !== this.code))) return null;
    this.held = false; this.code = '';
    if (this.open) { this.open = false; return 'release'; }
    // A tap: the hint, unless a second tap comes in time.
    if (!this.second) this.hintAt = this.lastTap + DOUBLE_TAP;
    return null;
  }

  // Whether the wheel should be open by now (ms) and is not yet: a frame may come late, so a
  // pointer move or a key up asks this first, with its own time, and no flick is lost to a stall.
  due(now: number): boolean {
    return this.held && !this.second && !this.open && now - this.downAt >= WHEEL_HOLD;
  }

  // Each frame, and when due: 'open' once J has been held WHEEL_HOLD ms (the wheel is then open: input.ts
  // starts it, or cancels), 'hint' once a single tap's window has passed.
  tick(now: number): TauntAct {
    if (this.due(now)) {
      this.open = true; this.lastTap = -Infinity; this.hintAt = 0; this.moved = false; this.seen = false;
      return 'open';
    }
    if (this.hintAt && now >= this.hintAt) { this.hintAt = 0; return 'hint'; }
    return null;
  }

  // The wheel opened in a w by h window with the pointer at x, y, inside whether it is over the
  // page; when it is not, the first point sets the origin.
  start(x: number, y: number, inside: boolean, w: number, h: number): void {
    this.w = w; this.h = h; this.moved = false; this.seen = false;
    if (inside) this.see(x, y);
  }

  private see(x: number, y: number): void {
    this.seen = true; this.travel = 0;
    this.px = this.ox = this.sx = x; this.py = this.oy = this.sy = y;
    const [cx, cy] = wheelOrigin(x, y, this.w, this.h);
    this.ex = cx - x; this.ey = cy - y;
  }

  // The origin now: the trailing one, with what is left of the edge's offset.
  private origin(): [number, number] {
    const f = Math.max(0, 1 - this.travel / WHEEL_EDGE_FADE);
    return [this.ox + this.ex * f, this.oy + this.ey * f];
  }

  // The pointer moved to x, y px, anywhere in the window.
  point(x: number, y: number): void {
    if (!this.open) { this.px = x; this.py = y; return; }
    if (!this.seen) { this.see(x, y); return; }
    this.px = x; this.py = y;
    this.travel = Math.max(this.travel, Math.hypot(x - this.sx, y - this.sy));
    if (!this.moved && this.travel >= WHEEL_MOVE) this.moved = true;
    const [qx, qy] = this.origin(), dx = x - qx, dy = y - qy, d = Math.hypot(dx, dy);
    if (d > WHEEL_LEASH) { this.ox += dx - dx * WHEEL_LEASH / d; this.oy += dy - dy * WHEEL_LEASH / d; }
  }

  // The vector the pick is read from, px, or null before the pointer has moved: the wheel draws
  // it, as the real pointer is elsewhere.
  vec(): [number, number] | null {
    if (!this.moved) return null;
    const [qx, qy] = this.origin();
    return [this.px - qx, this.py - qy];
  }

  // The slice of n the pointer picks, -1 for none: nothing until it has moved since the wheel
  // opened, nothing in the dead zone. Still good just after 'release'.
  pick(n: number): number {
    const v = this.vec();
    return v ? wheelSlice(n, v[0], v[1]) : -1;
  }

  // Closed with no taunt, and the press held forgotten, so its keyup does nothing: Escape, a
  // right click, leaving the window, the chat or a window opening, no taunt to be had.
  cancel(): void {
    this.open = false; this.held = false; this.code = '';
    this.second = false; this.hintAt = 0; this.lastTap = -Infinity; this.moved = false;
  }
}

// How long after a release the wheel swallows its click, menu or second release still comes,
// ms, unless a press the wheel does not take comes first.
export const CLICK_TAIL = 400;

// The mouse events the taunt wheel takes. The open wheel takes a left or a right press (a right
// one closes it) and everything that follows from that press, after the wheel closes too: its
// releases, its click and its menu. A press begun before the wheel opened stays the page's, so
// a drag on the minimap or a slider ends; but the click it completes does nothing, whether the
// wheel is still open or not. The middle button is always the camera's. Chorded buttons fire no pointerdown or
// pointerup: input.ts feeds their mousedown, mouseup and pointermove here too.
export class ClickGate {
  private owned = new Set<number>(); // buttons whose press the wheel took, until let go
  // button -> until when its click (and, for a press taken, a second release) is swallowed, ms
  private tail = new Map<number, { until: number; taken: boolean }>();
  private held = new Set<number>(); // buttons pressed and passed, until let go
  private crossed = new Set<number>(); // of those, the ones held when the wheel opened

  // The wheel opened: the clicks of the buttons held now are swallowed when they come.
  opened(): void {
    for (const b of this.held) this.crossed.add(b);
  }

  // The buttons down now, from a pointermove's buttons (1 left, 2 right, 4 middle): a press
  // whose release the page never saw (let go outside the window) is forgotten.
  sync(buttons: number): void {
    const down = (b: number) => (buttons & (b === 0 ? 1 : b === 1 ? 4 : b === 2 ? 2 : 1 << b)) !== 0;
    for (const b of this.owned) if (!down(b)) this.owned.delete(b);
    for (const b of this.held) if (!down(b)) { this.held.delete(b); this.crossed.delete(b); }
  }

  // A press of button (0 left, 1 middle, 2 right): 'take', 'cancel' (taken, and the wheel
  // closes) or 'pass'. A press passed ends every swallowed click still to come.
  down(button: number, open: boolean): 'take' | 'cancel' | 'pass' {
    if (this.owned.has(button)) return 'take';
    if (open && (button === 0 || button === 2)) {
      this.owned.add(button);
      return button === 2 ? 'cancel' : 'take';
    }
    this.tail.clear();
    this.held.add(button); this.crossed.delete(button);
    return 'pass';
  }

  // A release of button: true to swallow it, which only a press taken is.
  up(button: number, open: boolean, now: number): boolean {
    if (this.owned.delete(button)) {
      this.tail.set(button, { until: now + CLICK_TAIL, taken: true });
      return true;
    }
    const t = this.tail.get(button);
    if (t && now < t.until) return t.taken;
    const crossed = this.crossed.delete(button);
    this.held.delete(button);
    if ((open || crossed) && button !== 1) this.tail.set(button, { until: now + CLICK_TAIL, taken: false });
    return false;
  }

  // A click, auxclick or contextmenu of button: true to swallow it. Any the open wheel is over
  // is swallowed.
  click(button: number, open: boolean, now: number): boolean {
    if (button === 1) return false;
    if (open || this.owned.has(button)) return true;
    const t = this.tail.get(button);
    return t !== undefined && now < t.until;
  }
}
