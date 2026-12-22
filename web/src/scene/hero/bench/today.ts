// Today's motion as hands.mts plays it (F1): every kit through the states, one after another,
// and steady loops. Tagged 'report': measured, not judged. F1's, frozen.
import * as P from '../../../protocol';
import type { BenchKit, SceneTag } from '../types';
import { type NamedScene, type Phase, type Player, chain, taunt, walk } from './script';

// The states every weapon goes through, each from the one before (as hands.mts plays them).
function phases(w: number): Phase[] {
  const blade = w === P.KATANA || w === P.GREAT;
  const out: Phase[] = [
    { name: 'rest', secs: 2, set: () => {} },
    { name: 'aim', secs: 1.5, set: (p) => { p.flags |= P.PF_FIRING; } },
    { name: 'walk', secs: 1.5, set: walk },
    { name: 'walk firing', secs: 1.5, set: (p, t) => { walk(p, t); p.flags |= P.PF_FIRING; } },
    { name: 'run', secs: 1.5, set: (p, t) => { p.flags |= P.PF_MOVING; p.sprinting = true; p.x = 10 + t * 6; } },
    { name: 'rest again', secs: 1.5, set: () => {} },
  ];
  if (!blade && w !== P.CROWBAR) out.push({ name: 'reload', secs: 3.2, set: (p, t) => { p.flags |= P.PF_RELOADING; p.reload = 1 - (t % 1.6) / 1.6; } });
  if (blade) {
    out.push({ name: 'combo', secs: 3, set: (p, t) => { p.flags |= P.PF_FIRING; p.swings = Math.floor(t / (w === P.GREAT ? 0.8 : 0.45)) & 255; } });
    const art = w === P.KATANA ? P.Art.Flash : P.Art.Skyfall;
    out.push({ name: w === P.KATANA ? 'flash draw' : 'skyfall', secs: 2.5, set: (p, t) => { const go = t - 0.5, d = P.ART_TIME[art]; if (go >= 0 && go < d) { p.art = art; p.artFrac = go / d; } } });
    if (w === P.GREAT) out.push({ name: 'worldsplitter', secs: 3, set: (p, t) => { p.owned |= P.OWNED_TEMPERED | P.OWNED_BREAKER; const go = t - 0.5, d = P.ART_TIME[P.Art.Split]; p.swings = go >= d ? 1 : 0; if (go >= 0 && go < d) { p.art = P.Art.Split; p.artFrac = go / d; } } });
  }
  if (w === P.CROWBAR) {
    out.push({ name: 'swings', secs: 2, set: (p) => { p.flags |= P.PF_FIRING; } });
    out.push({ name: 'home run', secs: 2.5, set: (p, t) => { const go = t - 0.5, d = P.ART_TIME[P.Art.HomeRun]; if (go >= 0 && go < d) { p.art = P.Art.HomeRun; p.artFrac = go / d; } } });
  }
  out.push(
    { name: 'throw', secs: 1.5, set: (p, t) => { p.abCool[1] = t > 0.3 ? 8 - t : 0; } },
    { name: 'taunt', secs: 2.2, set: taunt },
    { name: 'taunt walking', secs: 2.2, set: (p, t) => { taunt(p, t); walk(p, t); } },
    { name: 'taunt cut by firing', secs: 1.5, set: (p, t) => { taunt(p, t); if (t > 0.7) p.flags |= P.PF_FIRING; } },
    { name: 'taunt cut by a sprint', secs: 1.5, set: (p, t) => { taunt(p, t); if (t > 0.5) { p.flags |= P.PF_MOVING; p.sprinting = true; p.x = 10 + (t - 0.5) * 6; } } },
    { name: 'revive', secs: 1.5, set: (p) => { p.order = P.Order.Revive; p.channel = 0.5; } },
    { name: 'held', secs: 1, set: (p) => { p.held = true; } },
    { name: 'thrown', secs: 1, set: (p, t) => { p.airborne = true; p.x = 10 - t * 3; } },
    { name: 'down', secs: 2, set: (p) => { p.flags = P.PF_CONNECTED; } },
    { name: 'back up', secs: 1.5, set: () => {} },
  );
  return out;
}

// The kits hands.mts runs: every gun and its evolutions, the crowbar and Bonebreaker, the
// legendaries and theirs, and the pairs.
export const KITS: [string, BenchKit][] = [];
for (let w = 0; w <= 5; w++) for (let e = 0; e <= 2; e++) KITS.push([`gun${w}-evo${e}`, { weapon: w, evo: e }]);
KITS.push(['crowbar', { weapon: P.CROWBAR }], ['bonebreaker', { weapon: P.CROWBAR, evo: 1 }]);
for (let e = 0; e <= 2; e++) KITS.push([`katana-evo${e}`, { weapon: P.KATANA, evo: e }], [`greatsword-evo${e}`, { weapon: P.GREAT, evo: e }]);
KITS.push(['dual-pistols', { weapon: 0, owned: P.OWNED_DUAL }], ['dual-smgs', { weapon: P.SMG, owned: P.OWNED_DUAL_SMG }],
  ['dual-katanas', { weapon: P.KATANA, owned: P.OWNED_DUAL_KATANA }]);

export const scenes: NamedScene[] = KITS.map(([name, kit]) => {
  const c = chain(phases(kit.weapon));
  return { name: `today-${name}`, pkg: 'today', secs: c.secs, tags: ['report'] as SceneTag[], kit, set: c.set, phaseAt: c.at };
});
// Steady loops of today's motion, for frame-rate agreement and the calibration: a walk, a run,
// standing aimed.
const steady = (name: string, kit: BenchKit, secs: number, set: (p: Player, t: number) => void): NamedScene =>
  ({ name, pkg: 'today', secs, tags: ['report', 'steady'], kit, set });
scenes.push(
  steady('today-walk-rifle', { weapon: P.RIFLE }, 3, walk),
  steady('today-run-rifle', { weapon: P.RIFLE }, 3, (p, t) => { p.flags |= P.PF_MOVING; p.sprinting = true; p.x = 10 + t * 6; }),
  steady('today-aim-rifle', { weapon: P.RIFLE }, 2, (p) => { p.flags |= P.PF_FIRING; }),
  steady('today-walk-katana', { weapon: P.KATANA }, 3, walk),
);
