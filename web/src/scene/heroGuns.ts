// The guns' models and how an evolution dresses them.
import { CROWBAR, GREAT, KATANA } from '../protocol';
import { AWM_HELD, awmParts, disc, flat, pair, rodX } from './awm';
import { bladeParts } from './heroBlades';
import { GROUP, type GunParts, Kit, taper, toScale } from './heroKit';
import { PAL, blend, darker, lighter } from './palette';
import * as THREE from 'three/webgpu';
import { type Part, box, cone, cyl, part } from './util';

// The guns' colours. Steel is blued nearly black on its flats and worn paler on its edges
// (EDGE), bright only where a hand or a holster rubs it (BRIGHT). The hunting rifle in the
// picture is the standard: warm walnut with two or three tones of figure in it (WOOD, the
// lighter and darker streaks), dark steel. Polymer is a warm near-black; a few small true
// colours: a shotshell's red hull and brass, a bead. At the game's zoom a gun is a few pixels
// thick against dark clothes, so it reads by value: the sides a middle steel (BLUED, STEEL), a
// clearly lighter top plane (TOP) a whole pixel wide, a lit top row on the walnut, and
// only the recesses near black (INK).
const BLUED = 0x3a3d3e, STEEL = 0x4a4c4a, EDGE = 0x6e7068, TOP = 0x86887e, BRIGHT = 0x8e8e84, POLY = 0x2a2824, POLYL = 0x3e3a33, POLYD = 0x1d1b18;
const INK = PAL.ink, BRASS = 0xa07c3a, BRASS_LIT = 0xbc9448, HULL = 0x8e3220, LENS = 0x34484e;
const WOODL = 0x7c4f2c, WOODM = 0x5a3a20;
const X = Math.PI / 2;

// The gun in the hand, facing +x along its bore, at its true size, with a band of tape in the
// player's colour. glow: the parts drawn lit, a legendary's edge or an evolved gun's accent. A
// tempered greatsword has a second blade forged into it. evo on a gun is its evolution
// (evoDress); the Rifle's first, Anti-Materiel, is the green AWM, the sniper tower's rifle
// (awm.ts) at a size to carry.
//
// Where the hands hold each gun (heroMoves.ts HOLDS: the grip, the fore-end, the muzzle) is
// fixed: the parts below are built round those points. The same model lies on the ground on
// its right side (guns.ts), so both sides are dressed.
export function gunParts(w: number, c: number, evo = 0, temper = false): GunParts {
  if (w === CROWBAR || w === KATANA || w === GREAT) return bladeParts(w, c, evo, temper);
  const k = new Kit(), s: Part[] = [], gl: Part[] = [];
  const b = k.to;
  switch (w) {
    case 0: pistol(k, c); break;
    case 1: shotgun(k, c); break;
    case 2: smg(k, c); break;
    case 3:
      if (evo === 1) {
        const { scale: a, x, y } = AWM_HELD;
        for (const q of awmParts(true)) { q.geo.scale(a * GROUP, a * GROUP, a * GROUP); q.geo.translate(x * GROUP, y * GROUP, 0); b.push(q); }
        break;
      }
      rifle(k, c, evo === 2);
      break;
    case 4: minigun(k, c, s); break;
    default: launcher(k, c);
  }
  if (evo && w <= 5) evoDress(w, evo, b, gl);
  return { body: toScale(b), spin: toScale(s), glow: toScale(gl) };
}

// The pistol's and the SMG's grips: each an octagonal handle hung from the frame at TOP, raked
// back (turned rz, the bottom behind the top) and LEN long, metres. The hand closes round PALM,
// low enough that its top finger clears the guard and its thumb lies along the frame; GRIP is
// the handle's middle (heroMoves.ts places the gun by it, grips/guns.ts the hands by PALM).
const down = (top: number[], rz: number, u: number): [number, number] => [top[0] + u * Math.sin(rz), top[1] - u * Math.cos(rz)];
export const PISTOL_RAKE = 0.07, PISTOL_TOP = [-0.012, -0.022], PISTOL_LEN = 0.128;
export const PISTOL_GRIP = down(PISTOL_TOP, PISTOL_RAKE, PISTOL_LEN / 2), PISTOL_PALM = down(PISTOL_TOP, PISTOL_RAKE, 0.056);
export const SMG_RAKE = 0.05, SMG_TOP = [-0.05, -0.036], SMG_LEN = 0.175;
export const SMG_GRIP = down(SMG_TOP, SMG_RAKE, SMG_LEN / 2), SMG_PALM = down(SMG_TOP, SMG_RAKE, 0.074);
// The SMG's foregrip, upright under the shroud: its top, its length, where the off hand closes.
export const SMG_FORE = [0.175, -0.016], SMG_FORE_LEN = 0.18, SMG_FORE_PALM = [0.175, -0.094];
// The long guns' pistol grips (shotgun, rifle), metres: hung from the stock at TOP behind the
// guard, raked rz (the top back, square to the shouldered forearm), LEN long; the hand closes
// round PALM, its thumb below the stock. The off hand cups the shotgun's pump and the rifle's
// fore-end from below, round the barrel and its wood (the middle of each section).
export const LONG_RAKE = [0.12, 0.12], LONG_TOP = [[-0.055, -0.036], [-0.065, -0.042]], LONG_LEN = 0.135;
export const LONG_GRIP = LONG_TOP.map((t, i) => down(t, LONG_RAKE[i], LONG_LEN / 2)), LONG_PALM = LONG_TOP.map((t, i) => down(t, LONG_RAKE[i], 0.088));
export const SHOTGUN_PUMP = [0.27, -0.014], RIFLE_FORE = [0.25, -0.012];
export const MINI_SPADE = [-0.205, 0.06], MINI_HANDLE = [0.02, 0.142];
export const LAUNCHER_RAKE = 0.3, LAUNCHER_TOP = [0.2, -0.07], LAUNCHER_LEN = 0.13, LAUNCHER_FORE_RAKE = 0.55;
export const LAUNCHER_GRIP = down(LAUNCHER_TOP, LAUNCHER_RAKE, LAUNCHER_LEN / 2), LAUNCHER_PALM = down(LAUNCHER_TOP, LAUNCHER_RAKE, 0.072);
export const LAUNCHER_FTOP = [0.45, -0.058], LAUNCHER_FORE = down(LAUNCHER_FTOP, LAUNCHER_FORE_RAKE, 0.068);
// The half depth (fore and aft) and half width of the guns' handles, metres.
export const HANDLE = [0.019, 0.0155];

// A handle the hand closes round: an octagonal prism len long along its own up, hx half deep
// (fore and aft) and hz half wide, its middle at (x, y) and turned rz; only its bottom capped
// (its top is inside the frame).
function handle(to: Part[], len: number, hx: number, hz: number, col: number, x: number, y: number, rz: number, ends: 'both' | 'bottom' | 'none' = 'bottom'): void {
  const g = cyl(1, 1, len, 8, ends), a = Math.cos(Math.PI / 8);
  g.rotateY(Math.PI / 8); g.scale(hx / a, 1, hz / a);
  to.push(part(g, col, x, y, 0, 0, 0, rz));
}
// The same along x, from x0 to x1 at height y, ay half high and az half wide: a fore-end or a
// pump the off hand cups. ends as cyl's, 'top' the front.
function prismX(to: Part[], x0: number, x1: number, ay: number, az: number, col: number, y: number, ends: 'both' | 'top' | 'bottom' | 'none' = 'none'): void {
  const g = cyl(1, 1, x1 - x0, 8, ends), a = Math.cos(Math.PI / 8);
  g.rotateY(Math.PI / 8); g.scale(ay / a, 1, az / a);
  to.push(part(g, col, (x0 + x1) / 2, y, 0, 0, 0, -Math.PI / 2));
}

