// CROWBAR (build spec 3.6): a brawler's bar. Carried hanging in the right hand; up in the fight
// it is cocked at the right shoulder, the left fist out in front. Each swing is a short hard
// blow from the hips and the shoulder: the hips turn first, the chest after, the bar last and
// fastest. The blow stops on what it hits, bounces back, and the bar is reset into the cock of
// the next one. Four swings, each from where the last one left the bar:
//   U  the opener from the carry: up from the hip into the target (an uppercut);
//   C  overhead: raised over the head and brought straight down, the body dropping under it;
//   A  forehand: cocked out at the right shoulder, chopped down and across to the left;
//   B  backhand: from low on the left, ripped up and across to the right.
// From the carry it goes U, then C, A, B, C, A, B... The free arm swings against each blow.
// Home Run: both hands on the bar, loaded back over the right shoulder with the weight on the
// back foot, then one flat swing with a step and the hips thrown round ahead of the bar, held
// through over the left shoulder. Bonebreaker's: the bar hoisted overhead like a sledge, a
// sink, then the whole body spun once round with it, and the bar slammed into the ground.
//
// Everything is a Hermite track of one pose: the grip (the gun hand's palm, torso space), the
// bar's heading, pitch and roll, the hips' and the chest's turns, the bow, the drop, the lunge,
// the free hand and how far it holds the bar. A new swing or an art starts from the pose the
// figure is in: the difference decays on a critically damped spring (inertialization). Times
// are fractions of the swing's interval (the view's clock, recoil.ts) or ms of the art's.
import * as THREE from 'three/webgpu';
import { WEAPON_BASE } from '../../../demo/defs';
import { CROWBAR_HANDS } from '../../heroBlades';
import { Grip } from '../../heroHands';
import { carryOf } from '../../heroMoves';
import { K, UP } from '../../heroKit';
import { bladeClock, type BladeClock } from '../input';
import { Crit, type Key, track, wrapPi } from '../math';
import { addRot, ds, toward } from '../port';
import { Ch, J, type Move } from '../types';

const CROWBAR = 6;
// The swing's interval at the crowbar's own rate (ms): the clock recoil.ts keeps for it.
const I0 = 1000 / (WEAPON_BASE[CROWBAR]?.rate ?? 1.7);
// Home Run: the wind-up's time (the art's, ms) and the swing's after it (input.ts HOME_SWING).
const WIND = 450, SWING = 600;
// Where the hands hold the bar (the weapon's own units): grips/guns.ts's crowbar entry.
const GRIP_X = CROWBAR_HANDS[0] * K, SUPPORT_X = -0.07 * K;

// A pose's channels.
const GX = 0, GY = 1, GZ = 2, YAW = 3, PITCH = 4, ROLL = 5, HIP = 6, CHEST = 7, BOW = 8, DROP = 9, LUNGE = 10, LX = 11, LY = 12, LZ = 13, WL = 14, SPIN = 15, N = 16;
type Pose = number[];
// g: the gun hand's palm (torso space, from the waist: x ahead, y up, z to the left); the bar's
// heading (+ to the right), pitch (+ up) and roll about its length; the hips' and the chest's
// turns (+ to the right); the bow forward; the pelvis dropped and lunged (m); the free hand
// (torso space) and how far it holds the bar; the whole body's spin (rad, + to the right).
const P = (g: [number, number, number], yaw: number, pitch: number, roll: number, hip: number, chest: number, bow: number, drop: number, lunge: number,
  L: [number, number, number], wl = 0, spin = 0): Pose => [...g, yaw, pitch, roll, hip, chest, bow, drop, lunge, ...L, wl, spin];
const key = (t: number, v: Pose, vel?: number[] | 0): Key => ({ t, v, vel });

