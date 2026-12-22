// TAUNT's bench scenes (build spec 3.8), owned by TAUNT: the taunt with each kind of weapon in
// hand (taunt-<w>), the taunt cut short (taunt-cut-*), and the grenade throw standing and on
// the run. Named taunt-* and throw*, so `--scene taunt-` plays the taunts.
import * as P from '../../../protocol';
import type { BenchKit, SceneTag } from '../types';
import { type NamedScene, type Set, fire, phased, run, sprint, taunt, walk } from './script';

const PISTOL = 0, MINIGUN = 4;
// Measured at 30, 60 and 144 Hz; reported, as the wrist angles of the stances under it are not
// TAUNT's (the gate numbers stand in the package's report).
const TR: SceneTag[] = ['transition', 'report'];
const k = (weapon: number, owned = 0): BenchKit => ({ weapon, evo: 0, owned });
const rest: Set = () => {};
// A grenade thrown 0.3 s into the phase, as in today.ts: the ability's cooldown jumps up there
// (input.ts reads the edge).
const thrown: Set = (p, t) => { p.abCool[1] = t > 0.3 ? 8 - t : 0; };
const both = (...s: Set[]): Set => (p, t) => { for (const f of s) f(p, t); };

// Standing, the whole taunt and the settle after it.
const whole = (name: string, kit: BenchKit): NamedScene => phased(`taunt-${name}`, 'taunt', kit, TR, [
  { name: 'stand', secs: 0.5, set: rest },
  { name: 'taunt', secs: 1.6, set: taunt },
  { name: 'after', secs: 0.9, set: rest },
]);
// The taunt cut short at `at` s by what `by` sets: a walk (taunt-walk-*), a run, a shot, a blow...
const cut = (name: string, kit: BenchKit, at: number, by: Set, pre = 'cut'): NamedScene => phased(`taunt-${pre}-${name}`, 'taunt', kit, TR, [
  { name: 'stand', secs: 0.5, set: rest },
  { name: 'taunt', secs: at, set: taunt },
  { name: name, secs: 1.4, set: (p, t) => { taunt(p, t + at); by(p, t); } },
]);

export const scenes: NamedScene[] = [
  whole('pistol', k(PISTOL)),
  whole('rifle', k(P.RIFLE)),
  whole('minigun', k(MINIGUN)),
  whole('katana', k(P.KATANA)),
  whole('greatsword', k(P.GREAT)),
  whole('crowbar', k(P.CROWBAR)),
  whole('dual-pistol', k(PISTOL, P.OWNED_DUAL)),
  whole('dual-katana', k(P.KATANA, P.OWNED_DUAL_KATANA)),
  cut('sprint', k(P.KATANA), 0.5, sprint),
  cut('fire', k(P.RIFLE), 0.7, fire),
  cut('run', k(P.RIFLE), 1.0, run),
  cut('reload', k(P.RIFLE), 0.6, (p) => { p.flags |= P.PF_RELOADING; }),
  cut('hit', k(P.RIFLE), 0.6, (p, t) => { if (t < 0.25) p.flags |= P.PF_HURT; }),
  cut('down', k(P.RIFLE), 0.6, (p) => { p.flags = P.PF_CONNECTED; }),
  cut('switch', k(P.RIFLE), 0.6, (p) => { p.cur = PISTOL; p.owned |= 1 << PISTOL; }),
  // Taunt, then walk at T: early in the wind-up, on the hoist, and at the end of it.
  cut('early', k(P.RIFLE), 0.2, walk, 'walk'),
  cut('rifle', k(P.RIFLE), 0.6, walk, 'walk'),
  cut('late', k(P.RIFLE), 1.0, walk, 'walk'),
  cut('pistol', k(PISTOL), 0.6, walk, 'walk'),
  cut('katana', k(P.KATANA), 0.6, walk, 'walk'),
  cut('greatsword', k(P.GREAT), 0.6, walk, 'walk'),
  cut('crowbar', k(P.CROWBAR), 0.6, walk, 'walk'),
  cut('dual-pistol', k(PISTOL, P.OWNED_DUAL), 0.6, walk, 'walk'),
  cut('dual-katana', k(P.KATANA, P.OWNED_DUAL_KATANA), 0.6, walk, 'walk'),
  // Told to run at 6 m/s, the way the game moves by default.
  cut('run-pistol', k(PISTOL), 0.6, run, 'walk'),
  phased('throw', 'taunt', k(P.RIFLE), TR, [
    { name: 'stand', secs: 0.5, set: rest },
    { name: 'throw', secs: 1.5, set: thrown },
  ]),
  phased('throw-pistol', 'taunt', k(PISTOL), TR, [
    { name: 'stand', secs: 0.5, set: rest },
    { name: 'throw', secs: 1.5, set: thrown },
  ]),
  phased('throw-run', 'taunt', k(P.RIFLE), TR, [
    { name: 'run', secs: 0.8, set: run },
    { name: 'throw', secs: 1.5, set: both((p, t) => run(p, t + 0.8), thrown) },
  ]),
];
