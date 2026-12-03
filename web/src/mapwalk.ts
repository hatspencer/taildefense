// A walk ordered on the map: a double-click (or a double tap) on the minimap or the expanded
// map, or a right-click on either, walks the hero to the spot. The host decides
// (internal/game/mapwalk.go WalkTo); this is its rule ported, so the page can mark the spot
// or say no at once, without a round trip.
//
// No imports, and only erasable TypeScript, so `node test/mapwalk.mts` runs this file as it
// is (npm run check).

// How far from the spot clicked, in tiles, the walk looks for ground to stand on (game.MapSnap).
export const MAP_SNAP = 2;
// The tile kind from which ground is solid (game.TWater).
const T_WATER = 4;
// The host gets a spot to 1/8 of a tile (internal/netplay qpos).
const Q = 8;

// Where a map is drawn on screen, as getBoundingClientRect gives it.
export interface Rect { left: number; top: number; width: number; height: number }

// mapToWorld is the spot in tiles under px, py on a map of w by h tiles drawn whole, north up,
// across r: the minimap and the expanded map alike, which differ only in r. A point on the
// map's very edge (or a pointer captured past it) is kept on the map.
export function mapToWorld(px: number, py: number, r: Rect, w: number, h: number): [number, number] {
  const x = ((px - r.left) / Math.max(1, r.width)) * w, y = ((py - r.top) / Math.max(1, r.height)) * h;
  return [Math.min(Math.max(x, 0), w - 1 / Q), Math.min(Math.max(y, 0), h - 1 / Q)];
}

// What a walk stands on. walkable: the tile is one the host's paths go over (orders.go
// walkable: not solid, no wreck at its middle, no structure but a gate). stand: a survivor's
// middle can be at x, y (commands.go CanStand).
export interface Ground {
  walkable(tx: number, ty: number): boolean;
  stand(x: number, y: number): boolean;
}

// mapSpot is World.MapSpot: x, y itself when a survivor can stand there on a walkable tile,
// else the middle of the nearest walkable tile within MAP_SNAP and a half, the first found
// going row by row on a tie; null when there is none or x, y is off the map.
export function mapSpot(g: Ground, w: number, h: number, x: number, y: number): { x: number; y: number } | null {
  x = Math.round(x * Q) / Q; y = Math.round(y * Q) / Q;
  if (!(x >= 0 && y >= 0 && x < w && y < h)) return null;
  const tx = Math.floor(x), ty = Math.floor(y);
  if (g.walkable(tx, ty) && g.stand(x, y)) return { x, y };
  const reach = MAP_SNAP + 0.5;
  let best = reach * reach, spot: { x: number; y: number } | null = null;
  for (let j = ty - MAP_SNAP; j <= ty + MAP_SNAP; j++) {
    for (let i = tx - MAP_SNAP; i <= tx + MAP_SNAP; i++) {
      if (i < 0 || j < 0 || i >= w || j >= h) continue;
      const cx = i + 0.5, cy = j + 0.5, d = (cx - x) ** 2 + (cy - y) ** 2;
      if (d < best && g.walkable(i, j) && g.stand(cx, cy)) { best = d; spot = { x: cx, y: cy }; }
    }
  }
  return spot;
}

// landLabels is mapwalk.go landLabels: the 4-connected stretches of open terrain numbered from
// 1, solid tiles 0.
export function landLabels(tiles: Uint8Array, w: number, h: number): Int32Array {
  const lab = new Int32Array(w * h), stack: number[] = [];
  let n = 0;
  for (let s = 0; s < tiles.length; s++) {
    if (lab[s] || tiles[s] >= T_WATER) continue;
    lab[s] = ++n;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!, x = i % w, y = (i - x) / w;
      const near = [x + 1 < w ? i + 1 : -1, x > 0 ? i - 1 : -1, y + 1 < h ? i + w : -1, y > 0 ? i - w : -1];
      for (const j of near) {
        if (j >= 0 && !lab[j] && tiles[j] < T_WATER) { lab[j] = n; stack.push(j); }
      }
    }
  }
  return lab;
}

// Reach is World.reaches with its labels kept for one terrain: whether the open ground joins
// two points. Standing on solid ground (shoved there) counts as joined, as on the host.
export class Reach {
  private lab: Int32Array | null = null;
  private of: Uint8Array | null = null;
  reaches(tiles: Uint8Array, w: number, h: number, x0: number, y0: number, x1: number, y1: number): boolean {
    if (this.of !== tiles || !this.lab) { this.lab = landLabels(tiles, w, h); this.of = tiles; }
    const a = this.lab[Math.floor(y0) * w + Math.floor(x0)], b = this.lab[Math.floor(y1) * w + Math.floor(x1)];
    return a === 0 || a === b;
  }
}

// mapWalk says where a walk ordered at x, y from fromX, fromY goes, or why it goes nowhere:
// 'ground' when there is nothing to stand on near the spot, 'way' when no ground leads there.
// fence: before wave 1, the opening's (its middle and reach); the walk stops inside it.
export function mapWalk(g: Ground, reach: Reach, tiles: Uint8Array, w: number, h: number, fromX: number, fromY: number,
  x: number, y: number, fence: { x: number; y: number; r: number } | null): { x: number; y: number } | 'ground' | 'way' {
  const s = mapSpot(g, w, h, x, y);
  if (!s) return 'ground';
  if (!reach.reaches(tiles, w, h, fromX, fromY, s.x, s.y)) return 'way';
  if (fence) {
    // opening.go inFence: a little inside the fence.
    const r = fence.r - 0.5;
    s.x = Math.min(Math.max(s.x, fence.x - r), fence.x + r);
    s.y = Math.min(Math.max(s.y, fence.y - r), fence.y + r);
  }
  return s;
}

// What the host says for each refusal (mapwalk.go ErrNoGround, ErrNoWay).
export const REFUSED = { ground: 'cannot walk there', way: 'no way there from here' };

// DoubleTap tells a double-click or a double tap from two presses: the second within
// DOUBLE_MS of the first and within slop pixels of it. A third press starts again, so a
// triple-click is one double and a single.
export const DOUBLE_MS = 400;
export class DoubleTap {
  private at = -Infinity; private x = 0; private y = 0;
  press(t: number, x: number, y: number, slop: number): boolean {
    const hit = t - this.at <= DOUBLE_MS && Math.hypot(x - this.x, y - this.y) <= slop;
    this.at = hit ? -Infinity : t; this.x = x; this.y = y;
    return hit;
  }
  // A press that was something else (a ping) breaks a double under way.
  reset(): void { this.at = -Infinity; }
}
