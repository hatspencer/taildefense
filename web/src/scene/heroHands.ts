// The survivors' hands: a piece of their own on the wrist, shaped to what they hold (a fist
// closed round a handle, a cupped hand over the other fist, a relaxed open hand), turned by
// what they hold rather than by the forearm; and the things a hand carries for a moment (a
// grenade, a magazine, a shell, a rocket).
//
// A hand's own space, in metres before the survivor's scale: the wrist at the origin, the
// forearm up +y, the fingers down -y, the thumb and index finger to +x. The back of the hand
// faces s * z (s: +1 the left hand, -1 the right), so the palm faces the body as the arm hangs.
// A held handle runs through the fist along x, its middle (the palm's centre) at (0, -w, 0).
import * as THREE from 'three/webgpu';
import { J_ELBOW, K, UP, UPPER, toScale } from './heroKit';
import { PAL, darker, lighter } from './palette';
import { ik2 } from './rig';
import { type Part, merge, part, sphere } from './util';

// How a hand is closed: round a handle (Grip), round a fore-end (Wide), cupped over the other
// fist (Cup), open, a fist with the middle finger up (Finger), round a grenade (Ball).
export const Grip = 0, Wide = 1, Cup = 2, Open = 3, Finger = 4, Ball = 5;
export type Shape = 0 | 1 | 2 | 3 | 4 | 5;
// A little larger than life, so a fist reads at the camera's distance.
const SZ = 1.12;
// The radius of the channel each shape closes round, metres (Open: none).
const CH = [0.017, 0.024, 0.033, 0, 0.007, 0.028];
// From the wrist to the palm's centre, in the hero's units.
export const handReach = (shape: number): number => (shape === Open ? 0.052 * SZ : 0.043 * SZ + CH[shape]) * K;
// The forearm from the elbow to the wrist, where the hand's piece hangs.
export const J_WRIST = 0.925;
export const WRIST = (J_ELBOW - J_WRIST) * K;

type V3 = [number, number, number];
// A bar from a to b, dx across along x and dz thick; caps: whether its ends are drawn (a
// finger's joints are buried in the next bone, so only the tip is). in: a point the bar's
// inner side faces (a fist's channel), whose face is left out: what the hand holds hides it.
function bar(to: Part[], a: V3, b: V3, dx: number, dz: number, col: number, capA = false, capB = false, inn?: V3): void {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.BoxGeometry(dx, d.length(), dz);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize());
  // The face towards the channel: +z (4) or -z (5) as the bar is turned.
  let hide = -1;
  if (inn) {
    const zz = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const to = new THREE.Vector3(inn[0] - (a[0] + b[0]) / 2, inn[1] - (a[1] + b[1]) / 2, inn[2] - (a[2] + b[2]) / 2);
    to.x = 0;
    hide = zz.dot(to) > 0 ? 4 : 5;
  }
  // BoxGeometry's faces: +x, -x, +y, -y, +z, -z, six indices each.
  const idx = Array.from(g.getIndex()!.array as ArrayLike<number>);
  const keep: number[] = [];
  for (let f = 0; f < 6; f++) if ((f !== 2 || capB) && (f !== 3 || capA) && f !== hide) keep.push(...idx.slice(f * 6, f * 6 + 6));
  g.setIndex(keep);
  g.applyQuaternion(q);
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  to.push({ geo: g, color: col });
}

