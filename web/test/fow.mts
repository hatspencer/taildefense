// The fog of war's texture (src/scene/sightfade.ts) and the version that says when the team's
// sight changed (src/vision.ts). The texture must hold, byte for byte and frame for frame, what
// the plain pass over every tile gives (Plain below), through survivors walking, a flare burning
// out, a house entered, day and night, frames of any length and several host frames to one drawn.
// No tile is read once the sight has settled, and few are while a survivor walks. The version
// moves only when the sight does, for the minimap (src/hud/minimap.ts) to skip its own pass, and
// a new sight (src/scene/fow.ts) never blinks dark. Run by `npm run check`.
import { load } from './bundle.mts';

const { Vision } = await load<typeof import('../src/vision.ts')>('vision.ts');
const { SightFade } = await load<typeof import('../src/scene/sightfade.ts')>('scene/sightfade.ts');
const { FogOfWar } = await load<typeof import('../src/scene/fow.ts')>('scene/fow.ts');
const { Minimap } = await load<typeof import('../src/hud/minimap.ts')>('hud/minimap.ts');
const { Game } = await load<typeof import('../src/state.ts')>('state.ts');
const THREE = await import('three/webgpu');
type Sight = InstanceType<typeof Vision>;
type Args = Parameters<Sight['update']>;

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok && bad++ < 20) console.error(`fow: ${what}`);
}

// The pass as it was: every tile, every frame.
class Plain {
  v: Sight; shown: Float32Array; seen: Float32Array; px: Uint8Array;
  constructor(v: Sight) {
    this.v = v;
    this.shown = Float32Array.from(v.now); this.seen = Float32Array.from(v.seen);
    this.px = new Uint8Array(v.w * v.h * 4);
    for (let i = 0; i < v.now.length; i++) { this.px[i * 4] = v.now[i] * 255; this.px[i * 4 + 1] = v.seen[i] * 255; this.px[i * 4 + 3] = 255; }
  }
  step(k: number): boolean {
    const { now, seen } = this.v, sh = this.shown, se = this.seen, px = this.px;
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
    return moved;
  }
}

// PF_ALIVE, K_CORE, EffectKind.Flare, Weather.Fog: const enums and numbers of protocol.ts.
const ALIVE = 2, CORE = 1, FLARE = 10, FOG = 1;
interface P { id: number; x: number; y: number; aim: number }
interface Scene { ps: P[]; flare?: { x: number; y: number; r: number }; fog?: number; night?: boolean }
let s = 1;
const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;

function world(w: number, h: number, dark: number, cone: number) {
  // Two houses (SiteKind.House is walled), a tile of wall round each.
  const sites = [{ kind: 0, x: (w >> 1) + 6, y: h >> 1, w: 9, h: 7 }, { kind: 0, x: 3, y: 3, w: 8, h: 8 }];
  const wd = { sites, structs: [{}], dark, cone, you: 0, buildRadius: 15 } as unknown as Args[1];
  const v = new Vision(w, h, wd);
  const look = (c: Scene) => v.update({
    nPlayers: c.ps.length, players: c.ps.map((p) => ({ ...p, flags: ALIVE, goggles: false, cur: 0 })),
    nStructs: 1, sAlive: [1], sKind: [CORE], sX: [w >> 1], sY: [h >> 1], sW: [3], sH: [3], sLv: [], sEvo: [],
    weather: c.fog ? FOG : 0, weatherAmt: c.fog ?? 0,
    nEffects: c.flare ? 1 : 0, eKind: [FLARE], eX: [c.flare?.x ?? 0], eY: [c.flare?.y ?? 0], eR: [c.flare?.r ?? 0],
  } as unknown as Args[0], wd, (c.fog ?? 0) > 0.4, c.night ?? false);
  return { v, look, sites };
}

function same(a: Uint8Array, b: Uint8Array): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return a.length === b.length;
}

// A walk, the same for both passes. The second map's width is no multiple of 4 or 8.
for (const [w, h, dark, cone, frames] of [[640, 400, 3, 11, 360], [101, 67, 7, 0, 2500], [101, 67, 0, 0, 1500]] as const) {
  const { v, look, sites } = world(w, h, dark, cone), name = `${w}x${h}, dark ${dark}`;
  const ps: P[] = [0, 1, 2, 3].map((id) => ({ id, x: w / 2 + id * 3 - 5, y: h / 2 + 5, aim: id }));
  look({ ps, night: true });
  let plain = new Plain(v), px = new Uint8Array(w * h * 4), fade = new SightFade(v, px);
  want(`${name}: the first look`, same(px, plain.px));
  let moves = 0, still = 0;
  for (let n = 0; n < frames; n++) {
    const phase = Math.floor(n / 100) % 5;
    // Several host frames to a drawn one now and then, and drawn frames with none between.
    const looks = n % 3 ? 0 : n % 21 ? 1 : 3;
    for (let l = 0; l < looks; l++) {
      // Every fifth stretch they stand, and the sight settles.
      if (phase !== 4) {
        for (const p of ps) {
          p.aim += rnd() * 0.4 - 0.15;
          p.x = Math.min(w - 0.1, Math.max(0, p.x + (rnd() - 0.4) * 1.2)); p.y = Math.min(h - 0.1, Math.max(0, p.y + (rnd() - 0.45) * 1.2));
        }
        // One turns up inside a house, one off across the map.
        if (n % 150 === 0) { ps[1].x = sites[0].x + 4; ps[1].y = sites[0].y + 3; }
        if (n % 210 === 0) { ps[2].x = rnd() * w; ps[2].y = rnd() * h; }
      }
      look({ ps, night: phase > 1, fog: phase === 2 ? 0.9 : 0, flare: phase === 3 ? { x: w * 0.7, y: h * 0.2, r: 16 } : undefined });
    }
    // The host changed the difficulty, or the page rejoined: both start over from the sight.
    if (n === 330) { plain = new Plain(v); px = new Uint8Array(w * h * 4); fade = new SightFade(v, px); }
    // Frames of no time, long ones, and those of 60 and 144 Hz.
    const dt = n % 17 === 0 ? 0 : n % 53 === 0 ? 0.25 : n % 2 ? 1 / 60 : 1 / 144, k = Math.min(1, dt * 6);
    const a = plain.step(k), b = fade.step(k);
    want(`${name}: frame ${n}: moved ${b}, the plain pass ${a}`, a === b);
    if (!same(px, plain.px)) { want(`${name}: frame ${n}: the texture differs from the plain pass's`, false); break; }
    if (a) moves++; else still++;
  }
  want(`${name}: the walk eased ${moves} frames and settled ${still}`, moves > frames / 4 && still > frames / 50);
}

