// The limbs' solvers (build spec 2.4, IK): an arm from its clavicle to a wrist, a leg from its
// hip to an ankle. Two bones each, soft at full reach, the elbow's swivel continuous and on a
// spring, so nothing pops straight or flips. Pure functions of the rig's measures and a state
// per limb; the caller writes the results into the scene graph (F2). Units: the rig's.
//
// An arm hangs down its pivots' -y, as in the scene graph: upperQ turns -y to the elbow,
// foreQ (relative to the upper arm) turns -y to the wrist.
import * as THREE from 'three/webgpu';
import { Crit, softReach, wrapPi } from './math';
import type { Capsule, RigInfo, Side } from './types';

type V3 = THREE.Vector3; type Q = THREE.Quaternion;

// Soft reach: the last 6 % of a limb's length given up smoothly; bones stretch up to 3 % to
// close what that leaves short; the swivel's spring; the clavicle's most.
export const SOFT = 0.06, STRETCH = 0.03, SWIVEL_HL = 0.06, CLAV_MAX = 0.25, PUSH_MAX = 0.5;
// The fastest the elbow swings round the reach (rad/s): a swivel goal that jumps to the other
// side of the arm is crossed as a swing a person makes, not in two frames.
export const SWIVEL_RATE = 12;

export interface LimbState { swivel: Crit; started: boolean }
export const limbState = (): LimbState => ({ swivel: new Crit(), started: false });

export interface ArmOut {
  clavQ: Q;     // the clavicle's turn about its pivot (torso space)
  upperQ: Q; foreQ: Q;
  shoulder: V3; elbow: V3; wrist: V3; // where they ended, torso space
  stretch: number;                    // the bones' scale, 1 to 1 + STRETCH
  miss: number;                       // how far short of the target the wrist stayed
  roll: number;                       // the forearm's roll about its axis (half the hand's twist)
}
export const armOut = (): ArmOut => ({ clavQ: new THREE.Quaternion(), upperQ: new THREE.Quaternion(), foreQ: new THREE.Quaternion(),
  shoulder: new THREE.Vector3(), elbow: new THREE.Vector3(), wrist: new THREE.Vector3(), stretch: 1, miss: 0, roll: 0 });

const DOWN = new THREE.Vector3(0, -1, 0);
const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3(), R0 = new THREE.Vector3(), R1 = new THREE.Vector3();
const P = new THREE.Vector3(), E = new THREE.Vector3(), SP = new THREE.Vector3(), Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion();

// The swivel angle of direction p about the reach axis n, from the reference r0 (r1 = n x r0).
function angleOf(p: V3, n: V3, r0: V3, r1: V3): number {
  const x = p.dot(r0) - p.dot(n) * n.dot(r0), y = p.dot(r1) - p.dot(n) * n.dot(r1);
  return Math.atan2(y, x);
}
// Two unit vectors across n: r0 the down direction flattened onto the plane (forward when n
// is nearly vertical), r1 = n x r0.
function basis(n: V3, r0: V3, r1: V3): void {
  r0.copy(DOWN).addScaledVector(n, -DOWN.dot(n));
  if (r0.lengthSq() < 1e-6) r0.set(1, 0, 0).addScaledVector(n, -n.x);
  r0.normalize();
  r1.crossVectors(n, r0);
}

// How deep a point is in a capsule (0 outside).
function depth(p: V3, c: Capsule): number {
  C.subVectors(c.b, c.a);
  const l2 = C.lengthSq(), u = l2 > 0 ? Math.max(0, Math.min(1, P.subVectors(p, c.a).dot(C) / l2)) : 0;
  return Math.max(0, c.r - p.distanceTo(P.copy(c.a).addScaledVector(C, u)));
}

