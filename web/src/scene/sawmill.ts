import * as THREE from 'three/webgpu';
import { blend, darker, PAL } from './palette';
import { box, cyl, merge, part, type Part } from './util';
import { LOG_LANE, SiteKind } from '../protocol';

// ---- The sawmill: a backwoods lumber mill at the edge of the trees ----
//
// Somebody cut timber here off the forest's edge with a circular saw run off an old engine,
// and stopped. The shed's tin has rusted and slipped, the boards gone the grey-brown of
// weathered wood, sawdust drifted pale under the saw and blown about the yard. A pile of trunks
// waits on its rack, held by two chocks and a chain: knock them away and it goes.
//
// The sim's sites (internal/game/bigsites.go), each a prop `(open) => Part[]` for loot.ts's
// PROPS (scene/bigplaces.ts hands them on), facing +x on y = 0, centred on the site's spot,
// built in metres and brought to tiles at SAWMILL_SCALE (loot.ts's MAN: true size beside a
// survivor). The footprints are the host's solid boxes, half length x half width in tiles:
//   52 Sawmill     the yard, 13 x 9   sawmillProp      its broken gate at +x; dressed by
//                                                     sawmillSite() from wasteland.ts
//   53 MillShed    lootable 2.0 x 1.2  millShedProp(open)
//   54 ToolShed    lootable 0.8 x 0.7  toolShedProp(open)
//   55 LogPile     scenery 1.6 x 0.8   logPileProp(released)  logs along z; let go, they lie
//                                                     in a lane LOG_LANE long from its front
//                                                     along +x (logLane)

// Units a metre: loot.ts's MAN.
export const SAWMILL_SCALE = 0.85;
// The footprints, tiles, half length (x) x half width (z).
export const MILL_HALF: [number, number] = [2.0, 1.2];
export const PILE_HALF: [number, number] = [1.6, 0.8];
export const TOOL_HALF: [number, number] = [0.8, 0.7];

const PI = Math.PI;
const M = 1 / SAWMILL_SCALE; // metres a tile

function hash(i: number, s: number): number {
  let h = Math.imul(i * 374761393 + s * 668265263, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---- Colours ----

// Timber left out for years: grey-brown, silver where the sun has had it, dark in the joints.
const TIMBER = 0x675a46, TIMBER_DARK = 0x4a3f30, SILVER = 0x786c58, SILVER_DARK = 0x5e5444, GAP = 0x241b12;
// Sawn wood: the stacks' faces a warm dun gone grey on top, the ends paler.
// (A sixth under the first build's: the stacks' tops were brighter than any ground in the picture.)
const SAWN = 0x776549, SAWN_TOP = 0x6a6152, SAWN_END = 0x877455, SAWN_DARK = 0x5a4a35, GRIME = 0x4e4430;
// Trunks: bark a shade under the forest's (terrain.ts BARK) as dry, the cut ends pale, rings.
const BARK = 0x52402e, BARK_GREY = 0x5a4a38, BARK_DARK = 0x3c2f22, END = 0x9e8a62, END_PALE = 0xab9670, END_DARK = 0x7c6a4a;
// Fresh-cut ends on the pile's top rows: the one bright thing on it, to catch the eye.
const END_FRESH = 0xbea676;
// Tin, dull, and its rust.
const TIN = 0x524836, TIN_DARK = 0x433a2c, TIN_PALE = 0x5a4e3a, RUST = PAL.rust, RUST_DARK = 0x5a3220, RUST_PALE = 0x8a5a34;
// Sawdust: the palest thing in the yard, as the picture's band colour gone to dust.
const DUST = 0x8f7e58, DUST_DARK = 0x76674a, DUST_OLD = 0x685c40;
const STEEL = PAL.steel, STEEL_LIT = PAL.steelLit, IRON = PAL.steelDark, INK = PAL.inkWarm;
// The engine's paint: a dark green gone to dust, and the chocks' faded safety orange.
const ENGINE = 0x4a5038, ENGINE_DARK = darker(ENGINE, 0.7);
const CHOCK = blend(PAL.capOrange, 0x7a6a4a, 0.08), CHOCK_DARK = darker(CHOCK, 0.68);
const BRASS = 0x9a8248, CHAIN = 0x5e5a4e;
// The saw blade: steel gone olive with the years, its toothed rim the lighter for the wear.
const BLADE_RIM = 0x86846a, BLADE_FACE = 0x5e5c4a;
const DIRT = 0x4e4128, DIRT_DARK = 0x3e3322, LITTER = 0x5a4630;
// Trodden yard: the ground's own dark, a little browner.
const TROD = blend(PAL.groundDark, DIRT, 0.5), TROD_DARK = blend(PAL.groundDamp, DIRT_DARK, 0.5);

// ---- Building blocks ----

const bx = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => part(box(w, h, d), c, x, y, z, rx, ry, rz);
// A low heap (sawdust): the top of an icosahedron squashed, its underside in the ground.
const mound = (r: number, c: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0) => part(new THREE.IcosahedronGeometry(r, 0), c, x, y, z, 0, ry, 0, sx, sy, sz);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// A square bar from a to b, t thick (t2 across).
function rod(a: number[], b: number[], t: number, c: number, t2 = t): Part {
  const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
  const g = box(len, t, t2);
  g.applyMatrix4(new THREE.Matrix4().compose(V((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), d.normalize()), V(1, 1, 1)));
  return { geo: g, color: c };
}
// A thin line from a to b: a three-sided strip, its flat side up (chain, cable, belt), 6
// triangles.
function wire(a: number[], b: number[], t: number, c: number): Part {
  const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
  const g = new THREE.CylinderGeometry(t, t, len, 3, 1, true);
  g.rotateY(PI / 6);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return { geo: g, color: c };
}
function wires(pts: number[][], t: number, c: number): Part[] {
  const ps: Part[] = [];
  for (let i = 1; i < pts.length; i++) ps.push(wire(pts[i - 1], pts[i], t, c));
  return ps;
}
// A round pole from a to b, open ended.
function pole(a: number[], b: number[], r: number, c: number, seg = 5, r2 = r): Part {
  const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.CylinderGeometry(r2, r, d.length(), seg, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return { geo: g, color: c };
}
// Parts built round their own origin, moved as one.
function moved(ps: Part[], x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): Part[] {
  const m = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), V(1, 1, 1));
  for (const p of ps) p.geo.applyMatrix4(m);
  return ps;
}
// A side-on outline, (x, y) pairs, pushed out w across z about z.
function slab(pts: number[], w: number, c: number, z = 0): Part {
  const s = new THREE.Shape();
  s.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) s.lineTo(pts[i], pts[i + 1]);
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 1 });
  g.deleteAttribute('uv');
  g.translate(0, 0, z - w / 2);
  return { geo: g, color: c };
}
// A flat patch lying on the ground, seg triangles.
function spot(r: number, c: number, x: number, y: number, z: number, sx = 1, sz = 1, seg = 7, ry = 0): Part {
  const g = new THREE.CircleGeometry(r, seg);
  g.rotateX(-PI / 2);
  return part(g, c, x, y, z, 0, ry, 0, sx, 1, sz);
}
// A flat face w by h standing up, facing +z turned by ry (PI / 2 faces +x), two triangles.
function face(w: number, h: number, c: number, x: number, y: number, z: number, ry = 0): Part {
  return part(new THREE.PlaneGeometry(w, h), c, x, y, z, 0, ry, 0);
}
// A flat face lying flat, facing up, two triangles.
function flat(w: number, d: number, c: number, x: number, y: number, z: number, ry = 0): Part {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-PI / 2);
  return part(g, c, x, y, z, 0, ry, 0);
}
// A trunk lying along x, len long: a prism of seg sides, its cut ends pale (a dark heart on
// some). ends: which ends show; body: false for one buried in a pile, only its ends showing.
function log(len: number, r: number, x: number, y: number, z: number, ry = 0, c = BARK, end = END, seg = 6, ends: 'both' | 'plus' | 'none' = 'both', heart = false, body = true): Part[] {
  const ps = body ? [part(new THREE.CylinderGeometry(r, r, len, seg, 1, true), c, 0, 0, 0, PI / 6, 0, PI / 2)] : [];
  for (const s of ends === 'both' ? [1, -1] : ends === 'plus' ? [1] : []) {
    ps.push(part(new THREE.CircleGeometry(r * 0.97, seg), end, s * len / 2, 0, 0, PI / 6, s * PI / 2, 0));
    if (heart) ps.push(part(new THREE.CircleGeometry(r * 0.38, 4), END_DARK, s * (len / 2 + 0.004), 0, 0, 0.4, s * PI / 2, 0));
  }
  return moved(ps, x, y, z, ry);
}

