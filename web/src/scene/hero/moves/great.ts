// GREAT: the greatsword (build spec 3.5). A slab of iron the body has to move: carried on the
// right shoulder standing, low at the right hip with the point trailing in a run, and swung from
// a pool of four cuts that follow one another (montante: the body turns with each cut):
//   talho   flat from the right at the waist, round to the left
//   revez   rising from low on the left up over the right shoulder
//   cleave  overhead, straight down into the ground ahead
//   sweep   low at the shins from the right, the body crouched under it
// Each cut, from the swing's edge: the hips go first, the chest after them, the blade last and
// fast (strike 0.12 of the interval, at least 110 ms, to the contact); the blade carries the
// body past the target (0.22), the pelvis sinking under it; then the slow recovery drags the
// point round to the next cut's chamber, the body winding against it.
// Skyfall: the somersault on the art's time, the blade overhead and brought down in an 80 ms
// arc as it lands, held in the ground, levered out. Worldsplitter: raised in one 150 ms arc,
// hauled further back trembling; the chop a 60 ms arc into the ground, held, heaved out.
//
// Blade poses are written in the aim's space (the torso's, before this move's own twist and
// bow): grip position, then roll, heading (+ to the right) and pitch (+ up), as heroMoves Pose.
// The torso's twist is taken back out, so the body turning carries the blade and the blade's
// own keys lag behind it. Every change of path (a swing, an art, the carry) is inertialized
// from where the blade was, and every curve is on the clock, not the frame.
import * as THREE from 'three/webgpu';
import { WEAPON_BASE } from '../../../demo/defs';
import { Art, GREAT } from '../../../protocol';
import { WAIST } from '../../heroKit';
import { MOVES } from '../../heroMoves';
import { bladeClock, type BladeClock } from '../input';
import { Crit, Inertial, type Key, smoother, track } from '../math';
import { addRot } from '../port';
import { Ch, J, type Move } from '../types';

const R90 = Math.PI / 2, BLADE = 1.3;
type N6 = [number, number, number, number, number, number];
// A cut: the blade's chamber, contact and end (aim space), and the body wound in the chamber
// and carried through at the end: [hips' turn, chest's turn (+ right), lunge, sink (0..1 of
// the heave), bow, how low]; the cuts that may follow it.
interface Cut { name: string; c: N6; h: N6; e: N6; bw: N6; be: N6; next: number[] }
const TALHO = 0, REVEZ = 1, CLEAVE = 2, SWEEP = 3;
const CUTS: Cut[] = [
  // flat from high on the right, through at chest height, wrapped low round the left hip
  { name: 'talho', c: [0.14, 0.38, -0.26, R90, 2.4, 1.0], h: [0.34, 0.12, -0.16, R90, 0.25, 0.15], e: [0.34, 0.22, 0.10, R90, -1.8, -0.35],
    bw: [0.45, 0.75, -0.06, 0.2, 0.0, 0.1], be: [-0.4, -0.65, 0.18, 0.6, 0.06, 0.0], next: [REVEZ] },
  // rising from low on the left to high out on the right, the body coming up tall
  { name: 'revez', c: [0.24, 0.14, 0.32, 1.3, -2.0, -0.6], h: [0.40, 0.16, -0.08, 0.9, 0.0, 0.3], e: [0.24, 0.56, -0.28, 0.35, 1.1, 1.1],
    bw: [-0.4, -0.65, -0.04, 0.45, 0.05, 0.25], be: [0.35, 0.6, 0.10, 0.5, -0.10, 0.0], next: [CLEAVE] },
  // from high over the head, leaning back, straight down into the ground ahead, bowed over it
  { name: 'cleave', c: [0.20, 0.76, -0.08, 0, 0.3, 2.4], h: [0.42, 0.14, -0.10, 0, -0.1, 0.1], e: [0.38, 0.14, -0.10, 0, -0.4, -0.95],
    bw: [0.1, 0.2, -0.10, 0.0, -0.12, 0.0], be: [-0.05, -0.1, 0.24, 1.0, 0.12, 0.25], next: [TALHO, SWEEP] },
  // crouched, flat at the knees from the right round to the left
  { name: 'sweep', c: [0.18, 0.04, -0.28, R90, 2.2, -0.9], h: [0.36, 0.0, -0.06, R90, -0.3, -0.45], e: [0.24, -0.02, 0.22, R90, -2.0, -0.5],
    bw: [0.5, 0.7, -0.04, 0.8, 0.08, 1.0], be: [-0.45, -0.7, 0.14, 1.0, 0.1, 1.0], next: [REVEZ] },
];
// The carries: on the right shoulder, flat on it; low at the right hip in a run, point back.
const REST: N6 = [0.20, 0.30, -0.14, R90, 2.65, 0.6], RUN: N6 = [0.12, 0.10, -0.28, R90, 2.75, -0.45];
const CALM: N6 = [0, 0, 0, 0, 0, 0], RUN_B: N6 = [0, 0.2, 0, 0, 0, 0];
// Skyfall: overhead through the leap, driven into the ground as it lands. Worldsplitter: up
// overhead, then hauled past upright; the chop into the ground ahead.
const SKY: N6 = [0.20, 0.70, -0.04, 0, 0.2, 1.9], SKY_TOP: N6 = [0.14, 0.74, -0.02, 0, 0.1, 2.2], SLAM: N6 = [0.44, 0.20, -0.10, 0, -0.2, -1.35];
// (leaning on the buried blade: the hands sink and the point goes in a little further)
const LEAN: N6 = [0.42, 0.13, -0.10, 0, -0.25, -1.42];
const RAISE: N6 = [0.22, 0.66, -0.04, 0, 0.0, 1.75], RAISED: N6 = [0.14, 0.74, 0.0, 0, 0.0, 2.2], CHOP: N6 = SLAM;

