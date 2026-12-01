import * as THREE from 'three/webgpu';
import { blend, darker, lighter, mute, PAL } from './palette';
import { box, cone, cyl, dodeca, part, torus, type Part } from './util';

// ---- The farmstead ----
//
// The map's one gentle place: a farm out in open country that nobody burnt, only left. The
// sun has had it since: the barn's red gone to a dusty oxide, its boards silver where the paint
// has flaked, the roof's tin rusted through and part of it fallen in; the silo still standing,
// banded and streaked with rust, its grain run out of a split seam; the tractor sunk where it
// stopped, a tyre down and grass through it. Round them the yard's things, as they were left
// (the dressing below, laid by Wasteland.farmSite): bales, a cart, a well, a pump and trough,
// a coop, an empty kennel with its chain, a paddock with its rails down, churns, a woodpile
// with the axe still in the block, beehives under the orchard's last trees.
//
// The three sites are props (open: boolean) => Part[] registered in loot.ts's PROPS under
// their kind, the way the windmill and the APC are, each held to the solid footprint the host
// gives it (half length x half width in tiles, as wreck.go wreckHalf; default):
//   31 SiteBarn     lootable, a quick search   2.2 x 1.5
//   32 SiteSilo     scenery                    round, radius 0.8
//   33 SiteTractor  scenery                    0.85 x 0.5
// They are built in metres and drawn at FARM_SCALE units a metre (loot.ts's VEH: the wrecks'
// two thirds of true size against a survivor), so the barn is 8 by 5.5 m, its ridge 3.25 tiles
// up, under the windmill's 5.6-tile tower; the silo's dome tops out at 5.6 tiles. They face +x
// (the barn's doors, the tractor's nose) and stand on y = 0.

// Units a metre the three sites are built at: loot.ts's VEH.
export const FARM_SCALE = 0.55;
// The footprints in tiles (the sim's; the models keep inside them).
export const BARN_HALF: [number, number] = [2.2, 1.5];
export const SILO_R = 0.8;
export const TRACTOR_HALF: [number, number] = [0.85, 0.5];

const PI = Math.PI;

function hash(i: number, s: number): number {
  let h = Math.imul(i * 374761393 + s * 668265263, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---- Colours ----

// The barn's paint: an oxide red bleached by years of sun to a dusty brick, paler boards where
// it has chalked, and the silver-grey of bare boards where it is gone.
const OXIDE = 0x7a4433, OXIDE_PALE = 0x8c5a44, OXIDE_DARK = 0x5c3326, BAREWOOD = 0x7f7562, GAP = 0x24190f;
// The trim, once white: bone gone grey.
const TRIM = 0xa39a80, TRIM_DARK = 0x857d68;
// Corrugated tin, dull, and its rust.
const TIN = 0x625c4e, TIN_DARK = 0x4e493e, TIN_PALE = 0x74705e, RUST = PAL.rust, RUST_DARK = 0x5a3220, RUST_PALE = 0x8a5a34;
const TIMBER = 0x5e5140, TIMBER_DARK = 0x433a2c, WOOD = 0x6e604a, WOOD_DARK = 0x4e4232, SILVER = 0x857b68, SILVER_DARK = 0x635a4a;
const STRAW = 0x8c7c4e, STRAW_DARK = 0x5e5232, STRAW_PALE = 0x9c8c5c, GRAIN = 0xa08c58, GRAIN_DARK = 0x7a6a40;
const INK = PAL.inkWarm, IRON = PAL.steelDark, STONE = PAL.stone, STONE_DARK = PAL.stoneDark;
const WEED = 0x5b6236, WEED_DRY = 0x7a7040, GALV = 0x80827a;

// ---- Building blocks ----

const bx = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => part(box(w, h, d), c, x, y, z, rx, ry, rz);
const cy = (r: number, h: number, c: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, seg = 8, r2 = r) => part(cyl(r, r2, h, seg), c, x, y, z, rx, ry, rz);
const lump = (r: number, c: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0) => part(dodeca(r), c, x, y, z, 0, ry, 0, sx, sy, sz);

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
// A square bar from a to b, t thick (t2 across).
function rod(a: number[], b: number[], t: number, c: number, t2 = t): Part {
  const pa = V(a[0], a[1], a[2]), d = V(b[0], b[1], b[2]).sub(pa), len = d.length();
  const g = box(len, t, t2);
  g.applyMatrix4(new THREE.Matrix4().compose(pa.addScaledVector(d, 0.5), new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), d.normalize()), V(1, 1, 1)));
  return { geo: g, color: c };
}
// A round rod from a to b, for posts, pipes, handles and limbs.
function pipe(a: number[], b: number[], r: number, c: number, seg = 5, r2 = r): Part {
  const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.CylinderGeometry(r2, r, d.length(), seg, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return { geo: g, color: c };
}
// A side-on outline, (x, y) pairs, pushed out d along z about the middle.
function slab(pts: number[], d: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) s.lineTo(pts[i], pts[i + 1]);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 1 });
  g.deleteAttribute('uv');
  g.translate(0, 0, -d / 2);
  return g;
}
// A flat face w by h standing up, facing +z turned by ry (PI / 2 faces +x): boards, gaps and
// stains laid on a wall, two triangles each.
function face(w: number, h: number, c: number, x: number, y: number, z: number, ry = 0): Part {
  return part(new THREE.PlaneGeometry(w, h), c, x, y, z, 0, ry, 0);
}
// A flat patch lying on the ground, seg triangles.
function spot(r: number, c: number, x: number, y: number, z: number, sx = 1, sz = 1, seg = 7, ry = 0): Part {
  const g = new THREE.CircleGeometry(r, seg);
  g.rotateX(-PI / 2);
  return part(g, c, x, y, z, 0, ry, 0, sx, 1, sz);
}
// A tuft of grass, three blades leaning out: weeds at a wall's foot, through a wheel.
function tuft(x: number, z: number, h: number, c: number, seed: number, y = 0): Part[] {
  const ps: Part[] = [];
  for (let i = 0; i < 3; i++) {
    const a = seed * 1.7 + i * 2.1, lean = 0.25 + hash(seed, i) * 0.3;
    ps.push(part(cone(0.06, h * (0.7 + hash(seed, i + 5) * 0.5), 3), i === 1 ? WEED_DRY : c, x + Math.cos(a) * 0.05, y + h * 0.4, z + Math.sin(a) * 0.05, Math.sin(a) * lean, 0, -Math.cos(a) * lean));
  }
  return ps;
}
// Parts built round their own origin, moved as one.
function moved(ps: Part[], x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): Part[] {
  const m = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1));
  for (const p of ps) p.geo.applyMatrix4(m);
  return ps;
}

// ---- 31: the barn ----
//
// A timber barn under a gambrel roof, doors in its front gable (+x), a lean-to off its back.
// The walls are boards of faded oxide red with gaps, chalked pale in places and bare silver in
// others, on a fieldstone plinth, pale trim at the corners and round the doors. The roof is
// rusted corrugated tin, and on the side the camera sees at yaw 0 (+z) part of it has fallen
// in: the rafters stand over the hole and the loft's hay shows under them, sheets of tin lying
// in it. A hay hoist's beam juts from the gable's peak with its block and rope, a loft door
// hangs from one hinge under it, and a rooster weathervane stands on the ridge.
// Shut, the doors are barred; searched, one stands swung wide, the bar thrown down and hay,
// sacks and tools dragged out across the ground.

// Its plan in metres: the barn from L0 to L1 along x, W either side; the lean-to behind it to
// -HL. The footprint is 4.0 by 2.73 m half (2.2 by 1.5 tiles at FARM_SCALE).
const L0 = -2.45, L1 = 3.95, W = 2.68, HL = 3.98;
// The gambrel: walls to the eave, the steep lower pitch to the knee, the shallow upper to the ridge.
const EAVE = 3.4, KZ = 1.72, KY = 5.0, RIDGE = 5.9;
// The doorway in the front gable: half its width, its height.
const DW = 1.5, DH = 3.0;
// The roof's height over z, under the tin.
function roofY(z: number): number {
  const a = Math.abs(z);
  return a >= W ? EAVE : a >= KZ ? EAVE + (KY - EAVE) * (W - a) / (W - KZ) : KY + (RIDGE - KY) * (KZ - a) / KZ;
}
const GABLE = [-W, 0, W, 0, W, EAVE, KZ, KY, 0, RIDGE, -KZ, KY, -W, EAVE];
// A gable's outline (z, y) as a wall t thick at x.
function gable(pts: number[], t: number, c: number, x: number): Part {
  const g = slab(pts, t);
  g.rotateY(PI / 2);
  return part(g, c, x, 0, 0);
}

