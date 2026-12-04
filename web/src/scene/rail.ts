import * as THREE from 'three/webgpu';
import type { Welcome } from '../protocol';
import { blend, darker, lighter, PAL } from './palette';
import { dressLine, LOOKS, POLE_ARM, POLE_TOP, type RailLine, type RailPlan } from './railplan';
import { box, concat, cone, cyl, merge, octa, part, type Part } from './util';

// The railway out in the wilds: a line of track across the map, far from the base, and on it
// a derailed freight train, a shunter nose down in the ballast and its wagons strung out
// behind it, each searched one by one like a row of crates.
//
// Sizes. The sim (internal/game, wreck.go wreckHalf's convention, half length x half width in
// tiles) makes a wagon (site kind 27) solid as 1.6 x 0.5 and the locomotive (28) as
// 1.75 x 0.55; see railplan.ts. Both are vehicles, built in metres and drawn at loot.ts's VEH
// (0.55 units a metre) like the wrecks: a wagon 5.6 m long over its body and 1.8 m wide, a
// short two-axle goods wagon that fills its box (the buffers a little proud of the ends), about
// as long as the school bus; the shunter 6.4 m over its buffers. The track is built at the same
// 0.55, so the wheels sit on its rails: rails 1 m apart, sleepers 1.7 m long, three to a tile.
// The loose dressing along the line (RAIL_KINDS) is at a survivor's scale like wasteland.ts's,
// but for what has to match the track (the pile of sleepers, a spare wheelset).
//
// Each wagon look is one model a state, closed and searched (loot.ts PROPS), so a wagon costs
// what a wreck does; which look a wagon takes is a hash of where it stands (railplan.ts
// wagonLook). Models face +x and stand on y = 0.

const VEH = 0.55, MAN = 0.85;
// Track sizes, metres at VEH.
const GAUGE = 0.5, RAIL_W = 0.08, RAIL_H = 0.13, SLEEPER_L = 1.7, SLEEPER_W = 0.24, SLEEPER_H = 0.12;
const BED_TOP = 1.1, BED_FOOT = 1.75, BED_H = 0.15;
// Sleepers a tile, so a straight tile's ends fall between two sleepers and tiles join cleanly.
const PER_TILE = 3;

// Freight paint, faded: oxide red, a dull green, grey; rust through all of it.
const OXIDE = 0x6a3424, GREEN = 0x405446, GREY = 0x686860;
const DUST = 0xa89a74, RUST = PAL.rust, RUST_DARK = 0x58301a, RUST_LIT = 0x8e5a32;
const FRAME = 0x2a2620, FRAME_LIT = 0x3c372e, WHEEL = 0x3a2c22, TREAD = 0x6a5440, INSIDE = 0x17140f;
const WOOD = 0x6e604a, WOOD_GREY = 0x7a7262, WOOD_DARK = 0x4e4232, PLANK = 0x5e5444;
const TARP = 0x6e6342, TARP_DARK = 0x4e4630, TARP_LIT = 0x82764e, ROPE = 0xb0a070;
const COAL = 0x221f1b, COAL_LIT = 0x3a3630, CARD = 0x8f7448, CARD_DARK = 0x6e5636, BURLAP = 0x8c7c56, BURLAP_DARK = 0x6c5e40;
const SOOT = 0x1e1b16, CHAR = 0x17140f, ASH = 0x77725e, BLISTER = 0x4e3626;
const BALLAST = 0x5a554a, BALLAST_LIT = 0x67614f, BALLAST_DARK = 0x4a4536, BALLAST_EDGE = 0x524a34, OILY = 0x3a362d, DIRT = PAL.dirt;
const SLEEPER = 0x4a3c2c, SLEEPER_OLD = 0x5e5446, SLEEPER_DARK = 0x382e22;
const RAIL_SIDE = 0x4a3020, RAIL_TOP = 0x7c6a54;
const PALE = 0xb0a888, STRIPE_Y = blend(PAL.hardHat, 0x5a5648, 0.4), STRIPE_K = 0x22201a;
const STEEL = PAL.steel, STEEL_DARK = PAL.steelDark, STEEL_LIT = PAL.steelLit;
const WEED = 0x5b5f3e, STRAW = 0x8c7c4e;

function hash(a: number, b: number, c = 0): number {
  let h = Math.imul(Math.floor(a) * 374761393 + Math.floor(b) * 668265263 + Math.floor(c) * 1442695041, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const bx = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Part => part(box(w, h, d), c, x, y, z, rx, ry, rz);
// A flat plate lying on a face: a patch of paint, a stain (two triangles).
function plate(w: number, h: number, c: number, x: number, y: number, z: number, rx: number, ry: number, rz = 0): Part {
  return part(new THREE.PlaneGeometry(w, h), c, x, y, z, rx, ry, rz);
}
// On a wagon's side (facing +z or -z), a hair proud of it.
const onSide = (w: number, h: number, c: number, x: number, y: number, z: number) => plate(w, h, c, x, y, z + Math.sign(z) * 0.006, 0, z > 0 ? 0 : Math.PI);
// A wheel: a disc facing z.
const wheel = (r: number, t: number, c: number, x: number, y: number, z: number, seg = 10) => part(cyl(r, r, t, seg), c, x, y, z, Math.PI / 2, 0, 0);
// A lump on the ground: ballast, dirt, coal.
const lump = (r: number, c: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0): Part => part(octa(r), c, x, y, z, 0, ry, 0, sx, sy, sz);

// A flat slab from a to b, w wide and t thick, its width kept level: a plank, a rail, a rope.
function slab(a: THREE.Vector3, b: THREE.Vector3, w: number, t: number, c: number, roll = 0): Part {
  const x = b.clone().sub(a), len = x.length();
  x.normalize();
  const up = Math.abs(x.y) > 0.98 ? v3(1, 0, 0) : v3(0, 1, 0);
  const z = x.clone().cross(up).normalize(), y = z.clone().cross(x);
  const m = new THREE.Matrix4().makeBasis(x, y, z).multiply(new THREE.Matrix4().makeRotationX(roll));
  const g = box(len, t, w).applyMatrix4(m);
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return { geo: g, color: c };
}
// A round rod from a to b.
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, c: number, seg = 5, open = false): Part {
  const d = b.clone().sub(a), len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, open);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return { geo: g, color: c };
}
function place(parts: Part[], m: THREE.Matrix4): Part[] {
  for (const p of parts) p.geo.applyMatrix4(m);
  return parts;
}
const turn = (x: number, y: number, z: number, rx: number, ry: number, rz: number) => new THREE.Matrix4().compose(v3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), v3(1, 1, 1));

// --- Wagons ----------------------------------------------------------------------------

const L = 5.6, W = 1.8, AXLE = 1.55, WHEEL_R = 0.42, DECK = 1.25;
// The wheels' feet sit a little into the ballast or the dirt: these wagons are off the rails.
const SINK = 0.1, AXLE_Y = SINK + WHEEL_R;

// The underframe every wagon shares: two wheelsets in their axleboxes under leaf springs, the
// solebars and the buffer beams, two buffers and a hook a end, the brake lever, steps.
function underframe(beam: number): Part[] {
  const p: Part[] = [];
  for (const s of [-1, 1]) {
    p.push(bx(L, 0.3, 0.12, FRAME, 0, 1.08, s * 0.82)); // solebars
    p.push(bx(0.16, 0.34, W, beam, s * L / 2, 1.08, 0)); // buffer beams
    for (const z of [-0.62, 0.62]) {
      p.push(bx(0.3, 0.12, 0.12, FRAME_LIT, s * (L / 2 + 0.15), 1.08, z));
      p.push(part(cyl(0.16, 0.16, 0.06, 7), STEEL_LIT, s * (L / 2 + 0.31), 1.08, z, 0, 0, Math.PI / 2));
    }
    p.push(bx(0.24, 0.08, 0.08, STEEL_DARK, s * (L / 2 + 0.14), 1.0, 0), bx(0.08, 0.16, 0.06, STEEL_DARK, s * (L / 2 + 0.28), 0.94, 0));
    for (const x of [-AXLE, AXLE]) {
      p.push(wheel(WHEEL_R, 0.1, WHEEL, x, AXLE_Y, s * GAUGE));
      p.push(wheel(WHEEL_R * 0.55, 0.12, TREAD, x, AXLE_Y, s * (GAUGE + 0.01), 7));
      p.push(bx(0.26, 0.3, 0.16, FRAME_LIT, x, AXLE_Y + 0.02, s * 0.86)); // axlebox
      p.push(bx(0.5, 0.5, 0.05, FRAME, x, AXLE_Y + 0.22, s * 0.8)); // W-iron
      p.push(bx(1.05, 0.06, 0.12, STEEL_DARK, x, AXLE_Y + 0.28, s * 0.88), bx(0.66, 0.06, 0.12, STEEL_DARK, x, AXLE_Y + 0.34, s * 0.88)); // springs
    }
    p.push(bx(0.07, 0.36, 0.07, FRAME, s * (L / 2 - 0.25), 0.78, 0.9), bx(0.3, 0.04, 0.12, FRAME, s * (L / 2 - 0.25), 0.62, 0.92)); // steps
  }
  p.push(slab(v3(-0.5, 0.78, 0.95), v3(0.7, 1.02, 0.95), 0.05, 0.05, STEEL_DARK), bx(0.12, 0.06, 0.06, PALE, 0.72, 1.03, 0.96)); // brake lever, its pale tip
  return p;
}

// Dirt and ballast shoved up round the wheels where it came off and stopped.
function heaped(seed: number, lean = 0): Part[] {
  const p: Part[] = [];
  for (const x of [-AXLE, AXLE]) for (const s of [-1, 1]) {
    const h = hash(seed, x * 10, s);
    p.push(lump(0.5, h < 0.5 ? BALLAST : DIRT, x + (h - 0.5) * 0.4, 0.02 - lean * s * 0.3, s * (GAUGE + 0.05), 1.1, 0.35, 0.7, h * 3));
  }
  return p;
}

// Faded paint on a side: a pale patch where the data panel was, a row of ghost marks where the
// company's name was (no letters), rust run down from the roof.
function weathering(top: number, seed: number): Part[] {
  const p: Part[] = [];
  for (const z of [-W / 2 - 0.035, W / 2 + 0.035]) {
    p.push(onSide(0.55, 0.3, PALE, -L / 2 + 0.55, DECK + 0.35, z), onSide(0.45, 0.04, darker(PALE, 0.7), -L / 2 + 0.55, DECK + 0.38, z));
    for (let k = 0; k < 6; k++) {
      const h = hash(seed, k, z * 10);
      if (h < 0.25) continue;
      p.push(onSide(0.14 + h * 0.12, 0.2, blend(PALE, 0x6a5a48, 0.35 + h * 0.3), 0.6 + k * 0.26, top - 0.45, z));
    }
    for (let k = 0; k < 5; k++) {
      const h = hash(seed, k + 9, z * 10), x = -L / 2 + 0.4 + h * (L - 0.8);
      p.push(onSide(0.08 + h * 0.06, 0.5 + h * 0.5, h < 0.5 ? RUST : RUST_DARK, x, top - 0.25 - h * 0.25, z));
    }
  }
  return p;
}

