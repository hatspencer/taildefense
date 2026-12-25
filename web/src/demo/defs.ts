import type { AbilityDef, CarpetDef, CreepDef, StructDef, WeaponDef, Welcome } from '../protocol';

// Definitions for demo mode. They follow internal/game/defs.go where that exists and invent
// the rest (ultimates, abilities) the way the host is expected to send them.

// The demo's own tick rate. It stays at 20 Hz, the rate its numbers were written for: it
// says so in its welcome, so the page paces itself by it as it does by a host's 30.
export const DEMO_TICK_RATE = 20;

export const CREEPS: CreepDef[] = [
  { name: 'walker', hp: 40, speed: 1.7, radius: 0.45, size: 1, ranged: false, bounty: 3, rate: 1, windup: 0.4 },
  { name: 'runner', hp: 24, speed: 3.6, radius: 0.4, size: 1, ranged: false, bounty: 3, rate: 1.6, windup: 0.28 },
  { name: 'swarmer', hp: 9, speed: 2.7, radius: 0.3, size: 1, ranged: false, bounty: 1, rate: 2, windup: 0.18 },
  { name: 'brute', hp: 280, speed: 1.5, radius: 0.9, size: 2, ranged: false, bounty: 15, rate: 0.7, windup: 0.65 },
  { name: 'spitter', hp: 55, speed: 1.5, radius: 0.45, size: 1, ranged: true, bounty: 6, rate: 0.5, windup: 0.5 },
  { name: 'abomination', hp: 3200, speed: 0.95, radius: 1.4, size: 3, ranged: false, bounty: 300, rate: 0.6, windup: 0.7 },
  { name: 'hurler', hp: 45, speed: 1.4, radius: 0.45, size: 1, ranged: true, bounty: 8, rate: 0.4, windup: 0.8 },
  { name: 'broodmother', hp: 2600, speed: 1.05, radius: 1.3, size: 3, ranged: false, bounty: 300, rate: 0.7, windup: 0.6 },
  { name: 'hound', hp: 20, speed: 5, radius: 0.38, size: 1, ranged: false, bounty: 2, rate: 2, windup: 0.22 },
  { name: 'mauler', hp: 420, speed: 2.6, radius: 1, size: 2, ranged: false, bounty: 30, rate: 0.8, windup: 0.5 },
  { name: 'goliath', hp: 3600, speed: 1.7, radius: 1.5, size: 3, ranged: false, bounty: 300, rate: 0.7, windup: 0.6 },
  { name: 'burster', hp: 30, speed: 3.4, radius: 0.42, size: 1, ranged: false, bounty: 5, rate: 1, windup: 0.45 },
];

