import * as THREE from 'three/webgpu';
import {
  Art, BlastKind, CF_ASLEEP, CF_WINDUP, MAX_CREEPS, CF_STRIKE, EffectKind, EvacStage, Phase, PF_ALIVE, PF_ARMORY, PF_CONNECTED, PF_FIRING, PF_HURT,
  PF_RELOADING, PingKind, TRACER_ARC, TRACER_FOLLOW, TRACER_HELI, TRACER_HOMERUN, TRACER_HOMERUN_ROUND, TRACER_KATANA, TRACER_MOON, TRACER_NAPALM, TRACER_SHARD, TRACER_SPLIT, TRACER_ULT, type Player, TURRET_TRACKS, WET, Weather, tracerBase,
  K_BAIT, K_CATAPULT, K_GATE, TRACER_CANNON, TRACER_SIXTH, TRACER_SLUG, TRACER_AP, TRACER_AM, TRACER_HELL, TRACER_SUPPR, TRACER_BUSTER,
} from '../protocol';
import { K_CANNON, K_CORE, K_GUN, K_MISSILE, K_SNIPER, K_TESLA, K_WALL } from '../scene/structs';
import type { Game } from '../state';
import { Ambience } from './ambience';
import { Coverage } from './coverage';
import { earshot } from './earshot';
import { type FindSound, findSounds } from './finds';
import { Cues } from './cues';
import { Music } from './music';
import { Slots } from './slots';
import { type Layers, type Loop, type Placed, Prio, Synth } from './synth';
import { TAUNT_LOUD, TAUNT_REACH, TauntEar, voice } from './taunt';

// What the game sounds like: reads each frame as it arrives (the shots, blasts and deaths of
// that tick, and what changed since the last one) and plays it, placed round the point the
// camera looks at. Nothing here is sent by the host; every sound is the page's own reading
// of a frame, so the protocol carries no audio.

const GUN = ['pistol', 'shotgun', 'smg', 'rifle', 'minigun', 'rocket', 'crowbar'];
const MINIGUN = 4;
// A shot under an ultimate sounds like the gun's own, but for the rifle's, which is a railgun.
const ULT: Record<number, string> = { 3: 'railgun' };
// The legendaries' cuts, by tracer kind from TRACER_KATANA: the plain cut, under an ultimate, the
// art and the evolutions'.
const LEGEND = ['katana', 'greatsword', 'katana', 'greatsword', 'flashDraw', 'moonCut', 'followThrough'];
const TURRET: Record<number, string> = { [K_GUN]: 'turretGun', [K_CANNON]: 'cannon', [K_TESLA]: 'tesla', [K_SNIPER]: 'sniper', [K_MISSILE]: 'pod' };
// A radio game's call deadline: the klaxon sounds at this many seconds left (the HUD turns urgent).
const RADIO_URGENT = 30;
// How loud each is at the listener, and how many of it one tick may play.
const LOUD: Record<string, number> = {
  pistol: 0.9, shotgun: 0.87, smg: 0.6, rifle: 1.15, railgun: 1.15, minigun: 0.7, rocket: 0.8, missile: 0.65, crowbar: 0.7,
  katana: 0.7, moonCut: 0.6, greatsword: 0.85, followThrough: 0.95, flashDraw: 0.95, homeRun: 0.95, worldsplit: 1.2,
  turretGun: 0.5, cannon: 0.95, tesla: 0.45, sniper: 0.95, pod: 0.7, doorGun: 0.7,
  spit: 0.5, boneThrow: 0.5, boneLand: 0.45, dash: 0.6,
  gatling: 0.45, penetrator: 0.55, mortar: 0.9, antiMat: 1,
};
const CAP: Record<string, number> = { minigun: 6, smg: 5, turretGun: 5, gatling: 6 };
// The shots that carry further than the rest.
const CARRY = new Set(['cannon', 'sniper', 'rifle', 'railgun', 'mortar', 'antiMat']);
// The creeps' own sounds, which thin out as more of them are awake within earshot.
const CREEPY = new Set(['spit', 'boneThrow', 'boneLand']);
// Awake creeps in earshot at which they start thinning, and at which they are thinnest.
const CROWD0 = 6, CROWD1 = 30;
// Creep kinds that throw rather than strike: their blows are tracers.
const THROWS = new Set([4, 6]);
// The big creeps: their deaths are Heavy in synth.ts PRIO_OF too.
const BIG = new Set([3, 5, 7, 9, 10]);
// The burster, whose fuse is heard lighting.
const BURSTER = 11;
// A tick, in seconds, set from the welcome's tick rate on every frame: the events of one frame
// are spread over it so fast fire is a stream, not a burst every tick.
let TICK = 0.05;
const AHEAD = 0.03;
// Footsteps: how loud a survivor's, a creep's and a big one's are, and how many of the dead
// may step in one tick. Steps are the first sounds let go when many are playing.
const STEP = 0.11, CREEP_STEP = 0.08, BIG_STEP = 0.22, CREEP_STEPS = 2, STEP_BUSY = 0.8;
// The least time between two blows landing, alone and in the thick of a crowd: blows are the
// commonest sound of a wave, and one played every tick was a drum roll that hid the rest.
const STRIKE_GAP0 = 0.12, STRIKE_GAP1 = 0.28;
// Your kills: at most this often, rising this much in pitch with each in quick succession.
const KILL_GAP = 0.07, KILL_RISE = 0.025, KILL_STREAK = 0.6;
// Below this share of health, your heart is heard, at this many beats a second.
const HEART = 0.25, HEART_GAP = 0.85;
// The dry fire's lead on the reload that follows it, in seconds.
const DRY = 0.14;
// How long after the bag of a big place's stash is opened what came out of it is heard.
const HAUL = 0.4;
// The feedback channel's sounds (feedback): how loud each is, the least time between two, and
// how long after a money sound a gain of gold stays quiet. A structure's knock waits longer
// in a crowd. The HUD's presses, plain and refused.
const BOSS_FALL = 1.1, CRIT = 0.6, CRIT_GAP = 0.09, KNOCK = 0.35, KNOCK_GAP0 = 0.35, KNOCK_GAP1 = 0.75;
const SETTLE = 0.35, GOLD = 0.25, GOLD_GAP = 1.5, MONEY_HOLD = 600, ULT_CAST = 0.9, PRESS = 0.6, PRESS_REFUSED = 0.5;
// The structures that are wood (the palisade, its gates, the traps): the rest are steel.
const WOODEN = new Set([K_WALL, K_GATE, K_BAIT, K_CATAPULT]);
// How loud the ambience is at most: the rain, the wind, the night and the generator.
const RAIN = 0.16, WIND = 0.12, NIGHT = 0.05, HUM = 0.12;

interface Shot { x: number; y: number; vol: number; extra?: number; p?: Placed; mine?: boolean; name?: string; rate?: number }

