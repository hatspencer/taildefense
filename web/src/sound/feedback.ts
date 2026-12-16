// The feel player's sound channel (feel/, docs/game-feel.md), as data: which of its names
// sound.ts answers and with which of the bank's sounds, and which it leaves silent because the
// frames' own sounds already answer them. test/feelsound.mts holds the two against the recipes.

// The moments sound.ts plays from the channel (Sound.feedback), and what each plays.
export const FEEL_SOUNDS: Record<string, readonly string[]> = {
  bossKill: ['bossFall'], crit: ['crit'], structHurt: ['knockWood', 'knockMetal'], structBuilt: ['settle'],
  goldGained: ['goldTick'], ultimate: ['ultCast'],
};

// Silent on the channel, heard already: hurt, down and revived (the survivor's voice), the own
// kill's knock, the generator's klaxon, the upgrade at the armory or on a structure, the sirens
// of a wave starting and clearing, and the end's cues (cues.ts).
export const FEEL_HEARD: ReadonlySet<string> = new Set([
  'hurt', 'down', 'revived', 'ownKill', 'coreHurt', 'upgrade', 'waveStart', 'waveClear', 'victory', 'defeat',
]);

// A button's press, plain and refused (Sound.press).
export const PRESS_SOUNDS = ['uiClick', 'uiRefused'] as const;
