// REACT (build spec 3.7): being hit, going down, lying downed, getting up, kneeling to search or
// revive, held, thrown and stunned.
//
// A whole-body reaction is a pose of its own (facing, tilt, the hips' place, the spine and head,
// both legs) laid over LOCO's by a weight that eases on hero/math.ts springs, so each one leaves
// from whatever pose the figure was in and hands back to the gait the same way. The fall and the
// getting up are keyed poses played on the page's clock through Hermite tracks (math.ts track):
// the knees buckle, the hips sit down, the back goes down; the back comes up to sitting, the legs
// fold under onto one knee, the body stands. Once posed, the figure is put on the ground: the
// lowest point of its meshes, posed as compose will pose them, at y 0, so a knee, a sole or a
// back touches the ground and nothing goes into it.
//
// A hit is an impulse into springs on the chest and the head away from the blow, the knees
// giving a little over feet that stay planted; the legs keep walking.
import * as THREE from 'three/webgpu';
import { THROW_FLIGHT } from '../../../protocol';
import { Open } from '../../heroHands';
import { HIP, WAIST } from '../../heroKit';
import { rigOf } from '../grips';
import { Crit, type Key, Under, noise1, smoother, track, wrapPi } from '../math';
import { addRot, clamp01, toward } from '../port';
import { Ch, J, type Layer, type Move, type MoveCtx, Space } from '../types';
import { hash } from './idle';

type V3 = THREE.Vector3;
const TAU = Math.PI * 2;

// A pose as numbers (so keys can be tracked): facing (rad, world), tilt (rad, top toward the
// facing), the hips' joint centre (Root, the group's units), spine and head turns (roll, yaw
// against the facing, pitch: z, + leans back), each leg's thigh and shin turns (in the hips' plane)
// and the boot's pitch on the shin (toe up +). Legs L then R.
const A = 0, T = 1, HX = 2, HY = 3, HZ = 4, SR = 5, SY = 6, SP = 7, NR = 8, NY = 9, NP = 10;
const THL = 11, SHL = 12, FTL = 13, THR = 14, SHR = 15, FTR = 16, NP_ = 17;
type Pose = number[];
const pose = (): Pose => new Array(NP_).fill(0);

// A leg's turns (thigh, shin) that put the ankle at (x, y) from the hip in the leg's own plane (x
// forward, y up, the hips' frame), the knee forward; as far as it reaches.
function ik(R: { thigh: number; shin: number }, x: number, y: number, out: number[], o: number): void {
  const Tl = R.thigh, Sl = R.shin, r = Math.max(Math.abs(Tl - Sl) + 0.02, Math.min(Tl + Sl - 0.004, Math.hypot(x, y)));
  const g = Math.acos(clamp01((Tl * Tl + Sl * Sl - r * r) / (2 * Tl * Sl) * 0.5 + 0.5) * 2 - 1);
  const al = Math.atan2(x, -y), de = Math.acos(Math.max(-1, Math.min(1, (Tl * Tl + r * r - Sl * Sl) / (2 * Tl * r))));
  out[o] = al + de; out[o + 1] = -(Math.PI - g);
}
// A point (X forward, Y up) of the facing's plane in a body tilted t: in the hips' frame.
const locX = (X: number, Y: number, t: number) => X * Math.cos(t) - Y * Math.sin(t);
const locY = (X: number, Y: number, t: number) => X * Math.sin(t) + Y * Math.cos(t);

// Mesh points of a group (its own meshes, not its children's groups), a few dozen at most.
function pointsOf(o: THREE.Object3D, extra?: THREE.Object3D): Float32Array {
  const pts: number[] = [];
  const take = (g: THREE.Object3D, pre?: THREE.Matrix4) => {
    for (const c of g.children) {
      const m = c as THREE.Mesh;
      if (!m.isMesh || !m.geometry) continue;
      const a = m.geometry.getAttribute('position');
      m.updateMatrix();
      const n = a.count, step = Math.max(1, Math.floor(n / 64));
      for (let i = 0; i < n; i += step) { V.fromBufferAttribute(a, i).applyMatrix4(m.matrix); if (pre) V.applyMatrix4(pre); pts.push(V.x, V.y, V.z); }
    }
  };
  take(o);
  if (extra) { extra.updateMatrix(); take(extra, extra.matrix); }
  return new Float32Array(pts);
}

interface Pts { hips: Float32Array; torso: Float32Array; head: Float32Array; leg: Float32Array[][] }

interface S {
  pts: Pts | null;
  // hits: the chest's and head's springs (pitch back, roll), the knees' give, the off hand off
  chP: Under; chR: Under; hdP: Under; hdR: Under; dip: Under; stg: Under; hits: number; offAt: number; heavy: number; hitAt: number; hitSide: number; hitHv: number; hitKnown: boolean;
  // the fall and the getting up: their keys, the lying pose, the fall's heading (rad)
  fall: Key[]; up: Key[]; lie: Pose; hd: number; was: boolean; life: Crit; shift: Crit; shiftN: number; reachN: number;
  // kneeling, stunned, the weapon put away, held or thrown, landing
  kneel: Crit; stun: Crit; stow: Crit; ground: Crit; flail: number; wide: number; landAt: number; air: boolean;
  look: Crit; lookN: number; prop: Crit; kf: number; ord: number; upT: number; heldWas: boolean; dropAt: number;
  P: Pose; W: Pose; tmp: number[]; cf: Crit[]; gc: Crit;
}

const V = new THREE.Vector3(), V2 = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), AX = new THREE.Vector3();
const E = new THREE.Euler(), M = new THREE.Matrix4(), MT = new THREE.Matrix4(), ML = new THREE.Matrix4(), MI = new THREE.Matrix4();
const ONE = new THREE.Vector3(1, 1, 1), SC = new THREE.Vector3(), Z3 = new THREE.Vector3();

