// The melee weapons' models: the crowbar, the katana, the greatsword, and the katana's scabbard.
import * as THREE from 'three/webgpu';
import { CROWBAR, GREAT, KATANA } from '../protocol';
import { type GunParts, toScale } from './heroKit';
import { PAL, blend, darker, lighter, mute } from './palette';
import { type Part } from './util';

// A legendary's edge, lit: plain steel's shine, then by evolution (Crimson Fang, Moonlit Edge;
// Ashen Colossus, Stormbreaker).
export const EDGE: Record<number, number[]> = { [KATANA]: [0xc8d2e4, 0xff2030, 0x9fdcff], [GREAT]: [0x8a8e96, 0xff6a10, 0xb080ff] };

type V = [number, number, number];
const add3 = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

// Faces gathered by list and colour, each set one part at the end. Every face is turned to face
// away from a point given inside the solid, so the winding never needs thinking about.
class Faces {
  private sets = new Map<string, { to: Part[]; col: number; pos: number[] }>();
  private lists: Part[][] = [];
  private set(to: Part[], col: number) {
    let li = this.lists.indexOf(to);
    if (li < 0) { this.lists.push(to); li = this.lists.length - 1; }
    const key = `${li}:${col}`;
    let s = this.sets.get(key);
    if (!s) { s = { to, col, pos: [] }; this.sets.set(key, s); }
    return s;
  }
  tri(to: Part[], col: number, a: V, b: V, c: V, inside: V): void {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const area = Math.hypot(n[0], n[1], n[2]);
    if (area < 1e-9) return;
    const m = [(a[0] + b[0] + c[0]) / 3 - inside[0], (a[1] + b[1] + c[1]) / 3 - inside[1], (a[2] + b[2] + c[2]) / 3 - inside[2]];
    const p = this.set(to, col).pos;
    if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] >= 0) p.push(...a, ...b, ...c);
    else p.push(...a, ...c, ...b);
  }
  quad(to: Part[], col: number, a: V, b: V, c: V, d: V, inside: V): void {
    this.tri(to, col, a, b, c, inside); this.tri(to, col, a, c, d, inside);
  }
  // A flat plate lying on a surface: the quad a b c d facing away from `inside`.
  // A tube along rings (each ring a closed loop of points round centres[i]); col(i, j) gives
  // the face between ring i and i+1 and points j and j+1 its list and colour, or null to leave
  // it out.
  tube(rings: V[][], centres: V[], col: (i: number, j: number) => [Part[], number] | null, open = false): void {
    for (let i = 0; i + 1 < rings.length; i++) {
      const r0 = rings[i], r1 = rings[i + 1], n = r0.length;
      const mid: V = [(centres[i][0] + centres[i + 1][0]) / 2, (centres[i][1] + centres[i + 1][1]) / 2, (centres[i][2] + centres[i + 1][2]) / 2];
      for (let j = 0; j < (open ? n - 1 : n); j++) {
        const f = col(i, j);
        if (!f) continue;
        const k = (j + 1) % n;
        this.quad(f[0], f[1], r0[j], r0[k], r1[k], r1[j], mid);
      }
    }
  }
  // A ring closed by a fan, facing away from `inside`.
  cap(to: Part[], col: number, ring: V[], inside: V): void {
    const c: V = [0, 0, 0];
    for (const p of ring) { c[0] += p[0] / ring.length; c[1] += p[1] / ring.length; c[2] += p[2] / ring.length; }
    for (let j = 0; j < ring.length; j++) this.tri(to, col, c, ring[j], ring[(j + 1) % ring.length], inside);
  }
  done(): void {
    for (const s of this.sets.values()) {
      if (!s.pos.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3));
      s.to.push({ geo: g, color: s.col });
    }
    this.sets.clear();
  }
}

// A ring of points round a straight axis along x at (x, y, z): n points of an ellipse ry by rz,
// turned by `turn` of a step so a flat faces up and to the side.
function ringX(x: number, y: number, z: number, ry: number, rz: number, n: number, turn = 0.5, flat = true): V[] {
  const out: V[] = [], k = flat ? 1 / Math.cos(Math.PI / n) : 1;
  for (let j = 0; j < n; j++) {
    const a = ((j + turn) / n) * Math.PI * 2;
    out.push([x, y + Math.sin(a) * ry * k, z + Math.cos(a) * rz * k]);
  }
  return out;
}
// A straight round bar along x: rings at xs, radii by station, caps where asked.
function barX(f: Faces, to: Part[], col: number | ((i: number, j: number) => number), xs: number[], ry: number[], rz: number[], n: number, y = 0, z = 0, caps: 'none' | 'back' | 'front' | 'both' = 'none', turn = 0.5): void {
  const rings = xs.map((x, i) => ringX(x, y, z, ry[i] ?? ry[0], rz[i] ?? rz[0], n, turn));
  const cs = xs.map((x): V => [x, y, z]);
  f.tube(rings, cs, (i, j) => [to, typeof col === 'number' ? col : col(i, j)]);
  const c = typeof col === 'number' ? col : col(0, 0);
  if (caps === 'back' || caps === 'both') f.cap(to, c, rings[0], [xs[0] + 1, y, z]);
  if (caps === 'front' || caps === 'both') f.cap(to, c, rings[rings.length - 1], [xs[xs.length - 1] - 1, y, z]);
}
// A plate in the plane x = const (a guard): an outline in (y, z), extruded from x0 to x1.
function plateX(f: Faces, to: Part[], col: number, rimCol: number, x0: number, x1: number, outline: [number, number][], y = 0, z = 0, faceCol = col): void {
  const r0 = outline.map(([a, b]): V => [x0, y + a, z + b]), r1 = outline.map(([a, b]): V => [x1, y + a, z + b]);
  f.tube([r0, r1], [[x0, y, z], [x1, y, z]], () => [to, rimCol]);
  f.cap(to, faceCol, r0, [x1 + 1, y, z]); f.cap(to, col, r1, [x0 - 1, y, z]);
}
// A small diamond (or any 4-point patch) lying on a face, raised `lift` off it along `out`.
function lozenge(f: Faces, to: Part[], col: number, c: V, u: V, v: V, out: V, lift = 0.0012): void {
  const o = add3(c, out, lift);
  f.quad(to, col, add3(o, u), add3(o, v), add3(o, u, -1), add3(o, v, -1), add3(o, out, -1));
}

