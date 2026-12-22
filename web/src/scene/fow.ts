import * as THREE from 'three/webgpu';
import { Fn, If, cameraPosition, clamp, dot, float, floor, luminance, max, min, mix, mrt, normalView, output, positionWorld, pow, rangeFogFactor, renderGroup, smoothstep, sqrt, step, texture, uniform, vec3, vec4 } from 'three/tsl';
import { bayerAt, noise } from './dither';
import { type FogGlow, GLOWS } from './fogglow';
import { uFogAmt, uFogDrift } from './weather';
import { PF_ALIVE, RIFLE, sightMul } from '../protocol';
import { survivorSight } from '../sight';
import type { Game } from '../state';
import type { HueyPool } from './world';
import { FADE, type FlarePool } from './flare';

// Fog of war on screen, and the weather's haze: the scene's fog node, which every lit material runs, darkens what
// the team cannot see by a per-tile texture (red: in sight now, green: seen before), eased
// so the edge of sight drifts rather than snaps. It also does the distance fog the scene's
// Fog would, since a fog node replaces it. With fog of war off the texture is never read.
// How far the day's dust takes the ground past sight towards the haze, at most.
const DUST_HAZE = 0.2;
// Ground found before, by day on hard and brutal: how bright it stays and how much of its
// colour it keeps. Near full daylight, short enough of it that the edge of sight reads.
const DAY_MEM = 0.85, DAY_SAT = 0.8;
// Found ground out of sight at night: hard's dim memory; brutal's (lightOnly) black.
// On easy and normal with fog of war, the remembered map.
const NIGHT_MEM = 0.16, FOG_MEM = 0.4;
// How fast the fog's look follows day and night, per second: over a second or two.
const DAWN_RATE = 1.5;
// Pools of a Huey's searchlight the fog lights, at most (world.ts's HUEY_SLOTS), and how wide
// their dithered edge is, in tiles.
const POOLS = 2, POOL_EDGE = 2;
// How much light the brightest shot in the weather fog adds to its haze, linear, by day and at
// night, when the haze is darker and the same light would glare.
const GLOW_DAY = 0.42, GLOW_NIGHT = 0.3;
// How soon glows on one another level off.
const GLOW_KNEE = 1.2;
// Flares the haze thins and glows round, at most: the nearest the view (Flares.update).
const FLARES = 4, FLARE_THIN = 0.65;
// How far past the map's edge sight fades out at night, in tiles.
const OFF_MAP = 4;
// How much of a glow shows between the wisps of the weather fog and in them, and how much finer
// the wisps are than the banks.
const GLOW_THIN = 0.6, GLOW_THICK = 1.2, GLOW_WISP = 3.3;
// About how bright the outlines' ink is on screen (retro.ts's INK).
const INK_SHOWN = 0.08;

