// The idle (build spec 3.1, video.md 9-13): standing is never still. On the archetype's base
// pose (stance.ts) the weight sways from side to side on a slow loop, the chest and head after
// the pelvis; the weight goes over to the other foot every 4 to 8 s, the pelvis first and the
// unloaded foot set down again after; the head glances aside now and then (never with the gun
// up); the chest breathes faster when winded or hurt; a survivor low on health hunches and
// stands narrower. Every period and phase comes from the survivor's seed, so eight survivors
// never sway in step. Frame-rate exact: the loops run on the page's clock, the eases on
// hero/math.ts springs. LOCO's; loco.ts reads it and puts it on the body and the feet.
import { Crit, damp } from '../math';
import type { HeroInput } from '../types';
import type { Stance } from './stance';

// A number in [0, 1) from a seed and a counter, the same on every page.
export const hash = (seed: number, k: number): number => {
  const s = Math.sin(seed * 12.9898 + k * 78.233 + 0.5) * 43758.5453;
  return s - Math.floor(s);
};

export interface IdleState {
  sx: Crit;            // the weight: +1 over the back foot, -1 over the front one
  side: number;        // where it is going
  next: number;        // when it shifts next (s, page clock)
  n: number;           // shifts so far
  replant: number;     // when the unloaded foot is set down again (s), -1 none
  nudge: [number, number];   // each foot's small move from its home, m forward
  glance: Crit; gGoal: number; gNext: number; gEnd: number; gn: number;
  breath: number; rate: Crit; hurt: number;
  t0: number;          // the page clock at the start (s)
}
export const idleState = (): IdleState => ({
  sx: new Crit(1), side: 1, next: -1, n: 0, replant: -1, nudge: [0, 0],
  glance: new Crit(), gGoal: 0, gNext: -1, gEnd: -1, gn: 0, breath: 0, rate: new Crit(16 / 60), hurt: 0, t0: -1,
});

// What the idle asks of the body this frame, in the stance's frame (x forward along the hips,
// z to their left), metres and radians. The pelvis offset already includes the shift and the
// sway; the feet's homes are the archetype's stance; replant names a foot to set down again.
export interface IdleOut {
  px: number; py: number; pz: number;
  sRoll: number; sPitch: number; sYaw: number;   // the spine (torso), on top of the aim
  hYaw: number; hPitch: number; hRoll: number;   // the head, on the spine
  home: [[number, number], [number, number]];    // each foot (L, R): forward, left
  replant: number; width: number;
}
export const idleOut = (): IdleOut => ({ px: 0, py: 0, pz: 0, sRoll: 0, sPitch: 0, sYaw: 0, hYaw: 0, hPitch: 0, hRoll: 0, home: [[0, 0], [0, 0]], replant: -1, width: 0.5 });

const TAU = Math.PI * 2;

