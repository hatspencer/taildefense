// KATANA: the katana's carry, its three-cut combo, Flash Draw (sheathed, drawn in one stroke,
// held, flicked) and its scabbard on the hip. The pair (moves/katanas.ts) runs on this file's
// legendPose. Today's motion, ported unchanged (F2); the KATANA package owns this file.
import * as THREE from 'three/webgpu';
import { Art, KATANA } from '../../../protocol';
import { CHIBURI, type Moves, MOVES, NUKI, P, type Pose, SAYA, T1, T2, ZANSHIN, copyPose, easePose, mirror, pathPose } from '../../heroMoves';
import { Grip } from '../../heroHands';
import { Crit, Inertial, type Key, damp, qLog, smoother, track } from '../math';
import { addRot, ds, setFrame, smooth, toward } from '../port';
import { Ch, J, type Layer, type Move, type MoveCtx } from '../types';
import { type BladeState, bladePrepare, bladeState } from './blade';

// A katana held in one hand for the taunt: low at the right side, the point down, out and a
// little back, clear of the legs and the ground.
const TAUNT_KATANA: Pose = P(0.12, 0.06, -0.26, 0, 2.16, -0.15);
const CARRY_P: Pose = P(0, 0, 0, 0, 0, 0), CE = new THREE.Euler(0, 0, 0, 'YZX'), CQA = new THREE.Quaternion(), CQB = new THREE.Quaternion();
// A blade between two poses on the shortest turn, not through the angles one by one, which can
// swing a long blade's point through the ground; the point lifted on the way.
function carryPose(a: Pose, b: Pose, u: number, lift = 0): Pose {
  CQA.setFromEuler(CE.set(a[3], a[4], a[5], 'YZX')); CQB.setFromEuler(CE.set(b[3], b[4], b[5], 'YZX'));
  CE.setFromQuaternion(CQA.slerp(CQB, u), 'YZX');
  for (let i = 0; i < 3; i++) CARRY_P[i] = a[i] + (b[i] - a[i]) * u;
  CARRY_P[3] = CE.x; CARRY_P[4] = CE.y; CARRY_P[5] = CE.z + lift * Math.sin(Math.PI * u);
  return CARRY_P;
}

// Where the katana (and its pair) is this frame. A cut runs from wherever the blade was through
// the target to the follow-through's end on a smooth curve, slow off the chamber and fastest as
// it passes the target; the hips turn into it first and the chest after them, so the blade comes
// last. It sticks at the end a beat, then flows on into the next cut's chamber while the survivor
// keeps attacking. A pair takes turns, the one not cutting held ready.
export function katanaPose(s: BladeState, c: MoveCtx, out: Layer): void {
  const i = c.in, q = c.cue, m = MOVES[KATANA] as Moves, now = i.now, dt = i.dt, su = q.su, after = q.after, firing = i.firing;
  sheathe(c);
  const sp = q.sprint * (1 - q.reload), run = sp > 0.5 || q.run > 0.5, taunt = i.dual ? 0 : q.tp.carry;
  // In a run, the run's carry; taunting, a one-handed carry eased in as the hand lets go.
  const to = run ? m.run : TAUNT_KATANA, running = run ? 1 : taunt;
  const next = now - i.swingAt > 1300 ? 0 : (i.combo + 1) % 3;
  const rest = firing ? m.cuts[next].wind : run ? m.run : running > 0 ? carryPose(m.idle, to, running, run ? 0 : 0.7) : m.idle;
  let act: Pose = rest, snap = false, k = m.back;
  // The torso's twist and how fast it goes there; the off hand on the scabbard.
  let tw = firing ? m.cuts[next].tw[0] : m.twist[0] + (m.twist[1] - m.twist[0]) * (to === m.idle ? 0 : running), kt = 8, saya = 0;
  if (i.art === Art.Flash) { act = q.sheath as Pose; snap = true; tw = -0.55; kt = 20; saya = 1; }
  else if (after >= 0 && i.artWas === Art.Flash) {
    // The draw: out of the scabbard and round the front to the right in one stroke, the hips and
    // chest unwinding under it; held there still; the flick; then both hands back on it.
    saya = after < 0.66 ? 1 : 0;
    if (after < 0.12) { act = pathPose(T1, q.sheath as Pose, NUKI, ZANSHIN, smooth(after / 0.12)); snap = true; tw = 0.5; kt = 30; }
    else if (after < 0.55) { act = ZANSHIN; snap = true; tw = 0.5; kt = 30; }
    else if (after < 0.66) { act = CHIBURI; k = 45; tw = 0.35; }
  } else if (su >= 0) {
    const ct = m.cuts[i.combo];
    if (su < m.stick) { act = pathPose(T1, s.from, ct.hit, ct.end, smooth(su / m.strike) ** m.whip); snap = true; tw = ct.tw[1]; kt = 22; }
  }
  const lead = !i.dual || !q.alt;
  if (i.dual) tw *= lead ? 0.6 : -0.6;
  q.tw = damp(q.tw, tw, Math.LN2 / kt, dt); q.twH = damp(q.twH, snap || i.art !== Art.None ? tw * 0.55 : 0, Math.LN2 / (kt * 1.7), dt);
  q.onSaya = damp(q.onSaya, i.dual ? 0 : saya, Math.LN2 / 25, dt);
  q.free = damp(q.free, !i.dual && !firing && su < 0 && after < 0 && i.art === Art.None ? running : 0, Math.LN2 / 8, dt);
  const pass = i.dual ? (firing ? rest : m.idle) : rest;
  const g1 = lead ? act : pass, g2 = mirror(T2, lead ? pass : act);
  if (snap && lead) copyPose(s.bp, g1); else easePose(s.bp, g1, lead ? k : 12, dt);
  if (i.dual) { if (snap && !lead) copyPose(s.bp2, g2); else easePose(s.bp2, g2, lead ? 12 : k, dt); }
  const bp = s.bp, b2 = s.bp2;
  // The lowered blade kept still while the chest turns through the taunt.
  setFrame(out.weapon.f, bp[0], bp[1], bp[2], bp[3], bp[4] - (q.tp.carry > 0 && !i.dual ? q.tp.twist * q.tp.carry : 0), bp[5], 'YZX');
  if (i.dual) setFrame(out.weapon2.f, b2[0], b2[1], b2[2], b2[3], b2[4], b2[5], 'YZX');
  // A legendary has no muzzle: its flash is the glint at the point, as Flash Draw is about to cut.
  out.show.flash = q.drawing && q.artU > 0.45 && Math.floor(now / 60) % 2 === 0;
}

