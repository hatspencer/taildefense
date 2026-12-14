// The evac Huey's motion on screen (src/scene/hueyflight.ts on Game's snapshot timeline) and a
// supply drop's clock, fed frames as td sends them, arriving unevenly. Run by `npm run check`.
//
// The frames come from a stand-in for internal/game/evac.go stepEvac at 30 Hz, on the wire's
// eighth of a tile, 255ths of the height and tenths of a second. Drawn at 60 Hz, nothing may
// jolt: the camera rides the Huey's middle, so any twitch in it shakes the whole picture.
import { load } from './bundle.mts';

const { Game } = await load<typeof import('../src/state.ts')>('state.ts');
const { HueyFlight, CRUISE, dropClock } = await load<typeof import('../src/scene/hueyflight.ts')>('scene/hueyflight.ts');

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { bad++; console.error(`huey: ${what}`); }
}

const TICK = 1 / 30, Q = 1 / 8;
const FLIGHT = 16, SETTLE = 3, DEPART = 10, CLIMB = 2.5, TURN_AT = 0.4;
const PAD = { x: 100, y: 100 }, FROM = { x: 157, y: 157 };
const smooth = (k: number) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };
const wrap = (a: number) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

interface Sent { stage: number; left: number; x: number; y: number; alt: number; yaw: number }
// In from the edge, down on the pad two seconds, up and away: what the page is sent each tick.
function flight(): Sent[] {
  const out: Sent[] = [], yaw0 = Math.atan2(PAD.y - FROM.y, PAD.x - FROM.x), home = wrap(yaw0 + Math.PI);
  const e = { stage: 1, left: FLIGHT + 1, x: FROM.x, y: FROM.y, alt: 1, yaw: yaw0 };
  for (let i = 0; i < 40 * 30 && e.stage !== 4; i++) {
    e.left -= TICK;
    if (e.stage === 1) {
      const k0 = Math.min(1, Math.max(0, (FLIGHT - e.left) / (FLIGHT - SETTLE))), k = 1 - (1 - k0) * (1 - k0);
      e.x = FROM.x + (PAD.x - FROM.x) * k; e.y = FROM.y + (PAD.y - FROM.y) * k;
      e.alt = smooth(e.left / SETTLE);
      if (e.left <= 0) Object.assign(e, { stage: 2, left: 2, x: PAD.x, y: PAD.y, alt: 0 });
    } else if (e.stage === 2) {
      if (e.left <= 0) Object.assign(e, { stage: 3, left: DEPART });
    } else {
      const s = DEPART - e.left;
      if (s < CLIMB) {
        e.alt = smooth(s / CLIMB);
        e.yaw = yaw0 + wrap(home - yaw0) * smooth((s - TURN_AT) / (CLIMB - TURN_AT));
      } else {
        const k = ((s - CLIMB) / (DEPART - CLIMB)) ** 2;
        Object.assign(e, { alt: 1, yaw: home, x: PAD.x + (FROM.x - PAD.x) * k, y: PAD.y + (FROM.y - PAD.y) * k });
      }
      if (e.left <= 0) e.stage = 4;
    }
    out.push({ stage: e.stage, left: Math.ceil(e.left * 10) / 10, x: Math.round(e.x / Q) * Q, y: Math.round(e.y / Q) * Q,
      alt: Math.floor(Math.min(1, Math.max(0, e.alt)) * 255) / 255, yaw: Math.floor(((e.yaw / (2 * Math.PI)) % 1 + 1) % 1 * 65536) / 65536 * 2 * Math.PI });
  }
  for (let i = 0; i < 30; i++) out.push({ ...out[out.length - 1], stage: 4 }); // gone; the frames go on
  return out;
}

// When each frame comes, in ms: 40 ms on the way, give or take jitter ms, in order, and every
// 47th held back 70 ms so the next comes with it.
function arrivals(n: number, jitter: number): number[] {
  let s = 7;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const a: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = Math.abs(rnd() + rnd() + rnd() - 1.5) * 2 * jitter + (jitter && i % 47 === 0 ? 70 : 0);
    a.push(Math.max(i ? a[i - 1] : 0, 1000 + i * 1000 / 30 + 40 + j));
  }
  return a;
}