// The roof's slopes, side s (+1 the +z side), lower (0) or upper (1): from where to where, in
// (z, y) at its underside.
function slopeEnds(s: number, upper: number): [number, number, number, number] {
  return upper ? [s * KZ, KY, 0, RIDGE] : [s * (W + 0.32), EAVE - 0.22, s * KZ, KY];
}
// A piece of a slope, xa to xb along the barn and t0 to t1 of the way up it, `out` proud of the
// tin and `th` thick: the tin itself, its rust and seams.
function slope(s: number, upper: number, xa: number, xb: number, t0: number, t1: number, c: number, out = 0, th = 0.09): Part {
  const [z0, y0, z1, y1] = slopeEnds(s, upper), dz = z1 - z0, dy = y1 - y0, len = Math.hypot(dz, dy);
  // Outward from the roof: up and away from the ridge.
  const nz = s * Math.abs(dy) / len, ny = Math.abs(dz) / len, tm = (t0 + t1) / 2;
  return part(box(xb - xa, th, len * (t1 - t0)), c, (xa + xb) / 2, y0 + dy * tm + ny * (out + 0.05), z0 + dz * tm + nz * (out + 0.05), -Math.atan2(dy, dz), 0, 0);
}
// A flat face on the tin's top, facing out, two triangles: rust, ribs, a sheet of another shade.
function onSlope(s: number, upper: number, xa: number, xb: number, t0: number, t1: number, c: number, lift = 0.004): Part {
  const [z0, y0, z1, y1] = slopeEnds(s, upper), dz = z1 - z0, dy = y1 - y0, len = Math.hypot(dz, dy);
  const nz = s * Math.abs(dy) / len, ny = Math.abs(dz) / len, tm = (t0 + t1) / 2, out = 0.095 + lift;
  const g = new THREE.PlaneGeometry(xb - xa, len * (t1 - t0));
  g.rotateX(s > 0 ? PI / 2 : -PI / 2);
  return part(g, c, (xa + xb) / 2, y0 + dy * tm + ny * out, z0 + dz * tm + nz * out, -Math.atan2(dy, dz), 0, 0);
}

