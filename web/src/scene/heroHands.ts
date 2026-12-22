// The survivors' hands: a palm, a thumb and four fingers of three bones each, hung on the wrist,
// posed joint by joint (a fist closed round a handle until each finger touches it, a cupped
// hand, a relaxed open hand); turned by what they hold rather than by the forearm; and the
// things a hand carries for a moment (a grenade, a magazine, a shell, a rocket).
//
// A hand's own space, in metres before the survivor's scale: the wrist at the origin, the
// forearm up +y, the fingers down -y, the thumb and index finger to +x. The back of the hand
// faces s * z (s: +1 the left hand, -1 the right), so the palm faces the body as the arm hangs.
// A held handle runs through the fist along x, its middle at (0, -w, 0): w is handReach.
//
// The hand is built of rigid pieces, each on one bone (hand/BONES): hero/handRig.ts draws it
// as one skinned mesh and poses its bones; handParts bakes one pose into plain parts.
import * as THREE from 'three/webgpu';
import { J_ELBOW, K, UPPER, toScale } from './heroKit';
import { PAL, darker, lighter } from './palette';
import { ik2 } from './rig';
import { type Part, merge, part, sphere } from './util';

// How a hand is closed: round a handle (Grip), round a fore-end (Wide), cupped over the other
// fist (Cup), open, a fist with the middle finger up (Finger), round a grenade (Ball).
export const Grip = 0, Wide = 1, Cup = 2, Open = 3, Finger = 4, Ball = 5;
export type Shape = 0 | 1 | 2 | 3 | 4 | 5;
// The forearm from the elbow to the wrist, where the hand's piece hangs.
export const J_WRIST = 0.925;
export const WRIST = (J_ELBOW - J_WRIST) * K;


// ---- The hand as built: metres as drawn (a little larger than life, so a fist reads at the
// camera's distance), the bones at rest: palm flat, every finger straight down -y.
// Bones: 0 the wrist (its band), 1 the palm, 2-4 the thumb, then 3 a finger, index to little,
// and last the forearm's end (FORE_B): turned back against the wrist's bend by the rig, so the
// cuff's top stays round the forearm however the hand bends.
export const BONES = 18;
export const FORE_B = 17;
// The hand drawn larger than the body by this (the style's hands are big, so a fist reads at the
// game's zoom): everything below is built at 1 and solved against what is held made this much
// smaller; handParts and the rig scale it up.
export const HAND_S = 1.4;
const WRIST_B = 0, PALM_B = 1, THUMB_B = 2, FINGER_B = (f: number) => 5 + 3 * f;
// The palm's side is flat, PALM_IN in from the knuckles' axes; the back rounds over them.
const PALM_IN = 0.012;
// Each finger: its knuckle across (x) and down the palm, its three bones' lengths, half width
// and half thickness at the knuckle, and how far it fans out as the hand spreads (rad).
interface Digit { x: number; y: number; len: [number, number, number]; hw: number; ht: number; fan: number }
const FINGERS: Digit[] = [
  { x: 0.0272, y: 0.082, len: [0.042, 0.026, 0.021], hw: 0.0086, ht: 0.0086, fan: 0.13 },
  { x: 0.0092, y: 0.085, len: [0.046, 0.029, 0.022], hw: 0.0089, ht: 0.0088, fan: 0.03 },
  { x: -0.0086, y: 0.082, len: [0.043, 0.027, 0.021], hw: 0.0083, ht: 0.0084, fan: -0.07 },
  { x: -0.0255, y: 0.075, len: [0.034, 0.022, 0.018], hw: 0.0073, ht: 0.0076, fan: -0.17 },
];
// The thumb: where its long bone turns on the heel of the palm (z towards the palm), its bones.
const THUMB = { x: 0.024, y: 0.02, z: 0.005, len: [0.04, 0.031, 0.026] as [number, number, number], hw: [0.0118, 0.0097, 0.0088], ht: [0.0112, 0.0092, 0.0082] };
// A pose: the palm bent back at the wrist; the fingers' spread; the thumb out (towards +x),
// over (towards the palm) and turned to face the fingers; its two joints; each finger's three.
export const POSE = 19;
const PHI = 0, SPREAD = 1, TA = 2, TB = 3, TG = 4, TM = 5, TI = 6, F0 = 7;
// How far each joint bends, radians: a finger's three, the thumb's over, its two.
const LIMIT = [1.62, 1.9, 1.3], TLIMIT = [1.35, 1.05, 1.4];

const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);
const QA = new THREE.Quaternion(), QM = new THREE.Quaternion(), TV = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
// Each bone's parent.
export const PARENT = [-1, WRIST_B, PALM_B, 2, 3, ...[0, 1, 2, 3].flatMap((f) => [PALM_B, FINGER_B(f), FINGER_B(f) + 1]), -1];
// Bone b's turn and place against its parent in pose p (the hand's metres), side s.
export function boneLocal(b: number, s: number, p: ArrayLike<number>, q: THREE.Quaternion, t: THREE.Vector3): void {
  q.identity(); t.set(0, 0, 0);
  if (b === PALM_B) q.setFromAxisAngle(AX, -s * p[PHI]);
  else if (b === THUMB_B) {
    t.set(THUMB.x, -THUMB.y, -s * THUMB.z);
    q.setFromAxisAngle(AZ, p[TA]).multiply(QA.setFromAxisAngle(AX, s * p[TB]));
  } else if (b === THUMB_B + 1 || b === THUMB_B + 2) {
    // The thumb's turn to face the fingers (TG) is about its long bone's own length, so it is
    // the same on that bone's end as at its root: taken there, the long bone and the ball of the
    // thumb under it never twist, and the two joints after it bend as before.
    t.set(0, -THUMB.len[b - THUMB_B - 1], 0);
    if (b === THUMB_B + 1) q.setFromAxisAngle(AY, s * p[TG]).multiply(QA.setFromAxisAngle(AX, s * p[TM]));
    else q.setFromAxisAngle(AX, s * p[TI]);
  } else if (b >= FINGER_B(0) && b < FORE_B) {
    const f = Math.floor((b - FINGER_B(0)) / 3), k = (b - FINGER_B(0)) % 3, d = FINGERS[f];
    if (k === 0) {
      t.set(d.x, -d.y, 0);
      q.setFromAxisAngle(AZ, p[SPREAD] * d.fan).multiply(QA.setFromAxisAngle(AX, s * p[F0 + 3 * f]));
    } else {
      t.set(0, -d.len[k - 1], 0);
      q.setFromAxisAngle(AX, s * p[F0 + 3 * f + k]);
    }
  }
}
// Every bone's matrix in the hand's space for pose p, into out (BONES of them).
export function handMatrices(s: number, p: ArrayLike<number>, out: THREE.Matrix4[]): THREE.Matrix4[] {
  for (let b = 0; b < BONES; b++) {
    // Its own quaternion: boneLocal builds a turn out of QA, and one passed in as q too
    // turned the thumb and the knuckles twice and lost their spread.
    boneLocal(b, s, p, QM, TV);
    out[b].compose(TV, QM, ONE);
    if (PARENT[b] >= 0) out[b].premultiply(out[PARENT[b]]);
  }
  return out;
}
export const matrices = (): THREE.Matrix4[] => Array.from({ length: BONES }, () => new THREE.Matrix4());

