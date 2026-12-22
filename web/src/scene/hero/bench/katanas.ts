// KATANAS's bench scenes (build spec 3.4b): the pair of katanas standing, running, cutting at
// the pair's rate and at the fastest it gets, every cut of the pool once, and cutting on the
// run. Named katanas-*, so `--scene katanas-` plays them all. Owned by KATANAS.
import * as P from '../../../protocol';
import type { BenchKit, SceneTag } from '../types';
import { CUTS, pickCut } from '../moves/katanas';
import { type NamedScene, type Set, phased, run, scene } from './script';

const TR: SceneTag[] = ['transition', 'report'], ST: SceneTag[] = ['steady', 'report'];
const pair: BenchKit = { weapon: P.KATANA, owned: P.OWNED_DUAL_KATANA };
const rest: Set = () => {};
// The pair's swing interval (s): the katana's 2.6 swings a second, 1.7 times as fast (legend.go).
export const PAIR = 1 / 2.6 / 1.7;
// Swinging every `every` seconds from `from` to `to`, the count held after.
const swinging = (every: number, from: number, to: number): Set => (p, t) => {
  if (t >= from && t < to) p.flags |= P.PF_FIRING;
  p.swings = t < from ? 0 : (Math.floor((Math.min(t, to - 1e-6) - from) / every) + 1) & 255;
};
// The swing counts that make the pool's cuts each once, in order, for survivor id.
const POOL = new Map<number, number[]>();
export function poolSwings(id: number): number[] {
  let ns = POOL.get(id);
  if (ns) return ns;
  ns = [];
  const seen = new globalThis.Set<number>();
  let after = 'guard', n = 0;
  for (let k = 0; k < 9; k++) {
    let pick = -1, cut = -1;
    for (let m = n + 1; m < 256 && pick < 0; m++) { const c = pickCut(id, m, after, k % 3); if (!seen.has(c)) { pick = m; cut = c; } }
    if (pick < 0) { pick = n + 1; cut = pickCut(id, pick, after, k % 3); }
    seen.add(cut); ns.push(pick); n = pick; after = CUTS[cut].to;
  }
  POOL.set(id, ns);
  return ns;
}
const both = (...s: Set[]): Set => (p, t) => { for (const f of s) f(p, t); };

export const scenes: NamedScene[] = [
  scene('katanas-idle', 'katanas', pair, 4, ST, rest),
  scene('katanas-run', 'katanas', pair, 3, ST, run),
  // Two strings of cuts at the pair's rate, a rest between them and after.
  scene('katanas-combo', 'katanas', pair, 4.4, TR, (p, t) => {
    swinging(PAIR, 0.5, 2.0)(p, t);
    if (t >= 2.6) { swinging(PAIR, 2.6, 3.4)(p, t); p.swings = (p.swings + 100) & 255; }
  }),
  // At the fastest the pair gets: every rate level and Crimson Tempest, about 11 cuts a second.
  scene('katanas-combo-fast', 'katanas', pair, 3, TR, swinging(0.09, 0.5, 2.2)),
  // Every cut of the pool once: nine swings 0.6 s apart (so the string goes on), each swing's
  // count picked so that the cut it makes is one not seen yet.
  scene('katanas-pool', 'katanas', pair, 8, TR, (p, t) => {
    const ns = poolSwings(p.id), k = Math.floor((t - 1.5) / 0.6);
    if (t >= 1.5 && k < ns.length) p.flags |= P.PF_FIRING;
    p.swings = t < 1.5 ? 0 : ns[Math.min(k, ns.length - 1)];
  }),
  phased('katanas-run-cut', 'katanas', pair, TR, [
    { name: 'run', secs: 0.8, set: run },
    { name: 'cut', secs: 1.2, set: both((p, t) => run(p, t + 0.8), swinging(PAIR, 0, 1.2)) },
    { name: 'run on', secs: 1.5, set: (p, t) => { run(p, t + 2); p.swings = Math.floor(1.2 / PAIR) & 255; } },
  ]),
];
