import * as THREE from 'three/webgpu';
import { blend } from './palette';
import { box, cyl, part, type Part, sphere } from './util';

// The green AWM: the sniper tower's rifle, and a hero's Rifle once it has evolved into
// Anti-Materiel (internal/game/gunevo.go). Built facing +x with the bore at y = 0 and the action's middle at x = 0;
// the muzzle is AWM_MUZZLE along it and the laser sight's lens at AWM_LENS.
export const AWM_MUZZLE = 1.3;
export const AWM_LENS: [number, number, number] = [0.6, 0.06, -0.1];

// The AWM in a survivor's hands: drawn at this scale, and moved so its pistol grip is where
// the hand holds a gun (the grip in its hold) and the muzzle AWM_HELD_MUZZLE out in front of it.
export const AWM_HELD = { scale: 0.5, x: 0.1, y: 0.035 };
export const AWM_HELD_MUZZLE = AWM_MUZZLE * AWM_HELD.scale + AWM_HELD.x;

// What the guns' details are drawn with (heroGuns.ts too): a face with no thickness lying on a
// surface, for a port, a vent, a slot, a screw head, a worn edge, a streak in the wood or a
// checkered panel. face: 0 looks +z (the gun's left), 1 -z (its right), 2 up, 3 down, 4 forward
// (+x), 5 back; turned rz about z after, to lie on a sloped part.
const FACE = [
  (g: THREE.BufferGeometry) => g,
  (g: THREE.BufferGeometry) => g.rotateY(Math.PI),
  (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2),
  (g: THREE.BufferGeometry) => g.rotateX(Math.PI / 2),
  (g: THREE.BufferGeometry) => g.rotateY(Math.PI / 2),
  (g: THREE.BufferGeometry) => g.rotateY(-Math.PI / 2),
];
export function flat(w: number, h: number, col: number, x: number, y: number, z: number, face = 0, rz = 0): Part {
  const g = FACE[face](new THREE.PlaneGeometry(w, h));
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return { geo: g, color: col };
}
// A round face of radius r: a bore, a lens, a drum's end.
export function disc(r: number, col: number, x: number, y: number, z: number, face = 4, seg = 8): Part {
  const g = FACE[face](new THREE.CircleGeometry(r, seg));
  g.translate(x, y, z);
  return { geo: g, color: col };
}
// The same face on both sides of a part hz half wide: on the left at +hz, on the right at -hz.
export function pair(to: Part[], w: number, h: number, col: number, x: number, y: number, hz: number, rz = 0): void {
  to.push(flat(w, h, col, x, y, hz, 0, rz), flat(w, h, col, x, y, -hz, 1, rz));
}
// A round rod along x from x0 to x1 at (y, z); ends: which of its ends are capped.
export function rodX(r0: number, r1: number, x0: number, x1: number, col: number, y = 0, z = 0, seg = 8, ends: 'both' | 'top' | 'bottom' | 'none' = 'both'): Part {
  return part(cyl(r1, r0, x1 - x0, seg, ends), col, (x0 + x1) / 2, y, z, 0, 0, -Math.PI / 2);
}

