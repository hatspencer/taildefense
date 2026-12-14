import * as THREE from 'three/webgpu';
import { blend, darker, PAL } from './palette';
import { box, cyl, dodeca, part, type Part } from './util';

// ---- The scrapyard: a breaker's yard gone to rust, a landmark of the map ----
//
// Four sites (internal/game/bigsites.go), each a prop `(open) => Part[]` built
// in tiles (scale 1 in loot.ts PROPS), facing +x, standing on y = 0 and centred on the site's
// spot. Footprints are half-length by half-width, the convention of wreckHalf in
// internal/game/wreck.go:
// - the crane, scenery, solid as 1.2 x 1.2: a tracked yard crane, faded yellow, its lattice
//   boom out over +x and a scrap magnet on its rope. `open` is the drop: shut (false) a crushed
//   car hangs on the magnet 3 tiles out (the sim's hulkOut), high over a survivor's head; open
//   (true) the magnet hangs empty and the car lies burst flat under it, knee-high at most, as
//   the sim lets everyone walk over it. The box is the crane's tracks.
// - the car stack, lootable, 1.6 x 0.9: two or three flattened car hulks stacked askew. Three
//   looks (CARSTACK_LOOKS, by a hash of the spot as a wagon's are): the paint, the lean and
//   the count. Searched, the top hulk's boot is prised up and what was pulled out lies by it.
// - the yard office, lootable, 1.4 x 1.0: a tin site cabin on blocks, its door on +x, a
//   hand-painted board under the eave on +z. Searched, the door hangs open, papers are out.
//
// - the yard (scrapyardProp, built by scrapYard): the ground trodden to oily dirt, a fence of
//   chain link and corrugated sheet with its gate on +x, tyre piles, heaps of loose scrap, oil
//   drums, kept off the plan's parts.
//
// Sizes: a tile is 1.18 m (a 1.8 m survivor is 1.53 tiles). The hulks are cars at 0.6 tiles a
// metre (HS), a little over the wrecks' 0.55 (loot.ts VEH), as a crushed car spreads; the
// office is built in metres at the survivors' 0.85.

const PI = Math.PI;

function hash(i: number, s: number): number {
  let h = Math.imul(i * 374761393 + s * 668265263, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---- Colours ----

// The crane's construction yellow, faded and dusty, as the quarry's digger (wilds.ts).
const YEL = blend(PAL.hardHat, 0xa89a74, 0.34), YEL_DARK = darker(YEL, 0.68), YEL_FADE = blend(YEL, 0xb4aa86, 0.3);
const RUST = PAL.rust, RUST_DARK = 0x5a3220, RUST_PALE = 0x8a5a34;
const TIN = 0x6a6454, TIN_DARK = 0x524c40, TIN_PALE = 0x7a7462;
const STEEL = blend(PAL.steel, PAL.canvas, 0.25), STEEL_DARK = PAL.steelDark;
const INK = PAL.inkWarm, TYRE = PAL.rubber;
const GLASS = 0x2c3434, GLASS_LIT = 0x52605e;
const SOOT = 0x2a2620, OIL = 0x2c281e, OIL_SHEEN = 0x363428;
const TRACK = 0x2e2a24, TRACK_LIT = 0x4a443a;
const MESH = 0x4e4c42, POST = 0x6e6a5a;
// Car paint, faded (loot.ts PAINT and two more).
// Pulled down and dirtied towards the ground so no roof outshouts a survivor.
const PAINT = [0x5e686a, 0x6e4232, 0x5e6446, 0x8e846a, 0x76746c, 0x46505a, 0x7a5e34, 0x4e6458, 0x7e3a2a].map((c) => darker(blend(c, 0x4a4234, 0.3), 0.86));
// A pale grey hulk for the middle of a stack, so its layers count.
const PALE_CAR = 0x7a786e;
// Rust gone dull under dust: blots, not stickers.
const GRIME = blend(RUST_DARK, 0x4a4030, 0.4), GRIME_LIT = blend(RUST_DARK, 0x5a4c34, 0.55);
// The magnet: a pale worn steel face, a copper coil band, hazard stripes round its rim.
const MAG_FACE = blend(PAL.steelLit, 0x7a6a50, 0.3), COIL = 0x6e4428, HAZARD = blend(PAL.hardHat, 0x8a7a50, 0.25), CABLE = 0x8a7e5c;
// The yard's dirt: trodden dust a little darker than the ground round it, one shade (a
// shade between it and the ground at the edge came out as pale facets: tufts do that job).
const YARD = [0x584a2c, 0x5a4b2d];
const DUST = 0x6e6248;
const WOOD = blend(PAL.wood, PAL.stone, 0.4), WOOD_DARK = darker(WOOD, 0.7);
const CONC = 0x6e685a;

// ---- Building blocks ----

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const bx = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => part(box(w, h, d), c, x, y, z, rx, ry, rz);
const cy = (r: number, h: number, c: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, seg = 8, r2 = r, ends: 'both' | 'top' | 'bottom' | 'none' = 'both') => part(cyl(r, r2, h, seg, ends), c, x, y, z, rx, ry, rz);
const lump = (r: number, c: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0) => part(dodeca(r), c, x, y, z, 0, ry, 0, sx, sy, sz);

// A square bar from a to b, t thick (t2 across).
function rod(a: number[], b: number[], t: number, c: number, t2 = t): Part {
  const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
  const g = box(len, t, t2);
  g.applyMatrix4(new THREE.Matrix4().compose(V((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), d.normalize()), V(1, 1, 1)));
  return { geo: g, color: c };
}
// A round pipe from a to b, open at its ends.
function pipe(a: number[], b: number[], r: number, c: number, seg = 5): Part {
  const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return { geo: g, color: c };
}
// A thin strip from a to b, t wide, its faces towards n and away: a wire, a cable, a lacing
// bar, four triangles where a box is twelve.
function strip(a: number[], b: number[], t: number, c: number, n: number[] = [0, 0, 1], one = false): Part {
  const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]), w = d.clone().cross(V(n[0], n[1], n[2])).normalize().multiplyScalar(t / 2);
  const A = V(a[0], a[1], a[2]), B = V(b[0], b[1], b[2]);
  const q = [A.clone().sub(w), B.clone().sub(w), B.clone().add(w), A.clone().add(w)];
  const tri = (i: number, j: number, k: number) => [q[i].x, q[i].y, q[i].z, q[j].x, q[j].y, q[j].z, q[k].x, q[k].y, q[k].z];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(one ? [...tri(0, 2, 1), ...tri(0, 3, 2)] : [...tri(0, 2, 1), ...tri(0, 3, 2), ...tri(0, 1, 2), ...tri(0, 2, 3)]), 3));
  return { geo: g, color: c };
}
// A flat face, w by h, facing +z before it is turned: a decal, a panel, a pane.
function plate(w: number, h: number, c: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Part {
  const g = new THREE.PlaneGeometry(w, h); g.deleteAttribute('uv');
  return part(g, c, x, y, z, rx, ry, rz);
}
// A flat face lying on the ground (or a top at y), w along x and d along z, turned ry.
function flat(w: number, d: number, c: number, x: number, y: number, z: number, ry = 0): Part {
  const g = new THREE.PlaneGeometry(w, d); g.deleteAttribute('uv');
  g.rotateX(-PI / 2); g.rotateY(ry); g.translate(x, y, z);
  return { geo: g, color: c };
}
// A ragged stain on the ground: a flat polygon of n corners, r round, pulled about by hash.
function stain(r: number, c: number, x: number, y: number, z: number, seed: number, sx = 1, sz = 1, n = 7): Part {
  const pos: number[] = [];
  const pt = (k: number) => { const a = (k % n) / n * 2 * PI, rr = r * (0.7 + 0.5 * hash(seed, k % n)); return [x + Math.cos(a) * rr * sx, y, z + Math.sin(a) * rr * sz]; };
  for (let k = 0; k < n; k++) pos.push(x, y, z, ...pt(k + 1), ...pt(k));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  return { geo: g, color: c };
}
// A small ragged blot (rust, grime) lying flat at y.
const blot = (r: number, c: number, x: number, y: number, z: number, seed: number): Part => stain(r, c, x, y, z, seed, 1.3, 1, 6);
// A side-on outline, (x, y) pairs, pushed out w across z about the middle.
function slab(pts: number[], w: number, c: number): Part {
  const s = new THREE.Shape();
  s.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) s.lineTo(pts[i], pts[i + 1]);
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 1 });
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g.translate(0, 0, -w / 2);
  return { geo: g, color: c };
}
// Parts moved: turned rz, rx, then ry (a heading, +x towards +z as writeMatrix turns), then put
// at x, y, z.
function moved(ps: Part[], x: number, y: number, z: number, heading = 0, rx = 0, rz = 0): Part[] {
  const m = new THREE.Matrix4().makeTranslation(x, y, z)
    .multiply(new THREE.Matrix4().makeRotationY(-heading))
    .multiply(new THREE.Matrix4().makeRotationX(rx))
    .multiply(new THREE.Matrix4().makeRotationZ(rz));
  for (const p of ps) p.geo.applyMatrix4(m);
  return ps;
}
function scaled(ps: Part[], s: number): Part[] {
  for (const p of ps) p.geo.scale(s, s, s);
  return ps;
}
// Turns parts about a pivot (a door on its hinge, a lid).
function swing(ps: Part[], px: number, py: number, pz: number, rx: number, ry: number, rz: number): Part[] {
  const m = new THREE.Matrix4().makeTranslation(px, py, pz)
    .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)))
    .multiply(new THREE.Matrix4().makeTranslation(-px, -py, -pz));
  for (const p of ps) p.geo.applyMatrix4(m);
  return ps;
}

// ---- A crushed car ----

// Hulks are built in metres and set down at HS tiles a metre.
const HS = 0.6;
const HL = 4.3, HW = 2.0, HH = 0.74;

interface Hulk { paint: number; seed: number; crush?: number; door?: boolean; bare?: boolean }

