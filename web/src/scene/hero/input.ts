// What the page knows of a survivor this frame, read once from the frame the host sent and the
// view's own clocks (build spec 2.2, readInput). Every edge (a shot, a swing, an art, a hit, a
// throw, standing up) is timed here, so the moves only read.
import * as THREE from 'three/webgpu';
import { WEAPON_BASE, rateLevel } from '../../demo/defs';
import { ART_TIME, Art, CF_STRIKE, CF_WINDUP, Emote, type Frame, KATANA, Order, PF_ALIVE, PF_FIRING, PF_HURT, PF_RELOADING, type Player, TRACER_SHARD } from '../../protocol';
import { MOVES } from '../heroMoves';
import { clamp01, ease } from './port';
import type { HeroInput } from './types';

const CROWBAR = 6;

// A swing's interval (ms) for melee weapon w as p holds it, as the host times it
// (abilities.go playerStats): the weapon's rate, its rate track, a pair of katanas 1.7 times
// as fast (legend.go dualKatana), Berserk twice and Crimson Tempest half again, while the
// ultimate runs with that weapon in hand. 0 for a gun.
const DUAL_KATANA = 1.7, ULT_SWING: Record<number, number> = { [CROWBAR]: 2, [KATANA]: 1.5 };
export function swingLen(p: Player, w: number, dual: boolean): number {
  const d = WEAPON_BASE[w];
  if (!d || d.fire !== 'melee') return 0;
  const ult = p.buffLeft > 0 && p.buff === w + 1 && p.cur === w;
  return 1000 / (d.rate * (1 + rateLevel(d) * p.levels[w * 4 + 1]) * (dual && w === KATANA ? DUAL_KATANA : 1) * (ult ? ULT_SWING[w] ?? 1 : 1));
}

// A blow is heavy when it takes more than HEAVY_HP of the survivor's health, or slows them
// for HEAVY_SLOW seconds or more (stun.go playerSlow: a brute's, a mauler's, a boss's, a
// hurler's bone, a broodmother's bile); decided within HEAVY_MS of the hurt flag coming up,
// as the frames may bring the health down a frame after it.
const HEAVY_HP = 0.15, HEAVY_SLOW = 0.95, HEAVY_MS = 120;
// How near (tiles) a creep striking or winding up stands to be taken for the one that hit.
const HIT_REACH = 3.5;
const SPIT = 32;

// The frame the survivors are read from, for where a blow came from (main.ts sets it); null
// where there is none (the tests' bench).
let frame: Frame | null = null;
export function hitFrame(f: Frame | null): void { frame = f; }

// Where a blow on the survivor at x, y came from, as a world angle like aim; NaN when the page
// cannot tell. The host does not say who hit whom: the nearest creep within HIT_REACH striking
// this tick, else the nearest winding up, else a spit or a bone ending on them.
function hitFrom(x: number, y: number): number {
  const f = frame;
  if (!f) return NaN;
  for (const want of [CF_STRIKE, CF_WINDUP]) {
    let best = HIT_REACH * HIT_REACH, k = -1;
    for (let c = 0; c < f.nCreeps; c++) {
      if (!(f.cFlags[c] & want)) continue;
      const d = (f.cX[c] - x) ** 2 + (f.cY[c] - y) ** 2;
      if (d < best) { best = d; k = c; }
    }
    if (k >= 0) return Math.atan2(f.cY[k] - y, f.cX[k] - x);
  }
  for (let t = 0; t < f.nTracers; t++) {
    if ((f.tKind[t] === SPIT || f.tKind[t] === TRACER_SHARD) && (f.tX1[t] - x) ** 2 + (f.tY1[t] - y) ** 2 < 2.25) return Math.atan2(f.tY0[t] - y, f.tX0[t] - x);
  }
  return NaN;
}

