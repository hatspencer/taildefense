// How deep one piece of a survivor goes into another (build spec 2.6): the hand into what it
// holds, a forearm into a weapon, a weapon into the body, a sole into the ground. Read by
// test/clip.mts on the real meshes heroes.ts builds, and by the lab.
//
// A mesh is tested part by part (util.ts merge records where each part's corners start). A
// convex part (every corner on the inner side of every face's plane, within 0.1 mm) is solid
// between its planes; a part that is not, if closed (every edge on two faces: a torus, a
// lofted grip), is solid where a ray from a point crosses its faces an odd number of times,
// and the depth is the distance to its nearest face; a part flat (a plate, a decal) or open
// and not convex is skipped. The points pressed into a solid are
// every corner of the other mesh and points every 5 mm along its edges, both ways round. Depth:
// the nearest way out of the piece a point is in, in metres in the world.
import * as THREE from 'three/webgpu';

type V3 = THREE.Vector3;
const TOL = 1e-4;

// A convex piece by its planes, or a closed one by its faces (9 numbers each).
interface Piece { planes: Float32Array | null; tris: Float32Array | null; box: THREE.Box3 }
interface Solid { pieces: Piece[]; box: THREE.Box3; skipped: number }
const solids = new WeakMap<THREE.BufferGeometry, Solid>();

// The convex pieces of a geometry, in its own units.
export function solidOf(geo: THREE.BufferGeometry): Solid {
  let s = solids.get(geo);
  if (s) return s;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const starts: ArrayLike<number> = geo.userData.parts ?? [0, pos.count];
  s = { pieces: [], box: new THREE.Box3(), skipped: 0 };
  for (let k = 0; k + 1 < starts.length; k++) {
    const a = starts[k], b = starts[k + 1];
    for (const piece of piecesOf(pos, a, b)) {
      if (piece) { s.pieces.push(piece); s.box.union(piece.box); } else s.skipped++;
    }
  }
  solids.set(geo, s);
  return s;
}

const VA = new THREE.Vector3(), VB = new THREE.Vector3(), VC = new THREE.Vector3(), NN = new THREE.Vector3();
// A face's plane (unit normal, offset), null if it has no area.
function planeOf(pos: THREE.BufferAttribute, t: number): [number, number, number, number] | null {
  VA.fromBufferAttribute(pos, t); VB.fromBufferAttribute(pos, t + 1); VC.fromBufferAttribute(pos, t + 2);
  NN.subVectors(VC, VB).cross(VA.clone().sub(VB));
  const l = NN.length();
  if (l < 1e-12) return null;
  NN.multiplyScalar(1 / l);
  return [NN.x, NN.y, NN.z, NN.dot(VA)];
}

// The convex pieces of corners [a, b) (a part), null for each that is flat.
function piecesOf(pos: THREE.BufferAttribute, a: number, b: number): (Piece | null)[] {
  const tris: number[] = [], planes: [number, number, number, number][] = [];
  for (let t = a; t + 2 < b; t += 3) { const p = planeOf(pos, t); if (p) { tris.push(t); planes.push(p); } }
  if (tris.length <= 2) return [null];
  const corners = (list: number[]) => list.flatMap((i) => [tris[i], tris[i] + 1, tris[i] + 2]);
  const outside = (cs: number[], pl: [number, number, number, number]) => cs.some((c) => pl[0] * pos.getX(c) + pl[1] * pos.getY(c) + pl[2] * pos.getZ(c) - pl[3] > TOL);
  const all = tris.map((_, i) => i);
  if (!all.some((i) => outside(corners(all), planes[i]))) return [make(pos, corners(all), all.map((i) => planes[i]))];
  // Not convex: solid by its faces if closed, every edge on exactly two faces.
  const key = (c: number) => `${Math.round(pos.getX(c) / TOL)},${Math.round(pos.getY(c) / TOL)},${Math.round(pos.getZ(c) / TOL)}`;
  const edges = new Map<string, number>();
  for (const t of tris) for (let j = 0; j < 3; j++) {
    const u = key(t + j), v = key(t + (j + 1) % 3), e = u < v ? `${u}|${v}` : `${v}|${u}`;
    edges.set(e, (edges.get(e) ?? 0) + 1);
  }
  if ([...edges.values()].some((n) => n !== 2)) return [null];
  const box = new THREE.Box3(), out = new Float32Array(tris.length * 9);
  tris.forEach((t, i) => { for (let j = 0; j < 3; j++) { VA.fromBufferAttribute(pos, t + j); box.expandByPoint(VA); out.set([VA.x, VA.y, VA.z], i * 9 + j * 3); } });
  return [{ planes: null, tris: out, box }];
}

