import * as THREE from 'three/webgpu';
import type { SiteDef } from '../protocol';
import { apcProp } from './armor';
import { blend, darker, lighter, PAL } from './palette';
import { box, cyl, merge, part, torus, type Part } from './util';

// The military base far out on the map (game site kind 26, SiteBase, laid from a tile plan by
// internal/game/landmarks.go as the quarantine camp and the cemetery are): a fenced compound
// the army held last and lost. These are the pieces it is drawn from.
//
// Everything here is built in tiles, as the church, the windmill and the places' walls are: one
// unit a tile, y up, facing +x, standing on y = 0, centred on its footprint. A 1.8 m survivor
// stands about 1.53 tiles tall, so small kit (crates, drums, a generator) is sized in metres at
// M = 0.85 a metre, the survivors' own scale. The army's colours are armor.ts's own (the APC
// and the tank), so the base and its parked armour read as one army.
//
// Solid footprints, in tiles; the sim lays the same (keep them in step with landmarks.go):
// - Armoury: 7 x 5 outside, walls one tile thick, so 5 x 3 inside, the doorway the middle tile
//   of one long side. Its walls are wall tiles drawn one block a tile (armouryWall, as the
//   crypt's are), roofless as the crypt and the houses are; armouryProp is everything else
//   (the door, the racks and crates inside, the sign), centred on the building with its door
//   to +x, so the long sides run along z here.
// - Hangar: 8 x 6, solid, its axis along x, the doors on the +x end.
// - Watchtower: 2 x 2, solid, its searchlight to +x.
// - Guard hut: 1 x 1, solid. The barrier's post stands on the next tile (+z), its arm, snapped,
//   lies across the road beyond; neither is solid.
// - Sandbag wall and chain-link fence: one tile a block, joining their neighbours by arms
//   (sandbagTile, fenceTile; wallMask and wallHeading say which), low enough to read as cover.
// - Helipad: about 6 x 6 of paint and cracked slabs, flat, walked over. The windsock and the
//   yard's loose pieces are dressing only, not solid.

const PI = Math.PI;
const M = 0.85;

// armor.ts's army: the same olive, its faded top, the dust, rust and soot it wears.
const OLIVE = 0x4e5434, OD = PAL.oliveDark, BODY = 0x525834;
const DUST = 0xa89a74, FADED = blend(OLIVE, DUST, 0.28), MUD = blend(DUST, 0x4a3a28, 0.45);
const SOOT = 0x2a2620, SOOT2 = 0x3a3226;
const RUST = blend(PAL.rust, OLIVE, 0.35), RUST2 = 0x523a24, RUSTL = blend(PAL.rust, 0x2a2620, 0.15), RUSTM = blend(PAL.rust, 0x2a2620, 0.4);
const INK = PAL.inkWarm, GLASS = 0x263034, STEELD = PAL.steelDark, STEEL = PAL.steel, PAINT = 0xb8b090, CAN = 0x6e6a48;
// The base's own: weathered concrete the dust's colour (the generator's slab, #665839, a shade
// paler), the olive it was painted, galvanised steel gone dull.
const CONC = 0x706449, CONC_D = 0x4e4431, FLOOR = 0x564b35;
const BAND = blend(OLIVE, CONC, 0.3);
// The armoury's walls: the same poured concrete, a grimy foot and stains run down from the top.
const AW = 0x6a5d41, AW_TOP = 0x5f533c, AW_GRIME = 0x463b27, AW_STAIN = 0x564a33, AW_PALE = 0x8a7d5e, AW_MOSS = 0x50502c;
const GALV = 0x5c5a4c, GALV2 = 0x535244, GALV_R = blend(0x5c5a4c, PAL.rust, 0.35);
// What the years left on the hangar's sheets: dull and dark patches, the grime up its foot.
const HG_DULL = blend(GALV, 0x4a4434, 0.5), HG_DARK = blend(GALV2, SOOT2, 0.6), HG_GRIME = 0x463d2c;
const WOOD = PAL.wood, WOOD_D = PAL.woodDark, CRATE = 0x4c5232, CRATE_D = 0x3c4026;
const BAG = 0x7d7048, BAG2 = 0x6c6040, BAG3 = 0x766a46;
const RED = blend(PAL.medRed, 0x6a4a3a, 0.15), PALE = 0xb8b296, YELLOW = blend(PAL.hardHat, 0x6a5a3a, 0.3);
// The fence: dark mesh between pale posts under a pale top rail, so its line reads on the yard.
const MESH = 0x48473e, WIRE = 0x34352f, POST = 0x8e8466, RAIL = 0x7e7c6c, MAST = blend(OD, STEELD, 0.35);

// --- Building blocks (as armor.ts has them) -------------------------------------------------

const bx = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => part(box(w, h, d), c, x, y, z, rx, ry, rz);
const cy = (r: number, h: number, c: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, seg = 8, r2 = r) => part(cyl(r, r2, h, seg), c, x, y, z, rx, ry, rz);
const raw = (geo: THREE.BufferGeometry, color: number): Part => ({ geo, color });

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
// A bar from a to b, t thick (t2 across, if given).
function rod(ax: number, ay: number, az: number, bx2: number, by: number, bz: number, t: number, c: number, t2 = t): Part {
  const d = V(bx2 - ax, by - ay, bz - az), len = d.length();
  const g = box(len, t, t2);
  const q = new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), d.normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(V((ax + bx2) / 2, (ay + by) / 2, (az + bz) / 2), q, V(1, 1, 1)));
  return { geo: g, color: c };
}
// Moves parts built about the origin: tilted (rz, then rx), turned (ry), then set at x, y, z.
function moved(ps: Part[], x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): Part[] {
  const m = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), V(1, 1, 1));
  for (const p of ps) p.geo.applyMatrix4(m);
  return ps;
}
// Turns parts about a pivot (a door on its hinge).
function swing(ps: Part[], px: number, py: number, pz: number, rx: number, ry: number, rz: number): Part[] {
  const m = new THREE.Matrix4().makeTranslation(px, py, pz)
    .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)))
    .multiply(new THREE.Matrix4().makeTranslation(-px, -py, -pz));
  for (const p of ps) p.geo.applyMatrix4(m);
  return ps;
}
// A flat decal of two triangles lying on a top at y.
function topDecal(w: number, d: number, c: number, x: number, y: number, z: number, ry = 0): Part {
  const g = new THREE.PlaneGeometry(w, d); g.deleteAttribute('uv');
  g.rotateX(-PI / 2); g.rotateY(ry); g.translate(x, y + 0.006, z);
  return { geo: g, color: c };
}
// A thin plate standing proud of a face (paint, a streak, a hit): w along, h up, on the face
// whose outward normal is +z (s 1) or -z (s -1) at z, or +x / -x at x (xDecal).
// Its outer face is all that shows, so it is that face alone, two triangles.
function zDecal(w: number, h: number, c: number, x: number, y: number, z: number, s = 1): Part {
  const g = new THREE.PlaneGeometry(w, h); g.deleteAttribute('uv');
  if (s < 0) g.rotateY(PI);
  g.translate(x, y, z + s * 0.012);
  return { geo: g, color: c };
}
function xDecal(w: number, h: number, c: number, x: number, y: number, z: number, s = 1): Part {
  const g = new THREE.PlaneGeometry(w, h); g.deleteAttribute('uv');
  g.rotateY(s < 0 ? -PI / 2 : PI / 2);
  g.translate(x + s * 0.012, y, z);
  return { geo: g, color: c };
}

// A square band w across and h tall round a wall at height y: a box without its top and bottom.
function band(w: number, h: number, c: number, y: number): Part {
  const g = box(w, h, w), idx = g.index!, keep: number[] = [];
  // BoxGeometry's groups run +x, -x, +y, -y, +z, -z.
  for (const gr of g.groups) if (gr.materialIndex !== 2 && gr.materialIndex !== 3) for (let i = gr.start; i < gr.start + gr.count; i++) keep.push(idx.getX(i));
  g.setIndex(keep); g.clearGroups(); g.translate(0, y, 0);
  return { geo: g, color: c };
}
// A pale stencilled number as seven-segment bars about h tall, facing +z at z.
const SEG: Record<string, string> = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g' };
function stencil(txt: string, c: number, x: number, y: number, z: number, h = 0.2): Part[] {
  const out: Part[] = [], w = h * 0.5, t = h * 0.16;
  [...txt].forEach((ch, i) => {
    const cx = x + (i - (txt.length - 1) / 2) * (w + h * 0.25);
    for (const seg of SEG[ch] ?? '') {
      const hz = 'adg'.includes(seg), dx = seg === 'b' || seg === 'c' ? w / 2 : seg === 'e' || seg === 'f' ? -w / 2 : 0;
      const dy = seg === 'a' ? h / 2 : seg === 'd' ? -h / 2 : seg === 'g' ? 0 : seg === 'b' || seg === 'f' ? h / 4 : -h / 4;
      out.push(zDecal(hz ? w : t, hz ? t : h / 2, c, cx + dx, y + dy, z));
    }
  });
  return out;
}
// Parts drawn on a +z face, turned to stand on the +x face at x (read from +x).
const ontoX = (ps: Part[], x: number): Part[] => moved(ps, x, 0, 0, PI / 2);