// Every uniform the fog node reads is in the render group, uploaded once a render and shared by
// every object drawn. One in three's default object group is uploaded only when that object's
// own bindings are refreshed, and three skips that for an object whose material has no nodes of
// its own and whose instances never change (NodeMaterialObserver.needsRefresh): a loot site's
// truck kept the fog range of the zoom it was first drawn at, and zoomed out was a grey slab.
export class FogOfWar {
  private tex: THREE.DataTexture;
  private node = texture(blank());
  private uSize = uniform(new THREE.Vector2(1, 1)).setGroup(renderGroup);
  private uOn = uniform(0).setGroup(renderGroup);
  // How bright ground seen before stays: dimmer at night, black in brutal's, near full by day
  // on hard and brutal. Eased from one to the other as the day breaks and night falls.
  private uMem = uniform(0.4).setGroup(renderGroup);
  // 1 by day on hard and brutal, eased: found ground keeps most of its colour and loses the
  // olive cast of a remembered map. 0 at night and on easy and normal.
  private uDay = uniform(0).setGroup(renderGroup);
  // How bright ground never seen is: pitch black at night.
  private uNever = uniform(0.07).setGroup(renderGroup);
  // 1 at night (hard and brutal): ground the team has never seen takes its lines with it.
  private uBlind = uniform(0).setGroup(renderGroup);
  private shown = new Float32Array(0);
  private seen = new Float32Array(0);
  private vision: Game['vision'] = null;
  // Textures swapped out, disposed once they have gone unused for a few frames.
  private retired: { tex: THREE.DataTexture; frames: number }[] = [];
  // Fog and rain close in round your survivor: past about their sight the world fades into
  // the fog colour, by uHaze at most. Every difficulty, fog of war or not.
  private uHaze = uniform(0).setGroup(renderGroup);
  private uEye = uniform(new THREE.Vector2()).setGroup(renderGroup);
  private uNear = uniform(8).setGroup(renderGroup);
  private uFar = uniform(14).setGroup(renderGroup);
  // The Hueys' searchlights' pools (World.setHueys): x, z the point under the lamp, its radius
  // and how strong, 0 by day. What they light shows as in sight, worked out here and not read
  // from the tile texture, which holds the map's edge tile past it: the evac Huey flies out
  // over the forest beyond the edge, and its light goes with it.
  private uPools = Array.from({ length: POOLS }, () => uniform(new THREE.Vector4()).setGroup(renderGroup));
  // Gunfire and explosions lighting the weather fog (fogglow.ts): each glow's x, z and one over
  // its radius squared, and its colour times how bright it is. uGlowOn is 0 with no weather fog
  // or nothing firing, and the fog node then leaves them alone.
  private uGlows = Array.from({ length: GLOWS }, () => uniform(new THREE.Vector3(0, 0, 1)).setGroup(renderGroup));
  private uGlowRgb = Array.from({ length: GLOWS }, () => uniform(new THREE.Vector3()).setGroup(renderGroup));
  private uGlowOn = uniform(0).setGroup(renderGroup);
  // The burning flares: x, z, radius and how strong, 0 for none. Weather fog thins in a flare's
  // light, for what it shows is in sight there, and what is left of it glows pink, the more
  // the nearer.
  private uFlares = Array.from({ length: FLARES }, () => uniform(new THREE.Vector4()).setGroup(renderGroup));
  // 1 while a Huey's searchlight is on: what flies with it (its hull, rotor, gunner and the
  // crate on its sling, exempt()) is never cut by the fog of war, only hazed by distance and
  // weather. The fog node reads the tile under a surface, and the nose and tail of a Huey
  // whose pool the weather has shrunk hung out over the dark, black with a dithered cut.
  private uAir = uniform(0).setGroup(renderGroup);
  // The fog node and the haze for the outline pass, for what exempt() was given.
  private airFog: THREE.Node<'vec4'>;
  private airHazed: THREE.Node<'float'>;

  // How far a surface has gone into the haze, 0..1: the distance fog and the weather's
  // together, as the fog node mixes them, and at night the dark the team has never seen; more under
  // a glow in the weather fog. The outline pass (retro.ts) fades lines by it.
  readonly hazed: THREE.Node<'float'>;