// One hand's parts in its own space, at the survivor's scale.
export function handParts(s: number, shape: number, skin: number, glove?: number): Part[] {
  const to: Part[] = [], hc = glove ?? skin, tipC = skin, Z = (b: number) => s * b * SZ;
  const P = (x: number, y: number, b: number): V3 => [x * SZ, y * SZ, Z(b)];
  // Four fingers with gaps between them, the index at +x; the little finger shorter.
  const FX = [0.031, 0.0105, -0.0095, -0.029], FW = 0.0165 * SZ, FT = 0.018 * SZ;
  if (shape === Open) {
    // Relaxed: the palm a little cupped, the fingers hanging and curling in towards the palm.
    bar(to, P(0, 0, 0.004), P(0, -0.066, -0.002), 0.08 * SZ, 0.026 * SZ, hc);
    for (let f = 0; f < 4; f++) {
      const x = FX[f], l = f === 3 ? 0.8 : 1;
      const a = P(x, -0.062, -0.002), m = P(x, -0.062 - 0.036 * l, -0.012), e = P(x, -0.062 - 0.06 * l, -0.028);
      bar(to, a, m, FW, FT, hc);
      bar(to, m, e, FW * 0.95, FT * 0.95, glove !== undefined ? tipC : hc, false, true);
    }
    const t0 = P(0.036, -0.016, -0.01), t1 = P(0.054, -0.044, -0.022), t2 = P(0.05, -0.068, -0.034);
    bar(to, t0, t1, 0.022 * SZ, 0.021 * SZ, hc); bar(to, t1, t2, 0.019 * SZ, 0.019 * SZ, glove !== undefined ? tipC : hc, false, true);
  } else {
    // A fist closed round a channel along x: the back of the hand from the wrist to the
    // knuckles, the heel of the palm, each finger over the far side of the channel and back
    // under it towards the palm, the thumb across the front.
    const r = CH[shape] / SZ, w = 0.043 + r, R = r + 0.0095;
    const close = shape === Cup ? 2.35 : shape === Ball ? 2.6 : 3.25;
    const at = (x: number, th: number, rr = R): V3 => P(x, -w - rr * Math.sin(th), rr * Math.cos(th));
    // Bare dark skin: the knuckles' row a step lighter, so a fist reads against a dark handle.
    const lum = (((skin >> 16) & 255) * 0.3 + ((skin >> 8) & 255) * 0.59 + (skin & 255) * 0.11) / 255;
    const kn = glove === undefined && lum < 0.4 ? lighter(skin, 0.22) : hc;
    bar(to, P(0, 0, 0.006), at(0, 0.15, R - 0.004), 0.082 * SZ, 0.022 * SZ, hc);
    bar(to, P(0.004, -0.004, -0.008), P(0.004, -w + r * 0.55, -r - 0.004), 0.07 * SZ, 0.022 * SZ, hc);
    for (let f = 0; f < 4; f++) {
      const x = FX[f], l = f === 3 ? 0.85 : 1;
      if (shape === Finger && f === 1) {
        // The middle finger up out of the fist, a little long so it reads.
        bar(to, at(x, 0), P(x, -w - 0.1, R * 0.5), 0.024 * SZ, 0.024 * SZ, hc, false, true);
        continue;
      }
      // The index finger on a gun's grip lies along the trigger, hooked less.
      const end = Math.min(close, close * l + (f === 0 && shape === Grip ? -0.5 : 0));
      const mid = Math.min(1.5, end * 0.5);
      const c = P(x, -w, 0);
      bar(to, at(x, 0), at(x, mid), FW, FT, kn, true, false, c);
      if (glove !== undefined) {
        const cut = mid + (end - mid) * 0.5;
        bar(to, at(x, mid), at(x, cut), FW, FT, hc, false, false, c);
        bar(to, at(x, cut), at(x, end), FW * 0.95, FT * 0.95, tipC, false, true, c);
      } else bar(to, at(x, mid), at(x, end), FW * 0.95, FT * 0.95, hc, false, true, c);
    }
    // The thumb, from the heel over the channel's front end on the palm's side.
    const t0 = P(0.034, -0.014, -0.012), t1 = P(0.05, -w + 0.012, -R * 0.9), t2 = at(0.03, Math.PI * 0.85, R + 0.004);
    bar(to, t0, t1, 0.022 * SZ, 0.021 * SZ, hc); bar(to, t1, t2, 0.019 * SZ, 0.019 * SZ, glove !== undefined ? tipC : hc, false, true);
  }
  // A glove closes at the wrist with a cuff.
  if (glove !== undefined) bar(to, P(0, 0.008, 0.001), P(0, -0.012, 0.001), 0.086 * SZ, 0.05 * SZ, darker(glove, 0.72), true, true);
  return toScale(to);
}

