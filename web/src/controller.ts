import * as THREE from 'three/webgpu';
import type { CameraRig } from './camera';
import { type CarpetDef, ALTAR_HANDS, artCooldown, canTake, dualIn, GREAT, KATANA, SMG, OWNED_WEAPONS, EvacStage, radioEvac, K_ARMORY, lootable, stickyKind, repairCost, sellValue, walled, type Command, Order, PF_ALIVE, PF_ARMORY, PF_CONNECTED, PF_READY, PF_RELOADING, Phase, PingKind, SiteKind, DEEPER_WINDOW, type SiteDef, siteX, siteY, Tile, K_CORE, K_GATE, K_SNIPER } from './protocol';
import type { Effects } from './scene/effects';
import { keyboard } from './keys';
import { coreRefusal, fixRefusal } from './hud/fixwait';
import { mapWalk, REFUSED } from './mapwalk';
import { structOnRay } from './pick';
import { RouteHold } from './routehold';
import { favouriteLine } from './sound/taunt';
import { TauntKey, tauntCmd } from './tauntkey';
import { SNIPER_DECK, SNIPER_HEAD_Y } from './scene/structs';

// A sniper tower's silhouette for picking: the lattice and sandbagged deck on its tile, then the
// rifle, which reaches past it, up to the top of the scope.
const SNIPER_TOP = SNIPER_HEAD_Y + 0.3;
const SNIPER_BANDS: [number, number][] = [[SNIPER_DECK + 0.16, 0.5], [SNIPER_TOP, 0.7]];
import type { LocalCue } from './sound/sound';
import type { Game } from './state';

export type Mode = { k: 'none' } | { k: 'ping' } | { k: 'ability'; slot: number } | { k: 'build'; kind: number };
// gun: a weapon on the ground, by its id.
type Pick = { t: 'creep' | 'struct' | 'hero' | 'site' | 'gun'; id: number } | null;

// One ability slot as the HUD shows it. For the ultimate (slot 0), charge is its meter, 0..1,
// running the seconds left of one going and ult the weapon whose ultimate it is; left and cool
// are 0.
interface AbilityInfo { name: string; desc: string; key: string; range: number; radius: number; cool: number; target: string; level: number; maxLevel: number; left: number; nextCost: number; charge: number; running: number; ult?: number }

// Ability slots, Overwatch style: the weapon's ultimate on Q, then the bought abilities, cast at
// the cursor the moment the key goes down, but for the grenade; WASD walks.
export const KEYS = ['Q', 'Shift', 'F', 'V'];

// The grenade aims first: Shift shows where it can land, a left-click throws, Esc or a
// right-click puts it away. Carpet bombing, the airstrike's last level, aims the same way, so
// its line is seen before it is called.
const AIMED = 1;
// F: the dash, or the weapon art of a legendary in hand.
const ART = 2;
// V: the airstrike.
const STRIKE = 3;

// Structures that stay picked after one is placed, so a line of them goes down click by click
// until Esc; anything else is placed once (Shift keeps it).

// How far E reaches for something to use when nothing is under the cursor, in tiles.
const USE_REACH = 4;
// How near the place just searched E searches it deeper (frame deeperSite).
const DEEPER_REACH = 3;
// Seconds after a search before E searches deeper: E pressed through the search does not by chance.
const DEEPER_SETTLE = 0.4;
const CRATE_REACH = 14; // tiles within which E walks to a supply crate
const LOOT_SEEK = 24; // tiles within which E twice walks to a loot site, about a screen's worth
const SEEK_PENDING = 1000; // ms a loot order just sent counts as on its way, until the host echoes it
// ms a placed build stands as a pending ghost while the host has yet to show it: about a
// round trip and the render delay, with room; past it the host must have refused it.
const BUILD_PENDING = 1000;

// ms within which a second press sells, or rebuilds all, what the first one asked about.
export const SELL_CONFIRM = 1500;

// A build sent to the host and not yet in a frame.
interface PendingBuild { kind: number; tx: number; ty: number; w: number; h: number; facing: number; at: number }
// What J, the HUD's taunt slot and the taunt wheel say with every taunt line turned off.
export const NO_TAUNT_LINES = 'no taunt lines on: turn some on in the launcher, Settings, TAUNTS';

// What the player is doing with the mouse, what is selected and hovered, and every action
// the input handlers and the HUD buttons can trigger.
export class Controller {
  mode: Mode = { k: 'none' };
  sel: Pick = null;
  hover: Pick = null;
  ground = new THREE.Vector3();
  groundOk = false;
  mx = -1; my = -1; mouseIn = false;
  shift = false;
  armoryOpen = false;
  // When G went down to drop the weapon in hand, 0 while it is up (input.ts).
  dropAt = 0;
  private sellArm = { s: -1, at: 0 }; // the structure askSell last asked about, and when
  private wasAtArmory = false;
  private sought = 0; // when E twice last sent the hero to a loot site
  // Set by walkToArmory: the window opens on arrival, but not for walking past the shop.
  private toArmory = false;
  private g1 = new THREE.Vector3();
  private g2 = new THREE.Vector3(); // the view ray at a sniper tower's top, which stands far over the rest
  onToast: (text: string, level: number) => void = () => {};
  onModeChange: () => void = () => {};
  // The local player's acts are answered on the page at once (a ring, a sound) rather than a
  // round trip later when the frame shows them; the host still decides. onCue plays the sound.
  // line: a taunt's line, picked on the wheel.
  onCue: (cue: LocalCue, x: number, y: number, key?: string, line?: number) => void = () => {};
  // Whether the evac Huey is flying off with the field report still to come (main.ts).
  leaving: () => boolean = () => false;
  pending: PendingBuild[] = [];
  // Where the hero was last sent from the map, and when: marked on the map while the walk lasts.
  mapDest: { x: number; y: number; at: number } | null = null;

  constructor(public game: Game, public send: (c: Command) => void, public rig: CameraRig, public fx: Effects) {}

  me() { return this.game.me(); }

  setMode(m: Mode): void {
    this.mode = m;
    document.body.classList.toggle('cur-target', m.k === 'ability');
    document.body.classList.toggle('cur-ping', m.k === 'ping');
    document.body.classList.toggle('cur-build', m.k === 'build');
    this.onModeChange();
  }

