// How each weapon is held and carried, and the poses a swing goes through.
import * as THREE from 'three/webgpu';
import { GREAT, KATANA, RIFLE } from '../protocol';
import { AWM_FORE, AWM_GRIP, AWM_HELD_MUZZLE } from './awm';
import { Cup, Grip, PROP_BELT, PROP_MAG, PROP_ROCKET, PROP_ROUNDS, PROP_SHELL, PROP_SMG, Wide } from './heroHands';
import { LAUNCHER_FORE, LAUNCHER_PALM, LONG_PALM, MINI_HANDLE, MINI_SPADE, PISTOL_PALM, PISTOL_RAKE, RIFLE_FORE, SHOTGUN_PUMP, SMG_FORE_PALM, SMG_PALM, SMG_RAKE } from './heroGuns';
import { K } from './heroKit';

// How each weapon is carried: where it sits in the torso's space (origin at the waist, +x the
// way the hero faces), where each hand holds it in its own, and where its muzzle is. A gun's
// own space has its bore along +x at y = 0; grip, fore and muzzle are given here in metres.
// Each hand closes round its point along an axis (ga, fa: unit, in the gun's space, towards
// the thumb's side) in a shape (gs, fs: heroHands.ts): the gun hand round the pistol grip or
// the stock's wrist, its index finger by the trigger, the other under the fore-end palm up,
// round a fore grip, or cupped over the gun hand.
type V3 = [number, number, number];
export interface Hold { at: V3; grip: V3; fore: V3; muzzle: number; ga: V3; fa: V3; gs: number; fs: number }
const unit = (v: V3): V3 => { const n = Math.hypot(...v); return v.map((x) => x / n) as V3; };
export const hold = (at: V3, grip: V3, fore: V3, muzzle: number, ga: V3, fa: V3, gs = Grip, fs = Wide): Hold =>
  ({ at, grip: grip.map((v) => v * K) as V3, fore: fore.map((v) => v * K) as V3, muzzle: muzzle * K, ga: unit(ga), fa: unit(fa), gs, fs });
// A pistol's and an SMG's grip as their models rake it, and the long guns' stock wrists held
// slanting through the fist, the index finger forward at the trigger.
const PISTOL_UP: V3 = [-Math.sin(PISTOL_RAKE), Math.cos(PISTOL_RAKE), 0], SMG_UP: V3 = [-Math.sin(SMG_RAKE), Math.cos(SMG_RAKE), 0];
const WRIST_UP: V3 = [Math.cos(1.0), Math.sin(1.0), 0], ALONG: V3 = [1, 0, 0], UPRIGHT: V3 = [0, 1, 0];
// Aimed, a long gun's bore is at the chest, the stock in the shoulder's pocket, not up at the
// face; the torso turns its off shoulder BLADE towards the aim so the off hand reaches the
// fore-end, and the hold is written as if it had not (see the gun's pose in update).
export const HOLDS: Hold[] = [
  // Pistol, both hands out, the off hand cupped over the gun hand's fingers.
  hold([0.4, 0.33, -0.05], [PISTOL_PALM[0], PISTOL_PALM[1], 0], [PISTOL_PALM[0] + 0.006, PISTOL_PALM[1] - 0.006, 0.016], 0.121, PISTOL_UP, PISTOL_UP, Grip, Cup),
  // Shotgun, shouldered: the wrist of the stock, the pump.
  hold([0.3, 0.34, -0.09], [LONG_PALM[0][0], LONG_PALM[0][1], 0], [SHOTGUN_PUMP[0], SHOTGUN_PUMP[1], 0], 0.66, WRIST_UP, ALONG),
  // SMG: its grip and its fore grip.
  hold([0.28, 0.3, -0.1], [SMG_PALM[0], SMG_PALM[1], 0], [SMG_FORE_PALM[0], SMG_FORE_PALM[1], 0], 0.31, SMG_UP, UPRIGHT, Grip, Grip),
  // Rifle: the wrist of the stock, the fore-end.
  hold([0.3, 0.34, -0.09], [LONG_PALM[1][0], LONG_PALM[1][1], 0], [RIFLE_FORE[0], RIFLE_FORE[1], 0], 0.76, WRIST_UP, ALONG),
  // Minigun, braced at the hip: the right spade grip, the carrying handle from above.
  hold([0.24, 0.12, -0.1], [MINI_SPADE[0], 0, -MINI_SPADE[1]], [MINI_HANDLE[0], MINI_HANDLE[1], 0], 0.78, UPRIGHT, [-1, 0, 0], Grip, Grip),
  // Launcher, on the shoulder: the pistol grip, the fore grip.
  hold([0.1, 0.45, -0.17], [LAUNCHER_PALM[0], LAUNCHER_PALM[1], 0], [LAUNCHER_FORE[0], LAUNCHER_FORE[1], 0], 0.74, [-Math.sin(0.15), Math.cos(0.15), 0], UPRIGHT),
  // Crowbar, both hands on the tape, thumbs towards the head, up at the shoulder.
  hold([0.16, 0.24, -0.17], [0.03, 0, 0], [-0.055, 0, 0], 0.6, ALONG, ALONG, Grip, Grip),
];
export const BLADE = [0, 0.55, 0.3, 0.55, 0.25, 0.4, 0];

