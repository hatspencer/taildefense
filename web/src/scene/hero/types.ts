// The survivors' motion, as records: what the page knows of a survivor this frame (HeroInput),
// what a move asks for (Layer: goals for the body, feet, weapon and hands), how a weapon is held
// (WeaponRig, GripFrame) and what the solver made of it (SolvedPose). Build spec 2.2; frozen
// once the pipeline (F2) runs on it: a package that needs a change asks for it.
//
// Who owns what (build spec 3): F1 types, math, rig, ik, clip, the lab flags and the clip,
// fluid and math tests; F2 input, compose, hold, dangle, grips' registry, the hand adapter,
// heroes.ts and the stubs in moves/ and bench/; each package its own moves/ and bench/ file.
import type * as THREE from 'three/webgpu';
import type { Player } from '../../protocol';
import type { Leg, Limb } from './rig';

export type V3 = THREE.Vector3; export type Q = THREE.Quaternion;
export interface Frame { p: V3; q: Q }

// Spaces a goal may be written in. Root: the survivor's group (world axes, origin on the
// ground under the body). Aim: Root turned to the smoothed aim. Chest, Pelvis: those joints.
// World: the scene (planted feet, a weapon dropped on the ground).
export const enum Space { World, Root, Aim, Pelvis, Chest, HandR, HandL }

export const enum J { Pelvis, Spine, Chest, Head, ClavR, ClavL }   // FK joints moves may turn
export const enum Side { R = 0, L = 1 }

// Every view clock and edge, built once per frame by input.ts. Times in ms (performance clock).
export interface HeroInput {
  id: number; seed: number; arch: number; now: number; dt: number;   // dt in s, clamped to 1/20
  alive: boolean; downAt: number; upAt: number;
  pos: V3; vel: V3; acc: V3; speed: number;        // Root/World, filtered (verdict 16)
  dist: number; fresh: boolean;                    // ground covered this frame; a jump (respawn) starts afresh
  aim: number; aimRate: number;                    // rad, rad/s
  weapon: number; evo: number; tempered: boolean; dual: boolean;
  switchAt: number; prevWeapon: number; prevEvo: number;
  firing: boolean; firedAt: number; shotAt: number; shotN: number; burstN: number; // view shot clock
  reloading: boolean; reloadAt: number; reloadU: number; reloadLen: number; emptyReload: boolean; // emptyReload: begun on an empty magazine
  sprinting: boolean; winded: boolean; stamina: number; hpFrac: number;
  // hurt: the edge this frame; hurtDir: where the blow came from, a world angle as aim, NaN when
  // the page cannot tell; heavyHit: that blow was heavy (input.ts)
  hurt: boolean; hurtAt: number; hurtDir: number; heavyHit: boolean;
  stunned: boolean; held: boolean; airborne: boolean; flyAt: number; aboard: boolean;
  order: 0 | 1 | 2; channel: number;              // none, loot, revive
  taunting: boolean; tauntAt: number; tauntVariant: number; tauntCut: boolean;
  throwAt: number;
  swingAt: number; swingN: number; swingLen: number; // swingLen: the interval in ms, from rate x buff; 0 for a gun
  combo: number;                                   // which cut of the combo the swing at swingAt is
  art: number; artStart: number; artEnd: number; artWas: number;
}

export interface FingerPose {              // 0 open .. 1 closed; per finger thumb..pinky
  curl: [number, number, number, number, number];
  spread: number;                          // -1 together .. 1 spread
  thumb: 0 | 1 | 2;                        // wrap, along (on top), opposed (pinch)
}
export interface Section { hx: number; hy: number; r: number }   // rounded-box handle, weapon units
export interface GripFrame {
  p: V3; q: Q;          // palm centre on the surface; q: x = the axis the fingers close round
                        // (today's hand space: x toward the thumb and index), y palm to wrist
  fingers: FingerPose;  // computed once by HandRig.curlFor(section) unless authored
  section?: Section;
  slide?: [V3, V3];     // a rail the hand may move along (fore-end)
  elbow?: V3;           // preferred elbow direction, chest space, blended 50/50 with the rules
  roll?: number;        // how far the hand may roll about x toward the elbow, rad (free if unset)
  shape?: number;       // today's hand mesh for it (heroHands Grip, Wide, Cup...), F2's adapter
}
export type GripName = 'main' | 'support' | 'pump' | 'bolt' | 'magwell' | 'charge' | 'breech'
  | 'feed' | 'saya' | 'pommel' | 'mid';
