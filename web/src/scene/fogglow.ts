import { BlastKind, K_CANNON, K_FROST, K_MISSILE, K_SNIPER, K_TESLA, Weather } from '../protocol';

// Gunfire and explosions lighting the weather fog round them: a fixed pool of soft pools of
// light on the map, which the scene's fog node (fow.ts) lays over the picture where the haze is,
// alike on all that stands there. So a survivor lost in the weather fog stays as lost: the haze
// between is what brightens, never a surface, and the glow says where there is fire, not who
// stands there.
// Only numbers here, no three.js, so web/test/fogglow.mts can try them.

// Glows at once. The fog node works out every one for every pixel of haze, so they are few:
// fire from about one spot shares one, and fire too far out of view takes none.
export const GLOWS = 12;
// Shots this near a glow (tiles) keep it lit instead of taking another, and bursts likewise.
const SHOT_NEAR = 2.2, BURST_NEAR = 2.5;
// Seconds a glow takes to come up, and a shot's to fall to a third: long enough that a fast gun's
// rounds run together into a glow that flickers, too long for the screen to strobe.
const RISE = 0.03, SHOT_FADE = 0.13;
// How much of its strength a round's glow may lack, by chance: the flicker of sustained fire.
const FLICKER = 0.4;
// The widest a glow gets, tiles, and below what strength it is over.
const WIDEST = 15, OVER = 0.01;

// The light's colour, linear: fire, and the violet of a coil's spark.
export type Tone = readonly [number, number, number];
export const FIRE: Tone = [1, 0.62, 0.18], SPARK: Tone = [0.62, 0.55, 1];

// How strongly the weather lets the haze light, 0..1: how thick the weather fog is, and nothing
// in any other weather, haze or not (a storm's, or the day's dust). The root, because the fog node
// has the haze's own thickness in the glow already, and counted twice a thin one never lit.
export function glowStrength(weather: number, amt: number): number {
  return weather === Weather.Fog ? Math.sqrt(Math.max(0, Math.min(1, amt))) : 0;
}

// A shot's glow by its muzzle flash's size (effects.ts: 0.8 a pistol's, 1.6 a rocket's launch):
// how far round it reaches, in tiles, and how bright.
const flash = (size: number) => Math.max(0.5, Math.min(3, size));
export const shotRadius = (size: number) => 3 + 1.3 * flash(size);
export const shotPeak = (size: number) => Math.min(1, 0.55 + 0.2 * flash(size));
// A burst's by its reach in tiles: wider, brighter and longer the bigger it is, but over with its
// flames and never so bright that they are lost in it.
export const burstRadius = (reach: number) => Math.min(WIDEST, 4.5 + 2 * Math.max(0.5, reach));
export const burstPeak = (reach: number) => Math.min(1.1, 1 + 0.02 * Math.max(0.5, reach));
export const burstFade = (reach: number) => Math.min(0.6, 0.12 + 0.07 * Math.max(0.5, reach));

// The size of the flash a glow is worked out from and the light's tone of a turret of kind k; null for one that throws
// no fire (the frost tower). Smaller than its real flash, so its tracers stand out from the glow.
export function turretFlash(k: number): { size: number; tone: Tone } | null {
  if (k === K_FROST) return null;
  if (k === K_TESLA) return { size: 0.8, tone: SPARK };
  return { size: k === K_SNIPER ? 1.4 : k === K_CANNON || k === K_MISSILE ? 1 : 0.5, tone: FIRE };
}

// The tone of a blast that lights the weather fog, null for one that is no explosion (a shout, a
// slam, a revive, found loot...).
export function blastTone(kind: number): Tone | null {
  switch (kind) {
    case BlastKind.Explosion: case BlastKind.Airstrike: case BlastKind.Napalm: case BlastKind.Buster:
    case BlastKind.Hell: case BlastKind.Erupt: return FIRE;
    case BlastKind.Tesla: case BlastKind.Overload: case BlastKind.Breaker: return SPARK;
    default: return null;
  }
}

