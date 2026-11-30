import * as THREE from 'three/webgpu';
import { blend, darker, lighter, PAL } from './palette';
import { box, cyl, dodeca, part, type Part } from './util';

// An old stone windmill on open ground (internal/game/scenery.go), scenery: never searched,
// so only ever built closed: a tapering tower mill of fieldstone under a lime render that has
// fallen away in patches, damp and ivy at its foot, a plank door on a stone step, a few small
// deep windows, a boat-shaped cap of weathered shingles with holes in it and a fantail at its
// back, and four lattice sails with their cloth gone or in rags, one of them broken off short
// and its piece lying in the grass. A millstone leans by the door beside a few sacks.
//
// Built in tiles (scale 1 in loot.ts PROPS), as the church and the plane are, standing on
// y = 0 with the tower centred on the site's spot. The host makes the tower solid as a circle
// of radius 1.1 tiles (wreck.go windmillRadius), which the tower's foot fills; it keeps
// 0.4 tiles round that clear of rocks and trees (scenery.go sceneryLook). The sails face +x,
// the way the site's yaw turns them, and turn in the y-z plane about WINDMILL_HUB; their
// lowest tip passes about 2.3 tiles up, over a survivor's head.
//
// Height (default): the tower's body is 5.6 tiles, the cap's ridge 7.0, the hub 6.35 and the
// sails' top tip 10.3, under the church's spire (11.4) so the church stays the tallest thing
// in a village. The tower is narrow (2.2 tiles at the foot, 1.5 at the top) and the sails are
// open lattice, so on the game's camera it hides a strip of ground about two tiles wide
// behind it rather than a block.
//
// The sails are their own geometry (windmillSails) so loot.ts can turn them; windmillProp is
// the rest, standing still.

const PI = Math.PI;

// The tower: its radius at the foot and the top, its height, how many faces round.
const R0 = 1.09, R1 = 0.74, H = 5.6, SEG = 14, DTH = 2 * PI / SEG;
// Turned half a face, so a face's middle looks straight at the door (+z).
const OFF = -DTH / 2;
const rAt = (y: number) => R0 - (R0 - R1) * y / H;
// How far the wall leans in.
const TAPER = Math.atan((R0 - R1) / H);

// Where the sails turn: the windshaft's end, in front of the cap.
export const WINDMILL_HUB = { x: 1.42, y: 6.35 };
const SAIL = 3.95;

// Colours: the render an ochre lime wash gone to dull brown with dirt and weather, the dark
// fieldstone under it, the timber silvered; nothing on the tower paler than the church's stone.
const RENDER = 0x826d47, RENDER_DARK = 0x715e3d, RENDER_STAIN = 0x52463a, DAMP = 0x463e2e, DAMP_DARK = 0x383226;
const FIELD = [0x433e32, 0x5c5646, PAL.stoneDark, 0x544d3e, 0x686050];
const DRESSED = 0x837a64;
const TIMBER = blend(PAL.wood, PAL.stone, 0.35), TIMBER_DARK = darker(TIMBER, 0.7);
// The sails' timber, bleached and dry, lighter than the trees behind it so the lattice keeps
// its shape against a forest.
const SAILWOOD = 0x9a8256, SAILWOOD_DARK = 0x7c6744;
const SHINGLE = blend(PAL.woodDark, PAL.stone, 0.45), SHINGLE_DARK = darker(SHINGLE, 0.72);
const IVY = 0x3e4a26, IVY_LIT = 0x4f5c2e, CLOTH = blend(PAL.canvasLight, PAL.stone, 0.3), CLOTH_DARK = darker(CLOTH, 0.75);
const INK = PAL.inkWarm, IRON = PAL.steelDark;

function hash(i: number, s: number): number {
  let h = Math.imul(i * 374761393 + s * 668265263, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const bx = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => part(box(w, h, d), c, x, y, z, rx, ry, rz);

// A bar from a to b, t thick (t2 across).
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function rod(a: THREE.Vector3, b: THREE.Vector3, t: number, c: number, t2 = t): Part {
  const d = b.clone().sub(a), len = d.length();
  const g = box(len, t, t2);
  const q = new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), d.normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, V(1, 1, 1)));
  return { geo: g, color: c };
}

