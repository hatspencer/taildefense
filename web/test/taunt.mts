// A survivor's taunt as the pages hear it (src/sound/taunt.ts): two pages reading the same
// frames shout the same line in the same voice; the taunter's own page, which shouts on the
// key, does not shout again when the frame shows it; a survivor first seen, or a taunt seen
// too late, is not shouted; a listener out of earshot (src/sound/earshot.ts) does not hear it;
// and the lines come up evenly, never the same twice running. A line chosen on the wheel is
// that line on every page, once on the taunter's, unless their player has it off. A survivor shouts only the lines
// their player left on (TAUNTS): with every line on the walk is the one before there was a
// choice, with the default the two left off never come up, and with none a taunt is silent,
// on the taunter's own key too. Run by `npm run check`.
import { earshot } from '../src/sound/earshot.ts';
import { ALL_TAUNT_LINES, DEFAULT_TAUNT_LINES, TAUNT_HOLD, TAUNT_LINES, TAUNT_REACH, TauntEar, tauntLine, type Taunter } from '../src/sound/taunt.ts';

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`taunt: ${what}`); bad++; }
}

const survivor = (id: number, look: number, x: number, y: number): Taunter =>
  ({ id, x, y, look, emote: 0, emoteLeft: 0, taunts: 0, tauntLines: ALL_TAUNT_LINES, tauntLine: 0 });
// The frame of the tick a taunt went off in: the count up, the emote fresh, the line chosen
// (i+1 for line i, 0 for the walk) as the host keeps it.
const taunt = (p: Taunter, chosen = 0) => { p.taunts = (p.taunts + 1) & 255; p.emote = 1; p.emoteLeft = 1.6; p.tauntLine = chosen; };
const calm = (p: Taunter) => { p.emote = 0; p.emoteLeft = 0; };

// Two survivors, a man (body 0) and a woman (body 1), and two pages, one each.
const a = survivor(1, 0 << 7, 40, 40), b = survivor(2, 1 << 7, 44, 40);
const ps = [a, b];
const pageA = new TauntEar(), pageB = new TauntEar();
pageA.remember(ps, 2); pageB.remember(ps, 2);
want('nothing is shouted before anyone taunts', pageA.read(ps, 2, 1, 0).length === 0 && pageB.read(ps, 2, 2, 0).length === 0);

// A taunts: their page shouts on the key, then both pages read the frame showing it.
let now = 1000;
const own = pageA.local(a, now)!;
taunt(a);
const onA = pageA.read(ps, 2, 1, now + 80), onB = pageB.read(ps, 2, 2, now + 80);
want(`the taunter's page shouts once, on the key: ${onA.length} more from the frame`, onA.length === 0);
want(`the other page shouts it: ${onB.length}`, onB.length === 1 && onB[0].id === 1 && !onB[0].mine);
want(`both pages pick the same take: ${own.name}#${own.line} and ${onB[0]?.name}#${onB[0]?.line}`,
  onB.length === 1 && onB[0].name === own.name && onB[0].line === own.line);
want(`a man shouts in a man's voice: ${own.name}`, own.name === 'shout_m');
want('the next frame, the emote still on, shouts nothing', pageA.read(ps, 2, 1, now + 130).length === 0 && pageB.read(ps, 2, 2, now + 130).length === 0);
calm(a);

// B taunts, and A's page hears B's (a woman's) line as B's page plays it.
now += 13000;
const ownB = pageB.local(b, now)!;
taunt(b);
const heardB = pageA.read(ps, 2, 1, now + 60);
const againB = pageB.read(ps, 2, 2, now + 60).length;
want(`B's page shouts once: ${againB} more`, againB === 0);
want(`A hears B's line in a woman's voice: ${heardB[0]?.name}#${heardB[0]?.line}, B's own ${ownB.name}#${ownB.line}`,
  heardB.length === 1 && heardB[0].name === 'shout_f' && heardB[0].line === ownB.line);
calm(b);

// A page that did not shout on the key (the sound not yet started) shouts from the frame.
now += 13000;
taunt(a);
const late = pageA.read(ps, 2, 1, now);
want('your taunt is shouted from the frame when it was not on the key', late.length === 1 && late[0].mine && late[0].line === tauntLine(1, a.taunts, a.tauntLines));
calm(a);
// A key whose taunt the host refused stands in for nothing once the hold is past.
now += 13000;
pageA.local(a, now);
taunt(a);
want('a frame showing a taunt long after the key shouts it', pageA.read(ps, 2, 1, now + TAUNT_HOLD + 10).length === 1);
calm(a);

