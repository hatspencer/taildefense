import type { CameraRig } from './camera';
import { type Controller, KEYS } from './controller';
import type { Hud } from './hud/hud';
import { keyboard } from './keys';
import { steerDue } from './predict';
import { CROWBAR, GREAT, KATANA, K_ARMORY, PF_ALIVE, sellValue } from './protocol';

// How long G is held to drop the weapon in hand, in ms.
export const DROP_HOLD = 1000;
// Pan speed in tiles per second per tile of camera distance.
const PAN_SPEED = 1.2;

// WASD by physical key, so it sits under the left hand on any layout (ZQSD on AZERTY): screen
// right and up.
const STEER: Record<string, [number, number]> = { KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0] };
// How often a held direction is sent again; the host drops a steer it stops hearing about.
const STEER_EVERY = 120;
// Milliseconds within which a second Delete sells what the first one asked about.
const SELL_CONFIRM = 1500;

// Keyboard and mouse. Left and right clicks go to the controller; the camera library owns the
// middle button and the wheel (see camera.ts). Keys are read through keys.ts, which says which
// of the game's keys a press is on the player's layout.

export class Input {
  private keys = new Set<string>();
  private steer = new Set<string>(); // WASD held, by code
  private steerAng = NaN; // the direction last sent, NaN when not steering
  private steerAt = 0;
  private lastSpace = 0;
  private spaceAt = 0; // when Space went down, 0 while it is up
  onRetroToggle: () => void = () => {};
  onShakeToggle: () => void = () => {};
  private dropTimer = 0; // G held: drops the weapon in hand when it fires
  private shiftTap = false; // Shift down while placing or pinging, with no click since