// A band of the tower's wall from y0 to y1, faces j to j + k round, `out` proud of the wall:
// the render's patches and the damp, open shells that sit on the stone.
function shell(y0: number, y1: number, j: number, k: number, c: number, out = 0.035): Part {
  const g = new THREE.CylinderGeometry(rAt(y1) + out, rAt(y0) + out, y1 - y0, k, 1, true, j * DTH + OFF, k * DTH);
  return part(g, c, 0, (y0 + y1) / 2, 0);
}

// Parts built against the wall, x out of it from its face, y up from the given height, z
// along it, set on the tower at angle a round (0 the sails' side, PI / 2 the door's).
function onWall(ps: Part[], a: number, y: number, inset = 0): Part[] {
  const m = new THREE.Matrix4().makeRotationY(-a)
    .multiply(new THREE.Matrix4().makeTranslation(rAt(y) * Math.cos(PI / SEG) - inset, y, 0))
    .multiply(new THREE.Matrix4().makeRotationZ(TAPER));
  for (const p of ps) p.geo.applyMatrix4(m);
  return ps;
}
// The angle of the middle of face j, as onWall measures it.
const faceA = (j: number) => PI / 2 - j * DTH;

// A small deep window: the dark opening in a dressed surround, a sill, sometimes a board
// left nailed across it.
function win(a: number, y: number, boarded: boolean): Part[] {
  const ps = [
    bx(0.1, 0.5, 0.42, DRESSED, 0.0, 0, 0),
    bx(0.12, 0.36, 0.26, INK, 0.0, 0, 0),
    bx(0.16, 0.06, 0.48, lighter(DRESSED, 0.1), 0.04, -0.27, 0),
  ];
  if (boarded) ps.push(bx(0.03, 0.08, 0.36, TIMBER, 0.07, 0.04, 0, 0.5, 0, 0));
  return onWall(ps, a, y);
}

// The tower and everything that does not turn.
// The door's side: away from the sails, towards the camera when the sails face east.
const DOOR = PI / 2;

