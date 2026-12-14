import * as THREE from 'three/webgpu';
import { blend, darker, PAL } from './palette';
import { box, cyl, ico, part, type Part } from './util';

// The survivors' camp (internal/game/smallsites.go): someone else's last stand in open country,
// lost. The site is the supply tent, solid as a box 1.3 by 1.0 tiles about its middle (half
// length along +x, half width along z); everything else is dressing in the ring of CAMP_RING
// tiles the host keeps open round it, and none of it is solid. So the dressing is low or plainly
// gapped where it would seem to block walking: sandbags two courses high, pallets knocked flat,
// a car door propped at knee height, the wire sagging and cut through.
//
// Built in tiles (scale 1 in loot.ts PROPS), standing on y = 0, the tent's mouth to +x. Small
// kit is built in metres and set down at M tiles a metre, the survivors' own size.
//
// The story, from the middle out: the tent's mouth with its crate of rounds and the boxes they
// lived off; round it the trodden yard, a dead fire with its pot, the sleepers' tents fallen in
// and their bedrolls; a pale sheet on a sapling pole for anyone passing; and the barricade arc
// at about 4.7 tiles, sandbags, pallets, a car door and wire, uneven, with a wide breach torn
// through on its left and what was in it thrown out past the line. The sleepers (the sim's
// creeps) are its bodies.
//
// Searched: the flaps rolled back wide on the dark inside, the crate's lid thrown out, the
// boxes torn open and their card and tins strewn in a fan before the mouth. loot.ts draws a searched prop at 0.72 of its colour; the yard's ground is built
// paler by as much in the searched model so it still meets the grass without a seam (default).

const PI = Math.PI;
const M = 0.85;
// Where the barricade arc stands, tiles from the tent's middle: inside the host's CAMP_RING
// (protocol.ts) with room for its gaps' litter.
const R = 4.7;
// Where the dead fire is, out in the open before the mouth.
const FIRE: [number, number] = [2.35, 2.55];

// --- Colours ----------------------------------------------------------------------------------

const DUST = 0xa89a74;
const CANVAS = blend(PAL.olive, PAL.khaki, 0.55), CANVAS_SUN = blend(CANVAS, DUST, 0.18), CANVAS_D = darker(CANVAS, 0.72);
const HEM = blend(CANVAS, PAL.mud, 0.55);
const TARP = blend(PAL.denim, PAL.canvas, 0.22), TARP_D = darker(TARP, 0.78), TARP_PATCH = blend(TARP, PAL.olive, 0.45);
const BAG = 0x6e6342, BAG2 = 0x5e5438, BAG3 = 0x746a48, BAG_D = blend(BAG2, PAL.mud, 0.35);
const PALLET = blend(PAL.wood, DUST, 0.35), PALLET_D = blend(PAL.woodDark, DUST, 0.2);
const DOOR = blend(0x46505a, DUST, 0.25), DOOR_D = darker(DOOR, 0.6);
const WIRE = 0x34352f, STAKE = PAL.woodDark;
const CRATE = 0x4c5232, CRATE_D = 0x3c4026, STENCIL = blend(PAL.hardHat, 0x6a5a3a, 0.3);
const CARD = 0x8f7448, CARD_D = 0x6e5636, CARD_PALE = 0xb4a074;
const ASH = 0x3a3428, ASH_PALE = 0x8a8474, CHAR = 0x1f1b16, STONE = PAL.stone, STONE_D = PAL.stoneDark;
const SHEET = PAL.hiVisBand, SHEET_D = blend(SHEET, PAL.mud, 0.25);
const DOME = blend(PAL.capOrange, PAL.canvas, 0.45), DOME_D = darker(DOME, 0.72);
const PUP = blend(PAL.grass, PAL.olive, 0.4), PUP_D = darker(PUP, 0.72);
const BEDROLL = blend(0x2e3a4a, DUST, 0.2), BEDROLL2 = blend(PAL.plaid, DUST, 0.15);
const YARD = blend(PAL.ground, PAL.dirt, 0.6), YARD_D = blend(PAL.groundDark, PAL.dirtDark, 0.35), YARD_L = blend(PAL.groundDry, PAL.dirt, 0.4);