// The legendaries are held two-handed, the off hand behind the grip on the hilt; their poses
// are set by the swing (legendPose), so at is only where a fresh one starts.
HOLDS[KATANA] = { at: [0.28, 0.12, 0.0], grip: [0, 0, 0], fore: [-0.26, 0, 0], muzzle: 1.25, ga: ALONG, fa: ALONG, gs: Grip, fs: Grip };
HOLDS[GREAT] = { at: [0.22, 0.33, -0.2], grip: [0, 0, 0], fore: [-0.135, 0, 0], muzzle: 1.3, ga: ALONG, fa: ALONG, gs: Wide, fs: Wide };

// The Rifle evolved into Anti-Materiel is the AWM, shouldered as the rifle is, the off hand
// under its longer fore-end, a wide one the hand cups. In the hero's units.
export const AWM_HOLD: Hold = { at: [0.3, 0.34, -0.09], grip: [AWM_GRIP[0], AWM_GRIP[1], 0], fore: [AWM_FORE[0], AWM_FORE[1], 0], muzzle: AWM_HELD_MUZZLE, ga: unit([-Math.sin(0.35), Math.cos(0.35), 0]), fa: ALONG, gs: Grip, fs: Cup };
export const isAwm = (w: number, evo: number): boolean => w === RIFLE && evo === 1;
export const holdOf = (w: number, evo: number): Hold => (isAwm(w, evo) ? AWM_HOLD : HOLDS[w] ?? HOLDS[0]);
// Where an evolution's muzzle is when its model runs past the plain gun's, by weapon * 4 +
// branch, metres: the Hand Cannon, Sixth Bullet, Armour Piercing, Frenzy, Battle Rifle, Tank
// Buster (the flash past the warhead).
const EVO_MUZZLE: Record<number, number> = { 1: 0.36, 2: 0.175, 9: 0.45, 10: 0.355, 14: 0.775, 22: 1.07 };
export const muzzleOf = (w: number, evo: number): number => (w <= 5 && EVO_MUZZLE[w * 4 + (evo & 3)] !== undefined ? EVO_MUZZLE[w * 4 + (evo & 3)] * K : holdOf(w, evo).muzzle);

