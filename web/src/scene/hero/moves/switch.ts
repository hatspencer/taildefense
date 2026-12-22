// RELOAD's weapon switch (build spec 3.3): the sim swaps the weapon in one tick, so the view
// puts the old one away and draws the new one. The gun hand stays a fist on the grip all the
// way: it takes the old weapon to the stow place, where it is swapped at full size for the new
// one (heroes.ts holds the old one there grip on grip, turned as the new one is), and brings the
// new one from there to the hold. A long gun is stowed up and back over the gun-side shoulder,
// muzzle up, as onto a sling; a pistol or the smg between pistols and smgs at the hip. A blade
// or the crowbar comes up high instead (high). The shoulders drop and turn toward the hip on
// the stow and come back on the draw. The off hand swings out to its side and takes the
// fore-end as the gun comes down. Fired out of, there is no stow: the new weapon travels from
// the old one's place to its hold in CATCH s, in the hand. Fired mid-draw, the rest of the draw
// runs in CATCH s.
import * as THREE from 'three/webgpu';
import { rigOf } from '../grips';
import type { HoldState } from '../hold';
import { smoother } from '../math';
import { addRot, smooth } from '../port';
import { Cup, Grip, Wide } from '../../heroHands';
import { Ch, type Frame, J, type Move, type MoveCtx } from '../types';

// How long the old weapon stays in hand after a switch (s), before the new one's mesh shows;
// fired out of the switch, a short moment only.
export const SWAP = 0.2, SWAP_FIRE = 0.05;
// The draw's length (s), the old weapon's SWAP included.
const DRAW = 0.5;
// The share of the draw at which the stow place is reached: a little after the swap, so the
// swap falls while the hand still moves.
const APEX = (SWAP + 0.03) / DRAW;
// The weapon's pitch at the stow place (rad above level): a long gun's muzzle up and a little
// back, over the shoulder; at the hip a gun's muzzle forward and a little down; an old blade's or
// crowbar's point up and forward, out of the body (heroes.ts).
export const UP_PITCH = 1.2, GUN_PITCH = -0.12, BLADE_PITCH = 0.9;
// Where the grip is at the stow place (the torso's space, design units): over the shoulder, a
// little ahead of it and out; at the hip, on the gun hand's side, a little ahead.
const SHOULDER = new THREE.Vector3(0.28, -0.1, -0.08), HIP = new THREE.Vector3(0.12, -0.03, -0.24);
// The shoulders on the stow (rad): turned toward the gun side, the gun side dropped, a little
// bowed. (Kept small: the chest stays within about 2.5 cm of over the pelvis.)
const TURN = 0.11, DROP = 0.04, BOW = 0.025;
// The share of the draw before they move: the hand leaves first.
const LATE = 0.06;
// The rest of a draw fired out of (s).
const CATCH = 0.3;
// An old long gun, seen going up, goes further out over the shoulder (its stock came down into
// the chest); a big gun comes down bowed out ahead of the chest (design units).
const WIDE = -0.15, OUT_BOW = 0.08;
// The share of a gun's draw by which the off hand is at the fore-end.
const OFF_AT = 0.93;
// A long gun: the share of the draw at which the off hand leaves to meet it (the swap), and how
// long it takes to get there.
const MEET = SWAP / DRAW - 0.1, MEET_LEN = 0.38;
// Fired on the swap: the gun turns to its hold by this share of CATCH, its muzzle a little low
// on the way (rad; tipped up, its stock went through the gun arm).
const TURN_IN = 0.12, CUT_TIP = -0.4;
// Fired on the swap: the share of CATCH by which the off hand is on the fore-end.
const CUT_REACH = 0.45, CUT_AHEAD = 0.2;

