import * as THREE from 'three/webgpu';
import { blend, darker, lighter, PAL } from './palette';
import { box, cyl, part, type Part } from './util';

// A crashed army helicopter out in open country (internal/game/scenery.go), searched from
// beside its fuselage: the same Huey as the one that flies the supply drops (heli.ts), the
// same army's olive drab, brought down. It came in sliding: a gouge and a scorched patch
// behind it, the nose crumpled into a heap of thrown dirt, the skids torn off from under it,
// rolled a little onto its left side. The tail boom snapped off at the cabin and lies on its
// side behind, the fin flat on the ground and the tail rotor thrown clear of it. One main blade
// is still on the bent mast and droops over the nose to the ground; the other broke off and
// lies alongside the boom. The engine's cowling was torn off and lies beside it, the engine
// sooted up the back. The cabin's door is slid open, a stretcher half out of it and the medical
// cases beside it; searched, the cases are open and emptied and a panel is pulled off the nose.
//
// Built in metres and drawn at VEH (0.55 units a metre, loot.ts PROPS) like the wrecks, so it
// keeps the vehicles' proportion rather than the flying Huey's true size: the Huey's own hull,
// lofted through the same sections as heli.ts, taken down to about 0.78 of it. It faces +x
// (the nose), stands on y = 0, the fuselage centred on the site's spot. The host makes the
// fuselage solid as a box of 3.0 x 1.2 tiles (wreck.go wreckHalf, half 1.5 x 0.6): about
// 5.5 m long and 2.2 m wide here, which the hull fills. The tail boom (behind, -x), the broken
// rotor blades and the debris are only looks, low or thin, that survivors walk through; the
// host keeps about 2.6 tiles (4.7 m) past each end of the box and 0.4 tiles (0.73 m) past each
// side clear of rocks and trees for them (scenery.go sceneryLook), and they keep within that.

// The army truck's olive (loot.ts armyProp), sun-faded a step further on top and grimed dark
// under, so the hull's parts part by value at game zoom; the crash's own colours.
const OD = 0x565c38, OD_FADE = blend(OD, 0xa89a74, 0.34), OD_DARK = 0x33361f;
const GLASS = 0x2b3836, GLASS_SKY = 0x56665c, ROOF_GLASS = 0x3e5a44, FRAME = darker(OD, 0.6);
const INSIDE = 0x1a1b14, FLOOR = 0x2e2e24, SEAT = 0xb8422a, SEAT_DARK = 0x7a2c1c, BARE = 0xa6a490;
const STEEL = PAL.steel, STEEL_DARK = PAL.steelDark, STEEL_LIT = PAL.steelLit, BLACK = PAL.ink, STENCIL = 0x9a9578;
const BLADE = 0x3c3d36, TIP = blend(PAL.hardHat, 0x5a5648, 0.62), TAIL_RED = PAL.medRed, TAIL_WHITE = PAL.medWhite;
const SOOT = 0x26231b, BURNT = 0x2e2820, SCORCH = 0x2c271e, CHAR = 0x17140f, ASH = 0x77725e, TORN = 0x141410;
const CASE = PAL.olive, CASE_DARK = PAL.oliveDark, CROSS = PAL.medRed, WHITE = PAL.medWhite;

// The hull's pose: built in the flyer's frame (nose at x 3.95, belly at y 0.54), centred,
// taken down to the wreck's size, rolled onto its left side and its nose dipped.
const HULL_CX = 0.5, HULL_BELLY = 0.54;
const HULL_S = new THREE.Vector3(0.78, 0.76, 0.8);
const HULL_ROLL = -0.3, HULL_PITCH = -0.07;
const HULL_AT = new THREE.Vector3(0, 0.16, 0.14);

const hash = (a: number, b: number, c: number): number => { const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return s - Math.floor(s); };
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// A box w x h x d at (x, y, z) turned by (rx, ry, rz).
const bx = (w: number, h: number, d: number, c: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): Part => part(box(w, h, d), c, x, y, z, rx, ry, rz);

// A round tube r thick from a to b (heli.ts's).
function tube(a: THREE.Vector3, b: THREE.Vector3, r: number, c: number, seg = 5): Part {
  const d = b.clone().sub(a), len = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(v3(0, 1, 0), d.normalize());
  const e = new THREE.Euler().setFromQuaternion(q);
  return part(new THREE.CylinderGeometry(r, r, len, seg, 1, true), c, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, e.x, e.y, e.z);
}