// How each weapon is carried at rest, as the picture's people stand: a long gun across the body
// at the hips in both hands, its muzzle low and out to the off side; the SMG and the launcher
// low in front; the minigun sagging at the hip; a pistol or the crowbar hanging in the gun hand
// at the side, the other hand free. Given as where the gun hand is (torso space, the torso's
// units) and the gun's roll, heading and pitch; free when the off hand hangs.
export interface Carry { at: THREE.Vector3; q: THREE.Quaternion; free: boolean }
export const carry = (hd: Hold, hand: [number, number, number], rot: [number, number, number], free = false): Carry => {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot));
  return { at: new THREE.Vector3(...hand).sub(new THREE.Vector3(...hd.grip).applyQuaternion(q)), q, free };
};
export const CARRY: Carry[] = [
  carry(HOLDS[0], [0.22, -0.04, -0.2], [0.15, 0.1, -0.3], true),
  carry(HOLDS[1], [0.08, 0.12, -0.12], [0, -0.62, -0.3]),
  carry(HOLDS[2], [0.15, 0.06, -0.08], [0, -0.55, -0.45]),
  carry(HOLDS[3], [0.08, 0.06, -0.14], [-0.15, -0.7, -0.38]),
  carry(HOLDS[4], [0.06, 0.08, -0.14], [0, -0.15, -0.14]),
  carry(HOLDS[5], [0.1, 0.03, -0.14], [0, -0.8, -0.15]),
  carry(HOLDS[6], [0.09, -0.02, -0.22], [0, 0.2, -0.7], true),
];
export const AWM_CARRY = carry(AWM_HOLD, [0.08, 0.06, -0.14], [-0.15, -0.7, -0.38]);
// The second pistol, hanging in the other hand; a pair of SMGs hangs one in each hand as the
// pistols do.
export const CARRY2 = carry(HOLDS[0], [0.22, -0.04, 0.2], [-0.15, -0.1, -0.3], true);
export const SMG_CARRY = carry(HOLDS[2], [0.09, -0.02, -0.22], [0.1, 0.15, -1.2], true);
export const SMG_CARRY2 = carry(HOLDS[2], [0.09, -0.02, 0.22], [-0.1, -0.15, -1.2], true);
export const carryOf = (w: number, evo: number, dual = false): Carry =>
  (dual && w === 2 ? SMG_CARRY : isAwm(w, evo) ? AWM_CARRY : CARRY[w] ?? CARRY[0]);
// How much faster than the gun's own each evolution fires (gunevo.go), by weapon * 4 + branch,
// for the kick and flash a shot gives: the Hand Cannon, Street Sweeper, Anti-Materiel and Battle
// Rifle.
export const EVO_RATE: Record<number, number> = { 1: 0.5, 6: 1.6, 13: 0.6, 14: 2.2 };

// A blade's pose in the torso's space: where its grip is, and its roll, heading (positive
// towards the right) and pitch (positive up), radians.
export type Pose = [number, number, number, number, number, number];
export const P = (x: number, y: number, z: number, rx: number, ry: number, rz: number): Pose => [x, y, z, rx, ry, rz];
export const lerpPose = (o: Pose, a: Pose, b: Pose, u: number): Pose => { for (let i = 0; i < 6; i++) o[i] = a[i] + (b[i] - a[i]) * u; return o; };
export const copyPose = (o: Pose, a: Pose): Pose => { for (let i = 0; i < 6; i++) o[i] = a[i]; return o; };
export const easePose = (o: Pose, g: Pose, k: number, dt: number): void => { const m = Math.min(1, dt * k); for (let i = 0; i < 6; i++) o[i] += (g[i] - o[i]) * m; };
export const mirror = (o: Pose, a: Pose): Pose => { o[0] = a[0]; o[1] = a[1]; o[2] = -a[2]; o[3] = -a[3]; o[4] = -a[4]; o[5] = a[5]; return o; };

// A blade's path through three poses (a then b at u = 0.5 then c), straight between them; the
// headings sweep, so a cut traces an arc round the body.
export const pathPose = (o: Pose, a: Pose, b: Pose, c: Pose, u: number): Pose => (u < 0.5 ? lerpPose(o, a, b, u * 2) : lerpPose(o, b, c, u * 2 - 1));
export const smooth = (u: number): number => { const x = Math.min(1, Math.max(0, u)); return x * x * (3 - 2 * x); };

