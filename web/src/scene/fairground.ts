import * as THREE from 'three/webgpu';
import { fract, mrt, output, positionWorld, sin, step, time, vec3, vec4 } from 'three/tsl';
import { blend, darker, lighter, PAL } from './palette';
import { type SiteDef, SiteKind } from '../protocol';
import { painted } from './paint';
import { box, cone, cyl, merge, octa, part, torus, type Part } from './util';

// ---- The fairground ----
//
// A small travelling fair abandoned mid-season: a fair wheel on its trailer, a carousel under
// a striped canopy, a few stalls, the generator that ran it all, and the midway between them
// strung with bunting and bulbs. The sun has had the paint: the reds gone to brick and the
// yellows to straw. Two states, `lit` or not: the generator's switch thrown lights the bulbs,
// turns the wheel and the carousel slowly, and brings a little of the old colour back. Dark is
// the default, and the place reads as a fair by its silhouette alone.
//
// The parts and their footprints, agreed with the sim (half length along the site's yaw x half
// width across it, in tiles, as wreck.go wreckHalf; +x is the front); every model keeps its
// solid body inside them:
//   ferris wheel  scenery,  2.4 x 0.8   the wheel's plane along x, so the camera at yaw 0 sees
//                                       it face on; the operator's box on +x
//   carousel      scenery,  1.6 x 1.6   its steps on +x
//   booth         lootable, 0.7 x 1.0   the wide counter on +x, three looks by seed (BOOTH_LOOKS)
//   generator     switch,   0.6 x 0.5   the panel and its lever on +x
// Built in metres and drawn at FAIR_SCALE units a metre (loot.ts's MAN: a survivor's own size),
// standing on y = 0, centred on the site's spot.
//
// What moves and glows is FairLayer's: the wheel and its gondolas, the carousel's top, and the
// bulbs (one additive mesh a model, instanced, no light of their own), the way loot.ts turns
// the windmill's sails and radio.ts's RadioLayer lays the mast's beacons. dressMidway() lays
// the loose dressing of a midway round them. FairSites lays it all from the map's sites
// (loot.ts): the yard (SiteKind.Fairground) dressed, each part on its spot, lit while the
// yard's generator runs (its searched bit), and a booth searched with its shutter down.

export const FAIR_SCALE = 0.85;
const S = FAIR_SCALE;
// The footprints, tiles.
export const FERRIS_HALF: [number, number] = [2.4, 0.8];
export const CAROUSEL_HALF: [number, number] = [1.6, 1.6];
export const BOOTH_HALF: [number, number] = [0.7, 1.0];
export const GENERATOR_HALF: [number, number] = [0.6, 0.5];

const PI = Math.PI;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

