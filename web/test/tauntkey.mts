// J and the taunt wheel (src/tauntkey.ts, fed by src/input.ts): held, the wheel opens after
// WHEEL_HOLD and its release names the slice pointed at; a double tap is a taunt on the walk
// at the second press, which then opens nothing; a single tap shows the hint only once a second
// tap can no longer come; a tap then a hold is the double tap. Picking: nothing before the
// pointer moves or within the dead zone, the top slice across the wrap, 1, 2, 13 and 15 slices,
// past the rim. The pick is the pointer's move from an origin: each way from the middle and
// off it, a nudge at an edge or corner picking outward, the leash making a reversal a flick,
// the origin set by the first point when the pointer was off the page. Cancelling (Escape, blur, a window, no
// taunt to be had) forgets the press. Letting go while the taunt cools sends nothing. Clicks
// (ClickGate): the wheel takes its own presses and what follows them, not a press begun before
// it, and a fresh press ends its tail; chorded buttons too. Run by `npm run check`.
import { load } from './bundle.mts';
import { CLICK_TAIL, ClickGate, DOUBLE_TAP, TauntKey, WHEEL_DEAD, WHEEL_EDGE, WHEEL_HOLD, WHEEL_LEASH, WHEEL_MOVE, tauntCmd, wheelOrigin, wheelRefusal, wheelSlice } from '../src/tauntkey.ts';

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`tauntkey: ${what}`); bad++; }
}

// Runs the clock from a to b ms a frame (16 ms) at a time, collecting what tick says.
function run(k: TauntKey, a: number, b: number): string[] {
  const out: string[] = [];
  for (let t = a; t <= b; t += 16) { const r = k.tick(t); if (r) out.push(`${r}@${t}`); }
  return out;
}

