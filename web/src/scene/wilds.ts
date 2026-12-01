import * as THREE from 'three/webgpu';
import { SiteKind, Tile } from '../protocol';
import { blend, darker, lighter, PAL } from './palette';
import { box, cyl, dodeca, merge, part, type Part } from './util';

// ---- The wilds: the far rim of the map, wild country the forest is taking back ----
//
// Three sites (internal/game, the sim's side), each a prop `(open) => Part[]` that loot.ts
// draws by its kind, facing +x, standing on y = 0 and centred on the site's spot:
// - 34 SiteCabin, lootable, a quick search: a hunter's log cabin deep in the forest. Solid as a
//   box of 1.4 x 1.1 tiles half-length by half-width (the convention of wreckHalf in
//   internal/game/wreck.go), so 2.8 by 2.2 tiles: built in metres at the survivors' 0.85 units
//   a metre (loot.ts MAN), so 3.3 by 2.6 m, porch and all. A one-room trapper's cabin, the
//   porch under the gable at its front (+x), the chimney at its back (-x).
// - 35 SiteLookout, scenery: a ranger's fire lookout. Solid as 0.7 x 0.7 tiles (half), its four
//   legs on that square. Built in tiles (scale 1, as the windmill and the church are): the cab's
//   floor 5.4 tiles up and the roof's peak 7.6, well over the trees (2.6 to 3.6) and under the
//   windmill's sail tips (10.3) and the church's spire (11.4) (default).
// - 36 SiteDigger, scenery: an abandoned tracked excavator in the quarry. Solid as 1.3 x 0.6
//   tiles (half): a vehicle, so built in metres at the wrecks' 0.55 units a metre (loot.ts VEH),
//   tracks 4.6 m by 2.2 m. Its boom reaches forward to a bucket resting on a rock pile about
//   2.2 tiles past the spot, and the thrown track lies flat beside it, both only looks.
//
// And the set dressing round them, for wasteland.ts (which places it, as it does all its kinds):
// the forest's (a log pile, a chopping block, an empty game rack, a canoe on trestles, a cold
// fire ring, a food cache on stilts, a hunter's raised blind, a fallen dead tree, mossy
// boulders, a deer's bones, a trail post, a tent fallen in under leaves) and the quarry's (cut
// stone stacked and scattered, a crusher with its conveyor, a tipped mine cart on a few metres
// of rail, a dynamite shed, spoil heaps, a rusted winch). wildKinds() builds them; cabinSite,
// lookoutSite and quarrySite lay them round a site through the Dresser wasteland.ts gives.

const PI = Math.PI;

function hash(i: number, s: number): number {
  let h = Math.imul(i * 374761393 + s * 668265263, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---- Colours ----

// Logs gone silver-brown with weather, the chinking between them a pale clay, cut ends paler.
const LOG = 0x6c5a40, LOG_DARK = darker(LOG, 0.72), LOG_END = 0x9a8660, CHINK = 0x857456;
const BOARD = blend(PAL.wood, PAL.stone, 0.42), BOARD_DARK = darker(BOARD, 0.7);
const SHINGLE = blend(PAL.woodDark, PAL.stone, 0.45), SHINGLE_DARK = darker(SHINGLE, 0.7);
const MOSS = 0x434c26, MOSS_LIT = 0x525a2c, MOSS_DARK = 0x343c1e;
const FIELD = [0x4e4a3c, 0x5c5646, PAL.stoneDark, 0x655d4a, 0x6e6852];
const BONE = 0xb4aa86, BONE_DARK = 0x948a6a;
const HIDE = 0x8c6c46, HIDE_DARK = 0x6a5034;
const INK = PAL.inkWarm, IRON = PAL.steelDark, RUST = PAL.rust, RUST_DARK = darker(PAL.rust, 0.65);
const GLASS = 0x34403e, GLASS_LIT = 0x5a6862;
const ASH = 0x58544c, CHAR = 0x241f18, LEAF = 0x6a4a22, LEAF_OLIVE = 0x5a5628;
// The digger's construction yellow, faded and dusty but still the brightest thing out there.
const YEL = blend(PAL.hardHat, 0xa89a74, 0.32), YEL_DARK = darker(YEL, 0.68), YEL_FADE = blend(YEL, 0xb4aa86, 0.3);
const TRACK = 0x2e2a24, TRACK_LIT = 0x4a443a, DUST = 0x8c8064;
// Quarry stone: cut faces a pale grey-ochre, weathered faces darker.
const QSTONE = 0x6e6754, QSTONE_DARK = 0x524c3e, QSTONE_PALE = 0x7c745e, GRAVEL = 0x4e483a, SPOIL = 0x4a4232, SPOIL_DARK = 0x3c3528;

// ---- Building blocks ----

const bx = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => part(box(w, h, d), c, x, y, z, rx, ry, rz);
const cy = (r: number, h: number, c: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, seg = 6, r2 = r) => part(cyl(r, r2, h, seg), c, x, y, z, rx, ry, rz);
const lump = (r: number, c: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0) => part(dodeca(r), c, x, y, z, 0, ry, 0, sx, sy, sz);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// A square bar from a to b, t thick (t2 across).
function rod(a: number[], b: number[], t: number, c: number, t2 = t): Part {
  const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
  const g = box(len, t, t2);
  g.applyMatrix4(new THREE.Matrix4().compose(V((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), d.normalize()), V(1, 1, 1)));
  return { geo: g, color: c };
}
// A round pole from a to b.
function pole(a: number[], b: number[], r: number, c: number, seg = 5, r2 = r): Part {
  const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.CylinderGeometry(r2, r, d.length(), seg, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return { geo: g, color: c };
}
// Parts built round their own origin, moved as one.
function moved(ps: Part[], x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): Part[] {
  const m = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1));
  for (const p of ps) p.geo.applyMatrix4(m);
  return ps;
}
// Parts turned about a pivot (a door on its hinge).
function swing(ps: Part[], px: number, py: number, pz: number, rx: number, ry: number, rz: number): Part[] {
  const m = new THREE.Matrix4().makeTranslation(px, py, pz)
    .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)))
    .multiply(new THREE.Matrix4().makeTranslation(-px, -py, -pz));
  for (const p of ps) p.geo.applyMatrix4(m);
  return ps;
}
// A side-on outline, (x, y) pairs, pushed out w across z about the middle.
function slab(pts: number[], w: number, c: number, z = 0): Part {
  const s = new THREE.Shape();
  s.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) s.lineTo(pts[i], pts[i + 1]);
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 1 });
  g.deleteAttribute('uv');
  g.translate(0, 0, z - w / 2);
  return { geo: g, color: c };
}
// A flat patch on the ground.
function spot(r: number, c: number, x: number, y: number, z: number, sx = 1, sz = 1, seg = 7, ry = 0): Part {
  const g = new THREE.CircleGeometry(r, seg);
  g.rotateX(-PI / 2);
  return part(g, c, x, y, z, 0, ry, 0, sx, 1, sz);
}
// A log lying along x: a six-sided prism, its cut ends paler.
function log(len: number, r: number, x: number, y: number, z: number, ry = 0, c = LOG, end = LOG_END): Part[] {
  const ps = [part(new THREE.CylinderGeometry(r, r, len, 5, 1, true), c, 0, 0, 0, 0, 0, PI / 2)];
  for (const s of [1, -1]) ps.push(part(new THREE.CircleGeometry(r, 5), end, s * len / 2, 0, 0, 0, s * PI / 2, 0));
  return moved(ps, x, y, z, ry);
}

// ==== The hunter's cabin (34), in metres ====

// The walls' box: from the chimney's end (-x) to the porch's (+x), and either side.
const CX0 = -1.38, CX1 = 0.82, CZ = 1.18, EAVE = 1.78, RIDGE = 2.82, COURSE = 0.235;
// The roof's pitch and how far it runs: over the porch to the front, a little past the back.
const PITCH = Math.atan((RIDGE - EAVE) / CZ), RX0 = -1.62, RX1 = 1.72;
// The porch's floor.
const PORCH_Y = 0.26;

// A point on the roof's +z or -z face, t down the slope from the ridge.
const onRoof = (t: number, side: number, out = 0.05): [number, number] => [side * (t * Math.cos(PITCH) + out * Math.sin(PITCH)), RIDGE - t * Math.sin(PITCH) + out * Math.cos(PITCH)];