// ==== The mill shed, in metres: 4.7 by 2.8 m ====
//
// An open-sided pole shed under a lean-to roof of corrugated tin, high at the front (+z, the
// camera's side at yaw 0) and falling to the back, so the camera looks in under its front eave;
// boards on the back (-z) and the engine's end (-x) to the waist. Inside, the saw bench with
// its big blade standing up out of it, belted to a stationary engine at the -x end; beside the
// bench the carriage's rails run the shed's length and out the +x end, the carriage standing
// out there in the open with a trunk dogged on it, the first slab off it lying by. Sawdust
// drifts pale under the bench and out of the front; boards lean on the back wall. Some of the
// roof's sheets have rusted through or come off, so the blade shows from above too.

const SX0 = -2.3, SX1 = 0.75, SZ = 1.22, S_FRONT = 2.55, S_BACK = 1.95, S_OVER = 0.08;
// The roof: how far it runs either side of the middle, its pitch, its height at z (under the
// tin).
const RW = SZ + S_OVER, R_PITCH = Math.atan2(S_FRONT - S_BACK, 2 * SZ);
const roofY = (z: number) => S_BACK + (S_FRONT - S_BACK) * (z + SZ) / (2 * SZ);
// The bench and the blade.
const BENCH_X = -0.75, BENCH_Z = -0.25, BENCH_Y = 0.82, BLADE_Z = 0.12, BLADE_R = 0.56, BLADE_Y = 0.92;
// The carriage's rails, either side of z = RAIL_Z.
const RAIL_Z = 0.62, RAIL_G = 0.36, RAIL_X0 = -2.15, RAIL_X1 = 2.3;

// A piece of the roof, xa to xb along, t0 to t1 of the way from its front edge to its back,
// lifted `out`: a sheet th thick, or a face on it (rust, a rib).
function sheet(xa: number, xb: number, t0: number, t1: number, c: number, out = 0, th = 0.03, isFace = false): Part {
  const len = 2 * RW / Math.cos(R_PITCH), tm = (t0 + t1) / 2, z = RW - tm * 2 * RW;
  const o = out + th / 2 + 0.1, y = roofY(z) + o * Math.cos(R_PITCH), zz = z - o * Math.sin(R_PITCH);
  const geo = isFace ? new THREE.PlaneGeometry(xb - xa, len * (t1 - t0)).rotateX(-PI / 2) : box(xb - xa, th, len * (t1 - t0));
  return part(geo, c, (xa + xb) / 2, y, zz, -R_PITCH, 0, 0);
}

// The saw blade: a disc with teeth, standing in the xy plane, both faces drawn.
function blade(r: number, teeth: number, c: number): Part[] {
  const sh = new THREE.Shape();
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * 2 * PI, a1 = ((i + 0.62) / teeth) * 2 * PI;
    const p0 = [Math.cos(a0) * (r - 0.045), Math.sin(a0) * (r - 0.045)], p1 = [Math.cos(a1) * r, Math.sin(a1) * r];
    if (i === 0) sh.moveTo(p0[0], p0[1]); else sh.lineTo(p0[0], p0[1]);
    sh.lineTo(p1[0], p1[1]);
  }
  const front = new THREE.ShapeGeometry(sh, 1), back = front.clone();
  back.rotateY(PI);
  front.translate(0, 0, 0.006); back.translate(0, 0, -0.006);
  front.deleteAttribute('uv'); back.deleteAttribute('uv');
  return [{ geo: front, color: c }, { geo: back, color: darker(c, 0.85) }];
}

