// Frame-rate exact tools for the survivors' motion: dampers, springs with an exact step at any
// dt, inertialization (the offset left by a change of owner, decayed to nothing), Hermite tracks
// with key velocities, soft reach and smooth noise. three.js only for Vector3 and Quaternion,
// so the tests load this file straight from Node. Spec: build spec 2.3, smoothing.md 1-5, 8.
//
// Rotations as scaled angle-axis vectors (rotation vectors): qLog(q) is the turn's angle times
// its unit axis, qExp the way back. A quaternion spring runs on qLog(q * inv(goal)), its
// velocity an angular velocity in the same (parent) space.
import * as THREE from 'three/webgpu';

type V3 = THREE.Vector3; type Q = THREE.Quaternion;
const LN2 = Math.LN2;

// Exponential approach to goal: half the distance left every hl seconds, the same curve at
// any frame rate.
export const damp = (x: number, goal: number, hl: number, dt: number): number =>
  hl <= 0 ? goal : goal + (x - goal) * Math.pow(2, -dt / hl);

// A critically damped spring with an exact step, hl its half-life (seconds).
export class Crit {
  constructor(public x = 0, public v = 0) {}
  step(goal: number, hl: number, dt: number): number {
    const r = critStep(this.x - goal, this.v, hl, dt);
    this.x = r[0] + goal; this.v = r[1];
    return this.x;
  }
}
const CR: [number, number] = [0, 0];
// Offset j0 and velocity v of a critically damped spring towards 0, dt on.
function critStep(j0: number, v: number, hl: number, dt: number): [number, number] {
  if (hl <= 1e-6) { CR[0] = 0; CR[1] = 0; return CR; }
  const y = 2 * LN2 / hl, j1 = v + j0 * y, e = Math.exp(-y * dt);
  CR[0] = e * (j0 + j1 * dt); CR[1] = e * (v - j1 * y * dt);
  return CR;
}

// A damped spring of frequency f (Hz) and damping ratio z, with an exact step: under-damped
// (z < 1) it overshoots and rings; z = 1 is critical; over 1 it creeps.
export class Under {
  constructor(public x = 0, public v = 0) {}
  step(goal: number, f: number, z: number, dt: number): number {
    const r = underStep(this.x - goal, this.v, f, z, dt);
    this.x = r[0] + goal; this.v = r[1];
    return this.x;
  }
  kick(dv: number): void { this.v += dv; }
}
function underStep(j0: number, v: number, f: number, z: number, dt: number): [number, number] {
  const w = 2 * Math.PI * Math.max(1e-4, f);
  if (Math.abs(z - 1) < 1e-4) {
    const j1 = v + j0 * w, e = Math.exp(-w * dt);
    CR[0] = e * (j0 + j1 * dt); CR[1] = e * (v - j1 * w * dt);
  } else if (z < 1) {
    const a = z * w, wd = w * Math.sqrt(1 - z * z), c1 = (v + a * j0) / wd;
    const e = Math.exp(-a * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt);
    const x = j0 * c + c1 * s;
    CR[0] = e * x; CR[1] = e * (-a * x - j0 * wd * s + c1 * wd * c);
  } else {
    // Two real roots r1, r2: x = A e^(r1 t) + B e^(r2 t).
    const q = w * Math.sqrt(z * z - 1), r1 = -z * w + q, r2 = -z * w - q;
    const A = (v - r2 * j0) / (r1 - r2), B = j0 - A;
    const e1 = Math.exp(r1 * dt), e2 = Math.exp(r2 * dt);
    CR[0] = A * e1 + B * e2; CR[1] = A * r1 * e1 + B * r2 * e2;
  }
  return CR;
}