interface Drawn { t: number; h: number; heading: number; pitch: number; roll: number; mx: number; my: number; mz: number; outro: boolean }
// The body's middle in the world, as Helis.evacAt finds it, what the camera rides.
function middle(f: InstanceType<typeof HueyFlight>): [number, number, number] {
  let x = 0.7, y = 1.4, z = 0;
  [x, y] = [x * Math.cos(-f.pitch) - y * Math.sin(-f.pitch), x * Math.sin(-f.pitch) + y * Math.cos(-f.pitch)];
  [y, z] = [y * Math.cos(f.roll) - z * Math.sin(f.roll), y * Math.sin(f.roll) + z * Math.cos(f.roll)];
  [x, z] = [x * Math.cos(f.heading) + z * Math.sin(f.heading), -x * Math.sin(f.heading) + z * Math.cos(f.heading)];
  return [f.x + x, f.h + y, f.y + z];
}

// The page drawing it at 60 Hz, as Helis.updateEvac does.
function draw(sent: Sent[], at: number[]): Drawn[] {
  const g = new Game(), fl = new HueyFlight(), out: Drawn[] = [];
  g.reset({ t: 'welcome', w: 200, h: 200, tickRate: 30, sites: [] } as unknown as Parameters<typeof g.reset>[0]);
  let i = 0, last = 0, made = false, cur: Sent | null = null;
  for (let now = 1000; now < at[at.length - 1]; now += 1000 / 60) {
    for (; i < sent.length && at[i] <= now; i++) {
      const f = g.pending, s = sent[i];
      f.tick = i + 1; f.evac = s.stage; f.evacLeft = s.left; f.evacX = s.x; f.evacY = s.y; f.evacAlt = s.alt; f.evacYaw = s.yaw;
      f.nCreeps = 0; f.nPlayers = 0;
      g.advance(at[i]);
      cur = s;
    }
    const t = now / 1000, dt = last ? t - last : 0;
    last = t;
    if (!cur) continue;
    g.interpolate(now);
    const e = g.evac;
    let outro = false;
    if (made && cur.stage === 4 && e.done) {
      if (!fl.outro(t, dt)) break;
      outro = true;
    } else {
      if (!e.on || cur.stage === 1 && cur.left > FLIGHT) continue;
      if (!made) { made = true; fl.reset(); }
      fl.fly(e, t, dt);
    }
    const [mx, my, mz] = middle(fl);
    out.push({ t, h: fl.h, heading: fl.heading, pitch: fl.pitch, roll: fl.roll, mx, my, mz, outro });
  }
  return out;
}