// A page that joins, or rejoins, and first sees A mid-taunt does not shout it; nor does a
// page that reads a taunt only once its shout is stale (a stall).
now += 13000;
taunt(a);
const joiner = new TauntEar();
joiner.remember(ps, 2);
want('a joining page does not shout a taunt already under way', joiner.read(ps, 2, 3, now).length === 0);
const fresh = new TauntEar();
want('a survivor first seen in a read is not shouted', fresh.read(ps, 2, 3, now).length === 0);
calm(a);
taunt(a);
a.emoteLeft = 0.4;
want('a taunt read too late is not shouted', fresh.read(ps, 2, 3, now).length === 0);
calm(a);

// Out of earshot: 200 tiles from the camera's point at its usual height (30), the shout is not
// heard; a few tiles away it is loud, and further off it fades.
const far = earshot(200, 30, 0.9, TAUNT_REACH), near = earshot(5, 30, 0.9, TAUNT_REACH), mid = earshot(60, 30, 0.9, TAUNT_REACH);
want('a listener 200 tiles off does not hear it', far === null);
want(`a listener 5 tiles off does: ${near?.vol}`, near !== null && near.vol > 0.5);
want(`one 60 tiles off hears it fainter: ${mid?.vol}`, mid !== null && near !== null && mid.vol < near.vol / 3);

// The lines: over 32 survivors and 255 taunts each, every line comes up about as often as the
// others, never twice running; over 64, the first taunts start on every line.
const count = new Array(TAUNT_LINES).fill(0);
let twice = 0, runs = 0;
const first = new Set<number>();
for (let id = 0; id < 32; id++) {
  first.add(tauntLine(id, 1, ALL_TAUNT_LINES));
  for (let n = 1; n <= 255; n++) {
    const l = tauntLine(id, n, ALL_TAUNT_LINES);
    want(`line in range: ${l}`, l >= 0 && l < TAUNT_LINES);
    count[l]++;
    if (n > 1) { runs++; if (l === tauntLine(id, n - 1, ALL_TAUNT_LINES)) twice++; }
  }
}
// Fourteen lines take more than 32 survivors to show every start: 64 do.
for (let id = 32; id < 64; id++) first.add(tauntLine(id, 1, ALL_TAUNT_LINES));
const total = count.reduce((s, c) => s + c, 0);
want(`each line about 1 in ${TAUNT_LINES}: ${count.join(' ')}`, count.every((c) => Math.abs(c / total - 1 / TAUNT_LINES) < 0.03));
want(`never the same line twice running: ${twice} of ${runs}`, twice === 0);
want(`survivors start on different lines: ${[...first].join(' ')}`, first.size === TAUNT_LINES);

// The first eight lines on (every line there was then) is the walk as it was before there was a
// choice, for every id and count.
function oldWalk(id: number, n: number): number {
  const mix = (x: number) => {
    x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
    x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
    return (x ^ (x >>> 16)) >>> 0;
  };
  let line = mix(id + 0x51ed27) % 8;
  for (let k = 1; k <= (n & 255); k++) line = (line + 1 + (mix((id << 8) | k) & 1)) % 8;
  return line;
}
let moved = 0;
for (let id = 0; id < 256; id++) for (let n = 0; n < 256; n++) if (tauntLine(id, n, 0xff) !== oldWalk(id, n)) moved++;
want(`the first eight lines on walk as before: ${moved} of 65536 differ`, moved === 0);

// Under any mask: only lines on come up; three or more on, never twice running; two take
// turns; one is always that one; none is no line. Every mask of the first eight lines, and
// one in seven of the rest.
const ones = (m: number) => { let c = 0; for (let i = 0; i < TAUNT_LINES; i++) if (m & (1 << i)) c++; return c; };
let offLine = 0, repeat = 0, stuck = 0;
for (let m = 0; m <= ALL_TAUNT_LINES; m += m < 256 ? 1 : 7) {
  for (let id = 0; id < 12; id++) {
    let prev = -2;
    for (let n = 1; n <= 255; n++) {
      const l = tauntLine(id, n, m);
      if (m === 0) { if (l !== -1) offLine++; continue; }
      if (l < 0 || !(m & (1 << l))) offLine++;
      if (ones(m) >= 2 && l === prev) { if (ones(m) >= 3) repeat++; else stuck++; }
      prev = l;
    }
  }
}
want(`only lines on are shouted, none with none on: ${offLine} off`, offLine === 0);
want(`three or more on, never the same twice running: ${repeat}`, repeat === 0);
want(`two on take turns: ${stuck} repeats`, stuck === 0);