// A boxcar: a planked steel box on the frame, ribbed outside, its roof a low arch with a
// walkway, a sliding door either side on its rails. Closed, the door stands ajar on the dark;
// searched, it is run right back and what was inside is out on the ground below it.
function boxcar(paint: number, open: boolean, seed: number): Part[] {
  const top = 2.85, H = top - DECK, fade = blend(paint, DUST, 0.28), shade = darker(paint, 0.8);
  const p: Part[] = [...underframe(darker(paint, 0.85))];
  p.push(bx(L, H, W, paint, 0, DECK + H / 2, 0));
  // Ribs down the sides, two diagonals each side of the door, a rail along the foot.
  for (const s of [-1, 1]) {
    for (const x of [-2.75, -2.05, -1.35, 1.35, 2.05, 2.75]) p.push(bx(0.07, H, 0.05, shade, x, DECK + H / 2, s * (W / 2 + 0.025)));
    p.push(slab(v3(-2.05, DECK + 0.05, s * (W / 2 + 0.03)), v3(-1.35, top - 0.05, s * (W / 2 + 0.03)), 0.04, 0.06, shade));
    p.push(slab(v3(2.05, DECK + 0.05, s * (W / 2 + 0.03)), v3(1.35, top - 0.05, s * (W / 2 + 0.03)), 0.04, 0.06, shade));
    p.push(bx(L, 0.08, 0.06, darker(paint, 0.7), 0, DECK + 0.04, s * (W / 2 + 0.03)));
  }
  // The roof: a flattened arch of three panels over the ends, the walkway down it, rust in
  // patches where the paint is gone.
  const roof = blend(fade, GREY, 0.3);
  p.push(bx(L + 0.12, 0.07, 1.0, roof, 0, top + 0.2, 0));
  for (const s of [-1, 1]) p.push(bx(L + 0.12, 0.07, 0.52, darker(roof, 0.92), 0, top + 0.1, s * 0.7, s * 0.36, 0, 0));
  for (const s of [-1, 1]) p.push(bx(0.07, 0.22, 1.5, paint, s * (L / 2 - 0.03), top + 0.08, 0));
  p.push(bx(L, 0.04, 0.32, WOOD_GREY, 0, top + 0.25, 0));
  for (let k = 0; k < 5; k++) {
    const h = hash(seed, k, 3);
    p.push(plate(0.3 + h * 0.6, 0.2 + h * 0.3, h < 0.5 ? RUST : RUST_DARK, -2.4 + k * 1.15 + h * 0.3, top + 0.245, (h - 0.5) * 0.6, -Math.PI / 2, 0, h));
  }
  // A ladder up one corner.
  for (const z of [0.55, 0.25]) p.push(bx(0.04, H + 0.1, 0.04, STEEL_DARK, L / 2 + 0.05, DECK + H / 2, z));
  for (let y = DECK + 0.25; y < top; y += 0.3) p.push(bx(0.04, 0.03, 0.34, STEEL_DARK, L / 2 + 0.05, y, 0.4));
  // The doors: on their rails, ajar or run back; the dark of the inside behind.
  const DW = 1.7, slide = open ? 1.62 : 0.42;
  for (const s of [-1, 1]) {
    const z = s * (W / 2 + 0.06);
    p.push(bx(DW * 2 + 0.2, 0.06, 0.06, STEEL_DARK, 0.75, top - 0.08, z), bx(DW * 2 + 0.2, 0.05, 0.08, STEEL_DARK, 0.75, DECK + 0.08, z));
    const gap = slide;
    p.push(bx(gap, H - 0.18, 0.02, INSIDE, -DW / 2 + gap / 2, DECK + H / 2, s * (W / 2 + 0.012)));
    const dx = slide;
    p.push(bx(DW, H - 0.1, 0.06, fade, dx, DECK + H / 2 - 0.02, z + s * 0.03));
    for (const x of [-0.6, 0, 0.6]) p.push(bx(0.06, H - 0.1, 0.03, paint, dx + x, DECK + H / 2 - 0.02, z + s * 0.07));
    p.push(bx(0.06, 0.24, 0.04, STEEL_LIT, dx - DW / 2 + 0.1, DECK + H / 2, z + s * 0.08)); // its handle
    if (open) {
      p.push(bx(DW - 0.1, 0.04, 0.7, PLANK, -DW / 2 + gap / 2, DECK + 0.05, s * 0.55)); // the floor inside, in the light
      p.push(bx(0.5, 0.4, 0.5, CARD_DARK, -0.4, DECK + 0.25, s * 0.35, 0, 0.3, 0)); // a carton left at the back
    }
  }
  p.push(...weathering(top, seed));
  if (open) {
    // Thrown down from the door and dragged clear of it: cartons, a crate split open, a
    // pallet, packing straw, out past the wagon's shadow.
    const g = (x: number, z: number, w: number, h: number, d: number, c: number, ry: number, rz = 0) => bx(w, h, d, c, x, h / 2, z, 0, ry, rz);
    p.push(
      g(-0.6, 1.7, 0.55, 0.42, 0.45, CARD, 0.4), g(-0.05, 1.55, 0.5, 0.36, 0.5, CARD_DARK, -0.2, 0.15), g(0.6, 2.2, 0.45, 0.4, 0.4, CARD, 1.1),
      bx(0.5, 0.36, 0.45, CARD, -0.5, 0.62, 1.68, 0.1, 0.9, 0.3), g(1.5, 2.0, 0.5, 0.3, 0.45, CARD, -0.7),
      g(-1.4, 2.1, 0.8, 0.12, 0.9, WOOD, 0.2), // a pallet
      g(0.9, 1.45, 0.7, 0.5, 0.6, WOOD, -0.3), bx(0.66, 0.04, 0.56, STRAW, 0.9, 0.51, 1.45, 0, -0.3, 0), bx(0.7, 0.04, 0.2, WOOD_DARK, 1.6, 0.03, 2.6, 0, 0.6, 0), // a crate, its lid off
      plate(1.4, 0.9, STRAW, 0.3, 0.02, 2.5, -Math.PI / 2, 0, 0.4),
      g(-0.3, -1.6, 0.5, 0.36, 0.45, CARD_DARK, 0.7), g(0.5, -1.5, 0.45, 0.3, 0.4, CARD, -0.4),
    );
  }
  return p;
}

// A flat wagon: a planked deck in low dropsides and stakes, its load lashed down under a tarp.
// Searched, the tarp is thrown back over the far side to the ground and the crates under it
// are opened, one knocked off onto the dirt.
function flat(open: boolean, seed: number): Part[] {
  const p: Part[] = [...underframe(darker(GREY, 0.8))];
  for (let k = 0; k < 4; k++) p.push(bx(L, 0.1, W / 4, k % 2 ? PLANK : WOOD_GREY, 0, DECK + 0.05, -W / 2 + W / 8 + k * W / 4));
  for (const s of [-1, 1]) {
    p.push(bx(L, 0.26, 0.05, GREY, 0, DECK + 0.2, s * (W / 2 + 0.01)), bx(0.05, 0.26, W, GREY, s * L / 2, DECK + 0.2, 0));
    for (const x of [-2.4, -1.2, 0, 1.2, 2.4]) {
      const h = hash(seed, x * 5, s);
      if (h < 0.15) continue;
      p.push(bx(0.08, 0.55, 0.08, STEEL_DARK, x, DECK + 0.38, s * (W / 2 + 0.05), s * (h > 0.85 ? 0.35 : 0), 0, 0));
    }
    p.push(onSide(0.5, 0.16, PALE, -2.2, DECK + 0.2, s * (W / 2 + 0.04)));
  }
  const y0 = DECK + 0.1;
  if (!open) {
    // The load under its tarp: three crates of their own heights, the tarp sagging between
    // them and draped to the deck in skirts, roped over each, a crease or two in it.
    const loads: [number, number, number, number][] = [[-1.65, 1.35, 1.2, 1.5], [0.0, 1.2, 0.8, 1.35], [1.55, 1.35, 1.0, 1.45]];
    for (const [x, l, h, w] of loads) {
      p.push(bx(l, h, w, TARP, x, y0 + h / 2, 0), bx(l - 0.2, 0.03, w * 0.45, TARP_LIT, x, y0 + h + 0.01, -w * 0.2));
      p.push(bx(0.05, 0.04, w + 0.02, ROPE, x, y0 + h + 0.02, 0));
      for (const s of [-1, 1]) p.push(slab(v3(x, y0 + h, s * (w / 2 + 0.01)), v3(x + 0.05, y0 + 0.05, s * (W / 2 - 0.02)), 0.05, 0.04, ROPE));
    }
    for (let i = 0; i + 1 < loads.length; i++) {
      const [x0, l0, h0] = loads[i], [x1, l1, h1] = loads[i + 1];
      p.push(slab(v3(x0 + l0 / 2 - 0.1, y0 + h0 - 0.05, 0), v3(x1 - l1 / 2 + 0.1, y0 + h1 - 0.05, 0), 1.3, 0.12, TARP_DARK));
    }
    for (const s of [-1, 1]) {
      p.push(bx(4.5, 0.4, 0.05, TARP_DARK, 0, y0 + 0.25, s * 0.8, s * -0.2, 0, 0));
      p.push(bx(0.05, 0.5, 1.3, TARP_DARK, s * 2.3, y0 + 0.25, 0, 0, 0, s * 0.25));
    }
    p.push(slab(v3(-2.2, y0 + 1.21, -0.3), v3(-1.2, y0 + 1.21, 0.5), 0.06, 0.02, TARP_DARK), slab(v3(1.0, y0 + 1.01, 0.4), v3(2.1, y0 + 1.01, -0.2), 0.06, 0.02, TARP_DARK));
  } else {
    // The tarp thrown back over the far side, hanging to the ground and heaped there; the
    // crates bare, their lids off, one down on the dirt by the near side with its load out.
    p.push(bx(4.6, 0.06, 1.2, TARP, -0.1, y0 + 0.05, -0.5));
    p.push(slab(v3(-2.2, y0 + 0.05, -W / 2 - 0.05), v3(-2.2, 0.15, -W / 2 - 0.75), 4.4, 0.06, TARP_DARK));
    p.push(bx(4.8, 0.14, 1.3, TARP, -0.1, 0.07, -W / 2 - 1.3, 0, 0.05, 0), bx(2.0, 0.1, 0.7, TARP_LIT, -1.0, 0.16, -W / 2 - 1.2, 0, 0.2, 0));
    for (const [x, w] of [[-1.3, 1.6], [0.9, 1.2]]) {
      p.push(bx(w, 0.7, 1.1, WOOD, x, y0 + 0.35, 0.1));
      p.push(bx(w - 0.1, 0.03, 1.0, INSIDE, x, y0 + 0.71, 0.1));
      p.push(bx(w - 0.2, 0.03, 0.3, STRAW, x, y0 + 0.725, 0.3));
      for (const dx of [-w / 2 + 0.05, w / 2 - 0.05]) p.push(bx(0.06, 0.72, 1.14, WOOD_DARK, x + dx, y0 + 0.36, 0.1));
    }
    p.push(bx(0.9, 0.04, 0.9, WOOD, -1.0, y0 + 0.8, 0.85, 0.6, 0.2, 0)); // a lid
    p.push(bx(0.9, 0.6, 0.7, WOOD, 1.6, 0.3, 1.6, 0, 0.5, 0.25), bx(0.8, 0.03, 0.6, INSIDE, 1.62, 0.6, 1.6, 0, 0.5, 0.25));
    p.push(bx(0.4, 0.3, 0.3, CARD, 2.3, 0.15, 1.3, 0, 0.3, 0), bx(0.35, 0.25, 0.3, CARD_DARK, 0.9, 0.13, 1.9, 0, 1.0, 0), plate(0.8, 0.5, STRAW, 1.7, 0.02, 2.1, -Math.PI / 2, 0, 0.3));
    for (const x of [-1.9, 0.6]) p.push(slab(v3(x, y0 + 0.1, 0.9), v3(x + 0.2, 0.03, 1.5), 0.05, 0.04, ROPE));
  }
  return p;
}

