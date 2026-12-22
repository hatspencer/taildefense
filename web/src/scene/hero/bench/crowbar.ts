// CROWBAR's bench scenes (build spec 3.6), owned by CROWBAR: the swings standing and on the
// move, Home Run plain and Bonebreaker's, and the carry. Named crowbar-*, so `--scene crowbar-`
// plays them all.
import * as P from '../../../protocol';
import type { BenchKit, SceneTag } from '../types';
import { type NamedScene, type Set, art, fire, phased, run, scene, walk } from './script';

// Tagged report: the swings' impacts and the arts' turns still pop past the fluid test's limits.
const TR: SceneTag[] = ['transition', 'report'], ST: SceneTag[] = ['steady', 'report'];
const bar: BenchKit = { weapon: P.CROWBAR }, breaker: BenchKit = { weapon: P.CROWBAR, evo: 1 };
const rest: Set = () => {};
const both = (...s: Set[]): Set => (p, t) => { for (const f of s) f(p, t); };

export const scenes: NamedScene[] = [
  // Standing, swinging on and on (the view times a swing at the crowbar's rate, 1.7 a second:
  // the pool's three swings twice over), then the bar lowered.
  phased('crowbar-swings', 'crowbar', bar, TR, [
    { name: 'rest', secs: 0.8, set: rest },
    { name: 'swings', secs: 3.6, set: fire },
    { name: 'rest again', secs: 1.4, set: rest },
  ]),
  // Swinging while walking in and running off, the aim swept across: the swings over a gait
  // and the cut into a run (Berserk's rate is the sim's; the page times every swing alike).
  phased('crowbar-berserk', 'crowbar', bar, TR, [
    { name: 'walk swinging', secs: 2.4, set: both(walk, fire, (p, t) => { p.aim = 0.5 * Math.sin(t * 1.3); }) },
    { name: 'run swinging', secs: 1.6, set: (p, t) => { p.flags |= P.PF_MOVING | P.PF_FIRING; p.x = 10 + 2.4 * 1.2 + t * 6; } },
    { name: 'run', secs: 1.2, set: (p, t) => { p.flags |= P.PF_MOVING; p.x = 10 + 2.4 * 1.2 + 1.6 * 6 + t * 6; } },
  ]),
  // Home Run from rest, then from swinging; Bonebreaker's the same, all the way round.
  phased('crowbar-homerun', 'crowbar', bar, TR, [
    { name: 'home run', secs: 2.2, set: art(P.Art.HomeRun, 0.5) },
    { name: 'swing into home run', secs: 2.6, set: (p, t) => { if (t < 1.0) fire(p, t); art(P.Art.HomeRun, 1.1)(p, t); } },
  ]),
  phased('crowbar-bonebreaker', 'crowbar', breaker, TR, [
    { name: 'bonebreaker', secs: 2.4, set: art(P.Art.HomeRun, 0.5) },
    { name: 'swing into bonebreaker', secs: 2.8, set: (p, t) => { if (t < 1.0) fire(p, t); art(P.Art.HomeRun, 1.1)(p, t); } },
  ]),
  // The carry: standing, walking, running.
  scene('crowbar-idle', 'crowbar', bar, 4, ST, rest),
  scene('crowbar-run', 'crowbar', bar, 3, ST, run),
];