// A convex piece along y through rings (y, half width along x, half thickness along z, its
// middle's z), each ring the same shape: a hexagon flat on the back and the palm (6) or a
// rectangle with its corners cut (8). caps: whether its top and bottom are closed. Its faces
// are turned outwards from its middle.
type Ring = [number, number, number, number];
const HEX = [[1, 0], [0.5, 1], [-0.5, 1], [-1, 0], [-0.5, -1], [0.5, -1]], OCT = [[1, -0.6], [1, 0.6], [0.6, 1], [-0.6, 1], [-1, 0.6], [-1, -0.6], [-0.6, -1], [0.6, -1]];
// A cuff's ring: its corners cut less, so a square forearm's end stays inside it.
const CUFF = [[1, -0.85], [1, 0.85], [0.85, 1], [-0.85, 1], [-1, 0.85], [-1, -0.85], [-0.85, -1], [0.85, -1]];
function loft(rings: Ring[], n: 6 | 8, top: boolean, bottom: boolean, shape?: number[][]): THREE.BufferGeometry {
  const poly = shape ?? (n === 6 ? HEX : OCT), at = rings.map(([y, hw, ht, z]) => poly.map(([a, b]) => new THREE.Vector3(a * hw, y, z + b * ht)));
  const mid = new THREE.Vector3();
  at.forEach((r) => r.forEach((v) => mid.add(v)));
  mid.multiplyScalar(1 / (at.length * n));
  const tris: THREE.Vector3[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    const nrm = TV.subVectors(b, a).cross(QV.subVectors(c, a));
    const out = nrm.dot(QV.copy(a).add(b).add(c).multiplyScalar(1 / 3).sub(mid)) >= 0;
    tris.push(a, out ? b : c, out ? c : b);
  };
  for (let i = 0; i + 1 < at.length; i++) for (let k = 0; k < n; k++) {
    const a = at[i][k], b = at[i][(k + 1) % n], c = at[i + 1][(k + 1) % n], d = at[i + 1][k];
    tri(a, b, c); tri(a, c, d);
  }
  const cap = (r: THREE.Vector3[]) => { for (let k = 1; k + 1 < n; k++) tri(r[0], r[k], r[k + 1]); };
  if (top) cap(at[0]);
  if (bottom) cap(at[at.length - 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flatMap((v) => [v.x, v.y, v.z]), 3));
  return g;
}
const QV = new THREE.Vector3();
// A flat strip lying on a face across x from x0 to x1, down through ys, each row at z(y): two
// triangles a row, facing out towards s * z.
function sheet(x0: number, x1: number, ys: number[], z: (y: number) => number, s: number): THREE.BufferGeometry {
  const v: number[] = [];
  for (let i = 0; i + 1 < ys.length; i++) {
    const a = [x0, ys[i], z(ys[i])], b = [x1, ys[i], z(ys[i])], c = [x1, ys[i + 1], z(ys[i + 1])], d = [x0, ys[i + 1], z(ys[i + 1])];
    // x by -y is +z: wound a, d, c for +z; a, c, d for -z.
    v.push(...(s > 0 ? [...a, ...d, ...c, ...a, ...c, ...b] : [...a, ...c, ...d, ...a, ...b, ...c]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return g;
}

// A phalanx on its bone: from a little up inside the bone before it (its knuckle when bent)
// down its length into the next; the tip rounded off and closed. Only a tip is closed: a
// knuckle's end is inside the next bone's piece, bent or straight.
// first: a finger's first bone, square in section so the four lie side by side as one face
// across a fist, rounded off into the next (its joint bends furthest and a notch opened there
// without). thumb: the thumb's long bone, its root thin inside the ball of the thumb. mid, tip:
// the bones after a first, their root thin inside its rounded end, so no corner of them shows
// past it however far the joint bends.
const SQ = [[1, -0.7], [1, 0.7], [0.8, 1], [-0.8, 1], [-1, 0.7], [-1, -0.7], [-0.8, -1], [0.8, -1]];
function phalanx(len: number, hw: number, ht: number, kind: 'first' | 'thumb' | 'mid' | 'tmid' | 'tip'): THREE.BufferGeometry {
  const up = ht * 0.7, r = (y: number, k: number): Ring => [y, hw * k, ht * k, 0];
  if (kind === 'tip') return loft([r(up, 0.72), r(-len, 0.82), r(-len - ht * 0.75, 0.45)], 6, false, true);
  if (kind === 'first') return loft([r(up, 1), r(-len, 0.92), r(-len - ht * 0.5, 0.6)], 8, false, false, SQ);
  if (kind === 'thumb') return loft([r(ht * 0.4, 0.75), r(-len, 0.92), r(-len - ht * 0.5, 0.57)], 6, false, false);
  return loft([r(up, kind === 'tmid' ? 0.88 : 0.72), r(-len - ht * 0.3, 0.92)], 6, false, false);
}

// The hand's pieces in its bones' own spaces, with the bone each is on; the same list in the
// same order for every hand (hero/handRig.ts reads the bones by it). s: the side; skin; glove:
// a fingerless glove's colour; the wrist: a gauntlet with a glove, a wrap of tape on a bare
// right wrist, the bare left wrist (its watch is the forearm's, heroFigure.ts).
// vb: for a piece that spans a joint, its two bones and each corner's weight on the second (else
// null: all on bone).
export interface Blend { a: number; b: number; w: Float32Array }
export function handPieces(s: number, skin: number, glove?: number): { parts: Part[]; bone: number[]; vb: (Blend | null)[] } {
  const parts: Part[] = [], bone: number[] = [], vb: (Blend | null)[] = [];
  const add = (b: number, geo: THREE.BufferGeometry, color: number, v: Blend | null = null) => { parts.push({ geo, color }); bone.push(b); vb.push(v); };
  // A dark fingerless work glove, as the picture's: the outfit's own leather a step lighter where
  // it catches the light, its cuff darker, the fingertips bare.
  const hc = glove !== undefined ? lighter(glove, 0.12) : skin;
  // The wrist's band: from up over the forearm's end to the heel of the hand; on a bare right
  // wrist a sweatband.
  const band = glove !== undefined ? darker(glove, 0.6) : s < 0 ? 0xb4a684 : skin;
  // Sized to the forearm's end as drawn (about 64 by 54 mm across at the wrist), no more than
  // 15% wider, at the hand's scale.
  const [bt, bb, bx, bz] = (glove !== undefined ? [0.02, -0.012, 0.0365, 0.0305] : s < 0 ? [0.014, -0.017, 0.0355, 0.03] : [0.006, -0.012, 0.0345, 0.029]).map((v) => v / HAND_S);
  // Closed at the hand's end (open, the forearm's end showed through it; the top is inside the
  // forearm); its top ring on the forearm, its bottom on the hand, and the two between shared by
  // both, more on the hand the lower: it bends over the wrist in one curve, and the forearm's
  // corners stay inside it. Its middle a little wider: a blend of two bones draws a ring in.
  const m = Math.max(bx, bz), mw = m * 1.08, my = (bt - 0.003) / 2;
  // A corner's weight on the forearm by its height: 1 at the top, then W[1], W[2], 0 at the
  // bottom. Mostly on the forearm, so the inside of a bend folds over the hand's heel (glove on
  // glove) rather than baring the forearm's end.
  const W = [1, 0.8, 0.4];
  const onFore = (y: number) => (y >= my ? W[1] + (W[0] - W[1]) * (y - my) / (bt - my) : y >= -0.003 ? W[2] + (W[1] - W[2]) * (y + 0.003) / (my + 0.003) : W[2] * (y - bb) / (-0.003 - bb));
  const blend = (g: THREE.BufferGeometry): Blend => {
    const pos = g.getAttribute('position') as THREE.BufferAttribute, w = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) w[i] = Math.max(0, Math.min(1, onFore(pos.getY(i))));
    return { a: WRIST_B, b: FORE_B, w };
  };
  {
    // Its forearm part round (the forearm turns inside it as the hand twists, and a flat cuff let
    // the forearm's corners through it), its hand part the hand's shape.
    const g = loft([[bt, m * 0.97, m * 0.97, 0], [my, mw, mw, 0], [-0.003, mw, mw, 0], [bb, bx, bz, 0]], 8, false, true, CUFF);
    add(WRIST_B, g, band, blend(g));
  }
  // A strap across the gauntlet's back, or the wrap's second turn: flat on the band's lower,
  // hand's part, at its straight side, and bent with it.
  const sy = (bb - 0.003) / 2;
  const sh = Math.min(0.004, (sy - bb) * 0.8), cz = (y: number) => s * (bz + (mw - bz) * (y - bb) / (-0.003 - bb) + 0.0004);
  const strap = sheet(-bx * 0.8, bx * 0.8, [sy + sh, sy - sh], cz, s);
  add(WRIST_B, strap, glove !== undefined ? glove : s < 0 ? darker(band, 0.78) : darker(skin, 0.9), blend(strap));
  // The palm: flat on its inside, the back rounded over the knuckles, wider there than at the
  // heel, rounded off into the fingers.
  const pr = (y: number, hw: number, ht: number): Ring => [y, hw, ht, s * (ht - PALM_IN)];
  const PALM: Ring[] = [pr(-0.001, 0.0245, 0.0148), pr(-0.04, 0.035, 0.0145), pr(-0.072, 0.036, 0.0135), pr(-0.083, 0.031, 0.0095)];
  add(PALM_B, loft(PALM, 8, false, true), hc);
  // The palm's back at y, off it by o: flat across the middle six tenths of its width.
  const back = (o: number) => (y: number) => {
    let i = 0;
    while (i + 2 < PALM.length && PALM[i + 1][0] > y) i++;
    const [y0, , t0] = PALM[i], [y1, , t1] = PALM[i + 1], u = (y - y0) / (y1 - y0);
    return s * (2 * (t0 + (t1 - t0) * u) - PALM_IN + o);
  };
  // A glove's back panel, or the bare back's knuckle row lit.
  add(PALM_B, sheet(-0.018, 0.019, [-0.028, -0.04, -0.072], back(0.0005), s), glove !== undefined ? lighter(glove, 0.22) : lighter(skin, 0.06));
  // The knuckles' ridge across the back, over the fingers' first joints (so their ends never
  // show as shards when they bend), and a seam across the back panel.
  const kr = loft([[0.035, 0.0085, 0.008, 0], [-0.036, 0.0085, 0.008, 0]], 6, true, true);
  kr.rotateZ(Math.PI / 2); kr.translate(0.001, -0.08, s * 0.004);
  add(PALM_B, kr, glove !== undefined ? lighter(glove, 0.3) : hc);
  add(PALM_B, sheet(-0.019, 0.019, [-0.0275, -0.0325], back(0.0009), s), glove !== undefined ? darker(glove, 0.8) : darker(skin, 0.92));
  // The thumb's root, the ball of the thumb: from the palm's heel to the thumb's long bone, its
  // top corners on the palm and its bottom on the thumb, so it stretches over the joint and no
  // gap opens however the thumb turns.
  {
    const ty = -THUMB.y, tz = -s * THUMB.z, ry = ty + 0.016, by = ty - 0.014;
    // Its rings well inside the palm and the thumb, so its sides stay under them as it bends.
    // The thumb's long bone never twists (its turn is taken on its end, boneLocal): twisted with
    // it, the sides crossed and stood out as shards.
    // Its top in from the heel's side and closed, so no rim of it shows past the palm.
    const g = loft([[ry, 0.011, 0.0095, tz], [by, THUMB.hw[0] * 0.72, THUMB.ht[0] * 0.72, tz]], 6, true, false);
    const pos = g.getAttribute('position') as THREE.BufferAttribute, w = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) < (ry + by) / 2) { w[i] = 1; pos.setXYZ(i, pos.getX(i) - 0.003, pos.getY(i) - ty, pos.getZ(i) - tz); } else pos.setX(i, pos.getX(i) + 0.012);
    }
    add(PALM_B, g, hc, { a: PALM_B, b: THUMB_B, w });
  }
  // The thumb: its long bone, then its two.
  for (let k = 0; k < 3; k++) add(THUMB_B + k, phalanx(THUMB.len[k], THUMB.hw[k], THUMB.ht[k], k === 0 ? 'thumb' : k === 1 ? 'tmid' : 'tip'), k === 2 && glove !== undefined ? skin : hc);
  // The fingers: a fingerless glove leaves the last two bones bare, a band of skin across the
  // fist that reads at the game's zoom.
  FINGERS.forEach((d, f) => {
    for (let k = 0; k < 3; k++) {
      const sc = [1, 0.9, 0.82][k];
      add(FINGER_B(f) + k, phalanx(d.len[k], d.hw * sc, d.ht * sc, k === 0 ? 'first' : k === 1 ? 'mid' : 'tip'), k > 0 && glove !== undefined ? skin : hc);
    }
  });
  // The cuff's lining: round the forearm from the cuff's top to past its end, closed under it,
  // on the forearm. A hard bend folds the cuff's inside wall over on itself, and the forearm
  // showed through the fold; now the lining shows there, the cuff's own colour.
  add(FORE_B, loft([[bt - 0.002, 0.0272, 0.0232, 0], [-0.004, 0.0268, 0.0228, 0]], 8, false, true, CUFF), band);
  return { parts, bone, vb };
}

