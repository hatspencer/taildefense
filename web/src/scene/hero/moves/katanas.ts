// KATANAS: the pair of katanas, a moveset of their own (build spec 3.4b; the owner, 2026-12-20:
// "Yes they get their own set of attacks"). A pool of cuts that need two blades, each swing one
// of them: a blade leading and the other following on a second plane, the pair rising together,
// a scissor closing across the front, and the finishers (every third swing): a cross cut, a twin
// thrust and a whirl. Each cut ends where the next it may be followed by is chambered, and which
// one comes is hash(id, swing), so every page plays the same. Standing, both blades are held
// low and out, ready; out of the fight they hang trailing behind; at a run they trail back.
// The second is put away in its scabbard for the taunt (moves/taunt.ts). Flash Draw with a pair:
// crouched with both blades trailing, both drawn out across the front together, held, flicked.
//
// Times come from the sim: a swing lands when the host counts it; the strike reaches its contact
// pose at 0.2 of the swing interval I (55 to 90 ms), carries 0.15 I past it, and is chambered
// for the next cut by 0.9 I. The hips lead the cut, the chest after them, the blades last.
//
// Poses are in the torso's space, unscaled (as compose writes the weapons): x forward, y up from
// the waist, z to the left. A blade's pose: its hand (the weapon's origin, at the grip) and the
// direction from the hilt to the point; its roll keeps the edge leading the way it moves.
import * as THREE from 'three/webgpu';
import { Art, KATANA } from '../../../protocol';
import { BODY } from '../../heroHands';
import { SAYA } from '../../heroMoves';
import { Crit, smoother, track, type Key } from '../math';
import { Ch, type Move, type MoveCtx } from '../types';
import { type BladeState, bladeBody, bladePrepare, bladeState } from './blade';
import { footStep } from './loco';

type Pose = number[];   // hand x, y, z; blade direction x, y, z
const D2R = Math.PI / 180;
// A blade's pose: its hand at (x, y, z), pointing yaw degrees to the right of ahead (behind is
// 180) and pitch degrees up.
const B = (x: number, y: number, z: number, yaw: number, pitch: number, out: Pose = [0, 0, 0, 0, 0, 0]): Pose => {
  const a = yaw * D2R, p = pitch * D2R;
  out[0] = x; out[1] = y; out[2] = z;
  out[3] = Math.cos(p) * Math.cos(a); out[4] = Math.sin(p); out[5] = -Math.cos(p) * Math.sin(a);
  return out;
};
// The same pose for the other hand (z and the yaw mirrored).
const M = (p: Pose): Pose => [p[0], p[1], -p[2], p[3], p[4], -p[5]];

// Where the blades are between cuts, right and left, and the body's turn (+ to the left) and bow.
interface State { R: Pose; L: Pose; tw: number; bow: number }
const st = (R: Pose, L: Pose, tw = 0, bow = 0): State => ({ R, L, tw, bow });
// The run's carry as B's arguments, right and left (S.run): the stride swings them.
const RUN = [[0.06, -0.1, -0.3, 162, -34], [0.1, -0.07, 0.31, -130, -24]];
const S: Record<string, State> = {
  // Ready: both out ahead, points closing toward the line ahead, the right low, the left higher.
  guard: st(B(0.26, 0.04, -0.27, -10, 4), B(0.28, 0.18, 0.25, 12, 16), 0.05, 0.05),
  // At rest, out of the fight: both hang trailing back and out, points low.
  idle: st(B(0.05, -0.06, -0.29, 128, -24), B(0.05, -0.06, 0.29, -128, -24)),
  // The run: both low at the hips, apart: the right trailing back and down, the left out to its
  // side, flatter.
  run: st(B(RUN[0][0], RUN[0][1], RUN[0][2], RUN[0][3], RUN[0][4]), B(RUN[1][0], RUN[1][1], RUN[1][2], RUN[1][3], RUN[1][4])),
  // The right has cut through low to the left, point out past the left hip and down; the left is
  // chambered over its shoulder, laid back.
  xR: st(B(0.4, -0.04, 0.12, -105, -38), B(0.08, 0.46, 0.34, -150, 32), 0.35, 0.12),
  // Both up on the right: the right high over its shoulder, point back; the left across the
  // chest at the shoulder's height, point out to the right.
  hiR: st(B(0.06, 0.52, -0.32, 150, 42), B(0.32, 0.32, -0.1, 100, 28), -0.35, -0.1),
  // Both low on the left, points out and down (the right's past the left hip).
  loL: st(B(0.4, -0.04, 0.12, -105, -38), B(0.22, -0.06, 0.3, -120, -35), 0.42, 0.12),
  // Wide: the arms opened, the right high, the left low, points back and out.
  wide: st(B(0.1, 0.3, -0.44, 118, 6), B(0.12, 0.06, 0.44, -112, -8), 0, -0.05),
  // Crossed: the right over the left in front, each pointing out past the other side.
  cross: st(B(0.3, 0.26, 0.17, -108, 0), B(0.28, 0.04, -0.17, 108, -10), 0, 0.15),
  // The cross cut's wind-up: the right raised high over its shoulder, point back and up; the
  // left drawn back low at the hip, point back and out (two blades, two heights).
  hiW: st(B(0.0, 0.6, -0.28, 158, 52), B(0.1, -0.02, 0.36, -135, -10), 0.12, -0.14),
  // Crossed low after the cross cut, chest over the knee.
  crossLo: st(B(0.36, -0.02, 0.15, -122, -34), B(0.22, 0.02, -0.16, 122, -32), 0, 0.2),
  // The hilts drawn back to the hips, both points ahead and up: the twin thrust's chamber.
  back: st(B(-0.02, 0.08, -0.3, 4, 10), B(-0.04, 0.12, 0.3, -4, 8), 0.18, -0.1),
  // Both driven through ahead at a standing man's chest, close and parallel.
  thrust: st(B(0.48, -0.1, -0.13, 4, 6), B(0.46, -0.07, 0.12, -2, 5), 0, 0.12),
  // Wound to the right for the whirl, both blades out to the right side and back.
  windR: st(B(0.02, 0.32, -0.42, 128, 2), B(0.24, 0.08, -0.22, 100, -6), -0.65, 0),
  // The whirl carried through: wound to the left.
  windL: st(B(0.24, 0.3, 0.26, -112, 0), B(0.04, 0.08, 0.42, -130, -8), 0.7, 0.05),
};
// The mirror of a state: its right and left swapped and mirrored, turned the other way.
const mir = (s: State): State => st(M(s.L), M(s.R), -s.tw, s.bow);
S.xL = mir(S.xR); S.hiL = mir(S.hiR); S.loR = mir(S.loL);

