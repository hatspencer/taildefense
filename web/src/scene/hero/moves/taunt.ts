// TAUNT: the taunt and the grenade throw, each a short performance on keyed tracks (math.ts
// track: Hermite keys, the velocity continuous through every key) on the clocks input.ts keeps.
//
// The taunt, "weapon aloft" (build spec 3.8 a), 1.24 s and its settle: the body coils down deep
// and back over 0.2 s, weight on the back foot, the weapon low at the hip; by 0.42 s it steps the
// front foot forward, rises, throws the chest out and hoists the weapon overhead, upright. That is
// its best beat, so it comes first: a taunt cut short has shown it. The off hand goes up with it
// and points at whoever is taunted. The knees give and the whole body dips at 0.63 s, then rises
// and jabs the weapon up once more at 0.78 s, the head after the chest; then the weapon comes down
// into the carry and the off hand back to it. Every weapon is hoisted alike, a heavy one with the
// trunk bent away from it. A pair's second weapon is put away into the belt or the scabbard first,
// and taken back last.
//
// The host does not hold a survivor still for it, so moving off cuts it short, as firing, a
// swing, a sprint, a reload, a throw, a switch, a blow, kneeling and going down do: every part of
// it fades out from where it is over T_CUT, into the move that cut it. Begun on the move, it
// plays over the gait.
//
// The throw: the off hand lets go and winds back high behind the shoulder while the chest turns
// away, the weight back; it steps the front foot forward, comes over the top and lets go at
// 270 ms, the chest turning through; it follows through down across the belly and comes back
// to the weapon by 750 ms. The gun hand swings the weapon low across the hip against the turn.
import * as THREE from 'three/webgpu';
import { GREAT, KATANA } from '../../../protocol';
import { Ball, Finger, Grip, PROP_GRENADE } from '../../heroHands';
import { Crit, type Key, damp, smoother, track } from '../math';
import { addRot, clamp01, ds, smooth } from '../port';
import { Ch, type Frame, J, type Move, type MoveCtx, type TauntPhase } from '../types';
import { footStep } from './loco';

// How long a cut-short taunt takes to fade out (s).
const T_CUT = 0.25;
// A taunt whose survivor was busy for this long from its start is not begun late (s).
const T_LATE = 0.25;
// Moving within this long of the start (s) is a taunt on the move, not one walked out of.
const T_ON_MOVE = 0.1;
// Where a pair's pistol or SMG rests while the hand is off it, in the torso's space: in the belt
// at the left hip's side, the muzzle down along the thigh and the grip out forward.
const BELT = new THREE.Vector3(0.03, -0.05, 0.2);
const BELT_Q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1)));

const K = (t: number, ...v: number[]): Key => ({ t, v });