  constructor(scene: THREE.Scene) {
    this.tex = this.node.value as THREE.DataTexture;
    const f = scene.fog as THREE.Fog;
    // The scene's Fog stays the one place its colour and range are set (world.ts); these read
    // it before each render.
    const color = uniform(new THREE.Color()).setGroup(renderGroup).onRenderUpdate(() => f.color);
    const near = uniform(0).setGroup(renderGroup).onRenderUpdate(() => f.near), far = uniform(0).setGroup(renderGroup).onRenderUpdate(() => f.far);
    // Past the map's edge the texture holds its edge tile for ever: at night (hard and brutal) an
    // edge tile in sight or found would show a strip on out to the horizon, so there sight and
    // memory fade out over OFF_MAP tiles. By day, and on easy and normal, the edge tile holds.
    const past = max(max(positionWorld.xz.negate(), positionWorld.xz.sub(this.uSize)), 0).length();
    const t = this.node.sample(positionWorld.xz.div(this.uSize))
      .mul(float(1).sub(smoothstep(0, OFF_MAP, past).mul(this.uBlind).mul(float(1).sub(this.uDay))));
    // Distance first, so far ground the team has never seen is dark, not haze.
    const dist = rangeFogFactor(near, far);
    // The weather's haze gathers with distance from your survivor (or the view), heavier in
    // banks that drift with the wind, so it lies over the land in patches rather than as an
    // even wash over the whole view.
    // How near a flare a spot is: 1 at one, 0 at its light's edge.
    const flareAt = (p: THREE.Node<'vec2'>) => {
      let by: THREE.Node<'float'> = float(0);
      for (const u of this.uFlares) by = max(by, float(1).sub(smoothstep(u.z.mul(0.35), u.z.add(1), p.sub(u.xy).length())).mul(u.w));
      return by;
    };
    const hazeAt = (p: THREE.Node<'vec2'>, flare: THREE.Node<'float'>) => {
      const k = smoothstep(0.3, 0.72, noise(p.mul(0.09).add(uFogDrift)));
      const far0 = smoothstep(this.uNear, this.uFar, p.sub(this.uEye).length());
      // Even on a clear day the air is dusty: past the survivor's sight a little of it gathers
      // in the same banks, so the far ground lies a shade paler and flatter than the near.
      const dust = far0.mul(k).mul(DUST_HAZE);
      return clamp(far0.mul(this.uHaze).mul(k.mul(0.8).add(0.3)).add(k.mul(uFogAmt).mul(0.35)).add(dust), 0, 0.92)
        .mul(float(1).sub(flare.mul(FLARE_THIN)));
    };
    const flare = flareAt(positionWorld.xz), amt = hazeAt(positionWorld.xz, flare);
    // And how strongly a flare lights the weather fog there: steep, most of it in the first tiles.
    let glare: THREE.Node<'float'> = float(0);
    for (const u of this.uFlares) glare = max(glare, pow(max(float(1).sub(positionWorld.xz.sub(u.xy).length().div(u.z)), 0), 2.5).mul(pow(u.w, FADE)));
    // The haze is the picture's dust and damp, warm grey, not the cold sky's grey; pink
    // round a flare.
    const haze = mix(mix(color, vec3(luminance(color)).mul(vec3(1.05, 1.0, 0.84)), 0.5),
      mix(vec3(0.34, 0.12, 0.08), vec3(0.8, 0.36, 0.26), glare), max(flare.mul(0.3), glare).mul(uFogAmt));
    // Fire in the weather fog lights the haze and only the haze: a veil of light laid over the
    // picture, the same over what stands in the weather fog as over the ground round it. So it is
    // worked out at the ground behind the pixel, along the view, not at the surface's own feet: a
    // survivor's head lies two tiles in front of the ground drawn beside it, and a glow of its
    // own there drew the head on the haze. Strongest where the banks are thickest; none on what
    // the haze has not reached itself.
    const veil = Fn(() => {
      const light = vec3(0).toVar();
      If(this.uGlowOn.greaterThan(0), () => {
        const up = positionWorld.y, ahead = positionWorld.xz.sub(cameraPosition.xz);
        const ground = positionWorld.xz.add(ahead.mul(up.div(max(cameraPosition.y.sub(up), 1)))).toVar();
        for (let i = 0; i < GLOWS; i++) {
          const d = ground.sub(this.uGlows[i].xy);
          const f = max(float(1).sub(dot(d, d).mul(this.uGlows[i].z)), 0);
          light.addAssign(this.uGlowRgb[i].mul(f.mul(f)));
        }
        // Many at one spot level off rather than add up to a white blob.
        light.divAssign(max(light.r, max(light.g, light.b)).mul(GLOW_KNEE).add(1));
        // Wisps, drifting with the banks, so a glow is no even disc.
        light.mulAssign(mix(GLOW_THIN, GLOW_THICK, smoothstep(0.2, 0.8, noise(ground.mul(0.09).add(uFogDrift).mul(GLOW_WISP)))));
        light.mulAssign(min(hazeAt(ground, flareAt(ground)), amt.mul(1.5)));
      });
      return light;
    })().toVar();
    // A line is as much darker than its fill as the fill is brighter than ink (retro.ts), so the
    // veil would deepen the lines of what the weather fog hides. This is how much of a line to
    // keep for it to stay as faint as it is unlit, going by the haze's brightness as shown.
    const shownAt = (c: THREE.Node<'vec3'>) => max(sqrt(luminance(c)).sub(INK_SHOWN), 0.05);
    const kept = shownAt(haze).div(shownAt(haze.add(veil)));
    // At night what the team has never seen is wholly in the dark, its lines too: ink is lighter
    // than black, and a line there would draw every house and wreck on the black ground, and by
    // its opened look whether it was searched. Ground any of the team has found (the host's
    // shared map, green) keeps its lines, a silhouette of what stands there, lit or not. The
    // same eased, narrowed tile value as the fill's, without its dither: the line fades out over
    // the half tile the fill's dithered edge spans, so none is left drawn past it.
    // A Huey's pool: 1 inside, falling to 0 over its last POOL_EDGE tiles, as strong as dusk is.
    let pool: THREE.Node<'float'> = float(0);
    for (const u of this.uPools) {
      const d = positionWorld.xz.sub(u.xy).length();
      pool = max(pool, float(1).sub(smoothstep(u.z.sub(POOL_EDGE), u.z, d)).mul(u.w));
    }
    const never = float(1).sub(smoothstep(0.2, 0.8, t.g)).mul(this.uBlind).mul(float(1).sub(pool));
    this.hazed = float(1).sub(float(1).sub(dist).mul(float(1).sub(amt)).mul(float(1).sub(never)).mul(kept));
    this.airHazed = float(1).sub(float(1).sub(dist).mul(float(1).sub(amt)).mul(float(1).sub(never.mul(float(1).sub(this.uAir)))).mul(kept));
    // free: how far the fog of war leaves a surface alone, 0 for the ground and all on it.
    const fog = (free: THREE.Node<'float'> | number) => Fn(() => {
      // The edge of sight is a band of dithered pixels, not a blur: the eased, filtered tile
      // values are narrowed to half a tile and cut against a dither laid on the ground in
      // cells of about two scene pixels, so it stays put as the view moves. (The fog node
      // cannot read the screen coordinate; a pattern on the screen would swim anyway.)
      const b = bayerAt(floor(positionWorld.xz.mul(11)));
      const lit = step(b, max(smoothstep(0.2, 0.8, t.r), pool)), mem = step(b, smoothstep(0.2, 0.8, t.g));
      // Never seen: near black. Seen before: dim and drained of colour, the way a map
      // remembers ground but not what walks on it; at night, never seen is black and seen nearly so. In sight: as it is.
      // By day on hard and brutal, found ground shows nearly as it is, the edge of sight still
      // readable; never seen stays black.
      const shade = mix(mix(this.uNever, this.uMem, mem), float(1), lit);
      const sat = mix(mix(float(0.3), float(DAY_SAT), this.uDay), float(1), lit);
      const tint = mix(vec3(0.96, 0.92, 0.66), vec3(1), this.uDay.mul(0.75));
      const c = mix(mix(output.rgb, haze, dist), haze, amt).add(veil)
        .add(vec3(0.16, 0.055, 0.04).mul(glare).mul(uFogAmt));
      // Out of sight, the ground goes to a dark olive, not grey.
      const dark = mix(vec3(luminance(c)), c, sat).mul(shade).mul(mix(tint, vec3(1), lit))
        .add(vec3(0.02, 0.021, 0.008).mul(float(1).sub(lit)).mul(step(0.01, this.uNever)));
      return vec4(mix(c, dark, this.uOn.mul(float(1).sub(free))), output.a);
    })();
    scene.fogNode = fog(0);
    this.airFog = fog(this.uAir);
  }