// dl and rl are what a level of the damage and rate tracks adds, where it is not the usual .22
// and .13: the crowbar's, as defs.go's crowbarDamageLevel and crowbarRateLevel.
interface W0 { name: string; short: string; price: number; range: number; fire: string; special: string; dmg: number; rate: number; mag: number; reload: number; dl?: number; rl?: number; ult: WeaponDef['ult'] }
export const dmgLevel = (w: W0): number => w.dl ?? 0.22;
export const rateLevel = (w: W0): number => w.rl ?? 0.13;
export const WEAPON_BASE: W0[] = [
  { name: 'Pistol', short: 'PST', price: 0, range: 14, fire: 'hitscan', special: '+1 pierce', dmg: 14, rate: 3, mag: 12, reload: 1.1,
    ult: { name: 'Dead Eye', desc: 'Mark every creep in sight for 1.5 seconds, walking slowly, then shoot each once: deadly to anything short of a brute.', time: 1.5, range: 0, radius: 0, target: 'self' } },
  { name: 'Shotgun', short: 'SHG', price: 250, range: 10, fire: 'hitscan', special: '+2 pellets', dmg: 13, rate: 1.3, mag: 6, reload: 1.8,
    ult: { name: 'Dragon\'s breath', desc: '8 seconds of incendiary loads at 2.5 times the rate with no reloading: every pellet sets its creep burning and pushes it back.', time: 8, range: 0, radius: 0, target: 'self' } },
  { name: 'SMG', short: 'SMG', price: 400, range: 12, fire: 'hitscan', special: '+1 pierce', dmg: 8, rate: 11, mag: 40, reload: 1.6,
    ult: { name: 'Run and gun', desc: '10 seconds of twice the fire rate with no reloading, a quarter more speed and sprinting that never tires.', time: 10, range: 0, radius: 0, target: 'self' } },
  { name: 'Rifle', short: 'RFL', price: 650, range: 28, fire: 'hitscan', special: '+2 pierce', dmg: 60, rate: 1.4, mag: 5, reload: 2,
    ult: { name: 'Railgun', desc: '10 seconds of every shot going through every creep in its line, without reloading.', time: 10, range: 0, radius: 0, target: 'self' } },
  { name: 'Minigun', short: 'MNG', price: 1400, range: 16, fire: 'hitscan', special: '+1 pierce, +burn', dmg: 9, rate: 22, mag: 150, reload: 3.5,
    ult: { name: 'Overdrive', desc: '10 seconds of 80% more fire rate, two more pierce, half the spread and no reloading, in red-hot rounds.', time: 10, range: 0, radius: 0, target: 'self' } },
  { name: 'Rocket launcher', short: 'RKT', price: 2000, range: 24, fire: 'rocket', special: '+blast radius', dmg: 140, rate: 0.8, mag: 4, reload: 2.6,
    ult: { name: 'Cluster MIRV', desc: 'One rocket to a point that splits over it into ten bomblets, each hitting like a rocket.', time: 0, range: 24, radius: 4.5, target: 'point' } },
  { name: 'Crowbar', short: 'BAR', price: 0, range: 1.9, fire: 'melee', special: '+wider swing', dmg: 32, rate: 1.7, mag: 1, reload: 0, dl: 0.35, rl: 0.19,
    ult: { name: 'Berserk', desc: '8 seconds of swinging twice as fast, every hit healing you, shrugging off slows and stuns.', time: 8, range: 0, radius: 0, target: 'self' } },
  // The legendaries: never sold, and the demo's survivors never find one.
  { name: 'Katana', short: 'KTN', price: 1800, range: 2.2, fire: 'melee', special: '+bleed', dmg: 34, rate: 2.6, mag: 1, reload: 0,
    ult: { name: 'Crimson Tempest', desc: '8 seconds of wide, fast cuts that reach further and bleed twice as hard.', time: 8, range: 0, radius: 0, target: 'self' } },
  { name: 'Greatsword', short: 'GSW', price: 1800, range: 2.8, fire: 'melee', special: '+wider, +stagger', dmg: 100, rate: 0.85, mag: 1, reload: 0,
    ult: { name: 'Worldsplitter', desc: 'The blade raised, untouchable, then slammed into the ground: a shockwave every way round you, everything in it crushed, stunned and thrown back, then the cracked ground round the blade erupts.', time: 5, range: 0, radius: 0, target: 'self' } },
];

// What each is good for, as game.WeaponFor and docs/playing.md have it: the line a find's choice of two shows.
const GOOD_FOR = [
  'free, cheap to upgrade', 'stopping a crowd up close; weak at range', 'steady fire from the first round',
  'brutes, bosses, armour, a line of creeps', 'the most damage, once spun up', 'a whole pack at once',
  'four creeps a swing', 'fast cuts that bleed creeps out', 'slow blows that stun and shove a crowd',
];

function upgradeCost(price: number, level: number): number {
  return Math.round((60 + price * 0.25) * Math.pow(1.55, level));
}