// A small hash for wear that has to look random but stay the same every time.
const hash = (i: number, j: number) => { const s = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453; return s - Math.floor(s); };

// ---------------------------------------------------------------------------------------------
// The katana: a long blade, near the wielder's height with its hilt, in one even curve. In the
// hero's units: the front hand at the origin, the guard at x 0.09, the hilt back to -0.34 and the
// point at (1.25, 0.13), the curve rising, the edge underneath.

const K_X0 = 0.098, K_TIP: [number, number] = [1.25, 0.13], K_S0 = 0.02;
// The spine runs on a circle tangent to the hilt's line at the blade's foot.
const K_DX = K_TIP[0] - K_X0, K_DY = K_TIP[1] - K_S0, K_R = (K_DX * K_DX + K_DY * K_DY) / (2 * K_DY), K_PHI = Math.asin(K_DX / K_R);
// The spine at s (0 the foot, 1 the point; more than 1 runs on past it, for the scabbard), and
// the way towards the spine from the edge there.
function kSpine(s: number): { p: V; up: V } {
  const a = s * K_PHI;
  return { p: [K_X0 + K_R * Math.sin(a), K_S0 + K_R * (1 - Math.cos(a)), 0], up: [-Math.sin(a), Math.cos(a), 0] };
}
const K_YOKOTE = 0.915;
const kWidth = (s: number, w1 = 0.028) => {
  const w = 0.04 + (w1 - 0.04) * Math.min(1, s / K_YOKOTE);
  if (s <= K_YOKOTE) return w;
  const u = Math.min(1, (s - K_YOKOTE) / (1 - K_YOKOTE));
  return w * Math.sqrt(Math.max(0, 1 - u * u));
};

