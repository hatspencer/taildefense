// The blades' shared port (F2, frozen like port.ts): a legendary's clocks and what they ask of
// the body, read by KATANA (katana.ts, katanas.ts) and GREAT (great.ts). A package that changes
// them copies them into its own file first.
import { Art, GREAT } from '../../../protocol';
import { MOVES, P, type Pose, copyPose, mirror } from '../../heroMoves';
import { bladeClock, type BladeClock } from '../input';
import { addRot, smooth } from '../port';
import { J, type Layer, type MoveCtx } from '../types';

// The blade's pose as it eases between cuts (bp, and bp2 for a pair's left), where the cut under
// way set out from, and the clocks.
export interface BladeState { bp: Pose; bp2: Pose; from: Pose; clock: BladeClock }
export const bladeState = (): BladeState => ({ bp: P(0, 0, 0, 0, 0, 0), bp2: P(0, 0, 0, 0, 0, 0), from: P(0, 0, 0, 0, 0, 0), clock: { su: -1, after: -1, artU: 0, hr: -1, hs: -1 } });

// The blade's clocks and what they ask of the body: the stance and how low, the lunge into a
// cut, the hop, the landing and the heave after it, the bow (KATANA and GREAT alike).
export function bladePrepare(s: BladeState, c: MoveCtx, w: number): void {
  const i = c.in, q = c.cue, m = MOVES[w];
  if (i.switchAt === i.now && i.prevWeapon !== w) { copyPose(s.bp, m.idle); mirror(s.bp2, m.idle); }
  if (!(i.alive && !i.held && !i.airborne)) return;
  if (i.swingAt === i.now) {
    if (i.dual) q.alt = !q.alt;
    if (i.dual && q.alt) mirror(s.from, s.bp2); else copyPose(s.from, s.bp);
  }
  const k = bladeClock(i, s.clock), su = k.su, after = k.after, artU = k.artU;
  q.leg = m; q.su = su; q.after = after; q.artU = artU;
  q.sky = i.art === Art.Skyfall; q.drawing = i.art === Art.Flash; q.raised = i.art === Art.Split;
  q.chop = after >= 0 && i.artWas === Art.Split;
  q.stanceWant = i.firing || su >= 0 || after >= 0 || i.art !== Art.None ? 1 : 0;
  // Deep and low for Flash Draw and after a cut has landed, sinking lower and lower under
  // Worldsplitter's raised blade.
  q.low = q.drawing ? 1 : q.raised ? 0.25 + 0.5 * artU : after >= 0 ? Math.min(1, (1 - after) * 2.5) : 0;
  // A cut steps into it, the follow-through with a hop before it comes down; Worldsplitter's
  // chop steps in hard and stays there. The blade landing: the body sinks under it while it
  // sticks, then heaves to haul it back.
  q.lunge = su >= 0 ? m.lunge[i.combo] * (su < m.stick ? smooth(su / (m.strike * 0.8)) : 1 - (su - m.stick) / (1 - m.stick)) : q.chop ? 0.4 * Math.min(1, after / 0.05) * (after < 0.75 ? 1 : (1 - after) / 0.25) : 0;
  q.hop = su >= 0 && w === GREAT && i.combo === 2 && su < 0.2 ? Math.sin(su / 0.2 * Math.PI) * 0.35 : 0;
  q.land = su >= 0 ? m.heavy * (su < m.strike * 0.7 ? 0 : su < m.stick ? 1 : Math.max(0, 1 - (su - m.stick) / 0.15)) : 0;
  q.heave = su >= 0 && su > m.stick ? m.heavy * Math.sin((su - m.stick) / (1 - m.stick) * Math.PI) : 0;
  const bowCut = su >= 0 ? m.cuts[i.combo].bow * smooth(su / m.strike) * (su < m.stick ? 1 : 1 - (su - m.stick) / (1 - m.stick)) : 0;
  q.bow = bowCut + 0.14 * q.land - 0.12 * q.heave + q.lunge * 0.9 + q.low * 0.35 - (q.raised ? 0.75 * artU : 0) + (q.chop ? 0.3 : 0);
}

// The body under a blade: lower as it lands, stepping in, the shoulders turned after the cut
// (last frame's turn; legendPose eases it on) and bent into it.
export function bladeBody(c: MoveCtx, out: Layer): void {
  const q = c.cue, b = out.body;
  b.pelvisP.y += -0.08 * q.land + q.hop;
  b.pelvisP.x += Math.cos(c.in.aim) * q.lunge; b.pelvisP.z += Math.sin(c.in.aim) * q.lunge;
  addRot(b.rot, J.Spine, 0, q.tw, -q.bow);
}

