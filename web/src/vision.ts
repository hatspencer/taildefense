import { EffectKind, K_ARMORY, K_CORE, FLASH_CONE, PF_ALIVE, RIFLE, type Frame, TTrack, TURRET_TRACKS, type Welcome, Weather, sightMul, turretRange, walled } from './protocol';
import { survivorSight } from './sight';

// Fog of war: what the team sees right now, and what it has ever seen, per tile. Vision is
// shared: every survivor and every structure lights a disc around itself. The host sends
// every creep; this is what decides which of them the client shows.
//
// Walled sites, the houses and outposts with guards inside, are dark rooms: no sight from
// outside reaches past their walls, and one survivor inside lights the whole room. What is
// in there, and how many, stays unknown until someone goes in.

export class Vision {
  // 1 where someone sees the tile this frame.
  now: Uint8Array;
  // 1 where someone has ever seen it.
  seen: Uint8Array;
  // The same, leaving out what teammates light in thick fog: the minimap's, which must not
  // give away where they are (game-design.md, "Fog hides teammates").
  ownNow: Uint8Array;
  ownSeen: Uint8Array;
  // Bumped by an update that changes now or ownNow, and by the first one, for the views that
  // copy them. 0 until the first look.
  version = 0;
  // Per row of tiles: the version that last changed now there. seen changes only where now does.
  readonly rowAt: Int32Array;
  // now and ownNow four tiles to a word, and as they were before the update, to tell whether it
  // changed them.
  private words: Uint32Array;
  private ownWords: Uint32Array;
  private was: Uint32Array;
  private ownWas: Uint32Array;
  // The walled site each tile is inside, walls excluded, -1 for open ground.
  private room: Int16Array;
  // Per site: 1 once a survivor has been inside.
  entered: Uint8Array;
  private rooms: { x: number; y: number; w: number; h: number }[];
  private sites: Welcome['sites'];
  private foundSite: Uint8Array;
  // Per site: the version at which its tiles were last scanned and none was seen, so a site
  // still out in the dark is scanned once per update and not once per look.
  private missAt: Int32Array;

  constructor(readonly w: number, readonly h: number, wd: Welcome) {
    const words = Math.ceil((w * h) / 4);
    this.words = new Uint32Array(words); this.ownWords = new Uint32Array(words);
    this.was = new Uint32Array(words); this.ownWas = new Uint32Array(words);
    this.now = new Uint8Array(this.words.buffer, 0, w * h);
    this.seen = new Uint8Array(w * h);
    this.ownNow = new Uint8Array(this.ownWords.buffer, 0, w * h);
    this.rowAt = new Int32Array(h);
    this.room = new Int16Array(w * h).fill(-1);
    this.entered = new Uint8Array(wd.sites.length);
    this.foundSite = new Uint8Array(wd.sites.length);
    this.missAt = new Int32Array(wd.sites.length).fill(-1);
    this.sites = wd.sites;
    // At night the host keeps the ground the team has found, so a late joiner starts from it.
    if (wd.seen) {
      const b = atob(wd.seen);
      for (let i = 0; i < w * h && i >> 3 < b.length; i++) this.seen[i] = (b.charCodeAt(i >> 3) >> (i & 7)) & 1;
    }
    this.ownSeen = this.seen.slice();
    // The inside of the walls: the walls themselves show from outside like any ruin.
    this.rooms = wd.sites.map((s) => (walled(s.kind) ? { x: s.x + 1, y: s.y + 1, w: s.w - 2, h: s.h - 2 } : { x: 0, y: 0, w: 0, h: 0 }));
    this.rooms.forEach((s, i) => {
      for (let y = Math.max(0, s.y); y < Math.min(h, s.y + s.h); y++) this.room.fill(i, y * w + Math.max(0, s.x), y * w + Math.min(w, s.x + s.w));
    });
  }

  // Whether what is inside site i is known: always for open sites, for walled ones once
  // someone has been in.
  // Whether any of site i's ground has been seen; once it has, it stays found.
  found(i: number): boolean {
    if (this.foundSite[i]) return true;
    const s = this.sites[i];
    if (!s || this.missAt[i] === this.version) return false;
    for (let y = Math.max(0, s.y); y < Math.min(this.h, s.y + s.h); y++) {
      for (let x = Math.max(0, s.x); x < Math.min(this.w, s.x + s.w); x++) if (this.seen[y * this.w + x]) { this.foundSite[i] = 1; return true; }
    }
    this.missAt[i] = this.version;
    return false;
  }

  knows(i: number): boolean { return !(this.rooms[i]?.w > 0) || this.entered[i] === 1; }