{
  // Hold: opens after WHEEL_HOLD, not before; the release names the slice pointed at.
  const k = new TauntKey();
  want('a press alone does nothing at once', k.down('J', 'KeyJ', false, false, 1000) === null);
  want('auto-repeat changes nothing', k.down('J', 'KeyJ', true, false, 1100) === null);
  const opened = run(k, 1000, 1000 + WHEEL_HOLD - 1);
  want(`not open before the hold: ${opened}`, opened.length === 0 && !k.open);
  want('opens once held', k.tick(1000 + WHEEL_HOLD) === 'open' && k.open);
  want('opens once', k.tick(1000 + WHEEL_HOLD + 16) === null);
  k.start(500, 400, true, 1600, 900);
  want('nothing picked before the pointer moves', k.pick(8) === -1 && k.vec() === null);
  k.point(500, 400 - WHEEL_MOVE + 1);
  want('a twitch picks nothing', k.pick(8) === -1);
  k.point(600, 400); // right: slice 2 of 8
  want(`right of the middle is slice 2 of 8: ${k.pick(8)}`, k.pick(8) === 2);
  // The origin trailed the pointer to 510, 400 (the leash): back near it is the dead zone.
  k.point(503, 401);
  want('back in the dead zone: nothing', k.pick(8) === -1);
  k.point(500, 100); // far up, past the rim
  want('another key up leaves it open', k.up('K', 'KeyK') === null && k.open);
  want('J up lets go of the open wheel', k.up('J', 'KeyJ') === 'release' && !k.open);
  want(`and the slice pointed at, past the rim, is still read: ${k.pick(8)}`, k.pick(8) === 0);
  want('no hint after a hold', run(k, 1300, 2000).length === 0);
  // A press soon after a hold is a new first press, not a double tap.
  want('a press after a hold is no double tap', k.down('J', 'KeyJ', false, false, 1400) === null);
  k.up('J', 'KeyJ');
}
{
  // Double tap: the taunt on the second press, which then opens nothing however long it is held.
  const k = new TauntKey();
  k.down('J', 'KeyJ', false, false, 0); run(k, 0, 80); k.up('J', 'KeyJ');
  want('the second press within the window is the taunt', k.down('J', 'KeyJ', false, false, DOUBLE_TAP - 10) === 'random');
  const after = run(k, DOUBLE_TAP, DOUBLE_TAP + 1000);
  want(`the second press held opens nothing, and no hint: ${after}`, after.length === 0 && !k.open);
  want('its release lets go of nothing', k.up('J', 'KeyJ') === null);
  // A third press is a first press again.
  want('a third press is not a taunt', k.down('J', 'KeyJ', false, false, DOUBLE_TAP + 1100) === null);
  k.up('J', 'KeyJ');
}
{
  // Single tap: the hint once the double tap's window has passed, not before; once.
  const k = new TauntKey();
  k.down('J', 'KeyJ', false, false, 0); run(k, 0, 64); k.up('J', 'KeyJ');
  const ticks = run(k, 80, 1200);
  want(`a tap: the hint at the window's end, once: ${ticks}`, ticks.length === 1 && ticks[0].startsWith('hint@') && Number(ticks[0].slice(5)) >= DOUBLE_TAP);
}
{
  // Tap then hold: the second press is the double tap; it does not open the wheel.
  const k = new TauntKey();
  k.down('J', 'KeyJ', false, false, 0); k.up('J', 'KeyJ');
  run(k, 0, 200);
  want('tap then hold: the taunt at the second press', k.down('J', 'KeyJ', false, false, 250) === 'random');
  want('and no wheel, nor hint', run(k, 250, 1200).length === 0 && !k.open);
  k.up('J', 'KeyJ');
  // Tap, then a hold after the window: the hint, then the wheel.
  k.down('J', 'KeyJ', false, false, 2000); k.up('J', 'KeyJ');
  const hint = run(k, 2000, 2500);
  k.down('J', 'KeyJ', false, false, 2600);
  const open = run(k, 2600, 2900);
  want(`a hold after the window opens the wheel: ${hint} ${open}`, hint.length === 1 && open.length === 1 && open[0].startsWith('open@'));
  k.cancel();
}
{
  // The key that held it, read as something else on keyup (a layout learnt meanwhile); typing.
  const k = new TauntKey();
  k.down('J', 'KeyP', false, false, 0); k.tick(WHEEL_HOLD);
  want('the same key up lets go whatever it is read as', k.up('R', 'KeyP') === 'release');
  const t = new TauntKey();
  want('typing in the chat is no press', t.down('J', 'KeyJ', false, true, 0) === null && run(t, 0, 500).length === 0);
  want('another key is no press', t.down('K', 'KeyK', false, false, 0) === null && run(t, 0, 500).length === 0);
}
{
  // Cancel: Escape, a right click, blur, a window, no taunt: closed, its keyup does nothing,
  // no hint, and the next press is a first press.
  const k = new TauntKey();
  k.down('J', 'KeyJ', false, false, 0); k.tick(WHEEL_HOLD);
  k.start(100, 100, true, 800, 600); k.point(100, 0);
  k.cancel();
  want('cancelled: closed', !k.open);
  want('its keyup does nothing', k.up('J', 'KeyJ') === null && run(k, 300, 1000).length === 0);
  want('the next press is a first press', k.down('J', 'KeyJ', false, false, 400) === null);
  // Cancelled before it opens (no taunt to be had at the hold): it does not open later.
  k.cancel();
  want('cancelled while held: never opens', run(k, 400, 1200).length === 0 && !k.open);
}
{
  // Picking with the pointer at each slice's middle, and the wrap at the top.
  for (const n of [1, 2, 13, 15]) {
    let ok = true;
    for (let i = 0; i < n; i++) {
      const a = i * 2 * Math.PI / n;
      if (wheelSlice(n, 80 * Math.sin(a), -80 * Math.cos(a)) !== i) ok = false;
      // Just inside each edge of the slice.
      const e = Math.PI / n - 0.01;
      if (wheelSlice(n, 300 * Math.sin(a + e), -300 * Math.cos(a + e)) !== i || wheelSlice(n, 300 * Math.sin(a - e), -300 * Math.cos(a - e)) !== i) ok = false;
    }
    want(`${n} slices: each picked at its middle and within its edges`, ok);
  }
  want('one slice: any direction', wheelSlice(1, -50, 30) === 0 && wheelSlice(1, 0, 40) === 0);
  want('one slice: not in the dead zone', wheelSlice(1, 3, 3) === -1);
  want('two slices: up and down', wheelSlice(2, 5, -60) === 0 && wheelSlice(2, -5, 60) === 1 && wheelSlice(2, 60, -1) === 0 && wheelSlice(2, 60, 1) === 1);
  want('the top slice across the wrap: a hair left of up', wheelSlice(15, -1, -100) === 0 && wheelSlice(13, -1, -100) === 0);
  want('the last slice: left of the top slice\'s edge', wheelSlice(15, -100 * Math.sin(Math.PI / 15 + 0.02), -100 * Math.cos(Math.PI / 15 + 0.02)) === 14);
  want('the dead zone picks nothing', wheelSlice(15, WHEEL_DEAD - 1, 0) === -1 && wheelSlice(15, WHEEL_DEAD + 1, 0) >= 0);
  want('no slices: nothing', wheelSlice(0, 50, 50) === -1);
}
{
  // The origin: where the pointer was, held WHEEL_EDGE inside the window; the middle of a
  // window too small for that.
  const [x, y] = wheelOrigin(800, 450, 1600, 900);
  want('in the window: the pointer', x === 800 && y === 450);
  const [cx, cy] = wheelOrigin(5, 890, 1600, 900);
  want(`held inside at the bottom left corner: ${cx},${cy}`, cx === WHEEL_EDGE && cy === 900 - WHEEL_EDGE);
  const [ex, ey] = wheelOrigin(1599, 0, 1600, 900);
  want(`held inside at the top right corner: ${ex},${ey}`, ex === 1600 - WHEEL_EDGE && ey === WHEEL_EDGE);
  const [sx] = wheelOrigin(10, 10, 100, 900);
  want('a window too narrow: the middle across', sx === 50);
  const open = (x: number, y: number, inside = true, w = 1600, h = 900) => {
    const k = new TauntKey();
    k.down('J', 'KeyJ', false, false, 0); k.tick(WHEEL_HOLD);
    k.start(x, y, inside, w, h);
    return k;
  };
  // The pick is the way the pointer moved, wherever it is: up, right, down, left, from the
  // middle and from far off it.
  for (const [ox, oy] of [[800, 450], [300, 200], [1400, 800]]) {
    const dirs = [[0, -40, 0], [40, 0, 1], [0, 40, 2], [-40, 0, 3]].every(([dx, dy, want4]) => {
      const k = open(ox, oy); k.point(ox + dx, oy + dy); return k.pick(4) === want4;
    });
    want(`from ${ox},${oy}: up, right, down and left by the move`, dirs);
  }
  // Against an edge the pointer cannot go further out: a nudge any way picks outward; a move
  // inward picks inward; a still pointer nothing.
  const edges: [number, number, number][] = [[1, 450, 3], [1599, 450, 1], [800, 0, 0], [800, 899, 2]];
  for (const [ex2, ey2, out] of edges) {
    const still = open(ex2, ey2); still.point(ex2, ey2);
    want(`at ${ex2},${ey2} a still pointer picks nothing`, still.pick(4) === -1);
    const k = open(ex2, ey2); k.point(ex2 + (ey2 === 0 || ey2 === 899 ? 8 : 0), ey2 + (ex2 === 1 || ex2 === 1599 ? 8 : 0));
    want(`at ${ex2},${ey2} a nudge along the edge picks outward: ${k.pick(4)}`, k.pick(4) === out);
    const inward = open(ex2, ey2); inward.point(ex2 + Math.sign(800 - ex2) * 40 * (ex2 === 800 ? 0 : 1), ey2 + Math.sign(450 - ey2) * 40 * (ey2 === 450 ? 0 : 1));
    want(`at ${ex2},${ey2} a move inward picks inward: ${inward.pick(4)}`, inward.pick(4) === (out + 2) % 4);
  }
  // A real move along the edge, or anywhere from it, picks its own way.
  for (const [ex2, ey2] of [[1, 450], [1599, 450], [800, 0], [800, 899], [1, 899]]) {
    const ways = [[0, -60, 0], [60, 0, 1], [0, 60, 2], [-60, 0, 3]].filter(([dx, dy]) => ex2 + dx >= 0 && ex2 + dx < 1600 && ey2 + dy >= 0 && ey2 + dy < 900);
    const ok = ways.every(([dx, dy, want4]) => { const k = open(ex2, ey2); k.point(ex2 + dx, ey2 + dy); return k.pick(4) === want4; });
    want(`at ${ex2},${ey2} a 60 px move picks its own way`, ok);
  }
  const corner = open(0, 899); corner.point(6, 899);
  want(`in the bottom left corner a nudge picks down and left: ${corner.pick(8)}`, corner.pick(8) === 5);
  // The leash: after a long move one way, a short flick back picks the other way.
  const r = open(800, 450); r.point(1400, 450);
  want('a long move right picks right', r.pick(4) === 1);
  const v = r.vec()!;
  want(`the vector is held to the leash: ${Math.hypot(v[0], v[1]).toFixed(1)}`, Math.abs(Math.hypot(v[0], v[1]) - WHEEL_LEASH) < 1e-6);
  r.point(1400 - WHEEL_LEASH - WHEEL_DEAD - 20, 450);
  want(`then a flick of ${WHEEL_LEASH + WHEEL_DEAD + 20} px back picks left: ${r.pick(4)}`, r.pick(4) === 3);
  // Off the page at the opening: nothing until the pointer is seen, which sets the origin.
  const off = open(0, 0, false);
  want('off the page: nothing picked', off.pick(4) === -1);
  off.point(1000, 300);
  want('the first point seen picks nothing: it is the origin', off.pick(4) === -1);
  off.point(1000, 240);
  want(`then the move from there picks: ${off.pick(4)}`, off.pick(4) === 0);
}
{
  // None, one and two lines on. None: nothing is sent, whether picked or on the walk.
  want('no line on: no taunt sent on the walk', tauntCmd(0) === null);
  want('no line on: no taunt sent for a line', tauntCmd(0, 3) === null);
  want('a line on: the walk is sent', JSON.stringify(tauntCmd(1 << 4)) === '{"op":"taunt"}');
  want('a line on: the line picked is sent', JSON.stringify(tauntCmd(1 << 4, 4)) === '{"op":"taunt","line":4}');
  // One: the whole ring is its slice, any way past the dead zone; unmoved, nothing.
  const open1 = () => { const k = new TauntKey(); k.down('J', 'KeyJ', false, false, 0); k.tick(WHEEL_HOLD); k.start(800, 450, true, 1600, 900); return k; };
  const still = open1();
  want('one line, unmoved: nothing picked', still.pick(1) === -1);
  want('one line, unmoved: still nothing let go', still.up('J', 'KeyJ') === 'release' && still.pick(1) === -1);
  for (let deg = 0; deg < 360; deg += 45) {
    const k = open1(), a = deg * Math.PI / 180;
    k.point(800 + 40 * Math.sin(a), 450 - 40 * Math.cos(a));
    want(`one line, ${deg} degrees: it is picked`, k.pick(1) === 0);
    want(`one line, ${deg} degrees: still picked let go`, k.up('J', 'KeyJ') === 'release' && k.pick(1) === 0);
  }
  const twitch = open1(); twitch.point(800 + WHEEL_DEAD - 4, 450);
  want('one line, within the dead zone: nothing', twitch.pick(1) === -1);
  // Two: the top half and the bottom half.
  const two = (dx: number, dy: number) => { const k = open1(); k.point(800 + dx, 450 + dy); return k.pick(2); };
  want('two lines: up the first, down the second', two(0, -40) === 0 && two(0, 40) === 1);
  want('two lines: right of up the first, right of down the second', two(40, -5) === 0 && two(40, 5) === 1);
  want('two lines: left of up the first, left of down the second', two(-40, -5) === 0 && two(-40, 5) === 1);
}
{
  // No wheel while the taunt cools, with the whole seconds left, nor with no line on, which is
  // said first; a wheel as soon as it is ready.
  want('ready: the wheel opens', wheelRefusal(1 << 4, 0) === null);
  want('cooling: no wheel, 4 s to wait', wheelRefusal(1 << 4, 3.2) === 4);
  want('cooling, the last moment: no wheel, 1 s', wheelRefusal(1 << 4, 0.01) === 1);
  want('no line on: no wheel, cooling or not', wheelRefusal(0, 0) === 'none' && wheelRefusal(0, 5) === 'none');
}
{
  // The wheel's labels (src/hud/wheel.ts): with every line on, the default lines, or the first
  // n, each fits its slice at 10 units or more, squeezed no more than the wheel allows; the
  // wheel leaves room for its caption.
  const { labelPlace, labelRoom, wheelSize, CAPTION_ROOM } = await load<typeof import('../src/hud/wheel.ts')>('hud/wheel.ts');
  const { TAUNT_WORDS, linesOn, ALL_TAUNT_LINES, DEFAULT_TAUNT_LINES } = await import('../src/sound/taunt.ts');
  const masks = [ALL_TAUNT_LINES, DEFAULT_TAUNT_LINES];
  for (let n = 1; n < 14; n++) masks.push((1 << n) - 1, ALL_TAUNT_LINES & ~((1 << (14 - n)) - 1));
  let worst = Infinity, tight = 1;
  for (const m of masks) {
    const lines = linesOn(m), n = lines.length, step = 2 * Math.PI / n;
    lines.forEach((l, i) => {
      const name = TAUNT_WORDS[l].name, half = n === 1 ? Math.PI : step / 2;
      const p = labelPlace(name.length, i * step, half);
      const room = labelRoom(i * step, half, p.r, p.px);
      worst = Math.min(worst, p.px);
      tight = Math.min(tight, room / (name.length * 0.6 * p.px));
    });
  }
  want(`every label 10 units or more: ${worst}`, worst >= 10);
  want(`no label squeezed past 0.84: ${tight.toFixed(2)}`, tight >= 0.84 - 1e-6);
  // The wheel, centred, leaves the caption's room under it in any window.
  for (const [w, h] of [[1600, 900], [1024, 600], [800, 600], [640, 400]]) {
    const z = wheelSize(w, h);
    want(`${w}x${h}: a ${z} px wheel fits with its caption`, z <= w && h / 2 + z / 2 + CAPTION_ROOM <= h);
  }
}

