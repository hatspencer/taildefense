// The weapon leads, the hands follow (build spec 2.4, solveHold), in two steps a frame. seat:
// the weapon brought within the gun arm's reach and each hand's target put on its grip (the off
// hand on the fore-end). The moves' hands phase then takes hands off the weapon. solve: the
// weapon pushed clear of the body and within both arms' reach (the off hand sliding back along
// a gun's rail first), then each arm solved once by ik.ts solveArm onto its grip.
//
// A grip is a palm point and the axis the fingers close round (the roll about it free): a hand
// on it has its palm exactly there, the axis exactly along it, and the palm rolled round the
// handle towards the elbow, so the wrist neither flexes nor folds back. The elbow's swivel is
// chosen for the wrist (its side bend and the forearm's twist inside their limits), the body and
// the weapon kept clear of the forearm, and the rules of ik.ts, then rides solveArm's spring.
// The forearm takes half the hand's twist about its length, the wrist the rest. Grips out of
// reach: the weapon gives way, so the arm stays inside its soft reach and keeps its length.
// Nothing turns a hand over in a frame: its roll round a handle is limited in the weapon's
// space, and a hand not wholly on its grip turns on a short spring.
import * as THREE from 'three/webgpu';
import { BODY, Open, clearAhead, clearReach, handReach, inBody, palmOf } from '../heroHands';
import { K } from '../heroKit';
import { gripAxis, rigOf } from './grips';
import type { ShapeHand } from './handRig';
import { CLAV_MAX, SOFT, type ArmOut, type LimbState, armOut, limbState, solveArm } from './ik';
import { CritQ, damp, slerpVia, smoother, wrapPi } from './math';
import type { Capsule, Cues, HeroParts, Layer, RigInfo, V3 } from './types';

type Q = THREE.Quaternion;
// One arm's memory: the solver's (swivel spring), its last answer, the hand's way to its wrist
// and its knuckles' axis (torso space), the forearm's twist, and what &bones draws.
export interface ArmState {
  limb: LimbState; out: ArmOut; y: V3; x: V3; tau: number; started: boolean;
  pole: V3; elbow: V3; wrist: V3; reach: number; path: Q; goal: number; yw: V3; ye: V3; gs: number; rdir: number; rollOk: boolean; free: CritQ;
  lp: V3; lg: number; off: V3; ow: number; ot: number;
}
const armState = (): ArmState => ({ limb: limbState(), out: armOut(), y: new THREE.Vector3(0, 1, 0), x: new THREE.Vector3(1, 0, 0), tau: 0, started: false,
  pole: new THREE.Vector3(), elbow: new THREE.Vector3(), wrist: new THREE.Vector3(), reach: 0, path: new THREE.Quaternion(), goal: 0, yw: new THREE.Vector3(), ye: new THREE.Vector3(0, 1, 0), gs: 0, rdir: 0, rollOk: false, free: new CritQ(),
  lp: new THREE.Vector3(), lg: 0, off: new THREE.Vector3(), ow: 0, ot: 1e9 });

// What the solve keeps per survivor and the tests read: where each palm was meant to be, the axis
// it closes round, how fully it holds the weapon, its shape, the turn of what it holds; and each
// arm's state (made on the first solve). hs: the old solver's hand state, no longer read.
export interface HoldState {
  hs: unknown[]; palm: V3[]; axis: V3[]; grip: number[]; shape: number[];
  held: THREE.Quaternion[]; rigs: ShapeHand[]; arms?: [ArmState, ArmState]; kind?: number; caps?: Capsule[];
}
const armsOf = (s: HoldState): [ArmState, ArmState] => s.arms ?? (s.arms = [armState(), armState()]);

// The room a hand on a weapon keeps from the body, for the forearm behind it.
const CLEAR = 0.06 * K;
// The room round the body's box a weapon giving way to the arms' reach keeps its held palms.
const GIVE_ROOM = 0.06 * K, GIVE_TRIES = 4;
// The room a loose hand keeps from the body's box (heroHands.BODY, the coat stands out of it):
// at its palm, and at its wrist.
const HAND_ROOM = 0.06 * K, WRIST_ROOM = 0.03 * K;
// How far inside the soft reach a held wrist is kept (of the arm's length), so the solve never
// leaves it short.
const MARGIN = 0.004;
// The wrist's limits (rad): side bend towards the thumb and the little finger, kept a little
// inside the test's 25 and 35 degrees; the side bend past which the wrist folds over (an elbow
// kept down costs a bent wrist up to here, not past it); the forearm's whole twist past which it
// costs most.
const RADIAL = 0.40, ULNAR = 0.56, FOLD = 1.1, TWIST = 0.8 * Math.PI;
// Swivel candidates round the reach.
const N_SW = 24;
// The fastest the palm rolls round its handle against the weapon (rad/s): an elbow passing
// across the handle's line turns it round, not over.
const ROLL_RATE = 60;
let RATE = ROLL_RATE;
// The free hand's spring (s), and the time it is stepped by in this solve (once a frame).
const FREE_HL = 0.025, GS_HL = 0.03;
let FREE_DT = 0;
// The fastest the elbow swings round the reach to get a hand out of trouble (rad/s).
const OMEGA = 14;
// How much cheaper another valley of the swivel's cost must be before the elbow crosses to it.
const HYST = 5;
const COSTS: number[] = new Array(24).fill(0);
// The farthest ahead of the elbow its goal is put (rad).
const AHEAD = 1.4;
// How near the handle's line (of the hand's length to its wrist) the elbow may come before the
// palm's roll leans on the way it had rather than on the elbow.
const LINE = 0.05;
// What the elbow pays (per hand-length) for keeping its palm's roll on the way it had, and for
// coming within 1.2 hand-lengths of the handle's line (where the forearm folds back over the
// wrist whatever the palm's roll).
const ROLL_W = 4, WALL = 400;
const DOWN = new THREE.Vector3(0, -1, 0), YA = new THREE.Vector3(0, 1, 0);
const V = new THREE.Vector3(), V2 = new THREE.Vector3(), V3_ = new THREE.Vector3(), A_ = new THREE.Vector3(), B_ = new THREE.Vector3();
const N = new THREE.Vector3(), R0 = new THREE.Vector3(), R1 = new THREE.Vector3(), SP = new THREE.Vector3(), E = new THREE.Vector3(), W = new THREE.Vector3();
const Y = new THREE.Vector3(), Y2 = new THREE.Vector3(), X = new THREE.Vector3(), Z = new THREE.Vector3(), F = new THREE.Vector3(), HZ = new THREE.Vector3(), XF = new THREE.Vector3();
const QG = new THREE.Quaternion(), QF = new THREE.Quaternion(), QH = new THREE.Quaternion(), QU = new THREE.Quaternion(), QT = new THREE.Quaternion(), QR = new THREE.Quaternion();
const M = new THREE.Matrix4();