// One frame of the idle. st: the archetype's stance; tall: the figure's height (m); shoulders:
// the shoulder width (m); life: how much it shows (1 standing at rest, 0 moving, down or busy);
// calm: 0 while the gun is up, a reload or a taunt (no glances then).
export function idleStep(s: IdleState, st: Stance, i: HeroInput, tall: number, shoulders: number, life: number, calm: number, o: IdleOut): void {
  const t = i.now / 1000, dt = i.dt, sd = i.seed;
  if (s.t0 < 0) { s.t0 = t; s.next = t + 2 + 3 * hash(sd, 1); s.gNext = t + 1.5 + 2 * hash(sd, 2); }
  // The weight over to the other foot every 4 to 8 s, only while at rest (moving, it waits).
  o.replant = -1;
  if (t >= s.next) {
    if (life > 0.9) {
      s.n++; s.side = -s.side; s.replant = t + 0.45 + 0.2 * hash(sd, 40 + s.n);
      // The unloaded foot goes down a little forward or back of where it was.
      const k = s.side > 0 ? st.front : 1 - st.front;
      s.nudge[k] = (hash(sd, 60 + s.n) - 0.5) * 0.08;
    }
    s.next = t + 4 + 4 * hash(sd, 10 + s.n);
  }
  if (s.replant > 0 && t >= s.replant) { o.replant = s.side > 0 ? st.front : 1 - st.front; s.replant = -1; }
  // Mostly on the back foot: a shift to the front one is shorter and less far.
  const sx = s.sx.step(s.side > 0 ? 1 : -0.6, 0.28, dt);

  // Hurt: hunched over and narrower; breath faster winded or hurt.
  s.hurt = damp(s.hurt, i.hpFrac < 0.3 && i.alive ? 1 : 0, 0.3, dt);
  const rate = s.rate.step(i.winded ? 28 / 60 : i.hpFrac < 0.3 ? 22 / 60 : 16 / 60, 1.2, dt);
  s.breath = (s.breath + TAU * rate * dt) % TAU;
  const br = Math.sin(s.breath);

  // The sway: the pelvis side to side on its own period, up and down a quarter cycle ahead;
  // the chest 120 ms behind it and the head 200 ms, as a tilt back against it.
  const per = st.period * (1 + 0.1 * (2 * hash(sd, 3) - 1)), w = TAU / per, ph = TAU * hash(sd, 4);
  const amp = 0.018 * st.sway * life;
  const lat = amp * Math.sin(w * t + ph), up = 0.01 * st.sway * life * Math.sin(w * t + ph + Math.PI / 2);
  const latC = amp * Math.sin(w * (t - 0.12) + ph), latH = amp * Math.sin(w * (t - 0.2) + ph);

  // Where the feet stand: the stance's width, the front foot ahead.
  const width = 0.78 * st.width * shoulders * (1 - 0.1 * s.hurt);
  o.width = width;
  const f = st.front, half = st.fwd * 0.3;
  o.home[f][0] = half + s.nudge[f]; o.home[f][1] = f === 0 ? width / 2 : -width / 2;
  o.home[1 - f][0] = -half + s.nudge[1 - f]; o.home[1 - f][1] = f === 0 ? -width / 2 : width / 2;
  // The pelvis over the support foot (sx +1 the back one), and the sway on top.
  const back = 1 - f, sup = sx > 0 ? back : f, ax = Math.abs(sx);
  const shift = 0.45 * st.shift * tall * ax * life;
  const hx = o.home[sup][0], hz = o.home[sup][1], hl = Math.hypot(hx, hz) || 1;
  o.px = hx / hl * shift * 0.35;
  o.pz = hz / hl * shift + lat;
  o.py = (0.02 - 0.1 * st.drop) * life + up - 0.02 * s.hurt * life;
  // The shoulder line rolled against the hip line, the chest after the sway; the spine pitched
  // as the archetype stands, breathing, hunched when hurt.
  const side = Math.sign(hz) * ax;
  o.sRoll = (-st.roll * side + (latC - lat) * 0.9 - lat * 0.6) * life;
  o.sPitch = (st.hunch + 0.1 * s.hurt) * life + 0.05 * br * life;
  o.sYaw = -st.chestYaw * life;
  // The head back the other way, level-ish, a glance now and then.
  if (t >= s.gNext) {
    s.gn++;
    const dir = hash(sd, 80 + s.gn) < 0.5 ? -1 : 1, deg = 20 + 20 * hash(sd, 90 + s.gn);
    s.gGoal = dir * deg * Math.PI / 180 * st.glance;
    s.gEnd = t + 0.6 + 0.7 * hash(sd, 100 + s.gn);
    s.gNext = s.gEnd + 3 + 3 * hash(sd, 110 + s.gn);
  }
  const look = t < s.gEnd ? s.gGoal * calm * life : 0;
  const g = s.glance.step(look, 0.1, dt);
  o.hYaw = (st.chestYaw * 0.8 - st.headYaw * 0.3) * life + g;
  o.hPitch = (st.headPitch - st.hunch * 0.6) * life - 0.018 * br * life;
  o.hRoll = (st.headRoll * side + (latH - latC) * 1.2 + lat * 0.5) * life;
}