// A press, as the page fires it: pointerdown and mousedown; a release, pointerup and mouseup.
const press = (g: ClickGate, b: number, open: boolean) => [g.down(b, open), g.down(b, open)];
const release = (g: ClickGate, b: number, open: boolean, now: number) => [g.up(b, open, now), g.up(b, open, now)];

{
  // A left press on the open wheel: taken with its release and click, after the wheel closed too.
  const g = new ClickGate();
  want('a left press on the wheel is taken', press(g, 0, true).every((r) => r === 'take'));
  want('its release is swallowed, the wheel closed by then', release(g, 0, false, 100).every((r) => r));
  want('its click is swallowed', g.click(0, false, 101));
  want('its click is not swallowed for ever', !g.click(0, false, 100 + CLICK_TAIL));
  // A right press closes it, and its menu is swallowed after.
  const r = new ClickGate();
  want('a right press on the wheel closes it', r.down(2, true) === 'cancel');
  want('its menu is swallowed, the wheel closed', r.click(2, false, 10));
  want('its release is swallowed', r.up(2, false, 20) && r.up(2, false, 20));
  want('its auxclick is swallowed', r.click(2, false, 21));
  // The middle button is the camera's, always.
  const m = new ClickGate();
  want('the middle button passes', m.down(1, true) === 'pass' && !m.up(1, true, 5) && !m.click(1, true, 6));
}