export function windmillProp(_open: boolean): Part[] {
  const p: Part[] = [];
  // The stone shaft, and a dressed band where the cap's curb sits on it.
  p.push(part(new THREE.CylinderGeometry(rAt(H), R0, H, SEG, 1, false, OFF), FIELD[0], 0, H / 2, 0));
  p.push(part(cyl(R1 + 0.05, R1 + 0.06, 0.16, SEG), DRESSED, 0, H - 0.08, 0));

  // The render over it, in bands, fallen away here and there to the fieldstone. Each band's
  // gaps are its own, so the bare stone runs in ragged patches rather than stripes.
  const bands = [[0.5, 1.7], [1.7, 2.9], [2.9, 4.1], [4.1, 5.45]];
  // Per band, the runs of faces still rendered: [first face, how many].
  const runs = [[[0, 3], [6, 2], [11, 2]], [[1, 2], [6, 3], [12, 1]], [[0, 2], [5, 3], [11, 1]], [[0, 2], [5, 2], [9, 3]]];
  bands.forEach(([y0, y1], b) => runs[b].forEach(([j, k], r) => {
    // The edges of a patch lie a little ragged: start and end heights nudged.
    const lo = y0 + (hash(b * 7 + r, 3) - 0.5) * 0.25 * (b > 0 ? 1 : 0), hi = y1 + (hash(b * 7 + r, 4) - 0.5) * 0.25 * (b < 3 ? 1 : 0);
    p.push(shell(lo, hi, j, k, (b + r) % 3 === 1 ? RENDER_DARK : RENDER));
  }));
  // Where the render is gone, the fieldstone shows: a stone or two proud of the wall on each
  // bare face, of the field's greys and browns.
  let n = 0;
  bands.forEach(([y0, y1], b) => {
    for (let f = 0; f < SEG; f++) {
      if (runs[b].some(([j, k]) => f >= j && f < j + k)) continue;
      for (let q = 0; q < (hash(f, b) < 0.2 ? 2 : 1); q++, n++) {
        const y = y0 + 0.2 + hash(n, 7) * (y1 - y0 - 0.4), z = (hash(n, 8) - 0.5) * 0.3;
        p.push(...onWall([part(box(0.07, 0.14 + hash(n, 1) * 0.12, 0.24 + hash(n, 2) * 0.16), FIELD[1 + (n % 4)], 0.015, 0, z)], faceA(f), y));
      }
    }
  });
  // Rust and rain run down from the windows' sills.
  for (const [a, y] of [[DOOR + 0.05, 3.1], [-0.75, 2.1], [0.55, 4.6]]) p.push(...onWall([bx(0.06, 0.7, 0.12, RENDER_STAIN, 0.045, 0, 0)], a, y - 0.62));
  // Damp up from the ground: a dark band at the foot, tongues of it climbing, and grime run
  // down from under the curb in streaks.
  p.push(shell(0, 0.7, 0, SEG, DAMP, 0.045));
  for (const [j, h] of [[0, 1.5], [1, 1.15], [3, 1.6], [4, 0.95], [6, 1.25], [7, 1.8], [8, 1.0], [10, 1.4], [12, 1.2], [13, 0.9]]) p.push(shell(0.65, h, j, 1, DAMP_DARK, 0.05));
  for (const [j, lo] of [[1, 4.3], [5, 4.6], [6, 3.9], [10, 4.4], [12, 4.7]]) p.push(shell(lo, 5.47, j, 1, RENDER_STAIN, 0.052));

  // Ivy up the back of the tower, thick at the foot and thinning upwards.
  const ivy: [number, number, number][] = [[9.2, 0.35, 1.1], [9.8, 0.9, 1.0], [9.0, 1.5, 0.9], [9.6, 2.1, 0.75], [9.3, 2.6, 0.55], [10.6, 0.4, 0.8], [10.5, 1.2, 0.6], [8.5, 0.7, 0.7], [9.9, 3.1, 0.4]];
  ivy.forEach(([f, y, s], i) => p.push(...onWall([part(dodeca(0.3), i % 3 ? IVY : IVY_LIT, 0.04, 0, 0, i, i * 0.7, 0, 0.35, 1.1 * s, 1.3 * s)], faceA(f), y)));
  p.push(...onWall([bx(0.04, 0.9, 0.05, IVY, 0.04, 0, 0, 0.3, 0, 0)], faceA(9.4), 3.6));

  // The door on the side, out of the sails' way: a dressed surround, the dark of the doorway,
  // the plank door shut in it on iron straps, a stone step before it.
  p.push(...onWall([
    bx(0.12, 1.85, 0.98, DRESSED, 0, 0.92, 0),
    bx(0.14, 1.65, 0.76, INK, 0, 0.82, 0),
    bx(0.08, 1.58, 0.22, TIMBER, 0.05, 0.8, -0.25),
    bx(0.08, 1.6, 0.24, darker(TIMBER, 0.85), 0.06, 0.8, 0.0),
    bx(0.08, 1.52, 0.22, TIMBER, 0.05, 0.76, 0.25),
    bx(0.04, 0.07, 0.72, IRON, 0.11, 0.35, 0), bx(0.04, 0.07, 0.72, IRON, 0.11, 1.25, 0),
    bx(0.04, 0.1, 0.06, IRON, 0.12, 0.85, 0.28),
    bx(0.16, 0.2, 1.1, DRESSED, 0.03, 1.78, 0),
  ], DOOR, 0.05));
  p.push(bx(0.42, 0.14, 1.06, 0x7e796a, 0, 0.07, rAt(0) + 0.12, 0, PI / 2, 0));
  p.push(bx(0.2, 0.06, 0.4, darker(0x7e796a, 0.8), 0.48, 0.03, rAt(0) + 0.14, 0, 0.3, 0));

  // Small deep windows up the tower, one over the door, one boarded.
  p.push(...win(DOOR + 0.05, 3.1, false), ...win(-0.75, 2.1, true), ...win(2.55, 4.3, false), ...win(0.55, 4.6, false), ...win(-2.3, 3.4, false));

  // At the foot: a millstone leaning by the door, sacks slumped the other side, fallen render
  // and stones in the grass.
  const ms = DOOR + 0.62, mr = rAt(0) + 0.16;
  p.push(
    part(cyl(0.46, 0.46, 0.15, 12), 0x66614f, Math.cos(ms) * mr, 0.45, Math.sin(ms) * mr, 0, -ms, PI / 2 - 0.2),
    part(cyl(0.1, 0.1, 0.17, 6), INK, Math.cos(ms) * mr, 0.45, Math.sin(ms) * mr, 0, -ms, PI / 2 - 0.2),
  );
  const sk = DOOR - 0.62, sr = rAt(0) + 0.24;
  const sx = Math.cos(sk) * sr, sz = Math.sin(sk) * sr;
  p.push(
    part(dodeca(0.24), PAL.canvas, sx, 0.2, sz, 0.1, 0.4, 0, 1.0, 0.85, 1.3),
    part(dodeca(0.22), PAL.canvasLight, sx + 0.25, 0.17, sz + 0.28, 0.3, 1.2, 0.2, 1.0, 0.75, 1.25),
    part(dodeca(0.2), darker(PAL.canvas, 0.8), sx - 0.05, 0.45, sz + 0.08, 0.6, 0.2, 0.9, 0.9, 0.7, 1.2),
    bx(0.08, 0.1, 0.08, PAL.leatherDark, sx - 0.02, 0.66, sz + 0.06),
  );
  for (const [a, r, s] of [[-1.2, 1.25, 0.12], [-1.4, 1.4, 0.08], [2.4, 1.3, 0.1], [0.4, 1.3, 0.09], [3.6, 1.25, 0.11]]) p.push(part(dodeca(s), FIELD[Math.floor(hash(a * 10, 5) * 5)], Math.cos(a) * r, s * 0.5, Math.sin(a) * r, a, a * 2, 0, 1, 0.7, 1));
  for (const [a, r] of [[-1.0, 1.3], [2.7, 1.32], [0.2, 1.24]]) p.push(bx(0.26, 0.03, 0.18, RENDER_DARK, Math.cos(a) * r, 0.02, Math.sin(a) * r, 0.1, a, 0.05));

  // The broken sail's lost piece, lying in the grass behind the tower: a length of whip with
  // a few bars of lattice still on it and its splintered end.
  const piece: Part[] = [
    bx(2.0, 0.09, 0.12, TIMBER, 0, 0.06, 0),
    bx(1.8, 0.05, 0.05, TIMBER_DARK, 0.1, 0.04, 0.5),
    ...[-0.75, -0.35, 0.05, 0.45, 0.85].map((x, i) => bx(0.05, 0.04, i === 2 ? 0.35 : 0.62, TIMBER_DARK, x, 0.03, i === 2 ? 0.12 : 0.26)),
    bx(0.3, 0.07, 0.06, lighter(TIMBER, 0.25), -1.1, 0.06, 0.02, 0, 0.35, 0),
    bx(0.35, 0.012, 0.3, CLOTH_DARK, 0.5, 0.015, 0.25, 0, 0.2, 0),
  ];
  const m = new THREE.Matrix4().makeTranslation(-1.1, 0, -1.55).multiply(new THREE.Matrix4().makeRotationY(0.45));
  for (const q of piece) q.geo.applyMatrix4(m);
  p.push(...piece);

  // The cap: a curb ring on the tower's top, the boat-shaped hood of shingles over it with
  // holes where they have blown off, boarded gables, the windshaft out of its front.
  const capY = H + 0.06;
  p.push(part(cyl(R1 + 0.1, R1 + 0.1, 0.14, 12), TIMBER_DARK, 0, capY + 0.07, 0));
  p.push(...cap(capY + 0.12));
  // The windshaft, tilted up a little towards the sails, and its iron poll end.
  p.push(rod(V(0.55, 6.15, 0), V(WINDMILL_HUB.x - 0.05, WINDMILL_HUB.y, 0), 0.17, TIMBER_DARK, 0.17));
  // The fantail on its frame at the cap's back, a blade or two gone.
  const fx = -1.62, fy = capY + 1.15;
  p.push(
    rod(V(-0.85, capY + 0.2, 0.45), V(fx, fy - 0.05, 0.1), 0.06, TIMBER_DARK),
    rod(V(-0.85, capY + 0.2, -0.45), V(fx, fy - 0.05, -0.1), 0.06, TIMBER_DARK),
    rod(V(-0.95, capY + 0.75, 0), V(fx, fy, 0), 0.06, TIMBER_DARK),
    part(cyl(0.07, 0.07, 0.24, 6), IRON, fx, fy, 0, PI / 2, 0, 0),
  );
  for (let k = 0; k < 8; k++) {
    if (k === 2 || k === 5) continue;
    const a = k * PI / 4 + 0.2;
    p.push(part(box(0.5, 0.17, 0.02), k === 6 ? TIMBER_DARK : TIMBER, fx + Math.cos(a) * 0.32, fy + Math.sin(a) * 0.32, 0, 0, 0.5, a));
  }
  return p;
}