export function cabinProp(open: boolean): Part[] {
  const p: Part[] = [];
  const L = CX1 - CX0, mx = (CX0 + CX1) / 2;
  // Trodden ground and leaf litter under it all.
  p.push(spot(1.9, darker(PAL.groundDark, 0.9), 0, 0.006, 0, 1.15, 1, 9));
  // The chinking: a clay core the logs lie on, so the gaps between them show pale.
  p.push(bx(L - 0.06, EAVE - 0.05, 2 * CZ - 0.06, CHINK, mx, (EAVE - 0.05) / 2, 0));
  // The log courses, the sides' and the ends' a half course apart, notched at the corners with
  // their ends standing out past them. Each log a diamond-set beam, so it has a lit top and a
  // shaded underside at any turn; the lowest course darker with damp.
  for (let i = 0; i < 7; i++) {
    const y = 0.12 + i * COURSE, c = i === 0 ? LOG_DARK : i % 3 === 1 ? lighter(LOG, 0.06) : LOG;
    for (const s of [1, -1]) {
      p.push(bx(L + 0.36, 0.17, 0.17, c, mx + (i % 2 ? 0.02 : -0.02), y, s * CZ, PI / 4, 0, 0));
      // The ends', a half course up (the top one short: the gable sits on it).
      if (i < 7) {
        const ye = y + COURSE / 2;
        if (ye < EAVE) p.push(bx(0.17, 0.17, 2 * CZ + 0.36, c, s > 0 ? CX1 : CX0, ye, (i % 2 ? -0.02 : 0.02), 0, 0, PI / 4));
      }
    }
  }
  // The logs' cut ends at the two front corners, pale where they stand out.
  for (let i = 0; i < 7; i++) for (const s of [1, -1]) {
    p.push(part(new THREE.PlaneGeometry(0.12, 0.12), LOG_END, CX1 + 0.18 + 0.006, 0.12 + i * COURSE, s * CZ, PI / 4, PI / 2, 0));
  }
  // The gables, boarded, on the top course.
  for (const [x, f] of [[CX1, 1], [CX0, -1]]) {
    const g = slab([-CZ - 0.06, EAVE - 0.02, CZ + 0.06, EAVE - 0.02, 0, RIDGE - 0.04], 0.06, BOARD);
    g.geo.rotateY(PI / 2);
    g.geo.translate(x + f * 0.02, 0, 0);
    p.push(g);
    // Battens over the boards' joints.
    for (const z of [-0.55, 0, 0.55]) {
      const top = RIDGE - 0.08 - Math.abs(z) * Math.tan(PITCH);
      p.push(bx(0.03, top - EAVE, 0.05, BOARD_DARK, x + f * 0.06, (top + EAVE) / 2, z));
    }
  }
  // The roof: two pitches of shingle over the porch, a ridge board, the shingles' courses as
  // steps, holes where they blew off, moss thick on them.
  for (const s of [1, -1]) {
    const run = CZ / Math.cos(PITCH) + 0.36, t0 = 0.0;
    const [z, y] = onRoof(t0 + run / 2, s, 0.04);
    p.push(bx(RX1 - RX0, 0.07, run, SHINGLE, (RX0 + RX1) / 2, y, z, s * PITCH, 0, 0));
    for (const t of [0.42, 0.84, 1.26]) {
      const [cz, cy2] = onRoof(t, s, 0.085);
      p.push(bx(RX1 - RX0 + 0.02, 0.03, 0.06, SHINGLE_DARK, (RX0 + RX1) / 2, cy2, cz, s * PITCH, 0, 0));
    }
    // The eaves' fascia, darker.
    const [ez, ey] = onRoof(run, s, 0.02);
    p.push(bx(RX1 - RX0 + 0.04, 0.1, 0.05, SHINGLE_DARK, (RX0 + RX1) / 2, ey - 0.03, ez));
    // Holes in the shingles, the laths across them.
    const holes = s > 0 ? [[-0.6, 0.65, 0.5], [1.1, 1.1, 0.35]] : [[0.3, 0.9, 0.45]];
    for (const [hx, ht, hw] of holes) {
      const [hz, hy] = onRoof(ht, s, 0.082);
      p.push(bx(hw, 0.012, 0.3, INK, hx, hy, hz, s * PITCH, 0, 0));
      const [lz, ly] = onRoof(ht + 0.04, s, 0.09);
      p.push(bx(hw + 0.08, 0.025, 0.04, BOARD, hx, ly, lz, s * PITCH, 0, 0));
    }
    // Moss: cushions thick low on the pitch and along the eaves, thinner up it.
    const moss = s > 0
      ? [[-1.2, 1.25, 0.45, 0], [-0.55, 1.35, 0.35, 1], [0.35, 1.2, 0.5, 2], [1.3, 1.3, 0.3, 0], [-0.2, 0.75, 0.3, 1], [0.9, 0.55, 0.22, 2], [-1.35, 0.4, 0.25, 1]]
      : [[-0.9, 1.2, 0.5, 0], [0.6, 1.3, 0.45, 1], [-0.2, 0.6, 0.3, 2], [1.3, 0.9, 0.3, 0]];
    // Flat cushions lying on the shingles, a few cut patches each, so they read as moss grown
    // over the roof rather than leaves stuck to it.
    moss.forEach(([mx2, mt, mr, k], i) => {
      for (let j = 0; j < (mr > 0.4 ? 2 : 1); j++) {
        const [mz, my] = onRoof(mt + (j ? 0.12 : 0), s, 0.075 + j * 0.008);
        const g = box(mr * (j ? 1.1 : 1.6), 0.03, mr * (j ? 0.5 : 0.8));
        g.rotateY((hash(i, j + 3) - 0.5) * 0.5);
        g.rotateX(s * PITCH);
        p.push(part(g, j ? [MOSS_DARK, MOSS, MOSS_LIT][k] : [MOSS, MOSS_LIT, MOSS_DARK][k], mx2 + (j ? mr * 0.4 : 0), my, mz));
      }
    });
  }
  p.push(bx(RX1 - RX0 + 0.04, 0.1, 0.12, SHINGLE_DARK, (RX0 + RX1) / 2, RIDGE + 0.08, 0));
  p.push(bx(0.5, 0.06, 0.16, MOSS_LIT, -0.4, RIDGE + 0.15, 0, 0, 0.1, 0));

  // The fieldstone chimney at the back, outside the end wall: a broad base, the flue stepping
  // in, its stones each a shade of their own, sooted at the top.
  const chx = CX0 - 0.26;
  for (let i = 0; i < 14; i++) {
    const y0 = i * 0.235, base = y0 < 1.3, w = base ? 0.56 : 0.4, d = base ? 0.74 : 0.46;
    const j = (hash(i, 3) - 0.5) * 0.04, c = y0 > 2.9 ? darker(FIELD[i % 5], 0.55) : FIELD[(i * 3) % 5];
    p.push(bx(w + j, 0.24, d - j, c, chx - (base ? 0.06 : 0) + j, y0 + 0.12, (hash(i, 4) - 0.5) * 0.03));
    // A stone or two proud of the face, the mortar between them.
    if (i % 2 === 0) p.push(bx(0.06, 0.12, 0.2, FIELD[(i + 2) % 5], chx - w / 2 - (base ? 0.06 : 0) - 0.02, y0 + 0.12, (hash(i, 5) - 0.5) * 0.3));
  }
  p.push(bx(0.62, 0.08, 0.86, FIELD[3], chx - 0.06, 1.33, 0));
  p.push(bx(0.5, 0.07, 0.56, FIELD[2], chx, 3.32, 0));
  p.push(bx(0.24, 0.02, 0.28, INK, chx, 3.36, 0));
  // Moss and damp up the chimney's foot.
  p.push(bx(0.2, 0.4, 0.5, MOSS, chx - 0.28, 0.2, 0.22), bx(0.18, 0.28, 0.4, MOSS_DARK, chx - 0.3, 0.14, -0.3));

  // The porch under the gable's overhang: a plank floor on log sills, a step, two posts, a rail.
  const PX0 = CX1 + 0.1, PX1 = 1.66;
  p.push(bx(PX1 - PX0, 0.2, 0.16, LOG_DARK, (PX0 + PX1) / 2, 0.1, CZ - 0.1), bx(PX1 - PX0, 0.2, 0.16, LOG_DARK, (PX0 + PX1) / 2, 0.1, -CZ + 0.1));
  for (let k = 0; k < 4; k++) {
    const x = PX0 + 0.11 + k * 0.205;
    p.push(bx(0.19, 0.05, 2 * CZ + (k === 3 ? -0.3 : 0.06), k % 2 ? BOARD : lighter(BOARD, 0.06), x, PORCH_Y - 0.025, k === 3 ? 0.12 : 0, 0, (k - 1.5) * 0.01, 0));
  }
  p.push(bx(0.3, 0.13, 0.7, BOARD_DARK, PX1 + 0.12, 0.065, 0.3));
  for (const s of [1, -1]) {
    const pz = s * (CZ - 0.06), top = RIDGE - (CZ - 0.06) * Math.tan(PITCH) - 0.05;
    p.push(bx(0.13, top - PORCH_Y, 0.13, LOG, PX1 - 0.08, (top + PORCH_Y) / 2, pz));
    p.push(rod([PX1 - 0.08, top - 0.35, pz], [PX1 - 0.45, top - 0.05, pz], 0.07, LOG_DARK));
  }
  p.push(rod([PX0, 0.82, CZ - 0.06], [PX1 - 0.08, 0.82, CZ - 0.06], 0.08, LOG, 0.08));
  p.push(rod([PX0 + 0.2, PORCH_Y, CZ - 0.06], [PX0 + 0.2, 0.82, CZ - 0.06], 0.06, LOG_DARK));
  // A broken rail on the other side, hanging from its post.
  p.push(rod([PX1 - 0.08, 0.8, -CZ + 0.06], [PX0 + 0.3, 0.35, -CZ + 0.08], 0.07, LOG_DARK, 0.07));

  // The door in the front wall, under antlers: a dark frame, three planks on two ledges.
  // Shut and barred across with a plank in iron hooks until searched; then flung open on the
  // porch, the bar dropped, the doorway dark.
  const DW = 0.78, DH = 1.62, dz = -0.18;
  p.push(bx(0.08, DH + 0.1, DW + 0.18, LOG_DARK, CX1 + 0.08, PORCH_Y + (DH + 0.1) / 2 - 0.02, dz));
  p.push(bx(0.06, DH, DW, INK, CX1 + 0.1, PORCH_Y + DH / 2, dz));
  const door: Part[] = [];
  for (let k = 0; k < 3; k++) door.push(bx(0.05, DH - 0.04 - (k === 1 ? 0 : 0.03), DW / 3 - 0.02, k === 1 ? BOARD : lighter(BOARD, 0.08), CX1 + 0.14, PORCH_Y + DH / 2 - 0.02, dz - DW / 3 + k * DW / 3));
  door.push(bx(0.04, 0.1, DW - 0.04, BOARD_DARK, CX1 + 0.17, PORCH_Y + 0.35, dz), bx(0.04, 0.1, DW - 0.04, BOARD_DARK, CX1 + 0.17, PORCH_Y + DH - 0.3, dz));
  door.push(bx(0.04, 0.06, 0.06, IRON, CX1 + 0.18, PORCH_Y + 0.9, dz + DW / 2 - 0.1));
  if (!open) {
    p.push(...door);
    // The bar: a rough plank across the door in two hooks, the wall's iron.
    p.push(bx(0.07, 0.14, DW + 0.5, lighter(BOARD, 0.12), CX1 + 0.24, PORCH_Y + 0.92, dz, 0.05, 0, 0));
    p.push(bx(0.08, 0.16, 0.05, IRON, CX1 + 0.2, PORCH_Y + 0.9, dz + DW / 2 + 0.16), bx(0.08, 0.16, 0.05, IRON, CX1 + 0.2, PORCH_Y + 0.9, dz - DW / 2 - 0.16));
  } else {
    // Hinged on its -z edge, swung out onto the porch.
    p.push(...swing(door, CX1 + 0.14, 0, dz - DW / 2, 0, 1.75, 0));
    p.push(bx(0.08, 0.16, 0.05, IRON, CX1 + 0.2, PORCH_Y + 0.9, dz + DW / 2 + 0.16));
    // The bar thrown down on the porch boards.
    p.push(bx(DW + 0.5, 0.05, 0.14, lighter(BOARD, 0.12), CX1 + 0.62, PORCH_Y + 0.025, 0.55, 0, 0.5, 0));
  }
  // Antlers over the door: a pale skull plate on the gable and the spread of the rack, tines up.
  const ay = PORCH_Y + DH + 0.28, ax = CX1 + 0.12;
  p.push(bx(0.08, 0.16, 0.12, BONE, ax, ay, dz));
  for (const s of [1, -1]) {
    const b = [ax + 0.03, ay + 0.05, dz + s * 0.05], m = [ax + 0.1, ay + 0.2, dz + s * 0.3], t = [ax + 0.06, ay + 0.42, dz + s * 0.38];
    p.push(rod(b, m, 0.04, BONE), rod(m, t, 0.035, BONE_DARK));
    p.push(rod([ax + 0.09, ay + 0.15, dz + s * 0.2], [ax + 0.1, ay + 0.34, dz + s * 0.17], 0.03, BONE));
    p.push(rod([ax + 0.09, ay + 0.24, dz + s * 0.33], [ax + 0.12, ay + 0.4, dz + s * 0.27], 0.028, BONE_DARK));
  }

  // A window in each side wall: a frame, shutters of boards with a Z brace, shut until searched;
  // then the dark of the room, one shutter swung back and the other hanging from one hinge.
  for (const s of [1, -1]) {
    const wx = -0.35, wy = 1.12, wz = s * (CZ + 0.1);
    p.push(bx(0.72, 0.64, 0.05, LOG_DARK, wx, wy, s * (CZ + 0.08)));
    p.push(bx(0.6, 0.52, 0.04, INK, wx, wy, s * (CZ + 0.1)));
    const shutter = (sx: number): Part[] => [
      bx(0.29, 0.5, 0.04, sx > 0 ? BOARD : lighter(BOARD, 0.07), wx + sx * 0.15, wy, wz + s * 0.03),
      bx(0.27, 0.05, 0.03, BOARD_DARK, wx + sx * 0.15, wy + 0.16, wz + s * 0.06), bx(0.27, 0.05, 0.03, BOARD_DARK, wx + sx * 0.15, wy - 0.16, wz + s * 0.06),
      bx(0.36, 0.045, 0.03, BOARD_DARK, wx + sx * 0.15, wy, wz + s * 0.06, 0, 0, sx * 0.95),
    ];
    if (!open) p.push(...shutter(1), ...shutter(-1));
    else {
      p.push(...swing(shutter(1), wx + 0.3, wy, wz, 0, -s * 2.6, 0));
      // The other off its top hinge, hanging by the bottom one, tipped out and down.
      p.push(...swing(shutter(-1), wx - 0.3, wy - 0.24, wz, s * 0.5, s * 0.4, 1.25));
    }
  }

  // Damp and moss up the walls' foot, grass grown against them.
  for (const [x, z, sx] of [[-1.0, 1.25, 1.2], [0.3, 1.24, 0.8], [-0.4, -1.25, 1.3], [0.6, -1.24, 0.7], [-1.42, 0.7, 0.7]]) {
    p.push(bx(0.5 * sx, 0.22, 0.14, MOSS_DARK, x, 0.1, z, 0, 0, 0.08));
  }
  for (const [x, z] of [[-0.7, 1.32], [0.55, 1.33], [-1.2, -1.32], [0.2, -1.33]]) p.push(bx(0.24, 0.2, 0.12, LEAF_OLIVE, x, 0.09, z, 0, 0.4, 0.1));

  // A hide stretched on a pole frame, leaned against the side wall towards the back: four
  // poles lashed in a square, the hide laced into it, pale and stained.
  const hide: Part[] = [];
  const HS = 0.55;
  for (const [a, b] of [[[-HS, -HS], [HS, -HS]], [[HS, -HS], [HS, HS]], [[HS, HS], [-HS, HS]], [[-HS, HS], [-HS, -HS]]]) {
    hide.push(pole([a[0] * 1.18, a[1] + 0.0, 0], [b[0] * 1.18, b[1], 0], 0.025, LOG_DARK, 4));
  }
  const skin = new THREE.CircleGeometry(0.46, 7);
  skin.scale(1.2, 1, 1);
  hide.push(part(skin, HIDE, 0, 0, 0.01, 0, 0, 0.2));
  hide.push(part(new THREE.CircleGeometry(0.2, 5), HIDE_DARK, 0.1, -0.08, 0.016, 0, 0, 0.6, 1.3, 0.9));
  for (const [x, y] of [[-0.6, 0.2], [0.62, -0.1], [0.1, 0.55], [-0.1, -0.53], [0.55, 0.38]]) hide.push(rod([x * 0.75, y * 0.75, 0.01], [x, y, 0.01], 0.012, LOG_END));
  p.push(...moved(hide, -0.85, 0.62, CZ + 0.24, 0, -0.22, 0));

  // Searched: the trunk dragged out onto the porch, its lid thrown back and emptied, what was
  // in it strewn on the boards.
  if (open) {
    const tr: Part[] = [
      bx(0.7, 0.36, 0.42, 0x5a4026, 0, 0.18, 0),
      bx(0.72, 0.05, 0.44, IRON, 0, 0.05, 0), bx(0.72, 0.05, 0.44, IRON, 0, 0.31, 0),
      bx(0.05, 0.37, 0.43, 0x8c6a30, 0.25, 0.185, 0), bx(0.05, 0.37, 0.43, 0x8c6a30, -0.25, 0.185, 0),
      bx(0.64, 0.02, 0.36, INK, 0, 0.355, 0),
      ...swing([bx(0.7, 0.08, 0.42, 0x664a2c, 0, 0.4, 0), bx(0.72, 0.04, 0.05, IRON, 0, 0.42, 0.2)], 0, 0.36, -0.21, -1.9, 0, 0),
    ];
    p.push(...moved(tr, 1.25, PORCH_Y, -0.65, 0.25));
    p.push(bx(0.4, 0.03, 0.3, PAL.plaid, 1.15, PORCH_Y + 0.015, -0.1, 0, 0.6, 0), bx(0.3, 0.02, 0.22, PAL.canvas, 1.45, PORCH_Y + 0.01, 0.15, 0, -0.3, 0));
  }

  // The rocking chair on the porch, turned to look out: rockers, a slatted seat and back, arms.
  const chair: Part[] = [];
  for (const s of [1, -1]) {
    const arc = new THREE.TorusGeometry(0.9, 0.022, 3, 6, 0.75);
    arc.rotateZ(-PI / 2 - 0.375);
    chair.push(part(arc, BOARD_DARK, 0, 0.92, s * 0.2));
    chair.push(rod([0.16, 0.05, s * 0.2], [0.18, 0.42, s * 0.2], 0.04, BOARD_DARK), rod([-0.18, 0.05, s * 0.2], [-0.2, 0.42, s * 0.2], 0.04, BOARD_DARK));
    chair.push(rod([-0.22, 0.42, s * 0.2], [-0.34, 1.02, s * 0.2], 0.045, BOARD));
    chair.push(rod([-0.24, 0.62, s * 0.21], [0.18, 0.62, s * 0.21], 0.04, BOARD));
    chair.push(rod([0.16, 0.42, s * 0.21], [0.16, 0.62, s * 0.21], 0.035, BOARD_DARK));
  }
  chair.push(bx(0.42, 0.04, 0.42, BOARD, -0.02, 0.43, 0));
  for (const z of [-0.12, 0, 0.12]) chair.push(rod([-0.24, 0.47, z], [-0.33, 0.95, z], 0.035, z ? BOARD : lighter(BOARD, 0.1), 0.06));
  chair.push(rod([-0.34, 0.98, -0.22], [-0.34, 0.98, 0.22], 0.05, BOARD_DARK));
  p.push(...moved(chair, 1.2, PORCH_Y, open ? 0.62 : 0.55, open ? 0.9 : -0.35));

  // A lantern on a nail by the door, a rusted bucket at the porch's corner.
  p.push(cy(0.05, 0.14, RUST_DARK, CX1 + 0.16, PORCH_Y + 1.5, 0.48, 0, 0, 0, 5), bx(0.06, 0.06, 0.06, 0x7a6a3a, CX1 + 0.16, PORCH_Y + 1.48, 0.48));
  p.push(cy(0.12, 0.24, RUST, PX1 - 0.15, PORCH_Y + 0.12, -CZ + 0.3, 0, 0, 0, 6, 0.1));
  return p;
}

