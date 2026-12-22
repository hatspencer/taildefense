// GUNS (build spec 3.2): how each gun is held up to fire and carried low, the torso bladed
// behind a long gun, the kick of each shot, its flash, and the gun's sway and lag on the body.
//
// Aimed, each gun is posed by a point of its own on a point of the body: a long gun's butt in
// the shoulder's pocket and its bore by the cheek; a pistol's or an SMG's grip out in front of
// the chest; the minigun's spade grip at the hip; the launcher's tube on the shoulder. The
// carry is today's (heroMoves CARRY); a sprint carries a long gun at port arms across the chest.
//
// Every clock here is time-exact: the raise is a critically damped spring, and each shot falls
// on its own time (the first as the trigger goes, then one every interval of the gun's rate),
// the recoil springs stepped to that time, kicked there and stepped on, so a survivor fires the
// same at 30 as at 144 Hz.
import * as THREE from 'three/webgpu';
import { WEAPON_BASE } from '../../../demo/defs';
import { Art } from '../../../protocol';
import { UP } from '../../heroKit';
import { CARRY2, EVO_RATE, SMG_CARRY2, carryOf, isAwm } from '../../heroMoves';
import { Crit, Under, noise1, smoother, wrapPi } from '../math';
import { addRot, clamp01, ds, ease, toward } from '../port';
import { Ch, J, type Frame, type Move, type MoveCtx } from '../types';
import { Cup } from '../../heroHands';

const QB = new THREE.Quaternion(), QA = new THREE.Quaternion(), QC = new THREE.Quaternion(), V = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3(), E = new THREE.Euler();
const D = Math.PI / 180;
const legendary = (c: MoveCtx): boolean => c.cue.leg !== null;
const PISTOL = 0, SHOTGUN = 1, SMG = 2, MINIGUN = 4, CROWBAR = 6;

// A gun's pose, aimed: the point `at` of the gun (its own space, the hero's units) put on the
// body's point `on` (the torso's space, the design units), the gun rolled, turned and pitched
// (rad) about it, its heading the aim's. blade: how far the torso turns its off shoulder to the aim.
interface Aim { at: [number, number]; on: [number, number, number]; roll: number; yaw: number; pitch: number }
// The recoil of a shot: the gun back along its bore (m), its muzzle up (rad), the chest rocked
// back (rad), the pelvis pushed back (m), the springs' frequency (Hz). Yaw: +-2 degrees.
interface Kick { back: number; pitch: number; chest: number; pelvis: number; f: number; snap: boolean }
interface Gun { aim: Aim; kick: Kick; lag: number; port: boolean; blade: number }
// snap: the muzzle back on the aim inside a tenth of a second (the heavy single shots).
const kick = (back: number, pitch: number, chest: number, pelvis: number, f: number, snap = false): Kick => ({ back, pitch: pitch * D, chest: chest * D, pelvis, f, snap });
const K = 1 / 1.15;
// The butts, bores and grips (heroGuns, grips/guns.ts), the hero's units.
const RIFLE_BUTT: [number, number] = [-0.44 * K, -0.08 * K], SHOT_BUTT: [number, number] = [-0.39 * K, -0.087 * K], AWM_BUTT: [number, number] = [-0.42, -0.05];
const PISTOL_GRIP: [number, number] = [-0.012 * K, -0.07 * K], SMG_BUTT: [number, number] = [-0.24, -0.04];
const GUNS: Gun[] = [
  // Pistol: out in front at the chin's height in both hands, the wrists taking its kick.
  { aim: { at: PISTOL_GRIP, on: [0.38, 0.36, -0.02], roll: 0, yaw: 0.02, pitch: 0 }, kick: kick(0.04, 10, 1, 0, 6), lag: 0.035, port: false, blade: 0.1 },
  // Shotgun: the butt in the right shoulder's pocket, the bore by the cheek.
  { aim: { at: SHOT_BUTT, on: [0.08, 0.37, -0.13], roll: 0, yaw: 0, pitch: 0.02 }, kick: kick(0.08, 18, 8, 0.025, 4, true), lag: 0.07, port: true, blade: 0.85 },
  // SMG: its stock in the shoulder too, held a little lower, the fore grip ahead.
  { aim: { at: SMG_BUTT, on: [0.08, 0.35, -0.13], roll: 0, yaw: 0, pitch: 0.02 }, kick: kick(0.015, 2, 0.5, 0, 7), lag: 0.05, port: true, blade: 0.7 },
  // Rifle: shouldered as the shotgun.
  { aim: { at: RIFLE_BUTT, on: [0.08, 0.37, -0.13], roll: 0, yaw: 0, pitch: 0.02 }, kick: kick(0.045, 6, 3, 0.01, 5), lag: 0.07, port: true, blade: 0.9 },
  // Minigun: braced at the hip on its spade grip and carry handle.
  { aim: { at: [-0.205 * K, 0], on: [0.08, 0.12, -0.1], roll: 0, yaw: 0, pitch: 0.02 }, kick: kick(0, 0, 0, 0, 3), lag: 0.1, port: false, blade: 0.25 },
  // Launcher: the tube on the right shoulder.
  { aim: { at: [-0.1 * K, 0], on: [0.02, 0.47, -0.19], roll: 0, yaw: 0, pitch: 0 }, kick: kick(0.1, 10, 8, 0.02, 3), lag: 0.1, port: false, blade: 0.3 },
];
const AWM: Gun = { aim: { at: AWM_BUTT, on: [0.08, 0.32, -0.13], roll: 0, yaw: 0, pitch: 0.01 }, kick: kick(0.1, 22, 10, 0.025, 3.5, true), lag: 0.1, port: true, blade: 0.95 };
// How far a stocked gun moves out sideways a radian the torso is behind the aim (default).
const LAG_OUT = 0.1;
// The torso's blade behind weapon w (none but the guns').
export const bladeOf = (w: number, evo: number): number => (w <= 5 ? gunOf(w, evo).blade : 0);
const gunOf = (w: number, evo: number): Gun => (isAwm(w, evo) ? AWM : GUNS[w] ?? GUNS[0]);
// The heavier evolutions kick harder (the Hand Cannon, the Slug Gun).
const heavier = (w: number, evo: number) => ((w === PISTOL || w === SHOTGUN) && evo === 1 ? 1.5 : 1);

