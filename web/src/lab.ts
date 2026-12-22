import {
  Art, ART_TIME, BlastKind, CROWBAR, EffectKind, FISSURE_EVERY, GREAT, OWNED_BREAKER, OWNED_TEMPERED, TRACER_HELI, TRACER_SPLIT, TRACER_HOMERUN, TRACER_HOMERUN_ROUND, K_TESLA, KATANA, OWNED_DUAL, OWNED_DUAL_KATANA, OWNED_DUAL_SMG, SMG, TRACER_FLASH, TRACER_FOLLOW, TRACER_GREAT,
  TRACER_KATANA, TRACER_MOON, THROW_FLIGHT, TRACER_CANNON, TRACER_SIXTH, TRACER_SLUG, TRACER_AP, TRACER_AM, TRACER_HELL, TRACER_SUPPR, TRACER_BUSTER, K_SNIPER, TURRET_TRACKS, TRACER_ARC, TRACER_NAPALM, Weather, CX_AIR, CX_HELD, K_BAIT, K_CATAPULT, K_ARMORY, K_CANNON, K_CORE, K_FROST, K_GATE, K_GUN, K_MISSILE, K_PYLON, K_WALL, CF_ASLEEP, CF_BURNING, CF_GUARD, CF_STRIKE, CF_WINDUP, Emote, EvacStage, Order, PF_ALIVE, PF_CONNECTED, PF_FIRING, PF_HURT, PF_MOVING, PF_RELOADING, Player, RIFLE, SiteKind, type SiteDef, Tile, yard,
} from './protocol';
import type { Game } from './state';
import type { Effects } from './scene/effects';
import { BASE_LAB_ROW } from './scene/base';
import { railLab, type RailLab } from './scene/railplan';
import { placeSites, siteView, standBy } from './demo/places';
import { benchFrame, SCENES, sceneByName, type NamedScene } from './scene/hero/bench';

// #lab: the animation bench. Each creep kind in a row, one column per state (walking back and
// forth, idle, attacking, hit, burning, asleep, dying), and the survivors beside them, each
// showing a pose: walking a circle while aiming one way (so strafing and backpedalling show),
// sprinting, kneeling to search and to revive, reloading, taunting (1.6 s in every 3; &taunt: all of
// them, on top of their poses) and down, firing dual
// pistols (dual SMGs with &gun=2), and caught and thrown by a mauler, each at its own health so the HUD's team list
// shows every state; then the legendaries: the katana's combo, a pair of katanas, Flash Draw,
// the greatsword's combo, Skyfall, the evolved blades (Moonlit Edge, the greatsword's
// follow-through), the crowbar's Home Run, plain and Bonebreaker's, and Worldsplitter: a
// tempered greatsword raised and slammed down, the shockwave going out every way, the ground it
// cracks erupting, and Worldbreaker detonating it as it closes. Past them, the turret evolutions' shots ('fx'): a napalm missile flying
// and bursting, and an arc web striking a knot of points. Past those ('huey'), a supply Huey
// hovering with its door gunner sweeping the ground around it. And ('sniper') the demo base's
// sniper tower made fully upgraded, its laser on a big creep pacing to and fro outside the wall
// and a round into it every 1.45 s, its fastest reload: the recoil, the blast and the laser
// coming back on. A survivor ('awm', h19) holds a fully bought Rifle, the AWM, firing it at its
// rate, holding still for three rounds at a time.
// 'fogglow' is a view of its own too: gunfire and explosions lighting the weather fog, a teammate
// firing where the weather fog hides them from you.
// Past that ('traps'), a bait pit and a catapult pit going off on a loop over a stream of creeps,
// with the state bits the host sends: the pit knotting eight walkers and letting them go, the
// catapult throwing three at a time back up the road, or, with &water, off the
// shore of the nearest lake into it, where they drown. It takes the demo's world over after
// its first frame and stops it, then poses everything itself.
//
// 'hb' is the survivors' bench scenes (scene/hero/bench): survivor 0 alone plays &scene=NAME
// on a loop (the first scene without it), &arch=N in that archetype's outfit; with &alone it is
// the player's own and the camera goes with it. Its health drops with each blow, a little or by
// what the scene takes, and comes back after. &mate lays a second survivor down 1.5 tiles ahead of
// it, to kneel at in react-revive (on 'h', ahead of the reviver or of the one with &alone);
// &from=D stands a walker D degrees round from where it faces, striking at each blow.
//
// 'art' is another thing: the reference line-up, held beside docs/artdirection.png. Nothing of
// the bench, only the picture's four survivors (paramedic, mechanic, hunter, student) in a row
// above five of the dead (walker, swarmer for the crawler, spitter for the grabber, brute,
// runner), standing at rest where the picture has them and turned as it turns them.
// &fig=0..8 looks at one of them. With `still` the bench's survivors stand at rest too
// instead of their poses, and `arch` (0..9) puts every one of them in that archetype's outfit.

// The lab's taunt comes round every TAUNT_LOOP seconds.
const TAUNT_LOOP = 3;
// The bench survivor's light blow takes LIGHT_HIT of 100 health, and its health comes back
// HIT_BACK seconds after the last blow, the reaction over.
const LIGHT_HIT = 6, HIT_BACK = 1.2;
// &mate: the downed survivor's player id, and how far ahead of the bench's ground it lies:
// about where a revive order stops walking (aggro.go reviveReach 1.6, a step a tick short).
const MATE_ID = 40, MATE_AT = 1.5;

const COLS = ['walk', 'idle', 'attack', 'hit', 'burn', 'sleep', 'die'] as const;

// A survivor's look from its parts (see scene/look.ts for the bits); no glasses.
const look = (arch: number, skin: number, body: number, style: number, hair: number, beard: number, build: number, height: number) =>
  (arch | skin << 4 | body << 7 | style << 9 | hair << 13 | beard << 16 | build << 18 | height << 20 | 1 << 22) >>> 0;
// The line-up's survivors: across (tiles from the middle), the player slot (its colour: teal,
// blue, orange, purple), the look and the way each faces (0 east, a quarter turn south, towards
// the camera).
const ART_LIVING: [number, number, number, number][] = [
  [-2.7, 5, look(0, 5, 0, 2, 0, 0, 1, 2), 0.6],
  [-1.0, 0, look(1, 4, 0, 2, 2, 1, 2, 2), 0.9],
  [0.8, 6, look(2, 5, 0, 3, 2, 2, 2, 2), 0.35],
  [2.7, 4, look(3, 5, 1, 1, 3, 0, 0, 1), 0.3],
];
// The dead below them: across, the creep kind, the way it faces.
const ART_DEAD: [number, number, number][] = [[-3.4, 0, 0.9], [-1.8, 2, 0.7], [-0.25, 4, 0.25], [1.6, 3, 1.3], [3.45, 1, 1.9]];
// The rows are this far apart on the ground, the dead nearer the camera.
const ART_ROWS = 3.05;
const DX = 3.2, DY = 3.6;
// The way #lab=traps's catapult faces: 3 eighths of a turn from east towards south.
const LAB_FACING = 3;
// When in the catapult's round what it threw comes down.
const CAT_LAND = 2.1;
// #lab=traps&water: the catapult by a lake, throwing into it (Lab.catAt).
const LAB_WATER = typeof location !== 'undefined' && new URLSearchParams(location.hash.slice(1)).has('water');
// #lab=loot: every loot prop in a row, unsearched, and the same row searched behind it, with
// survivors among them for scale (&fig=N looks at prop N; &plain puts them on the stage). The
// army's wrecks and the windmill stand after the shrine, &fig=16 to 19. Each entry is the site
// kind, the room it takes along the row and its figure number, its place in the row when not
// given; the expanse's start at 20 (the base's pieces), and the railway's line-up (30 to 39)
// lies apart, north of the row (scene/railplan.ts railLab).
const LOOT_ROW: [number, number, number?][] = [[SiteKind.Crate, 2.6], [SiteKind.Car, 3.4], [SiteKind.Pickup, 3.6], [SiteKind.Police, 4.2], [SiteKind.Ambulance, 4.4],
  [SiteKind.Bus, 4.8], [SiteKind.Army, 4.2], [SiteKind.Fire, 4.6], [SiteKind.Armored, 3.8], [SiteKind.Camper, 4.2], [SiteKind.Moto, 2.6], [SiteKind.Pump, 2.6],
  [SiteKind.Tank, 3.4], [SiteKind.Station, 3], [SiteKind.House, 3], [SiteKind.Shrine, 24],
  [SiteKind.APC, 3.8], [SiteKind.BattleTank, 4.6], [SiteKind.Heli, 8], [SiteKind.Windmill, 4],
  // The military base's pieces (scene/base.ts), &fig=20 to 29.
  ...BASE_LAB_ROW,
  // The radio station and the power line (scene/radio.ts): &fig=40 the bunker, 41 the mast, 42 a
  // pylon (snapped below), 43 the substation, 44 the middle of three pylons in a row with their
  // wires into the substation.
  [SiteKind.Bunker, 5, 40], [SiteKind.Mast, 9, 41], [SiteKind.Pylon, 11, 42], [SiteKind.Pylon, 11, 44], [SiteKind.Pylon, 11, -1], [SiteKind.Substation, 8, 43],
  // The farmstead's barn, silo and tractor (scene/farm.ts), &fig=50 to 52.
  [SiteKind.Barn, 6.5, 50], [SiteKind.Silo, 3.6, 51], [SiteKind.Tractor, 3.2, 52],
  // The wilds' (scene/wilds.ts): &fig=60 the hunter's cabin, 61 the fire lookout, 62 the
  // quarry's digger.
  [SiteKind.Cabin, 7, 60], [SiteKind.Lookout, 6, 61], [SiteKind.Digger, 9, 62],
  // The deck's small places (scene/smallplaces.ts): &fig=70 the boathouse, 71 the survivors'
  // camp's tent, 72 the water tower, 73 its pump hut.
  [SiteKind.Boathouse, 7, 70], [SiteKind.SurvivorCamp, 4, 71], [SiteKind.WaterTower, 4, 72], [SiteKind.PumpHut, 3, 73],
  // The deck's later big places (scene/bigplaces.ts): &fig=80 the scrapyard's fence, 81 its
  // crane, 82 a car stack, 83 the yard office; 84 the fairground's fence, 85 the Ferris wheel,
  // 86 the carousel, 87 a booth, 88 the generator; 89 the sawmill's fence, 90 the mill shed, 91
  // the tool shed, 92 the log pile.
  [SiteKind.Scrapyard, 15, 80], [SiteKind.Crane, 8, 81], [SiteKind.CarStack, 5, 82], [SiteKind.YardOffice, 4, 83],
  [SiteKind.Fairground, 16, 84], [SiteKind.FerrisWheel, 7, 85], [SiteKind.Carousel, 5, 86], [SiteKind.Booth, 4, 87], [SiteKind.FairGen, 3, 88],
  [SiteKind.Sawmill, 15, 89], [SiteKind.MillShed, 6, 90], [SiteKind.ToolShed, 3, 91], [SiteKind.LogPile, 6, 92]];
