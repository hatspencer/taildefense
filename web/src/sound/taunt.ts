// A survivor's taunt as every page hears it: the same line in the same voice, wherever it is
// heard. The host counts each survivor's taunts (a frame's `taunts`, wrapping at 256) and says
// nothing of the line; every page picks it from the survivor's id and that count, so no two
// pages can disagree, and the taunter's own page, which shouts at once on the key rather than a
// round trip later, picks the one its next count will bring. A page hears a taunt when the
// count moves, never on the first sight of a survivor (a join, a rejoin, a new game), and only
// while the shout is fresh, so a frame that comes in long after a stall does not shout late.
// Each player picks which lines their survivor shouts (their TAUNTS setting, a frame's
// `tauntLines`), and every page walks over those lines only; with none on, the taunt is silent
// everywhere, the taunter's own page included, though the emote still plays.
// Nothing here touches the audio: sound.ts plays what it says. Checked by test/taunt.mts.

// The lines, fifteen, one take of shout_m / shout_f each (samples/impacts.ts), in file order, as
// internal/game/taunts.go has them (internal/web/taunts_test.go holds the two the same):
//   0 "Fuck you!"
//   1 "I like turtles!"
//   2 "What is your name?"
//   3 "'Cause I'm a creep, I'm a weirdo..." (sung)
//   4 "Star Warz is overrated!"
//   5 "Brother, eww!"
//   6 "Stop right there, criminal scum!"
//   7 "I declare bankruptcy!"
//   8 "Put that cookie down!"
//   9 "It's Britney, bitch!"
//   10 "Merry Christmas, you filthy animal!"
//   11 "English, motherfucker, do you speak it?"
//   12 "Back to the lobby, Bobby!"
//   13 "Loot or shoot, that is the question."
//   14 "Boom, headshot!"
export const TAUNT_LINES = 15;
// A mask of lines, bit i for line i: every line, and the lines of a survivor whose player chose
// none (all but "Fuck you!" and "Star Warz is overrated!"), game.DefaultTauntLines.
export const ALL_TAUNT_LINES = 0x7fff;
export const DEFAULT_TAUNT_LINES = 0x7fee;
// The seconds left of the taunt's emote (1.6 at the start) below which it is too old to shout.
export const TAUNT_FRESH = 1;
// How long a shout played on the key stands in for the frame's, in ms: past it the host most
// likely refused the taunt, and a taunt the frames show after all is shouted as usual.
export const TAUNT_HOLD = 1500;
// How loud the shout is at its survivor, and how far it carries (Sound.place's reach, as a
// blast's): another survivor's taunt is placed and fades with distance like their gunfire.
export const TAUNT_LOUD = 0.9, TAUNT_REACH = 1.5;

// What a taunt needs of a survivor: a frame's Player is one.
export interface Taunter {
  id: number; x: number; y: number; look: number;
  emote: number; emoteLeft: number; taunts: number; tauntLines: number;
}

// A taunt to play: the recording set's name (voice), the take (line) and who and where.
export interface Shout { id: number; x: number; y: number; name: string; line: number; mine: boolean }

function mix(x: number): number {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

// The lines on in the mask tauntLine walks, kept to spare an array a taunt.
const on = new Uint8Array(TAUNT_LINES);

// tauntLine is the line survivor id shouts on the taunt that brings their count to n, of the
// lines on in their mask, or -1 with none on: a walk over those lines from a start of their
// own, one or two lines on at each taunt by a hash of the id and the count, so with three or
// more on a survivor never shouts the same line twice running (but across the wrap from 255 to
// 0) and the order is no plain round. Two lines on take turns, one is always that one. With
// the first eight lines on, the walk is the one pages took before there was a choice.
export function tauntLine(id: number, n: number, lines: number): number {
  let m = 0;
  for (let i = 0; i < TAUNT_LINES; i++) if (lines & (1 << i)) on[m++] = i;
  if (m === 0) return -1;
  let at = mix(id + 0x51ed27) % m;
  for (let k = 1; k <= (n & 255); k++) at = (at + (m > 2 ? 1 + (mix((id << 8) | k) & 1) : 1)) % m;
  return on[at];
}

// A survivor's voice from their look: body 0 a man's, 1 a woman's, else by their id.
export function voice(p: { id: number; look: number }): 'm' | 'f' {
  const body = (p.look >> 7) & 3;
  return body === 0 ? 'm' : body === 1 ? 'f' : p.id % 2 ? 'f' : 'm';
}

// The shout of p's taunt n, none when p has every line off.
function shout(p: Taunter, n: number, mine: boolean): Shout | null {
  const line = tauntLine(p.id, n, p.tauntLines);
  return line < 0 ? null : { id: p.id, x: p.x, y: p.y, name: 'shout_' + voice(p), line, mine };
}

export class TauntEar {
  // Each survivor's count in the last frame read, -1 for one not seen yet.
  private seen = new Int16Array(256).fill(-1);
  // The count the shout played on the key was for, and when, ms.
  private ownN = -1;
  private ownAt = 0;

  // A new game, or a rejoin: every survivor is new again.
  forget(): void { this.seen.fill(-1); this.ownN = -1; }

  // Takes in a frame's counts without shouting, as the first frame of a game is.
  remember(ps: readonly Taunter[], n: number): void {
    for (let i = 0; i < n; i++) this.seen[ps[i].id] = ps[i].taunts;
  }

  // The shout of your taunt on the key, by the count it will bring, none with every line off;
  // the frame showing it is then not shouted again.
  local(me: Taunter, now: number): Shout | null {
    this.ownN = (me.taunts + 1) & 255;
    this.ownAt = now;
    return shout(me, this.ownN, true);
  }

  // The taunts a frame shows begun since the last frame read, you is the page's own id.
  read(ps: readonly Taunter[], n: number, you: number, now: number): Shout[] {
    const out: Shout[] = [];
    for (let i = 0; i < n; i++) {
      const p = ps[i], was = this.seen[p.id];
      this.seen[p.id] = p.taunts;
      if (was < 0 || was === p.taunts) continue;
      // Emote 1 is the taunt's.
      if (p.emote !== 1 || p.emoteLeft < TAUNT_FRESH) continue;
      const mine = p.id === you;
      if (mine && p.taunts === this.ownN && now - this.ownAt < TAUNT_HOLD) { this.ownN = -1; continue; }
      const s = shout(p, p.taunts, mine);
      if (s) out.push(s);
    }
    return out;
  }
}