// A small hash for the scatter of fixed detail.
function hash(i: number, s: number): number {
  let h = (i * 374761393 + s * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// --- The armoury -----------------------------------------------------------------------------

// How tall the blockhouse's walls stand: over a survivor's head, so it reads as a building
// from outside and is looked down into from the camera.
export const ARMOURY_H = 1.7;
// Its footprint, outside, in tiles: long side, short side. Its doorway is the middle tile of a
// long side.
export const ARMOURY_SIZE: [number, number] = [7, 5];

// One tile of the blockhouse's wall, a full tile of poured concrete (so corners need no piece
// of their own and it may face any way): the concrete the dust's colour, a grimy foot splashed
// up unevenly, the olive band it was painted with and a thin pale line over it, a coping on
// top stained and mossed, rain and soot streaks down every face, a cluster of bullet hits on
// one. Tiles are turned by a hash, so the stains fall differently round the building.
export function armouryWall(): Part[] {
  const H = ARMOURY_H, f = 0.512;
  const faces: ((w: number, h: number, c: number, a: number, y: number) => Part)[] = [
    (w, h, c, a, y) => zDecal(w, h, c, a, y, f), (w, h, c, a, y) => zDecal(w, h, c, a, y, -f, -1),
    (w, h, c, a, y) => xDecal(w, h, c, f, y, a), (w, h, c, a, y) => xDecal(w, h, c, -f, y, a, -1),
  ];
  const p: Part[] = [
    bx(1, H, 1, AW, 0, H / 2, 0),
    // The bands round it: their four sides only, as their tops and bottoms are a hair proud of
    // the wall and never show.
    band(1.014, 0.26, AW_GRIME, 0.13),
    band(1.008, 0.42, BAND, 0.56),
    band(1.01, 0.035, darker(BAND, 0.7), 0.79),
    band(1.009, 0.03, AW_PALE, 0.86),
    bx(1.04, 0.09, 1.04, AW_TOP, 0, H + 0.045, 0),
    // The water's line under the coping, darker where it runs off.
    band(1.012, 0.1, AW_STAIN, H - 0.05),
    // Grime on the coping's top: a dark patch, a moss one in a corner, a pale chip.
    topDecal(0.62, 0.5, AW_STAIN, -0.12, H + 0.09, 0.14, 0.3), topDecal(0.2, 0.16, AW_MOSS, 0.32, H + 0.091, -0.34, -0.2),
    topDecal(0.36, 0.05, AW_GRIME, -0.2, H + 0.092, -0.3, 1.1),
    // A chip out of the coping's corner.
    bx(0.16, 0.1, 0.16, CONC_D, 0.46, H + 0.03, -0.46),
  ];
  // On each face: rain or soot run down from the coping, the dirt splashed up the foot.
  faces.forEach((face, k) => {
    for (let i = 0; i < 3; i++) {
      const h = hash(k * 7 + i, 41), a = (hash(k * 7 + i, 42) - 0.5) * 0.8, len = 0.35 + h * 0.6;
      p.push(face(0.05 + hash(k * 7 + i, 43) * 0.06, len, h < 0.3 ? AW_GRIME : AW_STAIN, a, H - 0.08 - len / 2));
    }
    for (let i = 0; i < 2; i++) {
      const h = hash(k * 5 + i, 44), a = (hash(k * 5 + i, 45) - 0.5) * 0.7;
      p.push(face(0.16 + h * 0.2, 0.12 + h * 0.14, AW_GRIME, a, 0.28 + h * 0.06));
    }
  });
  // Bullet hits pocked into one face, the bare concrete pale round them.
  p.push(zDecal(0.2, 0.14, AW_PALE, 0.15, 1.08, f - 0.003));
  [[0.1, 1.15], [0.26, 1.02], [-0.06, 0.96], [0.34, 1.28], [0.18, 0.88]].forEach(([x, y], i) => p.push(zDecal(0.06, 0.06, i % 2 ? INK : AW_GRIME, x, y, f)));
  return p;
}

// A rifle standing in a rack, butt on y = 0, the magazine to +x, about 1 m.
function rifle(): Part[] {
  return [
    bx(0.07, 0.3, 0.035, WOOD, 0, 0.15, 0),
    bx(0.05, 0.42, 0.04, STEELD, 0.005, 0.5, 0),
    bx(0.05, 0.12, 0.03, INK, 0.05, 0.42, 0, 0, 0, -0.25),
    bx(0.022, 0.26, 0.022, INK, 0.0, 0.84, 0),
  ];
}

// A long ammunition crate, w along x, its lid and the yellow bands and stencil line of its
// marking. open: the lid off and the dark inside showing.
function ammoCrate(w: number, open: boolean): Part[] {
  const h = 0.22, d = 0.32, p: Part[] = [
    bx(w, h, d, CRATE, 0, h / 2, 0),
    bx(w + 0.01, 0.03, d + 0.01, CRATE_D, 0, 0.03, 0),
    zDecal(0.06, h - 0.04, YELLOW, -w * 0.3, h / 2, d / 2), zDecal(0.06, h - 0.04, YELLOW, w * 0.3, h / 2, d / 2),
    zDecal(w * 0.3, 0.025, PAINT, 0, h * 0.55, d / 2),
  ];
  if (open) p.push(bx(w - 0.06, 0.012, d - 0.06, INK, 0, h + 0.002, 0));
  else p.push(bx(w + 0.02, 0.035, d + 0.02, CRATE_D, 0, h + 0.017, 0), bx(w * 0.6, 0.006, 0.04, PAINT, 0, h + 0.037, 0));
  return p;
}

// A green ammunition can, about 30 cm.
const ammoCan = (x: number, y: number, z: number, ry = 0, rz = 0): Part[] => moved([
  bx(0.24, 0.15, 0.1, CAN, 0, 0.075, 0), bx(0.25, 0.025, 0.11, darker(CAN, 0.7), 0, 0.16, 0),
  zDecal(0.12, 0.02, YELLOW, 0, 0.09, 0.05),
], x, y, z, ry, 0, rz);

// Everything of the armoury but its wall tiles, centred on the building, the doorway to +x:
// the lintel over the doorway, the steel door hung open off its frame, a bare board over
// it and a red danger plate beside; inside on a concrete floor, two racks of rifles along the
// back wall, a stack of ammunition crates down one side and a shelf of ammunition cans down
// the other, a lamp and a fire extinguisher. Searched: the racks stripped, one thrown over,
// the crates pulled down and opened, the cans emptied over the floor among spent brass and
// papers. The door hangs open either way.
export function armouryProp(open: boolean): Part[] {
  const H = ARMOURY_H, X0 = -1.5, X1 = 1.5, Z1 = 2.5, DX = 2;
  const p: Part[] = [
    // The floor, stained, and the step of the doorway.
    bx(3, 0.03, 5, FLOOR, 0, 0.015, 0),
    bx(1, 0.04, 1, CONC_D, DX, 0.02, 0),
    topDecal(1.1, 0.7, darker(FLOOR, 0.8), -0.3, 0.03, 0.9, 0.4), topDecal(0.6, 0.5, darker(FLOOR, 0.7), 0.6, 0.03, -1.2, -0.3),
    topDecal(0.9, 0.6, MUD, 1.1, 0.03, 0.1, 0.2), topDecal(0.7, 0.5, MUD, DX + 0.15, 0.04, 0.05, -0.2),
    // The lintel carries the wall over the doorway; the steel frame in it.
    bx(1, 0.3, 1, AW, DX, H - 0.15, 0), bx(1.04, 0.09, 1.04, AW_TOP, DX, H + 0.045, 0),
    bx(1.012, 0.1, 1.012, AW_STAIN, DX, H - 0.05, 0), bx(1.014, 0.012, 1.014, AW_GRIME, DX, H - 0.3, 0),
    topDecal(0.5, 0.3, AW_STAIN, DX + 0.1, H + 0.09, 0.15, 0.4),
    ...[-1, 1].map((s) => bx(1.02, 1.42, 0.07, STEELD, DX, 0.71, s * 0.465)),
    bx(0.09, 0.08, 1.0, STEELD, DX + 0.46, 1.42, 0),
    // A board over the doorway, its stencil long gone, and a red danger plate on the wall beside it.
    ...ontoX([bx(1.3, 0.26, 0.03, OD, 0, 1.56, 0), bx(1.32, 0.02, 0.035, darker(OD, 0.6), 0, 1.44, 0), zDecal(0.5, 0.12, RUSTM, 0.35, 1.52, 0.015)], 2.52),
    ...ontoX([bx(0.32, 0.36, 0.02, RED, 0, 0, 0), bx(0.32, 0.08, 0.022, PALE, 0, 0.1, 0), bx(0.18, 0.03, 0.024, INK, 0, -0.06, 0)], 2.515).map((q) => { q.geo.translate(0, 1.05, -0.95); return q; }),
    // A cage lamp over the racks, dead.
    bx(0.06, 0.1, 0.16, STEELD, X0 + 0.04, H - 0.25, 0), bx(0.1, 0.08, 0.12, GLASS, X0 + 0.1, H - 0.3, 0),
  ];
  // The door, hinged on the frame's -z side, hanging open outward and sagging off a hinge.
  const door: Part[] = [
    bx(0.05, 1.36, 0.86, blend(OLIVE, STEELD, 0.3), 0, 0, 0),
    ...[-0.4, 0.4].map((z) => bx(0.07, 1.36, 0.06, OD, 0.01, 0, z)), ...[-0.65, 0, 0.65].map((y) => bx(0.07, 0.06, 0.86, OD, 0.01, y, 0)),
    xDecal(0.5, 0.3, RUSTM, 0.025, -0.48, 0.1), xDecal(0.2, 0.5, RUST2, 0.025, 0.1, -0.25), xDecal(0.06, 0.4, RUSTL, 0.03, 0.4, 0.2),
    bx(0.08, 0.05, 0.12, STEELD, 0.05, 0.02, 0.32),
    ...[[0.1, 0.2], [-0.05, 0.35], [0.2, 0.25], [0.05, -0.15]].map(([z, y]) => xDecal(0.04, 0.04, PAL.steelLit, 0.033, y, z)),
    ...ontoX(stencil('07', PAINT, 0, 0.3, 0, 0.16), 0.035),
  ];
  moved(door, DX + 0.53, 0.72, 0);
  swing(door, DX + 0.53, 0.05, -0.44, 0.07, 0, 0);
  p.push(...swing(door, DX + 0.53, 0, -0.44, 0, 1.95, 0));

  // Two racks along the back wall, each a footboard, a top bar and its ends.
  const racks = [-1.2, 1.2];
  const rack = (z: number): Part[] => [
    bx(0.36, 0.12, 1.8, WOOD_D, X0 + 0.24, 0.06, z),
    bx(0.12, 0.08, 1.8, WOOD, X0 + 0.1, 1.0, z),
    ...[-1, 1].map((s) => bx(0.06, 1.06, 0.06, WOOD_D, X0 + 0.38, 0.53, z + s * 0.88)),
    ...[-1, 1].map((s) => bx(0.3, 0.06, 0.06, WOOD_D, X0 + 0.24, 1.0, z + s * 0.88)),
  ];
  if (!open) {
    for (const z of racks) {
      p.push(...rack(z));
      for (let i = 0; i < 7; i++) p.push(...moved(rifle(), X0 + 0.3, 0.1, z - 0.72 + i * 0.24, 0, 0, 0.2 + (i % 3) * 0.02));
    }
  } else {
    // One rack standing bare, the other thrown over on its face; a rifle's stock snapped off.
    p.push(...rack(racks[0]));
    p.push(...swing(rack(racks[1]), X0 + 0.42, 0, racks[1], 0, 0.15, -1.45));
    p.push(...moved([bx(0.07, 0.3, 0.035, WOOD, 0, 0, 0)], 0.3, 0.03, -0.6, 0.7, 0, PI / 2));
  }

  // The crates down the +z side, and the shelf of cans down the -z side.
  const crate = (x: number, y: number, z: number, ry: number, o = false, rz = 0) => moved(ammoCrate(0.78, o), x, y, z, ry, 0, rz);
  const shelfZ = -Z1 + 0.22;
  p.push(
    bx(1.7, 1.3, 0.04, STEELD, 0.1, 0.65, -Z1 + 0.04),
    ...[-0.75, 0.95].map((x) => bx(0.05, 1.3, 0.36, STEEL, x, 0.65, shelfZ)),
  );
  // The fire extinguisher on the wall by the doorway.
  const ext = [cy(0.07, 0.36, RED, 0, 0.18, 0, 0, 0, 0, 8), cy(0.03, 0.06, INK, 0, 0.39, 0, 0, 0, 0, 5), bx(0.1, 0.02, 0.02, INK, 0.03, 0.4, 0)];
  if (!open) {
    for (const [x, y, ry] of [[-0.35, 0, 0.02], [0.5, 0, -0.03], [-0.35, 0.26, -0.04], [0.5, 0.26, 0.05], [0.05, 0.52, 0.1]]) p.push(...crate(x, y, Z1 - 0.26, ry));
    p.push(...crate(-0.9, 0, Z1 - 0.6, PI / 2 + 0.1));
    for (const y of [0.12, 0.55, 0.98]) {
      p.push(bx(1.7, 0.04, 0.36, STEEL, 0.1, y, shelfZ));
      for (let i = 0; i < 4; i++) p.push(...ammoCan(-0.5 + i * 0.36, y + 0.02, shelfZ, (i % 2) * 0.1));
    }
    p.push(...moved(ext, X1 - 0.12, 0.7, -1.2));
  } else {
    // Crates pulled down and opened, lids thrown aside, one on its side spilling brass; the
    // shelf picked bare, its top board fallen, cans and their lids over the floor.
    p.push(...crate(-0.4, 0, Z1 - 0.28, 0.15, true), ...crate(0.55, 0, Z1 - 0.5, -0.5, true), ...crate(-0.6, 0, 0.9, 1.3, true));
    p.push(...crate(0.6, 0.0, 0.6, 0.4, true, 0), ...moved([bx(0.8, 0.035, 0.34, CRATE_D, 0, 0, 0)], 0.1, 0.05, 1.5, 1.0, 0, 0.15));
    p.push(...moved([bx(0.8, 0.035, 0.34, CRATE_D, 0, 0, 0), bx(0.48, 0.006, 0.04, PAINT, 0, 0.02, 0)], -0.95, 0.04, -0.2, -0.6, 0, -0.08));
    p.push(...moved(ammoCrate(0.78, true), 0.95, 0.16, 1.7, 0.8, PI / 2, 0));
    for (const y of [0.12, 0.55]) p.push(bx(1.7, 0.04, 0.36, STEEL, 0.1, y, shelfZ));
    p.push(bx(1.7, 0.04, 0.36, STEEL, 0.1, 0.8, shelfZ + 0.05, 0.35, 0, 0.2));
    p.push(...ammoCan(-0.55, 0.14, shelfZ, 0.1), ...ammoCan(0.6, 0.57, shelfZ, -0.2));
    for (const [x, z, a] of [[0.3, -1.4, 0.6], [-0.2, -0.9, 2.0], [0.9, -0.6, 1.1], [-0.9, -1.6, 0.3], [0.2, 0.2, 2.6]]) p.push(...ammoCan(x, 0.03, z, a, a > 1.5 ? PI / 2 : 0));
    for (let i = 0; i < 14; i++) p.push(bx(0.05, 0.02, 0.02, 0xa8883c, 1.0 + (hash(i, 1) - 0.5) * 0.8, 0.04, 1.4 + (hash(i, 2) - 0.5) * 0.7, 0, hash(i, 3) * 3, 0));
    for (let i = 0; i < 6; i++) p.push(topDecal(0.18, 0.24, i % 2 ? PALE : 0x9a9478, (hash(i, 4) - 0.5) * 2.2, 0.035 + i * 0.001, (hash(i, 5) - 0.5) * 3.5, hash(i, 6) * 3));
    p.push(...moved(ext, 0.8, 0.07, -0.3, 0.6, 0, PI / 2));
  }
  return p;
}

// --- The hangar -------------------------------------------------------------------------------

export const HANGAR_SIZE: [number, number] = [8, 6];
const HL = 8, HR = 3, HSQ = 0.9, HDW = 1.5, HDH = 2.3;

// Half a barrel of radius r over length len about x = x0, its axis along x, squashed by HSQ:
// theta 0 is the crown, -pi/2 the +z foot and pi/2 the -z foot; a to a + span of it.
function barrel(r: number, len: number, x0: number, c: number, a = -PI / 2, span = PI, seg = 14): Part {
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true, a, span);
  g.deleteAttribute('uv');
  // The cylinder's axis to x, its theta 0 at the crown, theta > 0 down the -z side.
  g.rotateX(-PI / 2); g.rotateY(PI / 2); g.scale(1, HSQ, 1); g.translate(x0, 0, 0);
  return raw(g, c);
}
// The end wall's outline (u across the shed, v up), with the doorway cut from it or not.
function endWall(door: boolean, depth: number): THREE.BufferGeometry {
  const s = new THREE.Shape(), n = 16;
  s.moveTo(-HR, 0);
  if (door) { s.lineTo(-HDW, 0); s.lineTo(-HDW, HDH); s.lineTo(HDW, HDH); s.lineTo(HDW, 0); }
  s.lineTo(HR, 0);
  for (let i = 1; i < n; i++) { const t = i / n * PI; s.lineTo(HR * Math.cos(t), HR * Math.sin(t) * HSQ); }
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 1 });
  g.deleteAttribute('uv');
  g.rotateY(PI / 2);
  return g;
}