  cancel(): boolean {
    if (this.mode.k === 'none') return false;
    this.setMode({ k: 'none' });
    return true;
  }

  // --- picking ---

  updateMouse(w: number, h: number): void {
    if (!this.mouseIn) { this.groundOk = false; this.hover = null; return; }
    this.groundOk = this.rig.groundAt(this.mx, this.my, w, h, 0, this.ground) !== null;
    if (!this.groundOk) { this.hover = null; return; }
    this.rig.groundAt(this.mx, this.my, w, h, 1.2, this.g1);
    this.rig.groundAt(this.mx, this.my, w, h, SNIPER_HEAD_Y, this.g2);
    this.hover = this.pick();
  }

  // What is under the cursor: tested along the view ray between the ground and head height,
  // so tall things can be clicked on their top, not just at their feet.
  private pick(): Pick {
    const g = this.game, f = g.cur, wd = g.welcome;
    if (!wd) return null;
    const ax = this.g1.x, az = this.g1.z, bx = this.ground.x, bz = this.ground.z;
    const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1;
    const segDist = (x: number, z: number) => {
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
      const px = ax + dx * t - x, pz = az + dz * t - z;
      return Math.sqrt(px * px + pz * pz);
    };
    let best: Pick = null, bd = Infinity;
    const myId = wd.you;
    for (let i = 0; i < f.nPlayers; i++) {
      const p = f.players[i];
      // The living, and downed teammates (lying flat, so a little wider) to revive.
      const alive = (p.flags & PF_ALIVE) !== 0;
      if (!alive && (!(p.flags & PF_CONNECTED) || p.id === myId || p.aboard)) continue;
      const d = segDist(g.prx[p.id], g.pry[p.id]) / (alive ? 0.6 : 0.85);
      if (d < 1 && d < bd) { bd = d; best = { t: 'hero', id: p.id }; }
    }
    // A quick box test first: most creeps are nowhere near the ray. A creep just off the
    // cursor is remembered: next to a loot site it still wins over the site. Those thermal
    // vision shows (past nCreeps) are picked as the seen are when our own scope shows them
    // (state.ts scoped): the host lets the carrier shoot them.
    const minx = Math.min(ax, bx) - 3, maxx = Math.max(ax, bx) + 3, minz = Math.min(az, bz) - 3, maxz = Math.max(az, bz) + 3;
    let near: Pick = null, nd = Infinity;
    for (let i = 0; i < f.nCreeps + g.nThermal; i++) {
      if (!g.scoped(i)) continue;
      const x = g.rx[i], z = g.ry[i];
      if (x < minx || x > maxx || z < minz || z > maxz) continue;
      const r = (wd.creeps[f.cKind[i]]?.radius ?? 0.45) + 0.2;
      const d = segDist(x, z) / r;
      if (d < 1 && d < bd) { bd = d; best = { t: 'creep', id: f.cId[i] }; }
      if (d < nd) { nd = d; near = { t: 'creep', id: f.cId[i] }; }
    }
    if (best) return best;
    // Structures: the ordinary ones on their tile up to head height, and a sniper tower anywhere
    // on its silhouette, legs, deck and rifle, in front of whatever stands behind it.
    const gx = this.ground.x, gz = this.ground.z, ux = (this.g2.x - gx) / SNIPER_HEAD_Y, uz = (this.g2.z - gz) / SNIPER_HEAD_Y;
    const sid = structOnRay((y) => [gx + ux * y, gz + uz * y], (tx, tz) => g.structAtTile(tx, tz),
      (id) => (f.sKind[id] === K_SNIPER ? { cx: f.sX[id] + 0.5, cz: f.sY[id] + 0.5, bands: SNIPER_BANDS } : null), 1.2, SNIPER_TOP);
    if (sid >= 0) return { t: 'struct', id: sid };
    // Weapons on the ground, then loot sites; either gives way to a creep almost under the cursor.
    let gun = -1, gd = 0.8;
    for (const k of f.guns) {
      const d = segDist(k.x, k.y);
      if (d < gd) { gd = d; gun = k.id; }
    }
    if (gun >= 0) return near && nd < 1.6 ? near : { t: 'gun', id: gun };
    // Loot sites: anywhere inside a house, or near a car or crate along the ray.
    let site = -1, sd = 0.9;
    for (let i = 0; i < wd.sites.length; i++) {
      const s = wd.sites[i];
      if (!lootable(s.kind) || g.unfound(i)) continue;
      // The military base is picked at its armoury, not anywhere in its yard.
      if (s.kind === SiteKind.Base) {
        if (Math.abs(bx - s.sx) < 3.5 && Math.abs(bz - s.sy) < 3.5 && site < 0) site = i;
        continue;
      }
      if (walled(s.kind)) {
        if (bx >= s.x && bx < s.x + s.w && bz >= s.y && bz < s.y + s.h && site < 0) site = i;
        continue;
      }
      // The plane is picked anywhere along its hull.
      const d = s.kind === SiteKind.Plane ? Math.max(0, segDist(siteX(s), siteY(s)) - 4.5) : segDist(siteX(s), siteY(s));
      if (d < sd) { sd = d; site = i; }
    }
    if (site < 0) return null;
    // A guarded site can't be searched until its guards are dead, so a click near one means a
    // guard; any site gives way to a creep almost under the cursor.
    if (near && (nd < 1.6 || (f.siteGuards(site) > 0 && nd < 4))) return near;
    return { t: 'site', id: site };
  }

  // Selection still valid (the creep may have died)?
  validate(): void {
    const s = this.sel;
    if (!s) return;
    const f = this.game.cur;
    if (s.t === 'creep' && this.game.indexById[s.id] < 0) this.sel = null;
    else if (s.t === 'struct' && (s.id >= f.nStructs || !f.sAlive[s.id])) this.sel = null;
    else if (s.t === 'hero' && !f.player(s.id)) this.sel = null;
    else if (s.t === 'gun' && !f.guns.some((g) => g.id === s.id)) this.sel = null;
  }