// The cocks (each swing's start) and the guard. The free fist (L) is the counterweight: drawn
// in to the chest on the wind-up, thrown back on the blow.
// A's, which is the guard: the bar cocked back across the right shoulder, hips and chest
// turned a little to it, the left fist up in front.
const GUARD = P([0.12, 0.36, -0.25], 1.9, 0.42, 0.3, 0.18, 0.28, 0.03, 0.01, -0.01, [0.22, 0.2, 0.19]);
// B's: wound low across the left hip, the bar flat out behind it, the chest turned well round.
const COCK_B = P([0.3, 0.14, 0.0], -1.75, -0.05, -0.3, -0.32, -0.48, 0.12, 0.03, 0.02, [0.12, 0.26, 0.12]);
// C's: raised over the head, the bar back past upright, the back arched, the left hand out ahead.
const COCK_C = P([0.08, 0.6, -0.17], -0.25, 1.7, 0, 0.08, 0.12, -0.1, -0.005, -0.02, [0.28, 0.3, 0.12]);
// U's: the carry's, hanging at the right hip.
const COCK_U = P([0.09, -0.01, -0.24], 0.15, -1.1, 0, 0.08, 0.12, 0.02, 0.0, 0.0, [0.12, 0.05, 0.22]);

// One swing: its keys (t: fractions of the interval) and which swing follows it.
interface Swing { keys: Key[]; next: number }
const SW_U = 0, SW_C = 1, SW_A = 2, SW_B = 3;
// The blow, from the cock (the coil the last reset wound into) to the hit at 0.26: the bar bites
// on a little past it and stops on what it hits; it holds there two frames, then the bar and
// the wrist kick back off it and the chest catches it.
// mid: where the bar passes on the way, out ahead of the body.
const blow = (from: Pose, hit: Pose, mid?: Pose): Key[] => {
  const over = hit.map((v, k) => v + (k <= ROLL ? (v - from[k]) * 0.05 : k === CHEST ? (v - from[k]) * 0.08 : 0));
  const back = over.map((v, k) => v + (from[k] - hit[k]) * (k <= ROLL ? 0.22 : k <= CHEST ? 0.2 : 0));
  back[BOW] -= 0.06; back[DROP] += 0.01;
  return [...(mid ? [key(0.14, mid)] : []), key(0.26, hit), key(0.32, over, 0), key(0.38, over, 0), key(0.48, back, 0)];
};
// After the blow and the bounce, the bar reset into the next cock by 0.7 and coiled on into it
// (the hips and the chest winding further, the weight sinking); if no swing comes, eased back to
// the guard, stood up on the way so it never sweeps flat across the belly.
const tail = (end: Pose, from = 0.7): Key[] => {
  const coil = end.slice(); coil[HIP] *= 1.2; coil[CHEST] *= 1.2; coil[DROP] += 0.012; coil[YAW] += 0.1 * Math.sign(end[YAW]);
  if (end[PITCH] > 1.4) { coil[PITCH] += 0.18; coil[BOW] -= 0.04; }
  const mid = end.map((v, k) => (v + GUARD[k]) / 2);
  mid[PITCH] = Math.max(mid[PITCH], 1.2); mid[GX] += 0.04; mid[GY] += 0.06;
  return [key(from, end, 0), key(1.1, coil, 0), key(1.35, mid), key(1.6, GUARD)];
};
const SWINGS: Swing[] = [
  // U: from the hip straight up into the target, high and ahead of the head.
  { next: SW_C, keys: [
    key(0, COCK_U, 0),
    ...blow(COCK_U,
      P([0.3, 0.58, -0.12], -0.05, 1.35, 0, -0.2, -0.15, -0.04, 0.0, 0.05, [-0.08, 0.12, 0.28]),
      P([0.28, 0.08, -0.2], 0.4, -0.2, 0, -0.08, -0.02, 0.06, 0.04, 0.03, [0.02, 0.18, 0.22])),
    ...tail(COCK_C)] },
  // C: from behind the head straight down in front, the pelvis dropping and the chest bowing.
  { next: SW_A, keys: [
    key(0, COCK_C, 0),
    ...blow(COCK_C,
      P([0.34, 0.18, -0.1], -0.08, -0.6, 0, -0.06, -0.03, 0.38, 0.075, 0.065, [-0.06, 0.08, 0.28])),
    key(0.6, P([0.26, 0.4, -0.22], 0.9, 0.85, 0.15, 0.08, 0.14, 0.12, 0.03, 0.02, [0.16, 0.16, 0.24])),
    ...tail(GUARD, 0.78)] },
  // A: from the guard chopped down and across, finished low on the left.
  { next: SW_B, keys: [
    key(0, GUARD, 0),
    ...blow(GUARD,
      P([0.44, 0.26, 0.0], -0.3, 0.35, 0.3, -0.3, -0.42, 0.24, 0.05, 0.055, [-0.08, 0.1, 0.28]),
      P([0.42, 0.3, -0.16], 0.55, 0.1, 0.3, -0.18, -0.05, 0.14, 0.03, 0.035, [0.04, 0.2, 0.18])),
    // Hauled up out of the low finish, the hand at the chest and the bar standing forward, then
    // over to the left and down into B's cock: never left pointing down off a low hand.
    key(0.58, P([0.36, 0.3, -0.02], -0.6, 0.85, 0.15, -0.28, -0.4, 0.16, 0.04, 0.04, [0.04, 0.2, 0.22])),
    key(0.68, P([0.28, 0.28, 0.02], -1.55, 0.7, -0.1, -0.3, -0.44, 0.14, 0.035, 0.03, [0.08, 0.24, 0.16])),
    ...tail(COCK_B, 0.8)] },
  // B: from low on the left, ripped across to the right, finished out level at the shoulder.
  { next: SW_C, keys: [
    key(0, COCK_B, 0),
    ...blow(COCK_B,
      P([0.32, 0.3, -0.26], 0.85, 0.55, -0.3, 0.3, 0.4, 0.04, 0.02, 0.045, [-0.05, 0.16, 0.28]),
      P([0.38, 0.24, -0.1], -0.45, 0.4, -0.3, 0.18, 0.05, 0.09, 0.03, 0.035, [0.04, 0.2, 0.2])),
    ...tail(COCK_C)] },
];