// A car crushed flat in the press: the body a low slab with the roof pushed down to the
// bonnet's line, the glasshouse a dark slot, the wheels gone to stubs in their arches, the
// bumpers bent, the paint bleached on top and gone to rust in patches. Centred, on y = 0,
// nose to +x, in metres.
function hulk(o: Hulk): Part[] {
  const k = o.crush ?? 1, s = o.seed, body = o.paint, dark = darker(body, 0.66), fade = blend(body, DUST, 0.3), grime = blend(body, OIL, 0.35), half = HW / 2, h = HL / 2;
  // The top's line, nose to tail; the slab's outline runs round under it.
  const top = [[h + 0.02, 0.42], [h - 0.25, 0.56], [1.15, 0.62 + 0.05 * hash(s, 1)], [0.35, HH], [-0.8, HH - 0.04 * hash(s, 2)], [-1.7, 0.64], [-h + 0.02, 0.5]];
  const pts = [-h, 0.04, h, 0.06];
  for (const [x, y] of top) pts.push(x, y * k);
  const topY = (x: number) => {
    for (let i = 0; i + 1 < top.length; i++) {
      const [x0, y0] = top[i], [x1, y1] = top[i + 1];
      if (x <= x0 && x >= x1) return (y0 + (y1 - y0) * (x - x0) / (x1 - x0)) * k;
    }
    return 0.5 * k;
  };
  const slope = (x: number) => Math.atan2(topY(x + 0.1) - topY(x - 0.1), 0.2);
  const p: Part[] = [slab(pts, HW, body)];
  // On the top: the roof bleached by the sun, rust, a dent's shadow, dust.
  const onTop = (w: number, d: number, c: number, x: number, z: number, ry = 0) => {
    const q = flat(w, d, c, 0, 0, 0, ry);
    q.geo.rotateZ(slope(x)); q.geo.translate(x, topY(x) + 0.012, z);
    return q;
  };
  // A ragged blot lying on the top.
  const blotOn = (r: number, c: number, x: number, z: number, seed: number) => {
    const q = stain(r, c, 0, 0, 0, seed, 1.9, 0.6, 6);
    q.geo.rotateZ(slope(x)); q.geo.translate(x, topY(x) + 0.014, z);
    return q;
  };
  // On the top: the windscreen and the back window pressed flat, dark glass crazed pale; the
  // roof between them bleached by the sun; rust; the buckle where the pillars went.
  p.push(
    onTop(0.62, HW - 0.36, GLASS, 0.72, 0),
    onTop(0.2, 0.5, GLASS_LIT, 0.78, 0.25 - 0.5 * hash(s, 16), 0.5),
    onTop(0.42, HW - 0.42, GLASS, -1.42, 0),
    onTop(1.9, 0.16, fade, -0.3, 0.32), onTop(1.4, 0.12, fade, -0.5, -0.4),
    blotOn(0.26 + 0.1 * hash(s, 3), GRIME_LIT, 1.6 - 0.25 * hash(s, 4), (hash(s, 5) - 0.5) * 1.0, s),
    blotOn(0.2, GRIME, -0.6 + hash(s, 7) * 0.5, (hash(s, 8) - 0.5) * 1.2, s + 1),
    blotOn(0.34, grime, -0.1, (hash(s, 9) - 0.5) * 0.6, s + 2),
    onTop(0.08, HW - 0.2, dark, 0.38, 0), onTop(0.08, HW - 0.2, dark, -1.15, 0),
  );
  for (const sd of [1, -1]) {
    const z = sd * (half + 0.012);
    const side = (w: number, hh: number, c: number, x: number, y: number) => plate(w, hh, c, x, y, z, 0, sd > 0 ? 0 : PI, 0);
    // The glasshouse crushed to a dark slot, a pillar or two still standing in it; the fold
    // the press left along the flank; the floorpan's dark seam at the foot; the wheels
    // squashed in their arches.
    p.push(
      side(2.6, 0.17 * k, 0x24221c, -0.3, 0.52 * k),
      side(0.1, 0.17 * k, body, 0.42, 0.52 * k), side(0.12, 0.17 * k, body, -0.75, 0.52 * k),
      side(3.6, 0.05, dark, 0, 0.3 * k),
      side(HL - 0.06, 0.13, INK, 0, 0.07),
      side(0.4 + 0.3 * hash(s, 10 + sd), 0.1, GRIME_LIT, -0.4 + hash(s, 12 + sd) * 1.6, 0.2 * k),
      side(0.02, 0.24 * k, INK, 0.12, 0.3 * k),
    );
    // The wheels, or on a stripped one (in a stack) only the empty arches.
    if (o.bare) p.push(side(0.62, 0.2 * k, INK, 1.3, 0.12 * k), side(0.62, 0.2 * k, INK, -1.3, 0.12 * k));
    else p.push(
      cy(0.3, 0.18, TYRE, 1.3, 0.17 * k, sd * (half - 0.03), PI / 2, 0, 0, 6, 0.3, sd > 0 ? 'top' : 'bottom'),
      cy(0.3, 0.18, TYRE, -1.3, 0.17 * k, sd * (half - 0.03), PI / 2, 0, 0, 6, 0.3, sd > 0 ? 'top' : 'bottom'),
      part(new THREE.CircleGeometry(0.16, 6), STEEL_DARK, 1.3, 0.17 * k, sd * (half + 0.064), 0, sd > 0 ? 0 : PI, 0),
      part(new THREE.CircleGeometry(0.16, 6), STEEL_DARK, -1.3, 0.17 * k, sd * (half + 0.064), 0, sd > 0 ? 0 : PI, 0),
    );
  }
  // The bumpers, bent, and the lamp sockets empty.
  p.push(
    bx(0.12, 0.13, HW * 0.92, STEEL_DARK, h + 0.05, 0.24 * k, 0.05, 0, 0.1 * (hash(s, 14) - 0.5), 0),
    bx(0.12, 0.13, HW * 0.9, STEEL_DARK, -h - 0.05, 0.26 * k, -0.04, 0, 0.16 * (hash(s, 15) - 0.5), 0.06),
    plate(0.28, 0.1, INK, h + 0.03, 0.37 * k, 0.6, 0, PI / 2, 0), plate(0.28, 0.1, INK, h + 0.03, 0.37 * k, -0.6, 0, PI / 2, 0),
    plate(0.3, 0.1, 0x6a2a1c, -h - 0.03, 0.4 * k, 0.6, 0, -PI / 2, 0),
  );
  // A door skin torn half off, standing out from the flank.
  if (o.door) p.push(...swing([bx(1.0, 0.26 * k, 0.04, body, -0.2, 0.3 * k, half + 0.03)], -0.7, 0.3 * k, half, 0, -0.45, 0));
  return p;
}

// ---- The crane ----

// Where the boom's foot pins to the house, where its head is, where the magnet hangs.
const BOOM_FOOT = [0.78, 1.32, 0], BOOM_TIP = [3.0, 5.72, 0];
// The magnet: its middle under the boom's head, its underside's height.
const MAG_X = BOOM_TIP[0], MAG_R = 0.48, MAG_Y = 3.55;
// The held hulk's turn about the rope, so the camera sees it as a car, not end-on.
const HELD_YAW = 0.42;

