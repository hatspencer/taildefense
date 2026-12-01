import * as THREE from 'three/webgpu';
import { clamp, mix, mrt, output, positionLocal, positionWorld, sin, step, time, vec3, vec4 } from 'three/tsl';
import { type SiteDef, SiteKind, walled } from '../protocol';
import { blend, darker, lighter, PAL } from './palette';
import { box, cyl, dodeca, merge, part, torus, type Part } from './util';

// The radio station and the power line, far out from the base: a radio mast with a bunker
// under it, and a line of electricity pylons marching across the map to a substation.
//
// Four props for loot.ts (PROPS, under their site kinds' prop slots), built in tiles like the
// church and the windmill, standing on y = 0, facing +x, centred on the site's spot. The host
// makes them solid by these footprints (half-length along the site's yaw x half-width across
// it, in tiles, the convention of wreckHalf in internal/game/wreck.go); every model keeps its
// solid body inside them:
//   29 SiteBunker      lootable, 1.2 x 0.9: a concrete bunker half sunk in an earth bank, its
//                      blast door on +x. Searched: the door stands open on a lit stairwell.
//   30 SiteMast        a round foot of radius 0.7: a red-and-white lattice mast on guys, its
//                      switch cabinet on +x. Open is "on": the switch thrown for a supply drop,
//                      the beacons blinking and the cabinet lit.
//   37 SitePylon       scenery, 0.8 x 0.8: a rusted lattice pylon, its arms across the line
//                      (along z), the line running along x. Open is the same pylon with an arm
//                      snapped and hanging (scenery is never searched, so the sim or a wiring
//                      step chooses it, default).
//   38 SiteSubstation  scenery, 1.6 x 1.2: a fenced transformer yard, the line coming in over
//                      its gantry on -x, its gate on +x, one transformer blown.
// The guy wires' anchors stand about 4 tiles out from the mast and the cable conduits run a
// tile past the bunker's back: view only, not solid.
//
// RadioLayer draws what a prop cannot: the beacons' blink and the lit cabinet and stairwell
// (one additive mesh a kind, laid by site state, blinking in the shader), and the wires
// between consecutive pylons and on into a substation. powerWires and powerLine build those
// wires for any pair of pylon positions. radioDressing() is the loose dressing for wasteland.ts.

const SiteBunker = SiteKind.Bunker, SiteMast = SiteKind.Mast, SitePylon = SiteKind.Pylon, SiteSubstation = SiteKind.Substation;
const RADIO_SITES = new Set([SiteBunker, SiteMast, SitePylon, SiteSubstation]);

const PI = Math.PI;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

function hash(i: number, s: number): number {
  let h = Math.imul(i * 374761393 + s * 668265263, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Colours. The steel is old galvanising gone to rust; the mast's paint is aviation red and
// white faded and dirtied; the concrete the base's.
const CONC = PAL.concrete, CONC_DARK = darker(PAL.concrete, 0.78), CONC_STAIN = blend(PAL.concrete, PAL.dirtDark, 0.5);
const GALV = blend(PAL.steel, 0x8a8a7c, 0.4), RUSTY = blend(PAL.steel, PAL.rust, 0.42), RUST = PAL.rust, RUST_DARK = darker(PAL.rust, 0.7);
const MAST_RED = 0x9a3424, MAST_RED_DIRTY = 0x7e3222, MAST_WHITE = 0xbdb59a, MAST_WHITE_DIRTY = 0xa39b80;
const IRON = PAL.steelDark, INK = PAL.inkWarm, SOOT = 0x2a2620, CHAR = 0x1f1b15;
const GLASS_INS = 0x4e6c5e, GLASS_INS_LIT = 0x67877a, CERAMIC = 0x6e3e26, CERAMIC_LIT = 0x88563a;
const EARTH = PAL.dirt, EARTH_DARK = PAL.dirtDark, TURF = PAL.grass, TURF_DARK = PAL.grassDark, DRY = blend(PAL.grass, PAL.groundDry, 0.55);
const DRAB = 0x56583c, DRAB_DARK = darker(0x56583c, 0.72), HAZARD = PAL.hardHat, LAMP_OFF = 0x4a1a12, LIT = 0xc8b07a, LIT_DIM = 0x9a8458;
const WIRE = 0x2a2824, WIRE_LIT = 0x3c3a34, GUY = 0x4a4a42;
// The power line's wires drawn as lines: lit by nothing, so a shade under the wire's dark lit.
const WIRE_LINE = 0x221e17;

// ---- Building blocks ----

const bx = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => part(box(w, h, d), c, x, y, z, rx, ry, rz);
const cy = (r: number, h: number, c: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, seg = 8, r2 = r) => part(cyl(r, r2, h, seg), c, x, y, z, rx, ry, rz);

// A square tube t across from a to b, open at its ends (8 triangles): the lattice's members.
function bar(a: THREE.Vector3, b: THREE.Vector3, t: number, c: number): Part {
  const d = b.clone().sub(a), len = d.length();
  const g = new THREE.CylinderGeometry(t * 0.7071, t * 0.7071, len, 4, 1, true);
  g.rotateY(PI / 4);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return { geo: g, color: c };
}
// A round wire r thick from a to b, three-sided and open (6 triangles).
function strand(a: THREE.Vector3, b: THREE.Vector3, r: number, c: number): Part {
  const d = b.clone().sub(a), len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, 3, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return { geo: g, color: c };
}

// Parts moved by a matrix.
function moved(ps: Part[], m: THREE.Matrix4): Part[] {
  for (const p of ps) p.geo.applyMatrix4(m);
  return ps;
}
// Turned about a pivot.
function swing(ps: Part[], px: number, py: number, pz: number, rx: number, ry: number, rz: number): Part[] {
  return moved(ps, new THREE.Matrix4().makeTranslation(px, py, pz)
    .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)))
    .multiply(new THREE.Matrix4().makeTranslation(-px, -py, -pz)));
}

// A box w by d at the foot narrowing to w1 by d1 at its top, h high, on y = 0: banks, plinths.
function frustum(w: number, d: number, w1: number, d1: number, h: number, seg = 0): THREE.BufferGeometry {
  // With seg, round: a cylinder of seg sides squashed to the same w by d.
  const g = seg ? new THREE.CylinderGeometry(0.5, 0.5, h, seg).scale(w, 1, d) : box(w, h, d);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const top = p.getY(i) > 0;
    p.setXYZ(i, p.getX(i) * (top ? w1 / w : 1), p.getY(i) + h / 2, p.getZ(i) * (top ? d1 / d : 1));
  }
  return g;
}

// The same surface seen from its back: a dish's inside.
function flipped(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g.clone();
  const p = n.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i += 3) {
    const x = p.getX(i + 1), y = p.getY(i + 1), z = p.getZ(i + 1);
    p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
    p.setXYZ(i + 2, x, y, z);
  }
  n.deleteAttribute('normal'); n.deleteAttribute('uv');
  return n;
}
// A dish r across its rim, `deep` of a half sphere, opening along +y with its rim at y = 0,
// both sides drawn.
function dish(r: number, deep: number, c: number, seg = 8): Part[] {
  const th = Math.asin(Math.min(1, deep)) , R = r / Math.sin(th);
  const g = new THREE.SphereGeometry(R, seg, 2, 0, 2 * PI, PI - th, th);
  g.deleteAttribute('uv');
  g.translate(0, R * Math.cos(th), 0);
  return [{ geo: flipped(g), color: c }, { geo: g, color: darker(c, 0.8) }];
}

// ---- 30: the radio mast ----

// The lattice: three legs RL from the middle, the plinth's top, the lattice's top, its bands.
const PLINTH = 0.32, RL = 0.3, MAST_TOP = 12.0, BANDS = 11;
// Where a leg stands at angle k (0..2): the first leg towards the cabinet's side.
const legA = (k: number) => PI / 6 + k * 2 * PI / 3;
const legAt = (k: number, y: number, r = RL) => V(Math.cos(legA(k)) * r, y, Math.sin(legA(k)) * r);
// The beacons: one at the top (the one that matters), one half way up on a leg.
export const MAST_BEACON = { x: 0, y: MAST_TOP + 0.2, z: 0 };
const MID_BEACON = 6.4;
// The guys: from these heights on each leg to an anchor this far out, under it.
const GUY_Y = [5.0, 9.8], GUY_R = 4.1;
// The cabinet with the switch, at the foot on +x, a little towards the camera's side (+z).
const CAB = { x: 1.0, z: 0.32, w: 0.34, h: 0.92, d: 0.6 };