// The guns' evolutions, heard from the sounds of the bank retuned and layered: each a list of
// [sound, playback rate, loudness against the sound's own]. The heavy ones lower and louder,
// Armour Piercing sharper, the Suppressor duller, the Tank Buster's launch tighter; Anti-Materiel
// is the sniper tower's Anti-Materiel round. By tracer kind (internal/game/gunevo.go).
type Voice = [string, number, number];
const EVO_VOICE: Record<number, Voice[]> = {
  [TRACER_CANNON]: [['pistol', 0.7, 1.35], ['rifle', 0.85, 0.45]],
  [TRACER_SIXTH]: [['pistol', 0.85, 1.2], ['sniper', 1.3, 0.5]],
  [TRACER_SLUG]: [['shotgun', 0.78, 1.3], ['rifle', 0.7, 0.4]],
  [TRACER_AP]: [['smg', 1.25, 1.05]],
  [TRACER_AM]: [['antiMat', 0.92, 1.15]],
  [TRACER_HELL]: [['minigun', 0.92, 1.05]],
  [TRACER_SUPPR]: [['minigun', 0.8, 0.8]],
  [TRACER_BUSTER]: [['rocket', 1.18, 1]],
};
// The three that fire their gun's own kind, by weapon kind: Street Sweeper a little lighter and
// quicker, Frenzy a touch higher, the Battle Rifle lighter and quieter than the rifle.
const EVO_SAME_VOICE: Record<number, Voice[]> = {
  1: [['shotgun', 1.12, 0.9]],
  2: [['smg', 1.08, 1]],
  3: [['rifle', 1.15, 0.85]],
};

// The local player's own acts the page sounds the moment they are asked for (see local).
export type LocalCue = 'grenade' | 'build' | 'reload' | 'medkit' | 'taunt';
// How long a cue played locally stands in for the one its frame would play, in ms: past it
// the host most likely refused the act, and a frame showing it after all is sounded as usual.
const LOCAL_HOLD = 1500;

export class Sound {
  readonly synth: Synth;
  // The music under it all (music.ts), which follows the game from onFrame.
  readonly music: Music;
  // The musical cues (cues.ts).
  readonly cues: Cues;
  private cam: THREE.Camera | null = null;
  private lx = 0; private ly = 0; private dist = 30;
  private v = new THREE.Vector3();
  private primed = false;
  // The last frame's state that changes are read against.
  private phase = -1; private secs = -1; private coreHp = -1;
  // A radio game's radio: whether it was open last frame, and the deadline's whole seconds left.
  private radioOpen = false; private callSecs = -1;
  private pFlags = new Uint8Array(256); private pCur = new Uint8Array(256); private pHeal = new Float32Array(256);
  private pStun = new Uint8Array(256); private pArt = new Uint8Array(256); private pBuys = new Int32Array(256); private pUps = new Int32Array(256);
  // Each structure slot, as the last frame had it (slots.ts); coverage.ts reads it too.
  readonly slots = new Slots(TURRET_TRACKS);
  private effects = new Map<string, { kind: number; x: number; y: number; x0: number; y0: number }>();
  private last = new Map<string, number>();
  private groanDue = 0;
  // Ground covered since the last footstep, and where each was last seen (and in which frame).
  private serial = 0;
  private pWalk = new Float32Array(256); private pSx = new Float32Array(256); private pSy = new Float32Array(256);
  private pSeen = new Uint32Array(256);
  private cWalk = new Float32Array(MAX_CREEPS); private cSx = new Float32Array(MAX_CREEPS); private cSy = new Float32Array(MAX_CREEPS);
  private cSeen = new Uint32Array(MAX_CREEPS);
  // The Huey's rotor, a fire, and each player's minigun spinning.
  private rotor: Loop | null = null;
  private fire: Loop | null = null;
  private spins = new Map<number, { loop: Loop; until: number; rate: number }>();
  // The ambience: rain and wind in two loops each, apart in time and either side, so they
  // are wide rather than a point in the middle; the night's crickets; the generator's hum.
  private amb = new Map<string, Loop>();
  private crowd = 0;
  // Whether each creep was winding up a blow in the last frame, by id.
  private cWind = new Uint8Array(MAX_CREEPS);
  private pKills = new Uint32Array(256); private pUlt = new Float32Array(256);
  private killAt = 0; private streak = 0; private heartDue = 0;
  // The later features' sounds, and the horde, the horn, the bosses and the failing generator.
  private cover = new Coverage(this);
  // Who taunted since the last frame, and which line (taunt.ts).
  private taunts = new TauntEar();
  private amb2 = new Ambience(this);
  // The game the frames come from, for a feedback that needs to look something up, and when a
  // money sound (coins, a find) last played, which a gain of gold stands down for.
  private game: Game | null = null;
  private moneyAt = -1e9;

  constructor(volume: number) {
    this.synth = new Synth(volume);
    this.music = new Music(this.synth);
    this.cues = new Cues(this.synth);
    const unlock = () => this.synth.gesture();
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    // Every button's press, the HUD's, the menu's and the armory's, heard from one listener, so
    // no HUD file plays a sound; a press from the keyboard is a click with no pointer (detail 0).
    document.addEventListener('pointerdown', (e) => { if (e.button === 0) this.press(e.target); }, true);
    document.addEventListener('click', (e) => { if (e.detail === 0) this.press(e.target); }, true);
  }

  // A button pressed: a soft click, or a dead one for a button marked off (disabled, or marked
  // off and saying why, which says it in a toast that makes no sound of its own). A press the
  // game refuses later says so with radio_error (main.ts's toast), over the click.
  private press(target: EventTarget | null): void {
    const b = (target as Element | null)?.closest?.('button, [role="button"]') as HTMLButtonElement | null;
    if (!b || !this.synth.ready || !this.once('press', 0.04)) return;
    const refused = b.disabled || b.getAttribute('aria-disabled') === 'true' || b.classList.contains('off');
    this.synth.play(refused ? 'uiRefused' : 'uiClick', this.flat(refused ? PRESS_REFUSED : PRESS), 0, 1, Prio.Cue);
  }

  // feedback plays the feel player's sound channel (feel/, docs/game-feel.md): only the moments
  // nothing else here answers, as feedback.ts lists them; the channel's other names are silent
  // on purpose, played from the frames already. amount is the moment's intensity (a sound
  // feedback carries no range: place() is its one distance rule). A moment with a place is
  // placed, one without is in the middle.
  feedback(name: string, amount: number, x: number, y: number, placed: boolean): void {
    if (!this.synth.ready) return;
    const at = (snd: string, loud: number, reach = 1, prio?: Prio) => {
      const p = placed ? this.place(x, y, loud, reach) : this.flat(loud);
      if (p) this.synth.play(snd, p, 0, 1, prio);
    };
    switch (name) {
      // Under the boss's recorded death, which has no weight of its own: one a fall.
      case 'bossKill': if (this.once('bossFall', 0.8)) at('bossFall', BOSS_FALL * Math.min(1.2, 0.8 + 0.2 * amount), 2.5); break;
      case 'crit': if (this.once('crit', CRIT_GAP)) at('crit', CRIT, 1.4); break;
      // A structure hit: its material's knock under the creep's blow, rarer in a crowd.
      case 'structHurt': {
        if (!placed || !this.once('knock', KNOCK_GAP0 + (KNOCK_GAP1 - KNOCK_GAP0) * this.crowd)) break;
        const s = this.game?.structAtTile(Math.floor(x), Math.floor(y)) ?? -1;
        const wood = s >= 0 && WOODEN.has(this.game!.cur.sKind[s]);
        at(wood ? 'knockWood' : 'knockMetal', KNOCK * (0.6 + 0.4 * Math.min(1, amount)));
        break;
      }
      // A teammate's build settling under their hammer; one's own is the hammer on the key.
      case 'structBuilt': if (amount < 1 && this.once('settle', 0.15)) at('settle', SETTLE); break;
      // A large gain only (the recipe's band), never over the coins or a find that said it.
      case 'goldGained':
        if (performance.now() - this.moneyAt > MONEY_HOLD && this.once('goldTick', GOLD_GAP)) this.synth.play('goldTick', this.flat(GOLD), 0, 1);
        break;
      case 'ultimate': if (this.once('ultCast', 0.4)) this.synth.play('ultCast', this.flat(ULT_CAST), 0, 1, Prio.Own); break;
    }
  }