// An open gondola: steel sides on the frame, ribbed, a drop door in the middle of each side,
// heaped with coal. Searched, the near door hangs open, the coal run out of it down to the
// ground, dug into, the sacks that were under it dragged out.
function gondolaBody(paint: number, seed: number): Part[] {
  const top = 2.12, H = top - DECK, shade = darker(paint, 0.78);
  const p: Part[] = [...underframe(darker(paint, 0.85))];
  p.push(bx(L, 0.08, W, FRAME, 0, DECK + 0.04, 0));
  for (const s of [-1, 1]) {
    p.push(bx(L, H, 0.06, paint, 0, DECK + H / 2, s * (W / 2 - 0.03)), bx(0.06, H, W, paint, s * (L / 2 - 0.03), DECK + H / 2, 0));
    for (const x of [-2.5, -1.75, -1.0, 1.0, 1.75, 2.5]) p.push(bx(0.08, H, 0.05, shade, x, DECK + H / 2, s * (W / 2 + 0.02)));
    p.push(bx(L + 0.04, 0.06, 0.12, lighter(paint, 0.12), 0, top, s * (W / 2 - 0.02)), bx(0.12, 0.06, W, lighter(paint, 0.12), s * (L / 2 - 0.02), top, 0));
    // The inside faces, rust brown where the load rubbed the paint off.
    p.push(bx(L - 0.14, H - 0.1, 0.01, RUST_DARK, 0, DECK + H / 2, s * (W / 2 - 0.065)));
    // Big rust patches on the outside.
    for (let k = 0; k < 4; k++) {
      const h = hash(seed, k, s);
      p.push(onSide(0.3 + h * 0.5, 0.2 + h * 0.35, h < 0.4 ? RUST_LIT : h < 0.7 ? RUST : RUST_DARK, -2.3 + k * 1.5 + h * 0.4, DECK + 0.25 + h * 0.4, s * (W / 2 + 0.05)));
    }
    p.push(onSide(0.45, 0.25, PALE, -2.1, top - 0.25, s * (W / 2 + 0.051)));
  }
  return p;
}

function gondola(open: boolean, seed: number): Part[] {
  const p = gondolaBody(GREY, seed), top = 2.12, DW = 1.25;
  const coal = (x: number, y: number, z: number, r: number, s = 1) => lump(r, hash(x * 10, z * 10, s) < 0.4 ? COAL_LIT : COAL, x, y, z, 1.4, 0.55, 1.0, x * 3 + z);
  if (!open) {
    // The doors shut, their hinges and catches.
    for (const s of [-1, 1]) {
      p.push(bx(DW, top - DECK - 0.1, 0.04, darker(GREY, 0.9), 0, (DECK + top) / 2, s * (W / 2 + 0.05)));
      p.push(bx(0.14, 0.1, 0.05, STEEL_LIT, 0, DECK + 0.15, s * (W / 2 + 0.08)));
    }
    p.push(bx(L - 0.15, 0.1, W - 0.15, COAL, 0, top - 0.05, 0));
    for (const [x, z, r] of [[-2.0, 0.1, 0.7], [-0.9, -0.2, 0.8], [0.2, 0.15, 0.85], [1.3, -0.1, 0.75], [2.2, 0.1, 0.6], [-1.5, 0.4, 0.5], [0.8, 0.45, 0.5]]) p.push(coal(x, top + 0.05, z, r));
  } else {
    // The near door down, the coal run out of it in a fan, a hollow dug in the heap, the
    // sacks that were hidden in it dragged out; the far door still shut.
    p.push(bx(DW, top - DECK - 0.1, 0.04, darker(GREY, 0.9), 0, (DECK + top) / 2, -(W / 2 + 0.05)));
    p.push(bx(DW, 0.04, 0.82, darker(GREY, 0.85), 0, DECK - 0.38, W / 2 + 0.16, -1.35, 0, 0));
    p.push(bx(L - 0.15, 0.1, W - 0.15, COAL, 0, top - 0.25, 0));
    for (const [x, z, r] of [[-2.0, 0.1, 0.7], [-1.0, -0.3, 0.6], [1.3, -0.1, 0.75], [2.2, 0.1, 0.6]]) p.push(coal(x, top - 0.1, z, r));
    p.push(bx(1.2, 0.05, 0.9, INSIDE, 0.1, top - 0.21, 0.2));
    for (const [x, y, z, r] of [[0, DECK - 0.2, 1.2, 0.7], [0.2, 0.5, 1.6, 0.8], [-0.4, 0.3, 1.9, 0.6], [0.5, 0.15, 2.3, 0.7], [-0.3, 0.05, 2.5, 0.5], [0.9, 0.05, 2.0, 0.5]]) p.push(coal(x, y, z, r, 2));
    p.push(plate(1.6, 1.4, COAL, 0.1, 0.03, 2.2, -Math.PI / 2, 0, 0.3));
    p.push(bx(0.7, 0.3, 0.45, BURLAP, 1.5, 0.15, 1.7, 0, 0.5, 0), bx(0.65, 0.28, 0.42, BURLAP_DARK, 2.2, 0.14, 1.4, 0, -0.3, 0), bx(0.6, 0.26, 0.42, BURLAP, -1.3, 0.13, 1.9, 0, 1.2, 0.1));
    p.push(slab(v3(0.6, top + 0.3, 0.3), v3(0.95, top - 0.5, 0.25), 0.12, 0.03, WOOD), bx(0.22, 0.03, 0.28, STEEL, 1.0, top - 0.55, 0.25, 0, 0, 1.2)); // a shovel stuck in
  }
  return p;
}

// A gondola of scrap tipped over on its side, the wheels in the air towards the near side, the
// scrap run out of its open top over the far side. Searched, the tool chest that was in it is
// dragged clear and open, the scrap pulled about.
function tipped(open: boolean, seed: number): Part[] {
  const body = gondolaBody(OXIDE, seed), top = 2.12;
  for (const s of [-1, 1]) body.push(bx(1.25, top - DECK - 0.1, 0.04, darker(OXIDE, 0.9), 0, (DECK + top) / 2, s * (W / 2 + 0.05)));
  // The scrap still in it: plates, bars, a drum, a wheel rim.
  body.push(bx(L - 0.2, 0.3, W - 0.2, RUST_DARK, 0, DECK + 0.25, 0));
  body.push(bx(1.4, 0.05, 0.9, RUST, -1.6, DECK + 0.55, 0.1, 0.3, 0.2, 0.1), bx(1.2, 0.05, 0.8, STEEL, 1.4, DECK + 0.5, -0.1, -0.2, 0.5, 0.2));
  body.push(part(cyl(0.28, 0.28, 0.8, 8), RUST_LIT, 0.2, DECK + 0.6, 0.2, 0, 0, 1.3));
  // Over: the top towards -z, the wheels towards +z, lying on the far side.
  const over = turn(0, W / 2 + 0.02, 1.05, -Math.PI / 2 + 0.05, 0, 0);
  const p = place(body, over);
  // Run out over the ground on the far side: plates, rods, a drum, a tyre, a wheel rim.
  const g = (w: number, h: number, d: number, c: number, x: number, z: number, ry: number, rx = 0, rz = 0) => bx(w, h, d, c, x, h / 2, z, rx, ry, rz);
  p.push(
    plate(5.2, 1.0, RUST_DARK, 0, 0.02, -1.2, -Math.PI / 2, 0, 0.05),
    g(1.3, 0.06, 0.9, RUST, -1.8, -1.4, 0.4, 0.15), g(1.0, 0.05, 0.7, STEEL, 0.3, -1.55, -0.6), g(0.9, 0.05, 0.8, RUST_LIT, 1.6, -1.3, 0.9, 0, 0.2),
    slab(v3(-0.8, 0.05, -1.0), v3(0.7, 0.05, -2.0), 0.06, 0.06, STEEL_DARK), slab(v3(1.0, 0.05, -1.1), v3(2.6, 0.05, -1.5), 0.06, 0.06, RUST_DARK),
    part(cyl(0.28, 0.28, 0.8, 8), RUST, -0.8, 0.28, -2.0, 0, 0.6, Math.PI / 2),
    part(new THREE.TorusGeometry(0.3, 0.1, 4, 9), PAL.rubber, 2.3, 0.08, -2.0, Math.PI / 2, 0, 0),
  );
  // The tool chest: shut among the scrap, or dragged clear onto the near side and open.
  if (!open) p.push(g(0.8, 0.45, 0.5, PAL.olive, -2.4, -1.5, 0.3), bx(0.82, 0.06, 0.52, PAL.oliveDark, -2.4, 0.46, -1.5, 0, 0.3, 0), bx(0.2, 0.08, 0.04, STEEL_LIT, -2.32, 0.3, -1.25, 0, 0.3, 0));
  else p.push(
    g(0.8, 0.45, 0.5, PAL.olive, -2.0, 1.6, -0.4), bx(0.74, 0.02, 0.44, INSIDE, -2.0, 0.46, 1.6, 0, -0.4, 0),
    bx(0.8, 0.5, 0.05, PAL.oliveDark, -2.1, 0.7, 1.35, -0.25, -0.4, 0), // its lid, flung back
    bx(0.35, 0.06, 0.08, STEEL_LIT, -1.3, 0.03, 1.9, 0, 0.8, 0), bx(0.3, 0.05, 0.05, STEEL_LIT, -2.8, 0.03, 2.0, 0, 2.0, 0), bx(0.25, 0.12, 0.15, PAL.medRed, -1.4, 0.06, 1.35, 0, 0.3, 0),
    g(1.1, 0.05, 0.8, RUST, 2.4, 1.6, 0.5, 0.1),
  );
  p.push(lump(0.6, DIRT, -1.5, 0.0, 1.5, 1.6, 0.3, 0.6), lump(0.6, BALLAST, 1.8, 0.0, 1.6, 1.4, 0.3, 0.6));
  return p;
}

