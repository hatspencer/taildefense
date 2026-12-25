// Wire types and the binary frame decoder for web/PROTOCOL.md. Frames are decoded into
// preallocated typed arrays: nothing per creep is allocated while the game runs.
import { DEFAULT_TAUNT_LINES } from './sound/taunt';

// Weapon kinds there are, and the crowbar's: brutal's starting weapon, on the 0 key. The
// legendary blades, found and never sold, come after it: the katana on 8, the greatsword on 9.
export const WEAPON_SLOTS = 9, SMG = 2, RIFLE = 3, CROWBAR = 6, KATANA = 7, GREAT = 8;
export const legendary = (k: number): boolean => k === KATANA || k === GREAT;
// The weapons with an art on F in place of the dash: the legendaries and the crowbar. Every
// weapon evolves (weapons[k].evolve); only these have an art.
export const hasArt = (k: number): boolean => k === CROWBAR || legendary(k);
// The key that takes weapon k in hand.
export const weaponKey = (k: number): string => k === CROWBAR ? '0' : k === KATANA ? '8' : k === GREAT ? '9' : String(k + 2);
// How far a survivor sees, the host's rule (sight.ts).
export { DAY_SIGHT, FLASH_CONE, HUEY_LIGHT, RIFLE_SIGHT } from './sight';

export const MAX_CREEPS = 16384;

// Structure kinds, as a frame's sKind and a Welcome's structs index them.
export const K_CORE = 1, K_ARMORY = 2, K_WALL = 3, K_GATE = 4, K_GUN = 5, K_CANNON = 6, K_FROST = 7, K_TESLA = 8, K_SNIPER = 9, K_MISSILE = 10,
  K_BAIT = 11, K_CATAPULT = 12, K_PYLON = 13;
// Walls and gates are placed in runs: a click places one and the next is already in hand.
export const stickyKind = (k: number): boolean => k === K_WALL || k === K_GATE;
export const MAX_PLAYERS = 8;

// How many survivors it takes to open a shrine's altar in a team (internal/game/altar.go
// AltarHands); one survivor connected opens it alone.
export const ALTAR_HANDS = 2;
export const enum Tile { Grass = 0, Dirt = 1, Floor = 2, Sand = 3, Water = 4, Tree = 5, Rock = 6 }
// Evac: the last wave is over and the Huey is coming for the survivors at the helipad.
export const enum Phase { Build = 0, Wave = 1, Over = 2, Evac = 3 }
// Where the evac Huey is: on its way in, down on the pad, lifting off, or gone off the map.
// Radio: a radio game's last wave is cleared and the radio is open, the Huey not yet called
// (evacLeft is the call deadline, evacX, evacY the mast); last, so the rest keep their numbers.
export const enum EvacStage { None = 0, Inbound, Landed, Departing, Gone, Radio }

// radioEvac reports whether a game's evac is called on the radio from the mast.
export function radioEvac(wd: { evac?: { mode?: string; mast?: unknown } } | null | undefined): boolean {
  return wd?.evac?.mode === 'radio' && !!wd.evac.mast;
}

// evacUncalled reports whether a game ended with nobody on the radio: a radio game's call
// deadline ran out. The frame then says gone with the mast still at evacX, evacY; a Huey that
// came and went is off the map.
export function evacUncalled(wd: { evac?: { mode?: string; mast?: { x: number; y: number } } } | null | undefined, f: { evac: number; evacX: number; evacY: number }): boolean {
  const m = wd?.evac?.mast;
  return f.evac === EvacStage.Gone && radioEvac(wd) && !!m && Math.abs(f.evacX - m.x) < 0.5 && Math.abs(f.evacY - m.y) < 0.5;
}

// opening reports whether a frame is before wave 1 (internal/game World.Opening): survivors are
// held at the base, inside welcome.openingReach of core, and nothing is searched.
export function opening(f: { phase: number; wave: number }): boolean { return f.phase === Phase.Build && f.wave === 0; }

export const PF_CONNECTED = 1, PF_ALIVE = 2, PF_FIRING = 4, PF_READY = 8, PF_RELOADING = 16,
  PF_HURT = 32, PF_ARMORY = 64, PF_MOVING = 128;
export const CF_BURNING = 1, CF_SLOWED = 2, CF_GUARD = 4, CF_HUNTING = 8, CF_SIEGE = 16, CF_ASLEEP = 32, CF_WINDUP = 64, CF_STRIKE = 128;
// A creep's second flags byte, cFx: frenzied, then its wave's affixes it carries, then a
// greatsword's Sunder on it (a stack or more).
export const CX_FRENZY = 1, CX_ARMOURED = 2, CX_HASTY = 4, CX_SAPPER = 8, CX_SPLITTER = 16, CX_SUNDER = 32,
  // Held in a bait pit's knot; in the air, thrown by a catapult pit.
  CX_HELD = 64, CX_AIR = 128;
// A wave's affixes, as the welcome's affixes names them.
export const AX_ARMOURED = 1, AX_HASTY = 2, AX_SAPPERS = 4, AX_SPLITTERS = 8;
export const COMPASS = ['east', 'southeast', 'south', 'southwest', 'west', 'northwest', 'north', 'northeast'];

export const enum Order { Idle = 0, Move, AMove, Attack, Hold, Build, Repair, Loot, Revive, Steer, Pickup, Board, Gate }
export const enum BlastKind { Explosion = 0, Frost, Tesla, Concussion, Airstrike, Loot, Ambush, Taunt, Lightning, Revived, GuardsWake, Bell, Bile, Landed, Flame, Overload, Napalm, Bleed, Skyfall, Crit,
  // Worldsplitter's cracked ground erupting (a burst on it), and Worldbreaker detonating it.
  Erupt, Breaker,
  // A Tank Buster rocket's burst, and a creep dying under a Hellfire minigun's burn flaring up.
  Buster, Hell,
  // The radio mast's switch thrown (internal/game/radio.go): the set's squawk, a ring of static.
  Mast,
  // The deck's later big places (internal/game/bigsites.go): the crane's hulk landing (r how far
  // it crushes), the sawmill's logs let go (at the pile, r the lane's length along its yaw), the
  // fair's generator thrown on or its lit midway drawing the dead (r how far it is heard).
  Hulk, Logs, Fair,
  // A creep going into water, thrown by a catapult (internal/game/traps.go; r its radius): it
  // comes in place of its death, so it leaves no body and no blood.
  Splash }