// fast: fired out of; at0: when (ms); k0: the draw's share then; cut: fired on the swap itself;
// q0R, q0L: the old weapons' turns then; old: the weapon switched out of.
export interface SwitchState {
  seen: boolean; at: number; fromL: THREE.Vector3; fromR: THREE.Vector3; q0R: THREE.Quaternion; q0L: THREE.Quaternion;
  old: number; fast: boolean; cut: boolean; at0: number; k0: number; k: number;
}
const Q = new THREE.Quaternion(), QS = new THREE.Quaternion(), QH = new THREE.Quaternion(), A = new THREE.Vector3(), V = new THREE.Vector3();
const G = new THREE.Vector3(), GS = new THREE.Vector3(), GH = new THREE.Vector3(), M = new THREE.Matrix4(), F = new THREE.Vector3();
// Where the new gun's fore-end is this frame, carried (the torso's space): the hold's target for
// the off hand is the fore-end at the hold. False for a gun with none.
function foreEnd(c: MoveCtx, f: Frame, out: THREE.Vector3): boolean {
  const sup = c.weapon.grips.support;
  if (!sup) return false;
  out.copy(sup.p).multiply(c.h.gun.scale).applyQuaternion(f.q).add(V.copy(f.p).multiply(c.h.S));
  return true;
}
const ACROSS = new THREE.Vector3(0, 0, 1);
// The turn about ACROSS that brings way a to pitch p (rad above level, ahead). Down to the hip:
// at most a quarter turn up, else down and round (the short way flipped as a blade carried low
// behind the hip, swinging with the walk, passed the way opposite: the grip jumped). Up over the
// shoulder: at most a quarter turn down, else up and over.
export const pitchTo = (a: THREE.Vector3, p: number): number => {
  const d = p - Math.atan2(a.y, a.x), lo = p === UP_PITCH ? -Math.PI / 2 : -1.5 * Math.PI;
  return d - 2 * Math.PI * Math.ceil((d - lo - 2 * Math.PI) / (2 * Math.PI));
};

// A blade and the crowbar are not drawn from a stow place: a blade's off hand, taking the hilt
// after the raise, pulled it forward 15 to 20 cm in a frame (hold.ts gives the weapon way to
// both hands), the crowbar's forearm went through its haft, and a scabbard draw is model work
// still. They come up high (RAISE), the old weapon carried in the hand.
export const high = (w: number): boolean => w === 6 || w === 7 || w === 8;
const RAISE = 0.6;
// The long guns: the shotgun, the rifle (and AWM), the minigun and the launcher.
const long = (w: number): boolean => w === 1 || w === 3 || w === 4 || w === 5;
// Whether a switch from a to b stows over the shoulder (else at the hip), and the pitch the old
// weapon takes there.
const overShoulder = (a: number, b: number): boolean => long(a) || long(b) || high(a);
export const stowPitch = (a: number, b: number): number => (high(a) ? BLADE_PITCH : overShoulder(a, b) ? UP_PITCH : GUN_PITCH);

// A blade's or the crowbar's goal f at share k of the draw: up high on its side, the point
// over the shoulder, then turned to the hold.
function raise(c: MoveCtx, f: Frame, left: boolean, k: number): void {
  const m = left ? -1 : 1, w = c.h.weapon;
  const r = 1 - smoother(Math.max(0, (k - 0.15) / 0.85));
  f.q.premultiply(Q.setFromAxisAngle(ACROSS, (w === 8 ? 0.25 : RAISE) * r));
  f.p.x += 0.12 * r; f.p.y += 0.06 * r; f.p.z += -0.1 * m * r;
}

// A gun's goal f at share k: its grip from where the old one's was to the stow place, turned
// from the old one's turn to the hold's pitched to the stow pitch, then on to the hold; fired
// out of, from the old one's place straight to the hold. The frame is put by its grip, so the
// gun hand, on the grip all the way, goes where the grip does.
function carry(s: SwitchState, c: MoveCtx, f: Frame, left: boolean, k: number): void {
  const m = left ? -1 : 1, h = c.h, rig = left && c.weapon2 ? c.weapon2 : c.weapon, gun = left ? h.gun2 : h.gun;
  const from = left ? s.fromL : s.fromR, q0 = left ? s.q0L : s.q0R;
  const gripOf = (q: THREE.Quaternion, out: THREE.Vector3) => out.copy(rig.grips.main!.p).multiply(gun.scale).applyQuaternion(q);
  QH.copy(f.q);
  gripOf(QH, GH).add(V.copy(f.p).multiply(h.S));
  if (s.cut) {
    const e = smoother(k);
    Q.slerpQuaternions(q0, QH, smoother(Math.min(1, k / TURN_IN))); G.lerpVectors(from, GH, e);
    Q.premultiply(QS.setFromAxisAngle(ACROSS, CUT_TIP * Math.sin(Math.PI * e)));
  } else {
    const up = overShoulder(s.old, h.weapon), p = up ? UP_PITCH : GUN_PITCH;
    A.set(1, 0, 0).applyQuaternion(QH);
    QS.copy(QH).premultiply(Q.setFromAxisAngle(ACROSS, pitchTo(A, p)));
    if (up) GS.copy(SHOULDER).setZ((long(s.old) ? WIDE : SHOULDER.z) * m).add(h.dsh[left ? 1 : 0]); else GS.copy(HIP).setZ(HIP.z * m);
    GS.multiply(h.S);
    // (From a blade or the crowbar the hand leaves the old grip, as for a blade: the new gun
    // goes from its hold to the stow place to meet it.)
    if (k < APEX) {
      const e = smoother(k / APEX), hi = high(s.old);
      Q.slerpQuaternions(hi ? QH : q0, QS, e); G.lerpVectors(hi ? GH : from, GS, e);
    }
    else {
      // (Down in front, bowed out: straight down, a big gun's body went by in the chest.)
      const e = smoother((k - APEX) / (1 - APEX));
      Q.slerpQuaternions(QS, QH, e); G.lerpVectors(GS, GH, e);
      G.x += OUT_BOW * Math.sin(Math.PI * e);
    }
  }
  f.q.copy(Q);
  f.p.copy(G.sub(gripOf(Q, V))).divide(h.S);
}

