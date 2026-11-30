import * as THREE from 'three/webgpu';
import { PAL, blend } from './palette';
import { box, cyl, part, type Part } from './util';

// The army's armour, burnt out far from town (internal/game/scenery.go): a wrecked APC, which
// is searched like any wreck, and a battle tank, which is scenery.
//
// Both are vehicles, so like the wrecks in loot.ts they are built in metres and drawn at VEH
// (0.55 units a metre, loot.ts PROPS), facing +x, standing on y = 0, centred on the site's
// spot. The host makes each solid as a box (wreck.go wreckHalf), which the model's hull must
// fill, a little proud of it at the ends:
// - APC: 2.3 x 1.04 tiles (half 1.15 x 0.52), so a hull about 4.2 m long and 1.9 m wide.
// - Battle tank: 2.6 x 1.24 tiles (half 1.3 x 0.62), so a hull about 4.7 m long and 2.25 m
//   wide; the gun may reach about a tile (1.8 m) past the front, which the host keeps clear
//   of rocks and trees too (scenery.go sceneryLook), and nothing else may stick out.
// A tank is never searched, so it is only ever built closed.
//
// The tank is a true main battle tank held to that box (about 0.6 of its size), only a little
// taller than strict scale so it stands beside the army truck; the APC is an 8x8 at about the
// same scale. Both wear the army truck's olive, faded on top, dusty below, rusting; the tank
// burnt out, black from the engine deck and the hatches.

const PI = Math.PI;
const OLIVE = 0x4e5434, OD = PAL.oliveDark, FADED = blend(0x4e5434, 0xa89a74, 0.28);
const HULL = blend(0x4e5434, 0x2a2620, 0.52);
// The burn: paint scorched black, blistered off to bare dark steel and rust beneath.
const SCORCH = 0x211d17, BARE = 0x3c3e3a, RUSTL = blend(PAL.rust, 0x2a2620, 0.15), RUSTM = blend(PAL.rust, 0x2a2620, 0.4);
const BURNT = blend(0x4e5434, 0x4a3a28, 0.45), SKIRT = blend(0x4e5434, 0x2a2620, 0.3);
const MUD = blend(0xa89a74, 0x4a3a28, 0.45), RAMP = blend(0x4e5434, 0xa89a74, 0.72);
const SOOT = 0x2a2620, SOOT2 = 0x3a3226, BURN = 0x4a3a28, DUST = 0xa89a74, RUST = blend(PAL.rust, 0x4e5434, 0.35), RUST2 = 0x523a24;
const INK = PAL.inkWarm, GLASS = 0x263034, TYRE = PAL.rubber, STEELD = PAL.steelDark;
const TRACK = 0x3a2e24, PAINT = 0xb8b090, CAN = 0x6e6a48, LAMP = 0xc8c2a0;

// --- Building blocks (as loot.ts has them) -------------------------------------------------

const bx = (w: number, h: number, d: number, c: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => part(box(w, h, d), c, x, y, z, rx, ry, rz);
const cy = (r: number, h: number, c: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, seg = 8, r2 = r) => part(cyl(r, r2, h, seg), c, x, y, z, rx, ry, rz);
const both = (f: (s: number) => Part[]): Part[] => [...f(1), ...f(-1)];

// A side-on outline, (x, y) pairs, pushed out w across z about the middle.
function slab(pts: number[], w: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) s.lineTo(pts[i], pts[i + 1]);
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 1 });
  g.deleteAttribute('uv');
  g.translate(0, 0, -w / 2);
  return g;
}
const prof = (pts: number[], w: number, c: number, z = 0) => part(slab(pts, w), c, 0, 0, z);

// A top-down outline, (x, z) pairs, standing h high from y0.
function plan(pts: number[], h: number, y0: number, c: number): Part {
  const s = new THREE.Shape();
  s.moveTo(pts[0], -pts[1]);
  for (let i = 2; i < pts.length; i += 2) s.lineTo(pts[i], -pts[i + 1]);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 1 });
  g.deleteAttribute('uv');
  g.rotateX(-PI / 2);
  g.translate(0, y0, 0);
  return { geo: g, color: c };
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
// A bar from a to b, t thick (t2 across, if given).
function rod(ax: number, ay: number, az: number, bx2: number, by: number, bz: number, t: number, c: number, t2 = t): Part {
  const d = V(bx2 - ax, by - ay, bz - az), len = d.length();
  const g = box(len, t, t2);
  const q = new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), d.normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(V((ax + bx2) / 2, (ay + by) / 2, (az + bz) / 2), q, V(1, 1, 1)));
  return { geo: g, color: c };
}
// A run of bars through (x, y) points at z, t thick and w across.
function run(pts: number[], z: number, t: number, w: number, c: number): Part[] {
  const out: Part[] = [];
  for (let i = 2; i < pts.length; i += 2) out.push(rod(pts[i - 2], pts[i - 1], z, pts[i], pts[i + 1], z, t, c, w));
  return out;
}

// Turns parts about a pivot (a hatch on its hinge, a ramp, the turret on its ring).
function swing(ps: Part[], px: number, py: number, pz: number, rx: number, ry: number, rz: number): Part[] {
  const m = new THREE.Matrix4().makeTranslation(px, py, pz)
    .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)))
    .multiply(new THREE.Matrix4().makeTranslation(-px, -py, -pz));
  for (const p of ps) p.geo.applyMatrix4(m);
  return ps;
}