  // fogged: thick fog, when only your own survivor and the structures light the minimap.
  // night: it is night now (Game.night, the host's World.Night): on hard and brutal, every
  // break is day.
  update(f: Frame, wd: Welcome, fogged: boolean, night: boolean): void {
    this.was.set(this.words); this.ownWas.set(this.ownWords);
    this.words.fill(0); this.ownWords.fill(0);
    // Fog shortens the guns, and it and rain shorten a survivor's sight more (weather.go).
    const mul = f.weather === Weather.Fog ? 1 - 0.25 * f.weatherAmt : 1, see = sightMul(f.weather, f.weatherAmt);
    // At night (hard and brutal) a survivor sees only a small pool round them: the dead are on
    // you before you know it. By day, and in goggles, they see as on easy and normal; a rifle's
    // scope sees twice as far, all round or along brutal's beam (sight.ts).
    const dark = wd.dark ?? 0, cone = wd.cone ?? 0;
    for (let i = 0; i < f.nPlayers; i++) {
      const p = f.players[i];
      const r = this.roomAt(p.x, p.y), own = !fogged || p.id === wd.you;
      if (r >= 0) { this.entered[r] = 1; this.lightRoom(r, own); }
      const alive = (p.flags & PF_ALIVE) !== 0, s = survivorSight(dark, cone, night, p.goggles, p.cur === RIFLE);
      this.disc(p.x, p.y, (alive ? s.all : 4) * see, r, own);
      if (alive && s.beam) this.cone(p.x, p.y, p.aim, s.beam * see, r, own);
    }
    for (let i = 0; i < f.nStructs; i++) {
      if (!f.sAlive[i]) continue;
      const d = wd.structs[f.sKind[i]];
      // The generator keeps the whole base in sight, whatever the difficulty; turrets see a
      // little past what they shoot, night or day; walls and gates see just over themselves.
      // On hard and brutal these follow the host's (discover.go), which decides what a shot
      // can find, by day as at night.
      const hard = !!wd.dark;
      const r = f.sKind[i] === K_CORE ? wd.buildRadius
        : d?.turret ? turretRange(d, f.sLv[i * TURRET_TRACKS + TTrack.Range], f.sEvo[i]) * mul + 2
        : f.sKind[i] === K_ARMORY ? (hard ? 7 : 9) : hard ? 2 : 3;
      this.disc(f.sX[i] + f.sW[i] / 2, f.sY[i] + f.sH[i] / 2, r, -1, true);
    }
    // A flare lights its ground whatever the hour and the weather, as the host's (flare.go), and
    // the minimap with it: it is where someone was, not where they are.
    for (let i = 0; i < f.nEffects; i++) {
      if (f.eKind[i] !== EffectKind.Flare) continue;
      const r = this.roomAt(f.eX[i], f.eY[i]);
      if (r >= 0) this.entered[r] = 1;
      this.disc(f.eX[i], f.eY[i], f.eR[i], r, true);
    }
    this.mark();
  }

  // Bumps the version if the update changed what is in sight, and marks the rows it changed.
  private mark(): void {
    const { w, h, words, was, ownWords, ownWas, rowAt } = this, next = this.version + 1;
    let changed = this.version === 0;
    for (let j = 0; j < words.length; j++) {
      if (words[j] !== was[j]) {
        changed = true;
        // A word can hold the end of one row and the start of the next.
        for (let y = Math.floor((j * 4) / w); y < h && y * w < j * 4 + 4; y++) rowAt[y] = next;
      } else if (ownWords[j] !== ownWas[j]) changed = true;
    }
    if (changed) this.version = next;
  }

  // Whether a point is in sight now; own: by what lights the minimap.
  sees(x: number, y: number, own = false): boolean {
    const tx = Math.floor(x), ty = Math.floor(y);
    return tx >= 0 && ty >= 0 && tx < this.w && ty < this.h && (own ? this.ownNow : this.now)[ty * this.w + tx] === 1;
  }

  private roomAt(x: number, y: number): number {
    const tx = Math.floor(x), ty = Math.floor(y);
    return tx >= 0 && ty >= 0 && tx < this.w && ty < this.h ? this.room[ty * this.w + tx] : -1;
  }

  private lightRoom(r: number, own: boolean): void {
    const s = this.rooms[r], { w, now, seen } = this;
    for (let y = Math.max(0, s.y); y < Math.min(this.h, s.y + s.h); y++) {
      const a = y * w + Math.max(0, s.x), b = y * w + Math.min(w, s.x + s.w);
      now.fill(1, a, b); seen.fill(1, a, b);
      if (own) { this.ownNow.fill(1, a, b); this.ownSeen.fill(1, a, b); }
    }
  }

  // Lights the flashlight's beam: open ground within r and FLASH_CONE of the aim, as
  // discover.go's lightCone.
  private cone(cx: number, cy: number, aim: number, r: number, inside: number, own: boolean): void {
    const { w, h, now, seen, room, ownNow, ownSeen } = this;
    const ax = Math.fround(Math.cos(aim)), ay = Math.fround(Math.sin(aim)), lim = Math.cos(FLASH_CONE);
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(h - 1, Math.floor(cy + r));
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(w - 1, Math.floor(cx + r));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = Math.hypot(dx, dy);
        if (d > r || dx * ax + dy * ay < lim * d) continue;
        const i = y * w + x;
        if (room[i] !== -1 && room[i] !== inside) continue;
        now[i] = 1; seen[i] = 1;
        if (own) { ownNow[i] = 1; ownSeen[i] = 1; }
      }
    }
  }

  // Lights a disc of open ground, and of the room `inside` (-1: none) the source stands in.
  private disc(cx: number, cy: number, r: number, inside: number, own: boolean): void {
    const { w, h, now, seen, room, ownNow, ownSeen } = this;
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(h - 1, Math.floor(cy + r));
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy, span = Math.sqrt(Math.max(0, r * r - dy * dy));
      const x0 = Math.max(0, Math.floor(cx - span + 0.5)), x1 = Math.min(w - 1, Math.floor(cx + span - 0.5));
      for (let i = y * w + x0; i <= y * w + x1; i++) {
        if (room[i] !== -1 && room[i] !== inside) continue;
        now[i] = 1; seen[i] = 1;
        if (own) { ownNow[i] = 1; ownSeen[i] = 1; }
      }
    }
  }
}
