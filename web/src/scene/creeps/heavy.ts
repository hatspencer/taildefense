import * as THREE from 'three/webgpu';
import { HAIR, PANTS, SHIRT, SKIN, mirror, rig, type CreepRig, type JointDef } from '../creepModels';
import { PAL, blend, darker, lighter } from '../palette';
import { J, rp, type RigPart } from '../rig';

// The heavy and the special dead: the brute, the mauler, the hound, the spitter and the
// hurler. They are built the way the common dead are (creeps/common.ts), so all the dead read
// as one family: in the survivors' units (an ordinary man 1.33 tall, seven heads, his hips at
// 0.68 and his shoulders at 1.08), limbs and trunks as tapered prisms between joint points,
// stains, bands and blotches as plates lying on their faces. The stoop, the reach and the hang
// of the arms are the joints' rest angles, so the animation moves the pose they are drawn in.
// Facing +x, standing on y = 0, the joints named L on the +z side.
//
// The detail is drawn for the game's closest zoom, where a man is about 100 pixels tall and a
// pixel is about 0.013 of these units: a finger is a pixel or two across, a tooth a pixel, a
// seam or a frayed thread one. So: faces with a brow, sunk sockets, a nose, ears, a jaw apart
// from the skull and teeth in it; hands of separate fingers with dark nails; muscle and tendon
// as prisms proud of the limb, so the light finds them; wounds as a torn pale rim, the red,
// and a dark middle; cloth that ends in ragged tongues rather than a straight cut.
//
// The far model keeps the parts at least a tenth of the figure's height across (farParts):
// the limbs, the trunk, the head and the hat; every detail is smaller than that and drops out,
// and long thin details (seams, bands) are drawn in short pieces so they drop out too.
const UNIT = 1.8 / 1.33; // a man is built 1.33 of these units tall, and a survivor is 1.8 in the world

// Fixed colours, from the picture's palette. Everything painted in SHIRT, PANTS, SKIN or HAIR
// takes the instance's own; the instance colour cannot be shaded, so a crease or a hollow in
// it is a fixed dark (SHADE, a dirty olive-brown that reads as shadow on any of them).
const BOOT = PAL.leather, SOLE = PAL.leatherDark, BLOOD = PAL.blood, GORE = blend(PAL.blood, PAL.bloodFresh, 0.45), CLOT = PAL.bloodDark;
const MOUTH = 0x160806, SOCKET = 0x150d09, EYE = 0xb8b08a, NAIL = 0x3e3424, BONE = PAL.bone;
const RAW = blend(PAL.deadSkinPale, GORE, 0.5), GRIME = blend(PAL.dirtDark, PAL.inkWarm, 0.3), DUST = blend(PAL.mud, PAL.dirt, 0.6);
const SHADE = blend(PAL.deadSkinDark, PAL.inkWarm, 0.45), RIM = blend(PAL.deadSkinPale, GORE, 0.3);
const FRAY = blend(PAL.shirtWhite, PAL.denimLight, 0.35), CREASE = blend(PAL.inkWarm, PAL.dirtDark, 0.5);
const TEETH = blend(PAL.bone, PAL.khaki, 0.3), GUM = blend(PAL.bloodFresh, PAL.purple, 0.25);
const BUCKLE = PAL.steelLit, LACE = blend(PAL.canvasLight, PAL.dirt, 0.3);

type P3 = [number, number, number];
type V4 = [number, number, number, number];
type Vec = THREE.Vector3;

const UP = new THREE.Vector3(0, 1, 0), OUT = new THREE.Vector3(0, 0, 1);
const side = (s: number, l: number, r: number) => (s > 0 ? l : r);
const V = (a: P3) => new THREE.Vector3(a[0], a[1], a[2]);
const arr = (q: Vec): P3 => [q.x, q.y, q.z];

// A small fixed sequence of pseudo-random numbers, so a ragged edge is the same every build.
function rng(seed: number): () => number {
  let s = (seed * 9301 + 49297) % 233280;
  return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
}

// The frame of a limb from a to b: its local y runs along it.
function frame(a: P3, b: P3): THREE.Matrix4 {
  const A = V(a), B = V(b);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, B.clone().sub(A).normalize());
  return new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
}
const len = (a: P3, b: P3) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
const lerp3 = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function geoOf(v: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return g;
}
// What the far model keeps. farParts keeps every part at least a tenth of the figure's height
// across; the parts built inside big() are the figure's masses (trunk, limbs, a coarse head,
// the hat's crown), and done() breaks every other part into pieces smaller than that, so the
// far model is the masses and nothing else, whatever the near one carries. Breaking a part up
// draws the same triangles (a long one halved into two in its own plane): the near model
// looks the same.
const PRIME = new WeakSet<RigPart>();
let priming = false;
function put(p: RigPart[], j: number, geo: THREE.BufferGeometry, color: number): void {
  const q = rp(j, { geo, color });
  if (priming) PRIME.add(q);
  p.push(q);
}
function big<T>(f: () => T): T {
  const was = priming;
  priming = true;
  try { return f(); } finally { priming = was; }
}
function done(p: RigPart[]): RigPart[] {
  const all = new THREE.Box3(), b = new THREE.Box3(), t = new THREE.Box3(), s = new THREE.Vector3();
  for (const x of p) all.union(b.setFromBufferAttribute(x.geo.getAttribute('position') as THREE.BufferAttribute));
  farMottle = false; jagAll = false;
  const lim = (all.max.y - all.min.y) * 0.1 * 0.9, out: RigPart[] = [];
  blobs = 1;
  for (const x of p) {
    if (PRIME.has(x)) { out.push(x); continue; }
    const g = x.geo.index ? x.geo.toNonIndexed() : x.geo, a = g.getAttribute('position') as THREE.BufferAttribute;
    let cur: number[] = [];
    b.makeEmpty();
    const flush = () => { if (cur.length) out.push(rp(x.j, { geo: geoOf(cur), color: x.color })); cur = []; b.makeEmpty(); };
    // A triangle longer than that is halved across its longest side until it is not.
    const tris: Vec[][] = [];
    for (let i = 0; i < a.count; i += 3) tris.push([0, 1, 2].map((c) => new THREE.Vector3().fromBufferAttribute(a, i + c)));
    while (tris.length) {
      const tr = tris.shift()!;
      t.setFromPoints(tr).getSize(s);
      if (Math.max(s.x, s.y, s.z) >= lim) {
        const l = [0, 1, 2].map((e) => tr[e].distanceToSquared(tr[(e + 1) % 3]));
        const e = l.indexOf(Math.max(...l)), m = tr[e].clone().lerp(tr[(e + 1) % 3], 0.5);
        tris.unshift([tr[e], m, tr[(e + 2) % 3]], [m, tr[(e + 1) % 3], tr[(e + 2) % 3]]);
        continue;
      }
      t.clone().union(b).getSize(s);
      if (cur.length && Math.max(s.x, s.y, s.z) >= lim) flush();
      b.union(t);
      for (const v of tr) cur.push(v.x, v.y, v.z);
    }
    flush();
  }
  return out;
}

// A triangle into v, wound so its face looks along out.
function triOut(v: number[], a: Vec, b: Vec, c: Vec, out: Vec): void {
  const n = b.clone().sub(a).cross(c.clone().sub(a));
  if (n.dot(out) >= 0) v.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  else v.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
}

// An n-sided prism h long up y, radius ra at the bottom and rb at the top, a flat face to +x.
// caps: 1 closes the bottom, 2 the top; an end hidden inside another part is left open, which
// saves n - 2 triangles.
function prism(ra: number, rb: number, h: number, n: number, caps: number): THREE.BufferGeometry {
  const ring = (r: number, y: number) => Array.from({ length: n }, (_, k) => {
    const a = Math.PI / n + (2 * Math.PI * k) / n;
    return [r * Math.cos(a), y, r * Math.sin(a)];
  });
  const lo = ring(ra, -h / 2), hi = ring(rb, h / 2), v: number[] = [];
  for (let k = 0; k < n; k++) {
    const k1 = (k + 1) % n;
    v.push(...lo[k], ...hi[k], ...lo[k1], ...hi[k], ...hi[k1], ...lo[k1]);
  }
  for (let i = 1; i < n - 1; i++) {
    if (caps & 2) v.push(...hi[0], ...hi[i + 1], ...hi[i]);
    if (caps & 1) v.push(...lo[0], ...lo[i], ...lo[i + 1]);
  }
  return geoOf(v);
}

// A tapered prism from a (radius ra) to b (radius rb), its cross-section squashed to fx and fz.
interface Tube { j: number; a: P3; b: P3; ra: number; rb: number; n: number; fx: number; fz: number }
function tube(p: RigPart[], j: number, a: P3, b: P3, ra: number, rb: number, c: number, n = 5, fx = 1, fz = 1, caps = 3): Tube {
  const g = prism(ra, rb, len(a, b), n, caps);
  g.scale(fx, 1, fz);
  g.applyMatrix4(frame(a, b));
  put(p, j, g, c);
  return { j, a, b, ra, rb, n, fx, fz };
}

// The corners of tube T's cross-section t of the way from a to b, grown by grow.
function ring(T: Tube, t: number, grow = 1): Vec[] {
  const H = len(T.a, T.b), m = frame(T.a, T.b), r = (T.ra + (T.rb - T.ra) * t) * grow, y = -H / 2 + H * t;
  return Array.from({ length: T.n }, (_, k) => {
    const a = Math.PI / T.n + (2 * Math.PI * k) / T.n;
    return new THREE.Vector3(r * Math.cos(a) * T.fx, y, r * Math.sin(a) * T.fz).applyMatrix4(m);
  });
}
const axisOf = (T: Tube) => V(T.b).sub(V(T.a)).normalize();

// The outward look of face k of T, flattened across the tube.
function faceOut(T: Tube, R: Vec[], k: number, t: number): Vec {
  const c = V(lerp3(T.a, T.b, t)), ax = axisOf(T);
  const o = R[k].clone().add(R[(k + 1) % T.n]).multiplyScalar(0.5).sub(c);
  return o.addScaledVector(ax, -o.dot(ax)).normalize();
}

// A band round tube T from t0 to t1, standing grow proud of it: a cuff, a belt, a stripe. keep
// picks the faces by their outward look; the others are left bare.
function band(p: RigPart[], T: Tube, t0: number, t1: number, col: number, grow = 1.04, keep?: (o: Vec) => boolean): void {
  const A = ring(T, t0, grow), B = ring(T, t1, grow), v: number[] = [];
  for (let k = 0; k < T.n; k++) {
    const k1 = (k + 1) % T.n, o = faceOut(T, A, k, (t0 + t1) / 2);
    if (keep && !keep(o)) continue;
    triOut(v, A[k], A[k1], B[k1], o);
    triOut(v, A[k], B[k1], B[k], o);
  }
  if (v.length) put(p, T.j, geoOf(v), col);
}

// Whole facets of tube T coloured in patches, n of them, cycling through cols: the blotched
// skin, the soaked and grimed cloth that read at game zoom where a small stain does not. Each
// patch takes the faces looking within about 55 degrees of a random way round the tube, over
// a random stretch of it, from t0 to t1. far puts them in the far model too.
let farMottle = false;
function mottle(p: RigPart[], T: Tube, n: number, seed: number, cols: number[], o: { t0?: number; t1?: number; far?: boolean; len?: number } = {}): void {
  const r = rng(seed), t0 = o.t0 ?? 0, t1 = o.t1 ?? 1, L = o.len ?? 0.35;
  for (let i = 0; i < n; i++) {
    const a = t0 + r() * Math.max(0, t1 - t0 - L * 0.6), b = Math.min(t1, a + L * (0.6 + r() * 0.8)), ang = r() * Math.PI * 2;
    const d = new THREE.Vector3(Math.cos(ang), (r() - 0.5) * 0.6, Math.sin(ang)).normalize();
    const f = () => band(p, T, a, b, cols[i % cols.length], 1.018 + i * 0.003, (q) => q.dot(d) > 0.4);
    if (o.far ?? farMottle) big(f); else f();
  }
}

// A ragged edge on tube T at t: m torn tongues of cloth to a face, hanging depth (more or less)
// past the end the way dir points (-1 towards a, the hem of a tube drawn up from it). keep picks
// the faces as band's does.
function rag(p: RigPart[], T: Tube, t: number, depth: number, col: number, o: { m?: number; seed?: number; dir?: number; grow?: number; keep?: (o: Vec) => boolean } = {}): void {
  const R = ring(T, t, o.grow ?? 1.0), ax = axisOf(T).multiplyScalar(o.dir ?? -1), r = rng(o.seed ?? 7), m = o.m ?? 2, v: number[] = [];
  for (let k = 0; k < T.n; k++) {
    const A0 = R[k], B0 = R[(k + 1) % T.n], out = faceOut(T, R, k, t);
    if (o.keep && !o.keep(out)) continue;
    for (let i = 0; i < m; i++) {
      const A = A0.clone().lerp(B0, i / m), B = A0.clone().lerp(B0, (i + 1) / m);
      const tip = A.clone().lerp(B, 0.25 + 0.5 * r()).addScaledVector(ax, depth * (0.35 + 0.9 * r())).addScaledVector(out, depth * 0.12);
      triOut(v, A, B, tip, out);
    }
  }
  if (v.length) put(p, T.j, geoOf(v), col);
}

// A flat sheet w by h facing +z: for blood, gore, mange and the like a ragged blob (seven
// corners at uneven reaches round its middle), since a stain or a wound is never a rectangle;
// for cloth, bands and seams the rectangle.
const ORGANIC = new Set<number>([BLOOD, GORE, CLOT, RIM, RAW, GRIME]);
let jagAll = false;
let blobs = 1;
function sheet(w: number, h: number, col: number): THREE.BufferGeometry {
  if (!ORGANIC.has(col) && !jagAll) return new THREE.PlaneGeometry(w, h);
  const r = rng(blobs++), n = 7, v: number[] = [], pts: [number, number][] = [];
  const a0 = r() * Math.PI;
  for (let i = 0; i < n; i++) {
    const a = a0 + (2 * Math.PI * (i + (r() - 0.5) * 0.5)) / n, k = 0.62 + 0.45 * r();
    pts.push([Math.cos(a) * k * w * 0.56, Math.sin(a) * k * h * 0.56]);
  }
  for (let i = 0; i < n; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n]; v.push(0, 0, 0, x0, y0, 0, x1, y1, 0); }
  return geoOf(v);
}

// A plate lying on the face of tube T that looks most along dir: t of the way from a to b, s
// across the face (-0.5 to 0.5 its edges), w long along the tube and h across it.
function onTube(p: RigPart[], T: Tube, dir: P3, t: number, s: number, w: number, h: number, col: number, lift = 0.003, spin = 0): void {
  const H = len(T.a, T.b), m = frame(T.a, T.b), rot = new THREE.Matrix4().extractRotation(m);
  const pt = (r: number, y: number, i: number) => {
    const a = Math.PI / T.n + (2 * Math.PI * i) / T.n;
    return new THREE.Vector3(r * Math.cos(a) * T.fx, y, r * Math.sin(a) * T.fz);
  };
  const want = V(dir).normalize();
  let k = 0, best = -2;
  for (let i = 0; i < T.n; i++) {
    const d = pt(1, 0, i).add(pt(1, 0, i + 1)).normalize().applyMatrix4(rot).dot(want);
    if (d > best) { best = d; k = i; }
  }
  const lo = pt(T.ra, -H / 2, k).lerp(pt(T.ra, -H / 2, k + 1), 0.5 + s);
  const hi = pt(T.rb, H / 2, k).lerp(pt(T.rb, H / 2, k + 1), 0.5 + s);
  const at = lo.clone().lerp(hi, t), along = hi.clone().sub(lo).normalize();
  const across = pt(1, 0, k + 1).sub(pt(1, 0, k)).normalize();
  const nrm = new THREE.Vector3().crossVectors(across, along).normalize();
  if (nrm.dot(new THREE.Vector3(at.x, 0, at.z)) < 0) nrm.negate();
  const up = new THREE.Vector3().crossVectors(nrm, across);
  at.addScaledVector(nrm, lift);
  const g = sheet(h, w, col);
  if (spin) g.rotateZ(spin);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(across, up, nrm).setPosition(at));
  g.applyMatrix4(m);
  put(p, T.j, g, col);
}

