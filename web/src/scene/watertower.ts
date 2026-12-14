import * as THREE from 'three/webgpu';
import { blend, PAL } from './palette';
import { box, cyl, part, type Part } from './util';

// The water tower and its pump hut (internal/game/smallsites.go), a small place out by the
// farms and the lone houses.
//
// The tower is scenery, never searched: a riveted steel tank on four splayed legs braced in
// three panels, a shallow cone roof with a vent, a catwalk round the tank's foot behind a rail,
// a ladder up one leg to the catwalk and on up the tank to the roof hatch, the riser pipe down
// the middle into a valve pit. Its paint is a grey-green gone to dust, run with rust from every
// seam; no name on it (the picture has no lettering). The pump hut is a brick box
// under a lean-to of tin, its door at +x (away from the tower), a hand pump by it, and the main
// out of its back wall along -x, past a valve wheel and down into the ground towards the tower.
// Searched, the hut's door hangs open on the dark, and a bucket, a can and a pale spill of what
// was inside lie kicked out.
//
// Built in tiles (scale 1 in loot.ts PROPS), standing on y = 0, facing +x, centred on the
// site's spot. The host's solid boxes, half length by half width: the tower 1.0 x 1.0, the legs'
// feet just inside its corners, the catwalk overhanging to 1.5; the hut 0.7 x 0.6, its walls
// inside it and only the eaves, the pump and the pipe past it. The page does not know where a
// hut's tower is from the hut's model, so its pipe runs 0.85 tiles out of the back, the least
// gap the host leaves (0.9), and goes down.
//
// Height (default): the tank's foot 4.5 tiles up, its roof's peak 6.95 and the vent's hood
// 7.2, about the windmill's cap (7.0) and well under its sails' top (10.3), over the silo's
// dome (5.6). A survivor stands 1.53. The hut's walls are 1.66 at the door and 1.32 at the back,
// its door 1.58, a little over a survivor.

const PI = Math.PI;

function hash(i: number, s: number): number {
  let h = Math.imul(i * 374761393 + s * 668265263, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---- Colours ----

// The tank's paint: a grey-green gone to the dust's olive, its grime and seams a dark olive
// brown; the legs a shade under it; the roof darker where the rain sits. Rust in three depths,
// the drips down the seams the brightest.
const PAINT = 0x76705a, PAINT_DARK = 0x3f3a2c, PAINT_MID = blend(PAINT, PAINT_DARK, 0.45), LEG = 0x4a4636, LEG_DARK = 0x37342a;
const ROOF = 0x625b48, ROOF_DARK = 0x48422f;
const RUST = PAL.rust, RUST_DARK = 0x5a3220, DRIP = 0x8a4a28;
// Concrete stained to the ground's ochre, its foot dark with damp; the step worn pale.
const CONC = 0x6c5d40, CONC_DARK = 0x453824, STEP = 0x8a8264;
const BRICK = 0x6e4a36, BRICK_DARK = 0x573a2a, BRICK_PALE = 0x7e5a42, MORTAR_DAMP = 0x3e3024;
// The hut's tin, dull and warm, its laps and shade darker, rust run down it.
const TIN = 0x584e3c, TIN_DARK = 0x4a4132, TIN_RUST = PAL.leatherRed;
// The door's paint, a worn green, its battens in shade; searched, its dark and the spill.
const DOOR = 0x5b7a5a, DOOR_DARK = 0x3f5a45, DARK = PAL.ink, SPILL = PAL.hiVisBand;
const IRON = PAL.steelDark, PIPE = 0x4a4a40, INK = PAL.inkWarm;
// The ground: dark ochre mottled a shade lighter, damp and mud under that.
const DIRT = PAL.groundDamp, DIRT_MOTTLE = PAL.groundDark, DAMP = PAL.mud, MUD = 0x2e2516, WEED = 0x5b6236, WEED_DRY = 0x7a7040;

// ---- Building blocks ----

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const bx = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => part(box(w, h, d), c, x, y, z, rx, ry, rz);
// One face, w by h, facing +z turned ry round y (PI / 2 faces +x), at its middle: a stain, a
// band or a plate lying on a wall.
const face = (w: number, h: number, c: number, x: number, y: number, z: number, ry = 0) => part(new THREE.PlaneGeometry(w, h), c, x, y, z, 0, ry, 0);
// One face lying flat, w along x by d along z, facing up, tilted rz round z.
function flat(w: number, d: number, c: number, x: number, y: number, z: number, rz = 0): Part {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-PI / 2);
  return part(g, c, x, y, z, 0, 0, rz);
}
// A tuft of weeds: four blades of a pyramid, no foot.
const tuft = (c: number, x: number, z: number, h = 0.16) => part(new THREE.ConeGeometry(0.1, h, 4, 1, true), c, x, h / 2, z, 0, x * 3, 0);

// A round bar from a to b, r thick at a (r2 at b), seg sides, open at its ends.
function tube(a: number[], b: number[], r: number, c: number, seg = 4, r2 = r): Part {
  const pa = V(a[0], a[1], a[2]), d = V(b[0], b[1], b[2]).sub(pa), len = d.length();
  const g = new THREE.CylinderGeometry(r2, r, len, seg, 1, true);
  g.applyMatrix4(new THREE.Matrix4().compose(pa.addScaledVector(d, 0.5), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()), V(1, 1, 1)));
  return { geo: g, color: c };
}

