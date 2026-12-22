// How a carpet bombing run looks: the line it will bomb while its caster aims (CarpetPreview),
// and from the cast on, for everyone, CarpetFx: the marks until each blast lands, the blasts
// themselves, heavier than an airstrike's, and the burnt strip they leave.
import * as THREE from 'three/webgpu';
import {
  abs, atan, clamp, float, floor, fract, fwidth, instancedBufferAttribute, length, max, min, mix, mrt, output,
  positionGeometry, pow, sin, smoothstep, step, time, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import type { Frame } from '../protocol';
import { dither, noise } from './dither';
import { INK, pale, solid } from './overlays';
import { PAL } from './palette';
import { lin, writeMatrix } from './util';

type F = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;
type Clock = THREE.UniformNode<'float', number>;

// Runs marked, bombed or still burnt at once: one a survivor every 75 seconds.
const RUNS = 8;
const FLASHES = 16;
const NONE = 1e9;
// Seconds the burnt strip lies there, and its fires and smoke go on after its last blast.
const SCORCH = 22, BURN = 9.5;
// Fires a blast leaves.
const FIRES = 2;

// Flat quads on the ground, each along a run, their numbers written only when one changes:
//   0..3  the run's start x, z and its direction        4..7  length, blast radius, front, time
class Strips {
  readonly mesh: THREE.InstancedMesh;
  readonly s: F; readonly z: F; readonly at: V2;
  readonly len: F; readonly r: F; readonly front: F; readonly born: F;
  private data: Float32Array;
  private buf: THREE.InstancedInterleavedBuffer;

  // y: height over the ground. pad: tiles past the blasts' reach it still draws.
  constructor(parent: THREE.Object3D, private cap: number, y: number, pad: number) {
    this.data = new Float32Array(cap * 8);
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, 8, 1);
    const a = instancedBufferAttribute<'vec4'>(this.buf, 'vec4', 8, 0), b = instancedBufferAttribute<'vec4'>(this.buf, 'vec4', 8, 4);
    this.len = b.x; this.r = b.y; this.front = b.z; this.born = b.w;
    const g = positionGeometry, reach = b.y.add(pad);
    this.s = g.x.mul(b.x.add(reach.mul(2))).add(b.x.mul(0.5));
    this.z = g.z.mul(reach.mul(2));
    this.at = vec2(a.x.add(a.z.mul(this.s)).sub(a.w.mul(this.z)), a.y.add(a.w.mul(this.s)).add(a.z.mul(this.z)));
    const quad = new THREE.PlaneGeometry(1, 1); quad.rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(quad, undefined, cap);
    this.mesh.count = 0; this.mesh.visible = false; this.mesh.frustumCulled = false;
    this.at3 = vec3(this.at.x, y, this.at.y);
    parent.add(this.mesh);
  }
  private at3: V3;

  use(m: THREE.NodeMaterial, order: number): void {
    m.positionNode = this.at3;
    this.mesh.material = m;
    this.mesh.renderOrder = order;
  }

  set(i: number, x: number, y: number, dx: number, dy: number, len: number, r: number, front: number, born: number): void {
    const d = this.data, o = i * 8;
    d[o] = x; d[o + 1] = y; d[o + 2] = dx; d[o + 3] = dy;
    d[o + 4] = len; d[o + 5] = r; d[o + 6] = front; d[o + 7] = born;
    this.buf.needsUpdate = true;
  }

  show(n: number): void {
    this.mesh.count = Math.min(n, this.cap);
    this.mesh.visible = n > 0;
  }
}

// How far outside a round-ended strip along the run from s0 to s1, r wide to a side, a point is.
function outside(s: F, z: F, s0: F, s1: F, r: F): F {
  return length(vec2(s.sub(clamp(s, s0, s1)), z)).sub(r);
}