// The standing pose the fall leaves from and the getting up comes to: facing a, the hips over
// the root at their standing height, the legs under them.
function stand(c: MoveCtx, a: number, o: Pose): Pose {
  const R = c.rig;
  o.fill(0); o[A] = a; o[HY] = R.hip[0].y - 0.02;
  ik(R, 0.02, -(o[HY] - R.ankleH), o, THL); o[FTL] = -(o[THL] + o[SHL]);
  ik(R, -0.02, -(o[HY] - R.ankleH), o, THR); o[FTR] = -(o[THR] + o[SHR]);
  return o;
}
// Down on the right knee, the left foot flat ahead, facing a; deep: the revive's lean over the
// patient. The knee and the boots are put on the ground afterwards (ground()).
function kneel(c: MoveCtx, a: number, deep: number, o: Pose): Pose {
  const R = c.rig, t = 0.12 + 0.16 * deep;
  o.fill(0); o[A] = a; o[T] = t;
  // (the right thigh a little behind the plumb line, the knee 5 cm up: its cap on the ground)
  const thw = -0.06, kr = 0.045;
  const hy = kr + R.thigh * Math.cos(thw);
  o[HY] = hy; o[HX] = Math.cos(a) * -0.04; o[HZ] = Math.sin(a) * -0.04;
  // The right shin back, rising to the ankle so the tucked toes reach the ground.
  const ya = 0.115, psi = -Math.acos(Math.max(-1, Math.min(1, -(ya - kr) / R.shin)));
  o[THR] = thw + t; o[SHR] = psi - thw; o[FTR] = 0.25;
  // The left foot flat, a stride ahead of the hips.
  const X = 0.3 * c.rig.height, Y = R.ankleH - hy;
  ik(R, locX(X, Y, t), locY(X, Y, t), o, THL);
  o[FTL] = -(o[THL] - t + o[SHL]);
  o[SP] = -0.12 - 0.2 * deep; o[NP] = 0.3 + 0.15 * deep;
  return o;
}
// Sitting on the ground, leaning back on the hands, the knees up, facing a; the hips at (x, z).
function sit(c: MoveCtx, a: number, x: number, z: number, o: Pose): Pose {
  const R = c.rig, t = -0.5, hy = 0.13;
  o.fill(0); o[A] = a; o[T] = t; o[HX] = x; o[HY] = hy; o[HZ] = z;
  const X = 0.55 * c.rig.height, Y = R.ankleH - hy;
  ik(R, locX(X, Y, t), locY(X, Y, t), o, THL); ik(R, locX(X - 0.06, Y, t), locY(X - 0.06, Y, t), o, THR);
  o[FTL] = -(o[THL] - t + o[SHL]); o[FTR] = -(o[THR] - t + o[SHR]);
  o[SP] = -0.25; o[NP] = 0.25;
  return o;
}
// On the back, facing up (the facing a turned to the sky), the hips at (x, z); one knee drawn up
// (k 0 the left, 1 the right, between them as it shifts), the other leg out.
function lie(c: MoveCtx, a: number, x: number, z: number, k: number, o: Pose): Pose {
  const R = c.rig, t = -Math.PI / 2, hy = 0.12;
  o.fill(0); o[A] = a; o[T] = t; o[HX] = x; o[HY] = hy; o[HZ] = z;
  // (in the lying hips' frame x is up, y along the body to the head)
  const up = (o2: number, d: number) => { ik(R, R.ankleH + 0.01 - hy, -d, o, o2); };
  const tmp = [0, 0];
  up(THL, 0.5 * R.height); tmp[0] = o[THL]; tmp[1] = o[SHL];
  const bentT = tmp[0], bentS = tmp[1], outT = 0.12, outS = -0.22;
  o[THL] = bentT * (1 - k) + outT * k; o[SHL] = bentS * (1 - k) + outS * k;
  o[THR] = bentT * k + outT * (1 - k); o[SHR] = bentS * k + outS * (1 - k);
  // the sole of the bent leg's boot on the ground; the other's toes up and fallen out
  const flat = (th: number, sh: number) => -Math.PI / 2 - th - sh, loose = -0.55;
  o[FTL] = flat(o[THL], o[SHL]) * (1 - k) + loose * k; o[FTR] = flat(o[THR], o[SHR]) * k + loose * (1 - k);
  o[SP] = -0.08; o[NP] = -0.2;
  return o;
}

// The layer's pose as it stands (what LOCO and the rest wrote), as a Pose: the fall's first key.
function capture(c: MoveCtx, out: Layer, fw: number, o: Pose): Pose {
  const b = out.body, R = c.rig, a = -(b.rot[J.Pelvis]?.y ?? 0);
  const lx = b.lean.x, lz = b.lean.z, la = Math.hypot(lx, lz);
  o[A] = a; o[T] = lx * Math.cos(a) + lz * Math.sin(a);
  if (la > 1e-6) Q.setFromAxisAngle(AX.set(lz / la, 0, -lx / la), la); else Q.identity();
  V.set(0, R.hip[0].y, 0).applyQuaternion(Q).add(b.pelvisP);
  o[HX] = V.x; o[HY] = V.y; o[HZ] = V.z;
  const sp = b.rot[J.Spine], hd = b.rot[J.Head];
  o[SR] = sp?.x ?? 0; o[SY] = wrapPi((sp?.y ?? -a) + a); o[SP] = sp?.z ?? 0;
  o[NR] = hd?.x ?? 0; o[NY] = hd?.y ?? 0; o[NP] = hd?.z ?? 0;
  for (let k = 0; k < 2; k++) {
    const g = out.feet[k].fk!, j = k ? THR : THL;
    o[j] = g.thigh.z; o[j + 1] = g.shin.z;
    o[j + 2] = Math.max(-1.05, Math.min(0.52, -Math.max(-1, Math.min(1, g.thigh.z + g.shin.z)) * fw + g.foot));
  }
  return o;
}

// The pose's goals into the layer's, laid over what is there by w.
const PL = { p: new THREE.Vector3(), lx: 0, lz: 0, rp: new THREE.Vector3(), rs: new THREE.Vector3(), rh: new THREE.Vector3(), th: [0, 0], sh: [0, 0], ft: [0, 0] };
function apply(c: MoveCtx, P: Pose, w: number, out: Layer, fw: number): void {
  if (w <= 1e-4) return;
  const b = out.body, R = c.rig, a = P[A], t = P[T];
  const lx = t * Math.cos(a), lz = t * Math.sin(a);
  // the hips' centre at P's, the body's origin below it along the tilt
  const la = Math.abs(t);
  if (la > 1e-6) Q.setFromAxisAngle(AX.set(lz / la, 0, -lx / la), la); else Q.identity();
  V.set(0, R.hip[0].y, 0).applyQuaternion(Q);
  PL.p.set(P[HX] - V.x, P[HY] - V.y, P[HZ] - V.z);
  b.pelvisP.lerp(PL.p, w);
  b.lean.x += (lx - b.lean.x) * w; b.lean.z += (lz - b.lean.z) * w;
  const rot = (j: J, x: number, y: number, z: number) => {
    const r = b.rot[j] ?? (b.rot[j] = new THREE.Vector3());
    r.x += (x - r.x) * w; r.y += wrapPi(y - r.y) * w; r.z += (z - r.z) * w;
  };
  rot(J.Pelvis, 0, -a, 0); rot(J.Spine, P[SR], -a + P[SY], P[SP]); rot(J.Head, P[NR], P[NY], P[NP]);
  for (let k = 0; k < 2; k++) {
    const g = out.feet[k].fk!, o = k ? THR : THL;
    const eff = Math.max(-1.05, Math.min(0.52, -Math.max(-1, Math.min(1, g.thigh.z + g.shin.z)) * fw + g.foot));
    g.thigh.z += (P[o] - g.thigh.z) * w; g.shin.z += (P[o + 1] - g.shin.z) * w;
    const e2 = eff + (P[o + 2] - eff) * w;
    g.foot = e2 + Math.max(-1, Math.min(1, g.thigh.z + g.shin.z)) * fw;
    g.thigh.x = g.shin.x = 0;
  }
}