// A wound in the face of T: a pale torn rim, the raw red inside it, a dark hole in the middle,
// each a step further out, so it reads as a pit and not a stain.
function wound(p: RigPart[], T: Tube, dir: P3, t: number, s: number, w: number, h: number, spin = 0): void {
  onTube(p, T, dir, t, s, w, h, RIM, 0.003, spin);
  onTube(p, T, dir, t + 0.03, s + 0.05, w * 0.78, h * 0.7, GORE, 0.005, spin + 0.5);
  onTube(p, T, dir, t + 0.05, s + 0.09, w * 0.42, h * 0.36, CLOT, 0.007, spin - 0.4);
}

// A plate w by h, its face along normal n, centred at c.
function plate(p: RigPart[], j: number, c: P3, n: P3, w: number, h: number, col: number, spin = 0): void {
  const g = sheet(w, h, col);
  if (spin) g.rotateZ(spin);
  const q = new THREE.Quaternion().setFromUnitVectors(OUT, V(n).normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(V(c), q, new THREE.Vector3(1, 1, 1)));
  put(p, j, g, col);
}

// A ribbon w wide along the points, its face looking along nrm: a seam, a drip, a strap, a
// scratch. One pixel things, so a flat strip and not a run of boxes.
function strip(p: RigPart[], j: number, pts: P3[], w: number, nrm: P3, col: number): void {
  const n = V(nrm).normalize(), v: number[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = V(pts[i]), b = V(pts[i + 1]), d = b.clone().sub(a).normalize(), x = d.clone().cross(n).normalize().multiplyScalar(w / 2);
    const a0 = a.clone().sub(x), a1 = a.clone().add(x), b0 = b.clone().sub(x), b1 = b.clone().add(x);
    triOut(v, a0, a1, b1, n);
    triOut(v, a0, b1, b0, n);
  }
  put(p, j, geoOf(v), col);
}

// A box w by h by d, without the faces named in drop (+x -x +y -y +z -z), which lie against
// another part or the ground.
function cube(w: number, h: number, d: number, drop = ''): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (!drop) return g;
  const names = ['+x', '-x', '+y', '-y', '+z', '-z'], idx = g.index!, keep: number[] = [];
  g.groups.forEach((gr, i) => {
    if (drop.includes(names[i])) return;
    for (let q = gr.start; q < gr.start + gr.count; q++) keep.push(idx.getX(q));
  });
  g.setIndex(keep); g.clearGroups();
  return g;
}
// A box at (x, y, z), turned by rz forward, rx out, ry round.
function bx(p: RigPart[], j: number, w: number, h: number, d: number, c: number, x: number, y: number, z = 0, rz = 0, rx = 0, ry = 0, drop = ''): void {
  const g = cube(w, h, d, drop);
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
  put(p, j, g, c);
}
// A box on axes ax, ay, az (w, h, d along them) centred at c.
function bb(p: RigPart[], j: number, c: Vec, ax: Vec, ay: Vec, az: Vec, w: number, h: number, d: number, col: number, drop = ''): void {
  const g = cube(w, h, d, drop);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(ax, ay, az).setPosition(c));
  put(p, j, g, col);
}
// A low-poly ball at c, squashed by s.
function ball(p: RigPart[], j: number, r: number, c: P3, s: P3, col: number, ws = 5, hs = 4): void {
  const g = new THREE.SphereGeometry(r, ws, hs);
  g.scale(...s);
  g.translate(...c);
  put(p, j, g, col);
}
// The back half of a ball (the side towards -x), its front half buried in the trunk.
function backBall(p: RigPart[], j: number, c: P3, s: P3, col: number, ws = 4, hs = 4): void {
  const g = new THREE.SphereGeometry(1, ws, hs, -Math.PI / 2, Math.PI);
  g.scale(...s);
  g.translate(...c);
  put(p, j, g, col);
}
// A plate on the ball at c with radii s (the ball's r times its squash), where dir meets it.
function onBall(p: RigPart[], j: number, c: P3, s: P3, dir: P3, w: number, h: number, col: number, spin = 0, lift = 0.002): void {
  const d = V(dir).normalize();
  const k = 1 / Math.hypot(d.x / s[0], d.y / s[1], d.z / s[2]);
  const at = V(c).addScaledVector(d, k), n = new THREE.Vector3(d.x / (s[0] * s[0]), d.y / (s[1] * s[1]), d.z / (s[2] * s[2])).normalize();
  at.addScaledVector(n, lift);
  plate(p, j, arr(at), arr(n), w, h, col, spin);
}

// A hand at wrist w on the forearm from e: a palm, four fingers and a thumb, each finger two
// joints and a dark nail, curled towards the palm by curl (0 straight out, 1.5 a fist). palm
// is the way the palm looks (it is kept square to the forearm), thumb the side the thumb is
// on, bend turns the hand at the wrist towards the palm. Returns where the closed fingers
// meet, to put a held thing in.
interface HandO { k?: number; curl?: number; spread?: number; bend?: number; col?: number; nail?: number; palm?: P3; thumb?: P3; long?: number; claw?: number; knuckle?: number }
function hand(p: RigPart[], j: number, e: P3, w: P3, o: HandO = {}): Vec {
  const k = o.k ?? 1, col = o.col ?? SKIN, curl = o.curl ?? 0.7, spread = o.spread ?? 0.3, long = o.long ?? 1;
  let f = V(w).sub(V(e)).normalize();
  let n = V(o.palm ?? [0, 0, -1]);
  n.addScaledVector(f, -n.dot(f)).normalize();
  if (o.bend) {
    const c = Math.cos(o.bend), s = Math.sin(o.bend), f2 = f.clone().multiplyScalar(c).addScaledVector(n, s);
    n = n.clone().multiplyScalar(c).addScaledVector(f, -s);
    f = f2;
  }
  const a = f.clone().cross(n).normalize(), ts = a.dot(V(o.thumb ?? [1, 0, 0])) >= 0 ? 1 : -1;
  const W = V(w), pl = 0.066 * k, pw = 0.072 * k, pt = 0.03 * k;
  // The palm, its back a little proud at the knuckles.
  bb(p, j, W.clone().addScaledVector(f, pl * 0.45), a, f, n, pw, pl, pt, col, '-y');
  bb(p, j, W.clone().addScaledVector(f, pl * 0.82).addScaledVector(n, -pt * 0.42), a, f, n, pw * 1.02, pl * 0.22, pt * 0.35, o.knuckle ?? col, '-y+y');
  // The back of the hand as blotched as the forearm, so the hand is not a clean pale box.
  if (col === SKIN) {
    plate(p, j, arr(W.clone().addScaledVector(f, pl * 0.4).addScaledVector(n, -pt * 0.5 - 0.002)), arr(n.clone().negate()), pw * 0.85, pl * 0.7, RAW, 0.6);
    plate(p, j, arr(W.clone().addScaledVector(f, pl * 0.55).addScaledVector(a, pw * 0.15).addScaledVector(n, -pt * 0.5 - 0.004)), arr(n.clone().negate()), pw * 0.5, pl * 0.45, CLOT, -0.4);
  }
  const digit = (base: Vec, d0: Vec, L: number, r: number, c: number) => {
    // Two joints, the second curled twice as far, then the nail curled on again.
    const n0 = n.clone().addScaledVector(d0, -n.dot(d0)).normalize();
    const turn = (d: Vec, by: number) => d.clone().multiplyScalar(Math.cos(by)).addScaledVector(n0, Math.sin(by)).normalize();
    const m1 = base.clone().addScaledVector(d0, L * 0.5);
    const d1 = turn(d0, c), m2 = m1.clone().addScaledVector(d1, L * 0.42);
    const d2 = turn(d0, c * 1.9), m3 = m2.clone().addScaledVector(d2, L * 0.2 * (o.claw ?? 1));
    tube(p, j, arr(base.clone().addScaledVector(d0, -r * 0.5)), arr(m1), r, r * 0.92, col, 4, 1, 1, 0);
    tube(p, j, arr(m1.clone().addScaledVector(d1, -r * 0.4)), arr(m2), r * 0.9, r * 0.78, col, 4, 1, 1, 0);
    tube(p, j, arr(m2.clone().addScaledVector(d2, -r * 0.3)), arr(m3), r * 0.75, r * 0.2, o.nail ?? NAIL, 3, 1, 1, 0);
    return m2;
  };
  const lens = [0.92, 1, 0.95, 0.78];
  let grip = W.clone();
  for (let i = 0; i < 4; i++) {
    const off = (1.5 - i) * 0.0178 * k * ts;
    const base = W.clone().addScaledVector(f, pl * 0.9).addScaledVector(a, off);
    const d0 = f.clone().addScaledVector(a, (off / (0.03 * k)) * spread).normalize();
    const tip = digit(base, d0, 0.064 * k * lens[i] * long, 0.0082 * k, curl);
    if (i === 1) grip = tip.clone().lerp(base, 0.5);
  }
  // The thumb from the heel of the palm, across towards the fingers.
  const tb = W.clone().addScaledVector(f, pl * 0.3).addScaledVector(a, ts * pw * 0.46);
  digit(tb, f.clone().multiplyScalar(0.6).addScaledVector(a, ts * 0.5).addScaledVector(n, 0.5).normalize(), 0.05 * k * long, 0.0095 * k, curl * 0.7);
  return grip;
}

// A dead head on joint j, the neck's foot at (x, y), k times a man's: a round skull, the face
// a block in front of it with the cheeks sunk, a brow over dark sockets and pale eyes, a nose,
// ears, the jaw apart from the skull and hanging (jaw more of it) on two rows of teeth, hair,
// stubble or a bald blotched scalp. snarl knits the brow, bares the gums and wrinkles the nose.
interface HeadO { far?: [number, number]; bald?: boolean; jaw?: number; neck?: boolean; snarl?: boolean; tache?: boolean; stubble?: boolean; torn?: boolean; skin?: number }
function head(p: RigPart[], j: number, x: number, y: number, k = 1, o: HeadO = {}): { cy: number; hx: number; top: number } {
  const jaw = (o.jaw ?? 0) * k, sk = o.skin ?? SKIN;
  if (o.neck !== false) big(() => tube(p, j, [x - 0.012 * k, y - 0.02 * k, 0], [x + 0.004 * k, y + 0.09 * k, 0], 0.034 * k, 0.03 * k, sk, 5, 1, 1, 0));
  const cy = y + 0.135 * k, hx = x + 0.012 * k, F = hx + 0.067 * k;
  // The skull, round, and the face's block before it.
  const sc: P3 = [hx - 0.008 * k, cy + 0.022 * k, 0], ss: P3 = [0.076 * k, 0.078 * k, 0.067 * k];
  big(() => ball(p, j, 1, sc, ss, sk, ...(o.far ?? [6, 4])));
  bx(p, j, 0.05 * k, 0.07 * k, 0.098 * k, sk, hx + 0.042 * k, cy - 0.01 * k, 0, 0, 0, 0, '-x');
  // Cheeks sunk under the cheekbones, the temples hollow.
  for (const s of [1, -1]) {
    plate(p, j, [hx + 0.047 * k, cy - 0.028 * k, 0.0495 * k * s], [0.2, 0, s], 0.034 * k, 0.026 * k, SHADE, 0.3 * s);
    onBall(p, j, sc, ss, [0.55, 0.2, 0.8 * s], 0.026 * k, 0.03 * k, SHADE);
  }
  // The brow, knitted down to the nose in a snarl, the sockets dark under it, the eyes milky.
  if (o.snarl) {
    for (const s of [1, -1]) bx(p, j, 0.03 * k, 0.019 * k, 0.056 * k, sk, F - 0.002 * k, cy + 0.029 * k, 0.026 * k * s, 0, -0.3 * s, 0, '-x');
  } else {
    bx(p, j, 0.028 * k, 0.02 * k, 0.104 * k, sk, F - 0.003 * k, cy + 0.032 * k, 0, 0, 0, 0, '-x');
  }
  for (const s of [1, -1]) {
    plate(p, j, [F + 0.0006, cy + 0.012 * k, 0.026 * k * s], [1, 0, 0], 0.032 * k, 0.022 * k, SOCKET);
    plate(p, j, [F + 0.0014, cy + 0.011 * k, 0.029 * k * s], [1, 0, 0], 0.012 * k, 0.009 * k, EYE);
  }
  // The nose, a wedge proud of the face; in a snarl, wrinkled across.
  bx(p, j, 0.024 * k, 0.036 * k, 0.021 * k, sk, F + 0.006 * k, cy - 0.006 * k, 0, -0.18, 0, 0, '-x');
  plate(p, j, [F + 0.0185 * k, cy - 0.022 * k, 0], [1, -0.6, 0], 0.016 * k, 0.006 * k, SOCKET);
  if (o.snarl) for (const s of [1, -1]) plate(p, j, [F + 0.011 * k, cy + 0.004 * k, 0.011 * k * s], [1, 0, 0.6 * s], 0.012 * k, 0.003 * k, SHADE, 0.5 * s);
  // Ears, one of them torn.
  for (const s of [1, -1]) {
    bx(p, j, 0.024 * k, 0.034 * k, 0.014 * k, sk, hx - 0.004 * k, cy + 0.004 * k, 0.066 * k * s, 0.15, 0, 0, s > 0 ? '-z' : '+z');
    if (o.torn && s < 0) plate(p, j, [hx - 0.004 * k, cy + 0.012 * k, -0.0735 * k], [0, 0, -1], 0.024 * k, 0.018 * k, GORE);
  }
  // The mouth: the upper teeth under a lip gone ragged, the gums bared in a snarl; the jaw
  // hanging on its own, the lower teeth in it, the chin bloody.
  const mo = cy - 0.04 * k;
  plate(p, j, [F + 0.0005, mo - jaw / 2, 0], [1, 0, 0], 0.05 * k, 0.022 * k + jaw, MOUTH);
  if (o.snarl) plate(p, j, [F + 0.001, mo + 0.007 * k, 0], [1, 0, 0], 0.046 * k, 0.008 * k, GUM);
  plate(p, j, [F + 0.0015, mo + 0.003 * k, 0], [1, 0, 0], 0.04 * k, 0.008 * k, TEETH);
  for (const z of [-0.009, 0.006, 0.016]) plate(p, j, [F + 0.002, mo + 0.0005 * k, z * k], [1, 0, 0], 0.003 * k, 0.005 * k, MOUTH);
  const jy = cy - 0.066 * k - jaw;
  bx(p, j, 0.07 * k, 0.03 * k, 0.086 * k, sk, hx + 0.03 * k, jy, 0, -0.12, 0, 0, '-y');
  const jf = hx + 0.03 * k + 0.0355 * k;
  plate(p, j, [jf + 0.002, jy + 0.019 * k, 0], [1, 0.1, 0], 0.036 * k, 0.007 * k, TEETH);
  plate(p, j, [jf + 0.003, jy + 0.0195 * k, 0.004 * k], [1, 0.1, 0], 0.003 * k, 0.007 * k, MOUTH);
  plate(p, j, [jf + 0.0025, jy + 0.004 * k, -0.01 * k], [1, -0.2, 0], 0.03 * k, 0.018 * k, GORE);
  plate(p, j, [jf + 0.003, jy - 0.004 * k, -0.016 * k], [1, -0.3, 0], 0.012 * k, 0.02 * k, BLOOD);
  if (o.stubble !== false) for (const s of [1, -1]) plate(p, j, [hx + 0.032 * k, jy + 0.002 * k, 0.0436 * k * s], [0, 0, s], 0.06 * k, 0.026 * k, HAIR, 0.12 * s);
  if (o.tache) {
    bx(p, j, 0.014 * k, 0.012 * k, 0.05 * k, HAIR, F + 0.006 * k, mo + 0.013 * k, 0, 0, 0, 0, '-x');
    for (const s of [1, -1]) bx(p, j, 0.012 * k, 0.022 * k, 0.01 * k, HAIR, F + 0.005 * k, mo + 0.002 * k, 0.026 * k * s, 0, 0, 0, '-x');
  }
  // Hair: a matted cap over the crown and back, a lock over the brow; or the bare scalp,
  // blotched and split.
  if (!o.bald) {
    const g = new THREE.SphereGeometry(1, 7, 3, 0, Math.PI * 2, 0, Math.PI * 0.5);
    g.scale(ss[0] * 1.07, ss[1] * 1.08, ss[2] * 1.08);
    g.rotateZ(0.42);
    g.translate(sc[0] - 0.004 * k, sc[1] + 0.004 * k, 0);
    put(p, j, g, HAIR);
    bx(p, j, 0.035 * k, 0.03 * k, 0.04 * k, HAIR, hx + 0.04 * k, cy + 0.076 * k, 0.02 * k, -0.5, 0, 0.3, '-y');
    bx(p, j, 0.03 * k, 0.04 * k, 0.03 * k, HAIR, hx + 0.012 * k, cy + 0.06 * k, -0.05 * k, -0.3, 0.4, 0, '-y');
  } else {
    onBall(p, j, sc, ss, [0.2, 1, 0.3], 0.05 * k, 0.04 * k, BLOOD, 0.4);
    onBall(p, j, sc, ss, [-0.6, 0.7, -0.4], 0.04 * k, 0.05 * k, CLOT, -0.3);
    onBall(p, j, sc, ss, [-0.2, 0.9, 0.1], 0.04 * k, 0.008 * k, GORE, 1.1);
  }
  onBall(p, j, sc, ss, [-0.2, -0.2, 1], 0.04 * k, 0.035 * k, BLOOD, 0.3);
  return { cy, hx, top: sc[1] + ss[1] };
}