// --- Geometry ---------------------------------------------------------------------------------

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function geoOf(pos: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  return g;
}
// A triangle a, b, c into pos, wound to face out (towards `out` from the triangle).
function tri(pos: number[], a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, out: THREE.Vector3): void {
  const n = b.clone().sub(a).cross(c.clone().sub(a));
  if (n.dot(out) < 0) pos.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
  else pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
}
// A flat polygon fanned from its first point, facing `out`.
function poly(pts: THREE.Vector3[], c: number, out: THREE.Vector3): Part {
  const pos: number[] = [];
  for (let i = 1; i < pts.length - 1; i++) tri(pos, pts[0], pts[i], pts[i + 1], out);
  return { geo: geoOf(pos), color: c };
}
// A skin through cross sections: each station an x and a profile of (z, y) points, the same
// count in each, joined face by face. The faces face away from (x, cy, 0).
function loft(stations: [number, [number, number][]][], c: number, cy: number): Part {
  const pos: number[] = [];
  for (let s = 0; s + 1 < stations.length; s++) {
    const [x0, p0] = stations[s], [x1, p1] = stations[s + 1];
    for (let i = 0; i + 1 < p0.length; i++) {
      const a = V(x0, p0[i][1], p0[i][0]), b = V(x0, p0[i + 1][1], p0[i + 1][0]);
      const cc = V(x1, p1[i + 1][1], p1[i + 1][0]), d = V(x1, p1[i][1], p1[i][0]);
      const mid = a.clone().add(b).add(cc).add(d).multiplyScalar(0.25), out = V(0, mid.y - cy, mid.z);
      tri(pos, a, b, cc, out); tri(pos, a, cc, d, out);
    }
  }
  return { geo: geoOf(pos), color: c };
}
// A thin thing along a polyline (a rope, a wire, a pole): a three-sided tube without caps, r
// from its axis. Under a pixel across at game zoom, it draws as a line.
function line(pts: THREE.Vector3[], r: number, c: number): Part {
  const pos: number[] = [];
  const rings = pts.map((p, i) => {
    const d = pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(i - 1, 0)]).normalize();
    const side = Math.abs(d.y) > 0.9 ? V(1, 0, 0).cross(d).normalize() : d.clone().cross(V(0, 1, 0)).normalize();
    const up = side.clone().cross(d).normalize();
    return [0, 1, 2].map((k) => {
      const a = PI / 2 + k * 2 * PI / 3;
      return p.clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r);
    });
  });
  for (let i = 0; i + 1 < pts.length; i++) for (let k = 0; k < 3; k++) {
    const a = rings[i][k], b = rings[i][(k + 1) % 3], cc = rings[i + 1][(k + 1) % 3], d = rings[i + 1][k];
    const out = a.clone().add(b).multiplyScalar(0.5).sub(pts[i]);
    tri(pos, a, b, cc, out); tri(pos, a, cc, d, out);
  }
  return { geo: geoOf(pos), color: c };
}
// A wire that sags between two points, n pieces.
function sag(a: THREE.Vector3, b: THREE.Vector3, drop: number, r: number, c: number, n = 4): Part {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) { const t = i / n; pts.push(a.clone().lerp(b, t).add(V(0, -drop * 4 * t * (1 - t), 0))); }
  return line(pts, r, c);
}
// A patch of ground: an irregular polygon of n corners about (x, z), radius r give or take
// `rough`, lying at y (a few millimetres up, each layer a little higher than the last).
function patch(x: number, z: number, r: number, c: number, y: number, seed: number, n = 7, rough = 0.3, sx = 1): Part {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i + (hash(seed, i) - 0.5) * 0.5) * 2 * PI / n, rr = r * (1 - rough / 2 + rough * hash(seed, i + 40));
    pts.push(V(x + Math.cos(a) * rr * sx, y, z + Math.sin(a) * rr));
  }
  return poly(pts, c, V(0, 1, 0));
}
// A part without the faces that look down (its underside, resting on something).
function topOnly(p: Part): Part {
  const g = p.geo.index ? p.geo.toNonIndexed() : p.geo, a = g.getAttribute('position'), out: number[] = [];
  const v = [V(0, 0, 0), V(0, 0, 0), V(0, 0, 0)];
  for (let i = 0; i < a.count; i += 3) {
    for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(a, i + k);
    const n = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize();
    if (n.y < -0.5) continue;
    for (const q of v) out.push(q.x, q.y, q.z);
  }
  return { geo: geoOf(out), color: p.color };
}
// Drops what lies flat on the ground facing down, and what is wholly under it.
function grounded(p: Part): Part {
  const g = p.geo.index ? p.geo.toNonIndexed() : p.geo, a = g.getAttribute('position'), out: number[] = [];
  const v = [V(0, 0, 0), V(0, 0, 0), V(0, 0, 0)];
  for (let i = 0; i < a.count; i += 3) {
    for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(a, i + k);
    const top = Math.max(v[0].y, v[1].y, v[2].y);
    const n = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize();
    if (top < 0.001 || (top < 0.03 && n.y < -0.7)) continue;
    for (const q of v) out.push(q.x, q.y, q.z);
  }
  return { geo: geoOf(out), color: p.color };
}
// A flat plate of two triangles lying at y.
function flat(w: number, d: number, c: number, x: number, y: number, z: number, ry = 0): Part {
  const g = new THREE.PlaneGeometry(w, d); g.deleteAttribute('uv');
  g.rotateX(-PI / 2); g.rotateY(ry); g.translate(x, y, z);
  return { geo: g, color: c };
}

const bx = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => part(box(w, h, d), c, x, y, z, rx, ry, rz);
const cy = (r: number, h: number, c: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, seg = 6, ends: 'both' | 'top' | 'bottom' | 'none' = 'both', r2 = r) =>
  part(cyl(r, r2, h, seg, ends), c, x, y, z, rx, ry, rz);

// Moves parts built about the origin: scaled by s, tilted (rz, then rx), turned (ry), then set
// at x, y, z.
function put(ps: Part[], x: number, z: number, ry = 0, s = 1, y = 0, rx = 0, rz = 0): Part[] {
  const m = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), V(s, s, s));
  for (const p of ps) p.geo.applyMatrix4(m);
  return ps;
}
// Where angle a (radians, 0 the tent's front, +z positive) on the barricade's circle at radius
// r lies, and the heading that lays a piece built along +x across it (tangent).
function onArc(a: number, r = R): [number, number, number] {
  return [Math.cos(a) * r, Math.sin(a) * r, -(a + PI / 2)];
}

