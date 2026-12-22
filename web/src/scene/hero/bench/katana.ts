// KATANA's bench scenes (build spec 3.4): the single katana standing, walking and running with
// it, its combo at the katana's rate and at Crimson Tempest's, single cuts out of the guard, a
// cut while running, and Flash Draw in place and with its dash. The pair's scenes are KATANAS'.
import * as P from '../../../protocol';
import type { BenchKit, SceneTag } from '../types';
import { swingsFor } from '../moves/katana';
import { type NamedScene, type Set, art, phased, run, scene, swings, walk } from './script';

const K: BenchKit = { weapon: P.KATANA };
// (measured, not failed, as the port's scenes: the hilt's seat holds the gun hand's wrist past
// the ulnar limit, and the cuts' clips are over theirs)
const ST: SceneTag[] = ['steady', 'report'], TR: SceneTag[] = ['transition', 'report'];
// The katana's swing interval at its base rate (defs.go: 2.6 a second), and under Crimson
// Tempest (half again as fast).
const EVERY = 1 / 2.6, FAST = EVERY / 1.5;
const rest: Set = () => {};
// Crimson Tempest running, as the host sends it: the page times the cuts from it (input.ts).
const tempest = (p: P.Player): void => { p.buff = P.KATANA + 1; p.buffLeft = 8; };
// Swings from `from` for `n` cuts, one every `every` seconds.
const cuts = (from: number, n: number, every: number): Set => (p, t) => {
  const k = Math.floor((t - from) / every) + 1;
  if (t >= from && k <= n) p.flags |= P.PF_FIRING;
  p.swings = Math.max(0, Math.min(n, k)) & 255;
};
// A combo from the guard that runs the cuts seq (indices into the katana's cuts) in turn, one
// every `every` seconds; the count then held, so the guard comes back.
const combo = (seq: number[], every: number): Set => {
  const n0 = swingsFor(seq);
  return (p, t) => {
    const k = Math.floor(t / every) + 1;
    if (k <= seq.length) p.flags |= P.PF_FIRING;
    p.swings = (n0 + Math.min(k, seq.length) - 1) & 255;
  };
};
// Flash Draw at `at`, the survivor carried `reach` metres along +x as it ends (the sim moves
// them the whole way at once).
const flash = (at: number, reach: number): Set => (p, t) => {
  art(P.Art.Flash, at)(p, t);
  if (t >= at + P.ART_TIME[P.Art.Flash]) p.x += reach;
};

export const scenes: NamedScene[] = [
  scene('katana-idle', 'katana', K, 3, ST, rest),
  scene('katana-walk', 'katana', K, 3, ST, walk),
  scene('katana-run', 'katana', K, 3, ST, run),
  // Three combos of six cuts, each from the guard and back to it.
  phased('katana-combo', 'katana', K, TR, [
    { name: 'guard', secs: 0.6, set: rest },
    { name: 'combo', secs: 2.6, set: cuts(0, 6, EVERY) },
    { name: 'settle', secs: 1.2, set: rest },
    { name: 'combo 2', secs: 2.6, set: cuts(0, 6, EVERY) },
    { name: 'settle 2', secs: 1.2, set: rest },
  ]),
  phased('katana-combo-fast', 'katana', K, TR, [
    { name: 'guard', secs: 0.5, set: rest },
    { name: 'combo', secs: 2.4, set: (p, t) => { tempest(p); cuts(0, 9, FAST)(p, t); } },
    { name: 'settle', secs: 1.1, set: rest },
  ]),
  // Each of the eight cuts in turn, in four combos from the guard: kesa; gyaku-kesa, kiriage
  // and shomen; yoko, do and shomen; tsuki and gyaku.
  phased('katana-eight', 'katana', K, TR, [
    { name: 'guard', secs: 0.6, set: (p) => { p.swings = (swingsFor([0]) + 128) & 255; } },
    { name: 'kesa', secs: 2, set: combo([0], EVERY) },
    { name: 'gyaku-kesa, kiriage, shomen', secs: 2.8, set: combo([2, 3, 7], EVERY) },
    { name: 'yoko, do, shomen', secs: 2.8, set: combo([4, 5, 7], EVERY) },
    { name: 'tsuki, gyaku', secs: 2.4, set: combo([6, 1], EVERY) },
  ]),
  // A long string: most of the cuts and their successors (which come up is the survivor's
  // hash of the swing count; yoko does not, katana-eight shows it).
  phased('katana-pool', 'katana', K, TR, [
    { name: 'guard', secs: 0.4, set: rest },
    { name: 'combo', secs: 8.2, set: swings(EVERY) },
    { name: 'settle', secs: 1, set: rest },
  ]),
  // Single cuts, each long enough apart that it opens a combo again.
  phased('katana-single', 'katana', K, TR, [
    { name: 'guard', secs: 0.5, set: rest },
    { name: 'cut', secs: 1.6, set: cuts(0, 1, EVERY) },
    { name: 'cut 2', secs: 1.6, set: cuts(0, 1, EVERY) },
  ]),
  phased('katana-run-cut', 'katana', K, TR, [
    { name: 'run', secs: 1, set: run },
    { name: 'run cutting', secs: 1.6, set: (p, t) => { run(p, t + 1); cuts(0, 4, EVERY)(p, t); } },
    { name: 'run on', secs: 1, set: (p, t) => run(p, t + 2.6) },
    { name: 'stop', secs: 1, set: (p) => { p.x = 10 + 3.6 * 6; } },
  ]),
  phased('katana-flash', 'katana', K, TR, [
    { name: 'guard', secs: 0.5, set: rest },
    { name: 'flash draw', secs: 2.2, set: art(P.Art.Flash, 0) },
  ]),
  phased('katana-flash-dash', 'katana', K, TR, [
    { name: 'guard', secs: 0.5, set: rest },
    { name: 'flash draw', secs: 2.2, set: flash(0, 7) },
  ]),
];
