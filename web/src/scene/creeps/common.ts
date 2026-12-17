import * as THREE from 'three/webgpu';
import { type CreepRig, HAIR, type JointDef, mirror, PANTS, rig, SHIRT, SKIN } from '../creepModels';
import { PAL } from '../palette';
import { J, rp, type RigPart } from '../rig';
import { box } from '../util';

// The common dead: the walker, the runner, the crawler (the swarmer) and the burster. The same
// people as the survivors gone wrong, built in the survivors' units (a person about 1.33 tall,
// seven heads) and drawn at a survivor's height, whatever its radius in the sim. Facing +x,
// standing on y = 0, the joints named L on the +z side. The stoop, the head thrust forward and
// the arms' hang are the joints' rest angles, so the animation moves the pose they are drawn in.
//
// How they are built: heads, bodies and limbs are lofted tubes (rings round a path), and every
// quad of a tube is its own part with its own colour, so blood and blotches lie on the form
// itself; stains, holes, wounds and runs of blood are polygons laid on the tube's surface point
// by point. Every such piece is smaller than a tenth of the figure's height, so the far model
// (rig.ts farParts, the parts at least that size) drops all of it and keeps only the coarse
// stand-ins: prisms hidden just inside the detailed tubes, the old silhouette at a few hundred
// triangles. Near models at most 1600 triangles (the figure rework's budget), far ones 250.

// The world units per model unit that stand these beside the survivors at their height: a
// survivor is 1.8 tall in the world (heroes.ts builds one in metres), these are built 1.33.
const SURVIVOR = 1.8 / 1.33;

type P3 = [number, number, number];
type V4 = [number, number, number, number];

// Blood: dried brown, a wetter brown-red (the palette's fresh red glares on dead skin), clotted.
const BLOOD = PAL.blood, FRESH = 0x6a3420, GORE = PAL.bloodDark;
const MOUTH = 0x24120a, SOCKET = 0x2a1c14, EYE = 0xb0a882, TOOTH = 0xa89c74, NAIL = 0x4a3a28;
const SHOE = PAL.leather, SOLE = PAL.leatherDark, BELT = PAL.leatherDark, BUCKLE = 0x7a6c48;
// The dark inside a tear in cloth, and the raw red of a scalp or a split.
const TEAR = 0x241c14, RAW = 0x7a3424, BONE = 0xb8ae8a;
// The burster's insides, a sick yellow-green showing through its splits, and its veins.
const GLOW = 0xd2d86a, VEIN = 0x4a4630, BOIL = 0xb0a452, FOLD = PAL.deadSkinDark;
// Skin gone raw (the pink of a graze), cloth soaked brown-red, grime ground in, mud.
// The runner's shorts: worn denim and its faded wear.
const JEANS = 0x4a5a6a, FADED = 0x6a7882;
const TAN = 0x7a5a36, PINK = 0x7a5440, DIRT = 0x4a463a, SOAK = 0x5e2c1c, GRIME = 0x5e5038, MUD = PAL.mud;

// ---------------------------------------------------------------------------------------------
// Small vector helpers on plain triples.
const add = (a: P3, b: P3): P3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: P3, k: number): P3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a: P3): P3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const len = (a: P3, b: P3) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

// A seeded random, so every build of a kind is the same figure.
let seed = 1;
const reseed = (s: number) => { seed = s; };
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const rr = (a: number, b: number) => a + (b - a) * rnd();

// Dead skin broken all over: a share of the facets dark red, clotted or raw pink, the rest the
// skin's own colour (base), so a limb is blotched on its form rather than a plain tube.
const mottle = (share: number, base: number = SKIN) => (_i?: number, _q?: number): number => {
  const u = rnd();
  return u < share * 0.45 ? FRESH : u < share * 0.7 ? GORE : u < share ? PINK : base;
};
// A limb's facets, now and then one dark: a facet is a long strip of the limb, so more of them
// red stripes it like a barber's pole; the blood goes on as ragged blots instead (n faces
// round, from band i0; kept for the callers' shape).
const blotchy = (_n: number, _i0: number, share: number) => mottle(share * 0.2);
// Soaks on cloth: facets whose centre is within r of a spot (in bands along and radians round,
// a radian counted as w bands) take its colour, else the cloth's key.
type Spot = [number, number, number, number];
const soaked = (n: number, spots: Spot[], key: number, w = 1.6) => (i: number, q: number): number => {
  const a = (2 * Math.PI * q) / n;
  for (const [tt, sa, r, col] of spots) {
    let d = Math.abs(a - sa) % (2 * Math.PI);
    if (d > Math.PI) d = 2 * Math.PI - d;
    if (Math.hypot(i + 0.5 - tt, d * w) < r) return col;
  }
  return key;
};

// A geometry from a flat list of triangle corners.
function tris(v: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return g;
}
// Every piece of detail stays under this size, so the far model drops it (see the top).
const FAR = 0.128;
function extent(t: P3[][]): number {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const tri of t) for (const q of tri) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], q[a]); hi[a] = Math.max(hi[a], q[a]); }
  return Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
}
// Triangles in one colour as a part; split into smaller parts (a big triangle halved across its
// longest edge) until each is under FAR.
function poly(p: RigPart[], j: number, c: number, ...t: P3[][]): void {
  if (extent(t) >= FAR) {
    if (t.length > 1) { for (const x of t) poly(p, j, c, x); return; }
    const [a, b, cc] = t[0], e = [len(a, b), len(b, cc), len(cc, a)], m = e.indexOf(Math.max(...e));
    const [A, B, C] = m === 0 ? [a, b, cc] : m === 1 ? [b, cc, a] : [cc, a, b], M = lerp(A, B, 0.5);
    poly(p, j, c, [A, M, C]); poly(p, j, c, [M, B, C]);
    return;
  }
  const v: number[] = [];
  for (const tri of t) for (const q of tri) v.push(...q);
  p.push(rp(j, { geo: tris(v), color: c }));
}

// Triangles turned to face away from a point inside what they lie on.
function out(inside: P3, t: P3[][]): P3[][] {
  return t.map(([a, b, c]) => {
    const n = cross(sub(b, a), sub(c, a)), m = mul(add(add(a, b), c), 1 / 3);
    return dot(n, sub(m, inside)) < 0 ? [a, c, b] : [a, b, c];
  });
}

// ---------------------------------------------------------------------------------------------
// Tubes. A ring: its centre, its half depth along the tube's front axis and half width across,
// and per corner an extra push out (or in, negative).
interface Ring { c: P3; rx: number; rz: number; off?: (k: number) => number }
interface Tube { n: number; pts: P3[][]; c: P3[]; d: P3[]; f: P3[]; s: P3[]; ph: number }

// A tube through rings, n corners each. Corner k of a ring stands at angle 2 pi (k - ph) / n
// from the front axis (ref, made square to the tube) towards the side axis; with ph 0.5 face 0
// is centred on the front.
function tube(rings: Ring[], n: number, ref: P3 = [1, 0, 0], ph = 0.5): Tube {
  const m = rings.length, c = rings.map((r) => r.c);
  const d: P3[] = [], f: P3[] = [], s: P3[] = [], pts: P3[][] = [];
  for (let i = 0; i < m; i++) {
    const dd = nrm(sub(c[Math.min(m - 1, i + 1)], c[Math.max(0, i - 1)]));
    const ff = nrm(sub(ref, mul(dd, dot(ref, dd))));
    d.push(dd); f.push(ff); s.push(cross(ff, dd));
    const r = rings[i], row: P3[] = [];
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * (k - ph)) / n, o = r.off ? r.off(k) : 0;
      row.push(add(r.c, add(mul(ff, (r.rx + o) * Math.cos(a)), mul(s[i], (r.rz + o) * Math.sin(a)))));
    }
    pts.push(row);
  }
  return { n, pts, c, d, f, s, ph };
}

// The tube's skin: every quad (band i from ring i to i + 1, face k from corner k to k + 1) its
// own part in the colour col gives it; -1 leaves a face out.
function skin(p: RigPart[], j: number, t: Tube, col: (i: number, k: number) => number, from = 0, to = t.pts.length - 1): void {
  for (let i = from; i < to; i++) {
    for (let k = 0; k < t.n; k++) {
      const c = col(i, k);
      if (c < 0) continue;
      const k1 = (k + 1) % t.n, a = t.pts[i][k], b = t.pts[i][k1], cc = t.pts[i + 1][k1], dd = t.pts[i + 1][k];
      poly(p, j, c, [a, cc, b], [a, dd, cc]);
    }
  }
}
// A ring's end closed: a fan to its centre pushed out along the tube by bulge (a skull's
// crown, a fingertip), facing out of the tube's end (up: the last ring's way).
function cap(p: RigPart[], j: number, t: Tube, i: number, col: number | ((k: number) => number), bulge = 0, at?: P3): void {
  const up = i > 0, ctr = at ?? add(t.c[i], mul(t.d[i], up ? bulge : -bulge)), r = t.pts[i];
  for (let k = 0; k < t.n; k++) {
    const k1 = (k + 1) % t.n, c = typeof col === 'number' ? col : col(k);
    if (c < 0) continue;
    poly(p, j, c, up ? [ctr, r[k1], r[k]] : [ctr, r[k], r[k1]]);
  }
}

// A point on the tube's faces: tt rings along (fractional), at angle a from the front, pushed
// out by o along the face's normal. The faces are flat, so a polygon laid with this follows them
// round their edges.
function at(t: Tube, tt: number, a: number, o = 0): P3 {
  const m = t.pts.length, i = Math.max(0, Math.min(m - 2, Math.floor(tt))), u = Math.max(0, Math.min(1, tt - i));
  const x = ((a / (2 * Math.PI)) * t.n + t.ph) % t.n, xx = x < 0 ? x + t.n : x;
  const k = Math.floor(xx) % t.n, w = xx - Math.floor(xx), k1 = (k + 1) % t.n;
  const p0 = lerp(t.pts[i][k], t.pts[i][k1], w), p1 = lerp(t.pts[i + 1][k], t.pts[i + 1][k1], w);
  const pt = lerp(p0, p1, u);
  if (!o) return pt;
  const e1 = sub(t.pts[i][k1], t.pts[i][k]), e2 = sub(t.pts[i + 1][k], t.pts[i][k]);
  return add(pt, mul(nrm(cross(e2, e1)), o));
}
// The tube's girth at tt (its mean radius) and a band's length there, to turn sizes into angles
// and fractions of a band.
function girth(t: Tube, tt: number): [number, number] {
  const m = t.pts.length, i = Math.max(0, Math.min(m - 2, Math.floor(tt)));
  const r = (len(t.pts[i][0], t.c[i]) + len(t.pts[i][Math.floor(t.n / 4)], t.c[i])) / 2;
  return [Math.max(r, 0.005), Math.max(len(t.c[i], t.c[i + 1]), 0.005)];
}