  // A new game: what was known of the last is dropped, and the first frame is only read.
  reset(): void {
    this.primed = false;
    this.effects.clear();
    this.taunts.forget();
    this.hushLoops();
    this.slots.reset(); this.cover.reset(); this.amb2.reset();
  }

  // The loops listen keeps going, stopped.
  private hushLoops(): void {
    this.rotor?.stop(); this.rotor = null;
    this.fire?.stop(); this.fire = null;
    for (const s of this.spins.values()) s.loop.stop();
    this.spins.clear();
    for (const l of this.amb.values()) l.stop();
    this.amb.clear();
  }

  // Where the ears are, on the map.
  get ears(): { x: number; y: number } { return { x: this.lx, y: this.ly }; }

  // listen puts the ears where the camera looks; called every drawn frame, it also moves the
  // loops along with what makes them.
  listen(game: Game, cam: THREE.Camera, x: number, y: number, dist: number): void {
    this.cam = cam; this.lx = x; this.ly = y; this.dist = dist;
    if (!this.synth.ready || !game.welcome) return;
    const f = game.cur, paused = f.pausedBy >= 0, now = this.synth.now;
    // The rotor follows the Huey in.
    let heli: Placed | null = null;
    let fire: Placed | null = null, fires = 0;
    for (let i = 0; i < f.nEffects; i++) {
      const k = f.eKind[i];
      if (k === EffectKind.Drop) {
        const total = f.eTotal[i], left = f.eLeft[i];
        const u = total > 30 ? Math.min(1, Math.max(0, (total - left) / (total - 30))) : 1;
        const e = u * u * (3 - 2 * u);
        heli = this.place(f.eX0[i] + (f.eX[i] - f.eX0[i]) * e, f.eY0[i] + (f.eY[i] - f.eY0[i]) * e, 0.9, 3);
      } else if (k === EffectKind.Napalm) {
        const p = this.place(f.eX[i], f.eY[i], 0.5, 1.2);
        if (p) { fires++; if (!fire || p.vol > fire.vol) fire = p; }
      }
    }
    this.rotor = this.keep(this.rotor, 'rotor', paused ? null : heli);
    if (fire) fire.vol *= Math.min(1.6, 1 + 0.2 * (fires - 1));
    this.fire = this.keep(this.fire, 'fire', paused ? null : fire);
    for (const [id, s] of this.spins) {
      const p = game.cur.player(id);
      const on = !paused && now < s.until;
      s.rate += ((on ? 1 : 0.25) - s.rate) * (on ? 0.12 : 0.04);
      const at = p ? this.place(p.x, p.y, 0.45 * Math.min(1, (s.rate - 0.25) / 0.5 + 0.15), 1) : null;
      if (!at || (!on && s.rate < 0.3)) { s.loop.stop(); this.spins.delete(id); continue; }
      s.loop.set(at, s.rate);
    }
    this.ambience(game, paused);
  }

  // The weather heard as well as seen, the night's insects (quiet when the dead are about),
  // and the generator's hum round the base. Rain also muffles the world a little, as it
  // muffles gunfire for the creeps; a pause muffles it a lot.
  private ambience(game: Game, paused: boolean): void {
    const f = game.cur, wd = game.welcome!, amt = f.weatherAmt;
    const wet = (WET[f.weather] ?? 0) * amt;
    const windy = (f.weather === Weather.Storm ? 1 : f.weather === Weather.HeavySnow ? 0.9 : f.weather === Weather.Snow ? 0.5
      : f.weather === Weather.Fog ? 0.25 : f.weather === Weather.Thunder || f.weather === Weather.Rain ? 0.3 : 0.12) * Math.max(amt, 0.4);
    const night = wd.dark ? Math.max(0, 1 - this.crowd * 2) * (1 - wet) : 0;
    const zoom = 1 - 0.35 * Math.min(1, Math.max(0, (this.dist - 12) / 63));
    const set = (key: string, name: string, vol: number, pan: number, rate = 1) => {
      let l = this.amb.get(key);
      if (vol < 0.004) { if (l) { l.stop(); this.amb.delete(key); } return; }
      if (!l) { const n = this.synth.loop(name, 'amb'); if (!n) return; this.amb.set(key, l = n); }
      l.set({ vol: vol * zoom, pan, far: 0 }, rate);
    };
    set('rainL', 'rain', RAIN * wet, -0.7); set('rainR', 'rain', RAIN * wet, 0.7, 0.97);
    set('windL', 'wind', WIND * windy, -0.6, 1 + 0.15 * windy); set('windR', 'wind', WIND * windy, 0.6, 0.96 + 0.15 * windy);
    set('night', 'crickets', NIGHT * night, 0);
    const core = this.place(wd.core.x, wd.core.y, HUM, 0.5);
    let hum = this.amb.get('hum');
    if (core && f.phase !== Phase.Over) {
      if (!hum) { const n = this.synth.loop('hum', 'world'); if (n) this.amb.set('hum', hum = n); }
      hum?.set(core);
    } else if (hum) { hum.stop(); this.amb.delete('hum'); }
    this.synth.mood(paused ? 900 : 20000 * Math.pow(0.35, wet), paused ? 0.4 : 1 - 0.5 * Math.min(1, this.synth.busy * 1.5));
  }

  private keep(l: Loop | null, name: string, p: Placed | null): Loop | null {
    if (!p) { l?.stop(); return null; }
    l ??= this.synth.loop(name);
    l?.set(p);
    return l;
  }

  // place is how a sound at (x, y) reaches the ears: quieter and darker with distance, panned
  // by where it is on screen. reach stretches the distance it carries (thunder, the bell).
  // null when it is too far off to hear.
  place(x: number, y: number, loud: number, reach = 1): Placed | null {
    const e = earshot(Math.hypot(x - this.lx, y - this.ly), this.dist, loud, reach);
    if (!e) return null;
    let pan = 0;
    if (this.cam) {
      this.v.set(x, 0.5, y).project(this.cam);
      pan = Math.max(-1, Math.min(1, this.v.x)) * 0.7;
    }
    return { vol: e.vol, pan, far: e.far };
  }

  // Sounds that are not anywhere: the game's own, the radio, and what happens to you.
  private flat(loud: number): Placed { return { vol: loud, pan: 0, far: 0 }; }

  // once lets a sound play at most every gap seconds, by key.
  private once(key: string, gap: number): boolean {
    const now = performance.now() / 1000, at = this.last.get(key) ?? -1e9;
    if (now - at < gap) return false;
    this.last.set(key, now);
    return true;
  }

