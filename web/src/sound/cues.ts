import { K_CORE, PF_ALIVE, PF_CONNECTED, Phase, type Frame, type Welcome } from '../protocol';
import type { Game } from '../state';
import type { Synth } from './synth';
import { mvp } from '../hud/mvp';
import { pickSting } from './sting';

// The recorded cues, put in by the build (web/build.mjs): JSON of name -> MP3 in base64, from
// src/sound/cues (see CREDITS.md there).
declare const __SOUND_CUES__: string;

// The game's musical cues: a few seconds of music, once, when the night turns. A wave starting,
// a boss wave (every tenth), a wave cleared, a last stand (the generator nearly gone, or one
// survivor left standing of several), the evac called, the Huey away with survivors or the game
// lost, and the generator raised a tier. Read off the frames like every other sound: nothing is
// sent for them.
//
// They are not anywhere, so they skip the world's placing, muffling and ducking, and go in
// through a bus of their own, a gain into the mix before the limiter: the VOLUME setting applies
// to them, and the MUSIC setting through level.
//
// The recordings are decoded once, the first frame the sound engine is running, off the page's
// thread; a cue asked for before its recording is ready is let go: a late cue says the wrong thing.

//
// At a game's end the MVP's soundbite, when they brought one (the END_SOUND setting), plays in
// place of victory or defeat, never with it: td says who has one, so at the end the page knows
// whether to wait for it (the frame that ends the game can come over UDP before it, over TCP);
// it waits up to BITE_WAIT, and plays its own cue if the soundbite has not come or will not
// decode by then, or names a player the page does not take for the MVP. It goes the way the
// other cues go, through the bus, so VOLUME and MUSIC set its level as they do theirs.

type Name = 'waveStart' | 'boss' | 'waveClear' | 'lastStand' | 'evac' | 'victory' | 'defeat' | 'tierUp' | 'soundbite';

// The soundbite's caps, as internal/endsound has them: the longest a file may be, and how much
// of it plays, the last of that fading out. A buffer longer than the file cap is not played.
const END_MAX_SECONDS = 60, END_PLAY_SECONDS = 15, END_FADE_SECONDS = 1;
// How long the end waits for the MVP's soundbite before playing its own cue, in ms.
const BITE_WAIT = 3000;

// Each cue's level, how much it matters (a cue does not cut off one that matters more), and
// how long after the turn it comes in. The phase cues land on top of sound.ts's sirens, so they
// wait for the siren to be heard first and sit under it.
const CUE: Record<Name, { vol: number; prio: number; delay: number }> = {
  waveStart: { vol: 0.32, prio: 2, delay: 0.5 },
  boss: { vol: 0.42, prio: 3, delay: 0.9 },
  waveClear: { vol: 0.4, prio: 2, delay: 0.35 },
  lastStand: { vol: 0.42, prio: 2, delay: 0 },
  evac: { vol: 0.45, prio: 3, delay: 0.4 },
  victory: { vol: 0.5, prio: 4, delay: 0.8 },
  defeat: { vol: 0.5, prio: 4, delay: 1 },
  tierUp: { vol: 0.32, prio: 1, delay: 0 },
  soundbite: { vol: 0.5, prio: 4, delay: 0.8 },
};
// A wave's start has several stings, cues/waveStart.mp3 and waveStart2.mp3 on: each wave plays
// one of those decoded at random, never the last one again, so the turn does not wear into the
// same three seconds forty times a game. The other cues have one recording each.
const STING = /^waveStart\d*$/;
// The generator below this share of its health in a wave is a last stand.
const CORE_LOW = 0.25;
// How long a cue playing out takes to get out of the way of the next.
const FADE = 0.25;

interface Playing { src: AudioBufferSourceNode; g: GainNode; prio: number; end: number }