// Port arms (a sprint): a long gun across the chest, muzzle up past the left shoulder; the SMG
// the same, shorter. In the torso's space: the gun's origin, roll, heading, pitch.
const PORT: Record<number, [number, number, number, number, number, number]> = {
  [SHOTGUN]: [0.23, 0.28, -0.05, 0.5, -0.75, 1.3],
  3: [0.2, 0.28, -0.02, 0.5, -0.75, 1.3],
  [SMG]: [0.3, 0.22, -0.08, 0.4, -0.6, 0.65],
};
const PORT_AWM: [number, number, number, number, number, number] = [0.2, 0.28, -0.02, 0.5, -0.75, 1.3];

// The springs of one gun's recoil, each kicked on its velocity at the shot's own time:
// back along the bore, the muzzle's pitch and yaw, the chest's rock and the pelvis's push.
class Recoil {
  back = new Under(); pitch = new Under(); yaw = new Under(); chest = new Under(); pelvis = new Under();
  // The shots still pushing: each spends its velocities over PUSH s from its time (ms), so a
  // kick is a shove of a frame or two, not a jump in speed, and lands alike at any frame rate.
  push: { at: number; dv: number[] }[] = [];
  // From time t0 to t1 (ms): pieces of at most 1/240 s, each given its share of every push.
  step(k: Kick, t0: number, t1: number): void {
    const n = Math.ceil((t1 - t0) / (1000 / 240));
    if (n <= 0) return;
    const sp = [this.back, this.pitch, this.yaw, this.chest, this.pelvis], h = (t1 - t0) / n;
    for (let j = 0; j < n; j++) {
      const a = t0 + j * h, b = a + h;
      for (const p of this.push) for (let m = 0; m < 5; m++) {
        const o = Math.min(b, p.at + PUSH[m]) - Math.max(a, p.at);
        if (o > 0) sp[m].kick(p.dv[m] * o / PUSH[m]);
      }
      const dt = h / 1000;
      for (let m = 0; m < 5; m++) { const [fm, z] = sprOf(k, m); sp[m].step(0, k.f * fm, z, dt); }
    }
    this.push = this.push.filter((p) => p.at + PUSH_MAX > t1);
  }
  // A shot of size s at time at (ms); yaw y (-1..1). Each spring's speed is chosen so it peaks
  // at its kick: a spring kicked from rest peaks at peakOf(z) of v / omega.
  fire(k: Kick, s: number, y: number, at: number): void {
    const a = [k.back, k.pitch, 2 * D * y, k.chest, k.pelvis];
    this.push.push({ at, dv: a.map((x, m) => { const [fm, z] = sprOf(k, m); return x * s * 2 * Math.PI * k.f * fm / peakOf(z); }) });
  }
}
// How long a shot's shove lasts on each spring (ms): the gun at once, the body over a tenth of
// a second, so the head is not jerked back (the hair would whip up off it).
const PUSH = [45, 45, 45, 150, 150], PUSH_MAX = 150;
// Each recoil spring's frequency (times the gun's) and damping: back, pitch, yaw, chest, pelvis.
// The muzzle and the chest come back slower than the gun slides, so the kick reads for a
// quarter of a second: the shove, the muzzle up, the shoulders rocked back, the settle. A
// snapping gun's muzzle is back on the aim inside a tenth of a second.
const SPR: [number, number][] = [[1, 0.5], [0.6, 0.45], [0.6, 0.45], [0.35, 0.45], [0.4, 0.6]], SNAP: [number, number] = [1, 0.6];
const sprOf = (k: Kick, m: number): [number, number] => (m === 1 && k.snap ? SNAP : SPR[m]);
// The peak of a spring at damping z kicked from rest, as a share of v / omega.
function peakOf(z: number): number { const r = Math.sqrt(1 - z * z); return Math.exp(-z / r * Math.atan2(r, z)); }
// One survivor's guns: the raise, the shots' clock, a recoil for each hand, the aim's lag, the
// gun's sway on the body, the minigun's lean and the pump's last stroke.
export interface GunState {
  ready: Crit; next: number; t: number; n: number; burst: number; rec: [Recoil, Recoil]; shots: number; alt: boolean;
  aim: Crit; aimed: boolean; sway: [Under, Under, Under]; swayGoal: (number | undefined)[]; lean: Crit; blade: Crit; bladeGoal?: number; port: Crit; portGoal?: number; w: number; fired: boolean;
}
const gunState = (): GunState => ({
  ready: new Crit(), next: -1, t: -1, n: 0, burst: 0, rec: [new Recoil(), new Recoil()], shots: 0, alt: false,
  aim: new Crit(), aimed: false, sway: [new Under(), new Under(), new Under()], swayGoal: [], lean: new Crit(), blade: new Crit(), port: new Crit(), w: -1, fired: false,
});
// The interval between shots (ms) of weapon w at evo.
const interval = (w: number, evo: number) => 1000 / ((WEAPON_BASE[w]?.rate ?? 3) * (w <= 5 ? EVO_RATE[w * 4 + (evo & 3)] ?? 1 : 1));
// A shot's yaw: seeded, to the strong side three times in four.
const yawOf = (seed: number, n: number) => { const r = Math.sin(n * 12.9898 + seed * 78.233) * 43758.5453, u = r - Math.floor(r); return u < 0.75 ? -(0.4 + u * 0.8) : 0.4 + (u - 0.75) * 2.4; };