export function mastProp(on: boolean): Part[] {
  const p: Part[] = [];
  // The plinth: a round concrete foot, a dark ring of grime at its base, the legs' shoes.
  p.push(part(frustum(1.35, 1.35, 1.15, 1.15, PLINTH), CONC, 0, 0, 0, 0, PI / 8, 0));
  p.push(cy(0.69, 0.08, CONC_STAIN, 0, 0.04, 0, 0, 0, 0, 8, 0.71));
  for (let k = 0; k < 3; k++) { const s = legAt(k, PLINTH + 0.06); p.push(bx(0.2, 0.12, 0.2, IRON, s.x, s.y, s.z, 0, -legA(k), 0)); }
  // The lattice in bands of red and white, red at the top and the foot; the paint dirtier low
  // down. Each band: its three legs, a ring at its foot and a diagonal across each face, the
  // diagonals turning the other way band to band.
  const bh = (MAST_TOP - PLINTH) / BANDS;
  for (let b = 0; b < BANDS; b++) {
    const y0 = PLINTH + b * bh, y1 = y0 + bh, red = b % 2 === 0, low = b < 3;
    const c = red ? (low ? MAST_RED_DIRTY : MAST_RED) : (low ? MAST_WHITE_DIRTY : MAST_WHITE);
    for (let k = 0; k < 3; k++) {
      p.push(bar(legAt(k, y0 - 0.02), legAt(k, y1 + 0.02), 0.1, c));
      const a = legAt(k, y0), n = legAt((k + 1) % 3, y0), a1 = legAt(k, y1), n1 = legAt((k + 1) % 3, y1);
      if (b % 2 === 0 || b === BANDS - 1) p.push(strand(a, n, 0.035, c));
      p.push(b % 2 ? strand(a, n1, 0.032, c) : strand(n, a1, 0.032, c));
    }
  }
  // Rust run down the white from the bolts, on the faces towards the camera.
  for (const [k, b] of [[0, 1], [0, 5]]) {
    const at = legAt(k, PLINTH + (b + 0.5) * bh, RL + 0.03);
    p.push(bx(0.035, bh * 0.7, 0.035, RUST, at.x, at.y, at.z));
  }
  // The rest platform two thirds up, and the ladder's cage hoops round one face.
  p.push(part(cyl(0.62, 0.62, 0.05, 3), IRON, 0, 8.45, 0, 0, -PI / 6 + PI, 0));
  for (let k = 0; k < 3; k++) p.push(strand(legAt(k, 8.8, 0.62), legAt((k + 1) % 3, 8.8, 0.62), 0.025, IRON));
  // Dishes on the mast: a big one looking out towards the camera's side and a smaller one away,
  // each on a strut from the legs with its feed arm.
  p.push(...mastDish(0.5, 7.8, 0.6, 1.05));
  p.push(...mastDish(0.36, 9.9, -2.3, 0.85));
  // Panel antennas round the top, a sector each, and a yagi or two pointing off.
  for (let k = 0; k < 3; k++) {
    const a = legA(k) + PI / 3, r = RL * 0.55 + 0.12;
    p.push(bx(0.08, 0.85, 0.28, k === 1 ? MAST_WHITE_DIRTY : 0x9e9a88, Math.cos(a) * r, 10.95, Math.sin(a) * r, 0, -a, 0));
    p.push(bx(0.04, 0.05, 0.04, IRON, Math.cos(a) * (r - 0.06), 10.55, Math.sin(a) * (r - 0.06), 0, -a, 0));
  }
  const yagi = (y: number, a: number, len: number) => {
    const s = V(Math.cos(a) * 0.3, y, Math.sin(a) * 0.3), e = V(Math.cos(a) * (0.3 + len), y, Math.sin(a) * (0.3 + len));
    p.push(bar(s, e, 0.045, GALV));
    for (let i = 1; i <= 3; i++) {
      const m = s.clone().lerp(e, i / 3.4), w = 0.32 - i * 0.05;
      p.push(strand(m.clone().add(V(-Math.sin(a) * w, 0, Math.cos(a) * w)), m.clone().add(V(Math.sin(a) * w, 0, -Math.cos(a) * w)), 0.02, GALV));
    }
  };
  yagi(9.45, 0.3, 1.1);
  yagi(7.1, 3.6, 0.9);
  // The top: a cap plate, the beacon in its cage, the lightning rod and a whip above.
  p.push(part(cyl(0.38, 0.38, 0.06, 3), IRON, 0, MAST_TOP + 0.03, 0, 0, -PI / 6 + PI, 0));
  p.push(cy(0.11, 0.2, on ? 0x8a2a18 : LAMP_OFF, 0, MAST_BEACON.y, 0, 0, 0, 0, 6));
  p.push(cy(0.13, 0.03, IRON, 0, MAST_BEACON.y + 0.12, 0, 0, 0, 0, 6));
  p.push(bar(V(0, MAST_TOP + 0.3, 0), V(0, MAST_TOP + 1.3, 0), 0.04, GALV));
  p.push(bar(legAt(0, MAST_TOP), legAt(0, MAST_TOP + 0.9, RL * 0.8), 0.035, GALV));
  // The half-way beacon on its bracket.
  const mb = legAt(1, MID_BEACON, RL + 0.14);
  p.push(cy(0.08, 0.15, on ? 0x8a2a18 : LAMP_OFF, mb.x, MID_BEACON, mb.z, 0, 0, 0, 6));
  p.push(bar(legAt(1, MID_BEACON - 0.09), V(mb.x, MID_BEACON - 0.09, mb.z), 0.04, IRON));
  // The guys, from two heights on each leg down to its anchor block out on the ground.
  for (let k = 0; k < 3; k++) {
    const a = legA(k), ax = Math.cos(a) * GUY_R, az = Math.sin(a) * GUY_R;
    for (const y of GUY_Y) p.push(strand(legAt(k, y), V(ax, 0.32, az), 0.02, GUY));
    p.push(part(frustum(0.55, 0.42, 0.42, 0.3, 0.3), CONC, ax, 0, az, 0, -a, 0));
  }
  // The switch cabinet at the foot, on its pad, a conduit from it into the plinth, and the big
  // lever on the side towards the camera: up, off; thrown down, on.
  const { x: cx, z: cz, w: cw, h: ch, d: cd } = CAB;
  p.push(bx(cw + 0.2, 0.08, cd + 0.2, CONC_DARK, cx, 0.04, cz));
  p.push(bx(cw, ch, cd, DRAB, cx, 0.08 + ch / 2, cz));
  p.push(bx(cw + 0.06, 0.05, cd + 0.06, DRAB_DARK, cx - 0.01, 0.08 + ch + 0.02, cz));
  // Its doors on the front (+x): a seam between them, louvres low, a handle, a stencilled plate.
  p.push(bx(0.02, ch - 0.1, 0.02, INK, cx + cw / 2 + 0.005, 0.08 + ch / 2, cz));
  p.push(bx(0.02, 0.12, 0.2, INK, cx + cw / 2 + 0.01, 0.3, cz - 0.16));
  p.push(bx(0.04, 0.12, 0.03, IRON, cx + cw / 2 + 0.02, 0.62, cz + 0.06));
  p.push(bx(0.015, 0.1, 0.14, HAZARD, cx + cw / 2 + 0.01, 0.82, cz + 0.17));
  // The lit window over the switch: dark glass off, pale lit on (the glow is RadioLayer's).
  p.push(bx(0.02, 0.1, 0.16, on ? LIT : 0x2e3430, cx + cw / 2 + 0.01, 0.82, cz - 0.15));
  // A rust run from the roof, the paint gone at a corner.
  p.push(bx(0.012, 0.35, 0.05, RUST, cx + cw / 2 + 0.006, 0.8, cz + 0.28));
  // The conduit back into the plinth, and a cable tray off to -x towards the bunker.
  p.push(cy(0.05, 0.5, IRON, cx - 0.18, 0.06, cz - 0.1, 0, 0, PI / 2, 5));
  p.push(bx(0.9, 0.05, 0.12, RUSTY, -1.05, 0.04, 0.2, 0, 0.15, 0));
  // The lever's hub on the +z side, the arm and its red grip.
  const hx = cx + 0.02, hy = 0.6, hz = cz + cd / 2 + 0.03;
  p.push(cy(0.07, 0.06, IRON, hx, hy, hz, PI / 2, 0, 0, 6));
  const arm = [bx(0.05, 0.46, 0.04, GALV, hx, hy + 0.23, hz + 0.04), bx(0.075, 0.13, 0.075, PAL.medRed, hx, hy + 0.48, hz + 0.04)];
  p.push(...swing(arm, hx, hy, hz, 0, 0, on ? -2.3 : 0.35));
  // A warning plate on the plinth towards the camera: yellow, a dark triangle on it.
  p.push(bx(0.2, 0.2, 0.02, HAZARD, -0.15, 0.17, 0.66, 0, 0.35, 0));
  p.push(part(new THREE.CylinderGeometry(0.075, 0.075, 0.025, 3), INK, -0.15, 0.17, 0.665, PI / 2, 0.35, 0));
  // At the foot: a panel antenna fallen off, a coil of cable.
  p.push(bx(0.85, 0.07, 0.28, 0x8e8a78, -1.0, 0.04, -0.75, 0, 0.6, 0.04));
  return p;
}

// A dish on the mast at height y, turned to angle a round it, r across its rim, its back on a
// strut to the lattice and a feed arm out in front of it.
function mastDish(r: number, y: number, a: number, out: number): Part[] {
  const ps = dish(r, 0.5, 0xb2ad98, 6);
  // Built opening along +y; tipped to look out along +x, then turned round the mast.
  const m = new THREE.Matrix4().makeRotationY(-a).multiply(new THREE.Matrix4().makeTranslation(out, y, 0)).multiply(new THREE.Matrix4().makeRotationZ(-PI / 2 + 0.08));
  const feed = [
    strand(V(0, r * 0.35, r * 0.9), V(0, r * 0.95, 0), 0.02, GALV),
    strand(V(0, r * 0.35, -r * 0.9), V(0, r * 0.95, 0), 0.02, GALV),
    bx(0.08, 0.1, 0.08, 0x8e8a78, 0, r * 0.98, 0),
  ];
  const back = [bx(0.12, 0.12, 0.12, IRON, 0, -0.04, 0)];
  const ps2 = moved([...ps, ...feed, ...back], m);
  const sm = V(Math.cos(a) * (out - 0.06), y, Math.sin(a) * (out - 0.06));
  ps2.push(bar(V(Math.cos(a) * RL * 0.6, y, Math.sin(a) * RL * 0.6), sm, 0.06, IRON));
  return ps2;
}

