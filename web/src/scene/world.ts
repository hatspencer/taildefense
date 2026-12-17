import * as THREE from 'three/webgpu';
import { BasicShadowFilter } from 'three/tsl';
import { FLASH_CONE } from '../protocol';
import { FILL_DAY, HEMI_DAY, SUN_DAY, mood } from '../nightlight';
import { Retro } from './retro';
import { uMoteLight, type WeatherLook } from './weather';
import { uRim } from './paint';

// A warm, dusty haze by day: the far edge of the view fades into dry ground, not into gloom.
// Paler and greyer than the ground, the dust of a dead country hanging in the air.
export const SKY = 0x655c44;
// The night sky and the haze it gives the far ground: darker on hard, near black on brutal.
const DUSK_SKY = 0x161a20, DEEP_SKY = 0x07080b;
// The picture's daylight: a warm low sun, and a sky that fills the shade with olive brown, so
// a cast shadow on lit ground (#5e512a) comes out near #342d1a and never grey.
// In linear light, on ground facing up: the sun gives 0.75 and the sky and the fill 0.27
// (a little bluer), so a colour in the sun comes out as painted, a touch warm, and its cast
// shadow at 0.55 of that on screen. A wall's side gets 0.95 facing the sun, about 0.4 facing
// the camera and 0.3 turned away: the three tones a figure is shaded in.
// At night the sun is a weak cold moon and the sky a dim blue, so the flashlights' and the
// lamp's warm light is the light of the scene (nightlight.ts has the numbers).
const DAY_SUN = 0xfff8e4, MOON = 0x7090dc, DAY_HEMI = 0x9fa5c5, NIGHT_HEMI = 0x5c74b4, HEMI_GROUND = 0xd3c7b2;
// At night the fill from the camera and the light the ground throws back go cold with the moon:
// the fill is the floor of the night's light, and a warm floor made the dark a neutral grey.
const DAY_FILL = 0xfff9f0, NIGHT_FILL = 0x6c8ef0, NIGHT_GROUND = 0x3c4c8c;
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

// A flashlight is held at the chest, a little ahead of the body, and aimed at the ground this
// far down the aim: low, so what stands in it throws a long shadow away from the holder. Its
// shadow starts past the holder's own arms and gun (BEAM_NEAR from the lamp).
const BEAM_UP = 1.3, BEAM_FWD = 0.35, BEAM_AT = 7, BEAM_NEAR = 0.55;
// The generator's work light on its tripod (structs.ts, tierParts), from the generator's
// middle, and where it points: down over the generator into the yard.
const LAMP_AT = [-1.86, 2.3, -1.79] as const, LAMP_ANGLE = 1.2, LAMP_REACH = 15;
// Every this many frames the lamp's shadow is drawn again: the crowd round the base moves
// little in between.
const LAMP_EVERY = 2;
// The spill round a survivor (their pool of sight, nightlight.ts poolReach): a wide soft light
// straight down from this high, this far ahead of them, so it lights their feet and joins them
// to their beam, which first meets the ground two or three tiles out, and fades behind them.
// Its cone opens as wide as the pool reaches, from 1 m ahead of the holder: the light's own
// distance ends there too, so it fades out at the edge of the pool on every difficulty.
const POOL_UP = 2.5, POOL_FWD = 1;

// One flashlight to draw: where its holder stands and aims, how far it reaches (nightlight.ts,
// beamReach), how far the light round them reaches (poolReach) and how far it is faded in, 0..1.
export interface Beam { x: number; y: number; aim: number; reach: number; pool: number; w: number }

// The generator lamp's shadow: everything but the generator itself (meshes marked
// userData.lampless), which stands round the lamp and would swallow its light.
class LampShadow extends THREE.ShadowNode {
  override getShadowRenderObjectFunction(renderer: THREE.Renderer, shadow?: THREE.LightShadow): ReturnType<THREE.ShadowNode['getShadowRenderObjectFunction']> {
    const base = super.getShadowRenderObjectFunction(renderer, shadow);
    return (o, ...a) => { if (!o.userData.lampless) base(o, ...a); };
  }
}