function hash(i: number, s: number): number {
  let h = Math.imul(i * 374761393 + s * 668265263, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// An sRGB colour that comes out as c once the searched prop is drawn at k of its colour.
function brighten(c: number, k: number): number {
  const col = new THREE.Color().setHex(c, THREE.SRGBColorSpace);
  col.r = Math.min(1, col.r / k); col.g = Math.min(1, col.g / k); col.b = Math.min(1, col.b / k);
  return col.getHex(THREE.SRGBColorSpace);
}

// --- The pieces -------------------------------------------------------------------------------

// The yard: the grass trodden to dirt round the tent and the fire, a worn path out of the
// front gap, ragged at its edge in dabs so it meets the grass the way the base's yard does.
function yard(open: boolean): Part[] {
  const k = open ? (c: number) => brighten(c, 0.72) : (c: number) => c;
  const p: Part[] = [patch(0.4, 0, 2.7, k(YARD), 0.004, 1, 14, 0.45, 1.1)];
  // A hard, broken edge: small angular dabs, dark and light, thinning out into the grass.
  for (let i = 0; i < 44; i++) {
    const t = hash(i, 3), a = i / 44 * 2 * PI + hash(i, 2) * 0.5, r = 2.3 + t * 2.1;
    p.push(patch(0.4 + Math.cos(a) * r * 1.1, Math.sin(a) * r, (0.4 - t * 0.22) * (0.7 + hash(i, 4) * 0.6), k([YARD_D, YARD, YARD_L][i % 3]), 0.004 + (i % 3) * 0.001, 10 + i, 4, 0.5));
  }
  // Worn darker where they stood most: the tent's mouth, round the fire, the path to the gap.
  p.push(
    patch(1.9, 0, 0.9, k(YARD_D), 0.007, 30, 7, 0.3, 1.3),
    patch(FIRE[0], FIRE[1], 1.0, k(YARD_D), 0.007, 31, 8, 0.35),
    patch(3.4, 0.1, 0.55, k(YARD), 0.007, 32, 6, 0.4, 1.6),
    patch(4.4, 0.2, 0.5, k(YARD_D), 0.004, 33, 6, 0.4, 1.5),
    patch(5.2, 0.15, 0.4, k(YARD), 0.004, 34, 5, 0.5, 1.4),
    patch(-0.6, 2.6, 0.7, k(YARD_L), 0.007, 35, 6, 0.4),
  );
  return p;
}

// The supply tent: army surplus, a ridge tent of faded olive canvas on two poles, 2.5 by 1.9
// tiles and about 1.9 m to the ridge, sagging between the poles, its hem caked with mud. A
// blue-grey tarp is thrown over the back half of its roof and roped down; guy ropes to stakes
// each side. Its mouth (+x) is shut and tied, or (open) the flaps are rolled back on the dark.
function tent(open: boolean): Part[] {
  const L = 1.25, W = 0.98, E = 0.5, H = 1.6, SAG = 0.1;
  const prof = (ridge: number, eave: number, w = W): [number, number][] => [[-w, 0.12], [-w + 0.07, eave], [0, ridge], [w - 0.07, eave], [w, 0.12]];
  const hem = (w = W): [number, number][] => [[-w, 0], [-w, 0.12]];
  const p: Part[] = [];
  // Walls and roof, in two bays: front pole, middle (sagging), back pole.
  const st: [number, [number, number][]][] = [[-L, prof(H, E)], [0, prof(H - SAG, E - 0.03, W + 0.03)], [L, prof(H, E)]];
  p.push(loft(st, CANVAS_SUN, 0.3));
  // The hem along each side, muddy.
  for (const s of [1, -1]) {
    const h: [number, [number, number][]][] = [[-L, hem().map(([z, y]) => [z * s, y])], [0, hem(W + 0.03).map(([z, y]) => [z * s, y])], [L, hem().map(([z, y]) => [z * s, y])]];
    if (s < 0) for (const x of h) x[1].reverse();
    p.push(loft(h, HEM, 0.3));
  }
  // The ends: the back shut, the front shut or open.
  const end = (x: number): THREE.Vector3[] => [V(x, 0, -W), ...prof(H, E).map(([z, y]) => V(x, y, z)), V(x, 0, W)];
  p.push(poly(end(-L), CANVAS, V(-1, 0, 0)));
  p.push(poly(end(L), CANVAS, V(1, 0, 0)));
  // The front's hem, mud splashed.
  p.push(poly([V(L + 0.004, 0, -W), V(L + 0.004, 0.14, -W), V(L + 0.004, 0.14, W), V(L + 0.004, 0, W)], HEM, V(1, 0, 0)));
  const fx = L + 0.008;
  if (open) {
    // The doorway, dark, and the flaps rolled up each side of it and tied.
    p.push(poly([V(fx, 0, -0.42), V(fx, 1.34, 0), V(fx, 0, 0.42)], PAL.inkWarm, V(1, 0, 0)));
    for (const s of [1, -1]) p.push(cy(0.07, 1.1, CANVAS_D, fx + 0.04, 0.55, s * 0.55, s * 0.45, 0, 0, 5, 'none'));
    // What was inside, dragged out over the threshold: a torn box, a lid.
    p.push(bx(0.3, 0.02, 0.24, CARD_D, L + 0.3, 0.01, -0.15, 0, 0.5, 0));
  } else {
    // The flaps shut: a seam down the middle, the ties across it.
    p.push(poly([V(fx, 0, -0.03), V(fx, 1.38, -0.01), V(fx, 1.38, 0.01), V(fx, 0, 0.03)], CANVAS_D, V(1, 0, 0)));
    for (const y of [0.35, 0.75, 1.1]) p.push(bx(0.02, 0.03, 0.12, PAL.webbing, fx, y, 0));
  }
  // The pole tops through the ridge.
  for (const x of [-L, L]) p.push(cy(0.03, 0.14, PAL.woodDark, x, H + 0.06, 0, 0, 0, 0, 4, 'top'));
  // The tarp over the back half of the roof, a little proud of it, hanging past the eave on
  // the camera's usual side, its corner torn loose; the ropes holding it down.
  const tp = (x: number, z: number, y: number) => V(x, y, z);
  const tz = (t: number) => t, ty = (z: number, x: number) => {
    const ridge = H - SAG * (1 - Math.abs(x) / L) + 0.03, eave = E - 0.03 * (1 - Math.abs(x) / L) + 0.03;
    const w = W - 0.07;
    return Math.abs(z) <= w ? ridge + (eave - ridge) * Math.abs(z) / w : eave - (Math.abs(z) - w) * 2.2;
  };
  for (const s of [1, -1]) {
    const zs = s > 0 ? [0, 0.6, 0.91, 1.05] : [0, -0.6, -0.91, -1.0];
    const xs = [-L - 0.06, -0.55, 0.15];
    const pos: number[] = [];
    for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
      const lift = (x: number, z: number) => (j === zs.length - 2 && i === xs.length - 2 && s > 0 ? 0.12 : 0) * (Math.abs(z) > 0.95 && x > -0.2 ? 1 : 0);
      const q = [[xs[i], zs[j]], [xs[i + 1], zs[j]], [xs[i + 1], zs[j + 1]], [xs[i], zs[j + 1]]].map(([x, z]) => tp(x, tz(z), ty(z, x) + lift(x, z)));
      const out = V(0, 1, s * 0.6);
      tri(pos, q[0], q[1], q[2], out); tri(pos, q[0], q[2], q[3], out);
    }
    p.push({ geo: geoOf(pos), color: s > 0 ? TARP : TARP_D });
  }
  // A patch sewn on the near side, a fold along it.
  {
    const q = [[-1.0, 0.25], [-0.55, 0.22], [-0.5, 0.62], [-0.98, 0.66]].map(([x, z]) => V(x, ty(z, x) + 0.012, z));
    p.push(poly(q, TARP_PATCH, V(0, 1, 0.6)));
    p.push(line([-1.28, -0.8, -0.3, 0.12].map((x) => V(x, ty(0.42, x) + 0.015, 0.42)), 0.014, TARP_D));
  }
  // Ropes over the tarp, pegged to the ground.
  for (const x of [-0.95, -0.2]) for (const s of [1, -1]) p.push(line([V(x, ty(0, x) + 0.01, 0), V(x, ty(s * 0.91, x) + 0.01, s * 0.91), V(x - 0.05, 0, s * 1.55)], 0.012, PAL.webbing));
  // Guy ropes from the poles' tops and the front eaves to stakes.
  for (const x of [-L, L]) {
    const sx = Math.sign(x);
    p.push(line([V(x, H + 0.1, 0), V(x + sx * 0.75, 0.02, 0)], 0.01, PAL.webbing), cy(0.025, 0.12, STAKE, x + sx * 0.78, 0.05, 0, 0, 0, sx * 0.4, 4, 'top'));
  }
  for (const s of [1, -1]) {
    p.push(line([V(0.7, E, s * (W - 0.07)), V(0.85, 0.02, s * 1.55)], 0.01, PAL.webbing));
    p.push(cy(0.025, 0.12, STAKE, 0.87, 0.05, s * 1.58, s * 0.4, 0, 0, 4, 'top'));
  }
  // Mud thrown up the walls, in runs.
  for (const [x, w] of [[-0.8, 0.3], [0.2, 0.4], [0.9, 0.2]]) for (const s of [1, -1]) {
    const z = s * (W - 0.012), y0 = 0.12, y1 = 0.12 + w * 0.6, zz = s * (W - 0.07 * (y1 - 0.12) / (E - 0.12)) + s * 0.012;
    p.push(poly([V(x - w / 2, y0, z + s * 0.012), V(x + w / 2, y0, z + s * 0.012), V(x + w / 2 - 0.05, y1, zz), V(x - w / 2 + 0.05, y1, zz)], HEM, V(0, 0, s)));
  }
  return p;
}

// A long ammunition crate, w along x, in metres: olive, yellow bands. open: the lid off on the
// ground beside it and the dark inside.
function ammoCrate(w: number, open: boolean): Part[] {
  const h = 0.26, d = 0.36, p: Part[] = [
    bx(w, h, d, CRATE, 0, h / 2, 0),
    bx(0.06, h - 0.04, d + 0.012, STENCIL, -w * 0.3, h / 2, 0), bx(0.06, h - 0.04, d + 0.012, STENCIL, w * 0.3, h / 2, 0),
    bx(0.07, 0.07, d + 0.06, CRATE_D, -w / 2 - 0.02, h * 0.6, 0),
  ];
  if (open) p.push(flat(w - 0.06, d - 0.06, PAL.inkWarm, 0, h + 0.003, 0));
  else p.push(bx(w + 0.02, 0.035, d + 0.02, CRATE_D, 0, h + 0.017, 0));
  return p;
}
// A cardboard box, metres; open: its flaps up and torn.
function cardBox(s: number, open: boolean): Part[] {
  const p: Part[] = [bx(s, s * 0.8, s, CARD, 0, s * 0.4, 0), bx(s * 1.01, 0.05, s * 0.2, CARD_D, 0, s * 0.8 - 0.024, 0)];
  if (open) p.push(flat(s - 0.03, s - 0.03, PAL.inkWarm, 0, s * 0.8 + 0.002, 0), bx(s, 0.01, s * 0.45, CARD_D, 0, s * 0.8 + 0.12, s * 0.62, -1.1, 0, 0));
  return p;
}
// A jerrycan, metres.
const jerrycan = (c: number): Part[] => [bx(0.17, 0.45, 0.34, c, 0, 0.225, 0), bx(0.18, 0.035, 0.14, darker(c, 0.7), 0, 0.47, 0.05), bx(0.04, 0.05, 0.04, PAL.steelDark, 0, 0.48, -0.12)];
// Tins, spilled.
const tin = (x: number, z: number, lie: number): Part => cy(0.04, 0.1, PAL.steel, x, lie ? 0.04 : 0.05, z, lie ? PI / 2 : 0, 0, 0, 5, lie ? 'both' : 'top');

// The mouth: the crate of rounds on the right of the flap, the stores on its left, so the way
// in stays clear.
function mouth(open: boolean): Part[] {
  const p: Part[] = [];
  p.push(...put(ammoCrate(0.9, open), 1.75, 0.82, 0.1 + (open ? 0.25 : 0), M));
  if (open) {
    p.push(...put(cardBox(0.45, true), 1.65, -0.85, 0.5, M), ...put(cardBox(0.4, true), 2.2, -0.75, 0.3, M, 0, 0, PI / 2));
    p.push(...put([bx(0.6, 0.3, 0.42, PALLET_D, 0, 0.15, 0), flat(0.54, 0.36, PAL.inkWarm, 0, 0.302, 0)], 1.6, -1.35, -0.2, M));
    p.push(...put(jerrycan(0x5a5a3a), 2.4, 1.25, 1.2, M, 0.07, 0, PI / 2));
    // The crate's lid thrown well out, and what they lived off strewn in a fan before the
    // mouth: torn card, pale against the dirt (built paler, so it stays so drawn at 0.72), and
    // tins. The mark that shows a searched camp from any side.
    p.push(...put([bx(1.0, 0.035, 0.4, CRATE_D, 0, 0.018, 0), bx(0.06, 0.036, 0.42, STENCIL, 0.25, 0.02, 0)], 3.05, 1.1, 0.9, M));
    const pale = brighten(CARD_PALE, 0.72);
    for (let i = 0; i < 10; i++) {
      const a = (hash(i, 53) - 0.5) * 1.8, r = 0.5 + hash(i, 54) * 1.3, w = 0.16 + hash(i, 55) * 0.14;
      p.push(flat(w, w * 0.75, i % 4 ? pale : CARD, 1.5 + Math.cos(a) * r, 0.012 + i * 0.0005, Math.sin(a) * r * 0.9, hash(i, 56) * PI));
    }
    for (let i = 0; i < 5; i++) {
      const a = (hash(i, 50) - 0.5) * 1.6, r = 0.6 + hash(i, 51) * 1.2;
      p.push(...put([tin(0, 0, i % 3 ? 1 : 0)], 1.5 + Math.cos(a) * r, Math.sin(a) * r, hash(i, 52) * PI, M));
    }
  } else {
    p.push(...put(cardBox(0.45, false), 1.65, -0.85, 0.1, M), ...put(cardBox(0.4, false), 1.65, -0.85, 0.5, M, 0.45 * 0.8 * M));
    p.push(...put([bx(0.6, 0.3, 0.42, PALLET_D, 0, 0.15, 0), bx(0.62, 0.03, 0.44, darker(PALLET_D, 0.7), 0, 0.31, 0)], 1.6, -1.35, -0.2, M));
    p.push(...put(jerrycan(0x5a5a3a), 2.0, 1.25, 0.2, M));
    p.push(...put([tin(0.1, 0, 0), tin(-0.02, 0.1, 0)], 2.15, -0.5, 0, M));
  }
  return p;
}

// A sandbag lying along x (tiles): a squat six-sided lozenge, as the base's (base.ts bag).
// Its underside, on the ground or on the course below, is never seen: left out.
function bag(x: number, y: number, z: number, c: number, ry = 0, ends: 'both' | 'none' = 'none'): Part {
  return topOnly(part(cyl(0.13, 0.12, 0.27, 6, ends), c, x, y, z, 0, ry, PI / 2, 0.6, 1, 1));
}
const BAGS = [BAG, BAG2, BAG3, BAG_D];
// A run of sandbags along x from x0 to x1, `courses` high, the top course short (fallen) by
// `gone` bags at its end; the bags staggered.
function bagRun(len: number, courses: number, seed: number, gone = 0): Part[] {
  const p: Part[] = [];
  for (let k = 0; k < courses; k++) {
    const n = Math.floor((len - (k % 2) * 0.16) / 0.31) - (k === courses - 1 ? gone : 0);
    for (let i = 0; i < n; i++) {
      const x = -len / 2 + 0.155 + (k % 2) * 0.16 + i * 0.31;
      p.push(bag(x, 0.075 + k * 0.135, (hash(seed + k, i) - 0.5) * 0.05, BAGS[Math.floor(hash(seed + k, i + 9) * 4)], (hash(seed + k, i + 19) - 0.5) * 0.25, i === 0 || i === n - 1 ? 'both' : 'none'));
    }
  }
  return p;
}
// A bag torn open, its sand spilled out in a fan.
function torn(x: number, z: number, ry: number, seed: number): Part[] {
  return [
    part(cyl(0.13, 0.13, 0.31, 6), BAG_D, x, 0.05, z, 0, ry, PI / 2, 0.58, 0.55, 1),
    patch(x + Math.cos(-ry) * 0.25, z + Math.sin(-ry) * 0.25, 0.22, blend(DUST, PAL.ground, 0.4), 0.01, seed, 6, 0.4),
  ];
}
// A pallet, tiles: 1.0 by 0.68, three stringers under five boards; lying flat or tipped.
// The boards are planes drawn both sides: their 2 cm edges are under a pixel.
function pallet(): Part[] {
  const p: Part[] = [];
  for (const z of [-0.29, 0, 0.29]) p.push(bx(1.0, 0.08, 0.08, PALLET_D, 0, 0.04, z));
  for (let i = 0; i < 5; i++) {
    const c = i === 3 ? PALLET_D : PALLET, x = -0.4 + i * 0.2;
    p.push(flat(0.16, 0.68, c, x, 0.09, 0), flat(0.16, 0.68, c, x, 0.089, 0));
    p[p.length - 1].geo.rotateX(PI).translate(0, 0.178, 0);
  }
  return p;
}
// A car door, tiles, lying along x on its bottom edge, its outside to +z: the panel, the
// window frame with its glass gone, the handle, holes shot through it.
function carDoor(): Part[] {
  const p: Part[] = [
    bx(0.95, 0.5, 0.05, DOOR, 0, 0.25, 0),
    bx(0.08, 0.36, 0.04, DOOR, -0.43, 0.68, 0), bx(0.06, 0.4, 0.04, DOOR, 0.42, 0.66, 0, 0, 0, -0.35), bx(0.84, 0.05, 0.04, DOOR, -0.02, 0.86, 0),
    bx(0.17, 0.05, 0.05, PAL.steelDark, -0.3, 0.4, 0.04),
    bx(0.95, 0.04, 0.06, DOOR_D, 0, 0.47, 0),
  ];
  // Rust eating it from the bottom, on both faces.
  for (const sd of [1, -1]) {
    const r1 = flat(0.42, 0.2, PAL.rust, 0.18, 0, 0), r2 = flat(0.2, 0.12, blend(PAL.rust, DOOR, 0.4), -0.25, 0, 0);
    r1.geo.rotateX(PI / 2 * sd).translate(0, 0.12, sd * 0.027); r2.geo.rotateX(PI / 2 * sd).translate(0, 0.2, sd * 0.027);
    p.push(r1, r2);
  }
  for (let i = 0; i < 5; i++) {
    const hole = flat(0.035, 0.035, PAL.inkWarm, -0.3 + hash(i, 60) * 0.6, 0, 0);
    hole.geo.rotateX(PI / 2).translate(0, 0.12 + hash(i, 61) * 0.3, 0.027);
    p.push(hole);
  }
  return p;
}
// Barbed wire on three stakes along x, len long, knee high: two strands sagging, cut through
// (cut: the strands end at the middle stake and one trails to the ground).
function wireRun(len: number, cut: boolean, seed: number): Part[] {
  // Strands about 2 scene pixels thick, so they hold together as lines at game zoom.
  const p: Part[] = [], h = 0.85, t = 0.026, xs = [-len / 2, 0, len / 2];
  xs.forEach((x, i) => p.push(line([V(x, 0, 0), V(x + (hash(seed, i) - 0.5) * 0.1, h, (hash(seed, i + 5) - 0.5) * 0.12)], 0.04, STAKE)));
  for (const y of [0.3, 0.55, 0.78]) {
    p.push(sag(V(xs[0], y, 0), V(xs[1], y, 0), 0.06, t, WIRE, 3));
    if (!cut) p.push(sag(V(xs[1], y, 0), V(xs[2], y, 0), 0.07, t, WIRE, 3));
  }
  if (cut) {
    p.push(line([V(xs[1], 0.78, 0), V(xs[1] + 0.3, 0.3, -0.1), V(xs[1] + 0.6, 0.02, -0.3), V(xs[1] + 0.95, 0.02, -0.2)], t, WIRE));
    p.push(line([V(xs[2], 0.3, 0), V(xs[2] - 0.35, 0.03, -0.15), V(xs[2] - 0.7, 0.02, -0.05)], t, WIRE));
  }
  // A ring of it lying by the stakes.
  for (let i = 0; i < 1; i++) {
    const ring: THREE.Vector3[] = [];
    for (let k = 0; k <= 6; k++) { const a = k / 6 * 2 * PI; ring.push(V(xs[0] + 0.2 + i * 0.13 + Math.sin(a) * 0.04, 0.15 + Math.cos(a) * 0.14, -0.2 + Math.sin(a) * 0.14)); }
    p.push(line(ring, 0.016, WIRE));
  }
  return p;
}

// The barricade arc round the camp, about R out but not evenly: one long run behind the tent,
// shorter pieces to the front, the way in to the front, and the breach on the left, a wide
// gap torn through with what was in it thrown in and out past it.
function barricade(): Part[] {
  const p: Part[] = [];
  const deg = PI / 180;
  const at = (a: number, ps: Part[], dr = 0, turn = 0) => { const [x, z, h] = onArc(a * deg, R + dr); return put(ps, x, z, h + turn); };
  // Pallets stood on their long edge, leaning out against a bag or two: thigh high.
  const leaning = (seed: number): Part[] => [...put(pallet(), 0, 0, 0, 1, 0.34, -PI / 2 + 0.35), bag(0.25, 0.075, -0.3, BAGS[seed % 4]), bag(-0.25, 0.075, -0.32, BAGS[(seed + 1) % 4])];
  // Front right: three courses of bags, the end of the top one gone; a pallet on edge.
  p.push(...at(32, bagRun(2.4, 3, 1, 3), -0.1), ...at(62, leaning(1), -0.2));
  // The wire up to the breach, cut, its strands trailed into the gap.
  p.push(...at(78, wireRun(1.4, true, 3), -0.1));
  // The breach, 88 to 152: bags torn and thrown both ways, one whole one rolled out, a pallet
  // kicked out past the line, a strand of wire dragged across, a bedroll dragged out with the
  // scuff it left.
  for (const [a, dr, ry, sd] of [[96, -0.7, 0.4, 70], [106, 0.5, -0.8, 71], [118, 0.9, 1.2, 72], [128, -0.4, 0.2, 73], [140, 0.6, -0.5, 74], [113, -1.3, 0.9, 75]]) p.push(...at(a, torn(0, 0, ry, sd), dr));
  p.push(...at(100, [bag(0, 0.075, 0, BAG3, 0, 'both')], 0.2, 0.9), ...at(134, [bag(0, 0.075, 0, BAG, 0, 'both')], 1.0, -0.6));
  p.push(...at(122, pallet(), 0.85, 0.5));
  { const pts = [88, 98, 108, 117].map((a, i) => { const [x, z] = onArc(a * deg, R + 0.15 + i * 0.12); return V(x, 0.02, z); }); p.push(line(pts, 0.026, WIRE)); }
  {
    const a = 128 * deg, [x0, z0] = onArc(a, 3.7), [x1, z1] = onArc(a, 5.0);
    p.push(flat(1.5, 0.3, YARD_D, (x0 + x1) / 2, 0.009, (z0 + z1) / 2, -a));
    p.push(...put(bedroll(BEDROLL2, PAL.shirtGrey), x1, z1, -a + 0.3));
  }
  // Past the breach: the wire's other end, cut.
  p.push(...at(160, wireRun(1.4, true, 7), 0.15, PI));
  // Behind, one long run: bags, the car door propped on two, bags again, two pallets on edge.
  p.push(...at(192, bagRun(3.0, 3, 6, 2), 0.1));
  p.push(...at(220, [...put(carDoor(), 0, 0, 0, 1, 0, -0.35), bag(-0.3, 0.075, -0.25, BAG), bag(0.3, 0.075, -0.25, BAG2)], 0.15));
  p.push(...at(246, bagRun(2.6, 3, 9, 1), 0.1), ...at(268, leaning(3), 0.05), ...at(280, leaning(2), 0));
  // Front left: a short run, two courses, the end fallen.
  p.push(...at(318, bagRun(1.6, 2, 10, 2), -0.35), ...at(330, torn(0.1, -0.2, 0.3, 76), -0.35));
  return p;
}

// The sign: a board on a stake by the way in, a red cross daubed over it (no words: the
// picture has none, and they would be noise at this size).
function sign(): Part[] {
  return [
    line([V(0, 0, 0), V(0.02, 0.95, 0)], 0.03, STAKE),
    bx(0.04, 0.42, 0.62, PALLET, 0.03, 0.82, 0, 0.08, 0, 0),
    ...[0.5, -0.5].map((t) => bx(0.006, 0.07, 0.6, PAL.medRed, 0.055, 0.82, 0, t + 0.08, 0, 0)),
  ];
}

// The flag: a pale sheet on a sapling pole, hanging in folds, a dark stain down it; so the
// place shows from far off and at dusk.
function flag(): Part[] {
  const top = 3.1, p: Part[] = [line([V(0, 0, 0), V(0.04, top * 0.5, 0.02), V(0.1, top, 0.03)], 0.035, PAL.woodDark)];
  // Lashed into a ring of stones.
  for (let i = 0; i < 5; i++) { const a = i / 5 * 2 * PI; p.push(part(ico(0.1), STONE_D, Math.cos(a) * 0.14, 0.04, Math.sin(a) * 0.14, i, i * 2, 0, 1, 0.6, 1)); }
  // The sheet: a grid of corners, swinging in folds off the pole, both sides drawn.
  const cols = 4, rows = 2, wdt = 1.25, hgt = 0.85, y0 = top - 0.05;
  const at = (i: number, j: number) => {
    const u = i / cols, v = j / rows;
    return V(0.1 + u * wdt * 0.92, y0 - v * hgt - u * u * 0.18, 0.03 + Math.sin(u * 5.5 + v) * 0.09 * u);
  };
  for (const side of [1, -1]) {
    const pos: number[] = [], posD: number[] = [];
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      if (i === cols - 1 && j === rows - 1) continue; // torn corner
      const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
      const n = b.clone().sub(a).cross(d.clone().sub(a)).multiplyScalar(side);
      tri((i === 1 && j === 1) || (i === 2 && j === 0) ? posD : pos, a, b, c, n); tri((i === 1 && j === 1) ? posD : pos, a, c, d, n);
    }
    p.push({ geo: geoOf(pos), color: SHEET }, { geo: geoOf(posD), color: SHEET_D });
  }
  return p;
}