// ---- 29: the bunker ----

// The door on the +x face: its middle across (z), its sill's height, its size.
const DOOR = { x: 1.02, z: 0.05, sill: 0.26, w: 0.62, h: 0.86 };

export function bunkerProp(open: boolean): Part[] {
  const p: Part[] = [];
  // The earth bank over its back and sides, turfed on top, the bunker's roof slab showing
  // through at the front.
  p.push(part(frustum(2.5, 1.95, 1.2, 0.95, 0.8, 10), EARTH, -0.15, 0, 0, 0, PI / 10, 0));
  p.push(part(frustum(1.22, 0.97, 0.9, 0.65, 0.28, 10), blend(TURF, PAL.groundDry, 0.3), -0.15, 0.79, 0, 0, PI / 10, 0));
  p.push(part(frustum(1.6, 1.3, 1.25, 1.0, 0.3, 10), blend(EARTH, TURF, 0.45), -0.15, 0.5, 0, 0, PI / 10 + 0.1, 0));
  // Grass grown over it in tufts, darker earth slumped at its foot.
  for (const [x, z, s, c] of [[-0.6, 0.35, 0.22, DRY], [0.05, -0.3, 0.18, TURF_DARK], [-0.4, -0.4, 0.2, TURF], [-0.85, -0.1, 0.16, DRY], [0.2, 0.3, 0.14, TURF_DARK]] as const) {
    p.push(part(new THREE.OctahedronGeometry(s, 0), c, x, 1.06, z, 0, x * 3, 0, 1.3, 0.4, 1));
  }
  for (const [x, z, s] of [[-1.05, 0.7, 0.24], [0.45, -0.88, 0.22], [-0.9, -0.8, 0.2], [0.6, 0.86, 0.2]] as const) p.push(part(new THREE.OctahedronGeometry(s, 0), EARTH_DARK, x, 0.06, z, 0, x * 5, 0, 1.4, 0.45, 1.1));
  // The concrete face: the block proud of the bank, the roof slab with its lip, the wing walls
  // stepping down either side.
  p.push(bx(0.5, 1.28, 1.36, CONC, 0.74, 0.64, 0));
  p.push(bx(0.62, 0.14, 1.5, lighter(CONC, 0.08), 0.76, 1.33, 0));
  p.push(bx(0.66, 0.04, 1.54, CONC_DARK, 0.76, 1.25, 0));
  for (const s of [1, -1]) {
    const wing = new THREE.Shape();
    wing.moveTo(0.5, 0); wing.lineTo(1.18, 0); wing.lineTo(1.18, 0.34); wing.lineTo(0.5, 1.15);
    const g = new THREE.ExtrudeGeometry(wing, { depth: 0.16, bevelEnabled: false, curveSegments: 1 });
    g.deleteAttribute('uv');
    p.push(part(g, s > 0 ? CONC : CONC_DARK, 0, 0, s > 0 ? 0.68 : -0.84));
  }
  // Water stains run down from the lip, moss low on the wings.
  for (const [z, h] of [[-0.52, 0.5], [0.44, 0.7], [0.55, 0.35]]) p.push(bx(0.02, h, 0.07, CONC_STAIN, 1.0, 1.24 - h / 2, z));
  p.push(bx(0.4, 0.12, 0.02, TURF_DARK, 0.95, 0.12, 0.85), bx(0.3, 0.1, 0.02, TURF_DARK, 0.9, 0.1, -0.85));
  // The doorway: its hazard-striped steel frame round a dark (or lit) opening, the raised
  // sill of a blast door.
  const { x: dx, z: dz, sill, w, h } = DOOR, top = sill + h;
  p.push(bx(0.06, 0.08, w + 0.2, HAZARD, dx, top + 0.04, dz));
  p.push(bx(0.07, sill, w + 0.2, CONC_DARK, dx + 0.01, sill / 2, dz));
  p.push(bx(0.06, 0.05, w + 0.2, IRON, dx + 0.02, sill + 0.01, dz));
  for (const s of [1, -1]) p.push(bx(0.06, h, 0.08, HAZARD, dx, sill + h / 2, dz + s * (w / 2 + 0.06)));
  for (let i = 0; i < 4; i++) for (const s of [1, -1]) p.push(bx(0.064, 0.06, 0.084, INK, dx, sill + 0.12 + i * 0.22, dz + s * (w / 2 + 0.06), 0.6, 0, 0));
  for (let i = 0; i < 4; i++) p.push(bx(0.064, 0.084, 0.06, INK, dx, top + 0.04, dz - 0.3 + i * 0.2, 0, 0, 0));
  if (!open) {
    p.push(bx(0.04, h, w, INK, dx - 0.02, sill + h / 2, dz));
    p.push(...blastDoor(dx + 0.04, dz));
  } else {
    // The stairwell beyond, lit from a bulb over it: the lit back wall, the sides falling
    // to shade, the steps going down and in.
    p.push(bx(0.03, h, w, LIT, dx - 0.5, sill + h / 2, dz));
    for (const s of [1, -1]) p.push(bx(0.5, h, 0.03, LIT_DIM, dx - 0.25, sill + h / 2, dz + s * w / 2));
    p.push(bx(0.5, 0.03, w, darker(LIT_DIM, 0.75), dx - 0.25, top - 0.015, dz));
    for (let i = 0; i < 4; i++) {
      const sx = dx - 0.06 - i * 0.12, sy = sill - 0.02 - i * 0.06;
      p.push(bx(0.12, 0.04, w - 0.04, i % 2 ? LIT_DIM : LIT, sx, sy, dz));
      p.push(bx(0.02, 0.06, w - 0.04, darker(LIT_DIM, 0.6), sx + 0.06, sy - 0.03, dz));
    }
    p.push(bx(0.06, 0.06, 0.06, 0xe0d4a0, dx - 0.3, top - 0.07, dz));
    // The door swung right open on its hinges, against the wing wall.
    p.push(...swing(blastDoor(dx + 0.04, dz), dx + 0.04, 0, dz - w / 2 - 0.02, 0, 1.75, 0));
    // What was carried out: a crate broken open, papers, an empty can.
    p.push(bx(0.3, 0.22, 0.24, PAL.olive, 1.45, 0.11, 0.62, 0, 0.4, 0), bx(0.3, 0.03, 0.24, PAL.oliveDark, 1.62, 0.25, 0.75, 0.9, 0.4, 0));
    for (const [x, z, r] of [[1.4, 0.15, 0.3], [1.6, -0.1, 1.1], [1.3, 0.35, 2.0]]) p.push(bx(0.12, 0.008, 0.16, 0xb8b096, x, 0.01, z, 0, r, 0));
    p.push(cy(0.05, 0.12, RUSTY, 1.55, 0.05, 0.3, PI / 2, 0.8, 0, 6));
  }
  // A cage lamp over the door.
  p.push(bx(0.1, 0.06, 0.1, IRON, dx + 0.07, top + 0.17, dz + 0.42));
  p.push(cy(0.04, 0.07, open ? 0xd8c890 : 0x5a5a48, dx + 0.07, top + 0.11, dz + 0.42, 0, 0, 0, 6));
  // The vents on the bank: a mushroom cowl, and a gooseneck turned down against the rain.
  p.push(cy(0.07, 0.42, GALV, -0.45, 1.25, 0.32, 0, 0, 0, 6));
  p.push(cy(0.2, 0.1, RUSTY, -0.45, 1.5, 0.32, 0, 0, 0, 8, 0.12));
  p.push(cy(0.21, 0.02, RUST_DARK, -0.45, 1.44, 0.32, 0, 0, 0, 8));
  p.push(cy(0.065, 0.36, GALV, -0.6, 1.2, -0.3, 0, 0, 0, 6));
  p.push(bar(V(-0.6, 1.37, -0.3), V(-0.42, 1.5, -0.3), 0.12, GALV));
  p.push(bar(V(-0.42, 1.5, -0.3), V(-0.3, 1.36, -0.3), 0.12, RUSTY));
  p.push(cy(0.08, 0.04, INK, -0.3, 1.33, -0.3, 0, 0, 0, 6));
  // The conduits: two pipes out of the bank's back, on clamps along the ground, towards the mast.
  for (const [z, c] of [[-0.62, IRON], [-0.48, RUSTY]] as const) {
    p.push(bar(V(-0.95, 0.06, z), V(-1.75, 0.06, z - 0.08), 0.07, c));
    p.push(bar(V(-1.75, 0.06, z - 0.08), V(-1.95, -0.06, z - 0.1), 0.07, c));
  }
  for (const x of [-1.15, -1.5]) p.push(bx(0.05, 0.08, 0.3, RUST_DARK, x, 0.05, -0.58));
  p.push(bx(0.2, 0.26, 0.14, DRAB, -0.95, 0.15, -0.55));
  // Sandbags on the door's open side, a few slumped.
  for (const [x, y, z, r] of [[1.32, 0.09, -0.7, 0.2], [1.36, 0.09, -0.42, -0.1], [1.33, 0.24, -0.56, 0.1]] as const) {
    p.push(part(dodeca(0.15), r > 0 ? PAL.canvas : darker(PAL.canvas, 0.85), x, y, z, 0, r, 0, 0.9, 0.55, 1.4));
  }
  return p;
}

