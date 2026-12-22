// The weapons' grips (build spec 2.2, WeaponRig): where each hand holds each weapon, in the
// weapon's own space, and the hand's shape there. F2 seeds them from today's holds (heroMoves
// HOLDS); GRIPGEO owns the values, GUNS and the blades' packages add grips of their own.
import { muzzleOf } from '../heroMoves';
import { bladeRig } from './grips/blades';
import { gunRig } from './grips/guns';
import type { GripFrame, WeaponRig } from './types';

const KATANA = 7, GREAT = 8;
const cache = new Map<number, WeaponRig>();

// The rig of weapon w at evolution evo (the tempered bit ignored), made once and kept.
export function rigOf(w: number, evo: number): WeaponRig {
  const key = w * 8 + (evo & 3);
  let r = cache.get(key);
  if (!r) {
    r = w === KATANA || w === GREAT ? bladeRig(w, evo & 3) : gunRig(w, evo & 3);
    r.muzzle.x = muzzleOf(w, evo & 3);
    cache.set(key, r);
  }
  return r;
}

// The axis a grip's fingers close round (its frame's x), into out.
export const gripAxis = (g: GripFrame, out: import('three/webgpu').Vector3): import('three/webgpu').Vector3 => out.set(1, 0, 0).applyQuaternion(g.q);
