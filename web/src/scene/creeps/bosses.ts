import * as THREE from 'three/webgpu';
import { box, dodeca, ico } from '../util';
import { J, rp, type RigPart } from '../rig';
import { PAL, blend, darker, lighter, stained } from '../palette';
import { type CreepRig, type JointDef, mirror, rig } from '../creepModels';

// The three bosses, built in metres against a 1.8 m survivor and stood at their true size:
// the abomination, several of the dead grown into one mass; the broodmother, a woman swollen
// round the brood she spills; the goliath, a giant of a man in what is left of a welder's and
// rigger's kit. Grounded body horror made of people and what they wore: dead skin, worn and
// bloodied clothes, one small true accent each, nothing that glows.
//
// They are large on screen, so they carry the picture's hand at its finest: the anatomy under
// the skin (muscle, shoulder blades, spine, ribs, folds, veins, cords), faces with sunk eyes,
// a brow, a jaw and separate teeth, hands with knuckles, fingers and nails, sutures and staples
// where flesh is joined, open wounds with a dark rim and a wet red depth, torn cloth with ragged
// edges, buckles and chains. Big surfaces are broken by form and by a mottled skin (ashen,
// grey-green, raw red), the details laid on them by casting a ray at the surface they sit on,
// so each lies flat on its face.
//
// The far model keeps the parts at least a tenth of the figure's height across (rig.ts
// farParts): the trunks, limbs and lumps. Every detail is smaller than that and drops out, and
// a long thin one (a vein, a seam, a strap) is laid as short pieces, each its own part.
const M = 1;

// Dead skin, from the picture: ashen, grey-green, the dark of the shaded side, blotched red.
const ASH = PAL.deadSkin, GREEN = PAL.deadSkinGreen, DUSK = PAL.deadSkinDark, PALE = PAL.deadSkinPale;
// Fresh blood held browner than the palette's, as the picture paints it.
const BLOOD = PAL.blood, GORE = blend(PAL.bloodFresh, PAL.blood, 0.4), CLOT = PAL.bloodDark, WET = 0x4a120c;
const SOCKET = PAL.ink, MOUTH = 0x2a1410, STITCH = PAL.inkWarm;
const TOOTH = blend(PAL.bone, PAL.dirt, 0.3), NAIL = blend(PAL.bone, PAL.deadSkinDark, 0.6), EYE = blend(PAL.bone, PAL.deadSkinGreen, 0.5);
const STAPLE = blend(PAL.steelLit, PAL.rust, 0.25), VEIN = blend(darker(PAL.deadSkinGreen, 0.55), PAL.purple, 0.3);

type V3 = [number, number, number];
type Vec = THREE.Vector3;
const Y = new THREE.Vector3(0, 1, 0);
const vec = (a: V3) => new THREE.Vector3(a[0], a[1], a[2]);

// The same figure every time: a fixed run of numbers for the ragged edges and the mottling.
let seed = 1;
function rnd(): number { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
const rr = (a: number, b: number) => a + (b - a) * rnd();

// Triangles from a flat list of corners.
function soup(out: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return g;
}
// A triangle turned to face n.
function tri(out: number[], a: Vec, b: Vec, c: Vec, n: Vec): void {
  const f = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
  if (f.dot(n) < 0) out.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
  else out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
}

// A plate in the local yz plane, facing +x, h tall and d across: two triangles.
function plateG(h: number, d: number): THREE.BufferGeometry {
  const y = h / 2, z = d / 2;
  return soup([0, -y, -z, 0, y, z, 0, -y, z, 0, -y, -z, 0, y, -z, 0, y, z]);
}
// g without the faces wholly below x = under: those sunk under the skin it is laid on.
function sunk(g: THREE.BufferGeometry, under: number): THREE.BufferGeometry {
  const pos = (g.index ? g.toNonIndexed() : g).getAttribute('position').array as Float32Array, out: number[] = [];
  for (let t = 0; t < pos.length; t += 9) if (Math.max(pos[t], pos[t + 3], pos[t + 6]) > under) for (let i = 0; i < 9; i++) out.push(pos[t + i]);
  return soup(out);
}
// A blotch facing +x: a ragged star of n triangles about its middle, r across, stretched sy
// up and sz across.
function blotchG(r: number, n = 6, jag = 0.4, sy = 1, sz = 1): THREE.BufferGeometry {
  const pts: Vec[] = [], out: number[] = [], o = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0);
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * i) / n + rr(-0.25, 0.25), k = r * (1 - jag * rnd());
    pts.push(new THREE.Vector3(0, Math.sin(t) * k * sy, -Math.cos(t) * k * sz));
  }
  for (let i = 0; i < n; i++) tri(out, o, pts[i], pts[(i + 1) % n], X);
  return soup(out);
}
// Cloth hanging from its top edge along z, w across and about len long, its bottom edge torn
// into n ragged teeth; facing +x, and both ways when `two`.
function ragG(w: number, len: number, n = 5, jag = 0.55, two = true): THREE.BufferGeometry {
  const out: number[] = [], X = new THREE.Vector3(1, 0, 0), Xn = new THREE.Vector3(-1, 0, 0);
  const L = Array.from({ length: n + 1 }, (_, i) => len * (i % 2 ? 1 - jag * rnd() : 0.75 + 0.25 * rnd()));
  for (let i = 0; i < n; i++) {
    const z0 = -w / 2 + (w * i) / n, z1 = -w / 2 + (w * (i + 1)) / n;
    const A = new THREE.Vector3(0, -L[i], z0), B = new THREE.Vector3(0, 0, z0), C = new THREE.Vector3(0, 0, z1), D = new THREE.Vector3(0, -L[i + 1], z1);
    tri(out, A, B, C, X); tri(out, A, C, D, X);
    if (two) { tri(out, A, B, C, Xn); tri(out, A, C, D, Xn); }
  }
  return soup(out);
}

// A frame at p: x out along n, y along `up` (as near as it can be), z across; turned `roll`
// about x.
function frame(p: Vec, n: Vec, up: Vec, roll = 0): THREE.Matrix4 {
  const x = n.clone().normalize();
  const y = up.clone().addScaledVector(x, -up.dot(x));
  if (y.lengthSq() < 1e-6) y.set(-x.y, x.x, 0).add(new THREE.Vector3(0.01, 0, 0.01));
  y.normalize();
  if (roll) y.applyAxisAngle(x, roll);
  const z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(p);
}

// A shape's triangles, to find where a ray from inside it comes out.
class Surf {
  private t: Vec[] = [];
  constructor(g: THREE.BufferGeometry) {
    const p = g.getAttribute('position') as THREE.BufferAttribute, idx = g.index;
    const n = idx ? idx.count : p.count;
    for (let i = 0; i < n; i++) this.t.push(new THREE.Vector3().fromBufferAttribute(p, idx ? idx.getX(i) : i));
  }
  hit(o: Vec, d: Vec): { p: Vec; n: Vec } {
    const ray = new THREE.Ray(o, d.clone().normalize()), at = new THREE.Vector3();
    let best = Infinity, p = o.clone(), n = ray.direction.clone();
    for (let i = 0; i < this.t.length; i += 3) {
      const a = this.t[i], b = this.t[i + 1], c = this.t[i + 2];
      if (!ray.intersectTriangle(a, b, c, false, at)) continue;
      const dd = at.distanceTo(o);
      if (dd < best) { best = dd; p = at.clone(); n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize(); }
    }
    if (n.dot(ray.direction) < 0) n.negate();
    return { p, n };
  }
}

// Something details are laid on: a ray from inside it (o) outwards (d) at (u, w), and which way
// is up along its surface there. A lump takes (azimuth from +x towards +z, elevation); a limb
// (how far from a to b, the angle round it from its front towards +z).
interface Body { s: Surf; o(u: number, w: number): Vec; d(u: number, w: number): Vec; up(u: number, w: number): Vec }