// The crane's tracked undercarriage, house and cab, all but the boom.
function craneBody(): Part[] {
  const p: Part[] = [];
  // The tracks: a slab each side with its idlers, the shoes' tops lighter, mud caked on.
  for (const s of [1, -1]) {
    const z = s * 0.82;
    p.push(
      bx(1.9, 0.46, 0.52, TRACK, 0, 0.27, z),
      cy(0.24, 0.52, TRACK, 0.95, 0.26, z, PI / 2, 0, 0, 6),
      cy(0.24, 0.52, TRACK, -0.95, 0.26, z, PI / 2, 0, 0, 6),
      flat(1.9, 0.46, TRACK_LIT, 0, 0.505, z),
      plate(1.5, 0.12, 0x3c3428, 0, 0.12, z + s * 0.265, 0, s > 0 ? 0 : PI, 0),
      ...[-0.6, -0.2, 0.2, 0.6].map((x) => plate(0.16, 0.16, STEEL_DARK, x, 0.27, z + s * 0.266, 0, s > 0 ? 0 : PI, 0)),
    );
  }
  // The carbody between them and the slewing ring.
  p.push(bx(1.2, 0.3, 1.14, YEL_DARK, 0, 0.42, 0), cy(0.62, 0.14, STEEL_DARK, 0, 0.64, 0, 0, 0, 0, 10, 0.62, 'top'));
  // The house: engine and winches under a deck, louvres down its flank, rust at its foot.
  const hx0 = -1.02, hx1 = 0.62, hy0 = 0.71, hy1 = 1.72, hz = 0.7;
  p.push(bx(hx1 - hx0, hy1 - hy0, hz * 2, YEL, (hx0 + hx1) / 2, (hy0 + hy1) / 2, 0));
  for (const s of [1, -1]) {
    const z = s * (hz + 0.012), r = s > 0 ? 0 : PI;
    p.push(
      ...[-0.75, -0.55, -0.35].map((x) => plate(0.12, 0.5, YEL_DARK, x, 1.25, z, 0, r, 0)),
      plate(1.6, 0.14, GRIME_LIT, -0.2, 0.79, z, 0, r, 0),
      plate(0.3, 0.6, RUST_DARK, 0.2 - s * 0.4, 1.2, z, 0, r, 0),
      plate(0.5, 0.08, darker(YEL, 0.8), -0.1, 1.62, z, 0, r, 0),
    );
  }
  // The counterweight slung off the back, heavier and darker; soot from the stack.
  p.push(
    bx(0.42, 0.72, 1.5, YEL_DARK, -1.22, 1.08, 0),
    plate(1.5, 0.2, RUST_DARK, -1.435, 0.8, 0, 0, -PI / 2, 0),
    flat(1.0, 1.2, YEL_FADE, -0.3, hy1 + 0.005, -0.05),
    blot(0.28, GRIME_LIT, 0.1, hy1 + 0.01, -0.3, 21),
    cy(0.07, 0.42, SOOT, -0.7, hy1 + 0.21, -0.38, 0, 0, 0, 6, 0.07, 'top'),
    flat(0.5, 0.35, SOOT, -0.55, hy1 + 0.012, -0.38),
  );
  // The handrail round the deck: posts and a rail, thin.
  for (const z of [0.66, -0.66]) p.push(strip([-0.95, hy1 + 0.36, z], [0.1, hy1 + 0.36, z], 0.035, YEL_DARK, [0, 0.6, z]), ...[-0.9, -0.4, 0.05].map((x) => strip([x, hy1, z], [x, hy1 + 0.36, z], 0.035, YEL_DARK, [0, 0, 1])));
  // The cab on the front corner on the camera's side: glazed, one pane broken, a step.
  const cx0 = 0.22, cx1 = 0.98, cz0 = 0.22, cz1 = 0.86, cy0 = 0.76, cy1 = 1.86;
  p.push(bx(cx1 - cx0, cy1 - cy0, cz1 - cz0, YEL, (cx0 + cx1) / 2, (cy0 + cy1) / 2, (cz0 + cz1) / 2));
  p.push(
    bx(cx1 - cx0 + 0.08, 0.06, cz1 - cz0 + 0.08, YEL_DARK, (cx0 + cx1) / 2, cy1 + 0.03, (cz0 + cz1) / 2),
    plate(0.5, 0.48, GLASS, cx1 + 0.012, 1.48, (cz0 + cz1) / 2, 0, PI / 2, 0),
    plate(0.5, 0.48, GLASS, (cx0 + cx1) / 2 + 0.05, 1.48, cz1 + 0.012),
    plate(0.22, 0.2, INK, (cx0 + cx1) / 2 + 0.17, 1.6, cz1 + 0.016),
    plate(0.18, 0.08, GLASS_LIT, (cx0 + cx1) / 2 - 0.08, 1.67, cz1 + 0.016),
    plate(0.06, 0.6, YEL_DARK, (cx0 + cx1) / 2 - 0.25, 1.15, cz1 + 0.014),
    plate(0.5, 0.1, GRIME, (cx0 + cx1) / 2, 0.86, cz1 + 0.014),
    bx(0.3, 0.05, 0.16, STEEL_DARK, (cx0 + cx1) / 2, 0.6, cz1 + 0.06),
  );
  // The gantry on the deck, from which the boom's pendants run to its head.
  const gx = -0.42, gy = 2.86;
  for (const z of [0.42, -0.42]) p.push(rod([-0.78, hy1, z], [gx, gy, z * 0.7], 0.08, YEL_DARK), rod([0.3, hy1, z], [gx, gy, z * 0.7], 0.07, YEL_DARK));
  p.push(rod([gx, gy, 0.32], [gx, gy, -0.32], 0.09, YEL_DARK));
  // The boom's lugs on the house front.
  for (const z of [0.3, -0.3]) p.push(bx(0.3, 0.32, 0.08, YEL_DARK, 0.68, 1.3, z));
  // Oil under it, the ground scuffed by the tracks.
  p.push(stain(0.7, OIL, 0.1, 0.01, 0.1, 3, 1.3, 1), stain(0.4, OIL_SHEEN, -0.5, 0.012, -0.3, 4));
  return p;
}

// The lattice boom from its foot to its head, and the ropes.
function craneBoom(): Part[] {
  const p: Part[] = [];
  const f = V(BOOM_FOOT[0], BOOM_FOOT[1], 0), t = V(BOOM_TIP[0], BOOM_TIP[1], 0), along = t.clone().sub(f), len = along.length();
  const u = along.clone().normalize(), n = V(-u.y, u.x, 0);
  // A point of the boom: s along it (0..1), up off its axis (in the boom's plane), across (z).
  const at = (sAlong: number, up: number, z: number): number[] => {
    const q = f.clone().addScaledVector(u, sAlong * len).addScaledVector(n, up);
    return [q.x, q.y, z];
  };
  const wz = (s: number) => 0.25 - 0.08 * s, wd = (s: number) => 0.22 - 0.07 * s;
  // The four chords, faded yellow, the lower pair a shade darker.
  for (const z of [1, -1]) {
    p.push(rod(at(0.04, wd(0), z * wz(0)), at(0.98, wd(1), z * wz(1)), 0.075, YEL));
    p.push(rod(at(0.04, -wd(0), z * wz(0)), at(0.98, -wd(1), z * wz(1)), 0.075, YEL_DARK));
  }
  // The lacing: a zigzag down each flank (strips facing out), bars across the top.
  const N = 11;
  for (let i = 0; i < N; i++) {
    const s0 = 0.06 + 0.9 * i / N, s1 = 0.06 + 0.9 * (i + 1) / N;
    for (const z of [1, -1]) {
      const a = i % 2 ? at(s0, wd(s0), z * wz(s0)) : at(s0, -wd(s0), z * wz(s0));
      const b = i % 2 ? at(s1, -wd(s1), z * wz(s1)) : at(s1, wd(s1), z * wz(s1));
      p.push(strip(a, b, 0.04, YEL_DARK, [0, 0, z]));
    }
    if (i % 2 === 0) p.push(strip(at(s0, wd(s0), wz(s0)), at(s0, wd(s0), -wz(s0)), 0.04, YEL_DARK, [0, 1, 0]));
  }
  // The foot section plated in, rust where the rain sits; the head's sheaves.
  p.push(
    rod(at(0, 0, 0), at(0.1, 0, 0), wd(0) * 2, YEL, wz(0) * 2),
    plate(0.5, 0.3, GRIME, ...at(0.05, 0, wz(0) + 0.012) as [number, number, number], 0, 0, Math.atan2(u.y, u.x)),
  );
  const head = at(1, 0, 0);
  p.push(
    bx(0.42, 0.34, 0.36, YEL_DARK, head[0] - 0.05, head[1], 0, 0, 0, Math.atan2(u.y, u.x)),
    cy(0.2, 0.12, STEEL_DARK, head[0] + 0.1, head[1] - 0.06, 0, PI / 2, 0, 0, 8),
    blot(0.15, GRIME, head[0] - 0.05, head[1] + 0.175, 0, 22),
  );
  // The pendants from the gantry to the head; the hoist rope up the boom from the drum.
  const gtop = [-0.42, 2.86];
  for (const z of [0.2, -0.2]) p.push(strip([gtop[0], gtop[1], z], [head[0] - 0.15, head[1] + 0.15, z * 0.6], 0.035, STEEL_DARK, [0, 1, 0]));
  p.push(strip([0.4, 1.6, 0], [head[0] + 0.05, head[1] + 0.12, 0], 0.03, STEEL_DARK, [0, 0, 1]));
  return p;
}

// The magnet: a fat steel disc with ribs over its top, the chains of its bridle up to the
// swivel, the rope up to the head, and its power cable hanging slack from the boom. dx is how
// far it has swung off plumb.
function magnet(dx: number): Part[] {
  const x = MAG_X + dx, y0 = MAG_Y, hgt = 0.22, top = y0 + hgt, sw = top + 0.42;
  // The housing: a flat steel face, pale and worn, round it the rim in hazard stripes; the
  // coil's copper band; a junction box in hazard yellow. Nothing like a tyre.
  const p: Part[] = [
    cy(MAG_R, hgt, MAG_FACE, x, y0 + hgt / 2, 0, 0, 0, 0, 12, MAG_R, 'top'),
    cy(MAG_R * 0.62, 0.05, COIL, x, top + 0.025, 0, 0, 0, 0, 12, MAG_R * 0.62, 'none'),
    part(new THREE.CircleGeometry(MAG_R * 0.56, 10), STEEL, x, top + 0.05, 0, -PI / 2),
    blot(0.13, GRIME, x - 0.22, top + 0.004, 0.12, 9),
    cy(0.1, 0.12, STEEL_DARK, x, top + 0.11, 0, 0, 0, 0, 6, 0.1, 'top'),
    bx(0.18, 0.12, 0.2, HAZARD, x + 0.22, top + 0.06, -0.14),
  ];
  for (let k = 0; k < 12; k += 2) {
    const a0 = k / 12 * 2 * PI, a1 = (k + 1) / 12 * 2 * PI, r = MAG_R + 0.004;
    const c0 = [x + Math.cos(a0) * r, 0, Math.sin(a0) * r], c1 = [x + Math.cos(a1) * r, 0, Math.sin(a1) * r];
    p.push(quad([c1[0], y0 + 0.02, c1[2]], [c0[0], y0 + 0.02, c0[2]], [c0[0], top - 0.02, c0[2]], [c1[0], top - 0.02, c1[2]], HAZARD));
  }
  // The bridle: three chains from the rim to the swivel.
  for (let k = 0; k < 3; k++) {
    const a = k * 2 * PI / 3 + 0.3;
    p.push(strip([x + Math.cos(a) * MAG_R * 0.7, top + 0.05, Math.sin(a) * MAG_R * 0.7], [x, sw, 0], 0.04, STEEL_DARK, [Math.cos(a + PI / 2), 0, Math.sin(a + PI / 2)]));
  }
  p.push(cy(0.07, 0.14, STEEL, x, sw + 0.05, 0, 0, 0, 0, 6));
  // The rope up to the head's sheave.
  p.push(strip([x, sw + 0.1, 0], [BOOM_TIP[0] + 0.1, BOOM_TIP[1] - 0.25, 0], 0.035, STEEL_DARK));
  // The power cable, sagging in a loop from half up the boom to the box on the magnet.
  const c0 = [2.3, 4.15, 0.22], c1 = [x - 0.2, top + 0.05, 0.42], c2 = [x + 0.22, top + 0.12, -0.12];
  p.push(strip(c0, c1, 0.04, CABLE, [0, 0, 1]), strip(c1, c2, 0.04, CABLE, [0, 0, 1]));
  return p;
}

