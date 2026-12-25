// An in-browser stand-in for the game host. It runs a small simulation, encodes real
// protocol frames and feeds them through the same dispatch and decoder as the WebSocket,
// so demo mode exercises the real parsing path.
import { dispatch, type Handlers, type Transport } from '../net';
import {
  ALTAR_HANDS, CAMP_RING, KATANA, type Command, MAX_CREEPS, Tile, Phase, Order, PF_ALIVE, PF_ARMORY, PF_CONNECTED, PF_FIRING,
  PF_HURT, PF_MOVING, PF_READY, PF_RELOADING, CF_BURNING, CF_SLOWED, CF_GUARD, CF_HUNTING, CF_SIEGE, CF_ASLEEP,
  CF_WINDUP, CF_STRIKE, CX_AIR, OWNED_BREAKER, OWNED_PICKING, OFFER_TIME, DEEPER_WINDOW, WOUND_SHARE, CX_HELD, K_BAIT, K_CATAPULT, WEAPON_SLOTS, EvacStage,
  BlastKind, EffectKind, Emote, lootable, type RailLine, scenery, type SiteDef, SiteKind, TRACER_HELI, TRACER_ULT, WET, Weather, type Welcome,
  TRACER_CANNON, TRACER_SIXTH, TRACER_SLUG, TRACER_AP, TRACER_AM, TRACER_HELL, TRACER_SUPPR, TRACER_BUSTER, TRACER_NAPALM,
} from '../protocol';
import { ABILITY_RADIUS, CARPET, CREEPS, DEMO_TICK_RATE, STRUCTS, WEAPON_BASE, WEATHERS, bladesWelcome, demoWelcome, dmgLevel, rateLevel, turretStats } from './defs';
import { Writer } from './encode';
import { carpetLine } from '../carpetline';
import { nextLastWave } from '../hud/extend';
import { coreRefusal } from '../hud/fixwait';
import { type Blocker, type Fence, Wrecks, canStand, fenceStep, move, stamina, steerAngle, steerTurns, stride, tileBlocked } from '../predict';
import { type DemoMap, generateMap, rng } from './map';
import { BASE_PLAN, basePadAt } from '../scene/places';
import { SHRINE_PLAN, shrineTile } from '../scene/shrine';
import { placesMap } from './places';
import { DEFAULT_TAUNT_LINES, TAUNT_LINES, linesOn } from '../sound/taunt';
import { type Ground, Reach, REFUSED, mapWalk } from '../mapwalk';

// An evolved gun's tracer kind, by weapon * 2 + branch - 1; none where it fires its gun's own
// (the Sixth Bullet's heavy round is every sixth).
const DEMO_EVO_TRACER: Record<number, number> = {
  0: TRACER_CANNON, 2: TRACER_SLUG, 4: TRACER_AP, 6: TRACER_AM, 8: TRACER_HELL, 9: TRACER_SUPPR, 10: TRACER_NAPALM, 11: TRACER_BUSTER,
};

// blades: a blades game, its survivor still choosing a blade.
// weather: a fixed kind, or -1 to cycle. down: a teammate starts downed. coreHp: the generator's share of hp.
// lag: a round trip in ms, half each way, laid on commands, frames and acks, to see prediction at work.
// evo: weapons' evolutions as "weapon.branch" pairs, comma separated (3.1 the Anti-Materiel rifle,
// 8.1 the Ashen Colossus greatsword, 1.0 a shotgun not yet evolved), given to every survivor, each
// weapon carried with every track at 3 (12 in all) or at a third number's level (1.0.2: 8 in
// all), and the last one put in your hands; with blades, the blade chosen. breaker: you own the
// greatsword's Worldbreaker.
// dark: night's sight in tiles, as hard's and brutal's (0: day). cone: with dark, the flashlight's
// beam in tiles, brutal's night where only what is lit shows. found: with dark, a disc of
// ground the team found before the demo began, "x,y,r" in tiles, as the host's welcome brings
// a late joiner's map.
export interface DemoOptions {
  creeps: number; phase: 'wave' | 'build' | 'over'; wave: number; gold: number; weather?: number; down?: boolean; coreHp?: number; drop?: boolean; fog?: boolean; evac?: boolean; lag?: number;
  // A radio evac (#demo&evac=radio): the radio open with deadline seconds to call the Huey from
  // the mast (#demo&evac=radio&deadline=25), or already called (&called).
  radio?: boolean; deadline?: number; called?: boolean;
  evo?: string; dark?: number; cone?: number; found?: string; blades?: boolean; breaker?: boolean;
  // Every place out there searched already (#demo&searched): the props open, the mast on.
  searched?: boolean;
  // The base's east gates open (#demo&gateopen), so the frames give a way in for the creeps'
  // route to show (L held, a gate picked). Only the frames say so: the demo's creeps walk as
  // they did.
  gateOpen?: boolean;
  // #demo&churn: every second the teammate with the fewest kills overtakes the one with the
  // most, so the standing keeps changing under a Tab window held open (its cards hold their
  // places; a give pressed during it goes to the card's teammate).
  churn?: boolean;
  // #demo&offer: you start with a find's choice of two weapons up, the shotgun or the rifle,
  // so the panel can be looked at (its clock is held until a pick).
  offer?: boolean;
  // #demo&wounds=2: you carry that many wounds.
  wounds?: number;
  // #demo&fixwait=42: the team starts waiting that many seconds for Rebuild all, as if someone
  // had just used it, so the top bar's rebuild section and the buttons can be looked at.
  fixWait?: number;
  // #demo&corewait=3: the generator was just hit and cannot be repaired for that many seconds,
  // so its card's Repair button can be looked at waiting (with corehp below 1 to show it).
  coreWait?: number;
  // #lab=places: one of each place on plain grass, cut out of the map with its ground
  // (demo/places.ts), nothing else out there.
  places?: boolean;
  // #demo&waiting: the opening as a real host plays it, before wave 1 with no clock, waiting
  // for you to ready (Y) and then 3 s.
  waiting?: boolean;
  // #demo&altar: a shrine just north of the base, its guards dead, mira kneeling alone at its
  // altar and you in its court, to be the other hand (E on it). #demo&altar=you: you kneel
  // alone, and a teammate comes after a while.
  altar?: 'mira' | 'you';
  // #demo&flare: a flare burning beside your survivor from the start; =3 one held at 3 seconds
  // from its end, so each moment of its life can be looked at.
  flare?: number;
  // #demo&taunts=all: your survivor's taunt lines, all, none or a mask in hex (3fff), so the
  // taunt wheel can be looked at with each count of lines; the default lines otherwise.
  taunts?: number;
  // #demo&favourite=scum: the line a double tap of J shouts, by name; random otherwise.
  favourite?: string;
  // Carpet bombing. #demo&carpet=locked: you hold airstrike level 3 at the armory, the radio mast
  // not found; =open: the same, found and to be bought; =run: you hold it, and a run is called
  // every six seconds, the first at once; =held: you hold it, and call it yourself (V, a click).
  carpet?: 'locked' | 'open' | 'run' | 'held';
}

// How much each weather counts as rain, as the host's wetness.
const SNOWY = [0, 0, 0, 0, 0.4, 0, 0, 1];
// Guard creeps take the top ids, clear of the wave's.
const GUARD_ID0 = 16000;
// Guard states.
const G_ASLEEP = 1, G_HUNT = 2, G_HOME = 3;
// Swing states, as the host's: in reach, the blow wound up, the blow landing this tick.
const S_READY = 1, S_WINDUP = 2, S_STRIKE = 3;
// Per kind: reach beyond the creep's radius (internal/game/defs.go), blows a second, windup,
// and how hard a blow lands on a survivor relative to a walker's.
const REACH = [0.5, 0.5, 0.4, 0.6, 6, 0.8, 13, 0.8];
const RATE = CREEPS.map((c) => c.rate ?? 1), WINDUP = CREEPS.map((c) => c.windup ?? 0.4);
const HEFT = [1, 1, 0.7, 2.5, 1, 5, 1, 4];
// A creep's blow on a structure, as the host's.
const SDMG = [6, 4, 2, 39, 9, 105, 9, 90];
// A broodmother's sac (internal/game/brood.go): every 4.5 s (in ticks), at a survivor this far.
const LOB_EVERY = 4.5 * DEMO_TICK_RATE, LOB_MIN = 4, LOB_MAX = 16;
const boss = (k: number) => k === 5 || k === 7;

// A tick in seconds and in ms.
// Rebuild all's team-wide wait by difficulty, Easy to Brutal, in seconds (DifficultyDef.Fix).
const FIX_WAIT = [30, 60, 120, 180];
// The seconds the generator cannot be repaired after it was last hit (game.CoreRepairWait).
const CORE_REPAIR_WAIT = 5;
const W = 640, H = 400, DT = 1 / DEMO_TICK_RATE, TICK_MS = 1000 / DEMO_TICK_RATE, DTF = Math.fround(DT);
// The helipad and the evac Huey's timing, as internal/game/evac.go has them.
const EVAC = { half: 3, reach: 4, board: 1, inbound: 60, flight: 16, settle: 3, wait: 90, last: 30, depart: 10, climb: 2.5 };
// A radio game's own timings, as evacmode.go timeRadio works them out from a map: other than a
// pad game's, so the page is seen to read them from the welcome. The demo flies the Huey in
// over RADIO_INBOUND, shortened as the pad's 22 s is: its notes and frames say so, not the
// welcome's inbound.
const RADIO_EVAC = { call: 139, inbound: 75, wait: 120 }, RADIO_INBOUND = 22;
// Seconds into the lift-off before the Huey turns for home (evac.go evacTurnAt).
const EVAC_TURN_AT = 0.4;
const smoothstep = (k: number): number => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };
// Seconds picking up a dropped weapon takes: the host's gunPickup.
const GUN_PICKUP = 0.2;

interface DPlayer {
  id: number; name: string; bot: boolean; x: number; y: number; aim: number; hp: number; maxHp: number;
  cur: number; ammo: number; reloadLeft: number; respawn: number; gold: number; kills: number; damage: number;
  owned: number; levels: Uint8Array; gear: Uint8Array; order: number; tx: number; ty: number; target: number;
  // buff: the weapon whose ultimate runs + 1, 0 for none; ult its meter, 0..1.
  buildKind: number; buildFacing?: number; repairId: number; buff: number; buffLeft: number; ult: number; abLevel: number[]; abCool: number[];
  ready: boolean; fireCd: number; shot: number; hurt: number; harm: number; moving: boolean; wander: number;
  // knelt: the tick they knelt at the shrine's altar, 0 not yet; loneT the seconds alone there, 0 with another at it.
  site: number; searchT: number; knelt: number; loneT: number; revTarget: number; channel: number; emoteLeft: number; tauntCool: number; taunts: number; tauntLine: number; tauntLines: number; downT: number; look: number;
  medkits: number; heal: number; flares: number; flareT: number; steerTurns: number; steerLeft: number;
  // Sprint held, and the stamina it spends, as noise.go has them.
  sprint: boolean; stamina: number; winded: boolean;
  gunId: number; // Order.Pickup: the weapon on the ground's id
  // The guns' evolutions, two bits a weapon as the frame has them, and rounds fired (for the
  // Sixth Bullet's every sixth).
  evo: number; rounds: number;
  aboard?: boolean; // on the evac Huey
  boardT?: number; // Order.Board: seconds spent climbing in
  // The scoreboard's tally: downs, revives, built, searched, bosses, damage taken.
  st: number[];
  // A find's choice of two weapons (kinds, -1 none) and the seconds left to pick; the site
  // just searched that may be searched deeper (-1 none) and the seconds left to; one under way, and
  // the seconds to its next noise.
  offer: number[]; offerLeft: number; deeperSite: number; deeperLeft: number; deepening: boolean; deeperNoise: number;
  // Wounds carried, each keeping WOUND_SHARE of full health; a medkit treats one.
  wounds: number;
}
interface DStruct { alive: boolean; kind: number; x: number; y: number; w: number; h: number; hp: number; maxHp: number; level: number; lv: number[]; owner: number; cd: number; hold?: number; facing?: number; open?: boolean }
interface DEffect { kind: number; x0: number; y0: number; x: number; y: number; r: number; left: number; total: number; owner: number; dmg: number }

// How much faster each weapon fires under its ultimate, as the host's playerStats has it.
const ULT_RATE = [1, 2.5, 2, 1, 1.8, 1, 2];
// The traps' numbers, as traps.go has them at level 1.
const BAIT_REACH = 7, BAIT_HOLD = 4, BAIT_COOL = 9, BAIT_MIN = 4;
const CAT_MAX = 3, CAT_COOL = 3, CAT_FALL = 0.35, CAT_AIR = 0.9, CAT_STUN = 1, CAT_SNAP = 0.45;
const CAT_NEAR = 6, CAT_FAR = 10, CAT_SHORT = 2, CAT_SPREAD = 15 * Math.PI / 180;

export class DemoHost implements Transport {
  private wr = new Writer();
  private rnd = rng(7);
  private welcome: Welcome;
  private tiles: Uint8Array;
  private spawns: { x: number; y: number }[];
  private ring: { x0: number; y0: number; x1: number; y1: number };
  private timer = 0;
  private statusTimer = 0;
  // #demo&lag=ms: what is on its way each way; the last numbered command applied, to ack.
  private lag = 0;
  private inbox: { at: number; cmd: Command }[] = [];
  private outbox: { at: number; msg: ArrayBuffer | string }[] = [];
  private appliedSeq = 0; private seqDirty = false;
  // What a survivor walks round, as the host's CanStand: terrain, structures but gates and
  // traps, wrecks and standing pumps.
  private wrecks: Wrecks | null = null;
  private blocker: Blocker = {
    blocked: (tx, ty) => tileBlocked(this.tiles, W, H, tx, ty, (x, y) => { const s = this.occ[y * W + x]; return s > 0 ? this.structs[s - 1].kind : -1; },
      (k) => k === 4 || !!this.welcome.structs[k]?.floor),
    wreck: (x, y) => this.wrecks?.at(x, y, (i) => this.searched[i] === 1) ?? false,
  };
  // A walk ordered on the map, checked as the host's WalkTo does (mapwalk.ts).
  private ground: Ground = {
    walkable: (tx, ty) => !this.blocked(tx, ty) && !this.blocker.wreck(tx + 0.5, ty + 0.5),
    stand: (x, y) => canStand(this.blocker, x, y),
  };
  private reach = new Reach();
  private tick = 0;
  private phase = Phase.Wave;
  private wave = 7;
  private phaseLeft = 300;
  private pending = 0;
  private totalKills = 0;
  private best = 0;
  private target: number;

  private players: DPlayer[] = [];
  private structs: DStruct[] = [];
  private effects: DEffect[] = [];
  private crates: { x: number; y: number; open: number }[] = [];
  // Weapons dropped for a teammate, as the host keeps them (internal/game/handoff.go).
  // #demo&offer: the first choice of two waits for a pick.
  private holdOffer = false;
  private guns: { id: number; kind: number; x: number; y: number; lv: number[]; by: number }[] = [];
  private gunSerial = 0;
  private notes: { level: number; text: string }[] = [];
  private pings: { player: number; x: number; y: number; kind: number }[] = [];
  private sites: SiteDef[] = [];
  private searched = new Uint8Array(0);
  private guardIds: number[][] = [];
  private paused = -1;
  // The tick Rebuild all can be used again, by anyone, as on the host (World.FixAt).
  private fixAt = 0;
  // The tick the generator can be repaired again after its last hit (World.CoreFixAt).
  private coreFixAt = 0;
  // #demo&evac: the last wave over and the Huey coming in to the helipad, as evac.go flies it.
  private evac = { stage: EvacStage.None, left: 0, x: 0, y: 0, alt: 0, yaw: 0, fx: 0, fy: 0, uncalled: false };
  private weather = 0; private weatherAmt = 0; private nextWeather = 0; private weatherT = 0; private boltT = 2;

  // Creeps, by id.
  private cAlive = new Uint8Array(MAX_CREEPS);
  private cKind = new Uint8Array(MAX_CREEPS);
  private cX = new Float32Array(MAX_CREEPS);
  private cY = new Float32Array(MAX_CREEPS);
  private cHp = new Float32Array(MAX_CREEPS);
  private cMax = new Float32Array(MAX_CREEPS);
  private cBurn = new Float32Array(MAX_CREEPS);
  private cSlow = new Float32Array(MAX_CREEPS);
  // The traps' hold on a creep, as the host's: the bait pit holding it (its struct + 1) and
  // for how long; a catapult's throw, the seconds left in the air and where it lands; the
  // stun after.
  private cBait = new Int16Array(MAX_CREEPS); private cBaitLeft = new Float32Array(MAX_CREEPS);
  private cAir = new Float32Array(MAX_CREEPS); private cAx = new Float32Array(MAX_CREEPS); private cAy = new Float32Array(MAX_CREEPS);
  private cStun = new Float32Array(MAX_CREEPS);
  private cRespawn = new Float32Array(MAX_CREEPS);
  private cOffX = new Float32Array(MAX_CREEPS);
  private cOffY = new Float32Array(MAX_CREEPS);
  // Guards: the site (-1 for wave creeps), state and home. Any creep can be hunting a player.
  private cSite = new Int16Array(MAX_CREEPS).fill(-1);
  private cState = new Uint8Array(MAX_CREEPS);
  private cHomeX = new Float32Array(MAX_CREEPS);
  private cHomeY = new Float32Array(MAX_CREEPS);
  private cHunt = new Uint8Array(MAX_CREEPS).fill(255);
  private cHuntT = new Float32Array(MAX_CREEPS);
  // Attacking: cooldown to the next blow, this tick's and last tick's swing, the target byte
  // while on a structure (128 + angle, else 255), blows dealt to it, and time it ignores structures.
  private cCool = new Float32Array(MAX_CREEPS);
  private cSwing = new Uint8Array(MAX_CREEPS);
  private cSwung = new Uint8Array(MAX_CREEPS);
  private cFace = new Uint8Array(MAX_CREEPS).fill(255);
  private cBlows = new Uint8Array(MAX_CREEPS);
  private cCalm = new Float32Array(MAX_CREEPS);
  private bosses = 0;
  // A broodmother's tick of her next sac, by creep id.
  private lobAt = new Map<number, number>();

  // Per-tick events.
  private tr: number[] = [];
  private bl: number[] = [];
  private de: number[] = [];

  // Flow field towards the core.
  private next = new Int32Array(W * H);
  private occ = new Int32Array(W * H);

  // Spatial hash of live creeps, cells of 8 tiles.
  private gw = Math.ceil(W / 8);
  private gh = Math.ceil(H / 8);
  private cellStart = new Int32Array(this.gw * this.gh + 1);
  private cellItems = new Int32Array(MAX_CREEPS);
  private q = new Int32Array(MAX_CREEPS);

  constructor(private h: Handlers, private opt: DemoOptions) {
    this.target = Math.min(opt.creeps, GUARD_ID0);
    this.welcome = demoWelcome(W, H);
    this.welcome.tauntFavourite = opt.favourite;
    const m = generateMap(W, H, 424242);
    this.tiles = m.tiles; this.spawns = m.spawns; this.ring = m.ring;
    this.welcome.core = { x: W / 2 + 0.5, y: H / 2 + 0.5 };
    const far = this.expanse();
    this.sites = this.placeSites(m, far).filter((s) => !far.keep.some((k) => Math.hypot(s.x + s.w / 2 - k.x, s.y + s.h / 2 - k.y) < k.r)).concat(far.sites);
    if (opt.altar) this.shrine(m);
    let lines = [far.line];
    if (opt.places) {
      const r = m.ring, p = placesMap(this.tiles, this.sites, lines, W, H, [r.x0 - 4, r.y0 - 4, r.x1 + 4, r.y1 + 4]);
      this.tiles = p.tiles; this.sites = p.sites; lines = p.lines;
    }
    this.welcome.sites = this.sites;
    this.welcome.rail = { lines };
    this.welcome.fogOfWar = !!opt.fog;
    if (opt.dark) {
      this.welcome.dark = opt.dark;
      if (opt.cone) this.welcome.cone = opt.cone;
      if (opt.found) this.welcome.seen = foundDisc(opt.found, W, H);
    }
    if (opt.blades) bladesWelcome(this.welcome);
    this.lag = Math.max(0, opt.lag ?? 0);
    if (opt.fixWait && opt.fixWait > 0) this.fixAt = Math.round(opt.fixWait * DEMO_TICK_RATE);
    if (opt.coreWait && opt.coreWait > 0) this.coreFixAt = Math.round(opt.coreWait * DEMO_TICK_RATE);
    this.wrecks = new Wrecks(this.sites, W, H);
    if (opt.evac) this.placePad();
    else this.welcome.lastWave = [15, 20, 30, 40].find((n) => n > opt.wave) ?? 0; // the shortest game past its wave
    if (opt.carpet && opt.carpet !== 'locked') this.findCarpet();
    this.reset();
    h.onConn('connecting');
    // Asynchronous like a socket, so the client finishes its own setup first.
    setTimeout(() => this.start(), 30);
  }

