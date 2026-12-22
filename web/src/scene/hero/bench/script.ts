// What the bench's scenes are written with (build spec 2.6): the fields every frame starts
// from, the moves a script makes (walk, run, fire, taunt) and phases played one after another.
// F2's, frozen: a package that needs another helper writes it in its own file.
import * as P from '../../../protocol';
import type { BenchKit, BenchScene, SceneTag } from '../types';

export type Player = P.Player;
export type Set = (p: Player, t: number) => void;
export interface Phase { name: string; secs: number; set: Set }
// A scene with a name for each moment of it, for the tests' reports.
export interface NamedScene extends BenchScene { phaseAt?: (t: number) => string }

// The default look: the one hands.mts holds every hand to.
export const BENCH_LOOK = 0x2468ace1;

// Writes the fields every frame starts from (alive, connected, standing at x 10, y 10, aim 0,
// nothing pressed), the kit, then the scene's own at t seconds. The swing count is left as the
// last frame put it, as the host's is.
export function benchFrame(p: Player, s: BenchScene, t: number, id = 0): void {
  const k = s.kit;
  p.id = id; p.look = k.look ?? BENCH_LOOK; p.cur = k.weapon; p.owned = (1 << k.weapon) | (k.owned ?? 0);
  p.evo.fill(0); p.evo[k.weapon] = k.evo ?? 0;
  p.flags = P.PF_CONNECTED | P.PF_ALIVE; p.x = 10; p.y = 10; p.aim = 0; p.sprinting = false; p.held = false; p.airborne = false;
  p.order = P.Order.Idle; p.channel = 0; p.emote = P.Emote.None; p.emoteLeft = 0; p.reload = 0; p.abCool[1] = 0;
  p.art = P.Art.None; p.artFrac = 0; p.stunned = false;
  s.set(p, t);
}

// The taunt as the host sends it: 1.6 s counting down in tenths.
export const taunt: Set = (p, t) => { if (t >= 0 && t < 1.6) { p.emote = P.Emote.Taunt; p.emoteLeft = Math.ceil((1.6 - t) * 10) / 10; } };
// Walking at 1.2 m/s, running at the base 6 m/s, sprinting at 9.6 (world.go), along +x.
export const walk: Set = (p, t) => { p.flags |= P.PF_MOVING; p.x = 10 + t * 1.2; };
export const run: Set = (p, t) => { p.flags |= P.PF_MOVING; p.x = 10 + t * 6; };
export const sprint: Set = (p, t) => { p.flags |= P.PF_MOVING; p.sprinting = true; p.x = 10 + t * 9.6; };
export const fire: Set = (p) => { p.flags |= P.PF_FIRING; };
// A legendary's swings, one every `every` seconds while firing.
export const swings = (every: number): Set => (p, t) => { p.flags |= P.PF_FIRING; p.swings = Math.floor(t / every) & 255; };
// A weapon art from `at` seconds for its whole time.
export const art = (a: number, at = 0.5): Set => (p, t) => { const go = t - at, d = P.ART_TIME[a]; if (go >= 0 && go < d) { p.art = a; p.artFrac = go / d; } };

// Phases played one after another as one scene; at names the phase at t (for reports).
export function chain(ph: Phase[]): { secs: number; set: Set; at: (t: number) => string } {
  const secs = ph.reduce((s, x) => s + x.secs, 0);
  const find = (t: number): [Phase, number] => {
    let u = t;
    for (const x of ph) { if (u < x.secs) return [x, u]; u -= x.secs; }
    return [ph[ph.length - 1], ph[ph.length - 1].secs];
  };
  return { secs, set: (p, t) => { const [x, u] = find(t); x.set(p, u); }, at: (t) => find(t)[0].name };
}

// A scene of one script, or of phases.
export const scene = (name: string, pkg: string, kit: BenchKit, secs: number, tags: SceneTag[], set: Set): NamedScene => ({ name, pkg, kit, secs, tags, set });
export function phased(name: string, pkg: string, kit: BenchKit, tags: SceneTag[], ph: Phase[]): NamedScene {
  const c = chain(ph);
  return { name, pkg, kit, secs: c.secs, tags, set: c.set, phaseAt: c.at };
}
