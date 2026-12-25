import { CameraRig, LENS } from './camera';
import { Controller } from './controller';
import type { TdDemo } from './demo';
import type { DemoHost, DemoOptions } from './demo/host';
import { Hud } from './hud/hud';
import { pathLabel } from './hud/link';
import { Labels } from './hud/labels';
import { Splash } from './hud/splash';
import { DROP_HOLD, Input } from './input';
import { Kiosk } from './kiosk';
import type { Lab } from './lab';
import { type Handlers, sendNumbered, type Transport, WsTransport } from './net';
import { EvacStage, HUEY_LIGHT, opening, PF_ALIVE, PF_ARMORY, Phase, PingKind, SiteKind, sightMul, siteX, siteY, TTrack, TURRET_TRACKS, turretRange, type PathMsg, type Welcome, wreck } from './protocol';
import { carpetLine } from './carpetline';
import { CarpetPreview } from './scene/carpet';
import { Creeps } from './scene/creeps';
import { Detail } from './scene/detail';
import { Wasteland } from './scene/wasteland';
import { Effects } from './scene/effects';
import { Helis } from './scene/heli';
import { Heroes } from './scene/heroes';
import { hitFrame } from './scene/hero/input';
import { Bones } from './scene/hero/bones';
import { stage } from './scene/stage';
import { Guns } from './scene/guns';
import { Loot } from './scene/loot';
import { Overlays } from './scene/overlays';
import { flags, loadFlags } from './flags';
import { afterLoss, markFailed, markProven, webgpuFailed, webgpuProven } from './gpu';
import { Routes } from './route';
import { K_CANNON, K_FROST, K_GATE, K_GUN, K_MISSILE, K_SNIPER, K_TESLA, SNIPER_HEAD_Y, Structs, litMaterial, turretDrawnY } from './scene/structs';
import { Flares } from './scene/flare';
import { type Spike, skinSpike } from './scene/hero/skinspike';
import { FogOfWar } from './scene/fow';
import { Terrain } from './scene/terrain';
import { Weather } from './scene/weather';
import type * as THREE from 'three/webgpu';
import { playerColor } from './scene/util';
import { Sound } from './sound/sound';
import { World } from './scene/world';
import { Game } from './state';
import { keyboard } from './keys';
import { showRoute } from './routehold';
import { ALL_TAUNT_LINES } from './sound/taunt';

// #demo&vol=40&music=30&drop&fog&weather=3&down&corehp=0.3&creeps=5000&phase=build&cam=x,y,yawDeg,dist&build=5&armory&help&score&shot&f3&sel=struct:12&mouse=x,y&evo=8.1.5&breaker&searched&gateopen&route&churn&fixwait=42&corewait=3&altar&carpet=run&aim=3&webgl&losefirst
// A malformed escape is left as typed rather than failing the start.
function unescape(v: string): string {
  try { return decodeURIComponent(v); } catch { return v; }
}

function params(): Map<string, string> {
  const m = new Map<string, string>();
  for (const part of location.hash.slice(1).split('&')) {
    if (!part) continue;
    const i = part.indexOf('=');
    m.set(i < 0 ? part : part.slice(0, i), i < 0 ? '' : unescape(part.slice(i + 1)));
  }
  return m;
}

// The demo and the lab are a script of their own, fetched for #demo and #lab only. A classic
// script, like app.js, so the demo still opens straight from disk.
function loadDemo(): Promise<TdDemo> {
  return new Promise((ok, fail) => {
    const sc = document.createElement('script');
    sc.src = 'demo.js';
    sc.onload = () => ok((window as unknown as { tdDemo: TdDemo }).tdDemo);
    sc.onerror = () => fail(new Error('could not load demo.js'));
    document.head.append(sc);
  });
}

// forced: why WebGL2 was asked for, empty to try WebGPU first. lose: the WebGPU device is lost
// at its first frame, as a faulty browser loses it (#losefirst).
async function makeWorld(app: HTMLElement, forced: string, lose: boolean): Promise<World> {
  const mk = () => {
    const c = document.createElement('canvas');
    c.className = 'view';
    c.tabIndex = 0;
    app.prepend(c);
    return c;
  };
  let why = forced ? `forced: ${forced}` : 'no navigator.gpu';
  if (!forced && 'gpu' in navigator) {
    const canvas = mk();
    const w = new World(canvas, false);
    try {
      await w.init();
      if (w.backend !== 'WebGPU' || (webgpuProven() && !lose)) return w;
      const lost = await w.trial(lose);
      if (lost === null) { markProven(); return w; }
      console.warn('taildefense: GPU device lost at its first frame, falling back to WebGL2:', lost);
      why = 'GPU device lost at start';
      // A loss made on purpose says nothing of the browser.
      if (!lose) markFailed();
    } catch (e) {
      console.warn('taildefense: WebGPU init failed, falling back to WebGL2', e);
      why = World.reason(e);
    }
    w.renderer.dispose();
    canvas.remove();
  }
  // A fresh canvas: one that already handed out a WebGPU context cannot give a WebGL one. Older
  // GPUs can refuse a multisampled WebGL2 context, so the last try goes without antialiasing.
  let err: unknown;
  for (const aa of [true, false]) {
    const canvas = mk();
    const w = new World(canvas, true, aa);
    try { await w.init(); w.why = why; return w; } catch (e) {
      console.warn(`taildefense: WebGL2 init failed (antialias ${aa})`, e);
      err = e;
      canvas.remove();
    }
  }
  throw new Error(probeWebGL2() ? `WebGL2 failed to start: ${(err as Error)?.message ?? err}` : NO_WEBGL2);
}

// NO_WEBGL2 explains a browser that gives no WebGL2 context at all, three.js's least backend.
const NO_WEBGL2 = 'This browser has no WebGL2. Use a current Chrome, Firefox or Safari (15 or newer) '
  + 'and turn on hardware acceleration (in Chrome: Settings, System, "Use graphics acceleration"; '
  + 'chrome://gpu shows what is blocked).';

function probeWebGL2(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return !!gl;
}