// A flat slab from a to b, w wide and t thick, its width kept level and then turned by roll
// about its length: a rotor blade, a plank, a stretcher pole.
function slab(a: THREE.Vector3, b: THREE.Vector3, w: number, t: number, c: number, roll = 0): Part {
  const x = b.clone().sub(a), len = x.length();
  x.normalize();
  const z = x.clone().cross(v3(0, 1, 0)).normalize(), y = z.clone().cross(x);
  const m = new THREE.Matrix4().makeBasis(x, y, z).multiply(new THREE.Matrix4().makeRotationX(roll));
  const g = box(len, t, w).applyMatrix4(m);
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return { geo: g, color: c };
}

// Moves every vertex of the parts by f, which depends only on where the vertex is, so faces
// that shared an edge still share it: dents, a crumpled nose.
function warp(parts: Part[], f: (v: THREE.Vector3) => void): Part[] {
  const v = new THREE.Vector3();
  for (const p of parts) {
    const a = p.geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) {
      v.set(a.getX(i), a.getY(i), a.getZ(i));
      f(v);
      a.setXYZ(i, v.x, v.y, v.z);
    }
  }
  return parts;
}
function place(parts: Part[], m: THREE.Matrix4): Part[] {
  for (const p of parts) p.geo.applyMatrix4(m);
  return parts;
}

// A hull lofted through cross-sections, nose first, as heli.ts lofts the flyer's: each section
// the ring's shape at its own middle height, half width and half height, the ring's points
// marked 1 taken in by `door` on its right side where the cargo door stands open. The faces
// come back one part a colour, painted by where they are and which way they face.
type Ring = [number, number, number?][];
interface Sec { x: number; y: number; w: number; h: number; door?: number }
type Paint = (x: number, y: number, z: number, n: THREE.Vector3, inside: boolean) => number;

function loft(secs: Sec[], ring: Ring, paint: Paint, torn = 0, tornColor = TORN): Part[] {
  const pts = secs.map((s) => ring.map(([u, v, d]) => {
    const inside = !!(d && s.door);
    return { p: v3(s.x, s.y + v * s.h, u * s.w - (inside ? s.door! : 0)), inside };
  }));
  const by = new Map<number, number[]>();
  const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, col: number) => {
    let arr = by.get(col);
    if (!arr) by.set(col, arr = []);
    arr.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };
  const area = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => e1.subVectors(b, a).cross(e2.subVectors(c, a)).length();
  const R = ring.length;
  for (let i = 0; i + 1 < secs.length; i++) {
    for (let j = 0; j < R; j++) {
      const A = pts[i][j], B = pts[i + 1][j], C = pts[i][(j + 1) % R], D = pts[i + 1][(j + 1) % R];
      const a = A.p, b = B.p, c = C.p, d = D.p;
      const t1 = area(a, c, b) > 1e-5, t2 = area(c, d, b) > 1e-5;
      if (!t1 && !t2) continue;
      n.copy(t1 ? e1.subVectors(c, a).cross(e2.subVectors(b, a)) : e1.subVectors(d, c).cross(e2.subVectors(b, c))).normalize();
      const mx = (a.x + b.x + c.x + d.x) / 4, my = (a.y + b.y + c.y + d.y) / 4, mz = (a.z + b.z + c.z + d.z) / 4;
      const col = paint(mx, my, mz, n, A.inside || B.inside || C.inside || D.inside);
      if (t1) tri(a, c, b, col);
      if (t2) tri(c, d, b, col);
    }
  }
  for (const [i, sign] of [[0, 1], [secs.length - 1, -1]] as const) {
    const ring0 = pts[i], m = new THREE.Vector3();
    for (const q of ring0) m.add(q.p);
    m.divideScalar(R);
    for (let j = 0; j < R; j++) {
      const a = ring0[j].p, b = ring0[(j + 1) % R].p;
      if (area(m, a, b) < 1e-6) continue;
      n.copy(e1).normalize();
      const col = sign === torn ? tornColor : paint(m.x, m.y, m.z, n, false); // a torn-off end: a dark hole, or bare metal
      if (n.x * sign > 0) tri(m, a, b, col);
      else tri(m, b, a, col);
    }
  }
  return [...by].map(([col, arr]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
    return { geo: g, color: col };
  });
}

// heli.ts's sections: the hull a rounded box with its door marks; the cowling and boom round.
const HULL_RING: Ring = [
  [0, -1], [0.25, -1], [0.62, -0.99], [0.9, -0.93], [1, -0.75], [1, -0.75, 1], [1, 0, 1], [1, 0.72, 1], [1, 0.72],
  [0.96, 0.88], [0.72, 0.99], [0.25, 1.03], [0, 1.04],
  [-0.25, 1.03], [-0.72, 0.99], [-0.96, 0.88], [-1, 0.72], [-1, 0], [-1, -0.75], [-0.9, -0.93], [-0.62, -0.99], [-0.25, -1],
];
const ROUND_RING = (n: number, sq: number): Ring => Array.from({ length: n }, (_, k) => {
  const a = (k / n) * Math.PI * 2 - Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
  return [Math.sign(c) * Math.abs(c) ** sq, Math.sign(s) * Math.abs(s) ** sq];
});