const MS = new THREE.Matrix4(), QS = new THREE.Quaternion(), SS = new THREE.Vector3(), ES = new THREE.Euler(), V = new THREE.Vector3();
// The scabbards on the hips, swinging a little behind them with the stride and kicked up at a
// run (one a side for a pair); and where the blade would lie sheathed in the left one, in the
// torso's space, and the mouth the off hand holds.
// (out from the hip and its tail turned out a little more, so the thigh swings clear of it)
const SAYA_OUT = 0.06, SAYA_SPLAY = 0.2, SAYA_LIFT = 0.35;
function sheathe(c: MoveCtx): void {
  const h = c.h, q = c.cue, ph = q.ph;
  // Most of the hips' turn taken back, so a pair stays along the legs, neither splayed nor
  // crossed behind; a run tilts them down against the body's lean.
  const sw = Math.sin(ph) * 0.07 * q.walk, up = -0.4 * q.run + SAYA_LIFT * q.onSaya, turn = h.hips.rotation.y * 0.7;
  for (let k = 0; k < 2; k++) {
    const s = h.saya[k], m = k ? -1 : 1;
    s.position.set(SAYA[0], SAYA[1], (SAYA[2] + SAYA_OUT) * m).multiply(h.S);
    s.rotation.set(SAYA[3] * m, (SAYA[4] + SAYA_SPLAY + sw * m) * m - turn, SAYA[5] + up + sw * 0.5);
    s.updateMatrix();
  }
  h.hips.updateMatrix(); h.torso.updateMatrix();
  MS.copy(h.torso.matrix).invert().multiply(h.hips.matrix).multiply(h.saya[0].matrix);
  q.mouth.set(0.13, 0.02, 0).applyMatrix4(MS);
  // The off hand round the scabbard there, its thumb towards the guard.
  q.sax.set(-1, 0, 0).transformDirection(MS);
  MS.decompose(V, QS, SS);
  q.sayaQ.copy(QS);
  ES.setFromQuaternion(QS, 'YZX');
  V.divide(h.S);
  const o = q.sheath;
  o[0] = V.x; o[1] = V.y; o[2] = V.z; o[3] = ES.x; o[4] = ES.y; o[5] = ES.z;
}

// The off hand: on the scabbard's mouth through Flash Draw, the thumb on the guard; hanging
// free in a run, above the scabbard's mouth, swung out round the belly once off the hilt. It
// lets go of the hilt on its way to the scabbard and back, so it turns there free.
export function katanaHands(c: MoveCtx, out: Layer): void {
  const q = c.cue, L = out.hand[1], ph = q.ph, walk = q.walk;
  if (q.free > 0.001) { L.p.lerp(ds(V.set(0.08 - Math.sin(ph) * walk * 0.07, 0.04 + Math.abs(Math.sin(ph)) * 0.02, c.h.dsh[1].z + 0.08)), q.free); toward(L.a, 1, 0, -0.3, q.free); L.w *= 1 - q.free; const f = q.free; L.p.add(ds(V.set(0.7 * f * f * (1 - f), 0, 0))); }
  if (q.onSaya > 0.001) { L.p.lerp(q.mouth, q.onSaya); toward(L.a, q.sax.x, q.sax.y, q.sax.z, q.onSaya); L.w *= Math.abs(1 - 2 * q.onSaya); if (q.onSaya > 0.5) L.shape = Grip; }
}

// ---------------------------------------------------------------------------------------------
// The single katana (the pair above keeps katanaPose). Every frame the blade and the body cues
// are read off one plan (the guard, the run's carry, a cut, Flash Draw's crouch, the draw after
// it), sampled at the plan's own time; a change of plan starts from the pose the figure is in
// and the difference is decayed away (Inertial), so nothing snaps and nothing depends on the
// frame rate.
//
// A cut is an arc: the blade's direction d(θ) = A cos θ + B sin θ turns in the plane of A and B
// with the edge leading, and the hands ride a smaller arc about a centre that moves from c0 to
// c1, a little ahead of the blade, so the point trails them off the chamber and overtakes them
// at the end. The chest is wound against the cut at the chamber and unwound past it, the hips a
// beat ahead of the chest; the head stays on the aim.
type V3 = THREE.Vector3; type Q = THREE.Quaternion;
const v3 = (x: number, y: number, z: number): V3 => new THREE.Vector3(x, y, z);
// A plane a cut runs in, either way: the blade's direction at θ = 0 (A) and π/2 (B), the angles
// it runs between, and the hands' hub (from c0 to c1 as it goes), the hands riding r out along
// the blade from it, so they are out at arm's length when it points ahead.
interface Plane { A: V3; B: V3; t0: number; t1: number; c0: V3; c1: V3; r: number }
function plane(A: V3, B: V3, t0: number, t1: number, c0: V3, c1: V3, r: number): Plane {
  A.normalize(); B.addScaledVector(A, -B.dot(A)).normalize();
  return { A, B, t0, t1, c0, c1, r };
}
// Torso space: x ahead, y up, z to the left; the shoulders at y 0.39, z -/+0.16.
const KESA_P = plane(v3(-0.42, 0.66, -0.64), v3(1, 0, 0), -0.05, 2.2, v3(0.26, 0.3, -0.14), v3(0.24, 0.12, -0.08), 0.19);
const GKESA_P = plane(v3(-0.25, 0.7, 0.7), v3(1, 0, 0), -0.05, 1.95, v3(0.22, 0.3, 0.02), v3(0.24, 0.12, -0.16), 0.19);
// (yoko high, at the shoulders; do low, at the belly and tipped up to the right, so the two are
// not one cut run either way)
const YOKO_P = plane(v3(0, 0.02, -1), v3(1, 0, 0), -0.2, 2.3, v3(0.22, 0.32, -0.06), v3(0.22, 0.32, -0.02), 0.19);
const DO_P = plane(v3(0, 0.3, -1), v3(1, 0, 0), -0.2, 2.3, v3(0.24, 0.1, -0.08), v3(0.26, 0.06, -0.06), 0.19);
const SHOMEN_P = plane(v3(0, 1, 0), v3(1, 0, 0), -0.45, 1.6, v3(0.26, 0.3, -0.06), v3(0.22, 0.2, -0.06), 0.19);
const TSUKI_P = plane(v3(0.85, 0.12, 0.45), v3(0, 0.05, -1), 0, 0.5, v3(0.14, 0.2, -0.12), v3(0.42, 0.24, -0.05), 0);
// A cut: its plane and which way it runs, the chest's turn (w0 wound, w1 unwound; positive to
// the right), the bend (b0, b1), the step in along the aim, how much the body sinks as it lands,
// and the cuts that may follow it (each a short way from where it ends, the blade and the body:
// none that throws the chest from one side right round to the other between two cuts).
interface Cut { name: string; pl: Plane; rev: boolean; w0: number; w1: number; b0: number; b1: number; lunge: number; sink: number; l0: number; l1: number; side: number; next: number[] }
const enum K { Kesa, Gyaku, GKesa, Kiriage, Yoko, Do, Tsuki, Shomen }
// Each its own body as well as its own line: how far the chest is wound and unwound, the bend,
// the step, the drop as it lands, how low the knees are wound and finish (l), and the hips'
// shift across (positive to the right).
const cutOf = (name: string, pl: Plane, rev: boolean, w: [number, number], b: [number, number], lunge: number, sink: number, l: [number, number], side: number, next: number[]): Cut =>
  ({ name, pl, rev, w0: w[0], w1: w[1], b0: b[0], b1: b[1], lunge, sink, l0: l[0], l1: l[1], side, next });