// The default: the twelve lines, about evenly, never "Fuck you!" (0) or "Star Warz is overrated!"
// (4), never twice running.
const dcount = new Array(TAUNT_LINES).fill(0);
let dtwice = 0;
for (let id = 0; id < 32; id++) {
  for (let n = 1; n <= 255; n++) {
    const l = tauntLine(id, n, DEFAULT_TAUNT_LINES);
    dcount[l]++;
    if (n > 1 && l === tauntLine(id, n - 1, DEFAULT_TAUNT_LINES)) dtwice++;
  }
}
const dtotal = dcount.reduce((s, c) => s + c, 0);
want(`the default never shouts lines 0 and 4: ${dcount.join(' ')}`, dcount[0] === 0 && dcount[4] === 0);
want(`the default's twelve come up about 1 in 12: ${dcount.join(' ')}`, [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13].every((i) => Math.abs(dcount[i] / dtotal - 1 / 12) < 0.03));
want(`the default never shouts a line twice running: ${dtwice}`, dtwice === 0);

// Every line off: the taunter's key shouts nothing, nor does the frame on any page; the emote
// is still in the frame (the host still pulls the creeps), only silent.
const mute = survivor(4, 0, 50, 50), other = survivor(5, 1 << 7, 52, 50);
mute.tauntLines = 0;
const both = [mute, other];
const muteEar = new TauntEar(), otherEar = new TauntEar();
muteEar.remember(both, 2); otherEar.remember(both, 2);
now += 13000;
want('the own key with every line off shouts nothing', muteEar.local(mute, now) === null);
taunt(mute);
want('nor does the frame on the taunter\'s page', muteEar.read(both, 2, 4, now + 50).length === 0);
want('nor on another page', otherEar.read(both, 2, 5, now + 50).length === 0);
calm(mute);
// One line on: that line, on the key and on the other page alike.
mute.tauntLines = 1 << 13;
now += 13000;
const one = muteEar.local(mute, now);
taunt(mute);
const heardOne = otherEar.read(both, 2, 5, now + 50);
want(`one line on is that line: ${one?.line} and ${heardOne[0]?.line}`, one?.line === 13 && heardOne.length === 1 && heardOne[0].line === 13);
calm(mute);

// A line chosen on the wheel: the taunter's page shouts it on the key, once, and the other page
// the same line from the frame, whatever the walk would have picked. Then a taunt with no
// choice is the walk again on both.
{
  const c = survivor(6, 0, 60, 60), d = survivor(7, 1 << 7, 62, 60);
  const two = [c, d], cEar = new TauntEar(), dEar = new TauntEar();
  cEar.remember(two, 2); dEar.remember(two, 2);
  for (const line of [11, 3, 11]) {
    now += 13000;
    const mine = cEar.local(c, now, line);
    taunt(c, line + 1);
    const again = cEar.read(two, 2, 6, now + 50), heard = dEar.read(two, 2, 7, now + 50);
    want(`a chosen line ${line} on the key: ${mine?.line}`, mine?.line === line && mine.mine);
    want(`the chosen line is not shouted again on the taunter's page: ${again.length}`, again.length === 0);
    want(`the other page shouts the chosen line ${line}: ${heard[0]?.line}`, heard.length === 1 && heard[0].line === line);
    calm(c);
  }
  now += 13000;
  const walk = cEar.local(c, now);
  taunt(c, 0);
  const heard = dEar.read(two, 2, 7, now + 50);
  want(`no choice after a chosen line is the walk on both: ${walk?.line}, ${heard[0]?.line}, walk ${tauntLine(6, c.taunts, c.tauntLines)}`,
    walk?.line === tauntLine(6, c.taunts, c.tauntLines) && heard[0]?.line === walk?.line);
  calm(c);
  // A chosen line the frame says is off in the mask (an older page's choice): the walk.
  c.tauntLines = DEFAULT_TAUNT_LINES;
  now += 13000;
  taunt(c, 1);
  const off = dEar.read(two, 2, 7, now + 50);
  want(`a chosen line off in the mask is the walk: ${off[0]?.line}`, off.length === 1 && off[0].line === tauntLine(6, c.taunts, c.tauntLines));
  calm(c);
}

if (bad) process.exit(1);
console.log(`taunt: every page the same line, the taunter's once, none out of earshot; lines ${count.join('/')} of ${total}, none twice running`);
