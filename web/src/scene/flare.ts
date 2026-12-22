import * as THREE from 'three/webgpu';
import { abs, clamp, float, floor, hash, instanceIndex, length, mix, mrt, output, positionGeometry, pow, step, time, uniform, uv, vec3, vec4 } from 'three/tsl';
import { EffectKind } from '../protocol';
import type { Game } from '../state';
import type { Effects } from './effects';
import { painted } from './paint';
import { merge, part } from './util';
import { uFogAmt } from './weather';

// Burning flares (EffectKind.Flare): the stick on the ground, its flame, sparks and thin smoke,
// a small hot pool on the ground round it inside a wide, paler one, and a glow in the air that
// nothing hazes, so it is seen through weather fog. How many there are, where, and what they
// put in sight is the host's.

// Real lights: this many, always in the scene so one lit never recompiles a shader, for the
// flares nearest the view target. Every other flare has all the rest.
const LIGHTS = 2, COLOR = 0xff7856, BRIGHT = 34, HIGH = 3.4;
// Drawn at once at most: the host lets 16 burn (flareMost).
const MOST = 16;
// Seconds it dies down over at its end, and flares up over when it is lit.
const DYING = 5, LIGHTING = 0.35;
// How its light falls as it dies: its strength k to this power (fow.ts's glow too), so it is
// plainly weaker at 3 s and nearly out at 1. What it puts in sight stays the host's.
export const FADE = 1.6;
// The stick's length and radius; the flame's width and height; the hot pool's size on the
// ground; the glow's in the air, and how much wider thick weather fog spreads it. In metres.
const LONG = 0.62, THICK = 0.075, FLAME_W = 0.32, FLAME_H = 0.44, HOT = 5.2, GLOW = 1.9, GLOW_FOG = 3.2;

// A flare as the ground's haze needs it (FogOfWar.flares): where, how far its light goes and
// how strong it is, 0..1.
export interface FlarePool { x: number; y: number; r: number; k: number }

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color();

// The stick along +x, its hot end there: the three sides that show and its two ends.
function stick(): THREE.BufferGeometry {
  const a = -0.75 * Math.PI, w = 1.5 * Math.PI;
  const body = new THREE.CylinderGeometry(THICK, THICK, LONG, 3, 1, true, a, w);
  const end = (y: number, turn: number) => new THREE.CircleGeometry(THICK, 3, turn > 0 ? -0.25 * Math.PI : 0.75 * Math.PI, w).rotateX(turn * Math.PI / 2).translate(0, y, 0);
  const g = merge([part(body, 0xffffff), part(end(LONG / 2, -1), 0xffffff), part(end(-LONG / 2, 1), 0xffffff)]);
  // Upright, its open side is at -z; laid down it is underneath.
  return g.rotateX(-Math.PI / 2).rotateY(Math.PI / 2);
}

export class Flares {
  private lights = Array.from({ length: LIGHTS }, () => new THREE.PointLight(COLOR, 0, 20, 1));
  private stick: THREE.InstancedMesh; private flame: THREE.InstancedMesh; private pool: THREE.InstancedMesh; private halo: THREE.InstancedMesh;
  private all: THREE.InstancedMesh[];
  // How dark it is, 0..1: what burns is drawn brighter by as much as the dusk's grade takes.
  private uDark = uniform(0);
  // When each was first drawn, by its spot, on the update's own clock.
  private lit = new Map<string, number>();
  private clock = 0;
  private spawned = 0;

