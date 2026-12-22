// The guns' and the crowbar's grips (build spec 3.11): where each hand closes on each weapon,
// its alternative holds, the parts that move, a forearm proxy and where it rides put away.
//
// Units: every value is in the weapon mesh's own space, which is the hero's units (metres times
// K, heroKit): the guns and the crowbar are written in metres here and scaled by K, as their
// models are (toScale); the AWM's held model is already in the hero's units (AWM_HELD).
//
// A frame's p is the middle of the channel the fist closes round (the handle's axis, which is
// where today's hand puts its palm's centre: heroHands palmOf); the surface the palm touches is
// p out along the frame's y by the section's hx. q: x the handle's axis toward the thumb and
// index finger, y from the palm to the wrist; the section's hx lies along y, hy along z.
import * as THREE from 'three/webgpu';
import { RIFLE, SMG } from '../../../protocol';
import { AWM_FORE, AWM_FORE_R, AWM_GRIP, AWM_GRIP_RAKE } from '../../awm';
import { CROWBAR_HANDS } from '../../heroBlades';
import { HANDLE, LAUNCHER_FORE, LAUNCHER_FORE_RAKE, LAUNCHER_PALM, LAUNCHER_RAKE, MINI_HANDLE, MINI_SPADE, LONG_PALM, LONG_RAKE, PISTOL_PALM, PISTOL_RAKE, SHOTGUN_PUMP, RIFLE_FORE, SMG_FORE_PALM, SMG_PALM, SMG_RAKE } from '../../heroGuns';
import { type Hold, holdOf, isAwm } from '../../heroMoves';
import { Cup, Grip, Open } from '../../heroHands';
import { K } from '../../heroKit';
import { type Capsule, type Frame, type FingerPose, type GripFrame, type GripName, Space, type WeaponRig } from '../types';

const X = new THREE.Vector3(1, 0, 0), PISTOL = 0, SHOTGUN = 1, MINIGUN = 4, LAUNCHER = 5;
// What today's hand meshes close to (heroHands shapes); HandRig.curlFor replaces it.
export const SHAPE_POSE: FingerPose = { curl: [0.8, 0.8, 0.8, 0.8, 0.8], spread: 0, thumb: 0 };
const WRAP: FingerPose = { curl: [0.85, 0.9, 0.9, 0.9, 0.9], spread: -0.2, thumb: 0 };
const TRIGGER: FingerPose = { curl: [0.85, 0.35, 0.9, 0.9, 0.9], spread: -0.2, thumb: 0 };
const CUPPED: FingerPose = { curl: [0.5, 0.6, 0.6, 0.6, 0.6], spread: -0.4, thumb: 1 };
const PINCH: FingerPose = { curl: [0.6, 0.55, 0.7, 0.85, 0.9], spread: 0, thumb: 2 };
const FLAT: FingerPose = { curl: [0.2, 0.15, 0.15, 0.15, 0.15], spread: -0.3, thumb: 1 };

type T3 = [number, number, number];
const v = (a: T3, s = K) => new THREE.Vector3(a[0] * s, a[1] * s, a[2] * s);

// The grip used by today's solver: p and the axis the fist closes round, the hand's mesh.
export function grip(p: T3, axis: T3, shape: number, slide?: [THREE.Vector3, THREE.Vector3]): GripFrame {
  return { p: new THREE.Vector3(...p), q: new THREE.Quaternion().setFromUnitVectors(X, new THREE.Vector3(...axis).normalize()), fingers: SHAPE_POSE, shape, slide };
}

