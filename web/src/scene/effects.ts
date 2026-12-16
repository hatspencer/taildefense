import * as THREE from 'three/webgpu';
import {
  cameraPosition, clamp, cross, float, instancedBufferAttribute, length, max, min, mix, normalize, positionGeometry,
  abs, atan, exp, floor, fract, fwidth, mrt, normalView, output, positionWorld, vec2, vec4, pow, sin, smoothstep, step, time, uniform, uv, vec3,
} from 'three/tsl';
import { painted } from './paint';
import { dither, noise, tame } from './dither';
import {
  BlastKind, EffectKind, LOB_WINDUP, TRACER_ARC, TRACER_FLASH, TRACER_FOLLOW, TRACER_HOMERUN, TRACER_HOMERUN_ROUND, TRACER_GREAT_ULT, TRACER_HELI, TRACER_KATANA,
  TRACER_KATANA_ULT, TRACER_MOON, TRACER_NAPALM, TRACER_SHARD, TRACER_SPLIT, TRACER_ULT, RIFLE, Tile, TRACER_CANNON, TRACER_SIXTH, TRACER_SLUG,
  TRACER_AP, TRACER_AM, TRACER_HELL, TRACER_SUPPR, TRACER_BUSTER, tracerBase,
} from '../protocol';
import type { Game } from '../state';
import { K_ARMORY, K_CORE, K_MISSILE, K_SNIPER, K_TESLA, SNIPER_DECK, SNIPER_MUZZLE } from './structs';
import { AWM_HELD_MUZZLE } from './awm';
import { linInto, writeMatrix } from './util';

// How many cracks Worldsplitter's ground breaks into round the blade.
const SPLIT_CRACKS = 7;

const STRIDE = 16;
// Rotor wash colours by the ground under it: a step off the ground's own colour, so the cloud
// reads as that ground stirred up, not as pale holes punched in it. Over a forest it is the
// needles and leaf litter, foliage dark.
const WASH_DIRT = [0x7e6c4c, 0x726246, 0x8a7854, 0x665840];
const WASH_SAND = [0xb8a274, 0xa89266, 0xc4ae80, 0x9c845a];
const WASH_GRASS = [0x6e6644, 0x64603e, 0x7a7048, 0x56603a];
const WASH_WOOD = [0x4c4a30, 0x42422a, 0x565236, 0x3a4026];
const WASH_SPRAY = [0xdfe8ec, 0xc8d6dc, 0xeef4f6];
// The longest a tracer's dash is drawn, in metres.
const LINE_MAX = 1.6;
// Pooled muzzle lights: few, always in the scene so a shot never changes the light count.
const LIGHTS = 4;

// How each pool draws its instances. Every one is made of whole scene pixels: a shape with a
// hard edge, coverage below 1 dithered (an ordered pattern on the scene's pixel grid), colour in
// two or three flat tones, normal blending. Nothing adds light or fades through a gradient.
//   fire  flame, flash and spark: hot pale core, its colour, a dark ember edge, the core
//         shrinking as it ages; one rising (negative gravity) is a tongue of flame
//   puff  smoke and dust: a lumpy blob, its sunward side a shade lighter, its edge dithered,
//         dissolving as it goes
//   bits  chips, casings, debris, gore: a hard speck
//   star  a muzzle flash: a pale diamond with four short spikes
//   line  a tracer or a cut: a hard line, pale
//   ball  a fireball or a burst: flat bands, pale where it faces the camera
//   ring  a shockwave on the ground
//   decal a mark that lies on the ground a while: a ragged splat with droplets round it
type Style = 'fire' | 'puff' | 'bits' | 'star' | 'line' | 'ball' | 'ring' | 'decal';

// Effect instances live entirely on the GPU: the CPU writes an instance once when it spawns
// (start, end or velocity, birth time, life, colour, sizes) and the TSL material computes
// motion and fade from the shared clock. Only the first `used` slots are drawn: a new effect
// takes a slot whose effect is over, and the range grows only when none near the cursor is,
// then shrinks again as the effects at its top end. Drawing every slot of every pool whether
// it held anything or not was half a million triangles a frame on an empty field, each a
// vertex shader run for nothing, which a slow GPU felt.
//   0..3  p0.xyz, born      4..7  p1.xyz (end, or velocity), life
//   8..11 rgb, size0        12..15 size1, gravity, yScale, alpha
class FxPool {
  mesh: THREE.InstancedMesh;
  private data: Float32Array;
  private buf: THREE.InstancedInterleavedBuffer;
  private head = 0;
  private lo = Infinity; private hi = -1;
  // When each slot's effect is over, on the shared clock, and how many slots are drawn.
  private ends: Float32Array;
  private used = 0;
  private clock = 0;

  // maxSize: the largest a billboard may start (a flash is a few pixels, not a sheet of light).
  constructor(parent: THREE.Object3D, geo: THREE.BufferGeometry, private cap: number, style: Style, now: THREE.UniformNode<'float', number>,
    right: THREE.UniformNode<'vec3', THREE.Vector3>, up: THREE.UniformNode<'vec3', THREE.Vector3>, drag = 0, private maxSize = Infinity) {
    this.data = new Float32Array(cap * STRIDE);
    // Unused slots must not render: born far in the future.
    for (let i = 0; i < cap; i++) { this.data[i * STRIDE + 3] = 1e9; this.data[i * STRIDE + 7] = 1; }
    this.ends = new Float32Array(cap);
    // Static, not dynamic: three uploads a dynamic buffer whole on every frame it draws, where
    // this one goes up only when flush says, and only the slots written since the last.
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1);
    const a = instancedBufferAttribute<'vec4'>(this.buf, 'vec4', STRIDE, 0);
    const b = instancedBufferAttribute<'vec4'>(this.buf, 'vec4', STRIDE, 4);
    const c = instancedBufferAttribute<'vec4'>(this.buf, 'vec4', STRIDE, 8);
    const d = instancedBufferAttribute<'vec4'>(this.buf, 'vec4', STRIDE, 12);
    const age = now.sub(a.w);
    const t = clamp(age.div(b.w), 0, 1);
    const alive = step(0, age).mul(step(age, b.w));
    const g = positionGeometry;
    const mat = new THREE.MeshBasicNodeMaterial();
    const billboard = style === 'fire' || style === 'puff' || style === 'bits' || style === 'star';
    if (billboard) {
      // With drag, a particle bursts out and slows to a stop, distance v / drag at most.
      const travel = drag > 0 ? float(1).sub(exp(age.mul(-drag))).div(drag) : age;
      const center = a.xyz.add(b.xyz.mul(travel)).add(vec3(0, d.y.mul(age).mul(age).mul(-0.5), 0));
      const size = mix(c.w, d.x, t).mul(alive);
      mat.positionNode = center.add(right.mul(g.x).add(up.mul(g.y)).mul(size));
    } else if (style === 'line') {
      // A segment travelling from p0 to p1, d.z of the path long (a whole bolt at 1 or more),
      // but never more than LINE_MAX metres: a tracer is a short dash, not a beam.
      const span = length(b.xyz.sub(a.xyz)).add(0.001);
      const frac = mix(min(d.z, float(LINE_MAX).div(span)), d.z, step(1, d.z));
      const headT = clamp(t.mul(1.3), 0, 1);
      const tailT = clamp(headT.sub(frac), 0, 1);
      const p = mix(a.xyz, b.xyz, mix(tailT, headT, g.x.add(0.5)));
      const dir = normalize(b.xyz.sub(a.xyz).add(vec3(0.0001, 0, 0)));
      const side = normalize(cross(dir, cameraPosition.sub(p)));
      mat.positionNode = p.add(side.mul(g.y.mul(c.w).mul(alive)));
    } else {
      const r = mix(c.w, d.x, float(1).sub(pow(float(1).sub(t), 2.5))).mul(alive);
      mat.positionNode = a.xyz.add(g.mul(vec3(r, r.mul(d.z), r)));
    }
    const col = c.xyz;
    const pale = mix(col, vec3(1, 0.93, 0.72).mul(max(col.x, max(col.y, col.z))), 0.55).mul(1.15);
    const deep = col.mul(vec3(0.5, 0.34, 0.26));
    const p = uv().sub(0.5), q = length(p).mul(2);
    let cov: THREE.Node<'float'>, color: THREE.Node<'vec3'>;
    if (style === 'fire') {
      // Rising: a tongue of flame, full at its foot and drawn to a point at its tip.
      const flame = length(vec2(p.x.mul(2).div(mix(float(1), float(0.3), uv().y)), p.y.mul(2)));
      const shape = mix(q, flame, step(d.y, -0.001));
      cov = clamp(float(1).sub(shape).mul(5), 0, 1).mul(float(1).sub(smoothstep(0.7, 1, t))).mul(d.w);
      const heat = float(1).sub(shape).mul(0.9).add(float(1).sub(t).mul(0.6)).sub(0.25);
      color = mix(deep, mix(col, pale, step(0.85, heat)), step(0.4, heat));
    } else if (style === 'puff') {
      const seed = a.w.mul(17.3).add(a.x.mul(3.1));
      const lumpy = q.add(noise(p.mul(3.2).add(vec2(seed, seed.mul(0.7)))).sub(0.5).mul(0.55));
      // Solid inside, its edge and its last moments dithered; a thin puff (low alpha) is
      // all edge.
      cov = clamp(float(1).sub(lumpy).mul(3).mul(pow(float(1).sub(t), 1.1)).sub(float(1).sub(min(float(1), d.w.mul(2.2)))), 0, 1);
      // The sun stands to the upper right: that side of a puff is lit, the rest in its shade.
      color = mix(col.mul(0.8), col.mul(1.12), step(0.04, p.x.mul(0.6).add(p.y)));
    } else if (style === 'bits') {
      cov = float(1).sub(smoothstep(0.75, 1, t)).mul(d.w);
      color = col;
    } else if (style === 'star') {
      const ax = abs(p.x), ay = abs(p.y);
      const core = step(ax.add(ay), 0.2);
      const spikes = step(ax, 0.06).mul(step(ay, 0.5)).add(step(ay, 0.06).mul(step(ax, 0.5)));
      cov = clamp(core.add(spikes), 0, 1).mul(d.w);
      color = mix(col, pale, core);
    } else if (style === 'line') {
      cov = float(1).sub(smoothstep(0.6, 1, t)).mul(d.w);
      color = col;
    } else if (style === 'ball') {
      const z = abs(normalView.z);
      cov = pow(float(1).sub(t), 1.6).mul(d.w).mul(1.6);
      color = mix(deep, mix(col, pale, step(0.8, z)), step(0.45, z));
    } else if (style === 'ring') {
      cov = pow(float(1).sub(t), 1.4).mul(d.w);
      color = col;
    } else {
      // A splat: a ragged blob, darker where it pooled, and droplets flung round it. Each is
      // its own shape, seeded by where it fell.
      const seed = vec2(a.x.mul(7.13), a.z.mul(3.71));
      const n1 = noise(p.mul(4.5).add(seed)), n2 = noise(p.mul(12).add(seed.mul(1.7)));
      const blob = step(q, n1.mul(0.5).add(0.32));
      const drops = step(0.74, n2).mul(step(q, 0.98));
      // It dries away in patches over the last part of its life, not as a see-through fade.
      const left = float(1).sub(smoothstep(0.55, 1, t));
      const dry = step(float(1).sub(left), noise(p.mul(7).add(seed.mul(0.3))).mul(0.9).add(0.08));
      cov = max(blob, drops).mul(dry).mul(min(float(1), d.w.mul(1.4)));
      color = mix(col, col.mul(0.7), step(q, n2.mul(0.3).add(0.12)));
    }
    mat.colorNode = color;
    // Whole pixels: kept or not, never see-through.
    mat.opacityNode = dither(cov);
    mat.alphaTestNode = float(0.5);
    mat.transparent = true;
    mat.depthWrite = false;
    // Flames, flashes and tracers carry their own light through the haze and the dark.
    mat.fog = style !== 'fire' && style !== 'star' && style !== 'line';
    mat.side = THREE.DoubleSide;
    // Drawn once with both faces: three would otherwise draw a transparent double-sided mesh
    // twice, its back faces and then its front, which for flat quads, discs and rings that
    // write no depth comes to the same pixels at twice the cost.
    mat.forceSinglePass = true;
    // Leave the normals the outline pass reads alone (a zero with zero alpha blends to nothing);
    // otherwise every camera-facing quad reads as a crease and gets a dark box drawn round it.
    mat.mrtNode = mrt({ output, normal: vec4(0, 0, 0, 0) });
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = style === 'decal' ? 1 : style === 'fire' || style === 'star' || style === 'line' ? 3 : 2;
    parent.add(this.mesh);
  }

  add(now: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, life: number,
    hex: number, size0: number, size1: number, gravity = 0, yScale = 1, alpha = 1, bright = 1): void {
    const i = this.slot();
    this.ends[i] = now + life;
    const o = i * STRIDE, d = this.data;
    d[o] = x0; d[o + 1] = y0; d[o + 2] = z0; d[o + 3] = now;
    d[o + 4] = x1; d[o + 5] = y1; d[o + 6] = z1; d[o + 7] = life;
    linInto(d, o + 8, tame(hex), Math.min(1.25, bright)); d[o + 11] = Math.min(size0, this.maxSize);
    d[o + 12] = size1; d[o + 13] = gravity; d[o + 14] = yScale; d[o + 15] = alpha;
    if (i < this.lo) this.lo = i;
    if (i > this.hi) this.hi = i;
  }

  // A free slot: one of the next few after the last taken whose effect is over, else one
  // more at the top, else (every slot busy) the next one, cutting its effect short. Free is
  // judged on the clock at the last flush, not the new effect's birth, which can lie ahead.
  private slot(): number {
    for (let k = 0; k < 4 && this.used > 0; k++) {
      if (this.head >= this.used) this.head = 0;
      if (this.ends[this.head] <= this.clock) return this.head++;
      this.head++;
    }
    if (this.used < this.cap) return this.used++;
    if (this.head >= this.used) this.head = 0;
    return this.head++;
  }

  // Uploads what changed and draws only up to the last slot still showing something; now is
  // the shared clock. A pool with nothing in it is hidden, so three does no work on it.
  flush(now: number): void {
    this.clock = now;
    while (this.used > 0 && this.ends[this.used - 1] <= now) this.used--;
    this.mesh.count = this.used;
    this.mesh.visible = this.used > 0;
    if (this.hi < 0) return;
    // three clears the ranges once it has uploaded them; one it has not (a frame not drawn)
    // stays and goes up with this one. Many left waiting (the pool not drawn for a while) go
    // up as one, every slot in use.
    if (this.buf.updateRanges.length >= 32) { this.buf.clearUpdateRanges(); this.lo = 0; this.hi = Math.max(this.hi, this.used - 1); }
    this.buf.addUpdateRange(this.lo * STRIDE, (this.hi - this.lo + 1) * STRIDE);
    this.buf.needsUpdate = true;
    this.lo = Infinity; this.hi = -1;
  }
}