// The layer's body and legs as compose will pose them: the matrices of the body, hips, torso and
// head and each leg's thigh, shin and boot (Root, the group's units), into F.
const F = { body: new THREE.Matrix4(), hips: new THREE.Matrix4(), torso: new THREE.Matrix4(), head: new THREE.Matrix4(), leg: [[new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()], [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()]] };
const rotOf = (b: V3 | undefined, a: V3 | undefined, max: number) => {
  V2.set(0, 0, 0);
  if (a) { V2.copy(a); const l = V2.length(); if (l > max) V2.multiplyScalar(max / l); }
  if (b) V2.add(b);
  return E.set(V2.x, V2.y, V2.z, 'YXZ');
};
function pose3(c: MoveCtx, out: Layer): void {
  const h = c.h, q = c.cue, i = c.in, b = out.body, add = out.add;
  const lx = b.lean.x, lz = b.lean.z, la = Math.hypot(lx, lz);
  if (la > 1e-4) Q.setFromAxisAngle(AX.set(lz / la, 0, -lx / la), la); else Q.identity();
  V.copy(b.pelvisP).add(add.pelvisP!);
  F.body.compose(V, Q, SC.setScalar(b.squash));
  F.hips.multiplyMatrices(F.body, M.makeRotationFromEuler(rotOf(b.rot[J.Pelvis], add.rot![J.Pelvis], 0.35)));
  M.makeRotationFromEuler(rotOf(b.rot[J.Spine], add.rot![J.Spine], 0.5)).setPosition(h.torso.position);
  F.torso.multiplyMatrices(F.body, M);
  M.makeRotationFromEuler(rotOf(b.rot[J.Head], add.rot![J.Head], 0.6)).setPosition(h.head.position);
  F.head.multiplyMatrices(F.torso, M);
  const splay = 0.085 * q.still * (1 - q.stance) + (i.alive ? 0 : 0.2);
  const fw = i.alive && !q.sky ? (1 - q.kneel) * (1 - q.leap) * (1 - q.flail) : 0;
  const legs = [h.legL, h.legR];
  for (let k = 0; k < 2; k++) {
    const g = out.feet[k].fk!, s = k ? -splay : splay, lg = legs[k], m = F.leg[k];
    Q.setFromEuler(E.set(-s, 0, g.thigh.z, 'XYZ')); m[0].multiplyMatrices(F.hips, M.compose(lg.upper.position, Q, ONE));
    Q.setFromEuler(E.set(s, 0, g.shin.z, 'XYZ')); m[1].multiplyMatrices(m[0], M.compose(lg.lower.position, Q, ONE));
    const fp = Math.max(-1.05, Math.min(0.52, -Math.min(1, Math.max(-1, g.thigh.z + g.shin.z)) * fw + g.foot));
    Q.setFromEuler(E.set(0, 0, fp, 'XYZ')); m[2].multiplyMatrices(m[1], M.compose(lg.foot.position, Q, ONE));
  }
}
// The lowest of a part's points under matrix m (y, Root).
function low(p: Float32Array, m: THREE.Matrix4): number {
  const e = m.elements;
  let lo = 1e9;
  for (let i = 0; i < p.length; i += 3) lo = Math.min(lo, e[1] * p[i] + e[5] * p[i + 1] + e[9] * p[i + 2] + e[13]);
  return lo;
}
// The figure's lowest point as posed (the arms left out: the hands keep their own clear).
export const LOWEST = { all: 0, parts: [0, 0, 0, 0, 0, 0, 0, 0, 0] };
function lowest(s: S, c: MoveCtx, out: Layer): number {
  pose3(c, out);
  const P = s.pts!, L = LOWEST.parts;
  L[0] = low(P.hips, F.hips); L[1] = low(P.torso, F.torso); L[2] = low(P.head, F.head);
  for (let k = 0; k < 2; k++) for (let j = 0; j < 3; j++) L[3 + k * 3 + j] = low(P.leg[k][j], F.leg[k][j]);
  return (LOWEST.all = Math.min(...L));
}

// The pelvis lowered by d over planted feet: each planted leg bent so its ankle stays where it was.
// (and the hips `back` metres back from the facing a, the feet kept where they stand)
// (and leg `sk` stepped back sx and lifted sl from where it stood)
function giveKnees(c: MoveCtx, out: Layer, d: number, fw: number, back = 0, a = 0, sk = -1, sx = 0, sl = 0): void {
  if (Math.abs(d) + Math.abs(back) < 1e-5) return;
  out.body.pelvisP.y -= d;
  out.body.pelvisP.x -= Math.cos(a) * back; out.body.pelvisP.z -= Math.sin(a) * back;
  const R = c.rig;
  for (let k = 0; k < 2; k++) {
    const g = out.feet[k].fk!;
    const th = g.thigh.z, sh = g.shin.z;
    const x = R.thigh * Math.sin(th) + R.shin * Math.sin(th + sh), y = -R.thigh * Math.cos(th) - R.shin * Math.cos(th + sh);
    ik(R, x + back - (k === sk ? sx : 0), y + d + (k === sk ? sl : 0), TK, 0);
    g.thigh.z = TK[0]; g.shin.z = TK[1]; g.foot += ((th + sh) - (TK[0] + TK[1])) * (1 - fw);
  }
}
const TK = [0, 0];

const hk = (t: number, v: Pose): Key => ({ t, v: v.slice() });
// The getup's clock (s): on the knee, standing off it, stood.
const UP_KN = 0.44, UP_ST = 0.68, UP_END = 1.02;
function filt(s: S, P: Pose, dt: number, hl = 0.06): void {
  for (let j = 0; j < NP_; j++) {
    const f = s.cf[j];
    if (j === A) f.x = P[j] - wrapPi(P[j] - f.x);
    P[j] = f.step(P[j], hl, dt);
  }
}

// A weapon frame from where the hold put it to (p, q) by u.
function stowTo(f: { p: V3; q: THREE.Quaternion }, p: V3, q: THREE.Quaternion, u: number): void {
  const v = smoother(u); f.p.lerp(p, v); f.q.slerp(q, v);
}
const V3T = new THREE.Vector3();

