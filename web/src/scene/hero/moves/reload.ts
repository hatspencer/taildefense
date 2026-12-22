// RELOAD: each gun's reload as a sequence on the sim's reload clock (build spec 3.3): the gun
// brought in and canted, the off hand off the gun to the magazine, the belt and back, the
// magazine seated, the slide, bolt, pump or cover worked, the hand back on and the gun settled.
// The body dips into it and the head looks at the work. Every beat is a share of the reload's
// time, so the reload fits whatever length the sim gives it; the snaps (a magazine seating, a
// slide let go) are timed in seconds, so they stay sharp in a short reload and a long one.
//
// The gun's reload pose is written here (weapon phase, after the hold) and blended over the
// hold's by how far in the reload is; the hands follow keys on the gun's own parts (its grips,
// grips/guns.ts), on the torso (the belt's pouch) or on the hold's grip.
import * as THREE from 'three/webgpu';
import { Cup, Grip, Open, PROP_BELT, PROP_MAG, PROP_ROCKET, PROP_ROUNDS, PROP_SHELL, PROP_SMG } from '../../heroHands';
import { K } from '../../heroKit';
import { holdOf, isAwm } from '../../heroMoves';
import { rigOf } from '../grips';
import { damp } from '../math';
import { addRot, ds, smooth } from '../port';
import { Ch, J, type GripName, type HandGoal, type Move, type MoveCtx } from '../types';

type T3 = [number, number, number];
// A hand's key at u of the reload: on the hold's grip (w 1), on a part of the gun (metres off a
// grip of the gun's rig, following the gun; the pump is worked so, the hand closed round it), or
// on the torso (design units, the belt's pouch). shape: the hand's mesh there; snap: the hand
// stops there (a magazine seated, a slide let go).
interface HKey { u: number; at: 'hold' | 'gun' | 'body'; g?: GripName; p?: T3; shape?: number; snap?: boolean }
// A shove of the gun at u (a magazine seated, a slide or bolt run, a cover slapped): how far it
// moves (design units, the torso's axes) and pitches (rad), then settles in about 0.2 s.
interface Jolt { u: number; d: T3; pitch: number; dip: number }
interface Plan {
  pose: { d: T3; r: T3 };                // the gun's reload pose: off the hold's place, and its turn
  off: HKey[]; gun?: HKey[];              // the off hand's keys, the gun hand's (bolt work)
  jolts: Jolt[]; carry: [number, number][]; prop: number; drop: number;   // drop: u the old one falls
  low: number; pitch: number; head: number; // the crouch (loco's low), the chest's pitch, the head's
  lift: number;                           // u from which the head comes up off the work (the lock-in)
  sag?: number;                           // how far the gun sinks with the off hand off it
}

const hold = (u: number): HKey => ({ u, at: 'hold' });
const gun = (u: number, g: GripName, p: T3, o: Partial<HKey> = {}): HKey => ({ u, at: 'gun', g, p, shape: Cup, ...o });
const body = (u: number, p: T3, o: Partial<HKey> = {}): HKey => ({ u, at: 'body', p, shape: Open, ...o });
const IN = (u: number, up = 0.015): Jolt => ({ u, d: [0, up, 0], pitch: 0.06, dip: 0.04 });
const RACK = (u: number, back = 0.02): Jolt => ({ u, d: [-back, 0, 0], pitch: -0.04, dip: 0.02 });
// The pouch on the belt's left front, a little out from it; where the hand lifts a fresh one to.
const BELT: T3 = [0.06, -0.06, 0.27], LIFT: T3 = [0.14, 0.02, 0.24];