// A flat patch on the ground, an irregular disc of n corners, its radius wandering by hash.
function patch(r: number, n: number, c: number, x: number, z: number, y = 0.012, s = 0, sx = 1, sz = 1): Part {
  const shape = new THREE.Shape();
  for (let k = 0; k < n; k++) {
    const a = k / n * 2 * PI, rr = r * (0.72 + hash(k, s) * 0.5);
    if (k === 0) shape.moveTo(Math.cos(a) * rr * sx, Math.sin(a) * rr * sz); else shape.lineTo(Math.cos(a) * rr * sx, Math.sin(a) * rr * sz);
  }
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-PI / 2);
  return part(g, c, x, y, z);
}

// ---- The water tower ----

// The legs' feet and heads (half the square they stand on), the tank's foot, radius and height.
const FOOT = 0.9, HEAD = 0.66, LEG_H = 4.5;
const TR = 1.2, TB = 4.55, TH = 1.85, TT = TB + TH, TSEG = 14;
// The catwalk round the tank's foot.
const WALK = 1.5;
// Where a leg is at height y, on the corner (sx, sz).
const legAt = (sx: number, sz: number, y: number): number[] => {
  const h = FOOT + (HEAD - FOOT) * y / LEG_H;
  return [sx * h, y, sz * h];
};

// A flat patch on the tank's side at angle a round (0 along +x, PI / 2 towards +z), its middle
// y up, w wide and h high, out off the paint.
function onTank(a: number, y: number, w: number, h: number, c: number, out = 0.012): Part {
  const g = new THREE.PlaneGeometry(w, h);
  g.applyMatrix4(new THREE.Matrix4().makeRotationY(-a).multiply(new THREE.Matrix4().makeTranslation(TR + out, y, 0)).multiply(new THREE.Matrix4().makeRotationY(PI / 2)));
  return { geo: g, color: c };
}

