import type { Sight } from './sight';

// The night's light, decided apart from three so a test can load it (test/nightlight.mts): how
// dark a wave is on each difficulty, what the moon, the sky and the lights give at that
// darkness, how far a flashlight reaches, and which teammates' flashlights are drawn. The
// scene (scene/world.ts) only applies what this says.

// How dark a difficulty's night is: 0 on easy and normal, 1 on hard, 2 on brutal. dark and
// cone are the welcome's (hard has dark, brutal a cone as well). The world eases between
// them, so a change of difficulty in play fades over.
export function nightDepth(dark: number, cone: number): number {
  return cone ? 2 : dark ? 1 : 0;
}

// How the night and its depth move towards where they are going: a part of the way each
// second (RATE), but never slower than CREEP a second, so they arrive, exactly, in a few
// seconds. Easing by a part of the way alone never gets there: a break would keep a sliver of
// night, and with it the night lights' shadow passes, all day.
const RATE = 0.6, CREEP = 0.05;
export function ease(v: number, goal: number, dt: number): number {
  const d = goal - v, step = Math.max(Math.abs(d) * Math.min(1, dt * RATE), CREEP * dt);
  return Math.abs(d) <= step ? goal : v + Math.sign(d) * step;
}

// The lights at a mood m (0 day, 1 a wave's night) and a depth (nightDepth, eased).
// Intensities are three's; sun is the sun by day and the moon at night (world.ts turns its
// colour). grade is how far the retro pass's cold night grade goes. flash and lamp are the
// flashlights' and the generator lamp's full intensity, before each light's own fade. pool
// is the faint light round a survivor that shows their pool of sight. rim is the cold floor
// under a figure (paint.ts uRim), so one in sight but outside the lights still reads.
export interface Mood { sun: number; hemi: number; fill: number; grade: number; flash: number; lamp: number; pool: number; rim: number }

// The day's lights, as world.ts had them: by day nothing here changes the picture.
export const SUN_DAY = 2.48, HEMI_DAY = 1, FILL_DAY = 0.85;

// At night, per depth (normal, hard, brutal). The moon is weak and cold so the warm beams and
// the lamp are the light; the sky and the camera's fill are the floor that keeps a creep in
// sight readable against the ground, brutal's too. The grade is held back from the old
// dusk's 0.35 so it does not cool the beams with the rest.
const NIGHT: readonly Mood[] = [
  { sun: 0.8, hemi: 0.42, fill: 0.36, grade: 0.24, flash: 15, lamp: 9, pool: 14, rim: 0.02 },
  { sun: 0.25, hemi: 0.12, fill: 0.18, grade: 0.28, flash: 13, lamp: 8, pool: 12, rim: 0.06 },
  { sun: 0.05, hemi: 0.035, fill: 0.16, grade: 0.3, flash: 12, lamp: 8, pool: 10, rim: 0.08 },
];

export function mood(m: number, depth: number): Mood {
  const d = Math.max(0, Math.min(NIGHT.length - 1, depth));
  const i = Math.min(NIGHT.length - 2, Math.floor(d)), t = d - i;
  const at = (k: keyof Mood) => NIGHT[i][k] + (NIGHT[i + 1][k] - NIGHT[i][k]) * t;
  const mix = (day: number, night: number) => day + (night - day) * m;
  return {
    sun: mix(SUN_DAY, at('sun')), hemi: mix(HEMI_DAY, at('hemi')), fill: mix(FILL_DAY, at('fill')),
    grade: at('grade') * m, flash: at('flash') * m, lamp: at('lamp') * m, pool: at('pool') * m,
    rim: at('rim') * m,
  };
}

// How far a flashlight's light reaches on easy and normal, where it shows nothing the team
// would not see anyway.
export const FLASH_REACH = 20;

// How far a survivor's flashlight lights: on hard and brutal (dark set) no further than they
// see at night, night their survivorSight with night set and no goggles (their pool on hard,
// the beam on brutal, the rifle's scope too), so a light never shows what the team's sight
// does not; see is the weather's sightMul.
export function beamReach(dark: number, night: Sight, see: number): number {
  return dark ? Math.min(FLASH_REACH, (night.beam || night.all) * see) : FLASH_REACH;
}

// How far the faint light round a survivor reaches: on hard and brutal their pool of sight
// at night (all), so it shows what they see round them and no further; on easy and normal,
// where the team sees everything, POOL_REACH, enough to join the holder to their beam.
export const POOL_REACH = 4;
export function poolReach(dark: number, night: Sight, see: number): number {
  return dark ? Math.min(FLASH_REACH, night.all * see) : POOL_REACH;
}

// A teammate who might carry a lit flashlight: ok when living, on foot and not in goggles.
export interface Holder { id: number; x: number; y: number; ok: boolean; reach: number }

// How many teammates' beams are drawn besides your own.
export const MATE_BEAMS = 2;
// Per second, how fast a beam fades in or out: a quarter of a second.
const FADE = 4;
// A teammate holding a beam keeps it against one this much nearer, tiles; and keeps it until
// their light is this much further from the view than it took to be picked.
const KEEP = 4, KEEP_VIEW = 3;

// Which teammates' flashlights are drawn: the nearest MATE_BEAMS whose light can reach the
// view. A slot keeps its teammate until another is KEEP tiles nearer, and fades its light out
// before it goes to someone else, so beams neither swap back and forth nor jump.
export class BeamPicker {
  readonly slots: { id: number; w: number }[] = [];
  constructor(n = MATE_BEAMS) { for (let i = 0; i < n; i++) this.slots.push({ id: -1, w: 0 }); }

  // mates: everyone but you. near: where nearness is measured from (you, or the view with you
  // down). view: the view's middle and how far from it the ground on screen reaches.
  update(mates: Holder[], near: { x: number; y: number }, view: { x: number; y: number; r: number }, dt: number): void {
    const held = new Set(this.slots.filter((s) => s.id >= 0).map((s) => s.id));
    const ranked: { id: number; d: number }[] = [];
    for (const h of mates) {
      if (!h.ok) continue;
      const keep = held.has(h.id);
      if (Math.hypot(h.x - view.x, h.y - view.y) > view.r + h.reach + (keep ? KEEP_VIEW : 0)) continue;
      ranked.push({ id: h.id, d: Math.hypot(h.x - near.x, h.y - near.y) - (keep ? KEEP : 0) });
    }
    ranked.sort((a, b) => a.d - b.d || a.id - b.id);
    const want = new Set(ranked.slice(0, this.slots.length).map((r) => r.id));
    const k = Math.min(1, dt * FADE);
    for (const s of this.slots) {
      if (s.id >= 0 && want.has(s.id)) { s.w = Math.min(1, s.w + k); continue; }
      s.w = Math.max(0, s.w - k);
      if (s.w > 0) continue;
      s.id = -1;
    }
    // An empty slot takes a wanted teammate no slot has, nearest first.
    for (const r of ranked) {
      if (!want.has(r.id) || this.slots.some((s) => s.id === r.id)) continue;
      const free = this.slots.find((s) => s.id < 0);
      if (!free) break;
      free.id = r.id; free.w = 0;
    }
  }
}

// Eases a light's weight towards on (1) or off (0) at the beams' fade.
export function fade(w: number, on: boolean, dt: number): number {
  const k = Math.min(1, dt * FADE);
  return on ? Math.min(1, w + k) : Math.max(0, w - k);
}