function katana(evo: number, c: number): GunParts {
  const f = new Faces(), b: Part[] = [], gl: Part[] = [];
  const edge = EDGE[KATANA][evo] ?? EDGE[KATANA][0];
  const crimson = evo === 1, moon = evo === 2;
  // Fittings: brass, or copper on the Crimson Fang, silver on the Moonlit Edge.
  const metal = crimson ? 0x8a4a2a : moon ? 0xa4a6a0 : 0x8e6e2c, metalLit = lighter(metal, 0.25), metalDark = darker(metal, 0.6);
  const iron = 0x2e2a25, ironRust = blend(iron, PAL.rust, 0.35);
  // From above the camera sees the spine's lit bevel and the dark flat under it: two values.
  const MUNE = 0xc8c2a0, JI = crimson ? 0x3e1c18 : 0x3e3e38, HIRA = 0x8e8c7e, HAMON = moon ? 0xc4cccc : 0xc2bca4;
  const W1 = moon ? 0.036 : 0.028;

  // The blade: from the spine down, a ridged back (mune), the darker flat above the ridge line
  // (shinogi-ji), the ridge line, the polished flat, the temper line and the pale hardened edge,
  // its lit edge last. Its stations close up in the point (kissaki).
  const NB = 13, NK = 5, ss: number[] = [];
  for (let i = 0; i <= NB; i++) ss.push(K_YOKOTE * i / NB);
  for (let k = 1; k <= NK; k++) ss.push(K_YOKOTE + (1 - K_YOKOTE) * Math.sin((Math.PI / 2) * k / NK));
  if (moon) { ss.push(0.72, 0.745, 0.77, 0.795); ss.sort((a, b2) => a - b2); }
  // The Moonlit Edge's crescent: a scoop out of the spine.
  const dip = (s: number) => (moon && s > 0.7 && s < 0.81 ? 0.024 * Math.sin(Math.PI * (s - 0.7) / 0.11) ** 0.6 : 0);
  const rings: V[][] = [], cs: V[] = [];
  ss.forEach((s, i) => {
    const { p, up } = kSpine(s), w = kWidth(s, W1), t = (0.022 + (0.012 - 0.022) * Math.min(1, s / K_YOKOTE)) * (w / Math.max(1e-6, kWidth(Math.min(s, K_YOKOTE), W1)));
    const kissaki = s > K_YOKOTE ? (s - K_YOKOTE) / (1 - K_YOKOTE) : 0;
    // The temper line waves (gunome), then turns back towards the spine in the point (boshi).
    const ham0 = (moon ? 0.5 : 0.6) + (i % 2 ? 0.08 : -0.02) + (i % 4 === 1 ? 0.04 : 0);
    const ham = ham0 + (0.4 - ham0) * kissaki;
    const dp = dip(s), at = (fr: number, z: number): V => add3(add3(p, up, -fr * w - (fr < 0.7 ? dp * (1 - fr / 0.7) : 0)), [0, 0, z]);
    const zf = (fr: number) => 0.5 * t * Math.min(1, (1 - fr) / 0.7);
    const ridge = add3(p, up, 0.002 * (w / 0.04) - dp);
    const side = (sg: number): V[] => [at(0.06, sg * 0.42 * t), at(0.3, sg * zf(0.3)), at(ham, sg * zf(ham)), at(0.8, sg * zf(0.8))];
    const L = side(1), R = side(-1);
    rings.push([ridge, ...L, at(1, 0), ...R.reverse()]);
    cs.push(add3(p, up, -0.45 * w));
  });
  // Faces round the ring: 0 mune, 1 shinogi-ji, 2 hira, 3 hamon, 4 edge, then back up the other
  // side: 5 edge, 6 hamon, 7 hira, 8 shinogi-ji, 9 mune.
  const kind = [0, 1, 2, 3, 4, 4, 3, 2, 1, 0];
  f.tube(rings, cs, (i, j) => {
    const k = kind[j];
    if (k === 4) return [gl, edge];
    if (k === 0) return [b, MUNE];
    if (k === 1) return [b, i % 5 === 2 && j < 5 ? blend(JI, PAL.rust, 0.3) : JI];
    if (k === 2) return [b, i === 0 ? darker(HIRA, 0.8) : i % 6 === 4 && j > 5 ? lighter(HIRA, 0.08) : HIRA];
    return [b, HAMON];
  });

  // The yokote, the line across the blade where the point begins: a pale stroke each side.
  {
    const { p, up } = kSpine(K_YOKOTE), w = kWidth(K_YOKOTE, W1), t = 0.012, dx = 0.004;
    for (const sg of [1, -1]) {
      const a0 = add3(add3(p, up, -0.3 * w), [0, 0, sg * (t * 0.5 + 0.0006)]), a1 = add3(add3(p, up, -0.8 * w), [0, 0, sg * (t * 0.143 + 0.0006)]);
      f.quad(b, lighter(HAMON, 0.3), a0, add3(a0, [dx, 0, 0]), add3(a1, [dx, 0, 0]), a1, add3(p, up, -0.5 * w));
    }
  }
  // The Crimson Fang's barbs: three teeth cut back along the spine near the point.
  if (crimson) for (const s0 of [0.79, 0.845, 0.895]) {
    const a = kSpine(s0), c1 = kSpine(s0 + 0.04), t = 0.01;
    const base0 = add3(a.p, a.up, 0.001), tip = add3(add3(a.p, a.up, 0.026), [-0.02, 0, 0]);
    const A = add3(base0, [0, 0, t * 0.5]), B = add3(base0, [0, 0, -t * 0.5]), C = add3(c1.p, c1.up, 0.001), inside = add3(a.p, a.up, -0.01);
    f.tri(b, JI, A, B, tip, inside); f.tri(b, MUNE, B, C, tip, inside); f.tri(b, MUNE, C, A, tip, inside);
  }
  // The habaki: a brass collar round the blade's foot.
  {
    const r0: V[] = [], r1: V[] = [], x0 = 0.094, x1 = 0.132, h = 0.025, d = 0.0145, yc = -0.0005;
    const sec: [number, number][] = [[h, 0], [h * 0.8, d], [-h, d * 0.6], [-h * 1.05, 0], [-h, -d * 0.6], [h * 0.8, -d]];
    for (const [y, z] of sec) { r0.push([x0, yc + y, z]); r1.push([x1, yc + y * 0.94, z * 0.92]); }
    f.tube([r0, r1], [[x0, yc, 0], [x1, yc, 0]], (_i, j) => [b, j === 0 || j === 5 ? metalLit : metal]);
    f.cap(b, metalDark, r1, [x0, yc, 0]);
  }
  // The tsuba: an iron guard, four-lobed (mokko) on plain steel, pointed on the Crimson Fang,
  // round with a crescent cut in it on the Moonlit Edge.
  {
    const n = crimson ? 16 : 12, ol: [number, number][] = [];
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2;
      const r = crimson ? (j % 2 ? 0.041 : 0.054) : moon ? 0.048 : 0.05 * (1 - 0.13 * Math.abs(Math.sin(2 * a)) ** 2);
      ol.push([Math.sin(a) * r * 1.08, Math.cos(a) * r * 0.92]);
    }
    plateX(f, b, iron, ironRust, 0.084, 0.093, ol, -0.002, 0, darker(iron, 0.85));
    // A crescent cut in the Moonlit Edge's guard.
    if (moon) for (const x of [0.0835, 0.0935]) {
      const sg = x < 0.088 ? -1 : 1;
      lozenge(f, b, 0xc8ccc8, [x, 0.022, 0.018], [0, 0.008, -0.004], [0, -0.004, -0.012], [sg, 0, 0], 0.0007);
    }
  }
  // The tsuka: a long two-hand hilt of pale ray skin bound in the player's colour, its crossings
  // leaving diamonds of the skin bare, a menuki under the binding each side, the iron collar
  // (fuchi) at the guard and the cap (kashira) at the end.
  {
    const wrap = darker(mute(c, 0.6, 0.15), 0.68), wrapDark = darker(wrap, 0.6), same = 0xb7ab88;
    const xs = [-0.322, -0.2, -0.08, 0.06], ry = [0.0145, 0.0137, 0.014, 0.0148], rz = [0.0125, 0.0117, 0.0119, 0.0127];
    barX(f, b, (i, j) => (j % 2 ? wrap : i === 1 ? wrapDark : darker(wrap, 0.85)), xs, ry, rz, 8);
    // The diamonds, on the top and side flats (the underside, against the palms, is not seen).
    const ND = 7, x0 = -0.3, step = 0.054;
    for (let d = 0; d < ND; d++) {
      const x = x0 + d * step + step / 2, hy = 0.014, hz = 0.0119;
      for (const [cy, cz, oy, oz] of [[hy, 0, 1, 0], [0, hz, 0, 1], [0, -hz, 0, -1]]) {
        const u: V = [0.019, 0, 0], v: V = oy ? [0, 0, 0.0065] : [0, 0.0078, 0];
        lozenge(f, b, same, [x, cy, cz], u, v, [0, oy, oz], 0.0012);
      }
    }
    // The bamboo peg (mekugi) through the hilt near the collar, its end showing each side.
    for (const sg of [1, -1]) lozenge(f, b, 0x9a8a5a, [0.035, 0.002, sg * 0.0126], [0.003, 0, 0], [0, 0.003, 0], [0, 0, sg], 0.0012);
    // Menuki: little brass ornaments under the binding, front on one side, back on the other.
    lozenge(f, b, metal, [-0.12, 0.0, 0.0121], [0.016, 0.002, 0], [0, 0.0055, 0], [0, 0, 1], 0.0022);
    lozenge(f, b, metalLit, [-0.12, 0.0015, 0.0121], [0.008, 0, 0], [0, 0.0025, 0], [0, 0, 1], 0.003);
    lozenge(f, b, metal, [-0.19, 0.0, -0.0121], [0.016, -0.002, 0], [0, 0.0055, 0], [0, 0, -1], 0.0022);
    barX(f, b, (_i, j) => (j === 1 || j === 2 ? metalLit : iron), [0.058, 0.08], [0.0166], [0.0142], 8);
    barX(f, b, (_i, j) => (j === 1 || j === 2 ? metal : iron), [-0.345, -0.33, -0.317], [0.0145, 0.0165, 0.016], [0.012, 0.0138, 0.0135], 8, 0, 0, 'back');
    // The Crimson Fang's red tassel off the kashira.
    if (crimson) {
      const red = 0x7a2018, redDark = darker(red, 0.6);
      f.quad(b, red, [-0.34, -0.012, 0.004], [-0.345, -0.012, -0.004], [-0.38, -0.075, -0.006], [-0.372, -0.078, 0.006], [-0.3, -0.04, 0]);
      f.quad(b, redDark, [-0.372, -0.078, 0.006], [-0.38, -0.075, -0.006], [-0.39, -0.1, -0.008], [-0.378, -0.104, 0.008], [-0.3, -0.09, 0]);
    }
  }
  f.done();
  return { body: b, spin: [], glow: gl };
}

