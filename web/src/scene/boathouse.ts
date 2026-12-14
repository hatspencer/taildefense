import * as THREE from 'three/webgpu';
import { blend, darker, lighter, PAL } from './palette';
import { box, cyl, part, type Part } from './util';

// The boathouse (SiteKind.Boathouse, prop 38): a weathered plank shed with a tin roof on short
// piles at a lake's edge, its big doors to the water, a plank jetty on posts running out over
// the lake, a rowing boat tied to it and an older one half sunk beside it.
//
// Built in metres, facing +x, and scaled to tiles at the end (M, a survivor's 0.85 units a
// metre), since loot.ts takes this prop at scale 1. The host's solid box is 1.5 by 1.1 tiles
// half (1.76 by 1.29 m); the shed keeps inside it, its front on the shore line. Out from the
// front: the terrain's bank falls about 0.35 m to the water's edge at the box's front
// (terrain.ts, corners next to water at -0.3 tiles), the water stands at WATER (-0.34 tiles),
// its bed at about -0.88 m from 2.9 m out. The jetty runs 4 tiles out over it, view only.

const PI = Math.PI;
const M = 0.85;
const WATER = -0.34 / M;

function hash(i: number, s: number): number {
  let h = Math.imul(i * 374761393 + s * 668265263, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Colours. Boards bleached by sun and lake to a dusty grey-brown, a few newer or darker ones;
// the roof a dull tin gone to rust in runs from its laps.
// Boards a warm dark brown (the picture's leather), a few weathered pale, so the walls sit
// under the lighter tin and the shades stay apart at dusk.
const BOARD = blend(PAL.leather, 0x7a6a50, 0.42);
const BOARDS = [BOARD, lighter(BOARD, 0.2), darker(BOARD, 0.78), blend(BOARD, PAL.wood, 0.4), lighter(BOARD, 0.32)];
// The doors' planks, flung open: weathered pale on both faces, so a searched boathouse shows
// from above (loot.ts draws a searched prop at 0.72 of its colour).
const LEAF_OPEN = lighter(BOARD, 0.5), LEAF_OPEN_DARK = lighter(BOARD, 0.36);
const BOARD_DARK = darker(BOARD, 0.62), BOARD_IN = darker(BOARD, 0.42);
const DAMP = darker(blend(BOARD, PAL.grass, 0.35), 0.6);
const TIN = lighter(blend(blend(PAL.steel, PAL.groundDry, 0.45), PAL.rust, 0.18), 0.08), TIN_DARK = darker(TIN, 0.7);
const RUST = blend(PAL.rust, PAL.dirt, 0.35), RUST_DARK = darker(PAL.rust, 0.7);
// The roof's rust, duller than the drum's: runs and patches over the tin, not paint.
const ROOF_RUST = blend(TIN, PAL.rust, 0.42), ROOF_RUST_DARK = darker(blend(TIN, PAL.rust, 0.45), 0.72), EAVE_RUST = darker(blend(TIN, PAL.rust, 0.35), 0.5);
const POST = darker(blend(PAL.wood, PAL.stone, 0.4), 0.78), SLIME = 0x2c2e1c;
const DECK = 0x5a4a36, DECKS = [DECK, lighter(DECK, 0.08), darker(DECK, 0.88), blend(DECK, PAL.wood, 0.25)];
const HULL = blend(blend(PAL.teal, PAL.stone, 0.55), PAL.groundDry, 0.2), HULL_IN = blend(PAL.wood, PAL.stone, 0.35);
// The sunk boat's paint gone to a weathered pale grey-green, apart from the jetty's brown.
const OLD_HULL = blend(PAL.stone, 0x9aa486, 0.55);
const ROPE = 0x6e6040, NET = 0x3e3e2a, CORK = 0x9a8460, FLOAT = blend(PAL.capOrange, PAL.canvas, 0.2);
const TACKLE = blend(PAL.hardHat, PAL.packYellow, 0.3);
const RING = blend(PAL.medRed, PAL.canvas, 0.25), RING_PALE = blend(PAL.bone, PAL.canvas, 0.3);
const IRON = PAL.steelDark, INK = PAL.inkWarm, MUD = PAL.mud, YARD = blend(PAL.dirt, PAL.groundDry, 0.45);

// The shed: walls from WX0 to WX1 and either side to WZ, its floor on piles at FY, the eaves
// at EAVE and the ridge along x at RIDGE; the roof overhangs to RX0, RX1.
const WX0 = -1.6, WX1 = 1.6, WZ = 1.2, FY = 0.34, EAVE = 2.2, RIDGE = 3.0;
const PITCH = Math.atan((RIDGE - EAVE) / WZ), RX0 = -1.82, RX1 = 1.92;
// The doors: DW wide, DH high, from the floor.
const DW = 1.9, DH = 1.9;
// The jetty: its deck's top at DY, from the doors to JX1, JZ0 to JZ1 across.
const DY = 0.3, JX0 = WX1 + 0.06, JX1 = 6.35, JZ0 = -0.28, JZ1 = 0.82;

const bx = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => part(box(w, h, d), c, x, y, z, rx, ry, rz);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
// A box with no underside, for what lies on something (a plank on its stringers): 10 triangles.
function lid(w: number, h: number, d: number): THREE.BufferGeometry {
  const g = box(w, h, d), idx = g.index!, keep: number[] = [];
  // Three's groups: +x, -x, +y, -y, +z, -z.
  for (const gr of g.groups) if (gr.materialIndex !== 3) for (let i = gr.start; i < gr.start + gr.count; i++) keep.push(idx.getX(i));
  g.setIndex(keep); g.clearGroups();
  return g;
}
const lx = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => part(lid(w, h, d), c, x, y, z, rx, ry, rz);

// Triangles from points, each turned so its face looks along `out` (a direction, or a function
// of the triangle's middle).
type Out = THREE.Vector3 | ((m: THREE.Vector3) => THREE.Vector3);
function tris(pts: THREE.Vector3[][], c: number, out: Out): Part {
  const pos: number[] = [];
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
  for (const [a, b, d] of pts) {
    e1.subVectors(b, a); e2.subVectors(d, a); n.crossVectors(e1, e2);
    m.copy(a).add(b).add(d).multiplyScalar(1 / 3);
    const o = typeof out === 'function' ? out(m) : out;
    const [p, q, r] = n.dot(o) >= 0 ? [a, b, d] : [a, d, b];
    pos.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return { geo: g, color: c };
}
// A flat four-cornered face, looking along `out`.
const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, col: number, out: THREE.Vector3) => tris([[a, b, c], [a, c, d]], col, out);

// A plane w by h on a wall, its face looking along +z turned by ry (0 +z, PI -z, PI/2 +x).
function face(w: number, h: number, c: number, x: number, y: number, z: number, ry = 0, rz = 0): Part {
  const g = new THREE.PlaneGeometry(w, h); g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  return part(g, c, x, y, z, 0, ry, rz);
}
// A plane lying on the ground (or a deck), w along x and d along z.
function flat(w: number, d: number, c: number, x: number, y: number, z: number, ry = 0): Part {
  const g = new THREE.PlaneGeometry(w, d); g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g.rotateX(-PI / 2); g.rotateY(ry);
  return part(g, c, x, y, z);
}
// A flat patch of ground, round, n sides.
function spot(r: number, c: number, x: number, y: number, z: number, sx = 1, sz = 1, n = 7, ry = 0): Part {
  const g = new THREE.CircleGeometry(r, n); g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g.rotateX(-PI / 2);
  return part(g, c, x, y, z, 0, ry, 0, sx, 1, sz);
}
// A post from a to b, n sided, open at its foot.
function pole(a: number[], b: number[], r: number, c: number, n = 5, ends: 'top' | 'none' = 'top'): Part {
  const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = cyl(r, r, d.length(), n, ends);
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(V((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, V(1, 1, 1)));
  return { geo: g, color: c };
}
// A bar from a to b, t by t2 across.
function rod(a: number[], b: number[], t: number, c: number, t2 = t): Part {
  const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = box(d.length(), t, t2);
  const q = new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), d.clone().normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(V((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, V(1, 1, 1)));
  return { geo: g, color: c };
}
// Parts moved and turned as one.
function moved(ps: Part[], x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): Part[] {
  const m = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), V(1, 1, 1));
  for (const p of ps) p.geo.applyMatrix4(m);
  return ps;
}

// A point on the roof's +z or -z pitch, t down the slope from the ridge, `out` above it.
const onRoof = (t: number, s: number, out = 0): [number, number] => [s * (t * Math.cos(PITCH) + out * Math.sin(PITCH)), RIDGE - t * Math.sin(PITCH) + out * Math.cos(PITCH)];
// The gable's top at z.
const gableY = (z: number) => RIDGE - Math.abs(z) * Math.tan(PITCH);

// ---- The rowing boat ----------------------------------------------------------------------

// A clinker-shaped rowing boat 3.2 m long, lofted through stations from the transom (-x) to the
// stem (+x): painted outside, bare wood inside, two thwarts, the oars across them. Its keel at
// y = 0, the gunwale at 0.46; the middle at x = 0.
function rowboat(paint: number, inside: number, oars: boolean): Part[] {
  const st = [
    // x, half beam, sheer height
    [-1.55, 0.5, 0.44], [-1.0, 0.6, 0.42], [-0.3, 0.64, 0.42], [0.4, 0.6, 0.44], [1.0, 0.44, 0.48], [1.45, 0.18, 0.54], [1.62, 0.02, 0.58],
  ];
  // Each station's points across, port gunwale to starboard: the side flares from the chine.
  const sec = ([x, b, h]: number[]) => {
    const k = Math.max(0, Math.min(1, (x + 1.55) / 3.2));
    const keel = 0.02 + 0.08 * Math.max(0, k - 0.75) * 4;
    return [V(x, h, b), V(x, h * 0.42 + keel * 0.5, b * 0.82), V(x, keel, b * 0.3), V(x, keel, -b * 0.3), V(x, h * 0.42 + keel * 0.5, -b * 0.82), V(x, h, -b)];
  };
  const S = st.map(sec), mid = (m: THREE.Vector3) => V(0, (m.y > 0.2 ? 0.5 : 0.6), 0).sub(V(0, m.y, m.z)).negate();
  const outer: THREE.Vector3[][] = [], inner: THREE.Vector3[][] = [];
  for (let i = 0; i + 1 < S.length; i++) for (let j = 0; j + 1 < 6; j++) {
    const a = S[i][j], b = S[i + 1][j], c = S[i + 1][j + 1], d = S[i][j + 1];
    outer.push([a, b, c], [a, c, d]);
    inner.push([a, b, c], [a, c, d]);
  }
  const p: Part[] = [
    tris(outer, paint, mid),
    tris(inner, inside, (m) => mid(m).negate()),
  ];
  // The transom, both faces.
  const T = S[0], tr: THREE.Vector3[][] = [];
  for (let j = 1; j + 1 < 6; j++) tr.push([T[0], T[j], T[j + 1]]);
  p.push(tris(tr, darker(paint, 0.85), V(-1, 0, 0)), tris(tr.map((t) => t.map((v) => v.clone().setX(v.x + 0.03))), inside, V(1, 0, 0)));
  // The gunwale's rail, darker, on each side: its top only, a ribbon along the sheer (the
  // hull's own faces stand under it).
  const rail: THREE.Vector3[][] = [];
  for (const s of [1, -1]) for (let i = 0; i + 1 < st.length; i++) {
    const [x0, b0, h0] = st[i], [x1, b1, h1] = st[i + 1];
    const a = V(x0, h0 + 0.02, s * (b0 + 0.03)), b = V(x1, h1 + 0.02, s * (b1 + 0.03)), c = V(x1, h1 + 0.02, s * Math.max(0, b1 - 0.04)), d = V(x0, h0 + 0.02, s * Math.max(0, b0 - 0.04));
    rail.push([a, b, c], [a, c, d]);
  }
  p.push(tris(rail, darker(inside, 0.6), V(0, 1, 0)));
  // The thwarts and the stern seat, and bilge water lying in the bottom.
  p.push(bx(0.2, 0.04, 1.14, inside, -0.3, 0.3, 0), bx(0.2, 0.04, 1.06, inside, 0.6, 0.32, 0), bx(0.35, 0.04, 0.9, inside, -1.3, 0.3, 0));
  p.push(flat(2.0, 0.34, SLIME, -0.25, 0.07, 0));
  if (oars) {
    // Shipped: lying fore and aft across the thwarts, blades over the stern.
    for (const s of [1, -1]) {
      p.push(rod([0.95, 0.36, s * 0.22], [-1.55, 0.36, s * 0.32], 0.05, lighter(inside, 0.12)));
      p.push(bx(0.5, 0.02, 0.13, lighter(inside, 0.12), -1.75, 0.36, s * 0.33, 0, s * 0.04, 0));
    }
  }
  // A ring bolt on the stem for the painter.
  return p;
}

// ---- The shed ------------------------------------------------------------------------------

function shed(open: boolean): Part[] {
  const p: Part[] = [];
  const L = WX1 - WX0, mx = (WX0 + WX1) / 2;
  // The dark inside, seen through the doorway (a gap in the boards shows the walls' dark core); and the space under
  // the floor, between the piles.
  p.push(face(2 * WZ - 0.12, EAVE - FY, INK, WX1 - 0.95, FY + (EAVE - FY) / 2, 0, PI / 2));
  p.push(bx(L - 0.2, FY - 0.08, 2 * WZ - 0.3, INK, mx, 0.0 + (FY - 0.08) / 2 - 0.12, 0));
  // The floor's frame on piles: sill beams under each wall, piles at the corners and between,
  // the front ones longer, down the bank.
  p.push(bx(L + 0.1, 0.14, 0.16, BOARD_DARK, mx, FY - 0.07, WZ - 0.04), bx(L + 0.1, 0.14, 0.16, BOARD_DARK, mx, FY - 0.07, -WZ + 0.04));
  p.push(bx(0.16, 0.14, 2 * WZ, BOARD_DARK, WX0 + 0.02, FY - 0.07, 0), bx(0.16, 0.14, 2 * WZ, BOARD_DARK, WX1 - 0.02, FY - 0.07, 0));
  for (const x of [WX0 + 0.08, 0, WX1 - 0.12]) for (const z of [WZ - 0.06, -WZ + 0.06]) {
    const foot = x > 1 ? -0.42 : -0.12;
    p.push(bx(0.14, FY - 0.14 - foot, 0.14, POST, x, (FY - 0.14 + foot) / 2, z));
  }
  // The walls: a core of dark board, faced with boards of their own shades, a few gone (the
  // dark inside shows), a damp foot.
  const T = 0.08;
  p.push(bx(L, EAVE - FY + 0.12, T, BOARD_IN, mx, (EAVE + FY - 0.12) / 2, WZ - T / 2), bx(L, EAVE - FY + 0.12, T, BOARD_IN, mx, (EAVE + FY - 0.12) / 2, -WZ + T / 2));
  const BW = 0.26, y0 = FY - 0.12;
  for (const s of [1, -1]) {
    const n = Math.round(L / BW);
    for (let i = 0; i < n; i++) {
      const x = WX0 + (i + 0.5) * L / n, h = hash(i, s > 0 ? 3 : 4);
      // A board gone, or broken short, on each side.
      if ((s > 0 && i === 9) || (s < 0 && i === 3)) {
        p.push(face(L / n - 0.02, 0.7, BOARDS[0], x, y0 + 0.35, s * (WZ + 0.006), s > 0 ? 0 : PI));
        continue;
      }
      p.push(face(L / n - 0.02, EAVE - y0, BOARDS[Math.floor(h * BOARDS.length)], x, (EAVE + y0) / 2, s * (WZ + 0.006), s > 0 ? 0 : PI));
    }
    // The damp at the foot, and the eaves' shadow line.
    p.push(face(L, 0.3, DAMP, mx, y0 + 0.15, s * (WZ + 0.012), s > 0 ? 0 : PI));
  }
  // The back wall and its gable, boarded up to the roof.
  p.push(...gable(-1, false));
  // The front: the frame round the doorway, the gable over it, the doors.
  p.push(...gable(1, open));

  // The roof: two pitches of tin over the walls, the sheets' ribs as lines down the slope, rust
  // run from the laps and the nail lines, one sheet's corner lifted at the front.
  const run = WZ / Math.cos(PITCH) + 0.32, RL = RX1 - RX0, rmx = (RX0 + RX1) / 2;
  for (const s of [1, -1]) {
    const [z, y] = onRoof(run / 2, s, 0.03);
    p.push(bx(RL, 0.05, run, TIN, rmx, y, z, s * PITCH, 0, 0));
    // The sheets: a seam every 0.8 m, ribs between, a sheet in a different rust.
    const sheets = Math.round(RL / 0.8);
    for (let i = 0; i < sheets; i++) {
      const x = RX0 + (i + 0.5) * RL / sheets, h = hash(i, s > 0 ? 7 : 8);
      // Rust climbing from the eaves in runs, longest where the water sat on the lap.
      if (h < 0.6) p.push(roofBlob(0.12 + h * 0.5, run * (0.15 + h * 0.4), h < 0.2 ? ROOF_RUST_DARK : ROOF_RUST, x + (h - 0.3) * 1.1, run * (0.82 - h * 0.35), s, 0.058, i * 2 + (s > 0 ? 0 : 1)));
      for (const f of [-0.25, 0.25]) p.push(roofPatch(0.04, run, TIN_DARK, x + f * RL / sheets * 1.4, run / 2, s, 0.062));
      p.push(roofPatch(0.05, run, darker(TIN, 0.5), RX0 + i * RL / sheets, run / 2, s, 0.064));
    }
    // Rust running down from the ridge's nails and pooled at the eaves.
    p.push(roofPatch(RL, 0.1, EAVE_RUST, rmx, run - 0.06, s, 0.066));
    [[-1.1, 0.1, 0.9, 0.08], [0.3, 0.2, 0.7, 0.14], [1.2, 0.05, 1.1, 0.1]].forEach(([x, t, l, w], k) => p.push(roofBlob(w, l / 2, ROOF_RUST, x * s, t + l / 2, s, 0.066, 20 + k + (s > 0 ? 0 : 5))));
    // The bargeboards along the gables' slopes.
    for (const x of [RX0 + 0.03, RX1 - 0.03]) {
      const [z0, y0r] = onRoof(0, s, -0.02), [z1, y1r] = onRoof(run, s, -0.02);
      p.push(rod([x, y0r, z0], [x, y1r, z1], 0.16, BOARD_DARK, 0.05));
    }
  }
  // The ridge cap, and the front sheet's corner lifted by the wind.
  p.push(lx(RL + 0.04, 0.08, 0.2, TIN_DARK, rmx, RIDGE + 0.06, 0));
  {
    const [z, y] = onRoof(run - 0.35, 1, 0.12);
    p.push(bx(0.7, 0.03, 0.6, ROOF_RUST, RX1 - 0.3, y, z, PITCH + 0.22, 0.12, 0));
  }
  // The hoist beam out of the gable over the doors, a block and hook on it.
  p.push(bx(0.95, 0.14, 0.14, BOARD_DARK, RX1 + 0.12, RIDGE - 0.3, 0));
  p.push(bx(0.1, 0.16, 0.08, IRON, RX1 + 0.45, RIDGE - 0.45, 0), rod([RX1 + 0.45, RIDGE - 0.52, 0], [RX1 + 0.45, RIDGE - 1.05, 0], 0.025, ROPE, 0.025));
  p.push(bx(0.05, 0.12, 0.04, IRON, RX1 + 0.45, RIDGE - 1.1, 0));
  return p;
}

// A ragged blob lying on the roof's s pitch: rx along x, rl down the slope, t down from the
// ridge, its rim jittered by seed.
function roofBlob(rx: number, rl: number, c: number, x: number, t: number, s: number, out: number, seed: number): Part {
  const n = 5, pos: number[] = [];
  const rim = Array.from({ length: n }, (_, k) => { const a = (k / n) * 2 * PI, j = 0.6 + hash(k, seed) * 0.6; return [Math.cos(a) * rx * j, Math.sin(a) * rl * j]; });
  for (let k = 0; k < n; k++) { const a = rim[k], b = rim[(k + 1) % n]; pos.push(0, 0, 0, a[0], a[1], 0, b[0], b[1], 0); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.rotateX(-PI / 2); g.rotateX(s * PITCH);
  const [z, y] = onRoof(t, s, out);
  return part(g, c, x, y, z);
}
// A plane lying on the roof's s pitch: w along x, l down the slope, t down from the ridge.
function roofPatch(w: number, l: number, c: number, x: number, t: number, s: number, out: number): Part {
  const g = new THREE.PlaneGeometry(w, l); g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g.rotateX(-PI / 2); g.rotateX(s * PITCH);
  const [z, y] = onRoof(t, s, out);
  return part(g, c, x, y, z);
}

// The gable end at x = WX1 (f 1, with the doors) or WX0 (f -1).
function gable(f: number, open: boolean): Part[] {
  const p: Part[] = [];
  const x = f > 0 ? WX1 : WX0, ry = f > 0 ? PI / 2 : -PI / 2, out = V(f, 0, 0);
  const n = 9, BWd = (2 * WZ) / n, y0 = FY - 0.12;
  // The core: a box to the eaves (round the doorway at the front) and the triangle above.
  const tri = [V(x, EAVE, -WZ), V(x, EAVE, WZ), V(x, RIDGE, 0)];
  if (f < 0) p.push(bx(0.08, EAVE - y0, 2 * WZ, BOARD_IN, x + 0.04, (EAVE + y0) / 2, 0));
  else {
    const side = WZ - DW / 2;
    for (const s of [1, -1]) p.push(bx(0.08, EAVE - y0, side, BOARD_IN, x - 0.04, (EAVE + y0) / 2, s * (DW / 2 + side / 2)));
    p.push(bx(0.08, EAVE - FY - DH, DW, BOARD_IN, x - 0.04, (EAVE + FY + DH) / 2, 0));
  }
  p.push(tris([tri], BOARD_IN, out));
  // The boards, each to the roof's line, trapezoids under the bargeboards.
  for (let i = 0; i < n; i++) {
    const z0 = -WZ + i * BWd + 0.01, z1 = z0 + BWd - 0.02, c = BOARDS[Math.floor(hash(i, f > 0 ? 11 : 12) * BOARDS.length)];
    const xo = x + f * 0.006;
    const mz = (z0 + z1) / 2;
    // The front's boards stop at the doorway's head.
    const bot = f > 0 && Math.abs(mz) < DW / 2 ? FY + DH + 0.12 : y0;
    if (f < 0 && i === 6) {
      // A board split off at the back, the dark showing.
      p.push(quad(V(xo, y0, z0), V(xo, y0, z1), V(xo, 1.1, z1), V(xo, 1.1, z0), c, out));
      p.push(quad(V(xo, 1.6, z0), V(xo, 1.6, z1), V(xo, gableY(z1), z1), V(xo, gableY(z0), z0), c, out));
      continue;
    }
    p.push(quad(V(xo, bot, z0), V(xo, bot, z1), V(xo, gableY(z1), z1), V(xo, gableY(z0), z0), c, out));
  }
  p.push(face(2 * WZ, 0.3, DAMP, x + f * 0.012, y0 + 0.15, 0, ry));
  if (f < 0) {
    // A small window at the back, boarded over crossways.
    p.push(face(0.55, 0.45, INK, x - 0.012, 1.45, 0.3, ry));
    p.push(bx(0.04, 0.1, 0.72, BOARD_DARK, x - 0.04, 1.45, 0.3, 0.55, 0, 0), bx(0.04, 0.1, 0.72, BOARDS[1], x - 0.06, 1.45, 0.3, -0.5, 0, 0));
    return p;
  }
  // The loft's opening in the gable, dark.
  p.push(face(0.5, 0.42, INK, x + 0.014, 2.48, 0, ry));
  p.push(bx(0.06, 0.06, 0.62, BOARD_DARK, x + 0.04, 2.25, 0));
  // The doorway's frame: posts and a head, standing proud.
  for (const s of [1, -1]) p.push(bx(0.1, DH + 0.12, 0.12, BOARD_DARK, x + 0.04, FY + (DH + 0.12) / 2, s * (DW / 2 + 0.05)));
  p.push(bx(0.12, 0.14, DW + 0.24, BOARD_DARK, x + 0.05, FY + DH + 0.07, 0));
  // The floor seen through the doorway, and the threshold.
  p.push(flat(1.0, DW, darker(DECK, 0.7), x - 0.5, FY + 0.005, 0), bx(0.12, 0.06, DW, BOARD_DARK, x, FY + 0.02, 0));
  // The doors: two leaves of boards on a Z brace, strap hinges; shut and barred until
  // searched, then swung out over the landing.
  for (const s of [1, -1]) {
    const leaf: Part[] = [];
    const lw = DW / 2 - 0.02;
    // Built at its hinge (z = 0), running towards -s (the middle).
    leaf.push(bx(0.04, DH - 0.04, lw, open ? LEAF_OPEN_DARK : BOARD_IN, 0, DH / 2, -s * lw / 2));
    for (let k = 0; k < 4; k++) leaf.push(face(lw / 4 - 0.02, DH - 0.06, open ? (k % 2 ? LEAF_OPEN : LEAF_OPEN_DARK) : BOARDS[(k + (s > 0 ? 0 : 2)) % BOARDS.length], 0.022, DH / 2, -s * (k + 0.5) * lw / 4, PI / 2));
    for (const y of [0.32, DH - 0.32]) leaf.push(bx(0.05, 0.12, lw - 0.06, BOARD_DARK, 0.045, y, -s * lw / 2));
    leaf.push(rod([0.045, 0.38, -s * 0.06], [0.045, DH - 0.38, -s * (lw - 0.06)], 0.05, BOARD_DARK, 0.1));
    for (const y of [0.32, DH - 0.32]) leaf.push(face(0.4, 0.05, RUST_DARK, 0.072, y, -s * 0.2, PI / 2));
    const hz = s * DW / 2;
    // Open: swung out, nearly flat back against the jetty's side and the wall.
    // Open: swung out wide past the walls and the roof's edge, off its top hinge and sagging.
    p.push(...moved(leaf, x + 0.02, open ? FY - 0.16 : FY, hz, open ? -s * 2.2 : 0, 0, open ? s * 0.06 : 0));
  }
  if (!open) {
    // The bar across the doors in iron hooks, a padlocked hasp.
    p.push(bx(0.08, 0.12, DW + 0.4, BOARDS[3], x + 0.13, FY + 1.05, 0));
    for (const z of [-DW / 2 - 0.1, DW / 2 + 0.1]) p.push(bx(0.06, 0.18, 0.05, IRON, x + 0.1, FY + 1.05, z));
  }
  return p;
}

// ---- The jetty -------------------------------------------------------------------------------

function jetty(open: boolean): Part[] {
  const p: Part[] = [];
  const jl = JX1 - JX0, jm = (JZ0 + JZ1) / 2, jw = JZ1 - JZ0;
  // The stringers under the planks, the posts in pairs down to the bed, slime at the water.
  for (const z of [JZ0 + 0.06, JZ1 - 0.06]) p.push(bx(jl + 0.1, 0.16, 0.1, darker(POST, 0.85), JX0 + jl / 2, DY - 0.12, z));
  const posts = [2.3, 3.7, 5.05, JX1 - 0.08];
  posts.forEach((x, i) => {
    for (const z of [JZ0 - 0.02, JZ1 + 0.02]) {
      const end = i === posts.length - 1, top = end ? (z > 0 ? 0.95 : 0.7) : DY - 0.02;
      const lean = (hash(i, z > 0 ? 21 : 22) - 0.5) * 0.06;
      p.push(pole([x, -0.95, z], [x + lean, top, z], 0.08, POST, end ? 5 : 4, end ? 'top' : 'none'));
      p.push(pole([x + lean * 0.4, WATER - 0.05, z], [x + lean * 0.4, WATER + 0.16, z], 0.093, SLIME, end ? 5 : 4, 'none'));
    }
    // A cross brace below the deck.
    if (i < posts.length - 1) p.push(rod([x, DY - 0.2, JZ0 - 0.02], [x, WATER + 0.1, JZ1 + 0.02], 0.07, darker(POST, 0.8), 0.05));
  });
  // The planks across, each its own shade, one gone and one broken short, one sagging.
  // Shades go in runs of a few planks (a repair, a stretch out of the sun), not plank by plank.
  const PW = 0.2, GAP = 0.012, n = Math.floor(jl / (PW + GAP));
  for (let i = 0; i < n; i++) {
    const x = JX0 + 0.1 + i * (PW + GAP), h = hash(i, 31), c = DECKS[Math.floor(hash(Math.floor((i + 2) / 5), 32) * DECKS.length)];
    if (i === 11) continue;
    if (i === 16) { p.push(lx(PW, 0.04, jw * 0.45, c, x, DY - 0.02, JZ0 + jw * 0.225)); continue; }
    if (i === 7) { p.push(lx(PW, 0.04, jw, c, x, DY - 0.05, jm, 0.12, 0, 0)); continue; }
    p.push(lx(PW, 0.04, jw + (h - 0.5) * 0.1, c, x, DY - 0.02, jm + (h - 0.5) * 0.05, 0, (h - 0.5) * 0.04, 0));
  }
  // The mooring post's rope coiled over it, a cleat on the deck, the boat's painter to it.
  const mz = JZ0 - 0.02, mx = JX1 - 0.08;
  p.push(pole([mx, 0.5, mz], [mx, 0.62, mz], 0.1, ROPE, 6, 'top'));
  p.push(bx(0.22, 0.05, 0.06, IRON, 4.3, DY + 0.025, JZ0 + 0.08));
  // The boat tied on the -z side, its painter from the stem to the post and a stern line to
  // the cleat.
  p.push(...moved(rowboat(HULL, darker(HULL_IN, 0.72), true), 4.35, WATER - 0.16, -0.98, 0.06, 0, 0.04));
  p.push(rod([5.95, WATER + 0.42, -0.98], [mx, 0.56, mz], 0.035, ROPE, 0.035));
  p.push(rod([2.82, WATER + 0.36, -0.9], [4.2, DY + 0.04, JZ0 + 0.08], 0.035, ROPE, 0.035));
  // The old boat, half sunk off the other side: stern and a gunwale above the water, swamped.
  p.push(...moved(rowboat(OLD_HULL, darker(HULL_IN, 0.8), false), 3.9, WATER - 0.12, 2.0, -0.5, 0.22, -0.3));
  // Its waterline: the murk lying flat round the swamped bow, the stern standing out of it.
  p.push(spot(1, SLIME, 4.55, WATER + 0.012, 1.62, 1.0, 0.6, 7, 0.5));
  // An oar adrift by it, and a buoy on its line by the end.
  p.push(rod([4.3, WATER + 0.01, 2.8], [5.6, WATER + 0.01, 2.6], 0.05, lighter(HULL_IN, 0.1), 0.06), bx(0.45, 0.02, 0.13, lighter(HULL_IN, 0.1), 5.8, WATER + 0.01, 2.57, 0, 0.15, 0));
  p.push(pole([6.9, WATER - 0.05, 1.4], [6.9, WATER + 0.16, 1.4], 0.13, FLOAT, 6, 'top'), pole([6.9, WATER + 0.16, 1.4], [6.9, WATER + 0.36, 1.4], 0.025, IRON, 4, 'top'));
  if (open) {
    // Searched: the bar thrown down on the landing, a tackle box pulled out and opened.
    p.push(bx(DW + 0.4, 0.08, 0.12, BOARDS[3], JX0 + 0.5, DY + 0.04, JZ1 - 0.15, 0, 0.35, 0));
    // The tackle box in a yellow gone a little dull, the one bright thing a searched one shows.
    p.push(lx(0.46, 0.2, 0.28, TACKLE, JX0 + 0.9, DY + 0.1, JZ0 + 0.4, 0, -0.3, 0));
    p.push(bx(0.46, 0.03, 0.28, TACKLE, JX0 + 0.85, DY + 0.3, JZ0 + 0.22, 1.2, -0.3, 0));
    p.push(flat(0.38, 0.2, INK, JX0 + 0.9, DY + 0.205, JZ0 + 0.4, -0.3));
    p.push(lx(0.08, 0.03, 0.05, FLOAT, JX0 + 1.3, DY + 0.015, JZ0 + 0.55), lx(0.06, 0.03, 0.1, PAL.steelLit, JX0 + 0.55, DY + 0.015, JZ0 + 0.65));
  }
  return p;
}

// ---- What hangs on the walls and lies about -----------------------------------------------

function dressing(open: boolean): Part[] {
  const p: Part[] = [];
  // The yard: trodden mud round the shed and down to the landing, damp dark at the bank.
  p.push(spot(1, YARD, -0.4, 0.02, 0, 1.95, 1.5, 8, PI / 8));
  p.push(spot(0.9, darker(PAL.groundDark, 0.9), -1.9, 0.024, -0.7, 1.2, 0.8, 7, 0.4));
  p.push(spot(0.6, MUD, -2.0, 0.026, 0.9, 1, 0.7, 6));
  // The +z side: a net hung in swags from three pegs, its corks along the top, an orange float
  // tied in it.
  const nz = WZ + 0.03;
  const top = [V(-1.2, 1.75, nz), V(-0.4, 1.85, nz), V(0.4, 1.78, nz)];
  const low = [V(-1.25, 0.75, nz + 0.02), V(-0.8, 1.1, nz + 0.02), V(-0.35, 0.85, nz + 0.03), V(0.1, 1.2, nz + 0.02), V(0.45, 0.95, nz + 0.02)];
  p.push(tris([[top[0], low[0], low[1]], [top[0], low[1], low[2]], [top[0], low[2], top[1]], [top[1], low[2], low[3]], [top[1], low[3], top[2]], [top[2], low[3], low[4]]], NET, V(0, 0, 1)));
  for (const t of top) p.push(bx(0.06, 0.06, 0.1, BOARD_DARK, t.x, t.y + 0.02, nz));
  for (let i = 0; i < 6; i++) p.push(face(0.08, 0.06, CORK, -1.15 + i * 0.3, 1.74 + (i % 2) * 0.05, nz + 0.012));
  p.push(part(cyl(0.13, 0.13, 0.32, 6), FLOAT, -0.55, 1.05, nz + 0.12, 0, 0, 0.3));
  // The -z side: a life ring on a nail, two oars and a pole leaning on the wall, a crate.
  const rz = -WZ - 0.05;
  const ring = new THREE.TorusGeometry(0.26, 0.07, 3, 8); ring.deleteAttribute('uv'); ring.deleteAttribute('normal');
  p.push(part(ring, RING, 0.55, 1.45, rz, 0, 0, PI / 8));
  for (const a of [0, PI / 2, PI, 1.5 * PI]) p.push(face(0.1, 0.15, RING_PALE, 0.55 + Math.cos(a + PI / 8) * 0.26, 1.45 + Math.sin(a + PI / 8) * 0.26, rz - 0.075, PI, a + PI / 8 + PI / 2));
  for (const [x, lean] of [[-0.6, 0.2], [-0.35, 0.26]]) {
    p.push(rod([x, 0.05, rz - 0.3], [x + 0.25, 2.0, rz - 0.04], 0.05, lighter(HULL_IN, 0.1), 0.05));
    p.push(bx(0.13, 0.5, 0.02, lighter(HULL_IN, 0.38), x + 0.02, 0.28, rz - 0.28, lean, 0, -0.13));
  }
  p.push(rod([-1.3, 0.02, rz - 0.45], [-0.9, 2.3, rz - 0.04], 0.04, BOARD_DARK, 0.04));
  p.push(bx(0.5, 0.36, 0.4, darker(BOARDS[3], 0.85), -1.15, 0.18, rz - 0.35, 0, 0.2, 0));
  p.push(face(0.42, 0.02, BOARD_IN, -1.15, 0.2, rz - 0.56, PI));
  // At the back: a rusted drum and a fuel can, a coil of rope.
  p.push(part(cyl(0.29, 0.29, 0.86, 7, 'top'), RUST, WX0 - 0.45, 0.43, 0.75));
  p.push(spot(0.22, RUST_DARK, WX0 - 0.45, 0.865, 0.75, 1, 1, 7));
  p.push(bx(0.16, 0.3, 0.26, PAL.medRed, WX0 - 0.3, 0.15, 0.25, 0, 0.3, 0));
  p.push(part(cyl(0.24, 0.24, 0.1, 7, 'top'), darker(ROPE, 0.8), WX0 - 0.4, 0.05, -0.4));
  p.push(part(cyl(0.1, 0.1, 0.11, 6, 'top'), darker(ROPE, 0.5), WX0 - 0.4, 0.055, -0.4));
  void open;
  return p;
}

// The boathouse, in tiles, facing +x.
export function boathouse(open: boolean): Part[] {
  const p = [...shed(open), ...jetty(open), ...dressing(open)];
  for (const q of p) q.geo.scale(M, M, M);
  return p;
}