// Home Run, in ms from the art's start: the left hand onto the bar, both up over the right
// shoulder, loaded (the weight sinking back, the hips and shoulders winding round the whole
// wind-up); at its end the step in and the hips opening while the bar still hangs back; the
// swing round level, past the target and on round, finished high over the left shoulder; held,
// then back to the guard.
const HOME: Key[] = [
  key(0, GUARD, 0),
  // The free fist brought round out ahead of the chest on its way to the bar.
  key(100, P([0.13, 0.38, -0.23], 1.82, 0.68, 0.15, 0.22, 0.36, 0.005, 0.02, -0.025, [0.4, 0.32, 0.06], 0.3)),
  key(200, P([0.14, 0.4, -0.21], 2.1, 0.75, 0, 0.25, 0.45, -0.02, 0.03, -0.04, [0.06, 0.38, -0.12], 0.75)),
  key(380, P([0.12, 0.42, -0.23], 2.45, 0.82, 0, 0.38, 0.68, -0.05, 0.06, -0.07, [0.03, 0.4, -0.14], 1)),
  key(WIND + 10, P([0.12, 0.39, -0.25], 2.45, 0.64, 0, 0.15, 0.7, -0.01, 0.07, -0.01, [0.05, 0.37, -0.16], 1)),
  key(WIND + 75, P([0.36, 0.17, -0.1], -0.2, -0.05, 0, -0.5, -0.3, 0.15, 0.07, 0.07, [0.27, 0.14, 0.04], 1)),
  key(WIND + 160, P([0.24, 0.24, 0.1], -1.45, 0.18, 0, -0.7, -0.75, 0.1, 0.06, 0.08, [0.18, 0.24, 0.16], 1)),
  key(WIND + 260, P([0.2, 0.42, 0.14], -2.3, 0.55, 0, -0.75, -0.9, 0.05, 0.04, 0.07, [0.05, 0.42, 0.22], 1), 0),
  key(WIND + 340, P([0.2, 0.41, 0.13], -2.25, 0.5, 0, -0.72, -0.86, 0.05, 0.04, 0.06, [0.06, 0.41, 0.21], 1), 0),
  key(WIND + 400, P([0.26, 0.36, 0.02], -1.2, 0.9, 0, -0.5, -0.55, 0.05, 0.03, 0.04, [0.12, 0.3, 0.12], 1)),
  key(WIND + 480, P([0.2, 0.4, -0.2], 0.6, 1.15, 0.2, -0.05, 0.0, 0.04, 0.02, 0.0, [0.28, 0.24, 0.17], 0.35)),
  key(WIND + SWING, GUARD),
];
// Bonebreaker's: hoisted overhead in both hands, sunk under it, then spun once round with the
// bar out flat at the right, and down into the ground ahead; heaved back up to the guard.
const BREAK: Key[] = [
  key(0, GUARD, 0),
  key(100, P([0.16, 0.49, -0.235], 0.68, 1.02, 0.15, 0.24, 0.36, -0.045, 0.005, -0.02, [0.4, 0.4, 0.04], 0.3)),
  key(200, P([0.2, 0.62, -0.22], -0.2, 1.45, 0, 0.3, 0.45, -0.12, 0.0, -0.03, [0.1, 0.6, -0.12], 0.75)),
  key(400, P([0.18, 0.66, -0.24], -0.2, 1.6, 0, 0.4, 0.6, -0.06, 0.08, -0.05, [0.08, 0.62, -0.14], 1)),
  key(WIND + 20, P([0.16, 0.3, -0.26], 1.2, 0.35, 0, 0.1, 0.4, 0.05, 0.08, 0.0, [0.14, 0.3, -0.16], 1, -0.25)),
  key(WIND + 120, P([0.22, 0.2, -0.28], 1.35, 0.05, 0, 0.0, 0.2, 0.08, 0.07, 0.02, [0.22, 0.2, -0.16], 1, -2.6)),
  key(WIND + 230, P([0.3, 0.2, -0.24], 1.1, 0.05, 0, -0.05, 0.15, 0.1, 0.07, 0.03, [0.24, 0.2, -0.12], 1, -5.3)),
  key(WIND + 320, P([0.4, 0.02, -0.04], -0.25, -0.95, 0, -0.3, -0.3, 0.5, 0.14, 0.08, [0.32, 0.02, 0.08], 1, -2 * Math.PI), 0),
  key(WIND + 420, P([0.4, 0.03, -0.04], -0.25, -0.9, 0, -0.28, -0.28, 0.48, 0.13, 0.07, [0.32, 0.03, 0.08], 1, -2 * Math.PI), 0),
  key(WIND + 520, P([0.22, 0.36, -0.2], 0.5, 1.15, 0.2, 0.0, 0.1, 0.1, 0.03, 0.02, [0.28, 0.24, 0.14], 0.35, -2 * Math.PI)),
  key(WIND + SWING, [...GUARD.slice(0, SPIN), -2 * Math.PI]),
];