// A corrugated half-barrel shed, 8 by 6 tiles and 2.7 high: sixteen sheets lapped along its
// length, a step proud each and a shade apart, some gone to rust, rust run down from the laps,
// the dirt splashed up its foot; concrete kerbs; the +x end a wall with the big doorway, its
// two doors hung open outward on darkness, one swung wide, one ajar; the sheets gone dull in
// patches, rust run down from the laps, soot down the crown from its vents and grime up its
// foot; a dead lamp over the doors, vents on the crown, a cracked apron in front.
export function hangarProp(): Part[] {
  const p: Part[] = [], N = 16, w = HL / N;
  for (let i = 0; i < N; i++) {
    const x = -HL / 2 + (i + 0.5) * w, r = HR + (i % 2) * 0.035;
    const c = hash(i, 7) < 0.2 ? GALV_R : i % 2 ? GALV : GALV2;
    p.push(barrel(r, w + 0.002, x, c));
  }
  // Weathered patches where the galvanising has gone dull and dark, over a sheet or two.
  for (let i = 0; i < 7; i++) {
    const x = -HL / 2 + (0.5 + hash(i, 51) * (N - 1)) * w, a0 = (hash(i, 52) - 0.5) * 2.2, len = 0.3 + hash(i, 53) * 0.45;
    p.push(barrel(HR + 0.04, w * (1 + Math.floor(hash(i, 54) * 2)), x, i % 2 ? HG_DULL : HG_DARK, a0, len, 3));
  }
  // The laps' rust run down the curve from near the crown, on both sides, long and short.
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1, x = -HL / 2 + (1 + Math.floor(hash(i, 1) * (N - 1))) * w + (hash(i, 5) - 0.5) * 0.1, a0 = 0.1 + hash(i, 2) * 0.6, len = 0.25 + hash(i, 3) * 0.9;
    p.push(barrel(HR + 0.05, 0.05 + hash(i, 4) * 0.09, x, i % 4 === 0 ? RUSTL : i % 4 === 1 ? RUSTM : RUST2, side > 0 ? a0 : -a0 - len, len, 3));
  }
  // Soot from the vents, blown down the crown, and run down the sides from the old stove pipe.
  for (const [x, a0, len] of [[-2.2, -0.35, 0.8], [1.6, -0.25, 0.55], [-2.0, 0.3, 0.55]]) p.push(barrel(HR + 0.055, 0.7, x, SOOT2, a0, len, 3), barrel(HR + 0.058, 0.32, x + 0.1, SOOT, a0 + 0.1, len * 0.7, 3));
  // The dirt up the foot of both sides, higher in places, then the grime above it, the kerbs.
  p.push(barrel(HR + 0.045, HL, 0, MUD, PI / 2 - 0.16, 0.16, 2), barrel(HR + 0.045, HL, 0, MUD, -PI / 2, 0.16, 2));
  for (let i = 0; i < N; i++) for (const side of [-1, 1]) {
    const x = -HL / 2 + (i + 0.5) * w, h = 0.18 + hash(i * 2 + (side > 0 ? 1 : 0), 55) * 0.3;
    p.push(barrel(HR + 0.047, w + 0.01, x, hash(i, 56 + side) < 0.5 ? HG_GRIME : darker(MUD, 0.8), side > 0 ? PI / 2 - 0.16 - h : -PI / 2 + 0.16, h, 2));
  }
  p.push(...[-1, 1].map((s) => bx(HL + 0.2, 0.16, 0.3, CONC_D, 0, 0.08, s * (HR - 0.02))));
  // The ends: the rear whole, the front round its doorway; the darkness behind the doors.
  p.push(raw(endWall(false, 0.1).translate(-HL / 2 - 0.02, 0, 0), GALV2));
  p.push(raw(endWall(true, 0.1).translate(HL / 2 - 0.08, 0, 0), GALV));
  p.push(bx(1.6, HDH, HDW * 2, INK, HL / 2 - 0.85, HDH / 2, 0));
  // The end's sheets' laps, standing ribs.
  for (const z of [-2.3, -1.9, 1.9, 2.3]) {
    const top = Math.sqrt(HR * HR - z * z) * HSQ;
    p.push(bx(0.04, top - 0.05, 0.05, GALV2, HL / 2 + 0.03, (top - 0.05) / 2, z));
  }
  p.push(bx(0.04, 0.05, 2 * HR - 0.4, GALV2, HL / 2 + 0.03, 2.5, 0));
  // Rust down the front from the header.
  p.push(xDecal(0.3, 0.6, RUST2, HL / 2 + 0.02, 1.0, -2.1), xDecal(0.12, 0.9, RUSTL, HL / 2 + 0.02, 1.2, 2.05), xDecal(0.9, 0.15, RUSTM, HL / 2 + 0.02, 0.2, 2.2));
  p.push(xDecal(HR * 2 - 0.3, 0.35, HG_GRIME, HL / 2 + 0.02, 0.2, 0), xDecal(0.5, 0.4, SOOT2, HL / 2 + 0.025, 2.4, -0.8), xDecal(0.08, 0.7, RUST2, HL / 2 + 0.025, 1.9, 1.2));
  p.push(xDecal(HR * 2 - 0.3, 0.3, HG_GRIME, -HL / 2 - 0.03, 0.18, 0, -1), xDecal(0.1, 0.9, RUST2, -HL / 2 - 0.03, 1.5, -0.9, -1), xDecal(0.6, 0.5, HG_DARK, -HL / 2 - 0.03, 1.6, 0.7, -1));
  // The door posts, the header, a dead lamp over them.
  p.push(...[-1, 1].map((s) => bx(0.12, HDH, 0.12, STEELD, HL / 2 + 0.04, HDH / 2, s * (HDW + 0.05))));
  p.push(bx(0.14, 0.16, HDW * 2 + 0.3, STEELD, HL / 2 + 0.05, HDH + 0.06, 0));
  p.push(bx(0.16, 0.08, 0.26, STEELD, HL / 2 + 0.1, HDH + 0.22, 0), bx(0.12, 0.06, 0.18, GLASS, HL / 2 + 0.12, HDH + 0.16, 0));
  // The doors: ribbed plate, a Z of bracing, rust along the bottom, each hinged on its post.
  const leaf = (s: number): Part[] => [
    bx(0.06, HDH - 0.06, HDW, blend(GALV, OLIVE, 0.45), 0, 0, 0),
    ...[-0.5, 0, 0.5].map((z) => bx(0.1, HDH - 0.06, 0.05, darker(blend(GALV, OLIVE, 0.45), 0.8), 0.02, 0, z * HDW * 0.9)),
    bx(0.1, 0.08, HDW, OD, 0.03, HDH / 2 - 0.12, 0), bx(0.1, 0.08, HDW, OD, 0.03, -HDH / 2 + 0.15, 0),
    rod(0.07, -HDH / 2 + 0.2, s * HDW * 0.44, 0.07, HDH / 2 - 0.16, -s * HDW * 0.44, 0.07, OD, 0.05),
    xDecal(HDW, 0.25, RUSTM, 0.06, -HDH / 2 + 0.16, 0), xDecal(0.15, 0.5, RUST2, 0.06, 0.2, s * 0.3),
  ];
  const hy = HDH / 2 + 0.01, hx = HL / 2 + 0.06;
  p.push(...swing(moved(leaf(1), hx, hy, -HDW / 2), hx, 0, -HDW, 0, 1.25, 0));
  p.push(...swing(moved(leaf(-1), hx, hy, HDW / 2), hx, 0, HDW, 0, -0.32, 0));
  // Vents on the crown.
  for (const x of [-2.2, 1.6]) p.push(cy(0.13, 0.36, GALV2, x, HR * HSQ + 0.1, 0, 0, 0, 0, 8), cy(0.2, 0.06, STEELD, x, HR * HSQ + 0.3, 0, 0, 0, 0, 8));
  // The apron: cracked slabs, an oil stain, a drift of dirt against the foot.
  p.push(bx(2.2, 0.05, 6.2, CONC, HL / 2 + 1.1, 0.025, 0));
  p.push(topDecal(2.2, 0.02, CONC_D, HL / 2 + 1.1, 0.05, -1.5), topDecal(2.2, 0.02, CONC_D, HL / 2 + 1.1, 0.05, 1.6));
  p.push(rod(HL / 2 + 0.6, 0.056, 0.4, HL / 2 + 1.6, 0.056, -0.5, 0.025, INK, 0.012), rod(HL / 2 + 1.6, 0.056, -0.5, HL / 2 + 2.1, 0.056, -0.4, 0.02, INK, 0.012));
  p.push(topDecal(0.9, 0.7, SOOT2, HL / 2 + 1.0, 0.05, 0.6, 0.5), topDecal(0.5, 0.4, SOOT, HL / 2 + 1.2, 0.051, 0.8, 0.2));
  p.push(topDecal(2.2, 0.5, MUD, HL / 2 + 1.1, 0.052, -2.8, 0), topDecal(0.8, 0.9, MUD, HL / 2 + 1.6, 0.052, 2.6, 0.3));
  return p;
}