// ---- Poses. A pose from joint angles; the presets and the poses that close round a section.
export const pose = (): Float32Array => new Float32Array(POSE);
const clampJ = (p: Float32Array) => {
  for (let f = 0; f < 4; f++) for (let k = 0; k < 3; k++) p[F0 + 3 * f + k] = Math.max(k ? 0 : -0.2, Math.min(LIMIT[k], p[F0 + 3 * f + k]));
  p[TB] = Math.max(-0.2, Math.min(TLIMIT[0], p[TB])); p[TM] = Math.max(-0.1, Math.min(TLIMIT[1], p[TM])); p[TI] = Math.max(-0.25, Math.min(TLIMIT[2], p[TI]));
  return p;
};
// A finger curled c (0 straight .. 1 a fist): its three joints together, the middle one most.
const CURL = [1.45, 1.72, 1.0];
// The thumb's place for each way it holds (FingerPose.thumb): wrapped round over the fingers,
// laid along the handle, opposed to the fingertips (a pinch), pressed to a ball's side: out,
// over, turned.
const THUMB_WAY = [[0.7, 1.0, 1.6], [0.45, 0.55, 0.2], [0.7, 0.95, 0.95], [0.8, 0.4, 1.2]];
// A pose from curls (thumb..little), spread and the thumb's way: no handle to close round.
export function curlPose(curl: ArrayLike<number>, spread: number, thumb: number, out = pose()): Float32Array {
  let m = 0;
  for (let f = 0; f < 4; f++) {
    const c = curl[f + 1];
    m += c / 4;
    for (let k = 0; k < 3; k++) out[F0 + 3 * f + k] = c * CURL[k];
  }
  out[PHI] = 0.1 + 0.22 * m; out[SPREAD] = spread;
  const w = THUMB_WAY[thumb] ?? THUMB_WAY[0], c = curl[0];
  out[TA] = w[0]; out[TB] = w[1] * (0.5 + 0.5 * c); out[TG] = w[2]; out[TM] = 0.55 * c; out[TI] = 0.75 * c;
  return clampJ(out);
}