class Kit {
  p: RigPart[] = [];
  j: number = J.CHEST;
  // The far model's cut, a tenth of the figure's height: a part at least this big is kept
  // there; and how many sides a limb has in it.
  cut = Infinity;
  farN = 5;
  // While set, the faces of big fine lumps and trunks are coloured in patches from these: a
  // skin broken by raw and dark facets, cloth soaked and grimed in places. `share` of the
  // surface takes them.
  vary: number[] | null = null;
  share = 0.35;
  // Below `low` a fine surface goes darker, by `lowK` at the ground: the underside in shade and
  // grime.
  low = -Infinity;
  lowK = 0.78;
  tone(c: number, x: number, y: number, z: number): number {
    if (this.vary) {
      const n = Math.sin(x * 5.3 + y * 1.7) * Math.sin(y * 4.1 - z * 2.3) + Math.sin(z * 6.7 + x * 2.9) * 0.6;
      if ((n + 1.6) / 3.2 >= 1 - this.share) {
        // Which colour, by a second slow wave: a patch runs across many facets, so the
        // surface breaks into blotches, not a checker of single triangles.
        const m = Math.sin(x * 2.3 - z * 1.9 + 1.3) * Math.sin(y * 3.1 + z * 1.4) + 0.5 * Math.sin(x * 1.7 + y * 2.6 - z * 3.3);
        c = this.vary[Math.min(this.vary.length - 1, Math.max(0, Math.floor(((m + 1.5) / 3) * this.vary.length)))];
      }
    }
    if (y < this.low) c = darker(c, 1 - (1 - this.lowK) * Math.min(1, (this.low - y) / this.low));
    return c;
  }
  on(j: number): this { this.j = j; return this; }
  add(geo: THREE.BufferGeometry, c: number, m?: THREE.Matrix4): this {
    if (m) geo.applyMatrix4(m);
    this.p.push(rp(this.j, { geo, color: c }));
    return this;
  }
  // A detail: its triangles in parts each under the far model's cut, so it drops out there.
  addD(geo: THREE.BufferGeometry, c: number, m?: THREE.Matrix4): this {
    if (m) geo.applyMatrix4(m);
    if (geo.index) geo = geo.toNonIndexed();
    const pos = geo.getAttribute('position').array as Float32Array, b = new THREE.Box3(), v = new THREE.Vector3(), sz = new THREE.Vector3();
    let out: number[] = [];
    const flush = () => { if (out.length) this.add(soup(out), c); out = []; b.makeEmpty(); };
    for (let t = 0; t < pos.length / 9; t++) {
      const tb = b.clone();
      for (let i = 0; i < 3; i++) tb.expandByPoint(v.fromArray(pos, t * 9 + i * 3));
      if (out.length && Math.max(...tb.getSize(sz).toArray()) >= this.cut * 0.95) { flush(); for (let i = 0; i < 3; i++) b.expandByPoint(v.fromArray(pos, t * 9 + i * 3)); }
      else b.copy(tb);
      for (let i = 0; i < 9; i++) out.push(pos[t * 9 + i]);
    }
    flush();
    return this;
  }
  // A box at (x, y, z), turned by (rx, ry, rz).
  box(w: number, h: number, d: number, c: number, x: number, y: number, z = 0, rx = 0, ry = 0, rz = 0): this {
    return this.add(box(w, h, d), c, mat([x, y, z], rx, ry, rz));
  }
  // A limb or trunk from a to b, r0 thick at a and r1 at b, n-sided, its depth (x) `flat` of
  // its breadth; its ends open (they are inside a joint) unless capped: `cap` 1 closes the a
  // end, 2 the b end, 3 both. Returns the limb, to lay details on.
  seg(a: V3, b: V3, r0: number, r1: number, c: number, n = 6, flat = 1, cap = 0): Body {
    return this.trunk(a, b, r0, r1, c, n, flat, cap, false);
  }
  // A trunk: the same, but where it is big enough to stay in the far model, a plain prism of
  // farN sides there, and up close the fine one over it, laid as pieces under the cut.
  trunk(a: V3, b: V3, r0: number, r1: number, c: number, n = 8, flat = 1, cap = 0, fine = true): Body {
    const A = vec(a), B = vec(b);
    const d = B.clone().sub(A), len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(Y, d.clone().normalize());
    const m = new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    const R = Math.max(r0, r1);
    if (!fine || Math.max(len, 2 * R) < this.cut || n <= this.farN) {
      const g = prism(r0, r1, len, n, flat, cap);
      this.add(g, c, m);
      return limbBody(g, A, B);
    }
    while (2 * R * Math.sin(Math.PI / n) >= this.cut * 0.9) n++;
    const k = Math.cos(Math.PI / n) * 0.97;
    this.add(prism(r0 * k, r1 * k, len, this.farN, flat, cap), c, m);
    const g = prism(r0, r1, len, n, flat, 0);
    g.applyMatrix4(m);
    const pos = g.getAttribute('position').array as Float32Array, rows = Math.ceil(len / (this.cut * 0.8));
    for (let i = 0; i < n; i++) {
      // Each face, cut across into rows.
      const at = (t: number) => Array.from(pos.slice(t * 9, t * 9 + 9));
      const [a0, a1, a2] = [at(2 * i).slice(0, 3), at(2 * i).slice(3, 6), at(2 * i).slice(6, 9)];
      const a3 = at(2 * i + 1).slice(6, 9);
      // lo i, lo j, hi j, hi i
      const P = [a0, a1, a2, a3].map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      for (let r = 0; r < rows; r++) {
        const t0 = r / rows, t1 = (r + 1) / rows, out: number[] = [];
        const l0 = P[0].clone().lerp(P[3], t0), l1 = P[1].clone().lerp(P[2], t0), h1 = P[1].clone().lerp(P[2], t1), h0 = P[0].clone().lerp(P[3], t1);
        for (const v of [l0, l1, h1, l0, h1, h0]) out.push(v.x, v.y, v.z);
        const m = l0.clone().add(h1).multiplyScalar(0.5);
        this.addD(soup(out), this.tone(c, m.x, m.y, m.z));
      }
    }
    return limbBody(g, A, B);
  }
  // The same in `k` pieces end to end: a limb too small to keep in the far model.
  limb(a: V3, b: V3, r0: number, r1: number, c: number, n = 5, k = 2): this {
    const at = (t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    for (let i = 0; i < k; i++) this.seg(at(i / k), at((i + 1) / k), r0 + (r1 - r0) * i / k, r0 + (r1 - r0) * (i + 1) / k, c, n);
    return this;
  }
  // A lump of flesh: a dodecahedron (`det` -1), or an icosahedron of detail det, stretched to
  // (sx, sy, sz) and turned. Returns it, to lay details on.
  lump(r: number, c: number, x: number, y: number, z: number, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0, det = 0): Body {
    const m = mat([x, y, z], rx, ry, rz), R = r * Math.max(sx, sy, sz);
    let g: THREE.BufferGeometry;
    if (det >= 0 && 2 * R >= this.cut && this.cut < Infinity) {
      // A big round lump: in the far model a plain icosahedron inside it; up close one fine
      // enough that each face is under the far model's cut, laid face by face.
      // Its underside, which only the ground sees, is left to the plain one.
      while (det < 3 && (1.1 * R) / (det + 1) >= this.cut * 0.92) det++;
      this.add(ico(r * 0.9, 0).scale(sx, sy, sz), c, m);
      g = ico(r, det).scale(sx, sy, sz).applyMatrix4(m);
      const pos = g.getAttribute('position').array as Float32Array, a = new THREE.Vector3(), b = new THREE.Vector3(), cc = new THREE.Vector3();
      for (let t = 0; t < pos.length / 9; t++) {
        a.fromArray(pos, t * 9); b.fromArray(pos, t * 9 + 3); cc.fromArray(pos, t * 9 + 6);
        const nrm = b.clone().sub(a).cross(cc.clone().sub(a)).normalize();
        if (nrm.y < -0.4) continue;
        this.addD(soup(Array.from(pos.slice(t * 9, t * 9 + 9))), this.tone(c, (a.x + b.x + cc.x) / 3, (a.y + b.y + cc.y) / 3, (a.z + b.z + cc.z) / 3));
      }
      g.applyMatrix4(m.clone().invert());
    } else {
      g = det < 0 ? dodeca(r) : ico(r, det);
      g.scale(sx, sy, sz);
      this.add(g, c, m);
      g = g.clone().applyMatrix4(m.clone().invert());
    }
    const O = new THREE.Vector3(x, y, z), e = new THREE.Euler(rx, ry, rz), s = new Surf(g.clone().applyMatrix4(m));
    return {
      s,
      o: () => O,
      d: (a, el) => new THREE.Vector3(sx * Math.cos(el) * Math.cos(a), sy * Math.sin(el), sz * Math.cos(el) * Math.sin(a)).applyEuler(e),
      up: () => Y,
    };
  }
  // An old-style lump call: (r, c, x, y, z, sx, sy, sz, rx, ry, rz, small): small is an
  // icosahedron, else a dodecahedron.
  blob(r: number, c: number, x: number, y: number, z: number, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0, small = false): this {
    this.lump(r, c, x, y, z, sx, sy, sz, rx, ry, rz, small ? 0 : -1);
    return this;
  }
  // Geometry g, built facing +x, laid on b's surface at (u, w): lifted `lift` off it, turned
  // `roll` about the surface's normal.
  lay(b: Body, u: number, w: number, g: THREE.BufferGeometry, c: number, roll = 0, lift = 0.006): this {
    const h = b.s.hit(b.o(u, w), b.d(u, w));
    return this.addD(g, c, frame(h.p.addScaledVector(h.n, lift), h.n, b.up(u, w), roll));
  }
  // A plate, a blotch, a box sunk half into the surface.
  pl(b: Body, u: number, w: number, h: number, d: number, c: number, roll = 0, lift = 0.006): this { return this.lay(b, u, w, plateG(h, d), c, roll, lift); }
  bl(b: Body, u: number, w: number, r: number, c: number, sy = 1, sz = 1, roll = 0, lift = 0.006): this { return this.lay(b, u, w, blotchG(r, 6, 0.4, sy, sz), c, roll, lift); }
  bx(b: Body, u: number, w: number, t: number, h: number, d: number, c: number, roll = 0, sink = 0.4): this {
    const g = box(t, h, d); g.translate(t * (0.5 - sink), 0, 0);
    return this.lay(b, u, w, sunk(g, -0.2 * t), c, roll, 0);
  }
  // A swelling under the skin: an icosahedron r across, (sx, sy, sz) along the normal, up and
  // across, sunk `sink` of its depth into the surface.
  bulge(b: Body, u: number, w: number, r: number, c: number, sx: number, sy: number, sz: number, roll = 0, sink = 0.55): this {
    const g = ico(r, 0); g.scale(sx, sy, sz); g.translate(r * sx * (1 - 2 * sink), 0, 0);
    return this.lay(b, u, w, sunk(g, -0.3 * r * sx), c, roll, 0);
  }
  // Points along b's surface through (u, w) pairs, `k` steps a span, and their normals.
  path(b: Body, pts: [number, number][], k = 2, lift = 0.008): { p: Vec[]; n: Vec[] } {
    const P: Vec[] = [], N: Vec[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      for (let s = 0; s < k + (i === pts.length - 2 ? 1 : 0); s++) {
        const t = s / k, u = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, w = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t;
        const h = b.s.hit(b.o(u, w), b.d(u, w));
        P.push(h.p.addScaledVector(h.n, lift)); N.push(h.n);
      }
    }
    return { p: P, n: N };
  }
  // A ribbon `wd` wide along those points: a vein, a seam, a crease, a strap; each piece its
  // own part, so the far model drops them.
  rib(b: Body, pts: [number, number][], wd: number, c: number, k = 2, lift = 0.008, taper = 1): this {
    const { p, n } = this.path(b, pts, k, lift);
    return this.ribbon(p, n, wd, c, taper);
  }
  ribbon(p: Vec[], n: Vec[], wd: number, c: number, taper = 1): this {
    const side = (i: number) => {
      const t = p[Math.min(i + 1, p.length - 1)].clone().sub(p[Math.max(i - 1, 0)]);
      const w = wd * (1 + (taper - 1) * (i / Math.max(1, p.length - 1)));
      return t.cross(n[i]).normalize().multiplyScalar(w / 2);
    };
    for (let i = 0; i < p.length - 1; i++) {
      const s0 = side(i), s1 = side(i + 1), out: number[] = [], nn = n[i].clone().add(n[i + 1]);
      const a = p[i].clone().sub(s0), bb = p[i].clone().add(s0), c1 = p[i + 1].clone().add(s1), d = p[i + 1].clone().sub(s1);
      tri(out, a, bb, c1, nn); tri(out, a, c1, d, nn);
      this.add(soup(out), c);
    }
    return this;
  }
  // A seam where flesh was joined: a dark cut, crossed by stitches and, `staples`, by staples.
  suture(b: Body, pts: [number, number][], n: number, wd: number, staples = false): this {
    const { p, n: N } = this.path(b, pts, Math.max(2, Math.ceil(n / (pts.length - 1))), 0.008);
    // The bruised, bloody skin either side of the seam, then the wet split itself.
    const h = this.path(b, pts, 2, 0.004);
    this.ribbon(h.p, h.n, wd * 1.1, blend(CLOT, BLOOD, 0.45));
    this.ribbon(p, N, wd * 0.3, WET);
    for (let i = 0; i < p.length; i++) {
      if (i === 0 || i === p.length - 1) continue;
      const t = p[i + 1].clone().sub(p[i - 1]).normalize();
      const g = staples && i % 2 ? plateG(wd * 0.2, wd * 1.1) : plateG(wd * 0.16, wd * 1.2);
      this.add(g, staples && i % 2 ? STAPLE : STITCH, frame(p[i].clone().addScaledVector(N[i], 0.004), N[i], t, 0.25 * (i % 2 ? 1 : -1)));
    }
    return this;
  }
  // An open wound: a dark rim, raw red, a wet dark depth; r across.
  wound(b: Body, u: number, w: number, r: number, sy = 1, sz = 1, roll = 0): this {
    // Each layer a little off the last and raggeder, so it reads as torn flesh, not a target.
    const j = () => rr(-0.25, 0.25) * r;
    this.lay(b, u, w, blotchG(r * 2.1, 7, 0.65, sy * rr(0.8, 1.2), sz), blend(CLOT, BLOOD, 0.5), roll + rr(-0.4, 0.4), 0.003);
    this.lay(b, u, w, blotchG(r, 7, 0.5, sy, sz).translate(0, j(), j()), CLOT, roll, 0.006);
    this.lay(b, u, w, blotchG(r * 0.72, 6, 0.5, sy, sz).translate(0, j(), j()), GORE, roll + rr(-0.3, 0.3), 0.011);
    return this.lay(b, u, w, blotchG(r * 0.4, 5, 0.45, sy, sz).translate(0, j(), j()), WET, roll, 0.015);
  }
  // Skin mottled over b: n blotches about (u, w) within (du, dw), in the colours given.
  mottle(b: Body, u: number, w: number, du: number, dw: number, n: number, r: number, cs: number[]): this {
    for (let i = 0; i < n; i++) this.lay(b, u + rr(-du, du), w + rr(-dw, dw), blotchG(r * rr(0.5, 1.15), 5, 0.55, rr(0.6, 1.2), rr(0.8, 1.6)), cs[i % cs.length], rr(0, 3), 0.006);
    return this;
  }
  // Parts built about the origin by f, then all moved by m: a head set at a slant.
  group(m: THREE.Matrix4, f: (k: Kit) => void): this {
    const k = new Kit().on(this.j);
    k.cut = this.cut / m.getMaxScaleOnAxis(); k.farN = this.farN;
    f(k);
    for (const q of k.p) { q.geo.applyMatrix4(m); this.p.push(q); }
    return this;
  }
}

// A limb from A to B, as a body to lay details on: its front is +x as near as the limb allows.
function limbBody(g: THREE.BufferGeometry, A: Vec, B: Vec): Body {
  const s = new Surf(g), ax = B.clone().sub(A).normalize();
  let f = new THREE.Vector3(1, 0, 0).addScaledVector(ax, -ax.x);
  if (f.lengthSq() < 1e-3) f = new THREE.Vector3(0, 1, 0).addScaledVector(ax, -ax.y);
  f.normalize();
  const sd = new THREE.Vector3().crossVectors(ax, f);
  if (sd.z < 0 || (Math.abs(sd.z) < 1e-3 && sd.y < 0)) sd.negate();
  const up = A.clone().sub(B).normalize();
  return {
    s,
    o: (t) => A.clone().lerp(B, t),
    d: (_t, a) => f.clone().multiplyScalar(Math.cos(a)).addScaledVector(sd, Math.sin(a)),
    up: () => up,
  };
}

// An n-sided prism along y, h long, r0 across at the bottom and r1 at the top, its x `flat` of
// its z; a closed end a fan of n - 2 triangles (three's cylinder spends n on it).
function prism(r0: number, r1: number, h: number, n: number, flat: number, cap: number): THREE.BufferGeometry {
  const ring = (r: number, y: number) => Array.from({ length: n }, (_, i) => {
    const t = (2 * Math.PI * i) / n + Math.PI / n;
    return [r * Math.cos(t) * flat, y, -r * Math.sin(t)];
  });
  const lo = ring(r0, -h / 2), hi = ring(r1, h / 2), out: number[] = [];
  const t3 = (...v: number[][]) => { for (const p of v) out.push(p[0], p[1], p[2]); };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    t3(lo[i], lo[j], hi[j]);
    t3(lo[i], hi[j], hi[i]);
  }
  for (let i = 1; i < n - 1; i++) {
    if (cap & 1) t3(lo[0], lo[i + 1], lo[i]);
    if (cap & 2) t3(hi[0], hi[i], hi[i + 1]);
  }
  return soup(out);
}

function mat(at: V3, rx = 0, ry = 0, rz = 0, s = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(vec(at), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s));
}

// A plate at p facing n, its height along `up`.
function plateAt(k: Kit, p: V3, n: V3, up: V3, h: number, d: number, c: number): void {
  k.add(plateG(h, d), c, frame(vec(p), vec(n), vec(up)));
}

// A head of the dead about its neck's base at the origin, facing +x, 0.28 m tall at s = 1: the
// skull, a brow over sunk sockets and dull eyes, cheekbones over hollow cheeks, a nose, the
// jaw hung open on separate teeth, the cords of the neck, ears, what is left of the hair.
interface HeadOpts { skin: number; hair?: number | null; s?: number; gape?: number; ears?: boolean; teeth?: number; bald?: boolean; det?: number; neck?: boolean; buried?: boolean }
function head(k: Kit, o: HeadOpts): Body {
  const s = o.s ?? 1, q = (v: number) => v * s, sk = o.skin, sh = darker(sk, 0.72), lit = lighter(sk, 0.1), hol = darker(sk, 0.55);
  const gape = o.gape ?? 1, gy = q(0.024 * gape), X: V3 = [1, 0, 0], U: V3 = [0, 1, 0];
  // The neck and its cords, unless it is sunk in flesh.
  if (o.neck !== false) k.seg([0, 0, 0], [q(0.02), q(0.09), 0], q(0.056), q(0.05), sh, 6);
  if (o.neck !== false) for (const z of [1, -1]) k.seg([q(0.045), q(-0.01), z * q(0.012)], [q(0.012), q(0.11), z * q(0.05)], q(0.013), q(0.011), sk, 4);
  // The skull, and the face's flat front.
  const skull = k.lump(q(0.112), sk, 0, q(0.168), 0, 1.0, 1.05, 0.84, 0, 0, 0, o.det ?? 0);
  k.box(q(0.07), q(0.085), q(0.112), sk, q(0.07), q(0.122), 0);
  // The brow overhanging the sockets, the dull eyes deep in them.
  k.box(q(0.045), q(0.026), q(0.13), lit, q(0.106), q(0.172), 0, 0, 0, -0.25);
  for (const z of [1, -1]) {
    plateAt(k, [q(0.1065), q(0.146), z * q(0.034)], X, U, q(0.044), q(0.05), SOCKET);
    plateAt(k, [q(0.108), q(0.145), z * q(0.036)], X, U, q(0.011), q(0.016), EYE);
    // A cheekbone, and the hollow under it.
    plateAt(k, [q(0.1065), q(0.122), z * q(0.047)], [1, 0.5, z * 0.4], U, q(0.02), q(0.036), lit);
    plateAt(k, [q(0.1065), q(0.101), z * q(0.043)], [1, 0, z * 0.3], U, q(0.03), q(0.024), hol);
    // An ear, flat to the skull.
    if (o.ears !== false) k.box(q(0.03), q(0.056), q(0.016), sh, q(0.004), q(0.142), z * q(0.093), z * 0.15, 0, -0.1);
  }
  if (o.hair !== null && o.hair !== undefined) {
    const h = o.hair;
    k.box(q(0.18), q(0.045), q(0.17), h, q(-0.012), q(0.255), 0, 0, 0, 0.1);
    k.box(q(0.06), q(0.13), q(0.17), h, q(-0.086), q(0.182), 0);
    for (const [x, z, a] of [[0.05, 0.045, 0.4], [-0.04, -0.06, -0.5]]) k.box(q(0.06), q(0.03), q(0.035), h, q(x), q(0.272), q(z), a, 0, 0.2);
  } else if (o.bald) {
    // A bald crown, blotched.
    k.box(q(0.05), q(0.012), q(0.04), darker(sk, 0.8), q(0.02), q(0.282), q(0.03), 0, 0.4, 0.1);
  }
  // The nose, its holes.
  k.box(q(0.03), q(0.052), q(0.024), sk, q(0.118), q(0.136), 0, 0, 0, -0.3);
  // Sunk in flesh to the eyes: nothing below the nose shows.
  if (o.buried) return skull;
  plateAt(k, [q(0.1315), q(0.111), 0], X, U, q(0.009), q(0.022), SOCKET);
  // The mouth: dark inside, the upper teeth, the jaw hung open with the lower.
  plateAt(k, [q(0.1175), q(0.093) - gy / 2, 0], X, U, q(0.028) + gy, q(0.072), MOUTH);
  const n = o.teeth ?? 6;
  for (let i = 0; i < n; i++) {
    if (i === 2 || rnd() < 0.12) continue;
    const z = q(-0.029 + (0.058 * i) / (n - 1));
    plateAt(k, [q(0.1185), q(0.0975) - q(0.004) * rnd(), z], X, U, q(0.013 + 0.006 * rnd()), q(0.0085), i % 3 ? TOOTH : darker(TOOTH, 0.75));
  }
  k.box(q(0.1), q(0.03), q(0.098), sh, q(0.092), q(0.071) - gy, 0, 0, 0, 0.12 * gape);
  for (let i = 0; i < n - 1; i++) {
    if (i === 3) continue;
    const z = q(-0.024 + (0.048 * i) / (n - 2));
    plateAt(k, [q(0.1205), q(0.088) - gy, z], X, U, q(0.012), q(0.008), TOOTH);
  }
  // Blood run from the mouth's corner down the chin.
  plateAt(k, [q(0.1305), q(0.064) - gy, q(0.014)], X, U, q(0.04), q(0.016), BLOOD);
  return skull;
}