{
  // 1: a press begun before the wheel opened: its release reaches the page (a drag ends), its
  // click does not, whether the wheel is open or has closed.
  const g = new ClickGate();
  want('a press with no wheel passes', g.down(0, false) === 'pass');
  g.opened();
  want('its release while the wheel is open passes', release(g, 0, true, 300).every((r) => !r));
  want('but its click is swallowed', g.click(0, true, 301));
  const h = new ClickGate();
  h.down(0, false); h.opened();
  want('its release after the wheel closed passes', release(h, 0, false, 900).every((r) => !r));
  want('its click after the wheel closed is swallowed', h.click(0, false, 901));
  // A plain click, with the wheel never open, is the page's.
  const p = new ClickGate();
  p.down(0, false);
  want('a plain click passes', release(p, 0, false, 10).every((r) => !r) && !p.click(0, false, 11));
  // A press whose release was never seen (outside the window) is forgotten at the next move.
  const o = new ClickGate();
  o.down(0, true); o.sync(0);
  want('a press let go outside the window is forgotten', o.down(0, false) === 'pass');
}

{
  // 3: a fresh press the wheel does not take ends the tail at once.
  const g = new ClickGate();
  g.down(2, true); g.up(2, false, 1000);
  want('a HUD press just after a right-click cancel passes', press(g, 0, false).every((r) => r === 'pass'));
  want('its release passes', release(g, 0, false, 1050).every((r) => !r));
  want('its click passes', !g.click(0, false, 1051));
}

