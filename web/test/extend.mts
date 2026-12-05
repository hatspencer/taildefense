// The host's button that makes the game longer (src/hud/extend.ts), against a stand-in element:
// it is there only for the host, while a game with a last wave is in a build phase or a wave;
// it names the length it goes to; the first press asks and sends nothing, a second soon after
// sends the one command, and a second too late asks again. Run by `npm run check`.
import { CONFIRM_MS, ExtendButton, extendLook, nextLastWave } from '../src/hud/extend.ts';

class FakeEl {
  className = '';
  textContent = '';
  title = '';
  onclick: (() => void) | null = null;
  kids: FakeEl[] = [];
  classList = {
    contains: (c: string) => this.className.split(' ').includes(c),
    toggle: (c: string, on: boolean) => {
      const s = new Set(this.className.split(' ').filter(Boolean));
      if (on) s.add(c); else s.delete(c);
      this.className = [...s].join(' ');
    },
  };
  nextSibling: FakeEl | null = null;
  insertBefore(e: FakeEl, _before: FakeEl | null): void { this.kids.push(e); }
}
(globalThis as unknown as Record<string, unknown>).document = { createElement: () => new FakeEl() };

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`extend: ${what}`); bad++; }
}

want('15 goes to 20', nextLastWave(15) === 20);
want('20 goes to 30', nextLastWave(20) === 30);
want('30 goes to 40', nextLastWave(30) === 40);
want('40 goes to endless', nextLastWave(40) === 0);
want('endless goes nowhere', nextLastWave(0) === 0);
want('from 15 the button says +5', extendLook(true, 15, true, false).label === '+5');
want('a guest has no button', !extendLook(false, 20, true, false).on);
want('an endless game has no button', !extendLook(true, 0, true, false).on);
want('once the evac is called there is no button', !extendLook(true, 20, false, false).on);
const l = extendLook(true, 20, true, false);
want(`the host's button names 30 waves: ${l.title}`, l.on && l.title.startsWith('Extend to 30 waves') && l.label === '+10');
want('from 40 it names endless', extendLook(true, 40, true, false).title.startsWith('Extend to endless'));

const parent = new FakeEl();
const sent: number[] = [], flashed: string[] = [];
const b = new ExtendButton(parent as unknown as HTMLElement, null, () => sent.push(1), (t) => flashed.push(t));
const root = b.root as unknown as FakeEl;
b.update(0, false, 20, true);
want('hidden from a guest', root.classList.contains('hidden'));
b.update(0, true, 20, true);
want('shown to the host', !root.classList.contains('hidden') && root.textContent === '+10');
b.press(1000);
want('the first press only asks', sent.length === 0 && flashed.length === 1 && flashed[0].includes('30 waves'));
b.update(1100, true, 20, true);
want('the asking button says so', root.classList.contains('armed') && root.textContent === 'Sure?');
b.press(1000 + CONFIRM_MS - 1);
want('the second press extends', sent.length === 1);
b.press(10000);
b.press(10000 + CONFIRM_MS + 1);
want('a second press too late asks again', sent.length === 1 && flashed.length === 3);
b.update(20000, true, 30, true);
want('the new length moves the button on', root.textContent === '+10' && root.title.startsWith('Extend to 40 waves'));
b.update(20000, true, 30, false);
want('gone once the evac is called', root.classList.contains('hidden'));

if (bad) process.exit(1);
console.log('extend: the host only, while there are waves left; one press asks, two extend');