// Worn olive drab, as on the flyer, and more so: sun-faded on top, grimy under, sooted in
// patches, a few panels scraped to the primer.
function worn(x: number, y: number, z: number, n: THREE.Vector3): number {
  const h = hash(Math.round(x * 2), Math.round(y * 3), Math.round(z * 2));
  let c = n.y < -0.5 ? OD_DARK : n.y < -0.15 ? darker(OD, 0.78) : n.y > 0.55 ? OD_FADE : n.y > 0.25 ? blend(OD, OD_FADE, 0.5) : OD;
  if (h < 0.08) c = lighter(c, 0.06);
  else if (h > 0.9) c = darker(c, 0.82);
  return c;
}

// The fuselage in the flyer's frame: its nose crushed back and down (the warp crumples it
// further), the windscreen smashed in, the right cargo door open on the cabin, the aft end
// torn off where the boom was.
function fuselage(): Part[] {
  const DOOR = 0.86;
  const cab = (x: number, door?: number): Sec => ({ x, y: 1.36, w: 1.2, h: 0.82, door });
  const secs: Sec[] = [
    { x: 3.95, y: 0.92, w: 0.5, h: 0.3 },
    { x: 3.88, y: 1.02, w: 0.78, h: 0.5 },
    { x: 3.68, y: 1.16, w: 0.98, h: 0.68 },
    { x: 3.32, y: 1.3, w: 1.12, h: 0.8 },
    cab(2.8), cab(2.08), cab(1.97), cab(1.97, DOOR), cab(1.3, DOOR), cab(0.7, DOOR), cab(0.05, DOOR), cab(0.05),
    { x: -1.9, y: 1.4, w: 1.15, h: 0.79 },
    { x: -2.5, y: 1.6, w: 0.8, h: 0.6 },
    { x: -2.95, y: 1.84, w: 0.5, h: 0.44 },
  ];
  return loft(secs, HULL_RING, (x, y, z, n, inside) => {
    const az = Math.abs(z), side = Math.abs(n.z) > 0.6, h = hash(x * 7, y * 7, z * 7);
    if (inside) return n.y > 0.5 ? FLOOR : INSIDE;
    // The windscreen, smashed: dark holes and pale crazed glass in its frame.
    if (x > 3.3 && y > 1.2) return az < 0.2 ? FRAME : h < 0.35 ? BLACK : h < 0.6 ? GLASS_SKY : GLASS;
    if (x > 3.3 && n.x > 0.15) return h < 0.5 ? BLACK : OD_DARK; // the chin, crushed into the dirt
    if (x > 2.8 && x < 3.32 && y > 1.36 && n.y < 0.6) return h < 0.4 ? BLACK : GLASS;
    if (x > 2.08 && x < 3.32 && n.y > 0.6) return az < 0.22 ? FRAME : ROOF_GLASS;
    if (x > 2.08 && x < 2.8 && y > 1.36 && y < 1.96 && side) return GLASS;
    if (x > 1.97 && x < 2.08 && side) return FRAME;
    if (z < 0 && x > 0.7 && x < 1.3 && y > 1.36 && y < 1.96 && side) return GLASS;
    // Soot up the aft fuselage from the engine fire, and the torn end.
    if (x < -1.9 && n.y > -0.2 && h < 0.45) return h < 0.25 ? SOOT : BURNT;
    if (x < -0.9 && n.y > 0.5 && h < 0.22) return BURNT;
    return worn(x, y, z, n);
  }, -1);
}

// The doghouse over the cabin, its right side's cowling torn off to the engine, burnt black at
// the back; the engine's drums and pipes in the gap; the exhaust stack.
function doghouse(): Part[] {
  const secs: Sec[] = [
    { x: 1.75, y: 2.22, w: 0.3, h: 0.06 },
    { x: 1.4, y: 2.42, w: 0.6, h: 0.27 },
    { x: 0.2, y: 2.47, w: 0.66, h: 0.32 },
    { x: -1.6, y: 2.45, w: 0.62, h: 0.3 },
    { x: -2.55, y: 2.38, w: 0.46, h: 0.24 },
  ];
  const p = loft(secs, ROUND_RING(10, 0.5), (x, y, z, n) => {
    if (x < 1.3 && x > -2.0 && n.z > 0.3) return x < -0.6 ? SOOT : INSIDE; // the gap where the cowling was
    if (x < -1.0 && n.y > 0.2 && hash(x, y, z) < 0.45) return SOOT;
    return worn(x, y, z, n);
  });
  p.push(
    part(cyl(0.26, 0.26, 1.6, 7), STEEL_DARK, -0.6, 2.42, 0.42, 0, 0, Math.PI / 2), // the engine
    part(cyl(0.2, 0.2, 0.5, 7), STEEL, 0.6, 2.45, 0.42, 0, 0, Math.PI / 2),
    bx(1.9, 0.05, 0.05, STEEL_LIT, -0.2, 2.72, 0.56),
    bx(0.05, 0.4, 0.05, STEEL_LIT, 0.2, 2.5, 0.62),
    part(cyl(0.2, 0.24, 0.42, 6), SOOT, -2.75, 2.42, 0, 0, 0, 1.25), // the exhaust stack
    part(cyl(0.16, 0.16, 0.05, 6), BLACK, -2.95, 2.48, 0, 0, 0, 1.25),
  );
  return p;
}