// The crane: `dropped` false, a crushed car hangs on the magnet; true, the magnet hangs empty
// and the car lies smashed under it.
export function craneProp(dropped: boolean): Part[] {
  const p = [...craneBody(), ...craneBoom(), ...magnet(dropped ? 0.18 : 0)];
  const car: Hulk = { paint: PAINT[1], seed: 7, door: true };
  if (!dropped) {
    // Hanging off the magnet's face, nose down a little where it took hold off its middle.
    const h = scaled(hulk(car), HS);
    p.push(...moved(h, MAG_X, MAG_Y - HH * HS - 0.02, 0.02, HELD_YAW, 0.05, -0.1));
    // Its shadow on the ground where it would land, the magnet's in it: the mark of the drop.
    p.push(...moved([stain(1.0, PAL.shadow, 0, 0.018, 0, 13, 1.35, 0.62, 9)], MAG_X, 0, 0.02, HELD_YAW), stain(0.4, PAL.shadowDeep, MAG_X, 0.02, 0, 14, 1, 1, 7));
  } else {
    // Burst flat where it hit: the sim lets everyone walk over it, so it is no higher than a
    // knee, the body split and spread wider than a car, its doors, bonnet and a wheel thrown
    // off flat round it, glass fanned out on a ring of dust.
    const h = hulk({ ...car, crush: 0.42, door: false });
    for (const q of h) q.geo.scale(HS * 1.1, HS, HS * 1.25);
    p.push(...moved(h, MAG_X, 0.005, 0.02, HELD_YAW + 0.1));
    const yaw = HELD_YAW + 0.1, c = Math.cos(yaw), sn = Math.sin(yaw);
    // A point d along the wreck and s across it, from where it hit.
    const at = (d: number, s: number): [number, number] => [MAG_X + d * c - s * sn, 0.02 + d * sn + s * c];
    const lie = (ps: Part[], d: number, s: number, ry: number) => { const [x, z] = at(d, s); return moved(ps, x, 0, z, yaw + ry); };
    const [ox, oz] = at(-0.5, 0.5);
    p.push(
      stain(1.9, DUST, MAG_X, 0.006, 0.02, 11, 1.15, 0.85, 9),
      stain(0.55, OIL, ox, 0.012, oz, 12, 1.4, 0.7),
      // The doors torn off either side, the bonnet thrown ahead, a wheel rolled off.
      ...lie([bx(0.62, 0.03, 0.32, car.paint, 0, 0.02, 0), plate(0.5, 0.12, GLASS, 0.02, 0.036, 0.04, -PI / 2)], 0.1, 1.05, 0.5),
      ...lie([bx(0.58, 0.03, 0.3, darker(car.paint, 0.8), 0, 0.03, 0, 0.06, 0, 0)], -0.5, -1.1, -0.35),
      ...lie([bx(0.55, 0.04, 0.62, car.paint, 0, 0.03, 0, 0, 0, 0.12)], 1.95, 0.15, 0.4),
      ...lie(tyre(0, 0.09, 0, 0, 0), -1.9, 0.75, 0),
      ...lie([bx(1.0, 0.07, 0.07, STEEL_DARK, 0, 0.04, 0)], 1.5, -0.95, 0.7),
      // Glass fanned out from the windscreen.
      ...[[1.0, 1.1], [1.4, 0.7], [1.8, -0.5], [1.2, -1.05], [0.6, 1.25], [2.1, 0.4], [0.4, -1.3], [1.6, 1.25]].map(([d, s], k) => {
        const [x, z] = at(d, s);
        return flat(0.1 + 0.05 * hash(k, 3), 0.07, k % 3 ? GLASS_LIT : 0x6a7874, x, 0.016, z, hash(k, 4) * 3);
      }),
    );
  }
  return p;
}

// ---- The car stack ----

// One hulk of a stack: its paint, where it lies off the middle (x, z), its turn, and how it
// tilts (about x, about z), in tiles; `rest` lifts it onto the one under it.
interface StackHulk { paint: number; dx: number; dz: number; ry: number; rx?: number; rz?: number; door?: boolean }
interface StackLook { hulks: StackHulk[]; tyres: number }

const LOOKS: StackLook[] = [
  // Three, squared up by the loader, dark blue under pale grey under olive.
  { hulks: [{ paint: PAINT[5], dx: 0.08, dz: 0, ry: 0.03 }, { paint: PALE_CAR, dx: -0.14, dz: 0.08, ry: -0.08, door: true }, { paint: PAINT[2], dx: 0.12, dz: -0.06, ry: 0.11, rz: 0.03 }], tyres: 2 },
  // Two, the top one dropped askew and sliding off its end.
  { hulks: [{ paint: PAINT[3], dx: -0.2, dz: 0.02, ry: -0.05 }, { paint: PAINT[7], dx: 0.32, dz: -0.1, ry: 0.22, rz: -0.09, door: true }], tyres: 1 },
  // Three, the top one tipped hard, one end down on the one under it.
  { hulks: [{ paint: PAINT[6], dx: 0.05, dz: 0.03, ry: 0.06 }, { paint: PALE_CAR, dx: -0.05, dz: -0.05, ry: -0.12, door: true }, { paint: PAINT[8], dx: 0.15, dz: 0.08, ry: 0.18, rz: 0.12, rx: 0.06 }], tyres: 2 },
];

function stackProp(look: StackLook, open: boolean): Part[] {
  const p: Part[] = [];
  let y = 0;
  const lh = HH * HS;
  look.hulks.forEach((o, i) => {
    const h = scaled(hulk({ paint: o.paint, seed: 31 + i * 7 + look.hulks.length, door: o.door, bare: i > 0 }), HS);
    // A tilted one rides up at its high end: lift it by what the tilt raises its low edge.
    const lift = Math.abs(o.rz ?? 0) * HL * HS * 0.5 * 0.6 + Math.abs(o.rx ?? 0) * HW * HS * 0.5;
    p.push(...moved(h, o.dx, y + lift * 0.5, o.dz, o.ry, o.rx ?? 0, o.rz ?? 0));
    y += lh - 0.02;
  });
  // Timber chocks under the bottom one's corners; rust run down onto the ground; tyres
  // leaning at its foot.
  p.push(
    bx(0.14, 0.06, 0.6, WOOD_DARK, 1.0, 0.03, 0.2, 0, 0.2, 0),
    stain(0.9, RUST_DARK, 0.2, 0.006, 0.55, 21, 1.8, 0.5),
    stain(0.6, OIL, -0.7, 0.008, -0.3, 22, 1.3, 0.9),
  );
  for (let k = 0; k < look.tyres; k++) p.push(...tyre(k ? -1.15 : 1.25, 0.29, k ? 0.88 : 0.86, 0, 1.25 + k * 0.4, 0.25));
  const top = look.hulks[look.hulks.length - 1], ty = (look.hulks.length - 1) * (lh - 0.02);
  if (open) {
    // The top hulk's boot prised up on a bar, the battery and a wheel pulled out onto the
    // ground, a door ripped off and dropped.
    p.push(...moved([
      bx(0.5, 0.03, 0.9, top.paint, 0, 0, 0, 0, 0, 0),
      bx(0.04, 0.5, 0.04, STEEL, 0.2, -0.2, 0.3, 0, 0, 0.5),
    ], top.dx - HL * HS / 2 + 0.3, ty + lh + 0.15, top.dz, top.ry, 0, -0.7));
    p.push(
      plate(0.5, 0.6, INK, top.dx - HL * HS / 2 + 0.35, ty + lh + 0.012, top.dz, -PI / 2, 0, 0),
      bx(0.26, 0.18, 0.18, 0x2e3030, 0.6, 0.09, 1.2, 0, 0.4, 0),
      bx(0.06, 0.04, 0.06, 0x7a2a1c, 0.66, 0.2, 1.18),
      ...tyre(-0.3, 0.06, 1.25, 0, 0, 0),
      bx(0.62, 0.03, 0.42, top.paint, 1.6, 0.03, -0.9, 0, 0.6, 0.1),
      plate(0.4, 0.24, GLASS, 1.6, 0.05, -0.9, -PI / 2, 0.6, 0),
    );
  }
  return p;
}

// The stack's looks, as loot.ts takes a wagon's: one prop per look, the first the kind's own.
export const CARSTACK_LOOKS: ((open: boolean) => Part[])[] = LOOKS.map((l) => (open: boolean) => stackProp(l, open));
export const carStackProp = (open: boolean): Part[] => stackProp(LOOKS[0], open);
// Which look a stack at (x, y) takes: the same for every player.
export function carStackLook(x: number, y: number): number {
  return Math.floor(hash(Math.floor(x) * 977 + Math.floor(y), 41) * LOOKS.length);
}

// A tyre: at (x, y, z), lying flat (tilt 0) or stood up (tilt about PI / 2), turned ry, its
// hole dark on its open faces.
function tyre(x: number, y: number, z: number, ry: number, tilt: number, lean = 0): Part[] {
  const r = 0.28, w = 0.17;
  // Lying flat, its underside is never seen: no cap or hole there.
  const lying = tilt === 0;
  const ps: Part[] = [
    part(cyl(r, r, w, 7, lying ? 'top' : 'both'), TYRE, 0, 0, 0),
    part(new THREE.CircleGeometry(r * 0.52, 5), INK, 0, w / 2 + 0.006, 0, -PI / 2),
  ];
  if (!lying) ps.push(part(new THREE.CircleGeometry(r * 0.52, 5), INK, 0, -w / 2 - 0.006, 0, PI / 2));
  return moved(ps, x, y, z, ry, tilt, lean);
}

// ---- The yard office ----

// The HUD's 3x5 pixel letters, for the one word on the office's board (wasteland.ts keeps its
// own copy for the road boards and does not export it).
const GLYPHS: Record<string, string> = { S: '011100010001110', C: '011100100100011', R: '110101110101101', A: '010101111101101', P: '110101110100100' };
// A word in those letters on a face looking +z at z, px a pixel, centred on (cx, cy), runs of
// a row in one quad.
function signText(word: string, px: number, col: number, cx: number, cy: number, z: number): Part[] {
  const ps: Part[] = [], x0 = cx - (word.length * 4 - 1) * px / 2;
  [...word].forEach((ch, i) => {
    const g = GLYPHS[ch] ?? '';
    for (let row = 0; row < 5; row++) for (let c = 0; c < 3;) {
      if (g[row * 3 + c] !== '1') { c++; continue; }
      let e = c;
      while (e < 3 && g[row * 3 + e] === '1') e++;
      ps.push(plate((e - c) * px, px, col, x0 + (i * 4 + (c + e) / 2) * px, cy + 2.5 * px - (row + 0.5) * px, z));
      c = e;
    }
  });
  return ps;
}