// Tracers are a pale dash, warm by the round's heat: pistol, shotgun, SMG, rifle, minigun, rockets.
const TRACER: Record<number, number> = { 0: 0xe8dcb0, 1: 0xe0b070, 2: 0xe8dcb0, 3: 0xf0ecd8, 4: 0xe8c880, 5: 0xd8d0b8 };
// Muzzle flash size per player weapon: pistol, shotgun, SMG, rifle, minigun, rockets.
const MUZZLE: Record<number, number> = { 0: 0.8, 1: 1.5, 2: 0.9, 3: 1.3, 4: 1.1, 5: 1.6 };
// A hero's shot flashes 0.4 along it; the AWM's muzzle is as much further out as its barrel is
// longer than the plain rifle's (whose muzzle is 0.74 along its hold), at the heroes' scale.
const AWM_HERO_MUZZLE = 0.4 + (AWM_HELD_MUZZLE - 0.74) * 1.15;
// The guns' evolutions' rounds, each told from its gun's and its sibling's at a glance: colour,
// width, how much of its path the dash covers (1 or more: the whole line at once), its life
// against the gun's, the muzzle flash against the gun's, and how bright. By tracer kind; and for
// the three that fire their gun's own kind (Street Sweeper, Frenzy, Battle Rifle, told by the
// shooter's evolution), by weapon kind in EVO_SAME.
interface EvoShot { col: number; w: number; frac: number; life: number; flash: number; bright: number }
const EVO_SHOT: Record<number, EvoShot> = {
  // Hand Cannon: a thick, short, white-hot round and a big flash.
  [TRACER_CANNON]: { col: 0xfff0c0, w: 0.11, frac: 0.22, life: 1, flash: 2.4, bright: 1.25 },
  // The Sixth Bullet's heavy round: a long gold line through everything.
  [TRACER_SIXTH]: { col: 0xffc838, w: 0.06, frac: 1, life: 2.6, flash: 1.6, bright: 1.25 },
  // A slug: one heavy copper streak in place of the pellets' fan.
  [TRACER_SLUG]: { col: 0xe8823a, w: 0.11, frac: 0.5, life: 1.3, flash: 1.2, bright: 1.2 },
  // Armour Piercing: a thin, hard, white-blue line.
  [TRACER_AP]: { col: 0xd4ecff, w: 0.026, frac: 0.75, life: 1, flash: 0.8, bright: 1.25 },
  // Anti-Materiel: a long heavy line in the AWM's green.
  [TRACER_AM]: { col: 0xa8e070, w: 0.09, frac: 1, life: 2.4, flash: 1, bright: 1.2 },
  // Hellfire: burning orange-red rounds.
  [TRACER_HELL]: { col: 0xff5418, w: 0.06, frac: 0.4, life: 1, flash: 1, bright: 1.25 },
  // Suppressor: cold blue rounds.
  [TRACER_SUPPR]: { col: 0x78b4ff, w: 0.05, frac: 0.4, life: 1, flash: 0.8, bright: 1.15 },
  // Tank Buster: a thinner, white-hot rocket.
  [TRACER_BUSTER]: { col: 0xfff2c8, w: 0.08, frac: 0.25, life: 1, flash: 1, bright: 1.25 },
};
const EVO_SAME: Record<number, EvoShot> = {
  // Street Sweeper: pale green-white pellets.
  1: { col: 0xb8e8c8, w: 0.045, frac: 0.4, life: 1, flash: 1, bright: 1.1 },
  // Frenzy: hot red-orange rounds.
  2: { col: 0xff7a50, w: 0.05, frac: 0.4, life: 1, flash: 1, bright: 1.2 },
  // Battle Rifle: brass, thinner than the plain rifle's.
  3: { col: 0xf0c070, w: 0.045, frac: 0.4, life: 1, flash: 1, bright: 1.15 },
};
const TURRET: Record<number, number> = { 5: 0xe8dcb0, 6: 0xe0a050, 7: 0xb8d8e0, 8: 0xc8b0d8, 9: 0xf0ecd8, 10: 0xe0b070 };
// Blood, dark red going brown, and everywhere; the spitter bleeds bile.
const CREEP_GORE = [0x5a1810, 0x6a2016, 0x4a140e, 0x62241a, 0x4e5418, 0x52160e, 0x5a1810, 0x4e5418];

// Tracers, muzzle flashes, explosions, pulses, corpses and the lasting effects.
export class Effects {
  group = new THREE.Group();
  private uNow = uniform(0);
  private uRight = uniform(new THREE.Vector3(1, 0, 0));
  private uUp = uniform(new THREE.Vector3(0, 1, 0));
  private glow: FxPool; private smoke: FxPool; private streaks: FxPool;
  private spheres: FxPool; private rings: FxPool; private decals: FxPool; private stars: FxPool; private dust: FxPool;
  // Hard specks: casings, chips, debris, gore.
  private bits: FxPool;
  // How dark it is (dusk, heavy weather), 0..1: muzzle flashes grow with it.
  dark = 0;
  // Where the door gunner's rounds leave from, the muzzle of the Huey nearest a map point
  // (the Helis set it), so its tracers come out of the gun.
  heliMuzzle: ((x: number, y: number, out: THREE.Vector3) => THREE.Vector3 | null) | null = null;
  // Where a survivor's AWM's muzzle is, the survivor standing at a map point with one in hand
  // (the Heroes set it), or null.
  heroMuzzle: ((x: number, y: number, out: THREE.Vector3) => THREE.Vector3 | null) | null = null;
  private muzzleAt = new THREE.Vector3();
  private lights: THREE.PointLight[] = [];
  private lightLeft = new Float32Array(LIGHTS);
  private lightPeak = new Float32Array(LIGHTS);
  private nextLight = 0;
  private lastSmoke = 0;
  private lastDamage = 0;
  private lasting: THREE.InstancedMesh; private lastingFire: THREE.InstancedMesh; private grenades: THREE.InstancedMesh;
  private acid: THREE.InstancedMesh; private sacs: THREE.InstancedMesh;
  // Worldsplitter's cracked ground: a scorched trench along each crack and the molten seam in it.
  private trench: THREE.InstancedMesh; private crack: THREE.InstancedMesh;
  private t0 = performance.now();
  private sec = 0;
  private lastNapalm = 0;
  private lastWash = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    const n = this.uNow, r = this.uRight, u = this.uUp;
    const quad = new THREE.PlaneGeometry(1, 1);
    this.glow = new FxPool(this.group, quad, 8192, 'fire', n, r, u, 0, 1.4);
    this.smoke = new FxPool(this.group, quad, 2048, 'puff', n, r, u);
    this.streaks = new FxPool(this.group, quad, 4096, 'line', n, r, u);
    this.spheres = new FxPool(this.group, new THREE.IcosahedronGeometry(1, 2), 512, 'ball', n, r, u);
    const ring = new THREE.RingGeometry(0.9, 1, 40); ring.rotateX(-Math.PI / 2);
    this.rings = new FxPool(this.group, ring, 512, 'ring', n, r, u);
    const disc = new THREE.CircleGeometry(1, 12); disc.rotateX(-Math.PI / 2);
    this.decals = new FxPool(this.group, disc, 2048, 'decal', n, r, u);
    this.stars = new FxPool(this.group, quad, 1024, 'star', n, r, u, 0, 2.5);
    this.dust = new FxPool(this.group, quad, 4096, 'puff', n, r, u, 1.6);
    this.bits = new FxPool(this.group, quad, 2048, 'bits', n, r, u);
    for (let i = 0; i < LIGHTS; i++) {
      const l = new THREE.PointLight(0xffb060, 0, 7, 1.6);
      l.castShadow = false;
      this.lights.push(l);
      this.group.add(l);
    }