// ==== The fire lookout (35), in tiles ====

// The legs' feet and tops (half the square), the cab's floor, the flights' levels.
const LK_FOOT = 0.62, LK_TOP = 0.42, LK_DECK = 5.4, LK_LEVELS = [0.18, 1.5, 2.8, 4.1, LK_DECK - 0.06];
const lkHalf = (y: number) => LK_FOOT - (LK_FOOT - LK_TOP) * y / LK_DECK;
const TIMBER = blend(PAL.wood, PAL.stone, 0.4), TIMBER_DARK = darker(TIMBER, 0.68), TIMBER_LIT = lighter(TIMBER, 0.14);

export function lookoutProp(_open: boolean): Part[] {
  const p: Part[] = [];
  // Concrete footings, and the legs on them leaning in.
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    p.push(bx(0.3, 0.2, 0.3, PAL.concrete, sx * LK_FOOT, 0.1, sz * LK_FOOT));
    p.push(rod([sx * LK_FOOT, 0.15, sz * LK_FOOT], [sx * LK_TOP, LK_DECK, sz * LK_TOP], 0.13, sx > 0 ? TIMBER : TIMBER_DARK, 0.13));
  }
  // At each level a girt round all four faces; between levels a cross brace on each face, one
  // brace snapped and hanging on the far side.
  LK_LEVELS.forEach((y, k) => {
    const h = lkHalf(y);
    for (const [a, b] of [[[h, h], [h, -h]], [[h, -h], [-h, -h]], [[-h, -h], [-h, h]], [[-h, h], [h, h]]]) {
      p.push(rod([a[0], y, a[1]], [b[0], y, b[1]], 0.08, k === 0 ? TIMBER_DARK : TIMBER, 0.08));
    }
    if (k === LK_LEVELS.length - 1) return;
    const y1 = LK_LEVELS[k + 1], h1 = lkHalf(y1);
    for (let f = 0; f < 4; f++) {
      const ca = Math.cos(f * PI / 2), sa = Math.sin(f * PI / 2);
      // A face's corners at the two levels, in its own across coordinate.
      const pt = (hh: number, across: number, yy: number) => [ca * hh - sa * across, yy, sa * hh + ca * across];
      const c = f === 0 || f === 1 ? TIMBER_LIT : TIMBER_DARK;
      if (f === 2 && k === 1) {
        p.push(rod(pt(h, -h, y), pt((h + h1) / 2, 0, (y + y1) / 2), 0.05, c));
        p.push(rod(pt(h1, -h1, y1), pt(h1 - 0.05, -h1 + 0.25, y1 - 0.75), 0.05, c));
      } else p.push(rod(pt(h, -h, y), pt(h1, h1, y1), 0.05, c));
      p.push(rod(pt(h, h, y), pt(h1, -h1, y1), 0.05, c));
    }
  });
  // The zigzag stair up the inside: a flight between each level and the next, turning at a
  // landing each time, a handrail up the open side.
  for (let k = 0; k < LK_LEVELS.length - 1; k++) {
    const y0 = LK_LEVELS[k] + 0.04, y1 = LK_LEVELS[k + 1] + 0.04, h0 = lkHalf(y0) - 0.12, h1 = lkHalf(y1) - 0.12;
    const dir = k % 2 ? -1 : 1, z0 = dir * 0.12;
    const a = [-dir * h0, y0, z0], b = [dir * (h1 - 0.25), y1, z0];
    p.push(rod(a, b, 0.05, TIMBER_DARK, 0.3));
    // Treads as steps along it.
    for (let t = 0.2; t < 0.95; t += 0.28) p.push(bx(0.06, 0.03, 0.32, TIMBER_LIT, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + 0.035, z0));
    p.push(rod([a[0], a[1] + 0.5, z0 + dir * 0.17], [b[0], b[1] + 0.5, z0 + dir * 0.17], 0.03, TIMBER));
    // The landing it arrives at.
    if (k < LK_LEVELS.length - 2) p.push(bx(0.4, 0.05, 0.62, TIMBER, dir * (h1 - 0.12), y1 - 0.02, 0));
  }
  // The deck: joists out from the legs' tops, plank floor wider than the tower, a hatch where
  // the stair comes through.
  const D = 0.9, y = LK_DECK;
  for (const s of [1, -1]) p.push(rod([-D, y - 0.08, s * 0.4], [D, y - 0.08, s * 0.4], 0.1, TIMBER_DARK, 0.08), rod([s * 0.4, y - 0.18, -D], [s * 0.4, y - 0.18, D], 0.1, TIMBER_DARK, 0.08));
  // Knee braces under the deck's corners.
  for (const sx of [1, -1]) for (const sz of [1, -1]) p.push(rod([sx * LK_TOP, y - 0.9, sz * LK_TOP], [sx * 0.8, y - 0.1, sz * 0.8], 0.06, TIMBER_DARK));
  p.push(bx(2 * D, 0.07, 2 * D, TIMBER, 0, y + 0.035, 0));
  p.push(bx(2 * D + 0.04, 0.06, 0.08, TIMBER_DARK, 0, y + 0.02, D), bx(0.08, 0.06, 2 * D + 0.04, TIMBER_DARK, D, y + 0.02, 0));
  // The walkway's rail: posts and two rails round the deck's edge, a stretch of it gone.
  const R = D - 0.04;
  for (let i = -2; i <= 2; i += 2) for (const [px, pz] of [[i * R / 2, R], [i * R / 2, -R], [R, i * R / 2], [-R, i * R / 2]]) {
    if (Math.abs(i) === 2 && (px === -R || pz === -R)) continue;
    p.push(bx(0.06, 0.62, 0.06, TIMBER, px, y + 0.31, pz));
  }
  for (const ry of [0.6, 0.32]) {
    p.push(rod([-R, y + ry, R], [R, y + ry, R], 0.05, TIMBER_LIT), rod([R, y + ry, R], [R, y + ry, -R], 0.05, TIMBER));
    p.push(rod([R, y + ry, -R], [-R, y + ry, -R], 0.05, TIMBER_DARK));
    if (ry > 0.5) p.push(rod([-R, y + ry, -R], [-R, y + ry, 0.1], 0.05, TIMBER_DARK));
  }
  // The gone stretch: its rail hanging down off the deck's back corner.
  p.push(rod([-R, y + 0.32, 0.1], [-R - 0.1, y - 0.55, 0.45], 0.05, TIMBER_DARK));
  // The cab: a boarded lower wall, a band of glass in mullions, a header, all round; some panes
  // gone to the dark inside, some cracked pale.
  const C = 0.6, w0 = y + 0.07, g0 = w0 + 0.48, g1 = g0 + 0.58, top = g1 + 0.14;
  p.push(bx(2 * C - 0.1, g1 - w0, 2 * C - 0.1, 0x1e1c17, 0, (w0 + g1) / 2, 0));
  p.push(bx(2 * C, g0 - w0, 2 * C, TIMBER, 0, (w0 + g0) / 2, 0));
  p.push(bx(2 * C + 0.03, 0.06, 2 * C + 0.03, TIMBER_DARK, 0, g0, 0));
  p.push(bx(2 * C + 0.02, top - g1, 2 * C + 0.02, TIMBER, 0, (g1 + top) / 2, 0));
  // The panes: three a side; which are gone.
  const gone = new Set([1, 5, 6, 10]), cracked = new Set([3, 8]);
  for (let f = 0; f < 4; f++) {
    const a = f * PI / 2;
    for (let k = 0; k < 3; k++) {
      const along = (k - 1) * 0.4, n = f * 3 + k;
      const pane = (c: number, out: number, w = 0.36, h = 0.5, yy = (g0 + g1) / 2 + 0.01) => {
        const q = bx(0.02, h, w, c, 0, yy, along);
        q.geo.translate(C - 0.03 + out, 0, 0);
        q.geo.rotateY(-a);
        return q;
      };
      if (!gone.has(n)) p.push(pane(cracked.has(n) ? 0x7c8478 : k === 1 ? GLASS_LIT : GLASS, 0));
      else p.push(pane(GLASS_LIT, 0.0, 0.1, 0.12, g0 + 0.08));
      // The mullion after it.
      const m = bx(0.05, g1 - g0, 0.05, TIMBER_DARK, C, (g0 + g1) / 2, along + 0.2);
      m.geo.rotateY(-a);
      p.push(m);
    }
  }
  // The pyramid roof, overhanging, its tin weathered; a finial and a lightning rod.
  const roof = new THREE.ConeGeometry(0.98, 0.72, 4, 1);
  roof.rotateY(PI / 4);
  p.push(part(roof, 0x5c584a, 0, top + 0.36, 0));
  const eave = new THREE.CylinderGeometry(0.98, 0.98, 0.08, 4, 1, true);
  eave.rotateY(PI / 4);
  p.push(part(eave, 0x403c32, 0, top + 0.02, 0));
  for (const [x, z] of [[0.3, 0.32], [-0.2, 0.45]]) p.push(bx(0.24, 0.012, 0.16, RUST, x, top + 0.36 - 0.2, z, 0.72, 0, 0));
  p.push(bx(0.08, 0.14, 0.08, TIMBER_DARK, 0, top + 0.78, 0), rod([0, top + 0.8, 0], [0, top + 1.25, 0], 0.025, IRON));
  // A shutter blown off and lying at the tower's foot; brush grown round the footings.
  p.push(bx(0.5, 0.03, 0.38, TIMBER_DARK, 0.9, 0.02, 0.5, 0.05, 0.6, 0));
  for (const [x, z, s] of [[0.75, -0.45, 1], [-0.7, 0.75, 0.8], [-0.5, -0.8, 0.9], [0.55, 0.8, 0.7]]) p.push(lump(0.18 * s, s > 0.85 ? LEAF_OLIVE : MOSS_DARK, x, 0.1, z, 1.3, 0.8, 1));
  return p;
}