const BASE_AT = 20, BASE_END = BASE_AT + BASE_LAB_ROW.length;
// How far behind a kind's fresh one its searched one stands: a big place's yard is 9 to 11
// tiles deep, so its two stand further apart than the rest.
const rowGap = (k: number): number => yard(k) ? 13 : 5;
// The deck's places (&fig=70 on) start a second line WRAP_DY tiles north of the first, past
// the railway's line-up: on one line the yards ran off the map's east edge.
const WRAP_AT = SiteKind.Boathouse, WRAP_DY = 80;
// The railway's figures, laid by railLab.
const RAIL_FIG = 30, RAIL_END = 40;
// Where in the row figure n stands.
const rowOf = (n: number): number => { const i = n < 0 ? -1 : LOOT_ROW.findIndex((r, k) => (r[2] ?? k) === n); return i >= 0 ? i : Math.max(0, Math.min(LOOT_ROW.length - 1, n)); };
const railFig = (n: number): boolean => n >= RAIL_FIG && n < RAIL_END;

// The whole row's view keeps to the vehicles before the shrine.
const SHRINE_AT = LOOT_ROW.findIndex(([k]) => k === SiteKind.Shrine);

export class Lab {
  private x0: number; private y0: number;
  private t0 = performance.now();
  private tick = 0;
  private last = 0;
  // Player poses, by player slot.
  private poses = ['circle', 'sprint', 'loot', 'revive', 'reload', 'taunt', 'down', 'shoot', 'dual', 'thrown',
    'katana', 'katanas', 'flash', 'great', 'skyfall', 'evolved', 'homerun', 'bonebreaker', 'worldsplitter', 'awm', 'throw'];
  // The swing counter each legendary pose last showed, to cut a tracer when it moves.
  private swung: number[] = [];
  // Worldsplitter's moments already sent (the cut, each burst, the detonation), by name, with
  // the cycle they were sent in.
  private split = new Map<string, number>();

  // gun, when 0 or more, puts that weapon in every survivor's hands (#lab=h&gun=6).
  // art: the reference line-up instead of the bench. still: survivors at rest, not posing.
  // fig: the one figure of the line-up to look at. arch: every survivor's archetype.
  constructor(private game: Game, cx: number, cy: number, private gun = -1, private art = false, private still = false, private fig = -1, private arch = -1) {
    this.x0 = cx - 3 * DX;
    this.y0 = cy + 9;
  }

  // The line-up's middle, between its two rows.
  private artAt(): [number, number] { return [this.x0 + 3 * DX, this.y0 + 4]; }

  // The loot line-up's props, as sites added to the welcome's (scene/loot.ts lays them anew).
  private loot: { at: number[]; ys: number[]; first: number } | null = null;
  private rail: RailLab | null = null;
  private lootRow(): { at: number[]; ys: number[]; first: number } {
    if (this.loot) return this.loot;
    const wd = this.game.welcome!, sites: SiteDef[] = [], at: number[] = [], ys: number[] = [], y0 = this.y0 - 14;
    let x = this.x0, y = y0;
    for (const [kind, len] of LOOT_ROW) {
      // The deck's places start a line of their own, north of the railway's line-up, so the
      // yards stand on the map.
      if (kind === WRAP_AT) { x = this.x0; y = y0 - WRAP_DY; }
      x += len / 2; at.push(x); ys.push(y);
      for (const dy of [0, rowGap(kind)]) {
        const sx = x + (kind === SiteKind.Shrine ? 8 : 0), sy = y + dy;
        sites.push({ kind, x: Math.floor(sx) - (kind === SiteKind.Station || kind === SiteKind.House ? 3 : 0), y: Math.floor(sy) - (kind === SiteKind.Station || kind === SiteKind.House ? 3 : 0), w: kind === SiteKind.Station || kind === SiteKind.House ? 7 : 1, h: kind === SiteKind.Station || kind === SiteKind.House ? 7 : 1, sx, sy, tier: 0, guard: 0, yaw: kind === SiteKind.Shrine ? Math.PI : 0 });
      }
      x += len / 2;
    }
    // The railway's line-up (&fig=30..39), north of the row (scene/railplan.ts).
    this.rail = railLab(this.x0, y0 - 20);
    wd.rail = this.rail.plan;
    this.loot = { at, ys, first: wd.sites.length };
    wd.sites = [...wd.sites, ...sites, ...this.rail.sites];
    return this.loot;
  }

  private stepLoot(): void {
    const f = this.game.cur, { at, first } = this.lootRow(), m = first + at.length * 2, rail = this.rail?.searched ?? [], n = m + rail.length;
    while (f.sites.length < n) f.sites = new Uint8Array(f.sites.length * 2);
    for (let i = first; i < m; i++) f.sites[i] = (i - first) % 2 ? 0x80 : 0;
    rail.forEach((open, k) => { f.sites[m + k] = open ? 0x80 : 0; });
    f.nSites = n; f.nCreeps = 0; f.nBlasts = 0; f.nTracers = 0; f.nDeaths = 0; f.nEffects = 0;
    while (f.players.length < 8) f.players.push(new Player());
    f.nPlayers = 8;
    for (let i = 0; i < 8; i++) {
      // Looking at one of the base's pieces, two of them stand in front of it for scale.
      const near = this.fig >= BASE_AT && this.fig < BASE_END && i < 2 ? at[this.fig] - LOOT_ROW[this.fig][1] / 2 + 0.6 + i * 0.8 : -1;
      const p = f.players[i], [x, y] = near >= 0 ? [near, this.y0 - 14 + 3.1 + i * 0.3] : [at[i * 2] + 0.2, this.y0 - 14 + 1.6];
      p.id = i; p.flags = PF_CONNECTED | PF_ALIVE; p.hp = 100; p.maxHp = 100; p.order = Order.Idle; p.emote = Emote.None; p.owned = 0; p.art = Art.None;
      p.look = ART_LIVING[i % 4][2]; p.cur = 0; p.x = x; p.y = y; p.aim = Math.PI / 2;
      this.game.prx[i] = x; this.game.pry[i] = y; this.game.paim[i] = p.aim;
    }
    // Looking at the railway: some of them stand by it for scale.
    if (this.rail && railFig(this.fig)) this.rail.stand(this.fig).forEach(([x, y], i) => { const p = f.players[i]; p.x = x; p.y = y; this.game.prx[i] = x; this.game.pry[i] = y; });
    // A weapon of each kind dropped at the survivors' feet, beside the row.
    f.guns = Array.from({ length: 8 }, (_, k) => ({ id: k + 1, kind: k, x: at[k * 2] + 1.2, y: this.y0 - 14 + 2.4, lv: [0, 0, 0], evo: 0, by: k }));
  }
  // Where figure i of the line-up stands: 0..3 the survivors, 4..8 the dead.
  private artSpot(i: number): [number, number] {
    const [mx, my] = this.artAt();
    return i < ART_LIVING.length ? [mx + ART_LIVING[i][0], my - ART_ROWS / 2] : [mx + ART_DEAD[(i - ART_LIVING.length) % ART_DEAD.length][0], my + ART_ROWS / 2];
  }

  // The line-up for this moment: everyone standing where the picture has them.
  private stepArt(): void {
    const g = this.game, f = g.cur;
    f.nBlasts = 0; f.nTracers = 0; f.nDeaths = 0; f.nEffects = 0;
    ART_DEAD.forEach(([, kind, heading], n) => {
      const id = 100 + n, [x, y] = this.artSpot(ART_LIVING.length + n);
      f.cId[n] = id; f.cKind[n] = Math.min(kind, g.welcome!.creeps.length - 1); f.cFlags[n] = 0; f.cFx[n] = 0; f.cTarget[n] = 255; f.cHp[n] = 255;
      f.cX[n] = x; f.cY[n] = y; g.rx[n] = x; g.ry[n] = y; g.heading[id] = heading; g.indexById[id] = n;
    });
    f.nCreeps = ART_DEAD.length;
    while (f.players.length < 8) f.players.push(new Player());
    f.nPlayers = 8;
    for (let i = 0; i < 8; i++) {
      const p = f.players[i], who = ART_LIVING.findIndex((a) => a[1] === i);
      p.id = i; p.flags = 0; p.hp = 100; p.maxHp = 100; p.heal = 0;
      p.order = Order.Idle; p.lone = false; p.channel = 0; p.emote = Emote.None; p.emoteLeft = 0; p.sprinting = false;
      p.held = false; p.airborne = false; p.stunned = false; p.owned = 0; p.evo.fill(0); p.art = Art.None; p.artFrac = 0; p.artCool = 0;
      if (who < 0) continue;
      const [x, y] = this.artSpot(who);
      p.look = ART_LIVING[who][2]; p.cur = this.gun >= 0 ? this.gun : who === 2 ? RIFLE : 0;
      p.flags = PF_CONNECTED | PF_ALIVE;
      p.x = x; p.y = y; p.aim = ART_LIVING[who][3];
      g.prx[i] = x; g.pry[i] = y; g.paim[i] = p.aim;
    }
  }