// The way from a to b when the blade turns far: round low, the hands out and the point down
// dragging an arc on the ground, so the long hilt never sweeps across the belly; up to a high
// b by way of low behind the right hip, the point rising last.
function vias(a: number[], b: number[], one = false): N6[] {
  const o: N6[] = [];
  if (Math.abs(a[4] - b[4]) < 1.2) return o;
  // (high to high: the hands kept out to the right, clear of the head, as the blade turns)
  if (a[5] > 0.5) { if (b[5] > 0.3) o.push([0.24, 0.42, -0.32, b[3], (a[4] + b[4]) / 2, (a[5] + b[5]) / 2]); return o; }
  o.push([0.36, 0.12, -0.18, a[3], (a[4] + b[4]) / 2, -1.0]);
  if (b[5] > 0.5 && !one) o.push([0.20, 0.22, -0.30, b[3], b[4] - 0.2, -0.3]);
  return o;
}
// Keys for the vias from a to b, spread between t0 and t1.
const viaKeys = (a: number[], b: number[], t0: number, t1: number, one = false): Key[] => {
  const v = vias(a, b, one);
  return v.map((p, k) => key(t0 + (t1 - t0) * (k + 1) / (v.length + 1.2), p));
};

// Up from wherever the blade rests to upright in front of the face: near upright the heading
// turns without the hilt sweeping anything.
const up = (a: number[]): N6 => [0.24, 0.56, -0.12, a[3] * 0.5, a[4] * 0.5, 1.45];
// From overhead down into the ground: the hands thrown out ahead first, the hilt clear.
const arc = (a: N6, b: N6, u: number): number[] => { const o = lerp6([], a, b, u); o[0] = Math.max(o[0], 0.42); return o; };

const I0 = 1 / (WEAPON_BASE[GREAT]?.rate || 0.85);
const hash = (a: number, b: number): number => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return (h ^ (h >>> 16)) >>> 0; };
const lerp6 = (o: number[], a: N6, b: N6, u: number): number[] => { for (let k = 0; k < 6; k++) o[k] = a[k] + (b[k] - a[k]) * u; return o; };

export interface GreatState {
  clock: BladeClock; I: number; lastEdge: number; cur: number; next: number; firstSince: number;
  seg: string; pose: number[]; body: number[]; out: number[]; bodyOut: number[]; vel: number[]; bVel: number[];
  inP: Inertial; inA: Inertial; inB0: Inertial; inB1: Inertial; started: boolean; runW: Crit; fight: Crit;
  keys: Key[]; bkeys: Key[]; tw: number; bow: number; hl: number; rw: number;
}
const v3 = (a: number[], o: number) => new THREE.Vector3(a[o], a[o + 1], a[o + 2]);
const VA = new THREE.Vector3(), VB = new THREE.Vector3(), VC = new THREE.Vector3(), VD = new THREE.Vector3();
const key = (t: number, v: number[], vel?: 0): Key => ({ t, v: v.slice(), vel });

