// How each archetype stands (build spec 3.1, video.md 1-8): one row per outfit of look.ts, in
// its order. The idle (idle.ts) starts from this pose and sways on it; the gait keeps a little
// of the chest's and head's set. Same motion, a different person: the soldier square and chin
// down, the student narrow and fidgety, the farmer stooped, the biker leaning back.
//
// Lengths in metres of a figure of height 1 (the build's stature scales them), angles in rad.
// Turns are for the survivor's own right side; the idle mirrors them when the weight goes to the
// other foot.
export interface Stance {
  name: string;
  width: number;     // feet apart, centre to centre, in shoulder widths
  fwd: number;       // the front foot ahead of the back one, m
  front: 0 | 1;      // the foot in front: 0 left, 1 right
  hipYaw: number;    // feet and hips turned off the aim (the bladed stance), + to the left
  shift: number;     // the pelvis over the back (support) foot, fraction of height
  drop: number;      // the knees soft: the pelvis lowered, m
  hunch: number;     // the spine pitched forward (+) or back (-)
  chestYaw: number;  // the chest turned back against the hips
  roll: number;      // the shoulder line rolled against the hip line
  headYaw: number; headPitch: number; headRoll: number;   // back the other way; chin down (+)
  sway: number;      // the weight sway's size, 1 the spec's +-4 cm
  period: number;    // the sway's period, s
  glance: number;    // how far the glances go, 1 = 20-40 degrees
}

const D = Math.PI / 180;
const row = (name: string, width: number, fwd: number, front: 0 | 1, hipYaw: number, shift: number, drop: number, hunch: number, chestYaw: number,
  roll: number, headYaw: number, headPitch: number, headRoll: number, sway: number, period: number, glance: number): Stance =>
  ({ name, width, fwd, front, hipYaw: hipYaw * D, shift, drop, hunch: hunch * D, chestYaw: chestYaw * D, roll: roll * D,
    headYaw: headYaw * D, headPitch: headPitch * D, headRoll: headRoll * D, sway, period, glance });

export const STANCES: Stance[] = [
  //   name          width  fwd  front hipYaw shift drop hunch chest roll  hYaw hPit hRoll sway period glance
  row('paramedic',   1.40, 0.10, 0,   18,   0.035, 0.030, 4,   -7,   4,    5,   4,   -2,   1.0, 3.0, 1.0),
  row('mechanic',    1.50, 0.09, 1,   24,   0.045, 0.035, 7,   -9,   5,    7,   6,   -4,   1.1, 3.3, 0.8),
  row('hunter',      1.55, 0.12, 0,   28,   0.030, 0.050, 6,   -6,   3,    4,   9,   -2,   0.7, 3.4, 1.1),
  row('student',     1.30, 0.08, 1,   14,   0.040, 0.025, 2,   -6,   6,    6,   -2,  5,    1.3, 2.7, 1.3),
  row('builder',     1.60, 0.08, 0,   20,   0.035, 0.035, -2,  -8,   4,    5,   3,   -3,   0.9, 3.5, 0.9),
  row('nurse',       1.35, 0.10, 1,   16,   0.050, 0.025, 3,   -7,   6,    6,   2,   5,    1.1, 2.9, 1.0),
  row('biker',       1.60, 0.11, 0,   26,   0.040, 0.030, -4,  -10,  5,    7,   -3,  -3,   0.9, 3.6, 0.8),
  row('farmer',      1.45, 0.10, 1,   20,   0.035, 0.040, 9,   -6,   3,    4,   7,   -3,   0.8, 3.2, 0.9),
  row('ex-soldier',  1.50, 0.12, 0,   30,   0.030, 0.045, 5,   -8,   3,    5,   10,  -2,   0.6, 3.1, 1.2),
  row('office',      1.30, 0.08, 1,   12,   0.040, 0.025, 6,   -5,   6,    6,   5,   6,    1.0, 3.0, 1.0),
];
export const stanceOf = (arch: number): Stance => STANCES[((arch % STANCES.length) + STANCES.length) % STANCES.length];