// The katana's scabbard, in the blade's own space: the blade at rest in it lies at the origin as
// it does in the hand, so the mouth is at the guard and the scabbard runs on along +x, curved as
// the blade is, a little past its point.
export function sayaParts(c: number): Part[] {
  const f = new Faces(), b: Part[] = [];
  const LAC = 0x2e1e16, WORN = 0x4e3622, HORN = 0x8e6e2c, CAP = 0xb4a684, SHEEN = 0x5e3a2a, cord = darker(mute(c, 0.6, 0.15), 0.9);
  const N = 14, END = 1.045, rings: V[][] = [], cs: V[] = [];
  for (let i = 0; i <= N; i++) {
    const s = -0.005 + (END + 0.005) * i / N, { p, up } = kSpine(s);
    // The scabbard stays as wide as the blade's yokote past the point, then rounds off.
    const w = Math.max(kWidth(Math.min(s, K_YOKOTE)), 0.027) + 0.012, t = 0.013 + (0.011 - 0.013) * Math.min(1, s);
    const top = add3(p, up, 0.006), at = (fr: number, z: number): V => add3(add3(top, up, -fr * w), [0, 0, z]);
    rings.push([top, at(0.18, t), at(0.78, t * 0.92), at(1, 0), at(0.78, -t * 0.92), at(0.18, -t)]);
    cs.push(at(0.5, 0));
  }
  f.tube(rings, cs, (i, j) => {
    if (i === 0) return [b, HORN];
    if (i === N - 1) return [b, CAP];
    const worn = (j === 0 || j === 3) ? hash(i, j) > 0.55 : hash(i, j) > 0.8;
    return [b, j === 0 || j === 5 ? (worn ? lighter(SHEEN, 0.08) : SHEEN) : worn ? WORN : j === 2 || j === 4 ? darker(LAC, 0.8) : LAC];
  });
  f.cap(b, CAP, rings[N], cs[N - 1]);
  f.cap(b, PAL.inkWarm, rings[0], cs[1]);
  // The kurikata, a knob on the outer side the cord runs through, and the cord (sageo): a turn
  // round the scabbard and a loop hanging from the knob.
  const at = (s: number, fr: number, z: number): V => { const { p, up } = kSpine(s); return add3(add3(add3(p, up, 0.006), up, -fr * 0.047), [0, 0, z]); };
  const kn = at(0.1, 0.45, 0.014);
  f.quad(b, 0x4a3a2a, add3(kn, [-0.018, 0.008, 0]), add3(kn, [0.018, 0.008, 0]), add3(kn, [0.018, -0.008, 0.004]), add3(kn, [-0.018, -0.008, 0.004]), add3(kn, [0, 0, -0.02]));
  const band = [at(0.135, -0.05, 0), at(0.135, 0.18, 0.0145), at(0.135, 0.8, 0.0135), at(0.135, 1.06, 0), at(0.135, 0.8, -0.0135), at(0.135, 0.18, -0.0145)];
  const band2 = band.map((q) => add3(q, [0.012, 0, 0]));
  f.tube([band, band2], [at(0.135, 0.5, 0), at(0.15, 0.5, 0)], (_i, j) => [b, j % 3 === 1 ? darker(cord, 0.75) : cord]);
  const l0 = add3(kn, [-0.006, -0.002, 0.004]), l1 = add3(kn, [-0.03, -0.09, 0.008]), l2 = add3(kn, [0.03, -0.1, 0.008]), l3 = add3(kn, [0.012, -0.002, 0.004]);
  const w2: V = [0.006, 0, 0];
  f.quad(b, cord, l0, add3(l0, w2), add3(l1, w2), l1, add3(kn, [0, -0.05, -0.02]));
  f.quad(b, darker(cord, 0.8), l1, add3(l1, [0, 0.006, 0]), add3(l2, [0, 0.006, 0]), l2, add3(kn, [0, -0.05, -0.02]));
  f.quad(b, cord, l2, add3(l2, [-0.006, 0, 0]), add3(l3, [-0.006, 0, 0]), l3, add3(kn, [0, -0.05, -0.02]));
  f.done();
  return b;
}

