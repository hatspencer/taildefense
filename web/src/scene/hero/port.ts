// Helpers the port of today's motion shares (F2): the eases and blends heroes.ts used, kept
// exactly so the port looks as it did. A package that rewrites its motion on hero/math.ts
// stops importing them.
import * as THREE from 'three/webgpu';
import type { Cues, Frame, Layer, TauntPhase, V3 } from './types';

// A pose blend towards a goal at rate k per second (today's, frame-rate dependent).
export const ease = (v: number, goal: number, k: number, dt: number): number => v + (goal - v) * Math.min(1, dt * k);
export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const smooth = (u: number): number => { const x = clamp01(u); return x * x * (3 - 2 * x); };

// The build scale of the survivor being posed, and a point of its design space (the torso's,
// unscaled, as every pose is written) taken to where its rig is built.
let SN = new THREE.Vector3(1, 1, 1);
export const setScale = (s: V3): void => { SN = s; };
export const ds = (v: V3): V3 => v.multiply(SN);

// Turns axis a towards (x, y, z) by u, kept unit.
const TW = new THREE.Vector3();
export function toward(a: V3, x: number, y: number, z: number, u: number): void {
  if (u <= 0) return;
  a.lerp(TW.set(x, y, z).normalize(), Math.min(1, u)).normalize();
}

// Euler angles summed into a joint of the body goal or its additive.
export function addRot(o: Partial<Record<number, V3>>, j: number, x: number, y: number, z: number): void {
  const v = o[j] ?? (o[j] = new THREE.Vector3());
  v.x += x; v.y += y; v.z += z;
}

export const tauntPhase = (): TauntPhase => ({ e: 0, carry: 0, hand: 0, stow: 0, body: 0, rise: 0, antic: 0, thrust: 0, pump: 0, shake: 0, twist: 0, hipsTw: 0, pitch: 0, roll: 0, chin: 0 });

export const cues = (): Cues => ({
  walk: 0, run: 0, still: 0, ph: 0, sprint: 0, leap: 0, kneel: 0, legYaw: 0, dirSign: 1, amp: 0, bob: 0, breath: 0, shift: 0, glance: 0, regrip: 0, aimS: 0,
  down: 0, buckle: 0, flail: 0, wide: 0, flinch: 0, pop: 0, popY: 0,
  ready: 0, readyS: 0, rd: 0, rest: 1, blade: 0, kick: 0, shoulderKick: 0, alt: false, shotAt: -1e9, firedAt: -1e9,
  reload: 0, rlu: 0, jolt: 0, tp: tauntPhase(), taunt: 0, thr: 1, throwing: false, throwTw: 0,
  leg: null, su: -1, after: -1, artU: 0, sky: false, drawing: false, raised: false, chop: false, hr: -1, hs: -1, stance: 0, stanceWant: 0, low: 0, lunge: 0, hop: 0, land: 0,
  heave: 0, bow: 0, tw: 0, twH: 0, coil: 0, onSaya: 0, free: 0, lift: 0,
  sheath: [0, 0, 0, 0, 0, 0], sayaQ: new THREE.Quaternion(), mouth: new THREE.Vector3(), sax: new THREE.Vector3(),
});

const v3 = () => new THREE.Vector3();
const frame = () => ({ p: v3(), q: new THREE.Quaternion() });
const hand = () => ({ w: 1, p: v3(), a: v3(), shape: 3, prop: -1 });
const leg = () => ({ planted: false, fk: { thigh: v3(), shin: v3(), foot: 0 } });
export const layer = (): Layer => ({
  body: { pelvisP: v3(), rot: {}, lean: v3(), squash: 1 }, feet: [leg(), leg()],
  weapon: { space: 4, f: frame(), hands: ['main', 'support'] }, weapon2: { space: 4, f: frame(), hands: [null, 'main'] },
  hand: [hand(), hand()], add: { pelvisP: v3(), rot: {} }, events: [], prop: -1, root: { lift: 0, q: new THREE.Quaternion() },
  show: { weapon: true, flash: false, spin: 0 },
});
// Clears a layer for the next frame (the objects kept, nothing allocated).
export function clearLayer(o: Layer): void {
  const b = o.body; b.pelvisP.set(0, 0, 0); b.lean.set(0, 0, 0); b.squash = 1;
  for (const k in b.rot) b.rot[k as unknown as 0]!.set(0, 0, 0);
  for (const k in o.add.rot!) o.add.rot![k as unknown as 0]!.set(0, 0, 0);
  o.add.pelvisP!.set(0, 0, 0);
  for (const f of o.feet) { f.fk!.thigh.set(0, 0, 0); f.fk!.shin.set(0, 0, 0); f.fk!.foot = 0; }
  o.weapon.f.p.set(0, 0, 0); o.weapon.f.q.identity(); o.weapon2.f.p.set(0, 0, 0); o.weapon2.f.q.identity();
  for (const h of o.hand) { h.w = 1; h.shape = 3; h.prop = -1; }
  o.events.length = 0; o.prop = -1; o.root.lift = 0; o.root.q.identity(); o.show.weapon = true; o.show.flash = false; o.show.spin = 0;
}

// A weapon pose (position, Euler angles in order) into a frame, as today's code set the gun's
// position and rotation: guns turn XYZ, a blade YZX (heading, pitch, then roll about its length).
const PE = new THREE.Euler();
export function setFrame(f: Frame, x: number, y: number, z: number, rx: number, ry: number, rz: number, order: THREE.EulerOrder): void {
  f.p.set(x, y, z); f.q.setFromEuler(PE.set(rx, ry, rz, order));
}
export const weaponOrder = (blade: boolean): THREE.EulerOrder => (blade ? 'YZX' : 'XYZ');