// The dead fire, out in the open: a ring of stones round grey ash and charred ends, the pot
// left on its side, a log they sat on and a folding chair knocked over.
function campfire(): Part[] {
  // Pale ash blown out in a ring round the burnt-out middle; the stones round it.
  const p: Part[] = [patch(0, 0, 0.62, ASH_PALE, 0.012, 80, 9, 0.3), patch(0.03, 0.02, 0.3, ASH, 0.016, 81, 7, 0.35)];
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * 2 * PI + hash(i, 82) * 0.3;
    p.push(topOnly(part(box(0.14, 0.09, 0.11), i % 3 ? STONE : STONE_D, Math.cos(a) * 0.4, 0.045, Math.sin(a) * 0.4, hash(i, 83) * 0.5, -a, 0.2)));
  }
  for (let i = 0; i < 3; i++) p.push(cy(0.04, 0.42, CHAR, 0, 0.05, 0, PI / 2, i * 2.1 + 0.3, 0.12, 4, 'both'));
  // The pot on its side at the ash's edge, the inside dark; the ladle by it.
  p.push(cy(0.12, 0.17, PAL.steelDark, 0.28, 0.11, 0.22, PI / 2 - 0.15, 0.9, 0, 7, 'bottom'), part(cyl(0.1, 0.1, 0.01, 7), PAL.inkWarm, 0.28, 0.11, 0.22, PI / 2 - 0.15, 0.9, 0));
  p.push(line([V(-0.1, 0.02, 0.5), V(-0.4, 0.03, 0.62)], 0.012, PAL.steel));
  // A log seat, and the folding chair on its side.
  p.push(cy(0.11, 0.85, PAL.wood, 0.75, 0.11, -0.5, PI / 2, 0.6, 0, 6));
  const chair: Part[] = [
    line([V(-0.22, 0, -0.2), V(0.22, 0.45, 0.2)], 0.015, PAL.steel), line([V(-0.22, 0, 0.2), V(0.22, 0.45, -0.2)], 0.015, PAL.steel),
    line([V(0.22, 0, -0.2), V(-0.22, 0.45, 0.2)], 0.015, PAL.steel), line([V(0.22, 0, 0.2), V(-0.22, 0.45, -0.2)], 0.015, PAL.steel),
    bx(0.46, 0.02, 0.4, blend(PAL.teal, DUST, 0.35), 0, 0.45, 0), bx(0.03, 0.3, 0.4, blend(PAL.teal, DUST, 0.35), -0.24, 0.62, 0, 0, 0, 0.15),
  ];
  p.push(...put(chair, -0.75, 0.55, 0.7, M, 0.2, 0, PI / 2));
  return p;
}