// ==== The digger (36), in metres ====

// Where the upper works turn on the tracks, and how far they are turned.
const SLEW = 0.22, HY = 1.02;

// The upper works, in their own frame (front +x), before they are turned.
function diggerHouse(): Part[] {
  const p: Part[] = [];
  // The deck plate, the engine house behind, the counterweight rounded at the back.
  p.push(bx(2.5, 0.14, 2.1, YEL_DARK, -0.1, HY + 0.07, 0));
  p.push(bx(1.25, 0.78, 2.0, YEL, -0.75, HY + 0.53, 0));
  p.push(bx(1.2, 0.05, 1.9, YEL_FADE, -0.75, HY + 0.94, 0));
  const cw = new THREE.CylinderGeometry(1.05, 1.05, 0.84, 10, 1, false, PI * 0.62, PI * 0.76);
  p.push(part(cw, YEL_DARK, -0.35, HY + 0.5, 0, 0, 0, 0, 1, 1, 1));
  // Louvres on the engine's side, the exhaust's rusted stack, a soot streak on the roof.
  for (let k = 0; k < 4; k++) p.push(bx(0.5, 0.04, 0.02, INK, -0.85, HY + 0.38 + k * 0.1, 1.005));
  p.push(cy(0.05, 0.42, RUST_DARK, -0.5, HY + 1.1, -0.55, 0, 0, 0.1, 5), bx(0.4, 0.012, 0.3, CHAR, -0.65, HY + 0.975, -0.45));
  // Rust and dirt: a run down the counterweight, the dark band low round the house, a dent.
  p.push(bx(0.02, 0.5, 0.18, RUST, -1.39, HY + 0.4, 0.4), bx(0.02, 0.35, 0.12, RUST_DARK, -1.39, HY + 0.32, -0.5));
  p.push(bx(1.27, 0.14, 2.02, darker(YEL, 0.55), -0.75, HY + 0.2, 0));
  // A faded stripe along the engine house, the maker's panel worn off to primer.
  p.push(bx(1.0, 0.07, 0.012, INK, -0.75, HY + 0.76, 1.006), bx(0.36, 0.2, 0.012, 0x8a6a4a, -0.95, HY + 0.56, 1.008));
  // The cab, front left: corner posts, the roof, its glass broken out to the dark inside.
  const cz = 0.58, cx0 = 0.05, cx1 = 1.05, ct = HY + 1.82;
  p.push(bx(cx1 - cx0 - 0.04, ct - HY - 0.2, 0.72, 0x1c1b16, (cx0 + cx1) / 2, (HY + 0.14 + ct) / 2, cz));
  for (const [x, z] of [[cx0, cz - 0.38], [cx0, cz + 0.38], [cx1, cz - 0.38], [cx1, cz + 0.38]]) p.push(bx(0.07, ct - HY - 0.14, 0.07, YEL_DARK, x, (HY + 0.14 + ct) / 2, z));
  p.push(bx(cx1 - cx0 + 0.14, 0.08, 0.86, YEL, (cx0 + cx1) / 2, ct + 0.04, cz));
  p.push(bx(cx1 - cx0 + 0.1, 0.03, 0.8, YEL_FADE, (cx0 + cx1) / 2, ct + 0.095, cz));
  // The lower panels, and the glass: the side door's pane cracked, the front gone but a shard,
  // the side's lower one gone.
  p.push(bx(cx1 - cx0, 0.4, 0.02, YEL, (cx0 + cx1) / 2, HY + 0.38, cz + 0.39), bx(0.02, 0.36, 0.74, YEL, cx1 + 0.01, HY + 0.36, cz));
  p.push(bx(0.6, 0.85, 0.015, 0x6c766e, (cx0 + cx1) / 2 - 0.1, HY + 1.12, cz + 0.392));
  p.push(rod([0.3, HY + 1.4, cz + 0.4], [0.55, HY + 0.9, cz + 0.4], 0.012, INK), rod([0.45, HY + 1.2, cz + 0.4], [0.75, HY + 1.25, cz + 0.4], 0.012, INK));
  p.push(bx(0.015, 0.3, 0.2, GLASS_LIT, cx1 + 0.015, HY + 1.5, cz + 0.22, 0.3, 0, 0));
  p.push(bx(0.04, 0.06, 0.6, YEL_DARK, cx1, HY + 0.6, cz), bx(0.04, 0.4, 0.04, YEL_DARK, cx1, HY + 1.15, cz - 0.1, 0.4, 0, 0));
  // The seat's back through the empty frame, a work light on the roof.
  p.push(bx(0.12, 0.5, 0.4, 0x3a2e24, cx0 + 0.25, HY + 0.85, cz));
  p.push(bx(0.12, 0.1, 0.16, PAL.steelDark, cx1 - 0.05, ct + 0.15, cz + 0.25), bx(0.03, 0.07, 0.1, 0x8a8470, cx1 + 0.02, ct + 0.15, cz + 0.25));
  // The boom's foot on the right of the cab, between two cheek plates.
  p.push(bx(0.6, 0.5, 0.06, YEL_DARK, 0.85, HY + 0.35, -0.02), bx(0.6, 0.5, 0.06, YEL_DARK, 0.85, HY + 0.35, -0.46));
  // Handrail along the engine house's top, a step at the cab.
  p.push(rod([-1.3, HY + 1.12, 0.9], [-0.25, HY + 1.12, 0.9], 0.03, YEL_DARK));
  p.push(bx(0.3, 0.04, 0.2, IRON, 0.5, HY - 0.12, 1.02));

  // The boom raised, the stick down, the bucket's teeth on the rock pile in front.
  const bz = -0.24, foot = [0.9, HY + 0.4, bz], knee = [2.3, HY + 2.35, bz], tip = [3.55, 0.95, bz];
  p.push(rod(foot, knee, 0.36, YEL, 0.3));
  p.push(rod([1.6, HY + 1.4, bz], knee, 0.4, YEL, 0.28));
  p.push(rod(knee, tip, 0.26, YEL_DARK, 0.24));
  p.push(rod([knee[0] - 0.08, knee[1] + 0.12, bz], [knee[0] + 0.3, knee[1] + 0.25, bz], 0.24, YEL_DARK, 0.2));
  // Rust down the boom's flanks, mud dried on the stick.
  p.push(rod([1.25, HY + 0.95, bz + 0.16], [1.9, HY + 1.85, bz + 0.16], 0.1, RUST, 0.01));
  p.push(rod([3.0, 1.6, bz + 0.13], [3.4, 1.15, bz + 0.13], 0.16, DUST, 0.01));
  // The rams: the boom's from the deck, the stick's along the boom's top, the bucket's on the
  // stick; chrome gone dull, their barrels darker.
  const ram = (a: number[], b: number[], r: number) => {
    const m = [a[0] + (b[0] - a[0]) * 0.55, a[1] + (b[1] - a[1]) * 0.55, a[2] + (b[2] - a[2]) * 0.55];
    return [pole(a, m, r, PAL.steelDark, 6), pole(m, b, r * 0.6, PAL.steelLit, 5)];
  };
  p.push(...ram([1.0, HY + 0.25, bz], [1.75, HY + 1.55, bz], 0.09));
  p.push(...ram([1.4, HY + 1.4, bz], [2.25, HY + 2.65, bz], 0.075));
  p.push(...ram([2.5, HY + 2.3, bz], [3.25, 1.5, bz], 0.06));
  // The bucket, toothed, its lip on the rocks.
  const bucket = slab([0, 0, 0.32, -0.12, 0.5, -0.5, 0.25, -0.62, -0.18, -0.48, -0.25, -0.1], 0.6, YEL_DARK, 0);
  p.push(...moved([bucket, bx(0.08, 0.06, 0.62, IRON, 0.32, -0.5, 0), ...[-0.22, -0.07, 0.08, 0.22].map((z) => bx(0.14, 0.05, 0.06, IRON, 0.32 + 0.06, -0.56, z, 0, 0, -0.5))], tip[0], tip[1], bz, 0, 0, -0.25));
  p.push(bx(0.4, 0.012, 0.3, RUST, tip[0] + 0.1, tip[1] - 0.2, bz + 0.31, 0, 0, 0.3));
  return p;
}

export function diggerProp(_open: boolean): Part[] {
  const p: Part[] = [];
  // The ground it sank into, oil under the engine.
  p.push(spot(2.0, darker(PAL.dirt, 0.9), 0.3, 0.006, 0, 1.6, 1.05, 9), spot(0.6, 0x2a2620, -0.8, 0.012, -0.2, 1.4, 1, 7));
  // The undercarriage: a carbody, the slewing ring on it.
  p.push(bx(1.4, 0.4, 1.2, YEL_DARK, 0, 0.62, 0));
  p.push(cy(0.62, 0.16, IRON, 0, 0.9, 0, 0, 0, 0, 10));
  const TL = 4.4, TW = 0.56, TZ = 0.82;
  // The intact track (-z): a belt round its frame, the shoes' grousers across its top and
  // ends, mud packed in it.
  const belt = slab([-TL / 2 + 0.25, 0.02, TL / 2 - 0.25, 0.02, TL / 2, 0.38, TL / 2 - 0.2, 0.72, -TL / 2 + 0.2, 0.72, -TL / 2, 0.38], TW, TRACK, -TZ);
  p.push(belt);
  for (let k = 0; k < 11; k++) p.push(bx(0.06, 0.04, TW + 0.02, TRACK_LIT, -TL / 2 + 0.3 + k * 0.38, 0.74, -TZ));
  p.push(bx(TL - 0.6, 0.3, 0.02, darker(TRACK, 0.8), 0, 0.37, -TZ - TW / 2 - 0.01));
  p.push(bx(TL - 0.7, 0.2, 0.02, YEL_DARK, 0, 0.42, -TZ - TW / 2 - 0.015), bx(1.6, 0.1, 0.022, DUST, -0.6, 0.3, -TZ - TW / 2 - 0.02));
  // The thrown track's side (+z): the bare frame, its rollers, the idler and the sprocket, the
  // belt off them and lying flat on the ground beside, one end rucked up against the frame.
  p.push(bx(TL - 0.8, 0.28, 0.3, YEL_DARK, 0, 0.44, TZ - 0.04));
  p.push(bx(TL - 0.9, 0.05, 0.32, YEL_FADE, 0, 0.6, TZ - 0.04));
  for (let k = 0; k < 5; k++) p.push(cy(0.12, 0.26, IRON, -1.3 + k * 0.65, 0.2, TZ, PI / 2, 0, 0, 6));
  p.push(cy(0.34, 0.3, RUST_DARK, TL / 2 - 0.32, 0.4, TZ, PI / 2, 0, 0, 8), cy(0.12, 0.32, RUST, TL / 2 - 0.32, 0.4, TZ, PI / 2, 0, 0, 6));
  p.push(cy(0.32, 0.3, IRON, -TL / 2 + 0.32, 0.42, TZ, PI / 2, 0, 0, 8));
  for (let k = 0; k < 8; k++) {
    const a = k * PI / 4;
    p.push(bx(0.08, 0.08, 0.31, RUST_DARK, -TL / 2 + 0.32 + Math.cos(a) * 0.34, 0.42 + Math.sin(a) * 0.34, TZ, 0, 0, a));
  }
  // The belt, flat in a long strip out from under the front, its shoes, the rucked end.
  const lay: Part[] = [bx(3.6, 0.06, TW, TRACK, 0, 0.03, 0)];
  for (let k = 0; k < 10; k++) lay.push(bx(0.07, 0.05, TW + 0.03, TRACK_LIT, -1.65 + k * 0.37, 0.07, 0));
  lay.push(rod([1.8, 0.03, 0], [2.15, 0.35, 0.05], 0.08, TRACK, TW), rod([2.15, 0.35, 0.05], [2.3, 0.15, 0.1], 0.08, TRACK, TW));
  lay.push(spot(0.3, MOSS, -0.9, 0.08, 0.1, 1.5, 0.8), lump(0.1, LEAF_OLIVE, 0.6, 0.07, 0.3, 1.6, 0.6, 1));
  p.push(...moved(lay, -0.3, 0, TZ + 0.62, 0.08));
  // The rock pile under the bucket, stone the colour of the quarry's.
  for (const [x, z, r, k] of [[3.4, -0.25, 0.42, 0], [3.85, 0.15, 0.32, 1], [3.1, 0.25, 0.28, 2], [3.75, -0.62, 0.3, 3], [3.4, -0.75, 0.22, 4], [4.15, -0.2, 0.24, 1], [3.0, -0.6, 0.2, 2]]) {
    p.push(lump(r, [QSTONE, QSTONE_DARK, GRAVEL, QSTONE_PALE, QSTONE_DARK][k], x, r * 0.55, z, 1.2, 0.8, 1, k * 1.3));
  }
  // Upper works, turned on the ring.
  const house = diggerHouse();
  const m = new THREE.Matrix4().makeRotationY(-SLEW);
  for (const q of house) q.geo.applyMatrix4(m);
  p.push(...house);
  return p;
}