// What a hand closes round, in its own space (metres): a rounded box along x through
// (0, -w, 0), hy across towards the wrist, hz across the palm's normal, its corners r round;
// or a ball of radius r there (hy, hz 0).
export interface Held { hy: number; hz: number; r: number; ball?: boolean }
// How deep point p is in what is held at (0, -w, 0) (negative inside).
function heldDist(h: Held, w: number, p: THREE.Vector3): number {
  const y = p.y + w, z = p.z;
  if (h.ball) return Math.hypot(p.x, y, z) - h.r;
  const dy = Math.abs(y) - (h.hy - h.r), dz = Math.abs(z) - (h.hz - h.r);
  return Math.hypot(Math.max(dy, 0), Math.max(dz, 0)) + Math.min(Math.max(dy, dz), 0) - h.r;
}
// How far a rounded box reaches out along unit (0, ny, nz).
const support = (h: Held, ny: number, nz: number) => (h.ball ? h.r : (h.hy - h.r) * Math.abs(ny) + (h.hz - h.r) * Math.abs(nz) + h.r);

// Where the palm sits on what it holds: the handle across the palm just above the knuckles,
// the palm bent back at the wrist so the handle's middle is on the forearm's line; w: from
// the wrist to the handle's middle.
function seatOn(h: Held): { phi: number; w: number } {
  const u = Math.max(0.035, FINGERS[1].y - (h.ball ? h.r * 0.75 : h.hy) - 0.004);
  let phi = 0.3;
  for (let i = 0; i < 6; i++) phi = Math.atan2(PALM_IN + support(h, Math.sin(phi), Math.cos(phi)), u);
  const n = PALM_IN + support(h, Math.sin(phi), Math.cos(phi));
  return { phi, w: Math.hypot(u, n) };
}

// The points of bone b's piece tested against what is held (its own space): along its axis to
// the rounded end, and the half thickness round them.
function probes(b: number): { pts: THREE.Vector3[]; r: number } {
  if (b >= FINGER_B(0)) {
    const f = Math.floor((b - FINGER_B(0)) / 3), k = (b - FINGER_B(0)) % 3, d = FINGERS[f], sc = [1, 0.9, 0.82][k], l = d.len[k];
    const ht = d.ht * sc;
    return { pts: [0, 0.3, 0.6, 0.85, 1].map((u) => new THREE.Vector3(0, -u * l, 0)).concat(new THREE.Vector3(0, -l - ht * 0.45, 0)), r: ht * 1.02 };
  }
  const k = b - THUMB_B, l = THUMB.len[k], ht = Math.max(THUMB.ht[k], THUMB.hw[k] * 0.9);
  return { pts: [0, 0.35, 0.7, 1].map((u) => new THREE.Vector3(0, -u * l, 0)).concat(new THREE.Vector3(0, -l - ht * 0.5, 0)), r: ht * 1.02 };
}
const PROBES = Array.from({ length: BONES }, (_, b) => (b >= THUMB_B && b < FORE_B ? probes(b) : null));