for (const jitter of [0, 9]) {
  const d = draw(flight(), arrivals(flight().length, jitter)), at = `with ${jitter} ms of jitter`;
  want(`${at}: the Huey never flew off`, d.some((p) => p.outro));
  let cam = 0, roll = 0, head = 0, wob = 0, wobPitch = 0, onSkids = 0;
  for (let i = 1; i + 1 < d.length; i++) {
    if (d[i].t < d[0].t + 0.6) continue; // it shows at the map's edge already flying
    const a = d[i - 1], b = d[i], c = d[i + 1], dt2 = ((c.t - a.t) / 2) ** 2;
    const d2 = (k: 'mx' | 'my' | 'mz' | 'heading' | 'roll') => (c[k] - 2 * b[k] + a[k]) / dt2;
    cam = Math.max(cam, Math.hypot(d2('mx'), d2('my'), d2('mz')));
    roll = Math.max(roll, Math.abs(d2('roll'))); head = Math.max(head, Math.abs(d2('heading')));
    // A wobble: off the parabola through the half second round it, which a steady turn or
    // climb is on.
    if (i >= 14 && i + 14 < d.length) {
      const p = d[i - 7], q = d[i + 7], p2 = d[i - 14], q2 = d[i + 14];
      const w = (k: 'mx' | 'my' | 'mz' | 'pitch') => (p[k] + q[k]) / 2 - (p2[k] + q2[k]) / 8 - 3 * b[k] / 4;
      wob = Math.max(wob, Math.hypot(w('mx'), w('my'), w('mz')));
      wobPitch = Math.max(wobPitch, Math.abs(w('pitch')));
    }
    // No bank while its skids are within half a metre of the pad: only the sway, eased in with
    // the height without the bob (found again from the height drawn).
    if (b.h < 0.5) {
      let hp = b.h;
      for (let k = 0; k < 8; k++) hp = b.h - Math.sin(b.t * 2.1) * 0.12 * smooth(hp);
      onSkids = Math.max(onSkids, Math.abs(b.roll - Math.sin(b.t * 1.3) * 0.03 * smooth(hp)));
    }
  }
  // Before this, the camera's target jumped by 450 tiles/s² or more as the frames came (117
  // as the outro took over), rolled on its skids by up to 0.45 rad at 1000 rad/s², and wobbled
  // 125 to 1000 mm off its line, its nose 55 mrad.
  want(`${at}: the camera's target jolts at ${cam.toFixed(0)} tiles/s², want under 60`, cam < 60);
  want(`${at}: it rolls at ${roll.toFixed(0)} rad/s², want under 20`, roll < 20);
  want(`${at}: its heading jolts at ${head.toFixed(0)} rad/s², want under 10`, head < 10);
  want(`${at}: it wobbles ${(wob * 1000).toFixed(0)} mm off its path, want under 50`, wob < 0.05);
  want(`${at}: its nose wobbles ${(wobPitch * 1000).toFixed(0)} mrad, want under 15`, wobPitch < 0.015);
  console.log(`huey: ${at}: jolts ${cam.toFixed(1)} tiles/s², roll ${roll.toFixed(1)} rad/s², heading ${head.toFixed(1)} rad/s², wobble ${(wob * 1000).toFixed(0)} mm, nose ${(wobPitch * 1000).toFixed(1)} mrad, bank on skids ${onSkids.toFixed(4)}`);
  want(`${at}: it banks ${onSkids.toFixed(3)} rad on its skids, want next to none`, onSkids < 0.005);
}

// On the pad, its skids down, the hull holds still: no sway, no bob, no nod, for as long as it
// waits there. It used to rock 0.03 rad about its long axis the whole time.
{
  const fl = new HueyFlight(), pose = { on: true, done: false, x: PAD.x, y: PAD.y, alt: 0, yaw: 1 };
  let moved = 0;
  for (let i = 0; i <= 6 * 60; i++) {
    fl.fly(pose, 3 + i / 60, i ? 1 / 60 : 0);
    moved = Math.max(moved, Math.abs(fl.roll), Math.abs(fl.pitch), Math.abs(fl.h));
  }
  console.log(`huey: on the pad: rolls, nods or bobs ${(moved * 1000).toFixed(2)} mrad or mm at most`);
  want(`on the pad it rolls, nods or bobs ${(moved * 1000).toFixed(2)} mrad or mm, want none`, moved === 0);
}

// A supply drop's clock: the frames count down in tenths rounded up, coming unevenly. Drawn as it
// came, less the time since, it ran back by up to a tenth of a second every few frames.
{
  const at = arrivals(600, 9);
  let left = NaN, i = 0, frameAt = 0, tenths = 0, last = 0, back = 0, off = 0;
  for (let now = at[0]; now < at[at.length - 1]; now += 1000 / 60) {
    for (; i < at.length && at[i] <= now; i++) { frameAt = at[i]; tenths = Math.ceil((30 - i * TICK) * 10) / 10; }
    const dt = last ? (now - last) / 1000 : 0, was = left;
    last = now;
    left = dropClock(left, tenths, Math.min(0.1, (now - frameAt) / 1000), dt);
    if (dt) back = Math.max(back, Math.abs(was - dt - left));
    off = Math.max(off, Math.abs(left - (30 - (now - 1040) / 1000 * 1)));
  }
  console.log(`huey: a drop's clock: ${(back * 1000).toFixed(2)} ms off a steady run, ${(off * 1000).toFixed(0)} ms off the host's`);
  want(`a drop's clock steps ${(back * 1000).toFixed(1)} ms off a steady run, want under 5`, back < 0.005);
  want(`a drop's clock is ${(off * 1000).toFixed(0)} ms off the host's, want under 200`, off < 0.2);
}

if (bad > 0) process.exit(1);
console.log('huey: the evac Huey and the supply drops fly smoothly through uneven frames');
