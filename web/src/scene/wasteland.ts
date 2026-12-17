import * as THREE from 'three/webgpu';
import { mix, normalWorld, smoothstep, vec3, vertexColor } from 'three/tsl';
import { CAMP_RING, PF_ALIVE, SiteKind, solid, Tile, walled, wreck, type SiteDef, type Welcome } from '../protocol';
import { Wrecks } from '../predict';
import type { Game } from '../state';
import { FARM, FARM_DRESSING } from './farm';
import { indexed } from './rig';
import { type Cell, cellSeen } from './terrain';
import { painted } from './paint';
import { RAIL_KINDS } from './rail';
import { blend, darker, lighter, mute, PAL } from './palette';
import { box, cyl, dodeca, merge, part, torus, type Part } from './util';
import { uSnow, uWet } from './weather';
import { quarryPit, wildKinds, wildSite } from './wilds';
import { sawmillKinds, sawmillSite } from './sawmill';
import { RADIO_PICK, radioDressing } from './radio';

// ---- The wasteland's set dressing ----
//
// What the end of the world left lying about: bones and the dead in bags, blood and drag marks,
// luggage, clothes and trash, tyres, drums and cans, broken pallets and trolleys, fences and
// wire, leaning power poles with their wires, bent road signs, painted warnings, cones, craters
// and burnt ground; the farms' bales, carts, troughs and wells, their dead stock and crop fields
// gone to waste with a scarecrow in each; the village's bins, bicycles and dumped furniture; the
// army's sandbags, hedgehogs, ammo cans, casings, flares, stretchers, field graves, dropped
// supplies and tank tracks; and crows on it all. Purely for looks: nothing here is in the sim, nothing
// blocks, and everything is low or thin so walking through it does not jar. Placed from the
// map's tiles and sites with a hash, so every player sees the same world; it tells a story
// rather than sprinkling noise: thick round ruins, along roads, at the landmarks and where the
// roads leave the base (a quarantine checkpoint), thin in open country, and none in the build
// radius, on water, in solid tiles, on wrecks and loot or on the helipad.
//
// Built from merged parts like the rest of the scene, one instanced mesh a kind, culled by
// block as the terrain's props are; the detail governor's level thins the incidental ones.