// ==== The set dressing, for wasteland.ts, in metres ====

// The forest's: what the hunter, the rangers and the campers left, and the woods themselves.

function woodpile(): Part[] {
  // Split logs stacked between end stakes, a few fallen off, chips round the foot.
  const ps: Part[] = [spot(0.9, 0x4a3e2a, 0, 0.006, 0.1, 1.3, 0.8)];
  for (let row = 0; row < 3; row++) for (let k = 0; k < 6 - row; k++) {
    const z = (k - 2.5 + row / 2) * 0.2, y = 0.1 + row * 0.17;
    ps.push(...log(0.62 + hash(row * 7 + k, 1) * 0.08, 0.1, (hash(row * 7 + k, 2) - 0.5) * 0.06, y, z, 0, k % 3 === 1 ? LOG_DARK : LOG));
  }
  for (const s of [1, -1]) ps.push(pole([0, 0, s * 0.65], [0.03, 0.85, s * 0.68], 0.04, LOG_DARK, 4));
  ps.push(...log(0.6, 0.09, 0.55, 0.09, 0.5, 0.9), ...log(0.55, 0.08, -0.6, 0.08, -0.3, 1.9, LOG_DARK));
  ps.push(bx(0.8, 0.02, 1.45, 0x4e5034, -0.1, 0.8, 0, 0.12, 0, 0.1));
  return ps;
}

function chopBlock(): Part[] {
  // A round of trunk for a block, the axe left in it, split pieces and chips about.
  const ps: Part[] = [spot(0.55, 0x8a7650, 0, 0.006, 0, 1.2, 1)];
  ps.push(cy(0.24, 0.48, LOG, 0, 0.24, 0, 0, 0, 0, 7), part(new THREE.CircleGeometry(0.22, 7), LOG_END, 0, 0.482, 0, -PI / 2, 0, 0));
  ps.push(bx(0.1, 0.12, 0.04, PAL.steel, 0.06, 0.53, 0.02, 0, 0, 0.3), rod([0.08, 0.52, 0.02], [-0.48, 0.92, 0.02], 0.035, 0x7a6038));
  for (let k = 0; k < 4; k++) {
    const a = k * 1.7 + 0.4;
    ps.push(bx(0.35, 0.08, 0.1, k % 2 ? LOG_END : LOG, Math.cos(a) * 0.5, 0.04, Math.sin(a) * 0.5, 0, a, 0));
  }
  return ps;
}

function gameRack(): Part[] {
  // A pole frame where game was hung: two forked uprights, the crosspole, its hooks empty, a
  // cut rope still hanging; the old stain under it.
  const ps: Part[] = [spot(0.5, 0x3a2416, 0.05, 0.008, 0, 1.6, 0.8)];
  for (const s of [1, -1]) {
    ps.push(pole([0, 0, s * 0.85], [0, 1.95, s * 0.82], 0.05, LOG_DARK, 4));
    ps.push(pole([0, 1.7, s * 0.82], [0.12, 2.1, s * 0.84], 0.03, LOG_DARK, 3));
    ps.push(pole([0, 0, s * 0.85], [0.5, 0, s * 1.05], 0.03, LOG, 3));
  }
  ps.push(pole([0, 1.95, -1.0], [0, 1.95, 1.0], 0.045, LOG, 4));
  for (const z of [-0.4, 0, 0.4]) ps.push(bx(0.02, 0.18, 0.02, IRON, 0, 1.84, z));
  ps.push(bx(0.025, 0.55, 0.025, PAL.canvasLight, 0, 1.65, 0.4), bx(0.025, 0.3, 0.025, PAL.canvasLight, 0, 1.78, -0.4));
  ps.push(rod([0.15, 0.04, -0.2], [0.35, 0.04, 0.15], 0.04, BONE_DARK));
  return ps;
}

function canoe(): Part[] {
  // A canoe turned over on two trestles, its paint faded to a dull green, a split in the hull,
  // a paddle against a trestle.
  const ps: Part[] = [];
  for (const x of [-0.8, 0.8]) {
    ps.push(rod([x, 0.62, -0.32], [x, 0.62, 0.32], 0.07, LOG));
    for (const s of [1, -1]) for (const t of [1, -1]) ps.push(rod([x, 0.62, s * 0.24], [x + t * 0.18, 0, s * 0.38], 0.05, LOG_DARK));
  }
  const g = new THREE.SphereGeometry(1, 10, 4, 0, 2 * PI, 0, PI / 2);
  g.deleteAttribute('uv');
  g.scale(2.05, 0.3, 0.42);
  // Pinched to points at both ends.
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / 2.05;
    pos.setZ(i, pos.getZ(i) * (1 - 0.55 * x * x));
    pos.setY(i, pos.getY(i) + 0.08 * x * x);
  }
  g.computeVertexNormals();
  const hull = 0x4e5e40;
  ps.push(part(g, hull, 0, 0.66, 0));
  ps.push(bx(4.0, 0.04, 0.06, darker(hull, 0.6), 0, 0.68, 0.39), bx(4.0, 0.04, 0.06, darker(hull, 0.6), 0, 0.68, -0.39));
  ps.push(bx(0.6, 0.015, 0.05, INK, 0.5, 0.965, 0.05, 0, 0.3, 0), bx(0.4, 0.013, 0.3, lighter(hull, 0.18), -0.8, 0.96, -0.05));
  ps.push(rod([1.05, 0.02, 0.55], [1.15, 1.15, 0.38], 0.03, 0x7a6038), bx(0.03, 0.4, 0.14, 0x7a6038, 1.07, 0.22, 0.53, 0.15, 0, 0.08));
  return ps;
}

function fireRing(): Part[] {
  // A ring of stones round cold ash and charred ends, a tripod over it with the pot on its chain.
  const ps: Part[] = [spot(0.42, ASH, 0, 0.01, 0), spot(0.25, CHAR, 0.05, 0.014, -0.03)];
  for (let k = 0; k < 9; k++) {
    const a = k * 2 * PI / 9;
    ps.push(bx(0.2, 0.13 + hash(k, 9) * 0.05, 0.17, FIELD[k % 5], Math.cos(a) * 0.5, 0.06, Math.sin(a) * 0.5, 0.2, a, 0.15));
  }
  ps.push(...log(0.5, 0.04, 0.05, 0.04, 0.0, 0.6, CHAR, ASH), ...log(0.4, 0.035, -0.08, 0.04, 0.1, 2.2, CHAR, ASH));
  for (let k = 0; k < 3; k++) {
    const a = k * 2 * PI / 3 + 0.3;
    ps.push(pole([Math.cos(a) * 0.7, 0, Math.sin(a) * 0.7], [0, 1.25, 0], 0.025, LOG_DARK, 4));
  }
  ps.push(bx(0.01, 0.5, 0.01, IRON, 0, 0.98, 0));
  ps.push(cy(0.16, 0.2, PAL.steelDark, 0, 0.63, 0, 0, 0, 0, 7, 0.13), part(new THREE.TorusGeometry(0.12, 0.012, 3, 7, PI), IRON, 0, 0.73, 0));
  return ps;
}

function foodCache(): Part[] {
  // A bear-proof cache: a little plank hut on four tall stilts wrapped in tin against climbing,
  // its ladder taken down and lying in the grass.
  const ps: Part[] = [];
  const H = 2.1;
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    ps.push(pole([sx * 0.45, 0, sz * 0.4], [sx * 0.4, H, sz * 0.35], 0.06, LOG, 5));
    ps.push(cy(0.075, 0.45, 0x8a8a7e, sx * 0.43, 1.0, sz * 0.38, 0, 0, 0, 6));
  }
  ps.push(bx(1.2, 0.08, 1.1, LOG_DARK, 0, H, 0));
  ps.push(bx(0.95, 0.75, 0.9, BOARD, 0, H + 0.42, 0));
  for (const z of [-0.3, 0, 0.3]) ps.push(bx(0.96, 0.74, 0.02, BOARD_DARK, 0, H + 0.42, z + 0.15));
  ps.push(bx(0.02, 0.5, 0.42, BOARD_DARK, 0.48, H + 0.4, 0), bx(0.02, 0.06, 0.06, IRON, 0.5, H + 0.4, 0.15));
  for (const s of [1, -1]) ps.push(bx(1.2, 0.05, 0.72, SHINGLE, 0, H + 0.95, s * 0.3, s * 0.55, 0, 0));
  ps.push(bx(0.5, 0.012, 0.2, MOSS, 0.1, H + 1.05, 0.28, 0.55, 0, 0));
  // The ladder in the grass.
  const lad: Part[] = [rod([0, 0, -0.2], [2.4, 0, -0.2], 0.05, LOG_DARK), rod([0, 0, 0.2], [2.4, 0, 0.2], 0.05, LOG_DARK)];
  for (let k = 0; k < 6; k++) lad.push(rod([0.2 + k * 0.4, 0.02, -0.2], [0.2 + k * 0.4, 0.02, 0.2], 0.035, LOG));
  ps.push(...moved(lad, 0.8, 0.04, 0.6, -0.4));
  return ps;
}

function huntBlind(): Part[] {
  // A raised hide against a dead tree: a platform on posts and the tree's trunk, a box of
  // weathered boards with a dark shooting slit, a roof of tin, a ladder up the front.
  const ps: Part[] = [];
  const H = 1.9;
  // The tree it is built on, dead and bare, a limb or two.
  ps.push(pole([-0.55, 0, 0], [-0.6, 4.2, 0.05], 0.15, 0x6e6a5e, 6, 0.06));
  ps.push(pole([-0.58, 3.0, 0.02], [-0.2, 3.8, 0.5], 0.05, 0x6e6a5e, 4, 0.02), pole([-0.6, 3.5, 0.02], [-1.1, 4.1, -0.3], 0.04, 0x5e5a50, 4, 0.02));
  for (const [x, z] of [[0.45, 0.42], [0.45, -0.42], [-0.35, 0.42], [-0.35, -0.42]]) ps.push(pole([x * 1.1, 0, z * 1.1], [x, H, z], 0.05, LOG_DARK, 4));
  ps.push(rod([0.5, 0.9, 0.46], [-0.4, 0.9, -0.46], 0.04, LOG_DARK));
  ps.push(bx(1.0, 0.06, 1.0, BOARD, 0.05, H, 0));
  ps.push(bx(0.9, 0.5, 0.9, BOARD, 0.05, H + 0.3, 0));
  ps.push(bx(0.02, 0.12, 0.6, INK, 0.505, H + 0.62, 0), bx(0.6, 0.12, 0.02, INK, 0.05, H + 0.62, 0.455));
  ps.push(bx(0.9, 0.2, 0.9, BOARD, 0.05, H + 0.85, 0));
  for (const z of [-0.45, 0.45]) ps.push(bx(0.06, 1.0, 0.06, LOG_DARK, 0.48, H + 0.5, z));
  ps.push(bx(1.15, 0.05, 1.15, 0x5c584a, 0.08, H + 1.0, 0, 0, 0, -0.12), bx(0.3, 0.012, 0.25, RUST, 0.2, H + 1.03, 0.2, 0, 0, -0.12));
  // Boards gone from its side, the camouflage of branches gone brown on its front.
  ps.push(bx(0.02, 0.2, 0.25, INK, 0.505, H + 0.25, -0.25));
  ps.push(lump(0.25, LEAF, 0.55, H + 0.2, 0.25, 0.4, 1.0, 1.2), lump(0.2, LEAF_OLIVE, 0.2, H + 0.1, 0.5, 1.3, 0.8, 0.4));
  // The ladder.
  ps.push(rod([1.1, 0, -0.18], [0.55, H, -0.18], 0.04, LOG), rod([1.1, 0, 0.18], [0.55, H, 0.18], 0.04, LOG));
  for (let k = 1; k < 6; k++) ps.push(rod([1.1 - k * 0.092, k * 0.32, -0.18], [1.1 - k * 0.092, k * 0.32, 0.18], 0.03, LOG_DARK));
  return ps;
}