// What still hangs on the hull: the slid cargo door, the bent mast and its hub with the root
// of the broken blade, the stub of the boom with the drive shaft out of it, the left skid's
// cross tubes crushed out from under.
function hullFittings(open: boolean): Part[] {
  const z = 1.23;
  // The cargo door, slid half back on its rail over the red troop seat; searched, run right
  // back and jumped off its lower track, the cabin stripped of its seat behind it, dark.
  const dx = open ? -1.05 : -0.62, dz = open ? 0.08 : 0, tilt = open ? 0.06 : 0;
  const door: Part[] = [
    bx(1.85, 1.16, 0.05, OD, dx, 1.35, z + dz, 0, 0, tilt),
    bx(0.62, 0.42, 0.02, GLASS, dx - 0.5, 1.66, z + dz + 0.03, 0, 0, tilt),
    bx(0.05, 1.12, 0.03, OD_DARK, dx + 0.9, 1.35, z + dz + 0.03, 0, 0, tilt), // its leading edge
    ...[[2.45, 1.08, 1.205, 0.52], [dx + 0.2, 1.08, z + dz + 0.03, 0.66]].flatMap(([x, y, zz, w]) => [ // the red cross on white
      bx(w, w, 0.02, WHITE, x, y, zz, 0, 0, tilt), bx(w * 0.74, w * 0.24, 0.024, CROSS, x, y, zz, 0, 0, tilt), bx(w * 0.24, w * 0.74, 0.024, CROSS, x, y, zz, 0, 0, tilt)]),
  ];
  const cabin: Part[] = open ? [
    bx(1.8, 0.04, 0.04, STEEL_LIT, 1.0, 1.06, 0.72), bx(1.8, 0.04, 0.04, STEEL, 1.0, 1.78, 0.4), // the seat's bare frame
    ...[0.3, 1.0, 1.7].map((x) => bx(0.04, 0.72, 0.04, STEEL, x, 1.42, 0.4)),
  ] : [
    bx(1.9, 0.1, 0.5, SEAT, 1.0, 1.06, 0.62), bx(1.9, 0.84, 0.05, SEAT, 1.0, 1.47, 0.39), // the troop seat, red webbing
    ...[0.45, 1.05, 1.65].map((x) => bx(0.05, 0.78, 0.06, SEAT_DARK, x, 1.44, 0.4)),
    bx(1.8, 0.05, 0.06, STEEL_LIT, 1.05, 1.12, 0.86),
  ];
  return [
    ...door, ...cabin,
    bx(1.9, 0.05, 0.08, STEEL_DARK, -0.92, 1.98, z + 0.01),
    tube(v3(0, 2.7, 0), v3(0.2, 3.3, -0.1), 0.13, STEEL_DARK, 7), // the mast, bent
    bx(0.7, 0.16, 0.32, STEEL_DARK, 0.2, 3.34, -0.1, 0, 0.3, 0.1), // the hub
    part(cyl(0.12, 0.12, 0.22, 7), STEEL, 0.2, 3.46, -0.1),
    tube(v3(0.2, 3.5, -0.1), v3(0.2, 3.45, 1.1), 0.025, STEEL, 4), // the stabilizer bar, one weight gone
    part(cyl(0.07, 0.07, 0.3, 6), STEEL_DARK, 0.2, 3.45, 1.15, Math.PI / 2, 0, 0),
    // The stub of the other blade, snapped a metre out, splintered.
    bx(1.3, 0.06, 0.53, BLADE, -0.6, 3.3, -0.26, 0.15, 0.3, -0.12),
    bx(0.3, 0.05, 0.3, STEEL_LIT, -1.3, 3.22, -0.5, 0.3, 0.6, -0.2),
    // The boom's stub, torn, the drive shaft out of it.
    bx(0.4, 0.5, 0.7, BARE, -3.05, 1.85, 0, 0.3, 0, 0.2),
    bx(0.1, 0.34, 0.46, TORN, -3.2, 1.85, 0, 0.3, 0, 0.2),
    tube(v3(-2.9, 2.2, 0), v3(-3.8, 2.05, 0.2), 0.05, STEEL, 5),
    ...[[0.5, 0.2], [0.3, -0.25], [0.15, 0.1]].map(([dy, dz], i) => bx(0.45, 0.08, 0.2, OD_DARK, -3.2, 1.85 + dy - 0.3, dz, 0.5 * i, 0.4 - i * 0.5, 0.6)),
  ];
}