// A piece from its corners and faces' planes: null when flat (every face turned one way or
// its opposite, or no depth to its box).
function make(pos: THREE.BufferAttribute, cs: number[], pl: [number, number, number, number][]): Piece | null {
  const uniq: [number, number, number, number][] = [];
  for (const p of pl) if (!uniq.some((q) => Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) + Math.abs(q[2] - p[2]) < 1e-4 && Math.abs(q[3] - p[3]) < TOL)) uniq.push(p);
  const box = new THREE.Box3();
  for (const c of cs) box.expandByPoint(VA.fromBufferAttribute(pos, c));
  const size = box.getSize(VA);
  if (Math.min(size.x, size.y, size.z) < TOL * 2) return null;
  if (uniq.every((q) => Math.abs(Math.abs(q[0] * uniq[0][0] + q[1] * uniq[0][1] + q[2] * uniq[0][2]) - 1) < 1e-3)) return null;
  const planes = new Float32Array(uniq.length * 4);
  uniq.forEach((q, i) => planes.set(q, i * 4));
  return { planes, tris: null, box };
}

// The points of a geometry pressed into others: its corners and points every `step` (its own
// units) along its edges.
const pointSets = new WeakMap<THREE.BufferGeometry, { step: number; pts: Float32Array; box: THREE.Box3 }>();
export function pointsOf(geo: THREE.BufferGeometry, step: number): { pts: Float32Array; box: THREE.Box3 } {
  const had = pointSets.get(geo);
  if (had && Math.abs(had.step - step) < step * 0.01) return had;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const seen = new Set<string>(), out: number[] = [];
  const add = (x: number, y: number, z: number) => {
    const k = `${Math.round(x / TOL)},${Math.round(y / TOL)},${Math.round(z / TOL)}`;
    if (!seen.has(k)) { seen.add(k); out.push(x, y, z); }
  };
  for (let t = 0; t + 2 < pos.count; t += 3) for (let e = 0; e < 3; e++) {
    VA.fromBufferAttribute(pos, t + e); VB.fromBufferAttribute(pos, t + (e + 1) % 3);
    const n = Math.max(1, Math.ceil(VA.distanceTo(VB) / step));
    for (let i = 0; i < n; i++) { VC.lerpVectors(VA, VB, i / n); add(VC.x, VC.y, VC.z); }
  }
  const pts = new Float32Array(out), box = new THREE.Box3();
  box.setFromArray(pts);
  const r = { step, pts, box };
  pointSets.set(geo, r);
  return r;
}

export interface Hit { d: number; at: V3 }
const M = new THREE.Matrix4(), MI = new THREE.Matrix4(), P = new THREE.Vector3(), BX = new THREE.Box3();
const scaleOf = (m: THREE.Matrix4) => new THREE.Vector3().setFromMatrixColumn(m, 0).length();

// How deep mesh a's points go into mesh b's solid (world metres), into hit if deeper than it
// holds. step: the points' spacing in metres. Matrices must be current.
export function pressInto(a: THREE.Mesh, b: THREE.Mesh, step: number, hit: Hit): Hit {
  const sb = solidOf(b.geometry);
  if (!sb.pieces.length) return hit;
  const sa = scaleOf(a.matrixWorld), sbs = scaleOf(b.matrixWorld);
  const { pts, box } = pointsOf(a.geometry, step / sa);
  M.copy(b.matrixWorld).invert().multiply(a.matrixWorld);
  if (!BX.copy(box).applyMatrix4(M).intersectsBox(sb.box)) return hit;
  // b's box in a's space: points outside it are not turned at all.
  BX.copy(sb.box).applyMatrix4(MI.copy(M).invert());
  const { min, max } = BX;
  for (let i = 0; i < pts.length; i += 3) {
    const x = pts[i], y = pts[i + 1], z = pts[i + 2];
    if (x < min.x || x > max.x || y < min.y || y > max.y || z < min.z || z > max.z) continue;
    const e = M.elements;
    const px = e[0] * x + e[4] * y + e[8] * z + e[12], py = e[1] * x + e[5] * y + e[9] * z + e[13], pz = e[2] * x + e[6] * y + e[10] * z + e[14];
    const bb = sb.box;
    if (px < bb.min.x || px > bb.max.x || py < bb.min.y || py > bb.max.y || pz < bb.min.z || pz > bb.max.z) continue;
    for (const pc of sb.pieces) {
      const lo = pc.box.min, hi = pc.box.max;
      let d = Math.min(px - lo.x, hi.x - px, py - lo.y, hi.y - py, pz - lo.z, hi.z - pz);
      if (d <= 0) continue;
      const pl = pc.planes;
      if (pl) for (let j = 0; j < pl.length && d > 0; j += 4) d = Math.min(d, pl[j + 3] - (pl[j] * px + pl[j + 1] * py + pl[j + 2] * pz));
      else d = closedDepth(pc.tris!, px, py, pz);
      d *= sbs;
      if (d > hit.d) { hit.d = d; hit.at.set(px, py, pz).applyMatrix4(b.matrixWorld); }
    }
  }
  return hit;
}
// How deep a point is in a closed mesh (faces tris): 0 outside (an even number of crossings
// along a ray turned off every axis), else the distance to its nearest face.
const TR = new THREE.Triangle(), PT = new THREE.Vector3(), CP = new THREE.Vector3(), RAY = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0.5774, 0.5771, 0.5777).normalize());
function closedDepth(t: Float32Array, x: number, y: number, z: number): number {
  RAY.origin.set(x, y, z);
  let n = 0;
  for (let i = 0; i < t.length; i += 9) {
    if (RAY.intersectTriangle(VA.set(t[i], t[i + 1], t[i + 2]), VB.set(t[i + 3], t[i + 4], t[i + 5]), VC.set(t[i + 6], t[i + 7], t[i + 8]), false, CP)) n++;
  }
  if (!(n & 1)) return 0;
  let d = Infinity;
  PT.set(x, y, z);
  for (let i = 0; i < t.length; i += 9) {
    TR.set(VA.set(t[i], t[i + 1], t[i + 2]), VB.set(t[i + 3], t[i + 4], t[i + 5]), VC.set(t[i + 6], t[i + 7], t[i + 8]));
    d = Math.min(d, TR.closestPointToPoint(PT, CP).distanceTo(PT));
  }
  return d;
}