  constructor(canvas: HTMLCanvasElement, private ctl: Controller, private rig: CameraRig, private hud: Hud) {
    canvas.addEventListener('pointermove', (e) => { ctl.mx = e.clientX; ctl.my = e.clientY; ctl.mouseIn = true; });
    canvas.addEventListener('pointerleave', () => { ctl.mouseIn = false; });
    canvas.addEventListener('pointerdown', (e) => {
      ctl.mx = e.clientX; ctl.my = e.clientY; ctl.mouseIn = true; ctl.shift = e.shiftKey;
      this.hud.closeTransient();
      if (e.button === 0) ctl.leftClick(e.altKey);
      else if (e.button === 2) ctl.rightClick();
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // Any click, on the view or the HUD, comes between a Shift press and its release.
    window.addEventListener('pointerdown', () => { this.shiftTap = false; }, { capture: true, passive: true });
    window.addEventListener('blur', () => this.letGo());
    window.addEventListener('keydown', (e) => {
      // On a Mac a key let go while Cmd is down sends no keyup, and one held through Cmd would
      // walk on (resent every STEER_EVERY) until pressed again: Cmd going down or up lets go of
      // everything, as leaving the window does. Keys pressed with Cmd are not taken (down).
      if (e.key === 'Meta') { this.letGo(); this.steerKeys(); return; }
      keyboard.learn(e); this.down(e);
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Meta') { this.letGo(); this.steerKeys(); return; }
      this.keys.delete(e.key);
      if (this.steer.delete(e.code)) this.steerKeys();
      if (e.key === ' ') this.spaceUp(true);
      ctl.shift = e.shiftKey;
      if (e.key === 'Shift' && this.shiftTap) {
        this.shiftTap = false;
        if (ctl.mode.k === 'build' || ctl.mode.k === 'ping') ctl.cast(1);
      }
      if (e.key === 'Tab') this.hud.showScore(false);
      const up = keyboard.name(e);
      if (up === 'N') this.holdCore(false);
      if (up === 'G') this.holdDrop(false);
      ctl.routeHold.up(up, e.code);
    });
  }

  // Every key and hold let go, as if released.
  private letGo(): void {
    this.shiftTap = false; this.keys.clear(); this.steer.clear(); this.spaceUp(false); this.holdCore(false); this.holdDrop(false); this.ctl.routeHold.letGo();
  }

  // T: the next turret, in the order they stand in the base's list, selected (so its upgrade
  // and sell card shows) with the view on it.
  private nextTurret(): void {
    const ctl = this.ctl, g = ctl.game, f = g.cur, wd = g.welcome;
    if (!wd) return;
    const list: number[] = [];
    for (let i = 0; i < f.nStructs; i++) if (f.sAlive[i] && wd.structs[f.sKind[i]]?.turret) list.push(i);
    if (!list.length) { this.hud.flash('no turrets standing'); return; }
    const n = (list.indexOf(ctl.selectedStruct()) + 1) % list.length, id = list[n];
    ctl.sel = { t: 'struct', id };
    this.rig.locked = false;
    this.rig.lookAt(f.sX[id] + f.sW[id] / 2, f.sY[id] + f.sH[id] / 2, true);
    this.hud.flash(`turret ${n + 1} of ${list.length}`);
  }

  // H: every ghost rebuilt and every damaged structure mended, after a press that names the
  // price; a second within SELL_CONFIRM ms pays it. While the team waits for it, a press says
  // how long instead, and names no price.
  private fixArm = 0;
  private fixAll(): void {
    const ctl = this.ctl, now = performance.now();
    if (ctl.game.cur.fixWait > 0) { this.fixArm = 0; ctl.fixAll(); return; }
    if (now - this.fixArm < SELL_CONFIRM) { this.fixArm = 0; ctl.fixAll(); return; }
    const c = ctl.fixCost();
    if (!c.ghosts && !c.damaged) { ctl.fixAll(); return; }
    this.fixArm = now;
    const what = [c.ghosts ? `rebuild ${c.ghosts}` : '', c.damaged ? `repair ${c.damaged}` : ''].filter(Boolean).join(' and ');
    this.hud.flash(`${keyboard.label('H')} again to ${what} for ${c.gold}g`);
  }

  // Delete: the first press asks, a second within SELL_CONFIRM ms sells the selected structure.
  // Selling is not on a letter, where a wall meant for the build card's X could sell one.
  private sellArm = { s: -1, at: 0 };
  private sell(): void {
    const ctl = this.ctl, s = ctl.selectedStruct(), now = performance.now();
    if (s < 0) return;
    if (this.sellArm.s === s && now - this.sellArm.at < SELL_CONFIRM) { this.sellArm.s = -1; ctl.sellSel(); return; }
    const f = ctl.game.cur, wd = ctl.game.welcome, d = wd?.structs[f.sKind[s]];
    if (!d || f.sKind[s] <= K_ARMORY) return;
    this.sellArm = { s, at: now };
    this.hud.flash(`Delete again to sell the ${d.name.toLowerCase()} for ${sellValue(d, f, s, wd!.sellFraction)}g`);
  }

  // N, held: the view on the generator; let go, back to how it was. Tapped twice, the hero walks
  // there. Held, it is a scan (CameraRig.scan); if the hero was moved again meanwhile, that
  // ended it and the view stays on them.
  private lastN = 0;
  private lastE = 0;
  private coreHeld: { follow: boolean; scan: boolean } | null = null;
  private holdCore(on: boolean): void {
    const rig = this.rig, wd = this.ctl.game.welcome;
    if (on) {
      if (this.coreHeld || !wd) return;
      this.coreHeld = { follow: rig.follow, scan: rig.scan };
      rig.lookAt(wd.core.x, wd.core.y, true);
      return;
    }
    if (!this.coreHeld) return;
    const was = this.coreHeld;
    this.coreHeld = null;
    if (!rig.scan) return;
    rig.follow = was.follow; rig.scan = was.scan;
    const me = this.ctl.me();
    if ((rig.follow || rig.locked) && !rig.scan && me) rig.center(me.x, me.y, true);
  }

  // G, held for DROP_HOLD ms: the weapon in hand goes on the ground for a teammate. Let go
  // sooner and nothing happens; the controller's dropAt drives the ring over the hero.
  private holdDrop(on: boolean): void {
    const ctl = this.ctl;
    clearTimeout(this.dropTimer);
    this.dropTimer = 0;
    ctl.dropAt = 0;
    if (!on) return;
    const me = ctl.me();
    if (!me || !(me.flags & PF_ALIVE)) return;
    const no = ctl.dropRefusal();
    if (no) { ctl.onToast(no, 2); return; }
    ctl.dropAt = performance.now();
    this.dropTimer = window.setTimeout(() => { this.dropTimer = 0; ctl.dropAt = 0; ctl.dropWeapon(); }, DROP_HOLD);
  }

  private spaceUp(tap: boolean): void {
    if (!this.spaceAt) return;
    const held = performance.now() - this.spaceAt;
    this.spaceAt = 0;
    this.ctl.send({ op: 'sprint', on: false });
    if (!tap || held > 250) return;
    const now = performance.now();
    if (now - this.lastSpace < 400) { this.rig.locked = !this.rig.locked; this.hud.flash(this.rig.locked ? 'camera locked to hero' : 'camera unlocked'); }
    this.lastSpace = now;
    this.rig.resume();
    const me = this.ctl.me();
    if (me) this.rig.center(me.x, me.y, true);
  }

  private down(e: KeyboardEvent): void {
    const ctl = this.ctl, hud = this.hud;
    ctl.shift = e.shiftKey;
    // L, held: the creeps' way in on the ground; not while typing, nor with a modifier.
    ctl.routeHold.down(keyboard.name(e), e.code, e.repeat, hud.chatOpen() || e.ctrlKey || e.metaKey || e.altKey);
    if (hud.chatOpen()) return; // the chat input handles its own keys
    if (hud.navKey(e)) return; // an open window's arrows, Tab and Enter
    const k = e.key;
    const up = keyboard.name(e);
    if (k === 'Tab') { e.preventDefault(); hud.showScore(true); return; }
    if (k === 'F1' || k === '?') { e.preventDefault(); hud.toggleHelp(); return; }
    if (k === 'F3') { e.preventDefault(); hud.toggleStats(); return; }
    if (k === 'F2') { e.preventDefault(); this.onShakeToggle(); return; }
    if (k === 'F4') { e.preventDefault(); this.onRetroToggle(); return; }
    if (k === 'F10') { e.preventDefault(); hud.toggleMenu(); return; }
    if (k === 'Escape') {
      if (ctl.cancel()) { hud.buildCard = false; return; }
      if (hud.buildCard) { hud.buildCard = false; return; }
      if (hud.closeWindows()) return;
      if (ctl.sel) { ctl.sel = null; return; }
      hud.toggleMenu();
      return;
    }
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); if (!e.repeat) this.sell(); return; }
    if (k === 'Enter') { e.preventDefault(); this.steer.clear(); hud.openChat(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k.startsWith('Arrow')) { e.preventDefault(); this.keys.add(k); return; }
    // Sent at once rather than on the next animation frame, which can be a whole frame late
    // (or much later on a throttled page); steerKeys only sends when the angle changed.
    // A fresh press (not auto-repeat, not a key already down) moves the hero again, which ends
    // a scan of the map (CameraRig.scan); a key held since before the scan does not.
    if (STEER[e.code]) {
      e.preventDefault();
      if (!e.repeat && !this.steer.has(e.code)) { this.rig.resume(); ctl.mapDest = null; }
      this.steer.add(e.code); this.steerKeys(); return;
    }
    // Shift is the grenade. While placing or pinging, Shift held through a click keeps the
    // mode, so there the grenade waits for the key to come up with no click in between.
    if (k === 'Shift') {
      if (e.repeat) return;
      if (ctl.mode.k === 'build' || ctl.mode.k === 'ping') this.shiftTap = true;
      else ctl.cast(1);
      return;
    }
    // Space: held, sprint; tapped, back to the hero (twice quickly locks the camera to it).
    if (k === ' ') {
      e.preventDefault();
      if (!e.repeat && !this.spaceAt) { this.spaceAt = performance.now(); ctl.send({ op: 'sprint', on: true }); }
      return;
    }
    if (e.repeat) return;

    // A find's choice of two is up: 1 and 2 take one, before the medkit and the pistol.
    if ((up === '1' || up === '2') && hud.offer.pick(Number(up) - 1)) return;

    // While the build bar is open the top row picks what to place (1 wall to 8 missile
    // battery, then 9 bait pit and 0 catapult pit); otherwise the numbers are the medkit and the weapons.
    if (hud.buildCard) {
      const wd = ctl.game.welcome;
      const kind = wd?.buildable.find((b) => wd.structs[b]?.key.toUpperCase() === up);
      if (kind !== undefined) { ctl.startBuild(kind); return; }
    }
    const slot = KEYS.indexOf(up);
    if (slot >= 0) { ctl.cast(slot); return; }
    // The number row by position (keys.ts), so AZERTY's &é"'(... are 1 to 0 as printed.
    if (up === '1') { ctl.medkit(); return; }
    // 2 to 7 the pistol to the launcher, 0 the crowbar, 8 and 9 the legendaries.
    if (/^[02-9]$/.test(up)) { const w = up === '0' ? CROWBAR : up === '8' ? KATANA : up === '9' ? GREAT : Number(up) - 2; const me = ctl.me(); if (me && me.owned & (1 << w)) ctl.send({ op: 'select', w }); return; }
    switch (up) {
      // X turns a catapult pit being placed (R stays reload).
      case 'X': if (ctl.turnBuild()) return; break;
      case 'Z': ctl.setMode({ k: ctl.mode.k === 'ping' ? 'none' : 'ping' }); return;
      case 'H': this.fixAll(); return;
      case 'T': this.nextTurret(); return;
      case 'R': ctl.reload(); return;
      case 'B': hud.buildCard = !hud.buildCard; if (!hud.buildCard) ctl.cancel(); return;
      case 'C': ctl.openArmory(!ctl.armoryOpen); return;
      case 'G': this.holdDrop(true); return;
      case 'N': {
        // Twice quickly: the hero walks back to the generator.
        const now = performance.now();
        if (now - this.lastN < 400 && ctl.walkToCore()) { hud.flash('back to the generator'); this.lastN = 0; } else this.lastN = now;
        this.holdCore(true);
        return;
      }
      case 'Y': ctl.toggleReady(); return;
      case 'P': ctl.send({ op: 'pause' }); return;
      case 'M': hud.minimap.toggle(); return;
      case 'U': ctl.upgradeSel(); return;
      case 'E': {
        if (ctl.board()) { hud.flash('get to the choppa!'); return; }
        if (ctl.pushLuck()) { this.lastE = performance.now(); hud.flash('pushing your luck: loud'); return; }
        // Twice quickly: the hero heads for the nearest loot site, and stays on it while E is
        // spammed. Not during a revive: E pressed again there just carries on with it.
        const now = performance.now();
        if (now - this.lastE < 400 && !ctl.reviving()) {
          this.lastE = now;
          if (ctl.seekLoot()) hud.flash('off to the nearest loot site'); else ctl.onToast('no loot site in sight', 1);
          return;
        }
        this.lastE = now;
        ctl.interact();
        return;
      }
      case 'J': ctl.taunt(); return;
    }
  }

  // Per frame: WASD walking, and the arrow keys looking around the map. The arrows work while
  // walking and with the camera locked: a pan is a scan (CameraRig.scan), so the view stays
  // where it was panned to until the hero is moved again by a fresh WASD press or a Space tap.
  update(dt: number): void {
    this.steerKeys();
    let dx = 0, dy = 0;
    if (this.keys.has('ArrowLeft')) dx -= 1;
    if (this.keys.has('ArrowRight')) dx += 1;
    if (this.keys.has('ArrowUp')) dy += 1;
    if (this.keys.has('ArrowDown')) dy -= 1;
    if (dx || dy) {
      const s = PAN_SPEED * this.rig.dist * dt;
      this.rig.pan(dx * s, dy * s);
    }
  }

  // Walks the hero the way WASD points on screen, turned onto the map by the camera's yaw, and
  // keeps the camera on them meanwhile, unless the player is scanning the map (CameraRig.scan).
  // True while walking.
  private steerKeys(): boolean {
    let dx = 0, dy = 0;
    for (const c of this.steer) { dx += STEER[c][0]; dy += STEER[c][1]; }
    if (!dx && !dy) {
      if (!Number.isNaN(this.steerAng)) { this.steerAng = NaN; this.ctl.send({ op: 'steer', x: 0, on: false }); }
      return false;
    }
    const s = Math.sin(this.rig.yaw), c = Math.cos(this.rig.yaw);
    const ang = Math.atan2(-dx * s - dy * c, dx * c - dy * s);
    const now = performance.now();
    if (steerDue(this.steerAng, this.steerAt, ang, now, STEER_EVERY)) {
      this.steerAng = ang; this.steerAt = now;
      this.ctl.send({ op: 'steer', x: ang, on: true });
    }
    if (!this.rig.scan) this.rig.follow = true;
    return true;
  }
}
