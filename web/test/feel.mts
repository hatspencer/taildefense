// The feedback player (src/feel/core.ts) and the camera's feedbacks (src/feel/shake.ts) on a
// fake clock: a moment's cooldown, the intensity band, the range's falloff, the chance, the
// delay, trauma capped and decaying, the hold's length and gap, the flash limiter, the colour
// kept off saturated red, and SCREEN_SHAKE at 0 or reduced motion moving nothing. Run by
// `npm run check`.
import { load } from './bundle.mts';

const core = await load<typeof import('../src/feel/core.ts')>('feel/core.ts');
const sh = await load<typeof import('../src/feel/shake.ts')>('feel/shake.ts');
const rec = await load<typeof import('../src/feel/recipes.ts')>('feel/recipes.ts');
type Recipe = import('../src/feel/recipes.ts').Recipe;
type Moment = import('../src/feel/recipes.ts').Moment;

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`feel: ${what}`); bad++; }
}
const near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) <= e;

// A clock the test moves, and a random source it scripts.
let t = 0;
let rolls: number[] = [];
const clock = () => t;
const random = () => rolls.shift() ?? 0.5;

// A table of test recipes, every moment empty but the ones a case sets.
function table(r: Partial<Record<Moment, Recipe>>): Record<Moment, Recipe> {
  const out = {} as Record<Moment, Recipe>;
  for (const m of rec.MOMENTS) out[m] = r[m] ?? { feedbacks: [] };
  return out;
}
// A player whose 'hud' channel records what it got.
function rig(r: Partial<Record<Moment, Recipe>>) {
  t = 0; rolls = [];
  const p = new core.FeelPlayer(clock, random, table(r));
  const got: { name: string; amount: number; x: number; y: number }[] = [];
  p.on('hud', (fb, amount, ctx) => got.push({ name: fb.name, amount, x: ctx.x, y: ctx.y }));
  return { p, got };
}

// Every moment has a recipe, and the real table keeps the house rules: only these shake, only
// these hold, and no hold over the limit.
{
  const shakes = new Set(['explosion', 'hurt', 'down', 'bossKill', 'coreHurt', 'structLost', 'ultimate']);
  const holds = new Set(['bossKill', 'down', 'ultimate']);
  for (const m of rec.MOMENTS) {
    const r = rec.RECIPES[m];
    want(`${m} has no recipe`, !!r && r.feedbacks.length > 0);
    for (const fb of r?.feedbacks ?? []) {
      if (fb.kind === 'shake' || fb.kind === 'kick') want(`${m} shakes`, shakes.has(m));
      if (fb.kind === 'hold') want(`${m} holds the picture, or for ${fb.ms} ms`, holds.has(m) && fb.ms <= sh.HOLD_MAX);
    }
  }
}

// Cooldown: a second play inside it is dropped whole, one after it plays.
{
  const { p, got } = rig({ crit: { cooldown: 100, feedbacks: [{ kind: 'hud', name: 'a' }] } });
  want('the first play dropped', p.play('crit'));
  t = 99;
  want('a play inside the cooldown played', !p.play('crit') && got.length === 1);
  t = 100;
  want('a play after the cooldown dropped', p.play('crit') && got.length === 2);
  want(`the readout ${p.readout()}`, p.readout() === 'crit crit');
}

// The band: a light and a heavy hit share a recipe.
{
  const { p, got } = rig({ hurt: { feedbacks: [{ kind: 'hud', name: 'light', max: 0.5 }, { kind: 'hud', name: 'heavy', min: 0.5 }] } });
  p.play('hurt', { intensity: 0.2 });
  want(`intensity 0.2 played ${got.map((g) => g.name)}`, got.length === 1 && got[0].name === 'light' && near(got[0].amount, 0.2));
  got.length = 0; p.play('hurt', { intensity: 0.9 });
  want(`intensity 0.9 played ${got.map((g) => g.name)}`, got.length === 1 && got[0].name === 'heavy');
  got.length = 0; p.play('hurt', { intensity: 0.5 });
  want('the band is not inclusive at both ends', got.length === 2);
}

// Falloff: full within near, 0 at the range and past it, linear between; no place, full.
{
  const { p, got } = rig({ explosion: { feedbacks: [{ kind: 'hud', name: 'boom', range: 20, near: 4 }] } });
  p.listen(100, 100);
  const at = (x: number) => { got.length = 0; p.play('explosion', { x, y: 100 }); return got[0]?.amount ?? 0; };
  want('within near is not full', near(at(103), 1));
  want(`halfway between near and range ${at(112)}`, near(at(112), 0.5));
  want('at the range played', at(120) === 0 && got.length === 0);
  want('past the range played', at(150) === 0);
  got.length = 0; p.play('explosion');
  want('no place is not full', got.length === 1 && got[0].amount === 1 && got[0].x === 100);
  want('the default near is a quarter of the range', near(core.falloff({ range: 20 }, 5, 0), 1) && near(core.falloff({ range: 20 }, 12.5, 0), 0.5));
}