// The tail section in the flyer's frame from the break back: the boom, the fin with its
// gearboxes, the one half of the elevator still on, the tail skid, U.S. ARMY on its side.
function tailSection(): Part[] {
  const p = loft([
    { x: -3.3, y: 1.88, w: 0.42, h: 0.37 },
    { x: -5.2, y: 1.98, w: 0.3, h: 0.27 },
    { x: -8.0, y: 2.1, w: 0.2, h: 0.19 },
  ], ROUND_RING(8, 0.6), worn, 1, BARE);
  const fin = new THREE.Shape();
  fin.moveTo(-7.55, 2.0); fin.lineTo(-8.38, 1.95); fin.lineTo(-8.78, 3.6); fin.lineTo(-8.32, 3.62); fin.closePath();
  p.push(part(new THREE.ExtrudeGeometry(fin, { depth: 0.14, bevelEnabled: false }), OD, 0, 0, -0.07));
  p.push(
    bx(0.55, 0.3, 0.34, OD_DARK, -8.0, 2.12, 0),
    bx(0.32, 0.28, 0.22, OD_DARK, -8.4, 3.12, 0.1),
    bx(0.2, 0.06, 0.15, TAIL_RED, -8.6, 3.66, 0),
    bx(0.52, 0.05, 1.45, OD, -5.0, 1.98, 0.72), // the elevator's right half; the left broke off
    bx(0.54, 0.08, 0.06, OD_DARK, -5.0, 1.98, 1.45),
    tube(v3(-7.8, 1.9, 0), v3(-8.35, 1.35, 0), 0.03, STEEL),
    bx(0.2, 0.5, 0.6, BARE, -3.3, 1.88, 0, 0.4, 0, 0.3), // the torn end's jag, bare metal
    bx(0.16, 0.8, 0.9, BARE, -3.38, 1.88, 0, 0.2, 0.15, -0.1), bx(0.3, 0.12, 0.5, BARE, -3.2, 2.28, 0.1, 0.3, 0.5, 0.4), // its skin peeled back
    bx(0.08, 0.3, 0.36, TORN, -3.38, 1.88, 0, 0.4, 0, 0.3),
    bx(0.3, 0.06, 0.5, STEEL_LIT, -3.45, 2.12, 0.1, 0.2, 0.4, 0.5),
  );
  for (const s of [1, -1]) {
    let x = -3.5;
    for (const w of [0.13, 0.05, 0.13, 0.05, 0, 0.15, 0.13, 0.13, 0.16, 0.13]) {
      if (w) p.push(bx(w, 0.2, 0.01, STENCIL, x - w / 2, 1.9, s * (0.425 - 0.063 * (-3.3 - x))));
      x -= (w || 0.1) + 0.04;
    }
  }
  return p;
}

// The tail rotor, thrown clear: its two blades with their red and white tips, flat on the
// ground.
function tailRotor(x: number, z: number, a: number): Part[] {
  const p: Part[] = [part(cyl(0.09, 0.09, 0.12, 6), STEEL, x, 0.12, z)];
  for (const s of [1, -1]) {
    const c = Math.cos(a) * s, sn = Math.sin(a) * s, at = (r: number) => v3(x + c * r, 0.11, z + sn * r);
    p.push(slab(at(0.08), at(0.7), 0.16, 0.035, BLADE), slab(at(0.7), at(0.84), 0.16, 0.035, TAIL_WHITE), slab(at(0.84), at(0.98), 0.16, 0.035, TAIL_RED));
  }
  return p;
}

// A main rotor blade through points (its root first), in pieces from one to the next, a band
// of faded, chipped yellow just short of its tip.
function blade(pts: THREE.Vector3[], w: number, tip: boolean): Part[] {
  const p: Part[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    if (tip && i + 2 === pts.length) {
      const at = (k: number) => b.clone().sub(a).setLength(Math.max(0, a.distanceTo(b) - k)).add(a);
      const m = at(0.42), e = at(0.14);
      p.push(slab(a, m, w, 0.05, BLADE), slab(m, e, w * 0.92, 0.055, TIP), slab(e, b, w, 0.05, BLADE));
    } else p.push(slab(a, b, w, 0.05, BLADE));
  }
  return p;
}

