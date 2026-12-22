// BODY's bench scenes (build spec 3.9): every archetype in its own outfit through rest, the
// rifle's aim, the pistol's fire, the minigun and a run, so the clip test holds each outfit's
// gear to the guns; and a run and a stop for each, for the dangles' frame strips.
import * as P from '../../../protocol';
import type { SceneTag } from '../types';
import { BENCH_LOOK, type NamedScene, phased, run, sprint } from './script';

const ARCHES = ['paramedic', 'mechanic', 'hunter', 'student', 'builder', 'nurse', 'biker', 'farmer', 'soldier', 'office'];
// The bench's look with the archetype in its low four bits.
const lookOf = (a: number): number => ((BENCH_LOOK & ~15) | a) >>> 0;
const report: SceneTag[] = ['report'];

export const scenes: NamedScene[] = [];
ARCHES.forEach((name, a) => {
  const look = lookOf(a);
  // The outfit against the long guns and the pistol: standing, aimed, firing, running.
  scenes.push(phased(`body-${name}-rifle`, 'body', { weapon: P.RIFLE, look }, report, [
    { name: 'rest', secs: 1.5, set: () => {} },
    { name: 'aim', secs: 1.5, set: (p) => { p.flags |= P.PF_FIRING; } },
    { name: 'run', secs: 1.5, set: sprint },
  ]));
  scenes.push(phased(`body-${name}-pistol`, 'body', { weapon: 0, look }, report, [
    { name: 'rest', secs: 1, set: () => {} },
    { name: 'fire', secs: 1.5, set: (p) => { p.flags |= P.PF_FIRING; } },
    { name: 'run', secs: 1.5, set: run },
  ]));
  scenes.push(phased(`body-${name}-minigun`, 'body', { weapon: 4, look }, report, [
    { name: 'rest', secs: 1, set: () => {} },
    { name: 'fire', secs: 1.5, set: (p) => { p.flags |= P.PF_FIRING; } },
    { name: 'run', secs: 1.5, set: run },
  ]));
  // The dangles: a run that stops, so what hangs swings out and settles.
  scenes.push(phased(`body-${name}-dangle`, 'body', { weapon: P.RIFLE, look }, report, [
    { name: 'rest', secs: 0.5, set: () => {} },
    { name: 'run', secs: 1.5, set: sprint },
    { name: 'stop', secs: 1.5, set: () => {} },
  ]));
});
// The waist from the game's camera: the farmer, the nurse, the ex-soldier and the biker standing
// with the aim turned 30 degrees off the legs, and running with it so (the run leans the body).
for (const a of [7, 5, 8, 6]) {
  const look = lookOf(a), name = ARCHES[a];
  scenes.push(phased(`body-${name}-twist`, 'body', { weapon: P.RIFLE, look }, report, [
    { name: 'rest', secs: 0.4, set: () => {} },
    { name: 'twist', secs: 3.6, set: (p) => { p.aim = Math.PI / 6; } },
  ]));
  scenes.push(phased(`body-${name}-twistrun`, 'body', { weapon: P.RIFLE, look }, report, [
    { name: 'run', secs: 4, set: (p, t) => { run(p, t); p.aim = Math.PI / 6; } },
  ]));
}
