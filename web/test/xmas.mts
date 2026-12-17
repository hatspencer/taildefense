// The supply drop's Christmas present: in season from 14 to 26 December, both days in, by the
// player's local clock, any year; the hash's &xmas flag forces it either way
// (src/xmas.ts). Run by `npm run check`.
import { load } from './bundle.mts';

const { xmasSeason, xmasFlag, xmasNow } = await load<typeof import('../src/xmas.ts')>('xmas.ts');

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { bad++; console.error(`xmas: ${what}`); }
}

// Local dates, month counted from 0 as Date has it.
const at = (y: number, m: number, d: number, h = 0, mi = 0, s = 0) => new Date(y, m, d, h, mi, s);
const cases: [string, Date, boolean][] = [
  ['13 Dec 2026 23:59:59', at(2026, 11, 13, 23, 59, 59), false],
  ['14 Dec 2026 00:00', at(2026, 11, 14), true],
  ['17 Dec 2026 12:00', at(2026, 11, 17, 12), true],
  ['26 Dec 2026 23:59:59', at(2026, 11, 26, 23, 59, 59), true],
  ['27 Dec 2026 00:00', at(2026, 11, 27), false],
  ['20 Jun 2026', at(2026, 5, 20, 12), false],
  ['20 Nov 2026', at(2026, 10, 20, 12), false],
  ['14 Jan 2027', at(2027, 0, 14), false],
  ['14 Dec 2031 00:00', at(2031, 11, 14), true],
  ['26 Dec 1999 23:59:59', at(1999, 11, 26, 23, 59, 59), true],
  ['27 Dec 1999 00:00', at(1999, 11, 27), false],
];
for (const [name, d, w] of cases) want(`${name}: got ${xmasSeason(d)}, want ${w}`, xmasSeason(d) === w);

const flags: [string, boolean | null][] = [
  ['#demo', null], ['#demo&xmas', true], ['#lab=huey&xmas=1&nohud', true], ['#lab=huey&xmas=0', false], ['tok&xmas=0', false], ['', null],
];
for (const [hash, w] of flags) want(`flag of '${hash}': got ${xmasFlag(hash)}, want ${w}`, xmasFlag(hash) === w);

const june = at(2026, 5, 20), dec = at(2026, 11, 20);
want('no flag in June: the olive crate', xmasNow('#demo', june) === false);
want('no flag on 20 December: the present', xmasNow('#demo', dec) === true);
want('&xmas in June: the present', xmasNow('#demo&xmas', june) === true);
want('&xmas=0 on 20 December: the olive crate', xmasNow('#demo&xmas=0', dec) === false);

if (bad > 0) process.exit(1);
console.log(`xmas: ${cases.length} dates and ${flags.length} flags as they should be`);
