// The Tab scoreboard's give row: what its buttons offer and why one cannot be pressed, on their
// own so test/scoreorder.mts can load them. No imports: Node runs the test on this file as it is.

// giveAmounts are the buttons' gold, from the gold you have: 50, 250 and half of it.
export function giveAmounts(mine: number): number[] { return [50, 250, Math.floor(mine / 2)]; }

// giveRefusal is why n gold cannot be given out of mine, as the host would say it (World.Give),
// or null when it can.
export function giveRefusal(n: number, mine: number): string | null {
  if (n < 1) return `not enough gold: have ${Math.floor(mine)}`;
  if (n > mine) return `not enough gold: need ${Math.floor(n)}, have ${Math.floor(mine)}`;
  return null;
}