// One cut: the state it is chambered in and the one it ends in, each blade's pose as it passes
// the target (its contact), how much later than the right each blade gets there (a fraction of
// the strike), the body's turn and bow at contact, the step in, the body's sink as it lands and
// how long the contact holds (a fraction of the interval).
interface Cut { name: string; fin: boolean; from: string; to: string; R: Pose; L: Pose; lag: [number, number]; tw: number; bow: number; lunge: number; land: number; hold: number }
const cut = (name: string, fin: boolean, from: string, to: string, R: Pose, L: Pose, lag: [number, number], tw: number, bow: number, lunge: number, land = 0, hold = 0): Cut =>
  ({ name, fin, from, to, R, L, lag, tw, bow, lunge, land, hold });
const mirCut = (c: Cut, name: string, from: string, to: string): Cut =>
  ({ ...c, name, from, to, R: M(c.L), L: M(c.R), lag: [c.lag[1], c.lag[0]], tw: -c.tw });

// The right cuts across at the shoulder's height, stepping in, the left held across the front
// on guard; it wheels up to its chamber after.
const LEAD_R = cut('lead-right', false, 'xL', 'xR', B(0.5, 0.36, -0.04, -22, 2), B(0.32, 0.2, 0.1, 70, 35), [0, 0.35], 0.3, 0.04, 0.24);
// The left cuts low across from its hip, off the back foot, the hips pulled round the other way,
// the right wheeling down and round the outside.
const LEAD_L: Cut = { ...cut('lead-left', false, 'xR', 'xL', B(0.24, 0.0, -0.3, 60, -55), B(0.44, -0.04, 0.04, 22, -24), [0.3, 0], -0.32, 0.2, -0.06), land: 0.3 };
const RISE_R = cut('rise-right', false, 'loL', 'hiR', B(0.46, 0.24, -0.2, -12, 25), B(0.48, 0.04, 0.02, -10, 10), [0, 0.25], -0.05, -0.1, 0.02);
export const CUTS: Cut[] = [
  // The blades in turn: one cuts down across, the other comes round to follow it.
  LEAD_R, LEAD_L,
  // Both rise together from low on one side to high on the other, on parallel planes.
  // The right's rise leans back upright; the left's comes up out of a crouch, stepping in.
  RISE_R, { ...mirCut(RISE_R, 'rise-left', 'loR', 'hiL'), bow: 0.12, lunge: 0.16, land: 0.3 },
  // From wide open both close flat across the front, the right at the chest over the left at
  // the waist, and cross.
  cut('scissor', false, 'wide', 'cross', B(0.42, 0.28, -0.08, -8, 3), B(0.4, 0.05, 0.08, 8, -6), [0, 0.15], 0, 0.1, 0.22),
  // Finishers. Both from high and wide down across each other in an X, the right in front,
  // stepping in, the chest dropping over it, the contact held.
  cut('cross', true, 'hiW', 'crossLo', B(0.44, 0.08, 0.05, -32, -30), B(0.3, 0.32, -0.08, 32, -20), [0, 0.12], 0, 0.18, 0.3, 0.5, 0.12),
  // Both drawn back and driven straight ahead together, the body behind them.
  cut('thrust', true, 'back', 'thrust', B(0.54, -0.12, -0.13, 5, 8), B(0.52, -0.09, 0.12, -2, 6), [0, 0.25], 0, 0.14, 0.55, 0.35, 0.1),
  // Wound right, the whole body turns through to the left, both blades flat out, one at the
  // shoulder and one at the hip.
  cut('whirl', true, 'windR', 'windL', B(0.4, 0.32, -0.14, 0, 0), B(0.36, 0.08, 0.02, 12, -6), [0, 0.2], 0.05, 0.02, 0.1, 0.15, 0.05),
];
const byName = (n: string) => CUTS.findIndex((c) => c.name === n);
// Which cuts may follow a cut that ended in each state (and the guard, before the first): plain
// cuts on the first and second swings, finishers on the third.
const NEXT: Record<string, [string[], string[]]> = {
  guard: [['lead-right', 'lead-left', 'scissor', 'rise-right', 'rise-left'], ['cross', 'thrust', 'whirl']],
  xR: [['lead-left', 'rise-right'], ['thrust', 'whirl']],
  xL: [['lead-right', 'rise-left'], ['thrust', 'cross']],
  hiR: [['lead-right', 'scissor'], ['whirl', 'cross']],
  hiL: [['lead-left', 'scissor'], ['cross', 'thrust']],
  cross: [['scissor', 'lead-right', 'lead-left'], ['cross', 'thrust']],
  crossLo: [['scissor', 'rise-right', 'rise-left'], ['thrust', 'whirl']],
  thrust: [['lead-right', 'lead-left', 'scissor'], ['whirl', 'cross']],
  windL: [['lead-left', 'scissor', 'rise-right'], ['thrust', 'cross']],
};
// The cut swing n of survivor id makes after a cut that ended in state `after`, the n-th of the
// string combo (0, 1, 2: the third is a finisher). Pure, so the bench can find a swing for each.
export function pickCut(id: number, n: number, after: string, combo: number): number {
  let h = (Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(n & 255, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; h = (h ^ (h >>> 12)) >>> 0;
  const pool = (NEXT[after] ?? NEXT.guard)[combo === 2 ? 1 : 0];
  return byName(pool[h % pool.length]);
}

// The pair's swing interval when nothing tells otherwise (ms): 2.6 swings a second, 1.7 times.
const PAIR_MS = 1000 / 2.6 / 1.7;

interface Blade { out: Pose; from: Pose; edge: THREE.Vector3; d: THREE.Vector3; perp: THREE.Vector3; fa: THREE.Vector3 }
const blade = (): Blade => ({ out: [0, 0, -0.3, 1, 0, 0], from: [0, 0, 0, 1, 0, 0], edge: new THREE.Vector3(0, -1, 0), d: new THREE.Vector3(), perp: new THREE.Vector3(0, 1, 0), fa: new THREE.Vector3() });
export interface PairState extends BladeState {
  bl: [Blade, Blade];
  cut: number; next: number; at: number; I: number; last: number; nSeen: number; started: boolean;
  fromTw: number; fromBow: number; cutW: Crit; idleW: Crit; runW: Crit; tw: Crit; bow: Crit; fightAt: number;
  lunge: Crit; land: Crit; twH: Crit; thrustW: Crit;
}
const pairState = (): PairState => ({
  ...bladeState(), bl: [blade(), blade()], cut: -1, next: -1, at: -1e9, I: PAIR_MS, last: -1e9, nSeen: -1, started: false,
  fromTw: 0, fromBow: 0, cutW: new Crit(), idleW: new Crit(1), runW: new Crit(), tw: new Crit(), bow: new Crit(), fightAt: -1e9,
  lunge: new Crit(), land: new Crit(), twH: new Crit(), thrustW: new Crit(),
});

// --- Pose paths -------------------------------------------------------------------------------
const KS: Key[] = [], KV: number[] = [];
// A blade's pose at t (ms) along keys at times ts through poses ps: the direction turned on the
// arc between keys at a pace that runs smoothly through every key (a Hermite on the angle swept
// so far), the hand moved along with it.
function along(ts: number[], ps: Pose[], t: number, out: Pose): Pose {
  const n = ts.length;
  KS.length = n;
  let acc = 0;
  for (let k = 0; k < n; k++) {
    if (k > 0) acc += arc(ps[k - 1], ps[k]) + 1e-4;
    KS[k] = { t: ts[k], v: [acc] };
  }
  const s = track(KS, t, KV)[0];
  let k = 0;
  while (k < n - 2 && s > (KS[k + 1].v[0] as number)) k++;
  const s0 = KS[k].v[0], s1 = KS[k + 1].v[0];
  const f = s1 > s0 ? Math.min(1, Math.max(0, (s - s0) / (s1 - s0))) : 0;
  return mix(ps[k], ps[k + 1], f, out);
}
// What a blade sweeps between two poses: the angle its direction turns, and its hand's travel
// counted as if 0.5 m of blade swept it.
function arc(a: Pose, b: Pose): number {
  const c = Math.max(-1, Math.min(1, a[3] * b[3] + a[4] * b[4] + a[5] * b[5]));
  return Math.acos(c) + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * 2;
}
// Between two poses at f: the hands on a line, the directions on their arc.
// Directions nearly opposite turn over the top (a blade swung round, not through, the body).
const MID: Pose = [0, 0, 0, 0, 0, 0];
function mix(a: Pose, b: Pose, f: number, out: Pose): Pose {
  for (let i = 0; i < 3; i++) out[i] = a[i] + (b[i] - a[i]) * f;
  const c = Math.max(-1, Math.min(1, a[3] * b[3] + a[4] * b[4] + a[5] * b[5])), w = Math.acos(c);
  if (w > 2.4) {
    let x = a[3] + b[3], y = a[4] + b[4] + 0.6, z = a[5] + b[5];
    const l = Math.hypot(x, y, z) || 1;
    x /= l; y /= l; z /= l;
    MID[3] = x; MID[4] = y; MID[5] = z;
    const wa = Math.acos(Math.max(-1, Math.min(1, a[3] * x + a[4] * y + a[5] * z)));
    const wb = Math.acos(Math.max(-1, Math.min(1, b[3] * x + b[4] * y + b[5] * z)));
    const m = wa / (wa + wb + 1e-6);
    if (f < m) turn(a, MID, f / m, out); else turn(MID, b, (f - m) / (1 - m + 1e-6), out);
    return out;
  }
  return turn(a, b, f, out);
}
// The direction of out between a's and b's at f, on their arc.
function turn(a: Pose, b: Pose, f: number, out: Pose): Pose {
  const c = Math.max(-1, Math.min(1, a[3] * b[3] + a[4] * b[4] + a[5] * b[5])), w = Math.acos(c);
  let ka = 1 - f, kb = f;
  if (w > 1e-3) { const s = Math.sin(w); ka = Math.sin((1 - f) * w) / s; kb = Math.sin(f * w) / s; }
  let x = a[3] * ka + b[3] * kb, y = a[4] * ka + b[4] * kb, z = a[5] * ka + b[5] * kb;
  const l = Math.hypot(x, y, z) || 1;
  x /= l; y /= l; z /= l;
  out[3] = x; out[4] = y; out[5] = z;
  return out;
}

// --- The move ---------------------------------------------------------------------------------
const P1: Pose = [0, 0, 0, 0, 0, 0], P2: Pose = [0, 0, 0, 0, 0, 0], P3: Pose = [0, 0, 0, 0, 0, 0];
const TS: number[] = [], PS: Pose[] = [];
const PK: [Pose, Pose] = [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]];
const stOf = (n: string): State => S[n];

// How long before a swing is due the blades set out from their chamber (ms).
const ANTICIPATE = 40;
// The cut's times (ms from its swing): contact, held to, and the end of its follow-through,
// for a blade that gets there lag of the strike late; I the interval.
function times(c: Cut, I: number, lag: number): [number, number, number] {
  const tc = Math.min(90, Math.max(55, 0.2 * I)) * (1 + lag);
  const th = tc + c.hold * I;
  return [tc, th, th + Math.max(30, 0.15 * I)];
}

// Blade k's pose in the fight at tau ms into cut s.cut: from where it was through the contact
// to the follow-through's end, then on to the next cut's chamber (still fighting) or held.
function fightPose(s: PairState, k: 0 | 1, tau: number, going: boolean, out: Pose): Pose {
  const c = CUTS[s.cut], hit = k ? c.L : c.R;
  const end = k ? stOf(c.to).L : stOf(c.to).R;
  const [tc, th, te] = times(c, s.I, c.lag[k]);
  // The strike at an even pace from where the blade was to the contact (it set out a little
  // before the swing, below), so its turn spreads over every frame of it; then on past the
  // contact a little, and back to the cut's end.
  if (tau <= tc) return mix(s.bl[k].from, hit, Math.max(0, tau) / tc, out);
  if (tau <= te || !going || s.next < 0) {
    TS.length = 0; PS.length = 0;
    TS.push(tc); PS.push(hit);
    TS.push(Math.max(th, tc + 20)); PS.push(mix(hit, end, 0.3, P3));
    TS.push(Math.max(te, tc + 40)); PS.push(end);
    return along(TS, PS, tau, out);
  }
  // On to the next cut's chamber by 0.9 I (or soon after the follow-through, if the swings come
  // faster than this cut's own times), and out of it toward the next contact in the last
  // ANTICIPATE ms before the swing is due.
  const nx = CUTS[s.next], ch = k ? stOf(nx.from).L : stOf(nx.from).R;
  const tr = Math.max(te + 25, 0.9 * s.I);
  mix(end, ch, smoother((tau - te) / (tr - te)), out);
  const a = (tau - (s.I - ANTICIPATE)) / ANTICIPATE;
  if (a > 0) { for (let j = 0; j < 6; j++) P3[j] = out[j]; mix(P3, k ? nx.L : nx.R, 0.2 * smoother(Math.min(1, a)), out); }
  return out;
}

// The body's turn and bow in the fight at tau ms into the cut, its hips tau + lead ms on.
function fightBody(s: PairState, tau: number, going: boolean): [number, number] {
  const c = CUTS[s.cut], e = stOf(c.to), [tc, th, te] = times(c, s.I, 0);
  if (tau <= te || !going || s.next < 0) {
    const u = tau <= 0 ? 0 : tau < tc ? smoother(tau / tc) : 1;
    const v = tau <= th ? 0 : smoother((tau - th) / (te - th + 1e-3));
    return [s.fromTw + (c.tw - s.fromTw) * u + (e.tw - c.tw) * v, s.fromBow + (c.bow - s.fromBow) * u + (e.bow - c.bow) * v];
  }
  const n = stOf(CUTS[s.next].from), tr = Math.max(te + 25, 0.9 * s.I), u = smoother((tau - te) / (tr - te));
  return [e.tw + (n.tw - e.tw) * u, e.bow + (n.bow - e.bow) * u];
}

// The swing's edge: the cut it is, the interval, where each blade sets out from.
function onSwing(s: PairState, c: MoveCtx): void {
  const i = c.in, now = i.now, gap = now - s.last;
  s.I = gap > 40 && gap < 700 ? (s.started ? 0.5 * s.I + 0.5 * gap : gap) : PAIR_MS;
  s.I = Math.min(500, Math.max(80, s.I));
  s.started = gap < 700;
  s.last = now;
  const after = s.cut >= 0 && now - s.at < 1300 ? CUTS[s.cut].to : 'guard';
  s.cut = pickCut(i.id, i.swingN, after, i.combo);
  s.next = -1;
  footStep(c, i.swingN, 'front', 0.12, 0, 380);
  s.at = now;
  for (const b of s.bl) for (let k = 0; k < 6; k++) b.from[k] = b.out[k];
  s.fromTw = s.tw.x; s.fromBow = s.bow.x;
}

const flashKeys = {
  crouch: st(B(-0.02, -0.06, -0.27, 150, -30), B(-0.02, -0.04, 0.27, -150, -30), 0, 0.2),
  out: st(B(0.22, 0.22, -0.4, 70, 4), B(0.22, 0.26, 0.4, -70, 8), 0, 0.1),
  flick: st(B(0.24, 0.06, -0.36, 60, -32), B(0.24, 0.08, 0.36, -60, -30), 0, 0.12),
};
// Flash Draw with a pair: crouched, both blades trailing, then drawn out across the front to
// either side at once, held, flicked down, back to the guard.
function flashPose(c: MoveCtx, k: 0 | 1, out: Pose): Pose | null {
  const i = c.in, q = c.cue, pick = (x: State) => (k ? x.L : x.R);
  if (i.art === Art.Flash) return mix(pick(S.guard), pick(flashKeys.crouch), smoother(q.artU * 4), out);
  if (!(q.after >= 0 && i.artWas === Art.Flash)) return null;
  TS.length = 0; PS.length = 0;
  TS.push(0, 0.1, 0.55, 0.64, 1); PS.push(pick(flashKeys.crouch), pick(flashKeys.out), pick(flashKeys.out), pick(flashKeys.flick), pick(S.guard));
  return along(TS, PS, q.after, out);
}

const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), E = new THREE.Vector3(), MM = new THREE.Matrix4();
const FA = new THREE.Vector3(), SIDE = new THREE.Vector3(), W = new THREE.Vector3(), PP = new THREE.Vector3(), INV = new THREE.Matrix4();
// The wrist's reach: the blade kept between these angles off the line of the forearm (elbow to
// wrist), so it never runs on along the arm or back up it, where the wrist would have to fold.
const NEAR = 66 * D2R, FAR = 150 * D2R, NEAR_THRUST = 30 * D2R;
// Each blade's forearm (elbow to wrist) as the arm was solved last frame, in the torso's space,
// unscaled: read in prepare, before this frame's body is written.
function forearms(s: PairState, h: MoveCtx['h']): void {
  h.torso.updateWorldMatrix(true, false);
  INV.copy(h.torso.matrixWorld).invert();
  for (const k of [0, 1] as const) {
    const arm = k ? h.armL : h.armR;
    arm.lower.getWorldPosition(W).applyMatrix4(INV); h.hand[k].getWorldPosition(FA).applyMatrix4(INV);
    FA.sub(W).divide(h.S);
    if (FA.lengthSq() > 1e-8) s.bl[k].fa.copy(FA.normalize());
  }
}
// Blade direction X kept within the wrist's reach of its forearm as it was last frame, turned
// off it the way it already leans (b.perp when it is on it).
let near = NEAR, thrustK = 0;
function wrist(b: Blade, p: Pose, dt: number): void {
  if (b.fa.lengthSq() < 0.5) return;
  FA.copy(b.fa);
  const c = X.dot(FA);
  PP.copy(X).addScaledVector(FA, -c);
  const n = PP.length(), a = Math.acos(Math.max(-1, Math.min(1, c)));
  b.perp.addScaledVector(FA, -b.perp.dot(FA));
  if (b.perp.lengthSq() < 1e-6) { if (n < 1e-4) return; b.perp.copy(PP); }
  b.perp.normalize();
  const t = a < near ? near : a > FAR ? FAR : a;
  // The side to turn off the arm to: the blade's own, or the one that keeps the hilt out of the
  // body. The blade goes round the cone to it no faster than TURN, never across in one frame.
  if (n > 1e-3 && (t === a || n > 0.15)) SIDE.copy(PP).divideScalar(n); else SIDE.copy(b.perp);
  // In the thrust the blade lies along the forearm, turned off it upward (the hilt low, the point
  // rising into the target's chest), both blades alike.
  if (thrustK > 0.5 && a < near + 0.35) {
    SIDE.set(0, 1, 0).addScaledVector(FA, -FA.y);
    if (SIDE.lengthSq() > 1e-4) SIDE.normalize(); else SIDE.copy(b.perp);
  } else if (a < near) {
    X.copy(FA).multiplyScalar(Math.cos(t)).addScaledVector(SIDE, Math.sin(t));
    const d0 = depth(p, X);
    if (d0 > 0) {
      X.copy(FA).multiplyScalar(Math.cos(t)).addScaledVector(SIDE, -Math.sin(t));
      if (depth(p, X) < d0) SIDE.negate();
    }
  }
  const ang = Math.atan2(PP.crossVectors(b.perp, SIDE).dot(FA), b.perp.dot(SIDE));
  const lim = dt > 0 ? TURN * dt : Math.PI;
  b.perp.applyAxisAngle(FA, Math.max(-lim, Math.min(lim, ang))).normalize();
  X.copy(FA).multiplyScalar(Math.cos(t)).addScaledVector(b.perp, Math.sin(t));
}
// How deep the blade along unit d from the hand of p goes into the body (heroHands BODY).
function depth(p: Pose, d: THREE.Vector3): number {
  const ax = BODY.ax + ROOM, az = BODY.az + ROOM;
  let deep = 0;
  for (let s = POMMEL; s <= TIP + 1e-6; s += 0.08) {
    const x = p[0] + d.x * s, y = p[1] + d.y * s, z = p[2] + d.z * s;
    if (y < BODY.y0 - ROOM || y > BODY.y1 + ROOM) continue;
    deep = Math.max(deep, (1 - Math.hypot(x / ax, z / az)) * Math.min(ax, az));
  }
  return deep;
}
// A blade kept off the body (heroHands BODY, the torso's volume, with ROOM round it): the point
// along it from the pommel to the tip deepest inside (or in the head) is moved out across the body's side by
// turning the blade about the hand, a few times over.
const ROOM = 0.03, POMMEL = -0.33, TIP = 1.25;
// The head and neck: a ball's centre and radius, and down from it to the chest a column.
const HEAD = [0.03, 0.6, 0, 0.14];
// A hand brought within its arm's reach of its shoulder (unscaled), as the hold would bring it,
// so the blade is kept off the body where it will be.
const REACH = 1.0;
function inReach(p: Pose, h: MoveCtx['h'], k: 0 | 1): void {
  const sh = h.dsh[k], S = h.S, D = REACH * (h.info.upper + h.info.fore) / ((S.x + S.y + S.z) / 3);
  const x = p[0] - sh.x, y = p[1] - sh.y, z = p[2] - sh.z, l = Math.hypot(x, y, z);
  if (l <= D) return;
  const f = D / l;
  p[0] = sh.x + x * f; p[1] = sh.y + y * f; p[2] = sh.z + z * f;
}
// A hand kept out of the body and the head by HAND_ROOM (its fist and wrist stand out of the
// point), pushed straight out across their side.
const HAND_ROOM = 0.11;
function handOff(p: Pose): void {
  const hx = p[0] - HEAD[0], hy = p[1] - HEAD[1], hz = p[2] - HEAD[2], hd = Math.hypot(hx, hy, hz), r = HEAD[3] + HAND_ROOM;
  if (hd < r && hd > 1e-4) { p[0] += hx / hd * (r - hd); p[1] += hy / hd * (r - hd); p[2] += hz / hd * (r - hd); }
  if (p[1] < BODY.y0 - HAND_ROOM || p[1] > BODY.y1 + HAND_ROOM) return;
  const ax = BODY.ax + HAND_ROOM, az = BODY.az + HAND_ROOM, e = Math.hypot(p[0] / ax, p[2] / az);
  if (e >= 1) return;
  // Out along the way from the axis (forward when on it).
  const f = e > 1e-3 ? 1 / e : 1;
  if (e > 1e-3) { p[0] *= f; p[2] *= f; } else p[0] = ax;
}
function keepOff(p: Pose): void {
  const ax = BODY.ax + ROOM, az = BODY.az + ROOM;
  for (let it = 0; it < 3; it++) {
    let deep = 0, ds = 0, nx = 0, ny = 0, nz = 0;
    for (let s = POMMEL; s <= TIP + 1e-6; s += 0.08) {
      if (Math.abs(s) < 0.06) continue;
      const x = p[0] + p[3] * s, y = p[1] + p[4] * s, z = p[2] + p[5] * s;
      const hx = x - HEAD[0], hy = y - Math.max(BODY.y1, Math.min(HEAD[1], y)), hz = z - HEAD[2], hd = Math.hypot(hx, hy, hz);
      if (HEAD[3] + ROOM - hd > deep && hd > 1e-4) {
        deep = HEAD[3] + ROOM - hd; ds = s; nx = hx / hd; ny = hy / hd; nz = hz / hd;
      }
      if (y < BODY.y0 - ROOM || y > BODY.y1 + ROOM) continue;
      const e = Math.hypot(x / ax, z / az);
      const d = (1 - e) * Math.min(ax, az);
      if (d > deep) {
        // Out along the ellipse's normal there.
        const gx = x / (ax * ax), gz = z / (az * az), g = Math.hypot(gx, gz) || 1;
        deep = d; ds = s; nx = e > 1e-3 ? gx / g : 1; ny = 0; nz = e > 1e-3 ? gz / g : 0;
      }
    }
    if (deep <= 0) return;
    const k = (deep + 0.005) / ds;
    p[3] += nx * k; p[4] += ny * k; p[5] += nz * k;
    const l = Math.hypot(p[3], p[4], p[5]);
    p[3] /= l; p[4] /= l; p[5] /= l;
  }
}
// Blade p turned about its hand to pass the other hand (at o) by HAND_GAP and, if blade, the
// other blade (o's) by BLADE_GAP.
const HAND_GAP = 0.13, BLADE_GAP = 0.06, FISTS = 0.26;
function apart(p: Pose, o: Pose, blade: boolean): void {
  for (let it = 0; it < 2; it++) {
    let need = 0, ds = 0, nx = 0, ny = 0, nz = 0;
    for (let s = POMMEL; s <= TIP + 1e-6; s += 0.06) {
      if (Math.abs(s) < 0.06) continue;
      const x = p[0] + p[3] * s, y = p[1] + p[4] * s, z = p[2] + p[5] * s;
      let dx = x - o[0], dy = y - o[1], dz = z - o[2], d = Math.hypot(dx, dy, dz);
      if (HAND_GAP - d > need && d > 1e-4) { need = HAND_GAP - d; ds = s; nx = dx / d; ny = dy / d; nz = dz / d; }
      if (!blade) continue;
      // The nearest point of the other blade to this one.
      const t = Math.max(POMMEL, Math.min(TIP, (x - o[0]) * o[3] + (y - o[1]) * o[4] + (z - o[2]) * o[5]));
      dx = x - o[0] - o[3] * t; dy = y - o[1] - o[4] * t; dz = z - o[2] - o[5] * t; d = Math.hypot(dx, dy, dz);
      if (BLADE_GAP - d > need && d > 1e-4) { need = BLADE_GAP - d; ds = s; nx = dx / d; ny = dy / d; nz = dz / d; }
    }
    if (need <= 0) return;
    const k = need / ds;
    p[3] += nx * k; p[4] += ny * k; p[5] += nz * k;
    const l = Math.hypot(p[3], p[4], p[5]);
    p[3] /= l; p[4] /= l; p[5] /= l;
  }
}
// A blade's frame from its pose: the weapon's x along the blade, its edge (-y) on the fist's
// knuckles.
// The fastest a blade turns (rad/s): 40 degrees a frame at 60 Hz, 80 in two.
const TURN = 42;
function frameOf(b: Blade, p: Pose, dt: number, f: { p: THREE.Vector3; q: THREE.Quaternion }, side: number, o: Pose, blade: boolean): void {
  X.set(p[3], p[4], p[5]).normalize();
  // The wrist first, then the other hand and blade, then the body: a blade in the body is worse
  // than a wrist bent far.
  wrist(b, p, dt);
  p[3] = X.x; p[4] = X.y; p[5] = X.z;
  apart(p, o, blade);
  keepOff(p);
  X.set(p[3], p[4], p[5]).normalize();
  // No faster than TURN: a strike's turn spread over the frames it takes, not one frame's jump
  // where a pass switches side.
  const w = Math.acos(Math.max(-1, Math.min(1, X.dot(b.d)))), lim = TURN * dt;
  if (w > lim && dt > 0 && b.fa.lengthSq() > 0.5 && b.d.lengthSq() > 0.5) {
    PP.crossVectors(b.d, X);
    if (PP.lengthSq() < 1e-10) PP.copy(b.edge);
    X.copy(b.d).applyAxisAngle(PP.normalize(), lim);
    wrist(b, p, dt);
    p[3] = X.x; p[4] = X.y; p[5] = X.z;
    keepOff(p);
    X.set(p[3], p[4], p[5]).normalize();
  }  // The edge on the knuckles' side, away from the forearm (where the fist puts it), so the hand
  // never has to turn round the hilt; kept as it was where the blade runs along the arm.
  E.copy(b.fa).addScaledVector(X, -b.fa.dot(X));
  if (E.lengthSq() < 0.06) E.copy(b.edge);
  if (b.fa.lengthSq() < 0.5) { E.set(0, -1, -0.3 * side); }
  E.addScaledVector(X, -E.dot(X));
  if (E.lengthSq() > 1e-10) {
    E.normalize();
    const e = b.edge.addScaledVector(X, -b.edge.dot(X));
    if (e.lengthSq() < 1e-8) e.copy(E); else e.normalize();
    const ang = Math.atan2(Y.crossVectors(e, E).dot(X), e.dot(E));
    const turn = ang * (1 - Math.pow(2, -dt / 0.03));
    e.applyAxisAngle(X, Math.max(-0.4, Math.min(0.4, turn))).normalize();
  }
  b.d.copy(X);
  Y.copy(b.edge).negate();
  Z.crossVectors(X, Y).normalize();
  Y.crossVectors(Z, X).normalize();
  MM.makeBasis(X, Y, Z);
  f.q.setFromRotationMatrix(MM);
  f.p.set(p[0], p[1], p[2]);
}