function weaponDefs(): WeaponDef[] {
  return WEAPON_BASE.map((w, k) => {
    const costs: number[][] = [];
    const values: string[][] = [];
    for (let t = 0; t < 4; t++) {
      const c: number[] = [], v: string[] = [];
      for (let l = 0; l < 5; l++) c.push(upgradeCost(w.price, l));
      for (let l = 0; l <= 5; l++) {
        if (t === 0) v.push(`${Math.round(w.dmg * (1 + dmgLevel(w) * l))} dmg`);
        else if (t === 1) v.push(`${(w.rate * (1 + rateLevel(w) * l)).toFixed(1)}/s`);
        else if (t === 2) v.push(w.fire === 'melee' ? `${(w.range * (1 + 0.08 * l)).toFixed(1)} m reach` : `${Math.round(w.mag * (1 + 0.25 * l))} mag, ${(w.reload * (1 - 0.11 * l)).toFixed(1)}s reload`);
        else v.push(l === 0 ? 'base' : `${w.special} ×${l}`);
      }
      costs.push(c); values.push(v);
    }
    return { name: w.name, short: w.short, price: w.price, range: w.range, fire: w.fire, special: w.special, goodFor: GOOD_FOR[k] ?? '', costs, values, ult: w.ult, ...EVOLVE[k] };
  });
}

// The blades' arts, every weapon's two evolutions and what they cost, and the greatsword's
// Worldbreaker, word for word as internal/game's legend.go, gunevo.go and greatsword.go give
// them, so the armory lays out the real lengths: EvoCost is 1500 and twice a gun's price, 3000
// the crowbar's, 5000 a legendary's.
const evo = (cost: number, a: string, ad: string, b: string, bd: string): Partial<WeaponDef> =>
  ({ evoCost: cost, evolve: [{ name: a, desc: ad }, { name: b, desc: bd }] });
const EVOLVE: Partial<WeaponDef>[] = [
  evo(1500, 'Hand Cannon', 'Half the rate of fire for 2.4 times the damage, 4 tiles more reach and a stagger three times a hit\'s. One creep a round; the special track adds damage instead of pierce.',
    'Sixth Bullet', 'Every sixth round is a heavy one: triple damage, through everything in its line. A pair counts the rounds of both.'),
  evo(2000, 'Slug Gun', 'One slug in place of the load, carrying 55% of all its pellets\' damage: 16 tiles of reach, through four creeps, no falloff, still the long stun.',
    'Street Sweeper', 'A drum two and a half times the magazine, 60% more rate of fire, pellets 20% lighter.'),
  evo(2300, 'Armour Piercing', 'Rounds that ignore armour, an armoured wave\'s included, and go through two creeps more.',
    'Frenzy', 'Every kill gives back 8 rounds and 4% more rate of fire for 3 seconds, stacking to 40%.'),
  evo(2800, 'Anti-Materiel', '60% of the rate for 2.2 times the damage, through everything in its line, each hit tearing out 2% of its creep\'s health (half a percent of a boss\'s).',
    'Battle Rifle', '2.2 times the rate of fire and three times the magazine, at 60% of the damage.'),
  evo(4300, 'Hellfire', 'Twice the burn, and a burn from the first level; a creep that dies burning from it flares up, lighting those round it and the ground for 2 seconds.',
    'Suppressor', 'Each round slows its creep 4% more, to 40%, for 1.5 seconds; a boss half that.'),
  evo(5500, 'Napalm', 'Rockets that set what they burst on alight and leave the ground burning 4 seconds, for a quarter less damage.',
    'Tank Buster', 'Half the blast, but the creep it strikes takes 1.8 times the damage and loses half its armour for 5 seconds; it never hurts you.'),
  { art: { name: 'Home Run', desc: 'Wind the bar back over your shoulder, then one swing with everything behind it: triple damage across a wide arc, stunning, hurling what it hits tiles away.', range: 3, cool: 7 }, ...evo(3000, 'Bonebreaker', 'Every hit staggers twice as long and knocks its creep back, and Home Run swings all the way round you.',
    'Scrap King', 'Every kill with the bar pays half its bounty again and patches you up for 4% of your health, and Home Run is ready 3 seconds sooner.') },
  { legend: true, art: { name: 'Flash Draw', desc: 'A breath with the blade sheathed, then one drawn cut that carries you through every creep on the way to a point: triple damage, heavy bleed.', range: 7, cool: 6 }, ...evo(5000, 'Crimson Fang', 'Bleed builds 60% faster. Each burst of blood loss heals you and spatters bleed onto every creep near it, so one burst sets off the next.',
    'Moonlit Edge', 'Every swing looses a crescent of moonlight 5.5 tiles ahead through up to six creeps, and Flash Draw reaches 3 tiles further.') },
  { legend: true, art: { name: 'Skyfall', desc: 'Leap to a point, untouchable in the air, and bring the blade down on everything round it: a heavy blow that stuns and throws them back.', range: 7, cool: 9 }, ...evo(5000, 'Ashen Colossus', 'Every hit sets its creep burning, the follow-through leaves the ground on fire, and Skyfall lands in a ring of flame.',
    'Stormbreaker', 'Every swing throws lightning from what it hits to three more creeps, and Skyfall calls a thunderbolt down with it: wider, and stunning twice as long.'),
    breaker: { name: 'Worldbreaker', cost: 10000, desc: 'Worldsplitter\'s cracked ground closes in a shockwave 10 tiles round the blade, and every creep it catches carries a Tesla charge that leaps 5 times from creep to creep: 7 with Stormbreaker, 9 beside a Tesla coil; with Ashen Colossus each leap sets its creep burning. Needs every track full and an evolution.' } },
];