// The tube's axis at tt.
function axis(t: Tube, tt: number): P3 {
  const m = t.pts.length, i = Math.max(0, Math.min(m - 2, Math.floor(tt)));
  return lerp(t.c[i], t.c[i + 1], Math.max(0, Math.min(1, tt - i)));
}
// A blotch laid on the tube: a ragged polygon w across and h along, centred tt along at angle a.
function blot(p: RigPart[], j: number, t: Tube, tt: number, a: number, w: number, h: number, col: number, o = 0.0025, m = 6): void {
  const [r, bl] = girth(t, tt), ctr = at(t, tt, a, o), ring: P3[] = [];
  for (let q = 0; q < m; q++) {
    const th = (2 * Math.PI * q) / m, k = rr(0.6, 1.15);
    ring.push(at(t, tt + (Math.cos(th) * h * k) / 2 / bl, a + (Math.sin(th) * w * k) / 2 / r, o));
  }
  const tr: P3[][] = [];
  for (let q = 0; q < m; q++) tr.push([ctr, ring[(q + 1) % m], ring[q]]);
  poly(p, j, col, ...out(axis(t, tt), tr));
}
// A hole torn in cloth on a tube: a dark ragged rim and what is under it inside.
function tear(p: RigPart[], j: number, t: Tube, tt: number, a: number, w: number, h: number, under: number = SKIN): void {
  blot(p, j, t, tt, a, w, h, TEAR, 0.0025, 7);
  blot(p, j, t, tt, a, w * 0.7, h * 0.7, under, 0.0035, 6);
}
// A wound: a raised lip of dark clotted blood round a wet red pit, w by h, on the tube.
function wound(p: RigPart[], j: number, t: Tube, tt: number, a: number, w: number, h: number, inside: number = FRESH, lip: number = GORE, m = 5): void {
  const [r, bl] = girth(t, tt), outer: P3[] = [], rim: P3[] = [], ctr = at(t, tt, a, 0.002);
  for (let q = 0; q < m; q++) {
    const th = (2 * Math.PI * q) / m, k = rr(0.75, 1.15), cs = Math.cos(th), sn = Math.sin(th);
    outer.push(at(t, tt + (cs * h * k) / 2 / bl, a + (sn * w * k) / 2 / r, 0.002));
    rim.push(at(t, tt + (cs * h * k * 0.55) / 2 / bl, a + (sn * w * k * 0.55) / 2 / r, 0.007));
  }
  const l: P3[][] = [], c: P3[][] = [];
  for (let q = 0; q < m; q++) {
    const q1 = (q + 1) % m;
    l.push([outer[q], rim[q1], outer[q1]], [outer[q], rim[q], rim[q1]]);
    c.push([ctr, rim[q1], rim[q]]);
  }
  poly(p, j, lip, ...out(axis(t, tt), l));
  poly(p, j, inside, ...out(axis(t, tt), c));
}
// A long jagged split in skin, w across and h along the tube at (tt, a): a wide dark lip each
// side and what is inside showing between, its edges zigzagging and its line wandering.
function split(p: RigPart[], j: number, t: Tube, tt: number, a: number, w: number, h: number, inside: number, lip: number, m = 7): void {
  const [r, bl] = girth(t, tt), oL: P3[] = [], oR: P3[] = [], iL: P3[] = [], iR: P3[] = [];
  let drift = 0;
  for (let q = 0; q <= m; q++) {
    const u = (2 * q) / m - 1, y = tt + (u * h) / 2 / bl, hw = (w / 2) * Math.pow(1 - u * u, 0.5) * rr(0.6, 1.3);
    drift += rr(-0.06, 0.06);
    const c = a + drift, zig = q % 2 ? 1.25 : 0.8;
    oL.push(at(t, y, c - (hw * zig) / r, 0.002)); oR.push(at(t, y, c + (hw / zig) / r, 0.002));
    iL.push(at(t, y, c - (hw * 0.45) / r, 0.004)); iR.push(at(t, y, c + (hw * 0.45) / r, 0.004));
  }
  const l: P3[][] = [], g: P3[][] = [];
  for (let q = 0; q < m; q++) {
    l.push([oL[q], iL[q], iL[q + 1]], [oL[q], iL[q + 1], oL[q + 1]], [oR[q], iR[q + 1], iR[q]], [oR[q], oR[q + 1], iR[q + 1]]);
    g.push([iL[q], iR[q], iR[q + 1]], [iL[q], iR[q + 1], iL[q + 1]]);
  }
  poly(p, j, lip, ...out(axis(t, tt), l));
  poly(p, j, inside, ...out(axis(t, tt), g));
}
// A run of blood down the form: from (t0, a0) to (t1, a1), w wide and thinning to a drip.
function run(p: RigPart[], j: number, t: Tube, t0: number, a0: number, t1: number, a1: number, w: number, col: number = BLOOD, steps = 3): void {
  const tr: P3[][] = [];
  let pl: P3 | undefined, pr: P3 | undefined;
  for (let q = 0; q <= steps; q++) {
    const u = q / steps, tt = t0 + (t1 - t0) * u, a = a0 + (a1 - a0) * u + (q > 0 && q < steps ? rr(-0.15, 0.15) : 0);
    const [r] = girth(t, tt), hw = (w * (1 - 0.7 * u)) / 2 / r;
    const l = at(t, tt, a - hw, 0.003), rt = at(t, tt, a + hw, 0.003);
    if (pl && pr) tr.push([pl, l, rt], [pl, rt, pr]);
    pl = l; pr = rt;
  }
  poly(p, j, col, ...out(axis(t, (t0 + t1) / 2), tr));
}
// Cloth hanging in tatters from ring i of a tube, along its axis (dir -1 back down the tube):
// a triangle under each face, some missing, of random length. Only the outer side is drawn,
// the inner lying on the body, unless both (a flap hanging free).
function fringe(p: RigPart[], j: number, t: Tube, i: number, dir: number, lo: number, hi: number, col: number, gaps = 0.2, flare = 0.01, both = false): void {
  const r = t.pts[i], dn = mul(t.d[i], dir);
  for (let k = 0; k < t.n; k++) {
    if (rnd() < gaps) continue;
    const k1 = (k + 1) % t.n, mid = lerp(r[k], r[k1], rr(0.3, 0.7));
    const ov = nrm(sub(mid, t.c[i])), tip = add(add(mid, mul(dn, rr(lo, hi))), mul(ov, flare));
    if (both) poly(p, j, col, [r[k], r[k1], tip], [r[k], tip, r[k1]]);
    else poly(p, j, col, ...out(t.c[i], [[r[k], r[k1], tip]]));
  }
}

// ---------------------------------------------------------------------------------------------
// Plain pieces.

// An n-sided prism from a (radius ra) to b (radius rb), squashed to fx deep and fz wide; its
// end at b is a fan, the one at a (the pivot, inside the part above) open: 3n - 2 triangles.
// The coarse stand-ins the far model keeps are these.
// c may give each side its own colour (side 0 the front): a side is as long as the limb, so
// the far model keeps it, and the red on a limb or a shirt shows there too.
function limb(p: RigPart[], j: number, a: P3, b: P3, ra: number, rb: number, c: number | number[], n = 4, fx = 1, fz = 1): void {
  const t = tube([{ c: a, rx: ra * fx, rz: ra * fz }, { c: b, rx: rb * fx, rz: rb * fz }], n, Math.abs(nrm(sub(b, a))[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0]);
  const col = (k: number) => (typeof c === 'number' ? c : c[k % c.length]);
  const by = new Map<number, number[]>();
  const push = (cc: number, ...q: P3[]) => { if (!by.has(cc)) by.set(cc, []); for (const x of q) by.get(cc)!.push(...x); };
  for (let k = 0; k < n; k++) {
    const k1 = (k + 1) % n, A = t.pts[0][k], B = t.pts[0][k1], C = t.pts[1][k1], D = t.pts[1][k];
    push(col(k), A, C, B, A, D, C);
  }
  for (let k = 1; k < n - 1; k++) push(col(0), t.pts[1][0], t.pts[1][k + 1], t.pts[1][k]);
  for (const [cc, v] of by) p.push(rp(j, { geo: tris(v), color: cc }));
}
// A box at (x, y, z), turned by rz forward, rx out, ry round.
// drop: faces left out, of '+x -x +y -y +z -z' (inside another part, or on the ground).
const FACES = ['+x', '-x', '+y', '-y', '+z', '-z'];
function bx(p: RigPart[], j: number, w: number, h: number, d: number, c: number, x: number, y: number, z = 0, rz = 0, rx = 0, ry = 0, drop = ''): void {
  let g: THREE.BufferGeometry = box(w, h, d);
  if (drop) {
    const idx = g.index!, keep: number[] = [];
    for (const gr of g.groups) if (!drop.includes(FACES[gr.materialIndex!])) for (let i = gr.start; i < gr.start + gr.count; i++) keep.push(idx.getX(i));
    g.setIndex(keep); g.clearGroups(); g = g.toNonIndexed();
  }
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
  p.push(rp(j, { geo: g, color: c }));
}
// A plate w by h facing n at c, turned spin round its normal.
function plate(p: RigPart[], j: number, c: P3, n: P3, w: number, h: number, col: number, spin = 0): void {
  const g = new THREE.PlaneGeometry(w, h);
  g.rotateZ(spin);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...n).normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...c), q, new THREE.Vector3(1, 1, 1)));
  p.push(rp(j, { geo: g, color: col }));
}
// A box on the axes u (its length), v and w (unit and square), centred at c.
function obox(p: RigPart[], j: number, c: P3, u: P3, v: P3, w: P3, lu: number, lv: number, lw: number, col: number, drop = ''): void {
  let g: THREE.BufferGeometry = box(lu, lv, lw);
  if (drop) {
    const idx = g.index!, keep: number[] = [];
    for (const gr of g.groups) if (!drop.includes(FACES[gr.materialIndex!])) for (let i = gr.start; i < gr.start + gr.count; i++) keep.push(idx.getX(i));
    g.setIndex(keep); g.clearGroups(); g = g.toNonIndexed();
  }
  g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(...u), new THREE.Vector3(...v), new THREE.Vector3(...w)).setPosition(...c));
  p.push(rp(j, { geo: g, color: col }));
}