// A flat decal (paint, soot, dust, rust) of two triangles, laid on a top at y, or on a side
// facing ±z (s) at z, or on an end facing ±x at x.
function topDecal(w: number, d: number, c: number, x: number, y: number, z: number, ry = 0): Part {
  const g = new THREE.PlaneGeometry(w, d); g.deleteAttribute('uv');
  return { geo: placed(g, x, y + 0.006, z, -PI / 2, ry), color: c };
}
function placed(g: THREE.BufferGeometry, x: number, y: number, z: number, rx: number, ry: number): THREE.BufferGeometry {
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')).setPosition(x, y, z));
  return g;
}
function sideDecal(w: number, h: number, c: number, x: number, y: number, z: number, s: number): Part {
  const g = new THREE.PlaneGeometry(w, h); g.deleteAttribute('uv');
  return { geo: placed(g, x, y, z + s * 0.006, 0, s > 0 ? 0 : PI), color: c };
}

// A pale stencilled number on a side, as seven-segment bars about h tall.
const SEG: Record<string, string> = { 0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g' };
function stencil(txt: string, c: number, x: number, y: number, z: number, s: number, h = 0.2): Part[] {
  const out: Part[] = [], w = h * 0.5, t = h * 0.16;
  [...txt].forEach((ch, i) => {
    const cx = x + s * (i - (txt.length - 1) / 2) * (w + h * 0.25);
    for (const seg of SEG[ch] ?? '') {
      const hz = 'adg'.includes(seg), dx = seg === 'b' || seg === 'c' ? w / 2 : seg === 'e' || seg === 'f' ? -w / 2 : 0;
      const dy = seg === 'a' ? h / 2 : seg === 'd' ? -h / 2 : seg === 'g' ? 0 : seg === 'b' || seg === 'f' ? h / 4 : -h / 4;
      out.push(sideDecal(hz ? w : t, hz ? t : h / 2, c, cx + s * dx, y + dy, z, s));
    }
  });
  return out;
}

// --- The battle tank ------------------------------------------------------------------------

// Road wheels along a track, and where the track's runs go.
const RW = [-1.62, -1.0, -0.38, 0.24, 0.86, 1.48], RWR = 0.25, RWY = 0.31;
const SPROCKET = [-2.08, 0.52, 0.26], IDLER = [2.06, 0.47, 0.23];
const TZ = 0.88, TW = 0.44;

// One side's running gear: wheels, sprocket, idler, return rollers and the track round them.
// thrown: the track has come off this side and lies trailing behind, a road wheel gone.
function runningGear(s: number, thrown: boolean): Part[] {
  const z = s * TZ, p: Part[] = [];
  RW.forEach((x, i) => {
    if (thrown && i === 4) { p.push(cy(0.05, 0.08, STEELD, x, RWY, z - s * 0.12, PI / 2)); return; } // a bare hub
    const y = thrown ? RWR : RWY;
    p.push(cy(RWR, TW - 0.06, i % 2 ? 0x2c2a24 : TYRE, x, y, z, PI / 2, 0, 0, 8));
    p.push(cy(RWR * 0.7, TW - 0.02, thrown || i % 3 === 1 ? RUST2 : i % 3 ? RUSTM : blend(MUD, RUST2, 0.45), x, y, z, PI / 2, 0, 0, 6));
  });
  const [sx, sy, sr] = SPROCKET, [ix, iy, ir] = IDLER;
  p.push(cy(sr, TW - 0.08, STEELD, sx, sy, z, PI / 2, 0, 0, 8), cy(sr * 0.55, TW, RUST2, sx, sy, z, PI / 2, 0, 0, 6));
  p.push(cy(ir, TW - 0.08, STEELD, ix, iy, z, PI / 2, 0, 0, 8), cy(ir * 0.5, TW, RUSTM, ix, iy, z, PI / 2, 0, 0, 6));
  const t = 0.07;
  if (!thrown) {
    // The bottom run under the wheels, up round the idler and the sprocket, and the top run
    // sagging between the return rollers.
    p.push(...run([-1.9, 0.2, -1.62, 0.035, 1.55, 0.035, 1.95, 0.22], z, t, TW, TRACK));
    p.push(...run([ix + ir + 0.03, iy - 0.05, ix + ir * 0.5, iy + ir + 0.03], z, t, TW, TRACK));
    p.push(...run([1.95, 0.22, ix + ir + 0.03, iy - 0.05], z, t, TW, TRACK));
    p.push(...run([sx - sr - 0.03, sy + 0.05, -1.9, 0.2], z, t, TW, TRACK));
    p.push(...run([sx - sr - 0.03, sy + 0.05, sx - sr * 0.4, sy + sr + 0.03], z, t, TW, TRACK));
    p.push(...run([sx - sr * 0.4, sy + sr + 0.03, -1.3, 0.79, -0.7, 0.73, -0.06, 0.8, 0.55, 0.72, 1.18, 0.8, ix + ir * 0.5, iy + ir + 0.03], z, t, TW, TRACK));
  } else {
    // The track run off the idler and trailing out behind across the ground, pin-broken.
    p.push(...run([2.1, 0.03, 1.2, 0.03, 0.0, 0.035, -1.3, 0.03], z + s * 0.12, 0.05, TW, TRACK));
    p.push(rod(-1.3, 0.03, z + s * 0.12, -2.4, 0.03, z + s * 0.02, 0.05, TRACK, TW));
    p.push(rod(-2.4, 0.03, z + s * 0.02, -3.3, 0.03, z - s * 0.3, 0.05, TRACK, TW));
    p.push(rod(-3.3, 0.03, z - s * 0.3, -3.75, 0.03, z - s * 0.75, 0.05, TRACK, TW));
    for (let x = -3.1; x <= 1.9; x += 0.6) p.push(bx(0.06, 0.03, TW + 0.02, RUSTM, x, 0.07, z + s * (x < -2.4 ? -0.1 : 0.1), 0, x < -2.4 ? 0.4 * s : 0, 0));
    // The missing road wheel, lying on its side by the rear.
    p.push(cy(RWR, 0.12, TYRE, -2.85, 0.06, z + s * 0.32, 0, 0, 0, 10), cy(RWR * 0.7, 0.13, RUST2, -2.85, 0.065, z + s * 0.32, 0, 0, 0, 8));
  }
  return p;
}

export function battleTankProp(_open: boolean): Part[] {
  const HT = 1.1, half = 1.12;
  const p: Part[] = [
    // The lower hull between the tracks with its lower glacis, the upper hull out over the
    // tracks, its glacis sloping down to the nose.
    prof([-2.25, 0.26, -2.32, 0.82, 2.38, 0.82, 1.98, 0.26], 1.3, OD),
    prof([-2.36, 0.78, -2.36, 1.02, -2.28, HT, 1.2, HT, 2.38, 0.86, 2.4, 0.78], half * 2, HULL),
    // The light on the glacis and the dust in its creases.
    rod(1.3, HT + 0.005, 0, 2.36, 0.87, 0, 0.012, BURNT, 2.1),
    bx(0.12, 0.08, 1.9, OD, 2.36, 0.8, 0),
    // The driver's hatch, ajar, his periscopes.
    cy(0.22, 0.05, OD, 1.55, HT - 0.06, 0.0, 0, 0, -0.33, 8),
    ...swing([bx(0.42, 0.04, 0.42, RUSTM, 1.55, HT + 0.02, -0.05)], 1.55, HT + 0.02, -0.26, -1.2, 0, 0),
    bx(0.28, 0.03, 0.3, INK, 1.55, HT - 0.0, 0.02),
    ...[-0.2, 0, 0.2].map((z) => bx(0.06, 0.06, 0.12, GLASS, 1.34, HT + 0.02, z)),
    // Headlamps in their guards, the tow hooks.
    ...both((s) => [
      bx(0.1, 0.1, 0.14, LAMP, 2.32, 0.92, s * 0.85), rod(2.28, 0.86, s * 0.76, 2.38, 1.0, s * 0.76, 0.03, OD), rod(2.28, 0.86, s * 0.94, 2.38, 1.0, s * 0.94, 0.03, OD),
      bx(0.16, 0.1, 0.1, STEELD, 2.1, 0.32, s * 0.5), bx(0.16, 0.1, 0.1, STEELD, -2.32, 0.4, s * 0.5),
    ]),
    // The engine deck: grilles, a raised louvre, soot from the fire that gutted it.
    bx(1.3, 0.06, 1.6, SCORCH, -1.55, HT + 0.03, 0),
    ...[-2.1, -1.9, -1.7, -1.5, -1.3, -1.1].map((x) => bx(0.06, 0.03, 1.5, INK, x, HT + 0.07, 0)),
    topDecal(1.9, 1.7, SOOT, -1.4, HT + 0.06, 0.05, 0.1),
    topDecal(0.8, 0.9, SOOT2, -0.55, HT, 0.6, 0.6),
    topDecal(0.6, 0.6, BURN, -0.75, HT, -0.65, -0.3),
    // The front deck blistered: paint gone to rust and bare steel either side of the turret.
    topDecal(0.55, 0.4, RUSTL, 0.95, HT, 0.6, 0.4), topDecal(0.5, 0.35, BARE, 0.75, HT, -0.62, -0.2),
    topDecal(0.7, 0.5, RUSTM, -0.9, HT, 0.0, 0.2),
    // The back plate, its exhaust black, a burst stowage box.
    bx(0.04, 0.22, 1.3, INK, -2.38, 0.92, 0), bx(0.03, 0.3, 1.5, SOOT, -2.39, 0.66, 0),
    // Fuel drums cradled on the back, one gone.
    cy(0.15, 0.75, RUST2, -2.44, 1.0, 0.45, PI / 2, 0, 0, 8), bx(0.06, 0.06, 0.95, STEELD, -2.4, 0.86, 0.3),
    // Front fenders, the mudflaps.
    ...both((s) => [bx(0.5, 0.04, 0.46, RUSTM, 2.25, 0.8, s * 0.88, 0, 0, -0.35)]),
  ];

  // The running gear: the far side (-z) has thrown its track, which trails out behind; the
  // near side's sags.
  p.push(...runningGear(1, false), ...runningGear(-1, true));

  // Side skirts: armoured panels over the top of each track, two gone on the near side, the
  // last one hanging.
  const SK = [1.6, 0.8, 0.0, -0.8, -1.6];
  for (const s of [1, -1]) SK.forEach((x, i) => {
    const z = s * (half + 0.01);
    if (s < 0 ? i === 1 || i === 3 : i === 2) return;
    if (s < 0 && i === 4) { p.push(...swing([bx(0.78, 0.46, 0.05, RUSTM, x, 0.6, z)], x + 0.38, 0.83, z, 0, 0, -0.35)); return; }
    p.push(bx(0.78, 0.46, 0.05, i === 3 ? BURNT : i % 2 ? SKIRT : blend(SKIRT, OD, 0.3), x, 0.6, z));
    p.push(bx(0.78, 0.07, 0.06, i % 2 ? blend(FADED, RUSTM, 0.45) : blend(FADED, SOOT, 0.35), x, 0.8, z));
  });
  // The front skirt, bent, and the dropped one lying flat ahead of the near track.
  p.push(...both((s) => [bx(0.5, 0.4, 0.05, RUSTM, 2.1, 0.58, s * (half + 0.01), 0, 0, 0.35)]));
  p.push(bx(0.8, 0.05, 0.46, BURNT, 2.8, 0.025, -1.2, 0, -0.7, 0.04), bx(0.6, 0.012, 0.2, RUST2, 2.8, 0.055, -1.2, 0, -0.7, 0));
  // Rust, dust and scorch down the sides, the hull's own tactical number on the skirts.
  for (const s of [1, -1]) {
    const z = s * (half + 0.04);
    p.push(sideDecal(0.5, 0.18, DUST, 1.6, 0.47, z, s), sideDecal(0.7, 0.16, DUST, 0.0, 0.46, z, s), sideDecal(0.4, 0.3, RUST, -1.6, 0.58, z, s));
    p.push(sideDecal(0.12, 0.32, RUST2, s > 0 ? 0.1 : 0.7, 0.6, z, s));
    // Scorch licked down the skirts from the deck, a panel burnt to bare steel, rust weeping.
    p.push(sideDecal(1.6, 0.14, SCORCH, -1.3, 0.76, z, s), sideDecal(0.4, 0.26, s > 0 ? BARE : RUSTL, s > 0 ? -0.7 : 0.85, 0.55, z, s), sideDecal(0.3, 0.2, RUSTL, s > 0 ? 0.95 : -0.9, 0.5, z, s));
  }
  p.push(...stencil('31', blend(PAINT, SOOT, 0.3), 0.0, 0.62, -(half + 0.04), -1, 0.18));
  // Tow cables along the deck edges, eyes at both ends.
  for (const s of [1, -1]) {
    const z = s * 0.98;
    p.push(rod(-1.9, HT + 0.03, z, 0.9, HT + 0.03, z, 0.045, 0x5a5044), bx(0.12, 0.05, 0.1, STEELD, -1.95, HT + 0.03, z), bx(0.12, 0.05, 0.1, STEELD, 0.95, HT + 0.03, z));
  }
  // Stowage bins along the near deck, one burst open.
  p.push(bx(0.6, 0.18, 0.2, SCORCH, -0.3, HT + 0.09, -1.0), bx(0.5, 0.16, 0.2, BURNT, 0.5, HT + 0.08, -1.0));
  p.push(bx(0.5, 0.18, 0.18, CAN, -0.6, HT + 0.09, 1.0, 0, 0.1, 0), bx(0.52, 0.02, 0.2, INK, -0.6, HT + 0.19, 1.0, 0, 0.1, 0));

  p.push(...turret());
  return p;
}

// The turret, built facing +x about its ring and then traversed a little off the bow, the gun
// dropped on its trunnions.
function turret(): Part[] {
  const y0 = 1.12, R = -0.15;
  const t: Part[] = [
    // The turret ring's dark gap, the turret in two steps: a wedge-fronted lower and a
    // smaller upper, the bustle out behind.
    cy(0.85, 0.05, INK, 0, y0, 0, 0, 0, 0, 10),
    plan([1.1, 0.32, 0.72, 0.9, -0.95, 0.9, -1.4, 0.72, -1.4, -0.72, -0.95, -0.9, 0.72, -0.9, 1.1, -0.32], 0.3, y0, BURNT),
    plan([0.95, 0.28, 0.62, 0.8, -0.9, 0.8, -1.3, 0.64, -1.3, -0.64, -0.9, -0.8, 0.62, -0.8, 0.95, -0.28], 0.13, y0 + 0.3, blend(FADED, BURN, 0.32)),
    // The mantlet and the gun drooped on its trunnions.
    bx(0.24, 0.3, 0.58, OD, 1.2, y0 + 0.2, 0),
    ...swing([
      cy(0.095, 1.1, BURNT, 1.85, y0 + 0.2, 0, 0, 0, PI / 2, 8),
      cy(0.125, 0.46, RUSTM, 2.6, y0 + 0.2, 0, 0, 0, PI / 2, 8),
      cy(0.08, 1.3, blend(OLIVE, SOOT, 0.3), 3.45, y0 + 0.2, 0, 0, 0, PI / 2, 8, 0.09),
      cy(0.09, 0.14, SOOT, 4.15, y0 + 0.2, 0, 0, 0, PI / 2, 8),
    ], 1.2, y0 + 0.2, 0, 0, 0, -0.09),
    // Smoke dischargers either side of the mantlet.
    ...both((s) => [bx(0.3, 0.1, 0.18, OD, 0.5, y0 + 0.35, s * 0.86, 0, s * 0.3, 0), bx(0.04, 0.09, 0.16, INK, 0.66, y0 + 0.37, s * 0.83, 0, s * 0.3, 0)]),
    // The commander's cupola with its hatch thrown open, burnt black inside; the loader's
    // hatch up on the other side.
    cy(0.28, 0.14, OD, -0.4, y0 + 0.48, 0.42, 0, 0, 0, 10),
    cy(0.21, 0.02, INK, -0.4, y0 + 0.56, 0.42, 0, 0, 0, 10),
    ...[0, 1, 2, 3, 4].map((i) => { const a = -0.6 + i * 0.5; return bx(0.05, 0.06, 0.08, GLASS, -0.4 + Math.cos(a) * 0.28, y0 + 0.5, 0.42 + Math.sin(a) * 0.28, 0, -a, 0); }),
    ...swing([cy(0.24, 0.05, SCORCH, -0.4, y0 + 0.58, 0.42, 0, 0, 0, 10)], -0.64, y0 + 0.58, 0.42, 0, 0, 1.7),
    bx(0.4, 0.04, 0.4, OD, -0.4, y0 + 0.44, -0.42),
    bx(0.3, 0.02, 0.3, INK, -0.4, y0 + 0.465, -0.42),
    ...swing([bx(0.4, 0.04, 0.4, RUSTM, -0.4, y0 + 0.47, -0.42)], -0.4, y0 + 0.47, -0.64, 1.9, 0, 0),
    // Soot licking out of the hatches and over the roof, rust on the bare steel.
    topDecal(0.9, 0.7, SOOT, -0.5, y0 + 0.43, 0.35, 0.3),
    topDecal(0.6, 0.5, SOOT2, -0.2, y0 + 0.43, -0.3, -0.2),
    topDecal(0.7, 0.42, RUSTL, 0.35, y0 + 0.43, 0.25, 0.5), topDecal(0.6, 0.5, BARE, -0.95, y0 + 0.43, -0.3, 0.2),
    topDecal(0.5, 0.45, SOOT2, 0.45, y0 + 0.432, -0.35, -0.5),
    topDecal(0.5, 0.6, SCORCH, -1.0, y0 + 0.432, 0.35, -0.4),
    // The gunner's sight box, the bustle's stowage rack with bedrolls and boxes in it.
    bx(0.3, 0.2, 0.22, OD, 0.45, y0 + 0.52, -0.5), bx(0.03, 0.12, 0.16, GLASS, 0.61, y0 + 0.52, -0.5),
    bx(0.5, 0.04, 1.5, STEELD, -1.65, y0 + 0.08, 0),
    rod(-1.9, y0 + 0.36, -0.72, -1.9, y0 + 0.36, 0.72, 0.04, STEELD),
    ...both((s) => [rod(-1.4, y0 + 0.36, s * 0.74, -1.9, y0 + 0.36, s * 0.72, 0.04, STEELD), rod(-1.9, y0 + 0.08, s * 0.72, -1.9, y0 + 0.36, s * 0.72, 0.04, STEELD)]),
    cy(0.13, 0.65, CAN, -1.62, y0 + 0.24, 0.35, PI / 2, 0, 0, 6), cy(0.12, 0.5, 0x5e5a3c, -1.66, y0 + 0.23, -0.35, PI / 2, 0, 0, 6),
    bx(0.34, 0.22, 0.3, OD, -1.7, y0 + 0.2, 0.0),
    // Stowage boxes on the turret's flanks, a stencilled number on each.
    ...both((s) => [bx(0.8, 0.26, 0.16, s > 0 ? SCORCH : BURNT, -0.4, y0 + 0.17, s * 0.98), bx(0.8, 0.05, 0.18, s > 0 ? RUSTM : blend(FADED, SOOT, 0.3), -0.4, y0 + 0.31, s * 0.98)]),
    ...stencil('2-14', blend(PAINT, SOOT, 0.45), 0.4, y0 + 0.15, 0.9, 1, 0.13),
    ...stencil('2-14', PAINT, 0.4, y0 + 0.15, -0.9, -1, 0.13),
    // The antenna mounts, one whip still up, bent over, the other snapped.
    cy(0.05, 0.1, STEELD, -1.15, y0 + 0.48, 0.55, 0, 0, 0, 6), cy(0.05, 0.1, STEELD, -1.15, y0 + 0.48, -0.55, 0, 0, 0, 6),
    rod(-1.15, y0 + 0.5, -0.55, -1.25, y0 + 1.6, -0.62, 0.025, STEELD), rod(-1.25, y0 + 1.6, -0.62, -1.75, y0 + 2.0, -0.7, 0.02, STEELD),
    rod(-1.15, y0 + 0.5, 0.55, -1.17, y0 + 0.75, 0.55, 0.025, STEELD),
    // The roof machine gun on its mount by the loader's hatch, pointing at the sky.
    cy(0.03, 0.15, STEELD, -0.1, y0 + 0.5, -0.5, 0, 0, 0, 5),
    rod(-0.3, y0 + 0.56, -0.5, 0.3, y0 + 0.7, -0.55, 0.05, INK),
  ];
  return swing(t, 0, 0, 0, 0, 0.3, 0).map((q) => { q.geo.translate(R, 0, 0); return q; });
}

// --- The APC --------------------------------------------------------------------------------

// A wrecked armoured personnel carrier on eight wheels: the boxy hull with its sloped nose, a
// small turret, roof hatches, the troop ramp at the back. Searched: the ramp down on an
// emptied troop bay, the roof hatch thrown open, kit pulled out onto the ramp and the dirt.
export function apcProp(open: boolean): Part[] {
  const body = 0x525834, half = 0.95, HT = 1.72, r = 0.37, wz = 0.8;
  const camo = 0x3c3a26, camo2 = 0x4a3e2a;
  const p: Part[] = [
    // The lower hull between the wheels, with its belly plate rising to the nose.
    prof([-2.1, 0.5, -2.1, 1.0, 2.1, 1.0, 1.9, 0.5, 1.6, 0.38, -1.8, 0.38], 1.3, OD),
    // The upper hull out over the wheels: a long sloped glacis to the nose, near-vertical
    // sides, the flat roof.
    prof([-2.12, 0.9, -2.12, HT - 0.04, -2.06, HT, 0.75, HT, 2.08, 1.18, 2.14, 0.9], half * 2, body),
    // The light along the roof and down the glacis.
    rod(0.75, HT + 0.004, 0, 2.08, 1.184, 0, 0.012, blend(body, DUST, 0.25), 1.8),
    topDecal(2.7, 1.7, blend(body, DUST, 0.18), -0.65, HT, 0),
    // Camouflage blotches.
    topDecal(0.9, 0.7, camo, -1.2, HT, 0.4, 0.5), topDecal(0.7, 0.6, camo2, 0.2, HT, -0.45, -0.4), topDecal(0.6, 0.5, camo, -0.5, HT, -0.2, 1.0),
    // The trim vane folded on the glacis, the headlamps, the tow eyes.
    rod(1.25, 1.52, 0, 1.75, 1.32, 0, 0.05, OD, 1.6),
    ...both((s) => [
      bx(0.06, 0.1, 0.16, LAMP, 2.13, 1.05, s * 0.72), rod(2.06, 1.0, s * 0.62, 2.2, 1.12, s * 0.62, 0.03, OD),
      bx(0.14, 0.1, 0.1, STEELD, 2.05, 0.48, s * 0.4), bx(0.14, 0.1, 0.1, STEELD, -2.16, 0.6, s * 0.4),
    ]),
    // Mud thrown up over the nose and the tail.
    rod(1.92, 0.5, 0, 2.12, 0.9, 0, 0.012, MUD, 1.25),
    // The driver's hatch with its vision blocks, set far forward on the left.
    bx(0.4, 0.06, 0.4, OD, 1.05, 1.45, -0.45, 0, 0, -0.42),
    ...[-0.6, -0.45, -0.3].map((z) => bx(0.05, 0.07, 0.11, GLASS, 1.28, 1.36, z, 0, 0, -0.42)),
    // The engine grille on the right of the glacis, sooted, with the exhaust out the side.
    ...[0.3, 0.45, 0.6].map((z) => bx(0.6, 0.03, 0.05, INK, 1.5, 1.39, z, 0, 0, -0.42)),
    bx(0.5, 0.18, 0.06, STEELD, 1.0, 1.3, half + 0.03), sideDecal(1.3, 0.5, SOOT, 0.35, 1.42, half + 0.01, 1),
    sideDecal(1.1, 0.16, SOOT2, -0.6, 1.62, half + 0.012, 1),
    rod(1.05, 1.6, 0.42, 1.95, 1.235, 0.42, 0.012, SOOT, 0.7), rod(0.85, 1.685, 0.55, 1.2, 1.54, 0.6, 0.012, SOOT2, 0.4),
    topDecal(1.4, 0.45, SOOT, 0.0, HT, 0.72, 0.05), topDecal(0.9, 0.35, SOOT2, -1.0, HT, 0.75, -0.05),
    // Wheel stations: arches cut dark under the hull's sides.
    ...both((s) => [bx(4.1, 0.08, 0.1, OD, 0, 0.94, s * (half - 0.03))]),
    // Vision blocks down both sides, the side door's outline on the near side.
    ...both((s) => [-1.5, -0.8, -0.1].map((x) => bx(0.14, 0.08, 0.04, GLASS, x, 1.5, s * (half + 0.01)))),
    // Stowage: boxes along the upper sides, jerrycans racked at the back corners.
    ...both((s) => [
      bx(0.7, 0.24, 0.1, OD, -0.95, 1.22, s * (half + 0.05)), bx(0.5, 0.24, 0.1, CAN, 0.05, 1.22, s * (half + 0.05)),
      bx(0.04, 0.24, 0.03, STEELD, -0.6, 1.22, s * (half + 0.11)),
    ]),
    ...both((s) => [bx(0.12, 0.34, 0.24, OD, -2.2, 1.22, s * 0.7), bx(0.12, 0.34, 0.24, PAL.oliveDark, -2.2, 1.22, s * 0.44)]),
    bx(0.02, 0.06, 0.2, RUST, -2.27, 1.38, 0.7),
    // Dust, rust and a stencilled number on the sides.
    ...both((s) => [
      sideDecal(4.1, 0.3, MUD, -0.05, 1.05, s * (half + 0.003), s), sideDecal(3.9, 0.1, DUST, -0.1, 1.24, s * (half + 0.002), s),
      ...[-1.55, -0.75, 0.75, 1.55].map((x, i) => sideDecal(0.5 + (i % 2) * 0.2, 0.18, MUD, x + 0.05 * s, 1.3, s * (half + 0.004), s)),
      sideDecal(3.6, 0.3, MUD, 0, 0.72, s * 0.65, s),
      sideDecal(0.5, 0.3, RUST, -1.85, 1.15, s * half, s), sideDecal(0.15, 0.3, RUST2, 1.3, 1.25, s * half, s),
    ]),
    // Rust run down from the roof line and the stowage boxes.
    ...both((s) => [-1.9, -1.7, -1.2, -0.35, -0.2, 0.55, 0.85, 1.2].map((x, i) => sideDecal(0.05 + (i % 2) * 0.05, 0.4 + (i % 3) * 0.16, i % 3 === 1 ? RUSTL : RUST2, x, HT - 0.22 - (i % 3) * 0.08, s * (half + 0.005), s))),
    // A panel up front shot through and scorched: the hits bright on the black.
    ...both((s) => [
      sideDecal(0.62, 0.42, SCORCH, s > 0 ? 1.45 : -0.1, 1.42, s * (half + 0.006), s),
      ...[[0, 0], [0.16, 0.1], [-0.14, 0.08], [0.08, -0.12], [-0.2, -0.1], [0.24, -0.04]].map(([dx, dy], i) => sideDecal(0.05, 0.05, i % 2 ? PAL.steelLit : RUSTL, (s > 0 ? 1.45 : -0.1) + dx, 1.42 + dy, s * (half + 0.009), s)),
    ]),
    topDecal(0.7, 0.6, SOOT2, 0.5, HT, -0.55, 0.4), topDecal(0.5, 0.35, BURN, 0.9, HT, -0.3, -0.3),
    topDecal(0.8, 0.5, SOOT, 0.55, HT + 0.001, -0.6, 0.2), topDecal(0.6, 0.4, RUSTM, -1.75, HT + 0.001, -0.45, 0.3),
    topDecal(1.0, 0.6, SOOT2, -0.5, HT + 0.002, -0.15, 0.7), topDecal(0.45, 0.3, RUSTL, -0.25, HT + 0.002, 0.5, -0.4),
    ...stencil('4-07', PAINT, -1.35, 1.42, half + 0.01, 1, 0.13),
    ...stencil('4-07', PAINT, -1.35, 1.42, -(half + 0.01), -1, 0.13),
    // The small turret: a squat box, its cannon, smoke dischargers, the commander's cupola.
    cy(0.42, 0.06, OD, 0.15, HT + 0.03, 0.15, 0, 0, 0, 8),
    ...swing([
      plan([0.45, 0.22, 0.25, 0.38, -0.4, 0.38, -0.45, 0.25, -0.45, -0.25, -0.4, -0.38, 0.25, -0.38, 0.45, -0.22], 0.3, HT + 0.06, body),
      plan([0.35, 0.18, 0.2, 0.3, -0.38, 0.3, -0.38, -0.3, 0.2, -0.3, 0.35, -0.18], 0.06, HT + 0.36, blend(body, DUST, 0.22)),
      bx(0.12, 0.16, 0.22, OD, 0.5, HT + 0.2, 0),
      cy(0.04, 1.2, STEELD, 1.1, HT + 0.18, 0, 0, 0, PI / 2 - 0.08, 6),
      cy(0.055, 0.2, OD, 0.7, HT + 0.2, 0, 0, 0, PI / 2 - 0.08, 6),
      ...both((s) => [0, 1].map((i) => cy(0.04, 0.16, OD, 0.25 - i * 0.09, HT + 0.32, s * 0.36, 0, 0, -0.9, 5))),
      bx(0.14, 0.12, 0.1, GLASS, 0.25, HT + 0.42, -0.16),
    ], 0.15, 0, 0.15, 0, -0.35, 0),
    // The aerial on the back, bent.
    cy(0.04, 0.08, STEELD, -1.85, HT + 0.04, -0.7, 0, 0, 0, 5),
    rod(-1.85, HT + 0.05, -0.7, -1.95, HT + 1.0, -0.78, 0.022, STEELD), rod(-1.95, HT + 1.0, -0.78, -2.3, HT + 1.25, -0.8, 0.018, STEELD),
  ];
  // Eight wheels in two pairs of axles, the back two on the right flat.
  for (const [i, x] of [1.55, 0.75, -0.75, -1.55].entries()) for (const s of [1, -1]) {
    const flat = s > 0 && i >= 2, y = flat ? r * 0.78 : r, z = s * wz;
    p.push(part(cyl(r, r, 0.32, 12), TYRE, x, y, z, PI / 2, 0, 0, 1, 1, flat ? 0.78 : 1));
    p.push(cy(r * 0.55, 0.34, flat ? RUST2 : i % 2 ? MUD : blend(OD, MUD, 0.4), x, y, z, PI / 2, 0, 0, 8));
    p.push(bx(0.12, 0.12, 0.04, STEELD, x, y, z + s * 0.18));
  }
  // Mud flaps and the wheel wells' dark behind the tyres.
  p.push(...both((s) => [bx(1.0, 0.5, 0.08, INK, 1.15, 0.62, s * 0.62), bx(1.0, 0.5, 0.08, INK, -1.15, 0.62, s * 0.62)]));

  // The roof's troop hatches over the bay, and the rear ramp.
  const hatchX = -1.15;
  if (open) {
    p.push(
      // The ramp down on the ground, its inner face and treads up; the bay dark behind it with
      // the benches either side, emptied.
      ...swing([
        bx(0.08, 1.15, 1.5, RAMP, -2.14, 1.02, 0),
        ...[0.75, 1.0, 1.25, 1.5].map((y) => bx(0.03, 0.05, 1.3, INK, -2.09, y, 0)),
        bx(0.02, 0.18, 1.5, INK, -2.095, 0.55, 0),
      ], -2.14, 0.45, 0, 0, 0, 1.95),
      bx(0.03, 1.1, 1.5, INK, -2.11, 1.05, 0),
      // The bay's mouth framed in worn steel, and its dark seen from above through the opened
      // rear roof hatches.
      ...both((s) => [bx(0.06, 1.15, 0.08, PAL.steel, -2.16, 1.05, s * 0.79)]), bx(0.06, 0.08, 1.66, PAL.steel, -2.16, 1.62, 0),
      bx(0.5, 0.02, 1.2, INK, -1.8, HT + 0.005, 0),
      ...both((s) => [bx(0.6, 0.06, 0.3, CAN, -1.95, 0.85, s * 0.5)]),
      // The rear roof hatch thrown open on its hinge, the bay seen through it.
      bx(0.8, 0.02, 0.9, INK, hatchX, HT + 0.005, 0.25),
      ...swing([bx(0.8, 0.05, 0.9, body, hatchX, HT + 0.03, 0.25), bx(0.6, 0.012, 0.7, SOOT2, hatchX, HT + 0.057, 0.25)], hatchX, HT + 0.03, 0.7, -2.6, 0, 0),
      bx(0.4, 0.25, 0.3, OD, hatchX - 0.1, HT - 0.12, 0.05),
      // Kit dragged out: ammunition boxes and a jerrycan on the ramp and the dirt, a pack, a
      // stretcher, a helmet.
      bx(0.46, 0.26, 0.26, OLIVE, -2.8, 0.4, 0.35, 0, 0.3, -0.42), bx(0.44, 0.24, 0.24, OD, -3.25, 0.12, -0.45, 0, -0.5, 0),
      bx(0.42, 0.02, 0.22, PAINT, -3.25, 0.245, -0.45, 0, -0.5, 0),
      bx(0.16, 0.46, 0.32, PAL.medRed, -3.55, 0.16, 0.45, PI / 2 - 0.1, 0.6, 0),
      bx(0.5, 0.3, 0.34, PAL.canvas, -3.65, 0.15, -0.05, 0, 0.9, 0.1), cy(0.11, 0.5, PAL.canvasLight, -3.62, 0.36, -0.05, PI / 2, 0.9, 0, 6),
      bx(1.6, 0.05, 0.5, PAL.canvasLight, -2.6, 0.06, -1.1, 0, 0.25, 0), rod(-3.4, 0.06, -1.32, -1.8, 0.06, -0.92, 0.035, STEELD),
      part(cyl(0.15, 0.21, 0.15, 8), OD, -2.95, 0.075, 1.05),
      bx(0.34, 0.12, 0.24, PAL.medWhite, -4.0, 0.06, -0.6, 0, 0.4, 0), bx(0.06, 0.005, 0.18, PAL.medRed, -4.0, 0.123, -0.6, 0, 0.4, 0), bx(0.2, 0.005, 0.06, PAL.medRed, -4.0, 0.123, -0.6, 0, 0.4, 0),
    );
  } else {
    p.push(
      // The ramp shut, with its door and hinges; the roof hatches closed.
      bx(0.08, 1.2, 1.56, OD, -2.14, 1.08, 0),
      bx(0.02, 0.9, 0.6, OLIVE, -2.19, 1.13, -0.35), bx(0.02, 0.9, 0.012, INK, -2.205, 1.13, -0.05),
      bx(0.06, 0.1, 0.06, STEELD, -2.2, 1.15, -0.1),
      ...[-0.55, 0.55].map((z) => bx(0.1, 0.1, 0.2, STEELD, -2.18, 0.5, z)),
      bx(0.8, 0.05, 0.9, body, hatchX, HT + 0.025, 0.25), bx(0.82, 0.02, 0.02, INK, hatchX, HT + 0.05, 0.25),
    );
  }
  // The front roof hatch beside the turret, open either way: the crew got out.
  p.push(bx(0.4, 0.02, 0.4, INK, 0.45, HT + 0.005, -0.62), ...swing([bx(0.42, 0.04, 0.42, body, 0.45, HT + 0.02, -0.62)], 0.24, HT + 0.02, -0.62, 0, 0, 1.9));
  return p;
}