function barnBody(open: boolean): Part[] {
  const p: Part[] = [];
  const xm = (L0 + L1) / 2, len = L1 - L0;
  // The fieldstone plinth, and the floor inside.
  p.push(bx(len + 0.14, 0.34, 2 * W + 0.14, STONE_DARK, xm, 0.17, 0));
  for (let i = 0; i < 9; i++) {
    const s = i % 2 ? 1 : -1, x = L0 + 0.4 + hash(i, 1) * (len - 0.8);
    p.push(bx(0.34 + hash(i, 2) * 0.2, 0.14, 0.04, i % 3 ? STONE : 0x5c5848, x, 0.12 + hash(i, 3) * 0.1, s * (W + 0.08)));
  }
  // The long walls and the back gable; the front gable round its doorway.
  for (const s of [1, -1]) p.push(bx(len, EAVE - 0.3, 0.12, OXIDE, xm, 0.3 + (EAVE - 0.3) / 2, s * (W - 0.06)));
  p.push(gable(GABLE, 0.12, OXIDE, L0 + 0.06));
  p.push(gable([-W, DH, W, DH, W, EAVE, KZ, KY, 0, RIDGE, -KZ, KY, -W, EAVE], 0.12, OXIDE, L1 - 0.06));
  for (const s of [1, -1]) p.push(bx(0.12, DH - 0.3, W - DW, OXIDE, L1 - 0.06, 0.3 + (DH - 0.3) / 2, s * (DW + (W - DW) / 2)));

  // The boards: dark gaps between them, some chalked pale, some bare to the grey wood, some
  // gone altogether to the dark inside. Long walls first.
  let n = 0;
  for (const s of [1, -1]) {
    const ry = s > 0 ? 0 : PI, zf = s * (W + 0.004);
    for (let x = L0 + 0.28; x < L1 - 0.1; x += 0.5, n++) {
      const top = EAVE - 0.05, lo = 0.34 + (hash(n, 4) < 0.3 ? hash(n, 5) * 1.2 : 0);
      p.push(face(0.08, top - lo, GAP, x, (top + lo) / 2, zf, ry));
      const h = hash(n, 6);
      if (h < 0.22) { const bh = 1 + hash(n, 7) * 1.9; p.push(face(0.42, bh, OXIDE_PALE, x + 0.25, EAVE - 0.05 - bh / 2, zf - s * 0.001, ry)); }
      else if (h < 0.34) { const bh = 0.6 + hash(n, 7) * 1.6; p.push(face(0.42, bh, BAREWOOD, x + 0.25, 0.34 + bh / 2 + hash(n, 8) * 0.8, zf - s * 0.001, ry)); }
      else if (h < 0.42) { const bh = 0.35 + hash(n, 7) * 0.7; p.push(face(0.36, bh, GAP, x + 0.25, 0.34 + bh / 2, zf + s * 0.002, ry)); }
    }
    // Two small windows, their glass gone, in pale frames; dark streaks down from the eave.
    for (const wx of [L0 + 1.4, L1 - 1.6]) {
      p.push(face(0.86, 0.86, TRIM_DARK, wx, 2.2, zf + s * 0.004, ry), face(0.64, 0.64, GAP, wx, 2.2, zf + s * 0.008, ry));
      p.push(bx(0.9, 0.06, 0.1, TRIM, wx, 1.75, s * (W + 0.04)));
    }
    for (let k = 0; k < 4; k++) p.push(face(0.14, 0.7 + hash(k + s * 9, 9) * 0.9, OXIDE_DARK, L0 + 0.8 + hash(k + s * 9, 10) * (len - 1.6), EAVE - 0.45 - hash(k + s * 9, 11) * 0.3, zf + s * 0.003, ry));
  }
  // The gables' boards, under the roof line, and none across the doorway.
  for (const [gx, ry] of [[L1 + 0.004, PI / 2], [L0 - 0.004, -PI / 2]]) {
    for (let z = -W + 0.28; z < W - 0.1; z += 0.5, n++) {
      const top = roofY(z) - 0.08, lo = gx > 0 && Math.abs(z) < DW + 0.1 ? DH + 0.05 : 0.34;
      if (top > lo + 0.1) p.push(face(0.08, top - lo, GAP, gx, (top + lo) / 2, z, ry));
      if (hash(n, 6) < 0.25 && gx > 0) { const zz = z + 0.25, t2 = roofY(zz) - 0.1, b2 = Math.abs(zz) < DW + 0.2 ? DH + 0.05 : 0.34 + hash(n, 7) * 1.2; if (t2 > b2 + 0.3) p.push(face(0.42, t2 - b2, hash(n, 8) < 0.5 ? OXIDE_PALE : BAREWOOD, gx + 0.001 * Math.sign(gx), (t2 + b2) / 2, zz, ry)); }
    }
  }
  // Pale corner boards, and the trim round the doorway.
  for (const [x, z] of [[L1, W], [L1, -W], [L0, W], [L0, -W]]) p.push(bx(0.16, EAVE - 0.34, 0.16, TRIM, x - Math.sign(x) * 0.02, 0.34 + (EAVE - 0.34) / 2, z - Math.sign(z) * 0.02));
  p.push(bx(0.14, 0.18, 2 * DW + 0.36, TRIM, L1 + 0.04, DH + 0.06, 0));
  for (const s of [1, -1]) p.push(bx(0.14, DH - 0.3, 0.16, TRIM, L1 + 0.04, 0.3 + (DH - 0.3) / 2, s * (DW + 0.1)));

  // Inside, seen through the doorway: the dark, a beaten floor, a bale or two near the door.
  p.push(face(2 * DW, DH, INK, L1 - 1.4, DH / 2, 0, PI / 2));
  p.push(bx(1.4, 0.02, 2 * DW, PAL.dirtDark, L1 - 0.7, 0.35, 0));
  p.push(bx(0.5, 0.42, 0.9, STRAW_DARK, L1 - 0.9, 0.56, -0.8, 0, 0.2, 0));

  // The loft: its floor over the whole barn, hay heaped on it, what fell in lying on the hay.
  p.push(bx(len - 0.28, 0.1, 2 * W - 0.26, WOOD_DARK, xm, DH + 0.05, 0));
  p.push(lump(0.9, STRAW, 0.6, DH + 0.3, -0.3, 1.6, 0.42, 1.3, 0.3), lump(0.7, STRAW_DARK, 1.7, DH + 0.25, 0.8, 1.2, 0.4, 1.1, 1.1),
    lump(0.6, STRAW_PALE, -0.2, DH + 0.2, 1.0, 1.2, 0.35, 1.0, 0.7));
  p.push(bx(1.1, 0.04, 0.75, TIN_DARK, 0.9, DH + 0.5, 1.2, 0.35, 0.5, 0.15), bx(0.9, 0.04, 0.7, RUST, 0.2, DH + 0.38, 0.5, -0.2, -0.3, 0.25));
  p.push(rod([1.2, DH + 0.4, 0.2], [0.1, DH + 0.9, 1.6], 0.12, TIMBER_DARK));

  // The roof: tin on both sides of the gambrel, a ridge cap, the rust; on the +z side a hole
  // where it fell in, its edges ragged, the rafters standing over it.
  const XA = L0 - 0.16, XB = L1 + 0.22;
  for (const s of [1, -1]) for (const u of [0, 1]) {
    if (s > 0 && u === 1) {
      p.push(slope(s, u, XA, -0.3, 0, 1, TIN), slope(s, u, 2.1, XB, 0, 1, TIN));
      p.push(slope(s, u, -0.3, 0.35, 0, 0.4, TIN), slope(s, u, 1.5, 2.1, 0.55, 1, TIN), slope(s, u, 1.2, 1.5, 0.8, 1, TIN_DARK));
    } else if (s > 0) {
      p.push(slope(s, u, XA, 0.6, 0, 1, TIN), slope(s, u, 1.6, XB, 0, 1, TIN), slope(s, u, 0.6, 1.6, 0, 0.45, TIN));
    } else p.push(slope(s, u, XA, XB, 0, 1, u ? TIN : TIN_DARK));
  }
  // Seams down the tin, the rust in patches and runs.
  for (const s of [1, -1]) for (const u of [0, 1]) for (let x = XA + 0.7; x < XB - 0.3; x += 1.05) {
    if (s > 0 && x > -0.4 && x < 2.2) continue;
    p.push(onSlope(s, u, x, x + 0.06, 0, 1, TIN_DARK, 0.006));
  }
  // Ribs between the seams, fainter.
  for (const s of [1, -1]) for (const u of [0, 1]) for (let x = XA + 0.42; x < XB - 0.2; x += 1.05) {
    if (s > 0 && x > -0.4 && x < 2.2) continue;
    p.push(onSlope(s, u, x, x + 0.05, 0.03, 0.97, darker(TIN, 0.88), 0.005));
  }
  // Sheets put back in another shade, rust in patches, darker runs down from the nails.
  const RR = blend(RUST, TIN, 0.4), RR_DARK = blend(RUST_DARK, TIN_DARK, 0.3), RR_PALE = blend(RUST_PALE, TIN_PALE, 0.5);
  const rust: [number, number, number, number, number, number, number][] = [
    [1, 0, L0 - 0.1, L0 + 0.95, 0, 1, TIN_PALE], [-1, 1, 2.0, 3.05, 0, 1, TIN_PALE], [1, 1, 3.05, XB, 0, 1, TIN_DARK],
    [1, 0, L0 + 0.3, L0 + 1.4, 0, 0.55, RR], [1, 0, L0 + 0.5, L0 + 1.1, 0.55, 0.8, RR_DARK], [1, 0, 2.3, 3.4, 0.0, 0.7, RR], [1, 0, 2.6, 3.1, 0.7, 0.95, RR_PALE],
    [1, 1, L0 + 0.5, L0 + 1.6, 0.25, 0.85, RR], [1, 1, -1.1, -0.5, 0.0, 0.45, RR_DARK], [1, 1, 2.6, 3.6, 0.35, 0.75, RR_PALE],
    [1, 0, -0.3, 0.55, 0.15, 0.9, RR_PALE], [1, 0, 3.4, XB, 0.0, 0.4, RR_DARK],
    [-1, 1, -1.2, 0.4, 0.1, 0.7, RR], [-1, 0, -1.6, -0.3, 0.2, 0.95, RR_DARK], [-1, 0, 1.0, 2.4, 0.0, 0.6, RR],
    [1, 1, 2.1, 2.5, 0, 1, RR_DARK], [1, 0, 1.6, 2.2, 0.0, 0.85, RR_DARK],
  ];
  rust.forEach(([s, u, xa, xb, t0, t1, c], i) => p.push(onSlope(s, u, xa, xb, t0, t1, c, 0.008 + (i % 3) * 0.003)));
  for (let k = 0; k < 10; k++) {
    const s = k % 3 ? 1 : -1, x = XA + 0.3 + hash(k, 90) * (XB - XA - 0.6);
    if (s > 0 && x > -0.5 && x < 2.3) continue;
    p.push(onSlope(s, 0, x, x + 0.09, 0, 0.3 + hash(k, 91) * 0.5, RUST_DARK, 0.016));
  }
  // The ridge cap, broken over the hole, and the knee's flashing.
  p.push(bx(-0.3 - XA, 0.12, 0.3, TIN_DARK, (XA - 0.3) / 2, RIDGE + 0.1, 0), bx(XB - 2.1, 0.12, 0.3, TIN_DARK, (XB + 2.1) / 2, RIDGE + 0.1, 0));
  // The rafters over the hole, one broken and hanging into the loft, a purlin at the knee.
  for (const x of [-0.05, 0.55, 1.15, 1.75]) {
    p.push(rod([x, EAVE - 0.05, W - 0.05], [x, KY - 0.08, KZ], 0.12, TIMBER, 0.1));
    if (x === 1.15) p.push(rod([x, KY - 0.08, KZ], [x + 0.2, DH + 0.35, 0.35], 0.12, TIMBER_DARK, 0.1), rod([x, RIDGE - 0.08, 0], [x, RIDGE - 0.4, 0.5], 0.12, TIMBER, 0.1));
    else p.push(rod([x, KY - 0.08, KZ], [x, RIDGE - 0.08, 0], 0.12, TIMBER, 0.1));
  }
  p.push(rod([-0.4, KY - 0.1, KZ - 0.05], [2.2, KY - 0.1, KZ - 0.05], 0.12, TIMBER_DARK), rod([-0.4, RIDGE - 0.1, 0], [2.2, RIDGE - 0.1, 0], 0.14, TIMBER_DARK));
  // A sheet of the tin still hanging over the hole's lower edge by a nail.
  p.push(bx(0.85, 0.04, 1.1, TIN_DARK, 1.15, 4.05, 1.6, -0.25, 0.08, 0.35));

  // The gable's top: the loft door hanging from one hinge, the hay hoist's beam out over the
  // doors, its block and rope, a weathervane on the ridge.
  p.push(face(1.2, 1.15, GAP, L1 + 0.006, DH + 1.1, 0, PI / 2), bx(0.12, 0.1, 1.44, TRIM, L1 + 0.04, DH + 0.5, 0), bx(0.12, 0.1, 1.44, TRIM, L1 + 0.04, DH + 1.7, 0));
  p.push(...moved([bx(0.08, 1.12, 0.58, OXIDE_PALE, 0, -0.56, -0.29), bx(0.1, 0.06, 0.6, TRIM_DARK, 0.01, -0.2, -0.29), bx(0.1, 0.06, 0.6, TRIM_DARK, 0.01, -0.9, -0.29)], L1 + 0.12, DH + 1.67, 0.6, -0.5, 0.18, 0));
  p.push(bx(1.5, 0.2, 0.22, TIMBER_DARK, L1 + 0.35, RIDGE - 0.32, 0), bx(0.18, 0.3, 0.2, TIMBER, L1 + 1.0, RIDGE - 0.12, 0, 0, 0, 0.5));
  p.push(cy(0.11, 0.1, IRON, L1 + 0.92, RIDGE - 0.55, 0, PI / 2, 0, 0, 6), rod([L1 + 0.92, RIDGE - 0.62, 0], [L1 + 0.9, DH + 0.85, 0.05], 0.05, STRAW_DARK));
  p.push(bx(0.06, 0.18, 0.06, IRON, L1 + 0.9, DH + 0.75, 0.05));
  const vx = 2.7;
  p.push(rod([vx, RIDGE + 0.1, 0], [vx, RIDGE + 1.25, 0], 0.05, IRON), rod([vx - 0.3, RIDGE + 0.75, 0], [vx + 0.3, RIDGE + 0.75, 0], 0.035, IRON), rod([vx, RIDGE + 0.75, -0.3], [vx, RIDGE + 0.75, 0.3], 0.035, IRON));
  p.push(rod([vx - 0.4, RIDGE + 1.05, 0.08], [vx + 0.45, RIDGE + 1.05, -0.08], 0.05, IRON), bx(0.04, 0.2, 0.18, IRON, vx - 0.38, RIDGE + 1.05, 0.08, 0, -0.18, 0));
  // The cockerel on it: tail up, head forward, cut from sheet iron.
  p.push(part(slab([-0.28, 0, 0.2, 0, 0.24, 0.12, 0.3, 0.3, 0.2, 0.4, 0.16, 0.24, 0.02, 0.2, -0.18, 0.44, -0.3, 0.38, -0.24, 0.12], 0.04), RUST_DARK, vx, RIDGE + 1.27, 0, 0, -0.18, 0));

  // The lean-to off the back gable: posts, a shed roof of rusted tin with a sheet gone, a
  // bench and a drum under it, a scythe hung on the gable.
  for (const z of [-2.15, 0, 2.15]) p.push(bx(0.16, 2.5, 0.16, TIMBER, -HL + 0.14, 1.25, z, 0, 0, z === 0 ? 0.04 : 0));
  p.push(bx(0.14, 0.16, 4.5, TIMBER_DARK, -HL + 0.14, 2.42, 0));
  const lr = (z0: number, z1: number, c: number, out = 0) => {
    const g = box(HL - 2.45 + 0.1, 0.07, z1 - z0);
    g.rotateZ(Math.atan2(3.15 - 2.35, HL - 2.45));
    return part(g, c, -(HL + 2.45) / 2 + 0.05, (3.15 + 2.35) / 2 + 0.06 + out, (z0 + z1) / 2);
  };
  p.push(lr(-2.4, 0.35, TIN), lr(0.95, 2.4, TIN_PALE), lr(0.35, 0.95, RUST_DARK, -0.22));
  p.push(bx(1.0, 0.08, 0.55, WOOD, -3.15, 0.85, -1.5), bx(0.08, 0.8, 0.08, WOOD_DARK, -3.55, 0.42, -1.3), bx(0.08, 0.8, 0.08, WOOD_DARK, -2.75, 0.42, -1.7));
  p.push(cy(0.3, 0.86, RUST, -3.3, 0.43, 0.9, 0, 0, 0, 8), part(torus(0.24, 0.05, 3, 8), STRAW_DARK, -3.0, 0.08, -0.3, PI / 2, 0, 0));
  p.push(rod([L0 - 0.1, 2.6, 0.6], [L0 - 0.1, 1.0, 1.0], 0.05, WOOD), part(slab([0, 0, 0.7, 0.18, 0.75, 0.24, 0.06, 0.08], 0.02), IRON, L0 - 0.12, 2.55, 0.6, 0, PI / 2, 0));

  // Weeds along the foot of the walls.
  let t = 0;
  for (const [x, z] of [[L0 + 0.5, W + 0.12], [L0 + 2.4, W + 0.1], [0.9, W + 0.14], [2.9, W + 0.1], [L1 + 0.12, 2.3], [L1 + 0.1, -2.2], [L0 + 1.1, -W - 0.12], [1.8, -W - 0.1], [-HL + 0.2, -1.2], [-HL + 0.3, 1.5]]) p.push(...tuft(x, z, 0.45 + hash(t, 3) * 0.3, WEED, t++));

  // The doors, and what came out of them.
  p.push(...doors(open));
  return p;
}