const CUTS: Cut[] = [
  // Kesa: from over the right shoulder down across the body to low on the left, the chest wound
  // right and thrown through to the left, dropping onto the front knee.
  cutOf('kesa', KESA_P, false, [0.9, -0.75], [-0.05, 0.25], 0.14, 0.8, [0.15, 0.4], 0, [K.Gyaku]),
  // Gyaku: the same line back up, the wrists turned over, ending high on the right; the body
  // rising and drawing back out of the kesa.
  cutOf('gyaku', KESA_P, true, [-0.7, 0.75], [0.2, -0.12], -0.2, 0, [0.4, 0], 0, [K.Kesa]),
  // Gyaku-kesa: from over the left shoulder down to low on the right, hands crossed over, the
  // chest wound the other way.
  cutOf('gyaku-kesa', GKESA_P, false, [-1, 0.8], [-0.05, 0.3], 0.12, 0.9, [0.15, 0.45], 0, [K.Kiriage, K.Tsuki]),
  // Kiriage: rising from a crouch low on the right up across to high on the left, the body
  // coming up onto its legs and opening.
  cutOf('kiriage', GKESA_P, true, [0.7, -1], [0.35, -0.2], -0.1, 0, [0.9, 0], 0, [K.GKesa]),
  // Yoko: flat at the shoulders, right to left, upright and tall.
  cutOf('yoko', YOKO_P, false, [0.75, -0.75], [-0.12, -0.1], 0.06, 0, [0, 0], 0, [K.Do]),
  // Do: the backhand, low and flat across the belly from the left to the right, wound far round,
  // deep and wide, the hips shifting out to the right as it steps back.
  cutOf('do', DO_P, true, [-1.05, 1], [0.25, 0.3], -0.16, 1.1, [0.6, 0.8], 0.09, [K.Yoko, K.Tsuki]),
  // Tsuki: the thrust, the hands driven out from the right hip on a long lunge, the chest square
  // behind the point.
  cutOf('tsuki', TSUKI_P, false, [0.3, -0.05], [-0.12, 0.3], 0.55, 0.5, [0.3, 0.35], 0, [K.Gyaku, K.Do]),
  // Shomen: the finisher, raised high with the body tall and brought straight down ahead,
  // stepping in and dropping deep.
  cutOf('shomen', SHOMEN_P, false, [0.2, -0.1], [-0.22, 0.25], 0.3, 1.1, [0.05, 0.55], 0, [K.Gyaku, K.Kiriage, K.Tsuki]),
];
const OPEN = [K.Kesa, K.GKesa, K.Yoko, K.Tsuki], OPEN_RUN = [K.Kiriage, K.Yoko, K.Tsuki];
export const CUT_NAMES = CUTS.map((c) => c.name);
const hash = (a: number, b: number): number => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };
// Which cut a swing is: the finisher third; else one that starts near where the last ended.
function pickCut(prev: number, combo: number, id: number, n: number, running: boolean): number {
  if (combo === 2) return K.Shomen;
  const from = prev >= 0 ? CUTS[prev].next : running ? OPEN_RUN : OPEN;
  return from[Math.floor(hash(id, n) * from.length) % from.length];
}
// The first swing count of a combo from the guard, standing, that runs the cuts seq in turn
// (for the bench's scene of the eight cuts; 0 when none of the 256 does).
export function swingsFor(seq: number[], id = 0): number {
  for (let n = 0; n < 256; n++) {
    let prev = -1, ok = true;
    for (let k = 0; k < seq.length && ok; k++) { const c = pickCut(prev, k % 3, id, (n + k) & 255, false); ok = c === seq[k]; prev = c; }
    if (ok) return n;
  }
  return 0;
}

// A pose: the grip point and the blade's frame from its direction d and its edge e.
const MB = new THREE.Matrix4(), BX = new THREE.Vector3(), BY = new THREE.Vector3(), BZ = new THREE.Vector3();
function bladeQ(d: V3, e: V3, roll: number, out: Q): Q {
  BX.copy(d).normalize(); BY.copy(e).addScaledVector(BX, -e.dot(BX)).normalize().negate();
  if (roll) BY.applyAxisAngle(BX, roll);
  BZ.crossVectors(BX, BY);
  return out.setFromRotationMatrix(MB.makeBasis(BX, BY, BZ));
}
const EU = new THREE.Euler();
const poseQ = (p: Pose, out: Q): Q => out.setFromEuler(EU.set(p[3], p[4], p[5], 'YZX'));