const ST = new WeakMap<object, GunState>();
const stateOf = (c: MoveCtx): GunState => { let s = ST.get(c.cue); if (!s) { s = gunState(); ST.set(c.cue, s); } return s; };

// The gun's pose aimed (Aim), in the aim's space, into f.
function aimPose(g: Gun, f: Frame, blade: number): void {
  const a = g.aim;
  f.q.setFromEuler(E.set(a.roll, a.yaw, a.pitch, 'XYZ'));
  V.set(a.at[0], a.at[1], 0).applyQuaternion(f.q);
  f.p.set(a.on[0], a.on[1], a.on[2]).applyAxisAngle(UP, blade).sub(V);
}
// A frame turned by q about the point o (both in the frame's parent's space).
function turnAbout(f: Frame, q: THREE.Quaternion, o: THREE.Vector3): void {
  f.p.sub(o).applyQuaternion(q).add(o); f.q.premultiply(q);
}

// The gun up at aim or carried low: up in about 0.1 s to fire, held 1.2 s after the last shot,
// then lowered over 0.4 s; halfway up to reload.
export const gunHold: Move<null> = {
  id: 'gunHold', prio: 10, channels: Ch.Weapon | Ch.Weapon2 | Ch.HandR | Ch.HandL,
  init: () => null,
  active: (_s, c) => !legendary(c) && c.in.weapon !== CROWBAR,
  prepare(_s, c) {
    const i = c.in, q = c.cue, s = stateOf(c);
    const held = i.firing || i.now - i.firedAt < 1200;
    const up = (held && !i.reloading) || (i.weapon === CROWBAR && i.art === Art.HomeRun) ? 1 : 0;
    const r = s.ready;
    if (!s.aimed) { r.x = up; r.v = 0; }
    r.step(up, up > r.x ? 0.08 : 0.1, i.dt);
    // The crowbar's readiness eases as it did (CROWBAR's timing).
    if (i.weapon === CROWBAR) { r.x = ease(q.ready, up, q.ready < up ? 14 : 2.6, i.dt); r.v = 0; }
    q.ready = clamp01(r.x);
    // The gun's heading on the aim, behind it by the gun's weight; never more than 6 degrees
    // off it while firing.
    const g = gunOf(i.weapon, i.evo), a = s.aim;
    // (A weapon switched in starts on the aim from its own hold: compose.ts eases the swap.)
    if (!s.aimed || i.fresh || i.switchAt === i.now) { a.x = i.aim; a.v = 0; s.aimed = true; }
    const tgt = a.x + wrapPi(i.aim - a.x);
    a.step(tgt, g.lag, i.dt);
    const lim = i.firing ? 6 * D : 0.6, off = a.x - tgt;
    if (Math.abs(off) > lim) { a.x -= off - Math.sign(off) * lim; }
  },
  update(_s, c, out) {
    // Aiming a long gun turns the off shoulder towards the target (the hold is turned back to
    // match); the head stays on the target, and over a shouldered gun leans to the stock.
    const q = c.cue, g = gunOf(c.in.weapon, c.in.evo);
    addRot(out.body.rot, J.Spine, 0, q.blade, 0);
    const cheek = g.port && c.in.weapon !== SMG ? q.rd * (1 - q.reload) : 0;
    addRot(out.body.rot, J.Head, -0.12 * cheek, -q.blade * 0.9, -0.1 * cheek);
  },
  weapon(_s, c, out) {
    const i = c.in, q = c.cue, s = stateOf(c), w = i.weapon, g = gunOf(w, i.evo), rl = q.reload, f = out.weapon.f;
    const sp = q.sprint * (1 - rl) * q.rest, dt = i.dt;
    // The gait's sway: the gun hangs back from the body's bob and stride on a spring (3 Hz,
    // z 0.6), more at a run, and swings over at a stop.
    const run = clamp01(q.walk + q.run), lat = Math.sin(q.ph) * (0.012 + 0.012 * q.run) * run, bob = q.bob;
    // Carried low, the arms hold it close: a seventh of the sway.
    const lo = 1 - 0.85 * q.rest;
    const sx = s.sway[0].step(0, 3, 0.6, dt), sy = (swayStep(s, 1, bob, dt) - bob) * lo, sz = (swayStep(s, 2, lat, dt) - lat) * lo;
    if (i.dual) {
      // One in each hand, held out apart; each kicks alone when it fires.
      const cr = carryOf(w, i.evo, true), c2 = w === SMG ? SMG_CARRY2 : CARRY2;
      dualPose(s, dualOf(w), 0, f, q.blade, -0.21, rl, sp, cr.at, cr.q, q.rest, sx, sy, sz);
      dualPose(s, dualOf(w), 1, out.weapon2.f, q.blade, 0.21, rl, sp, c2.at, c2.q, q.rest, sx, sy, sz);
      if (q.rest > 0.001) {
        const swing = Math.sin(q.ph) * q.walk * q.rest * 0.05;
        f.p.x += swing; out.weapon2.f.p.x -= swing;
      }
      return;
    }
    // Aimed: the pose, kicked (the reload's pose is RELOAD's, written after this).
    aimPose(g, f, q.blade);
    applyKick(s.rec[0], g, f, V2.set(g.aim.on[0], g.aim.on[1], g.aim.on[2]).applyAxisAngle(UP, q.blade), heavier(w, i.evo));
    // The minigun's chatter while it fires: a centimetre's shake.
    if (w === MINIGUN) {
      const t = i.now / 1000, on = s.lean.x / (4 * D);
      f.p.y += 0.004 * Math.sin(2 * Math.PI * 18 * t) * on; f.p.z += 0.004 * Math.sin(2 * Math.PI * 13 * t + 1) * on; f.p.x += 0.003 * noise1(t * 20, 3) * on;
    }
    // Into the torso's own space: turned back against its blade, and by the gun's lag off the
    // torso's aim about its point on the body.
    if (q.blade) { QB.setFromAxisAngle(UP, -q.blade); f.p.applyQuaternion(QB); f.q.premultiply(QB); }
    const lagA = (s.aim.x - q.aimS);
    // A stock in the shoulder turns little off the torso: past that the arms carry the gun out
    // along the swing and the stock leaves the shoulder sideways, never across the chest.
    const braced = g.port || w === MINIGUN, lim = braced ? 0.12 : 0.6, lw = wrapPi(lagA);
    const lagW = lim * Math.tanh(lw / lim) * q.rd;
    if (Math.abs(lagW) > 1e-5) turnAbout(f, QA.setFromAxisAngle(UP, -lagW), V.set(g.aim.on[0], g.aim.on[1], g.aim.on[2]));
    if (braced) { const ex = lw - lim * Math.tanh(lw / lim); f.p.z -= LAG_OUT * (Math.sqrt(ex * ex + 1e-4) - 0.01) * q.rd; }
    // Lowered: today's carry; at a sprint, a long gun at port arms.
    const C = carryOf(w, i.evo, false), swing = Math.sin(q.ph) * q.walk * q.rest;
    if (q.rest > 0.001) {
      V.copy(C.at); if (C.free) V.x += swing * 0.05;
      f.p.lerp(V, q.rest); f.q.slerp(C.q, q.rest);
    }
    // Port arms eased in and out on its own spring, from nothing when the gun is new in hand
    // (a swap at a run brings it in, not at once).
    const port = isAwm(w, i.evo) ? PORT_AWM : PORT[w], pg = port ? smoother(clamp01(sp)) : 0;
    if (s.w !== w) { s.w = w; s.port.x = 0; s.port.v = 0; s.portGoal = 0; }
    const pk = critLin(s.port, s.portGoal ?? pg, pg, 0.06, dt); s.portGoal = pg;
    if (port && pk > 0.001) {
      const k = clamp01(pk);
      V.set(port[0], port[1], port[2]); QC.setFromEuler(E.set(port[3], port[4], port[5], 'XYZ'));
      // At a run the muzzle rocks with the stride.
      QC.premultiply(QA.setFromEuler(E.set(Math.sin(q.ph) * 0.08, Math.sin(q.ph) * 0.06, Math.cos(2 * q.ph) * 0.03, 'XYZ')));
      // Turned about the hand on the grip, so the stock swings clear of the forearm.
      const gp = c.weapon.grips.main?.p;
      if (gp) {
        V2.copy(gp).applyQuaternion(f.q).add(f.p).lerp(V.add(V3.copy(gp).applyQuaternion(QC)), k);
        f.q.slerp(QC, k); f.p.copy(V2).sub(V3.copy(gp).applyQuaternion(f.q));
      } else { f.p.lerp(V, k); f.q.slerp(QC, k); }
    }
    f.p.x += sx; f.p.y += sy; f.p.z += sz;
  },
  hands(_s, c, out) {
    const i = c.in, q = c.cue, L = out.hand[1];
    if (i.dual) return;
    const C = carryOf(i.weapon, i.evo, false), swing = Math.sin(q.ph) * q.walk * q.rest;
    // The off hand, free while a one-handed gun is carried: hanging, swinging against the stride.
    if (C.free && q.rest > 0.001) {
      L.p.lerp(ds(V.set(0.07 - swing * 0.14, -0.02 + Math.abs(swing) * 0.03, c.h.dsh[1].z + 0.035)), q.rest);
      toward(L.a, 1, 0, 0, q.rest); L.w *= 1 - q.rest; L.shape = Cup;
    }
  },
};