// The blast door, closed in the doorway at x, its middle at z: a thick steel slab with its
// edge banded, a wheel, the dogs on its lock side and the hinges on -z.
function blastDoor(x: number, z: number): Part[] {
  const { sill, w, h } = DOOR, y = sill + h / 2;
  const ps = [
    bx(0.1, h - 0.04, w - 0.04, RUSTY, x, y, z),
    bx(0.03, h - 0.2, w - 0.2, blend(RUSTY, PAL.steel, 0.5), x + 0.06, y, z),
    // Rust bleeding from the foot of the door.
    bx(0.032, 0.2, w - 0.24, RUST, x + 0.065, sill + 0.14, z),
    // The wheel on its hub.
    part(torus(0.13, 0.022, 3, 8), IRON, x + 0.1, y + 0.02, z, 0, PI / 2, 0),
    bx(0.03, 0.26, 0.03, IRON, x + 0.1, y + 0.02, z), bx(0.03, 0.03, 0.26, IRON, x + 0.1, y + 0.02, z),
    cy(0.04, 0.06, IRON, x + 0.08, y + 0.02, z, 0, 0, PI / 2, 6),
    // The dogs on the lock side, the hinges on the other.
    ...[-0.28, 0, 0.28].map((d) => bx(0.06, 0.05, 0.12, IRON, x + 0.06, y + d, z + w / 2 - 0.08)),
    ...[-0.25, 0.25].map((d) => cy(0.045, 0.16, IRON, x + 0.02, y + d, z - w / 2 + 0.01, 0, 0, 0, 6)),
  ];
  return ps;
}

// ---- 37: the pylon ----

// Its legs' half spread at the foot and at the waist, the waist's height and the top's; the
// cross-arms: height and reach out each side (z).
const PB0 = 0.68, PB1 = 0.25, PY1 = 4.6, PY2 = 7.3;
const ARMS: [number, number][] = [[5.0, 1.55], [6.0, 1.95], [7.0, 1.55]];
const INS = 0.55;
// Where the wires hang: under each arm's insulator string, either side, in the pylon's frame
// (x along the line, z across, y up). The +z three first, then the -z three.
export const PYLON_ATTACH: [number, number, number][] = [...[1, -1].flatMap((s) => ARMS.map(([y, r]) => [0, y - INS - 0.04, s * r] as [number, number, number]))];
// Which attach the snapped pylon has lost (the middle arm on +z).
const SNAPPED = 1;
const legP = (sx: number, sz: number, y: number) => {
  const t = Math.min(1, y / PY1), b = PB0 + (PB1 - PB0) * t;
  return V(sx * b, y, sz * b);
};

function pylonParts(snapped: boolean): Part[] {
  const p: Part[] = [];
  const C = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  const lv = [0, 2.1, PY1, 5.55, 6.5, PY2];
  // Footings: concrete chimneys a leg each, rust running down from the shoes.
  for (const [sx, sz] of C) {
    const f = legP(sx, sz, 0);
    p.push(part(frustum(0.3, 0.3, 0.22, 0.22, 0.22), CONC, f.x, 0, f.z));
    p.push(bx(0.02, 0.12, 0.08, RUST, f.x + sx * 0.12, 0.12, f.z));
  }
  // The legs in their stages, the horizontals at each stage, a diagonal across each face of a
  // stage turning the other way stage to stage, and an X across the tall bottom stage.
  for (let i = 0; i + 1 < lv.length; i++) {
    const y0 = lv[i], y1 = lv[i + 1];
    for (let k = 0; k < 4; k++) {
      const [sx, sz] = C[k], [nx, nz] = C[(k + 1) % 4];
      p.push(bar(legP(sx, sz, y0), legP(sx, sz, y1 + 0.03), 0.11, i < 2 ? RUSTY : GALV));
      if (i > 0) p.push(strand(legP(sx, sz, y0), legP(nx, nz, y0), 0.04, GALV));
      const a = i % 2 ? legP(sx, sz, y0) : legP(nx, nz, y0), b = i % 2 ? legP(nx, nz, y1) : legP(sx, sz, y1);
      p.push(strand(a, b, 0.037, i < 2 ? RUSTY : GALV));
      if (i === 0) p.push(strand(legP(nx, nz, y0 + 0.2), legP(sx, sz, y1), 0.034, RUSTY));
    }
  }
  p.push(...[0, 1, 2, 3].map((k) => strand(legP(C[k][0], C[k][1], PY2), legP(C[(k + 1) % 4][0], C[(k + 1) % 4][1], PY2), 0.04, GALV)));
  // The earth wire's peak over the top.
  for (const [sx, sz] of C) p.push(bar(legP(sx, sz, PY2), V(0, PY2 + 0.75, 0), 0.06, GALV));
  // A band of anti-climb spikes and the danger plate on the face to the camera.
  for (const [sx, sz] of C) p.push(strand(legP(sx, sz, 2.6).add(V(sx * 0.02, 0, sz * 0.02)), legP(sx, sz, 2.75).add(V(sx * 0.25, 0, sz * 0.25)), 0.03, RUST_DARK));
  const pz = legP(1, 1, 1.9).z + 0.04;
  p.push(bx(0.3, 0.32, 0.02, 0xc8c2a8, 0, 1.9, pz), bx(0.3, 0.07, 0.025, PAL.medRed, 0, 2.0, pz));
  p.push(...bolt(0, 1.84, pz + 0.015, 0.14));
  // The arms: two bottom chords from the legs out to the tip and two ties from higher up, the
  // insulator string hanging from the tip.
  ARMS.forEach(([y, r], ai) => {
    for (const s of [1, -1]) {
      const arm: Part[] = [];
      const tip = V(0, y, s * r), lb = legP(1, s, y), lb2 = legP(-1, s, y), lt = legP(1, s, y + 0.55), lt2 = legP(-1, s, y + 0.55);
      arm.push(bar(lb, tip, 0.07, GALV), bar(lb2, tip, 0.07, GALV), strand(lt, tip, 0.035, GALV), strand(lt2, tip, 0.035, GALV));
      arm.push(strand(lb.clone().lerp(tip, 0.5), lt.clone().lerp(tip, 0.5), 0.028, GALV));
      arm.push(...insulator(0, y, s * r));
      const broken = snapped && ai === SNAPPED && s === 1;
      // The snapped arm hangs from its chords at the leg, the string under it.
      p.push(...(broken ? swing(arm, 0, y, s * PB1 * 1.05, s * 1.25, 0.2, 0) : arm));
      // The top arm on the far side has lost its tip in the same storm.
      if (snapped && ai === 2 && s === -1) p.pop();
    }
  });
  return p;
}

// An insulator string hanging from (x, y, z): glass discs on a rod, the clamp at its foot.
function insulator(x: number, y: number, z: number): Part[] {
  return [
    strand(V(x, y, z), V(x, y - INS, z), 0.035, GLASS_INS),
    cy(0.1, 0.05, GLASS_INS_LIT, x, y - 0.16, z, 0, 0, 0, 5),
    cy(0.1, 0.05, GLASS_INS, x, y - 0.36, z, 0, 0, 0, 5),
    cy(0.06, 0.06, IRON, x, y - INS, z, 0, 0, 0, 4),
  ];
}

// A lightning bolt in ink, s high, on a plate facing +z at (x, y, z).
function bolt(x: number, y: number, z: number, s: number): Part[] {
  return [
    bx(s * 0.18, s * 0.55, 0.01, INK, x + s * 0.06, y + s * 0.22, z, 0, 0, -0.45),
    bx(s * 0.45, s * 0.12, 0.01, INK, x, y, z, 0, 0, -0.3),
    bx(s * 0.18, s * 0.55, 0.01, INK, x - s * 0.06, y - s * 0.22, z, 0, 0, -0.45),
  ];
}

export function pylonProp(snapped: boolean): Part[] {
  return pylonParts(snapped);
}

// A pylon brought down: buckled at its first stage, its lattice lying across the ground the way
// +x runs, the arms crushed flat under it; a broken insulator string and the wires it pulled
// down beside it. About 9 tiles long. For the dressing (wasteland.ts 'pylonFallen').
export function pylonFallen(): Part[] {
  const ps = pylonParts(true);
  // Up the pylon becomes along the ground: bent over at the knee by more than a right angle so
  // the far end lies on the ground, twisted a little about its length, crushed onto it.
  const knee = 1.7, bend = 0.9, fall = PI / 2 + 0.17, twist = 0.35;
  const v = V(0, 0, 0);
  for (const q of ps) {
    const g = q.geo.index ? q.geo.toNonIndexed() : q.geo;
    q.geo = g;
    const a = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) {
      v.fromBufferAttribute(a, i);
      const t = Math.max(0, Math.min(1, (v.y - knee) / bend));
      // The buckled stump leans a little; past the knee, the lying length.
      const ang = -fall * t * t * (3 - 2 * t) - 0.12 * Math.min(1, v.y / knee);
      // Above the knee, turned about it in the x-y plane, and twisted about the length (x
      // after the turn) as it goes, so the arms do not lie quite flat.
      const up = Math.max(0, v.y - knee), base = Math.min(v.y, knee), tw = twist * t;
      const nx = v.x * Math.cos(ang) - up * Math.sin(ang), ny = v.x * Math.sin(ang) + up * Math.cos(ang);
      v.set(nx, base + ny + v.z * Math.sin(tw) * 0.4, v.z * Math.cos(tw));
      // Crushed into the ground where it lies.
      if (v.y < 0.04) v.y = 0.02 + v.y * 0.05;
      a.setXYZ(i, v.x, v.y, v.z);
    }
    g.deleteAttribute('normal');
  }
  // Pulled down with it: two wires off the arms trailing away, a string broken off.
  for (const [z0, z1] of [[1.9, 2.6], [-1.5, -2.4]]) {
    let prev = V(7.2, 0.25, z0);
    for (let i = 1; i <= 5; i++) {
      const n = V(7.2 + i * 1.0, 0.03, z0 + (z1 - z0) * i / 5 + (hash(i, z0 > 0 ? 1 : 2) - 0.5) * 0.3);
      ps.push(strand(prev, n, 0.03, WIRE)); prev = n;
    }
  }
  ps.push(...swing(insulator(3.2, 0.2, 2.2), 3.2, 0.1, 2.2, 0, 0.6, PI / 2));
  ps.push(part(dodeca(0.4), EARTH_DARK, -0.5, 0.05, 0.6, 0, 0, 0, 1.6, 0.3, 1.3));
  return ps;
}