export const enum Weather { Clear = 0, Fog, Rain, Storm, Snow, Drizzle, Thunder, HeavySnow }
// How much each weather counts as rain (internal/game/weather.go wetness).
export const WET = [0, 0, 1, 1, 0, 0.3, 0.5, 0];
// How far survivors see in this weather: fog drastically less, rain somewhat (weather.go sightMul).
export function sightMul(weather: number, amt: number): number {
  return 1 - 0.6 * (weather === Weather.Fog ? amt : 0) - 0.3 * (WET[weather] ?? 0) * amt;
}
export const enum Emote { None = 0, Taunt }
// What a ping means: picked from what is under the cursor when it is placed.
export const enum PingKind { Here = 0, Danger, Loot, Defend }
// Station: the gas station's shop. Pump: one of its fuel pumps, not loot; searched means blown up.
// Plane: the crashed plane, searched from beside its hull. Tank: one of its engines, like a pump.
// Church: rung, not searched, from inside at the foot of its tower; searched means the bell still swings.
// Shrine: an older faith's ruined court far out in the wilds, a legendary blade on its altar.
// Checkpoint: the army's roadblock, searched in its command tent (x, y, w, h the tent).
// Cemetery: a railed graveyard, its crypt robbed; the dead climb out. Camp: a quarantine camp
// in wire, its hospital tent searched. The three lie the way yaw says (scene/places.ts).
// APC: an armoured personnel carrier, searched like a wreck. BattleTank: a burnt-out tank,
// scenery. Heli: a crashed army helicopter, searched from beside its fuselage. Windmill: an old
// stone windmill, scenery, its round tower solid; yaw is the way its sails face. All four are
// solid to survivors and lie at yaw (internal/game/scenery.go).
// The expanse's sites (internal/game/loot.go), each solid as a box of half length x half width
// in tiles along its yaw unless said otherwise (predict.ts HALF):
// Base: the military base, a landmark laid by the plan, searched in its armoury (scene/base.ts);
// not solid itself, its walls are. Wagon: a derailed freight wagon, searched (1.6 x 0.5), in one
// of five looks by where it stands; Loco: its locomotive, scenery (1.75 x 0.55); the track runs
// along the welcome's rail plan (scene/rail.ts, railplan.ts). Bunker: the radio station's
// bunker, searched (1.2 x 0.9). Mast: its radio mast, round (r 0.7), not searched but switched
// on, like the church's bell: searched means on, its beacons blinking (scene/radio.ts). Barn,
// searched (2.2 x 1.5), Silo, scenery, round (r 0.8), and Tractor, scenery (0.85 x 0.5): the
// farmstead (scene/farm.ts). Cabin: a hunter's cabin, searched (1.4 x 1.1); Lookout: a fire
// lookout, scenery (0.7 x 0.7); Digger: the quarry's excavator, scenery (1.3 x 0.6)
// (scene/wilds.ts). Pylon (0.8 x 0.8) and Substation (1.6 x 1.2): the power line, scenery, its
// wires strung from each pylon to the next (scene/radio.ts).
// The deck's small places (internal/game/smallsites.go), each one tile, solid as a box like the
// expanse's (scene/smallplaces.ts): Boathouse (1.5 x 1.1), searched, its front on a lake's
// shore and yaw straight out over the water, where its jetty runs. SurvivorCamp: the supply
// tent (1.3 x 1.0), searched; its barricades, tents, fire and pickup are dressing within 6 tiles
// of it, ground kept clear. WaterTower (1.0 x 1.0), scenery; PumpHut (0.7 x 0.6), searched, 1
// to 2 tiles from its tower's box, yaw away from the tower.
export const enum SiteKind {
  House = 0, Car, Crate, Outpost, Pickup, Police, Ambulance, Bus, Army, Station, Pump, Fire, Armored, Camper, Moto, Plane, Tank, Church, Shrine, Checkpoint, Cemetery, Camp, APC, BattleTank, Heli, Windmill,
  Base, Wagon, Loco, Bunker, Mast, Barn, Silo, Tractor, Cabin, Lookout, Digger, Pylon, Substation,
  Boathouse, SurvivorCamp, WaterTower, PumpHut,
  Scrapyard, Crane, CarStack, YardOffice, Fairground, FerrisWheel, Carousel, Booth, FairGen, Sawmill, MillShed, ToolShed, LogPile,
}
// The deck's later big places (internal/game/bigsites.go, scene/bigplaces.ts). Scrapyard,
// Fairground and Sawmill are yards: x, y, w, h the ground the page fences, sx, sy its middle,
// yaw the way its gate faces; not solid, never searched. The rest stand in their yard, each
// one tile, solid as a box: Crane (1.2 x 1.2, scenery; its hulk hangs 3 tiles out along yaw,
// searched means dropped), CarStack (1.6 x 0.9) and YardOffice (1.4 x 1.0), searched;
// FerrisWheel (2.4 x 0.8) and Carousel (1.6 x 1.6), scenery; Booth (1.0 x 0.7), searched;
// FairGen (0.6 x 0.5), a switch: searched means running, the midway lit; MillShed (2.0 x 1.2)
// and ToolShed (0.8 x 0.7), searched; LogPile (1.6 x 0.8), scenery: searched means let go, the
// logs spread down its lane, LOG_LANE long and 1.6 wide from its front along yaw.
export const LOG_LANE = 8;
// A big place's yard, whose parts are the sites standing in its x, y, w, h.
export function yard(k: number): boolean { return k === SiteKind.Scrapyard || k === SiteKind.Fairground || k === SiteKind.Sawmill; }
// The ground round a survivors' camp's tent the page dresses, tiles (smallsites.go campRing).
export const CAMP_RING = 6;
// A building searched from inside, rather than a thing in the open.
export function walled(k: number): boolean { return k === SiteKind.House || k === SiteKind.Outpost || k === SiteKind.Station || k === SiteKind.Church || k === SiteKind.Shrine || k >= SiteKind.Checkpoint && k <= SiteKind.Camp || k === SiteKind.Base; }
// Which prop a site shows (scene/loot.ts PROPS): an outpost's stash looks like a house's; the
// base's is its armoury's insides (the rest of it is laid from the plan, places.ts); a wagon's
// slot is its first look, loot.ts picks the others.
const PROP = [0, 1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24,
  37, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 38, 39, 40, 41,
  42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54];
// The prop slots the site kinds take; a wagon's other looks come after them.
export const PROP_SLOTS = Math.max(...PROP) + 1;
export function propKind(k: number): number { return PROP[k] ?? -1; }
// A vehicle on the road: a car, pickup, cruiser, ambulance, bus, army truck, fire engine, cash
// van, camper or motorbike.
export function wreck(k: number): boolean {
  return k === SiteKind.Car || (k >= SiteKind.Pickup && k <= SiteKind.Army) || (k >= SiteKind.Fire && k <= SiteKind.Moto);
}
// Scenery: a battle tank, a windmill, the locomotive, a silo, a tractor, the lookout, the
// digger, a pylon, the substation or a water tower, there to be looked at and walked round,
// never searched, guarded or picked (game.SiteKind.Scenery).
export function scenery(k: number): boolean {
  return k === SiteKind.BattleTank || k === SiteKind.Windmill || k === SiteKind.Loco || k === SiteKind.Silo || k === SiteKind.Tractor ||
    k === SiteKind.Lookout || k === SiteKind.Digger || k === SiteKind.Pylon || k === SiteKind.Substation || k === SiteKind.WaterTower ||
    k === SiteKind.Crane || k === SiteKind.FerrisWheel || k === SiteKind.Carousel || k === SiteKind.LogPile;
}
// Whether a site can be searched: a fuel pump or a plane's engine is only there to be shot.
export function lootable(k: number): boolean { return k !== SiteKind.Pump && k !== SiteKind.Tank && !scenery(k) && !yard(k); }
// What a survivor walks round (wreck.go solidSite): a wreck, the plane, the army's wrecks out
// in the wilds, the windmills, every one of the expanse's sites but the base, and the deck's
// small places.
export function solid(k: number): boolean { return wreck(k) || k === SiteKind.Plane || k >= SiteKind.APC && k <= SiteKind.Windmill || k >= SiteKind.Wagon && k <= SiteKind.LogPile && !yard(k); }
// Drop: a Huey flying in from (x0, y0); its crate lands on (x, y) when left runs out.
// Slam: a warlord's fists coming down on everything within r of (x, y) when left runs out.
// Bile: a broodmother's sac, rearing back from (x0, y0) for LOB_WINDUP seconds, then in the
// air; it bursts within r of (x, y) when left runs out. Acid: the pool it leaves. Spit: a
// spitter's glob flying from (x0, y0) to where its mark stood, (x, y), splashing within r there.
// Fissure: Worldsplitter's cracked ground, r round (x, y) ((x0, y0) the same), erupting every
// FISSURE_EVERY seconds until left runs out.
export const enum EffectKind { Grenade = 1, Napalm = 2, AirTarget = 3, Drop = 4, Slam = 5, Bile = 6, Acid = 7, Spit = 8, Fissure = 9, Flare = 10, Carpet = 11 }
export const FISSURE_EVERY = 0.5;
export const LOB_WINDUP = 0.7;
// Seconds a survivor a mauler or a goliath threw is in the air (internal/game/grab.go).
export const THROW_FLIGHT = 0.7;
// The bits of a survivor's owned weapons that are a second pistol, found, in the other hand,
// a second SMG and a second katana; a survivor of a blades game yet to pick their blade; a
// greatsword tempered with a second one, and one with Worldbreaker (DualBit, DualSMGBit,
// DualKatanaBit, PickBit, TemperedBit and BreakerBit in internal/game/defs.go).
export const OWNED_DUAL = 1 << 15, OWNED_DUAL_KATANA = 1 << 14, OWNED_PICKING = 1 << 13,
  OWNED_TEMPERED = 1 << 12, OWNED_BREAKER = 1 << 11, OWNED_DUAL_SMG = 1 << 10;
