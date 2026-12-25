// The frame td writes for the page, read back with the page's decoder. frame-fixture.json is
// written by internal/web/frame_fixture_test.go: the bytes view.go encoded from a replica with
// every field set, and what the page should read from them in its own names and units. This
// decodes the bytes with src/protocol.ts's decodeFrame and compares field by field, so a
// layout change on one side only fails here. Run by `npm run check`.
//
// protocol.ts has const enums, which Node's type stripping does not take: bundle.mts builds it
// with esbuild, as the page is.
import { readFileSync } from 'node:fs';
import { load } from './bundle.mts';

const { Frame, decodeFrame, evacUncalled } = await load<typeof import('../src/protocol.ts')>('protocol.ts');

type Rec = Record<string, unknown>;
interface Fixture {
  frame: string;
  want: {
    header: Rec; players: Rec[]; sites: number[]; crates: Rec[]; guns: Rec[]; structs: Rec[]; creeps: Rec[];
    tracers: Rec[]; blasts: Rec[]; deaths: Rec[]; effects: Rec[]; notes: Rec[]; pings: Rec[];
  };
}

// How far a value may be from what td had, by the field's name: the wire's step. Every other
// field is exact.
const POS = 1 / 16 + 1e-6, BYTE = 1 / 255 + 1e-6, DECI = 0.1 + 1e-6;
const TOL: Record<string, number> = {
  x: POS, y: POS, cX: POS, cY: POS, tX0: POS, tY0: POS, tX1: POS, tY1: POS, bX: POS, bY: POS, dX: POS, dY: POS,
  eX0: POS, eY0: POS, eX: POS, eY: POS, evacX: POS, evacY: POS, bR: POS, eR: POS,
  aim: 2 * Math.PI / 65536, evacYaw: 2 * Math.PI / 65536,
  weatherAmt: BYTE, reload: BYTE, channel: BYTE, revived: BYTE, stamina: BYTE, ult: BYTE, open: BYTE, evacAlt: BYTE,
  artFrac: 1 / 31 + 1e-6,
  phaseLeft: 1, emoteLeft: DECI, offerLeft: DECI, deepLeft: DECI, lateLeft: DECI, tauntCool: DECI, buffLeft: DECI, abCool: DECI, heal: DECI, artCool: DECI, evacLeft: DECI, fixWait: DECI, coreWait: DECI,
  slow: 0.01 + 1e-6,
};

const fx = JSON.parse(readFileSync(new URL('./frame-fixture.json', import.meta.url), 'utf8')) as Fixture;
const bytes = Buffer.from(fx.frame, 'base64');
const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

let checked = 0, failed = 0;
function same(where: string, key: string, got: unknown, want: unknown): void {
  checked++;
  const tol = TOL[key] ?? 0;
  const ok = typeof want === 'number' && typeof got === 'number' ? Math.abs(got - want) <= tol : got === want;
  if (!ok) {
    failed++;
    if (failed <= 40) console.error(`frame: ${where}.${key} = ${String(got)}, want ${String(want)}`);
  }
}

// rec compares one record's fields against an object (src[key]) or, with i, the frame's arrays
// (src[key][i]; a list in the record is n to an index, src[key][i * n + j]).
function rec(where: string, want: Rec, src: Rec, i?: number): void {
  for (const [key, w] of Object.entries(want)) {
    const g = src[key];
    if (Array.isArray(w)) {
      const arr = g as ArrayLike<unknown>;
      const base = i === undefined ? 0 : i * w.length;
      w.forEach((v, j) => same(`${where}.${key}[${j}]`, key, arr[base + j], v));
    } else {
      same(where, key, i === undefined ? g : (g as ArrayLike<unknown>)[i], w);
    }
  }
}

const f = new Frame();
decodeFrame(buf, f);
const fr = f as unknown as Rec;
const w = fx.want;
rec('frame', w.header, fr);
w.players.forEach((p, i) => rec(`players[${i}]`, p, f.players[i] as unknown as Rec));
w.sites.forEach((v, i) => same(`sites[${i}]`, 'sites', f.sites[i], v));
same('frame', 'crates.length', f.crates.length, w.crates.length);
w.crates.forEach((c, i) => rec(`crates[${i}]`, c, (f.crates[i] ?? {}) as Rec));
same('frame', 'guns.length', f.guns.length, w.guns.length);
w.guns.forEach((g, i) => rec(`guns[${i}]`, g, (f.guns[i] ?? {}) as unknown as Rec));
for (const list of ['structs', 'creeps', 'tracers', 'blasts', 'deaths', 'effects'] as const) {
  w[list].forEach((r, i) => rec(`${list}[${i}]`, r, fr, i));
}
same('frame', 'notes.length', f.notes.length, w.notes.length);
w.notes.forEach((n, i) => rec(`notes[${i}]`, n, (f.notes[i] ?? {}) as Rec));
same('frame', 'pings.length', f.pings.length, w.pings.length);
w.pings.forEach((g, i) => rec(`pings[${i}]`, g, (f.pings[i] ?? {}) as Rec));

// The decoder reads the frame to its last byte and no further: a byte short, it throws.
let short = false;
try { decodeFrame(buf.slice(0, buf.byteLength - 1), new Frame()); } catch { short = true; }
same('frame', 'a byte short throws', short, true);

// A radio game lost to the call deadline: gone, the mast still at evacX, evacY (evacmode.go
// stepRadio). A Huey that came and went is off the map; a pad game is never uncalled.
{
  const radio = { evac: { mode: 'radio', mast: { x: 61.5, y: 232.5 } } }, pad = { evac: { mode: 'pad' } };
  same('evac', 'uncalled at the mast', evacUncalled(radio, { evac: 4, evacX: 61.5, evacY: 232.5 }), true);
  same('evac', 'gone off the map', evacUncalled(radio, { evac: 4, evacX: -20, evacY: 232.5 }), false);
  same('evac', 'radio open', evacUncalled(radio, { evac: 5, evacX: 61.5, evacY: 232.5 }), false);
  same('evac', 'a pad game', evacUncalled(pad, { evac: 4, evacX: 61.5, evacY: 232.5 }), false);
}

if (failed > 0) {
  console.error(`frame: ${failed} of ${checked} fields differ from what td encoded`);
  process.exit(1);
}
console.log(`frame: ${checked} fields read as td wrote them`);