  constructor(scene: THREE.Scene) {
    // A new number for each flare, n times a second.
    const flick = (n: number) => hash(floor(time.mul(n)).add(float(instanceIndex).mul(37)));
    const body = painted(new THREE.MeshLambertNodeMaterial());
    // Red, its cold end capped in black.
    body.colorNode = mix(vec3(0.02, 0.014, 0.01), vec3(0.323, 0.023, 0.012), step(-LONG * 0.3, positionGeometry.x));
    this.stick = new THREE.InstancedMesh(stick(), body, MOST);

    // The flame: a tongue facing the camera that leaps and sways in steps, white in a pink rim.
    // It writes depth, or the stick's outline would be drawn over it, and is drawn last, over
    // its own smoke. Its rim is so far past full red that the shade of it the outline pass draws
    // round it (retro.ts) is still red: the flame's own edge, not ink.
    const fm = new THREE.MeshBasicNodeMaterial();
    const up = uv().y.div(flick(13).mul(0.4).add(0.6)), sway = flick(9).sub(0.5).mul(0.5).mul(up);
    const wide = pow(up.add(0.05), 0.5).mul(clamp(float(1).sub(up), 0, 1)).mul(1.1);
    const out = abs(uv().x.sub(0.5).add(sway)).div(wide.add(0.001));
    const heat = float(1).sub(out).sub(up.mul(0.45));
    fm.colorNode = mix(vec3(7, 0.45, 0.25), vec3(2.6, 2.1, 1.6), step(0.32, heat)).mul(this.uDark.add(1));
    fm.opacityNode = step(out, 1);
    fm.alphaTestNode = float(0.5);
    fm.fog = false; fm.transparent = true; fm.depthWrite = true;
    fm.mrtNode = mrt({ output, normal: vec4(0, 0, 0, 0) });
    this.flame = new THREE.InstancedMesh(new THREE.PlaneGeometry(FLAME_W, FLAME_H).translate(0, FLAME_H / 2, 0), fm, MOST);

    // Light laid over what is drawn: the ground's own colour times it (the hot pool, so its
    // mottle stays), or added to it (the glow in the air). Both fall smoothly to nothing.
    const near = clamp(float(1).sub(length(uv().sub(0.5)).mul(2)), 0, 1), beat = flick(11).mul(0.16).add(0.84);
    const light = (c: THREE.Node<'vec3'>, src: THREE.BlendingSrcFactor) => {
      const m = new THREE.MeshBasicNodeMaterial();
      m.colorNode = c.mul(beat);
      m.transparent = true; m.depthWrite = false; m.fog = false;
      m.blending = THREE.CustomBlending; m.blendSrc = src; m.blendDst = THREE.OneFactor;
      m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor;
      // Blended into the normals too, which leaves them as they were: by default three would
      // write these over them, and the outline pass lose every fold under the light.
      const to = mrt({ output, normal: vec4(0, 0, 0, 0) });
      to.setBlendMode('normal', new THREE.BlendMode(THREE.MaterialBlending));
      m.mrtNode = to;
      return m;
    };
    // The instance colour dims a dying one.
    const flat = new THREE.PlaneGeometry(HOT, HOT).rotateX(-Math.PI / 2);
    this.pool = new THREE.InstancedMesh(flat, light(vec3(3.4, 2.5, 2.5).mul(near.mul(near)).mul(this.uDark.mul(0.6).add(0.4)), THREE.DstColorFactor), MOST);
    this.halo = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), light(vec3(1, 0.34, 0.22).mul(pow(near, 3)).mul(mix(float(0.5), float(0.65), uFogAmt)), THREE.OneFactor), MOST);
    this.pool.renderOrder = 1; this.halo.renderOrder = 3; this.flame.renderOrder = 4;
    this.all = [this.stick, this.flame, this.pool, this.halo];
    for (const o of this.all) { o.name = 'flare'; o.frustumCulled = false; o.count = 0; o.visible = false; scene.add(o); }
    for (const o of [this.pool, this.halo]) o.setColorAt(0, C.setScalar(1));
    for (const l of this.lights) scene.add(l);
  }

  // Per render frame, after the effects: lays out the flares, lights the ones nearest the view
  // target tx, tz, and returns what the haze needs. dark: how dark it is, 0..1.
  update(game: Game, fx: Effects, cam: THREE.Camera, dt: number, tx: number, tz: number, dark: number): FlarePool[] {
    const f = game.cur, t = this.clock += dt, since = Math.min(0.1, (performance.now() - game.frameAt) / 1000);
    const pools: FlarePool[] = [], seen = new Set<string>();
    // Twentieths of a second of fire to put out: more than one after a slow frame.
    const spawn = Math.min(4, Math.floor((t - this.spawned) / 0.05));
    if (spawn > 0) this.spawned = t;
    this.uDark.value = dark;
    for (let i = 0; i < f.nEffects && pools.length < MOST; i++) {
      if (f.eKind[i] !== EffectKind.Flare) continue;
      const x = f.eX[i], y = f.eY[i], key = `${x},${y}`, left = Math.max(0, f.eLeft[i] / 10 - since);
      seen.add(key);
      if (!this.lit.has(key)) this.lit.set(key, t);
      // Dying, it sputters: down in lurches, not a smooth fade.
      const end = Math.min(1, left / DYING), sputter = end < 1 ? 0.75 + 0.25 * Math.sin(t * 23 + x) * Math.sin(t * 7.3) : 1;
      const k = Math.min(1, (t - this.lit.get(key)!) / LIGHTING) * end * sputter;
      const n = pools.push({ x, y, r: f.eR[i], k }) - 1;
      const yaw = (x * 12.9 + y * 78.2) % (2 * Math.PI);
      M.compose(P.set(x, THICK, y), Q.setFromAxisAngle(UP, yaw), S.setScalar(1));
      this.stick.setMatrixAt(n, M);
      const hx = x + Math.cos(yaw) * LONG / 2, hz = y - Math.sin(yaw) * LONG / 2, bright = k ** FADE;
      // A little towards the camera, in front of the stick's end.
      P.set(0, 0, 0.12).applyQuaternion(cam.quaternion);
      M.compose(P.set(P.x + hx, P.y + 0.04, P.z + hz), cam.quaternion, S.setScalar(0.35 + 0.65 * k));
      this.flame.setMatrixAt(n, M);
      M.compose(P.set(hx, 0.05, hz), Q.identity(), S.setScalar(0.5 + 0.5 * k));
      this.pool.setMatrixAt(n, M);
      // Its own radius towards the camera, or the ground would cut off its lower half; and
      // round the flame, not the stick.
      const size = (GLOW + GLOW_FOG * uFogAmt.value) * (0.4 + 0.6 * k);
      P.set(0, 0, 1).applyQuaternion(cam.quaternion).multiplyScalar(size / 2);
      M.compose(P.set(P.x + hx, P.y + 0.4, P.z + hz), cam.quaternion, S.setScalar(size));
      this.halo.setMatrixAt(n, M);
      C.setScalar(bright);
      this.pool.setColorAt(n, C); this.halo.setColorAt(n, C);
      for (let j = 0; j < spawn; j++) this.burn(fx, fx.sec - j * 0.05, hx, hz, k);
    }
    for (const key of this.lit.keys()) if (!seen.has(key)) this.lit.delete(key);
    for (const o of this.all) {
      o.count = pools.length; o.visible = pools.length > 0;
      if (!o.visible) continue;
      o.instanceMatrix.needsUpdate = true;
      if (o.instanceColor) o.instanceColor.needsUpdate = true;
    }
    const near = [...pools].sort((a, b) => Math.hypot(a.x - tx, a.y - tz) - Math.hypot(b.x - tx, b.y - tz));
    for (let i = 0; i < LIGHTS; i++) {
      const l = this.lights[i], a = near[i];
      if (!a) { l.intensity = 0; continue; }
      l.position.set(a.x, HIGH, a.y);
      // Its reach draws in as it dies.
      l.distance = a.r * (0.6 + 0.8 * a.k);
      // By day the sun drowns most of it.
      l.intensity = BRIGHT * a.k ** FADE * (0.15 + 0.85 * dark) * (0.9 + 0.1 * Math.sin(t * 31 + a.x) * Math.sin(t * 13));
    }
    return near;
  }

  // A twentieth of a second of sparks and smoke, put out at t on the effects' clock.
  private burn(fx: Effects, t: number, x: number, z: number, k: number): void {
    const r = Math.random;
    if (r() < 0.25 + 0.75 * k) {
      const a = r() * 6.28, v = 0.6 + r() * 1.7;
      fx.glow.add(t, x, 0.3, z, Math.cos(a) * v, 2 + r() * 2.4, Math.sin(a) * v, 0.35 + r() * 0.4, r() < 0.5 ? 0xffe8c8 : 0xffa078, 0.15, 0.09, 8, 1, 1, 1.25);
    }
    // A thread of smoke, lit pink low down and grey where it has risen.
    if (r() < 0.4) fx.smoke.add(t, x, 0.7, z, 0.25 + r() * 0.15, 1.1 + r() * 0.3, (r() - 0.5) * 0.15, 2.4, r() < 0.5 ? 0xb08878 : 0x8e7468, 0.13, 0.42, 0, 1, 0.42);
  }
}