const PISTOL_PLAN: Plan = {
  pose: { d: [-0.12, 0.06, 0.05], r: [-0.45, -0.2, 0.55] },
  off: [hold(0), hold(0.05), gun(0.1, 'magwell', [0.02, -0.05, 0.08]), gun(0.15, 'magwell', [0, -0.08, 0.03]), gun(0.22, 'magwell', [0.02, -0.16, 0.07]),
    body(0.37, BELT, { shape: Grip }), body(0.43, LIFT), gun(0.53, 'magwell', [0, -0.09, -0.02], { shape: Grip }), gun(0.59, 'magwell', [0, -0.035, -0.02], { shape: Grip, snap: true }),
    gun(0.64, 'magwell', [0, -0.08, -0.01]), gun(0.71, 'charge', [-0.01, 0.08, 0.065], { shape: Grip }), gun(0.75, 'charge', [0, 0.04, 0.04], { shape: Grip }),
    gun(0.8, 'charge', [-0.07, 0.04, 0.04], { shape: Grip, snap: true }), gun(0.85, 'charge', [-0.08, 0.08, 0.09], { shape: Open }), gun(0.9, 'magwell', [0.02, -0.01, 0.12], { shape: Open }), hold(0.96), hold(1)],
  jolts: [IN(0.59), RACK(0.8, -0.02)], carry: [[0.36, 0.59]], prop: PROP_MAG, drop: 0.16, low: 0.1, pitch: 0.06, head: 0.14, lift: 0.6,
};
const SMG_PLAN: Plan = {
  pose: { d: [0.06, -0.06, -0.1], r: [-0.75, -0.25, 0.35] },
  off: [hold(0), hold(0.04), gun(0.08, 'support', [0, -0.05, 0.06]), gun(0.13, 'magwell', [0, -0.06, 0.03], { shape: Grip }), gun(0.21, 'magwell', [0.04, -0.19, 0.08], { shape: Grip }),
    body(0.37, BELT, { shape: Grip }), body(0.43, LIFT), gun(0.52, 'magwell', [0.06, -0.12, 0.04]), gun(0.59, 'magwell', [0, -0.06, 0.02], { snap: true }),
    gun(0.65, 'magwell', [0, -0.08, 0.05]), gun(0.71, 'charge', [0.02, 0.0, 0.07], { shape: Grip }), gun(0.75, 'charge', [0, 0, 0.035], { shape: Grip }),
    gun(0.8, 'charge', [-0.08, 0, 0.035], { shape: Grip, snap: true }), gun(0.85, 'charge', [-0.08, 0.02, 0.09], { shape: Open }), gun(0.88, 'support', [0, -0.03, 0.07], { shape: Open }), hold(0.99), hold(1)],
  jolts: [IN(0.59), RACK(0.8)], carry: [[0.36, 0.59]], prop: PROP_SMG, drop: 0.2, low: 0.1, pitch: 0.1, head: 0.24, lift: 0.6,
};
// The rifle: tipped up and rolled to show the well, the magazine swapped from the belt and
// slapped home from below, the gun knocked up by it; the off hand back on the fore-end.
const RIFLE_PLAN: Plan = {
  pose: { d: [0.04, -0.02, -0.08], r: [-0.6, -0.3, 0.35] },
  off: [hold(0), gun(0.07, 'support', [0, -0.1, 0.08]), gun(0.15, 'magwell', [0, -0.07, 0.03], { shape: Grip }), gun(0.25, 'magwell', [0.03, -0.18, 0.08], { shape: Grip }),
    body(0.4, BELT, { shape: Grip }), body(0.46, LIFT), gun(0.55, 'magwell', [0.02, -0.14, 0.07], { shape: Grip }), gun(0.62, 'magwell', [0.02, -0.08, 0.05], { shape: Grip }),
    gun(0.68, 'magwell', [0.02, -0.15, 0.07], { shape: Open }), gun(0.73, 'magwell', [0.02, -0.075, 0.05], { shape: Open, snap: true }),
    gun(0.8, 'support', [0, -0.09, 0.07]), gun(0.86, 'support', [0, -0.07, 0.02]), hold(1)],
  jolts: [IN(0.62), { u: 0.73, d: [0, 0.03, 0], pitch: 0.12, dip: 0.05 }], carry: [[0.39, 0.62]], prop: PROP_ROUNDS, drop: 0.24, low: 0.12, pitch: 0.12, head: 0.3, lift: 0.63, sag: 0.04,
};
// The AWM: the off hand swaps the magazine while the gun hand holds; then the gun hand works the
// bolt, up, back, forward, down, the gun rocking against each pull, the off hand on the fore-end.
const AWM_PLAN: Plan = {
  pose: { d: [0.04, -0.03, -0.06], r: [-0.25, -0.12, -0.04] },
  off: [hold(0), gun(0.07, 'support', [0, -0.1, 0.08]), gun(0.15, 'magwell', [0, -0.07, 0.03], { shape: Grip }), gun(0.23, 'magwell', [0.03, -0.18, 0.08], { shape: Grip }),
    body(0.37, BELT, { shape: Grip }), body(0.42, LIFT), gun(0.5, 'magwell', [0.02, -0.13, 0.07]), gun(0.56, 'magwell', [0.02, -0.07, 0.05], { snap: true }),
    gun(0.61, 'magwell', [0, -0.09, 0.05]), gun(0.66, 'support', [0, -0.09, 0.07]), gun(0.7, 'support', [0, -0.07, 0.02]), gun(0.88, 'support', [0, -0.07, 0.02]), hold(1)],
  gun: [hold(0), hold(0.62), gun(0.7, 'bolt', [0.01, -0.03, -0.08], { shape: Open }), gun(0.74, 'bolt', [0, 0.01, -0.035], { shape: Grip }), gun(0.76, 'bolt', [0, 0.05, -0.04], { shape: Grip }),
    gun(0.8, 'bolt', [-0.15, 0.05, -0.09], { shape: Grip, snap: true }), gun(0.84, 'bolt', [0, 0.05, -0.04], { shape: Grip, snap: true }),
    gun(0.87, 'bolt', [0, 0.01, -0.035], { shape: Grip, snap: true }), gun(0.9, 'bolt', [0.01, -0.03, -0.08], { shape: Open }), hold(0.97), hold(1)],
  jolts: [IN(0.56), { u: 0.76, d: [0, 0.01, 0], pitch: 0.08, dip: 0.02 }, { u: 0.8, d: [-0.03, 0, 0], pitch: -0.1, dip: 0.03 },
    { u: 0.84, d: [0.025, 0, 0], pitch: 0.08, dip: 0.02 }, { u: 0.87, d: [0, -0.012, 0], pitch: -0.06, dip: 0.02 }], carry: [[0.36, 0.56]], prop: PROP_ROUNDS, drop: 0.22, low: 0.08, pitch: 0.05, head: 0.12, lift: 0.86, sag: 0.04,
};
// Shells one by one from the belt into the loading port under the gun, rolled over to show it,
// then the pump run back and forward with the hand on it.
const SHELLS: T3 = [0.12, -0.05, 0.19];
const SHOTGUN_PLAN: Plan = {
  pose: { d: [0, -0.04, -0.08], r: [-1.0, -0.15, 0.3] },
  off: [hold(0), hold(0.05), body(0.13, SHELLS, { shape: Grip }),
    gun(0.21, 'feed', [0.04, -0.06, 0.05]), gun(0.25, 'feed', [0, -0.045, 0.02], { snap: true }), body(0.33, SHELLS, { shape: Grip }),
    gun(0.41, 'feed', [0.04, -0.06, 0.05]), gun(0.45, 'feed', [0, -0.045, 0.02], { snap: true }), body(0.53, SHELLS, { shape: Grip }),
    gun(0.61, 'feed', [0.04, -0.06, 0.05]), gun(0.65, 'feed', [0, -0.045, 0.02], { snap: true }),
    hold(0.74), gun(0.77, 'support', [0, -0.012, 0], { shape: Grip }), gun(0.81, 'support', [-0.09, -0.012, 0], { shape: Grip, snap: true }),
    gun(0.87, 'support', [0, -0.012, 0], { shape: Grip, snap: true }), hold(0.9), hold(1)],
  jolts: [IN(0.25, 0.008), IN(0.45, 0.008), IN(0.65, 0.008), RACK(0.81), RACK(0.87, -0.02)],
  carry: [[0.12, 0.25], [0.32, 0.45], [0.52, 0.65]], prop: PROP_SHELL, drop: -1, low: 0.14, pitch: 0.15, head: 0.3, lift: 0.7, sag: 0.03,
};
// The minigun: the feed cover flipped up, the empty box pulled off and let fall, a full one
// heaved up from the hip and seated, the belt fed in, the cover slapped shut.
const MINIGUN_PLAN: Plan = {
  pose: { d: [0.02, -0.06, 0.02], r: [-0.4, -0.1, -0.12] },
  off: [hold(0), gun(0.06, 'support', [0, 0.04, 0.05], { shape: Open }), gun(0.11, 'feed', [-0.04, 0.09, 0.1]), gun(0.14, 'feed', [-0.04, 0.13, 0.11], { snap: true, shape: Open }),
    gun(0.21, 'feed', [0, -0.07, 0.12], { shape: Grip }), gun(0.29, 'feed', [0.02, -0.24, 0.16], { shape: Grip }),
    body(0.41, [0.02, -0.16, 0.25], { shape: Grip }), body(0.47, [0.06, -0.14, 0.26]), gun(0.56, 'feed', [0, -0.2, 0.13]),
    gun(0.62, 'feed', [0, -0.1, 0.12], { snap: true }), gun(0.68, 'feed', [0.03, 0.0, 0.12], { shape: Grip }), gun(0.74, 'feed', [0.08, 0.03, 0.1], { shape: Grip }),
    gun(0.8, 'feed', [-0.04, 0.13, 0.07], { shape: Open }), gun(0.84, 'feed', [-0.04, 0.07, 0.05], { snap: true, shape: Open }), gun(0.89, 'support', [0, 0.07, 0.06], { shape: Open }), hold(0.94), hold(1)],
  jolts: [{ u: 0.14, d: [0, 0, 0], pitch: 0.02, dip: 0.02 }, { u: 0.29, d: [0, 0.01, 0], pitch: 0, dip: 0 }, { u: 0.62, d: [0, 0.02, 0], pitch: 0.03, dip: 0.08 },
    { u: 0.84, d: [0, -0.012, 0], pitch: -0.02, dip: 0.04 }],
  carry: [[0.4, 0.62]], prop: PROP_BELT, drop: 0.28, low: 0.3, pitch: 0.12, head: 0.26, lift: 0.9, sag: 0.03,
};
// The launcher: off the shoulder, muzzle up so the tube's rear comes down; a rocket from the
// hip pushed into the rear of the tube; the breech slapped.
const LAUNCHER_PLAN: Plan = {
  pose: { d: [0.15, -0.42, -0.1], r: [0, 0, -1.1] },
  off: [hold(0), gun(0.06, 'support', [0, -0.16, 0.1], { shape: Open }), body(0.12, [0.22, -0.1, 0.26]), body(0.2, [-0.04, -0.06, 0.24], { shape: Grip }), body(0.28, [0.02, 0.02, 0.25]),
    body(0.35, [0.3, 0.2, 0]), gun(0.42, 'breech', [-0.28, -0.01, 0.03], { shape: Grip }), gun(0.56, 'breech', [-0.11, -0.01, 0.04], { shape: Grip, snap: true }),
    gun(0.62, 'breech', [-0.13, 0.0, 0.12]), gun(0.69, 'breech', [-0.06, 0.06, 0.12], { snap: true, shape: Open }), gun(0.8, 'breech', [0.05, 0.02, 0.18], { shape: Open }), body(0.87, [0.34, 0.12, 0.2]), gun(0.94, 'support', [0, -0.1, 0.08], { shape: Open }), hold(1)],
  jolts: [{ u: 0.56, d: [0.025, 0, 0], pitch: 0.04, dip: 0.05 }, { u: 0.69, d: [0, -0.012, 0], pitch: 0.03, dip: 0.03 }],
  carry: [[0.2, 0.56]], prop: PROP_ROCKET, drop: -1, low: 0.12, pitch: 0.1, head: 0.3, lift: 0.7,
};
const PLANS: Plan[] = [PISTOL_PLAN, SHOTGUN_PLAN, SMG_PLAN, RIFLE_PLAN, MINIGUN_PLAN, LAUNCHER_PLAN];
const planOf = (w: number, evo: number): Plan | undefined => (isAwm(w, evo) ? AWM_PLAN : PLANS[w]);