// --- The watchtower --------------------------------------------------------------------------

export const TOWER_SIZE: [number, number] = [2, 2];
const TP = 2.55;

// A guard tower on four legs of olive-painted steel braced in X's on concrete feet, a ladder up
// the back to a plank deck; on it a box of plywood half walls, sandbags along the front's
// sill, corner posts and a sloped tin roof, a tarp hanging out of one side; on the roof's
// front corner a searchlight on its yoke, dead, its glass cracked, its cable hanging.
export function watchtowerProp(): Part[] {
  const LEG = blend(OD, STEELD, 0.35), PLY = blend(FADED, WOOD, 0.25), PLY_D = darker(PLY, 0.75);
  const p: Part[] = [];
  const at = (y: number) => 0.82 - (0.82 - 0.62) * (y / TP);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    p.push(bx(0.28, 0.14, 0.28, CONC, sx * 0.82, 0.07, sz * 0.82));
    p.push(rod(sx * 0.82, 0.1, sz * 0.82, sx * 0.62, TP, sz * 0.62, 0.1, LEG));
  }
  // The bracing: an X on each face between the ties, the ties.
  const lv = [0.25, 1.35, TP - 0.08];
  for (let f = 0; f < 4; f++) {
    const face = (a: number, y: number): [number, number, number] => {
      const r = at(y), s = f % 2 ? 1 : -1;
      return f < 2 ? [s * r, y, a * r] : [a * r, y, s * r];
    };
    for (let k = 0; k < 2; k++) {
      const [y0, y1] = [lv[k], lv[k + 1]];
      p.push(rod(...face(-1, y0), ...face(1, y1), 0.045, LEG), rod(...face(1, y0), ...face(-1, y1), 0.045, LEG));
    }
    p.push(rod(...face(-1, lv[1]), ...face(1, lv[1]), 0.06, LEG));
  }
  // The deck, its joists, the hatch.
  p.push(bx(1.6, 0.1, 1.6, WOOD, 0, TP + 0.05, 0), ...[-1, 1].flatMap((s) => [bx(1.66, 0.14, 0.08, WOOD_D, 0, TP, s * 0.8), bx(0.08, 0.14, 1.66, WOOD_D, s * 0.8, TP, 0)]));
  p.push(bx(0.44, 0.012, 0.44, INK, -0.45, TP + 0.105, -0.2));
  // The ladder up the back.
  p.push(...[-1, 1].map((s) => rod(-1.0, 0, s * 0.2, -0.86, TP + 0.6, s * 0.2, 0.05, LEG)));
  for (let i = 1; i < 10; i++) { const y = i * 0.3, x = -1.0 + 0.14 * y / (TP + 0.6); p.push(bx(0.04, 0.035, 0.4, STEEL, x, y, 0)); }
  // The box: half walls, a sill, corner posts, the roof.
  const y0 = TP + 0.1, wh = 0.85;
  p.push(bx(0.06, wh, 1.5, PLY, 0.72, y0 + wh / 2, 0), bx(0.06, wh, 1.5, PLY, -0.72, y0 + wh / 2, 0.0));
  p.push(...[-1, 1].map((s) => bx(1.5, wh, 0.06, PLY, 0, y0 + wh / 2, s * 0.72)));
  p.push(...[-1, 1].flatMap((s) => [bx(0.1, 0.05, 1.56, PLY_D, s * 0.72, y0 + wh, 0), bx(1.56, 0.05, 0.1, PLY_D, 0, y0 + wh, s * 0.72)]));
  p.push(...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => bx(0.08, 1.45, 0.08, WOOD_D, sx * 0.72, y0 + 0.72, sz * 0.72))));
  p.push(zDecal(0.4, 0.5, RUST2, 0.3, y0 + 0.35, 0.75), xDecal(0.5, 0.2, PLY_D, 0.75, y0 + 0.15, -0.3));
  p.push(...ontoX(stencil('2', PAINT, 0, y0 + 0.45, 0, 0.3), 0.756));
  // Sandbags along the front's sill.
  for (let i = 0; i < 4; i++) p.push(part(cyl(0.12, 0.12, 0.36, 6), [BAG, BAG2, BAG3][i % 3], 0.74, y0 + wh + 0.08, -0.54 + i * 0.36, 0, PI / 2 + (i % 2 - 0.5) * 0.12, PI / 2, 0.6, 1, 1));
  // The tarp hung out of the +z side.
  p.push(bx(0.6, 0.62, 0.025, OLIVE, -0.25, y0 + 0.55, 0.78, 0.15, 0, 0.08), bx(0.25, 0.3, 0.025, OD, 0.15, y0 + 0.32, 0.8, 0.25, 0, -0.2));
  // The roof, sloping to the back, rust on it.
  const ry = y0 + 1.48;
  p.push(bx(1.95, 0.06, 1.95, GALV, 0, ry, 0, 0, 0, 0.1), bx(1.97, 0.04, 0.06, GALV2, 0.05, ry + 0.05, -0.6, 0, 0, 0.1), bx(1.97, 0.04, 0.06, GALV2, 0.05, ry + 0.05, 0.6, 0, 0, 0.1));
  p.push(topDecal(0.8, 0.6, RUST2, -0.4, ry + 0.01, 0.3, 0.3), topDecal(0.5, 0.4, RUSTL, 0.5, ry + 0.09, -0.4, -0.2));
  // The searchlight on the front corner: a yoke, the drum tipped down, its glass cracked.
  const light: Part[] = [
    cy(0.18, 0.36, STEELD, 0, 0, 0, 0, 0, PI / 2, 10, 0.2),
    cy(0.16, 0.03, GLASS, 0.19, 0, 0, 0, 0, PI / 2, 10),
    rod(0.205, 0.12, -0.05, 0.205, -0.1, 0.08, 0.02, PALE, 0.006), rod(0.205, 0.02, 0.1, 0.205, -0.05, -0.12, 0.02, PALE, 0.006),
    cy(0.06, 0.12, STEELD, -0.22, 0, 0, 0, 0, PI / 2, 6),
  ];
  p.push(bx(0.06, 0.24, 0.5, STEELD, 0.72, ry + 0.17, 0.55), bx(0.08, 0.08, 0.08, STEELD, 0.72, ry + 0.07, 0.55));
  p.push(...moved(light, 0.82, ry + 0.25, 0.55, 0.3, 0, -0.45));
  p.push(rod(0.6, ry + 0.2, 0.55, 0.78, ry - 0.6, 0.72, 0.025, INK), rod(0.78, ry - 0.6, 0.72, 0.72, y0 + 0.1, 0.78, 0.025, INK));
  return p;
}