// The looks, by railplan.ts's Look, each (open) => its parts in metres.
const leanM = turn(0, 0, 0, -0.14, 0, 0.025);
export const WAGON_LOOKS: ((open: boolean) => Part[])[] = [
  (open) => [...boxcar(OXIDE, open, 1), ...heaped(1)],
  (open) => [...place(boxcar(GREEN, open, 2), leanM), ...heaped(2, 0.4)],
  (open) => [...flat(open, 3), ...heaped(3)],
  (open) => [...gondola(open, 4), ...heaped(4)],
  (open) => tipped(open, 5),
];
if (WAGON_LOOKS.length !== LOOKS) throw new Error('rail: wagon looks out of step with railplan.ts');
// The plain boxcar, for anyone who wants the one wagon.
export const wagonProp = WAGON_LOOKS[0];

// --- The locomotive ----------------------------------------------------------------------

// A blunt diesel shunter: a long hood on a heavy frame, the cab at the back, three axles
// coupled by rods outside the wheels. It ran off the end of the torn rails nose first and
// stopped nose down in the ballast, a little over on its side; the cab burnt out, the glass
// gone, soot up the cab sides and over its roof, the paint blistered back to rust there.
// Faded dull green, wasp stripes on the buffer beams. Scenery: never searched, one model.
const LOCO_L = 5.9, LOCO_W = 2.0;
function shunter(): Part[] {
  const p: Part[] = [], G = GREEN, fade = blend(G, DUST, 0.3), shade = darker(G, 0.78);
  const wr = 0.5, ay = SINK + wr, deck = 1.32;
  // Frame, footplate and its valance, buffer beams with faded stripes, buffers.
  p.push(bx(LOCO_L, 0.42, 0.9, FRAME, 0, 0.95, 0));
  p.push(bx(LOCO_L + 0.1, 0.08, LOCO_W, darker(G, 0.6), 0, deck, 0));
  for (const s of [-1, 1]) {
    p.push(bx(LOCO_L, 0.22, 0.05, shade, 0, deck - 0.14, s * (LOCO_W / 2)));
    p.push(bx(0.2, 0.5, LOCO_W, STRIPE_K, s * (LOCO_L / 2 + 0.05), 1.08, 0));
    for (let k = -3; k <= 3; k += 2) p.push(bx(0.02, 0.5, 0.2, STRIPE_Y, s * (LOCO_L / 2 + 0.16), 1.08, k * 0.26, k * 0.0 + 0.6));
    for (const z of [-0.68, 0.68]) {
      p.push(bx(0.34, 0.14, 0.14, FRAME_LIT, s * (LOCO_L / 2 + 0.3), 1.05, z));
      p.push(part(cyl(0.18, 0.18, 0.06, 7), STEEL_LIT, s * (LOCO_L / 2 + 0.47), 1.05, z, 0, 0, Math.PI / 2));
    }
    p.push(bx(0.28, 0.08, 0.08, STEEL_DARK, s * (LOCO_L / 2 + 0.2), 0.95, 0));
    // Wheels, their rods and the jackshaft crank behind.
    for (const x of [-1.25, 0, 1.25]) {
      p.push(wheel(wr, 0.1, WHEEL, x, ay, s * (GAUGE + 0.02), 11), wheel(wr * 0.5, 0.13, TREAD, x, ay, s * (GAUGE + 0.03), 7));
      p.push(bx(0.08, 0.08, 0.06, STEEL_LIT, x + 0.18, ay - 0.1, s * (GAUGE + 0.1)));
    }
    p.push(bx(2.7, 0.08, 0.05, STEEL_LIT, 0.18, ay - 0.1, s * (GAUGE + 0.14)));
    p.push(bx(0.5, 0.4, 0.08, FRAME_LIT, -2.2, ay + 0.05, s * (GAUGE + 0.06)));
    // Steps up to the cab and the sandboxes along the footplate.
    p.push(bx(0.36, 0.05, 0.25, STEEL_DARK, -2.5, 0.75, s * (LOCO_W / 2 + 0.05)), bx(0.05, 0.6, 0.25, STEEL_DARK, -2.32, 1.0, s * (LOCO_W / 2 + 0.05)));
    p.push(bx(0.35, 0.3, 0.25, shade, 1.9, deck + 0.18, s * 0.82), bx(0.35, 0.3, 0.25, shade, -0.7, deck + 0.18, s * 0.82));
  }
  // The hood: long and low over the engine, louvres along it, grille at the nose, the
  // handrails on stanchions, the exhaust stack, a lamp on the nose.
  const hx0 = -1.45, hx1 = 2.85, HL = hx1 - hx0, HM = (hx0 + hx1) / 2, HW = 1.3, HT = deck + 1.25;
  p.push(bx(HL, HT - deck, HW, G, HM, (deck + HT) / 2, 0));
  p.push(bx(HL + 0.04, 0.08, HW - 0.3, fade, HM, HT + 0.04, 0));
  for (const s of [-1, 1]) {
    p.push(bx(HL + 0.04, 0.08, 0.2, blend(G, fade, 0.5), HM, HT - 0.02, s * (HW / 2 - 0.1), s * 0.5, 0, 0));
    for (let k = 0; k < 3; k++) {
      p.push(onSide(0.7, 0.45, shade, hx0 + 0.6 + k * 1.3, deck + 0.7, s * (HW / 2 + 0.005)));
      for (let j = 0; j < 4; j++) p.push(onSide(0.6, 0.04, INSIDE, hx0 + 0.6 + k * 1.3, deck + 0.55 + j * 0.1, s * (HW / 2 + 0.01)));
    }
    p.push(rod(v3(hx0 + 0.1, deck + 0.95, s * (HW / 2 + 0.12)), v3(hx1 - 0.1, deck + 0.95, s * (HW / 2 + 0.12)), 0.025, STEEL_LIT, 4));
    for (const x of [hx0 + 0.2, HM, hx1 - 0.2]) p.push(bx(0.03, 0.95, 0.03, STEEL_DARK, x, deck + 0.48, s * (HW / 2 + 0.12)));
    p.push(onSide(0.3, 0.2, PALE, hx1 - 0.5, deck + 0.3, s * (HW / 2 + 0.006)));
  }
  p.push(bx(0.05, 0.95, 1.05, FRAME, hx1 + 0.02, deck + 0.6, 0));
  for (let j = 0; j < 6; j++) p.push(bx(0.03, 0.03, 1.0, FRAME_LIT, hx1 + 0.05, deck + 0.2 + j * 0.15, 0));
  p.push(part(cyl(0.12, 0.13, 0.12, 7), STEEL_DARK, hx1 + 0.06, HT - 0.1, 0, 0, 0, Math.PI / 2), part(cyl(0.08, 0.08, 0.02, 7), PALE, hx1 + 0.13, HT - 0.1, 0, 0, 0, Math.PI / 2));
  p.push(part(cyl(0.1, 0.12, 0.4, 6), SOOT, 1.9, HT + 0.2, 0), part(cyl(0.11, 0.11, 0.04, 6), CHAR, 1.9, HT + 0.4, 0));
  p.push(part(cyl(0.18, 0.18, 0.12, 7), STEEL, 0.4, HT + 0.08, 0)); // filler cap
  // The cab: taller and full width, burnt out. Its windows black holes, soot fanned up from
  // each, the paint blistered round them to rust, the roof sagged and black.
  const cx0 = -2.85, cx1 = hx0, CL = cx1 - cx0, CM = (cx0 + cx1) / 2, CT = deck + 2.05;
  p.push(bx(CL, CT - deck, LOCO_W - 0.1, BLISTER, CM, (deck + CT) / 2, 0));
  for (const s of [-1, 1]) {
    p.push(onSide(CL, 0.7, G, CM, deck + 0.35, s * ((LOCO_W - 0.1) / 2)));
    p.push(onSide(CL * 0.7, 0.3, RUST, CM + 0.1, deck + 0.85, s * ((LOCO_W - 0.1) / 2 + 0.001)));
    // The windows: black holes in frames the fire turned the colour of rust.
    for (const [x, w] of [[CM - 0.25, 0.6], [CM + 0.42, 0.32]]) {
      p.push(bx(w + 0.12, 0.72, 0.03, RUST_LIT, x, deck + 1.35, s * ((LOCO_W - 0.1) / 2 + 0.005)));
      p.push(bx(w, 0.6, 0.05, INSIDE, x, deck + 1.35, s * ((LOCO_W - 0.1) / 2 + 0.01)));
    }
    p.push(onSide(CL - 0.1, 0.35, SOOT, CM, deck + 1.82, s * ((LOCO_W - 0.1) / 2 + 0.002)));
    p.push(bx(0.05, 1.4, 0.05, STEEL_DARK, cx0 + 0.05, deck + 0.8, s * (LOCO_W / 2 - 0.02)));
  }
  for (const s of [-1, 1]) for (const z of [-0.45, 0.45]) {
    p.push(bx(0.03, 0.72, 0.72, RUST_LIT, s > 0 ? cx1 + 0.005 : cx0 - 0.005, deck + 1.4, z));
    p.push(bx(0.05, 0.6, 0.6, INSIDE, s > 0 ? cx1 + 0.01 : cx0 - 0.01, deck + 1.4, z));
  }
  p.push(bx(0.02, 0.5, 1.7, SOOT, cx1 + 0.02, CT - 0.25, 0));
  p.push(bx(CL + 0.2, 0.08, LOCO_W + 0.05, CHAR, CM, CT + 0.04, 0, 0.06, 0, 0.04));
  // The roof sagged and holed, ash in a drift on it, its edge buckled.
  p.push(bx(0.7, 0.05, 0.8, INSIDE, CM - 0.1, CT + 0.07, 0.15, 0.06, 0.3, 0.04), bx(0.4, 0.05, 0.3, darker(ASH, 0.8), CM + 0.4, CT + 0.1, -0.5, 0.06, 0.2, 0.04));
  p.push(bx(0.5, 0.05, 0.5, RUST, CM - 0.5, CT + 0.09, -0.45, 0.06, 0, 0.04), bx(0.25, 0.1, LOCO_W, darker(BLISTER, 0.8), cx0 + 0.1, CT - 0.02, 0, 0, 0, 0.3));
  // Soot blown back over the hood's rear from the cab, ash on the footplate.
  p.push(bx(1.0, 0.02, HW - 0.3, SOOT, hx0 + 0.5, HT + 0.085, 0), bx(0.6, 0.02, 0.4, CHAR, -2.4, deck + 0.05, 0.75));
  return p;
}

// Nose down off the end of the rails and over a little; the ballast and dirt it ploughed up
// heaped against the buffer beam, the torn rail ends round it.
export function locoProp(): Part[] {
  const pitch = -0.19, roll = 0.07, pivot = -1.9;
  const m = new THREE.Matrix4().makeTranslation(pivot, 0.05, 0)
    .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(roll, 0, pitch)))
    .multiply(new THREE.Matrix4().makeTranslation(-pivot, 0, 0));
  const p = place(shunter(), m);
  for (const [x, z, r, sx, c] of [[3.25, 0, 0.8, 1.0, BALLAST], [3.0, 0.8, 0.6, 1.3, DIRT], [3.1, -0.75, 0.6, 1.2, BALLAST_DARK], [3.7, 0.2, 0.5, 1.0, DIRT],
    [2.3, 1.15, 0.5, 1.8, BALLAST], [2.2, -1.1, 0.5, 1.8, DIRT], [0.5, 1.05, 0.35, 2.2, BALLAST_DARK]] as const) p.push(lump(r, c, x, 0.05, z, sx, 0.6, 1.0, x));
  p.push(plate(2.2, 2.6, OILY, 2.6, 0.02, 0, -Math.PI / 2, 0, 0.2));
  return p;
}