function millShed(open: boolean): Part[] {
  const p: Part[] = [];
  const mx = (SX0 + SX1) / 2, L = SX1 - SX0;
  // The ground: trodden earth over the whole box, sawdust drifted out of the front and under
  // the bench, the old dark of oil by the engine.
  p.push(spot(2.6, TROD, -0.2, 0.004, 0, 1.0, 0.62, 12));
  p.push(spot(1.1, DUST_OLD, -0.6, 0.007, 0.55, 1.5, 0.75, 8, 0.2), spot(1.0, DUST_DARK, BENCH_X + 0.1, 0.009, 0.15, 1.6, 0.85, 7), spot(0.75, DUST, BENCH_X + 0.15, 0.01, 0.1, 1.4, 0.8, 7));
  p.push(spot(0.5, DUST_DARK, 0.3, 0.008, 1.05, 1.6, 0.6, 6, 0.4), spot(0.45, DIRT_DARK, -1.75, 0.009, -0.55, 1.1, 0.8, 6));

  // The frame: three bents of posts, tall at the front and short at the back, plates along
  // both eaves, a rafter over each bent, knee braces at the front's end posts.
  const PX = [SX0 + 0.08, -1.5, SX1 - 0.08];
  for (const x of PX) for (const s of [1, -1]) {
    const h = s > 0 ? S_FRONT : S_BACK;
    p.push(bx(0.15, h, 0.15, s > 0 ? TIMBER : TIMBER_DARK, x, h / 2, s * SZ));
    if (s > 0 && x !== PX[1]) p.push(rod([x, h - 0.55, SZ], [x + (x < 0 ? 0.55 : -0.55), h - 0.06, SZ], 0.08, TIMBER_DARK));
  }
  for (const s of [1, -1]) p.push(bx(L + 0.1, 0.16, 0.16, s > 0 ? SILVER_DARK : TIMBER_DARK, mx, (s > 0 ? S_FRONT : S_BACK) + 0.02, s * SZ));
  for (const x of PX) p.push(rod([x, roofY(-RW) + 0.05, -RW], [x, roofY(RW) + 0.05, RW], 0.1, TIMBER_DARK, 0.08));
  // The fascia board along the front edge, under the tin's lip.
  p.push(bx(L + 0.3, 0.16, 0.04, SILVER_DARK, mx, roofY(RW) + 0.02, RW + 0.01));

  // The back and the engine's end boarded to the waist, the boards weathered unevenly, a few
  // fallen out; posts' feet on flat stones.
  const WALL_H = 1.25;
  p.push(bx(L - 0.2, WALL_H, 0.05, SILVER_DARK, mx, WALL_H / 2, -SZ + 0.02));
  p.push(bx(0.05, WALL_H, 2 * SZ - 0.15, SILVER_DARK, SX0 + 0.02, WALL_H / 2, 0));
  let n = 0;
  for (let x = SX0 + 0.25; x < SX1 - 0.2; x += 0.24, n++) {
    const h = hash(n, 3);
    if (h < 0.35) p.push(face(0.2, WALL_H - 0.04, h < 0.15 ? SILVER : TIMBER, x, WALL_H / 2, -SZ + 0.048));
    else if (h < 0.42) p.push(face(0.18, WALL_H * 0.6, GAP, x, WALL_H * 0.3 + 0.1, -SZ + 0.05));
    else p.push(face(0.025, WALL_H - 0.04, GAP, x + 0.1, WALL_H / 2, -SZ + 0.049));
  }
  for (let z = -SZ + 0.25; z < SZ - 0.1; z += 0.24, n++) {
    const h = hash(n, 3);
    if (h < 0.3) p.push(face(0.2, WALL_H - 0.04, SILVER, SX0 + 0.048, WALL_H / 2, z, PI / 2));
    else p.push(face(0.025, WALL_H - 0.04, GAP, SX0 + 0.049, WALL_H / 2, z + 0.1, PI / 2));
  }
  // A rail along the top of the boards; a board knocked out lying at the foot.
  p.push(bx(L - 0.2, 0.06, 0.09, TIMBER_DARK, mx, WALL_H + 0.03, -SZ + 0.02));
  p.push(bx(1.2, 0.03, 0.18, SILVER, -0.2, 0.02, -SZ - 0.25, 0, 0.3, 0));

  // The roof: corrugated sheets, rusted to different depths; over the bench the front half
  // of the sheet is gone, so the blade shows from above.
  const xs = [SX0 - 0.06, -1.45, -0.05, SX1 + 0.06];
  const shades = [TIN, TIN_DARK, TIN_PALE];
  for (let i = 0; i < xs.length - 1; i++) {
    const xa = xs[i], xb = xs[i + 1], c = shades[i % shades.length];
    // Over the bench the front half is gone; the end sheet's front edge rusted ragged back.
    const t0 = i === 1 ? 0.5 : i === 0 ? 0.1 : 0;
    p.push(sheet(xa + 0.01, xb - 0.01, t0, 1, i === 1 ? RUST_DARK : c));
    // Ribs: lines down the slope, and rust eaten in from the edges where the water sits.
    for (const f of [0.25, 0.5, 0.75]) p.push(sheet(xa + (xb - xa) * f - 0.012, xa + (xb - xa) * f + 0.012, t0, 1, darker(c, 0.82), 0.031, 0, true));
    // Rust in patches of any size anywhere, more of it low on the slope where the wet sits.
    if (i === 1) continue;
    const np = 2 + Math.floor(hash(i, 12) * 3);
    for (let j = 0; j < np; j++) {
      const h = hash(i * 7 + j, 9), w = 0.15 + hash(i * 7 + j, 10) * (j ? 0.45 : 0.8), x0 = xa + 0.04 + hash(i * 7 + j, 11) * (xb - xa - w - 0.08);
      const ta = t0 + hash(i * 7 + j, 8) * (1 - t0) * 0.85, tb = Math.min(1, ta + 0.08 + h * 0.35);
      p.push(sheet(x0, x0 + w, ta, tb, blend(h < 0.5 ? RUST_DARK : RUST, c, 0.25 + h * 0.3), 0.032 + j * 0.0005, 0, true));
    }
  }
  // The sheets that came off: one leant on the end post, one flat in the dust in front.
  p.push(bx(0.03, 1.5, 0.7, RUST_DARK, SX0 - 0.2, 0.72, SZ - 0.3, 0, 0, -0.14));
  p.push(bx(1.3, 0.025, 0.66, blend(RUST, TIN, 0.4), -1.0, 0.015, SZ + 0.55, 0, 0.25, 0.02));

  // The saw bench: a heavy timber table on four legs, the blade standing up through its top
  // near the carriage's side, the arbor's housing under, a pulley and the belt to the engine.
  const BL = 1.9, BW = 0.8;
  p.push(bx(BL, 0.08, BW, SAWN_DARK, BENCH_X, BENCH_Y, BENCH_Z));
  p.push(bx(BL - 0.1, 0.012, BW - 0.1, DUST_DARK, BENCH_X, BENCH_Y + 0.045, BENCH_Z, 0, 0, 0));
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) p.push(bx(0.12, BENCH_Y - 0.04, 0.12, TIMBER_DARK, BENCH_X + dx * (BL / 2 - 0.12), (BENCH_Y - 0.04) / 2, BENCH_Z + dz * (BW / 2 - 0.1)));
  p.push(bx(BL - 0.3, 0.1, 0.08, TIMBER_DARK, BENCH_X, 0.25, BENCH_Z + BW / 2 - 0.1), bx(0.5, 0.36, 0.3, IRON, BENCH_X, 0.55, BENCH_Z + 0.05));
  p.push(...moved(blade(BLADE_R, 16, BLADE_RIM), BENCH_X, BLADE_Y, BLADE_Z));
  // The blade's face: a rust bloom, the bright gullet ring dulled, the hub and collar.
  p.push(part(new THREE.CircleGeometry(BLADE_R * 0.78, 10), BLADE_FACE, BENCH_X, BLADE_Y, BLADE_Z + 0.008));
  p.push(part(new THREE.CircleGeometry(0.2, 6), RUST, BENCH_X + 0.12, BLADE_Y + 0.14, BLADE_Z + 0.01));
  p.push(part(cyl(0.08, 0.08, 0.1, 6, 'top'), IRON, BENCH_X, BLADE_Y, BLADE_Z - 0.02, PI / 2, 0, 0));
  // The arbor through to a pulley on the far side; a guard bracket.
  p.push(part(cyl(0.035, 0.035, 0.5, 5, 'none'), IRON, BENCH_X, BLADE_Y, BLADE_Z - 0.3, PI / 2, 0, 0));
  p.push(part(cyl(0.17, 0.17, 0.12, 8, 'both'), IRON, BENCH_X, BLADE_Y, BENCH_Z - BW / 2 - 0.12, PI / 2, 0, 0));
  p.push(rod([BENCH_X - BLADE_R - 0.15, BENCH_Y, BLADE_Z - 0.06], [BENCH_X - 0.15, BLADE_Y + BLADE_R + 0.12, BLADE_Z - 0.06], 0.04, RUST_DARK));
  // The stationary engine at the back end: a block on a timber bed, a flywheel, a fuel tank
  // and a stack; its flat belt to the saw's pulley, slack.
  const EX = -1.85, EZ = -0.62;
  p.push(bx(0.9, 0.18, 0.55, TIMBER_DARK, EX, 0.09, EZ));
  p.push(bx(0.62, 0.48, 0.38, ENGINE, EX, 0.42, EZ), bx(0.5, 0.2, 0.3, ENGINE_DARK, EX - 0.02, 0.76, EZ));
  p.push(bx(0.22, 0.14, 0.24, ENGINE, EX + 0.08, 0.92, EZ), bx(0.3, 0.12, 0.3, RUST_DARK, EX - 0.18, 0.18 + 0.38, EZ + 0.02));
  p.push(part(cyl(0.3, 0.3, 0.08, 8, 'top'), IRON, EX + 0.12, 0.5, EZ - 0.3, PI / 2, 0, 0));
  p.push(part(cyl(0.16, 0.16, 0.2, 6, 'top'), RUST, EX + 0.35, 0.5, EZ + 0.3, PI / 2, 0, 0));
  p.push(part(cyl(0.035, 0.035, 0.7, 4, 'none'), IRON, EX - 0.1, 1.2, EZ - 0.05), part(cyl(0.06, 0.04, 0.12, 5, 'top'), RUST_DARK, EX - 0.1, 1.58, EZ - 0.05));
  p.push(part(cyl(0.12, 0.12, 0.42, 7, 'both'), ENGINE_DARK, EX - 0.15, 1.05, EZ + 0.12, 0, 0, PI / 2));
  const pz = BENCH_Z - BW / 2 - 0.12;
  p.push(...wires([[EX + 0.35, 0.66, EZ + 0.3], [BENCH_X - 0.4, 1.0, pz + 0.05], [BENCH_X, BLADE_Y + 0.17, pz]], 0.025, PAL.leatherDark));
  p.push(...wires([[EX + 0.35, 0.34, EZ + 0.3], [BENCH_X - 0.5, 0.62, pz + 0.04], [BENCH_X, BLADE_Y - 0.17, pz]], 0.025, PAL.leatherDark));

  // The carriage's rails on sleepers, the length of the shed and out of its +x end.
  for (let x = RAIL_X0 + 0.15, k = 0; x < RAIL_X1; x += 0.75, k++) p.push(bx(0.16, 0.08, RAIL_G * 2 + 0.36, k % 3 ? TIMBER_DARK : SAWN_DARK, x, 0.04, RAIL_Z, 0, (hash(k, 11) - 0.5) * 0.08, 0));
  for (const s of [1, -1]) {
    p.push(bx(RAIL_X1 - RAIL_X0, 0.06, 0.06, RUST_DARK, (RAIL_X0 + RAIL_X1) / 2, 0.11, RAIL_Z + s * RAIL_G));
    p.push(flat(RAIL_X1 - RAIL_X0, 0.03, STEEL, (RAIL_X0 + RAIL_X1) / 2, 0.141, RAIL_Z + s * RAIL_G));
  }
  // The carriage: a timber deck on four small iron wheels, two head blocks with their dogs
  // biting the trunk, out past the eave in the open (pulled into the shed once searched, the
  // trunk gone through the saw and lying as boards).
  const CX = open ? -0.15 : 1.15, CL = 2.0;
  p.push(bx(CL, 0.1, RAIL_G * 2 + 0.24, SAWN_DARK, CX, 0.34, RAIL_Z));
  p.push(bx(CL, 0.14, 0.1, TIMBER_DARK, CX, 0.22, RAIL_Z + RAIL_G), bx(CL, 0.14, 0.1, TIMBER_DARK, CX, 0.22, RAIL_Z - RAIL_G));
  for (const dx of [-1, 1]) for (const s of [1, -1]) p.push(part(cyl(0.11, 0.11, 0.05, 5, s > 0 ? 'top' : 'bottom'), IRON, CX + dx * (CL / 2 - 0.25), 0.2, RAIL_Z + s * (RAIL_G + 0.06), PI / 2, 0, 0));
  for (const dx of [-0.6, 0.6]) {
    p.push(bx(0.16, 0.22, RAIL_G * 2 + 0.1, TIMBER, CX + dx, 0.5, RAIL_Z));
    p.push(bx(0.12, 0.45, 0.1, IRON, CX + dx, 0.68, RAIL_Z - RAIL_G + 0.05));
    p.push(rod([CX + dx, 0.86, RAIL_Z - RAIL_G + 0.08], [CX + dx, 0.78, RAIL_Z - 0.05], 0.04, STEEL));
  }
  if (!open) {
    // The trunk dogged on the head blocks, a slab already off its near side.
    p.push(...log(CL + 0.25, 0.3, CX + 0.1, 0.92, RAIL_Z + 0.02, 0, BARK, END, 7, 'both', true));
    p.push(bx(CL + 0.25, 0.42, 0.02, SAWN, CX + 0.1, 0.92, RAIL_Z - 0.27));
    // The slab off it, bark down, lying in the dust.
    p.push(bx(1.9, 0.07, 0.3, BARK_GREY, 1.0, 0.035, 1.18, 0, 0.12, 0), flat(1.85, 0.24, SAWN, 1.0, 0.072, 1.18, 0.12));
  } else {
    // Searched: the trunk run through, its boards on the deck and the bark slabs dropped.
    for (let i = 0; i < 4; i++) p.push(bx(CL + 0.2, 0.05, 0.24, i % 2 ? SAWN_END : END, CX + 0.05, 0.42 + i * 0.055, RAIL_Z + (hash(i, 13) - 0.5) * 0.08, 0, (hash(i, 14) - 0.5) * 0.04, 0));
    p.push(bx(1.9, 0.07, 0.3, BARK_GREY, 1.4, 0.035, 0.9, 0, 0.32, 0), bx(1.7, 0.07, 0.28, BARK, 1.6, 0.035, 0.3, 0, -0.2, 0));
  }

  // Under the roof: boards leaning on the back wall, a short stack, a slab heap, a can.
  for (let i = 0; i < 4; i++) p.push(bx(0.2, 1.6, 0.035, i % 2 ? SAWN_END : SAWN, -0.15 + i * 0.22, 0.8, -SZ + 0.2, -0.2, 0, (hash(i, 15) - 0.5) * 0.05));
  for (let i = 0; i < 3; i++) p.push(bx(2.0, 0.06, 0.62 - i * 0.04, i % 2 ? SAWN_TOP : SAWN, -0.4 + i * 0.03, 0.03 + i * 0.06, -0.78 + 0.12, 0, 0.03 * i, 0));
  // Sawdust heaped under the blade.
  p.push(mound(0.42, DUST, BENCH_X + 0.15, 0.03, BLADE_Z + 0.12, 1.5, 0.35, 0.9, 0.4), mound(0.3, DUST_DARK, BENCH_X - 0.4, 0.02, BLADE_Z - 0.1, 1.3, 0.3, 1, 1.1));
  p.push(part(cyl(0.11, 0.11, 0.32, 6, 'top'), RUST, -2.0, 0.16, 0.85));
  return p;
}