// The body cues a plan asks for: chest's turn, hips' turn, the bend, the step in, the sink, how low.
const NB = 7;
const enum Bc { W, H, Bow, Lunge, Land, Low, Side }
const enum Pl { Guard, Run, Cut, Draw, After }
// The guard: low, the hands out ahead of the belt, the point down across to the threat's knee.
const DRAW_MID = bladeQ(v3(0.15, 0.05, 1), v3(0, 1, 0), 0, new THREE.Quaternion());
const GUARD_P = v3(0.33, 0.12, -0.14), GUARD_Q = bladeQ(v3(0.87, -0.26, 0.38), v3(0, -1, 0), 0, new THREE.Quaternion());
// The way round between a blade ahead and one trailed behind: out by the right side, point down,
// clear of the legs.
const SIDE_P = v3(0.22, 0.15, -0.3), SIDE_Q = bladeQ(v3(0.1, 0.3, -0.95), v3(1, 0, 0), 0, new THREE.Quaternion());
const XA = new THREE.Vector3(), XB = new THREE.Vector3();
function blend(pa: V3, qa: Q, pb: V3, qb: Q, u: number, p: V3, q: Q): void {
  XA.set(1, 0, 0).applyQuaternion(qa); XB.set(1, 0, 0).applyQuaternion(qb);
  if (XA.dot(XB) > -0.1) { p.lerpVectors(pa, pb, u); q.slerpQuaternions(qa, qb, u); return; }
  if (u < 0.5) { const w = smoother(u * 2); p.lerpVectors(pa, SIDE_P, w); q.slerpQuaternions(qa, SIDE_Q, w); }
  else { const w = smoother(u * 2 - 1); p.lerpVectors(SIDE_P, pb, w); q.slerpQuaternions(SIDE_Q, qb, w); }
}
// (the poses kept in heroMoves, read on first use: the modules load in a circle)
const RUN_Q = new THREE.Quaternion(), RUN_P = new THREE.Vector3(), TAUNT_Q = new THREE.Quaternion(), TAUNT_P = new THREE.Vector3();
// The chiburi's arc: the point cocked up this far before it, and ended turned this much further
// out to the right than the old chiburi pose (no lower: that one is a hand off the ground).
const CHI_UP = 0.8, CHI_OUT = 0.15, CHI2_Q = new THREE.Quaternion();
const NUKI_Q = new THREE.Quaternion(), ZAN_Q = new THREE.Quaternion(), CHI_Q = new THREE.Quaternion(), NUKI_P = new THREE.Vector3(), ZAN_P = new THREE.Vector3(), CHI_P = new THREE.Vector3();
let posesRead = false;
function readPoses(): void {
  posesRead = true;
  const run = (MOVES[KATANA] as Moves).run;
  // (the run's carry with its point raised, so a running stride's lean does not drag it on
  // the ground)
  poseQ(run, RUN_Q); liftTip(RUN_Q, 0.4); RUN_P.set(run[0], run[1], run[2]); TAUNT_P.set(TAUNT_KATANA[0], TAUNT_KATANA[1], TAUNT_KATANA[2]);
  poseQ(NUKI, NUKI_Q); poseQ(ZANSHIN, ZAN_Q); poseQ(CHIBURI, CHI_Q); CHI2_Q.copy(CHI_Q).premultiply(LQ.setFromAxisAngle(UP, CHI_OUT));
  NUKI_P.set(NUKI[0], NUKI[1], NUKI[2]); ZAN_P.set(ZANSHIN[0], ZANSHIN[1], ZANSHIN[2]); CHI_P.set(CHIBURI[0], CHIBURI[1], CHIBURI[2]);
  // (the blade out of the scabbard still pointing ahead and to the left, the hand already out
  // to the right of the belly: a blade straight ahead there would have its pommel in the chest)
  NUKI_P.set(0.36, 0.15, -0.12);
  bladeQ(v3(0.75, -0.05, 0.6), v3(0, -1, 0).applyQuaternion(NUKI_Q), 0, NUKI_Q);
}
const GUARD_B = [0.22, 0.1, 0.04, 0, 0, 0, 0], RUN_B = [0.1, 0, 0, 0, 0, 0, 0];

export interface KatState extends BladeState {
  plan: number; key: number; t0: number;               // the plan, what makes it this one, its start (ms)
  cut: number; prev: number; wind: number; I: number;  // the cut under way, the one before it, the wind-up (s), the swing interval (s)
  lastSwing: number; side: number;                    // the hips' shift across (m)
  sp: V3; sq: Q; sb: number[];                         // the pose and cues the plan started from
  op: V3; oq: Q; vp: V3; vq: V3; ob: number[];        // last output, its velocity, the body's cues
  ip: Inertial; iq: Inertial; bc: Crit[]; started: boolean;
}
const katState = (): KatState => ({
  ...bladeState(), plan: -1, key: -1, t0: 0, cut: -1, prev: -1, wind: 0, I: 1 / 2.6, lastSwing: -1e9, side: 0,
  sp: new THREE.Vector3(), sq: new THREE.Quaternion(), sb: [0, 0, 0, 0, 0, 0, 0],
  op: new THREE.Vector3(), oq: new THREE.Quaternion(), vp: new THREE.Vector3(), vq: new THREE.Vector3(), ob: [0, 0, 0, 0, 0, 0, 0],
  ip: new Inertial(), iq: new Inertial(), bc: Array.from({ length: NB }, () => new Crit()), started: false,
});