// What a hand carries for a moment, in the hand's space at the palm's centre: a grenade, a
// pistol magazine, a shotshell, an SMG's curved magazine, a rifle's rounds, a short belt of
// rounds, a rocket. Shared by every survivor.
export const PROP_GRENADE = 0, PROP_MAG = 1, PROP_SHELL = 2, PROP_SMG = 3, PROP_ROUNDS = 4, PROP_BELT = 5, PROP_ROCKET = 6;
export function propGeos(): THREE.BufferGeometry[] {
  const OL = PAL.olive, BR = 0xb08a40, STEEL = 0x3a3d3e;
  const at = (shape: number, ps: Part[]) => { const g = merge(toScale(ps)); g.translate(0, -handReach(shape), 0); return g; };
  return [
    at(Ball, [part(sphere(0.028, 6, 4), OL, 0, 0, 0, 0, 0, 0, 1, 1.2, 1), part(new THREE.BoxGeometry(0.012, 0.05, 0.016), 0x6a6a60, 0.024, -0.006, 0)]),
    at(Grip, [part(new THREE.BoxGeometry(0.026, 0.1, 0.03), STEEL, 0, -0.035, 0), part(new THREE.BoxGeometry(0.03, 0.008, 0.034), 0x2a2824, 0, -0.088, 0)]),
    at(Grip, [part(new THREE.BoxGeometry(0.07, 0.022, 0.022), 0x8e3220, 0.012, 0, 0), part(new THREE.BoxGeometry(0.018, 0.024, 0.024), BR, -0.03, 0, 0)]),
    at(Grip, [part(new THREE.BoxGeometry(0.03, 0.15, 0.028), 0x2e302f, 0, -0.05, 0, 0, 0, 0.2)]),
    at(Grip, [part(new THREE.BoxGeometry(0.05, 0.012, 0.03), BR, 0.004, 0, 0)]),
    at(Grip, [part(new THREE.BoxGeometry(0.03, 0.12, 0.014), BR, 0, -0.06, 0), part(new THREE.BoxGeometry(0.034, 0.12, 0.006), STEEL, 0, -0.06, 0.01)]),
    at(Wide, [part(new THREE.CylinderGeometry(0.04, 0.04, 0.26, 8), OL, 0.05, 0, 0, 0, 0, Math.PI / 2), part(new THREE.ConeGeometry(0.04, 0.09, 8), 0x55553a, 0.225, 0, 0, 0, 0, -Math.PI / 2)]),
  ];
}

// A hand's state across frames: the way from its palm to its wrist and the axis it closes
// round (kept, so a pose that leaves them undecided does not flip them), the wrist's bend off
// square to that axis last set (radians, positive towards the thumb), and how far past the
// arm's reach its wrist was. A hand holding a weapon keeps its roll round the handle against the
// weapon from frame to frame (yw: the way to its wrist in the weapon's space; on: whether it held
// it), turning there at most turn radians a frame: a fist does not spin round what it grips, so
// a blade snapped round in a frame takes the hand with it and the arm follows.
export interface HandState { y: THREE.Vector3; a: THREE.Vector3; dev: number; reach: number; yw: THREE.Vector3; yw0: THREE.Vector3; y0: THREE.Vector3; a0: THREE.Vector3; on: boolean; on0: boolean; turn: number }
export const handState = (): HandState => ({ y: new THREE.Vector3(0, 1, 0), a: new THREE.Vector3(1, 0, 0), dev: 0, reach: 0, yw: new THREE.Vector3(0, 1, 0), yw0: new THREE.Vector3(0, 1, 0), y0: new THREE.Vector3(0, 1, 0), a0: new THREE.Vector3(1, 0, 0), on: false, on0: false, turn: 0.3 });
// Called once a frame before a hand is placed: what it held the frame before, and how far it
// may turn round the handle in this one.
export function handsFrame(st: HandState, dt: number): void {
  st.yw0.copy(st.yw); st.y0.copy(st.y); st.a0.copy(st.a); st.on0 = st.on; st.on = false;
  st.turn = Math.max(0.12, Math.min(1.2, dt * 14));
}