  // #lab=hb: the bench scene at t (looped), survivor 0 alone, its script's ground (around 10,
  // 10) moved to the open spot; &mate: a second survivor down a tile ahead of that ground.
  private bench: NamedScene | null = null;
  private stepBench(t: number): void {
    const g = this.game, f = g.cur, sc = this.bench!, [cx, cy] = this.spot(16);
    f.nCreeps = 0; f.nBlasts = 0; f.nTracers = 0; f.nDeaths = 0; f.nEffects = 0;
    while (f.players.length < 1) f.players.push(new Player());
    f.nPlayers = 1;
    const p = f.players[0], id = this.alone >= 0 ? g.welcome!.you : 0;
    // Full health before the scene, so a scene's own (react-hit-heavy's) holds.
    p.hp = 100; p.maxHp = 100; p.heal = 0;
    benchFrame(p, sc, t % sc.secs, id);
    if (this.arch >= 0) p.look = ((p.look & ~15) | (this.arch & 15)) >>> 0;
    this.bruise(p, t);
    p.x += cx - 10; p.y += cy - 10;
    g.prx[id] = p.x; g.pry[id] = p.y; g.paim[id] = p.aim;
    this.aloneAt = [p.x, p.y];
    if (this.from !== null) this.striker(p, this.from);
    if (this.mateOn) this.standMate(p, cx + MATE_AT, cy, Math.PI);
  }

  // The bench survivor's health: full, less what each blow took, until HIT_BACK seconds after
  // the last one. A blow takes what the scene took with it (react-hit-heavy's 30 of 100), else
  // LIGHT_HIT: so a light and a heavy hit differ, as input.ts tells them apart.
  private hurtWas = false; private sceneHp = 100; private lost = 0; private hitT = -1e9;
  private bruise(p: Player, t: number): void {
    const hurt = (p.flags & PF_HURT) !== 0 && (p.flags & PF_ALIVE) !== 0;
    if (hurt && !this.hurtWas) { this.lost += this.sceneHp > p.hp ? this.sceneHp - p.hp : LIGHT_HIT; this.hitT = t; }
    this.hurtWas = hurt; this.sceneHp = p.hp;
    if (t - this.hitT > HIT_BACK) this.lost = 0;
    p.hp = Math.max(1, 100 - this.lost);
  }

  // &from=D: a walker 1.2 tiles off the bench survivor, D degrees round from where it faces
  // (90 its right), striking whenever the survivor is hurt: input.ts takes the blow from it.
  private from = ((v) => v === null ? null : Number(v) * Math.PI / 180)(new URLSearchParams(location.hash.slice(1)).get('from'));
  private striker(p: Player, rel: number): void {
    const g = this.game, f = g.cur, a = p.aim + rel, x = p.x + Math.cos(a) * 1.2, y = p.y + Math.sin(a) * 1.2, id = 100;
    f.cId[0] = id; f.cKind[0] = 0; f.cFlags[0] = p.flags & PF_HURT ? CF_STRIKE : 0; f.cFx[0] = 0; f.cTarget[0] = p.id; f.cHp[0] = 255;
    f.cX[0] = x; f.cY[0] = y; g.rx[0] = x; g.ry[0] = y; g.heading[id] = a + Math.PI; g.indexById[id] = 0;
    f.nCreeps = 1;
  }

  // &mate: a second survivor lying down at x, y, facing aim, for the reviver (survivor r) to
  // kneel at; its revive as far along as r's.
  private mateOn = new URLSearchParams(location.hash.slice(1)).has('mate');
  private standMate(r: Player, x: number, y: number, aim: number): void {
    const g = this.game, f = g.cur, n = f.nPlayers++;
    while (f.players.length <= n) f.players.push(new Player());
    const m = f.players[n];
    m.id = MATE_ID; m.look = ART_LIVING[1][2]; m.cur = 0; m.owned = 1; m.evo.fill(0); m.levels.fill(0);
    m.flags = PF_CONNECTED; m.hp = 0; m.maxHp = 100; m.heal = 0; m.respawn = 20;
    m.order = Order.Idle; m.channel = 0; m.emote = Emote.None; m.emoteLeft = 0; m.sprinting = false;
    m.held = false; m.airborne = false; m.stunned = false; m.art = Art.None; m.artFrac = 0;
    m.revived = r.order === Order.Revive ? r.channel : 0;
    m.x = x; m.y = y; m.aim = aim;
    g.prx[m.id] = x; g.pry[m.id] = y; g.paim[m.id] = aim;
  }

  // Where to look: the whole bench, or one creep row (0..10), or the survivors ('h'), or one
  // of them ('h0'..'h19'), or the crowbar's Home Run ('crowbar'), or Worldsplitter
  // ('worldsplitter'), or the turret shots ('fx').
  private solo = -1; private mate = -1; // #lab=kN: the one kind drawn, and &with's
  // #lab=hN&alone: the one survivor drawn, as the player's own, and where it stands now (the
  // camera follows it).
  alone = -1; aloneAt: [number, number] = [0, 0];
  center(at = ''): [number, number] {
    if (at === 'places') return this.placesAt();
    if (at === 'fogglow') { this.glowing = true; return this.glowAt(); }
    if (at === 'hb') {
      const q = new URLSearchParams(location.hash.slice(1));
      this.bench = sceneByName(q.get('scene') ?? '') ?? SCENES[0];
      if (q.has('alone')) this.alone = 0;
      return this.spot(16);
    }
    if (this.art) return this.fig >= 0 ? this.artSpot(this.fig) : this.artAt();
    if (at === 'loot' && railFig(this.fig)) { this.lootRow(); return this.rail!.center(this.fig); }
    if (at === 'loot') { const { at: xs, ys } = this.lootRow(), i = rowOf(this.fig); return this.fig >= 0 ? [xs[i] + (LOOT_ROW[i][0] === SiteKind.Shrine ? 8 : 0), ys[i] + rowGap(LOOT_ROW[i][0]) / 2] : [(xs[0] + xs[SHRINE_AT - 1]) / 2, ys[0] + 2.5]; }
    // One kind at rest: its idle column, and that kind's row alone, so no bigger kind's row
    // stands in front of it; &with=M stands kind M's row in the next one, to tell the two apart.
    if (/^k\d+$/.test(at)) {
      const w = new URLSearchParams(location.hash.slice(1)).get('with');
      this.solo = Number(at.slice(1)); this.mate = w === null ? -1 : Number(w);
      return [this.x0 + DX, this.y0 + this.solo * DY];
    }
    if (at === 'fx') return [this.fx() + 4.5, this.y0 + 2.5];
    if (at === 'sniper') { const s = this.dressSniper(); if (s) return [s[0], s[1] - 3.5]; }
    if (at === 'awm') return this.spot(19);
    if (at === 'evo') {
      this.evoOn = true;
      if (this.fig >= 0) { const [x, y] = this.evoAt(this.fig >> 1, (this.fig & 1) + 1); return [x + 2, y]; }
      const [x, y] = this.evoAt(0, 1);
      return [x + 12, y + 8.75];
    }
    if (at === 'huey') { const [x, y] = this.hueyAt(); return this.crateView ? [x, y] : [x, y - 4.5]; } // north of it, as the Huey is up in the air
    if (at === 'structs') {
      // &fig=0..6 a turret, 7 the walls, 8 the generator, 9 the armory.
      const sx = Math.floor(this.x0), sy = Math.floor(this.y0) - 18, i = this.fig;
      this.structs();
      return i < 0 ? [sx + 11, sy + 3] : i < 7 ? [sx + i * 2 + 0.5, sy + 0.5] : ([[sx + 4.5, sy + 5], [sx + 16.5, sy + 1.5], [sx + 21.5, sy + 4.5]] as [number, number][])[i - 7];
    }
    if (at === 'traps' && LAB_WATER) { const { x, y, f } = this.catAt(), a = f * Math.PI / 4; return [x + Math.cos(a) * 5, y + Math.sin(a) * 5]; }
    if (at === 'traps') { const [bx, by] = this.trapsAt(); return [bx + 7, by]; }
    if (at === 'heli') { this.heli = true; return this.heliAt(); }
    if (/^h\d+$/.test(at)) {
      // &alone: the bench holds nobody else, neither the other survivors nor the dead.
      const i = Number(at.slice(1));
      if (new URLSearchParams(location.hash.slice(1)).has('alone')) this.alone = i;
      return this.spot(i);
    }
    if (at === 'crowbar') { const [x, y] = this.spot(16); return [x + 1.7, y]; }
    if (at === 'worldsplitter') return this.spot(18);
    if (at === 'h') return [this.x0 + COLS.length * DX + 4.2, this.y0 + 1.5 * DY];
    if (at === 'legend') return [this.x0 + COLS.length * DX + 4.2, this.y0 + 6 * DY];
    if (at !== '' && !Number.isNaN(Number(at))) return [this.x0 + 3 * DX, this.y0 + Number(at) * DY];
    return [this.x0 + 3 * DX + 3, this.y0 + 2.5 * DY];
  }

  // Where survivor pose i stands: two to a row beside the creeps, and the crowbar's two (16 and
  // 17) out in the open to the right, clear of the trees further down, and Worldsplitter's (18)
  // below them, its shockwave and cracks all round it; the grenade thrower (20) past the AWM (19).
  private spot(i: number): [number, number] {
    const hx = this.x0 + COLS.length * DX + 2.5;
    if (i === this.alone) i = 16;
    if (i === 18) return [hx + 7.5, this.y0 + 4 * DY];
    if (i === 19) return [hx + 7.5 + 3.4, this.y0 + 3 * DY];
    if (i === 20) return [hx + 7.5 + 6.8, this.y0 + 3 * DY];
    if (i >= 16) return [hx + 7.5 + (i % 2) * 3.4, this.y0 + 2 * DY];
    return [hx + (i % 2) * 3.4, this.y0 + Math.floor(i / 2) * DY];
  }