// --- Sandbags and the fence: tiles that join ------------------------------------------------

// Which neighbours a wall tile joins, as bits: +x (east) 1, +y (south, +z) 2, -x 4, -y 8.
export const E = 1, S = 2, W = 4, N = 8;
export function wallMask(same: (dx: number, dy: number) => boolean): number {
  return (same(1, 0) ? E : 0) | (same(0, 1) ? S : 0) | (same(-1, 0) ? W : 0) | (same(0, -1) ? N : 0);
}
// For the instanced way terrain.ts lays walls: whether a tile with these neighbours takes the
// corner piece, and the heading (writeMatrix's) that turns the run or the corner to them. The
// run lies along x at heading 0; the corner's arms go to +x and +z at heading 0.
export function wallHeading(mask: number): { corner: boolean; heading: number } {
  if (mask === (E | S)) return { corner: true, heading: 0 };
  if (mask === (S | W)) return { corner: true, heading: PI / 2 };
  if (mask === (W | N)) return { corner: true, heading: PI };
  if (mask === (N | E)) return { corner: true, heading: -PI / 2 };
  return { corner: false, heading: mask & (E | W) || !(mask & (N | S)) ? 0 : PI / 2 };
}
// Arm k's direction (E, S, W, N) as a heading: the arm built along +x is turned to it.
const ARMS: [number, number][] = [[E, 0], [S, PI / 2], [W, PI], [N, -PI / 2]];
const turned = (ps: Part[], heading: number) => moved(ps, 0, 0, 0, -heading);

// A sandbag lying along x: a squat six-sided lozenge, 0.31 by 0.26 by 0.15, a little short of
// the third of a tile it is laid at so the seams between bags show dark.
function bag(x: number, y: number, z: number, c: number, ry = 0): Part {
  return part(cyl(0.13, 0.13, 0.31, 6), c, x, y, z, 0, ry, PI / 2, 0.58, 1, 1);
}
// Its colour and a little turn, from where it lies along its run (the same for the bag two
// tiles share at their edge, so it is drawn twice in one place and not two ways).
const bagLook = (d: number, k: number): [number, number] => {
  const h = hash(Math.round(Math.abs(d) * 6) + k * 7, 11);
  return [[BAG, BAG2, BAG3, lighter(BAG, 1.05), darker(BAG2, 0.85)][Math.floor(h * 5)], (hash(Math.round(Math.abs(d) * 6) + k * 7, 12) - 0.5) * 0.22];
};
const COURSE = [0.075, 0.21, 0.345, 0.48];
// One arm of sandbags from the tile's middle to its +x edge: four courses, the bottom two bags
// deep, bonded so a run's courses lap.
function sandbagArm(): Part[] {
  const p: Part[] = [];
  COURSE.forEach((y, k) => {
    const at = k % 2 ? [1 / 6, 1 / 2] : [1 / 3];
    for (const d of at) for (const z of k === 0 ? [-0.13, 0.13] : [0]) {
      const [c, r] = bagLook(d, k + (z > 0 ? 4 : 0));
      p.push(bag(d, y, z, c, r));
    }
  });
  return p;
}
// A tile of sandbag wall joining the neighbours in mask: an arm to each, and a bag in the
// middle of the courses that would leave it open. Low, about 0.56 (waist high): cover.
export function sandbagTile(mask: number): Part[] {
  const p: Part[] = [];
  for (const [bit, h] of ARMS) if (mask & bit) p.push(...turned(sandbagArm(), h));
  const along = mask & (E | W) || !(mask & (N | S)) ? 0 : PI / 2;
  [0, 2].forEach((k) => {
    for (const z of k === 0 ? [-0.13, 0.13] : [0]) {
      const [c, r] = bagLook(0, k + (z > 0 ? 4 : 0));
      p.push(...turned([bag(0, COURSE[k], z, c, r)], along));
    }
  });
  if (!mask) p.push(bag(0, COURSE[1], 0, BAG2, 0.3));
  return p;
}
export const sandbagRun = () => sandbagTile(E | W);
export const sandbagCorner = () => sandbagTile(E | S);

// The chain link of a panel from x0 to x1, y0 to y1 at z = 0: wires crossing in diamonds a
// third of a tile wide, so panels side by side carry the pattern on.
function chainLink(x0: number, x1: number, y0: number, y1: number): Part[] {
  const p: Part[] = [], a = 0.5, pitch = 1 / 3, t = 0.028;
  const reach = a * (y1 - y0);
  for (const sg of [1, -1]) for (let k = Math.floor((x0 - reach) / pitch) - 1; k * pitch <= x1 + reach + pitch; k++) {
    const c = k * pitch;
    // x(y) = c + sg a (y - y0), clipped to the panel.
    let ta = y0, tb = y1;
    const ya = y0 + (x0 - c) / (sg * a), yb = y0 + (x1 - c) / (sg * a);
    ta = Math.max(ta, Math.min(ya, yb)); tb = Math.min(tb, Math.max(ya, yb));
    if (tb - ta < 0.04) continue;
    p.push(wire(c + sg * a * (ta - y0), ta, c + sg * a * (tb - y0), tb, t, MESH));
  }
  return p;
}
// A wire of the chain link from (ax, ay) to (bx, by) in the panel's plane (z = 0), t wide: a
// strip each side, 0.01 out, as thin a box would show (its ends and edges are under a pixel).
function wire(ax: number, ay: number, bx2: number, by: number, t: number, c: number): Part {
  const dx = bx2 - ax, dy = by - ay, l = Math.hypot(dx, dy), nx = -dy / l * t / 2, ny = dx / l * t / 2, z = 0.01;
  const q = [ax - nx, ay - ny, bx2 - nx, by - ny, bx2 + nx, by + ny, ax + nx, ay + ny];
  const v = (i: number, zz: number) => [q[i * 2], q[i * 2 + 1], zz];
  const g = new THREE.BufferGeometry();
  // Wound to face +z on the front and -z on the back.
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    ...v(0, z), ...v(1, z), ...v(2, z), ...v(0, z), ...v(2, z), ...v(3, z),
    ...v(0, -z), ...v(2, -z), ...v(1, -z), ...v(0, -z), ...v(3, -z), ...v(2, -z),
  ]), 3));
  return { geo: g, color: c };
}
const FY0 = 0.06, FY1 = 1.5, FTOP = 1.82;
// A coil of barbed wire along x over x0..x1 at height y: rings a little askew.
function coil(x0: number, x1: number, y: number, n: number): Part[] {
  const p: Part[] = [];
  for (let i = 0; i < n; i++) {
    const x = x0 + (i + 0.5) * (x1 - x0) / n;
    p.push(part(torus(0.15, 0.012, 3, 6), WIRE, x, y, 0, 0, PI / 2 + (i % 2 ? 0.35 : -0.35), 0));
  }
  return p;
}
// One arm of fence from the post in the tile's middle to its +x edge: the chain link, the top
// rail, the bottom wire, the barbed strands on the post's Y and the coil between them. Lean, as
// the base has about a hundred tiles of it: a strand each side of the Y and a ring of the coil.
function fenceArm(): Part[] {
  return [
    ...chainLink(0.06, 0.5, FY0, FY1),
    rod(0.05, FY1, 0, 0.5, FY1, 0, 0.06, RAIL, 0.06),
    rod(0.05, FY0 + 0.02, 0, 0.5, FY0 + 0.02, 0, 0.025, WIRE),
    ...[-1, 1].map((s) => rod(0.05, FTOP, s * 0.2, 0.5, FTOP - 0.03, s * 0.2, 0.026, WIRE)),
    ...coil(0.06, 0.5, 1.72, 1),
  ];
}
// The concrete post in the middle, with its Y of barbed-wire arms.
function fencePost(): Part[] {
  return [
    bx(0.14, 1.6, 0.14, POST, 0, 0.8, 0),
    bx(0.15, 0.2, 0.15, CONC_D, 0, 0.1, 0),
    ...[-1, 1].map((s) => rod(0, 1.55, 0, 0, FTOP + 0.04, s * 0.22, 0.06, STEELD)),
    zDecal(0.05, 0.4, RUST2, 0.02, 1.35, 0.065),
  ];
}
// A tile of chain-link fence joining the neighbours in mask, about 1.9 to the wire's top.
export function fenceTile(mask: number): Part[] {
  const p = fencePost();
  for (const [bit, h] of ARMS) if (mask & bit) p.push(...turned(fenceArm(), h));
  return p;
}
export const fenceRun = () => fenceTile(E | W);
export const fenceCorner = () => fenceTile(E | S);
// A run's tile torn down: the post snapped at the foot and leaning out, one side's chain link
// peeled off its rail and lying on the ground, the other sagging out of its frame, the coil
// dragged down into the grass. Still a run along x, joining E and W.
export function fenceTorn(): Part[] {
  const p: Part[] = [bx(0.15, 0.25, 0.15, CONC_D, 0, 0.12, 0), bx(0.1, 0.06, 0.1, POST, 0.02, 0.27, 0.01, 0.3, 0, 0.2)];
  p.push(...swing(fencePost().slice(0, 1), 0, 0.2, 0, 0.5, 0, 0.12));
  // East: the panel down flat on the ground outside the line, its rail bent over it.
  p.push(...swing(chainLink(0.02, 0.5, FY0, FY1 - 0.1), 0, 0.03, 0, 1.48, 0, 0));
  p.push(rod(0.0, 0.05, 1.35, 0.5, 0.25, 1.5, 0.05, RAIL), rod(0.5, 0.25, 1.5, 0.55, FY1, 0.05, 0.05, RAIL));
  // West: sagging out from its foot, the rail torn off its post.
  p.push(...swing(turned(chainLink(0.06, 0.5, FY0, FY1 - 0.05), PI), -0.5, 0, 0, 0.45, 0, 0));
  p.push(rod(-0.5, FY1, 0, -0.2, 0.55, 0.65, 0.05, RAIL));
  // The coil and the strands dragged down.
  p.push(...coil(-0.4, 0.45, 0.12, 3).map((q) => { q.geo.translate(0, 0, 0.55); return q; }));
  p.push(rod(-0.5, FTOP - 0.03, 0.2, 0.1, 0.05, 0.95, 0.026, WIRE), rod(0.5, FTOP - 0.03, -0.2, 0.05, 0.08, 0.8, 0.026, WIRE), rod(-0.5, 1.68, -0.12, 0.3, 0.06, 0.4, 0.026, WIRE));
  return p;
}