const E = new THREE.Vector3(), F = new THREE.Vector3(), W = new THREE.Vector3(), Z = new THREE.Vector3();
const YG = new THREE.Vector3(), YF = new THREE.Vector3(), AF = new THREE.Vector3(), AU = new THREE.Vector3();
const QW = new THREE.Quaternion(), QT = new THREE.Quaternion(), KEEP = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), QL = new THREE.Quaternion();
const ELBOW = new THREE.Vector3(0, -UPPER, 0);
// out: v less its part along unit n, made unit; fallback where nothing is left.
function across(out: THREE.Vector3, v: THREE.Vector3, n: THREE.Vector3, fallback: THREE.Vector3): THREE.Vector3 {
  out.copy(v).addScaledVector(n, -v.dot(n));
  const l = out.length();
  if (l > 1e-4) return out.multiplyScalar(1 / l);
  out.copy(fallback).addScaledVector(n, -fallback.dot(n));
  return out.lengthSq() > 1e-8 ? out.normalize() : out.set(n.y, n.z, n.x);
}

// The hand's frame, from the elbow at e: holding (g 1), the handle exactly along a and the
// wrist across it towards the elbow, the palm rolling round the handle to face it; free (g 0),
// the hand straight on with the forearm, turned round it towards a from where it was, so it
// never flips. Between, the two blended.
function frame(st: HandState, p: THREE.Vector3, a: THREE.Vector3, g: number, e: THREE.Vector3, wq: THREE.Quaternion | null): void {
  F.subVectors(e, p);
  YF.copy(F).normalize();
  if (g > 0) {
    // Where the forearm runs nearly along the handle, the wrist's way is kept from before.
    const n = F.length() * Math.sqrt(Math.max(0, 1 - YF.dot(a) ** 2));
    across(YG, F, a, st.y);
    if (n < 0.06) across(YG, Z.copy(YG).lerp(st.y, 1 - n / 0.06), a, st.y);
    // Held the frame before too: no further round the handle from where it was than turn.
    // Taking hold, from where it was in the torso.
    if (g >= 1) {
      if (wq && st.on0) Z.copy(st.yw0).applyQuaternion(wq); else Z.copy(st.y0);
      across(W, Z, a, YG);
      const c = Math.max(-1, Math.min(1, W.dot(YG))), ang = Math.acos(c);
      if (ang > st.turn) {
        Z.crossVectors(W, YG);
        QT.setFromAxisAngle(Z.dot(a) >= 0 ? a : Z.copy(a).negate(), st.turn);
        YG.copy(W).applyQuaternion(QT);
      }
    }
  }
  // The free hand carried round with the forearm from where it was, then turned towards a.
  QT.setFromUnitVectors(st.y, YF);
  AF.copy(st.a).applyQuaternion(QT);
  across(AU, a, YF, AF);
  across(AF, AF.lerp(AU, 0.25), YF, a);
  if (g >= 1) { st.y.copy(YG); st.a.copy(a); return; }
  if (g > 0) { st.y.copy(YF).lerp(YG, g).normalize(); across(st.a, AU.copy(AF).lerp(a, g), st.y, AF); }
  else { st.y.copy(YF); st.a.copy(AF); }
  // Not holding: the hand turns no faster than twice turn from the frame before, whatever the
  // arm does (a target that jumps, an axis turned end for end).
  cap(st.y, st.y0, st.turn * 2);
  cap(st.a, st.a0, st.turn * 2);
  across(st.a, st.a, st.y, AF);
}
// Turns unit v back towards v0 until it is at most max radians from it.
function cap(v: THREE.Vector3, v0: THREE.Vector3, max: number): void {
  const ang = v.angleTo(v0);
  if (ang <= max) return;
  Z.crossVectors(v0, v);
  if (Z.lengthSq() < 1e-8) Z.set(v0.y, v0.z, v0.x).cross(v0);
  QT.setFromAxisAngle(Z.normalize(), max);
  v.copy(v0).applyQuaternion(QT);
}