function deadfall(): Part[] {
  // A dead tree down: its root plate torn up on end with the earth in it, the bleached trunk
  // along the ground, snapped limbs standing out of it.
  const ps: Part[] = [spot(0.7, PAL.dirtDark, -2.0, 0.008, 0, 0.8, 1.3)];
  const wood = 0x7a7462, dark = darker(wood, 0.72);
  ps.push(pole([-1.9, 0.3, 0], [2.4, 0.16, 0.2], 0.24, wood, 6, 0.1));
  ps.push(part(cyl(0.75, 0.75, 0.2, 7), PAL.dirt, -2.05, 0.55, 0, 0, 0, PI / 2 + 0.15));
  ps.push(part(cyl(0.55, 0.55, 0.22, 7), dark, -2.0, 0.55, 0, 0, 0, PI / 2 + 0.15));
  for (const [y, z] of [[0.9, 0.5], [0.3, -0.6], [1.15, -0.2], [0.6, 0.75]]) ps.push(pole([-2.05, 0.55, 0], [-2.15, y, z], 0.035, dark, 3, 0.015));
  for (const [x, a, l] of [[-0.6, 0.6, 0.8], [0.4, -0.9, 0.7], [1.2, 0.4, 0.9], [1.8, -0.5, 0.5]]) {
    ps.push(pole([x, 0.25, 0.1], [x + 0.2, 0.25 + l * Math.cos(a), 0.1 + l * Math.sin(a)], 0.04, wood, 3, 0.015));
  }
  ps.push(lump(0.25, MOSS, -0.8, 0.42, 0.05, 1.8, 0.4, 0.8), lump(0.2, MOSS_DARK, 0.9, 0.3, -0.12, 1.4, 0.5, 0.8));
  return ps;
}

function mossRock(): Part[] {
  // Big boulders bedded in the ground, moss over their tops and down their shaded sides.
  const ps: Part[] = [];
  const stones: number[][] = [[0, 0, 0.85, 0.75, 0], [0.95, 0.25, 0.55, 0.6, 1], [-0.5, -0.75, 0.45, 0.55, 2], [0.55, -0.75, 0.25, 0.7, 3]];
  stones.forEach(([x, z, r, sy, k], i) => {
    ps.push(part(dodeca(r), FIELD[(k + 1) % 5], x, r * sy * 0.6, z, 0.3 * i, i * 1.1, 0.2, 1.15, sy, 1));
    ps.push(part(dodeca(r * 0.82), i % 2 ? MOSS : MOSS_DARK, x - r * 0.08, r * sy * 0.6 + r * sy * 0.42, z - r * 0.08, 0, i * 0.7, 0, 1.15, 0.38, 1.0));
  });
  ps.push(lump(0.12, MOSS_LIT, 0.1, 1.08, 0.12, 1.5, 0.3, 1.2));
  for (const [x, z] of [[0.4, 0.55], [-0.75, 0.2], [1.3, -0.3]]) ps.push(lump(0.1, LEAF_OLIVE, x, 0.06, z, 1.4, 0.8, 1));
  return ps;
}

function deerBones(): Part[] {
  // A deer's bones where it lay: the spine curved, ribs up, the skull with its antlers, the leg
  // bones scattered by whatever had it.
  const ps: Part[] = [spot(0.6, 0x4a3e2a, 0, 0.006, 0, 1.5, 0.8)];
  const spine: number[][] = [[-0.6, 0.06, 0.05], [-0.2, 0.07, -0.02], [0.2, 0.07, 0.03], [0.55, 0.06, 0.1]];
  for (let k = 1; k < spine.length; k++) ps.push(rod(spine[k - 1], spine[k], 0.05, BONE));
  for (let k = 0; k < 5; k++) {
    const x = -0.35 + k * 0.13;
    ps.push(rod([x, 0.07, 0], [x + 0.05, 0.22, 0.2], 0.022, k % 2 ? BONE : BONE_DARK), rod([x + 0.05, 0.22, 0.2], [x + 0.08, 0.03, 0.32], 0.02, BONE_DARK));
  }
  ps.push(bx(0.24, 0.1, 0.12, BONE, 0.72, 0.06, 0.15, 0, 0.4, 0), bx(0.12, 0.06, 0.07, BONE_DARK, 0.86, 0.04, 0.22, 0, 0.4, 0));
  for (const s of [1, -1]) {
    ps.push(rod([0.68, 0.1, 0.15 + s * 0.04], [0.6, 0.3, 0.15 + s * 0.22], 0.025, BONE), rod([0.6, 0.3, 0.15 + s * 0.22], [0.48, 0.42, 0.15 + s * 0.3], 0.02, BONE_DARK));
    ps.push(rod([0.63, 0.22, 0.15 + s * 0.15], [0.7, 0.36, 0.15 + s * 0.15], 0.018, BONE));
  }
  for (const [x, z, a] of [[-0.6, 0.45, 0.4], [-0.9, -0.2, 1.4], [0.3, -0.45, 2.2], [0.1, 0.6, 0.9]]) ps.push(bx(0.42, 0.04, 0.04, BONE_DARK, x, 0.025, z, 0, a, 0));
  return ps;
}

function trailSign(): Part[] {
  // A ranger's trail post: a squared post, two arrow boards pointing different ways, their
  // routed marks worn to nothing readable, a reflector gone dull; leaning.
  const ps: Part[] = [lump(0.15, LEAF_OLIVE, 0.1, 0.05, 0.1, 1.4, 0.8, 1)];
  ps.push(bx(0.12, 1.6, 0.12, BOARD_DARK, 0, 0.8, 0));
  ps.push(bx(0.1, 0.04, 0.14, BOARD, 0, 1.62, 0));
  const arrow = (y: number, ry: number, c: number) => {
    const a = slab([-0.05, -0.09, 0.5, -0.09, 0.62, 0, 0.5, 0.09, -0.05, 0.09], 0.03, c);
    const marks = [0.08, 0.18, 0.32].map((x, i) => bx(0.07 - i * 0.01, 0.03, 0.01, darker(c, 0.6), x, i % 2 ? 0.02 : -0.02, 0.018));
    return moved([a, ...marks], 0, y, 0, ry);
  };
  ps.push(...arrow(1.35, 0.3, 0x8a7448), ...arrow(1.1, PI - 0.4, 0x7a6640));
  ps.push(bx(0.02, 0.06, 0.06, 0x7a3a24, 0.065, 0.9, 0));
  return ps;
}

function tentDown(): Part[] {
  // A dome tent fallen in under leaves: the fly sagged over its broken poles, faded orange
  // gone brown, a pole standing up out of it, a guy line to a peg, leaves drifted on it.
  const tent = darker(blend(PAL.capOrange, 0x6a5a3a, 0.68), 0.85), dark = darker(tent, 0.7);
  const ps: Part[] = [];
  const g = new THREE.SphereGeometry(1, 8, 3, 0, 2 * PI, 0, PI / 2);
  g.deleteAttribute('uv');
  g.scale(1.25, 0.4, 0.8);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  // Sagged between the broken poles, one end slumped flat.
  for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) * (0.45 + 0.4 * Math.abs(Math.sin(pos.getX(i) * 2.2 + pos.getZ(i)))) * (pos.getX(i) < 0 ? 0.6 : 1));
  g.computeVertexNormals();
  ps.push(part(g, tent, 0, 0, 0));
  ps.push(bx(0.5, 0.25, 0.02, INK, 0.9, 0.1, 0.1, 0, -0.6, 0));
  ps.push(pole([0.2, 0.3, 0.2], [0.55, 0.95, 0.4], 0.015, PAL.steelDark, 3));
  ps.push(rod([-0.9, 0.2, -0.3], [-1.5, 0.0, -0.7], 0.01, PAL.canvasLight), bx(0.03, 0.12, 0.03, PAL.steel, -1.5, 0.05, -0.7));
  for (let k = 0; k < 12; k++) ps.push(bx(0.34, 0.05, 0.24, [LEAF, LEAF_OLIVE, darker(LEAF, 0.8)][k % 3], (hash(k, 1) - 0.5) * 1.8, 0.3 - Math.abs(hash(k, 1) - 0.5) * 0.35, (hash(k, 2) - 0.5) * 1.3, 0.15, k, 0.1));
  ps.push(bx(0.5, 0.15, 0.3, dark, -0.4, 0.07, 0.95, 0, 0.3, 0));
  return ps;
}

// The quarry's: what was cut and left, the plant that cut it.

function stoneStack(): Part[] {
  // Cut blocks stacked two high in a row ready to haul, one cracked off its corner, chips.
  const ps: Part[] = [spot(1.2, SPOIL_DARK, 0, 0.006, 0, 1.3, 0.8)];
  const b = (w: number, h: number, d: number, x: number, y: number, z: number, ry: number, i: number) => {
    ps.push(bx(w, h, d, i % 3 === 0 ? QSTONE : i % 3 === 1 ? QSTONE_PALE : darker(QSTONE, 0.9), x, y + h / 2, z, 0, ry, 0));
    ps.push(bx(w + 0.01, 0.03, d + 0.01, QSTONE_DARK, x, y + h * 0.35, z, 0, ry, 0));
  };
  b(0.9, 0.6, 0.6, -0.5, 0, 0, 0.03, 0); b(0.9, 0.6, 0.6, 0.45, 0, 0.05, -0.04, 1); b(0.85, 0.55, 0.6, 1.3, 0, -0.08, 0.1, 2);
  b(0.88, 0.55, 0.58, -0.05, 0.6, 0.02, 0.06, 1); b(0.8, 0.5, 0.55, 0.85, 0.6, 0.02, -0.08, 0);
  ps.push(bx(0.3, 0.28, 0.3, QSTONE_PALE, 1.65, 0.68, 0.15, 0.4, 0.3, 0.5));
  for (const [x, z] of [[-1.1, 0.5], [1.8, 0.6], [0.2, 0.65]]) ps.push(lump(0.08, QSTONE_PALE, x, 0.04, z, 1.2, 0.6, 1));
  return ps;
}

function stoneBlocks(): Part[] {
  // A few cut blocks lying where they fell from a load, tipped, half sunk in the gravel.
  const ps: Part[] = [];
  for (const [x, z, w, rz, ry, k] of [[0, 0, 0.9, 0.12, 0.3, 0], [0.9, 0.5, 0.6, -0.3, 1.2, 1], [-0.7, 0.6, 0.55, 0.5, 2.1, 2]]) {
    const c = [QSTONE, QSTONE_PALE, QSTONE_DARK][k];
    ps.push(bx(w, w * 0.6, w * 0.65, c, x, w * 0.25, z, 0, ry, rz));
  }
  ps.push(lump(0.1, GRAVEL, 0.4, 0.04, -0.3, 1.4, 0.6, 1), lump(0.08, QSTONE_PALE, -0.3, 0.04, -0.2, 1, 0.6, 1));
  return ps;
}