// Parts in metres brought to tiles.
function tiles(ps: Part[]): Part[] {
  for (const q of ps) q.geo.scale(SAWMILL_SCALE, SAWMILL_SCALE, SAWMILL_SCALE);
  return ps;
}

export function millShedProp(open: boolean): Part[] { return tiles(millShed(open)); }

// ==== The log pile, in metres: 3.76 by 1.88 m ====
//
// Trunks cut to length (about 1.75 m, across z) stacked seven high on three skids, so the
// camera at yaw 0 looks at their cut ends. The back steps down like a stair against two stakes;
// the front goes up near sheer, every other row a half log proud of the one under it, and the
// top log sits out on one shoulder: the weight is all forward. The front bottom trunk has rolled
// against two big wedge chocks in faded safety orange, leaving a gap behind it; a chain runs from
// each stake over the top and hangs down the front, the near one drawn up by a binder with its
// red lever. Released: the stakes and skids bare but for the trunks that stayed, the chocks
// knocked out and tumbled, the chains slack, the earth churned where the pile went.

const PILE_ROWS = [7, 6, 6, 5, 5, 4, 4];
const PR = 0.235, PSP = 0.49, PLEN = 1.72, SKID_Y = 0.22, PROW = PSP * 0.87;
const PX0 = -1.62; // the bottom row's first trunk
const pileX = (row: number, k: number) => PX0 + k * PSP + row * PSP / 2;
const pileY = (row: number) => SKID_Y + PR + row * PROW;

// A chain hung from a to b, sagging `sag` at its middle, in n links of line.
function sagged(a: number[], b: number[], sag: number, n = 3): number[][] {
  const pts: number[][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]);
  }
  return pts;
}

function pileSkids(): Part[] {
  const p: Part[] = [];
  for (const z of [-0.62, 0, 0.62]) p.push(bx(3.7, 0.2, 0.2, TIMBER, -0.05, 0.11, z));
  return p;
}

function pileTrunk(i: number, row: number, k: number, dx = 0, ends: 'both' | 'plus' = 'both', body = true): Part[] {
  const r = PR * (0.88 + hash(i, 1) * 0.22), len = PLEN * (0.93 + hash(i, 2) * 0.07);
  const c = hash(i, 3) < 0.3 ? BARK_GREY : hash(i, 3) < 0.45 ? BARK_DARK : BARK;
  const e = row >= PILE_ROWS.length - 2 ? END_FRESH : hash(i, 4) < 0.3 ? END_PALE : hash(i, 4) < 0.5 ? END_DARK : END;
  return log(len, r, pileX(row, k) + dx, pileY(row), (hash(i, 5) - 0.5) * 0.1, PI / 2, c, e, 6, ends, hash(i, 6) < 0.35, body);
}

// A wedge chock, its tall face to -x, at (x, z) on the skids.
function chock(): Part {
  return slab([0, 0, 0.44, 0, 0, 0.42], 0.36, CHOCK);
}

function logPile(chocked: boolean): Part[] {
  const p: Part[] = [];
  // Bark and chips about its foot.
  p.push(spot(1.9, LITTER, 0.15, 0.004, 0, 1.08, 0.62, 9));
  p.push(...pileSkids());
  const last = PILE_ROWS.length - 1, gapX = 0.08;
  const front = pileX(0, PILE_ROWS[0] - 1) + gapX + PR; // the front trunk's +x side
  if (chocked) {
    let i = 0;
    PILE_ROWS.forEach((n, row) => {
      for (let k = 0; k < n; k++) {
        // The front bottom trunk rolled up against the chocks; the top one out on its shoulder.
        const dx = row === 0 && k === n - 1 ? gapX : row === last && k === n - 1 ? 0.06 : 0;
        // A trunk inside the pile shows only its ends: its bark is the core's.
        const inside = row > 0 && row < last && k > 0 && k < n - 1;
        p.push(...pileTrunk(i++, row, k, dx, 'both', !inside));
      }
    });
    // The core: one dark prism through the outer trunks' middles, seen in the gaps between the
    // ends.
    const core: number[] = [];
    PILE_ROWS.forEach((n, row) => core.push(pileX(row, n - 1), pileY(row)));
    for (let row = last; row >= 0; row--) core.push(pileX(row, 0), pileY(row));
    p.push(slab(core, PLEN * 0.86, GAP));
    // The chocks, against the front trunk on the outer skids, with their nailed cleats.
    for (const z of [-0.62, 0.62]) {
      const c = chock();
      c.geo.rotateZ(-0.06).translate(front - 0.03, SKID_Y, z);
      p.push(c, bx(0.08, 0.08, 0.38, CHOCK_DARK, front + 0.42, SKID_Y + 0.04, z));
    }
    // The chains. The far one laid over the top row, dipping between the logs, and hanging
    // down the front against the logs that stand out, to its chock. The near one hung across
    // the cut ends in a deep sag from the top log to the binder at the front, drawn up by its
    // red lever, the tail looped off it and down to the near chock.
    const topY = pileY(last) + PR + 0.03, nTop = PILE_ROWS[last];
    {
      const z = -0.5, path: number[][] = [[pileX(last, 0) - PR * 0.8, pileY(last) + PR * 0.6, z], [pileX(last, 0), topY, z]];
      for (let k = 1; k < nTop; k++) {
        const x0 = pileX(last, k - 1), x1 = pileX(last, k) + (k === nTop - 1 ? 0.06 : 0);
        path.push([(x0 + x1) / 2, topY - 0.07, z], [x1, topY, z]);
      }
      path.push([pileX(last, nTop - 1) + 0.06 + PR * 0.8, pileY(last) + PR * 0.6, z]);
      for (let row = last - 2; row >= 0; row -= 2) {
        const x = pileX(row, PILE_ROWS[row] - 1) + (row === 0 ? gapX : 0) + PR + 0.03;
        path.push([x - 0.06, pileY(row + 1), z], [x, pileY(row), z]);
      }
      path.push([front + 0.12, SKID_Y + 0.3, z]);
      p.push(...wires(path, 0.04, CHAIN));
    }
    const zf = PLEN / 2 + 0.06, by = pileY(2), bxx = front + 0.08;
    p.push(...wires(sagged([pileX(last, 1), topY, zf - 0.1], [bxx, by + 0.22, zf], 0.75, 7), 0.045, CHAIN));
    p.push(bx(0.13, 0.38, 0.13, IRON, bxx, by, zf), rod([bxx, by + 0.1, zf + 0.02], [bxx + 0.5, by + 0.46, zf + 0.1], 0.07, PAL.medRed));
    p.push(...wires([[bxx, by - 0.19, zf], [front + 0.06, SKID_Y + 0.25, 0.62]], 0.045, CHAIN));
    p.push(...wires(sagged([bxx + 0.05, by - 0.08, zf + 0.04], [bxx + 0.1, by + 0.08, zf + 0.12], 0.5, 4), 0.035, CHAIN));
  } else {
    // The trunks that stayed: two at the back, one rolled askew across the skids, one half off
    // the front, its end down in the dirt.
    p.push(...pileTrunk(0, 0, 0), ...pileTrunk(1, 0, 1), ...pileTrunk(2, 1, 0));
    p.push(...log(PLEN * 0.96, PR * 0.95, -0.2, SKID_Y + PR * 0.95, 0.05, PI / 2 - 0.22, BARK_GREY, END, 6));
    p.push(...moved(log(PLEN * 0.9, PR, 0, 0, 0, PI / 2, BARK, END_PALE, 6), 1.8, PR, -0.1, -0.35));
    // The chocks knocked out, tumbled over at the front.
    const c1 = chock(), c2 = chock();
    c1.geo.rotateZ(-PI / 2 - 0.2).rotateY(0.7).translate(2.0, 0.36, -0.7);
    c2.geo.rotateY(2.5).translate(2.1, 0, 0.75);
    p.push(c1, c2);
    // The chains slack off the stakes' heads to the ground, and trailing off the front.
    for (const [z, k] of [[-0.5, 0], [0.5, 1]]) {
      p.push(...wires([[-1.4, SKID_Y + 0.1, z], [-1.95, 0.02, z + 0.15], [-1.0, 0.02, z + 0.4 * (k ? -1 : 1)], [-0.4, 0.24, z + 0.2]], 0.04, CHAIN));
      p.push(...wires([[1.55, SKID_Y + 0.1, z], [1.75, 0.02, z + 0.1], [1.65, 0.02, z + 0.4 * (k ? -1 : 1)], [2.0, 0.02, z + 0.2]], 0.04, CHAIN));
    }
    p.push(rod([1.85, 0.03, 0.15], [2.3, 0.03, -0.05], 0.06, PAL.medRed));
    // The ground churned off the front where the pile went over, and the bark it left.
    p.push(spot(0.9, DIRT_DARK, 1.6, 0.006, 0, 1.0, 1.0, 7));
    for (const z of [-0.55, 0, 0.6]) p.push(flat(1.4, 0.13, GAP, 1.75, 0.008, z + 0.05, 0.05));
    for (let i = 0; i < 8; i++) p.push(flat(0.22, 0.08, BARK_DARK, -1 + hash(i, 21) * 3.2, i < 5 ? 0.24 : 0.01, (hash(i, 22) - 0.5) * 1.4, hash(i, 23) * 3));
  }
  return p;
}