// A spring toward a goal drawn straight from g0 to g1 through the frame, in pieces of at most
// 1/240 s, so 30 and 144 Hz agree.
function critLin(c: Crit, g0: number, g1: number, hl: number, dt: number): number {
  const n = Math.max(1, Math.ceil(dt * 240));
  for (let j = 1; j <= n; j++) c.step(g0 + (g1 - g0) * j / n, hl, dt / n);
  return c.x;
}
// Sway spring k toward a goal that moves through the frame: stepped in pieces of at most
// 1/240 s on the goal drawn straight from last frame's, so 30 and 144 Hz swing alike.
function swayStep(s: GunState, k: 1 | 2, goal: number, dt: number): number {
  const g0 = s.swayGoal[k] ?? goal, n = Math.max(1, Math.ceil(dt * 240)), sp = s.sway[k];
  for (let j = 1; j <= n; j++) sp.step(g0 + (goal - g0) * j / n, 3, 0.6, dt / n);
  s.swayGoal[k] = goal;
  return sp.x;
}
// A pair's gun k: aimed out apart, kicked alone; lowered into its carry.
function dualPose(s: GunState, dual: Gun, k: number, f: Frame, blade: number, z: number, rl: number, sp: number, at: THREE.Vector3, cq: THREE.Quaternion, rest: number, sx: number, sy: number, sz: number): void {
  f.q.setFromEuler(E.set(rl * 0.7 * (k ? -1 : 1), (k ? -1 : 1) * 0.06, -rl * 0.3, 'XYZ'));
  V.set(PISTOL_GRIP[0], PISTOL_GRIP[1], 0).applyQuaternion(f.q);
  f.p.set(0.45 - sp * 0.06, 0.41 - rl * 0.06, z).sub(V);
  applyKick(s.rec[k], dual, f, V2.set(0.45, 0.41, z), 1);
  if (blade) { QB.setFromAxisAngle(UP, -blade); f.p.applyQuaternion(QB); f.q.premultiply(QB); }
  if (rest > 0.001) { f.p.lerp(at, rest); f.q.slerp(cq, rest); }
  f.p.x += sx; f.p.y += sy; f.p.z += sz;
}
// A pistol of a pair kicks half again a single one's.
const DUAL: Gun = { ...GUNS[PISTOL], kick: kick(0.06, 15, 1.5, 0, 6) };
// An SMG of a pair: a light chatter, each kick small.
const DUAL_SMG: Gun = { ...GUNS[SMG], kick: kick(0.012, 3, 0.5, 0, 7) };
const dualOf = (w: number): Gun => (w === SMG ? DUAL_SMG : DUAL);