// A point u along and v across a part centred at (x, y) and turned rz: for dressing a raked
// grip or a sloped stock in its own frame.
const along = (x: number, y: number, rz: number, u: number, v: number): [number, number] =>
  [x + u * Math.cos(rz) - v * Math.sin(rz), y + u * Math.sin(rz) + v * Math.cos(rz)];

// A checkered panel on both sides of a grip: cols by rows cells of w by h, two tones, in the
// grip's frame (centre x, y, turned rz) and hz out from its middle.
function checker(to: Part[], x: number, y: number, hz: number, rz: number, cols: number, rows: number, w: number, h: number, a: number, b: number): void {
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const [px, py] = along(x, y, rz, (i - (cols - 1) / 2) * w, (j - (rows - 1) / 2) * h);
    pair(to, w, h, (i + j) % 2 ? a : b, px, py, hz, rz);
  }
}

// The figure in a piece of walnut: a few long streaks, lighter and darker than the wood, on
// both sides of a part len long and hgt high centred at (x, y), turned rz. The two sides are
// not mirror images, as a real stock's are not.
const GRAIN: [number, number, number, number, boolean][] = [
  [-0.08, 0.28, 0.7, 0.14, true], [0.12, -0.08, 0.5, 0.12, false], [-0.22, -0.3, 0.42, 0.1, true], [0.28, 0.12, 0.3, 0.1, false],
];
function grain(to: Part[], x: number, y: number, hz: number, rz: number, len: number, hgt: number, light = WOODL, dark = WOODM): void {
  for (const side of [1, -1]) for (const [u, v, l, t, lit] of GRAIN) {
    const [px, py] = along(x, y, rz, u * len * side, v * hgt);
    to.push(flat(l * len, t * hgt, lit ? light : dark, px, py, side * hz, side > 0 ? 0 : 1, rz));
  }
}

// The lit top plane of a part: w along it and d across, at height y, turned rz on a slope.
function lid(to: Part[], w: number, d: number, x: number, y: number, col = TOP, rz = 0, z = 0): void {
  to.push(flat(w, d, col, x, y, z, 2, rz));
}

// The band of tape in the player's colour, wound round a part w long, h high and d deep at
// (x, y), turned rz: its top rubbed paler, its trailing end a worn edge, and the wraps showing
// as two darker lines slanting across each side.
function tape(k: Kit, c: number, w: number, h: number, d: number, x: number, y: number, rz = 0): void {
  const t = k.to, dk = darker(c, 0.62), lt = lighter(c, 0.2);
  k.b(w, h, d, c, x, y, 0, 0, 0, rz);
  for (const u of [-0.2, 0.22]) { const [px, py] = along(x, y, rz, u * w, 0); pair(t, 0.0035, h * 0.94, dk, px, py, d / 2 + 0.0008, rz + 0.2); }
  const [ex, ey] = along(x, y, rz, -w / 2 + 0.003, 0); pair(t, 0.005, h, lt, ex, ey, d / 2 + 0.0006, rz);
  const [tx, ty] = along(x, y, rz, 0, h / 2 + 0.0004); lid(t, w, d, tx, ty, lighter(c, 0.1), rz);
}