// In metres at the survivors' scale (OFFICE_M tiles a metre): 3.3 by 2.35 m, the front wall
// (+z) 2.15 high and the back 2.45, the roof falling to the front; on blocks 0.2 up.
const OFFICE_M = 0.85;
const OL = 3.2, OW = 2.24, OY0 = 0.2, OYF = 2.15, OYB = 2.45;
const PAINT_TIN = 0x5c6658, PAINT_TIN_DARK = darker(PAINT_TIN, 0.74), PAINT_TIN_PALE = 0x6e7866;
const ROOF = blend(TIN, PAL.dirt, 0.35), DOOR = 0x6e4232, BOARD = 0x80725a, BOARD_PAINT = 0x8a3424;

export function yardOfficeProp(open: boolean): Part[] {
  const p: Part[] = [];
  const hx = OL / 2, hz = OW / 2;
  // The walls in one: an outline in (z, y) pushed out along x.
  const wall = slab([hz, OY0, -hz, OY0, -hz, OYB, hz, OYF], OL, PAINT_TIN);
  wall.geo.rotateY(-PI / 2);
  p.push(wall);
  const wallY = (z: number) => OYF + (OYB - OYF) * (hz - z) / OW;
  // The corrugation: ribs down the long walls and the ends, a darker band of rust and splash
  // at the foot.
  for (const s of [1, -1]) {
    const z = s * (hz + 0.012), r = s > 0 ? 0 : PI, top = s > 0 ? OYF : OYB;
    for (let x = -hx + 0.14; x < hx - 0.05; x += 0.27) p.push(plate(0.05, top - OY0 - 0.04, PAINT_TIN_DARK, x, (top + OY0) / 2, z, 0, r, 0));
    p.push(plate(OL, 0.3, RUST_DARK, 0, OY0 + 0.15, z + s * 0.002, 0, r, 0));
    p.push(plate(0.5, 0.6, s > 0 ? GRIME : PAINT_TIN_PALE, s * 0.9, 0.7, z + s * 0.003, 0, r, 0));
  }
  for (const s of [1, -1]) {
    const x = s * (hx + 0.012), r = s > 0 ? PI / 2 : -PI / 2;
    for (let z = -hz + 0.14; z < hz - 0.05; z += 0.27) {
      if (s > 0 && Math.abs(z + 0.1) < 0.55) continue;
      p.push(plate(0.05, wallY(z) - OY0 - 0.06, PAINT_TIN_DARK, x, (wallY(z) + OY0) / 2, z, 0, r, 0));
    }
    p.push(plate(OW, 0.3, RUST_DARK, x + s * 0.002, OY0 + 0.15, 0, 0, r, 0));
  }
  // The roof: one corrugated sheet falling to the front, past the walls all round, its ribs,
  // rust, a sheet of another shade patched in, a tyre left on it against the wind.
  const pitch = Math.atan2(OYB - OYF, OW), rl = OW / Math.cos(pitch) + 0.36;
  const roof = (ps: Part[]) => moved(ps, 0, (OYF + OYB) / 2 + 0.06, 0, 0, pitch, 0);
  p.push(...roof([
    bx(OL + 0.34, 0.06, rl, ROOF, 0, 0, 0),
    ...Array.from({ length: 13 }, (_, i) => flat(0.05, rl, darker(ROOF, 0.78), -hx - 0.1 + i * 0.28, 0.032, 0)),
    blot(0.42, GRIME, -0.8, 0.034, -0.3, 61),
    flat(0.8, rl, darker(ROOF, 0.84), 0.95, 0.036, 0),
    blot(0.2, GRIME_LIT, 1.0, 0.038, 0.5, 62),
    flat(OL + 0.3, 0.3, SOOT, 0, 0.035, rl / 2 - 0.2),
  ]));
  p.push(...moved(scaled(tyre(-0.4 * OFFICE_M, 0.1, 0.15 * OFFICE_M, 0.3, 0), 1 / OFFICE_M), 0, (OYF + OYB) / 2 + 0.06, 0, 0, pitch, 0));
  // The stovepipe out of the roof's back, its cap, soot down the tin.
  p.push(
    cy(0.06, 0.8, STEEL_DARK, -1.1, OYB + 0.3, -0.7, 0, 0, 0, 6, 0.06, 'none'),
    cy(0.12, 0.06, STEEL_DARK, -1.1, OYB + 0.72, -0.7, 0, 0, 0, 6),
    flat(0.3, 0.7, SOOT, -1.1, OYB + 0.06 + 0.04, -0.3),
  );
  // The door on +x: its frame, the door (searched, swung open on the dark inside), a pallet
  // for a step.
  const dz = -0.1, dw = 0.82, dh = 1.92;
  p.push(bx(0.06, dh + 0.08, dw + 0.12, PAINT_TIN_DARK, hx + 0.02, OY0 + dh / 2, dz));
  p.push(plate(dw, dh, INK, hx + 0.055, OY0 + dh / 2, dz, 0, PI / 2, 0));
  const door = [
    bx(0.04, dh - 0.02, dw - 0.02, DOOR, hx + 0.08, OY0 + dh / 2, dz),
    plate(0.4, 0.5, darker(DOOR, 0.8), hx + 0.101, OY0 + 1.4, dz, 0, PI / 2, 0),
    plate(dw - 0.04, 0.26, RUST, hx + 0.101, OY0 + 0.15, dz, 0, PI / 2, 0),
    bx(0.05, 0.04, 0.12, STEEL, hx + 0.12, OY0 + 1.0, dz + 0.28),
  ];
  p.push(...(open ? swing(door, hx + 0.06, 0, dz - dw / 2, 0, 1.9, 0) : door));
  // Searched, the dark of the inside spills out of the doorway onto the step and the ground,
  // to be seen from any side.
  if (open) p.push(stain(0.55, PAL.shadowDeep, hx + 0.45, 0.148, dz + 0.05, 63, 1.1, 0.85, 7), stain(0.5, PAL.shadow, hx + 1.0, 0.012, dz + 0.1, 64, 1, 1.1, 7));
  p.push(bx(0.8, 0.14, 1.0, WOOD, hx + 0.48, 0.07, dz), ...[-0.3, 0, 0.3].map((z) => flat(0.78, 0.04, WOOD_DARK, hx + 0.48, 0.142, dz + z)));
  // The window on the front: its frame, the glass dark and cracked, half boarded (searched,
  // the board torn off and lying under it).
  const wx = -0.55, wy = 1.35;
  p.push(
    bx(1.0, 0.7, 0.05, PAINT_TIN_DARK, wx, wy, hz + 0.02),
    plate(0.88, 0.58, GLASS, wx, wy, hz + 0.047),
    plate(0.3, 0.2, GLASS_LIT, wx + 0.2, wy + 0.12, hz + 0.05),
    bx(1.06, 0.06, 0.12, PAINT_TIN_PALE, wx, wy - 0.37, hz + 0.05),
  );
  if (!open) p.push(plate(0.5, 0.66, WOOD, wx - 0.22, wy, hz + 0.07, 0, 0, 0.08));
  else p.push(bx(0.5, 0.03, 0.66, WOOD, wx + 0.1, 0.02, hz + 0.6, 0, 0.5, 0));
  // The board under the eave on the front: weathered planks, SCRAP painted on them by hand in
  // faded red, on two brackets.
  const sx = 0.75, sy = 1.78;
  p.push(
    bx(1.5, 0.42, 0.04, BOARD, sx, sy, hz + 0.08),
    plate(1.5, 0.025, WOOD_DARK, sx, sy, hz + 0.101),
    ...signText('SCRAP', 0.075, BOARD_PAINT, sx, sy, hz + 0.102),
    bx(0.05, 0.05, 0.12, STEEL_DARK, sx - 0.6, sy, hz + 0.04), bx(0.05, 0.05, 0.12, STEEL_DARK, sx + 0.6, sy, hz + 0.04),
  );
  // Hubcaps nailed up by the door, a gas bottle, a plastic chair outside; the blocks.
  p.push(
    cy(0.15, 0.03, STEEL, 1.15, 1.1, hz + 0.03, PI / 2, 0, 0, 8, 0.15, 'top'),
    cy(0.13, 0.03, darker(PAL.steelLit, 0.9), 0.82, 0.95, hz + 0.03, PI / 2, 0, 0, 8, 0.13, 'top'),
    cy(0.15, 0.6, 0x7a3a26, hx + 0.25, 0.3, hz - 0.25, 0, 0, 0, 7, 0.15, 'top'),
    cy(0.06, 0.08, STEEL, hx + 0.25, 0.64, hz - 0.25, 0, 0, 0, 5),
    bx(0.42, 0.04, 0.42, 0x8a8470, hx + 0.6, 0.42, hz + 0.25, 0, 0.4, 0),
    bx(0.42, 0.4, 0.04, 0x8a8470, hx + 0.5, 0.62, hz + 0.08, 0, 0.4, -0.1),
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => bx(0.4, OY0, 0.22, CONC, a * (hx - 0.25), OY0 / 2, b * (hz - 0.15))),
    plate(OL, OY0, INK, 0, OY0 / 2, hz - 0.15 + 0.115),
    stain(0.6, OIL, hx + 0.7, 0.008, -0.6, 51, 1.2, 0.8),
  );
  if (open) p.push(
    // Papers blown out of the door, a drawer of the filing cabinet thrown down.
    ...[[hx + 0.9, 0.5, 0.3], [hx + 1.2, -0.4, 1.1], [hx + 0.6, 0.9, 2.0], [hx + 1.4, 0.2, 0.7]].map(([x, z, a]) => flat(0.22, 0.3, 0xb4aa86, x, 0.014, z, a)),
    bx(0.5, 0.22, 0.36, 0x6a6c60, hx + 1.0, 0.11, -0.8, 0, 0.5, 0.1),
  );
  return scaled(p, OFFICE_M);
}