// A whole frame, in metres (s = K) or in the mesh's units (s = 1): the palm's channel at p, the
// fingers closing round axis, the wrist toward wrist (made square to the axis), the hand's mesh,
// the fingers, the handle's section (half depth along y, half width, its corners' radius).
interface FrameSpec { p: T3; axis: T3; wrist: T3; shape: number; fingers?: FingerPose; section?: [number, number, number]; slide?: [T3, T3]; elbow?: T3; roll?: number }
function frame(f: FrameSpec, s = K): GripFrame {
  const x = new THREE.Vector3(...f.axis).normalize(), w = new THREE.Vector3(...f.wrist);
  const y = w.addScaledVector(x, -w.dot(x)).normalize(), z = new THREE.Vector3().crossVectors(x, y);
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  const g: GripFrame = { p: v(f.p, s), q, fingers: f.fingers ?? WRAP, shape: f.shape };
  if (f.section) g.section = { hx: f.section[0] * s, hy: f.section[1] * s, r: f.section[2] * s };
  if (f.slide) g.slide = [v(f.slide[0], s), v(f.slide[1], s)];
  if (f.elbow) g.elbow = new THREE.Vector3(...f.elbow).normalize();
  if (f.roll !== undefined) g.roll = f.roll;
  return g;
}
const at = (p: T3, s = K, rz = 0): Frame => ({ p: v(p, s), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, rz)) });
const cap = (a: T3, b: T3, r: number, s = K): Capsule => ({ a: v(a, s), b: v(b, s), r: r * s });
const up = (rz: number): T3 => [-Math.sin(rz), Math.cos(rz), 0];
const xy = (p: number[], z = 0): T3 => [p[0], p[1], z];

// A gun's own handles: section of the pistol and SMG grips and their fore grips.
const HS: [number, number, number] = [HANDLE[0], HANDLE[1], 0.005];

interface Spec {
  grips: Partial<Record<GripName, FrameSpec>>; s?: number;
  parts: Record<string, [T3, number]>; proxy: [T3, T3, number][];
  stow: [Space.Pelvis | Space.Chest, T3, T3];   // where, the point, Euler angles
  butt?: T3;
}

// The support hand's rail: from where it holds (the fore-end) back to the gun hand's grip, the
// line today's solver slides a hand short of the fore-end along (hold.ts).
const rail = (a: T3, b: T3): [T3, T3] => [a, b];

