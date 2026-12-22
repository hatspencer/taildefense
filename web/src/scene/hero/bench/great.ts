// GREAT's bench scenes (build spec 3.5), owned by GREAT: the combo at the sword's own rate and
// at an evolved one, a cut on the run, Skyfall, Worldsplitter, the carry standing and running.
// Named great-*, so `--scene great-` plays them all.
import * as P from '../../../protocol';
import type { BenchKit, SceneTag } from '../types';
import { type NamedScene, type Set, scene } from './script';

// (tagged report: measured, not failed; the wrist limits and the long hilt's clearance are not
// met in every frame yet, see the package report)
const TR: SceneTag[] = ['transition', 'report'], ST: SceneTag[] = ['steady', 'report'];
const k = (evo = 0, owned = 0): BenchKit => ({ weapon: P.GREAT, evo, owned });
const rest: Set = () => {};
// The greatsword's interval: 0.85 swings a second (defs.go), and its evolved rate.
const I = 1 / 0.85, I_FAST = 1 / 1.2;
// Swinging n times every `every` seconds from `at`, the first swing at `at`; firing held until
// the last swing's interval is over. The swing count left where the last swing put it.
const swings = (n: number, every: number, at = 0.6): Set => (p, t) => {
  const u = t - at;
  if (u < 0) return;
  const s = Math.min(n, Math.floor(u / every) + 1);
  p.swings = s & 255;
  if (u < n * every - 0.05) p.flags |= P.PF_FIRING;
};
// A weapon art from `at` seconds for its whole time; Worldsplitter's chop is a swing as it ends.
const art = (a: number, at = 0.6, swingAfter = false): Set => (p, t) => {
  const go = t - at, d = P.ART_TIME[a];
  if (swingAfter) p.swings = go >= d ? 1 : 0;
  if (go >= 0 && go < d) { p.art = a; p.artFrac = go / d; }
};
const runX = (stop: number): Set => (p, t) => { if (t < stop) p.flags |= P.PF_MOVING; p.x = 10 + Math.min(t, stop) * 6; };

export const scenes: NamedScene[] = [
  // Five swings, so the pool's cuts follow one another; then the sword back at rest.
  scene('great-combo', 'great', k(), 0.6 + 5 * I + 1.6, TR, swings(5, I)),
  scene('great-combo-fast', 'great', k(1), 0.6 + 6 * I_FAST + 1.4, TR, swings(6, I_FAST)),
  scene('great-skyfall', 'great', k(), 2.6, TR, art(P.Art.Skyfall)),
  scene('great-worldsplitter', 'great', k(0, P.OWNED_TEMPERED | P.OWNED_BREAKER), 3.2, TR, art(P.Art.Split, 0.6, true)),
  scene('great-idle', 'great', k(), 4, ST, rest),
  // A run, and the stop out of it.
  scene('great-run', 'great', k(), 3.4, TR, runX(2.2)),
  // Running and swinging: the legs keep the gait, the cut on top.
  scene('great-run-cut', 'great', k(), 3.4, TR, (p, t) => { runX(3)(p, t); swings(2, I, 0.5)(p, t); }),
];