// ---------------------------------------------------------------------------------------------
// The head on joint j, the neck's foot at (x, y), facing +x: a skull lofted ring by ring from
// the dropped chin to the crown, with the jaw hanging open on a dark mouth and broken teeth,
// sunk dark sockets under a heavy brow, a nose, cheekbones, ears; hair in matted clumps, or
// bald with the scalp raw. k scales it, z0 shifts it sideways (a lolling head).
interface HeadOpts { k?: number; bald?: boolean; spiky?: boolean; seed?: number; gore?: number; raw?: number }
function head(p: RigPart[], j: number, x: number, y: number, o: HeadOpts = {}): void {
  const k = o.k ?? 1, hx = x + 0.015 * k, cy = y + 0.135 * k;
  reseed(o.seed ?? 7);
  // Ten corners a ring (ph 0.5): corner q at (q - 0.5) * 36 degrees from the front, so corners
  // 0 and 1 stand either side of the face's centre line (vF) and 9 and 2 at the eyes' outer
  // corners (vE); face 0 is the middle of the face (the mouth, the nose), faces 1 and 9 the eyes
  // and the mouth's corners.
  const vF = (q: number) => q === 0 || q === 1, vE = (q: number) => q === 9 || q === 2;
  const fE = (q: number) => q === 1 || q === 9;
  const R = (y0: number, cx: number, rx: number, rz: number, off?: (q: number) => number): Ring => ({ c: [hx + cx * k, cy + y0 * k, 0], rx: rx * k, rz: rz * k, off: off ? (q) => off(q) * k : undefined });
  const rings = [
    R(-0.098, 0.03, 0.026, 0.03),                                          // 0 the chin, dropped
    R(-0.084, 0.018, 0.052, 0.046, (q) => (vF(q) ? 0.006 : 0)),             // 1 the lower lip and jaw
    R(-0.06, 0.004, 0.06, 0.054, (q) => (vF(q) ? -0.03 : vE(q) ? -0.012 : 0)), // 2 inside the open mouth
    R(-0.036, -0.002, 0.07, 0.06, (q) => (vF(q) ? 0.004 : 0)),              // 3 the upper lip
    R(-0.012, -0.004, 0.073, 0.066, (q) => (vE(q) ? 0.007 : 0)),            // 4 cheekbones
    R(0.016, -0.006, 0.073, 0.068, (q) => (vF(q) || vE(q) ? -0.012 : 0)),   // 5 the eyes, sunk
    R(0.036, -0.006, 0.078, 0.07, (q) => (vF(q) || vE(q) ? 0.008 : 0)),    // 6 the brow
    R(0.064, -0.01, 0.072, 0.066),                                         // 7 the forehead
    R(0.088, -0.016, 0.05, 0.048),                                         // 8 the crown
  ];
  const t = tube(rings, 10);
  const bald = !!o.bald, gore = o.gore ?? 0;
  // Hair: the crown, the back of the head down to the nape, over the temples; the hairline
  // back from the brow.
  const hair = (i: number, q: number) => !bald && (i >= 7 || (i === 6 && q !== 0 && !fE(q)) || (i >= 4 && q >= 3 && q <= 7) || (i === 5 && (q === 2 || q === 8)));
  skin(p, j, t, (i, q) => {
    if (hair(i, q)) return HAIR;
    if ((i === 1 || i === 2) && q === 0) return MOUTH;
    if (i === 2 && fE(q)) return MOUTH;
    if ((i === 4 || i === 5) && fE(q)) return SOCKET;
    if (i === 1 && fE(q)) return MOUTH;                  // the jaw hanging wide
    if (gore && i === 6 && q === 1) return GORE;          // a gash over the brow
    if (i === 0 && q === 0) return FRESH;
    if (i === 0 && q === 1) return GORE;
    if (gore && i === 3 && q === 2) return BLOOD;
    if (gore && i === 5 && q === 8) return BLOOD;
    if (bald && i >= 5 && rnd() < (o.raw ?? 0.3)) return rnd() < 0.6 ? RAW : BLOOD;
    return SKIN;
  });
  cap(p, j, t, 8, bald ? RAW : HAIR, 0.012 * k);
  // The nose: a wedge from the bridge between the sockets down to its tip over the lip.
  const br = at(t, 4.8, 0, 0), tip: P3 = add(at(t, 3.7, 0, 0), [0.024 * k, -0.004 * k, 0]);
  const nl = at(t, 3.5, 0.26, 0), nr = at(t, 3.5, -0.26, 0);
  poly(p, j, SKIN, ...out(t.c[4], [[br, tip, nl], [br, nr, tip], [tip, nr, nl]]));
  // Eyes: a pale glint deep in each socket, looking dead ahead.
  for (const s of [1, -1]) {
    const e = at(t, 4.5, s * 0.63, 0.003), n0 = nrm(sub(e, t.c[4]));
    plate(p, j, e, n0, 0.014 * k, 0.012 * k, EYE);
  }
  // Teeth: a broken upper row behind the lip and a few lower ones.
  for (const [tt, a, w] of [[2.75, 0.12, 0.012], [2.75, -0.1, 0.014], [1.3, -0.05, 0.012]] as const) {
    const e = at(t, tt, a, 0.004);
    plate(p, j, e, [1, tt > 2 ? -0.3 : 0.3, 0], w * k, 0.012 * k, TOOTH);
  }
  // Ears, flat to the skull.
  for (const s of [1, -1]) {
    const e0 = at(t, 4.0, s * 1.45, -0.004), e1 = at(t, 5.5, s * 1.5, -0.004), e2 = add(at(t, 4.9, s * 1.75, 0), [-0.02 * k, 0, s * 0.01 * k]), e3 = add(at(t, 4.3, s * 1.8, 0), [-0.012 * k, 0, s * 0.008 * k]);
    poly(p, j, SKIN, ...out(t.c[4], [[e0, e1, e2], [e0, e2, e3]]));
  }
  // Blood from the mouth down the chin, and from the brow down past the eye.
  run(p, j, t, 1.1, -0.15, 0.1, -0.1, 0.026 * k, FRESH, 2);
  if (gore) run(p, j, t, 6.4, 0.45, 3.2, 0.55, 0.022 * k, FRESH, 3);
  // The cheeks and jaw blotched.
  for (let q = 0; q < 3; q++) blot(p, j, t, rr(1.5, 4.2), rr(-1.6, 1.6) + (q === 2 ? Math.PI : 0), 0.03 * k, 0.03 * k, q ? GORE : PINK, 0.003, 4);
  if (bald) {
    // The scalp torn open: a raw wound over the crown, dried blood down the back.
    wound(p, j, t, 7.2, 0.6, 0.05 * k, 0.04 * k, RAW, GORE);
    run(p, j, t, 7.4, 3.2, 5.0, 3.0, 0.03 * k, BLOOD, 3);
  } else {
    // Matted clumps standing off the scalp: little pyramids, the spiky ones longer.
    const n = o.spiky ? 10 : 7, l = o.spiky ? 0.05 : 0.032;
    for (let q = 0; q < n; q++) {
      const tt = rr(6.3, 7.9), a = rr(-1, 1) * (q % 2 ? 2.6 : 1.4) + (q % 3 === 0 ? Math.PI : 0);
      const b = at(t, tt, a, -0.002), out0 = nrm(add(sub(b, t.c[Math.floor(tt)]), [-0.3 * k, 0.4, 0])), w = rr(0.013, 0.02) * k;
      const side = nrm(cross(out0, [0, 1, 0.3])), up = nrm(cross(side, out0));
      const tp = add(b, add(mul(out0, rr(0.6, 1) * l * k), mul(up, rr(-0.01, 0.02))));
      const c0 = add(b, mul(side, w)), c1 = add(b, mul(up, w)), c2 = sub(b, mul(side, w)), c3 = sub(b, mul(up, w));
      poly(p, j, HAIR, ...out(sub(b, mul(out0, 0.01)), [[c0, c1, tp], [c1, c2, tp], [c2, c3, tp], [c3, c0, tp]]));
    }
  }
  // The far model's head: a prism hidden inside.
  // Long enough (0.14) for the far model to keep it, the face to the front.
  limb(p, j, [hx - 0.012 * k, cy - 0.065, 0], [hx - 0.012 * k, cy + 0.075, 0], 0.052 * k, 0.05 * k, bald ? [SKIN, SKIN, RAW, SKIN] : [SKIN, HAIR, HAIR, HAIR], 4, 1, 0.95);
}

// The neck from (a) to under the jaw (b), the cords standing out.
function neck(p: RigPart[], j: number, a: P3, b: P3, r: number): void {
  const t = tube([{ c: a, rx: r * 1.1, rz: r * 1.15 }, { c: b, rx: r * 0.95, rz: r }], 6);
  skin(p, j, t, (i, k) => (i === 0 && k === 0 ? GORE : SKIN));
}

// A hand from the wrist w, the fingers running along d, the palm facing pn: a palm and four
// crooked fingers and a thumb, each a three-sided tube to a point, splayed and curled by curl.
// ts: which side of the palm (along d x pn) the thumb is on.
function hand(p: RigPart[], j: number, w: P3, d: P3, pn: P3, k: number, curl: number, ts: number, bloody = 0): void {
  const q = nrm(cross(d, pn)), dd = nrm(d), n0 = nrm(pn);
  const palmC = add(w, mul(dd, 0.038 * k));
  obox(p, j, palmC, dd, q, n0, 0.072 * k, 0.058 * k, 0.024 * k, SKIN, '-x');
  // The back of the hand blotched.
  if (bloody) plate(p, j, add(palmC, mul(n0, -0.0125 * k)), mul(n0, -1), 0.04 * k, 0.03 * k, BLOOD, 0.4);
  const fingers: [number, number, number][] = [[-0.022, 0.036, 0.6], [-0.007, 0.042, 0.4], [0.008, 0.04, 0.75], [0.022, 0.032, 1.1]];
  const one = (base: P3, dir: P3, l1: number, l2: number, bend: number, r: number, tipCol: number, knuckle: number = SKIN) => {
    const k1 = add(base, mul(dir, l1));
    const d2 = nrm(add(dir, mul(n0, bend)));
    const tipP = add(k1, mul(d2, l2));
    // The first joint a three-sided tube, the last a crooked point bent off it.
    const t = tube([{ c: sub(base, mul(dir, 0.006 * k)), rx: r, rz: r }, { c: k1, rx: r * 0.9, rz: r * 0.9 }], 3, n0);
    skin(p, j, t, () => knuckle);
    cap(p, j, t, 1, tipCol, 0, tipP);
  };
  fingers.forEach(([o, l, c], i) => {
    const sp = (o / 0.03) * 0.25 + rr(-0.12, 0.12);
    const base = add(add(w, mul(dd, 0.07 * k)), mul(q, o * k));
    const dir = nrm(add(add(dd, mul(q, sp)), mul(n0, curl * c * 0.6)));
    one(base, dir, l * 0.55 * k, l * 0.5 * k, curl * c * 1.6 + rr(0, 0.4), 0.0085 * k, bloody && i % 2 ? BLOOD : SKIN, bloody && i !== 2 ? (i % 2 ? GORE : FRESH) : SKIN);
  });
  const tb = add(add(w, mul(dd, 0.02 * k)), mul(q, ts * 0.028 * k));
  one(tb, nrm(add(add(dd, mul(q, ts * 0.9)), mul(n0, 0.6))), 0.025 * k, 0.022 * k, 0.7, 0.01 * k, SKIN);
}

// ---------------------------------------------------------------------------------------------
// The body: the skeleton's rest points, in the survivors' units.
interface Body {
  hip: number; knee: number; hz: number;        // hip and knee heights, the hips' half width
  sh: P3; el: P3; wr: P3;                       // the left shoulder, elbow and wrist
  waist: number;                                // the chest joint's height
}
const MAN: Body = { hip: 0.68, knee: 0.37, hz: 0.08, sh: [0, 1.08, 0.18], el: [0, 0.85, 0.19], wr: [0, 0.65, 0.195], waist: 0.74 };

// The pelvis in the trousers, the belt round it with its loops and buckle, a fly and the
// pockets' mouths. Hung on the pelvis.
function hips(p: RigPart[], b: Body, thin: number, belt = true, front = true, beltCol: number = BELT, cloth: number = PANTS): void {
  const t = tube([
    { c: [0.0, b.hip - 0.07, 0], rx: 0.06 * thin, rz: 0.09 * thin },
    { c: [0.0, b.hip + 0.01, 0], rx: 0.082 * thin, rz: 0.13 * thin },
    { c: [0.0, b.hip + 0.1, 0], rx: 0.08 * thin, rz: 0.124 * thin },
  ], 10);
  skin(p, -1, t, (i) => (i === 1 && !belt ? -1 : cloth));
  if (belt && front) {
    // The fly, the front pockets' slanted mouths, the back pockets a raised patch each: all
    // under the hem of an untucked shirt, so only where the belt shows.
    run(p, -1, t, 1.9, 0.02, 1.05, 0.0, 0.008, TEAR, 1);
    for (const s of [1, -1]) run(p, -1, t, 1.95, s * 0.75, 1.45, s * 1.05, 0.008, TEAR, 1);
    for (const s of [1, -1]) bx(p, -1, 0.008, 0.055, 0.05, cloth, -0.082 * thin, b.hip + 0.02, 0.055 * s * thin, 0, 0, 0.25 * s, '+x');
  }
  if (belt) {
    const bt = tube([{ c: [0, b.hip + 0.07, 0], rx: 0.086 * thin, rz: 0.13 * thin }, { c: [0, b.hip + 0.1, 0], rx: 0.085 * thin, rz: 0.129 * thin }], 10);
    skin(p, -1, bt, () => beltCol);
    bx(p, -1, 0.012, 0.032, 0.036, BUCKLE, 0.087 * thin, b.hip + 0.085, 0.01);
    for (const a of [0.9, -0.9, 2.4, -2.4]) {
      const c = at(bt, 0.5, a, 0.004);
      plate(p, -1, c, nrm(sub(c, [0, c[1], 0])), 0.012, 0.036, cloth);
    }
  }
  // The far model's pelvis.
  bx(p, -1, 0.15 * thin, 0.15, 0.22 * thin, cloth, 0, b.hip + 0.02, 0, 0, 0, 0, '-y');
}