// ---------------------------------------------------------------------------------------------
// The greatsword, in the hero's units: the guard at x 0.05, the grip back to -0.335, the point at
// 1.24, all then moved forward by GREAT_SHIFT. A slab of iron: bevelled edges, a fuller, notches
// hacked in both edges, a ricasso with lugs, a crossguard with shaped ends, a wired leather grip
// and a wheel pommel set with a stone.
function greatsword(evo: number, c: number, temper: boolean): GunParts {
  const f = new Faces(), b: Part[] = [], gl: Part[] = [];
  const edge = EDGE[GREAT][evo] ?? EDGE[GREAT][0];
  const ash = evo === 1, storm = evo === 2, polished = temper && !evo;
  // Hard steps of value: one bright lit bevel along the top, the flat, the dark fuller, the
  // darker bevel underneath.
  const FLAT = ash ? 0x3a3732 : storm ? 0x3a3c4c : polished ? 0x56606a : 0x3a4450;
  const LIT = ash ? 0x6a655a : storm ? 0x8a88a0 : polished ? 0xb0ae9e : 0x8e8c7e;
  const LOW = darker(FLAT, 0.78), FULLER = ash ? 0x221f1a : storm ? 0x24243a : 0x26291e;
  const RIC = ash ? 0x2e2b26 : 0x30343a, iron = ash ? 0x2a2622 : storm ? 0x2e2e38 : 0x3a3630;

  // Stations along the blade; a nick is a dip in one edge's half width. The blade widens a
  // little towards the point; each evolution has its own point: plain a spear point,
  // Ashen Colossus broken off jagged, Stormbreaker forked (its prongs added after), tempered
  // squared off.
  const hwScale = storm ? 0.85 : 1;
  const xs = [0.075, 0.2, 0.215, 0.26, 0.35, 0.45, 0.47, 0.49, 0.645, 0.66, 0.68, 0.825, 0.84, 0.86, 0.995, 1.01, 1.03, 1.1];
  const base = (x: number) => hwScale * (x < 0.21 ? 0.058 : x < 0.26 ? 0.058 + (0.074 - 0.058) * (x - 0.21) / 0.05 : 0.074 + 0.008 * (x - 0.26) / 0.84);
  const hw = base(1.1);
  const tips: [number, number, number][] = temper ? [[1.2, hw, hw], [1.24, hw * 0.72, hw * 0.72]]
    : ash ? [[1.15, hw * 0.75, hw], [1.19, hw * 0.1, hw * 0.85], [1.215, hw * 0.35, hw * 0.3], [1.24, hw * 0.05, hw * 0.15]]
    : storm ? [[1.16, hw, hw]]
    : [[1.17, hw * 0.72, hw * 0.72], [1.215, hw * 0.36, hw * 0.36], [1.24, 0.003, 0.003]];
  const notchT: Record<string, number> = temper ? {} : ash ? { 0.47: 0.03, 0.645: 0.034, 0.66: 0.04, 0.68: 0.034, 0.84: 0.026 } : storm ? { 0.47: 0.016, 0.84: 0.014 } : { 0.47: 0.028, 0.84: 0.022 };
  const notchB: Record<string, number> = temper ? {} : ash ? { 1.01: 0.026 } : storm ? { 0.66: 0.014, 1.01: 0.012 } : { 0.66: 0.026, 1.01: 0.02 };
  const fuller = (x: number) => (x > 0.24 && x < 0.98 ? 1 : 0);
  const rings: V[][] = [], cs: V[] = [], sx: number[] = [];
  const station = (x: number, tT: number, tB: number) => {
    const wd = (tT + tB) / 2, th = 0.018 * Math.min(1, Math.max(0.15, wd / 0.03)), fd = fuller(x) * 0.008, fw = 0.014;
    const bev = x < 0.215 ? 0.004 : 0.022, ez = 0.0045 * Math.min(1, Math.max(0.3, wd / 0.03));
    const ys = [tT, tT - 0.006, tT - bev, fw, 0, -fw, -tB + bev, -tB + 0.006, -tB];
    for (let k = 1; k < ys.length; k++) ys[k] = Math.min(ys[k], ys[k - 1]);
    const zs = [0, ez, th * 0.88, th, th - fd, th, th * 0.88, ez, 0];
    const side = (sg: number): V[] => ys.slice(1, 8).map((y, k): V => [x, y, sg * zs[k + 1]]);
    rings.push([[x, ys[0], 0], ...side(1), [x, ys[8], 0], ...side(-1).reverse()]);
    cs.push([x, (ys[0] + ys[8]) / 2, 0]); sx.push(x);
  };
  for (const x of xs) {
    const hb = base(x), ht = hb + (x > 0.215 && temper ? 0.02 * Math.min(1, hb / 0.06) : 0);
    station(x, ht - (notchT[x] ?? 0), hb - (notchB[x] ?? 0));
  }
  for (const [x, t, bt] of tips) station(x, t + (temper ? 0.02 : 0) * Math.min(1, t / 0.06), bt);
  // Round the ring: 0 top glow, 1 top bevel (lit), 2 upper flat, 3 4 fuller, 5 lower flat,
  // 6 lower bevel, 7 bottom glow, then the same back up the other side.
  const kinds = [0, 1, 2, 3, 4, 5, 6, 7, 7, 6, 5, 4, 3, 2, 1, 0];
  f.tube(rings, cs, (i, j) => {
    const k = kinds[j], x = (sx[i] + sx[i + 1]) / 2, ric = sx[i + 1] <= 0.215;
    if (ric) return [b, k === 1 ? darker(LIT, 0.7) : RIC];
    if (k === 0 || k === 7) return [gl, edge];
    if (k === 1) return [b, LIT];
    if (k === 6) return [b, LOW];
    if (k === 3 || k === 4) return [b, fuller(x) ? FULLER : FLAT];
    return [b, FLAT];
  });
  // The end where a point is cut off or broken, and Stormbreaker's two prongs.
  if (temper || ash || storm) f.cap(b, ash ? 0x4a3a2a : FLAT, rings[rings.length - 1], [sx[sx.length - 1] - 0.05, 0, 0]);
  if (storm) {
    const x0 = sx[sx.length - 1], th = 0.016;
    for (const sg of [1, -1]) {
      const a: V = [x0, sg * hw, 0], m: V = [x0, sg * 0.006, 0], zp: V = [x0, sg * hw * 0.5, th], zn: V = [x0, sg * hw * 0.5, -th];
      const tip: V = [1.24, sg * hw * 0.62, 0], inside: V = [x0 - 0.02, sg * hw * 0.5, 0];
      f.tri(b, LIT, a, zp, tip, inside); f.tri(b, LIT, a, zn, tip, inside);
      f.tri(b, FLAT, m, zp, tip, inside); f.tri(b, FLAT, m, zn, tip, inside);
    }
  }
  // Lugs at the ricasso's end, a hook each side, iron.
  for (const sg of [1, -1]) {
    const y = sg * 0.058;
    f.quad(b, iron, [0.2, y, 0.012], [0.235, y + sg * 0.03, 0.006], [0.235, y + sg * 0.03, -0.006], [0.2, y, -0.012], [0.21, 0, 0]);
    f.quad(b, iron, [0.2, y, 0.012], [0.215, y, 0.012], [0.235, y + sg * 0.03, 0.006], [0.235, y + sg * 0.03, 0.006], [0.21, y - sg * 0.02, 0]);
    f.quad(b, iron, [0.2, y, -0.012], [0.215, y, -0.012], [0.235, y + sg * 0.03, -0.006], [0.235, y + sg * 0.03, -0.006], [0.21, y - sg * 0.02, 0]);
  }
  // The blade's marks by evolution, on both flats: Ashen Colossus' cracks with embers in them,
  // Stormbreaker's angular runes cut into the fuller, a tempered blade's glowing seam.
  const mark = (pts: [number, number][], wd: number, col: number) => {
    for (const sg of [1, -1]) for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], len = Math.hypot(x1 - x0, y1 - y0), nx = -(y1 - y0) / len * wd / 2, ny = (x1 - x0) / len * wd / 2;
      const z = sg * 0.0186;
      f.quad(gl, col, [x0 + nx, y0 + ny, z], [x1 + nx, y1 + ny, z], [x1 - nx, y1 - ny, z], [x0 - nx, y0 - ny, z], [0, 0, 0]);
    }
  };
  if (ash) {
    mark([[0.3, 0.07], [0.34, 0.035], [0.32, 0.0], [0.37, -0.03]], 0.007, edge);
    mark([[0.47, 0.06], [0.5, 0.03], [0.55, 0.035], [0.58, -0.01]], 0.007, edge);
    mark([[0.67, -0.06], [0.7, -0.025], [0.74, -0.03], [0.77, 0.01]], 0.007, edge);
    mark([[0.85, 0.06], [0.88, 0.02], [0.94, 0.01]], 0.006, edge);
    mark([[1.0, -0.055], [1.04, -0.02], [1.08, -0.025]], 0.006, edge);
  }
  if (storm) for (let r = 0; r < 6; r++) {
    const x = 0.32 + r * 0.11;
    if (r % 3 === 0) mark([[x, 0.036], [x + 0.035, 0], [x, -0.036]], 0.008, edge);
    else if (r % 3 === 1) mark([[x, 0.038], [x + 0.016, -0.038], [x + 0.034, 0.038]], 0.008, edge);
    else { mark([[x, 0.038], [x, -0.038]], 0.008, edge); mark([[x + 0.008, 0.0], [x + 0.034, 0.024]], 0.008, edge); }
  }
  if (temper) {
    mark([[0.23, 0.0], [0.96, 0.0]], 0.01, 0xff7a1c);
    mark([[0.3, 0.0], [0.7, 0.0]], 0.005, 0xffd070);
    mark([[0.24, 0.058], [1.06, 0.052]], 0.005, 0xff7a1c);
  }

  // A rust patch and pits on the flats, where the steel was left wet.
  if (!ash && !polished) {
    for (const sg of [1, -1]) {
      lozenge(f, b, 0x5a3a22, [0.3, -0.045 * sg, sg * 0.018], [0.03, 0.004, 0], [-0.004, 0.014, 0], [0, 0, sg], 0.0008);
      lozenge(f, b, PAL.rust, [0.31, -0.043 * sg, sg * 0.018], [0.014, 0.002, 0], [-0.002, 0.007, 0], [0, 0, sg], 0.0012);
      for (const [x, y, sz] of [[0.74, -0.05, 0.009], [0.93, 0.05, 0.008]]) lozenge(f, b, FULLER, [x, y * sg, sg * 0.018], [sz, sz * 0.3, 0], [-sz * 0.2, sz * 0.6, 0], [0, 0, sg], 0.0008);
    }
  }
  // The crossguard: a block over the blade's foot and two arms tapering out to ends turned
  // towards the blade; Stormbreaker's forked, Ashen Colossus' blunt and blackened.
  {
    const g = iron, gLit = lighter(iron, 0.15), gx = 0.05;
    plateX(f, b, g, gLit, gx - 0.032, gx + 0.032, [[0.05, 0.034], [0.05, -0.034], [-0.05, -0.034], [-0.05, 0.034]]);
    for (const sg of [1, -1]) {
      const zs = [0.034, 0.12, 0.18], hs = [0.036, 0.026, 0.03], ds = [0.026, 0.02, 0.022];
      const rings2 = zs.map((z, i): V[] => [[gx - ds[i], hs[i], sg * z], [gx + ds[i], hs[i], sg * z], [gx + ds[i], -hs[i], sg * z], [gx - ds[i], -hs[i], sg * z]]);
      f.tube(rings2, zs.map((z): V => [gx, 0, sg * z]), (_i, j) => [b, j === 0 ? gLit : j === 2 ? darker(g, 0.8) : g]);
      // The end, turned towards the blade.
      const e0 = rings2[2], tip = storm ? 0.1 : ash ? 0.03 : 0.045, ez = sg * (ash ? 0.205 : storm ? 0.235 : 0.215), eh = storm ? 0.05 : 0.028;
      const e1: V[] = [[gx + tip - 0.02, eh, ez], [gx + tip + 0.02, eh, ez], [gx + tip + 0.02, -eh, ez], [gx + tip - 0.02, -eh, ez]];
      f.tube([e0, e1], [[gx, 0, sg * 0.18], [gx + tip, 0, ez]], (_i, j) => [b, j === 0 ? gLit : g]);
      f.cap(b, g, e1, [gx, 0, sg * 0.18]);
      if (storm) for (const yy of [0.036, -0.036]) {
        f.quad(b, gLit, [gx + tip, yy + 0.006, ez], [gx + tip + 0.05, yy + 0.012, ez + sg * 0.01], [gx + tip + 0.05, yy, ez + sg * 0.01], [gx + tip, yy - 0.006, ez], [gx + tip - 0.02, yy, ez - sg * 0.02]);
      }
    }
    if (temper) for (const z of [0.07, -0.07, 0.15, -0.15]) barX(f, b, 0x26282c, [gx - 0.034, gx + 0.034], [0.042], [0.01], 4, 0, z, 'none', 0);
  }
  // The grip: leather in a spiral wrap, bound with wire at both ends, and the wheel pommel with
  // the player's stone in each face.
  {
    const L = ash ? 0x2e2218 : PAL.leather, LD = darker(L, 0.7);
    const gxs: number[] = [];
    for (let x = -0.29; x <= 0.02; x += 0.031) gxs.push(x);
    const rings2 = gxs.map((x, i) => ringX(x, 0, 0, 0.019 + (i % 2) * 0.0012, 0.0175 + (i % 2) * 0.0012, 6).map((p, j): V => [p[0] + j * 0.005, p[1], p[2]]));
    f.tube(rings2, gxs.map((x): V => [x, 0, 0]), (i, j) => [b, (i + (j > 2 ? 1 : 0)) % 2 ? LD : L]);
    const wire = 0x8a7a58;
    for (const x of [-0.28, 0.008]) barX(f, b, wire, [x, x + 0.01], [0.0214], [0.02], 6);
    // The pommel: a wheel of iron, its axis across the blade, a stone each side.
    const P = -0.325, pr = 0.046, pt = 0.022, n = 8, wheel: V[] = [], wheel2: V[] = [];
    for (let j = 0; j < n; j++) { const a = ((j + 0.5) / n) * Math.PI * 2; wheel.push([P + Math.cos(a) * pr, Math.sin(a) * pr, pt]); wheel2.push([P + Math.cos(a) * pr, Math.sin(a) * pr, -pt]); }
    f.tube([wheel, wheel2], [[P, 0, pt], [P, 0, -pt]], (_i, j) => [b, j < 4 ? lighter(iron, 0.12) : iron]);
        for (const sg of [1, -1]) {
      f.cap(b, darker(iron, 0.85), sg > 0 ? wheel : wheel2, [P, 0, 0]);
      const stone = mute(c, 0.85, 0.05), st: V[] = [];
      for (let j = 0; j < 6; j++) { const a = (j / 6) * Math.PI * 2; st.push([P + Math.cos(a) * 0.019, Math.sin(a) * 0.019, sg * (pt + 0.003)]); }
      f.cap(b, stone, st, [P, 0, 0]);
      lozenge(f, b, lighter(stone, 0.45), [P + 0.005, 0.007, sg * (pt + 0.0032)], [0.003, 0, 0], [0, 0.003, 0], [0, 0, sg], 0.0005);
    }
    barX(f, b, iron, [-0.375, -0.368], [0.012], [0.012], 6, 0, 0, 'back');
  }
  f.done();
  // The whole sword sits GREAT_SHIFT forward of the numbers above, so the gun hand at the origin
  // (where the moves hold it) closes a hand's breadth clear of the guard.
  for (const p of [...b, ...gl]) p.geo.translate(GREAT_SHIFT, 0, 0);
  return { body: b, spin: [], glow: gl };
}