  // Materials of what flies with a Huey: out of the fog of war while its light is on (air),
  // hazed as the rest of the scene. Their outlines keep to the same rule.
  exempt(...mats: THREE.NodeMaterial[]): void {
    const node = this.airFog, hazed = this.airHazed;
    for (const m of mats) {
      // As NodeMaterial.setupFog does with the scene's fog node, with this one.
      m.setupFog = (_b, out) => {
        output.assign(out);
        return vec4(node.toVar());
      };
      // One that writes no normal (a blur, no crease) keeps its own.
      if (!m.mrtNode) m.mrtNode = mrt({ output, normal: vec4(normalView, hazed) });
    }
  }

  // How strong the Hueys' lights are, 0 by day: above a little the Huey is wholly exempt.
  air(k: number): void {
    this.uAir.value = Math.min(1, Math.max(0, k * 4));
  }

  // Eases the texture towards the team's sight, and the haze towards the weather's; call once
  // a rendered frame. tx, tz: the view target, where the haze centres with no survivor of yours up.
  // eye: where the haze closes in round instead of the survivor, and r further out than their
  // sight (riding with the evac Huey).
  update(game: Game, dt: number, tx: number, tz: number, eye: { x: number; y: number; r: number } | null = null): void {
    this.haze(game, dt, tx, tz, eye);
    for (let i = this.retired.length - 1; i >= 0; i--) {
      if (--this.retired[i].frames > 0) continue;
      this.retired[i].tex.dispose();
      this.retired.splice(i, 1);
    }
    const v = game.vision;
    // On hard and brutal the sun comes up in every break: found ground shows nearly in full
    // daylight, and goes back to the night's memory (black in brutal's) when the wave starts.
    const dark = !!game.welcome?.dark, day = dark && !game.night() ? 1 : 0;
    const mem = day ? DAY_MEM : game.lightOnly() ? 0 : dark ? NIGHT_MEM : FOG_MEM;
    if (v !== this.vision) {
      this.vision = v;
      this.uOn.value = v ? 1 : 0;
      // A new sight, on joining or a change of difficulty, takes its look at once.
      this.uMem.value = mem; this.uDay.value = day;
      this.uNever.value = dark ? 0 : 0.07;
      this.uBlind.value = v && dark ? 1 : 0;
      if (v) {
        // A new sight (the host changed the difficulty) on the same map keeps the texture and
        // rewrites it. One of another size takes a new one, and the old is disposed only once
        // frames have been drawn without it: the fog node still has it bound until the next
        // render, and WebGPU fails every submit that uses a destroyed texture.
        const img = this.tex.image as { width: number; height: number };
        if (img.width !== v.w || img.height !== v.h) {
          this.retired.push({ tex: this.tex, frames: 30 });
          this.tex = new THREE.DataTexture(new Uint8Array(v.w * v.h * 4), v.w, v.h, THREE.RGBAFormat);
          this.tex.magFilter = THREE.LinearFilter; this.tex.minFilter = THREE.LinearFilter;
          this.tex.wrapS = this.tex.wrapT = THREE.ClampToEdgeWrapping;
          this.node.value = this.tex;
          this.uSize.value.set(v.w, v.h);
        }
        this.shown = new Float32Array(v.w * v.h);
        this.seen = new Float32Array(v.w * v.h);
        // The first look is instant: no fade in from black on joining.
        const px = this.tex.image.data as Uint8Array;
        for (let i = 0; i < v.now.length; i++) {
          this.shown[i] = v.now[i]; this.seen[i] = v.seen[i];
          px[i * 4] = v.now[i] * 255; px[i * 4 + 1] = v.seen[i] * 255; px[i * 4 + 3] = 255;
        }
        this.tex.needsUpdate = true;
      }
    }
    if (!v) return;
    const e = game.alwaysNight ? 1 : Math.min(1, dt * DAWN_RATE);
    this.uMem.value = ease(this.uMem.value, mem, e);
    this.uDay.value = ease(this.uDay.value, day, e);
    const k = Math.min(1, dt * 6), now = v.now, seen = v.seen, sh = this.shown, se = this.seen;
    const px = this.tex.image.data as Uint8Array;
    let moved = false;
    for (let i = 0; i < now.length; i++) {
      const a = sh[i], b = se[i];
      const na = Math.abs(now[i] - a) < 0.004 ? now[i] : a + (now[i] - a) * k;
      const nb = Math.abs(seen[i] - b) < 0.004 ? seen[i] : b + (seen[i] - b) * k;
      if (na === a && nb === b) continue;
      sh[i] = na; se[i] = nb;
      px[i * 4] = na * 255; px[i * 4 + 1] = nb * 255;
      moved = true;
    }
    if (moved) this.tex.needsUpdate = true;
  }

