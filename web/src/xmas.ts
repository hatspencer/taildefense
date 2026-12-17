// Christmas: from 14 to 26 December, both days in, by the player's own clock, the supply
// Huey brings a wrapped present instead of its olive crate (scene/heli.ts). No three.js here,
// so the node tests can load it alone.

// Whether d, a local date of any year, falls in the season.
export function xmasSeason(d: Date): boolean {
  return d.getMonth() === 11 && d.getDate() >= 14 && d.getDate() <= 26;
}

// The hash's &xmas flag: true for `&xmas` or `&xmas=1`, false for `&xmas=0`, null without it
// (the date decides).
export function xmasFlag(hash: string): boolean | null {
  const v = new URLSearchParams(hash.replace(/^#/, '')).get('xmas');
  return v === null ? null : v !== '0';
}

// Whether a drop that starts now brings the present: the flag if the page has one, else the date.
export function xmasNow(hash: string, now = new Date()): boolean {
  return xmasFlag(hash) ?? xmasSeason(now);
}
