// Which of the game's keys a press is, and what the HUD prints for one (src/keys.ts), on US
// QWERTY, French AZERTY, German QWERTZ, Dvorak and Russian ЙЦУКЕН: each with the browser's
// layout map (Chromium) and without it, learning from the presses (Firefox, Safari). Run by
// `npm run check`.
import { LAYOUTS, Layout, type KeyPress } from '../src/keys.ts';

let bad = 0;
function want(what: string, got: string, exp: string): void {
  if (got !== exp) { console.error(`keys: ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(exp)}`); bad++; }
}

const CODES = [
  'Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal',
  'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight', 'Backslash',
  'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote',
  'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash',
];
const KB: Record<string, string> = { ...LAYOUTS, russian: 'ё1234567890-=йцукенгшщзхъ\\фывапролджэячсмитьбю.' };
const at = (kb: string, code: string): string => [...KB[kb]][CODES.indexOf(code)];
// A press as the browser sends it: the key the layout types there; a dead key says so.
const press = (kb: string, code: string, shift = false): KeyPress => {
  if (code.startsWith('Numpad')) return { code, key: code.slice(6) };
  const k = at(kb, code);
  return { code, key: k === '^' || k === '´' ? 'Dead' : shift ? k.toUpperCase() : k, shiftKey: shift };
};
// A page on that layout: with the browser's map, or learning each press before reading it.
const page = (kb: string, map: boolean): { kb: Layout; name: (code: string, shift?: boolean) => string } => {
  const l = new Layout();
  if (map) l.setMap(CODES.map((c) => [c, at(kb, c)]));
  return { kb: l, name: (code, shift = false) => { const e = press(kb, code, shift); l.learn(e); return l.name(e); } };
};