function hash(x: number, y: number, s = 0): number {
  let h = Math.imul(x * 374761393 + y * 668265263 + s * 1442695041, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Metres to world units (a 1.8 m survivor is about 1.53), as loot.ts builds its props.
const M = 0.85;
// How far from the railway's middle nothing is scattered: its bed, its poles 2.2 off (3.4
// round a derailment) and its signals (railplan.ts dressLine).
const RAIL_KEEP = 4.2;
const PI = Math.PI;
const OLD_BLOOD = 0x3a2416, BLOOD = 0x3c1c12, BLOOD_HEART = 0x4a2016;
const BONE = 0xb4aa86, BONE_DARK = 0x948a6a, CHAR = 0x241f18, SCORCH = 0x2e2820, ASH = 0x5a5650;
const CHALK = 0xe2dfd4;
const WOOD = 0x6e604a, WOOD_DARK = 0x4e4232, CREOSOTE = 0x45362a, WIRE = 0x2a2824, PAINT = 0xc0b896;

const bx = (w: number, h: number, d: number, col: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Part => part(box(w, h, d), col, x, y, z, rx, ry, rz);
// A flat disc lying on the ground, sx by sz across: blood, oil, scorch.
const disc = (r: number, col: number, x: number, y: number, z: number, sx = 1, sz = 1, seg = 8): Part => part(cyl(r, r, 0.01, seg), col, x, y, z, 0, (x * 7 + z * 3) % 3, 0, sx, 1, sz);
const lump = (r: number, col: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0): Part => part(dodeca(r), col, x, y, z, 0, ry, 0, sx, sy, sz);

// A round rod from a to b, for bones, wires, frames and posts.
const UP = new THREE.Vector3(0, 1, 0);
function rod(a: number[], b: number[], r: number, col: number, seg = 4, r2 = r): Part {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.CylinderGeometry(r2, r, d.length(), seg, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return { geo: g, color: col };
}

// Merged and brought from metres to world units.
function built(ps: Part[], scale = M): THREE.BufferGeometry {
  const g = merge(ps);
  g.scale(scale, scale, scale);
  g.computeBoundingSphere();
  return g;
}

// ---- Pixel text: the HUD's 3x5 font, painted on boards and on the ground ----

const GLYPH: Record<string, string> = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', K: '101101110101101',
  L: '100100100100111', N: '110101101101101', O: '010101101101010', P: '110101110100100', Q: '010101101110011',
  M: '101111101101101', R: '110101110101101', S: '011100010001110', T: '111010010010010', U: '101101101101111',
  V: '101101101101010', W: '101101101111111', Y: '101101010010010',
  ' ': '000000000000000',
};

// The text's pixels as quads, runs of a row merged, px a pixel, centred on x. Upright on a
// board's face at z (facing +z), or lying on the ground at y (read from the camera's side).
function text(s: string, px: number, col: number, cx: number, cy: number, z: number, flat: boolean): Part[] {
  const cols = s.length * 4 - 1, ps: Part[] = [];
  const x0 = cx - cols * px / 2;
  [...s].forEach((ch, i) => {
    const g = GLYPH[ch] ?? GLYPH[' '];
    for (let row = 0; row < 5; row++) {
      for (let c = 0; c < 3;) {
        if (g[row * 3 + c] !== '1') { c++; continue; }
        let e = c;
        while (e < 3 && g[row * 3 + e] === '1') e++;
        const q = new THREE.PlaneGeometry((e - c) * px, px);
        const x = x0 + (i * 4 + (c + e) / 2) * px;
        if (flat) {
          q.rotateX(-PI / 2);
          ps.push(part(q, col, x, cy, z + (row + 0.5) * px - 2.5 * px));
        } else {
          ps.push(part(q, col, x, cy + 2.5 * px - (row + 0.5) * px, z));
        }
        c = e;
      }
    }
  });
  return ps;
}

// ---- The props, in metres, facing +x on y = 0 ----

// A body long dead, on its back, head to +x: skull, ribs, spine, the limbs splayed, a rag of
// shirt under it and the old stain it lies in.
function skeleton(): THREE.BufferGeometry {
  const ps: Part[] = [
    disc(0.55, OLD_BLOOD, 0.15, 0.004, 0.02, 1.7, 1),
    disc(0.32, darker(OLD_BLOOD, 0.8), -0.2, 0.007, 0.1, 1.4, 1),
    lump(0.1, BONE, 0.84, 0.085, 0, 1.15, 0.95, 0.9),
    bx(0.04, 0.02, 0.035, PAL.ink, 0.86, 0.17, 0.038), bx(0.04, 0.02, 0.035, PAL.ink, 0.86, 0.17, -0.038),
    bx(0.07, 0.04, 0.1, BONE_DARK, 0.95, 0.035, 0),
    bx(0.6, 0.04, 0.045, BONE_DARK, 0.4, 0.045, 0),
    bx(0.12, 0.07, 0.26, BONE_DARK, 0.06, 0.05, 0),
    // Arms and legs.
    rod([0.62, 0.04, 0.17], [0.36, 0.04, 0.32], 0.024, BONE), rod([0.36, 0.04, 0.32], [0.12, 0.035, 0.4], 0.02, BONE),
    rod([0.62, 0.04, -0.17], [0.4, 0.04, -0.3], 0.024, BONE), rod([0.4, 0.04, -0.3], [0.48, 0.035, -0.55], 0.02, BONE),
    bx(0.1, 0.02, 0.08, BONE_DARK, 0.1, 0.02, 0.43, 0, 0.4, 0), bx(0.1, 0.02, 0.08, BONE_DARK, 0.52, 0.02, -0.62, 0, 1.2, 0),
    rod([0.04, 0.045, 0.08], [-0.4, 0.04, 0.16], 0.03, BONE), rod([-0.4, 0.04, 0.16], [-0.82, 0.035, 0.24], 0.025, BONE),
    rod([0.04, 0.045, -0.08], [-0.42, 0.04, -0.1], 0.03, BONE), rod([-0.42, 0.04, -0.1], [-0.84, 0.035, -0.06], 0.025, BONE),
    bx(0.09, 0.02, 0.07, BONE_DARK, -0.88, 0.02, 0.27, 0, 0.2, 0), bx(0.09, 0.02, 0.07, BONE_DARK, -0.9, 0.02, -0.05, 0, -0.1, 0),
  ];
  for (let i = 0; i < 5; i++) {
    const x = 0.62 - i * 0.07;
    for (const s of [1, -1]) ps.push(bx(0.028, 0.028, 0.17 - i * 0.012, BONE, x, 0.085, s * 0.09, s * 0.55, 0, 0));
  }
  return built(ps);
}

// Bones scattered by what ate the rest: a skull, long bones, a jaw, a piece of a ribcage.
function bones(): THREE.BufferGeometry {
  return built([
    disc(0.3, OLD_BLOOD, 0, 0.004, 0, 1.6, 1),
    lump(0.095, BONE, 0.2, 0.08, -0.1, 1.15, 0.95, 0.9, 0.7),
    bx(0.035, 0.025, 0.035, PAL.ink, 0.27, 0.11, -0.15, 0, 0.7, 0),
    rod([-0.4, 0.035, 0.05], [0.0, 0.035, 0.22], 0.028, BONE), rod([-0.2, 0.03, -0.2], [0.05, 0.03, -0.35], 0.024, BONE_DARK),
    rod([0.3, 0.03, 0.2], [0.55, 0.03, 0.12], 0.02, BONE),
    bx(0.08, 0.035, 0.1, BONE_DARK, -0.42, 0.03, 0.04, 0, 0.5, 0),
    ...[0, 1, 2].map((i) => bx(0.025, 0.025, 0.2, BONE, -0.15 + i * 0.07, 0.06, -0.05, 0.6, 0.3, 0)),
  ]);
}

// Old blood: a dark pool, a fresher heart to it, specks round it.
function blood(): THREE.BufferGeometry {
  return built([
    disc(0.42, OLD_BLOOD, 0, 0.004, 0, 1.4, 1.1),
    disc(0.3, BLOOD, 0.12, 0.007, -0.05, 1.2, 1),
    disc(0.16, BLOOD_HEART, 0.18, 0.01, 0.02, 1, 1),
    disc(0.08, OLD_BLOOD, -0.58, 0.004, 0.3), disc(0.06, OLD_BLOOD, 0.62, 0.004, -0.36), disc(0.05, BLOOD, -0.3, 0.004, -0.5),
  ]);
}

// Something dragged off: a pool, then a smear that thins and breaks into two streaks.
function drag(): THREE.BufferGeometry {
  const ps: Part[] = [disc(0.36, OLD_BLOOD, 0, 0.004, 0, 1.2, 1), disc(0.2, BLOOD, 0.05, 0.008, 0, 1, 1)];
  for (let i = 0; i < 7; i++) {
    const x = -0.35 - i * 0.32, wd = 0.34 - i * 0.035;
    ps.push(bx(0.36, 0.008, wd, i % 2 ? OLD_BLOOD : BLOOD, x, 0.005, Math.sin(i * 0.9) * 0.05, 0, Math.sin(i) * 0.08, 0));
  }
  ps.push(bx(0.6, 0.008, 0.05, OLD_BLOOD, -2.6, 0.005, 0.08, 0, 0.1, 0), bx(0.5, 0.008, 0.05, OLD_BLOOD, -2.55, 0.005, -0.1, 0, -0.15, 0));
  return built(ps);
}

// A suitcase burst open with its clothes thrown out, another shut, a duffel.
function luggage(): THREE.BufferGeometry {
  const shell = 0x3e4c5a;
  return built([
    bx(0.7, 0.18, 0.48, shell, 0, 0.09, 0), bx(0.64, 0.02, 0.42, 0x6a5a48, 0, 0.18, 0),
    bx(0.7, 0.07, 0.48, darker(shell, 0.85), 0, 0.05, -0.56, -0.12, 0, 0),
    lump(0.14, 0x8a7a5a, 0.1, 0.2, 0.05, 1.6, 0.5, 1.2), lump(0.12, mute(0x5a3e62, 0.8), -0.15, 0.2, -0.05, 1.5, 0.45, 1.2),
    lump(0.14, 0x9a9484, 0.2, 0.04, 0.42, 1.8, 0.35, 1.2, 0.6), lump(0.12, mute(0x2f6a7a, 0.6), -0.2, 0.035, 0.5, 1.7, 0.35, 1.1, 1.1),
    bx(0.62, 0.2, 0.42, 0x5e2e2a, 0.82, 0.1, 0.42, 0, 0.5, 0), bx(0.14, 0.03, 0.03, PAL.ink, 0.95, 0.21, 0.36, 0, 0.5, 0),
    part(cyl(0.16, 0.16, 0.6, 7), PAL.olive, -0.72, 0.15, 0.3, 0, 0.3, PI / 2), bx(0.3, 0.02, 0.05, PAL.ink, -0.72, 0.31, 0.3, 0, 0.3, 0),
  ]);
}

// Clothes dropped in a heap: a jacket with its arms out, jeans, a shirt, a shoe.
function clothes(): THREE.BufferGeometry {
  const jacket = mute(0x6a4a3a, 0.8);
  return built([
    bx(0.5, 0.035, 0.42, jacket, 0, 0.02, 0, 0, 0.2, 0),
    rod([0.08, 0.025, 0.2], [0.38, 0.02, 0.5], 0.06, jacket), rod([-0.1, 0.025, -0.18], [-0.42, 0.02, -0.3], 0.06, darker(jacket, 0.85)),
    bx(0.6, 0.03, 0.14, PAL.denim, -0.1, 0.05, 0.36, 0, -0.4, 0), bx(0.55, 0.03, 0.14, PAL.denimDark, -0.05, 0.05, 0.52, 0, -0.25, 0),
    lump(0.14, PAL.shirtWhite, 0.32, 0.03, -0.2, 1.6, 0.3, 1.2, 0.8),
    bx(0.27, 0.1, 0.1, PAL.leather, -0.45, 0.05, 0.05, 0, 1.1, 0), bx(0.28, 0.025, 0.11, PAL.ink, -0.45, 0.012, 0.05, 0, 1.1, 0),
  ]);
}

// Three tyres: two stacked, one rolled off and lying.
function tyres(): THREE.BufferGeometry {
  const tyre = (x: number, y: number, z: number, rx = 0, rz = 0, col: number = PAL.rubber): Part[] => {
    const t = torus(0.3, 0.11, 4, 10);
    t.rotateX(PI / 2);
    return [part(t, col, x, y, z, rx, 0, rz), part(cyl(0.2, 0.2, 0.04, 8), PAL.ink, x, y - 0.06, z, rx, 0, rz)];
  };
  return built([
    ...tyre(0, 0.11, 0), ...tyre(0.03, 0.33, -0.02, 0, 0, 0x2e2b26),
    ...tyre(0.72, 0.13, 0.35, 0.25, 0.15, 0x2a2722),
  ]);
}

// An oil drum, pale under its instance's paint: ribs, a rusted foot, the lid and its bung.
function drum(): THREE.BufferGeometry {
  const body = 0x9a968a;
  return built([
    part(cyl(0.29, 0.29, 0.88, 10), body, 0, 0.44, 0),
    part(cyl(0.3, 0.3, 0.035, 10), darker(body, 0.85), 0, 0.3, 0), part(cyl(0.3, 0.3, 0.035, 10), darker(body, 0.85), 0, 0.6, 0),
    part(cyl(0.295, 0.3, 0.14, 10), PAL.rust, 0, 0.07, 0),
    part(cyl(0.27, 0.27, 0.02, 10), darker(body, 0.7), 0, 0.885, 0),
    part(cyl(0.04, 0.04, 0.03, 6), PAL.steelDark, 0.15, 0.9, 0.05),
    bx(0.2, 0.18, 0.02, PAL.rust, 0.1, 0.5, 0.29, 0, 0.3, 0),
  ]);
}

// Two jerrycans, a red one standing and an olive one on its side.
function jerrycans(): THREE.BufferGeometry {
  const can = (col: number): Part[] => [
    bx(0.17, 0.45, 0.34, col, 0, 0.225, 0), bx(0.18, 0.02, 0.3, darker(col, 0.8), 0, 0.3, 0),
    bx(0.04, 0.05, 0.2, darker(col, 0.7), 0, 0.47, -0.02), part(cyl(0.025, 0.03, 0.07, 6), PAL.steelDark, 0, 0.48, 0.13, 0.4, 0, 0),
  ];
  const lying = can(0x5a5c32).map((p) => { p.geo.rotateX(PI / 2); p.geo.translate(0.32, 0.09, 0.15); return p; });
  return built([...can(0x8a3424), ...lying]);
}

// A broken pallet with its deck half gone and a loose board beside it.
function pallet(): THREE.BufferGeometry {
  const ps: Part[] = [];
  for (const z of [-0.45, 0, 0.45]) ps.push(bx(1.2, 0.09, 0.08, WOOD_DARK, 0, 0.045, z));
  [-0.52, -0.3, 0.12, 0.5].forEach((x, i) => ps.push(bx(0.12, 0.022, 1.0, i % 2 ? WOOD : blend(WOOD, PAL.stone, 0.3), x, 0.1, 0, 0, (i - 1.5) * 0.04, 0)));
  ps.push(bx(0.12, 0.022, 0.6, WOOD, 0.3, 0.06, 0.25, 0.1, 0.2, 0.25), bx(0.95, 0.025, 0.12, lighter(WOOD, 0.1), 0.25, 0.015, 0.85, 0, 0.35, 0));
  return built(ps);
}

// A shopping trolley lying on its side, wheels out.
function trolley(): THREE.BufferGeometry {
  const c = PAL.steelLit, d = darker(PAL.steelLit, 0.75), r = 0.018, ps: Part[] = [];
  const lo = 0.45, hi = 0.95, xb = -0.42, xf = 0.42;
  const wz = (x: number) => 0.26 - (x - xb) / (xf - xb) * 0.06;
  for (const [y, k] of [[lo, 0.9], [hi, 1]]) {
    const zb = wz(xb) * k, zf = wz(xf) * k;
    ps.push(rod([xb, y, -zb], [xf, y, -zf], r, c), rod([xb, y, zb], [xf, y, zf], r, c), rod([xb, y, -zb], [xb, y, zb], r, c), rod([xf, y, -zf], [xf, y, zf], r, c));
  }
  for (const x of [xb, xf]) for (const s of [1, -1]) ps.push(rod([x, lo, s * wz(x) * 0.9], [x, hi, s * wz(x)], r, c));
  for (let i = 1; i < 6; i++) {
    const x = xb + (xf - xb) * i / 6;
    for (const s of [1, -1]) ps.push(rod([x, lo, s * wz(x) * 0.9], [x, hi, s * wz(x)], r * 0.8, d));
  }
  ps.push(rod([xb - 0.1, hi + 0.05, -0.24], [xb - 0.1, hi + 0.05, 0.24], 0.025, 0x8a3424));
  for (const s of [1, -1]) {
    ps.push(rod([xb - 0.1, hi + 0.05, s * 0.24], [xb, hi, s * wz(xb)], r, c));
    ps.push(rod([xb, lo, s * 0.2], [xb + 0.05, 0.1, s * 0.22], r, d), rod([xf, lo, s * 0.18], [xf - 0.02, 0.1, s * 0.2], r, d));
    ps.push(rod([xb + 0.05, 0.1, s * 0.22], [xf - 0.02, 0.1, s * 0.2], r, d));
    for (const x of [xb + 0.05, xf - 0.02]) ps.push(part(cyl(0.05, 0.05, 0.035, 8), PAL.rubber, x, 0.05, s * 0.21, PI / 2, 0, 0));
  }
  for (const p of ps) { p.geo.rotateX(PI / 2); p.geo.translate(0, 0.28, 0); }
  return built(ps);
}

// One run of fence a unit long along +x, its post at 0, stretched to the spacing: three
// strands of wire sagging to the next post.
function fenceWire(): THREE.BufferGeometry {
  const ps: Part[] = [rod([0, 0, 0], [0.02, 1.0, 0], 0.035, WOOD_DARK, 5, 0.03), bx(0.08, 0.04, 0.08, WOOD_DARK, 0.02, 1.0, 0)];
  for (const y of [0.35, 0.62, 0.88]) {
    ps.push(rod([0, y, 0.03], [0.5, y - 0.06, 0.03], 0.012, WIRE, 3), rod([0.5, y - 0.06, 0.03], [1, y, 0.03], 0.012, WIRE, 3));
  }
  return built(ps, 1);
}

// The same run broken: the post leaning, one strand still up, the others snapped and trailing.
function fenceBroken(): THREE.BufferGeometry {
  return built([
    rod([0, 0, 0], [0.28, 0.9, 0.12], 0.035, WOOD_DARK, 5, 0.03),
    rod([0.09, 0.3, 0.06], [0.5, 0.2, 0.03], 0.012, WIRE, 3), rod([0.5, 0.2, 0.03], [1, 0.35, 0.03], 0.012, WIRE, 3),
    rod([0.2, 0.62, 0.1], [0.45, 0.02, 0.2], 0.012, WIRE, 3), rod([1, 0.62, 0.03], [0.72, 0.02, -0.1], 0.012, WIRE, 3),
    rod([1, 0.88, 0.03], [0.8, 0.3, 0.02], 0.012, WIRE, 3),
  ], 1);
}

// A picket fence's run round a house: post, two rails, pickets with gaps, grey with age.
function picket(): THREE.BufferGeometry {
  const pale = 0x8f877a, ps: Part[] = [bx(0.08, 0.9, 0.08, darker(pale, 0.7), 0, 0.45, 0)];
  for (const y of [0.3, 0.68]) ps.push(bx(1, 0.05, 0.03, darker(pale, 0.8), 0.5, y, 0.05));
  [0.17, 0.34, 0.66, 0.83].forEach((x, i) => ps.push(bx(0.09, 0.78 + (i % 2) * 0.06, 0.02, i === 2 ? darker(pale, 0.9) : pale, x, 0.4, 0.075, 0, 0, i === 3 ? 0.18 : 0)));
  ps.push(bx(0.09, 0.8, 0.02, darker(pale, 0.85), 0.5, 0.03, 0.3, PI / 2, 0.4, 0));
  return built(ps, 1);
}

// Concertina wire, a unit long along +x: loops staggered along a line, staked at the ends.
function wireCoil(): THREE.BufferGeometry {
  const ps: Part[] = [];
  for (let i = 0; i < 7; i++) {
    const t = torus(0.32, 0.016, 3, 10);
    t.rotateY(PI / 2);
    ps.push(part(t, i % 2 ? 0x5e5a50 : 0x6e6858, 0.07 + i * 0.14, 0.32, (i % 2 - 0.5) * 0.05, 0, 0, (i % 2 ? 1 : -1) * 0.35));
  }
  ps.push(rod([0, 0, 0], [0, 0.55, 0], 0.02, PAL.rust), rod([1, 0, 0], [1, 0.5, 0], 0.02, PAL.rust));
  return built(ps, 1);
}

// A power pole of creosoted wood with its crossarm across the line and the insulators on it,
// in world units; the wires hang from ATTACH either end of the crossarm.
const POLE_H = 4.4, ATTACH_Y = POLE_H - 0.3, ATTACH_Z = 0.62;
function pole(): THREE.BufferGeometry {
  const ps: Part[] = [
    part(cyl(0.065, 0.095, POLE_H, 7), CREOSOTE, 0, POLE_H / 2, 0),
    bx(0.08, 0.1, 1.45, WOOD_DARK, 0, POLE_H - 0.4, 0),
    rod([0, POLE_H - 0.8, 0], [0, POLE_H - 0.42, 0.5], 0.02, PAL.steelDark), rod([0, POLE_H - 0.8, 0], [0, POLE_H - 0.42, -0.5], 0.02, PAL.steelDark),
    bx(0.05, 0.05, 0.05, PAL.steel, 0, POLE_H - 1.2, 0.07),
  ];
  for (const z of [-ATTACH_Z, ATTACH_Z]) ps.push(part(cyl(0.035, 0.045, 0.12, 6), 0x6a7a6a, 0, POLE_H - 0.29, z));
  return built(ps, 1);
}

// A wire a unit long along +x, sagging; stretched and sheared between two attach points.
const SAG = 0.38;
function wire(): THREE.BufferGeometry {
  const ps: Part[] = [], n = 6, y = (t: number) => -SAG * 4 * t * (1 - t);
  for (let i = 0; i < n; i++) ps.push(rod([i / n, y(i / n), 0], [(i + 1) / n, y((i + 1) / n), 0], 0.022, WIRE, 3));
  return built(ps, 1);
}

// A road sign on a post bent over by something heavy: a diamond, pale under its instance's
// paint, its symbol and bullet holes on the face.
function roadSign(): THREE.BufferGeometry {
  return built([
    rod([0, 0, 0], [0.04, 1.15, 0], 0.035, PAL.steel), rod([0.04, 1.15, 0], [0.38, 1.75, 0.06], 0.035, PAL.steel),
    bx(0.56, 0.56, 0.03, PAINT, 0.45, 1.95, 0.06, 0, 0, PI / 4 + 0.5),
    bx(0.6, 0.6, 0.02, PAL.steelDark, 0.45, 1.95, 0.035, 0, 0, PI / 4 + 0.5),
    bx(0.06, 0.2, 0.01, PAL.ink, 0.43, 2.0, 0.088, 0, 0, 0.5), bx(0.06, 0.06, 0.01, PAL.ink, 0.5, 1.84, 0.088, 0, 0, 0.5),
    bx(0.03, 0.03, 0.01, PAL.ink, 0.32, 1.86, 0.088), bx(0.03, 0.03, 0.01, PAL.ink, 0.58, 2.08, 0.088),
  ]);
}

// A board on two posts with words painted on it, its face to +z.
function board(words: string, w: number, hgt: number, px: number, face: number, ink: number, hazard: boolean): THREE.BufferGeometry {
  const y0 = 0.7, ps: Part[] = [];
  for (const s of [-1, 1]) ps.push(bx(0.09, y0 + hgt + 0.05, 0.09, WOOD_DARK, s * (w / 2 - 0.25), (y0 + hgt + 0.05) / 2, -0.07, 0, 0, s * 0.02));
  ps.push(bx(w, hgt, 0.04, face, 0, y0 + hgt / 2, 0));
  // Painted on both faces, so it reads whichever way the view is turned.
  for (const back of [false, true]) {
    const face: Part[] = text(words, px, ink, 0, y0 + hgt / 2 + (hazard ? 0.06 : 0), 0.032, false);
    if (hazard) {
      const n = Math.floor(w / 0.16);
      for (let i = 0; i < n; i++) face.push(bx(w / n, 0.1, 0.01, i % 2 ? PAL.ink : PAL.hardHat, -w / 2 + (i + 0.5) * w / n, y0 + 0.07, 0.03));
    }
    if (back) for (const p of face) p.geo.rotateY(PI);
    ps.push(...face);
  }
  // A corner split off and a hole shot through.
  ps.push(bx(0.07, 0.07, 0.01, PAL.ink, w * 0.3, y0 + hgt * 0.8, 0.03), bx(0.05, 0.05, 0.01, PAL.ink, -w * 0.35, y0 + hgt * 0.3, 0.03));
  return built(ps);
}

// A traffic cone, faded orange with its pale band, on its black foot.
function cone(): THREE.BufferGeometry {
  const orange = blend(PAL.capOrange, PAL.hiVis, 0.5);
  return built([
    bx(0.36, 0.035, 0.36, PAL.rubber, 0, 0.018, 0),
    part(cyl(0.025, 0.13, 0.6, 8), orange, 0, 0.33, 0),
    part(cyl(0.082, 0.098, 0.1, 8), PAL.hiVisBand, 0, 0.36, 0),
  ]);
}

// A shell crater: a broken rim of thrown earth round scorched ground.
function crater(): THREE.BufferGeometry {
  const ps: Part[] = [disc(1.05, SCORCH, 0, 0.004, 0, 1, 0.9, 10), disc(0.6, CHAR, 0.05, 0.008, -0.04, 1, 0.9, 9)];
  for (let i = 0; i < 9; i++) {
    const a = i * 2 * PI / 9 + Math.sin(i * 3) * 0.2, r = 1.15 + Math.sin(i * 5) * 0.1;
    ps.push(lump(0.3, i % 3 ? PAL.dirtDark : PAL.dirt, Math.cos(a) * r, 0.03, Math.sin(a) * r * 0.9, 1.4, 0.35, 0.9, a));
  }
  ps.push(lump(0.08, PAL.stoneDark, 0.3, 0.02, 0.2, 1, 0.6, 1), lump(0.07, PAL.stone, -0.4, 0.02, -0.1, 1, 0.6, 1));
  return built(ps);
}

// Burnt ground: a scorch, charred sticks and lumps of ash where something was burnt.
function burnt(): THREE.BufferGeometry {
  return built([
    disc(0.9, SCORCH, 0, 0.004, 0, 1.2, 0.9, 9), disc(0.55, CHAR, 0.2, 0.008, -0.1, 1.3, 1, 8), disc(0.3, 0x3a3428, -0.5, 0.01, 0.3),
    rod([-0.4, 0.04, -0.1], [0.4, 0.05, 0.15], 0.04, 0x1f1b16), rod([0.0, 0.04, -0.35], [0.3, 0.06, 0.3], 0.035, 0x1f1b16),
    rod([-0.2, 0.03, 0.3], [0.5, 0.03, -0.2], 0.03, 0x2a241c),
    lump(0.12, ASH, 0.1, 0.03, 0.05, 1.4, 0.4, 1), lump(0.08, 0x46423c, -0.25, 0.025, -0.15, 1.3, 0.4, 1),
  ]);
}

// Trash: newspapers, a can, a bottle, a torn bag.
function trash(): THREE.BufferGeometry {
  const paper = 0xa8a088;
  return built([
    bx(0.38, 0.006, 0.28, paper, 0, 0.012, 0, 0.04, 0.3, 0.03), bx(0.34, 0.006, 0.26, darker(paper, 0.88), 0.4, 0.016, 0.3, -0.05, 1.2, 0.06),
    bx(0.3, 0.006, 0.22, lighter(paper, 0.08), -0.35, 0.02, -0.2, 0.12, 2.1, 0),
    bx(0.12, 0.007, 0.2, 0x5a5448, 0.02, 0.018, 0.01, 0, 0.3, 0),
    part(cyl(0.035, 0.035, 0.12, 6), 0x8a3424, 0.25, 0.035, -0.25, 0, 0.6, PI / 2),
    part(cyl(0.035, 0.035, 0.22, 6), 0x3a4a30, -0.15, 0.035, 0.35, 0, 1.9, PI / 2),
    lump(0.1, 0x7a8288, 0.6, 0.04, -0.05, 1.3, 0.5, 1),
  ]);
}

// A body bag, dark and zipped, its tag on it.
function bodyBag(): THREE.BufferGeometry {
  const bag = 0x2c2d26;
  return built([
    part(cyl(0.27, 0.27, 1.4, 8), bag, 0, 0.135, 0, 0, 0, PI / 2, 0.5, 1, 1),
    lump(0.27, darker(bag, 0.9), 0.72, 0.12, 0, 0.6, 0.48, 1), lump(0.25, bag, -0.72, 0.11, 0, 0.55, 0.45, 0.95),
    bx(1.55, 0.012, 0.03, 0x7a7c74, 0, 0.27, 0.04),
    bx(0.08, 0.012, 0.06, PAL.medWhite, 0.82, 0.22, 0.12, 0, 0.3, 0),
    bx(0.1, 0.03, 0.04, PAL.ink, -0.3, 0.13, 0.27), bx(0.1, 0.03, 0.04, PAL.ink, 0.3, 0.13, -0.27),
  ]);
}

// A grave: a mound of dirt towards the camera and a cross of two sticks at its head.
function grave(): THREE.BufferGeometry {
  return built([
    lump(0.5, PAL.dirt, 0, 0.06, 0.1, 0.85, 0.3, 2.0), lump(0.3, PAL.dirtDark, 0.1, 0.12, -0.2, 0.9, 0.3, 1.2),
    bx(0.07, 0.95, 0.05, WOOD, 0, 0.47, -0.85), bx(0.5, 0.06, 0.05, WOOD, 0, 0.72, -0.85),
    lump(0.06, PAL.stone, -0.25, 0.02, 0.6, 1, 0.6, 1), lump(0.05, PAL.stoneDark, 0.3, 0.02, -0.4, 1, 0.6, 1),
  ]);
}

// What the last people here painted on the ground in white, for whoever flew over or came
// after: each its own kind, a line of text or two. Short ones are painted larger.
const WRITINGS: Record<string, string[]> = {
  help: ['HELP'], sos: ['SOS'], hope: ['ALL HOPE', 'IS GONE'], alive: ['ALIVE INSIDE'], dead: ['DEAD INSIDE'],
  cure: ['NO CURE'], god: ['GOD HELP US'], forgive: ['FORGIVE US'], back: ['TURN BACK'], food: ['SEND FOOD'],
  here: ['THEY ARE', 'HERE'], run: ['RUN'], still: ['WE ARE', 'STILL HERE'], fuel: ['NO FUEL'], save: ['SAVE US'],
};
function writingPx(lines: string[]): number {
  const cols = Math.max(...lines.map((l) => l.length)) * 4 - 1;
  return Math.min(0.34, Math.max(0.2, 7.2 / cols));
}
// How far a writing reaches to either side, in metres.
function writingHalf(lines: string[]): number {
  return (Math.max(...lines.map((l) => l.length)) * 4 - 1) * writingPx(lines) * M / 2;
}
// How far it reaches towards and away from the camera.
function writingDeep(lines: string[]): number {
  return (lines.length * 7 - 2) * writingPx(lines) * M / 2;
}
// The can lies where it was dropped, a little paint run out of it.
function writing(lines: string[]): THREE.BufferGeometry {
  const px = writingPx(lines), n = lines.length, ps: Part[] = [];
  lines.forEach((l, i) => ps.push(...text(l, px, CHALK, 0, 0.02, (i - (n - 1) / 2) * 7 * px, true)));
  const end = writingHalf(lines) / M + 0.5, z = (n - 1) * 3.5 * px + px;
  return built([...ps, disc(0.12, CHALK, end, 0.01, z), lump(0.12, PAL.steelDark, end + 0.1, 0.06, z - 0.3, 1, 1.4, 1)]);
}

// A crow, a little larger than life to read at the game's zoom: perched with its wings folded,
// or in flight with them up or down.
function crow(fly: number): THREE.BufferGeometry {
  const black = 0x22211e, wing = 0x2d2b27;
  const ps: Part[] = [
    lump(0.1, black, 0, 0.17, 0, 1.6, 0.85, 0.85),
    lump(0.06, black, 0.15, 0.24, 0, 1, 1, 0.9),
    part(new THREE.ConeGeometry(0.022, 0.09, 4), 0x3a3834, 0.23, 0.235, 0, 0, 0, -PI / 2),
    bx(0.16, 0.02, 0.08, wing, -0.19, 0.16, 0, 0, 0, 0.25),
  ];
  if (fly === 0) {
    ps.push(bx(0.22, 0.05, 0.03, wing, -0.02, 0.18, 0.08, 0, 0, 0.1), bx(0.22, 0.05, 0.03, wing, -0.02, 0.18, -0.08, 0, 0, 0.1));
    ps.push(rod([0.0, 0.1, 0.03], [0.02, 0, 0.03], 0.008, 0x3a3834, 3), rod([0.0, 0.1, -0.03], [0.02, 0, -0.03], 0.008, 0x3a3834, 3));
  } else {
    for (const s of [1, -1]) ps.push(bx(0.13, 0.015, 0.34, wing, 0, 0.18 + fly * 0.08, s * 0.2, s * fly * 0.6, 0, 0));
  }
  return built(ps, M * 1.4);
}

// ---- The countryside, the roadside and what the army left ----

const STRAW = 0x8c7c4e, STRAW_DARK = 0x5e5232, STRAW_PALE = 0x9c8c5c;
const HIDE = 0x4c3a2a, WOOL = 0x8e8770, BRASS = 0xb08c44, DRAB = 0x51543a, DRAB_DARK = 0x3a3c28, GALV = 0x80827a;

// A flat patch on the ground, seg triangles: cheaper than a disc where only its top shows.
function spot(r: number, col: number, x: number, y: number, z: number, sx = 1, sz = 1, seg = 8, ry = 0): Part {
  const g = new THREE.CircleGeometry(r, seg);
  g.rotateX(-PI / 2);
  return part(g, col, x, y, z, 0, ry, 0, sx, 1, sz);
}
// A flat quad on the ground, w along x and d along z.
function quad(w: number, d: number, col: number, x: number, y: number, z: number, ry = 0): Part {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-PI / 2);
  return part(g, col, x, y, z, 0, ry, 0);
}
// Parts built round their own origin, moved as one.
function moved(ps: Part[], x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): Part[] {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
  for (const p of ps) p.geo.applyMatrix4(m);
  return ps;
}

// A round bale lying on its curve, gone grey-gold, its rolled end and twine showing, loose hay
// round its foot. Rotted or burnt by its instance's tint.
function hayRound(): THREE.BufferGeometry {
  const r = 0.62, l = 1.15, y = r * 0.86;
  const ps: Part[] = [
    spot(0.85, STRAW_DARK, 0.15, 0.006, 0.05, 1.15, 1.0, 7),
    part(cyl(r, r, l, 10), STRAW, 0, y, 0, PI / 2, 0, 0, 1, 1, 0.86),
  ];
  for (const s of [1, -1]) {
    const end = new THREE.CircleGeometry(r * 0.84, 9), core = new THREE.CircleGeometry(r * 0.42, 7);
    ps.push(part(end, STRAW_DARK, 0, y, s * (l / 2 + 0.004), 0, s > 0 ? 0 : PI, 0, 1, 0.86, 1));
    ps.push(part(core, STRAW_PALE, 0.03, y + 0.02, s * (l / 2 + 0.008), 0, s > 0 ? 0 : PI, 0, 1, 0.86, 1));
    ps.push(part(new THREE.CylinderGeometry(r + 0.012, r + 0.012, 0.03, 10, 1, true), darker(STRAW, 0.55), 0, y, s * 0.3, PI / 2, 0, 0, 1, 1, 0.86));
  }
  return built(ps);
}

// Small square bales: two side by side, one thrown on top, one burst and spread.
function haySquare(): THREE.BufferGeometry {
  const bale = (col: number): Part[] => [
    bx(0.92, 0.38, 0.46, col, 0, 0.19, 0),
    bx(0.03, 0.39, 0.47, darker(col, 0.6), 0.22, 0.19, 0), bx(0.03, 0.39, 0.47, darker(col, 0.6), -0.22, 0.19, 0),
  ];
  return built([
    spot(0.6, STRAW_DARK, -0.7, 0.006, 0.3, 1.3, 1, 7),
    ...moved(bale(STRAW), 0, 0, -0.05, 0.08),
    ...moved(bale(darker(STRAW, 0.9)), 0.04, 0, 0.47, -0.06),
    ...moved(bale(STRAW_PALE), 0.12, 0.38, 0.2, 0.55),
    lump(0.24, STRAW, -0.95, 0.04, 0.35, 1.8, 0.3, 1.2, 0.4),
  ]);
}

// A scarecrow on its post, arms out along a crossbar in a rotten coat, a sacking head drooped
// under a hat, straw out of the cuffs. Leaning, as everything here is.
function scarecrow(): THREE.BufferGeometry {
  const coat = 0x5a4c36, coatDark = darker(coat, 0.72), hat = PAL.leatherDark;
  return built([
    bx(0.08, 2.05, 0.08, WOOD_DARK, 0, 1.02, 0),
    bx(0.06, 0.06, 1.45, WOOD_DARK, 0, 1.52, 0),
    bx(0.24, 0.62, 0.48, coat, 0.03, 1.22, 0),
    bx(0.25, 0.3, 0.2, coatDark, 0.03, 0.82, 0.12), bx(0.25, 0.22, 0.22, coat, 0.03, 0.86, -0.12),
    bx(0.26, 0.4, 0.04, coatDark, 0.04, 1.3, 0),
    bx(0.15, 0.15, 0.5, coat, 0, 1.5, 0.43), bx(0.15, 0.15, 0.5, coatDark, 0, 1.5, -0.43),
    bx(0.12, 0.22, 0.04, coatDark, 0.01, 1.36, 0.6), bx(0.12, 0.16, 0.04, coat, 0.01, 1.38, -0.56),
    bx(0.07, 0.18, 0.1, STRAW_PALE, 0, 1.42, 0.72), bx(0.07, 0.16, 0.1, STRAW_PALE, 0, 1.43, -0.72),
    bx(0.08, 0.2, 0.14, STRAW_PALE, 0.04, 0.66, 0.02),
    lump(0.15, PAL.canvasLight, 0.06, 1.72, 0.02, 1, 1.1, 1),
    bx(0.03, 0.03, 0.05, PAL.ink, 0.2, 1.74, 0.06), bx(0.03, 0.03, 0.05, PAL.ink, 0.2, 1.74, -0.04),
    part(cyl(0.24, 0.24, 0.03, 8), hat, 0.07, 1.86, 0.02, 0.15, 0, -0.18),
    part(cyl(0.11, 0.13, 0.15, 7), hat, 0.06, 1.94, 0.02, 0.15, 0, -0.18),
  ]);
}

// A wheelbarrow tipped on its side, its tray rusted through, handles in the grass.
function wheelbarrow(): THREE.BufferGeometry {
  const tray = mute(0x456048, 0.6), td = darker(tray, 0.75);
  const ps: Part[] = [
    bx(0.6, 0.03, 0.48, td, 0.05, 0.3, 0),
    bx(0.74, 0.26, 0.03, tray, 0.06, 0.44, 0.28, 0.3, 0, 0), bx(0.74, 0.26, 0.03, tray, 0.06, 0.44, -0.28, -0.3, 0, 0),
    bx(0.03, 0.28, 0.6, td, 0.43, 0.44, 0, 0, 0, -0.55), bx(0.03, 0.24, 0.52, tray, -0.3, 0.42, 0, 0, 0, 0.2),
    bx(0.24, 0.16, 0.035, PAL.rust, 0.1, 0.42, 0.3, 0.3, 0, 0),
    rod([-1.0, 0.52, 0.22], [0.35, 0.28, 0.17], 0.025, WOOD, 4), rod([-1.0, 0.52, -0.22], [0.35, 0.28, -0.17], 0.025, WOOD, 4),
    rod([-0.32, 0.3, 0.2], [-0.36, 0.0, 0.22], 0.018, PAL.steelDark, 3), rod([-0.32, 0.3, -0.2], [-0.36, 0.0, -0.22], 0.018, PAL.steelDark, 3),
    part(torus(0.17, 0.05, 3, 8), PAL.rubber, 0.52, 0.17, 0),
  ];
  return built(moved(ps, 0, 0.3, -0.05, 0, 1.3, 0));
}

// A galvanised trough by a field gate, green water standing in it and the ground trodden to mud.
function trough(): THREE.BufferGeometry {
  const d = darker(GALV, 0.72);
  return built([
    spot(0.95, PAL.mud, 0.1, 0.006, 0.05, 1.4, 0.85, 9),
    bx(1.8, 0.04, 0.44, d, 0, 0.06, 0),
    bx(1.8, 0.46, 0.035, GALV, 0, 0.29, 0.26, 0.12, 0, 0), bx(1.8, 0.46, 0.035, darker(GALV, 0.88), 0, 0.29, -0.26, -0.12, 0, 0),
    bx(0.035, 0.46, 0.58, d, 0.9, 0.29, 0), bx(0.035, 0.46, 0.58, d, -0.9, 0.29, 0),
    bx(1.76, 0.02, 0.56, 0x34372a, 0, 0.4, 0), bx(0.5, 0.022, 0.32, 0x4c5232, 0.45, 0.405, 0.06),
    bx(1.84, 0.04, 0.05, lighter(GALV, 0.1), 0, 0.52, 0.31), bx(1.84, 0.04, 0.05, lighter(GALV, 0.1), 0, 0.52, -0.31),
    bx(0.36, 0.22, 0.02, PAL.rust, -0.45, 0.26, 0.3, 0.12, 0, 0),
  ]);
}

// A stone well head with its boards off and a cast iron hand pump beside it, a bucket dropped.
function wellHead(): THREE.BufferGeometry {
  return built([
    part(cyl(0.58, 0.62, 0.45, 9), PAL.stone, 0, 0.225, 0),
    part(cyl(0.6, 0.6, 0.06, 9), PAL.stoneDark, 0, 0.47, 0),
    spot(0.44, PAL.ink, 0, 0.505, 0, 1, 1, 9),
    bx(0.16, 0.04, 1.15, WOOD, 0.22, 0.52, 0, 0, 0.05, 0.06), bx(0.16, 0.04, 1.1, WOOD_DARK, -0.85, 0.02, 0.35, 0, 0.7, 0),
    bx(0.12, 0.95, 0.12, PAL.steelDark, -0.25, 0.475, -0.75), bx(0.16, 0.12, 0.16, PAL.steelDark, -0.25, 0.98, -0.75),
    rod([-0.2, 0.75, -0.75], [0.02, 0.68, -0.75], 0.03, PAL.steelDark, 4),
    rod([-0.3, 1.0, -0.75], [-0.78, 1.32, -0.75], 0.025, PAL.steelDark, 4),
    part(cyl(0.12, 0.1, 0.24, 7), GALV, 0.62, 0.1, -0.55, PI / 2, 0.5, 0),
  ]);
}

// A farm cart down on one side where its wheel came off, the wheel lying by it, shafts in the dirt.
function cart(): THREE.BufferGeometry {
  const wheel = (spokes: number): Part[] => {
    const ps: Part[] = [part(torus(0.55, 0.05, 3, 10), WOOD_DARK, 0, 0, 0), bx(0.16, 0.16, 0.16, WOOD_DARK, 0, 0, 0)];
    for (let i = 0; i < spokes; i++) {
      const a = i * PI / spokes;
      ps.push(rod([-Math.cos(a) * 0.52, -Math.sin(a) * 0.52, 0], [Math.cos(a) * 0.52, Math.sin(a) * 0.52, 0], 0.022, WOOD, 3));
    }
    return ps;
  };
  const bed: Part[] = [];
  for (let i = 0; i < 4; i++) bed.push(bx(2.0, 0.05, 0.25, i % 2 ? WOOD : lighter(WOOD, 0.08), 0, 0, -0.45 + i * 0.3 + (i > 1 ? 0.04 : 0)));
  bed.push(
    bx(2.0, 0.3, 0.05, WOOD_DARK, 0, 0.17, 0.62), bx(2.0, 0.3, 0.05, WOOD_DARK, 0, 0.17, -0.62), bx(0.05, 0.3, 1.25, WOOD_DARK, 0.98, 0.17, 0),
    bx(2.1, 0.1, 0.1, WOOD_DARK, 0, -0.08, 0.4), bx(2.1, 0.1, 0.1, WOOD_DARK, 0, -0.08, -0.4),
    bx(0.08, 0.08, 1.5, PAL.steelDark, 0.1, -0.16, 0),
  );
  // Resting on its +z wheel, its -z side down on the ground.
  const tilt = Math.atan2(0.5, 1.5);
  return built([
    spot(1.3, PAL.dirtDark, 0.2, 0.006, 0, 1.5, 1, 9),
    ...moved(bed, 0, 0.42, 0, 0, -tilt, 0),
    ...moved(wheel(3), 0.1, 0.55, 0.78),
    ...moved(wheel(2), -0.3, 0.06, -1.6, 0.4, PI / 2, 0),
    rod([1.0, 0.2, 0.3], [2.6, 0.03, 0.45], 0.04, WOOD_DARK, 3), rod([1.0, 0.05, -0.32], [2.55, 0.03, -0.5], 0.04, WOOD_DARK, 3),
  ]);
}

// Feed sacks dumped in a heap, one split with its grain run out.
function sacks(): THREE.BufferGeometry {
  const printed = 0x8e8668;
  return built([
    spot(0.4, STRAW, 0.55, 0.008, 0.25, 1.3, 1, 7),
    lump(0.24, PAL.canvas, 0, 0.1, 0, 2.0, 0.7, 1.3, 0.2),
    lump(0.24, printed, 0.05, 0.11, 0.42, 2.0, 0.7, 1.3, -0.15),
    lump(0.22, PAL.canvasLight, 0.0, 0.29, 0.2, 2.0, 0.65, 1.2, 0.5),
    lump(0.22, darker(PAL.canvas, 0.85), 0.4, 0.06, 0.15, 1.6, 0.45, 1.3, 0.9),
  ]);
}

// A cow dead in the field, on its side, legs stiff out from the swollen belly; the crows have
// opened it to the ribs.
function carcass(): THREE.BufferGeometry {
  const hide = HIDE, pale = 0x8a8270, hoof = PAL.ink;
  const ps: Part[] = [
    spot(1.0, OLD_BLOOD, 0, 0.006, 0.2, 1.6, 1, 9),
    lump(0.5, hide, 0, 0.24, 0, 2.2, 0.55, 1.2),
    lump(0.3, pale, 0.35, 0.44, -0.2, 1.6, 0.35, 1.0, 0.3),
    lump(0.25, BLOOD, -0.3, 0.46, 0.1, 1.5, 0.28, 0.9),
    lump(0.21, hide, 1.3, 0.13, 0.3, 1.9, 0.6, 0.95, 0.5),
    bx(0.2, 0.12, 0.16, darker(hide, 0.55), 1.62, 0.07, 0.48, 0, 0.5, 0),
    rod([1.2, 0.24, 0.18], [1.12, 0.3, 0.0], 0.025, BONE, 3),
    rod([-1.1, 0.2, -0.1], [-1.6, 0.03, -0.2], 0.025, darker(hide, 0.6), 3),
  ];
  for (let i = 0; i < 3; i++) ps.push(rod([-0.1 - i * 0.17, 0.4, -0.12], [-0.15 - i * 0.17, 0.48, 0.34], 0.03, BONE, 3));
  // The legs stiff out along the ground, the front ones forward and the hind ones back.
  for (const [x, z, ex, ez] of [[0.7, 0.45, 1.35, 0.95], [0.5, 0.55, 1.1, 1.15], [-0.7, 0.45, -1.35, 0.95], [-0.5, 0.55, -1.05, 1.2]]) {
    ps.push(rod([x, 0.14, z], [ex, 0.08, ez], 0.065, hide, 4, 0.05), rod([ex, 0.08, ez], [ex + (ex > 0 ? 0.1 : -0.1), 0.07, ez + 0.08], 0.05, hoof, 3));
  }
  return built(ps);
}

// A dead sheep, a dirty heap of wool with its black face and thin legs out.
function sheep(): THREE.BufferGeometry {
  const ps: Part[] = [
    spot(0.5, OLD_BLOOD, 0, 0.005, 0.05, 1.5, 1, 8),
    lump(0.36, WOOL, 0, 0.22, 0, 1.6, 0.62, 1.05),
    lump(0.18, lighter(WOOL, 0.08), -0.15, 0.33, -0.08, 1.6, 0.6, 1),
    bx(0.24, 0.13, 0.13, 0x2a2622, 0.62, 0.12, 0.12, 0, 0.4, 0.2),
  ];
  for (const [x, ez] of [[0.3, 0.75], [0.15, 0.7], [-0.3, 0.75], [-0.42, 0.68]]) ps.push(rod([x, 0.16, 0.25], [x + 0.05, 0.22, ez], 0.025, 0x2a2622, 3));
  return built(ps);
}

// A bicycle let fall on its side, front wheel turned.
function bicycle(): THREE.BufferGeometry {
  const frame = mute(0x2e5a7a, 0.6), r = 0.022;
  const wheel = (x: number, ry: number): Part[] => [part(torus(0.33, 0.024, 3, 10), PAL.rubber, x, 0.33, 0, 0, ry, 0)];
  const ps: Part[] = [
    ...wheel(-0.52, 0), ...wheel(0.55, 0.4),
    rod([-0.52, 0.33, 0], [-0.05, 0.3, 0], r, frame, 3), rod([-0.05, 0.3, 0], [-0.15, 0.84, 0], r, frame, 3),
    rod([-0.15, 0.84, 0], [0.4, 0.86, 0], r, frame, 3), rod([-0.05, 0.3, 0], [0.42, 0.78, 0], r * 1.2, frame, 3),
    rod([-0.15, 0.82, 0], [-0.52, 0.33, 0], r * 0.8, frame, 3), rod([0.41, 0.88, 0], [0.55, 0.33, 0], r, PAL.steel, 3),
    rod([0.38, 1.0, -0.04], [0.42, 1.0, 0.3], r, PAL.steel, 3), rod([0.4, 0.88, 0], [0.4, 1.0, 0], r, PAL.steel, 3),
    bx(0.24, 0.05, 0.1, PAL.ink, -0.17, 0.89, 0),
  ];
  return built(moved(ps, 0, 0.06, 0, 0, -PI / 2 + 0.1, 0));
}

// A mattress dragged out and left, sagging, ticking stripes under the stains.
function mattress(): THREE.BufferGeometry {
  const tick = 0xa29a80, stripe = 0x6a7078;
  const half = (x: number, rz: number, col: number): Part[] => {
    const ps: Part[] = [bx(0.98, 0.17, 0.92, col, 0, 0.085, 0)];
    for (const z of [-0.3, -0.1, 0.1, 0.3]) ps.push(bx(0.98, 0.004, 0.035, stripe, 0, 0.172, z));
    return moved(ps, x, 0, 0, 0, 0, rz);
  };
  return built([
    ...half(0.48, 0.03, tick), ...half(-0.48, -0.05, darker(tick, 0.92)),
    spot(0.26, 0x7a6436, 0.3, 0.2, 0.15, 1.4, 1, 7), spot(0.18, OLD_BLOOD, -0.55, 0.19, -0.2, 1.2, 1, 7),
    spot(0.12, 0x6a5430, -0.2, 0.19, 0.3, 1, 1, 6),
  ]);
}

// An armchair carried out of a house and left facing the road, its cushion split.
function armchair(): THREE.BufferGeometry {
  const fab = mute(0x6a6a3a, 0.55), fd = darker(fab, 0.75);
  return built([
    bx(0.8, 0.26, 0.82, fd, 0, 0.2, 0),
    bx(0.62, 0.16, 0.56, fab, 0.06, 0.4, 0),
    bx(0.24, 0.62, 0.84, fab, -0.3, 0.7, 0, 0, 0, 0.14),
    bx(0.78, 0.22, 0.15, fd, 0.02, 0.48, 0.34), bx(0.78, 0.22, 0.15, fd, 0.02, 0.48, -0.34),
    lump(0.1, 0xb0a888, 0.15, 0.5, -0.1, 1.5, 0.5, 1.2),
    bx(0.18, 0.12, 0.012, darker(fab, 0.5), -0.15, 0.82, 0.42),
    bx(0.06, 0.07, 0.76, WOOD_DARK, 0.34, 0.035, 0), bx(0.06, 0.07, 0.76, WOOD_DARK, -0.34, 0.035, 0),
  ]);
}

// A wheelie bin knocked on its side, lid flung open and the rubbish out of it.
function bin(): THREE.BufferGeometry {
  const c = mute(0x3a5a40, 0.55);
  return built([
    bx(0.98, 0.58, 0.66, c, 0, 0.29, 0),
    bx(0.01, 0.5, 0.58, PAL.ink, 0.495, 0.29, 0),
    bx(0.75, 0.03, 0.7, darker(c, 0.85), 0.9, 0.02, -0.12, 0, 0.25, 0),
    part(cyl(0.1, 0.1, 0.06, 5), PAL.rubber, -0.42, 0.66, 0.25, PI / 2, 0, 0), part(cyl(0.1, 0.1, 0.06, 5), PAL.rubber, -0.42, 0.66, -0.25, PI / 2, 0, 0),
    lump(0.16, 0x2a2a26, 0.65, 0.12, 0.08, 1.3, 0.7, 1), lump(0.13, 0x5a5448, 0.85, 0.08, 0.32, 1.2, 0.55, 1),
    bx(0.3, 0.006, 0.22, 0xa8a088, 1.05, 0.012, 0.35, 0, 0.6, 0), bx(0.24, 0.006, 0.2, 0x8a8270, 0.75, 0.012, -0.4, 0, 1.4, 0),
  ]);
}

// A czech hedgehog: three steel angles welded square to each other, standing on three ends.
function hedgehog(): THREE.BufferGeometry {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 1, 1).normalize(), UP);
  const L = 0.85, cy = L / Math.sqrt(3) + 0.02, ps: Part[] = [];
  const cols = [PAL.steel, darker(PAL.steel, 0.8), blend(PAL.steel, PAL.rust, 0.45)];
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach(([ax, ay, az], i) => {
    const d = new THREE.Vector3(ax, ay, az).applyQuaternion(q), o = new THREE.Vector3(ay, az, ax).applyQuaternion(q).multiplyScalar(0.045);
    ps.push(rod([-d.x * L, cy - d.y * L, -d.z * L], [d.x * L, cy + d.y * L, d.z * L], 0.05, cols[i], 4));
    ps.push(rod([-d.x * L + o.x, cy - d.y * L + o.y, -d.z * L + o.z], [d.x * L + o.x, cy + d.y * L + o.y, d.z * L + o.z], 0.035, darker(cols[i], 0.75), 4));
  });
  ps.push(bx(0.14, 0.14, 0.14, PAL.rust, 0, cy, 0, 0.6, 0.4, 0.3));
  return built(ps);
}