{
  // Chorded: a right button pressed while the left is held fires no pointerdown, only a
  // mousedown or a move: it still closes the wheel and its menu and release are swallowed.
  const g = new ClickGate();
  g.down(0, true);
  want('a chorded right press closes the wheel', g.down(2, true) === 'cancel');
  want('its menu is swallowed', g.click(2, false, 50));
  want('its release (a move, then mouseup) is swallowed', g.up(2, false, 60) && g.up(2, false, 60));
  want('the left release is swallowed', g.up(0, false, 70));
  want('the left click is swallowed', g.click(0, false, 71));
  // Left held from before the wheel, right chorded on it: the right is the wheel's, the left
  // the page's, and the left's click is swallowed.
  const h = new ClickGate();
  h.down(0, false); h.opened();
  want('a chorded right on a press from before closes the wheel', h.down(2, true) === 'cancel');
  want('the right menu is swallowed', h.click(2, false, 10));
  want('the left release passes', !h.up(0, false, 20));
  want('the left click is swallowed', h.click(0, false, 21));
  // A chorded right with no wheel open passes.
  const n = new ClickGate();
  n.down(0, false);
  want('a chorded right with no wheel passes', n.down(2, false) === 'pass' && !n.click(2, false, 5));
}

if (bad) process.exit(1);
// A frame late past the hold: the wheel is due by the event's own time, so it opens before the
// move or the release that came first; not for a tap, a double tap or a wheel already open.
{
  const k = new TauntKey();
  want('nothing due with no key held', !k.due(5000));
  k.down('J', 'KeyJ', false, false, 1000);
  want('not due before the hold', !k.due(1000 + WHEEL_HOLD - 1));
  want('due at the hold', k.due(1000 + WHEEL_HOLD) && k.tick(1000 + WHEEL_HOLD) === 'open');
  want('not due once open', !k.due(1500));
  k.start(800, 450, true, 1600, 900); k.point(900, 450);
  want('the late wheel takes the move and the release', k.up('J', 'KeyJ') === 'release' && k.pick(4) === 1);
  const d = new TauntKey();
  d.down('J', 'KeyJ', false, false, 1000); d.up('J', 'KeyJ'); d.down('J', 'KeyJ', false, false, 1150);
  want('a double tap held is never due', !d.due(5000));
}

console.log('tauntkey: hold, double tap, tap, tap then hold, cancel, slices of 1 to 15, relative pick, edges, leash, clicks');