// One leg. trousers: 'long', 'torn' (ripped off at the shin), 'shorts'. foot: 'boot', 'bare'.
interface LegOpts { thin: number; wear: 'long' | 'torn' | 'shorts'; foot: 'boot' | 'bare'; seams?: boolean }
function leg(p: RigPart[], b: Body, s: number, o: LegOpts): void {
  const z = b.hz * s, th = s > 0 ? J.THIGH_L : J.THIGH_R, sh = s > 0 ? J.SHIN_L : J.SHIN_R, k = o.thin;
  const hip: P3 = [0, b.hip, z], knee: P3 = [0.01, b.knee, z * 1.05], ankle: P3 = [-0.01, 0.06, z * 1.1];
  const along = (a: P3, c: P3, u: number, dx = 0): P3 => add(lerp(a, c, u), [dx, 0, 0]);
  const bareThigh = o.wear === 'shorts';
  // The thigh: in cloth or bare to the shorts' hem, a kneecap at its foot.
  const thR = bareThigh ? [0.064, 0.058, 0.046, 0.036, 0.04] : [0.074, 0.07, 0.062, 0.056, 0.057];
  const tt = tube([
    { c: along(hip, knee, -0.12), rx: thR[0] * k, rz: thR[0] * k },
    { c: along(hip, knee, 0.15), rx: thR[1] * k, rz: thR[1] * k },
    { c: along(hip, knee, 0.5), rx: thR[2] * k, rz: thR[2] * k * 0.95 },
    { c: along(hip, knee, 0.82), rx: thR[3] * k, rz: thR[3] * k * 0.95 },
    { c: along(hip, knee, 1.04), rx: thR[4] * k, rz: thR[4] * k, off: (q) => (q === 0 || q === 1 ? 0.007 : 0) },
  ], 5);
  const sid = s > 0 ? 1 : 0;
  const thS = blotchy(5, 1, 0.28), grime = mottle(0.25, PANTS);
  skin(p, th, tt, (i, q) => {
    if (bareThigh) return i === 3 && q === 0 ? FRESH : thS(i, q);
    if (i === 3 && q === 0) return sid ? SKIN : FRESH; // the knee worn through, bloody
    if (i === 3 && (q === 1 || q === 4)) return GORE;
    return i === 2 ? (grime() === PANTS ? PANTS : GRIME) : PANTS;
  });
  if (!bareThigh) {
    // Each knee torn open, a raw bloody knee in the hole.
    tear(p, th, tt, 3.4, 0.1 * s, 0.07 * k, 0.08 * k, sid ? FRESH : PINK);
    blot(p, th, tt, 1.6, 1.1 * s, 0.06, 0.1, SOAK, 0.0025, 5);
    // The side seam.
    if (o.seams !== false) run(p, th, tt, 0.4, 1.57 * s, 3.9, 1.57 * s, 0.006, PAL.denimDark, 2);
  } else {
    run(p, th, tt, 1.2, 0.7 * s, 3.6, 0.4 * s, 0.025, BLOOD, 3);
    blot(p, th, tt, rr(0.5, 3.8), rr(-3, 3), rr(0.04, 0.06), rr(0.05, 0.08), BLOOD, 0.0025, 6);
    blot(p, th, tt, rr(0.5, 3.8), rr(-3, 3), 0.03, 0.035, PINK, 0.0025, 5);
  }
  // The shin: a calf behind, the shinbone's edge in front.
  const bareShin = o.wear !== 'long';
  const cut = o.wear === 'torn' ? 0.55 : bareShin ? -1 : 2;
  const sr = bareShin ? [0.042, 0.05, 0.03, 0.021] : [0.058, 0.056, 0.054, 0.068];
  const st = tube([
    { c: along(knee, ankle, -0.04), rx: sr[0] * k, rz: sr[0] * k },
    { c: along(knee, ankle, 0.3, -0.008), rx: sr[1] * k, rz: sr[1] * k * 0.95, off: (q) => (bareShin && q === 3 ? 0.006 : 0) },
    { c: along(knee, ankle, 0.7), rx: sr[2] * k, rz: sr[2] * k },
    { c: along(knee, ankle, 0.97, bareShin ? 0 : 0.005), rx: sr[3] * k, rz: sr[3] * k },
  ], 5);
  if (o.wear === 'torn') {
    // The trouser leg ripped off halfway down the shin, ragged, the bare leg below.
    const ct = tube([st.c[0], st.c[1], lerp(st.c[1], st.c[2], 0.5)].map((c, i) => ({ c, rx: [0.056, 0.055, 0.052][i] * k, rz: [0.056, 0.055, 0.052][i] * k })), 5);
    skin(p, sh, ct, () => PANTS);
    fringe(p, sh, ct, 2, 1, 0.02, 0.07, PANTS, 0.25, 0.006);
    const tS = blotchy(5, 1, 0.45);
    skin(p, sh, st, (i, q) => (i < 1 ? -1 : tS(i, q)), 1);
  } else {
    const sS = blotchy(5, 0, 0.3);
    if (bareShin) blot(p, sh, st, rr(0.3, 2.7), rr(-3, 3), rr(0.035, 0.05), rr(0.05, 0.08), rnd() < 0.5 ? BLOOD : GORE, 0.0025, 6);
    // Trousers caked with mud from the shin down.
    skin(p, sh, st, (i, q) => (bareShin ? (i === 0 && q === 0 ? FRESH : sS(i, q)) : i === 2 || (i === 1 && q % 2 === 0) ? MUD : PANTS));
    if (!bareShin) {
      blot(p, sh, st, 0.6, 0.3 * s, 0.06, 0.08, GORE, 0.0025, 5);
      // The cuffs frayed over the boot.
      fringe(p, sh, st, 3, 1, 0.015, 0.035, MUD, 0.3, 0.008);
      if (o.seams !== false) run(p, sh, st, 0.2, 1.57 * s, 2.8, 1.57 * s, 0.006, PAL.denimDark, 2);
    }
  }
  void cut;
  // The trousers' hem, bunched wide over the boot, frayed over a bare ankle.
  if (o.wear === 'long' && o.foot === 'bare') fringe(p, sh, st, 3, 1, 0.01, 0.04, MUD, 0.3, 0.004);
  // The foot.
  const fz = z * 1.1;
  if (o.foot === 'boot') {
    // A worn work boot: shaft, foot, the toe rounded down, the welt and sole proud of it, the
    // tongue and the laces.
    bx(p, sh, 0.095, 0.08, 0.088, SHOE, -0.012, 0.08, fz, 0, 0, 0, '+y -y');
    bx(p, sh, 0.11, 0.05, 0.086, SHOE, 0.038, 0.042, fz, 0, 0, 0, '-y -x');
    bx(p, sh, 0.045, 0.045, 0.082, SHOE, 0.097, 0.036, fz, -0.35, 0, 0, '-y -x');
    bx(p, sh, 0.045, 0.012, 0.056, SHOE, 0.038, 0.07, fz, -0.35, 0, 0, '-y');
    // The sole, thick and proud of the upper, the far model's foot too.
    bx(p, sh, 0.155, 0.022, 0.094, SOLE, 0.032, 0.011, fz, 0, 0, 0, '-y');
    for (const [x, y] of [[0.027, 0.072], [0.047, 0.064], [0.064, 0.056]]) plate(p, sh, [x + 0.004, y + 0.008, fz], [0.35, 1, 0], 0.012, 0.055, BONE);
    // Mud and blood on the toe.
    plate(p, sh, [0.1, 0.038, fz + 0.0415 * s], [0, 0, s], 0.05, 0.025, MUD);
  } else {
    // A bare foot, grey and filthy: the arch, the heel, five toes with dark nails.
    const ft = tube([
      { c: [-0.045, 0.03, fz], rx: 0.026, rz: 0.026 },
      { c: [-0.01, 0.03, fz], rx: 0.03, rz: 0.03 },
      { c: [0.04, 0.022, fz], rx: 0.021, rz: 0.03 },
      { c: [0.075, 0.014, fz], rx: 0.013, rz: 0.032 },
    ], 5, [0, 1, 0]);
    skin(p, sh, ft, (i, q) => (q === 0 && i === 1 ? GORE : q === 0 && rnd() < 0.3 ? BLOOD : SKIN));
    cap(p, sh, ft, 0, SKIN, 0.01);
    for (let q = 0; q < 5; q++) {
      const zz = fz + s * (0.024 - q * 0.012), big = q === 0, l = big ? 0.03 : 0.026 - q * 0.003, x0 = 0.078 - q * 0.004;
      const rx = big ? 0.009 : 0.007, rz = big ? 0.008 : 0.0055;
      // A toe is a three-sided point from its root in the foot, the nail on top.
      const nt = tube([{ c: [x0 - 0.01, 0.009, zz], rx, rz }, { c: [x0, 0.009, zz], rx, rz }], 3, [0, 1, 0]);
      cap(p, sh, nt, 1, (q) => (q === 0 ? NAIL : SKIN), 0, [x0 + l, 0.006, zz]);
    }
    // The far model's foot.
    bx(p, sh, 0.135, 0.03, 0.045, SKIN, 0.03, 0.02, fz, 0, 0, 0, '-y');
  }
  // The far model's leg.
  limb(p, th, hip, knee, 0.046 * k, 0.034 * k, bareThigh ? [SKIN, SKIN, GORE, SKIN] : [PANTS, PANTS, GORE, PANTS]);
  limb(p, sh, knee, ankle, 0.036 * k, 0.021 * k, bareShin ? [SKIN, SKIN, BLOOD, SKIN] : [MUD, PANTS, MUD, PANTS]);
}

// One arm from the shoulder to the hand. sleeve: 'none', 'short' (torn off above the elbow),
// 'elbow' (rolled to it), 'long' (to the wrist, ripped). thin scales it.
interface ArmOpts { blots?: number; grime?: number; thin: number; sleeve: 'none' | 'short' | 'elbow' | 'long'; curl?: number; palm?: P3; fingers?: P3; seed?: number }
function arm(p: RigPart[], s: number, sh: P3, el: P3, wr: P3, o: ArmOpts): void {
  const u = s > 0 ? J.UARM_L : J.UARM_R, f = s > 0 ? J.FARM_L : J.FARM_R, k = o.thin;
  reseed((o.seed ?? 3) + (s > 0 ? 0 : 50));
  const L = len(sh, el), dU = nrm(sub(el, sh)), dF = nrm(sub(wr, el));
  const A = (u0: number): P3 => add(sh, mul(dU, u0 * L)), F = (u0: number): P3 => add(el, mul(dF, u0 * len(el, wr)));
  // The upper arm: the shoulder's round, the biceps bulging in front, narrowing to a bony elbow
  // that sticks out behind. Six faces: corners 0 and 1 either side of the front, 3 and 4 behind.
  const front = (q: number) => q === 0 || q === 1, behind = (q: number) => q === 3 || q === 4;
  const ua = tube([
    { c: A(-0.05), rx: 0.052 * k, rz: 0.054 * k },
    { c: A(0.18), rx: 0.05 * k, rz: 0.05 * k },
    { c: A(0.45), rx: 0.046 * k, rz: 0.038 * k, off: (q) => (front(q) ? 0.008 * k : 0) },
    { c: A(0.78), rx: 0.034 * k, rz: 0.032 * k },
    { c: A(1.04), rx: 0.034 * k, rz: 0.034 * k, off: (q) => (behind(q) ? 0.014 * k : 0) },
  ], 6);
  const full = o.sleeve === 'long';
  const uS = blotchy(6, 0, 0.28);
  skin(p, u, ua, (i, q) => (full || (o.sleeve !== 'none' && i < 2) ? -1 : uS(i, q)));
  // The sleeve over it, standing off the arm, shredded at its edge.
  if (o.sleeve !== 'none') {
    const end = o.sleeve === 'short' ? 0.5 : 1.06, sr = 0.012;
    const sl = tube([
      { c: A(-0.1), rx: 0.06 * k + sr, rz: 0.062 * k + sr },
      { c: A(0.2), rx: 0.056 * k + sr, rz: 0.056 * k + sr },
      { c: A(end), rx: (o.sleeve === 'short' ? 0.054 : 0.04) * k + sr, rz: (o.sleeve === 'short' ? 0.052 : 0.038) * k + sr },
    ], 6);
    const sS = mottle(0.3, SHIRT), g = o.grime ?? 0;
    skin(p, u, sl, (i) => (rnd() < g ? (rnd() < 0.5 ? GRIME : DIRT) : i === 1 ? sS() : SHIRT));
    if (o.sleeve !== 'long') fringe(p, u, sl, 2, 1, 0.035, 0.095, SHIRT, 0.15, 0.012);
    if (o.sleeve === 'long') tear(p, u, sl, 1.2, 0.4 * s, 0.05, 0.06);
    else blot(p, u, sl, 1.4, 0.5 * s, 0.06, 0.07, SOAK);
  }
  // The forearm: the muscle thick below the elbow, thin to a knobbed wrist.
  const fa = tube([
    { c: F(-0.06), rx: 0.038 * k, rz: 0.04 * k },
    { c: F(0.2), rx: 0.042 * k, rz: 0.042 * k },
    { c: F(0.45), rx: 0.034 * k, rz: 0.035 * k },
    { c: F(0.72), rx: 0.024 * k, rz: 0.026 * k },
    { c: F(0.9), rx: 0.019 * k, rz: 0.023 * k },
    { c: F(1.0), rx: 0.023 * k, rz: 0.028 * k, off: (q) => (behind(q) ? 0.004 : 0) },
  ], 6);
  if (full) {
    const fs = tube([fa.c[0], fa.c[1], fa.c[3], fa.c[5]].map((c, i) => ({ c, rx: [0.05, 0.05, 0.044, 0.04][i] * k, rz: [0.05, 0.05, 0.044, 0.04][i] * k })), 6);
    const fm = mottle(0.22, SHIRT), g = o.grime ?? 0;
    skin(p, f, fs, () => (rnd() < g ? (rnd() < 0.5 ? GRIME : DIRT) : fm()));
    fringe(p, f, fs, 3, 1, 0.02, 0.05, SHIRT, 0.25, 0.006);
    tear(p, f, fs, 1.4, 0.9 * s, 0.06, 0.08);
    wound(p, f, fs, 1.4, 0.9 * s, 0.03, 0.04);
    run(p, f, fs, 0.5, 0, 2.6, 0.2, 0.03, BLOOD, 3);
  } else {
    skin(p, f, fa, blotchy(6, 0, 0.3));
    // Blotches over it, ragged, dark red ringed with raw pink, thick on the forearm.
    // Few and uneven: a big clot over the wrist, a smaller one up the arm, a scrape.
    blot(p, f, fa, rr(3.6, 4.4), rr(-3, 3), 0.07, 0.09, BLOOD, 0.0025, 6);
    blot(p, f, fa, rr(3.5, 4.5), rr(-3, 3), 0.035, 0.05, GORE, 0.0035, 5);
    blot(p, f, fa, rr(0.6, 2.4), rr(-3, 3), rr(0.025, 0.045), rr(0.03, 0.06), rnd() < 0.5 ? BLOOD : PINK, 0.0025, 5);
    if (o.sleeve === 'none') blot(p, u, ua, rr(0.8, 3.2), rr(-3, 3), rr(0.035, 0.055), rr(0.04, 0.07), rnd() < 0.5 ? BLOOD : PINK, 0.0025, 5);
    run(p, f, fa, 0.4, 0.5 * s, 4.6, 0.7 * s, 0.026, FRESH, 3);
    if (s > 0) wound(p, f, fa, 2.2, -1.2, 0.035, 0.05);
  }
  // The hand, big as the picture has them: hanging, the palm turned in and the fingers hooked.
  const fwd = nrm(cross(dF, [0, 0, 1]));
  const pn = o.palm ?? nrm(add([0, 0, -s], mul(fwd, 0.2)));
  const fd = o.fingers ?? dF;
  const hk = (k > 1 ? 1.1 : 1) * 1.3;
  hand(p, f, F(0.98), fd, pn, hk, o.curl ?? 0.6, s > 0 ? 1 : -1, 1);
  // The far model's arm, red down its sides, the forearm run on through the hand.
  limb(p, u, A(0), el, 0.034 * k, 0.024 * k, full || o.sleeve !== 'none' ? [SHIRT, SHIRT, SOAK, SHIRT] : [SKIN, SKIN, GORE, SKIN]);
  limb(p, f, el, add(F(0.98), mul(nrm(fd), 0.09 * hk)), 0.028 * k, 0.008, full ? [SHIRT, SOAK, SHIRT, SHIRT] : [SKIN, BLOOD, SKIN, SKIN]);
}

