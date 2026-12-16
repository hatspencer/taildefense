// The moments, found in one place: each frame read against the last, as the sounds read it
// (sound/sound.ts). Plain data in, calls to emit out, so test/feelmoments.mts drives it with
// hand-made frames.
//
// What a moment can know, and what it cannot: the frame says what happened, rarely who did it.
// A shot, a crit and a blast carry no shooter, so crit and explosion are anyone's
// (their place lets a recipe's range keep the far ones quiet); nothing here guesses by who
// stands nearest. What is this player's own is read off their own counters: hp (hurt), alive
// (down, revived), kills (ownKill, which counts every kill credited to them, turrets' too),
// the ultimate's meter (ultimate), gold (goldGained), their levels (upgrade) and bosses (a
// heavier bossKill). A structure says its owner (structBuilt is heavier for one's own).
import { BlastKind, EvacStage, type Frame, K_CORE, PF_ALIVE, PF_CONNECTED, Phase, type Player, TURRET_TRACKS } from '../protocol';
import { Slots } from '../sound/slots';
import type { Moment } from './recipes';

export type Emit = (m: Moment, intensity: number, x?: number, y?: number) => void;

// The creep kinds that are bosses (internal/game/brood.go Boss: the abomination, the
// broodmother, the goliath).
const BOSS = new Set([5, 7, 10]);

// A blast kind's weight as an explosion, 0 for one that is not. A plain explosion and a Tank
// Buster's burst are none: they are a cannon's, a launcher's or a missile turret's every shot,
// and a few turrets would shake the view through the whole wave.
function blastWeight(k: number): number {
  switch (k) {
    case BlastKind.Airstrike: return 1.2;
    case BlastKind.Skyfall: return 0.9;
    case BlastKind.Overload: return 1;
    case BlastKind.Breaker: return 1.4;
    case BlastKind.Hulk: return 1.2;
    case BlastKind.Lightning: return 0.6;
    default: return 0;
  }
}

export class MomentReader {
  private primed = false;
  private phase = 0; private wasAlive = false; private seen = false;
  private hp = 0; private kills = 0; private bosses = 0; private ult = 0; private gold = 0; private ups = 0;
  private coreHp = -1;
  private slots = new Slots(TURRET_TRACKS);

  // reset: a welcome or a reconnect. The next frame is only remembered, so a page that joins
  // mid-game or comes back after a drop does not play everything that differs at once.
  reset(): void { this.primed = false; this.slots.reset(); this.coreHp = -1; }

  // read finds the moments between the last frame and f, for player you, and emits them; vx,
  // vy is the view's target, which picks the one blast of a frame that counts most here.
  read(f: Frame, you: number, vx: number, vy: number, emit: Emit): void {
    const me = f.player(you);
    if (this.primed) this.diff(f, me, vx, vy, emit);
    this.remember(f, me);
    this.primed = true;
  }