export interface Capsule { a: V3; b: V3; r: number }
export interface WeaponRig {
  kind: number; evo: number;
  grips: Partial<Record<GripName, GripFrame>>;
  muzzle: V3; butt?: V3; tip?: V3;          // tip: a blade's point
  parts: Record<string, Frame>;             // moving or detachable parts: mag, bolt, pump, cover
  proxy: Capsule[];                         // at most 3, for the solver's forearm push only
  stow: { space: Space.Pelvis | Space.Chest; f: Frame };   // where it rides when not in hand
}

export interface WeaponGoal {
  space: Space; f: Frame;
  hands: [GripName | null, GripName | null]; // which grip each hand would hold (R, L)
  hide?: boolean;                             // mesh off (only while inside the stow frame)
}
export interface HandGoal {
  w: number;              // 1 on the grip named in WeaponGoal.hands, 0 at `free`
  free?: Frame;           // Chest space; required when w < 1
  fingers?: FingerPose;   // blended with the grip's by w
  prop?: number;          // prop held in this hand, -1 none
  // F2's port, today's hand: p the palm's target and a the axis it closes round (Chest, the
  // build scale applied), shape the mesh it takes off the weapon (heroHands Open, Cup...).
  p: V3; a: V3; shape: number;
}
// rot: each FK joint's turn relative to its parent as Euler angles in the joint's order
// (Pelvis XYZ to the body, Spine XYZ to the pelvis, Head XYZ to the spine), summed with the
// additives. pelvisP: the body's offset in Root; lean: the body's tilt as a scaled axis (x,
// z) about the ground; squash: the whole body's scale (the pop on standing up).
export interface BodyGoal { pelvisP: V3; rot: Partial<Record<J, V3>>; lean: V3; squash: number }
// A leg written as joint turns (the port: today's legs are FK, no planted-foot IK yet): thigh
// and shin Euler (x splay, z swing), the foot's pitch.
export interface LegFK { thigh: V3; shin: V3; foot: number }
export interface FootGoal { f?: Frame; planted: boolean; knee?: V3; fk?: LegFK }    // World
export interface GaitInfo { phase: number; speed: number; run: number; sprint: number;
  planted: [boolean, boolean]; stepAt: number; still: number }
export interface GaitRequest { stance: number; low: number; width: number; lunge: V3 }
export interface Additive {
  pelvisP?: V3; rot?: Partial<Record<J, V3>>;       // Euler angles in the joint's order, summed then clamped
  weapon?: { p: V3; r: V3 }; weapon2?: { p: V3; r: V3 };   // in the weapon goal's space
  look?: { yaw: number; pitch: number; w: number }; // head, the strongest w wins
}
export type MoveEvent = { kind: 'drop'; prop: number; f: Frame; v: V3 } | { kind: 'flash'; which: 0 | 1 }
  | { kind: 'step'; side: Side } | { kind: 'pump'; amount: number };