// A soft heap lying on the ground: an icosahedron squashed to rx by h by rz, its corners
// jostled so it reads as cloth, not a solid.
function lump(rx: number, h: number, rz: number, c: number, x: number, z: number, seed: number): Part {
  const g = ico(1, 0), a = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) {
    const k = Math.round(a.getX(i) * 50) * 7 + Math.round(a.getY(i) * 50) * 13 + Math.round(a.getZ(i) * 50) * 3;
    a.setXYZ(i, x + a.getX(i) * rx * (0.9 + hash(k, seed) * 0.2), Math.max(0, a.getY(i)) * h * (0.7 + hash(k, seed + 1) * 0.5) + 0.01, z + a.getZ(i) * rz * (0.9 + hash(k, seed + 2) * 0.2));
  }
  return { geo: g, color: c };
}

// A dome tent fallen in: the canvas crumpled flat, a pole snapped up through it.
function collapsed(c: number, cd: number, seed: number): Part[] {
  const g = ico(0.7, 0), a = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) {
    const k = Math.round(a.getX(i) * 50) * 7 + Math.round(a.getY(i) * 50) * 13 + Math.round(a.getZ(i) * 50) * 3;
    a.setXYZ(i, a.getX(i) * (1 + (hash(k, seed) - 0.5) * 0.3), Math.max(0, a.getY(i)) * (0.25 + hash(k, seed + 1) * 0.25) + 0.01, a.getZ(i) * (1 + (hash(k, seed + 2) - 0.5) * 0.3));
  }
  return [
    { geo: g, color: c },
    patch(0.5, 0.35, 0.3, cd, 0.02, seed + 5, 5, 0.3),
    line([V(-0.55, 0.05, -0.3), V(-0.2, 0.42, -0.1), V(0.15, 0.5, 0.05), V(0.4, 0.3, 0.3)], 0.02, PAL.steelDark),
    line([V(0.6, 0.02, -0.45), V(0.95, 0.01, -0.6)], 0.008, PAL.webbing),
  ];
}
// A pup tent down: two poles, one standing, the ridge sagged to the ground at the other end.
function pupTent(c: number, cd: number): Part[] {
  const L = 0.9, p: Part[] = [];
  p.push(loft([[-L, [[-0.5, 0.02], [0, 0.08], [0.5, 0.02]]], [0, [[-0.48, 0.02], [0, 0.35], [0.48, 0.02]]], [L, [[-0.45, 0.02], [0, 0.72], [0.45, 0.02]]]], c, 0));
  p.push(poly([V(L, 0.02, -0.45), V(L, 0.72, 0), V(L, 0.02, 0.45)], cd, V(1, 0, 0)));
  p.push(line([V(L + 0.02, 0, 0), V(L + 0.02, 0.78, 0)], 0.02, PAL.woodDark), line([V(-L, 0, 0.1), V(-L - 0.25, 0.01, 0.4)], 0.02, PAL.woodDark));
  return p;
}
// A sleeping bag left lying, kicked open at the top, and a rolled mat.
// A sleeping bag left lying, its top kicked open on the lining, a rolled jacket for a pillow.
function bedroll(c: number, lining: number): Part[] {
  return [
    lump(0.5, 0.13, 0.3, c, -0.2, 0, 23),
    flat(0.5, 0.56, lining, 0.5, 0.03, 0.04, 0.1),
    part(box(0.5, 0.025, 0.26), c, 0.52, 0.04, 0.38, 0, 0.25, 0.05),
    part(cyl(0.09, 0.09, 0.45, 5, 'both'), PAL.wool, 0.88, 0.07, -0.02, PI / 2, 0, 0),
  ];
}

