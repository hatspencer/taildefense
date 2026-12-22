// F2's port scenes: today's motion on the new pipeline, the reference every package's strips
// and tests start from (build spec 2.6, 3). Tagged 'report' until the packages make them pass.
// The strips before and after the port were shot from these. F2's, frozen.
import * as P from '../../../protocol';
import type { BenchKit, SceneTag } from '../types';
import { type NamedScene, type Set, art, fire, phased, run, scene, sprint, swings, taunt, walk } from './script';

// Weapons by index (protocol.ts names only some).
const PISTOL = 0, SHOTGUN = 1, MINIGUN = 4, LAUNCHER = 5;
const R: SceneTag[] = ['report'], RS: SceneTag[] = ['report', 'steady'];
const k = (weapon: number, evo = 0, owned = 0): BenchKit => ({ weapon, evo, owned });
const rest: Set = () => {};
// Firing from `from` to `to` seconds.
const burst = (from: number, to: number): Set => (p, t) => { if (t >= from && t < to) p.flags |= P.PF_FIRING; };
// A reload on the page's own clock (the host's fraction left at 0).
const reload: Set = (p) => { p.flags |= P.PF_RELOADING; };

export const scenes: NamedScene[] = [
  scene('port-rifle-walk', 'port', k(P.RIFLE), 3, RS, walk),
  scene('port-rifle-run', 'port', k(P.RIFLE), 3, RS, run),
  scene('port-rifle-sprint', 'port', k(P.RIFLE), 3, RS, sprint),
  scene('port-rifle-aim', 'port', k(P.RIFLE), 2, RS, fire),
  scene('port-pistol-fire', 'port', k(PISTOL), 3, R, burst(0.5, 2.5)),
  scene('port-shotgun-fire', 'port', k(SHOTGUN), 3, R, burst(0.5, 2.5)),
  scene('port-smg-fire', 'port', k(P.SMG), 3, R, burst(0.5, 2.5)),
  scene('port-minigun-fire', 'port', k(MINIGUN), 3, R, burst(0.5, 2.5)),
  scene('port-launcher-fire', 'port', k(LAUNCHER), 3, R, burst(0.5, 2.5)),
  scene('port-awm-fire', 'port', k(P.RIFLE, 1), 3, R, burst(0.5, 2.5)),
  scene('port-dual-pistol', 'port', k(PISTOL, 0, P.OWNED_DUAL), 3, R, burst(0.5, 2.5)),
  scene('port-dual-smg', 'port', k(P.SMG, 0, P.OWNED_DUAL_SMG), 3, R, burst(0.5, 2.5)),
  scene('port-shotgun-reload', 'port', k(SHOTGUN), 3.6, R, reload),
  scene('port-rifle-reload', 'port', k(P.RIFLE), 4, R, reload),
  scene('port-launcher-reload', 'port', k(LAUNCHER), 2.6, R, reload),
  scene('port-katana-combo', 'port', k(P.KATANA), 3, R, swings(0.385)),
  scene('port-katanas-combo', 'port', k(P.KATANA, 0, P.OWNED_DUAL_KATANA), 3, R, swings(0.385)),
  scene('port-great-combo', 'port', k(P.GREAT), 4.7, R, swings(1.176)),
  scene('port-crowbar-combo', 'port', k(P.CROWBAR), 3, R, fire),
  scene('port-katana-flash', 'port', k(P.KATANA), 2.5, R, art(P.Art.Flash)),
  scene('port-katana-run', 'port', k(P.KATANA), 3, RS, run),
  scene('port-great-skyfall', 'port', k(P.GREAT), 2.5, R, art(P.Art.Skyfall)),
  phased('port-great-worldsplitter', 'port', k(P.GREAT, 0, P.OWNED_TEMPERED | P.OWNED_BREAKER), R, [
    { name: 'worldsplitter', secs: 3, set: (p, t) => { const go = t - 0.5, d = P.ART_TIME[P.Art.Split]; p.swings = go >= d ? 1 : 0; if (go >= 0 && go < d) { p.art = P.Art.Split; p.artFrac = go / d; } } }]),
  scene('port-crowbar-homerun', 'port', k(P.CROWBAR), 2.5, R, art(P.Art.HomeRun)),
  scene('port-bonebreaker', 'port', k(P.CROWBAR, 1), 2.5, R, art(P.Art.HomeRun)),
  scene('port-taunt', 'port', k(P.RIFLE), 3, R, (p, t) => taunt(p, t - 0.3)),
  scene('port-taunt-katana', 'port', k(P.KATANA), 3, R, (p, t) => taunt(p, t - 0.3)),
  scene('port-taunt-dual-pistol', 'port', k(PISTOL, 0, P.OWNED_DUAL), 3, R, (p, t) => taunt(p, t - 0.3)),
  scene('port-throw', 'port', k(P.RIFLE), 1.5, R, (p, t) => { p.abCool[1] = t > 0.3 ? 8 - t : 0; }),
  phased('port-down', 'port', k(P.RIFLE), R, [
    { name: 'rest', secs: 0.5, set: rest }, { name: 'down', secs: 2.5, set: (p) => { p.flags = P.PF_CONNECTED; } }, { name: 'back up', secs: 1.5, set: rest }]),
  scene('port-revive', 'port', k(P.RIFLE), 2, R, (p) => { p.order = P.Order.Revive; p.channel = 0.5; }),
  scene('port-loot', 'port', k(P.SMG), 2, R, (p) => { p.order = P.Order.Loot; p.channel = 0.5; }),
  phased('port-held-thrown', 'port', k(SHOTGUN), R, [
    { name: 'held', secs: 1, set: (p) => { p.held = true; p.stunned = true; } },
    { name: 'thrown', secs: P.THROW_FLIGHT, set: (p, t) => { p.airborne = true; p.stunned = true; p.x = 10 - t / P.THROW_FLIGHT * 3; } },
    { name: 'stunned', secs: 1, set: (p) => { p.stunned = true; p.x = 7; } }]),
  // The lab's first pose: round a circle 1.3 m across at 0.9 rad/s, firing four seconds in eight.
  scene('port-circle', 'port', k(P.SMG), 8, R, (p, t) => {
    const a = t * 0.9; p.x = 10 + Math.cos(a) * 1.3; p.y = 10 + Math.sin(a) * 1.3; p.aim = Math.PI / 2;
    p.flags |= P.PF_MOVING | (t % 8 < 4 ? P.PF_FIRING : 0);
  }),
];