  // audition plays name for the sound lab (#lab=sound): in the middle, at the level it is
  // played at nearby, the recording, the recipe or both as layers says.
  audition(name: string, layers: Layers): void {
    this.synth.play(name, this.flat(LOUD[name] ?? 0.6), 0, 1, Prio.Own, layers);
  }

  // A cue from the radio or the game: the world steps back a little for it.
  ui(name: string, loud = 0.5, gap = 0.25): void {
    if (!this.once('ui:' + name, gap)) return;
    this.synth.play(name, this.flat(loud), 0, 1, Prio.Cue);
    this.synth.duckWorld(3, 0.35);
  }

  // The local player's act, sounded at once instead of when the frame showing it comes in a
  // round trip later. x, y is where it happens (a build's centre); key tells it from others of
  // its cue (a build's tile). Marked, so the frame-driven sound of the same act is skipped.
  private localAt = new Map<string, number>();
  local(cue: LocalCue, me: Player, x: number, y: number, key: string = cue): void {
    if (!this.synth.ready) return;
    const now = performance.now();
    if (this.localAt.size > 32) for (const [k, at] of this.localAt) if (now - at > LOCAL_HOLD) this.localAt.delete(k);
    this.localAt.set(key, now);
    switch (cue) {
      case 'grenade': this.synth.play('grenade', this.flat(0.6), 0, 1, Prio.Own); break;
      case 'build': { const p = this.place(x, y, 0.6); if (p) this.synth.play('hammer', p, 0, 1, Prio.Own); break; }
      case 'reload': {
        const dry = me.ammo === 0;
        if (dry) this.synth.play('dry', this.flat(0.8), 0, 1, Prio.Own);
        this.synth.play('reload' + me.cur, this.flat(1), dry ? this.synth.now + DRY : 0, 1, Prio.Own);
        break;
      }
      case 'medkit': this.synth.play('medkit', this.flat(0.55)); break;
      case 'taunt': {
        const s = this.taunts.local(me, now);
        if (s) this.synth.play(s.name, this.flat(TAUNT_LOUD), 0, 1, Prio.Own, 'auto', s.line);
        break;
      }
    }
  }

  // Whether key was played locally a moment ago, which the frame's sound of it then stands
  // down for; it is used up either way.
  private heard(key: string): boolean {
    const at = this.localAt.get(key);
    if (at === undefined) return false;
    this.localAt.delete(key);
    return performance.now() - at < LOCAL_HOLD;
  }