  // The Hueys' pools this frame, from World.setHueys.
  pools(p: readonly HueyPool[]): void {
    for (let i = 0; i < POOLS; i++) {
      const a = p[i];
      if (a) this.uPools[i].value.set(a.x, a.y, a.r, a.k);
      else this.uPools[i].value.w = 0;
    }
  }

  // The glows this frame; night is World's, 0 by day to 1 at dusk.
  glows(g: FogGlow, night: number): void {
    const k = g.strength * (GLOW_DAY + (GLOW_NIGHT - GLOW_DAY) * night);
    let on = 0;
    for (let i = 0; i < GLOWS; i++) {
      const v = g.lit[i] * k;
      this.uGlowRgb[i].value.set(g.tone[i * 3], g.tone[i * 3 + 1], g.tone[i * 3 + 2]).multiplyScalar(v);
      if (v <= 0) continue;
      this.uGlows[i].value.set(g.x[i], g.z[i], 1 / (g.r[i] * g.r[i]));
      on = 1;
    }
    this.uGlowOn.value = on;
  }

  // The burning flares this frame, the nearest the view first, from Flares.update.
  flares(p: readonly FlarePool[]): void {
    for (let i = 0; i < FLARES; i++) {
      const a = p[i];
      if (a) this.uFlares[i].value.set(a.x, a.y, a.r, a.k);
      else this.uFlares[i].value.w = 0;
    }
  }

