// The survivors' hands as drawn (build spec 3.10, HandRig): each one skinned mesh on the wrist, a
// bone a piece (heroHands BONES: the wrist's band, the palm, the thumb's three, each finger's
// three), every corner on one bone at weight 1 but the cuff's and the ball of the thumb's,
// shared between two, so a hand is one draw call however its fingers bend. A finger pose (FingerPose: a curl a finger) or a shape (heroHands Grip, Wide,
// Cup...) sets the bones; the fingers ease to it.
//
// The pieces are the ones rig.ts builds for the open shape (heroHands handParts, same order
// every hand), skinned to the bones posed open. In Node (the tests) nothing skins: the pose is
// baked into the mesh's corners each time it changes, so clip.ts reads the hand as it would be
// drawn.
import * as THREE from 'three/webgpu';
import {
  BONES, Ball, type Blend, FORE_B, Cup, Finger, Grip, HAND_S, type Held, Open, PARENT, POSE, Wide, boneLocal, closeOn, curlPose, fist, handMatrices,
  handPieces, handReach, matrices, shapePose, unscaled,
} from '../heroHands';
import { K } from '../heroKit';
import type { FingerPose, HandRig, Section, V3 } from './types';

// A finger pose that is a solved pose (curlFor, the presets): its joints exactly, and the
// way from what it closes round to the wrist (hand space, metres, the hand built at 1). Others are read by curl.
// Kept on the pose itself under a global symbol, so a pose made in another bundle (the tests'
// bench) still carries them.
const SOLVED_KEY = Symbol.for('td.hands.solved');
type Solved = { p: Float32Array; w: number };
const SOLVED = {
  get: (f: FingerPose): Solved | undefined => (f as unknown as Record<symbol, Solved>)[SOLVED_KEY],
  set: (f: FingerPose, v: Solved) => { Object.defineProperty(f, SOLVED_KEY, { value: v }); },
};
// A finger pose for joint angles p: each finger's curl the share of its joints' range it bends.
function asFingers(p: Float32Array, thumb: 0 | 1 | 2, spread: number, w: number): FingerPose {
  const c = (f: number) => Math.max(0, Math.min(1, (p[7 + 3 * f] + p[8 + 3 * f] + p[9 + 3 * f]) / (1.45 + 1.72 + 1.0)));
  const f: FingerPose = { curl: [Math.max(0, Math.min(1, (p[5] + p[6]) / 1.3)), c(0), c(1), c(2), c(3)], spread, thumb };
  SOLVED.set(f, { p, w });
  return f;
}

