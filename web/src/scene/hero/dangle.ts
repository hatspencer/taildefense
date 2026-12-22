// What hangs off a survivor and swings behind its motion (build spec 2.4, Dangle): each hung
// thing is a damped spring (math.ts Under, an exact step, so 30 and 144 Hz agree) driven by
// the acceleration of the point it hangs from: the root's (HeroInput.acc, the world) plus its
// parent's inside the figure (a bob, a lunge, a fall), measured each frame. A constant
// acceleration leans it to a rest of its own; a change swings it, and it settles inside half a
// second (each spring's z * 2 pi f at least 6 per second). The tail and the pack are two such;
// hang() adds any other (Figure.dangle, when the figure lists them).
import * as THREE from 'three/webgpu';
import { Under } from './math';
import type { Cues, Dangle, HeroInput, HeroParts, V3 } from './types';

// One hung thing: obj turns (swing, about its x and z) or moves (bounce, along its parent's
// y and x); its rest pose; the springs; the pivot's last place and speed in the hero's space.
interface Hung {
  obj: THREE.Object3D; kind: 'swing' | 'bounce'; f: number; z: number; limit: number; gravity: number;
  restQ: THREE.Quaternion; restP: THREE.Vector3; a: Under; b: Under;
  last: THREE.Vector3; vel: THREE.Vector3; acc: THREE.Vector3; started: boolean;
}
export interface DangleState { tail: Hung | null; pack: Hung | null; more: Hung[] }
export const dangleState = (): DangleState => ({ tail: null, pack: null, more: [] });

const hung = (obj: THREE.Object3D, kind: 'swing' | 'bounce', f: number, z: number, limit: number, gravity: number): Hung => ({
  obj, kind, f, z, limit, gravity, restQ: obj.quaternion.clone(), restP: obj.position.clone(), a: new Under(), b: new Under(),
  last: new THREE.Vector3(), vel: new THREE.Vector3(), acc: new THREE.Vector3(), started: false,
});
// A dangle of the figure's list on the group obj that holds its parts (pivot at its origin).
export function hang(s: DangleState, d: Dangle, obj: THREE.Object3D): void {
  s.more.push(hung(obj, d.kind, d.f, d.z, d.limit, d.gravity));
}

// Gravity in the hero's space (rig units a second squared), and the tail's and the pack's
// springs: their frequency (Hz) and damping, how far they may go (rad, rig units).
const G = 9.8;
const TAIL = { f: 2.2, z: 0.45, limit: 0.7 }, PACK = { f: 3.5, z: 0.3, limit: 0.04 };
// The most acceleration a hung thing answers to (rig units a second squared): a fall, a throw
// or a teleport's first frames swing it no further than a hard start does.
const A_MAX = 7;
// Down, what hangs barely answers the body's tumbling: the cloth lies still (by 0.1 at most).
const calm = (a: V3, k: number): V3 => { const l = a.length(); if (l > A_MAX) a.multiplyScalar(A_MAX / l); return a.multiplyScalar(k); };

const P = new THREE.Vector3(), A = new THREE.Vector3(), V = new THREE.Vector3(), QI = new THREE.Quaternion(), QP = new THREE.Quaternion();
const E = new THREE.Euler(), QE = new THREE.Quaternion();

// The acceleration of x's pivot this frame in its parent's space: the root's, turned out of
// the world, and its parent's inside the figure, from the pivot's last two places.
function accel(x: Hung, h: HeroParts, i: HeroInput, dt: number): V3 {
  P.copy(x.obj.position); QP.identity();
  for (let p = x.obj.parent; p && p !== h.group; p = p.parent) { p.updateMatrix(); P.applyMatrix4(p.matrix); QP.premultiply(p.quaternion); }
  if (!x.started || i.fresh || dt <= 0) { x.last.copy(P); x.vel.set(0, 0, 0); x.acc.set(0, 0, 0); x.started = true; }
  else {
    V.subVectors(P, x.last).multiplyScalar(1 / dt);
    x.acc.subVectors(V, x.vel).multiplyScalar(1 / dt);
    x.vel.copy(V); x.last.copy(P);
  }
  A.copy(i.acc).applyQuaternion(QI.copy(h.group.quaternion).invert()).add(x.acc);
  return A.applyQuaternion(QP.invert());
}

// A swing: leaned off its rest by the acceleration as a pendulum is (its tip lags the way the
// pivot speeds up, a over gravity; +z turns the tip to +x, +x turns it to -z), plus the
// lean the caller gives (lx, lz rad); a kick swings it.
function swing(x: Hung, a: V3, lx: number, lz: number, dt: number): void {
  const g = G * x.gravity, lim = x.limit;
  const gz = Math.max(-lim, Math.min(lim, Math.atan2(-a.x, g) + lz)), gx = Math.max(-lim, Math.min(lim, Math.atan2(a.z, g) + lx));
  const rz = x.a.step(gz, x.f, x.z, dt), rx = x.b.step(gx, x.f, x.z, dt);
  x.obj.quaternion.copy(x.restQ).multiply(QE.setFromEuler(E.set(Math.max(-lim, Math.min(lim, rx)), 0, Math.max(-lim, Math.min(lim, rz)))));
}
// A bounce: moved off its rest against the acceleration (a over the spring's stiffness).
function bounce(x: Hung, a: V3, dt: number): void {
  const w2 = (2 * Math.PI * x.f) ** 2, lim = x.limit;
  const gy = Math.max(-lim, Math.min(lim, -a.y / w2)), gx = Math.max(-lim, Math.min(lim, -a.x / w2));
  const y = x.a.step(gy, x.f, x.z, dt), xx = x.b.step(gx, x.f, x.z, dt);
  x.obj.position.set(x.restP.x + Math.max(-lim, Math.min(lim, xx)), x.restP.y + Math.max(-lim, Math.min(lim, y)), x.restP.z);
}

export function dangle(h: HeroParts, s: DangleState, i: HeroInput, q: Cues): void {
  const dt = i.dt, k = 1 - 0.9 * Math.min(1, q.down);
  if (h.tail) {
    const t = s.tail ?? (s.tail = hung(h.tail, 'swing', TAIL.f, TAIL.z, TAIL.limit, 1));
    if (i.hurt && i.alive) t.a.kick(-4);
    // Swung up behind by speed (the air), ducked by a flinch; the stride's sway and every
    // start, stop and turn swing it by the acceleration.
    const up = -0.35 * Math.min(i.speed, 5) / 5 - q.flinch * 0.4;
    swing(t, calm(accel(t, h, i, dt), k), 0, up * k, dt);
  }
  const p = s.pack ?? (s.pack = hung(h.pack, 'bounce', PACK.f, PACK.z, PACK.limit, 1));
  bounce(p, calm(accel(p, h, i, dt), k), dt);
  for (const x of s.more) {
    const a = calm(accel(x, h, i, dt), k);
    if (x.kind === 'swing') swing(x, a, 0, 0, dt); else bounce(x, a, dt);
  }
}
