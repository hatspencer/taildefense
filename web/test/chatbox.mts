// The chat's text box (src/hud/chatbox.ts) and the page's keys (src/input.ts), the two real
// ones over a page of stand-ins that moves the focus as a browser does. Leaving the box for the
// world closes it, so WASD, Esc and Enter are the game's again at once; the line begun is kept
// for the next time. The Chat button does not take the focus, so a click on it leaves an open
// box open; another window in front leaves it open too. A held Enter opens it once and a held
// Enter that sent a line does not open it again. Run by `npm run check`.
import { load } from './bundle.mts';

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`chatbox: ${what}`); bad++; }
}

// An element: its classes, its text and the focus.
class Fake extends EventTarget {
  value = '';
  private cls: Set<string>;
  classList = {
    contains: (c: string) => this.cls.has(c),
    toggle: (c: string, on: boolean) => { if (on) this.cls.add(c); else this.cls.delete(c); },
  };
  constructor(...cls: string[]) { super(); this.cls = new Set(cls); }
  focus(): void { focusOn(this); }
  blur(): void { if (page.activeElement === this) focusOn(null); }
}

// The document, as far as the focus goes: none on anything is on the body.
const body = new Fake();
const page = { activeElement: body };
Object.assign(globalThis, { document: page });

// The focus moved: the old element is told once it no longer has it.
function focusOn(to: Fake | null): void {
  const was = page.activeElement, now = to ?? body;
  if (was === now) return;
  page.activeElement = body;
  was.dispatchEvent(new Event('blur'));
  page.activeElement = now;
}

const { ChatBox } = await load<typeof import('../src/hud/chatbox.ts')>('hud/chatbox.ts');
const { Input } = await load<typeof import('../src/input.ts')>('input.ts');

// A page with the box shut and the focus on the body, its window its own.
function setup() {
  const win = new EventTarget();
  Object.assign(globalThis, { window: win });
  page.activeElement = body;
  const root = new Fake(), input = new Fake('hidden'), button = new Fake(), canvas = new Fake();
  const said: string[] = [], sent: { op: string; on?: boolean }[] = [];
  let menus = 0;
  const box = new ChatBox(root as unknown as HTMLElement, input as unknown as HTMLInputElement, (t) => said.push(t), () => 'NE of the base, 40 m');
  box.opener(button as unknown as HTMLElement);
  const nothing = () => {};
  const hud = {
    chatOpen: () => box.isOpen, openChat: () => box.open(), closeTransient: nothing, navKey: () => false,
    closeWindows: () => false, toggleMenu: () => { menus++; }, wheel: { isOpen: false },
  };
  const ctl = {
    mode: { k: 'none' }, sel: null, cancel: () => false, leftClick: nothing, rightClick: nothing,
    send: (c: { op: string; on?: boolean }) => sent.push(c),
    routeHold: { down: nothing, up: nothing, letGo: nothing },
    tauntKey: { open: false, due: () => false, up: () => null, cancel: nothing, point: nothing },
  };
  const rig = { yaw: 0, scan: false, follow: false, resume: nothing };
  new Input(canvas as unknown as HTMLCanvasElement, ctl as never, rig as never, hud as never);

  // A key event on what has the focus, then on the window unless that stopped it.
  const key = (type: string, k: string, code: string, repeat = false) => {
    let stopped = false;
    const mk = () => Object.assign(new Event(type, { cancelable: true }), { key: k, code, repeat, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, stopPropagation: () => { stopped = true; } });
    page.activeElement.dispatchEvent(mk());
    if (!stopped) win.dispatchEvent(mk());
  };
  return {
    box, root, input, button, canvas, said, sent, menus: () => menus,
    down: (k: string, code = k, repeat = false) => key('keydown', k, code, repeat),
    up: (k: string, code = k) => key('keyup', k, code),
    // A click: the press, the focus unless the press kept it, then the click.
    click: (on: Fake) => {
      const mouse = (t: string) => Object.assign(new Event(t, { cancelable: true }), { button: 0, clientX: 0, clientY: 0 });
      on.dispatchEvent(mouse('pointerdown'));
      if (on.dispatchEvent(mouse('mousedown'))) focusOn(on);
      on.dispatchEvent(mouse('click'));
    },
  };
}

{
  const p = setup();
  p.down('Enter');
  want('Enter opens it with the focus in it', p.box.isOpen && page.activeElement === p.input);
  p.input.value = 'hello';
  p.down('w', 'KeyW');
  want('a letter typed does not walk', !p.sent.length);
  p.up('Enter');
  p.down('Enter');
  want('Enter sends the line and shuts it', p.said.join() === 'hello' && !p.box.isOpen && page.activeElement === body);
}
{
  const p = setup();
  p.down('Enter'); p.up('Enter');
  p.click(p.canvas);
  want('a click in the world shuts it', !p.box.isOpen && !p.root.classList.contains('open'));
  p.down('w', 'KeyW');
  want('W walks after a click in the world', p.sent.some((c) => c.op === 'steer' && c.on === true));
  p.down('Escape');
  want('Esc opens the menu after a click in the world', p.menus() === 1);
  p.down('Enter');
  want('Enter opens the chat after a click in the world', p.box.isOpen && page.activeElement === p.input);
}
{
  const p = setup();
  p.down('Enter');
  p.input.value = 'wait for';
  p.click(p.canvas);
  p.down('Enter');
  want('a line begun is there again', p.input.value === 'wait for');
  p.down('Escape');
  want('Esc shuts it', !p.box.isOpen && p.menus() === 0);
  p.down('Enter');
  want('Esc drops the line', p.input.value === '');
}
{
  const p = setup();
  p.click(p.button);
  want('the Chat button opens it', p.box.isOpen && page.activeElement === p.input);
  let shut = 0;
  p.input.addEventListener('blur', () => { shut++; });
  p.click(p.button);
  want('the Chat button again leaves it open, the focus never out of it', p.box.isOpen && page.activeElement === p.input && !shut);
}
{
  // Another window in front: the box hears a blur but is still the page's active element.
  const p = setup();
  p.down('Enter');
  p.input.dispatchEvent(new Event('blur'));
  want('another window in front leaves it open', p.box.isOpen);
}
{
  const p = setup();
  p.down('Enter');
  for (let i = 0; i < 3; i++) { p.down('Enter', 'Enter', true); want(`a held Enter leaves it open, repeat ${i + 1}`, p.box.isOpen); }
  p.up('Enter');
  p.input.value = 'hello';
  p.down('Enter');
  for (let i = 0; i < 3; i++) { p.down('Enter', 'Enter', true); want(`a held Enter that sent a line leaves it shut, repeat ${i + 1}`, !p.box.isOpen); }
  want('and sends it once', p.said.length === 1);
}
{
  const p = setup();
  p.down('Enter');
  p.input.value = 'loot ';
  p.down('Tab');
  want('Tab adds where the player is', p.input.value === 'loot (NE of the base, 40 m) ');
}

if (bad) process.exit(1);
console.log('chatbox: ok');