// Where the shoulder ends when its clavicle reaches for a wrist at w (as ik.ts solveArm turns it).
function clavShoulder(rig: RigInfo, s: number, w: V3, out: V3): V3 {
  const sh0 = rig.shoulder[s], piv = rig.clav[s], D = rig.upper + rig.fore;
  const ca = Math.min(CLAV_MAX, Math.max(0, (sh0.distanceTo(w) / D - 0.85) * 2));
  A_.subVectors(sh0, piv); B_.subVectors(w, piv);
  Z.crossVectors(A_, B_);
  if (Z.lengthSq() < 1e-10 || ca <= 0) return out.copy(sh0);
  return out.copy(A_.applyQuaternion(QT.setFromAxisAngle(Z.normalize(), ca))).add(piv);
}
// The farthest a wrist may be from the shoulder's rest point along unit d and still be reached
// inside the soft reach, the clavicle helping: bisected once a frame per arm.
function reachAlong(rig: RigInfo, s: number, d: V3): number {
  const D = rig.upper + rig.fore, lim = (1 - SOFT - MARGIN) * D, sh0 = rig.shoulder[s];
  let lo = lim, hi = D * 1.15;
  for (let k = 0; k < 12; k++) {
    const m = (lo + hi) / 2;
    V3_.copy(sh0).addScaledVector(d, m);
    if (V3_.distanceTo(clavShoulder(rig, s, V3_, SP)) <= lim) lo = m; else hi = m;
  }
  return lo;
}
// How far a wrist at w is past its reach (0 inside it), and the reach along its way, into st.
function overReach(rig: RigInfo, s: number, w: V3, st: ArmState): number {
  V.subVectors(w, rig.shoulder[s]);
  const d = V.length();
  st.reach = reachAlong(rig, s, V.multiplyScalar(1 / Math.max(d, 1e-6)));
  return Math.max(0, d - st.reach);
}

// The smallest move t of a weapon that brings every held wrist within its reach: the nearest
// point to 0 in the balls of centre sh0 - wrist and radius reach / weight (a hand partly on the
// weapon binds it less, not at all when off). Two balls at most: the gun hand and the off hand.
const C1 = new THREE.Vector3(), C2 = new THREE.Vector3(), T1 = new THREE.Vector3(), TC = new THREE.Vector3();
function nearestIn(out: V3, o1: V3, r1: number, o2: V3 | null, r2: number): V3 {
  const inside = (p: V3, o: V3, r: number) => p.distanceTo(o) <= r + 1e-7;
  out.set(0, 0, 0);
  if (inside(out, o1, r1) && (!o2 || inside(out, o2, r2))) return out;
  // Onto the first ball; then onto the second; then onto the circle where they meet.
  const onto = (o: V3, r: number, t: V3) => { const l = o.length(); return l <= r ? t.set(0, 0, 0) : t.copy(o).multiplyScalar(1 - r / l); };
  onto(o1, r1, out);
  if (!o2 || inside(out, o2, r2)) return out;
  onto(o2, r2, out);
  if (inside(out, o1, r1)) return out;
  V.subVectors(o2, o1);
  const d = V.length();
  if (d < 1e-6) return out;
  V.multiplyScalar(1 / d);
  const x = (d * d + r1 * r1 - r2 * r2) / (2 * d), rr = r1 * r1 - x * x;
  TC.copy(o1).addScaledVector(V, x);
  // Apart (reach too short for both): halfway between them.
  if (rr <= 0) return out.copy(o1).addScaledVector(V, (d + r1 - r2) / 2);
  V2.copy(TC).negate().addScaledVector(V, TC.dot(V));
  if (V2.lengthSq() < 1e-12) V2.set(V.y, V.z, V.x).cross(V);
  return out.copy(TC).addScaledVector(V2.normalize(), Math.sqrt(rr));
}

// The wrist of a hand whose palm is at p, its way to its wrist y.
const wristOf = (p: V3, y: V3, wr: number, out: V3) => out.copy(p).addScaledVector(y, wr);

// The weapon g (and the hand targets on it, by how much each holds it) moved by t. Guarded, it
// gives way only as far back as its held palms keep out of the room round the body's box
// (GIVE_ROOM): the rest of a reach the body stops is the hand's to fall short. True if it did.
function moveWeapon(g: THREE.Object3D, t: V3, targets: [V3, number][], guard = false): boolean {
  if (t.lengthSq() < 1e-14) return false;
  let short = false;
  if (guard && t.x < 0) {
    const deeper = (x: number) => targets.some(([p, w]) => {
      if (w <= 0.25) return false;
      const k = Math.min(1, w);
      PB.set(p.x + x * k, p.y + t.y * k, p.z + t.z * k);
      return clearAhead(PB, GIVE_ROOM) > clearAhead(p, GIVE_ROOM) + 1e-4;
    });
    if (deeper(t.x)) {
      let lo = t.x, hi = 0;
      for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (deeper(m)) lo = m; else hi = m; }
      t.x = hi; short = true;
    }
  }
  g.position.add(t); g.updateMatrix();
  for (const [p, w] of targets) p.addScaledVector(t, Math.min(1, w));
  return short;
}