export function waterTowerProp(_open: boolean): Part[] {
  const p: Part[] = [];
  const corners: [number, number][] = [[1, 1], [1, -1], [-1, -1], [-1, 1]];

  // The ground: a bare patch the legs stand on, damp round the riser's pit where it has leaked,
  // weeds at the feet.
  p.push(patch(1.55, 11, DIRT, 0, 0, 0.008, 3));
  for (const [x, z, r, k] of [[-0.9, 0.5, 0.35, 41], [0.7, -0.9, 0.3, 42], [-0.4, -1.0, 0.25, 43], [1.05, 0.6, 0.22, 44]]) p.push(patch(r, 6, DIRT_MOTTLE, x, z, 0.012, k));
  p.push(patch(0.7, 8, DAMP, 0.15, 0.1, 0.014, 5, 1.3, 1));
  p.push(patch(0.32, 6, MUD, 0.3, 0.05, 0.018, 9));

  // The legs on their footings, and the braces: a girt round each panel's top, crossed rods in
  // its faces.
  for (const [sx, sz] of corners) {
    const [fx, , fz] = legAt(sx, sz, 0);
    p.push(part(cyl(0.17, 0.2, 0.22, 5, 'top'), CONC, fx, 0.11, fz), part(cyl(0.205, 0.205, 0.05, 5, 'none'), CONC_DARK, fx, 0.025, fz));
    p.push(tube(legAt(sx, sz, 0.15), legAt(sx, sz, LEG_H + 0.05), 0.075, LEG, 5, 0.07));
    // Rust on two of the legs above the base plate.
    if (sx * sz > 0) p.push(tube(legAt(sx, sz, 0.2), legAt(sx, sz, sx > 0 ? 0.65 : 0.45), 0.08, sx > 0 ? DRIP : RUST_DARK, 5));
    p.push(tuft(sx * sz > 0 ? WEED : WEED_DRY, fx + sx * 0.2, fz + sz * 0.05), tuft(WEED_DRY, fx - sx * 0.04, fz + sz * 0.22, 0.12));
  }
  const levels = [0.25, 1.75, 3.15, LEG_H - 0.05];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i], [bxs, bzs] = corners[(i + 1) % 4];
    for (let l = 1; l < levels.length; l++) {
      const y0 = levels[l - 1], y1 = levels[l];
      p.push(tube(legAt(ax, az, y1), legAt(bxs, bzs, y1), 0.04, LEG_DARK, 4));
      p.push(tube(legAt(ax, az, y0), legAt(bxs, bzs, y1), 0.032, LEG_DARK, 3));
      p.push(tube(legAt(bxs, bzs, y0), legAt(ax, az, y1), 0.032, LEG_DARK, 3));
    }
  }

  // The riser down the middle, its expansion joint, the elbow into the valve pit, the pit's
  // concrete lid ajar.
  p.push(tube([0, 0.3, 0], [0, TB - 0.2, 0], 0.13, PIPE, 6));
  p.push(part(cyl(0.18, 0.18, 0.3, 6, 'none'), IRON, 0, 2.6, 0));
  p.push(tube([0, 0.32, 0], [0.32, 0.18, 0.05], 0.13, PIPE, 6));
  p.push(bx(0.55, 0.16, 0.5, CONC_DARK, 0.42, 0.08, 0.06), bx(0.5, 0.04, 0.42, blend(CONC, CONC_DARK, 0.5), 0.47, 0.18, 0.08, 0, 0.25, 0));

  // The tank (its underside never shows from above, so none): its side in courses with a seam
  // proud between them, the roof.
  p.push(part(cyl(TR, TR, TH, TSEG, 'none'), PAINT, 0, TB + TH / 2, 0));
  // The lowest course grimed where the catwalk keeps the rain on it; the top in the eave's lee.
  p.push(part(cyl(TR + 0.005, TR + 0.005, 0.32, TSEG, 'none'), PAINT_DARK, 0, TB + 0.16, 0));
  for (const y of [TB + 0.62, TB + 1.24]) p.push(part(cyl(TR + 0.022, TR + 0.022, 0.05, TSEG, 'none'), PAINT_DARK, 0, y, 0));
  // Vertical seams, the plates' butt joints, staggered course by course as plates are laid.
  for (let k = 0; k < 7; k++) {
    const a = k * 2 * PI / 7 + 0.2;
    p.push(onTank(a, TB + 0.93, 0.04, TH - 0.1, PAINT_MID, 0.016));
    // Rust drips down from where the seams cross, some long.
    if (k % 2 === 0) p.push(onTank(a + 0.03, TB + 1.24 - 0.25 - hash(k, 33) * 0.2, 0.05, 0.5 + hash(k, 33) * 0.4, DRIP, 0.02));
    if (k % 3 === 1) p.push(onTank(a - 0.02, TB + 0.62 - 0.2, 0.05, 0.4, DRIP, 0.02));
  }
  // Rust run down from the eave and the seams, darker and thinner; a few plates gone to bare
  // rust over a hand's breadth.
  for (let k = 0; k < 14; k++) {
    const a = hash(k, 30) * 2 * PI, from = [TT - 0.04, TB + 1.22, TB + 0.6][k % 3], h = 0.25 + hash(k, 31) * (k % 3 === 0 ? 0.9 : 0.5);
    p.push(onTank(a, from - h / 2, 0.04 + hash(k, 32) * 0.05, h, k % 2 ? RUST_DARK : blend(RUST, PAINT_DARK, 0.3), 0.018));
  }
  for (const [a, y, w, h] of [[0.9, TB + 1.4, 0.3, 0.22], [3.6, TB + 0.4, 0.35, 0.25], [5.3, TB + 1.0, 0.2, 0.3], [2.2, TB + 0.95, 0.25, 0.2]]) p.push(onTank(a, y, w, h, RUST_DARK, 0.015));

  // The roof: a shallow cone over a lip, its vent and hood at the peak, the hatch over the
  // ladder, rust where the rain sits.
  p.push(part(cyl(TR + 0.08, TR + 0.08, 0.06, TSEG, 'none'), ROOF_DARK, 0, TT + 0.01, 0));
  p.push(part(new THREE.ConeGeometry(TR + 0.08, 0.5, TSEG, 1, true), ROOF, 0, TT + 0.29, 0));
  p.push(part(cyl(0.11, 0.11, 0.18, 6, 'none'), ROOF_DARK, 0, TT + 0.58, 0));
  p.push(part(new THREE.ConeGeometry(0.2, 0.12, 6, 1, true), ROOF, 0, TT + 0.72, 0));
  // Rust along the eave where the rain stands: a band on the roof's foot, in arcs.
  for (const [k, n] of [[1, 4], [7, 3], [11, 2]]) {
    const r0 = TR + 0.09, t = 0.3;
    p.push(part(new THREE.CylinderGeometry(r0 * (1 - t), r0, 0.5 * t, n, 1, true, k * 2 * PI / TSEG, n * 2 * PI / TSEG), blend(RUST_DARK, ROOF, 0.4), 0, TT + 0.05 + 0.25 * t, 0));
  }

  // The catwalk round the tank's foot: the deck, its edge, the rail on posts.
  const deck = new THREE.RingGeometry(TR - 0.05, WALK, TSEG, 1);
  deck.rotateX(-PI / 2);
  p.push(part(deck, LEG, 0, TB + 0.02, 0));
  p.push(part(cyl(WALK, WALK, 0.07, TSEG, 'none'), LEG_DARK, 0, TB - 0.015, 0));
  p.push(part(cyl(WALK, WALK, 0.04, TSEG, 'none'), LEG, 0, TB + 0.55, 0));
  for (let k = 0; k < 8; k++) {
    const a = k * PI / 4 + PI / 8;
    p.push(tube([Math.cos(a) * WALK, TB, Math.sin(a) * WALK], [Math.cos(a) * WALK, TB + 0.55, Math.sin(a) * WALK], 0.025, LEG_DARK, 3));
  }

  // The ladder up the leg on the camera's corner (+x, +z), out from it, to the catwalk; then up
  // the tank's side to the hatch. Rails and rungs.
  const ladder = (a: number[], b: number[], ux: number, uz: number, step: number) => {
    for (const d of [-0.13, 0.13]) p.push(tube([a[0] + ux * d, a[1], a[2] + uz * d], [b[0] + ux * d, b[1], b[2] + uz * d], 0.024, IRON, 3));
    const len = b[1] - a[1];
    for (let y = 0.3; y < len - 0.05; y += step) {
      const t = y / len, cx = a[0] + (b[0] - a[0]) * t, cz = a[2] + (b[2] - a[2]) * t;
      p.push(tube([cx - ux * 0.13, a[1] + y, cz - uz * 0.13], [cx + ux * 0.13, a[1] + y, cz + uz * 0.13], 0.014, IRON, 3));
    }
  };
  // Across the corner's diagonal, the leg's outside.
  const lf = legAt(1, 1, 0), lh = legAt(1, 1, TB);
  const out = 0.16 / Math.SQRT2;
  ladder([lf[0] + out, 0.2, lf[2] + out], [lh[0] + out + 0.1, TB + 0.6, lh[2] + out + 0.1], Math.SQRT1_2, -Math.SQRT1_2, 0.4);
  const la = PI / 4;
  const lx = Math.cos(la) * (TR + 0.1), lz = Math.sin(la) * (TR + 0.1);
  ladder([lx, TB + 0.05, lz], [lx, TT + 0.15, lz], Math.SQRT1_2, -Math.SQRT1_2, 0.4);
  // The hatch on the roof at the ladder's head, propped half open.
  p.push(bx(0.34, 0.05, 0.34, ROOF_DARK, Math.cos(la) * (TR - 0.2), TT + 0.12, Math.sin(la) * (TR - 0.2), 0, -la, 0.38));

  // An overflow pipe out of the tank's side, down past the catwalk and along a leg, spilling
  // a stain at its foot.
  const oa = -PI / 2 + 0.6, ox = Math.cos(oa) * (TR + 0.08), oz = Math.sin(oa) * (TR + 0.08);
  p.push(tube([ox, TT - 0.25, oz], [ox, TB + 0.05, oz], 0.05, PIPE, 4));
  p.push(tube([ox, TB - 0.05, oz], [ox * 0.82, 0.4, oz * 0.82], 0.05, PIPE, 4));
  p.push(onTank(oa, TB + 0.85, 0.1, TH - 0.4, RUST_DARK, 0.02));
  p.push(patch(0.35, 6, DAMP, ox * 0.86, oz * 0.86, 0.016, 11));
  return p;
}