// The taunt's tracks, in seconds from its start.
// Weights: wG the weapon on the taunt's path (0 the hold's carry), free the off hand off the
// weapon, stow a pair's second weapon put away, body the whole body in it.
const T_END = 1.24;
const W_ONE: Key[] = [K(0, 0, 0, 0, 0), K(0.12, 0.5, 0.8, 0, 0.8), K(0.22, 0.9, 1, 0, 1), K(0.3, 1, 1, 0, 1), K(0.95, 1, 1, 0, 1), K(1.1, 0.55, 0.75, 0, 0.6), K(T_END, 0, 0, 0, 0)];
const W_PAIR: Key[] = [K(0, 0, 0, 0, 0), K(0.12, 0.7, 0, 0.7, 0.8), K(0.2, 1, 0, 1, 1), K(0.32, 1, 1, 1, 1), K(0.9, 1, 1, 1, 1), K(1.04, 0.6, 1, 1, 0.8), K(1.11, 0.4, 0, 1, 0.6), K(1.18, 0.2, 0, 0.5, 0.3), K(T_END, 0, 0, 0, 0)];
// The gun hand's palm (torso space, unscaled) and the weapon's turn: elevation (muzzle up +)
// and heading (muzzle out to the gun side +). Low and back behind the hip in the wind-up,
// hoisted overhead at the hit, sunk with the body and jabbed up again, brought down into the
// carry. Upright it hardly turns: a turn there shows the barrel end-on.
const GUN: Key[] = [
  K(0, 0.1, 0.02, -0.24, -0.3, 0.1),
  K(0.18, 0.12, -0.06, -0.36, -0.5, 0.2),
  K(0.27, 0.3, 0.3, -0.46, 0.5, -0.2),
  K(0.38, 0.16, 0.92, -0.28, 1.3, -0.6),
  K(0.5, 0.14, 0.9, -0.27, 1.3, -0.6),
  K(0.64, 0.16, 0.72, -0.32, 1.25, -0.6),
  K(0.76, 0.14, 0.98, -0.26, 1.35, -0.6),
  K(0.9, 0.16, 0.88, -0.28, 1.3, -0.5),
  K(1.0, 0.36, 0.6, -0.38, 0.9, -0.2),
  K(1.12, 0.4, 0.34, -0.33, 0.25, 0.05),
  K(T_END, 0.24, 0.24, -0.22, -0.1, 0),
];
// The off hand's palm (torso space, unscaled): balled at the belt in the wind-up, thrown up and
// out at the target with the hoist, the finger pointed, and jabbed.
const OFF: Key[] = [
  K(0, 0.12, 0.05, 0.2),
  K(0.18, 0.05, 0.02, 0.3),
  K(0.32, 0.2, 0.34, 0.46),
  K(0.44, 0.36, 0.7, 0.44),
  K(0.52, 0.36, 0.7, 0.44),
  K(0.64, 0.28, 0.66, 0.46),
  K(0.76, 0.42, 0.76, 0.42),
  K(0.98, 0.38, 0.7, 0.42),
  K(T_END, 0.36, 0.0, 0.26),
];
// The body: the pelvis's turn, the spine's side bend (left +), turn (the gun shoulder back +)
// and pitch (back +), the head's the same, the weight forward (m, along the aim), how low the
// stance, and the drop of the pump (q.land's measure: 1 is 0.08 m).
const BODY: Key[] = [
  K(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0),
  K(0.18, 0.14, -0.08, 0.36, -0.26, 0.02, -0.25, 0.02, -0.08, 0.8, 0.3),
  K(0.38, -0.12, 0.2, -0.16, 0.22, -0.08, 0.18, 0.22, 0.12, 0, 0),
  K(0.5, -0.1, 0.18, -0.16, 0.16, -0.08, 0.18, 0.18, 0.12, 0, 0),
  K(0.6, -0.1, 0.1, -0.2, -0.28, -0.04, 0.18, -0.02, 0.05, 1, 1.6),
  K(0.66, -0.1, 0.1, -0.2, -0.28, -0.04, 0.18, 0.0, 0.06, 1, 1.6),
  K(0.78, -0.12, 0.2, -0.16, 0.24, -0.08, 0.2, 0.24, 0.17, 0, 0),
  K(0.9, -0.1, 0.16, -0.16, 0.14, -0.06, 0.16, 0.12, 0.14, 0.1, 0),
  K(1.02, -0.05, 0.06, -0.1, -0.02, 0, 0.08, 0.02, 0.05, 0.3, 0.2),
  K(T_END, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0),
];
// The front foot steps out into the hoist at STEP_AT s, STEP m (flat before it lands), and back
// when STEP_MS is up.
const STEP_AT = 0.16, STEP = 0.2, STEP_MS = 700;
// The off hand's axis (the line its fingers close round): the fist's across the forearm, forward
// and up, never along it (where its roll is undefined and flips), turned to the pointing finger's
// and back.
const AXIS: Key[] = [
  K(0, 1, 0.4, 0), K(0.3, 1, 0.4, 0), K(0.39, 0.8, 0.6, 0.5), K(0.48, 0, 0, 1),
  K(1.0, 0, 0, 1), K(1.1, 0.8, 0.6, 0.5), K(1.2, 1, 0.4, 0),
];
// The off hand's finger is out between these.
const POINT = [0.4, 1.11];
// The beats the shout bubble pulses on: the hit and the jab.
const BEATS = [0.42, 0.8];