// The skeleton's rest points.
interface Body {
  hip: number; knee: number; hz: number;        // hip and knee heights, the hips' half width
  sh: P3; el: P3; wr: P3;                       // the left shoulder, elbow and wrist
  waist: number;                                // the chest joint's height
}
// An ordinary man: the walker's frame.
const MAN: Body = { hip: 0.68, knee: 0.37, hz: 0.08, sh: [0, 1.08, 0.18], el: [0, 0.85, 0.19], wr: [0, 0.65, 0.195], waist: 0.74 };
const mir = (v: P3, s: number): P3 => [v[0], v[1], v[2] * s];

// A work boot on shin joint j at the ankle (x, z), k its size: the shaft, the foot, a scuffed
// toe cap, the welt and the sole and heel under it, laces up the front.
function boot(p: RigPart[], j: number, z: number, k: number, c: number): void {
  const toe = lighter(c, 0.12);
  bx(p, j, 0.088 * k, 0.075 * k, 0.076 * k, c, -0.012, 0.058 * k, z, 0, 0, 0, '-y');
  bx(p, j, 0.1 * k, 0.046 * k, 0.074 * k, c, 0.03 * k, 0.034 * k, z, 0, 0, 0, '-y-x');
  bx(p, j, 0.042 * k, 0.04 * k, 0.07 * k, toe, 0.088 * k, 0.03 * k, z, -0.12, 0, 0, '-y-x');
  bx(p, j, 0.146 * k, 0.018 * k, 0.082 * k, SOLE, 0.034 * k, 0.009 * k, z, 0, 0, 0, '-y');
  // The welt, a pale line round the top of the sole.
  for (const s of [1, -1]) plate(p, j, [0.04 * k, 0.019 * k, z + 0.0412 * k * s], [0, 0, s], 0.11 * k, 0.004 * k, LACE);
  plate(p, j, [0.107 * k, 0.019 * k, z], [1, 0, 0], 0.08 * k, 0.004 * k, LACE);
  // The tongue and its laces.
  for (let i = 0; i < 3; i++) {
    const y = 0.055 * k + i * 0.018 * k, x = 0.033 * k - i * 0.004 * k;
    plate(p, j, [x, y, z], [1, 0.5, 0], 0.04 * k, 0.005 * k, LACE, 0.35);
    plate(p, j, [x, y, z], [1, 0.5, 0], 0.04 * k, 0.005 * k, LACE, -0.35);
  }
}

// Both legs: trousers to a work boot, thick times a man's. The left knee is
// torn through to the dead skin, the threads frayed pale round the hole; the right is soaked.
// A seam down the outside, a cargo pocket with its flap on the thigh, the hem bunched over the
// boot and frayed, stains.
interface LegO { boot?: number; foot?: number; tear?: boolean; cargo?: boolean; splay?: number }
function legs(p: RigPart[], b: Body, thick: number, o: LegO = {}): void {
  const k = o.foot ?? 1, sp = o.splay ?? 1.1;
  for (const s of [1, -1]) {
    const z = b.hz * s, th = side(s, J.THIGH_L, J.THIGH_R), sn = side(s, J.SHIN_L, J.SHIN_R);
    const knee: P3 = [0.01, b.knee, z * 1.05], ankle: P3 = [-0.01, 0.05, z * sp];
    const T = big(() => tube(p, th, [0, b.hip + 0.04, z], knee, 0.07 * thick, 0.056 * thick, PANTS, 6, 1, 1, 0));
    // The seam down the outside, in pieces short enough to leave the far model.
    for (const t of [0.12, 0.5, 0.88]) onTube(p, T, [0, 0, s], t, 0.1 * s, 0.11, 0.006, CREASE);
    if (o.cargo) {
      const pz = (b.hz + 0.07 * thick) * s;
      bx(p, th, 0.075 * thick, 0.085, 0.026, PANTS, 0.01, b.knee + 0.17, pz, 0, 0, 0, s > 0 ? '-z' : '+z');
      plate(p, th, [0.01, b.knee + 0.205, pz + 0.0135 * s], [0, 0.3, s], 0.078 * thick, 0.026, CREASE);
      plate(p, th, [0.01, b.knee + 0.2, pz + 0.0145 * s], [0, 0.3, s], 0.074 * thick, 0.018, PANTS);
    }
    // The knee: torn open on the left, the hole's edge frayed; soaked dark on the right.
    if (s > 0 && o.tear !== false) {
      onTube(p, T, [1, 0, 0.2], 0.88, 0, 0.075 * thick, 0.062 * thick, FRAY, 0.003, 0.3);
      onTube(p, T, [1, 0, 0.2], 0.88, 0, 0.06 * thick, 0.05 * thick, SKIN, 0.005, 0.3);
      onTube(p, T, [1, 0, 0.2], 0.87, 0.05, 0.035 * thick, 0.03 * thick, GORE, 0.007, 0.5);
      onTube(p, T, [1, 0, 0.2], 0.86, 0.06, 0.015 * thick, 0.014 * thick, CLOT, 0.009);
    } else {
      onTube(p, T, [1, 0, 0], 0.86, 0, 0.08 * thick, 0.06 * thick, CLOT, 0.004, 0.4);
      onTube(p, T, [1, 0, 0], 0.84, 0.1, 0.05 * thick, 0.04 * thick, BLOOD, 0.006, -0.3);
    }
    onTube(p, T, [0.3, 0, s], 0.4, 0, 0.09, 0.045, CLOT, 0.003, 0.4);
    mottle(p, T, 3, s > 0 ? 21 : 34, [GRIME, CLOT, BLOOD], { t1: 0.8 });
    const S = big(() => tube(p, sn, knee, ankle, 0.055 * thick, 0.05 * thick, PANTS, 6, 1, 1, 0));
    onTube(p, S, [0, 0, s], 0.5, 0.1 * s, 0.12, 0.006, CREASE);
    onTube(p, S, [0.4, 0, s], 0.6, 0, 0.07, 0.035, BLOOD, 0.003, 0.3);
    onTube(p, S, [1, 0, -0.3 * s], 0.3, 0, 0.04, 0.03, CLOT, 0.003);
    mottle(p, S, 2, s > 0 ? 5 : 8, [GRIME, BLOOD], { t1: 0.6 });
    // Dust and mud up the shin from the boot.
    band(p, S, 0.72, 1, DUST, 1.03, (q) => q.x > -0.6);
    boot(p, sn, z * sp, k, o.boot ?? BOOT);
    // The hem bunched over the boot, frayed.
    const Hm = tube(p, sn, [-0.012, 0.075 * k, z * sp], [-0.01, 0.12 * k, z * sp], 0.064 * thick, 0.058 * thick, PANTS, 6, 1, 1, 0);
    rag(p, Hm, 0, 0.022, PANTS, { m: 2, seed: s > 0 ? 3 : 11, grow: 1.0 });
    band(p, Hm, 0.4, 0.55, CREASE, 1.03, (q) => q.x > -0.3);
  }
}

// The pelvis in the trousers, the belt round it with its loops and buckle, the fly.
function pelvis(p: RigPart[], b: Body, r: number, depth = 0.66, belt = true): Tube {
  const T = big(() => tube(p, -1, [0, b.hip - 0.06, 0], [0, b.waist + 0.02, 0], r, r * 1.02, PANTS, 6, depth, 1, 0));
  onTube(p, T, [1, 0, 0], 0.35, 0, 0.09, 0.008, CREASE);
  if (!belt) return T;
  band(p, T, 0.74, 0.9, PAL.leatherDark, 1.05);
  bx(p, -1, 0.012, 0.034, 0.042, BUCKLE, r * depth * 1.05 + 0.006, b.hip - 0.06 + (b.waist + 0.08 - b.hip) * 0.82, 0, 0, 0, 0, '-x');
  for (const d of [[1, 0, 1], [1, 0, -1], [-1, 0, 0.6], [-1, 0, -0.6]] as P3[]) onTube(p, T, d, 0.82, 0.3, 0.05, 0.012, PANTS, 0.012);
  return T;
}

// One arm from shoulder to hand. The upper arm and forearm bare (u, f their radii at each end),
// a muscle down the forearm and the tendons at the wrist standing out of it; a sleeve over the
// upper arm down to cut of its length (0 none, 1 the elbow, 2 the wrist), its end torn ragged,
// or rolled (roll its colour). The forearm wounded and blotched, unless clean.
interface ArmO { sleeve?: number; cut?: number; roll?: number; hand?: HandO; clean?: boolean; skin?: number; seed?: number }
function arm(p: RigPart[], s: number, sh: P3, el: P3, wr: P3, u: [number, number], f: [number, number], o: ArmO = {}): { U: Tube; F: Tube; grip: Vec } {
  const uj = side(s, J.UARM_L, J.UARM_R), fj = side(s, J.FARM_L, J.FARM_R), cut = o.cut ?? 0, c = o.sleeve ?? SHIRT, sk = o.skin ?? SKIN;
  const U = big(() => tube(p, uj, sh, el, u[0], u[1], cut >= 1 ? c : sk, 6, 1, 1, 0));
  if (cut > 0 && cut < 1) {
    // A short sleeve, wider than the arm, its top rounding over the shoulder, its end torn.
    const end = lerp3(sh, el, cut);
    const Sl = big(() => tube(p, uj, end, [sh[0], sh[1] + 0.045, sh[2] * 0.95], u[0] * 1.22, u[0] * 0.85, c, 6, 1, 1, 2));
    if (o.roll !== undefined) band(p, Sl, 0, 0.3, o.roll, 1.06);
    else rag(p, Sl, 0, u[0] * 0.55, c, { m: 2, seed: (o.seed ?? 1) + (s > 0 ? 0 : 5) });
    onTube(p, Sl, [0.3, 0, s], 0.5, 0, 0.05, 0.03, BLOOD, 0.003, 0.4);
    mottle(p, Sl, 3, (o.seed ?? 1) * 5 + s, [GRIME, BLOOD, CLOT], { len: 0.7, far: false });
  }
  if (cut < 1) {
    // The biceps, a muscle proud of the front of the upper arm.
    tube(p, uj, lerp3(sh, el, Math.max(cut, 0.3) + 0.05), lerp3(el, sh, 0.12), u[0] * 0.7, u[1] * 0.6, sk, 5, 1, 1, 0);
    onTube(p, U, [0.3, 0, s], 0.78, 0, 0.05, 0.035, BLOOD, 0.003, 0.5);
    if (!o.clean) mottle(p, U, 3, (o.seed ?? 1) * 7 + s, [RAW, BLOOD, CLOT], { t0: Math.max(cut, 0) + 0.1, len: 0.4 });
  } else mottle(p, U, 2, (o.seed ?? 1) * 7 + s, [BLOOD, GRIME]);
  const F = big(() => tube(p, fj, el, wr, f[0], f[1], cut >= 2 ? c : sk, 6, 1, 1, 0));
  if (cut < 2) {
    // The forearm's muscle near the elbow, on the thumb side, and the tendons to the wrist.
    const fd = V(wr).sub(V(el)).normalize(), out = new THREE.Vector3(0.7, 0, 0.5 * s);
    out.addScaledVector(fd, -out.dot(fd)).normalize();
    const mA = V(el).addScaledVector(out, f[0] * 0.45), mB = V(lerp3(el, wr, 0.55)).addScaledVector(out, f[1] * 0.35);
    tube(p, fj, arr(mA.clone().addScaledVector(fd, 0.01)), arr(mB), f[0] * 0.62, f[1] * 0.4, sk, 5, 1, 1, 0);
    for (const q of [-0.4, 0.4]) {
      const side_ = new THREE.Vector3().crossVectors(fd, out).normalize();
      const tA = V(lerp3(el, wr, 0.5)).addScaledVector(out, f[1] * 0.75).addScaledVector(side_, q * f[1]);
      const tB = V(lerp3(el, wr, 0.97)).addScaledVector(out, f[1] * 0.85).addScaledVector(side_, q * f[1]);
      tube(p, fj, arr(tA), arr(tB), f[1] * 0.2, f[1] * 0.18, sk, 3, 1, 1, 0);
    }
    if (!o.clean) {
      mottle(p, F, 3, (o.seed ?? 1) * 13 + s, [BLOOD, RAW, CLOT], { len: 0.45 });
      mottle(p, F, 2, (o.seed ?? 1) * 17 + s, [RAW, CLOT], { len: 0.3, far: false });
      // The picture's dead are mottled dark red to the fingers; a bite torn out of the forearm.
      wound(p, F, [1, 0, 0.6 * s], 0.42, 0.05, 0.065, 0.045, 0.4);
      onTube(p, F, [-0.3, 0, -s], 0.65, 0, 0.05, 0.03, CLOT, 0.003, 0.3);
      onTube(p, F, [0.2, 0, s], 0.8, 0.1, 0.04, 0.03, BLOOD, 0.003, -0.4);
      onTube(p, F, [-1, 0, 0.3 * s], 0.25, 0, 0.06, 0.035, BLOOD, 0.003, 0.2);
    }
  }
  const grip = hand(p, fj, el, wr, { col: sk, ...o.hand });
  return { U, F, grip };
}

// The right twin of a left joint with a rest swing of its own.
const restR = (d: JointDef, rest: number): JointDef => {
  const m = mirror(d);
  return { ...m, walk: m.walk ? [m.walk[0], m.walk[1], m.walk[2], rest] as V4 : undefined };
};
// The legs' joints for a body: the hip swings, the knee folds through the swing.
// split stands the left foot that much ahead of the right at rest, its knee bent to match.
function legJoints(b: Body, swing: number, fold: number, o: { rest?: number; knee?: number; split?: number; thigh?: Partial<JointDef>; shin?: Partial<JointDef> } = {}): Partial<Record<number, JointDef>> {
  const rest = o.rest ?? 0.08, knee = o.knee ?? -0.12, split = o.split ?? 0;
  const thigh: JointDef = { p: [0, b.hip, b.hz], walk: [swing, 0, 0, rest + split], wind: [-0.15, 0, 0, 0], strike: [0.3, 0, 0, 0], die: [1.35, 0, 0, 0], misc: [0, 0.5, 1, 2], ...o.thigh };
  const shin: JointDef = { p: [0.01, b.knee, b.hz * 1.05], walk: [0, 0, 0, knee - split], flex: [-fold, Math.PI / 2, 0, 0], strike: [-0.2, 0, 0, 0], die: [-2.1, 0, 0, 0], misc: [0, 0.4, 1, 2], ...o.shin };
  return { [J.THIGH_L]: thigh, [J.SHIN_L]: shin, [J.THIGH_R]: restR(thigh, rest - split * 0.6), [J.SHIN_R]: restR(shin, knee) };
}