// --- Track -------------------------------------------------------------------------------

type P2 = [number, number];

// The line's points straightened (a staircase of tile centres becomes its diagonal) and its
// corners rounded.
function simplify(pts: P2[], eps: number): P2[] {
  if (pts.length < 3) return pts.slice();
  const [a, b] = [pts[0], pts[pts.length - 1]], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
  let best = -1, bd = 0;
  for (let i = 1; i + 1 < pts.length; i++) {
    const d = Math.abs((pts[i][0] - a[0]) * dz - (pts[i][1] - a[1]) * dx) / l;
    if (d > bd) { bd = d; best = i; }
  }
  if (bd <= eps) return [a, b];
  return [...simplify(pts.slice(0, best + 1), eps).slice(0, -1), ...simplify(pts.slice(best), eps)];
}
function smooth(pts: P2[]): P2[] {
  let q = pts;
  for (let it = 0; it < 3 && q.length > 2; it++) {
    const out: P2[] = [q[0]];
    for (let i = 0; i + 1 < q.length; i++) {
      const [ax, az] = q[i], [bx_, bz] = q[i + 1], first = i === 0, last = i + 2 === q.length;
      if (!first) out.push([ax * 0.75 + bx_ * 0.25, az * 0.75 + bz * 0.25]);
      if (!last) out.push([ax * 0.25 + bx_ * 0.75, az * 0.25 + bz * 0.75]);
    }
    out.push(q[q.length - 1]);
    q = out;
  }
  return q;
}

// A line as arc length: where s along it is, and which way it runs there.
class Path {
  readonly s: number[] = [0];
  readonly total: number;
  constructor(readonly p: P2[]) {
    for (let i = 1; i < p.length; i++) this.s.push(this.s[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    this.total = this.s[this.s.length - 1];
  }
  at(s: number): { x: number; z: number; dx: number; dz: number } {
    let i = 1;
    while (i < this.p.length - 1 && this.s[i] < s) i++;
    const a = this.p[i - 1], b = this.p[i], l = this.s[i] - this.s[i - 1] || 1, t = (s - this.s[i - 1]) / l;
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l };
  }
}

export interface TrackOpts { ground?: (x: number, z: number) => number; seed?: number }

// Track along a line in world units (tiles), on a ballast bed: two rails on sleepers three to
// a tile, a weed or two through the stones; torn up where the train came off (rails bent out
// and up, one snapped, sleepers knocked askew and thrown off the bed, the ballast gouged); a
// level crossing where a dirt road goes over (planks between and beside the rails, a crossbuck
// on a post each side, its signal lamps dead); a buffer stop at an end. A straight one-tile
// piece along +x ([-0.5, 0] to [0.5, 0]) tiles with its neighbours along any line, since its
// sleepers sit a third of a tile apart from a sixth in.
export function trackParts(line: RailLine, opt: TrackOpts = {}): Part[] {
  const T = VEH, gy = opt.ground ?? (() => 0), seed = opt.seed ?? 0;
  const path = new Path(smooth(simplify(line.pts, 0.6)));
  const total = path.total, p: Part[] = [];
  if (total < 1e-3) return p;
  const torn = line.torn ?? [], crossings = line.crossings ?? [];
  const tornAt = (s: number) => torn.find(([a, b]) => s >= a && s <= b);
  const crossAt = (s: number, pad = 0) => crossings.find((c) => Math.abs(s - c.at) <= c.width / 2 + pad);
  const railY = (BED_H + SLEEPER_H + RAIL_H / 2) * T;
  // The bed: a trapezoid cut every half tile or so, its top in three bands (the stones between
  // the rails darker with oil), one shade all along.
  const n = Math.max(1, Math.ceil(total / 0.5)), step = total / n;
  const prof: [number, number][] = [[-BED_FOOT, 0], [-BED_TOP, BED_H], [-GAUGE - 0.2, BED_H], [GAUGE + 0.2, BED_H], [BED_TOP, BED_H], [BED_FOOT, 0]];
  const ring = (s: number) => {
    const q = path.at(s);
    return prof.map(([o, y]) => { const x = q.x - q.dz * o * T, z = q.z + q.dx * o * T; return v3(x, gy(x, z) + y * T, z); });
  };
  let prev = ring(0);
  const pos: number[] = [], cols: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, col: number) => { pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); cols.push(col); };
  for (let i = 1; i <= n; i++) {
    const s = i * step, cur = ring(s), mid = s - step / 2, h = hash(seed, mid * 8, 7), rip = tornAt(mid);
    for (let k = 0; k < prof.length - 1; k++) {
      // The shoulders the brown of the stones gone to dirt, so the bed sinks into the ground
      // rather than standing on it like a kerb.
      // One shade along the whole length, so a curve reads as one ribbon rather than a chain
      // of pieces.
      const c = k === 2 ? (rip ? DIRT : OILY) : k === 0 || k === 4 ? BALLAST_EDGE : rip && h < 0.5 ? PAL.dirtDark : BALLAST;
      // Wound so the faces look up and out.
      tri(prev[k], prev[k + 1], cur[k], c); tri(prev[k + 1], cur[k + 1], cur[k], c);
    }
    prev = cur;
  }
  for (const [s, f] of [[0, 1], [total, -1]] as const) {
    const r = ring(s);
    for (let k = 1; k < prof.length - 2; k++) f > 0 ? tri(r[0], r[k + 1], r[k], BALLAST_DARK) : tri(r[0], r[k], r[k + 1], BALLAST_DARK);
  }
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    // One part a colour, as merge() paints a part whole.
    const by = new Map<number, number[]>();
    cols.forEach((c, i) => { let a = by.get(c); if (!a) by.set(c, a = []); a.push(...pos.slice(i * 9, i * 9 + 9)); });
    for (const [c, a] of by) { const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(a), 3)); p.push({ geo: gg, color: c }); }
    g.dispose();
  }
  // Sleepers, a third of a tile apart; now and then one rotten pale, one gone, one askew. In a
  // torn stretch knocked about and some thrown off the bed.
  const SP = 1 / PER_TILE;
  for (let s = SP / 2, k = 0; s < total; s += SP, k++) {
    if (crossAt(s, 0.05)) continue;
    const q = path.at(s), h = hash(seed, k, 11), h2 = hash(seed, k, 12), rip = tornAt(s);
    let a = Math.atan2(q.dz, q.dx), off = 0, lift = 0, tilt = 0;
    if (!rip && h < 0.04) continue;
    if (!rip && h > 0.9) a += (h2 - 0.5) * 0.3;
    if (rip) {
      if (h < 0.15) continue;
      a += (h2 - 0.5) * 1.6; off = (hash(seed, k, 13) - 0.5) * (h > 0.8 ? 3.2 : 0.8); lift = h > 0.7 ? 0.04 : 0; tilt = (hash(seed, k, 14) - 0.5) * 0.5;
    }
    const x = q.x - q.dz * off * T, z = q.z + q.dx * off * T, y = gy(x, z) + (Math.abs(off) > 1.2 ? SLEEPER_H / 2 : BED_H + SLEEPER_H / 2) * T + lift;
    const c = h2 < 0.2 ? SLEEPER_OLD : h2 > 0.8 ? SLEEPER_DARK : SLEEPER;
    p.push(bx(SLEEPER_W * T, SLEEPER_H * T, SLEEPER_L * T, c, x, y, z, tilt, -a, 0));
  }
  // The rails: each side a chain of slabs through the line's points, cut finer in a torn
  // stretch where they bend out and up, the left one snapped in its middle with its ends
  // kinked up.
  for (const m of [-1, 1]) {
    const rib = new Ribbon(RAIL_W * T, RAIL_H * T);
    const ss: number[] = [...path.s];
    for (const [a, b] of torn) for (let s = a; s <= b; s += 0.3) ss.push(s);
    for (const [a, b] of torn) ss.push(a, b);
    const sorted = [...new Set(ss.map((s) => Math.max(0, Math.min(total, s))))].sort((u, v) => u - v);
    const pt = (s: number) => {
      const q = path.at(s), rip = tornAt(s);
      let o = m * GAUGE, y = railY;
      if (rip) {
        const [a, b] = rip, u = (s - a) / (b - a), bend = Math.sin(Math.PI * u);
        o += m * bend * (m > 0 ? 1.4 : 0.7) + bend * 0.3;
        y += bend * (m > 0 ? 0.12 : 0.05) + Math.max(0, Math.sin(u * 9 + m)) * 0.04 * bend;
      }
      const x = q.x - q.dz * o * T, z = q.z + q.dx * o * T;
      return v3(x, gy(x, z) + y, z);
    };
    for (let i = 0; i + 1 < sorted.length; i++) {
      const s0 = sorted[i], s1 = sorted[i + 1], rip = tornAt((s0 + s1) / 2);
      if (s1 - s0 < 1e-4) continue;
      let a = pt(s0), b = pt(s1);
      if (rip && m < 0) {
        const mid = (rip[0] + rip[1]) / 2;
        if (s0 >= mid - 0.35 && s1 <= mid + 0.35) continue;
        if (s1 > mid - 0.35 && s0 < mid - 0.35) b = pt(mid - 0.35);
        if (s0 < mid + 0.35 && s1 > mid + 0.35) a = pt(mid + 0.35);
        if (Math.abs(s1 - (mid - 0.35)) < 0.31 && s1 <= mid) b.y += 0.12;
        if (Math.abs(s0 - (mid + 0.35)) < 0.31 && s0 >= mid) a.y += 0.15;
      }
      rib.seg(a, b);
    }
    p.push(...rib.parts());
  }
  // Weeds through the stones, and in a torn stretch the gouge: dirt and ballast thrown about.
  for (let i = 0; i < n * 2; i++) {
    const s = (i + 0.5) * step / 2, h = hash(seed, i, 21), q = path.at(s);
    if (h < 0.3) {
      const o = (hash(seed, i, 22) - 0.5) * 2 * BED_TOP, x = q.x - q.dz * o * T, z = q.z + q.dx * o * T;
      p.push(part(cone(0.045, 0.14, 4), h < 0.12 ? WEED : STRAW, x, gy(x, z) + BED_H * T + 0.06, z, 0, h * 20, (h - 0.15) * 1.5));
    }
    if (tornAt(s) && h > 0.45) {
      const o = (hash(seed, i, 23) - 0.5) * 2 * (BED_FOOT + 0.6), x = q.x - q.dz * o * T, z = q.z + q.dx * o * T;
      p.push(lump(0.14, h > 0.75 ? BALLAST_LIT : DIRT, x, gy(x, z) + 0.02, z, 1.4, 0.4, 1.0, h * 9));
    }
  }
  // The crossings: planks laid along the rails over the road's width, the crossbuck and its
  // dead lamps on a post each side.
  for (const c of crossings) {
    const q = path.at(c.at), a = Math.atan2(q.dz, q.dx), py = BED_H + SLEEPER_H + RAIL_H * 0.85;
    for (const o of [-1.05, -0.78, -0.3, -0.1, 0.1, 0.3, 0.78, 1.05]) {
      const x = q.x - q.dz * o * T, z = q.z + q.dx * o * T, h = hash(seed, o * 20, c.at);
      p.push(bx(c.width, 0.035, 0.17 * T, h < 0.3 ? WOOD_GREY : h > 0.8 ? WOOD_DARK : PLANK, x, gy(x, z) + py * T, z, 0, -a, (h - 0.5) * 0.02));
    }
    for (const m of [-1, 1]) {
      const along = m * (c.width / 2 + 0.25), o = m * (BED_FOOT + 0.45);
      const x = q.x + q.dx * along - q.dz * o * T, z = q.z + q.dz * along + q.dx * o * T;
      p.push(...place(crossbuck(), turn(x, gy(x, z), z, 0, -a + (m > 0 ? Math.PI / 2 : -Math.PI / 2), 0)));
    }
  }
  if (line.buffers?.start) { const q = path.at(0); p.push(...place(bufferStop(), turn(q.x, gy(q.x, q.z), q.z, 0, -Math.atan2(-q.dz, -q.dx), 0))); }
  if (line.buffers?.end) { const q = path.at(total); p.push(...place(bufferStop(), turn(q.x, gy(q.x, q.z), q.z, 0, -Math.atan2(q.dz, q.dx), 0))); }
  return p;
}
// A rail as a ribbon: its two sides and its top, segment after segment, capped only where a
// run of them starts or stops (a line's end, a snapped rail). The bottom sits on the sleepers.
// Ten triangles a segment where two boxes, the rail and its lighter top, were twenty-four.
class Ribbon {
  private side: number[] = []; private top: number[] = [];
  private last: THREE.Vector3 | null = null;
  private lastEnd: THREE.Vector3[] | null = null;
  constructor(private w: number, private h: number) {}
  // The rail's section at p, square to the run a..b: bottom left, top left, top right, bottom right.
  private section(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3[] {
    const x = b.clone().sub(a).normalize(), up = Math.abs(x.y) > 0.98 ? v3(1, 0, 0) : v3(0, 1, 0);
    const z = x.clone().cross(up).normalize().multiplyScalar(this.w / 2), y = z.clone().cross(x).normalize().multiplyScalar(this.h / 2);
    return [p.clone().sub(z).sub(y), p.clone().sub(z).add(y), p.clone().add(z).add(y), p.clone().add(z).sub(y)];
  }
  // A quad p0..p3, turned to face out along n.
  private quad(to: number[], q: THREE.Vector3[], n: THREE.Vector3): void {
    const f = q[1].clone().sub(q[0]).cross(q[2].clone().sub(q[0])).dot(n) >= 0;
    const [a, b, c, d] = f ? q : [q[0], q[3], q[2], q[1]];
    for (const v of [a, b, c, a, c, d]) to.push(v.x, v.y, v.z);
  }
  private cap(s: THREE.Vector3[], out: THREE.Vector3): void { this.quad(this.side, s, out); }
  seg(a: THREE.Vector3, b: THREE.Vector3): void {
    const sa = this.section(a, a, b), sb = this.section(b, a, b), x = b.clone().sub(a);
    const joined = this.last && this.last.distanceToSquared(a) < 1e-10;
    if (!joined) {
      if (this.lastEnd) this.cap(this.lastEnd, this.lastDir!);
      this.cap(sa, x.clone().negate());
    }
    const mid = sa[0].clone().add(sa[2]).multiplyScalar(0.5);
    const out = (v: THREE.Vector3) => v.clone().sub(mid);
    this.quad(this.side, [sa[0], sa[1], sb[1], sb[0]], out(sa[0].clone().add(sa[1]).multiplyScalar(0.5)));
    this.quad(this.side, [sa[3], sa[2], sb[2], sb[3]], out(sa[3].clone().add(sa[2]).multiplyScalar(0.5)));
    // The top: the lighter running face down the middle 0.8 of it, as the old top strip was,
    // the rail's own colour in the edges either side.
    const at = (s: THREE.Vector3[], f: number) => s[1].clone().lerp(s[2], f);
    const up = out(at(sa, 0.5));
    const [a1, a9, b1, b9] = [at(sa, 0.1), at(sa, 0.9), at(sb, 0.1), at(sb, 0.9)];
    this.quad(this.side, [sa[1], a1, b1, sb[1]], up);
    this.quad(this.top, [a1, a9, b9, b1], up);
    this.quad(this.side, [a9, sa[2], sb[2], b9], up);
    this.last = b.clone(); this.lastEnd = sb; this.lastDir = x;
  }
  private lastDir: THREE.Vector3 | null = null;
  parts(): Part[] {
    if (this.lastEnd) { this.cap(this.lastEnd, this.lastDir!); this.lastEnd = null; }
    const mk = (a: number[], c: number): Part => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(a), 3));
      return { geo: g, color: c };
    };
    return [mk(this.side, RAIL_SIDE), mk(this.top, RAIL_TOP)].filter((q) => q.geo.getAttribute('position').count);
  }
}