const SQF = new THREE.Quaternion(), AXZ = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0);
const SD = new THREE.Vector3(), SE = new THREE.Vector3(), SC = new THREE.Vector3(), SQ2 = new THREE.Quaternion(), SQ3 = new THREE.Quaternion();
const TH: number[] = [0], TK: Key[] = [{ t: 0, v: [0], vel: 0 }, { t: 0.5, v: [0.5], vel: [1.6] }, { t: 1, v: [1], vel: 0 }];
// How far along a cut at u of its time: still at the chamber, fastest at the middle, still at
// the end, the acceleration spread evenly so no frame jumps.
const prog = (u: number): number => track(TK, u, TH)[0];
// Out and back at an even push: the least acceleration that gets there in the time.
const even = (u: number): number => { const x = Math.min(1, Math.max(0, u)); return x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x); };
// The strike's share of the swing interval: most of it at the base rate; under Crimson Tempest
// half, so the move on into the next chamber is not crammed into what is left.
const strikeLen = (I: number): number => Math.min(0.26, Math.max(0.12, I < 0.3 ? 0.5 * I : 0.6 * I));
// A cut's pose with the blade at progress ub and the hands at uh (0 the chamber, 1 the end); the
// arc narrowed when the swings come fast, so the point never outruns the eye.
function cutPose(k: Cut, ub: number, uh: number, I: number, p: V3, q: Q): void {
  const pl = k.pl, n = Math.min(0.85, Math.max(0.6, 0.85 * I / 0.36)), m = 0.5 * (pl.t0 + pl.t1), h = 0.5 * (pl.t1 - pl.t0) * n;
  const at = (u: number): number => m + h * (k.rev ? 1 - 2 * u : 2 * u - 1);
  const th = at(ub), c = Math.cos(th), s = Math.sin(th), sg = k.rev ? -1 : 1;
  SD.copy(pl.A).multiplyScalar(c).addScaledVector(pl.B, s);
  SE.copy(pl.A).multiplyScalar(-s * sg).addScaledVector(pl.B, c * sg);
  bladeQ(SD, SE, 0, q);
  const tz = at(uh);
  SC.copy(pl.c0).lerp(pl.c1, k.rev ? 1 - uh : uh);
  p.copy(pl.A).multiplyScalar(Math.cos(tz)).addScaledVector(pl.B, Math.sin(tz)).multiplyScalar(pl.r).add(SC);
}
const chamber = (k: Cut, I: number, p: V3, q: Q): void => cutPose(k, 0, 0, I, p, q);
const endOf = (k: Cut, I: number, p: V3, q: Q): void => cutPose(k, 1, 1, I, p, q);
// The body cue keys of a cut: wound, unwound, the step and the sink at the end.
// (the chest's wind and bend cut down when the swings come fast: there is no time to throw
// the whole body each way, and the trunk would jolt)
let AMP = 1;
function cutBody(k: Cut, u: number, fin: number, o: number[]): void {
  const e = smoother(u);
  o[Bc.W] = AMP * (k.w0 + (k.w1 - k.w0) * e); o[Bc.Bow] = AMP * (k.b0 + (k.b1 - k.b0) * e);
  // (the thrust drawn back first, hands and chest, so the point has somewhere to come from)
  o[Bc.Lunge] = k.lunge * fin * smoother((u - 0.1) / 0.9) - (k.pl === TSUKI_P ? 0.1 * (1 - smoother(u / 0.4)) : 0); o[Bc.Land] = k.sink * smoother((u - 0.5) / 0.5) * Math.min(1, fin);
  o[Bc.Low] = k.l0 + (k.l1 - k.l0) * e; o[Bc.Side] = k.side * smoother((u - 0.2) / 0.8);
}
const lerpB = (a: number[], b: number[], u: number, o: number[]): void => { for (let j = 0; j < NB; j++) o[j] = a[j] + (b[j] - a[j]) * u; };
const BA = [0, 0, 0, 0, 0, 0, 0], BB = [0, 0, 0, 0, 0, 0, 0], PA = new THREE.Vector3(), PB = new THREE.Vector3(), QA = new THREE.Quaternion(), QB = new THREE.Quaternion();

// The blade's point turned up by a radians, about the level line across it.
const LT = new THREE.Vector3(), LQ = new THREE.Quaternion();
function liftTip(q: Q, a: number): Q {
  LT.set(1, 0, 0).applyQuaternion(q).cross(UP).normalize();
  return q.premultiply(LQ.setFromAxisAngle(LT, a));
}
// The pommel kept out of the trunk: where it comes within HILT_R of the chest's axis, the grip
// eased out along the way to it (a soft knee, so it does not jolt).
const HILT_R = 0.13, HILT_K = 0.04, PM = new THREE.Vector3();
function clearHilt(p: V3, q: Q): void {
  PM.set(-0.33, 0, 0).applyQuaternion(q).add(p);
  if (PM.y < -0.05 || PM.y > 0.45) return;
  const x = PM.x - 0.012, z = PM.z, r = Math.hypot(x, z), d = (HILT_R - r) / HILT_K;
  if (d < -6) return;
  const push = HILT_K * (d > 20 ? d : Math.log1p(Math.exp(d)));
  if (r < 1e-4) p.x += push; else { p.x += push * x / r; p.z += push * z / r; }
}