  // What hovering a loot site says: its name and whether it can be searched yet (the HUD's
  // tag adds the guard count underneath).
  siteHint(i: number): string {
    const wd = this.game.welcome, s = wd?.sites[i];
    if (!s) return '';
    const name = wd.siteKinds[s.kind]?.name ?? 'Loot site';
    const f = this.game.cur;
    if (s.kind === SiteKind.Church) return `${name} · ${f.siteSearched(i) ? 'the bell is still swinging' : 'ring the bell: every creep on the map comes'}`;
    if (s.kind === SiteKind.Cemetery && !f.siteSearched(i)) return `${name} · rob the crypt, and the graves open`;
    if (s.kind === SiteKind.Mast) {
      // A radio game's mast, once the last wave is cleared, is where the evac is called from.
      const m = radioEvac(wd) ? wd.evac!.mast! : null;
      if (m && Math.abs(s.sx - m.x) < 1 && Math.abs(s.sy - m.y) < 1) {
        if (f.evac === EvacStage.Radio && f.phase !== Phase.Over) return `${name} · throw the switch: call the evac Huey to the helipad`;
        if (f.evac !== EvacStage.None) return `${name} · the evac is called`;
      }
      return `${name} · ${f.siteSearched(i) ? 'the set is still cooling' : 'throw the switch: a supply drop to the base, and the dead come to the mast'}`;
    }
    if (s.kind === SiteKind.Shrine && !f.siteSearched(i)) {
      // In a team its altar opens to two at once (internal/game/altar.go).
      const team = f.players.slice(0, f.nPlayers).filter((p) => p.flags & PF_CONNECTED), lone = team.find((p) => p.lone);
      if (lone) return `${name} · ${lone.id === wd?.you ? 'you wait' : `${lone.name} waits`} for another hand at the altar`;
      if (team.length >= ALTAR_HANDS) return `${name} · it takes two: kneel at the altar together`;
    }
    const wary = this.game.guardsLeft(i) === -2 ? (s.guard ?? 0) > 0 : f.siteGuards(i) > 0;
    return `${name} · ${f.siteSearched(i) ? 'searched' : wary ? 'search, if you dare' : 'search'}`;
  }

  // The downed teammate under the cursor that E would revive, or -1. For the
  // cursor and the HUD; only while alive myself and not in a targeting mode.
  reviveTarget(): number {
    const h = this.hover, me = this.me();
    if (h?.t !== 'hero' || this.mode.k !== 'none' || !me || !(me.flags & PF_ALIVE) || h.id === me.id) return -1;
    const p = this.game.cur.player(h.id);
    return p && !(p.flags & PF_ALIVE) && !p.aboard ? h.id : -1;
  }

  // Whether E now belongs to a revive: one under way, or a downed teammate right at hand. A
  // second E then must not send the hero off looting, which would drop the teammate.
  reviving(): boolean {
    const me = this.me();
    if (!me || !(me.flags & PF_ALIVE)) return false;
    return me.order === Order.Revive || this.nearestUsable(me.x, me.y, true)?.t === 'hero';
  }

  // Whether a taunt can be sent now: alive before the game is over, or a last word at the
  // evac (lastWord). Once the field report is up the host would still take one after an
  // evac: not sent. The taunt wheel neither opens nor stays open without it.
  canTaunt(): boolean {
    const me = this.me();
    if (!me) return false;
    return this.lastWord(me) || (!!(me.flags & PF_ALIVE) && this.game.cur.phase !== Phase.Over);
  }

  // J: a shout that pulls the creeps around. line is the one picked on the taunt wheel (from
  // 0) or the favourite, or none for the walk over the lines on (sound/taunt.ts).
  // With no line on, nothing is sent (a silent pull would spend the cooldown unheard): a word of
  // where to turn them on instead.
  taunt(line?: number): void {
    const me = this.me();
    if (!me || !this.canTaunt()) return;
    const cmd = tauntCmd(me.tauntLines, line);
    if (!cmd) { this.onToast(NO_TAUNT_LINES, 0); return; }
    const shout = this.lastWord(me);
    this.send(cmd);
    // Only when it will come off: a taunt still cooling is the host's to refuse, silently.
    if (me.tauntCool <= 0) {
      if (!shout) this.fx.ping(this.game.prx[me.id], this.game.pry[me.id], 0xff9040);
      this.onCue('taunt', me.x, me.y, undefined, line);
    }
  }

  // A double tap of J, or a click on the HUD's slot: the favourite line, or the walk with none
  // or with it off.
  tauntTwice(): void {
    this.taunt(favouriteLine(this.me()?.tauntLines ?? 0, this.game.welcome?.tauntFavourite));
  }

  // Whether my taunt now is the shout only, with no pull and no ring (internal/game
  // World.LastWord): aboard the evac Huey, down once it lifts off, and anyone while it flies
  // off after the game is over, until the field report comes up.
  private lastWord(me: { flags: number; aboard: boolean }): boolean {
    const f = this.game.cur;
    if (f.phase === Phase.Over) return f.evac === EvacStage.Gone && this.leaving();
    if (me.aboard) return true;
    return !(me.flags & PF_ALIVE) && f.phase === Phase.Evac && f.evac === EvacStage.Departing;
  }

  // --- clicks ---

  leftClick(alt = false): void {
    if (!this.groundOk) return;
    const x = this.ground.x, y = this.ground.z;
    if (alt || this.mode.k === 'ping') {
      this.pingAt(x, y);
      if (this.mode.k === 'ping' && !this.shift) this.setMode({ k: 'none' });
      return;
    }
    if (this.mode.k === 'ability') {
      this.castAt(this.mode.slot, x, y);
      this.setMode({ k: 'none' });
      return;
    }
    if (this.mode.k === 'build') {
      this.placeBuild(this.mode.kind, this.shift || stickyKind(this.mode.kind));
      return;
    }
    this.sel = this.hover?.t === 'site' || this.hover?.t === 'gun' ? null : this.hover;
    if (this.sel?.t === 'struct' && this.game.cur.sKind[this.sel.id] === K_ARMORY) this.openArmory(true);
  }