// The tracks' values are followed by critically damped springs (half-life SMOOTH), so each beat
// lands hard but no hand, grip or chest changes its speed faster than a body can.
const SMOOTH = 0.045;
// The head's, slower: it comes up after the chest and settles after it.
const HEAD_HL = 0.065;
// The move ends when its springs have settled on the tracks' last keys.
const T_OUT = T_END + 4 * SMOOTH;
// A move's tracks this frame, each followed by its springs.
class Follow {
  readonly v: number[] = []; private readonly sp: Crit[] = []; private readonly raw: number[] = [];
  constructor(private readonly keys: Key[], private readonly hl = SMOOTH) {}
  // Starts on the track's value at t, at rest.
  reset(t: number): void { track(this.keys, t, this.raw); this.raw.forEach((x, k) => { this.sp[k] = new Crit(x, 0); this.v[k] = x; }); }
  step(t: number, dt: number): number[] { track(this.keys, t, this.raw); this.raw.forEach((x, k) => { this.v[k] = this.sp[k].step(x, this.hl, dt); }); return this.v; }
}
interface S { at: number; cut: number; done: boolean; on: boolean; dual: boolean; onMove: boolean; e: number; fade: number; lunge: number; drop: number; w1: Follow; w2: Follow; g: Follow; o: Follow; b: Follow; x: Follow; hd: Follow; all: Follow[] }
const V = new THREE.Vector3(), QA = new THREE.Quaternion(), EU = new THREE.Euler();

// Each survivor's own taunt from its seed: how high and how far out the weapon goes.
const high = (sd: number) => 0.04 * Math.sin(sd * 2.1 + 1);
const heavy = (w: number) => w === MINIGUN || w === 5 || w === GREAT;
// The weapons held by a hilt or a haft, raised blade up: the crowbar (6) too.
const CROWBAR = 6, MINIGUN = 4;
const bladed = (w: number) => w === KATANA || w === GREAT || w === CROWBAR;