// The pile; searched (let go), the rack left and its trunks down the lane from its front.
export function logPileProp(released: boolean): Part[] {
  return tiles(released ? [...logPile(false), ...moved(logLane(7, LOG_LANE), PILE_HALF[0] * M, 0, 0)] : logPile(true));
}

// A trunk split down its length, lying flat side up along z: the pale face, the bark round.
function halfLog(len: number, r: number): Part[] {
  const g = new THREE.CylinderGeometry(r, r, len, 5, 1, true, PI / 2, PI);
  g.rotateX(-PI / 2);
  const ps = [part(g, BARK, 0, r * 0.75, 0), flat(2 * r, len, SAWN, 0, r * 0.75 + 0.002, 0)];
  for (const sg of [1, -1]) ps.push(part(new THREE.CircleGeometry(r * 0.97, 5, PI, PI), END, 0, r * 0.75, sg * (len / 2 + 0.002), 0, sg > 0 ? 0 : PI, 0));
  return ps;
}

// The released pile's trunks at rest in a lane `len` tiles long (along +x from x = 0, its
// start at the pile's front) and `width` tiles across (centred on z = 0): a jumble where they
// came off (none ridden up: figures walk through), then running out singly and in pairs, short and long, a couple split, slewed every
// way, one turned to lie along the run; the ground churned at the start and scored by their
// rolling all the way out. Parts in metres, drawn at SAWMILL_SCALE like the props; seeded, so
// the page draws the same lane every time.
export function logLane(seed: number, len = 8, width = 1.6): Part[] {
  const p: Part[] = [];
  const L = len * M, W = width * M;
  // Churned ground off the pile's front, and the roll marks running out from it.
  p.push(spot(1.0, DIRT_DARK, 0.7, 0.005, 0, 1.4, 0.95, 7), spot(0.7, TROD_DARK, 1.9, 0.006, (hash(seed, 1) - 0.5) * 0.6, 1.5, 0.9, 6, 0.4));
  for (let i = 0; i < 5; i++) {
    const z = (i / 4 - 0.5) * W * 0.75 + (hash(seed, i * 3) - 0.5) * 0.2, l = L * (0.35 + hash(seed, i * 3 + 1) * 0.5);
    p.push(flat(l, 0.09, i % 2 ? DIRT_DARK : GAP, l / 2 + 0.2, 0.007 + i * 0.0003, z, (hash(seed, i + 30) - 0.5) * 0.12));
  }
  const n = 14;
  let x = 0.3;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1), h = (k: number) => hash(seed, i + k);
    const r = PR * (0.78 + h(90) * 0.36), lenL = PLEN * (u < 0.3 ? 0.85 + h(110) * 0.15 : 0.5 + h(110) * 0.5);
    const sign = h(120) < 0.5 ? -1 : 1;
    // One turned to lie along the run; the rest slewed, the more the further they went.
    const turn = i === 9 ? sign * (PI / 2 - 0.25) : sign * (0.1 + h(130) * (0.3 + u * 1.1));
    // All down on the ground (the sim lets figures walk through the lane: nothing ridden up
    // past the knee), a step between most of them.
    const y = r;
    let lx = x;
    const z = (h(70) - 0.5) * Math.max(0, W - lenL * Math.abs(Math.cos(turn))) * 0.8;
    {
      // Close at the start, then in pairs and with long gaps between.
      const g = h(150);
      x += 2 * r + (u < 0.3 ? 0.12 + g * 0.2 : g < 0.3 ? g * 0.1 : (0.3 + g * 1.4) * (L / 9.4));
    }
    if (lx > L - 0.4) lx = L - 0.4 - h(170) * 1.5;
    if (u > 0.3 && h(240) < 0.2) { p.push(...moved(halfLog(lenL, r), lx, 0, z, turn)); continue; }
    const c = [BARK, BARK_GREY, BARK_DARK, BARK][Math.floor(h(190) * 4)];
    p.push(...log(lenL, r, lx, y, z, PI / 2 + turn, c, h(210) < 0.15 ? END_PALE : h(210) < 0.45 ? END_DARK : END, 6, 'both', h(230) < 0.3));
  }
  for (let i = 0; i < 8; i++) p.push(flat(0.25, 0.09, BARK_DARK, hash(seed, i + 250) * L * (i < 4 ? 0.3 : 1), 0.008, (hash(seed, i + 270) - 0.5) * W, hash(seed, i + 290) * 3));
  return p;
}

// ==== The tool shed, in metres: 1.9 by 1.65 m ====
//
// A plank lean-to, its roof falling to the front (+z) and patched with a rusted sheet, its door
// on the +x end hung on strap hinges and padlocked through a hasp (stood ajar once searched),
// a Z-brace across it. By the door the chopping block with the axe sunk in it, split pieces
// and chips round it.

const TX0 = -0.9, TX1 = 0.42, TZ = 0.66, T_HI = 2.05, T_LO = 1.62;