// The scabbards on the hips, one a side, swinging a little behind them with the stride and
// kicked up at a run (as KATANA hangs its one).
function sheathe(c: MoveCtx): void {
  const h = c.h, q = c.cue, ph = q.ph;
  const sw = Math.sin(ph) * 0.07 * q.walk, up = -0.4 * q.run, turn = h.hips.rotation.y * 0.7;
  for (let k = 0; k < 2; k++) {
    const s = h.saya[k], m = k ? -1 : 1;
    s.position.set(SAYA[0], SAYA[1], SAYA[2] * m).multiply(h.S);
    s.rotation.set(SAYA[3] * m, (SAYA[4] + sw * m) * m - turn, SAYA[5] + up + sw * 0.5);
    s.updateMatrix();
  }
}

export const katanas: Move<PairState> = {
  id: 'katanas', prio: 10, channels: Ch.Weapon | Ch.Weapon2 | Ch.HandR | Ch.HandL,
  init: pairState,
  active: (_s, c) => c.in.weapon === KATANA && c.in.dual && c.cue.leg !== null,
  prepare(s, c) {
    const i = c.in, q = c.cue;
    if (!(i.weapon === KATANA && i.dual)) return;
    bladePrepare(s, c, KATANA);
    forearms(s, c.h);
    if (q.leg === null) return;
    const now = i.now, dt = i.dt;
    if (i.swingAt === now && i.swingN !== s.nSeen) onSwing(s, c);
    s.nSeen = i.swingN;
    const tau = now - s.at, live = s.cut >= 0 && tau < 1300;
    if (i.firing || (live && tau < 450)) s.fightAt = now;
    // Still fighting: a swing came lately and the trigger is held (or the string is fresh).
    const going = i.firing && live;
    if (going && s.next < 0) s.next = pickCut(i.id, (i.swingN + 1) & 255, CUTS[s.cut].to, (i.combo + 1) % 3);
    if (!going) s.next = -1;
    // The weights: in the cut (held through it, then let go), out of the fight (after a while),
    // at a run.
    const inCut = s.cut >= 0 && (going || tau < times(CUTS[s.cut], s.I, 0.6)[2] + 90);
    s.cutW.step(inCut ? 1 : 0, inCut ? 0.03 : 0.1, dt);
    if (i.swingAt === now) { s.cutW.x = 1; s.cutW.v = 0; }
    s.idleW.step(now - s.fightAt > 1500 ? 1 : 0, now - s.fightAt > 1500 ? 0.25 : 0.06, dt);
    s.runW.step(Math.max(q.run, q.sprint), 0.06, dt);
    // The body: the cut's turn and bow, the hips ahead of the chest.
    const cw = Math.min(1, Math.max(0, s.cutW.x));
    let tw = 0, bow = 0;
    if (s.cut >= 0 && cw > 0) [tw, bow] = fightBody(s, tau + 20, going);
    const rest = S.guard, rw = 1 - s.idleW.x;
    const twG = (rest.tw * rw) * (1 - s.runW.x), bowG = (rest.bow * rw) * (1 - s.runW.x);
    s.tw.step(twG + (tw - twG) * cw, 0.025, dt); s.bow.step(bowG + (bow - bowG) * cw, 0.03, dt);
    const hips = s.cut >= 0 && cw > 0 ? fightBody(s, tau + 45, going)[0] * cw : 0;
    q.tw = s.tw.x; q.twH = s.twH.step(0.8 * (hips + twG * (1 - cw)), 0.03, dt);
    // The step into a cut and the sink as it lands, at contact; none at a run.
    const c0 = s.cut >= 0 ? CUTS[s.cut] : null, ground = 1 - s.runW.x;
    let lunge = 0, land = 0;
    if (c0 && cw > 0) {
      const [tc, th, te] = times(c0, s.I, 0);
      const a = smoother((tau + 30) / (tc + 30)), b = 1 - smoother((tau - th) / (Math.max(te + 120, 0.9 * s.I) - th));
      lunge = c0.lunge * a * b * cw; land = c0.land * a * b * cw;
    }
    // On springs: a cut's step begins where the last one's was.
    q.lunge = s.lunge.step(lunge * ground * 0.8, 0.03, dt); q.land = s.land.step(land * ground, 0.03, dt); q.heave = 0; q.hop = 0;
    q.bow = s.bow.x + q.lunge * 0.3;
    // Low in the fight, not knelt: the single blade's sink after a cut (its clock) is not ours,
    // only Flash Draw's crouch is kept.
    if (!(q.drawing || (q.after >= 0 && i.artWas === Art.Flash))) q.low = 0.22 * cw * ground;
    q.stanceWant = i.firing || cw > 0.05 || i.art !== Art.None || q.after >= 0 ? 1 : 0;
    q.onSaya = 0; q.free = 0;
  },
  update(_s, c, out) { bladeBody(c, out); },
  weapon(s, c, out) {
    const i = c.in, q = c.cue, dt = i.dt, now = i.now, tau = now - s.at;
    sheathe(c);
    const going = i.firing && s.cut >= 0 && tau < 1300;
    const cw = Math.min(1, Math.max(0, s.cutW.x)), rw = s.runW.x, iw = s.idleW.x;
    // The thrust runs the blades on along the forearms further than the wrist is let elsewhere.
    const th = s.cut >= 0 && (CUTS[s.cut].name === 'thrust' || (going && s.next >= 0 && CUTS[s.next].name === 'thrust' && tau > 0.75 * s.I)) ? cw : 0;
    near = NEAR - (NEAR - NEAR_THRUST) * s.thrustW.step(th, 0.04, dt);
    thrustK = s.cut >= 0 && CUTS[s.cut].name === 'thrust' ? s.thrustW.x : 0;
    for (const k of [0, 1] as const) {
      const pick = (x: State) => (k ? x.L : x.R);
      // At rest: the guard, or hanging out of the fight, or the run's carry pumped with the stride.
      const base = mix(pick(S.guard), pick(S.idle), smoother(iw), P1);
      // The arms swing with the stride and the blades with them, each hanging back from its hand
      // a little late: the point drops and turns in as the hand comes forward.
      const sg = k ? -1 : 1, sw = Math.sin(q.ph) * sg, lag = Math.sin(q.ph - 0.6) * sg;
      const r = RUN[k];
      B(r[0] + sw * 0.08, r[1] + Math.abs(Math.cos(q.ph)) * 0.02 + sw * 0.02, r[2], r[3] - lag * 14 * sg, r[4] - lag * 10, P2);
      mix(base, P2, smoother(rw), P1);
      // Breathing.
      P1[1] += 0.006 * Math.sin(now / 1000 * 1.7 + k);
      let pose = P1;
      const fp = flashPose(c, k, P3);
      if (fp) pose = fp;
      else if (s.cut >= 0 && cw > 0.001) pose = mix(P1, fightPose(s, k, tau, going, P3), cw, P2);
      else if (i.firing) {
        // Firing before the first swing: the first cut's chamber, as it will come.
        const first = pickCut(i.id, (i.swingN + 1) & 255, 'guard', 0);
        pose = mix(P1, pick(stOf(CUTS[first].from)), 0.7, P2);
      }
      const b = s.bl[k];
      for (let j = 0; j < 6; j++) b.out[j] = PK[k][j] = pose[j];
      inReach(PK[k], c.h, k);
      handOff(PK[k]);
      keepOff(PK[k]);
    }
    // The fists kept a fist apart, each moved half the way.
    {
      const a = PK[0], b = PK[1], dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2], d = Math.hypot(dx, dy, dz);
      if (d < FISTS && d > 1e-4) {
        const m = (FISTS - d) / d / 2;
        a[0] += dx * m; a[1] += dy * m; a[2] += dz * m; b[0] -= dx * m; b[1] -= dy * m; b[2] -= dz * m;
        handOff(a); handOff(b);
      }
    }
    // The right first, kept clear of the left hand; then the left, clear of the right's hand and
    // blade as it now is.
    for (const k of [0, 1] as const) frameOf(s.bl[k], PK[k], dt, k ? out.weapon2.f : out.weapon.f, k ? -1 : 1, PK[1 - k], k === 1);
    out.show.flash = q.drawing && q.artU > 0.45 && Math.floor(now / 60) % 2 === 0;
  },
};