function hash(i: number, s: number): number {
  let h = Math.imul(i * 374761393 + s * 668265263, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---- Colours ----
//
// The fair's paint, sun-bleached: a brick red, a straw yellow, a cream gone to bone, a teal
// and a blue gone grey. Lit, a little of the colour comes back (bloom).
const RED = 0x8a4a36, YEL = 0xa68c52, CREAM = 0xaca184, TEAL = 0x546459, BLUE = 0x56646e, PINK = 0x93675e;
const FRAME = 0x9a927a, STEEL = PAL.steel, STEEL_DARK = PAL.steelDark;
const WOOD = blend(PAL.wood, PAL.stone, 0.3), WOOD_DARK = darker(WOOD, 0.72), WOOD_PALE = 0x857558;
const INK = PAL.inkWarm, RUBBER = PAL.rubber, BRASS = 0x86764a;
// A dead bulb's dull glass, and the same bulb burning (by day; at night the glow carries it).
const BULB = 0x5c5038, BULB_LIT = 0xd8c48a;
// The glows, added over the scene: a bulb's halo, the window's, the pool under the carousel.
const HALO = 0x9a6420, HALO_DIM = 0x5a3610, POOL = 0x342210;
// The midway's wires, drawn as lines lit by nothing.
const WIRE_LINE = 0x221e17;

// A colour's saturation pulled (k < 1) or pushed (k > 1) about its grey.
function sat(hex: number, k: number): number {
  const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255, l = 0.299 * r + 0.587 * g + 0.114 * b;
  const q = (v: number) => Math.max(0, Math.min(255, Math.round(l + (v - l) * k)));
  return (q(r) << 16) | (q(g) << 8) | q(b);
}
// The fair's paint lit: its colour coming back.
const bloom = (c: number, lit: boolean) => (lit ? lighter(sat(c, 1.3), 0.05) : c);
// The same, stronger, on what carries the bulbs (the wheel's spokes, the arch): the day's cue.
const glowPaint = (c: number, lit: boolean) => (lit ? lighter(sat(c, 1.5), 0.14) : c);

// ---- Building blocks ----

const bx = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => part(box(w, h, d), c, x, y, z, rx, ry, rz);
const cy = (r: number, h: number, c: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, seg = 8, ends: 'both' | 'top' | 'bottom' | 'none' = 'both', r2 = r) =>
  part(cyl(r, r2, h, seg, ends), c, x, y, z, rx, ry, rz);

// A prism t across from a to b, open at its ends: 4 sides (8 triangles) or 3 (6).
function bar(a: THREE.Vector3, b: THREE.Vector3, t: number, c: number, sides = 4): Part {
  const d = b.clone().sub(a), len = d.length();
  const g = new THREE.CylinderGeometry(t * 0.7071, t * 0.7071, len, sides, 1, true);
  if (sides === 4) g.rotateY(PI / 4);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return { geo: g, color: c };
}
// A fan of triangles over a convex outline, facing the side it winds anticlockwise to; both
// sides with `both`.
function poly(pts: THREE.Vector3[], c: number, both = false): Part {
  const a: number[] = [];
  for (let i = 1; i + 1 < pts.length; i++) {
    a.push(...pts[0].toArray(), ...pts[i].toArray(), ...pts[i + 1].toArray());
    if (both) a.push(...pts[0].toArray(), ...pts[i + 1].toArray(), ...pts[i].toArray());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
  return { geo: g, color: c };
}
// A flat face w by h standing up, facing +z turned by ry: two triangles.
const face = (w: number, h: number, c: number, x: number, y: number, z: number, ry = 0, rx = 0) => part(new THREE.PlaneGeometry(w, h), c, x, y, z, rx, ry, 0);
// A flat patch lying on the ground, seg triangles.
function spot(r: number, c: number, x: number, z: number, sx = 1, sz = 1, seg = 7, ry = 0, y = 0.012): Part {
  const g = new THREE.CircleGeometry(r, seg);
  g.rotateX(-PI / 2);
  return part(g, c, x, y, z, 0, ry, 0, sx, 1, sz);
}
// A bulb: a little four-sided point of glass, open below (the camera looks down on it), or
// pointing out of the wheel's plane (rx a quarter turn): 4 triangles.
const pip = (r: number) => new THREE.ConeGeometry(r, r * 1.3, 4, 1, true);
const bulb = (x: number, y: number, z: number, lit: boolean, r = 0.06, rx = 0) => part(pip(r), lit ? BULB_LIT : BULB, x, y, z, rx, PI / 4, 0);
// A faint warm pool the bulbs throw on the ground, for the glow mesh.
const pool = (r: number, x: number, z: number, c = POOL) => spot(r, c, x, z, 1, 1, 7, 0, 0.03);
// Its halo, for the glow mesh: the same shape, larger.
const halo = (x: number, y: number, z: number, r = 0.2, c = HALO, rx = 0) => part(pip(r), c, x, y, z, rx, 0.6, 0);

function moved(ps: Part[], m: THREE.Matrix4): Part[] {
  for (const p of ps) p.geo.applyMatrix4(m);
  return ps;
}
// Parts built round their own origin, set at (x, y, z) turned ry about y (and rz, rx).
function at(ps: Part[], x: number, y: number, z: number, ry = 0, rz = 0, rx = 0): Part[] {
  return moved(ps, new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YZX')), V(1, 1, 1)));
}

// ---- The ferris wheel ----
//
// A small fair wheel of eight open gondolas on its own trailer: two A-frames of faded red
// lattice carry the axle 5.75 m up, the wheel 8 m across (top 9.75 m, 8.3 tiles: the place's
// skyline, under the windmill's sails), its rims bone-white with bulbs along them. The
// operator's box with its lever stands on the deck at +x, steps up to the gondola at the
// bottom on +z, the drive motor at -x. One gondola hangs askew on a seized pin.

const FR = 4.0, FHUB = 5.75, FN = 8, RIM_Z = 0.62, DECK = 0.5;
// For the layer: the hub's height and the wheel's radius in metres.
export const FERRIS = { hub: FHUB, r: FR, n: FN };
const GONDOLA = [RED, YEL, TEAL, CREAM];
// The angle the dark wheel stopped at, and the gondola stuck askew.
const FERRIS_REST = 0.21, ASKEW = 3, ASKEW_TILT = 0.28;

export function ferrisFrame(lit: boolean): Part[] {
  const p: Part[] = [], frame = bloom(RED, lit);
  // The trailer's deck on its jacks, wheels under its ends, a worn path down its middle.
  p.push(bx(5.3, 0.22, 1.6, STEEL_DARK, 0, DECK - 0.11, 0));
  p.push(face(4.6, 1.3, 0x4a4a42, 0, DECK + 0.002, 0, 0, -PI / 2));
  p.push(face(1.6, 0.6, 0x5a5850, 0, DECK + 0.004, 0.2, 0, -PI / 2));
  for (const sx of [-1.9, -1.3, 1.3]) for (const sz of [1, -1]) p.push(cy(0.3, 0.2, RUBBER, sx, 0.3, sz * 0.7, PI / 2, 0, 0, 8, 'both'));
  for (const sx of [-2.5, 2.5]) for (const sz of [1, -1]) {
    p.push(bar(V(sx, DECK - 0.2, sz * 0.7), V(sx + Math.sign(sx) * 0.15, 0.08, sz * 0.86), 0.08, STEEL, 3));
    p.push(bx(0.34, 0.1, 0.24, WOOD, sx + Math.sign(sx) * 0.15, 0.05, sz * 0.84));
  }
  // The A-frames, a leg to each end of the deck, braced across.
  const legX = (y: number) => 2.45 * (1 - (y - DECK) / (FHUB - DECK));
  for (const sz of [1, -1]) {
    const zb = sz * 0.86, zt = sz * 0.78, zAt = (y: number) => zb + (zt - zb) * (y - DECK) / (FHUB - DECK);
    for (const sx of [1, -1]) p.push(bar(V(sx * 2.45, DECK, zb), V(sx * 0.12, FHUB - 0.1, zt), 0.17, frame));
    for (const y of [1.9, 3.5]) p.push(bar(V(-legX(y), y, zAt(y)), V(legX(y), y, zAt(y)), 0.08, frame, 3));
    p.push(bar(V(-legX(1.9), 1.9, zAt(1.9)), V(legX(3.5), 3.5, zAt(3.5)), 0.06, frame, 3));
    p.push(bar(V(legX(1.9), 1.9, zAt(1.9)), V(-legX(3.5), 3.5, zAt(3.5)), 0.06, frame, 3));
    // The bearing block at the top.
    p.push(bx(0.42, 0.42, 0.16, STEEL_DARK, 0, FHUB, sz * 0.8));
  }
  // The axle through both.
  p.push(cy(0.13, 1.84, STEEL, 0, FHUB, 0, PI / 2, 0, 0, 6, 'both'));
  // The drive: a motor box on the deck at the back with its belt guard up to the rim.
  p.push(bx(0.8, 0.62, 0.7, bloom(TEAL, lit), -1.95, DECK + 0.31, 0));
  p.push(bx(0.84, 0.05, 0.74, darker(TEAL, 0.7), -1.95, DECK + 0.64, 0));
  p.push(bx(0.06, 0.4, 0.3, INK, -1.54, DECK + 0.3, 0.1));
  // The operator's box at the front: bone with a red roof, its window towards +x, the lever.
  const ox = 2.12, oz = -0.12;
  p.push(bx(0.86, 1.3, 0.98, bloom(CREAM, lit), ox, DECK + 0.65, oz));
  p.push(bx(1.0, 0.08, 1.12, bloom(RED, lit), ox, DECK + 1.34, oz, 0, 0, -0.08));
  p.push(face(0.5, 0.4, lit ? 0x8a7448 : INK, ox + 0.432, DECK + 1.0, oz, PI / 2));
  p.push(face(0.86, 0.12, bloom(RED, lit), ox + 0.432, DECK + 0.6, oz, PI / 2));
  p.push(face(0.6, 0.4, 0x4a3e2e, ox, DECK + 0.25, oz + 0.492));
  p.push(bar(V(ox - 0.5, DECK + 0.7, oz + 0.3), V(ox - 0.55, DECK + 1.1, oz + 0.3 + (lit ? -0.15 : 0.15)), 0.04, STEEL_DARK, 3));
  p.push(bx(0.07, 0.07, 0.07, PAL.medRed, ox - 0.55, DECK + 1.12, oz + 0.3 + (lit ? -0.15 : 0.15)));
  // The loading rail at the bottom gondola, a gap in it at the steps, the steps on +z.
  for (const sx of [-1, 1]) {
    p.push(bar(V(sx * 0.45, DECK, 0.8), V(sx * 0.45, DECK + 0.95, 0.8), 0.05, frame, 3));
    p.push(bar(V(sx * 1.25, DECK, 0.8), V(sx * 1.25, DECK + 0.95, 0.8), 0.05, frame, 3));
    p.push(bar(V(sx * 0.45, DECK + 0.95, 0.8), V(sx * 1.25, DECK + 0.95, 0.8), 0.05, frame, 3));
  }
  p.push(bx(0.8, 0.17, 0.3, WOOD, 0, 0.085, 1.05), bx(0.8, 0.17, 0.2, WOOD_DARK, 0, 0.25, 0.9));
  // Oil under the motor, blocks lying about.
  p.push(spot(0.6, PAL.shadowDeep, -1.9, 0.1, 1.4, 0.9));
  p.push(bx(0.4, 0.12, 0.2, WOOD_DARK, 2.1, 0.06, 1.15, 0, 0.5, 0));
  return p;
}

// The wheel itself, about the hub at the origin, in the x-y plane: the two rims, the inner
// rings, the spokes and their braces, the gondolas' pins across, the hub, dead bulbs on the
// rims and spokes (both rims: the camera turns).
export function ferrisWheel(lit: boolean): Part[] {
  const p: Part[] = [], rim = lit ? lighter(FRAME, 0.08) : FRAME, spoke = glowPaint(RED, lit);
  const pt = (r: number, a: number, z: number) => V(Math.cos(a) * r, Math.sin(a) * r, z);
  const RS = 16;
  for (const sz of [1, -1]) {
    const z = sz * RIM_Z;
    for (let i = 0; i < RS; i++) p.push(bar(pt(FR, i * 2 * PI / RS, z), pt(FR, (i + 1) * 2 * PI / RS, z), 0.11, rim, 3));
    for (let i = 0; i < FN; i++) p.push(bar(pt(2.1, i * 2 * PI / FN, z), pt(2.1, (i + 1) * 2 * PI / FN, z), 0.07, spoke, 3));
    for (let i = 0; i < FN; i++) {
      const a = i * 2 * PI / FN;
      p.push(bar(pt(0.36, a, z * 0.75), pt(FR, a, z), 0.09, spoke, 3));
      p.push(bar(pt(2.1, a, z), pt(FR, a + PI / FN, z), 0.05, rim, 3));
    }
    for (let i = 0; i < RS; i++) p.push(bulb(Math.cos((i + 0.5) * 2 * PI / RS) * FR, Math.sin((i + 0.5) * 2 * PI / RS) * FR, z + sz * 0.05, lit, 0.06, sz * PI / 2));
    for (let i = 0; i < FN; i++) p.push(bulb(Math.cos(i * 2 * PI / FN) * 2.9, Math.sin(i * 2 * PI / FN) * 2.9, z + sz * 0.05, lit, 0.06, sz * PI / 2));
  }
  for (let i = 0; i < FN; i++) p.push(bar(pt(FR, i * 2 * PI / FN, -RIM_Z), pt(FR, i * 2 * PI / FN, RIM_Z), 0.07, STEEL_DARK, 3));
  // A ring of bulbs round the hub's face, both sides.
  for (const sz of [1, -1]) for (let i = 0; i < 8; i++) p.push(bulb(Math.cos(i * PI / 4) * 0.62, Math.sin(i * PI / 4) * 0.62, sz * 0.62, lit, 0.07, sz * PI / 2));
  p.push(cy(0.42, 1.2, spoke, 0, 0, 0, PI / 2, 0, 0, 8, 'both'));
  p.push(cy(0.2, 1.3, bloom(YEL, lit), 0, 0, 0, PI / 2, 0, 0, 6, 'both'));
  return p;
}
export function ferrisWheelGlow(): Part[] {
  const p: Part[] = [], RS = 16;
  for (const sz of [1, -1]) {
    const z = sz * (RIM_Z + 0.07);
    for (let i = 0; i < RS; i++) p.push(halo(Math.cos((i + 0.5) * 2 * PI / RS) * FR, Math.sin((i + 0.5) * 2 * PI / RS) * FR, z, 0.22, HALO, sz * PI / 2));
    for (let i = 0; i < FN; i++) p.push(halo(Math.cos(i * 2 * PI / FN) * 2.9, Math.sin(i * 2 * PI / FN) * 2.9, z, 0.18, HALO, sz * PI / 2));
  }
  // The hub's cluster: its ring of bulbs and a broad glow over them, both faces.
  for (const sz of [1, -1]) {
    for (let i = 0; i < 8; i++) p.push(halo(Math.cos(i * PI / 4) * 0.62, Math.sin(i * PI / 4) * 0.62, sz * 0.66, 0.22, HALO, sz * PI / 2));
    p.push(halo(0, 0, sz * 0.7, 1.1, HALO_DIM, sz * PI / 2));
  }
  return p;
}

// Gondola c (its colour) hanging from its pin at the origin: an open tub with a seat back, on
// two hangers under a little pyramid roof.
export function ferrisGondola(c: number, lit: boolean): Part[] {
  const col = bloom(GONDOLA[c % GONDOLA.length], lit), roof = c % 2 ? bloom(darker(RED, 0.8), lit) : bloom(darker(CREAM, 0.78), lit);
  return [
    bar(V(0, 0.05, 0.47), V(0, -0.82, 0.47), 0.05, STEEL_DARK, 3),
    bar(V(0, 0.05, -0.47), V(0, -0.82, -0.47), 0.05, STEEL_DARK, 3),
    part(cone(0.66, 0.22, 4), roof, 0, 0.18, 0, 0, PI / 4, 0),
    bx(0.95, 0.5, 0.95, col, 0, -1.07, 0),
    bx(1.0, 0.06, 1.0, darker(col, 0.72), 0, -0.8, 0),
    face(0.84, 0.84, 0x2e261c, 0, -0.766, 0, 0, -PI / 2),
    bx(0.08, 0.32, 0.82, col, -0.36, -0.62, 0),
  ];
}

// The whole wheel standing still at an angle, for a model that does not turn (loot.ts PROPS).
export function ferrisProp(lit: boolean, angle = FERRIS_REST): Part[] {
  const p = ferrisFrame(lit);
  p.push(...at(ferrisWheel(lit), 0, FHUB, 0, 0, angle));
  for (let i = 0; i < FN; i++) {
    const a = angle + i * 2 * PI / FN;
    p.push(...at(ferrisGondola(i, lit), Math.cos(a) * FR, FHUB + Math.sin(a) * FR, 0, 0, i === ASKEW ? ASKEW_TILT : 0));
  }
  return p;
}
// The frame's glow: the operator's window.
export function ferrisFrameGlow(): Part[] {
  return [halo(2.12 + 0.5, DECK + 1.0, -0.12, 0.35, HALO_DIM), bx(0.02, 0.38, 0.48, 0x7a5a28, 2.12 + 0.44, DECK + 1.0, -0.12)];
}

// ---- The carousel ----
//
// A little galloper under a striped canopy, 3.7 m across: the canopy's twelve gores in faded
// red and bone with a scalloped valance and a finial, the centre column's painted panels, six
// brass poles with four horses on them; one pole bare, one snapped, and the missing horse lying
// in the grass by the steps. The plinth and steps stand still; the rest turns (carouselTop).

const CR = 1.75, CAN_Y = 2.55, CAN_R = 2.0, PEAK = 3.3, PLAT = 0.3, TORN = 4;
const HORSE = [0xb8a274, 0xa47c4a, 0x8c6038, 0xc0ac80];
const SADDLE = [RED, TEAL, BLUE, YEL];

// A carousel horse facing +x, its middle on the pole at the origin, galloping.
function horse(c: number, saddle: number, lit: boolean): Part[] {
  const mane = darker(c, 0.5);
  return [
    bx(0.8, 0.28, 0.22, c, 0, 0, 0),
    bar(V(0.3, 0.06, 0), V(0.5, 0.36, 0), 0.15, c),
    bx(0.3, 0.13, 0.12, c, 0.64, 0.36, 0, 0, 0, -0.55),
    bx(0.26, 0.05, 0.05, mane, 0.4, 0.33, 0, 0, 0, 0.98),
    bar(V(0.3, -0.08, 0.07), V(0.52, -0.3, 0.07), 0.06, c, 3),
    bar(V(0.3, -0.08, -0.07), V(0.45, -0.34, -0.07), 0.06, c, 3),
    bar(V(-0.3, -0.08, 0.07), V(-0.56, -0.32, 0.07), 0.06, c, 3),
    bar(V(-0.3, -0.08, -0.07), V(-0.52, -0.36, -0.07), 0.06, c, 3),
    bar(V(-0.4, 0.06, 0), V(-0.62, -0.16, 0), 0.06, mane, 3),
    bx(0.28, 0.06, 0.26, bloom(saddle, lit), 0, 0.16, 0),
  ];
}

export function carouselBase(lit: boolean): Part[] {
  const p: Part[] = [];
  p.push(cy(1.82, 0.26, WOOD_DARK, 0, 0.13, 0, 0, 0, 0, 12, 'top', 1.85));
  // The skirt's panels, red and bone in turn.
  for (let i = 0; i < 12; i++) {
    const a = (i + 0.5) * PI / 6;
    p.push(face(0.82, 0.16, i % 2 ? bloom(RED, lit) : bloom(CREAM, lit), Math.cos(a) * 1.86, 0.13, Math.sin(a) * 1.86, PI / 2 - a));
  }
  p.push(bx(0.5, 0.13, 0.9, WOOD, 2.02, 0.065, 0));
  // The horse that came off, lying on its side in the grass, its pole beside it.
  p.push(...at(horse(HORSE[1], SADDLE[1], lit), 1.35, 0.13, 2.3, 0.7, 0, PI / 2 - 0.1));
  p.push(bar(V(0.6, 0.04, 2.55), V(1.9, 0.04, 2.95), 0.06, BRASS, 3));
  return p;
}

export function carouselTop(lit: boolean): Part[] {
  const p: Part[] = [], red = bloom(RED, lit), cream = bloom(CREAM, lit), yel = bloom(YEL, lit);
  p.push(cy(CR, 0.08, WOOD_PALE, 0, PLAT, 0, 0, 0, 0, 12, 'top'));
  // The centre column: painted panels, a band top and bottom.
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * PI / 4;
    p.push(face(0.26, 2.1, i % 2 ? darker(TEAL, 0.9) : 0x5a5446, Math.cos(a) * 0.3, PLAT + 1.1, Math.sin(a) * 0.3, PI / 2 - a));
  }
  p.push(cy(0.42, 0.14, yel, 0, PLAT + 0.1, 0, 0, 0, 0, 8, 'top'));
  p.push(cy(0.4, 0.18, red, 0, CAN_Y - 0.1, 0, 0, 0, 0, 8, 'none'));
  // The canopy's gores and its valance.
  const G = 12;
  for (let i = 0; i < G; i++) {
    const a0 = i * 2 * PI / G, a1 = (i + 1) * 2 * PI / G;
    const r0 = V(Math.cos(a0) * CAN_R, CAN_Y, Math.sin(a0) * CAN_R), r1 = V(Math.cos(a1) * CAN_R, CAN_Y, Math.sin(a1) * CAN_R);
    // Weathered unevenly: every other bone gore greyer, two reds browner.
    const col = i % 2 ? (i % 4 === 1 ? cream : darker(cream, 0.86)) : (i === 2 || i === 8 ? darker(red, 0.84) : red);
    const top = V(0, PEAK, 0);
    if (i === TORN) {
      // Torn: the outer half gone (the horses show through), a flap of it hanging from the tear.
      const q0 = top.clone().lerp(r0, 0.5), q1 = top.clone().lerp(r1, 0.5);
      p.push(poly([top, q1, q0], col));
      p.push(poly([q0, q0.clone().lerp(q1, 0.55), q0.clone().lerp(q1, 0.3).setY(q0.y - 0.62)], darker(col, 0.8), true));
      continue;
    }
    p.push(poly([top, r1, r0], col));
    const m0 = r0.clone().lerp(r1, 0.5);
    p.push(poly([r0, r1, r1.clone().setY(CAN_Y - 0.17), m0.clone().setY(CAN_Y - 0.3), r0.clone().setY(CAN_Y - 0.17)], i % 2 ? red : yel, true));
  }
  p.push(part(cone(0.1, 0.4, 5), yel, 0, PEAK + 0.18, 0));
  p.push(poly([V(0, PEAK + 0.6, 0), V(0.32, PEAK + 0.53, 0), V(0, PEAK + 0.45, 0)], red, true));
  p.push(bar(V(0, PEAK + 0.3, 0), V(0, PEAK + 0.62, 0), 0.025, STEEL_DARK, 3));
  // The poles: four with horses, one bare, one snapped off short.
  for (let k = 0; k < 6; k++) {
    const a = k * PI / 3 + 0.3, x = Math.cos(a) * 1.25, z = Math.sin(a) * 1.25;
    if (k === 4) { p.push(bar(V(x, PLAT, z), V(x, 1.15, z), 0.06, BRASS, 3), bar(V(x, 2.0, z), V(x, CAN_Y - 0.1, z), 0.06, BRASS, 3)); continue; }
    p.push(bar(V(x, PLAT, z), V(x, CAN_Y - 0.1, z), 0.06, BRASS, 3));
    if (k === 1) continue;
    const h = [1.0, 0, 1.2, 0.9, 0, 1.1][k], n = [0, 0, 1, 2, 0, 3][k];
    p.push(...at(horse(HORSE[n], SADDLE[n], lit), x, h, z, -(a + PI / 2)));
  }
  // Dead bulbs round under the rim.
  for (let i = 0; i < G; i++) { if (i === TORN) continue; const a = (i + 0.5) * 2 * PI / G; p.push(bulb(Math.cos(a) * 1.9, CAN_Y - 0.05, Math.sin(a) * 1.9, lit)); }
  return p;
}
export function carouselGlow(): Part[] {
  const p: Part[] = [];
  for (let i = 0; i < 12; i++) { if (i === TORN) continue; const a = (i + 0.5) * PI / 6; p.push(halo(Math.cos(a) * 1.9, CAN_Y - 0.08, Math.sin(a) * 1.9, 0.24)); }
  p.push(part(cyl(2.3, 2.3, 0.01, 12, 'top'), POOL, 0, 0.36, 0));
  return p;
}
export function carouselProp(lit: boolean, angle = 0.4): Part[] {
  return [...carouselBase(lit), ...at(carouselTop(lit), 0, 0, 0, angle)];
}

// ---- The booths ----
//
// A stall 1.65 m deep and 2.35 wide, its wide counter on +x under a striped awning: a shed of
// painted boards with the front open over the counter. Three looks: a game stall (red and bone,
// a prize rack of faded plush, a pyramid of cans), a food stall (straw on worn olive, a griddle
// and its hood, a blank board over the counter, a gas bottle), and a popcorn cart (red, a glass
// case of popcorn under its own little striped canopy, on two spoked wheels) with its stool and
// boxes.

const BX = 0.8, BZ = 1.12;
// The food stall's boards: a worn grey olive, not the bone of new paint.
const OLIVE = 0x6a6246;
// Where the shed's header stands (x), for a board on it.
const HEAD_X = 0.42;

function shed(lit: boolean, wall: number, a: number, b: number): Part[] {
  const p: Part[] = [], w = bloom(wall, lit), sa = bloom(a, lit), sb = bloom(b, lit);
  const back = -0.78, front = 0.36, mid = (front + back) / 2, len = front - back;
  p.push(bx(0.06, 2.1, 2 * BZ, w, back, 1.05, 0));
  // The back: board seams, a stripe under the eaves, grime at the foot.
  for (const z of [-0.75, -0.25, 0.25, 0.75]) p.push(face(0.03, 1.9, darker(wall, 0.7), back - 0.031, 1.0, z, -PI / 2));
  p.push(face(2 * BZ, 0.18, sb, back - 0.032, 1.85, 0, -PI / 2), face(2 * BZ, 0.16, darker(wall, 0.55), back - 0.032, 0.08, 0, -PI / 2));
  for (const sz of [1, -1]) {
    p.push(bx(len, 2.1, 0.06, w, mid, 1.05, sz * BZ));
    p.push(face(len, 0.18, sb, mid, 1.85, sz * (BZ + 0.032), sz > 0 ? 0 : PI));
    p.push(face(len - 0.2, 0.7, darker(wall, 0.82), mid - 0.1, 0.4, sz * (BZ + 0.033), sz > 0 ? 0 : PI));
    p.push(face(len, 0.14, darker(wall, 0.6), mid, 0.07, sz * (BZ + 0.034), sz > 0 ? 0 : PI));
  }
  // The counter and its top, the posts, the header over the opening.
  p.push(bx(0.2, 1.0, 2 * BZ - 0.1, sa, front - 0.02, 0.5, 0));
  p.push(face(2 * BZ - 0.1, 0.22, sb, front + 0.081, 0.78, 0, PI / 2), face(2 * BZ - 0.1, 0.12, darker(a, 0.6), front + 0.082, 0.06, 0, PI / 2));
  p.push(bx(0.36, 0.05, 2 * BZ + 0.02, WOOD, front + 0.02, 1.02, 0));
  for (const sz of [1, -1]) p.push(bx(0.08, 2.1, 0.08, WOOD_DARK, front + 0.03, 1.05, sz * (BZ - 0.01)));
  p.push(bx(0.08, 0.3, 2 * BZ, w, front + 0.03, 1.97, 0));
  // The roof, sloping back, felt patched, a batten across; the awning out over the counter.
  p.push(bx(1.5, 0.06, 2 * BZ + 0.12, WOOD_DARK, -0.1, 2.17, 0, 0, 0, 0.06));
  p.push(face(0.5, 0.6, 0x3a3428, -0.45, 2.221, 0.55, 0, -PI / 2 + 0.06), face(0.4, 0.4, 0x544a3a, 0.1, 2.191, -0.6, 0, -PI / 2 + 0.06));
  p.push(bx(1.44, 0.04, 0.05, WOOD, -0.1, 2.22, 0, 0, 0, 0.06));
  const N = 8, x0 = front + 0.04, x1 = BX - 0.02, y0 = 2.14, y1 = 1.86;
  for (let i = 0; i < N; i++) {
    const z0 = -BZ - 0.04 + i * (2 * BZ + 0.08) / N, z1 = z0 + (2 * BZ + 0.08) / N, c = i % 2 ? sb : sa;
    p.push(poly([V(x0, y0, z0), V(x0, y0, z1), V(x1, y1, z1), V(x1, y1, z0)], c));
    p.push(poly([V(x1, y1, z0), V(x1, y1, z1), V(x1, y1 - 0.14, (z0 + z1) / 2)], c, true));
  }
  return p;
}

function boothGame(lit: boolean): Part[] {
  const p = shed(lit, RED, RED, CREAM);
  // The prize rack on the back wall: two shelves of plush, more hanging from a rail.
  for (const y of [1.05, 1.5]) p.push(bx(0.3, 0.04, 2.0, WOOD, -0.6, y, 0));
  const toys = [PINK, TEAL, YEL, BLUE, 0x7a5a6a, CREAM, 0x6a7a4a, PINK, YEL, 0x7a5a6a];
  toys.forEach((c, i) => p.push(part(octa(0.11), bloom(c, lit), -0.6, (i < 5 ? 1.17 : 1.62), -0.8 + (i % 5) * 0.4, i, i * 0.7, 0, 1, 1.2, 1)));
  p.push(bar(V(-0.15, 1.95, -1.0), V(-0.15, 1.95, 1.0), 0.03, STEEL_DARK, 3));
  for (let i = 0; i < 5; i++) p.push(part(octa(0.1), bloom(toys[(i * 3) % 8], lit), -0.15, 1.74, -0.8 + i * 0.4, i, 0, 0, 0.9, 1.4, 0.9));
  // A pyramid of tin cans on the counter, one knocked off.
  for (let r = 0; r < 3; r++) for (let k = 0; k < 3 - r; k++) p.push(cy(0.045, 0.11, 0x8a8a7a, 0.38, 1.1 + r * 0.11, -0.42 + k * 0.1 + r * 0.05, 0, 0, 0, 4, 'top'));
  p.push(cy(0.045, 0.11, 0x8a8a7a, 0.7, 0.045, 0.5, PI / 2, 0.6, 0, 5, 'both'));
  // The big bear the stall never gave away, hanging at the corner of the awning.
  p.push(part(octa(0.17), bloom(PINK, lit), 0.66, 1.42, 0.95, 0, 0, 0, 1, 1.25, 1));
  p.push(part(octa(0.12), bloom(PINK, lit), 0.66, 1.7, 0.95));
  p.push(bar(V(0.66, 1.8, 0.95), V(0.66, 1.95, 0.95), 0.02, INK, 3));
  return p;
}

function boothFood(lit: boolean): Part[] {
  const p = shed(lit, OLIVE, YEL, CREAM);
  // The griddle and its hood at the back, the hood's flue through the roof.
  p.push(bx(0.45, 0.85, 1.0, STEEL, -0.52, 0.43, 0.3), bx(0.47, 0.04, 1.02, STEEL_DARK, -0.52, 0.88, 0.3));
  p.push(bx(0.45, 0.35, 1.0, darker(STEEL, 0.85), -0.55, 1.75, 0.3), cy(0.07, 0.6, STEEL_DARK, -0.55, 2.2, 0.6, 0, 0, 0, 5, 'top'));
  p.push(face(0.4, 0.5, bloom(TEAL, lit), -0.29, 1.4, -0.65, PI / 2));
  // A stack of cups and a napkin box on the counter.
  p.push(cy(0.05, 0.3, 0xb0a890, 0.38, 1.2, 0.75, 0, 0, 0, 5, 'top'), bx(0.12, 0.1, 0.18, bloom(RED, lit), 0.4, 1.1, -0.7));
  // The blank board over the counter, its writing long gone, and a gas bottle at the back.
  p.push(bx(0.05, 0.36, 1.2, darker(0x3e4a3a, 0.9), HEAD_X, 2.32, 0), face(1.1, 0.28, 0x46523e, HEAD_X + 0.026, 2.32, 0, PI / 2));
  p.push(cy(0.15, 0.6, bloom(RED, lit), -0.55, 0.3, -0.8, 0, 0, 0, 7, 'top'), cy(0.06, 0.1, STEEL, -0.55, 0.65, -0.8, 0, 0, 0, 5, 'top'));
  // A stool kicked over in front, under the awning.
  p.push(...at([cy(0.16, 0.05, WOOD, 0, 0.62, 0, 0, 0, 0, 6), bar(V(0.1, 0.6, 0.1), V(0.14, 0, 0.14), 0.03, STEEL_DARK, 3), bar(V(-0.1, 0.6, 0.1), V(-0.14, 0, 0.14), 0.03, STEEL_DARK, 3), bar(V(0, 0.6, -0.12), V(0, 0, -0.18), 0.03, STEEL_DARK, 3)], 0.62, 0.16, -0.75, 0.4, 0, PI / 2));
  return p;
}

function boothCart(lit: boolean): Part[] {
  const p: Part[] = [], red = bloom(RED, lit), cream = bloom(CREAM, lit);
  const cx = 0;
  // The cart: a red box on two spoked wheels, a handle at the back.
  p.push(bx(0.62, 0.55, 1.05, red, cx, 0.68, 0));
  p.push(face(1.05, 0.12, cream, cx + 0.311, 0.8, 0, PI / 2));
  for (const sz of [1, -1]) {
    p.push(cy(0.34, 0.05, WOOD_DARK, cx, 0.36, sz * 0.6, PI / 2, 0, 0, 10, 'both'));
    p.push(cy(0.06, 0.08, STEEL_DARK, cx, 0.36, sz * 0.6, PI / 2, 0, 0, 5, 'both'));
    for (let k = 0; k < 3; k++) p.push(bar(V(cx + Math.cos(k * PI / 3) * 0.3, 0.36 + Math.sin(k * PI / 3) * 0.3, sz * 0.63), V(cx - Math.cos(k * PI / 3) * 0.3, 0.36 - Math.sin(k * PI / 3) * 0.3, sz * 0.63), 0.025, cream, 3));
  }
  p.push(bar(V(cx - 0.3, 0.8, 0.4), V(cx - 0.72, 0.9, 0.4), 0.04, STEEL_DARK, 3), bar(V(cx - 0.3, 0.8, -0.4), V(cx - 0.72, 0.9, -0.4), 0.04, STEEL_DARK, 3));
  p.push(bar(V(cx - 0.72, 0.9, 0.42), V(cx - 0.72, 0.9, -0.42), 0.04, STEEL_DARK, 3));
  p.push(bar(V(cx - 0.25, 0.4, 0), V(cx - 0.4, 0, 0), 0.04, STEEL_DARK, 3));
  // The glass case of popcorn, its frame, and the canopy over it on four poles.
  p.push(bx(0.52, 0.5, 0.95, 0x4e5450, cx, 1.21, 0), bx(0.48, 0.24, 0.9, 0xb49e60, cx, 1.08, 0));
  p.push(bx(0.58, 0.05, 1.0, red, cx, 1.48, 0));
  for (const sx of [-1, 1]) for (const sz of [1, -1]) p.push(bar(V(cx + sx * 0.27, 1.5, sz * 0.47), V(cx + sx * 0.27, 2.0, sz * 0.47), 0.03, STEEL, 3));
  const G = 8, cr = 0.78, cyY = 2.0;
  for (let i = 0; i < G; i++) {
    const a0 = i * 2 * PI / G, a1 = (i + 1) * 2 * PI / G;
    const r0 = V(cx + Math.cos(a0) * cr, cyY, Math.sin(a0) * cr), r1 = V(cx + Math.cos(a1) * cr, cyY, Math.sin(a1) * cr);
    p.push(poly([V(cx, cyY + 0.32, 0), r1, r0], i % 2 ? cream : red));
    p.push(poly([r0, r1, r1.clone().lerp(r0, 0.5).setY(cyY - 0.12)], i % 2 ? red : cream, true));
  }
  // The stool, boxes of cones, spilt popcorn and its paper boxes on the ground.
  p.push(cy(0.15, 0.05, WOOD, -0.45, 0.55, -0.95, 0, 0, 0, 6, 'top'), cy(0.035, 0.52, STEEL_DARK, -0.45, 0.27, -0.95, 0, 0, 0, 4, 'none'));
  p.push(bx(0.4, 0.3, 0.32, PAL.canvasLight, -0.45, 0.15, 0.92, 0, 0.3, 0), bx(0.36, 0.26, 0.3, PAL.canvas, -0.43, 0.43, 0.9, 0, 0.1, 0));
  p.push(spot(0.32, 0xa8955c, 0.55, 0.3, 1.3, 0.8, 6), spot(0.12, 0xb49e60, 0.45, -0.6, 1, 1, 5));
  p.push(bx(0.08, 0.12, 0.06, red, 0.65, 0.04, -0.2, PI / 2, 0.4, 0), bx(0.08, 0.12, 0.06, cream, 0.4, 0.04, 0.85, PI / 2, 1.2, 0));
  return p;
}

export const BOOTH_LOOKS: ((lit: boolean) => Part[])[] = [boothGame, boothFood, boothCart];
// Which look a booth takes, by its seed.
export const boothLook = (seed: number) => Math.floor(hash(seed, 17) * BOOTH_LOOKS.length);
// Searched (open): a shade darker, picked over and dusty as loot.ts's props, a stall's shutter
// pulled down over its counter, the cart's case under a tarp.
export function boothProp(lit: boolean, look = 0, open = false): Part[] {
  const k = look % BOOTH_LOOKS.length, p = [...BOOTH_LOOKS[k](lit), ...boothBulbs(k, lit, false)];
  if (!open) return p;
  for (const q of p) q.color = darker(q.color, 0.8);
  p.push(...(k === 2 ? boothTarp() : boothShutter()));
  return p;
}
// The roller shutter: pale galvanised sheet, rust coming through, from the header to the
// counter, its ribs and its bottom rail.
const SHUTTER = blend(0x9a9482, PAL.rust, 0.15);
function boothShutter(): Part[] {
  const x = 0.445, w = 2 * BZ - 0.1, p: Part[] = [face(w, 0.86, SHUTTER, x, 1.47, 0, PI / 2)];
  for (const y of [1.06, 1.24, 1.42, 1.6]) p.push(face(w, 0.035, darker(SHUTTER, 0.68), x + 0.002, y, 0, PI / 2));
  p.push(face(0.5, 0.45, blend(SHUTTER, PAL.rust, 0.55), x + 0.003, 1.3, 0.5, PI / 2));
  return p;
}
// The cart's: a canvas tarp over its glass case, roped.
function boothTarp(): Part[] {
  return [bx(0.58, 0.48, 1.0, PAL.canvas, 0, 1.23, 0), face(0.6, 0.04, INK, 0, 1.475, 0.25, 0, -PI / 2), face(0.6, 0.04, INK, 0, 1.475, -0.25, 0, -PI / 2)];
}
// A string of bulbs along the awning's edge, or round the cart's canopy.
function boothBulbs(look: number, lit: boolean, glow: boolean): Part[] {
  const p: Part[] = [];
  if (look === 2) {
    for (let i = 0; i < 8; i++) { const a = (i + 0.5) * PI / 4, x = Math.cos(a) * 0.78, z = Math.sin(a) * 0.78; p.push(glow ? halo(x, 1.88, z, 0.18) : bulb(x, 1.9, z, lit, 0.05)); }
    if (glow) p.push(bx(0.46, 0.44, 0.9, 0x5a4018, 0, 1.22, 0), halo(0, 1.22, 0, 0.45, HALO_DIM), pool(1.3, 0.3, 0));
    return p;
  }
  for (let i = 0; i < 9; i++) {
    const z = -1.04 + i * 0.26, sag = 0.06 * Math.sin((i % 2) * PI / 2);
    p.push(glow ? halo(BX - 0.02, 1.7 - sag, z, 0.18) : bulb(BX - 0.02, 1.72 - sag, z, lit, 0.05));
  }
  if (glow) p.push(halo(0.1, 1.4, 0, 0.7, HALO_DIM), pool(1.4, 0.9, 0));
  return p;
}
export const boothGlow = (look: number) => boothBulbs(look, true, true);

// ---- The generator ----
//
// A towed diesel set on a single-axle trailer, its canopy the fair's red gone to brick with a
// bone band, louvres on its flank, the exhaust black with soot; on +x the panel door and the big
// lever the players throw, and the running lamp on the roof's corner, dark red glass when off
// and burning amber when on. The cable runs off the panel along the ground in a coil.

// The canopy's paint: the medkit's red, gone dull under the dust.
const GEN_RED = blend(darker(0xa8321e, 0.78), PAL.dirt, 0.18);

export function generatorProp(lit: boolean): Part[] {
  const p: Part[] = [], body = bloom(GEN_RED, lit);
  // The chassis, axle, wheels and their guards, the A-frame drawbar and its jockey wheel.
  for (const sz of [1, -1]) p.push(bx(1.1, 0.08, 0.06, STEEL_DARK, 0.02, 0.33, sz * 0.3));
  p.push(cy(0.03, 1.0, STEEL_DARK, 0, 0.24, 0, PI / 2, 0, 0, 4, 'none'));
  for (const sz of [1, -1]) {
    p.push(cy(0.24, 0.14, RUBBER, 0, 0.24, sz * 0.47, PI / 2, 0, 0, 9, 'both'), cy(0.1, 0.15, STEEL, 0, 0.24, sz * 0.47, PI / 2, 0, 0, 6, 'both'));
    p.push(bx(0.56, 0.04, 0.18, darker(body, 0.8), 0, 0.53, sz * 0.47), bx(0.04, 0.16, 0.18, darker(body, 0.8), 0.28, 0.46, sz * 0.47));
  }
  p.push(bar(V(-0.5, 0.33, 0.3), V(-0.68, 0.3, 0.02), 0.05, STEEL_DARK), bar(V(-0.5, 0.33, -0.3), V(-0.68, 0.3, -0.02), 0.05, STEEL_DARK));
  p.push(bar(V(-0.6, 0.32, 0), V(-0.6, 0.1, 0), 0.04, STEEL, 3), cy(0.06, 0.04, RUBBER, -0.6, 0.06, 0, PI / 2, 0, 0, 6, 'both'));
  // The canopy, its roof, the bone band, louvres on the camera's flank, the exhaust.
  p.push(bx(0.95, 0.7, 0.72, body, 0.03, 0.72, 0));
  p.push(bx(0.99, 0.05, 0.76, darker(body, 0.75), 0.03, 1.09, 0));
  for (const sz of [1, -1]) p.push(face(0.95, 0.1, bloom(CREAM, lit), 0.03, 0.9, sz * 0.362, sz > 0 ? 0 : PI));
  for (let i = 0; i < 4; i++) p.push(face(0.32, 0.035, INK, -0.22, 0.52 + i * 0.07, 0.363), face(0.32, 0.035, INK, -0.22, 0.52 + i * 0.07, -0.363, PI));
  p.push(face(0.95, 0.14, darker(body, 0.55), 0.03, 0.44, 0.364));
  p.push(cy(0.04, 0.32, STEEL_DARK, -0.28, 1.27, -0.2, 0, 0, 0, 5, 'top'), face(0.4, 0.3, 0x2a2620, -0.15, 1.118, -0.18, 0, -PI / 2));
  // The panel on +x: the door, the dial plate, the lever up (on) or down (off).
  p.push(face(0.5, 0.5, darker(body, 0.85), 0.506, 0.75, 0.02, PI / 2));
  p.push(face(0.22, 0.16, 0x2e302e, 0.508, 0.85, -0.1, PI / 2));
  p.push(face(0.05, 0.05, 0x8a8c84, 0.51, 0.86, -0.06, PI / 2));
  const tip = lit ? V(0.6, 0.98, 0.14) : V(0.6, 0.6, 0.14);
  p.push(bar(V(0.52, 0.78, 0.14), tip, 0.035, STEEL_DARK, 3), bx(0.07, 0.07, 0.07, PAL.medRed, tip.x, tip.y, tip.z));
  // The running lamp on the roof's corner, in its wire cage.
  p.push(cy(0.05, 0.08, lit ? 0xd8a848 : 0x4a1a12, 0.4, 1.16, 0.26, 0, 0, 0, 6, 'top'), cy(0.06, 0.02, STEEL_DARK, 0.4, 1.21, 0.26, 0, 0, 0, 6, 'top'));
  // The cable off the panel's foot, down to the ground and away in a loose coil.
  const C = 0x26241e;
  const run = [V(0.52, 0.5, 0.25), V(0.66, 0.1, 0.36), V(0.8, 0.03, 0.5), V(1.1, 0.03, 0.52), V(1.45, 0.03, 0.3), V(1.9, 0.03, 0.42), V(2.4, 0.03, 0.25)];
  for (let i = 1; i < run.length; i++) p.push(bar(run[i - 1], run[i], 0.05, C, 3));
  p.push(part(torus(0.22, 0.03, 3, 7), C, 1.12, 0.03, 0.15, PI / 2, 0, 0), part(torus(0.18, 0.03, 3, 7), C, 1.1, 0.07, 0.17, PI / 2, 0, 0));
  // A jerrycan by the drawbar, chocks, oil and soot on the ground.
  p.push(bx(0.16, 0.34, 0.25, darker(PAL.medRed, 0.8), -0.42, 0.17, 0.42, 0, 0.3, 0));
  p.push(bx(0.14, 0.1, 0.1, WOOD, 0.24, 0.05, 0.47), spot(0.45, PAL.shadowDeep, 0.1, 0, 1.2, 0.8));
  return p;
}
export function generatorGlow(): Part[] {
  return [halo(0.4, 1.17, 0.26, 0.22), halo(0.4, 1.17, 0.26, 0.5, HALO_DIM), pool(0.9, 0.5, 0.3)];
}

// ---- Materials ----

// The materials the fair is drawn with: the props' painted light, the bulbs' additive glow and
// the strings' lines. Made once, the first time a fair is drawn.
export interface FairMats { solid: THREE.Material; glow: THREE.Material; line: THREE.Material }
let made: FairMats | null = null;
function fairMats(): FairMats { return made ??= { solid: solidMaterial(), glow: glowMaterial(), line: lineMaterial() }; }

function solidMaterial(): THREE.Material { return painted(new THREE.MeshLambertNodeMaterial({ vertexColors: true })); }
// The bulbs' glow: added over the scene, steady but for a slow breath and, here and there, a
// bulb that stutters.
function glowMaterial(): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const ph = positionWorld.x.mul(1.37).add(positionWorld.z.mul(2.11)).add(positionWorld.y.mul(0.73));
  const stutter = step(0.86, fract(ph.mul(0.53))).mul(step(0.4, fract(time.mul(1.7).add(ph))));
  m.colorNode = vec3(sin(time.mul(1.1).add(ph)).mul(0.06).add(0.94).sub(stutter.mul(0.7)));
  return m;
}
function lineMaterial(): THREE.Material {
  const m = new THREE.LineBasicNodeMaterial({ color: WIRE_LINE, depthWrite: false });
  m.mrtNode = mrt({ output, normal: vec4(0, 0, 0, 0) });
  return m;
}

// Merged and brought to tiles.
function built(ps: Part[]): THREE.BufferGeometry {
  const g = merge(ps);
  g.scale(S, S, S);
  g.computeBoundingSphere();
  return g;
}

// ---- The layer ----

export type FairKind = 'wheel' | 'carousel' | 'booth' | 'generator';
// A placed part: where it stands (tiles), the way it faces (as a site's yaw: 0 is +x, a
// quarter turn towards +z), lit or not, and a booth's look (or the seed that picks it) and
// whether it is searched.
export interface FairItem { kind: FairKind; x: number; z: number; yaw: number; lit: boolean; seed?: number; look?: number; open?: boolean }

const _m = new THREE.Matrix4(), _r = new THREE.Matrix4();

// The fair's parts as instanced meshes: one a model and state, and one for each glow, the
// wheels and gondolas and the carousels' tops turned in update() while lit. set() lays them;
// update(t) (seconds) turns them.
export class FairLayer {
  readonly group = new THREE.Group();
  private mats: FairMats;
  private geos = new Map<string, THREE.BufferGeometry>();
  private meshes: { mesh: THREE.InstancedMesh; slots: { item: FairItem; i: number; pose: (t: number, out: THREE.Matrix4) => void; still: boolean }[] }[] = [];

  constructor(parent: THREE.Object3D, mats?: Partial<FairMats>) {
    this.mats = { ...(mats?.solid && mats.glow && mats.line ? {} : fairMats()), ...mats } as FairMats;
    parent.add(this.group);
  }

  private geo(key: string): THREE.BufferGeometry {
    let g = this.geos.get(key);
    if (g) return g;
    // Keys are kind:arg:lit, the glows glow:kind:arg.
    const [kind, a, l] = key.split(':'), lit = l === '1', n = Number(a);
    const ps: Part[] = kind === 'frame' ? ferrisFrame(lit) : kind === 'wheel' ? ferrisWheel(lit) : kind === 'gondola' ? ferrisGondola(n, lit)
      : kind === 'carbase' ? carouselBase(lit) : kind === 'cartop' ? carouselTop(lit) : kind === 'booth' ? boothProp(lit, n % 3, n >= 3)
      : kind === 'gen' ? generatorProp(lit)
      : a === 'wheel' ? ferrisWheelGlow() : a === 'frame' ? ferrisFrameGlow() : a === 'carousel' ? carouselGlow() : a === 'booth' ? boothGlow(Number(l)) : generatorGlow();
    g = built(ps);
    this.geos.set(key, g);
    return g;
  }

  // The angle a wheel or carousel stands at, at t: lit, turning slowly; dark, where it stopped.
  static wheelAngle(it: FairItem, t: number): number { return it.lit ? FERRIS_REST + t * 0.22 + hash(Math.round(it.x * 7 + it.z * 13), 3) * 6.28 : FERRIS_REST; }
  static carouselAngle(it: FairItem, t: number): number { return it.lit ? t * 0.45 : 0.4; }

  set(items: FairItem[]): void {
    for (const { mesh } of this.meshes) { this.group.remove(mesh); mesh.dispose(); }
    this.meshes = [];
    const by = new Map<string, { item: FairItem; i: number; pose: (t: number, out: THREE.Matrix4) => void; still: boolean }[]>();
    const add = (key: string, item: FairItem, pose: (t: number, out: THREE.Matrix4) => void, still = true) => {
      const l = by.get(key) ?? [];
      l.push({ item, i: l.length, pose, still });
      by.set(key, l);
    };
    for (const it of items) {
      const base = (out: THREE.Matrix4) => out.makeTranslation(it.x, 0, it.z).multiply(_r.makeRotationY(-it.yaw));
      const L = it.lit ? 1 : 0;
      const still = (_t: number, out: THREE.Matrix4) => base(out);
      if (it.kind === 'wheel') {
        const wheel = (t: number, out: THREE.Matrix4) => base(out).multiply(_r.makeTranslation(0, FHUB * S, 0)).multiply(_r.makeRotationZ(FairLayer.wheelAngle(it, t)));
        add(`frame:0:${L}`, it, still);
        add(`wheel:0:${L}`, it, wheel, !it.lit);
        for (let i = 0; i < FN; i++) {
          add(`gondola:${i % GONDOLA.length}:${L}`, it, (t, out) => {
            const a = FairLayer.wheelAngle(it, t) + i * 2 * PI / FN;
            const sway = (i === ASKEW ? ASKEW_TILT : 0) + (it.lit ? 0.05 * Math.sin(t * 1.3 + i * 1.9) : 0);
            base(out).multiply(_r.makeTranslation(Math.cos(a) * FR * S, (FHUB + Math.sin(a) * FR) * S, 0)).multiply(_r.makeRotationZ(sway));
          }, !it.lit);
        }
        if (it.lit) { add('glow:wheel', it, wheel, false); add('glow:frame', it, still); }
      } else if (it.kind === 'carousel') {
        const top = (t: number, out: THREE.Matrix4) => base(out).multiply(_r.makeRotationY(FairLayer.carouselAngle(it, t)));
        add(`carbase:0:${L}`, it, still);
        add(`cartop:0:${L}`, it, top, !it.lit);
        if (it.lit) add('glow:carousel', it, top, false);
      } else if (it.kind === 'booth') {
        const look = it.look ?? boothLook(it.seed ?? 0);
        add(`booth:${look + (it.open ? 3 : 0)}:${L}`, it, still);
        if (it.lit) add(`glow:booth:${look}`, it, still);
      } else {
        add(`gen:0:${L}`, it, still);
        if (it.lit) add('glow:generator', it, still);
      }
    }
    for (const [key, slots] of by) {
      const glow = key.startsWith('glow:');
      const mesh = new THREE.InstancedMesh(this.geo(key), glow ? this.mats.glow : this.mats.solid, slots.length);
      mesh.frustumCulled = false;
      if (glow) mesh.renderOrder = 3;
      else { mesh.castShadow = true; mesh.receiveShadow = true; }
      mesh.name = 'fair'; mesh.userData.key = key;
      for (const s of slots) { s.pose(0, _m); mesh.setMatrixAt(s.i, _m); }
      this.meshes.push({ mesh, slots });
      this.group.add(mesh);
    }
  }

  update(t: number): void {
    for (const { mesh, slots } of this.meshes) {
      let moved = false;
      for (const s of slots) if (!s.still) { s.pose(t, _m); mesh.setMatrixAt(s.i, _m); moved = true; }
      if (moved) mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

// ---- The midway's dressing ----
//
// What lies about between the rides and stalls: the trampled ground (worn grass gone to dirt,
// a sawdust aisle in from the entrance), the ticket arch at the entrance (the middle of the
// rectangle's +x edge) and its kiosk, poles round the edge strung with bunting and bulbs (a
// string fallen, a pole down), fallen pennants, litter, a tipped bin, a lost bear. The bulbs
// burn only lit.

// A box to keep clear (tiles): its middle, half length along its yaw and half width across.
export interface FairBox { x: number; z: number; hx: number; hz: number; yaw?: number }

function inBox(b: FairBox, x: number, z: number, pad: number): boolean {
  const c = Math.cos(b.yaw ?? 0), s = Math.sin(b.yaw ?? 0), dx = x - b.x, dz = z - b.z;
  const u = dx * c + dz * s, v = -dx * s + dz * c;
  return Math.abs(u) < b.hx + pad && Math.abs(v) < b.hz + pad;
}
function catenary(a: THREE.Vector3, b: THREE.Vector3, sag: number, n: number): THREE.Vector3[] {
  const l = [a];
  for (let i = 1; i <= n; i++) { const t = i / n, q = a.clone().lerp(b, t); q.y -= sag * 4 * t * (1 - t); l.push(q); }
  return l;
}

// The ticket arch, in metres, w across between its posts, facing +x: two posts in red, a
// bone arch board with a red rim over them, a star on top, bulbs under the board.
function ticketArch(w: number, lit: boolean): { parts: Part[]; bulbs: THREE.Vector3[] } {
  const p: Part[] = [], red = glowPaint(RED, lit), cream = glowPaint(CREAM, lit), yel = glowPaint(YEL, lit), H = 3.1;
  for (const sz of [1, -1]) {
    p.push(bx(0.26, H, 0.26, red, 0, H / 2, sz * w / 2), bx(0.34, 0.14, 0.34, yel, 0, H + 0.07, sz * w / 2), bx(0.4, 0.2, 0.4, WOOD_DARK, 0, 0.1, sz * w / 2));
    p.push(face(0.26, 0.5, darker(RED, 0.6), 0.131, 0.25, sz * w / 2, PI / 2));
  }
  const N = 8, rise = 0.65, bulbs: THREE.Vector3[] = [];
  const yAt = (t: number) => H + 0.15 + rise * Math.sin(t * PI);
  for (let i = 0; i < N; i++) {
    const t0 = i / N, t1 = (i + 1) / N, z0 = -w / 2 + t0 * w, z1 = -w / 2 + t1 * w;
    const a = V(0, yAt(t0), z0), b = V(0, yAt(t1), z1);
    p.push(bar(a.clone().setY(a.y + 0.22), b.clone().setY(b.y + 0.22), 0.4, i % 2 ? cream : red));
    p.push(bar(a, b, 0.1, darker(RED, 0.7)));
    bulbs.push(V(0.12, (yAt(t0) + yAt(t1)) / 2 - 0.08, (z0 + z1) / 2));
  }
  p.push(part(octa(0.22), yel, 0, H + 0.15 + rise + 0.62, 0, 0, 0, PI / 4, 1, 1, 0.4));
  // Bulbs up the posts' faces, and the star on top.
  for (const sz of [1, -1]) for (let k = 0; k < 5; k++) bulbs.push(V(0.14, 0.7 + k * 0.5, sz * w / 2));
  bulbs.push(V(0.1, H + 0.15 + rise + 0.62, 0));
  for (const v of bulbs) p.push(bulb(v.x, v.y, v.z, lit));
  return { parts: p, bulbs };
}

// The ticket kiosk beside it: a bone box under a red pyramid roof, its hatch towards the aisle.
function kiosk(lit: boolean): Part[] {
  return [
    bx(0.9, 1.9, 0.9, bloom(darker(RED, 0.82), lit), 0, 0.95, 0),
    face(0.9, 0.16, bloom(CREAM, lit), 0.452, 1.62, 0, PI / 2), face(0.9, 0.16, darker(CREAM, 0.8), 0, 1.62, 0.452),
    part(cone(0.78, 0.45, 4), darker(RED, 0.62), 0, 2.12, 0, 0, PI / 4, 0),
    face(0.5, 0.42, INK, 0.451, 1.25, 0, PI / 2),
    bx(0.2, 0.05, 0.6, WOOD, 0.52, 1.02, 0),
    face(0.9, 0.3, darker(RED, 0.55), 0, 0.15, 0.451), face(0.9, 0.3, darker(RED, 0.55), 0.451, 0.15, 0, PI / 2),
  ];
}
// A rubbish bin knocked over, its mouth spilling.
function tippedBin(): Part[] {
  return [
    cy(0.25, 0.72, 0x4c5442, 0, 0.25, 0, 0, 0, PI / 2, 7, 'none', 0.22),
    face(0.38, 0.38, INK, 0.36, 0.25, 0, PI / 2),
    spot(0.4, 0x6a604a, 0.75, 0.05, 1.3, 0.8, 6),
    bx(0.08, 0.1, 0.08, RED, 0.7, 0.04, -0.15, PI / 2, 0.5, 0), bx(0.1, 0.02, 0.14, 0xa8a088, 1.0, 0.012, 0.2, 0, 0.8, 0),
    cy(0.04, 0.1, 0xb0a890, 0.9, 0.04, -0.3, PI / 2, 1.0, 0, 5, 'none'),
  ];
}
// Litter: paper, cups, a popcorn box, a cup, a burst balloon's ribbon.
function litter(seed: number, lit: boolean): Part[] {
  const p: Part[] = [];
  for (let i = 0; i < 5; i++) {
    const x = (hash(seed, i) - 0.5) * 1.6, z = (hash(seed, i + 9) - 0.5) * 1.6, a = hash(seed, i + 20) * 6.28, k = (seed + i) % 4;
    if (k === 0) p.push(face(0.16, 0.12, 0xa8a088, x, 0.012, z, a, -PI / 2));
    else if (k === 1) p.push(cy(0.035, 0.09, 0xb0a890, x, 0.035, z, PI / 2, a, 0, 4, 'none'));
    else if (k === 2) p.push(bx(0.08, 0.1, 0.06, bloom(i % 2 ? RED : YEL, lit), x, 0.03, z, PI / 2, a, 0));
    else p.push(face(0.18, 0.1, 0x8c8470, x, 0.012, z, a, -PI / 2));
  }
  return p;
}
// A bear somebody dropped, on its back.
function lostBear(lit: boolean): Part[] {
  const c = bloom(0x7a5a3e, lit);
  return [part(octa(0.14), c, 0, 0.09, 0, 0, 0.4, 0, 1.2, 0.7, 1), part(octa(0.1), c, 0.2, 0.08, 0.02, 0, 0.4, 0), part(octa(0.045), c, -0.1, 0.05, 0.14), part(octa(0.045), c, -0.1, 0.05, -0.14)];
}
// A pole for the strings: weathered wood with a cap.
function pole(h: number): Part[] {
  return [cy(0.06, h, WOOD_DARK, 0, h / 2, 0, 0, 0, 0, 5, 'top', 0.08), cy(0.09, 0.08, STEEL_DARK, 0, h, 0, 0, 0, 0, 5, 'top')];
}

const BUNT = [RED, YEL, CREAM, TEAL, BLUE];

// Dresses a midway: a rectangle w by d tiles round (cx, cz), turned yaw (its +x the front, the
// entrance in the middle of that edge, `entrance` tiles wide), keeping clear of `keep` (the
// rides and stalls). One group: a merged mesh of the solid dressing, its strings as lines and,
// lit, the bulbs' glow. Seeded, so every player sees the same midway.
export function dressMidway(cx: number, cz: number, w: number, d: number, yaw: number, seed: number, lit: boolean, keep: FairBox[] = [], entrance = 2.4, mats?: FairMats): THREE.Group {
  const M = mats ?? fairMats();
  const g = new THREE.Group(), solid: Part[] = [], glow: Part[] = [], lines: THREE.Vector3[][] = [];
  const c = Math.cos(yaw), s = Math.sin(yaw);
  // Midway (u along its front, v across) to world tiles, and parts in metres set there.
  const wx = (u: number, v: number) => cx + u * c - v * s, wz = (u: number, v: number) => cz + u * s + v * c;
  const W = (u: number, y: number, v: number) => V(wx(u, v), y, wz(u, v));
  const put = (ps: Part[], u: number, v: number, ry = 0) => {
    const m = new THREE.Matrix4().makeTranslation(wx(u, v), 0, wz(u, v)).multiply(new THREE.Matrix4().makeRotationY(-(yaw + ry))).multiply(new THREE.Matrix4().makeScale(S, S, S));
    solid.push(...moved(ps, m));
  };
  const putGlow = (ps: Part[], u: number, v: number, ry = 0) => {
    const m = new THREE.Matrix4().makeTranslation(wx(u, v), 0, wz(u, v)).multiply(new THREE.Matrix4().makeRotationY(-(yaw + ry))).multiply(new THREE.Matrix4().makeScale(S, S, S));
    glow.push(...moved(ps, m));
  };
  const hw = w / 2, hd = d / 2, gate = entrance / 2;
  const blocked = (u: number, v: number, pad = 0.35) => keep.some((b) => inBox(b, wx(u, v), wz(u, v), pad)) || (u > hw - 1.6 && Math.abs(v) < gate + 0.5);
  const crosses = (u0: number, v0: number, u1: number, v1: number) => {
    for (let k = 1; k < 12; k++) { const t = k / 12; if (keep.some((b) => inBox(b, wx(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t), wz(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t), 0.1))) return true; }
    return false;
  };

  // The ground: worn grass gone to dirt over the whole midway, ragged at its edge, scuffed
  // darker in patches, and a sawdust aisle in from the gate.
  const N = 30, apron: THREE.Vector3[] = [W(0, 0.006, 0)];
  for (let i = 0; i <= N; i++) {
    const a = -i * 2 * PI / N, ca = Math.cos(a), sa = Math.sin(a);
    // A rounded rectangle: the superellipse's radius at a, jittered.
    const r = 1 / Math.pow(Math.pow(Math.abs(ca) / (hw + 0.6), 4) + Math.pow(Math.abs(sa) / (hd + 0.6), 4), 0.25);
    const j = i === N ? 0 : (hash(seed, i + 40) - 0.5) * 0.9;
    const rr = r + (i === N ? (hash(seed, 40) - 0.5) * 0.9 : j);
    apron.push(W(ca * rr, 0.006, sa * rr));
  }
  const APRON = blend(PAL.ground, PAL.dirt, 0.45);
  solid.push(poly(apron, APRON));
  // Its edge broken: dabs of the trodden dirt out over it and of the grass in under it.
  const at0 = (u: number, v: number) => new THREE.Matrix4().makeTranslation(wx(u, v), 0, wz(u, v)).multiply(new THREE.Matrix4().makeRotationY(-yaw));
  for (let i = 1; i < apron.length - 1; i++) {
    const q = apron[i], du = (q.x - cx) * c + (q.z - cz) * s, dv = -(q.x - cx) * s + (q.z - cz) * c, l = Math.hypot(du, dv);
    const out = 0.15 + hash(seed, i + 900) * 0.35, inn = 0.2 + hash(seed, i + 930) * 0.3;
    solid.push(...moved([spot(0.3 + hash(seed, i + 960) * 0.35, APRON, 0, 0, 1.5, 0.8, 5, hash(seed, i + 990) * 6, 0.007)], at0(du * (1 + out / l), dv * (1 + out / l))));
    if (i % 2) solid.push(...moved([spot(0.25 + hash(seed, i + 1020) * 0.25, blend(PAL.ground, PAL.groundDry, 0.4), 0, 0, 1.4, 0.8, 5, hash(seed, i + 1050) * 6, 0.008)], at0(du * (1 - inn / l), dv * (1 - inn / l))));
  }
  // Mottled within, as the map's own dirt is.
  for (let i = 0; i < 36; i++) {
    const u = (hash(seed, i + 1100) - 0.5) * w, v = (hash(seed, i + 1140) - 0.5) * d;
    const col = [PAL.groundDark, PAL.dirtDark, PAL.dirt, PAL.ground][i % 4];
    solid.push(...moved([spot(0.18 + hash(seed, i + 1180) * 0.3, blend(APRON, col, 0.6), 0, 0, 1.3, 0.8, 5, hash(seed, i + 1220) * 6, 0.0095)], at0(u, v)));
  }
  for (let i = 0; i < 18; i++) {
    const u = (hash(seed, i + 60) - 0.5) * w, v = (hash(seed, i + 80) - 0.5) * d, r = 0.4 + hash(seed, i + 100) * 0.8;
    const col = [PAL.dirt, PAL.groundDark, PAL.dirtDark, blend(PAL.ground, PAL.groundDry, 0.5)][i % 4];
    const sp = spot(r, col, 0, 0, 1.4, 0.8, 7, hash(seed, i + 120) * 6, 0.009);
    solid.push(...moved([sp], new THREE.Matrix4().makeTranslation(wx(u, v), 0, wz(u, v)).multiply(new THREE.Matrix4().makeRotationY(-yaw))));
  }
  // The aisle: sawdust, in dabs from the gate to the middle.
  for (let k = 0; k < 9; k++) {
    const u = hw - 0.4 - k * (hw * 1.1) / 9, v = (hash(seed, k + 140) - 0.5) * 0.6;
    const sp = spot(0.55 + hash(seed, k + 150) * 0.25, k % 3 ? 0x6e5e3c : 0x76643e, 0, 0, 1.5, 0.9, 7, hash(seed, k + 160), 0.011);
    solid.push(...moved([sp], new THREE.Matrix4().makeTranslation(wx(u, v), 0, wz(u, v)).multiply(new THREE.Matrix4().makeRotationY(-yaw))));
  }

  // The ticket arch over the gate, its kiosk on the left of it.
  const arch = ticketArch(entrance / S, lit);
  put(arch.parts, hw, 0);
  put(kiosk(lit), hw - 0.2, -gate - 0.9);
  const archTop = (sz: number) => W(hw, 3.25 * S, sz * gate);
  if (lit) {
    putGlow(arch.bulbs.map((b) => halo(b.x, b.y, b.z, 0.2)), hw, 0);
    // The star's glow, and the warm pool the arch throws on the way in.
    const top = arch.bulbs[arch.bulbs.length - 1];
    putGlow([halo(top.x, top.y, top.z, 0.7, HALO_DIM), pool(1.9, 0.6, 0), pool(1.2, -1.3, 0)], hw, 0);
  }

  // The poles round the edge, a little in from it, where nothing stands.
  const poles: { u: number; v: number; h: number; down?: boolean }[] = [];
  const edge: [number, number][] = [];
  const nx = Math.max(2, Math.round(w / 3.2)), nz = Math.max(2, Math.round(d / 3.2));
  for (let i = 0; i <= nx; i++) edge.push([-hw + 0.3 + i * (w - 0.6) / nx, hd - 0.3]);
  for (let i = 1; i <= nz; i++) edge.push([hw - 0.3, hd - 0.3 - i * (d - 0.6) / nz]);
  for (let i = nx - 1; i >= 0; i--) edge.push([-hw + 0.3 + i * (w - 0.6) / nx, -hd + 0.3]);
  for (let i = nz - 1; i >= 1; i--) edge.push([-hw + 0.3, -hd + 0.3 + i * (d - 0.6) / nz]);
  edge.forEach(([u, v], i) => {
    // Nudged along the edge off anything in the way; dropped if nothing frees it.
    for (const du of [0, 0.5, -0.5, 1, -1]) {
      const uu = Math.abs(v) > hd - 0.5 ? u + du : u, vv = Math.abs(v) > hd - 0.5 ? v : v + du;
      if (!blocked(uu, vv, 0.2)) { poles.push({ u: uu, v: vv, h: 3.6 + hash(seed, i + 200) * 0.6 }); return; }
    }
  });
  // One pole down, lying in the grass.
  const downAt = Math.floor(hash(seed, 7) * poles.length);
  poles.forEach((q, i) => {
    if (i === downAt) { q.down = true; put(at(pole(q.h), 0, 0.08, 0, 0, -PI / 2 + 0.03), q.u, q.v, hash(seed, 8) * 6); return; }
    put(pole(q.h), q.u, q.v);
  });
  const topOf = (q: { u: number; v: number; h: number }) => W(q.u, (q.h - 0.15) * S, q.v);

  // The strings: from each pole to the next round the edge (bunting and bulbs in turn), and
  // from the arch's posts to the nearest poles; one string fallen to the ground at one end.
  const strings: [THREE.Vector3, THREE.Vector3, number][] = [];
  for (let i = 0; i < poles.length; i++) {
    const a = poles[i], b = poles[(i + 1) % poles.length];
    if (a.down || b.down || Math.hypot(a.u - b.u, a.v - b.v) > 5.5 || crosses(a.u, a.v, b.u, b.v)) continue;
    // Not across the gate: the arch's own strings close that side.
    if (a.u > hw - 0.5 && b.u > hw - 0.5 && Math.sign(a.v) !== Math.sign(b.v)) continue;
    strings.push([topOf(a), topOf(b), i]);
  }
  for (const sz of [1, -1]) {
    let best = -1, bd = Infinity;
    poles.forEach((q, i) => { const dd = Math.hypot(q.u - hw, q.v - sz * gate); if (!q.down && q.u < hw - 0.5 && Math.sign(q.v) === sz && dd < bd && !crosses(hw, sz * gate, q.u, q.v)) { bd = dd; best = i; } });
    if (best >= 0) strings.push([archTop(sz), topOf(poles[best]), 50 + (sz > 0 ? 1 : 0)]);
  }
  // Across the aisle, from pole to pole over it, where the way is clear.
  for (let k = 0; k < 2; k++) {
    const side = poles.filter((q) => !q.down && q.v > hd - 0.6), other = poles.filter((q) => !q.down && q.v < -hd + 0.6);
    const a = side[Math.floor(hash(seed, 300 + k) * side.length)], b = other[Math.floor(hash(seed, 310 + k) * other.length)];
    if (a && b && Math.abs(a.u - b.u) < 4 && !crosses(a.u, a.v, b.u, b.v)) strings.push([topOf(a), topOf(b), 60 + k]);
  }
  const fallenAt = Math.floor(hash(seed, 9) * strings.length);
  strings.forEach(([a, b, n], k) => {
    const bulbs = n % 2 === 1, span = a.distanceTo(b);
    let path: THREE.Vector3[];
    if (k === fallenAt) {
      // Broken off its far end: down in a slack curve and lying on in the grass.
      const gnd = a.clone().lerp(b, 0.7).setY(0.02);
      path = [a];
      for (let i = 1; i <= 6; i++) { const t = i / 6, q = a.clone().lerp(gnd, t); q.y = 0.02 + (a.y - 0.02) * (1 - t) * (1 - t); path.push(q); }
      const dir = b.clone().sub(a).setY(0).normalize();
      for (let i = 1; i <= 3; i++) path.push(gnd.clone().addScaledVector(dir, i * 0.4).add(V((hash(seed, 400 + i) - 0.5) * 0.3, 0, (hash(seed, 410 + i) - 0.5) * 0.3)));
    } else path = catenary(a, b, span * 0.07 + 0.15, Math.max(6, Math.round(span * 2)));
    lines.push(path);
    // Along it, every so far: a pennant hanging, or a bulb.
    let acc = 0, idx = 0;
    for (let i = 1; i < path.length; i++) {
      const p0 = path[i - 1], p1 = path[i], len = p0.distanceTo(p1), dir = p1.clone().sub(p0).normalize();
      for (; acc < len; acc += bulbs ? 0.32 : 0.24, idx++) {
        const q = p0.clone().addScaledVector(dir, acc);
        const lying = q.y < 0.1;
        if (bulbs) {
          solid.push(bulb(q.x, q.y - 0.04, q.z, lit, 0.045));
          if (lit && !lying) glow.push(halo(q.x, q.y - 0.05, q.z, 0.15));
          // Every so far along a string, the faint warm pool it throws on the ground.
          if (lit && !lying && idx % 5 === 2) glow.push(pool(0.95, q.x, q.z));
        } else {
          const col = bloom(BUNT[(idx + n) % BUNT.length], lit), side = V(dir.x, 0, dir.z).normalize().multiplyScalar(0.085);
          if (lying) solid.push(poly([q.clone().setY(0.015).add(side), q.clone().setY(0.015).sub(side), q.clone().setY(0.015).add(V(-side.z, 0, side.x).multiplyScalar(2.4))], col, true));
          else solid.push(poly([q.clone().add(side), q.clone().sub(side), q.clone().add(V(0, -0.2, 0))], col, true));
        }
      }
      acc -= len;
    }
  });

  // On the ground: fallen pennants, litter, the tipped bin, the lost bear, where clear.
  const free = (k: number, pad = 0.4): [number, number] | null => {
    for (let t = 0; t < 12; t++) {
      const u = (hash(seed, k * 31 + t) - 0.5) * (w - 1.4), v = (hash(seed, k * 37 + t + 5) - 0.5) * (d - 1.4);
      if (!blocked(u, v, pad)) return [u, v];
    }
    return null;
  };
  for (let k = 0; k < 2; k++) {
    const f = free(500 + k, 0.6);
    if (!f) continue;
    const a0 = hash(seed, 520 + k) * 6.28, pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 5; i++) pts.push(W(f[0] + Math.cos(a0) * i * 0.3 + Math.sin(i * 1.3) * 0.12, 0.015, f[1] + Math.sin(a0) * i * 0.3 + Math.cos(i * 1.7) * 0.12));
    lines.push(pts);
    pts.forEach((q, i) => {
      if (!i) return;
      const dir = q.clone().sub(pts[i - 1]).setY(0).normalize().multiplyScalar(0.085);
      solid.push(poly([q.clone().add(dir), q.clone().sub(dir), q.clone().add(V(-dir.z, 0, dir.x).multiplyScalar(2.4))], bloom(BUNT[(i + k) % BUNT.length], lit), true));
    });
  }
  for (let k = 0; k < 7; k++) { const f = free(600 + k); if (f) put(litter(seed + k * 11, lit), f[0], f[1], hash(seed, 620 + k) * 6); }
  const bin = free(700, 0.7);
  if (bin) put(tippedBin(), bin[0], bin[1], hash(seed, 701) * 6);
  const bear = free(710);
  if (bear) put(lostBear(lit), bear[0], bear[1], hash(seed, 711) * 6);

  const mesh = new THREE.Mesh(merge(solid), M.solid);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'fair'; mesh.userData.key = 'midway';
  g.add(mesh);
  if (lines.length) {
    const n = lines.reduce((a, l) => a + l.length - 1, 0), pos = new Float32Array(n * 6);
    let o = 0;
    for (const l of lines) for (let i = 1; i < l.length; i++) { pos.set([l[i - 1].x, l[i - 1].y, l[i - 1].z, l[i].x, l[i].y, l[i].z], o); o += 6; }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const ls = new THREE.LineSegments(lg, M.line);
    ls.frustumCulled = false; ls.renderOrder = 2;
    g.add(ls);
  }
  if (glow.length) {
    const gm = new THREE.Mesh(merge(glow), M.glow);
    gm.renderOrder = 3; gm.frustumCulled = false; gm.name = 'fair'; gm.userData.key = 'midway:glow';
    g.add(gm);
  }
  return g;
}

// ---- On the map ----
//
// The fair's site kinds (protocol.ts, internal/game/bigsites.go): the yard, a rectangle whose
// gate faces its yaw, and its parts, each standing in it. A part's lit is its yard's generator
// running (searched), and it goes dark again when the generator is switched off. A part outside
// any yard (the lab's line-up) is lit by its own bit, but for a booth, whose bit is searched.

// Whether loot.ts leaves a site to FairSites.
export const fairKind = (k: number) => k >= SiteKind.Fairground && k <= SiteKind.FairGen;
// How high a booth's glint hangs (tiles): over its awning.
export const BOOTH_GLINT = 2.3 * S + 0.4;
const KIND: Partial<Record<number, FairKind>> = { [SiteKind.FerrisWheel]: 'wheel', [SiteKind.Carousel]: 'carousel', [SiteKind.Booth]: 'booth', [SiteKind.FairGen]: 'generator' };
const HALF: Record<FairKind, [number, number]> = { wheel: FERRIS_HALF, carousel: CAROUSEL_HALF, booth: BOOTH_HALF, generator: GENERATOR_HALF };

interface FairYard { i: number; gen: number; parts: number[]; lit: boolean | null; mid: THREE.Group | null }

export class FairSites {
  private group = new THREE.Group();
  private layer = new FairLayer(this.group);
  private sites: SiteDef[] = [];
  private px: Float32Array = new Float32Array(0); private pz: Float32Array = new Float32Array(0); private yaw: Float32Array = new Float32Array(0);
  private yards: FairYard[] = [];
  private parts: number[] = [];
  private sig = '';

  constructor(parent: THREE.Object3D) { parent.add(this.group); }

  // Where each site stands and faces, as loot.ts lays its props.
  setup(sites: SiteDef[], px: Float32Array, pz: Float32Array, yaw: Float32Array): void {
    for (const y of this.yards) this.drop(y);
    this.sites = sites; this.px = px; this.pz = pz; this.yaw = yaw; this.sig = '';
    this.parts = sites.flatMap((s, i) => (KIND[s.kind] ? [i] : []));
    this.yards = sites.flatMap((s, i) => {
      if (s.kind !== SiteKind.Fairground) return [];
      const parts = this.parts.filter((j) => px[j] >= s.x && px[j] <= s.x + s.w && pz[j] >= s.y && pz[j] <= s.y + s.h);
      return [{ i, gen: parts.find((j) => sites[j].kind === SiteKind.FairGen) ?? -1, parts, lit: null, mid: null }];
    });
    if (!this.parts.length && !this.yards.length) this.layer.set([]);
  }

  lay(searched: (i: number) => boolean): void {
    let sig = '';
    for (const i of this.parts) sig += searched(i) ? '1' : '0';
    if (sig === this.sig && this.yards.every((y) => y.lit !== null)) return;
    this.sig = sig;
    const litOf = new Map<number, boolean>(), lookOf = new Map<number, number>();
    for (const y of this.yards) {
      const lit = y.gen >= 0 && searched(y.gen), s = this.sites[y.i], seed = Math.round(s.sx * 7 + s.sy * 13) & 0xffff;
      y.parts.forEach((j) => litOf.set(j, lit));
      // The yard's booths each a look of their own, in turn from its seed.
      y.parts.filter((j) => this.sites[j].kind === SiteKind.Booth).forEach((j, k) => lookOf.set(j, (boothLook(seed) + k) % BOOTH_LOOKS.length));
      if (y.lit === lit) continue;
      this.drop(y);
      y.lit = lit;
      // The midway in the yard's own frame: its length along the gate's way.
      const turned = Math.round((this.yaw[y.i] ?? 0) / (PI / 2)) % 2 !== 0;
      const keep = y.parts.map((j) => { const h = HALF[KIND[this.sites[j].kind]!]; return { x: this.px[j], z: this.pz[j], hx: h[0], hz: h[1], yaw: this.yaw[j] }; });
      y.mid = dressMidway(s.sx, s.sy, turned ? s.h : s.w, turned ? s.w : s.h, this.yaw[y.i], seed, lit, keep);
      this.group.add(y.mid);
    }
    this.layer.set(this.parts.map((j) => {
      const s = this.sites[j], kind = KIND[s.kind]!, own = searched(j);
      return { kind, x: this.px[j], z: this.pz[j], yaw: this.yaw[j], lit: litOf.get(j) ?? (kind !== 'booth' && own), look: lookOf.get(j), seed: j, open: kind === 'booth' && own };
    }));
  }

  update(t: number): void { this.layer.update(t); }

  private drop(y: FairYard): void {
    if (!y.mid) return;
    this.group.remove(y.mid);
    y.mid.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    y.mid = null; y.lit = null;
  }
}