  // Right-click: on a creep, focus fire on it; elsewhere nothing. It also backs out of placing,
  // pinging or aiming an ability.
  rightClick(): void {
    if (this.cancel()) return;
    const me = this.me();
    if (!me || !(me.flags & PF_ALIVE)) return;
    if (this.hover?.t === 'creep') this.useAt(this.hover);
  }

  // What hovering a weapon on the ground says: what it is, its upgrades, who dropped it, and
  // whether E picks it up.
  gunHint(id: number): string {
    const g = this.game.cur.guns.find((k) => k.id === id), wd = this.game.welcome, me = this.me();
    if (!g || !wd) return '';
    const w = wd.weapons[g.kind];
    const name = `${w?.legend ? 'Legendary ' : ''}${w?.name ?? 'Weapon'}${g.evo && w?.evolve ? ` (${w.evolve[g.evo - 1]?.name})` : ''}`;
    const lv = g.lv.some((l) => l > 0) ? ' ' + g.lv.join('/') : '';
    const by = this.game.cur.player(g.by)?.name;
    const take = !me || canTake(me.owned, g.kind);
    return `${name}${lv}${by ? ` · ${by}'s` : ''} · ${!take ? 'you carry one' : me && me.owned & (1 << g.kind) ? g.kind === GREAT ? 'pick up: temper your greatsword' : `pick up: dual ${g.kind === KATANA ? 'katanas' : g.kind === SMG ? 'SMGs' : 'pistols'}` : 'pick up'}`;
  }

  // Why G can't drop the weapon in hand, said before the hold starts rather than after it
  // fills; '' when it can. The host checks again.
  dropRefusal(): string {
    const me = this.me();
    if (me && !(me.owned & OWNED_WEAPONS & ~(1 << me.cur)) && !dualIn(me.owned, me.cur)) return `the ${this.game.welcome?.weapons[me.cur]?.name ?? 'weapon'} is the only weapon you have`;
    return '';
  }

  // Puts the weapon in hand on the ground for a teammate, upgrades and all.
  dropWeapon(): void {
    const me = this.me();
    if (me && me.flags & PF_ALIVE) this.send({ op: 'drop', w: me.cur });
  }

  // E: whatever is right at hand comes first (a downed teammate, a weapon on the ground, a
  // loot site, a supply crate),
  // so a hero out looting searches the wreck beside them whatever is selected or under the
  // cursor. Then what is under the cursor (walking there first), then the nearest usable
  // thing (a damaged structure, the armory), then a supply crate further off. On a creep under
  // the cursor it focuses fire on it.
  interact(): void {
    const me = this.me();
    if (!me || !(me.flags & PF_ALIVE)) return;
    if (this.searchDeeper()) return;
    if (this.useAt(this.nearestUsable(me.x, me.y, true))) return;
    const close = this.nearestCrate(me.x, me.y, USE_REACH);
    if (close) { this.toCrate(close); return; }
    if (this.mouseIn && this.groundOk && this.useAt(this.hover)) return;
    if (this.useAt(this.nearestUsable(me.x, me.y))) return;
    const crate = this.nearestCrate(me.x, me.y, CRATE_REACH);
    if (crate) { this.toCrate(crate); return; }
    this.onToast('nothing to use here', 1);
  }

  // E right after a search, still by the place searched: search deeper, the same search
  // again, and loud (frame deeperSite). A downed teammate at hand comes first.
  searchDeeper(): boolean {
    const me = this.me(), s = this.deeperHere();
    // Not in the first moments: an E pressed on and on through the search asks for nothing.
    if (!me || !s || me.deeperLeft > DEEPER_WINDOW - DEEPER_SETTLE) return false;
    if (this.nearestUsable(me.x, me.y, true)?.t === 'hero') return false;
    this.toArmory = false;
    this.send({ op: 'deeper', site: me.deeperSite - 1 });
    this.fx.ping(siteX(s), siteY(s), 0xff8a3a);
    return true;
  }

  // The place just searched, while E would search it deeper: the window open, the hero
  // up and still by it.
  deeperHere(): SiteDef | undefined {
    const wd = this.game.welcome, me = this.me();
    if (!me || !(me.flags & PF_ALIVE) || me.deeperSite <= 0 || me.deeperLeft <= 0) return undefined;
    const s = wd?.sites[me.deeperSite - 1];
    return s && Math.hypot(siteX(s) - me.x, siteY(s) - me.y) <= DEEPER_REACH ? s : undefined;
  }

  // Picks weapon kind w of a choice of two found (frame offer).
  pickWeapon(w: number): void { this.send({ op: 'pickWeapon', w }); }

  // E once the evac Huey is down: the hero walks to it and gets aboard, wherever they are. A
  // downed teammate right at hand comes first, to be picked up and brought along.
  board(): boolean {
    const g = this.game, f = g.cur, ev = g.welcome?.evac, me = this.me();
    if (!ev || !me || !(me.flags & PF_ALIVE) || f.evac !== EvacStage.Landed) return false;
    if (this.nearestUsable(me.x, me.y, true)?.t === 'hero') return false;
    if (me.order !== Order.Board) this.send({ op: 'board' });
    this.toArmory = false;
    this.fx.ping(f.evacX, f.evacY, 0x50ff80);
    return true;
  }

  // E twice: the hero walks to the nearest unsearched loot site and searches it. Only one in
  // sight range and not still out in the dark, since sites are found by going out and looking.
  // A hero already off looting carries on, so spamming E doesn't restart a search, nor does
  // one just sent off whose order the host has yet to send back.
  seekLoot(): boolean {
    const g = this.game, f = g.cur, wd = g.welcome, me = this.me();
    if (!wd || !me || !(me.flags & PF_ALIVE)) return false;
    const now = performance.now();
    if (me.order === Order.Loot || now - this.sought < SEEK_PENDING) return true;
    let best = -1, bd = LOOT_SEEK;
    for (let i = 0; i < wd.sites.length; i++) {
      const s = wd.sites[i];
      if (f.siteSearched(i) || !lootable(s.kind) || g.unfound(i)) continue;
      const d = Math.hypot(siteX(s) - me.x, siteY(s) - me.y);
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0 || !this.useAt({ t: 'site', id: best })) return false;
    this.sought = now;
    return true;
  }

