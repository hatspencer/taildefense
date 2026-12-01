// The field report's ranking and its MVP, on their own so the report (score.ts), the end cue
// (sound/cues.ts) and the test that holds the host's port to them (test/mvp.mts, against
// internal/netplay/soundbite.go through test/mvp-fixture.json) all go by the one rule. No imports:
// Node runs the test on this file as it is.

// What the ranking reads of a player, as the frame carries it.
export interface Standing { id: number; flags: number; kills: number; damage: number }

// PF_CONNECTED in protocol.ts, which Node cannot load for its const enums.
const CONNECTED = 1;

// byStanding orders the report's rows: those still here first, then by kills, then by damage;
// Array.prototype.sort is stable, so an exact tie keeps the frame's order.
export function byStanding(a: Standing, b: Standing): number {
  return (b.flags & CONNECTED) - (a.flags & CONNECTED) || b.kills - a.kills || b.damage - a.damage;
}

// mvpScore is what the MVP is chosen by: kills, with damage dealt to break a tie.
export function mvpScore(p: Standing): number { return p.kills + p.damage / 1e9; }

// mvp is the report's MVP: of the players ranked by byStanding, the first with the highest
// mvpScore, if that is more than nothing; null when nobody did anything.
export function mvp<T extends Standing>(ps: readonly T[]): T | null {
  return bestOf([...ps].sort(byStanding), mvpScore);
}

// bestOf is the first of rows with the highest v, if that is more than nothing.
export function bestOf<T>(rows: readonly T[], v: (r: T) => number): T | null {
  return rows.reduce<T | null>((b, r) => (v(r) > (b ? v(b) : 0) ? r : b), null);
}
