// Gunfire and explosions lighting the weather fog (src/scene/fogglow.ts): nothing without weather
// fog, more in a thicker one, a bigger blast wider and longer than a shot, sustained fire a glow
// that flickers without going out or building up, and a pool that never grows.
// Run by `npm run check`.
import { load } from './bundle.mts';

const { FogGlow, GLOWS, FIRE, SPARK, glowStrength, turretFlash, blastTone, shotRadius, shotPeak, burstRadius, burstPeak, burstFade } =
  await load<typeof import('../src/scene/fogglow.ts')>('scene/fogglow.ts');

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { bad++; console.error(`fogglow: ${what}`); }
}

// The weathers by number (protocol.ts Weather): 1 is weather fog.
want('no strength in clear weather', glowStrength(0, 1) === 0);
for (let w = 2; w < 8; w++) want(`no strength in weather ${w}, haze or not`, glowStrength(w, 1) === 0);
want('no strength before the weather fog has come', glowStrength(1, 0) === 0);
want('thicker weather fog glows more', glowStrength(1, 0.3) < glowStrength(1, 0.6) && glowStrength(1, 0.6) < glowStrength(1, 1));

type Pool = InstanceType<typeof FogGlow>;
const pool = (strength = 1): Pool => { let s = 1; const g = new FogGlow(() => (s = (s * 16807) % 2147483647) / 2147483647); g.update(0, strength); return g; };
const lit = (g: Pool) => g.lit.reduce((n, v) => n + (v > 0 ? 1 : 0), 0);
const most = (g: Pool) => Math.max(...g.lit);
const DT = 1 / 60;

{
  const g = pool(0);
  g.shot(5, 5, 1); g.burst(9, 9, 3); g.update(DT, 0);
  want('a shot or a burst lights nothing without weather fog', lit(g) === 0);
  const h = pool();
  h.burst(9, 9, 3); h.update(DT, 1); h.update(DT, 0);
  want('a glow outlives the weather fog', lit(h) === 0);
  const o = pool();
  o.off = true; o.burst(9, 9, 3); o.update(DT, 1);
  want('one turned off lights', lit(o) === 0);
}

// How long one lasts above a tenth, and how bright it gets.
function run(fire: (g: Pool) => void): { secs: number; peak: number; end: number } {
  const g = pool();
  fire(g);
  let secs = 0, peak = 0;
  for (let i = 0; i < 300; i++) { g.update(DT, 1); if (most(g) > 0.1) secs += DT; peak = Math.max(peak, most(g)); }
  return { secs, peak, end: lit(g) };
}
const shot = run((g) => g.shot(0, 0, 1)), rocket = run((g) => g.burst(0, 0, 2.5)), strike = run((g) => g.burst(0, 0, 5));
want(`a shot lasts ${shot.secs.toFixed(2)} s, not brief`, shot.secs > 0.08 && shot.secs < 0.4);
want('a rocket\'s burst is no longer and brighter than a shot', rocket.secs > shot.secs * 1.5 && rocket.peak > shot.peak);
want('a bigger blast is no longer and brighter', strike.secs > rocket.secs && strike.peak > rocket.peak && strike.secs < 3);
want('a glow never ends', shot.end === 0 && rocket.end === 0 && strike.end === 0);
want('sizes do not grow with the gun and the blast', shotRadius(0.8) < shotRadius(1.6) && shotRadius(3) < burstRadius(1.5) && burstRadius(1.5) < burstRadius(4)
  && shotPeak(3) < burstPeak(0.5) && burstFade(1.5) < burstFade(4));
want('thin weather fog glows as good as not at all', glowStrength(1, 0.35) > 0.5 && glowStrength(1, 0.35) < 0.7);
want('a big blast glares over its own flames', burstPeak(100) <= 1.1);
// A grenade's flames are out by about 0.75 s: its glow goes with them.
const after = pool();
after.burst(0, 0, 2.5);
for (let i = 0; i < 45; i++) after.update(DT, 1);
want(`a grenade's glow outlasts its flames, ${most(after).toFixed(2)} left`, most(after) < 0.12);
want('a turret\'s tracers are lost in its own glow', [5, 6, 8, 9, 10].every((k) => shotPeak(turretFlash(k)!.size) < 0.85));
want('a huge blast lights the whole map', burstRadius(100) === burstRadius(1000) && burstRadius(100) <= 16);