export class Cues {
  private bus: GainNode | null = null;
  private bufs = new Map<string, AudioBuffer>();
  // The wave's sting played last, by file name.
  private sting: string | null = null;
  private decoding = false;
  private now: Playing | null = null;
  // The last frame's state the turns are read against, for the welcome it belongs to.
  private wd: Welcome | null = null;
  private phase = -1; private tier = 0;
  // Whether this wave has had its last stand.
  private stood = false;
  // Who has a soundbite, a bit per player ID; the MVP's soundbite as it came and once decoded
  // (failed if it would not); and, at the end, whose is awaited, the cue that plays if it does
  // not come, and until when (performance.now()).
  private bites = 0;
  private bite: { id: number; raw: ArrayBuffer | null; buf: AudioBuffer | null; failed: boolean } | null = null;
  private waiting: { id: number; cue: Name; until: number } | null = null;

  constructor(private readonly synth: Synth) {}

  // forget drops what a game's welcome replaces: who has a soundbite, and any soundbite.
  forget(): void { this.bites = 0; this.bite = null; this.waiting = null; }

  // soundbites is who has a soundbite now.
  soundbites(mask: number): void { this.bites = mask; }

  // soundbite takes the MVP's soundbite, decoded once the sound has started.
  soundbite(id: number, mp3: ArrayBuffer): void {
    this.bite = { id, raw: mp3, buf: null, failed: false };
    this.decodeBite();
  }

  private decodeBite(): void {
    const ctx = this.synth.ctx, b = this.bite;
    if (!ctx || !b || !b.raw) return;
    const raw = b.raw;
    b.raw = null;
    ctx.decodeAudioData(raw).then((buf) => {
      if (buf.duration > END_MAX_SECONDS + 0.05) b.failed = true;
      else b.buf = buf;
      if (this.bite === b) this.settle();
    }, () => { b.failed = true; if (this.bite === b) this.settle(); });
  }

  // over is the game's end: the MVP's soundbite if they have one, else victory or defeat.
  private over(f: Frame): void {
    const cue: Name = escaped(f) ? 'victory' : 'defeat';
    const m = mvp(f.players.slice(0, f.nPlayers));
    if (!m || !((this.bites >> m.id) & 1)) { this.play(cue); return; }
    this.waiting = { id: m.id, cue, until: performance.now() + BITE_WAIT };
    this.settle();
  }

  // settle plays what the end waits for once it can: the soundbite when it is here and is the
  // MVP's, the cue when it will not be.
  private settle(): void {
    const w = this.waiting, b = this.bite;
    if (!w) return;
    if (b && b.id === w.id && b.buf) { this.waiting = null; this.play('soundbite', b.buf); return; }
    if ((b && (b.id !== w.id || b.failed)) || performance.now() > w.until) { this.waiting = null; this.play(w.cue); }
  }

  // level follows the MUSIC setting (0..100): the default 50 plays the cues as cut, 0 silences
  // them, 100 lifts them half again.
  level(music: number): void {
    if (!this.bus || !this.synth.ctx) return;
    this.bus.gain.setTargetAtTime(Math.min(1.5, Math.max(0, music / 50)), this.synth.ctx.currentTime, 0.05);
  }

  private connect(): void {
    const ctx = this.synth.ctx, input = this.synth.input;
    if (this.bus || !ctx || !input) return;
    this.bus = ctx.createGain();
    this.bus.connect(input);
  }

  onFrame(game: Game): void {
    const wd = game.welcome;
    if (!wd) return;
    const f = game.cur;
    // A new game, or the first frame of this one: only read.
    if (wd !== this.wd) { this.wd = wd; this.remember(f); this.stood = false; return; }
    if (this.synth.ready) { this.connect(); this.decode(); this.decodeBite(); }
    const was = this.phase, tierWas = this.tier;
    this.remember(f);
    if (!this.synth.ready) return;
    this.settle();

    if (f.phase !== was) {
      this.stood = false;
      if (f.phase === Phase.Wave) this.play(f.wave % 10 === 0 ? 'boss' : 'waveStart');
      else if (f.phase === Phase.Evac) this.play('evac');
      else if (f.phase === Phase.Over) this.over(f);
      else if (was === Phase.Wave) this.play('waveClear');
      return;
    }
    if (wd.tiers && f.tier > tierWas) this.play('tierUp');
    if (f.phase === Phase.Wave && !this.stood && lastStand(f)) this.stood = this.play('lastStand');
  }

