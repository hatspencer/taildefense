// A survivor's body, clothes and kit.
import * as THREE from 'three/webgpu';
import { HEAD, J_ELBOW, J_KNEE, J_NECK, K, Kit, armZ, legZ, taper, toScale } from './heroKit';
import type { Dangle } from './hero/types';
import { Body, type Look } from './look';
import { PAL, blend, darker, lighter, mute } from './palette';
import { type Part, box, part, playerColor } from './util';

// The player's colour as a survivor wears it: muted, worn and a good deal darker, as deep as the
// picture's teal shirt and denim, so the lit side reads against the dark and the skin stands out.
// Its saturation is held in a narrow band, so no colour goes sweet and none goes grey: worn,
// dusty cloth, each hue still named at a distance.
export function garment(id: number): number {
  const c = blend(darker(mute(playerColor(id), 0.5, 0.1), 0.95), 0x6a5a40, 0.08);
  const r = (c >> 16) / 255, g = ((c >> 8) & 255) / 255, b = (c & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d <= 0) return c;
  const s = Math.max(0.32, Math.min(0.4, d / mx)), lo = mx * (1 - s);
  // Each channel keeps its place between the lowest and the highest, the spread rescaled.
  const f = (x: number) => Math.round((lo + (x - mn) / d * (mx - lo)) * 255);
  return (f(r) << 16) | (f(g) << 8) | f(b);
}

// The head turns on the neck at NECK, in the hero's units.
export const NECK = J_NECK * K;
// Head parts built at true size, made big about the neck.
export function bigHead(ps: Part[]): Part[] {
  for (const p of ps) { p.geo.translate(0, -J_NECK, 0); p.geo.scale(HEAD, HEAD, HEAD); p.geo.translate(0, J_NECK, 0); }
  return ps;
}

// Night vision goggles: a strap round the head, a mount on the brow and twin tubes over the
// eyes, and their green lenses.
export const LENSES: Part[] = toScale(bigHead([part(box(0.01, 0.034, 0.034), 0x8cff6a, 0.177, 1.675, 0.036), part(box(0.01, 0.034, 0.034), 0x8cff6a, 0.177, 1.675, -0.036)]));
export const GOGGLES: Part[] = toScale(bigHead([
  part(taper(0.205, 0.175, 0.2, 0.17, 0.03), 0x1c1e1a, -0.008, 1.715),
  part(box(0.04, 0.03, 0.05), 0x2c302a, 0.1, 1.72),
  part(box(0.04, 0.06, 0.13), 0x2c302a, 0.12, 1.69),
  part(box(0.05, 0.045, 0.045), 0x22251f, 0.15, 1.675, 0.036),
  part(box(0.05, 0.045, 0.045), 0x22251f, 0.15, 1.675, -0.036),
]));

export type Pair = [Part[], Part[]];
// A figure in pieces, by the joint each hangs from: torso, hips, head (with the hair that
// swings as tail), the pack that bounces on the torso, and each limb's pieces, [+z side, -z side]. The hands are
// apart from their forearms so the taunt can swap one for a finger.
// dangle: what hangs free and swings on a spring of its own (build spec 2.4), at most four:
// its parts and pivot in the figure's units (metres times K, standing, as every other piece's
// parts), the head's already made big. Until the rig hangs them (DANGLES.mounted), figure()
// also lays each one's parts on its parent's piece, so they are drawn, rigid: chest ones on
// the pack (which bounces), the rest on the piece they hang from.
export interface Figure {
  torso: Part[]; hips: Part[]; head: Part[]; tail: Part[]; pack: Part[];
  upper: Pair; fore: Pair; thigh: Pair; shin: Pair;
  dangle: Dangle[];
}
// Set mounted when the rig hangs Figure.dangle on springs of its own (then figure() leaves
// their parts off the pieces).
export const DANGLES = { mounted: false };

// A ring of a loft: its height, the x of its middle, its half depth (along x) and half width
// (along z).
type Ring = [number, number, number, number];
type Ends = 'both' | 'top' | 'bottom' | 'none';
type V3 = [number, number, number];
const TAU = Math.PI * 2;

// Rings stacked up y and skinned, seg corners each: limbs, trunk, skull, hats. Ends keeps the
// caps that show. An arc [from, to] in turns (0 is +x, a quarter +z) makes an open shell instead
// (a jacket open at the front, the hair round the back of the head, a knee pad).
function loft(rings: Ring[], seg = 8, ends: Ends = 'both', arc?: [number, number], sq = 1): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const n = arc ? seg + 1 : seg;
  for (const [y, x, rx, rz] of rings) for (let k = 0; k < n; k++) {
    const a = arc ? (arc[0] + (arc[1] - arc[0]) * k / seg) * TAU : (k + 0.5) * TAU / seg;
    const c = Math.cos(a), si = Math.sin(a);
    pos.push(x + rx * Math.sign(c) * Math.abs(c) ** sq, y, rz * Math.sign(si) * Math.abs(si) ** sq);
  }
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < seg; k++) {
    const kk = arc ? k + 1 : (k + 1) % seg;
    const a = i * n + k, b = i * n + kk, c = (i + 1) * n + kk, d = (i + 1) * n + k;
    idx.push(a, d, b, b, d, c);
  }
  if (!arc) {
    const cap = (i: number, top: boolean) => {
      const c = pos.length / 3;
      pos.push(rings[i][1], rings[i][0], 0);
      for (let k = 0; k < seg; k++) {
        const a = i * n + k, b = i * n + (k + 1) % seg;
        if (top) idx.push(c, b, a); else idx.push(c, a, b);
      }
    };
    if (ends === 'both' || ends === 'bottom') cap(0, false);
    if (ends === 'both' || ends === 'top') cap(rings.length - 1, true);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

// A loft along x (a foot, a sole, a bedroll's length): rings of [x, y of the middle, half height,
// half width]; 'top' is the end furthest along x.
function loftX(rings: [number, number, number, number][], seg = 8, ends: Ends = 'both'): THREE.BufferGeometry {
  const g = loft(rings.map(([x, y, ry, rz]) => [x, -y, ry, rz] as Ring), seg, ends);
  g.rotateZ(-Math.PI / 2);
  return g;
}

// Rings grown by d all round, cut to the heights y0..y1 (the rings there put in by
// interpolation).
function grow(rs: Ring[], d: number, y0 = -1e9, y1 = 1e9, dx = 0): Ring[] {
  const out: Ring[] = [];
  const at = (y: number) => ringAt(rs, y);
  if (y0 > rs[0][0]) out.push(at(y0));
  for (const r of rs) if (r[0] > y0 && r[0] < y1) out.push(r);
  if (y1 < rs[rs.length - 1][0]) out.push(at(y1));
  return out.map(([y, x, rx, rz]) => [y, x + dx, rx + d, rz + d]);
}
function ringAt(rs: Ring[], y: number): Ring {
  if (y <= rs[0][0]) return [y, rs[0][1], rs[0][2], rs[0][3]];
  for (let i = 1; i < rs.length; i++) if (y <= rs[i][0]) {
    const a = rs[i - 1], b = rs[i], u = (y - a[0]) / (b[0] - a[0]);
    return [y, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u];
  }
  const l = rs[rs.length - 1];
  return [y, l[1], l[2], l[3]];
}

// One face, w wide (z) and h tall, facing +x: a patch, a stain or a flap lying on a surface.
const plate = (w: number, h: number) => new THREE.PlaneGeometry(w, h).rotateY(Math.PI / 2);

// Wear painted on a loft's own faces, a facet at a time, as the picture paints worn cloth: dirt
// gathering towards a hem, grease or fading in patches, planes lit or shaded by the way they
// face. Each colour's faces become one part, so the paint costs no triangles. Folds are strokes
// laid on the cloth (folds() below).
// A region: from y0 to y1, round the angle th (0 the front, a quarter turn +z) by w either way,
// and what happens there: 'dirt' darkens a step to mud, 'grease' to a dark oily shade, 'fade'
// pales; 'lit' and 'shade' paint every face there a step lighter or darker (skin: cheek and
// jaw). 'oil', 'rust', 'wear' and 'mud' are the clear stains, one solid patch each.
type Spot = [number, number, number, number, 'dirt' | 'grease' | 'fade' | 'lit' | 'shade' | 'bright' | 'oil' | 'rust' | 'wear' | 'mud'];
interface Wear {
  spots?: Spot[];
  // Dirt rising from the bottom: full at y0, gone by y1, at most k of the way to mud.
  hem?: [number, number, number];
  // How strongly the cloth is painted by the way it faces: planes turned up a step lighter,
  // planes turned down a step darker, as the picture groups its values (0 leaves it flat).
  form?: number;
  seed?: number;
}
const lum = (x: number) => 0.299 * ((x >> 16) & 255) + 0.587 * ((x >> 8) & 255) + 0.114 * (x & 255);
const hash = (a: number) => { const s = Math.sin(a * 12.9898 + 78.233) * 43758.5453; return s - Math.floor(s); };
const angDist = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
let seedN = 1;
// The loft's faces painted, as parts; x and z place it.
function loftWorn(rings: Ring[], base: number, w: Wear, x = 0, z = 0, seg = 8, ends: Ends = 'both', arc?: [number, number], sq = 1): Part[] {
  const seed = (w.seed ?? seedN++) * 17.31;
  const mud = PAL.mud;
  const q3 = (t: number) => Math.round(Math.max(0, Math.min(1, t)) * 3) / 3;
  const form = w.form ?? 1;
  const pale = lum(base) > 140;
  // The radius of a ring towards th, and the slope of the cloth between two rings there: how
  // far the face turns up (positive) or down.
  const rad = (r: Ring, th: number) => Math.hypot(r[2] * Math.cos(th), r[3] * Math.sin(th));
  const paint = (i: number, k: number, y: number, th: number): number => {
    // Wear runs three bands along the limb and one face across, so it reads as streaks.
    const nb = hash(seed + Math.floor(i / 3) * 5.17 + k * 2.93);
    let col = base;
    if (form && i >= 0 && i + 1 < rings.length) {
      const a = rings[i], b = rings[i + 1], dy = b[0] - a[0];
      const up = dy > 0 ? (rad(a, th) - rad(b, th)) / dy : 0;
      if (up > 0.9) col = lighter(col, (pale ? 0.1 : 0.2) * form);
      else if (up > 0.35) col = lighter(col, (pale ? 0.05 : 0.1) * form);
      else if (up < -0.35) col = darker(col, 1 - 0.2 * form);
    }
    for (const [y0, y1, c, wd, kind] of w.spots ?? []) {
      if (y < y0 || y > y1 || angDist(th, c) > wd) continue;
      if (kind === 'lit') { col = lighter(col, 0.05); continue; }
      if (kind === 'shade') { col = darker(col, 0.8); continue; }
      if (kind === 'bright') { col = lighter(col, 0.14); continue; }
      // Wear a step paler, duller or darker; a stain one clear patch of pale wear, oil, rust or
      // mud. Pale cloth does not pale: it dirties.
      const wear = (t: number) => pale ? col : blend(col, lighter(mute(col, 0.6, 0.3), 0.22), t);
      col = kind === 'fade' ? wear(0.28) : kind === 'wear' ? (pale ? blend(col, mud, 0.3) : wear(0.6))
        : kind === 'grease' ? darker(col, 0.86) : kind === 'oil' ? darker(blend(col, PAL.ink, 0.2), 0.7)
        : kind === 'rust' ? blend(col, 0x6a3a20, 0.55)
        : kind === 'mud' ? blend(col, mud, 0.5) : blend(col, mud, 0.22);
    }
    if (w.hem) {
      const [y0, y1, kk] = w.hem;
      const t = q3(((y1 - y) / (y1 - y0)) * (0.6 + 0.6 * nb));
      if (t > 0) col = blend(col, mud, t * kk);
    }
    return col;
  };
  const buckets = new Map<number, number[]>();
  const n = arc ? seg + 1 : seg;
  const P: V3[] = [];
  for (const [y, cx, rx, rz] of rings) for (let k = 0; k < n; k++) {
    const a = arc ? (arc[0] + (arc[1] - arc[0]) * k / seg) * TAU : (k + 0.5) * TAU / seg;
    const c = Math.cos(a), si = Math.sin(a);
    P.push([x + cx + rx * Math.sign(c) * Math.abs(c) ** sq, y, z + rz * Math.sign(si) * Math.abs(si) ** sq]);
  }
  const tri = (col: number, a: V3, b: V3, c: V3) => {
    let arr = buckets.get(col);
    if (!arr) { arr = []; buckets.set(col, arr); }
    arr.push(...a, ...b, ...c);
  };
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < seg; k++) {
    const kk = arc ? k + 1 : (k + 1) % seg;
    const th = arc ? (arc[0] + (arc[1] - arc[0]) * (k + 0.5) / seg) * TAU : (k + 1) * TAU / seg;
    const col = paint(i, k, (rings[i][0] + rings[i + 1][0]) / 2, th);
    const a = P[i * n + k], b = P[i * n + kk], c = P[(i + 1) * n + kk], d = P[(i + 1) * n + k];
    tri(col, a, d, b); tri(col, b, d, c);
  }
  if (!arc) {
    const cap = (i: number, top: boolean) => {
      const ctr: V3 = [x + rings[i][1], rings[i][0], z];
      for (let k = 0; k < seg; k++) {
        const a = P[i * n + k], b = P[i * n + (k + 1) % seg];
        const col = paint(top ? i - 1 : i, k, rings[i][0], (k + 1) * TAU / seg);
        if (top) tri(col, ctr, b, a); else tri(col, ctr, a, b);
      }
    };
    if (ends === 'both' || ends === 'bottom') cap(0, false);
    if (ends === 'both' || ends === 'top') cap(rings.length - 1, true);
  }
  return [...buckets].map(([col, arr]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    return { geo: g, color: col };
  });
}

// The kit with lofts, faces and points on a surface.
class FK extends Kit {
  W(rs: Ring[], col: number, w: Wear, x = 0, z = 0, seg = 8, ends: Ends = 'both', arc?: [number, number], sq = 1): void {
    this.to.push(...loftWorn(rs, col, w, x, z, seg, ends, arc, sq));
  }
  L(rs: Ring[], col: number, x = 0, z = 0, seg = 8, ends: Ends = 'both', arc?: [number, number], sq = 1): void {
    this.to.push(part(loft(rs, seg, ends, arc, sq), col, x, 0, z));
  }
  LX(rs: [number, number, number, number][], col: number, z = 0, seg = 8, ends: Ends = 'both'): void {
    this.to.push(part(loftX(rs, seg, ends), col, 0, 0, z));
  }
  // A face at p turned ry about y (and rz, tipping it back), w by h.
  f(w: number, h: number, col: number, p: V3, ry = 0, rz = 0): void {
    this.to.push(part(plate(w, h), col, p[0], p[1], p[2], 0, ry, rz));
  }
  // A line of bars through points: a strap, a cord, a lace.
  line(pts: V3[], dx: number, dz: number, col: number): void {
    for (let i = 0; i + 1 < pts.length; i++) this.seg(pts[i], pts[i + 1], dx, dz, col);
  }
  ballAt(r: number, col: number, x: number, y: number, z: number, ws = 6, hs = 4): void {
    this.to.push(part(new THREE.SphereGeometry(r, ws, hs), col, x, y, z));
  }
  // A flat ribbon w wide through points, facing out along each point's normal: a strap, a seam
  // or a fold lying on a surface, two triangles a stretch.
  // A ribbon through points with the normal n gives at each, lifted off them along it.
  flat(pts: V3[], w: number, col: number, n: (p: V3) => V3, lift = 0): void {
    const ns = pts.map((p) => { const v = n(p), l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l] as V3; });
    this.strip(pts.map((p, i) => [p[0] + ns[i][0] * lift, p[1] + ns[i][1] * lift, p[2] + ns[i][2] * lift] as V3), ns, w, col);
  }
  // A tube swept through points: at each a ring of seg corners, rn thick along the normal n
  // gives there and rs wide across it (a cord, a hanging strap, a scarf's end, a lock of hair).
  // seg 3 puts one corner out along n and a flat face under it: a ridge lying on a surface.
  // ends: 'none' leaves both open (each buried in something), 'top' caps the last.
  sweep(pts: V3[], r: [number, number][], col: number, n: (p: V3) => V3, seg = 4, ends: Ends = 'none'): void {
    const pos: number[] = [], T = new THREE.Vector3(), N = new THREE.Vector3(), S = new THREE.Vector3();
    const ring: V3[][] = pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      N.set(...n(p)); N.addScaledVector(T, -N.dot(T)).normalize();
      S.crossVectors(T, N);
      const [rn, rs] = r[Math.min(i, r.length - 1)];
      const out: V3[] = [];
      for (let k = 0; k < seg; k++) {
        const ang = seg === 3 ? k * TAU / 3 : (k + 0.5) * TAU / seg, c = Math.cos(ang), s = Math.sin(ang);
        out.push([p[0] + N.x * rn * c + S.x * rs * s, p[1] + N.y * rn * c + S.y * rs * s, p[2] + N.z * rn * c + S.z * rs * s]);
      }
      return out;
    });
    for (let i = 0; i + 1 < ring.length; i++) for (let k = 0; k < seg; k++) {
      const kk = (k + 1) % seg, a = ring[i][k], b = ring[i][kk], c = ring[i + 1][kk], d = ring[i + 1][k];
      pos.push(...a, ...b, ...d, ...b, ...c, ...d);
    }
    const cap = (i: number, top: boolean) => {
      const p = pts[i];
      for (let k = 0; k < seg; k++) { const a = ring[i][k], b = ring[i][(k + 1) % seg]; if (top) pos.push(...p, ...a, ...b); else pos.push(...p, ...b, ...a); }
    };
    if (ends === 'both' || ends === 'bottom') cap(0, false);
    if (ends === 'both' || ends === 'top') cap(pts.length - 1, true);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.to.push({ geo: g, color: col });
  }
  // A padded band lying on a surface along pts (n its normal at each): a face t proud of it and
  // w wide, and its two edges walls down to the surface in a darker value, so it stands off
  // with a dark rim (a pack's shoulder strap, a leg strap, a suspender).
  pad(pts: V3[], w: number, t: number, col: number, edge: number, n: (p: V3) => V3): void {
    const T = new THREE.Vector3(), N = new THREE.Vector3(), S = new THREE.Vector3();
    const F: V3[][] = [], B: V3[][] = [];
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      N.set(...n(p)); N.addScaledVector(T, -N.dot(T)).normalize();
      S.crossVectors(T, N).multiplyScalar(w / 2);
      const f = (sd: number, lift: number, wide: number): V3 => [p[0] + N.x * lift + S.x * sd * wide, p[1] + N.y * lift + S.y * sd * wide, p[2] + N.z * lift + S.z * sd * wide];
      F.push([f(1, t, 0.86), f(-1, t, 0.86)]); B.push([f(1, 0, 1.06), f(-1, 0, 1.06)]);
    });
    const face: number[] = [], rim: number[] = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const [l0, r0] = F[i], [l1, r1] = F[i + 1];
      face.push(...r0, ...l0, ...r1, ...l0, ...l1, ...r1);
      const [bl0, br0] = B[i], [bl1, br1] = B[i + 1];
      rim.push(...bl0, ...bl1, ...l0, ...l0, ...bl1, ...l1, ...br0, ...r0, ...br1, ...r0, ...r1, ...br1);
    }
    for (const [arr, c] of [[face, col], [rim, edge]] as [number[], number][]) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      this.to.push({ geo: g, color: c });
    }
  }
  strip(pts: V3[], ns: V3[], w: number, col: number): void {
    const pos: number[] = [];
    const v = new THREE.Vector3(), t = new THREE.Vector3(), n = new THREE.Vector3();
    const side = (i: number): THREE.Vector3 => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      t.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      n.set(...ns[i]);
      return v.crossVectors(t, n).normalize().multiplyScalar(w / 2);
    };
    const L: V3[] = [], R: V3[] = [];
    pts.forEach((p, i) => { const s = side(i); L.push([p[0] + s.x, p[1] + s.y, p[2] + s.z]); R.push([p[0] - s.x, p[1] - s.y, p[2] - s.z]); });
    for (let i = 0; i + 1 < pts.length; i++) pos.push(...R[i], ...L[i], ...R[i + 1], ...L[i], ...L[i + 1], ...R[i + 1]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.to.push({ geo: g, color: col });
  }
}

// A point on a lofted surface: the ring at y, the angle th round it (0 the front, a quarter
// turn +z), d out from it; with the turn about y that faces a part out along its normal.
function onRing(rs: Ring[], y: number, th: number, d = 0): { p: V3; ry: number } {
  const [, cx, rx, rz] = ringAt(rs, y);
  const c = Math.cos(th), s = Math.sin(th);
  const nx = c / rx, nz = s / rz, nl = Math.hypot(nx, nz);
  const fac = 0.985;
  return { p: [cx + rx * c * fac + d * nx / nl, y, rz * s * fac + d * nz / nl], ry: -Math.atan2(nz, nx) };
}

// Out from a limb's axis at z.
const ax = (z: number) => (p: V3): V3 => [p[0], 0, p[2] - z];
// Out of the head, and up over the crown.
const dN = (p: V3): V3 => [p[0] + 0.01, Math.max(0, p[1] - 1.74) * 3, p[2]];
// Back from a pack's back, and up from the top of a shoe.
const bN = (): V3 => [-1, 0, 0];
const uN = (): V3 => [0.5, 1, 0];
// The out-facing normal at a point onRing gave, from its turn.
const nrm = (ry: number): V3 => [Math.cos(ry), 0, -Math.sin(ry)];

// Fold strokes on a lofted surface (x, z place it): each [y, th, ang, len], a short line at the
// ring y and angle th, tipped ang from level, len long; a near-dark crease of the cloth with a
// paler ridge just over it, as the picture paints a fold, bent over the surface in five points
// (the ridge in three) so no stretch sinks into the cloth.
type Fold = [number, number, number, number];
function folds(k: FK, rs: Ring[], x: number, z: number, list: Fold[], base: number, w0 = 0.021): void {
  // Big enough to read at the close view: a fold is drawn as a long dark crease, half as long
  // again as the cloth's crease it stands for, its upper edge a lit ridge.
  const pale = lum(base) > 140, w = w0 * 1.2;
  const dark = darker(base, pale ? 0.6 : 0.5), ridge = lighter(base, pale ? 0.12 : 0.26);
  for (const [y, th, ang, len0] of list) {
    const len = len0 * 1.5;
    const r = (ringAt(rs, y)[2] + ringAt(rs, y)[3]) / 2;
    const at = (u: number, d: number, dy = 0) => onRing(rs, y + Math.sin(ang) * len / 2 * u + dy, th + Math.cos(ang) * len / 2 * u / r, d);
    const q = [-1, -0.5, 0, 0.5, 1].map((u) => at(u, 0.004));
    k.strip(q.map(({ p }) => [p[0] + x, p[1], p[2] + z] as V3), q.map(({ ry }) => nrm(ry)), w, dark);
    // The ridge over the crease stands off the cloth (a three-sided strip, its edge out), so the
    // fold breaks the outline where it turns to the edge.
    // A short fold's ridge (a crease at the ankle or the cuff) is three points: five do not show.
    const short = len < 0.065;
    const rq = (short ? [-0.8, 0, 0.8] : [-0.8, -0.4, 0, 0.4, 0.8]).map((u) => at(u, 0.001, w * 0.85));
    const rr: [number, number][] = short ? [[0.002, 0.003], [w * 0.2, w * 0.42], [0.002, 0.003]] : [[0.002, 0.003], [w * 0.16, w * 0.36], [w * 0.2, w * 0.42], [w * 0.16, w * 0.36], [0.002, 0.003]];
    let j = 0;
    k.sweep(rq.map(({ p }) => [p[0] + x, p[1], p[2] + z] as V3), rr, ridge, () => nrm(rq[Math.min(j++, rq.length - 1)].ry), 3);
  }
}