function toolShed(open: boolean): Part[] {
  const p: Part[] = [];
  const mx = (TX0 + TX1) / 2, L = TX1 - TX0;
  p.push(spot(1.1, DIRT, 0.05, 0.004, 0.05, 1.0, 0.82, 8), spot(0.42, DUST_OLD, 0.75, 0.008, 0.42, 1.2, 1, 6));
  // The walls: a box of boards under the sloping roof; the side walls cut to the slope.
  const wallZ = (z: number) => T_HI + (T_LO - T_HI) * (z + TZ) / (2 * TZ);
  p.push(bx(L, T_HI, 0.05, SILVER_DARK, mx, T_HI / 2, -TZ));
  p.push(bx(L, T_LO, 0.05, TIMBER, mx, T_LO / 2, TZ));
  for (const x of [TX0, TX1]) {
    const g = slab([-TZ, 0, TZ, 0, TZ, T_LO, -TZ, T_HI], 0.05, x === TX0 ? SILVER_DARK : TIMBER, 0);
    g.geo.rotateY(-PI / 2);
    p.push(part(g.geo, g.color, x, 0, 0));
  }
  // Board gaps and odd boards on the front (+z) and the door's end.
  for (let x = TX0 + 0.18, n = 0; x < TX1 - 0.05; x += 0.2, n++) {
    p.push(face(0.022, T_LO - 0.06, GAP, x, (T_LO - 0.06) / 2, TZ + 0.027));
    if (hash(n, 31) < 0.35) p.push(face(0.17, T_LO - 0.1, SILVER, x + 0.1, (T_LO - 0.1) / 2, TZ + 0.026));
  }
  // Corner posts and the roof: boards laid down the slope, a rusted sheet over half of it.
  for (const x of [TX0, TX1]) for (const z of [-TZ, TZ]) p.push(bx(0.09, wallZ(z) + 0.02, 0.09, TIMBER_DARK, x, (wallZ(z) + 0.02) / 2, z));
  const pitch = Math.atan2(T_HI - T_LO, 2 * TZ), rlen = (2 * TZ + 0.24) / Math.cos(pitch), RO = 0.12;
  // One slab for the roof, its boards faces on top with dark seams between.
  p.push(bx(L + RO, 0.04, rlen, TIMBER_DARK, mx, (T_HI + T_LO) / 2 + 0.05, 0, pitch, 0, 0));
  for (let i = 0; i < 6; i++) {
    const x = TX0 - RO / 2 + (i + 0.5) * (L + RO) / 6;
    if (i % 2 === 0) continue;
    p.push(part(new THREE.PlaneGeometry((L + RO) / 6 - 0.03, rlen - 0.02).rotateX(-PI / 2), i % 3 === 1 ? SILVER : TIMBER, x, (T_HI + T_LO) / 2 + 0.072, 0, pitch, 0, 0));
  }
  p.push(bx(0.85, 0.025, rlen * 0.62, RUST_DARK, TX0 + 0.38, (T_HI + T_LO) / 2 + 0.1 - 0.07, 0.25, pitch, 0.05, 0));
  p.push(part(new THREE.PlaneGeometry(0.3, rlen * 0.5).rotateX(-PI / 2), RUST, TX0 + 0.3, (T_HI + T_LO) / 2 + 0.1 - 0.04, 0.2, pitch, 0.05, 0));

  // The door on the +x end: boards, a Z-brace, strap hinges on its -z edge; hasp and padlock.
  const DH = 1.62, DW = 0.82, DZ = -0.05;
  const door: Part[] = [bx(0.05, DH, DW, SILVER, 0, DH / 2 + 0.03, 0)];
  for (const dz of [-0.2, 0.08, 0.3]) door.push(face(0.02, DH - 0.06, GAP, 0.027, DH / 2 + 0.03, dz, PI / 2));
  door.push(bx(0.03, 0.1, DW - 0.08, TIMBER_DARK, 0.035, 0.3, 0), bx(0.03, 0.1, DW - 0.08, TIMBER_DARK, 0.035, DH - 0.2, 0));
  door.push(rod([0.035, 0.32, DW / 2 - 0.08], [0.035, DH - 0.22, -DW / 2 + 0.08], 0.08, TIMBER_DARK, 0.03));
  for (const y of [0.3, DH - 0.2]) door.push(bx(0.015, 0.05, 0.4, IRON, 0.055, y, -DW / 2 + 0.2));
  if (!open) {
    door.push(bx(0.015, 0.06, 0.16, IRON, 0.055, 0.95, DW / 2 - 0.03));
    door.push(bx(0.06, 0.09, 0.05, BRASS, 0.08, 0.88, DW / 2 + 0.03), wire([0.08, 0.93, DW / 2 + 0.03], [0.08, 0.98, DW / 2 + 0.03], 0.012, STEEL_LIT));
  }
  // Hinged on its -z edge: once searched it is flung wide, standing out from the end wall, the
  // dark of the doorway open, the lock hanging off the frame's staple, the sweep of the door
  // scraped in the dirt and what was inside pulled out on the ground.
  const hz = DZ - DW / 2, SWING = 1.75;
  const opened = open ? moved(door, 0, 0, DW / 2, SWING).map((q) => { q.geo.translate(TX1 + 0.03, 0, hz); return q; }) : moved(door, TX1 + 0.03, 0, DZ);
  p.push(...opened);
  p.push(face(DW - 0.04, DH - 0.04, GAP, TX1 + 0.006, DH / 2 + 0.03, DZ, PI / 2));
  if (open) {
    p.push(bx(0.06, 0.09, 0.05, BRASS, TX1 + 0.05, 0.85, DZ + DW / 2 + 0.08));
    const arc = new THREE.CircleGeometry(DW, 5, -PI / 2, SWING);
    arc.rotateX(-PI / 2);
    p.push(part(arc, DUST_DARK, TX1 + 0.04, 0.006, hz));
    // A toolbox tipped out, a bucksaw, a sack.
    p.push(bx(0.42, 0.2, 0.22, ENGINE, TX1 + 1.2, 0.1, -0.35, 0, 0.5, 0), bx(0.3, 0.02, 0.18, RUST_DARK, TX1 + 1.45, 0.01, -0.1, 0, 0.9, 0));
    p.push(bx(0.7, 0.03, 0.04, PAL.wood, TX1 + 0.9, 0.02, -1.0, 0, -0.3, 0), flat(0.62, 0.07, STEEL, TX1 + 0.9, 0.04, -0.92, -0.3));
    p.push(mound(0.22, PAL.leatherDark, TX1 + 0.35, 0.02, -0.75, 1.3, 0.55, 1, 0.4));
  }

  // The chopping block by the door, the axe in it, split wood and chips.
  const BX = 0.72, BZ = 0.42;
  p.push(part(cyl(0.22, 0.25, 0.46, 7, 'top'), BARK, BX, 0.23, BZ), part(new THREE.CircleGeometry(0.21, 7).rotateX(-PI / 2), END, BX, 0.462, BZ));
  p.push(bx(0.13, 0.12, 0.03, STEEL_LIT, BX + 0.03, 0.51, BZ, 0, 0.3, 0.35), rod([BX + 0.06, 0.53, BZ + 0.01], [BX + 0.4, 1.02, BZ + 0.12], 0.04, PAL.wood));
  for (let k = 0; k < 4; k++) {
    const a = k * 1.8 + 0.6;
    p.push(bx(0.3, 0.08, 0.1, k % 2 ? END : BARK_GREY, BX + Math.cos(a) * 0.38, 0.04, BZ + Math.sin(a) * 0.32, 0, a, 0));
  }
  return p;
}

export function toolShedProp(open: boolean): Part[] { return tiles(toolShed(open)); }

// The yard itself (kind 52): no fence, only the gate that was, at +x (the yard is 13 tiles
// along): two posts, one leaning, its bar fallen off one of them, a rail down in the grass.
export function sawmillProp(_open: boolean): Part[] {
  const gx = 6.5 * M, gz = 1.6 * M, p: Part[] = [];
  p.push(bx(0.2, 1.5, 0.2, TIMBER_DARK, gx, 0.75, -gz), bx(0.2, 1.4, 0.2, TIMBER, gx, 0.68, gz, 0.12, 0, 0));
  p.push(rod([gx, 1.25, -gz], [gx + 0.5, 0.04, gz - 0.9], 0.1, SILVER_DARK, 0.06), bx(2.6, 0.08, 0.12, TIMBER, gx + 0.4, 0.05, 0.3, 0, 0.25, 0));
  p.push(spot(0.9, TROD, gx, 0.004, 0, 1.0, 2.2, 7));
  return tiles(p);
}

// ==== The yard's dressing, in metres ====

// Sawn boards stacked to dry: layers on bearers, stickers between, the top weathered grey and a
// rusted sheet over half of it held with a stone; the ends paler.
function plankStack(): Part[] {
  const p: Part[] = [spot(1.4, DIRT_DARK, 0, 0.005, 0, 1.1, 0.6, 8)];
  const L = 2.4, W = 0.95;
  for (const x of [-0.9, 0, 0.9]) p.push(bx(0.14, 0.14, W + 0.15, TIMBER_DARK, x, 0.07, 0));
  for (let i = 0; i < 6; i++) {
    const y = 0.14 + i * 0.13 + 0.045, top = i === 5;
    p.push(bx(L - (i % 2) * 0.06, 0.09, W, top ? SAWN_TOP : SAWN, (hash(i, 41) - 0.5) * 0.06, y, 0));
    if (!top) p.push(bx(L - 0.2, 0.04, W - 0.12, GAP, 0, y + 0.065, 0));
  }
  // Board lines on the near side, the ends paler.
  for (let i = 0; i < 6; i++) {
    const y = 0.14 + i * 0.13 + 0.045;
    for (const s of [1, -1]) p.push(face(W - 0.02, 0.085, SAWN_END, s * (L / 2 + 0.002 - (i % 2) * 0.03), y, 0, s * PI / 2));
  }
  const top = 0.14 + 5 * 0.13 + 0.091;
  for (const z of [-0.32, -0.08, 0.17, 0.4]) p.push(flat(L - 0.04, 0.02, SAWN_DARK, 0, top, z));
  p.push(bx(0.9, 0.02, W + 0.1, RUST_DARK, -0.65, top + 0.012, 0, 0, 0.06, 0.03));
  // Grime: rain-dark where the water sits, and boot marks.
  p.push(flat(0.7, 0.5, GRIME, 0.45, top + 0.002, 0.1, 0.3), flat(0.35, 0.3, GRIME, 1.0, top + 0.003, -0.25, 0.9));
  return p;
}