// ---- The yard ----

// A box kept clear: centre (x, z in tiles), half-length along its heading and half-width.
export interface YardBox { x: number; z: number; hl: number; hw: number; yaw: number }
// The yard: its centre and size in tiles (w along its heading, d across), its heading (0 +x,
// a quarter turn towards +z as writeMatrix turns), a seed; the boxes to keep clear (the sites
// in it, and the crane's drop with craneDrop); the gate's side (0 +x, 1 +z, 2 -x, 3 -z, of
// the yard's own frame), where along that side its middle is (0 the middle) and its width.
export interface YardSpec { x: number; z: number; w: number; d: number; yaw: number; seed: number; keep?: YardBox[]; gate?: { side: number; at?: number; width?: number } }

// The ground a crane at (x, z) heading `yaw` drops its car on: keep it clear of the dressing.
export function craneDrop(x: number, z: number, yaw: number): YardBox {
  return { x: x + Math.cos(yaw) * MAG_X, z: z + Math.sin(yaw) * MAG_X, hl: 1.6, hw: 1.2, yaw: yaw + HELD_YAW };
}

const inBox = (b: YardBox, x: number, z: number, r: number) => {
  const dx = x - b.x, dz = z - b.z, c = Math.cos(b.yaw), s = Math.sin(b.yaw);
  return Math.abs(dx * c + dz * s) < b.hl + r && Math.abs(-dx * s + dz * c) < b.hw + r;
};

// The yard round the scrapyard's sites, in world coordinates on the ground ground(x, z) gives.
export function scrapYard(spec: YardSpec, ground: (x: number, z: number) => number = () => 0): Part[] {
  const { w, d, seed } = spec, hw = w / 2, hd = d / 2, c = Math.cos(spec.yaw), sn = Math.sin(spec.yaw);
  const keep = spec.keep ?? [];
  const gate = { side: spec.gate?.side ?? 0, at: spec.gate?.at ?? 0, width: spec.gate?.width ?? 2.6 };
  const wx = (lx: number, lz: number) => spec.x + lx * c - lz * sn, wz = (lx: number, lz: number) => spec.z + lx * sn + lz * c;
  const out: Part[] = [];
  let n = 0;
  const rnd = () => hash(seed, n++);
  // Puts parts built about their own origin at (lx, lz) in the yard, turned ry in it.
  const put = (ps: Part[], lx: number, lz: number, ry = 0) => out.push(...moved(ps, wx(lx, lz), ground(wx(lx, lz), wz(lx, lz)), wz(lx, lz), spec.yaw + ry));
  // The gate in yard coordinates: its middle and the way into the yard.
  const sides = [[hw, 0, -1, 0], [0, hd, 0, -1], [-hw, 0, 1, 0], [0, -hd, 0, 1]];
  const [gx0, gz0, ix, iz] = sides[gate.side & 3];
  const along = gate.side & 1 ? [1, 0] : [0, 1];
  const gx = gx0 + along[0] * gate.at, gz = gz0 + along[1] * gate.at;
  // Clear: off every kept box, out of the lane in from the gate, inside the fence.
  const clear = (lx: number, lz: number, r: number, inside = true) => {
    if (inside && (Math.abs(lx) > hw - r - 0.15 || Math.abs(lz) > hd - r - 0.15)) return false;
    const ux = lx - gx, uz = lz - gz, depth = ux * ix + uz * iz, side = Math.abs(ux * along[0] + uz * along[1]);
    if (depth > -0.8 && depth < 3.4 && side < gate.width / 2 + r + 0.2) return false;
    return !keep.some((b) => inBox(b, wx(lx, lz), wz(lx, lz), r + 0.15));
  };
  const taken: [number, number, number][] = [];
  const free = (lx: number, lz: number, r: number, inside = true) => clear(lx, lz, r, inside) && taken.every(([x, z, rr]) => Math.hypot(x - lx, z - lz) > r + rr + 0.15);
  // Tries a spot by `pick` until one is free, and takes it.
  const find = (r: number, pick: () => [number, number], inside = true): [number, number] | null => {
    for (let k = 0; k < 200; k++) {
      const [x, z] = pick();
      if (free(x, z, r, inside)) { taken.push([x, z, r]); return [x, z]; }
    }
    return null;
  };
  // Near the fence, inside it: a spot r in from a side.
  const byFence = (r: number) => (): [number, number] => {
    const sd = Math.floor(rnd() * 4), t = rnd() * 2 - 1;
    return sd === 0 ? [hw - r - 0.25, t * (hd - r)] : sd === 1 ? [t * (hw - r), hd - r - 0.25] : sd === 2 ? [-hw + r + 0.25, t * (hd - r)] : [t * (hw - r), -hd + r + 0.25];
  };
  // Outside the fence: a spot r out from a side, where a yard too full spills its scrap.
  // Never on the gate's side, where it would crowd the way in.
  const outFence = (r: number) => (): [number, number] => {
    for (;;) {
      const [x, z] = byFence(r)(), onX = Math.abs(x) > hw - r - 0.3;
      const sd = onX ? (x > 0 ? 0 : 2) : (z > 0 ? 1 : 3);
      if (sd === (gate.side & 3)) continue;
      return onX ? [x + Math.sign(x) * (2 * r + 0.55), z] : [x, z + Math.sign(z) * (2 * r + 0.55)];
    }
  };
  const anywhere = (m: number) => (): [number, number] => [(rnd() * 2 - 1) * (hw + m), (rnd() * 2 - 1) * (hd + m)];

  out.push(...yardGround(spec, ground, wx, wz, gx, gz, ix, iz, gate.width, seed));
  out.push(...fence(spec, ground, wx, wz, gate.side & 3, gate.at, gate.width, seed));

  // Heaps of loose scrap against the fence, a tyre pile, drums in twos and threes, and small
  // pieces dropped about, a few outside the fence.
  // A yard too full for them inside has them heaped against the fence outside.
  let heaps = 0, drumSets = 0;
  for (let i = 0; i < 2; i++) { const at = find(0.75, byFence(0.8)); if (at) { put(scrapHeap(seed * 7 + i), at[0], at[1], rnd() * 6.28); heaps++; } }
  for (let i = heaps; i < 2; i++) { const at = find(0.75, outFence(0.8), false); if (at) put(scrapHeap(seed * 7 + i), at[0], at[1], rnd() * 6.28); }
  { const at = find(0.75, byFence(0.7)); if (at) put(tyrePile(seed * 5), at[0], at[1], rnd() * 6.28); }
  for (let i = 0; i < 2; i++) {
    const at = find(0.55, byFence(0.5));
    if (at) { put(drums(seed * 3 + i), at[0], at[1], rnd() * 6.28); drumSets++; }
  }
  if (!drumSets) { const at = find(0.55, outFence(0.5), false); if (at) put(drums(seed * 3), at[0], at[1], rnd() * 6.28); }
  for (let i = 0; i < 7; i++) {
    const inside = i < 5, at = find(0.35, inside ? anywhere(-0.4) : anywhere(1.2), inside);
    if (at && (inside || Math.abs(at[0]) > hw + 0.4 || Math.abs(at[1]) > hd + 0.4)) put(junk(seed * 11 + i), at[0], at[1], rnd() * 6.28);
  }
  return out;
}

// The yard's ground: a sheet of triangles draped on the ground over the yard and a little past
// its fence, each a shade of trodden, oily dirt, its edge ragged where it meets the grass; oil
// stains and the ruts of the loader in from the gate over it.
function yardGround(spec: YardSpec, ground: (x: number, z: number) => number, wx: (x: number, z: number) => number, wz: (x: number, z: number) => number,
  gx: number, gz: number, ix: number, iz: number, gw: number, seed: number): Part[] {
  const hw = spec.w / 2 + 1.1, hd = spec.d / 2 + 1.1, step = 1.0, nx = Math.ceil(hw * 2 / step), nz = Math.ceil(hd * 2 / step);
  // The grid's corners, jittered so no row or column lines up.
  const P: number[][] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const jx = i > 0 && i < nx ? (hash(seed + i * 31, j) - 0.5) * step * 0.7 : 0, jz = j > 0 && j < nz ? (hash(seed + j * 17, i + 99) - 0.5) * step * 0.7 : 0;
    const lx = -hw + i * step + jx, lz = -hd + j * step + jz;
    const x = wx(lx, lz), z = wz(lx, lz);
    P.push([x, ground(x, z) + 0.015, z, lx, lz]);
  }
  const ps: Part[] = [];
  const pos = new Map<number, number[]>();
  // How far into the yard a point is (1 well in, 0 at the ragged edge).
  const inner = (lx: number, lz: number) => Math.min(hw - Math.abs(lx), hd - Math.abs(lz));
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = P[j * (nx + 1) + i], b = P[j * (nx + 1) + i + 1], cc = P[(j + 1) * (nx + 1) + i], dd = P[(j + 1) * (nx + 1) + i + 1];
    for (const [t, q] of [[0, [a, cc, b]], [1, [b, cc, dd]]] as [number, number[][]][]) {
      const mx = (q[0][3] + q[1][3] + q[2][3]) / 3, mz = (q[0][4] + q[1][4] + q[2][4]) / 3, h = hash(seed + i * 7 + t, j * 13);
      // The edge: a band 1.3 deep where triangles drop out, more of them further out.
      const inn = inner(mx, mz);
      if (inn < 1.3 * h) continue;
      const k = Math.floor(hash(seed + i * 3, j * 5 + t * 101) * 2);
      const arr = pos.get(k) ?? [];
      arr.push(...q[0].slice(0, 3), ...q[1].slice(0, 3), ...q[2].slice(0, 3));
      pos.set(k, arr);
    }
  }
  for (const [k, arr] of pos) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
    ps.push({ geo: g, color: YARD[k] });
  }
  // Scuffs over it, paler dust and darker trodden dirt; tufts of grass come in at its edge.
  for (let i = 0; i < 16; i++) {
    const lx = (hash(seed, 400 + i) - 0.5) * (spec.w + 0.6), lz = (hash(seed, 420 + i) - 0.5) * (spec.d + 0.6), x = wx(lx, lz), z = wz(lx, lz);
    ps.push(stain(0.3 + hash(seed, 440 + i) * 0.45, i % 2 ? 0x64553a : 0x4c3f26, x, ground(x, z) + 0.019, z, seed + 40 + i, 1.4, 0.7, 6));
  }
  for (let i = 0; i < 12; i++) {
    const sd = i % 4, t = hash(seed, 500 + i) * 2 - 1, o = 0.2 + hash(seed, 520 + i) * 0.7;
    const lx = sd === 0 ? hw - o : sd === 2 ? -hw + o : t * (hw - 0.5), lz = sd === 1 ? hd - o : sd === 3 ? -hd + o : t * (hd - 0.5);
    const x = wx(lx, lz), z = wz(lx, lz);
    ps.push(stain(0.22 + hash(seed, 540 + i) * 0.25, i % 3 ? PAL.ground : PAL.groundDry, x, ground(x, z) + 0.02, z, seed + 60 + i, 1.3, 0.8, 5));
  }
  // Oil stains over it.
  for (let i = 0; i < 7; i++) {
    const lx = (hash(seed, 300 + i) - 0.5) * (spec.w - 1.5), lz = (hash(seed, 320 + i) - 0.5) * (spec.d - 1.5), x = wx(lx, lz), z = wz(lx, lz);
    ps.push(stain(0.35 + hash(seed, 340 + i) * 0.5, i % 3 ? OIL : GRIME, x, ground(x, z) + 0.022, z, seed + i, 1.3, 0.8));
  }
  // The ruts in from the gate, two dark bands a loader's track apart, fading out inside.
  const ax = [-iz, ix];
  for (const s of [-0.65, 0.65]) {
    for (let k = 0; k < 4; k++) {
      const d0 = -0.6 + k * 1.2, lx = gx + ix * (d0 + 0.6) + ax[0] * s * gw / 2.6, lz = gz + iz * (d0 + 0.6) + ax[1] * s * gw / 2.6;
      const x = wx(lx, lz), z = wz(lx, lz);
      ps.push(flat(1.25, 0.22 - k * 0.03, k > 1 ? 0x4c3f26 : 0x3c3220, x, ground(x, z) + 0.025, z, -(spec.yaw + Math.atan2(iz, ix)) ));
    }
  }
  return ps;
}