// A medical case: olive, lid, the white panel with the red cross on its top.
function medCase(x: number, y: number, z: number, a: number, w = 0.6, open = false): Part[] {
  const m = new THREE.Matrix4().makeRotationY(a).setPosition(x, y, z);
  const p: Part[] = open ? [
    bx(w, 0.3, 0.4, CASE, 0, 0.15, 0),
    bx(w - 0.06, 0.02, 0.34, BLACK, 0, 0.3, 0),
    bx(w, 0.04, 0.42, CASE_DARK, 0, 0.03, -0.42), // the lid, flung right back, its pale lining up
    bx(w - 0.06, 0.02, 0.36, WHITE, 0, 0.06, -0.42),
    bx(w * 0.6, 0.04, 0.12, PAL.shirtWhite, 0, 0.32, 0.1, 0, 0.3, 0), // a last roll of gauze left in it
  ] : [
    bx(w, 0.34, 0.4, CASE, 0, 0.17, 0),
    bx(w + 0.02, 0.05, 0.42, CASE_DARK, 0, 0.33, 0),
    bx(0.22, 0.02, 0.22, WHITE, 0, 0.36, 0),
    bx(0.16, 0.025, 0.05, CROSS, 0, 0.365, 0), bx(0.05, 0.025, 0.16, CROSS, 0, 0.365, 0),
    bx(0.04, 0.36, 0.42, CASE_DARK, w * 0.3, 0.17, 0), // a strap
  ];
  return place(p, m);
}

// A litter: two poles, the canvas between them, two straps over a blanket.
function stretcher(a: THREE.Vector3, b: THREE.Vector3, blanket: boolean, half = 0.27, canvas: number = PAL.canvas): Part[] {
  const d = b.clone().sub(a), side = d.clone().cross(v3(0, 1, 0)).normalize().multiplyScalar(half);
  const p: Part[] = [
    slab(a.clone().add(side), b.clone().add(side), 0.06, 0.06, STEEL_LIT),
    slab(a.clone().sub(side), b.clone().sub(side), 0.06, 0.06, STEEL_LIT),
    slab(a.clone().lerp(b, 0.06), a.clone().lerp(b, 0.94), half * 1.85, 0.03, canvas),
  ];
  if (blanket) {
    p.push(slab(a.clone().lerp(b, 0.25).add(v3(0, 0.05, 0)), a.clone().lerp(b, 0.85).add(v3(0, 0.05, 0)), 0.5, 0.08, PAL.oliveDark));
    for (const t of [0.4, 0.7]) {
      const c = a.clone().lerp(b, t).add(v3(0, 0.08, 0));
      p.push(slab(c.clone().add(side), c.clone().sub(side), 0.06, 0.04, PAL.webbing));
    }
  }
  return p;
}