// The plan's target at time t (s from its start): the grip's point and turn, and the body cues.
function sample(s: KatState, c: MoveCtx, t: number, p: V3, q: Q, b: number[]): void {
  const i = c.in, cq = c.cue;
  switch (s.plan) {
    case Pl.Guard: {
      // The guard: low and ahead, the point on the threat, breathing.
      // (the body's share only standing: loco's stride and kneel take the sink on their own)
      const br = Math.sin(t * 1.9), calm = cq.kneel > 0.01 ? 0 : cq.still;
      p.copy(GUARD_P); p.y += (0.008 + 0.017 * calm) * br; p.x += 0.012 * calm * br; q.copy(GUARD_Q);
      lerpB(s.sb, GUARD_B, smoother(t / 0.6), b); b[Bc.Bow] -= 0.03 * br * calm; b[Bc.Low] += 0.08 * (1 + br) * calm;
      PA.copy(p); QA.copy(q);
      blend(s.sp, s.sq, PA, QA, smoother(t / 0.6), p, q);
      break;
    }
    case Pl.Run: {
      const u = smoother(t / 0.5);
      blend(s.sp, s.sq, RUN_P, RUN_Q, u, p, q); lerpB(s.sb, RUN_B, u, b);
      break;
    }
    case Pl.Cut: {
      const k = CUTS[s.cut], I = s.I, S = strikeLen(I), W = s.wind, fin = i.combo === 2 ? 1.5 : 1;
      AMP = Math.min(1, Math.max(0.55, (I - 0.15) / 0.22));
      const hold = i.combo === 2 ? 0.05 : 0;
      if (t < W) {
        // The wind-up from wherever the blade was into the chamber, the hips leading.
        const u = even(t / W);
        chamber(k, I, PA, QA); p.lerpVectors(s.sp, PA, u); q.slerpQuaternions(s.sq, QA, u);
        // (never through pointing straight down on the way: from the run's carry that is into the
        // ground)
        LT.set(1, 0, 0).applyQuaternion(q); const below = Math.asin(Math.min(1, Math.max(0, -LT.y)));
        if (below > 0.45) {
          // (lifted about one axis for the whole wind-up, across the way the blade points at its
          // two ends: across the blade itself turns over as it passes straight down)
          LT.set(1, 0, 0).applyQuaternion(s.sq); WV.set(1, 0, 0).applyQuaternion(QA); LT.add(WV).cross(UP);
          if (LT.lengthSq() < 1e-4) LT.set(0, 0, 1);
          q.premultiply(LQ.setFromAxisAngle(LT.normalize(), below - 0.45));
        }
        cutBody(k, 0, fin, BA); lerpB(s.sb, BA, u, b);
        break;
      }
      const ts = t - W;
      if (ts <= S) {
        // (the hands a little ahead of the blade, so its point trails them off the chamber)
        cutPose(k, prog(ts / S), prog(Math.min(1, ts / S * 1.12)), I, p, q);
        cutBody(k, ts / S, fin, b);
        break;
      }
      // Held at the end a beat, then on into the next chamber while the attack is held, or back
      // to the guard (or the run's carry) when it is not.
      endOf(k, I, PA, QA); cutBody(k, 1, fin, BA);
      const r = ts - S - hold;
      if (r <= 0) { p.copy(PA); q.copy(QA); for (let j = 0; j < NB; j++) b[j] = BA[j]; break; }
      const run = runs(c);
      if (i.firing) {
        const nk = CUTS[nextCut(s, c)], dur = Math.max(0.06, I - S - hold - W);
        chamber(nk, I, PB, QB); cutBody(nk, 0, 1, BB);
        BB[Bc.Lunge] = 0; BB[Bc.Land] = 0;
        const u = even(r / dur);
        p.lerpVectors(PA, PB, u); q.slerpQuaternions(QA, QB, u); lerpB(BA, BB, u, b);
      } else {
        // (the guard reached a little low and early, then settled up into: the weight arriving)
        const x = r / (run ? 0.3 : 0.6), u = smoother(Math.min(1, x * 1.25));
        blend(PA, QA, run ? RUN_P : GUARD_P, run ? RUN_Q : GUARD_Q, u, p, q); lerpB(BA, run ? RUN_B : GUARD_B, u, b);
        if (!run) { const st = Math.sin(Math.PI * Math.min(1, x)) * (1 - Math.min(1, x)), sb = cq.kneel > 0.01 ? 0 : st * cq.still; p.y -= 0.05 * st; b[Bc.Low] += 0.35 * sb; b[Bc.Bow] += 0.08 * sb; }
      }
      break;
    }
    case Pl.Draw: {
      // Flash Draw's crouch: the blade brought round over the left hip and slid home in its
      // scabbard, the right hand staying on the hilt, the left on the scabbard's mouth.
      const sh = cq.sheath as Pose;
      PB.set(sh[0], sh[1], sh[2]); poseQ(sh, QB);
      // (the tip brought to the mouth on the scabbard's line, then slid in along it: the blade
      // does not pass through the hip on its way)
      PA.set(-0.3, 0, 0).applyQuaternion(QB).add(PB); PA.y += 0.03;
      const u1 = smoother(t / 0.18), u2 = smoother((t - 0.07) / 0.15);
      p.lerpVectors(s.sp, PA, u1).lerp(PB, u2);
      // (turned over through flat across the hips, the point to the left, not down through the
      // ground on its way round)
      q.slerpQuaternions(s.sq, DRAW_MID, smoother(t / 0.1)).slerp(QB, smoother((t - 0.06) / 0.1));
      BA[Bc.W] = -0.55; BA[Bc.H] = 0; BA[Bc.Bow] = 0.12; BA[Bc.Lunge] = 0; BA[Bc.Land] = 0; BA[Bc.Low] = 0.75; BA[Bc.Side] = 0;
      lerpB(s.sb, BA, smoother(t / 0.2), b);
      break;
    }
    case Pl.After: {
      // The draw: out of the scabbard and round the front to the right in one stroke, one hand,
      // the hips unwinding under it; held there (zanshin); the blood flicked off; both hands
      // back on it in the guard.
      const T1 = 0.22, LS = 0.12, TL = 0.27, TS = 0.35, T3 = 0.43, T4 = 0.44;
      // (the flick's lift, begun while the draw is still slowing, so the blade never stands still)
      const wl = smoother(Math.max(0, t - LS) / (TL - LS));
      if (t < T1) {
        const u = t / T1;
        // One stroke: out of the scabbard through the nuki point and round the front to the
        // right on a curve (a cubic through the two), the hand leading and the blade trailing.
        const w = smoother(u), m = 1 - w;
        PB.lerpVectors(NUKI_P, ZAN_P, 0.5); PB.x += 0.06; PB.z -= 0.08;
        p.copy(s.sp).multiplyScalar(m * m * m).addScaledVector(NUKI_P, 3 * m * m * w).addScaledVector(PB, 3 * m * w * w).addScaledVector(ZAN_P, w * w * w);
        q.slerpQuaternions(s.sq, NUKI_Q, smoother(Math.min(1, u / 0.55)));
        q.slerp(ZAN_Q, smoother(Math.max(0, (u - 0.3) / 0.7)));
        BA[Bc.W] = 0.5; BA[Bc.H] = 0; BA[Bc.Bow] = 0.18; BA[Bc.Lunge] = 0.15; BA[Bc.Land] = 0.6; BA[Bc.Low] = 0.5; BA[Bc.Side] = 0;
        lerpB(s.sb, BA, smoother(u * 1.2), b);
        p.y += 0.12 * wl; p.x -= 0.08 * wl; liftTip(q, CHI_UP * wl);
      } else if (t < TL) {
        // The flick: the hands lifted and the point cocked up a moment, the breath let out...
        const w = smoother((t - T1) / (TL - T1));
        p.copy(ZAN_P); p.y += 0.12 * wl; p.x -= 0.08 * wl; q.copy(ZAN_Q); liftTip(q, CHI_UP * wl);
        b[Bc.W] = 0.5 + 0.05 * w; b[Bc.H] = 0; b[Bc.Bow] = 0.18 - 0.12 * w; b[Bc.Lunge] = 0.15; b[Bc.Land] = 0.6 * (1 - w); b[Bc.Low] = 0.5 - 0.15 * w; b[Bc.Side] = 0;
      } else if (t < T3) {
        // ...then down and out in five frames, a touch past the chiburi pose, stopped hard there
        // and settled back onto it.
        const x = (t - TS) / (T3 - TS), y = Math.min(1, (t - TL) / (TS - TL));
        // (gathering speed all the way down: most of the arc in its last two frames)
        const u = t < TS ? 1.06 * y * y * y : 1.06 - 0.06 * smoother(x);
        PA.copy(ZAN_P); PA.y += 0.12; PA.x -= 0.08; QA.copy(ZAN_Q); liftTip(QA, CHI_UP);
        // (the hand stops on the point, a little in from the old chiburi pose: only the blade's turn
        // runs past it, so the arm stays bent)
        const v = Math.min(1, u);
        PB.copy(CHI_P).lerp(SH_R, 0.12); p.lerpVectors(PA, PB, v); q.slerpQuaternions(QA, CHI2_Q, v); if (u > 1) q.multiply(SQF.setFromAxisAngle(AXZ, -(u - 1) * 1.6));
        b[Bc.W] = 0.55 - 0.2 * v; b[Bc.H] = 0; b[Bc.Bow] = 0.06 + 0.14 * v; b[Bc.Lunge] = 0.15; b[Bc.Land] = 0; b[Bc.Low] = 0.35; b[Bc.Side] = 0;
      } else {
        // (a beat on the chiburi pose, then back up to the guard; the point lifted on the way, so
        // it does not dip to the ground between the two)
        const u = smoother(Math.max(0, t - T4) / 0.27);
        PB.copy(CHI_P).lerp(SH_R, 0.12); p.lerpVectors(PB, GUARD_P, u); q.slerpQuaternions(CHI2_Q, GUARD_Q, u);
        p.y += 0.12 * Math.sin(Math.PI * u); liftTip(q, 0.18 * Math.sin(Math.PI * u));
        BA[Bc.W] = 0.35; BA[Bc.H] = 0; BA[Bc.Bow] = 0.2; BA[Bc.Lunge] = 0.15; BA[Bc.Land] = 0; BA[Bc.Low] = 0.35; BA[Bc.Side] = 0;
        lerpB(BA, GUARD_B, u, b);
      }
      break;
    }
  }
  // (a cut on the run ends no lower than this: the body's lean on the stride would put a
  // shomen's point into the ground; the bend is mostly taken out on the run for the same reason)
  if (s.plan === Pl.Cut && runs(c)) { LT.set(1, 0, 0).applyQuaternion(q); const below = Math.asin(Math.min(1, Math.max(0, -LT.y))); if (below > 0.35) liftTip(q, below - 0.35); }
  clearHilt(p, q);
}
// The hips go a beat ahead of the chest and about half as far.
const leads = (s: KatState): boolean => s.plan === Pl.Cut || s.plan === Pl.After || s.plan === Pl.Draw;
const LEAD = 0.035;
const runs = (c: MoveCtx): boolean => c.cue.sprint * (1 - c.cue.reload) > 0.5 || c.cue.run > 0.5;
// The next swing's cut, if it comes on time.
const nextCut = (s: KatState, c: MoveCtx): number => pickCut(s.cut, (c.in.combo + 1) % 3, c.in.id, (c.in.swingN + 1) & 255, runs(c));

