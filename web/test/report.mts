// The field report's record (src/hud/report.ts): the best wave kept per difficulty and game
// length. Run by `npm run check`.
import { record, recordKey } from '../src/hud/report.ts';

let bad = 0;
function eq(what: string, got: unknown, want: unknown): void {
  if (JSON.stringify(got) !== JSON.stringify(want)) { console.error(`report: ${what} is ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); bad++; }
}

const kept = new Map<string, string>();
const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } };
const k = recordKey(1, 20);
eq('first game', record(store, k, 7), { before: 0, best: true });
eq('worse', record(store, k, 5), { before: 7, best: false });
eq('beaten', record(store, k, 9), { before: 7, best: true });
eq('kept', kept.get(k), '9');
eq('another length', record(store, recordKey(1, 0), 3), { before: 0, best: true });
eq('no storage', record(null, k, 3), { before: 0, best: true });

if (bad) process.exit(1);
console.log('report: ok');