// The recoil on the aimed pose f: back along the bore, then the muzzle up and aside about the
// point o where the gun meets the body (the butt in the shoulder, the grip in the hands).
function applyKick(r: Recoil, g: Gun, f: Frame, o: THREE.Vector3, sc: number): void {
  const back = Math.min(r.back.x, (g.kick.back || 0.01) * 1.6 * sc), pitch = r.pitch.x, yaw = r.yaw.x;
  if (Math.abs(back) + Math.abs(pitch) + Math.abs(yaw) < 1e-6) return;
  V.set(-1, 0, 0).applyQuaternion(f.q);
  // A pistol held out flips about a point down the forearm, so the elbow takes some of it and
  // the wrist does not kink.
  if (g === GUNS[PISTOL] || g === DUAL) o.addScaledVector(V, 0.12);
  V.multiplyScalar(back);
  f.p.add(V); o.add(V);
  turnAbout(f, QA.setFromEuler(E.set(0, -yaw, pitch, 'XYZ')), o);
}

// After the taunt (its prepare runs before this one's update): how far up the gun reads to the
// legs and the torso, less while the taunt lowers it.
export const gunReady: Move<null> = {
  id: 'gunReady', prio: 10, channels: 0,
  init: () => null,
  active: () => false,
  prepare(_s, c) {
    const q = c.cue, r = q.ready;
    q.readyS = r * r * (3 - 2 * r) * (1 - q.tp.body);
    q.rd = legendary(c) ? 1 : q.readyS; q.rest = 1 - q.rd;
    // The torso turns its blade in a little behind the gun coming up, and lets it go as slowly.
    const s = stateOf(c), goal = legendary(c) ? 0 : bladeOf(c.in.weapon, c.in.evo) * q.rd;
    if (s.bladeGoal === undefined) { s.blade.x = goal; s.blade.v = 0; }
    q.blade = critLin(s.blade, s.bladeGoal ?? goal, goal, 0.07, c.in.dt); s.bladeGoal = goal;
  },
  update() {},
};