// The blade's and the body's tracks for cut k from its edge, I the interval, dest and destB
// where the recovery ends (the next chamber, or the carry).
function cutKeys(s: GreatState, k: number, I: number, dest: number[], destB: number[], nx: Cut | null): void {
  const c = CUTS[k], st = Math.max(0.11, 0.12 * I), f = st + 0.22 * I, R = Math.max(f + 0.25, (I > 1 ? 0.94 : 0.88) * I);
  // (a fast flat cut wraps less far round: the right wrist would fold past the left hip)
  const e = (I < 1 && c.c[3] === R90 ? [c.e[0], c.e[1], c.e[2], c.e[3], c.e[4] * 0.8, c.e[5]] : c.e) as N6;
  // (the hands out early, the blade still back: the long hilt clears the belly as it comes round)
  const mid = lerp6([], c.c, c.h, 0.3), vk = viaKeys(e, dest, f, R);
  const drag = lerp6([], e, dest as N6, 0.45);
  drag[1] -= R - f > 0.5 ? 0.08 : 0.04; if (dest[5] < e[5] + 0.3) drag[5] -= 0.25; drag[0] = Math.max(drag[0], 0.32);
  for (let j = 0; j < 3; j++) mid[j] = c.c[j] + (c.h[j] - c.c[j]) * 0.8;
  // (a flat cut's blade turned round near upright, or near hanging, where the heading costs
  // the wrists nothing; it flattens only into the hit)
  // (and past the hit it drops first, turning under, before it wraps round)
  const fol = lerp6([], c.h, e, 0.3); fol[5] = c.h[5] + (e[5] - c.h[5]) * 0.8;
  if (c.c[3] === R90) { mid[4] = c.c[4] + (c.h[4] - c.c[4]) * 0.5; mid[5] = c.c[5]; }
  // (no stop at the end: the follow-through runs on into the drag and decays)
  s.keys = [key(0, c.c, 0), key(0.55 * st, mid), key(st, c.h), ...(c.c[3] === R90 ? [key(st + 0.25 * (f - st), fol)] : []), key(f, e), ...(vk.length ? vk : [key(f + 0.45 * (R - f), drag)]), key(R, dest, 0)];
  // The body: the hips 40 % round by 60 % of the strike, 75 % at the hit, through at the end; settling
  // (the sink coming back up) halfway through the recovery, wound for the next by its end.
  const hb = lerp6([], c.bw, c.be, 0.4), hh = lerp6([], c.bw, c.be, 0.75), settle = lerp6([], c.be, destB as N6, 0.4);
  settle[3] = 0.35; settle[2] *= 0.5;
  s.bkeys = [key(0, lerp6([], c.bw, c.be, LEAD)), key(0.6 * st, hb), key(st, hh), key(f, c.be, 0), key(f + 0.4 * (R - f), settle), key(R, destB, 0)];
  // (the hips start the next cut a beat before its edge)
  if (nx && I > R + 0.05) s.bkeys.push(key(I, lerp6([], nx.bw, nx.be, LEAD)));
}

const BODY_LAG = 0.02, EPS = 0.004, LEAD = 0.12;   // the chest behind the hips, s
const TMP: number[] = [], TMPB: number[] = [], TMPC: number[] = [], TV: number[] = [], TVB: number[] = [], TL: number[] = [];
// The blade and the body at t on the current tracks, the chest a beat behind the hips.
function trackAll(s: GreatState, t: number, pose: number[], body: number[]): void {
  track(s.keys, t, pose); track(s.bkeys, t, body);
  if (s.bkeys.length > 1) body[1] = track(s.bkeys, Math.max(0, t - BODY_LAG), TL)[1];
}