// The bits of the owned word that are weapons carried.
export const OWNED_WEAPONS = (1 << WEAPON_SLOTS) - 1;
// Whether a survivor who owns these weapons has a hand free for one of kind k: one they do not
// carry, a pistol, an SMG or a katana to pair with theirs, or a greatsword to temper theirs with.
export function canTake(owned: number, k: number): boolean {
  return !(owned & (1 << k)) || (k === 0 && !(owned & OWNED_DUAL)) || (k === SMG && !(owned & OWNED_DUAL_SMG)) ||
    (k === KATANA && !(owned & OWNED_DUAL_KATANA)) ||
    (k === GREAT && !(owned & OWNED_TEMPERED));
}
// Whether a survivor's greatsword is tempered with a second one: it counts as a pair does.
export const tempered = (owned: number): boolean => (owned & OWNED_TEMPERED) !== 0;
// Whether the weapon of kind k a survivor holds is a pair.
export function dualIn(owned: number, k: number): boolean {
  return (k === 0 && (owned & OWNED_DUAL) !== 0) || (k === SMG && (owned & OWNED_DUAL_SMG) !== 0) ||
    (k === KATANA && (owned & OWNED_DUAL_KATANA) !== 0);
}
// How far a survivor has taken legendary blade k, as td's WeaponState.Mastery (legend.go):
// its track levels, 5 for an evolution and 5 more for a second katana or a tempered greatsword,
// over 25.
function mastery(p: Player, k: number): number {
  if (k !== KATANA && k !== GREAT) return 0;
  let n = 0;
  for (let t = 0; t < 4; t++) n += p.levels[k * 4 + t];
  if (p.evo[k]) n += 5;
  if (dualIn(p.owned, k) || (k === GREAT && tempered(p.owned))) n += 5;
  return n / 25;
}
// The seconds of the art of blade k's cooldown, base seconds cool before mastery, as td's
// ArtCooldown.
export function artCooldown(p: Player, k: number, cool: number): number {
  return cool * Math.max(1 - 0.88 * mastery(p, k), 0.1);
}
// The door gunner's shots, from the Huey in the air; a hurler's bone; a napalm missile in
// flight; an arc web's jump from creep to creep.
export const TRACER_HELI = 34, TRACER_SHARD = 35, TRACER_NAPALM = 36, TRACER_ARC = 37;
// The legendaries' cuts (internal/game/legend.go): a katana's swing and a greatsword's, each
// again under its ultimate; Flash Draw's line; Moonlit Edge's crescent; a greatsword's
// follow-through landing.
export const TRACER_KATANA = 38, TRACER_GREAT = 39, TRACER_KATANA_ULT = 40, TRACER_GREAT_ULT = 41,
  TRACER_FLASH = 42, TRACER_MOON = 43, TRACER_FOLLOW = 44;
// The crowbar's Home Run: the swing, and Bonebreaker's all the way round.
export const TRACER_HOMERUN = 45, TRACER_HOMERUN_ROUND = 46;
// Worldsplitter's cut: from the survivor to the far end of the fissure, as the blade comes down.
export const TRACER_SPLIT = 47;
// A survivor's weapon art under way (Player.art): Flash Draw held sheathed, Skyfall in the air,
// Home Run wound back, and the greatsword raised for Worldsplitter (its ultimate).
export const enum Art { None = 0, Flash, Skyfall, HomeRun, Split }
// Seconds each art takes from the key to the cut: legend.go's flashDraw, skyfallFlight and
// homeWindup, and greatsword.go's splitWindup.
export const ART_TIME = [0, 0.3, 0.6, 0.45, 0.8];
// Added to a weapon's tracer kind for a shot fired under its ultimate.
export const TRACER_ULT = 8;
// The guns' evolutions' own rounds (internal/game/gunevo.go): a Hand Cannon's, the Sixth
// Bullet's heavy one, a slug, an Armour Piercing round, an Anti-Materiel round, a Hellfire
// round, a Suppressor round, a Tank Buster rocket in flight.
export const TRACER_CANNON = 48, TRACER_SIXTH = 49, TRACER_SLUG = 50, TRACER_AP = 51, TRACER_AM = 52,
  TRACER_HELL = 53, TRACER_SUPPR = 54, TRACER_BUSTER = 55;
// The weapon kind whose round a gun evolution's tracer kind is, for what goes the gun's way (where
// it leaves from, a rocket's flight); the effects and sounds draw and sound each as its own. Any
// other kind comes back as it is.
const GUN_EVO_TRACER = [0, 0, 1, 2, 3, 4, 4, 5];
export function tracerBase(k: number): number {
  return k >= TRACER_CANNON && k <= TRACER_BUSTER ? GUN_EVO_TRACER[k - TRACER_CANNON] : k;
}
// The blast a gun evolution's (BlastKind.Buster, BlastKind.Hell) counts as for what does not
// tell them apart, a body blown off its feet: a rocket's burst and a napalm missile's. The
// effects and sounds have their own. Any other kind comes back as it is.
export function blastBase(k: number): number {
  return k === BlastKind.Buster ? BlastKind.Explosion : k === BlastKind.Hell ? BlastKind.Napalm : k;
}