// The hands put on the weapon (out.hand, Chest space, scaled) once compose has placed it: the gun
// brought within the gun arm's reach first, as the moves' hands phase reads where it is.
export function seat(h: HeroParts, q: Cues, out: Layer, s: HoldState): void {
  const rig = rigOf(h.weapon, h.evo), main = rig.grips.main!, sup = rig.grips.support!, arms = armsOf(s);
  const [R, L] = out.hand, info = h.info;
  const wR = handReach(main.shape!), wL = handReach(h.dual ? main.shape! : sup.shape!);
  R.p.copy(main.p).applyMatrix4(h.gun.matrix); gripAxis(main, R.a).transformDirection(h.gun.matrix);
  reachIn(h.gun, info, 0, R.p, wR, arms[0], 1, []);
  if (h.dual) {
    // Put away, the second weapon stays in its scabbard or belt rather than following the arm.
    L.p.copy(main.p).applyMatrix4(h.gun2.matrix); gripAxis(main, L.a).transformDirection(h.gun2.matrix);
    reachIn(h.gun2, info, 1, L.p, wL, arms[1], 1, [], 1 - smoother(q.tp.stow));
  } else { L.p.copy(sup.p).applyMatrix4(h.gun.matrix); gripAxis(sup, L.a).transformDirection(h.gun.matrix); }
  R.w = L.w = 1; R.shape = L.shape = Open; out.prop = -1;
}
// The weapon g moved toward the shoulder of side s until the wrist of the palm at p (weight w)
// is within reach; the targets on it go with it.
function reachIn(g: THREE.Object3D, info: RigInfo, side: number, p: V3, wr: number, st: ArmState, w: number, more: [V3, number][], k = 1): void {
  if (w <= 1e-3 || k <= 0) return;
  // Held back by the body, it gives way across instead, a few times over.
  for (let n = 0; n < GIVE_TRIES; n++) {
    wristOf(p, st.ye, wr, W);
    if (overReach(info, side, W, st) <= 1e-5) return;
    C1.subVectors(info.shoulder[side], W);
    nearestIn(T1, C1, st.reach / w, null, 0).multiplyScalar(k);
    if (!moveWeapon(g, T1, [[p, 1], ...more], true)) return;
  }
}