// The sagging wires between two pylons, in world tiles: a pylon stands at (x, z) facing yaw
// along the line (the heading writeMatrix takes), its ground at y. Six wires, or three (the
// +z circuit of the first pylon only); now and then one has broken and hangs from the end
// still holding it down to the ground, trailing in the grass. A snapped pylon's lost arm
// always drops its wire. seed picks which break.
export interface PylonAt { x: number; z: number; yaw: number; y?: number; snapped?: boolean }
function attachAt(p: PylonAt, k: number): THREE.Vector3 {
  const [ax, ay, az] = PYLON_ATTACH[k], c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  return V(p.x + c * ax - s * az, (p.y ?? 0) + ay, p.z + s * ax + c * az);
}
export function powerWires(a: PylonAt, b: PylonAt, seed: number, wires: 3 | 6 = 6): Part[] {
  return strands(wirePaths(a, b, seed, wires));
}
// The same wires as polylines, each a list of points along it.
export function wirePaths(a: PylonAt, b: PylonAt, seed: number, wires: 3 | 6 = 6): THREE.Vector3[][] {
  const ps: THREE.Vector3[][] = [];
  const span = Math.hypot(b.x - a.x, b.z - a.z);
  for (let k = 0; k < wires; k++) {
    const pa = attachAt(a, k);
    // The far pylon's attach on the same side of the line and at the same height.
    let best = 0, bd = Infinity;
    for (let j = 0; j < 6; j++) {
      if (PYLON_ATTACH[j][1] !== PYLON_ATTACH[k][1]) continue;
      const q = attachAt(b, j), d = q.distanceToSquared(pa);
      if (d < bd) { bd = d; best = j; }
    }
    const pb = attachAt(b, best);
    const lostA = a.snapped && k === SNAPPED, lostB = b.snapped && best === SNAPPED;
    const broken = lostA || lostB || hash(seed * 7 + k, 11) < 0.16;
    if (!broken) { ps.push(catenary(pa, pb, span * 0.05 + 0.25, Math.max(6, Math.round(span / 1.6)))); continue; }
    // Broken: it hangs from the end that holds, falling to the ground part way, then lies.
    const [from, to] = lostA ? [pb, pa] : lostB ? [pa, pb] : hash(seed * 7 + k, 12) < 0.5 ? [pa, pb] : [pb, pa];
    ps.push(fallen(from, to, 0.3 + hash(seed * 7 + k, 13) * 0.25, seed * 7 + k));
  }
  return ps;
}
// Polylines as round wires (the mesh way, for a prop or the lab).
function strands(paths: THREE.Vector3[][]): Part[] {
  const ps: Part[] = [];
  for (const l of paths) for (let i = 1; i < l.length; i++) ps.push(strand(l[i - 1], l[i], 0.024, WIRE));
  return ps;
}
// A wire from a to b hanging `sag` at its middle, in n straight pieces.
function catenary(a: THREE.Vector3, b: THREE.Vector3, sag: number, n: number): THREE.Vector3[] {
  const l = [a];
  for (let i = 1; i <= n; i++) {
    const t = i / n, q = a.clone().lerp(b, t);
    q.y -= sag * 4 * t * (1 - t);
    l.push(q);
  }
  return l;
}
// A wire still held at `from`, its broken end fallen: down in a slack curve to the ground
// `reach` of the way to `to`, then lying on in the grass a few kinks further.
function fallen(from: THREE.Vector3, to: THREE.Vector3, reach: number, s: number): THREE.Vector3[] {
  const g = from.clone().lerp(to, reach), gy = 0.03;
  const l = [from];
  const n = 7;
  for (let i = 1; i <= n; i++) {
    const t = i / n, q = from.clone().lerp(g, t);
    // Falls steeply first then curls out along the ground: y falls as (1 - t)^2.
    q.y = gy + (from.y - gy) * (1 - t) * (1 - t);
    l.push(q);
  }
  const dir = to.clone().sub(from).setY(0).normalize(), side = V(-dir.z, 0, dir.x);
  let prev = l[l.length - 1];
  for (let i = 1; i <= 3; i++) {
    const q = prev.clone().addScaledVector(dir, 0.9).addScaledVector(side, (hash(s, 20 + i) - 0.5) * 0.9);
    q.y = 0.03;
    l.push(q);
    prev = q;
  }
  return l;
}

// A whole line: the wires between each pylon and the next, merged.
export function powerLine(pylons: PylonAt[], seed: number, wires: 3 | 6 = 6): THREE.BufferGeometry {
  const ps: Part[] = [];
  for (let i = 0; i + 1 < pylons.length; i++) ps.push(...powerWires(pylons[i], pylons[i + 1], seed + i, wires));
  return merge(ps);
}