  onFrame(game: Game): void {
    const wd = game.welcome;
    if (!wd) return;
    TICK = 1 / (wd.tickRate || 20);
    this.game = game;
    const f = game.cur;
    this.cues.onFrame(game);
    this.cues.level(this.music.level);
    if (!this.primed) { this.remember(game); this.primed = true; return; }
    if (!this.synth.ready) { this.remember(game); return; }
    const t0 = this.synth.now + AHEAD;

    // The dead within earshot: how many are awake, and whose blows land. The more there are,
    // the fewer of their sounds are played: a horde is heard as a horde from a few voices,
    // and every one of them heard at once only tires the ear.
    const strikes: Shot[] = [];
    let near = 0;
    const hear = (7 + this.dist * 0.3) * 1.6;
    for (let i = 0; i < f.nCreeps; i++) {
      const x = f.cX[i], y = f.cY[i], dx = x - this.lx, dy = y - this.ly;
      if (dx * dx + dy * dy > hear * hear) continue;
      if (!(f.cFlags[i] & CF_ASLEEP)) near++;
      if (f.cFlags[i] & CF_STRIKE && !THROWS.has(f.cKind[i])) strikes.push({ x, y, vol: -(dx * dx + dy * dy), extra: f.cKind[i] });
    }
    const crowd = Math.min(1, Math.max(0, (near - CROWD0) / (CROWD1 - CROWD0)));

    // Shots: grouped by sound, the nearest few of each played, spread across the tick.
    // Your own shots come first: the gun in your hands is the sound that answers you.
    const groups = new Map<string, Shot[]>();
    const me = f.player(wd.you), alive = !!me && (me.flags & PF_ALIVE) !== 0;
    // rate and loud retune a sound for a gun's evolution (EVO_VOICE): grouped apart from the
    // sound as it is, so each keeps its own few voices.
    const add = (name: string, x: number, y: number, extra?: number, mine = false, rate = 1, loud = 1) => {
      const p = this.place(x, y, (LOUD[name] ?? 0.6) * loud, CARRY.has(name) ? 1.6 : 1.2);
      if (!p) return;
      const key = rate === 1 && loud === 1 ? name : `${name}@${rate}`;
      let g = groups.get(key);
      if (!g) groups.set(key, g = []);
      g.push({ x, y, vol: p.vol, extra, p, mine, name, rate });
    };
    const evoVoice = (v: Voice[], x0: number, y0: number) => {
      const mine = alive && Math.abs(x0 - me!.x) < 1.2 && Math.abs(y0 - me!.y) < 1.2;
      for (const [name, rate, loud] of v) add(name, x0, y0, undefined, mine, rate, loud);
    };
    for (let i = 0; i < f.nTracers; i++) {
      // A gun evolution's round goes its gun's way (tracerBase) and sounds as its own (EVO_VOICE).
      const rk = f.tKind[i], k = tracerBase(rk), x0 = f.tX0[i], y0 = f.tY0[i], x1 = f.tX1[i], y1 = f.tY1[i];
      const ev = EVO_VOICE[rk];
      if (ev && rk !== TRACER_BUSTER) {
        evoVoice(ev, x0, y0);
        if (k === MINIGUN) this.spinning(f.players, f.nPlayers, x0, y0);
        continue;
      }
      if (k === TRACER_HELI) add('doorGun', x0, y0);
      else if (k === TRACER_SHARD) { add('boneThrow', x0, y0); add('boneLand', x1, y1, 0.2 + Math.hypot(x1 - x0, y1 - y0) * 0.01); }
      else if (k === 33) add('dash', x0, y0);
      else if (k === TRACER_SPLIT) add('worldsplit', x0, y0);
      else if (k === TRACER_HOMERUN || k === TRACER_HOMERUN_ROUND) add('homeRun', x0, y0, undefined, alive && Math.abs(x0 - me!.x) < 1.2 && Math.abs(y0 - me!.y) < 1.2);
      else if (k >= TRACER_KATANA && k <= TRACER_FOLLOW) {
        const mine = alive && Math.abs(x0 - me!.x) < 1.2 && Math.abs(y0 - me!.y) < 1.2;
        add(LEGEND[k - TRACER_KATANA], x0, y0, undefined, mine && k !== TRACER_MOON);
      }
      else if (k === TRACER_NAPALM || k === TRACER_ARC) continue; // coverage.ts
      else if (k >= 32) add('spit', x0, y0);
      else if (k >= 16) { const n = this.cover.turret(game, k - 16, x0, y0) ?? TURRET[k - 16]; if (n) add(n, x0, y0); }
      // A rocket's tracer is drawn every tick of its flight: only the first is its launch.
      else if (k === 5) {
        if (!this.cover.fresh(x0, y0)) continue;
        const s = game.structAtTile(Math.floor(x0), Math.floor(y0));
        if (ev) evoVoice(ev, x0, y0);
        else add(s >= 0 && f.sKind[s] === K_MISSILE ? 'missile' : 'rocket', x0, y0);
      } else if (k === 5 + TRACER_ULT) { if (this.cover.fresh(x0, y0)) add('rocket', x0, y0); }
      else if (GUN[k % TRACER_ULT]) {
        const w = k % TRACER_ULT;
        // Street Sweeper, Frenzy and the Battle Rifle fire their gun's own kind: told by who fired.
        const same = k < TRACER_ULT && EVO_SAME_VOICE[w] && this.shooterEvo(f.players, f.nPlayers, x0, y0, w) === 2 ? EVO_SAME_VOICE[w] : undefined;
        if (same) { evoVoice(same, x0, y0); continue; }
        add(k >= TRACER_ULT ? ULT[w] ?? GUN[w] : GUN[w], x0, y0, undefined, alive && Math.abs(x0 - me!.x) < 1.2 && Math.abs(y0 - me!.y) < 1.2);
        if (w === MINIGUN) this.spinning(f.players, f.nPlayers, x0, y0);
      }
    }
    for (const [key, list] of groups) {
      const name = list[0].name ?? key;
      const cap = CREEPY.has(name) ? Math.max(1, Math.round(3 - 2 * crowd)) : CAP[name] ?? 4;
      list.sort((a, b) => (b.mine ? 1 : 0) - (a.mine ? 1 : 0) || b.vol - a.vol);
      const n = Math.min(cap, list.length);
      // More than are played: the ones played stand in for the rest, a little louder.
      const more = list.length > n ? 1 + 0.18 * Math.log2(list.length / n) : 1;
      for (let j = 0; j < n; j++) {
        const s = list[j], p = { ...s.p!, vol: s.vol * more };
        const at = t0 + (s.extra ?? (j / n) * TICK + Math.random() * 0.008);
        this.synth.play(name, p, at, s.rate ?? 1, s.mine ? Prio.Own : undefined);
      }
    }

    // Blasts. A find's sound is what it held, read off the notes announcing it (finds.ts).
    let loot = false;
    let finds: FindSound[] | null = null, nFind = 0;
    for (let i = 0; i < f.nBlasts; i++) {
      const x = f.bX[i], y = f.bY[i], r = f.bR[i];
      const at = (name: string, loud: number, reach = 1.5, rate = 1) => {
        const p = this.place(x, y, loud, reach);
        if (p) this.synth.play(name, p, t0 + Math.random() * 0.02, rate);
      };
      switch (f.bKind[i]) {
        case BlastKind.Explosion: at(r < 1.6 ? 'explosionS' : r < 3 ? 'explosion' : 'explosionL', 1.2, 2.2); break;
        // A Tank Buster's burst: the small explosion pitched up, short and hard, and a crack of
        // the sniper's round over it for the blow on the one creep.
        case BlastKind.Buster: at('explosionS', 1.15, 2, 1.3); at('sniper', 0.45, 1.6, 1.4); break;
        // A Hellfire flare-up: napalm catching, quicker and smaller; a burning crowd flares up
        // several a tick, heard as one.
        case BlastKind.Hell: if (this.once('hellFlare', 0.08)) at('ignite', 0.6, 1.4, 1.35 + Math.random() * 0.15); break;
        case BlastKind.Airstrike: at('explosionL', 1.4, 2.5, 0.96); break;
        case BlastKind.Frost: at('frost', 0.8); break;
        case BlastKind.Concussion: at('concussion', 1, 1.8); break;
        case BlastKind.Loot: {
          loot = true;
          // Unannounced (the lab's), the bag dug through, or a shrine's blade.
          finds ??= findSounds(f.notes, game.welcome?.weapons.map((w) => w.name) ?? []);
          const s = finds[nFind++] ?? (r >= 1.75 ? 'jackpot' : 'lootFound');
          if (!s) break;
          // A place's whole stash (an outpost, the plane, the station, the crypt, the bunker):
          // the bag dug through first, what came out of it after.
          if (r >= 1.25 && s !== 'lootCrate' && s !== 'jackpot' && s !== 'lootFound') {
            at('lootFound', 0.55);
            const p = this.place(x, y, 0.7, 1.5);
            if (p) this.synth.play(s, p, t0 + HAUL + Math.random() * 0.1);
          } else at(s, 0.7);
          break;
        }
        case BlastKind.Ambush: {
          at('ambush', 1, 2);
          // The dead that burst out: the three alert growls, one after another, from a random one.
          const p = this.place(x, y, 0.9, 2), k = Math.floor(Math.random() * 3);
          if (p) for (let j = 0; j < 3; j++) this.synth.play('alert', { ...p, vol: p.vol * (1 - 0.12 * j) }, t0 + 0.05 + j * 0.24 + Math.random() * 0.04, 1, undefined, 'auto', (k + j) % 3);
          break;
        }
        // A taunt's shout comes of the survivor's taunt count moving (playerSounds), not its blast.
        case BlastKind.Lightning: at('thunder', 1.1, 8); break;
        case BlastKind.Revived: at('revived_' + this.voiceOf(f.players, f.nPlayers, x, y), 0.7); break;
        case BlastKind.GuardsWake: if (this.once('alert', 2)) at('alert', 0.75, 1.6); break;
        case BlastKind.Bell: at('bell', 1, 12); break;
        // The mast's switch: the knife switch home, the set squawking into life.
        case BlastKind.Mast: at('switch', 0.9, 2); at('radio_chat', 0.8, 4); break;
        // The deck's later big places: the hulk's crash and the logs' run carry, the midway's
        // switch and its bell call the dead.
        case BlastKind.Hulk: at('slam', 1.2, 6); at('explosionS', 0.6, 4); break;
        case BlastKind.Logs: at('slam', 1, 4, 0.7); break;
        case BlastKind.Fair: at('switch', 0.8, 2); at('bell', 0.6, 8); break;
        case BlastKind.Bile: at('bile', 0.9, 1.6); break;
        case BlastKind.Bleed: at('bleed', 0.7, 1.4); break;
        case BlastKind.Skyfall: at('slam', 1.1, 2); break;
        // The cracked ground's bursts come four at a time every half second: one of them is heard.
        case BlastKind.Erupt: if (this.once('erupt', 0.2)) at('erupt', 0.5, 1.4, 0.9 + Math.random() * 0.2); break;
        case BlastKind.Breaker: if (this.once('worldbreak', 0.5)) at('worldbreak', 1.3, 4); break;
        // A crit is the feel player's (feedback): the nearest one of the frame.
      }
    }

    // Deaths: the big ones always, then the nearest few.
    const deaths: Shot[] = [];
    for (let i = 0; i < f.nDeaths; i++) {
      const k = f.dKind[i], big = BIG.has(k);
      const p = this.place(f.dX[i], f.dY[i], big ? 1.1 : 0.55, big ? 2 : 1);
      if (p) deaths.push({ x: f.dX[i], y: f.dY[i], vol: p.vol + (big ? 10 : 0), extra: k });
    }
    deaths.sort((a, b) => b.vol - a.vol);
    for (let j = 0; j < Math.min(4 - Math.round(2 * crowd), deaths.length); j++) {
      const d = deaths[j], k = d.extra!, big = BIG.has(k);
      const p = this.place(d.x, d.y, big ? 1.1 : 0.55, big ? 2 : 1)!;
      this.synth.play('death' + k, p, t0 + Math.random() * TICK);
    }

    // Blows landing, and the groaning of the dead nearby.
    // The nearest blow of the tick, and the nearest big one's, each no more often than its gap.
    strikes.sort((a, b) => b.vol - a.vol);
    for (const big of [false, true]) {
      const s = strikes.find((q) => BIG.has(q.extra!) === big);
      if (!s || !this.once(big ? 'strikeBig' : 'strike', big ? 0.2 : STRIKE_GAP0 + (STRIKE_GAP1 - STRIKE_GAP0) * crowd)) continue;
      const p = this.place(s.x, s.y, big ? 0.9 : 0.5);
      if (p) this.synth.play(big ? 'strikeBig' : 'strike', p, t0 + Math.random() * TICK);
    }
    this.crowd = crowd;
    this.windups(game, t0, hear);
    this.groan(game, near, hear, crowd);
    this.steps(game, t0, hear, crowd);

    if (loot) this.moneyAt = performance.now();
    this.effectSounds(game, t0);
    this.playerSounds(game, loot);
    this.structSounds(game);
    this.gameSounds(game);
    this.cover.onFrame(game, t0, crowd, hear);
    this.amb2.onFrame(game, t0, crowd);
    // The loops (the rotor, a fire, a minigun spinning, the weather) are moved along by listen,
    // from the drawn frames, which a hidden tab no longer draws: they would hold at their last
    // level until it showed again, so they stop here and listen starts them again.
    if (document.hidden) this.hushLoops();
    this.remember(game);
  }