// --- The gate --------------------------------------------------------------------------------

// The guard hut, a 1-tile sentry box: a concrete plinth, olive steel walls, windows all round
// (dark glass, the road side's broken), a red and pale band round the roof's edge, a lamp,
// the door on its back.
export function guardHut(): Part[] {
  const HUT = blend(FADED, CONC, 0.2), HUT_D = darker(HUT, 0.72), p: Part[] = [
    bx(1.0, 0.12, 1.0, CONC_D, 0, 0.06, 0),
    bx(0.9, 0.95, 0.9, HUT, 0, 0.595, 0),
    bx(0.92, 0.04, 0.92, HUT_D, 0, 1.06, 0),
    bx(0.84, 0.56, 0.84, GLASS, 0, 1.36, 0),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => bx(0.08, 0.6, 0.08, HUT_D, sx * 0.42, 1.36, sz * 0.42))),
    ...[-1, 1].flatMap((s) => [bx(0.04, 0.56, 0.05, HUT_D, s * 0.43, 1.36, 0), bx(0.05, 0.56, 0.04, HUT_D, 0, 1.36, s * 0.43)]),
    bx(0.92, 0.1, 0.92, HUT, 0, 1.69, 0),
    bx(1.1, 0.07, 1.1, OD, 0, 1.775, 0),
    // The broken pane, the shards on the sill.
    bx(0.3, 0.26, 0.02, INK, 0.2, 1.3, 0.425), bx(0.12, 0.012, 0.06, PALE, 0.22, 1.09, 0.48, 0, 0.5, 0),
    // The door on the back, its handle; grime and rust.
    zDecal(0.5, 0.88, HUT_D, -0.05, 0.58, -0.45, -1), zDecal(0.42, 0.8, darker(HUT, 0.9), -0.05, 0.6, -0.462, -1), bx(0.08, 0.03, 0.04, STEELD, 0.14, 0.6, -0.48),
    ...[1, -1].map((s) => zDecal(0.9, 0.18, MUD, 0, 0.21, s * 0.45, s)),
    xDecal(0.2, 0.5, RUST2, 0.45, 0.6, 0.2), xDecal(0.9, 0.18, MUD, 0.45, 0.21, 0), xDecal(0.9, 0.18, MUD, -0.45, 0.21, 0, -1),
    ...ontoX(stencil('3', PAINT, 0, 0.7, 0, 0.24), 0.455),
    // A lamp on the roof, a vent.
    cy(0.06, 0.12, STEELD, 0.3, 1.87, 0.3, 0, 0, 0, 6), cy(0.07, 0.05, GLASS, 0.3, 1.95, 0.3, 0, 0, 0, 6),
    cy(0.04, 0.2, STEELD, -0.3, 1.9, -0.25, 0, 0, 0, 5),
  ];
  // The band round the roof's edge, red and pale.
  for (let side = 0; side < 4; side++) for (let i = 0; i < 5; i++) {
    const t = -0.44 + i * 0.22, c = (i + side) % 2 ? PALE : RED;
    p.push(...turned([bx(0.22, 0.075, 0.02, c, t, 1.775, 0.56)], side * PI / 2));
  }
  return p;
}

// The barrier on its post (the post at the origin, the arm to +z): an olive pedestal and its
// counterweight, the arm snapped a little past the pivot so the stub has sprung up, the rest
// of it lying across the road in red and pale, its rest fork knocked crooked at the far side,
// a stop plate on the post.
export function barrierArm(): Part[] {
  const stripe = (len: number, n: number): Part[] => Array.from({ length: n }, (_, i) => bx(0.1, 0.1, len / n, i % 2 ? PALE : RED, 0, 0, (i + 0.5) * len / n));
  const p: Part[] = [
    bx(0.32, 0.12, 0.32, CONC_D, 0, 0.06, 0),
    bx(0.24, 0.8, 0.24, OLIVE, 0, 0.52, 0), bx(0.26, 0.06, 0.26, OD, 0, 0.9, 0),
    zDecal(0.12, 0.3, RUST2, 0.04, 0.5, 0.12),
    cy(0.09, 0.32, STEELD, 0, 0.98, 0, 0, 0, PI / 2, 8),
    // The counterweight, behind.
    ...moved([bx(0.1, 0.1, 0.5, RED, 0, 0, -0.25), bx(0.2, 0.26, 0.26, CONC, 0, 0, -0.55)], 0, 0.98, 0, 0, -0.42),
    // The stub, sprung up, its end splintered.
    ...moved([...stripe(0.72, 3), rod(0, 0.03, 0.72, 0.02, 0.05, 0.84, 0.03, PALE), rod(0, -0.03, 0.72, -0.03, -0.02, 0.8, 0.03, RED)], 0.0, 0.98, 0.0, 0, -0.42),
    // The stop plate on the post's road side.
    ...moved([cy(0.17, 0.02, RED, 0, 0, 0, PI / 2, 0, 0, 8), bx(0.22, 0.06, 0.024, PALE, 0, 0, 0)], 0.13, 0.62, 0.06, PI / 2, 0, 0),
  ];
  // The rest of the arm on the road, and the fork it rested in.
  p.push(...moved(stripe(2.6, 10), 0.22, 0.05, 1.0, -0.18));
  p.push(...moved([bx(0.08, 0.7, 0.08, OLIVE, 0, 0.35, 0), rod(0, 0.7, 0, -0.1, 0.85, 0, 0.04, STEELD), rod(0, 0.7, 0, 0.1, 0.85, 0, 0.04, STEELD)], 0.15, 0, 3.75, 0, 0.25, 0.15));
  // Splinters by the break, dirt on the arm.
  p.push(bx(0.08, 0.02, 0.04, PALE, 0.05, 0.02, 0.92, 0, 0.6, 0), bx(0.06, 0.02, 0.04, RED, -0.1, 0.02, 0.85, 0, 1.4, 0));
  return p;
}

// --- The helipad and its windsock -------------------------------------------------------------

export const HELIPAD_SIZE = 6;
// The pad laid on the yard: cracked slabs, a few gone to the dirt, weeds in the joins; a
// broken ring of faded paint, an H, dead lamps at its corners. Flat, walked over.
export function helipadMarks(): Part[] {
  const p: Part[] = [], s = 1.5, n = 4, PAD = 0x5c5139;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if ((i === 0 && j === 3) || (i === 3 && j === 1)) continue;
    const x = -HELIPAD_SIZE / 2 + (i + 0.5) * s, z = -HELIPAD_SIZE / 2 + (j + 0.5) * s, h = hash(i * 4 + j, 21);
    p.push(bx(s - 0.05, 0.04, s - 0.05, h < 0.3 ? darker(PAD, 0.9) : h < 0.6 ? PAD : blend(PAD, 0x6a5e44, 0.5), x, 0.02, z, 0, (h - 0.5) * 0.02, 0));
  }
  // The broken slabs: a lip of concrete each and dirt where they were.
  p.push(bx(0.6, 0.04, 0.5, darker(PAD, 0.85), -2.0, 0.02, 2.5, 0, 0.4, 0.06), bx(0.5, 0.04, 0.35, PAD, 2.3, 0.02, -0.6, 0, -0.3, -0.05));
  const paint = blend(PAINT, PAD, 0.5), y = 0.045;
  for (const [a0, len] of [[0.2, 1.1], [1.5, 1.4], [3.1, 0.9], [4.25, 1.6]]) {
    const g = new THREE.RingGeometry(2.25, 2.5, Math.max(3, Math.round(len * 8)), 1, a0, len);
    g.deleteAttribute('uv'); g.rotateX(-PI / 2); g.translate(0, y, 0);
    p.push(raw(g, paint));
  }
  p.push(topDecal(0.32, 2.0, paint, -0.6, y - 0.006, 0), topDecal(0.32, 1.2, paint, 0.6, y - 0.006, 0.4), topDecal(0.32, 0.5, paint, 0.6, y - 0.006, -0.78), topDecal(1.0, 0.3, paint, 0, y - 0.006, 0));
  // Paint worn through, oil, cracks.
  p.push(topDecal(0.5, 0.4, PAD, 0.5, y - 0.004, 0.2, 0.4), topDecal(0.7, 0.4, PAD, -2.3, y - 0.004, 0.9, 0.9), topDecal(0.9, 0.6, SOOT2, 0.8, y + 0.001, -1.2, 0.6));
  p.push(rod(-2.6, y + 0.002, -1.1, -0.6, y + 0.002, -1.6, 0.02, INK, 0.012), rod(1.0, y + 0.002, 1.2, 2.7, y + 0.002, 2.1, 0.02, INK, 0.012));
  for (const [x, z] of [[-1.5, 0.75], [0, -1.5], [1.5, 1.5], [-0.75, -3.0]]) p.push(bx(0.08, 0.06, 0.04, 0x6c7a3a, x, 0.06, z, 0, 0.5, 0), bx(0.06, 0.08, 0.04, PAL.grass, x + 0.05, 0.06, z + 0.03, 0, 1.2, 0.3));
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    p.push(cy(0.08, 0.06, STEELD, sx * 2.85, 0.06, sz * 2.85, 0, 0, 0, 6), cy(0.05, 0.04, sx === 1 && sz === 1 ? INK : 0x6a5a30, sx * 2.85, 0.1, sz * 2.85, 0, 0, 0, 6));
  }
  return p;
}

