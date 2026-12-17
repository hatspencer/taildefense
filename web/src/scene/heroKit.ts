// The scale a survivor is built in, and the kit its body and its weapons are built with.
import * as THREE from 'three/webgpu';
import { Body } from './look';
import { type Part, box, cyl, part, sphere } from './util';

// A survivor is built in metres, a 1.8 m person standing on y = 0 and facing +x, then drawn at
// K of that inside a group scaled by GROUP: the scale every pose and hold below is written in.
// The joints, in metres: hip, knee, the waist the torso turns at, shoulder, elbow, the middle
// of the hand hanging, and the neck the head turns on.
export const GROUP = 1.15;
export const K = 1 / GROUP;
export const J_HIP = 0.93, J_KNEE = 0.48, J_WAIST = 1.0, J_SHOULDER = 1.455, J_ELBOW = 1.165, J_HAND = 0.9, J_NECK = 1.52;
export const WAIST = J_WAIST * K, HIP = J_HIP * K, THIGH = (J_HIP - J_KNEE) * K;
export const UPPER = (J_SHOULDER - J_ELBOW) * K, FORE = (J_ELBOW - J_HAND) * K;
// Half the distance between the hips and between the shoulders' pivots, by body.
export const legZ = (b: Body) => (b === Body.Fem ? 0.11 : 0.106);
export const armZ = (b: Body) => (b === Body.Masc ? 0.207 : b === Body.Fem ? 0.186 : 0.196);
// The head is drawn HEAD times its true size about the neck, as the picture draws its people:
// a little big, so a face and a hat read from the camera.
export const HEAD = 1.08;
export const hy = (y: number) => J_NECK + (y - J_NECK) * HEAD;
// Where the hair that swings (a ponytail, braids) hangs from: the back of the head.
export const TAIL = [-0.1 * HEAD * K, hy(1.74) * K];

// A box whose bottom is bx deep and bz wide and whose top is tx by tz, h tall, centred on its
// own middle; lean moves the top forward (+x). The survivors' bodies are stacks of these.
export function taper(bx: number, bz: number, tx: number, tz: number, h: number, lean = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const top = p.getY(i) > 0;
    p.setXYZ(i, p.getX(i) * (top ? tx : bx) + (top ? lean : 0), p.getY(i) * h, p.getZ(i) * (top ? tz : bz));
  }
  return g;
}

export const UP = new THREE.Vector3(0, 1, 0);

// Builds parts into one list at a time (to), in metres: a box, a tapered box standing on y0, a
// round limb standing on y0, a ball, and a strap or bar from one point to another.
export class Kit {
  to: Part[] = [];
  b(dx: number, dy: number, dz: number, col: number, x: number, y: number, z = 0, rx = 0, ry = 0, rz = 0): void {
    this.to.push(part(box(dx, dy, dz), col, x, y, z, rx, ry, rz));
  }
  t(bx: number, bz: number, tx: number, tz: number, h: number, col: number, x: number, y0: number, z = 0, lean = 0): void {
    this.to.push(part(taper(bx, bz, tx, tz, h, lean), col, x, y0 + h / 2, z));
  }
  c(rb: number, rt: number, h: number, col: number, x: number, y0: number, z = 0, seg = 6): void {
    this.to.push(part(cyl(rt, rb, h, seg), col, x, y0 + h / 2, z));
  }
  ball(r: number, col: number, x: number, y: number, z = 0, sy = 1): void {
    this.to.push(part(sphere(r, 6, 4), col, x, y, z, 0, 0, 0, 1, sy, 1));
  }
  // A bar from a to b, dx thick across it and dz wide, its width kept along z where it can be.
  seg(a: [number, number, number], b: [number, number, number], dx: number, dz: number, col: number): void {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    const g = box(dx, len, dz);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
    g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    this.to.push({ geo: g, color: col });
  }
  // A round rod along x, from x0 to x1 at (y, z).
  rod(r0: number, r1: number, x0: number, x1: number, col: number, y = 0, z = 0, seg = 6): void {
    this.to.push(part(cyl(r1, r0, x1 - x0, seg), col, (x0 + x1) / 2, y, z, 0, 0, -Math.PI / 2));
  }
}

// Every part to the scale the hero is drawn in.
export const toScale = (ps: Part[]): Part[] => { for (const p of ps) p.geo.scale(K, K, K); return ps; };

// A weapon's parts: what stands still, what spins, and what is drawn lit.
export interface GunParts { body: Part[]; spin: Part[]; glow: Part[] }