export const great: Move<GreatState> = {
  id: 'great', prio: 10, channels: Ch.Body | Ch.Feet | Ch.Weapon | Ch.Weapon2 | Ch.HandR | Ch.HandL,
  init: () => ({
    clock: { su: -1, after: -1, artU: 0, hr: -1, hs: -1 }, I: I0, lastEdge: -1e9, cur: TALHO, next: TALHO, firstSince: 0,
    seg: '', pose: REST.slice(), body: CALM.slice(), out: REST.slice(), bodyOut: CALM.slice(), vel: [0, 0, 0, 0, 0, 0], bVel: [0, 0, 0, 0, 0, 0],
    inP: new Inertial(), inA: new Inertial(), inB0: new Inertial(), inB1: new Inertial(), started: false, runW: new Crit(), fight: new Crit(),
    keys: [], bkeys: [], tw: 0, bow: 0, hl: 0.1, rw: 0,
  }),
  active: (_s, c) => c.in.weapon === GREAT && c.cue.leg !== null,
  prepare(s, c) {
    const i = c.in, q = c.cue, now = i.now, dt = i.dt;
    if (i.weapon !== GREAT) { s.started = false; return; }
    if (!(i.alive && !i.held && !i.airborne)) { s.started = false; return; }
    const k = bladeClock(i, s.clock);
    q.leg = MOVES[GREAT]; q.su = -1; q.after = k.after; q.artU = k.artU; q.onSaya = 0; q.free = 0;
    q.sky = i.art === Art.Skyfall; q.drawing = false; q.raised = i.art === Art.Split;
    q.chop = k.after >= 0 && i.artWas === Art.Split;
    // The interval, from the last two swings (the sword's rate before there are two).
    if (i.swingAt === now) {
      const d = (now - s.lastEdge) / 1000;
      if (d > 0.3 && d < 2.2) s.I = d;
      s.lastEdge = now;
      s.cur = s.next;
      const nx = CUTS[s.cur].next;
      s.next = nx[hash(i.id + 1, i.swingN) % nx.length];
    }
    const I = s.I, sinceSwing = (now - i.swingAt) / 1000;
    const running = q.run > 0.5 || q.sprint > 0.5;
    const runW = s.runW.step(running ? 1 : 0, 0.1, dt);
    // On the run only the high cuts, flat and overhead in turn: a low one meets the legs.
    if (runW > 0.5 && (s.next === REVEZ || s.next === SWEEP)) s.next = s.cur === CLEAVE ? TALHO : CLEAVE;
    // Out of the fight a while: the next swing starts the pool again, off the carry.
    if (!i.firing && sinceSwing > 1.6 * I) s.next = TALHO;
    const inCut = sinceSwing >= 0 && sinceSwing < I * 1.6 && i.art === Art.None && k.after < 0;
    const fighting = i.firing || inCut || i.art !== Art.None || k.after >= 0;
    const fw = s.fight.step(fighting ? 1 : 0, 0.12, dt);
    q.stanceWant = fighting ? 1 : 0;

    // Where the blade and body are headed: the next chamber while attacking, else the carry.
    const carry = lerp6(TMPC, REST, RUN, smoother(runW)), carryB = lerp6([], CALM, RUN_B, smoother(runW));
    const ch = CUTS[s.next], dest = i.firing ? ch.c : carry, destB = i.firing ? ch.bw : carryB;
    let seg: string, t = 0, hl = 0.15;
    if (i.art === Art.Skyfall || (k.after >= 0 && i.artWas === Art.Skyfall)) {
      // One track from the leap to the blade levered out of the ground.
      const T = 0.6, at = i.art === Art.Skyfall ? (now - i.artStart) / 1000 : T + (now - i.artEnd) / 1000;
      seg = `sky${i.artStart}`; t = at; hl = 0.1;
      if (seg !== s.seg) {
        s.keys = [key(0, s.out, 0), key(0.15, up(s.out)), key(0.35, SKY, 0), key(T - 0.1, SKY_TOP), key(T - 0.05, arc(SKY_TOP, SLAM, 0.5)), key(T - 0.02, arc(SKY_TOP, SLAM, 0.85)), key(T, SLAM, 0), key(T + 0.3, LEAN), ...viaKeys(LEAN, dest, T + 0.3, T + 0.64, true), key(T + 0.64, dest, 0)];
        s.bkeys = [key(0, [0, 0, 0, 0, 0, 0.3], 0), key(T - 0.05, [0, 0, 0, 0, -0.05, 0.3], 0), key(T + 0.05, [0, 0, 0.06, 0.5, 0.08, 0.5]), key(T + 0.2, [0, 0, 0.15, 1, 0.12, 0.85]), key(T + 0.4, [0, 0, 0.12, 0.9, 0.1, 0.7], 0), key(T + 0.64, destB, 0)];
      }
    } else if (i.art === Art.Split) {
      const at = (now - i.artStart) / 1000;
      seg = `raise${i.artStart}`; t = at; hl = 0.06;
      if (seg !== s.seg) {
        s.keys = [key(0, RAISE, 0), key(0.08, up(s.out)), key(0.17, RAISE, 0), key(0.8, RAISED, 0)];
        s.bkeys = [key(0, [0, 0, -0.04, 0, -0.06, 0.25], 0), key(0.8, [0, 0, -0.1, 0.2, -0.12, 0.75], 0)];
        // (the raise: from wherever the blade was, as one arc of 150 ms)
        s.keys[0] = key(0, s.out, 0);
      }
    } else if (k.after >= 0 && i.artWas === Art.Split) {
      const at = (now - i.artEnd) / 1000;
      seg = `chop${i.artEnd}`; t = at; hl = 0.04;
      if (seg !== s.seg) {
        s.keys = [key(0, RAISED, 0), key(0.03, arc(RAISED, CHOP, 0.45)), key(0.06, arc(RAISED, CHOP, 0.9)), key(0.12, CHOP, 0), key(0.5, LEAN), ...viaKeys(LEAN, dest, 0.5, 0.9, true), key(0.9, dest, 0)];
        s.bkeys = [key(0, [0, 0, -0.1, 0.2, -0.12, 0.75], 0), key(0.06, [0, 0, 0.1, 0.6, 0.08, 0.8]), key(0.2, [0, 0, 0.32, 1, 0.12, 0.85]), key(0.5, [0, 0, 0.36, 0.9, 0.1, 0.8], 0), key(0.9, destB, 0)];
      }
    } else if (inCut) {
      // (a new swing leaves at once; the same one turned to the carry, or back, eases over)
      seg = `cut${i.swingAt}${i.firing ? 'f' : 'r'}`; t = sinceSwing; hl = s.seg.startsWith(`cut${i.swingAt}`) ? 0.15 : 0.05;
      if (seg !== s.seg) {
        cutKeys(s, s.cur, I, dest, destB, i.firing ? CUTS[s.next] : null);
        // (stopped or started again past the cut: from where the blade is to the new end, round
        // low if it turns far)
        if (s.seg.startsWith(`cut${i.swingAt}`) && t > s.keys[3].t) {
          s.keys = [key(t, [...s.out], 0), ...viaKeys(s.out, dest, t, t + 0.6), key(t + 0.6, dest, 0)];
          s.bkeys = [key(t, [...s.bodyOut], 0), key(t + 0.6, destB, 0)];
        }
      }
    } else {
      seg = i.firing ? `ready${s.next}` : 'carry'; hl = 0.18;
      s.keys = [key(0, dest, 0)]; s.bkeys = [key(0, destB, 0)];
    }
    trackAll(s, t, s.pose, s.body);
    // Running, a low blade rides higher, clear of the striding legs.
    s.rw = runW;
    if (s.pose[5] < 0) { const r = smoother(runW); s.pose[1] += 0.12 * r; }
    // (and how fast they go there, so a new path takes over the old one's speed)
    trackAll(s, t - EPS, TV, TVB);
    for (let n = 0; n < 6; n++) { TV[n] = (s.pose[n] - TV[n]) / EPS; TVB[n] = (s.body[n] - TVB[n]) / EPS; }
    // Worldsplitter's blade trembles at the top, more as it is hauled back.
    if (i.art === Art.Split) s.pose[5] += Math.sin(now / 1000 * 9 * 2 * Math.PI) * 0.04 * smoother((t - 0.15) / 0.4);

    // A new path starts from where the blade and body were, and goes on as they were going.
    if (!s.started || i.switchAt === now) { s.out = s.pose.slice(); s.bodyOut = s.body.slice(); s.vel.fill(0); s.bVel.fill(0); s.started = true; s.seg = seg; }
    if (seg !== s.seg) {
      s.inP.start(v3(s.out, 0), v3(s.vel, 0), v3(s.pose, 0), v3(TV, 0));
      s.inA.start(v3(s.out, 3), v3(s.vel, 3), v3(s.pose, 3), v3(TV, 3));
      s.inB0.start(v3(s.bodyOut, 0), v3(s.bVel, 0), v3(s.body, 0), v3(TVB, 0));
      s.inB1.start(v3(s.bodyOut, 3), v3(s.bVel, 3), v3(s.body, 3), v3(TVB, 3));
      s.seg = seg; s.hl = hl;
    }
    s.inP.step(s.hl, dt); s.inA.step(s.hl, dt); s.inB0.step(s.hl, dt); s.inB1.step(s.hl, dt);
    s.inP.apply(VA.set(s.pose[0], s.pose[1], s.pose[2]), VB); s.inA.apply(VC.set(s.pose[3], s.pose[4], s.pose[5]), VD);
    const o = TMP; o[0] = VB.x; o[1] = VB.y; o[2] = VB.z; o[3] = VD.x; o[4] = VD.y; o[5] = VD.z;
    s.inB0.apply(VA.set(s.body[0], s.body[1], s.body[2]), VB); s.inB1.apply(VC.set(s.body[3], s.body[4], s.body[5]), VD);
    const b = TMPB; b[0] = VB.x; b[1] = VB.y; b[2] = VB.z; b[3] = VD.x; b[4] = VD.y; b[5] = VD.z;
    for (let n = 0; n < 6; n++) {
      if (dt > 0) { s.vel[n] = (o[n] - s.out[n]) / dt; s.bVel[n] = (b[n] - s.bodyOut[n]) / dt; }
      s.out[n] = o[n]; s.bodyOut[n] = b[n];
    }

    // The body's cues: the hips' turn (loco turns the pelvis and keeps the feet under it), the
    // lunge and the sink (the feet stay put through them), how low; the chest's turn and bow
    // this move writes. Running, the legs keep the gait: no lunge, no sink.
    const ground = 1 - smoother(runW) * 0.85;
    q.twH = s.bodyOut[0] * fw; s.tw = s.bodyOut[1] * Math.max(fw, runW);
    q.lunge = s.bodyOut[2] * ground * fw; q.land = Math.max(0, s.bodyOut[3]) * 0.8 * ground * fw;
    s.bow = Math.max(-0.12, Math.min(0.12, s.bodyOut[4])) * fw; q.low = Math.max(0, s.bodyOut[5]) * ground * fw;
    q.hop = 0; q.heave = 0; q.bow = s.bow; q.tw = s.tw;
  },
  update(s, c, out) {
    const q = c.cue, aim = c.in.aim, b = out.body;
    // (loco moved the pelvis by the lunge and the sink already, for the feet: the body follows)
    b.pelvisP.y += -0.08 * q.land;
    b.pelvisP.x += Math.cos(aim) * q.lunge; b.pelvisP.z += Math.sin(aim) * q.lunge;
    addRot(b.rot, J.Spine, 0, s.tw, -s.bow);
    // The head stays on the target while the chest turns under it.
    addRot(b.rot, J.Head, 0, -0.75 * s.tw, 0.8 * s.bow);
    if (!q.sky) return;
    // Skyfall: high over the leap, knees tucked up, turning one whole somersault on the way down.
    const u = q.artU, sm = u * u * (3 - 2 * u);
    out.root.lift = 3.4 * 4 * u * (1 - u);
    out.root.q.setFromAxisAngle(VA.set(Math.sin(aim), 0, -Math.cos(aim)), sm * Math.PI * 2);
    const [L, R] = out.feet;
    L.fk!.thigh.z = 1.3; L.fk!.shin.z = -1.8; R.fk!.thigh.z = 1.1; R.fk!.shin.z = -1.6;
  },
  weapon(s, c, out) {
    const i = c.in, q = c.cue, o = s.out;
    // The tip kept out of the ground, except where it is driven in.
    const groundY = -(WAIST + c.h.body.position.y), bury = q.chop || (q.after >= 0 && i.artWas === Art.Skyfall) || (s.cur === CLEAVE && s.seg.startsWith('cut') && s.rw < 0.5);
    let pitch = o[5];
    const minTip = groundY + (bury ? -0.35 : 0.03);
    if (Math.abs(pitch) < R90 && o[1] + BLADE * Math.sin(pitch) < minTip) pitch = Math.asin(Math.max(-1, Math.min(1, (minTip - o[1]) / BLADE)));
    // From the aim's space into the torso's: this move's own twist and bow taken back out.
    const heading = o[4] - (q.tp.carry > 0 ? q.tp.twist * q.tp.carry : 0);
    QA.setFromEuler(EA.set(o[3], heading, pitch, 'YZX'));
    QT.setFromEuler(EA.set(0, s.tw, -s.bow, 'XYZ')).invert();
    const f = out.weapon.f;
    f.q.copy(QT).multiply(QA);
    f.p.set(o[0], o[1], o[2]).applyQuaternion(QT);
    // Its flash is the glint at the point, as Skyfall comes down and Worldsplitter's blade is about to.
    out.show.flash = (q.sky && q.artU > 0.7) || (q.raised && q.artU > 0.5 && Math.floor(i.now / 50) % 2 === 0);
  },
};
const QA = new THREE.Quaternion(), QT = new THREE.Quaternion(), EA = new THREE.Euler();