// A survivor dressed: a lofted body with real proportions (7 heads, shoulders two heads wide,
// calves and forearms that swell, shoulders that slope, hands and boots a little big), the
// archetype's clothes and kit over it, the player's colour on the biggest garment, and a face
// with a brow, eyes, nose, mouth and ears under hair or a hat. Built in metres standing,
// scaled to the hero's units.
export function figure(L: Look, c: number): Figure {
  // Skin a little less saturated than the look's, as the picture paints it in the dust.
  // Skin and hair a little less saturated than the look's, as the picture paints them.
  const grey = (x: number, k: number) => blend(x, Math.round(lum(x)) * 0x10101, k);
  // The farmer and the biker are the older ones: their hair and beard gone half grey.
  const A = L.arch, skin = grey(L.skin, 0.2), aged = A.name === 'farmer' || A.name === 'biker';
  const hair = aged ? blend(grey(L.hair, 0.4), 0x9a968c, 0.55) : grey(L.hair, 0.25);
  const fem = L.body === Body.Fem, masc = L.body === Body.Masc;
  const F: Figure = { torso: [], hips: [], head: [], tail: [], pack: [], upper: [[], []], fore: [[], []], thigh: [[], []], shin: [[], []], dangle: [] };
  const k = new FK();
  // What hangs free (Figure.dangle), built in metres standing like the rest: its parent, the
  // point it swings from, swing or bounce, its own frequency (Hz) and damping, the cone (rad)
  // or travel (m) it is held to, and how much gravity pulls it straight.
  const hang = (parent: Dangle['parent'], pivot: V3, kind: Dangle['kind'], f: number, z: number, limit: number, gravity: number, build: () => void) => {
    const was = k.to, ps: Part[] = [];
    k.to = ps; build(); k.to = was;
    F.dangle.push({ parent, pivot: [pivot[0], pivot[1], pivot[2]], parts: ps, kind, f, z, limit, gravity });
  };

  // The body's measures: half the chest's width, half the hips', half the chest's depth, and
  // how thick the limbs are.
  // The nurse, the biker and the office worker: their cloth hangs looser over the waist and
  // hips (hw a size up; the two men's bellies over the belt), so the shoulders do not stand out wide over a narrow waist.
  const wb = A.name === 'biker' ? 1.3 : A.name === 'office worker' ? 1.24 : A.name === 'nurse' ? 1.16 : 1;
  const cw = masc ? 0.188 : fem ? 0.166 : 0.177, hw0 = masc ? 0.152 : fem ? 0.166 : 0.158, hw = hw0 * wb, cd = masc ? 0.124 : fem ? 0.114 : 0.118;
  const lt = masc ? 1.06 : fem ? 0.92 : 1;
  // The paramedic's and the hiker's shoulders a size up in cloth and deltoid.
  const sb = A.name === 'paramedic' || A.name === 'student' ? 1.05 : 1;
  const az = armZ(L.body), lz = legZ(L.body);
  // The trunk: the belly from inside the belt, the chest, the slope of the shoulders, the root
  // of the neck.
  const TR: Ring[] = [
    [0.93, -0.004, 0.096, hw * 0.94],
    [1.04, -0.002, 0.1, hw * 0.9 + 0.006],
    [1.16, 0.0, cd * 0.93, (hw * 0.9 + cw) / 2],
    [1.29, fem ? 0.012 : 0.004, fem ? cd + 0.012 : cd, cw * 0.97],
    [1.38, 0.002, cd * 0.97, cw * (1 + (sb - 1) * 0.5)],
    [1.452, -0.004, cd * 0.84, cw * 0.96 * (1 + (sb - 1) * 0.7)],
    [1.497, -0.014, 0.08, cw * 0.62],
    [1.535, -0.012, 0.062, 0.066],
  ];
  const on = (y: number, th: number, d = 0.004) => onRing(TR, y, th, d);
  // Out of the trunk, and up over the shoulders.
  const tN = (p: V3): V3 => [p[0] - ringAt(TR, p[1])[1], Math.max(0, p[1] - 1.44) * 2.5, p[2]];
  // A point on the trunk at height y, z across its front (or its back, back = true).
  const fz = (y: number, z: number, d = 0.004, back = false): { p: V3; ry: number } => {
    const rz = ringAt(TR, y)[3];
    const th = Math.asin(Math.max(-0.98, Math.min(0.98, z / rz)));
    return on(y, back ? Math.PI - th : th, d);
  };
  const P = (y: number, z: number, d = 0.004, back = false): V3 => fz(y, z, d, back).p;
  // A band w wide along pts lying on the trunk: each span cut in two, and every point on the
  // front or back lifted to d off the cloth, and further where the trunk rounds away under the
  // band's edge, so the band clears the chest between its points and at its sides.
  const hug = (pts: V3[], w: number, d = 0.008): V3[] => {
    const out: V3[] = [];
    const lift = (p: V3): V3 => {
      if (p[1] > 1.47 || p[1] < 0.93) return p;
      const r = ringAt(TR, p[1]), back = p[0] < r[1], u = Math.min(0.98, Math.abs(p[2]) / r[3]);
      const q = P(p[1], p[2], d + w * 0.5 * u * u * 1.2, back);
      return Math.abs(q[0] - r[1]) > Math.abs(p[0] - r[1]) ? q : p;
    };
    pts.forEach((p, i) => {
      if (i > 0) for (const t of [0.5]) { const a = pts[i - 1]; out.push(lift([a[0] + (p[0] - a[0]) * t, a[1] + (p[1] - a[1]) * t, a[2] + (p[2] - a[2]) * t])); }
      out.push(lift(p));
    });
    return out;
  };
  // A patch lying on the trunk's front (or back).
  const patch = (y: number, z: number, w: number, h: number, col: number, d = 0.004, back = false) => {
    const { p, ry } = fz(y, z, d, back); k.f(w, h, col, p, ry);
  };

  // Cloth that is not the player's colour a quarter duller and darker, worn to the dust; a pale
  // shirt and the hi-vis keep their light.
  const dull = (x: number | undefined) => x === undefined || lum(x) > 150 || x === PAL.hiVis || x === PAL.packYellow || x === PAL.denim ? x : darker(mute(x, 0.75, 0.06), 0.86);
  const over = A.over, oc = over ? dull(A.overColor) ?? c : c;
  const shirt = dull(A.shirtColor) ?? c;
  const jacket = over === 'jacket', overalls = over === 'overalls';
  const sleeveC = jacket ? oc : shirt;
  // What shows below a short or rolled sleeve: the skin, or a dark thermal undershirt.
  const bare = A.under ?? skin;
  // Scrub trousers a value under the top, so the nurse is not one colour neck to ankle.
  const legs = A.legs ?? (overalls ? oc : darker(c, A.shirt === 'vneck' ? 0.66 : 0.88));
  const seam = (col: number) => darker(col, 0.62);
  const dirt = (col: number, t = 0.3) => blend(col, PAL.mud, t);
  // One clear stain each on a shoulder, an elbow, a thigh and a knee: its side, place and kind
  // drawn from the archetype, so no two wear theirs alike. i is the limb (0 the +z one).
  const rn = (j: number) => hash(L.archIndex * 31.7 + j * 7.31);
  const kinds: Spot[4][] = ['oil', 'rust', 'wear', 'mud', 'wear'];
  const stain = (where: 'shoulder' | 'elbow' | 'thigh' | 'knee', i: number): Spot[] => {
    const j = where === 'shoulder' ? 1 : where === 'elbow' ? 2 : where === 'thigh' ? 3 : 4;
    const side = rn(j * 5) < 0.5 ? 0 : 1, s = side === 0 ? 1 : -1, kd = kinds[Math.floor(rn(j) * kinds.length)];
    if (where === 'shoulder') return [[1.32 + rn(j + 9) * 0.04, 1.44, s * (0.6 + rn(j + 7) * 0.6), 0.45, kd]];
    if (i !== side) return [];
    if (where === 'elbow') return [[1.06, 1.17, s * (1.5 + rn(j + 7) * 1.2), 0.7, kd]];
    if (where === 'thigh') { const y = 0.6 + rn(j + 9) * 0.14; return [[y, y + 0.12, s * (rn(j + 7) * 1.8 - 0.3), 0.55, kd]]; }
    return [[0.36, 0.47, (rn(j + 7) - 0.5) * 1.2, 0.6, kd]];
  };

  // The trunk in the shirt.
  k.to = F.torso;
  // A lighter upper plane over the shoulders and the yoke, for the figures whose garment sits
  // near the ground's value: the torso reads as a lit top against its darker lower half.
  const yoke: Spot[] = ['hunter', 'ex-soldier', 'farmer', 'nurse'].includes(A.name) ? [[1.38, 1.56, 0, Math.PI, 'bright']] : [];
  // Folds where the shirt bunches over the belt and pulls from under the arms, the shoulders
  // faded by the sun and the straps, dirt and sweat at the small of the back and the belly.
  const Q = Math.PI / 2;
  k.W(TR, shirt, {
    spots: [[1.15, 1.36, Q, 0.42, 'shade'], [1.15, 1.36, -Q, 0.42, 'shade'], [0.93, 1.0, 0, Math.PI, 'shade'],
      [1.4, 1.54, Q, 0.9, 'fade'], [1.4, 1.54, -Q, 0.9, 'fade'], [1.38, 1.5, Math.PI, 0.7, 'fade'], [0.93, 1.12, 0.3, 0.6, 'dirt'], [1.05, 1.25, Math.PI, 0.5, 'grease'], ...stain('shoulder', 0),
      ...yoke,
      ...(A.name === 'mechanic' ? [[1.28, 1.46, 1.3, 0.5, 'grease'], [1.3, 1.5, -2.2, 0.6, 'grease']] as Spot[] : [])],
    hem: [0.93, 1.04, 0.3],
    seed: 3,
  }, 0, 0, 12, 'none');
  for (const s of [1, -1]) k.flat([on(1.0, s * Math.PI / 2, 0.003).p, on(1.44, s * Math.PI / 2, 0.003).p], 0.008, seam(shirt), tN);
  // Where the shirt shows: folds pulling from under the arms, bunched over the belt.
  if (!over) folds(k, TR, 0, 0, [[1.3, 0.85, 0.5, 0.11], [1.3, -0.85, -0.5, 0.11],
    [1.05, 0.25, 0.2, 0.1], [1.1, Math.PI, 0.15, 0.12], [1.26, Math.PI - 0.5, 0.4, 0.1], [1.26, Math.PI + 0.5, -0.4, 0.1],
    // Bunched over the belt at the sides, where the waist bends.
    [1.0, 0.7, 0.1, 0.08], [1.0, -0.7, -0.1, 0.08]], shirt);

  // The shirt at the neck, its placket and pockets where nothing covers them.
  const chestBare = !over || over === 'hivis' || over === 'vest';
  switch (A.shirt) {
    case 'collar': {
      // A pointed collar standing round the neck and lying open at the front, the band under it.
      const cc = lighter(shirt, 0.07);
      k.L([[1.49, -0.014, 0.07, 0.076], [1.535, -0.016, 0.064, 0.07]], cc, 0, 0, 8, 'none', [0.12, 0.88]);
      for (const s of [1, -1]) {
        const a = P(1.5, s * 0.03, 0.008), b = P(1.44, s * 0.065, 0.006), e = P(1.505, s * 0.07, 0.004);
        k.line([e, b], 0.01, 0.04, cc); k.line([a, b], 0.01, 0.022, cc);
        k.line([b, P(1.47, s * 0.09, 0.004)], 0.008, 0.016, darker(cc, 0.7));
      }
      k.f(0.04, 0.05, darker(skin, 0.75), P(1.485, 0, 0.004), 0, 0.5);
      if (chestBare || over === 'carrier') {
        // The placket down the front with its buttons, a yoke seam across the shoulders.
        k.flat([P(1.47, 0, 0.004), P(1.0, 0, 0.004)], 0.026, darker(shirt, 0.84), tN);
        for (const y of [1.38, 1.28, 1.18, 1.08]) k.f(0.01, 0.01, lighter(shirt, 0.35), P(y, 0, 0.009), fz(y, 0).ry);
        k.flat([P(1.45, 0.06, 0.003, true), P(1.47, 0, 0.003, true), P(1.45, -0.06, 0.003, true)], 0.008, seam(shirt), tN);
      }
      if (chestBare) for (const s of [1, -1]) {
        // Two chest pockets, flapped and buttoned: the flap's lit edge over its dark shadow.
        const z = s * (A.back === 'daypack' ? 0.055 : 0.075);
        patch(1.32, z, 0.068, 0.09, darker(shirt, 0.84), 0.005);
        patch(1.273, z, 0.068, 0.008, darker(shirt, 0.5), 0.0055);
        patch(1.365, z, 0.072, 0.03, darker(shirt, 0.62), 0.008);
        patch(1.382, z, 0.072, 0.007, lighter(shirt, 0.2), 0.0095);
        patch(1.358, z, 0.014, 0.014, lighter(shirt, 0.35), 0.011);
      }
      break;
    }
    case 'tee':
      k.L([[1.5, -0.014, 0.08, cw * 0.62], [1.52, -0.013, 0.07, 0.075]], darker(shirt, 0.72), 0, 0, 10, 'none');
      break;
    case 'vneck':
      // A scrub top's V, its trim, a pocket with pens.
      k.f(0.07, 0.08, skin, P(1.47, 0, 0.003), 0, 0.3);
      for (const s of [1, -1]) k.flat([P(1.51, s * 0.05, 0.004), P(1.43, 0, 0.006)], 0.016, darker(shirt, 0.7), tN);
      patch(1.32, 0.075, 0.07, 0.07, darker(shirt, 0.82), 0.005);
      patch(1.355, 0.065, 0.008, 0.035, PAL.medWhite, 0.008); patch(1.355, 0.085, 0.008, 0.03, 0x2a3a5a, 0.008);
      break;
    case 'hoodie': {
      // A hiker's zipped jacket with a hood: the hood bunched round the back of the neck in its
      // pale lining, the zip and its pull, pockets, a ribbed hem and its drawcords.
      const hc = darker(shirt, 0.72);
      // The hood bunched in two rolls behind the neck, lit on top, dark in the fold between.
      // It hangs free of the neck a little (a dangle), a lump of cloth with a lip.
      hang('chest', [-0.06, 1.45, 0], 'swing', 1.2, 0.35, 0.25, 0.5, () => {
        k.W([[1.43, -0.02, 0.112, cw * 0.86], [1.5, -0.045, 0.12, 0.134], [1.56, -0.06, 0.1, 0.118], [1.6, -0.07, 0.06, 0.08]], hc, { form: 1.3, seed: 66 }, 0, 0, 10, 'top', [0.2, 0.8]);
        k.L([[1.505, -0.046, 0.123, 0.137], [1.517, -0.048, 0.121, 0.135]], darker(hc, 0.55), 0, 0, 10, 'none', [0.24, 0.76]);
        k.L([[1.555, -0.062, 0.104, 0.121], [1.575, -0.066, 0.09, 0.106]], lighter(hc, 0.1), 0, 0, 10, 'none', [0.26, 0.74]);
      });
      k.L([[1.47, -0.012, 0.088, 0.093], [1.535, -0.02, 0.083, 0.088]], PAL.canvasLight, 0, 0, 8, 'none', [0.12, 0.88]);
      k.flat([P(1.5, 0, 0.006), P(0.97, 0, 0.006)], 0.012, darker(shirt, 0.55), tN);
      k.f(0.012, 0.03, PAL.steelLit, P(1.4, 0.012, 0.012), fz(1.4, 0.012).ry);
      for (const s of [1, -1]) {
        k.sweep([P(1.47, s * 0.035, 0.01), P(1.4, s * 0.04, 0.012), P(1.33, s * 0.042, 0.012)], [[0.004, 0.006], [0.004, 0.006], [0.008, 0.008]], PAL.canvasLight, tN, 3);
        patch(1.1, s * 0.1, 0.08, 0.1, darker(shirt, 0.76), 0.006);
        k.flat([P(1.16, s * 0.07, 0.01), P(1.06, s * 0.13, 0.01)], 0.01, darker(shirt, 0.55), tN);
      }
      k.L(grow(TR, 0.014, 0.93, 0.99), darker(shirt, 0.62), 0, 0, 12, 'top');
      // The rib of the hem in fine dark lines, the knit that skin never has.
      for (let j = -3; j <= 3; j++) { const q = on(0.96, j * 0.22, 0.016); k.f(0.006, 0.05, darker(shirt, 0.45), q.p, q.ry); }
      break;
    }
  }

  // Over the shirt.
  switch (over) {
    case 'overalls': {
      // A bib with its patch pocket and pen slot, straps over the shoulders crossing behind,
      // brass buckles and side buttons; the trousers below are the same cloth.
      const bib = darker(oc, 0.95);
      k.W(grow(TR, 0.006, 0.99, 1.4), bib, { spots: [[1.0, 1.2, 0.3, 0.5, 'grease'], [1.2, 1.4, -0.2, 0.4, 'fade']], seed: 9 }, 0, 0, 12, 'none', [-0.13, 0.13]);
      k.W(grow(TR, 0.008, 0.95, 1.06), oc, { spots: [[0.95, 1.06, 0.4, 0.6, 'grease'], [0.95, 1.06, -0.3, 0.5, 'grease'], [0.95, 1.06, Math.PI, 1, 'fade']], seed: 10 }, 0, 0, 12, 'none');
      // The bib's turned edges a dark line down each side, an oil wipe over its hem.
      const BB = grow(TR, 0.006, 0.99, 1.4);
      // The bib creased where it bends at the belly, the shirt behind pulled across the back.
      folds(k, BB, 0, 0, [[1.08, 0.15, 0.3, 0.08], [1.02, -0.5, -0.1, 0.07]], bib);
      folds(k, TR, 0, 0, [[1.3, Math.PI - 0.6, 0.4, 0.1], [1.3, Math.PI + 0.6, -0.4, 0.1], [1.2, 1.5, 0.3, 0.08], [1.2, -1.5, -0.3, 0.08]], shirt);
      for (const e of [1, -1]) {
        const q = [1.0, 1.2, 1.39].map((y) => onRing(BB, y, e * 0.128 * TAU, 0.002));
        k.strip(q.map(({ p }) => p), q.map(({ ry }) => nrm(ry)), 0.012, darker(oc, 0.5));
      }
      k.f(0.07, 0.03, blend(oc, PAL.ink, 0.4), P(1.03, 0.04, 0.012), fz(1.03, 0.04).ry);
      k.flat([P(1.4, -0.1, 0.01), P(1.4, 0.1, 0.01)], 0.016, darker(oc, 0.6), tN);
      patch(1.27, 0, 0.12, 0.1, darker(oc, 0.8), 0.011);
      patch(1.315, 0, 0.122, 0.018, darker(oc, 0.56), 0.013);
      patch(1.326, 0, 0.122, 0.006, lighter(oc, 0.24), 0.0135);
      patch(1.29, 0.035, 0.008, 0.06, darker(oc, 0.5), 0.014);
      patch(1.218, 0, 0.12, 0.01, darker(oc, 0.5), 0.0115);
      for (const s of [1, -1]) {
        const z = s * 0.085;
        k.flat([P(1.39, z, 0.012), [0.03, 1.5, z * 1.25], [-0.06, 1.5, z * 1.2], P(1.2, s * 0.02, 0.01, true)], 0.045, oc, tN);
        k.b(0.014, 0.042, 0.042, 0xb89c58, ...P(1.385, z, 0.018));
        k.f(0.022, 0.022, 0xb89c58, P(1.03, s * 0.14, 0.014), fz(1.03, s * 0.14).ry);
        // Stitching down the bib's edges.
        k.flat([P(1.38, s * 0.105, 0.01), P(1.02, s * 0.115, 0.01)], 0.008, lighter(oc, 0.14), tN);
      }
      k.f(0.05, 0.07, dirt(oc, 0.4), P(1.16, -0.05, 0.012), fz(1.16, -0.05).ry);
      break;
    }
    case 'jacket': {
      // A canvas work jacket open down the front: a shell over the shirt, the plaid lining
      // along both edges, lapels and a turned-up collar, flapped chest and hip pockets, a
      // buttoned hem below the belt, worn pale at the seams.
      const J = grow(TR, 0.018, 0.86, 1.48);
      const jr = [[0.86, -0.004, 0.118, hw + 0.026] as Ring, ...J.slice(1)];
      k.W(jr, oc, {
        spots: [[1.15, 1.36, Q, 0.42, 'shade'], [1.15, 1.36, -Q, 0.42, 'shade'],
          [1.36, 1.5, Q, 0.9, 'fade'], [1.36, 1.5, -Q, 0.9, 'fade'], [0.86, 1.0, 0, Math.PI, 'dirt'], [1.1, 1.3, Math.PI, 0.6, 'fade'], ...stain('shoulder', 0), ...yoke],
        hem: [0.86, 1.0, 0.3],
        seed: 7,
      }, 0, 0, 12, 'bottom', [0.07, 0.93]);
      k.L(grow(TR, 0.02, 1.44, 1.53, -0.006), oc, 0, 0, 12, 'none', [0.07, 0.93]);
      // Canvas folds from under the arms, across the back and where the hem bunches.
      folds(k, jr, 0, 0, [[1.3, 0.85, 0.5, 0.11], [1.3, -0.85, -0.5, 0.11], [1.08, Math.PI - 0.2, 0.2, 0.13], [0.96, 0.8, -0.3, 0.09], [0.97, -0.8, 0.3, 0.09]], oc);
      const lin = A.lining ?? darker(oc, 0.6);
      for (const s of [1, -1]) {
        const e = (y: number) => onRing(jr, y, s * 0.07 * TAU, 0.002).p;
        // The plaid lining turned out down the open front: checks of pale and dark across it.
        k.line([e(0.87), e(1.2), e(1.36)], 0.012, 0.046, lin);
        for (let y = 0.9; y < 1.34; y += 0.05) {
          const q = onRing(jr, y, s * 0.07 * TAU, 0.0075);
          k.f(0.034, 0.008, lighter(lin, 0.28), q.p, q.ry);
          k.f(0.034, 0.006, darker(lin, 0.55), [q.p[0], q.p[1] + 0.022, q.p[2]], q.ry);
        }
        k.flat([onRing(jr, 0.88, s * 0.07 * TAU, 0.007).p, onRing(jr, 1.34, s * 0.07 * TAU, 0.007).p], 0.007, darker(lin, 0.55), tN);
        // Lapel folding back from the edge to the collar.
        k.line([e(1.24), P(1.46, s * 0.09, 0.024), [-0.01, 1.55, s * 0.085]], 0.014, 0.05, lighter(oc, 0.14));
        k.line([[-0.01, 1.55, s * 0.085], [-0.08, 1.54, s * 0.05]], 0.014, 0.05, darker(oc, 0.6));
        // Pockets: chest and hip, each with its flap and a button.
        const z = s * 0.12;
        patch(1.33, z, 0.06, 0.07, darker(oc, 0.9), 0.024);
        patch(1.365, z, 0.064, 0.022, darker(oc, 0.65), 0.027);
        patch(0.97, s * 0.11, 0.09, 0.09, darker(oc, 0.9), 0.03);
        patch(1.005, s * 0.11, 0.095, 0.025, darker(oc, 0.65), 0.033);
        // A seam down the side and worn pale at the elbow side of the shoulder.
        k.flat([onRing(jr, 0.88, s * 0.25 * TAU, 0.002).p, onRing(jr, 1.44, s * 0.25 * TAU, 0.002).p], 0.008, seam(oc), tN);
      }
      for (const y of [1.2, 1.08, 0.96]) k.f(0.01, 0.01, PAL.leatherDark, onRing(jr, y, 0.07 * TAU, 0.006).p, onRing(jr, y, 0.07 * TAU).ry);
      k.f(0.08, 0.06, lighter(oc, 0.12), on(1.2, Math.PI, 0.022).p, on(1.2, Math.PI).ry);
      k.f(0.05, 0.05, dirt(oc, 0.45), on(1.05, -0.4, 0.024).p, on(1.05, -0.4).ry);
      // The hem torn in places, a ragged tongue of canvas hanging from each tear; an old smear
      // of dried blood down the front.
      for (const [th, d] of [[0.9, 0.07], [2.3, 0.09], [-1.4, 0.06], [-2.7, 0.08]]) {
        const a = onRing(jr, 0.862, th - d, 0.002).p, b = onRing(jr, 0.862, th + d, 0.002).p, c = onRing(jr, 0.862, th + d * 0.3, 0.004).p;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, c[0], 0.832, c[2]], 3));
        k.to.push({ geo: g, color: darker(oc, 0.72) });
      }
      k.f(0.03, 0.07, blend(darker(oc, 0.7), 0x4a1a12, 0.5), onRing(jr, 1.12, 0.62, 0.003).p, onRing(jr, 1.12, 0.62).ry, 0.3);
      break;
    }
    case 'vest': case 'hivis': {
      // A vest over the shirt, open at the front: a shell over belly and chest, the shirt's
      // shoulders and sleeves showing. Hi-vis has its pale bands round and over the shoulders;
      // the leather vest its lapels, a pocket and a ring.
      const hv = over === 'hivis';
      const g = hv ? 0.01 : 0.014, lo = hv ? 0.94 : 1.03;
      const V = grow(TR, g, lo, 1.45);
      const op = hv ? 0.03 : 0.07;
      k.W(V, oc, {
        spots: [[1.15, 1.36, Q, 0.42, 'shade'], [1.15, 1.36, -Q, 0.42, 'shade'], [0.94, 1.05, 0, Math.PI, 'dirt'], [1.3, 1.45, Math.PI, 0.8, 'fade'], [1.1, 1.3, 0.5, 0.4, 'grease']],
        seed: 8,
      }, 0, 0, 12, 'none', [op, 1 - op]);
      folds(k, V, 0, 0, [[1.3, 0.9, 0.5, 0.1], [1.3, -0.9, -0.5, 0.1], [1.12, Math.PI - 0.2, 0.2, 0.12]], oc);
      // The hem's dark edge, the cloth turned under.
      k.L(grow(TR, g + 0.002, lo, lo + 0.016), darker(oc, 0.5), 0, 0, 12, 'none', [op, 1 - op]);
      for (const s of [1, -1]) {
        k.flat([P(1.42, s * 0.07, g + 0.002), [0.02, 1.5, s * cw * 0.66], [-0.06, 1.5, s * cw * 0.6], P(1.42, s * 0.07, g + 0.002, true)], 0.05, oc, tN);
        k.flat([onRing(V, 0.95, s * op * TAU).p, onRing(V, 1.44, s * op * TAU).p], 0.01, darker(oc, 0.6), tN);
      }
      if (hv) {
        const band = PAL.hiVisBand;
        for (const y of [1.05, 1.17]) k.L(grow(TR, g + 0.003, y, y + 0.03), band, 0, 0, 12, 'none', [op, 1 - op]);
        for (const s of [1, -1]) k.flat([P(1.18, s * 0.09, g + 0.006), P(1.42, s * 0.08, g + 0.006), [0.0, 1.505, s * cw * 0.64]], 0.026, band, tN);
        patch(1.3, -0.1, 0.06, 0.06, darker(oc, 0.72), g + 0.004);
        k.f(0.06, 0.04, dirt(oc, 0.5), on(1.0, 0.5, g + 0.004).p, on(1.0, 0.5).ry);
      } else {
        // A wide shearling collar lying over the shoulders and down the lapels, pale against the
        // dark leather: the biker's outline from the game's camera. Two chest pockets with their
        // flaps and studs.
        const sh = 0xc4b490;
        for (const s of [1, -1]) k.flat([P(1.22, s * 0.07, g + 0.002), P(1.36, s * 0.085, g + 0.002), P(1.45, s * 0.1, g + 0.003)], 0.05, sh, tN);
        k.W([[1.425, -0.004, cd * 0.86 + g + 0.006, cw * 0.98], [1.475, -0.01, 0.098, cw * 0.84], [1.53, -0.02, 0.08, 0.096], [1.55, -0.022, 0.07, 0.084]], sh, { form: 1.6, spots: [[1.43, 1.5, Math.PI, 1.2, 'fade']], seed: 88 }, 0, 0, 12, 'top', [0.17, 0.83]);
        k.L([[1.42, -0.004, cd * 0.86 + g + 0.008, cw * 0.985], [1.435, -0.004, cd * 0.86 + g + 0.008, cw * 0.98]], darker(sh, 0.7), 0, 0, 12, 'none', [0.17, 0.83]);
        for (const s of [1, -1]) {
          patch(1.3, s * 0.11, 0.06, 0.07, darker(oc, 0.8), g + 0.004);
          patch(1.33, s * 0.11, 0.064, 0.024, lighter(oc, 0.14), g + 0.007);
          patch(1.326, s * 0.11, 0.012, 0.012, PAL.steelLit, g + 0.01);
        }
        k.f(0.014, 0.014, PAL.steelLit, P(1.15, -0.08, g + 0.008), fz(1.15, -0.08).ry);
        // A worn back panel stitched on, and a pale round patch on it (no lettering).
        k.f(0.16, 0.18, lighter(oc, 0.05), on(1.25, Math.PI, g + 0.003).p, on(1.25, Math.PI).ry);
        k.f(0.1, 0.1, 0x9a8a6a, on(1.26, Math.PI, g + 0.005).p, on(1.26, Math.PI).ry);
        k.f(0.05, 0.05, 0x6a2a22, on(1.26, Math.PI, g + 0.006).p, on(1.26, Math.PI).ry);
      }
      break;
    }
    case 'carrier': {
      // A plate carrier: front and back plates, a cummerbund round the sides, shoulder straps,
      // three magazine pouches with their flaps and pull tabs, a radio pouch with its antenna,
      // a tourniquet; all webbing, standing off the body so it gets its lines.
      const wc = darker(oc, 0.86);
      for (const back of [false, true]) {
        const pts = (y: number, z: number) => P(y, z, 0.03, back);
        const { ry } = fz(1.28, 0, 0.03, back);
        k.to.push(part(box(0.04, 0.3, 0.27), oc, ...pts(1.28, 0), 0, ry));
        // Rows of webbing loops across the plate.
        for (const y of [1.2, 1.25, 1.3]) k.f(0.26, 0.008, darker(oc, 0.6), P(y, 0, 0.052, back), ry);
      }
      k.L(grow(TR, 0.02, 1.06, 1.22), wc, 0, 0, 12, 'none', [0.12, 0.38]);
      k.L(grow(TR, 0.02, 1.06, 1.22), wc, 0, 0, 12, 'none', [0.62, 0.88]);
      for (const s of [1, -1]) k.flat([P(1.42, s * 0.09, 0.03), [0.0, 1.51, s * cw * 0.62], P(1.42, s * 0.09, 0.03, true)], 0.05, wc, tN);
      for (const z of [-0.08, 0, 0.08]) {
        const p = P(1.16, z, 0.066);
        k.b(0.04, 0.1, 0.07, wc, p[0], p[1], p[2]);
        k.b(0.046, 0.032, 0.074, darker(oc, 0.7), p[0] + 0.002, p[1] + 0.045, p[2]);
        k.f(0.016, 0.02, PAL.ink, [p[0] + 0.027, p[1] + 0.035, p[2]]);
      }
      const rp = on(1.2, 1.9, 0.04).p;
      k.b(0.045, 0.12, 0.05, wc, rp[0], rp[1], rp[2]); k.b(0.006, 0.14, 0.006, PAL.ink, rp[0] - 0.01, rp[1] + 0.13, rp[2]);
      const tq = P(1.36, -0.06, 0.05);
      k.b(0.024, 0.05, 0.06, 0x2a2a26, tq[0], tq[1], tq[2]);
      k.f(0.05, 0.03, 0x8a2a1a, [tq[0] + 0.013, tq[1] - 0.01, tq[2]]);
      break;
    }
  }

  // At the neck.
  switch (A.neck) {
    case 'scarf': {
      // A knitted scarf wound round the neck, an end hanging down the chest.
      const n = A.neckColor ?? PAL.khaki;
      // Thick, in two turns with a dark fold between, the end hanging wide and its fringe.
      k.W([[1.44, -0.01, 0.114, 0.12], [1.485, -0.008, 0.11, 0.116], [1.52, -0.01, 0.098, 0.104], [1.548, -0.012, 0.088, 0.094]], n, { form: 1.2, seed: 65 }, 0, 0, 10, 'top');
      k.L([[1.49, -0.008, 0.112, 0.118], [1.502, -0.008, 0.112, 0.118]], darker(n, 0.6), 0, 0, 10, 'none');
      // The end hangs free from the knot at the throat (a dangle): a thick knitted band, its
      // edge rib lit, its fringe a dark band across the foot.
      const se: V3[] = [P(1.47, 0.05, 0.05), P(1.4, 0.058, 0.044), P(1.32, 0.056, 0.04), P(1.24, 0.05, 0.04)];
      // The knot rides with the end that comes out of it.
      const kt = k.to;
      k.to = F.pack;
      k.b(0.05, 0.05, 0.07, darker(n, 0.9), ...P(1.47, 0.045, 0.04));
      k.to = kt;
      hang('chest', se[0], 'swing', 1.5, 0.3, 0.6, 1, () => {
        k.sweep(se, [[0.008, 0.034], [0.008, 0.036], [0.008, 0.036], [0.008, 0.034]], darker(n, 0.86), () => [1, 0.1, 0], 4);
        k.sweep(se.map((p) => [p[0] + 0.004, p[1], p[2] + 0.026] as V3), [[0.005, 0.007]], lighter(n, 0.14), () => [1, 0.1, 0.3], 3);
        k.sweep([[se[3][0], se[3][1] + 0.015, se[3][2]], [se[3][0] + 0.002, se[3][1] - 0.025, se[3][2]]], [[0.01, 0.038]], darker(n, 0.55), () => [1, 0, 0], 4);
      });
      break;
    }
    case 'stethoscope':
      // The tubes round the neck and down the chest, the chest piece, and a badge on a clip.
      // Round the back of the neck on the collar; the two ends hang free down the chest (a
      // dangle), the chest piece on one and the ear tubes' steel on the other. The ID badge
      // on its lanyard swings apart.
      k.sweep([[0.04, 1.505, 0.075], [-0.02, 1.525, 0.074], [-0.07, 1.52, 0.04], [-0.085, 1.515, 0], [-0.07, 1.52, -0.04], [-0.02, 1.525, -0.074], [0.04, 1.505, -0.075]], [[0.007, 0.008]], 0x2a2a2e, (p) => [p[0], 1, p[2]], 4);
      hang('chest', [0.06, 1.49, 0], 'swing', 2.0, 0.25, 0.5, 1, () => {
        for (const s of [1, -1]) k.sweep([[0.04, 1.505, s * 0.075], P(1.44, s * 0.064, 0.012), P(1.36, s * 0.052, 0.012), P(1.29, s * 0.038, 0.014)], [[0.007, 0.008]], 0x2a2a2e, () => [1, 0, 0], 4);
        k.ballAt(0.02, PAL.steelLit, ...P(1.28, 0.038, 0.02), 6, 4);
        k.b(0.02, 0.04, 0.03, PAL.steel, ...P(1.29, -0.038, 0.016));
      });
      hang('chest', [0.0, 1.5, -0.05], 'swing', 2.4, 0.3, 0.5, 1, () => {
        k.sweep([[0.0, 1.505, -0.075], P(1.42, -0.09, 0.012), P(1.33, -0.09, 0.016)], [[0.003, 0.009]], 0x3a5a7a, () => [1, 0, 0], 4);
        k.b(0.008, 0.075, 0.055, PAL.medWhite, ...P(1.29, -0.09, 0.018));
        k.f(0.04, 0.022, 0x3a5a7a, P(1.305, -0.09, 0.023), 0);
      });
      break;
    case 'tie': {
      // A tie loosened at the knot, its blade with a diagonal stripe.
      const n = A.neckColor ?? 0x4a1c1c;
      // The knot stays at the open collar; the blade hangs free (a dangle), wide at its foot,
      // its stripes across it. The ID on its lanyard swings apart.
      k.b(0.024, 0.032, 0.036, darker(n, 0.8), ...P(1.475, 0, 0.012));
      hang('chest', P(1.465, 0, 0.012), 'swing', 1.8, 0.25, 0.45, 1, () => {
        const tp: V3[] = [P(1.46, 0, 0.012), P(1.38, 0.002, 0.014), P(1.26, 0.006, 0.014), P(1.14, 0.01, 0.014), P(1.1, 0.01, 0.014)];
        k.sweep(tp, [[0.004, 0.018], [0.004, 0.026], [0.004, 0.032], [0.004, 0.038], [0.003, 0.002]], n, () => [1, 0, 0], 4);
        for (const y of [1.33, 1.24, 1.16]) { const q = P(y, 0.006, 0.019); k.f(0.05, 0.012, lighter(n, 0.22), q, 0, 0.5); }
      });
      hang('chest', [-0.02, 1.52, 0.05], 'swing', 2.4, 0.3, 0.5, 1, () => {
        k.sweep([[-0.02, 1.525, 0.074], P(1.43, 0.08, 0.012), P(1.33, 0.085, 0.016)], [[0.003, 0.009]], 0x2a3a5a, () => [1, 0, 0], 4);
        k.b(0.008, 0.075, 0.055, PAL.medWhite, ...P(1.29, 0.085, 0.02));
        k.f(0.04, 0.03, 0x4a6a8a, P(1.3, 0.085, 0.025), 0);
      });
      break;
    }
    case 'bandana': {
      const n = A.neckColor ?? 0x8a3424;
      k.L([[1.46, -0.01, 0.092, 0.098], [1.5, -0.01, 0.085, 0.09], [1.53, -0.012, 0.072, 0.078]], n, 0, 0, 10, 'top');
      // Its point hangs free over the bib (a dangle), its rolled edge darker.
      hang('chest', P(1.46, 0, 0.03), 'swing', 2.2, 0.3, 0.5, 1, () => {
        k.sweep([P(1.47, 0, 0.04), P(1.41, 0, 0.038), P(1.35, 0, 0.034), P(1.31, 0, 0.03)], [[0.006, 0.055], [0.006, 0.042], [0.005, 0.022], [0.003, 0.003]], n, () => [1, 0, 0], 4);
        k.sweep([P(1.462, 0.05, 0.042), P(1.462, -0.05, 0.042)], [[0.006, 0.008]], darker(n, 0.6), () => [1, 0, 0], 4);
      });
      break;
    }
  }

  // A reflective band round the shirt and down the sleeves.
  if (A.stripe !== undefined) k.L(grow(TR, 0.004, 1.1, 1.145), lighter(A.stripe, 0.12), 0, 0, 12, 'none');

  // Straps of whatever is on the back: over the shoulders and down the chest, a sternum strap
  // with its buckle, and the slack ends with their tips. They ride with the pack.
  const packStrap = (col: number, sternum = true, lift = 0) => {
    k.to = F.pack;
    for (const s of [1, -1]) {
      const z = s * 0.1;
      const path: V3[] = [P(1.33, z * 0.9, 0.008, true), P(1.43, z * 0.95, 0.01, true), P(1.48, z * 0.98, 0.012, true), [-0.03, 1.535, z * 1.02], [0.025, 1.54, z * 1.03], P(1.48, z, 0.014), P(1.43, z, 0.012), P(1.36, z, 0.01), P(1.2, s * 0.125, 0.008)];
      // A padded band standing 1.2 cm off the cloth, its rim dark, a stitched pale line down it;
      // the webbing below it to the pack's foot, its slack end and the adjuster's buckle.
      k.pad(hug(path.map((q) => [q[0] - (q[0] < 0 ? lift * (q[1] > 1.44 ? 0.4 : 1) : 0), q[1], q[2]] as V3), 0.056), 0.056, 0.016, col, darker(col, 0.45), tN);
      k.flat(path.slice(4, 8), 0.006, lighter(col, 0.25), tN, 0.018);
      k.pad(hug([P(1.2, s * 0.125, 0.006), P(1.1, s * 0.15, 0.006)], 0.026), 0.026, 0.008, darker(col, 0.7), darker(col, 0.4), tN);
      k.b(0.012, 0.03, 0.036, PAL.steel, ...P(1.2, s * 0.126, 0.018));
    }
    if (sternum) {
      k.pad(hug([P(1.31, 0.11, 0.026), P(1.31, 0, 0.03), P(1.31, -0.11, 0.026)], 0.02, 0.026), 0.02, 0.006, darker(col, 0.8), darker(col, 0.45), tN);
      k.b(0.014, 0.03, 0.036, 0x2a2a26, ...P(1.31, 0, 0.044));
    }
  };

  // What is carried, bouncing on the back (the pack group); the straps stay on the torso.
  // The hiker's pack a little less orange than the yellow it was.
  const bc = A.back === 'none' ? 0 : A.back === 'bigpack' ? darker(blend(A.backColor, 0xb0a048, 0.4), 0.94) : dull(A.backColor)!, bd = darker(bc, 0.72), bs = darker(bc, 0.5);
  // A buckle in a second value, pale against the pack.
  const buckle = blend(PAL.canvasLight, PAL.steelLit, 0.5);
  const back = on(1.25, Math.PI, 0).p[0];
  // A bag: a lofted body standing from y0, its middle x, d deep, w wide, h tall, rounded at the
  // top; a closing strap down its back with a buckle.
  const bag = (x: number, y0: number, d: number, w: number, h: number, col: number, round = 0.03, z = 0, seg = 12) => {
    // Worn dark at the bottom and pale where it rubs.
    k.W([[y0, x, d / 2, w / 2], [y0 + h * 0.5, x, d / 2 + 0.004, w / 2 + 0.004], [y0 + h - round, x, d / 2, w / 2], [y0 + h, x - 0.004, d / 2 - round * 0.8, w / 2 - round * 0.6]], col, {
      spots: [[y0 + h * 0.5, y0 + h, Math.PI, 1.2, 'fade']],
      hem: [y0, y0 + h * 0.35, 0.55],
    }, 0, z, seg, 'top', undefined, 0.35);
  };
  const roll = (x: number, y: number, r: number, len: number, col: number) => {
    k.to.push(part(loft([[-len / 2, 0, r, r], [len / 2, 0, r, r]], 8, 'both'), col, x, y, 0, Math.PI / 2));
    for (const z of [len * 0.3, -len * 0.3]) k.to.push(part(loft([[z - 0.012, 0, r + 0.006, r + 0.006], [z + 0.012, 0, r + 0.006, r + 0.006]], 8, 'none'), PAL.leatherDark, x, y, 0, Math.PI / 2));
    k.to.push(part(plate(len * 0.9, 0.006), darker(col, 0.6), x - r * 0.98, y, 0, 0, Math.PI));
  };
  switch (A.back) {
    case 'daypack':
      packStrap(blend(PAL.webbing, bc, 0.3));
      k.to = F.pack;
      // An olive daypack: the bag, a front pocket with its flap, side bottle pockets, a grab
      // handle, MOLLE rows and a lighter worn top.
      bag(back - 0.08, 1.07, 0.15, 0.28, 0.38, bc, 0.05);
      // The lid over the top, lit, its dark edge; the front pocket a value down.
      k.L([[1.36, back - 0.084, 0.082, 0.146], [1.42, back - 0.084, 0.08, 0.144], [1.46, back - 0.088, 0.05, 0.12]], lighter(bc, 0.12), 0, 0, 8, 'top');
      k.L([[1.354, back - 0.084, 0.084, 0.148], [1.366, back - 0.084, 0.084, 0.148]], bs, 0, 0, 8, 'none');
      bag(back - 0.165, 1.1, 0.05, 0.21, 0.17, bd, 0.02);
      k.to.push(part(plate(0.215, 0.04), bs, back - 0.192, 1.25, 0, 0, Math.PI));
      for (const y of [1.17, 1.21]) k.to.push(part(plate(0.2, 0.008), bs, back - 0.191, y, 0, 0, Math.PI));
      // The paramedic's pack carries a white panel with a red cross: the medic's sign from afar.
      if (A.name === 'paramedic') {
        k.f(0.21, 0.18, PAL.medWhite, [back - 0.195, 1.185, 0], Math.PI);
        k.f(0.17, 0.05, PAL.medRed, [back - 0.197, 1.185, 0], Math.PI); k.f(0.05, 0.15, PAL.medRed, [back - 0.197, 1.185, 0], Math.PI);
        // And on the lid's top, facing the camera over the shoulders: a white square, a red cross.
        const up = (w: number, d: number) => new THREE.PlaneGeometry(d, w).rotateX(-Math.PI / 2);
        k.to.push(part(up(0.22, 0.1), PAL.medWhite, back - 0.088, 1.461, 0));
        k.to.push(part(up(0.18, 0.034), PAL.medRed, back - 0.088, 1.462, 0));
        k.to.push(part(up(0.034, 0.09), PAL.medRed, back - 0.088, 1.462, 0));
      }
      for (const s of [1, -1]) {
        k.to.push(part(loft([[1.1, 0, 0.04, 0.025], [1.25, 0, 0.042, 0.027]], 6, 'both'), bd, back - 0.08, 0, s * 0.158));
        k.f(0.05, 0.012, bs, [back - 0.08, 1.24, s * 0.186], s * Math.PI / 2);
      }
      k.line([[back - 0.05, 1.45, 0.04], [back - 0.04, 1.47, 0], [back - 0.05, 1.45, -0.04]], 0.01, 0.02, bs);
      for (const z of [0.07, -0.07]) {
        k.flat([[back - 0.165, 1.42, z], [back - 0.195, 1.26, z]], 0.022, bs, bN);
        k.f(0.03, 0.026, buckle, [back - 0.199, 1.3, z], Math.PI);
      }
      break;
    case 'rucksack': {
      packStrap(blend(PAL.leather, bc, 0.3));
      k.to = F.pack;
      // A canvas rucksack: the bag, its lid with its dark flap edge, two straps down the front
      // with their buckles, two side pockets, a front pocket, and a bedroll strapped on top.
      const rx = back - 0.115;
      bag(rx, 1.0, 0.21, 0.28, 0.48, bc, 0.05);
      k.L([[1.4, rx - 0.005, 0.112, 0.145], [1.47, rx - 0.005, 0.11, 0.143], [1.5, rx - 0.01, 0.09, 0.128]], lighter(bc, 0.16), 0, 0, 8, 'top');
      k.L([[1.398, rx - 0.005, 0.115, 0.148], [1.41, rx - 0.005, 0.115, 0.148]], bs, 0, 0, 8, 'none');
      for (const s of [1, -1]) {
        bag(rx, 1.06, 0.13, 0.05, 0.2, bd, 0.02);
        k.to[k.to.length - 1].geo.translate(0, 0, s * 0.155);
        k.f(0.05, 0.022, bs, [rx, 1.25, s * 0.181], s * Math.PI / 2);
      }
      bag(back - 0.23, 1.06, 0.05, 0.19, 0.2, bd, 0.02);
      k.to.push(part(plate(0.2, 0.04), bs, back - 0.257, 1.245, 0, 0, Math.PI));
      for (const z of [0.065, -0.065]) {
        const sp: V3[] = [[back - 0.226, 1.47, z], [back - 0.26, 1.3, z], [back - 0.262, 1.12, z]];
        k.strip(sp, sp.map(() => [-1, 0.25, 0] as V3), 0.03, PAL.leatherDark);
        k.f(0.036, 0.03, buckle, [back - 0.265, 1.2, z], Math.PI);
      }
      // The bedroll pale canvas: a light bar over the dark pack, the hunter's mark from above.
      roll(rx + 0.02, 1.56, 0.06, 0.3, 0xa49672);
      break;
    }
    case 'bigpack': {
      packStrap(darker(bc, 0.82));
      k.to = F.pack;
      // A hiker's big frame pack up to the head: the bag, a lid with its own pocket, side
      // pockets and a front pocket each parted from the bag by a dark seam and closed by a
      // flap and buckle, compression straps, a haul loop, and a sleeping mat strapped under it.
      const bx = back - 0.135, bb = bx - 0.12;
      bag(bx, 0.98, 0.24, 0.42, 0.45, bc, 0.04);
      k.L([[1.4, bx - 0.006, 0.13, 0.215], [1.48, bx - 0.006, 0.124, 0.21], [1.51, bx - 0.01, 0.096, 0.18]], lighter(bc, 0.06), 0, 0, 12, 'top', undefined, 0.35);
      k.L([[1.395, bx - 0.006, 0.134, 0.219], [1.41, bx - 0.006, 0.134, 0.219]], bs, 0, 0, 12, 'none', undefined, 0.35);
      // The lid pocket's zip across its back.
      k.to.push(part(plate(0.26, 0.012), bs, bx - 0.138, 1.46, 0, 0, Math.PI));
      for (const s of [1, -1]) {
        bag(bx, 1.06, 0.17, 0.07, 0.22, bd, 0.025);
        k.to[k.to.length - 1].geo.translate(0, 0, s * 0.215);
        k.f(0.17, 0.04, bs, [bx, 1.26, s * 0.252], s * Math.PI / 2);
        k.f(0.026, 0.03, buckle, [bx, 1.235, s * 0.254], s * Math.PI / 2);
        k.f(0.27, 0.022, bs, [bx, 1.36, s * 0.211], s * Math.PI / 2);
        // The side pocket's seam to the bag, down its back edge.
        k.strip([[bx - 0.084, 1.07, s * 0.24], [bx - 0.084, 1.27, s * 0.24]], [[-0.7, 0, s * 0.7], [-0.7, 0, s * 0.7]], 0.016, bs);
      }
      const fx = back - 0.27;
      bag(fx, 1.06, 0.07, 0.28, 0.3, bd, 0.03);
      k.to.push(part(plate(0.29, 0.05), bs, fx - 0.037, 1.335, 0, 0, Math.PI));
      // Its seam to the bag down both sides.
      for (const e of [1, -1]) k.strip([[fx - 0.02, 1.07, e * 0.142], [fx - 0.02, 1.33, e * 0.142]], [[-0.6, 0, e * 0.8], [-0.6, 0, e * 0.8]], 0.016, bs);
      for (const z of [0.1, -0.1]) {
        const sp: V3[] = [[bb + 0.005, 1.47, z], [fx - 0.035, 1.38, z], [fx - 0.038, 1.1, z]];
        k.strip(sp, sp.map(() => [-1, 0.3, 0] as V3), 0.03, bs);
        k.f(0.036, 0.028, buckle, [fx - 0.041, 1.3, z], Math.PI);
        // The mat's straps from the bag's foot round the roll.
        k.strip([[bb - 0.002, 1.06, z * 1.4], [bb - 0.002, 0.97, z * 1.4]], [[-1, 0, 0], [-1, 0, 0]], 0.026, bs);
      }
      // A dark gap parting the bag's top block from its bottom one, and a grey canteen in the
      // side pocket.
      k.L([[1.2, bx, 0.141, 0.216], [1.216, bx, 0.141, 0.216]], bs, 0, 0, 12, 'none', undefined, 0.35);
      k.L([[1.16, 0, 0.036, 0.036], [1.34, 0, 0.036, 0.036], [1.36, 0, 0.022, 0.022]], 0x7c7e76, bx + 0.02, 0.232, 6, 'none');
      k.L([[1.36, 0, 0.022, 0.022], [1.385, 0, 0.02, 0.02]], 0x2e2e2a, bx + 0.02, 0.232, 6, 'top');
      const hl: V3[] = [[back - 0.04, 1.5, 0.04], [back - 0.03, 1.54, 0], [back - 0.04, 1.5, -0.04]];
      k.strip(hl, hl.map(() => [-0.3, 0.2, 0] as V3), 0.02, bs);
      k.f(0.12, 0.08, dirt(bc, 0.35), [bb - 0.002, 1.0, 0.06], Math.PI);
      roll(bx, 0.915, 0.085, 0.46, 0x5e6650);
      break;
    }
    case 'assault':
      // No sternum strap: the plate carrier covers the chest.
      packStrap(darker(bc, 0.8), false, 0.078);
      k.to = F.pack;
      // A small assault pack: MOLLE rows, a front pouch, a rolled poncho on top.
      bag(back - 0.128, 1.1, 0.15, 0.28, 0.36, bc, 0.03);
      for (const y of [1.18, 1.24, 1.3, 1.36]) k.to.push(part(plate(0.27, 0.01), darker(bc, 0.6), back - 0.204, y, 0, 0, Math.PI));
      bag(back - 0.218, 1.14, 0.05, 0.16, 0.14, darker(bc, 0.85), 0.015);
      roll(back - 0.118, 1.5, 0.055, 0.32, PAL.olive);
      break;
    case 'coil': {
      // A coil of rope slung on the back from a strap across the chest, a canteen at the hip.
      const sc = PAL.leather;
      k.flat([P(1.3, 0.12, 0.012), P(1.42, 0.08, 0.012), [0.0, 1.52, 0.11], [-0.07, 1.5, 0.1], P(1.3, 0.0, 0.012, true)], 0.032, sc, tN);
      k.flat([P(1.3, 0.12, 0.012), P(1.1, -0.04, 0.014), P(0.98, -0.12, 0.014)], 0.032, sc, tN);
      k.to = F.pack;
      for (const [r, dx, col] of [[0.14, 0, bc], [0.125, -0.012, darker(bc, 0.8)], [0.15, 0.008, lighter(bc, 0.08)]] as [number, number, number][]) {
        const g = new THREE.TorusGeometry(r, 0.02, 4, 12);
        k.to.push(part(g, col, back - 0.04 + dx, 1.2, 0.02, 0, Math.PI / 2, 0.25));
      }
      // The lashing round the coil.
      k.to.push(part(loft([[-0.03, 0, 0.034, 0.028], [0.03, 0, 0.034, 0.028]], 6, 'none'), darker(sc, 0.8), back - 0.04, 1.33, 0.05, Math.PI / 2, 0, 0));
      break;
    }
    case 'satchel': {
      // A leather satchel at the hip, its strap across the chest from the other shoulder.
      const sc = darker(bc, 0.7);
      k.flat([P(1.2, 0.0, 0.006, true), [-0.04, 1.52, -0.11], [0.04, 1.51, -0.11], P(1.35, -0.05, 0.008), P(1.2, 0.04, 0.008), P(1.05, 0.15, 0.012)], 0.04, sc, tN);
      k.flat([P(1.2, 0.0, 0.006, true), P(1.03, 0.12, 0.008, true)], 0.04, sc, tN);
      // The bag swings at the hip from its strap's end (a dangle): its body, the flap over it
      // a value darker with its lit fold, two buckled straps, a pen in the side pocket.
      hang('pelvis', [-0.06, 1.04, hw + 0.04], 'swing', 1.2, 0.25, 0.45, 1, () => {
        k.W([[0.82, 0.0, 0.125, 0.032], [0.92, 0.0, 0.13, 0.036], [1.03, 0.0, 0.125, 0.032], [1.045, -0.005, 0.115, 0.026]], bc, { spots: [[0.82, 0.9, 0, Math.PI, 'dirt']], seed: 81 }, -0.1, hw + 0.018, 8, 'both', undefined, 0.4);
        k.W([[0.93, 0.0, 0.13, 0.038], [1.04, 0.0, 0.13, 0.038], [1.05, -0.004, 0.12, 0.03]], darker(bc, 0.8), { form: 1.4, seed: 82 }, -0.1, hw + 0.021, 8, 'top', undefined, 0.4);
        for (const x of [0.06, -0.06]) {
          k.pad([[x - 0.1, 1.03, hw + 0.058], [x - 0.1, 0.95, hw + 0.059], [x - 0.1, 0.9, hw + 0.056]], 0.022, 0.004, darker(bc, 0.6), darker(bc, 0.4), () => [0, 0, 1]);
          k.b(0.03, 0.03, 0.01, PAL.steelLit, x - 0.1, 0.92, hw + 0.062);
        }
        k.b(0.012, 0.06, 0.012, 0x2a3a5a, -0.2, 1.06, hw + 0.01);
      });
      break;
    }
  }

  // The seat of the trousers (hips), the belt with its loops and buckle, and what hangs from it.
  k.to = F.hips;
  const HR: Ring[] = [
    [0.8, -0.008, 0.09, hw0 * 0.9],
    [0.88, -0.008, 0.102, (hw0 + hw) / 2],
    [0.96, -0.004, 0.104, hw * 0.99],
    [1.03, 0.0, 0.1, hw * 0.94],
  ];
  const hN = (p: V3): V3 => [p[0] - ringAt(HR, p[1])[1], 0, p[2]];
  // The seat worn shiny and dirty, grease wiped on the front, a fold under the belt.
  k.W(HR, legs, {
    spots: [[0.93, 0.975, 0, Math.PI, 'shade'], [0.8, 0.95, Math.PI, 0.9, 'dirt'], [0.82, 0.96, 0.5, 0.4, 'grease'], [0.82, 0.96, -0.6, 0.4, 'grease']],
    seed: 5,
  }, 0, 0, 12, 'none');
  if (!jacket) folds(k, HR, 0, 0, [[0.91, 0.35, -0.5, 0.09], [0.91, -0.35, 0.5, 0.09], [0.86, Math.PI, 0.1, 0.1], [0.84, Math.PI - 0.5, 0.4, 0.08], [0.84, Math.PI + 0.5, -0.4, 0.08]], legs);
  // The fly, back pockets and a seat seam.
  k.flat([onRing(HR, 0.97, 0, 0.003).p, onRing(HR, 0.83, 0, 0.003).p], 0.012, seam(legs), hN);
  for (const s of [1, -1]) {
    const bp = onRing(HR, 0.89, Math.PI + s * 0.42, 0.003);
    k.f(0.07, 0.08, darker(legs, 0.86), bp.p, bp.ry);
    k.f(0.072, 0.014, seam(legs), [bp.p[0], bp.p[1] + 0.04, bp.p[2]], bp.ry);
    // Front pocket openings.
    k.flat([onRing(HR, 0.97, s * 0.32, 0.003).p, onRing(HR, 0.9, s * 0.52, 0.003).p], 0.01, seam(legs), hN);
  }
  // The belt at the trousers' value (its own hue kept), so it does not cut the figure in two
  // at the waist; a small buckle.
  const beltH = A.belt === 'thin' || A.belt === 'fanny' ? 0.03 : 0.05;
  const beltC0 = A.belt === 'fanny' ? PAL.leather : A.beltColor, beltC = blend(beltC0, darker(legs, 0.8), 0.6);
  const beltR = grow(HR, 0.008, 0.99 - beltH / 2, 0.99 + beltH / 2);
  if (!jacket && !overalls) {
    k.L(beltR, beltC, 0, 0, 12, 'none');
    // Its shadowed underside, and where it cuts into the cloth.
    k.L(grow(HR, 0.0085, 0.99 - beltH / 2 - 0.004, 0.99 - beltH / 2 + 0.006), darker(beltC, 0.5), 0, 0, 12, 'none');
    // Its worn pale top edge.
    k.L(grow(HR, 0.0095, 0.99 + beltH / 2 - 0.005, 0.99 + beltH / 2), lighter(beltC, 0.12), 0, 0, 12, 'none');
    // Loops round the belt, a buckle with its tongue, and the tail through the first loop.
    for (const th of [0.55, 1.3, 2.2, -0.55, -1.3, -2.2, Math.PI]) {
      const q = onRing(beltR, 0.99, th, 0.003);
      k.f(0.012, beltH + 0.012, darker(legs, 0.85), q.p, q.ry);
    }
    const bq = onRing(beltR, 0.99, 0, 0.004);
    const bk = A.belt === 'medic' ? 0x2a2a26 : A.belt === 'chain' ? PAL.steelLit : 0xa08a4a;
    // The buckle: a frame round a dark gap, the belt through it, its tongue.
    k.b(0.01, beltH + 0.004, 0.038, bk, bq.p[0], bq.p[1], bq.p[2]);
    k.f(0.026, beltH - 0.012, PAL.ink, [bq.p[0] + 0.0055, bq.p[1], bq.p[2]]);
    k.f(0.034, 0.005, lighter(bk, 0.35), [bq.p[0] + 0.0056, bq.p[1] + beltH / 2 - 0.001, bq.p[2]]);
    k.f(0.05, beltH - 0.01, darker(beltC, 0.8), onRing(beltR, 0.99, -0.42, 0.004).p, onRing(beltR, 0.99, -0.42).ry);
  } else if (overalls) for (const s of [1, -1]) k.f(0.018, 0.018, 0xa08a4a, onRing(HR, 1.0, s * 1.35, 0.012).p, onRing(HR, 1.0, s * 1.35).ry);
  // A pouch on the belt at angle th: its body, its flap with a lit edge and the dark under it,
  // and a pale buckle on the flap; a size up from the numbers given, so it reads far off.
  const pouch = (th: number, y: number, w0: number, h0: number, d0: number, col: number, out = 0) => {
    const w = w0 * 1.4, h = h0 * 1.35, d = d0 * 1.2;
    const q = onRing(HR, y, th, d / 2 + 0.008 + out);
    const rb = (x0: number, y0: number, z0: number, dd: number, ww: number, hh: number, cc: number, top: number) => {
      const ps = loftWorn([[y0, 0, dd / 2 * 0.9, ww / 2 * 0.94], [y0 + hh * 0.2, 0, dd / 2, ww / 2], [y0 + hh * 0.82, 0, dd / 2, ww / 2], [y0 + hh, 0, dd / 2 * top, ww / 2 * 0.95]], cc, { form: 1.3, hem: [y0, y0 + hh * 0.45, 0.35] }, 0, 0, 8, 'both', undefined, 0.45);
      for (const p of ps) { p.geo.rotateY(q.ry); p.geo.translate(x0, 0, z0); }
      k.to.push(...ps);
    };
    rb(q.p[0], y - h / 2, q.p[2], d, w, h, col, 0.85);
    const fq = onRing(HR, y, th, d / 2 + 0.013 + out);
    rb(fq.p[0], y + h * 0.08, fq.p[2], d + 0.008, w + 0.008, h * 0.44, darker(col, 0.74), 0.9);
    const e = onRing(HR, y + h * 0.5, th, d + 0.018 + out);
    k.f(w, 0.008, lighter(col, 0.3), e.p, e.ry);
    const t = onRing(HR, y + h * 0.16, th, d + 0.023 + out);
    k.f(0.02, 0.024, blend(PAL.steelLit, PAL.canvasLight, 0.4), t.p, t.ry);
  };
  switch (A.belt) {
    case 'medic': {
      // Webbing pouches round the belt, a red medkit bag on the hip: latches, corners, a
      // handle and a white cross on its side.
      const wc = darker(PAL.webbing, 0.95);
      pouch(0.6, 0.95, 0.07, 0.1, 0.05, wc); pouch(-0.6, 0.95, 0.07, 0.1, 0.05, wc);
      pouch(-1.1, 0.94, 0.06, 0.11, 0.06, wc); pouch(-2.5, 0.95, 0.06, 0.08, 0.05, wc);
      // The medkit hangs from a snap hook on the belt by its handle, behind the left hip: at the
      // side itself the pelvis's turn across the aim brought it round to the front.
      const mq = onRing(HR, 0.955, 2.2, 0.022), round = (ps: Part[]) => { for (const p of ps) { p.geo.translate(0, 0, -hw - 0.022); p.geo.rotateY(mq.ry + Math.PI / 2); p.geo.translate(mq.p[0], 0, mq.p[2]); } };
      const n0 = k.to.length;
      const mz = hw + 0.056, mr = darker(PAL.medRed, 0.66);
      k.b(0.03, 0.05, 0.02, PAL.ink, 0, 0.965, hw + 0.022); round(k.to.slice(n0));
      hang('pelvis', mq.p, 'swing', 1.3, 0.25, 0.5, 1, () => {
        k.b(0.25, 0.17, 0.09, PAL.medRed, 0.0, 0.83, mz);
        k.b(0.256, 0.03, 0.106, mr, 0.0, 0.9, mz);
        for (const x of [0.12, -0.12]) for (const y of [0.755, 0.905]) k.b(0.02, 0.026, 0.108, mr, x, y, mz);
        for (const x of [0.07, -0.07]) k.b(0.022, 0.03, 0.006, PAL.steelLit, x, 0.893, mz + 0.054);
        k.f(0.09, 0.028, PAL.medWhite, [0.0, 0.82, mz + 0.051], -Math.PI / 2); k.f(0.028, 0.09, PAL.medWhite, [0.0, 0.82, mz + 0.051], -Math.PI / 2);
        k.sweep([[0.05, 0.915, mz], [0.04, 0.95, mz], [-0.04, 0.95, mz], [-0.05, 0.915, mz]], [[0.009, 0.012]], PAL.ink, () => [0, 0, 1], 4);
        k.f(0.06, 0.04, dirt(PAL.medRed, 0.4), [0.07, 0.78, mz + 0.051], -Math.PI / 2);
        round(k.to);
      });
      break;
    }
    case 'tools':
      // A tool belt: leather pouches on both hips with tools standing out of them, a hammer
      // through its loop, a tape measure, a wrench hanging.
      pouch(1.35, 0.9, 0.07, 0.13, 0.045, PAL.leatherRed); pouch(-1.35, 0.9, 0.07, 0.13, 0.045, PAL.leatherRed);
      pouch(0.75, 0.94, 0.05, 0.08, 0.035, PAL.leather);
      k.b(0.015, 0.06, 0.015, PAL.steelLit, 0.03, 0.99, hw + 0.06); k.b(0.012, 0.05, 0.012, 0xa8321e, 0.0, 0.985, hw + 0.06);
      if (A.name !== 'mechanic') hang('pelvis', [0.08, 0.99, hw + 0.04], 'swing', 1.8, 0.3, 0.5, 1, () => {
        // The hammer through its loop, hanging head up (a dangle).
        k.b(0.024, 0.2, 0.024, PAL.wood, 0.075, 0.9, hw + 0.034, 0, 0, 0.08); k.b(0.09, 0.03, 0.032, PAL.steel, 0.085, 1.005, hw + 0.034);
        k.b(0.03, 0.03, 0.03, darker(PAL.wood, 0.7), 0.068, 0.81, hw + 0.034);
      });
      k.b(0.025, 0.2, 0.012, PAL.steelLit, -0.07, 0.83, -hw - 0.026, 0, 0, -0.1); k.b(0.05, 0.05, 0.014, PAL.steelLit, -0.06, 0.73, -hw - 0.026);
      break;
    case 'hunter':
      // A knife in its sheath, a cartridge pouch and a game-bag pouch.
      k.b(0.045, 0.18, 0.03, PAL.leatherDark, -0.04, 0.87, hw + 0.03); k.b(0.035, 0.07, 0.032, PAL.woodDark, -0.04, 0.99, hw + 0.03);
      k.b(0.04, 0.01, 0.036, PAL.steelLit, -0.04, 0.955, hw + 0.03);
      pouch(0.55, 0.95, 0.08, 0.08, 0.05, PAL.leatherRed); pouch(-0.7, 0.95, 0.07, 0.09, 0.05, PAL.leather);
      pouch(-1.75, 0.93, 0.07, 0.11, 0.05, PAL.leatherRed); pouch(2.4, 0.94, 0.07, 0.08, 0.05, PAL.leather);
      for (const x of [0.11, 0.135, 0.16]) k.b(0.012, 0.03, 0.012, 0xa08a4a, x - 0.04, 1.0, -0.12);
      break;
    case 'chain':
      // A wallet chain from the front belt loop to the wallet in the back pocket, on the left
      // (the right hip kept clear for a holster); the chain swings (a dangle).
      k.b(0.03, 0.1, 0.07, PAL.leatherDark, -0.11, 0.92, hw + 0.004);
      hang('pelvis', [0.0, 0.96, hw + 0.02], 'swing', 2.2, 0.3, 0.5, 1, () => {
        const ch: V3[] = [];
        for (let i = 0; i <= 8; i++) { const u = i / 8; ch.push([0.07 - u * 0.18, 0.96 - Math.sin(u * Math.PI) * 0.12, hw + 0.02 + Math.sin(u * Math.PI) * 0.01]); }
        k.sweep(ch, [[0.008, 0.008]], PAL.steelLit, () => [0, 0, 1], 4);
      });
      break;
    case 'fanny': {
      const q = onRing(HR, 0.97, 0, A.name === 'nurse' ? 0.04 : 0.03);
      // A waist pack: its rounded body, a front pocket a value down, the zips' lines with their
      // pulls, the side release buckles, a white cross on the pocket.
      k.W([[0.925, q.p[0], 0.028, 0.092], [0.94, q.p[0], 0.032, 0.096], [0.995, q.p[0], 0.032, 0.096], [1.012, q.p[0] - 0.004, 0.024, 0.084]], A.beltColor, { form: 1.5, seed: 101 }, 0, 0, 10, 'both', undefined, 0.6);
      k.W([[0.928, q.p[0] + 0.03, 0.014, 0.06], [0.975, q.p[0] + 0.03, 0.016, 0.064], [0.985, q.p[0] + 0.028, 0.012, 0.058]], darker(A.beltColor, 0.8), { form: 1.4, seed: 102 }, 0, 0, 8, 'both', undefined, 0.6);
      k.f(0.17, 0.006, PAL.steelLit, [q.p[0] + 0.033, 0.995, 0]);
      for (const z of [0.05, -0.04]) k.b(0.008, 0.03, 0.012, PAL.steelLit, q.p[0] + 0.036, 0.985, z);
      k.f(0.024, 0.008, PAL.medWhite, [q.p[0] + 0.0465, 0.955, 0.0]); k.f(0.008, 0.024, PAL.medWhite, [q.p[0] + 0.0465, 0.955, 0.0]);
      for (const sd of [1, -1]) k.b(0.03, 0.036, 0.04, 0x1e1e20, onRing(HR, 0.97, sd * 0.9, 0.012).p[0], 0.97, onRing(HR, 0.97, sd * 0.9, 0.012).p[2], 0, onRing(HR, 0.97, sd * 0.9).ry);
      break;
    }
    case 'plain':
      if (over === 'carrier') { pouch(1.45, 0.95, 0.06, 0.09, 0.07, darker(oc, 0.86)); pouch(-1.45, 0.95, 0.06, 0.09, 0.07, darker(oc, 0.86)); pouch(2.6, 0.95, 0.07, 0.08, 0.05, darker(oc, 0.86)); }
      break;
  }

  // Legs: the thigh from the hip with its seams, pockets, wear; from the knee the round knee,
  // the shin and calf with the folds where trousers break, pads or patches, and the boot.
  const tucked = A.shoes === 'wellie' || over === 'carrier' || A.name === 'student';
  // A lump of kit: a rounded box standing from y0, d deep (out along its turn ry) and w wide,
  // h tall, worn dark at its foot and lit on top; x and z place it.
  const lump = (x: number, y0: number, z: number, ry: number, d: number, w: number, h: number, col: number, seg = 8, sq = 0.4, top = 0.85, ends: Ends = 'both') => {
    const ps = loftWorn([[y0, 0, d / 2 * 0.9, w / 2 * 0.94], [y0 + h * 0.2, 0, d / 2, w / 2], [y0 + h * 0.82, 0, d / 2, w / 2], [y0 + h, 0, d / 2 * top, w / 2 * 0.95]], col, { form: 1.3, hem: [y0, y0 + h * 0.45, 0.35] }, 0, 0, seg, ends, undefined, sq);
    for (const q of ps) { q.geo.rotateY(ry); q.geo.translate(x, 0, z); }
    k.to.push(...ps);
  };
  // What is strapped to the left thigh (the right kept clear for a pistol's holster): the
  // paramedic's trauma pouch, the hunter's revolver holster, the ex-soldier's drop-leg
  // magazine panel; each on two straps round the thigh, a drop strap up to the belt.
  const rig = A.name === 'paramedic' || A.name === 'hunter' || A.name === 'ex-soldier' || A.name === 'mechanic';
  const thighRig = (TH: Ring[], z: number) => {
    const sc = A.name === 'hunter' ? PAL.leatherDark : A.name === 'mechanic' ? PAL.leather : darker(PAL.webbing, A.name === 'ex-soldier' ? 0.7 : 0.8);
    const at = (y: number, th: number, d: number) => { const q = onRing(TH, y, th, d); return { p: [q.p[0], q.p[1], z + q.p[2]] as V3, ry: q.ry }; };
    const straps = A.name === 'mechanic' ? [0.7] : [0.72, 0.6];
    for (const y of straps) k.L(grow(TH, 0.008, y, y + 0.03), sc, 0, z, 10, 'none');
    // The drop strap from the belt down the outside of the thigh.
    const d0 = at(0.9, 1.45, 0.006), d1 = at(0.76, 1.45, 0.008);
    k.pad([d0.p, d1.p], 0.03, 0.006, sc, darker(sc, 0.6), (p) => [p[0], 0, p[2] - z]);
    if (A.name === 'paramedic') {
      const q = at(0.6, 1.35, 0.032), c = darker(PAL.webbing, 0.78);
      lump(q.p[0], 0.58, q.p[2], q.ry, 0.055, 0.1, 0.14, c);
      const f = at(0.69, 1.35, 0.035);
      lump(f.p[0], 0.69, f.p[2], f.ry, 0.064, 0.108, 0.038, darker(c, 0.75), 6, 0.4, 0.9);
      // A tourniquet's red tab standing out of the top.
      const t = at(0.74, 1.15, 0.03);
      k.b(0.02, 0.05, 0.03, 0x8a2a1a, ...t.p, 0, t.ry);
    } else if (A.name === 'hunter') {
      // A leather holster, wide at the top, a revolver's wooden grip standing out of it.
      const q = at(0.63, 1.5, 0.03);
      k.to.push(...loftWorn([[0.56, 0.008, 0.018, 0.022], [0.62, 0.0, 0.026, 0.036], [0.72, -0.008, 0.03, 0.042], [0.76, -0.01, 0.03, 0.044]], PAL.leather, { form: 1.2, hem: [0.56, 0.62, 0.3] }, 0, 0, 6, 'both').map((x) => { x.geo.rotateY(q.ry); x.geo.translate(q.p[0], 0, q.p[2]); return x; }));
      const g = at(0.79, 1.5, 0.03);
      k.b(0.04, 0.07, 0.03, PAL.woodDark, g.p[0] - 0.02, 0.795, g.p[2], 0, g.ry, 0.5);
      k.b(0.05, 0.03, 0.026, PAL.steel, g.p[0] + 0.006, 0.765, g.p[2], 0, g.ry);
      k.b(0.008, 0.07, 0.046, darker(PAL.leather, 0.6), g.p[0] + 0.01, 0.745, g.p[2], 0, g.ry);
    } else if (A.name === 'ex-soldier') {
      // A drop-leg panel with two magazine pouches side by side on it, their flaps and tabs.
      const q = at(0.6, 1.4, 0.016), c = darker(oc, 0.8);
      lump(q.p[0], 0.56, q.p[2], q.ry, 0.02, 0.13, 0.2, darker(c, 0.85), 6, 0.6);
      for (const dth of [-0.25, 0.25]) {
        const m = at(0.6, 1.4 + dth, 0.042);
        lump(m.p[0], 0.58, m.p[2], m.ry, 0.04, 0.055, 0.12, c, 6);
        lump(m.p[0], 0.69, m.p[2], m.ry, 0.046, 0.06, 0.03, darker(c, 0.7), 6, 0.4, 0.9);
        const t = at(0.705, 1.4 + dth, 0.066);
        k.f(0.018, 0.02, PAL.ink, t.p, t.ry);
      }
    } else {
      // The mechanic's hammer loop: a leather tongue on the strap; the hammer swings in it.
      const q = at(0.7, 1.4, 0.012);
      k.b(0.016, 0.07, 0.05, PAL.leather, ...q.p, 0, q.ry);
      hang('thighL', [q.p[0], 0.73, q.p[2]], 'swing', 1.8, 0.3, 0.5, 1, () => {
        const o = at(0.7, 1.4, 0.03);
        k.b(0.026, 0.24, 0.026, PAL.wood, o.p[0], 0.62, o.p[2], 0, o.ry);
        k.b(0.1, 0.034, 0.034, PAL.steel, o.p[0] + 0.012, 0.75, o.p[2], 0, o.ry);
        k.b(0.03, 0.04, 0.03, darker(PAL.wood, 0.6), o.p[0], 0.51, o.p[2], 0, o.ry);
      });
    }
  };
  // Turn the parts pushed from index from on about p (rx, then ry, then rz): a thing hung or
  // slung at a slant.
  const turn = (from: number, p: V3, rx: number, ry: number, rz: number) => {
    const m = new THREE.Matrix4().makeTranslation(p[0], p[1], p[2])
      .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)))
      .multiply(new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]));
    for (let j = from; j < k.to.length; j++) k.to[j].geo.applyMatrix4(m);
  };
  // A bottle standing from y0 at x, z: its body r round and h tall, its shoulder and neck, a cap.
  const bottle = (x: number, y0: number, z: number, r: number, h: number, col: number, cap: number, seg = 8) => {
    k.W([[y0, 0, r * 0.9, r * 0.9], [y0 + 0.012, 0, r, r], [y0 + h * 0.72, 0, r, r], [y0 + h * 0.88, 0, r * 0.6, r * 0.6], [y0 + h, 0, r * 0.45, r * 0.45]], col, { form: 1.5, hem: [y0, y0 + h * 0.3, 0.3] }, x, z, seg, 'bottom');
    k.L([[y0 + h - 0.004, 0, r * 0.52, r * 0.52], [y0 + h + 0.024, 0, r * 0.5, r * 0.5]], cap, x, z, seg, 'top');
  };
  // A pouch of kit at x, z, its face turned ry: the body, a flap over its top a value darker and
  // standing proud of it, a pale buckle on the flap.
  const kpouch = (x: number, y0: number, z: number, ry: number, d: number, w: number, h: number, col: number, seg = 8) => {
    lump(x, y0, z, ry, d, w, h, col, seg, 0.45);
    const n = nrm(ry);
    lump(x + n[0] * 0.005, y0 + h * 0.6, z + n[2] * 0.005, ry, d + 0.008, w + 0.008, h * 0.42, darker(col, 0.72), seg, 0.45, 0.9);
    const fx = d / 2 + 0.011;
    k.b(0.008, 0.028, 0.024, buckle, x + n[0] * fx, y0 + h * 0.7, z + n[2] * fx, 0, ry);
  };
  // A carabiner: a steel loop r round about c, in the plane facing n ('x' faces front, 'z' the side).
  const biner = (c: V3, r: number, n: 'x' | 'z') => {
    const pts: V3[] = [];
    for (let j = 0; j <= 8; j++) {
      const a = j / 8 * TAU, u = Math.sin(a) * r * 0.6, v = Math.cos(a) * r;
      pts.push(n === 'x' ? [c[0], c[1] + v, c[2] + u] : [c[0] + u, c[1] + v, c[2]]);
    }
    k.sweep(pts, [[0.004, 0.004]], PAL.steelLit, () => (n === 'x' ? [1, 0, 0] : [0, 0, 1]), 3);
  };
  // A coil of rope or cable: three turns of it lying on each other, the inner a value down.
  const coil = (c: V3, r: number, t: number, col: number, rx: number, ry: number, rz: number) => {
    for (const [dr, dz, cc] of [[0, 0, col], [-0.016, -0.012, darker(col, 0.72)], [0.012, 0.01, lighter(col, 0.12)]] as [number, number, number][]) {
      const g = new THREE.TorusGeometry(r + dr, t, 4, 14);
      g.translate(0, 0, dz);
      k.to.push(part(g, cc, c[0], c[1], c[2], rx, ry, rz));
    }
  };
  // A roll lying along z (a bedroll, a splint, a tool roll): its body, two ties round it a value
  // down, the dark line of its turned edge along the back.
  const rollZ = (x: number, y: number, z: number, r: number, len: number, col: number, tie: number, seg = 10, flat = 1) => {
    const d = r * flat;
    const g = loft([[-len / 2, 0, d, r], [-len / 2 + 0.01, 0, d * 1.02, r * 1.02], [len / 2 - 0.01, 0, d * 1.02, r * 1.02], [len / 2, 0, d, r]], seg, 'both');
    k.to.push(part(g, col, x, y, z, Math.PI / 2));
    for (const u of [len * 0.3, -len * 0.3]) k.to.push(part(loft([[u - 0.013, 0, d + 0.007, r + 0.007], [u + 0.013, 0, d + 0.007, r + 0.007]], seg, 'none'), tie, x, y, z, Math.PI / 2));
    k.f(len * 0.9, 0.008, darker(col, 0.55), [x - d * 1.03, y - r * 0.2, z], Math.PI);
  };
  // Straps over the shoulders to what is slung on the back, lying on the cloth (a bedroll's, a
  // sling's); one side only with one = 1 or -1.
  const sling = (from: number, to: number, col: number) => {
    k.to = F.pack;
    k.pad(hug([P(1.33, from * 0.1, 0.008, true), P(1.44, from * 0.1, 0.01, true), P(1.48, from * 0.1, 0.012, true), [-0.03, 1.535, from * 0.104], [0.03, 1.54, from * 0.104], P(1.48, from * 0.09, 0.014), P(1.42, from * 0.08, 0.012), P(1.28, 0, 0.014), P(1.12, to * 0.1, 0.014), P(1.0, to * 0.13, 0.014)], 0.046, 0.014), 0.046, 0.015, col, darker(col, 0.5), tN);
  };
  const bk = blend(PAL.canvasLight, PAL.steelLit, 0.5);
  // What each archetype carries besides its pack and belt: the paramedic's radio and splint, the
  // mechanic's tool roll, the hunter's hatchet and mug, the hiker's poles and pot, the builder's
  // cable, the nurse's cooler, the biker's helmet and bedroll, the farmer's
  // canteen, the soldier's dump pouch and drink tube, the office worker's jacket.
  switch (A.name) {
    case 'paramedic': {
      // A radio on the left strap, its antenna up past the shoulder, a red knob, its grille.
      k.to = F.pack;
      const rq = fz(1.36, 0.1, 0.044);
      lump(rq.p[0], 1.3, rq.p[2], rq.ry, 0.032, 0.058, 0.11, 0x2e302e, 6, 0.4);
      k.b(0.026, 0.024, 0.058, 0x1e201e, rq.p[0] - 0.004, 1.42, rq.p[2], 0, rq.ry);
      k.sweep([[rq.p[0] - 0.006, 1.43, rq.p[2] + 0.016], [rq.p[0] - 0.008, 1.5, rq.p[2] + 0.018], [rq.p[0] - 0.01, 1.56, rq.p[2] + 0.02]], [[0.007, 0.007], [0.006, 0.006], [0.005, 0.005]], PAL.ink, () => [1, 0, 0], 4, 'top');
      k.b(0.016, 0.018, 0.018, 0x8a2a1a, rq.p[0] - 0.004, 1.44, rq.p[2] - 0.014, 0, rq.ry);
      k.f(0.04, 0.05, 0x4a4c48, [rq.p[0] + 0.0175, 1.35, rq.p[2]], rq.ry);
      for (const y of [1.335, 1.35, 1.365]) k.f(0.036, 0.005, PAL.ink, [rq.p[0] + 0.018, y, rq.p[2]], rq.ry);
      // An orange splint rolled and strapped across the top of the pack, a bottle on a
      // carabiner at its foot, its side straps cinched over padded wings.
      rollZ(back - 0.08, 1.505, 0, 0.034, 0.34, 0xa8602a, PAL.ink);
      for (const s of [1, -1]) {
        k.pad([[back - 0.03, 1.12, s * 0.16], [back - 0.09, 1.12, s * 0.166], [back - 0.15, 1.12, s * 0.16]], 0.024, 0.006, darker(bc, 0.6), bs, () => [0, 0, s]);
        k.pad([[back - 0.03, 1.32, s * 0.158], [back - 0.09, 1.32, s * 0.164], [back - 0.15, 1.32, s * 0.158]], 0.024, 0.006, darker(bc, 0.6), bs, () => [0, 0, s]);
        k.b(0.03, 0.03, 0.01, bk, back - 0.15, 1.32, s * 0.168);
      }
      biner([back - 0.13, 1.1, -0.17], 0.022, 'z');
      hang('chest', [back - 0.13, 1.085, -0.17], 'swing', 1.6, 0.3, 0.5, 1, () => {
        bottle(back - 0.13, 0.9, -0.172, 0.034, 0.15, 0x4a6a78, PAL.ink);
        k.sweep([[back - 0.13, 1.074, -0.172], [back - 0.13, 1.09, -0.172]], [[0.004, 0.012]], PAL.ink, () => [1, 0, 0], 4);
      });
      // A glove pouch and a shears pouch on the belt behind.
      k.to = F.hips;
      const g = onRing(HR, 0.92, Math.PI - 0.5, 0.03);
      kpouch(g.p[0], 0.88, g.p[2], g.ry, 0.04, 0.08, 0.1, darker(PAL.webbing, 0.85));
      // The collar turned up at the back, a mass round the neck.
      k.to = F.torso;
      k.W([[1.48, -0.014, 0.076, 0.086], [1.53, -0.018, 0.074, 0.084], [1.565, -0.02, 0.066, 0.076]], lighter(shirt, 0.04), { form: 1.6, seed: 67 }, 0, 0, 10, 'none', [0.18, 0.82]);
      break;
    }
    case 'mechanic': {
      // A canvas tool roll slung across the back from the left shoulder to the right hip, its
      // ties and the handles standing out of its top end; its sling across the chest.
      sling(1, -1, PAL.leatherDark);
      k.to = F.pack;
      const tr0 = k.to.length, tc = blend(PAL.khaki, PAL.mud, 0.3);
      rollZ(back - 0.045, 1.24, 0, 0.06, 0.42, tc, PAL.leatherDark, 8, 0.5);
      // Handles: a screwdriver's red, a file's wood, a spanner's steel out of the top end.
      k.b(0.024, 0.03, 0.08, 0xa8321e, back - 0.05, 1.26, 0.245);
      k.b(0.022, 0.026, 0.09, PAL.wood, back - 0.05, 1.22, 0.25);
      k.b(0.01, 0.04, 0.1, PAL.steelLit, back - 0.04, 1.3, 0.25);
      turn(tr0, [back - 0.045, 1.24, 0], -0.55, 0, 0);
      // Goggles' strap round the cap is with the cap; a rag hangs from the left back pocket.
      k.to = F.hips;
      const rp = onRing(HR, 0.92, Math.PI - 0.42, 0.006);
      hang('pelvis', rp.p, 'swing', 1.6, 0.3, 0.5, 1, () => {
        const rc = 0x5a626a;
        k.sweep([rp.p, [rp.p[0] - 0.012, 0.86, rp.p[2] + 0.004], [rp.p[0] - 0.014, 0.8, rp.p[2] + 0.006], [rp.p[0] - 0.01, 0.75, rp.p[2] + 0.004]], [[0.006, 0.03], [0.006, 0.036], [0.005, 0.034], [0.004, 0.024]], rc, () => [-1, 0, 0], 4, 'top');
        k.sweep([[rp.p[0] - 0.014, 0.8, rp.p[2] + 0.02], [rp.p[0] - 0.012, 0.76, rp.p[2] + 0.026]], [[0.004, 0.012]], darker(rc, 0.6), () => [-1, 0, 0], 4);
      });
      // A screwdriver and a pencil in the bib pocket, a torch clipped to the left strap.
      k.to = F.pack;
      const bp = fz(1.33, 0.03, 0.016);
      k.b(0.016, 0.06, 0.016, 0xa8321e, bp.p[0], 1.35, bp.p[2], 0, bp.ry, 0.1);
      k.b(0.01, 0.07, 0.01, 0xc8a83a, bp.p[0], 1.35, bp.p[2] - 0.03, 0, bp.ry, -0.12);
      const tq = fz(1.38, 0.09, 0.032);
      k.to.push(part(loft([[1.33, 0, 0.014, 0.014], [1.41, 0, 0.014, 0.014], [1.415, 0, 0.018, 0.018], [1.44, 0, 0.018, 0.018]], 6, 'both'), 0x2a2c2e, tq.p[0], 0, tq.p[2]));
      k.f(0.03, 0.03, 0xd8d0a0, [tq.p[0], 1.441, tq.p[2]], 0, Math.PI / 2);
      break;
    }
    case 'hunter': {
      // A hatchet strapped to the rucksack's left side, its head standing over the shoulder;
      // a tin mug swinging from a cord at the right; binoculars in their case on the chest.
      k.to = F.pack;
      const rx = back - 0.115, hz = 0.2;
      k.sweep([[rx + 0.02, 1.02, hz], [rx + 0.0, 1.25, hz + 0.004], [rx - 0.02, 1.5, hz + 0.006], [rx - 0.022, 1.56, hz + 0.006]], [[0.012, 0.012], [0.011, 0.011], [0.012, 0.012], [0.013, 0.013]], PAL.wood, () => [0, 0, 1], 5, 'both');
      const hh = k.to.length;
      lump(rx - 0.05, 1.5, hz + 0.006, 0, 0.1, 0.014, 0.05, PAL.steel, 6, 0.5);
      k.f(0.014, 0.05, PAL.steelLit, [rx - 0.1, 1.525, hz + 0.006], Math.PI);
      k.b(0.03, 0.05, 0.02, PAL.leatherDark, rx - 0.09, 1.525, hz + 0.006);
      turn(hh, [rx - 0.02, 1.52, hz], 0, 0, -0.08);
      for (const y of [1.12, 1.36]) k.pad([[rx + 0.06, y, hz - 0.03], [rx, y, hz + 0.016], [rx - 0.06, y, hz - 0.03]], 0.022, 0.004, PAL.leatherDark, PAL.ink, () => [0, 0, 1]);
      biner([rx - 0.02, 1.11, -0.2], 0.02, 'z');
      hang('chest', [rx - 0.02, 1.095, -0.2], 'swing', 1.7, 0.3, 0.5, 1, () => {
        k.sweep([[rx - 0.02, 1.095, -0.2], [rx - 0.02, 1.02, -0.202]], [[0.003, 0.003]], PAL.canvasLight, () => [1, 0, 0], 3);
        const mc = 0x8a8a80;
        k.W([[0.92, 0, 0.04, 0.04], [0.935, 0, 0.042, 0.042], [1.0, 0, 0.043, 0.043], [1.01, 0, 0.046, 0.046]], mc, { form: 1.4, hem: [0.92, 0.97, 0.4] }, rx - 0.02, -0.21, 8, 'bottom');
        k.L([[1.0, 0, 0.038, 0.038], [1.006, 0, 0.038, 0.038]], darker(mc, 0.4), rx - 0.02, -0.21, 8, 'none');
        k.sweep([[rx - 0.02, 1.0, -0.252], [rx - 0.02, 0.985, -0.272], [rx - 0.02, 0.955, -0.272], [rx - 0.02, 0.94, -0.252]], [[0.005, 0.005]], mc, () => [0, 0, -1], 4);
      });
      // A coil of cord on the rucksack's foot.
      coil([rx - 0.02, 1.0, 0], 0.07, 0.012, 0x7a6a48, Math.PI / 2, 0, 0);
      // The binoculars' case on its harness, high on the chest (with the pack, so it rides).
      const bq = fz(1.2, 0, 0.05);
      lump(bq.p[0], 1.14, bq.p[2], bq.ry, 0.06, 0.15, 0.11, PAL.leatherDark, 8, 0.45);
      lump(bq.p[0] + 0.004, 1.22, bq.p[2], bq.ry, 0.066, 0.156, 0.04, darker(PAL.leatherDark, 0.7), 8, 0.45, 0.85);
      k.b(0.008, 0.03, 0.02, buckle, bq.p[0] + 0.035, 1.21, bq.p[2]);
      k.to = F.pack;
      for (const s of [1, -1]) k.flat([P(1.21, s * 0.07, 0.03), P(1.3, s * 0.11, 0.03), P(1.42, s * 0.12, 0.022), [0.01, 1.515, s * 0.125]], 0.016, PAL.ink, tN);
      // A thick collar turned up round the back of the neck.
      k.to = F.torso;
      k.W([[1.46, -0.024, 0.09, cw * 0.66], [1.52, -0.028, 0.088, 0.108], [1.575, -0.032, 0.08, 0.098], [1.585, -0.032, 0.075, 0.092]], lighter(oc, 0.06), { form: 1.6, seed: 68 }, 0, 0, 10, 'top', [0.2, 0.8]);
      break;
    }
    case 'student': {
      // Two walking poles strapped up the pack's left side, standing over the head, their grips
      // and straps at the top; a pot swinging from a carabiner at the back; a hip belt.
      k.to = F.pack;
      const bx = back - 0.14;
      for (const dx of [0.02, -0.03]) {
        k.sweep([[bx + dx, 0.9, 0.262], [bx + dx - 0.01, 1.4, 0.264], [bx + dx - 0.012, 1.62, 0.264]], [[0.008, 0.008], [0.009, 0.009], [0.01, 0.01]], 0x6a6e74, () => [0, 0, 1], 4, 'none');
        k.L([[1.62, 0, 0.018, 0.018], [1.72, 0, 0.019, 0.019], [1.74, 0, 0.014, 0.014]], PAL.ink, bx + dx - 0.012, 0.264, 6, 'top');
        k.L([[0.88, 0, 0.003, 0.003], [0.9, 0, 0.022, 0.022], [0.91, 0, 0.004, 0.004]], PAL.ink, bx + dx + 0.001, 0.262, 6, 'none');
        k.sweep([[bx + dx - 0.012, 1.72, 0.264 + 0.018], [bx + dx - 0.012, 1.66, 0.296], [bx + dx - 0.012, 1.63, 0.28]], [[0.003, 0.009]], 0x3a5a6a, () => [0, 0, 1], 4);
      }
      for (const y of [1.08, 1.4]) {
        k.pad([[bx + 0.06, y, 0.25], [bx - 0.005, y, 0.28], [bx - 0.07, y, 0.25]], 0.026, 0.008, darker(bc, 0.6), bs, () => [0, 0, 1]);
        k.b(0.03, 0.03, 0.012, bk, bx - 0.005, y, 0.29);
      }
      // The pot hangs on a carabiner against the pack's right side.
      const pz = -0.275, ppx = back - 0.15;
      biner([ppx, 1.16, pz], 0.024, 'z');
      hang('chest', [ppx, 1.14, pz], 'swing', 1.5, 0.3, 0.5, 1, () => {
        const pc = 0x6a6e70, px = ppx, zz = pz - 0.062;
        k.W([[0.98, 0, 0.055, 0.055], [0.99, 0, 0.06, 0.06], [1.07, 0, 0.06, 0.06], [1.075, 0, 0.062, 0.062]], pc, { form: 1.5, hem: [0.98, 1.04, 0.6] }, px, zz, 10, 'bottom');
        k.L([[1.075, 0, 0.064, 0.064], [1.085, 0, 0.056, 0.056], [1.09, 0, 0.02, 0.02]], lighter(pc, 0.1), px, zz, 10, 'top');
        k.sweep([[px, 1.075, zz + 0.04], [px, 1.12, zz + 0.055], [px, 1.14, pz]], [[0.004, 0.006]], PAL.steel, () => [0, 0, -1], 4);
        k.ballAt(0.016, PAL.ink, px, 1.095, zz, 6, 3);
      });
      // The hip belt: padded wings round the hips to a buckle at the front.
      k.to = F.hips;
      for (const s of [1, -1]) {
        const w = [Math.PI - 0.7, 2.0, 1.4, 0.9, 0.45].map((th) => onRing(HR, 0.965, s * th, 0.014).p);
        k.pad(w, 0.07, 0.016, darker(bc, 0.84), bs, (p) => [p[0], 0, p[2]]);
        k.pad(w.slice(3).concat([onRing(HR, 0.965, s * 0.12, 0.02).p]), 0.026, 0.006, bs, darker(bs, 0.6), (p) => [p[0], 0, p[2]]);
        kpouch(onRing(HR, 0.94, s * 1.5, 0.04).p[0], 0.93, onRing(HR, 0.94, s * 1.5, 0.04).p[2], onRing(HR, 0.94, s * 1.5).ry, 0.035, 0.08, 0.07, darker(bc, 0.8), 6);
      }
      k.b(0.018, 0.032, 0.05, PAL.ink, ...onRing(HR, 0.965, 0, 0.026).p);
      break;
    }
    case 'builder': {
      // A coil of cable over the left shoulder, hanging on the back (swinging), the loop that
      // carries it over the shoulder and down the chest.
      k.to = F.pack;
      // An extension lead coiled and hooked on the belt at the back, under the vest's stripes;
      // its orange plug hanging out of the coil.
      k.to = F.hips;
      const cq = onRing(HR, 0.97, Math.PI - 0.25, 0.012);
      k.b(0.016, 0.05, 0.03, PAL.steelLit, ...cq.p, 0, cq.ry);
      hang('pelvis', cq.p, 'swing', 1.2, 0.3, 0.3, 0.8, () => {
        const o = onRing(HR, 0.88, Math.PI - 0.25, 0.03).p;
        coil([o[0], 0.86, o[2]], 0.1, 0.016, 0x2c2c30, 0, Math.PI / 2 + 0.25, 0);
        k.sweep([[o[0] - 0.01, 0.82, o[2] - 0.06], [o[0] - 0.02, 0.74, o[2] - 0.08], [o[0] - 0.02, 0.69, o[2] - 0.075]], [[0.01, 0.01]], 0xa8701e, () => [-1, 0, 0], 4, 'top');
        k.b(0.03, 0.045, 0.034, 0xa8701e, o[0] - 0.02, 0.67, o[2] - 0.075);
      });
      // A spirit level hung through a loop on the belt behind the left hip.
      k.to = F.hips;
      const lp = onRing(HR, 0.95, 2.1, 0.02);
      k.b(0.016, 0.05, 0.04, PAL.leather, ...lp.p, 0, lp.ry);
      hang('pelvis', lp.p, 'swing', 1.5, 0.3, 0.4, 1, () => {
        const lc = 0x9a9c98, o = onRing(HR, 0.88, 2.1, 0.022).p;
        k.b(0.028, 0.42, 0.06, lc, o[0], 0.77, o[2], 0, lp.ry, 0.0);
        k.f(0.05, 0.03, 0x6ab048, [o[0] + Math.cos(lp.ry) * 0.016, 0.85, o[2] - Math.sin(lp.ry) * 0.016], lp.ry);
        k.f(0.05, 0.014, darker(lc, 0.6), [o[0] + Math.cos(lp.ry) * 0.016, 0.64, o[2] - Math.sin(lp.ry) * 0.016], lp.ry);
        k.b(0.03, 0.04, 0.064, 0x2a2a2c, o[0], 0.56, o[2], 0, lp.ry);
      });
      // A radio on the vest's right chest.
      k.to = F.pack;
      const rq = fz(1.3, -0.09, 0.03);
      lump(rq.p[0], 1.24, rq.p[2], rq.ry, 0.034, 0.06, 0.11, 0x2a2c2a, 6, 0.4);
      k.sweep([[rq.p[0] - 0.006, 1.35, rq.p[2] - 0.016], [rq.p[0] - 0.01, 1.44, rq.p[2] - 0.018]], [[0.006, 0.006], [0.004, 0.004]], PAL.ink, () => [1, 0, 0], 4, 'top');
      k.f(0.04, 0.045, 0x4a4c48, [rq.p[0] + 0.0185, 1.29, rq.p[2]], rq.ry);
      break;
    }
    case 'nurse': {
      // A medical cooler worn as a backpack: a pale boxy body, its blue lid with a dark rim
      // and a carry handle, a blue band round it and a pale panel. Its square block over the
      // shoulders is the nurse's outline, and nobody else wears one.
      packStrap(0x2e3238, false);
      k.to = F.pack;
      const cx0 = back - 0.073, cc = 0xa8a494, lid = 0x3a5670;
      k.W([[1.04, cx0, 0.064, 0.14], [1.06, cx0, 0.068, 0.15], [1.36, cx0, 0.068, 0.15], [1.38, cx0, 0.066, 0.148]], cc, { spots: [[1.04, 1.14, Math.PI, 1.2, 'dirt'], [1.2, 1.36, 0.0, 0.6, 'fade']], seed: 98 }, 0, 0, 8, 'none', undefined, 0.45);
      k.L([[1.375, cx0, 0.072, 0.154], [1.43, cx0, 0.072, 0.154], [1.445, cx0, 0.06, 0.138]], lid, 0, 0, 8, 'top', undefined, 0.45);
      k.L([[1.372, cx0, 0.074, 0.156], [1.384, cx0, 0.074, 0.156]], darker(lid, 0.5), 0, 0, 8, 'none', undefined, 0.45);
      k.L([[1.15, cx0, 0.071, 0.153], [1.19, cx0, 0.071, 0.153]], lid, 0, 0, 8, 'none', undefined, 0.45);
      k.sweep([[cx0, 1.44, 0.07], [cx0, 1.48, 0.05], [cx0, 1.48, -0.05], [cx0, 1.44, -0.07]], [[0.01, 0.014]], darker(lid, 0.7), () => [0, 1, 0], 4);
      k.f(0.18, 0.12, lighter(cc, 0.16), [cx0 - 0.069, 1.28, 0], Math.PI);
      // A pocket on the left thigh of the scrub trousers.
      k.to = F.thigh[0];
      const tq = onRing([[0.6, 0.014, 0.08 * lt, 0.077 * lt], [0.8, 0.008, 0.09 * lt, 0.086 * lt]], 0.66, 1.35, 0.008);
      kpouch(tq.p[0], 0.6, lz + tq.p[2], tq.ry, 0.016, 0.1, 0.12, darker(legs, 0.88), 6);
      break;
    }
    case 'biker': {
      // A helmet hung from the belt behind the left hip by its chin strap (swinging): the
      // shell, its dark visor, the strap loop.
      k.to = F.hips;
      const hp0 = onRing(HR, 0.95, 2.3, 0.01);
      k.b(0.016, 0.05, 0.03, PAL.steelLit, ...hp0.p, 0, hp0.ry);
      hang('pelvis', hp0.p, 'swing', 1.2, 0.3, 0.45, 1, () => {
        // A half shell, its open side against the seat, hung close by its chin strap.
        const o = onRing(HR, 0.8, 2.3, 0.036).p, hcol = 0x2a2a2e;
        const h0 = k.to.length;
        k.W([[0.76, 0, 0.088, 0.082], [0.8, 0, 0.095, 0.088], [0.84, 0, 0.08, 0.074], [0.862, 0, 0.03, 0.03]], hcol, { form: 1.8, seed: 87 }, o[0], o[2], 10, 'top');
        k.L([[0.755, 0, 0.09, 0.084], [0.77, 0, 0.092, 0.086]], darker(hcol, 0.5), o[0], o[2], 10, 'none');
        k.f(0.04, 0.014, 0x6a6a70, [o[0] + 0.094, 0.81, o[2]], 0, 0.3);
        turn(h0, o, 0, -2.3, -1.75);
        k.sweep([hp0.p, [o[0] + 0.01, 0.88, o[2] - 0.01], [o[0], 0.82, o[2]]], [[0.004, 0.01]], PAL.ink, () => [1, 0, 0], 4);
      });
      // A bedroll strapped across the upper back, its straps over the shoulders.
      sling(1, 1, PAL.leatherDark);
      sling(-1, -1, PAL.leatherDark);
      k.to = F.pack;
      rollZ(back - 0.068, 1.2, 0, 0.056, 0.34, 0x5a4a3a, PAL.leatherDark);
      for (const z of [0.13, -0.13]) k.b(0.01, 0.03, 0.03, PAL.steelLit, back - 0.126, 1.2, z);
      break;
    }
    case 'farmer': {
      // A canteen on the left hip in its felt cover, its cap and strap (swinging).
      k.to = F.hips;
      const cp = onRing(HR, 0.96, 1.25, 0.006);
      k.b(0.014, 0.05, 0.036, PAL.leather, ...cp.p, 0, cp.ry);
      hang('pelvis', cp.p, 'swing', 1.4, 0.3, 0.45, 1, () => {
        const o = onRing(HR, 0.84, 1.25, 0.04).p, fc = 0x6a6a52;
        const g = new THREE.CylinderGeometry(0.08, 0.08, 0.05, 12);
        k.to.push(part(g, fc, o[0], o[1], o[2], Math.PI / 2, 0, 0));
        k.to.push(part(new THREE.CylinderGeometry(0.084, 0.084, 0.014, 12, 1, true), darker(fc, 0.6), o[0], o[1], o[2], Math.PI / 2, 0, 0));
        k.L([[0.915, 0, 0.016, 0.016], [0.945, 0, 0.015, 0.015]], PAL.steel, o[0], o[2], 6, 'top');
        k.sweep([cp.p, [o[0] - 0.02, 0.93, o[2] + 0.01], [o[0] - 0.01, 0.92, o[2]]], [[0.004, 0.012]], PAL.leather, () => [0, 0, 1], 4);
      });
      // A work glove pushed into the right back pocket, its fingers hanging out.
      const gp = onRing(HR, 0.9, Math.PI + 0.42, 0.006);
      {
        const gc = 0x8a7a52;
        for (const dz of [-0.022, -0.007, 0.008, 0.022]) k.sweep([[gp.p[0] - 0.004, 0.9, gp.p[2] + dz], [gp.p[0] - 0.012, 0.83, gp.p[2] + dz * 1.2], [gp.p[0] - 0.01, 0.77 + Math.abs(dz) * 1.5, gp.p[2] + dz * 1.3]], [[0.008, 0.008], [0.007, 0.007]], dz > 0.015 ? darker(gc, 0.8) : gc, () => [-1, 0, 0], 4, 'top');
        k.sweep([[gp.p[0] - 0.002, 0.93, gp.p[2]], [gp.p[0] - 0.006, 0.9, gp.p[2]]], [[0.01, 0.036]], darker(gc, 0.75), () => [-1, 0, 0], 4);
      }
      // A spade slung on the back with the coil, its handle over the right shoulder, its D grip
      // standing over it, the blade down behind the left hip.
      k.to = F.pack;
      const sp0 = k.to.length, sx = back - 0.095;
      k.sweep([[sx, 0.86, 0.0], [sx, 1.3, 0.0], [sx, 1.62, 0.0]], [[0.014, 0.014]], PAL.wood, () => [-1, 0, 0], 5, 'none');
      k.sweep([[sx, 1.62, -0.03], [sx, 1.68, -0.03], [sx, 1.7, 0.0], [sx, 1.68, 0.03], [sx, 1.62, 0.03]], [[0.008, 0.008]], PAL.woodDark, () => [-1, 0, 0], 4);
      k.b(0.02, 0.02, 0.07, PAL.woodDark, sx, 1.69, 0);
      lump(sx, 0.62, 0.0, Math.PI, 0.02, 0.17, 0.25, PAL.steel, 6, 0.4, 0.7);
      k.b(0.03, 0.05, 0.04, PAL.steelDark, sx, 0.89, 0);
      turn(sp0, [sx, 1.2, 0], -0.3, 0, 0);
      k.to = F.hips;
      // A storm lantern hung from the belt behind the right hip (swinging): its wire guard
      // round the glass, the tank under it, the cap and the bail it hangs by.
      const lq = onRing(HR, 0.95, -1.95, 0.01);
      k.sweep([[lq.p[0], 0.99, lq.p[2]], [lq.p[0], 0.94, lq.p[2]]], [[0.004, 0.01]], PAL.leather, () => nrm(lq.ry), 4);
      hang('pelvis', [lq.p[0], 0.94, lq.p[2]], 'swing', 1.3, 0.3, 0.5, 1, () => {
        const o = onRing(HR, 0.8, -1.95, 0.085).p, lc = 0x4a5048;
        k.L([[0.7, 0, 0.05, 0.05], [0.73, 0, 0.052, 0.052], [0.745, 0, 0.04, 0.04]], lc, o[0], o[2], 8, 'both');
        k.W([[0.745, 0, 0.032, 0.032], [0.79, 0, 0.038, 0.038], [0.835, 0, 0.03, 0.03]], 0xa89a6a, { form: 1.6, seed: 103 }, o[0], o[2], 8, 'none');
        for (let j = 0; j < 4; j++) { const a = j * Q + 0.4; k.sweep([[o[0] + Math.cos(a) * 0.044, 0.745, o[2] + Math.sin(a) * 0.044], [o[0] + Math.cos(a) * 0.046, 0.79, o[2] + Math.sin(a) * 0.046], [o[0] + Math.cos(a) * 0.038, 0.835, o[2] + Math.sin(a) * 0.038]], [[0.003, 0.003]], lc, () => [Math.cos(a), 0, Math.sin(a)], 3); }
        k.L([[0.835, 0, 0.04, 0.04], [0.86, 0, 0.034, 0.034], [0.875, 0, 0.012, 0.012]], lc, o[0], o[2], 8, 'top');
        k.sweep([[o[0], 0.86, o[2] + 0.04], [o[0], 0.92, o[2] + 0.02], [lq.p[0], 0.94, lq.p[2]], [o[0], 0.92, o[2] - 0.02], [o[0], 0.86, o[2] - 0.04]], [[0.0025, 0.0025]], PAL.steel, () => [1, 0, 0], 3);
      });
      // Pliers and a pencil in the bib pocket.
      k.to = F.pack;
      const bp = fz(1.32, -0.03, 0.016);
      for (const dz of [-0.006, 0.006]) k.b(0.01, 0.08, 0.01, 0x9a2a1e, bp.p[0], 1.34, bp.p[2] + dz, 0, bp.ry, dz * 8);
      k.b(0.014, 0.03, 0.022, PAL.steel, bp.p[0], 1.395, bp.p[2], 0, bp.ry);
      k.b(0.01, 0.07, 0.01, 0xc8a83a, bp.p[0], 1.34, bp.p[2] + 0.05, 0, bp.ry, -0.1);
      break;
    }
    case 'ex-soldier': {
      // A drink tube from the pack over the right shoulder and down the strap to a bite valve.
      k.to = F.pack;
      k.sweep([[back - 0.06, 1.42, -0.08], [-0.05, 1.535, -0.112], [0.03, 1.53, -0.114], P(1.42, -0.1, 0.024), P(1.33, -0.1, 0.026)], [[0.008, 0.008]], 0x2a2c2a, tN, 4);
      k.b(0.02, 0.036, 0.02, 0x3a3e38, ...P(1.31, -0.1, 0.028));
      // A dump pouch rolled behind the left hip, bouncing on its belt loop.
      k.to = F.hips;
      const dp = onRing(HR, 0.95, 2.2, 0.01);
      hang('pelvis', dp.p, 'bounce', 2.2, 0.35, 0.03, 1, () => {
        const o = onRing(HR, 0.8, 2.2, 0.03);
        lump(o.p[0], 0.8, o.p[2], o.ry, 0.06, 0.13, 0.14, darker(oc, 0.82), 8, 0.6);
        k.L([[0.935, 0, 0.042, 0.07], [0.955, 0, 0.046, 0.074]], darker(oc, 0.6), o.p[0], o.p[2], 8, 'none');
        k.sweep([[o.p[0], 0.955, o.p[2]], [o.p[0] + 0.01, 0.9, o.p[2] + 0.06], [o.p[0] + 0.01, 0.87, o.p[2] + 0.07]], [[0.003, 0.003]], PAL.ink, () => [1, 0, 0], 3);
      });
      // A knife on the carrier's left front; a flag patch on the left sleeve is with the arm.
      k.to = F.pack;
      const kq = fz(1.3, 0.12, 0.05);
      lump(kq.p[0], 1.2, kq.p[2], kq.ry, 0.02, 0.036, 0.14, 0x2a2c28, 6, 0.5);
      k.b(0.022, 0.08, 0.026, PAL.ink, kq.p[0] + 0.002, 1.37, kq.p[2]);
      break;
    }
    case 'office worker': {
      // A jacket tied at the waist: its sleeves knotted at the front, its body hanging behind
      // (swinging); the shirt's tail out on the right.
      const jc = 0x3a3e46;
      k.to = F.hips;
      k.W(grow(HR, 0.016, 0.945, 0.995), jc, { form: 1.4, seed: 89 }, 0, 0, 12, 'none');
      k.ballAt(0.032, darker(jc, 0.85), onRing(HR, 0.97, 0.15, 0.032).p[0], 0.965, 0.03, 6, 4);
      hang('pelvis', [-0.08, 0.96, 0], 'swing', 1.1, 0.35, 0.3, 1, () => {
        k.W([[0.6, -0.012, 0.118, hw + 0.03], [0.72, -0.01, 0.114, hw + 0.026], [0.88, -0.006, 0.11, hw + 0.02], [0.955, -0.004, 0.108, hw + 0.018]], jc, { form: 1.2, hem: [0.6, 0.66, 0.15], seed: 90 }, 0, 0, 12, 'none', [0.28, 0.72]);
        k.L([[0.595, -0.012, 0.12, hw + 0.033], [0.612, -0.012, 0.12, hw + 0.033]], darker(jc, 0.65), 0, 0, 12, 'none', [0.28, 0.72]);
      });
      // Its sleeve ends hanging from the knot, stiff with the knot.
      for (const s of [1, -1]) k.sweep([onRing(HR, 0.96, 0.15 + s * 0.1, 0.04).p, [onRing(HR, 0.9, 0.2, 0.05).p[0], 0.88, 0.03 + s * 0.04], [onRing(HR, 0.84, 0.2, 0.05).p[0], 0.8, 0.03 + s * 0.05]], [[0.016, 0.024], [0.016, 0.028], [0.018, 0.03]], jc, () => [1, 0, 0], 5, 'top');
      k.W([[0.9, 0.004, 0.106, hw + 0.006], [0.94, 0.0, 0.106, hw + 0.004], [0.97, -0.004, 0.106, hw + 0.002]], shirt, { form: 1.3, seed: 91 }, 0, 0, 12, 'none', [0.62, 0.86]);
      break;
    }
  }

  // A tool's handle standing out of a pouch or pocket: a round grip from y0, h long, tipped tilt.
  const grip = (p: V3, h: number, r: number, col: number, tilt = 0, ry = 0) => {
    const i0 = k.to.length;
    k.L([[p[1], 0, r * 0.8, r * 0.8], [p[1] + h * 0.15, 0, r, r], [p[1] + h, 0, r * 0.9, r * 0.9]], col, p[0], p[2], 5, 'top');
    turn(i0, p, 0, ry, tilt);
  };
  // What hangs out of a back pocket: a pair of work gloves, their cuffs in the pocket and the
  // fingers flopping out.
  const gloves = (th: number, gc: number) => {
    const gp = onRing(HR, 0.9, th, 0.006);
    const o = nrm(gp.ry);
    hang('pelvis', gp.p, 'swing', 1.8, 0.3, 0.45, 1, () => {
      for (const [dz, dy] of [[-0.024, 0], [-0.008, -0.01], [0.008, -0.006], [0.024, 0.01]]) {
        const zz = gp.p[2] + dz * (Math.abs(o[0]) > 0.5 ? 1 : 0.3), xx = gp.p[0] + dz * (Math.abs(o[0]) > 0.5 ? 0 : 0.6);
        k.sweep([[xx, 0.9, zz], [xx + o[0] * 0.012, 0.83 + dy, zz + o[2] * 0.012], [xx + o[0] * 0.01, 0.77 + dy + Math.abs(dz), zz + o[2] * 0.01]], [[0.008, 0.008], [0.007, 0.007]], Math.abs(dz) > 0.02 ? darker(gc, 0.8) : gc, () => o, 4, 'top');
      }
      k.sweep([[gp.p[0], 0.935, gp.p[2]], [gp.p[0] + o[0] * 0.004, 0.9, gp.p[2] + o[2] * 0.004]], [[0.01, 0.036]], darker(gc, 0.75), () => o, 4);
    });
  };
  // A roll of tape on a carabiner at the belt.
  const tape = (th: number) => {
    const q = onRing(HR, 0.9, th, 0.03);
    biner([q.p[0], 0.955, q.p[2]], 0.02, Math.abs(Math.cos(q.ry)) > 0.7 ? 'z' : 'x');
    k.to.push(part(new THREE.TorusGeometry(0.036, 0.016, 5, 12), 0x8a8c86, q.p[0], 0.9, q.p[2], 0, q.ry + Math.PI / 2, 0));
  };
  // Handles standing out of the tool belt's left pouch: a screwdriver, a wrench, a chisel.
  if (A.belt === 'tools') {
    k.to = F.hips;
    const tq = onRing(HR, 0.99, 1.35, 0.044);
    grip([tq.p[0] + 0.012, 0.985, tq.p[2]], 0.08, 0.011, 0xa8321e, -0.15);
    grip([tq.p[0] - 0.014, 0.985, tq.p[2] - 0.01], 0.07, 0.01, PAL.wood, 0.2);
    k.b(0.008, 0.11, 0.024, PAL.steelLit, tq.p[0], 1.02, tq.p[2] + 0.018, 0, tq.ry, 0.1);
  }
  // The second layer of what each carries.
  switch (A.name) {
    case 'mechanic': {
      k.to = F.hips;
      gloves(Math.PI + 0.42, 0x8a7a52);
      tape(0.95);
      break;
    }
    case 'student': {
      k.to = F.pack;
      // Bungee cord laced over the front pocket, a flag patch on the lid.
      const fx = back - 0.27 - 0.038;
      const zz: V3[] = [[fx, 1.33, 0.12], [fx, 1.26, -0.12], [fx, 1.19, 0.12], [fx, 1.12, -0.12], [fx, 1.08, 0.1]];
      k.sweep(zz, [[0.004, 0.004]], 0x2a2a30, () => [-1, 0, 0], 3);
      for (const p of zz) k.b(0.01, 0.016, 0.016, PAL.ink, p[0] + 0.004, p[1], p[2]);
      k.f(0.07, 0.05, 0x6a2a2a, [back - 0.276, 1.44, 0.0], Math.PI, 0);
      k.f(0.07, 0.016, PAL.canvasLight, [back - 0.277, 1.44, 0.0], Math.PI, 0);
      // A bottle on a carabiner at the hip belt's left wing.
      k.to = F.hips;
      const bq = onRing(HR, 0.93, 1.9, 0.05);
      bottle(bq.p[0], 0.8, bq.p[2], 0.03, 0.13, 0x3a6a5a, PAL.ink);
      break;
    }
    case 'builder': {
      k.to = F.hips;
      gloves(Math.PI - 0.42, 0x8a7a50);
      // Ear defenders hung round the neck: the red cups on the chest each side of the throat,
      // the band behind.
      k.to = F.pack;
      for (const sd of [1, -1]) {
        k.to.push(part(new THREE.CylinderGeometry(0.036, 0.04, 0.03, 8), 0xa83a24, 0.15, 1.44, sd * 0.074, Math.PI / 2 + sd * 0.9, 0, 0));
      }
      k.sweep([[0.13, 1.47, 0.084], [0.03, 1.55, 0.086], [-0.065, 1.555, 0], [0.03, 1.55, -0.086], [0.13, 1.47, -0.084]], [[0.006, 0.012]], 0x2a2a2a, (p) => [p[0], 0.5, p[2]], 4);
      // A pencil behind the right ear.
      k.to = F.head;
      k.b(0.01, 0.01, 0.08, 0xc8a83a, -0.01, 1.68, -0.085, 0.3, 0, 0.6);
      break;
    }
    case 'nurse': {
      // A mask pulled down under the chin, its loops round the ears.
      k.to = F.pack;
      const mc = 0x8aa8b0;
      k.W([[1.48, 0.012, 0.085, 0.075], [1.52, 0.014, 0.08, 0.072], [1.56, 0.02, 0.062, 0.062]], mc, { form: 1.5, seed: 92 }, 0, 0, 10, 'none', [-0.22, 0.22]);
      k.to = F.head;
      for (const s of [1, -1]) k.sweep([[0.03, 1.56, s * 0.062], [-0.02, 1.6, s * 0.08], [-0.02, 1.66, s * 0.082]], [[0.003, 0.003]], darker(mc, 0.85), () => [0, 0, s], 3);
      // The scrub top hangs loose over the trousers to the hip: its skirt flaring a little, the
      // hem a darker band, a vent up each side.
      k.to = F.hips;
      const sk: Ring[] = [[0.86, -0.006, 0.108, hw + 0.012], [0.93, -0.004, 0.106, hw + 0.008], [1.0, 0.0, 0.104, hw * 0.97]];
      k.W(sk, shirt, { form: 1.3, spots: [[0.86, 0.95, 0, 1.2, 'fade']], seed: 99 }, 0, 0, 12, 'none');
      k.L(grow(sk, 0.002, 0.86, 0.875), darker(shirt, 0.7), 0, 0, 12, 'none');
      for (const sd of [1, -1]) { const v = onRing(sk, 0.895, sd * Q, 0.002); k.f(0.012, 0.07, darker(shirt, 0.5), v.p, v.ry); }
      folds(k, sk, 0, 0, [[0.92, 0.5, 0.4, 0.08], [0.92, -0.5, -0.4, 0.08], [0.9, Math.PI, 0.1, 0.09]], shirt);
      // Blue gloves pushed into the top's side pocket.
      const gq = onRing(sk, 0.92, -0.9, 0.01);
      for (const dz of [0, 0.014]) k.sweep([[gq.p[0], 0.94, gq.p[2] + dz], [gq.p[0] + 0.01, 0.89, gq.p[2] + dz], [gq.p[0] + 0.008, 0.85, gq.p[2] + dz]], [[0.006, 0.014], [0.006, 0.016], [0.004, 0.01]], 0x5a7aa8, () => nrm(gq.ry), 4, 'top');
      break;
    }
    case 'biker': {
      // Goggles hanging round the neck on their strap.
      k.to = F.pack;
      k.L([[1.47, 0.0, 0.1, 0.104], [1.485, 0.0, 0.1, 0.104]], 0x2a2622, 0, 0, 10, 'none', [-0.3, 0.3]);
      for (const z of [0.036, -0.036]) {
        const g0 = k.to.length;
        k.LX([[0.09, 1.45, 0.024, 0.026], [0.11, 1.45, 0.026, 0.028], [0.12, 1.45, 0.022, 0.024]], 0x3a3a36, z, 8, 'top');
        k.f(0.034, 0.03, 0x6a7a70, [0.1205, 1.45, z]);
        turn(g0, [0.09, 1.45, z], 0, 0, -0.5);
      }
      // The vest laced up each side, a fringe of leather along its hem at the back.
      for (const sd of [1, -1]) {
        const lp: V3[] = [];
        for (let j = 0; j <= 6; j++) { const y = 1.05 + j * 0.04, th = sd * (Q + (j % 2 ? 0.08 : -0.08)); const q = on(y, th, 0.018); lp.push(q.p); }
        k.sweep(lp, [[0.003, 0.003]], PAL.leather, (p) => [p[0], 0, p[2]], 3);
      }
      for (let j = 0; j < 10; j++) { const q = on(1.03, Math.PI + (j - 4.5) * 0.16, 0.016); k.f(0.012, 0.06, j % 2 ? oc : darker(oc, 0.75), [q.p[0], 1.0, q.p[2]], q.ry); }
      // Leather chaps' belt low on the hips, its buckle at the front.
      k.to = F.hips;
      k.L(grow(HR, 0.016, 0.9, 0.935), PAL.leatherDark, 0, 0, 12, 'none', [-0.4, 0.4]);
      k.b(0.014, 0.045, 0.05, PAL.steelLit, onRing(HR, 0.917, 0, 0.022).p[0], 0.917, 0);
      break;
    }
    case 'farmer': {
      // A sickle hooked through the belt behind, its blade curving over the left hip.
      k.to = F.hips;
      const sq = onRing(HR, 0.96, 2.5, 0.02);
      k.sweep([[sq.p[0], 0.8, sq.p[2]], [sq.p[0], 0.98, sq.p[2]]], [[0.014, 0.014]], PAL.wood, () => nrm(sq.ry), 5, 'both');
      const bl: V3[] = [];
      for (let j = 0; j <= 6; j++) { const a = j / 6 * Math.PI * 0.9; bl.push([sq.p[0] + Math.sin(a) * 0.012, 0.98 + Math.sin(a) * 0.1, sq.p[2] + (1 - Math.cos(a)) * 0.08]); }
      k.sweep(bl, [[0.004, 0.016], [0.004, 0.018], [0.004, 0.016], [0.004, 0.014], [0.003, 0.01], [0.002, 0.006], [0.001, 0.002]], PAL.steel, () => nrm(sq.ry), 4);
      break;
    }
    case 'ex-soldier': {
      // Goggles pushed up on top of the helmet: the lenses tipped skyward over the front.
      k.to = F.head;
      const g0 = k.to.length;
      for (const z of [0.04, -0.04]) {
        k.LX([[0.052, 1.872, 0.026, 0.028], [0.082, 1.872, 0.028, 0.03], [0.094, 1.872, 0.024, 0.026]], 0x2a2c28, z, 8, 'top');
        k.f(0.036, 0.034, 0x5a6a62, [0.0945, 1.872, z]);
      }
      turn(g0, [0.052, 1.872, 0], 0, 0, 1.25);
      break;
    }
    case 'office worker': {
      // Papers and a folder standing out of the satchel; pens in the shirt pocket.
      k.to = F.pack;
      for (const [dz, col] of [[0.06, 0x2a3a5a], [0.075, PAL.ink], [0.09, 0x8a2a1a]] as [number, number][]) {
        const q = fz(1.34, dz, 0.012);
        k.b(0.008, 0.07, 0.008, col, q.p[0], 1.36, q.p[2], 0, q.ry);
      }
      // A folded umbrella pushed through the satchel's strap across the back, its hooked
      // handle over the right shoulder: it marks the office worker out from every side.
      {
        const u0 = k.to.length, uc = 0x1e2228;
        k.W([[-0.36, 0, 0.004, 0.004], [-0.3, 0, 0.018, 0.018], [0.18, 0, 0.026, 0.026], [0.26, 0, 0.012, 0.012]], uc, { form: 1.4, seed: 96 }, 0, 0, 6, 'both');
        k.L([[0.04, 0, 0.03, 0.03], [0.07, 0, 0.03, 0.03]], 0x3a2a22, 0, 0, 6, 'none');
        k.sweep([[0, 0.26, 0], [0, 0.36, 0], [0.012, 0.4, 0], [0.04, 0.405, 0], [0.05, 0.38, 0]], [[0.011, 0.011]], 0x5a3a22, () => [0, 0, 1], 5, 'both');
        const R = new THREE.Matrix4().makeRotationX(-0.62).premultiply(new THREE.Matrix4().makeTranslation(back - 0.045, 1.24, -0.02));
        for (let q = u0; q < k.to.length; q++) k.to[q].geo.applyMatrix4(R);
      }
      // A phone in the right back pocket, keys on a carabiner at the front belt loop.
      k.to = F.hips;
      const pq = onRing(HR, 0.88, Math.PI + 0.42, 0.006);
      lump(pq.p[0], 0.84, pq.p[2], pq.ry, 0.012, 0.07, 0.12, 0x1e2024, 6, 0.6);
      const kq = onRing(HR, 0.99, 0.55, 0.012);
      biner([kq.p[0], 0.965, kq.p[2]], 0.02, 'z');
      k.to.push(part(new THREE.TorusGeometry(0.016, 0.003, 3, 10), PAL.steelLit, kq.p[0], 0.935, kq.p[2] + 0.004, 0, kq.ry + Math.PI / 2, 0));
      k.b(0.004, 0.045, 0.014, PAL.steel, kq.p[0], 0.91, kq.p[2] + 0.006, 0, kq.ry, 0.3);
      k.b(0.004, 0.04, 0.014, 0xa08a4a, kq.p[0] - 0.008, 0.912, kq.p[2], 0, kq.ry, -0.4);
      break;
    }
  }

  [lz, -lz].forEach((z, i) => {
    const s = Math.sign(z);
    const TH: Ring[] = [
      [0.46, 0.008, 0.064 * lt, 0.062 * lt],
      [0.53, 0.012, 0.07 * lt, 0.068 * lt],
      [0.66, 0.014, 0.08 * lt, 0.077 * lt],
      [0.8, 0.008, 0.09 * lt, 0.086 * lt],
      [0.92, -0.004, 0.096 * lt, 0.092 * lt],
      [0.99, -0.01, 0.075, 0.075],
    ];
    k.to = F.thigh[i];
    // Folds from the crotch, at the hip and behind and above the knee; grease wiped down the
    // front, the knee faded, dirt splashed up the shin side.
    k.W(TH, legs, {
      spots: [[0.88, 0.99, -s * Q, 0.6, 'shade'], [0.46, 0.6, 0, 0.8, 'fade'], [0.46, 0.56, 0.2 * s, 0.6, 'dirt'], [0.7, 0.9, Math.PI, 0.7, 'fade'], ...stain('thigh', i)],
      seed: 11 + i,
    }, 0, z, 10, 'none');
    folds(k, TH, 0, z, [[0.85, -s * 0.8, -s * 0.6, 0.1], [0.74, 0.1 * s, s * 0.35, 0.09], [0.53, Math.PI, 0.2, 0.1], [0.6, -0.25 * s, -s * 0.25, 0.08], [0.78, s * 1.2, -s * 0.4, 0.08],
      [0.58, Math.PI - 0.4 * s, 0.3 * s, 0.08]], legs);
    // The outer seam.
    const o = onRing(TH, 0.7, s * Math.PI / 2, 0.002);
    k.flat([[o.p[0], 0.9, z + o.p[2]], [o.p[0], 0.5, z + onRing(TH, 0.5, s * Math.PI / 2).p[2]]], 0.008, seam(legs), ax(z));
    if (i === 0 && rig) thighRig(TH, z);
    if (A.cargo && !(i === 0 && rig)) {
      // A cargo pocket on the outside of the thigh, bellowed, flapped and buttoned.
      const q = onRing(TH, 0.66, s * 1.35, 0.012);
      k.to.push(part(box(0.018, 0.11, 0.09), darker(legs, 0.9), q.p[0], q.p[1], z + q.p[2], 0, q.ry));
      const fl = onRing(TH, 0.72, s * 1.35, 0.024);
      k.to.push(part(box(0.008, 0.03, 0.095), darker(legs, 0.8), fl.p[0], fl.p[1], z + fl.p[2], 0, fl.ry));
      // The flap's worn pale top edge, its dark shadow under, its button.
      const fe = onRing(TH, 0.734, s * 1.35, 0.029), fd = onRing(TH, 0.703, s * 1.35, 0.029);
      k.f(0.095, 0.006, lighter(legs, 0.2), [fe.p[0], fe.p[1], z + fe.p[2]], fe.ry);
      k.f(0.095, 0.006, darker(legs, 0.45), [fd.p[0], fd.p[1] - 0.004, z + fd.p[2]], fd.ry);
      k.f(0.012, 0.012, lighter(legs, 0.3), [fd.p[0], fd.p[1] + 0.008, z + fd.p[2]], fd.ry);
    }
    if (overalls && i === 1) {
      const q = onRing(TH, 0.72, -1.3, 0.004);
      k.f(0.03, 0.14, darker(legs, 0.6), [q.p[0], q.p[1], z + q.p[2]], q.ry);
      k.b(0.006, 0.12, 0.016, PAL.steelLit, q.p[0] + 0.01, 0.8, z + q.p[2] - 0.012);
    }
    // The office worker's trousers pressed to a crease down the front.
    const crease = (rs: Ring[], y0: number, y1: number) => {
      const q = [y0, (y0 * 2 + y1) / 3, (y0 + y1 * 2) / 3, y1].map((y) => onRing(rs, y, 0.05 * s, 0.001));
      let j = 0;
      k.sweep(q.map(({ p }) => [p[0], p[1], z + p[2]] as V3), [[0.004, 0.005]], lighter(legs, 0.16), () => nrm(q[Math.min(j++, 3)].ry), 3);
    };
    if (A.name === 'office worker') crease(TH, 0.5, 0.92);

    k.to = F.shin[i];
    const lean = 0.012 * lt;
    const SH: Ring[] = tucked ? [
      [0.2, -0.004, 0.05, 0.048], [0.26, -0.006, 0.056, 0.054], [0.285, -0.008, 0.068, 0.065], [0.3, -0.01, 0.062, 0.058],
      [0.34, -0.016, 0.064 * lt, 0.06 * lt], [0.41, -0.006, 0.062 * lt, 0.06 * lt], [0.47, 0.004, 0.064 * lt, 0.062 * lt], [0.5, 0.004, 0.062, 0.06],
    ] : [
      [0.1, -0.002, 0.08, 0.077], [0.128, -0.004, 0.077, 0.074], [0.16, -0.002, 0.073, 0.07], [0.192, -0.006, 0.07, 0.067],
      [0.228, -0.008, 0.06, 0.057], [0.32, -0.016, 0.064 * lt, 0.06 * lt], [0.4, -0.006 - lean / 2, 0.06 * lt, 0.058 * lt],
      [0.44, 0.004, 0.066 * lt, 0.062 * lt], [0.47, 0.004, 0.062 * lt, 0.06 * lt], [0.5, 0.004, 0.064, 0.062],
    ];
    // Dirt rising from the hem, the folds where the trousers break over the boot and behind the
    // knee, the knee worn pale.
    const lo = SH[0][0], mud = A.name === 'student' ? 0.95 : 0.7;
    k.W(SH, legs, {
      spots: [[0.4, 0.5, 0, 0.8, 'fade'], [0.42, 0.5, -0.2 * s, 0.6, 'dirt'], ...stain('knee', i), ...(tucked ? [] : [[0.09, 0.12, 0, Math.PI, 'shade'] as Spot]), ...(A.name === 'student' ? [[0.3, 0.52, 0.1, 0.9, 'dirt'] as Spot] : [])],
      hem: [lo, lo + (A.name === 'student' ? 0.34 : 0.22), mud],
      seed: 21 + i,
    }, 0, z, 10, 'none');
    folds(k, SH, 0, z, [[0.445, Math.PI, -0.2, 0.1], ...(tucked
      ? [[0.33, -s * 0.4, s * 0.4, 0.08], [0.31, 0.4 * s, -s * 0.3, 0.08]] as Fold[]
      : [[0.2, 0.2 * s, s * 0.3, 0.09], [0.24, -s * 0.6, -s * 0.4, 0.08], [0.18, s * 1.2, 0.2, 0.07]] as Fold[])], legs);
    // The trousers' break bunched over the boot top, a ring standing off the leg.
    if (!tucked) k.W([[0.165, -0.003, 0.074, 0.071], [0.185, -0.006, 0.084, 0.081], [0.215, -0.008, 0.07, 0.067]], legs, { form: 1.5, hem: [0.165, 0.215, 0.4], seed: 27 + i }, 0, z, 10, 'none');
    // The knee, round so a bend shuts no gap.
    k.ballAt(0.064 * lt, legs, 0.008, J_KNEE, z, 8, 5);
    const ou = onRing(SH, 0.3, s * Math.PI / 2, 0.002);
    k.flat([[ou.p[0], 0.46, z + ou.p[2]], [ou.p[0], tucked ? 0.22 : 0.13, z + ou.p[2]]], 0.008, seam(legs), ax(z));
    // Wear: the biker's left knee patched pale with its stitched edge and the jeans' hem frayed
    // in tatters over the boot; a dark stain down the office worker's right shin.
    if (A.name === 'biker') {
      if (i === 0) {
        const q = onRing(SH, 0.455, 0.15, 0.004), r = onRing(SH, 0.455, 0.15, 0.005);
        k.f(0.078, 0.078, darker(legs, 0.6), [q.p[0], q.p[1], z + q.p[2]], q.ry, 0.15);
        k.f(0.066, 0.066, lighter(legs, 0.22), [r.p[0], r.p[1], z + r.p[2]], r.ry, 0.15);
      }
      for (const th of [-0.9, -0.3, 0.3, 0.9]) { const q = onRing(SH, 0.104, th + s * 0.1, 0.003); k.f(0.014, 0.02, darker(legs, 0.72), [q.p[0], 0.098, z + q.p[2]], q.ry); }
    }
    if (A.name === 'office worker' && i === 1) { const q = onRing(SH, 0.3, -0.25, 0.003); k.f(0.05, 0.09, darker(legs, 0.72), [q.p[0], q.p[1], z + q.p[2]], q.ry); }
    // Knee pads: a hard cap 3 cm proud, its top lit and its foot dark, on two straps round the
    // back of the leg; the builder wears one, on the left knee. A patch is sewn flat with its
    // seam standing; the hiker has one, on the right knee.
    const one = A.name === 'builder' ? 0 : A.name === 'student' ? 1 : -1;
    if (A.knees !== undefined && (one < 0 || one === i)) {
      const pad = A.knees, padded = A.name !== 'student' && A.name !== 'hunter';
      const KR: Ring[] = [[0.4, 0.004, 0.068 * lt, 0.066 * lt], [0.47, 0.012, 0.074 * lt, 0.07 * lt], [0.54, 0.012, 0.072 * lt, 0.07 * lt]];
      if (padded) {
        const cap: Ring[] = [[0.405, 0.006, 0.07 * lt, 0.068 * lt], [0.42, 0.02, 0.078 * lt, 0.074 * lt], [0.47, 0.03, 0.08 * lt, 0.076 * lt], [0.53, 0.026, 0.078 * lt, 0.074 * lt], [0.548, 0.012, 0.074 * lt, 0.07 * lt]];
        k.W(cap, pad, { form: 1.6, spots: [[0.44, 0.5, 0.3 * s, 0.3, 'wear']], seed: 91 + i }, 0, z, 8, 'none', [-0.19, 0.19]);
        for (const y of [0.43, 0.515]) k.L(grow(KR, 0.007, y, y + 0.024), darker(pad, 0.62), 0, z, 8, 'none', [0.17, 0.83]);
      } else {
        k.W(grow(KR, 0.006), pad, { form: 1.2, seed: 91 + i }, 0, z, 8, 'none', [-0.15, 0.15]);
        k.L(grow(KR, 0.008, 0.535, 0.545), darker(pad, 0.55), 0, z, 8, 'none', [-0.15, 0.15]);
        k.L(grow(KR, 0.008, 0.4, 0.41), darker(pad, 0.55), 0, z, 8, 'none', [-0.15, 0.15]);
      }
    }
    const sc = A.shoeColor, sole = A.sole;
    // The foot of a boot or shoe: the upper, a toe cap, the welt and the sole, each a loft
    // along the foot. A thick sole stands out round the upper, the heel a block of its own
    // under the back with the arch cut in between; the toe cap is round and high, its top a
    // lit plane.
    const foot = (ht: number, len: number, upper: number, cap: number | null, welt: number, wd = 1, soleH = 0.03) => {
      const t = len / 0.31, sh = soleH;
      k.LX([[-0.09 * t, 0.072 * ht + sh * 0.3, 0.05 * ht, 0.044 * wd], [-0.06 * t, 0.08 * ht + sh * 0.3, 0.064 * ht, 0.054 * wd], [0.0, 0.078 * ht + sh * 0.3, 0.07 * ht, 0.058 * wd],
        [0.07 * t, 0.06 * ht + sh * 0.3, 0.05 * ht, 0.06 * wd], [0.14 * t, 0.047 * ht + sh * 0.3, 0.036 * ht, 0.058 * wd], [0.19 * t, 0.042 + sh * 0.3, 0.026, 0.05 * wd], [0.215 * t, 0.04 + sh * 0.3, 0.014, 0.034 * wd]], upper, z, 8, cap === null ? 'both' : 'bottom');
      if (cap !== null) {
        k.LX([[0.11 * t, sh + 0.026, 0.032 + sh * 0.3, 0.064 * wd], [0.17 * t, sh + 0.022, 0.03 + sh * 0.25, 0.06 * wd],
          [0.215 * t, sh + 0.018, 0.02 + sh * 0.2, 0.046 * wd], [0.234 * t, sh + 0.014, 0.01, 0.026 * wd]], cap, z, 6, 'bottom');
        k.f(0.06 * wd, 0.04 * t, lighter(cap, 0.14), [0.165 * t, sh + 0.056 + sh * 0.25, z], 0, 1.2);
      }
      const prof = [[-0.104, 0.046], [-0.07, 0.06], [0.06, 0.064], [0.17, 0.06], [0.215, 0.046], [0.24, 0.022]].map(([x, r]) => [x * t, r]);
      const rw = (x: number) => {
        for (let j = 1; j < prof.length; j++) if (x <= prof[j][0]) { const [x0, r0] = prof[j - 1], [x1, r1] = prof[j]; return r0 + (r1 - r0) * Math.max(0, (x - x0) / (x1 - x0)); }
        return prof[prof.length - 1][1];
      };
      const outline = (x0: number, x1: number, y: number, h: number, d: number): [number, number, number, number][] =>
        [x0 * t, ...prof.map(([x]) => x).filter((x) => x > x0 * t && x < x1 * t), x1 * t].map((x) => [x, y, h, (rw(x) + d) * wd]);
      // The welt a line between the upper and the sole; the sole thick and dark, standing out
      // round the foot, the heel a block under the back with the arch cut out before it.
      k.LX(outline(-0.1, 0.236, sh + 0.004, 0.005, 0.006), welt, z, 6, 'top');
      k.LX(outline(0.0, 0.24, sh * 0.5, sh * 0.5, 0.008), darker(sole, 0.72), z, 6, 'both');
      k.LX(outline(-0.104, -0.03, sh * 0.5 + 0.002, sh * 0.5 + 0.002, 0.006), darker(sole, 0.62), z, 6, 'both');
    };
    switch (A.shoes) {
      case 'boot': {
        // A work boot: the shaft and its padded collar, pale laces crossing the tongue, a high
        // toe cap, the welt and a thick lugged sole with its heel.
        // The hiker's boots laced high, their tops folded down in a cuff.
        const tall = tucked, hike = A.name === 'student';
        const top = hike ? 0.3 : tall ? 0.26 : 0.17;
        const r0 = tall ? 0.064 : 0.06;
        const BS: Ring[] = [[0.05, -0.012, 0.062, 0.056], [0.12, -0.006, 0.058, 0.054], [top, -0.004, r0, r0 - 0.004]];
        k.W(BS, sc, { spots: [[0.05, 0.12, 0, Math.PI, 'dirt']], seed: 71 + i }, 0, z, 8, 'none');
        // The leather creased where the ankle bends.
        folds(k, BS, 0, z, [[0.105, 0.75, 0.35, 0.05], [0.105, -0.75, -0.35, 0.05], [0.14, Math.PI, 0.1, 0.06]], sc, 0.016);
        // The collar round the top: padded and darker, or the hiker's folded cuff, paler.
        const cuff = hike ? lighter(sc, 0.2) : darker(sc, 0.62);
        k.L([[top - (hike ? 0.05 : 0.026), -0.004, r0 + 0.008, r0 + 0.004], [top + 0.008, -0.004, r0 + 0.01, r0 + 0.006]], cuff, 0, z, 8, tall ? 'top' : 'none');
        if (hike) k.L([[top - 0.054, -0.004, r0 + 0.009, r0 + 0.005], [top - 0.046, -0.004, r0 + 0.009, r0 + 0.005]], darker(sc, 0.45), 0, z, 8, 'none');
        // The tongue down the instep and up the front, pale laces across it.
        const lx = (y: number) => 0.004 + 0.058 + (y - 0.12) / (top - 0.12) * (r0 - 0.058);
        const inst = (x: number) => (x < 0.072 ? 0.158 - x / 0.072 * 0.038 : 0.12 - (x - 0.072) / 0.072 * 0.027) + 0.004;
        const lp: [V3, V3][] = [0.1, 0.078].map((x): [V3, V3] => [[x, inst(x), 0], [0.45, 1, 0]]);
        for (let y = 0.142; y < top - 0.012; y += 0.04) lp.push([[lx(y) + 0.003, y, 0], [1, 0.15, 0]]);
        k.strip(lp.map(([p]) => [p[0], p[1], z] as V3), lp.map(([, n]) => n), 0.034, darker(sc, 0.62));
        const lace = blend(PAL.canvasLight, sc, 0.3);
        for (const [p, n] of lp) k.strip([[p[0], p[1], z - 0.024], [p[0] + n[0] * 0.003, p[1] + n[1] * 0.003, z], [p[0], p[1], z + 0.024]], [n, n, n], 0.011, lace);
        foot(1, 0.32, sc, lighter(sc, 0.1), blend(sole, PAL.canvasLight, 0.25), 1.12, 0.034);
        k.f(0.05, 0.03, dirt(sc, 0.5), [0.07, 0.08, z + 0.066], -Math.PI / 2 * s);
        break;
      }
      case 'sneaker': {
        // Trainers: a slate upper over a pale midsole and a dark tread, a pale toe and heel,
        // the collar padded dark, pale laces and a stripe down the side.
        const sc = blend(darker(A.shoeColor, 0.4), 0x343c4a, 0.7);
        k.L([[0.04, -0.01, 0.052, 0.046], [0.11, -0.006, 0.05, 0.046]], sc, 0, z, 8, 'none');
        k.L([[0.1, -0.006, 0.056, 0.052], [0.122, -0.006, 0.054, 0.05]], darker(sc, 0.6), 0, z, 8, 'top');
        foot(0.82, 0.3, sc, lighter(sc, 0.1), darker(A.shoeColor, 0.9), 1, 0.026);
        for (let j = 0; j < 3; j++) k.f(0.036, 0.01, darker(A.shoeColor, 0.9), [0.05 + j * 0.026, 0.104 - j * 0.011, z], 0, 0.6);
        k.f(0.1, 0.018, darker(A.shoeColor, 0.86), [0.04, 0.06, z + s * 0.062], -s * Math.PI / 2, -0.3 * s);
        break;
      }
      case 'shoe':
        k.L([[0.03, -0.01, 0.05, 0.044], [0.09, -0.006, 0.046, 0.042]], PAL.ink, 0, z, 8, 'none');
        foot(0.72, 0.28, sc, lighter(sc, 0.1), darker(sc, 0.8));
        k.flat([[0.06, 0.085, z - 0.02], [0.06, 0.085, z + 0.02]], 0.006, PAL.ink, uN);
        break;
      case 'wellie':
        k.L([[0.03, -0.01, 0.06, 0.054], [0.2, -0.006, 0.062, 0.058], [0.36, -0.004, 0.068, 0.064], [0.39, -0.004, 0.07, 0.066]], sc, 0, z, 8, 'top');
        k.L([[0.36, -0.004, 0.072, 0.068], [0.39, -0.004, 0.072, 0.068]], darker(sc, 0.7), 0, z, 8, 'none');
        foot(0.9, 0.3, sc, null, darker(sc, 0.8));
        k.f(0.06, 0.08, dirt(sc, 0.55), [0.06, 0.08, z], 0, 0);
        k.f(0.06, 0.06, dirt(sc, 0.5), [-0.02, 0.2, z + s * 0.062], -s * Math.PI / 2);
        folds(k, [[0.03, -0.01, 0.06, 0.054], [0.2, -0.006, 0.062, 0.058], [0.36, -0.004, 0.068, 0.064]], 0, z, [[0.13, 0.7, 0.3, 0.06], [0.13, -0.7, -0.3, 0.06], [0.16, Math.PI, 0.1, 0.06], [0.25, s * 1.2, 0.4, 0.06]], sc, 0.016);
        break;
    }
    if (A.name === 'office worker') {
      crease(SH, 0.13, 0.4);
      // Shin guards of magazines bound on with tape over the trousers.
      // Glossy covers in print colours, bound on with black tape.
      const mg = i ? 0x6a4a3a : 0x4a5a6a;
      k.W(grow(SH, 0.01, 0.22, 0.42), mg, { form: 1.5, spots: [[0.22, 0.32, 0.3 * s, 0.6, 'dirt']], seed: 105 + i }, 0, z, 8, 'none', [-0.16, 0.16]);
      const sq = onRing(SH, 0.33, 0.04 * s, 0.012);
      k.f(0.07, 0.05, i ? 0xa8902a : 0x9a3a2a, [sq.p[0], 0.33, z + sq.p[2]], sq.ry);
      for (const y of [0.24, 0.39]) k.L(grow(SH, 0.013, y, y + 0.02), 0x242426, 0, z, 8, 'none', [-0.16, 0.16]);
    }
    if (A.name === 'biker') {
      // Engineer boots' harness: a strap round the ankle with its buckle, a ring over the instep.
      k.L([[0.1, -0.006, 0.07, 0.066], [0.12, -0.006, 0.069, 0.065]], darker(A.shoeColor, 0.7), 0, z, 8, 'none');
      k.b(0.03, 0.026, 0.008, PAL.steelLit, -0.01, 0.11, z + s * 0.07);
      k.sweep([[0.05, 0.12, z - 0.05], [0.08, 0.135, z], [0.05, 0.12, z + 0.05]], [[0.004, 0.008]], PAL.steelLit, () => [0.5, 1, 0], 3);
    }
    if (A.shoes === 'sneaker') {
      // The trainers' tread band round the sole's edge, a heel tab, a mesh panel down the side.
      const sc = blend(darker(A.shoeColor, 0.4), 0x343c4a, 0.7);
      k.LX([[-0.07, 0.034, 0.012, 0.05], [0.06, 0.034, 0.012, 0.058], [0.17, 0.034, 0.012, 0.054], [0.2, 0.034, 0.01, 0.042]], lighter(A.shoeColor, 0.06), z, 8, 'none');
      k.b(0.012, 0.04, 0.024, darker(sc, 0.6), -0.078, 0.11, z);
      for (const sd of [1, -1]) k.f(0.07, 0.03, darker(sc, 0.8), [0.03, 0.075, z + sd * 0.055], -sd * Math.PI / 2, 0);
    }
  });

  // Arms: the shoulder and the sleeve with its seams and armband; from the elbow the forearm,
  // round at the elbow so a bend shuts no gap, bare or sleeved to a cuff; then the hand.
  [az, -az].forEach((z, i) => {
    const s = Math.sign(z);
    const UA: Ring[] = [
      [1.15, 0.0, 0.045 * lt, 0.043 * lt],
      [1.2, -0.004, 0.048 * lt, 0.045 * lt],
      [1.28, 0.002, 0.051 * lt, 0.047 * lt],
      [1.36, 0.0, 0.052 * lt * sb, 0.048 * lt * sb],
      [1.42, -0.004, 0.051 * lt * sb, 0.047 * lt * sb],
      [1.462, -0.008, 0.042 * lt * sb, 0.038 * lt * sb],
      [1.488, -0.01, 0.028, 0.025],
    ];
    const FA: Ring[] = [
      [0.925, 0.002, 0.036 * lt, 0.03 * lt],
      [0.97, 0.0, 0.04 * lt, 0.034 * lt],
      [1.06, -0.006, 0.05 * lt, 0.046 * lt],
      [1.13, -0.004, 0.048 * lt, 0.046 * lt],
      [1.17, -0.002, 0.045 * lt, 0.045 * lt],
    ];
    k.to = F.upper[i];
    const sl = A.sleeve;
    if (sl === 'short') {
      k.W(grow(UA, 0.006, 1.27), sleeveC, { spots: [[1.26, 1.38, s * Q, 1.0, 'fade']], seed: 31 + i }, 0, z, 10, 'top');
      k.L(grow(UA, 0.012, 1.27, 1.292), darker(sleeveC, 0.7), 0, z, 10, 'none');
      k.L(grow(UA, A.under === undefined ? 0 : 0.003, 1.12, 1.28), bare, 0, z, 8, 'none');
    } else if (sl === 'rolled') {
      // One sleeve rolled a turn higher than the other.
      const ro = i === 1 ? 0.035 : 0;
      k.W(grow(UA, 0.008, 1.24 + ro), sleeveC, { spots: [[1.26, 1.38, s * Q, 1.0, 'fade'], ...stain('elbow', i).map(([, , th, w, kd]): Spot => [1.26, 1.34, th, w, kd]), ...(A.name === 'mechanic' ? [[1.25, 1.36, s * 0.6, 0.7, 'grease'] as Spot] : [])], seed: 31 + i }, 0, z, 10, 'top');
      // The rolled cuff: thick, two turns, a darker fold between them.
      k.W(grow(UA, 0.018, 1.2 + ro, 1.25 + ro), lighter(sleeveC, 0.06), { form: 1.5, seed: 33 + i }, 0, z, 10, 'bottom');
      k.L(grow(UA, 0.02, 1.222 + ro, 1.23 + ro), darker(sleeveC, 0.62), 0, z, 10, 'none');
      k.L(grow(UA, 0, 1.12, 1.2 + ro), bare, 0, z, 8, 'none');
    } else {
      // Folds at the armpit and where the sleeve gathers above the elbow, the shoulder faded.
      k.W(grow(UA, 0.006 + (sb - 1) * 0.06, 1.12), sleeveC, {
        spots: [[1.26, 1.38, s * Q, 1.0, 'fade'], [1.15, 1.25, s * 1.2, 0.6, 'dirt']],
        seed: 31 + i,
      }, 0, z, 10, 'top');
    }
    // The sleeve's folds: pulled from the armpit, and gathered in the crook of the elbow.
    const SL = grow(UA, (sl === 'long' ? 0.006 + (sb - 1) * 0.06 : 0.008), sl === 'long' ? 1.12 : 1.27);
    folds(k, SL, 0, z, sl === 'long'
      ? [[1.37, -s * 0.5, s * 0.6, 0.08], [1.2, 0.3 * s, s * 0.35, 0.08], [1.22, Math.PI - 0.4 * s, 0.3, 0.07]]
      : sl === 'rolled' ? [[1.34, s * 0.3, s * 0.4, 0.07], [1.32, Math.PI - 0.3 * s, 0.3, 0.06]] : [[1.38, s * 0.4, s * 0.5, 0.06]], sleeveC);
    // A seam down the outside of the sleeve and the shoulder seam.
    const so = onRing(UA, 1.3, s * Math.PI / 2, 0.009);
    if (sl !== 'short') k.flat([[so.p[0], 1.45, z + so.p[2]], [so.p[0], sl === 'long' ? 1.17 : 1.25, z + so.p[2]]], 0.008, seam(sleeveC), ax(z));
    if (A.sleeveMark) {
      // The armband: a white patch high on the sleeve with a red cross.
      k.L(grow(UA, 0.009, 1.31, 1.39), PAL.medWhite, 0, z, 8, 'none');
      const r = onRing(UA, 1.35, s * Math.PI / 2 - s * 0.25, 0.0125);
      k.f(0.046, 0.016, PAL.medRed, [r.p[0], r.p[1], z + r.p[2]], r.ry); k.f(0.016, 0.046, PAL.medRed, [r.p[0], r.p[1], z + r.p[2]], r.ry);
    }
    if (A.stripe !== undefined) k.L(grow(UA, 0.011, 1.24, 1.265), A.stripe, 0, z, 10, 'none');
    if (jacket) {
      const q = onRing(UA, 1.28, -s * 0.6, 0.01);
      k.f(0.05, 0.06, lighter(sleeveC, 0.1), [q.p[0], q.p[1], z + q.p[2]], q.ry);
    }
    if (A.name === 'mechanic' && i === 0) {
      // A rust-red smear wiped on the sleeve.
      const q = onRing(grow(UA, 0.008), 1.36, s * 1.1, 0.003);
      k.f(0.045, 0.03, blend(sleeveC, 0x6a2418, 0.6), [q.p[0], q.p[1], z + q.p[2]], q.ry, 0.4);
    }
    // On the arm: the soldier's sleeve pockets with a patch on the flap; the office worker's
    // sleeve garters.
    const out = (y: number, d: number, th = s * Q) => { const q = onRing(UA, y, th, d); return { p: [q.p[0], y, z + q.p[2]] as V3, ry: q.ry }; };
    if (A.name === 'ex-soldier') {
      const pc = darker(sleeveC, 0.88), q = out(1.3, 0.018), fq = out(1.3, 0.024);
      lump(q.p[0], 1.29, q.p[2], q.ry, 0.02, 0.07, 0.1, pc, 6, 0.5);
      lump(fq.p[0], 1.37, fq.p[2], fq.ry, 0.024, 0.074, 0.03, darker(pc, 0.75), 6, 0.5, 0.9);
      const pq = out(1.34, 0.031);
      k.f(0.05, 0.034, i === 0 ? 0x5a6a4a : 0x3a3a30, pq.p, pq.ry);
    }
    if (A.name === 'office worker') {
      k.L(grow(UA, 0.012, 1.31, 1.326), 0x2a2622, 0, z, 10, 'none');
      const q = out(1.318, 0.014);
      k.f(0.02, 0.02, PAL.steelLit, q.p, q.ry);
    }

    k.to = F.fore[i];
    k.ballAt((sl === 'long' ? 0.052 : 0.047) * lt, sl === 'long' ? sleeveC : bare, 0.0, J_ELBOW, z, 6, 4);
    if (sl === 'long') {
      // The sleeve hangs loose over the forearm, baggier towards the cuff that gathers it.
      const FS = grow(FA, 0.009, 0.962).map(([y, x, rx, rz]): Ring => {
        const t = Math.max(0, Math.min(1, (1.12 - y) / 0.15));
        return [y, x - 0.003 * t, rx + 0.006 * t, rz + 0.005 * t];
      });
      k.W(FS, sleeveC, {
        spots: [[1.08, 1.18, s * 1.3, 0.8, 'fade'], [0.962, 1.0, 0, Math.PI, 'dirt'], ...stain('elbow', i)],
        seed: 41 + i,
      }, 0, z, 10, 'none');
      folds(k, FS, 0, z, [[1.12, 0.2 * s, -s * 0.4, 0.07], [1.02, s * 0.9, s * 0.5, 0.07]], sleeveC, 0.016);
      // The elbow worn: a patch over its point, a value down, its stitched edge lit.
      if (A.name !== 'ex-soldier') {
        const e = onRing(FS, 1.12, Math.PI, 0.003);
        k.f(0.05, 0.07, darker(sleeveC, 0.74), [e.p[0], e.p[1], z + e.p[2]], e.ry);
        k.f(0.05, 0.008, lighter(sleeveC, 0.2), [e.p[0] - 0.001, e.p[1] + 0.035, z + e.p[2]], e.ry);
      }
      // The cuff, buttoned: a band gathering the sleeve in, its lit top edge and its button.
      // Proud of the loose sleeve over it (which stands 1.5 cm off the arm there), a value down.
      k.L(grow(FA, 0.02, 0.918, 0.968), darker(sleeveC, 0.68), 0, z, 8, 'none');
      k.L(grow(FA, 0.021, 0.962, 0.968), lighter(sleeveC, 0.16), 0, z, 8, 'none');
      const b = onRing(grow(FA, 0.02), 0.94, -s * 1.2, 0.002);
      k.f(0.014, 0.014, lighter(sleeveC, 0.35), [b.p[0], b.p[1], z + b.p[2]], b.ry);
      if (A.stripe !== undefined) k.L(grow(FA, 0.012, 1.01, 1.03), A.stripe, 0, z, 10, 'none');
    } else {
      if (A.under !== undefined) {
        // A thermal undershirt's sleeve to the wrist, its cuff a shade darker (flush: the
        // gun's grip lies on the wrist).
        k.W(FA, bare, { spots: [[1.05, 1.17, s * 1.3, 0.8, 'fade'], [0.925, 0.975, 0, Math.PI, 'shade']], seed: 43 + i }, 0, z, 8, 'none');
        const cr = onRing(FA, 1.15, 0, 0.001);
        k.f(0.03, 0.012, darker(bare, 0.55), [cr.p[0], cr.p[1], z + cr.p[2]], cr.ry);
      } else {
        k.L(FA, skin, 0, z, 8, 'none');
        // The elbow's break: the crook's shade in front, the point lit behind.
        const cr = onRing(FA, 1.15, 0, 0.001), pt = onRing(FA, 1.14, Math.PI, 0.001);
        k.f(0.03, 0.012, darker(skin, 0.6), [cr.p[0], cr.p[1], z + cr.p[2]], cr.ry);
        k.f(0.03, 0.03, lighter(skin, 0.16), [pt.p[0], pt.p[1], z + pt.p[2]], pt.ry);
        // A vein's shade along the forearm.
        const q = onRing(FA, 1.02, -s * 0.9, 0.001);
        k.f(0.012, 0.08, darker(skin, 0.86), [q.p[0], q.p[1], z + q.p[2]], q.ry);
      }
      // The arm's third value: a pale bandage wound round one forearm (the ex-soldier's
      // left, the farmer's right), or a rag knotted round the mechanic's left.
      const wrap = (A.name === 'ex-soldier' && i === 0) || (A.name === 'farmer' && i === 1) ? PAL.medWhite : A.name === 'mechanic' && i === 0 ? 0x8a3a2a : -1;
      if (wrap >= 0) {
        const wc = wrap === PAL.medWhite ? darker(blend(wrap, PAL.mud, 0.25), 0.9) : wrap;
        k.W(grow(FA, wrap === PAL.medWhite ? 0.006 : 0.003, 1.0, 1.08), wc, { form: 1.2, spots: [[1.0, 1.04, s * 0.5, 0.6, 'dirt']], seed: 45 + i }, 0, z, 8, 'none');
        k.L(grow(FA, wrap === PAL.medWhite ? 0.009 : 0.005, 1.035, 1.05), darker(wc, 0.72), 0, z, 8, 'none');
        if (wrap !== PAL.medWhite) k.sweep([onRing(FA, 1.04, -s * 1.4, 0.01).p.map((v, j) => v + (j === 2 ? z : 0)) as V3, onRing(FA, 1.0, -s * 1.7, 0.02).p.map((v, j) => v + (j === 2 ? z : 0)) as V3], [[0.004, 0.012]], wc, () => [0, 0, s], 4);
      }
    }
    // The soldier's elbow pads over the back of the elbow; the office worker's forearms bound
    // in magazines and tape against bites.
    if (A.name === 'ex-soldier') {
      k.W([[1.09, -0.006, 0.05, 0.05], [1.14, -0.012, 0.06, 0.058], [1.2, -0.01, 0.06, 0.058], [1.23, -0.004, 0.048, 0.048]], darker(PAL.oliveDark, 0.9), { form: 1.8, seed: 95 + i }, 0, z, 8, 'none', [0.3, 0.7]);
      k.L(grow(FA, 0.008, 1.1, 1.118), PAL.ink, 0, z, 8, 'none');
    }
    if (A.name === 'office worker') {
      const mg = i ? 0x4a5a6a : 0x6a4a3a;
      k.W(grow(FA, 0.008, 1.0, 1.14), mg, { form: 1.5, spots: [[1.02, 1.14, s * 1.2, 0.8, 'fade'], [1.0, 1.06, -s * 0.6, 0.5, 'grease']], seed: 97 + i }, 0, z, 8, 'none');
      for (const y of [1.005, 1.115]) k.L(grow(FA, 0.011, y, y + 0.018), 0x242426, 0, z, 8, 'none');
      const q = onRing(FA, 1.06, s * Q, 0.01);
      k.f(0.04, 0.05, i ? 0x9a3a2a : 0xa8902a, [q.p[0], 1.06, z + q.p[2]], q.ry);
    }

    // The crook of the elbow: a dark crease across its inside where a sleeve bunches.
    if (sl === 'long') { const q = onRing(grow(FA, 0.018), 1.13, s * 0.2, 0.002); k.f(0.05, 0.016, darker(sleeveC, 0.5), [q.p[0], 1.13, z + q.p[2]], q.ry, s * 0.3); }
    // One thing on a forearm that tells the archetype: the paramedic's tourniquet, the
    // hunter's leather bracer, the hiker's reflective band, the builder's and the nurse's
    // watch and tape, the biker's studded wristband. Thin, so a grip on the gun clears it.
    const fo = (y: number, d: number, th = s * Q) => { const q = onRing(FA, y, th, d); return { p: [q.p[0], y, z + q.p[2]] as V3, ry: q.ry }; };
    if (A.name === 'paramedic' && i === 0) {
      k.L(grow(FA, 0.024, 1.045, 1.07), 0x1e1e20, 0, z, 8, 'none');
      const q = fo(1.057, 0.027); k.f(0.03, 0.04, 0xa83024, q.p, q.ry);
    }
    if (A.name === 'hunter' && i === 0) {
      k.W(grow(FA, 0.025, 1.0, 1.11), PAL.leather, { form: 1.6, seed: 101 }, 0, z, 8, 'none', s > 0 ? [0.02, 0.48] : [0.52, 0.98]);
      for (const y of [1.02, 1.08]) k.L(grow(FA, 0.028, y, y + 0.012), PAL.leatherDark, 0, z, 8, 'none', s > 0 ? [0.02, 0.48] : [0.52, 0.98]);
    }
    if (A.name === 'student' && i === 0) k.L(grow(FA, 0.024, 1.06, 1.085), 0xc8c040, 0, z, 8, 'none');
    if ((A.name === 'builder' || A.name === 'nurse') && i === 0) {
      // A strip of tape on the outside of the arm, written on.
      const q = fo(1.05, 0.0035 + (A.under !== undefined ? 0 : 0));
      k.f(0.03, 0.08, A.name === 'nurse' ? PAL.medWhite : 0xb0a888, q.p, q.ry);
      const m = fo(1.05, 0.0045); k.f(0.006, 0.05, PAL.ink, m.p, m.ry);
    }
    if (A.name === 'biker' && i === 1) {
      k.L(grow(FA, 0.022, 1.05, 1.1), 0x1e1c1a, 0, z, 8, 'none');
      for (const t of [-0.5, 0, 0.5]) { const q = fo(1.075, 0.026, s * Q + t); k.f(0.012, 0.012, PAL.steelLit, q.p, q.ry); }
    }

    // The hand is its own piece on the wrist (heroHands.ts).
  });

  // The neck and the head: skull and jaw, ears, a brow over the eyes, a nose, a mouth; the
  // beard and glasses.
  k.to = F.head;
  k.L([[1.45, -0.008, 0.05, 0.052], [1.53, -0.004, 0.048, 0.05], [1.59, -0.01, 0.05, 0.052]], darker(skin, 0.74), 0, 0, 8, 'none');
  const jaw = masc ? 1 : fem ? 0.9 : 0.95;
  const HD: Ring[] = [
    [1.555, 0.04, 0.036 * jaw, 0.034 * jaw],
    [1.585, 0.02, 0.07, 0.058 * jaw],
    [1.625, 0.0, 0.092, 0.071],
    [1.68, -0.008, 0.099, 0.077],
    [1.735, -0.013, 0.101, 0.079],
    [1.772, -0.018, 0.09, 0.07],
    [1.798, -0.024, 0.062, 0.05],
    [1.81, -0.03, 0.026, 0.02],
  ];
  // The face lit on the cheeks and brow, the jaw and the sides in shade. Under a brim the
  // forehead is a band of shade and the lower face catches the light off the ground, so it
  // still reads in the brim's shadow.
  const brimmed = L.style !== 'headwrap' && (A.hat === 'cap' || A.hat === 'hardhat' || A.hat === 'straw' || A.hat === 'helmet');
  k.W(HD, skin, {
    spots: brimmed
      ? [[1.5, 1.548, 0, Math.PI, 'shade'], [1.6, 1.7, 1.4, 0.5, 'shade'], [1.6, 1.7, -1.4, 0.5, 'shade'],
        [1.58, 1.7, 0, 1.0, 'bright']]
      : [[1.5, 1.548, 0, Math.PI, 'shade'], [1.6, 1.7, 1.4, 0.5, 'shade'], [1.6, 1.7, -1.4, 0.5, 'shade'],
        [1.62, 1.68, 0.55, 0.3, 'lit'], [1.62, 1.68, -0.55, 0.3, 'lit'], [1.7, 1.76, 0, 0.7, 'lit'],
        [1.6, 1.7, 2.1, 0.5, 'shade'], [1.6, 1.7, -2.1, 0.5, 'shade']],
    form: 0.5, seed: 61,
  }, 0, 0, 10, 'top');
  const hp = (y: number, th: number, d = 0.002) => onRing(HD, y, th, d);
  // The face's three planes, as the picture paints them: the brow a wedge overhanging the eyes
  // (its top lit, its underside a dark band over the sockets), the cheekbones a lit shelf under
  // them, and the jaw a wedge from under the ear to the chin, its side turned into shade; a
  // chin standing forward of it.
  // A ring of the head at y, its front moved out dx and grown d (sides dz).
  const hr = (y: number, dx: number, d: number, dz = d * 0.5): Ring => { const r = ringAt(HD, y); return [y, r[1] + dx, r[2] + d, r[3] + dz]; };
  k.W([hr(1.684, 0, 0.001), hr(1.69, 0.013, 0.005), hr(1.705, 0.01, 0.005), hr(1.728, 0, 0.001)], lighter(skin, 0.4), { form: 1.6, seed: 62 }, 0, 0, 8, 'none', [-0.17, 0.17]);
  for (const sd of [1, -1]) {
    k.W([hr(1.628, 0, 0.001), hr(1.636, 0.007, 0.004), hr(1.652, 0.005, 0.004), hr(1.664, 0, 0.001)], lighter(skin, 0.26), { form: 1.4, seed: 64 }, 0, 0, 4, 'none', sd > 0 ? [0.07, 0.2] : [-0.2, -0.07]);
    k.W([hr(1.565, 0, 0.004, 0.005), hr(1.59, 0, 0.005, 0.007), hr(1.615, 0, 0.003, 0.005)], darker(skin, 0.86), { form: 1.2, seed: 67 }, 0, 0, 4, 'none', sd > 0 ? [0.12, 0.26] : [-0.26, -0.12]);
  }
  const cx = (y: number) => ringAt(HD, y)[1] + ringAt(HD, y)[2] - 0.007;
  k.W([[1.548, cx(1.556), 0.004, 0.018], [1.556, cx(1.556), 0.011, 0.023], [1.578, cx(1.572), 0.011, 0.023], [1.59, cx(1.585), 0.003, 0.018]], lighter(skin, 0.14), { form: 1.4, seed: 68 }, 0, 0, 6, 'none');
  const nx = hp(1.66, 0).p[0];
  k.to.push(part(loft([[1.62, 0.012, 0.022, 0.02], [1.64, 0.016, 0.024, 0.018], [1.69, 0.0, 0.013, 0.012]], 6, 'none'), lighter(skin, 0.36), nx - 0.004, 0, 0));
  // The nose's tip catching the light, the shade under it.
  k.f(0.02, 0.014, lighter(skin, 0.5), [nx + 0.0375, 1.64, 0], 0, 0.3);
  k.f(0.038, 0.012, darker(skin, 0.42), [nx + 0.008, 1.619, 0], 0, Math.PI / 2 - 0.5);
  // The nose's shade down its side away from the sun.
  const ns = hp(1.65, -0.16, 0.004);
  k.f(0.014, 0.04, darker(skin, 0.68), ns.p, ns.ry);
  // Jaw shade under the cheek, and the ears with their dark hollow.
  for (const sd of [1, -1]) {
    const e = hp(1.66, sd * Math.PI / 2, 0.006);
    // The ear warm and lit, standing off a shadow it casts on the head, its hollow dark.
    k.to.push(part(loft([[1.632, 0, 0.018, 0.01], [1.665, -0.004, 0.026, 0.012], [1.698, -0.006, 0.02, 0.01]], 6, 'both'), lighter(blend(skin, 0xa04a34, 0.14), 0.06), e.p[0] - 0.014, 0, e.p[2]));
    k.f(0.014, 0.028, darker(skin, 0.5), [e.p[0] - 0.016, 1.665, e.p[2] + sd * 0.012], sd * Math.PI / 2 * -1);
    const eb = hp(1.66, sd * 1.95, 0.002);
    k.f(0.026, 0.06, darker(skin, 0.68), eb.p, eb.ry);
    // The jaw's shade from under the ear to the chin, and a sideburn before the ear.
    const j = hp(1.6, sd * 1.05, 0.001);
    k.f(0.05, 0.04, darker(skin, 0.88), j.p, j.ry);
    if (L.style !== 'bald') { const q = hp(1.672, sd * 1.25, 0.003); k.f(0.018, 0.05, blend(hair, skin, L.style === 'buzz' || L.style === 'mohawk' || L.style === 'sidecut' || L.style === 'cornrows' ? 0.4 : 0.15), q.p, q.ry); }
  }
  const face: Part[] = [];
  k.to = face;
  // The eyes: a shadowed socket under the brow, the white and the iris, a brow line of hair
  // over each; a mouth with its lower lip.
  const browC = blend(darker(hair, 0.8), darker(skin, 0.35), 0.2);
  // Read at game zoom as a dark band with two pale points in it: the sockets a deep shade
  // across both eyes under the brow, the whites wide and warm, the iris to the inside, and the
  // brow a thick bar of hair. Brimmed faces get the whites a step brighter (the brim's shade).
  const white = brimmed ? 0xd4c8ae : 0xc6ba9e;
  k.W([hr(1.66, 0, 0.0015), hr(1.672, 0.002, 0.003), hr(1.69, 0.004, 0.003)], darker(skin, 0.42), { seed: 69 }, 0, 0, 8, 'none', [-0.16, 0.16]);
  for (const sd of [1, -1]) {
    const ew = hp(1.673, sd * 0.43, 0.006);
    k.f(0.03, 0.016, white, ew.p, ew.ry);
    const ir = hp(1.673, sd * 0.36, 0.007);
    k.f(0.012, 0.012, 0x18140e, ir.p, ir.ry);
    const br = hp(1.698, sd * 0.4, 0.016);
    k.f(0.054, 0.016, browC, br.p, br.ry, sd * 0.12);
    // The upper lid's dark line over the white.
    const ld = hp(1.68, sd * 0.42, 0.0075);
    k.f(0.03, 0.005, darker(skin, 0.3), ld.p, ld.ry);
    // The lit shelf of the cheekbone under the eye.
    const ck = hp(1.652, sd * 0.5, 0.008);
    k.f(0.036, 0.014, lighter(skin, 0.32), ck.p, ck.ry);
  }
  const mo = hp(1.6, 0, 0.003);
  // The mouth a dark line, the upper lip lit over it, the lower lip lit under it.
  k.f(0.056, 0.013, darker(skin, 0.26), mo.p);
  k.f(0.044, 0.007, lighter(skin, 0.2), [mo.p[0] + 0.001, mo.p[1] + 0.01, 0]);
  k.f(0.038, 0.01, lighter(skin, 0.3), [mo.p[0] - 0.002, mo.p[1] - 0.011, 0]);
  // What the years and the work have left on the face: lines across the brow and from the
  // nose to the mouth for the older ones, bags under the paramedic's and the nurse's eyes,
  // the soldier's scar through the left brow, sun-reddened cheeks for those outdoors.
  const old = A.name === 'farmer' || A.name === 'mechanic' || A.name === 'biker' || A.name === 'hunter';
  if (old) {
    for (const y of [1.712, 1.722]) { const q = hp(y, 0, 0.0055); k.f(0.07, aged ? 0.006 : 0.004, darker(skin, aged ? 0.45 : 0.55), q.p, q.ry); }
    for (const sd of [1, -1]) { const q = hp(1.615, sd * 0.24, 0.005); k.f(aged ? 0.008 : 0.006, 0.036, darker(skin, aged ? 0.42 : 0.5), q.p, q.ry, -sd * 0.4); }
  }
  if (A.name === 'paramedic' || A.name === 'nurse') for (const sd of [1, -1]) { const q = hp(1.662, sd * 0.42, 0.007); k.f(0.026, 0.007, darker(skin, 0.6), q.p, q.ry); }
  if (A.name === 'ex-soldier') { const q = hp(1.69, 0.45, 0.018); k.f(0.006, 0.05, lighter(skin, 0.3), q.p, q.ry, 0.3); }
  if (A.name === 'farmer' || A.name === 'builder' || A.name === 'hunter') for (const sd of [1, -1]) { const q = hp(1.64, sd * 0.62, 0.006); k.f(0.03, 0.022, blend(skin, 0xa04a34, 0.22), q.p, q.ry); }
  k.to = F.head;
  // Stubble over the jaw and the lip, a full beard, or a moustache.
  const stub = blend(skin, hair, 0.42);
  const BJ: Ring[] = [[1.552, 0.04, 0.04, 0.038], [1.585, 0.02, 0.074, 0.062], [1.625, 0.0, 0.095, 0.074], [1.65, -0.004, 0.097, 0.076]];
  // Stubble on the rough-living men who have no beard.
  // The biker always wears a full beard gone grey: a pale mass under the dark bandana.
  const beard = A.name === 'biker' ? 2 : L.beard;
  const bhair = A.name === 'biker' ? blend(hair, 0xb4b0a4, 0.85) : hair;
  if (beard === 0 && masc && A.name !== 'office worker' && A.name !== 'nurse' && A.name !== 'student') {
    k.L(grow(BJ, 0.0015, 1.55, 1.63), blend(skin, hair, 0.16), 0, 0, 8, 'bottom', [-0.3, 0.3]);
  }
  if (beard === 1) { k.L(grow(BJ, 0.002, 1.55, 1.64), stub, 0, 0, 10, 'bottom', [-0.32, 0.32]); k.f(0.04, 0.008, stub, [mo.p[0] + 0.002, 1.612, 0]); }
  if (beard === 2) {
    const bh = blend(bhair, skin, 0.3);
    k.L(grow(BJ, 0.007, 1.545, 1.628), bh, 0, 0, 10, 'bottom', [-0.3, 0.3]);
    k.L([[1.535, 0.045, 0.03, 0.03], [1.56, 0.045, 0.04, 0.042]], bh, 0, 0, 6, 'bottom');
    k.f(0.06, 0.016, bhair, [mo.p[0] + 0.006, 1.612, 0]);
    k.f(0.03, 0.006, darker(skin, 0.4), [mo.p[0] + 0.012, 1.6, 0]);
  }
  if (beard === 3) { k.f(0.06, 0.016, hair, [mo.p[0] + 0.004, 1.613, 0]); for (const sd of [1, -1]) k.f(0.012, 0.03, hair, [mo.p[0] + 0.002, 1.6, sd * 0.028]); }
  if (L.glasses) {
    for (const sd of [1, -1]) {
      const g = hp(1.675, sd * 0.4, 0.012);
      k.flat([[g.p[0], 1.684, g.p[2] - 0.02], [g.p[0], 1.684, g.p[2] + 0.02], [g.p[0], 1.666, g.p[2] + 0.02], [g.p[0], 1.666, g.p[2] - 0.02], [g.p[0], 1.684, g.p[2] - 0.02]], 0.006, 0x2a2622, dN);
      k.flat([[g.p[0], 1.682, sd * 0.077], [-0.06, 1.68, sd * 0.083]], 0.006, 0x2a2622, dN);
    }
  }

  // Hair, and over it the archetype's hat; under a hat only the back and sides show.
  const hat = L.style === 'headwrap' ? 'none' : A.hat;
  const hc = hat === 'scrubcap' ? 0x8ea8a2 : A.hatColor === PAL.capOrange ? blend(darker(A.hatColor, 0.84), PAL.mud, 0.14) : A.hatColor;
  const crown = hat === 'none';
  const buzzC = blend(hair, skin, 0.35);
  const hl = lighter(hair, 0.12), hd = darker(hair, 0.7);
  // The crown of the hair from the hairline up, and its back and sides down to the nape.
  const top = (d: number, col = hair, line = 1.745) => {
    if (!crown) return;
    k.W(grow(HD, d, line), col, { spots: [[line, 1.79, Math.PI, 1.3, 'shade'], [line, 1.78, Q, 0.5, 'shade'], [line, 1.78, -Q, 0.5, 'shade']], form: 1.4, seed: 63 }, 0, 0, 10, 'top');
    // The hairline a darker edge over the forehead, so hair and skin part.
    k.L(grow(HD, d + 0.0015, line, line + 0.012), darker(col, 0.6), 0, 0, 10, 'none', [-0.2, 0.2]);
  };
  const backHair = (d: number, low: number, col = hair) => k.L(grow(HD, d, low, crown ? 1.75 : 1.72), darker(col, 0.8), 0, 0, 10, 'none', crown ? [0.2, 0.8] : [0.25, 0.75]);
  // A clump of hair lying on the head grown by d: a ridged wedge from its root through the
  // points [y, angle] to a tip, w wide and t thick at the root, lit or dark by col.
  const lock = (pts: [number, number][], w: number, t: number, col: number, d: number) => {
    const R = grow(HD, d), n = pts.length;
    const P3 = pts.map(([y, th], i) => onRing(R, y, th, t * (i === n - 1 ? 0.15 : 0.55)).p);
    k.sweep(P3, pts.map((_, i): [number, number] => { const u = i / (n - 1); return [t * (1 - u * 0.75), w / 2 * (1 - u * 0.8)]; }), col, dN, 3);
  };
  // Clumps instead of strands: locks combed back over the crown and down the back, one over
  // each temple and, with a fringe, two or three falling on the brow; they break the skull's
  // outline and throw the brow its shadow. Under a hat, tufts at the nape and the temples.
  const strands = (d: number, n = 5, fr = 0) => {
    if (!crown) { tufts(d); return; }
    for (let j = 0; j < n; j++) {
      const u = (j - (n - 1) / 2) / Math.max(1, n - 1), th = Math.PI + u * 1.7;
      lock([[1.815, u * 0.6], [1.79, th - u * 0.2], [1.74, th], [1.68, th + u * 0.1]], 0.05, 0.016 + d * 0.3, j % 2 ? hl : hd, d);
    }
    for (const sd of [1, -1]) lock([[1.79, sd * 0.9], [1.745, sd * 1.25], [1.69, sd * 1.4]], 0.045, 0.014, sd > 0 ? hl : hair, d);
    for (let j = 0; j < fr; j++) {
      const z = (j - (fr - 1) / 2) * 0.5;
      lock([[1.8, z * 0.6], [1.76, z * 0.9], [1.72, z]], 0.05, 0.016, j % 2 ? hd : hair, d);
    }
  };
  const tufts = (d: number) => {
    for (const th of [Math.PI - 0.35, Math.PI + 0.3, Math.PI]) lock([[1.71, th], [1.66, th * 1.01], [1.615, th]], 0.045, 0.014, th === Math.PI ? hd : hair, d);
    for (const sd of [1, -1]) lock([[1.715, sd * 1.3], [1.68, sd * 1.36], [1.645, sd * 1.4]], 0.035, 0.01, hair, d);
  };
  const fringe = (len: number, d: number) => { if (crown) k.L([[1.77 - len, 0.06, 0.04, 0.075 + d], [1.77, 0.05, 0.05, 0.08 + d]], hair, 0, 0, 8, 'none', [-0.2, 0.2]); };
  switch (L.style) {
    case 'bald': if (crown) { const q = hp(1.79, 0.3, 0.001); k.f(0.04, 0.03, lighter(skin, 0.12), q.p, q.ry); } backHair(0.002, 1.64, buzzC); break;
    case 'buzz': top(0.003, buzzC); backHair(0.003, 1.62, buzzC); break;
    case 'cornrows':
      top(0.003, buzzC);
      if (crown) for (const z of [-0.05, -0.017, 0.017, 0.05]) k.line([[0.08, 1.75, z], [0.0, 1.815, z], [-0.09, 1.75, z], [-0.1, 1.66, z]], 0.012, 0.014, hair);
      backHair(0.003, 1.62, buzzC); break;
    case 'short': top(0.012); backHair(0.01, 1.63); strands(0.012, 5, 2); break;
    case 'crop': top(0.014); backHair(0.009, 1.63); if (crown) k.L([[1.77, 0.05, 0.05, 0.07], [1.8, 0.04, 0.05, 0.07]], hair, 0, 0, 8, 'top', undefined); strands(0.014, 4); break;
    case 'sidecut':
      top(0.003, buzzC); backHair(0.003, 1.63, buzzC);
      if (crown) { k.L(grow(HD, 0.02, 1.76), hair, 0, 0.025, 10, 'top'); k.line([[0.08, 1.78, 0.03], [0.1, 1.73, 0.05]], 0.014, 0.03, hair); strands(0.02, 4, 1); } else tufts(0.004);
      break;
    case 'curly':
      top(0.022); backHair(0.02, 1.62); if (!crown) tufts(0.02);
      if (crown) for (const [x, z] of [[0.05, 0.05], [0.04, -0.04], [-0.04, 0.06], [-0.05, -0.05], [0.0, 0.0], [-0.08, 0.0]]) k.ballAt(0.03, (x + z) > 0 ? hl : hd, x, 1.815 - Math.abs(x) * 0.4, z, 5, 3);
      break;
    case 'afro': k.L([[1.62, -0.04, 0.12, 0.1], [1.7, -0.03, 0.14, 0.12], [1.78, -0.03, 0.14, 0.12], [1.86, -0.035, 0.1, 0.09], [1.89, -0.04, 0.05, 0.05]], hair, 0, 0, 10, 'top', crown ? undefined : [0.18, 0.82]); break;
    case 'mohawk': top(0.003, buzzC); backHair(0.003, 1.62, buzzC); if (crown) k.L([[1.78, -0.02, 0.11, 0.015], [1.84, -0.03, 0.1, 0.012], [1.86, -0.03, 0.06, 0.008]], hair, 0, 0, 6, 'top'); break;
    case 'bun': top(0.008); backHair(0.008, 1.63); strands(0.008); k.ballAt(0.04, hair, -0.1, crown ? 1.8 : 1.73, 0, 6, 4); break;
    case 'ponytail':
      top(0.01); backHair(0.01, 1.63); strands(0.01);
      k.to = F.tail;
      k.L([[1.5, -0.12, 0.015, 0.018], [1.6, -0.125, 0.025, 0.028], [1.7, -0.115, 0.028, 0.03]], hair, 0, 0, 6, 'both');
      k.L([[1.67, -0.115, 0.032, 0.034], [1.69, -0.115, 0.032, 0.034]], darker(hair, 0.55), 0, 0, 6, 'none');
      k.to = F.head; break;
    case 'long':
      top(0.014); fringe(0.03, 0.01); strands(0.014, 5, 3);
      k.L(grow(HD, 0.014, 1.6, crown ? 1.75 : 1.72), hair, 0, 0, 10, 'none', [0.14, 0.86]);
      k.to = F.tail;
      k.L([[1.44, -0.11, 0.03, 0.08], [1.56, -0.11, 0.035, 0.085], [1.63, -0.1, 0.035, 0.08]], hair, 0, 0, 8, 'both');
      k.flat([[-0.13, 1.62, 0.04], [-0.135, 1.46, 0.045]], 0.008, hd, dN); k.flat([[-0.135, 1.62, -0.03], [-0.14, 1.45, -0.03]], 0.008, hl, dN);
      k.to = F.head; break;
    case 'locs':
      top(0.016); backHair(0.016, 1.62);
      k.to = F.tail;
      for (const [z, x] of [[-0.075, -0.09], [-0.035, -0.105], [0.0, -0.11], [0.035, -0.105], [0.075, -0.09]]) k.L([[1.42, x, 0.014, 0.014], [1.68, x - 0.005, 0.017, 0.017]], (z * 100) % 2 ? hl : hair, 0, z, 5, 'bottom');
      k.to = F.head; break;
    case 'braids':
      top(0.01); backHair(0.01, 1.63); strands(0.01, 4);
      k.to = F.tail;
      for (const z of [0.05, -0.05]) for (let j = 0; j < 5; j++) k.ballAt(0.02, j % 2 ? hair : hd, -0.1, 1.67 - j * 0.05, z, 5, 3);
      k.to = F.head; break;
    case 'bob': top(0.016); fringe(0.04, 0.012); k.L(grow(HD, 0.016, 1.585, crown ? 1.75 : 1.72), hair, 0, 0, 10, 'none', [0.15, 0.85]); strands(0.016, 4, 3); break;
    case 'headwrap':
      k.L([[1.69, -0.016, 0.115, 0.092], [1.76, -0.02, 0.112, 0.09], [1.81, -0.03, 0.085, 0.07], [1.84, -0.035, 0.04, 0.035]], L.wrap, 0, 0, 10, 'top');
      k.L([[1.7, -0.016, 0.118, 0.095], [1.72, -0.016, 0.118, 0.095]], darker(L.wrap, 0.7), 0, 0, 10, 'none');
      k.ballAt(0.04, darker(L.wrap, 0.8), 0.06, 1.82, 0.03, 6, 4);
      k.line([[0.08, 1.72, -0.06], [0.04, 1.82, 0.04]], 0.006, 0.02, darker(L.wrap, 0.7));
      break;
  }
  const up = L.style === 'afro' ? 0.06 : L.style === 'curly' ? 0.015 : 0;
  const hat0 = k.to.length;
  switch (hat) {
    case 'cap': {
      // A cap: a crown of six panels with seams and a button, a band, a curved brim with its
      // stitched edge, and the badge on the front panel.
      const CR: Ring[] = [[1.725 + up, -0.012, 0.108, 0.089], [1.77 + up, -0.016, 0.102, 0.084], [1.805 + up, -0.024, 0.076, 0.062], [1.822 + up, -0.03, 0.04, 0.034], [1.828 + up, -0.032, 0.012, 0.01]];
      k.W(CR, hc, { spots: [[1.72, 1.84, 0.9, 0.9, 'dirt'], [1.74, 1.84, Math.PI, 1.2, 'fade'], [1.72, 1.78, -1.2, 0.6, 'grease']], seed: 51 }, 0, 0, 6, 'top');
      k.L([[1.722 + up, -0.012, 0.11, 0.091], [1.74 + up, -0.012, 0.109, 0.09]], darker(hc, 0.75), 0, 0, 12, 'none');
      k.ballAt(0.01, darker(hc, 0.7), -0.032, 1.826 + up, 0, 5, 3);
      for (let j = 0; j < 6; j++) {
        const th = (j / 6) * TAU;
        k.flat([onRing(CR, 1.745 + up, th, 0.002).p, onRing(CR, 1.79 + up, th, 0.002).p, onRing(CR, 1.822 + up, th, 0.002).p], 0.006, darker(hc, 0.6), dN);
      }
      // The mechanic wears it back to front, the brim over the nape: no peak over the face.
      const bw = A.name === 'mechanic' ? -1 : 1;
      const brim = new THREE.CylinderGeometry(0.1, 0.1, 0.012, 10, 1, false, 0, Math.PI);
      brim.scale(0.56, 1, 0.82);
      if (bw < 0) { brim.scale(0.75, 1, 1); brim.rotateY(Math.PI); }
      k.to.push(part(brim, lighter(hc, 0.05), 0.07 * bw, 1.742 + up + (bw < 0 ? 0.004 : 0), 0, 0, 0, -0.1 * bw));
      const edge = new THREE.CylinderGeometry(0.1, 0.1, 0.006, 10, 1, true, 0.12, Math.PI - 0.24);
      edge.scale(0.57, 1, 0.83);
      if (bw < 0) { edge.scale(0.75, 1, 1); edge.rotateY(Math.PI); }
      k.to.push(part(edge, darker(hc, 0.6), 0.07 * bw, 1.742 + up + (bw < 0 ? 0.004 : 0), 0, 0, 0, -0.1 * bw));
      const fp = onRing(CR, 1.78 + up, 0, 0.004);
      if (A.hatMark !== undefined) {
        // On the front panel's flat face (the crown has six sides, so it sits at cos 30°).
        const r = ringAt(CR, 1.786 + up), cp: V3 = [r[1] + r[2] * 0.866 + 0.0045, 1.786 + up, 0];
        k.f(0.018, 0.05, A.hatMark, cp, 0, 0.57); k.f(0.05, 0.018, A.hatMark, cp, 0, 0.57);
      }
      if (A.name === 'mechanic') {
        // Goggles pushed up on the cap: the strap round the crown, two lenses in their cups on
        // the front panel tipped up, the bridge between them.
        k.L(grow(CR, 0.005, 1.765 + up, 1.785 + up), 0x2a2622, 0, 0, 10, 'none');
        const g0 = k.to.length;
        for (const z of [0.036, -0.036]) {
          k.LX([[0.07, 1.79 + up, 0.024, 0.026], [0.1, 1.79 + up, 0.026, 0.028], [0.112, 1.79 + up, 0.022, 0.024]], 0x3a3a36, z, 8, 'top');
          k.f(0.034, 0.03, 0x8aa0a0, [0.1125, 1.79 + up, z]);
          k.f(0.012, 0.01, 0xd8e0d8, [0.1128, 1.8 + up, z + 0.008]);
        }
        k.b(0.012, 0.012, 0.03, 0x2a2622, 0.1, 1.79 + up, 0);
        turn(g0, [0.07, 1.79 + up, 0], 0, 0, 0.55);
      }
      if (A.hatPatch !== undefined && bw > 0) {
        k.f(0.05, 0.034, A.hatPatch, fp.p, 0, 0.3);
        k.f(0.03, 0.012, darker(hc, 0.7), [fp.p[0] + 0.002, fp.p[1], 0], 0, 0.3);
      }
      break;
    }
    case 'beanie': {
      // A knitted cap pulled down to the ears: a folded cuff of ribs standing proud, the crown
      // gathered to a rounded top.
      const bu = up + (A.name === 'hunter' ? 0.015 : 0);
      const BR: Ring[] = [[1.695 + bu, -0.014, 0.113, 0.092], [1.75 + bu, -0.016, 0.112, 0.091], [1.8 + bu, -0.02, 0.1, 0.082], [1.84 + bu, -0.026, 0.07, 0.058], [1.86 + bu, -0.03, 0.03, 0.026]];
      k.L(BR, hc, 0, 0, 10, 'top');
      k.L([[1.69 + bu, -0.014, 0.12, 0.098], [1.735 + bu, -0.014, 0.119, 0.097], [1.745 + bu, -0.014, 0.114, 0.093]], darker(hc, 0.84), 0, 0, 10, 'none');
      for (let j = 0; j < 20; j++) {
        const q = onRing([[1.7 + bu, -0.014, 0.12, 0.098], [1.74 + bu, -0.014, 0.119, 0.097]] as Ring[], 1.714 + bu, (j / 20) * TAU, 0.002);
        if (Math.cos((j / 20) * TAU) > -0.5) k.f(0.005, 0.04, darker(hc, 0.66), q.p, q.ry);
      }
      k.f(0.05, 0.03, lighter(hc, 0.1), onRing(BR, 1.79 + bu, 0.6, 0.003).p, onRing(BR, 1.79 + bu, 0.6).ry);
      if (A.name === 'student') {
        // A headlamp on its band over the cuff: the lamp's body, its pale lens.
        k.L(grow(BR, 0.006, 1.758 + bu, 1.778 + bu), 0x2a3a4a, 0, 0, 10, 'none');
        const lq = onRing(BR, 1.768 + bu, 0, 0.012);
        lump(lq.p[0], 1.748 + bu, 0, 0, 0.03, 0.05, 0.04, 0x3a3c3e, 6, 0.5);
        k.f(0.03, 0.026, 0xd8d4b0, [lq.p[0] + 0.0155, 1.768 + bu, 0]);
      }
      break;
    }
    case 'hardhat': {
      // A hard hat: the dome with its raised ridge, a brim all round longer at the front, the
      // harness's band showing under it.
      const HH: Ring[] = [[1.74 + up, -0.012, 0.118, 0.1], [1.79 + up, -0.014, 0.112, 0.095], [1.835 + up, -0.02, 0.086, 0.073], [1.86 + up, -0.024, 0.045, 0.04]];
      k.L(HH, hc, 0, 0, 10, 'top');
      k.L([[1.738 + up, 0.0, 0.138, 0.125], [1.752 + up, 0.0, 0.134, 0.122]], hc, 0, 0, 12, 'both');
      k.L([[1.722 + up, -0.012, 0.108, 0.088], [1.74 + up, -0.012, 0.108, 0.088]], darker(hc, 0.4), 0, 0, 10, 'none');
      k.line([[0.1, 1.79 + up, 0], [0.0, 1.87 + up, 0], [-0.12, 1.8 + up, 0]], 0.014, 0.03, lighter(hc, 0.14));
      k.f(0.06, 0.05, dirt(hc, 0.3), onRing(HH, 1.78 + up, 0.5, 0.003).p, onRing(HH, 1.78 + up, 0.5).ry);
      break;
    }
    case 'helmet': {
      // Worn high enough that the brows and eyes show under the rim.
      const hu = up + 0.036;
      // A combat helmet: the shell over the ears, its rim, a cloth cover band, the NVG mount
      // on the front, chin straps.
      const HM: Ring[] = [[1.68 + hu, -0.02, 0.125, 0.108], [1.76 + hu, -0.016, 0.124, 0.106], [1.82 + hu, -0.02, 0.1, 0.086], [1.86 + hu, -0.026, 0.05, 0.044]];
      k.L(HM, hc, 0, 0, 10, 'top', undefined);
      k.L([[1.67 + hu, -0.02, 0.13, 0.113], [1.685 + hu, -0.02, 0.13, 0.113]], darker(hc, 0.75), 0, 0, 10, 'none');
      k.L(grow(HM, 0.004, 1.77 + hu, 1.795 + hu), PAL.webbing, 0, 0, 10, 'none');
      k.b(0.016, 0.035, 0.05, PAL.steelDark, ...onRing(HM, 1.75 + hu, 0, 0.008).p);
      // The left chin strap done up under the jaw; the right hangs loose (a dangle), its buckle
      // at the end. A counterweight pouch on the back of the shell.
      k.flat([[0.0, 1.68, 0.1], [0.04, 1.6, 0.075], [0.045, 1.56, 0]], 0.012, PAL.webbing, dN);
      hang('head', [0.0, 1.68, -0.105], 'swing', 1.9, 0.3, 0.6, 1, () => {
        k.sweep([[0.0, 1.69, -0.108], [0.012, 1.62, -0.11], [0.018, 1.55, -0.104], [0.02, 1.52, -0.1]], [[0.003, 0.009]], PAL.webbing, () => [0, 0, -1], 4);
        k.b(0.03, 0.034, 0.014, 0x2a2a26, 0.02, 1.515, -0.1);
      });
      const cq = onRing(HM, 1.74 + hu, Math.PI, 0.018);
      lump(cq.p[0], 1.7 + hu, 0, Math.PI, 0.036, 0.11, 0.07, darker(hc, 0.85), 6, 0.45);
      k.f(0.07, 0.04, darker(PAL.webbing, 0.8), onRing(HM, 1.8 + hu, 0.7, 0.003).p, onRing(HM, 1.8 + hu, 0.7).ry);
      break;
    }
    case 'straw': {
      // A straw hat: the crown with its pinch and band, a brim with a frayed edge, narrow
      // enough (17 cm against the shoulders' 26) that the shoulders show round it from above.
      k.L([[1.745 + up, -0.012, 0.096, 0.086], [1.83 + up, -0.014, 0.09, 0.08], [1.855 + up, -0.016, 0.07, 0.062], [1.86 + up, -0.016, 0.03, 0.03]], hc, 0, 0, 10, 'top');
      // A leather band round the crown.
      k.L([[1.75 + up, -0.012, 0.1, 0.09], [1.785 + up, -0.012, 0.096, 0.086]], darker(PAL.leatherRed, 0.8), 0, 0, 10, 'none');
      k.L([[1.738 + up, -0.008, 0.19, 0.18], [1.75 + up, -0.008, 0.165, 0.155], [1.76 + up, -0.01, 0.1, 0.09]], lighter(hc, 0.1), 0, 0, 12, 'bottom');
      k.L([[1.734 + up, -0.008, 0.195, 0.185], [1.74 + up, -0.008, 0.19, 0.18]], darker(hc, 0.8), 0, 0, 12, 'none');
      // A hole worn through the brim at the back.
      k.f(0.04, 0.03, darker(hc, 0.45), [-0.14, 1.756 + up, 0.04], 0, Math.PI / 2);
      // Its cord hangs loose under the chin from the band (a dangle), a wooden bead on it.
      hang('head', [-0.01, 1.745, 0], 'swing', 1.6, 0.3, 0.6, 1, () => {
        const cp: V3[] = [[0.0, 1.75, 0.098], [0.03, 1.64, 0.09], [0.06, 1.56, 0.04], [0.065, 1.55, 0], [0.06, 1.56, -0.04], [0.03, 1.64, -0.09], [0.0, 1.75, -0.098]];
        k.sweep(cp, [[0.0035, 0.0035]], darker(PAL.leather, 0.8), (p) => [p[0], 0, p[2]], 4);
        k.ballAt(0.013, PAL.wood, 0.045, 1.6, 0.068, 5, 3);
      });
      break;
    }
    case 'bandana': {
      // A bandana tied over the head, its knot and tails at the back.
      k.L([[1.72 + up, -0.014, 0.106, 0.087], [1.78 + up, -0.018, 0.1, 0.082], [1.82 + up, -0.024, 0.07, 0.056], [1.84 + up, -0.03, 0.028, 0.024]], hc, 0, 0, 10, 'top');
      k.ballAt(0.026, darker(hc, 0.8), -0.115, 1.745, 0, 5, 3);
      // Its tails hang from the knot down the back of the neck (a dangle).
      hang('head', [-0.115, 1.745, 0], 'swing', 1.7, 0.3, 0.6, 1, () => {
        for (const z of [0.018, -0.02]) k.sweep([[-0.118, 1.745, z], [-0.135, 1.66, z * 2], [-0.14, 1.58, z * 2.8]], [[0.004, 0.018], [0.004, 0.02], [0.003, 0.014]], z > 0 ? hc : darker(hc, 0.8), () => [-1, 0, 0], 4);
      });
      break;
    }
    case 'scrubcap':
      k.L([[1.722 + up, -0.016, 0.106, 0.088], [1.79 + up, -0.02, 0.098, 0.08], [1.83 + up, -0.026, 0.06, 0.05], [1.845 + up, -0.03, 0.02, 0.018]], hc, 0, 0, 10, 'top');
      k.L([[1.72 + up, -0.016, 0.109, 0.09], [1.735 + up, -0.016, 0.108, 0.089]], darker(hc, 0.75), 0, 0, 10, 'none');
      k.line([[-0.11, 1.74, 0.02], [-0.13, 1.68, 0.03]], 0.008, 0.02, darker(hc, 0.8));
      break;
  }
  // Hats worn pushed back off the brow, so from the game's camera high over the head the eyes
  // still show under the brim: tipped back about the back of the head.
  const tip = A.name === 'mechanic' ? undefined : A.name === 'paramedic' ? 0.17 : { cap: 0.26, straw: 0.3, hardhat: 0.24, beanie: 0.16 }[hat as string];
  if (tip !== undefined && k.to === F.head) turn(hat0, [-0.1, 1.74 + up, 0], 0, 0, tip);

  // The eyes and the mouth go on over everything else of the head.
  F.head.push(...face);
  for (const ps of [F.head, F.tail]) bigHead(ps);
  for (const ps of [F.torso, F.hips, F.head, F.tail, F.pack, ...F.upper, ...F.fore, ...F.thigh, ...F.shin]) toScale(ps);
  for (const d of F.dangle) {
    const ps = d.parts as Part[];
    if (d.parent === 'head') {
      bigHead(ps);
      d.pivot = [d.pivot[0] * HEAD, J_NECK + (d.pivot[1] - J_NECK) * HEAD, d.pivot[2] * HEAD];
    }
    toScale(ps);
    d.pivot = [d.pivot[0] * K, d.pivot[1] * K, d.pivot[2] * K];
    if (DANGLES.mounted) continue;
    const on = { chest: F.pack, pelvis: F.hips, head: F.head, thighL: F.thigh[0], thighR: F.thigh[1] }[d.parent];
    on.push(...ps);
  }
  return F;
}