  // A groan now and then from one of the dead within earshot: more of them, more often, but a
  // crowd groans no more than about once a second.
  private groan(game: Game, near: number, hear: number, crowd: number): void {
    const now = performance.now() / 1000;
    if (near === 0 || now < this.groanDue) return;
    const f = game.cur;
    // Pick one at random among those near enough: a few tries are plenty.
    for (let k = 0; k < 12; k++) {
      const i = Math.floor(Math.random() * f.nCreeps);
      const dx = f.cX[i] - this.lx, dy = f.cY[i] - this.ly;
      if (dx * dx + dy * dy > hear * hear || f.cFlags[i] & CF_ASLEEP) continue;
      const kind = f.cKind[i], big = BIG.has(kind);
      const p = this.place(f.cX[i], f.cY[i], big ? 0.8 : 0.42);
      if (p) this.synth.play('groan' + kind, p);
      break;
    }
    const rate = Math.min(2.4 - 1.4 * crowd, 0.3 * Math.sqrt(near));
    this.groanDue = now + (0.5 + Math.random()) / rate;
  }

  // Footsteps, one for every step's length of ground covered: a survivor's step lengthens
  // with speed as the legs do, a creep's with its size. Only the nearest of the dead are
  // heard stepping, fewer in a crowd, and none of it when the mix is busy.
  private steps(game: Game, t0: number, hear: number, crowd: number): void {
    const f = game.cur, n = ++this.serial, quiet = this.synth.busy < STEP_BUSY;
    // The share of the tick at which a step falls, from what is left over past it.
    const walk = (acc: Float32Array, id: number, d: number, len: number): number => {
      acc[id] += d;
      if (acc[id] < len) return -1;
      acc[id] = Math.min(acc[id] - len, len * 0.5);
      return Math.max(0, 1 - acc[id] / d);
    };
    for (let i = 0; i < f.nPlayers; i++) {
      const p = f.players[i], id = p.id;
      const d = Math.hypot(p.x - this.pSx[id], p.y - this.pSy[id]), seen = this.pSeen[id] === n - 1;
      this.pSx[id] = p.x; this.pSy[id] = p.y; this.pSeen[id] = n;
      // A dash covers a metre in a tick and has a sound of its own.
      if (!seen || d > 0.9 || !(p.flags & PF_ALIVE) || !(p.flags & PF_CONNECTED)) { this.pWalk[id] = Math.random() * 0.4; continue; }
      const u = walk(this.pWalk, id, d, Math.min(1.3, Math.max(0.36, 0.3 + 0.11 * d / TICK)));
      if (u < 0 || !quiet) continue;
      const q = this.place(p.x, p.y, STEP);
      if (q) this.synth.play('step', q, t0 + u * TICK);
    }
    const heard: { x: number; y: number; near: number; u: number; big: boolean }[] = [];
    const creeps = game.welcome!.creeps;
    for (let i = 0; i < f.nCreeps; i++) {
      const id = f.cId[i], x = f.cX[i], y = f.cY[i], dx = x - this.lx, dy = y - this.ly;
      if (dx * dx + dy * dy > hear * hear || f.cFlags[i] & CF_ASLEEP) continue;
      const d = Math.hypot(x - this.cSx[id], y - this.cSy[id]), seen = this.cSeen[id] === n - 1;
      this.cSx[id] = x; this.cSy[id] = y; this.cSeen[id] = n;
      const k = f.cKind[i], len = 0.3 + (creeps[k]?.radius ?? 0.45) * 0.8;
      if (!seen || d > 1) { this.cWalk[id] = Math.random() * len; continue; }
      const u = walk(this.cWalk, id, d, len);
      if (u >= 0) heard.push({ x, y, near: -(dx * dx + dy * dy) + (BIG.has(k) ? 1e4 : 0), u, big: BIG.has(k) });
    }
    if (!quiet) return;
    // The big ones first: their tread is heard over the rest.
    heard.sort((a, b) => b.near - a.near);
    for (let j = 0; j < Math.min(Math.round(CREEP_STEPS - crowd), heard.length); j++) {
      const s = heard[j];
      const q = this.place(s.x, s.y, s.big ? BIG_STEP : CREEP_STEP, s.big ? 1.4 : 1);
      if (q) this.synth.play(s.big ? 'bigStep' : 'creepStep', q, t0 + s.u * TICK);
    }
  }

  // A big one drawing up to strike, heard before the blow: the nearest one that has just
  // started, at most a few a second.
  private windups(game: Game, t0: number, hear: number): void {
    const f = game.cur;
    let best = -1, bd = Infinity;
    for (let i = 0; i < f.nCreeps; i++) {
      const id = f.cId[i], wind = f.cFlags[i] & CF_WINDUP ? 1 : 0, was = this.cWind[id];
      this.cWind[id] = wind;
      if (wind && !was && f.cKind[i] === BURSTER) {
        // A burster lighting its fuse is heard every time: it is the warning to run.
        const p = this.place(f.cX[i], f.cY[i], 0.9);
        if (p) this.synth.play('burstFuse', p, t0);
        continue;
      }
      if (!wind || was || !BIG.has(f.cKind[i])) continue;
      const d = Math.hypot(f.cX[i] - this.lx, f.cY[i] - this.ly);
      if (d < hear && d < bd) { bd = d; best = i; }
    }
    if (best < 0 || !this.once('windup', 0.3)) return;
    const p = this.place(f.cX[best], f.cY[best], 0.6);
    if (p) this.synth.play('windup', p, t0, f.cKind[best] === 3 ? 1.1 : 0.85);
  }