// The standing figures' torso. Above the waist on the chest joint, from the belly up to the
// shoulders and the neck's root; below it, on the pelvis, the shirt's hem hanging over the belt
// in tatters. style: 'shirt' (open collar), 'tank' (a vest: bare shoulders, arm holes, ribs
// showing), 'burst' (split open down the front on a swollen belly).
// soak: where the cloth is soaked (bands up the chest from the waist, radians round from the
// front); hem: the same for the hem below the waist (band 0).
interface TorsoOpts { thin: number; style: 'shirt' | 'tank' | 'burst'; seed?: number; soak?: Spot[]; hem?: Spot[] }
function torso(p: RigPart[], b: Body, o: TorsoOpts): Tube {
  const k = o.thin, W = b.waist, T = b.sh[1], Z = b.sh[2] * k;
  reseed(o.seed ?? 11);
  // Face q is centred 2 pi q / n round from the front; a broad body gets more faces, so none is
  // past the far model's size.
  const n = k > 1.05 ? 12 : 10, ang = (q: number) => { const a = (2 * Math.PI * q) / n; return a > Math.PI ? a - 2 * Math.PI : a; };
  const near = (q: number, a: number, w: number) => Math.abs(ang(q) - a) < w || Math.abs(ang(q) - a + 2 * Math.PI) < w;
  const up = tube([
    o.style === 'tank' ? { c: [0.004, W + 0.035, 0], rx: 0.088 * k, rz: 0.134 * k } : { c: [0, W - 0.03, 0], rx: 0.08 * k, rz: 0.125 * k },
    { c: [0.005, o.style === 'tank' ? W + 0.11 : W + 0.07, 0], rx: 0.082 * k, rz: 0.13 * k },
    { c: [0.01, W + 0.17, 0], rx: 0.088 * k, rz: 0.142 * k },
    { c: [0.005, W + 0.26, 0], rx: 0.09 * k, rz: Z - 0.005 },
    { c: [-0.005, T - 0.01, 0], rx: 0.082 * k, rz: Z + 0.035 },
    { c: [-0.01, T + 0.035, 0], rx: 0.06 * k, rz: 0.09 * k },
  ], n);
  const front = (q: number) => near(q, 0, 0.3), back = (q: number) => near(q, Math.PI, 0.3);
  const side = (q: number) => near(q, Math.PI / 2, 0.75) || near(q, -Math.PI / 2, 0.75);
  const wet = soaked(n, o.soak ?? [], SHIRT, 1.2);
  skin(p, J.CHEST, up, (i, q) => {
    if (o.style === 'tank') {
      if (i >= 3 && side(q)) return SKIN;                    // the arm holes, the ribs under them
      if (i === 4 && (front(q) || back(q))) return SKIN;     // scoop neck and back, the straps between
    }
    if (o.style === 'shirt' && i === 4 && front(q)) return SKIN;  // the open collar's V
    if (o.style === 'burst' && i <= 2 && near(q, 0, 1.3)) return -1; // the belly fills it
    return wet(i, q);
  });
  cap(p, J.CHEST, up, 5, (q) => (o.style !== 'shirt' || !near(q, 0, 1.3) ? SKIN : SHIRT));
  // The V of the open collar down to the breastbone, or the vest's scoop.
  if (o.style !== 'burst') poly(p, J.CHEST, SKIN, ...out(up.c[3], [[at(up, 4.02, 0.32, 0.003), at(up, 4.02, -0.32, 0.003), at(up, o.style === 'tank' ? 3.6 : 3.3, 0, 0.003)]]));
  // Below the waist: the hem, ragged, over the belt.
  const lo = tube([
    { c: [0.005, W - 0.105, 0], rx: 0.088 * k, rz: 0.134 * k },
    { c: [0, W - 0.015, 0], rx: 0.077 * k, rz: 0.12 * k },
  ], n);
  if (o.style === 'shirt') {
    const hw = soaked(n, o.hem ?? [], SHIRT, 1.2);
    skin(p, -1, lo, (i, q) => hw(i, q));
    // Torn in deep notches, soaked where the blood ran down.
    fringe(p, -1, lo, 0, -1, 0.035, 0.12, SHIRT, 0.15, 0.012);
  }
  // The far model's ragged hem: five long teeth round the shirt's foot, each wide enough to stay.
  if (o.style === 'shirt') {
    for (let q = 0; q < 5; q++) {
      const a0 = (2 * Math.PI * q) / 5 + 0.3, a1 = a0 + (2 * Math.PI) / 5, am = (a0 + a1) / 2 + rr(-0.2, 0.2);
      const e = (a: number, y: number, kk = 0.97): P3 => [lo.c[0][0] + Math.cos(a) * 0.088 * k * kk, y, Math.sin(a) * 0.134 * k * kk];
      const y0 = W - 0.01;
      const [tri] = out([lo.c[0][0], y0, 0], [[e(a0, y0, 0.9), e(am, W - 0.105 - rr(0.035, 0.055), 1.0), e(a1, y0, 0.9)]]);
      p.push(rp(-1, { geo: tris(tri.flat()), color: q === 1 ? SOAK : SHIRT }));
    }
  }
  // The vest's hem frayed over the belt.
  if (o.style === 'tank') fringe(p, J.CHEST, up, 0, -1, 0.03, 0.085, SHIRT, 0.15, 0.008);
  if (o.style === 'shirt') {
    // The collar: its two points lying open on the chest, the stand round the back of the neck.
    for (const s of [1, -1]) {
      const r = at(up, 4.75, s * 0.25, 0.004), l = at(up, 4.15, s * 0.55, 0.006), q = at(up, 4.98, s * 1.3, 0.008);
      poly(p, J.CHEST, SHIRT, s > 0 ? [r, l, q] : [r, q, l], s > 0 ? [r, q, l] : [r, l, q]);
    }
    const st = tube([0, 1].map((i) => ({ c: [-0.02, T + 0.03 + i * 0.03, 0] as P3, rx: 0.052 * k, rz: 0.07 * k })), 8);
    skin(p, J.CHEST, st, (_i, q) => (q >= 2 && q <= 6 ? SHIRT : -1));
    // Collarbones under the V, the placket below it, a pocket's mouth on the chest.
    for (const s of [1, -1]) run(p, J.CHEST, up, 4.3, s * 0.15, 4.6, s * 0.7, 0.01, BONE, 1);
    run(p, J.CHEST, up, 4.0, 0.02, 0.4, 0.04, 0.008, TEAR, 2);
    run(p, J.CHEST, up, 3.45, 0.3, 3.45, 0.62, 0.007, TEAR, 1);
  } else if (o.style === 'tank') {
    // Ribs under the arm holes, the collarbones over the scoop, the straps' edges.
    for (const s of [1, -1]) {
      for (let r = 0; r < 4; r++) run(p, J.CHEST, up, 3.15 + r * 0.22, s * (1.4 - r * 0.05), 3.3 + r * 0.22, s * (0.95 - r * 0.05), 0.01, PAL.deadSkinDark, 1);
      run(p, J.CHEST, up, 4.4, s * 0.12, 4.75, s * 0.75, 0.011, BONE, 1);
    }
  }
  // The far model's chest.
  limb(p, J.CHEST, [0, o.style === 'shirt' ? W - 0.1 : W - 0.02, 0], [0, T, 0], 0.075 * k, Z * 0.9, o.style === 'tank' ? [SHIRT, SHIRT, SHIRT, SHIRT, SHIRT] : [SOAK, SHIRT, GRIME, SHIRT, FRESH], 5, 0.5, 0.85);
  return up;
}

// The right twin of a left joint with a rest swing of its own.
const restR = (d: JointDef, rest: number): JointDef => {
  const m = mirror(d);
  return { ...m, walk: m.walk ? [m.walk[0], m.walk[1], m.walk[2], rest] as V4 : undefined };
};
const limbs = (b: Body, s: number): [P3, P3, P3] => [[b.sh[0], b.sh[1], b.sh[2] * s], [b.el[0], b.el[1], b.el[2] * s], [b.wr[0], b.wr[1], b.wr[2] * s]];