export function trackAlong(line: RailLine, opt: TrackOpts = {}): THREE.BufferGeometry { return merge(trackParts(line, opt)); }

// The single pieces, a tile long along +x, for a sim that makes track a kind of tile: plain,
// torn up, a level crossing, a buffer stop at its +x end.
export const trackStraight = () => trackAlong({ pts: [[-0.5, 0], [0.5, 0]] });
export const trackTorn = () => trackAlong({ pts: [[-0.5, 0], [0.5, 0]], torn: [[0, 1]] });
export const trackCrossing = () => trackAlong({ pts: [[-0.5, 0], [0.5, 0]], crossings: [{ at: 0.5, width: 1 }] });
export const trackBuffer = () => trackAlong({ pts: [[-0.5, 0], [0.5, 0]], buffers: { end: true } });

// A crossbuck on its post facing +x (the road), the two lamps under it, dead; in world units.
function crossbuck(): Part[] {
  const k = MAN, p: Part[] = [];
  p.push(bx(0.08 * k, 2.6 * k, 0.08 * k, STEEL, 0, 1.3 * k, 0), bx(0.3 * k, 0.12 * k, 0.3 * k, PAL.concrete, 0, 0.06 * k, 0));
  for (const r of [0.6, -0.6]) {
    p.push(bx(0.03 * k, 0.2 * k, 1.25 * k, PALE, 0.06 * k, 2.35 * k, 0, r, 0, 0));
    p.push(bx(0.02 * k, 0.07 * k, 1.1 * k, darker(PAL.medRed, 0.85), 0.08 * k, 2.35 * k, 0, r, 0, 0));
  }
  p.push(bx(0.06 * k, 0.06 * k, 0.9 * k, STEEL_DARK, 0.06 * k, 1.75 * k, 0));
  for (const z of [-0.36, 0.36]) {
    p.push(part(cyl(0.13 * k, 0.13 * k, 0.12 * k, 8), STEEL_DARK, 0.1 * k, 1.75 * k, z * k, 0, 0, Math.PI / 2));
    p.push(part(cyl(0.09 * k, 0.09 * k, 0.03 * k, 8), 0x4a1c14, 0.17 * k, 1.75 * k, z * k, 0, 0, Math.PI / 2));
    p.push(bx(0.16 * k, 0.04 * k, 0.28 * k, STEEL_DARK, 0.2 * k, 1.88 * k, z * k));
  }
  p.push(bx(0.2 * k, 0.3 * k, 0.16 * k, STEEL_DARK, 0, 1.1 * k, 0.08 * k)); // the relay box, door hanging
  return p;
}

// A buffer stop at the end of a line, facing back down it (-x), in world units: the rails
// bent up into two frames, a beam across at the wagons' buffer height with faded stripes,
// two buffers, earth heaped behind.
function bufferStop(): Part[] {
  const T = VEH, p: Part[] = [], ry = (BED_H + SLEEPER_H) * T, by = 1.08 * T;
  for (const m of [-1, 1]) {
    const z = m * GAUGE * T;
    p.push(slab(v3(-0.8 * T, ry, z), v3(0, by + 0.15 * T, z), RAIL_W * T * 1.4, RAIL_H * T, RAIL_SIDE));
    p.push(slab(v3(0.1 * T, ry, z), v3(0, by + 0.15 * T, z), RAIL_W * T * 1.4, RAIL_H * T, RAIL_SIDE));
    p.push(part(cyl(0.14 * T, 0.14 * T, 0.3 * T, 7), FRAME_LIT, -0.2 * T, by, m * 0.62 * T, 0, 0, Math.PI / 2));
    p.push(part(cyl(0.17 * T, 0.17 * T, 0.05 * T, 7), STEEL_LIT, -0.36 * T, by, m * 0.62 * T, 0, 0, Math.PI / 2));
  }
  p.push(bx(0.25 * T, 0.38 * T, 1.9 * T, STRIPE_K, 0, by, 0));
  for (let k = -3; k <= 3; k += 2) p.push(bx(0.02, 0.36 * T, 0.2 * T, PAL.medRed, -0.13 * T, by, k * 0.24 * T, 0.6, 0, 0));
  p.push(bx(0.1 * T, 0.1 * T, 0.1 * T, PAL.medRed, 0, by + 0.35 * T, 0), bx(0.04 * T, 0.3 * T, 0.04 * T, STEEL_DARK, 0, by + 0.22 * T, 0));
  p.push(lump(0.6, DIRT, 0.45, 0.06, 0, 0.9, 0.55, 1.5), lump(0.4, BALLAST, 0.35, 0.05, 0.45, 1.0, 0.5, 1.0), lump(0.35, PAL.dirtDark, 0.6, 0.04, -0.4, 1.0, 0.45, 1.0));
  p.push(part(cone(0.05, 0.16, 4), WEED, 0.45, 0.22, 0.15), part(cone(0.05, 0.14, 4), STRAW, 0.5, 0.2, -0.2, 0, 0, 0.3));
  return p;
}

// --- Dressing along the line --------------------------------------------------------------

// Each built in metres; built() brings it to world units at its own scale.
function built(ps: Part[], scale: number): THREE.BufferGeometry {
  const g = merge(ps);
  g.scale(scale, scale, scale);
  g.computeBoundingSphere();
  return g;
}