// Polylines as one set of line segments, a scene pixel wide wherever the camera stands: a wire
// at game zoom is thinner than a pixel, and a tube that thin comes and goes along its length
// (a dashed band, the outline pass doubling it). Unlit, the wire's dark; it writes no depth and
// no normal, so the outline pass draws nothing round it, and the scene's fog takes it as it
// takes everything else.
function wireLines(paths: THREE.Vector3[][], mat: THREE.Material): THREE.LineSegments {
  const n = paths.reduce((a, l) => a + Math.max(0, l.length - 1), 0);
  const pos = new Float32Array(n * 6);
  let o = 0;
  for (const l of paths) for (let i = 1; i < l.length; i++) {
    pos.set([l[i - 1].x, l[i - 1].y, l[i - 1].z, l[i].x, l[i].y, l[i].z], o); o += 6;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.LineSegments(g, mat);
  m.frustumCulled = false; m.renderOrder = 2;
  return m;
}
function wireMaterial(): THREE.Material {
  const m = new THREE.LineBasicNodeMaterial({ color: WIRE_LINE, depthWrite: false });
  m.mrtNode = mrt({ output, normal: vec4(0, 0, 0, 0) });
  return m;
}
// Does the stretch a..b (in tiles, x and z) pass over a walled site's box? A wire is not drawn
// through a house's or the base's walls: the line was strung before they stood, so to speak,
// but a wire cutting a roofless room reads as a glitch.
function overWalls(ax: number, az: number, bx: number, bz: number, sites: SiteDef[]): boolean {
  for (const s of sites) {
    if (!walled(s.kind)) continue;
    const x0 = s.x + 0.2, x1 = s.x + s.w - 0.2, z0 = s.y + 0.2, z1 = s.y + s.h - 0.2;
    // Liang-Barsky clip of the stretch against the box.
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dz = bz - az;
    const clip = (p: number, q: number) => {
      if (p === 0) return q >= 0;
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
      return true;
    };
    if (clip(-dx, ax - x0) && clip(dx, x1 - ax) && clip(-dz, az - z0) && clip(dz, z1 - az) && t0 <= t1) return true;
  }
  return false;
}

// ---- 38: the substation ----

// The yard's half length and width, the fence's height. The line comes in over the gantry on
// -x and down to a row of post insulators, and the busbars run along over the two
// transformers on the back half of the yard (-z); the front half is open gravel, scorched where
// the nearer transformer blew, with a switch hut in its corner.
const SS = { hx: 1.55, hz: 1.15, fence: 0.95 };
// The three phases' rows across the yard (z), the transformers' middle (z), the bus's height.
const PH = [-0.62, -0.42, -0.22], TZ = -0.42, BUS = 1.72, GX = -1.2;
// Where the incoming line ends: the foot of the gantry's three strings (prop frame).
export const SUBSTATION_ATTACH: [number, number, number][] = PH.map((z) => [GX, 2.68 - INS - 0.04, z] as [number, number, number]);

export function substationProp(_open: boolean): Part[] {
  const p: Part[] = [];
  const { hx, hz, fence } = SS;
  // The yard's gravel, the scorch spread from the blown transformer and its oil run out.
  p.push(bx(2 * hx, 0.03, 2 * hz, 0x6a6556, 0, 0.015, 0));
  p.push(part(cyl(0.9, 0.9, 0.01, 8), SOOT, 0.75, 0.035, 0.15, 0, 0.3, 0, 1.15, 1, 0.9));
  p.push(part(cyl(0.45, 0.45, 0.01, 7), CHAR, 0.95, 0.04, 0.3, 0, 0.9, 0, 1.3, 1, 0.8));
  // The transformers, finned on the side to the yard (+z); the right one blown.
  p.push(...transformer(-0.05, TZ, false), ...transformer(0.9, TZ, true));
  // The gantry: two steel columns braced, the beam across, the strings hanging from it.
  for (const z of [-1.0, 0.25]) {
    p.push(bar(V(GX, 0, z), V(GX, 2.72, z), 0.13, GALV));
    p.push(strand(V(GX - 0.07, 0.4, z), V(GX + 0.07, 1.8, z), 0.025, GALV), strand(V(GX + 0.07, 0.4, z), V(GX - 0.07, 1.8, z), 0.025, GALV));
    p.push(part(frustum(0.34, 0.34, 0.26, 0.26, 0.14), CONC, GX, 0, z));
  }
  p.push(bx(0.12, 0.14, 1.42, GALV, GX, 2.75, -0.375), bx(0.14, 0.04, 1.44, RUSTY, GX, 2.66, -0.375));
  for (const [x, y, z] of SUBSTATION_ATTACH) p.push(...insulator(x, y + INS + 0.04, z));
  // Droppers from the strings to the post insulators on their stands, and the busbars from
  // them along over both transformers, dropping to each bushing; a stand at the far end.
  PH.forEach((z, i) => {
    for (const px of [-0.65, 1.42]) {
      p.push(bar(V(px, 0, z), V(px, 1.2, z), 0.07, GALV));
      p.push(...postInsulator(px, 1.2, z, 0.48));
    }
    p.push(strand(V(GX, 2.1, z), V(-0.65, BUS + 0.02, z), 0.022, WIRE));
    p.push(bar(V(-0.65, BUS, z), V(1.42, BUS, z), 0.045, 0x8e8c80));
    for (const tx of [-0.05, 0.9]) if (!(tx > 0.5 && i === 2)) p.push(strand(V(tx - 0.22, BUS, z), V(tx - 0.22, 1.42, z), 0.02, 0x8e8c80));
  });
  // The fence: posts with barbed arms leaning out, a top rail, two wires and a barbed strand;
  // the gate on +x hung open, the front run (to the camera) bent in where something hit it.
  const corners: [number, number][] = [[hx, hz], [-hx, hz], [-hx, -hz], [hx, -hz]];
  for (let k = 0; k < 4; k++) {
    const [x0, z0] = corners[k], [x1, z1] = corners[(k + 1) % 4];
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.round(len / 0.8));
    const ox = k === 0 || k === 2 ? 0 : x0 > 0 ? 0.13 : -0.13, oz = k === 0 ? 0.13 : k === 2 ? -0.13 : 0;
    // The front run sags in at its middle.
    const bend = (t: number) => (k === 0 ? -Math.sin(t * PI) * 0.12 : 0);
    const at = (t: number, y: number) => V(x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t + bend(t) * (y / fence));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      if (k === 3 && t > 0.3 && t < 0.7) continue;
      p.push(bar(at(t, 0), at(t, fence), 0.05, GALV));
      p.push(strand(at(t, fence), at(t, fence).add(V(ox, 0.16, oz)), 0.02, GALV));
    }
    const runs = k === 3 ? [[0, 0.33], [0.67, 1]] : [[0, 1]];
    for (const [a, b] of runs) {
      p.push(strand(at(a, fence), at(b, fence), 0.025, GALV));
      for (const y of [0.35, 0.65]) p.push(strand(at(a, y), at(b, y), 0.014, WIRE));
      p.push(strand(at(a, fence).add(V(ox * 0.8, 0.13, oz * 0.8)), at(b, fence).add(V(ox * 0.8, 0.13, oz * 0.8)), 0.014, WIRE));
    }
  }
  // The gate, swung open on +x, with its danger sign: yellow, a red band, the bolt in ink.
  const gate: Part[] = [
    bar(V(hx, 0.06, -0.38), V(hx, fence - 0.04, -0.38), 0.045, GALV), bar(V(hx, 0.06, 0.38), V(hx, fence - 0.04, 0.38), 0.045, GALV),
    bar(V(hx, 0.06, -0.38), V(hx, 0.06, 0.38), 0.045, GALV), bar(V(hx, fence - 0.04, -0.38), V(hx, fence - 0.04, 0.38), 0.045, GALV),
    strand(V(hx, 0.08, -0.36), V(hx, fence - 0.06, 0.36), 0.015, WIRE),
    bx(0.02, 0.3, 0.3, HAZARD, hx + 0.03, 0.55, 0), bx(0.025, 0.06, 0.3, PAL.medRed, hx + 0.032, 0.66, 0),
    ...bolt(0, 0, 0, 0.17).map((q) => { q.geo.rotateY(PI / 2); q.geo.translate(hx + 0.045, 0.5, 0); return q; }),
  ];
  p.push(...swing(gate, hx, 0, -0.38, 0.05, -1.1, 0));
  // The same sign on the front run, to the camera, faded.
  p.push(bx(0.32, 0.32, 0.02, blend(HAZARD, PAL.stone, 0.25), -0.75, 0.55, hz + 0.02), bx(0.32, 0.06, 0.025, darker(PAL.medRed, 0.9), -0.75, 0.67, hz + 0.025));
  p.push(...bolt(-0.75, 0.5, hz + 0.04, 0.17));
  // The switch hut in the front corner: concrete, a flat roof, its steel door ajar on the dark.
  p.push(bx(0.6, 0.85, 0.55, CONC, -1.05, 0.425, 0.72), bx(0.68, 0.06, 0.63, CONC_DARK, -1.05, 0.88, 0.72));
  p.push(bx(0.3, 0.6, 0.02, INK, -1.0, 0.33, 1.0));
  p.push(...swing([bx(0.3, 0.6, 0.03, RUSTY, -1.0, 0.33, 1.01)], -1.15, 0, 1.01, 0, -0.9, 0));
  p.push(bx(0.12, 0.04, 0.02, HAZARD, -1.2, 0.7, 1.0));
  // Soot licked up the gravel's edge and the fence past the blown one.
  p.push(bx(0.7, 0.4, 0.02, SOOT, 1.0, 0.25, -hz - 0.01));
  return p;
}

// A transformer at (x, z): its tank on a plinth, the cooling fins on its +z side, three
// bushings in a row along it on top, the conservator lying along the back. Blown: the tank
// burst and black, the lid peeled up, a bushing snapped off and lying on the gravel.
function transformer(x: number, z: number, blown: boolean): Part[] {
  const ps: Part[] = [];
  const body = blown ? 0x3a3a30 : 0x5d6656, fin = blown ? SOOT : darker(0x5d6656, 0.82);
  ps.push(bx(0.84, 0.12, 0.7, CONC, x, 0.06, z));
  ps.push(bx(0.7, 0.8, 0.46, body, x, 0.52, z));
  ps.push(bx(0.74, 0.05, 0.5, blown ? CHAR : lighter(body, 0.1), x, 0.94, z));
  // The fins: plates standing out from the tank's face, a rail along their tops.
  for (let i = 0; i < 6; i++) {
    const fx = x - 0.28 + i * 0.112, bent = blown && i > 3;
    ps.push(bx(0.035, 0.64, 0.2, bent ? CHAR : fin, fx, 0.5, z + 0.33, bent ? 0.2 : 0, 0, bent ? 0.15 : 0));
  }
  ps.push(bx(0.62, 0.05, 0.05, fin, x, 0.84, z + 0.42));
  // The bushings: brown porcelain over the yard's three phases.
  PH.forEach((bz, i) => {
    if (blown && i === 2) { ps.push(cy(0.055, 0.1, CERAMIC, x - 0.22, 1.0, bz, 0, 0, 0, 5)); return; }
    ps.push(...postInsulator(x - 0.22, 0.96, bz, 0.42));
  });
  // The conservator along the back on its legs, a rating plate on the face.
  ps.push(cy(0.09, 0.55, blown ? SOOT : body, x + 0.12, 1.16, z - 0.12, 0, 0, PI / 2, 7));
  ps.push(strand(V(x + 0.12, 0.96, z - 0.12), V(x + 0.12, 1.08, z - 0.12), 0.03, IRON));
  ps.push(bx(0.14, 0.1, 0.02, blown ? INK : 0xa8a28a, x + 0.22, 0.75, z + 0.235));
  if (blown) {
    // Burst along a seam, the lid peeled up off it, the snapped bushing out on the gravel.
    ps.push(bx(0.2, 0.5, 0.02, INK, x + 0.05, 0.5, z + 0.235));
    ps.push(...swing([bx(0.4, 0.04, 0.3, CHAR, x + 0.1, 0.97, z + 0.05)], x - 0.1, 0.97, z + 0.2, 0.75, 0, 0.15));
    ps.push(...swing(postInsulator(x + 0.1, 0.06, 0.55, 0.38), x + 0.1, 0.06, 0.55, PI / 2, 0.5, 0));
    for (const [dx, dz] of [[0.3, 0.75], [-0.25, 0.9], [0.5, 0.45]]) ps.push(bx(0.09, 0.03, 0.06, CHAR, x + dx, 0.05, dz, 0, dx * 4, 0));
  }
  return ps;
}

// A tall porcelain post insulator from (x, y, z) up h: a shank and its sheds.
function postInsulator(x: number, y: number, z: number, h: number): Part[] {
  const ps = [strand(V(x, y, z), V(x, y + h + 0.03, z), 0.045, CERAMIC)];
  for (let i = 0; i < 2; i++) ps.push(cy(0.08, 0.04, i ? CERAMIC : CERAMIC_LIT, x, y + h * (0.35 + i * 0.4), z, 0, 0, 0, 5));
  return ps;
}

// ---- The props, the placing and the layer over them ----