// Both ways round.
export function pairDepth(a: THREE.Mesh, b: THREE.Mesh, step: number, hit: Hit): Hit {
  pressInto(a, b, step, hit);
  return pressInto(b, a, step, hit);
}

// A capsule round a body mesh, in the world: along its own y through its box, as thick as the
// box's thinner side.
export interface WCapsule { a: V3; b: V3; r: number }
export function capsuleOf(m: THREE.Mesh, out: WCapsule): WCapsule {
  const g = m.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const bb = g.boundingBox!, c = bb.getCenter(VA), h = bb.getSize(VB).multiplyScalar(0.5);
  const r = Math.min(h.x, h.z), half = Math.max(0, h.y - r), s = scaleOf(m.matrixWorld);
  out.a.set(c.x, c.y - half, c.z).applyMatrix4(m.matrixWorld);
  out.b.set(c.x, c.y + half, c.z).applyMatrix4(m.matrixWorld);
  out.r = r * s;
  return out;
}
const SEG = new THREE.Vector3(), CL = new THREE.Vector3(), BW = new THREE.Box3();
// How deep mesh a's points go into capsules (world metres).
const CB: THREE.Box3[] = [];
export function pressCapsules(a: THREE.Mesh, caps: WCapsule[], step: number, hit: Hit): Hit {
  const { pts, box } = pointsOf(a.geometry, step / scaleOf(a.matrixWorld));
  BW.copy(box).applyMatrix4(a.matrixWorld);
  MI.copy(a.matrixWorld).invert();
  // Each capsule's box in a's space: a point is turned and measured only against those it is in.
  const near: number[] = [];
  caps.forEach((c, k) => {
    const cb = (CB[k] ??= new THREE.Box3()).makeEmpty();
    cb.expandByPoint(P.copy(c.a).addScalar(-c.r)).expandByPoint(P.copy(c.a).addScalar(c.r)).expandByPoint(P.copy(c.b).addScalar(-c.r)).expandByPoint(P.copy(c.b).addScalar(c.r));
    if (cb.intersectsBox(BW)) { cb.applyMatrix4(MI); near.push(k); }
  });
  for (const k of near) {
    const c = caps[k], { min, max } = CB[k];
    SEG.subVectors(c.b, c.a);
    const l2 = SEG.lengthSq();
    for (let i = 0; i < pts.length; i += 3) {
      const x = pts[i], y = pts[i + 1], z = pts[i + 2];
      if (x < min.x || x > max.x || y < min.y || y > max.y || z < min.z || z > max.z) continue;
      P.set(x, y, z).applyMatrix4(a.matrixWorld);
      const u = l2 > 0 ? Math.max(0, Math.min(1, CL.subVectors(P, c.a).dot(SEG) / l2)) : 0;
      const d = c.r - P.distanceTo(CL.copy(c.a).addScaledVector(SEG, u));
      if (d > hit.d) { hit.d = d; hit.at.copy(P); }
    }
  }
  return hit;
}
// How far a mesh goes below the ground (y 0, world metres).
export function belowGround(m: THREE.Mesh, hit: Hit): Hit {
  const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    P.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
    if (-P.y > hit.d) { hit.d = -P.y; hit.at.copy(P); }
  }
  return hit;
}