// One leaf of the big doors, its hinge at the origin, reaching `s` along z: boards in red, a
// pale frame and the pale X across it, iron straps at the hinge.
function leaf(s: number): Part[] {
  const w = DW - 0.04, h = DH - 0.32, zc = s * w / 2;
  const ps: Part[] = [bx(0.1, h, w, OXIDE, 0, 0.3 + h / 2, zc)];
  for (let k = 1; k < 4; k++) ps.push(face(0.06, h - 0.1, GAP, 0.052, 0.3 + h / 2, s * k * w / 4, PI / 2));
  ps.push(bx(0.06, 0.16, w, TRIM, 0.07, 0.3 + h - 0.08, zc), bx(0.06, 0.16, w, TRIM, 0.07, 0.38, zc), bx(0.06, h, 0.14, TRIM, 0.07, 0.3 + h / 2, s * 0.07), bx(0.06, h, 0.14, TRIM, 0.07, 0.3 + h / 2, s * (w - 0.07)));
  ps.push(rod([0.08, 0.46, s * 0.12], [0.08, 0.3 + h - 0.16, s * (w - 0.12)], 0.06, TRIM, 0.13), rod([0.08, 0.3 + h - 0.16, s * 0.12], [0.08, 0.46, s * (w - 0.12)], 0.06, TRIM_DARK, 0.13));
  ps.push(bx(0.04, 0.08, 0.5, IRON, 0.12, 0.8, s * 0.25), bx(0.04, 0.08, 0.5, IRON, 0.12, 2.4, s * 0.25));
  return ps;
}

function doors(open: boolean): Part[] {
  const x = L1 + 0.1, p: Part[] = [];
  if (!open) {
    // Shut, and barred across both leaves on iron brackets.
    p.push(...moved(leaf(-1), x, 0, DW), ...moved(leaf(1), x, 0, -DW));
    p.push(bx(0.14, 0.16, 2 * DW + 0.5, WOOD, x + 0.2, 1.55, 0, 0.03, 0, 0));
    for (const z of [-DW - 0.1, DW + 0.1, 0]) p.push(bx(0.1, 0.28, 0.08, IRON, x + 0.14, 1.55, z));
    // A wisp of hay under the door.
    p.push(spot(0.4, STRAW_DARK, x + 0.35, 0.01, 0.6, 1.0, 2.0));
    return p;
  }
  // Searched: the +z leaf swung wide out past the wall, the other ajar; the bar thrown down.
  p.push(...moved(leaf(-1), x, 0, DW, -2.75), ...moved(leaf(1), x, 0, -DW, 0.32));
  p.push(bx(0.14, 0.16, 3.4, WOOD, x + 1.1, 0.08, -2.0, 0, 0.5, 0));
  // Hay dragged out over the ground in a fan, a burst bale, loose heaps.
  p.push(spot(1.2, STRAW_DARK, x + 1.0, 0.01, 0.1, 1.2, 1.4, 8), spot(0.9, STRAW, x + 1.3, 0.016, -0.3, 1.2, 1.2, 7, 0.6), spot(0.6, STRAW_PALE, x + 2.1, 0.02, 0.4, 1.3, 1, 6, 1.2));
  p.push(lump(0.45, STRAW, x + 0.8, 0.12, -0.6, 1.5, 0.45, 1.2, 0.4), lump(0.4, STRAW_PALE, x + 1.9, 0.1, 0.7, 1.4, 0.4, 1.2, 1.4), lump(0.3, STRAW_DARK, x + 0.4, 0.1, 0.9, 1.3, 0.5, 1.0, 0.2));
  p.push(bx(0.92, 0.38, 0.46, STRAW, x + 1.5, 0.19, -1.0, 0, 0.7, 0), bx(0.04, 0.39, 0.47, STRAW_DARK, x + 1.5, 0.19, -1.0, 0, 0.7, 0));
  // Sacks slit open, a pitchfork and a shovel let fall, a bucket on its side.
  p.push(lump(0.28, PAL.canvas, x + 2.4, 0.13, -0.5, 1.6, 0.6, 1.1, 0.5), lump(0.26, PAL.canvasLight, x + 2.2, 0.11, -0.1, 1.5, 0.55, 1.1, 1.3), spot(0.3, GRAIN, x + 2.6, 0.022, -0.1, 1.4, 1));
  p.push(rod([x + 0.6, 0.05, 1.3], [x + 2.2, 0.05, 1.6], 0.05, WOOD), ...[-0.07, 0, 0.07].map((d) => rod([x + 2.2, 0.04, 1.6 + d], [x + 2.6, 0.03, 1.66 + d * 1.6], 0.025, IRON)));
  p.push(rod([x + 2.9, 0.05, -1.4], [x + 1.6, 0.05, -1.8], 0.05, WOOD), bx(0.28, 0.03, 0.24, IRON, x + 3.0, 0.03, -1.38, 0, 0.3, 0));
  p.push(cy(0.15, 0.3, GALV, x + 0.5, 0.15, -1.6, PI / 2, 0.8, 0, 7, 0.12));
  return p;
}

export function barnProp(open: boolean): Part[] {
  return barnBody(open);
}

// ---- 32: the silo ----
//
// A concrete stave silo, tall and banded with rusted steel hoops, under a dome of dull
// galvanised steel with a vent on top; a ladder runs up the side in a cage from head height,
// rust runs down from every hoop, damp climbs from the foot. Low on one side a seam has split
// and the last grain has run out of it in a fan across the ground. Radius 1.4 m (0.8 tiles at
// FARM_SCALE), the body 9 m, the dome's top 10.2 m: 5.6 tiles, the windmill's tower.

const SR = 1.38, SH = 9.0, SSEG = 14;
const CONC = 0x847a62, CONC_DARK = 0x6a6150, CONC_DAMP = 0x56503f, HOOP = 0x4a3a2c, DOME = 0x766f5c, DOME_DARK = 0x5c5646;

// A face on the silo's wall at angle a round (0 is +x, PI / 2 is +z), facing out.
function onSilo(a: number, y: number, w: number, h: number, c: number, out = 0.01, r = SR): Part {
  return face(w, h, c, Math.cos(a) * (r + out), y, Math.sin(a) * (r + out), PI / 2 - a);
}

