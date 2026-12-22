// Which of the game's keys a key press is, on whatever keyboard layout the player has, and what
// to print for one of them so the key shown is the key that works.
//
// The game names its keys as a US keyboard prints them: W A S D, Q, E, 1 to 0, [. A press is
// read, in this order:
//  1. W, A, S and D by position (KeyW...), so walking sits under the left hand on any layout
//     (ZQSD on AZERTY). input.ts does this before asking here.
//  2. The number row and the numpad by position: always a digit, whatever the layout types
//     there unshifted (AZERTY types &é"'(-è_çà, Czech +ěščřžýáí), since the HUD prints digits.
//  3. A key whose US letter the layout puts on a walking key (AZERTY's Q and Z, Dvorak's E) or
//     on no key at all ([ on AZERTY and QWERTZ, every letter on a Cyrillic layout) is that key:
//     the hotkey keeps its own position, where nothing else of the game's lives.
//  4. Otherwise by what the key types, when that is one of the game's keys, so R is R and Z is
//     Z on QWERTZ and Dvorak too.
//  5. Otherwise, a key typing nothing the game uses, by position, unless the layout is known to
//     type that key's US letter on another key: on a layout not yet known this is 3.
// label() is the other half: a key the layout types somewhere off the walking keys is printed
// as itself, a key read by position is printed as what that position types.
//
// What the layout types where comes from navigator.keyboard.getLayoutMap() where the browser
// has it (Chromium), and else from the presses themselves: each unshifted key press says what
// its key types, and once those single out one of the layouts below the rest is taken from it.

// The US keyboard's printing keys, by code, in the order of the layout strings below.
const CODES = [
  'Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal',
  'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight', 'Backslash',
  'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote',
  'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash',
];
// What each of CODES types unshifted on a few layouts: US first, then the ones guessed from a
// browser without the layout map.
export const LAYOUTS: Record<string, string> = {
  us: '`1234567890-=qwertyuiop[]\\asdfghjkl;\'zxcvbnm,./',
  azerty: '²&é"\'(-è_çà)=azertyuiop^$*qsdfghjklmùwxcvbn,;:!',
  qwertz: '^1234567890ß´qwertzuiopü+#asdfghjklöäyxcvbnm,.-',
  dvorak: '`1234567890[]\',.pyfgcrl/=\\aoeuidhtns-;qjkxbmwvz',
};
const US = new Map(CODES.map((c, i) => [c, [...LAYOUTS.us][i]]));
const US_CODE = new Map(CODES.map((c, i) => [[...LAYOUTS.us][i], c]));

// The walking keys, by code.
export const STEER_CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];

// Every letter and sign the game binds outside the number row (input.ts, controller.ts KEYS,
// the build bar's keys from the host's StructDef.Key): keep it in step with them.
const HOT = new Set([...'QFVRJKEGCBXZHTYNMPUL[']);

// The part of a KeyboardEvent read here, so tests can make one up.
export interface KeyPress {
  code: string; key: string; shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean;
  getModifierState?(k: string): boolean;
}

// A Latin letter or an ASCII sign: something worth printing on a key cap. A letter of another
// script is not, since those keyboards print the Latin letter too.
const printable = (ch: string): boolean => ch.length === 1 && (/^[\x21-\x7e]$/.test(ch) || /^\p{Script=Latin}$/u.test(ch));

export class Layout {
  private typed = new Map<string, string>(); // code → what it types unshifted, lower case
  private full = false; // typed holds the browser's whole layout map
  private guess: Map<string, string> | null = null; // a layout from LAYOUTS the presses fit

  // The browser's layout map, code → what it types.
  setMap(m: Iterable<[string, string]>): void {
    for (const [c, k] of m) if (k) this.typed.set(c, k.toLowerCase());
    this.full = true;
  }