// The torn shirt of an ordinary man over chest joint: a belly and a chest, open at the neck on
// a collar, buttoned down a placket, the hem torn into tongues, ripped open over the ribs on
// one side. Returns the two tubes.
function shirt(p: RigPart[], b: Body, c: number, o: { lo?: [number, number]; hi?: [number, number]; long?: number; ribs?: boolean; seed?: number } = {}): { lo: Tube; hi: Tube } {
  const top = b.sh[1] + 0.02, [l0, l1] = o.lo ?? [0.13, 0.135], [h0, h1] = o.hi ?? [0.145, 0.2];
  const lo = big(() => tube(p, J.CHEST, [0, b.waist - 0.07 - (o.long ?? 0), 0], [0, b.waist + 0.14, 0], l0, l1, c, 6, 0.66, 1, 0));
  const hi = big(() => tube(p, J.CHEST, [0, b.waist + 0.12, 0], [0, top, 0], h0, h1, c, 6, 0.6, 1, 2));
  rag(p, lo, 0, 0.05, c, { m: 2, seed: o.seed ?? 5 });
  // Soaked and grimed over a third of it: no clean shirt in the picture.
  for (const z of [0.1, -0.12]) plate(p, J.CHEST, [-0.01, top + 0.003, z], [0, 1, 0], 0.13, 0.11, z > 0 ? GRIME : BLOOD, z * 4);
  mottle(p, lo, 3, (o.seed ?? 5) + 40, [BLOOD, GRIME, CLOT], { len: 0.5 });
  mottle(p, lo, 3, (o.seed ?? 5) + 60, [CLOT, BLOOD, GRIME], { len: 0.5, far: false });
  mottle(p, hi, 5, (o.seed ?? 5) + 50, [BLOOD, CLOT, GRIME], { len: 0.55, far: false });
  // The placket, its buttons, the collar's points; the open neck shows the skin.
  onTube(p, hi, [1, 0, 0], 0.4, 0.04, 0.28, 0.006, CREASE);
  onTube(p, lo, [1, 0, 0], 0.5, 0.04, 0.3, 0.006, CREASE);
  for (const t of [0.2, 0.6]) onTube(p, hi, [1, 0, 0], t, 0.12, 0.008, 0.008, FRAY, 0.004);
  onTube(p, lo, [1, 0, 0], 0.7, 0.12, 0.008, 0.008, FRAY, 0.004);
  onTube(p, hi, [1, 0.3, 0], 0.9, 0, 0.07, 0.055, SKIN, 0.004);
  for (const s of [1, -1]) bx(p, J.CHEST, 0.05, 0.012, 0.045, c, 0.05, top + 0.004, 0.045 * s, -0.35, 0, 0.6 * s, '-y');
  // Torn open over the ribs: the skin, the ribs as pale lines with the dark between them.
  if (o.ribs !== false) {
    onTube(p, lo, [0.5, 0, -1], 0.6, 0, 0.13, 0.08, FRAY, 0.003, 0.15);
    onTube(p, lo, [0.5, 0, -1], 0.6, 0, 0.115, 0.066, SKIN, 0.005, 0.15);
    for (const t of [0.42, 0.6, 0.78]) onTube(p, lo, [0.5, 0, -1], t, 0, 0.007, 0.06, SHADE, 0.007, 0.15);
    wound(p, lo, [0.5, 0, -1], 0.5, 0.18, 0.04, 0.03, 0.2);
  }
  return { lo, hi };
}

// The picture's grabber, as the one that spits: an ordinary man of a survivor's build leaning
// in with both arms out and grasping, in a torn bloodied shirt and dark trousers; the throat
// swollen into a sac under a dropped jaw, veined and blistered, a yellow-green run down the
// shirt from the mouth and strings of it hanging off the chin. It fills its throat, head
// back, and whips the spit out.
export function spitter(): CreepRig {
  const p: RigPart[] = [], b = MAN;
  const BILE = 0x9a9640, BILED = 0x5e6428, SAC = 0x98a050, SACD = 0x5c6830, BLISTER = 0xc0b868;
  ORGANIC.add(BILE).add(BILED);
  legs(p, b, 1, { boot: PAL.leatherDark, cargo: true });
  farMottle = true;
  pelvis(p, b, 0.125);
  const { lo, hi } = shirt(p, b, SHIRT, { seed: 9 });
  // The shirt's top filthy too, so it is not the light spot on him: grime, old blood and bile
  // over the shoulders and down the chest.
  mottle(p, hi, 6, 88, [GRIME, BLOOD, GRIME, CLOT, BLOOD, GRIME], { len: 0.7, far: false });
  // Blood: two hands that grabbed at it (the palm and four fingers), a smear down the side,
  // the back.
  for (const [t, s0, sp] of [[0.45, 0.28, 0.3], [0.3, -0.3, -0.5]] as const) {
    onTube(p, hi, [1, 0, 0], t, s0, 0.045, 0.04, BLOOD, 0.004, sp);
    for (let i = 0; i < 4; i++) onTube(p, hi, [1, 0, 0], t + 0.13 + Math.abs(i - 1.5) * -0.02, s0 + (i - 1.5) * 0.06, 0.05, 0.008, BLOOD, 0.004, sp);
  }
  onTube(p, lo, [1, 0, -0.3], 0.5, 0.3, 0.08, 0.05, GORE, 0.003, 0.3);
  onTube(p, hi, [0, 0, 1], 0.3, 0, 0.1, 0.06, BLOOD, 0.003, -0.2);
  onTube(p, hi, [-1, 0, 0], 0.6, -0.2, 0.08, 0.06, CLOT, 0.003, 0.4);
  // The bile: down the front from the collar to the belt, in runs.
  onTube(p, hi, [1, 0, 0], 0.62, -0.05, 0.17, 0.075, BILE, 0.005);
  onTube(p, hi, [1, 0, 0], 0.2, -0.1, 0.1, 0.03, BILED, 0.005);
  onTube(p, lo, [1, 0, 0], 0.6, -0.12, 0.12, 0.028, BILED, 0.005);
  onTube(p, lo, [1, 0, 0], 0.4, 0.08, 0.1, 0.02, BILE, 0.005);
  // The head thrust out, the jaw slack and dropped, bile running from the mouth.
  const hx = 0.01, hy = b.sh[1] + 0.02;
  const H = head(p, J.HEAD, hx, hy, 1, { jaw: 0.032, torn: true, far: [5, 4] });
  const F = H.hx + 0.067, my = H.cy - 0.072 - 0.032;
  strip(p, J.HEAD, [[F + 0.006, my + 0.01, -0.012], [F + 0.01, my - 0.03, -0.014], [F + 0.004, my - 0.07, -0.01]], 0.01, [1, 0, -0.2], BILE);
  strip(p, J.HEAD, [[F + 0.006, my + 0.012, 0.014], [F + 0.009, my - 0.025, 0.017]], 0.008, [1, 0, 0.2], BILE);
  strip(p, J.HEAD, [[F + 0.006, my + 0.03, 0.022], [F + 0.008, my + 0.0, 0.024], [F + 0.006, my - 0.02, 0.022]], 0.006, [1, 0, 0.3], BILED);
  ball(p, J.HEAD, 0.007, [F + 0.004, my - 0.075, -0.01], [1, 1.4, 1], BILE, 4, 3);
  // The throat: a swollen sac under the jaw on its own joint, so it fills; veined, blistered,
  // the skin stretched pale over it and split where it leaks.
  const sc: P3 = [0.085, hy + 0.045, 0], ss: P3 = [0.086, 0.074, 0.1];
  big(() => ball(p, J.X, 1, sc, ss, SAC, 6, 4));
  for (const [d, sp] of [[[1, 0.1, 0.4], 0.5], [[1, -0.3, -0.35], -0.6], [[0.6, 0.0, 0.9], 1.2], [[0.6, -0.4, -0.8], 0.2], [[1, 0.4, -0.1], 1.4]] as [P3, number][]) onBall(p, J.X, sc, ss, d, 0.006, 0.05, SACD, sp);
  for (const d of [[1, -0.2, 0.15], [0.7, 0.2, -0.7], [0.5, -0.5, 0.75]] as P3[]) ball(p, J.X, 0.011, arr(V(sc).add(V(d).normalize().multiply(V(ss)).multiplyScalar(0.98))), [1, 1, 1], BLISTER, 4, 3);
  onBall(p, J.X, sc, ss, [1, -0.6, -0.1], 0.018, 0.012, GORE, 0.3);
  onBall(p, J.X, sc, ss, [1, -0.7, -0.1], 0.008, 0.03, BILE, 0, 0.004);
  // Both arms out, sleeves torn short, the forearms bare and blotched, the hands drooping off
  // the wrists with the fingers hooked.
  for (const s of [1, -1]) arm(p, s, mir(b.sh, s), mir(b.el, s), [0, 0.65, 0.23 * s], [0.044, 0.036], [0.037, 0.029], { cut: 0.45, seed: 2, hand: { k: 1.08, palm: [-1, 0, 0], thumb: [0, 0, -s], bend: 0.4, curl: 0.85, long: 1.2, nail: BILED, spread: 0.32 } });
  const uarm: JointDef = { p: b.sh, walk: [0.16, 0.6, -0.06, 1.05], flex: [0.12, 1.4, 0, 0.09], wind: [-0.6, -0.3, 0, 0], strike: [0.35, 0, 0, 0], die: [-1.4, -0.2, 0, 0], misc: [-0.4, 0.7, 1, 1] };
  const farm: JointDef = { p: b.el, walk: [0.1, 1.4, 0, 0.45], flex: [0.4, 0.8, 0, 0.12], wind: [0.4, 0, 0, 0], strike: [-0.2, 0, 0, 0], die: [-0.3, 0, 0, 0], misc: [0, 0.5, 1, 1] };
  return rig(done(p), {
    [J.CHEST]: { p: [0, b.waist, 0], walk: [0.05, 0.4, 0.11, -0.36], flex: [0.1, 0.4, 0.16, 0.04], wind: [0.45, 0, 0, 0], strike: [-0.45, 0, 0, 0], die: [-0.8, 0, 0.25, 0], misc: [0.35, 0.3, 0, 0] },
    [J.X]: { p: [0.07, hy + 0.06, 0], flex: [0, 0, 0, 0.03], wind: [0, 0, 0, 0.5], strike: [0, 0, 0, -0.25], die: [0, 0, 0, -0.3], misc: [0.1, 0.2, 0, 0] },
    [J.HEAD]: { p: [hx, hy + 0.01, 0], walk: [0.08, 1.6, -0.13, 0.22], flex: [0, 0, 0, 0.08], wind: [0.7, 0, 0, 0], strike: [-0.9, 0, 0, 0], die: [-0.6, 0.4, 0, 0], misc: [0.5, 0.4, 0, 0] },
    [J.UARM_L]: uarm, [J.FARM_L]: farm,
    [J.UARM_R]: restR(uarm, 0.75), [J.FARM_R]: restR(farm, 0.75),
    ...legJoints(b, 0.34, 0.8, { rest: 0.06, knee: -0.14, split: 0.14 }),
  }, { stride: 0.9, bob: 0.025, drop: 0.36, turn: 5, flinch: 0.8, scale: UNIT });
}