// The same per component of a vector.
export class CritV3 {
  x = new THREE.Vector3(); v = new THREE.Vector3();
  step(goal: V3, hl: number, dt: number): V3 {
    for (const k of AX) { const r = critStep(this.x[k] - goal[k], this.v[k], hl, dt); this.x[k] = r[0] + goal[k]; this.v[k] = r[1]; }
    return this.x;
  }
}
export class UnderV3 {
  x = new THREE.Vector3(); v = new THREE.Vector3();
  step(goal: V3, f: number, z: number, dt: number): V3 {
    for (const k of AX) { const r = underStep(this.x[k] - goal[k], this.v[k], f, z, dt); this.x[k] = r[0] + goal[k]; this.v[k] = r[1]; }
    return this.x;
  }
  kick(dv: V3): void { this.v.add(dv); }
}
const AX = ['x', 'y', 'z'] as const;

// A rotation on a spring: the offset from the goal as a rotation vector, the velocity an
// angular velocity (rad/s, parent space).
const QD = new THREE.Vector3(), QQ = new THREE.Quaternion();
export class CritQ {
  q = new THREE.Quaternion(); v = new THREE.Vector3();
  step(goal: Q, hl: number, dt: number): Q {
    qLog(QQ.copy(this.q).multiply(QI.copy(goal).invert()), QD, true);
    for (const k of AX) { const r = critStep(QD[k], this.v[k], hl, dt); QD[k] = r[0]; this.v[k] = r[1]; }
    return this.q.copy(qExp(QD, QQ).multiply(goal));
  }
}
export class UnderQ {
  q = new THREE.Quaternion(); v = new THREE.Vector3();
  step(goal: Q, f: number, z: number, dt: number): Q {
    qLog(QQ.copy(this.q).multiply(QI.copy(goal).invert()), QD, true);
    for (const k of AX) { const r = underStep(QD[k], this.v[k], f, z, dt); QD[k] = r[0]; this.v[k] = r[1]; }
    return this.q.copy(qExp(QD, QQ).multiply(goal));
  }
  kick(w: V3): void { this.v.add(w); }
}
const QI = new THREE.Quaternion();

// Inertialization, spring decay form (smoothing.md 3.1): when a channel changes owner, start()
// records how far last frame's output is from the new owner's target, and how much faster it
// moved; step() decays that offset critically to nothing; apply() adds what is left to the new
// owner's target. Scalar, vector or rotation, as the first start() is given.
export class Inertial {
  private kind: 0 | 1 | 2 = 0; // number, Vector3, Quaternion
  private off = new THREE.Vector3(); private vel = new THREE.Vector3();
  start(outPrev: number | V3 | Q, outVel: number | V3, target: number | V3 | Q, targetVel: number | V3): void {
    if (typeof outPrev === 'number') {
      this.kind = 0; this.off.set(outPrev - (target as number), 0, 0); this.vel.set((outVel as number) - (targetVel as number), 0, 0);
    } else if ((outPrev as Q).isQuaternion) {
      this.kind = 2;
      qLog(QQ.copy(outPrev as Q).multiply(QI.copy(target as Q).invert()), this.off, true);
      this.vel.copy(outVel as V3).sub(targetVel as V3);
    } else {
      this.kind = 1; this.off.copy(outPrev as V3).sub(target as V3); this.vel.copy(outVel as V3).sub(targetVel as V3);
    }
  }
  step(hl: number, dt: number): void {
    for (const k of AX) { const r = critStep(this.off[k], this.vel[k], hl, dt); this.off[k] = r[0]; this.vel[k] = r[1]; }
  }
  // The target plus what is left of the offset: a number returned, a vector or rotation into out.
  apply(target: number, out?: unknown): number;
  apply(target: V3, out: V3): V3;
  apply(target: Q, out: Q): Q;
  apply(target: number | V3 | Q, out?: V3 | Q): number | V3 | Q {
    if (typeof target === 'number') return target + this.off.x;
    if (this.kind === 2) return (out as Q).copy(qExp(this.off, QQ).multiply(target as Q));
    return (out as V3).copy(target as V3).add(this.off);
  }
  get offset(): V3 { return this.off; }
  get active(): boolean { return this.off.lengthSq() + this.vel.lengthSq() * 1e-4 > 1e-12; }
}