// How far in the reload pose is at u: in over its first tenth, out over its last, and over
// 0.18 s at least (up to three tenths each) in a quick reload.
const env = (u: number, len: number): number => {
  const f = Math.min(0.3, Math.max(0.1, 0.18 / Math.max(len, 0.01)));
  return smooth(u / f) * (1 - smooth((u - 1 + f) / f));
};
// A shove t seconds after it lands: up in 25 ms, back with one small overshoot by 0.25 s.
function shove(t: number): number {
  if (t < 0) return 0;
  if (t < 0.025) return t / 0.025;
  const s = t - 0.025;
  return s > 0.3 ? 0 : Math.exp(-s / 0.07) * Math.cos(s * Math.PI * 2 * 3);
}

// hp: each hand's point on its path last frame (R, L), for the short spring it follows it on.
export interface ReloadState { w: number; u: number; was: number; dropped: boolean; look: number; bend: [number, number]; hp: [THREE.Vector3, THREE.Vector3]; hs: boolean }
const EU = new THREE.Euler(), QA = new THREE.Quaternion(), QB = new THREE.Quaternion(), PA = new THREE.Vector3(), V = new THREE.Vector3();

const live = (c: MoveCtx): boolean => {
  const i = c.in;
  return i.alive && !i.dual && !i.held && !i.airborne && c.cue.leg === null && planOf(i.weapon, i.evo) !== undefined;
};