// What says where a run goes and which way it rolls: one dashed outline round all the blasts
// still to land, chevrons along its middle and an arrowhead at its end, each with a dark
// underline. line adds a thin line through the middle.
function runLines(q: Strips, line: boolean): { on: F; ink: F; edge: F } {
  const { s, z, len, r, front } = q;
  const roll = floor(time.mul(8)).div(8);
  // The edge, a pixel or two wide at any zoom, its dashes creeping the way the run goes.
  const d = outside(s, z, front, len, r), w = fwidth(d);
  const round = clamp(s, front, len).add(r.mul(atan(s.sub(clamp(s, front, len)), abs(z).add(0.001))));
  const dash = step(0.4, fract(round.div(0.9).sub(roll.mul(0.5))));
  const edge = step(d, 0).mul(step(w.mul(-1.6), d)).mul(dash);
  const edgeInk = step(d, w.mul(-1.6)).mul(step(w.mul(-3), d)).mul(dash);
  // The chevrons: a stroke every PITCH tiles pointing down the run, stepping along it.
  const PITCH = 3, HALF = 1, STROKE = 0.58, RIM = 0.17;
  const tip = s.add(abs(z)), u = fract(tip.div(PITCH).sub(roll.mul(0.5))).mul(PITCH);
  const along = step(front.sub(1.2), tip).mul(step(tip, len.add(0.4))).mul(step(1, len));
  const chev = step(u, STROKE).mul(step(abs(z), HALF)).mul(along);
  const chevInk = step(u, STROKE + RIM).add(step(PITCH - RIM, u)).min(1).mul(step(abs(z), HALF + RIM)).mul(along);
  // The head, inside the outline's round end.
  const h = s.sub(len.add(0.9)), slope = float(3.2).sub(h).mul(0.66);
  const inHead = (g: number) => step(-g, h).mul(step(abs(z), slope.add(g * 1.25))).mul(step(1, len));
  const head = inHead(0), headInk = inHead(RIM);
  let mark = max(chev, head), ink = max(chevInk, headInk);
  if (line) {
    const t = max(float(0.07), fwidth(z).mul(0.7)), run = step(front, s).mul(step(s, len.add(1)));
    mark = max(mark, step(abs(z), t).mul(run)); ink = max(ink, step(abs(z), t.mul(2.2)).mul(run));
  }
  const bright = max(edge, mark);
  return { on: max(bright, max(edgeInk, ink)), ink: float(1).sub(bright), edge };
}

// The run for the one who aims, drawn over whatever stands there: in a wood the trees would
// hide its end.
export class CarpetPreview {
  private strip: Strips;
  constructor(scene: THREE.Scene) {
    this.strip = new Strips(scene, 1, 0.13, 0.5);
    const l = runLines(this.strip, true), m = solid(new THREE.MeshBasicNodeMaterial(), l.on);
    m.colorNode = mix(uniform(new THREE.Color(pale(0xff7040))), INK, l.ink);
    m.depthTest = false;
    this.strip.use(m, 18);
  }

  // Shows the run whose blasts of radius r have these middles, first to last; none hides it.
  show(at: [number, number][], r: number): void {
    const n = at.length;
    this.strip.show(n ? 1 : 0);
    if (!n) return;
    const [x0, y0] = at[0], [x1, y1] = at[n - 1], len = Math.hypot(x1 - x0, y1 - y0);
    this.strip.set(0, x0, y0, len ? (x1 - x0) / len : 1, len ? (y1 - y0) / len : 0, len, r, 0, 0);
  }
}

