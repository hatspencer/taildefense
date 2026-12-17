// The taunt wheel: the lines a player has on (TAUNTS), as equal slices round an open hub, the
// first at the top, in the middle of the window while J is held (tauntkey.ts says when and which
// slice). It is always in the same place, so a line's direction is learnt once. The camera
// keeps the survivor in the middle, so the hub is open and they show in it. The slice pointed
// at is lit, a needle in the hub shows the way the pointer moved (the real pointer is hidden and
// may be anywhere), and a caption plate under the ring holds the line's full words.
// It never opens while the taunt cools. See-through, so the fight shows under
// it: about 380 px across, less in a small window, with room under it for the caption. Built
// when it opens and dropped when it closes; while open, a frame touches it only when the slice
// or the needle changes. It takes no pointer: input.ts swallows the clicks made while
// it is open.
import { TAUNT_WORDS } from '../sound/taunt';

const SVG = 'http://www.w3.org/2000/svg';
// In the drawing's units, the whole 400 across: the rim, the slices' inner edge, the hub.
const RIM = 196, INNER = 92, HUB = 86;
// The labels' radius, the furthest out one may go, their font size and the smallest it may
// shrink to.
const LABEL_R = 144, LABEL_OUT = 172, LABEL_PX = 13, LABEL_MIN = 10;
// Fira Code's advance, of its size: the labels are fitted by it, with no layout. A label may be
// squeezed to SQUEEZE of its width before it is made smaller.
const ADVANCE = 0.6, SQUEEZE = 0.84;
// The needle: from NEEDLE_IN out to between NEEDLE_MIN and NEEDLE_OUT by how far the pointer
// has moved (of LEASH px), clear of a survivor in the middle.
const NEEDLE_IN = 34, NEEDLE_MIN = 52, NEEDLE_OUT = INNER - 10, LEASH = 90;
// The room kept under the ring for the caption plate, and so over it too, px.
export const CAPTION_ROOM = 62;

// How wide the wheel is in a w by h window, px: the caption fits under it.
export function wheelSize(w: number, h: number): number {
  return Math.round(Math.max(200, Math.min(380, w * 0.72, h - 2 * CAPTION_ROOM)));
}

// How wide a label of height h, level and centred at radius r on angle theta (0 up, clockwise),
// may be and stay inside a slice of half-angle half between INNER and RIM, with pad to spare.
export function labelRoom(theta: number, half: number, r: number, h: number, pad = 3): number {
  const cx = r * Math.sin(theta), cy = -r * Math.cos(theta);
  const fits = (w: number) => {
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const x = cx + sx * w / 2, y = cy + sy * h / 2, d = Math.hypot(x, y);
      if (d < INNER + pad || d > RIM - pad) return false;
      if (half < Math.PI) {
        let a = Math.atan2(x, -y) - theta;
        a = Math.atan2(Math.sin(a), Math.cos(a));
        // The gap between slices is the stroke's half each side: pad px of it, at distance d.
        if (Math.abs(a) > half - pad / d) return false;
      }
    }
    return true;
  };
  let lo = 0, hi = 2 * RIM;
  for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; }
  return lo;
}

// Where a label of chars characters goes in the slice on angle theta of half-angle half: at
// LABEL_R, or further out where the slice is wider, at LABEL_PX; failing that, the radius with
// the most room and the biggest size down to LABEL_MIN that fits. A label wider than its room
// is squeezed to it (textLength), to SQUEEZE at most but at the smallest size.
export function labelPlace(chars: number, theta: number, half: number): { r: number; px: number; room: number } {
  const need = (px: number) => chars * ADVANCE * px * SQUEEZE;
  let best = { r: LABEL_R, px: LABEL_PX, room: labelRoom(theta, half, LABEL_R, LABEL_PX) };
  for (let r = LABEL_R; r <= LABEL_OUT; r += 4) {
    const room = labelRoom(theta, half, r, LABEL_PX);
    if (room >= need(LABEL_PX)) return { r, px: LABEL_PX, room };
    if (room > best.room) best = { r, px: LABEL_PX, room };
  }
  for (let px = LABEL_PX - 0.5; px >= LABEL_MIN && best.room < need(best.px); px -= 0.5) {
    best = { r: best.r, px, room: labelRoom(theta, half, best.r, px) };
  }
  return best;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, parent: Element, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  parent.appendChild(e);
  return e;
}

const pt = (r: number, a: number) => `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`;

export class TauntWheel {
  private root: HTMLElement | null = null;
  private slices: SVGPathElement[] = [];
  private labels: SVGTextElement[] = [];
  private needle: SVGGElement | null = null;
  private stem: SVGLineElement | null = null;
  private tip: SVGPathElement | null = null;
  private cap: HTMLElement | null = null;
  private lines: number[] = [];
  private lit = -2;
  private aim = ''; // the needle's transform, '' hidden

  constructor(private parent: HTMLElement) {}

  get isOpen(): boolean { return this.root !== null; }