// The fence round the yard: steel posts, a top rail, panels of chain link and of corrugated
// sheet in all their shades, a panel down here and there, and the gate's two leaves, one swung
// in, one hanging off its hinge.
const FH = 1.5;
function fence(spec: YardSpec, ground: (x: number, z: number) => number, wx: (x: number, z: number) => number, wz: (x: number, z: number) => number,
  gside: number, gat: number, gw: number, seed: number): Part[] {
  const hw = spec.w / 2, hd = spec.d / 2, out: Part[] = [];
  // The corners in order round the yard, and the side each run is (0 +x, 1 +z, 2 -x, 3 -z).
  const C = [[hw, -hd], [hw, hd], [-hw, hd], [-hw, -hd]];
  for (let sd = 0; sd < 4; sd++) {
    const [ax, az] = C[sd], [bx2, bz] = C[(sd + 1) % 4], len = Math.hypot(bx2 - ax, bz - az), ux = (bx2 - ax) / len, uz = (bz - az) / len;
    // Along this run, where the gate's gap is.
    const gapMid = sd === gside ? len / 2 + (sd === 0 || sd === 3 ? 1 : -1) * gat : -99;
    const g0 = gapMid - gw / 2, g1 = gapMid + gw / 2;
    // Posts every 1.5 or so, and the gate's posts.
    const np = Math.max(2, Math.round(len / 1.5)), ts: number[] = [];
    for (let i = 0; i <= np; i++) { const t = i * len / np; if (t < g0 - 0.4 || t > g1 + 0.4) ts.push(t); }
    if (gapMid > 0) ts.push(g0, g1);
    ts.sort((a, b) => a - b);
    // Outward from the yard: the normal of the run.
    const nx = uz, nz = -ux;
    const at = (t: number, up: number, o = 0): number[] => { const lx = ax + ux * t + nx * o, lz = az + uz * t + nz * o, x = wx(lx, lz), z = wz(lx, lz); return [x, ground(x, z) + up, z]; };
    const wn = [nx * Math.cos(spec.yaw) - nz * Math.sin(spec.yaw), 0, nx * Math.sin(spec.yaw) + nz * Math.cos(spec.yaw)];
    for (const t of ts) {
      const gp = gapMid > 0 && (Math.abs(t - g0) < 0.01 || Math.abs(t - g1) < 0.01);
      out.push(pipe(at(t, -0.05), at(t, FH + (gp ? 0.2 : 0.05)), gp ? 0.06 : 0.04, POST, 4));
      if (gp) out.push(cy(0.065, 0.04, POST, ...(at(t, FH + 0.22) as [number, number, number]), 0, 0, 0, 5));
    }
    // The panels between the posts.
    for (let i = 0; i + 1 < ts.length; i++) {
      const t0 = ts[i], t1 = ts[i + 1];
      if (gapMid > 0 && t0 >= g0 - 0.01 && t1 <= g1 + 0.01) continue;
      const kind = hash(seed + sd * 31, i), sh = hash(seed + sd * 17, i + 50);
      if (kind < 0.08) {
        // Down: the chain link peeled off and lying in the grass outside.
        const m = (t0 + t1) / 2;
        out.push(...chainPanel(at, t0 + 0.1, t1 - 0.1, 0.05, 0.25, wn, 0.6));
        out.push(strip(at(t0, FH), at(m, FH - 0.25), 0.04, POST, wn));
        continue;
      }
      // The top rail along every standing panel.
      out.push(strip(at(t0, FH), at(t1, FH), 0.04, POST, wn));
      if (kind < 0.62) out.push(...chainPanel(at, t0, t1, 0.08, FH - 0.04, wn, 0));
      else out.push(...sheets(at, t0, t1, wn, seed + sd * 13 + i, sh));
    }
    // The gate's leaves: one swung in about its post, one hanging off its top hinge.
    if (gapMid > 0) {
      const lw = gw / 2 - 0.05, a = 1.15;
      const leaf = (t: number, dirSign: number, open: number, sag: number) => {
        // In the run's plane, the leaf from its post towards the gap's middle; then swung in.
        const pts = (s: number, up: number): number[] => {
          const along2 = dirSign * s * Math.cos(open), inward = -s * Math.sin(open);
          return at(t + along2, up - sag * s / lw, inward);
        };
        const ps: Part[] = [
          ...[[0, 0.12, lw, 0.12], [0, FH - 0.05, lw, FH - 0.05], [lw, 0.12, lw, FH - 0.05], [0, 0.12, lw, FH - 0.05]].map(([s0, y0, s1, y1]) => strip(pts(s0, y0), pts(s1, y1), 0.05, STEEL, [wn[0], 0, wn[2]])),
        ];
        // The leaf's mesh, sparse.
        for (let k = 1; k < 5; k++) ps.push(strip(pts(lw * k / 5, 0.14), pts(lw * k / 5, FH - 0.07), 0.025, MESH, [wn[0], 0, wn[2]]));
        for (let k = 1; k < 4; k++) ps.push(strip(pts(0, 0.12 + (FH - 0.2) * k / 4), pts(lw, 0.12 + (FH - 0.2) * k / 4), 0.025, MESH, [wn[0], 0, wn[2]]));
        return ps;
      };
      out.push(...leaf(g0, 1, a, 0), ...leaf(g1, -1, 0.35, 0.35));
    }
  }
  return out;
}

// A chain-link panel from t0 to t1 along a run, y0 to y1 up (or, lying, out from the run by
// `lie`): diagonal wires both ways, as the base's fence (base.ts chainLink), sparser.
function chainPanel(at: (t: number, up: number, o?: number) => number[], t0: number, t1: number, y0: number, y1: number, wn: number[], lie: number): Part[] {
  const ps: Part[] = [], pitch = 0.55, a = 0.55, h = y1 - y0, reach = a * h;
  const pt = (t: number, y: number) => (lie ? at(t, 0.03, (y - y0) / h * lie * 1.4) : at(t, y));
  for (const sg of [1, -1]) for (let k = Math.floor((t0 - reach) / pitch) - 1; k * pitch <= t1 + reach + pitch; k++) {
    const c0 = k * pitch;
    const ya = y0 + (t0 - c0) / (sg * a), yb = y0 + (t1 - c0) / (sg * a);
    const ta = Math.max(y0, Math.min(ya, yb)), tb = Math.min(y1, Math.max(ya, yb));
    if (tb - ta < 0.05) continue;
    ps.push(strip(pt(c0 + sg * a * (ta - y0), ta), pt(c0 + sg * a * (tb - y0), tb), 0.03, MESH, lie ? [0, 1, 0] : wn));
  }
  // The bottom wire.
  if (!lie) ps.push(strip(at(t0, y0), at(t1, y0), 0.03, MESH, wn));
  return ps;
}

