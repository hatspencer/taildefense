// Where a carpet bombing run's blasts land: the page's port of internal/game/carpet.go (Cast
// pulling the marked point in to its range, then World.carpet), for the line drawn before the
// cast. test/carpet.mts holds it to the host's own runs.
import type { CarpetDef } from './protocol';

// Seconds from the cast to the run's first blast, for the armory to say: strikeDelay of
// internal/game/carpet.go, which the definitions do not carry. The same test holds it.
export const CARPET_DELAY = 2;

// The middles of the run's blasts, first to last, for a survivor at hx, hy facing aim who marks
// tx, ty on a map w x h tiles. One off the map is lost, as on the host.
export function carpetLine(d: Pick<CarpetDef, 'blasts' | 'length' | 'near'>, range: number, hx: number, hy: number, aim: number, tx: number, ty: number, w: number, h: number): [number, number][] {
  const away = Math.hypot(tx - hx, ty - hy);
  if (range > 0 && away > range) { tx = hx + (tx - hx) / away * range; ty = hy + (ty - hy) / away * range; }
  // Marked underfoot: the way they face.
  const ang = away < d.near ? aim : Math.atan2(ty - hy, tx - hx);
  const out: [number, number][] = [];
  for (let i = 0; i < d.blasts; i++) {
    const k = (i / (d.blasts - 1) - 0.5) * d.length;
    const x = tx + Math.cos(ang) * k, y = ty + Math.sin(ang) * k;
    if (x >= 0 && y >= 0 && x < w && y < h) out.push([x, y]);
  }
  return out;
}
