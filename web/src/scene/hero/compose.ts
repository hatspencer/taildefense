// One survivor's frame through the moves (build spec 2.4): prepare, update, the body written,
// the weapons' goals, the weapons written and seated in the hands, the hands' targets, the arms
// solved and what dangles swung. Each channel's owner is the active move of highest prio; a
// change of the weapon's owner is inertialized, so a switch or a fall does not jump.
import * as THREE from 'three/webgpu';
import { Inertial, qLog } from './math';
import { ALL, HANDS, PREPARE, UPDATE, WEAPON } from './moves';
import { SWAP, SWAP_FIRE } from './moves/switch';
import { type DangleState, dangle } from './dangle';
import { type HoldState, seat, solve } from './hold';
import { clearLayer } from './port';
import { Ch, J, type Layer, type Move, type MoveCtx, type V3 } from './types';

// The pipeline's memory for one survivor: each move's state, this frame's layer, the owners and
// the weapon's inertialization.
export interface Pipe {
  st: unknown[]; on: boolean[]; out: Layer; owner: Map<number, string>;
  wOwner: string; wIn: [Inertial, Inertial]; wHl: number; wLast: THREE.Vector3; wLastQ: THREE.Quaternion; wVel: THREE.Vector3; wAng: THREE.Vector3; started: boolean;
  // A switch: when it began (ms, -1 none) and how long the old weapon is shown going (s).
  swAt: number; swLen: number;
}
export const pipe = (c: MoveCtx, out: Layer): Pipe => ({
  st: ALL.map((m) => m.init(c)), on: ALL.map(() => false), out, owner: new Map(),
  wOwner: '', wIn: [new Inertial(), new Inertial()], wHl: 0.08, wLast: new THREE.Vector3(), wLastQ: new THREE.Quaternion(), wVel: new THREE.Vector3(), wAng: new THREE.Vector3(), started: false,
  swAt: -1, swLen: 0,
});
// How long the old weapon stays in hand after a switch (moves/switch.ts).
export { SWAP, SWAP_FIRE };
// Whether the old weapon is still the one shown, this frame.
export const swapping = (p: Pipe, now: number): boolean => p.swAt >= 0 && now - p.swAt < p.swLen * 1000;
const CHANNELS = [Ch.Body, Ch.Feet, Ch.Weapon, Ch.Weapon2, Ch.HandR, Ch.HandL];
// Additive turns at most this far, per joint (rad).
const ADD_MAX: Record<number, number> = { [J.Pelvis]: 0.35, [J.Spine]: 0.5, [J.Chest]: 0.5, [J.Head]: 0.6 };
const AX = new THREE.Vector3(), V = new THREE.Vector3(), Q = new THREE.Quaternion(), DQ = new THREE.Quaternion(), R0 = new THREE.Vector3();

const at = (m: Move<unknown>) => ALL.indexOf(m);
function run(p: Pipe, list: Move<unknown>[], c: MoveCtx, phase: 'prepare' | 'update' | 'weapon' | 'hands', only: boolean): void {
  for (const m of list) {
    const k = at(m), f = m[phase] as ((s: unknown, c: MoveCtx, o: Layer) => void) | undefined;
    if (f && (!only || p.on[k])) f.call(m, p.st[k], c, p.out);
  }
}

export function compose(p: Pipe, c: MoveCtx, hold: HoldState, dangles: DangleState): Layer {
  const out = p.out, h = c.h, q = c.cue, i = c.in;
  clearLayer(out); out.weapon.hide = out.weapon2.hide = false;
  run(p, PREPARE, c, 'prepare', false);
  ALL.forEach((m, k) => { p.on[k] = m.active(p.st[k], c); });
  // Each channel's owner: the active move of highest prio that may own it.
  for (const ch of CHANNELS) {
    let best: Move<unknown> | null = null;
    ALL.forEach((m, k) => { if (p.on[k] && (m.channels & ch) && (!best || m.prio > best.prio)) best = m; });
    p.owner.set(ch, best ? (best as Move<unknown>).id : '');
  }
  run(p, UPDATE, c, 'update', true);
  writeBody(c, out);
  run(p, WEAPON, c, 'weapon', true);
  inertialize(p, c, out);
  addWeapon(out.weapon.f, out.add.weapon); addWeapon(out.weapon2.f, out.add.weapon2);
  out.add.weapon = out.add.weapon2 = undefined;
  writeWeapons(c, out);
  seat(h, q, out, hold);
  run(p, HANDS, c, 'hands', true);
  solve(h, q, out, hold, i.dt);
  dangle(h, dangles, i, q);
  return out;
}

const rot = (o: THREE.Object3D, b: V3 | undefined, a: V3 | undefined, max: number) => {
  R0.set(0, 0, 0);
  if (a) { R0.copy(a); const l = R0.length(); if (l > max) R0.multiplyScalar(max / l); }
  if (b) R0.add(b);
  o.rotation.set(R0.x, R0.y, R0.z);
};

// A move's additive kick on a weapon (a recoil, a pump's jolt), in the goal's space, on top of
// the frame after its easing, clamped like the joints' turns; written fresh each frame.
const ADD_P = 0.15, ADD_R = 0.6, AE = new THREE.Euler();
function addWeapon(f: { p: V3; q: THREE.Quaternion }, a: { p: V3; r: V3 } | undefined): void {
  if (!a) return;
  V.copy(a.p); if (V.length() > ADD_P) V.setLength(ADD_P);
  R0.copy(a.r); if (R0.length() > ADD_R) R0.setLength(ADD_R);
  f.p.add(V); f.q.multiply(Q.setFromEuler(AE.set(R0.x, R0.y, R0.z)));
}