// How much of the clearance a hand gripping by g asks of its weapon: all of it from g 0.75.
const clearBy = (g: number) => { const x = Math.min(1, Math.max(0, (g - 0.25) / 0.5)); return x * x * (3 - 2 * x); };
const GR = new THREE.Vector3(), GL = new THREE.Vector3(), GP = new THREE.Vector3(), F1 = new THREE.Vector3(), F2 = new THREE.Vector3(), LN = new THREE.Line3();
// A hand coming onto its grip (weight g past SEAT0) is drawn onto the grip point gp: kept within
// about SEAT_R (1 - g) / (g - SEAT0) of it, softly, so the last of a grab closes round the
// handle rather than arriving through it, and the target never jumps.
const SEAT0 = 0.5, SEAT_R = 0.2;
function seatOn(t: V3, g: number, gp: V3): void {
  if (g <= SEAT0 || g >= 1) return;
  const r = SEAT_R * (1 - g) / (g - SEAT0), d = t.distanceTo(gp);
  if (d > 1e-6) t.lerp(gp, 1 - 1 / Math.sqrt(1 + (d / r) ** 2));
}
// A hand whose hold changes at once (a move that cuts its weight between frames) eases from
// where it was over a fifth of a second or so: its palm keeps an offset from the target that dies
// away, in the weapon's space (it leaves from where the weapon has it), and its turn rides a
// spring as slow (IHL). A hand cut onto its grip is not eased: the
// grip is where it must be.
const IDUR = 0.2, IHL = 0.05, ICUT = 0.6;
function relax(st: ArmState, t: V3, g: number, held: THREE.Object3D, dt: number): void {
  if (g < 0) { st.ow = 0; st.ot = 1e9; st.lg = 0; return; }
  if (st.started && Math.abs(g - st.lg) > ICUT && g < 0.999) { st.off.copy(st.lp); st.ot = 0; }
  else st.ot = g >= 0.999 ? 1e9 : st.ot + dt;
  st.ow = 1 - smoother(Math.min(1, st.ot / IDUR));
  if (st.ow > 1e-4) t.lerp(V.copy(st.off).applyMatrix4(held.matrix), st.ow);
  st.lg = g;
}
// Both arms posed on the hands' targets; s keeps what the tests read.
export function solve(h: HeroParts, q: Cues, out: Layer, s: HoldState, dt: number): void {
  const rig = rigOf(h.weapon, h.evo), main = rig.grips.main!, sup = rig.grips.support!, info = h.info, arms = armsOf(s);
  const [R, L] = out.hand, TR = R.p, TL = L.p, ua = info.upper, fa = info.fore, leg = q.leg !== null;
  const gR = Math.min(1, R.w), gL = Math.min(1, L.w);
  const [aR, aL] = arms;
  relax(aR, TR, gR, h.gun, dt); relax(aL, TL, q.onSaya > 0.01 ? -1 : gL, h.dual ? h.gun2 : h.gun, dt);
  let oL = L.shape;
  // What the off hand carries, it closes round.
  if (out.prop >= 0 && oL === Open) oL = out.prop === 6 ? sup.shape! : main.shape!;
  const sR = gR >= 0.5 || aR.ow > 0.5 ? main.shape! : R.shape, sL = gL >= 0.5 || aL.ow > 0.5 ? (h.dual ? main.shape! : sup.shape!) : oL;
  const wR = handReach(sR), wL = handReach(sL);
  // A pair's second weapon put away for the taunt stays where it was put, whatever the hand does.
  const stowed = h.dual && q.tp.stow > 0.001 && gL < 0.999;
  const onSaya = q.onSaya > 0.01;
  // Nothing held inside the body: a weapon whose grip or hilt a pose puts in the chest or the
  // belly comes forward until the hands and forearms on it are clear; eased off as a hand lets
  // go, so the weapon does not jump back the moment it does.
  const shR = info.shoulder[0], shL = info.shoulder[1];
  const pR = gR > 0.25 ? clearReach(TR, shR, CLEAR, ua, fa) * clearBy(gR) : 0;
  // (going away for the taunt, it is let into its scabbard or belt as it goes, not all at once)
  const pL = gL > 0.25 && q.onSaya < 0.5 && !stowed ? clearReach(TL, shL, CLEAR, ua, fa) * clearBy(gL) * (h.dual ? 1 - smoother(q.tp.stow) : 1) : 0;
  if (h.dual) { h.gun.position.x += pR; TR.x += pR; h.gun2.position.x += pL; TL.x += pL; h.gun2.updateMatrix(); }
  else { const push = Math.max(pR, pL); h.gun.position.x += push; TR.x += push * gR; TL.x += push * gL; }
  h.gun.updateMatrix();
  // Reach: the weapon gives way to the hands that hold it. A pair: each gun to its own hand. A
  // gun with a fore-end: the gun to the gun hand, then the off hand slides back along the rail
  // towards the grip, then the gun to both. A hilt or the crowbar's haft: the weapon to both.
  // The reach moves the weapons without turning them: their turn and grips' axes are known now.
  // A weapon swapped in one frame (a cut, not the switch move): the palms keep their roll on
  // the new one, so the hands turn no more than its grips do.
  const kind = h.weapon * 64 + h.evo * 2 + (h.dual ? 1 : 0);
  RATE = s.kind === undefined || s.kind === kind ? ROLL_RATE : 0; s.kind = kind;
  s.held[0].copy(h.gun.quaternion); s.held[1].copy(onSaya && q.onSaya > 0.5 ? q.sayaQ : h.dual ? h.gun2.quaternion : h.gun.quaternion);
  // The axes of the grips themselves (the targets' axes are blended toward a free hand's by
  // the moves, and a blend between near-opposite axes turns over): a hand closes round these.
  gripAxis(main, GR).transformDirection(h.gun.matrix);
  if (onSaya) GL.copy(L.a);
  else if (h.dual) gripAxis(main, GL).transformDirection(h.gun2.matrix);
  else gripAxis(sup, GL).transformDirection(h.gun.matrix);
  expect(aR, TR, GR, s.held[0], dt); expect(aL, TL, GL, s.held[1], dt);
  if (h.dual) {
    reachIn(h.gun, info, 0, TR, wR, aR, gR, []);
    reachIn(h.gun2, info, 1, TL, wL, aL, gL, [], 1 - smoother(q.tp.stow));
  } else if (onSaya) {
    reachIn(h.gun, info, 0, TR, wR, aR, gR, []);
  } else {
    const handle = leg || h.weapon === 6;
    if (!handle) {
      reachIn(h.gun, info, 0, TR, wR, aR, gR, [[TL, gL]]);
      if (gL > 1e-3) slide(h.gun, info, TL, wL, aL, gL, sup.slide!);
      // The off hand slid back toward the body takes the gun forward with it, as it would have
      // had the slide come first.
      const pS = gL > 0.25 && q.onSaya < 0.5 ? clearReach(TL, shL, CLEAR, ua, fa) * clearBy(gL) : 0;
      if (pS > 0) { h.gun.position.x += pS; h.gun.updateMatrix(); TR.x += pS * gR; TL.x += pS * gL; }
    }
    both(h.gun, info, TR, wR, gR, TL, wL, gL, aR, aL);
  }
  // A hand coming onto its grip is seated on it before its weight reaches 1 (after the weapon
  // gave way, so the weapon does not chase the hand).
  seatOn(TR, gR, GP.copy(main.p).applyMatrix4(h.gun.matrix));
  if (!(h.dual && q.tp.stow > 0.001) && q.onSaya <= 0.01) {
    if (h.dual) GP.copy(main.p).applyMatrix4(h.gun2.matrix);
    else if (sup.slide) LN.set(F1.copy(sup.slide[0]).applyMatrix4(h.gun.matrix), F2.copy(sup.slide[1]).applyMatrix4(h.gun.matrix)).closestPointToPoint(TL, true, GP);
    else GP.copy(sup.p).applyMatrix4(h.gun.matrix);
    seatOn(TL, gL, GP);
  }
  // The weapons' proxies the forearms keep out of, in the arms' space (kept for &bones). The
  // rigs list none yet; a capsule down the mesh's box was tried and bent more wrists than it
  // freed forearms.
  const caps: Capsule[] = s.caps ?? (s.caps = []);
  caps.length = 0;
  proxies(h.gun, rig.proxy, caps);
  if (h.dual && !stowed) proxies(h.gun2, rig.proxy, caps);
  arm(info, 0, aR, h.armR.upper, h.armR.lower, h.hand[0], TR, R.a, GR, gR, wR, caps, s.held[0], dt);
  // The reach judged the wrist round the grip from last frame's elbow: an elbow swinging fast
  // puts it elsewhere, and the arm falls short. The weapon then gives way to the gun hand.
  if (gR >= 0.999) {
    palmOf(h.armR.upper, h.armR.lower, h.hand[0], sR, V).sub(TR);
    if (V.lengthSq() > 1e-10) {
      h.gun.position.add(V); h.gun.updateMatrix(); TR.add(V);
      if (!h.dual) TL.addScaledVector(V, Math.min(1, gL));
    }
  }
  arm(info, 1, aL, h.armL.upper, h.armL.lower, h.hand[1], TL, L.a, GL, gL, wL, caps, s.held[1], dt);
  // Each palm kept in its weapon's space: a hand let go leaves from where the weapon has it.
  M.copy(h.gun.matrix).invert(); aR.lp.copy(TR).applyMatrix4(M);
  if (h.dual) M.copy(h.gun2.matrix).invert();
  aL.lp.copy(TL).applyMatrix4(M);
  s.palm[0].copy(TR); s.palm[1].copy(TL); s.axis[0].copy(R.a); s.axis[1].copy(L.a);
  s.grip[0] = gR; s.grip[1] = gL; s.shape[0] = sR; s.shape[1] = sL;
  s.rigs[0].show(sR); s.rigs[1].show(sL);
}

// The weapon moved (if it must) so both hands that hold it are within reach.
function both(g: THREE.Object3D, info: RigInfo, TR: V3, wR: number, gR: number, TL: V3, wL: number, gL: number, aR: ArmState, aL: ArmState): void {
  for (let n = 0; n < GIVE_TRIES; n++) {
    const over = (gR > 1e-3 ? overReach(info, 0, wristOf(TR, aR.ye, wR, W), aR) : 0) + (gL > 1e-3 ? overReach(info, 1, wristOf(TL, aL.ye, wL, E), aL) : 0);
    if (over <= 1e-5) return;
    C1.subVectors(info.shoulder[0], wristOf(TR, aR.ye, wR, W));
    C2.subVectors(info.shoulder[1], wristOf(TL, aL.ye, wL, E));
    if (gR <= 1e-3) nearestIn(T1, C2, aL.reach / gL, null, 0);
    else if (gL <= 1e-3) nearestIn(T1, C1, aR.reach / gR, null, 0);
    else nearestIn(T1, C1, aR.reach / gR, C2, aL.reach / gL);
    if (!moveWeapon(g, T1, [[TR, gR], [TL, gL]], true)) return;
  }
}