// One frame's goals. F2 runs every active move, lowest prio first, on one shared Layer, so a
// move may blend what a lower one wrote (today's weighted blends, ported exactly); compose
// records which move owns each channel and inertializes a change of owner.
export interface Layer {
  body: BodyGoal; feet: [FootGoal, FootGoal];
  weapon: WeaponGoal; weapon2: WeaponGoal;    // design space (the build scale not yet applied)
  hand: [HandGoal, HandGoal];
  add: Additive; gait?: GaitInfo; req?: Partial<GaitRequest>; events: MoveEvent[];
  root: { lift: number; q: Q };                // Root raised off the ground and tumbled (a leap, a throw)
  prop: number;                                // what the off hand carries (heroHands PROP_*), -1 none
  show: { weapon: boolean; flash: boolean; spin: number };   // spin: the barrels' turn this frame
}
export const enum Ch { Body = 1, Feet = 2, Weapon = 4, Weapon2 = 8, HandR = 16, HandL = 32 }
export interface MoveCtx { in: HeroInput; rig: RigInfo; weapon: WeaponRig; weapon2?: WeaponRig;
  gait: GaitInfo; req: GaitRequest;            // last frame's, published by LOCO / merged requests
  cur: Readonly<SolvedPose>;                   // last frame's solved output, for paths that leave from it
  cue: Cues;                                   // this frame's shared clocks, written in prepare
  h: HeroParts; cam: Q }                       // the scene graph (read only in moves) and the camera's turn
// A move runs in up to four phases each frame, every move's phase before the next phase:
// prepare (its clocks and eased weights, into cue), update (the body's and feet's goals, prio
// order), weapon (the weapons' goals, once the body is written) and hands (the hands' targets
// once the weapon is seated). The orders are in moves/index.ts.
export interface Move<S> {
  id: string; prio: number; channels: number;  // Ch bits it may own
  init(c: MoveCtx): S;
  active(s: S, c: MoveCtx): boolean;           // owns its channels this frame (highest prio wins)
  prepare?(s: S, c: MoveCtx): void;            // every frame, active or not: clocks, edges, eases
  update(s: S, c: MoveCtx, out: Layer): void;  // runs every frame while active; additive parts too
  weapon?(s: S, c: MoveCtx, out: Layer): void; // while active, after compose wrote the body
  hands?(s: S, c: MoveCtx, out: Layer): void;  // after hold.seat put the hands on the weapon
  halfLife?: number;                           // inertialization half-life when it takes a channel, s
}
// The scene graph of one survivor that the pipeline writes (heroes.ts Hero extends it).
export interface HeroParts {
  group: THREE.Group; body: THREE.Group; hips: THREE.Group; torso: THREE.Group; chest: THREE.Group;
  head: THREE.Group; tail: THREE.Group | null; pack: THREE.Group;
  legL: Leg; legR: Leg; armL: Limb; armR: Limb; hand: THREE.Group[];
  gun: THREE.Group; gun2: THREE.Group; saya: THREE.Group[]; flash: THREE.Object3D;
  S: V3; info: RigInfo; dsh: V3[];             // dsh: the shoulders unscaled (R, L)
  weapon: number; evo: number; dual: boolean; seed: number; color: number; ht: number;
}
// The taunt's phase this frame (moves/taunt.ts), read by the moves it bends.
export interface TauntPhase { e: number; carry: number; hand: number; stow: number; body: number; rise: number; antic: number; thrust: number; pump: number; shake: number; twist: number; hipsTw: number; pitch: number; roll: number; chin: number }
// The port's blackboard (F2): today's motion reads one another's clocks and weights, so each
// move's prepare publishes its own here and the others read them in update and hands. Owner in
// brackets; packages replace these with goals of their own and drop what they no longer read.
export interface Cues {
  // [LOCO] walk 0..1, run, still (standing), the stride's phase, sprint, leap (a dash), kneel
  // (search or revive), the legs' heading, step length and swing, the body's bob, the idle life.
  walk: number; run: number; still: number; ph: number; sprint: number; leap: number; kneel: number;
  legYaw: number; dirSign: number; amp: number; bob: number; breath: number; shift: number; glance: number;
  regrip: number; aimS: number;               // aimS: the torso's spring on the aim
  // [REACT] down 0..1, buckling as it falls, flailing (held, thrown), arms wide, the flinch, the pop.
  down: number; buckle: number; flail: number; wide: number; flinch: number; pop: number; popY: number;
  // [GUNS] gun up (ready), its smoothstep less the taunt, ready for the torso, kick, second gun's turn.
  ready: number; readyS: number; rd: number; rest: number; blade: number; kick: number; shoulderKick: number;
  alt: boolean; shotAt: number; firedAt: number;
  // [RELOAD] how far in (eased), the reload's u, the shove.
  reload: number; rlu: number; jolt: number;
  // [TAUNT] phase, eased weight; [TAUNT throw] 0..1 through it, on, the chest's turn.
  tp: TauntPhase; taunt: number; thr: number; throwing: boolean; throwTw: number;
  // [KATANA GREAT CROWBAR] the legendary's moves (null otherwise), the cut's u, an art's after
  // and u, the arts, the crowbar's Home Run, stance and how low, lunge, hop, the blade landing.
  leg: unknown; su: number; after: number; artU: number; sky: boolean; drawing: boolean; raised: boolean;
  chop: boolean; hr: number; hs: number; stance: number; stanceWant: number; low: number; lunge: number; hop: number; land: number;
  heave: number; bow: number; tw: number; twH: number; coil: number; onSaya: number; free: number; lift: number;
  sheath: number[]; sayaQ: Q; mouth: V3; sax: V3;   // the sheathed blade's pose and the scabbard's mouth
}
// The rig's measures, in the survivor's group's units (metres of the figure as built, before
// GROUP), the build scale baked in. shoulder and hip: the pivots in the torso's and the hips'
// space (R, L). ankleH: the ankle above the sole. F1 adds clav (the clavicles' pivots, torso
// space, R, L), waist (the waist above the ground), chestY (the chest joint above the waist) and footLen (heel to toe).
export interface RigInfo { shoulder: [V3, V3]; hip: [V3, V3]; upper: number; fore: number;
  thigh: number; shin: number; ankleH: number; hasChest: boolean; height: number; width: number;
  clav: [V3, V3]; waist: number; chestY: number; footLen: number }