// Which plan this frame is, and what makes it a new one.
function choose(s: KatState, c: MoveCtx): void {
  const i = c.in, now = i.now, run = runs(c);
  let plan: number, key: number;
  const su = c.cue.su, inCut = now - i.swingAt < 1000 * (s.wind + strikeLen(s.I) + 0.65) || (i.firing && now - i.swingAt < 1200);
  if (i.art === Art.Flash) { plan = Pl.Draw; key = 1e6 + Math.round(i.artStart); }
  else if (c.cue.after >= 0 && i.artWas === Art.Flash) { plan = Pl.After; key = 2e6 + Math.round(i.artEnd); }
  else if (i.swingAt > -1e8 && (su >= 0 || inCut)) { plan = Pl.Cut; key = 3e6 + Math.round(i.swingAt) * 2 + (i.firing ? 1 : 0); }
  else if (run) { plan = Pl.Run; key = 4; }
  else { plan = Pl.Guard; key = 5; }
  if (key === s.key) return;
  const newSwing = plan === Pl.Cut && (s.plan !== Pl.Cut || Math.floor((key - 3e6) / 2) !== Math.floor((s.key - 3e6) / 2));
  if (newSwing) {
    // A new swing: the interval measured from the last one in a string, else the host's for
    // the first (input.ts swingLen: the rate track, a pair, Crimson Tempest); the cut picked
    // from where the last one ended, a wind-up when the blade was not already waiting in the
    // chamber.
    const d = (i.swingAt - s.lastSwing) / 1000;
    if (d > 0.15 && d < 0.8) s.I = d; else if (i.swingLen > 0) s.I = i.swingLen / 1000;
    const chained = s.plan === Pl.Cut && d < 1.3, ready = chained && (s.key - 3e6) % 2 === 1;
    s.prev = s.cut;
    s.cut = pickCut(chained ? s.cut : -1, i.combo, i.id, i.swingN & 255, run);
    s.wind = ready ? 0 : 0.13;
    s.lastSwing = i.swingAt;
  }
  s.plan = plan; s.key = key;
  s.t0 = plan === Pl.Cut ? i.swingAt : plan === Pl.Draw ? i.artStart : plan === Pl.After ? i.artEnd : now;
  // Where the plan sets out from: the pose the figure is in.
  s.sp.copy(s.op); s.sq.copy(s.oq); for (let j = 0; j < NB; j++) s.sb[j] = s.ob[j];
  s.started = true;
}