  private nearestCrate(x: number, y: number, reach: number): { x: number; y: number; d: number } | null {
    let best: { x: number; y: number; d: number } | null = null;
    for (const k of this.game.cur.crates) {
      const d = Math.hypot(k.x - x, k.y - y);
      if (d < (best?.d ?? reach)) best = { x: k.x, y: k.y, d };
    }
    return best;
  }

  // Walks up to a supply crate; standing by it opens it.
  private toCrate(c: { x: number; y: number; d: number }): void {
    this.toArmory = false;
    if (c.d > 1) this.moveTo(c.x, c.y);
  }

  // The nearest usable thing in reach; atHand keeps to downed teammates and loot sites.
  private nearestUsable(x: number, y: number, atHand = false): Pick {
    const g = this.game, f = g.cur, wd = g.welcome, me = this.me();
    if (!wd || !me) return null;
    let best: Pick = null, bd = USE_REACH;
    const take = (p: Pick, px: number, py: number, slack = 0) => {
      const d = Math.hypot(px - x, py - y) - slack;
      if (d < bd) { bd = d; best = p; }
    };
    for (let i = 0; i < f.nPlayers; i++) {
      const p = f.players[i];
      if (p.id !== me.id && !(p.flags & PF_ALIVE) && !p.aboard && p.flags & PF_CONNECTED) take({ t: 'hero', id: p.id }, g.prx[p.id], g.pry[p.id]);
    }
    for (let i = 0; i < wd.sites.length; i++) {
      // Guarded too: guards don't forbid a search, they only make it harder.
      const s = wd.sites[i];
      if (f.siteSearched(i) || !lootable(s.kind) || g.unfound(i)) continue;
      take({ t: 'site', id: i }, siteX(s), siteY(s));
    }
    // A weapon on the ground comes before a site beside it: it is the quicker grab.
    for (const k of f.guns) if (canTake(me.owned, k.kind)) take({ t: 'gun', id: k.id }, k.x, k.y, 0.5);
    if (atHand) return best;
    for (let s = 0; s < f.nStructs; s++) {
      if (!f.sAlive[s]) continue;
      const cx = f.sX[s] + f.sW[s] / 2, cy = f.sY[s] + f.sH[s] / 2, slack = Math.max(f.sW[s], f.sH[s]) / 2;
      const mine = f.sOwner[s] === me.id || f.sOwner[s] === -1;
      if (f.sKind[s] === K_ARMORY || f.sKind[s] === K_GATE || (mine && f.sHp[s] < f.sMaxHp[s])) take({ t: 'struct', id: s }, cx, cy, slack);
    }
    return best;
  }

  // Carries out E on one thing; false when there is nothing to do with it.
  private useAt(h: Pick): boolean {
    const me = this.me();
    const g = this.game, f = g.cur;
    if (!h || !me) return false;
    if (h.t === 'hero') {
      const p = f.player(h.id);
      if (!p || p.flags & PF_ALIVE || p.aboard || h.id === me.id) return false;
      this.toArmory = false;
      this.send({ op: 'revive', p: h.id });
      this.fx.ping(g.prx[h.id], g.pry[h.id], 0x50ff80);
      return true;
    }
    if (h.t === 'creep') {
      this.send({ op: 'attack', id: h.id });
      const i = g.indexById[h.id];
      if (i >= 0) this.fx.ping(g.rx[i], g.ry[i], 0xff4a3a);
      return true;
    }
    if (h.t === 'struct') {
      const s = h.id, kind = f.sKind[s];
      if (kind === K_ARMORY) {
        if (me.flags & PF_ARMORY) this.openArmory(!this.armoryOpen); else this.walkToArmory();
        return true;
      }
      if (kind === K_GATE) { this.swingGate(s); return true; }
      const mine = f.sOwner[s] === me.id || f.sOwner[s] === -1;
      if (!mine || f.sHp[s] >= f.sMaxHp[s]) return false;
      if (this.repairRefused(s)) return true;
      this.send({ op: 'repair', s });
      this.fx.ping(f.sX[s] + f.sW[s] / 2, f.sY[s] + f.sH[s] / 2, 0x40c0ff);
      return true;
    }
    if (h.t === 'gun') {
      const k = f.guns.find((g) => g.id === h.id);
      if (!k) return false;
      if (!canTake(me.owned, k.kind)) { this.onToast(`you already carry a ${g.welcome?.weapons[k.kind]?.name ?? 'weapon'} like it`, 2); return true; }
      this.toArmory = false;
      this.send({ op: 'pickup', id: h.id });
      this.fx.ping(k.x, k.y, 0xffd040);
      return true;
    }
    if (h.t === 'site' && !f.siteSearched(h.id)) {
      const s = g.welcome!.sites[h.id];
      this.toArmory = false;
      this.send({ op: 'loot', site: h.id });
      this.fx.ping(siteX(s), siteY(s), 0xffd040);
      return true;
    }
    return false;
  }

  medkit(): void {
    const me = this.me();
    if (!me || !(me.flags & PF_ALIVE)) return;
    this.send({ op: 'medkit' });
    // One in the bag and none already working, as the host wants; it may still refuse (full
    // health), and then the cue was a little early hope.
    if (me.medkits > 0 && me.heal <= 0) this.onCue('medkit', me.x, me.y);
  }

  // K: a flare at your feet.
  flare(): void {
    const me = this.me();
    if (me && me.flags & PF_ALIVE) this.send({ op: 'flare' });
  }

  // R: the hands go to the reload at once; the frame that starts it then stays quiet.
  reload(): void {
    const me = this.me();
    this.send({ op: 'reload' });
    if (me && me.flags & PF_ALIVE && me.cur < 6 && !(me.flags & PF_RELOADING) && me.ammo < me.mag) this.onCue('reload', me.x, me.y);
  }

