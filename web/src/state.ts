import { type AckMsg, EvacStage, evacUncalled, radioEvac, Frame, opening, K_GATE, MAX_CREEPS, type NetStatsMsg, PF_ALIVE, PF_FIRING, Phase, type Player, type Prices, RIFLE, Tile, type Welcome, Weather, decodeFrame } from './protocol';
import { type Me, Predictor, type World, Wrecks, canStand, tileBlocked } from './predict';
import { type Ground, Reach } from './mapwalk';
import { Vision } from './vision';

// Everything the client knows about the world: the current frame, and a short history of the
// creeps' and players' positions the page draws them from. Renderers read the r* arrays,
// indexed like the current frame.
// How long a ping stays on the map, in ms.
export const PING_LIFE = 5000;

// Motion is drawn a little in the past, at renderTime = now - delay, from the two snapshots
// either side of it, so a frame arriving late or several arriving together change nothing on
// screen as long as the delay covers them. Snapshots kept, per creep and player: the delay is
// at most DELAY_MAX, four and a half intervals at the host's 30 Hz, so six always bracket it.
const HIST = 6;
// The delay is the mean arrival interval plus twice the jitter, no less than a tick and no
// more than DELAY_MAX ms: past that the lag is felt more than a stutter would be. It moves
// toward that by at most DELAY_SLEW ms per ms, which slows or speeds the drawn world by 5%
// rather than jumping it.
const DELAY_MAX = 150, DELAY_SLEW = 0.05;
// Past the newest snapshot things go on along their last velocity for up to EXTRAP_MS, then
// stand: a guess longer than that is more often wrong than right.
const EXTRAP_MS = 100;
// When a frame moves where something is drawn (after a guess past the newest snapshot, or the
// oldest falling out of the history), the difference is carried and let go with this time
// constant in ms, so nothing snaps.
const BLEND_MS = 100;
// The timeline the snapshots are stamped on: each is due one mean interval after the last,
// pulled PLL_GAIN of the way to when it really came, so arrival jitter does not become speed
// jitter. The mean and the jitter (mean |arrival - due|) are running averages with these gains.
// A frame over RESYNC_MS off its due time (a stall, a background tab) restarts the timeline.
const MEAN_GAIN = 0.05, PLL_GAIN = 0.1, JIT_GAIN = 0.1, RESYNC_MS = 250;

// Where renderTime falls among the snapshots: between lo and lo + 1 at frac, or ext ms past
// the newest (top); inv is 1 / the newest pair's spacing, for the velocity.
class Bracket { lo = 0; top = 0; frac = 0; ext = 0; inv = 0 }

// The evac Huey where the timeline has it: on once there is any, done once renderTime is past
// the last frame it flew in; x, y on the map, alt 0 on the pad to 1 at cruise, yaw as the frame's
// (+x towards +y), unwrapped.
export interface EvacPose { on: boolean; done: boolean; x: number; y: number; alt: number; yaw: number }
// A jump of more than this many tiles between two frames starts the Huey's history over.
const EVAC_JUMP = 8;

export class Game {
  welcome: Welcome | null = null;
  tiles = new Uint8Array(0);
  w = 0; h = 0;
  // Struct id + 1 per tile, 0 for none.
  structAt = new Int32Array(0);
  structsVersion = 0;
  terrainVersion = 0;

  cur = new Frame();
  private back = new Frame();
  // Starts at 1 so a never-seen id (seen 0) is never taken for one seen last frame.
  frames = 1;
  // When the newest frame came, and the mean time between frames (clamped, for the debug line).
  frameAt = 0;
  interval = 50;
  // How far in the past motion is drawn, in ms, and what it is moving toward.
  delay = 50;
  delayGoal = 50;
  // The running mean frame interval and arrival jitter behind it, in ms.
  meanInterval = 50;
  jitter = 0;
  // The last round trip to the host in ms, and its running average; NaN before the first.
  rtt = NaN;
  rttAvg = NaN;
  // The latest ack of this page's commands (see AckMsg), and the latest netstats; null before
  // the first. The demo host sends neither.
  ack: AckMsg | null = null;
  netStats: NetStatsMsg | null = null;

  // The snapshot timeline: the newest snapshot's serial (0 before any), and each kept one's
  // stamp in performance.now() ms, by serial % HIST.
  private snap = 0;
  private stamps = new Float64Array(HIST);
  private resync = true;
  private tickMs = 50;
  private drawnAt = 0;
  private brOld = new Bracket(); private brNew = new Bracket(); private brNow = new Bracket();
  // What sample() found.
  private sx = 0; private sy = 0;