  // The demo base's first sniper tower's centre, or null.
  private sniper(): [number, number] | null {
    const f = this.game.cur;
    for (let i = 0; i < f.nStructs; i++) if (f.sAlive[i] && f.sKind[i] === K_SNIPER) return [f.sX[i] + 0.5, f.sY[i] + 0.5];
    return null;
  }

  // Makes the demo base's sniper tower fully upgraded (every track at the top, evolved into
  // Anti-materiel); returns its centre.
  private dressSniper(): [number, number] | null {
    const g = this.game, f = g.cur, wd = g.welcome!;
    for (let i = 0; i < f.nStructs; i++) {
      if (!f.sAlive[i] || f.sKind[i] !== K_SNIPER) continue;
      for (let t = 0; t < TURRET_TRACKS; t++) f.sLv[i * TURRET_TRACKS + t] = wd.maxLevel;
      f.sLevel[i] = 1 + wd.maxLevel * TURRET_TRACKS;
      f.sEvo[i] = 2;
      g.structsVersion++;
      return [f.sX[i] + 0.5, f.sY[i] + 0.5];
    }
    return null;
  }

  // The sniper's mark: the biggest kind of creep, pacing six tiles to and fro seven tiles north
  // of the tower, put in as creep n; returns the count with it.
  private sniperMark(t: number, n: number): number {
    const s = this.sniper(), g = this.game, f = g.cur, wd = g.welcome!;
    if (!s) return n;
    let k = 0;
    for (let i = 1; i < wd.creeps.length; i++) if (wd.creeps[i].hp > wd.creeps[k].hp) k = i;
    const u = (t % 8) / 8, along = u < 0.5 ? u * 2 : 2 - u * 2, id = 99;
    const x = s[0] - 3 + along * 6, y = s[1] - 7;
    f.cId[n] = id; f.cKind[n] = k; f.cFlags[n] = 0; f.cFx[n] = 0; f.cTarget[n] = 255; f.cHp[n] = 255;
    f.cX[n] = x; f.cY[n] = y; g.rx[n] = x; g.ry[n] = y; g.heading[id] = u < 0.5 ? 0 : Math.PI;
    g.indexById[id] = n;
    return n + 1;
  }

  // The left edge of the turret shots, past the survivors.
  private fx(): number { return this.x0 + COLS.length * DX + 11; }

  // #lab=evo: the guns' evolutions, a survivor for each of the twelve out past the turret shots,
  // a row a gun (pistol to launcher, north to south), branch 1 on the left and 2 on the right,
  // each firing east at its rate: its own round where it has one (gunevo.go), the Sixth
  // Bullet's heavy one every sixth, the Tank Buster's burst and a Hellfire flare-up where the
  // rounds end. &fig=N (0..11, weapon * 2 + branch - 1) looks at one of them.
  private evoOn = false;
  // &taunt: every survivor taunts on TAUNT_LOOP's loop on top of its own pose.
  private tauntAll = new URLSearchParams(location.hash.slice(1)).has('taunt');
  private evoAt(w: number, b: number): [number, number] { return [this.fx() + 44 + (b - 1) * 14, this.y0 + 14 + w * 3.5]; }
  private evos(t: number, fresh: boolean): void {
    const g = this.game, f = g.cur, base = f.nPlayers;
    const KIND = [TRACER_CANNON, 0, TRACER_SLUG, 1, TRACER_AP, 2, TRACER_AM, RIFLE, TRACER_HELL, TRACER_SUPPR, TRACER_NAPALM, TRACER_BUSTER];
    // Seconds between rounds, by weapon * 2 + branch - 1.
    const GAP = [0.6, 0.3, 1, 0.45, 0.1, 0.08, 1, 0.3, 0.05, 0.05, 1.3, 1.3];
    while (f.players.length < base + 12) f.players.push(new Player());
    f.nPlayers = base + 12;
    for (let n = 0; n < 12; n++) {
      const w = n >> 1, b = (n & 1) + 1, [x, y] = this.evoAt(w, b), p = f.players[base + n], id = base + n;
      p.id = id; p.look = (id * 2654435761) >>> 0; p.cur = w; p.hp = 100; p.maxHp = 100; p.heal = 0;
      p.flags = PF_CONNECTED | PF_ALIVE | PF_FIRING; p.order = Order.Idle; p.lone = false; p.channel = 0; p.emote = Emote.None; p.emoteLeft = 0; p.sprinting = false;
      p.held = false; p.airborne = false; p.stunned = false; p.owned = 1 << w; p.art = Art.None; p.artFrac = 0; p.artCool = 0;
      p.evo.fill(0); p.evo[w] = b; p.x = x; p.y = y; p.aim = 0;
      g.prx[id] = x; g.pry[id] = y; g.paim[id] = 0;
      if (!fresh) continue;
      const shots = Math.floor(t / GAP[n]), was = this.swung[id] ?? -1;
      if (shots === was) continue;
      this.swung[id] = shots;
      const tracer = (x1: number, y1: number, k: number) => {
        const i = f.nTracers++;
        f.tX0[i] = x; f.tY0[i] = y; f.tX1[i] = x1; f.tY1[i] = y1; f.tKind[i] = k;
      };
      const blast = (bx: number, by: number, r: number, k: number) => {
        const i = f.nBlasts++;
        f.bX[i] = bx; f.bY[i] = by; f.bR[i] = r; f.bKind[i] = k;
      };
      const reach = 10, k = n === 1 && shots % 6 === 5 ? TRACER_SIXTH : KIND[n];
      if (n === 3) for (let j = 0; j < 9; j++) { const a = (j - 4) * 0.06; tracer(x + Math.cos(a) * 8, y + Math.sin(a) * 8, k); }
      else tracer(x + reach, y + (n === 4 || n >= 8 ? Math.sin(t * 7) * 0.4 : 0), k);
      if (n === 10) blast(x + reach, y, 2.2, BlastKind.Napalm);
      if (n === 11) blast(x + reach, y, 1.5, BlastKind.Buster);
      if (n === 8 && shots % 30 === 0) blast(x + reach, y, 1.5, BlastKind.Hell);
    }
  }