// ---- The pump hut ----

// The walls' half length and width (the host's box less a hand), the eave's height at the front
// (the door, +x) and the back: as low as the door lets them, so the hut sits squat.
const HL = 0.66, HW = 0.56, EF = 1.66, EB = 1.32;
// The door: its height and width.
const DH = 1.58, DW = 0.66;

// A searched hut's door swung out on its hinge (the -z jamb), round y by ry.
function swingDoor(ps: Part[], hx: number, hz: number, ry: number): Part[] {
  const m = new THREE.Matrix4().makeTranslation(hx, 0, hz).multiply(new THREE.Matrix4().makeRotationY(ry)).multiply(new THREE.Matrix4().makeTranslation(-hx, 0, -hz));
  for (const q of ps) q.geo.applyMatrix4(m);
  return ps;
}

export function pumpHutProp(open: boolean): Part[] {
  const p: Part[] = [];
  // The ground: trodden dirt round the hut, mottled, the worn step before the door, the
  // puddle under the pump.
  p.push(patch(1.0, 10, DIRT, 0.1, 0, 0.02, 21, 1.2, 1.05));
  for (const [x, z, r, k] of [[0.9, -0.5, 0.25, 51], [-0.7, 0.7, 0.22, 52], [0.2, -0.85, 0.2, 53]]) p.push(patch(r, 6, DIRT_MOTTLE, x, z, 0.024, k));
  p.push(bx(0.42, 0.05, DW + 0.14, STEP, HL + 0.22, 0.025, 0));
  p.push(patch(0.28, 7, DAMP, 0.55, 0.92, 0.026, 23, 1.2, 1), patch(0.13, 5, MUD, 0.55, 0.9, 0.03, 24));

  // The walls on a footing: front and back, then the sides cut to the lean-to's slope.
  p.push(bx(HL * 2 + 0.06, 0.14, HW * 2 + 0.06, CONC_DARK, 0, 0.07, 0));
  p.push(face(HW * 2, EF, BRICK, HL, EF / 2, 0, PI / 2), face(HW * 2, EB, BRICK_DARK, -HL, EB / 2, 0, -PI / 2));
  for (const s of [1, -1]) {
    const side = new THREE.Shape();
    // Drawn mirrored for the far side, which is turned half round: the door's end stays at +x.
    side.moveTo(-s * HL, 0); side.lineTo(s * HL, 0); side.lineTo(s * HL, EF); side.lineTo(-s * HL, EB); side.closePath();
    const g = new THREE.ShapeGeometry(side);
    if (s < 0) g.rotateY(PI);
    p.push(part(g, BRICK, 0, 0, s * HW));
  }
  // The damp band, the courses darker every so often, a few bricks pale or gone.
  for (const s of [1, -1]) {
    const ry = s > 0 ? 0 : PI;
    p.push(face(HL * 2, 0.3, MORTAR_DAMP, 0, 0.29, s * (HW + 0.004), ry));
    for (const y of [0.68, 1.0]) p.push(face(HL * 2, 0.025, BRICK_DARK, 0, y, s * (HW + 0.004), ry));
  }
  p.push(face(HW * 2, 0.3, MORTAR_DAMP, HL + 0.004, 0.29, 0, PI / 2), face(HW * 2, 0.3, MORTAR_DAMP, -HL - 0.004, 0.29, 0, -PI / 2));
  for (const [x, y, s] of [[-0.35, 0.95, 1], [0.3, 0.55, 1], [0.1, 1.15, -1], [-0.2, 0.7, -1]]) p.push(face(0.16, 0.07, BRICK_PALE, x, y, s * (HW + 0.008), s > 0 ? 0 : PI));
  p.push(face(0.2, 0.08, INK, 0.25, 0.86, HW + 0.008));
  // A window high in the side, barred.
  p.push(face(0.3, 0.18, INK, -0.1, 1.18, HW + 0.006), bx(0.38, 0.05, 0.08, CONC, -0.1, 1.06, HW + 0.02));
  for (const x of [-0.15, -0.05]) p.push(face(0.018, 0.18, IRON, x, 1.18, HW + 0.012));

  // The lean-to roof of tin, a hand over the walls all round: the sheet, the laps between
  // sheets, rust run down it from a nail line, patches gone at the eaves.
  const slope = Math.atan2(EF - EB, HL * 2), rl = HL * 2 / Math.cos(slope) + 0.36, rw = HW * 2 + 0.36, ry0 = (EF + EB) / 2 + 0.04;
  // The sheet without its underside, which the camera never sees.
  const sheet = new THREE.BoxGeometry(rl, 0.04, rw), si = sheet.index!;
  sheet.setIndex(Array.from({ length: si.count }, (_, i) => si.getX(i)).filter((_, i) => i < 18 || i >= 24));
  p.push(part(sheet, TIN, 0, ry0, 0, 0, 0, slope));
  // Lies on the sheet at x along it.
  const on = (w: number, d: number, c: number, x: number, z: number, lift = 0.03) => flat(w, d, c, x, ry0 + lift + x * Math.tan(slope), z, slope);
  for (const z of [-0.27, 0.3]) p.push(on(rl, 0.035, TIN_DARK, 0, z, 0.026));
  p.push(on(rl * 0.4, 0.07, TIN_RUST, -rl * 0.27, 0.05), on(rl * 0.3, 0.06, TIN_RUST, -rl * 0.33, -0.45));
  p.push(on(rl * 0.45, 0.1, TIN_RUST, rl * 0.2, -0.12));
  p.push(on(0.4, 0.3, blend(TIN_RUST, TIN_DARK, 0.5), -rl * 0.32, 0.48, 0.026), on(0.36, 0.28, blend(TIN_RUST, TIN_DARK, 0.4), rl * 0.3, -0.5, 0.026));
  // A vent pipe through the roof at the back, its cap.
  p.push(part(cyl(0.05, 0.05, 0.5, 5, 'none'), PIPE, -0.35, 1.55, -0.24), part(new THREE.ConeGeometry(0.1, 0.08, 5, 1, true), IRON, -0.35, 1.84, -0.24));

  // The door at +x: its dark frame and the lintel; shut, the painted planks, their battens and
  // the hasp; searched, swung out on its hinge on the dark inside, and what was kicked out
  // spilt pale on the ground beside the bucket and the can.
  p.push(bx(0.04, DH + 0.04, DW + 0.1, CONC_DARK, HL + 0.01, (DH + 0.04) / 2, 0), bx(0.06, 0.05, DW + 0.16, CONC, HL + 0.02, DH + 0.045, 0));
  const leaf = [
    bx(0.04, DH, DW, DOOR, HL + 0.035, DH / 2, 0),
    bx(0.045, 0.07, DW - 0.06, DOOR_DARK, HL + 0.04, 0.38, 0), bx(0.045, 0.07, DW - 0.06, DOOR_DARK, HL + 0.04, 1.22, 0),
    bx(0.045, 1.0, 0.08, DOOR_DARK, HL + 0.04, 0.8, 0.05, 0.6, 0, 0),
    bx(0.05, 0.08, 0.04, IRON, HL + 0.06, 0.85, DW / 2 - 0.05),
  ];
  if (!open) p.push(...leaf);
  else {
    p.push(bx(0.02, DH, DW, DARK, HL + 0.005, DH / 2, 0));
    p.push(...swingDoor(leaf, HL + 0.04, -DW / 2, -1.75));
    p.push(patch(0.3, 7, SPILL, HL + 0.62, 0.12, 0.034, 61, 1.3, 1), patch(0.12, 5, SPILL, HL + 0.35, 0.36, 0.036, 62));
    p.push(part(cyl(0.11, 0.09, 0.22, 6, 'top'), PIPE, HL + 0.6, 0.11, 0.45, PI / 2, 0.6, 0));
    p.push(bx(0.26, 0.3, 0.1, 0x6e2e1e, HL + 0.5, 0.06, -0.2, PI / 2, 0.3, 0));
  }

  // The hand pump by the door, standing off the wall: its block, the cast body, the spout, the
  // handle raised, a bucket.
  const px = 0.45, pz = HW + 0.34;
  p.push(bx(0.3, 0.12, 0.3, CONC, px, 0.06, pz));
  p.push(part(cyl(0.06, 0.07, 0.85, 5, 'none'), IRON, px, 0.54, pz), part(cyl(0.08, 0.08, 0.1, 5, 'top'), IRON, px, 1.0, pz));
  p.push(tube([px, 0.8, pz], [px + 0.04, 0.77, pz + 0.2], 0.03, IRON, 4));
  p.push(tube([px, 1.02, pz], [px - 0.32, 1.36, pz - 0.02], 0.025, IRON, 4));
  p.push(part(cyl(0.11, 0.08, 0.2, 6, 'none'), PIPE, px + 0.05, 0.1, pz + 0.24));
  p.push(part(new THREE.CircleGeometry(0.105, 6).rotateX(-PI / 2), RUST, px + 0.05, 0.19, pz + 0.24));

  // The main out of the back wall: a flange, the valve on its stem with the wheel up where a
  // hand finds it, along the ground and down into it towards the tower.
  const py = 0.22, end = -HL - 0.85, vx = -HL - 0.3;
  p.push(part(cyl(0.1, 0.1, 0.04, 6, 'none'), IRON, -HL - 0.02, py, 0, 0, 0, PI / 2));
  p.push(tube([-HL, py, 0], [end + 0.12, py, 0], 0.065, PIPE, 6));
  p.push(tube([end + 0.12, py, 0], [end, 0.0, 0], 0.065, PIPE, 6));
  p.push(part(cyl(0.11, 0.11, 0.16, 6, 'none'), IRON, vx, py, 0, 0, 0, PI / 2));
  p.push(tube([vx, py, 0], [vx, py + 0.42, 0], 0.02, IRON, 3));
  const wheel = new THREE.TorusGeometry(0.15, 0.022, 3, 8);
  wheel.rotateX(PI / 2);
  p.push(part(wheel, RUST, vx, py + 0.43, 0));
  p.push(tube([vx - 0.14, py + 0.43, 0], [vx + 0.14, py + 0.43, 0], 0.014, RUST, 3));
  p.push(patch(0.22, 6, DAMP, end + 0.02, 0, 0.03, 27), patch(0.16, 5, MUD, end, 0.02, 0.034, 28));
  // A few weeds against the walls.
  for (const [x, z, c] of [[-HL - 0.08, HW - 0.05, WEED], [-HL + 0.15, -HW - 0.08, WEED_DRY], [HL - 0.2, -HW - 0.09, WEED], [-0.8, 0.22, WEED_DRY]]) p.push(tuft(c, x, z));
  return p;
}