// The cap's hood, from y up: a rounded boat's hull turned over, long fore and aft, its back
// drawn in to a stern and its crown lifted to a ridge, with holes in the shingles and the
// laths through them.
const CAP_RX = 1.12, CAP_RY = 0.98, CAP_RZ = 0.9, CAP_X = -0.1;
// From a point on the plain half-ellipsoid (centred on 0) to the hood's.
function capWarp(v: THREE.Vector3, y: number): THREE.Vector3 {
  const u = v.x / CAP_RX;
  // The stern pinched in and dropped, the bow full; the crown peaked along the middle.
  if (u < 0) { v.z *= 1 - 0.38 * u * u; v.y *= 1 - 0.12 * u * u; }
  v.y *= 1 + 0.16 * Math.max(0, 1 - Math.abs(v.z) / CAP_RZ) * (v.y / CAP_RY);
  return v.set(v.x + CAP_X, v.y + y, v.z);
}
function cap(y: number): Part[] {
  const g = new THREE.SphereGeometry(1, 12, 5, 0, 2 * PI, 0, PI / 2);
  g.deleteAttribute('uv');
  g.scale(CAP_RX, CAP_RY, CAP_RZ);
  const pos = g.getAttribute('position') as THREE.BufferAttribute, v = V(0, 0, 0);
  for (let i = 0; i < pos.count; i++) {
    capWarp(v.fromBufferAttribute(pos, i), y);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const ps: Part[] = [{ geo: g, color: SHINGLE }];
  // A patch on the hood at (along, round from the top) laid flat on it.
  const on = (x: number, th: number, side: number, w: number, h: number, c: number, out: number, tw = 0): Part => {
    const u = x / CAP_RX, rr = Math.sqrt(Math.max(0, 1 - u * u));
    const pt = capWarp(V(x, CAP_RY * rr * Math.cos(th), side * CAP_RZ * rr * Math.sin(th)), y);
    const n = V(x / (CAP_RX * CAP_RX), Math.cos(th) * rr / CAP_RY, side * Math.sin(th) * rr / CAP_RZ).normalize();
    const geo = box(w, 0.012, h);
    geo.rotateY(tw);
    geo.applyMatrix4(new THREE.Matrix4().compose(pt.addScaledVector(n, out), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), n), V(1, 1, 1)));
    return { geo, color: c };
  };
  // The eaves' course along each flank, darker; holes ragged with the laths across them.
  for (const sz of [1, -1]) {
    ps.push(rod(V(-0.9, y + 0.07, sz * (CAP_RZ * 0.93)), V(0.9, y + 0.07, sz * (CAP_RZ * 0.97)), 0.12, SHINGLE_DARK, 0.04));
    const holes = sz > 0 ? [[-0.3, 0.5, 0.2], [0.35, 0.34, -0.3]] : [[0.05, 0.45, 0.25]];
    for (const [x, w, tw] of holes) {
      ps.push(on(x, 0.85, sz, w, 0.3, INK, 0.01, tw));
      ps.push(on(x + w * 0.3, 1.05, sz, w * 0.6, 0.22, INK, 0.01, -tw));
      ps.push(on(x, 0.95, sz, w * 1.1, 0.04, TIMBER, 0.02));
    }
  }
  // The ridge board, a dark crack where the shaft goes in at the bow.
  ps.push(rod(V(-0.85, y + 0.9, 0), V(0.75, y + 1.1, 0), 0.07, SHINGLE_DARK, 0.1));
  ps.push(part(cyl(0.16, 0.16, 0.06, 8), INK, 1.0, 6.15 + 0.0, 0, 0, 0, PI / 2 - 0.1));
  return ps;
}