const ABILITIES: AbilityDef[] = [
  { name: 'Ultimate', key: 'Q', desc: "The equipped weapon's ultimate, charged by fighting.", target: 'point', range: 0, cool: [0], costs: [0], always: true },
  { name: 'Grenade', key: 'Shift', desc: 'Lobbed at a point, bursts after a moment. Bigger, harder and sooner each level; from level 4 it leaves the ground burning.', target: 'point', range: 12, radius: [3, 3.5, 4, 4.5, 5], cool: [8, 7, 6, 5.5, 5], costs: [200, 400, 700, 1100, 1600], always: false },
  { name: 'Dash', key: 'F', desc: 'A short burst of speed towards the target point.', target: 'point', range: 5, cool: [10, 8, 6], costs: [300, 600, 1000], always: false },
  { name: 'Airstrike', key: 'V', desc: 'Call in a bombing run on the target after 3 seconds.', target: 'point', range: 40, cool: [60, 50, 40], costs: [600, 1100, 1800], always: false },
];

// Blast radii of the abilities, for the area preview: grenade, napalm, airstrike.
export const ABILITY_RADIUS = [0, 3, 0, 7];
// Carpet bombing, as internal/game/carpet.go has it.
export const CARPET: CarpetDef = { level: 4, name: 'Carpet bombing', desc: 'Six blasts in a line through the marked point, rolling away from you.', blasts: 6, length: 30, near: 0.25 };

const up = (price: number) => [0, 1, 2, 3, 4].map((l) => Math.round(price * 0.8 * l));

// A turret's base numbers, as in internal/game/defs.go, and what its special track does.
interface TurretBase { dmg: number; rate: number; range: number; blast: number; slow: number; chains: number; pierce: number; salvo: number }
const TURRET_BASE: Record<number, TurretBase> = {
  5: { dmg: 11, rate: 4, range: 9, blast: 0, slow: 0, chains: 0, pierce: 0, salvo: 0 },
  6: { dmg: 60, rate: 0.6, range: 11, blast: 2.2, slow: 0, chains: 0, pierce: 0, salvo: 0 },
  7: { dmg: 3, rate: 1, range: 6, blast: 0, slow: 1.6, chains: 0, pierce: 0, salvo: 0 },
  8: { dmg: 36, rate: 1.2, range: 8, blast: 0, slow: 0, chains: 2, pierce: 0, salvo: 0 },
  9: { dmg: 150, rate: 0.35, range: 22, blast: 0, slow: 0, chains: 0, pierce: 1, salvo: 0 },
  10: { dmg: 45, rate: 0.5, range: 14, blast: 2, slow: 0, chains: 0, pierce: 0, salvo: 3 },
};