  // Marks a spot for the whole team. Its meaning comes from what is under the cursor: a creep
  // is danger, an unsearched site loot, a structure "defend this", anything else "here".
  pingAt(x: number, y: number, fromMap = false): void {
    const h = fromMap ? null : this.hover, f = this.game.cur;
    let kind = PingKind.Here;
    if (h?.t === 'creep') {
      kind = PingKind.Danger;
      const i = this.game.indexById[h.id];
      if (i >= 0) { x = this.game.rx[i]; y = this.game.ry[i]; }
    } else if (h?.t === 'site' && !f.siteSearched(h.id)) {
      kind = PingKind.Loot;
      const s = this.game.welcome!.sites[h.id];
      x = siteX(s); y = siteY(s);
    } else if (h?.t === 'gun') {
      const k = f.guns.find((g) => g.id === h.id);
      if (k) { kind = PingKind.Loot; x = k.x; y = k.y; }
    } else if (h?.t === 'struct') {
      kind = PingKind.Defend;
      x = f.sX[h.id] + f.sW[h.id] / 2; y = f.sY[h.id] + f.sH[h.id] / 2;
    }
    this.send({ op: 'ping', x, y, kind });
  }

  moveTo(x: number, y: number): void {
    this.toArmory = false;
    this.mapDest = null;
    this.send({ op: 'move', x, y });
    this.fx.ping(x, y, 0x50ff70);
  }

  // A walk ordered on the map, by a double-click or a right-click: to the spot, or the nearest
  // ground within a couple of tiles of it, by a way the ground allows (mapwalk.ts). Refused
  // here at once when the page sees there is none, with the error toast; the host checks again
  // and has the last word. True when the walk was sent.
  walkMap(x: number, y: number): boolean {
    const g = this.game, me = this.me();
    if (!g.welcome || !me) return false;
    if (!(me.flags & PF_ALIVE)) { this.onToast('you are down', 2); return false; }
    const to = mapWalk(g.mapGround, g.mapReach, g.tiles, g.w, g.h, me.x, me.y, x, y, g.openingFence());
    if (typeof to === 'string') { this.onToast(REFUSED[to], 2); return false; }
    this.toArmory = false;
    this.send({ op: 'move', x, y, map: true });
    this.fx.ping(to.x, to.y, 0x50ff70);
    this.mapDest = { x: to.x, y: to.y, at: performance.now() };
    return true;
  }

  // The spot a walk ordered on the map is going to, while it lasts: until the hero is there,
  // down, or doing something else (WASD, another order, a refusal by the host).
  mapWalking(): { x: number; y: number } | null {
    const d = this.mapDest, me = this.me();
    if (!d) return null;
    const over = !me || !(me.flags & PF_ALIVE) || Math.hypot(me.x - d.x, me.y - d.y) < 0.6 ||
      (me.order !== Order.Move && performance.now() - d.at > SEEK_PENDING);
    if (over) this.mapDest = null;
    return this.mapDest;
  }

  armoryCenter(): { x: number; y: number } | null {
    const f = this.game.cur;
    for (let i = 0; i < f.nStructs; i++) if (f.sAlive[i] && f.sKind[i] === K_ARMORY) return { x: f.sX[i] + f.sW[i] / 2, y: f.sY[i] + f.sH[i] / 2 };
    return null;
  }

  // Walks to a free spot beside the armory, on the side facing the hero.
  walkToArmory(): void {
    const a = this.armoryCenter();
    if (!a || !this.walkBeside(a.x, a.y, Math.min((this.game.welcome?.shopRadius ?? 4) * 0.6, 2.2))) return;
    this.toArmory = true;
  }

  // Walks back to the generator, to a free spot beside it on the side facing the hero.
  walkToCore(): boolean {
    const c = this.game.welcome?.core;
    return !!c && this.walkBeside(c.x, c.y, 3.6);
  }

  // Walks to a free spot r from x,y on the hero's side, trying either way round.
  private walkBeside(cx: number, cy: number, r: number): boolean {
    const me = this.me();
    if (!me || !(me.flags & PF_ALIVE)) return false;
    let dx = me.x - cx, dy = me.y - cy;
    const d = Math.hypot(dx, dy) || 1;
    dx /= d; dy /= d;
    for (let k = 0; k < 8; k++) {
      const ang = Math.atan2(dy, dx) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.7;
      const x = cx + Math.cos(ang) * r, y = cy + Math.sin(ang) * r;
      const t = this.game.tile(Math.floor(x), Math.floor(y));
      if (t < Tile.Water && this.game.structAtTile(Math.floor(x), Math.floor(y)) < 0) { this.moveTo(x, y); return true; }
    }
    this.moveTo(cx + dx * r, cy + dy * r);
    return true;
  }

  // --- abilities ---

  ability(slot: number): AbilityInfo | null {
    const wd = this.game.welcome, me = this.me();
    if (!wd || !me) return null;
    const a = wd.abilities[slot];
    if (!a) return null;
    if (slot === 0) {
      // The ultimate of the weapon in hand, or of the one whose ultimate is running.
      const run = me.buff > 0 && me.buffLeft > 0 ? me.buff - 1 : me.cur;
      const u = wd.weapons[run]?.ult;
      if (!u) return null;
      return { name: u.name, desc: u.desc, key: a.key || KEYS[slot], range: u.range, radius: u.radius, cool: 0, target: u.target,
        level: Math.max(1, me.abLevel[0]), maxLevel: 1, left: 0, nextCost: 0, charge: me.ult, running: me.buff > 0 ? me.buffLeft : 0, ult: run };
    }
    const art = slot === ART ? wd.weapons[me.cur]?.art : undefined;
    if (art) {
      // A legendary in hand: F is its weapon art, always there, on its own cooldown. Moonlit
      // Edge draws 3 tiles further.
      const range = art.range + (me.cur === KATANA && me.evo[KATANA] === 2 ? 3 : 0);
      return { name: art.name, desc: art.desc, key: a.key || KEYS[slot], range, radius: me.cur === KATANA ? 0 : 3, cool: artCooldown(me, me.cur, art.cool), target: 'point',
        level: 1, maxLevel: 1, left: me.artCool, nextCost: 0, charge: 0, running: 0 };
    }
    const lvl = me.abLevel[slot], run = this.carpet(slot);
    return { name: run?.name ?? a.name, desc: run?.desc ?? a.desc, key: a.key || KEYS[slot], range: a.range, radius: a.radius?.[Math.max(0, lvl - 1)] ?? 0,
      cool: a.cool[Math.max(0, lvl - 1)] ?? 0, target: a.target, level: lvl, maxLevel: a.costs.length, left: me.abCool[slot],
      nextCost: lvl < a.costs.length ? a.costs[lvl] : 0, charge: 0, running: 0 };
  }