export class FogGlow {
  readonly x = new Float32Array(GLOWS);
  readonly z = new Float32Array(GLOWS);
  readonly r = new Float32Array(GLOWS);
  // How strongly each shows now, 0 for a free one, and its colour (three a glow).
  readonly lit = new Float32Array(GLOWS);
  readonly tone = new Float32Array(GLOWS * 3);
  // 0 with no weather fog: the fog node then skips them all.
  strength = 0;
  // Turned off, to look at the picture without them (#lab=fogglow&noglow).
  off = false;
  // What each is heading for, falling away over its fade, and whether a burst's.
  private want = new Float32Array(GLOWS);
  private fade = new Float32Array(GLOWS).fill(1);
  private burstAt = new Uint8Array(GLOWS);
  private vx = 0; private vz = 0; private reach = Infinity;

  constructor(private rnd: () => number = () => Math.random()) {}

  // Where the view looks and how far round it can see: fire further out takes no glow.
  view(x: number, z: number, reach: number): void { this.vx = x; this.vz = z; this.reach = reach; }

  shot(x: number, z: number, size: number, tone: Tone = FIRE): void {
    const r = shotRadius(size), peak = shotPeak(size) * (1 - FLICKER * this.rnd());
    this.add(x, z, r, peak, SHOT_FADE, tone, 0);
  }

  burst(x: number, z: number, reach: number, tone: Tone = FIRE): void {
    this.add(x, z, burstRadius(reach), burstPeak(reach), burstFade(reach), tone, 1);
  }

  private add(x: number, z: number, r: number, peak: number, fade: number, tone: Tone, burst: number): void {
    if (this.strength <= 0 || this.off || Math.hypot(x - this.vx, z - this.vz) > this.reach + r) return;
    const near = burst ? BURST_NEAR : SHOT_NEAR;
    let at = -1, best = near * near, weak = 0;
    for (let i = 0; i < GLOWS; i++) {
      if (this.busy(i) && this.burstAt[i] === burst) {
        const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
        if (d < best) { best = d; at = i; }
      }
      if (this.weight(i) < this.weight(weak)) weak = i;
    }
    if (at >= 0) {
      // The same fire going on: lit again, never past one round's (or burst's) own strength,
      // however many there are, and drifting after whoever fires.
      this.x[at] += (x - this.x[at]) * 0.2; this.z[at] += (z - this.z[at]) * 0.2;
      this.r[at] = Math.max(this.r[at], r); this.fade[at] = Math.max(this.fade[at], fade);
      this.want[at] = Math.max(this.want[at], peak);
      return;
    }
    // A free one, or the weakest if this is stronger.
    if (this.weight(weak) >= peak * r) return;
    this.x[weak] = x; this.z[weak] = z; this.r[weak] = r; this.fade[weak] = fade; this.burstAt[weak] = burst;
    this.want[weak] = peak; this.lit[weak] = 0;
    this.tone[weak * 3] = tone[0]; this.tone[weak * 3 + 1] = tone[1]; this.tone[weak * 3 + 2] = tone[2];
  }

  private busy(i: number): boolean { return this.want[i] > 0 || this.lit[i] > 0; }
  private weight(i: number): number { return Math.max(this.want[i], this.lit[i]) * this.r[i]; }

  // Once a rendered frame: strength is glowStrength's for this frame's weather.
  update(dt: number, strength: number): void {
    this.strength = this.off ? 0 : strength;
    const up = 1 - Math.exp(-dt / RISE);
    for (let i = 0; i < GLOWS; i++) {
      if (!this.busy(i)) continue;
      this.lit[i] += (this.want[i] - this.lit[i]) * up;
      this.want[i] *= Math.exp(-dt / this.fade[i]);
      if (this.strength <= 0 || (this.want[i] < OVER && this.lit[i] < OVER)) this.want[i] = this.lit[i] = 0;
    }
  }
}
