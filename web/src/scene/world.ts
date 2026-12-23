import * as THREE from 'three/webgpu';
import { firstFrame, type TrialDevice } from '../gpu';
import { FLASH_CONE } from '../protocol';
import { Retro } from './retro';
import { warmBatches } from './warmup';
import { uMoteLight, type WeatherLook } from './weather';

// A warm, dusty haze by day: the far edge of the view fades into dry ground, not into gloom.
// Paler and greyer than the ground, the dust of a dead country hanging in the air.
export const SKY = 0x655c44;
const DUSK_SKY = 0x161a20;
// The picture's daylight: a warm low sun, and a sky that fills the shade with olive brown, so
// a cast shadow on lit ground (#5e512a) comes out near #342d1a and never grey.
// In linear light, on ground facing up: the sun gives 0.75 and the sky and the fill 0.27
// (a little bluer), so a colour in the sun comes out as painted, a touch warm, and its cast
// shadow at 0.55 of that on screen. A wall's side gets 0.95 facing the sun, about 0.4 facing
// the camera and 0.3 turned away: the three tones a figure is shaded in.
const DAY_SUN = 0xfff8e4, DUSK_SUN = 0xf2d6b8, DAY_HEMI = 0x9fa5c5, DUSK_HEMI = 0x8a9ab8, HEMI_GROUND = 0xd3c7b2;
const SUN_DAY = 2.48, HEMI_DAY = 1, FILL_DAY = 0.85;
// Where the sun stands, seen from the camera: this far round from the screen's right towards
// its top, and this high. Shadows fall the other way, to the lower left, about as long on
// screen as what throws them is tall.
const SUN_ROUND = 28 * Math.PI / 180, SUN_HIGH = 52 * Math.PI / 180;
const RAIN_SKY = new THREE.Color(0x343a40), FOG_SKY = new THREE.Color(0x7a807c), SNOW_SKY = new THREE.Color(0xaab0b8);
const FLASH_SKY = new THREE.Color(0xd8e0ff), COOL_SUN = new THREE.Color(0xa8b8d0), WET_HEMI = new THREE.Color(0x9aa6b4);
const SNOW_GROUND = new THREE.Color(0xc8ccd2), GROUND = new THREE.Color(HEMI_GROUND);

// The Hueys' searchlights: how many at once (a supply drop's, a radio drop's, the evac's: two
// in view at once is already rare), their colour, how bright at full dusk, the cone's soft
// share, how low they shine from at least, and how far past the pool the cone reaches, so its
// soft edge lies at the pool's.
const HUEY_SLOTS = 2, HUEY_COLOR = 0xffe4b5, HUEY_BRIGHT = 7, HUEY_PENUMBRA = 0.55, HUEY_LOW = 7, HUEY_REACH = 1.1;
export interface HueyPool { x: number; y: number; r: number; k: number }

interface Backend { name: 'WebGPU' | 'WebGL2'; }
const TMP = new THREE.Color();

// The renderer, scene, camera and lights. The sun's shadow camera follows the view target
// so the shadow map only covers what is on screen and stays crisp.
export class World {
  renderer: THREE.WebGPURenderer;
  scene = new THREE.Scene();
  // The rig (camera.ts) sets the lens. Near and far hold the long lens's distances: 44 to 275
  // from the ground it looks at, and the far edge of the view 1.14 of that away.
  camera = new THREE.PerspectiveCamera(12, 1, 4, 520);
  sun = new THREE.DirectionalLight(DAY_SUN, SUN_DAY);
  hemi = new THREE.HemisphereLight(DAY_HEMI, HEMI_GROUND, HEMI_DAY);
  // A weak light from the camera's left, with no shadow: it tells the side that faces the
  // camera from the side turned away from the sun, which the sky alone lights the same.
  fill = new THREE.DirectionalLight(0xfff9f0, FILL_DAY);
  // Lights that matter at dusk: the player's flashlight and the generator's lamp. They are
  // always in the scene, so switching mood never recompiles a shader.
  flashlight = new THREE.SpotLight(0xfff0c8, 0, 26, FLASH_CONE, 0.55, 1);
  lamp = new THREE.PointLight(0xffd8a0, 0, 11, 1.4);
  // The Hueys' searchlights, one a slot (HUEY_SLOTS), always in the scene for the same reason.
  // No falloff with distance: the pool is as bright under a Huey at its cruising height as
  // under one on the pad, and a hull or crate near the lamp is lit no harder than the ground.
  hueys = Array.from({ length: HUEY_SLOTS }, () => new THREE.SpotLight(HUEY_COLOR, 0, 0, 0.6, HUEY_PENUMBRA, 0));
  backend: Backend['name'] = 'WebGL2';
  // Why this is WebGL2 when it is, for F3: forced, no WebGPU in the browser, no adapter, or
  // what failed. Empty on WebGPU.
  why = '';
  // What three's WebGPU backend failed with before it fell back to WebGL2 by itself.
  private fellBack: unknown = null;
  retro: Retro | null = null;
  // How far each surface is into the haze (FogOfWar.hazed), for the outline pass; set before
  // setPixel makes it.
  haze: THREE.Node<'float'> | undefined;
  pixel = 0;
  night = 0;
  // The weather's look, eased; null for clear skies.
  look: WeatherLook | null = null;
  private shadowSpan = 40;
  private cssW = 1; private cssH = 1;
  // Drawing-buffer pixels to a CSS pixel at most, which the detail governor lowers.
  private dprCap = 2;