// One cut of a combo: the chamber it is wound into, where the blade is as it passes the target
// and where the follow-through ends; the torso's twist wound and unwound (positive turns the
// chest to the right), and how far the survivor bends into it.
export interface Cut { wind: Pose; hit: Pose; end: Pose; tw: [number, number]; bow: number }
// The legendaries' moves, after the soulslikes' long blades: a ready stance, the run, and a
// three-cut combo, each cut wound into its chamber while the survivor keeps attacking, the hips
// turning first, the chest after them and the blade last and fast, then on through the
// follow-through, which is the next cut's chamber. strike: the part of a cut's time from the
// chamber to the follow-through's end; stick: until the blade leaves it; back: how fast it
// is hauled to the next chamber. twist: the torso's at rest and in the run. whip: how much
// longer the blade hangs back off the chamber before it goes; heavy: how much the body sinks
// as the blade lands and heaves to haul it back.
export interface Moves { idle: Pose; run: Pose; cuts: Cut[]; dur: number[]; lunge: number[]; strike: number; stick: number; back: number; twist: [number, number]; whip: number; heavy: number }
const cut = (wind: Pose, hit: Pose, end: Pose, tw: [number, number], bow = 0): Cut => ({ wind, hit, end, tw, bow });
const R90 = Math.PI / 2;
export const MOVES: Record<number, Moves> = {
  // The katana, a long blade held two-handed: low on the right with its point trailing behind,
  // and run with it trailed back in the right hand. A flat cut right to left, round the whole
  // front; a rising backhand from low on the left up over the right shoulder; an overhead
  // cleave stepping in, the point stopping short of the ground.
  [KATANA]: {
    idle: P(0.36, 0.16, -0.04, -1.2, -0.55, -0.05), run: P(0.06, 0.02, -0.24, 0, 2.85, -1.02),
    cuts: [
      cut(P(0.08, 0.24, -0.28, -R90, 2.4, 0.15), P(0.4, 0.22, -0.05, -R90, 0.2, 0), P(0.24, 0.22, 0.2, -R90, -2.0, -0.1), [0.5, -0.55], 0.1),
      cut(P(0.15, 0.06, 0.12, 1.9, -2.2, -0.4), P(0.38, 0.25, -0.02, 1.9, 0, 0.35), P(0.15, 0.5, -0.26, 1.9, 1.9, 0.6), [-0.5, 0.45], -0.05),
      cut(P(0.0, 0.62, -0.05, 0, 0, 2.3), P(0.4, 0.35, 0, 0, 0, 0.3), P(0.36, 0.05, -0.1, 0, 0.1, -0.5), [0.1, -0.1], 0.35),
    ],
    dur: [330, 330, 420], lunge: [0.14, 0.12, 0.32], strike: 0.42, stick: 0.55, back: 9, twist: [0.25, 0.1], whip: 1, heavy: 0.25,
  },
  // The greatsword, a slab of iron: rested on the right shoulder, dragged behind at a run. Each
  // cut is slow to leave the chamber and lands with the body sinking under it, sticks where
  // it hits, and is heaved back up: a chop off the shoulder down into the ground on the left; a
  // flat sweep through the whole front, left to right; the follow-through, a hop and the blade
  // brought down two-handed into the ground ahead.
  [GREAT]: {
    idle: P(0.22, 0.33, -0.2, 1.57, 2.91, 0.5), run: P(-0.1, 0.2, -0.3, 0, -0.2, -2.75),
    cuts: [
      cut(P(0.0, 0.82, -0.2, 0, 0.6, 2.1), P(0.38, 0.5, -0.05, 0, 0.15, 0.4), P(0.34, 0.02, 0.12, 0, -0.55, -0.75), [0.45, -0.35], 0.3),
      cut(P(0.1, 0.2, 0.28, R90, -2.0, 0.05), P(0.42, 0.3, 0, R90, 0, 0.05), P(0.14, 0.3, -0.36, R90, 2.0, 0.1), [-0.55, 0.55], 0.1),
      cut(P(-0.08, 0.82, -0.05, 0, 0, 1.9), P(0.4, 0.6, 0, 0, 0, 0.5), P(0.42, -0.05, 0, 0, 0, -1.15), [0, 0], 0.4),
    ],
    dur: [700, 700, 900], lunge: [0.22, 0.15, 0.4], strike: 0.28, stick: 0.62, back: 4, twist: [0, 0], whip: 1.7, heavy: 1,
  },
};
// Flash Draw, an iaido draw: crouched with the right hand on the hilt and the blade in its
// scabbard (the scabbard's own pose, so it is not written here); the draw out across the front
// to the right, one-handed (NUKI as it passes the front); held there still (ZANSHIN); the
// blood flicked off with a snap of the wrist (CHIBURI); then both hands back on it.
export const NUKI = P(0.38, 0.14, -0.05, R90, -0.1, 0.02), ZANSHIN = P(0.28, 0.24, -0.32, R90, 1.35, -0.12), CHIBURI = P(0.3, 0.08, -0.28, R90 + 0.4, 0.9, -0.4);
// The scabbard at the left hip, in the hips' space (feet at y = 0): the blade's own pose when
// sheathed, edge up, the mouth just ahead of the hip and the rest running back, out and down.
export const SAYA = P(0.2, 0.88, 0.14, Math.PI, -3.17, -0.51);
// Skyfall: overhead through the leap, then driven into the ground where it lands.
export const SKY = P(-0.08, 1, 0, 0, 0, 1.75), SLAM = P(0.62, -0.18, 0, 0, 0, -1.2);
// Worldsplitter: the blade snapped up overhead in both hands, then hauled back further, past
// upright, as the survivor sinks and leans away from the cut; then one chop all the way down
// into the ground in front, held there while the fissure opens.
export const RAISE = P(-0.06, 1.05, 0, 0, 0, 1.55), RAISED = P(-0.2, 1.12, 0, 0, 0, 2.15), CHOP = P(0.7, -0.26, 0, 0, 0, -1.3);
export const T1: Pose = P(0, 0, 0, 0, 0, 0), T2: Pose = P(0, 0, 0, 0, 0, 0);