// How closely each channel follows its track (half-life, s): the grip and the bar's turns, the
// trunk's, the free fist's (slow: a counterweight, thrown, not placed). The bar turns a little
// later than the grip moves in a swing (the wrist trails the arm); an art's two hands turn it at once.
const ART_TURN = 0.024;
const FOLLOW = [0.026, 0.026, 0.026, 0.04, 0.04, 0.04, 0.05, 0.05, 0.06, 0.06, 0.06, 0.09, 0.09, 0.09, 0.02, 0.04];

// The state: the clocks, the swing under way (which, its start, its interval), how far up out
// of the carry, the followers, the pose as shown (view) and followed (out) with its velocity,
// the carry and the offsets decaying since the last start.
interface S {
  clock: BladeClock; kind: number; at: number; len: number; lastShot: number; home: number;
  up: Crit; fol: Crit[]; w: number; view: number[]; carry: number[]; carryEvo: number; out: number[]; vel: number[]; off: Crit[]; tgt: number[]; started: boolean;
}
const init = (): S => ({
  clock: { su: -1, after: -1, artU: 0, hr: -1, hs: -1 }, kind: -1, at: -1e9, len: I0, lastShot: -1e9, home: 0,
  up: new Crit(), fol: Array.from({ length: N }, () => new Crit()), out: GUARD.slice(), vel: new Array(N).fill(0), off: Array.from({ length: N }, () => new Crit()), w: 0, view: GUARD.slice(), carry: [], carryEvo: -1, tgt: [], started: false,
});

