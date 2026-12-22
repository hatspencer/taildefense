// What the sounds remember of each structure slot (src/sound/slots.ts): a frame's struct
// arrays grow past 256 slots as a game goes on (the host's maxStructs is 4097), and a slot
// past the memory's first 256 must be remembered like any other, or whatever stands there
// sounds newly built (the hammer, a pylon switching on) on every frame.
// Run by `npm run check`.
import { type SlotFrame, Slots } from '../src/sound/slots.ts';

let bad = 0;
function want(what: string, got: unknown, wanted: unknown): void {
  if (got !== wanted) { console.error(`slots: ${what} is ${JSON.stringify(got)}, want ${JSON.stringify(wanted)}`); bad++; }
}

const TRACKS = 4;
function frame(n: number): SlotFrame {
  const f = {
    nStructs: n,
    sAlive: new Uint8Array(n).fill(1), sKind: new Uint8Array(n).fill(3), sLevel: new Uint8Array(n), sLv: new Uint8Array(n * TRACKS),
    sHp: new Uint16Array(n).fill(100), sMaxHp: new Uint16Array(n).fill(100),
    sOpen: new Uint8Array(n), sEvo: new Uint8Array(n), sTrap: new Uint8Array(n),
  };
  return f;
}

const N = 4097;
const s = new Slots(TRACKS);
const a = frame(N);
// The first frame: every slot is new.
want('slot 0 built in the first frame', s.built(a, 0), true);
want('slot 4096 built in the first frame', s.built(a, 4096), true);
s.remember(a);
// The same frame again: nothing is new, past slot 256 as well.
let built = 0;
for (let i = 0; i < N; i++) if (s.built(a, i)) built++;
want('slots built in a frame that changed nothing', built, 0);
want('slot 300 held', s.held(a, 300), true);

// A slot past 256 changes: sold (gone with most of its health), upgraded, another kind, a gate
// opened.
const b = frame(N);
b.sAlive = Uint8Array.from(a.sAlive as Uint8Array); (b.sAlive as Uint8Array)[1000] = 0;
(b.sLv as Uint8Array)[2000 * TRACKS + 1] = 1;
(b.sKind as Uint8Array)[3000] = 7;
(b.sOpen as Uint8Array)[4000] = 1;
want('slot 1000 held before it went', s.held(b, 1000), true);
want('slot 1000 health last frame', s.hpFrac[1000], 1);
want('slot 2000 level up', s.levelOf(b, 2000) > s.level[2000], true);
want('slot 3000 built as another kind', s.built(b, 3000), true);
want('slot 4000 was shut', s.open[4000], 0);
s.remember(b);
want('slot 1000 gone', s.alive[1000], 0);
want('slot 4000 open', s.open[4000], 1);

// Fewer slots: what is past the end is not held.
const c = frame(10);
s.remember(c);
want('slots after a smaller frame', s.n, 10);
want('slot 300 held after a smaller frame', s.held(a, 300), false);
s.reset();
want('slot 0 held after a reset', s.held(c, 0), false);

if (bad) { console.error(`slots: ${bad} failed`); process.exit(1); }
console.log('slots: ok');