// A bone's piece's distance from what is held, and from other pieces (capsules a-b of radius
// r in the hand's space, for the thumb over the fingers).
const PV = new THREE.Vector3(), SEG = new THREE.Vector3(), CL = new THREE.Vector3();
function boneDist(M: THREE.Matrix4, b: number, h: Held | null, w: number, caps: [THREE.Vector3, THREE.Vector3, number][]): number {
  const pr = PROBES[b]!;
  let d = Infinity;
  for (const q of pr.pts) {
    PV.copy(q).applyMatrix4(M);
    if (h) d = Math.min(d, heldDist(h, w, PV) - pr.r);
    for (const [a, e, r] of caps) {
      SEG.subVectors(e, a);
      const u = Math.max(0, Math.min(1, CL.subVectors(PV, a).dot(SEG) / Math.max(1e-9, SEG.lengthSq())));
      d = Math.min(d, PV.distanceTo(CL.copy(a).addScaledVector(SEG, u)) - r - pr.r);
    }
  }
  return d;
}

// Closes a chain of joints (indices j into p, bones b) round what is held, joint by joint: all
// bend together (by rate) until a piece touches; then that piece's joint and those before it
// stop and the rest go on, to each joint's limit (max). Contact: within GAP.
const GAP = 0.0004, STEP = 0.005;
const MS = matrices();
function close(s: number, p: Float32Array, j: number[], b: number[], max: number[], rate: number[], h: Held | null, w: number, caps: [THREE.Vector3, THREE.Vector3, number][] = []): void {
  const stop = j.map(() => false), was = j.map(() => 0);
  for (let it = 0; it < 900; it++) {
    let moved = false;
    for (let k = 0; k < j.length; k++) {
      was[k] = p[j[k]];
      if (!stop[k] && p[j[k]] < max[k]) { p[j[k]] = Math.min(max[k], p[j[k]] + STEP * rate[k]); moved = true; }
    }
    if (!moved) return;
    handMatrices(s, p, MS);
    let hit = -1;
    for (let k = 0; k < b.length; k++) if (boneDist(MS[b[k]], b[k], h, w, caps) < GAP) hit = k;
    if (hit < 0) continue;
    for (let k = 0; k <= hit; k++) { p[j[k]] = was[k]; stop[k] = true; }
  }
}

// Closes a hand round what it holds: the palm seated on it, each finger joint by joint until
// its pieces touch, the index no further than idx of the others (on a trigger), the thumb
// (its way: 0 round over the fingers, 1 along the handle, 2 opposed) onto the handle or the
// fingers. Solved on the left hand: the right's joints turn the other way by its side, so the
// same angles serve both.
export function closeOn(h: Held, thumb: number, idx = 1, spread = 0): { p: Float32Array; w: number } {
  const { phi, w } = seatOn(h), p = pose(), s = 1;
  p[PHI] = phi; p[SPREAD] = spread;
  const max = [LIMIT[0], LIMIT[1], LIMIT[2]];
  for (let f = 0; f < 4; f++) {
    const j = [F0 + 3 * f, F0 + 3 * f + 1, F0 + 3 * f + 2], b = [FINGER_B(f), FINGER_B(f) + 1, FINGER_B(f) + 2];
    close(s, p, j, b, f === 0 ? max.map((m) => m * idx) : max, [1, 1.1, 0.75], h, w);
  }
  // The thumb, kept off the fingers' pieces.
  handMatrices(s, p, MS);
  const caps: [THREE.Vector3, THREE.Vector3, number][] = [];
  for (let f = 0; f < 4; f++) for (let k = 0; k < 3; k++) {
    const bb = FINGER_B(f) + k, d = FINGERS[f], l = d.len[k];
    caps.push([new THREE.Vector3().applyMatrix4(MS[bb]), new THREE.Vector3(0, -l, 0).applyMatrix4(MS[bb]), d.ht * [1, 0.9, 0.82][k]]);
  }
  // Its long bone set by the way it holds, turned further over until clear of the handle and
  // the fingers; then its two joints closed onto them.
  const way = THUMB_WAY[thumb];
  p[TA] = way[0]; p[TB] = way[1]; p[TG] = way[2]; p[TM] = 0; p[TI] = 0;
  for (let k = 0; k < 40; k++) {
    handMatrices(s, p, MS);
    if (boneDist(MS[THUMB_B], THUMB_B, h, w, caps) >= GAP || p[TB] >= TLIMIT[0]) break;
    p[TB] += 0.03;
  }
  close(s, p, [TM, TI], [THUMB_B + 1, THUMB_B + 2], thumb === 1 ? [0.25, 0.3] : [TLIMIT[1], TLIMIT[2]], [1, 1.2], h, w, caps);
  return { p: clampJ(p), w };
}

// A fist with nothing in it: the fingers closed round a rod no thicker than a finger, the
// thumb wrapped over them; raise: a finger left straight (the taunt's, a point).
const FIST: Held = { hy: 0.008, hz: 0.008, r: 0.0072 };
function fistPose(raise = -1): Float32Array {
  const p = closeOn(FIST, 0).p;
  if (raise >= 0) { p[F0 + 3 * raise] = -0.05; p[F0 + 3 * raise + 1] = 0.02; p[F0 + 3 * raise + 2] = 0.02; }
  return p;
}

