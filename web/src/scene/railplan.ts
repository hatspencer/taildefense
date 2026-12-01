import type { SiteDef } from '../protocol';

// The railway's plan, as data: no three.js here, so the lab (the demo bundle) can lay out a
// line and a train without pulling the scene in. rail.ts builds the models from it.
//
// The sim (internal/game) makes these site kinds solid as boxes of half length x half width
// in tiles, the convention of wreckHalf in internal/game/wreck.go; the models keep to them:
//   27 SiteWagon  a freight wagon, searched one by one        1.6  x 0.5
//   28 SiteLoco   the locomotive, scenery, never searched     1.75 x 0.55
// (SiteKind.Wagon and SiteKind.Loco once protocol.ts has them.)
export const RAIL_WAGON = 27, RAIL_LOCO = 28;
export const WAGON_HALF: [number, number] = [1.6, 0.5], LOCO_HALF: [number, number] = [1.75, 0.55];

// A wagon's looks, in the order of rail.ts's WAGON_LOOKS: a boxcar with its door ajar, the
// same in dull green leaning off the rails, a flat wagon with a lashed load under a tarp, an
// open gondola of coal, and a gondola of scrap tipped over on its side.
export const enum Look { Boxcar = 0, BoxcarLean, Flat, Gondola, GondolaTipped }
// How often each look comes up.
const LOOK_WEIGHT = [0.25, 0.2, 0.2, 0.2, 0.15];
export const LOOKS = LOOK_WEIGHT.length;

function hash2(x: number, y: number): number {
  let h = Math.imul(x * 374761393 + y * 668265263 + 0x5bd1e995, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Which look a wagon takes: a hash of where it stands (to a sixteenth of a tile), so every
// player sees the same train and a wagon keeps its look when it is searched.
export function wagonLook(s: Pick<SiteDef, 'sx' | 'sy'>): number {
  let r = hash2(Math.round(s.sx * 16), Math.round(s.sy * 16));
  for (let k = 0; k < LOOKS; k++) { if (r < LOOK_WEIGHT[k]) return k; r -= LOOK_WEIGHT[k]; }
  return 0;
}

// A stretch of line: the points it runs through (tile centres will do; rail.ts straightens
// the staircase a grid line makes and rounds its corners), in tiles. torn: stretches, as
// distances along the line from its first point, where the train came off and tore it up.
// crossings: where a dirt road crosses it, the road's width along the line. buffers: a buffer
// stop at its first point, its last, or both (the end of a siding).
export interface RailLine {
  pts: [number, number][];
  torn?: [number, number][];
  crossings?: { at: number; width: number }[];
  buffers?: { start?: boolean; end?: boolean };
}
// What lies along the line (rail.ts RAIL_KINDS by name, at x, z, heading) and the telegraph
// wires (from x, y, z to x, y, z, in world units).
export type RailProp = [string, number, number, number];
export interface RailPlan { lines: RailLine[]; props: RailProp[]; wires: number[][] }

// The telegraph pole (rail.ts railPole): how high its wires hang, and how far either side of
// it on its crossarm, in world units; its crossarm stands across its heading.
export const POLE_TOP = 3.55, POLE_ARM = 0.5;

const pick = (table: [string, number][], r: number): string => {
  let total = 0;
  for (const [, w] of table) total += w;
  r *= total;
  for (const [k, w] of table) { if (r < w) return k; r -= w; }
  return table[0][0];
};
// What the train spilled, and what lies by any line.
export const SPILL: [string, number][] = [['railCrates', 3], ['railBarrels', 2], ['railSacks', 2], ['railCable', 1], ['railScrap', 1.5]];
export const TRACKSIDE: [string, number][] = [['railSleepers', 2], ['railTrolley', 0.6], ['railCrates', 0.5], ['railBarrels', 0.6], ['railScrap', 0.6]];

// Dressing along a line, as data: telegraph poles every seven tiles or so on one side, wired
// pole to pole, a few leaning; a signal now and then on the other; piles of old sleepers and
// a trolley by the bed; and round a derailment (each torn stretch) the freight it spilled.
// seed varies it. The wiring step may put these through Wasteland's own checks instead.
export function dressLine(line: RailLine, seed = 0): { props: RailProp[]; wires: number[][] } {
  const props: RailProp[] = [], wires: number[][] = [];
  const pts = line.pts, segs: { ax: number; az: number; dx: number; dz: number; len: number; s0: number }[] = [];
  let total = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], dx = pts[i + 1][0] - ax, dz = pts[i + 1][1] - az, len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    segs.push({ ax, az, dx: dx / len, dz: dz / len, len, s0: total });
    total += len;
  }
  if (!segs.length) return { props, wires };
  const at = (s: number) => {
    const g = segs.find((q) => s <= q.s0 + q.len) ?? segs[segs.length - 1], t = Math.min(g.len, Math.max(0, s - g.s0));
    return { x: g.ax + g.dx * t, z: g.az + g.dz * t, dx: g.dx, dz: g.dz };
  };
  const side = (s: number, off: number) => { const p = at(s); return { x: p.x - p.dz * off, z: p.z + p.dx * off, a: Math.atan2(p.dz, p.dx) }; };
  const h = (k: number, j: number) => hash2(k * 7919 + seed * 131, j + seed * 31);
  const near = (s: number, r: number) => (line.crossings ?? []).some((c) => Math.abs(c.at - s) < c.width / 2 + r);
  // Poles, on the line's left, every 6.5 to 8 tiles.
  let last: number[] | null = null;
  for (let s = 2 + h(1, 0) * 3, k = 0; s < total - 1; s += 6.5 + h(k, 1) * 1.5, k++) {
    if (near(s, 1)) { last = null; continue; }
    // Clear of the wagons where the train came off.
    const off = (line.torn ?? []).some(([a, b]) => s > a - 4 && s < b + 2) ? 3.4 : 2.2;
    const p = side(s, off), lean = (h(k, 2) - 0.5) * 0.12;
    if (h(k, 3) < 0.1) { props.push(['railPoleDown', p.x, p.z, p.a + (h(k, 4) - 0.5) * 0.6]); last = null; continue; }
    props.push(['railPole', p.x, p.z, p.a]);
    const tops = [-1, 1].map((m) => [p.x - Math.sin(p.a) * POLE_ARM * m, POLE_TOP + lean, p.z + Math.cos(p.a) * POLE_ARM * m]);
    if (last) for (let m = 0; m < 2; m++) if (h(k, 5 + m) > 0.12) wires.push([...last.slice(m * 3, m * 3 + 3), ...tops[m]]);
    last = [...tops[0], ...tops[1]];
  }
  // Signals on the right, far apart; a pile of sleepers or a trolley by the bed now and then.
  for (let s = 9 + h(2, 0) * 8, k = 0; s < total - 4; s += 22 + h(k, 7) * 10, k++) if (!near(s, 2) && !(line.torn ?? []).some(([a, b]) => s > a - 4 && s < b + 4)) { const p = side(s, -1.9); props.push(['railSignal', p.x, p.z, p.a]); }
  for (let s = 4 + h(3, 0) * 5, k = 0; s < total - 1; s += 5 + h(k, 8) * 6, k++) {
    if (near(s, 1.5) || (line.torn ?? []).some(([a, b]) => s > a - 4 && s < b + 4)) continue;
    const r = h(k, 9);
    if (r > 0.55) continue;
    const p = side(s, (h(k, 10) < 0.5 ? -1 : 1) * (1.2 + h(k, 11) * 0.5));
    props.push([pick(TRACKSIDE, h(k, 12)), p.x, p.z, p.a + (h(k, 13) - 0.5) * 0.8]);
  }
  // Round each torn stretch, the freight thrown out of the wagons, both sides.
  (line.torn ?? []).forEach(([a, b], t) => {
    for (let k = 0; k < Math.round((b - a) * 0.9) + 3; k++) {
      const s = a - 1 + h(t * 50 + k, 14) * (b - a + 2), m = h(t * 50 + k, 15) < 0.5 ? -1 : 1;
      const p = side(s, m * (1.45 + h(t * 50 + k, 16) * 1.2));
      props.push([pick(SPILL, h(t * 50 + k, 17)), p.x, p.z, h(t * 50 + k, 18) * 6.28]);
    }
  });
  return { props, wires };
}

