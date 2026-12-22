// The wave's sting (src/sound/sting.ts, played by cues.ts): never the same one twice running,
// every one comes up, one alone always plays, none gives nothing, and a sting played last that
// has since gone (or never decoded) does not stop the others. Run by `npm run check`.
import { pickSting } from '../src/sound/sting.ts';

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`sting: ${what}`); bad++; }
}

// A seeded generator, so a failure repeats.
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

const four = ['waveStart', 'waveStart2', 'waveStart3', 'waveStart4'];
const seen = new Map<string, number>();
let last: string | null = null, repeats = 0;
for (let i = 0; i < 4000; i++) {
  const s: string | null = pickSting(four, last, rnd);
  if (s === null) { want('four ready gave nothing', false); break; }
  if (s === last) repeats++;
  seen.set(s, (seen.get(s) ?? 0) + 1);
  last = s;
}
want(`the same sting twice running ${repeats} times`, repeats === 0);
for (const s of four) {
  const n = seen.get(s) ?? 0;
  // Each of four comes up a third of the time after each of the others: about 1000 of 4000.
  want(`${s} came up ${n} times of 4000`, n > 800 && n < 1200);
}

// Two: they take turns.
let ab: string | null = 'a';
for (let i = 0; i < 20; i++) { const s: string | null = pickSting(['a', 'b'], ab, rnd); want(`two did not alternate: ${ab} then ${s}`, s !== null && s !== ab); ab = s; }

// One alone always plays, even when it was the last.
for (let i = 0; i < 20; i++) want('one alone did not play', pickSting(['waveStart'], 'waveStart', rnd) === 'waveStart');
want('one alone did not play the first time', pickSting(['waveStart3'], null, rnd) === 'waveStart3');

// None: nothing.
want('none gave something', pickSting([], null, rnd) === null && pickSting([], 'waveStart', rnd) === null);

// The last one is no longer among those ready: any of the others.
want('a last sting not ready stopped the pick', ['waveStart', 'waveStart2'].includes(pickSting(['waveStart', 'waveStart2'], 'waveStart4', rnd) ?? ''));

// rnd at its top (just under 1) stays in range.
want('rnd near 1 went out of range', pickSting(four, null, () => 0.9999999) === 'waveStart4');

if (bad) process.exit(1);
console.log('sting: ok');