// The off hand short of the fore-end slides back along the rail (fore-end to grip, weapon space)
// until its wrist is within reach, as far as it holds the gun.
function slide(g: THREE.Object3D, info: RigInfo, T: V3, wr: number, st: ArmState, w: number, rail: [V3, V3]): void {
  wristOf(T, st.ye, wr, W);
  if (overReach(info, 1, W, st) <= 0) return;
  V2.copy(rail[1]).sub(rail[0]).transformDirection(g.matrix).multiplyScalar(rail[0].distanceTo(rail[1]) * w);
  // |c + u v| = r: the first u in [0, 1].
  C1.subVectors(W, info.shoulder[1]);
  const a = V2.lengthSq(), b = 2 * C1.dot(V2), c = C1.lengthSq() - st.reach * st.reach, disc = b * b - 4 * a * c;
  let u = 1;
  if (a > 1e-12 && disc >= 0) { const r = (-b - Math.sqrt(disc)) / (2 * a); if (r >= 0 && r <= 1) u = r; }
  T.addScaledVector(V2, u);
}

// The capsules of weapon g's rig into caps, in g's parent's space.
function proxies(g: THREE.Object3D, rigCaps: Capsule[], caps: Capsule[]): void {
  if (!g.visible) return;
  for (const c of rigCaps) if (c.r > 0) caps.push({ a: c.a.clone().applyMatrix4(g.matrix), b: c.b.clone().applyMatrix4(g.matrix), r: c.r * g.scale.x });
}

// The two directions across unit n (r1 = n x r0), as ik.ts measures the swivel.
function basis(n: V3, r0: V3, r1: V3): void {
  r0.copy(DOWN).addScaledVector(n, -DOWN.dot(n));
  if (r0.lengthSq() < 1e-6) r0.set(1, 0, 0).addScaledVector(n, -n.x);
  r0.normalize();
  r1.crossVectors(n, r0);
}

// The hand's frame for a palm at p holding round axis a, the elbow at e: x along a, y (to the
// wrist) across a towards the elbow, so the forearm lies in the hand's plane; where the elbow is
// nearly along the handle, the way it had. Into q and y.
// y (unit, across a) turned at most lim round a from where l (torso space) puts it.
function capRoll(y: V3, a: V3, l: V3, lim: number): void {
  V.copy(l).addScaledVector(a, -a.dot(l));
  if (V.lengthSq() < 1e-8) return;
  V.normalize();
  let ang = Math.atan2(V2.crossVectors(V, y).dot(a), V.dot(y));
  // Nearly half a turn away, it keeps the way it was already turning rather than dither.
  if (Math.abs(ang) > 2.4 && RDIR !== 0 && Math.sign(ang) !== RDIR) ang += RDIR * 2 * Math.PI;
  if (Math.abs(ang) > lim) { RDIR = Math.sign(ang); y.copy(V).applyAxisAngle(a, RDIR * lim); }
  else RDIR = 0;
}
let RDIR = 0;
// Where the reach expects the wrist this frame (st.ye): round the grip a at p toward last
// frame's elbow, which moves smoothly, its roll limited as the solve will limit it.
function expect(st: ArmState, p: V3, a: V3, held: Q, dt: number): void {
  if (!st.started) return;
  V3_.subVectors(st.elbow, p);
  st.ye.copy(V3_).addScaledVector(a, -a.dot(V3_));
  if (st.ye.lengthSq() < 1e-8) { st.ye.copy(st.y); return; }
  st.ye.normalize();
  RDIR = st.rdir;
  if (st.rollOk) capRoll(st.ye, a, RL.copy(st.yw).applyQuaternion(held), RATE * dt);
}
// The roll is turned at most ROLL by frame from the last one (RL, torso space) when it had one.
const RL = new THREE.Vector3(), YG = new THREE.Vector3();
let ROLL = Infinity, ROLL_ON = false;
function gripFrame(p: V3, a: V3, e: V3, last: V3, q: Q, y: V3, T: number): Q {
  y.subVectors(e, p).addScaledVector(a, -a.dot(V.subVectors(e, p)));
  const n = y.length();
  if (n < T) { V.copy(last).addScaledVector(a, -a.dot(last)); y.addScaledVector(V, (T - n) / Math.max(V.length(), 1e-6)); }
  y.normalize();
  if (ROLL_ON) capRoll(y, a, RL, ROLL);
  YG.copy(y);
  return frameOf(a, y, q);
}
// The free hand's frame: straight on the forearm (y from the wrist w to the elbow e), its
// knuckles turned to a about it.
function freeFrame(w: V3, a: V3, e: V3, lastX: V3, q: Q, y: V3): void {
  y.subVectors(e, w).normalize();
  X.copy(a).addScaledVector(y, -a.dot(y));
  const n = X.length(), T = 0.2;
  if (n < T) { V.copy(lastX).addScaledVector(y, -lastX.dot(y)); X.addScaledVector(V, (T - n) / Math.max(V.length(), 1e-6)); }
  X.normalize();
  frameOf(X, y, q);
}
// The rotation whose x and y are the unit, square x and y given.
function frameOf(x: V3, y: V3, q: Q): Q {
  X.copy(x); Z.crossVectors(x, y);
  M.makeBasis(X, y, Z);
  return q.setFromRotationMatrix(M);
}

// The hand's frame for the weight g between its free frame and its grip, the elbow at e, into q
// and y (palm to wrist), and the wrist w where that puts it.
function handFrame(st: ArmState, p: V3, a: V3, ga: V3, g: number, wr: number, e: V3, q: Q, y: V3, w: V3): void {
  if (g >= 1) gripFrame(p, ga, e, st.y, q, y, LINE * wr);
  else {
    // Its wrist reckoned on the way from the palm to the shoulder, not from last frame's hand,
    // so the hand and the elbow do not chase each other round the palm.
    wristOf(p, V3_.subVectors(SHO, p).normalize(), wr, w);
    freeFrame(w, a, e, st.x, QF, y);
    if (g > 0) slerpVia(QF, gripFrame(p, ga, e, st.y, QG, Y2, LINE * wr), g, st.path, q);
    else q.copy(QF);
    // Not wholly on its grip, the hand turns on a short spring, shorter the more it holds: an
    // elbow that swings fast near the shoulder, or a grip let go fast, does not throw it over.
    // How much it holds rises on a spring of its own here (gs), so a move that cuts to a grip
    // does not shorten the spring to nothing at once.
    if (st.started) q.copy(st.free.step(q, Math.max(FREE_HL * Math.sqrt(1 - Math.min(g, st.gs)), IHL * st.ow), FREE_DT));
    y.copy(YA).applyQuaternion(q);
  }
  wristOf(p, y, wr, w);
}