  private remember(f: Frame): void {
    this.phase = f.phase;
    this.tier = f.tier;
  }

  // play starts a cue, true if it did; buf is the recording, the cue's own unless given (for a
  // wave's start, one of its stings).
  private play(name: Name, buf = name === 'waveStart' ? this.pickSting() : this.bufs.get(name)): boolean {
    const ctx = this.synth.ctx, bus = this.bus;
    if (!ctx || !buf || !bus) return false;
    const c = CUE[name], t = ctx.currentTime, at = t + c.delay;
    const old = this.now;
    if (old && old.end > t) {
      if (old.prio > c.prio) return true;
      old.g.gain.setTargetAtTime(0, Math.max(t, at - FADE), FADE / 3);
      try { old.src.stop(at + FADE); } catch { /* already stopped */ }
    }
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf;
    g.gain.value = c.vol;
    src.connect(g).connect(bus);
    src.start(at);
    // A soundbite plays its first END_PLAY_SECONDS, fading out over the last of them.
    let len = buf.duration;
    if (name === 'soundbite' && len > END_PLAY_SECONDS) {
      len = END_PLAY_SECONDS;
      g.gain.setValueAtTime(c.vol, at + len - END_FADE_SECONDS);
      g.gain.linearRampToValueAtTime(0, at + len);
      src.stop(at + len);
    }
    const p: Playing = { src, g, prio: c.prio, end: at + len };
    this.now = p;
    src.onended = () => { g.disconnect(); if (this.now === p) this.now = null; };
    // The world steps back a little under the music, as under the sirens.
    this.synth.duckWorld(2, c.delay + Math.min(2, len / 2));
    this.synth.plays.set('cue:' + name, (this.synth.plays.get('cue:' + name) ?? 0) + 1);
    return true;
  }

  // pickSting is a wave's sting to play, undefined if none has decoded.
  private pickSting(): AudioBuffer | undefined {
    const s = pickSting([...this.bufs.keys()].filter((n) => STING.test(n)), this.sting);
    if (s === null) return undefined;
    this.sting = s;
    return this.bufs.get(s);
  }

  // decode starts every recording decoding, once.
  private decode(): void {
    const ctx = this.synth.ctx;
    if (this.decoding || !ctx) return;
    this.decoding = true;
    let all: Record<string, string>;
    try { all = JSON.parse(__SOUND_CUES__); } catch { return; }
    for (const [name, b64] of Object.entries(all)) {
      const bin = atob(b64), a = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
      ctx.decodeAudioData(a.buffer).then((b) => { this.bufs.set(name, b); }, () => { /* left out: the game goes on without it */ });
    }
  }
}

// escaped: the game ended with the Huey gone and someone aboard it.
function escaped(f: Frame): boolean {
  for (let i = 0; i < f.nPlayers; i++) if (f.players[i].aboard) return true;
  return false;
}

// lastStand: the generator below CORE_LOW of its health, or one survivor standing of two or more.
function lastStand(f: Frame): boolean {
  for (let i = 0; i < f.nStructs; i++) {
    if (f.sAlive[i] && f.sKind[i] === K_CORE && f.sMaxHp[i] > 0 && f.sHp[i] < f.sMaxHp[i] * CORE_LOW) return true;
  }
  let here = 0, up = 0;
  for (let i = 0; i < f.nPlayers; i++) {
    const p = f.players[i];
    if (!(p.flags & PF_CONNECTED)) continue;
    here++;
    if (p.flags & PF_ALIVE) up++;
  }
  return here >= 2 && up === 1;
}