function crusher(): Part[] {
  // A rock crusher: the hopper on a steel frame over the jaw's housing, a conveyor climbing
  // away from it on trestles to drop on a gravel heap, all rusted, its belt rotted through.
  const ps: Part[] = [spot(1.2, SPOIL_DARK, 2.0, 0.006, 0, 2.2, 0.8)];
  const H = 2.2, steel = blend(PAL.steelDark, PAL.rust, 0.35);
  for (const sx of [1, -1]) for (const sz of [1, -1]) ps.push(bx(0.12, H, 0.12, steel, sx * 0.55, H / 2, sz * 0.55));
  ps.push(bx(1.1, 0.12, 1.25, steel, 0, 0.9, 0), bx(1.25, 0.12, 0.12, steel, 0, 1.6, 0.55), bx(1.25, 0.12, 0.12, steel, 0, 1.6, -0.55));
  ps.push(bx(0.9, 0.8, 0.8, 0x5a5444, 0, 1.25, 0), bx(0.3, 0.3, 0.84, RUST_DARK, 0.3, 1.0, 0));
  ps.push(cy(0.35, 0.12, RUST, 0, 1.3, 0.47, PI / 2, 0, 0, 8));
  // The hopper: a funnel of rusted plate, open on top.
  const hop = new THREE.CylinderGeometry(0.95, 0.4, 0.9, 4, 1, true);
  hop.rotateY(PI / 4);
  ps.push(part(hop, RUST, 0, H + 0.4, 0));
  ps.push(part(new THREE.CylinderGeometry(0.9, 0.42, 0.85, 4, 1, true).rotateY(PI / 4), RUST_DARK, 0, H + 0.42, 0, 0, 0, 0));
  ps.push(bx(1.36, 0.06, 0.06, steel, 0, H + 0.85, 0.68), bx(1.36, 0.06, 0.06, steel, 0, H + 0.85, -0.68));
  // The conveyor, out along +x, rising.
  const a = [0.45, 0.6, 0], b = [4.2, 2.3, 0];
  ps.push(rod(a, b, 0.1, steel, 0.6));
  ps.push(rod([a[0], a[1] + 0.08, 0.3], [b[0], b[1] + 0.08, 0.3], 0.08, steel, 0.05), rod([a[0], a[1] + 0.08, -0.3], [b[0], b[1] + 0.08, -0.3], 0.08, steel, 0.05));
  ps.push(rod([a[0] + 0.2, a[1] + 0.12, 0], [b[0] - 1.6, b[1] - 0.6, 0], 0.02, 0x2e2a24, 0.48));
  ps.push(rod([b[0] - 1.2, b[1] - 0.4, 0], [b[0] - 0.1, b[1] + 0.06, 0], 0.02, 0x2e2a24, 0.48));
  for (const t of [0.4, 0.8]) {
    const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
    for (const s of [1, -1]) ps.push(rod([x, y, s * 0.3], [x + 0.1, 0, s * 0.5], 0.07, steel));
    ps.push(rod([x + 0.05, y * 0.4, 0.4], [x + 0.05, y * 0.4, -0.4], 0.05, steel));
  }
  ps.push(cy(0.12, 0.66, steel, b[0], b[1], 0, PI / 2, 0, 0, 6));
  // The heap it built under its end.
  ps.push(lump(0.75, GRAVEL, b[0] + 0.25, 0.2, 0, 1.3, 0.45, 1.1), lump(0.45, QSTONE_DARK, b[0] + 0.6, 0.12, 0.5, 1.2, 0.45, 1));
  ps.push(lump(0.15, LEAF_OLIVE, b[0] - 0.2, 0.6, 0.4, 1.6, 0.5, 1));
  return ps;
}

function mineCart(): Part[] {
  // A few metres of narrow rail on sleepers, ending in nothing, and the cart off its end on its
  // side, the stone it carried spilled.
  const ps: Part[] = [];
  for (let k = 0; k < 7; k++) ps.push(bx(0.16, 0.08, 0.9, k === 5 ? LOG_DARK : 0x4a3e30, -1.6 + k * 0.5, 0.04, 0, 0, (hash(k, 4) - 0.5) * 0.15, 0));
  for (const s of [1, -1]) ps.push(bx(3.3, 0.07, 0.05, RUST_DARK, -0.1, 0.11, s * 0.3), bx(3.3, 0.02, 0.07, darker(PAL.steelLit, 0.8), -0.1, 0.15, s * 0.3));
  // The cart: a tub on its side, wheels to the rail.
  const cart: Part[] = [
    bx(0.9, 0.55, 0.7, RUST_DARK, 0, 0.0, 0),
    bx(0.92, 0.08, 0.72, RUST, 0, 0.2, 0),
    bx(0.82, 0.02, 0.62, INK, 0, 0.27, 0),
    bx(0.92, 0.06, 0.72, RUST_DARK, 0, -0.2, 0),
  ];
  for (const x of [-0.3, 0.3]) for (const z of [-0.28, 0.28]) cart.push(cy(0.14, 0.05, IRON, x, -0.36, z, PI / 2, 0, 0, 8));
  ps.push(...moved(cart, 2.0, 0.36, 0.25, 0.3, PI / 2, 0));
  for (const [x, z, r, k] of [[1.85, -0.35, 0.18, 0], [2.3, -0.55, 0.14, 1], [1.6, -0.6, 0.12, 2], [2.0, -0.8, 0.1, 0]]) ps.push(lump(r, [QSTONE, QSTONE_DARK, GRAVEL][k], x, r * 0.5, z, 1.2, 0.7, 1, k));
  return ps;
}

function dynShed(): Part[] {
  // The powder shed: a squat box of planks on a stone sill, a rusted tin roof sloping back, its
  // door hanging open on the dark, and a warning board on the door: a red diamond on yellow,
  // no word left readable on it.
  const ps: Part[] = [spot(1.0, SPOIL_DARK, 0.2, 0.006, 0, 1.2, 1)];
  ps.push(bx(1.2, 0.15, 1.0, FIELD[2], 0, 0.075, 0));
  ps.push(bx(1.1, 1.2, 0.9, BOARD, 0, 0.75, 0));
  for (const z of [-0.3, 0, 0.3]) ps.push(bx(1.11, 1.18, 0.02, BOARD_DARK, 0, 0.75, z + 0.15));
  ps.push(bx(1.35, 0.06, 1.15, 0x6a5e4c, -0.02, 1.43, 0, 0, 0, -0.12), bx(0.4, 0.013, 0.5, RUST, 0.2, 1.42, 0.2, 0, 0, -0.12), bx(0.3, 0.013, 0.3, RUST_DARK, -0.3, 1.39, -0.25, 0, 0, -0.12));
  ps.push(bx(0.02, 0.95, 0.55, INK, 0.555, 0.7, 0));
  const door = [bx(0.04, 0.95, 0.55, BOARD, 0.57, 0.7, 0), bx(0.02, 0.32, 0.32, PAL.hardHat, 0.6, 0.85, 0), bx(0.02, 0.2, 0.2, 0xa8321e, 0.61, 0.85, 0, PI / 4, 0, 0), bx(0.02, 0.05, 0.05, INK, 0.62, 0.85, 0)];
  ps.push(...swing(door, 0.57, 0, -0.275, 0, -1.2, 0));
  ps.push(bx(0.5, 0.3, 0.4, 0x5c4a30, -0.9, 0.15, 0.3, 0, 0.4, 0), bx(0.52, 0.02, 0.42, INK, -0.9, 0.31, 0.3, 0, 0.4, 0));
  return ps;
}

function spoil(): Part[] {
  // A spoil heap: overburden and broken stone tipped in a long mound, weed on its flank.
  const ps: Part[] = [];
  ps.push(lump(1.0, SPOIL, 0, 0.12, 0, 1.8, 0.32, 1.0), lump(0.8, SPOIL_DARK, 1.0, 0.1, 0.25, 1.4, 0.3, 1.0, 1.1), lump(0.7, GRAVEL, -1.0, 0.08, -0.2, 1.3, 0.3, 1.1, 2.3));
  for (let k = 0; k < 7; k++) ps.push(lump(0.1 + hash(k, 3) * 0.12, [QSTONE, QSTONE_DARK, QSTONE_PALE][k % 3], (hash(k, 1) - 0.5) * 3.2, 0.1 + hash(k, 4) * 0.25, (hash(k, 2) - 0.5) * 1.6, 1, 0.8, 1, k));
  ps.push(lump(0.18, LEAF_OLIVE, 0.4, 0.5, 0.55, 1.4, 0.4, 1), lump(0.14, MOSS, -0.6, 0.45, 0.6, 1.4, 0.4, 1));
  return ps;
}

function winch(): Part[] {
  // A rusted cable winch on a skid: the drum between two cheeks, its gear and handle, cable
  // paid out along the ground to a hook.
  const ps: Part[] = [];
  for (const s of [1, -1]) ps.push(bx(1.4, 0.12, 0.12, LOG_DARK, 0, 0.06, s * 0.45));
  ps.push(bx(0.9, 0.06, 1.0, RUST_DARK, 0, 0.15, 0));
  for (const s of [1, -1]) ps.push(slab([-0.35, 0, 0.35, 0, 0.12, 0.85, -0.12, 0.85], 0.06, RUST, s * 0.38), cy(0.2, 0.05, RUST_DARK, 0, 0.62, s * 0.45, PI / 2, 0, 0, 8));
  ps.push(cy(0.22, 0.7, 0x3a3630, 0, 0.62, 0, PI / 2, 0, 0, 8), cy(0.12, 0.76, IRON, 0, 0.62, 0, PI / 2, 0, 0, 6));
  ps.push(rod([0, 0.62, -0.45], [0.25, 0.85, -0.55], 0.04, IRON), rod([0.25, 0.85, -0.55], [0.25, 0.85, -0.7], 0.04, IRON));
  ps.push(rod([0.15, 0.45, 0.0], [1.9, 0.02, 0.4], 0.025, 0x2e2a24), rod([1.9, 0.02, 0.4], [3.0, 0.02, 0.2], 0.025, 0x2e2a24));
  ps.push(bx(0.12, 0.2, 0.05, IRON, 3.05, 0.1, 0.2, 0, 0, 0.4));
  return ps;
}

// Merged and brought from metres to world units, as wasteland.ts's built().
function built(ps: Part[], scale = 0.85): THREE.BufferGeometry {
  const g = merge(ps);
  g.scale(scale, scale, scale);
  g.computeBoundingSphere();
  return g;
}

// The kinds for wasteland.ts to add: [name, geometry, shadow (0 never, 1 at full detail,
// 2 always), reach, how tall]. Reach and height in world units, as its add() takes them.
export function wildKinds(): [string, THREE.BufferGeometry, 0 | 1 | 2, number, number][] {
  return [
    ['woodpile', built(woodpile()), 1, 0.75, 1],
    ['chopBlock', built(chopBlock()), 1, 0.5, 1],
    ['gameRack', built(gameRack()), 2, 0.9, 2],
    ['canoe', built(canoe()), 2, 1.8, 1],
    ['fireRing', built(fireRing()), 1, 0.65, 2],
    ['foodCache', built(foodCache()), 2, 1.2, 3],
    ['huntBlind', built(huntBlind()), 2, 1.0, 4],
    ['deadfall', built(deadfall()), 1, 2.2, 1],
    ['mossRock', built(mossRock()), 2, 1.1, 1],
    ['deerBones', built(deerBones()), 0, 0.8, 1],
    ['trailSign', built(trailSign()), 2, 0.5, 2],
    ['tentDown', built(tentDown()), 1, 1.1, 1],
    ['stoneStack', built(stoneStack()), 2, 1.5, 1],
    ['stoneBlocks', built(stoneBlocks()), 1, 1.0, 1],
    ['crusher', built(crusher()), 2, 2.4, 3],
    ['mineCart', built(mineCart()), 1, 1.9, 1],
    ['dynShed', built(dynShed()), 2, 1.0, 2],
    ['spoil', built(spoil()), 1, 1.6, 1],
    ['winch', built(winch()), 1, 1.6, 1],
  ];
}

// What lies loose round each site, picked by weight, for wasteland.ts's strew().
export const FOREST: [string, number][] = [['deadfall', 2], ['mossRock', 2.5], ['woodpile', 0.6], ['deerBones', 0.8], ['tentDown', 0.5], ['fireRing', 0.4]];
export const QUARRY: [string, number][] = [['stoneBlocks', 3], ['spoil', 2], ['stoneStack', 1], ['mossRock', 0.5]];

// What wasteland.ts lends the clusters below: put() one prop (false if the ground will not take
// it), strew() a table round a point.
export interface Dresser {
  place(name: string, x: number, z: number, heading: number, opt?: { s?: number; tilt?: number; essential?: boolean }): boolean;
  strew(table: [string, number][], x: number, z: number, rIn: number, rOut: number, n: number, seed: number): void;
}
interface Spot { x: number; y: number; w: number; h: number; sx: number; sy: number; kind: number; yaw?: number }

// Lays one prop at (along, across) the site's facing from its middle, nudged about until the
// ground takes it.
function near(d: Dresser, s: Spot, name: string, a: number, b: number, heading: number, seed: number, opt: { s?: number; tilt?: number } = {}): boolean {
  const yaw = s.yaw ?? 0, c = Math.cos(yaw), sn = Math.sin(yaw), cx = s.x + s.w / 2, cz = s.y + s.h / 2;
  for (let k = 0; k < 14; k++) {
    const ja = k ? (hash(seed, k * 2) - 0.5) * (0.6 + k * 0.4) : 0, jb = k ? (hash(seed, k * 2 + 1) - 0.5) * (0.6 + k * 0.4) : 0;
    const fa = a + ja, fb = b + jb;
    if (d.place(name, cx + c * fa - sn * fb, cz + sn * fa + c * fb, yaw + heading + (k ? (hash(seed, k + 40) - 0.5) * 0.5 : 0), { ...opt, essential: true })) return true;
  }
  return false;
}