// A windsock on its pole, the pole at the origin: a guyed steel pole, the hoop at its head and
// the sock hanging off it in faded hi-vis orange and pale bands, torn at the tail.
export function windsock(): Part[] {
  const top = 3.2, sock = [PAL.hiVis, PALE, PAL.hiVis].map((c) => blend(c, DUST, 0.15));
  const p: Part[] = [
    bx(0.3, 0.1, 0.3, CONC_D, 0, 0.05, 0),
    cy(0.04, top, STEEL, 0, top / 2, 0, 0, 0, 0, 6),
    ...[0, 1, 2].map((i) => rod(0, top * 0.6, 0, Math.cos(i * 2.1) * 1.0, 0.02, Math.sin(i * 2.1) * 1.0, 0.015, WIRE)),
    bx(0.3, 0.04, 0.04, STEELD, 0.15, top, 0),
  ];
  // The sock, built along +x from the hoop, then hung at a droop.
  const s: Part[] = [part(torus(0.15, 0.02, 3, 10), STEELD, 0, 0, 0, 0, PI / 2, 0)];
  const r = [0.15, 0.125, 0.1, 0.08], len = 0.32;
  for (let i = 0; i < 3; i++) {
    const g = new THREE.CylinderGeometry(r[i + 1], r[i], len, 8, 1, i < 2);
    g.deleteAttribute('uv'); g.rotateZ(-PI / 2); g.translate(0.02 + (i + 0.5) * len, 0, 0);
    s.push(raw(g, sock[i]));
  }
  // The torn tail: strips hanging off the last band.
  s.push(bx(0.24, 0.015, 0.05, sock[2], 1.08, -0.04, 0.03, 0, 0.2, -0.4), bx(0.18, 0.015, 0.04, sock[1], 1.06, 0.02, -0.04, 0, -0.3, -0.2));
  p.push(...moved(s, 0.3, top, 0, 0.5, 0, -0.4));
  return p;
}

// --- The yard's loose kit (dressing: none of it solid) ----------------------------------------

// Ammunition crates stacked on a pallet, a fourth tier half on, one crate down on the ground
// with its lid off.
export function ammoStack(): Part[] {
  const p: Part[] = [bx(1.3, 0.1, 1.05, WOOD_D, 0, 0.05, 0), ...[-0.45, 0, 0.45].map((z) => bx(1.3, 0.03, 0.12, WOOD, 0, 0.115, z))];
  const at = (x: number, y: number, z: number, ry: number, open = false) => p.push(...moved(ammoCrate(0.62, open), x, y, z, ry));
  for (const [x, z] of [[-0.3, -0.3], [-0.3, 0.05], [-0.3, 0.4], [0.33, -0.3], [0.33, 0.05], [0.33, 0.4]]) at(x, 0.13, z, (hash(x * 9 + z * 5 | 0, 2) - 0.5) * 0.06);
  for (const [x, z] of [[-0.3, -0.15], [-0.3, 0.2], [0.33, -0.15]]) at(x, 0.385, z, (hash(x * 7 + z * 3 | 0, 3) - 0.5) * 0.1);
  at(-0.25, 0.64, 0.02, 0.2);
  at(0.95, 0, 0.75, 0.9, true);
  p.push(bx(0.64, 0.035, 0.34, CRATE_D, 1.35, 0.06, 0.3, 0, 0.3, 0.12));
  return p;
}

// A drum: olive, rusted or the old red, its rims and its bung.
function drum(c: number, rust: number): Part[] {
  const r = 0.29 * M, h = 0.88 * M;
  return [
    cy(r, h, c, 0, h / 2, 0, 0, 0, 0, 10),
    ...[0.3, 0.68].map((t) => cy(r + 0.012, 0.03, darker(c, 0.8), 0, h * t, 0, 0, 0, 0, 10)),
    cy(r * 0.92, 0.01, darker(c, 0.85), 0, h + 0.005, 0, 0, 0, 0, 10),
    cy(0.03, 0.03, STEELD, r * 0.55, h + 0.015, 0, 0, 0, 0, 5),
    zDecal(0.12, 0.25 + rust * 0.15, RUST2, 0.05, h * 0.5, r - 0.01),
  ];
}
// Fuel drums on a pallet, one pump in a bung, a red one apart, one rolled off on its side.
export function fuelDrums(): Part[] {
  const p: Part[] = [bx(1.1, 0.1, 1.1, WOOD_D, 0, 0.05, 0), ...[-0.4, 0, 0.4].map((z) => bx(1.1, 0.03, 0.12, WOOD, 0, 0.115, z))];
  const cols = [OLIVE, blend(OLIVE, RUST, 0.4), OD, OLIVE];
  [[-0.27, -0.27], [0.27, -0.27], [-0.27, 0.27], [0.27, 0.27]].forEach(([x, z], i) => p.push(...moved(drum(cols[i], i % 2), x, 0.13, z, i * 1.3)));
  p.push(cy(0.025, 0.5, STEELD, -0.15, 1.05, -0.27, 0, 0, 0.1, 5), bx(0.16, 0.06, 0.06, STEELD, -0.2, 1.3, -0.27));
  p.push(...moved(drum(blend(RED, 0x5a3a2a, 0.3), 1), 0.9, 0, -0.5, 0.4));
  p.push(...moved(drum(blend(OLIVE, RUST, 0.6), 2), 1.0, 0.25, 0.55, 0.9, 0, PI / 2));
  p.push(topDecal(0.7, 0.5, SOOT2, 1.3, 0.0, 0.45, 0.5));
  return p;
}

// A field generator on its two-wheeled trailer: the olive canopy with louvres, its panel door
// hanging open on dead dials, the exhaust sooted, a drawbar on its jack stand, a cable reel
// and the cable run off across the ground.
export function generatorSet(): Part[] {
  const p: Part[] = [
    bx(1.5, 0.1, 0.9, STEELD, 0, 0.42, 0),
    bx(1.4, 0.75, 0.8, BODY, 0, 0.84, 0),
    bx(1.44, 0.06, 0.84, FADED, 0, 1.24, 0),
    ...[-1, 1].flatMap((s) => [0.7, 0.82, 0.94].map((y) => zDecal(0.5, 0.03, INK, 0.35, y, s * 0.4, s))),
    zDecal(0.36, 0.3, darker(BODY, 0.8), -0.4, 0.86, 0.4),
    ...[[-0.5, 0.92], [-0.38, 0.92], [-0.44, 0.8]].map(([x, y]) => zDecal(0.06, 0.06, PALE, x, y, 0.41)),
    cy(0.05, 0.4, STEELD, 0.5, 1.4, -0.25, 0, 0, 0, 6), cy(0.06, 0.04, SOOT, 0.5, 1.6, -0.25, 0, 0, 0, 6),
    topDecal(0.5, 0.4, SOOT, 0.4, 1.27, -0.2, 0.3),
    ...ontoX(stencil('5', PAINT, 0, 0.9, 0, 0.2), 0.7),
    // Wheels, mudguards.
    ...[-1, 1].flatMap((s) => [cy(0.3, 0.16, PAL.rubber, 0, 0.3, s * 0.52, PI / 2, 0, 0, 10), cy(0.15, 0.17, OD, 0, 0.3, s * 0.52, PI / 2, 0, 0, 6), bx(0.7, 0.04, 0.22, OLIVE, 0, 0.64, s * 0.52)]),
    // The drawbar, the jack.
    rod(0.7, 0.42, -0.3, 1.4, 0.36, 0, 0.06, STEELD), rod(0.7, 0.42, 0.3, 1.4, 0.36, 0, 0.06, STEELD),
    bx(0.05, 0.36, 0.05, STEELD, 1.3, 0.2, 0), bx(0.14, 0.03, 0.14, STEELD, 1.3, 0.015, 0),
    // The reel and the cable.
    cy(0.22, 0.2, darker(OLIVE, 0.8), -1.1, 0.22, 0.6, PI / 2, 0, 0, 8), cy(0.14, 0.22, PAL.rubber, -1.1, 0.22, 0.6, PI / 2, 0, 0, 8),
    rod(-1.1, 0.03, 0.75, -1.6, 0.02, 1.2, 0.035, PAL.rubber), rod(-1.6, 0.02, 1.2, -2.3, 0.02, 1.1, 0.035, PAL.rubber),
    rod(-0.7, 0.6, 0.4, -1.0, 0.03, 0.62, 0.035, PAL.rubber),
  ];
  // The panel door, swung open.
  p.push(...swing([bx(0.36, 0.3, 0.03, BODY, -0.4, 0.86, 0.42)], -0.58, 0.86, 0.42, 0, 1.9, 0));
  return p;
}