// A huge bolt-action rifle, far bigger than life so it reads from the camera: a long, heavy
// fluted barrel with a big slotted muzzle brake, an olive chassis with a thumbhole stock, cheek
// riser and recoil pad, a box magazine, the bolt on the right, a big scope on rings, a bipod
// folded under the fore-end and a laser sight clamped to its right side. No markings.
//
// held: the copy a survivor carries. At its size, seen from above, the black action, barrel and
// scope along its top are most of what shows and it reads as a black gun, so in hand those are
// a dark olive and the chassis a shade lighter: the same green rifle at a glance. The tower's is
// drawn with held false, in its own colours.
export function awmParts(held = false): Part[] {
  const L = AWM_LENS;
  const OD = held ? 0x5e6941 : 0x4f5a36, ODK = held ? 0x485232 : 0x3e4729, BLK = held ? 0x2c3220 : 0x1e1f1e;
  const MID = held ? 0x3c4030 : 0x2e302e, PAD = 0x141414, INK = 0x121210;
  const BARREL = held ? 0x3a4230 : 0x262826, FLUTE = held ? 0x58604a : 0x4a4c4a, GLASS = held ? 0x343c26 : 0x1a1b1a;
  // Worn: the chassis's edges rubbed paler than its flats, the action's edges to bare steel.
  const ODW = blend(OD, 0xb0a878, 0.3), BLKW = blend(BLK, 0x8a8c84, 0.35), LENS = 0x3a6a7a;
  const X = Math.PI / 2;
  const p: Part[] = [
    // Action, chassis and fore-end.
    part(box(0.52, 0.12, 0.12), BLK, 0.02, 0, 0),
    part(box(0.56, 0.06, 0.13), OD, 0.04, -0.08, 0),
    part(box(0.42, 0.12, 0.13), OD, 0.5, -0.04, 0),
    part(box(0.12, 0.14, 0.08), BLK, 0.08, -0.17, 0),
    part(box(0.13, 0.02, 0.09), MID, 0.08, -0.25, 0),
    part(box(0.1, 0.03, 0.04), BLK, -0.12, -0.14, 0),
    part(box(0.014, 0.045, 0.016), MID, -0.09, -0.115, 0, 0, 0, 0.3),
    // The rail along the action's top, for the scope's rings.
    part(box(0.5, 0.02, 0.07), MID, 0.02, 0.07, 0),
    // The thumbhole stock: the grip, the comb, the cheek piece raised on two posts with a pad
    // on its left, the lower bar sloping to the toe, the butt with a spacer and a ribbed pad.
    part(box(0.08, 0.18, 0.1), OD, -0.2, -0.15, 0, 0, 0, 0.35),
    part(box(0.42, 0.07, 0.11), OD, -0.47, 0.02, 0),
    part(box(0.26, 0.05, 0.11), ODK, -0.5, 0.098, 0),
    part(box(0.02, 0.03, 0.03), MID, -0.42, 0.062, 0), part(box(0.02, 0.03, 0.03), MID, -0.58, 0.062, 0),
    part(box(0.2, 0.07, 0.016), ODK, -0.5, 0.02, 0.062),
    part(box(0.34, 0.07, 0.11), OD, -0.49, -0.21, 0, 0, 0, 0.06),
    part(box(0.12, 0.33, 0.12), OD, -0.7, -0.075, 0),
    part(box(0.012, 0.34, 0.124), BLKW, -0.766, -0.075, 0),
    part(box(0.05, 0.35, 0.13), PAD, -0.797, -0.075, 0),
    part(cyl(0.015, 0.015, 0.12, 4), BLK, -0.66, -0.29, 0),
    // The riser's two clamp knobs on the left, a sling cup each side of the butt.
    part(cyl(0.018, 0.018, 0.02, 6), MID, -0.42, 0.098, 0.06, X, 0, 0),
    part(cyl(0.018, 0.018, 0.02, 6), MID, -0.58, 0.098, 0.06, X, 0, 0),
    // The bolt, its handle out to the right, and its shroud behind the action.
    part(cyl(0.022, 0.022, 0.14, 5), MID, -0.14, 0.03, -0.11, X, 0, 0),
    part(sphere(0.035, 6, 4), BLK, -0.14, 0.03, -0.19),
    rodX(0.045, 0.04, -0.3, -0.24, MID, 0.01, 0, 8),
    // The barrel, heavy and fluted, and the brake with its ports.
    part(cyl(0.04, 0.046, 0.82, 10), BARREL, 0.67, 0, 0, 0, 0, X),
    part(box(0.6, 0.012, 0.02), FLUTE, 0.72, 0.042, 0),
    part(box(0.6, 0.02, 0.012), FLUTE, 0.72, 0, 0.042), part(box(0.6, 0.02, 0.012), FLUTE, 0.72, 0, -0.042),
    part(box(0.22, 0.12, 0.12), MID, 1.18, 0, 0),
    part(box(0.045, 0.08, 0.126), PAD, 1.12, 0, 0), part(box(0.045, 0.08, 0.126), PAD, 1.21, 0, 0),
    part(box(0.03, 0.1, 0.1), BLK, AWM_MUZZLE - 0.015, 0, 0),
    disc(0.022, INK, AWM_MUZZLE + 0.002, 0, 0, 4, 8),
    // The scope: tube, objective bell and its lens, eyepiece with its glass, turrets and rings.
    part(cyl(0.045, 0.045, 0.5, 10), GLASS, 0, 0.17, 0, 0, 0, X),
    part(cyl(0.05, 0.072, 0.14, 10), GLASS, 0.31, 0.17, 0, 0, 0, X),
    disc(0.062, LENS, 0.382, 0.17, 0, 4, 10),
    part(cyl(0.056, 0.045, 0.1, 10), GLASS, -0.29, 0.17, 0, 0, 0, X),
    rodX(0.058, 0.058, -0.345, -0.33, PAD, 0.17, 0, 10),
    disc(0.04, blend(LENS, 0x000000, 0.4), -0.347, 0.17, 0, 5, 8),
    part(box(0.09, 0.07, 0.1), BLK, 0.02, 0.17, 0),
    part(cyl(0.03, 0.03, 0.07, 6), MID, 0.02, 0.23, 0),
    part(cyl(0.032, 0.032, 0.02, 6), BLKW, 0.02, 0.255, 0),
    part(cyl(0.03, 0.03, 0.07, 6), MID, 0.02, 0.17, -0.07, X, 0, 0),
    part(cyl(0.032, 0.032, 0.02, 6), BLKW, 0.02, 0.17, -0.095, X, 0, 0),
    part(cyl(0.022, 0.022, 0.05, 6), MID, 0.02, 0.17, 0.065, X, 0, 0),
    part(box(0.05, 0.08, 0.07), BLK, -0.1, 0.09, 0), part(box(0.05, 0.08, 0.07), BLK, 0.12, 0.09, 0),
    rodX(0.053, 0.053, -0.125, -0.075, BLK, 0.17, 0, 10, 'none'), rodX(0.053, 0.053, 0.095, 0.145, BLK, 0.17, 0, 10, 'none'),
    // The bipod, folded forward under the fore-end, its feet at the front.
    part(box(0.34, 0.02, 0.02), BLK, 0.6, -0.12, 0.04), part(box(0.34, 0.02, 0.02), BLK, 0.6, -0.12, -0.04),
    part(box(0.05, 0.04, 0.12), MID, 0.78, -0.11, 0),
    part(box(0.04, 0.03, 0.03), PAD, 0.43, -0.12, 0.04), part(box(0.04, 0.03, 0.03), PAD, 0.43, -0.12, -0.04),
    // The laser sight on its clamp, its lens at AWM_LENS.
    part(box(0.06, 0.03, 0.04), MID, L[0] - 0.06, L[1], L[2] + 0.03),
    part(box(0.12, 0.05, 0.05), MID, L[0] - 0.06, L[1], L[2]),
    part(box(0.01, 0.03, 0.03), 0xff3020, L[0], L[1], L[2]),
  ];
  // The fore-end's vents, through it both sides.
  for (const x of [0.36, 0.44, 0.52, 0.6]) pair(p, 0.05, 0.034, INK, x, -0.035, 0.0655);
  // The rail's slots, the magazine's ribs and the action's port on the right.
  for (let i = 0; i < 9; i++) p.push(flat(0.014, 0.07, INK, -0.2 + i * 0.05, 0.0805, 0, 2));
  pair(p, 0.1, 0.012, BLKW, 0.08, -0.13, 0.0405);
  p.push(flat(0.18, 0.05, INK, 0.1, 0.02, -0.0605, 1), flat(0.12, 0.034, MID, 0.09, 0.02, -0.0615, 1));
  // Worn edges: the chassis's top edges, the fore-end's, the butt's and the action's corners.
  for (const s of [1, -1]) {
    p.push(flat(0.56, 0.008, ODW, 0.04, -0.0545, s * 0.0655, s > 0 ? 0 : 1));
    p.push(flat(0.42, 0.008, ODW, 0.5, 0.016, s * 0.0655, s > 0 ? 0 : 1));
    p.push(flat(0.008, 0.29, ODW, -0.645, -0.08, s * 0.0605, s > 0 ? 0 : 1));
    p.push(flat(0.5, 0.008, BLKW, 0.02, 0.056, s * 0.0605, s > 0 ? 0 : 1));
    p.push(flat(0.4, 0.008, ODW, -0.47, 0.0545, s * 0.0555, s > 0 ? 0 : 1));
  }
  // The butt pad's ribs on its sides; the cheek pad's seam; the stock's grime.
  for (const y of [-0.19, -0.115, -0.04, 0.035]) pair(p, 0.05, 0.01, INK, -0.797, y, 0.0655);
  p.push(flat(0.18, 0.006, BLK, -0.5, 0.02, 0.0705, 0));
  const DIRT = blend(OD, 0x4a3c28, 0.45);
  for (const s of [1, -1]) {
    p.push(flat(0.2, 0.03, DIRT, -0.68, -0.21, s * 0.0605, s > 0 ? 0 : 1));
    p.push(flat(0.14, 0.03, DIRT, 0.04, -0.095, s * 0.0655 + s * 0.0002, s > 0 ? 0 : 1));
    p.push(flat(0.1, 0.04, DIRT, 0.62, -0.075, s * 0.0655 + s * 0.0002, s > 0 ? 0 : 1));
  }
  // The rings' screws, on the left.
  for (const x of [-0.1, 0.12]) p.push(flat(0.014, 0.014, BLKW, x, 0.1, 0.0355, 0));
  return p;
}