// The body, the legs and Root, from the layer.
function writeBody(c: MoveCtx, out: Layer): void {
  const h = c.h, q = c.cue, i = c.in, b = out.body, add = out.add;
  h.group.position.set(i.pos.x, out.root.lift, i.pos.z); h.group.quaternion.copy(out.root.q);
  h.body.position.copy(b.pelvisP).add(add.pelvisP!);
  const lx = b.lean.x, lz = b.lean.z, la = Math.hypot(lx, lz);
  if (la > 1e-4) h.body.quaternion.setFromAxisAngle(AX.set(lz / la, 0, -lx / la), la); else h.body.quaternion.identity();
  h.body.scale.setScalar(b.squash);
  rot(h.hips, b.rot[J.Pelvis], add.rot![J.Pelvis], ADD_MAX[J.Pelvis]);
  // (about the waist it shares with the chest, not about the ground its space starts from: rolled
  // there, the pelvis slid out sideways from under the chest)
  V.set(0, c.rig.waist, 0); h.hips.position.copy(V).sub(V.applyEuler(h.hips.rotation));
  rot(h.torso, b.rot[J.Spine], add.rot![J.Spine], ADD_MAX[J.Spine]);
  rot(h.head, b.rot[J.Head], add.rot![J.Head], ADD_MAX[J.Head]);
  // The legs, splayed a little standing; the ankle keeps the sole level under the hips through
  // the stride, so the toe behind and the heel in front stay out of the ground. Kneeling, a leap,
  // flailing, Skyfall and down leave the foot in line with the shin.
  const splay = 0.085 * q.still * (1 - q.stance) + (i.alive ? 0 : 0.2);
  const fw = i.alive && !q.sky ? (1 - q.kneel) * (1 - q.leap) * (1 - q.flail) : 0;
  const legs = [h.legL, h.legR];
  for (let k = 0; k < 2; k++) {
    const g = out.feet[k].fk!, s = k ? -splay : splay, lg = legs[k];
    lg.upper.rotation.set(-s, 0, g.thigh.z); lg.lower.rotation.set(s, 0, g.shin.z);
    // (fk.foot: the boot's own roll, the heel strike and the toe-off; 30 degrees up, 60 down)
    lg.foot.rotation.set(0, 0, Math.max(-1.05, Math.min(0.52, -Math.min(1, Math.max(-1, g.thigh.z + g.shin.z)) * fw + g.foot)));
  }
}

// A change of the weapon's owner starts an offset from last frame's pose that decays to nothing.
// On a switch the new weapon starts on its own path (the switch's draw, from the side), with
// no offset: heroes.ts draws the old one in the gun hand for the first SWAP s, so the frame's
// jump is not seen. (Started where the old grip was and eased from there, a long gun drawn where
// a pistol was held went 7 to 13 cm into the body once shown.)
function inertialize(p: Pipe, c: MoveCtx, out: Layer): void {
  const f = out.weapon.f, o = p.owner.get(Ch.Weapon) ?? '', dt = c.in.dt, now = c.in.now;
  const sw = c.in.switchAt === now;
  if (p.started && sw) {
    p.swAt = now; p.swLen = c.in.firing ? SWAP_FIRE : SWAP;
    p.wIn[0].start(f.p, V.set(0, 0, 0), f.p, V); p.wIn[1].start(f.q, V, f.q, V);
  } else if (p.started && o !== p.wOwner && o && p.wOwner) {
    const m = ALL.find((x) => x.id === o);
    p.wHl = m?.halfLife ?? 0.08;
    p.wIn[0].start(p.wLast, p.wVel, f.p, V.set(0, 0, 0));
    p.wIn[1].start(p.wLastQ, p.wAng, f.q, V.set(0, 0, 0));
  }
  p.wOwner = o;
  if (p.wIn[0].active || p.wIn[1].active) {
    p.wIn[0].step(p.wHl, dt); p.wIn[1].step(p.wHl, dt);
    p.wIn[0].apply(f.p, f.p); p.wIn[1].apply(Q.copy(f.q), f.q);
  }
  if (p.swAt >= 0 && now - p.swAt >= p.swLen * 1000) p.swAt = -1;
  if (dt > 0 && p.started) {
    p.wVel.subVectors(f.p, p.wLast).divideScalar(dt);
    qLog(DQ.copy(f.q).multiply(Q.copy(p.wLastQ).invert()), p.wAng, true).divideScalar(dt);
  }
  p.wLast.copy(f.p); p.wLastQ.copy(f.q); p.started = true;
}

// The weapons where the layer puts them, the build scale applied, shown as the moves ask (a
// weapon put away inside its stow frame is hidden); the flash and the barrels.
function writeWeapons(c: MoveCtx, out: Layer): void {
  const h = c.h;
  h.gun.position.copy(out.weapon.f.p).multiply(h.S); h.gun.quaternion.copy(out.weapon.f.q); h.gun.updateMatrix();
  if (h.dual) { h.gun2.position.copy(out.weapon2.f.p).multiply(h.S); h.gun2.quaternion.copy(out.weapon2.f.q); h.gun2.updateMatrix(); }
  h.gun.visible = out.show.weapon && !out.weapon.hide;
  h.gun2.visible = h.dual && out.show.weapon && !out.weapon2.hide;
  for (const e of out.events) if (e.kind === 'flash') (e.which && h.dual ? h.gun2 : h.gun).add(h.flash);
  h.flash.visible = out.show.flash;
}