// The glowing parts of a prop, per kind and state: what RadioLayer adds over it, additively,
// in the prop's frame. Above GLOW_BLINK they blink (the beacons); below, steady.
const GLOW_BLINK = 5;
function glowParts(kind: number, open: boolean): Part[] | null {
  if (kind === SiteMast && open) {
    const mb = legAt(1, MID_BEACON, RL + 0.14), { x: cx, z: cz, w: cw, h: ch } = CAB;
    return [
      // The beacons: the lamp itself, hot, and a wide soft halo round it.
      part(cyl(0.16, 0.16, 0.26, 6), 0xff6040, MAST_BEACON.x, MAST_BEACON.y, MAST_BEACON.z),
      part(new THREE.OctahedronGeometry(0.5, 0), 0xa82410, MAST_BEACON.x, MAST_BEACON.y, MAST_BEACON.z),
      part(new THREE.OctahedronGeometry(1.1, 0), 0x581008, MAST_BEACON.x, MAST_BEACON.y, MAST_BEACON.z, 0, 0.4, 0),
      part(cyl(0.12, 0.12, 0.2, 6), 0xff6040, mb.x, MID_BEACON, mb.z),
      part(new THREE.OctahedronGeometry(0.6, 0), 0x681408, mb.x, MID_BEACON, mb.z),
      // The cabinet's window and its lamp lit, a little light on the ground before it.
      part(box(0.03, 0.12, 0.18), 0xc8a050, cx + cw / 2 + 0.02, 0.82, cz - 0.15),
      part(new THREE.OctahedronGeometry(0.28, 0), 0x3a2a10, cx + cw / 2 + 0.05, 0.82, cz - 0.15, 0, 0, 0, 0.6, 1, 1),
      part(cyl(0.5, 0.5, 0.01, 8), 0x2a1e0a, cx + cw / 2 + 0.4, 0.03, cz - 0.1, 0, 0, 0, 1.2, 1, 1),
      part(cyl(0.04, 0.04, 0.03, 6), 0xd09040, cx, 0.08 + ch + 0.06, cz - 0.2),
    ];
  }
  if (kind === SiteBunker && open) {
    const { x: dx, z: dz, sill, w, h } = DOOR;
    return [
      part(box(0.07, 0.07, 0.07), 0xe0c070, dx - 0.3, sill + h - 0.07, dz),
      part(new THREE.OctahedronGeometry(0.3, 0), 0x3a2c12, dx - 0.25, sill + h - 0.15, dz),
      // The light spilling out of the door onto the ground in front of it.
      part(cyl(0.55, 0.55, 0.01, 8), 0x302410, dx + 0.45, 0.03, dz, 0, 0, 0, 1.0, 1, w * 1.3),
      part(box(0.02, h * 0.9, w * 0.9), 0x241a0a, dx - 0.46, sill + h * 0.5, dz),
    ];
  }
  return null;
}

// Draws over the radio props what they cannot hold themselves: the beacons blinking and the
// lit cabinet over a mast that is on, the lit stairwell of a bunker searched, and the wires
// along the line of pylons (each pylon to the nearest one after it in the site list, 6 to 30
// tiles away, and each substation from the pylon nearest it within 30). loot.ts calls setup
// with where its props stand and lay with which are searched.
export class RadioLayer {
  private mat = new THREE.MeshBasicNodeMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  private glows = new Map<number, THREE.InstancedMesh>();
  private wires: THREE.LineSegments | null = null;
  private wireLine = wireMaterial();
  private sites: SiteDef[] = [];
  private px: Float32Array = new Float32Array(0); private pz: Float32Array = new Float32Array(0); private yaw: Float32Array = new Float32Array(0);
  private sig = '';

  constructor(private group: THREE.Group, _wireMat?: THREE.Material) {
    // A beacon flashes about once in 1.4 s, on for a third of it, each mast at its own phase
    // (by where it stands); a steady glow breathes a little.
    const ph = positionWorld.x.mul(0.37).add(positionWorld.z.mul(0.61));
    const flash = clamp(sin(time.mul(4.5).add(ph)).sub(0.35).mul(4), 0, 1);
    const blink = step(GLOW_BLINK, positionLocal.y);
    // (The material multiplies in the vertex colours itself: this is only how bright.)
    this.mat.colorNode = vec3(mix(sin(time.mul(1.3)).mul(0.08).add(0.95), flash.mul(1.25).add(0.06), blink));
    for (const kind of [SiteMast, SiteBunker]) {
      const m = new THREE.InstancedMesh(merge(glowParts(kind, true)!), this.mat, 1);
      m.frustumCulled = false; m.count = 0; m.renderOrder = 3;
      this.glows.set(kind, m);
      group.add(m);
    }
  }

  setup(sites: SiteDef[], px: Float32Array, pz: Float32Array, yaw: Float32Array): void {
    this.sites = sites; this.px = px; this.pz = pz; this.yaw = yaw; this.sig = '';
    for (const [kind, m] of this.glows) {
      const n = sites.filter((s) => s.kind === kind).length;
      if (m.instanceMatrix.count < n) {
        this.group.remove(m); m.dispose();
        const g = new THREE.InstancedMesh(m.geometry, this.mat, n);
        g.frustumCulled = false; g.count = 0; g.renderOrder = 3;
        this.glows.set(kind, g); this.group.add(g);
      }
    }
  }

  lay(searched: (i: number) => boolean): void {
    let sig = '';
    for (let i = 0; i < this.sites.length; i++) if (RADIO_SITES.has(this.sites[i].kind)) sig += searched(i) ? '1' : '0';
    if (sig === this.sig) return;
    this.sig = sig;
    const fill = new Map<number, number>();
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < this.sites.length; i++) {
      const k = this.sites[i].kind, m = this.glows.get(k);
      if (!m || !searched(i)) continue;
      const j = fill.get(k) ?? 0;
      fill.set(k, j + 1);
      m.setMatrixAt(j, m4.makeTranslation(this.px[i], 0, this.pz[i]).multiply(new THREE.Matrix4().makeRotationY(-this.yaw[i])));
    }
    for (const [k, m] of this.glows) { m.count = fill.get(k) ?? 0; m.instanceMatrix.needsUpdate = true; }
    this.layWires(searched);
  }

  private layWires(searched: (i: number) => boolean): void {
    if (this.wires) { this.group.remove(this.wires); this.wires.geometry.dispose(); this.wires = null; }
    const at = (i: number): PylonAt => ({ x: this.px[i], z: this.pz[i], yaw: this.yaw[i], snapped: searched(i) });
    const pyl = this.sites.flatMap((s, i) => (s.kind === SitePylon ? [i] : []));
    const ps: THREE.Vector3[][] = [];
    pyl.forEach((i, n) => {
      let best = -1, bd = Infinity;
      for (const j of pyl.slice(n + 1)) {
        const d = Math.hypot(this.px[j] - this.px[i], this.pz[j] - this.pz[i]);
        if (d >= 6 && d <= 30 && d < bd) { bd = d; best = j; }
      }
      if (best >= 0 && !overWalls(this.px[i], this.pz[i], this.px[best], this.pz[best], this.sites)) ps.push(...wirePaths(at(i), at(best), i * 31 + best));
    });
    // Into each substation over its gantry, from the nearest pylon: three wires.
    this.sites.forEach((s, i) => {
      if (s.kind !== SiteSubstation) return;
      let best = -1, bd = 30;
      for (const j of pyl) { const d = Math.hypot(this.px[j] - this.px[i], this.pz[j] - this.pz[i]); if (d < bd) { bd = d; best = j; } }
      if (best < 0) return;
      const c = Math.cos(this.yaw[i]), sn = Math.sin(this.yaw[i]), p = at(best);
      const used = new Set<number>();
      for (const [ax, ay, az] of SUBSTATION_ATTACH) {
        const q = V(this.px[i] + c * ax - sn * az, ay, this.pz[i] + sn * ax + c * az);
        let k = -1, kd = Infinity;
        for (let j = 0; j < 6; j++) { if (used.has(j) || (p.snapped && j === SNAPPED)) continue; const d = attachAt(p, j).distanceToSquared(q); if (d < kd) { kd = d; k = j; } }
        used.add(k);
        const a = attachAt(p, k);
        ps.push(catenary(a, q, a.distanceTo(q) * 0.04 + 0.15, 8));
      }
    });
    if (!ps.length) return;
    this.wires = wireLines(ps, this.wireLine);
    this.group.add(this.wires);
  }
}

// ---- Loose dressing (wasteland.ts) ----
//
// Built in metres and brought to world units at the wasteland's 0.85, as its own are; the
// fallen pylon in tiles. Each: name, geometry, shadow (0 never, 1 at full detail, 2 always),
// reach round where it stands, height.
const M = 0.85;
function built(ps: Part[], scale = M): THREE.BufferGeometry {
  const g = merge(ps);
  g.scale(scale, scale, scale);
  g.computeBoundingSphere();
  return g;
}

// A wooden cable drum on its side, black cable wound on it and an end run out across the
// grass; a smaller one stood on its flange beside it.
function cableDrum(): THREE.BufferGeometry {
  const ps: Part[] = [];
  for (const s of [1, -1]) {
    ps.push(cy(0.62, 0.07, PAL.wood, 0, 0.62, s * 0.36, PI / 2, 0, 0, 10));
    ps.push(cy(0.12, 0.08, IRON, 0, 0.62, s * 0.4, PI / 2, 0, 0, 6));
    for (let i = 0; i < 4; i++) { const a = i * PI / 2 + 0.3; ps.push(bx(0.06, 0.06, 0.02, PAL.woodDark, Math.cos(a) * 0.4, 0.62 + Math.sin(a) * 0.4, s * 0.4)); }
  }
  ps.push(cy(0.46, 0.66, WIRE, 0, 0.62, 0, PI / 2, 0, 0, 10));
  ps.push(cy(0.47, 0.1, WIRE_LIT, 0, 0.62, 0.2, PI / 2, 0, 0, 10));
  let prev = V(0.1, 0.16, 0.1);
  for (const q of [V(0.6, 0.04, 0.3), V(1.3, 0.04, 0.15), V(1.9, 0.04, 0.5), V(2.3, 0.04, 0.4)]) { ps.push(strand(prev, q, 0.04, WIRE)); prev = q; }
  ps.push(cy(0.42, 0.05, PAL.woodDark, -0.95, 0.025, 0.7, 0, 0, 0, 9), cy(0.3, 0.45, 0x3a2e24, -0.95, 0.27, 0.7, 0, 0, 0, 9), cy(0.42, 0.05, PAL.wood, -0.95, 0.52, 0.7, 0, 0, 0, 9));
  return built(ps);
}

