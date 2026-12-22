// LOCO (build spec 3.1): the legs, the pelvis and the trunk over them, and the idle.
//
// The feet live in the world. A planted foot stays where it was set down; a swinging one flies
// from where it left the ground to where it will land, on a path whose shape is a run's (the
// heel kicked up behind, the knee driven through, the foot reaching and coming down under the
// hip) or a step's (a low arc), and the legs reach them by IK. The stride's phase goes by the
// ground covered (stride = two steps), so a foot lifts and lands at the same place in the cycle
// at any speed and any frame rate; a foot still in the air when the body stops lands by the
// clock. Standing, the feet keep the archetype's stance (stance.ts) and step back to it when
// they are too far off it, when the weight shifts, or when the aim has turned the body too far
// (turn in place). Everything that eases does so on hero/math.ts springs.
//
// The rig's legs turn only in their plane (compose.ts writes the thigh's and shin's z and a
// splay of its own from the cues still and stance), so the side-to-side reach of the feet comes
// from the pelvis's roll and that splay, solved together so the planted feet stay put.
import * as THREE from 'three/webgpu';
import { GREAT, RIFLE } from '../../../protocol';
import { GROUP } from '../../heroKit';
import { MOVES } from '../../heroMoves';
import { Crit, Under, damp, smoother, wrapPi } from '../math';
import { addRot, clamp01 } from '../port';
import { Ch, type Cues, J, type Move, type MoveCtx, type RigInfo } from '../types';
import { type IdleOut, type IdleState, idleOut, idleState, idleStep } from './idle';
import { type Stance, stanceOf } from './stance';

type V3 = THREE.Vector3;
const MINIGUN = 4, LAUNCHER = 5, D = Math.PI / 180, TAU = Math.PI * 2;
// Heavy in the hands: a shorter stride and a deeper drop.
const heavy = (w: number, evo: number): boolean => w === MINIGUN || w === LAUNCHER || w === GREAT || (w === RIFLE && evo === 1);

interface Foot {
  planted: boolean;
  P: V3;            // where it stands (world, metres; y unused)
  A: V3;            // where it left the ground
  T: V3;            // where it is landing (world), this frame
  p: number;        // how far through its swing
  ph0: number; ph1: number;   // the stride's phase at the lift and at the landing it aims for
  step: number;     // a step's time (s) when it is a step, 0 a stride
  lift: number;     // a step's height (m)
  head: number;     // the heading it was set down on
  hA: number;       // the heading it had as it left the ground
  load: number;     // the weight on it, 0..1
  lastLift: number; // the stride it last lifted in
  dn: number;       // how long it has been down, s
  tgt: V3;          // the ankle's target this frame (Root, the group's units)
  th: number; sh: number;     // the thigh's and the shin's turns
  r0: number; y0: number;     // where it left the ground: along the way from the hip, the ankle's height over its own (m)
  pe: number;       // the boot's pitch on top of level (toe up +): the heel strike, the roll onto the toe
  peL: number;      // the pitch it had as it left the ground
  pr: number;       // pushing off: the roll onto the toe the leg's reach asks for, so far this stance
  up: number;       // the ankle's rise off the roll (m, Root)
  ank: V3;          // the ankle as solved (Root)
}
const foot = (): Foot => ({ planted: true, P: new THREE.Vector3(), A: new THREE.Vector3(), T: new THREE.Vector3(), p: 0, ph0: 0, ph1: 1, step: 0, lift: 0,
  head: 0, hA: 0, load: 1, lastLift: 0, dn: 0, tgt: new THREE.Vector3(), th: 0, sh: 0, pe: 0, peL: 0, pr: 1, up: 0, r0: 0, y0: 0, ank: new THREE.Vector3() });

interface S {
  f: [Foot, Foot]; ready: boolean;
  aim: Turn; hp: Turn; hpGoal: number; trav: number; back: boolean; backW: Crit;
  phi: number; vs: Crit; gs: Crit; was: boolean;
  step: number; duty: number; a: number; aL: number; stride: number;
  acc: [Crit, Crit]; lean: [Crit, Crit, Crit, Crit]; low: Crit; dip: Crit; dphiR: number; liftC: Crit; vB: Crit; gB: Crit; brake: Under;
  lead: number; push: number; goT: number; leadT: number;  // the first step's foot (-1 after it), the foot that pushes, the time since starting, the step's time
  brk: number; mir: boolean; stM?: Stance;  // stopping: the foot that brakes; the stance mirrored, so it stays ahead
  roll: number; splay: number; stance: Crit; rollT: Turn; leapC: Crit; lpY: Crit; sinkC: Crit; foldC: Crit; stepW: [Crit, Crit, Crit, Crit]; stepG: number[]; shC: Crit; dash: number; prev: V3; reachC: Crit; ctr: Crit; give: Crit; dipS: Crit; dphi: number; raw: number;
  idle: IdleState; io: IdleOut; st: Stance; hs: number; twisted: number;
  look: Turn; reach: number; jw: Crit; kn: Crit;
  fh: number;      // the heading the gait sets the feet down on
  sd: Crit;        // how far across the pelvis they go: 0 along it, 1 straight to its side
  vel: V3; lp: V3; spd: number; lg: number[];  // the velocity over the ground, filtered in time; the last place; its change; its speed
  stT: number; hold: number;  // standing: the time both feet have been down, the heading the gait left
  rearK: number; sKx: number;
  box: number[];    // the boot: x min, x max, y min, z min, z max (foot space)
}

const V = new THREE.Vector3(), V2 = new THREE.Vector3(), V3_ = new THREE.Vector3(), HIP = new THREE.Vector3(), KN = new THREE.Vector3();
const QB = new THREE.Quaternion(), QH = new THREE.Quaternion(), QL = new THREE.Quaternion(), QS = new THREE.Quaternion(), QI = new THREE.Quaternion();
const QA = new THREE.Quaternion(), EU = new THREE.Euler(0, 0, 0, 'YXZ'), AXX = new THREE.Vector3(1, 0, 0), AXZ = new THREE.Vector3(0, 0, 1);
const BODY = new THREE.Vector3();
const SUB = new Crit(), SPS: number[] = [], VS: number[] = [];

// The pose the legs are solved in this frame: the body's place and lean, the pelvis's turns.
// (lf: the lean along the hips' forward, rad: the boots level it out, or a lean tips them toe down;
// pw: how much of the boot's own pitch shows, less in a dash)
const F = { lx: 0, lz: 0, roll: 0, yaw: 0, pitch: 0, splay: 0, fw: 1, lf: 0, pw: 1 };
// The pelvis turns about the waist, which it shares with the chest (compose.ts writes the hips
// the same): turned about the ground under it, its roll slid it 7 to 9 cm out from under the
// chest at every step. HO: what that puts on a hip, on top of its own turn and BODY.
const WST = new THREE.Vector3(), HO = new THREE.Vector3();
function frame(): void {
  const la = Math.hypot(F.lx, F.lz);
  if (la > 1e-6) QB.setFromAxisAngle(V.set(F.lz / la, 0, -F.lx / la), la); else QB.identity();
  QH.copy(QB).multiply(QA.setFromEuler(EU.set(F.roll, F.yaw, F.pitch, 'YXZ')));
  HO.copy(WST).applyQuaternion(QB).sub(V.copy(WST).applyQuaternion(QH));
}
// The ball joint of leg k (Root), in the frame above.
const hipAt = (R: RigInfo, k: number, o: V3): V3 => o.copy(R.hip[1 - k]).applyQuaternion(QH).add(HO).add(BODY);
// Each leg's ball joint at the hip (rig.ts Leg.hip): its own heading against the hips' (YW, + to
// the right) and its own tilt to the side (TL), so a planted foot is reached wherever it stands
// and keeps the heading it was set down on while the hips turn over it.
const YW = [0, 0], TL = [0, 0], AXY = new THREE.Vector3(0, 1, 0);
let JW = 1;
// The velocity filter's half-life: the input's easing (14 a second) at 60 Hz, kept the same at any rate.
const VHL = Math.LN2 / -Math.log(1 - 14 / 60) / 60;
// The hips' turn and leg k's ball joint, its splay taken off: the leg's frame above the thigh.
function hipQ(k: number, sk: number, o: Quat): Quat {
  return o.copy(QH).multiply(QA.setFromAxisAngle(AXY, YW[k])).multiply(QI.setFromAxisAngle(AXX, TL[k] - sk));
}
// The leg k (0 left, 1 right) turned th, sh: its hip, knee, ankle (Root) and the boot's turn.
function fk(R: RigInfo, k: number, th: number, sh: number, ank: V3, fq: Quat, pe = 0): void {
  const sk = k ? -F.splay : F.splay;
  hipAt(R, k, HIP);
  hipQ(k, sk, QL).multiply(QI.setFromAxisAngle(AXZ, th));
  KN.set(0, -R.thigh, 0).applyQuaternion(QL).add(HIP);
  QS.copy(QL).multiply(QA.setFromAxisAngle(AXX, sk)).multiply(QI.setFromAxisAngle(AXZ, sh));
  ank.set(0, -R.shin, 0).applyQuaternion(QS).add(KN);
  fq.copy(QS).multiply(QA.setFromAxisAngle(AXZ, footPitch(th, sh, (pe + F.lf) * F.pw, F.fw)));
}
type Quat = THREE.Quaternion;
// The boot's turn at the ankle (compose.ts poses it the same): level under the shin, as far as
// the ankle goes, plus pe; never more than 30 degrees toe up or 60 toe down.
const footPitch = (th: number, sh: number, pe: number, fw: number): number =>
  Math.max(-1.05, Math.min(0.52, -Math.max(-1, Math.min(1, th + sh)) * fw + pe));
