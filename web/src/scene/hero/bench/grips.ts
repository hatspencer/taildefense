// GRIPGEO's bench scenes (build spec 3.11). Created by F2, owned by GRIPGEO: grips-<w> stands
// still with each weapon and pair, a gun raised by one shot and held at the aim, a blade or
// the crowbar at rest; look at them with &bones.
import * as P from '../../../protocol';
import type { BenchKit } from '../types';
import { type NamedScene, scene } from './script';

const NAMES = ['pistol', 'shotgun', 'smg', 'rifle', 'minigun', 'launcher', 'crowbar', 'katana', 'greatsword'];
const kits: [string, BenchKit][] = NAMES.map((n, w) => [n, { weapon: w }]);
kits.push(['awm', { weapon: P.RIFLE, evo: 1 }], ['dual-pistol', { weapon: 0, owned: P.OWNED_DUAL }],
  ['dual-smg', { weapon: P.SMG, owned: P.OWNED_DUAL_SMG }], ['katanas', { weapon: P.KATANA, owned: P.OWNED_DUAL_KATANA }]);

export const scenes: NamedScene[] = kits.map(([n, kit]) => scene(`grips-${n}`, 'grips', kit, 1.2, ['report'],
  (p, t) => { if (kit.weapon <= 5 && t < 0.05) p.flags |= P.PF_FIRING; }));