// The stooping walker: spine hunched, head pushed forward, one arm hanging and one half raised,
// a torn cream or work shirt with an open collar, hand prints of blood and a ragged hem, one
// bare foot. It drags along, and brings an arm down on what it reaches.
export function walker(): CreepRig {
  const p: RigPart[] = [], b = MAN;
  leg(p, b, 1, { thin: 1.1, wear: 'long', foot: 'boot' });
  leg(p, b, -1, { thin: 1.1, wear: 'long', foot: 'bare' });
  hips(p, b, 1, false);
  // The shirt soaked: a great red soak down the middle of the front, darker ones on the chest
  // and belly, grime on the side and back, the hem soaked where it all ran down.
  const up = torso(p, b, {
    thin: 1.1, style: 'shirt',
    soak: [[1.6, 0.15, 0.6, FRESH], [3.3, -0.5, 0.55, SOAK], [0.6, 0.7, 0.5, SOAK], [0.5, -0.6, 0.5, GRIME], [2.6, 1.7, 0.45, BLOOD], [1.5, 3.0, 0.7, GRIME], [3.5, 2.5, 0.5, SOAK], [2.2, -1.9, 0.45, BLOOD]],
    hem: [[0.5, 0.2, 0.8, SOAK], [0.5, 2.8, 0.8, GRIME], [0.5, -1.4, 0.6, FRESH]],
  });
  // Blood down the shirt: a hand print grabbed on the chest, spatter, a smear on the side, a
  // run from the collar, holes ripped through it on the belly and the back.
  reseed(21);
  blot(p, J.CHEST, up, 3.1, -0.45, 0.06, 0.06, BLOOD);
  for (const a of [-0.75, -0.55, -0.32, -0.12]) run(p, J.CHEST, up, 3.45, a, 3.9, a + 0.05, 0.016, BLOOD, 1);
  blot(p, J.CHEST, up, 2.3, 0.4, 0.05, 0.09, FRESH);
  run(p, J.CHEST, up, 4.5, 0.25, 2.2, 0.35, 0.03, FRESH, 4);
  blot(p, J.CHEST, up, 1.6, 1.9, 0.08, 0.12, BLOOD);
  blot(p, J.CHEST, up, 2.6, 3.0, 0.1, 0.1, GORE);
  tear(p, J.CHEST, up, 1.0, -0.7, 0.07, 0.06);
  tear(p, J.CHEST, up, 2.8, 2.6, 0.08, 0.07);
  wound(p, J.CHEST, up, 1.0, -0.7, 0.03, 0.03);
  neck(p, J.HEAD, [0.0, b.sh[1] - 0.01, 0], [0.03, b.sh[1] + 0.08, 0], 0.036);
  head(p, J.HEAD, 0.01, b.sh[1] + 0.02, { k: 1.08, seed: 5, gore: 1 });
  arm(p, 1, ...limbs(b, 1), { thin: 1.2, sleeve: 'short', seed: 4 });
  arm(p, -1, ...limbs(b, -1), { thin: 1.2, sleeve: 'short', seed: 9 });
  // Slumped and listing, the head hanging off to one side and lolling. The left arm hangs
  // loose from the shoulder, swinging late after the hips with the elbow giving; the right is
  // half raised, reaching, the elbow bent. A blow: both come up and back over the head, the
  // chest rearing, then down together, the body lunging.
  const uarm: JointDef = { p: b.sh, walk: [0.24, 0.8, -0.05, 0.48], flex: [0, 0, 0, 0.08], wind: [1.7, -0.3, 0, 0], strike: [-0.6, 0.1, 0, 0], die: [-0.25, -0.7, 0, 0], misc: [-0.4, 1.0, 1, 1], tilt: [-0.1, 0.1, 0.05, 0] };
  const farm: JointDef = { p: b.el, walk: [0.2, 1.6, 0, 0.4], flex: [0.25, 0.6, 0, 0.1], wind: [0.8, 0, 0, 0], strike: [-0.3, 0, 0, 0], die: [0.5, 0, 0, 0], misc: [0, 1.3, 1, 1] };
  // The left leg steps; the right, stiff at the knee and turned out, is dragged after it, its
  // foot scuffing; the body lurches over the good leg.
  const thigh: JointDef = { p: [0, b.hip, b.hz], walk: [0.34, 0, 0.04, 0.2], wind: [-0.2, 0, 0, 0], strike: [0.3, 0, 0, 0], die: [0.55, 0, -0.1, 0], misc: [0, 0.5, 1, 2], tilt: [0.16, 0, 0, 0] };
  const shin: JointDef = { p: [0.01, b.knee, b.hz * 1.05], walk: [0, 0, 0, -0.36], flex: [-0.95, Math.PI / 2, 0, 0], strike: [-0.2, 0, 0, 0], die: [-1.45, 0, 0, 0], misc: [0, 0.4, 1, 2] };
  return rig(p, {
    [J.CHEST]: { p: [0, b.waist, 0], walk: [0.05, 0.5, 0.13, -0.38], flex: [0.06, 0.3, 0.16, 0.05], wind: [0.4, 0, 0.12, 0], strike: [-0.5, 0, -0.1, 0], die: [-0.75, 0, 0.25, 0], misc: [0.35, 0.3, 0, 0], tilt: [0.1, 0.12, 0.04, 0.06] },
    [J.HEAD]: { p: [0.01, b.sh[1] + 0.03, 0], walk: [0.1, 1.5, 0.22, 0.42], flex: [0, 0, 0.12, 0.12], wind: [0.25, 0, 0, 0], strike: [-0.45, 0, 0, 0], die: [-0.5, 0.35, 0, 0], misc: [0.5, 0.4, 0, 0], tilt: [-0.32, 0.25, 0.14, 0.12] },
    [J.UARM_L]: uarm, [J.FARM_L]: farm,
    [J.UARM_R]: { ...restR(uarm, 0.58), walk: [0.1, Math.PI + 0.8, 0.04, 0.58], tilt: [0.16, -0.1, 0.05, 0] }, [J.FARM_R]: { ...restR(farm, 0.75), walk: [0.1, Math.PI + 1.6, 0, 0.75] },
    [J.THIGH_L]: thigh, [J.SHIN_L]: shin,
    [J.THIGH_R]: { ...mirror(thigh), walk: [0.22, Math.PI, 0.06, -0.24], die: [0.4, 0, 0.15, 0], tilt: [-0.14, -0.35, 0, 0] },
    [J.SHIN_R]: { ...mirror(shin), walk: [0, 0, 0, -0.16], flex: [-0.35, Math.PI / 2, 0, 0], die: [-1.3, 0, 0, 0] },
  }, { stride: 0.82, bob: 0.035, drop: 0.28, turn: 7, flinch: 1, scale: SURVIVOR, edge: 0.3, lie: 0.11 });
}

const THIN: Body = { hip: 0.7, knee: 0.38, hz: 0.07, sh: [0, 1.08, 0.165], el: [0, 0.85, 0.175], wr: [0, 0.65, 0.18], waist: 0.75 };

// The thin runner: lean, bent hard forward mid-stride, a torn tank top and frayed shorts, thin
// ashen limbs streaked dark red, bare feet, the hands clawing; it coils and pounces.
export function runner(): CreepRig {
  const p: RigPart[] = [], b = THIN, k = 0.82;
  for (const s of [1, -1]) leg(p, b, s, { thin: 0.95, wear: 'shorts', foot: 'bare' });
  hips(p, b, k, true, true, TAN, JEANS);
  // A pouch on the belt at the hip.
  bx(p, -1, 0.05, 0.06, 0.03, TAN, -0.02, b.hip + 0.06, -(0.13 * k + 0.012), 0, 0, 0.25, '-z');
  // The shorts' legs, frayed at the hem, and a pocket's mouth on the side.
  for (const s of [1, -1]) {
    const th = s > 0 ? J.THIGH_L : J.THIGH_R, z = b.hz * s;
    const sht = tube([
      { c: [0, b.hip + 0.04, z], rx: 0.08 * k, rz: 0.08 * k },
      { c: [0.004, b.hip - 0.08, z * 1.02], rx: 0.074 * k, rz: 0.074 * k },
      { c: [0.008, b.hip - 0.17, z * 1.03], rx: 0.07 * k, rz: 0.07 * k },
    ], 6);
    reseed(31 + s);
    // Worn denim, faded pale where it rubs, frayed white-blue at the hem.
    skin(p, th, sht, (i, q) => (i === 1 && (q + (s > 0 ? 0 : 3)) % 6 < 2 ? FADED : JEANS));
    fringe(p, th, sht, 2, 1, 0.02, 0.06, FADED, 0.12, 0.008);
    tear(p, th, sht, 1.3, 1.2 * s, 0.03, 0.035);
    run(p, th, sht, 0.7, 1.35 * s, 0.7, 1.85 * s, 0.007, TEAR, 1);
  }
  const up = torso(p, b, { thin: k, style: 'tank', seed: 12, soak: [[1.8, 0.3, 0.9, SOAK], [2.8, -0.4, 0.6, FRESH], [1.0, 2.8, 0.8, GRIME], [0.6, -1.2, 0.5, SOAK]] });
  reseed(22);
  blot(p, J.CHEST, up, 2.5, 0.2, 0.08, 0.12, FRESH);
  run(p, J.CHEST, up, 3.9, -0.3, 1.0, -0.25, 0.035, BLOOD, 4);
  blot(p, J.CHEST, up, 1.4, 2.8, 0.1, 0.1, GORE);
  tear(p, J.CHEST, up, 1.4, -0.8, 0.07, 0.08);
  tear(p, J.CHEST, up, 2.2, 1.0, 0.05, 0.1);
  wound(p, J.CHEST, up, 3.6, 1.5, 0.04, 0.05);
  neck(p, J.HEAD, [0.0, b.sh[1] - 0.01, 0], [0.03, b.sh[1] + 0.08, 0], 0.03);
  head(p, J.HEAD, 0.01, b.sh[1] + 0.02, { k: 1.04, spiky: true, seed: 8, gore: 1 });
  for (const s of [1, -1]) arm(p, s, ...limbs(b, s), { thin: 1.0, sleeve: 'none', curl: 0.9, seed: 13 });
  // Bent hard forward, the head up to see where it goes; long strides with the heels kicked up
  // behind, the arms pumping with the hands hooked into claws. A blow: it crouches with its
  // arms drawn back, then springs, both claws raking forward.
  const uarmRun: JointDef = { p: b.sh, walk: [0.6, Math.PI + 0.3, -0.12, 0.9], flex: [0, 0, 0, 0.06], wind: [-1.0, -0.35, 0, 0], strike: [2.0, 0.25, 0, 0], die: [-0.3, -0.7, 0, 0], misc: [-0.3, 0.9, 1, 1], tilt: [0.22, 0.1, 0.04, 0] };
  const farmRun: JointDef = { p: b.el, walk: [0.35, Math.PI + 1.0, 0, 1.1], flex: [0.3, 0.5, 0, 0.06], wind: [0.6, 0, 0, 0], strike: [-0.9, 0, 0, 0], die: [0.5, 0, 0, 0], misc: [0, 1.4, 1, 1] };
  const thigh: JointDef = { p: [0, b.hip, b.hz], walk: [0.6, 0, 0, 0.28], wind: [0.5, 0, 0, 0], strike: [-0.45, 0, 0, 0], die: [0.6, 0, -0.1, 0], misc: [0, 0.6, 1, 2] };
  const shin: JointDef = { p: [0.01, b.knee, b.hz * 1.05], walk: [0, 0, 0, -0.46], flex: [-1.5, Math.PI / 2, 0, 0], wind: [-0.95, 0, 0, 0], strike: [0.2, 0, 0, 0], die: [-1.5, 0, 0, 0], misc: [0, 0.4, 1, 2] };
  return rig(p, {
    [J.CHEST]: { p: [0, b.waist, 0], walk: [0.06, 0.3, 0.1, -0.62], flex: [0.05, 0.4, 0.22, 0.03], wind: [-0.25, 0, 0, 0], strike: [0.35, 0, 0, 0], die: [-0.55, 0, 0.3, 0], misc: [0.4, 0.3, 0, 0], tilt: [-0.06, -0.1, 0.03, 0.04] },
    [J.HEAD]: { p: [0.01, b.sh[1] + 0.03, 0], walk: [0.1, 1.2, 0.14, 0.45], flex: [0, 0, 0.1, 0.08], wind: [0.2, 0, 0, 0], strike: [-0.25, 0, 0, 0], die: [-0.5, -0.35, 0, 0], misc: [0.5, 0.3, 0, 0], tilt: [0.22, -0.15, 0.1, 0.08] },
    [J.UARM_L]: uarmRun, [J.FARM_L]: farmRun,
    // The right arm hangs further back and bent harder: never the two alike.
    [J.UARM_R]: { ...mirror(uarmRun), walk: [0.66, 0.2, 0.12, 0.6] }, [J.FARM_R]: { ...mirror(farmRun), walk: [0.4, 1.2, 0, 1.15] },
    [J.THIGH_L]: thigh, [J.SHIN_L]: shin,
  }, { stride: 1.3, bob: 0.03, drop: 0.28, turn: 10, flinch: 1.1, scale: SURVIVOR, edge: 0.3, lie: 0.12, crouch: 0.14, lunge: 0.22 });
}