  // Carpet bombing, when ability slot is the airstrike and mine is at that level; else null.
  carpet(slot: number): CarpetDef | null {
    const d = this.game.welcome?.abilities[slot]?.carpet, me = this.me();
    return d && me && me.abLevel[slot] >= d.level ? d : null;
  }

  // Whether the airstrike has a level past mine that the team has yet to find: the host does not
  // say so, the page knows it of any map with a radio mast. Only for one at the last level sold.
  carpetHidden(slot: number): boolean {
    const wd = this.game.welcome, a = wd?.abilities[slot], me = this.me();
    return slot === STRIKE && !!wd && !!a && !!me && !a.carpet && me.abLevel[slot] >= a.costs.length && wd.sites.some((s) => s.kind === SiteKind.Mast);
  }

  // Whether the hero has something cast where the cursor points, what the ground reticle marks:
  // Q (an ultimate aimed at a point, not one on the hero), F (the dash bought, or a weapon art
  // in hand) or V (the airstrike bought). Unlocked is the HUD's own test of a slot, level above
  // 0. The grenade and carpet bombing aim with their own previews instead.
  aimsAtCursor(): boolean {
    for (const slot of [0, ART, STRIKE]) {
      if (this.carpet(slot)) continue;
      const a = this.ability(slot);
      if (a && a.level > 0 && a.target === 'point') return true;
    }
    return false;
  }

  // Casts an ability at once: at the cursor for one aimed at a point (pulled in to its range by
  // the host), on the hero otherwise. The grenade and carpet bombing instead start aiming, or
  // stop if they were.
  cast(slot: number): void {
    if (this.mode.k === 'ability' && this.mode.slot === slot) { this.setMode({ k: 'none' }); return; }
    const info = this.ability(slot), me = this.me();
    if (!info || !me) return;
    if (!(me.flags & PF_ALIVE)) { this.onToast('you are dead', 2); return; }
    if (info.level <= 0) { this.onToast(`${info.name} is locked: buy it at the armory`, 2); return; }
    if (slot === 0) {
      if (info.running > 0) { this.onToast(`${info.name} is still going`, 1); return; }
      if (info.charge < 1) { this.onToast(`${info.name} is charging (${Math.floor(info.charge * 100)}%): fight to fill it`, 2); return; }
    } else if (info.left > 0) { this.onToast(`${info.name} is not ready (${info.left.toFixed(1)}s)`, 2); return; }
    if (info.target !== 'point') { this.send({ op: 'ability', slot, x: me.x, y: me.y }); return; }
    if (slot === AIMED || this.carpet(slot)) { this.setMode({ k: 'ability', slot }); return; }
    if (!this.groundOk) { this.onToast(`point at the ground and press ${keyboard.label(info.key)} for ${info.name}`, 1); return; }
    this.castAt(slot, this.ground.x, this.ground.z);
  }

  castAt(slot: number, x: number, y: number): void {
    this.send({ op: 'ability', slot, x, y });
    this.fx.ping(x, y, 0xffd040);
    // The grenade's throw is the one cast with a sound of its own at the thrower; the rest are
    // heard as what they do, which is the host's to say.
    const me = this.me();
    if (slot === AIMED && me) this.onCue('grenade', me.x, me.y);
  }

  // --- building ---

  // The maze readout under the build prompt, or alone with L held: how far the dead walk in,
  // or that they can't.
  routeNote = '';
  // L held: the creeps' way in shown at any time (routehold.ts).
  readonly routeHold = new RouteHold();
  // J: the taunt wheel's key (tauntkey.ts), driven by input.ts.
  readonly tauntKey = new TauntKey();

  // Which way the next build of a kind placed facing a way is turned, 0..7 eighths of a turn
  // from +x towards +y: kept for the session, so the next catapult faces as the last did.
  facing = 0;

  // X while placing such a kind turns it an eighth of a turn, clockwise as seen from above.
  turnBuild(): boolean {
    if (this.mode.k !== 'build' || !this.game.welcome?.structs[this.mode.kind]?.facing) return false;
    this.facing = (this.facing + 1) & 7;
    return true;
  }

  startBuild(kind: number): void {
    const wd = this.game.welcome;
    if (!wd || !wd.buildable.includes(kind)) return;
    this.setMode({ k: 'build', kind });
  }

  buildTile(kind: number): { tx: number; ty: number; w: number; h: number } {
    const d = this.game.welcome!.structs[kind];
    const w = d?.w ?? 1, h = d?.h ?? 1;
    return { tx: Math.floor(this.ground.x - w / 2 + 0.5), ty: Math.floor(this.ground.z - h / 2 + 0.5), w, h };
  }

  // The client-side guess of whether the host will accept the placement.
  canPlace(kind: number, tx: number, ty: number): string {
    const g = this.game, wd = g.welcome, me = this.me();
    if (!wd || !me) return 'not in game';
    const d = wd.structs[kind];
    if (me.gold < d.price) return `not enough gold: need ${d.price}`;
    if (Math.hypot(tx + d.w / 2 - wd.core.x, ty + d.h / 2 - wd.core.y) > wd.buildRadius) return 'outside the build radius';
    for (let y = ty; y < ty + d.h; y++) for (let x = tx; x < tx + d.w; x++) {
      if (g.tile(x, y) >= Tile.Water) return 'blocked terrain';
      if (g.structAtTile(x, y) >= 0) return 'occupied';
    }
    // A build just sent counts as standing, so a second click on it is not sent too.
    for (const p of this.pending) if (tx < p.tx + p.w && p.tx < tx + d.w && ty < p.ty + p.h && p.ty < ty + d.h) return 'occupied';
    return '';
  }