  private start(): void {
    this.h.onConn('open');
    dispatch(this.h, JSON.stringify(this.welcome));
    const terr = new Uint8Array(1 + W * H);
    terr[0] = 2; terr.set(this.tiles, 1);
    dispatch(this.h, terr.buffer);
    this.step();
    this.clock = performance.now();
    this.timer = window.setInterval(() => this.pump(), TICK_MS);
  }

  // Stops the simulation where it is, for the lab to take the world over.
  halt(): void { window.clearInterval(this.timer); this.timer = 0; }

  // Runs the simulation at DEMO_TICK_RATE on wall time. Called from a timer and from the render loop,
  // because background or headless pages throttle timers.
  private clock = 0;
  pump(): void {
    if (!this.timer) return;
    const now = performance.now();
    let n = 0;
    while (now - this.clock >= TICK_MS && n++ < 4) {
      this.clock += TICK_MS;
      // Commands that have arrived by this tick go in before it, as on the host.
      while (this.inbox.length && this.inbox[0].at <= this.clock) this.apply(this.inbox.shift()!.cmd);
      this.step();
    }
    if (now - this.clock > 200) this.clock = now;
    while (this.outbox.length && this.outbox[0].at <= now) dispatch(this.h, this.outbox.shift()!.msg);
  }

  // A frame or an ack to the page, half a round trip later with lag.
  private deliver(msg: ArrayBuffer | string): void {
    if (this.lag > 0) this.outbox.push({ at: this.clock + this.lag / 2, msg });
    else dispatch(this.h, msg);
  }

  private reset(): void {
    const cx = W / 2, cy = H / 2, r = this.ring;
    this.structs = [];
    this.addStruct(1, cx - 2, cy - 2, -1);
    this.addStruct(2, cx + 6, cy - 1, -1);
    const gate = (x: number, y: number) =>
      ((y === r.y0 || y === r.y1) && Math.abs(x - cx) <= 1) || ((x === r.x0 || x === r.x1) && Math.abs(y - cy) <= 1);
    for (let x = r.x0; x <= r.x1; x++) for (const y of [r.y0, r.y1]) this.addStruct(gate(x, y) ? 4 : 3, x, y, -1);
    for (let y = r.y0 + 1; y < r.y1; y++) for (const x of [r.x0, r.x1]) { const s = this.addStruct(gate(x, y) ? 4 : 3, x, y, -1); if (this.opt.gateOpen && x === r.x1 && gate(x, y)) s.open = true; }
    const t = (k: number, x: number, y: number, lv = [0, 0, 0, 0], owner = -1) => {
      const s = this.addStruct(k, x, y, owner);
      s.lv = lv; s.level = 1 + lv.reduce((a, b) => a + b, 0);
      s.maxHp = s.hp = Math.round(STRUCTS[k].hp * (1 + 0.06 * (s.level - 1)));
    };
    // The base's own four turrets, then some the players built.
    t(5, cx - 3, cy - 12); t(5, cx + 3, cy + 12); t(5, cx - 12, cy + 3); t(5, cx + 12, cy - 3);
    t(6, r.x0 + 2, r.y0 + 2, [1, 0, 0, 1], 0); t(7, r.x1 - 2, r.y0 + 2, [0, 0, 0, 0], 1); t(8, r.x0 + 2, r.y1 - 2, [2, 1, 0, 2], 2); t(5, r.x1 - 2, r.y1 - 2, [2, 3, 1, 1], 0);
    t(9, cx + 6, r.y0 + 3, [1, 0, 2, 0], 1); t(10, cx - 7, r.y1 - 3, [2, 1, 1, 3], 1); t(7, r.x0 + 4, cy - 5, [0, 1, 0, 2], 2);
    // A broken wall to show damage bars, and the generator as the options say.
    this.structs[5].hp = 140;
    const core = this.structs[0];
    core.hp = Math.max(1, Math.round(core.maxHp * Math.min(1, this.opt.coreHp ?? 1)));
    this.rebuildFlow();

    this.players = [];
    this.addPlayer(0, 'you', false, cx + 5, cy + 4, 0);
    this.addPlayer(1, 'mira', true, r.x0 + 3, cy + 1, 2);
    this.addPlayer(2, 'kofi', true, cx + 1, r.y1 - 3, 3);
    const me = this.players[0];
    me.gold = this.opt.gold; me.owned = 0b100101; me.levels[0] = 2; me.levels[1] = 1; me.levels[8] = 1;
    me.abLevel = [1, 1, 1, 0];
    const run = this.opt.carpet === 'run' || this.opt.carpet === 'held';
    if (this.opt.carpet) me.abLevel[3] = run ? CARPET.level : CARPET.level - 1;
    if (run) { me.x = me.tx = r.x1 + 4; me.y = me.ty = cy; }
    if (this.opt.wounds) { me.wounds = this.opt.wounds; me.hp = this.hpCap(me); }
    if (this.opt.offer) { me.offer = [1, 3]; me.offerLeft = OFFER_TIME; this.holdOffer = true; }
    if (this.opt.blades) { me.owned = OWNED_PICKING | (1 << 6); me.cur = 6; me.ammo = WEAPON_BASE[6].mag; } // the crowbar till they choose
    for (const pair of (this.opt.evo ?? '').split(',')) {
      const [w, b, lv = 3] = pair.split('.').map(Number);
      if (!(w >= 0 && w < WEAPON_BASE.length && b >= 0 && b <= 2 && lv >= 0 && lv <= 5)) continue;
      for (const p of this.players) p.evo = (p.evo & ~(3 << (2 * w))) | (b << (2 * w));
      me.owned = (me.owned & ~OWNED_PICKING) | (1 << w); me.cur = w; me.levels.fill(lv, w * 4, w * 4 + 4); me.ammo = this.mag(me);
    }
    if (this.opt.breaker) me.owned |= OWNED_BREAKER;

    // A few sites start picked over, to show both states; with &searched the crane dropped and
    // the log pile let go too, scenery though they are.
    this.searched = new Uint8Array(this.sites.length);
    // (#lab=places: none, unless &searched.)
    for (let i = 0; i < this.sites.length; i++) {
      const k = this.sites[i].kind;
      this.searched[i] = ((this.opt.searched || (i % 4 === 3 && !this.opt.places)) && !scenery(k)) || (this.opt.searched && (k === SiteKind.Crane || k === SiteKind.LogPile)) ? 1 : 0;
    }
    // A snapped pylon or two along the line (searched, for a pylon).
    if (!this.opt.places) this.sites.forEach((s, i) => { if (s.kind === SiteKind.Pylon && i % 6 === 2) this.searched[i] = 1; });

    this.cAlive.fill(0);
    this.cSite.fill(-1); this.cHunt.fill(255); this.cHuntT.fill(0); this.cState.fill(0);
    this.spawnGuards();
    if (this.opt.down) { const k = this.players[2]; k.hp = 0; k.respawn = 25; k.downT = 0; k.x = cx + 3; k.y = cy + 6; }
    this.weather = this.opt.weather !== undefined && this.opt.weather >= 0 ? this.opt.weather : 0;
    this.weatherAmt = this.weather ? 1 : 0; this.nextWeather = this.weather; this.weatherT = 30;
    const altar = this.opt.altar ? this.sites.findIndex((s) => s.kind === SiteKind.Shrine) : -1;
    if (altar >= 0) {
      const s = this.sites[altar], at = this.players[this.opt.altar === 'you' ? 0 : 1];
      this.searched[altar] = 0;
      me.x = s.sx + 1.5; me.y = s.sy + 4;
      at.x = s.sx; at.y = s.sy + 1.5;
      this.lootOrder(at, altar);
    }
    this.effects = [];
    this.crates = [];
    this.guns = [];
    if (this.opt.drop) this.callDrop();
    if (this.opt.flare !== undefined) this.light(this.players[0].x + 3, this.players[0].y + 2, this.opt.flare || this.welcome.flare!.time, -1);
    this.wave = this.opt.wave;
    this.totalKills = 1234;
    this.bosses = 0;
    if (this.opt.phase === 'build') { this.phase = Phase.Build; this.phaseLeft = 300; this.pending = 0; }
    else {
      this.phase = Phase.Wave;
      this.pending = this.target * 2;
      for (let id = 0; id < this.target; id++) this.spawnCreep(id, true);
    }
    if (this.opt.phase === 'over') { this.phase = Phase.Over; this.best = this.wave - 1; }
    if (this.opt.waiting) { this.phase = Phase.Build; this.wave = 0; this.phaseLeft = 200; this.pending = 0; this.totalKills = 0; }
    if (this.opt.evac && this.opt.radio) {
      this.openRadio();
      if (this.opt.called) { this.searched[this.sites.findIndex((s) => s.kind === SiteKind.Mast)] = 1; this.radioCall(this.players[0]); }
    } else if (this.opt.evac) this.callEvac();
  }

  private addStruct(kind: number, x: number, y: number, owner: number, facing = 0): DStruct {
    const d = STRUCTS[kind];
    const s: DStruct = { alive: true, kind, x, y, w: d.w, h: d.h, hp: d.hp, maxHp: d.hp, level: 1, lv: [0, 0, 0, 0], owner, cd: this.rnd(), facing: d.facing ? facing & 7 : 0 };
    // Reuse a dead slot so ids stay small, the way the host keeps them stable.
    const i = this.structs.findIndex((o) => !o.alive);
    if (i >= 0) this.structs[i] = s; else this.structs.push(s);
    return s;
  }

  private addPlayer(id: number, name: string, bot: boolean, x: number, y: number, cur: number): void {
    const p: DPlayer = {
      id, name, bot, x, y, aim: 0, hp: 100, maxHp: 100, cur, ammo: WEAPON_BASE[cur].mag, reloadLeft: 0, respawn: 0,
      gold: 400 + id * 150, kills: 40 + id * 17, damage: 9000 + id * 2100, owned: 1 | (1 << cur),
      levels: new Uint8Array(WEAPON_SLOTS * 4), gear: new Uint8Array(4), order: Order.Idle, tx: x, ty: y, target: -1, buildKind: 0,
      repairId: -1, buff: 0, buffLeft: 0, ult: 0, abLevel: [1, 0, 0, 0], abCool: [0, 0, 0, 0], ready: bot, fireCd: 0, shot: 0, hurt: 0, harm: 0,
      evo: 0, rounds: 0, moving: false, wander: 2 + id, site: -1, searchT: 0, knelt: 0, loneT: 0, revTarget: -1, channel: 0, emoteLeft: 0, tauntCool: 0, taunts: 0, tauntLine: 0, tauntLines: bot ? DEFAULT_TAUNT_LINES : this.opt.taunts ?? DEFAULT_TAUNT_LINES, downT: 0, medkits: 1, heal: 0, flares: 2, flareT: 0, steerTurns: 0, steerLeft: 0, sprint: false, stamina: 1, winded: false, gunId: 0, st: [0, 0, 0, 0, 0, 0],
      offer: [-1, -1], offerLeft: 0, deeperSite: -1, deeperLeft: 0, deepening: false, deeperNoise: 0, wounds: 0,
      // A random survivor, a different outfit for each.
      look: ((Math.floor(this.rnd() * 0x10000000) << 4) | (id * 3 % 10)) >>> 0,
    };
    p.levels[cur * 4] = 2;
    this.players.push(p);
  }

  // --- loot sites ---