  // Poses everything for this moment, and reports whether a new frame came with it: its
  // tracers and blasts are the turret shots, for the effects to spawn.
  step(now: number): boolean {
    const g = this.game, f = g.cur, wd = g.welcome!;
    const t = (now - this.t0) / 1000;
    // A new frame at the welcome's tick rate, for what keys off frames (the dead).
    let fresh = false;
    if (now - this.last >= 1000 / (wd.tickRate || 20)) { this.last = now; g.frames++; this.tick++; fresh = true; }
    if (this.art) { this.stepArt(); return fresh; }
    if (this.glowing) { this.stepGlow(now); return false; }
    if (this.bench) { this.stepBench(t); return fresh; }
    if (this.places) { this.stepPlaces(); return fresh; }
    if (this.loot) { this.stepLoot(); return fresh; }
    const kinds = wd.creeps.length;
    let n = 0;
    for (let k = 0; k < kinds; k++) {
      if (this.solo >= 0 && k !== this.solo && k !== this.mate) continue;
      const def = wd.creeps[k];
      const rate = def.rate ?? 1, windup = def.windup ?? 0.4;
      for (let c = 0; c < COLS.length; c++) {
        const col = COLS[c];
        const id = 100 + k * 16 + c;
        const x = this.x0 + c * DX, y = this.y0 + (k === this.mate && k !== this.solo ? this.solo + 1 : k) * DY;
        let px = x, py = y, fl = 0, heading = Math.PI / 2;
        if (col === 'walk') {
          // Back and forth over 2.4 tiles at the kind's speed.
          const span = 2.4, period = (2 * span) / def.speed;
          const u = (t % period) / period;
          const along = u < 0.5 ? u * 2 : 2 - u * 2;
          px = x - 1.2 + along * span;
          heading = u < 0.5 ? 0 : Math.PI;
        } else if (col === 'attack') {
          const u = t % (1 / rate);
          const left = 1 / rate - u;
          if (left <= windup) fl |= CF_WINDUP;
          if (u < 0.05) fl |= CF_STRIKE;
        } else if (col === 'hit') {
          if (t % 1.1 < 0.02) g.flashUntil[id] = now + 90;
        } else if (col === 'burn') fl |= CF_BURNING;
        else if (col === 'sleep') fl |= CF_ASLEEP | CF_GUARD;
        else if (col === 'die' && t % 4.5 > 1.2) continue;
        f.cId[n] = id; f.cKind[n] = k; f.cFlags[n] = fl; f.cFx[n] = 0; f.cTarget[n] = col === 'attack' ? 128 + 32 : 255;
        f.cHp[n] = col === 'hit' ? 200 : 255;
        f.cX[n] = px; f.cY[n] = py;
        g.rx[n] = px; g.ry[n] = py; g.heading[id] = heading;
        g.indexById[id] = n;
        n++;
      }
    }
    n = this.sniperMark(t, n);
    n = this.traps(t, n);
    f.nCreeps = this.alone >= 0 ? 0 : n;
    f.nBlasts = 0; f.nTracers = 0; f.nDeaths = 0; f.nEffects = 0;

    // The survivors, to the right of the creeps.
    while (f.players.length < this.poses.length) f.players.push(new Player());
    f.nPlayers = this.poses.length;
    for (let i = 0; i < this.poses.length; i++) {
      const p = f.players[i], pose = this.still ? 'rest' : this.poses[i];
      if (this.alone >= 0 && i !== this.alone) { p.flags = 0; p.id = 100 + i; continue; }
      // Health varies so the team list shows every state; the sprinter has a medkit working.
      // Alone, the one survivor is the player's own, so the page shows nobody down.
      p.id = this.alone >= 0 ? g.welcome!.you : i; p.look = (i * 2654435761) >>> 0;
      if (this.arch >= 0) p.look = ((p.look & ~15) | (this.arch & 15)) >>> 0;
      p.cur = this.gun >= 0 ? this.gun : i % 6; p.hp = [80, 50, 55, 80, 22, 80, 0, 45, 70, 35, 90, 75, 60, 85, 65, 95, 70, 88, 100, 90, 80][i]; p.maxHp = 100;
      p.heal = pose === 'sprint' ? 5 : 0;
      p.flags = PF_CONNECTED | PF_ALIVE; p.order = Order.Idle; p.lone = false; p.channel = 0; p.emote = Emote.None; p.emoteLeft = 0; p.sprinting = false;
      p.held = false; p.airborne = false; p.stunned = false; p.owned = 0;
      p.evo.fill(0); p.art = Art.None; p.artFrac = 0; p.artCool = 0;
      let [x, y] = this.spot(i), aim = this.still ? 0.6 : Math.PI / 2;
      // The taunt as the host sends it: 1.6 s counting down in tenths, then nothing till the loop
      // comes round again.
      const tu = t % TAUNT_LOOP, taunt = () => { if (tu < 1.6) { p.emote = Emote.Taunt; p.emoteLeft = Math.ceil((1.6 - tu) * 10) / 10; } };
      if (this.tauntAll) taunt();
      switch (pose) {
        // At rest the pair's pose holds its pair, so &still shows how two are carried.
        case 'rest': if (this.poses[i] === 'dual') { p.cur = this.gun === SMG ? SMG : 0; p.owned |= p.cur === SMG ? OWNED_DUAL_SMG : OWNED_DUAL; } break;
        case 'circle': {
          const a = t * 0.9;
          x += Math.cos(a) * 1.3; y += Math.sin(a) * 1.3; aim = Math.PI / 2;
          // Firing four seconds in eight, so the walk shows with the gun up and carried low.
          p.flags |= PF_MOVING | (t % 8 < 4 ? PF_FIRING : 0); break;
        }
        case 'sprint': {
          // The real sprint: base speed 6 m/s, times 1.6.
          const span = 6, period = (2 * span) / 9.6, u = (t % period) / period;
          // Out into the open space to the right of the bench, and back.
          x += (u < 0.5 ? u * 2 : 2 - u * 2) * span;
          aim = u < 0.5 ? 0 : Math.PI;
          p.sprinting = true; p.flags |= PF_MOVING; break;
        }
        case 'loot': p.order = Order.Loot; p.channel = 0.5; break;
        case 'revive': p.order = Order.Revive; p.channel = 0.5; break;
        case 'reload': p.flags |= PF_RELOADING; break;
        case 'taunt': taunt(); break;
        case 'down': p.flags = PF_CONNECTED; break;
        // With &taunt, a burst cuts into the taunt's hold.
        case 'shoot': aim = t * 0.7; p.flags |= !this.tauntAll || (tu > 0.9 && tu < 1.3) ? PF_FIRING : 0; if (t % 2.5 < 0.25) p.flags |= PF_HURT; break;
        case 'dual': p.cur = this.gun === SMG ? SMG : 0; p.owned |= p.cur === SMG ? OWNED_DUAL_SMG : OWNED_DUAL; aim = Math.PI / 2 + Math.sin(t) * 0.6; p.flags |= this.tauntAll ? 0 : PF_FIRING; break;
        // A grenade thrown every two seconds: the cooldown starting again is the throw.
        case 'throw': p.abCool[1] = 8 - (t % 2); break;
        case 'thrown': {
          // Held up for a second, thrown three tiles, then stunned where they land.
          const u = t % 3, hold = 1;
          p.stunned = true;
          if (u < hold) p.held = true;
          else if (u < hold + THROW_FLIGHT) { p.airborne = true; x -= (u - hold) / THROW_FLIGHT * 3; }
          else x -= 3;
          break;
        }
        case 'awm': {
          // The Rifle evolved into Anti-Materiel, a round at its rate; it holds each heading for
          // three rounds, so the kick is not lost in a turn, then turns a step.
          p.cur = RIFLE; p.owned = 1 << RIFLE; p.levels.fill(0); p.evo[RIFLE] = 1;
          for (let k = 0; k < 4; k++) p.levels[RIFLE * 4 + k] = wd.maxLevel;
          aim = Math.floor(t / 2) * 0.9; p.flags |= PF_FIRING;
          const n = Math.floor(t * 1.5);
          if (fresh && (this.swung[i] ?? -1) !== n) {
            this.swung[i] = n;
            const j = f.nTracers++;
            f.tX0[j] = x; f.tY0[j] = y; f.tX1[j] = x + Math.cos(aim) * 12; f.tY1[j] = y + Math.sin(aim) * 12; f.tKind[j] = TRACER_AM;
          }
          break;
        }
        default: [x, y, aim] = this.legend(p, pose, t, x, y, i, fresh); break;
      }
      g.prx[p.id] = x; g.pry[p.id] = y; g.paim[p.id] = aim;
      p.x = x; p.y = y; p.aim = aim;
      if (i === this.alone) this.aloneAt = [x, y];
    }
    // &mate: down a tile ahead of the reviver (pose 3), or of the one survivor with &alone.
    if (this.mateOn && !this.still) {
      const r = f.players[this.alone >= 0 ? this.alone : 3];
      this.standMate(r, r.x + Math.cos(r.aim) * MATE_AT, r.y + Math.sin(r.aim) * MATE_AT, r.aim + Math.PI);
    }
    if (fresh) { this.shots(); this.splashes(t); }
    if (this.evoOn) this.evos(t, fresh);
    this.huey(t, fresh);
    if (this.heli) this.landed();
    return fresh;
  }

  // A legendary pose: swinging in a combo, a cut every period seconds, or the weapon art every
  // three seconds. Tracers and blasts go out with fresh frames, as the game's would, for the
  // effects and sounds.
  private legend(p: Player, pose: string, t: number, x: number, y: number, i: number, fresh: boolean): [number, number, number] {
    const f = this.game.cur, aim = 0;
    if (pose === 'homerun' || pose === 'bonebreaker') {
      // The crowbar's Home Run every 2.5 seconds: wound back, then the swing (Bonebreaker's
      // all the way round).
      p.cur = CROWBAR; p.owned = 1 << CROWBAR;
      if (pose === 'bonebreaker') p.evo[CROWBAR] = 1;
      const u = t % 2.5, d = ART_TIME[Art.HomeRun], go = u - 0.8, now = Math.floor(t / 2.5);
      if (go >= 0 && go < d) { p.art = Art.HomeRun; p.artFrac = go / d; }
      if (fresh && go >= d && (this.swung[i] ?? -1) !== now) {
        this.swung[i] = now;
        const j = f.nTracers++;
        f.tX0[j] = x; f.tY0[j] = y; f.tX1[j] = x + 3.2; f.tY1[j] = y; f.tKind[j] = pose === 'bonebreaker' ? TRACER_HOMERUN_ROUND : TRACER_HOMERUN;
      }
      return [x, y, aim];
    }
    if (pose === 'worldsplitter') return this.worldsplitter(p, t, x, y, fresh);
    const great = pose === 'great' || pose === 'skyfall';
    p.cur = great ? GREAT : KATANA;
    p.owned = (1 << p.cur) | (pose === 'katanas' ? OWNED_DUAL_KATANA : 0);
    if (pose === 'evolved') { p.cur = Math.floor(t / 6) % 2 ? GREAT : KATANA; p.evo[KATANA] = 2; p.evo[GREAT] = 2; }
    const tracer = (x0: number, y0: number, x1: number, y1: number, k: number) => {
      const j = f.nTracers++;
      f.tX0[j] = x0; f.tY0[j] = y0; f.tX1[j] = x1; f.tY1[j] = y1; f.tKind[j] = k;
    };
    if (pose === 'flash' || pose === 'skyfall') {
      // The art over its time, then a breath standing where it ended, then back.
      const u = t % 3, d = ART_TIME[pose === 'flash' ? Art.Flash : Art.Skyfall], reach = pose === 'flash' ? 4 : 3;
      const go = u - 1, was = this.swung[i] ?? 0, now = Math.floor(t / 3);
      if (go >= 0 && go < d) { p.art = pose === 'flash' ? Art.Flash : Art.Skyfall; p.artFrac = go / d; }
      const along = go < 0 ? 0 : Math.min(1, go / d);
      if (fresh && go >= d && was !== now) {
        this.swung[i] = now;
        if (pose === 'flash') tracer(x, y, x + reach, y, TRACER_FLASH);
        else { const j = f.nBlasts++; f.bX[j] = x + reach; f.bY[j] = y; f.bR[j] = 3; f.bKind[j] = BlastKind.Skyfall; }
      }
      p.flags |= PF_MOVING;
      return [x + along * reach, y, aim];
    }
    const period = great ? 0.9 : pose === 'katanas' ? 0.32 : 0.45;
    const n = Math.floor(t / period);
    // With &taunt, the blades rest through the taunt and a little after it, the swings counted
    // only while they cut.
    const cutting = !this.tauntAll || t % TAUNT_LOOP > 2.4;
    p.swings = (cutting ? n : Math.floor((t - t % TAUNT_LOOP) / period)) & 255;
    if (cutting) p.flags |= PF_FIRING;
    if (fresh && (p.flags & PF_FIRING) && (this.swung[i] ?? -1) !== n) {
      this.swung[i] = n;
      const k = p.cur === GREAT ? (p.evo[GREAT] && n % 3 === 2 ? TRACER_FOLLOW : TRACER_GREAT) : TRACER_KATANA;
      tracer(x, y, x + (great || p.cur === GREAT ? 2 : 1.6), y, k);
      if (p.cur === KATANA && p.evo[KATANA]) tracer(x, y, x + 4, y, TRACER_MOON);
      if (p.cur === KATANA && n % 4 === 3) { const j = f.nBlasts++; f.bX[j] = x + 1.3; f.bY[j] = y; f.bR[j] = 1; f.bKind[j] = BlastKind.Bleed; }
    }
    return [x, y, aim];
  }