// A hand from the wrist at the origin, the fingers forward along +x, the palm down, its thumb
// towards -z for `side` 1 (a left hand) and +z for -1, s = 1 a man's. curl 0 is flat and 1 a
// fist; spread fans the fingers. Knuckles, two-jointed fingers, nails.
function hand(k: Kit, skin: number, s = 1, curl = 0.5, spread = 0.15, side = 1, nail = NAIL, long = 1): void {
  const q = (v: number) => v * s, sh = darker(skin, 0.8), lit = lighter(skin, 0.1);
  k.box(q(0.1), q(0.034), q(0.086), skin, q(0.048), 0, 0);
  k.box(q(0.022), q(0.03), q(0.088), lit, q(0.096), q(0.004), 0);
  const L = [0.075, 0.085, 0.08, 0.062];
  for (let i = 0; i < 4; i++) {
    const z = side * q(0.032 - 0.0213 * i), yaw = side * spread * (1.5 - i) * 0.6, len = q(L[i] * long);
    const c1 = curl * 1.1 + 0.1, c2 = curl * 2.0 + 0.15;
    const d1 = new THREE.Vector3(Math.cos(c1) * Math.cos(yaw), -Math.sin(c1), Math.cos(c1) * Math.sin(yaw));
    const d2 = new THREE.Vector3(Math.cos(c2) * Math.cos(yaw), -Math.sin(c2), Math.cos(c2) * Math.sin(yaw));
    const p0 = new THREE.Vector3(q(0.1), 0, z), p1 = p0.clone().addScaledVector(d1, len * 0.55), p2 = p1.clone().addScaledVector(d2, len * 0.45);
    k.seg(p0.toArray() as V3, p1.toArray() as V3, q(0.012), q(0.011), skin, 3);
    k.seg(p1.toArray() as V3, p2.toArray() as V3, q(0.011), q(0.009), i % 2 ? skin : sh, 3, 1, 2);
    // The nail on the finger's back, near its tip.
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(d2, -d2.y).normalize();
    const back = new THREE.Vector3().crossVectors(d2, new THREE.Vector3(-Math.sin(yaw), 0, Math.cos(yaw))).normalize();
    if (back.dot(up) < 0) back.negate();
    k.add(plateG(q(0.016), q(0.013)), nail, frame(p1.clone().lerp(p2, 0.72).addScaledVector(back, q(0.0085)), back, d2));
  }
  // The thumb.
  const t0 = new THREE.Vector3(q(0.03), q(-0.006), -side * q(0.04)), t1 = new THREE.Vector3(q(0.065), q(-0.014 - 0.02 * curl), -side * q(0.068));
  const t2 = t1.clone().add(new THREE.Vector3(q(0.035 * (1 - curl * 0.5)), q(-0.018 * (0.4 + curl)), side * q(0.012 * curl)));
  k.seg(t0.toArray() as V3, t1.toArray() as V3, q(0.015), q(0.013), skin, 3);
  k.seg(t1.toArray() as V3, t2.toArray() as V3, q(0.012), q(0.01), sh, 3, 1, 2);
  k.add(plateG(q(0.015), q(0.013)), nail, frame(t1.clone().lerp(t2, 0.7).add(new THREE.Vector3(0, q(0.009), 0)), Y, t2.clone().sub(t1)));
}

// A bare foot from the ankle at the origin, the toes along +x: the heel, the sole, five toes
// with their nails.
function foot(k: Kit, skin: number, s = 1, side = 1): void {
  const q = (v: number) => v * s, sh = darker(skin, 0.8);
  k.box(q(0.1), q(0.07), q(0.085), skin, q(0.02), q(-0.045), 0);
  k.box(q(0.12), q(0.05), q(0.095), skin, q(0.115), q(-0.055), 0, 0, 0, -0.15);
  k.box(q(0.05), q(0.03), q(0.1), sh, q(0.02), q(-0.075), 0);
  for (let i = 0; i < 5; i++) {
    const z = side * q(-0.038 + 0.019 * i), l = q(i === 0 ? 0.045 : 0.035 - 0.003 * i), w = q(i === 0 ? 0.024 : 0.016);
    k.box(l, q(0.022), w, i % 2 ? sh : skin, q(0.19) + l / 2 - q(0.006 * i), q(-0.07), z);
    plateAt(k, [q(0.19) + l - q(0.006 * i) - q(0.008), q(-0.058), z], [0.3, 1, 0], [1, 0, 0], q(0.012), w * 0.8, NAIL);
  }
}

// The left limb joint and its right twin: the right is filled in by `rig` from the left.
const L = (s: number, l: number, r: number) => (s > 0 ? l : r);