// curlFor (build spec 3.10): the pose that closes a hand round a handle whose section is s (the
// hero's units, a rounded box across the grip frame: hy along its y, towards the wrist; hx along
// its z, the palm's normal; r its corners' radius): the palm seated on it, each finger closed
// joint by joint until its pieces are within half a millimetre of the surface, the thumb round
// over the fingers. trigger: the index finger closes no further than half (a gun's trigger).
export function curlFor(s: Section, trigger = false): FingerPose {
  const h: Held = unscaled({ hy: s.hy / K, hz: s.hx / K, r: Math.min(s.r, s.hx, s.hy) / K });
  const { p, w } = closeOn(h, 0, trigger ? 0.5 : 1);
  return asFingers(p, 0, 0, w);
}
// The presets (build spec 3.10): open and relaxed; grip (round a pistol's grip, the index a
// little forward); cradle (a fore-end on the flat palm, the fingers together); pinch (thumb to
// the first two, a bolt); cup (over the other fist); ball (a grenade); point; beckon (the index
// hooked); fist; finger (the taunt's).
const fromShape = (k: number, thumb: 0 | 1 | 2, spread = 0): FingerPose => asFingers(shapePose(k), thumb, spread, handReach(k) / (K * HAND_S));
function posed(curl: number[], spread: number, thumb: 0 | 1 | 2, tweak?: (p: Float32Array) => void): FingerPose {
  const p = curlPose(curl, spread, thumb);
  tweak?.(p);
  return asFingers(p, thumb, spread, 0.055);
}
export const PRESETS = {
  open: fromShape(Open, 1, 0.25),
  grip: fromShape(Grip, 0),
  // The palm flat under a fore-end, the fingers together and barely bent, the thumb along it.
  cradle: posed([0.3, 0.1, 0.1, 0.12, 0.14], 0, 1),
  // The thumb to the index's tip, the other three closed: a bolt's handle, a pin.
  pinch: posed([0.8, 0.5, 0.95, 1, 1], 0, 2, (p) => { p[7] = 0.75; p[8] = 0.75; p[9] = 0.35; }),
  // Round the other fist: the fingers together and curled well over, the thumb in.
  // A shallow scoop: the fingers together and barely bent, the thumb alongside (held out for
  // something poured in). Today's off hand over the other fist keeps its solved cup (SHAPES[Cup]).
  cup: posed([0.2, 0.3, 0.28, 0.3, 0.34], 0, 1),
  ball: fromShape(Ball, 2, 1.8),
  // The index out, the thumb over the closed three: one digit stands up, not two.
  point: asFingers(fist(0), 0, 0, 0.06),
  beckon: asFingers((() => { const p = fist(0); p[7] = 0.1; p[8] = 1.05; p[9] = 0.75; return p; })(), 0, 0, 0.06),
  fist: asFingers(fist(), 0, 0, 0.06),
  finger: fromShape(Finger, 0),
};
export type PresetName = keyof typeof PRESETS;
// Today's shapes (hold.ts, moves) as presets.
export const SHAPES: FingerPose[] = [];
SHAPES[Grip] = PRESETS.grip; SHAPES[Wide] = fromShape(Wide, 0); SHAPES[Cup] = fromShape(Cup, 0, 0);
SHAPES[Open] = PRESETS.open; SHAPES[Finger] = PRESETS.finger; SHAPES[Ball] = PRESETS.ball;

// The hands bench (bench/hands.ts) shows a preset on the left hand, the one the taunt holds out, for the next few frames.
// Kept on the global object: the tests load the bench and the figures as separate bundles.
const BENCH = Symbol.for('td.hands.bench');
const bench: { pose: FingerPose | null; frames: number; wrist: [number, number] | null } = ((globalThis as Record<symbol, unknown>)[BENCH] ??= { pose: null, frames: 0, wrist: null }) as never;
// In the page it holds until the scene clears it: a lab held at &freeze steps no scene.
export function benchPose(f: FingerPose | null): void { bench.pose = f; bench.frames = f ? (BAKE ? 1 : Infinity) : 0; }
// With the bench's pose, the left wrist bent further by flex (towards the palm, radians) and
// radial (towards the thumb; negative, the little finger): the cuff's sweep.
export function benchWrist(flex: number, radial: number): void { bench.wrist = flex || radial ? [flex, radial] : null; }