// turretStats applies track levels (damage, rate, range, special) the way the host does.
export function turretStats(kind: number, lv: ArrayLike<number>): TurretBase & { hop: number } {
  const b = TURRET_BASE[kind], sp = lv[3];
  const s = { ...b, dmg: b.dmg * (1 + 0.3 * lv[0]), rate: b.rate * (1 + 0.15 * lv[1]), range: b.range * (1 + 0.08 * lv[2]), hop: 3.5 };
  if (kind === 5 || kind === 9) s.pierce += sp;
  else if (kind === 6) s.blast += 0.3 * sp;
  else if (kind === 7) s.slow += 0.4 * sp;
  else if (kind === 8) { s.chains += 2 * sp; s.hop += 0.5 * sp; }
  else if (kind === 10) s.salvo += sp;
  return s;
}

function turretValue(kind: number, t: number, l: number): string {
  const lv = [0, 0, 0, 0]; lv[t] = l;
  const s = turretStats(kind, lv);
  if (t === 0) return `${Math.round(s.dmg)} dmg`;
  if (t === 1) return s.rate < 1 ? `every ${(1 / s.rate).toFixed(1)}s` : `${s.rate.toFixed(1)}/s`;
  if (t === 2) return `${s.range.toFixed(1)} range`;
  if (kind === 6) return `${s.blast.toFixed(1)} blast`;
  if (kind === 7) return `${Math.round((0.45 + 0.06 * l) * 100)}% slow`;
  if (kind === 8) return `${s.chains + 1} creeps, ${s.hop.toFixed(1)} jump`;
  if (kind === 10) return `${s.salvo} missiles`;
  return `${s.pierce} pierce`;
}

function turret(kind: number, d: Omit<StructDef, 'turret' | 'upgrade' | 'upgradable' | 'w' | 'h' | 'range'>): StructDef {
  const lvls = [0, 1, 2, 3, 4, 5];
  return {
    ...d, w: 1, h: 1, turret: true, upgradable: true, range: TURRET_BASE[kind].range,
    upgrade: lvls.slice(0, 5).map((l) => Math.round(d.price * 0.3 * Math.pow(1.5, l))),
    ranges: lvls.map((l) => turretStats(kind, [0, 0, l, 0]).range),
    values: [0, 1, 2, 3].map((t) => lvls.map((l) => turretValue(kind, t, l))),
  };
}

export const STRUCTS: StructDef[] = [
  { name: 'none', price: 0, hp: 0, w: 1, h: 1, range: 0, turret: false, key: '', desc: '', upgrade: [] },
  { name: 'Generator', price: 0, hp: 2500, w: 5, h: 5, range: 0, turret: false, key: '', desc: 'Powers the base. If it falls, the game is over.', upgrade: [] },
  { name: 'Armory', price: 0, hp: 1200, w: 3, h: 3, range: 0, turret: false, key: '', desc: 'Buy and upgrade weapons, gear and abilities here.', upgrade: [] },
  { name: 'Wall', price: 20, hp: 320, w: 1, h: 1, range: 0, turret: false, key: '1', desc: 'Blocks creeps; they have to break through.', upgrade: up(20), upgradable: true },
  { name: 'Gate', price: 45, hp: 320, w: 1, h: 1, range: 0, turret: false, key: '2', desc: 'Players walk through, creeps break it down.', upgrade: up(45), upgradable: true },
  turret(5, { name: 'Gun turret', price: 120, hp: 220, key: '3', desc: 'Fast single shots at the nearest creep.', special: '+1 pierce' }),
  turret(6, { name: 'Cannon', price: 240, hp: 280, key: '4', desc: 'Slow, heavy shells that burst on a crowd.', special: '+blast radius' }),
  turret(7, { name: 'Frost tower', price: 180, hp: 220, key: '5', desc: 'Pulses cold, slowing everything around it.', special: '+deeper slow' }),
  turret(8, { name: 'Tesla coil', price: 280, hp: 220, key: '6', desc: 'Lightning that jumps from creep to creep.', special: '+2 jumps, further' }),
  turret(9, { name: 'Sniper tower', price: 380, hp: 200, key: '7', desc: 'A slow, heavy round from far off at the toughest creep it can see, tearing out a share of its health: the boss killer.', special: '+1 pierce' }),
  turret(10, { name: 'Missile battery', price: 420, hp: 260, key: '8', desc: 'A salvo of rockets with a wide blast, each at a different creep, coming down only near it.', special: '+1 missile' }),
  { name: 'Bait pit', price: 250, hp: 300, w: 3, h: 3, range: 7, turret: false, floor: true, key: '9', desc: 'A pit of meat. When enough creeps come within reach it drags them all into a knot at its middle and holds them there for the cannons; then it recharges.', upgrade: up(250), upgradable: true },
  { name: 'Catapult pit', price: 450, hp: 300, w: 3, h: 3, range: 0, turret: false, floor: true, facing: true, air: 0.9, stun: 1, key: '0', desc: 'A sprung floor. It flings up to three small creeps on it the way it faces, set when it is placed, to fall hard (a share of their health) where they land, or to drown at once in water; brutes and bosses are too heavy.', upgrade: up(450), upgradable: true },
];