// A crate: planks with battens round it, its stencil patch.
function crate(w: number, h: number, d: number, c: number, x: number, z: number, ry: number, y = 0, rz = 0): Part[] {
  const m = turn(x, y + h / 2, z, 0, ry, rz);
  return place([
    bx(w, h, d, c), bx(w + 0.03, 0.07, d + 0.03, WOOD_DARK, 0, h / 2 - 0.06, 0), bx(w + 0.03, 0.07, d + 0.03, WOOD_DARK, 0, -h / 2 + 0.06, 0),
    bx(0.07, h, d + 0.03, WOOD_DARK, w / 2 - 0.04, 0, 0), bx(0.07, h, d + 0.03, WOOD_DARK, -w / 2 + 0.04, 0, 0),
    plate(w * 0.4, h * 0.3, PALE, 0, 0, d / 2 + 0.02, 0, 0),
  ], m);
}
function railCrates(): Part[] {
  return [
    ...crate(0.9, 0.7, 0.7, WOOD, 0, 0, 0.3),
    ...crate(0.7, 0.55, 0.6, WOOD_GREY, 0.95, 0.3, -0.4, 0, 0),
    ...crate(0.6, 0.5, 0.5, WOOD, -0.6, 0.7, 1.1, 0, 0.35),
    // One split open, its planks off, straw and tins out of it.
    bx(0.8, 0.35, 0.6, WOOD, 0.5, 0.17, -0.85, 0, 0.6, 0), bx(0.72, 0.03, 0.52, INSIDE, 0.5, 0.35, -0.85, 0, 0.6, 0), bx(0.6, 0.04, 0.4, STRAW, 0.5, 0.36, -0.85, 0, 0.6, 0),
    bx(0.85, 0.04, 0.12, WOOD_DARK, 1.2, 0.02, -1.0, 0, 1.4, 0), bx(0.8, 0.04, 0.12, WOOD, -0.2, 0.02, -1.2, 0, 0.3, 0),
    plate(1.0, 0.7, STRAW, 0.9, 0.01, -1.2, -Math.PI / 2, 0, 0.5),
    ...[[1.2, -0.7], [1.4, -1.3], [0.0, -1.5]].map(([x, z]) => part(cyl(0.06, 0.06, 0.1, 6), STEEL_LIT, x, 0.05, z)),
  ];
}
function drum(c: number, x: number, z: number, lying: boolean, ry: number): Part[] {
  const m = lying ? turn(x, 0.29, z, 0, ry, Math.PI / 2) : turn(x, 0.44, z, 0, ry, 0);
  return place([part(cyl(0.29, 0.29, 0.88, 9), c), part(cyl(0.3, 0.3, 0.04, 9), darker(c, 0.75), 0, 0.15, 0), part(cyl(0.3, 0.3, 0.04, 9), darker(c, 0.75), 0, -0.15, 0), part(cyl(0.26, 0.26, 0.01, 9), darker(c, 0.6), 0, 0.445, 0)], m);
}
function railBarrels(): Part[] {
  return [
    ...drum(0x4e5a60, 0, 0, false, 0), ...drum(RUST, 0.75, 0.35, true, 0.4), ...drum(0x6e5a3a, -0.3, 0.75, true, 1.9),
    part(cyl(0.6, 0.6, 0.01, 9), OILY, 1.1, 0.01, 0.9, 0, 0, 0, 1.4, 1, 0.8),
  ];
}
function railSacks(): Part[] {
  const sack = (x: number, z: number, ry: number, c: number, y = 0) => [bx(0.75, 0.28, 0.45, c, x, y + 0.14, z, 0, ry, 0), bx(0.6, 0.06, 0.38, lighter(c, 0.08), x, y + 0.3, z, 0, ry, 0), bx(0.12, 0.22, 0.3, darker(c, 0.85), x + Math.cos(ry) * 0.4, y + 0.13, z - Math.sin(ry) * 0.4, 0, ry, 0)];
  return [
    ...sack(0, 0, 0.2, BURLAP), ...sack(0.1, 0.5, -0.1, BURLAP_DARK), ...sack(0.05, 0.25, 0.1, BURLAP, 0.28), ...sack(0.9, -0.3, 1.2, BURLAP),
    // A burst one, its grain spread pale.
    bx(0.6, 0.12, 0.45, BURLAP_DARK, -0.8, 0.06, -0.3, 0, 0.6, 0), plate(1.0, 0.7, 0xa89a74, -1.25, 0.01, -0.45, -Math.PI / 2, 0, 0.5),
  ];
}
function railCable(): Part[] {
  const p: Part[] = [];
  for (const z of [-0.36, 0.36]) p.push(part(cyl(0.62, 0.62, 0.06, 12), WOOD, 0, 0.62, z, Math.PI / 2, 0, 0));
  p.push(part(cyl(0.48, 0.48, 0.66, 12), 0x26241e, 0, 0.62, 0, Math.PI / 2, 0, 0), part(cyl(0.12, 0.12, 0.8, 6), WOOD_DARK, 0, 0.62, 0, Math.PI / 2, 0, 0));
  // Cable run off it across the ground in loose loops.
  const pts = [v3(0.3, 0.2, 0.3), v3(0.8, 0.04, 0.6), v3(1.4, 0.04, 0.4), v3(1.6, 0.04, -0.1), v3(1.2, 0.04, -0.4), v3(1.6, 0.04, -0.8), v3(2.3, 0.04, -0.6)];
  for (let i = 0; i + 1 < pts.length; i++) p.push(rod(pts[i], pts[i + 1], 0.04, 0x26241e, 4));
  return p;
}
function railScrap(): Part[] {
  // A spare wheelset off a wagon, on its side; a bent length of rail; a torn plate. Built in
  // metres at VEH so the wheels match the wagons'.
  const p: Part[] = [];
  p.push(part(cyl(0.07, 0.07, 1.25, 6), STEEL_DARK, 0, 0.47, 0, Math.PI / 2, 0, 0.0));
  for (const z of [-GAUGE, GAUGE]) p.push(wheel(WHEEL_R, 0.1, WHEEL, 0, 0.47, z), wheel(WHEEL_R * 0.55, 0.12, TREAD, 0, 0.47, z, 7));
  p.push(slab(v3(-1.2, 0.07, 1.0), v3(0.4, 0.07, 1.2), RAIL_W, RAIL_H, RAIL_SIDE), slab(v3(0.4, 0.07, 1.2), v3(1.3, 0.35, 0.9), RAIL_W, RAIL_H, RAIL_SIDE));
  p.push(bx(1.1, 0.05, 0.7, RUST, -1.0, 0.04, -0.9, 0.1, 0.5, 0), bx(0.6, 0.04, 0.4, RUST_LIT, 1.1, 0.03, -0.8, 0, -0.3, 0.1));
  return p;
}
function railSleepers(): Part[] {
  // A pile of old sleepers, in metres at VEH like the track's: two layers, one across, one
  // leant on the pile, one fallen.
  const p: Part[] = [];
  for (let k = 0; k < 5; k++) p.push(bx(SLEEPER_W, SLEEPER_H, SLEEPER_L, k % 2 ? SLEEPER : SLEEPER_OLD, (k - 2) * 0.27, SLEEPER_H / 2, 0));
  for (let k = 0; k < 4; k++) p.push(bx(SLEEPER_W, SLEEPER_H, SLEEPER_L, k % 3 ? SLEEPER_DARK : SLEEPER, (k - 1.5) * 0.27, SLEEPER_H * 1.5, (k - 1.5) * 0.04, 0, (k - 1.5) * 0.03, 0));
  p.push(bx(SLEEPER_L, SLEEPER_H, SLEEPER_W, SLEEPER_OLD, 0, SLEEPER_H * 2.5, 0.2, 0, 0.2, 0));
  p.push(bx(SLEEPER_W, SLEEPER_H, SLEEPER_L, SLEEPER, 0.95, 0.2, 0.1, 0, 0.1, 0.5));
  p.push(bx(SLEEPER_W, SLEEPER_H, SLEEPER_L, SLEEPER_OLD, -1.1, SLEEPER_H / 2, 0.3, 0, 0.6, 0));
  p.push(part(cone(0.08, 0.25, 4), WEED, 0.6, 0.12, 0.95), part(cone(0.08, 0.22, 4), STRAW, -0.6, 0.11, -0.95, 0, 0, 0.3));
  return p;
}
function railTrolley(): Part[] {
  // A platform trolley: a slatted deck on two big wheels and two small, its long handle down,
  // a trunk left on it.
  const p: Part[] = [];
  for (let k = 0; k < 5; k++) p.push(bx(1.5, 0.04, 0.14, k % 2 ? WOOD_GREY : WOOD, 0, 0.5, -0.32 + k * 0.16));
  for (const z of [-0.36, 0.36]) {
    p.push(bx(1.55, 0.08, 0.05, STEEL_DARK, 0, 0.44, z));
    p.push(wheel(0.28, 0.06, STEEL_DARK, -0.35, 0.28, z * 1.15, 9), wheel(0.16, 0.06, STEEL_DARK, 0.55, 0.16, z * 1.05, 7));
  }
  p.push(bx(0.06, 0.06, 0.7, STEEL_DARK, -0.35, 0.28, 0), slab(v3(0.75, 0.45, 0), v3(1.6, 0.05, 0.1), 0.05, 0.05, STEEL));
  p.push(bx(0.5, 0.06, 0.06, STEEL, 1.6, 0.06, 0.1, 0, 0.1, 0));
  p.push(bx(0.06, 0.5, 0.75, STEEL_DARK, -0.75, 0.75, 0));
  p.push(bx(0.75, 0.4, 0.5, PAL.leather, -0.2, 0.72, 0, 0, 0.15, 0), bx(0.77, 0.05, 0.52, PAL.leatherDark, -0.2, 0.85, 0, 0, 0.15, 0), bx(0.08, 0.06, 0.04, STEEL_LIT, -0.2, 0.75, 0.27, 0, 0.15, 0));
  return p;
}
function railSignal(): Part[] {
  // A semaphore signal: a steel post on a concrete foot, the ladder up it, the arm at the top
  // dropped and dead (faded red with its pale band), the spectacle with its dark lenses, the
  // lamp case.
  const H = 3.8, p: Part[] = [];
  p.push(bx(0.4, 0.2, 0.4, PAL.concrete, 0, 0.1, 0), bx(0.12, H, 0.12, STEEL, 0, H / 2, 0), part(cone(0.1, 0.2, 4), STEEL_DARK, 0, H + 0.1, 0));
  for (const z of [0.2, 0.4]) p.push(bx(0.03, H - 0.6, 0.03, STEEL_DARK, -0.05, (H - 0.6) / 2 + 0.2, z));
  for (let y = 0.45; y < H - 0.5; y += 0.3) p.push(bx(0.03, 0.025, 0.2, STEEL_DARK, -0.05, y, 0.3));
  p.push(bx(0.5, 0.04, 0.4, STEEL_DARK, 0, H - 0.6, 0.15));
  const arm = turn(0.08, H - 0.35, 0, 0, 0, 0);
  arm.multiply(new THREE.Matrix4().makeRotationX(-0.55));
  p.push(...place([
    bx(0.03, 0.2, 1.1, darker(PAL.medRed, 0.82), 0, 0, -0.62), bx(0.035, 0.2, 0.12, PALE, 0, 0, -0.95),
    bx(0.04, 0.3, 0.32, STEEL_DARK, 0, 0, 0.05),
    part(cyl(0.08, 0.08, 0.03, 7), 0x3a1a14, 0.03, 0.06, 0.1, 0, 0, Math.PI / 2), part(cyl(0.08, 0.08, 0.03, 7), 0x1e2a24, 0.03, -0.1, 0.1, 0, 0, Math.PI / 2),
  ], arm));
  p.push(bx(0.2, 0.26, 0.2, STEEL_DARK, -0.12, H - 0.4, 0.12), part(cone(0.1, 0.12, 4), STEEL_DARK, -0.12, H - 0.21, 0.12, 0, Math.PI / 4, 0));
  return p;
}
function railPole(): Part[] {
  // A telegraph pole, creosoted, two crossarms of insulators, the upper one's ends where the
  // wires hang (railplan.ts POLE_TOP, POLE_ARM); in world units.
  const H = POLE_TOP + 0.25, p: Part[] = [];
  p.push(part(cyl(0.07, 0.1, H, 7), 0x45362a, 0, H / 2, 0));
  for (const [y, w] of [[POLE_TOP - 0.05, POLE_ARM * 2 + 0.25], [POLE_TOP - 0.45, POLE_ARM * 2 - 0.1]]) {
    p.push(bx(0.08, 0.09, w, WOOD_DARK, 0.06, y, 0));
    for (let k = 0; k < 4; k++) {
      const z = (k / 3 - 0.5) * (w - 0.15);
      if (y < POLE_TOP - 0.2 && hash(k, 3) < 0.3) continue;
      // A pixel or two at the game's zoom: a small block reads as the glass bell did.
      p.push(bx(0.065, 0.1, 0.065, 0x5a6a5a, 0.06, y + 0.09, z));
    }
  }
  p.push(rod(v3(0.06, POLE_TOP - 0.9, 0), v3(0.06, POLE_TOP - 0.1, 0.45), 0.018, STEEL_DARK, 3), rod(v3(0.06, POLE_TOP - 0.9, 0), v3(0.06, POLE_TOP - 0.1, -0.45), 0.018, STEEL_DARK, 3));
  p.push(bx(0.05, 0.12, 0.05, PALE, 0.09, 1.6, 0)); // its number plate, blank now
  return p;
}
function railPoleDown(): Part[] {
  // One fallen across the verge, its arm in the dirt, wire tangled off it.
  const p = place(railPole(), turn(0, 0.1, 0, Math.PI / 2 - 0.05, 0, 0));
  p.push(lump(0.35, DIRT, 0, 0.05, 0, 1.0, 0.5, 1.0));
  for (const [a, b] of [[[0.3, 0.05, -3.4], [0.9, 0.02, -2.2]], [[0.9, 0.02, -2.2], [0.4, 0.02, -1.0]], [[-0.4, 0.05, -3.3], [-1.2, 0.02, -2.0]]]) p.push(rod(v3(a[0], a[1], a[2]), v3(b[0], b[1], b[2]), 0.02, 0x2a2824, 3));
  return p;
}
function railCrane(): Part[] {
  // A water crane: the cast iron column on its plinth, the arm swung out with its leather hose
  // hanging, the valve wheel at the foot; in world units, near a survivor's height and a half.
  const p: Part[] = [], H = 2.4, iron = 0x2e2c28, ironLit = 0x46433c;
  // The plinth's foot in the concrete, the column's in the plinth: no caps there.
  p.push(bx(0.7, 0.25, 0.7, PAL.concrete, 0, 0.12, 0), part(cyl(0.22, 0.28, 0.35, 8, 'top'), iron, 0, 0.42, 0));
  p.push(part(cyl(0.12, 0.15, H, 8, 'top'), iron, 0, 0.6 + H / 2, 0), part(cyl(0.18, 0.18, 0.1, 8), ironLit, 0, 0.6 + H - 0.3, 0));
  p.push(rod(v3(0, H + 0.45, 0), v3(1.5, H + 0.55, 0.2), 0.08, iron, 6), part(cyl(0.11, 0.09, 0.2, 6), ironLit, 1.5, H + 0.5, 0.2));
  p.push(rod(v3(0, H + 0.45, 0), v3(-0.45, H + 0.42, -0.06), 0.06, iron, 5), part(cyl(0.13, 0.13, 0.2, 6), ironLit, -0.5, H + 0.4, -0.07));
  p.push(rod(v3(1.5, H + 0.4, 0.2), v3(1.55, 1.2, 0.25), 0.07, PAL.leatherDark, 5), rod(v3(1.55, 1.2, 0.25), v3(1.9, 0.6, 0.45), 0.07, PAL.leatherDark, 5));
  p.push(part(new THREE.TorusGeometry(0.15, 0.025, 3, 8), RUST, 0.32, 0.55, 0, 0, Math.PI / 2, 0), part(cyl(0.5, 0.5, 0.01, 9), OILY, 1.9, 0.01, 0.45, 0, 0, 0, 1, 1, 0.7));
  return p;
}