// Milliseconds of Home Run's swing, from the wind-up's end to the bar back at rest. At u of it,
// homeSnap is how far from wound back to swung through (snapped round in three frames, then
// held), and homeBack how far from swung through back to rest.
export const HOME_SWING = 600;
export const homeSnap = (u: number): number => u < 0.14 ? Math.ceil(u / 0.14 * 3) / 3 : 1;
export const homeBack = (u: number): number => u < 0.5 ? 0 : (u - 0.5) / 0.5;
// The bar wound back over the shoulder, swung through flat, and at rest: position, rotation.
export const HOME_WOUND = [-0.24, 0.14, -0.16, -0.6, 1.1, 2.3], HOME_THROUGH = [0.26, 0.02, 0.26, 0, -1.5, 0.1], HOME_REST = [0, 0, 0, -0.35, 0, 1.05];

// A reload as its own action, by weapon: where the off hand goes through it (and the gun hand,
// for the rifle's bolt), as keys [u, space, x, y, z] at u of the reload's time. Space 0 is the
// gun's own, in metres; 1 the torso's, in its units; 2 the hand's hold on the gun, 3 the grip.
// tilt: the gun canted for it, roll, heading and pitch; jolt: the moments a magazine seats or a
// slide, bolt or pump is worked, which shove the gun.
export type Key = [number, number, number, number, number];
// prop: what the off hand carries (heroHands.ts PROP_*), and from when to when, as it fetches a
// magazine, a shell, rounds, a belt or a rocket and puts it in.
export interface Reload { off: Key[]; gun: Key[] | null; tilt: [number, number, number]; jolt: number[]; prop: number; carry: [number, number][] }
// The pouch on the belt's left front that fresh magazines and rounds come from.
const BELT = [0.05, -0.02, 0.2];
const belt = (u: number): Key => [u, 1, BELT[0], BELT[1], BELT[2]];
const on = (u: number): Key => [u, 2, 0, 0, 0];
export const RELOADS: Reload[] = [
  // Pistol: the magazine dropped, a fresh one from the belt slapped home, the slide racked.
  { off: [on(0), [0.12, 0, -0.03, -0.15, 0.03], belt(0.36), [0.58, 0, -0.03, -0.15, 0.02], [0.64, 0, -0.022, -0.1, 0.02], [0.76, 0, 0.02, 0.03, 0.035], [0.86, 0, -0.07, 0.03, 0.035], on(1)],
    gun: null, tilt: [0.6, 0.15, 0.25], jolt: [0.64, 0.86], prop: PROP_MAG, carry: [[0.33, 0.64]] },
  // Shotgun: rolled over, four shells thumbed one by one into the port under it, then the pump.
  { off: [on(0), belt(0.1), [0.19, 0, 0.09, -0.07, 0.03], belt(0.28), [0.37, 0, 0.09, -0.07, 0.03], belt(0.46), [0.55, 0, 0.09, -0.07, 0.03], belt(0.64), [0.73, 0, 0.09, -0.07, 0.03], on(0.82), [0.9, 0, 0.3, -0.04, 0.03], on(1)],
    gun: null, tilt: [1.1, 0, 0.1], jolt: [0.19, 0.37, 0.55, 0.73, 0.9], prop: PROP_SHELL, carry: [[0.08, 0.19], [0.26, 0.37], [0.44, 0.55], [0.62, 0.73]] },
  // SMG: the curved magazine pulled, a fresh one rocked in, the cocking handle snapped back.
  { off: [on(0), [0.1, 0, 0.08, -0.16, 0.03], [0.2, 0, 0.1, -0.28, 0.05], belt(0.42), [0.6, 0, 0.1, -0.24, 0.03], [0.68, 0, 0.08, -0.15, 0.03], [0.8, 0, 0.02, 0.05, 0.04], [0.88, 0, -0.07, 0.05, 0.04], on(1)],
    gun: null, tilt: [0.7, 0.1, 0.2], jolt: [0.68, 0.88], prop: PROP_SMG, carry: [[0.1, 0.3], [0.4, 0.68]] },
  // Rifle: the bolt up and back in the gun hand, three rounds pressed in from the belt, the bolt
  // run home.
  { off: [on(0), on(0.2), belt(0.3), [0.4, 0, -0.02, 0.05, 0.0], belt(0.5), [0.6, 0, -0.02, 0.05, 0.0], belt(0.7), [0.78, 0, -0.02, 0.05, 0.0], on(0.9), on(1)],
    gun: [[0, 3, 0, 0, 0], [0.08, 0, -0.03, 0.01, -0.06], [0.16, 0, -0.11, 0.02, -0.06], [0.82, 0, -0.11, 0.02, -0.06], [0.9, 0, -0.03, 0.01, -0.06], [1, 3, 0, 0, 0]],
    tilt: [0.45, 0.1, 0.15], jolt: [0.16, 0.4, 0.6, 0.78, 0.9], prop: PROP_ROUNDS, carry: [[0.28, 0.4], [0.48, 0.6], [0.68, 0.78]] },
  // Minigun: the ammunition box unlatched and dropped, a full one heaved up and seated, the feed
  // cover slapped shut.
  { off: [on(0), [0.12, 0, -0.04, -0.2, 0.18], [0.3, 0, -0.06, -0.34, 0.2], [0.5, 1, -0.06, -0.12, 0.26], [0.7, 0, -0.04, -0.22, 0.18], [0.78, 0, -0.04, -0.15, 0.16], [0.88, 0, 0.0, 0.06, 0.08], on(1)],
    gun: null, tilt: [0.25, 0, 0.12], jolt: [0.78, 0.88], prop: PROP_BELT, carry: [[0.46, 0.78]] },
  // Launcher: off the shoulder, a round fetched from behind and pushed into the tube's breech,
  // the breech slapped.
  { off: [on(0), [0.15, 1, -0.02, 0.15, 0.24], [0.32, 1, -0.16, 0.22, 0.22], [0.52, 0, -0.5, -0.02, 0.05], [0.68, 0, -0.31, 0, 0.03], [0.78, 0, -0.3, 0.07, 0.02], on(1)],
    gun: null, tilt: [0.2, 0.25, -0.35], jolt: [0.68, 0.78], prop: PROP_ROCKET, carry: [[0.3, 0.68]] },
];