// How badly the elbow at swivel phi sits: off the rules' way, far from where it is, higher than
// a person's, the wrist bent sideways or the forearm twisted past their limits (a hand on its
// grip), the elbow or forearm in the body or a weapon's proxies. sp: the shoulder; n, r0, r1 the
// reach's axis and basis; ca, sa the upper arm's angle off the reach; end where the reach ends,
// the wrist fw of the way there from the elbow; hy the wrist's height over the shoulder in
// reaches; side -1 for the right arm, 1 for the left.
function cost(phi: number, rule: number, cur: number, sp: V3, n: V3, ua: number, ca: number, sa: number, p: V3, a: V3, g: number, wr: number, end: V3, fw: number, caps: Capsule[], hy: number, side: number): number {
  V.copy(R0).multiplyScalar(Math.cos(phi)).addScaledVector(R1, Math.sin(phi));
  E.copy(sp).addScaledVector(n, ua * ca).addScaledVector(V, ua * sa);
  let c = 8 * (1 - Math.cos(phi - rule)) + 2 * (1 - Math.cos(phi - cur));
  // A person's elbow: down at the ribs while the hand is at the chest or lower, at most level
  // with the shoulder until the hand is over the head, and a raised one in front of the head,
  // not out beside the ear. It outweighs a wrist bent past its limits, short of folding.
  const ey = (E.y - sp.y) / ua, lim = elbowLim(hy);
  c += (hy < 0.1 ? 80 : 80 - 75 * Math.min(0.4, hy - 0.1)) * Math.max(0, ey - lim);
  if (ey > -0.3) c += 60 * (ey + 0.3) * Math.max(0, side * (E.z - sp.z) / ua - 0.15);
  // The elbow and forearm out of the body and the weapons.
  let deep = 0;
  for (let k = 0; k < 3; k++) {
    V2.copy(E).lerp(end, k * 0.33 * fw);
    deep = Math.max(deep, inBody(V2));
    for (const cp of caps) deep = Math.max(deep, capDepth(V2, cp));
  }
  c += 40 * deep / (0.03 * K);
  if (g <= 0) return c;
  // The hand on its grip: its wrist and the forearm's twist for this elbow.
  Y.subVectors(E, p).addScaledVector(a, -a.dot(V2.subVectors(E, p)));
  if (Y.lengthSq() < 1e-10) return c + 10 * g;
  // The elbow too near the handle's line folds the wrist back over the hand.
  const off = Y.length();
  if (off < 1.6 * wr) c += g * 40 * (1.6 * wr - off) / wr + g * WALL * Math.max(0, 1.2 * wr - off) / wr;
  Y.normalize();
  // The palm turned round the handle from how it holds now: the elbow does not swing round it.
  if (ROLL_ON) { V2.copy(RL).addScaledVector(a, -a.dot(RL)); const l = V2.length(); if (l > 1e-4) c += g * ROLL_W * (1 - Y.dot(V2) / l); }
  F.subVectors(E, p).addScaledVector(Y, -wr).normalize();
  const dev = Math.asin(Math.max(-1, Math.min(1, F.dot(a))));
  // The forearm's frame: its axis F (wrist to elbow), the elbow's hinge across the bend.
  HZ.crossVectors(V, n).normalize();
  XF.crossVectors(F, HZ);
  X.copy(a).addScaledVector(F, -a.dot(F));
  const tau = Math.atan2(V2.crossVectors(XF, X).dot(F), XF.dot(X));
  c += g * (1.5 * dev * dev + 30 * Math.max(0, dev - RADIAL) + 30 * Math.max(0, -dev - ULNAR) + 150 * Math.max(0, Math.abs(dev) - FOLD)
    + 0.4 * (tau / Math.PI) ** 2 + 12 * Math.max(0, Math.abs(tau) - TWIST));
  return c;
}
const CP = new THREE.Vector3(), CD = new THREE.Vector3();
// The highest the elbow goes (the sine of the upper arm's rise) for the wrist hy reaches above
// the shoulder: 58 degrees down with the hand at the chest or lower, the shoulder's line with
// the hand at the crown, then up with it.
function elbowLim(hy: number): number {
  if (hy <= -0.1) return -0.85;
  if (hy <= 0.6) return -0.85 + 1.2 * (hy + 0.1);
  return Math.min(0.8, -0.01 + 2.7 * (hy - 0.6));
}
function capDepth(p: V3, c: Capsule): number {
  CD.subVectors(c.b, c.a);
  const l2 = CD.lengthSq(), u = l2 > 0 ? Math.max(0, Math.min(1, CP.subVectors(p, c.a).dot(CD) / l2)) : 0;
  return Math.max(0, c.r - p.distanceTo(CP.copy(c.a).addScaledVector(CD, u)));
}

// The swivel the rules ask for, as solveArm reckons them, for a wrist at w from the shoulder SP
// round the basis R0, R1; the way itself left in PR.
function ruleSwivel(w: V3, D: number, side: number): number {
  const fwd = Math.max(0, w.x - SP.x) / D, high = Math.max(0, w.y - SP.y) / D;
  PR.set(-0.6 * fwd, -1 - 0.5 * high, side * (0.6 + 0.3 * high)).normalize();
  return Math.atan2(PR.dot(R1), PR.dot(R0));
}