// Chance: a roll under it plays, one over it does not; a chance of 1 rolls nothing.
{
  const { p, got } = rig({ crit: { feedbacks: [{ kind: 'hud', name: 'c', chance: 0.3 }, { kind: 'hud', name: 'always' }] } });
  rolls = [0.29]; p.play('crit');
  want('a roll of 0.29 against 0.3 did not play', got.some((g) => g.name === 'c'));
  got.length = 0; rolls = [0.3, 0.1]; p.play('crit');
  want('a roll of 0.3 against 0.3 played', !got.some((g) => g.name === 'c'));
  want('a sure feedback took a roll', rolls.length === 1 && got.some((g) => g.name === 'always'));
}

// Delay: played by update once due, not before.
{
  const { p, got } = rig({ waveStart: { feedbacks: [{ kind: 'hud', name: 'later', delay: 200 }] } });
  p.play('waveStart');
  t = 199; p.update();
  want('a delayed feedback played early', got.length === 0);
  t = 200; p.update();
  want('a delayed feedback did not play when due', got.length === 1);
  p.update();
  want('a delayed feedback played twice', got.length === 1);
}

// Trauma: capped at 1, decays linearly, shake is its square.
{
  const tr = new sh.Trauma();
  tr.add(0.7); tr.add(0.7);
  want(`trauma ${tr.t} past its cap`, tr.t === 1);
  tr.update(0.5);
  want(`trauma after 0.5 s ${tr.t}`, near(tr.t, 1 - 0.5 * sh.TRAUMA_DECAY));
  want('shake is not trauma squared', near(tr.shake, tr.t * tr.t));
  tr.update(10);
  want('trauma went below 0', tr.t === 0);
}

// The camera: a shake moves the view at most SHAKE_PX, snapped to whole pixels at most
// OFFSET_MAX; settles to still and then costs nothing; a kick peaks near its px; SCREEN_SHAKE at
// 0 and reduced motion move nothing and hold nothing.
{
  const p = new core.FeelPlayer(clock, random, table({
    down: { feedbacks: [{ kind: 'shake', trauma: 1 }, { kind: 'hold', ms: 500 }] },
    bossKill: { feedbacks: [{ kind: 'kick', px: 4 }, { kind: 'hold', ms: 70, range: 30 }] },
  }));
  t = 0;
  const cam = new sh.CameraFeel(p); cam.attach();
  want('a new camera is not still', cam.still());
  p.play('down');
  let most = 0;
  for (let i = 0; i < 240; i++) { const o = cam.update(1 / 120); most = Math.max(most, Math.abs(o.sx), Math.abs(o.sy)); }
  want(`the shake moved ${most} scene pixels`, most > 1 && most <= sh.SHAKE_PX + 1e-9);
  for (let i = 0; i < 400; i++) cam.update(1 / 60);
  want('the camera did not settle', cam.still() && cam.out.sx === 0 && cam.out.sy === 0);
  want(`snap ${sh.snap(2.4)} ${sh.snap(-2.6)} ${sh.snap(40)}`, sh.snap(2.4) === 2 && sh.snap(-2.6) === -3 && sh.snap(40) === sh.OFFSET_MAX);
  // A kick from the south-west of the listener pushes the view north-east, peaking near px.
  p.listen(10, 10);
  p.play('bossKill', { x: 7, y: 6 });
  let peak = 0;
  for (let i = 0; i < 240; i++) { const o = cam.update(1 / 120); peak = Math.max(peak, Math.hypot(o.mx, o.my)); if (i === 3) want(`the kick went ${o.mx}, ${o.my}`, o.mx > 0 && o.my > 0 && near(o.my / o.mx, 4 / 3, 1e-3)); }
  want(`the kick of 4 px peaked at ${peak.toFixed(2)}`, peak > 3.2 && peak < 4.8);
  for (let i = 0; i < 400; i++) cam.update(1 / 60);
  want('the kick did not settle', cam.still());

  // A far boss holds the picture for less, as it shakes it less; a near one the recipe's length.
  cam.reset(); t = 5000; p.play('bossKill', { x: 10, y: 10 });
  want('a near boss did not hold for 70 ms', cam.hold.holding(t + 69));
  cam.reset(); t = 7000; p.play('bossKill', { x: 35, y: 10 });
  want('a far boss held as long as a near one', cam.hold.holding(t) && !cam.hold.holding(t + 30));

  // SCREEN_SHAKE 0: nothing moves, nothing holds.
  cam.reset();
  p.settings.shake = 0;
  t = 10000; p.play('down'); p.play('bossKill', { x: 0, y: 0 });
  want('SCREEN_SHAKE 0 moved the view', cam.still() && cam.trauma.t === 0);
  want('SCREEN_SHAKE 0 held the picture', !cam.hold.holding(t));
  // Half: a full shake moves at most half as far.
  p.settings.shake = 0.5; t = 20000; p.play('down');
  most = 0;
  for (let i = 0; i < 240; i++) { const o = cam.update(1 / 120); most = Math.max(most, Math.abs(o.sx), Math.abs(o.sy)); }
  want(`SCREEN_SHAKE 50 moved ${most}`, most > 0 && most <= sh.SHAKE_PX / 2 + 1e-9);
  // Reduced motion wins over SCREEN_SHAKE 100.
  cam.reset();
  p.settings.shake = 1; p.settings.reduced = true; t = 30000; p.play('down');
  want('reduced motion moved or held', cam.still() && !cam.hold.holding(t));
}