// Shown: it and every parent visible.
export function shown(o: THREE.Object3D | null): boolean {
  for (let x = o; x; x = x.parent) if (!x.visible) return false;
  return !!o;
}
// A mesh the test reads: shown, solid (not a flash or a glow drawn see-through), not skipped.
const solidMesh = (c: THREE.Object3D, skip?: Set<THREE.Object3D>): c is THREE.Mesh =>
  (c as THREE.Mesh).isMesh && shown(c) && !((c as THREE.Mesh).material as THREE.Material).transparent && !skip?.has(c);
// The meshes the test reads under o.
export function meshesUnder(o: THREE.Object3D, skip?: Set<THREE.Object3D>): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  o.traverse((c) => { if (solidMesh(c, skip)) out.push(c); });
  return out;
}

// A survivor's pieces as the clip test reads them. weapons: every weapon group (gun, second
// gun, scabbards); inHand: which of them each hand (R, L) holds, -1 none. skip: meshes left
// out (what a hand carries, which is not the hand).
export interface ClipBody {
  skip?: Set<THREE.Object3D>;
  hands: [THREE.Object3D, THREE.Object3D]; fores: [THREE.Object3D, THREE.Object3D];
  weapons: THREE.Object3D[]; inHand: [number, number];
  torso: THREE.Object3D; head: THREE.Object3D; thighs: THREE.Object3D[]; shins: THREE.Object3D[]; feet: THREE.Object3D[];
}
export const PAIRS = ['hand-held', 'hand-other', 'fore-weapon', 'hand-hand', 'weapon-body', 'hand-body', 'foot-ground'] as const;
export type Pair = typeof PAIRS[number];
// Fail past these (world metres).
export const LIMIT: Record<Pair, number> = { 'hand-held': 0.008, 'hand-other': 0.008, 'fore-weapon': 0.015, 'hand-hand': 0.01,
  'weapon-body': 0.02, 'hand-body': 0.015, 'foot-ground': 0.01 };
export const STEP = 0.005;

const capPool: WCapsule[] = [];
// Every pair's depth this frame, into out (world metres, matrices updated here).
export function measure(b: ClipBody, out: Record<Pair, Hit>): Record<Pair, Hit> {
  for (const k of PAIRS) { out[k].d = 0; }
  const own = (o: THREE.Object3D) => o.children.filter((c) => solidMesh(c, b.skip)) as THREE.Mesh[];
  b.torso.updateWorldMatrix(true, true);
  for (const f of b.feet) f.updateWorldMatrix(true, true);
  const hands = b.hands.map((h) => own(h)), fores = b.fores.map((f) => own(f));
  const weapons = b.weapons.map((w) => meshesUnder(w, b.skip));
  for (let i = 0; i < 2; i++) {
    for (const hm of hands[i]) {
      weapons.forEach((ws, k) => { for (const w of ws) pairDepth(hm, w, STEP, out[b.inHand[i] === k ? 'hand-held' : 'hand-other']); });
      if (i === 0) for (const o of hands[1]) pairDepth(hm, o, STEP, out['hand-hand']);
    }
    for (const fm of fores[i]) for (const ws of weapons) for (const w of ws) pairDepth(fm, w, STEP, out['fore-weapon']);
  }
  let n = 0;
  const cap = (o: THREE.Object3D) => { for (const m of own(o)) { if (!capPool[n]) capPool[n] = { a: new THREE.Vector3(), b: new THREE.Vector3(), r: 0 }; capsuleOf(m, capPool[n++]); } };
  cap(b.torso); cap(b.head);
  const upper = n;
  const trunk = capPool.slice(0, upper);
  for (const o of [...b.thighs, ...b.shins]) cap(o);
  const body = capPool.slice(0, n);
  for (const ws of weapons) for (const w of ws) pressCapsules(w, body, STEP, out['weapon-body']);
  for (const hs of hands) for (const hm of hs) pressCapsules(hm, trunk, STEP, out['hand-body']);
  for (const f of b.feet) for (const m of own(f)) belowGround(m, out['foot-ground']);
  return out;
}
export const hits = (): Record<Pair, Hit> => Object.fromEntries(PAIRS.map((k) => [k, { d: 0, at: new THREE.Vector3() }])) as Record<Pair, Hit>;