  // What a press says about the layout: its key types its key, unshifted. Learnt over the map
  // too, so a layout switched mid-game catches up.
  learn(e: KeyPress): void {
    if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.getModifierState?.('AltGraph')) return;
    if ([...e.key].length !== 1 || !US.has(e.code)) return;
    this.typed.set(e.code, e.key.toLowerCase());
    if (!this.full) this.guessLayout();
  }

  // The first of LAYOUTS other than US that every letter learnt so far fits and US does not.
  private guessLayout(): void {
    const fits = (s: string) => {
      const t = [...s];
      for (const [c, k] of this.typed) if (/^\p{L}$/u.test(k) && t[CODES.indexOf(c)] !== k) return false;
      return true;
    };
    this.guess = null;
    if (fits(LAYOUTS.us)) return;
    for (const [name, s] of Object.entries(LAYOUTS)) {
      if (name === 'us' || !fits(s)) continue;
      const t = [...s];
      this.guess = new Map(CODES.map((c, i) => [c, t[i]]));
      return;
    }
  }

  // What a code types, '' when not known.
  private at(code: string): string { return this.typed.get(code) ?? this.guess?.get(code) ?? ''; }
  private known(): boolean { return this.full || this.guess !== null; }

  // The code that types ch (lower case), '' when none is known to.
  private where(ch: string): string {
    for (const [c, k] of this.typed) if (k === ch) return c;
    if (this.guess) for (const [c, k] of this.guess) if (k === ch && !this.typed.has(c)) return c;
    return '';
  }

  // Whether the game's key k (a US key's name) lives at its own position on this layout: its
  // letter is typed by a walking key, or by none at all.
  private displaced(k: string): boolean {
    const c = this.where(k.toLowerCase());
    return c ? STEER_CODES.includes(c) : this.known();
  }

  // The game's name for a press (rules 2 to 5 above): a US key's name in upper case, or the
  // key's own name for one that types nothing ('Shift', 'Tab', 'F1'...).
  name(e: KeyPress): string {
    const d = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
    if (d) return d[1];
    const pos = (US.get(e.code) ?? '').toUpperCase();
    if (HOT.has(pos) && this.displaced(pos)) return pos;
    const k = e.key, one = [...k].length === 1;
    if (!one && k !== 'Dead' && k !== 'Unidentified') return k;
    const label = one ? k.toUpperCase() : '';
    if (HOT.has(label)) return label;
    if (HOT.has(pos) && !this.where(pos.toLowerCase())) return pos;
    return label || k;
  }

  // What to print for the game's key k: what the player presses for it on this layout. Digits
  // and named keys are themselves; WASD is what those positions type.
  label(k: string): string {
    if (!US_CODE.has(k.toLowerCase()) || /^\d$/.test(k)) return k;
    const code = US_CODE.get(k.toLowerCase())!;
    if (!STEER_CODES.includes(code) && !this.displaced(k)) return k;
    const ch = this.at(code);
    return printable(ch) ? ch.toUpperCase() : k;
  }

  // The host's text naming a key ("press E by it", "open (E)") in what this layout prints for it.
  relabel(text: string): string {
    return text.replace(/(\bpress |\()([A-Z[])(?=[\s)]|$)/g, (_, p: string, k: string) => p + this.label(k));
  }

  // Fills the map from the browser's, where it has one; never waits more than a moment.
  async load(): Promise<void> {
    const kb = (navigator as unknown as { keyboard?: { getLayoutMap?: () => Promise<Iterable<[string, string]>> } }).keyboard;
    if (!kb?.getLayoutMap) return;
    try {
      const m = await Promise.race([kb.getLayoutMap(), new Promise<null>((r) => setTimeout(() => r(null), 500))]);
      if (m) this.setMap(m);
    } catch { /* not allowed here, e.g. in a frame: the presses teach it instead */ }
  }
}

// The page's keyboard.
export const keyboard = new Layout();

// The label of key k in a <kbd>, for the HUD's HTML.
export const kbd = (k: string): string => `<kbd>${keyboard.label(k).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)}</kbd>`;