// The four sails on the windshaft's end, in the y-z plane round WINDMILL_HUB with the hub at
// the origin's height and x: lattice on stocks, the cloth gone save rags, one broken short.
// loot.ts turns them about the x axis through the hub.
export function windmillSails(): Part[] {
  const { x: hx, y: hy } = WINDMILL_HUB;
  const p: Part[] = [
    // The poll end: an iron-bound block the stocks go through.
    bx(0.4, 0.44, 0.44, TIMBER_DARK, hx, hy, 0),
    bx(0.42, 0.07, 0.46, IRON, hx, hy + 0.15, 0),
  ];
  // The lattice is set at a weather to the plane it turns in, as a sail is, so seen edge-on it
  // still shows a strip of bars rather than a line.
  const WEATHER = 0.38, cw = Math.cos(WEATHER), sw = Math.sin(WEATHER);
  for (let k = 0; k < 4; k++) {
    const a = k * PI / 2 + 0.35;
    // Out along the sail (d) and across it towards its trailing side (e), the lattice's side
    // turned back out of the y-z plane by the weather.
    const d = V(0, Math.cos(a), Math.sin(a)), e = V(-sw, -Math.sin(a) * cw, Math.cos(a) * cw);
    const at = (r: number, w: number, x = 0) => V(hx + 0.1 + x, hy, 0).addScaledVector(d, r).addScaledVector(e, w);
    const broken = k === 2, len = broken ? 1.75 : SAIL;
    // The whip: a stout stock, as deep as it is wide so it keeps its bulk at any turn.
    p.push(rod(at(0.15, 0), at(len, 0), 0.22, SAILWOOD, 0.24));
    if (broken) p.push(rod(at(len, 0), at(len + 0.35, 0.08), 0.12, lighter(SAILWOOD, 0.2)));
    // The lattice: a leading board, the outer edge bar, a middle bar, and bars across.
    const r0 = 0.9, w = 0.78, end = broken ? len - 0.1 : len;
    p.push(rod(at(r0, -0.2, -0.03), at(end, -0.2, -0.03), 0.1, SAILWOOD_DARK, 0.08));
    p.push(rod(at(r0, w, -0.03), at(end, w, -0.03), 0.12, SAILWOOD, 0.1));
    p.push(rod(at(r0, w * 0.5, -0.05), at(broken ? len - 0.3 : len, w * 0.5, -0.05), 0.07, SAILWOOD_DARK, 0.07));
    for (let r = r0; r <= len + 0.01; r += 0.44) p.push(rod(at(r, -0.24, -0.03), at(r, w + 0.04, -0.03), 0.1, SAILWOOD_DARK, 0.08));
    // One bar of the broken sail hangs off its last nail.
    if (broken) p.push(rod(at(len - 0.05, w, -0.03), at(len + 0.5, w + 0.4, -0.03), 0.09, SAILWOOD_DARK, 0.07));
    // Rags of the old cloth, tied to the lattice behind it.
    if (k === 0) p.push(
      rod(at(1.3, 0.38, -0.09), at(2.6, 0.4, -0.09), 0.62, CLOTH, 0.02),
      rod(at(2.6, 0.3, -0.09), at(3.2, 0.5, -0.09), 0.36, CLOTH_DARK, 0.02),
    );
    if (k === 3) p.push(
      rod(at(2.7, 0.4, -0.09), at(3.9, 0.45, -0.09), 0.7, CLOTH, 0.02),
      rod(at(1.0, 0.55, -0.09), at(1.7, 0.6, -0.09), 0.4, CLOTH_DARK, 0.02),
    );
    if (k === 1) p.push(rod(at(3.1, 0.45, -0.09), at(3.9, 0.6, -0.09), 0.5, CLOTH_DARK, 0.02));
  }
  return p;
}
