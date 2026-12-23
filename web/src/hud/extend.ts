// The host's button on the top bar, by the wave counter, that makes the game longer: the wave
// whose end calls the evac goes one step up the ladder the host picks from (15, 20, 30, 40,
// then endless). It cannot be undone, so the first press asks and a second within CONFIRM_MS
// extends, as H and Delete ask before they act (input.ts, controller.ts). Only the host sees
// it, as only the host may change the difficulty, and only while the last wave is still to be
// cleared. It imports nothing, so test/extend.mts runs it in node against a stand-in element.

// The game lengths a host can pick (game.LastWaves); 0 is endless.
const LADDER = [15, 20, 30, 40, 0];
export const CONFIRM_MS = 3000;

// The last wave one step up the ladder from n: the first longer one, or endless past the
// longest. An endless game has none, and gives 0 too (game.NextLastWave).
export function nextLastWave(n: number): number {
  if (n <= 0) return 0;
  return LADDER.find((v) => v > n) ?? 0;
}

// What the button shows: whether it is there at all, its label and its tooltip. open is
// whether the game is in a build phase or a wave before the evac is called, or in a radio
// game before the radio opens.
export function extendLook(hosting: boolean, lastWave: number | undefined, open: boolean, armed: boolean): { on: boolean; label: string; title: string } {
  const last = lastWave ?? 0, next = nextLastWave(last);
  const on = hosting && last > 0 && open;
  const to = next ? `${next} waves` : 'endless';
  return {
    on,
    label: armed ? 'Sure?' : next ? `+${next - last}` : '+∞',
    title: next
      ? `Extend to ${to}: the evac Huey comes after wave ${next} instead of ${last}. Click twice; it cannot be undone.`
      : `Extend to endless: no evac, the waves go on until the generator falls. Click twice; it cannot be undone.`,
  };
}

export class ExtendButton {
  readonly root: HTMLButtonElement;
  private armedAt = -Infinity; // when the first press asked
  private lastWave = 0; // the length the button was last shown for
  private send: () => void;
  private flash: (text: string) => void;

  // send asks the host to extend; flash tells the player something for a moment. The button
  // goes into parent after the element after, or at its end.
  constructor(parent: HTMLElement, after: Element | null, send: () => void, flash: (text: string) => void) {
    this.send = send;
    this.flash = flash;
    this.root = document.createElement('button');
    this.root.className = 'extend hidden';
    parent.insertBefore(this.root, after?.nextSibling ?? null);
    this.root.onclick = () => this.press(performance.now());
  }

  // A press: the first asks, a second within CONFIRM_MS sends.
  press(now: number): void {
    if (now - this.armedAt < CONFIRM_MS) {
      this.armedAt = -Infinity;
      this.send();
      return;
    }
    this.armedAt = now;
    const next = nextLastWave(this.lastWave);
    this.flash(`click again to extend the game to ${next ? `${next} waves` : 'endless'}: it cannot be undone`);
  }

  update(now: number, hosting: boolean, lastWave: number | undefined, open: boolean): void {
    if ((lastWave ?? 0) !== this.lastWave) { this.lastWave = lastWave ?? 0; this.armedAt = -Infinity; }
    const armed = now - this.armedAt < CONFIRM_MS;
    const look = extendLook(hosting, lastWave, open, armed), cl = this.root.classList;
    if (cl.contains('hidden') === look.on) cl.toggle('hidden', !look.on);
    if (!look.on) { this.armedAt = -Infinity; return; }
    if (this.root.textContent !== look.label) this.root.textContent = look.label;
    if (cl.contains('armed') !== armed) cl.toggle('armed', armed);
    if (this.root.title !== look.title) this.root.title = look.title;
  }
}