// A track of keys at times t with values v (any number of channels) and optionally velocities.
// vel omitted: a monotone Catmull-Rom tangent (no overshoot between keys), 0 at the first and
// last key; vel 0: the value stops at that key. A cubic Hermite between keys, so the velocity
// is continuous through every key. Before the first key and after the last, held.
export interface Key { t: number; v: number[]; vel?: number[] | 0 }
export function track(keys: Key[], t: number, out: number[]): number[] {
  const n = keys.length, m = keys[0].v.length;
  out.length = m;
  if (t <= keys[0].t || n === 1) { for (let c = 0; c < m; c++) out[c] = keys[0].v[c]; return out; }
  if (t >= keys[n - 1].t) { for (let c = 0; c < m; c++) out[c] = keys[n - 1].v[c]; return out; }
  let i = 0;
  while (i < n - 2 && t >= keys[i + 1].t) i++;
  const a = keys[i], b = keys[i + 1], h = b.t - a.t, s = (t - a.t) / h;
  const s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  for (let c = 0; c < m; c++) out[c] = h00 * a.v[c] + h10 * h * tangent(keys, i, c) + h01 * b.v[c] + h11 * h * tangent(keys, i + 1, c);
  return out;
}
// The velocity at key i, channel c.
function tangent(keys: Key[], i: number, c: number): number {
  const k = keys[i];
  if (k.vel === 0) return 0;
  if (k.vel) return k.vel[c];
  if (i === 0 || i === keys.length - 1) return 0;
  const p = keys[i - 1], n = keys[i + 1];
  const d0 = (k.v[c] - p.v[c]) / (k.t - p.t), d1 = (n.v[c] - k.v[c]) / (n.t - k.t);
  if (d0 * d1 <= 0) return 0;
  const m = (n.v[c] - p.v[c]) / (n.t - p.t);
  // Fritsch-Carlson: at most three times the smaller secant, so no overshoot.
  const lim = 3 * Math.min(Math.abs(d0), Math.abs(d1));
  return Math.sign(m) * Math.min(Math.abs(m), lim);
}

// A rotation track: the cumulative Hermite form (Kim, Kim and Shin 1995), so the angular velocity
// is continuous through every key: q = a exp(b1 w1) exp(b2 w2) exp(b3 w3) between keys a and b,
// w1 and w3 the keys' angular velocities in their own frames times h/3. w is a key's angular
// velocity (rad/s, parent space); omitted, from the neighbours (Catmull-Rom), 0 at the ends.
const TA = new THREE.Vector3(), TB = new THREE.Vector3(), TD = new THREE.Vector3(), TQ = new THREE.Quaternion(), TQ2 = new THREE.Quaternion(), TQ3 = new THREE.Quaternion();
export function trackQ(keys: { t: number; q: Q; w?: V3 }[], t: number, out: Q): Q {
  const n = keys.length;
  if (t <= keys[0].t || n === 1) return out.copy(keys[0].q);
  if (t >= keys[n - 1].t) return out.copy(keys[n - 1].q);
  let i = 0;
  while (i < n - 2 && t >= keys[i + 1].t) i++;
  const a = keys[i], b = keys[i + 1], h = b.t - a.t, s = (t - a.t) / h;
  // Key j's angular velocity in its own frame, times h/3.
  const wq = (j: number, o: V3): V3 => {
    const k = keys[j];
    if (k.w) o.copy(k.w);
    else if (j === 0 || j === n - 1) return o.set(0, 0, 0);
    else {
      qLog(TQ.copy(keys[j + 1].q).multiply(TQ2.copy(keys[j - 1].q).invert()), o, true);
      o.multiplyScalar(1 / (keys[j + 1].t - keys[j - 1].t));
    }
    return o.applyQuaternion(TQ.copy(k.q).invert()).multiplyScalar(h / 3);
  };
  wq(i, TA); wq(i + 1, TB);
  // w2: what is left of the way from a to b after the two ends' turns.
  TQ.copy(a.q).invert().multiply(b.q);
  TQ.premultiply(qExp(TD.copy(TA).negate(), TQ2)).multiply(qExp(TD.copy(TB).negate(), TQ2));
  qLog(TQ, TD, true);
  const u = 1 - s, b1 = 1 - u * u * u, b2 = 3 * s * s - 2 * s * s * s, b3 = s * s * s;
  out.copy(a.q).multiply(qExp(TA.multiplyScalar(b1), TQ3)).multiply(qExp(TD.multiplyScalar(b2), TQ3)).multiply(qExp(TB.multiplyScalar(b3), TQ3));
  return out.normalize();
}