// Corrugated sheets nailed between two posts: two or three, each its own shade and height,
// ribbed, rusted along the foot, one a sheet of painted metal off something else.
const SHEET = [TIN, TIN_DARK, RUST, RUST_PALE, 0x5e6446, 0x5a6268, TIN_PALE, 0x6e4232];
function sheets(at: (t: number, up: number, o?: number) => number[], t0: number, t1: number, wn: number[], seed: number, sh: number): Part[] {
  const ps: Part[] = [], n = t1 - t0 > 1.2 ? 2 : 1, sw = (t1 - t0) / n;
  for (let k = 0; k < n; k++) {
    const a = t0 + k * sw, b = a + sw + (k + 1 < n ? 0.05 : 0), top = FH - 0.05 - hash(seed, k) * 0.35, lean = (hash(seed, k + 9) - 0.5) * 0.12;
    const col = SHEET[Math.floor(hash(seed, k + 20) * SHEET.length)];
    const p0 = at(a, 0.02, 0.02), p1 = at(b, 0.02, 0.02), q0 = at(a, top, 0.02 + lean), q1 = at(b, top, 0.02 + lean);
    // Both faces of the sheet, and its ribs on both.
    ps.push(quad(p0, p1, q1, q0, col), quad(p1, p0, q0, q1, darker(col, 0.88)));
    for (let r = 0.12; r < sw - 0.05; r += 0.22) {
      for (const o of [0.035, 0.005]) {
        const m0 = at(a + r, 0.04, o), m1 = at(a + r, top - 0.03, o + lean);
        ps.push(strip(m0, m1, 0.04, darker(col, 0.74), o > 0.02 ? wn : [-wn[0], 0, -wn[2]], true));
      }
    }
    // Rust at its foot, on the outside.
    ps.push(quad(at(a, 0.03, 0.04), at(b, 0.03, 0.04), at(b, 0.32, 0.04 + lean * 0.2), at(a, 0.32, 0.04 + lean * 0.2), sh < 0.5 ? RUST_DARK : RUST));
  }
  return ps;
}
// One face from four corners (wound so it faces the side its corners go round counter-
// clockwise).
function quad(a: number[], b: number[], c: number[], d: number[], col: number): Part {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...a, ...b, ...c, ...a, ...c, ...d]), 3));
  return { geo: g, color: col };
}

// A heap of loose scrap: a mound of rusted bits and dirt with pieces sticking out of it, a
// panel, pipes, a wheel, a door, an engine block, a washing machine; in tiles, about 1.9 across.
function scrapHeap(seed: number): Part[] {
  const r = (k: number) => hash(seed, k);
  const p: Part[] = [
    lump(0.9, RUST_DARK, 0, 0.05, 0, 1.0, 0.42, 0.75, r(1) * 6),
    lump(0.6, 0x5a3e26, 0.35, 0.18, 0.1, 0.9, 0.55, 0.8, r(2) * 6),
    lump(0.5, RUST, -0.4, 0.15, -0.1, 0.9, 0.5, 0.9, r(3) * 6),
    stain(1.15, RUST_DARK, 0, 0.008, 0, seed, 1, 0.8, 8),
  ];
  // Panels stuck in at angles.
  for (let k = 0; k < 3; k++) {
    const a = r(10 + k) * 6.28, c = SHEET[Math.floor(r(20 + k) * SHEET.length)];
    p.push(bx(0.7 + r(30 + k) * 0.4, 0.04, 0.5, c, Math.cos(a) * 0.35, 0.4 + r(40 + k) * 0.15, Math.sin(a) * 0.3, r(50 + k) - 0.5, -a, 0.5 + r(60 + k) * 0.5));
  }
  // Pipes and bars out of it.
  for (let k = 0; k < 3; k++) {
    const a = r(70 + k) * 6.28, l = 0.7 + r(80 + k) * 0.6;
    p.push(pipe([Math.cos(a) * 0.2, 0.3, Math.sin(a) * 0.15], [Math.cos(a) * (0.2 + l), 0.3 + l * (0.3 + r(90 + k) * 0.6), Math.sin(a) * (0.15 + l * 0.5)], 0.035, k ? STEEL : RUST_PALE, 4));
  }
  // A wheel rim on its edge, a car door, and one big piece: an engine block or a washer.
  p.push(cy(0.24, 0.12, STEEL, -0.55, 0.32, 0.45, 1.2, 0.4, 0, 8));
  p.push(part(new THREE.CircleGeometry(0.1, 6), INK, -0.55, 0.32, 0.45, 1.2 - PI / 2, 0.4, 0));
  p.push(bx(0.75, 0.42, 0.05, PAINT[Math.floor(r(5) * PAINT.length)], 0.45, 0.42, -0.35, 0.15, 0.5, -0.4));
  if (r(6) < 0.5) p.push(bx(0.5, 0.36, 0.4, 0x3e3a32, 0.15, 0.55, 0.25, 0.1, r(7), 0.2), bx(0.3, 0.12, 0.32, STEEL_DARK, 0.15, 0.78, 0.25, 0.1, r(7), 0.2));
  else p.push(bx(0.46, 0.5, 0.46, 0x8c8670, 0.1, 0.55, 0.2, 0.3, r(7), 0.25), cy(0.14, 0.02, INK, 0.1, 0.55, 0.43, PI / 2 - 0.3, r(7), 0, 7, 0.14, 'top'));
  return p;
}

// Tyres, a few stacked and the rest thrown down round them, one stood on its tread.
function tyrePile(seed: number): Part[] {
  const p: Part[] = [], r = (k: number) => hash(seed, k), h = 0.17, n = 2 + Math.floor(r(1) * 3);
  for (let i = 0; i < n; i++) p.push(...tyre((r(10 + i) - 0.5) * 0.06, h / 2 + i * h, (r(20 + i) - 0.5) * 0.06, r(30 + i), 0));
  const loose = 3 + Math.floor(r(2) * 3);
  for (let i = 0; i < loose; i++) {
    const a = i / loose * 6.28 + r(40 + i), d = 0.52 + r(50 + i) * 0.25;
    if (i === 0) p.push(...tyre(Math.cos(a) * 0.6, 0.28, Math.sin(a) * 0.6, -a, PI / 2, 0.15));
    else p.push(...tyre(Math.cos(a) * d, 0.09 + (i % 3 === 1 ? 0.12 : 0), Math.sin(a) * d, r(60 + i), i % 3 === 1 ? 0.35 : 0));
  }
  return p;
}

// Oil drums, two or three: rusted, dented, one fallen on its side with a dark pool from its
// bung.
const DRUM = [0x46505a, 0x6e4232, 0x5e6446, 0x2e2c26, 0x7a5e34];
function drum(c: number, fallen = false): Part[] {
  const r = 0.24, h = 0.74;
  return [
    cy(r, h, c, 0, h / 2, 0, 0, 0, 0, 7, r, fallen ? 'both' : 'top'),
    cy(r + 0.012, 0.035, darker(c, 0.72), 0, h * 0.5, 0, 0, 0, 0, 7, r + 0.012, 'none'),
    flat(0.26, 0.2, RUST, 0.02, h + 0.004, 0.03, 0.6),
    flat(0.06, 0.06, INK, 0.12, h + 0.006, -0.06),
  ];
}
function drums(seed: number): Part[] {
  const r = (k: number) => hash(seed, k), p: Part[] = [];
  const n = 2 + (r(1) < 0.5 ? 1 : 0);
  for (let i = 0; i < n; i++) {
    const c = DRUM[Math.floor(r(10 + i) * DRUM.length)];
    if (i === n - 1 && r(2) < 0.7) {
      p.push(...moved(drum(c, true), 0.6, 0.24, 0.2, r(3) * 6.28, 0, PI / 2));
      p.push(stain(0.45, OIL, 0.85, 0.01, 0.55, seed, 1.4, 0.9));
    } else p.push(...moved(drum(c), (i - 0.5) * 0.52, 0, (r(20 + i) - 0.5) * 0.15, r(30 + i) * 6.28));
  }
  return p;
}

// Small pieces dropped about: a bent bumper, a wheel rim, a radiator, a car seat, a sheet of
// tin, a hubcap, a length of pipe, a battery.
function junk(seed: number): Part[] {
  const r = (k: number) => hash(seed, k), k = Math.floor(r(1) * 8);
  switch (k) {
    case 0: return [bx(1.1, 0.1, 0.1, STEEL_DARK, 0, 0.05, 0, 0, 0, 0), bx(0.4, 0.1, 0.1, STEEL_DARK, 0.65, 0.05, 0.12, 0, -0.5, 0)];
    case 1: return [cy(0.22, 0.12, STEEL, 0, 0.06, 0, 0, 0, 0, 8, 0.22, 'top'), cy(0.08, 0.02, INK, 0, 0.125, 0, 0, 0, 0, 6, 0.08, 'top')];
    case 2: return [bx(0.55, 0.04, 0.42, 0x4a4438, 0, 0.02, 0), flat(0.5, 0.36, darker(0x4a4438, 0.8), 0, 0.042, 0)];
    case 3: return [bx(0.4, 0.14, 0.4, 0x3a3428, 0, 0.07, 0), bx(0.4, 0.38, 0.12, 0x3a3428, -0.16, 0.25, 0, 0, 0, 0.5)];
    case 4: return [bx(0.8, 0.02, 0.5, SHEET[Math.floor(r(2) * SHEET.length)], 0, 0.01, 0, 0, 0, 0.04)];
    case 5: return [cy(0.12, 0.02, darker(PAL.steelLit, 0.9), 0, 0.01, 0, 0, 0, 0, 7, 0.12, 'top')];
    case 6: return [pipe([-0.5, 0.04, 0], [0.5, 0.04, 0.05], 0.04, RUST, 5)];
    default: return [bx(0.24, 0.18, 0.16, 0x2e3030, 0, 0.09, 0), bx(0.05, 0.04, 0.05, 0x7a2a1c, 0.07, 0.2, 0.04)];
  }
}

// The scrapyard's site (kind 43), its prop: the yard as internal/game/bigsites.go lays it, 13
// along its yaw and 11 across, its gate on +x, built about its middle with the plan's parts kept
// clear (the crane at -4, -3 and the ground its hulk drops on, the office at 4, -3, a car stack
// a quarter turned at each of -5, -2, 1 and 4 along y = 3). The yard is never searched.
export const YARD_W = 13, YARD_D = 11;
const YARD_KEEP: YardBox[] = [
  { x: -4, z: -3, hl: 1.2, hw: 1.2, yaw: 0 }, craneDrop(-4, -3, 0), { x: 4, z: -3, hl: 1.4, hw: 1.0, yaw: 0 },
  ...[-5, -2, 1, 4].map((x): YardBox => ({ x, z: 3, hl: 1.6, hw: 0.9, yaw: PI / 2 })),
];
export function scrapyardProp(_open: boolean): Part[] {
  return scrapYard({ x: 0, z: 0, w: YARD_W, d: YARD_D, yaw: 0, seed: 5, keep: YARD_KEEP, gate: { side: 0, at: 0, width: 3 } });
}