  // How clearly x, z shows through the haze right now, 1 clear .. 0 lost in it, as the fog
  // node fades it: for what is drawn over the scene, the labels, to fade with it.
  clarity(x: number, z: number): number {
    const d = Math.hypot(x - this.uEye.value.x, z - this.uEye.value.y);
    const n = this.uNear.value, f = this.uFar.value, t = Math.min(1, Math.max(0, (d - n) / Math.max(1e-3, f - n)));
    let flare = 0;
    for (const { value: u } of this.uFlares) {
      const e = Math.min(1, Math.max(0, (Math.hypot(x - u.x, z - u.y) - u.z * 0.35) / (u.z * 0.65 + 1)));
      flare = Math.max(flare, (1 - e * e * (3 - 2 * e)) * u.w);
    }
    return 1 - t * t * (3 - 2 * t) * this.uHaze.value * (1 - flare * FLARE_THIN);
  }

  // The haze centres on the view even with your survivor up (#demo&site=, looking at a place
  // far from them).
  atView = false;

  // The haze follows your survivor, or the view with none up, and reaches as far as you see.
  private haze(game: Game, dt: number, tx: number, tz: number, eye: { x: number; y: number; r: number } | null): void {
    const f = game.cur, me = game.me(), k = Math.min(1, dt * 1.5);
    const see = game.welcome ? sightMul(f.weather, f.weatherAmt) : 1;
    const up = me && me.flags & PF_ALIVE;
    if (eye) this.uEye.value.set(eye.x, eye.y);
    else if (up && !this.atView) this.uEye.value.set(game.prx[me.id], game.pry[me.id]);
    else this.uEye.value.set(tx, tz);
    // With a flashlight the haze sits out at the end of its beam; goggles see as by day, and
    // by day (every break, on hard and brutal too) a survivor sees DAY_SIGHT.
    const s = survivorSight(game.welcome?.dark ?? 0, game.welcome?.cone ?? 0, game.night(), !!(up && me.goggles), !!(up && me.cur === RIFLE));
    const r = (s.beam || s.all) * see, out = eye?.r ?? 0;
    this.uNear.value += (r * 0.55 + out - this.uNear.value) * k;
    this.uFar.value += (r * 1.15 + out - this.uFar.value) * k;
    this.uHaze.value += (Math.min(1, (1 - see) / 0.6) * 0.9 - this.uHaze.value) * k;
  }
}

// Eases a towards b by share e, and settles on b once close.
function ease(a: number, b: number, e: number): number {
  return Math.abs(b - a) < 0.002 ? b : a + (b - a) * e;
}

function blank(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 0, 255]), 1, 1, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
}