export const WEATHERS = [
  { name: 'Clear', info: '' },
  { name: 'Fog', info: 'you see far less; you and your turrets reach 25% less far; creeps notice you later' },
  { name: 'Heavy rain', info: 'harder to see; fire burns half as hot; creeps 8% slower' },
  { name: 'Storm', info: 'heavy rain, and lightning strikes creeps out in the open' },
  { name: 'Snow', info: 'creeps 6% slower, survivors 3% slower' },
  { name: 'Drizzle', info: 'a little harder to see; fire burns a little cooler' },
  { name: 'Thunder shower', info: 'light rain; now and then lightning strikes a creep in the open' },
  { name: 'Heavy snow', info: 'creeps 15% slower, survivors 8% slower' },
];

// The classes and their passives, as internal/game/roles.go has them (internal/web/roles_test.go
// holds the two to the same texts).
export const ROLES = [
  { name: 'paramedic', passive: 'revives in 40% less time' },
  { name: 'mechanic', passive: 'repairs 50% faster' },
  { name: 'hunter', passive: 'guns reach 10% further' },
  { name: 'student', passive: 'sprints 30% longer' },
  { name: 'builder', passive: 'builds for 15% less' },
  { name: 'nurse', passive: 'medkits heal 50%, carries 4' },
  { name: 'biker', passive: 'moves 8% faster' },
  { name: 'farmer', passive: '+20 max HP' },
  { name: 'ex-soldier', passive: 'reloads 15% faster' },
  { name: 'office worker', passive: '+10% gold from kills' },
];