// The pose the moves ask for at time now (ms), into o.
// back: that many ms earlier.
function target(s: S, now: number, back: number, o: number[]): number[] {
  if (s.home !== 0) {
    const t = s.clock.hr >= 0 ? s.clock.hr * WIND : s.clock.hs >= 0 ? WIND + s.clock.hs * SWING : WIND + SWING;
    return track(s.home === 2 ? BREAK : HOME, t - back, o);
  }
  if (s.kind < 0) { for (let c = 0; c < N; c++) o[c] = GUARD[c]; return o; }
  return track(SWINGS[s.kind].keys, (now - back - s.at) / s.len, o);
}

const V = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3(), E = new THREE.Euler();
const CQ = new THREE.Quaternion();
// The frame the pose puts the bar in (torso space): turned by heading, pitch, roll, the gun
// hand's palm at g.
function barFrame(o: number[], p: THREE.Vector3, q: THREE.Quaternion): void {
  q.setFromEuler(E.set(o[ROLL], o[YAW], o[PITCH], 'YZX'));
  p.set(-GRIP_X, 0, 0).applyQuaternion(q).add(V2.set(o[GX], o[GY], o[GZ]));
}

// The carry as a pose: the bar where carryOf hangs it, the free hand at the side.
const CHand: [number, number, number] = [0.07, -0.02, 0.2];
function carryPose(evo: number, o: number[]): void {
  const C = carryOf(CROWBAR, evo);
  E.setFromQuaternion(CQ.copy(C.q), 'YZX');
  V.set(GRIP_X, 0, 0).applyQuaternion(CQ).add(C.at);
  o.length = 0;
  o.push(...P([V.x, V.y, V.z], E.y, E.z, E.x, 0, 0, 0, 0, 0, CHand, 0, 0));
  LIFT.length = 0;
  LIFT.push(...P([V.x + 0.08, V.y + 0.14, V.z - 0.02], E.y + 0.4, 1.0, 0, 0.05, 0.08, 0.01, 0, 0, [0.16, 0.1, 0.2], 0, 0));
}
// The lift, between the carry and the fight (filled with the carry).
const LIFT: number[] = [];

// The free hand's channels in o taken to the bar as the pose's hold on it grows: to the bar's
// grip from ahead of it, then onto it.
function toBar(o: number[]): void {
  const near = Math.min(1, Math.max(0, o[WL] / 0.7)), up = Math.min(1, Math.max(0, (o[WL] - 0.88) / 0.07));
  if (near <= 0) return;
  barFrame(o, V, CQ);
  V.add(V3.set(SUPPORT_X, 0, 0).applyQuaternion(CQ));
  // Off the bar ahead of it, away from the body, until it closes on it.
  V2.set(1, 0, 0).applyQuaternion(CQ); V3.set(1, 0, 0).addScaledVector(V2, -V2.x);
  if (V3.lengthSq() > 1e-6) V.addScaledVector(V3.normalize(), 0.09 * (1 - up));
  o[LX] += (V.x - o[LX]) * near; o[LY] += (V.y - o[LY]) * near; o[LZ] += (V.z - o[LZ]) * near;
}