// Ammunition left where the line was: green steel cans, one open on its side, a crate with
// its lid off.
function ammo(): THREE.BufferGeometry {
  const can = (col: number): Part[] => [bx(0.3, 0.19, 0.14, col, 0, 0.095, 0), bx(0.31, 0.025, 0.15, darker(col, 0.7), 0, 0.17, 0), bx(0.1, 0.02, 0.03, PAL.ink, 0, 0.2, 0)];
  return built([
    ...moved(can(DRAB), 0.1, 0, -0.1, 0.1), ...moved(can(darker(DRAB, 0.9)), 0.12, 0.19, -0.08, -0.15),
    ...moved(can(DRAB), 0.45, 0.07, 0.25, 1.2, PI / 2),
    bx(0.85, 0.3, 0.45, 0x5a5636, -0.45, 0.15, 0.1, 0, 0.2, 0), bx(0.78, 0.01, 0.38, PAL.ink, -0.45, 0.301, 0.1, 0, 0.2, 0),
    bx(0.85, 0.03, 0.45, 0x5a5636, -0.55, 0.015, 0.68, 0, -0.3, 0),
  ]);
}

// Spent brass in the grass where someone fired a long time, an empty magazine and a link belt.
function casings(): THREE.BufferGeometry {
  const ps: Part[] = [spot(0.5, PAL.dirtDark, 0, 0.005, 0, 1.3, 1, 7)];
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, d = 0.1 + (i * 0.37 % 1) * 0.5;
    ps.push(part(cyl(0.028, 0.028, 0.13, 3), i % 4 ? BRASS : darker(BRASS, 0.7), Math.cos(a) * d * 1.3, 0.028, Math.sin(a) * d, 0, a, PI / 2));
  }
  ps.push(bx(0.2, 0.03, 0.07, PAL.steelDark, 0.4, 0.016, -0.3, 0, 0.7, 0), rod([-0.5, 0.012, 0.1], [-0.1, 0.012, 0.35], 0.015, darker(BRASS, 0.6), 3));
  return built(ps);
}

// A ring of sandbags half fallen in, the top course spilled outside it.
function sandbags(): THREE.BufferGeometry {
  const ps: Part[] = [], cols = [0x6c6044, 0x62583c, 0x74684a];
  const bag = (a: number, rr: number, y: number, k: number, extra = 0): Part => {
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    return bx(0.5, 0.15, 0.27, cols[k % 3], x, y + 0.075, z, 0, -a + PI / 2 + extra, 0);
  };
  for (let i = 0; i < 6; i++) ps.push(bag(-1.15 + i * 0.46, 1.05, 0, i));
  for (const i of [0, 1, 3, 4]) ps.push(bag(-0.92 + i * 0.46, 1.05, 0.15, i + 1, 0.15));
  ps.push(bag(0.2, 1.55, 0, 2, 0.6), bag(-0.4, 1.6, 0, 1, -0.5));
  return built(ps);
}