  private diff(f: Frame, me: Player | null, vx: number, vy: number, emit: Emit): void {
    // The phase: a wave starting (a boss wave heavier), cleared, or the game over.
    if (f.phase !== this.phase) {
      if (f.phase === Phase.Wave) emit('waveStart', f.wave > 0 && f.wave % 10 === 0 ? 1.5 : 1);
      else if (f.phase === Phase.Over) emit(me?.aboard && f.evac === EvacStage.Gone ? 'victory' : 'defeat', 1);
      else if (this.phase === Phase.Wave) emit('waveClear', 1);
    }

    // This player's own: only from a frame that had them too.
    if (me && this.seen && me.flags & PF_CONNECTED) {
      const alive = (me.flags & PF_ALIVE) !== 0;
      if (this.wasAlive && !alive && !me.aboard) emit('down', 1, me.x, me.y);
      else if (!this.wasAlive && alive) emit('revived', 1, me.x, me.y);
      else if (alive && me.hp < this.hp) emit('hurt', Math.min(1.5, 4 * (this.hp - me.hp) / Math.max(1, me.maxHp)), me.x, me.y);
      if (me.kills > this.kills) emit('ownKill', Math.min(2, 1 + 0.25 * (me.kills - this.kills - 1)), me.x, me.y);
      // Cast: the meter was full and is spent. A meter lost to going down is not a cast.
      if (alive && this.wasAlive && this.ult >= 1 && me.ult < 0.5) emit('ultimate', 1, me.x, me.y);
      if (me.gold > this.gold) emit('goldGained', Math.min(2, Math.max(0.1, (me.gold - this.gold) / 50)), me.x, me.y);
      if (upgrades(me) > this.ups) emit('upgrade', 1, me.x, me.y);
    }

    // Bosses dying where the page sees them: one moment a frame, heavier when the kill was ours.
    for (let i = 0; i < f.nDeaths; i++) {
      if (!BOSS.has(f.dKind[i])) continue;
      emit('bossKill', me && this.seen && me.bosses > this.bosses ? 1.5 : 1, f.dX[i], f.dY[i]);
      break;
    }

    // Blasts: the explosion that counts most at the view (weight over distance), the nearest
    // crit.
    let bx = 0, by = 0, bw = 0, best = 0, cx = 0, cy = 0, cd = Infinity;
    for (let i = 0; i < f.nBlasts; i++) {
      const k = f.bKind[i], x = f.bX[i], y = f.bY[i], d = Math.hypot(x - vx, y - vy);
      if (k === BlastKind.Crit) { if (d < cd) { cd = d; cx = x; cy = y; } continue; }
      const w = blastWeight(k);
      if (w > 0 && w / (1 + d / 10) > best) { best = w / (1 + d / 10); bw = w; bx = x; by = y; }
    }
    if (bw > 0) emit('explosion', bw, bx, by);
    if (cd < Infinity) emit('crit', 1, cx, cy);

    // Structures: one of each moment a frame, the first in the list (one's own first for a build).
    const m = this.slots;
    let built = -1, builtMine = false, hurt = -1, hurtBy = 0, lost = -1, ups = -1;
    for (let i = 0; i < f.nStructs; i++) {
      if (f.sKind[i] === K_CORE) {
        // Intensity 1 is a twentieth of its health in one frame.
        if (f.sAlive[i] && this.coreHp >= 0 && f.sHp[i] < this.coreHp) {
          atStruct(f, i, 'coreHurt', Math.min(1.5, Math.max(0.3, 20 * (this.coreHp - f.sHp[i]) / Math.max(1, f.sMaxHp[i]))), emit);
        }
        continue;
      }
      const mine = !!me && f.sOwner[i] === me.id;
      if (m.built(f, i)) { if (built < 0 || (mine && !builtMine)) { built = i; builtMine = mine; } continue; }
      if (!m.held(f, i)) continue;
      if (!f.sAlive[i]) { if (f.sGhost[i] && lost < 0) lost = i; continue; }
      // As the float32 the last one was kept in, or the rounding alone reads as a hit.
      const frac = Math.fround(f.sHp[i] / Math.max(1, f.sMaxHp[i]));
      if (frac < m.hpFrac[i] && m.hpFrac[i] - frac > hurtBy) { hurt = i; hurtBy = m.hpFrac[i] - frac; }
      if (mine && m.levelOf(f, i) > m.level[i] && ups < 0) ups = i;
    }
    if (built >= 0) atStruct(f, built, 'structBuilt', builtMine ? 1 : 0.5, emit);
    if (hurt >= 0) atStruct(f, hurt, 'structHurt', Math.min(1, 5 * hurtBy), emit);
    if (lost >= 0) atStruct(f, lost, 'structLost', 1, emit);
    if (ups >= 0) atStruct(f, ups, 'upgrade', 1, emit);
  }

  private remember(f: Frame, me: Player | null): void {
    this.phase = f.phase;
    this.seen = !!me;
    if (me) {
      this.wasAlive = (me.flags & PF_ALIVE) !== 0;
      this.hp = me.hp; this.kills = me.kills; this.bosses = me.bosses; this.ult = me.ult; this.gold = me.gold;
      this.ups = upgrades(me);
    }
    this.coreHp = -1;
    for (let i = 0; i < f.nStructs; i++) if (f.sAlive[i] && f.sKind[i] === K_CORE) { this.coreHp = f.sHp[i]; break; }
    this.slots.remember(f);
  }
}

function atStruct(f: Frame, i: number, m: Moment, v: number, emit: Emit): void {
  emit(m, v, f.sX[i] + f.sW[i] / 2, f.sY[i] + f.sH[i] / 2);
}

// upgrades counts what this player has raised for themselves: weapon tracks, evolutions, gear
// and abilities. A purchase of a weapon is not an upgrade.
function upgrades(p: Player): number {
  let n = 0;
  for (let i = 0; i < p.levels.length; i++) n += p.levels[i];
  for (let i = 0; i < p.evo.length; i++) n += p.evo[i];
  for (let i = 0; i < 4; i++) n += p.gear[i] + p.abLevel[i];
  return n;
}
