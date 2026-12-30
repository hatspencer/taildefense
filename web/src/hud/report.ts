// The team's best wave kept on this machine, for the field report, on its own so a test can hold
// it (test/report.mts). No imports: Node runs the test on this file as it is.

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