// Round the hunter's cabin: firewood by its back, the chopping block, the empty game rack, the
// canoe stored on trestles, a cold fire ring out front, the cache on its stilts, his blind out
// in the trees, and the woods' own wreckage round it all.
export function cabinSite(d: Dresser, s: Spot): void {
  const seed = s.x * 977 + s.y * 13 + s.kind;
  near(d, s, 'woodpile', -2.3, 1.4, PI / 2, seed + 1);
  near(d, s, 'chopBlock', -2.6, -0.4, 0, seed + 2);
  near(d, s, 'gameRack', 0.3, -2.6, 0, seed + 3);
  near(d, s, 'fireRing', 3.6, 0.8, 0, seed + 4);
  near(d, s, 'canoe', 0.4, 4.2, 0.15, seed + 5);
  near(d, s, 'foodCache', -3.4, -3.2, 0.3, seed + 6);
  if (hash(seed, 7) < 0.7) near(d, s, 'huntBlind', 6.5, -4.5, PI, seed + 7);
  if (hash(seed, 8) < 0.6) near(d, s, 'deerBones', 5.0, 3.5, hash(seed, 9) * 6.28, seed + 8);
  near(d, s, 'trailSign', 5.2, -1.6, 0.4, seed + 10, { tilt: 0.1 });
  if (hash(seed, 11) < 0.5) near(d, s, 'tentDown', -5.2, 2.6, hash(seed, 12) * 6.28, seed + 11);
  d.strew(FOREST, s.x + s.w / 2, s.y + s.h / 2, 4.5, 9, 5, seed + 20);
}

// Round the lookout: the trail that led up to it, a fire ring the rangers sat at, the woods.
export function lookoutSite(d: Dresser, s: Spot): void {
  const seed = s.x * 977 + s.y * 13 + s.kind;
  near(d, s, 'trailSign', 1.8, 1.4, 0.5, seed + 1, { tilt: -0.12 });
  if (hash(seed, 2) < 0.6) near(d, s, 'fireRing', -2.2, 1.8, 0, seed + 2);
  d.strew(FOREST, s.x + s.w / 2, s.y + s.h / 2, 2.4, 7, 4, seed + 20);
}

// Round the digger in its quarry: blocks cut and stacked for hauling, more lying where they
// fell, the crusher and its conveyor, a tipped cart off its few metres of rail, the powder
// shed, spoil heaps and the winch that hauled the stone up.
export function quarrySite(d: Dresser, s: Spot): void {
  const seed = s.x * 977 + s.y * 13 + s.kind;
  near(d, s, 'stoneStack', -1.0, 3.0, 0.1, seed + 1);
  near(d, s, 'stoneBlocks', 4.6, 1.8, hash(seed, 2) * 6.28, seed + 2);
  near(d, s, 'mineCart', -4.2, -1.4, 0.3, seed + 3);
  near(d, s, 'crusher', 1.5, -4.6, PI, seed + 4);
  near(d, s, 'dynShed', -6.0, 3.6, -PI / 2, seed + 5);
  near(d, s, 'winch', 6.0, -2.4, PI * 0.8, seed + 6);
  near(d, s, 'spoil', -4.8, 2.0, 0.6, seed + 7);
  if (hash(seed, 8) < 0.6) near(d, s, 'spoil', 3.5, 5.0, 2.0, seed + 8);
  if (hash(seed, 9) < 0.5) near(d, s, 'stoneStack', 4.2, -0.4, PI / 2, seed + 9);
  d.strew(QUARRY, s.x + s.w / 2, s.y + s.h / 2, 3, 9, 6, seed + 20);
}

// ---- The quarry's pit ----
//
// The sim cuts the quarry as tiles only (internal/game/expanse.go quarries): a floor of sand in
// an oval QA by QB tiles (half), a rim of boulders on every other tile out to QRIM of that, one
// or two ramps where the rim is left open. On the ground's own colours that is a ring of
// boulders on flat ground. quarryPit finds the oval again from the boulders round the digger
// (their middle, the long axis of their spread, the gaps in them) and draws over it: the floor
// a pale worked stone, blotched; a bank round it, its cut face pale stone in strata where it
// faces the camera (+z) and in shadow where it faces away, shade on the floor at its foot, a
// lip on top; the ramps a trodden ochre run out through the gaps with tyre ruts down them.
// ground(x, z) is the ground's height (wasteland.ts). About 900 triangles.
const QA = 7, QB = 5, QRIM = 1.45;
const PIT = 0x857852, PIT_B = 0x7f724c, PIT_WET = 0x706349, PIT_DUST = 0x8c805c;
const CUT_LIT = 0x9a8d68, CUT_BAND = 0x746a52, CUT_SHADE = 0x463e2c, PIT_SHADE = 0x645840;
const RAMP = 0x74663f, RUT = 0x544835, LIP = 0x6a5c3e, LIP_OUT = 0x5e5034;
const BANK = 0.45, SEG = 48;

export function quarryPit(tiles: Uint8Array, w: number, h: number, ground: (x: number, z: number) => number, sx: number, sz: number): Part[] {
  // The boulders round the digger (tile centres), then the oval through them, fitted twice.
  const rocks: [number, number][] = [];
  for (let y = Math.floor(sz) - 12; y <= Math.floor(sz) + 12; y++) for (let x = Math.floor(sx) - 12; x <= Math.floor(sx) + 12; x++) {
    if (x >= 0 && y >= 0 && x < w && y < h && tiles[y * w + x] === Tile.Rock) rocks.push([x + 0.5, y + 0.5]);
  }
  let cx = sx, cz = sz, yaw = 0;
  const rhoOf = (x: number, z: number) => {
    const fx = x - cx, fz = z - cz, c = Math.cos(yaw), sn = Math.sin(yaw);
    const u = (fx * c + fz * sn) / QA, v = (-fx * sn + fz * c) / QB;
    return [Math.hypot(u, v), Math.atan2(v, u)];
  };
  let use = rocks.filter(([x, z]) => Math.hypot(x - sx, z - sz) < 11.2);
  for (let pass = 0; pass < 3; pass++) {
    if (use.length < 8) return [];
    cx = use.reduce((a, r) => a + r[0], 0) / use.length; cz = use.reduce((a, r) => a + r[1], 0) / use.length;
    let xx = 0, zz = 0, xz = 0;
    for (const [x, z] of use) { xx += (x - cx) ** 2; zz += (z - cz) ** 2; xz += (x - cx) * (z - cz); }
    yaw = 0.5 * Math.atan2(2 * xz, xx - zz);
    use = rocks.filter(([x, z]) => { const r = rhoOf(x, z)[0]; return r > 0.85 && r < QRIM + 0.15; });
  }
  // The ramps: gaps in the boulders' angles round the oval.
  const angs = use.map(([x, z]) => rhoOf(x, z)[1]).sort((a, b) => a - b);
  const ramps: number[] = [];
  for (let i = 0; i < angs.length; i++) {
    const a = angs[i], b = i + 1 < angs.length ? angs[i + 1] : angs[0] + 2 * PI;
    if (b - a > 0.42) ramps.push((a + b) / 2);
  }
  const wrap = (a: number) => a - 2 * PI * Math.round(a / (2 * PI));
  const rampOff = (a: number) => ramps.some((r) => Math.abs(wrap(a - r)) < 0.26);
  const c = Math.cos(yaw), sn = Math.sin(yaw);
  // A point of the oval at rho and angle a, on the ground lifted by up.
  const P = (rho: number, a: number, up: number) => {
    const u = QA * rho * Math.cos(a), v = QB * rho * Math.sin(a), x = cx + u * c - v * sn, z = cz + u * sn + v * c;
    return [x, ground(x, z) + up, z];
  };
  const ps: Part[] = [];
  const quad = (p0: number[], p1: number[], p2: number[], p3: number[], col: number) => ps.push(tri([p0, p1, p2, p2, p1, p3], col));
  // How much of a wall at angle a faces the camera: 1 on the oval's far (-z) side, 0 near.
  const facing = (a: number) => {
    const [x, , z] = P(1, a, 0);
    return Math.max(0, Math.min(1, 0.5 - (z - cz) / (2 * Math.hypot(x - cx, z - cz))));
  };
  const RINGS = [0, 0.3, 0.55, 0.75, 0.88];
  for (let i = 0; i < SEG; i++) {
    const a0 = (i / SEG) * 2 * PI, a1 = ((i + 1) / SEG) * 2 * PI, am = (a0 + a1) / 2, f = facing(am), open = rampOff(am);
    // The floor in rings, a shade apart in blotches; shade at the foot of the near wall.
    for (let r = 0; r + 1 < RINGS.length; r++) {
      // Blotches a few cells across, by where the cell is (not by its ring or segment, which
      // would draw the fan).
      const [bx0, , bz0] = P((RINGS[r] + RINGS[r + 1]) / 2, am, 0), h1 = hash(Math.floor(bx0 / 2.5) * 131 + Math.floor(bz0 / 2.5), 31);
      let col = h1 < 0.15 ? PIT_WET : h1 > 0.85 ? PIT_DUST : h1 < 0.45 ? PIT_B : PIT;
      if (r === RINGS.length - 2 && !open && f < 0.35) col = PIT_SHADE;
      if (r === 0) ps.push(tri([P(0, 0, 0.03), P(RINGS[1], a1, 0.03), P(RINGS[1], a0, 0.03)], col));
      else quad(P(RINGS[r], a0, 0.03), P(RINGS[r + 1], a0, 0.03), P(RINGS[r], a1, 0.03), P(RINGS[r + 1], a1, 0.03), col);
    }
    if (open) {
      // The ramp: trodden ground from the floor's edge out past the rim.
      quad(P(0.88, a0, 0.03), P(1.6, a0, 0.03), P(0.88, a1, 0.03), P(1.6, a1, 0.03), RAMP);
      continue;
    }
    // The bank: the cut face rising from the floor, a band of strata across the lit ones, the
    // lip on top and its outer slope down to the ground.
    const face = blend(CUT_SHADE, CUT_LIT, f);
    quad(P(0.88, a0, 0.03), P(1.0, a0, BANK), P(0.88, a1, 0.03), P(1.0, a1, BANK), face);
    if (f > 0.5) quad(P(0.93, a0, 0.03 + BANK * 0.4), P(0.945, a0, 0.03 + BANK * 0.55), P(0.93, a1, 0.03 + BANK * 0.4), P(0.945, a1, 0.03 + BANK * 0.55), CUT_BAND);
    quad(P(1.0, a0, BANK), P(1.1, a0, BANK), P(1.0, a1, BANK), P(1.1, a1, BANK), LIP);
    quad(P(1.1, a0, BANK), P(1.32, a0, 0.0), P(1.1, a1, BANK), P(1.32, a1, 0.0), LIP_OUT);
    // Where the bank ends at a ramp, its end face.
    for (const [ae, side] of [[a0, -1], [a1, 1]] as const) {
      if (!rampOff(ae + side * (PI / SEG))) continue;
      ps.push(tri([P(0.88, ae, 0.03), P(1.0, ae, BANK), P(1.32, ae, 0)], CUT_SHADE), tri([P(1.0, ae, BANK), P(1.1, ae, BANK), P(1.32, ae, 0)], CUT_SHADE));
    }
  }
  // Tyre ruts down each ramp, from the middle of the floor out.
  for (const r of ramps) for (const o of [-0.05, 0.05]) {
    const a = r + o;
    for (let k = 0; k < 6; k++) {
      const r0 = 0.45 + k * 0.19, r1 = r0 + 0.19;
      const [x0, , z0] = P(r0, a, 0), [x1, , z1] = P(r1, a, 0), dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, nx = -dz / l * 0.07, nz = dx / l * 0.07;
      const q = (x: number, z: number) => [x, ground(x, z) + 0.036, z];
      quad(q(x0 - nx, z0 - nz), q(x1 - nx, z1 - nz), q(x0 + nx, z0 + nz), q(x1 + nx, z1 + nz), RUT);
    }
  }
  return ps;
}
// Triangles from a list of points, three a triangle, each turned to face up (or out, for a
// slope: whichever side has +y in its normal) when `up` is set.
function tri(v: number[][], c: number, up = true): Part {
  const pos: number[] = [];
  for (let i = 0; i + 2 < v.length; i += 3) {
    let [a, b, d] = [v[i], v[i + 1], v[i + 2]];
    const ux = b[0] - a[0], uz = b[2] - a[2], wx = d[0] - a[0], wz = d[2] - a[2];
    // The normal's y: (b - a) x (d - a).
    if (up && uz * wx - ux * wz < 0) [b, d] = [d, b];
    pos.push(...a, ...b, ...d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return { geo, color: c };
}

// The cluster for a site kind, if it is one of these; true when it was laid.
export function wildSite(d: Dresser, s: Spot): boolean {
  if (s.kind === SiteKind.Cabin) cabinSite(d, s);
  else if (s.kind === SiteKind.Lookout) lookoutSite(d, s);
  else if (s.kind === SiteKind.Digger) quarrySite(d, s);
  else return false;
  return true;
}