// The crawler: a person on all fours, the back arched, the bald head with its raw scalp hung
// low and thrust out between the hands, knees and splayed palms on the ground, the blue shirt
// ripped down the back; it scuttles, rears and lunges.
export function swarmer(): CreepRig {
  const p: RigPart[] = [];
  // The pose is built in: hips over the knees, shoulders over the hands.
  const hipX = -0.2, hipY = 0.44, hz = 0.08, shX = 0.17, shY = 0.5, sz = 0.16;
  for (const s of [1, -1]) {
    const th = s > 0 ? J.THIGH_L : J.THIGH_R, sh = s > 0 ? J.SHIN_L : J.SHIN_R, z = hz * s;
    const hip: P3 = [hipX, hipY, z], knee: P3 = [hipX + 0.06, 0.06, z * 1.4], foot: P3 = [hipX - 0.22, 0.04, z * 1.7];
    reseed(40 + s);
    const tt = tube([
      { c: lerp(hip, knee, -0.1), rx: 0.074, rz: 0.074 },
      { c: lerp(hip, knee, 0.2), rx: 0.071, rz: 0.069 },
      { c: lerp(hip, knee, 0.5), rx: 0.066, rz: 0.064 },
      { c: lerp(hip, knee, 0.8), rx: 0.058, rz: 0.058 },
      { c: lerp(hip, knee, 1.08), rx: 0.058, rz: 0.06, off: (q) => (q === 0 || q === 1 ? 0.007 : 0) },
    ], 5);
    skin(p, th, tt, (i, q) => (i === 3 && q === 0 ? (s > 0 ? FRESH : PINK) : i === 3 && q === 1 ? GORE : PANTS));
    tear(p, th, tt, 3.5, 0.2, 0.07, 0.08, s > 0 ? FRESH : PINK);
    blot(p, th, tt, 1.6, 1.3 * s, 0.06, 0.09, SOAK, 0.0025, 5);
    const st = tube([
      { c: lerp(knee, foot, -0.06), rx: 0.05, rz: 0.05 },
      { c: lerp(knee, foot, 0.3), rx: 0.044, rz: 0.042 },
      { c: lerp(knee, foot, 0.6), rx: 0.036, rz: 0.035 },
      { c: lerp(knee, foot, 0.78), rx: 0.03, rz: 0.03 },
    ], 5, [0, 1, 0]);
    skin(p, sh, st, (i, q) => (i >= 1 && q !== 0 ? MUD : PANTS));
    fringe(p, sh, st, 3, 1, 0.015, 0.045, MUD, 0.25, 0.006);
    // Bare feet turned up behind, the soles grey and filthy, toes curled into the dirt.
    const ft = tube([
      { c: lerp(knee, foot, 0.72), rx: 0.03, rz: 0.03 },
      { c: [foot[0] - 0.02, 0.06, foot[2]], rx: 0.028, rz: 0.032 },
      { c: [foot[0] - 0.05, 0.1, foot[2]], rx: 0.024, rz: 0.034 },
      { c: [foot[0] - 0.065, 0.14, foot[2]], rx: 0.012, rz: 0.03 },
    ], 5, [-1, 0, 0]);
    const fm = mottle(0.35);
    skin(p, sh, ft, (i, q) => (q === 0 && i > 0 ? GORE : fm()));
    for (let q = 0; q < 5; q++) {
      const zz = foot[2] + s * (0.022 - q * 0.011), r0 = q === 0 ? 0.008 : 0.006, b0: P3 = [foot[0] - 0.066, 0.14 - q * 0.002, zz];
      const nt = tube([{ c: add(b0, [0.01, -0.006, 0]), rx: r0, rz: r0 }, { c: b0, rx: r0, rz: r0 }], 3, [0, 1, 0]);
      cap(p, sh, nt, 1, (q) => (q === 0 ? NAIL : SKIN), 0, add(b0, [-0.02, -0.004, 0]));
    }
    // The far model's leg.
    limb(p, th, hip, knee, 0.05, 0.04, [PANTS, GORE, PANTS, PANTS]);
    limb(p, sh, knee, foot, 0.034, 0.022, [MUD, PANTS, MUD, PANTS]);
  }
  // The hips in the trousers, the belt, the shirt riding up off it.
  const ht = tube([
    { c: [hipX - 0.07, hipY + 0.02, 0], rx: 0.075, rz: 0.11 },
    { c: [hipX, hipY + 0.02, 0], rx: 0.09, rz: 0.13 },
    { c: [hipX + 0.06, hipY + 0.04, 0], rx: 0.085, rz: 0.125 },
  ], 10, [0, 1, 0]);
  reseed(44);
  skin(p, -1, ht, () => PANTS);
  cap(p, -1, ht, 0, PANTS, 0.02);
  run(p, -1, ht, 0.2, 2.8, 0.2, 3.5, 0.01, TEAR, 1);
  const belt = tube([{ c: [hipX + 0.04, hipY + 0.035, 0], rx: 0.09, rz: 0.13 }, { c: [hipX + 0.07, hipY + 0.045, 0], rx: 0.088, rz: 0.128 }], 10, [0, 1, 0]);
  skin(p, -1, belt, () => BELT);
  bx(p, -1, 0.08, 0.15, 0.2, PANTS, hipX, hipY + 0.01, 0, 0.4);
  // The back arched up from the hips and down to the shoulders, in the ripped shirt; its front
  // (ref +y) is the back, face 0 along the spine.
  const back = tube([
    { c: [hipX + 0.05, hipY + 0.045, 0], rx: 0.09, rz: 0.125 },
    { c: [hipX + 0.14, hipY + 0.11, 0], rx: 0.1, rz: 0.13 },
    { c: [-0.02, 0.6, 0], rx: 0.11, rz: 0.14 },
    { c: [0.08, 0.6, 0], rx: 0.115, rz: 0.15, off: (q) => (q === 2 || q === 9 ? 0.022 : q === 0 || q === 1 ? -0.008 : 0) },
    { c: [shX + 0.01, 0.545, 0], rx: 0.105, rz: 0.17, off: (q) => (q === 2 || q === 9 ? 0.026 : q === 0 || q === 1 ? -0.01 : 0) },
    { c: [shX + 0.07, 0.49, 0], rx: 0.07, rz: 0.1 },
  ], 10, [0, 1, 0]);
  reseed(45);
  // The shirt one cloth over the back, its key colour, with grime down the flanks and a soak at
  // the side; the blood lies on it as ragged blots, not whole facets (those read as patchwork).
  const wet = soaked(10, [[1.2, -0.7, 0.5, GRIME], [2.0, 2.0, 0.7, GRIME], [3.4, -1.6, 0.6, SOAK], [0.8, 1.2, 0.45, FRESH]], SHIRT, 1.2);
  skin(p, J.CHEST, back, (i, q) => (i === 0 && (q <= 1 || q >= 8) ? SKIN : wet(i, q)));
  fringe(p, J.CHEST, back, 1, -1, 0.02, 0.06, SHIRT, 0.35, 0.006);
  cap(p, J.CHEST, back, 5, (q) => (q >= 3 && q <= 7 ? SKIN : SHIRT));
  // The shirt ripped down the back on the raw skin, holes, blood soaked into the cloth.
  // A long rip down the spine, its dark edge against the grey skin, and the shirt ridden up off
  // the small of the back.
  split(p, J.CHEST, back, 2.3, 0.15, 0.13, 0.42, SKIN, TEAR, 6);
  wound(p, J.CHEST, back, 2.6, 0.2, 0.04, 0.06);
  tear(p, J.CHEST, back, 1.2, -0.6, 0.06, 0.07);
  tear(p, J.CHEST, back, 3.4, 0.9, 0.05, 0.05);
  blot(p, J.CHEST, back, 1.8, -0.2, 0.1, 0.08, BLOOD);
  blot(p, J.CHEST, back, 3.6, -0.5, 0.07, 0.06, GORE);
  blot(p, J.CHEST, back, 2.2, 1.5, 0.06, 0.06, BLOOD);
  // The shirt's tail torn and hanging off the back over the trousers.
  fringe(p, J.CHEST, back, 0, -1, 0.05, 0.11, SHIRT, 0.3, 0.02, true);
  // Tatters of the shirt hanging from under the belly.
  for (const [x, z, l] of [[-0.12, 0.06, 0.1], [-0.05, -0.05, 0.08], [0.02, 0.08, 0.07], [-0.09, -0.11, 0.06]] as const) {
    const a: P3 = [x, 0.5, z], b: P3 = [x + 0.05, 0.5, z], c: P3 = [x + 0.02 + rr(-0.01, 0.01), 0.5 - l, z + rr(-0.02, 0.02)];
    poly(p, J.CHEST, SHIRT, [a, b, c], [a, c, b]);
  }
  // The far model's back.
  limb(p, J.CHEST, [hipX + 0.01, hipY + 0.02, 0], [-0.02, 0.56, 0], 0.09, 0.105, [SHIRT, GRIME, SHIRT, SHIRT], 4, 0.75, 1);
  limb(p, J.CHEST, [-0.04, 0.57, 0], [shX + 0.03, shY, 0], 0.105, 0.12, [SOAK, SHIRT, GRIME, SHIRT], 4, 0.8, 1);
  // The neck out of the collar, and the head thrust forward of the shoulders and raised,
  // looking ahead.
  neck(p, J.HEAD, [shX + 0.02, shY - 0.0, 0], [shX + 0.18, shY - 0.02, 0], 0.042);
  head(p, J.HEAD, shX + 0.17, shY - 0.1, { bald: true, seed: 6, gore: 1, raw: 0.6 });
  for (const s of [1, -1]) {
    const z = sz * s, sh: P3 = [shX, shY, z], el: P3 = [shX + 0.07, 0.29, z * 1.38], wr: P3 = [shX + 0.13, 0.07, z * 1.1];
    // The hands flat on the ground, fingers splayed forward, the thumb in.
    arm(p, s, sh, el, wr, { thin: 1, sleeve: 'long', seed: 17, grime: 0.35, curl: 0.1, palm: [0.25, -1, 0], fingers: nrm([1, -0.15, 0.25 * s]) });
  }
  // The far model keeps what is a tenth of the figure's height (rig.ts farParts): a crawler is
  // half a standing figure's height, so its tenth would keep detail that is under a pixel there.
  // A line with no area, never drawn, reaching below the ground stretches its height to a
  // standing figure's, so the same size of detail drops out as from the others.
  p.push(rp(-1, { geo: tris([hipX, -0.68, 0, hipX, 0.3, 0, hipX, -0.68, 0]), color: SKIN }));
  // It goes like a child crawls, hand and opposite knee together, the hands reaching ahead
  // and the shoulders rolling, the feet dragging behind. A blow: it rears up with both hands
  // raised and comes down on them, lunging. Dying, the arms give and it drops flat.
  const shin: JointDef = { p: [hipX + 0.06, 0.06, hz * 1.4], walk: [0, Math.PI, 0, 0], flex: [-0.3, Math.PI / 2, 0, 0], die: [1.0, 0, 0, 0], misc: [0, 0.3, 1, 2] };
  return rig(p, {
    [J.CHEST]: { p: [hipX, hipY, 0], walk: [0.05, 0.5, 0.12, 0], flex: [0, 0, 0.18, 0.03], wind: [0.45, 0, 0, 0], strike: [-0.2, 0, 0, 0], die: [-0.08, 0, 0.12, 0], misc: [0.3, 0.3, 0, 0], tilt: [0.06, 0.08, 0.03, 0.04] },
    [J.HEAD]: { p: [shX + 0.04, shY - 0.03, 0], walk: [0.12, 1.3, 0.2, 0], flex: [0, 0, 0.15, 0.12], wind: [0.4, 0, 0, 0], strike: [-0.5, 0, 0, 0], die: [0.45, 0.4, 0, 0], misc: [0.4, 0.4, 0, 0], tilt: [0.28, 0.2, 0.14, 0.12] },
    [J.UARM_L]: { p: [shX, shY, sz], walk: [0.36, 0, 0.06, -0.12], wind: [1.2, -0.2, 0, 0], strike: [0.9, 0, 0, 0], die: [0.4, -1.2, 0, 0], misc: [-0.3, 0.9, 1, 1], tilt: [-0.08, 0, 0, 0] },
    [J.FARM_L]: { p: [shX + 0.07, 0.29, sz * 1.38], walk: [0, 0, 0, 0.28], flex: [0.6, Math.PI / 2, 0, 0], wind: [0.6, 0, 0, 0], strike: [-0.7, 0, 0, 0], die: [-0.6, 0, 0, 0], misc: [0, 1.2, 1, 1] },
    // The right elbow is bent out further, the shoulder dropped: it is never square.
    [J.UARM_R]: { p: [shX, shY, -sz], walk: [0.36, Math.PI, -0.06, 0.06], wind: [1.2, 0.2, 0, 0], strike: [0.9, 0, 0, 0], die: [0.3, 1.0, 0, 0], misc: [-0.3, 0.9, -1, 1], tilt: [0.18, -0.15, 0, 0] },
    [J.FARM_R]: { p: [shX + 0.07, 0.29, -sz * 1.38], walk: [0, Math.PI, 0, 0.45], flex: [0.6, Math.PI / 2, 0, 0], wind: [0.6, 0, 0, 0], strike: [-0.7, 0, 0, 0], die: [-0.8, 0, 0, 0], misc: [0, 1.2, -1, 1] },
    [J.THIGH_L]: { p: [hipX, hipY, hz], walk: [0.38, Math.PI, 0, 0], wind: [-0.3, 0, 0, 0], strike: [0.2, 0, 0, 0], die: [-1.0, 0, -0.15, 0], misc: [0, 0.4, 1, 2] },
    [J.SHIN_L]: shin,
  }, { stride: 0.6, bob: 0.025, drop: 0.3, turn: 9, flinch: 0.8, scale: SURVIVOR, fall: 0, lunge: 0.15 });
}