// A satellite dish fallen face up off its post, its feed arm bent, the mount torn out.
function dishFallen(): THREE.BufferGeometry {
  const ps: Part[] = [];
  const d = dish(1.1, 0.42, 0xb2ad98, 10);
  const m = new THREE.Matrix4().makeTranslation(0, 0.25, 0).multiply(new THREE.Matrix4().makeRotationX(-0.55)).multiply(new THREE.Matrix4().makeRotationZ(0.2));
  ps.push(...moved(d, m));
  ps.push(...moved([bar(V(0.8, 0.15, 0), V(0.1, 1.0, 0.1), 0.05, GALV), bar(V(-0.8, 0.2, 0), V(0.1, 1.0, 0.1), 0.05, GALV), bar(V(0.1, 1.0, 0.1), V(0.45, 1.15, -0.1), 0.05, GALV), bx(0.16, 0.14, 0.2, 0x8e8a78, 0.48, 1.15, -0.1)], m));
  ps.push(cy(0.07, 1.5, RUSTY, -1.4, 0.12, 0.6, PI / 2, 0.5, 0.1, 6));
  ps.push(bx(0.4, 0.04, 0.4, RUSTY, -0.8, 0.05, 0.25, 0.2, 0.5, 0));
  ps.push(part(dodeca(0.25), EARTH_DARK, -0.7, 0.03, 0.2, 0, 0, 0, 1.6, 0.25, 1.3));
  return built(ps);
}

// A toppled antenna: a length of triangular lattice lying in the grass, its yagi still on the
// end, the base plate torn up with its bolts.
function antennaDown(): THREE.BufferGeometry {
  const ps: Part[] = [];
  const L = 5.2, r = 0.2;
  const leg = (k: number, x: number) => { const a = k * 2 * PI / 3 + 0.4; return V(x, 0.22 + Math.sin(a) * r, Math.cos(a) * r); };
  for (let k = 0; k < 3; k++) {
    ps.push(bar(leg(k, 0), leg(k, L), 0.07, k ? MAST_WHITE_DIRTY : MAST_RED_DIRTY));
    for (let x = 0; x + 0.8 <= L; x += 0.8) ps.push(bar(leg(k, x), leg((k + 1) % 3, x + 0.8), 0.035, GALV));
  }
  const e = V(L + 0.2, 0.25, 0);
  ps.push(bar(V(L - 0.1, 0.25, 0), V(L + 1.3, 0.3, 0), 0.05, GALV));
  for (let i = 0; i < 4; i++) ps.push(bar(e.clone().add(V(i * 0.3, 0.02, -0.5 + i * 0.06)), e.clone().add(V(i * 0.3, 0.02, 0.5 - i * 0.06)), 0.03, GALV));
  ps.push(bx(0.6, 0.05, 0.6, RUSTY, -0.25, 0.25, 0, 0, 0, 1.3));
  ps.push(part(dodeca(0.35), EARTH_DARK, -0.45, 0.02, 0, 0, 0, 0, 1.5, 0.3, 1.5));
  return built(ps);
}

// A junction box on a wooden post, its door hanging open on the wiring, cables out of its foot
// and down into the ground.
function junctionBox(): THREE.BufferGeometry {
  const ps: Part[] = [
    cy(0.07, 1.6, PAL.woodDark, 0, 0.8, 0, 0, 0, 0, 6),
    bx(0.22, 0.52, 0.42, 0x6e7064, 0.14, 1.1, 0),
    bx(0.02, 0.44, 0.34, INK, 0.255, 1.1, 0),
    bx(0.02, 0.06, 0.25, 0x8a3a22, 0.262, 1.2, 0), bx(0.02, 0.06, 0.25, 0x3a4a5a, 0.262, 1.08, -0.02), bx(0.02, 0.05, 0.2, 0x8a7a3a, 0.262, 0.98, 0.04),
    bx(0.24, 0.04, 0.46, 0x5a5c52, 0.14, 1.38, 0),
    bx(0.02, 0.15, 0.15, HAZARD, 0.0, 1.55, 0.0, 0, PI / 2, 0),
    cy(0.035, 0.8, IRON, 0.14, 0.45, 0.1, 0, 0, 0, 5),
  ];
  ps.push(...swing([bx(0.03, 0.52, 0.42, 0x76786a, 0.26, 1.1, 0)], 0.26, 1.1, -0.21, 0, -1.7, 0));
  let prev = V(0.14, 0.86, -0.1);
  for (const q of [V(0.3, 0.5, -0.2), V(0.5, 0.04, -0.4), V(1.1, 0.04, -0.3)]) { ps.push(strand(prev, q, 0.025, WIRE)); prev = q; }
  return built(ps);
}

// Coils of cable and wire dropped on the ground: black, copper, a grey one half unwound.
function cableCoil(): THREE.BufferGeometry {
  const ps: Part[] = [];
  for (const [x, z, r, c, s] of [[0, 0, 0.32, WIRE, 1], [0.55, 0.3, 0.24, 0x8a5a2e, 0.9], [-0.2, 0.55, 0.28, 0x6e6c62, 1.1]] as const) {
    for (let i = 0; i < 2; i++) ps.push(part(torus(r - i * 0.04, 0.035, 3, 10), i ? lighter(c, 0.08) : c, x, 0.04 + i * 0.05, z, PI / 2, 0, 0, s, s, s));
  }
  let prev = V(-0.2, 0.06, 0.83);
  for (const q of [V(-0.5, 0.03, 1.1), V(-0.4, 0.03, 1.5), V(-0.8, 0.03, 1.8)]) { ps.push(strand(prev, q, 0.03, 0x6e6c62)); prev = q; }
  return built(ps);
}

// A portable generator in its tube frame: the engine, the red tank over it, the panel of
// sockets, its exhaust, a lead run out to nothing.
function genset(): THREE.BufferGeometry {
  const ps: Part[] = [];
  const w = 0.62, d = 0.46, h = 0.5;
  for (const sx of [1, -1]) for (const sz of [1, -1]) ps.push(bar(V(sx * w / 2, 0, sz * d / 2), V(sx * w / 2, h, sz * d / 2), 0.035, IRON));
  for (const sz of [1, -1]) ps.push(bar(V(-w / 2, h, sz * d / 2), V(w / 2, h, sz * d / 2), 0.035, IRON), bar(V(-w / 2, 0.02, sz * d / 2), V(w / 2, 0.02, sz * d / 2), 0.035, IRON));
  ps.push(bx(0.34, 0.28, 0.3, 0x4a4a42, -0.08, 0.18, 0));
  ps.push(bx(0.5, 0.14, 0.36, 0x8a3a22, 0, h - 0.05, 0), bx(0.5, 0.02, 0.3, lighter(0x8a3a22, 0.1), 0, h + 0.025, 0));
  ps.push(cy(0.05, 0.04, INK, 0.12, h + 0.04, 0.05, 0, 0, 0, 6));
  ps.push(bx(0.02, 0.18, 0.26, 0x2e302e, w / 2 - 0.04, 0.22, 0), bx(0.025, 0.05, 0.05, HAZARD, w / 2 - 0.03, 0.26, 0.06));
  ps.push(cy(0.05, 0.22, 0x5a5650, -0.22, 0.2, -0.12, PI / 2, 0, 0, 6));
  ps.push(part(dodeca(0.3), PAL.dirtDark, 0, 0.005, 0, 0, 0, 0, 1.2, 0.04, 1.0));
  let prev = V(w / 2 - 0.02, 0.22, 0.06);
  for (const q of [V(0.5, 0.03, 0.3), V(1.0, 0.03, 0.2), V(1.4, 0.03, 0.6)]) { ps.push(strand(prev, q, 0.025, 0x3a3e46)); prev = q; }
  return built(ps);
}

// The kinds for wasteland.ts's defineKinds: [name, geometry, shadow, reach, height].
export function radioDressing(): [string, THREE.BufferGeometry, 0 | 1 | 2, number, number][] {
  return [
    ['cableDrum', cableDrum(), 1, 1.4, 2],
    ['dishFallen', dishFallen(), 1, 1.2, 2],
    ['antennaDown', antennaDown(), 1, 2.8, 1],
    ['junctionBox', junctionBox(), 2, 0.5, 2],
    ['cableCoil', cableCoil(), 0, 0.9, 1],
    ['genset', genset(), 1, 0.6, 1],
    ['pylonFallen', built(pylonFallen(), 1), 2, 5, 3],
  ];
}
// What lies about round the bunker, the mast and the substation, by weight (wasteland.ts strews it).
export const RADIO_PICK: [string, number][] = [['cableCoil', 3], ['cableDrum', 2], ['junctionBox', 1.5], ['genset', 1], ['dishFallen', 0.8],
  ['antennaDown', 0.5], ['scrap', 1.2], ['drum', 1], ['jerrycans', 1], ['trash', 1], ['pallet', 0.6]];