export interface CreepDef { name: string; hp: number; speed: number; radius: number; size: number; ranged: boolean; bounty: number; rate?: number; windup?: number }
// A weapon's ultimate: time, how long it runs (Dead Eye: its marking); range and radius for one
// cast at a point (target 'point'), else 0 (target 'self').
interface UltDef { name: string; desc: string; time: number; range: number; radius: number; target: string }
export interface WeaponDef {
  name: string; short: string; price: number; range: number; fire: string; special: string;
  // What it is good for, in a line: the choice of two shows it.
  goodFor: string;
  costs: number[][]; values: string[][]; ult: UltDef;
  // A legendary blade: found, never sold. The blades have a weapon art on F; every weapon has
  // two evolutions, for evoCost.
  legend?: boolean; art?: { name: string; desc: string; range: number; cool: number };
  evolve?: { name: string; desc: string }[]; evoCost?: number;
  // The greatsword's Worldbreaker: bought once at the armory (evolveWeapon branch 3) for one
  // with every track at the top and evolved.
  breaker?: { name: string; desc: string; cost: number };
}
interface GearDef { name: string; info: string; costs: number[] }
export interface AbilityDef {
  name: string; key: string; desc: string; target: string; range: number; radius?: number[];
  cool: number[]; costs: number[]; always: boolean;
  // The airstrike's last level, there only once the team has found it.
  carpet?: CarpetDef;
}
// Carpet bombing (internal/game/carpet.go): which level of the airstrike it is, and its line of
// blasts, length tiles from the first's middle to the last's. A point marked nearer the survivor
// than near is bombed along their aim.
export interface CarpetDef { level: number; name: string; desc: string; blasts: number; length: number; near: number }
export interface StructDef {
  name: string; price: number; hp: number; w: number; h: number; range: number; ranges?: number[]; turret: boolean;
  // upgrade: a wall's price per level; a turret's price to raise any track from each level.
  key: string; desc: string; upgrade: number[];
  // Whether it can be raised a level: turrets, and walls and gates (tougher only).
  upgradable?: boolean;
  // A turret's special track, and what each track gives at each level, [track][level 0..5].
  special?: string; values?: string[][];
  // A trap: laid flat on the ground, walked over by creeps and survivors alike.
  floor?: boolean;
  // The catapult pit: the seconds a creep it throws is in the air, and is stunned after.
  air?: number; stun?: number;
  // Placed turned one of eight ways (the build command's facing, the frame's sFacing).
  facing?: boolean;
  // The generator's tier it needs, past the first.
  tier?: number;
  // A turret's two evolutions; range multiplies its reach.
  evolve?: { name: string; desc: string; range: number }[];
}
interface SiteKindDef { name: string; search: number }
// A loot site: the tiles it covers, the spot it is searched from, how far out it is, and how
// hard its guards are (0 none .. 3 a lair).
// yaw: a wreck's heading (radians, +x towards +y); the host blocks survivors with a box along it.
// A ruined house's shape (internal/game/ruins.go).
export const enum Ruin { Cottage = 0, TwoRoom, L, Barn, Shed, Collapsed, Terrace, Shell }
export interface SiteDef { kind: number; x: number; y: number; w: number; h: number; sx: number; sy: number; tier: number; guard: number; yaw?: number; ruin?: number }
interface WeatherDef { name: string; info: string }
// Where a site's loot stands: a house's search spot, the middle of a car's or crate's tile.
export function siteX(s: SiteDef): number { return walled(s.kind) ? s.sx : s.x + s.w / 2; }
export function siteY(s: SiteDef): number { return walled(s.kind) ? s.sy : s.y + s.h / 2; }
export interface Welcome {
  t: 'welcome'; proto: number; version: string; you: number; w: number; h: number; seed: string;
  host: string; hosting: boolean; hint: string; tickRate: number; core: { x: number; y: number };
  // Before wave 1 (opening) survivors stay within this of core along either axis.
  openingReach?: number;
  buildRadius: number; shopRadius: number; maxLevel: number; maxStructLevel: number;
  repairCostPerHP: number; sellFraction?: number; repairShare?: number; tracks: string[]; turretTracks?: string[]; creeps: CreepDef[]; weapons: WeaponDef[];
  gear: GearDef[]; abilities: AbilityDef[]; structs: StructDef[]; buildable: number[];
  siteKinds: SiteKindDef[]; sites: SiteDef[];
  difficulty: { id: number; name: string }; difficulties: string[]; weathers: WeatherDef[];
  fogOfWar?: boolean;
  // 'standard', or 'blades': no guns, and each survivor picks one of startBlades to begin with.
  mode?: string; startBlades?: number[];
  // Night on the harder settings: how far a survivor sees, out past the generator's lights.
  dark?: number;
  // Brutal's night: how far the flashlight reaches along the aim; then only what is lit now shows.
  cone?: number;
  // At night, the ground the team has found so far: base64, a bit per tile, low bit first.
  seen?: string;
  taunt: { cool: number; radius: number; time: number };
  revive: { reach: number; time: number; hp: number };
  // heal: the share of max HP one medkit gives back over time seconds; max carried; cost each.
  medkit?: { heal: number; time: number; max: number; cost: number };
  // A flare: burns time seconds, lighting radius tiles round it; max carried; cost each.
  flare?: { time: number; radius: number; max: number; cost: number };
  // Night vision goggles' price: daytime sight at night, worn instead of the flashlight.
  goggles?: number;
  // The wave whose end calls the evac; 0 for an endless game.
  lastWave?: number;
  // The helipad and the evac Huey's timing, in seconds; absent in an endless game.
  evac?: EvacDef;
  // This machine's VOLUME setting, 0..100; 0 is no sound. Absent from a td too old to say.
  volume?: number;
  // This machine's MUSIC setting, 0..100 of the volume; 0 is no music. Absent from an older td.
  music?: number;
  // This machine's RETICLE setting: the reticle on the ground under the cursor drawn or not,
  // and RETICLE_SIZE, its size in percent (50..300). Absent from an older td: on, at 100.
  reticle?: boolean;
  reticleSize?: number;
  // This machine's TAUNT_FAVOURITE setting: the name of the line a double tap of J shouts
  // (sound/taunt.ts). Absent: a random line.
  tauntFavourite?: string;
  // Per difficulty: how far past the straight way in a creep walks a maze before it frenzies.
  patience?: number[];
  // Working a gate: seconds at it, seconds before it swings again, how near to stand.
  gate?: { time: number; cool: number; reach: number };
  // A wave's affixes, bit by bit: armoured, hasty, sappers, splitters.
  affixes?: string[];
  // The survivors' classes, in the order of the look's low bits (predict.ts roleOf): the
  // archetype's name and its one passive (internal/game/roles.go).
  roles?: { name: string; passive: string }[];
  // The generator's tiers: gold a pay-in puts in, the top tier, the tiers that unlock the pylon,
  // evolutions (once a turret's tracks add up to evolveAt) and the Overload, and its reach.
  tiers?: { step: number; max: number; pylon: number; evolve: number; evolveAt: number; overload: number; overloadReach: number };
  // The railway across the map (internal/game/expanse.go), absent on a map with none: its
  // lines, each dressed by the page (scene/railplan.ts dressLine). The animation lab's line-up
  // brings its own dressing in props and wires.
  rail?: { lines: RailLine[]; props?: RailProp[]; wires?: number[][] };
}
// A stretch of line: the points it runs through, in tiles (rail.ts straightens the staircase
// a grid line makes and rounds its corners). torn: stretches, as distances along the line from
// its first point, where the train came off and tore it up. crossings: where a dirt road
// crosses it, the road's width along the line. buffers: a buffer stop at its first point, its
// last, or both (the end of a siding; the lab's only).
export interface RailLine {
  pts: [number, number][];
  torn?: [number, number][];
  crossings?: { at: number; width: number }[];
  buffers?: { start?: boolean; end?: boolean };
}
// What lies along a line (rail.ts RAIL_KINDS by name, at x, z, heading).
export type RailProp = [string, number, number, number];
// pad: the helipad's middle, half its size; reach: how near the Huey a survivor boards, taking
// board seconds. inbound: from the call to touchdown, the last flight of it in the air and the
// last settle coming down; wait: how long it stays down, or last once someone is aboard;
// depart: from lift-off to off the map, the first climb of it rising.
interface EvacDef {
  // How the evac is had: 'pad' (the Huey comes on its own), or 'radio' (someone calls it from
  // the mast before the call deadline, call seconds). inbound and wait are this game's.
  mode?: 'pad' | 'radio'; mast?: { x: number; y: number }; call?: number;
  pad: { x: number; y: number }; half: number; reach: number; board: number;
  inbound: number; flight: number; settle: number; wait: number; last: number; depart: number; climb: number;
}
// A turret's tracks, as they sit in a frame's sLv: four to a structure.
export const enum TTrack { Damage = 0, Rate, Range, Special }
export const TURRET_TRACKS = 4;

// turretRange is a turret's reach at its range track's level, from the per-level table when
// the host sends one.
export function turretRange(d: StructDef, rangeLevel: number, evo = 0): number {
  return (d.ranges?.[rangeLevel] ?? d.range) * (evo ? d.evolve?.[evo - 1]?.range ?? 1 : 1);
}