// 0 to 1 with no velocity and no acceleration at either end; clamped.
export const smoother = (u: number): number => {
  const x = Math.min(1, Math.max(0, u));
  return x * x * x * (x * (6 * x - 15) + 10);
};

// Soft reach (smoothing.md 8): a distance d asked of a limb that reaches D, its last S given up
// smoothly: d itself up to D - S, then D - S + S(1 - e^(-(d - (D - S)) / S)), slope 1 where it
// starts and never D.
export function softReach(d: number, D: number, S: number): number {
  const ds = D - S;
  return d <= ds || S <= 0 ? Math.min(d, D) : ds + S * (1 - Math.exp(-(d - ds) / S));
}

// Smooth noise in [-1, 1]: two octaves of value noise on a quintic curve, so its value, slope
// and curvature are continuous. seed picks the stream.
export function noise1(t: number, seed: number): number {
  return (2 * octave(t, seed) + octave(t * 2.13 + 17.1, seed + 31.7)) / 3;
}
function octave(t: number, seed: number): number {
  const i = Math.floor(t), f = t - i;
  return lattice(i, seed) + (lattice(i + 1, seed) - lattice(i, seed)) * smoother(f);
}
function lattice(i: number, seed: number): number {
  const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

// An angle wrapped to [-pi, pi].
export const wrapPi = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

// The rotation vector of q (angle times unit axis). near: take q's near hemisphere first, so
// the angle is at most pi.
export function qLog(q: Q, out: V3, near = false): V3 {
  let x = q.x, y = q.y, z = q.z, w = q.w;
  if (near && w < 0) { x = -x; y = -y; z = -z; w = -w; }
  const len = Math.hypot(x, y, z);
  const k = len < 1e-8 ? 2 : (2 * Math.atan2(len, w)) / len;
  return out.set(x * k, y * k, z * k);
}
// The rotation of rotation vector v.
export function qExp(v: V3, out: Q): Q {
  const half = 0.5 * Math.hypot(v.x, v.y, v.z);
  const s = half < 1e-8 ? 0.5 : Math.sin(half) / (2 * half);
  return out.set(v.x * s, v.y * s, v.z * s, Math.cos(half)).normalize();
}
// a towards b by w, along the near hemisphere, normalized (for small steps and weighted sums).
export function nlerpNear(a: Q, b: Q, w: number, out: Q): Q {
  const s = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  return out.set(a.x + (s * b.x - a.x) * w, a.y + (s * b.y - a.y) * w, a.z + (s * b.z - a.z) * w, a.w + (s * b.w - a.w) * w).normalize();
}
// a towards b by u, keeping to the way taken last frame: path holds the difference b * inv(a)
// as last used, and is flipped to stay on that side, then updated. A blend whose shortest way
// changes sides mid-way would otherwise jump.
const SV = new THREE.Vector3(), SQ = new THREE.Quaternion();
export function slerpVia(a: Q, b: Q, u: number, path: Q, out: Q): Q {
  SQ.copy(b).multiply(TQ2.copy(a).invert());
  if (SQ.x * path.x + SQ.y * path.y + SQ.z * path.z + SQ.w * path.w < 0) SQ.set(-SQ.x, -SQ.y, -SQ.z, -SQ.w);
  path.copy(SQ);
  qLog(SQ, SV).multiplyScalar(u);
  return out.copy(qExp(SV, SQ).multiply(a));
}
