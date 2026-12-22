// RELOAD's bench scenes (build spec 3.3), owned by RELOAD: each gun's reload at the sim's own
// length from rest to rest, one cut short, two at a walk, the pistol's at its fastest; the
// weapon switch between six pairs both ways, and one fired out of.
import { WEAPON_BASE } from '../../../demo/defs';
import * as P from '../../../protocol';
import type { BenchKit, SceneTag } from '../types';
import { type NamedScene, type Set, phased, walk } from './script';

const PISTOL = 0, SHOTGUN = 1, MINIGUN = 4, LAUNCHER = 5;
// Measured, not failed: the clips left are the guns' hold's (its ready raised for a reload) and
// the off hand's seat on a gun turned for one.
const T: SceneTag[] = ['transition', 'report'];
const k = (weapon: number, evo = 0, owned = 0): BenchKit => ({ weapon, evo, owned });
const rest: Set = () => {};
// A reload of secs seconds, as the host sends it: the fraction left counting down.
const reloading = (secs: number): Set => (p, t) => { p.flags |= P.PF_RELOADING; p.reload = Math.max(1e-6, 1 - t / secs); };
const len = (w: number): number => WEAPON_BASE[w].reload;

// Rest, the whole reload, rest; `also` on every phase (a walk).
function reloadScene(name: string, kit: BenchKit, secs: number, also: Set = rest): NamedScene {
  return phased(name, 'reload', kit, T, [
    { name: 'rest', secs: 0.5, set: also },
    { name: 'reload', secs, set: (p, t) => { also(p, t + 0.5); reloading(secs)(p, t); } },
    { name: 'after', secs: 0.9, set: (p, t) => also(p, t + 0.5 + secs) },
  ]);
}

// From weapon a to b at 0.8 s, back to a at 2 s.
function switchScene(an: string, a: number, bn: string, b: number): NamedScene {
  return phased(`switch-${an}-${bn}`, 'reload', k(a, 0, 1 << b), T, [
    { name: an, secs: 0.8, set: rest },
    { name: bn, secs: 1.2, set: (p) => { p.cur = b; } },
    { name: `${an} again`, secs: 1.2, set: rest },
  ]);
}

export const scenes: NamedScene[] = [
  reloadScene('reload-pistol', k(PISTOL), len(PISTOL)),
  reloadScene('reload-shotgun', k(SHOTGUN), len(SHOTGUN)),
  reloadScene('reload-smg', k(P.SMG), len(P.SMG)),
  reloadScene('reload-rifle', k(P.RIFLE), len(P.RIFLE)),
  reloadScene('reload-awm', k(P.RIFLE, 1), len(P.RIFLE)),
  reloadScene('reload-minigun', k(MINIGUN), len(MINIGUN)),
  reloadScene('reload-launcher', k(LAUNCHER), len(LAUNCHER)),
  // The fastest a reload gets: the pistol's, three handling levels and the ex-soldier's.
  reloadScene('reload-fast-pistol', k(PISTOL), 0.6),
  reloadScene('reload-walk-rifle', k(P.RIFLE), len(P.RIFLE), walk),
  reloadScene('reload-walk-shotgun', k(SHOTGUN), len(SHOTGUN), walk),
  // Cut short at 60 % by a switch to the pistol (a cancel), then fired.
  phased('reload-cut-rifle', 'reload', k(P.RIFLE, 0, 1 << PISTOL), T, [
    { name: 'rest', secs: 0.4, set: rest },
    { name: 'reload', secs: 1.2, set: reloading(len(P.RIFLE)) },
    { name: 'switch', secs: 0.5, set: (p) => { p.cur = PISTOL; } },
    { name: 'fire', secs: 1, set: (p) => { p.cur = PISTOL; p.flags |= P.PF_FIRING; } },
  ]),
  switchScene('pistol', PISTOL, 'rifle', P.RIFLE),
  switchScene('rifle', P.RIFLE, 'minigun', MINIGUN),
  switchScene('smg', P.SMG, 'katana', P.KATANA),
  switchScene('katana', P.KATANA, 'greatsword', P.GREAT),
  switchScene('greatsword', P.GREAT, 'pistol', PISTOL),
  switchScene('crowbar', P.CROWBAR, 'launcher', LAUNCHER),
  // A switch fired out of at once: the rifle drawn and up to aim.
  phased('switch-fire', 'reload', k(PISTOL, 0, 1 << P.RIFLE), T, [
    { name: 'pistol', secs: 0.8, set: rest },
    { name: 'rifle firing', secs: 1.4, set: (p) => { p.cur = P.RIFLE; p.flags |= P.PF_FIRING; } },
  ]),
];