// ---------------------------------------------------------------------------------------
// The abomination: four or five of the dead grown into one heap, hunched over two legs that
// were never the same person's. A man in a white shirt with bloody hand prints on it leads,
// leaning out of the front; a body in a flannel shirt is fused across its left side, a bare
// back lies across its shoulders, a denim jacket's upside down in its back with a leg
// in jeans still kicking up out of it. Heads sunk into the shoulders, arms everywhere: two
// long ones it knuckles along on, one raised over the top, one grabbing out of its right
// flank, one hanging dead down its back in the sleeve of a nurse's teal scrubs, its one true
// colour. Where one body grows into the next the flesh is stitched and stapled, bruised and
// bloody round the seams; the heap is ashen, patched a shade lighter or darker, darker low
// down, ribbed, veined, split and stabbed.
export function abomination(): CreepRig {
  seed = 11;
  const k = new Kit();
  k.cut = 0.335;
  const SHIRT = stained(PAL.shirtWhite, BLOOD, 0.1), SHIRT2 = darker(SHIRT, 0.78), PLAID = PAL.plaid, PLAID2 = darker(PAL.plaid, 0.62);
  const JACKET = PAL.denim, JACKET2 = darker(JACKET, 0.7), JEANS = PAL.denimDark, KHAKI = PAL.khaki, HOODIE = blend(PAL.olive, PAL.wool, 0.4), HOODIE2 = darker(HOODIE, 0.72);
  // One ashen skin, a shade darker than the leader's shirt so he stands out of it; its patches
  // close to it, the red kept for the wounds and seams.
  const FLESH = darker(blend(ASH, GREEN, 0.45), 0.64), RAW = blend(DUSK, BLOOD, 0.35), FLESH_LIT = lighter(FLESH, 0.1), FOLD = darker(FLESH, 0.62);
  const PATCH = [darker(FLESH, 0.78), lighter(FLESH, 0.07), blend(FLESH, DUSK, 0.6), blend(FLESH, BLOOD, 0.35)];
  k.low = 1.7;
  // The dead arms over the top and down the back: paler than the heap, not white.
  const WAN = darker(blend(PALE, ASH, 0.35), 0.68);
  const CORE: V3 = [-0.2, 1.95, 0], CR: V3 = [0.9, 0.82, 1.0];

  // Legs: on the left a man's in jeans and a work boot, the knee worn through; on the right a
  // bigger one's in work trousers torn off at the knee, bare and veined to the foot.
  for (const s of [1, -1]) {
    const z = 0.5 * s;
    k.on(L(s, J.THIGH_L, J.THIGH_R));
    const th = k.seg([0, 1.2, z], [0.06, 0.56, z], 0.34, 0.27, s > 0 ? JEANS : KHAKI, 6);
    k.rib(th, [[0.1, 1.5 * s], [0.9, 1.5 * s]], 0.025, darker(s > 0 ? JEANS : KHAKI, 0.7), 2);
    k.pl(th, 0.35, 0.5 * s, 0.24, 0.14, darker(s > 0 ? JEANS : KHAKI, 0.8), 0.1);
    const cl = s > 0 ? JEANS : KHAKI;
    k.mottle(th, 0.5, 0, 0.4, 3.1, 3, 0.16, [stained(cl, BLOOD, 0.6), blend(cl, PAL.mud, 0.6), darker(cl, 0.6)]);
    k.bl(th, 0.6, -0.2 * s, 0.1, BLOOD, 1.3, 0.8);
    k.on(L(s, J.SHIN_L, J.SHIN_R));
    if (s > 0) {
      const sh = k.seg([0.06, 0.6, z], [0.02, 0.18, z], 0.27, 0.23, JEANS, 6);
      // The knee worn through: skin and a graze in the hole, the frayed edge.
      k.bl(sh, 0.1, 0.1, 0.11, darker(JEANS, 0.6), 0.9, 1.2, 0, 0.004);
      k.bl(sh, 0.1, 0.1, 0.08, ASH, 0.8, 1.1, 0, 0.008);
      k.bl(sh, 0.12, 0.15, 0.04, GORE, 1, 1, 0, 0.012);
      k.rib(sh, [[0.9, -1.6], [0.9, 1.6]], 0.05, darker(JEANS, 0.75), 3);
      // The work boot: the shaft, the foot, the toe, sole and heel, laces up the front.
      k.seg([0.03, 0.26, z], [0.02, 0.08, z], 0.2, 0.2, PAL.leather, 6);
      k.box(0.34, 0.16, 0.3, PAL.leather, 0.12, 0.1, z);
      k.box(0.16, 0.13, 0.28, darker(PAL.leather, 0.8), 0.32, 0.08, z, 0, 0, -0.15);
      k.box(0.3, 0.045, 0.32, PAL.rubber, 0.08, 0.022, z);
      k.box(0.16, 0.045, 0.3, PAL.rubber, 0.31, 0.022, z);
      k.box(0.12, 0.06, 0.3, PAL.rubber, -0.02, 0.03, z);
      for (let i = 0; i < 4; i++) {
        const y = 0.12 + i * 0.045, x = 0.2 - i * 0.03;
        for (const r of [0.5, -0.5]) k.add(plateG(0.012, 0.13), PAL.canvasLight, frame(new THREE.Vector3(x + 0.006, y, z), new THREE.Vector3(1, 0.6, 0), Y, r));
      }
      k.box(0.06, 0.03, 0.3, lighter(PAL.leather, 0.15), 0.4, 0.13, z, 0, 0, -0.5);
    } else {
      // Torn off at the knee, the rag of it hanging; the bare shin, the calf, the foot.
      k.addD(ragG(0.42, 0.14, 7, 0.6), darker(KHAKI, 0.82), frame(new THREE.Vector3(0.3, 0.62, z), new THREE.Vector3(1, 0, 0), Y));
      k.addD(ragG(0.4, 0.1, 6, 0.6), darker(KHAKI, 0.7), frame(new THREE.Vector3(0.05, 0.62, z - 0.24), new THREE.Vector3(0, 0, -1), Y));
      const sh = k.seg([0.06, 0.62, z], [0.02, 0.12, z], 0.22, 0.14, darker(FLESH, 0.88), 6);
      k.bulge(sh, 0.3, Math.PI, 0.13, darker(FLESH, 0.9), 0.6, 1.5, 1);
      k.rib(sh, [[0.15, 0.4], [0.45, 0.6], [0.8, 0.3]], 0.025, VEIN, 2);
      k.rib(sh, [[0.3, -0.5], [0.65, -0.7]], 0.02, VEIN, 2);
      k.mottle(sh, 0.5, 0, 0.3, 1.5, 4, 0.07, [RAW, ASH, darker(FLESH, 0.8)]);
      k.wound(sh, 0.4, 0.2, 0.06, 1.6, 1);
      k.group(mat([0.04, 0.14, z]), (f) => foot(f, darker(FLESH, 0.88), 2.0, -1));
    }
  }
  // The hips under it, more than one pair of them, the belt of the man in jeans.
  k.on(-1);
  k.box(0.32, 0.3, 0.32, JEANS, 0, 1.15, 0.33);
  k.box(0.32, 0.3, 0.32, KHAKI, 0, 1.15, -0.28);
  k.box(0.34, 0.06, 0.34, PAL.leatherDark, 0, 1.26, 0.33);
  k.box(0.03, 0.08, 0.08, PAL.steelLit, 0.17, 1.26, 0.3);

  // The heap: the flesh it is all grown into, its shoulders and backs bulging under the skin,
  // ribs, folds, veins, mottling, the seams where it grew together.
  k.on(J.CHEST);
  k.vary = PATCH; k.share = 0.45;
  const H = k.lump(1, FLESH, CORE[0], CORE[1], CORE[2], CR[0], CR[1], CR[2], 0, 0.3, 0, 1);
  k.vary = null;
  // Muscle and bone pushing up through it: a shoulder blade, the round of a back, the knob of
  // a shoulder.
  k.bulge(H, -2.4, 0.9, 0.24, FLESH_LIT, 0.5, 1.1, 1.3, 0.4);
  k.bulge(H, -1.3, 0.85, 0.22, FLESH_LIT, 0.55, 1.0, 1.4, -0.5);
  k.bulge(H, 2.9, 0.4, 0.26, blend(FLESH, ASH, 0.4), 0.55, 1.4, 1.0);
  k.bulge(H, 1.9, 0.75, 0.2, FLESH_LIT, 0.5, 1.0, 1.2, 0.6);
  // Ribs down its right flank, the hollows between them dark.
  for (let i = 0; i < 4; i++) {
    const e = 0.55 - i * 0.2;
    k.rib(H, [[-1.05, e], [-1.45, e - 0.1], [-1.9, e - 0.05]], 0.07, lighter(FLESH, 0.14), 2, 0.01);
  }
  // Folds of fat where it sags over its hips.
  for (const [a0, a1, e] of [[2.2, 3.3, -0.45], [-2.2, -3.1, -0.4]]) {
    k.rib(H, [[a0, e], [(a0 + a1) / 2, e - 0.06], [a1, e]], 0.05, FOLD, 2, 0.008);
    k.rib(H, [[a0, e + 0.08], [(a0 + a1) / 2, e + 0.02], [a1, e + 0.08]], 0.05, FLESH_LIT, 2, 0.008);
  }
  // Veins, dark under the grey-green.
  for (const [a0, e0, a1, e1] of [[2.5, -0.2, 2.2, 0.9], [-0.9, -0.3, -0.7, 0.6], [-2.6, 0.0, -2.0, 0.8], [1.6, 0.5, 1.0, 1.1]]) {
    k.rib(H, [[a0, e0], [(a0 + a1) / 2 + 0.12, (e0 + e1) / 2], [a1, e1]], 0.03, VEIN, 2, 0.009, 0.5);
  }
  // Open wounds in the mass.
  k.wound(H, 2.3, 0.2, 0.13, 1.4, 0.9, 0.3);
  k.wound(H, -2.0, -0.15, 0.11, 1, 1.3);
  k.wound(H, -0.6, 0.95, 0.1, 1.2, 0.8);
  for (const [a, e] of [[2.7, -0.1], [-2.8, 0.3], [0.9, 0.5]]) k.bl(H, a, e, 0.16, BLOOD, 1.4, 0.9, rr(0, 3), 0.012);
  // The spine of one of them split open down the back, the vertebrae bare.
  k.rib(H, [[Math.PI + 0.1, -0.15], [Math.PI + 0.12, 0.45], [Math.PI + 0.16, 1.05]], 0.24, CLOT, 2, 0.006);
  k.rib(H, [[Math.PI + 0.1, -0.12], [Math.PI + 0.12, 0.45], [Math.PI + 0.16, 1.0]], 0.15, WET, 2, 0.011);
  for (let i = 0; i < 5; i++) {
    k.bx(H, Math.PI + 0.12, -0.02 + i * 0.22, 0.09, 0.08, 0.12, PAL.bone, 0, 0.3);
    k.pl(H, Math.PI + 0.12, 0.08 + i * 0.22, 0.04, 0.2, darker(PAL.bone, 0.75), 0, 0.03);
  }
  // The seams where it grew together, stitched and stapled.
  k.suture(H, [[1.75, -0.25], [2.0, 0.35], [2.25, 0.9]], 8, 0.08, true);
  k.suture(H, [[-1.6, -0.3], [-2.0, 0.2], [-2.35, 0.7]], 7, 0.08);
  k.suture(H, [[0.7, 0.85], [0.2, 1.15], [-0.4, 1.2]], 6, 0.08, true);

  // The man in front, leaning out of it: the white shirt, buttoned, a pocket, a hand printed on
  // it in blood, torn open low over the ribs, the hem hanging in rags.
  k.vary = [stained(SHIRT, BLOOD, 0.65), darker(SHIRT, 0.62), blend(SHIRT, PAL.dirt, 0.6)]; k.share = 0.4;
  const S = k.trunk([0.3, 1.25, 0.05], [0.5, 2.3, 0.02], 0.5, 0.54, SHIRT, 8, 0.66);
  k.vary = null;
  k.vary = PATCH; k.share = 0.4;
  const Nk = k.trunk([0.5, 2.28, 0.02], [0.5, 2.56, 0.02], 0.54, 0.25, blend(ASH, FLESH, 0.6), 12, 0.67, 2);
  k.vary = null;
  for (const s of [1, -1]) k.bulge(Nk, 0.7, 1.9 * s, 0.11, blend(ASH, FLESH, 0.3), 0.6, 1.0, 1.4);
  for (const s of [1, -1]) k.box(0.08, 0.12, 0.3, SHIRT, 0.76, 2.12, 0.02 + 0.15 * s, 0, 0, -0.17);
  k.rib(S, [[0.25, 0.02], [0.95, 0.02]], 0.03, SHIRT2, 3);
  // The collar, where the shirt's top edge goes into the flesh of his shoulders.
  k.rib(S, [[0.975, -1.45], [0.975, -0.5], [0.975, 0.5], [0.975, 1.45]], 0.07, darker(SHIRT, 0.55), 3, 0.01);
  for (let i = 0; i < 4; i++) k.pl(S, 0.32 + i * 0.17, 0.08, 0.028, 0.028, PAL.bone, 0, 0.012);
  k.pl(S, 0.75, 0.5, 0.14, 0.15, SHIRT2, 0, 0.008);
  k.pl(S, 0.81, 0.5, 0.025, 0.15, darker(SHIRT, 0.6), 0, 0.011);
  // Hand prints in blood: a palm and its four fingers, smeared down.
  for (const [t, a, r] of [[0.62, 0.35, 0.2], [0.45, -0.45, -0.4]] as const) {
    k.bl(S, t, a, 0.07, GORE, 1.1, 0.9, r);
    for (let f = 0; f < 4; f++) k.pl(S, t + 0.1, a - 0.12 + f * 0.08, 0.1, 0.022, GORE, r * 0.5, 0.009);
    k.pl(S, t - 0.12, a + 0.02, 0.14, 0.03, BLOOD, 0, 0.008);
  }
  // Blood down the front from the mouth, soaked into the collar.
  k.bl(S, 0.9, 0.0, 0.2, GORE, 0.8, 1.6, 0, 0.007);
  k.bl(S, 0.7, -0.15, 0.13, BLOOD, 2.0, 0.8, 0, 0.007);
  for (const a of [-0.25, 0.05, 0.3]) k.pl(S, 0.55, a, 0.3, 0.035, GORE, 0, 0.009);
  // The rip low on its left side: the skin, the ribs, the torn cloth's dark edge.
  k.bl(S, 0.25, 0.75, 0.15, darker(SHIRT, 0.55), 1.4, 0.9, 0, 0.006);
  k.bl(S, 0.25, 0.75, 0.12, ASH, 1.3, 0.8, 0, 0.01);
  for (let i = 0; i < 3; i++) k.pl(S, 0.18 + i * 0.07, 0.75, 0.02, 0.14, i % 2 ? FOLD : lighter(ASH, 0.15), 0.15, 0.014);
  k.bl(S, 0.12, 0.2, 0.15, BLOOD, 0.8, 1.5);
  // The hem, in rags over the hips.
  for (const [z, w] of [[0.3, 0.3], [0.0, 0.3], [-0.28, 0.28]]) k.addD(ragG(w, 0.22, 6, 0.6, false), z ? SHIRT : SHIRT2, frame(new THREE.Vector3(0.62 - Math.abs(z) * 0.3, 1.3, z), new THREE.Vector3(1, -0.15, z * 1.4), Y));
  // The flannel body across the left side, on its back, the shirt split, its plaid in squares.
  const F = k.seg([-0.35, 1.45, 0.72], [0.2, 2.3, 0.98], 0.44, 0.4, PLAID, 6, 0.72);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2 === 0) k.pl(F, 0.15 + i * 0.2, -0.6 + j * 0.45, 0.1, 0.12, PLAID2, 0, 0.008);
  for (const s of [1, -1]) k.box(0.06, 0.06, 0.3, PLAID2, -0.08 + 0.16 * s, 1.88, 0.85 + 0.12 * s, 0, 0.6 * s, 0);
  k.wound(F, 0.5, 1.6, 0.14, 1.5, 0.8);
  // Where it goes into the heap the cloth is torn and soaked through.
  for (const t of [0.05, 0.95]) for (const w of [-0.6, 1.2]) k.lay(F, t, w + t, blotchG(0.12, 5, 0.6, 0.8, 1.8), blend(CLOT, BLOOD, 0.4), 0, 0.012);
  k.addD(ragG(0.5, 0.16, 7, 0.6, false), PLAID2, frame(new THREE.Vector3(-0.3, 1.5, 1.05), new THREE.Vector3(0.1, -0.4, 1), Y));
  k.bl(F, 0.15, 2.4, 0.16, BLOOD, 1.6, 1.0);
  k.suture(F, [[0.05, 0.2], [0.05, 1.4]], 5, 0.08, true);
  // Across its shoulders the bare back of another grown into it face down: the spine in a
  // ridge of knobs, a shoulder blade either side, an arm lying over the top; and the hooded
  // one's arm hanging over the right shoulder, the hand dangling.
  for (let i = 0; i < 4; i++) k.bx(H, -1.2 + i * 0.8, 1.0 - Math.abs(i - 1.5) * 0.06, 0.09, 0.12, 0.13, lighter(FLESH, 0.12), 0, 0.35);
  k.rib(H, [[-1.4, 0.98], [0, 1.12], [1.4, 0.98]], 0.06, FOLD, 3, 0.006);
  for (const a of [-0.9, 0.9]) k.bulge(H, a, 0.85, 0.2, lighter(FLESH, 0.05), 0.45, 1.3, 1.0, 0.3);
  k.limb([-0.45, 2.66, 0.62], [-0.05, 2.86, -0.1], 0.13, 0.11, darker(FLESH, 0.9), 5, 4);
  k.limb([-0.05, 2.86, -0.1], [0.05, 2.62, -0.62], 0.11, 0.09, darker(FLESH, 0.9), 5, 3);
  k.box(0.14, 0.13, 0.14, darker(FLESH, 0.8), -0.05, 2.86, -0.1);
  k.seg([0.12, 2.6, -0.55], [0.32, 2.45, -0.66], 0.13, 0.12, HOODIE, 6);
  k.addD(ragG(0.22, 0.08, 5), HOODIE2, frame(new THREE.Vector3(0.33, 2.44, -0.67), new THREE.Vector3(0.7, -0.6, 0), new THREE.Vector3(0, 0, 1)));
  k.limb([0.32, 2.45, -0.66], [0.5, 2.0, -0.72], 0.085, 0.07, GREEN, 5, 2);
  k.group(mat([0.5, 2.0, -0.72], 0, 0.2, -1.75, 1.7), (h) => hand(h, GREEN, 1, 0.55, 0.12, -1));
  // The denim jacket, upside down in its back, its pockets and seams, a leg in jeans still
  // kicking up out of it.
  const D = k.seg([-0.8, 2.45, -0.45], [-0.5, 1.6, -0.82], 0.42, 0.4, JACKET, 6, 0.7);
  for (const a of [-2.3, -3.0]) {
    k.pl(D, 0.55, a, 0.18, 0.2, JACKET2, Math.PI, 0.008);
    k.pl(D, 0.66, a, 0.03, 0.2, lighter(JACKET, 0.2), Math.PI, 0.011);
    k.pl(D, 0.55, a, 0.03, 0.03, PAL.steelLit, 0, 0.014);
  }
  k.rib(D, [[0.1, -2.65], [0.9, -2.65]], 0.025, lighter(JACKET, 0.15), 3);
  for (const z of [-0.42, -0.82]) k.box(0.06, 0.08, 0.3, JACKET2, -0.67, 2.2, z, 0.3, 0, 0.3);
  k.bl(D, 0.3, -1.6, 0.13, BLOOD, 1, 1.4);
  for (const t of [0.05, 0.95]) for (const w of [-0.6, 1.2]) k.lay(D, t, w + t, blotchG(0.12, 5, 0.6, 0.8, 1.8), blend(CLOT, BLOOD, 0.4), 0, 0.012);
  k.addD(ragG(0.5, 0.16, 7, 0.6, false), JACKET2, frame(new THREE.Vector3(-0.55, 1.62, -1.08), new THREE.Vector3(0, -0.4, -1), Y));
  k.seg([-0.8, 2.45, -0.35], [-1.2, 2.7, -0.8], 0.2, 0.17, JACKET2, 6);
  const Lg = k.seg([-1.2, 2.7, -0.8], [-1.3, 2.4, -1.15], 0.17, 0.13, JACKET2, 6);
  k.bl(Lg, 0.2, 0.3, 0.07, ASH, 1.2, 0.8);
  k.box(0.27, 0.16, 0.18, PAL.leather, -1.36, 2.3, -1.2, 0, 0, -0.4);
  k.box(0.29, 0.05, 0.2, PAL.rubber, -1.4, 2.22, -1.2, 0, 0, -0.4);
  k.box(0.12, 0.12, 0.18, PAL.leather, -1.28, 2.42, -1.18, 0, 0, -0.4);
  // Heads sunk into the shoulders: one on the left, rolled over and gaping at the sky, one in
  // the back, only its crown and its eyes above the flesh.
  k.group(mat([0.05, 2.5, 0.72], 0.9, 0.3, 0.5, 1.15), (h) => head(h, { skin: PALE, hair: PAL.hairBrown, gape: 1.5, ears: false, neck: false }));
  k.group(mat([-0.75, 2.5, -0.05], 0, Math.PI * 0.85, 0.5, 1.15), (h) => head(h, { skin: ASH, hair: PAL.hairBlack, gape: 0.5, ears: false, neck: false, buried: true }));
  // An arm hanging dead down its back, in what is left of a nurse's scrubs.
  k.seg([-0.82, 2.2, 0.6], [-0.88, 1.98, 0.65], 0.15, 0.14, PAL.teal, 6);
  k.addD(ragG(0.28, 0.08, 5), darker(PAL.teal, 0.7), frame(new THREE.Vector3(-0.92, 1.98, 0.66), new THREE.Vector3(-1, 0, 0.3), Y));
  k.limb([-0.82, 2.15, 0.6], [-1.05, 1.35, 0.8], 0.12, 0.1, WAN, 5, 3);
  k.limb([-1.05, 1.35, 0.8], [-1.0, 0.75, 0.86], 0.1, 0.085, WAN, 5, 2);
  k.box(0.08, 0.06, 0.1, lighter(WAN, 0.1), -1.05, 1.35, 0.8);
  k.group(mat([-1.0, 0.75, 0.86], 0, 0.3, -1.65, 1.55), (h) => hand(h, WAN, 1, 0.3, 0.1, 1));

  // The leader's head, sunk to the ears between its shoulders.
  k.on(J.HEAD).group(mat([0.64, 2.25, 0.02], 0, 0, 0.12, 1.8), (h) => head(h, { skin: ASH, hair: PAL.hairBlack, gape: 1.3, teeth: 7, neck: false }));

  // The arms it walks on: the left a thin man's in flannel, the right a big man's in denim,
  // shoulder and biceps bulging, the sleeve torn, stapled to the heap at the shoulder, the
  // forearm corded, the fist planted on its knuckles.
  for (const s of [1, -1]) {
    const z = 1.0 * s, big = s < 0 ? 1.25 : 1, skin = s > 0 ? blend(FLESH, DUSK, 0.45) : darker(FLESH, 0.88), cloth = s > 0 ? PLAID : JACKET;
    k.on(L(s, J.UARM_L, J.UARM_R));
    k.vary = [darker(skin, 0.8), lighter(skin, 0.07), blend(skin, BLOOD, 0.3)]; k.share = 0.4;
    const U = k.trunk([0.45, 2.45, z], [0.6, 1.45, z + 0.1 * s], 0.2 * big, 0.16 * big, skin, 6);
    k.vary = null;
    k.bulge(U, 0.55, 0, 0.12 * big, lighter(skin, 0.06), 0.6, 1.6, 1.0);
    k.bulge(U, 0.45, Math.PI, 0.11 * big, darker(skin, 0.9), 0.5, 1.6, 1.0);
    // The sleeve tight round the shoulder, so no hollow shows at its top, and flared where
    // it is torn.
    const C = k.seg([0.45, 2.5, z], [0.53, 2.0, z + 0.04 * s], 0.215 * big, 0.25 * big, cloth, 6);
    k.addD(ragG(0.22 * big, 0.12, 5, 0.55, false), darker(cloth, 0.8), frame(new THREE.Vector3(0.66, 2.02, z + 0.04 * s), new THREE.Vector3(1, -0.1, 0), Y));
    k.addD(ragG(0.22 * big, 0.1, 5, 0.55, false), darker(cloth, 0.8), frame(new THREE.Vector3(0.5, 2.02, z + 0.24 * big * s), new THREE.Vector3(0, 0, s), Y));
    if (s > 0) {
      // The flannel's checks: dark bands round the sleeve and one down it.
      for (const t of [0.3, 0.68]) k.rib(C, [[t, -2.6], [t, -0.9], [t, 0.9], [t, 2.6]], 0.06, PLAID2, 2, 0.01);
      k.rib(C, [[0.05, 0.4], [0.95, 0.4]], 0.06, PLAID2, 3, 0.01);
    } else {
      k.rib(C, [[0.05, 0.6], [0.95, 0.6]], 0.02, lighter(JACKET, 0.2), 2);
    }
    k.suture(U, [[0.25, 1.3 * s], [0.85, 1.2 * s]], 5, 0.07, true);
    k.bl(U, 0.75, -0.6 * s, 0.07, BLOOD, 1.5, 0.8);
    k.on(L(s, J.FARM_L, J.FARM_R));
    const Fa = k.seg([0.6, 1.45, z + 0.1 * s], [0.82, 0.42, z + 0.1 * s], 0.19 * big, 0.12 * big, skin, 6);
    // The forearm swelling below a knob of an elbow, the wrist thick.
    k.bulge(Fa, 0.25, 0.3, 0.13 * big, lighter(skin, 0.05), 0.55, 1.6, 1.1);
    k.box(0.17 * big, 0.17 * big, 0.17 * big, darker(skin, 0.78), 0.6, 1.45, z + 0.1 * s);
    k.bl(Fa, 0.95, 0, 0.12, blend(CLOT, BLOOD, 0.5), 1.4, 1.2);
    for (const a of [-0.25, 0.1, 0.45]) k.rib(Fa, [[0.55, a], [0.92, a * 0.8]], 0.02, darker(skin, 0.82), 2);
    k.rib(Fa, [[0.15, -1.0], [0.5, -0.7], [0.85, -0.9]], 0.022, VEIN, 2);
    k.wound(Fa, 0.45, 0.2 * s, 0.07, 1.6, 0.8);
    // The fist on its knuckles: the back of the hand forward, the fingers curled under.
    k.group(mat([0.84, 0.42, z + 0.1 * s], 0, 0, -1.5, 2.85 * big), (h) => hand(h, skin, 1, 1.0, 0.1, s));
  }
  // One raised over the top, reaching ahead for whatever it is coming for.
  k.on(J.X);
  k.limb([-0.3, 2.65, 0.3], [0.05, 3.35, 0.42], 0.14, 0.12, WAN, 5, 4);
  k.limb([0.05, 3.35, 0.42], [0.62, 3.2, 0.48], 0.12, 0.09, WAN, 5, 2);
  k.box(0.1, 0.1, 0.12, lighter(WAN, 0.1), 0.05, 3.35, 0.42);
  k.box(0.04, 0.22, 0.06, STITCH, -0.12, 3.0, 0.38, 0, 0, -0.45);
  for (let i = 0; i < 3; i++) k.box(0.03, 0.025, 0.1, STAPLE, -0.17 + 0.07 * i, 2.92 + 0.13 * i, 0.38, 0, 0, -0.45);
  k.box(0.05, 0.2, 0.08, GORE, 0.08, 3.28, 0.5, 0, 0, 0.6);
  k.box(0.05, 0.12, 0.08, CLOT, 0.4, 3.27, 0.5, 0, 0, 1.3);
  k.group(mat([0.62, 3.2, 0.48], 0.2, 0, -0.35, 1.9), (h) => hand(h, WAN, 1, 0.35, 0.35, 1, NAIL, 1.15));
  // One grabbing out of its right flank.
  k.on(J.X2);
  k.limb([0.25, 1.65, -0.85], [0.85, 1.42, -1.1], 0.15, 0.12, DUSK, 5, 3);
  k.limb([0.85, 1.42, -1.1], [1.25, 1.42, -1.0], 0.12, 0.1, DUSK, 5, 2);
  k.box(0.1, 0.14, 0.14, darker(DUSK, 0.85), 0.85, 1.42, -1.1);
  k.box(0.08, 0.16, 0.05, BLOOD, 0.55, 1.6, -1.06, 0, 0.4, 0.4);
  k.group(mat([1.25, 1.42, -1.0], -0.3, 0.15, -0.15, 1.9), (h) => hand(h, DUSK, 1, 0.55, 0.3, -1, NAIL, 1.15));

  // It heaves along on its two odd legs and the two long arms, a leg and the arm across from
  // it together, the knuckles planted; the whole mass rolls from side to side and lags the
  // step, the heads in it lolling, the arm over the top and the one out of its flank groping
  // out of time. A blow: it rears back and twists, both long arms up, then slams down and
  // across, lunging. Dying, its legs fold under it and the heap goes over on its face.
  const uarm: JointDef = { p: [0.45, 2.45, 1.0], walk: [0.22, Math.PI + 0.2, 0.05, -0.08], flex: [0, 0, 0, 0.04], wind: [1.9, -0.35, 0.5, 0], strike: [0.2, 0, -1.0, 0], die: [-0.2, -0.7, 0, 0], misc: [-0.1, 0.8, 1, 1] };
  const farm: JointDef = { p: [0.6, 1.45, 1.1], walk: [0.14, Math.PI + 0.9, 0, 0.28], flex: [0.25, 0.4, 0, 0], wind: [0.6, 0, 0, 0], strike: [-0.3, 0, 0, 0], die: [0.5, 0, 0, 0], misc: [0, 0.6, 1, 1] };
  return rig(k.p, {
    [J.CHEST]: { p: [0, 1.05, 0], walk: [0.07, 0.6, 0.14, -0.06], flex: [0.05, 0.9, 0.16, 0.05], wind: [0.38, 0, 0.25, 0], strike: [-0.5, 0, -0.35, 0], die: [-0.45, 0.25, 0.1, 0], misc: [0.08, 0.15, 0, 0], tilt: [0.05, 0, 0.04, 0.05] },
    [J.HEAD]: { p: [0.55, 2.4, 0.02], walk: [0.12, 1.4, 0.2, 0.05], flex: [0, 0, 0.1, 0.12], wind: [0.4, 0, 0, 0], strike: [-0.5, 0, 0, 0], die: [-0.4, 0.4, 0, 0], misc: [0.15, 0.3, 0, 0], tilt: [0.2, 0.15, 0.12, 0.1] },
    [J.UARM_L]: uarm, [J.FARM_L]: farm,
    // The big right arm, bent harder at the elbow and held out wider: no two of its limbs alike.
    [J.UARM_R]: { ...mirror(uarm), walk: [0.2, 0.3, -0.05, -0.14], tilt: [0.12, -0.1, 0.03, 0] },
    [J.FARM_R]: { ...mirror(farm), walk: [0.14, 1.1, 0, 0.42] },
    [J.X]: { p: [-0.3, 2.65, 0.3], walk: [0.3, 0.5, 0.1, 0], flex: [0, 0, 0, 0.14], wind: [0.8, 0, 0, 0], strike: [-1.0, 0, 0, 0], die: [-1.2, 0, 0, 0], misc: [0, 0.8, 0, 1], tilt: [0, 0, 0.15, 0.1] },
    [J.X2]: { p: [0.25, 1.65, -0.85], walk: [0.3, Math.PI + 0.5, 0.08, 0], flex: [0, 0, 0, 0.14], wind: [0.9, 0, 0, 0], strike: [-0.6, 0, 0, 0], die: [-0.8, 0, 0, 0], misc: [0, 0.8, 0, 1], tilt: [0, 0, 0.12, 0.12] },
    [J.THIGH_L]: { p: [0, 1.1, 0.5], walk: [0.44, 0, 0.04, 0.1], wind: [0.2, 0, 0, 0], strike: [0.22, 0, 0, 0], die: [0.55, 0, -0.1, 0], misc: [0, 0.2, 1, 2] },
    [J.SHIN_L]: { p: [0.06, 0.58, 0.5], walk: [0, 0, 0, -0.18], flex: [-0.75, Math.PI / 2, 0, 0], wind: [-0.4, 0, 0, 0], die: [-1.35, 0, 0, 0], misc: [0, 0.2, 1, 2] },
  }, { stride: 2.0, bob: 0.08, drop: 0.45, turn: 2.5, flinch: 0.1, scale: M, fall: 1.15, edge: 0.9, lie: 0.3, crouch: 0.12, lunge: 0.3 });
}