// One kick and flash per shot, at the weapon's own rate, each shot on its own time: a shotgun
// booms and pumps, an SMG chatters (each kick smaller past the sixth), the AWM slams back and
// up, the launcher shoves the shoulder; the minigun leans back into its own push and shakes.
// Dual pistols fire turn about. The crowbar's swing clock is kept as it was (CROWBAR's), at
// the swing's interval.
export const recoil: Move<null> = {
  id: 'recoil', prio: 15, channels: 0,
  init: () => null,
  active: () => true,
  prepare(_s, c) {
    const i = c.in, q = c.cue, w = i.weapon, now = i.now, s = stateOf(c);
    s.fired = false;
    q.kick = 0; q.shoulderKick = 0;
    // The crowbar: only its swing clock (CROWBAR's swings are timed from it; no kick), at the
    // host's interval (input.ts: the rate track and Berserk).
    if (w === CROWBAR) {
      if (!i.firing || legendary(c)) q.shotAt = -1e9;
      else if (now - q.shotAt >= (i.swingLen || interval(w, i.evo))) q.shotAt = now;
      return;
    }
    const g = i.dual ? dualOf(w) : gunOf(w, i.evo), k = g.kick, t0 = now - i.dt * 1000;
    if (s.t < 0 || i.fresh) s.t = t0;
    if (!i.firing || legendary(c) || !i.alive) { s.next = -1; s.burst = 0; }
    else if (s.next < 0) s.next = Math.max(t0, now - 1e-6);
    // Every shot due by now, on its own time.
    const iv = interval(w, i.evo), sc = heavier(w, i.evo);
    while (s.next >= 0 && s.next <= now) {
      const ts = s.next;
      const r = s.rec[i.dual && s.alt ? 1 : 0];
      for (const x of s.rec) x.step(k, s.t, ts);
      s.t = ts;
      // The SMG settles into its chatter past the sixth round; the minigun has no kick a shot.
      const n = s.burst++, cp = w === SMG && n >= 6 ? 0.4 : 1;
      if (w !== MINIGUN) r.fire(k, sc * cp, yawOf(i.seed, s.shots), ts);
      s.shots++;
      q.shotAt = ts; s.fired = true;
      if (i.dual) { q.alt = s.alt; s.alt = !s.alt; }
      s.next = ts + iv;
    }
    for (const x of s.rec) x.step(k, s.t, now);
    s.t = now;
    // The SMG's pile-up of kicks held to 3 cm.
    if (w === SMG) for (const x of s.rec) if (x.back.x > 0.03) { x.back.x = 0.03; x.back.v = Math.min(0, x.back.v); }
    s.lean.step(w === MINIGUN && i.firing ? 7 * D : 0, 0.12, i.dt);
  },
  update(_s, c, out) {
    const i = c.in, q = c.cue, w = i.weapon, s = stateOf(c);
    // The crowbar's body is CROWBAR's: no kick here.
    if (w === CROWBAR) { out.show.spin = 0; return; }
    // The body takes the kick: the chest rocks back, the pelvis is pushed back off the aim, the
    // head steadies against it; the minigun's lean.
    const ch = s.rec[0].chest.x + s.rec[1].chest.x + s.lean.x, pv = s.rec[0].pelvis.x + s.rec[1].pelvis.x, yaw = (s.rec[0].yaw.x - s.rec[1].yaw.x) * 0.3;
    if (Math.abs(ch) + Math.abs(pv) + Math.abs(yaw) + Math.abs(s.rec[0].pitch.x) > 1e-6) {
      addRot(out.add.rot!, J.Spine, 0, yaw, ch);
      // Behind a scope the head rides up a little with it.
      const lift = isAwm(w, i.evo) ? (s.rec[0].pitch.x + s.rec[1].pitch.x) * 0.3 : 0;
      addRot(out.add.rot!, J.Head, 0, -yaw, -ch * 0.6 + lift);
      out.add.pelvisP!.x -= Math.cos(i.aim) * pv; out.add.pelvisP!.z -= Math.sin(i.aim) * pv;
    }
    if (i.dual && s.fired) out.events.push({ kind: 'flash', which: q.alt ? 1 : 0 });
    if (!legendary(c)) out.show.flash = !isAwm(w, i.evo) && i.now - q.shotAt < (w === SHOTGUN ? 70 : 45);
    out.show.spin = i.dt * (i.firing ? 40 : 0);
  },
};