export function heliCrashProp(open: boolean): Part[] {
  const p: Part[] = [];

  // The ground: the gouge it ploughed behind it as it slid in, a dark furrow with the turf
  // thrown up pale along both lips, running back past the tail; scorched black round the
  // engine where it burnt, ash at the edges; the dirt heaped before the nose.
  const blob = (x: number, z: number, rx: number, rz: number, a: number, c: number, y: number) =>
    p.push(part(new THREE.CircleGeometry(1, 9).rotateX(-Math.PI / 2), c, x, y, z, 0, a, 0, rx, 1, rz));
  ([[-1.9, 0.0, 2.9, 1.8, 0.05, SCORCH], [-4.0, -0.3, 1.6, 1.3, 0.3, SCORCH], [0.9, 0.1, 1.9, 1.75, -0.2, SCORCH],
    [-2.0, 1.15, 1.7, 0.6, 0.1, CHAR], [-3.6, 0.85, 0.9, 0.7, 0.5, CHAR], [-0.3, 1.4, 1.0, 0.4, 0.1, CHAR], [-2.2, -1.45, 1.6, 0.45, -0.1, CHAR],
    [1.6, 1.45, 0.7, 0.3, 0.2, CHAR], [-4.4, -1.0, 0.9, 0.4, 0.3, CHAR],
    [0.4, 1.72, 0.35, 0.12, 0.4, ASH], [-1.1, 1.8, 0.5, 0.1, 0.1, ASH], [-3.0, 1.62, 0.4, 0.18, -0.5, ASH], [-4.6, 0.95, 0.3, 0.22, 0.8, ASH],
    [-3.9, -1.68, 0.4, 0.14, 0.1, ASH]] as const)
    .forEach(([x, z, rx, rz, a, c], i) => blob(x, z, rx, rz, a, c, 0.15 + i * 0.002));
  const GOUGE = -0.06, LIP = lighter(PAL.groundDry, 0.22);
  p.push(
    bx(5.0, 0.03, 0.9, PAL.mud, -5.0, 0.11, -0.58, 0, GOUGE, 0),
    bx(4.2, 0.03, 0.42, darker(PAL.mud, 0.75), -5.2, 0.125, -0.58, 0, GOUGE, 0),
    bx(1.2, 0.03, 0.5, PAL.dirtDark, -7.0, 0.112, -0.72, 0, GOUGE, 0),
    bx(4.6, 0.14, 0.2, LIP, -4.9, 0.1, -1.1, 0.1, GOUGE, 0),
    bx(4.0, 0.12, 0.18, LIP, -5.1, 0.1, -0.04, -0.1, GOUGE, 0),
    ...[[-3.0, -1.22], [-4.4, -1.2], [-6.0, -1.08], [-3.7, 0.08], [-5.6, 0.12]].map(([x, z], i) => bx(0.4, 0.16, 0.3, PAL.dirt, x, 0.12, z, 0.3, i * 1.3, 0.2)),
  );
  for (const [x, z, s, a] of [[3.05, 0.1, 1.0, 0.2], [3.2, -0.6, 0.7, 0.9], [3.0, 0.75, 0.6, 1.4], [3.5, 0.2, 0.5, 0.5]]) {
    p.push(bx(0.7 * s, 0.32 * s, 1.1 * s, PAL.dirt, x, 0.08 * s, z, 0.2, a, 0.25));
  }
  p.push(bx(0.5, 0.2, 1.4, LIP, 3.45, 0.1, 0.1, 0.1, 0.1, 0.2));

  // The hull, crumpled at the nose and dented all over, set down on its belly in the pose.
  const hull = [...fuselage(), ...doghouse(), ...hullFittings(open)];
  warp(hull, (v) => {
    const h1 = hash(v.x, v.y, v.z), h2 = hash(v.z, v.x, v.y), h3 = hash(v.y, v.z, v.x);
    const k = Math.max(0, Math.min(1, (v.x - 2.4) / 1.5));
    v.x -= k * k * 0.35 * h1;
    v.y += (h2 - 0.6) * 0.3 * k;
    v.z += (h3 - 0.5) * 0.25 * k;
    if (v.y > 2.0 && v.y < 2.9 && v.x < 1.8 && v.x > -2.6) v.y -= 0.1 * h1; // the roof sagged under the transmission
    v.x += (h1 - 0.5) * 0.03; v.y += (h2 - 0.5) * 0.03; v.z += (h3 - 0.5) * 0.03;
  });
  const hullM = new THREE.Matrix4().compose(HULL_AT, new THREE.Quaternion().setFromEuler(new THREE.Euler(HULL_ROLL, 0, HULL_PITCH)), HULL_S)
    .multiply(new THREE.Matrix4().makeTranslation(-HULL_CX, -HULL_BELLY, 0));
  p.push(...place(hull, hullM));
  const hub = v3(0.2, 3.34, -0.1).applyMatrix4(hullM);

  // The skids, torn off: the right one thrown out by the door and bent, the left crushed half
  // under the hull, its turned-up front poking out by the nose.
  p.push(
    tube(v3(-2.2, 0.05, 1.55), v3(-0.3, 0.05, 1.68), 0.045, STEEL, 6),
    tube(v3(-0.3, 0.05, 1.68), v3(0.6, 0.09, 1.5), 0.045, STEEL, 6),
    tube(v3(-1.6, 0.05, 1.58), v3(-1.3, 0.35, 1.25), 0.045, STEEL, 6),
    tube(v3(0.5, 0.06, -1.12), v3(1.9, 0.05, -1.18), 0.045, STEEL, 6),
    tube(v3(1.9, 0.05, -1.18), v3(2.35, 0.3, -1.25), 0.045, STEEL, 6),
    tube(v3(1.2, 0.05, -1.15), v3(1.1, 0.35, -0.95), 0.045, STEEL, 6),
  );

  // The tail section, snapped off and lying on its side behind, the fin flat on the ground.
  const tailM = new THREE.Matrix4().compose(v3(-3.35, 0.26, -0.1), new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.25, 0.33, 0, 'YXZ')), v3(0.7, 0.7, 0.7))
    .multiply(new THREE.Matrix4().makeTranslation(3.3, -1.92, 0));
  p.push(...place(tailSection(), tailM));
  p.push(...tailRotor(4.9, 1.15, -0.25));

  // The main rotor: one blade still on the hub, drooping over the nose to the ground; the
  // other's outer half lying beside the boom; a broken piece by the nose.
  p.push(...blade([hub, v3(hub.x + 2.2, hub.y - 0.12, hub.z + 0.3), v3(hub.x + 3.6, 0.9, hub.z + 0.55), v3(hub.x + 4.6, 0.1, hub.z + 0.7)], 0.4, true));
  p.push(...blade([v3(-3.9, 0.13, -1.3), v3(-7.2, 0.13, -1.72)], 0.4, true));
  p.push(slab(v3(-3.6, 0.13, -1.26), v3(-3.9, 0.13, -1.3), 0.3, 0.04, STEEL_LIT, 0.3));
  p.push(slab(v3(3.7, 0.12, -0.9), v3(5.6, 0.12, -1.4), 0.4, 0.05, BLADE, 0.1));

  // The engine cowling, torn off and lying upside down beside the hull; plates and glass
  // thrown ahead of the nose; a flight helmet.
  p.push(
    bx(1.6, 0.12, 0.7, OD, -3.0, 0.1, -1.2, 0, 0.3, 0),
    bx(1.5, 0.04, 0.5, INSIDE, -3.0, 0.17, -1.2, 0, 0.3, 0),
    bx(0.5, 0.03, 0.4, SOOT, -3.3, 0.19, -1.1, 0, 0.3, 0),
    bx(0.6, 0.04, 0.4, OD, 4.0, 0.11, -0.2, 0.1, 0.7, 0),
    bx(0.4, 0.03, 0.3, OD_DARK, 5.0, 0.11, -0.3, 0, 1.6, 0.1),
    bx(0.3, 0.02, 0.2, GLASS_SKY, 3.9, 0.11, -0.2, 0, 0.4, 0), bx(0.2, 0.02, 0.25, GLASS_SKY, 4.4, 0.11, 0.3, 0, 1.1, 0),
    part(new THREE.SphereGeometry(0.15, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), OD_DARK, 3.4, 0.0, 1.35, 0.3, 0, 0.2),
    bx(0.06, 0.03, 0.14, BLACK, 3.52, 0.08, 1.35),
  );

  // From the open door on the camera's side: the stretcher half out, the medical cases shut
  // and stacked. Once searched, the stretcher dragged well clear and dropped, its blanket and
  // the dressings pale on the ground, the cases thrown open with their white linings up, the
  // seat's red cushion pulled out, and the panel over the nose's avionics bay pulled off.
  if (!open) p.push(
    ...stretcher(v3(0.12, 0.82, 0.62), v3(-1.6, 0.1, 1.5), true),
    ...medCase(1.75, 0.1, 1.48, 0.2),
    ...medCase(1.8, 0.44, 1.48, 0.35, 0.5),
    ...medCase(2.65, 0.0, 1.4, -0.5, 0.5),
  );
  else p.push(
    ...stretcher(v3(0.9, 0.2, 1.5), v3(3.5, 0.2, 1.12), false, 0.34, blend(PAL.canvasLight, PAL.medWhite, 0.45)),
    ...[0.12, 0.88].flatMap((t) => [1, -1].map((k) => bx(0.05, 0.14, 0.05, STEEL_DARK, 0.9 + 2.6 * t, 0.08, 1.5 - 0.38 * t + k * 0.33))), // its feet
    ...medCase(-1.25, 0.0, 1.5, 0.15, 0.6, true),
    ...medCase(-3.3, 0.0, 1.45, -0.6, 0.5, true),
    bx(1.1, 0.04, 0.72, PAL.shirtWhite, -2.2, 0.12, 1.3, 0.04, 0.5, 0), bx(0.6, 0.06, 0.5, WHITE, -2.45, 0.15, 1.42, 0, 0.9, 0.08), // a blanket, flung
    bx(0.8, 0.04, 0.5, PAL.shirtWhite, 4.5, 0.12, 0.95, 0.03, -0.3, 0),
    bx(0.9, 0.08, 0.42, SEAT, -0.35, 0.13, 1.68, 0, 0.25, 0.06), // the seat's cushion
    ...([[-0.8, 1.75, 0.3, 0], [0.0, 1.2, 1.2, 1], [1.2, 1.78, 0.6, 0], [2.2, 1.75, 2.0, 1], [-1.9, 1.75, 0.8, 1], [3.3, 1.6, 0.2, 0],
      [-0.4, 0.95, 2.4, 0], [3.0, 0.95, 1.0, 1], [-2.8, 1.75, 1.7, 0], [1.6, 0.95, 0.4, 1]] as const)
      .map(([x, z, a, k]) => k ? bx(0.32, 0.02, 0.24, WHITE, x, 0.11, z, 0, a, 0) : bx(0.22, 0.08, 0.12, PAL.shirtWhite, x, 0.13, z, 0, a, 0)), // dressings, gauze
    bx(0.7, 0.03, 0.5, OD, 3.3, 0.3, 0.5, 0.25, 0.4, 0.1), // the panel, on the thrown dirt
    bx(0.6, 0.35, 0.03, BLACK, 2.25, 0.75, 1.1, 0, 0.1, 0), // the bay behind it, open
    bx(0.4, 0.06, 0.02, STEEL_LIT, 2.25, 0.7, 1.12, 0, 0.1, 0),
  );
  return p;
}