// An army stretcher left on the ground, a stain on the canvas and the blanket thrown off.
function stretcher(): THREE.BufferGeometry {
  return built([
    rod([-1.05, 0.1, 0.27], [1.05, 0.1, 0.27], 0.022, WOOD, 4), rod([-1.05, 0.1, -0.27], [1.05, 0.1, -0.27], 0.022, WOOD, 4),
    bx(1.75, 0.015, 0.52, DRAB, 0, 0.1, 0),
    bx(0.03, 0.03, 0.56, PAL.steelDark, 0.75, 0.06, 0), bx(0.03, 0.03, 0.56, PAL.steelDark, -0.75, 0.06, 0),
    spot(0.18, BLOOD, 0.15, 0.111, 0.02, 1.4, 1, 7),
    lump(0.22, 0x5e5a4e, -1.2, 0.05, -0.45, 1.8, 0.35, 1.3, 0.5),
  ]);
}

// A soldier buried where he fell: a low mound, his rifle stuck in it muzzle down, his helmet on the butt.
function fieldGrave(): THREE.BufferGeometry {
  const helmet = new THREE.SphereGeometry(0.15, 8, 3, 0, 2 * PI, 0, PI / 2);
  return built([
    lump(0.45, PAL.dirt, 0, 0.05, 0, 1.9, 0.32, 0.85),
    rod([0.88, 0, 0], [0.88, 0.72, 0], 0.016, PAL.steelDark, 4),
    bx(0.09, 0.2, 0.05, PAL.steelDark, 0.88, 0.78, 0), bx(0.1, 0.32, 0.05, PAL.woodDark, 0.9, 0.98, 0, 0, 0, 0.05),
    part(helmet, DRAB, 0.9, 1.08, 0, 0, 0, 0.12, 1, 0.8, 1),
    part(cyl(0.17, 0.17, 0.015, 6), DRAB_DARK, 0.9, 1.08, 0, 0, 0, 0.12),
    bx(0.02, 0.06, 0.035, PAL.steelLit, 0.92, 0.86, 0.035),
  ]);
}

// A supply drop that came too late: the canopy spread flat over the grass, in alternating gores,
// heaped over the crate at one side, its lines trailing.
function parachute(): THREE.BufferGeometry {
  const a = 0x6c6a50, b = 0x5c5c44, ps: Part[] = [bx(0.8, 0.5, 0.8, WOOD_DARK, 0.9, 0.25, 0)];
  for (let i = 0; i < 8; i++) {
    const rr = 1.45 + ((i * 5) % 8) * 0.07;
    const g = new THREE.CylinderGeometry(rr, rr, 0.02, 2, 1, false, i * PI / 4, PI / 4);
    ps.push(part(g, i % 2 ? a : b, -0.6, 0.03 + (i % 2) * 0.004, 0, 0, 0, 0, 1.15, 1, 1));
  }
  ps.push(part(new THREE.ConeGeometry(0.72, 0.62, 8), a, 0.9, 0.3, 0, 0, 0.2, 0, 1, 1, 1));
  ps.push(lump(0.3, lighter(a, 0.05), -0.5, 0.05, 0.1, 2.4, 0.3, 0.6, 0.5));
  for (const z of [-0.5, 0, 0.5]) ps.push(rod([1.25, 0.02, z * 0.6], [2.3, 0.01, z * 1.4], 0.01, 0x4a4a3a, 3));
  return built(ps);
}

// The tracks a tank left across the ground, two ruts of dark mud with the cleats' marks.
function ruts(): THREE.BufferGeometry {
  const ps: Part[] = [], n = 10, seg = 0.72, mud = darker(PAL.mud, 0.95);
  for (let i = 0; i < n; i++) {
    const x = -3.6 + (i + 0.5) * seg, bend = 0.03 * x * x, ry = -Math.atan(0.06 * x);
    for (const s of [-1, 1]) {
      ps.push(quad(seg + 0.04, 0.5, i % 3 ? mud : darker(mud, 0.9), x, 0.018, s * 1.15 + bend, ry));
      ps.push(quad(0.1, 0.5, darker(mud, 0.7), x + 0.2, 0.021, s * 1.15 + bend, ry));
    }
  }
  return built(ps);
}

// Torn skin off a wreck: sheets of painted metal, bent and lying about, one propped on another.
function scrap(): THREE.BufferGeometry {
  const grey = 0x6a6c62;
  return built([
    bx(0.9, 0.02, 0.7, DRAB, 0, 0.02, 0, 0, 0.3, 0.06), bx(0.6, 0.02, 0.7, darker(DRAB, 0.85), 0.68, 0.12, 0.25, 0, 0.3, 0.4),
    bx(0.8, 0.02, 0.5, grey, -0.6, 0.18, -0.35, 0.35, -0.4, 0), bx(0.75, 0.04, 0.03, PAL.ink, -0.6, 0.2, -0.3, 0.35, -0.4, 0),
    bx(0.5, 0.02, 0.35, darker(grey, 0.8), -0.2, 0.02, 0.6, 0, 1.2, 0.1),
    bx(0.04, 0.04, 0.9, PAL.steelDark, 0.3, 0.03, -0.5, 0, 0.8, 0),
    bx(0.3, 0.025, 0.2, PAL.rust, 0.1, 0.035, 0.15, 0, 0.3, 0.06),
  ]);
}

// A rotor blade off a crashed helicopter, bent into the ground, its tip striped; the stub of another.
function rotor(): THREE.BufferGeometry {
  const c = 0x34362f, tip = mute(PAL.hardHat, 0.5);
  return built([
    part(cyl(0.16, 0.18, 0.2, 7), PAL.steelDark, -2.1, 0.1, 0),
    bx(1.6, 0.05, 0.36, c, -1.25, 0.06, 0, 0, 0, 0.02),
    bx(1.5, 0.05, 0.34, c, 0.25, 0.25, 0.05, 0.1, 0.1, 0.25),
    bx(1.2, 0.05, 0.32, c, 1.5, 0.3, 0.25, 0.45, 0.3, -0.3),
    bx(0.3, 0.052, 0.33, tip, 2.05, 0.12, 0.4, 0.45, 0.3, -0.3),
    bx(1.0, 0.05, 0.34, darker(c, 0.85), -1.7, 0.05, -0.75, 0, -0.9, 0),
    bx(0.12, 0.06, 0.3, PAL.ink, -1.25, 0.05, -1.15, 0, -0.9, 0),
  ]);
}

// A long scorch where something burning skidded: char and ash thinning to a point, bits of it along the way.
function scorchStreak(): THREE.BufferGeometry {
  const ps: Part[] = [];
  for (let i = 0; i < 6; i++) {
    const x = 2.4 - i * 1.0, r = 0.85 - i * 0.12;
    ps.push(spot(r, i % 2 ? SCORCH : darker(SCORCH, 0.9), x, 0.012 + i * 0.001, Math.sin(i * 1.3) * 0.12, 1.5, 1, 8));
    if (i < 4) ps.push(spot(r * 0.55, CHAR, x + 0.1, 0.02 + i * 0.001, Math.sin(i * 1.3) * 0.12, 1.4, 1, 7));
  }
  ps.push(
    lump(0.12, ASH, 2.0, 0.03, 0.2, 1.5, 0.4, 1),
    bx(0.3, 0.04, 0.18, CHAR, 1.2, 0.03, 0.4, 0, 0.6, 0.1), bx(0.25, 0.02, 0.15, PAL.steelDark, -0.6, 0.025, -0.3, 0, 1.1, 0),
    bx(0.4, 0.03, 0.04, 0x1f1b16, 2.9, 0.03, -0.3, 0, 0.4, 0),
  );
  return built(ps);
}

// Spent signal flares, burnt out where they were thrown: red tubes with black ends, a crust of
// pale residue and a little scorch each.
function flares(): THREE.BufferGeometry {
  const red = 0x8e2c1c, ps: Part[] = [];
  for (const [x, z, a] of [[0, 0, 0.4], [0.7, 0.45, 2.0], [-0.55, 0.5, 4.1]]) {
    ps.push(spot(0.24, SCORCH, x + 0.12, 0.006, z, 1.3, 1, 6), spot(0.09, 0xb4a294, x + 0.17, 0.01, z, 1.2, 1, 5));
    ps.push(part(cyl(0.026, 0.026, 0.3, 5), red, x, 0.026, z, 0, a, PI / 2), part(cyl(0.028, 0.028, 0.05, 4), PAL.ink, x + Math.cos(a) * 0.16, 0.026, z - Math.sin(a) * 0.16, 0, a, PI / 2));
  }
  return built(ps);
}

// A crop field gone to waste, a plot CROP_L by CROP_W metres: furrowed soil with a bare
// headland round it, and rows of the failed crop along the ridges, dry stalks and weed in
// clumps of different heights and colours, long diamonds lit on one flank and shaded on the
// other so they read from above, with gaps where it never came up, shin high at most. The
// middle of the middle row is bare, where the scarecrow stands.
const CROP_L = 7.6, CROP_W = 5.8;
function crop(): THREE.BufferGeometry {
  const ps: Part[] = [quad(CROP_L, CROP_W, blend(PAL.dirtDark, PAL.dirt, 0.45), 0, 0.03, 0)];
  const cols = [STRAW_DARK, blend(STRAW, STRAW_DARK, 0.5), blend(STRAW, PAL.grassDark, 0.5), STRAW, PAL.grassDark, blend(STRAW_DARK, PAL.grass, 0.4), blend(STRAW_DARK, PAL.dirtDark, 0.3)];
  for (let r = 0; r < 7; r++) {
    const z = (r - 3) * 0.74;
    ps.push(quad(CROP_L - 0.9, 0.5, darker(PAL.dirtDark, 0.85), 0, 0.035, z));
    for (let k = 0; k < 13; k++) {
      const x = -3.05 + k * 0.51 + (hash(r, k, 143) - 0.5) * 0.2;
      if ((r === 3 && Math.abs(x) < 0.8) || hash(r, k, 146) < 0.2) continue;
      const h = 0.1 + hash(r, k, 141) ** 1.5 * 0.36;
      ps.push(part(new THREE.ConeGeometry(0.5, 1, 4, 1, true), cols[Math.floor(hash(r, k, 144) * cols.length)], x, 0.035 + h / 2, z + (hash(r, k, 142) - 0.5) * 0.1, 0, (hash(r, k, 147) - 0.5) * 0.2, 0, 0.8 + hash(r, k, 148) * 0.6, h, 0.3 + hash(r, k, 145) * 0.2));
    }
  }
  return built(ps);
}

// ---- Instancing ----

// Kinds below this share of the props drawn at each props step (detail.ts Settings.props,
// 0..5). The set pieces (poles, wires, signs, fences, checkpoints) always stay.
const KEEP = [1, 1, 0.8, 0.65, 0.5, 0.4];
// How far from its spot each of the army's wrecks and the windmill reaches, solid box and looks
// together, in tiles: nothing is laid inside it.
const ARMY_REACH: Partial<Record<number, number>> = { [SiteKind.APC]: 1.6, [SiteKind.BattleTank]: 2.4, [SiteKind.Heli]: 4.2, [SiteKind.Windmill]: 1.7,
  // The farmstead's (farm.ts): the barn's door swings out, its lean-to and hoist past its walls.
  [SiteKind.Barn]: 2.6, [SiteKind.Silo]: 1.2, [SiteKind.Tractor]: 1.2,
  // The wilds' (wilds.ts): the cabin's hide frame and step stand a little past its box; the
  // digger's boom, rock pile and thrown track reach past its front and side.
  [SiteKind.Cabin]: 1.8, [SiteKind.Lookout]: 1.2, [SiteKind.Digger]: 2.6,
  // The deck's small places (smallplaces.ts): the survivors' camp keeps its whole ring for the
  // dressing round its tent (internal/game/smallsites.go campRing).
  [SiteKind.Boathouse]: 2.2, [SiteKind.SurvivorCamp]: CAMP_RING, [SiteKind.WaterTower]: 1.7, [SiteKind.PumpHut]: 1.1,
  // The deck's later big places (bigplaces.ts): each yard keeps its whole ground, a tile past its
  // fence, by its middle and half its diagonal (internal/game/bigsites.go).
  [SiteKind.Scrapyard]: 9.5, [SiteKind.Fairground]: 9.6, [SiteKind.Sawmill]: 8.9 };
const BLOCK = 16;

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3(), _s = new THREE.Vector3();

// One kind of prop over the whole map, sorted into blocks; the blocks in view (or near enough
// to shadow it) are packed to the front of the mesh, and within a block only the share the
// detail level keeps, the essential first.
class Kind {
  private mats: number[] = []; private cols: number[] = []; private keys: number[] = []; private ranks: number[] = [];
  private mesh: THREE.InstancedMesh | null = null;
  private allM = new Float32Array(0); private allC = new Float32Array(0);
  private blocks: { from: number; cut: number[]; cell: Cell }[] = [];
  // The blocks packed at the last cull, how many (-1: none yet), and at what level.
  private on = new Int32Array(0); private nOn = -1; private lv = -1;
  count = 0;

  // shadow: 0 never, 1 at full detail, 2 always. tall: how high it stands and how far its
  // shadow may reach, for culling. r: how far it reaches round where it stands.
  constructor(readonly name: string, readonly geo: THREE.BufferGeometry, readonly shadow: 0 | 1 | 2, readonly r: number, readonly tall = 2) {}

  add(e: ArrayLike<number>, col: number[], rank: number, x: number, z: number): void {
    for (let i = 0; i < 16; i++) this.mats.push(e[i]);
    this.cols.push(col[0], col[1], col[2]);
    this.ranks.push(rank);
    this.keys.push((Math.floor(x / BLOCK) + 8) * 1024 + Math.floor(z / BLOCK) + 8);
  }

  // How many of this kind each detail level draws.
  // Before build.
  counts(): number[] {
    return KEEP.map((k) => this.ranks.filter((r) => r < k).length);
  }

  // cells: the blocks' boxes, shared by the kinds that stand as tall.
  build(group: THREE.Group, mat: THREE.Material, cells: Map<string, Cell>): void {
    const n = this.keys.length;
    this.count = n;
    if (!n) return;
    const order = [...this.keys.keys()].sort((a, b) => this.keys[a] - this.keys[b] || this.ranks[a] - this.ranks[b]);
    this.allM = new Float32Array(n * 16); this.allC = new Float32Array(n * 3);
    let start = 0;
    order.forEach((i, j) => {
      for (let e = 0; e < 16; e++) this.allM[j * 16 + e] = this.mats[i * 16 + e];
      for (let e = 0; e < 3; e++) this.allC[j * 3 + e] = this.cols[i * 3 + e];
      const k = this.keys[i], last = j === n - 1 || this.keys[order[j + 1]] !== k;
      if (!last) return;
      const bx0 = (Math.floor(k / 1024) - 8) * BLOCK, bz0 = (k % 1024 - 8) * BLOCK, reach = 2 + this.tall;
      const cut = KEEP.map((keep) => {
        let c = start;
        while (c <= j && this.ranks[order[c]] < keep) c++;
        return c;
      });
      const ck = k + ':' + this.tall;
      let cell = cells.get(ck);
      if (!cell) {
        cell = { box: new THREE.Box3(new THREE.Vector3(bx0 - reach, -1, bz0 - reach), new THREE.Vector3(bx0 + BLOCK + reach, this.tall, bz0 + BLOCK + reach)), frame: -1, seen: false };
        cells.set(ck, cell);
      }
      this.blocks.push({ from: start, cut, cell });
      start = j + 1;
    });
    this.on = new Int32Array(this.blocks.length);
    this.mats = []; this.cols = []; this.keys = []; this.ranks = [];
    const m = new THREE.InstancedMesh(indexed(this.geo), mat, n);
    m.castShadow = this.shadow > 0; m.receiveShadow = true;
    m.frustumCulled = false;
    m.name = 'wasteland:' + this.name;
    (m.instanceMatrix.array as Float32Array).set(this.allM);
    m.instanceColor = new THREE.InstancedBufferAttribute(this.allC.slice(), 3);
    group.add(m);
    this.mesh = m;
  }

  dispose(): void { this.mesh?.geometry.dispose(); this.mesh?.dispose(); this.geo.dispose(); }

  // shadows: whether the kinds that throw a shadow only at full detail throw one.
  cull(fr: THREE.Frustum, frame: number, level: number, shadows: boolean): void {
    const m = this.mesh;
    if (!m) return;
    const lv = Math.max(0, Math.min(KEEP.length - 1, level));
    const on = this.on;
    let nb = 0, same = lv === this.lv && (this.shadow !== 1 || m.castShadow === shadows);
    for (let b = 0; b < this.blocks.length; b++) {
      if (!cellSeen(this.blocks[b].cell, fr, frame)) continue;
      if (on[nb] !== b) { on[nb] = b; same = false; }
      nb++;
    }
    if (same && nb === this.nOn) return;
    this.nOn = nb; this.lv = lv;
    if (this.shadow === 1) m.castShadow = shadows;
    const a = m.instanceMatrix.array as Float32Array, c = m.instanceColor!.array as Float32Array;
    let n = 0;
    for (let i = 0; i < nb; i++) {
      const { from, cut } = this.blocks[on[i]], to = cut[lv];
      a.set(this.allM.subarray(from * 16, to * 16), n * 16);
      c.set(this.allC.subarray(from * 3, to * 3), n * 3);
      n += to - from;
    }
    m.count = n;
    m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, n * 16); m.instanceMatrix.needsUpdate = true;
    m.instanceColor!.clearUpdateRanges(); m.instanceColor!.addUpdateRange(0, n * 3); m.instanceColor!.needsUpdate = true;
  }
}

// The props' material: painted light, the vertex colour times the instance's, wet and snow
// on it as on the terrain's props. The fog node (fow.ts) darkens what is out of sight.
function propMaterial(): THREE.MeshLambertNodeMaterial {
  const m = painted(new THREE.MeshLambertNodeMaterial());
  const c = vertexColor().rgb.mul(uWet.mul(-0.28).add(1));
  m.colorNode = mix(c, vec3(0.84, 0.87, 0.9), uSnow.mul(0.45).mul(smoothstep(0.35, 0.8, normalWorld.y)));
  m.shadowSide = THREE.DoubleSide;
  return m;
}

// ---- Crows ----

const enum Crow { Perched = 0, Leaving, Away, Returning }
const CROW_SCARE = 4.5, CROW_CREEP = 3, CROW_CLEAR = 8, CROW_ACTIVE = 60;
// How far round a crow it may be seen from, or throw a shadow into the view from: up to 7
// over its perch in flight, and the sun low.
const CROW_REACH = 10;
const _ball = new THREE.Sphere();

class Crows {
  readonly n: number;
  private x: Float32Array; private y: Float32Array; private z: Float32Array; private head: Float32Array;
  private ground: Uint8Array;
  private state: Uint8Array; private t: Float32Array; private dx: Float32Array; private dz: Float32Array;
  private idle: Float32Array; private hop: Float32Array; private peck: Float32Array; private turn: Float32Array;
  private meshes: THREE.InstancedMesh[] = [];
  private cells = new Map<number, number[]>();
  private spare: number[][] = [];
  private clock = 0;

  constructor(perches: number[][], group: THREE.Group, mat: THREE.Material, private geos: THREE.BufferGeometry[]) {
    const n = this.n = perches.length;
    this.x = new Float32Array(n); this.y = new Float32Array(n); this.z = new Float32Array(n); this.head = new Float32Array(n);
    this.ground = new Uint8Array(n);
    this.state = new Uint8Array(n); this.t = new Float32Array(n); this.dx = new Float32Array(n); this.dz = new Float32Array(n);
    this.idle = new Float32Array(n); this.hop = new Float32Array(n); this.peck = new Float32Array(n); this.turn = new Float32Array(n);
    perches.forEach(([x, y, z, h, g], i) => {
      this.x[i] = x; this.y[i] = y; this.z[i] = z; this.head[i] = h; this.ground[i] = g;
      this.idle[i] = hash(i, 3, 77) * 4;
    });
    if (!n) return;
    for (const g of geos) {
      const m = new THREE.InstancedMesh(indexed(g), mat, n);
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.name = 'wasteland:crow';
      this.meshes.push(m);
      group.add(m);
    }
    // Every crow perched at first; one of each flight pose too, so the warm-up builds them.
    this.write(0);
    for (let k = 1; k < 3; k++) { this.place(this.meshes[k], 0, this.x[0], this.y[0] - 3, this.z[0], 0, 0); this.meshes[k].count = 1; }
  }