// The picture's brute: a big heavy man a head taller than the rest and broad, his head a
// man's on a bull neck, huge sloping shoulders and long hanging arms, in a blue-grey work
// shirt with the sleeves ripped off above the elbow, an orange hi-vis vest open down the
// middle and torn to a ragged hem, pale bands round the belly and up each front, pockets,
// seams; thick raw forearms and big hands; torn jeans, belt and buckle, work boots; a yellow
// hard hat with ridges and a brim, scratched, over a snarling face with a moustache. He
// lumbers, and brings both fists down.
export function brute(): CreepRig {
  const p: RigPart[] = [];
  const VIS = darker(PAL.hiVis, 0.9), BAND = blend(PAL.hiVisBand, PAL.khaki, 0.2), HAT = PAL.hardHat, VISD = darker(PAL.hiVis, 0.62), VISG = blend(PAL.hiVis, PAL.dirt, 0.45);
  const WORK = blend(PAL.denimLight, PAL.shirtGrey, 0.3), WORKD = darker(WORK, 0.7);
  const b: Body = { hip: 0.77, knee: 0.42, hz: 0.145, sh: [0.02, 1.19, 0.275], el: [0.0, 0.93, 0.345], wr: [0.05, 0.68, 0.315], waist: 0.84 };
  legs(p, b, 1.25, { foot: 1.2, cargo: true, splay: 1.25 });
  // The jeans torn through on the right thigh and the left shin, the dead skin showing in the
  // holes, the threads frayed pale round them, blood run down from them.
  for (const s of [1, -1]) {
    const z = b.hz * s, knee: P3 = [0.01, b.knee, z * 1.05];
    const T: Tube = { j: side(s, J.THIGH_L, J.THIGH_R), a: [0, b.hip + 0.04, z], b: knee, ra: 0.0875, rb: 0.07, n: 6, fx: 1, fz: 1 };
    const S: Tube = { j: side(s, J.SHIN_L, J.SHIN_R), a: knee, b: [-0.01, 0.05, z * 1.25], ra: 0.069, rb: 0.0625, n: 6, fx: 1, fz: 1 };
    const R_ = s > 0 ? S : T, t = s > 0 ? 0.35 : 0.45;
    onTube(p, R_, [1, 0, 0.5 * s], t, 0, 0.12, 0.07, FRAY, 0.004, 0.25 * s);
    onTube(p, R_, [1, 0, 0.5 * s], t, 0, 0.1, 0.055, SKIN, 0.006, 0.25 * s);
    onTube(p, R_, [1, 0, 0.5 * s], t + 0.03, 0.05, 0.05, 0.03, GORE, 0.008, 0.6);
    onTube(p, R_, [1, 0, 0.5 * s], t + 0.18, 0.05, 0.12, 0.02, BLOOD, 0.004, 0.1);
  }
  pelvis(p, b, 0.175, 0.7);
  // The shirt's tail hanging out under the vest at the back and sides.
  const tail = tube(p, J.CHEST, [0, b.waist - 0.1, 0], [0, b.waist - 0.04, 0], 0.18, 0.182, WORK, 6, 0.72, 1, 0);
  rag(p, tail, 0, 0.03, WORK, { m: 2, seed: 4, keep: (o) => o.x < 0.5 });
  // The trunk is the vest: a barrel of a belly and chest, the shoulders sloping off into a
  // thick neck, the shirt showing down its open middle and at the collar.
  const top = b.sh[1] + 0.02;
  const vb = big(() => tube(p, J.CHEST, [0, b.waist - 0.075, 0], [0, b.waist + 0.16, 0], 0.185, 0.205, VIS, 6, 0.74, 1, 0));
  const vc = big(() => tube(p, J.CHEST, [0, b.waist + 0.14, 0], [0, top - 0.01, 0], 0.205, 0.225, VIS, 6, 0.68, 1, 0));
  const vy = big(() => tube(p, J.CHEST, [0, top - 0.015, 0], [0.04, top + 0.06, 0], 0.235, 0.12, VIS, 6, 0.68, 1, 2));
  tube(p, J.CHEST, [0.04, top + 0.03, 0], [0.06, top + 0.08, 0], 0.115, 0.09, WORK, 6, 0.8, 1, 2);
  mottle(p, vb, 3, 31, [VISG, BLOOD, VISG], { t1: 0.6, len: 0.5 });
  // The vest's hem torn into tongues, the open middle with the shirt and its buttons.
  rag(p, vb, 0, 0.045, VIS, { m: 3, seed: 21, keep: (o) => o.x < 0.9 });
  for (const T of [vb, vc]) onTube(p, T, [1, 0, 0], 0.5, 0, T === vb ? 0.235 : 0.21, 0.07, WORK, 0.003);
  // The vest hangs open off the shirt: a shadow under each front edge, the edges turned out,
  // creases down the fronts from the shoulders.
  for (const s of [1, -1]) for (const T of [vb, vc]) {
    onTube(p, T, [1, 0, 0], 0.5, 0.17 * s, T === vb ? 0.235 : 0.21, 0.022, WORKD, 0.0035);
    onTube(p, T, [1, 0, 0.25 * s], 0.5, 0.1 * s, T === vb ? 0.2 : 0.19, 0.012, VISD, 0.006, 0.12 * s);
  }
  onTube(p, vy, [1, 0, 0], 0.4, 0, 0.09, 0.07, WORK, 0.003);
  for (const T of [vb, vc]) {
    onTube(p, T, [1, 0, 0], 0.5, 0.02, T === vb ? 0.235 : 0.21, 0.006, WORKD, 0.005);
    for (const t of [0.25, 0.75]) onTube(p, T, [1, 0, 0], t, 0.14, 0.009, 0.009, FRAY, 0.006);
  }
  // The vest's open edges, a dark line where they lift off the shirt.
  for (const s of [1, -1]) for (const T of [vb, vc]) onTube(p, T, [1, 0, 0], 0.5, 0.215 * s, T === vb ? 0.235 : 0.21, 0.008, VISD, 0.004);
  // Collar points of the shirt over the vest's neck.
  for (const s of [1, -1]) bx(p, J.CHEST, 0.06, 0.012, 0.05, WORK, 0.07, top + 0.07, 0.06 * s, -0.5, 0, 0.6 * s, '-y');
  // The pale bands: up each front and over the shoulder, round the belly, and on the back;
  // worn, dirty and broken where the vest is torn. Short pieces, so the far model keeps none.
  for (const s of [1, -1]) {
    for (const T of [vb, vc]) for (const t of [0.25, 0.75]) onTube(p, T, [1, 0, 0], t, 0.34 * s, (T === vb ? 0.235 : 0.21) / 2, 0.035, BAND, 0.005);
    for (const d of [[1, 0, 1.7 * s], [0.4, 0, s], [-1, 0, 1.7 * s]] as P3[]) onTube(p, vb, d, 0.45, 0, 0.04, 0.12, BAND, 0.005);
    onTube(p, vy, [1, 0.5, 0.5 * s], 0.4, 0.3 * s, 0.1, 0.035, BAND, 0.005);
    // Pockets low on each front, their flaps and the seam under them.
    onTube(p, vb, [1, 0, 0.35 * s], 0.2, 0.06 * s, 0.055, 0.075, VISD, 0.006);
    onTube(p, vb, [1, 0, 0.35 * s], 0.27, 0.06 * s, 0.02, 0.08, VISD, 0.008);
    onTube(p, vb, [1, 0, 0.35 * s], 0.13, 0.06 * s, 0.05, 0.065, VIS, 0.009);
    // The side seams.
    for (const T of [vb, vc]) onTube(p, T, [0, 0, s], 0.5, 0, 0.11, 0.006, VISD, 0.005);
  }
  for (const T of [vb, vc]) for (const s of [0.25, -0.25]) onTube(p, T, [-1, 0, 0], T === vb ? 0.45 : 0.55, s, 0.04, 0.1, BAND, 0.005);
  // Dirt worn into the bands and the hi-vis, a tear in the left front showing the shirt.
  onTube(p, vb, [1, 0, 0.35], 0.5, 0.3, 0.05, 0.03, VISG, 0.007, 0.5);
  onTube(p, vc, [1, 0, -0.35], 0.3, -0.25, 0.06, 0.04, VISG, 0.007, -0.3);
  onTube(p, vc, [1, 0, 0.6], 0.55, -0.1, 0.07, 0.035, FRAY, 0.007, 0.9);
  onTube(p, vc, [1, 0, 0.6], 0.55, -0.1, 0.06, 0.024, WORK, 0.009, 0.9);
  // Blood: down the vest, a hand smeared on the side, the back.
  onTube(p, vc, [1, 0, 0.6], 0.35, 0.15, 0.1, 0.06, BLOOD, 0.006, 0.3);
  onTube(p, vb, [1, 0, -1.7], 0.6, 0, 0.12, 0.05, CLOT, 0.006, -0.2);
  onTube(p, vb, [1, 0, 0], 0.3, 0, 0.06, 0.04, GORE, 0.007);
  onTube(p, vc, [-1, 0, 1.7], 0.5, 0, 0.09, 0.07, BLOOD, 0.006, 0.4);
  // The shoulders: a great slope of trapezius from the neck to each arm, under the vest.
  for (const s of [1, -1]) {
    const Tr = big(() => tube(p, J.CHEST, [-0.0, top - 0.05, 0.25 * s], [0.0, top + 0.06, 0.08 * s], 0.088, 0.055, VIS, 5, 1, 1, 0));
    onTube(p, Tr, [0.3, 1, 0], 0.5, 0, 0.12, 0.024, BAND, 0.005);
  }
  // The upper back hunched: a round of muscle and fat behind the shoulders, under the vest,
  // that the head hangs forward of.
  {
    const c: P3 = [-0.075, top - 0.06, 0], r: P3 = [0.15, 0.13, 0.215];
    backBall(p, J.CHEST, c, r, VIS, 4, 4);
    onBall(p, J.CHEST, c, r, [-1, 0.6, 0.35], 0.1, 0.035, BAND, 0.3);
    onBall(p, J.CHEST, c, r, [-1, 0.6, -0.35], 0.1, 0.035, BAND, -0.3);
    onBall(p, J.CHEST, c, r, [-0.6, 1, 0.1], 0.12, 0.08, VISG, 0.5, 0.004);
    onBall(p, J.CHEST, c, r, [-0.8, 0.3, -0.6], 0.09, 0.06, BLOOD, -0.4, 0.004);
  }
  // A bull neck, then a man's head on it, hung low and forward of the shoulders, snarling, a
  // moustache, the hard hat on top.
  const hx = 0.085, hy = top - 0.005;
  big(() => tube(p, J.HEAD, [-0.01, top - 0.04, 0], [hx, hy + 0.12, 0], 0.08, 0.068, SKIN, 6, 1, 1, 0));
  const Hd = head(p, J.HEAD, hx, hy, 1.04, { bald: true, neck: false, jaw: 0.012, snarl: true, tache: true, far: [5, 3] });
  // The hat sits up on the crown, tipped back a little, so the face shows under the brim: a
  // dome with three ridges over it, the brim round, longer at the peak, scratched and dirty.
  const hatY = Hd.top - 0.035, hc: P3 = [hx - 0.018, hatY, 0], hs: P3 = [0.092, 0.08, 0.084];
  {
    const g = new THREE.SphereGeometry(1, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(...hs); g.rotateZ(0.22); g.translate(...hc);
    put(p, J.HEAD, g, HAT);
    const gc = new THREE.SphereGeometry(0.92, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2);
    gc.scale(...hs); gc.rotateZ(0.22); gc.translate(...hc);
    big(() => put(p, J.HEAD, gc, HAT));
    // The brim's underside is never seen from above: its rim and its top only.
    for (const brim of [new THREE.CylinderGeometry(1, 1, 0.014, 12, 1, true), new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2).translate(0, 0.007, 0)]) {
      brim.scale(0.106, 1, 0.098); brim.translate(0.012, 0, 0); brim.rotateZ(0.22); brim.translate(hc[0], hc[1] + 0.004, 0);
      put(p, J.HEAD, brim, darker(HAT, 0.88));
    }
    for (const [z, r] of [[0, 0.012], [0.035, 0.008], [-0.035, 0.008]] as const) {
      const rz = Math.sqrt(1 - (z / hs[2]) ** 2), rg = new THREE.TorusGeometry(1, r / hs[0], 3, z ? 5 : 7, Math.PI);
      rg.scale(hs[0] * rz, hs[1] * rz, hs[0]); rg.translate(0, 0, z); rg.rotateZ(0.22); rg.translate(hc[0], hc[1], 0);
      put(p, J.HEAD, rg, lighter(HAT, 0.18));
    }
    // Scratches and grime on the shell.
    const scratch = (d: P3, w: number, h: number, sp: number, c: number) => {
      const q = V(d).applyAxisAngle(OUT, 0.22);
      onBall(p, J.HEAD, hc, hs, arr(q), w, h, c, sp, 0.003);
    };
    scratch([0.8, 0.5, 0.5], 0.04, 0.004, 0.6, darker(HAT, 0.6));
    scratch([0.6, 0.6, -0.5], 0.035, 0.004, -0.4, darker(HAT, 0.6));
    scratch([0.2, 0.7, 0.7], 0.03, 0.003, 1.2, lighter(HAT, 0.3));
    scratch([-0.6, 0.5, 0.5], 0.05, 0.03, 0.3, blend(HAT, PAL.dirt, 0.5));
    scratch([0.9, 0.3, -0.2], 0.02, 0.016, 0.3, blend(HAT, PAL.blood, 0.6));
  }
  // The arms long and hanging, the sleeves ripped off above the elbow, the forearms thick and
  // raw, hands like shovels with the fingers hooked.
  for (const s of [1, -1]) {
    const { U, F } = arm(p, s, mir(b.sh, s), mir(b.el, s), mir(b.wr, s), [0.064, 0.054], [0.058, 0.042], { cut: 0.5, sleeve: WORK, seed: 6, hand: { k: 1.35, palm: [-0.5, 0, -s], thumb: [1, 0, 0], curl: 0.95, bend: 0.3 } });
    onTube(p, U, [-1, 0, 0], 0.65, 0, 0.05, 0.04, BLOOD, 0.003, 0.3);
    wound(p, U, [0.6, 0, s], 0.8, 0, 0.06, 0.045, 0.3);
    wound(p, F, [0, 0, s], 0.7, 0, 0.05, 0.035, -0.3);
    onTube(p, F, [-0.5, 0, s], 0.5, 0, 0.16, 0.06, CLOT, 0.004, 0.1);
    onTube(p, F, [1, 0, 0], 0.15, 0, 0.06, 0.05, GORE, 0.004, 0.6);
  }
  const uarm: JointDef = { p: b.sh, walk: [0.3, Math.PI + 0.35, -0.08, 0.2], flex: [0, 0, 0, 0.05], wind: [2.5, -0.15, 0, 0], strike: [0.75, 0.05, 0, 0], die: [-0.5, -0.2, 0, 0], misc: [-0.15, 0.6, 1, 1] };
  const farm: JointDef = { p: b.el, walk: [0.12, Math.PI + 0.9, 0, 0.55], flex: [0.2, 1.0, 0, 0.04], wind: [1.0, 0, 0, 0], strike: [-0.1, 0, 0, 0], die: [-0.2, 0, 0, 0], misc: [0, 0.6, 1, 1] };
  return rig(done(p), {
    [J.CHEST]: { p: [0, b.waist, 0], walk: [0.04, Math.PI / 2, 0.13, -0.22], flex: [0.06, 0.5, 0.17, 0.03], wind: [0.4, 0, 0, 0], strike: [-0.6, 0, 0, 0], die: [-0.7, 0, 0.2, 0], misc: [0.12, 0.2, 0, 0] },
    [J.HEAD]: { p: [0.03, top - 0.03, 0], walk: [0.07, 2.0, -0.1, 0.12], flex: [0, 0, 0, 0.05], wind: [0.25, 0, 0, 0], strike: [-0.2, 0, 0, 0], die: [-0.5, 0.3, 0, 0], misc: [0.2, 0.2, 0, 0] },
    [J.UARM_L]: uarm, [J.FARM_L]: farm,
    [J.UARM_R]: restR(uarm, 0.12), [J.FARM_R]: restR(farm, 0.6),
    ...legJoints(b, 0.27, 0.45, { rest: 0.1, knee: -0.22, split: 0.1, thigh: { die: [1.25, 0, 0, 0], misc: [0, 0.3, 1, 2] }, shin: { die: [-2.0, 0, 0, 0] } }),
  }, { stride: 0.82, bob: 0.075, drop: 0.38, turn: 3.5, flinch: 0.25, scale: UNIT });
}