// How the turn between the chest and the feet is shared (rad), moving.
const FEET_MAX = 80 * D, WAIST_PART = 0.6, WAIST_MAX = 50 * D;
const BEND_MIN = 6 * D, TOE_R = 1.4, FOLD_HL = 0.03;
const STN_LOW = 0.11, STN_F = 0.3, STN_B = 0.25, STN_W = 0.17;
// The boot's pitch in the world (toe up +) on a leg turned j's way, its own roll pe kept; and how
// far toe down a planted boot may stand before the body rises (its heel about 4 cm up).
const tilt = (j: { th: number; sh: number }, f: Foot): number => F.lf + j.th + j.sh + footPitch(j.th, j.sh, (Math.max(0, f.pe) + F.lf) * F.pw, F.fw);
const HEEL = 0.05, FT = new THREE.Vector3(), FS = { th: 0, sh: 0 } as Foot;
// The knee's reach, from a little bent (never past 174 degrees) to folded.
const reachMax = (R: RigInfo) => Math.sqrt(R.thigh ** 2 + R.shin ** 2 + 2 * R.thigh * R.shin * Math.cos(BEND_MIN));
// The thigh and shin turns that put the ankle at t, in the leg's plane; the ball joint's tilt
// turns that plane onto t first (at most 40 degrees out or in).
const PL = new THREE.Vector3(), TG = new THREE.Vector3(), AK = new THREE.Vector3(), TILT = 0.7;
function planar(R: RigInfo, k: number, t: V3, out: Foot): void {
  const sk = k ? -F.splay : F.splay;
  hipAt(R, k, HIP);
  TL[k] = 0;
  PL.copy(t).sub(HIP).applyQuaternion(hipQ(k, sk, QL).invert());
  TL[k] = Math.max(-TILT, Math.min(TILT, Math.atan2(-PL.z, -PL.y))) * JW;
  PL.copy(t).sub(HIP).applyQuaternion(hipQ(k, sk, QL).invert());
  const T = R.thigh, Sh = R.shin, rmax = reachMax(R), rmin = Math.abs(T - Sh) + 0.05;
  const r = Math.max(rmin, Math.min(rmax, Math.hypot(PL.x, PL.y)));
  const g = Math.acos(Math.max(-1, Math.min(1, (T * T + Sh * Sh - r * r) / (2 * T * Sh))));
  const al = Math.atan2(PL.x, -PL.y), de = Math.acos(Math.max(-1, Math.min(1, (T * T + r * r - Sh * Sh) / (2 * T * r))));
  out.th = al + de; out.sh = -(Math.PI - g);
}
// The leg solved to its target: the plane's answer, then twice the miss fed back (the shin's
// splay takes it a little off the plane), then the boot set on the ground: a planted boot's
// lowest corner at 0, a swinging one's not below it.
const FQ = new THREE.Quaternion();
function leg(R: RigInfo, k: number, f: Foot, box: number[], planted: boolean): void {
  if (!planted) {
    // A foot in the air kept where the leg reaches: up the reach's sphere, not into the ground.
    hipAt(R, k, HIP);
    const r = reachMax(R) * 0.995, dx = f.tgt.x - HIP.x, dz = f.tgt.z - HIP.z, h = Math.hypot(dx, dz);
    if (h < r) f.tgt.y = Math.max(f.tgt.y, HIP.y - Math.sqrt(r * r - h * h));
  }
  TG.copy(f.tgt);
  for (let n = 0; n < 8; n++) {
    planar(R, k, TG, f);
    fk(R, k, f.th, f.sh, AK, FQ, f.pe);
    if (n & 1) {
      const low = lowest(box, FQ) + AK.y, want = planted ? 0 : Math.max(0, low);
      f.tgt.y += want - low;
    }
    TG.x += f.tgt.x - AK.x; TG.y += f.tgt.y - AK.y; TG.z += f.tgt.z - AK.z;
    // (no more than 8 cm off the target: a miss the leg cannot take, held by joint turns or past
    // its reach, must not run the aim away)
    TG.x = f.tgt.x + Math.max(-0.08, Math.min(0.08, TG.x - f.tgt.x)); TG.y = f.tgt.y + Math.max(-0.08, Math.min(0.08, TG.y - f.tgt.y)); TG.z = f.tgt.z + Math.max(-0.08, Math.min(0.08, TG.z - f.tgt.z));
  }
  planar(R, k, TG, f);
  fk(R, k, f.th, f.sh, f.ank, FQ, f.pe);
}
const CB = new THREE.Vector3();
function lowest(b: number[], q: Quat): number {
  let m = 1e9;
  for (let i = 0; i < 4; i++) {
    CB.set(i & 1 ? b[1] : b[0], b[2], i & 2 ? b[4] : b[3]).applyQuaternion(q);
    m = Math.min(m, CB.y);
  }
  return m;
}
// The run's path through the air, as a share of the way from lift to landing (x) and a height
// (y, of the swing's top): slow to leave (the heel kicks up behind), through quickly, reaching
// early and coming down onto the spot.
const RUN_X: [number, number][] = [[0, 0], [0.32, 0.2], [0.72, 0.86], [1, 1]];
const RUN_Y: [number, number][] = [[0, 0], [0.3, 1], [0.72, 0.42], [1, 0]];
// The run's swing by the hip, as a share of the time in the air: along the way (m; the ends set
// each frame) and the ankle's height (of the tuck's).
// (u 0 the toe leaving; 0.1 the leg still trailing, extended; 0.28 the heel up behind as the
// other foot strikes; 0.5 the foot passing under the hip; 0.72 the knee driven forward as the
// other pushes off; 0.88 the shin swinging out; 1 the strike)
const SW_R: [number, number][] = [[0, -0.4], [0.1, -0.43], [0.28, -0.3], [0.5, -0.02], [0.72, 0.22], [0.88, 0.3], [1, 0.18]];
const SW_Y: [number, number][] = [[0, 0], [0.1, 0.55], [0.28, 1], [0.5, 0.87], [0.72, 0.75], [0.88, 0.33], [1, 0]];
const SIDE_OUT = 0.35;   // how far out from its own hip a side-step lands, m
// The same for a step sideways or backwards (the ends set each frame).
const SW_L: [number, number][] = [[0, -0.2], [0.12, -0.22], [0.5, 0], [0.88, 0.2], [1, 0.2]];
function curve(k: [number, number][], u: number, v0: number, v1: number): number {
  if (u <= 0) return k[0][1];
  if (u >= 1) return k[k.length - 1][1];
  let i = 0;
  while (i < k.length - 2 && u >= k[i + 1][0]) i++;
  const tan = (j: number) => j === 0 ? v0 : j === k.length - 1 ? v1 : (k[j + 1][1] - k[j - 1][1]) / (k[j + 1][0] - k[j - 1][0]);
  const a = k[i], b = k[i + 1], h = b[0] - a[0], s = (u - a[0]) / h, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * a[1] + (s3 - 2 * s2 + s) * h * tan(i) + (-2 * s3 + 3 * s2) * b[1] + (s3 - s2) * h * tan(i + 1);
}

// The pelvis through a running step (w 0 at the strike, d the stance's share of the step), m
// over its lowest: coming down at the strike, lowest at the down (mid-stance), up over the leg
// pushing off, highest in the middle of the flight. 4.5 cm on one smooth wave: keys any sharper
// turn the body faster than a frame allows at a sprint's 4 steps a second.
const runBob = (w: number, d: number): number => 0.0225 * (1 - Math.cos(TAU * ((w <= d ? 0.625 * w / d : 0.625 + 0.375 * (w - d) / (1 - d)) - 0.3125)));

// A turn that eases in and out with its angular acceleration held under a (rad/s^2), so a
// flick of the aim turns the trunk quickly without a kick at either end; near its goal it settles
// as a spring of half-life hl.
class Turn {
  x = 0; v = 0;
  // (in steps of 1/720 s, so it turns alike at any frame rate)
  step(goal: number, a: number, hl: number, dt: number): number {
    if (!(dt > 0)) return this.x;
    const n = Math.max(1, Math.round(dt * 720)), h = dt / n;
    for (let k = 0; k < n; k++) {
      const e = goal - this.x, m = Math.abs(e);
      const want = Math.sign(e) * Math.min(Math.sqrt(1.6 * a * m), m * 0.9 / hl, m / h);
      this.v += Math.max(-a * h, Math.min(a * h, want - this.v));
      this.x += this.v * h;
    }
    return this.x;
  }
}

// Turns an angle to the one nearest ref.
const near = (a: number, ref: number): number => ref + wrapPi(a - ref);

// Footwork: a move asks, in its prepare, for one step standing: foot (0 left, 1 right, or the
// stance's front or rear one) set d metres ahead along the hips' heading and side metres to the
// left of its place in the stance, kept there ms, then stepped back. Each id asks once (a cut's
// swing number, a throw's start); moving, kneeling or busy, the gait has the feet and it is let go.
interface StepAsk { id: number; foot: 0 | 1 | 'front' | 'rear'; d: number; side: number; ms: number; at: number; k: number; go: number }
const ASKS = new WeakMap<Cues, StepAsk>();
export function footStep(c: MoveCtx, id: number, foot: 0 | 1 | 'front' | 'rear', d: number, side = 0, ms = 450): void {
  const a = ASKS.get(c.cue);
  if (a && a.id === id) return;
  ASKS.set(c.cue, { id, foot, d, side, ms, at: c.in.now, k: -1, go: 0 });
}