// A floodlight mast fallen over: its concrete foot with the stub torn off, the lattice mast
// along the ground, the head of four lamps smashed at the end, the cable trailing.
export function fallenFloodlight(): Part[] {
  const p: Part[] = [bx(0.5, 0.25, 0.5, CONC, 0, 0.125, 0), bx(0.12, 0.3, 0.12, STEELD, 0, 0.35, 0, 0, 0, 0.4)];
  const L = 4.2, y = 0.12, ang = 0.25;
  const mast: Part[] = [];
  for (const [dy, dz] of [[0.1, 0], [-0.06, -0.1], [-0.06, 0.1]]) mast.push(rod(0.15, dy, dz, L, dy, dz, 0.04, MAST));
  for (let i = 0; i < 10; i++) { const x = 0.25 + i * (L - 0.3) / 10, s = i % 2 ? 1 : -1; mast.push(rod(x, -0.06, s * 0.1, x + 0.4, 0.1, 0, 0.022, MAST)); }
  // The head: a bar of four lamps, two smashed.
  mast.push(bx(0.08, 0.08, 0.9, STEELD, L + 0.05, 0.05, 0));
  [-0.33, -0.11, 0.11, 0.33].forEach((z, i) => mast.push(bx(0.18, 0.2, 0.18, STEELD, L + 0.2, 0.08, z), bx(0.02, 0.15, 0.14, i === 1 || i === 2 ? INK : 0x8a8a70, L + 0.3, 0.08, z)));
  p.push(...moved(mast, 0.1, y, 0, ang, 0, -0.03));
  // Glass shards, the cable.
  for (let i = 0; i < 6; i++) p.push(bx(0.06, 0.01, 0.04, 0x8a8a70, 4.4 + hash(i, 31) * 0.6, 0.01, -1.2 + hash(i, 32) * 0.8, 0, hash(i, 33) * 3, 0));
  p.push(rod(0.05, 0.25, 0.1, 1.2, 0.02, 0.9, 0.035, PAL.rubber), rod(1.2, 0.02, 0.9, 2.5, 0.02, 0.5, 0.035, PAL.rubber));
  return p;
}

// A tyre on its side: the tread round, the dark hole.
const tyre = (r: number, w: number, x: number, y: number, z: number, rx = 0, rz = 0): Part[] => moved([
  cy(r, w, PAL.rubber, 0, 0, 0, 0, 0, 0, 10), cy(r * 0.55, w + 0.01, INK, 0, 0, 0, 0, 0, 0, 8), cy(r * 1.002, w * 0.3, 0x302c26, 0, 0, 0, 0, 0, 0, 10),
], x, y, z, 0, rx, rz);
// Truck tyres in a stack of four, one leaning on it, one flat on the ground.
export function tyreStack(): Part[] {
  const r = 0.5 * M, w = 0.3 * M, p: Part[] = [];
  for (let i = 0; i < 4; i++) p.push(...tyre(r, w, (i % 2) * 0.04, w / 2 + i * w, (i % 3) * 0.03));
  p.push(...tyre(r, w, 0.55, r + 0.02, 0.35, 0, 1.2));
  p.push(...tyre(r, w, -0.6, w / 2, 0.55));
  return p;
}

// The flag on its pole: a guyed steel pole, the halyard, the flag torn to strips at the fly,
// faded olive with a pale band at the hoist, stirring a little.
export function flagPole(): Part[] {
  const top = 3.8, p: Part[] = [
    bx(0.35, 0.12, 0.35, CONC_D, 0, 0.06, 0),
    cy(0.04, top, STEEL, 0, top / 2, 0, 0, 0, 0, 6),
    cy(0.06, 0.08, YELLOW, 0, top + 0.04, 0, 0, 0, 0, 6),
    rod(0.05, 0.3, 0, 0.05, top - 0.05, 0, 0.012, PALE),
    bx(0.08, 0.04, 0.04, STEELD, 0.06, 0.9, 0),
  ];
  const fy = top - 0.35, fl = OLIVE, band = blend(PALE, OLIVE, 0.3);
  // Strips of cloth, each hanging a little lower and swung a little off the last.
  const strips: [number, number, number, number, number][] = [[0.0, 0.14, 0.6, band, 0], [0.14, 0.5, 0.6, fl, 0.1], [0.64, 0.3, 0.42, fl, 0.25], [0.64, 0.42, 0.14, darker(fl, 0.85), 0.35], [0.94, 0.24, 0.2, fl, 0.45]];
  for (const [x0, w, h, c, droop] of strips) p.push(bx(w, h, 0.02, c, 0.06 + x0 + w / 2, fy - h / 2 - droop * 0.2 + (h < 0.3 ? -0.1 : 0), 0, 0, -droop * 0.6, -droop * 0.25));
  p.push(bx(0.2, 0.2, 0.021, darker(fl, 0.7), 0.4, fy - 0.3, 0.001));
  return p;
}

// --- The tiles the sim lays, as terrain.ts's wall styles want them ---------------------------

// For PLACE_WALLS (places.ts) or the like: each built true to size (lo = hi = 1, so terrain.ts's
// height stretch leaves it be), along +x a tile long. The run and the corner of each are told
// apart by wallHeading, which also turns them.
export const BASE_WALLS: { lo: number; hi: number; geo: () => THREE.BufferGeometry }[] = [
  { lo: 1, hi: 1, geo: () => merge(armouryWall()) },
  { lo: 1, hi: 1, geo: () => merge(sandbagRun()) },
  { lo: 1, hi: 1, geo: () => merge(sandbagCorner()) },
  { lo: 1, hi: 1, geo: () => merge(fenceRun()) },
  { lo: 1, hi: 1, geo: () => merge(fenceCorner()) },
  { lo: 1, hi: 1, geo: () => merge(fenceTorn()) },
];

// --- The lab's line-up (#lab=loot&fig=20..29) -----------------------------------------------

// The lab's sites for these, after the loot row's: site kinds of the lab's own, never sent by
// a host, with how long a stretch of the row each takes.
export const BASE_LAB = 200;
export const BASE_LAB_ROW: [number, number][] = [[200, 8.5], [201, 7.5], [202, 3.5], [203, 6], [204, 6], [205, 6], [206, 7.5], [207, 6.5], [208, 7], [209, 7]];

// Lays tiles of a little plan: c's are the piece (k and t too, as fence torn), joined by mask.
function lay(plan: string[], build: (mask: number, ch: string) => Part[]): Part[] {
  const p: Part[] = [], cx = (plan[0].length - 1) / 2, cz = (plan.length - 1) / 2;
  const at = (x: number, y: number) => plan[y]?.[x] !== undefined && plan[y][x] !== ' ' && plan[y][x] !== '.';
  plan.forEach((row, y) => [...row].forEach((ch, x) => {
    if (!at(x, y)) return;
    p.push(...moved(build(wallMask((dx, dy) => at(x + dx, y + dy)), ch), x - cx, 0, y - cz));
  }));
  return p;
}
// The armoury's walls round its plan: 7 along x, 5 along z, the doorway in the +z side.
function armouryWalls(): Part[] {
  const p: Part[] = [];
  for (let x = -3; x <= 3; x++) for (let z = -2; z <= 2; z++) {
    if (Math.abs(x) !== 3 && Math.abs(z) !== 2) continue;
    if (x === 0 && z === 2) continue;
    p.push(...moved(armouryWall(), x, 0, z, (hash(x * 7 + z, 9) * 4 | 0) * PI / 2));
  }
  return p;
}

// Figure n of the line-up, about its site, row 0 the front, row 1 the one behind.
function labFigure(n: number, row: number): Part[] {
  const towardCamera = -PI / 2; // turns a +x front to face +z, the camera
  switch (n) {
    case 0: return [...armouryWalls(), ...moved(armouryProp(row === 1), 0, 0, 0, towardCamera)].map((q) => { if (row) q.geo.translate(0, 0, 1.5); return q; });
    case 1: return row ? [] : moved(hangarProp(), 0, 0, -1.5, towardCamera);
    case 2: return row ? [] : moved(watchtowerProp(), 0, 0, 0, -0.5);
    case 3: return row ? lay(['ccccc', 'c...c', 'c...c'], sandbagTile) : lay(['ccccc..', '....ccc', '......c'], sandbagTile);
    case 4: return row ? lay(['ccctcc'], (m, ch) => (ch === 't' ? fenceTorn() : fenceTile(m))) : lay(['cccccc', '.....c', '.....c'], fenceTile);
    case 5: return row ? [] : [...moved(guardHut(), -1.5, 0, 0), ...moved(barrierArm(), -1.5, 0, 1.0)];
    case 6: return row ? [] : [...helipadMarks(), ...windsock().map((q) => { q.geo.translate(3.6, 0, -2.6); return q; })];
    case 7: return row ? [] : [...moved(ammoStack(), -1.8, 0, 0, 0.2), ...moved(fuelDrums(), 0.2, 0, 0.2, -0.3), ...moved(generatorSet(), 2.2, 0, -0.2, 0.5)];
    case 8: return row ? [] : [...moved(fallenFloodlight(), -2.8, 0, -0.5, 0.15), ...moved(tyreStack(), 1.0, 0, 0.8), ...moved(flagPole(), 2.6, 0, -0.5, -0.4)];
    case 9: {
      // The army as one: the APC parked (at its own 0.55 a metre) by a sandbag wall and a
      // stack of crates, under the fence.
      if (row) return [];
      const apc = apcProp(false);
      for (const q of apc) q.geo.scale(0.55, 0.55, 0.55);
      return [...moved(apc, -0.6, 0, 0.6, 0.15), ...lay(['cccccc'], fenceTile).map((q) => { q.geo.translate(0, 0, -1.5); return q; }),
        ...lay(['ccc'], sandbagTile).map((q) => { q.geo.translate(2.2, 0, 1.8); return q; }), ...moved(ammoStack(), 2.4, 0, -0.4, 0.4)];
    }
  }
  return [];
}

// The lab's figures for these sites, as one geometry in world space, or null if there are
// none. Each piece pair of sites is the front row and the row behind it.
export function baseLab(sites: SiteDef[]): THREE.BufferGeometry | null {
  const parts: Part[] = [];
  const seen = new Map<number, number>();
  for (const s of sites) {
    const n = s.kind - BASE_LAB;
    if (n < 0 || n >= BASE_LAB_ROW.length) continue;
    const row = seen.get(n) ?? 0;
    seen.set(n, row + 1);
    for (const q of labFigure(n, row)) { q.geo.translate(s.sx, 0, s.sy); parts.push(q); }
  }
  return parts.length ? merge(parts) : null;
}