// What each shape closes round: the gun hand's grip (a pistol's, a stock's wrist, a hilt), a
// fore-end or a greatsword's hilt, the other hand's fist, a grenade.
export const HELD: (Held | null)[] = [];
HELD[Grip] = { hy: 0.0195, hz: 0.0205, r: 0.009 };
HELD[Wide] = { hy: 0.022, hz: 0.022, r: 0.013 };
HELD[Cup] = { hy: 0.034, hz: 0.036, r: 0.022 };
HELD[Ball] = { hy: 0, hz: 0, r: 0.0345, ball: true };
HELD[Open] = HELD[Finger] = null;
// What is held as the hand built at 1 sees it (the hand is drawn HAND_S larger).
export const unscaled = (h: Held): Held => ({ hy: h.hy / HAND_S, hz: h.hz / HAND_S, r: h.r / HAND_S, ball: h.ball });
// Each shape's pose and its w (the wrist to what it closes round, the hand at 1).
const SHAPE: { p: Float32Array; w: number }[] = [];
SHAPE[Grip] = closeOn(unscaled(HELD[Grip]!), 0, 0.78);
SHAPE[Wide] = closeOn(unscaled(HELD[Wide]!), 0);
SHAPE[Cup] = closeOn(unscaled(HELD[Cup]!), 0, 1, 0);
SHAPE[Ball] = closeOn(unscaled(HELD[Ball]!), 3, 1, 1.8);
SHAPE[Open] = { p: curlPose([0.15, 0.12, 0.17, 0.22, 0.28], 0.25, 1), w: 0.055 };
SHAPE[Finger] = { p: fistPose(1), w: 0.06 };
SHAPE[Open].p[PHI] = 0.05;
// Shape k's pose (shared: copy before changing it).
export const shapePose = (k: number): Float32Array => (SHAPE[k] ?? SHAPE[Open]).p;
export const fist = fistPose;

// From the wrist to the palm's centre (what it closes round), in the hero's units.
export const handReach = (shape: number): number => (SHAPE[shape] ?? SHAPE[Open]).w * K * HAND_S;

// One hand's parts in its own space, at the survivor's scale, posed in shape (or pose p).
export function handParts(s: number, shape: number, skin: number, glove?: number, p?: ArrayLike<number>): Part[] {
  const { parts, bone, vb } = handPieces(s, skin, glove), M = handMatrices(s, p ?? shapePose(shape), matrices());
  parts.forEach((pt, i) => {
    const v = vb[i];
    if (!v) { pt.geo.applyMatrix4(M[bone[i]]); return; }
    const pos = pt.geo.getAttribute('position') as THREE.BufferAttribute;
    for (let k = 0; k < pos.count; k++) {
      TV.fromBufferAttribute(pos, k);
      QV.copy(TV).applyMatrix4(M[v.b]).multiplyScalar(v.w[k]);
      TV.applyMatrix4(M[v.a]).multiplyScalar(1 - v.w[k]).add(QV);
      pos.setXYZ(k, TV.x, TV.y, TV.z);
    }
  });
  for (const pt of toScale(parts)) pt.geo.scale(HAND_S, HAND_S, HAND_S);
  return parts;
}

// What a hand carries for a moment, in the hand's space at the palm's centre: a grenade, a
// pistol magazine, a shotshell, an SMG's curved magazine, a rifle's rounds, a short belt of
// rounds, a rocket. Shared by every survivor; each sized to the fingers closed round it.
export const PROP_GRENADE = 0, PROP_MAG = 1, PROP_SHELL = 2, PROP_SMG = 3, PROP_ROUNDS = 4, PROP_BELT = 5, PROP_ROCKET = 6;
export function propGeos(): THREE.BufferGeometry[] {
  const OL = PAL.olive, BR = 0xb08a40, STEEL = 0x3a3d3e;
  const at = (shape: number, ps: Part[]) => { const g = merge(toScale(ps)); g.translate(0, -handReach(shape), 0); return g; };
  return [
    at(Ball, [part(sphere(0.029, 6, 4), OL, 0, 0, 0, 0, 0, 0, 1, 1.15, 1), part(new THREE.BoxGeometry(0.012, 0.05, 0.016), 0x6a6a60, 0.026, -0.006, 0)]),
    at(Grip, [part(new THREE.BoxGeometry(0.026, 0.1, 0.03), STEEL, 0, -0.035, 0), part(new THREE.BoxGeometry(0.03, 0.008, 0.034), 0x2a2824, 0, -0.088, 0)]),
    at(Grip, [part(new THREE.BoxGeometry(0.07, 0.022, 0.022), 0x8e3220, 0.012, 0, 0), part(new THREE.BoxGeometry(0.018, 0.024, 0.024), BR, -0.03, 0, 0)]),
    at(Grip, [part(new THREE.BoxGeometry(0.03, 0.15, 0.028), 0x2e302f, 0, -0.05, 0, 0, 0, 0.2)]),
    at(Grip, [part(new THREE.BoxGeometry(0.05, 0.012, 0.03), BR, 0.004, 0, 0)]),
    at(Grip, [part(new THREE.BoxGeometry(0.03, 0.12, 0.014), BR, 0, -0.06, 0), part(new THREE.BoxGeometry(0.034, 0.12, 0.006), STEEL, 0, -0.06, 0.01)]),
    at(Wide, [part(new THREE.CylinderGeometry(0.04, 0.04, 0.26, 8), OL, 0.05, 0, 0, 0, 0, Math.PI / 2), part(new THREE.ConeGeometry(0.04, 0.09, 8), 0x55553a, 0.225, 0, 0, 0, 0, -Math.PI / 2)]),
  ];
}


// A hand's state across frames: the way from its palm to its wrist and the axis it closes
// round (kept, so a pose that leaves them undecided does not flip them), the wrist's bend off
// square to that axis last set (radians, positive towards the thumb), and how far past the
// arm's reach its wrist was. A hand holding a weapon keeps its roll round the handle against the
// weapon from frame to frame (yw: the way to its wrist in the weapon's space; on: whether it held
// it), turning there at most turn radians a frame: a fist does not spin round what it grips, so
// a blade snapped round in a frame takes the hand with it and the arm follows.
export interface HandState { y: THREE.Vector3; a: THREE.Vector3; dev: number; reach: number; yw: THREE.Vector3; yw0: THREE.Vector3; y0: THREE.Vector3; a0: THREE.Vector3; on: boolean; on0: boolean; turn: number }
export const handState = (): HandState => ({ y: new THREE.Vector3(0, 1, 0), a: new THREE.Vector3(1, 0, 0), dev: 0, reach: 0, yw: new THREE.Vector3(0, 1, 0), yw0: new THREE.Vector3(0, 1, 0), y0: new THREE.Vector3(0, 1, 0), a0: new THREE.Vector3(1, 0, 0), on: false, on0: false, turn: 0.3 });
// Called once a frame before a hand is placed: what it held the frame before, and how far it
// may turn round the handle in this one.
export function handsFrame(st: HandState, dt: number): void {
  st.yw0.copy(st.yw); st.y0.copy(st.y); st.a0.copy(st.a); st.on0 = st.on; st.on = false;
  st.turn = Math.max(0.12, Math.min(1.2, dt * 14));
}