export const loco: Move<S> = {
  id: 'loco', prio: 0, channels: Ch.Body | Ch.Feet,
  init(c) {
    const b = new THREE.Box3();
    // The boot's box in the foot's space (each mesh's own place in it counted).
    const ft = c.h.legL.foot, m = new THREE.Matrix4(), bb = new THREE.Box3();
    ft.traverse((o) => {
      const g = (o as THREE.Mesh).geometry;
      if (!g || !(o as THREE.Mesh).isMesh) return;
      m.identity();
      for (let x: THREE.Object3D | null = o; x && x !== ft; x = x.parent) { x.updateMatrix(); m.premultiply(x.matrix); }
      g.computeBoundingBox(); b.union(bb.copy(g.boundingBox!).applyMatrix4(m));
    });
    if (b.isEmpty()) b.set(new THREE.Vector3(-0.1, -c.rig.ankleH, -0.05), new THREE.Vector3(0.15, 0.05, 0.05));
    return {
      f: [foot(), foot()], ready: false,
      aim: new Turn(), hp: new Turn(), hpGoal: 0, trav: 0, back: false, backW: new Crit(),
      phi: 0, vs: new Crit(), gs: new Crit(), was: false, step: 0.5, duty: 0.6, a: 0.3, aL: 0.2, stride: 1,
      acc: [new Crit(), new Crit()], lean: [new Crit(), new Crit(), new Crit(), new Crit()], low: new Crit(), dip: new Crit(), dphiR: 0, liftC: new Crit(), vB: new Crit(), gB: new Crit(), brake: new Under(), lead: -1, push: 0, goT: 9, leadT: 0.2, brk: -1, mir: false,
      roll: 0, splay: 0, stance: new Crit(), rollT: new Turn(), leapC: new Crit(), lpY: new Crit(), sinkC: new Crit(), foldC: new Crit(), stepW: [new Crit(), new Crit(), new Crit(), new Crit()], stepG: [0, 0], shC: new Crit(), dash: 0, prev: new THREE.Vector3(), reachC: new Crit(), ctr: new Crit(), give: new Crit(), dipS: new Crit(), dphi: 0, raw: 0,
      idle: idleState(), io: idleOut(), st: stanceOf(((c.h as unknown as { look?: number }).look ?? 0) & 15), hs: 0, twisted: 0,
      look: new Turn(), fh: 0, sd: new Crit(), reach: 0, vel: new THREE.Vector3(), lp: new THREE.Vector3(), spd: 0, lg: [0, 0], jw: new Crit(), kn: new Crit(), stT: 9, hold: 0, rearK: 1, sKx: 0,
      box: [b.min.x, b.max.x, b.min.y, b.min.z, b.max.z],
    };
  },
  active: () => true,
  prepare(s, c) {
    const i = c.in, q = c.cue, dt = i.dt, alive = i.alive;
    // (kneeling is REACT's, posed over the kneeling stance below: no kneel of this move's own)
    q.kneel = 0;
    const kn = s.kn.step(alive && i.order ? 1 : 0, 0.08, dt);
    // The velocity over the ground, from the distance, filtered in time (the input's own is
    // eased by the frame count, so it is not the same at 30 and 144 Hz).
    // In steps of about 2 ms through the frame: the velocity, its change (the lean's springs
    // follow it as it fades through the frame) and the sprint, the speed crossing its 2 m/s inside
    // the frame where it does (each step's sprint kept for the stride below).
    const nS = Math.max(4, Math.ceil(dt * 480 - 1e-6)), h = dt / nS;
    if (!s.ready || i.fresh) s.vel.set(0, 0, 0);
    const gx = s.ready && !i.fresh && dt > 0 ? (i.pos.x - s.lp.x) / dt : 0, gz = s.ready && !i.fresh && dt > 0 ? (i.pos.z - s.lp.z) / dt : 0;
    s.lp.copy(i.pos);
    for (let n = 0; n < nS; n++) {
      s.vel.x = damp(s.vel.x, gx, VHL, h); s.vel.z = damp(s.vel.z, gz, VHL, h);
      s.acc[0].step(alive ? (gx - s.vel.x) * (Math.LN2 / VHL) : 0, 0.06, h); s.acc[1].step(alive ? (gz - s.vel.z) * (Math.LN2 / VHL) : 0, 0.06, h);
      SPS[n] = q.sprint = damp(q.sprint, alive && i.sprinting && Math.hypot(s.vel.x, s.vel.z) > 2 ? 1 : 0, 0.11, h);
    }
    const speed = s.spd = Math.hypot(s.vel.x, s.vel.z);
    // The speed over the ground, from the distance (the same at any frame rate; the input's
    // filtered velocity is not).
    // (a second draw in the same instant, dt 0, keeps the last speed measured: it must not read as a stop)
    const raw = dt > 0 ? (!i.fresh ? i.dist / dt : speed) : s.raw;
    // A dash covers metres in a tick; a sprint, even in the best boots, stays well under this.
    const dash = alive && (raw > 20 || speed > 20) ? 1 : 0;
    s.dash = dash;
    q.leap = clamp01(s.leapC.step(dash, dash ? 0.05 : 0.09, dt));
    const busy = Math.max(q.kneel, q.leap, dash, alive && !i.held && !i.airborne ? 0 : 1);
    // Met already moving (a survivor joining mid-run, a cut): in the gait from the first frame.
    if (!s.ready) { s.vs.x = alive ? Math.min(Math.max(raw, speed), 12) : 0; s.gs.x = alive && busy < 0.5 && s.vs.x > 0.25 ? clamp01((s.vs.x - 0.15) / 0.9) : 0; s.vs.v = s.gs.v = 0; }
    const vGoal = alive ? Math.min(raw, 12) : 0;
    // (the speed and the gait's weight below in the same steps as the sprint: the weight's goal
    // follows the speed through the frame)
    SUB.x = s.vs.x; SUB.v = s.vs.v;
    for (let n = 0; n < nS; n++) {
      const u = VS[n] = SUB.step(vGoal, 0.03, dt / nS);
      s.gs.step(alive && busy < 0.5 && u > 0.25 ? clamp01((u - 0.15) / 0.9) : 0, 0.05, dt / nS);
    }
    s.vs.x = SUB.x; s.vs.v = SUB.v;
    const v = s.vs.x;
    q.walk = alive ? clamp01(v / 1.2) : 0; q.run = clamp01((v - 3.2) / 2.5);
    // The gait's weight: 0 standing, 1 moving at a walk or faster.
    const gs = s.gs.x;
    q.still = alive ? (1 - gs) * (1 - kn) : 0;
    q.amp = gs;
    // The way they go, and backwards when that is behind the chest (a long gun's is bladed off the
    // aim): in past 110 degrees, out under 95, so the legs do not flicker at the edge.
    if (speed > 0.3) s.trav = Math.atan2(s.vel.z, s.vel.x);
    const off = Math.abs(wrapPi(s.trav - i.aim + q.blade));
    if (speed > 0.5) s.back = s.back ? off > 95 * D : off > 110 * D;
    else if (gs < 0.2) s.back = false;
    q.dirSign = s.back ? -1 : 1;
    // The stride (spec 3.1): step length with speed, shorter heavy, backwards and sideways; the
    // stance's share of it, as long as the leg can reach with the knee still bent.
    const ht = c.rig.height, side = s.sd.step(s.ready ? Math.abs(Math.sin(s.trav - s.hp.x)) : 0, 0.05, dt);
    const kS = ht * (heavy(i.weapon, i.evo) ? 0.9 : 1) * (s.back ? 0.75 : 1 - 0.45 * side);
    // The stance's sweep at a run (spec 3.1, the brief's keys): the foot strikes ahead of the hip
    // and leaves well behind it off the toe (more sprinting); sideways about as far ahead as
    // behind, and less, as backwards: the leg stays near upright under its own hip.
    const lg = (c.rig.thigh + c.rig.shin) * GROUP * (s.back ? 0.8 : 1);
    const aFo = (sp: number) => (0.27 + 0.04 * sp) * lg, aBo = (sp: number) => (0.49 + 0.04 * sp - 0.36 * side) * lg;
    const aF = aFo(q.sprint), aB = aBo(q.sprint);
    // The step: a walk's about 2 a second; a run's the sweep over the 65 % of the step a foot is
    // down (59 % sprinting): both feet off the ground for the rest. (A run's cadence comes
    // from the legs, not the speed: the foot cannot slide.)
    const stepOf = (u: number, sp: number) => {
      const r = clamp01((u - 1.5) / 2), wk = Math.max(0.45, u / Math.max(1.8, 1.7 + 0.22 * u)) * kS / ht;
      // (sideways the feet cannot sweep as far without crossing: the step's length is in the air)
      return s.back ? wk : wk * (1 - r) + ((aFo(sp) + aBo(sp)) / (0.68 - 0.09 * sp) * (kS / ht) * (1 - side) + 0.85 * wk * side) * r;
    };
    s.step = stepOf(v, q.sprint);
    s.stride = 2 * s.step;
    // The phase by the distance over the stride, the stride taken through the frame in steps of
    // about 2 ms (as it changes with the speed and the sprint, the frame's end alone would tie
    // the phase to the frame rate).
    let inv = 0;
    for (let n = 0; n < nS; n++) inv += 1 / nS / (2 * stepOf(VS[n], SPS[n]));
    // The stance: a walk's 60 % of the stride; a run's the sweep over the stride.
    const rw = clamp01((v - 1.5) / 2);
    s.duty = Math.max(0.12, 0.6 * (1 - rw) + Math.min(0.6, (aF + aB) / (2 * s.step)) * rw);
    const sweep = 2 * s.duty * s.step;
    s.aL = sweep * (0.45 * (1 - rw) + aF / (aF + aB) * rw); s.a = sweep - s.aL;
    // (a dash or a kneel stops the stride, the phase running down over 80 ms rather than freezing)
    if (alive && busy < 0.5) { s.dphi = i.dist * inv; s.dphiR = dt > 0 ? s.dphi / dt : 0; }
    else { s.dphiR *= alive ? Math.exp(-dt / 0.08) : 0; s.dphi = s.dphiR * dt; }
    s.phi += s.dphi; s.raw = raw;
    const bw = s.backW.step(s.back ? 1 : 0, 0.08, dt);
    q.ph = Math.PI / 2 + TAU * s.phi + Math.PI * bw;
    // The torso on the aim: a spring, quicker while firing (tracers fly along the true aim).
    if (!s.ready) { s.aim.x = s.look.x = i.aim; s.aim.v = s.look.v = 0; }
    q.aimS = s.aim.step(near(i.aim, s.aim.x), i.firing ? 95 : 70, i.firing ? 0.03 : 0.06, dt);
    s.look.step(near(i.aim, s.look.x), 100, 0.025, dt);
    q.legYaw = s.hp.x;
    // The idle's breath and the gun's regrip, now and then, at rest.
    const t = i.now / 1000, sd = i.seed, life = q.still * (alive ? 1 : 0);
    q.regrip = Math.max(0, Math.sin(t * (0.8 + 0.1 * sd) + sd * 5)) ** 12 * life;
    // The blade's twist let go of when none is in hand (the blades ease it while one is).
    if (!(alive && !i.held && !i.airborne && MOVES[i.weapon])) { q.tw = damp(q.tw, 0, 0.07, dt); q.twH = damp(q.twH, 0, 0.07, dt); q.onSaya = q.free = 0; }
    // The blades' and the crowbar's cues, set again by their prepare while one is in hand.
    q.leg = null; q.su = q.after = q.hr = q.hs = -1; q.artU = 0; q.sky = q.drawing = q.raised = q.chop = false;
    q.stanceWant = 0; q.low = q.lunge = q.hop = q.land = q.heave = q.bow = q.coil = 0;
  },
  update(s, c, out) {
    const i = c.in, q = c.cue, dt = i.dt, R = c.rig, ht = R.height, alive = i.alive, b = out.body;
    const st = s.mir ? (s.stM ??= { ...s.st, front: s.st.front === 0 ? 1 : 0 }) : s.st;
    const gs = s.gs.x, v = s.vs.x, M = GROUP, tall = 1.75 * ht;
    const busy = Math.max(q.kneel, q.leap, s.dash, alive && !i.held && !i.airborne ? 0 : 1);
    const hipYaw = st.hipYaw * (st.front === 0 ? -1 : 1);
    const pos = i.pos;
    WST.set(0, R.waist, 0);
    // A blade's fighting stance asks for the feet apart, the left forward, and low.
    if (!s.ready) { s.stance.x = q.stanceWant; s.stance.v = 0; }
    const stn = s.stance.step(q.stanceWant, 0.06, dt), low = q.low;
    q.stance = stn;

    // The idle (idle.ts): how much shows, the gun up or busy hands keep the glances in.
    const life = q.still * (1 - stn) * (alive ? 1 : 0);
    const calm = (1 - q.ready) * (1 - q.reload) * (1 - q.taunt);
    const shoulders = Math.abs(R.shoulder[1].z - R.shoulder[0].z) * M;
    idleStep(s.idle, st, i, tall, shoulders, life, calm, s.io);
    const io = s.io;

    // Headings: the idle's (the feet's), turned to follow the aim in steps; the gait's below.
    const aimS = q.aimS;
    const first = !s.ready || i.fresh;
    if (first) s.hs = aimS + hipYaw;
    const want = near(aimS + hipYaw, s.hs), twist = want - s.hs;
    s.twisted = Math.abs(twist) > 20 * D && gs < 0.3 ? s.twisted + dt : 0;
    if (gs < 0.3 && (Math.abs(twist) > 45 * D || s.twisted > 0.75)) { s.hs += Math.max(-60 * D, Math.min(60 * D, twist)); s.twisted = 0; }
    if (gs > 0.6) s.hs = near(aimS + hipYaw, s.hp.x);
    const tr = TOE_R * s.sKx;
    const idleH = s.f[0].head + wrapPi(s.f[1].head + tr - s.f[0].head) / 2;
    // The off hand on the scabbard (Flash Draw): the hips square to the aim, so its mouth,
    // hung on them, stays in the hand's reach.
    // Standing, the waist shares the turn from the feet to the chest: the pelvis a third of it.
    const chestH = aimS - q.blade + io.sYaw * (1 - q.ready) * (st.front === 0 ? -1 : 1);
    // The gait's: the turn from the chest to the way they go (or its reverse, backpedalling) is
    // shared, the waist taking WAIST_PART of it and the legs' ball joints the rest. The feet
    // turn no more than FEET_MAX off the chest in all, the way to it soft: past that they step
    // across, and the body turns no further.
    const go0 = wrapPi((s.back ? s.trav + Math.PI : s.trav) - chestH), turnF = FEET_MAX * Math.tanh(go0 / FEET_MAX);
    s.fh = chestH + turnF;
    // (a cut's own turn of the chest: the pelvis comes after it where the waist would pass WAIST_MAX)
    const cut = -q.tw + q.twH, wst = WAIST_PART * turnF - cut;
    const gaitH = chestH + cut + Math.max(-WAIST_MAX, Math.min(WAIST_MAX, wst));
    // (out of a run the body keeps the gait's heading until both feet are down, then turns to
    // the stance's over half a second)
    if (!s.was && s.f[0].planted && s.f[1].planted) s.stT += dt;
    const rs = smoother(clamp01((s.stT - 0.05) / 0.5));
    let hg = gs > 0.5 ? gaitH : s.hold + wrapPi(idleH + wrapPi(chestH - idleH) / 3 - s.hold) * rs;
    hg += wrapPi(aimS - hg) * clamp01(q.onSaya * 1.5);
    const goal = near(hg, s.hpGoal);
    s.hpGoal = goal;
    if (first) { s.hp.x = goal; s.hp.v = 0; }
    const hp = s.hp.step(s.hpGoal, 60, 0.07, dt);
    const fx = Math.cos(hp), fz = Math.sin(hp);     // the hips' forward; left is (-fz, fx)
    // The strides' two tracks lie either side of the pelvis, each foot under its own hip and out
    // from it as far as its sweep goes across: the trailing foot closes up to the other and
    // never passes it, whichever way they go.
    const across = Math.sin(s.trav - hp);
    // (what is wider than the hips goes across the travel on a slight diagonal: along the pelvis it
    // set one foot's stride ahead of the other's; the left foot's track, its part along the travel)
    const hipZ = Math.abs(R.hip[0].z) * M, wider = Math.max(0.02, 0.09 - hipZ + 0.5 * (s.a + s.aL + 0.06) * Math.max(0, Math.abs(across) - 0.08) / 0.92);
    const wP = smoother(clamp01((Math.abs(across) - 0.4) / 0.35)), sg = Math.cos(s.trav - hp) < 0 ? -1 : 1;
    const trX = -fz * (hipZ + wider * wP) - Math.sin(s.trav) * sg * wider * (1 - wP), trZ = fx * (hipZ + wider * wP) + Math.cos(s.trav) * sg * wider * (1 - wP);
    const trA = trX * Math.cos(s.trav) + trZ * Math.sin(s.trav);

    // Lean (spec 3.1): into the filtered acceleration (a third of its angle) and a little per
    // m/s, capped 10 degrees fore and aft, 12 sideways, on a 70 ms spring; 60 % the whole body
    // about the feet, 40 % the spine.
    const ax = s.acc[0].x, az = s.acc[1].x;
    const am = Math.hypot(ax, az), aa = am > 1e-3 ? Math.atan(am / 9.8) / 3 / am : 0;
    const spd = Math.min(v, 10) * (1.95 + 0.2 * q.sprint) * D * gs;
    let lx = ax * aa + (s.spd > 0.3 ? Math.cos(s.trav) : 0) * spd, lz = az * aa + (s.spd > 0.3 ? Math.sin(s.trav) : 0) * spd;
    let lf = lx * fx + lz * fz, ls = -lx * fz + lz * fx;
    lf = Math.max(-10 * D, Math.min((10 + 7 * q.sprint) * D, lf)); ls = Math.max(-12 * D, Math.min(12 * D, ls));
    lx = lf * fx - ls * fz; lz = lf * fz + ls * fx;
    if (!alive) lx = lz = 0;
    // (through two springs: the goal steps when the body starts or stops, the lean must not;
    // in steps through the frame, the goal going from last frame's to this one's)
    {
      const gx = lx + q.leap * Math.cos(hp) * 0.25, gz = lz + q.leap * Math.sin(hp) * 0.25, n = Math.max(2, Math.ceil(dt * 480 - 1e-6));
      if (!s.ready) { s.lg[0] = gx; s.lg[1] = gz; }
      for (let j = 1; j <= n; j++) {
        const u = j / n;
        s.lean[0].step(s.lean[2].step(s.lg[0] + (gx - s.lg[0]) * u, 0.05, dt / n), 0.06, dt / n);
        s.lean[1].step(s.lean[3].step(s.lg[1] + (gz - s.lg[1]) * u, 0.05, dt / n), 0.06, dt / n);
      }
      s.lg[0] = gx; s.lg[1] = gz; lx = s.lean[0].x; lz = s.lean[1].x;
    }
    // Standing, the idle's weight shift and sway tip the whole body over the ankles (the way a
    // person sways), so the feet stay where they stand.
    // Running, the same tips the weight over the stance foot, 1.5 cm each way.
    // Starting from standing, the weight drops and goes over the foot that pushes (in 0.1 s,
    // back over 0.25 s).
    const go = smoother(s.goT / 0.1) * (1 - smoother((s.goT - 0.1) / 0.25)) * (alive ? 1 : 0);
    const goS = (s.push === 0 ? 1 : -1) * 0.035 * ht * go;
    const pH = R.hip[0].y * M, shiftG = 0.015 * Math.cos(TAU * (s.phi - s.duty / 2)) * gs * (1 - q.leap);
    const ilx = -fz * (shiftG + goS) / pH, ilz = fx * (shiftG + goS) / pH;
    // (standing, the pelvis itself goes over the support foot, the chest with it: tipped about the
    // ankles instead, the chest went twice as far as the hips; no more than 3.5 cm off the ankles)
    // (a blade's fighting stance: the weight back and over the rear leg, 60 to 40)
    const sW = stn * (1 - s.kn.x) * (1 - gs), spx = 0.86 * io.px * (1 - gs) * (1 - stn) - 0.02 * ht * sW, spz = 0.86 * io.pz * (1 - gs) * (1 - stn) - 0.03 * ht * sW;
    const isx = (spx * fx - spz * fz) / M, isz = (spx * fz + spz * fx) / M;
    b.lean.set(lx * 0.7 + ilx, 0, lz * 0.7 + ilz);

    // The pelvis: low and bobbing in a run (lowest a quarter step after each contact, dropping
    // fast and rising slow), shifted over the stance foot; over the support foot and swaying,
    // standing; a dip as it pushes off; a settle with one small overshoot as it stops.
    const hv = heavy(i.weapon, i.evo);
    const lowRun = 0.005 * ht * clamp01((v - 2) / 3) * (1 - 0.5 * q.sprint);
    // Through a step (w 0 at a strike): a run's pelvis on runBob; a walk's lowest as both feet
    // are down, highest passing. (A run's wave no deeper than turns at 40 m/s^2 in the step's
    // time: quick sprinting steps bob less.)
    // (its depth follows the speed and the gait on springs: a stop must not pop the body up)
    if (first) { s.vB.x = v; s.gB.x = gs; }
    const vB = s.vB.step(v, 0.2, dt), gB = s.gB.step(gs, 0.12, dt);
    const w = (s.phi * 2) % 1, rB = clamp01((vB - 2) / 2.5);
    const kh = (hv ? 1.2 : 1) * (1 + 0.1 * q.sprint) * ht;
    // (running forwards, on the step's keys, runBob; sideways and backwards, lowest a fifth of a
    // step after the strike)
    const fwdR = (1 - s.backW.x) * (1 - Math.abs(Math.sin(wrapPi(s.trav - q.aimS))));
    const bobK = Math.min(1, 40 * (s.step / Math.max(1, vB) / TAU) ** 2 / 0.0225);
    const runB = ((runBob(w, 2 * s.duty) * bobK - 0.011) * fwdR + (-0.008 - 0.0225 * Math.cos(TAU * (w - 0.2))) * (1 - fwdR) + 0.012 * q.sprint) * kh;
    const walkB = (-0.018 - 0.012 * Math.cos(TAU * (w - 0.6))) * clamp01(vB / 1.5) * kh;
    const bob = (runB * rB + walkB * (1 - rB)) * gB * (1 - q.leap);
    const fwdA = ax * Math.cos(s.trav) + az * Math.sin(s.trav), fwdAcc = fwdA * gs;
    const dip = s.dip.step(-Math.min(0.03, Math.max(0, fwdAcc) * 0.0012) * ht, 0.05, dt)
      // braking: down into the stop, then up with one small overshoot
      + s.brake.step(-Math.min(0.04, Math.max(0, -fwdA) * 0.0015) * ht, 2.2, 0.5, dt);
    const lowGoal = (io.py * (1 - gs) - lowRun * gs) * (1 - stn) - (STN_LOW * stn * (1 - 0.6 * gs) + 0.27 * low * (1 - 0.4 * gs)) * M - 0.01 * q.readyS * q.still;
    if (first) { s.low.x = lowGoal; s.low.v = 0; }
    const lowY = s.low.step(lowGoal, 0.09, dt);
    q.bob = (bob + dip) / M;
    // Kneeling and the dash are posed in joint turns (below); the body goes as they ask
    // (kneeling in the group's units, as it always was).
    const lp = q.leap;
    // (the body rises into a dash and comes back out of it a little behind the legs)
    if (first) { s.lpY.x = lp; s.lpY.v = 0; }
    const lpB = clamp01(s.lpY.step(lp, 0.06, dt));
    // Walking, the pelvis itself goes over the foot that carries it, 2.5 cm each way (1 at a run),
    // (on a spring, the stride's phase jumps as the body starts; its goal an eighth of a stride
    // early, so the pelvis is over the foot at mid stance)
    const shW = s.shC.step((0.025 - 0.015 * rB) * ht * Math.cos(TAU * (s.phi + 0.12 - s.duty / 2)) * gB * (1 - q.leap) * (1 - s.backW.x), 0.05, dt);
    // (and a little ahead at a walk, so the stride sits under the body rather than ahead of it)
    b.pelvisP.set(isx - fz * shW / M, (lowY + bob + dip - 0.045 * ht * go + 0.1 * ht * lpB) / M, isz + fx * shW / M);

    // The feet.
    // A stride's foot comes down a little ahead of the hip (aL) and leaves well behind it (a):
    // the leg sweeps back under the body and pushes off from behind.
    const a = s.a, aL = s.aL, duty = s.duty;
    const rateP = v / s.stride;                 // stride phase per second
    const ch = Math.cos(s.hs), sh_ = Math.sin(s.hs);
    // Kneeling (REACT poses it, over these legs): the left foot a stride ahead, the right back
    // under the knee that goes down, so the kneel blends in over feet already where it puts them.
    const kn = s.kn.x, sK = s.sKx = stn * (1 - kn);
    const kL = (0.3 * ht - 0.04) * M, kR = -(0.04 + 0.06 * R.thigh + 0.95 * R.shin) * M, kZ = Math.abs(R.hip[0].z) * M + 0.02;
    // A move's step asked for (footStep): which foot, live while its time runs.
    const ask = ASKS.get(q);
    if (ask && ask.k < 0) ask.k = ask.foot === 0 || ask.foot === 1 ? ask.foot : (ask.foot === 'front') === (sK > 0.5 || st.front === 0) ? 0 : 1;
    const asked = ask && alive && !i.order && i.now - ask.at < ask.ms ? ask : null;
    const hipY = R.hip[0].y * M + lowY - R.ankleH * M, reachH = Math.sqrt(Math.max(0, (reachMax(R) * M * 0.93) ** 2 - hipY * hipY));
    const lgF = q.lunge * M * Math.cos(i.aim - s.hs), lgL = q.lunge * M * Math.sin(i.aim - s.hs);
    const fg0 = clamp01(Math.max(sK, Math.abs(q.lunge) * 10, q.land * 5, asked ? 1 : 0)) * (1 - q.leap);
    const rearK = s.rearK = io.home[0][0] * (1 - sK) + STN_F * ht * sK < io.home[1][0] * (1 - sK) - STN_B * ht * sK ? 0 : 1;
    const homeW = (k: number, o: V3): V3 => {
      let hf = io.home[k][0] * (1 - sK) + (k === 0 ? STN_F : -STN_B) * ht * sK, hl = io.home[k][1] * (1 - sK) + (k === 0 ? STN_W : -STN_W) * ht * sK;
      // (a lunge carries the stance with it: the front foot steps into it, the back one follows)
      hf += ((k === 0 ? kL : kR) - hf) * kn; hl += ((k === 0 ? kZ : -kZ) - hl) * kn;
      if (asked && asked.k === k) { hf += asked.d; hl += asked.side; }
      // (the other foot drags up behind a lunge, and behind a step asked for once that is down)
      if (k === rearK) hf += 0.5 * Math.max(0, lgF) * (1 - kn);
      if (asked && asked.k !== k && s.f[asked.k].planted && s.f[asked.k].dn > 0.06) hf += 0.6 * asked.d;
      // (never further from its hip than the leg reaches down to the ground, the pelvis as low as
      // it stands and lunging: a wide, low stance's back foot stood on air)
      // (the gait's own stance always stands: it is posed to reach)
      const hz = (k === 0 ? 1 : -1) * Math.abs(R.hip[0].z) * M + lgL, dx = hf - lgF, dz = hl - hz, r = Math.hypot(dx, dz);
      const rH = Math.max(reachH, Math.hypot(io.home[k][0], io.home[k][1] - hz + lgL));
      if (r > rH) { hf = lgF + dx * rH / r; hl = hz + dz * rH / r; }
      return o.set(pos.x + hf * ch - hl * sh_, 0, pos.z + hf * sh_ + hl * ch);
    };
    // (the foot asked for steps at once, and back at once when its time is up)
    let force = -1;
    if (ask && ask.go === 0 && asked) { ask.go = 1; force = ask.k; }
    else if (ask && ask.go === 1 && !asked) { ask.go = 2; force = ask.k; }
    const low1 = smoother(clamp01((s.sd.x - 0.15) / 0.5));
    // How far a planted foot is ahead of its own track's middle, along the way they go.
    const ahead = (f: Foot): number => (f.P.x - hipG.x) * Math.cos(s.trav) + (f.P.z - hipG.z) * Math.sin(s.trav) - (f === s.f[0] ? 1 : -1) * trA * gs;
    // A planted boot's ankle, the boot pitched pe in the world: rolled about the heel's corner
    // toe up, about the ball toe down, the ankle moving so the boot stays put.
    // Pushing off: a planted foot behind the hip in a forward run, its heel left to the reach.
    const pushing = (f: Foot): boolean => f.planted && on && gs > 0.15 && s.lead < 0 && s.backW.x < 0.5 && rk0 > 0.3
      && ahead(f) < 0;
    const plant = (f: Foot, pe: number): void => {
      // (rolled toe up only as far as the step asks: an ankle at its limit does not stand the
      // boot on its heel, which raised the ankle, bent the knee more and rolled it further)
      if (pe > 0) pe = Math.min(pe, Math.max(0, f.pe) + 0.08);
      const cx = pe < 0 ? s.box[1] : s.box[0], cy = s.box[2];
      const d = (cx * Math.cos(pe) - cy * Math.sin(pe) - cx) * M;
      const up = Math.max(0, -(cx * Math.sin(pe) + cy * Math.cos(pe) - cy));
      f.tgt.set((f.P.x - pos.x - d * Math.cos(f.head)) / M, R.ankleH + (pe > 0 ? up : 0), (f.P.z - pos.z - d * Math.sin(f.head)) / M);
      f.up = up;
    };
    const rk0 = clamp01((v - 1.5) / 2.5) * gs;
    // The heading a foot is set down on: the stance's (or the gait's), the toes turned out 7
    // degrees standing, 5 walking, 2 running; a blade's stance turns the back foot out
    // (not on the move: cutting at a run, that leg ran on a foot turned 80 degrees out).
    const headOf = (k: number, h: number): number => h + (k ? -1 : 1) * (0.12 - (0.04 + 0.045 * rk0) * gs) - (k ? TOE_R : 0.3) * sK * (1 - gs);
    const hipG = V2.set(pos.x + b.lean.x * pH, 0, pos.z + b.lean.z * pH);
    if (!s.ready || i.fresh) {
      for (let k = 0; k < 2; k++) { const f = s.f[k]; homeW(k, f.P); f.planted = true; f.load = 1; f.head = headOf(k, s.hs); f.lastLift = Math.floor(s.phi - 0.5 * k - duty); }
      s.ready = true; s.prev.copy(pos);
    }
    // How far behind the hip a planted foot can be before the leg runs out (it lifts first).
    const hipH = R.hip[0].y * M + lowY + bob - R.ankleH * M, rch = reachMax(R) * M * 0.97;
    const horiz = Math.sqrt(Math.max(0, rch * rch - hipH * hipH)) - 0.03;
    const on = alive && busy < 0.5 && (v > 0.3 || s.raw > 0.6);
    // Starting: the foot behind lifts first, at once; the phase counts from the frame's start,
    // when the body began to move.
    // From standing it is a first step: the back foot swings through short and quick, the other
    // stays down and pushes until it lands, then lifts behind (the run's first flight after).
    if (on && !s.was) {
      const back = (k: number) => (s.f[k].P.x - pos.x) * Math.cos(s.trav) + (s.f[k].P.z - pos.z) * Math.sin(s.trav);
      const k = back(0) < back(1) ? 0 : 1, both = s.f[0].planted && s.f[1].planted && gs < 0.3 && lpB < 0.05;
      s.phi = Math.floor(s.phi - s.dphi) + (both ? 0.75 : 0.45) + 0.5 * k + s.dphi;
      for (let j = 0; j < 2; j++) s.f[j].lastLift = j === k ? Math.floor(s.phi - 0.5 * j - duty) - 1 : both ? Math.floor(s.phi - 0.5 * j) : Math.floor(s.phi - 0.5 * j - duty);
      s.lead = both ? k : -1; s.push = 1 - k; s.leadT = Math.max(0.11, 0.2 - 0.015 * s.spd); s.goT = both ? 0 : 9;
    }
    if (!on) s.lead = -1;
    else s.brk = -1;
    // Stopping out of a run: the foot ahead brakes and stays, the other comes down beside it at
    // least 90 ms later (the stance mirrored when the braking foot is the one that stands back).
    if (!on && s.was && alive && busy < 0.5 && !(s.f[0].planted && s.f[1].planted)) {
      const fwd = (k: number) => s.f[k].ank.x * Math.cos(s.trav) + s.f[k].ank.z * Math.sin(s.trav);
      s.brk = fwd(0) > fwd(1) ? 0 : 1; s.stT = 0; s.hold = s.hp.x;
      if (io.home[s.brk][0] < io.home[1 - s.brk][0]) s.mir = !s.mir;
    }
    s.goT += dt;
    s.was = on;
    // A stride's lift: off the ground where the leg left it, down again at the stride's strike.
    const liftF = (k: number): void => {
      const f = s.f[k], u = ((s.phi - 0.5 * k) % 1 + 1) % 1;
      f.lastLift = Math.floor(s.phi - 0.5 * k - duty);
      f.planted = false; f.A.copy(f.P); f.hA = f.head; f.p = 0; f.step = 0; f.ph0 = s.phi; f.peL = f.pe; f.pr = 1;
      f.r0 = (f.ank.x * M + pos.x - hipG.x) * Math.cos(s.trav) + (f.ank.z * M + pos.z - hipG.z) * Math.sin(s.trav) - (k === 0 ? 1 : -1) * trA;
      f.y0 = Math.max(0, f.ank.y - R.ankleH) * M;
      f.ph1 = s.phi + Math.max((1 - duty) * 0.5, 1 - u);
    };
    for (let k = 0; k < 2; k++) {
      const f = s.f[k], o = s.f[1 - k];
      // Busy (kneeling, a dash, down): the feet go with the body, the legs posed by joint turns.
      if (busy > 0.5) { if (!f.planted) f.P.copy(f.A).lerp(f.T, f.p); f.P.x += pos.x - s.prev.x; f.P.z += pos.z - s.prev.z; f.planted = true; f.head = headOf(k, s.hs); f.lastLift = Math.floor(s.phi - 0.5 * k - duty); }
      if (f.planted) {
        const n = Math.floor(s.phi - 0.5 * k - duty);
        // Running: lift at its point in the stride, or when the body has left it behind.
        const rel = ahead(f);
        // (or the leg behind has straightened: its push-off is done)
        const behind = on && (rel < -Math.min(a + 0.1, horiz + 0.45) || (s.lead !== 1 - k && rel < -Math.max(0.2, a - 0.06) && Math.abs(f.sh) < 0.45 && gs > 0.5));
        if (on && (n > f.lastLift || behind)) {
          liftF(k);
        } else if (!on && o.planted && alive && busy < 0.5) {
          // Standing: step back to the stance when off it, or set down again on a shift.
          homeW(k, V);
          // (after a stop the feet stay where they braked unless well off the stance)
          const stopped = s.brk >= 0, d = Math.hypot(V.x - f.P.x, V.z - f.P.z), turned = Math.abs(wrapPi(headOf(k, s.hs) - f.head)) > (stopped ? 40 : 15) * D;
          const other = Math.hypot(homeW(1 - k, V3_).x - o.P.x, V3_.z - o.P.z);
          if ((d > (stopped ? 0.25 : 0.1) * ht && d >= other) || (turned && d >= other) || io.replant === k || (force === k && d > 0.04)
            // (fighting, a leg nearly straight with its foot off its place steps up; so does the
            // one left behind by a step asked for, when that step is over)
            || (fg0 > 0.5 && o.dn > 0.1 && Math.abs(f.sh) < 0.5 && d > 0.04)
            || (ask && ask.go === 2 && ask.k !== k && o.dn > 0.1 && d > 0.04 && (ask.go = 3))) {
            f.planted = false; f.A.copy(f.P); f.hA = f.head; f.p = 0; f.step = 0.17 + 0.2 * Math.min(1, d / 0.5); f.lift = 0.03 + 0.1 * Math.min(1, d / 0.5); f.ph0 = f.ph1 = s.phi;
          }
        }
      }
      if (!f.planted) {
        // Through the air: by the stride's phase, or by the clock (a step, or the body stopped).
        const pPh = f.step > 0 ? 0 : (s.phi - f.ph0) / Math.max(1e-3, f.ph1 - f.ph0);
        const pT = f.step > 0 ? dt / f.step : k === s.lead ? dt / s.leadT : dt * (1 - clamp01(v / 0.8)) / 0.22;
        f.p = Math.min(1, Math.max(f.p + pT, pPh));
        if (!on && s.brk === 1 - k && !(o.planted && o.dn > 0.06)) f.p = Math.min(f.p, 0.6);
        // Where it lands: a stride's, under the hip a little ahead of it where the body will be;
        // a step's (or as the body stops), its home.
        homeW(k, f.T);
        if (f.step === 0) {
          const left = Math.max(0, (f.ph1 - s.phi)) / Math.max(rateP, 1e-3), tl = Math.min(0.35, left);
          const lat = k === 0 ? 1 : -1;
          V.set(hipG.x + (v * tl + aL) * Math.cos(s.trav) + trX * lat, 0, hipG.z + (v * tl + aL) * Math.sin(s.trav) + trZ * lat);
          f.T.lerp(V, clamp01(gs * 1.5 - 0.2));
        }
        // The path: a run's shape and height, or a step's, as fast as the body goes.
        const run = f.step === 0 ? clamp01((vB - 0.5) / 2.5) * gB : 0;
        const u = f.p;
        const xs = smoother(u) * (1 - run) + curve(RUN_X, u, 0, 0) * run;
        const kick = Math.min(0.45, 0.06 + 0.045 * v) * ht * (hv ? 0.85 : 1) * (s.back ? 0.8 : 1);
        // (backwards and sideways, a short quick step lifted clear all the way, the shin hanging: no
        // heel kicked up, no scuffing)
        const bk = f.step === 0 ? Math.max(s.backW.x, low1) : 0;
        const ys = (f.step > 0 ? f.lift * Math.sin(Math.PI * u) : 0.05 * ht * Math.sin(Math.PI * u) * (1 - run)) + (kick * curve(RUN_Y, u, 2.5, -1.5) * (1 - bk) + 0.12 * ht * Math.sin(Math.PI * u) ** 0.6 * bk) * run;
        V.copy(f.A).lerp(f.T, xs);
        let y = ys;
        // Running, the keys, by the hip; forwards: off the toe behind, the heel kicked up, tucked
        // under the seat passing, the knee driven up and forward, the leg reaching out, the strike
        // a fifth of a leg ahead.
        const rh = run * clamp01((vB - 2) / 1.5);
        if (rh > 0) {
          const kr = 1 + 0.25 * q.sprint, tuck = Math.min(0.3 + 0.12 * q.sprint, 0.06 + 0.04 * v) * (hv ? 0.85 : 1) * ht;
          SW_R[0][1] = f.r0; SW_R[1][1] = f.r0 - 0.03; SW_R[2][1] = Math.max(f.r0, -0.3); SW_R[4][1] = (0.22 + 0.04 * q.sprint) * kr; SW_R[5][1] = Math.max(aL, 0.3 * kr); SW_R[6][1] = aL;
          // (backwards and sideways, straight across under the hip on the low arc)
          SW_L[0][1] = f.r0; SW_L[1][1] = f.r0 - 0.02; SW_L[3][1] = aL + 0.01; SW_L[4][1] = aL;
          const r = curve(SW_R, u, 0, 0) * (1 - bk) + curve(SW_L, u, 0, 0) * bk;
          const yk = curve(SW_Y, u, 1.2, -0.8) * tuck * (1 - bk) + 0.12 * ht * Math.sin(Math.PI * u) ** 0.6 * bk + f.y0 * (1 - smoother(clamp01(u / 0.3)));
          const lat = k === 0 ? 1 : -1;
          const tx = Math.cos(s.trav), tz = Math.sin(s.trav);
          V.lerp(V3_.set(hipG.x + r * tx + trX * lat, 0, hipG.z + r * tz + trZ * lat), rh);
          y = ys * (1 - rh) + yk * rh;
        }
        // (no further out from its hip than the leg reaches the ground, the pelvis up)
        if (f.step === 0) {
          const o = k === 0 ? 1 : -1, far = ((V.z - hipG.z) * fx - (V.x - hipG.x) * fz) * o - hipZ - SIDE_OUT;
          if (far > 0) { V.x += fz * far * o * gs; V.z -= fx * far * o * gs; }
        }
        f.tgt.set((V.x - pos.x) / M, (R.ankleH + y / M), (V.z - pos.z) / M);
        if (f.p >= 1) {
          // Down: where the leg put it (so the pelvis's roll need not jump to it).
          f.planted = true; f.pr = 1; f.P.set(f.ank.x * M + pos.x, 0, f.ank.z * M + pos.z);
          f.head = headOf(k, gs > 0.5 ? s.fh : s.hs);
          // The stride's next lift is this cycle's, not one left over from before.
          f.lastLift = Math.floor(s.phi - 0.5 * k - duty);
          // (the first step down: the foot behind pushes off now)
          if (k === s.lead) { s.lead = -1; o.lastLift = Math.floor(s.phi - 0.5 * (1 - k) - duty) - 1; }
        }
      }
      // The boot's roll (toe up +): the heel strikes toe up, the foot flattens by the down, the
      // heel rises from mid stance onto the toe at push-off; in the air the toe hangs, then
      // comes up for the next strike. A walk's the same, smaller.
      const uK = ((s.phi - 0.5 * k) % 1 + 1) % 1, rk = clamp01((v - 1.5) / 2.5) * gs, wk = clamp01(v / 0.8) * gs * (1 - q.leap) * (1 - 0.7 * s.backW.x);
      const heel = (0.26 + 0.06 * rk) * wk, toe = (0.35 - 0.05 * rk) * wk, toeT = toe * (1 - rk);
      if (f.planted) {
        // (down before its stride's phase, as the first step is: at its strike, not at its push-off,
        // which dug the toe in and threw the body up a centimetre in one frame)
        const sp = !on ? 0.5 : uK > duty && f.dn < 0.1 ? 0 : clamp01(uK / Math.max(duty, 1e-3));
        f.pe = heel * (1 - smoother(clamp01(sp / 0.2))) - toeT * smoother(clamp01((sp - 0.55 - 0.17 * rk) / (0.45 - 0.17 * rk))) ** (1.4 - 0.4 * rk);
      } else if (f.step === 0) {
        const p = f.p;
        // (from the pitch it left the ground with: no snap onto the toe)
        const e = smoother(clamp01(p / 0.2));
        f.pe = (f.peL * (1 - e) - toe * e) * (1 - smoother(clamp01(p / 0.7))) + heel * smoother(clamp01((p - 0.6) / 0.35));
      } else f.pe *= Math.exp(-dt / 0.05);
      if (f.planted) {
        // Rolled onto the ball of the foot (or back on the heel), the ankle moves so it stays put.
        // (the boot's pitch in the world as last solved: the ankle's own limit lifts the heel too)
        if (on) f.pe = Math.min(f.pe, f.pr);
        const fwN = alive && !q.sky ? (1 - q.kneel) * (1 - q.leap) * (1 - q.flail) : 0;
        const lfN = b.lean.x * fx + b.lean.z * fz;
        plant(f, lfN + f.th + f.sh + footPitch(f.th, f.sh, (f.pe + lfN) * fwN * (1 - q.leap), fwN));
      }
      f.load = damp(f.load, f.planted ? 1 : 0, 0.035, dt);
      f.dn = f.planted ? f.dn + dt : 0;
    }

    s.prev.copy(pos);
    // Each leg's own heading: a planted foot keeps the one it was set down on, a swinging one
    // turns from the one it left with to the one it lands on. (JW: the ball joints' share, eased
    // out of what poses the legs by joint turns: down, held, thrown, a dash, a kneel, getting up;
    // the legs are solved with the share the rig shows.)
    if (!s.ready) { s.jw.x = 1; s.jw.v = 0; }
    JW = s.jw.step(alive && !i.held && !i.airborne && !i.order && i.now - i.upAt > 700 ? 1 - q.leap : 0, 0.05, dt);
    for (let k = 0; k < 2; k++) {
      const f = s.f[k], hd = f.planted ? f.head : f.hA + wrapPi(headOf(k, gs > 0.5 ? s.fh : s.hs) - f.hA) * smoother(f.p);
      const ywM = 0.8 + (k === s.rearK ? 0.8 * s.sKx * (1 - gs) : 0);
      YW[k] = Math.max(-ywM, Math.min(ywM, wrapPi(hp - q.twH - hd))) * JW;
    }
    // A step asked for carries the weight onto the foot it put down: the pelvis goes 40% of the
    // way from between the feet to it while the step's time runs, then back.
    {
      // (the goal held while a foot is in the air, and eased in through two springs: no kick)
      if (!asked) s.stepG[0] = s.stepG[1] = 0;
      else if (asked.k >= 0 && s.f[0].planted && s.f[1].planted) {
        const a = s.f[asked.k], o = s.f[1 - asked.k];
        s.stepG[0] = 0.3 * (a.P.x - o.P.x) / M; s.stepG[1] = 0.3 * (a.P.z - o.P.z) / M;
      }
      const hl = 0.06;
      b.pelvisP.x += s.stepW[0].step(s.stepW[2].step(s.stepG[0], hl, dt), hl, dt); b.pelvisP.z += s.stepW[1].step(s.stepW[3].step(s.stepG[1], hl, dt), hl, dt);
    }
    // Lunges and a blade's landing move the body after this move; the feet stay put through them.
    BODY.copy(b.pelvisP);
    BODY.x += Math.cos(i.aim) * q.lunge; BODY.z += Math.sin(i.aim) * q.lunge; BODY.y += -0.08 * q.land;
    // The pelvis no higher than the planted feet let it be with the knees a little bent.
    F.lx = b.lean.x; F.lz = b.lean.z; F.lf = b.lean.x * fx + b.lean.z * fz; F.yaw = -hp + q.twH; F.pitch = 0; F.fw = alive && !q.sky ? (1 - q.kneel) * (1 - q.leap) * (1 - q.flail) : 0; F.pw = F.fw * (1 - q.leap);
    F.roll = s.roll; F.splay = s.splay; frame();
    // (fighting, a lunge, a landing, a step asked for: the knees kept clearly bent, no leg on a stilt)
    const fg = clamp01(Math.max(sK, Math.abs(q.lunge) * 10, q.land * 5, asked ? 1 : 0)) * (1 - q.leap);
    const rB0 = Math.sqrt(R.thigh ** 2 + R.shin ** 2 + 2 * R.thigh * R.shin * Math.cos(30 * D));
    const rmax = reachMax(R) * (0.985 + 0.01 * (1 - gs)) * (1 - fg) + Math.min(reachMax(R), rB0) * fg;
    let yMax = 1e9;
    for (let k = 0; k < 2; k++) {
      const f = s.f[k];
      hipAt(R, k, HIP);
      const dx = HIP.x - f.tgt.x, dz = HIP.z - f.tgt.z, h2 = rmax * rmax - dx * dx - dz * dz;
      // (a planted boot's ankle as high as it stood last frame: on its toe, it reaches further)
      const ty = f.planted && on ? Math.max(f.tgt.y, f.ank.y) : f.tgt.y;
      // (a boot in the air holds the body down only as it comes in to land)
      const lim = (h2 > 0 ? Math.sqrt(h2) : 0) + ty - (HIP.y - BODY.y) + (1 - f.load) * 0.25 + (f.planted ? 0 : 1 - smoother((f.p - 0.5) / 0.4));
      // Running, a foot behind that would pull the body down is pushed off from instead.
      const relF = ahead(f);
      if (f.planted && on && gs > 0.15 && s.lead < 0 && relF < -0.15 && lim < BODY.y + 0.01 / M && s.f[1 - k].planted === false && !(pushing(f) && f.pr > -0.85)) { liftF(k); continue; }
      if (!pushing(f) || f.pr < -0.85) yMax = Math.min(yMax, lim);
    }
    // Down as far as it must on a quick spring (never more than 2 cm short), back up slower.
    const y0 = BODY.y, kk = 0.02;
    const need = Math.max(-0.08 * ht / M, (y0 + yMax - Math.sqrt((y0 - yMax) ** 2 + kk * kk)) / 2 - y0);
    if (first) { s.reachC.x = need; s.reachC.v = 0; }
    s.reach = Math.min(need + 0.02 / M, s.reachC.step(need, need < s.reachC.x ? 0.03 : 0.06, dt));
    // (in a dash the legs are posed, not reached: the body goes as they ask, below)
    const rq = s.reach * (1 - lpB);
    b.pelvisP.y += rq; BODY.y += rq;
    // The legs' splay standing, as wide as the stance (the rig's comes from the cues; each leg's
    // ball joint takes what is left, so a planted foot is reached wherever it stands).
    s.splay = Math.max(0, Math.atan2(Math.max(0, io.width / 2 / M - Math.abs(R.hip[0].z)), R.thigh + R.shin) * q.still);
    // The hips' roll: the hip over the leg that carries the weight higher, the other dropping
    // (4 degrees at most, 6 walking): by the loads moving, by where the pelvis stands over the
    // feet standing.
    {
      const L = s.f[0], Rf = s.f[1], uL = L.load - Rf.load;
      const lx = -fz, lz = fx, mx = (L.P.x + Rf.P.x) / 2 - pos.x, mz = (L.P.z + Rf.P.z) / 2 - pos.z;
      const half = Math.abs((L.P.x - Rf.P.x) * lx + (L.P.z - Rf.P.z) * lz) / 2 + 0.03;
      const uO = Math.max(-1, Math.min(1, ((BODY.x * M - mx) * lx + (BODY.z * M - mz) * lz) / half));
      s.roll = -(0.07 + 0.03 * gs * (1 - rB)) * (uL + (1 - Math.abs(uL)) * uO) * (alive ? 1 : 0);
    }
    if (first) { s.rollT.x = s.roll; s.rollT.v = 0; }
    F.splay = s.splay; F.roll = s.rollT.step(s.roll, 40, 0.06, dt); frame();
    // The push-off: the heel rises as far as the hip's going away asks, the boot rolling about
    // its toe so the leg stays at its reach (knee about 165 degrees), never back down.
    const rStar = reachMax(R) * 0.99;
    for (let k = 0; k < 2; k++) {
      const f = s.f[k];
      if (!pushing(f)) continue;
      hipAt(R, k, HIP);
      const ch = Math.cos(f.head), shh = Math.sin(f.head), tx = (f.P.x - pos.x) / M + s.box[1] * ch, tz = (f.P.z - pos.z) / M + s.box[1] * shh;
      const c = s.box[1], hh = -s.box[2];
      const far = (th: number): number => {
        const ax = -c * Math.cos(th) - hh * Math.sin(th), ay = -c * Math.sin(th) + hh * Math.cos(th);
        return Math.hypot(HIP.x - (tx + ax * ch), HIP.y - ay, HIP.z - (tz + ax * shh)) - rStar;
      };
      if (far(Math.min(f.pr, f.pe)) <= 0) continue;
      let lo = -0.9, hi = Math.min(f.pr, f.pe);
      if (far(lo) > 0) { f.pr = lo; } else {
        for (let n = 0; n < 10; n++) { const m = (lo + hi) / 2; if (far(m) > 0) hi = m; else lo = m; }
        f.pr = lo;
      }
      f.pe = Math.min(f.pe, f.pr);
      plant(f, F.lf + f.th + f.sh + footPitch(f.th, f.sh, (f.pe + F.lf) * F.pw, F.fw));
    }
    for (let k = 0; k < 2; k++) leg(R, k, s.f[k], s.box, s.f[k].planted);
    // A boot the legs could not keep out of the ground (out of reach, the ankle at its limit)
    // lifts the body by as much, and the legs are solved again.
    let sink = 0, fold = 0;
    for (let k = 0; k < 2; k++) if (s.f[k].planted) {
      const f = s.f[k]; fk(R, k, f.th, f.sh, AK, FQ, f.pe);
      const sk = -(lowest(s.box, FQ) + AK.y);
      // (running, a boot behind at the end of its reach pushes off rather than lift the body)
      if (sk > 0.002 / M && Math.abs(f.sh) < 0.35 && !(pushing(f) && f.pr > -0.85) && on && gs > 0.15 && s.lead < 0 && !s.f[1 - k].planted && ahead(f) < -0.15) { liftF(k); continue; }
      sink = Math.max(sink, sk);
      // Standing, a shin folded further forward than the ankle bends (a low stance's back foot,
      // a cut's drop) stands the boot on its toe: the body rises until the heel is near down.
      if (!on && !pushing(f) && tilt(f, f) < -HEEL) {
        // (the least rise that stands it flat, or the one that stands it flattest: past that the
        // leg runs out of reach; no higher than the other legs reach)
        const y0 = BODY.y, top = Math.min(0.04 / M, Math.max(0, yMax - y0));
        FT.copy(f.tgt); FT.y = R.ankleH;
        const at = (dy: number): number => { BODY.y = y0 + dy; planar(R, k, FT, FS); return tilt(FS, f) + 0.03; };
        let lo = 0, hi = top, best = 0, bt = at(0);
        for (let n = 1; n <= 6 && bt < 0; n++) { const t = at(top * n / 6); if (t > bt) { bt = t; best = top * n / 6; } if (t >= 0) { hi = best; lo = top * (n - 1) / 6; } }
        if (bt >= 0 && best > 0) { for (let n = 0; n < 10; n++) { const m = (lo + hi) / 2; if (at(m) >= 0) hi = m; else lo = m; } best = hi; }
        BODY.y = y0;
        fold = Math.max(fold, best);
      }
    }
    sink *= 1 - q.leap;
    // (up at once, down on a quick spring: a boot that leaves the ground must not drop the body)
    if (first) { s.sinkC.x = sink; s.sinkC.v = 0; s.foldC.x = fold; s.foldC.v = 0; }
    sink = Math.max(sink - 0.001 / M, s.sinkC.step(sink, 0.03, dt));
    // (the rise for a folded leg on a spring of its own, both ways: it is a pose, not a miss)
    // (only for a blade's stance and its cuts: a crouch elsewhere keeps its heel up)
    const fgF = clamp01(Math.max(sK, Math.abs(q.lunge) * 10, q.land * 5));
    sink += s.foldC.step(fold * fgF * (1 - q.leap), FOLD_HL, dt);
    if (sink > 1e-4) {
      b.pelvisP.y += sink; BODY.y += sink; frame();
      for (let k = 0; k < 2; k++) leg(R, k, s.f[k], s.box, s.f[k].planted);
    }
    q.stance = q.still > 1e-3 ? 1 - s.splay / (0.085 * q.still) : 1;
    // The ball joints as solved.
    for (let k = 0; k < 2; k++) (k ? c.h.legR : c.h.legL).hip.rotation.set(TL[k], YW[k], 0);

    // The dash (the front knee up, the back leg no more than 35 degrees behind) is joint turns,
    // blended over the solved legs.
    const [fl, fr] = out.feet, L = s.f[0], Rf = s.f[1];
    let thL = L.th, shL = L.sh, thR = Rf.th, shR = Rf.sh;
    thL = thL * (1 - lp) + 1.05 * lp; shL = shL * (1 - lp) - 1.25 * lp;
    thR = thR * (1 - lp) - 0.55 * lp; shR = shR * (1 - lp) - 0.75 * lp;
    // The dash's legs out of the ground: the body up as far as they reach below it.
    // (on a quick spring, 6 mm of slack: the take-off must not jolt the body)
    let lift = 0;
    if (lp > 1e-3) {
      fk(R, 0, thL, shL, AK, FQ, L.pe); lift = Math.max(lift, -(lowest(s.box, FQ) + AK.y));
      fk(R, 1, thR, shR, AK, FQ, Rf.pe); lift = Math.max(lift, -(lowest(s.box, FQ) + AK.y));
    }
    b.pelvisP.y += Math.max(lift - 0.01 / M, s.liftC.step(lift, 0.025, dt));
    fl.fk!.thigh.set(0, 0, thL); fl.fk!.shin.set(0, 0, shL); fr.fk!.thigh.set(0, 0, thR); fr.fk!.shin.set(0, 0, shR);
    fl.planted = L.planted; fr.planted = Rf.planted;
    fl.fk!.foot = (L.pe + F.lf) * F.pw; fr.fk!.foot = (Rf.pe + F.lf) * F.pw;
    addRot(b.rot, J.Pelvis, F.roll, -hp + q.twH, 0);

    // The trunk: on the aim, turned back against the stride (less with the gun up), the 40 % of
    // the lean, pitched into a run and a sprint, the idle's set and sway on top.
    const amp = (10 + 5 * clamp01((v - 3) / 6.6)) * D * gs * (1 - q.leap);
    // (40 ms behind the stride: a spring of about that lag at the stride's rate)
    const counter = s.ctr.step(0.6 * amp * Math.cos(TAU * s.phi) * (1 - 2 * s.backW.x) * (1 - 0.4 * q.rd), 0.025, dt);
    const fa = Math.cos(aimS), sa = Math.sin(aimS);
    const lF = (lx * fa + lz * sa) * 0.3, lS = (-lx * sa + lz * fa) * 0.3;
    const restUp = 1 - q.ready;
    const sYaw = aimS + counter + io.sYaw * restUp * rs * (st.front === 0 ? -1 : 1);
    // (and a little more at each down, the chest giving with the landing, late)
    const give = s.give.step(-0.03 * gs * clamp01((v - 2) / 2) * Math.max(0, -Math.cos(TAU * (2 * s.phi - 0.2))), 0.04, dt);
    const pitch = -lF - (0.015 * q.run + 0.05 * q.sprint) * gs - io.sPitch - lp * 0.25 + give;
    // The shoulders dip to the side of the foot that is down, a little after it lands.
    const dip2 = s.dipS.step(0.05 * gs * clamp01((v - 1) / 3) * (1 - q.leap) * Math.cos(TAU * (s.phi - 0.12)) * (1 - 2 * s.backW.x), 0.03, dt);
    // The arms hang from the torso: its bend carries the shoulders off the hips, so standing it
    // takes no more than 4 degrees to a side and a fifth of the stance's stoop, the head the rest.
    const sideB = Math.max(-0.07, Math.min(0.07, io.sRoll)) * (1 - gs) + lS;
    addRot(b.rot, J.Spine, sideB + dip2, -sYaw, pitch + 0.8 * io.sPitch);
    // The head: level, ahead of the torso onto the aim, taking back most of the stride's turn
    // and the lean, the idle's tilt and glances; the taunt has it otherwise.
    const tg = 1 - q.tp.body;
    const hy = Math.max(-1.2, Math.min(1.2, s.look.x - aimS)) * 0.6 - 0.65 * counter + io.hYaw * (st.front === 0 ? -1 : 1) * restUp * rs * tg;
    addRot(b.rot, J.Head, (-lS * 0.5 + io.hRoll) * tg, -hy, (-pitch * 0.4 - io.hPitch - 0.7 * io.sPitch) * tg + 0.04 * Math.sin(2 * TAU * s.phi) * gs);
  },
};