export const taunt: Move<S> = {
  id: 'taunt', prio: 30, channels: Ch.Body | Ch.Weapon2 | Ch.HandL,
  init: () => {
    const s: S = { at: -1, cut: -1, done: false, on: true, dual: false, onMove: false, e: 0, fade: 1, lunge: 0, drop: 0, w1: new Follow(W_ONE), w2: new Follow(W_PAIR), g: new Follow(GUN, 0.07), o: new Follow(OFF, 0.06), b: new Follow(BODY), x: new Follow(AXIS), hd: new Follow(BODY, HEAD_HL), all: [] };
    s.all = [s.w1, s.w2, s.g, s.o, s.b, s.x, s.hd];
    return s;
  },
  active: (s) => s.at >= 0,
  prepare(s, c) {
    const i = c.in, q = c.cue, now = i.now;
    q.taunt = damp(q.taunt, i.taunting ? 1 : 0, 0.05, i.dt);
    // (no taunt: nothing to do)
    if (s.at < 0 && (!i.taunting || s.done)) {
      if (!i.taunting) s.done = false;
      if (s.on) { s.on = false; phase(s, q.tp); }
      return;
    }
    const held = (now - i.tauntAt) / 1000, moving = q.walk > 0.35;
    // The gesture plays while the survivor is free for it, and moving off is not.
    const busy = i.firing || i.sprinting || i.reloading || q.throwing || !!i.order || i.held || i.airborne || !i.alive || i.art !== 0
      || i.swingAt > i.tauntAt || i.switchAt > i.tauntAt || i.hurtAt > i.tauntAt;
    if (i.taunting && !s.done && s.at < 0) {
      if (held > T_LATE) s.done = true;
      else if (!busy) { s.at = now; s.cut = -1; s.dual = i.dual; s.onMove = moving; s.on = true; for (const f of s.all) f.reset(0); }
    }
    s.e = s.at >= 0 ? (now - s.at) / 1000 : 0;
    if (s.at >= 0) {
      if (moving && s.e < T_ON_MOVE) s.onMove = true;
      // Cut short: fades out from here; the same taunt does not start again.
      if (s.cut < 0 && (busy || (moving && !s.onMove))) { s.cut = now; s.done = true; }
    }
    s.fade = s.cut >= 0 ? 1 - smooth(clamp01((now - s.cut) / (1000 * T_CUT))) : 1;
    if (s.at >= 0 && (s.e >= T_OUT || s.fade <= 0)) { s.at = s.cut = -1; s.e = 0; s.fade = 1; s.done = true; }
    // (cut short, the tracks stop where they are and only fade: no next beat is begun)
    if (s.at >= 0) for (const f of s.all) f.step(s.cut >= 0 ? (s.cut - s.at) / 1000 : s.e, i.dt);
    phase(s, q.tp);
    // The feet and the weight, through the gait's cues (loco.ts reads them in its update): the
    // front foot stepped forward, the weight back then over it, the knees giving.
    if (s.at < 0) return;
    // (cut short, the step asked for is let go: the next move has the feet)
    if (s.cut >= 0) footStep(c, s.cut + 0.5, 0, 0, 0, 0);
    else if (s.e > STEP_AT) footStep(c, s.at, 'front', STEP, 0, STEP_MS);
    const f = s.fade, TB = s.b.v;
    // (the lunge fades with the rest, not with the gait coming up: the body is not thrown back;
    // on the move there is none)
    const own = c.in.weapon === KATANA || c.in.weapon === GREAT;
    s.lunge = s.onMove ? 0 : TB[7] * f; q.lunge += s.lunge; q.low = Math.max(q.low, TB[8] * f);
    // (the pump between the beats: the knees give, the body drops with them)
    s.drop = s.onMove ? 0 : Math.max(0, TB[9]) * f; q.land += s.drop;
    if (own) s.lunge = s.drop = 0;
    // (the katana's guard stands wide and low: it is let up for the hoist, which else is a squat)
    q.stanceWant *= 1 - f * (1 - smoother((s.e - 0.95) / 0.2));
  },
  update(s, c, out) {
    const tp = c.cue.tp, r = out.body.rot, f = s.fade, TB = s.b.v, HD = s.hd.v;
    addRot(r, J.Pelvis, 0, TB[0] * f, 0);
    // The body carried along the aim and down by what the legs were asked for (q.lunge, q.land):
    // loco.ts solves them for a body that far on and leaves moving it to the move that asked. The
    // katanas' and the greatsword's own moves carry all of it, this one's share too.
    const P = out.body.pelvisP;
    P.x += Math.cos(c.in.aim) * s.lunge; P.z += Math.sin(c.in.aim) * s.lunge; P.y -= 0.08 * s.drop;
    // (a heavy weapon aloft on one arm: the trunk bent well away from it to carry it. The hips do
    // not tip: the legs are solved for level ones, and a foot sinks)
    addRot(r, J.Spine, TB[1] * f * (heavy(c.in.weapon) ? 1.9 : 1), TB[2] * f, TB[3] * f);
    // (the head stays on whoever is taunted: back the spine's and the pelvis's turn)
    addRot(r, J.Head, HD[4] * f, (HD[5] - 0.6 * TB[2] - 0.5 * TB[0]) * f, HD[6] * f);
    // The pump for the shout bubble, on each beat.
    if (tp.pump > 0.01) out.events.push({ kind: 'pump', amount: tp.pump });
  },
  weapon(s, c, out) {
    const i = c.in, q = c.cue, tp = q.tp, f = s.fade;
    // A pair's second weapon put away by the hand that holds it: a katana into its scabbard, a
    // pistol or an SMG tucked in the belt.
    if (i.dual && tp.stow > 0.001) {
      const ks = i.weapon === KATANA, st = tp.stow, g = out.weapon2.f;
      if (ks) g.p.lerp(V.set(q.sheath[0], q.sheath[1], q.sheath[2]), st); else g.p.lerp(BELT, st);
      g.q.slerp(ks ? q.sayaQ : BELT_Q, st);
    }
    const wG = (s.dual ? s.w2 : s.w1).v[0] * f;
    if (wG <= 1e-4) return;
    // The weapon on the gun hand's path: the palm where the track puts it, straight up over the
    // shoulder at the hoist, the weapon upright in it and leaning away from the head.
    const TG = s.g.v, blade = bladed(i.weapon), aloft = clamp01(2 * TG[1] - 0.6);
    // (a heavy one further out and leaned out more, against the trunk bent away from it)
    // (the greatsword from the wind-up on, its blade past the head all the way up)
    const away = i.weapon === GREAT ? 1 : heavy(i.weapon) ? aloft : 0;
    V.set(TG[0], TG[1] + high(i.seed) * aloft, TG[2] - 0.09 * away);
    // Cut short, the katana swings out to the side and in front on its way down, clear of the body.
    if (i.weapon === KATANA) V.add(V3_.set(0.5, 0.2, -0.5).multiplyScalar(1 - f));
    // (the rest come down out in front: straight down past the chest, the wrist rolls over)
    else V.x += 0.4 * (1 - f);
    // (a blade, long, is never lowered as far as a muzzle: it stands up from the wind-up on)
    if (blade) QA.setFromEuler(EU.set(0, -0.6, i.weapon === GREAT ? 0.2 * TG[3] + 1.2 : 0.5 * TG[3] + 0.8, 'YZX'));
    else QA.setFromEuler(EU.set(0, -TG[4], TG[3], 'XYZ'));
    // (leaned out about the way ahead, not by its heading: upright, that is a roll of the wrist)
    if (aloft > 0 || away > 0) QA.premultiply(QT.setFromAxisAngle(AX_.set(1, 0, 0), -0.35 * away - (blade ? 0.12 * aloft : 0)));
    blendAt(c, out.weapon.f, V, QA, wG);
  },
  hands(s, c, out) {
    const tp = c.cue.tp, L = out.hand[1], w = tp.hand;
    if (w <= 1e-4) return;
    const TO = s.o.v;
    // (on its way off the weapon and back, the hand passes in front of it and below, not through)
    const tr = Math.sin(Math.PI * Math.min(1, w));
    // (a handle on top, the minigun's, is left upwards)
    L.p.lerp(ds(V.set(TO[0], TO[1], TO[2])), w).add(ds(V.set(0.1 * tr, (c.in.weapon === 4 ? 0.08 : -0.05) * tr, 0)));
    // A fist, its knuckles' line along the forearm's way out.
    const pt = s.e > POINT[0] && s.e < POINT[1], X = s.x.v;
    turnTo(L.a, X[0], X[1], X[2], w);
    L.w *= 1 - w;
    if (w > 0.5) L.shape = pt ? Finger : Grip;
  },
};