const TP = new THREE.Vector3(), TQ = new THREE.Quaternion(), TB = [0, 0, 0, 0, 0, 0, 0], TP2 = new THREE.Vector3(), TQ2 = new THREE.Quaternion(), TB2 = [0, 0, 0, 0, 0, 0, 0], WV = new THREE.Vector3();
const HL = 0.07, BODY_HL = 0.05;
// The hilt kept in the right arm's reach, eased in near the end of it, so the hand stays on it
// and the elbow is never quite straight.
const SH_R = new THREE.Vector3(0, 0.388, -0.164), RA = 0.37, RB = 0.41;
function reach(p: V3): void {
  const ra = RA, rb = RB;
  WV.subVectors(p, SH_R); const d = WV.length();
  if (d > ra) p.copy(SH_R).addScaledVector(WV, (ra + (rb - ra) * Math.tanh((d - ra) / (rb - ra))) / d);
}
// The single katana's clocks, plan, blade and body cues, run in prepare so the body has them.
function katPrepare(s: KatState, c: MoveCtx): void {
  const i = c.in, q = c.cue, dt = Math.max(1e-4, i.dt);
  if (!posesRead) readPoses();
  bladePrepare(s, c, KATANA);
  sheathe(c);
  if (q.leg === null) return;
  const first = !s.started;
  if (first) { s.op.copy(GUARD_P); s.oq.copy(GUARD_Q); for (let j = 0; j < NB; j++) s.ob[j] = GUARD_B[j]; }
  const was = s.key;
  choose(s, c);
  const t = (i.now - s.t0) / 1000;
  sample(s, c, t, TP, TQ, TB);
  if (leads(s)) { sample(s, c, t + LEAD, TP2, TQ2, TB2); TB[Bc.H] = 0.5 * TB2[Bc.W]; }
  if (first) {
    // (each Inertial told what it carries, with nothing to carry yet)
    s.ip.start(TP, s.vp.set(0, 0, 0), TP, s.vp); s.iq.start(TQ, s.vq.set(0, 0, 0), TQ, s.vq);
  } else if (was !== s.key) {
    // The difference between where it was going and where the new plan has it is decayed away.
    // (its velocity taken forward: before its start a plan is not defined)
    sample(s, c, t + 1 / 240, TP2, TQ2, TB2);
    WV.subVectors(TP2, TP).multiplyScalar(240);
    qLog(SQ2.copy(TQ2).multiply(SQ3.copy(TQ).invert()), SD, true).multiplyScalar(240);
    // (the sampled start equals the pose it set out from, so only the velocity is handed on)
    s.ip.start(s.op, s.vp, TP, WV); s.iq.start(s.oq, s.vq, TQ, SD);
  }
  s.ip.step(HL, dt); s.iq.step(HL, dt);
  s.ip.apply(TP, TP); s.iq.apply(TQ, TQ);
  reach(TP);
  // The taunt's one-handed carry, eased in as the hand lets go.
  const tc = q.tp.carry;
  if (tc > 0) {
    TAUNT_Q.setFromEuler(EU.set(TAUNT_KATANA[3], TAUNT_KATANA[4] - q.tp.twist, TAUNT_KATANA[5], 'YZX'));
    TP.lerp(TAUNT_P, tc); TQ.slerp(TAUNT_Q, tc);
  }
  s.vp.subVectors(TP, s.op).multiplyScalar(1 / dt);
  qLog(SQ2.copy(TQ).multiply(SQ3.copy(s.oq).invert()), s.vq, true).multiplyScalar(1 / dt);
  s.op.copy(TP); s.oq.copy(TQ);
  // The body's cues through springs, so the trunk takes them in without a jolt (the step in
  // slower: the whole body goes with it).
  for (let j = 0; j < NB; j++) {
    if (first) { s.bc[j].x = TB[j]; s.bc[j].v = 0; }
    s.ob[j] = s.bc[j].step(TB[j], j === Bc.Lunge ? 0.1 : (s.plan === Pl.Cut || s.plan === Pl.After) && (j === Bc.Land || j === Bc.Low || j === Bc.Bow) ? 0.07 : BODY_HL, dt);
  }
  // The cues the body reads: the chest's turn over the hips', the step and the sink, the bend.
  const run = runs(c) ? 1 : 0, b = s.ob;
  q.tw = b[Bc.W] - b[Bc.H]; q.twH = b[Bc.H];
  q.bow = b[Bc.Bow] * (1 - 0.6 * run); q.lunge = b[Bc.Lunge] * (1 - run); q.land = Math.max(0, b[Bc.Land]) * (1 - 0.6 * run); q.low = Math.max(0, b[Bc.Low]) * (1 - 0.5 * run);
  q.hop = 0; q.heave = 0; s.side = b[Bc.Side] * (1 - run);
  // The fighting stance held through the guard too (feet apart, knees soft) while standing; not
  // in a walk or a run unless cutting (loco's stride with it is not the same at 30 and 144 Hz),
  // nor kneeling or held (it fights loco's kneel: the pelvis shook every frame).
  const busy = q.kneel > 0.01 || i.held || !i.alive;
  q.stanceWant = busy ? 0 : i.firing || s.plan === Pl.Cut || s.plan === Pl.Draw || s.plan === Pl.After ? 1 : run ? 0 : q.still;
  const art = i.art !== Art.None, after = q.after >= 0 && i.artWas === Art.Flash;
  const saya = art && i.art === Art.Flash ? smoother((i.now - i.artStart) / 120) : after && q.after * 0.7 < 0.4 ? 1 : 0;
  q.onSaya = damp(q.onSaya, saya, saya > q.onSaya ? 0.02 : 0.04, dt);
  q.free = damp(q.free, s.plan === Pl.Run && !i.firing ? 1 : s.plan === Pl.Guard ? tc : 0, 0.06, dt);
}

// The body under it: the step in and the sink, the chest turned and bent; the head kept on the aim.
function katBody(s: KatState, c: MoveCtx, out: Layer): void {
  const q = c.cue, b = out.body;
  b.pelvisP.y += -0.08 * q.land;
  b.pelvisP.x += Math.cos(c.in.aim) * q.lunge; b.pelvisP.z += Math.sin(c.in.aim) * q.lunge;
  // (the hips' shift across, kept in the move: no cue carries it)
  const sd = s.side; b.pelvisP.x -= Math.sin(c.in.aim) * sd; b.pelvisP.z += Math.cos(c.in.aim) * sd;
  addRot(b.rot, J.Spine, 0, q.tw, -q.bow);
  addRot(b.rot, J.Head, 0, -0.8 * (q.tw + q.twH), 0.6 * q.bow);
}

function katWeapon(s: KatState, c: MoveCtx, out: Layer): void {
  out.weapon.f.p.copy(s.op); out.weapon.f.q.copy(s.oq);
  out.show.flash = c.cue.drawing && c.cue.artU > 0.45 && Math.floor(c.in.now / 60) % 2 === 0;
}

export const katana: Move<KatState> = {
  id: 'katana', prio: 10, channels: Ch.Weapon | Ch.HandR | Ch.HandL,
  init: katState,
  active: (_s, c) => c.in.weapon === KATANA && !c.in.dual && c.cue.leg !== null,
  prepare(s, c) { if (c.in.weapon === KATANA && !c.in.dual) katPrepare(s, c); else s.started = false; },
  update(s, c, out) { katBody(s, c, out); },
  weapon(s, c, out) { katWeapon(s, c, out); },
  hands(_s, c, out) { katanaHands(c, out); },
};
