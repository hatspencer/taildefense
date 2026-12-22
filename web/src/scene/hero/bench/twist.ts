// TWIST's bench scenes: the legs going one way and the aim another, as a survivor strafes, backs
// away and turns on what is near in a game. For every weapon:
//   twist-<w>        running at the base speed, the aim along +x, the heading off it by 0, 45, 90,
//                    135, 180, -135, -90 and -45 degrees, a second each (OFFS)
//   twist-<w>-fire   the same firing (a blade cutting)
//   twist-<w>-sweep  running along +x, the aim turned once round in 4 s, firing the second time
// and twist-pistol-walk, the first of them slowed to 2.5 m/s. test/twist.mts measures how the body
// holds together through them.
import * as P from '../../../protocol';
import type { BenchKit, SceneTag } from '../types';
import { type NamedScene, type Player, scene } from './script';

const D = Math.PI / 180;
export const OFFS = [0, 45, 90, 135, 180, -135, -90, -45];
export const TWIST_KITS: [string, BenchKit][] = [
  ['pistol', { weapon: 0 }], ['dual-pistols', { weapon: 0, owned: P.OWNED_DUAL }], ['shotgun', { weapon: 1 }],
  ['smg', { weapon: P.SMG }], ['dual-smgs', { weapon: P.SMG, owned: P.OWNED_DUAL_SMG }], ['rifle', { weapon: P.RIFLE }],
  ['awm', { weapon: P.RIFLE, evo: 1 }], ['minigun', { weapon: 4 }], ['launcher', { weapon: 5 }], ['crowbar', { weapon: P.CROWBAR }],
  ['katana', { weapon: P.KATANA }], ['dual-katanas', { weapon: P.KATANA, owned: P.OWNED_DUAL_KATANA }], ['greatsword', { weapon: P.GREAT }],
];
// Which leg of the path t falls in, and the place at t, at v m/s.
const legAt = (t: number) => Math.min(OFFS.length - 1, Math.floor(t));
function path(p: Player, t: number, v: number): void {
  p.flags |= P.PF_MOVING;
  for (let k = 0; k <= legAt(t); k++) {
    const u = Math.min(1, t - k), a = OFFS[k] * D;
    p.x += Math.cos(a) * v * u; p.y += Math.sin(a) * v * u;
  }
}
const attack = (p: Player, t: number, w: number): void => {
  p.flags |= P.PF_FIRING;
  if (w === P.KATANA || w === P.GREAT) p.swings = Math.floor(t / (w === P.GREAT ? 0.8 : 0.45)) & 255;
};
const at = (t: number) => `${OFFS[legAt(t)]}°`;
const T: SceneTag[] = ['report'];

export const scenes: NamedScene[] = TWIST_KITS.flatMap(([n, k]) => [
  { ...scene(`twist-${n}`, 'twist', k, OFFS.length, T, (p, t) => path(p, t, 6)), phaseAt: at },
  { ...scene(`twist-${n}-fire`, 'twist', k, OFFS.length, T, (p, t) => { path(p, t, 6); attack(p, t, k.weapon); }), phaseAt: at },
  scene(`twist-${n}-sweep`, 'twist', k, 8, T, (p, t) => { p.flags |= P.PF_MOVING; p.x += t * 6; p.aim = t * Math.PI / 2; if (t >= 4) attack(p, t, k.weapon); }),
]);
scenes.push({ ...scene('twist-pistol-walk', 'twist', { weapon: 0 }, OFFS.length, T, (p, t) => path(p, t, 2.5)), phaseAt: at });