export function siloProp(_open: boolean): Part[] {
  const p: Part[] = [];
  // The footing, the body, the damp at its foot.
  p.push(cy(SR + 0.16, 0.32, CONC_DARK, 0, 0.16, 0, 0, 0, 0, SSEG, SR + 0.22));
  p.push(part(new THREE.CylinderGeometry(SR, SR, SH, SSEG, 1, true), CONC, 0, SH / 2, 0));
  p.push(part(new THREE.CylinderGeometry(SR + 0.012, SR + 0.012, 0.9, SSEG, 1, true), CONC_DAMP, 0, 0.75, 0));
  // Stave courses: the darker band between the hoops on every other course.
  for (const y of [2.6, 4.85, 7.1]) p.push(part(new THREE.CylinderGeometry(SR + 0.006, SR + 0.006, 0.75, SSEG, 1, true), CONC_DARK, 0, y, 0));
  // The hoops.
  for (let y = 1.1; y < SH - 0.2; y += 0.75) p.push(part(new THREE.CylinderGeometry(SR + 0.04, SR + 0.04, 0.09, SSEG, 1, true), HOOP, 0, y, 0));
  // Rust run down from the hoops, long and short.
  for (let k = 0; k < 16; k++) {
    const a = hash(k, 20) * 2 * PI, y0 = 1.1 + Math.floor(hash(k, 21) * 11) * 0.75, h = 0.5 + hash(k, 22) * 1.8;
    p.push(onSilo(a, y0 - h / 2 - 0.05, 0.1 + hash(k, 23) * 0.1, h, k % 3 ? RUST : RUST_DARK, 0.018));
  }
  // The dome, its rim, a vent, a hatch; rust on its crown.
  const dome = new THREE.SphereGeometry(SR + 0.06, SSEG, 4, 0, 2 * PI, 0, PI / 2);
  dome.deleteAttribute('uv');
  p.push(part(dome, DOME, 0, SH, 0, 0, 0, 0, 1, 0.55, 1));
  p.push(part(new THREE.CylinderGeometry(SR + 0.1, SR + 0.1, 0.14, SSEG, 1, true), DOME_DARK, 0, SH + 0.02, 0));
  p.push(cy(0.2, 0.3, DOME_DARK, 0, SH + 0.88, 0, 0, 0, 0, 6), part(cone(0.32, 0.22, 6), DOME, 0, SH + 1.13, 0));
  const la = PI / 2 - 0.38;
  p.push(bx(0.5, 0.1, 0.42, DOME_DARK, Math.cos(la) * 0.95, SH + 0.5, Math.sin(la) * 0.95, 0, -la, 0.55));
  for (const [a, s] of [[1.2, 0.5], [3.4, 0.35], [5.2, 0.45]]) p.push(part(new THREE.SphereGeometry(SR + 0.075, 4, 2, a, s, 0.25, 0.7), RUST, 0, SH, 0, 0, 0, 0, 1, 0.55, 1));

  // The ladder up the camera's side, its cage from head height, its rails on stand-offs.
  const ca = Math.cos(la), sa = Math.sin(la), tx = -sa, tz = ca, r0 = SR + 0.2;
  for (const d of [-0.22, 0.22]) {
    p.push(rod([ca * r0 + tx * d, 0.45, sa * r0 + tz * d], [ca * r0 + tx * d, SH + 0.55, sa * r0 + tz * d], 0.06, IRON));
    for (const y of [1, 4, 7]) p.push(rod([ca * SR + tx * d, y, sa * SR + tz * d], [ca * r0 + tx * d, y, sa * r0 + tz * d], 0.04, IRON));
  }
  for (let y = 0.8; y < SH + 0.4; y += 0.6) p.push(rod([ca * r0 - tx * 0.22, y, sa * r0 - tz * 0.22], [ca * r0 + tx * 0.22, y, sa * r0 + tz * 0.22], 0.04, PAL.steel));
  const hoop = (y: number) => {
    const g = new THREE.TorusGeometry(0.36, 0.03, 2, 5, PI);
    g.rotateX(PI / 2);
    g.rotateY(-la + PI / 2);
    return part(g, IRON, ca * (r0 + 0.05), y, sa * (r0 + 0.05));
  };
  for (let y = 2.4; y < SH + 0.3; y += 0.95) p.push(hoop(y));
  for (const d of [-0.36, 0, 0.36]) {
    const out = d === 0 ? 0.41 : 0.05;
    p.push(rod([ca * (r0 + out) + tx * d, 2.4, sa * (r0 + out) + tz * d], [ca * (r0 + out) + tx * d, SH + 0.2, sa * (r0 + out) + tz * d], 0.035, IRON));
  }
  // A cage hoop bent loose, hanging.
  p.push(rod([ca * (r0 + 0.4), 3.35, sa * (r0 + 0.4)], [ca * (r0 + 0.7), 2.9, sa * (r0 + 0.7) + 0.2], 0.035, IRON));

  // The low door, boarded; the split seam, the grain out of it in a fan, and a heap at its foot.
  const da = PI / 2 + 0.55;
  p.push(onSilo(da, 0.95, 0.75, 1.2, TIMBER_DARK, 0.03), onSilo(da, 0.95, 0.85, 0.08, IRON, 0.05), onSilo(da, 1.4, 0.85, 0.08, IRON, 0.05));
  const sa2 = PI / 2 - 1.05;
  p.push(onSilo(sa2, 1.25, 0.12, 1.5, INK, 0.02), onSilo(sa2 + 0.05, 1.5, 0.08, 0.7, INK, 0.022), onSilo(sa2 - 0.04, 0.85, 0.07, 0.4, INK, 0.022));
  p.push(onSilo(sa2, 0.7, 0.1, 0.65, GRAIN, 0.03));
  const gx = Math.cos(sa2), gz = Math.sin(sa2);
  const fan = new THREE.CircleGeometry(1.7, 7, -0.65, 1.3);
  fan.rotateX(-PI / 2);
  p.push(part(fan, GRAIN_DARK, gx * (SR - 0.1), 0.012, gz * (SR - 0.1), 0, -sa2, 0));
  const fan2 = new THREE.CircleGeometry(1.15, 6, -0.5, 1.0);
  fan2.rotateX(-PI / 2);
  p.push(part(fan2, GRAIN, gx * (SR - 0.05), 0.02, gz * (SR - 0.05), 0, -sa2 + 0.08, 0));
  p.push(part(cone(0.55, 0.32, 7), GRAIN, gx * (SR + 0.35), 0.16, gz * (SR + 0.35), 0, 0, 0, 1.3, 1, 1));
  // Weeds round the footing.
  for (let k = 0; k < 5; k++) {
    const a = 0.4 + k * 1.2, r = SR + 0.25;
    p.push(...tuft(Math.cos(a) * r, Math.sin(a) * r, 0.4 + hash(k, 30) * 0.35, WEED, 40 + k));
  }
  return p;
}

// ---- 33: the tractor ----
//
// An old row-crop tractor where it was left: big ribbed rear wheels and small front ones on a
// narrow axle, its red faded to a dusty brick, the bonnet's top lifted on its hinge over a
// rusted engine, the exhaust stack bent. The rear wheel on the camera's side (+z) has gone
// flat, so it lists that way; it has sunk a hand into the ground, and grass grows up through
// the wheels and the engine bay. 3.1 by 1.75 m (0.85 by 0.5 tiles at FARM_SCALE), facing +x.

const RED = blend(mute(0xa8442a, 0.6, 0.14), 0x8a7a60, 0.22), RED_DARK = darker(RED, 0.72), RED_PALE = blend(RED, 0x9c8c6c, 0.35);
const TYRE = 0x34302a, TYRE_DARK = 0x26231e, RIM = 0x8a8270, ENGINE = 0x3a3630;

// A tyre on an axle along z: its rubber, the lugs round its tread, its rim and hub.
// Only the outer face (side s) has its rim and hub: the inner one is never seen.
function wheel(r: number, w: number, lugs: number, rim: number, flat: boolean, s = 1): Part[] {
  const ps: Part[] = [part(cyl(r, r, w, 12), TYRE, 0, 0, 0, PI / 2, 0, 0)];
  for (let i = 0; i < lugs; i++) {
    const a = (i / lugs) * 2 * PI;
    ps.push(bx(0.08, r * 0.14, w * 0.8, TYRE_DARK, Math.cos(a) * r * 0.98, Math.sin(a) * r * 0.98, 0, 0, (i % 2 ? 0.4 : -0.4), a + PI / 2));
  }
  ps.push(cy(rim, 0.04, RIM, 0, 0, s * (w / 2 - 0.01), PI / 2, 0, 0, 8));
  ps.push(cy(rim * 0.35, 0.08, RED_DARK, 0, 0, s * (w / 2 + 0.01), PI / 2, 0, 0, 6));
  if (flat) {
    // Down on its rim: the bottom squashed out and the wheel low.
    for (const p of ps) p.geo.applyMatrix4(new THREE.Matrix4().makeScale(1.04, 0.8, 1.1));
    ps.push(bx(r * 1.3, 0.1, w * 1.15, TYRE_DARK, 0, -r * 0.78, 0));
  }
  return ps;
}