  constructor(canvas: HTMLCanvasElement, forceWebGL: boolean, antialias = true) {
    this.renderer = new THREE.WebGPURenderer({ canvas, antialias, forceWebGL, powerPreference: 'high-performance' });
    // Three falls back to WebGL2 on its own when WebGPU will not start, and says why only in
    // a console warning; its fallback hook (private, three is pinned) is wrapped to keep it.
    const r = this.renderer as unknown as { _getFallback: ((e: unknown) => unknown) | null };
    const fallback = r._getFallback;
    if (fallback) r._getFallback = (e) => { this.fellBack = e ?? 'unknown'; return fallback(e); };
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 70, 150);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    const sc = this.sun.shadow.camera;
    sc.near = 1; sc.far = 200;
    this.scene.add(this.sun, this.sun.target, this.fill, this.fill.target, this.hemi, this.flashlight, this.flashlight.target, this.lamp);
    for (const l of this.hueys) this.scene.add(l, l.target);
  }

  // pixel: the size of one scene pixel in CSS pixels, 0 for the plain full-resolution view.
  setPixel(pixel: number): void {
    this.pixel = pixel;
    if (pixel > 0 && !this.retro) this.retro = new Retro(this.renderer, this.scene, this.camera, this.haze);
    this.renderer.domElement.classList.toggle('pixelated', pixel > 0);
    this.resize(this.cssW, this.cssH);
  }

  // The automatic block size: two screen pixels to a scene pixel up to a 1250 px high window,
  // then one more for every 500, so the scene is 400 to 650 pixels from top to bottom. The
  // default zoom (CameraRig.restDist) goes by that count, so a survivor is 40 of them tall on
  // any window.
  static autoPixel(cssH: number): number { return Math.max(2, Math.round(cssH / 500)); }

  // m: 0 in daylight, 1 at dusk. hx/hy/aim place the flashlight; the lamp sits on the generator.
  setMood(m: number, hx: number, hy: number, aim: number, hero: boolean, cx: number, cy: number): void {
    this.night = m;
    this.sun.color.setHex(DAY_SUN).lerp(TMP.setHex(DUSK_SUN), m);
    this.sun.intensity = SUN_DAY * (1 - 0.42 * m);
    this.hemi.intensity = HEMI_DAY * (1 - 0.3 * m);
    this.hemi.color.setHex(DAY_HEMI).lerp(TMP.setHex(DUSK_HEMI), m);
    this.fill.intensity = FILL_DAY * (1 - 0.5 * m);
    const bg = this.scene.background as THREE.Color;
    bg.setHex(SKY).lerp(TMP.setHex(DUSK_SKY), m);
    (this.scene.fog as THREE.Fog).color.copy(bg);
    this.flashlight.intensity = hero ? 70 * m : 0;
    this.flashlight.position.set(hx - Math.cos(aim) * 0.5, 3, hy - Math.sin(aim) * 0.5);
    this.flashlight.target.position.set(hx + Math.cos(aim) * 5, 0, hy + Math.sin(aim) * 5);
    this.lamp.intensity = 12 * m;
    uMoteLight.value = 1 - 0.85 * m;
    this.lamp.position.set(cx, 3.2, cy);
    let tint = 0;
    const w = this.look;
    if (w) {
      // Rain and storms: darker and cooler. Fog: a grey wash. Snow: a pale sky and bright
      // ground bounce. Lightning lights everything for an instant.
      this.sun.intensity *= Math.max(0.3, 1 - 0.4 * w.rain - 0.2 * w.storm - 0.3 * w.fog);
      this.fill.intensity *= 1 - 0.3 * w.rain;
      this.sun.color.lerp(COOL_SUN, 0.6 * w.rain);
      this.hemi.color.lerp(WET_HEMI, 0.6 * w.rain);
      this.hemi.intensity *= 1 - 0.2 * w.rain + 0.1 * w.snow;
      this.hemi.groundColor.copy(GROUND).lerp(SNOW_GROUND, 0.4 * w.snow);
      bg.lerp(RAIN_SKY, 0.7 * w.rain * (1 - m * 0.5)).lerp(FOG_SKY, 0.75 * w.fog * (1 - m * 0.6)).lerp(SNOW_SKY, 0.55 * w.snow * (1 - m * 0.5));
      if (w.flash > 0) {
        this.hemi.intensity += 4 * w.flash;
        this.sun.intensity += 1.5 * w.flash;
        bg.lerp(FLASH_SKY, 0.6 * w.flash);
      }
      (this.scene.fog as THREE.Fog).color.copy(bg);
      tint = 0.25 * w.rain + 0.1 * w.fog;
    }
    if (this.retro) this.retro.uNight.value = Math.min(0.5, m * 0.35 + tint);
  }

  // Lights the ground under the Hueys' lamps at dusk: the HUEY_SLOTS nearest the view target
  // tx, tz, r tiles round the point under each. Returns the pools lit, for the fog (fow.ts):
  // x, y the point, r, and how strong, 0..1. Call after setMood.
  setHueys(lamps: readonly { x: number; y: number; h: number }[], tx: number, tz: number, r: number): HueyPool[] {
    const near = lamps.length <= HUEY_SLOTS ? lamps
      : [...lamps].sort((a, b) => Math.hypot(a.x - tx, a.y - tz) - Math.hypot(b.x - tx, b.y - tz)).slice(0, HUEY_SLOTS);
    const pools: HueyPool[] = [];
    for (let i = 0; i < HUEY_SLOTS; i++) {
      const l = this.hueys[i], at = near[i];
      if (!at || this.night <= 0) { l.intensity = 0; continue; }
      // Shone from no lower than HUEY_LOW, so a Huey on the pad lights a pool as wide, not a
      // glare at its skids; its cone just wide enough for r on the ground.
      const h = Math.max(HUEY_LOW, at.h);
      l.position.set(at.x, h, at.y);
      l.target.position.set(at.x, 0, at.y);
      l.angle = Math.atan(r * HUEY_REACH / h);
      l.intensity = HUEY_BRIGHT * this.night;
      pools.push({ x: at.x, y: at.y, r, k: this.night });
    }
    return pools;
  }

  async init(): Promise<void> {
    await this.renderer.init();
    const be = this.renderer.backend as { isWebGPUBackend?: boolean };
    this.backend = be.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
    if (this.fellBack !== null) this.why = World.reason(this.fellBack);
    console.info(`taildefense: rendering with ${this.backend}`);
  }

  // A WebGPU start's failure in a few words: no adapter is the common one (a blocklisted GPU,
  // WebGPU turned off), anything else is its message.
  static reason(e: unknown): string {
    const msg = String((e as Error)?.message ?? e);
    if (/adapter/i.test(msg)) return 'no adapter';
    return `WebGPU failed: ${msg.length > 60 ? msg.slice(0, 57) + '...' : msg}`;
  }

  // Draws the empty world once, at the window's size, and watches the WebGPU device over it:
  // what it was lost to, or null when it lives (gpu.ts). lose: destroys the device then.
  trial(lose: boolean): Promise<string | null> {
    const dev = (this.renderer.backend as unknown as { device: TrialDevice & { destroy(): void } }).device;
    this.resize(window.innerWidth, window.innerHeight);
    return firstFrame(dev, () => { this.render(); if (lose) dev.destroy(); });
  }

  // Calls cb once when the GPU is lost, on either back end, also when that was before this call.
  // Three only stops drawing then: it does not build a restored WebGL2 context up again. The
  // host keeps the game, so a reload resumes it.
  onDeviceLost(cb: (msg: string) => void): void {
    const be = this.renderer.backend as unknown as {
      device?: { lost: Promise<{ reason: string; message: string }> }; gl?: WebGL2RenderingContext;
    };
    be.device?.lost.then((info) => { if (info.reason !== 'destroyed') cb(info.message); });
    if (!be.gl) return;
    let told = false;
    const tell = (msg?: string) => { if (!told) { told = true; cb(msg || 'unknown reason'); } };
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => tell((e as WebGLContextEvent).statusMessage));
    if (be.gl.isContextLost()) queueMicrotask(tell);
  }

  resize(w: number, h: number): void {
    this.cssW = w; this.cssH = h;
    // Blocky pixels gain nothing from a dense drawing buffer; the browser scales the canvas up
    // without smoothing.
    this.renderer.setPixelRatio(this.pixel > 0 ? 1 : Math.min(window.devicePixelRatio, this.dprCap));
    this.renderer.setSize(w, h, false);
    if (this.retro && this.pixel > 0) this.retro.resize(w, h, this.pixel);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  setDprCap(cap: number): void {
    if (cap === this.dprCap) return;
    this.dprCap = cap;
    this.resize(this.cssW, this.cssH);
  }

  // Keeps the sun and its shadow frustum over the view target; span grows with zoom. The sun
  // turns with the camera (yaw, the rig's): it always stands to the screen's upper right and
  // shadows always fall to the lower left, so the picture's light holds from every side.
  followSun(tx: number, tz: number, span: number, yaw = 0): void {
    span = Math.ceil(span / 4) * 4;
    const sc = this.sun.shadow.camera;
    if (span !== this.shadowSpan) {
      this.shadowSpan = span;
      sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span;
      sc.updateProjectionMatrix();
    }
    // Snap to shadow texels so shadows do not shimmer while panning.
    const texel = (2 * span) / this.sun.shadow.mapSize.x;
    tx = Math.round(tx / texel) * texel; tz = Math.round(tz / texel) * texel;
    // In the camera's frame: x to the screen's right, z towards the camera.
    const sx = Math.cos(SUN_ROUND) * Math.cos(SUN_HIGH), sz = -Math.sin(SUN_ROUND) * Math.cos(SUN_HIGH);
    const c = Math.cos(yaw), s = Math.sin(yaw), far = 90;
    this.sun.position.set(tx + (sx * c + sz * s) * far, Math.sin(SUN_HIGH) * far, tz + (-sx * s + sz * c) * far);
    this.sun.target.position.set(tx, 0, tz);
    // The fill: from the camera, a little to its left and above.
    const fx = -0.3, fz = 0.84;
    this.fill.position.set(tx + (fx * c + fz * s) * far, 0.45 * far, tz + (-fx * s + fz * c) * far);
    this.fill.target.position.set(tx, 0, tz);
  }

  // reach: the camera's real distance from the ground it looks at (the rig's reach). The view
  // runs from 0.9 of it at the bottom of the screen to 1.14 at the top.
  setFog(reach: number): void {
    const f = this.scene.fog as THREE.Fog;
    // The weather's fog is not a wash by distance from the camera, which the long lens made
    // even over the whole view: the fog node gathers it round the survivor in banks (fow.ts).
    f.near = reach * 1.16; f.far = reach * 1.8;
    if (this.retro) this.retro.reach = reach;
  }

  // Stops the shaders' clock (TSL's time), for a lab's still pose: idle sways, flickers and
  // ripples hold where they are. From here on three no longer starts its frames by itself:
  // startFrame does, or nothing updated once a frame would change again.
  freezeTime(): void { this.renderer.frameAutoUpdate = false; }

  // Call first in every frame. With the clock stopped it starts three's frame with no time
  // gone by; otherwise three has done so already, just before the animation loop's callback.
  startFrame(): void { if (!this.renderer.frameAutoUpdate) this.renderer.updateFrame(0); }

  // Builds the shaders ahead of the game, behind the splash. The first frame would otherwise
  // build every one at once, and the page would freeze for that long as the game starts.
  // Instead one object of each kind is drawn on its own, a few at a time with a frame
  // between, so the splash keeps moving: drawing builds the shadow passes too, which three's
  // compileAsync cannot, and it does not wait on each shader in turn as compileAsync does.
  // The pipelines are made off the main thread (see asyncPipelines), and waited for.
  // What is hidden or out of view now is drawn too, so it is ready when it shows.
  // onProgress hears how far it is, 0..1. stop: abort it before the game draws while this still
  // runs, or the batches left would be drawn between the game's frames.
  async warm(onProgress?: (f: number) => void, stop?: AbortSignal): Promise<void> {
    const scene = this.scene;
    // One object for each material and kind of geometry: the rest share its shaders. Instanced
    // meshes of one material share theirs too, those with instanceColor apart from those
    // without, while the geometry's attributes and the instance buffers are at most 8. Each is
    // drawn all the same: one of each kind took as long (the wait is for the compiling), and
    // left shaders for the game's first frame. Three draws the scene pass once in a frame of
    // its own, and a batch drawn in the same one again (frame() gives up after 100 ms) is
    // skipped without a word; the many meshes of a kind mostly make up for it.
    const reps: THREE.Object3D[] = [], seen = new Set<string>();
    const parts: THREE.Object3D[] = [];
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.material || !m.geometry) return;
      parts.push(o);
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const g = m.geometry, inst = o as THREE.InstancedMesh;
      const key = [o.type, mats.map((x) => x.uuid).join(','), Object.keys(g.attributes).sort().join(','), g.index ? 'i' : '',
        inst.isInstancedMesh ? inst.uuid : '', o.castShadow, o.receiveShadow].join('|');
      if (!seen.has(key)) { seen.add(key); reps.push(o); }
    });
    const watchers = this.asyncPipelines();
    let made = 0, ready = 0;
    const track = (pr: Promise<void>) => { made++; const done = () => { ready++; }; void pr.then(done, done); };
    watchers.add(track);
    const report = (i: number) => onProgress?.(Math.min(1, 0.5 * (i / reps.length) + 0.5 * (made ? ready / made : i / reps.length)));
    const frame = () => new Promise<void>((ok) => { requestAnimationFrame(() => ok()); setTimeout(ok, 100); });
    try {
      await warmBatches({
        parts, reps, frame, signal: stop,
        draw: () => this.render(),
        // A few pipelines compiling at a time: a long queue of them holds up the GPU, and
        // with it every frame of the splash.
        busy: () => made - ready > 4,
        onDrawn: report,
      });
      if (stop?.aborted) return;
      // Then one real frame, for whatever drawing the objects together still lacks.
      this.render();
      // The pipelines still compiling finish off the main thread, while the splash plays on.
      while (ready < made && !stop?.aborted) { report(reps.length); await frame(); }
    } finally {
      watchers.delete(track);
    }
    report(reps.length);
  }

  // From the shader warm-up on, every new pipeline is made the way compileAsync makes them,
  // off the main thread (WebGPU's createRenderPipelineAsync, WebGL's
  // KHR_parallel_shader_compile), and what uses it is drawn once it is ready: a frame or two
  // late rather than with the page frozen while it builds. Drawn plainly, each WebGL program
  // would be linked while the page waits, half a second for a dozen. Three's pipeline cache
  // is reached past its private name (three is pinned). Returns the listeners that hear of
  // each pipeline started.
  private watchers: Set<(p: Promise<void>) => void> | null = null;
  private asyncPipelines(): Set<(p: Promise<void>) => void> {
    if (this.watchers) return this.watchers;
    const watchers = this.watchers = new Set<(p: Promise<void>) => void>();
    const pipes = (this.renderer as unknown as { _pipelines?: { getForRender(ro: unknown, p?: Promise<void>[] | null): unknown } })._pipelines;
    const getForRender = pipes?.getForRender;
    if (!pipes || !getForRender) return watchers;
    pipes.getForRender = function (ro, p) {
      const list = p ?? [], n = list.length, r = getForRender.call(this, ro, list);
      for (let i = n; i < list.length; i++) for (const w of watchers) w(list[i]);
      return r;
    };
    return watchers;
  }

  render(): void {
    if (this.retro && this.pixel > 0) this.retro.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