const V3_ = new THREE.Vector3(), G0 = new THREE.Vector3(), AX_ = new THREE.Vector3(), QT = new THREE.Quaternion();
// The axis a turned by u of the way to (x, y, z) along the great circle, not lerped: from a
// grip's axis nearly opposite the fist's, a lerp passes through nothing and the hand flips.
function turnTo(a: THREE.Vector3, x: number, y: number, z: number, u: number): void {
  if (u <= 0) return;
  const b = V3_.set(x, y, z).normalize(), ang = a.angleTo(b);
  if (ang < 1e-4) return;
  AX_.crossVectors(a, b);
  if (AX_.lengthSq() < 1e-8) AX_.set(1, 0, 0).cross(a);
  a.applyQuaternion(QT.setFromAxisAngle(AX_.normalize(), ang * Math.min(1, u))).normalize();
}
// The weapon's frame f (torso space, unscaled) taken by w towards the frame with its main grip at
// the palm p (unscaled) turned by q: the grip goes straight there and the weapon turns about it,
// so a long blade swings round the hand, not through the body.
function blendAt(c: MoveCtx, f: Frame, p: THREE.Vector3, q: THREE.Quaternion, w: number): void {
  const h = c.h, g = c.weapon.grips.main!;
  G0.copy(g.p).multiply(h.gun.scale).applyQuaternion(f.q).add(V3_.copy(f.p).multiply(h.S));
  G0.lerp(ds(V3_.copy(p)), w);
  f.q.slerp(q, w);
  f.p.copy(G0).sub(V3_.copy(g.p).multiply(h.gun.scale).applyQuaternion(f.q)).divide(h.S);
}

// The taunt's weights this frame into tp, for the moves it bends (the hold stows a pair's second
// weapon by tp.stow; the gun's readiness and the idle's head give way by tp.body).
function phase(s: S, tp: TauntPhase): void {
  tp.e = tp.carry = tp.hand = tp.stow = tp.body = tp.rise = tp.antic = tp.thrust = tp.pump = tp.shake = tp.twist = tp.hipsTw = tp.pitch = tp.roll = tp.chin = 0;
  if (s.at < 0) return;
  const f = s.fade, TW = (s.dual ? s.w2 : s.w1).v;
  tp.e = s.e; tp.hand = TW[1] * f; tp.stow = TW[2] * f; tp.body = TW[3] * f;
  let pump = 0;
  for (const b of BEATS) { const d = (s.e - b) / 0.08; pump = Math.max(pump, Math.exp(-d * d)); }
  tp.pump = pump * f;
}

