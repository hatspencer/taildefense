// A survivor's taunt as the pages hear it (src/sound/taunt.ts): two pages reading the same
// frames shout the same line in the same voice; the taunter's own page, which shouts on the
// key, does not shout again when the frame shows it; a survivor first seen, or a taunt seen
// too late, is not shouted; a listener out of earshot (src/sound/earshot.ts) does not hear it;
// and the lines come up evenly, never the same twice running. Run by `npm run check`.
import { earshot } from '../src/sound/earshot.ts';
import { TAUNT_HOLD, TAUNT_LINES, TAUNT_REACH, TauntEar, tauntLine, type Taunter } from '../src/sound/taunt.ts';

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`taunt: ${what}`); bad++; }
}

const survivor = (id: number, look: number, x: number, y: number): Taunter =>
  ({ id, x, y, look, emote: 0, emoteLeft: 0, taunts: 0 });
// The frame of the tick a taunt went off in: the count up, the emote fresh.
const taunt = (p: Taunter) => { p.taunts = (p.taunts + 1) & 255; p.emote = 1; p.emoteLeft = 1.6; };
const calm = (p: Taunter) => { p.emote = 0; p.emoteLeft = 0; };

// Two survivors, a man (body 0) and a woman (body 1), and two pages, one each.
const a = survivor(1, 0 << 7, 40, 40), b = survivor(2, 1 << 7, 44, 40);
const ps = [a, b];
const pageA = new TauntEar(), pageB = new TauntEar();
pageA.remember(ps, 2); pageB.remember(ps, 2);
want('nothing is shouted before anyone taunts', pageA.read(ps, 2, 1, 0).length === 0 && pageB.read(ps, 2, 2, 0).length === 0);

// A taunts: their page shouts on the key, then both pages read the frame showing it.
let now = 1000;
const own = pageA.local(a, now);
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
const ownB = pageB.local(b, now);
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
want('your taunt is shouted from the frame when it was not on the key', late.length === 1 && late[0].mine && late[0].line === tauntLine(1, a.taunts));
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
// others, never twice running, and the first taunts differ from survivor to survivor.
const count = new Array(TAUNT_LINES).fill(0);
let twice = 0, runs = 0;
const first = new Set<number>();
for (let id = 0; id < 32; id++) {
  first.add(tauntLine(id, 1));
  for (let n = 1; n <= 255; n++) {
    const l = tauntLine(id, n);
    want(`line in range: ${l}`, l >= 0 && l < TAUNT_LINES);
    count[l]++;
    if (n > 1) { runs++; if (l === tauntLine(id, n - 1)) twice++; }
  }
}
const total = count.reduce((s, c) => s + c, 0);
want(`each line about 1 in ${TAUNT_LINES}: ${count.join(' ')}`, count.every((c) => Math.abs(c / total - 1 / TAUNT_LINES) < 0.03));
want(`never the same line twice running: ${twice} of ${runs}`, twice === 0);
want(`survivors start on different lines: ${[...first].join(' ')}`, first.size === TAUNT_LINES);

if (bad) process.exit(1);
console.log(`taunt: every page the same line, the taunter's once, none out of earshot; lines ${count.join('/')} of ${total}, none twice running`);