// The slaughterman, built to be told from the brute at a glance from any side: the brute is an
// upright workman in orange and yellow, the mauler a hulk in pale and blood red, bigger than
// him and top-heavy. A wedge: a great bare hump of shoulders and back standing higher than the
// bald head, which is sunk low and forward between them; arms thicker than his legs hanging
// to the knee, grown into its weapons: the forearms swollen and split, the ulna broken out of
// each in a ridge of bone spurs, the knuckles skinned to the bone, hands like spades with
// thick hooked fingers. Short thick legs in wellingtons. A bone-pale butcher's smock wraps
// the trunk all round, its straps crossing on the bare back, soaked dark red from the chest
// down in a hard-edged shape, its hem torn; the skin is the same pallid bruised grey on every
// one of them, and the kit is fixed (no instance colour shows), so the colour itself is the
// mauler's. A meat hook rides on a chain across the back, its curve standing up over the right
// shoulder: the one piece that breaks the outline, kept in the far model. He charges low, head
// down and shoulders first, and both hands come down together.
const MAULER = {
  smock: blend(PAL.shirtWhite, PAL.khaki, 0.35),
  skin: blend(PAL.deadSkinDark, PAL.deadSkinGreen, 0.35),
  face: blend(PAL.deadSkinPale, PAL.deadSkinGreen, 0.55),
  fringe: PAL.hairBlack,
  bruise: blend(PAL.purple, PAL.bloodDark, 0.45),
  soak: blend(PAL.blood, PAL.bloodFresh, 0.3),
  soakDark: blend(PAL.blood, PAL.bloodDark, 0.5),
  clot: PAL.bloodDark,
  trousers: PAL.wool,
  welly: 0x2c2e24,
  strap: PAL.leatherDark,
  hook: blend(PAL.steelDark, PAL.rust, 0.35),
  chain: PAL.steel,
};
export function mauler(): CreepRig {
  const p: RigPart[] = [];
  const M = MAULER, SMOCK = M.smock, GRIME = blend(M.smock, PAL.dirt, 0.45), YOKE = blend(PAL.dirtDark, PAL.inkWarm, 0.2), HUMP = blend(PAL.deadSkinGreen, PAL.deadSkinPale, 0.2), HUMPD = blend(PAL.deadSkinDark, PAL.inkWarm, 0.3), HUMPL = blend(PAL.deadSkinGreen, PAL.deadSkinPale, 0.3), SOAK = M.soak, SOAKD = M.soakDark, CLOT_ = M.clot, DIRT = blend(M.smock, PAL.dirtDark, 0.55), STAIN = blend(M.smock, PAL.blood, 0.6);
  const SPUR = blend(PAL.bone, PAL.deadSkinDark, 0.25), FACE = blend(MAULER.face, MAULER.skin, 0.2), VEIN = blend(M.bruise, M.skin, 0.4);
  ORGANIC.add(M.bruise).add(SOAKD);
  const b: Body = { hip: 0.6, knee: 0.32, hz: 0.14, sh: [0.04, 1.2, 0.42], el: [0.1, 0.88, 0.48], wr: [0.15, 0.55, 0.45], waist: 0.7 };
  // Short thick legs in wellingtons: the thighs hidden in the skirt but for a swing out of it, so
  // four sides and open ends; the boot's shaft open too (its top in the skirt, its foot in the
  // boot), a pale rolled top and a dark sole, mud up the foot.
  for (const s of [1, -1]) {
    const z = b.hz * s, th = side(s, J.THIGH_L, J.THIGH_R), sn = side(s, J.SHIN_L, J.SHIN_R);
    const knee: P3 = [0.01, b.knee, z * 1.05], ankle: P3 = [-0.01, 0.05, z * 1.1];
    big(() => tube(p, th, [0, b.hip + 0.04, z], knee, 0.07 * 1.75, 0.055 * 1.75, M.trousers, 4, 1, 1, 0));
    const Wl = big(() => tube(p, sn, lerp3(knee, ankle, 0.1), ankle, 0.062 * 1.75, 0.056 * 1.75, M.welly, 5, 1, 1, 0));
    band(p, Wl, 0.85, 1, lighter(M.welly, 0.25), 1.05);
    onTube(p, Wl, [1, 0, 0], 0.2, 0, 0.06, 0.07, PAL.mud, 0.004, 0.2);
    onTube(p, Wl, [0.3, 0, s], 0.5, 0, 0.05, 0.03, SOAKD, 0.004, 0.4);
    bx(p, sn, 0.11 * 1.35, 0.06 * 1.35, 0.085 * 1.35, M.welly, 0.035 * 1.35, 0.03, z * 1.1, 0, 0, 0, '-y');
    bx(p, sn, 0.155, 0.016, 0.12, SOLE, 0.048, 0.008, z * 1.1, 0, 0, 0, '-y');
    plate(p, sn, [0.11, 0.035, z * 1.1], [1, 0, 0], 0.1, 0.035, PAL.mud);
  }
  // The smock wraps the trunk from the knees to the chest: a skirt round the hips (on the
  // pelvis, the thighs swinging inside it), a barrel of a belly, a chest broader still, so the
  // figure narrows from the shoulders down.
  const [sk, bl, ch] = big(() => [
    tube(p, -1, [0.03, b.waist + 0.04, 0], [0.05, b.knee + 0.03, 0], 0.25, 0.2, SMOCK, 6, 0.95, 1, 0),
    tube(p, J.CHEST, [0.0, b.waist - 0.03, 0], [0.04, b.waist + 0.2, 0], 0.23, 0.33, SMOCK, 6, 0.95, 1, 0),
    tube(p, J.CHEST, [0.04, b.waist + 0.18, 0], [0.04, b.sh[1] - 0.02, 0], 0.33, 0.39, SMOCK, 8, 0.88, 1, 0),
  ]);
  // The hump: shoulders and back in a great cone rising behind the head, higher than it, the
  // smock's yoke over it; the bare deltoids rounded over the arms, veined.
  // The hump is bare dead skin, the smock's yoke torn and hanging off the front of it; on the
  // back the shoulder blades, the spine in a ridge of knuckles and the ribs under the hide.
  const hu = big(() => tube(p, J.CHEST, [-0.01, b.sh[1] - 0.06, 0], [-0.07, 1.42, 0], 0.39, 0.08, HUMP, 8, 0.78, 0.95, 2));
  band(p, hu, 0, 0.42, YOKE, 1.02, (q) => q.x > -0.35);
  rag(p, hu, 0.42, 0.1, YOKE, { m: 2, seed: 23, dir: 1, grow: 1.02, keep: (q) => q.x > -0.35 });
  rag(p, hu, 0, 0.08, YOKE, { m: 2, seed: 29, grow: 1.02, keep: (q) => q.x > -0.35 });
  mottle(p, hu, 5, 61, [HUMPD, M.bruise, RAW, HUMPD, SOAKD], { len: 0.35, far: false });
  for (let i = 0; i < 6; i++) {
    const t = 0.15 + i * 0.13;
    onTube(p, hu, [-1, 0, 0], t, 0, 0.05, 0.035, i % 2 ? HUMPL : HUMPD, 0.008 + i * 0.001);
  }
  for (const s of [1, -1]) {
    onTube(p, hu, [-0.7, 0.2, 0.7 * s], 0.32, 0, 0.17, 0.22, HUMPL, 0.006, 0.4 * s);
    onTube(p, hu, [-0.7, 0.2, 0.7 * s], 0.32, 0.12 * s, 0.17, 0.02, HUMPD, 0.008, 0.4 * s);
    for (const t of [0.05, 0.13, 0.21]) onTube(p, hu, [-0.4, 0, s], t, 0, 0.22, 0.016, HUMPD, 0.006, 0.15 * s);
  }
  for (const s of [1, -1]) {
    const D = big(() => tube(p, J.CHEST, [0.05, b.sh[1] - 0.15, 0.4 * s], [0.03, b.sh[1] + 0.08, 0.36 * s], 0.17, 0.1, M.skin, 5, 1, 1, 2));
    onTube(p, D, [0.5, 0.3, s], 0.5, 0, 0.12, 0.008, VEIN, 0.003, 0.4);
    onTube(p, D, [0.8, 0.3, 0.3 * s], 0.4, 0.2, 0.09, 0.007, VEIN, 0.003, -0.3);
    onTube(p, D, [0, 0.5, s], 0.6, 0, 0.08, 0.07, M.bruise, 0.003, 0.5);
  }
  // The soak: from the middle of the chest down, front and sides, to the hem; hard-edged, the
  // pale left above it and over the back, darker as it goes down.
  for (const [d, wbl] of [[[1, 0, 0], 0.28], [[0.5, 0, 0.87], 0.28], [[0.5, 0, -0.87], 0.28]] as [P3, number][]) {
    onTube(p, bl, d, 0.55, 0, 0.34, wbl, SOAK, 0.004);
    onTube(p, sk, d, 0.5, 0, 0.42, 0.21, SOAK, 0.004);
  }
  // The hem soaked all round, so the red shows from behind too.
  for (const d of [[-1, 0, 0], [-0.5, 0, 0.87], [-0.5, 0, -0.87]] as P3[]) onTube(p, sk, d, 0.82, 0, 0.36, 0.21, SOAK, 0.006);
  // The hem ragged: torn tongues of it hanging below, all round, soaked dark.
  rag(p, sk, 1, 0.09, SOAKD, { m: 3, seed: 13, dir: 1, grow: 1.01 });
  onTube(p, bl, [1, 0, 0], 0.4, 0.15, 0.12, 0.14, SOAKD, 0.007);
  // Its top edge run in drips up the chest, so it soaked the cloth rather than sits on it.
  for (const [t, x, w, h] of [[0.12, -0.25, 0.13, 0.05], [0.08, -0.05, 0.08, 0.04], [0.1, 0.18, 0.11, 0.035], [0.05, 0.36, 0.06, 0.05]] as const) onTube(p, ch, [1, 0, 0], t, x, w, h, SOAK, 0.004);
  for (const s of [1, -1]) onTube(p, ch, [0.5, 0, 0.87 * s], 0.07, 0.1 * s, 0.09, 0.05, SOAK, 0.004);
  onTube(p, ch, [1, 0, 0], 0.5, 0.25, 0.06, 0.05, SOAK, 0.004);
  // Darker mottle through the red: clots on the belly and the skirt.
  onTube(p, bl, [1, 0, 0], 0.7, -0.25, 0.08, 0.07, CLOT_, 0.008, 0.4);
  onTube(p, sk, [1, 0, 0], 0.35, 0.2, 0.1, 0.06, CLOT_, 0.008, -0.3);
  onTube(p, sk, [0.5, 0, 0.87], 0.55, -0.15, 0.09, 0.06, CLOT_, 0.008, 0.6);
  onTube(p, sk, [0.5, 0, -0.87], 0.3, 0.1, 0.08, 0.05, CLOT_, 0.008, 0.2);
  // The smock's seams and its pocket: a dark line down each side, a pouch on the belly.
  for (const s of [1, -1]) onTube(p, bl, [0, 0, s], 0.5, 0, 0.16, 0.008, DIRT, 0.009);
  onTube(p, bl, [1, 0, 0], 0.25, -0.05, 0.08, 0.15, SOAKD, 0.009);
  onTube(p, bl, [1, 0, 0], 0.33, -0.05, 0.008, 0.15, CLOT_, 0.011);
  // The cloth worn and stained: dirt and old blood on the sides and the back.
  for (const s of [1, -1]) {
    onTube(p, ch, [0.5, 0, 0.87 * s], 0.55, 0.1 * s, 0.14, 0.1, s > 0 ? DIRT : STAIN, 0.005, 0.3);
    onTube(p, ch, [-0.5, 0, 0.87 * s], 0.3, -0.1 * s, 0.12, 0.09, s > 0 ? STAIN : DIRT, 0.005, -0.4);
  }
  onTube(p, ch, [-1, 0, 0], 0.75, -0.2, 0.1, 0.12, DIRT, 0.005, 0.2);
  // The back: grimy at the hem, spatter, a hand wiped down one side.
  onTube(p, sk, [-1, 0, 0], 0.56, 0, 0.1, 0.21, GRIME, 0.004);
  onTube(p, ch, [-1, 0, 0], 0.4, 0.25, 0.08, 0.07, SOAK, 0.006);
  onTube(p, bl, [-0.5, 0, 0.87], 0.5, 0, 0.12, 0.06, SOAKD, 0.004);
  onTube(p, sk, [-1, 0, 0], 0.5, -0.2, 0.12, 0.08, SOAKD, 0.007);
  // Straps: over each shoulder and crossed on the back, a band round the belly, buckled.
  for (const s of [1, -1]) {
    onTube(p, hu, [0.3, 0.8, 0.5 * s], 0.25, 0, 0.16, 0.05, M.strap, 0.012);
    plate(p, J.CHEST, [-0.305, b.waist + 0.3, 0], [-1, 0, 0], 0.035, 0.62, M.strap, 0.5 * s);
  }
  plate(p, J.CHEST, [-0.307, b.waist + 0.3, 0], [-1, 0, 0], 0.04, 0.04, BUCKLE);
  band(p, bl, 0.12, 0.2, M.strap, 1.03);
  bx(p, J.CHEST, 0.012, 0.04, 0.05, BUCKLE, 0.225, b.waist - 0.01, -0.02, 0.05, 0, 0, '-x');
  // Spatter up the yoke.
  onTube(p, hu, [-1, 0.2, 0.3], 0.35, 0, 0.08, 0.06, SOAK, 0.006);
  // A neck as wide as the head, the head bald and sunk low and forward, jowls as wide as the
  // skull, a heavy knitted brow, the teeth bared; paler than the arms and ringed with a dark
  // fringe, so it stands out from the hump.
  const hx = 0.4, hy = 1.19, k = 1.32, h0 = p.length;
  big(() => tube(p, J.HEAD, [0.12, 1.02, 0], [hx + 0.01, hy + 0.1, 0], 0.14, 0.1, SKIN, 5, 1, 1, 0));
  const Hd = head(p, J.HEAD, hx, hy, k, { bald: true, neck: false, jaw: 0.018, snarl: true, stubble: false, torn: true });
  bx(p, J.HEAD, 0.08, 0.07, 0.16, SKIN, hx + 0.03, hy + 0.08, 0, 0, 0, 0, '-x');
  for (let i = h0; i < p.length; i++) if (p[i].color === SKIN) p[i].color = FACE;
  // The face the arms' dead skin, blotched and bruised.
  {
    const c: P3 = [hx + 0.012 * k - 0.008 * k, Hd.cy + 0.022 * k, 0], r: P3 = [0.076 * k, 0.078 * k, 0.067 * k];
    for (const [d, w, col] of [[[0.6, 0.6, 0.5], 0.06, RAW], [[0.3, 0.9, -0.3], 0.07, M.bruise], [[0.2, 0.3, -1], 0.06, SOAKD], [[0.9, 0.2, -0.4], 0.04, CLOT_]] as [P3, number, number][]) onBall(p, J.HEAD, c, r, d, w, w * 0.75, col, 0.5, 0.004);
  }
  // The fringe lies on the skull: round the back of it and along each side, above the ears.
  const sc: P3 = [hx + 0.012 * k - 0.008 * k, Hd.cy + 0.022 * k, 0], ss: P3 = [0.076 * k, 0.078 * k, 0.067 * k];
  for (const [d, w, sp] of [[[-1, 0.15, 0], 0.07, 1.57], [[-0.7, 0.15, 0.7], 0.07, 1.2], [[-0.7, 0.15, -0.7], 0.07, -1.2], [[-0.1, 0.15, 1], 0.07, 0.1], [[-0.1, 0.15, -1], 0.07, -0.1]] as [P3, number, number][]) onBall(p, J.HEAD, sc, ss, d, w, 0.04, M.fringe, sp);
  // Arms thicker than his legs, bare and bruised, hanging to the knee, blood to the elbows.
  for (const s of [1, -1]) {
    const { U, F } = arm(p, s, mir(b.sh, s), mir(b.el, s), mir(b.wr, s), [0.135, 0.115], [0.12, 0.09], { clean: true, skin: M.skin, hand: { k: 2.0, palm: [-0.35, 0, -s], thumb: [1, 0, 0], curl: 0.85, bend: 0.2, col: SOAKD, nail: CLOT_, knuckle: SPUR } });
    onTube(p, U, [-0.3, 0, s], 0.4, 0, 0.1, 0.07, M.bruise, 0.005, 0.4);
    onTube(p, U, [1, 0, 0], 0.85, 0, 0.1, 0.1, SOAK, 0.006, 0.3);
    onTube(p, U, [0, 0, s], 0.92, 0.2, 0.06, 0.05, SOAK, 0.006, -0.4);
    onTube(p, U, [0.5, 0, s], 0.4, 0.1, 0.16, 0.008, VEIN, 0.006, 0.2);
    // The forearm soaked to the elbow, swollen, split along the outside where the bone broke
    // out of it in a ridge of spurs: the arm is the weapon.
    onTube(p, F, [1, 0, 0], 0.55, 0, 0.3, 0.12, SOAK, 0.006, 0.05);
    onTube(p, F, [0.5, 0, s], 0.6, 0, 0.26, 0.1, SOAKD, 0.006, -0.1);
    onTube(p, F, [-1, 0, 0], 0.65, 0.1, 0.09, 0.05, CLOT_, 0.006, 0.3);
    onTube(p, F, [0, 0, s], 0.15, 0, 0.08, 0.06, M.bruise, 0.006);
    const fd = V(mir(b.wr, s)).sub(V(mir(b.el, s))).normalize(), out = new THREE.Vector3(-0.35, 0, s).normalize();
    out.addScaledVector(fd, -out.dot(fd)).normalize();
    wound(p, F, [-0.3, 0, s], 0.5, 0, 0.26, 0.07, 0);
    for (const [t, h, lean] of [[0.25, 0.07, 0.5], [0.48, 0.09, 0.45], [0.72, 0.075, 0.4], [0.9, 0.05, 0.3]] as const) {
      const r = 0.12 + (0.09 - 0.12) * t;
      const base = V(lerp3(mir(b.el, s), mir(b.wr, s), t)).addScaledVector(out, r * 0.8);
      const tip = base.clone().addScaledVector(out, h).addScaledVector(fd, -h * lean);
      tube(p, side(s, J.FARM_L, J.FARM_R), arr(base), arr(tip), 0.022, 0.003, SPUR, 4, 1, 1, 0);
    }
  }
  // The meat hook: dark rusted iron on a chain across the back, a thick shank up behind the
  // right shoulder and its curve over the top, the point down in front, bloody.
  const hz = -0.27;
  // A hook, not a post: the shank thinning up out of the strap, the curve over, the point.
  big(() => {
    tube(p, J.CHEST, [-0.19, 1.27, hz], [-0.12, 1.54, hz], 0.045, 0.03, M.hook, 4, 1, 0.8, 0);
    tube(p, J.CHEST, [-0.13, 1.53, hz], [0.0, 1.57, hz], 0.03, 0.026, M.hook, 4, 1, 0.8, 0);
  });
  tube(p, J.CHEST, [-0.01, 1.575, hz], [0.06, 1.47, hz], 0.026, 0.004, M.hook, 4, 1, 0.8, 0);
  tube(p, J.CHEST, [0.035, 1.51, hz], [0.055, 1.48, hz], 0.02, 0.008, SOAKD, 4, 1, 1, 0);
  for (const [x, y] of [[-0.16, 1.4], [-0.06, 1.56]] as const) plate(p, J.CHEST, [x, y, hz + 0.034], [0, 0, 1], 0.03, 0.02, PAL.rust, 0.5);
  strip(p, J.CHEST, [[-0.31, b.waist + 0.05, 0.12], [-0.315, b.waist + 0.36, -0.03], [-0.22, 1.3, hz]], 0.022, [-1, 0, 0], M.chain);
  for (const q of p) {
    if (q.color === SKIN) q.color = M.skin;
    else if (q.color === PANTS) q.color = M.trousers;
    else if (q.color === HAIR) q.color = M.fringe;
  }
  // How it moves, unlike the brute: the brute lumbers upright, rolling over each leg; the
  // mauler charges. Bent low on short crouched legs that drive quick and kick high behind, the
  // trunk pitching further forward the faster it goes and dipping at every footfall (a swing
  // of c against a one-way fold of 2c is -c|sin|: twice a stride, and none standing), the
  // shoulders driving round with the legs, the long arms hanging in front and swinging heavy
  // and late, the knuckles low. Its blow: it rears up on bent knees and raises both arms out
  // and up in front, the hands closing a shoulder's width apart over its head (half way up they
  // reach out level: the host's grab is the same wind-up, so the reach, and a survivor held up
  // between the hands, read in it; the right arm stays out past the hook), then pitches its
  // whole weight forward and drives both fists into the ground ahead of it. The arms are body
  // joints in misc (class 0), so no blow leads with one arm: both go up and come down together.
  // Dying, it rears up on its knees, then goes down on its face (or its back, on the hump).
  const lean = 0.2;
  const uarm: JointDef = { p: b.sh, walk: [0.5, Math.PI - 0.5, -0.06, 0.25], flex: [0, 0, 0, 0.04], wind: [1.35, 0.25, 0, 0], strike: [1.15, -0.15, 0, 0], die: [-0.5, -0.2, 0, 0], misc: [-0.15, 0.6, 1, 0] };
  const farm: JointDef = { p: b.el, walk: [0.18, Math.PI - 1.0, 0, 0.35], flex: [0.35, Math.PI + 0.2, 0, 0.03], wind: [0, 0.9, 0, 0], strike: [-0.25, 0, 0, 0], die: [-0.2, 0, 0, 0], misc: [0, 0.6, 1, 0] };
  return rig(done(p), {
    [J.CHEST]: { p: [0, b.waist, 0], walk: [lean, -0.4, 0.04, -0.36], flex: [-2 * lean, 0, -0.2, 0.03], wind: [0.4, 0, 0, 0], strike: [-0.75, 0, 0, 0], die: [1.2, 0, 0.2, 0], misc: [0.12, 0.2, 0, 0] },
    [J.HEAD]: { p: [0.22, 1.04, 0], walk: [-0.04, -0.6, -0.05, 0.3], flex: [0.08, 0, 0, 0.05], wind: [0.35, 0, 0, 0], strike: [-0.1, 0, 0, 0], die: [-0.8, 0.3, 0, 0], misc: [0.2, 0.2, 0, 0] },
    [J.UARM_L]: uarm, [J.FARM_L]: farm,
    [J.UARM_R]: restR(uarm, 0.2), [J.FARM_R]: restR(farm, 0.4),
    ...legJoints(b, 0.27, 0.8, { rest: 0.18, knee: -0.72, thigh: { wind: [0.3, 0, 0, 0], strike: [-0.3, 0, 0, 0], misc: [0, 0.3, 1, 2] }, shin: { wind: [-0.55, 0, 0, 0], strike: [0.1, 0, 0, 0], die: [-2.3, 0, 0, 0] } }),
  }, { stride: 0.95, bob: 0.018, drop: 0.25, turn: 5, flinch: 0.2, scale: UNIT * 1.22, crouch: 0.035, lunge: 0.15, fall: 1.35, edge: 0.3, lie: 0.03 });
}