function spec(w: number, evo: number): Spec {
  if (isAwm(w, evo)) {
    // The AWM, in the hero's units (its held model, awm.ts AWM_HELD).
    const ax = up(AWM_GRIP_RAKE);
    return { s: 1, grips: {
      main: { p: xy(AWM_GRIP), axis: ax, wrist: [-1, -0.2, -0.2], shape: Grip, fingers: TRIGGER, section: [0.016 * K, 0.013 * K, 0.005 * K] },
      support: { p: xy(AWM_FORE), axis: [1, 0, 0], wrist: [-0.3, -1, 0.5], shape: Cup, fingers: CUPPED, section: [AWM_FORE_R, AWM_FORE_R, AWM_FORE_R * 0.4], slide: rail(xy(AWM_FORE), xy(AWM_GRIP)) },
      bolt: { p: [-0.04, 0.03, -0.075], axis: [0, 0, -1], wrist: [-1, -0.5, 0], shape: Grip, fingers: PINCH },
      magwell: { p: [0.07, -0.09, 0], axis: [1, 0, 0], wrist: [0, -1, 0.3], shape: Cup, fingers: CUPPED },
    }, parts: { mag: [[0.07, -0.07, 0], 0], bolt: [[-0.02, 0.03, 0], 0] },
    proxy: [[[-0.3, -0.03, 0], [0.62, 0.01, 0], 0.045]], stow: [Space.Chest, [-0.12, 0.12, 0], [0, 0, -2.3]], butt: [-0.42, -0.05, 0] };
  }
  switch (w) {
    case PISTOL: {
      const ax = up(PISTOL_RAKE), p = xy(PISTOL_PALM);
      return { grips: {
        main: { p, axis: ax, wrist: [-1, 0, 0], shape: Grip, fingers: TRIGGER, section: HS },
        // The off hand cupped round the gun hand's fingers, from the left and below.
        support: { p: [p[0] + 0.006, p[1] - 0.006, 0.016], axis: up(-0.25), wrist: [-0.6, -0.4, 0.7], shape: Cup, fingers: CUPPED, slide: rail([p[0] + 0.006, p[1] - 0.006, 0.016], p) },
        magwell: { p: [p[0] - 0.01, p[1] - 0.07, 0], axis: [1, 0, 0], wrist: [0, -1, 0.3], shape: Cup, fingers: PINCH },
        charge: { p: [-0.02, 0.005, 0], axis: [0, 1, 0], wrist: [-1, 0, 0.3], shape: Grip, fingers: PINCH },
      }, parts: { mag: [xy(PISTOL_PALM), PISTOL_RAKE], bolt: [[0.06, 0.005, 0], 0] },
      proxy: [[[-0.04, 0.0, 0], [0.11, 0.0, 0], 0.02]], stow: [Space.Pelvis, [0.0, -0.02, -0.17], [Math.PI / 2, 0, -1.5]] };
    }
    case SHOTGUN: {
      const ax = up(LONG_RAKE[0]);
      return { grips: {
        main: { p: xy(LONG_PALM[0]), axis: ax, wrist: [-1, -0.3, -0.5], shape: Grip, fingers: TRIGGER, section: HS },
        support: { p: xy(SHOTGUN_PUMP), axis: [1, 0, 0], wrist: [-0.4, -1, 0.5], shape: Cup, fingers: CUPPED, section: [0.032, 0.021, 0.008], slide: rail(xy(SHOTGUN_PUMP), xy(LONG_PALM[0])) },
        pump: { p: xy(SHOTGUN_PUMP), axis: [1, 0, 0], wrist: [-0.4, -1, 0.5], shape: Cup, fingers: CUPPED, section: [0.032, 0.021, 0.008] },
        feed: { p: [0.06, -0.05, 0], axis: [1, 0, 0], wrist: [0, -1, 0.4], shape: Cup, fingers: PINCH },
      }, parts: { pump: [xy(SHOTGUN_PUMP), 0] },
      proxy: [[[-0.38, -0.08, 0], [0.62, 0.0, 0], 0.03]], stow: [Space.Chest, [-0.12, 0.1, 0], [0, 0, -2.3]], butt: [-0.39, -0.087, 0] };
    }
    case SMG: {
      const ax = up(SMG_RAKE), p = xy(SMG_PALM), f = xy(SMG_FORE_PALM);
      return { grips: {
        main: { p, axis: ax, wrist: [-1, 0, 0], shape: Grip, fingers: TRIGGER, section: HS },
        support: { p: f, axis: [0, 1, 0], wrist: [-1, 0, 0.3], shape: Grip, fingers: WRAP, section: HS, slide: rail(f, p) },
        magwell: { p: [0.075, -0.13, 0], axis: [1, 0, 0], wrist: [0, -1, 0.3], shape: Cup, fingers: CUPPED },
        charge: { p: [-0.005, -0.008, 0.03], axis: [1, 0, 0], wrist: [-0.5, 0, 1], shape: Grip, fingers: PINCH },
      }, parts: { mag: [[0.07, -0.09, 0], 0.12], bolt: [[0.04, 0.002, 0], 0] },
      proxy: [[[-0.07, -0.01, 0], [0.31, 0.0, 0], 0.03]], stow: [Space.Chest, [-0.1, 0.0, 0.05], [0, 0, -1.9]] };
    }
    case RIFLE: {
      const ax = up(LONG_RAKE[1]);
      return { grips: {
        main: { p: xy(LONG_PALM[1]), axis: ax, wrist: [-1, -0.3, -0.5], shape: Grip, fingers: TRIGGER, section: HS },
        support: { p: xy(RIFLE_FORE), axis: [1, 0, 0], wrist: [-0.4, -1, 0.5], shape: Cup, fingers: CUPPED, section: [0.027, 0.021, 0.006], slide: rail(xy(RIFLE_FORE), xy(LONG_PALM[1])) },
        bolt: { p: [-0.037, -0.01, -0.055], axis: [0, 0, -1], wrist: [-1, -0.5, 0], shape: Grip, fingers: PINCH },
        magwell: { p: [0.06, -0.06, 0], axis: [1, 0, 0], wrist: [0, -1, 0.3], shape: Cup, fingers: PINCH },
      }, parts: { bolt: [[-0.084, 0.006, 0], 0] },
      proxy: [[[-0.44, -0.08, 0], [0.76, 0.0, 0], 0.028], [[-0.1, 0.058, 0], [0.23, 0.058, 0], 0.024]], stow: [Space.Chest, [-0.12, 0.12, 0], [0, 0, -2.3]], butt: [-0.44, -0.08, 0] };
    }
    case MINIGUN: {
      const [sx, sz] = MINI_SPADE, hp = xy(MINI_HANDLE);
      return { grips: {
        main: { p: [sx, 0, -sz], axis: [0, 1, 0], wrist: [-1, 0, 0], shape: Grip, fingers: WRAP, section: [0.015, 0.015, 0.005] },
        support: { p: hp, axis: [-1, 0, 0], wrist: [0, 1, 0.4], shape: Grip, fingers: WRAP, section: [0.0145, 0.0145, 0.004], slide: rail(hp, [sx, 0, -sz]) },
        feed: { p: [-0.04, -0.08, 0.11], axis: [1, 0, 0], wrist: [0, 1, 0.4], shape: Open, fingers: FLAT },
      }, parts: { cover: [[-0.04, -0.09, 0.11], 0] },
      proxy: [[[sx, 0, 0], [0.78, 0, 0], 0.08], [[-0.04, -0.17, 0.11], [-0.04, -0.17, 0.11], 0.1]], stow: [Space.Chest, [-0.15, 0.0, 0], [0, 0, -2.0]] };
    }
    case LAUNCHER: {
      const ax = up(LAUNCHER_RAKE), f = xy(LAUNCHER_FORE);
      return { grips: {
        main: { p: xy(LAUNCHER_PALM), axis: ax, wrist: [-1, -0.3, -0.3], shape: Grip, fingers: TRIGGER, section: HS },
        support: { p: f, axis: up(LAUNCHER_FORE_RAKE), wrist: [-1, 0, 0.4], shape: Grip, fingers: WRAP, section: HS, slide: rail(f, xy(LAUNCHER_PALM)) },
        breech: { p: [-0.27, -0.05, 0.03], axis: [0, 0, 1], wrist: [0, -1, 0], shape: Cup, fingers: CUPPED },
      }, parts: { cover: [[-0.29, 0, 0], 0] },
      proxy: [[[-0.29, 0, 0], [0.76, 0, 0], 0.07]], stow: [Space.Chest, [-0.14, 0.05, 0], [0, 0, -2.4]] };
    }
    default: {
      // The crowbar, both hands on the tape a hand's breadth apart, thumbs toward the head; the
      // off hand far enough back that the two fists do not overlap (moves/crowbar.ts reads it).
      const a = CROWBAR_HANDS[0], b = -0.07;
      return { grips: {
        main: { p: [a, 0, 0], axis: [1, 0, 0], wrist: [0, -1, 0], shape: Grip, fingers: WRAP, section: [0.0175, 0.0175, 0.008] },
        support: { p: [b, 0, 0], axis: [1, 0, 0], wrist: [0, -1, 0], shape: Grip, fingers: WRAP, section: [0.0175, 0.0175, 0.008], slide: rail([b, 0, 0], [b - 0.02, 0, 0]) },
      }, parts: {}, proxy: [[[-0.16, 0, 0], [0.6, 0, 0], 0.016]], stow: [Space.Pelvis, [-0.02, -0.05, -0.19], [0, 0, -1.4]] };
    }
  }
}

// A held gun's rig from its spec; hd is the hold the moves still place it by (heroMoves).
export function holdRig(w: number, evo: number, _hd: Hold): WeaponRig {
  const sp = spec(w, evo), s = sp.s ?? K, grips: Partial<Record<GripName, GripFrame>> = {};
  for (const [n, f] of Object.entries(sp.grips) as [GripName, FrameSpec][]) grips[n] = frame(f, s);
  const parts: Record<string, Frame> = {};
  for (const [n, [p, rz]] of Object.entries(sp.parts)) parts[n] = at(p, s, rz);
  const [space, sp3, rot] = sp.stow;
  return {
    kind: w, evo, grips, muzzle: new THREE.Vector3(), parts,
    butt: sp.butt ? v(sp.butt, s) : undefined,
    proxy: sp.proxy.map(([a, b, r]) => cap(a, b, r, s)),
    stow: { space, f: { p: v(sp3, K), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)) } },
  };
}
export const gunRig = (w: number, evo: number): WeaponRig => holdRig(w, evo, holdOf(w, evo));