// spent is the gold that went into structure i of frame f: its price and its upgrades.
function spent(d: StructDef, f: Frame, i: number): number {
  let spent = d.price;
  if (f.sEvo[i]) spent += d.price;
  if (d.turret) {
    for (let t = 0; t < TURRET_TRACKS; t++) for (let l = 0; l < f.sLv[i * TURRET_TRACKS + t]; l++) spent += d.upgrade[l] ?? 0;
  } else {
    for (let l = 1; l < f.sLevel[i]; l++) spent += d.upgrade[l] ?? 0;
  }
  return spent;
}

// sellValue is what selling structure i of frame f returns, as the host works it out.
export function sellValue(d: StructDef, f: Frame, i: number, frac = 0.5): number {
  const hp = f.sHp[i], maxHp = f.sMaxHp[i];
  return Math.floor(spent(d, f, i) * frac * (maxHp > 0 ? hp / maxHp : 1));
}

// repairCost is roughly what mending structure i of frame f to full costs, as the host works it
// out: the flat rate per hit point, capped at share of what went into it for a repair from nothing.
export function repairCost(d: StructDef, f: Frame, i: number, perHP: number, share = 0.5): number {
  const maxHp = f.sMaxHp[i], sp = spent(d, f, i);
  const rate = maxHp > 0 && sp > 0 ? Math.min(perHP, share * sp / maxHp) : perHP;
  return Math.ceil((maxHp - f.sHp[i]) * rate);
}

interface Toast { t: 'toast'; level: number; text: string }
interface Status { t: 'status'; text: string }
export interface End { t: 'end'; reason: string }
// The host changed the difficulty mid-game; dark is the night it brings (0 for none), prices the
// armory's on it, in place of the welcome's.
interface DifficultyMsg { t: 'difficulty'; difficulty: { id: number; name: string }; dark: number; cone?: number; prices?: Prices }
// The armory's prices on one difficulty, indexed as the welcome's weapons, gear and abilities.
export interface Prices {
  weapons: { price: number; costs: number[][]; evoCost?: number }[];
  gear: number[][]; abilities: number[][]; flare?: number;
}
// The host extended the game: the wave whose end now calls the evac, 0 for endless.
interface LastWaveMsg { t: 'lastWave'; lastWave: number }
interface NetMsg { t: 'net'; rtt: number }
// The host applied this page's commands up to the one it numbered seq (absent when it gave
// none; wire is td's own count), and the frame of tick shows them. ms is from td relaying
// the command to the ack coming back.
export interface AckMsg { t: 'ack'; wire: number; tick: number; seq?: number; ms?: number }
// How the link is doing, about every 2 s, for F3; see PROTOCOL.md. A part is absent until
// there is something to say: no frames, no echoes back, no acks, no word from the host yet.
export interface NetStatsMsg {
  t: 'netstats';
  rttP99?: number; lost?: number; pageDrop?: number; via?: string;
  arrv?: { p50: number; p99: number; max: number; hist: number[] };
  ack?: { p50: number; p99: number };
  host?: { drop: number; resync: number; q: number; qCap: number; tickP50: number; tickP99: number; tickMax: number };
}
// How packets reach the host, as tailscale says, soon after joining and about every 10 s.
type LinkPath = 'direct' | 'derp' | 'peer-relay' | 'idle' | 'local';
export interface PathMsg { t: 'path'; path: LinkPath; via?: string }
// Who has a soundbite: a bit per player ID. Sent after the welcome and whenever it changes.
interface SoundbitesMsg { t: 'soundbites'; players: number }
// The ability slots anew, in place of the welcome's: the team found carpet bombing.
export interface AbilitiesMsg { t: 'abilities'; abilities: AbilityDef[] }
export type TextMsg = Welcome | Toast | Status | End | DifficultyMsg | LastWaveMsg | NetMsg | AckMsg | NetStatsMsg | PathMsg | SoundbitesMsg | AbilitiesMsg;

// seq, optional on any command, is the page's own count for it, echoed in its ack.
export type Command = (
  | { op: 'move' | 'amove'; x: number; y: number; map?: boolean }
  | { op: 'attack'; id: number }
  | { op: 'stop' } | { op: 'hold' } | { op: 'reload' } | { op: 'leave' } | { op: 'taunt'; line?: number } | { op: 'sprint'; on: boolean } | { op: 'pause' }
  // on: the same map again rather than a new one.
  | { op: 'restart'; on: boolean }
  | { op: 'revive'; p: number }
  | { op: 'difficulty'; kind: number }
  // The host only: the game's last wave one step up, 15, 20, 30, 40, then endless.
  | { op: 'extendWaves' }
  | { op: 'ability'; slot: number; x: number; y: number }
  | { op: 'build'; kind: number; tx: number; ty: number; facing?: number }
  | { op: 'repair' | 'sell'; s: number }
  // Rebuilds every ghost and mends every damaged structure, between waves or in one.
  | { op: 'fixAll' }
  // track: which of a turret's tracks (TTrack); a wall or gate ignores it.
  | { op: 'upgradeStruct'; s: number; track: number }
  | { op: 'evolve'; s: number; track: number }
  | { op: 'payIn' }
  | { op: 'overload' }
  | { op: 'loot'; site: number }
  | { op: 'buyWeapon' | 'select'; w: number }
  | { op: 'upgrade'; w: number; track: number }
  | { op: 'evolveWeapon'; w: number; branch: number }
  // A blades game's survivor choosing the blade they start with: one of startBlades.
  | { op: 'pickBlade'; w: number }
  // Takes weapon kind w of the two a find offers (frame offer); the other is lost.
  | { op: 'pickWeapon'; w: number }
  // Searches site deeper right after its search, loudly (frame deeperSite).
  | { op: 'deeper'; site: number }
  | { op: 'gear'; g: number }
  | { op: 'buyAbility'; slot: number }
  | { op: 'ready'; on: boolean }
  | { op: 'chat'; text: string }
  | { op: 'ping'; x: number; y: number; kind: number }
  // x: the walking direction in radians, in map coordinates; on false lets go.
  | { op: 'steer'; x: number; on: boolean }
  | { op: 'medkit' } | { op: 'buyMedkit' } | { op: 'buyGoggles' } | { op: 'flare' } | { op: 'buyFlare' }
  // Puts weapon w down for a teammate; pickup walks to the weapon on the ground with that id.
  | { op: 'drop'; w: number }
  | { op: 'pickup'; id: number }
  // Walks to the landed evac Huey and gets aboard.
  | { op: 'board' }
  // Sends gold of yours to survivor p, from anywhere.
  | { op: 'give'; p: number; gold: number }
  // Walks to gate s and opens or shuts it.
  | { op: 'gate'; s: number }
  // To this machine's td only, never the host: save the VOLUME setting.
  | { op: 'volume'; v: number }
  // The same for the MUSIC setting.
  | { op: 'music'; v: number }
  // The same for the RETICLE and RETICLE_SIZE settings.
  | { op: 'reticle'; on: boolean }
  | { op: 'reticleSize'; v: number }
) & { seq?: number };