// The dressing's kinds, as Wasteland registers its own (wasteland.ts defineKinds: name,
// geometry in world units, shadow 0 never / 1 at full detail / 2 always, how far it reaches
// round its spot, how tall it stands); railplan.ts's SPILL and TRACKSIDE pick among them and
// dressLine lays them along a line.
export interface RailKind { name: string; geo: () => THREE.BufferGeometry; shadow: 0 | 1 | 2; r: number; tall: number }
export const RAIL_KINDS: RailKind[] = [
  { name: 'railCrates', geo: () => built(railCrates(), MAN), shadow: 1, r: 1.1, tall: 1 },
  { name: 'railBarrels', geo: () => built(railBarrels(), MAN), shadow: 1, r: 0.9, tall: 1 },
  { name: 'railSacks', geo: () => built(railSacks(), MAN), shadow: 1, r: 1.0, tall: 1 },
  { name: 'railCable', geo: () => built(railCable(), MAN), shadow: 1, r: 1.4, tall: 1.2 },
  { name: 'railScrap', geo: () => built(railScrap(), VEH), shadow: 1, r: 0.9, tall: 1 },
  { name: 'railSleepers', geo: () => built(railSleepers(), VEH), shadow: 1, r: 0.9, tall: 1 },
  { name: 'railTrolley', geo: () => built(railTrolley(), MAN), shadow: 1, r: 1.0, tall: 1 },
  { name: 'railSignal', geo: () => built(railSignal(), MAN), shadow: 2, r: 0.6, tall: 4 },
  { name: 'railPole', geo: () => built(railPole(), 1), shadow: 2, r: 0.5, tall: 5 },
  { name: 'railPoleDown', geo: () => built(railPoleDown(), 1), shadow: 1, r: 2.0, tall: 1 },
  { name: 'railCrane', geo: () => built(railCrane(), MAN), shadow: 2, r: 1.4, tall: 3.5 },
];

// A telegraph wire from a to b (world units), sagging: three-sided tubes with open ends, as
// their ends are under a pixel and inside each other.
function wireParts(a: number[], b: number[]): Part[] {
  const p: Part[] = [], n = 6, at = (t: number) => v3(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 0.4 * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t);
  for (let i = 0; i < n; i++) p.push(rod(at(i / n), at((i + 1) / n), 0.02, 0x2a2824, 3, true));
  return p;
}

// The railway in a view: a plan's track, dressing and wires merged and cut into squares of the
// map. The lab hands its plan over on the welcome (railplan.ts railLab); the game's wiring step
// will make its own.
export class RailView {
  group = new THREE.Group();
  private shown: Welcome['rail'] | null = null;
  private geos = new Map<string, THREE.BufferGeometry>();

  constructor(parent: THREE.Object3D, private mat: THREE.Material) {
    this.group.name = 'rail';
    parent.add(this.group);
  }

  show(wd: Welcome | null, ground?: (x: number, z: number) => number): void {
    const rail = wd?.rail ?? null;
    if (rail === this.shown) return;
    this.shown = rail;
    for (const c of [...this.group.children]) { this.group.remove(c); (c as THREE.Mesh).geometry?.dispose(); }
    if (!rail) return;
    // The host sends the lines; the page dresses them, each the same for every player.
    let plan: RailPlan;
    if (rail.props) plan = { lines: rail.lines, props: rail.props, wires: rail.wires ?? [] };
    else {
      plan = { lines: rail.lines, props: [], wires: [] };
      rail.lines.forEach((l, i) => { const d = dressLine(l, i); plan.props.push(...d.props); plan.wires.push(...d.wires); });
    }
    const geos: THREE.BufferGeometry[] = plan.lines.map((l, i) => trackAlong(l, { ground, seed: i }));
    for (const [name, x, z, a] of plan.props) {
      const k = RAIL_KINDS.find((r) => r.name === name);
      if (!k) continue;
      let g = this.geos.get(name);
      if (!g) this.geos.set(name, g = k.geo());
      geos.push(g.clone().applyMatrix4(turn(x, ground?.(x, z) ?? 0, z, 0, -a, 0)));
    }
    if (plan.wires.length) geos.push(merge(plan.wires.flatMap((w) => wireParts(w.slice(0, 3), w.slice(3, 6)))));
    const all = concat(geos);
    // In pieces along the line, each with its own bounds, so what is off screen (and out of the
    // shadow's box) is not drawn: a line runs the map's width.
    for (const g of chunked(all, CHUNK)) {
      const mesh = new THREE.Mesh(g, this.mat);
      mesh.castShadow = true; mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    if (all !== geos[0]) all.dispose();
  }
}

// The railway's pieces: a square of the map this many tiles on a side.
const CHUNK = 32;

// A merged geometry (position, normal, colour, non-indexed) cut into the squares of side `size`
// its triangles' middles fall in. A triangle goes whole to one square, so nothing is split and
// nothing opens up where two pieces meet.
function chunked(g: THREE.BufferGeometry, size: number): THREE.BufferGeometry[] {
  const pos = g.getAttribute('position').array as Float32Array;
  const names = ['position', 'normal', 'color'].filter((n) => g.getAttribute(n));
  const src = names.map((n) => g.getAttribute(n).array as Float32Array);
  const tris = pos.length / 9, cell = new Int32Array(tris), count = new Map<number, number>();
  for (let t = 0; t < tris; t++) {
    const o = t * 9, cx = (pos[o] + pos[o + 3] + pos[o + 6]) / 3, cz = (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3;
    const k = (Math.floor(cx / size) + 1024) * 4096 + Math.floor(cz / size) + 1024;
    cell[t] = k; count.set(k, (count.get(k) ?? 0) + 1);
  }
  const out = new Map<number, { arr: Float32Array[]; n: number }>();
  for (const [k, n] of count) out.set(k, { arr: names.map(() => new Float32Array(n * 9)), n: 0 });
  for (let t = 0; t < tris; t++) {
    const c = out.get(cell[t])!;
    for (let a = 0; a < names.length; a++) c.arr[a].set(src[a].subarray(t * 9, t * 9 + 9), c.n * 9);
    c.n++;
  }
  return [...out.values()].map((c) => {
    const r = new THREE.BufferGeometry();
    names.forEach((n, a) => r.setAttribute(n, new THREE.BufferAttribute(c.arr[a], 3)));
    r.computeBoundingSphere();
    return r;
  });
}
