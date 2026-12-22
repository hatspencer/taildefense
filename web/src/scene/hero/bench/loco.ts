// LOCO's bench scenes (build spec 3.1): standing (each archetype with a different weapon),
// starting, stopping, the run at its speeds, strafing, backpedalling, circling the aim, the aim
// flicked round mid-run, turning on the spot and a dash. Named loco-*, so `--scene loco-`
// plays them all. Owned by LOCO.
import * as P from '../../../protocol';
import type { BenchKit, SceneTag } from '../types';
import { BENCH_LOOK, type NamedScene, type Set, fire, phased, run, scene, sprint } from './script';

const PISTOL = 0, SHOTGUN = 1, MINIGUN = 4, LAUNCHER = 5;
// Tagged report until they meet every limit (the hands' wrists, the frame-rate agreement): measured, not failed.
const ST: SceneTag[] = ['steady', 'report'], TR: SceneTag[] = ['steady', 'transition', 'report'];
const k = (weapon: number, arch?: number, evo = 0): BenchKit => ({ weapon, evo, look: arch === undefined ? undefined : ((BENCH_LOOK & ~15) | arch) >>> 0 });
const rest: Set = () => {};
// Moving at speed m/s on heading dir (rad), from (10, 10); aim stays as the frame set it.
const go = (speed: number, dir: number): Set => (p, t) => { p.flags |= P.PF_MOVING; p.x = 10 + Math.cos(dir) * speed * t; p.y = 10 + Math.sin(dir) * speed * t; };
const both = (...s: Set[]): Set => (p, t) => { for (const f of s) f(p, t); };

// Each archetype stands with a different weapon in hand.
const ARCH_KIT = [PISTOL, SHOTGUN, P.SMG, P.RIFLE, MINIGUN, LAUNCHER, P.KATANA, P.GREAT, P.CROWBAR, P.RIFLE];

export const scenes: NamedScene[] = [
  scene('loco-idle', 'loco', k(P.RIFLE), 12, ST, rest),
  ...ARCH_KIT.map((w, a) => scene(`loco-idle-arch${a}`, 'loco', k(w, a, a === 9 ? 1 : 0), 8, ST, rest)),
  phased('loco-start', 'loco', k(P.RIFLE), TR, [
    { name: 'stand', secs: 1.5, set: rest },
    { name: 'run', secs: 2.5, set: run },
  ]),
  // The start judged on a ramp from 0 to 6 m/s over 0.15 s. The sim moves at full speed from
  // its first tick (orders.go, stride), so loco-start above keeps that jump, for the report.
  phased('loco-start-ramp', 'loco', k(P.RIFLE), TR, [
    { name: 'stand', secs: 1.5, set: rest },
    { name: 'run', secs: 2.5, set: (p, t) => { p.flags |= P.PF_MOVING; p.x = 10 + (t < 0.15 ? 6 * t * t / 0.3 : 6 * (t - 0.075)); } },
  ]),
  phased('loco-stop', 'loco', k(P.RIFLE), TR, [
    { name: 'run', secs: 2, set: run },
    { name: 'stop', secs: 3, set: (p) => { p.x = 10 + 2 * 6; } },
  ]),
  scene('loco-run', 'loco', k(P.RIFLE), 3, ST, run),
  // Slowed (a blow, a mire): half the base speed.
  scene('loco-run-slowed', 'loco', k(SHOTGUN), 3, ST, go(3, 0)),
  scene('loco-sprint', 'loco', k(P.RIFLE), 3, ST, sprint),
  // A pistol in one hand: the other arm free to swing.
  scene('loco-run-free', 'loco', k(PISTOL), 3, ST, run),
  // A walk, and a slow jog.
  scene('loco-walk', 'loco', k(P.RIFLE), 4, ST, go(1.5, 0)),
  scene('loco-jog', 'loco', k(P.RIFLE), 3, ST, go(3.5, 0)),
  // Strafing and backing away while firing at the aim (along +x).
  scene('loco-strafe-l', 'loco', k(P.SMG), 3, ST, both(go(6, Math.PI / 2), fire)),
  scene('loco-strafe-r', 'loco', k(P.SMG), 3, ST, both(go(6, -Math.PI / 2), fire)),
  // The same strafe holding fire: the legs, with no muzzle flash over them.
  scene('loco-strafe-l-hold', 'loco', k(P.SMG), 3, ST, go(6, Math.PI / 2)),
  scene('loco-backpedal', 'loco', k(P.RIFLE), 3, ST, both(go(6, Math.PI), fire)),
  // Round a point 4 m off at 6 m/s, aiming at it and firing.
  scene('loco-circle', 'loco', k(PISTOL), 4.2, ST, (p, t) => {
    const r = 4, a = t * 6 / r - Math.PI / 2;
    p.flags |= P.PF_MOVING | P.PF_FIRING; p.x = 10 + Math.cos(a) * r; p.y = 14 + Math.sin(a) * r; p.aim = Math.atan2(14 - p.y, 10 - p.x);
  }),
  // Running along +x, the aim flicked behind and back.
  scene('loco-flick180', 'loco', k(P.RIFLE), 3.5, TR, (p, t) => { run(p, t); p.aim = t > 1 && t < 2.2 ? Math.PI : 0; if (t > 1) p.flags |= P.PF_FIRING; }),
  // Standing, the aim turned a little (held), then far, then back past where it was.
  scene('loco-turn-in-place', 'loco', k(P.RIFLE), 7, TR, (p, t) => { p.aim = t < 1 ? 0 : t < 3 ? 0.5 : t < 5 ? 2.4 : -0.9; }),
  // Standing, the aim turned slowly once round, at rest and firing: the body over the feet.
  scene('loco-oc-idle-turn', 'loco', k(P.RIFLE, 7), 8, ST, (p, t) => { p.aim = t * 0.8; }),
  scene('loco-oc-aim-turn', 'loco', k(P.RIFLE, 7), 8, ST, (p, t) => { p.aim = t * 0.8; fire(p, t); }),
  // A run, a dash (several metres in a fifth of a second), the run again.
  phased('loco-dash', 'loco', k(P.RIFLE), TR, [
    { name: 'run', secs: 1, set: run },
    { name: 'dash', secs: 0.2, set: (p, t) => { p.flags |= P.PF_MOVING; p.x = 16 + t * 25; } },
    { name: 'run on', secs: 1.5, set: (p, t) => { p.flags |= P.PF_MOVING; p.x = 21 + t * 6; } },
  ]),
];