export class Player {
  id = 0; flags = 0; x = 0; y = 0; aim = 0; hp = 0; maxHp = 1; cur = 0; ammo = 0; mag = 0;
  reload = 0; respawn = 0; gold = 0; kills = 0; damage = 0; owned = 0;
  levels = new Uint8Array(WEAPON_SLOTS * 4); gear = new Uint8Array(4);
  // channel: the current search's (order Loot) or revive's (order Revive) progress, 0..1.
  // revived: for a downed survivor, how far someone's revive of them is, 0..1.
  // lone: kneeling at a shrine's altar, waiting for another hand.
  order = 0; lone = false; channel = 0; revived = 0; emote = 0; emoteLeft = 0; tauntCool = 0; stamina = 1; sprinting = false; winded = false; stunned = false; held = false; airborne = false; goggles = false; shielded = false; aboard = false; look = 0; buff = 0; buffLeft = 0;
  // The ultimate's meter, 0..1; buff is the weapon whose ultimate runs + 1, for buffLeft seconds.
  ult = 0;
  abLevel = new Uint8Array(4); abCool = new Float32Array(4);
  // Medkits carried, and seconds of a medkit's healing left.
  medkits = 0; heal = 0;
  // Flares carried.
  flares = 0;
  // A bit per weapon with a reload running, the one in hand or not.
  reloading = 0;
  // Each weapon's evolution, 0 none or 1..2 (WeaponDef.evolve), by weapon kind; sent for every
  // survivor, not only oneself.
  evo = new Uint8Array(WEAPON_SLOTS);
  // swings: a counter of the legendary's swings, bumped on each, wrapping at 256 (the scene
  // starts a swing's animation when it moves). art: the weapon art under way, artFrac how far
  // along, 0..1; artCool: seconds until it can be used again.
  swings = 0; art = 0; artFrac = 0; artCool = 0;
  // taunts: a counter of the survivor's taunts, bumped on each, wrapping at 256; with no line
  // chosen, the line shouted is picked from it and the id (sound/taunt.ts), so every page hears
  // the same one.
  taunts = 0;
  // tauntLine: the line the last taunt chose on the wheel, i+1 for line i, 0 for none (the
  // walk); sent with taunts, so a taunt and its line come in the same frame.
  tauntLine = 0;
  // tauntLines: the lines the survivor's taunts may shout, a bit a line: their player's TAUNTS,
  // given when they joined (sound/taunt.ts); none on, and their taunts are silent.
  tauntLines = DEFAULT_TAUNT_LINES;
  // Seconds left walking at half speed after a creep's blow.
  slow = 0;
  // A choice of two weapons found: offer[i] is a weapon kind + 1 (0 none), offerLv the levels
  // on one track of each, offerLeft the seconds left to pick (pickWeapon) before the first is
  // taken. deeperSite: 1 + the site just searched that may be searched deeper (deeper), for
  // deeperLeft seconds; deepening while that search runs. wounds: from going down, each
  // keeping WOUND_SHARE of full health from them.
  offer = new Uint8Array(2); offerLv = 0; offerLeft = 0;
  deeperSite = 0; deeperLeft = 0; deepening = false; wounds = 0;
  // The game so far: times down, teammates revived, structures built, sites searched, bosses
  // finished, damage taken, damage their turrets dealt (part of damage).
  downs = 0; revives = 0; built = 0; searched = 0; bosses = 0; taken = 0; turret = 0;
  name = '';
  private nameBytes = new Uint8Array(0);

  setName(src: Uint8Array): void {
    const nb = this.nameBytes;
    if (nb.length === src.length) {
      let same = true;
      for (let i = 0; i < nb.length; i++) if (nb[i] !== src[i]) { same = false; break; }
      if (same) return;
    }
    this.nameBytes = src.slice();
    this.name = utf8.decode(src);
  }
}

const utf8 = new TextDecoder();

// Growable struct-of-arrays list, for the lists whose length has no tight bound.
function grow<T extends Uint8Array | Uint16Array | Int8Array | Float32Array>(a: T, n: number): T {
  if (a.length >= n) return a;
  const C = a.constructor as new (n: number) => T;
  const b = new C(Math.max(n, a.length * 2));
  b.set(a);
  return b;
}

// The seconds a choice of two weapons waits before the first is taken, and the window after a
// search to search deeper there (game.offerTime, game.deeperWindow).
export const OFFER_TIME = 5, DEEPER_WINDOW = 4;
// The share of full health a wound keeps a survivor from holding (game.woundShare).
export const WOUND_SHARE = 0.15;

// A weapon on the ground, upgrades and all; id names it in a pickup.
export interface Gun { id: number; kind: number; x: number; y: number; lv: number[]; evo: number; by: number }

export class Frame {
  tick = 0; phase = 0; wave = 0; phaseLeft = 0; left = 0; totalKills = 0; best = 0;
  // weatherAmt: 0..1, how strongly the weather shows right now.
  weather = 0; weatherAmt = 0;
  // The player who paused the game, or -1 while it runs.
  pausedBy = -1;
  // This wave's affixes (AX_*), and the next wave's and the sides it comes from, a bit per
  // compass point from east round by south (COMPASS), 0 when unsaid.
  affix = 0; nextAffix = 0; nextFrom = 0;
  // The generator's tier, the gold paid into the next and what it takes (0 at the top), and
  // whether its Overload can go off now.
  tier = 1; tierPaid = 0; tierCost = 0; overloadReady = false;
  // Before wave 1, a bit for each player (1 << id) the game waits for to ready; 0 once it
  // counts down, and after.
  waitingOn = 0;
  // A bit for each connected player who is a person, not one of the host's bots: with
  // waitingOn, how many of them are ready.
  people = 0;
  // The seconds the team waits before Rebuild all can be used again, 0 when it can.
  fixWait = 0;
  // The seconds before the generator can be repaired again after its last hit, 0 when it can.
  coreWait = 0;
  // Once the game is over, its closest calls: the generator's lowest in percent in a wave the
  // team held, and that wave, 0, 0 for none; then who got whom up with lateLeft seconds to
  // spare, 0 for none.
  closePct = 0; closeWave = 0; lateBy = 0; lateOf = 0; lateLeft = 0;

  nPlayers = 0;
  players: Player[] = [];

  // Per site: bit 7 searched, bits 0..6 guards still alive.
  nSites = 0;
  sites = new Uint8Array(128);

  nStructs = 0;
  // sGhost: destroyed by the creeps, its outline left to be rebuilt (sAlive 0).
  sAlive = new Uint8Array(256); sGhost = new Uint8Array(256); sKind = new Uint8Array(256);
  sX = new Uint16Array(256); sY = new Uint16Array(256);
  sW = new Uint8Array(256); sH = new Uint8Array(256);
  sHp = new Uint16Array(256); sMaxHp = new Uint16Array(256);
  sLevel = new Uint8Array(256); sOwner = new Int8Array(256);
  // A gate swung open, which creeps walk through.
  sOpen = new Uint8Array(256);
  sEvo = new Uint8Array(256); // a turret's evolution, 1 or 2 (StructDef.evolve), 0 none
  // A trap's state: bit 0 going off (a bait pit holding, a catapult's arm sprung), bits 1-4
  // its charge, 15 ready.
  sTrap = new Uint8Array(256);
  sFacing = new Uint8Array(256); // eighths of a turn from +x towards +y, for a kind placed facing a way
  // A turret's track levels, TURRET_TRACKS to a structure.
  sLv = new Uint8Array(256 * TURRET_TRACKS);

  nCreeps = 0;
  cId = new Uint16Array(MAX_CREEPS); cX = new Float32Array(MAX_CREEPS); cY = new Float32Array(MAX_CREEPS);
  cKind = new Uint8Array(MAX_CREEPS); cHp = new Uint8Array(MAX_CREEPS); cFlags = new Uint8Array(MAX_CREEPS);
  // More flags: CX_FRENZY.
  cFx = new Uint8Array(MAX_CREEPS);
  // The hunted player's id for CF_HUNTING, else 255.
  cTarget = new Uint8Array(MAX_CREEPS);

  nTracers = 0;
  tX0 = new Float32Array(256); tY0 = new Float32Array(256); tX1 = new Float32Array(256); tY1 = new Float32Array(256);
  tKind = new Uint8Array(256);

  nBlasts = 0;
  bX = new Float32Array(64); bY = new Float32Array(64); bR = new Float32Array(64); bKind = new Uint8Array(64);

  nDeaths = 0;
  dX = new Float32Array(256); dY = new Float32Array(256); dKind = new Uint8Array(256);

  nEffects = 0;
  eKind = new Uint8Array(32); eX0 = new Float32Array(32); eY0 = new Float32Array(32);
  eX = new Float32Array(32); eY = new Float32Array(32); eR = new Float32Array(32);
  eLeft = new Uint8Array(32); eTotal = new Uint8Array(32);

