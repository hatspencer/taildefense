// What a find was, for its sound. A find's blast (BlastKind.Loot) says only where and how big;
// the host announces in the same frame what was found, in a note to everyone ("ann found 120
// gold in a car wreck", "bo raided an overrun outpost: a Shotgun, 300 gold, ..."), the notes in
// the order their blasts were made. findSounds reads those notes into the sound each find
// plays, so every page hears the same thing for it, the finder's and everyone else's.

// The sound of a find, by what it held, the most telling thing first: a supply crate levered
// open, a jackpot or a legendary blade, a gun, parts or kit (weapon parts, armour, boots, a
// manual: every upgrade is noted with an arrow, "→ 2"), a medical kit, else gold. '' is a
// blast that is no find: the supply crate landing, which has its own sound.
export type FindSound = 'lootCrate' | 'jackpot' | 'lootGun' | 'lootParts' | 'lootMed' | 'lootGold' | 'lootFound' | '';

// How each kind of search is announced: what comes after one of these is what was found.
const VERBS = [
  ' opened the supply crate: ', ' found ', ' raided an overrun outpost: ', " got into the crashed plane's hold: ",
  ' cleaned out the gas station: ', " took what lay on the shrine's altar: ", " robbed the cemetery's crypt: ",
  " emptied the military base's armoury: ", ' turned out the radio bunker: ',
];
const LANDED = 'the supply crate is down';

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// findSound is the sound of the find a note announces, or null if the note announces none.
// guns are the weapons' names (the welcome's weapons[k].name).
export function findSound(text: string, level: number, guns: readonly string[]): FindSound | null {
  // A player's chat line is never an announcement, whatever it says.
  if (level > 1) return null;
  const t = text.toLowerCase();
  if (t.startsWith(LANDED)) return '';
  // The first of them after the finder's name.
  let at = -1, verb = '';
  for (const v of VERBS) {
    const i = t.indexOf(v);
    if (i > 0 && (at < 0 || i < at)) { at = i; verb = v; }
  }
  if (at < 0) return null;
  if (verb === VERBS[0]) return 'lootCrate';
  const what = t.slice(at + verb.length);
  if (/·\s*(jackpot|legendary)\s*$/.test(what)) return 'jackpot';
  // A gun handed over: "a Shotgun", "an SMG with damage 2", "a second pistol: dual pistols";
  // not "Shotgun parts (damage → 2)".
  for (const g of guns) {
    if (g && new RegExp(`(^|[\\s,:])(a|an|second) ${escape(g.toLowerCase())}(?! parts| whetstones)(\\b|$)`).test(what)) return 'lootGun';
  }
  if (what.includes('→')) return 'lootParts';
  if (what.includes('medkit') || what.includes('patched up')) return 'lootMed';
  if (/\d+ gold/.test(what)) return 'lootGold';
  return 'lootFound';
}

// findTiers is how good each find a frame's notes announce was, in the order of its loot
// blasts, for how the scene reveals it (scene/effects.ts): 0 common, 1 good, 2 rare, 3 a
// jackpot or a legendary blade, -1 a loot blast that is no find (the supply crate landing).
// The roll is the host's: this only reads what its note said.
export function findTiers(notes: readonly { level: number; text: string }[]): number[] {
  const out: number[] = [];
  for (const n of notes) {
    const s = findSound(n.text, n.level, []);
    if (s === null) continue;
    const t = n.text.toLowerCase();
    out.push(s === '' ? -1 : /·\s*(jackpot|legendary)\s*$/.test(t) ? 3 : /·\s*rare\s*$/.test(t) ? 2 : n.level >= 1 ? 1 : 0);
  }
  return out;
}

// findSounds is the sound of each find announced in a frame's notes, in order: the n-th is the
// frame's n-th loot blast's.
export function findSounds(notes: readonly { level: number; text: string }[], guns: readonly string[]): FindSound[] {
  const out: FindSound[] = [];
  for (const n of notes) {
    const s = findSound(n.text, n.level, guns);
    if (s !== null) out.push(s);
  }
  return out;
}