// ---------------------------------------------------------------------------------------
// The broodmother: a woman once, the top of her still a woman's, rising out of the front of a
// belly swollen to the ground and a back swollen behind it, and in both the small dead she
// carries pressing out under skin stretched thin: a hand, a face, a knee, a curled back. She
// goes on all fours on limbs that were hers, thin and too long for what they carry, the
// fingers splayed and the nails long. The skin is veined and stretch-marked, sores open on
// her back among clutches of pale eggs. The dress she died in is burst down the back and
// stretched in strips over the swell, the hem in rags; its faded plum is her one colour. She
// rears back and heaves a sac up out of her throat; split open, the brood spills out of her.
export function broodmother(): CreepRig {
  seed = 23;
  const k = new Kit();
  k.cut = 0.25; k.farN = 7;
  // The sacs one ashen skin, stretched paler; her own limbs darker and greyer than them.
  const SKIN = darker(blend(ASH, GREEN, 0.5), 0.58), LIMB = darker(blend(DUSK, PAL.hairGrey, 0.45), 0.85), UNDER = darker(SKIN, 0.84), TAUT = lighter(SKIN, 0.16);
  const PATCH = [darker(SKIN, 0.78), lighter(SKIN, 0.08), blend(SKIN, DUSK, 0.55), blend(SKIN, BLOOD, 0.35), blend(SKIN, PAL.purple, 0.3)];
  k.low = 1.0;
  const DRESS = PAL.purple, DRESS2 = darker(DRESS, 0.7), HAIR = PAL.hairBrown, EGG = blend(SKIN, PAL.bone, 0.35);
  const STRETCH = lighter(SKIN, 0.28), BONY = lighter(LIMB, 0.12);
  const BELLY: V3 = [0.1, 0.98, 0], BR: V3 = [0.95, 0.8, 0.85];
  const BACK: V3 = [-0.75, 1.5, 0], KR: V3 = [0.8, 0.62, 0.75];

  // Hind legs, folded under her like a woman crouched to give birth, the knees forward and
  // bony, the feet bare.
  for (const s of [1, -1]) {
    const z = 0.66 * s, zk = 0.72 * s;
    k.on(L(s, J.THIGH_L, J.THIGH_R));
    const T = k.seg([-0.95, 1.4, z], [-0.45, 0.72, zk], 0.13, 0.09, LIMB, 5);
    k.bulge(T, 0.35, 0.2, 0.07, lighter(LIMB, 0.05), 0.5, 2.0, 1);
    k.rib(T, [[0.2, 1.2 * s], [0.8, 1.0 * s]], 0.018, VEIN, 2);
    k.mottle(T, 0.5, 0, 0.35, 2, 3, 0.04, [blend(LIMB, BLOOD, 0.35), darker(LIMB, 0.85)]);
    k.box(0.14, 0.14, 0.12, BONY, -0.45, 0.74, zk);
    k.addD(ragG(0.24, 0.14, 5), DRESS2, frame(new THREE.Vector3(-0.8, 1.18, z + 0.1 * s), new THREE.Vector3(0.6, 0, s), Y));
    k.on(L(s, J.SHIN_L, J.SHIN_R));
    const Sh = k.seg([-0.45, 0.72, zk], [-0.82, 0.1, zk], 0.08, 0.055, LIMB, 5);
    k.rib(Sh, [[0.1, 0], [0.9, 0.1]], 0.02, BONY, 2);
    k.bl(Sh, 0.55, 0.5 * s, 0.05, BLOOD, 1.6, 0.8);
    k.box(0.06, 0.07, 0.08, BONY, -0.82, 0.12, zk);
    k.group(mat([-0.82, 0.1, zk], 0, 0, 0, 1.4), (f) => foot(f, LIMB, 1, s));
  }
  // Forelimbs, her arms: the puffed sleeve torn, the elbow a knob, the hands splayed flat
  // with long nails.
  for (const s of [1, -1]) {
    const z = 0.4 * s, ze = 0.55 * s;
    k.on(L(s, J.UARM_L, J.UARM_R));
    const U = k.seg([0.82, 2.18, z], [1.08, 1.12, ze], 0.11, 0.085, LIMB, 5);
    k.lump(0.12, DRESS, 0.84, 2.13, z + 0.02 * s, 1.0, 1.15, 1.0, 0, 0, -0.25, 0);
    k.addD(ragG(0.18, 0.1, 5), DRESS2, frame(new THREE.Vector3(0.92, 2.03, z + 0.02 * s), new THREE.Vector3(1, -0.3, 0.3 * s), Y));
    k.rib(U, [[0.3, -1.4 * s], [0.85, -1.2 * s]], 0.018, VEIN, 2);
    // Stringy muscle over the bone: the biceps' belly, the shoulder's knob.
    k.bulge(U, 0.4, 0.3 * s, 0.05, lighter(LIMB, 0.06), 0.7, 3.2, 1.1);
    k.bulge(U, 0.08, -0.4 * s, 0.06, BONY, 0.8, 1.2, 1.2);
    k.bl(U, 0.6, 0.5 * s, 0.045, BLOOD, 1.5, 0.8);
    k.mottle(U, 0.55, 0, 0.3, 2, 3, 0.035, [blend(LIMB, BLOOD, 0.35), darker(LIMB, 0.85), TAUT]);
    k.on(L(s, J.FARM_L, J.FARM_R));
    const Fa = k.seg([1.08, 1.12, ze], [1.3, 0.1, ze], 0.085, 0.06, LIMB, 5);
    k.box(0.17, 0.16, 0.16, BONY, 1.08, 1.12, ze);
    k.bulge(Fa, 0.22, 0.4 * s, 0.045, lighter(LIMB, 0.06), 0.7, 3.0, 1.1);
    k.box(0.08, 0.07, 0.1, BONY, 1.28, 0.16, ze);
    k.rib(Fa, [[0.1, 0.9], [0.9, 0.7]], 0.015, BONY, 2);
    k.rib(Fa, [[0.2, -0.6], [0.6, -0.9], [0.9, -0.5]], 0.016, VEIN, 2);
    k.wound(Fa, 0.4, 0.3 * s, 0.035, 1.6, 0.8);
    k.group(mat([1.28, 0.045, ze], 0, -0.25 * s, 0.05, 1.5), (h) => hand(h, LIMB, 1, 0.12, 0.45, s, NAIL, 1.35));
  }

  // The belly, slung between them almost to the ground: stretched thin and shiny, veined,
  // stretch-marked, and the brood pressing out under it.
  k.on(J.X);
  k.vary = PATCH; k.share = 0.4;
  const B = k.lump(1, SKIN, BELLY[0], BELLY[1], BELLY[2], BR[0], BR[1], BR[2], 0.2, 0.4, 0, 1);
  k.vary = null;
  // Its weight: sagging folds under it, the crease where it meets her back, a knee pushing out
  // past its line.
  for (const e of [-0.45, -0.3]) k.rib(B, [[-2.2, e], [-1.1, e - 0.08], [0, e - 0.1], [1.1, e - 0.08], [2.2, e]], 0.06, darker(SKIN, 0.6), 4, 0.01);
  k.rib(B, [[2.2, 0.15], [2.7, 0.45], [Math.PI, 0.6], [Math.PI + 0.44, 0.45], [Math.PI + 0.94, 0.15]], 0.09, darker(SKIN, 0.5), 3, 0.012);
  k.bulge(B, 1.75, 0.0, 0.2, TAUT, 0.7, 1.2, 1.2, 0.4, 0.4);
  k.bulge(B, -1.6, 0.2, 0.17, TAUT, 0.6, 1.3, 1.0, -0.3, 0.45);
  // Stretch marks, pale, running round the swell.
  for (let i = 0; i < 12; i++) k.pl(B, rr(-2.8, 2.8), rr(-0.4, 0.4), 0.2, 0.025, STRETCH, rr(1.1, 2.0), 0.012);
  // Veins branching over it.
  for (const [a0, e0, a1, e1] of [[0.3, -0.45, 0.5, 0.55], [-1.3, -0.3, -1.1, 0.65], [2.1, -0.35, 2.3, 0.6], [-2.2, -0.4, -2.4, 0.55], [1.1, -0.2, 0.9, 0.6]]) {
    const am = (a0 + a1) / 2 + 0.15, em = (e0 + e1) / 2;
    k.rib(B, [[a0, e0], [am, em], [a1, e1]], 0.12, darker(VEIN, 0.55), 2, 0.012, 0.4);
    k.rib(B, [[am, em], [am + 0.35, em + 0.25]], 0.04, darker(VEIN, 0.8), 2, 0.012, 0.4);
    k.rib(B, [[am, em], [am - 0.3, em - 0.25]], 0.035, darker(VEIN, 0.8), 2, 0.012, 0.4);
  }
  // The navel, pushed out.
  k.bl(B, 0.15, -0.2, 0.06, darker(SKIN, 0.7), 1, 1, 0, 0.01);
  k.bulge(B, 0.15, -0.2, 0.035, UNDER, 0.6, 1, 1);
  // A small hand pressed out from inside, the fingers spread.
  k.bulge(B, 0.6, 0.02, 0.08, TAUT, 0.45, 1.0, 0.9, 0.3);
  for (let f = 0; f < 4; f++) k.bulge(B, 0.53 + f * 0.05, 0.13 + (f === 0 || f === 3 ? 0 : 0.02), 0.045, TAUT, 0.45, 2.0, 0.6, 0.3 - f * 0.12);
  k.bulge(B, 0.7, -0.02, 0.04, TAUT, 0.45, 1.6, 0.6, -0.9);
  // A face, the stretched skin over its brow pale and its sockets and mouth dark.
  k.bulge(B, -0.35, 0.12, 0.16, TAUT, 0.5, 1.2, 1.0);
  for (const f of [-0.07, 0.07]) k.bl(B, -0.35 + f, 0.15, 0.03, darker(SKIN, 0.55), 1, 1.2, 0, 0.05);
  k.bl(B, -0.35, 0.04, 0.03, darker(SKIN, 0.5), 0.6, 1.4, 0, 0.05);
  k.pl(B, -0.35, 0.2, 0.02, 0.12, lighter(TAUT, 0.15), 0, 0.06);
  // A knee, a curled back's knobs, a heel.
  k.bulge(B, 1.4, -0.25, 0.17, TAUT, 0.5, 1.3, 1.1);
  for (const [a, e, r] of [[1.0, 0.45, 0.16], [-1.0, 0.5, 0.15], [2.7, -0.1, 0.17], [-2.5, 0.2, 0.16]]) k.bulge(B, a, e, r, blend(SKIN, TAUT, 0.5), 0.45, 1.2, 1.3, rr(0, 3));
  for (let i = 0; i < 5; i++) k.bulge(B, -1.55 + Math.sin(i * 0.6) * 0.1, -0.3 + i * 0.12, 0.06, TAUT, 0.5, 0.8, 1.2);
  k.bulge(B, 2.4, 0.3, 0.1, TAUT, 0.5, 1.4, 1.0);
  // Blotches, and a split, weeping down.
  for (const [a, e] of [[0.05, -0.55], [1.9, 0.4], [-0.9, 0.5], [-2.7, -0.3], [2.8, 0.2]]) k.bl(B, a, e, 0.09, a > 0 ? BLOOD : CLOT, 1.2, 0.9);
  k.wound(B, -2.0, -0.25, 0.1, 2.0, 0.6, 0.2);
  // Old blood and bruising mottled brown-red over the swell, uneven lumps under it, and a
  // tear across the front, weeping.
  k.mottle(B, 0, 0.35, 3.1, 0.35, 10, 0.21, [BLOOD, blend(SKIN, BLOOD, 0.6), CLOT, blend(BLOOD, DUSK, 0.4)]);
  for (const [a, e, r] of [[0.9, -0.15, 0.26], [-0.8, -0.3, 0.24], [2.3, -0.25, 0.22], [-2.6, 0.35, 0.2]]) k.bulge(B, a, e, r, a > 0 ? darker(SKIN, 0.9) : lighter(SKIN, 0.05), 0.35, 1.0, 1.3, rr(0, 3), 0.6);
  k.wound(B, 0.45, 0.1, 0.13, 2.2, 0.6, 0.5);
  for (const da of [-0.06, 0.04]) k.pl(B, 0.45 + da, -0.14, 0.24, 0.03, BLOOD, 0, 0.013);
  for (const da of [-0.05, 0.05]) k.pl(B, -2.0 + da, -0.48, 0.16, 0.025, BLOOD, 0, 0.012);
  // The dress's remnants across the belly, stretched to strips.
  for (const [a0, a1, e] of [[-2.0, -1.0, 0.55], [1.0, 2.1, 0.5]]) k.rib(B, [[a0, e], [(a0 + a1) / 2, e + 0.08], [a1, e - 0.05]], 0.12, DRESS2, 2, 0.02);

  // Her back, swollen as big again: a clutch of eggs pushing out through the skin, sores open
  // among them, the knobs of her spine running over it.
  k.on(J.X2);
  k.vary = PATCH; k.share = 0.42;
  const K = k.lump(1, SKIN, BACK[0], BACK[1], BACK[2], KR[0], KR[1], KR[2], 0, 0.5, 0.15, 1);
  k.vary = null;
  for (let i = 0; i < 6; i++) k.bulge(K, Math.PI * 0.98, -0.15 + i * 0.24, 0.07, lighter(SKIN, 0.1), 0.6, 0.8, 1.3);
  // Two clutches of eggs, big, each set in a raw dark red rim.
  for (const [a, e] of [[2.05, 0.62], [-1.95, 0.7]]) k.wound(K, a, e, 0.15, 1.1, 1.2);
  const eggs: [number, number, number][] = [[2.0, 0.78, 0.13], [2.25, 0.52, 0.12], [1.85, 0.45, 0.1], [-1.9, 0.82, 0.13], [-2.15, 0.55, 0.11]];
  for (const [a, e, r] of eggs) k.bulge(K, a, e, r, EGG, 0.9, 1.15, 1.0, rr(0, 3), 0.35);
  k.rib(K, [[1.6, 0.3], [2.0, 0.6], [2.3, 1.0]], 0.025, VEIN, 2, 0.01);
  k.rib(K, [[-1.6, 0.2], [-2.0, 0.6], [-2.1, 1.05]], 0.025, VEIN, 2, 0.01);
  for (const [a, e, r] of [[2.6, 0.25, 0.1], [-2.55, 0.2, 0.11]] as const) k.wound(K, a, e, r);
  for (const [a, e] of [[3.0, -0.1], [2.0, 0.9], [-2.3, 0.6]]) k.bl(K, a, e, 0.09, BLOOD, 1.2, 0.9);
  k.mottle(K, Math.PI, 0.3, 1.6, 0.5, 7, 0.15, [BLOOD, blend(SKIN, BLOOD, 0.6), CLOT]);
  // The dress, burst down the back: strips of it still stretched across the swell, their torn
  // ends hanging.
  for (const [a, w] of [[1.75, 0.22], [2.45, 0.22], [Math.PI, 0.22], [-2.45, 0.22], [-1.75, 0.22]]) {
    k.rib(K, [[a, 0.0], [a * 0.97, 0.45], [a * 0.94, 0.9], [a * 0.9, 1.2]], w, DRESS, 3, 0.02);
    k.rib(K, [[a + 0.07, 0.12], [a * 0.96 + 0.07, 0.55], [a * 0.92 + 0.07, 1.05]], 0.025, DRESS2, 2, 0.024);
  }
  k.rib(K, [[1.4, -0.1], [1.65, 0.2], [1.9, 0.45]], 0.16, DRESS2, 2, 0.02);
  // The burst back's flaps, hanging off her sides in rags, and the torn hem round the swell.
  for (const [a, e, w] of [[1.3, 0.55, 0.5], [-1.3, 0.55, 0.5], [2.55, 0.05, 0.45], [-2.5, 0.05, 0.45], [Math.PI, -0.05, 0.5]]) {
    const h = K.s.hit(K.o(a, e), K.d(a, e));
    k.addD(ragG(w * 1.2, 0.2, 7, 0.6, false), a > 0 && a < 3 ? DRESS : DRESS2, frame(h.p.addScaledVector(h.n, 0.015), h.n, Y, 0));
  }
  k.rib(K, [[-1.4, -0.1], [-1.65, 0.2], [-1.9, 0.45]], 0.16, DRESS2, 2, 0.02);

  // What is left of the woman: hips in the dress's skirt, the hem in rags; and rising out of
  // the front of the belly her starved chest and shoulders, the collarbones and ribs showing,
  // the dress still on them.
  k.on(J.CHEST);
  k.vary = [darker(DRESS2, 0.6), stained(DRESS2, BLOOD, 0.55)]; k.share = 0.4;
  const Sk = k.trunk([-1.15, 1.22, 0], [-0.7, 1.42, 0], 0.42, 0.46, DRESS2, 9, 0.85, 3);
  k.vary = null;
  for (const s of [1, -1]) k.box(0.05, 0.2, 0.2, DRESS2, -1.32, 1.12, 0.2 * s, 0, 0, -0.2);
  for (const [z, nx, nz] of [[0.3, -0.5, 1], [-0.3, -0.5, -1], [0, -1, 0]]) k.addD(ragG(0.34, 0.2, 7, 0.6), darker(DRESS2, 0.85), frame(new THREE.Vector3(-1.38 + Math.abs(z) * 0.25, 1.06, z * 1.15), new THREE.Vector3(nx, 0, nz), Y));
  k.rib(Sk, [[0.5, -1.2], [0.5, 1.2]], 0.03, darker(DRESS2, 0.75), 3);
  k.bl(Sk, 0.4, 1.0, 0.1, BLOOD, 1, 1.4);
  k.vary = [darker(DRESS, 0.6), stained(DRESS, BLOOD, 0.55)]; k.share = 0.4;
  const C = k.trunk([0.38, 1.5, 0], [0.82, 2.26, 0], 0.32, 0.36, DRESS, 9, 0.72, 2);
  k.vary = null;
  // The crease where her chest rises out of the belly.
  k.rib(C, [[0.04, -2.4], [0.04, -0.8], [0.04, 0.8], [0.04, 2.4]], 0.08, darker(SKIN, 0.45), 2, 0.012);
  // The neckline: her bare breastbone and collarbones, the ribs under the skin.
  k.bl(C, 0.86, 0, 0.13, LIMB, 0.9, 1.5, 0, 0.008);
  for (const s of [1, -1]) k.seg([0.9, 2.22, 0.02 * s], [0.84, 2.28, 0.28 * s], 0.02, 0.017, BONY, 4);
  for (let i = 0; i < 3; i++) k.pl(C, 0.62 - i * 0.07, 0.75, 0.015, 0.12, darker(LIMB, 0.7), 0.2, 0.012);
  k.bl(C, 0.55, 0.75, 0.11, LIMB, 1.4, 0.8, 0, 0.008);
  k.rib(C, [[0.95, 0.2], [0.1, 0.15]], 0.025, DRESS2, 3);
  for (let i = 0; i < 3; i++) k.pl(C, 0.3 + i * 0.18, 0.15, 0.025, 0.025, PAL.bone, 0, 0.012);
  k.bulge(C, 0.75, Math.PI - 0.6, 0.1, DRESS, 0.4, 1.5, 1);
  k.bulge(C, 0.75, Math.PI + 0.6, 0.1, DRESS, 0.4, 1.5, 1);
  for (const dz of [-0.08, 0, 0.08]) k.box(0.14, 0.025, 0.035, darker(LIMB, 0.75), 0.7, 1.72, dz, 0, 0, 1.0);
  k.box(0.08, 0.16, 0.2, LIMB, 0.9, 2.22, 0, 0, 0, -0.5);
  for (const s of [1, -1]) k.box(0.04, 0.2, 0.06, DRESS2, 0.8, 2.3, 0.22 * s, 0, 0, -0.4);

  // Her head, hung forward, the hair down round her face in hanks, the throat swollen with
  // what is coming up, veined.
  k.on(J.HEAD);
  const FACE = blend(PALE, LIMB, 0.35);
  k.group(mat([0.9, 2.3, 0], 0, 0, 0.05, 1.45), (h) => {
    head(h, { skin: FACE, hair: HAIR, gape: 1.6, ears: false });
    // The hair down either side of her face in hanks, leaving it bare.
    for (const s of [1, -1]) {
      h.addD(ragG(0.07, 0.26, 3, 0.5), HAIR, frame(new THREE.Vector3(0.03, 0.22, 0.1 * s), new THREE.Vector3(0.2, 0, s), Y));
      h.addD(ragG(0.05, 0.2, 2, 0.5), darker(HAIR, 0.8), frame(new THREE.Vector3(0.08, 0.2, 0.085 * s), new THREE.Vector3(0.6, 0, s), Y));
    }
    // Blood run down her chin and throat from what she brought up.
    plateAt(h, [0.125, 0.05, -0.01], [1, -0.3, 0], [0, 1, 0], 0.07, 0.03, BLOOD);
  });
  const Th = k.lump(0.09, SKIN, 1.0, 2.33, 0, 1.2, 0.9, 1.2, 0, 0, 0, 0);
  k.rib(Th, [[0.4, -0.6], [0.3, 0.6]], 0.012, VEIN, 2);
  k.rib(Th, [[-0.4, -0.5], [-0.2, 0.5]], 0.012, VEIN, 2);

  // She walks like a beast, hind leg then the foreleg on that side, the belly and the swollen
  // back slung between swinging and rolling after her steps, her head hanging and lolling. A
  // blow: she rears, the arms drawn back, and comes down on them. Dying, her limbs give and
  // she slumps flat, rolling half onto her side.
  const uarm: JointDef = { p: [0.82, 2.18, 0.4], walk: [0.22, Math.PI * 0.5, 0.04, -0.16], wind: [-0.5, -0.4, 0, 0], strike: [0.55, 0, 0, 0], die: [0.3, -0.8, 0, 0], misc: [-0.1, 1.0, 1, 1], tilt: [-0.22, 0, 0.03, 0] };
  const farm: JointDef = { p: [1.08, 1.12, 0.55], walk: [0.1, Math.PI * 0.5 + 0.6, 0, 0.36], flex: [0.35, 0.97, 0, 0], wind: [-0.6, 0, 0, 0], strike: [0.3, 0, 0, 0], die: [0.6, 0, 0, 0], misc: [0, 0.8, 1, 1] };
  return rig(k.p, {
    [J.CHEST]: { p: [-0.95, 1.35, 0], walk: [0.04, 0.4, 0.09, 0], flex: [0, 0, 0.09, 0.04], wind: [0.38, 0, 0, 0], strike: [-0.28, 0, 0, 0], die: [-0.15, 0.4, 0, 0], misc: [0.06, 0.12, 0, 0], tilt: [0, 0, 0.03, 0.03] },
    [J.X]: { p: [0.05, 1.5, 0], walk: [0.05, 1.6, 0.12, 0], flex: [0, 0, 0, 0.04], wind: [0, 0, 0, 0.06], strike: [0, 0, 0, -0.06], die: [0.1, 0.2, 0, -0.08], misc: [0.05, 0.1, 0, 0] },
    [J.X2]: { p: [-0.75, 1.3, 0], walk: [0.04, 2.0, 0.08, 0], flex: [0, 0, 0, 0.04], wind: [-0.1, 0, 0, 0.04], strike: [0.1, 0, 0, -0.03], die: [0.15, 0, 0, -0.06], misc: [0.05, 0.1, 0, 0] },
    [J.HEAD]: { p: [0.86, 2.25, 0], walk: [0.1, 1.3, 0.15, 0], flex: [0, 0, 0.12, 0.1], wind: [0.9, 0, 0, 0], strike: [-0.9, 0, 0, 0], die: [-0.4, 0.3, 0, 0], misc: [0.1, 0.3, 0, 0], tilt: [0.25, 0.2, 0.12, 0.1] },
    // Her arms splayed, the elbows out and bent like a crab's, the right more than the left.
    [J.UARM_L]: uarm, [J.FARM_L]: farm,
    [J.UARM_R]: { ...mirror(uarm), walk: [0.22, Math.PI * 1.5, -0.04, -0.24], tilt: [0.3, 0.1, 0.03, 0] },
    [J.FARM_R]: { ...mirror(farm), walk: [0.1, Math.PI * 1.5 + 0.6, 0, 0.5] },
    [J.THIGH_L]: { p: [-0.95, 1.4, 0.66], walk: [0.32, 0, 0.03, 0], wind: [0.15, 0, 0, 0], strike: [-0.1, 0, 0, 0], die: [0.5, 0.4, 0, 0], misc: [0, 0.3, 1, 2] },
    [J.SHIN_L]: { p: [-0.45, 0.72, 0.72], walk: [0, 0, 0, 0], flex: [-0.5, Math.PI / 2, 0, 0], wind: [-0.25, 0, 0, 0], die: [-0.7, 0, 0, 0], misc: [0, 0.3, 1, 2] },
  }, { stride: 1.7, bob: 0.06, drop: 0.32, turn: 2.2, flinch: 0.15, scale: M, fall: 0, lunge: 0.25 });
}