// Lying: the off hand on the ground by the shoulder, lifting to reach up a while every 2 to
// 4 s; the gun hand stays on the weapon (torso space, the build scale applied).
type SetHand = (H: Layer['hand'][0], p: V3, u: number, ax: number, ay: number, az: number) => void;
function lieHands(h: MoveCtx['h'], R: Layer['hand'][0], L: Layer['hand'][0], w: number, t: number, seed: number, set: SetHand): void {
  if (w <= 1e-4) return;
  const S = h.S;
  void R;
  const cyc = 3 + hash(seed, 50 + Math.floor(t / 3.2)), u = (t % 3.2) / 3.2;
  const reach = Math.sin(Math.PI * clamp01((u - 0.35) / 0.55)) ** 2 * (cyc > 3.4 ? 1 : 0.35);
  V.set(-0.08 * S.x, 0.38 * S.y, 0.34 * S.z);
  V2.set((0.42 + 0.04 * Math.sin(t * 2.3)) * S.x, (0.42 + 0.05 * Math.sin(t * 1.7)) * S.y, 0.2 * S.z);
  V.lerp(V2, reach);
  set(L, V, w, 1, 0, 0);
}

export const react: Move<S> = {
  id: 'react', prio: 40, channels: Ch.Body | Ch.Feet | Ch.Weapon | Ch.Weapon2 | Ch.HandR | Ch.HandL, halfLife: 0.1,
  init: () => ({
    pts: null,
    chP: new Under(), chR: new Under(), hdP: new Under(), hdR: new Under(), dip: new Under(), stg: new Under(), hitAt: -1e9, hitSide: 0, hitHv: 1, hitKnown: false, hits: 0, offAt: -1e9, heavy: 0,
    fall: [], up: [], lie: pose(), hd: 0, was: true, life: new Crit(), shift: new Crit(), shiftN: 0, reachN: 0,
    kneel: new Crit(), stun: new Crit(), stow: new Crit(), ground: new Crit(), flail: 0, wide: 0, landAt: -1e9, air: false,
    look: new Crit(), lookN: 0, prop: new Crit(), kf: 0, ord: 1, upT: 9, heldWas: false, dropAt: -1e9,
    P: pose(), W: pose(), tmp: pose(), cf: Array.from({ length: NP_ }, () => new Crit()), gc: new Crit(),
  }),
  active: (s, c) => !c.in.alive || c.cue.down > 0.001 || s.flail > 0.001 || s.kneel.x > 0.001 || s.stun.x > 0.001 || s.stow.x > 0.001
    || Math.abs(s.chP.x) + Math.abs(s.chR.x) + Math.abs(s.hdP.x) + Math.abs(s.dip.x) + Math.abs(s.stg.x) > 1e-4 || s.upT < UP_END + 0.1 || c.in.now - s.landAt < 600 || c.in.now - s.dropAt < 600,
  prepare(s, c) {
    const i = c.in, q = c.cue, dt = i.dt, t = i.now / 1000;
    if (!s.pts) {
      const h = c.h;
      s.pts = { hips: pointsOf(h.hips), torso: pointsOf(h.torso, h.pack), head: pointsOf(h.head),
        leg: [h.legL, h.legR].map((l) => [pointsOf(l.upper), pointsOf(l.lower), pointsOf(l.foot)]) };
    }
    // Hit: away from the blow. From where input.ts guesses it came (the creep striking beside
    // them), else from ahead of the aim, a little to one side, a different side each time.
    // (a heavy blow: input.ts's, from the health it took or the slow it left, while it lands)
    if (i.hurt) {
      const side = (hash(i.seed, ++s.hits) - 0.5) * 1.6;
      s.hitAt = i.now; s.hitHv = 1;
      s.hitKnown = Number.isFinite(i.hurtDir);
      s.hitSide = s.hitKnown ? Math.atan2(Math.sin(i.hurtDir - i.aim), Math.cos(i.hurtDir - i.aim)) : Math.sign(side || 1) * Math.max(0.35, Math.abs(side));
      s.offAt = i.now; s.heavy = 0.6;
    }
    if (i.now - s.hitAt < 120 && s.hitHv === 1 && i.heavyHit) { s.hitHv = 1.9; s.heavy = 1; }
    // (each spring pushed by a short pulse, not kicked: it peaks near 1 with no jump in its
    // speed; the chest 8 degrees, the head 12, the knees 4 cm, the hips 7 cm back; a heavy blow
    // about twice, the hips 18 cm)
    const ht = (i.now - s.hitAt) / 1000, hv = s.hitHv, sd = s.hitSide;
    const pu = ht < 0.08 ? 1.6 * hv : 0, pd = ht < 0.12 ? 1.1 * hv : 0, ps = ht < 0.2 ? 1.2 : 0;
    s.chP.step(pu * Math.cos(sd), 4.5, 0.6, dt); s.chR.step(pu * Math.sin(sd), 4.5, 0.6, dt);
    // (the head a little slower: it lags the chest and catches up)
    s.hdP.step(pu * Math.cos(sd), 3.4, 0.55, dt); s.hdR.step(pu * Math.sin(sd), 3.4, 0.55, dt);
    s.dip.step(-pd * (hv > 1 ? 1.6 : 1) / hv, 3, 0.6, dt); s.stg.step(ps * (hv > 1 ? 2.6 : 1), 2.2, 0.7, dt);
    q.flinch = s.chP.x * 0.1;
    // Held or thrown: the legs and arms let go of the ground.
    const fl = i.held || i.airborne ? 1 : 0;
    s.flail = fl + (s.flail - fl) * Math.pow(2, -dt / 0.05);
    s.wide = (i.airborne ? 1 : 0) + (s.wide - (i.airborne ? 1 : 0)) * Math.pow(2, -dt / 0.07);
    q.flail = s.flail; q.wide = s.wide;
    if (s.air && !i.airborne && i.alive) s.landAt = i.now;
    s.air = i.airborne;
    s.kneel.step(i.order ? 1 : 0, i.order ? 0.24 : 0.35, dt);
    if (i.order) s.ord = i.order;
    // (the kneel is posed here, over LOCO's standing legs: LOCO's own kneel is turned off)
    q.kneel = 0;
    // The getting up's clock: on twice as fast once the figure moves off.
    s.upT = !i.alive ? 0 : s.upT + dt * (i.speed > 0.5 ? 1.8 : 1);
    // Let go from being held: dropped from the hold's height.
    if (s.heldWas && !i.held && !i.airborne) s.dropAt = i.now;
    s.heldWas = i.held;
    // (on a clock of its own, 0.45 s each way: the sling's path is long)
    // (down, the weapon stays in the gun hand across the chest: nothing put away)
    s.stow.x = clamp01(s.stow.x + (i.order && i.alive ? dt : -dt) / 0.45);
    s.stun.step(i.stunned && !i.held && !i.airborne && i.alive ? 1 : 0, 0.12, dt);
    // Down and lying: q.down is how far down (the tests' "lying").
    const td = (i.now - i.downAt) / 1000, tu = s.upT;
    q.down = !i.alive ? clamp01(td / 0.3) : tu < UP_KN ? 1 - smoother(tu / UP_KN) : 0;
    q.buckle = 0; q.pop = q.popY = 0;
    void t;
  },
  update(s, c, out) {
    const i = c.in, q = c.cue, dt = i.dt, t = i.now / 1000, R = c.rig, b = out.body;
    const fw = i.alive && !q.sky ? (1 - q.kneel) * (1 - q.leap) * (1 - q.flail) : 0;
    const face = -(b.rot[J.Pelvis]?.y ?? -i.aim);
    let w = 0, grounded = 0;
    const P = s.P;

    // Going down: the keys taken at the moment, the way the body was going.
    if (!i.alive && s.was) {
      const a0 = face, v = i.speed > 1.5;
      const hd = v ? Math.atan2(i.vel.z, i.vel.x) : a0 + Math.PI;
      s.hd = hd;
      const roll = hash(i.seed, 7 + s.hits) < 0.5 ? -1 : 1;
      // (no turn: the same lying pose standing or running, the hips carried a little the way it went)
      const aL = a0;
      const far = v ? 0.25 : 0.3, hx = Math.cos(hd) * far, hz = Math.sin(hd) * far;
      const st = capture(c, out, fw, s.tmp).slice();
      // the knees buckle (forward over them when going, the seat back when not)
      const bk = stand(c, a0 + (aL - a0) * 0.15, s.W).slice();
      bk[T] = v ? 0.35 : 0.12; bk[HY] = R.hip[0].y * 0.58; bk[HX] = hx * 0.2; bk[HZ] = hz * 0.2;
      ik(R, locX(v ? -0.18 : 0.12, R.ankleH - bk[HY], bk[T]), locY(v ? -0.18 : 0.12, R.ankleH - bk[HY], bk[T]), bk, THL);
      ik(R, locX(v ? -0.05 : 0.08, R.ankleH - bk[HY], bk[T]), locY(v ? -0.05 : 0.08, R.ankleH - bk[HY], bk[T]), bk, THR);
      bk[FTL] = -(bk[THL] - bk[T] + bk[SHL]); bk[FTR] = -(bk[THR] - bk[T] + bk[SHR]);
      bk[SP] = v ? -0.3 : -0.15; bk[NP] = 0.2;
      // the hips sit down, the body turning onto its back
      const si = sit(c, aL, hx * 0.75, hz * 0.75, s.W).slice();
      si[SR] = roll * 0.25; si[HY] += 0.035;
      const li = lie(c, aL, hx, hz, hash(i.seed, 3) < 0.5 ? 0 : 1, s.lie);
      // rolling down the back: the hips tip first, the chest and the head after them
      const rl = si.slice(); rl[T] = si[T] + (li[T] - si[T]) * 0.55; rl[HX] = hx * 0.9; rl[HZ] = hz * 0.9;
      rl[HY] = (si[HY] + li[HY]) / 2 - 0.05; rl[SP] = 0.45; rl[NP] = 0.25; rl[SR] = roll * 0.15;
      // a bounce: the back lands, the head after it
      const bo = li.slice(); bo[HY] += 0.01; bo[NP] -= 0.15;
      for (let j = 0; j < NP_; j++) { s.cf[j].x = st[j]; s.cf[j].v = 0; }
      s.gc.x = 0; s.gc.v = 0;
      s.fall = [hk(0, st), hk(0.07, bk), hk(0.17, si), hk(0.3, rl), hk(0.43, li), hk(0.5, bo), hk(0.65, li)];
      s.shift.x = li[THL] === li[THR] ? 0 : (hash(i.seed, 3) < 0.5 ? 0 : 1); s.shift.v = 0; s.shiftN = 0;
    }
    // Getting up: from lying, sitting up, onto one knee, standing.
    if (i.alive && !s.was) {
      const li = s.lie;
      // (up the way the body lies, over the feet; the turn to the aim comes as it stands)
      // gathering: the knees drawn up, the head and shoulders lifting
      const ga = li.slice(); ga[T] = li[T] + 0.5; ga[SP] = 0.3; ga[NP] = 0.45;
      lie(c, li[A], li[HX], li[HZ], 0, s.tmp); ga[THL] = ga[THR] = s.tmp[THL]; ga[SHL] = ga[SHR] = s.tmp[SHL]; ga[FTL] = ga[FTR] = s.tmp[FTL];
      const si = sit(c, li[A], li[HX] * 0.75, li[HZ] * 0.75, s.W).slice();
      si[SP] += 0.2;
      const kn = kneel(c, li[A], 0, s.tmp).slice();
      kn[HX] += li[HX] * 0.45; kn[HZ] += li[HZ] * 0.45;
      // (a while on the knee, pushing off the ground with the off hand, before the stand)
      const kh = kn.slice(); kh[HY] += 0.04; kh[SP] += 0.15;
      s.up = [hk(0, s.P.slice()), hk(0.1, ga), hk(0.28, si), hk(UP_KN, kn), hk(UP_ST, kh)];
    }
    s.was = i.alive;

    const td = (i.now - i.downAt) / 1000;
    if (!i.alive) {
      track(s.fall, td, P);
      // Alive on the ground: breathing, a knee shifting now and then, the head rolling.
      if (td > 0.5) {
        const life = s.life.step(1, 0.3, dt);
        const every = 5 + 3 * hash(i.seed, 40 + s.shiftN);
        if (td > 2 + s.shiftN * 6.5 + every - 5) s.shiftN++;
        const k = s.shift.step(s.shiftN % 2 === 0 ? (hash(i.seed, 3) < 0.5 ? 0 : 1) : (hash(i.seed, 3) < 0.5 ? 1 : 0), 0.35, dt);
        lie(c, P[A], P[HX], P[HZ], k, s.W);
        for (const j of [THL, SHL, FTL, THR, SHR, FTR]) P[j] += (s.W[j] - P[j]) * life;
        const br = 0.5 + 0.5 * Math.sin(TAU * 0.5 * t + i.seed);
        P[SP] -= 0.18 * br * life; P[NP] += 0.1 * br * life;
        P[NY] += 1.0 * noise1(t * 0.35, i.seed * 3) * life; P[NR] += 0.2 * noise1(t * 0.5, i.seed * 5) * life;
        // (every 4 s or so the head and shoulders come up off the ground, propped on the off elbow)
        const pr = s.prop.step(Math.sin(TAU * (t / 4.3) + i.seed) > 0.55 ? 1 : 0, 0.3, dt) * life;
        P[T] += 0.0 * pr; P[SP] += 0.3 * pr; P[NP] += 0.35 * pr; P[SR] -= 0.15 * pr;
      } else { s.life.x = 0; s.life.v = 0; }
      w = 1; grounded = clamp01((td - 0.1) / 0.1);
      // (the keys through a quick spring: no corner at a key, the fall still on time)
      filt(s, P, dt, 0.1);
    } else {
      s.life.x = 0;
      const tu = s.upT;
      // (moving cuts it short: on into the gait)
      if (tu < UP_END && s.up.length) {
        // Up off the knee into the stance: the kneeling pose eases off the standing one.
        track(s.up, Math.min(tu, UP_ST), P);
        filt(s, P, dt, 0.09);
        w = tu < UP_ST ? 1 : 1 - smoother((tu - UP_ST) / (UP_END - UP_ST));
        grounded = w;
        // the pop on standing: the whole body squashed a little and back (kept)
        if (tu > UP_ST) b.squash = 1 + 0.06 * Math.sin(clamp01((tu - UP_ST) / (UP_END - UP_ST)) * Math.PI);
      }
      // Kneeling to search or to revive.
      const kw = s.kneel.x;
      if (kw > 1e-3) {
        const rev = s.ord === 2 ? 1 : 0;
        const K2 = kneel(c, face, rev, s.W);
        if (rev) {
          // compressions: the shoulders over the hands, the weight going down through them
          const pu = Math.max(0, Math.sin(TAU * 1.8 * t)) ** 1.5;
          K2[SP] -= 0.2 * pu; K2[T] += 0.08 * pu;
        } else {
          K2[SR] += 0.035 * Math.sin(TAU * 0.6 * t + i.seed);
          K2[SY] += 0.2 * Math.sin(TAU * 0.6 * t + i.seed + 1);
        }
        // the head turns aside now and then (30 degrees, every 1.5 s)
        const n = Math.floor(t / 1.5 + i.seed);
        if (n !== s.lookN) s.lookN = n;
        K2[NY] += s.look.step(rev ? 0 : (hash(i.seed, 90 + n) - 0.5) * 1.05, 0.12, dt);
        if (w > 1e-3) { for (let j = 0; j < NP_; j++) P[j] += (j === A ? wrapPi(K2[j] - P[j]) : K2[j] - P[j]) * kw; w = Math.max(w, kw); }
        else { for (let j = 0; j < NP_; j++) P[j] = K2[j]; w = kw; }
        grounded = Math.max(grounded, w);
      }
    }
    if (w > 1e-4) apply(c, P, w, out, fw);


    // Held up off the ground, kicking; thrown, arcing high over the throw and tumbling once,
    // head over heels the way they fly, upright again as they land.
    if (i.airborne) {
      const u = Math.min(1, (t - i.flyAt) / THROW_FLIGHT), v = i.speed;
      out.root.lift = 9.6 * u * (1 - u);
      if (v > 0.5) out.root.q.setFromAxisAngle(AX.set(i.vel.z / v, 0, -i.vel.x / v), smoother(u) * TAU);
    } else if (i.held) out.root.lift = (1.1 + Math.sin(t * 17) * 0.06) * smoother(clamp01(s.flail));
    else { const u = (i.now - s.dropAt) / 1000; if (u < 0.5) out.root.lift = Math.max(0, 1.1 - 4.9 * u * u); }
    const fl = s.flail;
    if (fl > 0.01) {
      const [L, Rr] = out.feet, kk = i.held ? Math.sin(t * 15) * 0.55 : 0.35;
      L.fk!.thigh.z = L.fk!.thigh.z * (1 - fl) + (0.35 + kk) * fl; L.fk!.shin.z = L.fk!.shin.z * (1 - fl) - (0.7 + 0.4 * Math.max(0, kk)) * fl;
      Rr.fk!.thigh.z = Rr.fk!.thigh.z * (1 - fl) + (0.35 - kk) * fl; Rr.fk!.shin.z = Rr.fk!.shin.z * (1 - fl) - (0.7 + 0.4 * Math.max(0, -kk)) * fl;
    }

    // Held: struggling, the shoulders twisting and hunched against the grip, the head thrown about.
    const sf = fl * (1 - s.wide);
    if (sf > 0.01) {
      const tw = Math.sin(t * 6.3) + 0.5 * Math.sin(t * 9.7 + 1);
      addRot(b.rot, J.Spine, 0.18 * Math.sin(t * 5.1) * sf, 0.3 * tw * sf, -0.22 * sf);
      addRot(b.rot, J.Head, 0.25 * Math.sin(t * 7.3 + 2) * sf, -0.35 * tw * sf, 0.2 * Math.sin(t * 4.1) * sf);
    }
    // Stunned: the chest circling, the head lolling, the knees soft.
    const sw = s.stun.x;
    if (sw > 1e-3) {
      const ph = TAU * 1.2 * t;
      addRot(b.rot, J.Spine, 0.16 * Math.sin(ph) * sw, 0, (0.14 * Math.cos(ph) - 0.12) * sw);
      addRot(b.rot, J.Head, 0.3 * Math.sin(ph - 0.9) * sw, 0.15 * noise1(t * 0.7, i.seed) * sw, (0.2 * Math.cos(ph - 0.9) - 0.15) * sw);
    }
    // Landing from a throw: the knees take it.
    const ld = (i.now - s.landAt) / 1000, land = ld >= 0 && ld < 0.6 ? Math.sin(Math.PI * Math.min(1, ld / 0.12) * 0.5) * (1 - smoother(ld / 0.6)) : 0;
    // Hit: the chest and head knocked back from the blow, the knees giving.
    // (the chest twisting away from the side the blow came from)
    // (going down, the fall takes the body over: the blow's swing gone by the time the back lands)
    // (a blow from a known side bends the chest and head over sideways half as far again)
    const ka = i.alive ? 1 : 1 - smoother(td / 0.3), kr = ka * (s.hitKnown ? 1.6 : 1);
    addRot(b.rot, J.Spine, -s.chR.x * 0.22 * kr, -s.chR.x * 0.3 * ka, s.chP.x * 0.2 * ka);
    addRot(b.rot, J.Head, -s.hdR.x * 0.25 * kr, 0, s.hdP.x * 0.25 * ka);
    if (i.alive && !i.held && !i.airborne && w < 0.5) {
      const k = 1 - w * 2;
      // (stunned, the hips sway back and forth over the soft knees, the feet staying)
      const sway = sw > 1e-3 ? 0.05 * Math.sin(TAU * 1.2 * t + 0.6) * sw : 0;
      // (a heavy blow: one foot steps back 16 cm and plants, and comes back to the stance after)
      const ht = (i.now - s.hitAt) / 1000, hs = s.hitHv > 1 && ht < 1.2 ? 1 : 0;
      const sx = hs * 0.16 * (smoother((ht - 0.06) / 0.2) - smoother((ht - 0.75) / 0.3));
      const sl = hs * 0.06 * (Math.sin(Math.PI * clamp01((ht - 0.06) / 0.2)) + Math.sin(Math.PI * clamp01((ht - 0.75) / 0.3)));
      // (from a known side the hips are shoved away from the blow, not straight back)
      giveKnees(c, out, (0.08 * sw + 0.07 * land + Math.max(0, -s.dip.x) * 0.04 + sx * 0.3) * k, fw, (s.stg.x * 0.07 + sway) * k, face + (s.hitKnown ? s.hitSide : 0), s.hitSide > 0 ? 1 : 0, sx * k, sl * k);
    }
    // Put on the ground: the lowest point of the posed figure at 0 (and none of it under the
    // ground as the legs come down from kicking or a landing).
    if ((w > 1e-3 || s.flail > 0.01 || land > 0 || sw > 0.01 || (Math.abs(s.stg.x) + Math.abs(s.dip.x) > 0.01 && i.speed < 0.5)) && !i.held && !i.airborne && out.root.lift <= 0) {
      const lo = lowest(s, c, out);
      const d = lo < 0 ? lo : lo * Math.min(1, grounded * 1.5);
      // (down, on a quick spring: the lowest point changes from knee to seat to back as it falls)
      const g = s.gc.step(d, 0.045, dt);
      b.pelvisP.y -= !i.alive ? g : s.upT > UP_KN ? d : Math.min(d, g);
    }
    else if (i.airborne && (t - i.flyAt) < 0.15) {
      // (the throw's first frames: up off the ground before the arc has lifted the kicking legs)
      const lo = lowest(s, c, out);
      if (lo < 0) out.root.lift = Math.max(out.root.lift, -lo * 1.15);
    }
    s.heavy = Math.max(0, s.heavy - dt * 2);
  },
  weapon(s, c, out) {
    const i = c.in, h = c.h;
    // Where the weapon is, always in a hand or on the ground, never in between:
    // - down and getting up: in the gun hand, across the chest (the muzzle to the off shoulder);
    // - kneeling: a long gun laid on the ground by the right knee with the gun hand, a pistol or
    //   a blade to the belt;
    // - stunned: in the hands, held low.
    const td = (i.now - i.downAt) / 1000, tu = s.upT;
    const g = !i.alive ? smoother((td - 0.06) / 0.3) : tu < UP_END ? 1 - smoother((tu - 0.3) / UP_ST) : 0;
    s.ground.x = g;
    if (s.stun.x > 1e-3) {
      const f = out.weapon.f;
      f.p.y -= 0.2 * s.stun.x; Q.setFromAxisAngle(AX.set(0, 0, 1), -0.75 * s.stun.x); f.q.premultiply(Q);
    }
    const st = rigOf(i.weapon, i.evo).stow, toGround = st.space === Space.Chest;
    const sw = i.alive ? s.stow.x * (1 - g) : 0;
    if (sw < 1e-3) s.kf = -(h.hips.rotation.y);
    if (sw > 1e-3) {
      if (toGround) {
        // (the torso as compose posed it: a frame on the ground into its space)
        h.body.updateMatrix(); h.torso.updateMatrix();
        MT.multiplyMatrices(h.body.matrix, h.torso.matrix); MI.copy(MT).invert();
        const u = smoother(clamp01(sw / 0.55)), a = s.kf, fx = Math.cos(a), fz = Math.sin(a), rx = Math.sin(a), rz = -Math.cos(a);
        for (let k = 0; k < (i.dual ? 2 : 1); k++) {
          const sg = k ? -1 : 1;
          // by the knee on the gun hand's side, the muzzle ahead, lying on its side
          V.set(fx * 0.3 + rx * 0.36 * sg, 0.035, fz * 0.3 + rz * 0.36 * sg);
          V2.set(fx, 0, fz); AX.set(-rx * sg, 0, -rz * sg); Z3.crossVectors(V2, AX);
          ML.makeBasis(V2, AX, Z3).setPosition(V);
          M.multiplyMatrices(MI, ML).decompose(V, Q2, SC);
          V.divide(h.S);
          const f = k ? out.weapon2.f : out.weapon.f;
          f.p.lerp(V, u); f.q.slerp(Q2, u);
        }
      } else {
        V.copy(st.f.p); V.y += HIP - WAIST; Q2.copy(st.f.q);
        stowTo(out.weapon.f, V, Q2, sw);
        if (i.dual) { V.z = -V.z; Q.set(-Q2.x, -Q2.y, Q2.z, Q2.w); stowTo(out.weapon2.f, V, Q, sw); }
      }
    }
    if (g > 1e-3) {
      // across the body in the gun hand, the grip at the hip (torso space, design units)
      // (low: the elbow clear of the shoulder, its swing steady on the way back to the hold)
      // (lying, along the body; sitting up, out across it, where it shows)
      const rig = rigOf(i.weapon, i.evo), gp = rig.grips.main?.p, ly = !i.alive ? 1 : 1 - smoother(tu / UP_KN);
      for (let k = 0; k < (i.dual ? 2 : 1); k++) {
        const sg = k ? -1 : 1;
        V2.set(0.1, 0.85, (0.35 * ly - 0.5) * sg).normalize();
        AX.set(1, 0, 0).addScaledVector(V2, -V2.x).normalize();
        Z3.crossVectors(V2, AX);
        ML.makeBasis(V2, AX, Z3); Q2.setFromRotationMatrix(ML);
        V.set(0.42 - 0.12 * ly, -0.14, -0.12 * sg);
        if (gp) { V3T.copy(gp).applyQuaternion(Q2); V.sub(V3T); }
        const f = k ? out.weapon2.f : out.weapon.f;
        f.p.lerp(V, g); f.q.slerp(Q2, g);
      }
    }
  },
  hands(s, c, out) {
    const i = c.in, h = c.h, t = i.now / 1000, [R, L] = out.hand, fl = s.flail;
    const td = (i.now - i.downAt) / 1000, tu = s.upT;
    h.body.updateMatrix(); h.torso.updateMatrix();
    MT.multiplyMatrices(h.body.matrix, h.torso.matrix); MI.copy(MT).invert();
    // A point of Root into the torso's space.
    const tor = (x: number, y: number, z: number, o: V3) => o.set(x, y, z).applyMatrix4(MI);
    const set = (H: typeof R, p: V3, u: number, ax: number, ay: number, az: number) => {
      if (u <= 1e-4) return;
      H.p.lerp(p, u); toward(H.a, ax, ay, az, u); H.w *= 1 - u; if (u > 0.15) H.shape = Open;
    };
    if (fl > 0.01) {
      // Held: the off hand pushing up at what holds them, the gun hand on the gun; thrown: the
      // off arm flung wide.
      const sh = i.held ? Math.sin(t * 11) * 0.05 : 0, wd = s.wide, S = h.S;
      V.set((0.2 - 0.18 * wd) * S.x, (0.62 - sh - 0.32 * wd) * S.y, (0.18 + 0.28 * wd) * S.z);
      set(L, V, fl, 1, 0, 0);
    }
    if (!i.alive) {
      // Falling: the off arm out for balance, then its palm to the ground behind as the seat
      // lands, taking the weight; lying: the off hand on the ground, reaching up now and then.
      // The gun hand keeps the weapon all along, across the chest.
      const S = h.S, out1 = smoother(td / 0.15) * (1 - smoother((td - 0.1) / 0.2));
      if (!i.dual) {
        V.set(0.3 * S.x, 0.15 * S.y, 0.32 * S.z); set(L, V, out1, 1, 0, 0);
        const back = smoother((td - 0.07) / 0.24) * (1 - smoother((td - 0.45) / 0.45));
        // (behind the hips and out to the side: the ground as the seat lands, never through the body)
        const li = s.lie, a = li[A];
        tor(li[HX] * 0.75 - Math.cos(a) * 0.16 - Math.sin(a) * 0.34, 0.03, li[HZ] * 0.75 - Math.sin(a) * 0.16 + Math.cos(a) * 0.34, V);
        V2.set(0, -1, 0).transformDirection(MI); set(L, V, back, V2.x, V2.y, V2.z);
        lieHands(h, R, L, smoother((td - 0.5) / 0.6), t, i.seed, set);
      }
    } else if (tu < UP_END) {
      // Getting up: from the lying hands, the off hand pushes off the ground beside the knee,
      // then both go back to the weapon.
      // (the palm planted on the ground beside the hips, where it stays while the body rises over it)
      if (!i.dual) {
        const u = smoother(tu / 0.3) * (1 - smoother((tu - UP_ST + 0.1) / 0.36)), li = s.lie, a = li[A];
        lieHands(h, R, L, 1 - smoother(tu / 0.2), t, i.seed, set);
        tor(li[HX] + Math.cos(a) * 0.12 - Math.sin(a) * 0.3, 0.02, li[HZ] + Math.sin(a) * 0.12 + Math.cos(a) * 0.3, V);
        V2.set(0, -1, 0).transformDirection(MI); set(L, V, u, V2.x, V2.y, V2.z);
      }
    }
    // Putting the weapon away: the hands off it early and down by the sides, out of its way.
    // (and back on it at the side on the way back, carrying it round to the front)
    // (to a holster at the hip the hand takes it there and lets go after)
    const toGround = rigOf(i.weapon, i.evo).stow.space === Space.Chest;
    // (the off hand off at once; the gun hand once the weapon is on the ground or at the belt,
    // and slowly back on it from the belt)
    const hang = !i.alive ? 0 : smoother(clamp01(toGround ? (s.stow.x - 0.6) / 0.35 : (s.stow.x - 0.2) * 1.25));
    const offL = !i.alive ? 0 : toGround ? smoother(clamp01(s.stow.x * 2.5)) : hang;
    if (hang > 1e-4 && !toGround) {
      const S = h.S;
      // (in front, clear of a holster at the hip)
      V.set(0.2 * S.x, -0.28 * S.y, -0.13 * S.z); set(R, V, hang, 0, -1, 0);
      V.set(0.2 * S.x, -0.28 * S.y, 0.13 * S.z); set(L, V, hang, 0, -1, 0);
    }
    const kw = s.kneel.x;
    if (kw > 1e-3) {
      // Kneeling: searching the ground ahead, the hands in turn; reviving, both on the patient's
      // chest, pressing with the shoulders over them.
      const rev = s.ord === 2, face = -(h.hips.rotation.y), cx = Math.cos(face), cz = Math.sin(face), lx2 = -cz, lz2 = cx;
      const px = c.in.pos.x, pz = c.in.pos.z;
      void px; void pz;
      if (rev) {
        const pu = Math.max(0, Math.sin(TAU * 1.8 * t)) ** 1.5, y = 0.21 - 0.08 * pu + 0.3 * (1 - kw), f = 0.46 * c.rig.height + 0.2 * (1 - kw);
        tor(cx * f + lx2 * 0.055, y, cz * f + lz2 * 0.055, V); set(L, V, kw, 0, 0, 1);
        tor(cx * f - lx2 * 0.055, y + 0.005, cz * f - lz2 * 0.055, V); set(R, V, Math.min(kw, hang), 0, 0, -1);
      } else {
        for (let k = 0; k < 2; k++) {
          const ph = TAU * 1.2 * t + k * Math.PI, f = (0.42 + 0.14 * Math.sin(ph)) * c.rig.height + 0.2 * (1 - kw), sd = (k ? -1 : 1) * (0.16 + 0.07 * Math.cos(ph));
          tor(cx * f + lx2 * sd, 0.05 + 0.1 * Math.max(0, Math.cos(ph)), cz * f + lz2 * sd, V);
          set(k ? R : L, V, k ? Math.min(kw, hang) : kw, 0, 0, k ? -1 : 1);
        }
      }
    }
    // The hands let go of a weapon put away or laid down (where they were, the moves above put
    // them; the weapon is not drawn to them).
    // (going down, the gun hand keeps the weapon until it is on the ground and lets go there)
    // Getting up, the gun hand takes the weapon off the ground and brings it up with it.
    // (down and getting up, the off hand is off the weapon; a pair keeps both)
    const rel = i.dual ? (i.alive ? offL : 0) : i.alive ? Math.max(s.ground.x, offL, 1 - smoother(tu / UP_END)) : 1;
    if (i.alive) R.w *= 1 - hang;
    if (rel > 1e-4) L.w *= 1 - rel;
    // A heavy blow knocks the off hand off the weapon for a moment.
    const off = clamp01(1 - (i.now - s.offAt) / 300);
    if (off > 0) { V.copy(L.p); V.y -= 0.18; V.z += 0.16; set(L, V, Math.sin(Math.PI * Math.min(1, off * 1.2)) * 0.9, 1, 0, 0); }
  },
};

// Folded into react (kept for the move list).
export const down: Move<null> = {
  id: 'down', prio: 40, channels: 0,
  init: () => null,
  active: () => false,
  update() {},
};