// The grenade lobbed in the off hand, on its own clock from the edge input.ts sees (after the
// sim threw: so the wind-up is quick).
const THROW_END = 0.75;
// The grenade leaves the hand here, after the draw back (hands.mts holds it to 0.25 s).
const RELEASE = 0.27;
// Weights: the off hand off the weapon, the weapon held clear at the side.
const TH_W: Key[] = [K(0, 0, 0), K(0.06, 1, 0.3), K(0.18, 1, 1), K(0.45, 1, 1), K(0.55, 0.9, 0.6), K(0.68, 0.35, 0), K(THROW_END, 0, 0)];
// The off hand's palm (torso space, unscaled): wound back high behind the shoulder, over the top,
// let go out in front at 270 ms, followed through down across the belly.
const TH_HAND: Key[] = [
  K(0, 0.28, 0.2, 0.1),
  K(0.14, -0.12, 0.56, 0.3),
  K(0.21, -0.14, 0.6, 0.3),
  K(0.27, 0.16, 0.66, 0.24),
  K(0.33, 0.42, 0.42, 0.1),
  K(0.52, 0.34, 0.04, 0.06),
  K(THROW_END, 0.3, 0.0, 0.12),
];
// The body: the spine's side bend, turn (the throwing shoulder back -), pitch (back +); the
// weight forward and how low.
const TH_BODY: Key[] = [
  K(0, 0, 0, 0, 0, 0, 0),
  K(0.14, -0.1, -0.5, 0.08, -0.12, 0.15, 1.3),
  K(0.21, -0.12, -0.6, 0.12, -0.14, 0.18, 1.3),
  K(0.36, 0.08, 0.3, -0.2, 0.28, 0.35, 1.3),
  K(0.54, 0.04, 0.22, -0.12, 0.2, 0.22, 1.2),
  K(THROW_END, 0, 0, 0, 0, 0, 0),
];
// The weapon held clear in the gun hand, low across the hip, muzzle out to the gun side: the
// palm and the weapon's elevation and heading, swung forward as the chest turns away and back
// as it turns through.
const TH_GUN: Key[] = [
  K(0, 0.14, 0.0, -0.3, -0.1, 1.0),
  K(0.21, 0.22, 0.04, -0.26, -0.05, 0.8),
  K(0.36, 0.06, -0.02, -0.34, -0.15, 1.15),
  K(THROW_END, 0.1, 0.0, -0.32, -0.12, 1.05),
];
// A blade held clear: point forward and down.
const CLEAR_QB = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.15, -0.9, 'YZX'));
interface TS { on: boolean; w: Follow; h: Follow; b: Follow; g: Follow }

export const throwMove: Move<TS> = {
  id: 'throw', prio: 30, channels: Ch.Body | Ch.HandL,
  init: () => ({ on: false, w: new Follow(TH_W, 0.03), h: new Follow(TH_HAND, 0.035), b: new Follow(TH_BODY, 0.05), g: new Follow(TH_GUN, 0.06) }),
  active: (_s, c) => c.cue.throwing,
  prepare(s, c) {
    const q = c.cue, e = (c.in.now - c.in.throwAt) / 1000;
    q.thr = e; q.throwing = e >= 0 && e < THROW_END + 0.15 && !c.in.dual && c.in.alive;
    q.throwTw = 0;
    if (!q.throwing) { s.on = false; return; }
    if (!s.on) { s.on = true; for (const f of [s.w, s.h, s.b, s.g]) f.reset(0); }
    footStep(c, c.in.throwAt, 'front', 0.1, 0, 800);
    for (const f of [s.w, s.h, s.b, s.g]) f.step(e, c.in.dt);
    const HB = s.b.v;
    q.throwTw = HB[1];
    // The weight back, then forward onto the front foot and down into the throw (standing only).
    q.lunge += HB[3] * q.still; q.low = Math.max(q.low, HB[4]); q.stanceWant = Math.max(q.stanceWant, HB[5] * q.still);
  },
  update(s, _c, out) {
    const HB = s.b.v;
    addRot(out.body.rot, J.Spine, HB[0], HB[1], HB[2]);
    addRot(out.body.rot, J.Pelvis, 0, 0.3 * HB[1], 0);
    addRot(out.body.rot, J.Head, -0.5 * HB[0], -0.9 * HB[1], -0.5 * HB[2]);
  },
  weapon(s, c, out) {
    const i = c.in, w = s.w.v[1];
    if (w <= 1e-4) return;
    const G = s.g.v;
    if (bladed(i.weapon)) QA.copy(CLEAR_QB); else QA.setFromEuler(EU.set(0, -G[4], G[3], 'XYZ'));
    blendAt(c, out.weapon.f, V.set(G[0], G[1], G[2]), QA, w);
  },
  hands(s, c, out) {
    const e = c.cue.thr, L = out.hand[1], HH = s.h.v, w = s.w.v[0];
    L.p.lerp(ds(V.set(HH[0], HH[1], HH[2])), w);
    turnTo(L.a, 0.6, 0.8, 0, w); L.w *= 1 - w;
    if (e < RELEASE) { out.prop = PROP_GRENADE; L.shape = Ball; }
  },
};