  // Opens the wheel of lines (line numbers, in file order) centred at cx, cy px, size px across.
  open(lines: number[], cx: number, cy: number, size: number): void {
    this.close();
    this.lines = lines;
    const root = document.createElement('div');
    root.className = 'wheel';
    Object.assign(root.style, { left: `${cx - size / 2}px`, top: `${cy - size / 2}px`, width: `${size}px`, height: `${size}px` });
    const s = svg('svg', root, { viewBox: '-200 -200 400 400', 'aria-hidden': 'true' });
    const n = lines.length, step = 2 * Math.PI / n, half = step / 2;
    this.slices = []; this.labels = [];
    for (let i = 0; i < n; i++) {
      const a = i * step;
      const d = n === 1
        ? `M 0 ${-RIM} A ${RIM} ${RIM} 0 1 1 0 ${RIM} A ${RIM} ${RIM} 0 1 1 0 ${-RIM} Z M 0 ${-INNER} A ${INNER} ${INNER} 0 1 0 0 ${INNER} A ${INNER} ${INNER} 0 1 0 0 ${-INNER} Z`
        : `M ${pt(INNER, a - half)} L ${pt(RIM, a - half)} A ${RIM} ${RIM} 0 0 1 ${pt(RIM, a + half)} L ${pt(INNER, a + half)} A ${INNER} ${INNER} 0 0 0 ${pt(INNER, a - half)} Z`;
      this.slices.push(svg('path', s, { class: 'sl', d, 'fill-rule': 'evenodd' }));
      const name = TAUNT_WORDS[lines[i]].name;
      const { r, px, room } = labelPlace(name.length, a, n === 1 ? Math.PI : half);
      const t = svg('text', s, { class: 'lb', x: (r * Math.sin(a)).toFixed(2), y: (-r * Math.cos(a)).toFixed(2), 'font-size': px });
      if (name.length * ADVANCE * px > room) { t.setAttribute('textLength', room.toFixed(1)); t.setAttribute('lengthAdjust', 'spacingAndGlyphs'); }
      t.textContent = name;
      this.labels.push(t);
    }
    svg('circle', s, { class: 'hub', r: HUB });
    // The needle, pointing up before it is turned: a line from near the middle to a chevron.
    const g = svg('g', s, { class: 'needle' });
    this.stem = svg('line', g, { x1: 0, y1: -NEEDLE_IN, x2: 0, y2: -NEEDLE_OUT + 6 });
    this.tip = svg('path', g, { d: `M -7 ${-NEEDLE_OUT + 8} L 0 ${-NEEDLE_OUT - 4} L 7 ${-NEEDLE_OUT + 8} Z` });
    this.needle = g;
    this.cap = document.createElement('div');
    this.cap.className = 'wcap';
    root.appendChild(this.cap);
    this.lit = -2; this.aim = 'x';
    this.parent.appendChild(root);
    this.root = root;
    document.documentElement.classList.add('wheeling');
  }

  // The slice pointed at (-1 none), and the way the pointer has moved, px (null before it has).
  update(slice: number, vec: [number, number] | null): void {
    if (!this.root || !this.cap || !this.needle) return;
    // The needle: turned to the vector, longer the further the pointer went, up to the leash.
    let aim = '', len = 0;
    if (vec) {
      const d = Math.hypot(vec[0], vec[1]), a = Math.atan2(vec[0], -vec[1]) * 180 / Math.PI;
      len = Math.round(NEEDLE_MIN + (NEEDLE_OUT - NEEDLE_MIN) * Math.min(1, d / LEASH));
      aim = `rotate(${a.toFixed(1)})|${len}`;
    }
    if (aim !== this.aim) {
      this.aim = aim;
      if (aim) {
        this.needle.setAttribute('transform', aim.split('|')[0]);
        this.stem?.setAttribute('y2', String(-len + 6));
        this.tip?.setAttribute('transform', `translate(0 ${NEEDLE_OUT - len})`);
      }
      this.needle.classList.toggle('on', aim !== '');
    }
    if (slice === this.lit) return;
    if (this.lit >= 0) { this.slices[this.lit]?.classList.remove('on'); this.labels[this.lit]?.classList.remove('on'); }
    if (slice >= 0) { this.slices[slice]?.classList.add('on'); this.labels[slice]?.classList.add('on'); }
    this.lit = slice;
    // The caption: the words of the slice pointed at, or what to do.
    this.cap.replaceChildren();
    const span = (text: string, cls: string) => { const e = document.createElement('span'); e.className = cls; e.textContent = text; this.cap!.appendChild(e); };
    if (slice >= 0) span(TAUNT_WORDS[this.lines[slice]].text, 'words');
    else span('move the mouse toward a line', 'idle');
  }

  close(): void {
    document.documentElement.classList.remove('wheeling');
    this.root?.remove();
    this.root = null; this.needle = null; this.stem = null; this.tip = null; this.cap = null; this.slices = []; this.labels = [];
  }
}
