import { setClass, show } from './dom';

// The chat's text box: when it opens and closes, and the keys typed in it. It is open only while
// it has the focus, since the game's keys do nothing while it is open (input.ts).
export class ChatBox {
  // send says a line to the team; here is where the player is, in words, or '' when unknown.
  constructor(private root: HTMLElement, private input: HTMLInputElement, send: (text: string) => void, here: () => string) {
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Tab') {
        e.preventDefault();
        const at = here();
        if (!at) return;
        const v = input.value.trimEnd();
        input.value = v ? `${v} (${at}) ` : `(${at}) `;
      } else if (e.key === 'Enter') {
        if (e.repeat) return; // the press that opened it, still held
        const t = input.value.trim();
        if (t) send(t);
        this.drop();
      } else if (e.key === 'Escape') this.drop();
    });
    // The focus gone to the world or a window: shut, the line begun kept for the next time.
    // With another window in front it is still the page's active element, and stays open.
    input.addEventListener('blur', () => { if (document.activeElement !== input) this.close(); });
  }

  // The button that opens it. A press on it leaves the focus where it is, or the box, open,
  // would shut at the press and open again at the click.
  opener(b: HTMLElement): void {
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => this.open());
  }

  get isOpen(): boolean { return !this.input.classList.contains('hidden'); }

  open(): void {
    show(this.input, true);
    setClass(this.root, 'open', true);
    this.input.focus();
  }

  // Shut, with nothing kept of the line.
  private drop(): void { this.input.value = ''; this.close(); }

  private close(): void {
    show(this.input, false);
    setClass(this.root, 'open', false);
    this.input.blur();
  }
}