const FAT: Body = { hip: 0.66, knee: 0.36, hz: 0.1, sh: [0, 1.07, 0.2], el: [0.02, 0.84, 0.235], wr: [0.05, 0.64, 0.23], waist: 0.72 };

// The burster: a walker swollen to bursting, the shirt split open over a vast belly stretched
// tight and grey-green, split open in places on something glowing sick yellow inside, veins
// dark round the splits, boils about to go. It waddles, fast for its bulk; lit, it stands up,
// arms flung wide, and throws its head back.
export function burster(): CreepRig {
  const p: RigPart[] = [], b = FAT;
  leg(p, b, 1, { thin: 1.6, wear: 'torn', foot: 'boot', seams: false });
  leg(p, b, -1, { thin: 1.6, wear: 'long', foot: 'boot', seams: false });
  hips(p, b, 1.4, true, false);
  const up = torso(p, b, { thin: 1.12, style: 'burst', seed: 14 });
  reseed(23);
  blot(p, J.CHEST, up, 3.2, 2.9, 0.1, 0.1, GORE);
  // The belly: a swollen sac bulging out of the shirt, on its own joint so it heaves and swells.
  // Heavy: it sags, the widest of it below the middle, hanging over the belt.
  const C: P3 = [0.12, 0.8, 0], R = 0.265;
  const prof = [[-0.9, 0.42], [-0.6, 0.93], [-0.2, 1.04], [0.25, 0.94], [0.65, 0.7], [0.96, 0.26]];
  const bt = tube(prof.map(([y, r]) => ({ c: [C[0], C[1] + y * R, 0] as P3, rx: r * R * 1.08, rz: r * R * 1.1 })), 14);
  reseed(24);
  // The shirt still stretched over the top of the belly and round its sides and back, ripped
  // open across the front; under the overhang a dark fold where the belly hangs on the belt.
  const ang = (q: number) => { const a = (2 * Math.PI * q) / 14; return Math.abs(a > Math.PI ? a - 2 * Math.PI : a); };
  const cloth = (i: number, q: number) => (i >= 4 && ang(q) > 0.5) || (i >= 2 && ang(q) > 2.1);
  skin(p, J.X, bt, (i, q) => (cloth(i, q) ? (i === 2 && ang(q) > 2.6 ? SOAK : SHIRT) : i === 0 ? FOLD : SKIN));
  cap(p, J.X, bt, 5, (q) => (ang(q) > 0.5 ? SHIRT : SKIN), 0.01);
  // The torn edge of the shirt across the belly: ragged teeth lying on the skin below it, and
  // down each side where it gapes.
  for (const q of [-4, -3, -2, 2, 3, 4]) {
    const a0 = (q - 0.5) * 0.36, a1 = a0 + 0.36, lo = rr(3.3, 3.65);
    poly(p, J.X, SHIRT, ...out(axis(bt, 3.5), [[at(bt, 4, a0, 0.003), at(bt, lo, (a0 + a1) / 2 + rr(-0.06, 0.06), 0.003), at(bt, 4, a1, 0.003)]]));
  }
  for (const sd of [1, -1]) for (let i = 1; i <= 2; i++) {
    const a = sd * 2.1, tt = i + 1 + rr(0.2, 0.8);
    poly(p, J.X, SHIRT, ...out(axis(bt, tt), [[at(bt, tt - 0.45, a, 0.003), at(bt, tt, a - sd * rr(0.22, 0.34), 0.003), at(bt, tt + 0.45, a, 0.003)]]));
  }
  // The shirt's side seams, a fold in the cloth, and the belly's own fold and navel.
  for (const sd of [1, -1]) run(p, J.X, bt, 1.2, sd * 2.5, 4.8, sd * 2.4, 0.008, TEAR, 2);
  run(p, J.X, bt, 4.3, -1.2, 4.5, 1.2, 0.012, GRIME, 3);
  run(p, J.X, bt, 1.15, -1.0, 1.1, 1.0, 0.018, FOLD, 3);
  blot(p, J.X, bt, 1.5, 0.05, 0.022, 0.02, FOLD, 0.003, 5);
  // Bruises and blood, small and ragged, none the same.
  for (const [tt, a, w, h, c] of [[2.9, -0.5, 0.05, 0.035, VEIN], [1.8, 0.5, 0.035, 0.05, GORE], [2.2, -1.3, 0.06, 0.04, BLOOD], [1.3, -0.4, 0.03, 0.03, GORE], [3.0, 1.2, 0.04, 0.025, VEIN]] as const) blot(p, J.X, bt, tt, a, w, h, c, 0.0025, 5);
  // The splits: the skin torn open in long rents, dark lips round the glow.
  // Three long jagged splits, a wide dark lip round the glow, veins running off them.
  for (const [tt, a, w, h, v] of [[2.4, 0.15, 0.12, 0.36, 3], [1.6, -0.85, 0.1, 0.28, 2], [2.8, 1.0, 0.085, 0.26, 2]] as const) {
    split(p, J.X, bt, tt, a, w, h, GLOW, GORE, 6);
    for (let q = 0; q < v; q++) run(p, J.X, bt, tt + rr(-0.8, 0.8), a + rr(-0.4, 0.4), tt + rr(-1.6, 1.6), a + rr(-1.0, 1.0), 0.012, VEIN, 2);
  }
  // A boil about to go.
  for (const [tt, a, r] of [[3.0, -0.4, 0.032]] as const) {
    const c = at(bt, tt, a, r * 0.3), n0 = nrm(sub(c, bt.c[Math.floor(tt)]));
    const bl = tube([{ c, rx: r, rz: r }, { c: add(c, mul(n0, r * 0.7)), rx: r * 0.6, rz: r * 0.6 }], 5, [0, 1, 0]);
    skin(p, J.X, bl, () => BOIL);
    cap(p, J.X, bl, 1, GLOW, r * 0.3);
  }
  // The far model's belly.
  limb(p, J.X, [C[0], C[1] - 0.18, 0], [C[0], C[1] + 0.18, 0], 0.19, 0.15, [GLOW, SKIN, SHIRT, SHIRT, SKIN], 5, 1, 1.05);
  // The shirt's torn fronts hanging either side of the belly.
  for (const s of [1, -1]) {
    reseed(60 + s);
    const fl = tube([
      { c: [0.11, 1.0, 0.16 * s], rx: 0.012, rz: 0.06 },
      { c: [0.17, 0.86, 0.23 * s], rx: 0.012, rz: 0.06 },
      { c: [0.15, 0.72, 0.25 * s], rx: 0.012, rz: 0.055 },
    ], 4, [1, 0, 0.6 * s]);
    // The flap's two broad faces; its edges, a centimetre and a half, are under a pixel.
    skin(p, J.CHEST, fl, (_i, q) => (q % 2 ? -1 : SHIRT));
    fringe(p, J.CHEST, fl, 2, 1, 0.02, 0.06, SHIRT, 0.1, 0.005, true);
  }
  neck(p, J.HEAD, [0.03, b.sh[1] - 0.02, 0], [0.06, b.sh[1] + 0.07, 0], 0.05);
  head(p, J.HEAD, 0.03, b.sh[1], { k: 1.02, bald: true, seed: 9, gore: 1 });
  for (const s of [1, -1]) arm(p, s, ...limbs(b, s), { thin: 1.75, sleeve: s > 0 ? 'none' : 'short', curl: 0.5, seed: 19, blots: 1 });
  // It waddles, rolling from foot to foot on legs set wide, the belly swinging after the
  // hips. Lit, it stands up and swells, arms flung wide and the head thrown back.
  return rig(p, {
    [J.CHEST]: { p: [0, b.waist, 0], walk: [0.02, 0.4, 0.17, -0.12], flex: [0, 0, 0.12, 0.04], wind: [0.35, 0, 0, 0], strike: [0.45, 0, 0, 0], die: [-0.6, 0, 0.3, 0], misc: [0.4, 0.3, 0, 0], tilt: [0.06, 0, 0.03, 0.03] },
    [J.X]: { p: C, walk: [0.04, 1.2, 0.1, 0], flex: [0, 0, 0, 0.04], wind: [0, 0, 0, 0.3], strike: [0, 0, 0, 0.14], die: [0, 0, 0, -0.15], misc: [0.1, 0.2, 0, 0] },
    [J.HEAD]: { p: [0.03, b.sh[1] + 0.01, 0], walk: [0.08, 1.2, 0.16, 0.15], flex: [0, 0, 0.1, 0.08], wind: [0.7, 0, 0, 0], strike: [0.4, 0, 0, 0], die: [-0.6, -0.3, 0, 0], misc: [0.5, 0.3, 0, 0], tilt: [0.25, 0.15, 0.12, 0.1] },
    [J.UARM_L]: { p: b.sh, walk: [0.3, Math.PI + 0.5, -0.12, 0.15], flex: [0, 0, 0, 0.06], wind: [0.3, -1.4, 0, 0], strike: [0.2, -1.6, 0, 0], die: [-0.3, -0.7, 0, 0], misc: [-0.3, 0.9, 1, 1], tilt: [-0.25, 0, 0.04, 0] },
    [J.FARM_L]: { p: b.el, walk: [0.25, Math.PI + 1.3, 0, 0.5], wind: [0.55, 0, 0, 0], strike: [0.1, 0, 0, 0], die: [0.4, 0, 0, 0], misc: [0, 1.4, 1, 1] },
    [J.THIGH_L]: { p: [0, b.hip, b.hz], walk: [0.42, 0, 0.1, 0.05], wind: [0.1, 0, 0, 0], die: [0.6, 0, -0.1, 0], misc: [0, 0.6, 1, 2] },
    [J.SHIN_L]: { p: [0.01, b.knee, b.hz * 1.05], walk: [0, 0, 0, -0.1], flex: [-0.9, Math.PI / 2, 0, 0], wind: [-0.2, 0, 0, 0], die: [-1.45, 0, 0, 0], misc: [0, 0.4, 1, 2] },
  }, { stride: 1.1, bob: 0.05, drop: 0.28, turn: 12, flinch: 1.1, scale: SURVIVOR, edge: 0.36, lie: 0.2 });
}