  dispose(): void { for (const m of this.meshes) { m.geometry.dispose(); m.dispose(); } for (const g of this.geos) g.dispose(); }

  private place(m: THREE.InstancedMesh, j: number, x: number, y: number, z: number, heading: number, pitch: number): void {
    _e.set(0, -heading, pitch);
    _q.setFromEuler(_e);
    _m.compose(_p.set(x, y, z), _q, _s.set(1, 1, 1));
    _m.toArray(m.instanceMatrix.array as Float32Array, j * 16);
  }

  // Each frame: the crows near the view fidget, take off from survivors and creeps that come
  // close, wheel away, and come back once the ground is clear.
  update(game: Game, dt: number, tx: number, tz: number, fr: THREE.Frustum): void {
    if (!this.n) return;
    this.clock += dt;
    const f = game.cur;
    // Where creeps are, in cells of four tiles.
    for (const a of this.cells.values()) { a.length = 0; this.spare.push(a); }
    this.cells.clear();
    for (let i = 0; i < f.nCreeps; i++) {
      const k = (Math.floor(game.rx[i] / 4) + 4) * 4096 + Math.floor(game.ry[i] / 4) + 4;
      let a = this.cells.get(k);
      if (!a) { a = this.spare.pop() ?? []; this.cells.set(k, a); }
      a.push(i);
    }
    for (let i = 0; i < this.n; i++) {
      const x = this.x[i], z = this.z[i];
      if (Math.abs(x - tx) > CROW_ACTIVE || Math.abs(z - tz) > CROW_ACTIVE) continue;
      const perched = this.state[i] === Crow.Perched;
      const threat = this.threat(game, x, z, perched ? CROW_SCARE : CROW_CLEAR, perched ? CROW_CREEP : CROW_CLEAR - 2);
      switch (this.state[i]) {
        case Crow.Perched: {
          if (threat) {
            this.state[i] = Crow.Leaving; this.t[i] = 0;
            const a = threat.a + (Math.random() - 0.5) * 1.2;
            this.dx[i] = Math.cos(a); this.dz[i] = Math.sin(a);
            break;
          }
          this.idle[i] -= dt;
          this.hop[i] = Math.max(0, this.hop[i] - dt * 3); this.peck[i] = Math.max(0, this.peck[i] - dt * 3);
          if (this.idle[i] < 0) {
            this.idle[i] = 0.8 + Math.random() * 3.5;
            const r = Math.random();
            if (r < 0.35) this.turn[i] += (Math.random() - 0.5) * 2.4;
            else if (r < 0.6 && this.ground[i]) { this.hop[i] = 1; this.turn[i] += (Math.random() - 0.5) * 1.2; }
            else if (this.ground[i]) this.peck[i] = 1;
          }
          break;
        }
        case Crow.Leaving:
          this.t[i] += dt / 2.4;
          if (this.t[i] >= 1) { this.state[i] = Crow.Away; this.t[i] = 8 + Math.random() * 10; }
          break;
        case Crow.Away:
          this.t[i] -= dt;
          if (this.t[i] <= 0 && !threat) { this.state[i] = Crow.Returning; this.t[i] = 1; }
          else if (this.t[i] <= 0) this.t[i] = 2;
          break;
        case Crow.Returning:
          if (threat) { this.state[i] = Crow.Leaving; break; }
          this.t[i] -= dt / 3;
          if (this.t[i] <= 0) { this.state[i] = Crow.Perched; this.t[i] = 0; this.idle[i] = 1; }
          break;
      }
    }
    this.write(this.clock, fr);
  }

  // The bearing away from the nearest survivor or creep within r of x, z, or null.
  private threat(game: Game, x: number, z: number, r: number, rc: number): { a: number } | null {
    const f = game.cur;
    for (let i = 0; i < f.nPlayers; i++) {
      const p = f.players[i];
      if (!(p.flags & PF_ALIVE)) continue;
      const px = game.prx[p.id], pz = game.pry[p.id];
      if (Math.hypot(px - x, pz - z) < r) return { a: Math.atan2(z - pz, x - px) };
    }
    const cx = Math.floor(x / 4) + 4, cz = Math.floor(z / 4) + 4, reach = Math.ceil(rc / 4);
    for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
      const a = this.cells.get((cx + dx) * 4096 + cz + dz);
      if (a) for (const i of a) {
        const ex = game.rx[i], ez = game.ry[i];
        if (Math.abs(ex - x) < rc && Math.abs(ez - z) < rc) return { a: Math.atan2(z - ez, x - ex) };
      }
    }
    return null;
  }

  // The crows in view, or near enough to shadow it (all of them without a frustum), to the
  // meshes: drawn and uploaded, not the map's every crow each frame.
  private write(clock: number, fr?: THREE.Frustum): void {
    const counts = [0, 0, 0];
    for (let i = 0; i < this.n; i++) {
      const s = this.state[i];
      if (s === Crow.Away) continue;
      if (fr && !fr.intersectsSphere(_ball.set(_p.set(this.x[i], this.y[i], this.z[i]), CROW_REACH + (s === Crow.Perched ? 0 : 14)))) continue;
      if (s === Crow.Perched) {
        const hop = Math.sin(this.hop[i] * PI) * 0.09, peck = Math.sin(this.peck[i] * PI) * 0.7;
        const h = this.head[i] + this.turn[i];
        this.place(this.meshes[0], counts[0]++, this.x[i] + Math.cos(h) * this.hop[i] * 0.05, this.y[i] + hop, this.z[i] + Math.sin(h) * this.hop[i] * 0.05, h, -peck);
        continue;
      }
      // In flight: up and away along dx, dz, beating its wings, then gliding.
      const t = this.t[i], e = 1 - (1 - t) * (1 - t);
      const x = this.x[i] + this.dx[i] * 14 * t * t, z = this.z[i] + this.dz[i] * 14 * t * t, y = this.y[i] + 7 * e;
      const h = Math.atan2(this.dz[i], this.dx[i]);
      const beat = t < 0.7 || s === Crow.Returning ? Math.floor(clock * 9 + i) % 2 : 0;
      const k = 1 + beat;
      this.place(this.meshes[k], counts[k]++, x, y, z, s === Crow.Returning ? h + PI : h, s === Crow.Returning ? 0.25 : -0.3);
    }
    this.meshes.forEach((m, k) => {
      m.count = counts[k];
      if (!counts[k]) return;
      m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, counts[k] * 16); m.instanceMatrix.needsUpdate = true;
    });
  }
}

// ---- Placing it all ----

export type Pick = [string, number][];

// What lies about where, by weight.
const ROAD: Pick = [['trash', 5], ['blood', 3], ['drag', 2], ['tyres', 2], ['clothes', 2], ['luggage', 1.5], ['bones', 1.5], ['cone', 1],
  ['crater', 0.8], ['burnt', 1], ['drum', 1], ['jerrycans', 1], ['trolley', 0.6], ['skeleton', 0.6], ['pallet', 0.5], ['bodyBag', 0.3],
  ['bicycle', 0.9], ['bin', 0.7], ['mattress', 0.5], ['ruts', 0.5], ['sacks', 0.3], ['scrap', 0.3], ['hedgehog', 0.25], ['armchair', 0.2], ['casings', 0.3]];
const RUIN: Pick = [['trash', 4], ['clothes', 3], ['bones', 2], ['blood', 2], ['drag', 1], ['burnt', 2], ['pallet', 2], ['drum', 1.5],
  ['jerrycans', 1], ['tyres', 1], ['trolley', 0.6], ['luggage', 1], ['skeleton', 1], ['bodyBag', 1],
  ['mattress', 1.2], ['bin', 1], ['wheelbarrow', 1], ['armchair', 0.8], ['bicycle', 0.8], ['sacks', 0.8], ['trough', 0.3], ['wellHead', 0.25]];
const OPEN: Pick = [['bones', 3], ['skeleton', 1], ['crater', 2], ['burnt', 1.5], ['trash', 1], ['tyres', 0.5], ['drum', 0.3], ['blood', 1],
  ['clothes', 0.5], ['keepOut', 0.12], ['turnBack', 0.12],
  ['hayRound', 1.5], ['sheep', 0.8], ['haySquare', 0.6], ['carcass', 0.5], ['ruts', 0.5], ['scorchStreak', 0.3], ['casings', 0.3], ['fieldGrave', 0.2], ['scrap', 0.15], ['parachute', 0.1]];
const CRASH: Pick = [['luggage', 5], ['clothes', 4], ['trash', 2], ['bones', 1.5], ['skeleton', 1], ['bodyBag', 0.6], ['pallet', 1],
  ['scrap', 2.5], ['flares', 0.4], ['stretcher', 0.3]];
const GARAGE: Pick = [['tyres', 4], ['drum', 3], ['jerrycans', 3], ['cone', 2], ['trash', 2], ['pallet', 1], ['trolley', 1],
  ['bin', 1], ['ruts', 0.8], ['scrap', 0.6], ['wheelbarrow', 0.4]];
const CAMP: Pick = [['drum', 3], ['jerrycans', 2], ['bodyBag', 2], ['burnt', 1.5], ['bones', 1], ['cone', 1], ['trash', 1.5], ['crater', 0.6],
  ['sandbags', 2], ['ammo', 2], ['casings', 2], ['stretcher', 1.2], ['hedgehog', 1], ['flares', 1], ['ruts', 1], ['fieldGrave', 0.5], ['scrap', 0.4], ['parachute', 0.6]];
// Round a wrecked tank or APC, a crashed helicopter, a windmill.
export const ARMOR: Pick = [['casings', 4], ['ruts', 3], ['ammo', 2.5], ['hedgehog', 1.5], ['scorchStreak', 1.5], ['burnt', 1], ['sandbags', 1],
  ['scrap', 1], ['fieldGrave', 0.8], ['bones', 0.6], ['crater', 0.6]];
export const HELI: Pick = [['scrap', 4], ['flares', 1.5], ['scorchStreak', 1.5], ['rotor', 1], ['stretcher', 1], ['bones', 1], ['burnt', 1],
  ['ammo', 0.6], ['casings', 0.6], ['bodyBag', 0.4], ['crater', 0.4]];
export const MILL: Pick = [['hayRound', 3], ['sacks', 3], ['haySquare', 2.5], ['wheelbarrow', 1.5], ['trough', 1], ['pallet', 1], ['cart', 0.8],
  ['wellHead', 0.5], ['sheep', 0.3]];

function pick(table: Pick, r: number): string {
  let total = 0;
  for (const [, w] of table) total += w;
  r *= total;
  for (const [k, w] of table) { if (r < w) return k; r -= w; }
  return table[0][0];
}

// Whether segment ab crosses segment cd.
type XZ = { x: number; z: number };
function crosses(a: XZ, b: XZ, c: XZ, d: XZ): boolean {
  const side = (p: XZ, q: XZ, r: XZ) => Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}

// Kinds that are carrion and draw crows, and kinds a crow may stand on.
const CARRION = new Set(['skeleton', 'bones', 'bodyBag', 'drag', 'carcass', 'sheep']);

export class Wasteland {
  group = new THREE.Group();
  private kinds = new Map<string, Kind>();
  private crows: Crows | null = null;
  private mat: THREE.Material | null = null;
  private pit: THREE.Mesh | null = null;
  private frustum = new THREE.Frustum(); private pv = new THREE.Matrix4(); private lastPv = new THREE.Matrix4();
  // The blocks' boxes, by block and height; the cull's frame count, the level it was at, and
  // whether the kinds built last have had a first cull.
  private cells = new Map<string, Cell>();
  private frame = 0; private lastLevel = -1; private lastShadows = true; private fresh = true;
  // The instances each detail level draws, for F3 and the docs.
  levels: number[] = KEEP.map(() => 0);

  // The map, while building.
  private tiles: Uint8Array = new Uint8Array(0); private w = 0; private h = 0;
  private ch = new Float32Array(0);
  private roadD: Uint8Array = new Uint8Array(0); private rockD: Uint8Array = new Uint8Array(0); private waterD: Uint8Array = new Uint8Array(0);
  private occ: Uint8Array = new Uint8Array(0);
  private wrecks: Wrecks | null = null;
  private keepOff: { x: number; z: number; r: number }[] = [];
  private railM: Uint8Array = new Uint8Array(0);
  private railAt(x: number, z: number): boolean {
    const tx = Math.floor(x), tz = Math.floor(z);
    return tx >= 0 && tz >= 0 && tx < this.w && tz < this.h && this.railM[tz * this.w + tx] === 1;
  }
  private boxes: { x0: number; z0: number; x1: number; z1: number }[] = [];
  private cx = 0; private cz = 0; private clear0 = -1;
  private perches: number[][] = [];
  private seq = 0;

  constructor(scene: THREE.Scene) {
    this.group.name = 'wasteland';
    scene.add(this.group);
  }

  clear(): void {
    for (const k of this.kinds.values()) k.dispose();
    this.crows?.dispose();
    this.mat?.dispose();
    this.pit?.geometry.dispose();
    this.kinds.clear(); this.crows = null; this.mat = null; this.pit = null;
    this.cells.clear(); this.fresh = true;
    this.group.clear();
  }

  // Per frame: the props in view (and those that shadow it) at the detail governor's props step
  // and shadows (detail.ts Settings), and the crows.
  update(cam: THREE.Camera, level: number, shadows: boolean, game: Game, dt: number, tx: number, tz: number): void {
    cam.updateMatrixWorld();
    this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    // Each block tested once for all the kinds as tall in it, and none while the view and the
    // level hold still.
    if (this.fresh || level !== this.lastLevel || shadows !== this.lastShadows || !this.pv.equals(this.lastPv)) {
      this.fresh = false; this.lastLevel = level; this.lastShadows = shadows; this.lastPv.copy(this.pv);
      this.frustum.setFromProjectionMatrix(this.pv);
      this.frame++;
      for (const k of this.kinds.values()) k.cull(this.frustum, this.frame, level, shadows);
    }
    this.crows?.update(game, dt, tx, tz, this.frustum);
  }

  build(tiles: Uint8Array, w: number, h: number, wd: Welcome | null): void {
    this.clear();
    this.tiles = tiles; this.w = w; this.h = h;
    this.seq = 0; this.perches = []; this.keepOff = []; this.boxes = [];
    const sites = wd?.sites ?? [];
    this.cx = wd?.core.x ?? w / 2; this.cz = wd?.core.y ?? h / 2;
    this.clear0 = wd ? wd.buildRadius + 1 : -1;
    this.heights();
    this.roadD = this.distance((t) => t === Tile.Dirt, 9);
    this.rockD = this.distance((t) => t === Tile.Rock, 9);
    this.waterD = this.distance((t) => t === Tile.Water, 3);
    this.occ = new Uint8Array(w * h);
    this.railM = this.railMask(wd);
    this.wrecks = new Wrecks(sites, w, h);
    for (const s of sites) {
      // Nothing on a site's loot, a pump or an engine; nothing in the landmarks' own ground.
      if (walled(s.kind)) this.keepOff.push({ x: s.sx, z: s.sy, r: 1.8 });
      else if (!solid(s.kind)) this.keepOff.push({ x: s.x + s.w / 2, z: s.y + s.h / 2, r: s.kind === SiteKind.Crate ? 1.4 : 1.5 });
      // The army's wrecks and the windmills are solid (this.wrecks), but their guns, tail booms,
      // blades and sails reach past that: nothing under them (internal/game/scenery.go sceneryLook).
      const reach = ARMY_REACH[s.kind];
      if (reach) this.keepOff.push({ x: s.sx, z: s.sy, r: reach });
      if (s.kind === SiteKind.Pump || s.kind === SiteKind.Tank) this.keepOff.push({ x: s.sx, z: s.sy, r: 1.6 });
      if (s.kind === SiteKind.Station || s.kind === SiteKind.Church || s.kind === SiteKind.Shrine) this.boxes.push({ x0: s.x - 1, z0: s.y - 1, x1: s.x + s.w + 1, z1: s.y + s.h + 1 });
      // A site kind this file does not know yet (a tank, a helicopter, a windmill): its ground kept clear.
      if (s.kind > SiteKind.Camp) this.boxes.push({ x0: s.x - 1, z0: s.y - 1, x1: s.x + s.w + 1, z1: s.y + s.h + 1 });
      if (s.kind === SiteKind.Church) {
        // The tower stands on past the nave towards yaw.
        const fx = Math.round(Math.cos(s.yaw ?? 0)), fy = Math.round(Math.sin(s.yaw ?? 0));
        this.boxes.push({ x0: Math.min(s.x, s.x + fx * 4) - 1, z0: Math.min(s.y, s.y + fy * 4) - 1, x1: Math.max(s.x + s.w, s.x + s.w + fx * 4) + 1, z1: Math.max(s.y + s.h, s.y + s.h + fy * 4) + 1 });
      }
    }
    const pad = wd?.evac?.pad, half = wd?.evac?.half ?? 0;
    if (pad) this.boxes.push({ x0: pad.x - half - 2.5, z0: pad.y - half - 2.5, x1: pad.x + half + 2.5, z1: pad.y + half + 2.5 });

    this.defineKinds();
    this.poleLines();
    if (wd) this.checkpoints(wd.buildRadius);
    for (const s of sites) this.site(s.kind, s, sites);
    this.fields();
    this.fenceLines();
    this.background();

    const mat = this.mat = propMaterial();
    this.levels = KEEP.map(() => 0);
    for (const k of this.kinds.values()) { k.counts().forEach((c, i) => { this.levels[i] += c; }); k.build(this.group, mat, this.cells); }
    this.crows = new Crows(this.perches, this.group, mat, [crow(0), crow(1), crow(-1)]);
    // The quarry's pit over its tiles (wilds.ts).
    const pit = sites.filter((s) => s.kind === SiteKind.Digger).flatMap((s) => quarryPit(tiles, w, h, (x, z) => this.groundY(x, z), s.sx, s.sy));
    if (pit.length) {
      const m = this.pit = new THREE.Mesh(merge(pit), mat);
      m.receiveShadow = true; m.castShadow = false; m.frustumCulled = false;
      this.group.add(m);
    }
    console.info(`taildefense: wasteland ${this.levels[0]} props (by detail level ${this.levels.join('/')}), ${this.crows.n} crows`);
    // The map's working arrays are not needed after.
    this.roadD = this.rockD = this.waterD = this.occ = this.railM = new Uint8Array(0);
    this.ch = new Float32Array(0);
  }