// The edges' memory between frames, one per survivor: hp and slow the last frame's, hp0 the
// health before the last blow.
export interface InputState { inp: HeroInput; x: number; y: number; vx: number; vy: number; fresh: boolean; down: boolean; cool1: number; hurt: boolean; hp: number; hp0: number; slow: number }
export const inputState = (id: number): InputState => ({
  inp: {
    id, seed: (id * 2.39996) % (Math.PI * 2), arch: 0, now: 0, dt: 0, alive: true, downAt: -1e9, upAt: -1e9,
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), acc: new THREE.Vector3(), speed: 0, dist: 0, aim: 0, aimRate: 0,
    weapon: 0, evo: 0, tempered: false, dual: false, switchAt: -1e9, prevWeapon: -1, prevEvo: 0,
    firing: false, firedAt: -1e9, shotAt: -1e9, shotN: 0, burstN: 0,
    reloading: false, reloadAt: -1, reloadU: 0, reloadLen: 1.5, emptyReload: false,
    sprinting: false, winded: false, stamina: 1, hpFrac: 1, hurt: false, hurtAt: -1e9, hurtDir: NaN, heavyHit: false,
    stunned: false, held: false, airborne: false, flyAt: -1, aboard: false, fresh: true,
    order: 0, channel: 0, taunting: false, tauntAt: -1e9, tauntVariant: 0, tauntCut: false, throwAt: -1e9,
    swingAt: -1e9, swingN: -1, swingLen: 0, combo: 0, art: 0, artStart: 0, artEnd: -1e9, artWas: 0,
  },
  x: 0, y: 0, vx: 0, vy: 0, fresh: true, down: false, cool1: 0, hurt: false, hp: 1, hp0: 1, slow: 0,
});

// Reads player p at (x, y, aim) into s.inp at now (ms), dt seconds on.
export function readInput(s: InputState, p: Player, x: number, y: number, aim: number, weapon: number, evo: number, dual: boolean, now: number, dt: number): HeroInput {
  const i = s.inp, t = now / 1000;
  i.now = now; i.dt = dt;
  const alive = (p.flags & PF_ALIVE) !== 0;
  if (s.down && alive) i.upAt = now;
  // (first seen already down, it is lying there already: no fall)
  if (!s.down && !alive && !s.fresh) i.downAt = now;
  s.down = !alive;
  i.alive = alive;
  if (weapon !== i.weapon || evo !== i.evo) { i.prevWeapon = i.weapon; i.prevEvo = i.evo; i.switchAt = now; }
  i.weapon = weapon; i.evo = evo; i.tempered = (evo & 4) !== 0; i.dual = dual;
  i.aboard = p.aboard; i.stunned = p.stunned; i.sprinting = p.sprinting; i.winded = p.winded; i.stamina = p.stamina;
  i.hpFrac = p.maxHp > 0 ? p.hp / p.maxHp : 0;
  // Caught by a mauler or a goliath, or thrown: when the throw took them off their feet.
  i.held = alive && p.held; i.airborne = alive && p.airborne;
  if (!i.airborne) i.flyAt = -1;
  else if (i.flyAt < 0) i.flyAt = t;

  // A legendary's swings and weapon art, from the counters the frame carries: a new swing goes
  // on to the next cut of the combo if it came soon enough, else starts it over. An art is
  // timed here from when it was first seen, the frames' progress too coarse to fly by.
  const leg = alive && !i.held && !i.airborne && MOVES[weapon] !== undefined;
  if (leg) {
    if (i.swingN < 0) i.swingN = p.swings;
    if (p.art !== i.art) {
      if (p.art !== Art.None) i.artStart = now - p.artFrac * ART_TIME[p.art] * 1000;
      else { i.artEnd = now; i.artWas = i.art; i.swingN = p.swings; }
      i.art = p.art;
    }
    if (p.swings !== i.swingN) {
      i.swingN = p.swings;
      i.combo = now - i.swingAt < 1300 ? (i.combo + 1) % 3 : 0;
      i.swingAt = now;
    }
  } else { i.swingN = -1; if (weapon !== CROWBAR) i.art = Art.None; }
  // The swing's interval as the host times it (the crowbar's swing clock and the katana's cuts).
  i.swingLen = swingLen(p, weapon, dual);
  // The crowbar's Home Run, timed the same way.
  if (!leg && weapon === CROWBAR) {
    const a = alive ? p.art : Art.None;
    if (a !== i.art) {
      if (a === Art.HomeRun) i.artStart = now - p.artFrac * ART_TIME[Art.HomeRun] * 1000;
      else if (i.art === Art.HomeRun && alive) i.artEnd = now;
      i.art = a;
    }
  }

  // Velocity, smoothed over the frames' steps; a jump (respawn) starts afresh.
  i.fresh = s.fresh || Math.abs(x - s.x) + Math.abs(y - s.y) > 3;
  if (i.fresh) { s.x = x; s.y = y; s.vx = s.vy = 0; s.fresh = false; }
  const dx = x - s.x, dy = y - s.y;
  i.dist = Math.hypot(dx, dy);
  s.x = x; s.y = y;
  const ovx = s.vx, ovy = s.vy;
  if (dt > 0) { s.vx = ease(s.vx, dx / dt, 14, dt); s.vy = ease(s.vy, dy / dt, 14, dt); }
  i.pos.set(x, 0, y); i.vel.set(s.vx, 0, s.vy); i.speed = Math.hypot(s.vx, s.vy);
  i.acc.set(dt > 0 ? (s.vx - ovx) / dt : 0, 0, dt > 0 ? (s.vy - ovy) / dt : 0);
  i.aimRate = dt > 0 ? (aim - i.aim) / dt : 0; i.aim = aim;

  i.order = alive && (p.order === Order.Loot || p.order === Order.Revive) && p.channel > 0 ? (p.order === Order.Revive ? 2 : 1) : 0;
  i.channel = p.channel;
  const taunting = alive && p.emote === Emote.Taunt && p.emoteLeft > 0;
  if (taunting && !i.taunting) i.tauntAt = now;
  i.taunting = taunting;
  i.firing = alive && (p.flags & PF_FIRING) !== 0;
  if (i.firing) i.firedAt = now;
  i.reloading = alive && (p.flags & PF_RELOADING) !== 0;
  // How far through the reload: from the frame where the host sends it, else timed here from
  // its start at the weapon's own length (the bench's survivor reloads for ever).
  // A reload begun on an empty magazine (the slide or bolt locked back), else topped up.
  if (!i.reloading) i.reloadAt = -1; else if (i.reloadAt < 0) { i.reloadAt = now; i.emptyReload = p.ammo === 0; }
  i.reloadLen = WEAPON_BASE[weapon]?.reload || 1.5;
  i.reloadU = !i.reloading ? 0 : p.reload > 0 ? 1 - p.reload : ((now - i.reloadAt) / (1000 * i.reloadLen)) % 1;
  // A grenade thrown: its cooldown jumps up.
  if (alive && p.abCool[1] > s.cool1 + 0.5) i.throwAt = now;
  s.cool1 = p.abCool[1];
  // A blow: the hurt flag coming up. Where from, and whether heavy: the health it took, from
  // the health before it, or the slow it left, while it is still landing.
  const hurt = (p.flags & PF_HURT) !== 0;
  i.hurt = hurt && !s.hurt && alive;
  if (i.hurt) { i.hurtAt = now; i.hurtDir = hitFrom(x, y); i.heavyHit = false; s.hp0 = s.hp; }
  if (!i.heavyHit && now - i.hurtAt < HEAVY_MS && (s.hp0 - i.hpFrac > HEAVY_HP || (p.slow >= HEAVY_SLOW && p.slow > s.slow + 0.5))) i.heavyHit = true;
  s.hurt = hurt; s.hp = i.hpFrac; s.slow = p.slow;
  return i;
}