// How the effects' pools draw a run's flames ('lick') and smoke ('pall'), p the billboard's
// middle-based coordinates, t its age 0..1. A lick is a torn tongue, bent its own way; a pall a
// lumpy brown-grey cloud lit from below by the fire while it is young.
export function lick(p: V2, t: F, seed: F, alpha: F, col: V3): { cov: F; color: V3 } {
  const y = p.y.add(0.5);
  const x = p.x.add(noise(vec2(y.mul(3.2).sub(t.mul(1.6)), seed)).sub(0.5).mul(y).mul(0.5));
  const wide = pow(y, 0.45).mul(pow(max(float(0), float(1).sub(y)), 0.75)).mul(0.78).add(0.001);
  const torn = noise(vec2(p.x.mul(6).add(seed), y.mul(5).sub(t.mul(3)))).mul(0.55);
  const inside = float(1).sub(abs(x).div(wide)).sub(torn);
  const heat = inside.sub(y.mul(0.4)).add(float(1).sub(t).mul(0.4));
  return {
    cov: clamp(inside.sub(t.mul(t).mul(0.8)).mul(6).add(0.4), 0, 1).mul(alpha),
    color: mix(vec3(0.3, 0.055, 0.012), mix(col, vec3(1, 0.6, 0.18), step(0.62, heat)), step(0.3, heat)),
  };
}

export function pall(p: V2, t: F, seed: F, alpha: F, col: V3): { cov: F; color: V3 } {
  const s = vec2(seed, seed.mul(0.7));
  const n = noise(p.mul(3.4).add(s)), n2 = noise(p.mul(8).add(s.mul(1.9)));
  const q = length(p).mul(2).add(n.sub(0.5).mul(0.8)).add(n2.sub(0.5).mul(0.3));
  const cov = clamp(float(1).sub(q).mul(3).mul(pow(float(1).sub(t), 0.9)).sub(float(1).sub(min(float(1), alpha.mul(2)))), 0, 1);
  const light = p.x.mul(0.5).add(p.y).add(n2.sub(0.5).mul(0.5));
  const body = mix(col.mul(0.66), mix(col, col.mul(1.4), step(0.2, light)), step(-0.08, light));
  const hot = step(light, float(-0.02).sub(t.mul(2.6))).mul(step(0.6, alpha));
  return { cov, color: mix(body, vec3(0.42, 0.15, 0.04), hot) };
}

// A pool of the effects' (FxPool): start, velocity, life, colour, sizes, gravity, then for a lick
// its angle, alpha and brightness.
interface Pool {
  add(now: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, life: number,
    hex: number, size0: number, size1: number, gravity?: number, yScale?: number, alpha?: number, bright?: number): void;
}
export interface CarpetPools { licks: Pool; palls: Pool; balls: Pool; bits: Pool; light(x: number, y: number, z: number, peak: number): void }

interface Run {
  x: number; y: number; dx: number; dy: number; len: number; r: number;
  front: number;   // tiles along it of the next blast to land, NONE once all have
  hit: number;     // and of the last that did, -1 before any
  seen: number;    // the clock when the host last listed one of its blasts
  hitAt: number;   // and when the last blast landed
  spark: number;   // and when its fires are next fed
}