  // The evolution of weapon w a shot from (x, y) came from: whoever stands there with it in
  // hand, 0 if nobody does (a shot does not say who fired it).
  private shooterEvo(ps: Player[], n: number, x: number, y: number, w: number): number {
    for (let i = 0; i < n; i++) {
      const p = ps[i];
      if (p.cur === w && (p.x - x) ** 2 + (p.y - y) ** 2 < 0.36) return p.evo[w];
    }
    return 0;
  }

  private spinning(ps: Player[], n: number, x: number, y: number): void {
    for (let i = 0; i < n; i++) {
      const p = ps[i];
      if (p.cur !== MINIGUN || Math.abs(p.x - x) > 1.5 || Math.abs(p.y - y) > 1.5) continue;
      let s = this.spins.get(p.id);
      if (!s) {
        const loop = this.synth.loop('spin');
        if (!loop) return;
        this.spins.set(p.id, s = { loop, until: 0, rate: 0.3 });
      }
      s.until = this.synth.now + 0.25;
      return;
    }
  }

  // Whose voice a shout or a gasp at (x, y) is: the nearest survivor's, a man's or a woman's
  // by how they look (androgynous ones by their id).
  private voiceOf(ps: Player[], n: number, x: number, y: number): 'm' | 'f' {
    let best: Player | null = null, bd = Infinity;
    for (let i = 0; i < n; i++) { const d = Math.hypot(ps[i].x - x, ps[i].y - y); if (d < bd) { bd = d; best = ps[i]; } }
    return best ? voice(best) : 'm';
  }

  private effectSounds(game: Game, t0: number): void {
    const f = game.cur, seen = new Set<string>(), me = game.me();
    for (let i = 0; i < f.nEffects; i++) {
      const kind = f.eKind[i], x0 = f.eX0[i], y0 = f.eY0[i], x = f.eX[i], y = f.eY[i];
      const key = `${kind}:${Math.round(x0 * 8)}:${Math.round(y0 * 8)}:${Math.round(x * 8)}:${Math.round(y * 8)}`;
      seen.add(key);
      if (this.effects.has(key)) continue;
      this.effects.set(key, { kind, x, y, x0, y0 });
      const at = (name: string, px: number, py: number, loud: number, reach = 1.4, t = t0) => {
        const p = this.place(px, py, loud, reach);
        if (p) this.synth.play(name, p, t);
      };
      switch (kind) {
        // Your own throw was sounded when you threw it.
        case EffectKind.Grenade: if (!(me && Math.hypot(x0 - me.x, y0 - me.y) < 2 && this.heard('grenade'))) at('grenade', x0, y0, 0.6); break;
        case EffectKind.Napalm: at('ignite', x, y, 0.9, 1.6); break;
        // The jets are timed to be right overhead as the bombs land.
        case EffectKind.AirTarget: at('jets', x, y, 1, 5, t0 + Math.max(0, f.eLeft[i] / 10 - 2.2)); break;
        case EffectKind.Slam: at('groan3', x0, y0, 1, 1.8); break;
        case EffectKind.Bile: at('retch', x0, y0, 0.8, 1.6); break;
        case EffectKind.Acid: at('sizzle', x, y, 0.5); break;
        case EffectKind.Spit: if (this.once('spit', 0.08)) at('spit', x0, y0, LOUD.spit); break;
      }
    }
    for (const [key, e] of this.effects) {
      if (seen.has(key)) continue;
      this.effects.delete(key);
      const p = (loud: number, reach = 1.6) => this.place(e.x, e.y, loud, reach);
      if (e.kind === EffectKind.Slam) { const q = p(1.1, 2); if (q) this.synth.play('slam', q, t0); }
      if (e.kind === EffectKind.Drop) { const q = p(0.9); if (q) this.synth.play('crateLand', q, t0); }
      if (e.kind === EffectKind.Spit && this.once('splat', 0.1)) { const q = p(0.3, 1); if (q) this.synth.play('boneLand', q, t0, 1.6); }
    }
  }

  private playerSounds(game: Game, loot: boolean): void {
    const f = game.cur, me = game.welcome!.you;
    // Taunts, yours and everyone's, each the line every page hears (taunt.ts).
    for (const s of this.taunts.read(f.players, f.nPlayers, me, performance.now())) {
      const q = s.mine ? this.flat(TAUNT_LOUD) : this.place(s.x, s.y, TAUNT_LOUD, TAUNT_REACH);
      if (q) this.synth.play(s.name, q, 0, 1, s.mine ? Prio.Own : undefined, 'auto', s.line);
    }
    for (let i = 0; i < f.nPlayers; i++) {
      const p = f.players[i], id = p.id, was = this.pFlags[id], mine = id === me;
      if (!(p.flags & PF_CONNECTED)) continue;
      const g = voice(p);
      const here = (loud: number) => mine ? this.flat(loud) : this.place(p.x, p.y, loud * 0.8);
      if (p.flags & PF_HURT && !(was & PF_HURT) && p.flags & PF_ALIVE && this.once('hurt' + id, 0.45)) {
        const q = here(0.75); if (q) this.synth.play('hurt_' + g, q, 0, 1, mine ? Prio.Own : undefined);
      }
      if (was & PF_ALIVE && !(p.flags & PF_ALIVE)) { const q = here(0.9); if (q) this.synth.play('down_' + g, q, 0, 1, mine ? Prio.Cue : undefined); }
      // Worldsplitter raised: the ground groaning under the blade.
      if (p.art === Art.Split && this.pArt[id] !== Art.Split) { const q = here(0.9); if (q) this.synth.play('splitRaise', q, 0, 1, mine ? Prio.Own : undefined); }
      if (!mine) continue;
      // Yours only: the gun in your hands, the kit on your back, the money in your pocket.
      const alive = (p.flags & PF_ALIVE) !== 0;
      if (alive && p.cur !== this.pCur[id]) this.synth.play('switch', this.flat(0.7), 0, 1, Prio.Own);
      else if (alive && p.cur < 6) {
        // Run dry, the trigger falls on an empty chamber before the hands go to the reload.
        if (p.flags & PF_RELOADING && !(was & PF_RELOADING) && !this.heard('reload')) {
          const dry = p.ammo === 0;
          if (dry) this.synth.play('dry', this.flat(0.8), 0, 1, Prio.Own);
          this.synth.play('reload' + p.cur, this.flat(1), dry ? this.synth.now + DRY : 0, 1, Prio.Own);
        }
        if (!(p.flags & PF_RELOADING) && was & PF_RELOADING) this.synth.play('reloaded' + p.cur, this.flat(1), 0, 1, Prio.Own);
      }
      if (p.heal > 0 && this.pHeal[id] <= 0 && !this.heard('medkit')) this.synth.play('medkit', this.flat(0.55));
      // A kill of your own shooting: a knock, rising a little with each one in quick succession.
      if (alive && p.kills > this.pKills[id] && p.flags & PF_FIRING) {
        const now = performance.now() / 1000;
        if (now - this.killAt > KILL_GAP) {
          this.streak = now - this.killAt < KILL_STREAK ? Math.min(8, this.streak + 1) : 0;
          this.killAt = now;
          this.synth.play('kill', this.flat(0.85), 0, 1 + KILL_RISE * this.streak);
        }
      }
      if (alive && p.ult >= 1 && this.pUlt[id] < 1) this.synth.play('ultReady', this.flat(0.45));
      if (alive && p.hp > 0 && p.hp < p.maxHp * HEART) {
        const now = performance.now() / 1000;
        if (now >= this.heartDue) { this.heartDue = now + HEART_GAP; this.synth.play('heart', this.flat(0.4)); }
      }
      if (p.stunned && !this.pStun[id]) this.synth.play('tinnitus', this.flat(0.5), 0, 1, Prio.Cue);
      const ups = upgrades(p), buys = purchases(p);
      if (p.flags & PF_ARMORY && !loot) {
        if (ups > this.pUps[id]) this.synth.play('upgrade', this.flat(0.55));
        else if (buys > this.pBuys[id]) { this.synth.play('coins', this.flat(0.55)); this.moneyAt = performance.now(); }
      }
    }
  }