interface Backend { name: 'WebGPU' | 'WebGL2'; }
const TMP = new THREE.Color(), TMP2 = new THREE.Color();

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
  fill = new THREE.DirectionalLight(DAY_FILL, FILL_DAY);
  // Lights that matter at night: the flashlights (your own first, then the nearest two
  // teammates') and the generator's lamp, each throwing shadows. They are all in the scene
  // from the start and cast always, so night falling or a beam moving to another teammate never
  // recompiles a shader; one that is off has no light, no shadow and no shadow pass.
  beams = [0, 1, 2].map(() => new THREE.SpotLight(0xffe2b0, 0, 20, FLASH_CONE, 0.25, 0.4));
  lamp = new THREE.SpotLight(0xffd29a, 0, LAMP_REACH, LAMP_ANGLE, 0.5, 0.4);
  // The faint spill round each beam's holder, no shadow: a creep beside or behind them shows,
  // and so do they. In the scene from the start like the rest, off by day.
  pools = [0, 1, 2].map(() => new THREE.SpotLight(0xffe2b0, 0, 1, 1, 1, 1));
  // How dark the night is (nightlight.ts, nightDepth), eased.
  depth = 0;
  // What the detail governor leaves of the night's shadows: the teammates' beams' and the
  // lamp's, and your own beam's map size.
  private mateShadows = true; private lampShadow = true;
  private lampFrame = 0;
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
    this.scene.add(this.sun, this.sun.target, this.fill, this.fill.target, this.hemi);
    // The night's lights: shadows crisp (the scene's pixels are chunky) and their maps sized to
    // what each covers: your beam the most, the teammates' less, the lamp's spread over the
    // yard. normalBias keeps a figure lit in its own light from shading itself. One compared
    // sample each, not the sun's five: as crisp, with no per-pixel noise to shimmer as the beam
    // sways, and the shaders build behind the splash in a quarter of the time.
    const crisp = (l: THREE.SpotLight) => { (l.shadow as THREE.LightShadow & { filterNode?: unknown }).filterNode = BasicShadowFilter; };
    this.beams.forEach((b, i) => {
      b.castShadow = true;
      crisp(b);
      b.shadow.mapSize.set(i ? 512 : 1024, i ? 512 : 1024);
      b.shadow.bias = -0.0004; b.shadow.normalBias = 0.08;
      b.shadow.camera.near = BEAM_NEAR;
      this.off(b);
      this.scene.add(b, b.target);
    });
    this.lamp.castShadow = true;
    crisp(this.lamp);
    this.lamp.shadow.mapSize.set(1024, 1024);
    this.lamp.shadow.bias = -0.0006; this.lamp.shadow.normalBias = 0.05;
    this.lamp.shadow.camera.near = 0.3;
    this.lamp.shadow.shadowNode = new LampShadow(this.lamp, this.lamp.shadow);
    this.off(this.lamp);
    this.scene.add(this.lamp, this.lamp.target);
    for (const p of this.pools) this.scene.add(p, p.target);
    for (const l of this.hueys) this.scene.add(l, l.target);
  }

  // A night light switched off: no light, and its shadow neither drawn nor sampled. The lamp's
  // count starts afresh, so its map is drawn on the first frame it is back.
  private off(l: THREE.SpotLight): void {
    if (l === this.lamp) this.lampFrame = 0;
    l.intensity = 0;
    l.shadow.intensity = 0;
    l.shadow.autoUpdate = false;
    l.shadow.needsUpdate = false;
  }

  // What the detail governor leaves of the night's shadows (detail.ts).
  setNightShadows(mates: boolean, lamp: boolean, beamMap: number): void {
    this.mateShadows = mates; this.lampShadow = lamp;
    const s = this.beams[0].shadow.mapSize;
    if (s.x !== beamMap) s.set(beamMap, beamMap);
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

  // m: 0 in daylight, 1 a wave's night; depth: how dark that night is (nightDepth, eased by
  // the caller). beams: your flashlight first (w 0 for none), then the teammates'. core: the
  // generator's middle, where the lamp stands, or null for none.
  setMood(m: number, depth: number, beams: readonly Beam[], core: { x: number; y: number } | null): void {
    this.night = m; this.depth = depth;
    const mo = mood(m, depth);
    this.sun.color.setHex(DAY_SUN).lerp(TMP.setHex(MOON), m);
    this.sun.intensity = mo.sun;
    this.hemi.intensity = mo.hemi;
    this.hemi.color.setHex(DAY_HEMI).lerp(TMP.setHex(NIGHT_HEMI), m);
    this.fill.intensity = mo.fill;
    this.fill.color.setHex(DAY_FILL).lerp(TMP.setHex(NIGHT_FILL), m);
    this.hemi.groundColor.copy(GROUND).lerp(TMP.setHex(NIGHT_GROUND), m);
    const bg = this.scene.background as THREE.Color;
    bg.setHex(SKY).lerp(TMP.setHex(DUSK_SKY).lerp(TMP2.setHex(DEEP_SKY), Math.min(1, depth / 2)), m);
    (this.scene.fog as THREE.Fog).color.copy(bg);
    this.beams.forEach((l, i) => {
      const b = beams[i], w = b ? b.w * mo.flash : 0, pool = this.pools[i];
      if (!b || w <= 0) { this.off(l); pool.intensity = 0; return; }
      const c = Math.cos(b.aim), s = Math.sin(b.aim);
      pool.intensity = b.w * mo.pool;
      pool.distance = Math.hypot(b.pool + POOL_FWD, POOL_UP);
      pool.angle = Math.atan2(b.pool + POOL_FWD, POOL_UP);
      pool.position.set(b.x + c * POOL_FWD, POOL_UP, b.y + s * POOL_FWD);
      pool.target.position.set(b.x + c * POOL_FWD, 0, b.y + s * POOL_FWD);
      l.intensity = w;
      l.distance = b.reach + 1;
      l.position.set(b.x + c * BEAM_FWD, BEAM_UP, b.y + s * BEAM_FWD);
      l.target.position.set(b.x + c * BEAM_AT, 0, b.y + s * BEAM_AT);
      const cast = i === 0 || this.mateShadows;
      l.shadow.intensity = cast ? 1 : 0;
      l.shadow.autoUpdate = cast;
    });
    uMoteLight.value = 1 - 0.85 * m;
    uRim.value = mo.rim;
    if (core && mo.lamp > 0) {
      this.lamp.intensity = mo.lamp;
      this.lamp.position.set(core.x + LAMP_AT[0], LAMP_AT[1], core.y + LAMP_AT[2]);
      this.lamp.target.position.set(core.x, 0, core.y);
      this.lamp.shadow.intensity = this.lampShadow ? 1 : 0;
      if (!this.lampShadow) this.lampFrame = 0;
      this.lamp.shadow.needsUpdate = this.lampShadow && this.lampFrame++ % LAMP_EVERY === 0;
    } else this.off(this.lamp);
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
      this.hemi.groundColor.lerp(SNOW_GROUND, 0.4 * w.snow);
      bg.lerp(RAIN_SKY, 0.7 * w.rain * (1 - m * 0.5)).lerp(FOG_SKY, 0.75 * w.fog * (1 - m * 0.6)).lerp(SNOW_SKY, 0.55 * w.snow * (1 - m * 0.5));
      if (w.flash > 0) {
        this.hemi.intensity += 4 * w.flash;
        this.sun.intensity += 1.5 * w.flash;
        bg.lerp(FLASH_SKY, 0.6 * w.flash);
      }
      (this.scene.fog as THREE.Fog).color.copy(bg);
      tint = 0.25 * w.rain + 0.1 * w.fog;
    }
    if (this.retro) { this.retro.uNight.value = Math.min(0.5, mo.grade + tint); this.retro.uMoon.value = m; }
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

  // GPU device loss (WebGPU only). The host keeps the game, so a reload resumes it.
  onDeviceLost(cb: (msg: string) => void): void {
    const be = this.renderer.backend as { device?: { lost: Promise<{ reason: string; message: string }> } };
    be.device?.lost.then((info) => { if (info.reason !== 'destroyed') cb(info.message); });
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
  // ripples hold where they are. Three's frame clock is reached past its private name (three
  // is pinned).
  freezeTime(): void {
    const nf = (this.renderer as unknown as { _nodes?: { nodeFrame?: { update(): void; frameId: number; deltaTime: number } } })._nodes?.nodeFrame;
    if (nf) nf.update = function () { this.frameId++; this.deltaTime = 0; };
  }

  // Builds the shaders ahead of the game, behind the splash. The first frame would otherwise
  // build every one at once, and the page would freeze for that long as the game starts.
  // Instead one object of each kind is drawn on its own, a few at a time with a frame
  // between, so the splash keeps moving: drawing builds the shadow passes too, which three's
  // compileAsync cannot, and it does not wait on each shader in turn as compileAsync does.
  // The pipelines are made off the main thread (see asyncPipelines), and waited for.
  // What is hidden or out of view now is drawn too, so it is ready when it shows.
  // onProgress hears how far it is, 0..1.
  async warm(onProgress?: (f: number) => void): Promise<void> {
    const scene = this.scene;
    // One object for each material and kind of geometry: the rest share its shaders. Three
    // builds every instanced mesh shaders of its own, so each of those is drawn.
    const reps: THREE.Object3D[] = [], seen = new Set<string>();
    const drawn: [THREE.Object3D, boolean, boolean][] = [];
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.material || !m.geometry) return;
      drawn.push([o, o.visible, o.frustumCulled]);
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
    // As many objects per frame as fit in about 10 ms of building.
    let batch = 4;
    // The night's shadow passes too: by day each night light is off and draws none, so the
    // first nightfall would build every caster's shader for a spot's map with the game
    // running. Each batch is drawn into your beam's map and the lamp's as well, switched on
    // just for that draw: the game's frames in between (setMood) switch them off again.
    const nightLights = [this.beams[0], this.lamp];
    try {
      for (let i = 0; i < reps.length;) {
        // A few pipelines compiling at a time: a long queue of them holds up the GPU, and
        // with it every frame of the splash.
        while (made - ready > 4) await frame();
        const t0 = performance.now();
        for (const [o] of drawn) { o.visible = false; o.frustumCulled = false; }
        for (const o of reps.slice(i, i + batch)) o.visible = true;
        for (const l of nightLights) l.shadow.autoUpdate = true;
        this.render();
        for (const l of nightLights) { l.shadow.autoUpdate = false; l.shadow.needsUpdate = false; }
        i += batch;
        const dt = performance.now() - t0;
        batch = dt > 14 ? Math.max(1, batch >> 1) : dt < 6 ? Math.min(32, batch * 2) : batch;
        report(i);
        await frame();
      }
    } finally {
      for (const [o, v, f] of drawn) { o.visible = v; o.frustumCulled = f; }
    }
    // Then one real frame, for whatever drawing the objects together still lacks.
    this.render();
    // The pipelines still compiling finish off the main thread, while the splash plays on.
    while (ready < made) { report(reps.length); await frame(); }
    watchers.delete(track);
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