// The legendary's clocks this frame: the cut's progress and the moments after an art (-1 when
// none), the art's progress, and the crowbar's Home Run wind-up (hr) and swing (hs).
export interface BladeClock { su: number; after: number; artU: number; hr: number; hs: number }
export const HOME_SWING = 600;
export function bladeClock(i: HeroInput, o: BladeClock): BladeClock {
  const m = i.alive && !i.held && !i.airborne ? MOVES[i.weapon] : undefined, now = i.now;
  o.su = o.after = o.hr = o.hs = -1; o.artU = 0;
  if (m) {
    o.artU = i.art !== Art.None ? clamp01((now - i.artStart) / (ART_TIME[i.art] * 1000)) : 0;
    o.su = (now - i.swingAt) / (m.dur[i.combo] * (i.dual ? 0.7 : 1));
    if (o.su > 1 || i.art !== Art.None) o.su = -1;
    o.after = i.art === Art.None ? (now - i.artEnd) / (i.artWas === Art.Flash ? 700 : i.artWas === Art.Split ? 900 : 650) : -1;
    if (o.after > 1) o.after = -1;
  } else if (i.weapon === CROWBAR) {
    if (i.art === Art.HomeRun) o.hr = clamp01((now - i.artStart) / (ART_TIME[Art.HomeRun] * 1000));
    else if (now - i.artEnd < HOME_SWING) o.hs = (now - i.artEnd) / HOME_SWING;
  }
  return o;
}