const E = new THREE.Vector3(), F = new THREE.Vector3(), W = new THREE.Vector3(), Z = new THREE.Vector3();
const YG = new THREE.Vector3(), YF = new THREE.Vector3(), AF = new THREE.Vector3(), AU = new THREE.Vector3();
const QW = new THREE.Quaternion(), QT = new THREE.Quaternion(), KEEP = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), QL = new THREE.Quaternion();
const ELBOW = new THREE.Vector3();
// out: v less its part along unit n, made unit; fallback where nothing is left.
function across(out: THREE.Vector3, v: THREE.Vector3, n: THREE.Vector3, fallback: THREE.Vector3): THREE.Vector3 {
  out.copy(v).addScaledVector(n, -v.dot(n));
  const l = out.length();
  if (l > 1e-4) return out.multiplyScalar(1 / l);
  out.copy(fallback).addScaledVector(n, -fallback.dot(n));
  return out.lengthSq() > 1e-8 ? out.normalize() : out.set(n.y, n.z, n.x);
}

// The hand's frame, from the elbow at e: holding (g 1), the handle exactly along a and the
// wrist across it towards the elbow, the palm rolling round the handle to face it; free (g 0),
// the hand straight on with the forearm, turned round it towards a from where it was, so it
// never flips. Between, the two blended.
function frame(st: HandState, p: THREE.Vector3, a: THREE.Vector3, g: number, e: THREE.Vector3, wq: THREE.Quaternion | null): void {
  F.subVectors(e, p);
  YF.copy(F).normalize();
  if (g > 0) {
    // Where the forearm runs nearly along the handle, the wrist's way is kept from before.
    const n = F.length() * Math.sqrt(Math.max(0, 1 - YF.dot(a) ** 2));
    across(YG, F, a, st.y);
    if (n < 0.06) across(YG, Z.copy(YG).lerp(st.y, 1 - n / 0.06), a, st.y);
    // Held the frame before too: no further round the handle from where it was than turn.
    // Taking hold, from where it was in the torso.
    if (g >= 1) {
      if (wq && st.on0) Z.copy(st.yw0).applyQuaternion(wq); else Z.copy(st.y0);
      across(W, Z, a, YG);
      const c = Math.max(-1, Math.min(1, W.dot(YG))), ang = Math.acos(c);
      if (ang > st.turn) {
        Z.crossVectors(W, YG);
        QT.setFromAxisAngle(Z.dot(a) >= 0 ? a : Z.copy(a).negate(), st.turn);
        YG.copy(W).applyQuaternion(QT);
      }
    }
  }
  // The free hand carried round with the forearm from where it was, then turned towards a.
  QT.setFromUnitVectors(st.y, YF);
  AF.copy(st.a).applyQuaternion(QT);
  across(AU, a, YF, AF);
  across(AF, AF.lerp(AU, 0.25), YF, a);
  if (g >= 1) { st.y.copy(YG); st.a.copy(a); return; }
  if (g > 0) { st.y.copy(YF).lerp(YG, g).normalize(); across(st.a, AU.copy(AF).lerp(a, g), st.y, AF); }
  else { st.y.copy(YF); st.a.copy(AF); }
  // Not holding: the hand turns no faster than twice turn from the frame before, whatever the
  // arm does (a target that jumps, an axis turned end for end).
  cap(st.y, st.y0, st.turn * 2);
  cap(st.a, st.a0, st.turn * 2);
  across(st.a, st.a, st.y, AF);
}
// Turns unit v back towards v0 until it is at most max radians from it.
function cap(v: THREE.Vector3, v0: THREE.Vector3, max: number): void {
  const ang = v.angleTo(v0);
  if (ang <= max) return;
  Z.crossVectors(v0, v);
  if (Z.lengthSq() < 1e-8) Z.set(v0.y, v0.z, v0.x).cross(v0);
  QT.setFromAxisAngle(Z.normalize(), max);
  v.copy(v0).applyQuaternion(QT);
}

// Puts a hand's palm on p (the arm's space, the torso's), closed round axis a (g 1) or free
// (g 0), the arm reaching it by IK with its elbow towards pole: the wrist is set back from the
// palm, the arm reaches the wrist, and the hand is turned on it. Two passes, the second from
// the elbow the first found. ua, fa: the upper arm's and the forearm's lengths as built.
export function placeHand(upper: THREE.Object3D, lower: THREE.Object3D, hand: THREE.Object3D, st: HandState, p: THREE.Vector3, a: THREE.Vector3, g: number, shape: number, pole: THREE.Vector3, wq: THREE.Quaternion | null = null, ua = UPPER, fa = WRIST): void {
  const w = handReach(shape);
  ELBOW.set(0, -ua, 0);
  if (g > 0.999) g = 1;
  for (let pass = 0; pass < 2; pass++) {
    E.copy(ELBOW).applyQuaternion(upper.quaternion).add(upper.position);
    // The first pass starts from the axis it was left at, so a free hand turns smoothly.
    if (pass === 0) { const keep = KEEP.copy(st.a); frame(st, p, a, g, E, wq); if (g < 1) st.a.copy(keep); }
    else frame(st, p, a, g, E, wq);
    W.copy(p).addScaledVector(st.y, w);
    // A hand not fully on something never reaches into the body: its wrist goes out to the side.
    if (g < 1) outOfBody(W, Math.min(1, 2 - 2 * g));
    ik2(upper, lower, ua, fa, W, bestPole(upper.position, W, st.a, pole, g > 0, ua, fa));
  }
  // The wrist's bend: the forearm's angle off square to the handle, positive towards the thumb.
  E.copy(ELBOW).applyQuaternion(upper.quaternion).add(upper.position);
  F.subVectors(E, W).normalize();
  st.dev = Math.asin(Math.max(-1, Math.min(1, F.dot(st.a))));
  st.reach = W.distanceTo(upper.position) - (ua + fa - 0.002);
  st.on = g >= 1 && wq !== null;
  if (st.on) st.yw.copy(st.y).applyQuaternion(QW.copy(wq!).invert());
  // The hand's turn in the arm's space, then in the forearm's.
  Z.crossVectors(st.a, st.y);
  M.makeBasis(st.a, st.y, Z);
  Q.setFromRotationMatrix(M);
  QL.copy(upper.quaternion).multiply(lower.quaternion).invert();
  hand.quaternion.copy(QL.multiply(Q));
}