// Where they fired from: empty ammunition cans, lids open, by the breach and the front. The
// spent cases themselves were tried and went: at game zoom they are under a pixel and drew
// nothing (the torn bags' sand says it instead).
function brass(): Part[] {
  const p: Part[] = [];
  // Empty ammunition cans, lids open.
  for (const [a, r, ry] of [[205, 3.7, 0.4], [36, 4.0, 1.2]]) {
    const [x, z] = onArc(a * PI / 180, r);
    p.push(...put([bx(0.28, 0.18, 0.12, 0x6e6a48, 0, 0.09, 0), flat(0.25, 0.09, PAL.inkWarm, 0, 0.182, 0), bx(0.28, 0.12, 0.012, darker(0x6e6a48, 0.7), 0, 0.24, -0.07, 0.3, 0, 0)], x, z, ry, M));
  }
  return p;
}

// --- The camp ---------------------------------------------------------------------------------

export function survivorCampModel(open: boolean): Part[] {
  const p: Part[] = [];
  p.push(...yard(open), ...tent(open), ...mouth(open), ...barricade());
  p.push(...put(campfire(), FIRE[0], FIRE[1], 2.2));
  p.push(...put(collapsed(DOME, DOME_D, 11), -1.5, 2.75, 0.5));
  p.push(...put(pupTent(PUP, PUP_D), -2.8, -2.2, 2.6));
  p.push(...put(bedroll(BEDROLL, BEDROLL2), 0.6, 2.5, 0.15));
  p.push(...put(flag(), -1.75, -1.4, 0.4));
  const [sx, sz, sh] = onArc(-12 * PI / 180, R - 0.4);
  p.push(...put(sign(), sx, sz, sh + PI / 2));
  p.push(...brass());
  return p.map(grounded);
}
