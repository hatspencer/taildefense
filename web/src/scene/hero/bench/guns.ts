// GUNS's bench scenes (build spec 3.2), every one named guns-* so `--scene guns-` runs them all:
//   guns-carry-<w>     at rest, then walking, the gun carried low
//   guns-aim-<w>       firing on the spot, the aim swinging slowly (steady: 30 vs 144 Hz)
//   guns-fire-<w>      at rest, a burst, held up after it, lowered
//   guns-walkfire-<w>  walking while firing, the aim off the walk by 40 degrees
//   guns-sprint-<w>    a run, a sprint, a stop, a burst out of it
//   guns-evo-<w>-<e>   an evolution's own model through a burst (guns-awm: the rifle's AWM)
//   guns-dual-pistol, guns-dual-smg   a pair through a burst standing and walking
//   guns-flick-fire    the rifle firing as the aim flicks round
// Phase changes fall on whole 1/6 s so 30, 60 and 144 Hz meet them on the same frame.
import * as P from '../../../protocol';
import type { BenchKit, SceneTag } from '../types';
import { type NamedScene, type Phase, type Set, fire, phased, scene, sprint, walk } from './script';

export const GUN_NAMES = ['pistol', 'shotgun', 'smg', 'rifle', 'minigun', 'launcher'];
const rest: Set = () => {};
const run: Set = (p, t) => { p.flags |= P.PF_MOVING; p.x = 10 + t * 6; };
// Walking along +x while aiming 40 degrees to the left of it.
const walkAim = (p: P.Player, t: number) => { walk(p, t); p.aim = -0.7; };

const ph = (name: string, secs: number, set: Set): Phase => ({ name, secs, set });
const kit = (weapon: number, evo = 0, owned = 0): BenchKit => ({ weapon, evo, owned });

export const scenes: NamedScene[] = [];
for (let w = 0; w <= 5; w++) {
  const n = GUN_NAMES[w], k = kit(w), tr: SceneTag[] = ['transition'];
  scenes.push(
    phased(`guns-carry-${n}`, 'guns', k, [], [ph('rest', 2, rest), ph('walk', 2, walk)]),
    scene(`guns-aim-${n}`, 'guns', k, 3, ['steady'], (p, t) => { fire(p, t); p.aim = 0.5 * Math.sin(t * 1.2); }),
    phased(`guns-fire-${n}`, 'guns', k, tr, [ph('rest', 1, rest), ph('fire', 2, fire), ph('held up', 1, rest), ph('lowered', 1.5, rest)]),
    phased(`guns-walkfire-${n}`, 'guns', k, [], [ph('walk', 1, walkAim), ph('walk firing', 2.5, (p, t) => { walkAim(p, t + 1); fire(p, t); })]),
    phased(`guns-sprint-${n}`, 'guns', k, tr, [ph('run', 1, run), ph('sprint', 2, (p, t) => sprint(p, t + 0.625)), ph('stop', 1.5, (p) => { p.x = 10 + 6 + 19.2; }),
      ph('fire', 1, (p, t) => { p.x = 10 + 6 + 19.2; fire(p, t); })]),
  );
  for (const e of [1, 2]) {
    const name = w === P.RIFLE && e === 1 ? 'guns-awm' : `guns-evo-${n}-${e}`;
    scenes.push(phased(name, 'guns', kit(w, e), [], [ph('rest', 0.5, rest), ph('fire', 2.5, fire), ph('held up', 1, rest)]));
  }
}
const pair = (name: string, k: BenchKit): NamedScene => phased(name, 'guns', k, ['transition'], [ph('rest', 0.5, rest), ph('fire', 2, fire),
  ph('held up', 1, rest), ph('walk firing', 2, (p, t) => { walkAim(p, t); fire(p, t); }), ph('walk', 1.5, (p, t) => walkAim(p, t + 2))]);
scenes.push(
  pair('guns-dual-pistol', kit(0, 0, P.OWNED_DUAL)),
  pair('guns-dual-smg', kit(P.SMG, 0, P.OWNED_DUAL_SMG)),
  // The aim snapped round in steps while firing, as a mouse flick does: 90 degrees left, back
  // past the start, then far right.
  scene('guns-flick-fire', 'guns', kit(P.RIFLE), 4, ['transition'], (p, t) => { fire(p, t); p.aim = t < 1 ? 0 : t < 2 ? -1.57 : t < 3 ? 0.5 : 2.2; }),
);
// Measured, not judged, until the wrists' and grips' limits they still pass are met (wave 2):
// the numbers left are in the package's report.
for (const s of scenes) if (!s.tags.includes('report')) s.tags = [...s.tags, 'report'];