// The arm of side s (R 0, L 1) to the wrist target w (torso space), the hand turned to handQ
// (torso space), the elbow towards hint (a direction, torso space; the grip's preferred
// elbow) blended 50/50 with the rules: away from the body, back when the hand is forward, down
// when it is high. body: the torso's capsule and any weapon proxies, kept clear by pushing the
// swivel (at most PUSH_MAX). The swivel then rides its spring (half-life SWIVEL_HL).
export function solveArm(rig: RigInfo, s: Side, w: V3, handQ: Q, hint: V3 | null, st: LimbState, dt: number, out: ArmOut, body: Capsule[] = []): ArmOut {
  const a0 = rig.upper, b0 = rig.fore, D = a0 + b0, side = s === 0 ? -1 : 1;
  const sh0 = rig.shoulder[s], piv = rig.clav[s];
  // The clavicle: lifted and brought forward towards the hand past 85 % of the reach.
  const r = sh0.distanceTo(w), ca = Math.min(CLAV_MAX, Math.max(0, (r / D - 0.85) * 2));
  A.subVectors(sh0, piv); B.subVectors(w, piv);
  N.crossVectors(A, B);
  if (N.lengthSq() < 1e-10 || ca <= 0) out.clavQ.identity();
  else out.clavQ.setFromAxisAngle(N.normalize(), ca);
  out.shoulder.copy(A.applyQuaternion(out.clavQ)).add(piv);
  // Reach: soft, then stretched, then short.
  const sp = out.shoulder;
  N.subVectors(w, sp);
  const d = Math.max(N.length(), 1e-4);
  N.multiplyScalar(1 / d);
  const soft = softReach(d, D, SOFT * D);
  const k = Math.min(1 + STRETCH, Math.max(1, d / soft));
  const len = Math.min(d, soft * k);
  out.stretch = k; out.miss = d - len;
  const a = a0 * k, b = b0 * k;
  out.wrist.copy(sp).addScaledVector(N, len);
  // The swivel the rules ask for.
  basis(N, R0, R1);
  const fwd = Math.max(0, w.x - sp.x) / D, high = Math.max(0, w.y - sp.y) / D;
  P.set(-0.6 * fwd, -1 - 0.5 * high, side * (0.6 + 0.3 * high));
  if (hint) P.normalize().add(E.copy(hint).normalize()).multiplyScalar(0.5);
  let goal = angleOf(P, N, R0, R1);
  // Keep the elbow and forearm out of the body: try the goal, push it the way that clears.
  const cosA = Math.min(1, Math.max(-1, (a * a + len * len - b * b) / (2 * a * len))), sinA = Math.sqrt(1 - cosA * cosA);
  const elbowAt = (phi: number, o: V3) => o.copy(sp).addScaledVector(N, a * cosA).addScaledVector(R0, a * sinA * Math.cos(phi)).addScaledVector(R1, a * sinA * Math.sin(phi));
  const inside = (phi: number) => {
    let m = 0;
    elbowAt(phi, E);
    for (const c of body) for (let t = 0; t <= 2; t++) m = Math.max(m, depth(SP.copy(E).lerp(out.wrist, t * 0.5), c));
    return m;
  };
  if (body.length) {
    const d0 = inside(goal);
    if (d0 > 0) {
      const step = 0.05, up = inside(goal + step), dn = inside(goal - step), dir = up <= dn ? 1 : -1;
      let push = 0;
      while (push < PUSH_MAX && inside(goal + dir * push) > 0) push += step;
      // Smooth in the depth: a shallow touch pushes little.
      goal += dir * push * Math.min(1, d0 / 0.02);
    }
  }
  // The spring on the angle, unwrapped against where it is.
  if (!st.started) { st.swivel.x = goal; st.swivel.v = 0; st.started = true; }
  goal = st.swivel.x + wrapPi(goal - st.swivel.x);
  let phi = st.swivel.x;
  if (dt > 0) {
    const x0 = st.swivel.x;
    phi = st.swivel.step(goal, SWIVEL_HL, dt);
    const lim = SWIVEL_RATE * dt;
    if (Math.abs(phi - x0) > lim) { phi = st.swivel.x = x0 + Math.sign(phi - x0) * lim; st.swivel.v = Math.sign(st.swivel.v) * Math.min(Math.abs(st.swivel.v), SWIVEL_RATE); }
  }
  elbowAt(phi, out.elbow);
  // The bones' turns: the upper arm from the shoulder (in the clavicle's turned space, as its
  // parent will be), the forearm against the upper arm.
  Q2.copy(out.clavQ).invert();
  out.upperQ.setFromUnitVectors(DOWN, A.subVectors(out.elbow, sp).applyQuaternion(Q2).normalize());
  Q1.setFromUnitVectors(DOWN, B.subVectors(out.wrist, out.elbow).applyQuaternion(Q2).normalize());
  out.foreQ.copy(out.upperQ).invert().multiply(Q1);
  // The forearm's roll: half the hand's twist about the forearm's axis.
  B.subVectors(out.wrist, out.elbow).normalize();
  out.roll = 0.5 * twistAbout(handQ, Q1.copy(out.clavQ).multiply(out.upperQ).multiply(out.foreQ), B);
  return out;
}