// Sawdust blown into a heap against nothing, rained on, its crust darker than its heart.
function sawdustHeap(): Part[] {
  return [
    spot(1.0, TROD, 0.1, 0.004, 0, 1.3, 0.9, 7), spot(0.7, DUST_OLD, -0.2, 0.006, 0.25, 1.4, 0.8, 6, 0.7),
    mound(0.75, DUST_DARK, 0, 0.0, 0, 1.25, 0.55, 1.0, 0.3),
    mound(0.55, DUST, 0.25, 0.1, 0.12, 1.1, 0.6, 0.9, 1.2),
    mound(0.35, DUST, -0.55, 0.0, -0.2, 1.2, 0.5, 1, 2.1),
  ];
}

// A stump: the cut top pale, its bark and root flare; `axe` kerf marks on it.
function stump(r: number, h: number): Part[] {
  const p: Part[] = [
    part(cyl(r, r * 1.18, h, 7, 'top'), BARK, 0, h / 2, 0),
    part(new THREE.CircleGeometry(r * 0.96, 7).rotateX(-PI / 2), END_DARK, 0, h + 0.003, 0),
    part(new THREE.CircleGeometry(r * 0.5, 5).rotateX(-PI / 2), END, 0.04, h + 0.006, -0.02),
  ];
  for (let k = 0; k < 3; k++) {
    const a = k * 2.2 + 0.5;
    p.push(pole([Math.cos(a) * r * 0.8, 0.12, Math.sin(a) * r * 0.8], [Math.cos(a) * (r + 0.32), 0.0, Math.sin(a) * (r + 0.32)], 0.07, BARK_DARK, 4, 0.03));
  }
  return p;
}

// Offcuts: short blocks and bark slabs thrown in a heap for firewood.
function offcuts(): Part[] {
  const p: Part[] = [spot(0.9, LITTER, 0, 0.005, 0, 1.2, 0.8, 7)];
  for (let i = 0; i < 9; i++) {
    const a = hash(i, 51) * 2 * PI, d = hash(i, 52) * 0.45, y = i < 6 ? 0.05 : 0.14;
    if (i % 3 === 0) p.push(bx(0.9 + hash(i, 53) * 0.4, 0.06, 0.24, BARK_GREY, Math.cos(a) * d, y, Math.sin(a) * d, 0, a, (hash(i, 54) - 0.5) * 0.2));
    else p.push(bx(0.32 + hash(i, 53) * 0.2, 0.11, 0.13, i % 2 ? SAWN_END : SAWN, Math.cos(a) * d, y, Math.sin(a) * d, 0, a, 0));
  }
  return p;
}

// A felled trunk, limbed, bark on: 5 m along x, butt end at -x, a few branch stubs, the top
// end tapered and ragged.
function felled(): Part[] {
  const p: Part[] = [];
  const g = new THREE.CylinderGeometry(0.17, 0.3, 5, 6, 1, true);
  p.push(part(g, BARK, 0, 0.27, 0, PI / 6, 0, -PI / 2));
  p.push(part(new THREE.CircleGeometry(0.29, 6), END, -2.5, 0.27, 0, PI / 6, -PI / 2, 0));
  p.push(part(new THREE.CircleGeometry(0.11, 4), END_DARK, -2.505, 0.27, 0, 0.3, -PI / 2, 0));
  p.push(part(new THREE.CircleGeometry(0.16, 6), END_DARK, 2.5, 0.2, 0, PI / 6, PI / 2, 0));
  for (const [x, a, l] of [[-0.6, 0.8, 0.35], [0.6, -1.0, 0.3], [1.5, 0.5, 0.4], [1.9, -0.6, 0.25]]) p.push(pole([x, 0.3, 0], [x + 0.15, 0.3 + Math.cos(a) * l, Math.sin(a) * l], 0.04, BARK_DARK, 4, 0.025));
  p.push(spot(0.8, LITTER, 0.3, 0.005, 0, 3.4, 0.55, 8));
  return p;
}

// A rusted logging trailer: a frame on one axle of two flat tyres, the drawbar down on a
// block, two bolsters with their stakes (one snapped), a trunk left on it.
function trailer(): Part[] {
  const p: Part[] = [spot(1.7, DIRT_DARK, 0, 0.005, 0, 1.3, 0.75, 9)];
  for (const s of [1, -1]) p.push(bx(3.4, 0.14, 0.12, RUST_DARK, 0, 0.62, s * 0.5));
  p.push(rod([1.7, 0.62, 0.45], [2.75, 0.18, 0], 0.1, RUST_DARK), rod([1.7, 0.62, -0.45], [2.75, 0.18, 0], 0.1, RUST_DARK));
  p.push(bx(0.2, 0.18, 0.25, TIMBER_DARK, 2.78, 0.09, 0), bx(0.2, 0.06, 0.14, IRON, 2.92, 0.2, 0));
  p.push(part(cyl(0.05, 0.05, 1.5, 5, 'none'), IRON, 0.15, 0.4, 0, PI / 2, 0, 0));
  for (const s of [1, -1]) {
    // Flat tyres: sat down on their rims.
    p.push(part(cyl(0.38, 0.38, 0.24, 9, 'both'), PAL.rubber, 0.15, 0.36, s * 0.82, PI / 2, 0, 0, 1, 1, 0.92));
    p.push(part(new THREE.CircleGeometry(0.2, 6), RUST, 0.15, 0.37, s * 0.95, 0, s > 0 ? 0 : PI, 0));
  }
  for (const x of [-1.1, 1.0]) {
    p.push(bx(0.18, 0.16, 1.6, RUST, x, 0.77, 0));
    p.push(bx(0.1, 0.8, 0.1, RUST_DARK, x, 1.2, 0.76, 0, 0, 0.06));
    if (x > 0) p.push(bx(0.1, 0.3, 0.1, RUST_DARK, x, 0.95, -0.76)); else p.push(bx(0.1, 0.8, 0.1, RUST_DARK, x, 1.2, -0.76, 0, 0, -0.05));
  }
  p.push(...log(3.2, 0.26, -0.05, 1.11, -0.2, 0.04, SILVER_DARK, END, 6, 'both', true));
  for (const x of [-1.4, 0.3, 1.2]) p.push(flat(0.18, 0.9, RUST_PALE, x, 0.695, 0.0));
  return p;
}

// A skid winch: the drum between two cheeks on runners, the cable paid out to its hook.
function winch(): Part[] {
  const p: Part[] = [spot(0.9, DIRT_DARK, 0, 0.005, 0, 1.2, 0.8, 7)];
  for (const s of [1, -1]) p.push(bx(1.4, 0.12, 0.12, TIMBER_DARK, 0, 0.06, s * 0.45));
  p.push(bx(0.9, 0.06, 1.0, RUST_DARK, 0, 0.15, 0));
  for (const s of [1, -1]) p.push(slab([-0.35, 0, 0.35, 0, 0.12, 0.8, -0.12, 0.8], 0.06, RUST, s * 0.38));
  p.push(part(cyl(0.22, 0.22, 0.7, 8, 'none'), 0x3a3630, 0, 0.6, 0, PI / 2, 0, 0), part(cyl(0.12, 0.12, 0.84, 6, 'both'), IRON, 0, 0.6, 0, PI / 2, 0, 0));
  p.push(rod([0, 0.6, -0.45], [0.25, 0.85, -0.55], 0.04, IRON), rod([0.25, 0.85, -0.55], [0.25, 0.85, -0.7], 0.04, IRON));
  p.push(...wires([[0.15, 0.45, 0], [1.6, 0.02, 0.35], [2.6, 0.02, 0.15]], 0.02, INK));
  p.push(bx(0.12, 0.2, 0.05, IRON, 2.65, 0.1, 0.15, 0, 0, 0.4));
  return p;
}

// The ground of the yard: a trodden patch of earth, and a scatter of sawdust over it.
// Both in a few small pieces, so no edge runs long enough to read as a shape laid down.
// A patch with a ragged edge: a fan whose rim runs in and out, so no straight side shows.
function blob(r: number, c: number, x: number, y: number, z: number, seed: number, seg = 9): Part {
  const pos: number[] = [];
  const rim = (k: number) => { const a = (k % seg) / seg * 2 * PI, q = r * (0.55 + hash(k % seg, seed) * 0.6); return [Math.cos(a) * q, Math.sin(a) * q * 0.75]; };
  for (let k = 0; k < seg; k++) {
    const [ax, az] = rim(k), [bx2, bz] = rim(k + 1);
    pos.push(0, 0, 0, bx2, 0, bz, ax, 0, az);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return part(g, c, x, y, z);
}

function yardDirt(): Part[] {
  const p: Part[] = [];
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4, d = i ? 0.5 + hash(i, 61) * 0.6 : 0;
    p.push(blob(0.55 + hash(i, 62) * 0.45, i % 3 === 2 ? TROD_DARK : TROD, Math.cos(a) * d, 0.003 + i * 0.0005, Math.sin(a) * d * 0.7, 60 + i));
  }
  return p;
}
function yardDust(): Part[] {
  const p: Part[] = [];
  for (let i = 0; i < 12; i++) {
    const a = hash(i, 64) * 2 * PI, d = Math.sqrt(hash(i, 65)) * 1.1;
    p.push(flat(0.1 + hash(i, 66) * 0.2, 0.06 + hash(i, 67) * 0.1, i % 5 === 0 ? DUST_DARK : DUST_OLD, Math.cos(a) * d, 0.006, Math.sin(a) * d, hash(i, 68) * 3));
  }
  return p;
}

