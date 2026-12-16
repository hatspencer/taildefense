// The HUD's rewards and near wins, on their own so a test can hold them (test/reward.mts): a
// find good enough for the team's banner, the local player's kill streak, and the team's best
// wave kept on this machine. No imports: Node runs the test on this file as it is.

// A find the host tagged rare or better: "ann found a Shotgun in a army truck  ·  jackpot",
// "bo took what lay on the shrine's altar: a Katana  ·  legendary" (internal/game/loot.go,
// landmarks.go, legend.go). who is the finder's name ('' when no player's name begins the
// note), what the rest of the note without the tag.
export interface BigFind { rarity: 'rare' | 'jackpot' | 'legendary'; who: string; what: string }

const TAG = /\s*·\s*(rare|jackpot|legendary)\s*$/i;

// bigFind reads a note into a find worth showing, or null. A chat line (level 3) and a warning
// (2) are never one. names are the players' names in the frame.
export function bigFind(text: string, level: number, names: readonly string[]): BigFind | null {
  if (level > 1) return null;
  const m = TAG.exec(text);
  if (!m) return null;
  const body = text.slice(0, m.index);
  let who = '';
  for (const n of names) if (n && n.length > who.length && body.startsWith(n + ' ')) who = n;
  return { rarity: m[1].toLowerCase() as BigFind['rarity'], who, what: body.slice(who ? who.length + 1 : 0) };
}

// The seconds between two kills that keep a streak going, as the kill knock's (sound.ts
// KILL_STREAK), and the seconds a broken streak takes to fade.
export const STREAK_GAP = 0.6, STREAK_FADE = 1;
// The streak the HUD starts showing.
export const STREAK_SHOWN = 5;

// Streak counts the local player's kills in quick succession: a kill within STREAK_GAP of the
// last adds to it, a later one starts a new one. Kills landing in one frame count each.
export class Streak {
  n = 0;
  at = -1e9; // seconds, of the last kill
  private kills = -1;

  // seen takes the player's kill count at time now (seconds); own says the kills are the
  // player's own doing (PF_FIRING, as the knock has it), else they only move the count on.
  seen(kills: number, own: boolean, now: number): void {
    const d = this.kills < 0 || kills < this.kills ? 0 : kills - this.kills;
    this.kills = kills;
    if (d <= 0 || !own) return;
    this.n = now - this.at < STREAK_GAP ? this.n + d : d;
    this.at = now;
  }

  // How strongly the counter shows at time now: 1 while the streak runs, fading to 0 over
  // STREAK_FADE once it has broken; 0 below STREAK_SHOWN.
  shown(now: number): number {
    if (this.n < STREAK_SHOWN) return 0;
    const over = now - this.at - STREAK_GAP;
    return over <= 0 ? 1 : Math.max(0, 1 - over / STREAK_FADE);
  }
}

// What a game's end says of the team's record: the best wave reached before this game (0 for
// none yet), and whether this one beat it.
export interface Record { before: number; best: boolean }

// The record's key: one per difficulty and game length (the wave target, 0 for endless).
export function recordKey(difficulty: number, lastWave: number): string { return `td.best.${difficulty}.${lastWave}`; }

// record compares wave with the best kept under key and keeps the better one. A storage that
// refuses is no record.
export function record(store: Pick<Storage, 'getItem' | 'setItem'> | null, key: string, wave: number): Record {
  let before = 0;
  try { before = Math.max(0, Number(store?.getItem(key)) || 0); } catch { /* storage blocked */ }
  const best = wave > before;
  if (best) try { store?.setItem(key, String(wave)); } catch { /* storage blocked */ }
  return { before, best };
}