// A dead dog, a big shepherd-like one gone to bone: a deep chest with the ribs standing out
// of a coat worn to mange, a tucked waist, the spine a row of knuckles; the coat tan with a
// dark saddle (the instance's hair), raw skin in patches; a wound in the flank to the ribs;
// a leather collar with its buckle and tag. The head carried low: a long skull, the stop, the
// muzzle and a black nose, the lips gone from the teeth so the canines show top and bottom,
// the jaw dropped on a dark tongue, milky eyes, one ear up and one torn and hanging. Legs with
// the elbow and the hock where a dog has them, paws of toes. It gallops, crouches and leaps.
export function hound(): CreepRig {
  const p: RigPart[] = [];
  jagAll = true;
  const COAT = 0x8e6a3e, BELLY = 0xb09468, PAW = 0x2a221a, NOSE = PAL.ink, TONGUE = blend(PAL.purple, PAL.bloodDark, 0.5), COLLAR = PAL.leatherRed;
  const COATD = darker(COAT, 0.62), MANGE = blend(PAL.blood, PAL.deadSkinDark, 0.35);
  ORGANIC.add(MANGE).add(COATD);
  // The body along x, standing 0.56 at the withers: a barrel of a ribcage deep between the
  // forelegs, the loin tucked up under the spine behind it, the rump round over the haunches;
  // a saddle of darker coat over the back, worn through to the hide.
  const cc: P3 = [0.1, 0.44, 0], cs: P3 = [0.17, 0.125, 0.1], rc: P3 = [-0.28, 0.465, 0], rs: P3 = [0.1, 0.088, 0.086];
  const loin = big(() => {
    const g = new THREE.SphereGeometry(1, 8, 4);
    g.rotateZ(Math.PI / 2); g.scale(...cs); g.translate(...cc);
    put(p, J.CHEST, g, COAT);
    ball(p, J.CHEST, 1, rc, rs, COAT, 6, 3);
    return tube(p, J.CHEST, [-0.25, 0.47, 0], [0.0, 0.46, 0], 0.072, 0.09, COAT, 6, 1, 0.85, 0);
  });
  // The ellipsoid's surface at x, round from the spine (0) to the belly (pi), on side s.
  const at = (c: P3, r: P3, x: number, th: number, s: number, lift = 1.01): P3 => {
    const k = Math.sqrt(Math.max(0, 1 - ((x - c[0]) / r[0]) ** 2)) * lift;
    return [x, c[1] + r[1] * Math.cos(th) * k, s * r[2] * Math.sin(th) * k];
  };
  for (const d of [[0.3, 1, 0.3], [-0.3, 1, -0.3], [0.7, 0.7, 0.2], [-0.5, 0.8, 0.4]] as P3[]) onBall(p, J.CHEST, cc, cs, d, 0.09, 0.06, HAIR, 0.2);
  for (const d of [[0.2, 1, 0.2], [-0.4, 0.8, -0.3]] as P3[]) onBall(p, J.CHEST, rc, rs, d, 0.08, 0.06, HAIR, -0.3);
  onTube(p, loin, [0, 1, 0], 0.5, 0, 0.22, 0.06, HAIR, 0.003);
  onTube(p, loin, [0, -1, 0], 0.5, 0, 0.18, 0.045, BELLY, 0.003);
  onBall(p, J.CHEST, cc, cs, [0.1, -1, 0], 0.16, 0.07, BELLY);
  // The spine, a row of knuckles along the saddle.
  for (let i = 0; i < 6; i++) {
    const x = -0.3 + i * 0.085, y = x < -0.18 ? 0.553 : x < 0.0 ? 0.538 : 0.561;
    bx(p, J.CHEST, 0.024, 0.016, 0.02, i % 2 ? BONE : MANGE, x, y, 0, 0, 0, 0, '-y');
  }
  // Ribs round each side through the worn hide: pale arcs, the dark between them; mange; a
  // wound in the flank down to the ribs; the shoulder blade standing out over them.
  for (const s of [1, -1]) {
    onBall(p, J.CHEST, cc, cs, [-0.1, -0.1, s], 0.14, 0.09, MANGE, 0.05);
    for (const x of [0.0, 0.05, 0.1, 0.15]) {
      strip(p, J.CHEST, [0.55, 1.0, 1.45, 1.9].map((th) => at(cc, cs, x, th, s, 1.025)), 0.014, [0, 0, s], blend(COAT, BONE, 0.45));
    }
    onBall(p, J.CHEST, rc, rs, [0.2, 0.3, s], 0.06, 0.05, SKIN, 0.6);
    // Raw hide and old blood through the coat in torn-edged patches.
    onBall(p, J.CHEST, cc, cs, [0.5, 0.4, s], 0.08, 0.06, SKIN, 0.3 * s, 0.004);
    onBall(p, J.CHEST, cc, cs, [-0.3, -0.5, s], 0.09, 0.05, PAL.blood, -0.4 * s, 0.004);
    onBall(p, J.CHEST, rc, rs, [-0.4, 0, s], 0.07, 0.06, PAL.blood, 0.5, 0.004);
    onTube(p, loin, [0, 0.3, s], 0.4, 0, 0.07, 0.05, s > 0 ? MANGE : SKIN, 0.004, -0.3);
    const sb = tube(p, J.CHEST, [0.13, 0.42, cs[2] * 0.9 * s], [0.08, 0.545, cs[2] * 0.62 * s], 0.035, 0.03, COAT, 4, 0.55, 1, 2);
    onTube(p, sb, [0, 0, s], 0.5, 0, 0.08, 0.02, COATD, 0.003);
  }
  onBall(p, J.CHEST, cc, cs, [-0.05, -0.25, 1], 0.09, 0.07, RIM, 0.3, 0.004);
  onBall(p, J.CHEST, cc, cs, [-0.05, -0.25, 1], 0.07, 0.05, GORE, 0.3, 0.007);
  onBall(p, J.CHEST, cc, cs, [-0.05, -0.25, 1], 0.035, 0.03, CLOT, 0.3, 0.01);
  for (const x of [0.085, 0.11]) strip(p, J.CHEST, [1.45, 1.75, 2.0].map((th) => at(cc, cs, x, th, 1, 1.05)), 0.012, [0, 0, 1], BONE);
  // The tail, thin and hanging, the hair gone from its end.
  big(() => tube(p, J.CHEST, [-0.35, 0.48, 0], [-0.41, 0.36, 0], 0.024, 0.018, COAT, 4, 1, 1, 0));
  tube(p, J.CHEST, [-0.405, 0.37, 0], [-0.42, 0.25, 0.01], 0.017, 0.008, SKIN, 4, 1, 1, 2);
  // Neck and head, low and forward: the neck in the collar, the long skull, the stop, the
  // muzzle, the jaw dropped on the teeth.
  const nk = big(() => tube(p, J.HEAD, [0.17, 0.48, 0], [0.33, 0.44, 0], 0.07, 0.055, COAT, 6, 1, 0.85, 0));
  band(p, nk, 0.55, 0.72, COLLAR, 1.08);
  bx(p, J.HEAD, 0.018, 0.022, 0.012, BUCKLE, 0.29, 0.452, 0.052, 0.3, 0, 0, '-z');
  bx(p, J.HEAD, 0.018, 0.026, 0.006, PAL.steel, 0.285, 0.39, 0.0, 0.3, 0, 0, '+y-y');
  onTube(p, nk, [0, 1, 0], 0.4, 0, 0.1, 0.05, HAIR, 0.003);
  const sk = big(() => tube(p, J.HEAD, [0.28, 0.45, 0], [0.4, 0.44, 0], 0.058, 0.052, COAT, 6, 1, 0.95, 1));
  onTube(p, sk, [0, 1, 0], 0.5, 0, 0.1, 0.05, HAIR, 0.003);
  // The muzzle, lipless, the upper teeth along it; the nose.
  const mz = big(() => tube(p, J.HEAD, [0.38, 0.445, 0], [0.5, 0.425, 0], 0.034, 0.026, SKIN, 5, 1, 1.05, 2));
  onTube(p, mz, [0, 1, 0], 0.4, 0, 0.1, 0.03, COAT, 0.003);
  bx(p, J.HEAD, 0.025, 0.022, 0.034, NOSE, 0.505, 0.428, 0, 0, 0, 0, '-x');
  plate(p, J.HEAD, [0.44, 0.405, 0], [0, -1, 0], 0.11, 0.04, MOUTH);
  // The lower jaw dropped, its own teeth, a dark tongue lolling out over it.
  tube(p, J.HEAD, [0.36, 0.4, 0], [0.48, 0.365, 0], 0.022, 0.017, COAT, 5, 1, 1.15, 2);
  plate(p, J.HEAD, [0.43, 0.385, 0], [0, 1, 0], 0.1, 0.026, MOUTH);
  strip(p, J.HEAD, [[0.4, 0.388, 0.004], [0.46, 0.383, 0.006], [0.5, 0.36, 0.01], [0.51, 0.33, 0.012]], 0.022, [0.2, 1, 0], TONGUE);
  for (const s of [1, -1]) {
    // Gums and teeth along each side, the canines long, top and bottom.
    plate(p, J.HEAD, [0.45, 0.41, 0.026 * s], [0, 0, s], 0.09, 0.012, GUM);
    plate(p, J.HEAD, [0.45, 0.402, 0.0275 * s], [0, 0, s], 0.08, 0.008, TEETH);
    plate(p, J.HEAD, [0.45, 0.384, 0.021 * s], [0, 0, s], 0.07, 0.007, TEETH);
    tube(p, J.HEAD, [0.485, 0.412, 0.02 * s], [0.49, 0.38, 0.022 * s], 0.006, 0.001, BONE, 3, 1, 1, 0);
    tube(p, J.HEAD, [0.47, 0.375, 0.017 * s], [0.472, 0.402, 0.019 * s], 0.005, 0.001, BONE, 3, 1, 1, 0);
    // The brow over a milky eye in a dark socket.
    bx(p, J.HEAD, 0.02, 0.015, 0.02, SOCKET, 0.395, 0.462, 0.04 * s, 0, 0, 0, s > 0 ? '-z' : '+z');
    bx(p, J.HEAD, 0.012, 0.012, 0.01, EYE, 0.4, 0.461, 0.047 * s, 0, 0, 0, s > 0 ? '-x-z' : '-x+z');
    bx(p, J.HEAD, 0.03, 0.012, 0.03, COAT, 0.385, 0.476, 0.035 * s, -0.2, 0, 0, '-y');
  }
  // Ears: the left up and pointed, the right torn and hanging.
  tube(p, J.HEAD, [0.315, 0.49, 0.04], [0.29, 0.56, 0.075], 0.022, 0.003, COAT, 3, 0.5, 1.4, 0);
  onTube(p, sk, [0, 0.5, 1], 0.3, 0, 0.03, 0.03, SHADE, 0.004);
  tube(p, J.HEAD, [0.315, 0.485, -0.045], [0.28, 0.43, -0.075], 0.02, 0.008, COAT, 3, 0.5, 1.4, 0);
  plate(p, J.HEAD, [0.3, 0.46, -0.066], [0, 0, -1], 0.02, 0.016, GORE);
  // Forelegs on the arm joints: the shoulder and upper arm in the coat, the elbow behind, the
  // forearm, the pastern angled forward, the paw of four toes and a dark pad.
  const paw = (j: number, x: number, z: number) => {
    tube(p, j, [x - 0.02, 0.022, z], [x + 0.045, 0.02, z], 0.024, 0.02, PAW, 4, 1.1, 1.25, 2);
    for (const q of [-1, 1]) bx(p, j, 0.02, 0.016, 0.02, PAW, x + 0.048, 0.01, z + q * 0.012, 0, 0, 0, '-y');
  };
  for (const s of [1, -1]) {
    const z = 0.078 * s;
    const ua = side(s, J.UARM_L, J.UARM_R), fa = side(s, J.FARM_L, J.FARM_R), th = side(s, J.THIGH_L, J.THIGH_R), sn = side(s, J.SHIN_L, J.SHIN_R);
    const UA = big(() => tube(p, ua, [0.19, 0.47, z], [0.15, 0.25, z], 0.05, 0.034, COAT, 6, 1, 0.8, 0));
    onTube(p, UA, [0, 0, s], 0.4, 0, 0.08, 0.035, s > 0 ? MANGE : COATD, 0.003, 0.3);
    bx(p, fa, 0.03, 0.03, 0.03, COAT, 0.125, 0.25, z, 0, 0, 0, '-y');
    const FA = big(() => tube(p, fa, [0.15, 0.26, z], [0.165, 0.07, z], 0.032, 0.023, side(s, COAT, SKIN), 5, 1, 1, 0));
    tube(p, fa, [0.163, 0.075, z], [0.175, 0.03, z], 0.019, 0.019, COAT, 4, 1, 1, 0);
    onTube(p, FA, [0, 0, s], 0.6, 0, 0.05, 0.02, side(s, SKIN, BLOOD), 0.003);
    paw(fa, 0.17, z);
    // Hind legs on the leg joints: the haunch, the gaskin down and back to the hock's point,
    // the cannon down to the paw.
    const TH = big(() => tube(p, th, [-0.27, 0.47, z], [-0.2, 0.27, z], 0.078, 0.042, COAT, 6, 1, 0.75, 0));
    onTube(p, TH, [0, 0.2, s], 0.35, 0, 0.1, 0.05, s > 0 ? COATD : MANGE, 0.003, 0.4);
    if (s < 0) wound(p, TH, [0, 0, -1], 0.5, 0, 0.06, 0.04, 0.6);
    big(() => tube(p, sn, [-0.2, 0.28, z], [-0.34, 0.15, z], 0.04, 0.026, side(s, COAT, SKIN), 5, 1, 1, 0));
    bx(p, sn, 0.026, 0.026, 0.022, BONE, -0.352, 0.155, z, 0.6);
    big(() => tube(p, sn, [-0.34, 0.16, z], [-0.285, 0.03, z], 0.022, 0.02, COAT, 4, 1, 1, 0));
    paw(sn, -0.29, z);
  }
  // A gallop: the forelegs nearly together, the hind legs half a stride behind them.
  const leg = (s: number, d: JointDef): JointDef => ({ ...d, misc: [0, 0.5, s, d.misc![3]], walk: [d.walk![0], d.walk![1] + (s > 0 ? 0 : 0.6), 0, d.walk![3]] as V4 });
  const fore: JointDef = { p: [0.19, 0.47, 0.078], walk: [0.6, 0, 0, 0], wind: [-0.6, 0, 0, 0], strike: [1.3, 0, 0, 0], die: [0.9, 0.3, 0, 0], misc: [0, 0.5, 1, 1] };
  const foreLo: JointDef = { p: [0.15, 0.26, 0.078], walk: [0, 0, 0, 0], flex: [-1.2, Math.PI / 2, 0, 0], wind: [1.2, 0, 0, 0], strike: [-0.3, 0, 0, 0], die: [-0.9, 0, 0, 0], misc: [0, 0.4, 1, 1] };
  const hind: JointDef = { p: [-0.27, 0.47, 0.078], walk: [0.55, Math.PI, 0, 0], wind: [0.55, 0, 0, 0], strike: [-0.9, 0, 0, 0], die: [-1.0, 0.3, 0, 0], misc: [0, 0.5, 1, 2] };
  const hindLo: JointDef = { p: [-0.2, 0.28, 0.078], walk: [0, Math.PI, 0, 0], flex: [0.9, Math.PI / 2, 0, 0], wind: [0.8, 0, 0, 0], strike: [-0.3, 0, 0, 0], die: [1.4, 0, 0, 0], misc: [0, 0.4, 1, 2] };
  const right = (d: JointDef): JointDef => ({ ...d, p: [d.p[0], d.p[1], -d.p[2]] });
  return rig(done(p), {
    [J.CHEST]: { p: [-0.27, 0.47, 0], walk: [0.12, Math.PI / 2, 0.04, 0], flex: [0, 0, 0.08, 0.02], wind: [-0.18, 0, 0, 0], strike: [0.25, 0, 0, 0], die: [0, 1.3, 0, 0], misc: [0.3, 0.3, 0, 0] },
    [J.HEAD]: { p: [0.19, 0.48, 0], walk: [0.14, 2.4, 0.05, -0.05], flex: [0, 0, 0, 0.1], wind: [-0.35, 0, 0, 0], strike: [0.45, 0, 0, 0], die: [-0.7, 0.4, 0, 0], misc: [0.4, 0.5, 0, 0] },
    [J.UARM_L]: leg(1, fore), [J.FARM_L]: leg(1, foreLo),
    [J.UARM_R]: right(leg(-1, fore)), [J.FARM_R]: right(leg(-1, foreLo)),
    [J.THIGH_L]: leg(1, hind), [J.SHIN_L]: leg(1, hindLo),
    [J.THIGH_R]: right(leg(-1, hind)), [J.SHIN_R]: right(leg(-1, hindLo)),
  }, { stride: 1.05, bob: 0.035, drop: 0.18, turn: 12, flinch: 1.2, scale: UNIT });
}