const SMOKE = [0x3e3223, 0x31281d, 0x4b3d2b];
// The thin smoke off the burnt strip, paler than the strip so that it shows over it.
const HAZE = [0x7a6a4c, 0x6a5b42];
const EARTH = [0x5a4628, 0x43331f, 0x6b5a2e, 0x3a2e1c];
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class CarpetFx {
  private runs: Run[] = [];
  private marks: Strips; private scorch: Strips; private flash: Strips;
  private nextFlash = 0; private flashEnd = 0;

  constructor(parent: THREE.Object3D, now: Clock, private pools: CarpetPools) {
    for (let i = 0; i < RUNS; i++) this.runs.push({ x: 0, y: 0, dx: 1, dy: 0, len: 0, r: 6, front: NONE, hit: -1, seen: -NONE, hitAt: -NONE, spark: 0 });
    // The marks: the airstrike's warning red, the outline blinking to bone and back.
    {
      const q = this.marks = new Strips(parent, RUNS, 0.12, 0.5);
      const l = runLines(q, false), m = solid(new THREE.MeshBasicNodeMaterial(), l.on);
      const red = vec3(0.62, 0.14, 0.07), blink = step(0.6, fract(time.mul(1.6)));
      m.colorNode = mix(mix(red, vec3(0.6, 0.55, 0.38), blink.mul(l.edge)), INK, l.ink);
      m.depthTest = false;
      q.use(m, 4);
    }
    // The burnt strip: one ragged shape as far as the bombs have come, brown with the ground
    // showing through at its edge, earth thrown out round it, embers in it at first. It takes the
    // scene's light, as the ground does.
    {
      const q = this.scorch = new Strips(parent, RUNS, 0.062, 1.5), at = q.at;
      const age = now.sub(q.born);
      const n1 = noise(at.mul(0.55)), n2 = noise(at.mul(1.7)), n3 = noise(at.mul(5));
      const wide = q.r.mul(sin(q.s.mul(Math.PI / 3).add(Math.PI / 2)).mul(0.06).add(0.72));
      const e = outside(q.s, q.z, float(0), q.front, wide).add(n1.sub(0.5).mul(3)).add(n2.sub(0.5).mul(1.6)).add(n3.sub(0.5).mul(0.7));
      const core = clamp(e.negate().mul(0.42).add(0.2), 0, 0.9);
      const rim = smoothstep(2.4, 0.4, e).mul(step(-0.7, e)).mul(step(0.42, n3)).mul(0.8);
      const gone = step(smoothstep(SCORCH * 0.6, SCORCH, age), n2.mul(0.9).add(0.08));
      const ember = step(0.87, n3).mul(step(e, -0.8)).mul(step(age.div(6), noise(at.mul(2.3).add(floor(time.mul(5)).mul(0.13))).sub(0.15)));
      const m = new THREE.MeshLambertNodeMaterial({ transparent: true, depthWrite: false });
      m.opacityNode = dither(max(core, rim).mul(gone));
      m.alphaTestNode = float(0.5);
      m.mrtNode = mrt({ output, normal: vec4(0, 0, 0, 0) });
      const c = (hex: number) => uniform(lin(hex));
      m.colorNode = mix(mix(c(PAL.dirtDark), c(PAL.mud), step(0.5, n2)), c(PAL.canvasLight), step(-0.7, e));
      m.emissiveNode = vec3(0.9, 0.28, 0.05).mul(ember);
      q.use(m, 1);
      q.mesh.receiveShadow = true;
      for (let i = 0; i < RUNS; i++) q.set(i, 0, 0, 1, 0, 0, 0, 0, -NONE);
    }
    // The ground lit round each blast as it goes off: warm pixels, thick at its foot.
    {
      const q = this.flash = new Strips(parent, FLASHES, 0.07, 0);
      const t = clamp(now.sub(q.born).div(0.45), 0, 1), rho = length(vec2(q.s, q.z)).div(q.r);
      const m = solid(new THREE.MeshBasicNodeMaterial(), pow(clamp(float(1).sub(rho), 0, 1), 1.4).mul(float(1).sub(t)).mul(q.front));
      m.colorNode = mix(vec3(0.6, 0.22, 0.05), vec3(1, 0.62, 0.24), step(rho, float(0.45).sub(t.mul(0.4))));
      q.use(m, 1);
    }
  }

  // An airstrike's blast at x, y: true, and drawn here, when it is the next of a run. The host
  // sends both as one kind; a run's stood in its list of effects till the frame before.
  land(t: number, x: number, y: number, r: number, dark: number): boolean {
    for (const q of this.runs) {
      if (q.front === NONE) continue;
      const vx = x - q.x, vy = y - q.y, s = vx * q.dx + vy * q.dy;
      if (Math.abs(vy * q.dx - vx * q.dy) > 0.4 || s < q.front - 0.5 || s > q.len + 0.5) continue;
      q.hit = Math.max(q.hit, s); q.hitAt = t;
      this.scorch.set(this.runs.indexOf(q), q.x, q.y, q.dx, q.dy, q.hit, q.r, q.hit, t);
      this.blast(t, x, y, r, q.dx, q.dy, dark);
      return true;
    }
    return false;
  }

  // Takes the runs of the frame that just arrived, after its blasts.
  frame(f: Frame, t: number, carpet: number): void {
    for (const q of this.runs) q.front = NONE;
    for (let i = 0; i < f.nEffects; i++) {
      if (f.eKind[i] !== carpet) continue;
      const x = f.eX0[i], y = f.eY0[i];
      let q: Run | null = null, old = this.runs[0];
      for (const o of this.runs) {
        if (o.x === x && o.y === y && t - o.seen < 1) { q = o; break; }
        if (o.seen < old.seen) old = o;
      }
      if (!q) { q = old; q.x = x; q.y = y; q.dx = 1; q.dy = 0; q.len = 0; q.hit = -1; q.hitAt = -NONE; q.r = f.eR[i]; q.spark = 0; this.scorch.set(this.runs.indexOf(q), 0, 0, 1, 0, 0, 0, 0, -NONE); }
      const s = Math.hypot(f.eX[i] - x, f.eY[i] - y);
      if (s > q.len) { q.len = s; q.dx = (f.eX[i] - x) / s; q.dy = (f.eY[i] - y) / s; }
      q.seen = t;
      q.front = Math.min(q.front, s);
    }
  }

  // Each rendered frame: the marks, and the fires and thin smoke of what was bombed.
  update(t: number): void {
    let n = 0, burnt = 0;
    for (let i = 0; i < RUNS; i++) {
      const q = this.runs[i];
      if (q.front !== NONE) this.marks.set(n++, q.x, q.y, q.dx, q.dy, q.len, q.r, q.front, 0);
      if (t - q.hitAt < SCORCH) burnt = i + 1;
      if (q.hit < 0 || t - q.hitAt > BURN || t < q.spark) continue;
      q.spark = t + 0.2;
      this.smoulder(t, q);
    }
    this.marks.show(n);
    this.scorch.show(burnt);
    this.flash.show(t < this.flashEnd ? FLASHES : 0);
  }

  // The fires keep their places, each going out in its own time.
  private smoulder(t: number, q: Run): void {
    const age = t - q.hitAt, of = Math.max(1, Math.round(q.hit / 6 + 1) * FIRES);
    for (let k = 0; k < of; k++) {
      const h = Math.abs(Math.sin(k * 12.9898 + q.x) * 43758.5453) % 1, g = Math.abs(Math.sin(k * 78.233 + q.y) * 12543.21) % 1;
      if (age > BURN * (0.55 + 0.45 * h)) continue;
      const s = Math.min(q.hit + 2, ((k + g) / of) * (q.hit + 4) - 2), z = (k % 2 ? 1 : -1) * (0.08 + h * 0.42) * q.r;
      const x = q.x + q.dx * s - q.dy * z, y = q.y + q.dy * s + q.dx * z, size = 0.75 + g * 0.65;
      for (let j = 0; j < 2; j++) {
        this.pools.licks.add(t + j * 0.1, x + rnd(-0.25, 0.25), size * 0.42, y + rnd(-0.2, 0.2), rnd(-0.1, 0.1), 0.5, 0, rnd(0.35, 0.5), j ? 0xe0782a : 0xf0a040, size * rnd(0.8, 1.15), size * 0.5, 0, rnd(-0.4, 0.4));
      }
      if (Math.random() < 0.7) this.pools.palls.add(t, x, 0.8, y, rnd(0.3, 0.9), 1.7, rnd(-0.3, 0.1), rnd(2, 3), HAZE[k % 2], 0.6, rnd(1.9, 2.9), 0, 1, 0.4);
    }
  }

  // One bomb of the run: a bright ball, torn flames thrown up and out, earth and brown smoke going
  // up over the treetops, dust along the ground and the ground lit round it.
  private blast(t: number, x: number, y: number, r: number, dx: number, dy: number, dark: number): void {
    const p = this.pools;
    p.light(x, 3.5, y, 60 + 90 * dark);
    this.flash.set(this.nextFlash, x, y, 1, 0, 0, r * 1.9, 0.4 + 0.45 * dark, t);
    this.nextFlash = (this.nextFlash + 1) % FLASHES;
    this.flashEnd = t + 0.5;
    p.balls.add(t, x, 0.9, y, 0, 0, 0, 0.32, 0xf0a040, r * 0.35, r * 0.72, 0, 0.9, 1, 1.15);
    p.balls.add(t + 0.05, x + dx, 3.8, y + dy, 0, 0, 0, 0.3, 0xe88a34, r * 0.2, r * 0.45, 0, 1, 1, 1.1);
    for (let j = 0; j < 15; j++) {
      const a = Math.random() * 6.28, d = Math.random() * r * 0.55, high = j < 4;
      p.licks.add(t + Math.random() * 0.1, x + Math.cos(a) * d, rnd(0.8, 2), y + Math.sin(a) * d, Math.cos(a) * 3 + dx * 1.5, high ? rnd(5, 8) : rnd(1.5, 4), Math.sin(a) * 3 + dy * 1.5,
        rnd(0.45, 0.95), j % 3 ? 0xd8682a : 0xf0a848, high ? rnd(3.4, 5) : rnd(1.8, 4), rnd(0.8, 1.6), 2, rnd(-1.1, 1.1));
    }
    // The column: each puff thrown higher than the last.
    for (let j = 0; j < 17; j++) {
      const up = j / 16;
      p.palls.add(t + 0.14 + up * 0.12, x + rnd(-1, 1) * r * 0.3, 1 + up, y + rnd(-1, 1) * r * 0.3, rnd(-0.9, 1.3), 0.8 + up * up * 11, rnd(-0.9, 0.9),
        rnd(1.7, 2.4) + up * 0.5, SMOKE[j % 3], rnd(1.4, 2.2), rnd(4, 5.4) - up * 0.6, 0.5, 1, 0.95);
    }
    for (let j = 0; j < 6; j++) {
      p.palls.add(t, x + rnd(-1.4, 1.4), 0.6, y + rnd(-1.4, 1.4), rnd(-2.4, 2.4), rnd(8, 14), rnd(-2.4, 2.4), rnd(0.7, 1.1), EARTH[j % 4], 0.8, rnd(1.6, 2.6), 9, 1, 0.55);
    }
    for (let j = 0; j < 26; j++) {
      const a = Math.random() * 6.28, sp = rnd(1.5, 6);
      p.bits.add(t, x, 0.5, y, Math.cos(a) * sp, rnd(6, 14), Math.sin(a) * sp, rnd(0.9, 1.6), j % 7 ? EARTH[j % 4] : 0xe0902a, rnd(0.12, 0.34), 0.12, 15);
    }
    for (let j = 0; j < 9; j++) {
      const a = j / 9 * 6.28;
      p.palls.add(t + 0.04, x + Math.cos(a) * r * 0.4, 0.4, y + Math.sin(a) * r * 0.4, Math.cos(a) * 5, 0.5, Math.sin(a) * 5, rnd(0.7, 1.1), 0x6b5a3a, r * 0.2, r * 0.5, 0, 1, 0.5);
    }
  }
}

// The closing ring of effect i of the frame, a blast of a run left seconds from landing, written
// as instance n of the effects' warning rings; gives back how many there are then. It shows only
// just before the blast, so a ring or two at a time run down the line ahead of the bombs.
export function carpetRing(f: Frame, i: number, left: number, rings: Float32Array, n: number): number {
  if (left > 0.6) return n;
  writeMatrix(rings, n * 16, f.eX[i], 0.12, f.eY[i], 0, f.eR[i] * left / 0.6 * 0.92 + 0.2);
  return n + 1;
}

// Whether effect i is its run's first blast, whose middle the run's others carry as x0, y0: what
// is said or heard once a run goes by it.
export function carpetFirst(f: Frame, i: number): boolean {
  return f.eX[i] === f.eX0[i] && f.eY[i] === f.eY0[i];
}