  // The expanse, as internal/game/expanse.go lays it, cut into the demo's map before its other
  // sites: a railway along the north, its train derailed north-east of the base; a power line
  // along the south past its substation; a hunter's cabin in a clearing, a lookout, and the
  // quarry with its digger; the military base out west, its gate east, with a tank and a
  // carrier in its yard, and the radio station north-east. Returns the sites, the line, and
  // the ground the rest keeps off.
  private expanse(): { sites: SiteDef[]; line: RailLine; keep: { x: number; y: number; r: number }[] } {
    const cx = W / 2, cy = H / 2, t = this.tiles, sites: SiteDef[] = [], keep: { x: number; y: number; r: number }[] = [];
    const set = (x: number, y: number, k: number) => { if (x > 0 && y > 0 && x < W - 1 && y < H - 1) t[y * W + x] = k; };
    const site = (kind: number, x: number, y: number, yaw: number, guard = 0) => {
      const tx = Math.floor(x), ty = Math.floor(y), d = Math.hypot(tx + 0.5 - cx, ty + 0.5 - cy);
      sites.push({ kind, x: tx, y: ty, w: 1, h: 1, sx: tx + 0.5, sy: ty + 0.5, tier: d < 67 ? 0 : d < 115 ? 1 : 2, guard, yaw });
    };
    // The railway: west to east along the north, bending a little; its bed ballast, the woods
    // and water cleared back from it, the roads over it left.
    const railY = (x: number) => 52 + 6 * Math.sin(x / 120);
    const pts: [number, number][] = [];
    for (let x = 0; x <= W; x += 4) pts.push([x, Math.round(railY(x) * 8) / 8]);
    const crossings: { at: number; width: number }[] = [];
    let from = -1;
    for (let x = 0; x < W; x++) {
      const y0 = railY(x + 0.5);
      for (let y = Math.floor(y0 - 4); y <= y0 + 4; y++) {
        const d = Math.abs(y + 0.5 - y0), k = t[y * W + x];
        if (d <= 1.5 && k !== Tile.Dirt) set(x, y, Tile.Floor);
        else if (d <= 3 && k === Tile.Water) set(x, y, Tile.Sand);
        else if (k === Tile.Tree || k === Tile.Rock) set(x, y, Tile.Grass);
      }
      const road = t[Math.floor(y0) * W + x] === Tile.Dirt;
      if (road && from < 0) from = x;
      if (!road && from >= 0) { crossings.push({ at: (from + x) / 2, width: Math.max(x - from + 1, 2.2) }); from = -1; }
    }
    keep.push(...pts.map(([x, y]) => ({ x, y, r: 6 })));
    // The derailed train: the locomotive nose east, five wagons behind it, the second thrown
    // off askew.
    const x0 = Math.round(cx + 70), torn: [number, number] = [x0 - 26, x0 + 4];
    const ry = (x: number) => Math.floor(railY(x)) + 0.5;
    site(SiteKind.Loco, x0, ry(x0), 0.08);
    [[4, 0, 3.1], [8, -2, 2.6], [12, 0, 0.05], [16, 1, 3.2], [20, 0, -0.04]].forEach(([b, o, yaw], k) => site(SiteKind.Wagon, x0 - b, ry(x0 - b) + o, yaw, k === 2 ? 2 : 1));
    // The power line along the south, a pylon every sixteen tiles on open ground, past its
    // substation; each wired to the next.
    const lineY = (x: number) => 344 - 10 * Math.sin(x / 150);
    for (let x = 8; x < W - 8; x += 16) {
      for (const dy of [0, 2, -2, 4, -4, 6, -6]) {
        const y = Math.floor(lineY(x)) + dy;
        let open = true;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) { const k = t[(y + oy) * W + x + ox]; if (k !== Tile.Grass && k !== Tile.Sand) open = false; }
        if (open) { site(SiteKind.Pylon, x, y, Math.atan2(lineY(x + 1) - lineY(x), 1)); break; }
      }
    }
    // The substation by it, its yard cleared.
    const sx = Math.round(cx - 90), sy = Math.floor(lineY(sx)) - 8;
    for (let y = sy - 4; y <= sy + 4; y++) for (let x = sx - 5; x <= sx + 5; x++) set(x, y, Tile.Grass);
    site(SiteKind.Substation, sx, sy, 0);
    keep.push({ x: sx, y: sy, r: 6 });
    // The quarry: an oval floor of sand ringed by boulders, a ramp in from the west.
    const qx = Math.round(cx + 200), qy = Math.round(cy + 60);
    for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) {
      const rho = Math.hypot(dx / 7, dy / 5), x = qx + dx, y = qy + dy, ramp = dx < 0 && Math.abs(dy) <= 1;
      if (rho < 1) set(x, y, Tile.Sand);
      else if (rho < 1.45) set(x, y, !ramp && (x + y) % 2 === 0 ? Tile.Rock : Tile.Sand);
      else if (rho < 1.85 && t[y * W + x] >= Tile.Water) set(x, y, Tile.Grass);
    }
    site(SiteKind.Digger, qx, qy, 0.4);
    keep.push({ x: qx, y: qy, r: 12 });
    // A hunter's cabin in a clearing cut in the thickest wood far out, a path east to the open;
    // a lookout at a wood's edge.
    const trees = (x: number, y: number, r: number) => {
      let n = 0;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (t[(y + dy) * W + x + dx] === Tile.Tree) n++;
      return n;
    };
    let kx = 0, ky = 0, most = -1, lx = 0, ly = 0;
    for (let y = 80; y < H - 80; y += 3) for (let x = 20; x < W - 40; x += 3) {
      if (Math.hypot(x - cx, y - cy) < 140) continue;
      const n = trees(x, y, 8);
      if (n > most) { most = n; kx = x; ky = y; }
    }
    for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) if (Math.hypot(dx, dy) < 5.2 + Math.sin(dx * 3.1 + dy * 1.7) * 0.8 && t[(ky + dy) * W + kx + dx] === Tile.Tree) set(kx + dx, ky + dy, Tile.Grass);
    for (let x = kx + 4; x < kx + 40 && t[ky * W + x] === Tile.Tree || x < kx + 6; x++) for (const dy of [0, 1]) if (t[(ky + dy) * W + x] === Tile.Tree) set(x, ky + dy, Tile.Grass);
    site(SiteKind.Cabin, kx, ky, 0, 1);
    keep.push({ x: kx, y: ky, r: 8 });
    most = 1e9;
    for (let y = 30; y < H - 30; y += 2) for (let x = 30; x < W - 30; x += 2) {
      const d = Math.hypot(x - kx, y - ky);
      if (d < 14 || t[y * W + x] !== Tile.Grass || trees(x, y, 1) || Math.abs(y - railY(x)) < 10) continue;
      const n = trees(x, y, 4);
      if (n >= 18 && n <= 45 && d < most) { most = d; lx = x; ly = y; }
    }
    if (most < 1e9) { site(SiteKind.Lookout, lx, ly, 0.7); keep.push({ x: lx, y: ly, r: 4 }); }
    // The military base (internal/game/base.go), its plan's rows running east to the gate: the
    // armoury searched from 's', a tank and a carrier on two of its 'V's.
    {
      const bsx = 80, bsy = 250;
      let si = 0, sj = 0;
      BASE_PLAN.forEach((row, ly) => { const lx = row.indexOf('s'); if (lx >= 0) { si = lx; sj = ly; } });
      // Rows along +x (fx 1, fy 0): cell lx, ly at bsx + (ly - sj), bsy - (lx - si).
      const at = (lx: number, ly: number): [number, number] => [bsx + ly - sj, bsy - (lx - si)];
      const [x0] = at(0, 0), [x1] = at(0, BASE_PLAN.length - 1), [, y0] = at(BASE_PLAN[0].length - 1, 0), [, y1] = at(0, 0);
      for (let y = y0 - 3; y <= y1 + 3; y++) for (let x = x0 - 3; x <= x1 + 3; x++) set(x, y, Tile.Grass);
      const vs: [number, number][] = [];
      BASE_PLAN.forEach((row, ly) => [...row].forEach((c, lx) => {
        const [x, y] = at(lx, ly);
        set(x, y, 'faHTgS'.includes(c) ? Tile.Rock : ',sdp'.includes(c) ? Tile.Floor : Tile.Dirt);
        if (c === 'V') vs.push([x, y]);
      }));
      sites.push({ kind: SiteKind.Base, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, sx: bsx + 0.5, sy: bsy + 0.5, tier: 2, guard: 4, yaw: 0 });
      site(SiteKind.BattleTank, vs[0][0], vs[0][1], Math.PI / 2 + 0.06);
      site(SiteKind.APC, vs[2][0], vs[2][1], -0.05, 2);
      keep.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: 21 });
    }
    // The radio station: the mast in a clearing, its bunker north of it, door to the mast.
    {
      const mx = Math.round(cx + 150), my = Math.round(cy - 118);
      for (let dy = -9; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) if (dx * dx + dy * dy <= 81) set(mx + dx, my + dy, Tile.Grass);
      site(SiteKind.Mast, mx, my, Math.PI / 3);
      site(SiteKind.Bunker, mx, my - 5.5, Math.PI / 2, 2);
      keep.push({ x: mx, y: my, r: 11 });
    }
    return { sites, line: { pts, torn: [torn], crossings }, keep };
  }

  // Sites the host would make: the map's ruined houses, cars along the roads, crates in the open.
  private placeSites(m: DemoMap, far: { sites: SiteDef[]; keep: { x: number; y: number; r: number }[] }): SiteDef[] {
    const cx = W / 2, cy = H / 2, r = rng(99);
    const sites: SiteDef[] = [];
    const tier = (x: number, y: number) => { const d = Math.hypot(x - cx, y - cy); return d < 67 ? 0 : d < 115 ? 1 : 2; };
    for (const h of m.houses) {
      const sx = Math.floor(h.x + h.w / 2) + 0.5, sy = Math.floor(h.y + h.h / 2) + 0.5;
      if (this.tiles[Math.floor(sy) * W + Math.floor(sx)] >= Tile.Water) continue;
      const tr = tier(sx, sy);
      sites.push({ kind: SiteKind.House, x: h.x, y: h.y, w: h.w, h: h.h, sx, sy, tier: tr, guard: Math.min(3, tr + (r() < 0.35 ? 1 : 0)), ruin: h.kind });
    }
    const free = (x: number, y: number) => sites.every((s) => Math.hypot(s.x + s.w / 2 - x - 0.5, s.y + s.h / 2 - y - 0.5) > s.w / 2 + 5);
    const scatter = (kind: number, want: number, tile: number, minD: number) => {
      for (let n = 0, tries = 0; n < want && tries < 20000; tries++) {
        const x = 2 + Math.floor(r() * (W - 4)), y = 2 + Math.floor(r() * (H - 4));
        const d = Math.hypot(x - cx, (y - cy) * 1.3);
        if (d < minD || this.tiles[y * W + x] !== tile || !free(x, y)) continue;
        const tr = tier(x, y);
        // Wrecks come in kinds: the plain car most, the army truck only far out.
        const kinds = [SiteKind.Car, SiteKind.Car, SiteKind.Pickup, SiteKind.Police, SiteKind.Ambulance, SiteKind.Bus, tr === 2 ? SiteKind.Army : SiteKind.Car,
          SiteKind.Fire, SiteKind.Armored, SiteKind.Camper, SiteKind.Moto];
        const k = kind !== SiteKind.Car ? kind : kinds[Math.floor(r() * kinds.length)];
        sites.push({ kind: k, x, y, w: 1, h: 1, sx: x + 0.5, sy: y + 0.5, tier: tr, guard: r() < 0.3 ? 0 : Math.min(2, tr) });
        n++;
      }
    };
    if (m.station) {
      const st = m.station;
      sites.push({ kind: SiteKind.Station, x: st.x, y: st.y, w: st.w, h: st.h, sx: st.x + st.w / 2, sy: st.y + st.h / 2, tier: 2, guard: 4 });
      for (const [x, y] of st.pumps) sites.push({ kind: SiteKind.Pump, x, y, w: 1, h: 1, sx: x + 0.5, sy: y + 0.5, tier: 2, guard: 0 });
    }
    if (m.church) sites.push({ kind: SiteKind.Church, tier: 2, guard: 0, ...m.church });
    // The checkpoint and its trucks, the cemetery, the camp (internal/game/landmarks.go).
    for (const { trucks, ...p } of m.places) {
      sites.push({ ...p, tier: 2, guard: p.kind === SiteKind.Checkpoint ? 3 : p.kind === SiteKind.Cemetery ? 2 : 1 });
      for (const [x, y] of trucks) sites.push({ kind: SiteKind.Army, x, y, w: 1, h: 1, sx: x + 0.5, sy: y + 0.5, tier: 2, guard: 0, yaw: Math.PI / 2 + (r() - 0.5) * 0.5 });
    }
    // The crashed plane, on open grass out past the houses, and its two engines.
    for (let tries = 0; tries < 4000; tries++) {
      const x = 20 + Math.floor(r() * (W - 40)), y = 20 + Math.floor(r() * (H - 40));
      if (Math.hypot(x - cx, y - cy) < 34 || !free(x, y) || !sites.every((o) => Math.hypot(o.sx - x, o.sy - y) > 16)) continue;
      let open = 0;
      for (let dy = -6; dy <= 6; dy++) for (let dx = -10; dx <= 10; dx++) if (this.tiles[(y + dy) * W + x + dx] < Tile.Water) open++;
      if (open < 250) continue;
      const yaw = r() * 6.28, c = Math.cos(yaw), sn = Math.sin(yaw), sx = x + 0.5, sy = y + 0.5;
      sites.push({ kind: SiteKind.Plane, x: x - 14, y: y - 14, w: 29, h: 29, sx, sy, tier: 2, guard: 4, yaw });
      for (const [fx, fy] of [[0.4, 4.6], [-2.4, -6.9]]) {
        const ex = sx + fx * c - fy * sn, ey = sy + fx * sn + fy * c;
        sites.push({ kind: SiteKind.Tank, x: Math.floor(ex), y: Math.floor(ey), w: 1, h: 1, sx: ex, sy: ey, tier: 2, guard: 0 });
      }
      break;
    }
    scatter(SiteKind.Car, 7, Tile.Dirt, 20);
    scatter(SiteKind.Car, 19, Tile.Dirt, 34);
    scatter(SiteKind.Crate, 7, Tile.Grass, 20);
    scatter(SiteKind.Crate, 14, Tile.Grass, 34);
    // The army's wrecks and the windmills (internal/game/scenery.go): APCs and tanks on the far
    // roads, tanks and crashed helicopters out in the fields, windmills nearer in.
    const army = (kind: number, want: number, tile: number, minD: number) => {
      for (let n = 0, tries = 0; n < want && tries < 20000; tries++) {
        const x = 10 + Math.floor(r() * (W - 20)), y = 10 + Math.floor(r() * (H - 20));
        if (Math.hypot(x - cx, y - cy) < minD || this.tiles[y * W + x] !== tile) continue;
        if (!sites.every((o) => Math.hypot(o.x + o.w / 2 - x - 0.5, o.y + o.h / 2 - y - 0.5) > Math.max(o.w, o.h) / 2 + 8)) continue;
        let open = true, along = 0, across = 0;
        for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
          const t = this.tiles[(y + dy) * W + x + dx];
          if (t >= Tile.Water || (tile !== Tile.Dirt && t === Tile.Dirt)) open = false;
          if (t === Tile.Dirt && dy === 0 && dx) along++;
          if (t === Tile.Dirt && dx === 0 && dy) across++;
        }
        if (!open) continue;
        // On a road it lies along it, give or take; in a field any way.
        const yaw = tile === Tile.Dirt ? (across > along ? Math.PI / 2 : 0) + (r() - 0.5) * 0.7 + (r() < 0.5 ? Math.PI : 0) : r() * 6.28;
        sites.push({ kind, x, y, w: 1, h: 1, sx: x + 0.5, sy: y + 0.5, tier: tier(x, y), guard: lootable(kind) ? 2 : 0, yaw });
        n++;
      }
    };
    army(SiteKind.APC, 3, Tile.Dirt, 60);
    army(SiteKind.BattleTank, 2, Tile.Dirt, 60);
    army(SiteKind.BattleTank, 2, Tile.Grass, 60);
    army(SiteKind.Heli, 3, Tile.Grass, 50);
    army(SiteKind.Windmill, 2, Tile.Grass, 40);
    // A farmstead: the barn, its silo by it, the tractor left in the yard, a windmill on its ground.
    // On open grass with room round it for the yard, the field and the mill.
    let farm: SiteDef | undefined;
    for (let tries = 0; tries < 6000 && !farm; tries++) {
      const x = 14 + Math.floor(r() * (W - 28)), y = 14 + Math.floor(r() * (H - 28));
      if (Math.hypot(x - cx, y - cy) < 60) continue;
      if (!sites.every((o) => Math.hypot(o.x + o.w / 2 - x - 0.5, o.y + o.h / 2 - y - 0.5) > Math.max(o.w, o.h) / 2 + 14)) continue;
      let open = true;
      for (let dy = -10; dy <= 10 && open; dy++) for (let dx = -10; dx <= 10; dx++) {
        const t = this.tiles[(y + dy) * W + x + dx];
        if (t !== Tile.Grass && t !== Tile.Sand) { open = false; break; }
      }
      if (open) farm = { kind: SiteKind.Barn, x, y, w: 1, h: 1, sx: x + 0.5, sy: y + 0.5, tier: tier(x, y), guard: 2, yaw: (r() - 0.5) * 0.3 };
    }
    if (farm) {
      sites.push(farm);
      const b = farm, c = Math.cos(b.yaw!), sn = Math.sin(b.yaw!);
      const near = (kind: number, u: number, v: number, turn: number) => {
        const x = b.sx + c * u - sn * v, y = b.sy + sn * u + c * v;
        sites.push({ kind, x: Math.floor(x), y: Math.floor(y), w: 1, h: 1, sx: x, sy: y, tier: b.tier, guard: 0, yaw: b.yaw! + turn });
      };
      near(SiteKind.Silo, -1.2, -3.7, 0);
      near(SiteKind.Tractor, 3.0, 5.6, 0.9);
      near(SiteKind.Windmill, -7.5, -8.5, 0.5);
    }
    this.smallPlaces(sites, r, farm);
    this.bigPlaces(sites, far, r);
    return sites;
  }

  // The deck's later big places (internal/game/bigsites.go), one of each whatever a real map
  // draws: a scrapyard, a fairground and a sawmill, each a yard on open grass with its gate (+x)
  // towards the map's middle and its parts where the sim's plan puts them (the yard's frame: x
  // towards the gate, y across).
  private bigPlaces(sites: SiteDef[], far: { sites: SiteDef[]; keep: { x: number; y: number; r: number }[] }, r: () => number): void {
    const cx = W / 2, cy = H / 2, t = this.tiles;
    const tier = (x: number, y: number) => { const d = Math.hypot(x - cx, y - cy); return d < 67 ? 0 : d < 115 ? 1 : 2; };
    // Clear of what is laid here and of the far-out places (the base, the power line), and off
    // the far-out places' own ground, which takes every site laid here that stands on it.
    const clear = (x: number, y: number, d: number) => sites.concat(far.sites).every((o) => Math.hypot(o.x + o.w / 2 - x, o.y + o.h / 2 - y) > Math.max(o.w, o.h) / 2 + d)
      && far.keep.every((k) => Math.hypot(k.x - x, k.y - y) > k.r + d);
    const open = (x: number, y: number) => { const k = t[y * W + x]; return k === Tile.Grass || k === Tile.Sand; };
    // As the sim's underWires: no wire within r of x, y, each pylon wired to the nearest later one
    // 6 to 30 tiles off, as the page wires them.
    const pylons = far.sites.filter((s) => s.kind === SiteKind.Pylon);
    const underWires = (x: number, y: number, r: number) => pylons.some((a, i) => {
      let b: SiteDef | undefined, best = 30 * 30;
      for (const o of pylons.slice(i + 1)) { const d = (o.sx - a.sx) ** 2 + (o.sy - a.sy) ** 2; if (d >= 36 && d <= best) { b = o; best = d; } }
      if (!b) return false;
      const dx = b.sx - a.sx, dy = b.sy - a.sy, u = Math.min(Math.max(((x - a.sx) * dx + (y - a.sy) * dy) / (dx * dx + dy * dy), 0), 1);
      return Math.hypot(x - a.sx - u * dx, y - a.sy - u * dy) < r;
    });
    // kind, x, y, turn (quarters; -1 the map's yaw 0, the Ferris wheel's face to the camera), guard
    type Part = [number, number, number, number, number];
    const plans: [number, number, number, Part[]][] = [
      [SiteKind.Scrapyard, 13, 11, [[SiteKind.Crane, -4, -3, 0, 0], [SiteKind.YardOffice, 4, -3, 2, 1], [SiteKind.CarStack, -5, 3, 1, 1],
        [SiteKind.CarStack, -2, 3, 1, 0], [SiteKind.CarStack, 1, 3, 1, 1], [SiteKind.CarStack, 4, 3, 1, 0]]],
      [SiteKind.Fairground, 14, 10, [[SiteKind.FerrisWheel, -3.5, -3.5, -1, 0], [SiteKind.Carousel, -4.5, 2.5, 0, 0], [SiteKind.FairGen, 5.5, 3.5, 0, 0],
        [SiteKind.Booth, -0.5, 3.5, 3, 1], [SiteKind.Booth, 2.5, 3.5, 3, 1], [SiteKind.Booth, 1.5, -3.5, 1, 1]]],
      [SiteKind.Sawmill, 13, 9, [[SiteKind.MillShed, -2, -2, 0, 1], [SiteKind.ToolShed, 3, -2, 0, 0], [SiteKind.LogPile, -4, 3, 0, 0]]],
    ];
    for (const [kind, yw, yh, plan] of plans) {
      for (let tries = 0; tries < 20000; tries++) {
        const tx = 16 + Math.floor(r() * (W - 32)), ty = 16 + Math.floor(r() * (H - 32));
        if (Math.hypot(tx - cx, ty - cy) < 70) continue;
        const dx = cx - tx, dy = cy - ty;
        const fair = kind === SiteKind.Fairground;
        const turn = fair || Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : dy > 0 ? 1 : 3;
        const [rw, rh] = turn % 2 ? [yh, yw] : [yw, yh];
        const mx = tx + 0.5 * (rw % 2), my = ty + 0.5 * (rh % 2);
        if (!clear(mx, my, Math.max(rw, rh) / 2 + 10) || underWires(mx, my, Math.hypot(rw, rh) / 2 + 2)) continue;
        let ok = true;
        for (let y = Math.floor(my - rh / 2) - 1; y <= Math.ceil(my + rh / 2) && ok; y++)
          for (let x = Math.floor(mx - rw / 2) - 1; x <= Math.ceil(mx + rw / 2) && ok; x++) ok = open(x, y);
        if (kind === SiteKind.Sawmill) for (let k = 1; k <= 9 && ok; k++) ok = open(Math.floor(mx + [1, 0, -1, 0][turn] * k), Math.floor(my + [0, 1, 0, -1][turn] * k));
        if (!ok) continue;
        const yaw = turn * Math.PI / 2, c = Math.round(Math.cos(yaw)), s = Math.round(Math.sin(yaw));
        for (const [pk, px, py0, pt0, guard] of plan) {
          // A fair with its gate west is the plan mirrored across the gate's axis, as the sim
          // lays it: the Ferris wheel stays at the map's north.
          const flip = fair && turn === 2, py = flip ? -py0 : py0, pt = flip && pt0 >= 0 ? (4 - pt0) % 4 : pt0;
          const x = mx + c * px - s * py, y = my + s * px + c * py;
          sites.push({ kind: pk, x: Math.floor(x), y: Math.floor(y), w: 1, h: 1, sx: x, sy: y, tier: tier(x, y), guard, yaw: pt < 0 ? 0 : yaw + pt * Math.PI / 2 });
        }
        sites.push({ kind, x: Math.floor(mx - rw / 2), y: Math.floor(my - rh / 2), w: rw, h: rh, sx: mx, sy: my, tier: tier(mx, my), guard: 0, yaw });
        break;
      }
    }
  }

  // The deck's small places (internal/game/smallsites.go), one of each kind whatever a real
  // map draws: a boathouse on a lake's shore, its front on the shore line and facing the water;
  // a survivors' camp on open grass, its ring clear; a water tower by the farm, its pump hut by
  // its legs.
  private smallPlaces(sites: SiteDef[], r: () => number, farm: SiteDef | undefined): void {
    const cx = W / 2, cy = H / 2, t = this.tiles;
    const tier = (x: number, y: number) => { const d = Math.hypot(x - cx, y - cy); return d < 67 ? 0 : d < 115 ? 1 : 2; };
    const clear = (x: number, y: number, d: number) => sites.every((o) => Math.hypot(o.x + o.w / 2 - x - 0.5, o.y + o.h / 2 - y - 0.5) > Math.max(o.w, o.h) / 2 + d);
    const open = (x: number, y: number) => { const k = t[y * W + x]; return k === Tile.Grass || k === Tile.Sand; };
    const add = (kind: number, x: number, y: number, yaw: number, guard: number) =>
      sites.push({ kind, x, y, w: 1, h: 1, sx: x + 0.5, sy: y + 0.5, tier: tier(x, y), guard, yaw });
    for (let tries = 0; tries < 40000; tries++) {
      const x = 12 + Math.floor(r() * (W - 24)), y = 12 + Math.floor(r() * (H - 24));
      if (Math.hypot(x - cx, y - cy) < 70 || !open(x, y)) continue;
      const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(r() * 4)];
      let ok = clear(x, y, 6);
      for (let k = 1; k <= 4 && ok; k++) ok = t[(y + dy * k) * W + x + dx * k] === Tile.Water;
      for (let b = 0; b <= 1 && ok; b++) for (let s = -1; s <= 1 && ok; s++) ok = open(x - dx * b - dy * s, y - dy * b + dx * s);
      if (!ok) continue;
      add(SiteKind.Boathouse, x - dx, y - dy, Math.atan2(dy, dx), 1);
      break;
    }
    for (let tries = 0; tries < 20000; tries++) {
      const x = 14 + Math.floor(r() * (W - 28)), y = 14 + Math.floor(r() * (H - 28));
      if (Math.hypot(x - cx, y - cy) < 80 || !clear(x, y, CAMP_RING + 4)) continue;
      let ok = true;
      for (let dy = -CAMP_RING; dy <= CAMP_RING && ok; dy++) for (let dx = -CAMP_RING; dx <= CAMP_RING && ok; dx++) if (dx * dx + dy * dy <= CAMP_RING * CAMP_RING) ok = open(x + dx, y + dy);
      if (!ok) continue;
      add(SiteKind.SurvivorCamp, x, y, r() * 6.28, 2);
      break;
    }
    for (let tries = 0; tries < 20000; tries++) {
      const a = r() * 6.28, d = 16 + r() * 8;
      const x = farm && tries < 10000 ? Math.floor(farm.sx + Math.cos(a) * d) : 14 + Math.floor(r() * (W - 28));
      const y = farm && tries < 10000 ? Math.floor(farm.sy + Math.sin(a) * d) : 14 + Math.floor(r() * (H - 28));
      if (Math.hypot(x - cx, y - cy) < 60 || !clear(x, y, 5)) continue;
      const hx = Math.floor(x + 0.5 + Math.cos(a + 2) * 3.2), hy = Math.floor(y + 0.5 + Math.sin(a + 2) * 3.2);
      let ok = true;
      for (let oy = -2; oy <= 2 && ok; oy++) for (let ox = -2; ox <= 2 && ok; ox++) ok = open(x + ox, y + oy) && open(hx + Math.sign(ox), hy + Math.sign(oy));
      if (!ok) continue;
      add(SiteKind.WaterTower, x, y, r() * 6.28, 0);
      add(SiteKind.PumpHut, hx, hy, Math.atan2(hy - y, hx - x), 0);
      break;
    }
  }

  // A shrine (internal/game/legend.go) north of the base, its gate south towards it, whatever
  // stood there cleared.
  private shrine(m: DemoMap): void {
    const s: SiteDef = { kind: SiteKind.Shrine, x: W / 2 - 6, y: m.ring.y0 - 24, w: 13, h: 13, sx: W / 2 + 0.5, sy: m.ring.y0 - 20.5, tier: 1, guard: 0, yaw: Math.PI / 2 };
    for (let y = s.y - 3; y < s.y + s.h + 3; y++) for (let x = s.x - 3; x < s.x + s.w + 3; x++) if (this.tiles[y * W + x] >= Tile.Water) this.tiles[y * W + x] = Tile.Grass;
    SHRINE_PLAN.forEach((row, ly) => [...row].forEach((c, lx) => {
      const [x, y] = shrineTile(s, lx, ly);
      if (c !== ' ') this.tiles[y * W + x] = c === '.' || c === 's' ? Tile.Floor : Tile.Rock;
    }));
    this.sites = this.sites.filter((o) => o.x > s.x + s.w + 3 || o.x + o.w < s.x - 3 || o.y > s.y + s.h + 3 || o.y + o.h < s.y - 3).concat(s);
  }

  // Guards sleep around their sites from the start: more and tougher the higher the site's guard.
  private spawnGuards(): void {
    this.guardIds = this.sites.map(() => []);
    let id = GUARD_ID0;
    const r = rng(5);
    for (let i = 0; i < this.sites.length && id < MAX_CREEPS; i++) {
      const s = this.sites[i], n = [0, 2, 4, 7, 9][s.guard] ?? 0;
      const cx = s.x + s.w / 2, cy = s.y + s.h / 2;
      for (let k = 0; k < n && id < MAX_CREEPS; k++) {
        let x = cx, y = cy;
        for (let tries = 0; tries < 12; tries++) {
          const a = r() * 6.28, d = (s.kind === SiteKind.House ? Math.max(s.w, s.h) / 2 + 0.8 : 1.4) + r() * 2.2;
          x = cx + Math.cos(a) * d; y = cy + Math.sin(a) * d;
          if (!this.blocked(Math.floor(x), Math.floor(y))) break;
        }
        const kind = s.guard >= 3 && k === 0 ? 3 : s.guard >= 2 && k % 3 === 1 ? (k === 1 ? 4 : 1) : r() < 0.3 ? 2 : 0;
        const hp = CREEPS[kind].hp * (1 + 0.4 * s.guard);
        this.cAlive[id] = 1; this.cKind[id] = kind; this.cX[id] = x; this.cY[id] = y; this.cHp[id] = hp; this.cMax[id] = hp;
        this.cBurn[id] = 0; this.cSlow[id] = 0; this.cRespawn[id] = -1; this.fresh(id);
        this.cSite[id] = i; this.cState[id] = G_ASLEEP; this.cHomeX[id] = x; this.cHomeY[id] = y;
        this.guardIds[i].push(id++);
      }
    }
  }

  private guardsLeft(site: number): number {
    let n = 0;
    for (const id of this.guardIds[site] ?? []) n += this.cAlive[id];
    return n;
  }

  // A site's sleeping guards wake and go for the nearest survivor.
  private wakeSite(site: number): void {
    for (const id of this.guardIds[site] ?? []) {
      if (!this.cAlive[id] || this.cState[id] === G_HUNT) continue;
      let best = 255, bd = Infinity;
      for (const p of this.players) {
        if (p.hp <= 0) continue;
        const d = Math.hypot(p.x - this.cX[id], p.y - this.cY[id]);
        if (d < bd) { bd = d; best = p.id; }
      }
      if (best === 255) continue;
      if (this.cState[id] === G_ASLEEP) this.bl.push(this.cX[id], this.cY[id], 1, BlastKind.GuardsWake);
      this.cState[id] = G_HUNT; this.cHunt[id] = best; this.cHuntT[id] = 1e9;
    }
  }

  // p told to search site i. At a shrine's altar, which takes two, each has a place of their own
  // to kneel, and asked again there they stay on it.
  private lootOrder(p: DPlayer, i: number): void {
    const s = this.sites[i], altar = s.kind === SiteKind.Shrine;
    if (altar && p.order === Order.Loot && p.site === i && p.knelt) return;
    const taken = (x: number) => this.players.some((o) => o !== p && o.hp > 0 && o.order === Order.Loot && o.site === i && o.tx === x);
    p.tx = altar ? [s.sx - 0.75, s.sx + 0.75].find((x) => !taken(x)) ?? s.sx : s.sx; p.ty = s.sy;
    p.order = Order.Loot; p.site = i; p.searchT = 0; p.knelt = 0; p.loneT = 0;
  }

  // A tick at the shrine's altar, as internal/game/altar.go actAltar has it: the search gets on
  // only while another kneels there too, and one alone waits. True while the order goes on.
  private stepAltar(p: DPlayer): boolean {
    p.knelt ||= this.tick + 1;
    const team = this.players.filter((o) => o.hp > 0 && o.order === Order.Loot && o.site === p.site && o.knelt);
    if (team.length < ALTAR_HANDS) {
      if (p.loneT === 0 && !p.bot) this.toast("I'm too weak alone... I need another hand", 0);
      p.loneT += DT; p.searchT = 0;
      return true;
    }
    for (const o of team) o.loneT = 0;
    if (p.hurt > 0.2 || team.every((o) => o === p || o.hurt > 0.2)) { p.searchT = 0; return true; }
    p.searchT += DT;
    if (p.searchT < this.welcome.siteKinds[SiteKind.Shrine].search) return true;
    // The blade is for the one who knelt first; everyone gets up.
    team.sort((a, b) => a.knelt - b.knelt);
    const s = this.sites[p.site], first = team[0];
    this.searched[p.site] = 1; first.st[3]++;
    first.owned |= 1 << KATANA; first.gold += 300;
    this.bl.push(s.x + s.w / 2, s.y + s.h / 2, 1, 5);
    const names = team.map((o) => o.name), last = names.pop();
    this.notes.push({ level: 1, text: `${names.join(', ')} and ${last} opened the shrine's altar together  ·  ${first.name} took what lay on the shrine's altar: a Katana and 300 gold  ·  legendary` });
    for (const o of team) { o.order = Order.Idle; o.searchT = 0; }
    return false;
  }

  // Walking to a site and searching it; true while the order goes on.
  private stepLoot(p: DPlayer): boolean {
    const s = this.sites[p.site];
    if (p.deepening) return this.stepDeeper(p);
    if (!s || this.searched[p.site]) return false;
    if (this.guardsLeft(p.site) > 0) { this.toast(`guarded: kill its ${this.guardsLeft(p.site)} guards first`); return false; }
    const kind = this.welcome.siteKinds[s.kind];
    const reach = s.kind === SiteKind.House ? 0.3 : 1.2;
    const ox = p.x, oy = p.y;
    const altar = s.kind === SiteKind.Shrine && this.players.length >= ALTAR_HANDS;
    if (altar ? !p.knelt && !this.walk(p, p.tx, p.ty, 0.1) : !this.walk(p, s.sx, s.sy, reach)) {
      // The demo has no pathfinding: squeeze through a ruin's wall rather than stick to it.
      if (p.x === ox && p.y === oy) {
        const d = Math.hypot(s.sx - p.x, s.sy - p.y), sp = Math.min(d, 4.2 * DT);
        p.x += (s.sx - p.x) / d * sp; p.y += (s.sy - p.y) / d * sp;
      }
      p.searchT = 0;
      return true;
    }
    if (altar) return this.stepAltar(p);
    if (p.hurt > 0.2 && p.searchT > 0) { this.toast('search interrupted'); p.searchT = 0; return false; }
    p.searchT += DT;
    if (p.searchT < kind.search) return true;
    this.searched[p.site] = 1; p.st[3]++;
    if (this.evac.stage === EvacStage.Radio && s.kind === SiteKind.Mast && s.sx === this.welcome.evac?.mast?.x && s.sy === this.welcome.evac.mast.y) { this.radioCall(p); return false; }
    const x = s.x + s.w / 2, y = s.y + s.h / 2, name = kind.name.toLowerCase();
    if (s.kind === SiteKind.House && this.rnd() < 0.2) {
      this.bl.push(x, y, 2, 6);
      this.notes.push({ level: 2, text: `${p.name} woke a nest in a ${name}` });
      for (let id = 0, n = 0; id < MAX_CREEPS && n < 5; id++) {
        if (this.cAlive[id] || this.cRespawn[id] > 0) continue;
        const hp = CREEPS[0].hp * (1 + 0.14 * (this.wave - 1));
        this.cAlive[id] = 1; this.cKind[id] = 0; this.cHp[id] = hp; this.cMax[id] = hp; this.cBurn[id] = 0; this.cSlow[id] = 0;
        this.cX[id] = x + (this.rnd() - 0.5) * (s.w - 2); this.cY[id] = y + (this.rnd() - 0.5) * (s.h - 2);
        this.cOffX[id] = (this.rnd() - 0.5) * 1.4; this.cOffY[id] = (this.rnd() - 0.5) * 1.4;
        n++;
      }
      return false;
    }
    const luck = 1 + 0.1 * p.gear[3] + (this.phase === Phase.Wave ? 0.5 : 0);
    const rare = this.rnd() < 0.12 * luck;
    p.deeperSite = p.site; p.deeperLeft = DEEPER_WINDOW;
    // Now and then a weapon instead: a choice of two when two are still to be had.
    const guns = [1, 2, 3, 4, 5].filter((k) => !(p.owned & (1 << k)) && !p.offer.includes(k));
    if (p.offerLeft <= 0 && guns.length >= 2 && this.rnd() < 0.35) {
      const a = guns.splice(Math.floor(this.rnd() * guns.length), 1)[0], b = guns[Math.floor(this.rnd() * guns.length)];
      this.offerWeapons(p, a, b);
      this.notes.push({ level: 1, text: `${p.name} found a choice of a ${this.welcome.weapons[a].name} or a ${this.welcome.weapons[b].name} in a ${name}` });
      return false;
    }
    const gold = Math.round([60, 40, 25][s.kind] * (1 + s.tier) * luck * (0.7 + this.rnd() * 0.6) * (rare ? 3 : 1));
    p.gold += gold;
    this.bl.push(x, y, rare ? 1 : 0.5, 5);
    // Tagged as the host tags a find (internal/game/loot.go), for its sound.
    this.notes.push({ level: 1, text: `${p.name} found ${gold} gold in a ${name}${rare ? '  ·  jackpot' : ''}` });
    return false;
  }

  // A deeper search of the site p just searched: the same search again, loud (it wakes the
  // guards of every site near), a hit ends it, and most of the time there is nothing.
  private stepDeeper(p: DPlayer): boolean {
    const s = this.sites[p.site];
    if (!s) { p.deepening = false; return false; }
    if (!this.walk(p, s.sx, s.sy, s.kind === SiteKind.House ? 0.3 : 1.2)) return true;
    if (p.hurt > 0.2) {
      if (p.searchT > 0) { this.toast('the hit broke off your search'); p.deepening = false; return false; }
      return true;
    }
    if ((p.deeperNoise -= DT) <= 0) {
      p.deeperNoise += 1;
      this.sites.forEach((o, i) => { if (Math.hypot(o.sx - p.x, o.sy - p.y) < 15) this.wakeSite(i); });
    }
    p.searchT += DT;
    if (p.searchT < this.welcome.siteKinds[s.kind].search) return true;
    p.deepening = false;
    const place = this.welcome.siteKinds[s.kind].name.toLowerCase();
    if (this.rnd() >= 0.3) { if (p.id === 0) this.toast(`nothing left in the ${place}`); return false; }
    const gold = Math.round(90 * (1 + s.tier) * (0.7 + this.rnd() * 0.6));
    p.gold += gold;
    this.bl.push(s.sx, s.sy, 1, 5);
    this.notes.push({ level: 1, text: `${p.name} searched deeper and found ${gold} gold in a ${place}` });
    return false;
  }

  // The most health p's wounds let them hold.
  private hpCap(p: DPlayer): number { return Math.round(p.maxHp * (1 - WOUND_SHARE * p.wounds)); }

  // Lays a choice of two weapons out for p.
  private offerWeapons(p: DPlayer, a: number, b: number): void {
    p.offer = [a, b]; p.offerLeft = OFFER_TIME;
  }

  // p takes the i-th weapon offered; the other is lost.
  private takeOffer(p: DPlayer, i: number): void {
    const k = p.offer[i];
    if (p.id === 0) { this.holdOffer = false; this.toast(`you took a ${this.welcome.weapons[k].name}`); }
    p.offer = [-1, -1]; p.offerLeft = 0;
    p.owned |= 1 << k; p.levels[k * 4] = Math.max(p.levels[k * 4], 1);
  }

  // --- terrain and pathing ---

  private wet(x: number, y: number): boolean { return this.tiles[Math.floor(y) * W + Math.floor(x)] === Tile.Water; }
  private blocked(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= W || y >= H) return true;
    const i = y * W + x;
    if (this.tiles[i] >= Tile.Water) return true;
    const s = this.occ[i];
    return s > 0 && this.solid(this.structs[s - 1].kind);
  }

  private rebuildFlow(): void {
    const occ = this.occ;
    occ.fill(0);
    this.structs.forEach((s, i) => {
      if (!s.alive) return;
      for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) occ[y * W + x] = i + 1;
    });
    const dist = new Float32Array(W * H).fill(Infinity);
    const heap: number[] = [];
    const push = (i: number, d: number) => {
      dist[i] = d; heap.push(i);
      let k = heap.length - 1;
      while (k > 0) { const p = (k - 1) >> 1; if (dist[heap[p]] <= dist[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; }
    };
    const pop = (): number => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last; let k = 0;
        for (;;) {
          const l = 2 * k + 1, r = l + 1; let m = k;
          if (l < heap.length && dist[heap[l]] < dist[heap[m]]) m = l;
          if (r < heap.length && dist[heap[r]] < dist[heap[m]]) m = r;
          if (m === k) break;
          [heap[m], heap[k]] = [heap[k], heap[m]]; k = m;
        }
      }
      return top;
    };
    const core = this.structs[0];
    for (let y = core.y - 1; y <= core.y + core.h; y++) for (let x = core.x - 1; x <= core.x + core.w; x++) {
      if (!this.blocked(x, y)) push(y * W + x, 0);
    }
    const done = new Uint8Array(W * H);
    while (heap.length) {
      const i = pop();
      if (done[i]) continue;
      done[i] = 1;
      const x = i % W, y = (i / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (this.blocked(nx, ny)) continue;
        if (dx && dy && (this.blocked(x + dx, y) || this.blocked(x, y + dy))) continue;
        const j = ny * W + nx;
        const tl = this.tiles[j];
        const c = (tl === Tile.Dirt || tl === Tile.Floor ? 1 : 2.4) * (dx && dy ? 1.414 : 1);
        if (dist[i] + c < dist[j]) push(j, dist[i] + c);
      }
    }
    // Each tile points at its cheapest neighbour.
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let best = -1, bd = dist[i];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if ((!dx && !dy) || this.blocked(nx, ny)) continue;
        if (dx && dy && (this.blocked(x + dx, y) || this.blocked(x, y + dy))) continue;
        const j = ny * W + nx;
        if (dist[j] < bd) { bd = dist[j]; best = j; }
      }
      this.next[i] = best;
    }
  }

  // --- creeps ---

  private pickKind(): number {
    const r = this.rnd();
    if (r < 0.002 && this.bosses < 3) { this.bosses++; return this.bosses % 2 ? 5 : 7; }
    if (r < 0.06) return 3;
    if (r < 0.1) return 4;
    if (r < 0.12) return 6;
    if (r < 0.37) return 2;
    if (r < 0.57) return 1;
    return 0;
  }

  private spawnCreep(id: number, prefill: boolean): void {
    const k = this.pickKind();
    const sp = this.spawns[Math.floor(this.rnd() * this.spawns.length)];
    let x = sp.x + (this.rnd() - 0.5) * 3, y = sp.y + (this.rnd() - 0.5) * 3;
    x = Math.min(W - 0.6, Math.max(0.6, x)); y = Math.min(H - 0.6, Math.max(0.6, y));
    this.cOffX[id] = (this.rnd() - 0.5) * 1.4; this.cOffY[id] = (this.rnd() - 0.5) * 1.4;
    if (prefill) {
      // Walk the flow field a random distance so the map starts full.
      const steps = Math.floor(this.rnd() * 230);
      let i = Math.floor(y) * W + Math.floor(x);
      for (let s = 0; s < steps && this.next[i] >= 0; s++) i = this.next[i];
      x = (i % W) + 0.5 + this.cOffX[id] * 0.4; y = ((i / W) | 0) + 0.5 + this.cOffY[id] * 0.4;
    }
    this.cAlive[id] = 1; this.cKind[id] = k; this.cX[id] = x; this.cY[id] = y;
    this.cSite[id] = -1; this.cHunt[id] = 255; this.cHuntT[id] = 0; this.cState[id] = 0;
    const hp = CREEPS[k].hp * (1 + 0.14 * (this.wave - 1));
    this.cHp[id] = hp; this.cMax[id] = hp; this.cBurn[id] = 0; this.cSlow[id] = 0; this.fresh(id);
    if (prefill && this.rnd() < 0.3) this.cHp[id] = hp * (0.2 + this.rnd() * 0.8);
  }

  private fresh(id: number): void {
    this.cBait[id] = 0; this.cAir[id] = 0; this.cStun[id] = 0;
    this.cCool[id] = 0; this.cSwing[id] = 0; this.cSwung[id] = 0; this.cFace[id] = 255; this.cBlows[id] = 0; this.cCalm[id] = 0;
  }

  private kill(id: number, by: DPlayer | null, bounty: boolean): void {
    if (!this.cAlive[id]) return;
    this.cAlive[id] = 0;
    if (boss(this.cKind[id])) this.bosses--;
    // Into water: a splash in place of the death, as the host sends it.
    if (this.wet(this.cX[id], this.cY[id])) this.bl.push(this.cX[id], this.cY[id], CREEPS[this.cKind[id]].radius, BlastKind.Splash);
    else this.de.push(this.cX[id], this.cY[id], this.cKind[id]);
    if (bounty) {
      this.totalKills++;
      if (by) { by.kills++; by.gold += CREEPS[this.cKind[id]].bounty; if (boss(this.cKind[id])) by.st[4]++; }
    }
    this.cRespawn[id] = this.pending > 0 && this.cSite[id] < 0 ? 0.5 + this.rnd() * 3 : -1;
  }

  private hurt(id: number, dmg: number, by: DPlayer | null): void {
    if (!this.cAlive[id]) return;
    const k = this.cKind[id];
    const d = Math.max(1, dmg - (k === 3 ? 4 : k === 5 ? 9 : k === 7 ? 6 : 0));
    this.cHp[id] -= d;
    if (by) {
      by.damage += d;
      // The meter fills faster than the host's, so the demo shows ultimates.
      if (by.buffLeft <= 0) by.ult = Math.min(1, by.ult + d / 2500);
    }
    if (this.cSite[id] >= 0 && this.cState[id] !== G_HUNT) this.wakeSite(this.cSite[id]);
    if (this.cHp[id] <= 0) this.kill(id, by, true);
  }

  private buildGrid(): void {
    const cs = this.cellStart, gw = this.gw;
    cs.fill(0);
    for (let id = 0; id < MAX_CREEPS; id++) {
      if (!this.cAlive[id] || this.cAir[id] > 0) continue;
      cs[Math.min(this.gh - 1, (this.cY[id] / 8) | 0) * gw + Math.min(gw - 1, (this.cX[id] / 8) | 0) + 1]++;
    }
    for (let i = 1; i < cs.length; i++) cs[i] += cs[i - 1];
    const fill = this.q;
    for (let i = 0; i < cs.length - 1; i++) fill[i] = cs[i];
    for (let id = 0; id < MAX_CREEPS; id++) {
      if (!this.cAlive[id] || this.cAir[id] > 0) continue;
      const c = Math.min(this.gh - 1, (this.cY[id] / 8) | 0) * gw + Math.min(gw - 1, (this.cX[id] / 8) | 0);
      this.cellItems[fill[c]++] = id;
    }
  }

  // Ids of live creeps within r of (x, y), into out; returns the count.
  private query(x: number, y: number, r: number, out: Int32Array, max = out.length): number {
    const gw = this.gw;
    const x0 = Math.max(0, ((x - r) / 8) | 0), x1 = Math.min(gw - 1, ((x + r) / 8) | 0);
    const y0 = Math.max(0, ((y - r) / 8) | 0), y1 = Math.min(this.gh - 1, ((y + r) / 8) | 0);
    let n = 0;
    const r2 = r * r;
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const c = cy * gw + cx;
      for (let k = this.cellStart[c]; k < this.cellStart[c + 1]; k++) {
        const id = this.cellItems[k];
        if (!this.cAlive[id]) continue;
        const dx = this.cX[id] - x, dy = this.cY[id] - y;
        if (dx * dx + dy * dy <= r2) { out[n++] = id; if (n >= max) return n; }
      }
    }
    return n;
  }

  private nearest(x: number, y: number, r: number): number {
    const qn = this.q;
    const n = this.query(x, y, r, qn, 400);
    let best = -1, bd = Infinity;
    for (let i = 0; i < n; i++) {
      const id = qn[i], d = (this.cX[id] - x) ** 2 + (this.cY[id] - y) ** 2;
      if (this.cState[id] === G_ASLEEP) continue;
      if (d < bd) { bd = d; best = id; }
    }
    return best;
  }

  // Straight towards (gx, gy), sliding along anything solid; true on arrival.
  private stepTo(id: number, gx: number, gy: number, sp: number, stop: number): boolean {
    const x = this.cX[id], y = this.cY[id], dx = gx - x, dy = gy - y, d = Math.hypot(dx, dy);
    if (d <= stop) return true;
    const s = Math.min(sp, d - stop * 0.5), nx = x + (dx / d) * s, ny = y + (dy / d) * s;
    if (!this.blocked(Math.floor(nx), Math.floor(ny))) { this.cX[id] = nx; this.cY[id] = ny; }
    else if (!this.blocked(Math.floor(nx), Math.floor(y))) this.cX[id] = nx;
    else if (!this.blocked(Math.floor(x), Math.floor(ny))) this.cY[id] = ny;
    else { this.cX[id] = nx; this.cY[id] = ny; }
    return false;
  }

  // Guards sleep until someone comes close, chase, and go home when led too far.
  private moveGuard(id: number, sp: number): void {
    const st = this.cState[id];
    if (st === G_ASLEEP) return;
    if (st === G_HOME) {
      if (this.stepTo(id, this.cHomeX[id], this.cHomeY[id], sp, 0.2)) this.cState[id] = G_ASLEEP;
      return;
    }
    const p = this.players[this.cHunt[id]];
    if (!p || p.hp <= 0 || Math.hypot(this.cX[id] - this.cHomeX[id], this.cY[id] - this.cHomeY[id]) > 26) {
      this.cState[id] = G_HOME; this.cHunt[id] = 255;
      return;
    }
    this.stepTo(id, p.x + this.cOffX[id] * 0.4, p.y + this.cOffY[id] * 0.4, sp, 0.5);
  }

  // Sleeping guards notice a survivor near their site.
  private wakeGuards(): void {
    const notice = 7 * (this.weather === Weather.Fog ? 1 - 0.4 * this.weatherAmt : 1);
    for (let i = 0; i < this.sites.length; i++) {
      const ids = this.guardIds[i];
      for (const id of ids) {
        if (!this.cAlive[id] || this.cState[id] !== G_ASLEEP) continue;
        let near = false;
        for (const p of this.players) if (p.hp > 0 && Math.hypot(p.x - this.cX[id], p.y - this.cY[id]) < notice) near = true;
        if (near) { this.wakeSite(i); break; }
      }
    }
  }

  private moveCreeps(): void {
    const core = this.structs[0];
    const ccx = core.x + core.w / 2, ccy = core.y + core.h / 2;
    const slowW = 1 - 0.15 * this.weatherAmt * SNOWY[this.weather] - 0.08 * this.weatherAmt * WET[this.weather];
    for (let id = 0; id < MAX_CREEPS; id++) {
      if (!this.cAlive[id]) {
        if (this.cRespawn[id] > 0) {
          this.cRespawn[id] -= DT;
          if (this.cRespawn[id] <= 0 && this.pending > 0 && this.phase === Phase.Wave) { this.pending--; this.spawnCreep(id, false); }
        }
        continue;
      }
      const k = this.cKind[id];
      let sp = CREEPS[k].speed * DT * slowW;
      if (this.cSlow[id] > 0) { sp *= 0.5; this.cSlow[id] -= DT; }
      if (this.cBurn[id] > 0) { this.cBurn[id] -= DT; this.hurt(id, 8 * DT, null); if (!this.cAlive[id]) continue; }
      // Held, thrown or stunned by a trap, it stays where the trap has it.
      if (this.cBait[id] || this.cAir[id] > 0) continue;
      if (this.cStun[id] > 0) { this.cStun[id] -= DT; continue; }
      this.cCool[id] = Math.max(-1, this.cCool[id] - DT);
      this.cSwung[id] = this.cSwing[id]; this.cSwing[id] = 0; this.cFace[id] = 255;
      if (this.cCalm[id] > 0) this.cCalm[id] -= DT;
      if (k === 7 && this.cState[id] !== G_ASLEEP && this.lob(id)) continue;
      if (this.cState[id] !== G_ASLEEP && this.bite(id)) continue;
      if (this.cSite[id] >= 0) { this.moveGuard(id, sp); continue; }
      if (this.cHuntT[id] > 0) {
        // Taunted: straight for the survivor until it wears off.
        this.cHuntT[id] -= DT;
        const p = this.players[this.cHunt[id]];
        if (this.cHuntT[id] <= 0 || !p || p.hp <= 0) { this.cHuntT[id] = 0; this.cHunt[id] = 255; }
        else { this.stepTo(id, p.x + this.cOffX[id] * 0.5, p.y + this.cOffY[id] * 0.5, sp, 0.5); continue; }
      }
      let x = this.cX[id], y = this.cY[id];
      if (this.cCalm[id] <= 0 && this.siege(id, ccx, ccy)) continue;
      const tx = Math.floor(x), ty = Math.floor(y);
      const n = this.next[ty * W + tx];
      let gx: number, gy: number;
      if (n >= 0) { gx = (n % W) + 0.5 + this.cOffX[id] * 0.3; gy = ((n / W) | 0) + 0.5 + this.cOffY[id] * 0.3; }
      else { gx = ccx; gy = ccy; }
      const dx = gx - x, dy = gy - y, d = Math.hypot(dx, dy) || 1;
      x += (dx / d) * sp; y += (dy / d) * sp;
      this.cX[id] = x; this.cY[id] = y;
    }
  }

  // Mirrors the host's Creep.swing: coming into reach it winds up first, then a blow lands
  // every 1/rate seconds, the last windup seconds of each telegraphed. True on the blow.
  private swing(id: number): boolean {
    const k = this.cKind[id], wu = WINDUP[k];
    if (this.cSwung[id] === 0 && this.cSwing[id] === 0 && this.cCool[id] < wu) this.cCool[id] = wu;
    if (this.cCool[id] <= 0) { this.cCool[id] = 1 / RATE[k]; this.cSwing[id] = S_STRIKE; return true; }
    this.cSwing[id] = Math.max(this.cSwing[id], this.cCool[id] <= wu ? S_WINDUP : S_READY);
    return false;
  }

  // A creep within reach of a survivor (the hunted one first) stops and attacks it; true if so.
  private bite(id: number): boolean {
    const k = this.cKind[id], x = this.cX[id], y = this.cY[id];
    const r = CREEPS[k].radius + REACH[k] + 0.3, r2 = r * r, ps = this.players;
    let p = this.cHunt[id] !== 255 ? ps[this.cHunt[id]] : undefined;
    if (p && (p.hp <= 0 || (p.x - x) ** 2 + (p.y - y) ** 2 > r2)) p = undefined;
    for (let i = 0; !p && i < ps.length; i++) if (ps[i].hp > 0 && (ps[i].x - x) ** 2 + (ps[i].y - y) ** 2 <= r2) p = ps[i];
    if (!p) return false;
    if (!this.swing(id)) return true;
    // The demo's own hero is tougher so a screenshot does not open on a death screen; bots go gently too.
    if (k === 4 || k === 6) { this.tracer(x, y, p.x, p.y, k === 6 ? 35 : 32); this.hit(p, p.bot ? 5 : 2); }
    else this.hit(p, (p.bot ? 4 : 1.5) * HEFT[k] / RATE[k]);
    return true;
  }

  // A broodmother with a survivor in range rears back and lobs a sac of bile at them, as the
  // host's; true while she stands rearing.
  private lob(id: number): boolean {
    const at = this.lobAt.get(id) ?? 0, x = this.cX[id], y = this.cY[id];
    if (this.tick < at) {
      // Rearing back for the first 14 ticks after she lobs.
      const rear = this.tick < at - LOB_EVERY + 14;
      if (rear) this.cSwing[id] = S_WINDUP;
      return rear;
    }
    const p = this.players.find((o) => o.hp > 0 && Math.hypot(o.x - x, o.y - y) >= LOB_MIN && Math.hypot(o.x - x, o.y - y) <= LOB_MAX);
    if (!p) return false;
    this.lobAt.set(id, this.tick + LOB_EVERY);
    this.cSwing[id] = S_WINDUP;
    this.effects.push({ kind: EffectKind.Bile, x0: x, y0: y, x: p.x, y: p.y, r: 2.5, left: 19, total: 19, owner: -1, dmg: 0 });
    return true;
  }

  // A wave creep against the generator, or (some of them) a wall or turret it brushes, stops and
  // attacks it; true if so. Three blows spend a creep on the generator; elsewhere it then moves on.
  private siege(id: number, ccx: number, ccy: number): boolean {
    const k = this.cKind[id], x = this.cX[id], y = this.cY[id], r = CREEPS[k].radius;
    let s: DStruct | undefined, sx = ccx, sy = ccy;
    if (Math.hypot(x - ccx, y - ccy) < 3.4 + r) s = this.structs[0];
    else if (this.cOffX[id] > 0.2) {
      const e = r + 0.3;
      for (let d = 0; d < 4 && !s; d++) {
        const tx = Math.floor(x + (d === 0 ? e : d === 1 ? -e : 0)), ty = Math.floor(y + (d === 2 ? e : d === 3 ? -e : 0));
        if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
        const o = this.occ[ty * W + tx];
        if (o > 1 && this.solid(this.structs[o - 1].kind)) { s = this.structs[o - 1]; sx = s.x + s.w / 2; sy = s.y + s.h / 2; }
      }
    }
    if (!s) return false;
    const a = Math.atan2(sy - y, sx - x);
    this.cFace[id] = 128 + ((Math.round(a / (2 * Math.PI) * 127) + 127) % 127);
    if (!this.swing(id)) return true;
    const core = s === this.structs[0];
    s.hp = Math.max(core ? 1 : Math.round(s.maxHp * 0.3), s.hp - (core ? (boss(k) ? 40 : 2) : SDMG[k]));
    if (core) this.coreFixAt = this.tick + CORE_REPAIR_WAIT * DEMO_TICK_RATE;
    if (++this.cBlows[id] >= 3) {
      if (core) this.kill(id, null, false);
      else { this.cBlows[id] = 0; this.cCalm[id] = 4; }
    }
    return true;
  }

  // A creep's blow on a survivor. A crowd only hurts so fast, so a survivor deep in the
  // horde lasts long enough to be worth watching.
  private hit(p: DPlayer, dmg: number): void {
    const cap = p.bot ? 24 : 6;
    dmg = Math.min(dmg, Math.max(0, cap - p.harm)); p.harm += dmg;
    p.st[5] += Math.min(dmg, p.hp); p.hp -= dmg; p.hurt = 0.3;
    if (p.heal > 0) { p.heal = 0; if (!p.bot) this.toast('a hit cut the medkit short'); }
    if (p.hp <= 0) { p.hp = 0; p.respawn = 20; p.downT = 0; p.order = Order.Idle; p.st[0]++; this.notes.push({ level: 2, text: `${p.name} is down` }); }
  }

  // --- players ---

  private tracer(x0: number, y0: number, x1: number, y1: number, kind: number): void { this.tr.push(x0, y0, x1, y1, kind); }

  private fire(p: DPlayer, target: number): void {
    const w = WEAPON_BASE[p.cur];
    const tx = this.cX[target], ty = this.cY[target];
    p.aim = Math.atan2(ty - p.y, tx - p.x);
    const mx = p.x + Math.cos(p.aim) * 0.6, my = p.y + Math.sin(p.aim) * 0.6;
    const ult = p.buffLeft > 0 && p.buff === p.cur + 1;
    // An evolved gun's own round, as gunevo.go fires them (only their looks: the demo keeps the
    // plain gun's numbers).
    const evo = (p.evo >>> (2 * p.cur)) & 3, sixth = p.cur === 0 && evo === 2 && ++p.rounds % 6 === 0;
    const tk = ult ? p.cur + TRACER_ULT : evo ? DEMO_EVO_TRACER[p.cur * 2 + evo - 1] ?? (sixth ? TRACER_SIXTH : p.cur) : p.cur;
    const dmg = w.dmg * (1 + dmgLevel(w) * p.levels[p.cur * 4]);
    if (p.cur === 1 && tk === TRACER_SLUG) {
      this.tracer(mx, my, tx, ty, tk);
      this.hurt(target, dmg * 4, p);
    } else if (p.cur === 1) {
      // Shotgun: a spread of pellets, each passing through the first creep into the next,
      // as the host's hitscan does.
      const pellets = 7 + 2 * p.levels[p.cur * 4 + 3];
      const ids = this.q, n = this.query(p.x, p.y, w.range + 1.5, ids, 400);
      for (let i = 0; i < pellets; i++) {
        const a = p.aim + (this.rnd() * 2 - 1) * 0.4, dx = Math.cos(a), dy = Math.sin(a);
        let t1 = Infinity, i1 = -1, t2 = Infinity, i2 = -1;
        for (let j = 0; j < n; j++) {
          const id = ids[j];
          if (!this.cAlive[id]) continue;
          const ox = this.cX[id] - p.x, oy = this.cY[id] - p.y, t = ox * dx + oy * dy;
          if (t < 0 || t > w.range) continue;
          const px = ox - dx * t, py = oy - dy * t, r = CREEPS[this.cKind[id]].radius + 0.2;
          if (px * px + py * py > r * r) continue;
          if (t < t1) { t2 = t1; i2 = i1; t1 = t; i1 = id; } else if (t < t2) { t2 = t; i2 = id; }
        }
        const end = i2 >= 0 ? t2 : w.range;
        this.tracer(mx, my, p.x + dx * end, p.y + dy * end, tk);
        if (i1 >= 0) this.hurt(i1, dmg, p);
        if (i2 >= 0 && this.cAlive[i2]) this.hurt(i2, dmg, p);
      }
    } else if (w.fire === 'rocket') {
      this.tracer(mx, my, tx, ty, tk);
      this.blast(tx, ty, tk === TRACER_BUSTER ? 1.5 : 3, tk === TRACER_BUSTER ? BlastKind.Buster : tk === TRACER_NAPALM ? BlastKind.Napalm : 0, dmg, p);
    } else {
      const sx = (this.rnd() - 0.5) * 0.4, sy = (this.rnd() - 0.5) * 0.4;
      this.tracer(mx, my, tx + sx, ty + sy, tk);
      this.hurt(target, dmg, p);
      // A Hellfire kill flares up.
      if (tk === TRACER_HELL && !this.cAlive[target]) this.bl.push(tx, ty, 1.5, BlastKind.Hell);
    }
    if (!ult) p.ammo--;
    p.shot = 0.2;
    p.fireCd += 1 / (w.rate * (1 + rateLevel(w) * p.levels[p.cur * 4 + 1]) * (ult ? ULT_RATE[p.cur] : 1));
    if (p.ammo <= 0) p.reloadLeft = w.reload;
  }

  private blast(x: number, y: number, r: number, kind: number, dmg: number, by: DPlayer | null): void {
    this.bl.push(x, y, r, kind);
    if (dmg <= 0) return;
    const ids = this.q, n = this.query(x, y, r, ids, 2000);
    for (let i = 0; i < n; i++) {
      if (kind === 1) this.cSlow[ids[i]] = 1.6;
      this.hurt(ids[i], dmg, by);
    }
  }

  // Why the generator cannot be repaired now, as the host says it, or null when it can.
  private coreRefusal(): string | null {
    return this.coreFixAt > this.tick ? coreRefusal((this.coreFixAt - this.tick) / DEMO_TICK_RATE) : null;
  }

  private toast(text: string, level = 2): void { dispatch(this.h, JSON.stringify({ t: 'toast', level, text })); }

  private armory(): DStruct { return this.structs[1]; }
  private atArmory(p: DPlayer): boolean {
    const a = this.armory();
    return Math.hypot(p.x - (a.x + a.w / 2), p.y - (a.y + a.h / 2)) <= this.welcome.shopRadius;
  }

  private walk(p: DPlayer, tx: number, ty: number, stopAt: number): boolean {
    const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
    if (d <= stopAt) { p.moving = false; return true; }
    const snow = 1 - 0.08 * this.weatherAmt * SNOWY[this.weather];
    const sp = Math.min(d, 4.2 * (1 + 0.08 * p.gear[1]) * snow * DT);
    let nx = p.x + (dx / d) * sp, ny = p.y + (dy / d) * sp;
    // Before wave 1 a walk stops at the opening's fence, as on the host.
    const fc = this.fence();
    if (fc) { nx = Math.min(Math.max(nx, fc.x - fc.r), fc.x + fc.r); ny = Math.min(Math.max(ny, fc.y - fc.r), fc.y + fc.r); }
    if (nx === p.x && ny === p.y) { p.moving = false; return true; }
    const ok = (x: number, y: number) => {
      const i = Math.floor(y) * W + Math.floor(x);
      return !(this.tiles[i] >= Tile.Water || (this.occ[i] > 0 && this.solid(this.structs[this.occ[i] - 1].kind)));
    };
    if (ok(nx, ny)) { p.x = nx; p.y = ny; }
    else if (ok(nx, p.y)) p.x = nx;
    else if (ok(p.x, ny)) p.y = ny;
    p.aim = Math.atan2(dy, dx);
    p.moving = true;
    return false;
  }

  private stepPlayer(p: DPlayer): void {
    // A choice of two nobody makes takes the first; the window to search deeper closes.
    if (p.offerLeft > 0 && !(this.holdOffer && p.id === 0) && (p.offerLeft -= DT) <= 0) this.takeOffer(p, 0);
    if (p.deeperLeft > 0 && (p.deeperLeft -= DT) <= 0) { p.deeperLeft = 0; p.deeperSite = -1; }
    if (p.bot && p.offerLeft > 0 && p.offerLeft < OFFER_TIME - 1) this.takeOffer(p, p.offer[0] > p.offer[1] ? 0 : 1);
    if (p.aboard) {
      p.x = this.evac.x; p.y = this.evac.y; p.moving = false;
      // Aboard, the taunt still cools and shows, and a bot shouts down from the Huey now and then.
      p.emoteLeft = Math.max(0, p.emoteLeft - DT);
      p.tauntCool = Math.max(0, p.tauntCool - DT);
      if (p.bot && p.tauntCool <= 0 && this.rnd() < 0.02) this.taunt(p);
      return;
    }
    if (this.evac.stage === EvacStage.Landed && p.bot && p.hp > 0 && p.order !== Order.Board && this.evac.left < 26 - p.id * 3) { p.order = Order.Board; p.boardT = 0; }
    if (p.order === Order.Board && p.hp > 0) { p.shot = 0; this.stepBoard(p); return; }
    if (p.hp <= 0) {
      p.respawn -= DT; p.downT += DT;
      p.emoteLeft = 0; p.channel = 0;
      // Down as the Huey lifts off, a bot shouts after it now and then (lastWord).
      p.tauntCool = Math.max(0, p.tauntCool - DT);
      if (p.bot && this.lastWord(p) && p.tauntCool <= 0 && this.rnd() < 0.02) this.taunt(p);
      if (p.respawn <= 0) { const c = this.structs[0]; p.hp = this.hpCap(p); p.x = c.x + c.w / 2; p.y = c.y + c.h + 1.5; p.order = Order.Idle; }
      return;
    }
    p.emoteLeft = Math.max(0, p.emoteLeft - DT);
    p.tauntCool = Math.max(0, p.tauntCool - DT);
    p.hurt = Math.max(0, p.hurt - DT);
    p.harm = Math.max(0, p.harm - (p.bot ? 24 : 6) * DT);
    p.shot = Math.max(0, p.shot - DT);
    for (let i = 0; i < 4; i++) p.abCool[i] = Math.max(0, p.abCool[i] - DT);
    if (p.buffLeft > 0) {
      p.buffLeft -= DT;
      if (p.buffLeft <= 0) { if (p.buff === 1) this.deadEye(p); p.buff = 0; }
    }
    p.hp = Math.min(this.hpCap(p), p.hp + (0.3 + 1.5 * p.gear[2]) * DT);
    if (p.heal > 0) { p.heal = Math.max(0, p.heal - DT); if (p.heal === 0 && p.wounds > 0) p.wounds--; p.hp = Math.min(this.hpCap(p), p.hp + p.maxHp * 0.4 / 3 * DT); }
    if (p.bot) {
      // Bots pick a downed teammate up once they have been down a while, and taunt now and then.
      const down = this.players.find((o) => o.hp <= 0 && o.downT > 8 && o.respawn > 2);
      if (down && p.order !== Order.Revive && !this.players.some((o) => o.order === Order.Revive && o.revTarget === down.id)) {
        p.order = Order.Revive; p.revTarget = down.id; p.channel = 0;
      }
      if (this.phase === Phase.Wave && p.tauntCool <= 0 && this.rnd() < 0.004) this.taunt(p);
      // You waiting alone at the altar for a while, one comes to be the other hand.
      const lone = this.players.find((o) => !o.bot && o.hp > 0 && o.order === Order.Loot && o.loneT > 8);
      if (lone && p.order !== Order.Revive && !this.players.some((o) => o.bot && o.order === Order.Loot)) this.lootOrder(p, lone.site);
      if (p.order !== Order.Revive && p.order !== Order.Loot) p.wander -= DT;
      if (p.wander <= 0) {
        p.wander = 4 + this.rnd() * 6;
        const r = this.ring;
        p.order = Order.AMove;
        p.tx = r.x0 + 2 + this.rnd() * (r.x1 - r.x0 - 4); p.ty = r.y0 + 2 + this.rnd() * (r.y1 - r.y0 - 4);
      }
    }
    const w = WEAPON_BASE[p.cur];
    p.moving = false;
    let target = -1;
    switch (p.order) {
      case Order.Move: {
        // The demo walks straight, with no paths: up against what it cannot slide along is as
        // near as it gets.
        const x0 = p.x, y0 = p.y;
        if (this.walk(p, p.tx, p.ty, 0.15) || (p.x === x0 && p.y === y0)) { p.order = Order.Idle; p.moving = false; }
        break;
      }
      case Order.Steer: {
        // A steer lapses unless the client repeats it, and walks as on the host, with the
        // same code the page predicts its own walk with (predict.ts), so they agree.
        if ((p.steerLeft = Math.fround(p.steerLeft - DTF)) <= 0) { p.order = Order.Idle; break; }
        const s = stride({ boots: p.gear[1], weather: this.weather, amt: this.weatherAmt, sprinting: p.sprint && !p.winded, slowed: false,
          marking: p.buffLeft > 0 && p.buff === 1, smgUlt: p.buffLeft > 0 && p.buff === 3 && p.cur === 2 }, DTF);
        const a = steerAngle(p.steerTurns), x = Math.fround(p.x), y = Math.fround(p.y), to = { x: 0, y: 0 };
        fenceStep(this.fence(), x, y, Math.fround(Math.fround(Math.cos(a)) * s), Math.fround(Math.fround(Math.sin(a)) * s), to);
        move(this.blocker, x, y, to.x, to.y, to);
        p.moving = to.x !== x || to.y !== y;
        p.x = to.x; p.y = to.y; p.aim = a;
        break;
      }
      case Order.Attack:
        if (!this.cAlive[p.target]) { p.order = Order.Idle; break; }
        if (Math.hypot(this.cX[p.target] - p.x, this.cY[p.target] - p.y) > w.range * 0.95) this.walk(p, this.cX[p.target], this.cY[p.target], 0);
        else target = p.target;
        break;
      case Order.Build: {
        const d = STRUCTS[p.buildKind];
        if (this.walk(p, p.tx + d.w / 2, p.ty + d.h / 2, 2.2)) {
          p.order = Order.Idle;
          const err = this.canBuild(p, p.buildKind, p.tx, p.ty);
          if (err) this.toast(err);
          else { p.gold -= d.price; this.addStruct(p.buildKind, p.tx, p.ty, p.id, p.buildFacing ?? 0); this.rebuildFlow(); }
        }
        break;
      }
      case Order.Loot:
        if (!this.stepLoot(p)) { p.order = Order.Idle; p.searchT = 0; }
        break;
      case Order.Pickup: {
        const g = this.guns.find((k) => k.id === p.gunId);
        if (!g || p.owned & (1 << g.kind)) { if (!g) this.toast('someone picked that weapon up first'); p.order = Order.Idle; p.channel = 0; break; }
        if (!this.walk(p, g.x, g.y, 1.1)) { p.channel = 0; break; }
        if (p.hurt > 0.2) { p.channel = 0; break; }
        p.channel += DT / GUN_PICKUP;
        if (p.channel >= 1) {
          this.guns.splice(this.guns.indexOf(g), 1);
          p.owned |= 1 << g.kind; p.levels.set(g.lv, g.kind * 4);
          const whose = g.by === p.id ? 'their' : `${this.players[g.by]?.name ?? 'someone'}'s`;
          this.notes.push({ level: 0, text: `${p.name} picked up ${whose} ${this.welcome.weapons[g.kind].name}` });
          p.order = Order.Idle; p.channel = 0;
        }
        break;
      }
      case Order.Revive: {
        const o = this.players[p.revTarget];
        if (!o || o.hp > 0 || o.respawn <= 0) { p.order = Order.Idle; p.channel = 0; break; }
        if (!this.walk(p, o.x, o.y, this.welcome.revive.reach * 0.8)) { p.channel = 0; break; }
        p.channel += DT / this.welcome.revive.time;
        if (p.channel >= 1) {
          o.hp = Math.round(o.maxHp * this.welcome.revive.hp); o.respawn = 0; o.downT = 0; o.hurt = 0; p.st[1]++;
          this.bl.push(o.x, o.y, 1, BlastKind.Revived);
          this.notes.push({ level: 1, text: `${p.name} got ${o.name} back up` });
          p.order = Order.Idle; p.channel = 0;
        }
        break;
      }
      case Order.Repair: {
        const s = this.structs[p.repairId];
        if (!s || !s.alive || s.hp >= s.maxHp) { p.order = Order.Idle; break; }
        // A hit on the generator ends a repair of it, as on the host.
        if (s === this.structs[0] && this.coreRefusal()) { this.toast(this.coreRefusal()!); p.order = Order.Idle; break; }
        if (this.walk(p, s.x + s.w / 2, s.y + s.h / 2, 1.6 + s.w / 2)) {
          const hp = Math.min(s.maxHp - s.hp, 60 * DT), cost = hp * this.welcome.repairCostPerHP;
          if (p.gold < cost) { this.toast('not enough gold to repair'); p.order = Order.Idle; break; }
          p.gold -= cost; s.hp += hp;
        }
        break;
      }
    }
    if (target < 0 && p.order !== Order.Move && p.order !== Order.Build && p.order !== Order.Repair && p.order !== Order.Loot && p.order !== Order.Revive && p.order !== Order.Pickup) {
      target = this.nearest(p.x, p.y, w.range);
    }
    if (p.order === Order.AMove) {
      if (target < 0 && this.walk(p, p.tx, p.ty, 0.2)) p.order = Order.Idle;
    }
    const sm = { stamina: 0, winded: false };
    stamina(p.stamina, p.winded, p.sprint && !p.winded, p.moving, p.buffLeft > 0 && p.buff === 3 && p.cur === 2, DTF, sm);
    p.stamina = sm.stamina; p.winded = sm.winded;
    if (p.reloadLeft > 0) {
      p.reloadLeft -= DT;
      if (p.reloadLeft <= 0) { p.reloadLeft = 0; p.ammo = this.mag(p); }
    }
    p.fireCd = Math.max(p.fireCd - DT, target >= 0 ? -DT : 0);
    if (target >= 0 && p.reloadLeft <= 0) {
      while (p.fireCd <= 0 && p.ammo > 0 && this.cAlive[target]) this.fire(p, target);
    }
    // Creeps' blows land in moveCreeps (hit); standing among them still holds off the quick regen.
    if (p.hurt <= 0 && this.query(p.x, p.y, 0.9, this.q, 1) === 0) p.hp = Math.min(this.hpCap(p), p.hp + 2 * DT);
  }

  // Whether p's taunt now is the shout only (internal/game World.LastWord): aboard the Huey,
  // down once it lifts off, and anyone once it is gone.
  private lastWord(p: DPlayer): boolean {
    if (this.phase === Phase.Over) return this.evac.stage === EvacStage.Gone && !this.evac.uncalled;
    if (p.aboard) return true;
    return p.hp <= 0 && this.evac.stage === EvacStage.Departing;
  }

  // Pulls every creep within the taunt radius onto p; the evac's last word is the shout only
  // (internal/game World.Taunt). line is the line chosen on the wheel, from 0, kept as the host
  // keeps it (game.TauntChoice): one off in p's lines, past the last or none is the walk (0).
  // A bot chooses one of its lines about half the time.
  private taunt(p: DPlayer, line?: number): void {
    const tw = this.welcome.taunt, shout = this.lastWord(p);
    if (!shout && (p.hp <= 0 || this.phase === Phase.Over)) return;
    if (p.tauntCool > 0) { if (!p.bot) this.toast(`taunt not ready: ${p.tauntCool.toFixed(1)}s`); return; }
    p.tauntCool = tw.cool; p.taunts = (p.taunts + 1) & 255;
    if (p.bot && this.rnd() < 0.5) { const on = linesOn(p.tauntLines); line = on.length ? on[Math.floor(this.rnd() * on.length)] : undefined; }
    p.tauntLine = line !== undefined && line >= 0 && line < TAUNT_LINES && p.tauntLines & (1 << line) ? line + 1 : 0;
    if (shout) { if (p.aboard && this.phase !== Phase.Over) p.emoteLeft = 1.6; return; }
    p.emoteLeft = 1.6;
    this.bl.push(p.x, p.y, tw.radius, BlastKind.Taunt);
    const ids = this.q, n = this.query(p.x, p.y, tw.radius, ids, 4000);
    for (let i = 0; i < n; i++) {
      const id = ids[i];
      if (this.cSite[id] >= 0) {
        if (this.cState[id] === G_ASLEEP) this.bl.push(this.cX[id], this.cY[id], 1, BlastKind.GuardsWake);
        this.cState[id] = G_HUNT;
      }
      this.cHunt[id] = p.id; this.cHuntT[id] = this.cSite[id] >= 0 ? 1e9 : tw.time;
    }
  }

  private mag(p: DPlayer): number { return Math.round(WEAPON_BASE[p.cur].mag * (1 + 0.25 * p.levels[p.cur * 4 + 2])); }

  private canBuild(p: DPlayer, kind: number, tx: number, ty: number): string {
    const d = STRUCTS[kind];
    if (!d || !this.welcome.buildable.includes(kind)) return 'cannot build that';
    if (p.gold < d.price) return `not enough gold: need ${d.price}, have ${Math.floor(p.gold)}`;
    const c = this.welcome.core;
    if (Math.hypot(tx + d.w / 2 - c.x, ty + d.h / 2 - c.y) > this.welcome.buildRadius) return 'too far from the generator';
    for (let y = ty; y < ty + d.h; y++) for (let x = tx; x < tx + d.w; x++) {
      if (x < 0 || y < 0 || x >= W || y >= H || this.tiles[y * W + x] >= Tile.Water) return 'blocked';
      if (this.occ[y * W + x]) return 'something is already built there';
    }
    return '';
  }

  private solid(kind: number): boolean { return kind !== 4 && !STRUCTS[kind]?.floor; }

  // --- traps ---

  // The bait pit and the catapult pit, after the host's traps.go: the same numbers and the same
  // state bits, without its walls test (a throw here goes the way the catapult faces and comes
  // down short of anything in the way, on open ground, or in water, which kills it).
  private stepTraps(): void {
    for (let id = 0; id < MAX_CREEPS; id++) {
      if (!this.cAlive[id]) continue;
      if (this.cAir[id] > 0) {
        const k = Math.min(1, DT / this.cAir[id]);
        this.cX[id] += (this.cAx[id] - this.cX[id]) * k; this.cY[id] += (this.cAy[id] - this.cY[id]) * k;
        if ((this.cAir[id] -= DT) <= 0) {
          this.cAir[id] = 0; this.cStun[id] = CAT_STUN;
          if (this.wet(this.cX[id], this.cY[id])) { this.kill(id, this.players[0] ?? null, true); continue; }
          this.hurt(id, this.cMax[id] * CAT_FALL, null);
          if (this.cHp[id] <= 0) this.kill(id, this.players[0] ?? null, true);
        }
        continue;
      }
      const b = this.cBait[id];
      if (!b) continue;
      const s = this.structs[b - 1];
      if (!s?.alive || (this.cBaitLeft[id] -= DT) <= 0) { this.cBait[id] = 0; continue; }
      const a = id * 2.399963, r = 0.9 * Math.sqrt((id * 0.618) % 1);
      const gx = s.x + 1.5 + Math.cos(a) * r, gy = s.y + 1.5 + Math.sin(a) * r;
      const dx = gx - this.cX[id], dy = gy - this.cY[id], d = Math.hypot(dx, dy);
      const step = Math.min(d, (CREEPS[this.cKind[id]].size >= 2 ? 3.5 : 8) * DT);
      if (d > 1e-3) { this.cX[id] += dx / d * step; this.cY[id] += dy / d * step; }
    }
    this.structs.forEach((s, si) => {
      if (!s.alive || (s.kind !== K_BAIT && s.kind !== K_CATAPULT)) return;
      const mx = s.x + 1.5, my = s.y + 1.5;
      if ((s.hold ?? 0) > 0) {
        s.hold! -= DT;
        if (s.hold! <= 0) { s.hold = 0; if (s.kind === K_BAIT) s.cd = BAIT_COOL; }
        return;
      }
      if (s.cd > 0) { s.cd -= DT; return; }
      const free = (id: number) => this.cAlive[id] && !this.cBait[id] && this.cAir[id] <= 0 && this.cSite[id] < 0;
      if (s.kind === K_BAIT) {
        const r = BAIT_REACH + 0.75 * (s.level - 1);
        const got: number[] = [];
        for (let id = 0; id < MAX_CREEPS; id++) {
          if (free(id) && CREEPS[this.cKind[id]].size < 3 && Math.hypot(this.cX[id] - mx, this.cY[id] - my) <= r) got.push(id);
        }
        if (got.length < BAIT_MIN) return;
        const hold = BAIT_HOLD + 0.5 * (s.level - 1);
        for (const id of got) { this.cBait[id] = si + 1; this.cBaitLeft[id] = hold; this.cSwing[id] = 0; }
        s.hold = hold;
        return;
      }
      let n = 0;
      for (let id = 0; id < MAX_CREEPS && n < CAT_MAX; id++) {
        if (!free(id) || CREEPS[this.cKind[id]].size >= 2) continue;
        if (this.cX[id] < s.x || this.cX[id] >= s.x + 3 || this.cY[id] < s.y || this.cY[id] >= s.y + 3) continue;
        const a = (s.facing ?? 0) * Math.PI / 4 + (this.rnd() * 2 - 1) * CAT_SPREAD, far = CAT_NEAR + this.rnd() * (CAT_FAR - CAT_NEAR);
        for (let d = far; d >= CAT_SHORT; d -= 0.5) {
          const lx = Math.floor(mx + Math.cos(a) * d) + 0.5, ly = Math.floor(my + Math.sin(a) * d) + 0.5;
          if (this.blocked(Math.floor(lx), Math.floor(ly)) && !this.wet(lx, ly)) continue;
          this.cAir[id] = CAT_AIR; this.cAx[id] = lx; this.cAy[id] = ly; this.cSwing[id] = 0;
          n++;
          break;
        }
      }
      if (n) { s.cd = Math.max(1, CAT_COOL - 0.4 * (s.level - 1)); s.hold = CAT_SNAP; }
    });
  }

  // A trap's bits of the structure's state byte, shifted down: 1 going off, then its charge.
  private trapState(s: DStruct): number {
    if (s.kind !== K_BAIT && s.kind !== K_CATAPULT) return 0;
    const busy = (s.hold ?? 0) > 0;
    if (busy && s.kind === K_BAIT) return 1;
    const cd = s.kind === K_BAIT ? BAIT_COOL : Math.max(1, CAT_COOL - 0.4 * (s.level - 1));
    const charge = s.cd <= 0 ? 15 : Math.min(14, Math.floor((1 - s.cd / cd) * 15));
    return (charge << 1) | (busy ? 1 : 0);
  }

  // --- turrets ---

  private stepStructs(): void {
    for (const s of this.structs) {
      if (!s.alive) continue;
      const d = STRUCTS[s.kind];
      if (!d.turret) continue;
      s.cd -= DT;
      if (s.cd > 0) continue;
      const cx = s.x + 0.5, cy = s.y + 0.5, st = turretStats(s.kind, s.lv);
      const range = st.range, dmg = st.dmg;
      const t = s.kind === 9 ? this.toughest(cx, cy, range) : this.nearest(cx, cy, range);
      if (t < 0) { s.cd = 0.1; continue; }
      s.cd += 1 / st.rate;
      if (s.kind === 7) { this.blast(cx, cy, range, 1, dmg, null); continue; }
      if (s.kind === 10) {
        // A salvo: a missile at the target and at the next few, landing at once.
        const ids = this.q, n = this.query(cx, cy, range, ids, 32);
        this.tracer(cx, cy, cx + Math.sign(this.cX[t] - cx), cy + Math.sign(this.cY[t] - cy), 16 + s.kind);
        for (let k = 0; k < st.salvo; k++) {
          const m = k === 0 || n === 0 ? t : ids[k % n];
          this.tracer(cx, cy, this.cX[m], this.cY[m], 5);
          this.blast(this.cX[m], this.cY[m], st.blast, 0, dmg, null);
        }
        continue;
      }
      this.tracer(cx, cy, this.cX[t], this.cY[t], 16 + s.kind);
      if (s.kind === 6) this.blast(this.cX[t], this.cY[t], st.blast, 0, dmg, null);
      else if (s.kind === 8) {
        let px = this.cX[t], py = this.cY[t], cur = t;
        this.bl.push(px, py, 0.8, 2);
        for (let c = 0, d = dmg; c <= st.chains; c++, d *= 0.85) {
          this.hurt(cur, d, null);
          cur = this.nearestExcept(px, py, st.hop, cur);
          if (cur < 0) break;
          this.tracer(px, py, this.cX[cur], this.cY[cur], 16 + 8);
          px = this.cX[cur]; py = this.cY[cur];
        }
      } else this.hurt(t, dmg, null);
    }
  }

  private toughest(x: number, y: number, r: number): number {
    const ids = this.q, n = this.query(x, y, r, ids, 400);
    let best = -1, most = 0;
    for (let i = 0; i < n; i++) if (this.cState[ids[i]] !== G_ASLEEP && this.cHp[ids[i]] > most) { most = this.cHp[ids[i]]; best = ids[i]; }
    return best;
  }

  private nearestExcept(x: number, y: number, r: number, not: number): number {
    const ids = this.q, n = this.query(x, y, r, ids, 32);
    for (let i = 0; i < n; i++) if (ids[i] !== not && this.rnd() < 0.7) return ids[i];
    return -1;
  }

  // --- abilities and lasting effects ---

  private cast(p: DPlayer, slot: number, x: number, y: number): void {
    if (p.hp <= 0) return;
    const lvl = p.abLevel[slot];
    if (lvl <= 0) { this.toast('ability not learned yet'); return; }
    if (slot === 0 && (p.ult < 1 || p.buffLeft > 0)) { this.toast(p.buffLeft > 0 ? 'still going' : `charging: ${Math.floor(p.ult * 100)}%`); return; }
    if (p.abCool[slot] > 0) { this.toast(`not ready: ${p.abCool[slot].toFixed(1)}s`); return; }
    const a = this.welcome.abilities[slot];
    const u = this.welcome.weapons[p.cur].ult;
    const range = slot === 0 ? u.range : a.range;
    let d = Math.hypot(x - p.x, y - p.y);
    if (range > 0 && d > range) { x = p.x + (x - p.x) / d * range; y = p.y + (y - p.y) / d * range; d = range; }
    const aim = p.aim;
    p.aim = Math.atan2(y - p.y, x - p.x);
    if (slot !== 0) p.abCool[slot] = a.cool[lvl - 1];
    if (slot === 1) this.effects.push({ kind: 1, x0: p.x, y0: p.y, x, y, r: ABILITY_RADIUS[1], left: 8, total: 8, owner: p.id, dmg: 120 });
    else if (slot === 2) {
      // Dash: a quick hop towards the point, stopping short of anything solid.
      const sx = p.x, sy = p.y, n = Math.ceil(d / 0.25);
      for (let i = 1; i <= n; i++) {
        const nx = sx + (x - sx) * (i / n), ny = sy + (y - sy) * (i / n), t = Math.floor(ny) * W + Math.floor(nx);
        if (this.tiles[t] >= Tile.Water || (this.occ[t] > 0 && this.solid(this.structs[this.occ[t] - 1].kind))) break;
        p.x = nx; p.y = ny;
      }
      p.moving = false; p.order = Order.Idle;
    }
    else if (slot === 3 && lvl >= CARPET.level) {
      const at = carpetLine(CARPET, range, p.x, p.y, aim, x, y, W, H);
      const gap = CARPET.length / (CARPET.blasts - 1);
      for (const [bx, by] of at) {
        // Its place on the line gives its time, those lost off the map counted.
        const k = Math.round(((bx - x) * Math.cos(p.aim) + (by - y) * Math.sin(p.aim) + CARPET.length / 2) / gap);
        this.effects.push({ kind: EffectKind.Carpet, x0: at[0][0], y0: at[0][1], x: bx, y: by, r: 6, left: 20 + 3 * k, total: 20 + 3 * k, owner: p.id, dmg: 850 });
      }
    }
    else if (slot === 3) this.effects.push({ kind: 3, x0: x, y0: y, x, y, r: ABILITY_RADIUS[3], left: 30, total: 30, owner: p.id, dmg: 400 });
    else {
      p.ult = 0;
      if (p.cur === 5) {
        // Cluster MIRV: the rocket to the point, then its bomblets round it.
        this.tracer(p.x, p.y, x, y, 5 + TRACER_ULT);
        for (let i = 0; i < 10; i++) {
          const a2 = this.rnd() * Math.PI * 2, r = 4.5 * Math.sqrt(this.rnd());
          this.blast(x + Math.cos(a2) * r, y + Math.sin(a2) * r, 3, 0, 140, p);
        }
      } else { p.buff = p.cur + 1; p.buffLeft = u.time; }
    }
  }
  // The radio mast found: the airstrike's last level, as the host sends it (internal/web
  // abilities).
  private findCarpet(): void {
    const a = this.welcome.abilities[3];
    this.welcome.abilities = this.welcome.abilities.map((o) => (o === a ? { ...a, radius: [7, 7, 7, 6], cool: [...a.cool, 75], costs: [...a.costs, 8000], carpet: CARPET } : o));
  }

  // The living near the mast find it, for everyone.
  private stepCarpet(): void {
    if (this.opt.carpet === 'run' && this.tick % (6 * DEMO_TICK_RATE) === DEMO_TICK_RATE / 2) {
      const me = this.players[0];
      me.abCool[3] = 0;
      this.cast(me, 3, me.x + 20, me.y + 4);
    }
    if (this.welcome.abilities[3].carpet || this.tick % DEMO_TICK_RATE) return;
    const m = this.sites.find((s) => s.kind === SiteKind.Mast);
    const p = m && this.players.find((o) => o.hp > 0 && Math.hypot(o.x - m.sx, o.y - m.sy) <= 12);
    if (!p) return;
    this.findCarpet();
    dispatch(this.h, JSON.stringify({ t: 'abilities', abilities: this.welcome.abilities }));
    this.notes.push({ level: 1, text: `${p.name} found the radio tower: carpet bombing can now be bought at the armory, after airstrike level 3` });
  }

  // Dead Eye's volley once the marking is done: one shot at every creep near enough.
  private deadEye(p: DPlayer): void {
    const ids = this.q, n = this.query(p.x, p.y, 18, ids, 400);
    for (let i = 0; i < n; i++) {
      const id = ids[i];
      if (!this.cAlive[id]) continue;
      this.tracer(p.x, p.y, this.cX[id], this.cY[id], TRACER_ULT);
      this.hurt(id, this.cKind[id] === 3 || this.cKind[id] === 5 || this.cKind[id] === 7 ? 200 : 9999, p);
    }
  }

  // A Huey with a supply crate, as the host sends one after every tenth wave: here out past the
  // east wall of the first player, on open ground.
  // of the first player, so it is in view.
  callDrop(): void {
    const me = this.players[0];
    const x = Math.floor(me.x + 20) + 0.5, y = Math.floor(me.y - 6) + 0.5;
    const dx = x - me.x, dy = y - me.y, d = Math.hypot(dx, dy) || 1;
    this.effects.push({ kind: EffectKind.Drop, x0: x + dx / d * 50, y0: y + dy / d * 50, x, y, r: 0, left: 140, total: 140, owner: -1, dmg: 0 });
    this.notes.push({ level: 1, text: 'supply drop inbound: a Huey is bringing a crate in' });
  }

  // A flare lit at x, y with left seconds to go.
  private light(x: number, y: number, left: number, owner: number): void {
    x = Math.round(x * 8) / 8; y = Math.round(y * 8) / 8;
    const fl = this.welcome.flare!;
    this.effects.push({ kind: EffectKind.Flare, x0: x, y0: y, x, y, r: fl.radius, left: left * 10, total: fl.time * 10, owner, dmg: 0 });
  }

  private stepCrates(): void {
    for (let i = 0; i < this.crates.length; i++) {
      const c = this.crates[i];
      const p = this.players.find((o) => o.hp > 0 && o.hurt <= 0 && Math.hypot(o.x - c.x, o.y - c.y) <= 1.8);
      if (!p) { c.open = 0; continue; }
      if ((c.open += DT) < 2.5) continue;
      for (const o of this.players) { o.gold += 400; o.medkits = 3; }
      this.notes.push({ level: 1, text: `${p.name} opened the supply crate: +400 gold and full medkits for everyone` });
      this.crates.splice(i--, 1);
    }
  }

  private stepEffects(): void {
    const keep: DEffect[] = [];
    for (const e of this.effects) {
      if (e.kind === EffectKind.Drop) {
        // The door gunner, from where the Huey is, once it is near.
        const tl = (e.total - e.left) / 10, k0 = Math.min(1, tl / (e.total / 10 - 3)), k = 1 - (1 - k0) * (1 - k0);
        const hx = e.x0 + (e.x - e.x0) * k, hy = e.y0 + (e.y - e.y0) * k;
        if (tl > 2 && this.tick % 2 === 0) {
          const t = this.nearest(hx, hy, 11);
          if (t >= 0) { this.tracer(hx, hy, this.cX[t], this.cY[t], TRACER_HELI); this.hurt(t, 60, null); }
        }
        if (this.tick % 2 === 0) e.left--;
        if (e.left > 0) keep.push(e);
        else { this.crates.push({ x: e.x, y: e.y, open: 0 }); this.blast(e.x, e.y, 1.5, 5, 0, null); }
        continue;
      }
      if (e.kind === EffectKind.Bile || e.kind === EffectKind.Acid) {
        if (this.tick % 2 === 0) e.left--;
        if (e.left > 0) { keep.push(e); continue; }
        if (e.kind === EffectKind.Bile) {
          keep.push({ kind: EffectKind.Acid, x0: e.x, y0: e.y, x: e.x, y: e.y, r: e.r, left: 60, total: 60, owner: -1, dmg: 0 });
          this.blast(e.x, e.y, e.r, BlastKind.Bile, 0, null);
        }
        continue;
      }
      // #demo&flare=3 holds its flare there.
      if (e.kind === EffectKind.Flare && e.owner < 0 && this.opt.flare) { keep.push(e); continue; }
      const by = this.players[e.owner] ?? null;
      if (e.kind === 2 && this.tick % 4 === 0) {
        const ids = this.q, n = this.query(e.x, e.y, e.r, ids, 500);
        for (let i = 0; i < n; i++) this.cBurn[ids[i]] = 2;
      }
      if (this.tick % 2 === 0) e.left--;
      if (e.left > 0) { keep.push(e); continue; }
      if (e.kind === 1) this.blast(e.x, e.y, e.r, 0, e.dmg, by);
      if (e.kind === EffectKind.Carpet) this.blast(e.x, e.y, e.r, 4, e.dmg, by);
      if (e.kind === 3) {
        for (let i = 0; i < 7; i++) {
          const a = this.rnd() * 6.28, r = Math.sqrt(this.rnd()) * e.r * 0.8;
          this.blast(e.x + Math.cos(a) * r, e.y + Math.sin(a) * r, 3, 4, e.dmg, by);
        }
      }
    }
    this.effects = keep;
  }

  // --- the evac ---

  // The helipad below the base's south wall, on cleared ground.
  private placePad(): void {
    if (this.opt.radio) { this.placeRadio(); return; }
    const ev = EVAC, x = Math.round(this.welcome.core.x), y = this.ring.y1 + 7;
    for (let ty = y - ev.half - 1; ty < y + ev.half + 1; ty++) for (let tx = x - ev.half - 1; tx < x + ev.half + 1; tx++) this.tiles[ty * W + tx] = Tile.Grass;
    this.welcome.lastWave = this.wave;
    this.welcome.evac = { pad: { x, y }, ...ev };
  }

  // A radio game's helipad is the military base's own; the evac is called from the mast. The
  // radio opens at the last wave's end, so the demo's wave is the one after it.
  private placeRadio(): void {
    const base = this.sites.find((s) => s.kind === SiteKind.Base), mast = this.sites.find((s) => s.kind === SiteKind.Mast)!;
    const [x, y] = base ? basePadAt(base) : [mast.sx + 8, mast.sy];
    this.welcome.lastWave = Math.max(1, this.wave - 1);
    this.welcome.evac = { mode: 'radio', mast: { x: mast.sx, y: mast.sy }, call: this.opt.deadline || RADIO_EVAC.call, pad: { x, y }, ...EVAC, inbound: RADIO_EVAC.inbound, wait: RADIO_EVAC.wait };
  }

  // The radio open (evacmode.go openRadio): the deadline running, the mast's set cooled.
  private openRadio(): void {
    const ev = this.welcome.evac!, m = ev.mast!, e = this.evac;
    const i = this.sites.findIndex((s) => s.kind === SiteKind.Mast && s.sx === m.x && s.sy === m.y);
    if (i >= 0) this.searched[i] = 0;
    e.stage = EvacStage.Radio; e.left = ev.call!; e.x = m.x; e.y = m.y; e.alt = 0; e.yaw = 0;
    this.notes.push({ level: 1, text: `the radio is open  ·  throw the radio mast's switch to call the evac Huey  ·  ${ev.call}s before the army gives up on you` });
  }

  // The deadline counted down; run out, the game is over with nobody out (evacmode.go stepRadio).
  // True once it has ended the game.
  private stepRadio(): boolean {
    const e = this.evac;
    if (e.stage !== EvacStage.Radio || this.phase === Phase.Over) return false;
    if ((e.left -= DT) > 0) return false;
    this.best = this.phase === Phase.Wave ? this.wave - 1 : this.wave;
    e.stage = EvacStage.Gone; e.left = 0; e.uncalled = true; this.phase = Phase.Over;
    this.notes.push({ level: 2, text: `nobody radioed in time and the army gave up on you  ·  you held out ${this.best} waves, and nobody got out` });
    return true;
  }

  // p throws the mast's switch while the radio is open: the Huey is called to the base's pad.
  private radioCall(p: DPlayer): void {
    this.callEvac(RADIO_INBOUND);
    const m = this.welcome.evac!.mast!;
    this.bl.push(m.x, m.y, 24, BlastKind.Mast);
    this.notes.push({ level: 1, text: `${p.name} radioed for the evac  ·  the Huey is on its way to the helipad at the military base  ·  it lands in ${RADIO_INBOUND}s` });
  }

  private callEvac(inbound = 22): void {
    const pad = this.welcome.evac!.pad, e = this.evac;
    this.phase = Phase.Evac;
    e.stage = EvacStage.Inbound; e.uncalled = false; e.left = inbound; e.fx = pad.x - 70; e.fy = pad.y + 40;
    e.x = e.fx; e.y = e.fy; e.alt = 1; e.yaw = Math.atan2(pad.y - e.fy, pad.x - e.fx);
    if (!this.opt.radio) this.notes.push({ level: 2, text: `wave ${this.wave} cleared · the evac Huey is on its way to the helipad · it lands in 22s` });
  }

  private stepEvac(): void {
    const e = this.evac, ev = this.welcome.evac!, pad = ev.pad;
    e.left = Math.max(0, e.left - DT);
    // As evac.go's stepEvac: in to the pad and slowing into the hover, eased down onto it; up
    // off it, turning for home once off its skids; away, faster and faster.
    if (e.stage === EvacStage.Inbound) {
      const k0 = Math.min(1, Math.max(0, (ev.flight - e.left) / (ev.flight - ev.settle))), k = 1 - (1 - k0) * (1 - k0);
      e.x = e.fx + (pad.x - e.fx) * k; e.y = e.fy + (pad.y - e.fy) * k;
      e.alt = smoothstep(e.left / ev.settle);
      if (e.left <= 0) {
        // A radio game waits this game's wait, cut to last once someone is aboard (stepBoard).
        e.stage = EvacStage.Landed; e.left = this.opt.radio ? ev.wait : 30; e.alt = 0;
        this.blast(pad.x, pad.y, 3, BlastKind.Landed, 0, null);
        this.notes.push({ level: 2, text: `GET TO THE CHOPPA! · the Huey is down on the pad: press E by it to get aboard · it leaves in ${Math.round(e.left)}s` });
      }
    } else if (e.stage === EvacStage.Landed) {
      const all = this.players.every((p) => p.aboard);
      if (all || e.left <= 0) { e.stage = EvacStage.Departing; e.left = ev.depart; this.notes.push({ level: 2, text: 'the Huey lifts off' }); }
    } else if (e.stage === EvacStage.Departing) {
      const s = ev.depart - e.left, home = Math.atan2(e.fy - pad.y, e.fx - pad.x);
      if (s < ev.climb) {
        e.alt = smoothstep(s / ev.climb);
        const inbound = Math.atan2(pad.y - e.fy, pad.x - e.fx);
        let d = home - inbound;
        d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
        e.yaw = inbound + d * smoothstep((s - EVAC_TURN_AT) / (ev.climb - EVAC_TURN_AT));
      } else {
        const k = (s - ev.climb) / (ev.depart - ev.climb);
        e.x = pad.x + (e.fx - pad.x) * k * k; e.y = pad.y + (e.fy - pad.y) * k * k;
        e.alt = 1; e.yaw = home;
      }
      if (e.left <= 0) {
        e.stage = EvacStage.Gone; this.phase = Phase.Over; this.best = this.wave;
        this.notes.push({ level: 2, text: 'the Huey is gone over the trees · the field report is in' });
      }
    }
  }

  // Walks a survivor on Order.Board up to the Huey; a second beside it and they are aboard.
  private stepBoard(p: DPlayer): void {
    const ev = this.welcome.evac!;
    if (this.evac.stage !== EvacStage.Landed) { p.order = Order.Idle; return; }
    if (!this.walk(p, ev.pad.x, ev.pad.y + 1.5, ev.reach - 0.5)) { p.boardT = 0; return; }
    p.boardT = (p.boardT ?? 0) + DT;
    p.channel = Math.min(1, p.boardT / ev.board);
    if (p.boardT >= ev.board) {
      p.aboard = true; p.order = Order.Idle; p.channel = 0;
      if (this.opt.radio) this.evac.left = Math.min(this.evac.left, ev.last);
      this.notes.push({ level: 1, text: `${p.name} is aboard` });
    }
  }

  // --- the wave cycle ---

  // The opening's fence, before wave 1 (internal/game World.Opening): a square about the
  // generator that survivors do not walk past. The page predicts its walk by it.
  private fenceAt: Fence = { x: 0, y: 0, r: 0 };
  private fence(): Fence | null {
    if (this.phase !== Phase.Build || this.wave !== 0 || !this.welcome.openingReach) return null;
    const f = this.fenceAt;
    f.x = this.welcome.core.x; f.y = this.welcome.core.y; f.r = this.welcome.openingReach;
    return f;
  }

  // Who the opening waits for, a bit a player: only with #demo&waiting; the demo's own
  // openings run on a clock.
  private waitingOn(): number {
    if (!this.opt.waiting || this.phase !== Phase.Build || this.wave !== 0 || this.phaseLeft <= 30) return 0;
    let m = 0;
    for (const p of this.players) if (!p.bot && !p.ready) m |= 1 << p.id;
    return m;
  }

  private stepPhase(): void {
    if (this.phase === Phase.Over) return;
    if (this.phase === Phase.Evac) { this.stepEvac(); return; }
    if (this.stepRadio()) return;
    if (this.phase === Phase.Build) {
      const humans = this.players.filter((p) => !p.bot);
      if (this.waitingOn()) return;
      if (humans.every((p) => p.ready) && this.phaseLeft > 30) this.phaseLeft = 30;
      if (this.tick % 2 === 0) this.phaseLeft--;
      if (this.phaseLeft <= 0) {
        this.wave++;
        this.phase = Phase.Wave;
        this.pending = this.target * 2;
        this.notes.push({ level: 2, text: `Wave ${this.wave} is coming` });
        for (let id = 0; id < this.target; id++) this.cRespawn[id] = 0.05 + this.rnd() * 6;
        for (const p of this.players) p.ready = p.bot;
      }
      return;
    }
    if (this.pending === 0) {
      let any = false;
      for (let id = 0; id < GUARD_ID0; id++) if (this.cAlive[id]) { any = true; break; }
      if (!any) {
        this.phase = Phase.Build; this.phaseLeft = 450;
        this.notes.push({ level: 1, text: `Wave ${this.wave} cleared` });
        for (const p of this.players) p.gold += 100 + this.wave * 20;
      }
    }
    if (this.structs[0].hp <= 1 && this.rnd() < 0.001) {
      this.phase = Phase.Over; this.best = this.wave - 1;
      this.notes.push({ level: 2, text: 'The generator was destroyed' });
    }
  }

  // Weather drifts from one kind to the next every so often, easing out and in.
  private stepWeather(): void {
    const fixed = this.opt.weather !== undefined && this.opt.weather >= 0;
    if (!fixed && (this.weatherT -= DT) <= 0) { this.weatherT = 30; this.nextWeather = (this.weather + 1) % WEATHERS.length; }
    if (this.nextWeather !== this.weather) {
      this.weatherAmt = Math.max(0, this.weatherAmt - DT / 3);
      if (this.weatherAmt <= 0) {
        this.weather = this.nextWeather;
        this.notes.push({ level: 0, text: `The weather turns: ${this.welcome.weathers[this.weather].name.toLowerCase()}` });
      }
    } else if (this.weather !== Weather.Clear) this.weatherAmt = Math.min(1, this.weatherAmt + DT / 3);
    const bolts = this.weather === Weather.Storm || this.weather === Weather.Thunder;
    if (!bolts || this.weatherAmt < 0.5 || (this.boltT -= DT) > 0) return;
    // Lightning finds a creep in the open near the action, else the ground.
    this.boltT = this.weather === Weather.Storm ? 1.2 + this.rnd() * 3 : 7 + this.rnd() * 8;
    const me = this.players[0], ids = this.q, n = this.query(me.x, me.y, 26, ids, 400);
    let x = me.x + (this.rnd() - 0.5) * 36, y = me.y + (this.rnd() - 0.5) * 24;
    if (n > 0) { const id = ids[Math.floor(this.rnd() * n)]; x = this.cX[id]; y = this.cY[id]; }
    this.blast(x, y, 2, BlastKind.Lightning, 150, null);
  }

  private step(): void {
    this.tr.length = 0; this.bl.length = 0; this.de.length = 0;
    if (this.paused < 0) { this.tick++; this.stepPhase(); }
    if (this.phase !== Phase.Over && this.paused < 0) {
      this.buildGrid();
      this.stepWeather();
      this.wakeGuards();
      this.stepTraps();
      this.moveCreeps();
      for (const p of this.players) this.stepPlayer(p);
      this.stepStructs();
      this.stepEffects();
      this.stepCrates();
      this.stepCarpet();
      if (this.opt.churn && this.tick % DEMO_TICK_RATE === 0) this.churn();
    }
    this.deliver(this.encode());
    if (this.seqDirty) {
      this.seqDirty = false;
      this.deliver(JSON.stringify({ t: 'ack', wire: this.appliedSeq, tick: this.tick, seq: this.appliedSeq }));
    }
    this.notes.length = 0; this.pings.length = 0;
    if (--this.statusTimer <= 0) {
      this.statusTimer = 40;
      const n = this.cAlive.reduce((a, b) => a + b, 0);
      dispatch(this.h, JSON.stringify({ t: 'status', text: `demo · 3/8 players · ${n} creeps` }));
    }
  }

  // #demo&churn: the last of the teammates by kills goes past the first.
  private churn(): void {
    const mates = this.players.filter((p) => p.bot);
    if (mates.length < 2) return;
    let lo = mates[0], hi = mates[0];
    for (const p of mates) { if (p.kills < lo.kills) lo = p; if (p.kills > hi.kills) hi = p; }
    lo.kills = hi.kills + 1 + Math.floor(this.rnd() * 5);
  }

  // The creeps holding the wave open, as the host counts them: to spawn, and alive but guards.
  private waveLeft(): number {
    if (this.phase !== Phase.Wave) return 0;
    let n = this.pending;
    for (let id = 0; id < GUARD_ID0; id++) n += this.cAlive[id];
    return n;
  }

  private encode(): ArrayBuffer {
    const w = this.wr;
    w.reset();
    w.u8(1); w.u32(this.tick); w.u8(this.phase); w.u16(this.wave); w.u16(Math.max(0, this.phaseLeft));
    w.u32(this.waveLeft()); w.u32(this.totalKills); w.u16(this.best);
    w.u8(this.weather); w.u8(Math.round(this.weatherAmt * 255)); w.u8(this.paused + 1); w.u8(0); w.u8(0); w.u8(0);
    w.u8(1); w.u16(0); w.u16(0); w.u8(0); // the generator at tier I, nothing paid in
    w.u8(this.waitingOn());
    let people = 0;
    for (const p of this.players) if (!p.bot) people |= 1 << p.id;
    w.u8(people);
    w.u16(Math.ceil(Math.max(0, this.fixAt - this.tick) / DEMO_TICK_RATE * 10)); // Rebuild all's wait, in tenths
    w.u16(Math.ceil(Math.max(0, this.coreFixAt - this.tick) / DEMO_TICK_RATE * 10)); // the generator's repair wait
    // The closest calls, once over: made-up ones.
    const close = this.phase === Phase.Over && this.wave > 2;
    w.u8(close ? 6 : 0); w.u16(close ? this.wave - 2 : 0); w.u8(1); w.u8(0); w.u8(close ? 8 : 0);
    w.u8(this.players.length);
    for (const p of this.players) {
      const alive = p.hp > 0 && !p.aboard;
      let f = PF_CONNECTED;
      if (alive) f |= PF_ALIVE;
      if (alive && p.shot > 0) f |= PF_FIRING;
      if (p.ready) f |= PF_READY;
      if (p.reloadLeft > 0) f |= PF_RELOADING;
      if (p.hurt > 0) f |= PF_HURT;
      if (alive && this.atArmory(p)) f |= PF_ARMORY;
      if (p.moving) f |= PF_MOVING;
      w.u8(p.id); w.u8(f); w.q8(p.x); w.q8(p.y);
      w.u16((((p.aim / (Math.PI * 2)) % 1 + 1) % 1) * 65536 % 65536);
      w.u16(Math.ceil(p.hp)); w.u16(p.maxHp); w.u8(p.cur); w.u16(p.ammo); w.u16(this.mag(p));
      w.u8(p.reloadLeft > 0 ? Math.min(255, (p.reloadLeft / WEAPON_BASE[p.cur].reload) * 255) : 0);
      w.u8(Math.ceil(Math.max(0, p.respawn)));
      w.u32(p.gold); w.u32(p.kills); w.u32(p.damage); w.u16(p.owned);
      w.bytes(p.levels); w.u32(p.evo); w.bytes(p.gear);
      const lone = p.order === Order.Loot && p.loneT > 0;
      w.u8(p.order | (lone ? 0x80 : 0));
      const kind = p.order === Order.Loot ? this.welcome.siteKinds[this.sites[p.site]?.kind] : undefined;
      w.u8(lone ? 1 : kind ? Math.min(255, (p.searchT / kind.search) * 255) : p.order === Order.Revive || p.order === Order.Pickup ? Math.min(255, p.channel * 255) : 0);
      let rev = 0;
      if (!alive) for (const o of this.players) if (o.order === Order.Revive && o.revTarget === p.id) rev = Math.max(rev, o.channel);
      w.u8(Math.min(255, rev * 255));
      w.u8(p.emoteLeft > 0 ? Emote.Taunt : Emote.None); w.u8(Math.ceil(p.emoteLeft * 10)); w.u16(Math.ceil(p.tauntCool * 10));
      w.u8(p.stamina * 255); w.u8((p.sprint && !p.winded && p.moving ? 1 : 0) | (p.winded ? 2 : 0) | (p.aboard ? 32 : 0)); w.u32(p.look);
      w.u8(p.buffLeft > 0 ? p.buff : 0); w.u8(Math.max(0, p.buffLeft * 10)); w.u8(Math.min(255, p.ult * 255));
      for (let a = 0; a < 4; a++) { w.u8(p.abLevel[a]); w.u16(p.abCool[a] * 10); }
      w.u8(p.medkits); w.u8(Math.ceil(p.heal * 10));
      w.u16(p.reloadLeft > 0 ? 1 << p.cur : 0);
      w.u8(0); w.u8(0); w.u16(0); // no legendary swings, art or its cooldown
      w.u8(0); // never slowed
      w.u8(p.taunts); w.u8(p.tauntLine); w.u16(p.tauntLines);
      w.u8(p.offerLeft > 0 ? p.offer[0] + 1 : 0); w.u8(p.offerLeft > 0 ? p.offer[1] + 1 : 0); w.u8(p.offerLeft > 0 ? 1 : 0); w.u8(Math.ceil(p.offerLeft * 10));
      w.u16(p.deeperLeft > 0 ? p.deeperSite + 1 : 0); w.u8(Math.ceil(p.deeperLeft * 10)); w.u8(p.deepening ? 1 : 0); w.u8(p.wounds);
      for (let k = 0; k < 5; k++) w.u16(p.st[k]);
      w.u32(p.st[5]); w.u32(0); w.u8(p.flares);
      w.str8(p.name);
    }
    w.u16(this.sites.length);
    for (let i = 0; i < this.sites.length; i++) w.u8((this.searched[i] ? 0x80 : 0) | Math.min(127, this.guardsLeft(i)));
    w.u8(this.crates.length);
    for (const c of this.crates) { w.q8(c.x); w.q8(c.y); w.u8(Math.min(255, c.open / 2.5 * 255)); }
    w.u8(this.guns.length);
    for (const g of this.guns) { w.u16(g.id); w.u8(g.kind); w.q8(g.x); w.q8(g.y); for (const l of g.lv) w.u8(l); w.u8(0); w.u8(g.by); }
    const e = this.evac;
    w.u8(e.stage);
    if (e.stage !== EvacStage.None) {
      w.u16(Math.ceil(e.left * 10)); w.q8(e.x); w.q8(e.y); w.u8(e.alt * 255);
      w.u16((((e.yaw / (Math.PI * 2)) % 1 + 1) % 1) * 65536 % 65536);
    }
    w.u16(this.structs.length);
    for (const s of this.structs) {
      w.u8(s.alive ? 1 : 0); w.u8(s.kind); w.u16(s.x); w.u16(s.y); w.u8(s.w); w.u8(s.h);
      w.u16(s.hp); w.u16(s.maxHp); w.u8(s.level); for (const l of s.lv) w.u8(l); w.i8(s.owner); w.u8((this.trapState(s) << 3) | (s.open ? 1 : 0)); w.u8(s.facing ?? 0);
    }
    let n = 0;
    for (let id = 0; id < MAX_CREEPS; id++) n += this.cAlive[id];
    w.u16(n);
    const core = this.structs[0], ccx = core.x + core.w / 2, ccy = core.y + core.h / 2;
    for (let id = 0; id < MAX_CREEPS; id++) {
      if (!this.cAlive[id]) continue;
      w.u16(id); w.q8(this.cX[id]); w.q8(this.cY[id]); w.u8(this.cKind[id]);
      w.u8(Math.max(1, Math.min(255, (this.cHp[id] / this.cMax[id]) * 255)));
      const guard = this.cSite[id] >= 0, st = this.cState[id];
      const hunting = guard ? st === G_HUNT : this.cHuntT[id] > 0;
      let fl = (this.cBurn[id] > 0 ? CF_BURNING : 0) | (this.cSlow[id] > 0 ? CF_SLOWED : 0);
      if (guard) fl |= CF_GUARD;
      if (guard && st === G_ASLEEP) fl |= CF_ASLEEP;
      if (hunting) fl |= CF_HUNTING;
      else if (!guard && (this.cFace[id] !== 255 || (Math.abs(this.cX[id] - ccx) < 18 && Math.abs(this.cY[id] - ccy) < 18))) fl |= CF_SIEGE;
      const sw = this.cSwing[id];
      if (sw === S_WINDUP) fl |= CF_WINDUP;
      else if (sw === S_STRIKE) fl |= CF_STRIKE;
      w.u8(fl); w.u8(hunting ? this.cHunt[id] : this.cFace[id]); w.u8((this.cBait[id] ? CX_HELD : 0) | (this.cAir[id] > 0 ? CX_AIR : 0));
    }
    const tr = this.tr;
    w.u16(tr.length / 5);
    for (let i = 0; i < tr.length; i += 5) { w.q8(tr[i]); w.q8(tr[i + 1]); w.q8(tr[i + 2]); w.q8(tr[i + 3]); w.u8(tr[i + 4]); }
    const bl = this.bl;
    w.u16(bl.length / 4);
    for (let i = 0; i < bl.length; i += 4) { w.q8(bl[i]); w.q8(bl[i + 1]); w.u8(Math.min(255, bl[i + 2] * 8)); w.u8(bl[i + 3]); }
    const de = this.de;
    w.u16(de.length / 3);
    for (let i = 0; i < de.length; i += 3) { w.q8(de[i]); w.q8(de[i + 1]); w.u8(de[i + 2]); }
    w.u16(this.effects.length);
    for (const e of this.effects) {
      w.u8(e.kind); w.q8(e.x0); w.q8(e.y0); w.q8(e.x); w.q8(e.y); w.u8(e.r * 8); w.u8(Math.min(255, e.left)); w.u8(Math.min(255, e.total));
    }
    w.u8(this.notes.length);
    for (const nt of this.notes) { w.u8(nt.level); w.str16(nt.text); }
    w.u8(this.pings.length);
    for (const g of this.pings) { w.u8(g.player); w.q8(g.x); w.q8(g.y); w.u8(g.kind); }
    return w.take();
  }

  // --- commands ---

  // The page's commands: numbered ones are acked behind the next frame, as the host does;
  // with lag they arrive half a round trip late.
  send(cmd: Command): boolean {
    if (this.lag > 0 && cmd.op !== 'leave') this.inbox.push({ at: performance.now() + this.lag / 2, cmd });
    else this.apply(cmd);
    return true;
  }

  private apply(cmd: Command): void {
    if (cmd.seq !== undefined) { this.appliedSeq = cmd.seq; this.seqDirty = true; }
    const p = this.players[0];
    const wd = this.welcome;
    switch (cmd.op) {
      case 'move': {
        if (!cmd.map) { p.order = Order.Move; p.tx = cmd.x; p.ty = cmd.y; break; }
        if (p.hp <= 0) break;
        const to = mapWalk(this.ground, this.reach, this.tiles, W, H, p.x, p.y, cmd.x, cmd.y, this.fence());
        if (typeof to === 'string') { this.toast(REFUSED[to]); break; }
        p.order = Order.Move; p.tx = to.x; p.ty = to.y;
        break;
      }
      case 'amove': p.order = Order.AMove; p.tx = cmd.x; p.ty = cmd.y; break;
      case 'attack': if (this.cAlive[cmd.id]) { p.order = Order.Attack; p.target = cmd.id; } break;
      case 'stop': p.order = Order.Idle; break;
      case 'steer':
        if (!cmd.on) { if (p.order === Order.Steer) p.order = Order.Idle; break; }
        if (p.hp <= 0) break;
        p.order = Order.Steer; p.steerTurns = steerTurns(cmd.x); p.steerLeft = Math.fround(0.4);
        break;
      case 'sprint': p.sprint = cmd.on; break;
      case 'medkit':
        if (p.hp <= 0) this.toast('you are down');
        else if (p.medkits <= 0) this.toast('no medkits; buy them at the armory');
        else if (p.heal > 0) this.toast('already patching up');
        else if (p.hp >= p.maxHp && !p.wounds) this.toast('you are not hurt');
        else { p.medkits--; p.heal = 3; }
        break;
      case 'buyMedkit':
        if (!this.atArmory(p)) this.toast('walk to the armory first');
        else if (p.medkits >= 3) this.toast('you carry 3 medkits already, as many as fit');
        else if (p.gold < 60) this.toast(`not enough gold: need 60, have ${p.gold}`);
        else { p.gold -= 60; p.medkits++; }
        break;
      case 'flare':
        if (p.hp <= 0) this.toast('you are down');
        else if (this.tick < p.flareT) this.toast('you dropped one just now');
        else if (p.flares <= 0) this.toast('no flares; buy them at the armory');
        else { p.flares--; p.flareT = this.tick + 12; this.light(p.x, p.y, this.welcome.flare!.time, p.id); }
        break;
      case 'buyFlare': {
        const { max, cost } = this.welcome.flare!;
        if (!this.atArmory(p)) this.toast('walk to the armory first');
        else if (p.flares >= max) this.toast(`you carry ${max} flares already, as many as fit`);
        else if (p.gold < cost) this.toast(`not enough gold: need ${cost}, have ${p.gold}`);
        else { p.gold -= cost; p.flares++; }
        break;
      }
      case 'hold': p.order = Order.Hold; break;
      case 'reload': if (p.ammo < this.mag(p) && p.reloadLeft <= 0) p.reloadLeft = WEAPON_BASE[p.cur].reload; break;
      case 'ability': this.cast(p, cmd.slot, cmd.x, cmd.y); break;
      case 'build': {
        const err = this.canBuild(p, cmd.kind, cmd.tx, cmd.ty);
        if (err) { this.toast(err); break; }
        p.order = Order.Build; p.buildKind = cmd.kind; p.buildFacing = cmd.facing ?? 0; p.tx = cmd.tx; p.ty = cmd.ty;
        break;
      }
      case 'repair': {
        const why = cmd.s === 0 ? this.coreRefusal() : null;
        if (why) { this.toast(why); break; }
        p.order = Order.Repair; p.repairId = cmd.s;
        break;
      }
      // The demo keeps no ghosts: it mends what stands, free, and then the team waits the
      // difficulty's FIX_WAIT seconds for the next, as on the host.
      case 'fixAll': {
        if (this.fixAt > this.tick) { this.toast(`rebuild all is ready in ${Math.ceil((this.fixAt - this.tick) / DEMO_TICK_RATE)}s`); break; }
        // The generator is left while it waits for its last hit to be old enough, as on the host.
        let n = 0, held = false;
        for (const st of this.structs) {
          if (!st.alive || st.hp >= st.maxHp) continue;
          if (st === this.structs[0] && this.coreRefusal()) { held = true; continue; }
          st.hp = st.maxHp; n++;
        }
        if (!n) { this.toast(held ? this.coreRefusal()! : 'nothing to rebuild or repair'); break; }
        this.fixAt = this.tick + (FIX_WAIT[this.welcome.difficulty.id] ?? 60) * DEMO_TICK_RATE;
        this.toast(`repaired ${n}`);
        if (held) this.toast('the generator is under attack: not repaired');
        break;
      }
      case 'loot':
        if (!this.sites[cmd.site] || !lootable(this.sites[cmd.site].kind)) break;
        if (this.fence()) { this.toast('nothing is searched before wave 1: exploring and looting open once everyone is ready'); break; }
        if (this.searched[cmd.site]) { this.toast('already searched'); break; }
        if (this.guardsLeft(cmd.site) > 0) { this.toast(`guarded: kill its ${this.guardsLeft(cmd.site)} guards first`); break; }
        this.lootOrder(p, cmd.site);
        break;
      case 'upgradeStruct': {
        const s = this.structs[cmd.s];
        if (!s || !s.alive || !STRUCTS[s.kind].upgradable) { this.toast('cannot upgrade that'); break; }
        const turret = STRUCTS[s.kind].turret, tr = cmd.track & 3;
        if (turret ? s.lv[tr] >= wd.maxLevel : s.level >= wd.maxStructLevel) { this.toast('already at max level'); break; }
        const c = STRUCTS[s.kind].upgrade[turret ? s.lv[tr] : s.level];
        if (p.gold < c) { this.toast(`not enough gold: need ${c}, have ${p.gold}`); break; }
        p.gold -= c; s.level++; if (turret) s.lv[tr]++;
        s.maxHp = Math.round(STRUCTS[s.kind].hp * (1 + (turret ? 0.06 : 0.6) * (s.level - 1))); s.hp = s.maxHp;
        break;
      }
      case 'pickWeapon': {
        const i = p.offer.indexOf(cmd.w);
        if (p.offerLeft <= 0) { this.toast('no weapons to choose between'); break; }
        if (i < 0) { this.toast('that weapon is not one of the two'); break; }
        this.takeOffer(p, i);
        break;
      }
      case 'deeper': {
        const s = this.sites[cmd.site];
        if (!s || p.deeperLeft <= 0 || p.deeperSite !== cmd.site) { this.toast('search deeper right after a search, at the place you searched'); break; }
        p.deeperSite = -1; p.deeperLeft = 0;
        p.order = Order.Loot; p.site = cmd.site; p.searchT = 0; p.deepening = true; p.deeperNoise = 0;
        break;
      }
      case 'pickBlade':
        if (!(p.owned & OWNED_PICKING) || !wd.startBlades?.includes(cmd.w)) break;
        p.owned = 1 << cmd.w; p.cur = cmd.w; p.ammo = WEAPON_BASE[cmd.w].mag;
        this.notes.push({ level: 0, text: `${p.name} took up the ${wd.weapons[cmd.w].name}` });
        break;
      case 'sell': {
        const s = this.structs[cmd.s];
        if (!s || !s.alive || s.kind <= 2) { this.toast('cannot sell that'); break; }
        p.gold += Math.floor(STRUCTS[s.kind].price / 2); s.alive = false; this.rebuildFlow();
        break;
      }
      case 'buyWeapon': {
        if (!this.atArmory(p)) { this.toast('walk to the armory first'); break; }
        const w = wd.weapons[cmd.w];
        if (!w || p.owned & (1 << cmd.w)) break;
        if (p.gold < w.price) { this.toast(`not enough gold: need ${w.price}, have ${p.gold}`); break; }
        p.gold -= w.price; p.owned |= 1 << cmd.w;
        this.notes.push({ level: 0, text: `${p.name} bought the ${w.name}` });
        break;
      }
      case 'upgrade': {
        if (!this.atArmory(p)) { this.toast('walk to the armory first'); break; }
        const l = p.levels[cmd.w * 4 + cmd.track];
        if (l >= wd.maxLevel) break;
        const c = wd.weapons[cmd.w].costs[cmd.track][l];
        if (p.gold < c) { this.toast(`not enough gold: need ${c}, have ${p.gold}`); break; }
        p.gold -= c; p.levels[cmd.w * 4 + cmd.track]++;
        break;
      }
      case 'gear': {
        if (!this.atArmory(p)) { this.toast('walk to the armory first'); break; }
        const l = p.gear[cmd.g];
        if (l >= wd.maxLevel) break;
        const c = wd.gear[cmd.g].costs[l];
        if (p.gold < c) { this.toast(`not enough gold: need ${c}, have ${p.gold}`); break; }
        p.gold -= c; p.gear[cmd.g]++;
        if (cmd.g === 0) { p.maxHp += 25; p.hp += 25; }
        break;
      }
      case 'buyAbility': {
        if (!this.atArmory(p)) { this.toast('walk to the armory first'); break; }
        const l = p.abLevel[cmd.slot];
        if (cmd.slot === 3 && l === CARPET.level - 1 && !wd.abilities[3].carpet) { this.toast('???: something out in the wilds unlocks it'); break; }
        if (cmd.slot === 0 || l >= wd.abilities[cmd.slot].costs.length) break;
        const c = wd.abilities[cmd.slot].costs[l];
        if (p.gold < c) { this.toast(`not enough gold: need ${c}, have ${p.gold}`); break; }
        p.gold -= c; p.abLevel[cmd.slot]++;
        break;
      }
      case 'select':
        if (p.owned & (1 << cmd.w) && p.cur !== cmd.w) { p.cur = cmd.w; p.ammo = this.mag(p); p.reloadLeft = 0; }
        break;
      case 'drop': {
        const k = cmd.w;
        if (p.hp <= 0 || !(p.owned & (1 << k))) { this.toast('you do not carry that weapon'); break; }
        const rest = p.owned & ~(1 << k);
        if (!rest) { this.toast(`the ${wd.weapons[k].name} is the only weapon you have`); break; }
        if (this.guns.length >= 32) { this.toast('too many weapons lying about already; pick some up first'); break; }
        const lv = Array.from(p.levels.subarray(k * 4, k * 4 + 4));
        const ax = p.x + Math.cos(p.aim) * 0.9, ay = p.y + Math.sin(p.aim) * 0.9;
        const open = !this.blocked(Math.floor(ax), Math.floor(ay));
        this.guns.push({ id: ++this.gunSerial, kind: k, x: open ? ax : p.x, y: open ? ay : p.y, lv, by: p.id });
        p.owned = rest; p.levels.fill(0, k * 4, k * 4 + 4);
        if (p.cur === k) {
          let best = -1;
          for (let o = 0; o < WEAPON_SLOTS; o++) if (rest & (1 << o) && (best < 0 || wd.weapons[o].price > wd.weapons[best].price)) best = o;
          p.cur = best; p.ammo = this.mag(p); p.reloadLeft = 0;
        }
        const ups = lv.map((l, t) => (l ? `${wd.tracks[t]} ${l}` : '')).filter(Boolean).join(', ');
        this.notes.push({ level: 0, text: `${p.name} dropped a ${wd.weapons[k].name}${ups ? ` (${ups})` : ''}` });
        break;
      }
      case 'board':
        if (this.evac.stage === EvacStage.Landed && p.hp > 0 && !p.aboard) { p.order = Order.Board; p.boardT = 0; }
        break;
      case 'pickup': {
        const g = this.guns.find((k) => k.id === cmd.id);
        if (!g) { this.toast('that weapon is gone'); break; }
        if (p.owned & (1 << g.kind)) { this.toast(`you already carry a ${wd.weapons[g.kind].name}`); break; }
        p.order = Order.Pickup; p.gunId = g.id; p.channel = 0;
        break;
      }
      case 'give': {
        const o = this.players[cmd.p], g = Math.floor(cmd.gold);
        if (!o || o === p) { this.toast('no one to give gold to'); break; }
        if (!(g > 0) || p.gold < g) { this.toast(`not enough gold: have ${p.gold}`); break; }
        p.gold -= g; o.gold += g;
        this.notes.push({ level: 4, text: `${p.name} gave ${o.name} ${g} gold` });
        break;
      }
      case 'ready': p.ready = cmd.on; break;
      case 'taunt': this.taunt(p, cmd.line); break;
      case 'revive': {
        const o = this.players[cmd.p];
        if (!o || o === p || o.hp > 0) { this.toast('nobody to revive there'); break; }
        if (p.order === Order.Revive && p.revTarget === o.id) break; // already at it: carry on
        p.order = Order.Revive; p.revTarget = o.id; p.channel = 0;
        break;
      }
      case 'chat': this.notes.push({ level: 3, text: `${p.name}: ${cmd.text}` }); break;
      case 'ping': this.pings.push({ player: p.id, x: cmd.x, y: cmd.y, kind: Math.min(3, Math.max(0, cmd.kind | 0)) }); break;
      case 'difficulty': {
        const names = this.welcome.difficulties, id = cmd.kind;
        if (id < 0 || id >= names.length || id === this.welcome.difficulty.id) break;
        this.welcome.difficulty = { id, name: names[id] };
        dispatch(this.h, JSON.stringify({ t: 'difficulty', difficulty: this.welcome.difficulty, dark: this.welcome.dark ?? 0, cone: this.welcome.cone ?? 0 }));
        this.notes.push({ level: 0, text: `${p.name} set the difficulty to ${names[id]}` });
        break;
      }
      case 'extendWaves': {
        const last = this.welcome.lastWave ?? 0;
        if (!last || this.evac.stage !== EvacStage.None) { this.toast(!last ? 'the game is already endless' : this.evac.stage === EvacStage.Radio ? 'too late: the radio is open' : 'too late: the evac Huey is already called'); break; }
        this.welcome.lastWave = nextLastWave(last);
        dispatch(this.h, JSON.stringify({ t: 'lastWave', lastWave: this.welcome.lastWave }));
        this.notes.push({ level: 1, text: this.welcome.lastWave ? `${p.name} extended the night  ·  the evac Huey now comes after wave ${this.welcome.lastWave}` : `${p.name} called off the evac  ·  the night goes on, with no last wave` });
        break;
      }
      case 'pause':
        this.paused = this.paused >= 0 ? -1 : p.id;
        this.notes.push({ level: 0, text: `${p.name} ${this.paused >= 0 ? 'paused' : 'resumed'} the game` });
        break;
      case 'restart':
        if (this.phase === Phase.Over) { this.opt.phase = 'build'; this.reset(); dispatch(this.h, JSON.stringify(this.welcome)); const t = new Uint8Array(1 + W * H); t[0] = 2; t.set(this.tiles, 1); dispatch(this.h, t.buffer); }
        else this.toast('restart only once the game is over');
        break;
      case 'leave':
        dispatch(this.h, JSON.stringify({ t: 'end', reason: 'you left the demo' }));
        this.close();
        break;
    }
  }

  close(): void { clearInterval(this.timer); this.timer = 0; }
}

// The ground found before the demo began, a disc "x,y,r" in tiles, as the welcome's bitset.
function foundDisc(spec: string, w: number, h: number): string | undefined {
  const [cx, cy, r] = spec.split(',').map(Number);
  if (![cx, cy, r].every(Number.isFinite)) return undefined;
  const bits = new Uint8Array((w * h + 7) >> 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r) bits[(y * w + x) >> 3] |= 1 << ((y * w + x) & 7);
  }
  let s = '';
  for (const b of bits) s += String.fromCharCode(b);
  return btoa(s);
}