// Puts a hand's palm on p (the arm's space, the torso's), closed round axis a (g 1) or free
// (g 0), the arm reaching it by IK with its elbow towards pole: the wrist is set back from the
// palm, the arm reaches the wrist, and the hand is turned on it. Two passes, the second from
// the elbow the first found.
export function placeHand(upper: THREE.Object3D, lower: THREE.Object3D, hand: THREE.Object3D, st: HandState, p: THREE.Vector3, a: THREE.Vector3, g: number, shape: number, pole: THREE.Vector3, wq: THREE.Quaternion | null = null): void {
  const w = handReach(shape);
  if (g > 0.999) g = 1;
  for (let pass = 0; pass < 2; pass++) {
    E.copy(ELBOW).applyQuaternion(upper.quaternion).add(upper.position);
    // The first pass starts from the axis it was left at, so a free hand turns smoothly.
    if (pass === 0) { const keep = KEEP.copy(st.a); frame(st, p, a, g, E, wq); if (g < 1) st.a.copy(keep); }
    else frame(st, p, a, g, E, wq);
    W.copy(p).addScaledVector(st.y, w);
    // A hand not fully on something never reaches into the body: its wrist goes out to the side.
    if (g < 1) outOfBody(W, Math.min(1, 2 - 2 * g));
    ik2(upper, lower, UPPER, WRIST, W, bestPole(upper.position, W, st.a, pole, g > 0));
  }
  // The wrist's bend: the forearm's angle off square to the handle, positive towards the thumb.
  E.copy(ELBOW).applyQuaternion(upper.quaternion).add(upper.position);
  F.subVectors(E, W).normalize();
  st.dev = Math.asin(Math.max(-1, Math.min(1, F.dot(st.a))));
  st.reach = W.distanceTo(upper.position) - (UPPER + WRIST - 0.002);
  st.on = g >= 1 && wq !== null;
  if (st.on) st.yw.copy(st.y).applyQuaternion(QW.copy(wq!).invert());
  // The hand's turn in the arm's space, then in the forearm's.
  Z.crossVectors(st.a, st.y);
  M.makeBasis(st.a, st.y, Z);
  Q.setFromRotationMatrix(M);
  QL.copy(upper.quaternion).multiply(lower.quaternion).invert();
  hand.quaternion.copy(QL.multiply(Q));
}