// Node: no renderer, so the pose is baked into the corners (clip.ts reads them).
const BAKE = typeof document === 'undefined';
// How fast a hand's fingers follow a new pose: half-life, seconds.
const HALF = 0.035;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class ShapeHand implements HandRig {
  shape = Open;
  // The side (+1 left, -1 right): the arm it hangs on stands at +z or -z.
  readonly s: number;
  readonly mesh: THREE.Mesh;
  private bones: THREE.Bone[] = [];
  private cur = new Float32Array(POSE);
  private goal = new Float32Array(POSE);
  private scale = 1;
  private at = 0;
  private bind: THREE.Matrix4[] = [];
  private baked = new Map<string, THREE.BufferGeometry>();
  private pieces: number[] = [];
  // A piece over a joint: its two bones and each corner's weight on the second (heroHands
  // handPieces vb).
  private vb: (Blend | null)[] = [];
  private bindGeo: THREE.BufferGeometry;
  private M = matrices();
  private bent = new THREE.Quaternion(0, 0, 0, 0);

  constructor(public object: THREE.Object3D, meshes: (THREE.Mesh | null)[]) {
    this.s = (object.parent?.parent?.position.z ?? 1) >= 0 ? 1 : -1;
    const open = meshes[Open]!;
    for (const m of meshes) if (m) m.visible = false;
    // Which bone each piece of the open hand is on (the same list every hand: the colours do
    // not change it).
    ({ bone: this.pieces, vb: this.vb } = handPieces(this.s, 0, undefined));
    this.bindGeo = open.geometry;
    this.cur.set(shapePose(Open)); this.goal.set(this.cur);
    this.bind = handMatrices(this.s, this.cur, matrices());
    if (BAKE) {
      this.mesh = new THREE.Mesh(open.geometry, open.material);
    } else {
      const geo = open.geometry.clone(), n = geo.getAttribute('position').count;
      const starts: ArrayLike<number> = open.geometry.userData.parts;
      const idx = new Uint16Array(n * 4), wt = new Float32Array(n * 4);
      for (let k = 0; k + 1 < starts.length; k++) {
        const v = this.vb[k];
        for (let i = starts[k]; i < starts[k + 1]; i++) {
          if (!v) { idx[i * 4] = this.pieces[k]; wt[i * 4] = 1; continue; }
          const w = v.w[i - starts[k]];
          idx[i * 4] = v.a; wt[i * 4] = 1 - w; idx[i * 4 + 1] = v.b; wt[i * 4 + 1] = w;
        }
      }
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
      geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wt, 4));
      const sm = new THREE.SkinnedMesh(geo, open.material);
      // Bones hang as the hand's pieces do (heroHands PARENT).
      for (let b = 0; b < BONES; b++) this.bones.push(new THREE.Bone());
      for (let b = 0; b < BONES; b++) (PARENT[b] < 0 ? sm : this.bones[PARENT[b]]).add(this.bones[b]);
      this.mesh = sm;
      this.poseBones();
      sm.bind(new THREE.Skeleton(this.bones));
    }
    this.mesh.castShadow = true;
    this.mesh.name = 'hand';
    object.add(this.mesh);
  }

  // Shows shape k (today's path, hold.ts): its preset, or the bench's on the left hand.
  show(k: number): void {
    this.shape = k;
    if (this.s > 0 && bench.frames > 0 && bench.pose) {
      bench.frames--; this.setPose(bench.pose, -1);
      // Bent once on what hold.ts set this frame, not again on a frame it did not set.
      if (bench.wrist && !this.object.quaternion.equals(this.bent)) {
        this.object.quaternion.multiply(QI.setFromEuler(EW.set(bench.wrist[0], 0, bench.wrist[1])));
        this.bent.copy(this.object.quaternion);
      }
      this.holdCuff(); return;
    }
    this.setPose(SHAPES[k] ?? SHAPES[Open], -1);
    this.holdCuff();
  }
  // The cuff's top on the forearm: its bone turned back by the wrist's bend (not its twist), so
  // the wrist bends inside the cuff and the forearm's end never pokes through it. The forearm
  // runs up +y of its own space, as the hand's palm-to-wrist does.
  private holdCuff(): void {
    if (BAKE) return;
    const b = this.bones[FORE_B];
    QF.setFromUnitVectors(UP, VF.set(0, 1, 0).applyQuaternion(QI.copy(this.object.quaternion).invert()));
    if (b.quaternion.angleTo(QF) < 1e-4) return;
    b.quaternion.copy(QF);
    b.updateMatrixWorld(true);
  }
  setPose(f: FingerPose, _prop: number): void {
    const solved = SOLVED.get(f);
    if (solved) this.goal.set(solved.p); else curlPose(f.curl, f.spread, f.thumb, this.goal);
    // The taunt's finger drawn larger than life, so it reads from the camera.
    const sc = f === SHAPES[Finger] ? Math.max(1, 1.4 / HAND_S) : 1;
    const t = now(), dt = Math.min(0.05, Math.max(0, (t - this.at) / 1000));
    this.at = t;
    const u = BAKE ? 1 : 1 - Math.pow(0.5, dt / HALF);
    let moved = sc !== this.scale;
    for (let i = 0; i < POSE; i++) {
      const d = this.goal[i] - this.cur[i];
      if (Math.abs(d) < 1e-4) { if (d !== 0) { this.cur[i] = this.goal[i]; moved = true; } continue; }
      this.cur[i] += d * u; moved = true;
    }
    if (!moved) return;
    this.scale = sc;
    this.mesh.scale.setScalar(sc);
    if (BAKE) this.bake(); else this.poseBones();
  }
  curlFor(s: Section): FingerPose { return curlFor(s); }
  // From the middle of what the hand closes round to the wrist (hand space, the hero's units).
  palmToWrist(f: FingerPose): V3 {
    const solved = SOLVED.get(f);
    const w = solved ? solved.w : 0.055 + 0.015 * Math.max(0, Math.min(1, (f.curl[1] + f.curl[2] + f.curl[3] + f.curl[4]) / 4));
    return new THREE.Vector3(0, w * K * HAND_S, 0);
  }
  // The hand's corners as drawn, in the world, into out (x, y, z each): how many.
  samples(out: Float32Array): number {
    const g = this.posedGeometry(), pos = g.getAttribute('position') as THREE.BufferAttribute;
    this.mesh.updateWorldMatrix(true, false);
    const n = Math.min(pos.count, Math.floor(out.length / 3));
    for (let i = 0; i < n; i++) {
      TV.fromBufferAttribute(pos, i).applyMatrix4(this.mesh.matrixWorld);
      out[i * 3] = TV.x; out[i * 3 + 1] = TV.y; out[i * 3 + 2] = TV.z;
    }
    return n;
  }

  private poseBones(): void {
    for (let b = 0; b < BONES; b++) boneLocalInto(b, this.s, this.cur, this.bones[b]);
    this.mesh.updateMatrixWorld(true);
  }
  // The open hand's corners moved to the current pose (Node; and samples).
  private posedGeometry(): THREE.BufferGeometry {
    const key = Array.from(this.cur, (v) => Math.round(v * 200)).join(',');
    let g = this.baked.get(key);
    if (g) return g;
    const src = this.bindGeo, pos = src.getAttribute('position') as THREE.BufferAttribute, starts: ArrayLike<number> = src.userData.parts;
    handMatrices(this.s, this.cur, this.M);
    const out = new Float32Array(pos.count * 3);
    // The pieces were built in metres times K and HAND_S; the matrices are in metres.
    const u = K * HAND_S;
    MK.makeScale(u, u, u); MKI.makeScale(1 / u, 1 / u, 1 / u);
    for (let b = 0; b < BONES; b++) BM[b].copy(this.bind[b]).invert().premultiply(this.M[b]).multiply(MKI).premultiply(MK);
    for (let k = 0; k + 1 < starts.length; k++) {
      const b = this.pieces[k], v = this.vb[k];
      for (let i = starts[k]; i < starts[k + 1]; i++) {
        TV.fromBufferAttribute(pos, i);
        if (v) {
          const w = v.w[i - starts[k]];
          VF.copy(TV).applyMatrix4(BM[v.b]).multiplyScalar(w);
          TV.applyMatrix4(BM[v.a]).multiplyScalar(1 - w).add(VF);
        } else TV.applyMatrix4(BM[b]);
        out[i * 3] = TV.x; out[i * 3 + 1] = TV.y; out[i * 3 + 2] = TV.z;
      }
    }
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(out, 3));
    g.setAttribute('color', src.getAttribute('color'));
    g.userData.parts = starts;
    g.computeVertexNormals();
    g.computeBoundingSphere();
    if (this.baked.size > 64) this.baked.clear();
    this.baked.set(key, g);
    return g;
  }
  private bake(): void { this.mesh.geometry = this.posedGeometry(); }
}

const EW = new THREE.Euler(), QF = new THREE.Quaternion(), QI = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), VF = new THREE.Vector3(), TV = new THREE.Vector3(), MK = new THREE.Matrix4(), MKI = new THREE.Matrix4(), BM = matrices();
// Bone b set to its place in pose p: the pieces are built in the hero's units (metres times K),
// HAND_S larger.
function boneLocalInto(b: number, s: number, p: ArrayLike<number>, bone: THREE.Bone): void {
  boneLocal(b, s, p, bone.quaternion, bone.position);
  bone.position.multiplyScalar(K * HAND_S);
}