export function tractorProp(_open: boolean): Part[] {
  const body: Part[] = [];
  const RW = 0.6, RZ = 0.66, RX = -0.78, FR = 0.33, FZ = 0.4, FX = 1.12;
  // The rear wheels, one flat; the front, close together on their axle.
  body.push(...moved(wheel(RW, 0.34, 9, 0.4, false, -1), RX, RW, -RZ));
  body.push(...moved(wheel(RW, 0.34, 9, 0.4, true), RX, RW * 0.8, RZ));
  for (const s of [1, -1]) body.push(...moved(wheel(FR, 0.16, 0, 0.2, false, s), FX, FR, s * FZ, s > 0 ? 0.15 : 0));
  body.push(bx(0.12, 0.1, 2 * FZ - 0.1, RED_DARK, FX, FR, 0), bx(0.3, 0.2, 0.22, RED_DARK, FX, FR + 0.12, 0));
  // The rear axle's housing, the gearbox, the bonnet over the engine to the grille.
  body.push(cy(0.13, 2 * RZ - 0.2, RED, RX, RW, 0, PI / 2, 0, 0, 7));
  body.push(bx(1.1, 0.5, 0.52, RED, RX + 0.55, 0.72, 0), bx(0.5, 0.62, 0.62, RED_DARK, RX + 0.05, RW + 0.02, 0));
  body.push(bx(0.15, 0.7, 0.6, RED_DARK, -0.05, 1.0, 0));
  // The engine, bared: block, head, manifold, the rust and the oil.
  body.push(bx(1.05, 0.42, 0.42, ENGINE, 0.72, 0.85, 0), bx(0.9, 0.14, 0.32, RUST_DARK, 0.7, 1.12, 0.0), bx(0.7, 0.08, 0.08, RUST, 0.7, 1.05, 0.22));
  // The bonnet's sides (the near one gone), its top lifted on the hinge at the dash.
  body.push(bx(1.25, 0.44, 0.04, RED, 0.68, 1.0, -0.28));
  body.push(...moved([bx(1.25, 0.05, 0.6, RED, 0.62, 0, 0), bx(1.0, 0.052, 0.18, RED_PALE, 0.55, 0.002, 0.1), bx(0.3, 0.054, 0.2, RUST, 0.95, 0.003, -0.15)], 0.08, 1.24, 0, 0, 0, 0.62));
  // The grille, the lamps (one hanging), the radiator cap.
  body.push(bx(0.08, 0.56, 0.58, RED_DARK, 1.36, 0.98, 0));
  for (const y of [0.8, 0.9, 1.0, 1.1]) body.push(bx(0.02, 0.04, 0.46, INK, 1.405, y, 0));
  body.push(cy(0.07, 0.08, RIM, 1.38, 1.18, -0.24, 0, 0, PI / 2, 6), cy(0.07, 0.08, RIM, 1.32, 0.98, 0.33, 0.4, 0, PI / 2 + 0.6, 6));
  // The exhaust stack, bent, and the air cleaner by it.
  body.push(pipe([1.0, 1.15, 0.14], [1.0, 1.65, 0.14], 0.05, RUST_DARK), pipe([1.0, 1.65, 0.14], [1.13, 1.82, 0.2], 0.05, RUST_DARK), cy(0.09, 0.32, RED_DARK, 0.85, 1.32, -0.15, 0, 0, 0, 6));
  // The fenders over the rear wheels, the seat on its spring, the wheel on its column.
  for (const s of [1, -1]) {
    const g = new THREE.CylinderGeometry(RW + 0.1, RW + 0.1, 0.4, 9, 1, true, PI * 0.6, PI * 0.75);
    g.rotateX(PI / 2);
    body.push(part(g, s > 0 ? RED_PALE : RED, RX, RW, s * RZ));
    body.push(bx(0.6, 0.04, 0.2, RED_DARK, RX + 0.15, 0.56, s * (RZ - 0.32)));
  }
  body.push(pipe([RX - 0.05, RW, 0], [RX - 0.3, 1.18, 0], 0.035, IRON), bx(0.4, 0.06, 0.42, PAL.steel, RX - 0.32, 1.22, 0, 0, 0, -0.1), bx(0.06, 0.24, 0.42, PAL.steel, RX - 0.52, 1.34, 0, 0, 0, -0.15));
  body.push(pipe([-0.05, 1.3, 0], [-0.45, 1.55, 0], 0.03, IRON), part(torus(0.2, 0.03, 3, 9), INK, -0.47, 1.58, 0, 0, PI / 2, 0.95));
  // The drawbar and the linkage's arms at the back.
  body.push(bx(0.5, 0.08, 0.14, IRON, RX - 0.6, 0.38, 0), rod([RX - 0.2, 0.45, 0.25], [RX - 0.75, 0.32, 0.35], 0.06, IRON), rod([RX - 0.2, 0.45, -0.25], [RX - 0.75, 0.32, -0.35], 0.06, IRON));
  // Paint gone in patches: rust on the gearbox and the far fender.
  body.push(bx(0.4, 0.2, 0.01, RUST, RX + 0.55, 0.8, 0.265), bx(0.3, 0.14, 0.01, RUST_DARK, 0.6, 1.0, -0.305));

  // Listing to the flat side and sunk a hand into the ground.
  const p = moved(body, 0, -0.08, 0, 0, 0.06, 0.02);
  // Grass up through it: round the wheels, in the engine bay, under the drawbar.
  const g: [number, number, number, number][] = [[RX + 0.35, RZ + 0.2, 0.55, 0], [RX - 0.4, RZ + 0.15, 0.45, 0], [RX + 0.2, -RZ - 0.2, 0.5, 0], [FX + 0.25, FZ + 0.1, 0.4, 0],
    [FX - 0.2, -FZ - 0.1, 0.45, 0], [0.7, 0.05, 0.5, 0.95], [0.45, -0.1, 0.4, 0.95], [RX - 0.65, 0, 0.5, 0], [0.2, 0.3, 0.55, 0], [0.4, -0.45, 0.5, 0]];
  g.forEach(([x, z, h, y], i) => p.push(...tuft(x, z, h, i % 2 ? WEED : PAL.grassLit, 60 + i, y)));
  p.push(spot(0.5, PAL.groundDark, RX, 0.006, RZ, 1.3, 0.8), spot(0.42, PAL.groundDark, RX, 0.006, -RZ, 1.3, 0.8));
  return p;
}

// ---- The yard's dressing ----
//
// View-only, laid by Wasteland.farmSite round a barn (and some of it by strew from FARM), one
// instanced mesh a kind as the rest of wasteland.ts's set dressing. Each is built in metres
// (unless `scale` says otherwise) and brought to world units by wasteland.ts's `built`, as its
// own kinds are. name, parts, shadow (0 never, 1 at full detail, 2 always), how far it reaches
// round its spot in world units, how tall it stands.
export interface FarmKind { name: string; parts: () => Part[]; shadow: 0 | 1 | 2; r: number; tall?: number; scale?: number }

// A small square bale, along x, its two strings.
function bale(c: number): Part[] {
  return [bx(0.92, 0.38, 0.46, c, 0, 0.19, 0), bx(0.03, 0.39, 0.47, darker(c, 0.6), 0.22, 0.19, 0), bx(0.03, 0.39, 0.47, darker(c, 0.6), -0.22, 0.19, 0)];
}

// A stack of square bales against the weather: three rows stepped, the top one slid, the
// near corner fallen and burst, grey on the sunny top.
function hayStack(): Part[] {
  const ps: Part[] = [spot(1.3, STRAW_DARK, 0.2, 0.006, 0.3, 1.4, 1.0)];
  const cols = [STRAW, darker(STRAW, 0.9), STRAW_PALE, 0x7e7656];
  let k = 0;
  for (let row = 0; row < 3; row++) for (let i = 0; i < 3 - row; i++) for (let j = 0; j < 2; j++) {
    if (row === 0 && i === 2 && j === 1) continue;
    const x = (i - (2 - row) / 2) * 0.94, z = (j - 0.5) * 0.48 + row * 0.08;
    ps.push(...moved(bale(cols[(k++ * 7 + row) % 4]), x + (row === 2 ? 0.12 : 0), row * 0.38, z, (hash(k, 40) - 0.5) * 0.08));
  }
  ps.push(...moved(bale(STRAW), 1.25, 0.0, 0.75, 0.9, 0, 0.2), lump(0.3, STRAW, 1.1, 0.06, 0.15, 1.8, 0.3, 1.3, 0.6));
  return ps;
}

// A cast-iron hand pump on a stone slab over a galvanised trough, the water gone to green
// scum, a bucket under the spout and mud trodden round.
function pumpTrough(): Part[] {
  const g = 0x3c4434, gd = darker(g, 0.75);
  return [
    spot(1.1, PAL.mud, 0.2, 0.006, 0.1, 1.4, 0.9, 8),
    bx(0.7, 0.16, 0.7, STONE, -1.15, 0.08, 0),
    cy(0.08, 1.0, g, -1.15, 0.66, 0, 0, 0, 0, 6), cy(0.12, 0.22, gd, -1.15, 1.2, 0, 0, 0, 0, 6), cy(0.05, 0.12, g, -1.15, 1.37, 0, 0, 0, 0, 5),
    pipe([-1.1, 1.1, 0], [-0.82, 1.02, 0], 0.035, g), pipe([-1.2, 1.32, 0], [-1.7, 1.62, 0], 0.025, gd),
    bx(1.6, 0.04, 0.44, darker(GALV, 0.72), 0.2, 0.06, 0),
    bx(1.6, 0.46, 0.035, GALV, 0.2, 0.29, 0.26, 0.12, 0, 0), bx(1.6, 0.46, 0.035, darker(GALV, 0.86), 0.2, 0.29, -0.26, -0.12, 0, 0),
    bx(0.035, 0.46, 0.58, darker(GALV, 0.8), 1.0, 0.29, 0), bx(0.035, 0.46, 0.58, darker(GALV, 0.8), -0.6, 0.29, 0),
    bx(1.56, 0.02, 0.54, 0x34372a, 0.2, 0.4, 0), bx(0.6, 0.022, 0.3, 0x4c5232, 0.4, 0.405, 0.06),
    bx(0.3, 0.2, 0.02, PAL.rust, 0.6, 0.27, 0.3, 0.12, 0, 0),
    cy(0.13, 0.26, GALV, -0.75, 0.12, 0.45, PI / 2, 0.4, 0, 7, 0.11),
  ];
}