export interface SolvedPose {                  // world space, read by tests and the next frame
  joints: Record<string, Frame>; hand: [Frame, Frame]; weapon: Frame; weapon2?: Frame;
  grip: [number, number]; fingers: [FingerPose, FingerPose] }

export interface HandRig {                     // HANDS implements; F2 ships an adapter
  object: THREE.Object3D;                      // hung on the wrist
  setPose(f: FingerPose, prop: number): void;
  curlFor(s: Section): FingerPose;             // fingertips within 1 mm of the surface
  palmToWrist(f: FingerPose): V3;              // palm centre to wrist, hand space
  samples(out: Float32Array): number;          // world points on the hand for clip tests
}
export interface Dangle {
  parent: 'chest' | 'pelvis' | 'head' | 'thighL' | 'thighR';
  pivot: [number, number, number]; parts: unknown[];   // Part[] from util.ts
  kind: 'swing' | 'bounce'; f: number; z: number; limit: number;   // Hz, damping, cone rad or m
  gravity: number;
}

// A bench scene (build spec 2.6): a script of a Player's fields over time, run the same by the
// lab (#lab=hb&scene=NAME), clip.mts and fluid.mts. kit: the weapon in hand and what else is
// owned (protocol OWNED_* bits). set(p, t) writes the fields the host would send at t seconds;
// the runner resets the rest each frame (alive, connected, standing at x 10, y 10, aim 0).
// Tags: 'transition' runs at 30 and 144 Hz too, 'steady' checks frame-rate agreement,
// 'report' measures without failing (today's motion, and the port of it).
export type SceneTag = 'transition' | 'steady' | 'report';
export interface BenchKit { weapon: number; evo?: number; owned?: number; look?: number }
export interface BenchScene {
  name: string; pkg: string; secs: number; tags: SceneTag[]; kit: BenchKit;
  set(p: Player, t: number): void;
}