export const reload: Move<ReloadState> = {
  id: 'reload', prio: 20, channels: Ch.HandR | Ch.HandL,
  init: () => ({ w: 0, u: 0, was: 0, dropped: false, look: 0, bend: [0, 0], hp: [new THREE.Vector3(), new THREE.Vector3()], hs: false }),
  active: () => true,
  prepare(s, c) {
    const i = c.in, q = c.cue, on = i.reloading && !i.order && live(c);
    // Its weight comes in fast and goes out as fast when the reload is cut (time-based).
    s.w = damp(s.w, on ? 1 : 0, on ? 0.04 : 0.06, i.dt);
    if (on) { if (i.reloadU < s.u - 0.5) s.dropped = false; s.u = i.reloadU; }
    // The guns' hold reads q.reload for a reload tilt of its own, which this pose replaces: given
    // as the cube of the pose's weight, the two never show together by more than a tenth of it.
    const P = planOf(i.weapon, i.evo), ew = s.w * env(s.u, i.reloadLen);
    q.reload = P ? ew * ew * ew : s.w; q.rlu = s.u; q.jolt = 0;
    if (!P || s.w < 0.001) return;
    // The body sinks into it (loco's low): the plan's crouch, deeper a moment as a magazine seats.
    const len = i.reloadLen;
    let dip = 0;
    for (const j of P.jolts) dip += j.dip * Math.max(0, shove((s.u - j.u) * len));
    q.low = Math.max(q.low, (P.low * env(s.u, i.reloadLen) + dip) * s.w);
  },
  update(s, c, out) {
    const P = planOf(c.in.weapon, c.in.evo), w = s.w;
    if (!P || (w < 0.001 && s.bend[1] < 0.001)) { s.bend[0] = s.bend[1] = 0; return; }
    const u = s.u, dt = c.in.dt;
    // The bend on two short springs in a row, so it starts and stops without a jolt also when a
    // reload is cut or ends early.
    s.bend[0] = damp(s.bend[0], env(u, c.in.reloadLen) * w, 0.04, dt);
    s.bend[1] = damp(s.bend[1], s.bend[0], 0.04, dt);
    const e = s.bend[1];
    // The chest over the work, the head down at it and turned toward the belt as the hand goes.
    // (on a short spring: in a quick reload the hand is at the belt and back in a tenth of a second)
    s.look = damp(s.look, beltward(P.off, u), 0.07, dt);
    const belt = s.look;
    // The shoulders drop to the pouch's side as the hand goes to it, and come back with it.
    addRot(out.add.rot!, J.Spine, 0.12 * belt * w, -0.16 * belt * w, -P.pitch * e);
    // The head down at the work, up off it once the magazine, shell or bolt is home.
    addRot(out.add.rot!, J.Head, 0, -0.25 * belt * w, -P.head * e * (1 - 0.6 * smooth((u - P.lift) / 0.1)));
  },
  weapon(s, c, out) {
    const i = c.in, P = planOf(i.weapon, i.evo), w = s.w;
    if (!P || w < 0.001) return;
    const u = s.u, e = env(u, c.in.reloadLen) * w, hd = holdOf(i.weapon, i.evo), f = out.weapon.f, len = i.reloadLen;
    // The reload pose, off the hold's own place, blended over whatever the hold wrote.
    PA.set(hd.at[0] + P.pose.d[0], hd.at[1] + P.pose.d[1], hd.at[2] + P.pose.d[2]);
    QA.setFromEuler(EU.set(P.pose.r[0], P.pose.r[1], P.pose.r[2], 'YZX'));
    // Each shove: moved and pitched, with its own settle.
    let pitch = 0;
    V.set(0, 0, 0);
    for (const j of P.jolts) { const k = shove((u - j.u) * len); V.x += j.d[0] * k; V.y += j.d[1] * k; V.z += j.d[2] * k; pitch += j.pitch * k; }
    PA.add(V);
    // Off its support a long gun sags on the one hand and comes back up when the hand is back.
    if (P.sag) { const [a, b, x] = seg(P.off, u), away = 1 - (held(a) + (held(b) - held(a)) * x); PA.y -= P.sag * away; pitch -= 1.5 * P.sag * away; }
    if (pitch) QA.multiply(QB.setFromEuler(EU.set(0, 0, pitch)));
    f.p.lerp(PA, e); f.q.slerp(QA, e);
    // The old magazine falls when the hand has it out (heroes.ts draws drop events, when it does).
    if (P.drop >= 0 && !s.dropped && u >= P.drop && w > 0.5) {
      s.dropped = true;
      out.events.push({ kind: 'drop', prop: P.prop, f: { p: f.p.clone(), q: f.q.clone() }, v: new THREE.Vector3(0, -1, 0) });
    }
  },
  hands(s, c, out) {
    const i = c.in, P = planOf(i.weapon, i.evo), w = s.w;
    if (!P || w < 0.001) { s.hs = false; return; }
    const u = s.u, [R, L] = out.hand;
    handAt(c, P.off, u, w, L, s, 1);
    if (P.gun) handAt(c, P.gun, u, w, R, s, 0);
    s.hs = true;
    if (w > 0.5) for (const [a, b] of P.carry) if (u >= a && u < b) out.prop = P.prop;
  },
};