  // Worldsplitter every 7 seconds with a tempered greatsword that has Worldbreaker: raised, then
  // slammed down facing right, the shockwave 7 tiles every way, the ground round the blade
  // cracked 4 s and erupting every half second, and Worldbreaker's shockwave and charges as it
  // closes.
  private worldsplitter(p: Player, t: number, x: number, y: number, fresh: boolean): [number, number, number] {
    const f = this.game.cur, reach = 7, crack = 4, open = 4;
    p.cur = GREAT; p.owned = (1 << GREAT) | OWNED_TEMPERED | OWNED_BREAKER; p.evo[GREAT] = 1;
    const period = 7, cycle = Math.floor(t / period), go = (t % period) - 1, d = ART_TIME[Art.Split];
    p.swings = (cycle + (go >= d ? 1 : 0)) & 255;
    if (go >= 0 && go < d) { p.art = Art.Split; p.artFrac = go / d; }
    const once = (key: string) => {
      if (!fresh || this.split.get(key) === cycle) return false;
      this.split.set(key, cycle);
      return true;
    };
    const tracer = (x0: number, y0: number, x1: number, y1: number, k: number) => {
      const j = f.nTracers++;
      f.tX0[j] = x0; f.tY0[j] = y0; f.tX1[j] = x1; f.tY1[j] = y1; f.tKind[j] = k;
    };
    const blast = (bx: number, by: number, r: number, k: number) => {
      const j = f.nBlasts++;
      f.bX[j] = bx; f.bY[j] = by; f.bR[j] = r; f.bKind[j] = k;
    };
    const since = go - d;
    if (since >= 0 && once('cut')) tracer(x, y, x + reach, y, TRACER_SPLIT);
    if (since >= 0 && since < open) {
      const e = f.nEffects++;
      f.eKind[e] = EffectKind.Fissure; f.eX0[e] = x; f.eY0[e] = y; f.eX[e] = x; f.eY[e] = y; f.eR[e] = crack;
      f.eLeft[e] = Math.ceil((open - since) * 10); f.eTotal[e] = open * 10;
      const burst = Math.floor(since / FISSURE_EVERY);
      if (burst > 0 && once(`burst${burst}`)) for (let k = 0; k < 4; k++) {
        const a = Math.random() * 6.283, d = crack * (0.3 + 0.7 * Math.random());
        blast(x + Math.cos(a) * d, y + Math.sin(a) * d, 1.5, BlastKind.Erupt);
      }
    }
    if (since >= open && once('breaker')) {
      blast(x, y, 10, BlastKind.Breaker);
      // The charges leaping from creep to creep, here between points spiralling out round it.
      const pts = Array.from({ length: 9 }, (_, k) => [x + Math.cos(k * 1.9) * (2 + k * 0.9), y + Math.sin(k * 1.9) * (2 + k * 0.9)]);
      for (let k = 1; k < pts.length; k++) tracer(pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1], TRACER_ARC);
    }
    return [x, y, 0];
  }

  // The turret evolutions' shots for one frame: a napalm missile 18 tiles a second over nine
  // tiles, bursting at the end, every 1.4 s; and every 1.2 s a tesla coil's arc web through
  // six points, each jump linked to the point two back.
  private shots(): void {
    const f = this.game.cur, x = this.fx(), y = this.y0;
    const tracer = (x0: number, y0: number, x1: number, y1: number, k: number) => {
      const i = f.nTracers++;
      f.tX0[i] = x0; f.tY0[i] = y0; f.tX1[i] = x1; f.tY1[i] = y1; f.tKind[i] = k;
    };
    const blast = (bx: number, by: number, r: number, k: number) => {
      const i = f.nBlasts++;
      f.bX[i] = bx; f.bY[i] = by; f.bR[i] = r; f.bKind[i] = k;
    };
    // A round from the sniper into its mark every 29 frames (1.45 s at 20 Hz).
    const sn = this.sniper(), mk = this.game.indexById[99];
    if (sn && mk >= 0 && this.tick % 29 === 0) tracer(sn[0], sn[1], f.cX[mk], f.cY[mk], 16 + K_SNIPER);
    const m = this.tick % 28, step = 0.9;
    if (m < 10) tracer(x + m * step, y, x + (m + 1) * step, y, TRACER_NAPALM);
    else if (m === 10) { blast(x + 9, y, 1.5, BlastKind.Explosion); blast(x + 9, y, 1.5, BlastKind.Napalm); }
    if (this.tick % 24 === 0) {
      const pts = [[2, 4], [4.5, 3.5], [3.5, 6], [6.5, 5], [5.5, 7.5], [8.5, 6.5]].map(([dx, dy]) => [x + dx, y + dy]);
      tracer(x, y + 5, pts[0][0], pts[0][1], 16 + K_TESLA);
      for (let k = 1; k < pts.length; k++) {
        tracer(pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1], TRACER_ARC);
        if (k >= 2) tracer(pts[k - 2][0], pts[k - 2][1], pts[k][0], pts[k][1], TRACER_ARC);
      }
      blast(pts[pts.length - 1][0], pts[pts.length - 1][1], 0.8, BlastKind.Tesla);
    }
  }

  // #lab=structs: one of each building in a line-up north of the bench, turrets with some
  // tracks bought, a run of wall with a corner, a shut gate and an open one, the generator
  // and the armory; &hp=0..1 their health, &tier=1..3 the generator's tier.
  private structsUp = false;
  private structs(): void {
    if (this.structsUp) return;
    this.structsUp = true;
    const g = this.game, f = g.cur, P = new URLSearchParams(location.hash.slice(1)), sx = Math.floor(this.x0), sy = Math.floor(this.y0) - 18;
    const add = (k: number, x: number, y: number, w = 1, open = 0) => {
      const s = f.nStructs++;
      f.sAlive[s] = 1; f.sGhost[s] = 0; f.sKind[s] = k; f.sX[s] = x; f.sY[s] = y; f.sW[s] = w; f.sH[s] = w; f.sMaxHp[s] = 1000; f.sHp[s] = 1000 * Number(P.get('hp') ?? 1);
      f.sLevel[s] = 1; f.sOwner[s] = s % 3; f.sOpen[s] = open; f.sEvo[s] = 0; f.sTrap[s] = 0; f.sFacing[s] = 0;
      for (let t = 0; t < TURRET_TRACKS; t++) f.sLv[s * TURRET_TRACKS + t] = (s + t) % 4;
    };
    [K_GUN, K_CANNON, K_FROST, K_TESLA, K_SNIPER, K_MISSILE, K_PYLON].forEach((k, i) => add(k, sx + i * 2, sy));
    for (let i = 0; i < 9; i++) add(i === 3 || i === 6 ? K_GATE : K_WALL, sx + i, sy + 4, 1, i === 6 ? 1 : 0);
    for (let j = 1; j < 3; j++) add(K_WALL, sx + 8, sy + 4 + j);
    add(K_CORE, sx + 14, sy - 1, 5); add(K_ARMORY, sx + 20, sy + 3, 3);
    if (P.has('tier')) f.tier = Number(P.get('tier'));
    g.updateStructGrid();
  }

  // The bait pit's middle; the catapult pit's is 16 tiles on, the road running east through
  // both.
  private trapsAt(): [number, number] { return [Math.floor(this.fx() + 40) + 0.5, Math.floor(this.y0 + 2) + 0.5]; }
  private trapSlots: [number, number] | null = null;

  // The catapult pit's middle and the way it faces: 16 tiles on from the bait pit; with &water
  // the open shore nearest that whose whole throw, 6 to 10 tiles out and 15 degrees to each
  // side, is water, the one with the fewest trees about it, so none hides the splash.
  private cat: { x: number; y: number; f: number } | null = null;
  private catAt(): { x: number; y: number; f: number } {
    if (this.cat) return this.cat;
    const g = this.game, [bx, by] = this.trapsAt();
    let at = { x: bx + 16, y: by, f: LAB_FACING }, best = Infinity;
    if (LAB_WATER) for (let y = 14; y < g.h - 14; y++) for (let x = 14; x < g.w - 14; x++) {
      if (g.tile(x, y) === Tile.Water) continue;
      let open = true;
      for (let dy = -1; dy <= 1 && open; dy++) for (let dx = -5; dx <= 1 && open; dx++) {
        const k = g.tile(x + dx, y + dy);
        open = (k === Tile.Grass || k === Tile.Dirt || k === Tile.Sand) && g.structAtTile(x + dx, y + dy) < 0;
      }
      if (!open) continue;
      for (let f = 0; f < 8; f++) {
        let wet = true;
        for (let d = 5.5; d <= 10.5 && wet; d++) for (let j = -2; j <= 2 && wet; j++) {
          const a = f * Math.PI / 4 + j * 0.13;
          wet = g.tile(Math.floor(x + 0.5 + Math.cos(a) * d), Math.floor(y + 0.5 + Math.sin(a) * d)) === Tile.Water;
        }
        if (!wet) continue;
        let trees = 0;
        for (let dy = -12; dy <= 12; dy++) for (let dx = -10; dx <= 10; dx++) if (g.tile(x + dx, y + dy) === Tile.Tree) trees++;
        const score = trees * 4 + Math.hypot(x - bx, y - by);
        if (score < best) { best = score; at = { x: x + 0.5, y: y + 0.5, f }; }
      }
    }
    return this.cat = at;
  }

  // With &water, a splash for each creep of a throw as it comes down, once a round: they go
  // from the frame with it, as the host drops the drowned.
  private drops: [number, number][] = [];
  private sunk = -1;
  private splashes(t: number): void {
    const f = this.game.cur, cyc = Math.floor(t / 5);
    if (!LAB_WATER || !this.trapSlots || this.sunk === cyc || t % 5 < CAT_LAND) return;
    this.sunk = cyc;
    this.drops.forEach(([x, y], k) => {
      const i = f.nBlasts++;
      f.bX[i] = x; f.bY[i] = y; f.bR[i] = this.game.welcome!.creeps[k].radius; f.bKind[i] = BlastKind.Splash;
    });
  }

  // The middle of the open tile nearest x, y whose square of r tiles every way holds no tree,
  // rock, water, floor, structure or site, so nothing grows over what stands there or hides it
  // from the camera on any side; at least `away` tiles from `from` when given. Searched ring by
  // ring out from x, y over a count of the map's blocked tiles; x, y itself if none is found.
  private blocked: Int32Array | null = null;
  private openAt(x: number, y: number, r: number, from?: [number, number], away = 0): [number, number] {
    const g = this.game, w = g.w, h = g.h, W = w + 1;
    if (!this.blocked) {
      const bad = new Uint8Array(w * h);
      for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) {
        const t = g.tile(tx, ty);
        bad[ty * w + tx] = (t !== Tile.Grass && t !== Tile.Dirt && t !== Tile.Sand) || g.structAtTile(tx, ty) >= 0 ? 1 : 0;
      }
      for (const s of g.welcome!.sites) {
        for (let ty = Math.max(0, s.y); ty < Math.min(h, s.y + s.h); ty++) for (let tx = Math.max(0, s.x); tx < Math.min(w, s.x + s.w); tx++) bad[ty * w + tx] = 1;
      }
      // Sums of the blocked tiles above and left of each corner.
      const sum = new Int32Array(W * (h + 1));
      for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) {
        sum[(ty + 1) * W + tx + 1] = bad[ty * w + tx] + sum[ty * W + tx + 1] + sum[(ty + 1) * W + tx] - sum[ty * W + tx];
      }
      this.blocked = sum;
    }
    const sum = this.blocked, cx = Math.floor(x), cy = Math.floor(y);
    const open = (tx: number, ty: number): boolean => {
      const x0 = tx - r, y0 = ty - r, x1 = tx + r + 1, y1 = ty + r + 1;
      if (x0 < 0 || y0 < 0 || x1 > w || y1 > h) return false;
      if (from && Math.hypot(tx + 0.5 - from[0], ty + 0.5 - from[1]) < away) return false;
      return sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0] === 0;
    };
    for (let ring = 0; ring < 120; ring++) {
      for (let dy = -ring; dy <= ring; dy++) for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === ring && open(cx + dx, cy + dy)) return [cx + dx + 0.5, cy + dy + 0.5];
      }
    }
    return [x, y];
  }

  // #lab=huey's supply Huey: over open ground near where the bench puts it, so no wood under
  // it hides its crate and sling.
  private hueySpot: [number, number] | null = null;
  private hueyAt(): [number, number] { return this.hueySpot ??= this.openAt(this.fx() + 22, this.y0 + 2.5, 9); }

  // #lab=heli: the evac Huey down on its pad, south of the hovering one, its door towards the
  // camera, with the first survivor standing by its cockpit for scale, clear of the door and
  // of the surfboard on the skid aft of it. The pad is laid as the game lays one (evac.go
  // placePad: open ground with a tile clear all round it), and wider still, ten tiles each
  // way, so no crown hangs over the Huey or hides it from any side.
  private heli = false;
  private heliSpot: [number, number] | null = null;
  private heliAt(): [number, number] { return this.heliSpot ??= this.openAt(this.fx() + 22, this.y0 + 19, 10, this.hueyAt(), 20); }
  private landed(): void {
    const g = this.game, f = g.cur, [x, y] = this.heliAt(), p = f.players[0];
    g.welcome!.evac ??= { pad: { x, y }, half: 3, reach: 3, board: 1, inbound: 60, flight: 20, settle: 4, wait: 90, last: 30, depart: 4, climb: 6 };
    f.evac = EvacStage.Landed; f.evacLeft = 60; f.evacX = x; f.evacY = y; f.evacAlt = 0; f.evacYaw = 0.3;
    // Where the page draws it from, as the timeline would have it (Game.interpolate).
    Object.assign(g.evac, { on: true, done: false, x, y, alt: 0, yaw: 0.3 });
    p.x = g.prx[0] = x + 2.4; p.y = g.pry[0] = y + 2.6; p.aim = g.paim[0] = 1.2;
  }

  // The two traps and their creeps for this moment, from creep slot n: the slots after them.
  // The bait pit's cycle is 10 s: eight walkers come down the road, at 2 s it takes them all
  // into its knot for 4 s, then lets them walk on and recharges over 5 s. The catapult's is
  // 5 s: three creeps walk onto it, at 1.2 s its arm snaps up and throws them 0.9 s through
  // the air the way it faces (LAB_FACING, south-west), 6 to 10 tiles out and within 15
  // degrees of it, to spots that shift a little each round, where they lie stunned 1 s,
  // get up and walk on 1.5 s; it recharges over 3 s. Between rounds each creep is gone a
  // moment, marked hidden as fog of war marks one, so the page takes it out of sight, not
  // dead (a creep dropped from the frame otherwise falls as a corpse).
  private traps(t: number, n: number): number {
    const g = this.game, f = g.cur;
    const [bx, by] = this.trapsAt(), { x: kx, y: ky, f: face } = this.catAt();
    if (!this.trapSlots) {
      const i = f.nStructs;
      f.nStructs += 2;
      this.trapSlots = [i, i + 1];
      [[K_BAIT, bx, by], [K_CATAPULT, kx, ky]].forEach(([k, x, y], j) => {
        const s = i + j;
        f.sAlive[s] = 1; f.sGhost[s] = 0; f.sKind[s] = k; f.sX[s] = x - 1.5; f.sY[s] = y - 1.5; f.sW[s] = 3; f.sH[s] = 3;
        f.sHp[s] = 300; f.sMaxHp[s] = 300; f.sLevel[s] = 1; f.sOwner[s] = 0; f.sOpen[s] = 0; f.sEvo[s] = 0; f.sTrap[s] = 0;
        f.sFacing[s] = k === K_CATAPULT ? face : 0;
      });
      g.updateStructGrid();
    }
    const [bs, ks] = this.trapSlots;
    const shown = new Set<number>();
    const put = (id: number, kind: number, x: number, y: number, heading: number, fx: number, hp = 255) => {
      shown.add(id);
      f.cId[n] = id; f.cKind[n] = kind; f.cFlags[n] = 0; f.cFx[n] = fx; f.cTarget[n] = 255; f.cHp[n] = hp;
      f.cX[n] = x; f.cY[n] = y; g.rx[n] = x; g.ry[n] = y; g.heading[id] = heading; g.indexById[id] = n;
      n++;
    };
    // The bait pit.
    const u = t % 10, v = 1.5;
    const held = u >= 2 && u < 6;
    if (held) f.sTrap[bs] = 1;
    else { const since = u >= 6 ? u - 6 : u + 4; f.sTrap[bs] = (since >= 5 ? 15 : Math.min(14, Math.floor(since / 5 * 15))) << 1; }
    if (u < 9.5) for (let k = 0; k < 8; k++) {
      const id = 4000 + k, sx = bx - 10 + k * 1.3, sy = by + ((k % 3) - 1) * 0.5;
      const a = id * 2.399963, r = 0.9 * Math.sqrt((id * 0.618) % 1);
      const nx = bx + Math.cos(a) * r, ny = by + Math.sin(a) * r, gx = sx + 2 * v;
      if (u < 2) put(id, 0, sx + v * u, sy, 0, 0);
      else if (held) { const s = Math.min(1, (u - 2) / 0.7); put(id, 0, gx + (nx - gx) * s, sy + (ny - sy) * s, Math.atan2(ny - sy, nx - gx), CX_HELD); }
      else put(id, 0, nx + v * (u - 6), ny, 0, 0);
    }
    // The catapult pit.
    const c = t % 5, air = 0.9, at = CAT_LAND - air, stun = 1, cyc = Math.floor(t / 5);
    if (c >= at && c < at + 0.45) f.sTrap[ks] = 1;
    else { const since = (c - at + 5) % 5; f.sTrap[ks] = (since >= 3 ? 15 : Math.min(14, Math.floor(since / 3 * 15))) << 1; }
    if (c < at + air + stun + 1.5) for (let k = 0; k < 3; k++) {
      const id = 4100 + k, kind = [0, 1, 2][k];
      const x0 = kx - 4 + k * 0.5 + 2.6 * Math.min(c, at), y0 = ky + (k - 1) * 0.7;
      const j = (((cyc * 7 + k * 3) % 5) - 2) * 0.5;
      const a = face * Math.PI / 4 + (k - 1) * 0.17 + j * 0.08, d = 6.6 + 1.2 * k + j;
      const lx = kx + Math.cos(a) * d, ly = ky + Math.sin(a) * d;
      this.drops[k] = [lx, ly];
      if (c < at) put(id, kind, x0, y0, 0, 0);
      else if (c < at + air) { const s = (c - at) / air; put(id, kind, x0 + (lx - x0) * s, y0 + (ly - y0) * s, a, CX_AIR); }
      else if (LAB_WATER) break;
      else if (c < at + air + stun) put(id, kind, lx, ly, a, 0, 166);
      else put(id, kind, lx + 1.5 * (c - at - air - stun), ly, 0, 0, 166);
    }
    for (const id of [4000, 4001, 4002, 4003, 4004, 4005, 4006, 4007, 4100, 4101, 4102]) {
      // The drowned are not hidden for the frame they go in, so the page takes them as dead.
      if (LAB_WATER && id >= 4100 && c >= CAT_LAND && c < CAT_LAND + 0.5) g.indexById[id] = -1;
      else if (!shown.has(id)) { g.hiddenAt[id] = g.frames; g.indexById[id] = -1; }
    }
    return n;
  }

  // #lab=places: the demo's map made of one of each place on plain grass (demo/places.ts,
  // the host lays it), a survivor standing in front of each for scale. &site=name or kind
  // looks at the first of that kind, &fig=N at place N; the default distance is the place's
  // size (viewDist), which &dist overrides.
  private places: SiteDef[] | null = null;
  viewDist = 0;
  private placesAt(): [number, number] {
    const wd = this.game.welcome!, P = new URLSearchParams(location.hash.slice(1));
    this.places = placeSites(wd.sites);
    const spec = P.get('site') ?? (this.fig >= 0 && this.places[this.fig] ? String(this.places[this.fig].kind) : '');
    const v = spec ? siteView(wd.sites, spec) : null;
    if (v) { this.viewDist = v.dist; return [v.x, v.y]; }
    // The whole lot: the middle of every place's spot.
    const xs = this.places.map((s) => s.sx), ys = this.places.map((s) => s.sy);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    this.viewDist = Math.max(x1 - x0, y1 - y0) * 0.75;
    return [(x0 + x1) / 2, (y0 + y1) / 2];
  }
  private stepPlaces(): void {
    const g = this.game, f = g.cur, ps = this.places!;
    f.nCreeps = 0; f.nBlasts = 0; f.nTracers = 0; f.nDeaths = 0; f.nEffects = 0;
    while (f.players.length < ps.length) f.players.push(new Player());
    f.nPlayers = ps.length;
    ps.forEach((s, i) => {
      const p = f.players[i], [x, y] = standBy(s);
      p.id = i; p.flags = PF_CONNECTED | PF_ALIVE; p.hp = 100; p.maxHp = 100; p.heal = 0; p.order = Order.Idle; p.lone = false; p.channel = 0;
      p.emote = Emote.None; p.emoteLeft = 0; p.sprinting = false; p.held = false; p.airborne = false; p.stunned = false;
      p.owned = 0; p.evo.fill(0); p.art = Art.None; p.artFrac = 0; p.artCool = 0;
      p.look = ART_LIVING[i % 4][2]; p.cur = this.gun >= 0 ? this.gun : 0; p.x = x; p.y = y; p.aim = 1.2;
      g.prx[i] = x; g.pry[i] = y; g.paim[i] = p.aim;
    });
  }

  // A supply Huey held in its hover, its door gunner firing every other frame at a mark that
  // walks round it (a pause in each lap, to see the gun go back to rest), out on its right
  // side and round under its nose and tail.
  // &crate=chute holds the crate halfway down under its chute; &crate=down has no Huey, only
  // the crate waiting on the ground (the lab draws no smoke). Both look at the drop point.
  private crateView = new URLSearchParams(location.hash.slice(1)).get('crate');
  private huey(t: number, fresh: boolean): void {
    const f = this.game.cur, [x, y] = this.hueyAt();
    if (this.crateView === 'down') { f.crates.length = 0; f.crates.push({ x, y, open: 0 }); return; }
    const e = f.nEffects++;
    f.eKind[e] = EffectKind.Drop; f.eX0[e] = x - 1; f.eY0[e] = y; f.eX[e] = x; f.eY[e] = y; f.eR[e] = 0;
    f.eLeft[e] = this.crateView === 'chute' ? 8 : 30; f.eTotal[e] = 250;
    const lap = t % 9;
    if (!fresh || this.tick % 2 || lap > 7) return;
    const a = -2.6 + lap * 0.75, r = 6 + Math.sin(t * 1.7) * 2.5;
    const i = f.nTracers++;
    f.tX0[i] = x; f.tY0[i] = y; f.tX1[i] = x + Math.cos(a) * r; f.tY1[i] = y + Math.sin(a) * r; f.tKind[i] = TRACER_HELI;
  }

  // #lab=fogglow: what lights the weather fog. You stand at the lower left, a teammate in the middle
  // of the picture, further than you see. &fire= is what fires: pistol, shotgun, smg,
  // minigun, rocket, grenade, airstrike or turret (a gun, a cannon and a tesla coil).
  // &amt=0..1 is how thick the weather fog is and &weather= another weather. &noglow leaves the
  // glows out. &at=S holds the moment S seconds after the first shot, the same picture every
  // time (add &still); window.tdAt, set later, moves it on. Without &at it fires on a loop.
  effects: Effects | null = null;
  private glowing = false;
  private glowSpot: [number, number] | null = null;
  // The view's own clock, seconds, and the ticks of 50 ms it has fired.
  private glowT = 0; private glowTick = -1; private glowLast = 0; private glowSeed = 7;
  // Where the teammate stands: in the thick of a bank of the weather fog, as it first lies.
  private glowAt(): [number, number] {
    if (!this.glowSpot) { const [x, y] = this.openAt(this.x0, this.y0, 9); this.glowSpot = [x + 5, y - 12]; }
    return this.glowSpot;
  }

  private stepGlow(now: number): void {
    const g = this.game, f = g.cur, fx = this.effects!, P = new URLSearchParams(location.hash.slice(1)), [x, y] = this.glowAt();
    const fire = P.get('fire') ?? 'smg', turret = fire === 'turret', W = window as unknown as { tdAt?: number };
    f.nCreeps = 0; f.nBlasts = 0; f.nTracers = 0; f.nDeaths = 0; f.nEffects = 0;
    f.weather = Number(P.get('weather') ?? Weather.Fog); f.weatherAmt = f.weather ? Number(P.get('amt') ?? 1) : 0;
    if (this.glowLast === 0) {
      fx.clock = () => this.glowT;
      fx.fogGlow.off = P.has('noglow');
      if (P.has('at')) W.tdAt = Number(P.get('at'));
      if (turret) {
        [K_GUN, K_CANNON, K_TESLA].forEach((k, i) => {
          const s = f.nStructs++;
          f.sAlive[s] = 1; f.sGhost[s] = 0; f.sKind[s] = k; f.sX[s] = Math.floor(x) + i * 3 - 3; f.sY[s] = Math.floor(y); f.sW[s] = 1; f.sH[s] = 1; f.sMaxHp[s] = 100; f.sHp[s] = 100;
          f.sLevel[s] = 1; f.sOwner[s] = 0; f.sOpen[s] = 0; f.sEvo[s] = 0; f.sTrap[s] = 0; f.sFacing[s] = 0;
          for (let t = 0; t < TURRET_TRACKS; t++) f.sLv[s * TURRET_TRACKS + t] = 1;
        });
        g.updateStructGrid(); g.structsVersion++;
      }
      this.glowLast = now;
    }
    const you = g.welcome!.you, gun = { pistol: 0, shotgun: 1, smg: 2, minigun: 4, rocket: 5 }[fire] ?? 0;
    while (f.players.length < 8) f.players.push(new Player());
    f.nPlayers = 8;
    for (let i = 0; i < 8; i++) {
      const p = f.players[i], mate = i === (you + 1) % 8, at: [number, number] = i === you ? [x - 10, y + 7] : [x, turret ? y + 3 : y];
      p.id = i; p.flags = i === you || mate ? PF_CONNECTED | PF_ALIVE : 0; p.hp = 100; p.maxHp = 100; p.heal = 0; p.order = Order.Idle; p.channel = 0;
      p.emote = Emote.None; p.emoteLeft = 0; p.sprinting = false; p.held = false; p.airborne = false; p.stunned = false;
      p.owned = 0; p.evo.fill(0); p.art = Art.None; p.artFrac = 0; p.artCool = 0;
      p.look = ART_LIVING[i % 4][2]; p.cur = mate ? gun : 0; p.x = at[0]; p.y = at[1]; p.aim = mate ? -0.3 : 0;
      g.prx[i] = p.x; g.pry[i] = p.y; g.paim[i] = p.aim;
    }
    const tracer = (x0: number, y0: number, a: number, r: number, k: number) => {
      const i = f.nTracers++;
      f.tX0[i] = x0; f.tY0[i] = y0; f.tX1[i] = x0 + Math.cos(a) * r; f.tY1[i] = y0 + Math.sin(a) * r; f.tKind[i] = k;
    };
    const blast = (bx: number, by: number, r: number, k: number) => {
      const i = f.nBlasts++;
      f.bX[i] = bx; f.bY[i] = by; f.bR[i] = r; f.bKind[i] = k;
    };
    // What goes off on tick n since the first shot.
    const events = (n: number) => {
      if (fire === 'pistol' && n === 0) tracer(x, y, -0.3, 10, 0);
      if (fire === 'shotgun' && n === 0) for (let j = 0; j < 8; j++) tracer(x, y, -0.3 + (j - 3.5) * 0.06, 7, 1);
      if (fire === 'smg' && n % 2 === 0) tracer(x, y, -0.3, 10, 2);
      if (fire === 'minigun') tracer(x, y, -0.3, 11, 4);
      if (fire === 'rocket' && n === 0) tracer(x, y, -0.3, 6, 5);
      if (fire === 'rocket' && n === 7) blast(x + Math.cos(-0.3) * 6, y + Math.sin(-0.3) * 6, 2.5, BlastKind.Explosion);
      if (fire === 'grenade' && n === 0) blast(x + 1, y, 2.5, BlastKind.Explosion);
      if (fire === 'airstrike' && n % 4 === 0 && n < 24) blast(x - 3 + n / 4 * 1.6, y + (n % 8 ? 1 : -1), 3.5, BlastKind.Airstrike);
      if (turret) {
        const [cx, cy] = [Math.floor(x) + 0.5, Math.floor(y) + 0.5];
        if (n % 4 === 0) tracer(cx - 3, cy, -0.8, 7, 16 + K_GUN);
        if (n % 20 === 0) { tracer(cx, cy, -0.8, 7, 16 + K_CANNON); blast(cx + Math.cos(-0.8) * 7, cy + Math.sin(-0.8) * 7, 1.5, BlastKind.Explosion); }
        if (n % 24 === 2) tracer(cx + 3, cy, -0.8, 5, 16 + K_TESLA);
      }
    };
    const LOOP = 60, STEP = 1 / 60;
    const goal = W.tdAt ?? this.glowT + Math.min(0.1, (now - this.glowLast) / 1000);
    this.glowLast = now;
    // Chance is seeded, so the same moment is the same picture with the glows and without.
    const chance = Math.random;
    Math.random = () => { this.glowSeed = (Math.imul(this.glowSeed, 1103515245) + 12345) >>> 0; return this.glowSeed / 2 ** 32; };
    try {
      if (this.glowTick < 0) fx.advance(g, 0);
      while (this.glowT + STEP / 2 < goal || this.glowTick < 0) {
        const n = Math.floor(this.glowT / 0.05 + 0.01);
        if (n !== this.glowTick) {
          this.glowTick = n;
          f.nBlasts = 0; f.nTracers = 0;
          events(W.tdAt === undefined ? n % LOOP : n);
          g.frames++;
          fx.onFrame(g, () => 0.9, () => {});
        }
        this.glowT += STEP;
        fx.advance(g, STEP);
      }
    } finally { Math.random = chance; }
    f.nBlasts = 0; f.nTracers = 0;
  }
}
