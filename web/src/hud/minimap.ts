import type { Controller } from '../controller';
import { EffectKind, EvacStage, K_ARMORY, K_CORE, K_GATE, opening, PF_ALIVE, PF_CONNECTED, PingKind } from '../protocol';
import { PING_LIFE } from '../state';
import type { Vision } from '../vision';
import { cssHex, playerColor } from '../scene/util';
import { el } from './dom';
import { DoubleTap, mapToWorld } from '../mapwalk';

// Grass, dirt, floor, sand, water, tree, rock: the scene's colours, a little more washed out.
const TILE_RGB = [[78, 104, 54], [116, 96, 64], [112, 110, 100], [160, 146, 104], [48, 86, 104], [42, 62, 34], [94, 90, 80]];
const WIDTH = 210;

// A 2D map: prerendered terrain, structures, creeps, heroes and the camera's view. Loot sites
// are not on it: they are found by walking the ground.
export class Minimap {
  canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private terrain: HTMLCanvasElement | null = null;
  private version = -1;
  private sx = 1; private sy = 1;
  private drag = false;
  private taps = new DoubleTap();
  private last = 0;
  private dpr = 1;
  // Expanded (M): the map fills the middle of the screen.
  expanded = false;
  private box: HTMLElement;

  constructor(parent: HTMLElement, private ctl: Controller) {
    this.box = parent;
    this.canvas = document.createElement('canvas');
    parent.appendChild(this.canvas);
    el('div', 'mmcap', parent, 'Map · M or Esc to close');
    // Small or expanded, the backing store follows the screen's pixel ratio: a zoom or another
    // monitor changes it, and only some of those changes come with a resize.
    window.addEventListener('resize', () => this.size());
    this.watchDpr();
    this.ctx = this.canvas.getContext('2d')!;
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // A double tap on a touch screen is the walk, not the browser's zoom.
    this.canvas.style.touchAction = 'none';
    // Left: look there, dragging to look round; twice quickly in one place (a double-click, or
    // a double tap), walk there too, and the view follows the hero again. Alt or ping mode:
    // ping. Right: walk there.
    this.canvas.addEventListener('pointerdown', (e) => {
      const [x, y] = this.toWorld(e);
      if (e.button === 0 && (e.altKey || ctl.mode.k === 'ping')) {
        this.taps.reset();
        ctl.pingAt(x, y, true);
        if (ctl.mode.k === 'ping' && !e.shiftKey) ctl.setMode({ k: 'none' });
      } else if (e.button === 0) {
        if (this.taps.press(e.timeStamp, e.clientX, e.clientY, e.pointerType === 'touch' ? 24 : 8)) {
          if (ctl.walkMap(x, y)) ctl.rig.resume();
          return;
        }
        this.drag = true; this.canvas.setPointerCapture(e.pointerId); this.look(x, y);
      } else if (e.button === 2) ctl.walkMap(x, y);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const [x, y] = this.toWorld(e);
      if (this.drag) this.look(x, y);
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) this.canvas.addEventListener(ev, () => { this.drag = false; });
  }

  toggle(on = !this.expanded): void {
    if (on === this.expanded) return;
    // The panel keeps its place in the console while the map itself floats over the view.
    if (on) { const r = this.box.getBoundingClientRect(); this.box.style.width = `${r.width}px`; this.box.style.height = `${r.height}px`; }
    else { this.box.style.width = ''; this.box.style.height = ''; }
    this.expanded = on;
    this.box.classList.toggle('big', on);
    this.size();
  }

  // Sizes the map again when the pixel ratio changes, and watches for the next change.
  private watchDpr(): void {
    window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', () => { this.size(); this.watchDpr(); }, { once: true });
  }

  // The canvas's size on screen and its backing store.
  private size(): void {
    const g = this.ctl.game;
    if (!g.w || !g.h) return;
    this.dpr = Math.min(window.devicePixelRatio, 2);
    const aspect = g.h / Math.max(1, g.w);
    // Big, it fits between the compass and the console, caption on top.
    const top = 100, bottom = this.box.parentElement?.getBoundingClientRect().height ?? 180;
    const room = Math.max(160, window.innerHeight - top - bottom - 12);
    const w = this.expanded ? Math.round(Math.min(window.innerWidth - 32, room / aspect)) : WIDTH;
    const h = Math.round(w * aspect);
    this.box.style.setProperty('--mm-big', `${w}px`); this.box.style.setProperty('--mm-top', `${top}px`);
    this.canvas.width = Math.round(w * this.dpr); this.canvas.height = Math.round(h * this.dpr);
    this.sx = this.canvas.width / g.w; this.sy = this.canvas.height / g.h;
    this.last = 0;
  }

  // Until the hero is moved again (CameraRig.scan), held keys and the lock notwithstanding.
  private look(x: number, y: number): void { this.ctl.rig.lookAt(x, y, false); }

  // The map is drawn whole and north up, small or expanded alike: only its box differs.
  private toWorld(e: PointerEvent): [number, number] {
    return mapToWorld(e.clientX, e.clientY, this.canvas.getBoundingClientRect(), this.ctl.game.w, this.ctl.game.h);
  }

  private prerender(): void {
    const g = this.ctl.game;
    const c = document.createElement('canvas');
    c.width = g.w; c.height = g.h;
    const cx = c.getContext('2d')!;
    const img = cx.createImageData(g.w, g.h);
    for (let i = 0; i < g.tiles.length; i++) {
      const rgb = TILE_RGB[g.tiles[i]] ?? [0, 0, 0];
      // A little per-tile grit, so the map reads as ground rather than flat fills.
      const n = (Math.imul(i, 2654435761) >>> 28) - 8;
      img.data[i * 4] = rgb[0] + n; img.data[i * 4 + 1] = rgb[1] + n; img.data[i * 4 + 2] = rgb[2] + n; img.data[i * 4 + 3] = 255;
    }
    cx.putImageData(img, 0, 0);
    this.terrain = c;
    this.size();
  }

  // Fog of war: unseen ground goes dark, ground seen before stays dim. Crates, creeps and the
  // team are drawn over it; creeps out of sight are not in the frame at all. In thick fog it
  // is only what you and the structures see, so teammates' sight doesn't show where they are.
  private drawFog(): void {
    const v = this.ctl.game.vision;
    if (!v) return;
    if (!this.fog || this.fog.width !== v.w || this.fog.height !== v.h) {
      this.fog = document.createElement('canvas');
      this.fog.width = v.w; this.fog.height = v.h;
      this.fogImg = this.fog.getContext('2d')!.createImageData(v.w, v.h);
      this.fogOf = null;
    }
    // Whose sight it shows changes with the weather fog, whether or not the sight itself did.
    const fog = this.ctl.game.fogged();
    if (v !== this.fogOf || v.version !== this.fogVersion || fog !== this.fogOwn) {
      this.fogOf = v; this.fogVersion = v.version; this.fogOwn = fog;
      const d = this.fogImg!.data, never = this.ctl.game.welcome?.dark ? 255 : 235;
      const now = fog ? v.ownNow : v.now, seen = fog ? v.ownSeen : v.seen;
      for (let i = 0; i < now.length; i++) {
        d[i * 4 + 3] = now[i] ? 0 : seen[i] ? 130 : never;
      }
      this.fog.getContext('2d')!.putImageData(this.fogImg!, 0, 0);
    }
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.drawImage(this.fog, 0, 0, this.canvas.width, this.canvas.height);
    this.ctx.imageSmoothingEnabled = false;
  }
  private fog: HTMLCanvasElement | null = null;
  private fogImg: ImageData | null = null;
  private fogOf: Vision | null = null;
  private fogVersion = -1;
  private fogOwn = false;

  draw(now: number, viewW: number, viewH: number): void {
    const g = this.ctl.game;
    if (!g.welcome || !g.tiles.length) return;
    if (g.terrainVersion !== this.version) { this.version = g.terrainVersion; this.prerender(); }
    if (now - this.last < 66) return;
    this.last = now;
    const c = this.ctx, f = g.cur, sx = this.sx, sy = this.sy, dpr = this.dpr * (this.expanded ? 1.6 : 1);
    c.imageSmoothingEnabled = false;
    c.drawImage(this.terrain!, 0, 0, this.canvas.width, this.canvas.height);

    // Build radius, a dashed amber line.
    const wd = g.welcome;
    c.strokeStyle = 'rgba(224,166,58,0.45)'; c.lineWidth = dpr; c.setLineDash([3 * dpr, 3 * dpr]);
    c.beginPath(); c.ellipse(wd.core.x * sx, wd.core.y * sy, wd.buildRadius * sx, wd.buildRadius * sy, 0, 0, 6.29); c.stroke();
    // Before wave 1, the square nobody walks out of, a dashed bone line.
    if (wd.openingReach && opening(f)) {
      const r = wd.openingReach;
      c.strokeStyle = 'rgba(216,204,160,0.85)'; c.setLineDash([2 * dpr, 2 * dpr]);
      c.strokeRect((wd.core.x - r) * sx, (wd.core.y - r) * sy, 2 * r * sx, 2 * r * sy);
    }
    c.setLineDash([]);

    for (let i = 0; i < f.nStructs; i++) {
      if (!f.sAlive[i]) continue;
      const k = f.sKind[i];
      c.fillStyle = k === K_CORE ? '#9ec0bc' : k === K_ARMORY ? '#e0a63a' : k <= K_GATE ? '#c8bf9f' : cssHex(playerColor(f.sOwner[i]));
      c.fillRect(f.sX[i] * sx, f.sY[i] * sy, Math.max(1.5, f.sW[i] * sx), Math.max(1.5, f.sH[i] * sy));
    }
    this.drawFog();
    // The helipad, once found: a white H on a grey rounded square, over the fog, so it stays
    // marked once the ground round it has gone dark again.
    // A radio game marks it only once the Huey is called there.
    if (wd.evac && g.padMarked()) {
      const px = Math.round(wd.evac.pad.x * sx), py = Math.round(wd.evac.pad.y * sy), h = Math.max(4 * dpr, wd.evac.half * sx);
      c.fillStyle = '#000'; c.beginPath(); c.roundRect(px - h - dpr, py - h - dpr, 2 * h + 2 * dpr, 2 * h + 2 * dpr, h * 0.45); c.fill();
      c.fillStyle = '#6e6d68'; c.beginPath(); c.roundRect(px - h, py - h, 2 * h, 2 * h, h * 0.4); c.fill();
      c.fillStyle = '#eeeae0';
      c.fillRect(px - h * 0.6, py - h * 0.6, h * 0.3, h * 1.2); c.fillRect(px + h * 0.3, py - h * 0.6, h * 0.3, h * 1.2);
      c.fillRect(px - h * 0.6, py - h * 0.15, h * 1.2, h * 0.3);
    }
    // While a radio game's radio is open, the mast the evac is called from: an amber mast on
    // black, its beacon blinking and a ring going out from it.
    const mast = g.mastMarked();
    if (mast) {
      const mx = Math.round(mast.x * sx), my = Math.round(mast.y * sy), h = Math.max(5 * dpr, 3.5 * sx);
      const ring = (now % 1600) / 1600;
      c.strokeStyle = `rgba(240,184,72,${(1 - ring).toFixed(2)})`; c.lineWidth = 1.5 * dpr;
      c.beginPath(); c.arc(mx, my, h * (1 + ring * 1.6), 0, Math.PI * 2); c.stroke();
      const tower = (grow: number) => {
        c.beginPath(); c.moveTo(mx, my - h - grow); c.lineTo(mx + h * 0.6 + grow, my + h + grow); c.lineTo(mx - h * 0.6 - grow, my + h + grow); c.closePath(); c.fill();
      };
      c.fillStyle = '#000'; tower(1.5 * dpr);
      c.fillStyle = '#e0a63a'; tower(0);
      c.fillStyle = '#000'; c.fillRect(mx - h * 0.25, my - h * 0.1, h * 0.5, h * 0.25); c.fillRect(mx - h * 0.4, my + h * 0.45, h * 0.8, h * 0.25);
      c.fillStyle = Math.floor(now / 500) % 2 === 0 ? '#ff5a3a' : '#7a2418';
      c.fillRect(mx - 1.5 * dpr, my - h - 2.5 * dpr, 3 * dpr, 3 * dpr);
    }
    // Supply crates: a blinking green box; a Huey on its way: a green cross where it is.
    const cb = Math.floor(now / 500) % 2 === 0, cr = 3 * dpr;
    for (const k of f.crates) {
      const x = Math.round(k.x * sx), y = Math.round(k.y * sy);
      c.fillStyle = '#000'; c.fillRect(x - cr - dpr, y - cr - dpr, 2 * cr + 2 * dpr, 2 * cr + 2 * dpr);
      c.fillStyle = cb ? '#6ee05a' : '#3d8a32'; c.fillRect(x - cr, y - cr, 2 * cr, 2 * cr);
    }
    // Weapons on the ground: a small amber pip.
    for (const k of f.guns) {
      const x = Math.round(k.x * sx), y = Math.round(k.y * sy);
      c.fillStyle = '#000'; c.fillRect(x - 2 * dpr, y - 2 * dpr, 4 * dpr, 4 * dpr);
      c.fillStyle = '#e8b444'; c.fillRect(x - dpr, y - dpr, 2 * dpr, 2 * dpr);
    }
    for (let i = 0; i < f.nEffects; i++) {
      if (f.eKind[i] !== EffectKind.Drop) continue;
      const left = f.eLeft[i] / 10, total = Math.max(4, f.eTotal[i] / 10);
      const k0 = Math.min(1, Math.max(0, (total - left) / (total - 3))), k = 1 - (1 - k0) * (1 - k0);
      const x = Math.round((f.eX0[i] + (f.eX[i] - f.eX0[i]) * k) * sx), y = Math.round((f.eY0[i] + (f.eY[i] - f.eY0[i]) * k) * sy);
      c.fillStyle = '#000'; c.fillRect(x - 4 * dpr, y - 2 * dpr, 8 * dpr, 4 * dpr); c.fillRect(x - 2 * dpr, y - 4 * dpr, 4 * dpr, 8 * dpr);
      c.fillStyle = '#6ee05a'; c.fillRect(x - 3 * dpr, y - dpr, 6 * dpr, 2 * dpr); c.fillRect(x - dpr, y - 3 * dpr, 2 * dpr, 6 * dpr);
    }
    // The evac Huey, once it is in sight: a big green cross.
    if (f.evac === EvacStage.Landed || f.evac === EvacStage.Departing || (f.evac === EvacStage.Inbound && f.evacLeft <= (wd.evac?.flight ?? 0))) {
      const x = Math.round(f.evacX * sx), y = Math.round(f.evacY * sy);
      c.fillStyle = '#000'; c.fillRect(x - 6 * dpr, y - 2 * dpr, 12 * dpr, 4 * dpr); c.fillRect(x - 2 * dpr, y - 6 * dpr, 4 * dpr, 12 * dpr);
      c.fillStyle = cb ? '#6ee05a' : '#b8ff9a'; c.fillRect(x - 5 * dpr, y - dpr, 10 * dpr, 2 * dpr); c.fillRect(x - dpr, y - 5 * dpr, 2 * dpr, 10 * dpr);
    }
    c.fillStyle = '#d04a34';
    const d = Math.max(1.5, sx * 1.1);
    // In thick fog, creeps only a teammate sees would show where the teammate is.
    const fog = g.fogged(), own = fog && g.vision;
    for (let i = 0; i < f.nCreeps; i++) {
      if (own && !own.sees(f.cX[i], f.cY[i], true)) continue;
      c.fillRect(f.cX[i] * sx - d / 2, f.cY[i] * sy - d / 2, d, d);
    }
    const blink = Math.floor(now / 400) % 2 === 0;
    for (let i = 0; i < f.nPlayers; i++) {
      const p = f.players[i];
      if (p.aboard || (fog && p.id !== wd.you)) continue;
      const r = 3 * dpr;
      const px = Math.round(p.x * sx), py = Math.round(p.y * sy);
      if (!(p.flags & PF_ALIVE)) {
        // Downed: a blinking cross where they fell.
        if (!(p.flags & PF_CONNECTED)) continue;
        c.fillStyle = '#000'; c.fillRect(px - r - dpr, py - dpr * 2, 2 * r + 2 * dpr, dpr * 4); c.fillRect(px - dpr * 2, py - r - dpr, dpr * 4, 2 * r + 2 * dpr);
        c.fillStyle = blink ? '#ff6a4a' : cssHex(playerColor(p.id));
        c.fillRect(px - r, py - dpr, 2 * r, dpr * 2); c.fillRect(px - dpr, py - r, dpr * 2, 2 * r);
        continue;
      }
      c.fillStyle = '#000'; c.fillRect(px - r - dpr, py - r - dpr, r * 2 + 2 * dpr, r * 2 + 2 * dpr);
      c.fillStyle = cssHex(playerColor(p.id)); c.fillRect(px - r, py - r, r * 2, r * 2);
    }
    this.drawPings(now, dpr);
    this.drawWalk(now, dpr);
    const q = this.ctl.rig.viewQuad(viewW, viewH);
    c.strokeStyle = 'rgba(217,209,179,0.9)'; c.lineWidth = 1.5 * dpr;
    c.beginPath();
    q.forEach(([x, y], i) => (i ? c.lineTo(x * sx, y * sy) : c.moveTo(x * sx, y * sy)));
    c.closePath(); c.stroke();
    // The map is always north up.
    const W = this.canvas.width, Hh = this.canvas.height, m = 8 * dpr;
    c.font = `${Math.round(16 * dpr)}px "Fira Code", monospace`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 3 * dpr; c.strokeStyle = 'rgba(0,0,0,0.85)';
    for (const [t, x, y] of [['N', W / 2, m], ['S', W / 2, Hh - m], ['W', m, Hh / 2], ['E', W - m, Hh / 2]] as [string, number, number][]) {
      c.strokeText(t, x, y);
      c.fillStyle = t === 'N' ? '#f4c25c' : '#d9d1b3';
      c.fillText(t, x, y);
    }
  }

  // Where a walk ordered on the map is going, while it goes: a green ring with a dot, pulsing,
  // and a faint line to it from the hero.
  private drawWalk(now: number, dpr: number): void {
    const d = this.ctl.mapWalking(), me = this.ctl.me();
    if (!d || !me) return;
    const c = this.ctx, x = Math.round(d.x * this.sx), y = Math.round(d.y * this.sy);
    c.strokeStyle = 'rgba(80,255,112,0.45)'; c.lineWidth = dpr; c.setLineDash([2 * dpr, 2 * dpr]);
    c.beginPath(); c.moveTo(me.x * this.sx, me.y * this.sy); c.lineTo(x, y); c.stroke();
    c.setLineDash([]);
    const r = (4 + Math.sin(now / 160)) * dpr;
    c.lineWidth = 3 * dpr; c.strokeStyle = '#000';
    c.beginPath(); c.arc(x, y, r, 0, 6.29); c.stroke();
    c.lineWidth = 1.5 * dpr; c.strokeStyle = '#50ff70';
    c.beginPath(); c.arc(x, y, r, 0, 6.29); c.stroke();
    c.fillStyle = '#50ff70'; c.fillRect(x - dpr, y - dpr, 2 * dpr, 2 * dpr);
  }

  // Team pings: a diamond in the pinger's colour (red for danger) with rings rippling out of
  // it, quickly at first, then once a second until it fades. Drawn over everything but the view frame, so
  // a ping is never lost under a horde.
  private drawPings(now: number, dpr: number): void {
    const g = this.ctl.game, c = this.ctx, sx = this.sx, sy = this.sy;
    for (const p of g.pings) {
      const age = (now - p.at) / 1000, life = PING_LIFE / 1000;
      if (age < 0 || age > life) continue;
      const x = Math.round(p.x * sx), y = Math.round(p.y * sy);
      const col = p.kind === PingKind.Danger ? '#ff5a3c' : cssHex(playerColor(p.player));
      const fade = Math.min(1, (life - age) / 1);
      c.globalAlpha = fade;
      // Ripples: fast at first, then one a second until it fades.
      const ripple = (t: number) => {
        if (t < 0 || t > 1) return;
        const r = Math.round((4 + 18 * t) * dpr);
        c.globalAlpha = fade * (1 - t);
        diamond(r + dpr, '#000', 2 * dpr + 2 * dpr);
        diamond(r, col, 2 * dpr);
      };
      const diamond = (r: number, stroke: string, lw: number) => {
        c.lineWidth = lw; c.strokeStyle = stroke;
        c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.stroke();
      };
      for (let k = 0; k < 3; k++) ripple(age * 1.6 - k * 0.3);
      if (age > 1.6) ripple((age - 1.6) % 1);
      c.globalAlpha = fade;
      // The pin: a diamond, so it never reads as a player's square.
      const s = Math.round((Math.floor(age * 4) % 2 ? 4 : 5) * dpr);
      c.fillStyle = '#000';
      c.beginPath(); c.moveTo(x, y - s - 2 * dpr); c.lineTo(x + s + 2 * dpr, y); c.lineTo(x, y + s + 2 * dpr); c.lineTo(x - s - 2 * dpr, y); c.closePath(); c.fill();
      c.fillStyle = col;
      c.beginPath(); c.moveTo(x, y - s); c.lineTo(x + s, y); c.lineTo(x, y + s); c.lineTo(x - s, y); c.closePath(); c.fill();
      c.fillStyle = '#fff'; c.fillRect(x - dpr, y - dpr, 2 * dpr, 2 * dpr);
    }
    c.globalAlpha = 1;
  }
}