const T0: number[] = [];
export const crowbar: Move<S> = {
  id: 'crowbar', prio: 10, channels: Ch.Weapon | Ch.HandR | Ch.HandL,
  init,
  active: (_s, c) => c.in.weapon === CROWBAR,
  prepare(s, c) {
    const i = c.in, q = c.cue;
    if (i.weapon !== CROWBAR) { s.started = false; s.kind = -1; s.home = 0; return; }
    const now = i.now, dt = i.dt, { hr, hs } = bladeClock(i, s.clock);
    q.hr = hr; q.hs = hs;
    // What starts now: an art, or a swing (recoil.ts times one at the crowbar's rate).
    const home = hr >= 0 || hs >= 0 ? (i.evo & 3) === 1 ? 2 : 1 : 0;
    let start = false;
    if (home !== s.home) { s.home = home; start = true; if (home === 0) s.kind = -1; }
    // recoil.ts's prepare runs after this one: its shot shows here a frame later, and the swing
    // is timed from it.
    if (home === 0 && i.firing && q.shotAt > -1e8 && q.shotAt !== s.lastShot) {
      // Each swing from where the last one left the bar: the next of the cycle if it came in
      // time, else A from the guard, or U from the carry.
      const at = q.shotAt, gap = at - s.lastShot;
      if (gap > 30) s.len = Math.max(200, Math.min(I0 * 1.6, s.kind >= 0 && gap < I0 * 1.6 ? gap : s.len));
      s.kind = s.kind >= 0 && at - s.at < s.len * 1.15 ? SWINGS[s.kind].next : s.up.x > 0.6 ? SW_A : SW_U;
      s.at = at; s.lastShot = at; start = true;
    }
    // Up out of the carry while fighting, back down a while after the last blow.
    const busy = home !== 0 || i.firing || now - s.at < s.len * 1.6 + 400;
    s.up.step(busy ? 1 : 0, busy ? 0.09 : 0.14, dt);
    // The pose: the track, plus what is left of the offset from where the last one was.
    const T = target(s, now, 0, s.tgt);
    if (!s.started) { for (let k = 0; k < N; k++) { s.out[k] = s.fol[k].x = T[k]; s.vel[k] = s.fol[k].v = 0; s.off[k].x = s.off[k].v = 0; } s.started = true; }
    else if (start) {
      // A swing from the carry (or on the way down to it): from the pose as shown, fully up at
      // once. An art lifts the bar out of the carry on the way up instead.
      if (s.up.x < 0.999 && home === 0) {
        for (let k = 0; k < N; k++) { s.vel[k] = s.fol[k].v = 0; s.out[k] = s.fol[k].x = s.view[k]; }
        s.up.x = 1; s.up.v = 0;
      }
      // Where the track would have been a moment ago, for its velocity there.
      const T0v = target(s, now, 8, T0);
      for (let k = 0; k < N; k++) {
        let d = s.out[k] - T[k];
        if (k === SPIN || k === YAW) d = wrapPi(d);
        s.off[k].x = d; s.off[k].v = s.vel[k] - (T[k] - T0v[k]) / 0.008;
      }
    }
    // The free hand on its way to the bar: to just ahead of its grip first (hands() puts it on).
    toBar(T);
    // Then each channel followed on a critically damped spring: the bar's quick, the trunk's
    // slower, so the body comes round after the hands and nothing turns faster than a body can.
    for (let k = 0; k < N; k++) {
      const f = s.fol[k], o = f.step(T[k] + s.off[k].step(0, 0.045, dt), s.home && k >= YAW && k <= ROLL ? ART_TURN : FOLLOW[k], dt);
      s.vel[k] = f.v;
      s.out[k] = o;
    }
    // Down in the carry the pose is eased into the carry's own (the bar hanging at the side, the
    // free hand hanging): channel by channel, so the bar swings down outside the body.
    if (s.carryEvo !== i.evo) { carryPose(i.evo, s.carry); s.carryEvo = i.evo; }
    // On the way it passes the lift: the bar stood up beside the hip, so it never sweeps across.
    const up = s.up.x, rest = 1 - up, ws = Math.sin(q.ph) * q.walk * rest, v = s.view, u = up;
    const ca = (1 - u) * (1 - u), cm = 2 * u * (1 - u), cb = u * u;
    for (let k = 0; k < N; k++) {
      const b = s.carry[k], m = LIFT[k] ?? b;
      const a = k === YAW ? b + wrapPi(s.out[k] - b) : s.out[k];
      v[k] = ca * b + cm * m + cb * a;
    }
    v[GX] += ws * 0.05 * rest; v[LX] -= ws * (0.14 - 0.08 * q.run) * rest; v[LY] += Math.abs(ws) * 0.03 * rest;
    // What the legs and the trunk are asked, only while up: down in the carry the other moves'
    // (a fall, a crouch, a revive) are left alone.
    const o = v;
    s.w = up;
    if (up < 0.05) return;
    // The fighting stance (left foot forward) for the arts; the swings come from where the feet are.
    q.stanceWant = home !== 0 ? 1 : 0;
    q.low = Math.max(q.low, Math.max(0, o[DROP]) * 3);
    q.lunge = o[LUNGE];
    q.twH = o[HIP];
    q.coil = o[CHEST];
    q.bow = o[BOW];
  },
  update(s, c, out) {
    const b = out.body, o = s.view, on = s.w >= 0.05 ? 1 : 0;
    const lg = o[LUNGE] * on, coil = o[CHEST] * on, bow = o[BOW] * on;
    b.pelvisP.x += Math.cos(c.in.aim) * lg; b.pelvisP.z += Math.sin(c.in.aim) * lg;
    // The chest turned and bowed into the blow; the head keeps on the target. (recoil.ts gives
    // the crowbar no kick: the swing is the bar's own.)
    addRot(b.rot, J.Spine, 0, coil, -bow);
    addRot(b.rot, J.Head, 0, -0.85 * coil, 0.55 * bow);
    // Bonebreaker's turn: the whole body spun round on the spot.
    const spin = o[SPIN] * on;
    if (Math.abs(wrapPi(spin)) > 1e-4) out.root.q.setFromAxisAngle(UP, wrapPi(spin));
  },
  weapon(s, _c, out) {
    const g = out.weapon.f;
    barFrame(s.view, g.p, g.q);
  },
  hands(s, _c, out) {
    const L = out.hand[1], o = s.view;
    // The free hand: where the pose has it (prepare() brings it to the bar), on the bar once the
    // pose holds it. It is put on at once: the hold seats only a hand fully on its grip, and one
    // half on it closes through the bar.
    const wl = o[WL], near = Math.min(1, wl / 0.7), held = wl >= 0.95 ? 1 : 0;
    V.set(o[LX], o[LY], o[LZ]);
    let ax = 1, ay = 0, az = 0;
    if (near > 0) {
      barFrame(o, V2, CQ);
      // The hand turned to close round the bar's line as it comes to it.
      V3.set(1, 0, 0).applyQuaternion(CQ).multiplyScalar(near).add(V2.set(1 - near, 0, 0)).normalize();
      ax = V3.x; ay = V3.y; az = V3.z;
    }
    const free = 1 - held;
    // Off the bar the free hand is a loose fist, not a hand held open.
    if (free > 0.001) { L.p.lerp(ds(V), free); toward(L.a, ax, ay, az, free); L.w = held; L.shape = Grip; }
  },
};