// The wrist bends towards the little finger as far as about 45 degrees, towards the thumb about
// 20 (radians). A hand's dev is positive towards the thumb: the forearm leaning towards it.
export const ULNAR = 0.8, RADIAL = 0.35;
// The torso's volume in its own space (the torso's units, origin at the waist), grown by an
// arm's radius: an upright elliptic cylinder, ax deep and az wide, from y0 to y1. An elbow or
// forearm inside it is inside the body.
export const BODY = { ax: 0.15 * K, az: 0.2 * K, y0: -0.22 * K, y1: 0.42 * K };
// How deep a point is inside the body's volume, in its units (0 outside).
export function inBody(p: THREE.Vector3): number {
  const e = Math.hypot(p.x / BODY.ax, p.z / BODY.az);
  return Math.max(0, Math.min((1 - e) * BODY.ax, p.y - BODY.y0, BODY.y1 - p.y));
}
// How far forward a palm at p must go so that the hand and the forearm behind it are clear of
// the body: room of m all round it (the torso's units).
export function clearAhead(p: THREE.Vector3, m: number): number {
  if (p.y <= BODY.y0 - m || p.y >= BODY.y1 + m) return 0;
  const ax = BODY.ax + m, az = BODY.az + m, z = p.z / az;
  if (Math.abs(z) >= 1) return 0;
  return Math.max(0, ax * Math.sqrt(1 - z * z) - p.x);
}
// The same for a hand reached from the shoulder at s: an arm nearly straight across the body
// cannot bend round it, so the line from the shoulder must clear it too, less how far the elbow
// can stand off that line.
export function clearReach(p: THREE.Vector3, s: THREE.Vector3, m: number): number {
  const len = Math.min(p.distanceTo(s), UPPER + WRIST);
  const cosA = Math.min(1, Math.max(-1, (UPPER * UPPER + len * len - WRIST * WRIST) / (2 * UPPER * len)));
  const off = UPPER * Math.sqrt(1 - cosA * cosA);
  let push = clearAhead(p, m);
  for (const f of [0.5, 0.7, 0.85]) {
    PB.copy(s).lerp(p, f);
    push = Math.max(push, (clearAhead(PB, m) - off) / f);
  }
  return push;
}
// Moves p out to the body's side, by the shortest way round, where it is inside it.
// u of the way.
function outOfBody(p: THREE.Vector3, u: number): void {
  const e = Math.max(1e-4, Math.hypot(p.x / BODY.ax, p.z / BODY.az));
  if (p.y <= BODY.y0 || p.y >= BODY.y1 || e >= 1.15) return;
  if (e <= 1e-4) p.z = 1e-4;
  const k = 1 + (1.15 / e - 1) * u;
  p.x *= k; p.z *= k;
}
const PB = new THREE.Vector3(), PO = new THREE.Vector3(), PD = new THREE.Vector3(), PN = new THREE.Vector3(), PE = new THREE.Vector3(), QP = new THREE.Quaternion();
// The elbow's pole for an arm from the shoulder at s to the wrist at w with the hand closed round
// axis a: the given pole turned round the reach by up to 105 degrees. First the elbow and the
// forearm stay out of the body; then the elbow hangs as low as it can; then the wrist bends no
// further sideways than it can.
function bestPole(s: THREE.Vector3, w: THREE.Vector3, a: THREE.Vector3, pole: THREE.Vector3, held: boolean): THREE.Vector3 {
  PD.subVectors(w, s);
  const len = Math.min(Math.max(PD.length(), 0.02), UPPER + WRIST - 0.002);
  PD.normalize();
  const cosA = Math.min(1, Math.max(-1, (UPPER * UPPER + len * len - WRIST * WRIST) / (2 * UPPER * len))), sinA = Math.sqrt(1 - cosA * cosA);
  // The lowest the elbow can be on its circle: an elbow hangs unless something lifts it.
  const r = UPPER * sinA, low = s.y + PD.y * UPPER * cosA - r * Math.sqrt(Math.max(0, 1 - PD.y * PD.y));
  let best = 1e9, bestPhi = 0;
  for (let i = -10; i <= 10; i++) {
    const phi = i * 0.175;
    QP.setFromAxisAngle(PD, phi);
    PN.copy(pole).applyQuaternion(QP).addScaledVector(PD, -pole.dot(PD));
    if (PN.lengthSq() < 1e-8) continue;
    PN.normalize();
    PE.copy(s).addScaledVector(PD, UPPER * cosA).addScaledVector(PN, UPPER * sinA);
    // The elbow and the forearm kept out of the body, before anything else.
    let body = 0;
    for (let k = 0; k < 3; k++) body = Math.max(body, inBody(PB.copy(PE).lerp(w, k * 0.35)));
    const lift = r > 1e-4 ? (PE.y - low) / r : 0;
    PE.sub(w).normalize();
    const dev = Math.asin(Math.max(-1, Math.min(1, PE.dot(a))));
    const cost = 40 * body + 0.5 * lift + (held ? 1 : 0) * (Math.max(0, dev - RADIAL) + Math.max(0, -dev - ULNAR) + 0.01 * Math.abs(dev)) + 0.01 * Math.abs(phi);
    if (cost < best) { best = cost; bestPhi = phi; }
  }
  return PO.copy(pole).applyQuaternion(QP.setFromAxisAngle(PD, bestPhi));
}

// Where the palm's centre and the handle's axis are, in the arm's space, for a hand placed by
// placeHand (for the test, and for anything held in the hand).
export function palmOf(upper: THREE.Object3D, lower: THREE.Object3D, hand: THREE.Object3D, shape: number, out: THREE.Vector3, axis?: THREE.Vector3): THREE.Vector3 {
  upper.updateMatrix(); lower.updateMatrix(); hand.updateMatrix();
  M.copy(upper.matrix).multiply(lower.matrix).multiply(hand.matrix);
  out.set(0, -handReach(shape), 0).applyMatrix4(M);
  if (axis) axis.set(1, 0, 0).transformDirection(M);
  return out;
}
