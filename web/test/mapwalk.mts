// A walk ordered on the map (src/mapwalk.ts): the map's pixels to tiles on the minimap and the
// expanded map, the spot snapped onto ground near a lake or a wood and refused in the middle of
// one, an island no ground leads to, the opening's fence, and a double-click told from two
// clicks. The host's side is internal/game/mapwalk_test.go. Run by `npm run check`.
import { DoubleTap, MAP_SNAP, Reach, landLabels, mapSpot, mapToWorld, mapWalk } from '../src/mapwalk.ts';
import { canStand } from '../src/predict.ts';

let bad = 0;
function want(what: string, ok: boolean, got?: unknown): void {
  if (!ok) { bad++; console.error(`mapwalk: ${what}${got === undefined ? '' : `: got ${JSON.stringify(got)}`}`); }
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

// --- pixels to tiles ---
{
  const W = 640, H = 400;
  // The minimap: 210 px wide, its height in the map's proportion, somewhere in the console.
  const mini = { left: 1000, top: 700, width: 210, height: 210 * H / W };
  // The expanded map: the same map, bigger and elsewhere.
  const big = { left: 16, top: 100, width: 1280, height: 800 };
  for (const [name, r] of [['minimap', mini], ['expanded', big]] as const) {
    let [x, y] = mapToWorld(r.left, r.top, r, W, H);
    want(`${name}: top-left corner`, x === 0 && y === 0, [x, y]);
    [x, y] = mapToWorld(r.left + r.width / 2, r.top + r.height / 2, r, W, H);
    want(`${name}: middle`, near(x, W / 2) && near(y, H / 2), [x, y]);
    [x, y] = mapToWorld(r.left + r.width * 0.25, r.top + r.height * 0.75, r, W, H);
    want(`${name}: a quarter across, three down`, near(x, W / 4) && near(y, H * 0.75), [x, y]);
    // The far edge, and a pointer captured past the map, stay on it.
    [x, y] = mapToWorld(r.left + r.width, r.top + r.height, r, W, H);
    want(`${name}: bottom-right corner on the map`, x < W && y < H && x > W - 1 && y > H - 1, [x, y]);
    [x, y] = mapToWorld(r.left - 50, r.top + r.height + 80, r, W, H);
    want(`${name}: past the edge, kept on it`, x === 0 && y < H && y > H - 1, [x, y]);
  }
}

// --- the spot and the way there ---
// A 40 by 30 field of grass: a lake 7 by 7 at 2..8, a wood 3 by 3 at 12..14, 2..4, and an
// island of grass 22..24 inside a ring of water 18..28.
const W = 40, H = 30, WATER = 4, TREE = 5;
const tiles = new Uint8Array(W * H);
const paint = (x0: number, y0: number, x1: number, y1: number, k: number) => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) tiles[y * W + x] = k;
};
paint(2, 2, 8, 8, WATER);
paint(12, 2, 14, 4, TREE);
paint(18, 18, 28, 28, WATER);
paint(22, 22, 24, 24, 0);
const blocker = { blocked: (tx: number, ty: number) => tx < 0 || ty < 0 || tx >= W || ty >= H || tiles[ty * W + tx] >= WATER, wreck: () => false };
const ground = { walkable: (tx: number, ty: number) => !blocker.blocked(tx, ty), stand: (x: number, y: number) => canStand(blocker, x, y) };

{
  const at = (x: number, y: number) => mapSpot(ground, W, H, x, y);
  let s = at(20.3, 10.6);
  want('open ground: the spot as clicked', s !== null && s.x === 20.25 && s.y === 10.625, s);
  s = at(8.5, 5.5);
  want('the lake\'s edge: onto the shore', s !== null && s.x === 9.5 && s.y === 5.5, s);
  s = at(7.5, 5.5);
  want(`${MAP_SNAP} tiles in: still the shore`, s !== null && s.x === 9.5 && s.y === 5.5, s);
  want('the middle of the lake: nowhere', at(5.5, 5.5) === null, at(5.5, 5.5));
  s = at(13.5, 3.5);
  want('the middle of the wood: beside it', s !== null && !blocker.blocked(Math.floor(s.x), Math.floor(s.y)) && Math.hypot(s.x - 13.5, s.y - 3.5) <= MAP_SNAP + 0.5, s);
  // Grass by the lake but too close to stand on: the middle of its own tile.
  s = at(9.1, 5.5);
  want('a hair from the water: the tile\'s middle', s !== null && s.x === 9.5 && s.y === 5.5, s);
  for (const [x, y] of [[-1, 5], [5, -0.2], [W, 5], [5, H + 3]]) want(`off the map at ${x},${y}`, at(x, y) === null, at(x, y));
}

{
  const lab = landLabels(tiles, W, H);
  want('the field is one stretch', lab[10 * W + 10] === lab[0] && lab[0] > 0);
  want('the island is another', lab[23 * W + 23] > 0 && lab[23 * W + 23] !== lab[0]);
  want('water is none', lab[5 * W + 5] === 0);
  const reach = new Reach();
  want('to the island: no way', mapWalk(ground, reach, tiles, W, H, 15.5, 15.5, 23.5, 23.5, null) === 'way');
  want('into the lake: no ground', mapWalk(ground, reach, tiles, W, H, 15.5, 15.5, 5.5, 5.5, null) === 'ground');
  const s = mapWalk(ground, reach, tiles, W, H, 15.5, 15.5, 8.5, 5.5, null);
  want('to the shore', typeof s === 'object' && s.x === 9.5 && s.y === 5.5, s);
  // Before wave 1 the spot is kept a little inside the fence, as the host's inFence keeps it.
  const f = mapWalk(ground, reach, tiles, W, H, 15.5, 15.5, 38.5, 1.5, { x: 15.5, y: 15.5, r: 8 });
  want('past the fence: at the fence', typeof f === 'object' && f.x === 23 && f.y === 8, f);
}

// --- a double-click ---
{
  const d = new DoubleTap();
  want('one press is not a double', !d.press(1000, 50, 50, 8));
  want('a second, quick and in place, is', d.press(1250, 53, 51, 8));
  want('a third starts again', !d.press(1400, 53, 51, 8));
  want('a slow second is not', !d.press(1900, 53, 51, 8));
  want('a second elsewhere is not', !d.press(2000, 90, 51, 8));
  want('a quick second right there is', d.press(2100, 92, 52, 8));
  d.press(3000, 10, 10, 8);
  d.reset();
  want('nor after a ping', !d.press(3100, 10, 10, 8));
}

if (bad) { console.error(`mapwalk: ${bad} failed`); process.exit(1); }
console.log('mapwalk: ok');