// How far toward the belt the off hand is at u (1 at a body key).
function beltward(keys: HKey[], u: number): number {
  const [a, b, x] = seg(keys, u);
  return (a.at === 'body' ? 1 - x : 0) + (b.at === 'body' ? x : 0);
}
// The keys either side of u and how far between them (eased).
function seg(keys: HKey[], u: number): [HKey, HKey, number] {
  let k = 0;
  while (k < keys.length - 2 && u >= keys[k + 1].u) k++;
  const a = keys[k], b = keys[k + 1], span = b.u - a.u;
  const x = span > 0 ? Math.min(1, Math.max(0, (u - a.u) / span)) : 1;
  return [a, b, b.snap ? 1 - (1 - x) ** 3 : smooth(x)];
}
const KA = new THREE.Vector3(), KS = new THREE.Vector3();
// A key's point (the torso's space, scaled), given the hand's seated target on its hold.
function keyPoint(c: MoveCtx, k: HKey, seated: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  if (k.at === 'hold') return out.copy(seated);
  if (k.at === 'body') return ds(out.set(k.p![0], k.p![1], k.p![2]));
  const g = rigOf(c.h.weapon, c.h.evo).grips[k.g!];
  out.set(k.p![0] * K, k.p![1] * K, k.p![2] * K);
  if (g) out.add(g.p);
  return out.applyMatrix4(c.h.gun.matrix);
}
const PK = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], M0 = new THREE.Vector3(), M1 = new THREE.Vector3();
// The hand's point at u on a smooth path through its keys (a cubic through each pair, its speed
// carried through a key in passing): it stops only on the grip, at a snap's end and at the ends.
function path(c: MoveCtx, keys: HKey[], u: number, seated: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  let k = 0;
  while (k < keys.length - 2 && u >= keys[k + 1].u) k++;
  const n = keys.length - 1, i0 = Math.max(0, k - 1), i3 = Math.min(n, k + 2);
  keyPoint(c, keys[i0], seated, PK[0]); keyPoint(c, keys[k], seated, PK[1]);
  keyPoint(c, keys[k + 1], seated, PK[2]); keyPoint(c, keys[i3], seated, PK[3]);
  const a = keys[k], b = keys[k + 1], span = b.u - a.u;
  if (span <= 0) return out.copy(PK[2]);
  const x = Math.min(1, Math.max(0, (u - a.u) / span));
  const stops = (j: number) => j <= 0 || j >= n || keys[j].at === 'hold' || keys[j].snap;
  // Tangents (per unit u), times the span.
  if (stops(k)) M0.set(0, 0, 0); else M0.subVectors(PK[2], PK[0]).multiplyScalar(span / (b.u - keys[i0].u));
  if (stops(k + 1)) M1.set(0, 0, 0); else M1.subVectors(PK[3], PK[1]).multiplyScalar(span / (keys[i3].u - a.u));
  const x2 = x * x, x3 = x2 * x;
  return out.copy(PK[1]).multiplyScalar(2 * x3 - 3 * x2 + 1).addScaledVector(M0, x3 - 2 * x2 + x)
    .addScaledVector(PK[2], -2 * x3 + 3 * x2).addScaledVector(M1, x3 - x2);
}
// Holds by key: 1 on the hold's grip, 0 elsewhere.
const held = (k: HKey): number => (k.at === 'hold' ? 1 : 0);
// The hand h put on its keys at u, by w.
function handAt(c: MoveCtx, keys: HKey[], u: number, w: number, h: HandGoal, s: ReloadState, i: number): void {
  const [a, b, x] = seg(keys, u);
  path(c, keys, u, h.p, KA);
  // On a 20 ms spring: a beat squeezed into a quick reload does not jerk the hand.
  const q = s.hp[i], dt = c.in.dt;
  if (s.hs) KA.set(damp(q.x, KA.x, 0.02, dt), damp(q.y, KA.y, 0.02, dt), damp(q.z, KA.z, 0.02, dt));
  q.copy(KA);
  KS.copy(h.p);
  h.p.lerp(KA, w);
  // The hand keeps the grip's frame most of the way off it (and takes it early on the way back),
  // so it moves clear of the gun before it turns.
  const on = held(a) + (held(b) - held(a)) * x;
  h.w *= 1 - w * (1 - on);
  // Held only as it is on the grip again: a reload cut short lets the hand back on, not snap to it.
  h.w *= smooth(1 - h.p.distanceTo(KS) / (0.06 * K));
  // Off the gun the knuckles face forward; its shape where it is going, once half way.
  if (on < 1) { V.set(1, 0, 0); h.a.lerp(V, w * (1 - on)).normalize(); }
  const sh = x < 0.5 ? a.shape : b.shape;
  if (on < 0.5 && sh !== undefined) h.shape = sh;
}