  private structSounds(game: Game): void {
    const f = game.cur, m = this.slots;
    for (let i = 0; i < f.nStructs; i++) {
      const cx = f.sX[i] + f.sW[i] / 2, cy = f.sY[i] + f.sH[i] / 2;
      if (m.built(f, i)) { const p = this.place(cx, cy, 0.6); if (p && !this.heard(`build:${f.sX[i]}:${f.sY[i]}`)) this.synth.play('hammer', p); }
      else if (f.sAlive[i] && m.levelOf(f, i) > m.level[i]) { const p = this.place(cx, cy, 0.55); if (p) this.synth.play('upgrade', p); }
      else if (!f.sAlive[i] && i < m.n && m.alive[i]) {
        // Sold whole, or knocked down: one that went at a quarter of its health or more was sold.
        const p = this.place(cx, cy, m.hpFrac[i] > 0.25 ? 0.5 : 0.85, 1.5);
        if (p) this.synth.play(m.hpFrac[i] > 0.25 ? 'coins' : 'crumble', p);
        if (m.hpFrac[i] > 0.25 && f.sOwner[i] === game.welcome!.you) this.moneyAt = performance.now();
      }
      if (f.sAlive[i] && f.sKind[i] === K_CORE) {
        const hp = f.sHp[i];
        if (this.coreHp >= 0 && hp < this.coreHp && f.phase === Phase.Wave && this.once('klaxon', 7)) { this.synth.play('klaxon', this.flat(0.35), 0, 1, Prio.Cue); this.synth.duckWorld(4, 0.8); }
        this.coreHp = hp;
      }
    }
  }

  private gameSounds(game: Game): void {
    const f = game.cur;
    let sirens = false;
    if (this.phase >= 0 && f.phase !== this.phase) {
      sirens = true;
      // Every tenth wave brings a boss, and its siren wails rather than holding.
      const s = f.phase === Phase.Wave ? (f.wave % 10 === 0 ? 'sirenBoss' : 'sirenWave') : f.phase === Phase.Over ? 'sirenOver' : this.phase === Phase.Wave ? 'sirenClear' : '';
      if (s) { this.synth.play(s, this.flat(s === 'sirenClear' ? 0.4 : s === 'sirenBoss' ? 0.6 : 0.5), 0, 1, Prio.Cue); this.synth.duckWorld(3, s === 'sirenBoss' ? 3.5 : 2); }
    }
    if (f.phase === Phase.Build && f.pausedBy < 0) {
      const secs = Math.ceil(f.phaseLeft / 10);
      if (secs !== this.secs && secs >= 1 && secs <= 3) this.synth.play(secs === 1 ? 'beepGo' : 'beep', this.flat(0.4), 0, 1, Prio.Cue);
      this.secs = secs;
    } else this.secs = -1;
    // A radio game's radio opening squawks the danger call; the call deadline sounds the
    // klaxon at RADIO_URGENT seconds left and the countdown's beeps over its last five.
    const radio = f.evac === EvacStage.Radio && f.phase !== Phase.Over;
    if (radio && !this.radioOpen && this.phase >= 0) this.ui('radio_danger', 0.55, 0.3);
    if (radio && f.pausedBy < 0) {
      const secs = Math.ceil(f.evacLeft);
      if (secs !== this.callSecs && this.callSecs >= 0) {
        if (secs === RADIO_URGENT) { this.synth.play('klaxon', this.flat(0.35), 0, 1, Prio.Cue); this.synth.duckWorld(4, 0.8); }
        if (secs >= 1 && secs <= 5) this.synth.play('beep', this.flat(0.4), 0, 1, Prio.Cue);
      }
      this.callSecs = secs;
    } else if (!radio) this.callSecs = -1;
    this.radioOpen = radio;
    for (const n of f.notes) {
      if (n.level === 3) this.ui('radio_chat', 0.45, 0.3);
      else if (!sirens && n.level === 1) this.ui('radio_good', 0.4, 0.6);
      else if (!sirens && n.level === 2) this.ui('radio_bad', 0.45, 0.6);
    }
    for (const g of f.pings) {
      const name = g.kind === PingKind.Danger ? 'radio_danger' : g.kind === PingKind.Loot ? 'radio_loot' : g.kind === PingKind.Defend ? 'radio_defend' : 'radio_here';
      this.ui(name, 0.45, 0.2);
    }
  }

  private remember(game: Game): void {
    const f = game.cur;
    this.cover.remember(game);
    this.phase = f.phase;
    this.taunts.remember(f.players, f.nPlayers);
    for (let i = 0; i < f.nPlayers; i++) {
      const p = f.players[i], id = p.id;
      this.pFlags[id] = p.flags; this.pCur[id] = p.cur; this.pHeal[id] = p.heal; this.pStun[id] = p.stunned ? 1 : 0; this.pArt[id] = p.art;
      this.pBuys[id] = purchases(p); this.pUps[id] = upgrades(p); this.pKills[id] = p.kills; this.pUlt[id] = p.ult;
    }
    this.slots.remember(f);
    this.effects.clear();
    for (let i = 0; i < f.nEffects; i++) {
      const key = `${f.eKind[i]}:${Math.round(f.eX0[i] * 8)}:${Math.round(f.eY0[i] * 8)}:${Math.round(f.eX[i] * 8)}:${Math.round(f.eY[i] * 8)}`;
      this.effects.set(key, { kind: f.eKind[i], x: f.eX[i], y: f.eY[i], x0: f.eX0[i], y0: f.eY0[i] });
    }
  }
}


// Everything a survivor has bought, as one count that only goes up with buying.
function purchases(p: Player): number {
  let n = p.medkits;
  for (let w = p.owned; w; w &= w - 1) n++;
  for (let i = 0; i < 4; i++) n += p.gear[i] + p.abLevel[i];
  return n;
}
// A weapon's track raised or its evolution chosen: an evolution has no sound of its own.
function upgrades(p: Player): number {
  let n = 0;
  for (let i = 0; i < p.levels.length; i++) n += p.levels[i];
  for (let i = 0; i < p.evo.length; i++) n += p.evo[i];
  return n;
}