// ---------------------------------------------------------------------------------------
// The goliath: a man nearly three times a survivor's height, still in what he wore to work: a
// faded blue work shirt burst off his shoulders and down his back, a welder's leather apron,
// scorched and bloodied, and a gauntlet, a rigger's harness over it all with its buckles and
// D-ring, work trousers with a cargo pocket and steel-toed boots laced up, the steel showing
// through the scuffed toe; the welding hood pushed up on his head with the one bit of colour
// he has, a yellow sticker. Bare where he has burst, the muscle swollen under grey skin,
// split and stitched and stapled shut, a chain wound round his right fist and dragging.
// Slow and heavy, hunched, the arms hanging to his knees.
export function goliath(): CreepRig {
  seed = 37;
  const k = new Kit();
  k.cut = 0.465;
  const SKIN = darker(blend(GREEN, DUSK, 0.5), 0.8), SKD = darker(SKIN, 0.78), SKL = lighter(SKIN, 0.08), CREASE = darker(SKIN, 0.45);
  // One grey skin, its patches near it in value, darker on the arms; red kept for the seams.
  const MOTTLE = [darker(SKIN, 0.84), lighter(SKIN, 0.06), blend(SKIN, DUSK, 0.45), blend(SKIN, BLOOD, 0.22)];
  const ARMS = [darker(SKIN, 0.78), darker(SKIN, 0.68), blend(SKIN, BLOOD, 0.28), blend(SKIN, DUSK, 0.6)];
  const ARM = darker(SKIN, 0.85);
  k.low = 2.6;
  const TROUSERS = PAL.olive, TR2 = darker(TROUSERS, 0.75), SHIRT = stained(PAL.denimLight, PAL.dirtDark, 0.2), SHIRT2 = darker(SHIRT, 0.75);
  const APRON = PAL.leather, APRON2 = darker(APRON, 0.7), SCORCH = darker(APRON, 0.45);
  const WEB = blend(PAL.canvas, PAL.olive, 0.4), WEB2 = darker(WEB, 0.75), BOOT = PAL.leatherDark, STEEL = PAL.steel, CHAIN = PAL.steelDark, LINK = blend(PAL.steel, PAL.rust, 0.35), HOOD = PAL.wool;

  // Legs: the trousers with a cargo pocket and a knee worn through, the boots laced up, their
  // steel toes showing through the scuffed leather.
  for (const s of [1, -1]) {
    const z = 0.38 * s;
    k.on(L(s, J.THIGH_L, J.THIGH_R));
    const T = k.seg([0, 2.55, z], [0.04, 1.32, z], 0.3, 0.24, TROUSERS, 6);
    k.rib(T, [[0.05, 1.57 * s], [0.95, 1.57 * s]], 0.03, TR2, 3);
    k.pl(T, 0.5, 1.4 * s, 0.32, 0.24, darker(TROUSERS, 0.88), 0, 0.012);
    k.pl(T, 0.36, 1.4 * s, 0.08, 0.26, TR2, 0, 0.02);
    k.pl(T, 0.36, 1.4 * s, 0.035, 0.035, PAL.steel, 0, 0.026);
    for (const t of [0.75, 0.85]) k.rib(T, [[t, -0.9], [t + 0.04, 0], [t, 0.9]], 0.025, TR2, 2);
    k.bl(T, 0.3, 0.3 * s, 0.12, BLOOD, 1.5, 0.8);
    // A rip down the thigh: the torn edge dark, the skin and a gash in it, blood run from it.
    k.bl(T, 0.42, 0.75 * s, 0.13, darker(TROUSERS, 0.45), 1.8, 0.8, 0.2, 0.008);
    k.bl(T, 0.42, 0.75 * s, 0.1, SKD, 1.7, 0.6, 0.2, 0.012);
    k.pl(T, 0.42, 0.75 * s, 0.16, 0.03, GORE, 0.2, 0.016);
    k.pl(T, 0.62, 0.72 * s, 0.3, 0.04, BLOOD, 0, 0.01);
    k.bl(T, 0.65, -0.3 * s, 0.08, PAL.dirtDark, 1, 1.3);
    // Soaked dark down the front and grimed round the back.
    k.mottle(T, 0.5, 0, 0.4, 3.1, 5, 0.15, [darker(TROUSERS, 0.6), stained(TROUSERS, BLOOD, 0.6), blend(TROUSERS, PAL.mud, 0.6)]);
    k.on(L(s, J.SHIN_L, J.SHIN_R));
    const Sh = k.seg([0.04, 1.34, z], [0.01, 0.5, z], 0.25, 0.2, TROUSERS, 6);
    if (s > 0) {
      // The knee worn through: skin and a wound in the hole.
      k.bl(Sh, 0.1, 0.05, 0.15, darker(TROUSERS, 0.55), 1, 1.2, 0, 0.006);
      k.bl(Sh, 0.1, 0.05, 0.12, SKIN, 0.9, 1.1, 0, 0.01);
      k.wound(Sh, 0.12, 0.1, 0.05);
    } else {
      k.pl(Sh, 0.12, 0, 0.26, 0.26, darker(TROUSERS, 0.8), 0, 0.01);
      for (const d of [-0.1, 0.1]) k.pl(Sh, 0.12 + d * 0.9, 0, 0.02, 0.26, TR2, 0, 0.014);
    }
    k.rib(Sh, [[0.3, -1.0], [0.6, -0.4], [0.85, -0.8]], 0.03, TR2, 2);
    k.mottle(Sh, 0.65, 0, 0.3, 3.1, 4, 0.14, [blend(TROUSERS, PAL.mud, 0.65), darker(TROUSERS, 0.6), stained(TROUSERS, BLOOD, 0.5)]);
    k.seg([0.01, 0.66, z], [0, 0.56, z], 0.23, 0.23, TR2, 8);
    // The trousers' hem torn and hanging over the boot.
    k.addD(ragG(0.4, 0.14, 6, 0.6, false), darker(TROUSERS, 0.7), frame(new THREE.Vector3(0.235, 0.62, z), new THREE.Vector3(1, -0.1, 0), Y));
    k.seg([0, 0.6, z], [0, 0.14, z], 0.21, 0.22, BOOT, 8);
    k.box(0.66, 0.26, 0.44, BOOT, 0.14, 0.15, z);
    k.box(0.16, 0.2, 0.42, PAL.steelDark, 0.43, 0.13, z);
    k.box(0.1, 0.12, 0.3, blend(PAL.steel, PAL.leatherDark, 0.45), 0.47, 0.15, z + 0.04 * s);
    k.box(0.4, 0.07, 0.44, PAL.rubber, 0.23, 0.035, z);
    k.box(0.3, 0.07, 0.44, PAL.rubber, -0.12, 0.035, z);
    for (const x of [-0.03, 0.31]) k.box(0.34, 0.025, 0.47, lighter(BOOT, 0.15), x, 0.08, z);
    for (let i = 0; i < 4; i++) {
      const x = 0.26 + i * 0.055 * 0, y = 0.3 + i * 0.08;
      for (const r of [0.55, -0.55]) k.add(plateG(0.025, 0.22), PAL.canvas, frame(new THREE.Vector3(Math.min(0.23, x - i * 0.008) - 0.0, y - 0.0, z), new THREE.Vector3(1, 0, 0), Y, r));
      for (const dz of [-0.09, 0.09]) k.add(plateG(0.03, 0.03), STEEL, frame(new THREE.Vector3(0.226 - i * 0.008, y, z + dz), new THREE.Vector3(1, 0, 0), Y));
    }
    k.box(0.06, 0.1, 0.1, darker(BOOT, 0.8), -0.2, 0.62, z);
    k.box(0.04, 0.4, 0.3, darker(BOOT, 0.8), 0.215, 0.42, z);
  }
  // The seat of the trousers, the belt and the pouches on it, a hammer through its loop.
  k.on(-1);
  k.box(0.78, 0.55, 1.02, TROUSERS, 0, 2.55, 0);
  for (const s of [1, -1]) {
    k.box(0.43, 0.14, 0.4, PAL.leather, 0.21, 2.78, 0.33 * s);
    k.box(0.43, 0.14, 0.4, PAL.leather, -0.21, 2.78, 0.33 * s);
    k.box(0.26, 0.3, 0.16, PAL.leatherRed, -0.12, 2.6, 0.58 * s);
    k.box(0.27, 0.06, 0.17, darker(PAL.leatherRed, 0.7), -0.12, 2.74, 0.58 * s);
    k.box(0.04, 0.04, 0.17, STEEL, -0.0, 2.7, 0.58 * s);
  }
  k.box(0.4, 0.14, 0.3, PAL.leather, 0.23, 2.78, 0);
  k.box(0.4, 0.14, 0.3, PAL.leather, -0.23, 2.78, 0);
  k.box(0.05, 0.16, 0.2, STEEL, 0.43, 2.78, 0);
  k.box(0.055, 0.08, 0.12, darker(PAL.leather, 0.6), 0.435, 2.78, 0);
  k.box(0.06, 0.04, 0.03, PAL.steelLit, 0.44, 2.78, 0.0);
  // The hammer: a hickory handle through the loop, the head and its claw.
  k.limb([-0.05, 2.25, 0.7], [-0.05, 2.74, 0.68], 0.035, 0.04, PAL.wood, 5, 2);
  k.box(0.2, 0.2, 0.44, PAL.steelDark, -0.05, 2.82, 0.7);
  k.box(0.14, 0.14, 0.2, darker(PAL.steelDark, 0.8), -0.05, 2.78, 1.0, 0.5, 0, 0);
  k.add(plateG(0.16, 0.16), blend(PAL.steelDark, PAL.steelLit, 0.4), frame(new THREE.Vector3(-0.05, 2.82, 0.481), new THREE.Vector3(0, 0, -1), Y));
  k.add(plateG(0.08, 0.4), PAL.rust, frame(new THREE.Vector3(-0.05, 2.921, 0.7), Y, new THREE.Vector3(1, 0, 0)));

  // The trunk: a belly, a barrel chest and shoulders bowed under their own weight, the shirt
  // burst open on them and down his back over the shoulder blades and spine, stitched where he
  // split; the apron's bib and skirt hung in front, the harness over it all.
  k.on(J.CHEST);
  k.vary = [stained(SHIRT, BLOOD, 0.55), darker(SHIRT, 0.6), blend(SHIRT, PAL.dirt, 0.6)]; k.share = 0.38;
  const Bl = k.trunk([0.05, 2.6, 0], [0.08, 3.25, 0], 0.56, 0.62, SHIRT, 8, 0.82);
  k.vary = null;
  k.vary = [stained(SHIRT, BLOOD, 0.55), darker(SHIRT, 0.6), blend(SHIRT, PAL.dirt, 0.6)]; k.share = 0.38;
  const Ch = k.trunk([0.08, 3.2, 0], [-0.05, 3.85, 0], 0.66, 0.64, SHIRT, 8, 0.74);
  k.vary = null;
  k.vary = MOTTLE; k.share = 0.4;
  const Sh = k.trunk([-0.06, 3.78, 0], [0.04, 4.08, 0], 0.62, 0.34, SKIN, 8, 0.72, 2);
  k.vary = null;
  // The hump of his back and neck, bare: the trapezius, the shoulder blades, the spine.
  k.vary = MOTTLE; k.share = 0.4;
  const Tr = k.lump(0.44, SKIN, -0.22, 3.86, 0, 0.9, 0.95, 1.4, 0, 0, -0.25, 1);
  k.vary = null;
  for (const s of [1, -1]) {
    k.bulge(Tr, Math.PI - 0.55 * s, -0.25, 0.2, SKL, 0.4, 1.3, 1.0, 0.3 * s);
    k.bulge(Tr, Math.PI - 0.25 * s, 0.6, 0.16, SKL, 0.5, 1.6, 1.0);
    k.rib(Tr, [[Math.PI - 0.85 * s, -0.5], [Math.PI - 0.45 * s, 0.1], [Math.PI - 0.15 * s, 0.4]], 0.04, CREASE, 2);
  }
  for (let i = 0; i < 5; i++) k.bx(Tr, Math.PI, -0.6 + i * 0.25, 0.05, 0.06, 0.08, SKL, 0, 0.3);
  k.suture(Tr, [[Math.PI + 0.9, -0.4], [Math.PI + 0.6, 0.2], [Math.PI + 0.35, 0.75]], 8, 0.1, true);
  k.wound(Tr, Math.PI - 1.0, 0.1, 0.09, 1.5, 0.8);
  // The shirt burst down the back: its torn edges hanging over the skin.
  for (const s of [1, -1]) k.addD(ragG(0.5, 0.15, 7, 0.6), SHIRT2, frame(new THREE.Vector3(-0.52, 3.5, 0.5 * s), new THREE.Vector3(-0.8, 0.4, 0.5 * s), new THREE.Vector3(0, 1, -0.6 * s)));
  k.rib(Ch, [[0.2, Math.PI - 0.9], [0.8, Math.PI - 0.8]], 0.03, SHIRT2, 2);
  k.rib(Bl, [[0.1, 1.57], [0.9, 1.57]], 0.03, SHIRT2, 2);
  k.rib(Bl, [[0.1, -1.57], [0.9, -1.57]], 0.03, SHIRT2, 2);
  k.mottle(Bl, 0.5, 2.3, 0.4, 0.5, 3, 0.12, [darker(SHIRT, 0.82), stained(SHIRT, BLOOD, 0.4)]);
  k.mottle(Ch, 0.5, -2.3, 0.4, 0.5, 3, 0.12, [darker(SHIRT, 0.82), stained(SHIRT, BLOOD, 0.4)]);
  // The shoulders' bare tops, a seam of staples across them.
  k.suture(Sh, [[0.15, 1.0], [0.55, 0.3], [0.65, -0.6]], 7, 0.1, true);
  k.box(0.05, 0.42, 0.3, SKIN, 0.5, 3.0, -0.3, 0, 0, 0.1);
  k.add(plateG(0.34, 0.035), WET, frame(new THREE.Vector3(0.528, 3.0, -0.3), new THREE.Vector3(1, 0.1, 0), Y));
  for (let i = 0; i < 5; i++) k.add(plateG(0.02, 0.12), i % 2 ? STITCH : STAPLE, frame(new THREE.Vector3(0.532, 2.86 + i * 0.07, -0.3), new THREE.Vector3(1, 0.1, 0), Y, 0.2));
  for (const s of [1, -1]) {
    k.box(0.14, 0.12, 0.24, SHIRT2, 0.36, 3.88, 0.24 * s, 0, 0.3 * s, -0.3);
    // Where the sleeves burst at the shoulder: the torn cloth hanging.
    k.addD(ragG(0.42, 0.18, 7, 0.6), SHIRT, frame(new THREE.Vector3(0.0, 3.6, 0.72 * s), new THREE.Vector3(0, 0, s), Y));
  }
  // The apron: the bib and the skirt to the knees, its stitched edge and pocket, scorched and
  // spattered; the neck strap, the ties round the waist.
  k.box(0.06, 0.65, 0.9, APRON, 0.52, 3.38, 0, 0, 0, -0.06);
  k.box(0.07, 1.12, 1.02, APRON, 0.62, 2.35, 0, 0, 0, 0.06);
  const AX = (y: number) => 0.62 + 0.04 + (y - 2.35) * -0.06;
  for (const s of [1, -1]) for (const y of [1.98, 2.35, 2.72]) k.add(plateG(0.37, 0.04), APRON2, frame(new THREE.Vector3(AX(y) + 0.002, y, 0.47 * s), new THREE.Vector3(1, -0.06, 0), Y));
  for (const z of [-0.33, 0, 0.33]) k.add(plateG(0.04, 0.34), APRON2, frame(new THREE.Vector3(AX(1.82) + 0.002, 1.82, z), new THREE.Vector3(1, -0.06, 0), Y));
  k.add(plateG(0.24, 0.36), APRON2, frame(new THREE.Vector3(AX(2.5) + 0.004, 2.5, 0.18), new THREE.Vector3(1, -0.06, 0), Y));
  k.add(plateG(0.03, 0.36), darker(APRON, 0.55), frame(new THREE.Vector3(AX(2.61) + 0.008, 2.61, 0.18), new THREE.Vector3(1, -0.06, 0), Y));
  for (const dz of [0.02, 0.34]) k.add(plateG(0.03, 0.03), PAL.steelLit, frame(new THREE.Vector3(AX(2.6) + 0.01, 2.6, dz), new THREE.Vector3(1, -0.06, 0), Y));
  for (const [y, z, r, c] of [[2.05, 0.22, 0.14, SCORCH], [2.8, -0.3, 0.1, SCORCH], [1.95, -0.25, 0.1, BLOOD], [2.4, -0.25, 0.12, GORE], [2.2, 0.0, 0.06, CLOT]] as const) {
    k.add(blotchG(r, 7, 0.45, 1.3, 1), c, frame(new THREE.Vector3(AX(y) + 0.006, y, z), new THREE.Vector3(1, -0.06, 0), Y, rr(0, 3)));
  }
  for (const [y, z] of [[2.6, -0.05], [2.3, 0.35], [1.85, 0.1], [2.7, 0.3]]) k.add(plateG(0.035, 0.03), GORE, frame(new THREE.Vector3(AX(y) + 0.01, y, z), new THREE.Vector3(1, -0.06, 0), Y));
  // Its folds hanging down the skirt, the blood run in drips from the stains, the hem torn.
  for (const z of [-0.2, 0.12, 0.4]) for (const y of [2.0, 2.3, 2.6]) k.add(plateG(0.3, 0.05), darker(APRON, 0.6), frame(new THREE.Vector3(AX(y) + 0.003, y, z), new THREE.Vector3(1, -0.06, 0), Y));
  for (const [y, z, h] of [[2.2, -0.25, 0.4], [2.25, -0.3, 0.25], [2.05, 0.0, 0.3], [1.8, -0.25, 0.2]] as const) k.add(plateG(h, 0.025), GORE, frame(new THREE.Vector3(AX(y - h / 2) + 0.012, y - h / 2, z), new THREE.Vector3(1, -0.06, 0), Y));
  k.addD(ragG(1.0, 0.22, 9, 0.65, false), APRON, frame(new THREE.Vector3(AX(1.8) - 0.01, 1.8, 0), new THREE.Vector3(1, -0.06, 0), Y));
  for (const s of [1, -1]) for (const y of [3.23, 3.53]) k.add(plateG(0.3, 0.05), APRON2, frame(new THREE.Vector3(0.557, y, 0.42 * s), new THREE.Vector3(1, 0.06, 0), Y));
  k.add(blotchG(0.12, 7, 0.4, 1, 1.4), SCORCH, frame(new THREE.Vector3(0.56, 3.3, -0.15), new THREE.Vector3(1, 0.06, 0), Y));
  for (const s of [1, -1]) {
    k.box(0.05, 0.05, 0.06, STEEL, 0.55, 3.66, 0.4 * s);
    k.box(0.05, 0.35, 0.06, APRON2, 0.45, 3.85, 0.34 * s, 0, 0, 0.6);
    k.box(0.4, 0.05, 0.05, APRON2, 0.3, 2.82, 0.56 * s, 0, -0.4 * s, 0);
  }
  // The harness: shoulder straps down the front, a chest strap with its buckle, leg straps,
  // the back's cross and D-ring, and the lanyard hanging off it with its hook.
  const buckle = (x: number, y: number, z: number, n: THREE.Vector3) => {
    k.add(box(0.03, 0.13, 0.16), STEEL, frame(new THREE.Vector3(x, y, z), n, Y));
    k.add(plateG(0.07, 0.1), PAL.steelDark, frame(new THREE.Vector3(x, y, z).addScaledVector(n, 0.017), n, Y));
    k.add(plateG(0.02, 0.12), PAL.steelLit, frame(new THREE.Vector3(x, y + 0.05, z).addScaledVector(n, 0.018), n, Y));
  };
  for (const s of [1, -1]) {
    const z = 0.32 * s;
    k.box(0.06, 0.45, 0.12, WEB, 0.57, 3.62, z, 0, 0, -0.06);
    k.box(0.45, 0.06, 0.12, WEB, 0.32, 3.98, z, 0, 0, -0.2);
    k.box(0.06, 0.4, 0.12, WEB, 0.66, 3.0, z, 0, 0, 0.06);
    k.box(0.06, 0.4, 0.12, WEB, 0.66, 2.62, z, 0, 0, 0.06);
    k.box(0.06, 0.44, 0.12, WEB, -0.52, 3.55, z * 0.8, -0.5 * s, 0, 0);
    k.box(0.06, 0.4, 0.12, WEB, -0.5, 3.1, z * 1.3, 0.4 * s, 0, 0);
    k.box(0.06, 0.12, 0.38, WEB, 0.6, 3.38, 0.2 * s);
    for (const y of [3.55, 2.85]) k.add(plateG(0.12, 0.016), WEB2, frame(new THREE.Vector3(0.605 + (y < 3 ? 0.08 : 0), y, z), new THREE.Vector3(1, 0, 0), Y));
    buckle(0.64, 3.2, z, new THREE.Vector3(1, 0.06, 0));
  }
  buckle(0.64, 3.38, 0, new THREE.Vector3(1, 0, 0));
  k.box(0.08, 0.16, 0.16, STEEL, -0.6, 3.75, 0);
  k.add(new THREE.TorusGeometry(0.075, 0.018, 3, 6, Math.PI), PAL.steelLit, frame(new THREE.Vector3(-0.64, 3.84, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0.4, 0)));
  k.seg([-0.62, 3.7, 0], [-0.7, 3.25, 0.05], 0.035, 0.035, WEB, 4);
  k.seg([-0.7, 3.25, 0.05], [-0.62, 2.85, 0.1], 0.035, 0.035, WEB, 4);
  k.add(new THREE.TorusGeometry(0.07, 0.016, 3, 6), PAL.steelLit, mat([-0.61, 2.74, 0.1], 0, 0, 0, 1).multiply(new THREE.Matrix4().makeScale(0.7, 1.3, 1)));
  k.box(0.02, 0.1, 0.02, STEEL, -0.565, 2.74, 0.1, 0, 0, 0.2);

  // Shoulders bare where the sleeves burst, the muscle swollen, arms hanging to the knees,
  // split and stapled; a gauntlet on the left hand, a chain wound round the right fist and
  // dragging.
  for (const s of [1, -1]) {
    const z = 0.96 * s;
    k.on(L(s, J.UARM_L, J.UARM_R));
    // The deltoid, round into the trunk, no edge on top.
    k.vary = ARMS; k.share = 0.4;
    k.lump(0.3, ARM, 0.0, 3.78, z * 0.95, 1.0, 0.95, 1.0, 0, 0, 0, 1);
    k.share = 0.48;
    const U = k.trunk([0.02, 3.72, z], [0.04, 2.7, z], 0.28, 0.23, ARM, 6);
    k.vary = null;
    k.bulge(U, 0.45, 0.1, 0.16, SKL, 0.55, 2.0, 1.1);
    k.bulge(U, 0.4, Math.PI, 0.15, SKIN, 0.55, 2.0, 1.1);
    k.rib(U, [[0.25, 0.75 * s], [0.75, 0.6 * s]], 0.045, CREASE, 2);
    k.rib(U, [[0.2, -1.2], [0.14, 0], [0.2, 1.2]], 0.045, CREASE, 2);
    k.rib(U, [[0.8, -0.9], [0.74, 0], [0.8, 0.9]], 0.04, CREASE, 2);
    k.rib(U, [[0.15, -0.5], [0.5, -0.3], [0.9, -0.6]], 0.028, VEIN, 2, 0.01, 0.6);
    k.suture(U, [[0.15, 1.3 * s], [0.85, 1.15 * s]], 5, 0.07);
    // Old blood and grime down the arm; on the left a dirty bandage wound round it.
    k.bl(U, 0.5, -0.2 * s, 0.15, BLOOD, 1.7, 0.9, 0.3, 0.012);
    k.bl(U, 0.25, 0.4 * s, 0.11, PAL.dirtDark, 1.3, 1.0, 0, 0.012);
    if (s > 0) for (const t of [0.56, 0.66]) k.rib(U, [[t, -2.2], [t + 0.02, -0.7], [t - 0.01, 0.7], [t + 0.02, 2.2]], 0.1, blend(PAL.canvas, BLOOD, t > 0.6 ? 0.35 : 0.15), 1, 0.014);
    k.wound(U, 0.7, -0.6 * s, 0.07, 1.6, 0.8);
    k.bl(U, 0.3, 2.6 * s, 0.1, CLOT, 1.3, 1);
    k.on(L(s, J.FARM_L, J.FARM_R));
    k.vary = ARMS; k.share = 0.48;
    const Fa = k.trunk([0.04, 2.74, z], [0.08, 1.75, z], 0.27, 0.19, ARM, 6);
    k.vary = null;
    // The point of the elbow, and the forearm swelling under it.
    k.bulge(Fa, 0.04, Math.PI, 0.15, SKD, 0.7, 1.2, 1.1);
    k.bulge(Fa, 0.28, 0, 0.17, SKL, 0.5, 1.8, 1.2);
    for (const t of [0.02, 0.07]) k.rib(Fa, [[t, -0.7], [t + 0.02, 0.6]], 0.025, CREASE, 2);
    k.bulge(Fa, 0.2, 0.4, 0.15, SKL, 0.55, 2.0, 1.0);
    k.rib(Fa, [[0.15, -0.3], [0.45, -0.1], [0.7, -0.35]], 0.026, VEIN, 2);
    k.rib(Fa, [[0.45, -0.1], [0.6, 0.3]], 0.02, VEIN, 2);
    k.bl(Fa, 0.4, 0.3 * s, 0.09, BLOOD, 1.5, 0.8);
    k.bl(Fa, 0.55, -0.5 * s, 0.13, BLOOD, 1.8, 0.9, 0.2, 0.012);
    if (s > 0) {
      // The welder's gauntlet: a flared cuff to mid-forearm, stitched, the fingers in leather.
      const G = k.seg([0.07, 2.12, z], [0.08, 1.7, z], 0.25, 0.22, APRON, 8);
      k.seg([0.07, 2.15, z], [0.07, 2.05, z], 0.26, 0.26, APRON2, 8);
      for (const a of [0.0, 1.6, -1.6]) k.rib(G, [[0.1, a], [0.95, a]], 0.02, lighter(APRON, 0.2), 2);
      k.bl(G, 0.5, 0.6, 0.08, SCORCH, 1.2, 1);
      k.group(mat([0.1, 1.72, z], 0, 0, -1.55, 3.1), (h) => hand(h, APRON, 1, 0.4, 0.2, 1, APRON2));
    } else {
      // The chain wound round the wrist and the fist, its links catching the light.
      for (const y of [2.0, 1.9, 1.8]) {
        k.addD(new THREE.TorusGeometry(0.215, 0.035, 3, 6), CHAIN, mat([0.07, y, z], Math.PI / 2, 0, 0.1 * (y - 1.9) * 10));
        for (let i = 0; i < 10; i += 2) {
          const a = (i / 10) * Math.PI * 2;
          k.add(plateG(0.05, 0.07), LINK, frame(new THREE.Vector3(0.07 + Math.cos(a) * 0.255, y, z + Math.sin(a) * 0.255), new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), Y));
        }
      }
      k.group(mat([0.1, 1.72, z], 0, 0, -1.55, 3.1), (h) => hand(h, SKD, 1, 0.85, 0.08, -1));
    }
  }
  // The chain, hanging from the right fist to the ground and over it: real links, each turned
  // across the last.
  k.on(J.FARM_R);
  for (let i = 0; i < 6; i++) {
    const y = 1.22 - i * 0.2, z = -0.96 + 0.012 * i, x = 0.2 + 0.014 * i;
    const g = new THREE.TorusGeometry(0.1, 0.032, 3, 4); g.scale(0.75, 1.35, 1);
    k.add(g, i % 2 ? CHAIN : LINK, mat([x, y, z], 0, i % 2 ? Math.PI / 2 : 0, 0));
  }
  k.box(0.1, 0.24, 0.1, PAL.steelDark, 0.32, 0.08, -0.88, 0, 0, 0.6);
  k.box(0.1, 0.06, 0.12, PAL.steelDark, 0.4, 0.03, -0.88);

  // The head: small for the body, bald, the crown split and stitched, the brow heavy, the eyes
  // sunk, the jaw hanging on its teeth; the neck thick and corded. The welding hood is pushed
  // up and back off his face, its lens dark, the yellow sticker on its side.
  k.on(J.HEAD);
  const h0 = k.p.length;
  const N = k.seg([0.18, 3.92, 0], [0.34, 4.18, 0], 0.23, 0.22, SKIN, 5);
  for (const s of [1, -1]) k.rib(N, [[0.1, 0.6 * s], [0.9, 0.3 * s]], 0.04, SKL, 2);
  k.rib(N, [[0.2, -1.6], [0.7, -1.3]], 0.025, VEIN, 2);
  k.group(mat([0.3, 4.02, 0], 0, 0, -0.12, 2.3), (h) => {
    const sk = head(h, { skin: SKIN, gape: 0.9, bald: true, teeth: 7, det: 1 });
    h.suture(sk, [[0.4, 0.85], [-0.5, 1.2], [-1.6, 0.9]], 7, 0.035, true);
    h.suture(sk, [[1.5, 0.4], [2.1, 0.9]], 4, 0.03);
    h.wound(sk, 2.6, 0.3, 0.025, 1.4, 0.8);
    // The jaw and chin bloodied.
    plateAt(h, [0.142, 0.07, 0], [1, -0.25, 0], [0, 1, 0], 0.045, 0.09, BLOOD);
  });
  k.box(0.36, 0.06, 0.4, SKD, 0.28, 4.47, 0, 0, 0, -0.12);
  // The hood, pushed back further off his face.
  const hood0 = k.p.length;
  k.box(0.38, 0.08, 0.4, HOOD, 0.22, 4.68, 0, 0, 0, 0.55);
  for (const s of [1, -1]) k.box(0.34, 0.28, 0.06, HOOD, 0.2, 4.55, 0.25 * s, 0, 0, 0.55);
  k.box(0.18, 0.06, 0.22, PAL.ink, 0.32, 4.79, 0, 0, 0, 0.55);
  k.box(0.2, 0.02, 0.26, PAL.steelDark, 0.32, 4.765, 0, 0, 0, 0.55);
  k.box(0.1, 0.06, 0.1, PAL.hardHat, 0.08, 4.62, 0.12, 0, 0, 0.55);
  k.add(plateG(0.07, 0.07), PAL.hardHat, frame(new THREE.Vector3(0.18, 4.52, 0.284), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0.5, 1, 0)));
  const tip = new THREE.Matrix4().makeTranslation(0.12, 4.5, 0).multiply(new THREE.Matrix4().makeRotationZ(0.35)).multiply(new THREE.Matrix4().makeTranslation(-0.12, -4.5, 0));
  for (const q of k.p.slice(hood0)) q.geo.applyMatrix4(tip);
  // The headgear's band round the skull and its ratchet knob.
  const band = prism(0.27, 0.27, 0.05, 8, 0.9, 0);
  k.addD(band, PAL.rubber, mat([0.32, 4.43, 0], 0, 0, -0.12));
  for (const s of [1, -1]) k.box(0.08, 0.08, 0.04, PAL.rubber, 0.2, 4.5, 0.29 * s);
  k.bl(N, 0.5, 0.0, 0.12, BLOOD, 1.6, 0.8);
  // Stooped: the head, a size bigger than it was, hung forward off the hunch.
  const stoop = new THREE.Matrix4().makeTranslation(0.4, 3.92, 0).multiply(new THREE.Matrix4().makeRotationZ(-0.22)).multiply(new THREE.Matrix4().makeScale(1.12, 1.12, 1.12)).multiply(new THREE.Matrix4().makeTranslation(-0.3, -4.0, 0));
  for (const q of k.p.slice(h0)) q.geo.applyMatrix4(stoop);

  // A slow, heavy tread: the weight thrown onto each foot in turn, the body rolling over it and
  // sinking as it lands, the hanging arms swinging late, the chained fist less than the other.
  // A blow: he rears back and twists, the gauntleted fist high, and brings it down overhand
  // with his whole weight. Dying, his knees go, and he falls on his face like a tree.
  const thigh: JointDef = { p: [0, 2.45, 0.38], walk: [0.37, 0, 0.04, 0.08], wind: [-0.12, 0, 0, 0], strike: [0.25, 0, 0, 0], die: [0.5, 0, -0.08, 0], misc: [0, 0.2, 1, 2] };
  const shin: JointDef = { p: [0.04, 1.33, 0.38], walk: [0, 0, 0, -0.14], flex: [-0.7, Math.PI / 2, 0, 0], wind: [-0.3, 0, 0, 0], strike: [-0.15, 0, 0, 0], die: [-1.4, 0, 0, 0], misc: [0, 0.2, 1, 2] };
  const uarm: JointDef = { p: [0, 3.85, 0.96], walk: [0.2, Math.PI + 0.5, -0.04, 0.14], flex: [0, 0, 0, 0.04], wind: [2.5, -0.5, 0, 0], strike: [0.6, 0.15, 0, 0], die: [-0.2, -0.6, 0, 0], misc: [-0.1, 0.6, 1, 1], tilt: [-0.08, 0, 0.03, 0] };
  const farm: JointDef = { p: [0.04, 2.72, 0.96], walk: [0.14, Math.PI + 1.2, 0, 0.5], flex: [0.15, 0.6, 0, 0.05], wind: [0.9, 0, 0, 0], strike: [-0.15, 0, 0, 0], die: [0.5, 0, 0, 0], misc: [0, 0.5, 1, 1] };
  return rig(k.p, {
    [J.CHEST]: { p: [0, 2.5, 0], walk: [0.04, 0.5, 0.11, -0.27], flex: [0.03, 0.5, 0.1, 0.03], wind: [0.35, 0, 0.3, 0], strike: [-0.55, 0, -0.25, 0], die: [-0.6, 0, 0.15, 0], misc: [0.06, 0.12, 0, 0], tilt: [0.03, 0, 0.02, 0.03] },
    [J.HEAD]: { p: [0.3, 4.0, 0], walk: [0.06, 1.3, 0.1, 0.16], flex: [0, 0, 0.06, 0.06], wind: [0.3, 0, 0, 0], strike: [-0.35, 0, 0, 0], die: [-0.5, 0.2, 0, 0], misc: [0.12, 0.2, 0, 0], tilt: [0.12, 0.1, 0.06, 0.08] },
    [J.UARM_L]: uarm, [J.FARM_L]: farm,
    // The chained arm swings less, dragged by its weight.
    [J.UARM_R]: { ...mirror(uarm), walk: [0.12, Math.PI * 2 + 0.6, 0.04, -0.02], tilt: [0.14, -0.1, 0.02, 0] }, [J.FARM_R]: { ...mirror(farm), walk: [0.08, Math.PI * 2 + 1.3, 0, 0.22] },
    [J.THIGH_L]: thigh, [J.SHIN_L]: shin,
  }, { stride: 3.6, bob: 0.13, drop: 0.95, turn: 3, flinch: 0.1, scale: M, edge: 0.8, lie: 0.35, crouch: 0.2, lunge: 0.4 });
}