async function main(): Promise<void> {
  const app = document.getElementById('app')!;
  const P = params();
  // The boot splash covers loading; #nosplash skips it, #splash=1.4 holds it at 1.4 s in.
  const splash = P.has('nosplash') || P.has('nohud') || P.get('lab') === 'art' ? null : new Splash(document.body, P.has('splash') ? Number(P.get('splash')) || 0 : -1);
  // #lab poses every creep and survivor animation side by side on the demo's world.
  const labMode = P.has('lab');
  const realNow = performance.now.bind(performance);
  // #lab&fps=N: the page's clock goes a fixed 1/N s each rendered frame, whatever the frame
  // took, so a shot shows the scene at an exact time. &freeze=T holds it at T s into the lab
  // (60 frames a second when no &fps is given); tdClock.step(k), and tools/shot.py --step K,
  // then moves it on k frames, each drawn.
  const fixed = labMode && (Number(P.get('fps')) > 0 || P.has('freeze'))
    ? { n: Number(P.get('fps')) || 60, t: realNow(), freeze: P.has('freeze') ? Number(P.get('freeze')) || 0 : -1, pending: 0, done: [] as (() => void)[] }
    : null;
  if (fixed) {
    performance.now = () => fixed.t;
    // Moves the held clock on k frames; resolves once the last of them is on the screen.
    (window as unknown as { tdClock: unknown }).tdClock = {
      step: (k = 1) => new Promise<void>((ok) => { fixed.pending += Math.max(0, Math.floor(k)); fixed.done.push(ok); }),
      get t() { return fixed.t; },
      // Seconds since the lab began (what &freeze counts), 0 before.
      get lab() { return labAt > 0 ? (fixed.t - labAt) / 1000 : 0; },
    };
  } else if (labMode && Number(P.get('slow')) > 0) {
    // #lab&slow=F: the whole page's clock at F of its speed, to look at a move frame by frame.
    const t0 = realNow(), f = Number(P.get('slow'));
    performance.now = () => t0 + (realNow() - t0) * f;
  }
  // #lab&prof: Heroes.update's cost on the real clock, logged every 2 s and kept in
  // window.tdProf. #lab&bones: the survivors' joints, hands' and grips' axes and planted feet.
  const prof = labMode && P.has('prof') ? { ms: 0, frames: 0, heroes: 0, since: realNow() } : null;
  let lab: Lab | null = null;
  // #lab=art is the reference line-up, held beside docs/artdirection.png: on plain ground,
  // still, with no HUD. &plain, &still and &nohud give any other lab view the same.
  const artLab = labMode && P.get('lab') === 'art';
  // #lab=places is a plain map of its own: &plain would take its ground away.
  const plain = labMode && (artLab || P.has('plain')) && P.get('lab') !== 'places', still = labMode && (artLab || P.has('still'));
  if (artLab || P.has('nohud')) document.body.classList.add('nohud');
  // still: the moment every pose holds at, 0 while time runs.
  let heldAt = 0;
  let demoKit: TdDemo | null = null, demoHost: DemoHost | null = null;
  const demo = P.has('demo') || labMode;
  // The browser's shortcuts and menus kept off a real game; the demo, the lab and #dev keep
  // them, DevTools above all.
  const kiosk = demo || P.has('dev') ? null : new Kiosk();
  splash?.progress(0.05);
  // The HUD's face (web/fonts) loads while the renderer starts, so the canvas labels are in it
  // from their first frame; the one variable file holds every weight.
  const face = document.fonts.load('600 14px "Fira Code"').catch(() => []);
  // The keyboard's layout too, so the HUD prints the keys that work on it from the start (keys.ts).
  const layout = keyboard.load();
  // The token is the hash's first part; testing flags may follow it after '&'.
  const token = demo ? '' : location.hash.slice(1).split('&')[0];
  // What this machine's page kept, before the renderer: whether WebGPU failed here is part of it.
  if (!demo) await loadFlags(token);
  const world = await makeWorld(app, P.has('webgl') ? '#webgl' : webgpuFailed() ? 'GPU device lost earlier' : '', P.has('losefirst'));
  await face;
  await layout;
  splash?.progress(0.15);
  const canvas = world.renderer.domElement;
  const game = new Game();
  game.alwaysNight = demo && P.has('night');
  const terrain = new Terrain(world.scene);
  const wasteland = new Wasteland(world.scene);
  const structs = new Structs(world.scene);
  const creeps = new Creeps(world.scene);
  // #detail=N pins the detail governor's level (0 full); otherwise it follows the frame time.
  const detail = new Detail(world, creeps, P.has('detail') ? Number(P.get('detail')) : undefined);
  const heroes = new Heroes(world.scene);
  const bones = labMode && P.has('bones') ? new Bones(world.scene) : null;
  const loot = new Loot(world.scene);
  const guns = new Guns(world.scene);
  const effects = new Effects(world.scene);
  effects.heroMuzzle = (x, y, out) => heroes.awmMuzzle(x, y, out);
  const helis = new Helis(world.scene, effects);
  const flares = new Flares(world.scene);
  const fow = new FogOfWar(world.scene);
  world.haze = fow.hazed;
  fow.exempt(...helis.airMaterials());
  creeps.onBlow = (x, y, k, h, r) => effects.blow(x, y, k, h, r);
  creeps.onGib = (x, y) => effects.gib(x, y);
  const weather = new Weather(world.scene);
  world.look = weather.look;
  const overlays = new Overlays(world.scene, structs);
  const carpet = new CarpetPreview(world.scene);
  const routes = new Routes();
  const rig = new CameraRig(world.camera, canvas);
  let transport: Transport | null = null;
  // Every command the host gets is numbered, so its ack says which ones a frame already
  // shows; prediction replays the rest. volume, music, the reticle's and leave stay with td.
  // A command the closed socket dropped is neither numbered nor predicted (sendNumbered).
  let seq = 0;
  const send: Controller['send'] = (c) => {
    if (!transport) return;
    if (c.op !== 'volume' && c.op !== 'music' && c.op !== 'reticle' && c.op !== 'reticleSize' && c.op !== 'leave') {
      const now = performance.now();
      seq = sendNumbered(transport, c, seq, (n) => game.predict.sent(c.op, n, now, c.op === 'steer' ? c.x : undefined, c.op === 'steer' || c.op === 'sprint' ? c.on : undefined));
      return;
    }
    transport.send(c);
  };
  const ctl = new Controller(game, send, rig, effects);
  const labels = new Labels(app);
  const hud = new Hud(app, ctl);
  // How packets reach the host, for F3 and the link badge; null until td has asked tailscale.
  let path: PathMsg | null = null;
  // The evac Huey flying off before the field report: the HUD's cinematic, and the window for
  // a last taunt (Controller.taunt).
  hud.leaving = ctl.leaving = () => helis.leaving(game);
  // Reloading from the cover is the player's choice: no leave prompt for it.
  hud.cover.onReload = () => { if (kiosk) kiosk.armed = false; location.reload(); };
  // Silent until the welcome says this machine's VOLUME; the demo takes #vol=N, else 70.
  const sound = new Sound(0);
  // The demo and the lab leave the sound engine where a browser test can read it.
  if (demo) (window as unknown as { tdSound: Sound }).tdSound = sound;
  const toast = (t: string, l: number) => { hud.toast(t, l); if (l === 2) sound.ui('radio_error', 0.45, 0.3); };
  ctl.onToast = toast;
  ctl.onCue = (c, x, y, key, line) => { const me = game.me(); if (me) sound.local(c, me, x, y, key, line); };
  hud.onVolume = (v, save) => { sound.synth.setVolume(v); if (save && !demo) send({ op: 'volume', v }); };
  hud.onMusic = (v, save) => { sound.music.setMusic(v); if (save && !demo) send({ op: 'music', v }); };
  hud.onReticle = (on) => { overlays.reticleOn = on; if (!demo) send({ op: 'reticle', on }); };
  hud.onReticleSize = (v, save) => { overlays.reticleSize = v; if (save && !demo) send({ op: 'reticleSize', v }); };
  const input = new Input(canvas, ctl, rig, hud);
  // A WebGPU device lost after its trial (makeWorld), or a WebGL2 context, reloads the page. One
  // lost again right after that would loop (gpu.ts): a cover then leaves it to the player.
  world.onDeviceLost((msg) => {
    console.warn(`taildefense: GPU device lost (${world.backend}):`, msg);
    if (kiosk) kiosk.armed = false;
    if (afterLoss(world.backend)) {
      hud.toast(world.backend === 'WebGPU' ? 'GPU device lost; restarting on WebGL2' : 'GPU device lost; restarting', 2);
      setTimeout(() => location.reload(), 1200);
    } else noView('The 3D view stopped', 'The browser lost the graphics card. Reload to go on; the game carries on at the host. If this keeps coming back, restart the browser.', 'Reload the page');
  });

  let centredOnHero = false;
  let hooksApplied = false;
  let warm = 0; // 0 not started, 1 building the shaders, 2 done
  let covered = !!splash;
  void splash?.done.then(() => { covered = false; });
  const turretHeight = (x: number, y: number) => {
    const s = game.structAtTile(Math.floor(x), Math.floor(y));
    const k = s >= 0 ? game.cur.sKind[s] : 0;
    return turretDrawnY(k, k === K_GUN ? 0.75 : k === K_CANNON ? 0.86 : k === K_FROST ? 1.5 : k === K_TESLA ? 1.6 : k === K_SNIPER ? SNIPER_HEAD_Y : k === K_MISSILE ? 0.95 : 1.0);
  };

  const handlers: Handlers = {
    onWelcome(w: Welcome) {
      splash?.progress(0.25);
      game.reset(w);
      sound.reset();
      // A soundbite is of this game: told again after every welcome.
      sound.cues.forget();
      const vol = w.volume ?? (P.has('vol') ? Number(P.get('vol')) : 70);
      sound.synth.setVolume(vol);
      hud.setVolume(sound.synth.volume);
      sound.music.setMusic(w.music ?? (P.has('music') ? Number(P.get('music')) : 50));
      hud.setMusic(sound.music.level);
      // The demo takes #reticle=off and #reticlesize=N.
      overlays.reticleOn = w.reticle ?? P.get('reticle') !== 'off';
      overlays.reticleSize = Math.min(300, Math.max(50, w.reticleSize || Number(P.get('reticlesize')) || 100));
      hud.setReticle(overlays.reticleOn);
      hud.setReticleSize(overlays.reticleSize);
      creeps.setup(w.creeps);
      structs.setup(w.structs);
      loot.setup(w.sites);
      heroes.clear();
      guns.clear();
      rig.setMap(w.w, w.h);
      rig.center(w.core.x, w.core.y);
      centredOnHero = false;
      if (hooksApplied) applyCam();
      ctl.sel = null;
      ctl.setMode({ k: 'none' });
      ctl.pending.length = 0;
      hud.buildCard = false;
      // A first game on this machine opens with the first steps; #firstrun shows them anyway.
      if (P.has('firstrun')) hud.showFirstRun(true);
      else if (!demo) hud.showFirstRun();
    },
    onTerrain(t) {
      game.setTerrain(t);
      terrain.build(game.tiles, game.w, game.h, game.welcome?.sites ?? []);
      wasteland.build(game.tiles, game.w, game.h, game.welcome);
      splash?.progress(0.35);
    },
    onFrame(buf) {
      if (!game.welcome) return;
      const f = game.applyFrame(buf, performance.now());
      sound.onFrame(game);
      sound.music.onFrame(game);
      effects.onFrame(game, turretHeight, (x0, y0, x1, y1) => structs.onShot(game, x0, y0, x1, y1, performance.now()));
      for (const n of f.notes) hud.note(n.level, n.text);
      for (const g of f.pings) effects.teamPing(g.x, g.y, g.kind === PingKind.Danger ? 0xff5a3c : playerColor(g.player));
      ctl.tickArmory();
      if (!centredOnHero) {
        const me = game.me();
        if (me) { rig.center(me.x, me.y); centredOnHero = true; }
      }
    },
    onText(m) {
      if (m.t === 'toast') toast(m.text, m.level);
      else if (m.t === 'status') hud.status(m.text);
      else if (m.t === 'difficulty') game.setDifficulty(m.difficulty, m.dark, m.cone, m.prices);
      else if (m.t === 'abilities') { if (game.welcome) game.welcome.abilities = m.abilities; }
      else if (m.t === 'lastWave') game.setLastWave(m.lastWave);
      else if (m.t === 'net') { game.rtt = m.rtt; game.rttAvg = Number.isNaN(game.rttAvg) ? m.rtt : game.rttAvg * 0.8 + m.rtt * 0.2; hud.link(path, game.rttAvg); }
      else if (m.t === 'ack') game.onAck(m);
      else if (m.t === 'netstats') game.netStats = m;
      else if (m.t === 'path') { path = m; hud.link(path, game.rttAvg); }
      else if (m.t === 'soundbites') sound.cues.soundbites(m.players);
    },
    onSoundbite(id, mp3) { sound.cues.soundbite(id, mp3); },
    onConn(state, detail) {
      hud.setConn(state, detail);
      if (kiosk) kiosk.armed = state !== 'ended';
    },
  };

  if (demo) {
    const opt: DemoOptions = {
      creeps: labMode ? 0 : Math.max(0, Math.min(16000, Number(P.get('creeps') ?? 3000) || 0)),
      phase: labMode ? 'build' : (P.get('phase') as DemoOptions['phase']) || 'wave',
      wave: Number(P.get('wave') ?? 7) || 7,
      gold: Number(P.get('gold') ?? 2400) || 0,
      weather: P.has('weather') ? Number(P.get('weather')) : -1,
      down: P.has('down'),
      coreHp: P.has('corehp') ? Number(P.get('corehp')) : 1,
      drop: P.has('drop'),
      flare: P.has('flare') ? Number(P.get('flare')) || 0 : undefined,
      fog: P.has('fog'),
      evac: P.has('evac'),
      radio: P.get('evac') === 'radio',
      deadline: Number(P.get('deadline') ?? 0) || 0,
      called: P.has('called'),
      blades: P.has('blades'),
      lag: Number(P.get('lag') ?? 0) || 0,
      evo: P.get('evo') ?? undefined,
      breaker: P.has('breaker'),
      searched: P.has('searched'),
      gateOpen: P.has('gateopen'),
      churn: P.has('churn'),
      fixWait: Number(P.get('fixwait') ?? 0) || 0,
      coreWait: Number(P.get('corewait') ?? 0) || 0,
      offer: P.has('offer'),
      wounds: Number(P.get('wounds') ?? 0) || 0,
      waiting: P.has('waiting'),
      altar: P.has('altar') ? (P.get('altar') === 'you' ? 'you' : 'mira') : undefined,
      carpet: P.get('carpet') as DemoOptions['carpet'],
      dark: Number(P.get('dark') ?? 0) || 0,
      cone: Number(P.get('cone') ?? 0) || 0,
      found: P.get('found') ?? undefined,
      places: labMode && P.get('lab') === 'places',
      taunts: P.has('taunts') ? (P.get('taunts') === 'all' ? ALL_TAUNT_LINES : P.get('taunts') === 'none' ? 0 : parseInt(P.get('taunts')!, 16) & ALL_TAUNT_LINES) : undefined,
      favourite: P.get('favourite') ?? undefined,
    };
    demoKit = await loadDemo();
    // #lab=sound: the sound bench over the lab.
    if (labMode && P.get('lab') === 'sound') new demoKit.SoundLab(sound, document.body);
    demoHost = new demoKit.DemoHost(handlers, opt);
    transport = demoHost;
    // #demo&shot: the report's picture is kept on the page, for a look at it.
    if (P.has('shot')) hud.keepShot = async (png) => { (window as unknown as { shot: string }).shot = URL.createObjectURL(png); return 'the page'; };
  } else {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    transport = new WsTransport(`${proto}://${location.host}/ws?token=${encodeURIComponent(token)}`, handlers);
    hud.keepShot = async (png, wave) => {
      const r = await fetch(`/shot?token=${encodeURIComponent(token)}&wave=${wave}`, { method: 'POST', body: png, headers: { 'Content-Type': 'image/png' } });
      if (!r.ok) throw new Error((await r.text()).trim() || r.statusText);
      return ((await r.json()) as { path: string }).path;
    };
  }

  // #cam=x,y,yawDeg,dist: the view held there, not taken back to the hero when the first
  // frame with them comes in, nor to the generator by a later welcome.
  const applyCam = () => {
    const cam = P.get('cam');
    // #demo&site=name or kind: the first site of that kind, from &yaw and &dist (the place's
    // size by default); a lab view takes &site itself.
    const site = !cam && !labMode && demoKit && game.welcome && P.has('site') ? demoKit.siteView(game.welcome.sites, P.get('site')!) : null;
    if (site) {
      rig.follow = false; centredOnHero = true; fow.atView = true;
      rig.center(site.x, site.y);
      rig.setYaw((Number(P.get('yaw')) || 0) * Math.PI / 180);
      rig.setDist(Number(P.get('dist')) || site.dist);
    }
    if (!cam) return;
    const [x, y, yaw, d] = cam.split(',').map(Number);
    rig.follow = false; centredOnHero = true;
    if (Number.isFinite(x) && Number.isFinite(y)) rig.center(x, y);
    if (Number.isFinite(yaw)) rig.setYaw(yaw * Math.PI / 180);
    if (Number.isFinite(d)) rig.setDist(d);
  };
  // Screenshot and testing hooks, applied once the first frame is in.
  const applyHooks = () => {
    hooksApplied = true;
    applyCam();
    const cam = P.get('cam');
    const mouse = P.get('mouse');
    if (mouse !== undefined || P.has('build')) {
      const [mx, my] = (mouse || '').split(',').map(Number);
      ctl.mx = Number.isFinite(mx) ? mx : window.innerWidth / 2;
      ctl.my = Number.isFinite(my) ? my : window.innerHeight / 2 - 60;
      ctl.mouseIn = true;
    }
    if (P.has('build')) { hud.buildCard = true; const k = Number(P.get('build')); if (k) ctl.startBuild(k); }
    if (P.has('armory')) { ctl.openArmory(true); hud.armory.show(P.get('armory')!); }
    // &aim=slot: that ability being aimed, at &mouse.
    if (P.has('aim')) ctl.setMode({ k: 'ability', slot: Number(P.get('aim')) || 1 });
    if (P.has('help')) hud.toggleHelp();
    if (P.has('score')) hud.showScore(true);
    if (P.has('menu')) hud.toggleMenu();
    if (P.has('f3')) hud.toggleStats();
    // &route: L held, the creeps' way in shown, until a real L comes up.
    if (P.has('route')) ctl.routeHold.down('L', '', false, false);
    // &wheel=deg: J held and the taunt wheel open in the middle, the pointer (&mouse) then moved
    // deg clockwise from up (bare: nothing picked), until a real J comes up. &taunts sets the lines.
    if (P.has('wheel')) input.holdWheel(ctl.mx >= 0 ? ctl.mx : window.innerWidth / 2, ctl.my >= 0 ? ctl.my : window.innerHeight / 2, P.get('wheel') ? Number(P.get('wheel')) : undefined);
    const sel = P.get('sel');
    if (sel) {
      const [t, id] = sel.split(':');
      if (t === 'struct' || t === 'creep' || t === 'hero') ctl.sel = { t, id: Number(id) };
      if (t === 'turret') {
        const f = game.cur;
        for (let i = 0; i < f.nStructs; i++) if (f.sAlive[i] && f.sKind[i] >= K_GUN) { ctl.sel = { t: 'struct', id: i }; break; }
      }
      // kind:N, the first structure of kind N, with the view on it unless cam says otherwise.
      if (t === 'kind') {
        const f = game.cur;
        for (let i = 0; i < f.nStructs; i++) {
          if (!f.sAlive[i] || f.sKind[i] !== Number(id)) continue;
          ctl.sel = { t: 'struct', id: i };
          if (!cam) { rig.follow = false; rig.center(f.sX[i] + f.sW[i] / 2, f.sY[i] + f.sH[i] / 2); rig.setDist(14); }
          break;
        }
      }
    }
  };
  (window as unknown as { td: unknown }).td = { game, ctl, rig, hud, world, heroes, helis, sound, creeps, detail, wasteland, get transport() { return transport; } };

  // The 8-bit view: #px=N or the saved choice sets the block size, 0 turns it off, F4 toggles.
  let pixelPref = 'auto';
  try { pixelPref = flags.getItem('td.pixel') ?? 'auto'; } catch { /* storage blocked */ }
  if (P.has('px')) pixelPref = P.get('px') || 'auto';
  // A lab close-up's own block size (see where the lab is made), 0 otherwise.
  let labPixel = 0, labAt = 0, labLift = 0, labYaw = 0, spike: Spike | null = null;
  // A still #lab=fogglow settles in GATHER frames of half a second each, however long those take to
  // draw: the weather fog has gathered and drifted the same on a slow machine and a fast one.
  const GATHER = 24, gathers = still && P.get('lab') === 'fogglow';
  let gathered = 0;
  const pixelFor = (h: number) => labPixel || (pixelPref === 'off' || pixelPref === '0' ? 0 : Number(pixelPref) > 0 ? Number(pixelPref) : World.autoPixel(h));
  // Screen shake: on unless the saved choice or #shake=0 says off; F2 toggles and saves it.
  effects.onShake = (tier, x, y, own) => rig.shake(tier, x, y, own);
  try { rig.shakeOn = localStorage.getItem('td.shake') !== 'off'; } catch { /* storage blocked */ }
  if (P.has('shake')) rig.shakeOn = P.get('shake') !== '0' && P.get('shake') !== 'off';
  input.onShakeToggle = () => {
    rig.shakeOn = !rig.shakeOn;
    try { localStorage.setItem('td.shake', rig.shakeOn ? 'on' : 'off'); } catch { /* storage blocked */ }
    hud.toast(rig.shakeOn ? 'Screen shake on (F2)' : 'Screen shake off (F2)', 0);
  };
  input.onRetroToggle = () => {
    pixelPref = world.pixel > 0 ? 'off' : 'auto';
    try { flags.setItem('td.pixel', pixelPref); } catch { /* storage blocked */ }
    world.setPixel(pixelFor(window.innerHeight));
    hud.toast(world.pixel > 0 ? 'Pixel view on (F4)' : 'Pixel view off (F4)', 0);
  };
  const resize = () => {
    const w = window.innerWidth, h = window.innerHeight;
    if (world.pixel !== pixelFor(h) || !world.retro) world.setPixel(pixelFor(h));
    world.resize(w, h);
    labels.resize(w, h, world.pixel);
  };
  window.addEventListener('resize', resize);
  resize();
  // The default zoom: a survivor about 40 scene pixels tall, whatever the window.
  rig.setDist(CameraRig.restDist(window.innerHeight / (world.pixel || 2)));

  let last = performance.now();
  let fpsAvg = 60, msAvg = 16;
  let hoverStruct = -1, hoverHero = -1, hoverLoot = false, hoverRevive = false;
  // A green "+" over a downed teammate (body.cur-revive too, should app.css want to style it).
  const REVIVE_CURSOR = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='32' height='32'%3E%3Cpath d='M12 4h8v8h8v8h-8v8h-8v-8H4v-8h8z' fill='%2350ff80' stroke='%23000' stroke-width='2'/%3E%3C/svg%3E") 16 16, pointer`;
  // The fixed clock's frames moved on by tdClock.step: drawn when the next loop starts.
  let stepsDrawn = 0, lastReal = realNow();
  const loop = () => {
    world.startFrame();
    // The frame's real time, for what adapts to it (detail), whatever clock the scene runs on.
    const realDt = Math.max(0.0005, (realNow() - lastReal) / 1000);
    lastReal = realNow();
    // The fixed clock: a frame on, unless held at &freeze's moment with no steps asked for.
    let still0 = false;
    if (fixed) {
      if (stepsDrawn && !fixed.pending) { fixed.done.splice(0).forEach((ok) => ok()); }
      stepsDrawn = 0;
      const held = fixed.freeze >= 0 && labAt > 0 && fixed.t - labAt >= fixed.freeze * 1000 - 1e-3;
      if (!held) { fixed.t += 1000 / fixed.n; if (fixed.pending > 0) { fixed.pending--; stepsDrawn = 1; } }
      else if (fixed.pending > 0) { fixed.pending--; fixed.t += 1000 / fixed.n; stepsDrawn = 1; }
      else { still0 = true; if (fixed.done.length) fixed.done.splice(0).forEach((ok) => ok()); }
    }
    const real = performance.now();
    const rawDt = fixed ? (still0 ? 0 : 1 / fixed.n) : Math.max(0.0005, (real - last) / 1000);
    // The view still turns and zooms while a lab's poses are held.
    const viewDt = Math.min(0.1, rawDt);
    const now = heldAt || real, dt = heldAt ? 0 : gathers && labAt ? 0.5 : viewDt;
    last = real;
    // Only frames of the game itself: the splash and the shader warm-up say nothing of it.
    if (warm === 2 && !covered) detail.frame(now, realDt * 1000);
    if (demoHost && !lab) demoHost.pump();
    const W = window.innerWidth, H = window.innerHeight;
    const wd = game.welcome;
    let ride: { x: number; y: number; h: number } | null = null;
    if (wd && game.frames > 1) {
      if (!hooksApplied && game.cur.nPlayers > 0) applyHooks();
      if (labMode && !lab) {
        // On plain ground the bench stands out west, clear of the base, and the terrain and
        // what lies on it are put away for a flat stage in the picture's ground colour.
        lab = new demoKit!.Lab(game, plain ? wd.core.x - 100 : wd.core.x, plain ? wd.core.y - 30 : wd.core.y, P.has('gun') ? Number(P.get('gun')) : -1, artLab, still,
          P.has('fig') ? Number(P.get('fig')) : -1, P.has('arch') ? Number(P.get('arch')) : -1);
        demoHost!.halt();
        if (plain) {
          terrain.group.visible = loot.group.visible = guns.group.visible = false;
          world.scene.add(stage(wd.core.x - 100, wd.core.y - 30));
        }
        lab.effects = effects;
        const [lx, ly] = lab.center(P.get('lab') ?? '');
        // &skinspike: a rigidly skinned hand beside the lab's middle (scene/hero/skinspike.ts).
        if (P.has('skinspike')) { spike = skinSpike(litMaterial(), lx + 1.2, ly); world.scene.add(spike.object); }
        // A close-up is the game's figure enlarged, not a finer one: nearer than the default
        // zoom the scene pixel grows by as much, so a survivor stays about 40 of them tall
        // (#px=N to see it finer). The line-up's default is the picture's framing.
        const rest = CameraRig.restDist(window.innerHeight / (world.pixel || 2));
        const d = Number(P.get('dist')) || lab.viewDist || (artLab ? (P.has('fig') ? 3 : Math.max(6.45, 11.5 * H / W)) : 26);
        if (!P.has('px') && world.pixel > 0 && d < rest) { labPixel = Math.max(world.pixel, Math.round(world.pixel * rest / d)); world.setPixel(labPixel); }
        // A close-up looks at a figure's middle, not its feet: the ground point behind it
        // that the camera sees there.
        const yaw = (Number(P.get('yaw')) || 0) * Math.PI / 180, lift = d <= 8 && !(artLab && !P.has('fig')) ? 0.9 : 0;
        labLift = lift; labYaw = yaw;
        rig.follow = false; rig.center(lx - Math.sin(yaw) * lift, ly - Math.cos(yaw) * lift); rig.setDist(d, true);
        rig.setYaw(yaw);
        // #tilt=N: from N degrees up, at the figure's middle (a side view shows the knees and heels).
        if (P.has('tilt')) rig.labTilt(Number(P.get('tilt')), lx, ly, 0.6);
        labAt = now;
      }
      // still: the poses run for two seconds to settle, then hold.
      if (lab && still && !heldAt && (gathers ? ++gathered > GATHER : now - labAt > 2000)) { heldAt = now; world.freezeTime(); }
      if (lab) {
        if (lab.step(now)) effects.onFrame(game, turretHeight, (x0, y0, x1, y1) => structs.onShot(game, x0, y0, x1, y1, now));
      } else game.interpolate(now);
      const me = game.me();
      if (me && (me.flags & PF_ALIVE) && !lab) rig.track(game.prx[me.id], game.pry[me.id]);
      // #lab=hN&alone: the camera goes with the one survivor, through a dash too.
      if (lab && lab.alone >= 0) rig.center(lab.aloneAt[0] - Math.sin(labYaw) * labLift, lab.aloneAt[1] - Math.cos(labYaw) * labLift);
      // Aboard the evac Huey, and for everyone as it lifts off and flies out of sight, the
      // camera rides with it in the middle of the picture, panned away or not.
      ride = me?.aboard || game.cur.evac === EvacStage.Departing || hud.leaving() ? helis.evacAt() : null;
      if (ride) rig.ride(ride.x, ride.h, ride.y); else rig.endRide();
    }
    input.update(viewDt);
    rig.update(viewDt);
    // Riding, the ears are under the Huey, not on the ground behind it the camera looks at.
    sound.listen(game, world.camera, ride ? ride.x : rig.tx, ride ? ride.y : rig.tz, rig.dist);
    world.followSun(rig.tx, rig.tz, rig.span(), rig.yaw);
    // Not while the shaders warm: every prop has to be drawn once for that.
    if (warm === 2) { terrain.cull(world.camera); wasteland.update(world.camera, detail.level, game, dt, rig.tx, rig.tz); }
    weather.update(game, dt, world.camera, rig.tx, rig.tz, rig.dist);
    world.setFog(rig.reach);
    if (wd) {
      // Waves are fought at dusk.
      const me = game.me();
      // A lab view or the demo with &night is at dusk too.
      // The evac Huey's flight out of sight, past the end of the game, is still at dusk, its
      // searchlight on over the trees.
      const goal = game.cur.phase === Phase.Wave || game.cur.phase === Phase.Evac || helis.leaving(game) || (demo && P.has('night')) ? 1 : 0;
      // &night is dusk from the first frame, not a fade into it, so a held lab view (&still) and
      // the day shot beside it differ only in the light.
      const m = demo && P.has('night') ? 1 : world.night + (goal - world.night) * Math.min(1, dt * 0.6);
      const alive = !!me && (me.flags & PF_ALIVE) !== 0;
      world.setMood(m, me ? game.prx[me.id] : 0, me ? game.pry[me.id] : 0, me ? game.paim[me.id] : 0, alive && !me!.goggles, wd.core.x, wd.core.y);
      effects.dark = Math.min(1, Math.max(m, weather.look.dark));
    }
    ctl.updateMouse(W, H);

    if (wd) {
      // Hover highlight.
      const h = ctl.hover;
      const hs = hovered('struct'), hh = hovered('hero');
      if (hs !== hoverStruct) { structs.setHover(hoverStruct, false); structs.setHover(hs, true); hoverStruct = hs; }
      if (hh !== hoverHero) { heroes.setHover(hoverHero, false); heroes.setHover(hh, true); hoverHero = hh; }
      creeps.hovered = hovered('creep');
      const loots = ((h?.t === 'site' && !game.cur.siteSearched(h.id)) || h?.t === 'gun') && ctl.mode.k === 'none';
      guns.hovered = hovered('gun');
      if (loots !== hoverLoot) { document.body.classList.toggle('cur-loot', loots); hoverLoot = loots; }
      const revives = ctl.reviveTarget() >= 0;
      if (revives !== hoverRevive) { document.body.classList.toggle('cur-revive', revives); canvas.style.cursor = revives ? REVIVE_CURSOR : ''; hoverRevive = revives; }
      updateOverlays();
      creeps.update(game, now, dt, world.camera);
      structs.update(game, now, dt);
      const p0 = prof ? realNow() : 0;
      hitFrame(game.cur);
      heroes.update(game, now, dt, world.camera);
      if (prof) {
        prof.ms += realNow() - p0; prof.frames++; prof.heroes += game.cur.nPlayers;
        if (realNow() - prof.since > 2000) {
          const r = { msPerFrame: prof.ms / prof.frames, msPerHero: prof.ms / Math.max(1, prof.heroes), survivors: prof.heroes / prof.frames, frames: prof.frames };
          (window as unknown as { tdProf: unknown }).tdProf = r;
          console.log(`prof: Heroes.update ${r.msPerFrame.toFixed(3)} ms a frame, ${r.msPerHero.toFixed(3)} ms a survivor (${r.survivors.toFixed(1)} survivors, ${r.frames} frames)`);
          prof.ms = prof.frames = prof.heroes = 0; prof.since = realNow();
        }
      }
      bones?.update(heroes.records(), dt);
      spike?.update(now);
      loot.update(game, now);
      guns.update(game, now);
      effects.fogGlow.view(rig.tx, rig.tz, rig.span());
      effects.update(game, world.camera, dt);
      fow.glows(effects.fogGlow, world.night);
      helis.update(game, now, dt);
      // The Hueys' searchlights, as far round as a survivor's sight is cut by the weather.
      helis.dark = world.night;
      const hr = HUEY_LIGHT * sightMul(game.cur.weather, game.cur.weatherAmt);
      fow.pools(world.setHueys(helis.lamps(hr), rig.tx, rig.tz, hr));
      fow.air(world.night);
      fow.flares(flares.update(game, effects, world.camera, dt, rig.tx, rig.tz, effects.dark));
      // The Huey has moved on this frame: the ride catches up with it before the frame is
      // drawn, or it trails a frame behind, the further the faster it flies.
      if (ride) {
        ride = helis.evacAt() ?? ride;
        rig.ride(ride.x, ride.h, ride.y);
        rig.update(0);
      }
      // &focus=handL|handR (lab): the camera on survivor 0's hand, &dist the view's size.
      const fh = lab ? P.get('focus') : null, fr = fh ? heroes.records().next().value : null;
      if (fr) {
        const i = (fr.hand[0].parent!.parent!.position.z >= 0) === (fh === 'handL') ? 0 : 1, at = fr.hand[i].getWorldPosition(fr.hand[i].position.clone());
        const d = (Number(P.get('dist')) || 0.4) * LENS;
        // Nothing is cut by the near plane (a cut shirt or arm read as torn flaps): what of the
        // figure stands between the camera and the hand, other than that arm and the weapons, is
        // hidden instead.
        rig.controls.minDistance = 0; world.camera.near = 0.05; world.camera.updateProjectionMatrix(); void rig.controls.setTarget(at.x, at.y, at.z, false); void rig.controls.dollyTo(d, false); rig.update(0);
        // The air's dust motes (weather.ts) come out as big pale squares this near the camera.
        weather.group.visible = false;
        const arm = fr.hand[i].parent!.parent!, keep = [arm, fr.gun, fr.gun2, ...fr.saya], far = world.camera.position.distanceTo(at) - 0.04;
        fr.group.traverse((o: THREE.Object3D) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || !m.visible || keep.some((k) => k === m || k.getObjectById(m.id))) return;
          if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
          const c = m.geometry.boundingSphere!.center.clone().applyMatrix4(m.matrixWorld);
          if (c.distanceTo(world.camera.position) < far) m.visible = false;
        });
      }
      // Riding with the Huey, the weather's haze closes in round the middle of the picture, the
      // ground the camera sees the Huey against, and out past the Huey itself, not round a
      // survivor left behind. Hazed, the trees under its rotor drew as lines through the disc.
      const eye = ride ? { x: rig.tx, y: rig.tz, r: Math.hypot(ride.x - rig.tx, ride.y - rig.tz) } : null;
      fow.update(game, dt, rig.tx, rig.tz, eye);
    }
    // The shaders are built behind the splash once the first frame has filled the scene, and
    // nothing is drawn until they are: drawing would build what is left all at once.
    if (wd && game.frames > 1 && warm === 0) {
      warm = 1;
      splash?.progress(0.4);
      const stop = new AbortController();
      const p = world.warm((f) => splash?.progress(0.4 + 0.6 * f), stop.signal)
        .catch((e) => console.warn('taildefense: shader warm-up failed', e));
      // Should it hang, it is stopped and the game shows anyway, shaders or not.
      void Promise.race([p, new Promise((ok) => setTimeout(ok, 20000))]).then(() => { stop.abort(); warm = 2; });
      splash?.holdFor(p);
    }
    // Before the game arrives only the empty world shows, and not behind the splash: drawing it
    // there would only build its shaders while the page waits.
    // The shake moves only the camera the frame is drawn with (and its labels), after the
    // frame's picking, and is taken back before the minimap and the next frame read it.
    if (warm === 2 || (!wd && !covered)) { rig.beginShake(viewDt, H / (world.pixel || 2)); world.render(); }
    if (wd) {
      const sel = ctl.sel;
      labels.draw(game, world.camera, {
        hoverStruct: hovered('struct'), selStruct: sel?.t === 'struct' ? sel.id : -1,
        hoverCreep: hovered('creep'), selCreep: sel?.t === 'creep' ? sel.id : -1,
        showAllBars: ctl.mode.k === 'build',
        hoverSite: hovered('site'), siteHint: ctl.hover?.t === 'site' ? ctl.siteHint(ctl.hover.id) : '',
        dropHold: ctl.dropAt ? Math.min(1, (now - ctl.dropAt) / DROP_HOLD) : 0,
        hoverGun: hovered('gun'), gunHint: ctl.hover?.t === 'gun' ? ctl.gunHint(ctl.hover.id) : '',
        creepTop: (k) => creeps.top(k),
      }, now, rig.dist, (x, z) => fow.clarity(x, z));
    }
    rig.endShake();
    if (wd) {
      hud.minimap.draw(now, W, H);
      hud.update(now);
    }
    const ms = fixed ? realNow() - lastReal : performance.now() - real;
    fpsAvg = fpsAvg * 0.9 + (1 / (fixed ? realDt : rawDt)) * 0.1;
    msAvg = msAvg * 0.95 + ms * 0.05;
    if (hud.statsVisible()) {
      const info = world.renderer.info;
      // The link's readout, ms; '-' for what the host or td has not said (the demo says none).
      const ns = game.netStats, hs = ns?.host;
      const ms = (v: number | undefined) => (v === undefined ? '-' : v.toFixed(0));
      hud.setStats([
        world.why ? `${world.backend} (${world.why})` : world.backend,
        `fps   ${fpsAvg.toFixed(0)}`,
        `cpu   ${msAvg.toFixed(1)} ms`,
        `creeps ${game.cur.nCreeps}`,
        `draws ${info.render.drawCalls}`,
        `tris  ${(info.render.triangles / 1000).toFixed(0)}k`,
        detail.readout(),
        `frame ${game.cur.tick}  ${game.interval.toFixed(0)} ms`,
        `ping  ${Number.isNaN(game.rtt) ? '-' : `${game.rtt.toFixed(0)} avg ${game.rttAvg.toFixed(0)}`} p99 ${ms(ns?.rttP99)} lost ${ns?.lost ?? '-'}${path ? ` · ${pathLabel(path)}` : ''}`,
        `ack   ${ms(game.ack?.ms)} p50 ${ms(ns?.ack?.p50)} p99 ${ms(ns?.ack?.p99)}`,
        `arrv  ${ns?.via ?? '-'} p50 ${ms(ns?.arrv?.p50)} p99 ${ms(ns?.arrv?.p99)} max ${ms(ns?.arrv?.max)}`,
        hs ? `host  tick p99 ${hs.tickP99.toFixed(0)} · drop ${hs.drop} · resync ${hs.resync} · q ${hs.q}/${hs.qCap}` : 'host  -',
        `page  drop ${ns?.pageDrop ?? '-'}`,
        predLine(now),
        `sound ${sound.synth.readout()}`,
        sound.music.readout(),
      ].join('\n'));
    }
  };
  // Prediction of the hero's walk over the last 10 s: the mean correction a frame made, in
  // tiles, and how many were too big to ease (snaps); '-' before any.
  const predLine = (now: number) => {
    const s = game.predict.stats(now);
    return s.n ? `pred  err ${s.err.toFixed(2)} corr ${s.snaps}` : 'pred  -';
  };
  // The id of what the cursor is on, if it is of this kind.
  const hovered = (t: NonNullable<typeof ctl.hover>['t']) => (ctl.hover?.t === t ? ctl.hover.id : -1);

  const updateOverlays = () => {
    const wd = game.welcome!, f = game.cur, me = game.me();
    const m = ctl.mode;
    const hx = me ? game.prx[me.id] : 0, hy = me ? game.pry[me.id] : 0;
    // The evac Huey flying off is a scene: nothing that follows the pointer or marks a choice
    // is drawn over it, only what stands on the ground.
    if (hud.leaving()) {
      overlays.buildGhost(-1); overlays.route(null); ctl.routeNote = '';
      overlays.cursor(false); overlays.areaPreview(false); overlays.fence(false); carpet.show([], 0);
      for (const r of ['build', 'range', 'sel', 'hover', 'turret', 'shop'] as const) overlays.ring(r, false);
      overlays.ruins(f);
      ctl.prunePending(performance.now());
      overlays.pending(ctl.pending);
      return;
    }
    // Build mode: radius and ghost.
    // The creeps' way in through the maze, while building, with a gate picked out or with L
    // held: with the ghost standing, and how much longer or shorter it makes their walk.
    let ghost: { tx: number; ty: number; w: number; h: number; floor?: boolean } | undefined;
    if (m.k === 'build' && ctl.groundOk) {
      const t = ctl.buildTile(m.kind), ok = ctl.canPlace(m.kind, t.tx, t.ty) === '';
      overlays.buildGhost(m.kind, t.tx, t.ty, t.w, t.h, ok, ctl.facing);
      if (ok) ghost = { ...t, floor: wd.structs[m.kind]?.floor };
    } else overlays.buildGhost(-1);
    const gatePick = (ctl.sel?.t === 'struct' && f.sKind[ctl.sel.id] === K_GATE) || (ctl.hover?.t === 'struct' && f.sKind[ctl.hover.id] === K_GATE);
    if (showRoute(m.k === 'build', gatePick, ctl.routeHold.on)) {
      const { now, then } = routes.get(game, ghost);
      const r = then ?? now;
      overlays.route(r.paths, (i) => [routes.tileX(i), routes.tileY(i)], r.walk < 0 ? 0xff3020 : 0xff8a3a);
      const d = then && now.walk >= 0 && then.walk >= 0 ? Math.round(then.walk - now.walk) : 0;
      ctl.routeNote = r.walk < 0 ? (then && now.walk >= 0 ? 'this seals the base: the dead will break in through the walls' : 'the base is sealed: the dead break in through the walls')
        : `the dead walk ~${Math.round(r.walk)} tiles in${d ? ` (${d > 0 ? '+' : ''}${d})` : ''}`;
    } else { overlays.route(null); ctl.routeNote = ''; }
    overlays.ring('build', m.k === 'build', wd.core.x, wd.core.y, wd.buildRadius, 0xffd860, 0.7);
    // Before wave 1, the square nobody walks out of (internal/game/opening.go).
    overlays.fence(!!wd.openingReach && opening(f), wd.core.x, wd.core.y, wd.openingReach ?? 0);
    // Where the cursor meets the ground, for the dash, the weapon arts, the airstrike and an
    // ultimate aimed at a point, all cast there; the build ghost already marks it while
    // building. With nothing of the kind to cast, no reticle.
    overlays.cursor(ctl.groundOk && m.k !== 'build' && ctl.aimsAtCursor(), ctl.ground.x, ctl.ground.z, rig.dist);
    // Aiming the grenade: its range around the hero and the blast at the cursor. Aiming a carpet
    // bombing run: its range, and every blast of its line.
    if (m.k === 'ability' && me) {
      const a = ctl.ability(m.slot);
      const range = a?.range ?? 0;
      overlays.ring('range', range > 0, hx, hy, range, 0x80c8ff, 0.7);
      const inRange = range <= 0 || Math.hypot(ctl.ground.x - hx, ctl.ground.z - hy) <= range;
      const run = ctl.carpet(m.slot);
      carpet.show(run && ctl.groundOk ? carpetLine(run, range, hx, hy, me.aim, ctl.ground.x, ctl.ground.z, game.w, game.h) : [], a?.radius ?? 0);
      overlays.areaPreview(!run && ctl.groundOk && (a?.radius ?? 0) > 0, ctl.ground.x, ctl.ground.z, a?.radius ?? 1, inRange ? 0xff7040 : 0x808080);
    } else { overlays.ring('range', false); overlays.areaPreview(false); carpet.show([], 0); }
    // The outlines of what the creeps destroyed, to rebuild (H).
    overlays.ruins(f);
    // What was just placed, until its frame comes in.
    ctl.prunePending(performance.now());
    overlays.pending(ctl.pending);
    // Selection and hover rings, and a turret's range.
    const ringFor = (p: typeof ctl.sel, name: 'sel' | 'hover') => {
      if (!p) { overlays.ring(name, false); return; }
      let x = 0, y = 0, r = 0.7, col = 0xffd860;
      if (p.t === 'creep') {
        const i = game.indexById[p.id];
        if (i < 0) { overlays.ring(name, false); return; }
        x = game.rx[i]; y = game.ry[i]; r = (wd.creeps[f.cKind[i]]?.radius ?? 0.45) + 0.25; col = 0xff4030;
      } else if (p.t === 'site') {
        const s = wd.sites[p.id];
        x = siteX(s); y = siteY(s); r = s.kind === SiteKind.Plane ? 6.2 : s.kind === SiteKind.Bus || s.kind === SiteKind.Heli ? 1.7 : s.kind === SiteKind.Army || s.kind === SiteKind.APC || s.kind === SiteKind.Ambulance || s.kind === SiteKind.Fire || s.kind === SiteKind.Camper ? 1.3 : s.kind === SiteKind.Moto ? 0.7 : wreck(s.kind) ? 1.05 : 0.85; col = f.siteSearched(p.id) ? 0xa0a098 : 0xffd040;
      } else if (p.t === 'gun') {
        const k = f.guns.find((g) => g.id === p.id);
        if (!k) { overlays.ring(name, false); return; }
        x = k.x; y = k.y; r = 0.7; col = 0xffd040;
      } else if (p.t === 'hero') {
        x = game.prx[p.id]; y = game.pry[p.id]; r = 0.75; col = p.id === wd.you ? 0x50ff70 : 0x50c0ff;
      } else {
        x = f.sX[p.id] + f.sW[p.id] / 2; y = f.sY[p.id] + f.sH[p.id] / 2; r = Math.max(f.sW[p.id], f.sH[p.id]) * 0.75 + 0.1;
        col = me && f.sOwner[p.id] === me.id ? 0x50ff70 : f.sOwner[p.id] < 0 ? 0xffd860 : 0x50c0ff;
      }
      overlays.ring(name, true, x, y, r, col, name === 'sel' ? 0.95 : 0.5);
    };
    ringFor(ctl.sel, 'sel');
    ringFor(ctl.hover && (ctl.hover.t !== ctl.sel?.t || ctl.hover.id !== ctl.sel?.id) ? ctl.hover : null, 'hover');
    const tsel = ctl.sel?.t === 'struct' ? ctl.sel.id : ctl.hover?.t === 'struct' ? ctl.hover.id : -1;
    const td = tsel >= 0 ? wd.structs[f.sKind[tsel]] : undefined;
    const bk = m.k === 'build' ? m.kind : -1;
    const gd = bk >= 0 ? wd.structs[bk] : undefined;
    if (gd?.turret && ctl.groundOk) {
      const t = ctl.buildTile(bk);
      overlays.ring('turret', true, t.tx + t.w / 2, t.ty + t.h / 2, gd.range, 0xffffff, 0.45);
    } else if (td?.turret) overlays.ring('turret', true, f.sX[tsel] + 0.5 * f.sW[tsel], f.sY[tsel] + 0.5 * f.sH[tsel], turretRange(td, f.sLv[tsel * TURRET_TRACKS + TTrack.Range], f.sEvo[tsel]), 0xffffff, 0.45);
    else overlays.ring('turret', false);
    const arm = ctl.armoryCenter();
    overlays.ring('shop', !!arm && ctl.armoryOpen && !!me && !(me.flags & PF_ARMORY), arm?.x ?? 0, arm?.y ?? 0, wd.shopRadius, 0xe0b030, 0.6);
  };

  world.renderer.setAnimationLoop(loop);
}

// Covers the page when there is no 3D view, with a button that reloads it.
function noView(head: string, what: string, button: string): void {
  const d = document.createElement('div');
  d.className = 'cover';
  d.innerHTML = `<h1>taildefense</h1><div class="big bad"></div><div class="what"></div><div class="row"><button class="primary"></button></div>`;
  (d.querySelector('.big') as HTMLElement).textContent = head;
  (d.querySelector('.what') as HTMLElement).textContent = what;
  const b = d.querySelector('button') as HTMLButtonElement;
  b.textContent = button;
  b.onclick = () => location.reload();
  document.body.appendChild(d);
}

main().catch((e) => {
  console.error(e);
  noView('Could not start the 3D view', String(e?.message ?? e), 'Try again');
});