// One arm onto its hand's target: palm at p round axis a, weight g on the grip, wr from the palm
// to the wrist. The swivel chosen, solveArm stepped once and asked twice more where the elbow
// is for the refined wrist, then the bones written.
// The weight on a grip from which the hand's wrist, not its palm, ends the arm the elbow's place
// is looked for on.
const ON = 0.25;
// The wrist, the end of the reach and the elbow the search for that place works with.
const WS = new THREE.Vector3(), AIM = new THREE.Vector3(), EG = new THREE.Vector3();
const PB = new THREE.Vector3(), SHO = new THREE.Vector3(), HINT = new THREE.Vector3(), PR = new THREE.Vector3(), W0 = new THREE.Vector3();
function arm(info: RigInfo, s: number, st: ArmState, upper: THREE.Object3D, lower: THREE.Object3D, hand: THREE.Object3D, p0: V3, a: V3, ga: V3, g: number, wr: number, caps: Capsule[], held: Q, dt: number): void {
  // A hand within a thousandth of wholly on its grip is on it: the last of its spring would
  // leave the palm turned off the handle while it reads as holding.
  if (g >= 0.999) g = 1;
  // A hand not wholly on its grip keeps its palm out of the body too, with room for the hand.
  const p = g < 1 ? PB.copy(p0) : p0;
  if (g < 1) outOfBody(p, Math.min(1, 2 - 2 * g), HAND_ROOM);
  const out = st.out, ua = info.upper, fa = info.fore, D = ua + fa;
  if (!st.started) { st.y.set(0, 1, 0); st.x.set(1, 0, 0); }
  // A hand not fully on something never reaches into the body: its wrist goes out to the side.
  wristOf(p, st.y, wr, W0);
  if (g < 1) { outOfBody(W0, Math.min(1, 2 - 2 * g), WRIST_ROOM); within(W0, info.shoulder[s], (1 - SOFT) * D); }
  const side = s === 0 ? -1 : 1;
  // The best swivel is looked for on an arm that ends at AIM. For a free hand that is its palm:
  // the hand lies straight on the forearm, so the arm is one with a longer forearm. W0 would not
  // do: it follows the elbow, so the best place moved away as the elbow came to it, and an arm at
  // rest swung to and fro for ever (test/still.mts). A hand on a grip by ON or more ends at W0,
  // which the grip turns.
  const on = Math.min(1, g / ON), fl = fa + wr * (1 - on);
  wristOf(p, V3_.subVectors(info.shoulder[s], p).normalize(), wr, WS).lerp(W0, on);
  clavShoulder(info, s, WS, SP);
  SHO.copy(SP);
  AIM.copy(p).lerp(W0, on);
  N.subVectors(AIM, SP);
  const d = Math.max(N.length(), 1e-4);
  N.multiplyScalar(1 / d);
  basis(N, R0, R1);
  const rule = ruleSwivel(WS, D, side);
  const len = Math.min(d, (1 - SOFT) * (ua + fl));
  const ca = Math.min(1, Math.max(-1, (ua * ua + len * len - fl * fl) / (2 * ua * len))), sa = Math.sqrt(1 - ca * ca);
  // Last frame's elbow round this reach.
  V.subVectors(st.elbow, SP);
  const cur = st.limb.started ? Math.atan2(V.dot(R1), V.dot(R0)) : rule;
  ROLL_ON = st.rollOk && st.started; ROLL = RATE * dt;
  const rdir = st.rdir;
  if (ROLL_ON) RL.copy(st.yw).applyQuaternion(held);
  let glob = 0, gc = Infinity;
  const costs = COSTS;
  for (let k = 0; k < N_SW; k++) {
    const phi = cur + (k / N_SW) * 2 * Math.PI, c = cost(phi, rule, cur, SP, N, ua, ca, sa, p, ga, g, wr, AIM, fa / fl, caps, (WS.y - SP.y) / D, side);
    costs[k] = c;
    if (c < gc) { gc = c; glob = k; }
  }
  // The elbow stays in the valley it is in (the cheapest swivel downhill from where it is) and
  // crosses to another only when that one is clearly cheaper: two near-equal valleys on
  // opposite sides of the reach do not throw it back and forth.
  let best = 0;
  for (const dir of [1, -1]) {
    let k = 0;
    while (Math.abs(k + dir) < N_SW / 2 && costs[(k + dir + N_SW) % N_SW] < costs[(k + N_SW) % N_SW]) k += dir;
    k = (k + N_SW) % N_SW;
    if (costs[k] < costs[best] || best === 0) best = k;
  }
  if (gc < costs[best] - HYST) best = glob;
  const bc = costs[best];
  // A parabola through the best and its neighbours.
  const cm = costs[(best + N_SW - 1) % N_SW], cp = costs[(best + 1) % N_SW], den = cm - 2 * bc + cp;
  let off = (best + (den > 1e-9 ? 0.5 * (cm - cp) / den : 0)) * 2 * Math.PI / N_SW;
  // It goes round the way that passes the lower ridge of cost (the elbow does not swing through
  // the handle's line or the body to get there), and its goal stays within a quarter turn or so
  // of where it is, so the spring (which takes the short way) keeps to that way.
  if (best > 0) {
    let up = 0, dn = 0;
    for (let k = 1; k <= best; k++) up = Math.max(up, costs[k]);
    for (let k = best; k < N_SW; k++) dn = Math.max(dn, costs[k]);
    if (g >= 0.5 ? (dn < up - 1e-6 || (Math.abs(dn - up) <= 1e-6 && off > Math.PI)) : off > Math.PI) off -= 2 * Math.PI;
    if (Math.abs(off) > Math.PI && st.limb.started) off = Math.max(-AHEAD, Math.min(AHEAD, off));
  }
  // Where that puts the elbow, as a swivel round the reach solveArm turns it about (to W0),
  // the same way round.
  V.copy(R0).multiplyScalar(Math.cos(cur + off)).addScaledVector(R1, Math.sin(cur + off));
  EG.copy(SP).addScaledVector(N, ua * ca).addScaledVector(V, ua * sa);
  clavShoulder(info, s, W0, SP);
  N.subVectors(W0, SP).normalize();
  basis(N, R0, R1);
  // Last frame's elbow, measured round this frame's reach: the swivel's spring carries on from
  // where the elbow was, however the reach's axis turned under it (a hand passing the shoulder).
  const sw = st.limb.swivel;
  if (st.limb.started) {
    V.subVectors(st.elbow, SP);
    const at = Math.atan2(V.dot(R1), V.dot(R0));
    if (V.lengthSq() - V.dot(N) ** 2 > 1e-8) sw.x = sw.x + wrapPi(at - sw.x);
  }
  EG.sub(SP);
  const to = Math.atan2(EG.dot(R1), EG.dot(R0)), from = st.limb.started ? sw.x : to;
  const phi = from + off + wrapPi(to - from - off);
  st.goal = phi;
  ruleSwivel(W0, D, side);
  // Where the elbow is costs far more than where it would go (a hand folding on a fast swing):
  // it hurries there, faster the worse it is, on top of the spring.
  // Its speed is a swing's at most (OMEGA), so the hand on the grip is carried round, not flipped.
  const urge = Math.min(1, Math.max(0, (costs[0] - bc - 0.5) / 4));
  if (urge > 0 && st.limb.started) { const dd = wrapPi(phi - sw.x), mv = Math.min(Math.abs(dd), OMEGA * urge * dt); sw.x += Math.sign(dd) * mv; }
  // The hint that makes solveArm's 50/50 blend of its rules and the hint land on phi.
  V.copy(R0).multiplyScalar(Math.cos(phi)).addScaledVector(R1, Math.sin(phi));
  st.pole.copy(V);
  V2.copy(PR).addScaledVector(N, -PR.dot(N));
  const up = V.dot(V2), lam = up + Math.sqrt(Math.max(0, up * up + 1 - V2.lengthSq()));
  HINT.copy(V).multiplyScalar(lam).sub(V2);
  if (HINT.lengthSq() < 1e-8) HINT.copy(V);
  // Stepped once on the first guess at the wrist, then the wrist refined twice from the elbow.
  solveArm(info, s, W0, QH.identity(), HINT, st.limb, dt, out);
  st.gs = st.started ? Math.min(g, damp(st.gs, g, GS_HL, dt)) : g;
  for (let k = 0; k < 2; k++) {
    FREE_DT = k === 0 ? dt : 0; RDIR = rdir;
    handFrame(st, p, a, ga, g, wr, out.elbow, QH, Y, W);
    if (g < 1) { outOfBody(W, Math.min(1, 2 - 2 * g), WRIST_ROOM); within(W, out.shoulder, (1 - SOFT) * D); }
    solveArm(info, s, W, QH, HINT, st.limb, 0, out);
  }
  // The palm's roll round the handle, kept in the weapon's space for the next frame.
  st.rollOk = g > 0; st.rdir = RDIR;
  // A hand wholly let go forgets which way it turned onto its grip: the next grab takes the short
  // way from where the hand is, not the way the last one took (a getup's regrab would otherwise
  // depend on how the survivor lay).
  if (g <= 0) { st.path.identity(); st.rdir = 0; }
  if (g >= 1 || !st.started) { st.free.q.copy(QH); st.free.v.set(0, 0, 0); }
  if (g > 0) st.yw.copy(YG).applyQuaternion(QT.copy(held).invert());
  st.y.copy(Y); st.x.set(1, 0, 0).applyQuaternion(QH); st.started = true;
  st.elbow.copy(out.elbow); st.wrist.copy(out.wrist);
  write(st, upper, lower, hand, out, QH);
}