  // The railway's ground (internal/game/expanse.go): its bed and the poles and signals beside
  // it (rail.ts dresses them), the tiles within RAIL_KEEP of a line's middle, 1 each.
  private railMask(wd: Welcome | null): Uint8Array {
    const { w, h } = this, m = new Uint8Array(w * h);
    for (const l of wd?.rail?.lines ?? []) for (let i = 0; i + 1 < l.pts.length; i++) {
      const [ax, az] = l.pts[i], [bx, bz] = l.pts[i + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) * 2);
      for (let k = 0; k <= n; k++) {
        const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
        for (let tz = Math.floor(z - RAIL_KEEP); tz <= z + RAIL_KEEP; tz++) for (let tx = Math.floor(x - RAIL_KEEP); tx <= x + RAIL_KEEP; tx++) {
          if (tx >= 0 && tz >= 0 && tx < w && tz < h && Math.hypot(tx + 0.5 - x, tz + 0.5 - z) <= RAIL_KEEP) m[tz * w + tx] = 1;
        }
      }
    }
    return m;
  }

  // How many of each kind there are, for the docs.
  census(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [n, k] of this.kinds) out[n] = k.count;
    out.crows = this.crows?.n ?? 0;
    return out;
  }

  private defineKinds(): void {
    const add = (name: string, geo: THREE.BufferGeometry, shadow: 0 | 1 | 2, r: number, tall = 1) => this.kinds.set(name, new Kind(name, geo, shadow, r, tall));
    add('skeleton', skeleton(), 0, 0.8);
    add('bones', bones(), 0, 0.5);
    add('blood', blood(), 0, 0.6);
    add('drag', drag(), 0, 1.3);
    add('luggage', luggage(), 1, 0.9);
    add('clothes', clothes(), 0, 0.5);
    add('tyres', tyres(), 1, 0.6);
    add('drum', drum(), 1, 0.4);
    add('jerrycans', jerrycans(), 1, 0.4);
    add('pallet', pallet(), 1, 0.8);
    add('trolley', trolley(), 1, 0.6);
    add('fenceWire', fenceWire(), 2, 0.4, 2);
    add('fenceBroken', fenceBroken(), 1, 0.4, 2);
    add('picket', picket(), 2, 0.4, 2);
    add('wireCoil', wireCoil(), 1, 0.5, 2);
    add('pole', pole(), 2, 0.4, 6);
    add('wire', wire(), 2, 0, 6);
    add('roadSign', roadSign(), 2, 0.5, 3);
    add('quarantine', board('QUARANTINE', 3.2, 0.95, 0.075, 0xb0a684, 0x8a2a1a, true), 2, 1.1, 3);
    add('keepOut', board('KEEP OUT', 2.6, 0.7, 0.075, 0x7a6a50, 0x8a2a1a, false), 2, 0.9, 3);
    add('turnBack', board('TURN BACK', 2.8, 0.7, 0.07, 0x8f877a, PAL.ink, false), 2, 0.9, 3);
    add('cone', cone(), 1, 0.3);
    add('crater', crater(), 0, 1.3);
    add('burnt', burnt(), 0, 1.0);
    add('trash', trash(), 0, 0.5);
    add('bodyBag', bodyBag(), 1, 0.85);
    add('grave', grave(), 1, 0.9, 2);
    add('hayRound', hayRound(), 1, 0.7, 2);
    add('haySquare', haySquare(), 1, 0.7);
    add('scarecrow', scarecrow(), 2, 0.5, 3);
    add('wheelbarrow', wheelbarrow(), 1, 0.6);
    add('trough', trough(), 1, 0.9);
    add('wellHead', wellHead(), 1, 0.8, 2);
    add('cart', cart(), 2, 1.4, 2);
    add('sacks', sacks(), 1, 0.5);
    add('carcass', carcass(), 1, 1.2);
    add('sheep', sheep(), 0, 0.6);
    add('bicycle', bicycle(), 1, 0.7);
    add('mattress', mattress(), 1, 0.95);
    add('armchair', armchair(), 1, 0.5);
    add('bin', bin(), 1, 0.7);
    add('hedgehog', hedgehog(), 2, 0.75, 2);
    add('ammo', ammo(), 1, 0.55);
    add('casings', casings(), 0, 0.5);
    add('sandbags', sandbags(), 1, 1.2);
    add('stretcher', stretcher(), 1, 1.0);
    add('fieldGrave', fieldGrave(), 1, 0.9, 2);
    add('parachute', parachute(), 1, 2.0);
    add('ruts', ruts(), 0, 3.0);
    add('scrap', scrap(), 1, 0.8);
    add('rotor', rotor(), 1, 1.8);
    add('scorchStreak', scorchStreak(), 0, 2.6);
    add('flares', flares(), 0, 0.5);
    add('crop', crop(), 0, CROP_L * M / 2);
    // The wilds' forest and quarry (wilds.ts).
    for (const [name, geo, shadow, r, tall] of wildKinds()) add(name, geo, shadow, r, tall);
    // The sawmill's yard (sawmill.ts).
    for (const [name, geo, shadow, r, tall] of sawmillKinds()) add(name, geo, shadow, r, tall);
    Object.entries(WRITINGS).forEach(([name, lines]) => add(name, writing(lines), 0, Math.min(2.4, writingHalf(lines) * 0.75)));
    // The railway's dressing (rail.ts), for a line's sides; laid by the wiring step.
    for (const k of RAIL_KINDS) add(k.name, k.geo(), k.shadow, k.r, k.tall);
    // The radio station's and the power line's (radio.ts).
    for (const [name, geo, shadow, r, tall] of radioDressing()) add(name, geo, shadow, r, tall);
    // The farmstead's yard (farm.ts).
    for (const d of FARM_DRESSING) add(d.name, built(d.parts(), d.scale ?? M), d.shadow, d.r, d.tall);
  }

  // ---- The map ----

  // The ground's height, as terrain.ts makes it: each tile's own height averaged into its
  // corners, the corners joined in triangles. Kept in step with Terrain.buildGround by hand.
  private heights(): void {
    const { tiles, w, h } = this;
    const th = (t: number, x: number, y: number) => t === Tile.Water ? -0.75 : t === Tile.Dirt ? -0.03 : t === Tile.Floor ? 0.03 : (hash(x, y, 9) - 0.5) * 0.08;
    const ch = this.ch = new Float32Array((w + 1) * (h + 1));
    for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) {
      let s = 0, n = 0, water = 0;
      for (let dy = -1; dy <= 0; dy++) for (let dx = -1; dx <= 0; dx++) {
        const tx = x + dx, ty = y + dy;
        if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
        const t = tiles[ty * w + tx];
        s += th(t, tx, ty); n++;
        if (t === Tile.Water) water++;
      }
      ch[y * (w + 1) + x] = x === 0 || y === 0 || x === w || y === h ? -0.12 : n ? (water && water < n ? Math.min(s / n, -0.3) : s / n) : 0;
    }
  }

  private groundY(x: number, z: number): number {
    const { w, h, ch } = this;
    if (x <= 0 || z <= 0 || x >= w || z >= h) return -0.12;
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, cw = w + 1;
    const h00 = ch[iz * cw + ix], h10 = ch[iz * cw + ix + 1], h01 = ch[(iz + 1) * cw + ix], h11 = ch[(iz + 1) * cw + ix + 1];
    return fx + fz <= 1 ? h00 + fx * (h10 - h00) + fz * (h01 - h00) : h11 + (1 - fx) * (h01 - h11) + (1 - fz) * (h10 - h11);
  }

  // The highest ground under a prop of reach r, so a flat one never sinks into it.
  private restY(x: number, z: number, r: number): number {
    let y = this.groundY(x, z);
    if (r > 0.2) for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) y = Math.max(y, this.groundY(x + dx * 0.8, z + dz * 0.8));
    return y;
  }

  // Tiles' distance (8-way, in tiles) to the nearest tile that is, up to max.
  private distance(is: (t: number) => boolean, max: number): Uint8Array {
    const { tiles, w, h } = this, d = new Uint8Array(w * h).fill(255), q: number[] = [];
    for (let i = 0; i < w * h; i++) if (is(tiles[i])) { d[i] = 0; q.push(i); }
    for (let qi = 0; qi < q.length; qi++) {
      const i = q[qi], x = i % w, y = (i - x) / w, nd = d[i] + 1;
      if (nd > max) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (d[j] > nd) { d[j] = nd; q.push(j); }
      }
    }
    return d;
  }

  private tile(x: number, z: number): number {
    const tx = Math.floor(x), tz = Math.floor(z);
    return tx < 0 || tz < 0 || tx >= this.w || tz >= this.h ? Tile.Rock : this.tiles[tz * this.w + tx];
  }

  // How far x, z is from the build radius's edge, and so how thick things may lie: 0 inside,
  // rising to 1 twelve tiles out.
  private fade(x: number, z: number): number {
    if (this.clear0 < 0) return 1;
    const d = Math.hypot(x - this.cx, z - this.cz) - this.clear0;
    return d <= 0 ? 0 : Math.min(1, d / 12);
  }

  // Whether a prop reaching r can lie at x, z: open ground under it all, clear of the base,
  // the helipad, wrecks, loot and the landmarks' insides, and (flat ones) off the shore.
  private ok(x: number, z: number, r: number, flat = false): boolean {
    if (this.fade(x, z) <= 0 || Math.hypot(x - this.cx, z - this.cz) < this.clear0 + r) return false;
    const pts = r > 0.15 ? [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, -r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, r * 0.7]] : [[0, 0]];
    for (const [dx, dz] of pts) {
      const px = x + dx, pz = z + dz, t = this.tile(px, pz);
      if (t !== Tile.Grass && t !== Tile.Dirt && t !== Tile.Sand && t !== Tile.Floor) return false;
      if (this.wrecks!.at(px, pz, () => false) || this.railAt(px, pz)) return false;
      if (flat && this.waterD[Math.floor(pz) * this.w + Math.floor(px)] < 2) return false;
    }
    for (const k of this.keepOff) if (Math.hypot(x - k.x, z - k.z) < k.r + r) return false;
    for (const b of this.boxes) if (x + r > b.x0 && x - r < b.x1 && z + r > b.z0 && z - r < b.z1) return false;
    return true;
  }

  // Takes the tiles under a prop for it, or says they are taken.
  private claim(x: number, z: number, r: number): boolean {
    const x0 = Math.floor(x - r), x1 = Math.floor(x + r), z0 = Math.floor(z - r), z1 = Math.floor(z + r), w = this.w;
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) if (tx >= 0 && tz >= 0 && tx < w && tz < this.h && this.occ[tz * w + tx]) return false;
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) if (tx >= 0 && tz >= 0 && tx < w && tz < this.h) this.occ[tz * w + tx] = 1;
    return true;
  }

  // Whether the ground hw to either side of x, z and hd before and behind is bare enough to
  // be written on, and if so takes it: open tiles only, no tree within a tile (or four on the
  // camera's side, where a crown would stand over the words), none of the
  // terrain's bushes, logs or stumps (as Terrain.buildScrub scatters them, kept in step by
  // hand) and no prop already lying there.
  private bare(x: number, z: number, hw: number, hd: number): boolean {
    const x0 = Math.floor(x - hw), x1 = Math.floor(x + hw), z0 = Math.floor(z - hd), z1 = Math.floor(z + hd), { w, h, tiles } = this;
    if (x0 < 1 || z0 < 1 || x1 >= w - 1 || z1 >= h - 1) return false;
    for (let tz = z0 - 1; tz <= Math.min(h - 1, z1 + 4); tz++) for (let tx = x0 - 1; tx <= x1 + 1; tx++) if (tiles[tz * w + tx] === Tile.Tree) return false;
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) {
      const i = tz * w + tx, t = tiles[i];
      if (t !== Tile.Grass && t !== Tile.Dirt && t !== Tile.Sand && t !== Tile.Floor) return false;
      if (this.occ[i] || this.railM[i] || this.waterD[i] < 2 || this.wrecks!.at(tx + 0.5, tz + 0.5, () => false)) return false;
      if (t !== Tile.Grass && t !== Tile.Sand) continue;
      let wood = false;
      for (let dy = -2; dy <= 2 && !wood; dy++) for (let dx = -2; dx <= 2; dx++) {
        const ax = tx + dx, ay = tz + dy;
        if (ax >= 0 && ay >= 0 && ax < w && ay < h && tiles[ay * w + ax] === Tile.Tree) { wood = true; break; }
      }
      if (hash(tx, tz, 31) < (wood ? 0.075 : 0.034)) return false;
    }
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) this.occ[tz * w + tx] = 1;
    return true;
  }

  // Lays one prop. heading as writeMatrix's (towards +z positive); tilt leans it forward about
  // its own z, roll about its own x. essential: drawn at every detail level.
  private put(name: string, x: number, z: number, heading: number, opt: { s?: number; sx?: number; sy?: number; tilt?: number; roll?: number; y?: number; tint?: number[]; essential?: boolean; check?: boolean } = {}): boolean {
    const k = this.kinds.get(name)!, s = opt.s ?? 1, r = k.r * s;
    if (name in WRITINGS) {
      if (!this.ok(x, z, r, true) || !this.bare(x, z, writingHalf(WRITINGS[name]) + 0.8, writingDeep(WRITINGS[name]) + 0.4)) return false;
    } else if (opt.check !== false) {
      const flat = k.shadow === 0;
      if (!this.ok(x, z, r, flat) || !this.claim(x, z, Math.max(0.3, r * 0.7))) return false;
    }
    const n = this.seq++;
    const y = opt.y ?? (name in WRITINGS ? this.restY(x, z, 2.4) + 0.02 : this.restY(x, z, Math.min(r, 0.8)));
    _e.set(opt.roll ?? 0, -heading, opt.tilt ?? 0);
    _q.setFromEuler(_e);
    _m.compose(_p.set(x, y, z), _q, _s.set(s * (opt.sx ?? 1), s * (opt.sy ?? 1), s));
    const b = 0.86 + hash(n, 1, 61) * 0.22;
    k.add(_m.elements, opt.tint ?? [b, b, b], opt.essential ? 0 : 0.01 + hash(n, 2, 61) * 0.99, x, z);
    if (CARRION.has(name) && hash(n, 3, 61) < (name === 'bones' ? 0.25 : 0.4)) this.flock(x, z, 1 + Math.floor(hash(n, 4, 61) * 3), n);
    return true;
  }

  // A few crows on the ground round x, z.
  private flock(x: number, z: number, count: number, seed: number): void {
    for (let i = 0; i < count && this.perches.length < 220; i++) {
      const a = hash(seed, i, 91) * 6.28, d = 0.4 + hash(seed, i, 92) * 0.9, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (this.tile(px, pz) === Tile.Water) continue;
      this.perches.push([px, this.groundY(px, pz), pz, hash(seed, i, 93) * 6.28, 1]);
    }
  }

  // A run of fence or wire from a to b, one unit a post, with gaps; the wire stretched to it.
  private run(name: string, ax: number, az: number, bx: number, bz: number, gap: number, seed: number, broken = ''): void {
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 1.3)), step = len / n;
    const ux = (bx - ax) / len, uz = (bz - az) / len, heading = Math.atan2(uz, ux);
    for (let i = 0; i < n; i++) {
      if (hash(seed, i, 71) < gap) continue;
      const x = ax + ux * i * step, z = az + uz * i * step, mx = x + ux * step / 2, mz = z + uz * step / 2;
      if (!this.ok(mx, mz, 0.3) || !this.ok(x, z, 0.1)) continue;
      this.claim(mx, mz, 0.3);
      const k = broken && hash(seed, i, 72) < 0.3 ? broken : name;
      this.put(k, x, z, heading + (hash(seed, i, 73) - 0.5) * 0.08, { sx: step, check: false, essential: true, y: this.groundY(x, z) });
    }
  }

  // ---- The story ----

  // Power poles down the roads, a step off to one side, their wires sagging pole to pole; one
  // in a dozen fallen, its wires down, and crows on a crossarm here and there.
  private poleLines(): void {
    const { w, h, roadD } = this, CELL = 9;
    const poles: { x: number; z: number; links: number[]; fallen: boolean; heading: number }[] = [];
    for (let cy = 0; cy < h; cy += CELL) for (let cx = 0; cx < w; cx += CELL) {
      let best = -1, bd = 1e9;
      const mx = cx + CELL / 2, my = cy + CELL / 2;
      for (let y = cy; y < Math.min(h, cy + CELL); y++) for (let x = cx; x < Math.min(w, cx + CELL); x++) {
        const i = y * w + x;
        if (roadD[i] !== 2 || this.tiles[i] === Tile.Floor || this.rockD[i] <= 2) continue;
        // On the side of the road away from the screen's top and left, so a line keeps to one side.
        const north = (y >= 2 && roadD[i - 2 * w] === 0) || (x >= 2 && roadD[i - 2] === 0);
        if (!north) continue;
        const d = Math.hypot(x + 0.5 - mx, y + 0.5 - my);
        if (d < bd && this.ok(x + 0.5, y + 0.5, 0.4) && this.fade(x + 0.5, y + 0.5) > 0.2) { bd = d; best = i; }
      }
      if (best < 0) continue;
      const x = best % w + 0.5, z = Math.floor(best / w) + 0.5;
      poles.push({ x, z, links: [], fallen: hash(x, z, 41) < 0.08, heading: 0 });
    }
    // Each pole wired to its nearest neighbour and the nearest the other way, while the line
    // between keeps to the road.
    const near = (a: number, b: number) => {
      const p = poles[a], q = poles[b], d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < 5 || d > 13.5) return false;
      for (let t = 0.1; t < 1; t += 0.1) {
        const x = p.x + (q.x - p.x) * t, z = p.z + (q.z - p.z) * t, tx = Math.floor(x), tz = Math.floor(z);
        if (tx < 0 || tz < 0 || tx >= w || tz >= h || roadD[tz * w + tx] > 4 || this.fade(x, z) <= 0) return false;
      }
      return true;
    };
    const edges: [number, number][] = [];
    poles.forEach((p, a) => {
      const cand = poles.map((q, b) => [b, Math.hypot(q.x - p.x, q.z - p.z)] as [number, number]).filter(([b]) => b !== a && near(a, b)).sort((u, v) => u[1] - v[1]);
      if (!cand.length) return;
      const first = cand[0][0], fx = poles[first].x - p.x, fz = poles[first].z - p.z;
      const pickd = [first];
      const second = cand.find(([b]) => (poles[b].x - p.x) * fx + (poles[b].z - p.z) * fz < 0);
      if (second) pickd.push(second[0]);
      for (const b of pickd) {
        if (p.links.includes(b) || p.links.length >= 2 || poles[b].links.length >= 2) continue;
        if (edges.some(([c, d]) => c !== a && c !== b && d !== a && d !== b && crosses(p, poles[b], poles[c], poles[d]))) continue;
        p.links.push(b); poles[b].links.push(a); edges.push([a, b]);
      }
    });
    for (const p of poles) {
      if (p.links.length) {
        const q = poles[p.links[0]], r = p.links[1] !== undefined ? poles[p.links[1]] : p;
        p.heading = Math.atan2((q.z - r.z) || (q.z - p.z), (q.x - r.x) || (q.x - p.x));
      } else p.heading = hash(p.x, p.z, 42) * PI;
    }
    // Where the wires hang from: either end of each standing pole's crossarm, leaning with it.
    const tops: THREE.Vector3[][] = poles.map((p, i) => {
      const lean = (hash(i, 1, 43) - 0.5) * 0.16, roll = (hash(i, 2, 43) - 0.5) * 0.16;
      let fall = -1;
      if (p.fallen) for (let k = 0; k < 6 && fall < 0; k++) {
        const a = hash(i, 3 + k, 43) * 6.28;
        // It lies along its heading's +z once rolled over: that ground must be open.
        let clear = true;
        for (let d = 0.5; d < POLE_H && clear; d += 0.7) clear = this.ok(p.x - Math.sin(a) * d, p.z + Math.cos(a) * d, 0.1);
        if (clear) fall = a;
      }
      p.fallen = fall >= 0;
      const y = this.groundY(p.x, p.z);
      if (p.fallen) {
        // Down across the verge: lying on its side, its crossarm in the dirt.
        this.put('pole', p.x, p.z, fall, { roll: PI / 2 - 0.06, y: y + 0.08, check: false, essential: true });
        return [];
      }
      this.put('pole', p.x, p.z, p.heading, { tilt: lean, roll, y, check: false, essential: true });
      this.claim(p.x, p.z, 0.4);
      _e.set(roll, -p.heading, lean); _q.setFromEuler(_e);
      if (hash(i, 4, 43) < 0.12) {
        const at = new THREE.Vector3(0, ATTACH_Y + 0.02, (hash(i, 5, 43) < 0.5 ? -1 : 1) * (ATTACH_Z - 0.2)).applyQuaternion(_q).add(_p.set(p.x, y, p.z));
        this.perches.push([at.x, at.y, at.z, p.heading + PI / 2, 0]);
      }
      return [-1, 1].map((s) => new THREE.Vector3(0, ATTACH_Y, s * ATTACH_Z).applyQuaternion(_q).add(_p.set(p.x, y, p.z)));
    });
    for (const [a, b] of edges) {
      const ta = tops[a], tb = tops[b];
      if (ta.length && tb.length) {
        for (let s = 0; s < 2; s++) {
          // The two ends of the crossarm on the same side of the line.
          const ua = ta[s], ub = tb[0].distanceTo(ua) < tb[1].distanceTo(ua) ? tb[0] : tb[1];
          if (hash(a, b * 2 + s, 44) < 0.06) continue;
          this.wire(ua, ub);
        }
      } else if (ta.length || tb.length) {
        // A wire down: from the standing pole to the ground towards the fallen one.
        const up = ta.length ? ta : tb, p = poles[ta.length ? b : a];
        const g = new THREE.Vector3(up[0].x + (p.x - up[0].x) * 0.45, 0, up[0].z + (p.z - up[0].z) * 0.45);
        g.y = this.groundY(g.x, g.z) + 0.02;
        this.wire(up[0], g);
      }
    }
  }

  // One wire from a to b: its unit length stretched along the line, its sag hanging straight down.
  private wire(a: THREE.Vector3, b: THREE.Vector3): void {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    const e = [dx, dy, dz, 0, 0, 1, 0, 0, -dz / l, 0, dx / l, 0, a.x, a.y, a.z, 1];
    this.kinds.get('wire')!.add(e, [1, 1, 1], 0, (a.x + b.x) / 2, (a.z + b.z) / 2);
  }

  // Where a road leaves the build radius, a checkpoint that did not hold: wire dragged off the
  // road, cones knocked about, a QUARANTINE board, drums, a burnt patch and the dead in bags.
  private checkpoints(radius: number): void {
    const { w, h, tiles } = this, ring = radius + 8, found: { x: number; z: number; n: number }[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (tiles[y * w + x] !== Tile.Dirt) continue;
      const d = Math.hypot(x + 0.5 - this.cx, y + 0.5 - this.cz);
      if (Math.abs(d - ring) > 0.8) continue;
      const c = found.find((f) => Math.hypot(f.x / f.n - x, f.z / f.n - y) < 6);
      if (c) { c.x += x + 0.5; c.z += y + 0.5; c.n++; } else found.push({ x: x + 0.5, z: y + 0.5, n: 1 });
    }
    found.forEach((f, i) => {
      const x = f.x / f.n, z = f.z / f.n, l = Math.hypot(x - this.cx, z - this.cz) || 1;
      const ux = (x - this.cx) / l, uz = (z - this.cz) / l, px = -uz, pz = ux;
      const at = (a: number, b: number): [number, number] => [x + px * a + ux * b, z + pz * a + uz * b];
      const across = Math.atan2(pz, px);
      // Wire on both verges, pulled off the road.
      for (const s of [-1, 1]) {
        const [ax, az] = at(s * 2.8, 0.3), [bx, bz] = at(s * 6.5, -0.4);
        this.run('wireCoil', ax, az, bx, bz, 0.1, i * 7 + s + 3);
      }
      const [wx, wz] = at(1.2, 1.6);
      this.put('wireCoil', wx, wz, across + 0.7, { sx: 1.3, essential: true });
      for (let k = 0; k < 4; k++) {
        const [cx, cz] = at(-1.8 + k * 1.1 + (hash(i, k, 51) - 0.5) * 0.4, (hash(i, k, 52) - 0.5) * 1.2);
        const down = hash(i, k, 53) < 0.45;
        this.put('cone', cx, cz, hash(i, k, 54) * 6.28, { roll: down ? PI / 2 - 0.15 : 0, y: down ? this.groundY(cx, cz) + 0.1 : undefined, essential: true });
      }
      // The board on whichever verge has room for it, facing the road out.
      const side = hash(i, 9, 51) < 0.5 ? -1 : 1;
      const opt = { tilt: (hash(i, 2, 55) - 0.5) * 0.12, essential: true };
      for (const [a, b] of [[4.6, 1.2], [5.4, 2.6], [4.2, -1.2], [-4.6, 1.2], [-5.4, 2.6], [-4.2, -1.2], [6.4, 0], [-6.4, 0]]) {
        if (this.put('quarantine', ...at(side * a, b), across + (hash(i, 1, 55) - 0.5) * 0.5, opt)) break;
      }
      const [dx, dz] = at(-side * 4.2, 1.6);
      this.put('drum', dx, dz, 0, { tint: [0.9, 0.45, 0.32], essential: true });
      this.put('drum', dx + ux * 0.8, dz + uz * 0.8, hash(i, 3, 55) * 6, { roll: PI / 2, y: this.groundY(dx + ux * 0.8, dz + uz * 0.8) + 0.25, tint: [0.55, 0.6, 0.38], essential: true });
      const [bx, bz] = at(0.3, 3.2);
      this.put('burnt', bx, bz, hash(i, 4, 55) * 6.28, { s: 1.4, essential: true });
      const [gx, gz] = at(side * 5, 3.6);
      for (let k = 0; k < 3; k++) this.put('bodyBag', gx + ux * k * 0.75, gz + uz * k * 0.75, across, { essential: true });
      const [ex, ez] = at(-0.6, -2.2);
      this.put('blood', ex, ez, hash(i, 5, 55) * 6.28, { s: 1.2 });
      // Hedgehogs dragged to the shoulders, the sandbagged post they fired from, the brass and
      // the flares where they held.
      for (const [a, b] of [[-3.8, -2.8], [3.8, -2.8], [-4.6, 2.6], [4.6, 2.6], [-5.5, -1.8]]) {
        if (!this.put('sandbags', ...at(side * a, b), Math.atan2(uz, ux), { essential: true })) continue;
        this.put('casings', ...at(side * a + 1.4, b - 1.2), hash(i, 6, 55) * 6.28, {});
        break;
      }
      for (const [a, b] of [[3.4, -2.6], [-3.6, -2.2], [2.8, 4.4]]) this.lay('hedgehog', ...at(a, b + (hash(i, a, 56) - 0.5)), i * 13 + a);
      for (const [a, b] of [[0.4, -1.0], [-1.2, -2.6], [1.6, -3]]) if (this.put('flares', ...at(a, b), hash(i, 7, 55) * 6.28, {})) break;
    });
  }

  // Scatters n props from a table between rIn and rOut of x, z.
  private around(x: number, z: number, rIn: number, rOut: number, n: number, table: Pick, seed: number): void {
    for (let i = 0, tries = 0; i < n && tries < n * 6; tries++) {
      const a = hash(seed, tries, 81) * 6.28, d = rIn + hash(seed, tries, 82) * (rOut - rIn);
      const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (this.lay(pick(table, hash(seed, tries, 83)), px, pz, seed * 31 + tries)) i++;
    }
  }

  // Lays one prop for the wilds' clusters (wilds.ts), as put() does.
  place(name: string, x: number, z: number, heading: number, opt: { s?: number; tilt?: number; essential?: boolean } = {}): boolean {
    return this.put(name, x, z, heading, opt);
  }

  // Strews n props from a table round a point, between rIn and rOut of it: what lies round a
  // wreck, a crash or a farm. The same as around(), named for the sites added later.
  strew(table: Pick, x: number, z: number, rIn: number, rOut: number, n: number, seed: number): void {
    this.around(x, z, rIn, rOut, n, table, seed);
  }

  // The heading along the road at x, z (across the slope of its distance field), or null off it.
  private along(x: number, z: number): number | null {
    const tx = Math.floor(x), tz = Math.floor(z), { w, h, roadD } = this;
    if (tx < 1 || tz < 1 || tx >= w - 1 || tz >= h - 1 || roadD[tz * w + tx] > 3) return null;
    const gx = roadD[tz * w + tx + 1] - roadD[tz * w + tx - 1], gz = roadD[(tz + 1) * w + tx] - roadD[(tz - 1) * w + tx];
    return gx || gz ? Math.atan2(gz, gx) + PI / 2 : null;
  }

  // A scarecrow, leaning, and now and then a crow on an arm. Turned near enough square to the
  // default view that its arms read across the screen, whatever heading it was asked for.
  private scarecrow(x: number, z: number, asked: number, seed: number, check = true): boolean {
    const heading = (asked < PI ? 1 : -1) * PI / 2 + (hash(seed, 10, 85) - 0.5) * 0.8;
    const tilt = (hash(seed, 6, 85) < 0.5 ? -1 : 1) * (0.08 + hash(seed, 12, 85) * 0.14), roll = (hash(seed, 7, 85) - 0.5) * 0.2;
    if (!this.put('scarecrow', x, z, heading, { tilt, roll, essential: true, check, y: check ? undefined : this.groundY(x, z) })) return false;
    if (hash(seed, 8, 85) < 0.5) {
      _e.set(roll, -heading, tilt); _q.setFromEuler(_e);
      const at = new THREE.Vector3(0, 1.6 * M, (hash(seed, 9, 85) < 0.5 ? -1 : 1) * 0.55 * M).applyQuaternion(_q);
      this.perches.push([x + at.x, this.groundY(x, z) + at.y, z + at.z, heading + PI / 2, 0]);
    }
    return true;
  }

  // One prop of a kind at x, z, turned and tinted as that kind takes it.
  private lay(name: string, x: number, z: number, seed: number): boolean {
    const r = hash(seed, 1, 85), head = hash(seed, 2, 85) * 6.28;
    switch (name) {
      case 'drum': {
        const tint = [[0.9, 0.45, 0.32], [0.55, 0.6, 0.38], [0.42, 0.52, 0.72], [0.95, 0.75, 0.32], [0.8, 0.78, 0.72]][Math.floor(hash(seed, 3, 85) * 5)];
        const down = r < 0.5;
        return this.put('drum', x, z, head, { roll: down ? PI / 2 : 0, y: down ? this.groundY(x, z) + 0.24 : undefined, tint });
      }
      case 'cone': {
        const down = r < 0.5;
        return this.put('cone', x, z, head, { roll: down ? PI / 2 - 0.15 : 0, y: down ? this.groundY(x, z) + 0.1 : undefined });
      }
      case 'roadSign': {
        const tint = [[1, 0.82, 0.4], [0.95, 0.42, 0.32], [1, 1, 1]][Math.floor(hash(seed, 3, 85) * 3)];
        return this.put('roadSign', x, z, (r - 0.5) * 0.7, { tilt: (hash(seed, 4, 85) - 0.5) * 0.3, tint, essential: true });
      }
      case 'keepOut': case 'turnBack': case 'quarantine':
        // A board wants room: nudged about until it finds some.
        for (let k = 0; k < 6; k++) {
          const a = hash(seed, 5 + k, 85) * 6.28, d = k ? 0.8 + k * 0.5 : 0;
          if (this.put(name, x + Math.cos(a) * d, z + Math.sin(a) * d, (r - 0.5) * 0.6, { tilt: (hash(seed, 4, 85) - 0.5) * 0.15, essential: true })) return true;
        }
        return false;
      case 'skeleton': case 'bones': case 'crater': case 'burnt':
        return this.put(name, x, z, head, { s: 0.85 + r * 0.4 });
      case 'hayRound': case 'haySquare': {
        // Most gone grey, some rotted black-brown, now and then one burnt where it stood.
        const k = hash(seed, 3, 85), burnt = k < 0.1;
        const tint = burnt ? [0.3, 0.27, 0.24] : k < 0.35 ? [0.66, 0.64, 0.56] : [0.92 + r * 0.12, 0.92 + r * 0.1, 0.9];
        if (!this.put(name, x, z, head, { s: 0.92 + r * 0.16, tint })) return false;
        if (burnt) this.put('burnt', x, z, head, { s: 1.1, check: false });
        return true;
      }
      case 'scarecrow':
        // Never alone: a scarecrow stands in its field.
        return this.cropField(x, z, seed);
      case 'ruts': case 'scorchStreak':
        // Along the road where there is one, else wherever they went.
        return this.put(name, x, z, this.along(x, z) ?? head, { s: 0.9 + r * 0.2 });
      case 'carcass': {
        // Brown, black or a pale tan beast.
        const tint = [[1, 1, 1], [0.55, 0.55, 0.55], [1.35, 1.2, 1.05]][Math.floor(hash(seed, 3, 85) * 3)];
        return this.put(name, x, z, head, { s: 0.92 + r * 0.16, tint });
      }
      case 'hedgehog':
        return this.put(name, x, z, head, { s: 0.9 + r * 0.2, tint: [0.85 + r * 0.25, 0.85 + r * 0.2, 0.85 + r * 0.15] });
      case 'cart': case 'parachute':
        return this.put(name, x, z, head, { essential: true });
      default:
        return this.put(name, x, z, head, { s: 0.9 + r * 0.2 });
    }
  }

  // What each site has round it.
  private site(kind: number, s: SiteDef, sites: SiteDef[]): void {
    const cx = s.x + s.w / 2, cz = s.y + s.h / 2, seed = s.x * 977 + s.y * 13 + kind;
    const r = (k: number) => hash(seed, k, 21);
    if (wreck(kind)) {
      // The car's people did not get far: their bags, a drag mark, now and then one of them.
      const yaw = s.yaw ?? 0, fx = Math.cos(yaw), fz = Math.sin(yaw), side = r(1) < 0.5 ? -1 : 1;
      const at = (a: number, b: number): [number, number] => [s.sx + fx * a - fz * b * side, s.sy + fz * a + fx * b * side];
      if (r(2) < 0.4) this.put('luggage', ...at(0.2, 1.7), yaw + (r(3) - 0.5), {});
      if (r(4) < 0.3) { const [x, z] = at(0.3, 1.4); this.put('drag', x, z, Math.atan2(z - s.sy, x - s.sx) + PI + (r(5) - 0.5)); }
      if (r(6) < 0.25) for (let k = 0; k < 3; k++) this.lay('cone', ...at(-2.6 - k * 0.9, (r(7 + k) - 0.5) * 1.5), seed + k);
      if (r(10) < 0.12) this.put('skeleton', ...at(1.4, -1.6), r(11) * 6.28, {});
      if (r(12) < 0.4) this.lay('trash', ...at(-1, 1.5), seed + 20);
      if (r(13) < 0.3) this.put('blood', ...at(0.8, 1.3), r(14) * 6.28, {});
      if (r(15) < 0.15) this.lay('tyres', ...at(-1.5, -1.6), seed + 21);
      // The army's trucks and vans fought where they stopped: brass, ammunition, their tracks.
      if (kind === SiteKind.Army || kind === SiteKind.Armored) this.strew(ARMOR, s.sx, s.sy, 2.2, 5, 2 + Math.floor(r(16) * 2), seed + 22);
      if (kind === SiteKind.Ambulance && r(17) < 0.5) this.put('stretcher', ...at(-2.4, 1.2), yaw + (r(18) - 0.5) * 0.6, {});
      return;
    }
    // The army's wrecks, the crashed helicopter and the windmill each have their own ground.
    if (kind === SiteKind.BattleTank || kind === SiteKind.APC) { this.armorSite(s); return; }
    if (kind === SiteKind.Heli) { this.heliSite(s); return; }
    if (kind === SiteKind.Windmill) { this.millSite(s); return; }
    // The hunter's cabin, the fire lookout and the quarry's digger (wilds.ts).
    if (wildSite(this, s)) return;
    if (kind === SiteKind.Sawmill) { sawmillSite(this, s, sites); return; }
    // Round the radio station's bunker and mast and the substation: cable, drums, a generator.
    if (kind === SiteKind.Bunker || kind === SiteKind.Mast || kind === SiteKind.Substation) {
      const rr = Math.max(s.w, s.h) / 2;
      this.strew(RADIO_PICK, s.x + s.w / 2, s.y + s.h / 2, rr + 1.5, rr + 6, 5, s.x * 977 + s.y * 13 + s.kind);
      return;
    }
    if (kind === SiteKind.Barn) { this.farmSite(s); return; }
    if (kind === SiteKind.Silo || kind === SiteKind.Tractor) return;
    switch (kind) {
      case SiteKind.House: {
        // A yard fence half gone, the dead bagged by a wall, what was left behind round it.
        if (r(1) < 0.5) {
          const name = r(2) < 0.6 ? 'picket' : 'fenceWire', x0 = s.x - 1.6, z0 = s.y - 1.6, x1 = s.x + s.w + 1.6, z1 = s.y + s.h + 1.6;
          const broken = name === 'fenceWire' ? 'fenceBroken' : '';
          this.run(name, x0, z0, x1, z0, 0.3, seed + 1, broken); this.run(name, x1, z0, x1, z1, 0.3, seed + 2, broken);
          this.run(name, x1, z1, x0, z1, 0.3, seed + 3, broken); this.run(name, x0, z1, x0, z0, 0.3, seed + 4, broken);
        }
        if (r(3) < 0.25) {
          const along = s.w >= s.h, n = 1 + Math.floor(r(4) * 3);
          for (let k = 0; k < n; k++) {
            const x = along ? s.x + 1 + k * 0.8 : s.x + s.w + 0.7, z = along ? s.y + s.h + 0.7 : s.y + 1 + k * 0.8;
            this.put('bodyBag', x, z, along ? PI / 2 : 0, {});
          }
        }
        // One house in three was a farm: its yard has the feed, the bales and the barrow.
        if (r(8) < 0.33) {
          const side = Math.floor(r(9) * 4), [ux, uz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][side];
          const fx = cx + ux * (s.w / 2 + 4), fz = cz + uz * (s.h / 2 + 4);
          if (r(10) < 0.6) this.lay('trough', fx + uz * 1.5, fz + ux * 1.5, seed + 30);
          this.strew(MILL, fx, fz, 0, 3.5, 3 + Math.floor(r(11) * 3), seed + 31);
          // And most farms their field beyond the yard, the scarecrow still standing in it.
          if (r(12) < 0.7) for (let k = 0; k < 24; k++) {
            const d = Math.max(s.w, s.h) / 2 + 8 + (k % 6) * 1.2, a = Math.atan2(uz, ux) + (hash(seed, k, 32) - 0.5) * (1.2 + k * 0.12);
            if (this.cropField(cx + Math.cos(a) * d, cz + Math.sin(a) * d, seed + 40 + k)) break;
          }
        }
        this.scrawl(s.tier >= 2 ? ['help', 'hope', 'alive', 'still', 'save', 'food', 'hope', 'help'] : ['help', 'hope', 'dead', 'run', 'sos', 'food', 'forgive', 'hope', 'help'], s, seed, s.tier >= 2 ? 0.05 : 0.03);
        this.around(cx, cz, Math.max(s.w, s.h) / 2 - 0.5, Math.max(s.w, s.h) / 2 + 4, 3 + Math.floor(r(7) * 5), RUIN, seed);
        return;
      }
      case SiteKind.Outpost: {
        // The army's last stand: wire round it with gaps blown in, the warnings, its dead.
        const x0 = s.x - 2.2, z0 = s.y - 2.2, x1 = s.x + s.w + 2.2, z1 = s.y + s.h + 2.2;
        this.run('wireCoil', x0, z0, x1, z0, 0.25, seed + 1); this.run('wireCoil', x1, z0, x1, z1, 0.25, seed + 2);
        this.run('wireCoil', x1, z1, x0, z1, 0.25, seed + 3); this.run('wireCoil', x0, z1, x0, z0, 0.25, seed + 4);
        this.lay('quarantine', cx + (r(1) - 0.5) * s.w, z1 + 1.6, seed + 5);
        this.lay('keepOut', x0 - 1.5, cz + (r(2) - 0.5) * s.h, seed + 6);
        // Sandbags at two corners, and a supply drop that came too late.
        this.put('sandbags', x0 - 0.4, z1 + 0.4, PI * 0.75, { essential: true });
        this.put('sandbags', x1 + 0.4, z0 - 0.4, -PI * 0.25, { essential: true });
        if (r(3) < 0.5) this.lay('parachute', cx + (r(4) < 0.5 ? -1 : 1) * (s.w / 2 + 6), cz + (r(5) - 0.5) * s.h, seed + 7);
        this.scrawl(['here', 'back', 'run', 'hope'], s, seed, 0.12, 4);
        this.around(cx, cz, Math.max(s.w, s.h) / 2 + 2.5, Math.max(s.w, s.h) / 2 + 7, 10, CAMP, seed);
        return;
      }
      case SiteKind.Station:
        this.scrawl(['fuel', 'food', 'help', 'sos'], s, seed, 0.25, 3);
        this.around(cx, cz, Math.max(s.w, s.h) / 2 + 1.5, Math.max(s.w, s.h) / 2 + 9, 14, GARAGE, seed);
        // Oil where the pumps leaked.
        for (const p of sites) if (p.kind === SiteKind.Pump && Math.hypot(p.sx - cx, p.sy - cz) < 16) {
          const a = hash(p.sx, p.sy, 22) * 6.28;
          this.put('blood', p.sx + Math.cos(a) * 2.2, p.sy + Math.sin(a) * 2.2, a, { tint: [0.45, 0.5, 0.55], s: 1.2 });
        }
        return;
      case SiteKind.Plane: {
        // The crash spilled its passengers' luggage along the scar behind it.
        const yaw = s.yaw ?? 0, c = Math.cos(yaw), sn = Math.sin(yaw);
        for (let i = 0, tries = 0; i < 26 && tries < 160; tries++) {
          const fx = -18 + hash(seed, tries, 23) * 30, fy = (hash(seed, tries, 24) - 0.5) * 16;
          // Not under the wing still on, nor on the other wing's wreck lying out (loot.ts).
          if ((fx > -1.8 && fx < 2.6 && fy > 0.4 && fy < 8.2) || (fx > -6.8 && fx < -0.2 && fy > -11.8 && fy < -5.2)) continue;
          const x = s.sx + fx * c - fy * sn, z = s.sy + fx * sn + fy * c;
          if (this.lay(pick(CRASH, hash(seed, tries, 25)), x, z, seed + tries)) i++;
        }
        this.around(s.sx, s.sy, 14, 19, 5, [['burnt', 3], ['crater', 1], ['bones', 1]], seed + 1);
        // Where it came down burning, scorch streaks along the scar.
        for (let k = 0; k < 3; k++) {
          const fx = -10 - k * 5 + (hash(seed, k, 26) - 0.5) * 2, fy = (hash(seed, k, 27) - 0.5) * 6;
          this.put('scorchStreak', s.sx + fx * c - fy * sn, s.sy + fx * sn + fy * c, yaw + (hash(seed, k, 28) - 0.5) * 0.4, { s: 1.2, essential: true });
        }
        this.scrawl(['sos', 'help', 'save'], { x: s.sx - 1, y: s.sy - 1, w: 2, h: 2 }, seed, 0.4, 12);
        return;
      }
      case SiteKind.Church: {
        // A graveyard on the far side from the tower, the latest dead still in their bags.
        const yaw = s.yaw ?? 0, fx = -Math.round(Math.cos(yaw)), fz = -Math.round(Math.sin(yaw));
        const gx = cx + fx * (s.w / 2 + 5.5), gz = cz + fz * (s.h / 2 + 5.5);
        for (let row = 0; row < 3; row++) for (let col = 0; col < 5; col++) {
          if (hash(seed, row * 5 + col, 26) < 0.15) continue;
          this.put('grave', gx + (col - 2) * 1.7 + (hash(seed, col, 27) - 0.5) * 0.3, gz + (row - 1) * 2.6, (hash(seed, row * 5 + col, 28) - 0.5) * 0.25,
            { tilt: (hash(seed, row * 5 + col, 29) - 0.5) * 0.12, essential: true });
        }
        for (let k = 0; k < 4; k++) this.put('bodyBag', gx - 4 + k * 0.8, gz + 4.4, PI / 2 + (r(k) - 0.5) * 0.2, { essential: true });
        this.flock(gx, gz, 4, seed);
        this.scrawl(['god', 'forgive', 'save', 'hope'], s, seed, 0.25, 3);
        this.around(cx, cz, Math.max(s.w, s.h) / 2 + 2, Math.max(s.w, s.h) / 2 + 8, 8, RUIN, seed + 2);
        return;
      }
      case SiteKind.Checkpoint:
        this.scrawl(['back', 'cure', 'here', 'run'], s, seed, 0.25, 7);
        this.around(cx, cz, Math.max(s.w, s.h) / 2 + 1.5, Math.max(s.w, s.h) / 2 + 6, 6, CAMP, seed + 3);
        return;
      case SiteKind.Cemetery:
        this.scrawl(['hope', 'forgive', 'god'], s, seed, 0.25, 8);
        return;
      case SiteKind.Camp:
        this.scrawl(['cure', 'dead', 'hope', 'save'], s, seed, 0.3, 8);
        this.around(cx, cz, Math.max(s.w, s.h) / 2 + 1.5, Math.max(s.w, s.h) / 2 + 7, 8, CAMP, seed + 3);
        return;
      case SiteKind.Shrine:
        this.around(cx, cz, Math.max(s.w, s.h) / 2 + 1, Math.max(s.w, s.h) / 2 + 6, 6, [['bones', 3], ['skeleton', 2], ['burnt', 1]], seed);
        return;
    }
  }

  // A crop field gone to waste centred on x, z, its rows square to the map (heading 0 or a
  // quarter turn, a little off), with a scarecrow well inside the rows and crows on and round
  // it. Only on open grass or sand, clear of roads, water, trees, walls, sites and anything
  // already laid. For the farms, the open country and a windmill's ground (millSite).
  cropField(x: number, z: number, seed: number, scarecrow = true): boolean {
    const turn = hash(seed, 1, 151) < 0.5, heading = (turn ? PI / 2 : 0) + (hash(seed, 2, 151) - 0.5) * 0.08;
    const hl = (turn ? CROP_W : CROP_L) * M / 2 + 0.3, hw = (turn ? CROP_L : CROP_W) * M / 2 + 0.3, { w, h, tiles, roadD } = this;
    const x0 = Math.floor(x - hl), x1 = Math.floor(x + hl), z0 = Math.floor(z - hw), z1 = Math.floor(z + hw);
    if (x0 < 3 || z0 < 3 || x1 >= w - 3 || z1 >= h - 3) return false;
    // Open ground only, none of it taken, no tree beside it and none of the terrain's bushes,
    // logs or stumps on it (the same hash and odds as Terrain.buildScrub, kept in step by hand).
    for (let tz = z0 - 1; tz <= z1 + 1; tz++) for (let tx = x0 - 1; tx <= x1 + 1; tx++) if (tiles[tz * w + tx] === Tile.Tree) return false;
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) {
      const i = tz * w + tx, t = tiles[i];
      if ((t !== Tile.Grass && t !== Tile.Sand && t !== Tile.Dirt) || roadD[i] < 2 || this.occ[i] || this.railM[i] || this.waterD[i] < 2) return false;
      if (t === Tile.Dirt) continue;
      let wood = false;
      for (let dy = -2; dy <= 2 && !wood; dy++) for (let dx = -2; dx <= 2; dx++) if (tiles[(tz + dy) * w + tx + dx] === Tile.Tree) { wood = true; break; }
      if (hash(tx, tz, 31) < (wood ? 0.075 : 0.034)) return false;
    }
    if (!this.ok(x, z, Math.min(hl, hw))) return false;
    for (const [cx, cz] of [[x0, z0], [x1 + 1, z0], [x0, z1 + 1], [x1 + 1, z1 + 1]]) if (!this.ok(cx, cz, 0.1)) return false;
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) this.occ[tz * w + tx] = 1;
    // Kept clear of the fences and everything laid after it, which ok() alone asks about.
    this.boxes.push({ x0: x - hl, z0: z - hw, x1: x + hl, z1: z + hw });
    // Flat, so on the highest of the ground under it: on a slope it stands proud, never buried.
    let y = -Infinity;
    for (const fx of [-1, -0.5, 0, 0.5, 1]) for (const fz of [-1, -0.5, 0, 0.5, 1]) y = Math.max(y, this.groundY(x + fx * (hl - 0.3), z + fz * (hw - 0.3)));
    this.put('crop', x, z, heading, { check: false, essential: true, y: y - 0.01 });
    if (scarecrow) {
      // In the bare length of the middle row, a little off its centre.
      const off = (hash(seed, 3, 151) - 0.5) * 0.6 * M;
      this.scarecrow(x + Math.cos(heading) * off, z + Math.sin(heading) * off, hash(seed, 4, 151) * 6.28, seed, false);
      if (hash(seed, 5, 151) < 0.7) this.flock(x + Math.cos(heading) * 1.8, z + Math.sin(heading) * 1.8, 1 + Math.floor(hash(seed, 6, 151) * 3), seed);
    }
    return true;
  }

  // Round a wrecked tank or APC: brass and ammunition where its crew fought, its tracks behind
  // it, a hedgehog or two it pushed aside, a scorch, now and then one of its crew buried.
  armorSite(s: SiteDef): void {
    const seed = s.x * 977 + s.y * 13 + s.kind, cx = s.x + s.w / 2, cz = s.y + s.h / 2, rr = Math.max(s.w, s.h) / 2;
    const yaw = s.yaw ?? 0, c = Math.cos(yaw), sn = Math.sin(yaw);
    this.put('ruts', cx - c * (rr + 3.2), cz - sn * (rr + 3.2), yaw, { essential: true });
    this.strew(ARMOR, cx, cz, rr + 1, rr + 6, 6, seed);
  }

  // Round a helicopter down: its skin torn off and strewn, a rotor blade thrown clear, the
  // scorch where it slid, the stretcher and flares of the people who came for it.
  heliSite(s: SiteDef): void {
    const seed = s.x * 977 + s.y * 13 + s.kind, cx = s.x + s.w / 2, cz = s.y + s.h / 2, rr = Math.max(s.w, s.h) / 2;
    const yaw = s.yaw ?? 0, c = Math.cos(yaw), sn = Math.sin(yaw);
    this.put('scorchStreak', cx - c * (rr + 3), cz - sn * (rr + 3), yaw, { s: 1.2, essential: true });
    this.lay('rotor', cx + sn * (rr + 4), cz - c * (rr + 4), seed + 1);
    this.strew(HELI, cx, cz, rr + 1, rr + 7, 8, seed);
  }

  // Round a windmill: the farm's last harvest in bales and sacks, its cart and barrow, a
  // trough, and a scarecrow out in the field.
  millSite(s: SiteDef): void {
    const seed = s.x * 977 + s.y * 13 + s.kind, cx = s.x + s.w / 2, cz = s.y + s.h / 2, rr = Math.max(s.w, s.h) / 2;
    this.strew(MILL, cx, cz, rr + 1, rr + 6, 8, seed);
    for (let k = 0; k < 30; k++) {
      const a = hash(seed, k, 86) * 6.28, d = rr + 8 + hash(seed, k, 87) * 6;
      if (this.cropField(cx + Math.cos(a) * d, cz + Math.sin(a) * d, seed + k)) break;
    }
  }

  // Round a barn, in its own frame (u towards its doors, v across): the yard before the doors
  // with its well, pump and trough, the churns by the door, the cart and barrow; the woodpile
  // and the last stack of bales behind; the hen house and the dog's kennel down the long side; a
  // paddock's rails on the other, half fallen; the orchard and its hives beyond, a harrow at
  // the field's edge, and the field with its scarecrow further out.
  farmSite(s: SiteDef): void {
    const seed = s.x * 977 + s.y * 13 + s.kind, yaw = s.yaw ?? 0, c = Math.cos(yaw), sn = Math.sin(yaw);
    const r = (k: number) => hash(seed, k, 41);
    const at = (u: number, v: number): [number, number] => [s.sx + c * u - sn * v, s.sy + sn * u + c * v];
    const put = (name: string, u: number, v: number, turn: number, opt: { s?: number; essential?: boolean } = {}) => this.put(name, ...at(u, v), yaw + turn, { essential: true, ...opt });
    // The yard.
    put('wellRoof', 5.6, -2.2, 0.3 + r(1) * 0.4);
    put('pumpTrough', 4.4, 2.7, PI / 2 + (r(2) - 0.5) * 0.3);
    put('churns', 3.4, -1.6, r(3) * 6.28);
    put('cart', 7.2, 1.0 + r(4), 2.4 + r(5) * 0.6);
    this.lay('wheelbarrow', ...at(4.3, 0.4), seed + 1);
    this.lay('sacks', ...at(3.6, 1.6), seed + 2);
    // Behind.
    put('woodpile', -3.8, 1.9, (r(6) - 0.5) * 0.2);
    put('hayStack', -4.8, -1.6, PI / 2 + (r(7) - 0.5) * 0.3);
    // Down the long side, and the paddock off the other.
    put('coop', 0.6, 3.5, PI + (r(8) - 0.5) * 0.3);
    put('kennel', -1.8, 3.1, -PI / 2 + (r(9) - 0.5) * 0.6);
    const corners: [number, number][] = [[-2.2, -3.2], [3.6, -3.2], [3.6, -8.2], [-2.2, -8.2]];
    for (let k = 0; k < 4; k++) {
      if (k === 0) continue; // the side against the barn, open
      const [a, b] = [at(...corners[k]), at(...corners[(k + 1) % 4])];
      this.run('rail', a[0], a[1], b[0], b[1], 0.15, seed + 10 + k, 'railBroken');
    }
    for (let k = 0; k < 3; k++) this.lay('hayRound', ...at(-1 + k * 1.4, -6.6 + r(20 + k)), seed + 20 + k);
    // The orchard and its hives.
    for (let k = 0; k < 5; k++) put('orchardTree', -7 - (k % 3) * 2.6 + (r(30 + k) - 0.5), 1.4 + Math.floor(k / 3) * 3.2 + (r(35 + k) - 0.5), r(40 + k) * 6.28, { essential: false, s: 0.9 + r(45 + k) * 0.25 });
    put('hives', -8.2, -1.6, (r(50) - 0.5) * 0.4);
    // The field, the harrow left at its edge, and what else lay about.
    const fa = r(60) < 0.5 ? 0 : -PI / 2;
    for (let k = 0; k < 24; k++) {
      const a = yaw + fa + (hash(seed, k, 42) - 0.5) * (0.8 + k * 0.1), d = 11 + (k % 6) * 1.2;
      if (this.cropField(s.sx + Math.cos(a) * d, s.sy + Math.sin(a) * d, seed + 70 + k)) {
        this.put('harrow', s.sx + Math.cos(a) * (d - 6), s.sy + Math.sin(a) * (d - 6), a + PI / 2 + (r(61) - 0.5) * 0.4, { essential: true });
        break;
      }
    }
    this.strew(FARM, s.sx, s.sy, 3.6, 9, 6, seed + 80);
  }

  // Fields in open country gone to waste: a row of bales left where they were rolled, often
  // beside the crop field they came off with its scarecrow, fields of their own, and the stock
  // dead where it stood, the crows at it.
  private fields(): void {
    const { w, h, roadD, rockD } = this, n = Math.floor(w * h / 3000);
    for (let i = 0; i < n; i++) {
      const x = 6 + hash(i, 1, 131) * (w - 12), z = 6 + hash(i, 2, 131) * (h - 12), ti = Math.floor(z) * w + Math.floor(x);
      if (this.tiles[ti] !== Tile.Grass || roadD[ti] < 4 || rockD[ti] < 5 || this.fade(x, z) < 0.7) continue;
      const kind = hash(i, 3, 131);
      if (kind < 0.55) {
        // A row of round bales, some square ones, a few rolled out of line.
        const a = hash(i, 4, 131) * PI, ux = Math.cos(a), uz = Math.sin(a), m = 3 + Math.floor(hash(i, 5, 131) * 4);
        for (let k = 0; k < m; k++) {
          const d = (k - m / 2) * (2.6 + hash(i, 10 + k, 131) * 1.2), off = (hash(i, 20 + k, 131) - 0.5) * 1.6;
          this.lay(hash(i, 30 + k, 131) < 0.8 ? 'hayRound' : 'haySquare', x + ux * d - uz * off, z + uz * d + ux * off, i * 41 + k);
        }
        // And often the field they came off, still unharvested in rows, its scarecrow in it.
        if (hash(i, 6, 131) < 0.6) for (let k = 0; k < 10; k++) {
          const side = k % 2 ? -1 : 1, d = side * (6 + (k >> 1) * 1.2), along = (hash(i, 40 + k, 131) - 0.5) * 6;
          if (this.cropField(x - uz * d + ux * along, z + ux * d + uz * along, i * 41 + 9 + k)) break;
        }
      } else if (kind < 0.8) {
        // A few sheep, or a cow, where they dropped.
        const cow = hash(i, 4, 131) < 0.35, m = cow ? 1 : 2 + Math.floor(hash(i, 5, 131) * 3);
        for (let k = 0; k < m; k++) {
          const a = hash(i, 10 + k, 131) * 6.28, d = k ? 1.5 + hash(i, 20 + k, 131) * 3 : 0;
          this.lay(cow ? 'carcass' : 'sheep', x + Math.cos(a) * d, z + Math.sin(a) * d, i * 41 + k);
        }
      } else if (kind < 0.95) {
        // A crop field gone to weeds with its scarecrow, a sack or two at the headland.
        for (let k = 0; k < 12; k++) {
          const fx = x + (hash(i, k, 132) - 0.5) * 12, fz = z + (hash(i, k, 133) - 0.5) * 12;
          if (this.cropField(fx, fz, i * 41 + k)) { this.lay('sacks', fx + 4.2, fz + 3.2, i * 41 + 1); break; }
        }
      } else if (this.lay('parachute', x, z, i * 41)) {
        // A supply drop that came down to nobody, and whoever went out to it.
        this.lay(hash(i, 4, 131) < 0.5 ? 'fieldGrave' : 'skeleton', x + 2.8, z + 1.5, i * 41 + 1);
      }
    }
  }

  // One of the writings on the ground by a site, with a chance: in front of it (towards the
  // camera) if there is room, else behind or to a side, further out each time round.
  private scrawl(names: string[], s: { x: number; y: number; w: number; h: number }, seed: number, chance: number, out = 2.2): void {
    if (hash(seed, 1, 41) >= chance) return;
    const name = names[Math.floor(hash(seed, 2, 41) * names.length)], two = WRITINGS[name].length > 1 ? 0.9 : 0;
    const cx = s.x + s.w / 2, cz = s.y + s.h / 2, reach = writingHalf(WRITINGS[name]);
    for (let ring = 0; ring < 4; ring++) {
      const d = out + two + ring * 2.5;
      for (const [dx, dz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) for (const slide of [0, -3, 3, -6, 6]) {
        const x = cx + dx * (s.w / 2 + d + reach) + (dz ? slide : 0), z = cz + dz * (s.h / 2 + d + 1) + (dx ? slide : 0);
        if (this.put(name, x, z, (hash(seed, 6, 41) - 0.5) * 0.16, { essential: true })) return;
      }
    }
  }

  // Old field boundaries across open country: long runs of post and wire, half fallen.
  private fenceLines(): void {
    const { w, h, roadD, rockD } = this, n = Math.floor(w * h / 2600);
    for (let i = 0; i < n; i++) {
      const x = 4 + hash(i, 1, 31) * (w - 8), z = 4 + hash(i, 2, 31) * (h - 8), ti = Math.floor(z) * w + Math.floor(x);
      if (roadD[ti] < 4 || rockD[ti] < 4 || this.fade(x, z) < 0.6) continue;
      const a = (hash(i, 3, 31) < 0.5 ? 0 : PI / 2) + (hash(i, 4, 31) - 0.5) * 0.3, len = 10 + hash(i, 5, 31) * 22;
      const bx = x + Math.cos(a) * len, bz = z + Math.sin(a) * len;
      this.run('fenceWire', x, z, bx, bz, 0.12, i * 101, 'fenceBroken');
    }
  }

  // Everything else, tile by tile: thick by roads and ruins and the sites, thin in the open.
  private background(): void {
    const { w, h, tiles, roadD, rockD } = this;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, t = tiles[i];
      if (t !== Tile.Grass && t !== Tile.Dirt && t !== Tile.Sand && t !== Tile.Floor) continue;
      const f = this.fade(x + 0.5, y + 0.5);
      if (f <= 0) continue;
      const road = roadD[i] <= 1 ? 1 : roadD[i] <= 3 ? 0.6 : 0, ruin = rockD[i] <= 2 ? 1 : rockD[i] <= 5 ? 0.45 : 0;
      // Far from anything, now and then, someone who waited for a helicopter.
      if (!road && !ruin && hash(x, y, 106) < 0.00002 * f) this.put(['sos', 'help', 'hope', 'still'][Math.floor(hash(x, y, 107) * 4)], x + 0.5, y + 0.5, (hash(x, y, 108) - 0.5) * 0.3, { essential: true });
      const p = (0.005 + 0.03 * road + 0.045 * ruin) * f;
      if (hash(x, y, 101) >= p) continue;
      const table = ruin >= road && ruin > 0 ? RUIN : road > 0 ? ROAD : OPEN;
      let name = pick(table, hash(x, y, 102));
      const px = x + 0.2 + hash(x, y, 103) * 0.6, pz = y + 0.2 + hash(x, y, 104) * 0.6;
      if (table === ROAD && roadD[i] === 2 && hash(x, y, 105) < 0.18) name = 'roadSign';
      if (name === 'bodyBag' && table === RUIN && rockD[i] === 1) {
        // Laid out along the wall beside it.
        const side = this.tile(px - 1, pz) === Tile.Rock || this.tile(px + 1, pz) === Tile.Rock;
        this.put('bodyBag', px, pz, side ? PI / 2 : 0, {});
        continue;
      }
      this.lay(name, px, pz, i);
    }
  }
}