// ---------------------------------------------------------------------------------------------
// Where the hands close on the crowbar's tape, metres along it: the gun hand nearer the head, the
// off hand a hand's breadth behind it.
export const CROWBAR_HANDS = [0.045, -0.055];
// Where the hands close on the legendaries' hilts, in the hero's units along +x: the katana's
// gun hand just behind the collar, the off hand at the cap; the greatsword's a hand's breadth
// clear of the guard, the off hand behind it. And each hilt's half height and half width.
export const KATANA_HANDS = [-0.01, -0.262], KATANA_HILT = [0.0148, 0.0127];
const GREAT_SHIFT = 0.066;
export const GREAT_HANDS = [0, -0.135], GREAT_HILT = [0.0202, 0.0202];

// The crowbar, in metres: a hex bar in chipped red paint, its gooseneck curling over to a split
// claw at the far end, a bent chisel at the near one, and tape round the grip in the player's
// colour.
function crowbar(c: number): GunParts {
  const f = new Faces(), b: Part[] = [];
  const PAINT = 0x7a2a1a, PAINT_DARK = darker(PAINT, 0.75), BARE = 0x6a6860, CHIP = 0x5a5850, RUST = blend(PAL.rust, 0x4a3420, 0.3);
  const r = 0.014, n = 6;
  // A path in the xy plane: points, and the hex rings round them.
  const path: V[] = [];
  // The chisel end, bent down a little.
  path.push([-0.175, -0.028, 0], [-0.15, -0.012, 0]);
  for (let x = -0.12; x <= 0.57; x += 0.069) path.push([x, 0, 0]);
  // The gooseneck: a turn over a circle, then the claw on along its line.
  const cx = 0.58, cy = 0.062, cr = 0.062, A = Math.PI / 2 + 0.45;
  for (let k = 0; k <= 7; k++) { const a = -Math.PI / 2 + (A + Math.PI / 2) * k / 7; path.push([cx + Math.cos(a) * cr, cy + Math.sin(a) * cr, 0]); }
  const end = path[path.length - 1], ta = A + Math.PI / 2, dir: V = [Math.cos(ta), Math.sin(ta), 0];
  const claw0 = path.length;
  path.push(add3(end, dir, 0.025), add3(end, dir, 0.045));
  const rings: V[][] = [];
  path.forEach((p, i) => {
    const a = path[Math.max(0, i - 1)], bb = path[Math.min(path.length - 1, i + 1)];
    const tx = bb[0] - a[0], ty = bb[1] - a[1], tl = Math.hypot(tx, ty), nx = -ty / tl, ny = tx / tl;
    // Thinner across the bend's plane at the chisel and the claw, wider across it at the claw.
    let ra = r, rb = r;
    if (i === 0) { ra = 0.004; rb = 0.014; }
    if (i === 1) { ra = 0.009; rb = 0.013; }
    if (i >= claw0 - 8 && i < claw0 - 1) { ra = r * 1.25; rb = r * 1.2; }
    if (i >= claw0 - 1) { const u = (i - claw0 + 2) / 3; ra = r * (1.2 - 0.85 * u); rb = r * (1.2 + 0.6 * u); }
    const ring: V[] = [];
    for (let j = 0; j < n; j++) { const q = ((j + 0.5) / n) * Math.PI * 2; ring.push([p[0] + nx * Math.sin(q) * ra * 1.15, p[1] + ny * Math.sin(q) * ra * 1.15, Math.cos(q) * rb * 1.15]); }
    rings.push(ring);
  });
  const grip0 = 2, grip1 = 4;
  f.tube(rings, path, (i, j) => {
    if (i < 2) return [b, j % 3 === 0 ? CHIP : PAINT_DARK];
    if (i >= claw0 - 2) return [b, j % 2 ? BARE : CHIP];
    const h = hash(i, j);
    return [b, h > 0.8 ? CHIP : h > 0.72 ? RUST : i >= grip0 && i <= grip1 && j > 3 ? PAINT_DARK : PAINT];
  });
  f.cap(b, BARE, rings[0], path[1]);
  // The claw split in two: a V cut in its end between two tips.
  const last = rings[rings.length - 1], tip = add3(end, dir, 0.045);
  const t2 = add3(tip, dir, 0.014);
  for (const sg of [1, -1]) {
    const tp: V = [t2[0], t2[1], sg * 0.011], mid: V = [tip[0], tip[1], 0];
    for (let j = 0; j < n; j++) {
      const p = last[j], q = last[(j + 1) % n];
      if ((p[2] > 0) !== (sg > 0) && Math.abs(p[2]) > 1e-4) continue;
      if ((q[2] > 0) !== (sg > 0) && Math.abs(q[2]) > 1e-4) continue;
      f.tri(b, BARE, p, q, tp, mid);
    }
    f.tri(b, darker(BARE, 0.7), mid, tp, last[sg > 0 ? 0 : 3], add3(tip, dir, -0.02));
  }
  f.cap(b, darker(BARE, 0.7), last, add3(tip, dir, -0.02));
  // Tape round the grip in the player's colour, a turn darker, a loose end.
  const tape = mute(c, 0.7, 0.12), tapeD = darker(tape, 0.7);
  const tx = [-0.11, -0.07, -0.03, 0.01, 0.05, 0.09];
  const tr = tx.map((x, i) => ringX(x, 0, 0, 0.0175, 0.0175, 6).map((p, j): V => [p[0] + j * 0.004 + (i === 0 ? 0.008 : 0), p[1], p[2]]));
  f.tube(tr, tx.map((x): V => [x, 0, 0]), (i, j) => [b, (i + (j > 2 ? 1 : 0)) % 2 ? tapeD : blend(tape, PAL.dirt, 0.15 * i)]);
  f.quad(b, tape, [-0.12, -0.014, 0.012], [-0.138, -0.014, 0.012], [-0.15, -0.03, 0.014], [-0.132, -0.032, 0.014], [-0.13, 0, 0]);
  f.done();
  return { body: toScale(b), spin: [], glow: [] };
}

// The crowbar or a legendary blade in the hand, facing +x along its length from the gun hand at
// the origin. The crowbar is in metres; the legendaries are in the hero's own units, so they
// are drawn GROUP times over their numbers here.
export function bladeParts(w: number, c: number, evo = 0, temper = false): GunParts {
  if (w === CROWBAR) return crowbar(c);
  if (w === KATANA) return katana(evo, c);
  if (w === GREAT) return greatsword(evo, c, temper);
  return { body: [], spin: [], glow: [] };
}