// A chicken coop on short legs, whitewash gone grey, a tin roof, its ramp down from the pop
// hole and the nest box on its side; the wire run beside it fallen half in. Feathers.
function coop(): Part[] {
  const wh = 0x8e8a76, whd = darker(wh, 0.78);
  const ps: Part[] = [
    ...[[-0.55, -0.38], [0.55, -0.38], [-0.55, 0.38], [0.55, 0.38]].map(([x, z]) => bx(0.08, 0.4, 0.08, WOOD_DARK, x, 0.2, z)),
    bx(1.3, 0.75, 0.9, wh, 0, 0.78, 0),
    bx(0.04, 0.6, 0.06, whd, 0.66, 0.75, 0.0), bx(0.03, 0.24, 0.2, INK, 0.66, 0.58, 0.25),
    bx(0.5, 0.36, 0.4, whd, 0.15, 0.68, -0.62),
    bx(0.6, 0.04, 0.48, TIN_DARK, 0.15, 0.9, -0.66, -0.35, 0, 0),
  ];
  for (const s of [1, -1]) ps.push(bx(1.5, 0.05, 0.62, s > 0 ? TIN : TIN_DARK, 0, 1.35, s * 0.27, s * 0.62, 0, 0));
  ps.push(bx(1.5, 0.08, 0.08, RUST_DARK, 0, 1.53, 0), bx(0.5, 0.055, 0.3, RUST, -0.3, 1.36, 0.3, 0.62, 0, 0));
  // The ramp with its cleats.
  ps.push(rod([0.68, 0.5, 0.25], [1.4, 0.02, 0.25], 0.03, WOOD, 0.24));
  for (const t of [0.25, 0.5, 0.75]) ps.push(rod([0.68 + 0.72 * t, 0.53 - 0.48 * t, 0.15], [0.68 + 0.72 * t, 0.53 - 0.48 * t, 0.35], 0.03, WOOD_DARK));
  // The run: posts, a top rail, the wire as a dark mesh face on its sides, one side down.
  const rx0 = -0.7, rx1 = -2.3, rz = 0.55;
  for (const [x, z] of [[rx1, -rz], [rx1, rz], [(rx0 + rx1) / 2, rz], [(rx0 + rx1) / 2, -rz]]) ps.push(bx(0.06, 0.9, 0.06, WOOD_DARK, x, 0.45, z));
  ps.push(bx(rx0 - rx1, 0.05, 0.05, WOOD_DARK, (rx0 + rx1) / 2, 0.9, -rz), bx(0.05, 0.05, 2 * rz, WOOD_DARK, rx1, 0.9, 0));
  const mesh = 0x4a4a42;
  ps.push(face(rx0 - rx1, 0.85, mesh, (rx0 + rx1) / 2, 0.45, -rz - 0.01, PI), face(2 * rz, 0.85, mesh, rx1 - 0.01, 0.45, 0, -PI / 2));
  ps.push(part(new THREE.PlaneGeometry(0.9, 0.8), mesh, -1.2, 0.05, rz + 0.38, -PI / 2 + 0.12, 0, 0), bx(0.9, 0.04, 0.04, WOOD_DARK, -1.2, 0.04, rz + 0.76, 0, 0.1, 0));
  // Feathers, pale, in the dirt of the run.
  for (let k = 0; k < 5; k++) ps.push(bx(0.07, 0.01, 0.035, 0xc8c2a8, -1.0 - hash(k, 50) * 1.2, 0.01, (hash(k, 51) - 0.5) * 1.0, 0, hash(k, 52) * 3, 0));
  ps.push(spot(0.9, PAL.dirtDark, -1.5, 0.005, 0, 1.0, 0.75, 7));
  return ps;
}

// The dog's kennel, empty: a little gabled house of boards, faded blue-grey, its dark door,
// a chain from a ring by the door out to an empty collar in the dirt, a tipped steel bowl.
function kennel(): Part[] {
  const blue = 0x5a6268, bd = darker(blue, 0.75), ps: Part[] = [
    spot(0.95, PAL.dirtDark, 0.55, 0.005, 0, 1.4, 1.0),
    bx(0.9, 0.55, 0.75, blue, 0, 0.3, 0),
    part(slab([-0.375, 0, 0.375, 0, 0, 0.32], 0.9), blue, 0, 0.575, 0, 0, PI / 2, 0),
    face(0.3, 0.38, INK, 0.452, 0.26, 0.0, PI / 2), face(0.36, 0.42, bd, 0.451, 0.28, 0.0, PI / 2),
  ];
  for (const s of [1, -1]) ps.push(bx(1.04, 0.05, 0.52, s > 0 ? PAL.leatherDark : 0x3a2c20, 0, 0.74, s * 0.22, s * 0.72, 0, 0));
  ps.push(bx(0.5, 0.055, 0.2, 0x5a4a3a, 0.2, 0.75, 0.28, 0.72, 0, 0));
  ps.push(part(torus(0.04, 0.012, 3, 6), IRON, 0.47, 0.5, 0.25, 0, PI / 2, 0));
  // The chain, link by link, slack across the dirt.
  const pts = [[0.48, 0.48, 0.25], [0.6, 0.05, 0.35], [0.9, 0.02, 0.4], [1.2, 0.02, 0.32], [1.45, 0.02, 0.15]];
  for (let i = 0; i < pts.length - 1; i++) ps.push(rod(pts[i], pts[i + 1], 0.03, PAL.steel, 0.03));
  ps.push(part(torus(0.1, 0.025, 3, 8), PAL.leatherRed, 1.55, 0.02, 0.08, PI / 2, 0, 0));
  ps.push(cy(0.13, 0.07, PAL.steelLit, 0.9, 0.06, -0.35, 0.5, 0, 0.3, 8, 0.1));
  return ps;
}

// One run of split-rail fence a unit long along +x, its post at 0: three rails, rough and
// silver, to the next post (wasteland.ts's run() stretches it to the spacing).
function rail(): Part[] {
  return [
    bx(0.12, 1.25, 0.12, SILVER_DARK, 0, 0.62, 0),
    bx(0.14, 0.04, 0.14, darker(SILVER_DARK, 0.8), 0, 1.26, 0),
    bx(1.0, 0.1, 0.07, SILVER, 0.5, 1.05, 0.08, 0, 0, -0.02),
    bx(1.0, 0.1, 0.07, lighter(SILVER, 0.06), 0.5, 0.7, 0.08, 0, 0, 0.015),
    bx(1.0, 0.09, 0.07, SILVER_DARK, 0.5, 0.36, 0.08),
  ];
}
// The same run broken: the post leaning, a rail down off its end, another on the ground.
function railBroken(): Part[] {
  return [
    bx(0.12, 1.25, 0.12, SILVER_DARK, 0.12, 0.58, 0, 0.12, 0, -0.22),
    rod([0.25, 1.02, 0.08], [1.0, 0.05, 0.12], 0.1, SILVER, 0.07),
    bx(1.0, 0.09, 0.07, SILVER_DARK, 0.55, 0.05, 0.35, PI / 2, 0.15, 0),
    bx(1.0, 0.1, 0.07, lighter(SILVER, 0.06), 0.5, 0.7, 0.08, 0, 0, 0.06),
  ];
}

// Milk churns by the door: two standing, dented, one fallen with its lid off, on a low stand.
function churns(): Part[] {
  const churn = (c: number): Part[] => [
    cy(0.17, 0.42, c, 0, 0.21, 0, 0, 0, 0, 8, 0.18),
    cy(0.09, 0.14, c, 0, 0.5, 0, 0, 0, 0, 8, 0.17),
    cy(0.1, 0.06, darker(c, 0.8), 0, 0.6, 0, 0, 0, 0, 8),
    cy(0.185, 0.03, darker(c, 0.75), 0, 0.22, 0, 0, 0, 0, 8),
    bx(0.04, 0.03, 0.22, darker(c, 0.7), 0, 0.5, 0),
  ];
  return [
    bx(1.1, 0.12, 0.6, WOOD, 0, 0.06, 0), bx(1.1, 0.02, 0.62, WOOD_DARK, 0, 0.125, 0),
    ...moved(churn(GALV), -0.27, 0.13, 0), ...moved(churn(darker(GALV, 0.9)), 0.27, 0.13, 0.04),
    ...moved(churn(lighter(GALV, 0.06)), 0.6, 0.18, 0.75, 0.6, PI / 2, 0),
    cy(0.1, 0.06, darker(GALV, 0.8), 1.1, 0.03, 0.4, 0.2, 0, 0, 8),
    spot(0.3, 0xa69c80, 0.95, 0.006, 0.85, 1.4, 0.8, 6),
  ];
}

// The woodpile under its tin: split logs stacked between end posts, their pale ends out; the
// chopping block with the axe still in it, splits and chips round it.
function woodpile(): Part[] {
  const ends = 0x9a8a68, bark = 0x4a3c2c;
  const ps: Part[] = [
    spot(1.1, PAL.dirtDark, 0.4, 0.005, 0.4, 1.4, 1.0),
    bx(1.9, 0.9, 0.5, bark, 0, 0.45, 0),
    face(1.86, 0.86, ends, 0, 0.45, 0.252),
    bx(0.08, 1.1, 0.08, WOOD_DARK, -0.98, 0.55, 0.26), bx(0.08, 1.1, 0.08, WOOD_DARK, 0.98, 0.55, 0.26),
    bx(2.2, 0.04, 0.8, TIN, 0, 1.0, 0, 0.1, 0, 0.04), bx(0.6, 0.042, 0.6, RUST, -0.5, 1.0, 0.05, 0.1, 0, 0.04),
  ];
  // The gaps between the logs' ends.
  for (let r = 0; r < 4; r++) for (let i = 0; i < 6; i++) if (hash(r * 6 + i, 60) < 0.55) ps.push(face(0.06, 0.06, INK, -0.8 + i * 0.32 + (r % 2) * 0.16, 0.18 + r * 0.22, 0.254));
  // The block, the axe in it, splits about.
  ps.push(cy(0.24, 0.45, bark, 0.4, 0.225, 1.0, 0, 0, 0, 8), part(new THREE.CircleGeometry(0.22, 8), ends, 0.4, 0.452, 1.0, -PI / 2, 0, 0));
  ps.push(bx(0.2, 0.12, 0.03, PAL.steel, 0.42, 0.5, 1.0, 0, 0, 0.3), pipe([0.48, 0.52, 1.0], [0.95, 0.75, 1.05], 0.025, WOOD));
  for (let k = 0; k < 4; k++) ps.push(bx(0.38, 0.1, 0.12, k % 2 ? ends : bark, 0.0 + hash(k, 61) * 1.4, 0.05, 0.9 + hash(k, 62) * 0.7, 0, hash(k, 63) * 3, 0));
  return ps;
}