// The hold: at most HOLD_MAX, then nothing until HOLD_GAP after its end, across all moments.
{
  const h = new sh.Hold();
  want('the first hold refused', h.request(500, 1000));
  want('the hold is not HOLD_MAX long', h.holding(1000 + sh.HOLD_MAX - 1) && !h.holding(1000 + sh.HOLD_MAX));
  want('a hold inside the gap', !h.request(50, 1000 + sh.HOLD_MAX + sh.HOLD_GAP - 1));
  want('a hold after the gap refused', h.request(50, 1000 + sh.HOLD_MAX + sh.HOLD_GAP));
  want('a hold of 0 taken', !h.request(0, 1e6));
}

// Flashes: at most FLASH_MAX full flashes in any FLASH_WINDOW; faint ones pass and do not
// count; FLASHES off stops them all; red is kept off saturation.
{
  const l = new core.FlashLimiter();
  let n = 0;
  for (let ms = 0; ms < 5000; ms += 50) if (l.pass(1, ms, true) > 0) n++;
  want(`${n} flashes in 5 s at one a frame`, n <= 3 * 5 && n >= 3 * 4);
  // Any one-second window holds at most three.
  const at: number[] = [];
  l.reset();
  for (let ms = 0; ms < 5000; ms += 37) if (l.pass(0.8, ms, true) > 0) at.push(ms);
  for (let i = 3; i < at.length; i++) want(`four flashes within a second: ${at.slice(i - 3, i + 1)}`, at[i] - at[i - 3] >= core.FLASH_WINDOW);
  want('a faint flash was stopped', l.pass(core.FLASH_FREE / 2, 10, true) > 0);
  want('FLASHES off let one through', l.pass(1, 1e7, false) === 0);
  for (const c of [0xff0000, 0xd01010, 0xff2020]) {
    const s = core.safeColor(c), r = (s >> 16) & 255, g = (s >> 8) & 255, b = s & 255;
    want(`#${c.toString(16)} stayed saturated red as #${s.toString(16)}`, r / (r + g + b) < 0.8);
  }
  want('a colour that is not red changed', core.safeColor(0xffe0a0) === 0xffe0a0);

  // Through the player: the limiter and the colour for a recipe's flash.
  const { p } = rig({ bossKill: { feedbacks: [{ kind: 'flash', color: 0xff0000, alpha: 0.6, ms: 80 }] } });
  const flashes: { color: number; amount: number }[] = [];
  p.on('flash', (fb, amount) => flashes.push({ color: fb.color, amount }));
  for (let i = 0; i < 10; i++) { t = i * 10; p.play('bossKill'); }
  want(`${flashes.length} flashes from 10 plays in 100 ms`, flashes.length === 3);
  want('a recipe flash drawn saturated red, or not at its alpha', flashes.every((f) => f.color !== 0xff0000 && near(f.amount, 0.6)));
  p.settings.flashes = false; t = 5000; p.play('bossKill');
  want('FLASHES off drew a recipe flash', flashes.length === 3);
}

// The noise is smooth (no jump between close times) and each axis its own.
{
  let jump = 0;
  for (let x = 0; x < 20; x += 0.01) jump = Math.max(jump, Math.abs(sh.noise(1, x + 0.01) - sh.noise(1, x)));
  want(`the noise jumped ${jump}`, jump < 0.05);
  want('the axes share their noise', Math.abs(sh.noise(1, 3.3) - sh.noise(2, 3.3)) > 1e-6);
}

if (bad > 0) process.exit(1);
console.log('feel: cooldown, band, falloff, chance, delay, trauma, kick, hold, flashes and the settings hold');