// Merged and brought from metres to world units.
function built(ps: Part[], scale = SAWMILL_SCALE): THREE.BufferGeometry {
  const g = merge(ps);
  g.scale(scale, scale, scale);
  g.computeBoundingSphere();
  return g;
}

// The yard's kinds for wasteland.ts to add, as wilds.ts's wildKinds: [name, geometry in world
// units, shadow (0 never, 1 at full detail, 2 always), reach and height in world units].
export function sawmillKinds(): [string, THREE.BufferGeometry, 0 | 1 | 2, number, number][] {
  return [
    ['millPlanks', built(plankStack()), 2, 1.1, 1],
    ['millDust', built(sawdustHeap()), 1, 1.0, 1],
    ['millStump', built(stump(0.26, 0.3)), 1, 0.45, 1],
    ['millStumpBig', built(stump(0.38, 0.4)), 1, 0.6, 1],
    ['millOffcuts', built(offcuts()), 1, 0.7, 1],
    ['millFelled', built(felled()), 1, 2.2, 1],
    ['millTrailer', built(trailer()), 2, 1.6, 1],
    ['millWinch', built(winch()), 1, 1.4, 1],
    ['millDirt', built(yardDirt()), 0, 1.4, 0],
    ['millScatter', built(yardDust()), 0, 0.8, 0],
  ];
}

// A box on the map, world units (tiles): its middle, half length along its heading and half
// width across, and the heading (0 faces +x, positive turns towards +z, as SiteDef.yaw).
export interface MillBox { x: number; z: number; hl: number; hw: number; yaw: number }
// The yard: its middle, its size along and across its heading (w, h tiles), the heading and a
// seed.
export interface MillYard { x: number; z: number; w: number; h: number; yaw: number; seed: number }
// What wasteland.ts lends (wilds.ts's Dresser): its place() takes put()'s check, false inside
// the yard, whose ground wasteland.ts keeps clear of everything else; this file keeps its own
// things off the sites and the lane.
export interface MillDresser {
  place(name: string, x: number, z: number, heading: number, opt?: { s?: number; essential?: boolean; check?: boolean }): boolean;
}
const IN_YARD = { essential: true, check: false };

// What goes in the yard: name, how many (lo, hi), its clearance radius in tiles.
const YARD: [string, number, number, number][] = [
  ['millTrailer', 1, 1, 1.5], ['millPlanks', 2, 3, 1.1], ['millFelled', 2, 3, 1.4], ['millDust', 1, 2, 0.9], ['millWinch', 0, 1, 1.0],
  ['millOffcuts', 2, 3, 0.6], ['millStumpBig', 2, 3, 0.45], ['millStump', 3, 5, 0.35],
];

function inBox(b: MillBox, x: number, z: number, pad: number): boolean {
  const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.x, dz = z - b.z;
  const a = dx * c + dz * s, q = -dx * s + dz * c;
  return Math.abs(a) < b.hl + pad && Math.abs(q) < b.hw + pad;
}

// Dresses the yard through wasteland.ts's Dresser: trodden ground and sawdust over all of it
// (under the sites too), then the trailer, plank stacks, felled trunks, sawdust heaps, the
// winch, offcuts and stumps, each where it clears every box in `clear` (the sites, and the log
// lane whether or not the logs have run) and what is already down. Things that will not fit are
// left out.
export function sawmillYard(d: MillDresser, yard: MillYard, clear: MillBox[], lane?: MillBox): void {
  const c = Math.cos(yard.yaw), s = Math.sin(yard.yaw), seed = yard.seed | 0;
  // The table is for an 8 x 6 yard: more of everything in a bigger one.
  const more = Math.max(1, (yard.w * yard.h) / 48);
  const at = (a: number, b: number): [number, number] => [yard.x + c * a - s * b, yard.z + s * a + c * b];
  const boxes = lane ? [...clear, lane] : clear;
  // The ground: a few large trodden patches, sawdust scattered over them.
  for (let i = 0; i < Math.round(9 * more); i++) {
    const [x, z] = at((hash(seed, i + 300) - 0.5) * yard.w * 0.8, (hash(seed, i + 310) - 0.5) * yard.h * 0.8);
    d.place('millDirt', x, z, hash(seed, i + 320) * 6.28, { ...IN_YARD, s: 0.9 + hash(seed, i + 330) * 0.5 });
  }
  for (let i = 0; i < Math.round(10 * more); i++) {
    const [x, z] = at((hash(seed, i + 340) - 0.5) * yard.w * 0.85, (hash(seed, i + 350) - 0.5) * yard.h * 0.85);
    d.place('millScatter', x, z, hash(seed, i + 360) * 6.28, { ...IN_YARD, s: 0.8 + hash(seed, i + 370) * 0.6 });
  }
  const down: [number, number, number][] = [];
  let k = 0;
  for (const [name, lo, hi, r] of YARD) {
    const n = Math.round((lo + Math.floor(hash(seed, k++ + 400) * (hi - lo + 1))) * Math.sqrt(more));
    for (let j = 0; j < n; j++) {
      for (let t = 0; t < 24; t++) {
        const id = k * 97 + j * 31 + t;
        const a = (hash(seed, id + 500) - 0.5) * (yard.w - 2 * r), b = (hash(seed, id + 600) - 0.5) * (yard.h - 2 * r);
        const [x, z] = at(a, b);
        if (boxes.some((bx) => inBox(bx, x, z, r * 0.8))) continue;
        if (down.some(([ox, oz, or]) => Math.hypot(ox - x, oz - z) < (or + r) * 0.85)) continue;
        // Long things lie along the yard (the way the logs came in), give or take.
        const long = name === 'millTrailer' || name === 'millFelled' || name === 'millPlanks';
        const head = yard.yaw + (long ? (hash(seed, id + 700) < 0.5 ? 0 : PI) + (hash(seed, id + 800) - 0.5) * 0.7 : hash(seed, id + 800) * 6.28);
        if (d.place(name, x, z, head, IN_YARD)) { down.push([x, z, r]); break; }
      }
    }
  }
}

// A site as the page has it (protocol.ts SiteDef).
interface SiteSpot { kind: number; x: number; y: number; w: number; h: number; sx: number; sy: number; yaw?: number }

// The sawmill's yard (kind 52) dressed, for wasteland.ts: its parts found standing in its
// rectangle, the mill shed's open side and carriage kept clear as an apron, the log pile's lane
// kept clear from its front along its yaw, the rest of the yard laid with sawmillYard().
export function sawmillSite(d: MillDresser, s: SiteSpot, sites: SiteSpot[]): void {
  const yaw = s.yaw ?? 0, c = Math.abs(Math.cos(yaw)), sn = Math.abs(Math.sin(yaw));
  const inYard = (p: SiteSpot) => p.sx >= s.x && p.sx <= s.x + s.w && p.sy >= s.y && p.sy <= s.y + s.h;
  const clear: MillBox[] = [];
  let lane: MillBox | undefined;
  for (const p of sites) {
    if (!inYard(p)) continue;
    const py = p.yaw ?? 0;
    if (p.kind === SiteKind.MillShed) clear.push({ x: p.sx, z: p.sy, hl: MILL_HALF[0] + 0.6, hw: MILL_HALF[1] + 0.9, yaw: py });
    else if (p.kind === SiteKind.ToolShed) clear.push({ x: p.sx, z: p.sy, hl: TOOL_HALF[0] + 0.5, hw: TOOL_HALF[1] + 0.5, yaw: py });
    else if (p.kind === SiteKind.LogPile) {
      clear.push({ x: p.sx, z: p.sy, hl: PILE_HALF[0], hw: PILE_HALF[1], yaw: py });
      const along = PILE_HALF[0] + LOG_LANE / 2;
      lane = { x: p.sx + Math.cos(py) * along, z: p.sy + Math.sin(py) * along, hl: LOG_LANE / 2, hw: 0.8, yaw: py };
    }
  }
  // The yard's length along its yaw and its width across it, from the map rectangle.
  const w = c * s.w + sn * s.h, h = sn * s.w + c * s.h;
  sawmillYard(d, { x: s.sx, z: s.sy, w, h, yaw, seed: s.x * 977 + s.y * 13 }, clear, lane);
}
