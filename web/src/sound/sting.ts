// pickSting chooses which of a cue's recordings plays (the wave's start has several stings,
// cues.ts): one of those ready at random, never the one played last when there is another, the
// rule samples.ts's takes go by. null when none is ready. No imports: test/sting.mts runs it.
export function pickSting<T>(ready: readonly T[], last: T | null, rnd: () => number = Math.random): T | null {
  const from = ready.length > 1 ? ready.filter((s) => s !== last) : ready;
  if (!from.length) return null;
  return from[Math.min(from.length - 1, Math.floor(rnd() * from.length))];
}