for (const map of [true, false]) {
  const how = map ? 'map' : 'learnt';

  // US QWERTY: everything where it is printed.
  {
    const p = page('us', map);
    for (const [c, k] of [['KeyQ', 'Q'], ['KeyE', 'E'], ['KeyZ', 'Z'], ['KeyM', 'M'], ['KeyY', 'Y'], ['KeyL', 'L'], ['Digit1', '1'], ['Digit0', '0'], ['BracketLeft', '['], ['Numpad3', '3']])
      want(`us ${how}: ${c}`, p.name(c), k);
    for (const k of ['Q', 'Z', 'E', 'M', 'L', '[', 'W', 'A', '1', 'Shift', 'Del']) want(`us ${how}: label ${k}`, p.kb.label(k), k);
  }

  // French AZERTY: the walking keys are printed ZQSD, so Q and Z (ultimate, ping) stay on
  // their US keys, printed A and W; the number row types &é"'(-è_çà and is still 1 to 0.
  {
    const p = page('azerty', map);
    if (!map) {
      // Nothing known yet: the US labels, but printed A already casts the ultimate.
      want('azerty learnt: label Q before any press', p.kb.label('Q'), 'Q');
      want('azerty learnt: first press, printed A', p.name('KeyQ'), 'Q');
      want('azerty learnt: label Q after one press', p.kb.label('Q'), 'A');
      const q = page('azerty', false);
      q.name('KeyW'); q.name('KeyA'); // walking up and left, printed Z and Q
      want('azerty learnt: label Q after walking', q.kb.label('Q'), 'A');
      want('azerty learnt: label Z after walking', q.kb.label('Z'), 'W');
    }
    for (const [c, k] of [['KeyQ', 'Q'], ['KeyZ', 'Z'], ['Semicolon', 'M'], ['KeyE', 'E'], ['KeyR', 'R'], ['KeyY', 'Y'], ['KeyL', 'L'], ['Digit1', '1'], ['Digit2', '2'], ['Digit7', '7'], ['Digit9', '9'], ['Digit0', '0'], ['Numpad8', '8'], ['BracketLeft', '[']])
      want(`azerty ${how}: ${c}`, p.name(c), k);
    want(`azerty ${how}: shifted Digit1`, p.name('Digit1', true), '1');
    want(`azerty ${how}: shifted KeyQ`, p.name('KeyQ', true), 'Q');
    want(`azerty ${how}: KeyM types a comma, not M`, p.name('KeyM'), ',');
    for (const [k, l] of [['Q', 'A'], ['Z', 'W'], ['W', 'Z'], ['A', 'Q'], ['S', 'S'], ['D', 'D'], ['M', 'M'], ['E', 'E'], ['L', 'L'], ['[', '^'], ['1', '1'], ['9', '9']])
      want(`azerty ${how}: label ${k}`, p.kb.label(k), l);
    // AltGr+5 types [ on AZERTY: not what Digit5 types.
    p.kb.learn({ code: 'Digit5', key: '[', getModifierState: (m) => m === 'AltGraph' });
    want(`azerty ${how}: label [ after AltGr+5`, p.kb.label('['), '^');
    want(`azerty ${how}: relabel`, p.kb.relabel('press Z here, open (E)'), 'press W here, open (E)');
  }

  // German QWERTZ: Y and Z swapped, by label as printed; [ has no key, so it is the key there (Ü).
  {
    const p = page('qwertz', map);
    for (const [c, k] of [['KeyY', 'Z'], ['KeyZ', 'Y'], ['KeyQ', 'Q'], ['KeyE', 'E'], ['KeyL', 'L'], ['Digit1', '1'], ['BracketLeft', '[']])
      want(`qwertz ${how}: ${c}`, p.name(c), k);
    for (const [k, l] of [['Y', 'Y'], ['Z', 'Z'], ['Q', 'Q'], ['W', 'W'], ['L', 'L'], ['[', 'Ü']])
      want(`qwertz ${how}: label ${k}`, p.kb.label(k), l);
  }

  // Dvorak: letters where printed, but E is printed on a walking key (D), so it stays on the
  // US E key, printed '.'.
  {
    const p = page('dvorak', map);
    for (const [c, k] of [['KeyE', 'E'], ['KeyX', 'Q'], ['KeyB', 'X'], ['KeyR', 'P'], ['KeyO', 'R'], ['KeyC', 'J'], ['KeyP', 'L'], ['KeyL', 'N'], ['Minus', '['], ['Digit1', '1']])
      want(`dvorak ${how}: ${c}`, p.name(c), k);
    for (const [k, l] of [['E', '.'], ['Q', 'Q'], ['R', 'R'], ['W', ','], ['S', 'O'], ['L', 'L'], ['[', '[']])
      want(`dvorak ${how}: label ${k}`, p.kb.label(k), l);
    want(`dvorak ${how}: relabel`, p.kb.relabel('press E by it'), 'press . by it');
  }
  {
    // With the whole map, Q lives only where it is printed.
    const p = page('dvorak', true);
    want('dvorak map: KeyQ types an apostrophe', p.name('KeyQ'), "'");
  }

  // Russian: Cyrillic letters, so every key is its US position and printed as such.
  {
    const p = page('russian', map);
    for (const [c, k] of [['KeyQ', 'Q'], ['KeyE', 'E'], ['KeyZ', 'Z'], ['KeyM', 'M'], ['KeyL', 'L'], ['Digit1', '1'], ['BracketLeft', '[']])
      want(`russian ${how}: ${c}`, p.name(c), k);
    for (const k of ['Q', 'E', 'W', 'A', 'M', 'L', '[']) want(`russian ${how}: label ${k}`, p.kb.label(k), k);
  }
}

// Named keys are themselves on any layout.
{
  const l = new Layout();
  for (const k of ['Shift', 'Tab', 'Escape', 'F1', 'Enter', ' ']) want(`named ${k}`, l.name({ code: '', key: k }), k);
}

if (bad) process.exit(1);
console.log('keys: ok');
