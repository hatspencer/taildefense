// The legendaries' grips (build spec 3.11): both hands on the hilt, the off hand at the saya's
// mouth (Flash Draw) or on the pommel, the parts that move, a forearm proxy, where it rides.
//
// Units: the weapon mesh's own space, which for the legendaries is the hero's units as written
// (their literals are not scaled by K, heroBlades bladeParts), so nothing here is scaled.
import * as THREE from 'three/webgpu';
import { GREAT_HANDS, GREAT_HILT, KATANA_HANDS, KATANA_HILT } from '../../heroBlades';
import { Grip, Wide } from '../../heroHands';
import { type FingerPose, type GripFrame, type GripName, Space, type WeaponRig } from '../types';

const KATANA = 7;
const WRAP: FingerPose = { curl: [0.85, 0.9, 0.9, 0.9, 0.9], spread: -0.2, thumb: 0 };
type T3 = [number, number, number];
const V = (a: T3) => new THREE.Vector3(...a);

// A hand round the hilt at x, thumb toward the blade (the frame's x along +x), the wrist below.
function hilt(x: number, shape: number, sec: number[], slide?: [number, number]): GripFrame {
  const g: GripFrame = { p: V([x, 0, 0]), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, 0, 0)), fingers: WRAP, shape, section: { hx: sec[0], hy: sec[1], r: sec[1] * 0.6 } };
  if (slide) g.slide = [V([slide[0], 0, 0]), V([slide[1], 0, 0])];
  return g;
}

export const bladeRig = (w: number, evo: number): WeaponRig => {
  const k = w === KATANA, [a, b] = k ? KATANA_HANDS : GREAT_HANDS, sec = k ? KATANA_HILT : GREAT_HILT, shape = k ? Grip : Wide;
  // The off hand's rail is short: from its place back toward the cap, never onto the gun hand.
  const grips: Partial<Record<GripName, GripFrame>> = {
    main: hilt(a, shape, sec),
    support: hilt(b, shape, sec, [b, b + 0.03]),
    pommel: hilt(k ? -0.33 : -0.279, Grip, [0.016, 0.016]),
  };
  if (k) grips.saya = hilt(0.13, Grip, [0.02, 0.013]);
  const tip = new THREE.Vector3(k ? 1.25 : 1.3, k ? 0.13 : 0, 0);
  return {
    kind: w, evo, grips, muzzle: tip.clone(), tip,
    parts: {}, proxy: [{ a: V([k ? -0.345 : -0.309, 0, 0]), b: tip.clone(), r: k ? 0.018 : 0.03 }],
    stow: { space: Space.Pelvis, f: { p: V([0.0, -0.02, 0.16]), q: new THREE.Quaternion() } },
  };
};