// A well with its little roof: a ring of fieldstone, two posts, a shingled gable over a
// windlass with its crank, the rope down to a bucket left on the rim.
function wellRoof(): Part[] {
  const ps: Part[] = [
    cy(0.62, 0.7, STONE, 0, 0.35, 0, 0, 0, 0, 10, 0.66),
    cy(0.64, 0.08, STONE_DARK, 0, 0.72, 0, 0, 0, 0, 10),
    spot(0.48, INK, 0, 0.765, 0, 1, 1, 10),
    bx(0.1, 1.75, 0.1, WOOD_DARK, 0, 0.88, 0.6), bx(0.1, 1.75, 0.1, WOOD_DARK, 0, 0.88, -0.6),
    cy(0.08, 1.2, WOOD, 0, 1.35, 0, PI / 2, 0, 0, 6),
    pipe([0, 1.35, 0.66], [0.22, 1.35, 0.7], 0.02, IRON), pipe([0.22, 1.35, 0.72], [0.22, 1.15, 0.72], 0.025, IRON),
    rod([0.0, 1.3, 0.1], [0.0, 0.85, 0.1], 0.025, STRAW_DARK),
    cy(0.13, 0.24, darker(WOOD, 0.85), 0.5, 0.86, 0.3, 0, 0, 0.3, 7, 0.11),
    spot(0.4, darker(STONE, 0.85), 0.5, 0.006, -0.4, 1.4, 1, 6),
  ];
  for (const s of [1, -1]) ps.push(bx(1.1, 0.06, 0.95, s > 0 ? PAL.leatherDark : 0x3a2c20, s * 0.35, 1.98, 0, 0, 0, s * -0.68));
  ps.push(bx(0.08, 0.1, 1.5, WOOD_DARK, 0, 2.26, 0), bx(0.35, 0.065, 0.3, 0x5a4a3a, 0.36, 1.99, 0.25, 0, 0, -0.68));
  ps.push(part(slab([-0.6, 0, 0.6, 0, 0, 0.42], 0.06), WOOD_DARK, 0, 1.75, 0.62), part(slab([-0.6, 0, 0.6, 0, 0, 0.42], 0.06), WOOD_DARK, 0, 1.75, -0.62));
  return moved(ps, 0, 0, 0, PI / 2);
}

// An old apple tree of the orchard, pruned low and gone wild: a short leaning trunk forking
// into crooked limbs, a crown of yellowing lumps thin on one side, dead wood out of it,
// windfalls rotting in the grass, a picking ladder still against it.
function orchardTree(): Part[] {
  const bark = 0x4e4232, barkLit = 0x5e5040, leaf = [0x5a5a30, 0x655e32, 0x4c4e2a, 0x6e6634];
  const ps: Part[] = [
    pipe([0, 0, 0], [0.15, 1.0, 0.05], 0.16, bark, 6, 0.13),
    pipe([0.15, 0.95, 0.05], [0.95, 1.9, 0.3], 0.09, bark, 5, 0.06), pipe([0.15, 0.95, 0.05], [-0.6, 2.0, 0.4], 0.09, barkLit, 5, 0.06),
    pipe([0.15, 0.95, 0.05], [0.1, 2.2, -0.6], 0.08, bark, 5, 0.05), pipe([0.95, 1.9, 0.3], [1.6, 2.4, 0.2], 0.04, BAREWOOD, 4, 0.025),
    pipe([-0.6, 2.0, 0.4], [-1.2, 2.7, 0.7], 0.035, BAREWOOD, 4, 0.02),
  ];
  const crown: [number, number, number, number][] = [[0.8, 2.3, 0.2, 0.62], [-0.4, 2.4, 0.3, 0.6], [0.2, 2.75, -0.3, 0.6], [0.3, 2.3, -0.7, 0.5], [-0.6, 2.25, -0.3, 0.48], [0.5, 2.85, 0.5, 0.45], [1.1, 2.05, -0.4, 0.42]];
  crown.forEach(([x, y, z, r], i) => ps.push(lump(r, leaf[i % 4], x, y, z, 1.15, 0.7, 1.1, i * 0.9)));
  for (let k = 0; k < 6; k++) ps.push(part(dodeca(0.05), k % 2 ? 0x6a3420 : 0x5a3a1e, (hash(k, 70) - 0.5) * 2.4, 0.04, (hash(k, 71) - 0.5) * 2.0));
  ps.push(rod([-0.95, 0, 0.9], [-0.2, 1.75, 0.3], 0.05, SILVER, 0.05), rod([-0.75, 0, 1.15], [-0.05, 1.75, 0.45], 0.05, SILVER, 0.05));
  for (let t = 0.2; t < 0.95; t += 0.25) ps.push(rod([-0.95 + 0.75 * t, 1.75 * t, 0.9 - 0.6 * t], [-0.75 + 0.7 * t, 1.75 * t, 1.15 - 0.7 * t], 0.04, SILVER_DARK));
  ps.push(spot(1.4, PAL.grassDark, 0.2, 0.004, 0.0, 1.1, 1.0, 9));
  return ps;
}

// A row of beehives on a plank stand over blocks: boxes stacked two and three high under
// their lids, the paint (white, a blue, a yellow) faded near to the wood; the end one knocked
// over, its boxes spilled and the frames out.
function hives(): Part[] {
  const cols = [0xa49e88, 0x7e8a8a, 0xa8965e];
  const ps: Part[] = [
    bx(0.25, 0.2, 0.4, STONE, -0.95, 0.1, 0), bx(0.25, 0.2, 0.4, STONE, 0.7, 0.1, 0),
    bx(2.2, 0.06, 0.5, WOOD_DARK, -0.15, 0.23, 0),
  ];
  cols.forEach((c, i) => {
    const x = -0.95 + i * 0.6, h = i === 1 ? 3 : 2;
    for (let k = 0; k < h; k++) ps.push(bx(0.46, 0.24, 0.46, k % 2 ? darker(c, 0.9) : c, x, 0.38 + k * 0.245, 0, 0, (hash(i * 3 + k, 80) - 0.5) * 0.08, 0));
    ps.push(bx(0.54, 0.07, 0.54, darker(c, 0.7), x, 0.29 + h * 0.245 + 0.04, 0), bx(0.04, 0.035, 0.12, INK, x + 0.235, 0.29, 0));
  });
  // The fallen one at the end.
  ps.push(bx(0.46, 0.24, 0.46, 0x9a9480, 1.25, 0.23, 0.25, 0, 0.4, PI / 2), bx(0.46, 0.24, 0.46, 0x8a8470, 1.5, 0.12, -0.3, 0, 1.1, 0), bx(0.54, 0.07, 0.54, 0x6e6a5a, 0.95, 0.04, -0.45, 0.2, 0.3, 0));
  for (let k = 0; k < 3; k++) ps.push(bx(0.42, 0.02, 0.22, 0x8a6a34, 1.4 + k * 0.12, 0.02, 0.4 + k * 0.08, 0, 0.5 + k * 0.3, 0));
  ps.push(spot(1.2, PAL.grassDark, 0.2, 0.004, 0, 1.4, 0.7, 8));
  return ps;
}

// A spike-tooth harrow left in the grass: a frame of bars along and across, rusted, the
// tines under it, one section lifted onto the other.
function harrow(): Part[] {
  const ps: Part[] = [];
  const section = (c: number): Part[] => {
    const s: Part[] = [];
    for (let i = 0; i < 4; i++) s.push(bx(1.5, 0.06, 0.07, c, 0, 0.08, -0.5 + i * 0.33));
    for (let i = 0; i < 3; i++) s.push(bx(0.07, 0.05, 1.1, darker(c, 0.85), -0.6 + i * 0.6, 0.12, 0));
    return s;
  };
  ps.push(...section(RUST_DARK), ...moved(section(RUST), 0.8, 0.12, 0.7, 0.35, 0.18, 0.12));
  ps.push(pipe([-0.75, 0.1, 0], [-1.6, 0.05, 0.1], 0.025, IRON));
  return ps;
}

export const FARM_DRESSING: FarmKind[] = [
  { name: 'hayStack', parts: hayStack, shadow: 1, r: 1.6, tall: 2 },
  { name: 'pumpTrough', parts: pumpTrough, shadow: 1, r: 1.1, tall: 2 },
  { name: 'coop', parts: coop, shadow: 2, r: 1.6, tall: 2 },
  { name: 'kennel', parts: kennel, shadow: 1, r: 0.9 },
  { name: 'rail', parts: rail, shadow: 2, r: 0.4, tall: 2, scale: 1 },
  { name: 'railBroken', parts: railBroken, shadow: 1, r: 0.4, tall: 2, scale: 1 },
  { name: 'churns', parts: churns, shadow: 1, r: 0.7 },
  { name: 'woodpile', parts: woodpile, shadow: 1, r: 1.1, tall: 2 },
  { name: 'wellRoof', parts: wellRoof, shadow: 2, r: 0.8, tall: 3 },
  { name: 'orchardTree', parts: orchardTree, shadow: 2, r: 1.3, tall: 3 },
  { name: 'hives', parts: hives, shadow: 1, r: 1.3 },
  { name: 'harrow', parts: harrow, shadow: 0, r: 1.1 },
];

// What else lies about a farm's yard, by weight, for Wasteland.strew: the countryside's kinds
// (wasteland.ts's own) and the yard's.
export const FARM: [string, number][] = [['hayRound', 3], ['sacks', 2], ['haySquare', 1.5], ['wheelbarrow', 1], ['churns', 0.8], ['pallet', 0.8],
  ['harrow', 0.6], ['drum', 0.5], ['tyres', 0.5], ['trough', 0.3]];