  // Per creep id: positions by id * HIST + serial % HIST, the serial its unbroken history
  // starts at, and the carried difference being let go.
  private hx = new Float32Array(MAX_CREEPS * HIST); private hy = new Float32Array(MAX_CREEPS * HIST);
  private since = new Uint32Array(MAX_CREEPS);
  private ex = new Float32Array(MAX_CREEPS); private ey = new Float32Array(MAX_CREEPS);
  private seen = new Uint32Array(MAX_CREEPS);
  private kindById = new Uint8Array(MAX_CREEPS);
  private hpById = new Uint8Array(MAX_CREEPS);
  heading = new Float32Array(MAX_CREEPS);
  flashUntil = new Float32Array(MAX_CREEPS);
  // Current creep index by id, -1 when absent.
  indexById = new Int32Array(MAX_CREEPS).fill(-1);

  // Interpolated, per index of the current frame.
  rx = new Float32Array(MAX_CREEPS);
  ry = new Float32Array(MAX_CREEPS);

  // Per player id, as for creeps, with the aim; pSeen is the snapshot serial last seen in.
  private phx = new Float32Array(256 * HIST); private phy = new Float32Array(256 * HIST); private pha = new Float32Array(256 * HIST);
  private pSince = new Uint32Array(256); private pSeen = new Uint32Array(256);
  private pex = new Float32Array(256); private pey = new Float32Array(256); private pea = new Float32Array(256);
  prx = new Float32Array(256); pry = new Float32Array(256); paim = new Float32Array(256);

  // The evac Huey on the same timeline: x, y, alt and its yaw (unwrapped, so it turns the short
  // way) by serial % HIST * 4, kept for the snapshots from evSince to evTop it was flying in.
  // evac is where interpolate() draws it: done once renderTime is past the last snapshot it
  // flew in, as it is once the host has it gone.
  private evh = new Float32Array(HIST * 4);
  private evSince = 0; private evTop = 0;
  evac: EvacPose = { on: false, done: false, x: 0, y: 0, alt: 0, yaw: 0 };

  private structSig = '';

