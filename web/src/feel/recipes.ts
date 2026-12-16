// The moments and their recipes: what plays when (core.ts plays them, moments.ts finds them).
// docs/game-feel.md says what each moment means and why each recipe is as it is.
import type { Feedback } from './core';

// The named moments. What each one carries (intensity, place) is in moments.ts.
export type Moment =
  | 'hurt' | 'down' | 'revived' | 'ownKill' | 'bossKill' | 'crit' | 'explosion' | 'ultimate'
  | 'structBuilt' | 'structHurt' | 'structLost' | 'coreHurt' | 'upgrade' | 'goldGained'
  | 'waveStart' | 'waveClear' | 'victory' | 'defeat';

export const MOMENTS: readonly Moment[] = [
  'hurt', 'down', 'revived', 'ownKill', 'bossKill', 'crit', 'explosion', 'ultimate',
  'structBuilt', 'structHurt', 'structLost', 'coreHurt', 'upgrade', 'goldGained',
  'waveStart', 'waveClear', 'victory', 'defeat',
];

// cooldown: ms after the moment plays before it plays again; a play inside it is dropped whole.
export interface Recipe { cooldown?: number; feedbacks: Feedback[] }

// The house rules every recipe keeps (docs/game-feel.md, "Limits"):
// - Only big explosions near the view, hurt, down, bossKill, coreHurt, structLost and the
//   ultimate shake. Shots, their shells and rockets, and crits never do: a horde would keep the
//   view shaking.
// - Only bossKill, down and the ultimate hold the picture: the hold delays the player's own
//   movement on screen.
// - The channels (scene, hud, sound) are named after the moment until their handlers say more.
//   The scene's (feel/scene.ts) never cover the screen and never flash.
// - A sound feedback has no range: sound.ts places it by the one distance rule every sound
//   keeps (earshot.ts), which a range would apply twice.
export const RECIPES: Record<Moment, Recipe> = {
  // This player's survivor lost health; intensity 1 is a quarter of their health in one frame.
  hurt: { cooldown: 120, feedbacks: [
    { kind: 'shake', trauma: 0.22 },
    { kind: 'scene', name: 'hurt' },
    { kind: 'hud', name: 'hurt' }, { kind: 'sound', name: 'hurt' },
  ] },
  // This player's survivor went down.
  down: { cooldown: 1000, feedbacks: [
    { kind: 'shake', trauma: 0.6 },
    { kind: 'hold', ms: 70 },
    { kind: 'scene', name: 'down' },
    { kind: 'sound', name: 'down' },
  ] },
  revived: { cooldown: 1000, feedbacks: [{ kind: 'sound', name: 'revived' }] },
  ownKill: { cooldown: 50, feedbacks: [{ kind: 'hud', name: 'ownKill' }, { kind: 'sound', name: 'ownKill' }] },
  // A boss died where this page sees it; a heavy one when this player finished it.
  bossKill: { cooldown: 1000, feedbacks: [
    { kind: 'shake', trauma: 0.7, range: 40 },
    { kind: 'kick', px: 4, range: 40 },
    { kind: 'hold', ms: 70, range: 30 },
    // A faint hard-hat yellow at the screen's edge only (feel/hud.ts), wherever the boss fell.
    { kind: 'flash', color: 0xd8a82a, alpha: 0.3, ms: 260 },
    { kind: 'scene', name: 'bossKill' }, { kind: 'hud', name: 'bossKill' }, { kind: 'sound', name: 'bossKill' },
  ] },
  crit: { cooldown: 50, feedbacks: [{ kind: 'sound', name: 'crit' }] },
  // A big blast: intensity by its kind (moments.ts), shaking only near the view, and a
  // kick only for the big ones close by.
  explosion: { cooldown: 40, feedbacks: [
    { kind: 'shake', trauma: 0.3, min: 0.3, range: 22 },
    { kind: 'kick', px: 3, min: 0.9, range: 14 },
  ] },
  // This player cast their ultimate.
  ultimate: { cooldown: 500, feedbacks: [
    { kind: 'shake', trauma: 0.35 },
    { kind: 'hold', ms: 60 },
    { kind: 'scene', name: 'ultimate' },
    { kind: 'hud', name: 'ultimate' }, { kind: 'sound', name: 'ultimate' },
  ] },
  structBuilt: { cooldown: 80, feedbacks: [{ kind: 'scene', name: 'structBuilt', range: 40 }, { kind: 'sound', name: 'structBuilt' }] },
  structHurt: { cooldown: 120, feedbacks: [{ kind: 'scene', name: 'structHurt', range: 40 }, { kind: 'sound', name: 'structHurt' }] },
  // A structure knocked down by the creeps (not sold).
  structLost: { cooldown: 300, feedbacks: [
    { kind: 'shake', trauma: 0.25, range: 18 },
    { kind: 'kick', px: 2, range: 12 },
    { kind: 'scene', name: 'structLost', range: 40 },
  ] },
  // The generator hit: the alarm anywhere, the shake only when the view is on it.
  coreHurt: { cooldown: 400, feedbacks: [
    { kind: 'shake', trauma: 0.2, range: 30 },
    { kind: 'hud', name: 'coreHurt' }, { kind: 'sound', name: 'coreHurt' },
  ] },
  upgrade: { cooldown: 150, feedbacks: [{ kind: 'scene', name: 'upgrade' }, { kind: 'hud', name: 'upgrade' }, { kind: 'sound', name: 'upgrade' }] },
  // The tick only for 50 gold or more at once: a wave's bounties never make it chatter.
  goldGained: { cooldown: 100, feedbacks: [{ kind: 'hud', name: 'goldGained' }, { kind: 'sound', name: 'goldGained', min: 1 }] },
  waveStart: { feedbacks: [{ kind: 'hud', name: 'waveStart' }, { kind: 'sound', name: 'waveStart' }] },
  waveClear: { feedbacks: [{ kind: 'scene', name: 'waveClear' }, { kind: 'hud', name: 'waveClear' }, { kind: 'sound', name: 'waveClear' }] },
  victory: { feedbacks: [{ kind: 'hud', name: 'victory' }, { kind: 'sound', name: 'victory' }] },
  defeat: { feedbacks: [{ kind: 'hud', name: 'defeat' }, { kind: 'sound', name: 'defeat' }] },
};