  notes: { level: number; text: string }[] = [];
  // Supply crates down and not yet opened; open is how far opening one is, 0..1.
  crates: { x: number; y: number; open: number }[] = [];
  // Weapons survivors dropped: what it is, its track levels, and who dropped it.
  guns: Gun[] = [];
  pings: { player: number; x: number; y: number; kind: number }[] = [];
  // The evac Huey: its stage, seconds until the stage ends, where it is, its height (0 on the
  // ground, 1 cruising) and heading (radians, +x towards +y).
  evac = 0; evacLeft = 0; evacX = 0; evacY = 0; evacAlt = 0; evacYaw = 0;

  constructor() {
    for (let i = 0; i < 256; i++) this.players.push(new Player());
  }

  // Whether the world stands still, paused or over: the host goes on sending a frame every tick,
  // the same creeps in it with the same flags, so what is played by the clock waits.
  get still(): boolean { return this.pausedBy >= 0 || this.phase === Phase.Over; }

  siteSearched(i: number): boolean {
    return i < this.nSites && (this.sites[i] & 0x80) !== 0;
  }

  // siteGuards is how many of site i's guards are alive; it cannot be searched until 0.
  siteGuards(i: number): number {
    return i < this.nSites ? this.sites[i] & 0x7f : 0;
  }

  player(id: number): Player | null {
    for (let i = 0; i < this.nPlayers; i++) if (this.players[i].id === id) return this.players[i];
    return null;
  }
}

const Q = 1 / 8;