  // The page's own survivor walking with WASD is drawn where predict.ts has them now, not
  // where the frames had them a delay ago; everything else stays interpolated.
  predict = new Predictor();
  // Whether the last interpolate() drew the hero predicted.
  predicted = false;
  private wrecks: Wrecks | null = null;
  private meView: Me = {
    x: 0, y: 0, stamina: 1, winded: false, slow: 0, buff: 0, buffLeft: 0, cur: 0, gear: [0, 0, 0, 0],
    alive: false, stunned: false, held: false, airborne: false, aboard: false, art: 0, look: 0,
  };
  private searched = (i: number) => this.cur.siteSearched(i);
  private passable = (k: number) => k === K_GATE || !!this.welcome?.structs[k]?.floor;
  private kindAt = (tx: number, ty: number) => { const s = this.structAtTile(tx, ty); return s >= 0 ? this.cur.sKind[s] : -1; };
  // What is in the hero's way, as the host's CanStand sees it: terrain, structures but gates and
  // traps, wrecks and standing pumps.
  private fence = { x: 0, y: 0, r: 0 };
  private walkWorld: World = {
    blocked: (tx, ty) => tileBlocked(this.tiles, this.w, this.h, tx, ty, this.kindAt, this.passable),
    wreck: (x, y) => this.wrecks?.at(x, y, this.searched) ?? false,
    weather: 0, amt: 0,
  };
  // What a walk ordered on the map stands on (mapwalk.ts), as the host's paths and CanStand see
  // it; mapReach keeps which open ground joins which.
  mapGround: Ground = {
    walkable: (tx, ty) => {
      if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h || this.tiles[ty * this.w + tx] >= Tile.Water) return false;
      const k = this.kindAt(tx, ty);
      return (k < 0 || k === K_GATE) && !this.walkWorld.wreck(tx + 0.5, ty + 0.5);
    },
    stand: (x, y) => canStand(this.walkWorld, x, y),
  };
  mapReach = new Reach();
  // Before wave 1, the opening's fence a walk stops at; null after.
  openingFence(): { x: number; y: number; r: number } | null { return this.walkWorld.fence ?? null; }

  // Fog of war, when the host plays with it: creeps out of the team's sight are dropped from
  // each frame as it arrives, so nothing downstream shows them. hiddenAt[id] is the frame
  // serial a creep was last dropped on, which tells a creep walking into the dark from one
  // that died.
  vision: Vision | null = null;
  // At night: someone has seen the helipad, and it stays on the map.
  private padSeen = false;
  // A lab view or the demo with &night: night from the first frame, whatever the phase.
  alwaysNight = false;
  hiddenAt = new Uint32Array(MAX_CREEPS);
  // Thermal vision: creeps out of the team's sight that an evolved rifle in a living survivor's
  // hands picks up within its range. They are left in the current frame past nCreeps, at
  // [nCreeps, nCreeps + nThermal), so what loops over the seen creeps (the minimap, sound, the
  // music's count) passes them by, and hiddenAt marks them hidden as before; the creeps'
  // renderer draws them all as red silhouettes, for the whole team. Only the carrier may shoot
  // what their own scope shows (the host's rule, internal/game/discover.go thermal and
  // hiddenTo), so those of them within this page's own survivor's scope (scoped) are targets
  // as seen creeps are: indexById finds them, and picking, the rings, the hovered or selected
  // one's bar and the creep panel reach past nCreeps for them. The rest stay indexById -1, and
  // a target that leaves the scope is dropped as one walking into the dark is. Whether a shot
  // gets there is the host's to say: a clear line, as for a creep in sight.
  nThermal = 0;
  private thId = new Uint16Array(MAX_CREEPS); private thX = new Float32Array(MAX_CREEPS); private thY = new Float32Array(MAX_CREEPS);
  private thKind = new Uint8Array(MAX_CREEPS); private thHp = new Uint8Array(MAX_CREEPS); private thFlags = new Uint8Array(MAX_CREEPS);
  private thTarget = new Uint8Array(MAX_CREEPS); private thFx = new Uint8Array(MAX_CREEPS);
  private thMine = new Uint8Array(MAX_CREEPS);
  private thSrc: number[] = [];

  // setLastWave follows the host extending the game; an endless game has no helipad.
  setLastWave(n: number): void {
    const w = this.welcome;
    if (!w) return;
    w.lastWave = n;
    if (n === 0) delete w.evac;
  }

  // setDifficulty follows the host changing the difficulty: night comes or goes with it, and
  // with night the sight the page keeps, and the armory's prices on it.
  setDifficulty(d: { id: number; name: string }, dark: number, cone = 0, prices?: Prices): void {
    const w = this.welcome;
    if (!w) return;
    w.difficulty = d;
    if (prices) {
      prices.weapons.forEach((p, i) => {
        const wd = w.weapons[i];
        if (!wd) return;
        wd.price = p.price; wd.costs = p.costs;
        if (p.evoCost !== undefined) wd.evoCost = p.evoCost;
      });
      prices.gear.forEach((c, i) => { if (w.gear[i]) w.gear[i].costs = c; });
      if (w.flare && prices.flare !== undefined) w.flare.cost = prices.flare;
      prices.abilities.forEach((c, i) => { if (w.abilities[i]) w.abilities[i].costs = c; });
    }
    if ((w.dark ?? 0) === dark && (w.cone ?? 0) === cone) return;
    // The host keeps the ground found from one night to the next and drops it with the day
    // (difficulty.go), so this does the same: the welcome's map is as old as the join.
    const old = w.dark ? this.vision : null;
    w.dark = dark; w.cone = cone;
    delete w.seen;
    this.vision = w.fogOfWar || w.dark ? new Vision(w.w, w.h, w) : null;
    if (old && dark && this.vision) { this.vision.seen.set(old.seen); this.vision.ownSeen.set(old.ownSeen); }
    this.hiddenAt.fill(0);
  }

  reset(w: Welcome): void {
    w.siteKinds ??= []; w.sites ??= []; w.weathers ??= [{ name: 'Clear', info: '' }];
    w.difficulties ??= ['Normal']; w.difficulty ??= { id: 0, name: 'Normal' };
    w.taunt ??= { cool: 12, radius: 12, time: 5 }; w.revive ??= { reach: 1.6, time: 2.5, hp: 0.4 };
    this.welcome = w;
    this.padSeen = false;
    this.w = w.w; this.h = w.h;
    this.vision = w.fogOfWar || w.dark ? new Vision(w.w, w.h, w) : null;
    this.hiddenAt.fill(0);
    this.frames++;
    this.seen.fill(0);
    this.pSeen.fill(0);
    this.evSince = this.evTop = 0;
    this.evac.on = this.evac.done = false;
    this.resync = true;
    this.tickMs = 1000 / (w.tickRate > 0 ? w.tickRate : 20);
    // A new session's timeline starts from its host's tick, not the last one's.
    this.interval = this.meanInterval = this.delay = this.delayGoal = this.tickMs;
    this.indexById.fill(-1);
    this.cur.nCreeps = 0; this.nThermal = 0; this.cur.nStructs = 0; this.cur.nPlayers = 0; this.cur.nSites = 0;
    this.structSig = '';
    this.predict.reset(w.tickRate);
    this.predicted = false;
    this.wrecks = new Wrecks(w.sites, w.w, w.h);
  }

  // onAck takes the host's ack of this page's commands.
  onAck(m: AckMsg): void {
    this.ack = m;
    this.predict.ack(m.seq, m.tick);
  }

  setTerrain(t: Uint8Array): void {
    this.tiles = t.slice();
    this.structAt = new Int32Array(this.w * this.h);
    this.terrainVersion++;
  }

  me(): Player | null {
    return this.welcome ? this.cur.player(this.welcome.you) : null;
  }

  // Thick fog: teammates drop off the map and their bars go, only the figures stay.
  // Pings the team placed in the last PING_LIFE ms, oldest first; at is performance.now().
  pings: { player: number; x: number; y: number; kind: number; at: number }[] = [];

  fogged(): boolean {
    return this.cur.weather === Weather.Fog && this.cur.weatherAmt > 0.4;
  }

  // Decodes a frame and advances the interpolation state. now is performance.now().
  applyFrame(buf: ArrayBuffer, now: number): Frame {
    decodeFrame(buf, this.back);
    return this.advance(now);
  }

  // The frame the next applyFrame decodes into. A test fills it and calls advance.
  get pending(): Frame { return this.back; }

  // Takes the frame in pending as the current one, arrived at now.
  advance(now: number): Frame {
    const prevTick = this.cur.tick;
    const f = this.back;
    this.back = this.cur;
    this.cur = f;
    this.frames++;
    const serial = this.frames;
    for (const g of f.pings) this.pings.push({ ...g, at: now });
    while (this.pings.length && (now - this.pings[0].at > PING_LIFE || this.pings.length > 24)) this.pings.shift();
    const contiguous = f.tick === prevTick + 1 || f.tick === prevTick;
    const backN = this.back.nCreeps + this.nThermal;
    this.nThermal = 0;
    if (this.vision && this.welcome) this.hideUnseen(f, serial);

    // The snapshot this frame becomes. Where things are drawn now is read against the old
    // history and the new, to carry over whatever the new one would move.
    const top = this.snap, next = top + 1, H = HIST;
    const rt = now - this.delay;
    this.bracket(rt, top, this.brOld);
    this.stamps[next % H] = this.arrive(now);
    this.snap = next;
    this.bracket(rt, next, this.brNew);
    const bo = this.brOld, bn = this.brNew, slot = next % H, prev = top % H;

    const prevIndex = this.indexById, hx = this.hx, hy = this.hy;
    for (let i = 0; i < backN; i++) prevIndex[this.back.cId[i]] = -1;
    for (let i = 0; i < f.nCreeps + this.nThermal; i++) {
      const id = f.cId[i], x = f.cX[i], y = f.cY[i], k = f.cKind[i], base = id * H;
      if (this.scoped(i)) prevIndex[id] = i;
      const known = this.seen[id] === serial - 1 && contiguous && this.kindById[id] === k;
      const dx = x - hx[base + prev], dy = y - hy[base + prev];
      if (known && dx * dx + dy * dy < 9) {
        this.sample(hx, hy, base, this.since[id], bo);
        const bx = this.sx, by = this.sy;
        hx[base + slot] = x; hy[base + slot] = y;
        this.sample(hx, hy, base, this.since[id], bn);
        this.ex[id] += bx - this.sx; this.ey[id] += by - this.sy;
        if (dx * dx + dy * dy > 1e-4) this.heading[id] = Math.atan2(dy, dx);
        if (f.cHp[i] < this.hpById[id]) this.flashUntil[id] = now + 90;
      } else {
        // New, back from the dark or a jump of three tiles or more: it starts here.
        hx[base + slot] = x; hy[base + slot] = y;
        this.since[id] = next;
        this.ex[id] = 0; this.ey[id] = 0;
        this.flashUntil[id] = 0;
        if (!known) this.heading[id] = Math.random() * Math.PI * 2;
      }
      this.kindById[id] = k; this.hpById[id] = f.cHp[i];
      this.seen[id] = serial;
    }

    const phx = this.phx, phy = this.phy, pha = this.pha;
    for (let i = 0; i < f.nPlayers; i++) {
      const p = f.players[i], id = p.id, base = id * H;
      const known = top > 0 && this.pSeen[id] === top && contiguous;
      // The dead lie where they fell: no gliding into it.
      const jump = !known || !(p.flags & PF_ALIVE) || Math.abs(p.x - phx[base + prev]) + Math.abs(p.y - phy[base + prev]) > 4;
      if (!jump) {
        this.sample(phx, phy, base, this.pSince[id], bo);
        const bx = this.sx, by = this.sy, ba = this.sampleAim(base, this.pSince[id], bo);
        phx[base + slot] = p.x; phy[base + slot] = p.y; pha[base + slot] = p.aim;
        this.sample(phx, phy, base, this.pSince[id], bn);
        this.pex[id] += bx - this.sx; this.pey[id] += by - this.sy;
        const da = ba - this.sampleAim(base, this.pSince[id], bn);
        this.pea[id] += Math.atan2(Math.sin(da), Math.cos(da));
      } else {
        phx[base + slot] = p.x; phy[base + slot] = p.y; pha[base + slot] = p.aim;
        this.pSince[id] = next;
        this.pex[id] = 0; this.pey[id] = 0; this.pea[id] = 0;
      }
      this.pSeen[id] = next;
    }

    // The evac Huey while it flies or stands on the pad. Its path is the host's smooth curve,
    // so a tick missed is no reason to start it over; a new evac or a jump is.
    if (f.evac === EvacStage.Inbound || f.evac === EvacStage.Landed || f.evac === EvacStage.Departing) {
      const eh = this.evh, o = slot * 4, p = prev * 4;
      const known = top > 0 && this.evTop === top && Math.abs(f.evacX - eh[p]) + Math.abs(f.evacY - eh[p + 1]) < EVAC_JUMP;
      let yaw = f.evacYaw;
      if (known) { const d = yaw - eh[p + 3]; yaw = eh[p + 3] + Math.atan2(Math.sin(d), Math.cos(d)); }
      eh[o] = f.evacX; eh[o + 1] = f.evacY; eh[o + 2] = f.evacAlt; eh[o + 3] = yaw;
      if (!known) this.evSince = next;
      this.evTop = next;
    }

    this.updateStructGrid();
    const me = this.me();
    if (me) {
      const v = this.meView;
      v.x = me.x; v.y = me.y; v.stamina = me.stamina; v.winded = me.winded; v.slow = me.slow;
      v.buff = me.buff; v.buffLeft = me.buffLeft; v.cur = me.cur; v.gear = me.gear;
      v.alive = (me.flags & PF_ALIVE) !== 0; v.stunned = me.stunned; v.held = me.held; v.airborne = me.airborne;
      v.aboard = me.aboard; v.art = me.art; v.look = me.look;
      this.walkWorld.weather = f.weather; this.walkWorld.amt = f.weatherAmt;
      // Before wave 1 the walk stops at the opening's fence, as the host's does.
      const wd = this.welcome;
      if (wd && wd.openingReach && opening(f)) {
        this.fence.x = wd.core.x; this.fence.y = wd.core.y; this.fence.r = wd.openingReach;
        this.walkWorld.fence = this.fence;
      } else this.walkWorld.fence = null;
      this.predict.frame(f.tick, v, this.walkWorld, now, f.pausedBy >= 0 || f.phase === Phase.Over);
    }
    return f;
  }

  // Stamps a frame arriving at now on the snapshot timeline and updates the delay's goal.
  private arrive(now: number): number {
    const top = this.snap;
    let st = now;
    if (top > 0 && !this.resync) {
      const last = this.stamps[top % HIST];
      const gap = Math.min(now - this.frameAt, RESYNC_MS);
      this.meanInterval = Math.min(RESYNC_MS, Math.max(10, this.meanInterval + (gap - this.meanInterval) * MEAN_GAIN));
      const due = last + this.meanInterval, dev = now - due;
      if (Math.abs(dev) <= RESYNC_MS) {
        st = due + dev * PLL_GAIN;
        this.jitter += (Math.abs(dev) - this.jitter) * JIT_GAIN;
      }
      st = Math.max(st, last + 1);
    }
    this.resync = false;
    this.frameAt = now;
    this.interval = Math.min(2.4 * this.tickMs, Math.max(0.6 * this.tickMs, this.meanInterval));
    this.delayGoal = Math.min(DELAY_MAX, Math.max(this.tickMs, this.meanInterval + 2 * this.jitter));
    return st;
  }

  // Finds where renderTime rt falls among the snapshots up to top.
  private bracket(rt: number, top: number, b: Bracket): void {
    const st = this.stamps, H = HIST;
    b.top = top; b.lo = top; b.frac = 0; b.ext = 0; b.inv = 0;
    if (top === 0) return;
    if (top > 1) { const d = st[top % H] - st[(top - 1) % H]; b.inv = d > 0 ? 1 / d : 0; }
    const tTop = st[top % H];
    if (rt >= tTop) { b.ext = Math.min(rt - tTop, EXTRAP_MS); return; }
    const oldest = Math.max(1, top - H + 1);
    for (let s = top - 1; s >= oldest; s--) {
      const t = st[s % H];
      if (rt >= t) { b.lo = s; b.frac = (rt - t) / (st[(s + 1) % H] - t); return; }
    }
    // Older than everything kept: the oldest stands.
    b.lo = oldest;
  }

  // One thing's position at bracket b, from its history at base, unbroken from serial since,
  // into sx, sy.
  private sample(hx: Float32Array, hy: Float32Array, base: number, since: number, b: Bracket): void {
    const H = HIST;
    let lo = b.lo, frac = b.frac;
    // Its history starts after renderTime: it stands where it was first seen until then.
    if (lo < since) { lo = since; frac = 0; }
    const a = base + lo % H;
    let x = hx[a], y = hy[a];
    if (lo === b.top) {
      if (b.ext > 0 && since < lo) {
        const p = base + (lo - 1) % H, k = b.ext * b.inv;
        x += (x - hx[p]) * k; y += (y - hy[p]) * k;
      }
    } else if (frac > 0) {
      const n = base + (lo + 1) % H;
      x += (hx[n] - x) * frac; y += (hy[n] - y) * frac;
    }
    this.sx = x; this.sy = y;
  }

  // A player's aim at bracket b, turning the short way round; it stands past the newest.
  private sampleAim(base: number, since: number, b: Bracket): number {
    const H = HIST, ha = this.pha;
    let lo = b.lo, frac = b.frac;
    if (lo < since) { lo = since; frac = 0; }
    const a0 = ha[base + lo % H];
    if (lo === b.top || frac <= 0) return a0;
    let d = ha[base + (lo + 1) % H] - a0;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return a0 + d * frac;
  }

  // How many guards site i has left; -1 while fog of war keeps that from the team, -2 at
  // night (hard and brutal), when nobody keeps count.
  guardsLeft(i: number): number {
    if (this.welcome?.dark) return -2;
    return this.vision && !this.vision.knows(i) ? -1 : this.cur.siteGuards(i);
  }

  // Whether it is night now, as the host's World.Night: on a difficulty with one (hard and
  // brutal), while a wave is fought, the evac flown and after the game. Every break is day,
  // the opening included: day sight, no flashlight, but ground nobody has seen stays unfound.
  night(): boolean {
    return !!this.welcome?.dark && (this.alwaysNight || this.cur.phase !== Phase.Build);
  }

  // Brutal's night: only what a survivor's pool and flashlight, the generator or a turret
  // lights right now shows; ground the team found before goes back to black once nobody is on
  // it. By day found ground shows as on hard.
  lightOnly(): boolean {
    return !!this.welcome?.cone && this.night();
  }

  // Whether site i is still out in the dark: at night, where the team has never been.
  // Whether the helipad shows, in the world and on the minimap: always by day; at night, where
  // it lies out past the generator's lights, once any of it has been seen or the Huey has come
  // down on it, as the host's PadKnown has it.
  padKnown(): boolean {
    const w = this.welcome, ev = w?.evac, v = this.vision;
    if (!ev) return false;
    const st = this.cur.evac;
    // A radio game's call says where the pad is (the host's PadFound).
    const known = radioEvac(w) ? EvacStage.Inbound : EvacStage.Landed;
    if (!w!.dark || !v || this.padSeen || st >= known && st <= EvacStage.Gone) return true;
    const x0 = Math.floor(ev.pad.x - ev.half), y0 = Math.floor(ev.pad.y - ev.half), n = ev.half * 2;
    for (let y = y0; y < y0 + n; y++) for (let x = x0; x < x0 + n; x++) if (v.seen[y * v.w + x]) return (this.padSeen = true);
    return false;
  }

  // Whether the map marks the helipad: once it is known, and in a radio game only once the
  // Huey is called to it. Until then the radio mast is the objective (mastMarked).
  padMarked(): boolean {
    const st = this.cur.evac;
    return this.padKnown() && (!radioEvac(this.welcome) || st >= EvacStage.Inbound && st <= EvacStage.Gone && !evacUncalled(this.welcome, this.cur));
  }

  // The radio mast the map marks while a radio game's radio is open, or null.
  mastMarked(): { x: number; y: number } | null {
    return this.cur.evac === EvacStage.Radio && this.cur.phase !== Phase.Over ? this.welcome?.evac?.mast ?? null : null;
  }

  unfound(i: number): boolean {
    return !!this.welcome?.dark && !!this.vision && !this.vision.found(i);
  }

  // Whether creep i of the current frame is a target for this page's survivor: any seen
  // creep, and past nCreeps one thermal vision shows within their own scope.
  scoped(i: number): boolean {
    const n = this.cur.nCreeps;
    return i < n || (i < n + this.nThermal && this.thMine[i - n] === 1);
  }

  private hideUnseen(f: Frame, serial: number): void {
    const v = this.vision!, wd = this.welcome!;
    // The frame's own phase, as night() has it once this frame is the current one.
    v.update(f, wd, this.fogged(), !!wd.dark && (this.alwaysNight || f.phase !== Phase.Build));
    // Who has thermal vision: a living survivor, not aboard the Huey, with an evolved rifle
    // (either branch) in hand, out to the rifle's reach as the host has it this tick (fog
    // shortens the guns). Neither evolution changes the rifle's reach (gunevo.go). The host's
    // thermal (internal/game/discover.go) is the same rule, and lets the whole team shoot what
    // it shows to its carrier alone: keep the two in step.
    const src = this.thSrc;
    src.length = 0;
    const reach = (wd.weapons[RIFLE]?.range ?? 28) * (f.weather === Weather.Fog ? 1 - 0.25 * f.weatherAmt : 1);
    let mine = -1;
    for (let i = 0; i < f.nPlayers; i++) {
      const p = f.players[i];
      if (!(p.flags & PF_ALIVE) || p.aboard || p.cur !== RIFLE || !p.evo[RIFLE]) continue;
      if (p.id === wd.you) mine = src.length;
      src.push(p.x, p.y);
    }
    const r2 = reach * reach;
    let n = 0, m = 0;
    for (let i = 0; i < f.nCreeps; i++) {
      if (!v.sees(f.cX[i], f.cY[i])) {
        this.hiddenAt[f.cId[i]] = serial;
        for (let j = 0; j < src.length; j += 2) {
          const dx = f.cX[i] - src[j], dy = f.cY[i] - src[j + 1];
          if (dx * dx + dy * dy > r2) continue;
          // Ours to shoot only if our own scope reaches it, not just another carrier's.
          const mx = mine < 0 ? 0 : f.cX[i] - src[mine], my = mine < 0 ? 0 : f.cY[i] - src[mine + 1];
          this.thMine[m] = mine >= 0 && mx * mx + my * my <= r2 ? 1 : 0;
          this.thId[m] = f.cId[i]; this.thX[m] = f.cX[i]; this.thY[m] = f.cY[i]; this.thKind[m] = f.cKind[i];
          this.thHp[m] = f.cHp[i]; this.thFlags[m] = f.cFlags[i]; this.thTarget[m] = f.cTarget[i]; this.thFx[m] = f.cFx[i];
          m++;
          break;
        }
        continue;
      }
      if (n !== i) {
        f.cId[n] = f.cId[i]; f.cX[n] = f.cX[i]; f.cY[n] = f.cY[i]; f.cKind[n] = f.cKind[i];
        f.cHp[n] = f.cHp[i]; f.cFlags[n] = f.cFlags[i]; f.cTarget[n] = f.cTarget[i]; f.cFx[n] = f.cFx[i];
      }
      n++;
    }
    f.nCreeps = n;
    for (let j = 0; j < m; j++) {
      const i = n + j;
      f.cId[i] = this.thId[j]; f.cX[i] = this.thX[j]; f.cY[i] = this.thY[j]; f.cKind[i] = this.thKind[j];
      f.cHp[i] = this.thHp[j]; f.cFlags[i] = this.thFlags[j]; f.cTarget[i] = this.thTarget[j]; f.cFx[i] = this.thFx[j];
    }
    this.nThermal = m;
    n = 0;
    for (let i = 0; i < f.nDeaths; i++) {
      if (!v.sees(f.dX[i], f.dY[i])) continue;
      f.dX[n] = f.dX[i]; f.dY[n] = f.dY[i]; f.dKind[n] = f.dKind[i];
      n++;
    }
    f.nDeaths = n;
  }

  // Public for the lab, which lays its own structures into the frame.
  updateStructGrid(): void {
    const f = this.cur;
    // A cheap signature of what is standing where; levels and hp do not matter here.
    let sig = '' + f.nStructs;
    let hsh = 0;
    for (let i = 0; i < f.nStructs; i++) {
      hsh = (Math.imul(hsh, 31) + (f.sAlive[i] ? f.sKind[i] * 7919 + f.sX[i] * 131 + f.sY[i] : 1) + f.sLevel[i] * 17 + (f.sOwner[i] + 1) * 3 + f.sOpen[i] * 5 + f.sEvo[i] * 11) | 0;
    }
    sig += ':' + f.tier;
    sig += ':' + hsh;
    if (sig === this.structSig || this.structAt.length === 0) return;
    this.structSig = sig;
    this.structsVersion++;
    const g = this.structAt, w = this.w;
    g.fill(0);
    for (let i = 0; i < f.nStructs; i++) {
      if (!f.sAlive[i]) continue;
      for (let y = f.sY[i]; y < f.sY[i] + f.sH[i]; y++) for (let x = f.sX[i]; x < f.sX[i] + f.sW[i]; x++) {
        if (x < w && y < this.h) g[y * w + x] = i + 1;
      }
    }
  }

  // Draws the creeps and players at renderTime, now - delay, into rx/ry and prx/pry/paim.
  interpolate(now: number): void {
    const dt = this.drawnAt > 0 ? Math.min(100, Math.max(0, now - this.drawnAt)) : 0;
    this.drawnAt = now;
    const step = dt * DELAY_SLEW;
    this.delay += Math.min(step, Math.max(-step, this.delayGoal - this.delay));
    const b = this.brNow;
    this.bracket(now - this.delay, this.snap, b);
    const k = Math.exp(-dt / BLEND_MS), H = HIST;
    const f = this.cur, ex = this.ex, ey = this.ey;
    for (let i = 0; i < f.nCreeps + this.nThermal; i++) {
      const id = f.cId[i];
      this.sample(this.hx, this.hy, id * H, this.since[id], b);
      ex[id] *= k; ey[id] *= k;
      this.rx[i] = this.sx + ex[id];
      this.ry[i] = this.sy + ey[id];
    }
    for (let i = 0; i < f.nPlayers; i++) {
      const id = f.players[i].id;
      this.sample(this.phx, this.phy, id * H, this.pSince[id], b);
      this.pex[id] *= k; this.pey[id] *= k; this.pea[id] *= k;
      this.prx[id] = this.sx + this.pex[id];
      this.pry[id] = this.sy + this.pey[id];
      this.paim[id] = this.sampleAim(id * H, this.pSince[id], b) + this.pea[id];
    }
    this.sampleEvac(b);
    this.drawMe(now);
  }

  // The evac Huey at bracket b, into evac. Past its newest snapshot it goes on along its last
  // step as the rest do while the frames still have it flying, and stands once they have not.
  private sampleEvac(b: Bracket): void {
    const top = this.evTop, r = this.evac, eh = this.evh, H = HIST;
    r.on = top > 0;
    if (!r.on) return;
    let lo = b.lo, frac = b.frac, ext = top === b.top ? b.ext : 0;
    r.done = lo >= top && top < b.top;
    if (lo >= top) { lo = top; frac = 0; }
    if (lo < this.evSince) { lo = this.evSince; frac = 0; ext = 0; }
    const a = (lo % H) * 4, n = ((lo + 1) % H) * 4, p = ((lo - 1) % H) * 4;
    const k = frac > 0 ? frac : lo === top && lo > this.evSince ? -ext * b.inv : 0;
    const other = frac > 0 ? n : p;
    r.x = eh[a] + (eh[other] - eh[a]) * k;
    r.y = eh[a + 1] + (eh[other + 1] - eh[a + 1]) * k;
    r.alt = Math.max(0, eh[a + 2] + (eh[other + 2] - eh[a + 2]) * k);
    r.yaw = eh[a + 3] + (eh[other + 3] - eh[a + 3]) * k;
  }

  // Puts the page's own survivor where prediction has them, easing over from the interpolated
  // view when it starts, and back when it ends.
  private drawMe(now: number): void {
    const me = this.me();
    if (!me) { this.predicted = false; return; }
    const id = me.id, p = this.predict;
    const lx = p.x, ly = p.y, la = p.aim;
    if (p.draw(now)) {
      if (!this.predicted) p.carry(this.prx[id] - p.x, this.pry[id] - p.y);
      this.prx[id] = p.x; this.pry[id] = p.y;
      // Shooting, the host turns the hero to the target; the frames say where.
      if (!(me.flags & PF_FIRING)) this.paim[id] = p.aim;
      this.predicted = true;
    } else if (this.predicted) {
      this.predicted = false;
      if (!p.lost && Math.abs(lx - this.prx[id]) + Math.abs(ly - this.pry[id]) < 1.5) {
        this.pex[id] += lx - this.prx[id]; this.pey[id] += ly - this.pry[id];
        const da = la - this.paim[id];
        this.pea[id] += Math.atan2(Math.sin(da), Math.cos(da));
        this.prx[id] = lx; this.pry[id] = ly; this.paim[id] = la;
      }
    }
  }

  tile(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 6;
    return this.tiles[y * this.w + x];
  }

  structAtTile(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return -1;
    return this.structAt[y * this.w + x] - 1;
  }
}