// A sling: a strap 3 cm wide through pts, its two broad faces to the sides, bent at each point
// (the edges, 6 mm, do not show).
function sling(k: Kit, pts: [number, number, number][], col: number): void {
  const n = pts.length, pos: number[] = [], W = 0.015, T = 0.003;
  const side = pts.map((_, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
    return [-dy / l * W, dx / l * W];
  });
  for (const sg of [1, -1]) for (let i = 0; i + 1 < n; i++) {
    const v = (j: number, u: number) => [pts[j][0] + side[j][0] * u, pts[j][1] + side[j][1] * u, pts[j][2] + sg * T];
    const [a0, a1, b0, b1] = [v(i, -1), v(i, 1), v(i + 1, -1), v(i + 1, 1)];
    pos.push(...(sg > 0 ? [...a0, ...b0, ...b1, ...a0, ...b1, ...a1] : [...a0, ...b1, ...b0, ...a0, ...a1, ...b1]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  k.to.push({ geo: g, color: col });
}

// A trigger guard: a loop of thin bar from under the frame at front (fx, fy), down and back to
// (bx, by), and the trigger in it.
function guard(k: Kit, fx: number, fy: number, bx: number, by: number, col: number, trig = EDGE): void {
  const low = by - 0.004;
  k.seg([fx, fy, 0], [fx - 0.006, low, 0], 0.006, 0.009, col);
  k.seg([fx - 0.006, low, 0], [bx, by, 0], 0.006, 0.009, col);
  k.b(0.005, 0.017, 0.006, trig, (fx + bx) / 2 + 0.003, fy - 0.009, 0, 0, 0, 0.35);
}

// A service pistol: slide, frame and the grip raked back with tape round it; serrations at
// both ends of the slide, the ejection port on the right with the barrel's hood in it, the
// hammer, the sights, a rail under the dust cover, the guard and its trigger, checkered
// panels and the magazine's base plate under the grip.
function pistol(k: Kit, c: number): void {
  const t = k.to, GR = PISTOL_RAKE, [HX, HZ] = HANDLE, [X0, Y0] = PISTOL_GRIP;
  k.b(0.145, 0.032, 0.026, BLUED, 0.0375, 0.005);
  k.b(0.105, 0.02, 0.024, POLY, 0.0275, -0.0205);
  k.b(0.024, 0.008, 0.02, POLY, 0.068, -0.034);
  // The grip, long enough for the whole fist below the guard, its beavertail, the tape round
  // its foot below the little finger, checkered panels where the palm is, the magazine's base.
  handle(t, PISTOL_LEN, HX, HZ, POLYL, X0, Y0, GR, 'none');
  k.b(0.024, 0.008, 0.026, POLY, PISTOL_TOP[0] - 0.014, -0.011, 0, 0, 0, -0.3);
  { const [x, y] = along(X0, Y0, GR, 0, -0.044); handle(t, 0.02, HX + 0.0012, HZ + 0.0012, c, x, y, GR, 'none'); }
  { const [x, y] = along(X0, Y0, GR, 0, 0.004); checker(t, x, y, HZ + 0.0004, GR, 2, 3, 0.0065, 0.014, 0x2c2924, 0x37332d); }
  { const [x, y] = along(X0, Y0, GR, 0, -PISTOL_LEN / 2 - 0.003); k.b(0.042, 0.007, 0.033, STEEL, x, y, 0, 0, 0, GR); }
  // Serrations, front and back, and the slide's worn top edges.
  for (let i = 0; i < 4; i++) pair(t, 0.004, 0.024, INK, -0.029 + i * 0.008, 0.004, 0.0131);
  for (let i = 0; i < 3; i++) pair(t, 0.004, 0.024, INK, 0.077 + i * 0.008, 0.004, 0.0131);
  lid(t, 0.145, 0.024, 0.0375, 0.0211);
  pair(t, 0.145, 0.003, EDGE, 0.0375, 0.0195, 0.0131);
  // The ejection port on the right, the hood showing in it, and on top.
  t.push(flat(0.032, 0.013, INK, 0.04, 0.012, -0.0132, 1), flat(0.028, 0.01, BLUED, 0.04, 0.0214, -0.003, 2));
  // The hammer, the sights, the bore and the recoil spring's plug.
  k.b(0.009, 0.014, 0.01, STEEL, -0.039, 0.018, 0, 0, 0, 0.45);
  k.b(0.008, 0.008, 0.022, STEEL, -0.026, 0.024);
  k.b(0.008, 0.008, 0.006, STEEL, 0.101, 0.024);
  t.push(disc(0.0055, INK, 0.1105, 0.01, 0, 4, 6), flat(0.012, 0.008, STEEL, 0.0805, -0.0205, 0, 4));
  // The slide stop and takedown lever on the left, the guard and the trigger.
  k.b(0.03, 0.005, 0.004, STEEL, 0.008, -0.008, 0.013);
  t.push(flat(0.016, 0.005, EDGE, 0.034, -0.016, 0.0121, 0));
  guard(k, 0.058, -0.028, 0.012, -0.032, POLY);
}

// A pump shotgun: barrel with its rib and bead over the magazine tube, a clamp between them,
// the ribbed walnut pump and its action bars, the receiver with its port and a carrier of red
// shells on its left, the walnut stock with its figure and tape, a recoil pad and a leather
// sling on swivels.
function shotgun(k: Kit, c: number): void {
  const t = k.to;
  k.b(0.2, 0.056, 0.042, BLUED, 0.06, -0.014);
  lid(t, 0.2, 0.038, 0.06, 0.0141);
  pair(t, 0.2, 0.003, EDGE, 0.06, 0.0125, 0.0211);
  t.push(flat(0.07, 0.022, INK, 0.08, -0.002, -0.0212, 1), flat(0.03, 0.016, EDGE, 0.065, -0.002, -0.0216, 1));
  for (const x of [0.0, 0.12]) pair(t, 0.006, 0.006, EDGE, x, -0.03, 0.0212);
  k.b(0.01, 0.006, 0.012, EDGE, -0.028, 0.016);
  guard(k, 0.022, -0.042, -0.028, -0.058, BLUED);
  // The barrel, its rib, the bead and the bore; the magazine tube, its cap and the clamp.
  t.push(rodX(0.014, 0.014, 0.16, 0.66, BLUED, 0.004, 0, 8, 'top'));
  k.b(0.48, 0.004, 0.012, TOP, 0.41, 0.0175);
  k.b(0.006, 0.006, 0.006, 0xc8a050, 0.65, 0.025);
  t.push(disc(0.008, INK, 0.6605, 0.004, 0, 4, 6));
  t.push(rodX(0.013, 0.013, 0.16, 0.56, BLUED, -0.026, 0, 8, 'none'));
  t.push(rodX(0.014, 0.014, 0.56, 0.575, EDGE, -0.026, 0, 8, 'top'));
  k.b(0.018, 0.052, 0.03, STEEL, 0.53, -0.011);
  pair(t, 0.006, 0.006, EDGE, 0.53, -0.011, 0.0151);
  k.b(0.008, 0.012, 0.006, STEEL, 0.567, -0.044);
  // The pump over the tube where the hand is, and the action bars back to the receiver.
  prismX(t, 0.2, 0.4, 0.02, 0.021, PAL.wood, -0.026, 'both');
  // Its grooves, near black against the wood so they read from the camera.
  const RIB = darker(PAL.woodDark, 0.45);
  for (let i = 0; i < 6; i++) { const x = 0.235 + i * 0.026; prismX(t, x - 0.004, x + 0.004, 0.0215, 0.0225, RIB, -0.026); }
  pair(t, 0.19, 0.005, WOODL, 0.3, -0.022, 0.0211);
  pair(t, 0.04, 0.005, STEEL, 0.18, -0.026, 0.0215);
  // The shell carrier on the left: four red hulls with their brass, standing in a plate.
  k.b(0.078, 0.034, 0.006, POLY, 0.06, -0.012, 0.024);
  for (let i = 0; i < 4; i++) {
    k.b(0.012, 0.026, 0.01, HULL, 0.033 + i * 0.018, -0.006, 0.031);
    k.b(0.013, 0.007, 0.011, BRASS, 0.033 + i * 0.018, -0.022, 0.031);
  }
  // The stock: the wrist from the receiver to the butt, the pistol grip the hand holds hung
  // under it, the butt tapering out to the pad, its figure, the tape.
  const SR = 0.04, GR = LONG_RAKE[0], [GX, GY] = LONG_GRIP[0];
  k.b(0.12, 0.034, 0.034, PAL.wood, -0.09, -0.03, 0, 0, 0, 0.12);
  handle(t, LONG_LEN, 0.019, 0.0155, PAL.wood, GX, GY, GR, 'none');
  { const [x, y] = along(GX, GY, GR, 0, -LONG_LEN / 2 - 0.003); k.b(0.042, 0.007, 0.034, PAL.woodDark, x, y, 0, 0, 0, GR); }
  { const [x, y] = along(GX, GY, GR, 0, 0.0); checker(t, x, y, 0.0154, GR, 2, 3, 0.007, 0.016, PAL.woodDark, WOODM); }
  t.push(part(taper(0.05, 0.034, 0.094, 0.042, 0.24, -0.014), PAL.wood, -0.257, -0.066, 0, 0, 0, X + SR));
  grain(t, -0.245, -0.075, 0.0215, SR, 0.24, 0.07);
  tape(k, c, 0.04, 0.074, 0.042, -0.17, -0.068, SR);
  k.b(0.022, 0.098, 0.044, PAL.rubber, -0.385, -0.087, 0, 0, 0, SR);
  k.b(0.004, 0.098, 0.0445, POLYD, -0.373, -0.087, 0, 0, 0, SR);
  k.b(0.008, 0.012, 0.006, STEEL, -0.3, -0.124, 0, 0, 0, SR);
  sling(k, [[0.567, -0.05, 0.026], [0.33, -0.165, 0.026], [0.03, -0.225, 0.026], [-0.16, -0.2, 0.026], [-0.3, -0.125, 0.026]], PAL.leather);
}

// A compact SMG: blued upper and polymer lower, a vented shroud and a short barrel with its
// flash hider, the hooded front sight and the rear drum, a rail on top, the port on the right
// and the cocking slot on the left, the curved magazine with its base, the checkered grip and
// the ridged foregrip, the stock folded along its left side, a webbing sling.
function smg(k: Kit, c: number): void {
  const t = k.to, GR = SMG_RAKE, SHROUD = 0x5c5e58, MAG = 0x2e302f;
  // Receiver: the steel upper with its lit top, the polymer lower.
  k.b(0.26, 0.036, 0.044, BLUED, 0.04, 0.002);
  lid(t, 0.26, 0.04, 0.04, 0.0201);
  k.b(0.17, 0.026, 0.04, POLY, 0.015, -0.029);
  tape(k, c, 0.05, 0.042, 0.048, -0.06, 0.002);
  t.push(flat(0.05, 0.016, INK, 0.07, 0.004, -0.0222, 1), flat(0.11, 0.005, INK, 0.07, 0.012, 0.0222, 0));
  k.b(0.012, 0.01, 0.012, EDGE, 0.13, 0.012, 0.027);
  t.push(flat(0.012, 0.006, EDGE, -0.005, -0.026, 0.0202, 0, 0.5));
  // Shroud, paler than the receiver, its lit top and vents, barrel and flash hider.
  t.push(rodX(0.019, 0.019, 0.17, 0.27, SHROUD, 0, 0, 8, 'top'));
  lid(t, 0.1, 0.012, 0.22, 0.0193);
  for (const x of [0.19, 0.215, 0.24]) { pair(t, 0.014, 0.007, INK, x, 0, 0.0195); t.push(flat(0.014, 0.008, INK, x, 0.0196, 0, 2)); }
  t.push(rodX(0.008, 0.008, 0.27, 0.29, BLUED, 0, 0, 6, 'none'));
  t.push(rodX(0.011, 0.011, 0.29, 0.31, STEEL, 0, 0, 6, 'none'));
  pair(t, 0.014, 0.004, INK, 0.3, 0, 0.0111);
  t.push(disc(0.0065, INK, 0.3102, 0, 0, 4, 6));
  // Sights and the rail with its slots.
  k.b(0.012, 0.022, 0.004, STEEL, 0.25, 0.026, 0.009); k.b(0.012, 0.022, 0.004, STEEL, 0.25, 0.026, -0.009); k.b(0.006, 0.018, 0.003, STEEL, 0.25, 0.024);
  k.b(0.014, 0.018, 0.024, STEEL, -0.065, 0.028);
  k.b(0.16, 0.008, 0.022, STEEL, 0.04, 0.024);
  lid(t, 0.16, 0.022, 0.04, 0.0281);
  for (let i = 0; i < 6; i++) t.push(flat(0.005, 0.022, INK, -0.02 + i * 0.024, 0.0284, 0, 2));
  // The magazine in its well: dark, its front edge worn pale, its base plate.
  k.b(0.044, 0.02, 0.036, POLY, 0.066, -0.046, 0, 0, 0, 0.12);
  k.b(0.036, 0.1, 0.028, MAG, 0.07, -0.09, 0, 0, 0, 0.12); k.b(0.036, 0.07, 0.028, MAG, 0.085, -0.165, 0, 0, 0, 0.3);
  for (const [x, y, r, h] of [[0.07, -0.09, 0.12, 0.1], [0.085, -0.165, 0.3, 0.07]]) { const [px, py] = along(x, y, r, 0.0145, 0); pair(t, 0.007, h, EDGE, px, py, 0.0141, r); }
  k.b(0.042, 0.01, 0.032, EDGE, 0.095, -0.199, 0, 0, 0, 0.3);
  // Grip, guard and foregrip, a lighter polymer than the lower.
  const [HX, HZ] = HANDLE, [GX, GY] = SMG_GRIP;
  handle(t, SMG_LEN, HX, HZ, POLYL, GX, GY, GR, 'none');
  { const [x, y] = along(GX, GY, GR, 0, 0.004); checker(t, x, y, HZ + 0.0004, GR, 2, 4, 0.0065, 0.014, 0x2c2924, 0x37332d); }
  { const [x, y] = along(GX, GY, GR, 0, -SMG_LEN / 2 - 0.003); k.b(0.042, 0.007, 0.034, POLY, x, y, 0, 0, 0, GR); }
  guard(k, 0.03, -0.042, -0.035, -0.054, POLY);
  // The foregrip on its rail block, ridged where the fingers close.
  k.b(0.026, 0.01, 0.028, STEEL, SMG_FORE[0] + 0.004, -0.02);
  handle(t, SMG_FORE_LEN, HX, HZ, POLYL, SMG_FORE[0], SMG_FORE[1] - SMG_FORE_LEN / 2, 0);
  for (const y of [-0.064, -0.082, -0.1]) pair(t, 0.013, 0.004, POLYD, SMG_FORE[0], y, HZ + 0.0004);
  // The stock folded along the left: a solid polymer strut with a hole through it, its lit top
  // edge, the hinge at the receiver and the rubber butt pad.
  k.b(0.22, 0.04, 0.008, POLYL, -0.15, -0.018, 0.03);
  lid(t, 0.22, 0.008, -0.15, 0.0022, lighter(POLYL, 0.12), 0, 0.03);
  t.push(flat(0.1, 0.016, INK, -0.16, -0.018, 0.0342, 0));
  k.b(0.02, 0.03, 0.012, STEEL, -0.04, -0.018, 0.028);
  k.b(0.016, 0.06, 0.03, PAL.rubber, -0.268, -0.018, 0.03);
  // The sling, rolled and strapped to the folded stock (hung, it would cross the hands).
  k.b(0.05, 0.03, 0.014, PAL.webbing, -0.2, -0.026, 0.04); t.push(flat(0.006, 0.031, darker(PAL.webbing, 0.7), -0.19, -0.026, 0.0472, 0));
}

// A bolt-action hunting rifle, the picture's: a long walnut stock with its figure, a darker
// fore-end tip, checkering at the wrist and a recoil pad; the blued barrel with its sight and
// crown; the action with its port on the right, the polished bolt and its handle and knob;
// the trigger in its guard over the floorplate; a scope on two rings with its turrets and
// glass; a leather sling on swivels. battle: the Battle Rifle's sand-coloured synthetic.
function rifle(k: Kit, c: number, battle: boolean): void {
  const t = k.to;
  // Its walnut a warm step lighter and its steel a step darker than the other guns', so wood
  // and steel part against red clothes and brown ground; the steel keeps its lit top line.
  const WOOD = battle ? 0x8a7a52 : 0x82522c, WOODD = battle ? 0x6a5c3c : 0x56361c;
  const LIGHT = battle ? 0x968660 : 0x9a6236, DARK = battle ? 0x7a6c48 : 0x6c4426;
  const WTOP = battle ? lighter(WOOD, 0.15) : 0xb87a44, BLUED = 0x2c2f30;
  // Barrel, sight, crown.
  t.push(rodX(0.014, 0.0105, 0.16, 0.76, BLUED, 0.002, 0, 8, 'top'));
  t.push(rodX(0.011, 0.011, 0.7, 0.76, STEEL, 0.002, 0, 8, 'none'));
  lid(t, 0.6, 0.01, 0.46, 0.0145, TOP, Math.atan2(-0.0035, 0.6));
  k.b(0.022, 0.01, 0.006, STEEL, 0.735, 0.014); k.b(0.005, 0.006, 0.005, 0xc8a050, 0.742, 0.021);
  t.push(disc(0.0055, INK, 0.7605, 0.002, 0, 4, 6));
  // The action: its worn edges, the port with the bolt bright in it, the bolt's shroud and its
  // handle out to the right with the knob.
  k.b(0.23, 0.032, 0.03, BLUED, 0.045, 0.003);
  lid(t, 0.23, 0.028, 0.045, 0.0191);
  pair(t, 0.23, 0.003, EDGE, 0.045, 0.0175, 0.0151);
  t.push(flat(0.06, 0.015, INK, 0.07, 0.008, -0.0152, 1), flat(0.045, 0.01, BRIGHT, 0.06, 0.008, -0.0156, 1));
  t.push(rodX(0.012, 0.011, -0.1, -0.068, BLUED, 0.006, 0, 8, 'bottom'));
  k.seg([-0.03, 0.008, -0.012], [-0.036, -0.008, -0.048], 0.007, 0.007, BRIGHT);
  k.ball(0.011, STEEL, -0.037, -0.01, -0.055);
  // The stock: fore-end, the middle under the action, the wrist and the butt, a darker tip.
  // The fore-end round the barrel, the off hand's, and its darker tip.
  const FY = RIFLE_FORE[1], GR = LONG_RAKE[1], [GX, GY] = LONG_GRIP[1];
  prismX(t, 0.12, 0.49, 0.024, 0.021, WOOD, FY);
  prismX(t, 0.49, 0.52, 0.022, 0.019, WOODD, FY, 'top');
  // The walnut's lit top row: the fore-end each side of the barrel, the wrist, the comb.
  for (const z of [0.013, -0.013]) lid(t, 0.37, 0.008, 0.305, FY + 0.0198, WTOP, 0, z);
  k.b(0.25, 0.044, 0.044, WOOD, 0.05, -0.028);
  // The wrist from the action back to the comb, the pistol grip hung under it and its cap.
  k.b(0.13, 0.038, 0.036, WOOD, -0.13, -0.036, 0, 0, 0, 0.1);
  handle(t, LONG_LEN, 0.019, 0.0155, WOOD, GX, GY, GR, 'none');
  { const [x, y] = along(GX, GY, GR, 0, -LONG_LEN / 2 - 0.003); k.b(0.042, 0.007, 0.034, WOODD, x, y, 0, 0, 0, GR); }
  const BR = -0.05;
  t.push(part(taper(0.068, 0.04, 0.096, 0.044, 0.28, -0.008), WOOD, -0.29, -0.075, 0, 0, 0, X + BR));
  k.b(0.2, 0.02, 0.036, WOODD, -0.26, -0.03, 0, 0, 0, -0.03);
  { const [x, y] = along(-0.26, -0.03, -0.03, 0, 0.0103); lid(t, 0.2, 0.036, x, y, WTOP, -0.03); }
  { const [x, y] = along(-0.13, -0.036, 0.1, 0, 0.0191); lid(t, 0.13, 0.034, x, y, WTOP, 0.1); }
  grain(t, 0.3, FY - 0.004, 0.0212, 0, 0.36, 0.022, LIGHT, DARK);
  grain(t, 0.05, -0.028, 0.0225, 0, 0.22, 0.044, LIGHT, DARK);
  grain(t, -0.3, -0.08, 0.0225, BR, 0.26, 0.08, LIGHT, DARK);
  if (!battle) { const [x, y] = along(GX, GY, GR, 0, 0.0); checker(t, x, y, 0.0154, GR, 2, 3, 0.007, 0.016, WOODD, DARK); }
  tape(k, c, 0.04, 0.086, 0.046, -0.2, -0.074, BR);
  k.b(0.02, 0.1, 0.046, PAL.rubber, -0.438, -0.08, 0, 0, 0, BR);
  k.b(0.004, 0.1, 0.0465, POLYD, -0.426, -0.079, 0, 0, 0, BR);
  // Floorplate, guard and trigger; the sling's swivels.
  k.b(0.08, 0.005, 0.03, STEEL, 0.06, -0.0525);
  guard(k, 0.03, -0.05, -0.038, -0.07, STEEL);
  k.b(0.008, 0.012, 0.006, STEEL, 0.44, -0.047); k.b(0.008, 0.012, 0.006, STEEL, -0.33, -0.12, 0, 0, 0, BR);
  // The scope: tube, bells, glass, the turret saddle with its two turrets, rings on bases.
  const SY = 0.058;
  t.push(rodX(0.015, 0.015, -0.07, 0.17, BLUED, SY, 0, 8, 'none'));
  lid(t, 0.24, 0.011, 0.05, SY + 0.0153);
  t.push(rodX(0.016, 0.024, 0.17, 0.23, BLUED, SY, 0, 8, 'none'));
  t.push(rodX(0.021, 0.015, -0.13, -0.07, BLUED, SY, 0, 8, 'none'));
  t.push(rodX(0.022, 0.022, -0.142, -0.128, PAL.rubber, SY, 0, 8, 'bottom'));
  t.push(disc(0.022, LENS, 0.2305, SY, 0, 4, 8), disc(0.014, blend(LENS, INK, 0.5), -0.1425, SY, 0, 5, 8));
  k.b(0.04, 0.026, 0.034, BLUED, 0.04, SY);
  k.c(0.009, 0.009, 0.016, STEEL, 0.04, SY + 0.013, 0, 8); k.c(0.0095, 0.0095, 0.005, EDGE, 0.04, SY + 0.029, 0, 8);
  t.push(part(cyl(0.009, 0.009, 0.016, 8), STEEL, 0.04, SY, -0.025, X, 0, 0), part(cyl(0.0095, 0.0095, 0.005, 8), EDGE, 0.04, SY, -0.035, X, 0, 0));
  for (const x of [-0.03, 0.125]) {
    t.push(rodX(0.018, 0.018, x - 0.006, x + 0.006, STEEL, SY, 0, 8, 'none'));
    k.b(0.014, 0.03, 0.02, STEEL, x, 0.032);
    t.push(flat(0.005, 0.005, EDGE, x, SY + 0.012, 0.0181, 0));
  }
  sling(k, [[0.44, -0.054, 0.024], [0.24, -0.17, 0.024], [0.0, -0.228, 0.024], [-0.18, -0.205, 0.024], [-0.33, -0.126, 0.024]], PAL.leather);
}

// A minigun: the housing with its cover, vents and screws, the round rotor housing; the motor
// on the left with its fins, its end cap and the cable down to the ammunition box; the box
// with its lid, latch and scuffs, the belt of linked rounds out of it into the feed chute; the
// spade grips with the butterfly trigger; the carrying handle in its sleeve. In s, what spins
// about the bore: the rotor, six barrels round a spindle, two clamps and the muzzles.
function minigun(k: Kit, c: number, s: Part[]): void {
  const t = k.to, OL = PAL.olive, OLW = blend(PAL.olive, 0xb0a878, 0.3);
  k.b(0.3, 0.16, 0.15, BLUED, 0.0, 0.0);
  tape(k, c, 0.08, 0.165, 0.155, 0.1, 0.0);
  k.b(0.24, 0.012, 0.12, STEEL, -0.03, 0.086);
  lid(t, 0.24, 0.12, -0.03, 0.0923);
  for (const z of [0.068, -0.068]) lid(t, 0.06, 0.014, 0.135, 0.0802, TOP, 0, z);
  pair(t, 0.17, 0.1, 0x34363a, -0.05, -0.015, 0.0751);
  for (const y of [0.035, 0.015, -0.005, -0.025]) t.push(flat(0.06, 0.008, INK, -0.07, y, -0.0754, 1));
  for (const [x, y] of [[-0.13, 0.065], [-0.13, -0.065], [0.04, 0.065], [0.04, -0.065], [-0.13, 0.025], [0.025, -0.06]]) pair(t, 0.008, 0.008, EDGE, x, y, 0.0756);
  for (const z of [0.074, -0.074]) t.push(flat(0.3, 0.006, EDGE, 0, 0.0802, z, 2));
  t.push(rodX(0.07, 0.07, 0.14, 0.16, BLUED, 0, 0, 10, 'none'));
  // The motor, its fins and cap, and the cable from it down to the box.
  t.push(rodX(0.045, 0.045, -0.05, 0.12, STEEL, 0.05, 0.085, 8, 'top'));
  for (const x of [-0.01, 0.02, 0.05, 0.08]) t.push(rodX(0.049, 0.049, x, x + 0.008, BLUED, 0.05, 0.085, 8, 'none'));
  t.push(rodX(0.036, 0.036, -0.068, -0.05, EDGE, 0.05, 0.085, 8, 'bottom'));
  k.b(0.02, 0.024, 0.024, POLY, -0.075, 0.05, 0.085);
  k.seg([-0.085, 0.05, 0.085], [-0.125, 0.01, 0.12], 0.012, 0.012, PAL.rubber);
  k.seg([-0.125, 0.01, 0.12], [-0.115, -0.07, 0.135], 0.012, 0.012, PAL.rubber);
  k.seg([-0.115, -0.07, 0.135], [-0.1, -0.1, 0.13], 0.012, 0.012, PAL.rubber);
  // The ammunition box, lid, latch, handle and worn edges.
  k.b(0.18, 0.16, 0.12, OL, -0.04, -0.17, 0.11);
  k.b(0.19, 0.02, 0.125, PAL.oliveDark, -0.04, -0.09, 0.11);
  lid(t, 0.19, 0.125, -0.04, -0.0797, OLW, 0, 0.11);
  // Its face in two olives: a lighter raised panel, a darker band low down.
  t.push(flat(0.15, 0.06, blend(OL, 0xb0a878, 0.14), -0.04, -0.14, 0.1703, 0), flat(0.18, 0.03, darker(OL, 0.78), -0.04, -0.215, 0.1702, 0));
  k.b(0.024, 0.03, 0.008, STEEL, -0.04, -0.11, 0.173);
  k.b(0.06, 0.008, 0.016, PAL.oliveDark, -0.04, -0.252, 0.11);
  t.push(flat(0.18, 0.006, OLW, -0.04, -0.103, 0.1702, 0), flat(0.006, 0.15, OLW, -0.127, -0.175, 0.1702, 0));
  t.push(flat(0.05, 0.04, blend(OL, PAL.dirt, 0.5), 0.005, -0.2, 0.1704, 0));
  // The belt's end lying across the lid into the chute: brass rounds seen from above.
  for (let i = 0; i < 6; i++) t.push(flat(0.009, 0.044, BRASS_LIT, -0.1 + i * 0.016, -0.0792, 0.11, 2));
  // The feed chute from the box's top up into the housing, open on its outer side: the belt's
  // linked rounds show brass along it.
  k.seg([0.0, -0.085, 0.1], [0.05, -0.065, 0.095], 0.035, 0.05, PAL.oliveDark);
  k.seg([0.05, -0.065, 0.095], [0.085, -0.035, 0.08], 0.035, 0.05, PAL.oliveDark);
  for (const [x0, y0, z0, x1, y1, z1] of [[0, -0.085, 0.1, 0.05, -0.065, 0.095], [0.05, -0.065, 0.095, 0.085, -0.035, 0.08]]) {
    const a = Math.atan2(y1 - y0, x1 - x0);
    for (const u of [0.2, 0.5, 0.8]) k.b(0.009, 0.034, 0.005, BRASS_LIT, x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, z0 + (z1 - z0) * u + 0.026, 0, 0, a);
  }
  for (const [x, y] of [[0.02, -0.077], [0.045, -0.067], [0.07, -0.05]]) k.b(0.008, 0.042, 0.056, BLUED, x, y, 0.094, 0, 0, 0.6);
  // Spade grips, their frame and the trigger between them.
  // Long enough for a whole fist between the frame's bars, which run back from the housing.
  const [SX, SZ] = MINI_SPADE, SL = 0.15;
  for (const z of [SZ, -SZ]) {
    const g = cyl(1, 1, SL, 8, 'none'), a = Math.cos(Math.PI / 8);
    g.rotateY(Math.PI / 8); g.scale(0.015 / a, 1, 0.015 / a); t.push(part(g, PAL.rubber, SX, 0, z));
    for (const y of [-0.035, 0, 0.035]) t.push(flat(0.012, 0.004, POLYD, SX, y, z - 0.0154, 1));
  }
  k.b(0.06, 0.022, 0.15, STEEL, SX + 0.022, SL / 2 + 0.011); k.b(0.06, 0.02, 0.15, STEEL, SX + 0.022, -SL / 2 - 0.01);
  k.b(0.012, 0.01, 0.06, EDGE, SX + 0.016, SL / 2 - 0.004);
  // The carrying handle, round where the off hand closes, on two posts clear of its fist.
  prismX(t, MINI_HANDLE[0] - 0.135, MINI_HANDLE[0] + 0.105, 0.011, 0.011, STEEL, MINI_HANDLE[1]);
  prismX(t, MINI_HANDLE[0] - 0.045, MINI_HANDLE[0] + 0.045, 0.0145, 0.0145, PAL.rubber, MINI_HANDLE[1]);
  k.b(0.024, 0.078, 0.026, STEEL, MINI_HANDLE[0] - 0.135, 0.117); k.b(0.024, 0.078, 0.026, STEEL, MINI_HANDLE[0] + 0.105, 0.117);
  // What spins.
  k.to = s;
  s.push(rodX(0.06, 0.06, 0.16, 0.2, BLUED, 0, 0, 8, 'top'));
  s.push(rodX(0.012, 0.012, 0.2, 0.72, STEEL, 0, 0, 5, 'none'));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, y = Math.cos(a) * 0.036, z = Math.sin(a) * 0.036;
    s.push(rodX(0.012, 0.012, 0.2, 0.78, 0x5a5c56, y, z, 6, 'top'));
    s.push(disc(0.0065, INK, 0.7805, y, z, 4, 6));
  }
  s.push(rodX(0.056, 0.056, 0.405, 0.44, EDGE, 0, 0, 8));
  s.push(rodX(0.05, 0.05, 0.59, 0.605, TOP, 0, 0, 8));
  s.push(rodX(0.052, 0.052, 0.705, 0.735, EDGE, 0, 0, 8));
  k.to = t;
}

// A launcher on the shoulder: an olive tube flared at both ends with worn caution bands in
// yellow and red (no lettering), a nose cone in its mouth and a dark venturi behind; folding
// iron sights on top and an optical sight on the left; the trigger housing, pistol grip and
// guard, a ribbed foregrip, the shoulder pad under it, scuffs and dirt, the tape, the sling.
function launcher(k: Kit, c: number): void {
  const t = k.to, OL = PAL.olive, OLD = PAL.oliveDark, CAUT = 0x8c7838, RED = 0x7e3a24;
  t.push(rodX(0.05, 0.05, -0.2, 0.68, OL, 0, 0, 8, 'none'));
  t.push(rodX(0.052, 0.062, 0.68, 0.76, OLD, 0, 0, 8, 'none'));
  t.push(rodX(0.074, 0.052, -0.29, -0.2, OLD, 0, 0, 8, 'none'));
  t.push(rodX(0.0745, 0.0745, -0.296, -0.288, blend(OL, 0xb0a878, 0.25), 0, 0, 8, 'none'));
  // The tube's underside a shade darker than its top, and a lit stripe along the top.
  { const g = new THREE.CylinderGeometry(0.0503, 0.0503, 0.88, 4, 1, true, 0, Math.PI); t.push(part(g, darker(OL, 0.55), 0.24, 0, 0, 0, 0, -X)); }
  lid(t, 0.86, 0.05, 0.24, 0.0504, blend(OL, 0xc0b888, 0.45));
  t.push(disc(0.06, INK, 0.75, 0, 0, 4, 8), disc(0.07, INK, -0.289, 0, 0, 5, 8));
  t.push(part(cone(0.04, 0.08, 8), 0x55553a, 0.76, 0, 0, 0, 0, -X));
  t.push(rodX(0.053, 0.053, 0.46, 0.51, c, 0, 0, 8, 'none'));
  for (const x of [0.472, 0.494]) t.push(rodX(0.0534, 0.0534, x, x + 0.003, darker(c, 0.62), 0, 0, 8, 'none'));
  lid(t, 0.05, 0.03, 0.485, 0.0532, lighter(c, 0.12));
  t.push(rodX(0.0515, 0.0515, 0.62, 0.635, CAUT, 0, 0, 8, 'none'));
  t.push(rodX(0.0515, 0.0515, -0.17, -0.15, RED, 0, 0, 8, 'none'));
  t.push(rodX(0.0675, 0.0675, -0.265, -0.25, CAUT, 0, 0, 8, 'none'));
  // A seam down each side and a few rivets.
  pair(t, 0.86, 0.004, OLD, 0.24, -0.012, 0.0508);
  for (const x of [-0.12, 0.3, 0.56]) pair(t, 0.008, 0.008, EDGE, x, 0.02, 0.0505);
  // Iron sights on top: the front post with its ears, the rear aperture.
  k.b(0.012, 0.03, 0.004, STEEL, 0.52, 0.064, 0.008); k.b(0.012, 0.03, 0.004, STEEL, 0.52, 0.064, -0.008); k.b(0.006, 0.026, 0.003, STEEL, 0.52, 0.062);
  k.b(0.012, 0.028, 0.026, STEEL, 0.06, 0.062); t.push(flat(0.008, 0.008, INK, 0.0535, 0.068, 0, 5));
  // The optical sight on its bracket on the left: body, eyecup, glass, a knob.
  k.b(0.04, 0.02, 0.03, POLYD, 0.2, 0.03, 0.05);
  t.push(rodX(0.018, 0.018, 0.14, 0.26, POLYD, 0.05, 0.075, 8));
  t.push(rodX(0.021, 0.021, 0.115, 0.14, PAL.rubber, 0.05, 0.075, 8, 'bottom'));
  t.push(disc(0.015, LENS, 0.2605, 0.05, 0.075, 4, 8));
  k.c(0.008, 0.008, 0.012, EDGE, 0.2, 0.068, 0.075, 6);
  // Trigger housing, grip, guard and trigger; foregrip with ribs.
  // Narrow, so the gun hand's thumb lies along it below the tube; the grip and the fore grip
  // long enough for a fist below it, the fore grip angled to the off hand's forearm.
  const [HX, HZ] = HANDLE, [GX, GY] = LAUNCHER_GRIP, FR = LAUNCHER_FORE_RAKE;
  k.b(0.15, 0.028, 0.026, BLUED, 0.235, -0.058);
  handle(t, LAUNCHER_LEN, HX, HZ, POLYD, GX, GY, LAUNCHER_RAKE);
  { const [x, y] = along(GX, GY, LAUNCHER_RAKE, 0, 0); checker(t, x, y, HZ + 0.0004, LAUNCHER_RAKE, 2, 3, 0.0065, 0.014, 0x171512, 0x24211d); }
  guard(k, 0.295, -0.072, 0.24, -0.084, STEEL);
  { const [x, y] = down(LAUNCHER_FTOP, FR, 0.0575); handle(t, 0.115, HX, HZ, POLYD, x, y, FR); }
  for (const u of [0.05, 0.068, 0.086]) { const [x, y] = down(LAUNCHER_FTOP, FR, u); pair(t, 0.013, 0.004, POLYD, x, y, HZ + 0.0004, FR); }
  k.b(0.05, 0.014, 0.026, BLUED, LAUNCHER_FTOP[0], -0.05);
  // The shoulder pad, a seam round it.
  k.b(0.12, 0.035, 0.09, PAL.rubber, -0.04, -0.055);
  pair(t, 0.12, 0.004, POLYD, -0.04, -0.06, 0.0455);
  // Scuffs worn pale where it rubs, a smear of dirt.
  for (const [x, w] of [[0.66, 0.03], [-0.19, 0.04], [0.3, 0.06]] as const) t.push(flat(w, 0.012, blend(OL, 0xb0a878, 0.35), x, 0.0508, 0, 2));
  pair(t, 0.1, 0.02, blend(OL, PAL.dirt, 0.6), 0.1, -0.008, 0.051);
  sling(k, [[0.55, -0.05, -0.05], [0.33, -0.13, -0.05], [0.15, -0.16, -0.05], [-0.02, -0.13, -0.05], [-0.18, -0.05, -0.05]], PAL.webbing);
}

// An evolved gun, told from the plain one and from its other branch at a glance, in the hand
// and on the ground: a change to the gun's shape from the parts it is made of, and an accent
// drawn lit in the colour of the evolution's rounds (effects.ts EVO_SHOT). Gun space, metres.
export function evoDress(w: number, evo: number, b: Part[], gl: Part[]): void {
  const add = (dx: number, dy: number, dz: number, col: number, x: number, y: number, z = 0, rz = 0) => b.push(part(box(dx, dy, dz), col, x, y, z, 0, 0, rz));
  const lit = (dx: number, dy: number, dz: number, col: number, x: number, y: number, z = 0, rz = 0) => gl.push(part(box(dx, dy, dz), col, x, y, z, 0, 0, rz));
  // A large accent keeps its hue (the rounds' colours in effects.ts) but is worn a little.
  const worn = (col: number) => blend(col, 0x8a7c66, 0.18);
  switch (w * 4 + evo) {
    case 1:
      // Hand Cannon: the slide run out long and heavy to a ported compensator, its ports hot,
      // a heavier hammer behind.
      // The long one: twice the plain pistol's length.
      add(0.195, 0.036, 0.028, BLUED, 0.2025, 0.005); add(0.05, 0.048, 0.036, BLUED, 0.325, 0.005);
      lid(b, 0.195, 0.024, 0.2025, 0.0231);
      for (let i = 0; i < 3; i++) pair(b, 0.004, 0.026, INK, 0.16 + i * 0.008, 0.005, 0.0141);
      lit(0.01, 0.05, 0.038, worn(0xff8a2a), 0.315, 0.005); lit(0.01, 0.05, 0.038, worn(0xff8a2a), 0.337, 0.005);
      gl.push(flat(0.03, 0.02, 0xff8a2a, 0.326, 0.0292, 0, 2));
      add(0.014, 0.018, 0.012, PAL.steelDark, -0.042, 0.02, 0, 0.5);
      break;
    case 2:
      // Sixth Bullet: gold inlaid down both sides and the top of the slide, banded round the
      // grip, and a gold hammer and trigger.
      // The bulky one: a heavy, deep slide and a long magazine out of the grip.
      add(0.2, 0.048, 0.036, BLUED, 0.065, 0.008); lid(b, 0.2, 0.03, 0.065, 0.0321);
      { const [x, y] = along(PISTOL_GRIP[0], PISTOL_GRIP[1], PISTOL_RAKE, 0, -PISTOL_LEN / 2 - 0.028); add(0.03, 0.05, 0.026, POLY, x, y, 0, PISTOL_RAKE); }
      { const [x, y] = along(PISTOL_GRIP[0], PISTOL_GRIP[1], PISTOL_RAKE, 0, -PISTOL_LEN / 2 - 0.055); lit(0.038, 0.01, 0.03, 0xffc838, x, y, 0, PISTOL_RAKE); }
      lit(0.17, 0.008, 0.03, worn(0xffc838), 0.065, 0.034);
      { const [x, y] = along(PISTOL_GRIP[0], PISTOL_GRIP[1], PISTOL_RAKE, 0, -PISTOL_LEN / 2 + 0.006); lit(0.035, 0.008, 0.031, 0xffc838, x, y, 0, PISTOL_RAKE); }
      gl.push(flat(0.17, 0.006, 0xffc838, 0.065, 0.0, 0.0182, 0), flat(0.17, 0.006, 0xffc838, 0.065, 0.0, -0.0182, 1));
      lit(0.01, 0.015, 0.011, 0xffc838, -0.039, 0.018, 0, 0.45); lit(0.006, 0.018, 0.007, 0xffc838, 0.03, -0.039, 0, 0.35);
      break;
    case 5:
      // Slug Gun: a heavy rifled sleeve over the barrel's front with its ports, a copper band,
      // a red fibre sight and a ghost ring on the receiver.
      b.push(rodX(0.018, 0.018, 0.42, 0.66, BLUED, 0.004, 0, 8));
      for (const x of [0.6, 0.615, 0.63]) b.push(flat(0.006, 0.02, INK, x, 0.0222, 0, 2));
      lit(0.03, 0.042, 0.042, 0xe0782a, 0.64, 0.004); lit(0.016, 0.02, 0.016, 0xff4a20, 0.6, 0.032);
      add(0.016, 0.026, 0.026, PAL.steelDark, 0.0, 0.026); b.push(flat(0.01, 0.01, INK, -0.0085, 0.03, 0, 5));
      break;
    case 6:
      // Street Sweeper: a drum magazine under the action, its winding key and rivets, its face
      // ringed teal.
      b.push(part(cyl(0.075, 0.075, 0.056, 12), BLUED, 0.1, -0.1, 0, X, 0, 0));
      gl.push(part(cyl(0.05, 0.05, 0.06, 10), 0x3ed0a4, 0.1, -0.1, 0, X, 0, 0));
      b.push(part(cyl(0.014, 0.014, 0.07, 6), PAL.steel, 0.1, -0.1, 0, X, 0, 0));
      add(0.006, 0.03, 0.064, PAL.steel, 0.1, -0.1);
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; pair(b, 0.006, 0.006, EDGE, 0.1 + Math.cos(a) * 0.064, -0.1 + Math.sin(a) * 0.064, 0.0285); }
      break;
    case 9:
      // Armour Piercing: a long barrel out to a muzzle brake, a hard white-blue line down both
      // sides of the receiver and round the brake.
      // A long optic rides the rail: a marksman's SMG, long and scoped against Frenzy's stub.
      b.push(rodX(0.009, 0.009, 0.31, 0.42, BLUED, 0, 0, 6, 'none'));
      add(0.034, 0.024, 0.024, STEEL, 0.43, 0); pair(b, 0.004, 0.016, INK, 0.425, 0, 0.0121); pair(b, 0.004, 0.016, INK, 0.437, 0, 0.0121);
      lit(0.22, 0.012, 0.05, worn(0xbfe0ff), 0.04, 0.01); lit(0.012, 0.026, 0.026, 0xbfe0ff, 0.41, 0);
      b.push(rodX(0.013, 0.013, -0.04, 0.12, BLUED, 0.055, 0, 6, 'none'), rodX(0.018, 0.013, 0.12, 0.16, BLUED, 0.055, 0, 6, 'bottom'));
      b.push(disc(0.016, LENS, 0.1605, 0.055, 0, 4, 6));
      lid(b, 0.2, 0.014, 0.06, 0.0681);
      add(0.014, 0.026, 0.014, STEEL, 0.0, 0.04); add(0.014, 0.026, 0.014, STEEL, 0.09, 0.04);
      break;
    case 10:
      // Frenzy: two magazines taped side by side, the receiver's side and the tape striped red.
      // Both run out long, curving forward, a fat stub compensator on the muzzle.
      add(0.036, 0.1, 0.028, 0x2e302f, 0.07, -0.09, 0.03, 0.12); add(0.036, 0.07, 0.028, 0x2e302f, 0.085, -0.165, 0.03, 0.3);
      for (const z of [0, 0.03]) { add(0.036, 0.08, 0.028, 0x2e302f, 0.115, -0.235, z, 0.5); add(0.042, 0.01, 0.032, EDGE, 0.135, -0.276, z, 0.5); }
      lit(0.04, 0.05, 0.062, worn(0xff3a20), 0.078, -0.13, 0.015, 0.25); lit(0.12, 0.014, 0.05, worn(0xff3a20), 0.02, -0.03);
      b.push(rodX(0.02, 0.02, 0.3, 0.35, STEEL, 0, 0, 6, 'top'));
      for (const x of [0.315, 0.335]) b.push(flat(0.008, 0.02, INK, x, 0.0201, 0, 2));
      break;
    case 14:
      // Battle Rifle (sand furniture in rifle()): a long box magazine, a muzzle brake and a
      // brass band on the fore-end.
      add(0.05, 0.13, 0.03, BLUED, 0.07, -0.1, 0, 0.12); add(0.054, 0.012, 0.034, PAL.steel, 0.078, -0.168, 0, 0.12);
      add(0.04, 0.026, 0.026, PAL.steelDark, 0.75, 0.002); pair(b, 0.006, 0.018, INK, 0.745, 0.002, 0.0131);
      lit(0.03, 0.04, 0.048, 0xffb040, 0.42, -0.026);
      break;
    case 17:
      // Hellfire: the barrels' clamp, a band round the housing and its vents glowing
      // orange-red.
      lit(0.035, 0.118, 0.118, 0xff5418, 0.72, 0); lit(0.03, 0.166, 0.158, 0xff5418, 0.17, 0);
      for (const y of [0.035, 0.015, -0.005, -0.025]) gl.push(flat(0.06, 0.008, 0xff5418, -0.07, y, -0.0757, 1));
      break;
    case 18:
      // Suppressor: the same in a cold blue, and a long vented shroud over the barrels.
      b.push(part(cyl(0.056, 0.056, 0.26, 8), BLUED, 0.6, 0, 0, 0, 0, -X));
      for (const x of [0.52, 0.56, 0.6, 0.64]) pair(b, 0.024, 0.03, INK, x, 0, 0.057);
      lit(0.035, 0.124, 0.124, 0x70b4ff, 0.74, 0); lit(0.03, 0.166, 0.158, 0x70b4ff, 0.17, 0);
      break;
    case 21:
      // Napalm: the tube's mouth banded fire-orange, a red band behind the sight, and a fat
      // fuel canister strapped low under the tube.
      lit(0.05, 0.112, 0.112, worn(0xff6a10), 0.62, 0); lit(0.03, 0.108, 0.108, worn(0xc83a18), 0.12, 0);
      // It stops short of the fore grip, so the off hand closes round the grip, not the canister.
      b.push(rodX(0.06, 0.06, 0.07, 0.29, 0x7a2a18, -0.115, -0.03, 8));
      b.push(flat(0.22, 0.02, blend(0x7a2a18, 0xd0a080, 0.35), 0.18, -0.0545, -0.03, 2));
      add(0.012, 0.13, 0.128, STEEL, 0.11, -0.112, -0.03); add(0.012, 0.13, 0.128, STEEL, 0.25, -0.112, -0.03);
      break;
    case 22:
      // Tank Buster: hazard yellow at both ends of the tube and a bigger warhead out of its
      // mouth, a tandem charge with its probe.
      // A big thermal sight box on the left rides high above the tube.
      lit(0.06, 0.112, 0.112, worn(0xffd030), 0.62, 0); lit(0.04, 0.12, 0.12, worn(0xffd030), -0.24, 0);
      add(0.16, 0.07, 0.06, 0x3a3e34, 0.24, 0.1, 0.03); lid(b, 0.16, 0.06, 0.24, 0.1351, 0x5c6052, 0, 0.03);
      add(0.03, 0.05, 0.03, STEEL, 0.24, 0.055, 0.03);
      b.push(disc(0.022, LENS, 0.3205, 0.1, 0.03, 4, 8), rodX(0.026, 0.026, 0.13, 0.16, PAL.rubber, 0.1, 0.03, 8, 'bottom'));
      b.push(rodX(0.06, 0.088, 0.76, 0.8, 0x55553a, 0, 0, 8, 'none'));
      b.push(rodX(0.088, 0.088, 0.8, 0.88, 0x5e5e40, 0, 0, 8, 'none'));
      b.push(part(cone(0.088, 0.1, 8), 0x55553a, 0.93, 0, 0, 0, 0, -X));
      b.push(rodX(0.012, 0.012, 0.98, 1.06, PAL.steelDark, 0, 0, 6));
      break;
  }
}