// decodeFrame parses a type-1 message into f. Throws on a truncated message.
export function decodeFrame(buf: ArrayBuffer, f: Frame): void {
  const d = new DataView(buf);
  const bytes = new Uint8Array(buf);
  let o = 1;
  f.tick = d.getUint32(o, true); o += 4;
  f.phase = d.getUint8(o); o += 1;
  f.wave = d.getUint16(o, true); o += 2;
  f.phaseLeft = d.getUint16(o, true); o += 2;
  f.left = d.getUint32(o, true); o += 4;
  f.totalKills = d.getUint32(o, true); o += 4;
  f.best = d.getUint16(o, true); o += 2;
  f.weather = d.getUint8(o); f.weatherAmt = d.getUint8(o + 1) / 255; f.pausedBy = d.getUint8(o + 2) - 1; o += 3;
  f.affix = bytes[o]; f.nextAffix = bytes[o + 1]; f.nextFrom = bytes[o + 2]; o += 3;
  f.tier = bytes[o]; f.tierPaid = d.getUint16(o + 1, true); f.tierCost = d.getUint16(o + 3, true); f.overloadReady = (bytes[o + 5] & 1) !== 0; o += 6;
  f.waitingOn = bytes[o]; f.people = bytes[o + 1]; f.fixWait = d.getUint16(o + 2, true) / 10; f.coreWait = d.getUint16(o + 4, true) / 10; o += 6;
  f.closePct = bytes[o]; f.closeWave = d.getUint16(o + 1, true);
  f.lateBy = bytes[o + 3]; f.lateOf = bytes[o + 4]; f.lateLeft = bytes[o + 5] / 10; o += 6;

  const np = d.getUint8(o); o += 1;
  f.nPlayers = np;
  for (let i = 0; i < np; i++) {
    const p = f.players[i];
    p.id = d.getUint8(o); p.flags = d.getUint8(o + 1);
    p.x = d.getUint16(o + 2, true) * Q; p.y = d.getUint16(o + 4, true) * Q;
    p.aim = d.getUint16(o + 6, true) / 65536 * Math.PI * 2;
    p.hp = d.getUint16(o + 8, true); p.maxHp = d.getUint16(o + 10, true);
    p.cur = d.getUint8(o + 12);
    p.ammo = d.getUint16(o + 13, true); p.mag = d.getUint16(o + 15, true);
    p.reload = d.getUint8(o + 17) / 255; p.respawn = d.getUint8(o + 18);
    p.gold = d.getUint32(o + 19, true); p.kills = d.getUint32(o + 23, true); p.damage = d.getUint32(o + 27, true);
    p.owned = d.getUint16(o + 31, true);
    o += 33;
    p.levels.set(bytes.subarray(o, o + WEAPON_SLOTS * 4)); o += WEAPON_SLOTS * 4;
    const ev = d.getUint32(o, true); o += 4;
    for (let k = 0; k < WEAPON_SLOTS; k++) p.evo[k] = (ev >>> (2 * k)) & 3;
    p.gear.set(bytes.subarray(o, o + 4)); o += 4;
    p.order = d.getUint8(o) & 0x7f; p.lone = (d.getUint8(o) & 0x80) !== 0; p.channel = d.getUint8(o + 1) / 255; p.revived = d.getUint8(o + 2) / 255;
    p.emote = d.getUint8(o + 3); p.emoteLeft = d.getUint8(o + 4) / 10; p.tauntCool = d.getUint16(o + 5, true) / 10;
    p.stamina = d.getUint8(o + 7) / 255; const sp = d.getUint8(o + 8); p.sprinting = (sp & 1) !== 0; p.winded = (sp & 2) !== 0; p.stunned = (sp & 4) !== 0; p.goggles = (sp & 8) !== 0; p.shielded = (sp & 16) !== 0; p.aboard = (sp & 32) !== 0; p.held = (sp & 64) !== 0; p.airborne = (sp & 128) !== 0;
    p.look = d.getUint32(o + 9, true);
    p.buff = d.getUint8(o + 13); p.buffLeft = d.getUint8(o + 14) / 10; p.ult = d.getUint8(o + 15) / 255; o += 16;
    for (let a = 0; a < 4; a++) {
      p.abLevel[a] = d.getUint8(o); p.abCool[a] = d.getUint16(o + 1, true) / 10; o += 3;
    }
    p.medkits = d.getUint8(o); p.heal = d.getUint8(o + 1) / 10; p.reloading = d.getUint16(o + 2, true);
    p.swings = bytes[o + 4]; const art = bytes[o + 5]; p.art = art >> 5; p.artFrac = (art & 31) / 31; p.artCool = d.getUint16(o + 6, true) / 10; p.slow = bytes[o + 8] / 100; p.taunts = bytes[o + 9]; p.tauntLine = bytes[o + 10]; p.tauntLines = d.getUint16(o + 11, true); o += 13;
    p.offer[0] = bytes[o]; p.offer[1] = bytes[o + 1]; p.offerLv = bytes[o + 2]; p.offerLeft = bytes[o + 3] / 10;
    p.deeperSite = d.getUint16(o + 4, true); p.deeperLeft = bytes[o + 6] / 10;
    p.deepening = bytes[o + 7] !== 0; p.wounds = bytes[o + 8]; o += 9;
    p.downs = d.getUint16(o, true); p.revives = d.getUint16(o + 2, true); p.built = d.getUint16(o + 4, true);
    p.searched = d.getUint16(o + 6, true); p.bosses = d.getUint16(o + 8, true);
    p.taken = d.getUint32(o + 10, true); p.turret = d.getUint32(o + 14, true); p.flares = bytes[o + 18]; o += 19;
    const nl = d.getUint8(o); o += 1;
    p.setName(bytes.subarray(o, o + nl)); o += nl;
  }

  const nsite = d.getUint16(o, true); o += 2;
  f.sites = grow(f.sites, nsite);
  f.sites.set(bytes.subarray(o, o + nsite)); o += nsite;
  f.nSites = nsite;
  const ncr = bytes[o]; o += 1;
  f.crates.length = 0;
  for (let i = 0; i < ncr; i++, o += 5) f.crates.push({ x: d.getUint16(o, true) * Q, y: d.getUint16(o + 2, true) * Q, open: bytes[o + 4] / 255 });
  const ngun = bytes[o]; o += 1;
  f.guns.length = 0;
  for (let i = 0; i < ngun; i++, o += 13) {
    f.guns.push({ id: d.getUint16(o, true), kind: bytes[o + 2], x: d.getUint16(o + 3, true) * Q, y: d.getUint16(o + 5, true) * Q,
      lv: [bytes[o + 7], bytes[o + 8], bytes[o + 9], bytes[o + 10]], evo: bytes[o + 11], by: bytes[o + 12] });
  }
  f.evac = bytes[o]; o += 1;
  if (f.evac !== EvacStage.None) {
    f.evacLeft = d.getUint16(o, true) / 10; f.evacX = d.getUint16(o + 2, true) * Q; f.evacY = d.getUint16(o + 4, true) * Q;
    f.evacAlt = bytes[o + 6] / 255; f.evacYaw = d.getUint16(o + 7, true) / 65536 * Math.PI * 2; o += 9;
  }

  const ns = d.getUint16(o, true); o += 2;
  if (f.sAlive.length < ns) {
    f.sAlive = grow(f.sAlive, ns); f.sGhost = grow(f.sGhost, ns); f.sKind = grow(f.sKind, ns); f.sX = grow(f.sX, ns); f.sY = grow(f.sY, ns);
    f.sW = grow(f.sW, ns); f.sH = grow(f.sH, ns); f.sHp = grow(f.sHp, ns); f.sMaxHp = grow(f.sMaxHp, ns);
    f.sLevel = grow(f.sLevel, ns); f.sOwner = grow(f.sOwner, ns); f.sOpen = grow(f.sOpen, ns); f.sEvo = grow(f.sEvo, ns); f.sTrap = grow(f.sTrap, ns); f.sFacing = grow(f.sFacing, ns);
  }
  if (f.sLv.length < ns * TURRET_TRACKS) f.sLv = grow(f.sLv, ns * TURRET_TRACKS);
  f.nStructs = ns;
  for (let i = 0; i < ns; i++) {
    const st = d.getUint8(o);
    f.sAlive[i] = st === 1 ? 1 : 0; f.sGhost[i] = st === 2 ? 1 : 0; f.sKind[i] = d.getUint8(o + 1);
    f.sX[i] = d.getUint16(o + 2, true); f.sY[i] = d.getUint16(o + 4, true);
    f.sW[i] = d.getUint8(o + 6); f.sH[i] = d.getUint8(o + 7);
    f.sHp[i] = d.getUint16(o + 8, true); f.sMaxHp[i] = d.getUint16(o + 10, true);
    f.sLevel[i] = d.getUint8(o + 12);
    for (let t = 0; t < TURRET_TRACKS; t++) f.sLv[i * TURRET_TRACKS + t] = d.getUint8(o + 13 + t);
    f.sOwner[i] = d.getInt8(o + 13 + TURRET_TRACKS);
    const state = d.getUint8(o + 14 + TURRET_TRACKS);
    f.sOpen[i] = state & 1; f.sEvo[i] = (state >> 1) & 3; f.sTrap[i] = state >> 3;
    f.sFacing[i] = d.getUint8(o + 15 + TURRET_TRACKS) & 7;
    o += 16 + TURRET_TRACKS;
  }

  const nc = d.getUint16(o, true); o += 2;
  if (nc > MAX_CREEPS) throw new Error('frame has too many creeps');
  f.nCreeps = nc;
  const cId = f.cId, cX = f.cX, cY = f.cY, cKind = f.cKind, cHp = f.cHp, cFlags = f.cFlags, cTarget = f.cTarget, cFx = f.cFx;
  for (let i = 0; i < nc; i++) {
    cId[i] = d.getUint16(o, true);
    cX[i] = d.getUint16(o + 2, true) * Q;
    cY[i] = d.getUint16(o + 4, true) * Q;
    cKind[i] = bytes[o + 6]; cHp[i] = bytes[o + 7]; cFlags[i] = bytes[o + 8]; cTarget[i] = bytes[o + 9]; cFx[i] = bytes[o + 10];
    o += 11;
  }

  const nt = d.getUint16(o, true); o += 2;
  if (f.tKind.length < nt) {
    f.tX0 = grow(f.tX0, nt); f.tY0 = grow(f.tY0, nt); f.tX1 = grow(f.tX1, nt); f.tY1 = grow(f.tY1, nt);
    f.tKind = grow(f.tKind, nt);
  }
  f.nTracers = nt;
  for (let i = 0; i < nt; i++) {
    f.tX0[i] = d.getUint16(o, true) * Q; f.tY0[i] = d.getUint16(o + 2, true) * Q;
    f.tX1[i] = d.getUint16(o + 4, true) * Q; f.tY1[i] = d.getUint16(o + 6, true) * Q;
    f.tKind[i] = bytes[o + 8];
    o += 9;
  }

  const nb = d.getUint16(o, true); o += 2;
  if (f.bKind.length < nb) {
    f.bX = grow(f.bX, nb); f.bY = grow(f.bY, nb); f.bR = grow(f.bR, nb); f.bKind = grow(f.bKind, nb);
  }
  f.nBlasts = nb;
  for (let i = 0; i < nb; i++) {
    f.bX[i] = d.getUint16(o, true) * Q; f.bY[i] = d.getUint16(o + 2, true) * Q;
    f.bR[i] = bytes[o + 4] * Q; f.bKind[i] = bytes[o + 5];
    o += 6;
  }

  const nd = d.getUint16(o, true); o += 2;
  if (f.dKind.length < nd) { f.dX = grow(f.dX, nd); f.dY = grow(f.dY, nd); f.dKind = grow(f.dKind, nd); }
  f.nDeaths = nd;
  for (let i = 0; i < nd; i++) {
    f.dX[i] = d.getUint16(o, true) * Q; f.dY[i] = d.getUint16(o + 2, true) * Q; f.dKind[i] = bytes[o + 4];
    o += 5;
  }

  const ne = d.getUint16(o, true); o += 2;
  if (f.eKind.length < ne) {
    f.eKind = grow(f.eKind, ne); f.eX0 = grow(f.eX0, ne); f.eY0 = grow(f.eY0, ne); f.eX = grow(f.eX, ne);
    f.eY = grow(f.eY, ne); f.eR = grow(f.eR, ne); f.eLeft = grow(f.eLeft, ne); f.eTotal = grow(f.eTotal, ne);
  }
  f.nEffects = ne;
  for (let i = 0; i < ne; i++) {
    f.eKind[i] = bytes[o];
    f.eX0[i] = d.getUint16(o + 1, true) * Q; f.eY0[i] = d.getUint16(o + 3, true) * Q;
    f.eX[i] = d.getUint16(o + 5, true) * Q; f.eY[i] = d.getUint16(o + 7, true) * Q;
    f.eR[i] = bytes[o + 9] * Q; f.eLeft[i] = bytes[o + 10]; f.eTotal[i] = bytes[o + 11];
    o += 12;
  }

  const nn = d.getUint8(o); o += 1;
  f.notes.length = 0;
  for (let i = 0; i < nn; i++) {
    const level = d.getUint8(o);
    const len = d.getUint16(o + 1, true); o += 3;
    f.notes.push({ level, text: utf8.decode(bytes.subarray(o, o + len)) });
    o += len;
  }

  const ng = d.getUint8(o); o += 1;
  f.pings.length = 0;
  for (let i = 0; i < ng; i++) {
    f.pings.push({ player: bytes[o], x: d.getUint16(o + 1, true) * Q, y: d.getUint16(o + 3, true) * Q, kind: bytes[o + 5] });
    o += 6;
  }
  if (o > buf.byteLength) throw new Error('frame truncated');
}