export function demoWelcome(w: number, h: number): Welcome {
  return {
    t: 'welcome', proto: 4, version: 'demo', you: 0, w, h, seed: '424242', host: 'demo',
    hosting: true, hint: '', tickRate: DEMO_TICK_RATE, core: { x: w / 2, y: h / 2 }, openingReach: 16, buildRadius: 40,
    shopRadius: 4.5, maxLevel: 5, maxStructLevel: 5, repairCostPerHP: 0.1,
    tracks: ['damage', 'fire rate', 'handling', 'special'],
    turretTracks: ['damage', 'fire rate', 'range', 'special'],
    creeps: CREEPS, weapons: weaponDefs(),
    gear: [
      { name: 'Armor', info: '+25 max HP', costs: [90, 153, 260, 442, 752] },
      { name: 'Boots', info: '+8% speed', costs: [110, 187, 318, 540, 918] },
      { name: 'Vitamins', info: '+1.5 HP/s regen', costs: [130, 221, 376, 639, 1086] },
      { name: 'Scavenger', info: '+luck when searching', costs: [100, 170, 289, 491, 835] },
    ],
    abilities: ABILITIES, structs: STRUCTS, buildable: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    siteKinds: [{ name: 'Ruined house', search: 3 }, { name: 'Car wreck', search: 2 }, { name: 'Supply crate', search: 1.5 }, { name: 'Overrun outpost', search: 6 },
      { name: 'Pickup truck', search: 2.5 }, { name: 'Police cruiser', search: 2.5 }, { name: 'Ambulance', search: 3 }, { name: 'School bus', search: 4 }, { name: 'Army truck', search: 3.5 },
      { name: 'Gas station', search: 5 }, { name: 'Fuel pump', search: 0 }, { name: 'Fire engine', search: 3 }, { name: 'Armoured van', search: 4.5 },
      { name: 'Camper van', search: 3 }, { name: 'Motorbike', search: 1 }, { name: 'Crashed plane', search: 6 }, { name: 'Engine', search: 0 },
      { name: 'Church', search: 2.5 }, { name: 'Shrine', search: 6 }, { name: 'Military checkpoint', search: 4 }, { name: 'Cemetery', search: 5 },
      { name: 'Quarantine camp', search: 4 }, { name: 'Wrecked APC', search: 4 }, { name: 'Battle tank', search: 0 }, { name: 'Crashed helicopter', search: 4.5 },
      { name: 'Windmill', search: 0 },
      // The expanse's (protocol.ts SiteKind 26 to 38); the mast is switched on, not searched.
      { name: 'Military base', search: 7 }, { name: 'Freight wagon', search: 2.5 }, { name: 'Locomotive', search: 0 }, { name: 'Radio bunker', search: 5 },
      { name: 'Radio mast', search: 2.5 }, { name: 'Barn', search: 2 }, { name: 'Grain silo', search: 0 }, { name: 'Tractor', search: 0 },
      { name: "Hunter's cabin", search: 2 }, { name: 'Lookout tower', search: 0 }, { name: 'Excavator', search: 0 }, { name: 'Pylon', search: 0 },
      { name: 'Substation', search: 0 },
      // The deck's small places (protocol.ts SiteKind 39 to 42).
      { name: 'Boathouse', search: 2 }, { name: "Survivors' camp", search: 3 }, { name: 'Water tower', search: 0 }, { name: 'Pump hut', search: 1.5 },
      // The deck's later big places (protocol.ts SiteKind 43 to 55); the fair's generator is
      // switched on, not searched.
      { name: 'Scrapyard', search: 0 }, { name: 'Crane', search: 0 }, { name: 'Car stack', search: 1.5 }, { name: 'Yard office', search: 3 },
      { name: 'Fairground', search: 0 }, { name: 'Ferris wheel', search: 0 }, { name: 'Carousel', search: 0 }, { name: 'Booth', search: 1.5 },
      { name: 'Fair generator', search: 2 }, { name: 'Sawmill', search: 0 }, { name: 'Mill shed', search: 3 }, { name: 'Tool shed', search: 1.5 },
      { name: 'Log pile', search: 0 }],
    sites: [],
    difficulty: { id: 1, name: 'Normal' }, difficulties: ['Easy', 'Normal', 'Hard', 'Brutal'],
    weathers: WEATHERS,
    taunt: { cool: 12, radius: 12, time: 5 },
    medkit: { heal: 0.4, time: 3, max: 3, cost: 60 },
    flare: { time: 45, radius: 14, max: 3, cost: 100 },
    revive: { reach: 1.6, time: 2.5, hp: 0.4 },
    roles: ROLES,
  };
}

// #demo&blades: a blades game, its survivor still choosing. The crowbar, katana and greatsword
// (WEAPON_BASE 6, 7 and 8) as internal/game's mode.go offers them, with the ultimates
// abilities.go gives them in that mode (their arts and evolutions are every demo's, in EVOLVE),
// so the picker reads as it does in a real game.
export const START_BLADES = [6, 7, 8];
export function bladesWelcome(wd: Welcome): void {
  wd.mode = 'blades';
  wd.startBlades = START_BLADES;
  const [, kat, gsw] = START_BLADES.map((k) => wd.weapons[k]);
  kat.ult = { ...kat.ult, desc: '8 seconds of cutting half again as fast, every swing a sweep of blood 4.5 tiles out through up to eight creeps, building bleed twice as fast.' };
  gsw.ult = { ...gsw.ult, desc: 'Raise the blade, untouchable, and slam it into the ground: a shockwave 7 tiles every way round you, a crushing blow and a share of every creep\'s health, sundered to the full, stunned for seconds and thrown back if it lives; then the cracked ground round the blade erupts for 4. Nothing stops you till it closes.' };
}
