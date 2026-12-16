// The scene's side of the feedback: the 'scene' channel's handler (core.ts). What each draws is
// in scene/effects.ts, scene/structs.ts (the jolts) and scene/heroes.ts (bump);
// docs/game-feel.md, "The scene", says what each moment shows.
//
// Particles always play. The jolts (a structure's squash on landing, its pop, its shudder, a
// survivor's pop) move things, so they scale with the player's motion() and stay still at 0,
// as the camera does.
import type { Game } from '../state';
import { K_CORE } from '../protocol';
import type { Effects } from '../scene/effects';
import type { Heroes } from '../scene/heroes';
import { JOLT_LAND, JOLT_POP, JOLT_SHUDDER, type Structs } from '../scene/structs';
import type { Ctx, FeelPlayer } from './core';
import type { Moment } from './recipes';

// The creep kinds that are bosses (moments.ts), and the radius one is drawn at when the death
// is not in the frame (the demo's #feel=bossKill).
const BOSS = new Set([5, 7, 10]), BOSS_R = 1.4;

export interface SceneParts { game: Game; effects: Effects; structs: Structs; heroes: Heroes; you: () => number }

// attachScene subscribes the scene to the player. Returns a function that takes it off again.
export function attachScene(player: FeelPlayer, s: SceneParts): () => void {
  const { game, effects, structs, heroes } = s;

  // The structure whose centre is the moment's place, -1 none (a survivor's upgrade, the demo).
  const structAt = (x: number, y: number): number => {
    const f = game.cur, i = game.structAtTile(Math.floor(x), Math.floor(y));
    if (i < 0 || i >= f.nStructs) return -1;
    return Math.abs(f.sX[i] + f.sW[i] / 2 - x) < 0.01 && Math.abs(f.sY[i] + f.sH[i] / 2 - y) < 0.01 ? i : -1;
  };
  const width = (i: number) => (i >= 0 ? game.cur.sW[i] : 1);
  const top = (i: number) => (i >= 0 ? structs.top(game.cur.sKind[i]) : 1);

  const scene = (name: string, amount: number, c: Ctx) => {
    const m = player.motion(), now = player.now(), x = c.x, y = c.y;
    switch (name as Moment) {
      case 'bossKill': {
        // The boss's own radius, from the frame's deaths when it is there.
        const f = game.cur;
        let r = BOSS_R;
        for (let i = 0; i < f.nDeaths; i++) {
          if (BOSS.has(f.dKind[i]) && Math.abs(f.dX[i] - x) < 0.01 && Math.abs(f.dY[i] - y) < 0.01) { r = game.welcome?.creeps[f.dKind[i]]?.radius ?? r; break; }
        }
        effects.bossDeath(x, y, r, amount > 1.2);
        return;
      }
      case 'structBuilt': {
        const i = structAt(x, y);
        // A teammate's (amount 0.5) falls and squashes a little less than one's own.
        const a = 0.6 + 0.4 * Math.min(1, amount);
        if (m > 0) structs.jolt(game, i, JOLT_LAND, a * m, now);
        // The dust waits for the fall when there is one.
        effects.landing(x, y, width(i), m > 0 && i >= 0 ? 0.11 : 0);
        return;
      }
      case 'structHurt': {
        const i = structAt(x, y);
        if (i >= 0 && !structs.struck(i, now)) return;
        if (m > 0) structs.jolt(game, i, JOLT_SHUDDER, (0.5 + 0.5 * amount) * m, now);
        effects.chips(x, y, width(i), top(i), 2 + Math.round(3 * amount));
        return;
      }
      case 'structLost': {
        // The ruin is what stands now, so its size is still the structure's.
        const i = game.structAtTile(Math.floor(x), Math.floor(y));
        effects.wreck(x, y, width(i), i >= 0 ? top(i) : 1);
        return;
      }
      case 'hurt': effects.bodyBurst(x, y, amount, false); return;
      case 'down': effects.bodyBurst(x, y, amount, true); return;
      case 'ultimate': effects.ultRing(x, y); return;
      case 'upgrade': {
        // One of this player's structures, or (no structure centred there) their survivor.
        const i = structAt(x, y);
        if (i >= 0) {
          if (m > 0) structs.jolt(game, i, JOLT_POP, m, now);
          effects.rise(x, y, width(i), top(i), false);
        } else {
          if (m > 0) heroes.bump(s.you(), m);
          effects.rise(x, y, 0.8, 1.3, true);
        }
        return;
      }
      // crit: nothing here. A crit blast already draws a hot flash and a cross of sparks on the
      // creep (Effects.blast), and crits come every 50 ms in a horde: a second accent would
      // be clutter over the threats, not information.
      case 'waveClear': {
        const f = game.cur;
        for (let i = 0; i < f.nStructs; i++) {
          if (f.sAlive[i] && f.sKind[i] === K_CORE) { effects.calm(f.sX[i] + f.sW[i] / 2, f.sY[i] + f.sH[i] / 2); break; }
        }
        return;
      }
    }
  };

  return player.on('scene', (fb, amount, c) => scene(fb.name, amount, c));
}