// The wrist bends towards the little finger as far as about 45 degrees, towards the thumb about
// 20 (radians). A hand's dev is positive towards the thumb: the forearm leaning towards it.
export const ULNAR = 0.8, RADIAL = 0.35;
// The torso's volume in its own space (the torso's units, origin at the waist), grown by an
// arm's radius: an upright elliptic cylinder, ax deep and az wide, from y0 to y1. An elbow or
// forearm inside it is inside the body.
export const BODY = { ax: 0.15 * K, az: 0.2 * K, y0: -0.22 * K, y1: 0.42 * K };
// The same for the survivor being posed, its build scale baked in (hero/rig.ts): set by
// setBuild before its hands are placed.
const BB = { ...BODY };
export function setBuild(s: THREE.Vector3): void {
  BB.ax = BODY.ax * s.x; BB.az = BODY.az * s.z; BB.y0 = BODY.y0 * s.y; BB.y1 = BODY.y1 * s.y;
}
// How deep a point is inside the body's volume, in its units (0 outside).
export function inBody(p: THREE.Vector3): number {
  const e = Math.hypot(p.x / BB.ax, p.z / BB.az);
  return Math.max(0, Math.min((1 - e) * BB.ax, p.y - BB.y0, BB.y1 - p.y));
}
// How far forward a palm at p must go so that the hand and the forearm behind it are clear of
// the body: room of m all round it (the torso's units).
export function clearAhead(p: THREE.Vector3, m: number): number {
  if (p.y <= BB.y0 - m || p.y >= BB.y1 + m) return 0;
  const ax = BB.ax + m, az = BB.az + m, z = p.z / az;
  if (Math.abs(z) >= 1) return 0;
  return Math.max(0, ax * Math.sqrt(1 - z * z) - p.x);
}
// The same for a hand reached from the shoulder at s: an arm nearly straight across the body
// cannot bend round it, so the line from the shoulder must clear it too, less how far the elbow
// can stand off that line.
export function clearReach(p: THREE.Vector3, s: THREE.Vector3, m: number, ua = UPPER, fa = WRIST): number {
  const len = Math.min(p.distanceTo(s), ua + fa);
  const cosA = Math.min(1, Math.max(-1, (ua * ua + len * len - fa * fa) / (2 * ua * len)));
  const off = ua * Math.sqrt(1 - cosA * cosA);
  let push = clearAhead(p, m);
  for (const f of [0.5, 0.7, 0.85]) {
    PB.copy(s).lerp(p, f);
    push = Math.max(push, (clearAhead(PB, m) - off) / f);
  }
  return push;
}
// Moves p out to the body's side, by the shortest way round, where it is inside it.
// u of the way.
function outOfBody(p: THREE.Vector3, u: number): void {
  const e = Math.max(1e-4, Math.hypot(p.x / BB.ax, p.z / BB.az));
  if (p.y <= BB.y0 || p.y >= BB.y1 || e >= 1.15) return;
  if (e <= 1e-4) p.z = 1e-4;
  const k = 1 + (1.15 / e - 1) * u;
  p.x *= k; p.z *= k;
}
const PB = new THREE.Vector3(), PO = new THREE.Vector3(), PD = new THREE.Vector3(), PN = new THREE.Vector3(), PE = new THREE.Vector3(), QP = new THREE.Quaternion();
// The elbow's pole for an arm from the shoulder at s to the wrist at w with the hand closed round
// axis a: the given pole turned round the reach by up to 105 degrees. First the elbow and the
// forearm stay out of the body; then the elbow hangs as low as it can; then the wrist bends no
// further sideways than it can.
function bestPole(s: THREE.Vector3, w: THREE.Vector3, a: THREE.Vector3, pole: THREE.Vector3, held: boolean, ua: number, fa: number): THREE.Vector3 {
  PD.subVectors(w, s);
  const len = Math.min(Math.max(PD.length(), 0.02), ua + fa - 0.002);
  PD.normalize();
  const cosA = Math.min(1, Math.max(-1, (ua * ua + len * len - fa * fa) / (2 * ua * len))), sinA = Math.sqrt(1 - cosA * cosA);
  // The lowest the elbow can be on its circle: an elbow hangs unless something lifts it.
  const r = ua * sinA, low = s.y + PD.y * ua * cosA - r * Math.sqrt(Math.max(0, 1 - PD.y * PD.y));
  let best = 1e9, bestPhi = 0;
  for (let i = -10; i <= 10; i++) {
    const phi = i * 0.175;
    QP.setFromAxisAngle(PD, phi);
    PN.copy(pole).applyQuaternion(QP).addScaledVector(PD, -pole.dot(PD));
    if (PN.lengthSq() < 1e-8) continue;
    PN.normalize();
    PE.copy(s).addScaledVector(PD, ua * cosA).addScaledVector(PN, ua * sinA);
    // The elbow and the forearm kept out of the body, before anything else.
    let body = 0;
    for (let k = 0; k < 3; k++) body = Math.max(body, inBody(PB.copy(PE).lerp(w, k * 0.35)));
    const lift = r > 1e-4 ? (PE.y - low) / r : 0;
    PE.sub(w).normalize();
    const dev = Math.asin(Math.max(-1, Math.min(1, PE.dot(a))));
    const cost = 40 * body + 0.5 * lift + (held ? 1 : 0) * (Math.max(0, dev - RADIAL) + Math.max(0, -dev - ULNAR) + 0.01 * Math.abs(dev)) + 0.01 * Math.abs(phi);
    if (cost < best) { best = cost; bestPhi = phi; }
  }
  return PO.copy(pole).applyQuaternion(QP.setFromAxisAngle(PD, bestPhi));
}

// Where the palm's centre and the handle's axis are, in the arm's space, for a hand placed by
// placeHand (for the test, and for anything held in the hand).
export function palmOf(upper: THREE.Object3D, lower: THREE.Object3D, hand: THREE.Object3D, shape: number, out: THREE.Vector3, axis?: THREE.Vector3): THREE.Vector3 {
  upper.updateMatrix(); lower.updateMatrix(); hand.updateMatrix();
  M.copy(upper.matrix).multiply(lower.matrix).multiply(hand.matrix);
  out.set(0, -handReach(shape), 0).applyMatrix4(M);
  if (axis) axis.set(1, 0, 0).transformDirection(M);
  return out;
}