    // Lasting effects: re-laid every frame from the frame's effect list, grown by room when it outgrows them.
    // Whole pixels, as the pools are: a kept pixel is opaque, the rest dithered away.
    const solid = (m: THREE.MeshBasicNodeMaterial, cov: THREE.Node<'float'>) => {
      m.opacityNode = dither(cov); m.alphaTestNode = float(0.5);
      m.transparent = true; m.depthWrite = false;
      m.mrtNode = mrt({ output, normal: vec4(0, 0, 0, 0) });
      return m;
    };
    // The flicker of fire and bile, in steps of a tenth of a second, not a smooth crawl.
    const tick = floor(time.mul(10)).div(10);
    const rho = length(positionGeometry.xz);
    // A warning on the ground (a grenade's or an airstrike's mark, a slam's reach, a sac's
    // landing): a dashed line a pixel or two wide in the warning red, blinking to bone and
    // back, with a dark line inside it so it reads on any ground.
    const flatRing = new THREE.RingGeometry(0.9, 1, 48); flatRing.rotateX(-Math.PI / 2);
    const edge = float(1).sub(rho), w = fwidth(rho).mul(1.5);
    const dash = step(0.4, fract(atan(positionGeometry.z, positionGeometry.x).mul(24 / 6.283)));
    const lm = solid(new THREE.MeshBasicNodeMaterial(), step(edge, w.mul(2)).mul(max(dash, step(w, edge))));
    lm.colorNode = mix(mix(vec3(0.58, 0.12, 0.06), vec3(0.6, 0.55, 0.38), step(0.6, fract(time.mul(1.6)))), vec3(0.02, 0.015, 0.01), step(w, edge));
    lm.fog = false;
    this.lasting = new THREE.InstancedMesh(flatRing, lm, 64);
    // Burning ground: flames in three tones over embers, ragged at the edge, flickering.
    const fd = new THREE.CircleGeometry(1, 20); fd.rotateX(-Math.PI / 2);
    const fn = noise(positionWorld.xz.mul(2.6).add(vec2(tick.mul(0.7), tick.mul(-2.3))));
    const heat = fn.sub(rho.mul(0.55)).add(0.2);
    const fm = solid(new THREE.MeshBasicNodeMaterial(), clamp(heat.mul(4).add(0.35), 0, 1));
    fm.colorNode = mix(vec3(0.05, 0.02, 0.01), mix(vec3(0.42, 0.08, 0.02), mix(vec3(0.85, 0.32, 0.05), vec3(1, 0.72, 0.28), step(0.62, heat)), step(0.45, heat)), step(0.25, heat));
    fm.fog = false;
    this.lastingFire = new THREE.InstancedMesh(fd, fm, 64);
    const gm = painted(new THREE.MeshLambertNodeMaterial({ color: 0x3a3e26 }));
    this.grenades = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.16, 0), gm, 64);
    // A broodmother's bile: the pool, sickly green and seething, and the sacs in the air.
    const an = noise(positionWorld.xz.mul(3.4).add(vec2(tick.mul(0.4), tick.mul(0.3))));
    const am = solid(new THREE.MeshBasicNodeMaterial(), step(rho, an.mul(0.3).add(0.7)).mul(step(0.22, an)));
    am.colorNode = mix(mix(vec3(0.035, 0.04, 0.008), vec3(0.075, 0.09, 0.016), step(0.45, an)), vec3(0.2, 0.24, 0.05), step(0.8, an));
    am.fog = true;
    this.acid = new THREE.InstancedMesh(fd, am, 64);
    const sm = painted(new THREE.MeshLambertNodeMaterial({ color: 0x7a8a34, emissive: 0x141e04 }));
    this.sacs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.42, 1), sm, 64);
    // A crack of the fissure, a flat quad along it (x along it, z across, both -0.5..0.5): a dark
    // trench of broken ground, and over it a jagged crack of molten rock, its bright seam
    // throbbing, tapering at both ends.
    const strip = new THREE.PlaneGeometry(1, 1); strip.rotateX(-Math.PI / 2);
    const across = abs(uv().y.sub(0.5)), along = uv().x, ends = sin(along.mul(Math.PI));
    const tm = solid(new THREE.MeshBasicNodeMaterial(),
      float(1).sub(smoothstep(0.2, 0.42, across.add(sin(along.mul(53)).mul(0.04)))).mul(clamp(ends.mul(3), 0, 1)));
    tm.colorNode = vec3(0.045, 0.03, 0.022);
    tm.fog = true;
    this.trench = new THREE.InstancedMesh(strip, tm, 16);
    this.trench.renderOrder = 1;
    const zig = sin(along.mul(37)).mul(0.035).add(sin(along.mul(89)).mul(0.022)).add(sin(along.mul(211)).mul(0.012));
    const dc = abs(uv().y.sub(0.5).sub(zig.mul(ends)));
    const width = ends.mul(0.06).add(0.012);
    const throb = step(0.5, fract(time.mul(2)));
    const cm = solid(new THREE.MeshBasicNodeMaterial(), step(dc, width.mul(2.2)).mul(step(0.05, ends)));
    cm.colorNode = mix(vec3(0.55, 0.14, 0.03), mix(vec3(0.95, 0.55, 0.12), vec3(1, 0.85, 0.5), throb), step(dc, width.mul(0.8)));
    cm.fog = false;
    this.crack = new THREE.InstancedMesh(strip, cm, 16);
    this.crack.renderOrder = 3;
    for (const m of [this.lasting, this.lastingFire, this.grenades, this.acid, this.sacs, this.trench, this.crack]) {
      m.frustumCulled = false; m.count = 0; m.visible = false; this.group.add(m);
    }
    this.grenades.castShadow = true; this.sacs.castShadow = true;
  }

  private now(): number { return (performance.now() - this.t0) / 1000; }

  // Spawns the per-tick events of the frame that just arrived.
  onFrame(game: Game, turretHeight: (x: number, y: number) => number, onTurretShot: (x0: number, y0: number, x1: number, y1: number) => void): void {
    const f = game.cur, t = this.now();
    let flashes = 0, casings = 0;
    for (let i = 0; i < f.nTracers; i++) {
      // A gun evolution's round goes its gun's way (tracerBase), drawn as its own (EVO_SHOT).
      const rk = f.tKind[i], k = tracerBase(rk);
      const x0 = f.tX0[i], y0 = f.tY0[i], x1 = f.tX1[i], y1 = f.tY1[i];
      const dist = Math.hypot(x1 - x0, y1 - y0);
      // The shot's direction per tile of it, none for a shot that ends where it starts (point
      // blank): dividing by its length there would put NaN into a muzzle flash's light.
      const inv = dist > 1e-4 ? 1 / dist : 0;
      if (k === TRACER_HELI) {
        // The Huey's door gunner, firing down from the hover, out of the gun's muzzle.
        const m = this.heliMuzzle?.(x0, y0, this.muzzleAt);
        if (m) this.streaks.add(t, m.x, m.y, m.z, x1, 0.55, y1, 0.12 + dist * 0.006, 0xffd27a, 0.08, 0, 0, 0.4, 1, 1.4);
        else this.streaks.add(t, x0, 6.2, y0, x1, 0.55, y1, 0.12 + dist * 0.006, 0xffd27a, 0.08, 0, 0, 0.4, 1, 1.4);
        if (i % 3 === 0) this.glow.add(t + 0.1, x1, 0.55, y1, (Math.random() - 0.5) * 3, 2, (Math.random() - 0.5) * 3, 0.18, 0xffd27a, 0.18, 0.05, 9);
        continue;
      }
      if (k === TRACER_SHARD) {
        // A hurler's shard of bone: thrown high from overhead, a pale streak dropping onto
        // its mark, and a puff of grit where it lands.
        this.streaks.add(t, x0, 1.9, y0, x1, 0.9, y1, 0.22 + dist * 0.012, 0xe8dcc0, 0.09, 0, 0, 0.3, 1, 1.2);
        this.glow.add(t + 0.2 + dist * 0.01, x1, 0.8, y1, 0, 0.6, 0, 0.25, 0xc8b898, 0.35, 0.15);
        continue;
      }
      if (k === TRACER_NAPALM) {
        // A napalm missile: a burning streak, not a white one, shedding burning drops that
        // fall away under it and a greasy black smoke behind.
        this.streaks.add(t, x0, 1.0, y0, x1, 1.0, y1, 0.5, 0xff4a10, 0.34, 0, 0, 1, 1, 0.8);
        this.streaks.add(t, x0, 1.0, y0, x1, 1.0, y1, 0.3, 0xffd070, 0.12, 0, 0, 1, 1, 1.6);
        this.glow.add(t, x1, 1.0, y1, 0, 0, 0, 0.08, 0xffe0a0, 0.45, 0.3, 0, 1, 1, 1.4);
        for (let j = 0; j < 2; j++) {
          const u = Math.random();
          this.glow.add(t + u * 0.05, x0 + (x1 - x0) * u, 0.95, y0 + (y1 - y0) * u, (Math.random() - 0.5) * 1.2, 0.4 + Math.random(), (Math.random() - 0.5) * 1.2,
            0.35 + Math.random() * 0.25, j ? 0xff7a1a : 0xffc040, 0.2, 0.04, 9);
        }
        this.smoke.add(t + 0.04, x0, 1.0, y0, (Math.random() - 0.5) * 0.4, 0.5, (Math.random() - 0.5) * 0.4, 1.1, 0x2a2420, 0.3, 0.9, 0, 1, 0.55);
        continue;
      }
      if (k === TRACER_ARC) { this.arcWeb(t, x0, 0.6, y0, x1, 0.6, y1); continue; }
      if (k === TRACER_SPLIT) { this.splitCut(t, x0, y0, x1, y1, dist); continue; }
      if (k >= TRACER_KATANA && k <= TRACER_FOLLOW) { this.legend(t, k, x0, y0, x1, y1, dist); continue; }
      if (k === TRACER_HOMERUN || k === TRACER_HOMERUN_ROUND) { this.homeRun(t, k === TRACER_HOMERUN_ROUND, x0, y0, x1, y1, dist); continue; }
      if (k >= 32) {
        this.streaks.add(t, x0, 0.8, y0, x1, 0.9, y1, 0.35, 0x8cff3a, 0.2, 0, 0, 0.25, 1, 1.2);
        this.glow.add(t + 0.3, x1, 0.9, y1, 0, 0.5, 0, 0.25, 0x8cff3a, 0.6, 0.2);
        continue;
      }
      if (k >= 16) {
        const sk = k - 16;
        const h = turretHeight(x0, y0);
        onTurretShot(x0, y0, x1, y1);
        if (sk === K_TESLA) { this.arc(t, x0, h, y0, x1, 0.6, y1); continue; }
        const col = TURRET[sk] ?? 0xffffff;
        const ux = (x1 - x0) * inv, uz = (y1 - y0) * inv;
        if (sk === K_MISSILE) {
          // A battery's launch: a flash at the tubes and a gout of smoke back off them; the
          // missiles themselves fly as rockets do.
          this.glow.add(t, x0 + ux * 0.4, h, y0 + uz * 0.4, 0, 0, 0, 0.1, 0xffc070, 0.9, 0.3);
          this.smoke.add(t, x0 - ux * 0.3, h, y0 - uz * 0.3, -ux * 1.2, 0.5, -uz * 1.2, 0.9, 0x9a9a9a, 0.3, 1.1, 0, 1, 0.5);
          continue;
        }
        // The sniper's round leaves from its rifle's muzzle, with the brake's blast.
        const sniper = sk === K_SNIPER, big = sniper, ml = sniper ? SNIPER_MUZZLE : 0.6;
        const sx = sniper ? x0 + ux * ml : x0, sz = sniper ? y0 + uz * ml : y0;
        this.streaks.add(t, sx, h, sz, x1, 0.55, y1, sniper ? 0.3 + dist * 0.01 : 0.08 + dist * 0.006, col, sniper ? 0.05 : 0.06, 0, 0, sniper ? 0.6 : 0.4);
        if (big) this.brake(t, x0, y0, sx, h, sz, ux, uz);
        if (flashes++ < 60) {
          const mx = x0 + ux * ml, mz = y0 + uz * ml;
          if (sk === 6) this.glow.add(t, mx, h, mz, 0, 0, 0, 0.1, 0xffb050, 0.45, 0.2);
          if (sk !== 7) this.muzzle(t, mx, h, mz, ux, uz, sk === 6 ? 1.6 : big ? 2.2 : 1, i, big);
        }
        if (i % 2 === 0) this.impact(t + 0.05, x1, y1);
        continue;
      }
      // Player weapons, from gun height; a shot under an ultimate comes TRACER_ULT on and is
      // red-hot (Dragon's breath burns orange).
      const ult = k >= TRACER_ULT, wk = ult ? k - TRACER_ULT : k;
      const es = EVO_SHOT[rk] ?? (!ult && EVO_SAME[wk] && this.shooterEvo(game, x0, y0, wk) === 2 ? EVO_SAME[wk] : undefined);
      const col = es ? es.col : ult ? (wk === 1 ? 0xff7a1a : 0xff2a1a) : TRACER[wk] ?? 0xffffff;
      if (wk === 6) {
        // The crowbar: a pale sweep across the front, no muzzle, no smoke.
        const a = Math.atan2(y1 - y0, x1 - x0);
        for (let j = -2; j <= 2; j++) {
          const b = a + j * 0.3;
          this.streaks.add(t + Math.abs(j) * 0.01, x0 + Math.cos(b - 0.3) * dist, 1.0, y0 + Math.sin(b - 0.3) * dist,
            x0 + Math.cos(b) * dist, 0.9, y0 + Math.sin(b) * dist, 0.12, ult ? col : 0xdde4ee, 0.07, 0, 0, 0.5, 1, 1.2);
        }
        continue;
      }
      const w = es ? es.w : (wk === 5 ? 0.12 : 0.05) * (ult ? 1.4 : 1);
      const life = (wk === 5 ? 0.25 + dist * 0.01 : 0.06 + dist * 0.004) * (es ? es.life : 1);
      // The Rifle evolved into Anti-Materiel is the AWM: its round and its flash, soft and
      // bigger, come from its muzzle in the survivor's hands (the hero draws no flash of its own
      // for it).
      const awm = wk === RIFLE && this.shooterEvo(game, x0, y0, RIFLE) === 1, am = awm ? this.heroMuzzle?.(x0, y0, this.muzzleAt) ?? null : null;
      const sx = am ? am.x : x0, sy = am ? am.y : 1.12, sz = am ? am.z : y0;
      this.streaks.add(t, sx, sy, sz, x1, 0.55, y1, life, col, w, 0, 0, es ? es.frac : wk === 5 ? 0.25 : 0.4, 1, es ? es.bright : 1.4);
      // The Sixth Bullet's heavy round and the Anti-Materiel round have a pale core down the line.
      if (rk === TRACER_SIXTH || rk === TRACER_AM) this.streaks.add(t, sx, sy, sz, x1, 0.55, y1, life * 0.7, 0xfff8e0, w * 0.35, 0, 0, 1, 1, 1.25);
      if (rk === TRACER_HELL && i % 3 === 0) {
        // Hellfire's rounds throw embers where they strike.
        this.glow.add(t + life * 0.8, x1, 0.6, y1, (Math.random() - 0.5) * 1.2, 1 + Math.random(), (Math.random() - 0.5) * 1.2, 0.35, i % 2 ? 0xff6a10 : 0xffc040, 0.16, 0.04, 6);
      }
      if (wk === 5) {
        // A Tank Buster's rocket burns clean, a thin pale trail; the plain one's is grey.
        if (rk === TRACER_BUSTER) this.smoke.add(t, x0, 1.1, y0, 0, 0.4, 0, 0.5, 0xc8c0b0, 0.15, 0.45, 0, 1, 0.35);
        else this.smoke.add(t, x0, 1.1, y0, 0, 0.6, 0, 0.8, 0x8a8478, 0.3, 0.9, 0, 1, 0.45);
      }
      const ux = (x1 - x0) * inv, uz = (y1 - y0) * inv;
      if (awm) {
        const ml = AWM_HERO_MUZZLE;
        const mx = am ? am.x : x0 + ux * ml, my = am ? am.y : 1.12, mz = am ? am.z : y0 + uz * ml;
        this.glow.add(t, mx + ux * 0.1, my, mz + uz * 0.1, ux * 0.4, 0, uz * 0.4, 0.06, 0xffc070, 0.35, 0.15);
        this.muzzle(t, mx, my, mz, ux, uz, MUZZLE[wk] * 1.3, 0, true);
      } else if (rk === TRACER_CANNON || rk === TRACER_SLUG) {
        // The Hand Cannon and the slug: a big gun's flash every shot, with a gout of fire.
        const mx = x0 + ux * 0.4, mz = y0 + uz * 0.4;
        this.glow.add(t, mx + ux * 0.1, 1.12, mz + uz * 0.1, ux * 0.5, 0, uz * 0.5, 0.07, 0xffc070, 0.4, 0.15);
        this.muzzle(t, mx, 1.12, mz, ux, uz, MUZZLE[wk] * (es?.flash ?? 1), 0, true);
      } else if (flashes++ < 80) {
        this.muzzle(t, x0 + ux * 0.4, 1.12, y0 + uz * 0.4, ux, uz, (MUZZLE[wk] ?? 1) * (es?.flash ?? 1), i);
      }
      // A spent case kicked out to the right of the gun, glinting as it tumbles down.
      if (wk !== 5 && casings++ < 40 && (i % 2 === 0 || wk === 1 || wk === 3)) {
        const v = 1.2 + Math.random() * 0.8;
        this.bits.add(t, x0 + ux * 0.2, 1.1, y0 + uz * 0.2, -uz * v - ux * 0.4, 1.6 + Math.random(), ux * v - uz * 0.4, 0.42,
          wk === 1 ? 0x8a2a1a : 0xb08a3a, 0.06, 0.05, 11);
      }
      if (i % 2 === 0) this.impact(t + life * 0.8, x1, y1);
    }
    for (let i = 0; i < f.nBlasts; i++) this.blast(t, f.bX[i], f.bY[i], Math.max(0.5, f.bR[i]), f.bKind[i]);
    for (let i = 0; i < f.nDeaths; i++) {
      const k = f.dKind[i], def = game.welcome?.creeps[k];
      const r = def ? def.radius : 0.45;
      const x = f.dX[i], y = f.dY[i];
      this.decals.add(t, x + (Math.random() - 0.5) * 0.2, 0.07, y + (Math.random() - 0.5) * 0.2, 0, 0, 0, 30, CREEP_GORE[k % CREEP_GORE.length],
        r * (1.1 + Math.random() * 0.4), r * (1.3 + Math.random() * 0.4), 0, 1, 0.9);
      if (i < 120) {
        for (let j = 0; j < 4; j++) {
          this.bits.add(t, x, 0.5 + Math.random() * 0.4, y, (Math.random() - 0.5) * 3.5, 1.5 + Math.random() * 2.5, (Math.random() - 0.5) * 3.5, 0.45,
            CREEP_GORE[(k + j) % CREEP_GORE.length], 0.09, 0.07, 12);
        }
      }
    }
  }

  // A creep's blow landing in front of it: chips and grit off whatever it hit, and for the
  // big ones a ring of dust where the fists come down.
  blow(x: number, y: number, kind: number, heading: number, radius: number): void {
    if (kind === 4 || kind === 6) return; // a spitter's and a hurler's blows are thrown, drawn as tracers
    const t = this.now();
    const c = Math.cos(heading), s = Math.sin(heading);
    const ix = x + c * radius * 1.15, iy = y + s * radius * 1.15;
    const big = kind === 3 || kind === 9 || radius > 1.2; // a brute's or a mauler's fists, or a boss's
    if (big) {
      this.rings.add(t, ix, 0.1, iy, 0, 0, 0, 0.45, 0xa89a7a, 0.2, radius * 1.7, 0, 1, 0.8, 1);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + Math.random() * 0.5, v = 1.5 + Math.random() * 1.5;
        this.dust.add(t, ix, 0.15, iy, Math.cos(a) * v, 0.4 + Math.random() * 0.6, Math.sin(a) * v, 0.6 + Math.random() * 0.3, 0x9a8c70, 0.25, 0.6, 0, 1, 0.7);
      }
    }
    for (let k = 0; k < (big ? 6 : 3); k++) {
      const a = heading + Math.PI + (Math.random() - 0.5) * 2.4, v = 1 + Math.random() * 2;
      this.bits.add(t, ix, 0.5 + Math.random() * 0.4, iy, Math.cos(a) * v, 1.5 + Math.random() * 2, Math.sin(a) * v, 0.35, 0x5a5040, 0.06, 0.05, 9);
    }
  }

  // An arm torn off: a spray of blood and a splash on the ground.
  gib(x: number, y: number): void {
    const t = this.now();
    for (let k = 0; k < 6; k++) {
      const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 2;
      this.bits.add(t, x, 0.9, y, Math.cos(a) * v, 1.5 + Math.random() * 2, Math.sin(a) * v, 0.45, k ? 0x5a1810 : 0x8a6a5a, k ? 0.08 : 0.14, 0.07, 12);
    }
    this.decals.add(t, x + (Math.random() - 0.5) * 0.6, 0.07, y + (Math.random() - 0.5) * 0.6, 0, 0, 0, 30, 0x52160e, 0.35, 0.5, 0, 1, 0.9);
  }

  // A round striking: a puff of dust and a chip or two flying off whatever it hit.
  private impact(t: number, x: number, y: number): void {
    this.dust.add(t, x, 0.5, y, 0, 0.4, 0, 0.35, 0x9a8c70, 0.1, 0.3, 0, 1, 0.7);
    for (let j = 0; j < 2; j++) {
      const a = Math.random() * 6.283, v = 1 + Math.random() * 1.5;
      this.bits.add(t, x, 0.55, y, Math.cos(a) * v, 1.5 + Math.random() * 1.5, Math.sin(a) * v, 0.3, j ? 0x5a1810 : 0x6a5e48, 0.05, 0.05, 10);
    }
  }

  // The sniper's muzzle blast: a fireball at the brake, its ports throwing jets of fire and
  // smoke out either side and a little back, and the blast kicking up dust off the tower's
  // platform and the ground round its foot. Every shot, whatever the light: it is a big gun.
  private brake(t: number, tx: number, ty: number, x: number, y: number, z: number, dx: number, dz: number): void {
    // The fireball holds a sixth of a second, long enough to be seen by day.
    this.glow.add(t, x + dx * 0.2, y, z + dz * 0.2, dx * 0.6, 0, dz * 0.6, 0.17, 0xffb050, 0.6, 0.3);
    this.stars.add(t, x + dx * 0.15, y, z + dz * 0.15, 0, 0, 0, 0.1, 0xffe0a0, 0.9, 0.4, 0, 1, 1, 1.2);
    for (const side of [-1, 1]) {
      const px = -dz * side, pz = dx * side;
      this.streaks.add(t, x, y, z, x + px * 0.6 - dx * 0.15, y + 0.04, z + pz * 0.6 - dz * 0.15, 0.07, 0xf0a040, 0.1, 0, 0, 1.3, 1, 1.1);
      for (let k = 0; k < 3; k++) {
        // Smoke has no drag: a puff goes v * life, under a tile.
        const v = 0.6 + Math.random() * 0.5, b = -0.25 + Math.random() * 0.3;
        this.smoke.add(t + k * 0.02, x, y, z, (px + dx * b) * v, 0.2 + Math.random() * 0.2, (pz + dz * b) * v, 0.7 + Math.random() * 0.2, 0x9a948a, 0.12, 0.45 + Math.random() * 0.15, 0, 1, 0.45);
      }
    }
    this.smoke.add(t + 0.02, x + dx * 0.2, y, z + dz * 0.2, dx * 0.7, 0.25, dz * 0.7, 0.9, 0x8a8680, 0.15, 0.55, 0, 1, 0.4);
    // Dust shaken off the platform, and blown off the ground under the muzzle and round the foot.
    for (let k = 0; k < 5; k++) {
      const a = Math.random() * 6.283;
      this.dust.add(t, tx + Math.cos(a) * 0.4, SNIPER_DECK + 0.06, ty + Math.sin(a) * 0.4, Math.cos(a) * 0.8, 0.3, Math.sin(a) * 0.8, 0.6, 0x9a8c70, 0.12, 0.4, 0, 1, 0.6);
    }
    for (let k = 0; k < 8; k++) {
      // Out to about two tiles: drag stops a puff v / 1.6 from where it starts.
      const a = Math.atan2(dz, dx) + (Math.random() - 0.5) * 2.4, r = 0.4 + Math.random() * 0.5, v = 0.6 + Math.random() * 0.8;
      this.dust.add(t + 0.04, tx + Math.cos(a) * r, 0.15, ty + Math.sin(a) * r, Math.cos(a) * v, 0.4 + Math.random() * 0.4, Math.sin(a) * v, 0.8 + Math.random() * 0.4, 0x8a7a5c, 0.25, 0.8, 0, 1, 0.5);
    }
  }

  // The evolution of weapon wk that a shot from (x0, y0) came from: that of whoever stands there
  // with it in hand, 0 if nobody does. A shot does not say who fired it, so this asks who is
  // standing where it starts.
  private shooterEvo(game: Game, x0: number, y0: number, wk: number): number {
    const f = game.cur;
    for (let j = 0; j < f.nPlayers; j++) {
      const p = f.players[j];
      if (p.cur === wk && (p.x - x0) ** 2 + (p.y - y0) ** 2 < 0.36) return p.evo[wk];
    }
    return 0;
  }

  // A muzzle flash: a star at the barrel, a short tongue of fire forward, a puff of smoke and
  // a warm light pulse from the pool. Small by day, bigger at dusk and in storms. soft: a big
  // gun's (the AWM's, the sniper's), its tongue longer and wider.
  private muzzle(t: number, x: number, y: number, z: number, dx: number, dz: number, size: number, i: number, soft = false): void {
    const d = this.dark;
    if (d < 0.05 && i % 3) return;
    // Two or three frames: a pale star a few pixels across, then a smaller orange one, and a
    // short tongue of fire forward; bigger in the dark, where it lights things.
    const s = size * (0.55 + 0.6 * d);
    const fx = x + dx * 0.12, fz = z + dz * 0.12;
    this.stars.add(t, fx, y, fz, 0, 0, 0, 0.035, 0xf8c060, s * (0.4 + Math.random() * 0.15), s * 0.3, 0, 1, 1, 1.2);
    this.stars.add(t + 0.03, fx + dx * 0.05, y, fz + dz * 0.05, 0, 0, 0, 0.03, 0xe0782a, s * 0.25, s * 0.18);
    this.streaks.add(t, x, y, z, x + dx * (soft ? 0.5 : 0.35) * s, y, z + dz * (soft ? 0.5 : 0.35) * s, 0.04, 0xf0a040, (soft ? 0.09 : 0.06) * s, 0, 0, 1, 1, 1.1);
    if (t - this.lastSmoke > 0.04) {
      this.lastSmoke = t;
      this.smoke.add(t + 0.03, x + dx * 0.3, y, z + dz * 0.3, dx * 0.4, 0.5, dz * 0.4, 0.6, 0x8a8478, 0.08 * size, 0.35 * size, 0, 1, 0.35);
    }
    if (d < 0.1) return;
    // One light per shot, round the pool; a busy pool skips shots instead of flickering wildly.
    const k = this.nextLight;
    if (this.lightLeft[k] > 0.02) return;
    this.nextLight = (k + 1) % LIGHTS;
    const l = this.lights[k];
    l.position.set(x + dx * 0.4, y + 0.3, z + dz * 0.4);
    this.lightLeft[k] = 0.06;
    this.lightPeak[k] = (3 + 6 * d) * size * (0.8 + Math.random() * 0.4);
  }

  private arc(t: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    // A jagged bolt: a few segments with random kinks, plus a faint wide glow.
    const n = 5;
    let px = x0, py = y0, pz = z0;
    for (let s = 1; s <= n; s++) {
      const u = s / n;
      const j = s === n ? 0 : 0.45;
      const nx = x0 + (x1 - x0) * u + (Math.random() - 0.5) * j, ny = y0 + (y1 - y0) * u + (Math.random() - 0.5) * j, nz = z0 + (z1 - z0) * u + (Math.random() - 0.5) * j;
      this.streaks.add(t, px, py, pz, nx, ny, nz, 0.2, 0x8a50ff, 0.3, 0, 0, 1.3, 1, 0.6);
      this.streaks.add(t, px, py, pz, nx, ny, nz, 0.2, 0xe8d0ff, 0.07, 0, 0, 1.3, 1, 1.6);
      px = nx; py = ny; pz = nz;
    }
    this.glow.add(t, x1, y1, z1, 0, 0, 0, 0.15, 0xc8a0ff, 0.4, 0.15);
  }

  // An arc web's jump: a heavier violet bolt than a coil's that crackles, a thin second bolt a
  // beat later on a new path, and a spark on what it reached; the crossing jumps make the web.
  private arcWeb(t: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const n = 6;
    for (let k = 0; k < 2; k++) {
      const tk = t + k * 0.07;
      let px = x0, py = y0, pz = z0;
      for (let s = 1; s <= n; s++) {
        const u = s / n;
        const j = s === n ? 0 : 0.6;
        const nx = x0 + (x1 - x0) * u + (Math.random() - 0.5) * j, ny = y0 + (y1 - y0) * u + Math.random() * j * 0.5, nz = z0 + (z1 - z0) * u + (Math.random() - 0.5) * j;
        if (k === 0) this.streaks.add(tk, px, py, pz, nx, ny, nz, 0.28, 0xa040ff, 0.3, 0, 0, 1.3, 1, 0.7);
        this.streaks.add(tk, px, py, pz, nx, ny, nz, 0.28, 0xf4e8ff, 0.08, 0, 0, 1.3, 1, 1.8);
        px = nx; py = ny; pz = nz;
      }
    }
    this.glow.add(t, x1, y1, z1, 0, 0, 0, 0.25, 0xc070ff, 0.5, 0.2);
    for (let j = 0; j < 3; j++) this.glow.add(t, x1, y1, z1, (Math.random() - 0.5) * 5, Math.random() * 3, (Math.random() - 0.5) * 5, 0.25, 0xffffff, 0.1, 0.02, 10);
  }

  // A legendary's cut, drawn the way a big blade reads at pixel scale: a crescent swept across
  // its reach over a few frames (an outer smear and a hot core), the side it sweeps from
  // turning about each swing, with what the blade leaves behind: blood off a katana, grit and
  // embers off a greatsword, a crater where a follow-through lands.
  private slashFlip = false;
  private legend(t: number, k: number, x0: number, y0: number, x1: number, y1: number, dist: number): void {
    const a = Math.atan2(y1 - y0, x1 - x0);
    if (k === TRACER_FLASH) { this.flashCut(t, x0, y0, x1, y1, dist); return; }
    if (k === TRACER_MOON) {
      // Moonlit Edge: a pale crescent flying out the whole reach, thinning as it goes.
      for (let s = 0; s < 6; s++) {
        const r = 1.2 + (dist - 1.2) * s / 5, ts = t + s * 0.035;
        this.crescent(ts, x0, y0, a, r, 0.38, 0.9, 0.2, 0x5a8cff, 0.32 * (1 - s / 7), 0.6, true);
        this.crescent(ts, x0, y0, a, r, 0.42, 0.9, 0.16, 0xbfe6ff, 0.12 * (1 - s / 7), 1.6, true);
      }
      this.glow.add(t + 0.2, x1, 0.9, y1, 0, 0.2, 0, 0.3, 0xa8d8ff, 1.2, 0.2, 0, 1, 1, 1.1);
      return;
    }
    const kat = k === TRACER_KATANA || k === TRACER_KATANA_ULT;
    const ult = k === TRACER_KATANA_ULT || k === TRACER_GREAT_ULT;
    const follow = k === TRACER_FOLLOW;
    this.slashFlip = !this.slashFlip;
    const half = kat ? (ult ? 1.05 : 0.8) : 1.2, r = dist * 0.85;
    if (kat) {
      // Steel, then a crimson smear behind it; a pair a beat apart under Crimson Tempest.
      this.crescent(t, x0, y0, a, r * 0.92, half, 1.0, 0.2, ult ? 0xff1a2a : 0xb0101c, ult ? 0.36 : 0.22, 0.9, this.slashFlip);
      this.crescent(t, x0, y0, a, r, half, 1.05, 0.12, 0xf8faff, 0.06, 1.8, this.slashFlip);
      if (ult) this.crescent(t + 0.06, x0, y0, a + 0.25, r * 1.08, half, 1.15, 0.22, 0xff4050, 0.3, 1.1, !this.slashFlip);
      // Blood flung off the edge, falling.
      for (let j = 0; j < (ult ? 8 : 4); j++) {
        const b = a + (Math.random() - 0.5) * half * 2, s = r * (0.7 + Math.random() * 0.4);
        this.bits.add(t + 0.03, x0 + Math.cos(b) * s, 1.0, y0 + Math.sin(b) * s, Math.cos(b) * 2.5, 1.5 + Math.random() * 2, Math.sin(b) * 2.5,
          0.4 + Math.random() * 0.2, j % 2 ? 0x5a1410 : 0x8a2a1a, 0.12, 0.05, 12, 1, 1, 0.9);
      }
      return;
    }
    // The greatsword: a heavy, slower smear, bone-white at its heart (gold and embers for a
    // cut under an ultimate, which the greatsword's Worldsplitter no longer sends).
    const core = ult ? 0xfff0b0 : 0xfff6e4, outer = ult ? 0xff9a20 : 0xc8b490;
    this.crescent(t, x0, y0, a, r * 0.9, half, follow ? 1.5 : 1.0, 0.3, outer, 0.42, 0.7, this.slashFlip, 0.5);
    this.crescent(t, x0, y0, a, r, half, follow ? 1.6 : 1.1, 0.2, core, 0.1, 1.6, this.slashFlip, 0.5);
    if (ult) {
      for (let j = 0; j < 10; j++) {
        const b = a + (Math.random() - 0.5) * half * 2, s = r * Math.random();
        this.glow.add(t + 0.05, x0 + Math.cos(b) * s, 0.8, y0 + Math.sin(b) * s, Math.cos(b), 2 + Math.random() * 2, Math.sin(b),
          0.6 + Math.random() * 0.3, j % 2 ? 0xff7a1a : 0xffd060, 0.14, 0.03, -1, 1, 1, 1.3);
      }
    }
    // Grit kicked off the ground along the arc.
    for (let j = 0; j < 4; j++) {
      const b = a + (Math.random() - 0.5) * half * 2;
      this.dust.add(t + 0.08, x0 + Math.cos(b) * r, 0.2, y0 + Math.sin(b) * r, Math.cos(b) * 0.8, 0.6, Math.sin(b) * 0.8, 0.6, 0x8a7a5c, 0.25, 0.6, 0, 1, 0.5);
    }
    if (!follow && !ult) return;
    // A follow-through comes down in front: the ground cracks and jumps, a ring of dust rolls out.
    const qx = x0 + Math.cos(a) * dist * 0.7, qy = y0 + Math.sin(a) * dist * 0.7, tq = t + 0.07;
    this.rings.add(tq, qx, 0.12, qy, 0, 0, 0, 0.45, 0xe8dcc0, 0.3, 2.6, 0, 1, 1, 1.1);
    this.glow.add(tq, qx, 0.4, qy, 0, 0, 0, 0.12, 0xfff0d0, 1.6, 0.6, 0, 1, 1, 1.2);
    this.decals.add(tq, qx, 0.067, qy, 0, 0, 0, 8, 0x2a2018, 0.7, 0.9, 0, 1, 0.7);
    for (let j = 0; j < 10; j++) {
      const b = Math.random() * 6.28, sp = 1.5 + Math.random() * 3;
      this.bits.add(tq, qx, 0.2, qy, Math.cos(b) * sp, 3 + Math.random() * 3, Math.sin(b) * sp, 0.5 + Math.random() * 0.2, j % 2 ? 0x6a5a40 : 0x9a8a66, 0.16, 0.1, 14, 1, 1, 0.5);
    }
    for (let j = 0; j < 6; j++) {
      const b = j / 6 * 6.28;
      this.dust.add(tq, qx + Math.cos(b) * 0.5, 0.25, qy + Math.sin(b) * 0.5, Math.cos(b) * 3, 0.4, Math.sin(b) * 3, 0.8, 0x9a8a6c, 0.4, 1.2, 0, 1, 0.55);
    }
  }

  // The crowbar's Home Run: one wide, flat smear of hot iron (all the way round for Bonebreaker),
  // a white crack of a star where it connects, sparks spraying out the way it went and grit
  // kicked off the ground along the arc.
  private homeRun(t: number, round: boolean, x0: number, y0: number, x1: number, y1: number, dist: number): void {
    const a = Math.atan2(y1 - y0, x1 - x0), half = round ? Math.PI : 1.35, r = dist * 0.85;
    this.slashFlip = !this.slashFlip;
    this.crescent(t, x0, y0, a, r * 0.9, half, 0.8, 0.26, 0xff8a2a, 0.36, 0.8, this.slashFlip, round ? 0.12 : 0.07);
    this.crescent(t, x0, y0, a, r, half, 0.85, 0.16, 0xfff4dc, 0.12, 1.8, this.slashFlip, round ? 0.12 : 0.07);
    const hx = x0 + Math.cos(a) * r, hy = y0 + Math.sin(a) * r, th = t + 0.05;
    this.glow.add(th, hx, 0.9, hy, 0, 0, 0, 0.1, 0xffffff, 1.4, 0.4, 0, 1, 1, 1.3);
    this.rings.add(th, hx, 0.9, hy, 0, 0, 0, 0.22, 0xfff0c0, 0.12, 1.6, 0, 1, 1, 1.2);
    for (let j = 0; j < 14; j++) {
      const b = a + (Math.random() - 0.5) * (round ? 6.28 : 1.6), sp = 4 + Math.random() * 5;
      this.glow.add(th, hx, 0.9, hy, Math.cos(b) * sp, 1.5 + Math.random() * 3, Math.sin(b) * sp,
        0.3 + Math.random() * 0.25, j % 3 ? 0xffc040 : 0xfff6d0, 0.07, 0.02, 14, 1, 1, 1.1);
    }
    for (let j = 0; j < 6; j++) {
      const b = a + (Math.random() - 0.5) * half * 2;
      this.dust.add(t + 0.06, x0 + Math.cos(b) * r, 0.2, y0 + Math.sin(b) * r, Math.cos(b) * 1.5, 0.5, Math.sin(b) * 1.5, 0.7, 0x8a7a5c, 0.3, 0.8, 0, 1, 0.5);
    }
  }

  // A crescent of streaks across a sweep of half each side of angle a at radius r round (x, y),
  // laid down one after another over sweep seconds from one side (rev: the other), at height h.
  private crescent(t: number, x: number, y: number, a: number, r: number, half: number, h: number, life: number, hex: number,
    width: number, bright: number, rev: boolean, sweep = 0.06): void {
    const n = 7;
    for (let j = 0; j < n; j++) {
      const u0 = j / n, u1 = (j + 1) / n;
      const b0 = a + (rev ? 1 : -1) * half * (1 - 2 * u0), b1 = a + (rev ? 1 : -1) * half * (1 - 2 * u1);
      // Thinner towards both tips, the arc dipping a little as it crosses.
      const w = width * (0.35 + Math.sin(Math.PI * (u0 + u1) / 2) * 0.65);
      const r0 = r * (0.9 + 0.1 * Math.sin(Math.PI * u0)), r1 = r * (0.9 + 0.1 * Math.sin(Math.PI * u1));
      this.streaks.add(t + u0 * sweep, x + Math.cos(b0) * r0, h - 0.15 * u0, y + Math.sin(b0) * r0, x + Math.cos(b1) * r1, h - 0.15 * u1, y + Math.sin(b1) * r1,
        life, hex, w, 0, 0, 0.5, 1, bright);
    }
  }

  // Flash Draw: one line drawn the whole way at once, a row of afterimages along it, and the
  // cuts landing a beat later all down its length, each spraying blood.
  private flashCut(t: number, x0: number, y0: number, x1: number, y1: number, dist: number): void {
    this.streaks.add(t, x0, 1.0, y0, x1, 1.0, y1, 0.6, 0xb0101c, 0.4, 0, 0, 0.5, 1, 0.8);
    this.streaks.add(t, x0, 1.0, y0, x1, 1.0, y1, 0.45, 0xffffff, 0.08, 0, 0, 0.5, 1, 2.2);
    const n = Math.max(2, Math.round(dist / 1.2));
    const a = Math.atan2(y1 - y0, x1 - x0);
    for (let j = 0; j <= n; j++) {
      const u = j / n, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u;
      this.glow.add(t + u * 0.05, x, 0.9, y, 0, 0, 0, 0.35, 0xdfe8ff, 0.9, 0.2, 0, 1, 1, 0.55);
      if (j === 0 || j === n) continue;
      // The delayed cuts: an X across the line, then blood.
      const td = t + 0.22 + u * 0.08;
      for (const s of [-1, 1]) {
        const b = a + s * 0.9;
        this.streaks.add(td, x - Math.cos(b) * 0.6, 1.3, y - Math.sin(b) * 0.6, x + Math.cos(b) * 0.6, 0.5, y + Math.sin(b) * 0.6, 0.18, 0xffe8ec, 0.07, 0, 0, 0.5, 1, 1.8);
      }
      for (let k = 0; k < 3; k++) {
        const b = Math.random() * 6.28;
        this.bits.add(td, x, 0.9, y, Math.cos(b) * 1.5, 2 + Math.random() * 2, Math.sin(b) * 1.5, 0.45, k % 2 ? 0x5a1410 : 0x8a2a1a, 0.14, 0.05, 12, 1, 1, 0.9);
      }
    }
    this.flashLight(x1, 1.2, y1, 30);
  }

  // Worldsplitter slammed into the ground: the blade driven down just ahead of the survivor in
  // a white-hot flash, then the shockwave going out every way to its reach (x0, y0 to x1, y1 is
  // the survivor to that reach the way they face): rings of light and dust rolling out, the
  // ground heaved up in a ring that travels with it, and grit flung out all round.
  private splitCut(t: number, x0: number, y0: number, x1: number, y1: number, dist: number): void {
    const a = Math.atan2(y1 - y0, x1 - x0), c = Math.cos(a), s = Math.sin(a), r = Math.max(dist, 1);
    const bx = x0 + c * 0.9, bz = y0 + s * 0.9;
    this.streaks.add(t, bx, 2.8, bz, bx, 0.05, bz, 0.22, 0xfff4d0, 0.32, 0, 0, 1, 1, 2.2);
    this.flashLight(bx, 1.5, bz, 80);
    this.glow.add(t, bx, 0.6, bz, 0, 0, 0, 0.25, 0xfff0d0, 3.5, 1.2, 0, 1, 1, 1.5);
    this.rings.add(t, x0, 0.14, y0, 0, 0, 0, 0.45, 0xfff0d0, 0.5, r, 0, 1, 1, 1.5);
    this.rings.add(t + 0.04, x0, 0.12, y0, 0, 0, 0, 0.6, 0xff8a30, 0.4, r * 1.05, 0, 1, 1, 1.1);
    this.rings.add(t + 0.08, x0, 0.1, y0, 0, 0, 0, 0.8, 0x9a8a6c, 0.4, r * 1.15, 0, 1, 1, 0.7);
    this.spheres.add(t, x0, 0.2, y0, 0, 0, 0, 0.3, 0xffc070, 0.4, r * 0.5, 0, 0.5, 0.18, 1);
    const n = 28;
    for (let j = 0; j < n; j++) {
      const b = (j + Math.random() * 0.5) / n * 6.283, cb = Math.cos(b), sb = Math.sin(b);
      // The heave travelling out: slabs thrown up at a few steps along each bearing, later the
      // further out, and dust rolling at the front.
      for (const u of [0.25, 0.55, 0.9]) {
        const x = x0 + cb * r * u, z = y0 + sb * r * u, tj = t + 0.02 + u * 0.16, sp = 1 + Math.random() * 2;
        this.bits.add(tj, x, 0.2, z, cb * sp, 3 + Math.random() * 4 * (1.2 - u), sb * sp,
          0.55 + Math.random() * 0.3, (j + Math.round(u * 4)) % 2 ? 0x5a4a34 : 0x8a7a5a, 0.24, 0.16, 16, 1, 1, 0.5);
      }
      if (j % 2 === 0) this.dust.add(t + 0.15, x0 + cb * r * 0.95, 0.3, y0 + sb * r * 0.95, cb * 2, 0.6, sb * 2, 1.1, 0x9a8a6c, 0.7, 1.7, 0, 1, 0.6);
      if (j % 3 === 0) this.glow.add(t, bx, 0.4, bz, cb * 6, 2 + Math.random() * 3, sb * 6, 0.5, 0xff8a20, 0.3, 0.1, 6, 1, 1, 1.3);
    }
  }

  private blast(t: number, x: number, y: number, r: number, kind: number): void {
    switch (kind) {
      case BlastKind.Buster: {
        // A Tank Buster's burst: tight, hard and bright, its force spent on the one creep. A
        // white-hot flash, a small hard ball, sparks driven out flat, a thin ring and a small
        // scorch; no boiling fire and little smoke, against the rocket's big dirty one.
        this.flashLight(x, 1, y, 10);
        this.stars.add(t, x, 0.8, y, 0, 0, 0, 0.08, 0xfff4d0, r * 1.4, r * 0.5, 0, 1, 1, 1.25);
        this.spheres.add(t, x, 0.4, y, 0, 0, 0, 0.14, 0xffe8a0, r * 0.2, r * 0.55, 0, 0.9, 1, 1.25);
        this.rings.add(t, x, 0.12, y, 0, 0, 0, 0.22, 0xfff0c0, r * 0.3, r * 1.1, 0, 1, 1, 1.2);
        for (let j = 0; j < 14; j++) {
          const a = j / 14 * 6.28 + Math.random() * 0.3, sp = 4 + Math.random() * 4;
          this.glow.add(t, x, 0.5, y, Math.cos(a) * sp, 0.5 + Math.random(), Math.sin(a) * sp, 0.2 + Math.random() * 0.1, j % 2 ? 0xffe080 : 0xfff8e8, 0.12, 0.03, 4, 1, 1, 1.25);
        }
        for (let j = 0; j < 5; j++) {
          const a = Math.random() * 6.28, sp = 2 + Math.random() * 3;
          this.bits.add(t, x, 0.4, y, Math.cos(a) * sp, 2 + Math.random() * 3, Math.sin(a) * sp, 0.5, 0x2e2620, 0.1, 0.08, 14);
        }
        this.smoke.add(t + 0.08, x, 0.5, y, 0, 0.8, 0, 0.9, 0x4a443c, r * 0.3, r * 0.7, 0, 1, 0.5);
        this.decals.add(t, x, 0.065, y, 0, 0, 0, 10, 0x221c14, r * 0.45, r * 0.55, 0, 1, 0.9);
        return;
      }
      case BlastKind.Hell: {
        // A Hellfire flare-up: a creep going up in a small burst of fire that licks out to those
        // round it. A quick orange ball, tongues rising, burning drops flung a short way, a ring
        // of fire along the ground and a wisp of black smoke.
        this.spheres.add(t, x, 0.5, y, 0, 0, 0, 0.25, 0xff6a18, r * 0.2, r * 0.55, 0, 0.8, 1, 1.1);
        this.rings.add(t, x, 0.12, y, 0, 0, 0, 0.35, 0xff7a1a, r * 0.3, r, 0, 1, 1, 1.1);
        for (let j = 0; j < 10; j++) {
          const a = Math.random() * 6.28, d = Math.random() * r * 0.5;
          this.glow.add(t + Math.random() * 0.1, x + Math.cos(a) * d, 0.3, y + Math.sin(a) * d, Math.cos(a) * 0.5, 1.5 + Math.random(), Math.sin(a) * 0.5,
            0.45 + Math.random() * 0.2, j % 3 ? 0xff6a10 : 0xffc040, 0.35, 0.08, -2, 1, 1, 1.2);
        }
        for (let j = 0; j < 8; j++) {
          const a = Math.random() * 6.28, sp = r * (1 + Math.random());
          this.glow.add(t, x, 0.6, y, Math.cos(a) * sp, 2 + Math.random() * 2, Math.sin(a) * sp, 0.5, 0xff7a1a, 0.15, 0.05, 10);
        }
        this.smoke.add(t + 0.15, x, 0.8, y, 0, 1.1, 0, 1.4, 0x221c18, r * 0.25, r * 0.7, 0, 1, 0.5);
        // A small scorch where it went up.
        this.decals.add(t, x, 0.064, y, 0, 0, 0, 10, 0x221810, r * 0.3, r * 0.4, 0, 1, 0.85);
        return;
      }
      case BlastKind.Erupt: {
        // A burst of the fissure: a spurt of molten rock up out of the crack, chunks falling back
        // and a puff of dust. Kept small: three go off every half second.
        this.glow.add(t, x, 0.3, y, 0, 0, 0, 0.16, 0xffb040, r * 0.9, r * 0.3, 0, 1, 1, 1.1);
        this.streaks.add(t, x, 0.1, y, x, 1.4 + Math.random(), y, 0.25, 0xff6a10, 0.3, 0, 0, 0.6, 1, 1.1);
        for (let j = 0; j < 7; j++) {
          const a = Math.random() * 6.28, sp = 0.4 + Math.random() * 1.2;
          this.bits.add(t, x, 0.2, y, Math.cos(a) * sp, 3 + Math.random() * 3, Math.sin(a) * sp, 0.55 + Math.random() * 0.25,
            j % 3 === 0 ? 0xffd060 : j % 3 === 1 ? 0xff5a10 : 0x4a3a2a, 0.16, 0.08, 14, 1, 1, j % 3 === 2 ? 0.5 : 1.1);
        }
        this.dust.add(t + 0.05, x, 0.3, y, 0, 0.5, 0, 0.8, 0x8a7a5c, 0.4, 1.1, 0, 1, 0.45);
        return;
      }
      case BlastKind.Breaker: {
        // Worldbreaker: the whole line going off, a shockwave out to the reach, white-blue
        // lightning crackling over the ground inside it and a thunderclap of a flash.
        this.flashLight(x, 2.5, y, 90);
        this.glow.add(t, x, 1, y, 0, 0, 0, 0.22, 0xe8f0ff, r * 0.6, r * 0.3, 0, 1, 1, 1.1);
        this.rings.add(t, x, 0.15, y, 0, 0, 0, 0.55, 0xeaf2ff, 0.5, r, 0, 1, 1, 1.2);
        this.rings.add(t + 0.06, x, 0.13, y, 0, 0, 0, 0.75, 0x7aa8ff, 0.4, r * 1.15, 0, 1, 1, 1);
        this.rings.add(t + 0.1, x, 0.12, y, 0, 0, 0, 0.9, 0xc8b490, 0.3, r * 1.25, 0, 1, 1, 0.6);
        this.spheres.add(t, x, 0.2, y, 0, 0, 0, 0.35, 0x9ab8ff, r * 0.1, r * 0.45, 0, 0.5, 0.18, 1);
        for (let j = 0; j < 7; j++) {
          // Bolts crawling out over the ground from the line.
          const a = Math.random() * 6.28, len = r * (0.4 + Math.random() * 0.6);
          let px = x, pz = y;
          for (let sg = 1; sg <= 4; sg++) {
            const u = sg / 4, nx = x + Math.cos(a) * len * u + (Math.random() - 0.5) * 0.8, nz = y + Math.sin(a) * len * u + (Math.random() - 0.5) * 0.8;
            this.streaks.add(t + j * 0.02, px, 0.3, pz, nx, 0.3, nz, 0.3, 0x6a8aff, 0.3, 0, 0, 1.3, 1, 0.7);
            this.streaks.add(t + j * 0.02, px, 0.3, pz, nx, 0.3, nz, 0.25, 0xffffff, 0.08, 0, 0, 1.3, 1, 1.8);
            px = nx; pz = nz;
          }
        }
        for (let j = 0; j < 20; j++) {
          const a = Math.random() * 6.28, sp = 3 + Math.random() * 6;
          this.bits.add(t, x, 0.4, y, Math.cos(a) * sp, 2 + Math.random() * 4, Math.sin(a) * sp, 0.4 + Math.random() * 0.3,
            j % 3 ? 0x5a4a34 : 0xd8e4ff, 0.2, 0.08, 14, 1, 1, j % 3 ? 0.5 : 1.3);
        }
        for (let j = 0; j < 10; j++) {
          const a = j / 10 * 6.28;
          this.dust.add(t + 0.05, x + Math.cos(a) * r * 0.3, 0.3, y + Math.sin(a) * r * 0.3, Math.cos(a) * 5, 0.5, Math.sin(a) * 5, 1.2, 0xa8987a, 0.6, 1.8, 0, 1, 0.55);
        }
        this.decals.add(t, x, 0.066, y, 0, 0, 0, 14, 0x16141a, r * 0.3, r * 0.4, 0, 1, 0.6);
        return;
      }
      case BlastKind.Bleed: {
        // Blood loss: a crimson burst straight up out of the creep, a spray falling round it
        // and a pool where it lands.
        this.spheres.add(t, x, 0.8, y, 0, 0, 0, 0.22, 0x8a2a1a, 0.3, 0.8, 0, 0.8, 0.7, 1);
        this.streaks.add(t, x, 0.3, y, x, 2.2, y, 0.3, 0x8a2a1a, 0.12, 0, 0, 0.5);
        this.rings.add(t, x, 0.12, y, 0, 0, 0, 0.4, 0x6a1a12, 0.2, 1.3, 0, 1, 0.6);
        for (let j = 0; j < 18; j++) {
          const a = Math.random() * 6.28, sp = 0.6 + Math.random() * 2;
          this.bits.add(t, x, 1, y, Math.cos(a) * sp, 3 + Math.random() * 4, Math.sin(a) * sp, 0.6 + Math.random() * 0.3, j % 3 ? 0x5a1410 : 0x8a2a1a, 0.09, 0.06, 14);
        }
        this.decals.add(t + 0.3, x, 0.068, y, 0, 0, 0, 20, 0x4a1410, 0.5, 0.9, 0, 1, 0.9);
        return;
      }
      case BlastKind.Crit: {
        // A critical hit: a hot white-gold flash on the creep, a cross of sparks through it
        // and a burst of embers.
        const h = 0.6 + r * 0.5;
        this.glow.add(t, x, h, y, 0, 0, 0, 0.14, 0xfff4c0, r * 1.6, r * 0.6, 0, 1, 1, 1.6);
        for (let j = 0; j < 2; j++) {
          const a = Math.random() * 3.14, c = Math.cos(a) * (0.8 + r * 0.6), s = Math.sin(a) * (0.8 + r * 0.6);
          this.streaks.add(t, x - c, h + 0.2 - j * 0.4, y - s, x + c, h - 0.2 + j * 0.4, y + s, 0.16, 0xffe080, 0.1, 0, 0, 0.5, 1, 1.8);
        }
        for (let j = 0; j < 8; j++) {
          const a = Math.random() * 6.28, sp = 2 + Math.random() * 3;
          this.glow.add(t, x, h, y, Math.cos(a) * sp, 1 + Math.random() * 3, Math.sin(a) * sp, 0.3 + Math.random() * 0.2, 0xffc040, 0.14, 0.04, 8, 1, 1, 1.4);
        }
        return;
      }
      case BlastKind.Skyfall: {
        // Skyfall coming down: a white flash, a shockwave rolling out past the reach, rock
        // thrown up, dust after it, and a crater.
        this.flashLight(x, 1.5, y, 40);
        this.glow.add(t, x, 0.8, y, 0, 0, 0, 0.18, 0xfff8e0, r * 2.2, r, 0, 1, 1, 1.4);
        this.rings.add(t, x, 0.14, y, 0, 0, 0, 0.5, 0xfff0d0, 0.4, r * 1.4, 0, 1, 1, 1.5);
        this.rings.add(t + 0.08, x, 0.12, y, 0, 0, 0, 0.7, 0xc8b490, 0.3, r * 1.9, 0, 1, 1, 0.8);
        this.spheres.add(t, x, 0.1, y, 0, 0, 0, 0.35, 0xe8dcc0, r * 0.2, r * 0.9, 0, 0.5, 0.18, 1);
        this.decals.add(t, x, 0.067, y, 0, 0, 0, 16, 0x1e1812, r * 0.6, r * 0.75, 0, 1, 0.8);
        for (let j = 0; j < 24; j++) {
          const a = Math.random() * 6.28, sp = 2 + Math.random() * 5;
          this.bits.add(t, x + Math.cos(a) * 0.4, 0.3, y + Math.sin(a) * 0.4, Math.cos(a) * sp, 4 + Math.random() * 5, Math.sin(a) * sp,
            0.6 + Math.random() * 0.3, j % 3 ? 0x5a4a34 : 0x9a8a6a, 0.2, 0.14, 16, 1, 1, 0.5);
        }
        for (let j = 0; j < 12; j++) {
          const a = j / 12 * 6.28;
          this.dust.add(t + 0.05, x + Math.cos(a) * r * 0.5, 0.3, y + Math.sin(a) * r * 0.5, Math.cos(a) * 4, 0.5, Math.sin(a) * 4, 1.1, 0xa8987a, 0.5, 1.6, 0, 1, 0.6);
        }
        return;
      }
      case BlastKind.Frost:
        this.rings.add(t, x, 0.12, y, 0, 0, 0, 0.6, 0x7fdcff, r * 0.2, r, 0, 1, 1, 1.2);
        this.spheres.add(t, x, 0.05, y, 0, 0, 0, 0.5, 0x2a6a90, r * 0.3, r, 0, 0.3, 0.2);
        for (let j = 0; j < 8; j++) { const a = Math.random() * 6.28; this.glow.add(t, x + Math.cos(a) * r * 0.5, 0.4, y + Math.sin(a) * r * 0.5, Math.cos(a) * r, 0.5, Math.sin(a) * r, 0.5, 0xcff4ff, 0.3, 0.05); }
        return;
      case BlastKind.Tesla:
        this.glow.add(t, x, 0.7, y, 0, 0, 0, 0.18, 0xd0a8ff, r * 1.4, r * 0.4);
        for (let j = 0; j < 5; j++) this.glow.add(t, x, 0.7, y, (Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6, 0.22, 0xffffff, 0.12, 0.02, 10);
        return;
      case BlastKind.Concussion:
        this.rings.add(t, x, 0.15, y, 0, 0, 0, 0.45, 0xffe6b0, r * 0.3, r * 1.1, 0, 1, 1, 1.3);
        this.spheres.add(t, x, 0.1, y, 0, 0, 0, 0.35, 0x8a7a5a, r * 0.2, r, 0, 0.35, 0.2);
        // The ground scuffed bare where the blow landed.
        this.decals.add(t, x, 0.064, y, 0, 0, 0, 10, 0x3a3226, r * 0.3, r * 0.5, 0, 1, 0.6);
        for (let j = 0; j < 6; j++) this.smoke.add(t, x + (Math.random() - 0.5) * r, 0.3, y + (Math.random() - 0.5) * r, (Math.random() - 0.5), 0.6, (Math.random() - 0.5), 1.1, 0xb8a888, 0.8, 1.8, 0, 1, 0.45);
        return;
      case BlastKind.Loot: {
        // A glint of found loot: a quick flare and sparks rising, gold for a rare find.
        const rare = r >= 1;
        const hex = rare ? 0xffc830 : 0xfff2c0;
        this.stars.add(t, x, 0.9, y, 0, 0.6, 0, 0.3, hex, rare ? 1.2 : 0.8, 0.2, 0, 1, 1, 1.2);
        this.rings.add(t, x, 0.1, y, 0, 0, 0, 0.5, hex, 0.3, rare ? 1.4 : 1, 0, 1, 1, 1);
        for (let j = 0; j < (rare ? 22 : 10); j++) {
          const a = Math.random() * 6.28, s = 0.6 + Math.random() * (rare ? 2.2 : 1.2);
          this.glow.add(t + Math.random() * 0.15, x, 0.6, y, Math.cos(a) * s, 2 + Math.random() * 2.5, Math.sin(a) * s, 0.7 + Math.random() * 0.5,
            j % 3 ? hex : 0xffffff, 0.16, 0.03, 2.5, 1, 1, 1.3);
        }
        return;
      }
      case BlastKind.Ambush:
        // A nest wakes: dust kicked up and a dark puff from inside the ruin.
        this.rings.add(t, x, 0.12, y, 0, 0, 0, 0.6, 0x8a2a1a, 0.4, 2.6, 0, 1, 1, 0.9);
        this.spheres.add(t, x, 0.1, y, 0, 0, 0, 0.5, 0x3a1a12, 0.4, 1.6, 0, 0.5, 0.25, 1);
        for (let j = 0; j < 10; j++) {
          const a = Math.random() * 6.28, s = 0.5 + Math.random() * 1.2;
          this.smoke.add(t + Math.random() * 0.2, x + Math.cos(a) * 0.6, 0.4, y + Math.sin(a) * 0.6, Math.cos(a) * s, 0.5 + Math.random() * 0.6, Math.sin(a) * s,
            1.4 + Math.random() * 0.8, j % 2 ? 0x6a5a44 : 0x2a2420, 0.7, 2.2, 0, 1, 0.6);
        }
        return;
      case BlastKind.Taunt: {
        // A shout: two shockwave rings out to the pull radius, dust kicked up along the way.
        this.rings.add(t, x, 0.14, y, 0, 0, 0, 0.55, 0xff7a30, 0.6, r, 0, 1, 1, 1.2);
        this.rings.add(t + 0.12, x, 0.14, y, 0, 0, 0, 0.55, 0xffc060, 0.4, r * 0.8, 0, 1, 1, 0.8);
        this.spheres.add(t, x, 0.9, y, 0, 0, 0, 0.3, 0xffa050, 0.3, 1.6, 0, 0.5, 0.12, 1);
        for (let j = 0; j < 14; j++) {
          const a = j / 14 * 6.28 + Math.random() * 0.3, s = r * (1.4 + Math.random() * 0.4);
          this.smoke.add(t + Math.random() * 0.1, x + Math.cos(a) * 0.8, 0.3, y + Math.sin(a) * 0.8, Math.cos(a) * s, 0.4, Math.sin(a) * s,
            0.6, 0x8a7a5a, 0.4, 1.1, 0, 1, 0.35);
        }
        return;
      }
      case BlastKind.Bile: {
        // A sac of bile bursting, or a broodmother splitting open: a green splash thrown wide
        // and a sour cloud.
        this.spheres.add(t, x, 0.3, y, 0, 0, 0, 0.35, 0x8a9a30, r * 0.2, r * 0.8, 0, 0.6, 0.45, 1);
        this.rings.add(t, x, 0.12, y, 0, 0, 0, 0.5, 0xa8e040, r * 0.3, r * 1.1, 0, 1, 1, 1);
        for (let j = 0; j < 18; j++) {
          const a = Math.random() * 6.28, s = 1 + Math.random() * r * 1.4;
          this.glow.add(t, x, 0.5, y, Math.cos(a) * s, 2 + Math.random() * 3, Math.sin(a) * s, 0.5 + Math.random() * 0.3, j % 3 ? 0x8ad020 : 0xd0ff70, 0.2, 0.08, 12);
        }
        for (let j = 0; j < 5; j++) this.smoke.add(t + Math.random() * 0.1, x + (Math.random() - 0.5) * r, 0.5, y + (Math.random() - 0.5) * r, 0, 0.6, 0, 1.6, 0x5a6a22, 0.7, 2, 0, 1, 0.4);
        return;
      }
      case BlastKind.Overload: {
        // The generator overloading: a violet shockwave out to its reach and lightning from the
        // dome down into the ground all round.
        this.rings.add(t, x, 0.2, y, 0, 0, 0, 0.9, 0xc8a0ff, 1, r, 0, 1, 1, 1.6);
        this.rings.add(t + 0.1, x, 0.2, y, 0, 0, 0, 0.8, 0xffffff, 0.8, r * 0.85, 0, 0.8, 1, 0.9);
        this.spheres.add(t, x, 1.5, y, 0, 0, 0, 0.5, 0xb080ff, 1, 4, 0, 0.6, 0.15, 1);
        for (let j = 0; j < 40; j++) {
          const a = Math.random() * 6.28, s = r * (0.3 + Math.random() * 0.7);
          this.glow.add(t + Math.random() * 0.3, x + Math.cos(a) * s, 0.4, y + Math.sin(a) * s, 0, 3 + Math.random() * 3, 0,
            0.35, j % 3 ? 0xd0a8ff : 0xffffff, 0.35, 0.05, 6);
        }
        // Where the bolts went in, the ground is burnt in spots.
        for (let j = 0; j < 6; j++) {
          const a = Math.random() * 6.28, s = r * (0.35 + Math.random() * 0.55);
          this.decals.add(t + Math.random() * 0.3, x + Math.cos(a) * s, 0.064, y + Math.sin(a) * s, 0, 0, 0, 14, 0x1a1420, 0.3, 0.55, 0, 1, 0.85);
        }
        return;
      }
      case BlastKind.Napalm: {
        // A napalm missile bursting: a sticky orange fireball, burning gobs thrown out to land
        // round it, a scorch, and the ground there burning on for a few seconds, flames
        // licking up here and there under a column of black smoke.
        this.flashLight(x, 1.2, y, 14);
        this.spheres.add(t, x, 0.3, y, 0, 0, 0, 0.5, 0xff5a10, r * 0.3, r * 1.1, 0, 0.7, 1, 1.1);
        this.spheres.add(t, x, 0.4, y, 0, 0, 0, 0.3, 0xffd060, r * 0.2, r * 0.6, 0, 0.9, 1, 0.9);
        this.rings.add(t, x, 0.12, y, 0, 0, 0, 0.5, 0xff7a1a, r * 0.3, r * 1.3, 0, 1, 1, 1.1);
        for (let j = 0; j < 16; j++) {
          const a = Math.random() * 6.28, s = r * (0.8 + Math.random() * 1.4);
          this.glow.add(t, x, 0.5, y, Math.cos(a) * s, 3 + Math.random() * 3, Math.sin(a) * s, 0.55 + Math.random() * 0.2, j % 3 ? 0xff7a1a : 0xffd060, 0.3, 0.12, 14);
        }
        this.decals.add(t, x, 0.066, y, 0, 0, 0, 10, 0x1a120c, r * 0.9, r * 1.1, 0, 1, 0.8);
        for (let j = 0; j < 60; j++) {
          const a = Math.random() * 6.28, s = Math.sqrt(Math.random()) * r * 1.1;
          this.glow.add(t + 0.2 + Math.random() * 2.8, x + Math.cos(a) * s, 0.15, y + Math.sin(a) * s, (Math.random() - 0.5) * 0.4, 1.2 + Math.random() * 1.6, (Math.random() - 0.5) * 0.4,
            0.45 + Math.random() * 0.35, j % 3 ? 0xff6a10 : 0xffc040, 0.5, 0.08, -2, 1, 1, 1.2);
        }
        for (let j = 0; j < 7; j++) {
          this.smoke.add(t + 0.15 + j * 0.35, x + (Math.random() - 0.5) * r, 0.8, y + (Math.random() - 0.5) * r, (Math.random() - 0.5) * 0.4, 1.3, (Math.random() - 0.5) * 0.4,
            2 + Math.random(), 0x221c18, r * 0.4, r * 1.4, 0, 1, 0.55);
        }
        return;
      }
      case BlastKind.Bell: {
        // The bell tolling: slow bronze rings rolling out over the land, one a stroke.
        for (let j = 0; j < 4; j++) {
          this.rings.add(t + j * 0.9, x, 0.2, y, 0, 0, 0, 2.6, 0xe0b050, 0.5, r, 0, 0.9, 1, 1.4);
          this.rings.add(t + j * 0.9 + 0.08, x, 0.2, y, 0, 0, 0, 2.2, 0xfff0c0, 0.4, r * 0.7, 0, 0.6, 1, 0.8);
        }
        this.spheres.add(t, x, 1.2, y, 0, 0, 0, 0.6, 0xffd070, 0.4, 2.5, 0, 0.5, 0.12, 1);
        return;
      }
      case BlastKind.Mast: {
        // The mast calling: pale rings of static going out from its head and its foot, a spark
        // at the switch.
        for (let j = 0; j < 3; j++) {
          this.rings.add(t + j * 0.6, x, 0.2, y, 0, 0, 0, 2.2, 0xc8e0e8, 0.4, r * 0.6, 0, 0.7, 1, 1.2);
          this.rings.add(t + j * 0.6 + 0.1, x, 12.2, y, 0, 0, 0, 1.6, 0xff6040, 0.35, r * 0.35, 0, 0.6, 1, 0.8);
        }
        this.spheres.add(t, x, 1.0, y, 0, 0, 0, 0.4, 0xd8f0ff, 0.4, 1.8, 0, 0.5, 0.12, 1);
        return;
      }
      case BlastKind.Hulk:
      case BlastKind.Logs: {
        // The hulk landing or the logs going: a thump of dust rolling out low, grit thrown up.
        // The logs' lane is the pile's (the prop lays them down it); the dust stays at the pile.
        const d = kind === BlastKind.Hulk ? r : 2;
        this.rings.add(t, x, 0.15, y, 0, 0, 0, 0.9, 0x9a8a70, d * 0.4, d * 1.6, 0, 0.8, 1, 1);
        for (let j = 0; j < 8; j++) {
          const a = Math.random() * 6.28, sp = 1 + Math.random() * 1.5;
          this.smoke.add(t + j * 0.03, x, 0.4, y, Math.cos(a) * sp, 0.6, Math.sin(a) * sp, 1.6, 0x8a7c66, d * 0.4, d * 0.9, 0, 0.7, 0.5);
        }
        // The hulk leaves the ground pressed and torn where it came down.
        if (kind === BlastKind.Hulk) this.decals.add(t, x, 0.064, y, 0, 0, 0, 20, 0x2e281e, d * 0.5, d * 0.8, 0, 1, 0.7);
        return;
      }
      case BlastKind.Fair: {
        // The midway lit or calling: warm rings going out from the generator.
        for (let j = 0; j < 3; j++) this.rings.add(t + j * 0.5, x, 0.2, y, 0, 0, 0, 2, 0xffd060, 0.4, r * 0.4, 0, 0.7, 1, 1.2);
        this.spheres.add(t, x, 0.8, y, 0, 0, 0, 0.4, 0xffe8a0, 0.4, 1.6, 0, 0.5, 0.12, 1);
        return;
      }
      case BlastKind.Lightning: {
        // A bolt from the sky: a jagged trunk with a branch or two, a white flare, a scorch.
        let px = x + (Math.random() - 0.5) * 6, py = 34, pz = y - 6 + (Math.random() - 0.5) * 4;
        const n = 9;
        for (let sgt = 1; sgt <= n; sgt++) {
          const u = sgt / n, j = sgt === n ? 0 : 1.4 * (1 - u * 0.6);
          const nx = px + (x - px) / (n - sgt + 1) + (Math.random() - 0.5) * j, ny = py - (py - 0.2) / (n - sgt + 1), nz = pz + (y - pz) / (n - sgt + 1) + (Math.random() - 0.5) * j;
          this.streaks.add(t, px, py, pz, nx, ny, nz, 0.35, 0x8aa8ff, 0.7, 0, 0, 1.3, 1, 0.7);
          this.streaks.add(t, px, py, pz, nx, ny, nz, 0.3, 0xffffff, 0.16, 0, 0, 1.3, 1, 2);
          if (sgt > 2 && sgt < n - 1 && Math.random() < 0.3) {
            const bx = nx + (Math.random() - 0.5) * 6, by = ny - 3 - Math.random() * 4, bz = nz + (Math.random() - 0.5) * 6;
            this.streaks.add(t, nx, ny, nz, bx, by, bz, 0.25, 0xd8e0ff, 0.08, 0, 0, 1.3, 1, 1.4);
          }
          px = nx; py = ny; pz = nz;
        }
        this.glow.add(t, x, 1, y, 0, 0, 0, 0.3, 0xe0e8ff, 6, 2, 0, 1, 1, 1.5);
        this.rings.add(t, x, 0.12, y, 0, 0, 0, 0.4, 0xc8d8ff, 0.4, r * 1.6, 0, 1, 1, 1.3);
        for (let j = 0; j < 12; j++) {
          const a = Math.random() * 6.28, sp = 2 + Math.random() * 5;
          this.glow.add(t, x, 0.3, y, Math.cos(a) * sp, 2 + Math.random() * 4, Math.sin(a) * sp, 0.4 + Math.random() * 0.3, j % 2 ? 0xffffff : 0x9ab8ff, 0.15, 0.03, 12);
        }
        for (let j = 0; j < 4; j++) this.smoke.add(t + 0.15, x + (Math.random() - 0.5), 0.4, y + (Math.random() - 0.5), 0, 0.8, 0, 1.8, 0x3a3a3c, 0.5, 1.6, 0, 1, 0.5);
        this.decals.add(t, x, 0.066, y, 0, 0, 0, 20, 0x141414, r * 0.7, r * 0.75, 0, 1, 0.85);
        this.flashLight(x, 3, y, 120);
        return;
      }
      case BlastKind.Revived:
        // Back on their feet: a column of green sparkles rising round them.
        this.rings.add(t, x, 0.12, y, 0, 0, 0, 0.6, 0x60ff90, 0.3, 1.4, 0, 1, 1, 1.2);
        this.glow.add(t, x, 1, y, 0, 0, 0, 0.4, 0x80ffa0, 2.2, 0.4, 0, 1, 1, 0.9);
        for (let j = 0; j < 26; j++) {
          const a = Math.random() * 6.28, d = 0.3 + Math.random() * 0.4;
          this.glow.add(t + Math.random() * 0.5, x + Math.cos(a) * d, 0.1 + Math.random() * 0.4, y + Math.sin(a) * d, Math.cos(a) * 0.2, 2.2 + Math.random() * 2.2, Math.sin(a) * 0.2,
            0.7 + Math.random() * 0.4, j % 3 ? 0x70ff90 : 0xe8fff0, 0.16, 0.04, -0.5, 1, 1, 1.3);
        }
        return;
      case BlastKind.GuardsWake:
        // A guard stirs: a red burst and a snarl of sparks.
        this.rings.add(t, x, 0.12, y, 0, 0, 0, 0.45, 0xff3020, 0.2, 1.3, 0, 1, 1, 1.2);
        this.glow.add(t, x, 1.2, y, 0, 0, 0, 0.3, 0xff3a20, 1.6, 0.3, 0, 1, 1, 1.1);
        for (let j = 0; j < 8; j++) {
          const a = Math.random() * 6.28, sp = 1 + Math.random() * 2;
          this.glow.add(t, x, 1, y, Math.cos(a) * sp, 2 + Math.random() * 2, Math.sin(a) * sp, 0.45, j % 2 ? 0xff4020 : 0xffa080, 0.14, 0.03, 9);
        }
        return;
      default: {
        // An explosion: a flash, chunky tongues of fire boiling up and going to embers, black
        // smoke rolling up after them, earth and debris thrown out and falling back, dust
        // rolling out along the ground and a scorch left behind.
        const big = kind === BlastKind.Airstrike;
        this.spheres.add(t, x, 0.3, y, 0, 0, 0, big ? 0.3 : 0.22, 0xf0a040, r * 0.3, r * 0.75, 0, 0.75, 1, 1.1);
        this.stars.add(t, x, 0.9, y, 0, 0, 0, 0.06, 0xffe8b0, r * 1.4, r * 0.8, 0, 1, 1, 1.2);
        const nf = big ? 14 : 8;
        for (let j = 0; j < nf; j++) {
          const a = Math.random() * 6.28, d = Math.random() * r * 0.6;
          this.glow.add(t + Math.random() * 0.08, x + Math.cos(a) * d, 0.3 + Math.random() * 0.4, y + Math.sin(a) * d, Math.cos(a) * 0.6, 1.2 + Math.random() * 1.2, Math.sin(a) * 0.6,
            0.4 + Math.random() * 0.35, j % 3 ? 0xe0782a : 0xf0b048, r * (0.35 + Math.random() * 0.25), r * 0.12, -1.5);
        }
        for (let j = 0; j < (big ? 7 : 4); j++) {
          this.smoke.add(t + 0.12 + j * 0.05, x + (Math.random() - 0.5) * r * 0.6, 0.6, y + (Math.random() - 0.5) * r * 0.6, (Math.random() - 0.5) * 0.6, 1.1 + Math.random() * 0.5, (Math.random() - 0.5) * 0.6,
            1.6 + Math.random(), j % 2 ? 0x2a2620 : 0x3a342c, r * 0.4, r * 1.1, 0, 1, 0.8);
        }
        const nb = big ? 16 : 9;
        for (let j = 0; j < nb; j++) {
          const a = Math.random() * 6.28, sp = 2.5 + Math.random() * 4;
          this.bits.add(t, x, 0.4, y, Math.cos(a) * sp, 3 + Math.random() * 4, Math.sin(a) * sp, 0.55 + Math.random() * 0.3,
            j % 3 === 0 ? 0xe0902a : j % 3 === 1 ? 0x4a3a28 : 0x2e2620, j % 3 === 0 ? 0.07 : 0.12, 0.08, 14);
        }
        for (let j = 0; j < 8; j++) {
          const a = j / 8 * 6.28;
          this.dust.add(t + 0.04, x + Math.cos(a) * r * 0.4, 0.25, y + Math.sin(a) * r * 0.4, Math.cos(a) * 3, 0.4, Math.sin(a) * 3, 0.9, 0x8a7a5c, r * 0.3, r * 0.8, 0, 1, 0.55);
        }
        this.decals.add(t, x, 0.065, y, 0, 0, 0, 14, 0x221c14, r * 0.8, r * 0.9, 0, 1, 0.9);
      }
    }
  }

  // A flat strip's matrix: centred on (x, y, z), length along the unit direction (c, s), width
  // across it.
  private strip(a: Float32Array, o: number, x: number, y: number, z: number, c: number, s: number, length: number, width: number): void {
    a[o] = c * length; a[o + 1] = 0; a[o + 2] = s * length; a[o + 3] = 0;
    a[o + 4] = 0; a[o + 5] = 1; a[o + 6] = 0; a[o + 7] = 0;
    a[o + 8] = -s * width; a[o + 9] = 0; a[o + 10] = c * width; a[o + 11] = 0;
    a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
  }

  // A borrowed muzzle light for a big flash (lightning).
  private flashLight(x: number, y: number, z: number, peak: number): void {
    const k = this.nextLight;
    this.nextLight = (k + 1) % LIGHTS;
    this.lights[k].position.set(x, y, z);
    this.lights[k].distance = 18;
    this.lightLeft[k] = 0.2; this.lightPeak[k] = peak;
  }

  // Damaged structures smoke; the generator sparks as it fails.
  private damage(game: Game, t: number): void {
    const f = game.cur;
    for (let i = 0; i < f.nStructs; i++) {
      if (!f.sAlive[i]) continue;
      const r = f.sHp[i] / Math.max(1, f.sMaxHp[i]);
      if (r >= 0.5 || Math.random() > (0.5 - r) * 2.4) continue;
      const k = f.sKind[i], w = f.sW[i], h = f.sH[i];
      const x = f.sX[i] + w / 2 + (Math.random() - 0.5) * w * 0.6, z = f.sY[i] + h / 2 + (Math.random() - 0.5) * h * 0.6;
      const top = k === K_CORE ? 2.6 : k === K_ARMORY ? 1.8 : 1.1;
      this.smoke.add(t, x, top, z, 0.3, 1.1 + Math.random() * 0.6, 0.2, 2 + Math.random(), r < 0.25 ? 0x1e1c1a : 0x4a4642, 0.3 * w * 0.5 + 0.2, 0.9 * w * 0.4 + 0.5, 0, 1, 0.5);
      if (r < 0.25 && Math.random() < 0.5) this.glow.add(t, x, top * 0.7, z, (Math.random() - 0.5) * 3, 2 + Math.random() * 2, (Math.random() - 0.5) * 3, 0.4, k === K_CORE ? 0x9ffff0 : 0xffb040, 0.12, 0.03, 10);
    }
  }

  // m, or a mesh like it with room for n. A new mesh, not a bigger buffer in the old one: the
  // renderer binds a mesh's instance matrices once and would never draw the bigger buffer.
  private room(m: THREE.InstancedMesh, n: number): THREE.InstancedMesh {
    if (m.instanceMatrix.count >= n) return m;
    const g = new THREE.InstancedMesh(m.geometry, m.material, Math.max(n, m.instanceMatrix.count * 2));
    g.frustumCulled = false; g.count = 0; g.visible = false;
    g.castShadow = m.castShadow; g.renderOrder = m.renderOrder;
    this.group.remove(m);
    m.dispose();
    this.group.add(g);
    return g;
  }

  // Per render frame: the clock, billboard axes, and the lasting effects.
  update(game: Game, cam: THREE.Camera, dt = 0.016): void {
    const t = this.now();
    this.sec = t;
    for (let k = 0; k < LIGHTS; k++) {
      const left = this.lightLeft[k] = Math.max(0, this.lightLeft[k] - dt);
      const l = this.lights[k];
      l.intensity = left > 0 ? this.lightPeak[k] * Math.min(1, left / 0.04) * (0.8 + Math.random() * 0.4) : 0;
      if (left <= 0) l.distance = 7;
    }
    if (t - this.lastDamage > 0.1) { this.lastDamage = t; this.damage(game, t); }
    this.uNow.value = t;
    this.uRight.value.setFromMatrixColumn(cam.matrixWorld, 0);
    this.uUp.value.setFromMatrixColumn(cam.matrixWorld, 1);

    const f = game.cur;
    // Up to two rings an effect, one of anything else.
    this.lasting = this.room(this.lasting, f.nEffects * 2); this.lastingFire = this.room(this.lastingFire, f.nEffects);
    this.grenades = this.room(this.grenades, f.nEffects); this.acid = this.room(this.acid, f.nEffects); this.sacs = this.room(this.sacs, f.nEffects);
    this.trench = this.room(this.trench, f.nEffects * SPLIT_CRACKS); this.crack = this.room(this.crack, f.nEffects * SPLIT_CRACKS);
    let nr = 0, nf = 0, ng = 0, na = 0, ns = 0, nk = 0;
    const ta = this.trench.instanceMatrix.array as Float32Array, ka = this.crack.instanceMatrix.array as Float32Array;
    const ra = this.lasting.instanceMatrix.array as Float32Array, fa = this.lastingFire.instanceMatrix.array as Float32Array, ga = this.grenades.instanceMatrix.array as Float32Array;
    const aa = this.acid.instanceMatrix.array as Float32Array, sa = this.sacs.instanceMatrix.array as Float32Array;
    const sinceFrame = Math.min(0.1, (performance.now() - game.frameAt) / 1000);
    const spawnFire = t - this.lastNapalm > 0.05;
    if (spawnFire) this.lastNapalm = t;
    for (let i = 0; i < f.nEffects; i++) {
      const k = f.eKind[i], r = Math.max(0.5, f.eR[i]);
      const left = Math.max(0, f.eLeft[i] / 10 - sinceFrame), total = Math.max(0.1, f.eTotal[i] / 10);
      if (k === EffectKind.Grenade) {
        const p = 1 - left / total;
        const x = f.eX0[i] + (f.eX[i] - f.eX0[i]) * p, z = f.eY0[i] + (f.eY[i] - f.eY0[i]) * p;
        const d = Math.hypot(f.eX[i] - f.eX0[i], f.eY[i] - f.eY0[i]);
        const y = 1.1 + 4 * p * (1 - p) * Math.max(1.5, d * 0.35) - p * 0.9;
        writeMatrix(ga, ng++ * 16, x, y, z, t * 9, 1);
        if (spawnFire) this.smoke.add(t, x, y, z, 0, 0.2, 0, 0.6, 0xc8c8c0, 0.15, 0.4, 0, 1, 0.5);
        writeMatrix(ra, nr++ * 16, f.eX[i], 0.1, f.eY[i], 0, r * 0.9);
      } else if (k === EffectKind.Napalm) {
        const s = r * Math.min(1, (total - left) * 4) * (left < 0.5 ? left * 2 : 1);
        writeMatrix(fa, nf++ * 16, f.eX[i], 0.08, f.eY[i], 0, s);
        if (spawnFire) {
          for (let j = 0; j < Math.ceil(r); j++) {
            const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * s;
            this.glow.add(t, f.eX[i] + Math.cos(a) * d, 0.2, f.eY[i] + Math.sin(a) * d, 0, 1.6 + Math.random(), 0, 0.5, Math.random() < 0.5 ? 0xff6a10 : 0xffb030, 0.5, 0.1, -1);
          }
          if (Math.random() < 0.3) this.smoke.add(t, f.eX[i] + (Math.random() - 0.5) * s, 0.8, f.eY[i] + (Math.random() - 0.5) * s, 0, 1.2, 0, 1.6, 0x302820, 0.6, 1.6, 0, 1, 0.35);
        }
      } else if (k === EffectKind.AirTarget) {
        const pulse = 1 + 0.06 * Math.sin(t * 12);
        writeMatrix(ra, nr++ * 16, f.eX[i], 0.12, f.eY[i], 0, r * pulse);
        writeMatrix(ra, nr++ * 16, f.eX[i], 0.12, f.eY[i], 0, r * (left / total) * 0.95 + 0.2);
      } else if (k === EffectKind.Slam) {
        // A brute's or abomination's slam coming: its reach marked, and a ring swelling out to meet it when
        // the fists land. Grit lifts off the ground inside.
        writeMatrix(ra, nr++ * 16, f.eX[i], 0.12, f.eY[i], 0, r);
        writeMatrix(ra, nr++ * 16, f.eX[i], 0.12, f.eY[i], 0, r * (1 - left / total) + 0.15);
        if (spawnFire) for (let j = 0; j < 2; j++) {
          const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * r;
          this.dust.add(t, f.eX[i] + Math.cos(a) * d, 0.1, f.eY[i] + Math.sin(a) * d, 0, 0.8 + Math.random(), 0, 0.5, 0x6a5e48, 0.12, 0.05, 2, 1, 0.8);
        }
      } else if (k === EffectKind.Bile) {
        // A broodmother's sac: where it will burst marked from the moment she rears back, a ring
        // closing in on it; then the sac itself, swollen and dripping, arcing high over to it.
        writeMatrix(ra, nr++ * 16, f.eX[i], 0.12, f.eY[i], 0, r);
        writeMatrix(ra, nr++ * 16, f.eX[i], 0.12, f.eY[i], 0, r * (left / total) * 0.95 + 0.2);
        const flight = Math.max(0.1, total - LOB_WINDUP), p = 1 - left / flight;
        if (p > 0) {
          const d = Math.hypot(f.eX[i] - f.eX0[i], f.eY[i] - f.eY0[i]);
          const x = f.eX0[i] + (f.eX[i] - f.eX0[i]) * p, z = f.eY0[i] + (f.eY[i] - f.eY0[i]) * p;
          const y = 2.6 + 4 * p * (1 - p) * Math.max(2.5, d * 0.45) - p * 2.3;
          writeMatrix(sa, ns++ * 16, x, y, z, t * 4, 1 + 0.12 * Math.sin(t * 17));
          if (spawnFire) this.glow.add(t, x, y - 0.3, z, 0, -1.5, 0, 0.45, 0x9ad030, 0.18, 0.08, 6, 1, 0.8);
        }
      } else if (k === EffectKind.Spit) {
        // A spitter's glob: low and quick, a small sac dripping as it goes, to where its mark
        // stood when it was spat, so it can be seen coming and stepped out of.
        const p = 1 - left / total;
        const d = Math.hypot(f.eX[i] - f.eX0[i], f.eY[i] - f.eY0[i]);
        const x = f.eX0[i] + (f.eX[i] - f.eX0[i]) * p, z = f.eY0[i] + (f.eY[i] - f.eY0[i]) * p;
        const y = 1.1 + 4 * p * (1 - p) * Math.max(0.6, d * 0.12) - p * 0.8;
        writeMatrix(sa, ns++ * 16, x, y, z, t * 9, 0.32);
        if (spawnFire) this.glow.add(t, x, y, z, 0, -0.6, 0, 0.3, 0x9ad030, 0.12, 0.06, 3, 1, 0.8);
        if (left < 0.06) for (let j = 0; j < 5; j++) {
          const a = Math.random() * 6.28;
          this.glow.add(t, f.eX[i], 0.2, f.eY[i], Math.cos(a) * 2, 1.5 + Math.random(), Math.sin(a) * 2, 0.35, 0xa8e040, 0.14, 0.1, 6, 1, 0.8);
        }
      } else if (k === EffectKind.Fissure) {
        // Worldsplitter's cracked ground: cracks running out every way from where the blade bit,
        // opening fast, swelling as each burst goes off and narrowing as it closes; molten drops
        // and smoke rising off them. Each crack's bearing and length are fixed by the spot, so
        // they hold still from frame to frame.
        const cx = f.eX[i], cz = f.eY[i];
        const open = Math.min(1, (total - left) * 6) * Math.min(1, left / 0.4);
        const beat = ((total - left) % 0.5) / 0.5, swell = 1 + 0.35 * Math.max(0, 1 - beat * 4);
        const seed = Math.abs(Math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453);
        for (let j = 0; j < SPLIT_CRACKS; j++) {
          const h = (seed * (j + 1) * 0.618) % 1, a = (j + h * 0.6) / SPLIT_CRACKS * 6.283;
          const len = r * (0.65 + 0.45 * ((h * 7.1) % 1)), c = Math.cos(a), s = Math.sin(a);
          const mx = cx + c * len / 2, mz = cz + s * len / 2;
          this.strip(ta, nk * 16, mx, 0.064, mz, c, s, len + 0.6, 1.1 * Math.max(0.3, open));
          this.strip(ka, nk++ * 16, mx, 0.075, mz, c, s, len, 0.7 * open * swell);
          if (spawnFire && Math.random() < 0.6) {
            const u = Math.random(), x = cx + c * len * u, z = cz + s * len * u;
            this.glow.add(t, x, 0.1, z, (Math.random() - 0.5) * 0.4, 1.2 + Math.random() * 1.6, (Math.random() - 0.5) * 0.4,
              0.5 + Math.random() * 0.3, Math.random() < 0.6 ? 0xff6a10 : 0xffc040, 0.14, 0.04, 2, 1, 1, 1.1);
          }
        }
        if (spawnFire && Math.random() < 0.35) {
          const a = Math.random() * 6.283, d = Math.random() * r;
          this.smoke.add(t, cx + Math.cos(a) * d, 0.5, cz + Math.sin(a) * d, 0, 0.9, 0, 1.6, 0x2e2622, 0.5, 1.4, 0, 1, 0.35);
        }
      } else if (k === EffectKind.Acid) {
        // The pool a sac leaves: seething green, bubbles bursting on it and a sour haze off it.
        const s = r * Math.min(1, (total - left) * 5) * (left < 0.8 ? left / 0.8 : 1);
        writeMatrix(aa, na++ * 16, f.eX[i], 0.07, f.eY[i], 0, s);
        if (spawnFire) {
          const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * s;
          this.glow.add(t, f.eX[i] + Math.cos(a) * d, 0.12, f.eY[i] + Math.sin(a) * d, 0, 0.5 + Math.random() * 0.5, 0, 0.35, Math.random() < 0.5 ? 0xa8e040 : 0x6aa020, 0.14, 0.22, 0, 1, 0.8);
          if (Math.random() < 0.25) this.smoke.add(t, f.eX[i] + (Math.random() - 0.5) * s, 0.4, f.eY[i] + (Math.random() - 0.5) * s, 0, 0.7, 0, 1.4, 0x6a7a2a, 0.5, 1.4, 0, 1, 0.25);
        }
      }
    }
    // Each is written afresh from its first instance every frame: only those n go up, and one
    // with none is hidden, so three does no work on it.
    const done = (m: THREE.InstancedMesh, n: number) => {
      m.count = n; m.visible = n > 0;
      if (!n) return;
      m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, n * 16); m.instanceMatrix.needsUpdate = true;
    };
    done(this.lasting, nr); done(this.lastingFire, nf); done(this.grenades, ng); done(this.acid, na); done(this.sacs, ns);
    done(this.trench, nk); done(this.crack, nk);
    for (const p of [this.glow, this.smoke, this.streaks, this.spheres, this.rings, this.decals, this.stars, this.dust, this.bits]) p.flush(t);
  }

  // A team ping: three rings rippling out wide, brighter than a command ping, so it reads
  // across the screen.
  teamPing(x: number, y: number, hex: number): void {
    const t = this.sec;
    for (let k = 0; k < 3; k++) this.rings.add(t + k * 0.22, x, 0.12, y, 0, 0, 0, 0.8, hex, 0.4, 2.6, 0, 1, 1, 1.6);
  }

  // Green marker smoke rising off a supply crate.
  crateSmoke(x: number, y: number): void {
    const t = this.sec;
    this.smoke.add(t, x + 0.3, 0.8, y + 0.3, 0.25 + Math.random() * 0.2, 1.4 + Math.random() * 0.5, (Math.random() - 0.5) * 0.3, 3.2, 0x58c84a, 0.35, 1.8, 0, 1, 0.55);
  }

  // Rotor wash under a helicopter, strength 0..1 (by how low it hangs): a ring of dust bursting
  // out along the ground and rolling up at its edge as it slows, grit and torn grass flung out,
  // and the ground darkening where the air pushes down. Over water it is spray. Call it every
  // render frame; it spawns by dt so the cloud stays even at any frame rate.
  rotorWash(game: Game, x: number, y: number, strength: number, dt: number): void {
    if (strength <= 0.02) return;
    const t = this.sec, tile = game.tile(Math.floor(x), Math.floor(y));
    const wet = tile === Tile.Water;
    const cols = wet ? WASH_SPRAY : tile === Tile.Sand ? WASH_SAND : tile === Tile.Grass ? WASH_GRASS : tile === Tile.Tree ? WASH_WOOD : WASH_DIRT;
    const pick = () => cols[(Math.random() * cols.length) | 0];
    const n = (k: number) => { const v = k * dt * strength; return Math.floor(v) + (Math.random() < v % 1 ? 1 : 0); };
    // The ground sheet: low, fast and swirling with the rotor, slowing as it spreads.
    for (let j = n(260); j > 0; j--) {
      const a = Math.random() * 6.283, r0 = 0.6 + Math.random() * 1.6;
      const c = Math.cos(a), s = Math.sin(a), v = 7 + Math.random() * 6, swirl = 2.2;
      this.dust.add(t, x + c * r0, 0.15 + Math.random() * 0.25, y + s * r0, c * v - s * swirl, 0.3 + Math.random() * 0.6, s * v + c * swirl,
        1.4 + Math.random() * 1.1, pick(), 0.6 + Math.random() * 0.4, 2.8 + Math.random() * 2.4, 0.25, 1, (wet ? 0.32 : 0.38) * (0.6 + 0.4 * strength));
    }
    // The rolling wall: puffs that start out near the edge and lift as the sheet stalls.
    for (let j = n(45); j > 0; j--) {
      const a = Math.random() * 6.283, r0 = 3 + Math.random() * 2.5;
      const c = Math.cos(a), s = Math.sin(a), v = 3 + Math.random() * 2;
      this.dust.add(t, x + c * r0, 0.4, y + s * r0, c * v, 0.4 + Math.random() * 0.5, s * v,
        2.6 + Math.random() * 1.4, pick(), 1.2, 3.8 + Math.random() * 2.2, -0.35, 1, (wet ? 0.28 : 0.34) * strength);
    }
    // Grit, leaves and torn grass, flung out and falling back.
    if (!wet) for (let j = n(40); j > 0; j--) {
      const a = Math.random() * 6.283, r0 = 0.5 + Math.random() * 2, c = Math.cos(a), s = Math.sin(a), v = 9 + Math.random() * 8;
      this.dust.add(t, x + c * r0, 0.1, y + s * r0, c * v, 2 + Math.random() * 3, s * v,
        0.6 + Math.random() * 0.5, tile === Tile.Grass && Math.random() < 0.6 ? 0x4f6a2a : 0x3e3426, 0.1, 0.07, 9, 1, 1);
    }
    // The ground under the rotor: pressure rings rippling out over grass or water.
    if (t - this.lastWash > 0.22 && strength > 0.3) {
      this.lastWash = t;
      this.decals.add(t, x, 0.04, y, 0, 0, 0, 0.9, wet ? 0xbcd2dc : 0x2a2a1e, 1.5, 6.5, 0, 1, 0.16 * strength);
      if (wet) this.rings.add(t, x, 0.06, y, 0, 0, 0, 1.1, 0x9ab4c0, 1.2, 6, 0, 1, 0.5, 0.6);
    }
  }

  // The feedback's scene effects (feel/scene.ts, docs/game-feel.md). Each is a burst of a few
  // dozen instances from the pools at most, played once per moment, which the moment's cooldown
  // already throttles: a horde of them costs nothing more than the pools' caps.

  // A boss going down, r its radius: a shock ring rolling out low, a second burst of rock and
  // dust a beat later as the body hits the ground, and the ground left scorched and torn.
  bossDeath(x: number, y: number, r: number, heavy: boolean): void {
    const t = this.now(), k = heavy ? 1.25 : 1;
    // Unlit puffs read pale against the shaded ground: the dust is kept a step darker than the
    // ground it comes off, and broken up, not a neat ring of discs.
    this.rings.add(t, x, 0.14, y, 0, 0, 0, 0.55, 0x8a7a5c, r * 0.5, r * 3 * k, 0, 1, 0.9, 1);
    for (let j = 0; j < 9; j++) {
      const a = j / 9 * 6.28 + Math.random() * 0.6, sp = 2 + Math.random() * 2.5, d = r * (0.4 + Math.random() * 0.4);
      this.dust.add(t + 0.03 + Math.random() * 0.05, x + Math.cos(a) * d, 0.2, y + Math.sin(a) * d, Math.cos(a) * sp, 0.3 + Math.random() * 0.3, Math.sin(a) * sp, 0.8 + Math.random() * 0.4,
        j % 2 ? 0x5e5240 : 0x4e4436, r * (0.2 + Math.random() * 0.15), r * (0.6 + Math.random() * 0.3), 0, 1, 0.5);
    }
    // The body coming down: the second burst, debris thrown up and a low dark cloud.
    const t2 = t + 0.28;
    for (let j = 0; j < 16; j++) {
      const a = Math.random() * 6.28, sp = 1.5 + Math.random() * 3.5;
      this.bits.add(t2, x + Math.cos(a) * r * 0.4, 0.3, y + Math.sin(a) * r * 0.4, Math.cos(a) * sp, 3 + Math.random() * 4, Math.sin(a) * sp, 0.6 + Math.random() * 0.3,
        j % 3 === 0 ? 0x4a1810 : j % 3 === 1 ? 0x5a4a34 : 0x2e2620, 0.16, 0.1, 15);
    }
    for (let j = 0; j < 5; j++) {
      const a = Math.random() * 6.28, d = r * Math.random() * 0.6;
      this.smoke.add(t2 + j * 0.05, x + Math.cos(a) * d, 0.5, y + Math.sin(a) * d, Math.cos(a) * 0.5, 0.7 + Math.random() * 0.4, Math.sin(a) * 0.5,
        1.4 + Math.random() * 0.6, j % 2 ? 0x3a342c : 0x2a2620, r * 0.3, r * 0.9, 0, 1, 0.5);
    }
    this.decals.add(t, x, 0.069, y, 0, 0, 0, 30, 0x1e1812, r * 1.1, r * 1.4, 0, 1, 0.9);
    this.decals.add(t2, x + (Math.random() - 0.5) * r, 0.071, y + (Math.random() - 0.5) * r, 0, 0, 0, 30, 0x3a0e0a, r * 0.6, r * 0.9, 0, 1, 0.9);
  }

  // A structure set down, w tiles wide: dust puffing out round its foot as it lands, after drop
  // seconds (its fall).
  landing(x: number, y: number, w: number, drop: number): void {
    const t = this.now() + drop, h = w * 0.5;
    for (let j = 0; j < 10; j++) {
      const a = j / 10 * 6.28 + Math.random() * 0.4, sp = 1.6 + Math.random() * 1.2;
      this.dust.add(t, x + Math.cos(a) * h, 0.15, y + Math.sin(a) * h, Math.cos(a) * sp, 0.25 + Math.random() * 0.3, Math.sin(a) * sp,
        0.6 + Math.random() * 0.3, j % 2 ? 0x6a5e48 : 0x5a5040, 0.22 + w * 0.06, 0.5 + w * 0.15, 0, 1, 0.65);
    }
    for (let j = 0; j < 5; j++) {
      const a = Math.random() * 6.28;
      this.bits.add(t, x + Math.cos(a) * h, 0.1, y + Math.sin(a) * h, Math.cos(a) * 1.5, 1.5 + Math.random(), Math.sin(a) * 1.5, 0.35, 0x5a5040, 0.06, 0.05, 10);
    }
  }

  // A structure struck, w wide and top high: a few chips off it and a wisp of grit.
  chips(x: number, y: number, w: number, top: number, n: number): void {
    const t = this.now();
    for (let j = 0; j < n; j++) {
      const a = Math.random() * 6.28, sp = 1.2 + Math.random() * 1.8, hy = top * (0.3 + Math.random() * 0.5);
      this.bits.add(t, x + Math.cos(a) * w * 0.4, hy, y + Math.sin(a) * w * 0.4, Math.cos(a) * sp, 1.5 + Math.random() * 1.5, Math.sin(a) * sp, 0.4 + Math.random() * 0.15,
        j % 3 === 0 ? 0xb0a488 : j % 3 === 1 ? 0x8a6a48 : 0x5e5a48, 0.11, 0.08, 12);
    }
    // A spark off the plate: fresh breaks read pale and hot against a dark hull.
    this.glow.add(t, x + (Math.random() - 0.5) * w * 0.5, top * 0.6, y + (Math.random() - 0.5) * w * 0.5, (Math.random() - 0.5) * 3, 1.5 + Math.random(), (Math.random() - 0.5) * 3,
      0.25, 0xffd080, 0.12, 0.04, 8, 1, 1, 1.2);
    this.dust.add(t, x, top * 0.5, y, 0, 0.3, 0, 0.45, 0x5e5444, 0.2, 0.45, 0, 1, 0.55);
  }

  // A structure knocked down, w wide and top high: its pieces thrown out, dust rolling off the
  // fall and a short column of smoke.
  wreck(x: number, y: number, w: number, top: number): void {
    const t = this.now();
    for (let j = 0; j < 14; j++) {
      const a = Math.random() * 6.28, sp = 1.5 + Math.random() * 3;
      this.bits.add(t, x, top * (0.3 + Math.random() * 0.6), y, Math.cos(a) * sp, 2 + Math.random() * 3.5, Math.sin(a) * sp, 0.55 + Math.random() * 0.3,
        j % 3 === 0 ? 0x5e5a48 : j % 3 === 1 ? 0x3a3a34 : 0x6a4a30, j % 4 ? 0.1 : 0.18, 0.08, 14);
    }
    for (let j = 0; j < 8; j++) {
      const a = j / 8 * 6.28, sp = 1.8 + Math.random();
      this.dust.add(t + 0.05, x + Math.cos(a) * w * 0.4, 0.2, y + Math.sin(a) * w * 0.4, Math.cos(a) * sp, 0.3, Math.sin(a) * sp, 0.9 + Math.random() * 0.3,
        0x6a5e48, 0.3 + w * 0.1, 0.7 + w * 0.2, 0, 1, 0.6);
    }
    for (let j = 0; j < 4; j++) {
      this.smoke.add(t + 0.1 + j * 0.12, x + (Math.random() - 0.5) * w * 0.4, top * 0.6, y + (Math.random() - 0.5) * w * 0.4, 0.15, 1.3 + Math.random() * 0.4, 0.1,
        1.6 + Math.random() * 0.5, j % 2 ? 0x2a2622 : 0x3e3a34, 0.3 + w * 0.1, 0.8 + w * 0.2, 0, 1, 0.55);
    }
  }

  // Something raised a level, w wide and top high: a few pale pixels rising off it. small: a
  // survivor's, fewer and closer.
  rise(x: number, y: number, w: number, top: number, small: boolean): void {
    const t = this.now(), n = small ? 8 : 14;
    for (let j = 0; j < n; j++) {
      const a = Math.random() * 6.28, d = w * (0.25 + Math.random() * 0.3);
      this.glow.add(t + Math.random() * 0.3, x + Math.cos(a) * d, top * (0.3 + Math.random() * 0.5), y + Math.sin(a) * d, 0, 1.4 + Math.random() * 1.2, 0,
        0.7 + Math.random() * 0.3, j % 3 ? 0xf0d890 : 0xfff4d8, small ? 0.13 : 0.17, 0.08, -0.5, 1, 1, 1.2);
    }
  }

  // This player's survivor hurt (big: gone down): grit and a spark or two thrown off the body,
  // outward and low, so the figure itself stays clear.
  bodyBurst(x: number, y: number, amount: number, big: boolean): void {
    const t = this.now(), n = big ? 12 : Math.min(8, 3 + Math.round(amount * 4));
    for (let j = 0; j < n; j++) {
      const a = Math.random() * 6.28, sp = 1.8 + Math.random() * 1.8;
      this.bits.add(t, x + Math.cos(a) * 0.3, 0.6 + Math.random() * 0.4, y + Math.sin(a) * 0.3, Math.cos(a) * sp, 1.2 + Math.random() * 1.5, Math.sin(a) * sp, 0.35 + Math.random() * 0.15,
        j % 3 === 0 ? 0x6a2016 : 0x6a5e48, 0.07, 0.05, 11);
    }
    if (big) {
      for (let j = 0; j < 8; j++) {
        const a = j / 8 * 6.28, sp = 1.6 + Math.random() * 0.8;
        this.dust.add(t, x + Math.cos(a) * 0.3, 0.15, y + Math.sin(a) * 0.3, Math.cos(a) * sp, 0.2, Math.sin(a) * sp, 0.7, 0x5e5444, 0.25, 0.6, 0, 1, 0.6);
      }
    } else this.dust.add(t, x, 0.3, y, 0, 0.3, 0, 0.35, 0x5e5444, 0.15, 0.4, 0, 1, 0.5);
  }

  // This player's ultimate going off: a ring out along the ground from the survivor and dust
  // kicked up after it.
  ultRing(x: number, y: number): void {
    const t = this.now();
    this.rings.add(t, x, 0.13, y, 0, 0, 0, 0.45, 0xffc860, 0.3, 3.2, 0, 1, 1, 1.15);
    this.rings.add(t + 0.06, x, 0.12, y, 0, 0, 0, 0.6, 0x9a8a6c, 0.3, 2.6, 0, 1, 1, 0.8);
    for (let j = 0; j < 9; j++) {
      const a = j / 9 * 6.28 + Math.random() * 0.6, sp = 2 + Math.random() * 1.6;
      this.dust.add(t + 0.03 + Math.random() * 0.05, x + Math.cos(a) * 0.4, 0.15, y + Math.sin(a) * 0.4, Math.cos(a) * sp, 0.3, Math.sin(a) * sp, 0.6 + Math.random() * 0.3,
        j % 2 ? 0x5e5240 : 0x4e4436, 0.18 + Math.random() * 0.1, 0.45 + Math.random() * 0.25, 0, 1, 0.5);
    }
  }

  // A wave held: one slow, quiet ring going out from the generator.
  calm(x: number, y: number): void {
    const t = this.now();
    this.rings.add(t, x, 0.15, y, 0, 0, 0, 1.8, 0x8a9478, 1.2, 6, 0, 1, 0.6, 0.6);
  }

  // A one-off ground ping at a commanded point.
  ping(x: number, y: number, hex: number): void {
    const t = this.sec;
    this.rings.add(t, x, 0.1, y, 0, 0, 0, 0.5, hex, 0.9, 0.15, 0, 1, 1, 1.3);
    this.rings.add(t + 0.08, x, 0.1, y, 0, 0, 0, 0.42, hex, 0.6, 0.1, 0, 1, 1, 1.1);
  }
}