// How many tiles a drawn frame reads.
{
  const w = 640, h = 400, { v, look } = world(w, h, 7, 0), p: P = { id: 0, x: 200, y: 120, aim: 0 };
  look({ ps: [p], night: true });
  const sight = { w, h, now: v.now, seen: v.seen, rowAt: v.rowAt, get version() { return v.version; } };
  const fade = new SightFade(sight, new Uint8Array(w * h * 4));
  let reads = 0;
  sight.now = new Proxy(v.now, { get: (a, i) => { reads++; return Reflect.get(a, i, a); } });
  const at = v.version;
  for (let i = 0; i < 5; i++) { look({ ps: [p], night: true }); fade.step(0.1); }
  want(`${reads} tiles read with nobody moving`, reads === 0);
  want('the version moved with nobody moving', v.version === at);
  p.x += 1; look({ ps: [p], night: true });
  want('the version stood still when a survivor walked', v.version === at + 1);
  fade.step(0.1);
  want(`${reads} tiles read for one survivor's step`, reads > 0 && reads <= 16 * w);
  let n = 1;
  while (fade.step(0.1) && n < 200) n++;
  reads = 0; fade.step(0.1);
  want(`${reads} tiles read once the step had eased (${n} frames)`, reads === 0 && n > 20 && n < 100);
  // In thick weather fog a teammate's light is off the minimap: the version moves for that too.
  look({ ps: [{ ...p, id: 1 }], night: true });
  const was = v.version;
  look({ ps: [{ ...p, id: 1 }], night: true, fog: 0.41 });
  want('the version stood still when a teammate went off the minimap', v.version > was);
}

// A new sight takes the screen with its first look, not before it, dark all over.
{
  const w = 64, h = 48, a = world(w, h, 7, 0), b = world(w, h, 3, 11), ps: P[] = [{ id: 0, x: 20, y: 20, aim: 0 }];
  const scene = new THREE.Scene(), game = new Game();
  scene.fog = new THREE.Fog(0, 1, 2);
  const fow = new FogOfWar(scene as never), lit = () => {
    const px = (fow as unknown as { tex: { image: { data: Uint8Array } } }).tex.image.data;
    let n = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i] === 255) n++;
    return n;
  };
  const inSight = (v: Sight) => v.now.reduce((n, t) => n + t, 0);
  a.look({ ps, night: true });
  game.vision = a.v; fow.update(game as never, 1 / 60, 0, 0);
  want('the first look is not on the screen', lit() === inSight(a.v));
  game.vision = b.v; fow.update(game as never, 1 / 60, 0, 0);
  want(`${lit()} tiles lit before a new sight's first look, ${inSight(a.v)} before it came`, lit() === inSight(a.v));
  b.look({ ps, night: true }); fow.update(game as never, 1 / 60, 0, 0);
  want("a new sight's first look is not on the screen", lit() === inSight(b.v));
}

// The minimap's fog of war is made again when the sight, whose it shows or the game's sight
// object changes, and only then.
{
  let puts = 0;
  const cx = { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => { puts++; }, drawImage: () => {} };
  (globalThis as { document?: unknown }).document = { createElement: () => ({ getContext: () => cx }) };
  const a = world(64, 48, 7, 0), b = world(64, 48, 7, 0), p: P = { id: 1, x: 20, y: 20, aim: 0 };
  let thick = false;
  const game = { vision: a.v, welcome: { dark: 7 }, fogged: () => thick };
  const map = Object.assign(Object.create(Minimap.prototype), { ctl: { game }, ctx: cx, canvas: {} }) as { drawFog(): void };
  const made = (what: string, n: number) => { puts = 0; map.drawFog(); want(`the minimap's fog of war made ${puts} times ${what}`, puts === n); };
  a.look({ ps: [p] }); b.look({ ps: [{ ...p, x: 40 }] });
  made('at first', 1);
  a.look({ ps: [p] }); made('with nobody moving', 0);
  thick = true; made('when thick weather fog came', 1);
  game.vision = b.v; made('for a new sight of the same version', 1);
  made('drawn again', 0);
}

if (bad) process.exit(1);
console.log('fow: ok');