  placeBuild(kind: number, keep: boolean): void {
    const { tx, ty, w, h } = this.buildTile(kind);
    const err = this.canPlace(kind, tx, ty);
    if (err) { this.onToast(err, 2); return; }
    const facing = this.game.welcome?.structs[kind]?.facing ? this.facing : 0;
    this.send(facing ? { op: 'build', kind, tx, ty, facing } : { op: 'build', kind, tx, ty });
    this.pending.push({ kind, tx, ty, w, h, facing, at: performance.now() });
    this.fx.ping(tx + w / 2, ty + h / 2, 0x40ff70);
    this.onCue('build', tx + w / 2, ty + h / 2, `build:${tx}:${ty}`);
    if (!keep) this.setMode({ k: 'none' });
  }

  // Drops the pending builds a frame now shows standing, or that waited too long.
  prunePending(now: number): void {
    const g = this.game;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if (g.structAtTile(p.tx, p.ty) >= 0 || now - p.at > BUILD_PENDING) this.pending.splice(i, 1);
    }
  }

  // --- selection actions ---

  selectedStruct(): number { return this.sel?.t === 'struct' ? this.sel.id : -1; }

  // Upgrades the selected wall or gate, or one track of the selected turret.
  upgradeSel(track?: number): void {
    const s = this.selectedStruct();
    if (s < 0) return;
    if (track === undefined && this.game.welcome?.structs[this.game.cur.sKind[s]]?.turret) {
      this.onToast('a turret goes up a track at a time: pick one on its card', 0);
      return;
    }
    this.send({ op: 'upgradeStruct', s, track: track ?? 0 });
  }

  // Delete, or a click on the card's Sell: the first asks, a second within SELL_CONFIRM ms sells the
  // selected structure. how names the press, as the player is told to repeat it. Selling is not on a
  // letter, where a wall meant for the build card's X could sell one.
  askSell(how: string): void {
    const s = this.selectedStruct(), f = this.game.cur, wd = this.game.welcome, d = wd?.structs[f.sKind[s]];
    if (s < 0 || !wd || !d || f.sKind[s] <= K_ARMORY) return;
    if (this.sellAsked(s)) { this.sellArm.s = -1; this.send({ op: 'sell', s }); this.sel = null; return; }
    this.sellArm = { s, at: performance.now() };
    this.onToast(`${how} again to sell the ${d.name.toLowerCase()} for ${sellValue(d, f, s, wd.sellFraction)}g`, 0);
  }

  // Whether the next press sells structure s.
  sellAsked(s: number): boolean { return this.sellArm.s === s && performance.now() - this.sellArm.at < SELL_CONFIRM; }

  // Walks to gate s and opens or shuts it: shut, a gate is a wall to the dead; open, they walk
  // through it.
  swingGate(s: number): void {
    const f = this.game.cur;
    this.toArmory = false;
    this.send({ op: 'gate', s });
    this.fx.ping(f.sX[s] + 0.5, f.sY[s] + 0.5, f.sOpen[s] ? 0xff9040 : 0x50ff80);
  }

  repairSel(): void {
    const s = this.selectedStruct();
    if (s >= 0 && !this.repairRefused(s)) this.send({ op: 'repair', s });
  }

  // Whether structure s is the generator, hit too lately to repair (the frame's coreWait): if
  // so the host would refuse, and the page says why without asking it.
  repairRefused(s: number): boolean {
    const f = this.game.cur;
    const why = f.sKind[s] === K_CORE ? coreRefusal(f.coreWait) : null;
    if (why) this.onToast(why, 2);
    return why !== null;
  }

  // What rebuilding every ghost and mending every damaged structure costs, as the host
  // reckons it (FixAll), and how many of each there are. The generator is left out while it
  // waits for its last hit to be old enough (coreWait), as FixAll leaves it.
  fixCost(): { gold: number; ghosts: number; damaged: number } {
    const f = this.game.cur, wd = this.game.welcome;
    let gold = 0, ghosts = 0, damaged = 0;
    if (!wd) return { gold, ghosts, damaged };
    for (let i = 0; i < f.nStructs; i++) {
      const d = wd.structs[f.sKind[i]];
      if (f.sGhost[i]) { gold += d?.price ?? 0; ghosts++; continue; }
      if (!d || !f.sAlive[i] || f.sHp[i] > f.sMaxHp[i] - 0.5) continue;
      if (f.sKind[i] === K_CORE && f.coreWait > 0) continue;
      gold += repairCost(d, f, i, wd.repairCostPerHP, wd.repairShare);
      damaged++;
    }
    return { gold, ghosts, damaged };
  }

  // H, or the top bar's button: the base put back in one go, between waves or in one; the
  // host leaves a ghost a creep or a survivor stands on, and charges as fixCost reckons. After
  // anyone's, the whole team waits (fixWait) for the next.
  fixAll(): void {
    const me = this.me();
    if (!me || !(me.flags & PF_ALIVE)) { this.onToast('you are down', 2); return; }
    if (this.game.cur.phase === Phase.Over) { this.onToast('the game is over', 2); return; }
    const wait = fixRefusal(this.game.cur.fixWait);
    if (wait) { this.onToast(wait, 1); return; }
    const c = this.fixCost();
    if (!c.ghosts && !c.damaged) { this.onToast(this.coreHeld() ?? 'nothing to rebuild or repair', 1); return; }
    this.send({ op: 'fixAll' });
  }

  // Why the generator, damaged, cannot be repaired now (coreRefusal), or null: it is whole, or
  // its wait is over.
  coreHeld(): string | null {
    const f = this.game.cur;
    for (let i = 0; i < f.nStructs; i++) {
      if (f.sKind[i] === K_CORE && f.sAlive[i] && f.sHp[i] <= f.sMaxHp[i] - 0.5) return coreRefusal(f.coreWait);
    }
    return null;
  }

  toggleReady(): void {
    const me = this.me();
    if (!me || this.game.cur.phase !== Phase.Build) return;
    this.send({ op: 'ready', on: !(me.flags & PF_READY) });
  }

  openArmory(on: boolean): void { this.armoryOpen = on; }

  // Opens the armory on arrival, once per visit.
  tickArmory(): void {
    const me = this.me();
    const at = !!me && (me.flags & PF_ARMORY) !== 0;
    if (at && !this.wasAtArmory && this.toArmory) { this.armoryOpen = true; this.toArmory = false; }
    this.wasAtArmory = at;
  }
}