const live = (c: MoveCtx): boolean => { const i = c.in; return i.alive && !i.held && !i.airborne && i.prevWeapon >= 0; };
const share = (s: SwitchState, c: MoveCtx): number => (c.in.now - s.at) / 1000 / DRAW;

export const weaponSwitch: Move<SwitchState> = {
  id: 'switch', prio: 30, channels: Ch.Weapon | Ch.Weapon2 | Ch.HandR | Ch.HandL,
  init: () => ({
    seen: false, at: -1e9, fromL: new THREE.Vector3(), fromR: new THREE.Vector3(), q0R: new THREE.Quaternion(), q0L: new THREE.Quaternion(),
    old: -1, fast: false, cut: false, at0: 0, k0: 0, k: 1,
  }),
  active: (s) => s.k < 1,
  prepare(s, c) {
    const i = c.in;
    // (The first frame's weapon is not a switch: the survivor came in with it. Posed twice in
    // the switch's frame, the second time leaves from the first's pose: once, then.)
    if (i.switchAt === i.now && s.at !== i.now && live(c) && s.seen) {
      // Where the hands and the weapons were last frame (hold.ts keeps the targets), to leave from.
      const hs = c.h as unknown as HoldState;
      s.at = i.now; s.fast = false; s.cut = i.firing; s.old = i.prevWeapon;
      s.fromR.copy(hs.palm[0]); s.fromL.copy(hs.palm[1]);
      // The new weapon leaves turned so its grip is turned as the old one's was: the hand does
      // not turn at the switch (heroes.ts turns the old one in its frame to match).
      const og = rigOf(i.prevWeapon, i.prevEvo).grips.main!.q, ng = c.weapon.grips.main!.q;
      Q.copy(ng).invert().premultiply(og);
      s.q0R.copy(c.h.gun.quaternion).multiply(Q); s.q0L.copy(c.h.gun2.quaternion).multiply(Q);
    }
    s.seen = true;
    let k = live(c) ? Math.max(0, share(s, c)) : 1;
    if (i.firing && !s.fast && k < 1) { s.fast = true; s.at0 = i.now; s.k0 = k; }
    if (s.fast) k = Math.max(k, s.k0 + (1 - s.k0) * (i.now - s.at0) / 1000 / CATCH);
    s.k = Math.min(1, k);
  },
  update(s, _c, out) {
    // The shoulders: toward the gun side by the stow, back with the draw; fired out of, half as
    // far and back over the catch.
    const k = s.k, kS = s.cut ? 0.4 : APEX;
    const e = (k < kS ? smoother(Math.max(0, (k - LATE) / (kS - LATE))) : 1 - smoother((k - kS) / (1 - kS))) * (s.cut ? 0.5 : 1);
    if (e < 1e-4) return;
    addRot(out.add.rot!, J.Spine, -DROP * e, TURN * e, -BOW * e);
    addRot(out.add.rot!, J.Head, 0, -0.6 * TURN * e, 0);
  },
  weapon(s, c, out) {
    if (high(c.h.weapon)) {
      if (s.cut) return;
      raise(c, out.weapon.f, false, s.k);
      if (c.h.dual) raise(c, out.weapon2.f, true, s.k);
      return;
    }
    // (Fired out of a blade or the crowbar, the gun is at its hold at once, as before: carried
    // from the blade's grip with the hand coming to it, both hands seated together and it jumped.)
    if (s.cut && high(s.old)) return;
    carry(s, c, out.weapon.f, false, s.k);
    if (c.h.dual) carry(s, c, out.weapon2.f, true, s.k);
  },
  hands(s, c, out) {
    const R = out.hand[0], up = high(c.h.weapon);
    // hold.ts eases a hand let go from its palm kept in the weapon's space, which is the new
    // weapon's now, and the hands started inside the body: put back where they were, they
    // leave from there.
    if (s.at === c.in.now) {
      const arms = (c.h as unknown as HoldState).arms;
      if (arms) {
        c.h.gun.updateMatrix();
        arms[0].lp.copy(s.fromR).applyMatrix4(M.copy(c.h.gun.matrix).invert());
        if (c.h.dual) c.h.gun2.updateMatrix();
        arms[1].lp.copy(s.fromL).applyMatrix4(M.copy((c.h.dual ? c.h.gun2 : c.h.gun).matrix).invert());
      }
    }
    // A gun's hand stays on the grip (the gun goes where it is carried). Out of a blade or the
    // crowbar, or into one, the hand leaves the old grip for the new one and takes its hold over
    // the draw, carrying the old weapon: a fist all the way, round the old grip, then the new one's.
    if (up || s.cut && high(s.old)) R.w *= smoother(Math.min(1, s.k / 0.8));
    else if (high(s.old)) R.w *= smoother(Math.min(1, s.k / APEX));
    const swapped = (c.in.now - s.at) / 1000 > (s.cut ? SWAP_FIRE : SWAP);
    R.shape = swapped ? c.weapon.grips.main!.shape ?? Grip : Grip;
    if (c.h.dual) { out.hand[1].shape = R.shape; return; }
    const L = out.hand[1];
    if (s.cut) {
      // Fired on the swap: the off hand leaves in that frame and comes up under the fore-end by
      // the short way, dipping a little, cupped (spread, it waved), and holds it by CUT_REACH of
      // the catch, so little of the fire is one-handed.
      // (Out ahead, under the barrel: the straight way went by the gun hand and bunched there.)
      const u = Math.min(1, s.k / CUT_REACH), x = 1 - (1 - u) * (1 - u), o = Math.sin(Math.PI * x);
      L.p.copy(G.copy(s.fromL).lerp(L.p, x));
      L.p.y -= 0.05 * o; L.p.x += CUT_AHEAD * o;
      L.w *= smooth((s.k - 0.3) / 0.4);
      if (s.k < CUT_REACH) L.shape = Wide;
      return;
    }
    // The off hand swings out to its side, clear of the weapon going by, and comes onto the
    // fore-end as the gun comes down to the hold: on it once it is there (its weight past a half
    // only when the palm is near).
    // (Closed while it waits: an open hand hanging in the air reads as dropped.)
    const kx = up ? 0.75 : OFF_AT, x = smooth(s.k / kx), o = Math.sin(Math.PI * x);
    L.p.copy(V.copy(s.fromL).lerp(L.p, x));
    // Off an old long gun going over the shoulder, the off hand goes up and out at once, wider,
    // and comes back late: the gun's front turns up through where the hand held it, and the new
    // one comes down there.
    const wide = !up && long(s.old);
    if (wide) {
      const away = smooth(s.k / 0.18) * (1 - smooth((s.k - 0.68) / 0.3));
      L.p.y += 0.08 * away; L.p.z += 0.3 * away;
    } else { L.p.y -= 0.03 * o; L.p.z += 0.15 * o; }
    // A long gun: once it is out (the swap), the off hand goes up to meet it at the shoulder and
    // brings it down on the fore-end, two hands on a heavy gun. Curled round nothing while it
    // waits, as it will be round the fore-end.
    const meet = !up && (s.old === 6 || !high(s.old)) && long(c.h.weapon);
    if (meet) {
      const b = smooth((s.k - MEET) / MEET_LEN);
      if (b > 0) L.p.lerp(foreEnd(c, out.weapon.f, F) ? F : L.p, b);
    }
    // (The crowbar's second hand on the haft pulls it to where that arm reaches: taken before
    // it was up, it jumped forward. Last, then. A blade's as before.)
    const k0 = up ? 0.68 : meet ? MEET + MEET_LEN - 0.14 : OFF_AT - 0.3, kl = up ? 0.27 : meet ? 0.2 : 0.3;
    // (Off a long gun, let go by half in the first frame and the rest in the next few: let go all
    // at once, hold.ts eased the hand off from the old grip riding up with the weapon, inside it.)
    L.w *= Math.max(wide ? 0.45 * (1 - smooth(s.k / 0.05)) : 0, smooth((s.k - k0) / kl));
    if (s.k < k0 + kl) L.shape = up ? Cup : Wide;
  },
};