// #lab=loot&fig=30..39: the railway's line-up, north of the loot row. A derailed train of a
// shunter and five wagons on a stretch of line torn up under it (30 unsearched, 39 the same
// train searched), each wagon look on its own stretch of track, closed and searched behind it
// (31..35), the shunter on its own (36), the track's pieces (37: plain, torn, a level crossing,
// a buffer stop, a bent line at an angle) and the dressing in a row (38).
// stand: where the lab's survivors stand for scale while looking at a figure.
export interface RailLab { sites: SiteDef[]; searched: boolean[]; plan: RailPlan; center(fig: number): [number, number]; stand(fig: number): [number, number][] }

export function railLab(x0: number, y0: number): RailLab {
  const sites: SiteDef[] = [], searched: boolean[] = [], lines: RailLine[] = [], props: RailProp[] = [], wires: number[][] = [];
  const site = (kind: number, x: number, y: number, yaw: number, open: boolean) => {
    const [hl, hw] = kind === RAIL_LOCO ? LOCO_HALF : WAGON_HALF;
    sites.push({ kind, x: x - hl, y: y - hw, w: hl * 2, h: hw * 2, sx: x, sy: y, tier: 0, guard: 0, yaw });
    searched.push(open);
  };
  // A wagon of the given look near (x, y): nudged across the line until the hash gives it.
  const wagon = (look: number, x: number, y: number, yaw: number, open: boolean) => {
    for (let k = 0; k < 400; k++) {
      const dy = (k % 2 ? 1 : -1) * Math.ceil(k / 2) / 16;
      if (wagonLook({ sx: x, sy: y + dy }) === look) { site(RAIL_WAGON, x, y + dy, yaw, open); return; }
    }
    site(RAIL_WAGON, x, y, yaw, open);
  };
  // The train: the shunter at the east end nose down off the rails, five wagons strung out
  // behind it, the nearer ones knocked further off the line.
  const train = (y: number, open: boolean) => {
    const x = x0 + 4;
    lines.push({ pts: [[x - 14, y], [x + 44, y]], torn: [[30, 48]], crossings: [{ at: 52, width: 2.2 }], buffers: { start: true } });
    site(RAIL_LOCO, x + 30.2, y + 0.35, 0.16, false);
    const cars: [number, number, number, number][] = [[Look.BoxcarLean, 26.3, 0.55, -0.2], [Look.GondolaTipped, 22.6, -0.55, 0.32], [Look.Flat, 18.9, 0.25, -0.12], [Look.Boxcar, 15.4, 0.05, 0.05], [Look.Gondola, 11.9, 0, 0.0]];
    for (const [look, dx, dy, yaw] of cars) wagon(look, x + dx, y + dy, yaw, open);
    const d = dressLine(lines[lines.length - 1], open ? 2 : 1);
    props.push(...d.props); wires.push(...d.wires);
  };
  const yA = y0, yB = y0 + 8;
  train(yA, false);
  train(yB, true);
  // Each look on a short stretch of its own, closed in front of the searched one.
  const yC = y0 - 20, at: [number, number][] = [];
  for (let k = 0; k < LOOKS; k++) {
    const x = x0 + k * 5.5;
    for (const [dy, open] of [[0, false], [5, true]] as const) {
      lines.push({ pts: [[x - 2.5, yC + dy], [x + 2.5, yC + dy]] });
      wagon(k, x, yC + dy, 0, open);
    }
    at.push([x, yC + 2.5]);
  }
  // The shunter on its own, its torn stretch under it.
  const xL = x0 + LOOKS * 5.5 + 2;
  lines.push({ pts: [[xL - 3, yC], [xL + 3, yC]], torn: [[1.5, 6]] });
  site(RAIL_LOCO, xL, yC, 0, false);
  at.push([xL, yC]);
  // The track's pieces: plain, torn, a crossing, a buffer stop; a bent line at an angle.
  const yT = y0 - 32, xT = x0;
  lines.push({ pts: [[xT - 1, yT], [xT + 3, yT]] });
  lines.push({ pts: [[xT + 5, yT], [xT + 9, yT]], torn: [[0.5, 3.5]] });
  lines.push({ pts: [[xT + 11, yT], [xT + 15, yT]], crossings: [{ at: 2, width: 2.2 }] });
  lines.push({ pts: [[xT + 17, yT], [xT + 21, yT]], buffers: { end: true } });
  lines.push({ pts: [[xT - 1, yT + 5], [xT + 4, yT + 5], [xT + 5, yT + 6], [xT + 6, yT + 7], [xT + 7, yT + 8], [xT + 8, yT + 8], [xT + 13, yT + 8]] });
  lines.push({ pts: [[xT + 15, yT + 9], [xT + 22, yT + 3]] });
  at.push([xT + 10, yT + 3]);
  // The dressing in a row.
  const yD = y0 - 41, names = ['railCrates', 'railBarrels', 'railSacks', 'railCable', 'railScrap', 'railSleepers', 'railTrolley', 'railSignal', 'railPole', 'railPoleDown', 'railCrane'];
  names.forEach((n, i) => props.push([n, x0 + i * 2.4, yD, 0]));
  wires.push([x0 + 8 * 2.4, POLE_TOP, yD + POLE_ARM, x0 + 8 * 2.4 - 6, POLE_TOP - 0.1, yD + POLE_ARM], [x0 + 8 * 2.4, POLE_TOP, yD - POLE_ARM, x0 + 8 * 2.4 - 6, POLE_TOP - 0.1, yD - POLE_ARM]);
  at.push([x0 + 12, yD]);
  const figs: Record<number, [number, number]> = { 30: [x0 + 24, yA], 39: [x0 + 24, yB] };
  at.forEach((p, i) => { figs[31 + i] = p; });
  const stand = (fig: number): [number, number][] => {
    const [x, y] = figs[fig] ?? figs[30];
    if (fig === 30 || fig === 39) return [[x - 9, y + 1.6], [x - 2, y + 1.8], [x + 3.5, y - 1.7], [x + 9.5, y + 1.9]];
    if (fig >= 31 && fig <= 35) return [[x - 2.4, y - 1.3], [x + 2.3, y + 3.9]];
    if (fig === 36) return [[x - 2.6, y + 1.3], [x + 1, y + 1.6]];
    if (fig === 37) return [[x - 9, y - 1.6], [x + 3, y - 2.2]];
    return [[x - 13.5, y + 1.2], [x + 9.5, y + 1.2]];
  };
  return { sites, searched, plan: { lines, props, wires }, center: (fig) => figs[fig] ?? figs[30], stand };
}