// The twist of rotation q against rotation base about axis n (radians, -pi..pi): q * inv(base)
// split into a swing and a twist about n.
const TQ = new THREE.Quaternion();
export function twistAbout(q: Q, base: Q, n: V3): number {
  TQ.copy(base).invert().premultiply(q);
  const p = TQ.x * n.x + TQ.y * n.y + TQ.z * n.z;
  return wrapPi(2 * Math.atan2(p, TQ.w));
}

export interface LegOut { thighQ: Q; shinQ: Q; knee: V3; ankle: V3; miss: number; stretch: number }
export const legOut = (): LegOut => ({ thighQ: new THREE.Quaternion(), shinQ: new THREE.Quaternion(), knee: new THREE.Vector3(), ankle: new THREE.Vector3(), miss: 0, stretch: 1 });

// The leg of side s to the ankle at a (hips space), the knee towards the foot's facing fwd
// (hips space), blended 50/50 with kneeHint. The same soft reach as the arm; no spring (the
// knee's way comes from the foot, which does not jump).
export function solveLeg(rig: RigInfo, s: Side, a: V3, fwd: V3, kneeHint: V3 | null, out: LegOut): LegOut {
  const t0 = rig.thigh, s0 = rig.shin, D = t0 + s0, hip = rig.hip[s];
  N.subVectors(a, hip);
  const d = Math.max(N.length(), 1e-4);
  N.multiplyScalar(1 / d);
  const soft = softReach(d, D, SOFT * D);
  const k = Math.min(1 + STRETCH, Math.max(1, d / soft));
  const len = Math.min(d, soft * k);
  out.stretch = k; out.miss = d - len;
  const t = t0 * k, sh = s0 * k;
  out.ankle.copy(hip).addScaledVector(N, len);
  P.copy(fwd);
  if (kneeHint) P.normalize().add(E.copy(kneeHint).normalize()).multiplyScalar(0.5);
  P.addScaledVector(N, -P.dot(N));
  if (P.lengthSq() < 1e-8) { basis(N, R0, R1); P.copy(R1); }
  P.normalize();
  const cosA = Math.min(1, Math.max(-1, (t * t + len * len - sh * sh) / (2 * t * len))), sinA = Math.sqrt(1 - cosA * cosA);
  out.knee.copy(hip).addScaledVector(N, t * cosA).addScaledVector(P, t * sinA);
  out.thighQ.setFromUnitVectors(DOWN, A.subVectors(out.knee, hip).normalize());
  Q1.setFromUnitVectors(DOWN, B.subVectors(out.ankle, out.knee).normalize());
  out.shinQ.copy(out.thighQ).invert().multiply(Q1);
  return out;
}

// The pelvis's height (hips' origin above the ground, Root space) that keeps both planted
// ankles within the legs' soft reach: the lower of stand and what each planted foot allows.
// hip: each hip's offset from the pelvis (R, L), ankles in Root space.
export function pelvisHeight(rig: RigInfo, stand: number, px: number, pz: number, ankles: [V3, V3], planted: [boolean, boolean]): number {
  const D = rig.thigh + rig.shin, reach = softReach(D, D, SOFT * D) * 0.999;
  let y = stand;
  for (let i = 0; i < 2; i++) {
    if (!planted[i]) continue;
    const h = rig.hip[i], dx = px + h.x - ankles[i].x, dz = pz + h.z - ankles[i].z, flat = dx * dx + dz * dz;
    if (flat >= reach * reach) continue;
    y = Math.min(y, ankles[i].y - h.y + Math.sqrt(reach * reach - flat));
  }
  return y;
}