// A minigun, a round every tick of 20 Hz, and an SMG, one every other: one glow, which after its
// first moment never goes out, never passes a single round's strength, and does flicker.
for (const [what, every] of [['a minigun', 3], ['an SMG', 6]] as const) {
  const g = pool();
  let lo = Infinity, hi = 0, jump = 0, was = 0;
  for (let i = 0; i < 600; i++) {
    if (i % every === 0) g.shot(10 + Math.sin(i) * 0.3, 10, 1.1);
    g.update(DT, 1);
    if (i > 30) { lo = Math.min(lo, most(g)); hi = Math.max(hi, most(g)); jump = Math.max(jump, Math.abs(most(g) - was)); }
    was = most(g);
    want(`${what} takes ${lit(g)} glows`, lit(g) === 1);
  }
  want(`${what} builds up to ${hi.toFixed(2)}`, hi <= shotPeak(1.1));
  want(`${what} strobes: ${lo.toFixed(2)} to ${hi.toFixed(2)}, ${jump.toFixed(2)} in a frame`, lo > hi * 0.3 && jump < hi * 0.4);
  want(`${what} does not flicker`, lo < hi * 0.85);
}

{
  // Fire all over: the pool stays its size, and a burst takes a shot's place in a full one.
  const g = pool();
  for (let i = 0; i < 200; i++) g.shot((i % 20) * 6, Math.floor(i / 20) * 6, 1);
  g.update(DT, 1);
  want('a full pool grew', lit(g) === GLOWS && g.x.length === GLOWS);
  g.burst(500, 500, 3); g.update(DT, 1);
  want('a burst found no place among the shots', [...g.x].includes(500));
  for (let i = 0; i < GLOWS; i++) g.burst(1000 + i * 9, 0, 3);
  g.shot(-50, -50, 1); g.update(DT, 1);
  want('a shot put out a burst', ![...g.x].includes(-50));
}
{
  // A shot beside a burst does not keep the burst's wide glow lit.
  const g = pool();
  g.burst(0, 0, 4);
  for (let i = 0; i < 240; i++) { if (i % 3 === 0) g.shot(0.5, 0, 1); g.update(DT, 1); }
  want('a gun keeps a burst\'s glow lit', lit(g) === 1 && Math.abs(Math.max(...[...g.r].filter((_, i) => g.lit[i] > 0)) - shotRadius(1)) < 1e-3);
}
{
  const g = pool();
  g.view(0, 0, 20);
  g.shot(60, 0, 1); g.burst(0, 90, 3); g.update(DT, 1);
  want('fire far out of view takes a glow', lit(g) === 0);
  g.burst(22, 0, 3); g.update(DT, 1);
  want('fire just out of view does not light the edge of it', lit(g) === 1);
}

// Turrets by kind (protocol.ts): 5 gun, 6 cannon, 7 frost, 8 tesla, 9 sniper, 10 missiles.
want('the frost tower throws no fire', turretFlash(7) === null);
want('a coil sparks', turretFlash(8)?.tone === SPARK);
want('the big turrets flash no bigger than the gun', [6, 9, 10].every((k) => turretFlash(k)!.size > turretFlash(5)!.size && turretFlash(k)!.tone === FIRE));
// Blasts by kind: explosions, an airstrike, napalm, a Tank Buster's and a Hellfire's light it; a
// slam, found loot, a taunt, a revive, bile, a crit and the storm's lightning do not.
want('an explosion throws no light', [0, 4, 16, 22, 23].every((k) => blastTone(k) === FIRE));
want('what is no explosion throws light', [1, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 17, 19, 24].every((k) => blastTone(k) === null));

if (bad) process.exit(1);
console.log('fogglow: shots and blasts light the weather fog and no other weather, sized by the blast, flickering under sustained fire, in a fixed pool');