// The thrower: tall, rangy and gaunt in a torn canvas work jacket open on a shirt ripped over
// the ribs; shards of bone grow out of its back through the jacket, one torn out and the hole
// it left raw. The left arm grown long and thick out of a swollen shoulder, the sleeve split
// off it, a long jagged shard of its own bone gripped in that hand at its knee, bloody at the
// root; the right arm thin in its sleeve. It rears, the long arm back over its head, and
// throws.
export function hurler(): CreepRig {
  const p: RigPart[] = [];
  const JACKET = blend(PAL.canvasLight, PAL.khaki, 0.3), JACKETD = darker(PAL.canvas, 0.7), GREEN = PAL.deadSkinGreen, RIB = blend(PAL.deadSkinPale, PAL.bone, 0.5), BRUISE = blend(PAL.purple, PAL.bloodDark, 0.5), SHARD = blend(PAL.bone, PAL.khaki, 0.15), SHARDD = blend(PAL.bone, PAL.dirt, 0.45);
  const b: Body = { hip: 0.73, knee: 0.4, hz: 0.075, sh: [0, 1.14, 0.175], el: [0, 0.9, 0.185], wr: [0, 0.7, 0.19], waist: 0.79 };
  legs(p, b, 0.92, {});
  farMottle = true;
  pelvis(p, b, 0.115, 0.66, false);
  // The jacket, open on the shirt, hanging below the belt; its collar up, its hem torn.
  const top = b.sh[1] + 0.02;
  const lo = big(() => tube(p, J.CHEST, [0, b.waist - 0.14, 0], [0, b.waist + 0.14, 0], 0.135, 0.14, JACKET, 6, 0.68, 1, 0));
  const hi = big(() => tube(p, J.CHEST, [0, b.waist + 0.12, 0], [0.04, top - 0.01, 0], 0.145, 0.185, JACKET, 6, 0.62, 1, 2));
  // The upper back hunched round over the shoulder blades, the head hung forward of it.
  const hc: P3 = [-0.03, top - 0.08, 0], hr: P3 = [0.085, 0.085, 0.14];
  backBall(p, J.CHEST, hc, hr, JACKET, 3, 3);
  onBall(p, J.CHEST, hc, hr, [-1, 0.4, 0.5], 0.07, 0.05, JACKETD, 0.4);
  onBall(p, J.CHEST, hc, hr, [-1, 0.2, -0.4], 0.06, 0.05, GRIME, -0.3);
  rag(p, lo, 0, 0.11, JACKET, { m: 3, seed: 17 });
  // The canvas torn and filthy: whole panels of it grimed and soaked, a flap ripped off the
  // left front hanging, the back slit where the bone came through.
  mottle(p, lo, 3, 71, [GRIME, BLOOD, JACKETD], { len: 0.5, far: false });
  mottle(p, hi, 3, 72, [BLOOD, JACKETD, GRIME], { len: 0.45, far: false });
  rag(p, hi, 0.25, 0.07, JACKETD, { m: 2, seed: 4, keep: (o) => o.z > 0.4 });
  for (const T of [lo, hi]) onTube(p, T, [1, 0, 0], 0.5, 0, T === lo ? 0.27 : 0.21, 0.06, SHIRT, 0.002);
  // The shirt torn open on the gaunt belly: the ribs, the dark between them.
  onTube(p, lo, [1, 0, 0], 0.62, 0, 0.13, 0.05, SKIN, 0.004);
  for (const t of [0.48, 0.6, 0.72, 0.84]) {
    onTube(p, lo, [1, 0, 0], t, 0, 0.013, 0.11, RIB, 0.006);
    onTube(p, lo, [1, 0, 0], t + 0.05, 0, 0.012, 0.1, SHADE, 0.006);
  }
  onTube(p, hi, [1, 0, 0], 0.55, 0.02, 0.08, 0.04, BLOOD, 0.004, 0.3);
  onTube(p, lo, [1, 0, 0], 0.35, -0.05, 0.07, 0.035, CLOT, 0.006, -0.2);
  // The jacket's open edges, its pockets with their flaps, the seams.
  for (const s of [1, -1]) {
    for (const T of [lo, hi]) onTube(p, T, [1, 0, 0], 0.5, 0.25 * s, T === lo ? 0.27 : 0.21, 0.008, JACKETD, 0.004);
    bx(p, J.CHEST, 0.05, 0.06, 0.06, JACKETD, -0.02, top + 0.02, 0.06 * s, 0, 0.3 * s, 0, '-y');
    onTube(p, lo, [1, 0, 1.6 * s], 0.45, 0, 0.07, 0.07, JACKETD, 0.012);
    onTube(p, lo, [1, 0, 1.6 * s], 0.55, 0, 0.022, 0.075, JACKET, 0.015);
    onTube(p, hi, [0, 0, s], 0.5, 0, 0.18, 0.006, JACKETD, 0.004);
  }
  onTube(p, hi, [-1, 0, 0], 0.5, 0, 0.2, 0.006, JACKETD, 0.004);
  // Bone out of the back: shards splitting the jacket along the spine and over the shoulder
  // blades, bloody at the roots, a raw hole where one was torn out.
  for (const [y, z, lx, ly, lz, L] of [[1.08, 0.06, -0.6, 0.8, 0.3, 0.2], [1.0, -0.05, -0.8, 0.6, -0.25, 0.17], [0.94, 0.07, -0.9, 0.5, 0.35, 0.13], [1.1, -0.08, -0.5, 1, -0.4, 0.16], [1.16, 0.12, -0.3, 1, 0.5, 0.12]] as const) {
    const base: P3 = [-0.1, y, z], d = V([lx, ly, lz]).normalize(), tip = V(base).addScaledVector(d, L);
    const sh = () => tube(p, J.CHEST, base, arr(tip), 0.026, 0.003, SHARD, 4, 1, 1, 0);
    if (L >= 0.17) big(sh); else sh();
    plate(p, J.CHEST, [-0.107, y, z], [-1, 0, 0], 0.045, 0.035, GORE, 0.4);
    plate(p, J.CHEST, [-0.11, y + 0.005, z], [-1, 0, 0], 0.035, 0.02, CLOT, 0.4);
  }
  plate(p, J.CHEST, [-0.085, 0.88, -0.02], [-1, 0, 0], 0.05, 0.04, RIM, 0.3);
  plate(p, J.CHEST, [-0.088, 0.88, -0.02], [-1, 0, 0], 0.035, 0.028, GORE, 0.3);
  plate(p, J.CHEST, [-0.091, 0.88, -0.02], [-1, 0, 0], 0.016, 0.014, CLOT, 0.3);
  for (const [x, y, z] of [[-0.087, 0.98, 0.12], [-0.087, 0.86, 0.1]] as const) plate(p, J.CHEST, [x, y, z], [-1, 0, 0.2], 0.06, 0.03, JACKETD, 0.8);
  // The long arm's shoulder, swollen, the skin split over it.
  const shL: P3 = [0, 1.15, 0.205];
  big(() => ball(p, J.CHEST, 0.09, [0, 1.12, 0.17], [1.05, 1.15, 1], SKIN, 6, 4));
  plate(p, J.CHEST, [0.02, 1.215, 0.18], [0.3, 1, 0.3], 0.07, 0.04, RIM, 0.4);
  plate(p, J.CHEST, [0.02, 1.218, 0.18], [0.3, 1, 0.3], 0.05, 0.022, GORE, 0.4);
  plate(p, J.CHEST, [-0.02, 1.13, 0.235], [0, 0.2, 1], 0.012, 0.08, SHADE, 0.3);
  onBall(p, J.CHEST, [0, 1.12, 0.17], [0.0945, 0.1035, 0.09], [-0.3, 0.5, 1], 0.08, 0.06, GREEN, 0.3, 0.003);
  head(p, J.HEAD, 0.05, top - 0.025, 0.98, { jaw: 0.02, torn: true });
  // The long arm (left), bare and blotched to the knee, a forearm like a club, the shard of
  // bone in the fist, its root bloody, pointing forward and down.
  const elL: P3 = [0.02, 0.85, 0.235], wrL: P3 = [0.04, 0.53, 0.24];
  const { grip } = arm(p, 1, shL, elL, wrL, [0.068, 0.058], [0.062, 0.048], { hand: { k: 1.3, palm: [0, 0, -1], thumb: [1, 0, 0], curl: 1.25 } });
  // The long arm blotched and bruised, the elbow a knob of bone, bone breaking out along the
  // forearm's back.
  {
    const U = { j: J.UARM_L, a: shL, b: elL, ra: 0.068, rb: 0.058, n: 6, fx: 1, fz: 1 }, F = { j: J.FARM_L, a: elL, b: wrL, ra: 0.062, rb: 0.048, n: 6, fx: 1, fz: 1 };
    mottle(p, U, 3, 91, [GREEN, BRUISE, GREEN], { len: 0.4 });
    mottle(p, F, 3, 92, [GREEN, BRUISE, GORE], { len: 0.4, far: false });
    ball(p, J.FARM_L, 0.036, [elL[0] - 0.035, elL[1], elL[2]], [1, 1.1, 1], SKIN, 5, 3);
    onBall(p, J.FARM_L, [elL[0] - 0.035, elL[1], elL[2]], [0.036, 0.04, 0.036], [-1, 0, 0.3], 0.03, 0.025, RAW, 0.4);
    const fd = V(wrL).sub(V(elL)).normalize(), out = new THREE.Vector3(-1, 0, 0.4).normalize();
    out.addScaledVector(fd, -out.dot(fd)).normalize();
    for (const [t, h] of [[0.3, 0.07], [0.55, 0.09], [0.78, 0.06]] as const) {
      const base = V(lerp3(elL, wrL, t)).addScaledVector(out, 0.045);
      tube(p, J.FARM_L, arr(base), arr(base.clone().addScaledVector(out, h).addScaledVector(fd, -h * 0.5)), 0.014, 0.002, SHARD, 4, 1, 1, 0);
      plate(p, J.FARM_L, arr(base.clone().addScaledVector(out, 0.004)), arr(out), 0.03, 0.022, GORE);
    }
  }
  const g0 = grip.clone().addScaledVector(V([-0.4, 0.9, 0]).normalize(), 0.07), g1 = grip.clone().addScaledVector(V([0.55, -0.35, 0.05]).normalize(), 0.28);
  tube(p, J.FARM_L, arr(g0), arr(grip), 0.016, 0.022, GORE, 4, 1, 1, 1);
  big(() => tube(p, J.FARM_L, arr(grip.clone().addScaledVector(V([0.55, -0.35, 0.05]).normalize(), -0.06)), arr(g1), 0.03, 0.003, SHARD, 4, 1, 1, 0));
  const g2 = grip.clone().lerp(g1, 0.45).addScaledVector(V([0.2, 0.5, 0.1]).normalize(), 0.05);
  tube(p, J.FARM_L, arr(grip.clone().lerp(g1, 0.35)), arr(g2), 0.01, 0.002, SHARDD, 3, 1, 1, 0);
  // The thin arm in its sleeve, ragged at the cuff.
  const { F: Fr } = arm(p, -1, mir(b.sh, -1), mir(b.el, -1), mir(b.wr, -1), [0.045, 0.04], [0.04, 0.034], { cut: 1.9, sleeve: JACKET, hand: { k: 1.15, palm: [-0.3, 0, 1], thumb: [1, 0, 0], curl: 0.9 } });
  rag(p, Fr, 0.95, 0.025, JACKET, { m: 1, seed: 8, dir: 1 });
  // The long arm carried cocked, up and back with the shard over its shoulder (its rest -1.7,
  // was 0.12 hanging), the forearm upright; wind, strike and death are offsets from it, so the blow ends where it did.
  const longArm: JointDef = { p: shL, walk: [0.12, Math.PI + 0.4, -0.06, -1.7], flex: [0, 0, 0, 0.05], wind: [-0.6, -0.2, 0, 0], strike: [3.32, 0.1, 0, 0], die: [1.02, -0.3, 0, 0], misc: [-0.3, 0.7, 1, 1] };
  const bigLo: JointDef = { p: elL, walk: [0.08, Math.PI + 0.9, 0, -1.45], flex: [0.15, 1.1, 0, 0.03], wind: [-0.3, 0, 0, 0], strike: [1.55, 0, 0, 0], die: [1.55, 0, 0, 0], misc: [0, 0.7, 1, 1] };
  const small: JointDef = mirror({ p: b.sh, walk: [0.32, Math.PI + 0.4, -0.06, 0.12], flex: [0, 0, 0, 0.05], wind: [0.6, -0.3, 0, 0], strike: [-0.4, 0, 0, 0], die: [-0.8, -0.3, 0, 0], misc: [-0.4, 0.7, 1, 1] });
  const smallLo: JointDef = mirror({ p: b.el, walk: [0.15, Math.PI + 0.9, 0, 0.35], flex: [0.35, 1.1, 0, 0.03], wind: [0.4, 0, 0, 0], strike: [0.1, 0, 0, 0], die: [-0.2, 0, 0, 0], misc: [0, 0.5, 1, 1] });
  return rig(done(p), {
    [J.CHEST]: { p: [0, b.waist, 0], walk: [0.04, Math.PI / 2, 0.1, -0.3], flex: [0.06, 0.5, 0.16, 0.03], wind: [0.55, 0, -0.3, 0], strike: [-0.6, 0, 0.3, 0], die: [-0.7, 0, 0.2, 0], misc: [0.35, 0.3, 0, 0] },
    [J.HEAD]: { p: [0.04, top - 0.015, 0], walk: [0.07, 2.0, -0.1, 0.18], flex: [0, 0, 0, 0.06], wind: [0.4, 0, 0, 0], strike: [-0.5, 0, 0, 0], die: [-0.5, 0.3, 0, 0], misc: [0.5, 0.4, 0, 0] },
    [J.UARM_L]: longArm, [J.FARM_L]: bigLo, [J.UARM_R]: small, [J.FARM_R]: smallLo,
    ...legJoints(b, 0.36, 0.85, { rest: 0.08, knee: -0.12 }),
  }, { stride: 1.0, bob: 0.035, drop: 0.4, turn: 5, flinch: 0.9, scale: UNIT });
}