// The bones from the solve: the shoulder where the clavicle put it; the upper arm with the
// elbow's hinge across its bend; the forearm hinged on it and turned about its length by half
// the hand's twist; the hand the rest.
function write(st: ArmState, upper: THREE.Object3D, lower: THREE.Object3D, hand: THREE.Object3D, out: ArmOut, qh: Q): void {
  const sp = out.shoulder;
  upper.position.copy(sp);
  // The bend's hinge: from the swivel's own way, which stays defined as the arm straightens.
  A_.subVectors(out.elbow, sp).normalize();     // shoulder to elbow
  B_.subVectors(out.wrist, out.elbow).normalize(); // elbow to wrist
  HZ.crossVectors(A_, B_);
  if (HZ.lengthSq() < 1e-6) { N.subVectors(out.wrist, sp).normalize(); HZ.crossVectors(st.pole, N); }
  HZ.normalize();
  // Upper arm: y up its bone (from the elbow), z the hinge.
  Y.copy(A_).negate(); X.crossVectors(Y, HZ).normalize();
  M.makeBasis(X, Y, HZ); QU.setFromRotationMatrix(M);
  Y.copy(B_).negate(); X.crossVectors(Y, HZ).normalize();
  M.makeBasis(X, Y, HZ); QF.setFromRotationMatrix(M);
  // The hand's twist about the forearm, against the hinged forearm; half of it to the forearm.
  QR.copy(QF).invert().multiply(qh);
  const tau = wrapPi(2 * Math.atan2(QR.y, QR.w));
  st.tau = tau;
  QT.setFromAxisAngle(YA, tau / 2);
  QF.multiply(QT);
  upper.quaternion.copy(QU);
  lower.quaternion.copy(QU).invert().multiply(QF);
  hand.quaternion.copy(QF).invert().multiply(qh);
}

// A hand not held to a grip reaches no farther than the soft reach: the arm never locks
// straight for a target the move put past it; the hand falls short instead.
function within(w: V3, sh: V3, r: number): void {
  const d = w.distanceTo(sh);
  if (d > r) w.sub(sh).multiplyScalar(r / d).add(sh);
}
// Whether p is inside the body's box (heroHands.inBody) grown by m all round.
const inGrown = (p: V3, m: number) => m <= 0 ? inBody(p) > 0
  : p.y > BODY.y0 - m && p.y < BODY.y1 + m && Math.hypot(p.x / (BODY.ax + m), p.z / (BODY.az + m)) < 1;
// Moves w out to the body's side, by the shortest way round, where it is inside it; u of the way.
function outOfBody(w: V3, u: number, m = 0): void {
  if (u <= 0 || !inGrown(w, m)) return;
  // Out along the torso's horizontal radius (forward from its axis) until clear by m: the body
  // is an upright cylinder.
  const r = Math.hypot(w.x, w.z), dx = r > 1e-4 ? w.x / r : 1, dz = r > 1e-4 ? w.z / r : 0;
  let lo = r, hi = r + 0.6;
  for (let k = 0; k < 14; k++) { const R = (lo + hi) / 2; V.set(dx * R, w.y, dz * R); if (inGrown(V, m)) lo = R; else hi = R; }
  const R = r + (hi - r) * u;
  w.x = dx * R; w.z = dz * R;
}
