// The places out on the map by name, for the demo's and the lab's &site=, and #lab=places: one
// of each place the demo lays (the expanse's, and the older searched sites), cut out of the
// demo's map with the ground under it and laid side by side on plain grass.
import { type RailLine, type SiteDef, SiteKind, siteX, siteY, Tile, walled } from '../protocol';

// Every site kind's short name, by kind (protocol.ts SiteKind). 'engine' is the plane's engine
// (SiteKind.Tank); the battle tank is 'battletank', or 'tank'.
export const SITE_NAMES = ['house', 'car', 'crate', 'outpost', 'pickup', 'police', 'ambulance', 'bus', 'army', 'station', 'pump', 'fire',
  'armored', 'camper', 'moto', 'plane', 'engine', 'church', 'shrine', 'checkpoint', 'cemetery', 'camp', 'apc', 'battletank', 'heli',
  'windmill', 'base', 'wagon', 'loco', 'bunker', 'mast', 'barn', 'silo', 'tractor', 'cabin', 'lookout', 'digger', 'pylon', 'substation',
  'boathouse', 'survivorcamp', 'watertower', 'pumphut',
  'scrapyard', 'crane', 'carstack', 'yardoffice', 'fairground', 'ferriswheel', 'carousel', 'booth', 'fairgen', 'sawmill', 'millshed',
  'toolshed', 'logpile'];
const ALIAS: Record<string, number> = {
  tank: SiteKind.BattleTank, quarry: SiteKind.Digger, excavator: SiteKind.Digger, train: SiteKind.Loco, locomotive: SiteKind.Loco,
  rail: SiteKind.Loco, railway: SiteKind.Loco, radio: SiteKind.Mast, farm: SiteKind.Barn, armoury: SiteKind.Base, armory: SiteKind.Base,
  helicopter: SiteKind.Heli, power: SiteKind.Substation, truck: SiteKind.Army,
  jetty: SiteKind.Boathouse, survivors: SiteKind.SurvivorCamp, laststand: SiteKind.SurvivorCamp, tower: SiteKind.WaterTower, water: SiteKind.WaterTower,
  pump_hut: SiteKind.PumpHut, quarantine: SiteKind.Camp,
  junkyard: SiteKind.Scrapyard, scrap: SiteKind.Scrapyard, fair: SiteKind.Fairground, midway: SiteKind.Fairground, wheel: SiteKind.FerrisWheel,
  generator: SiteKind.FairGen, mill: SiteKind.Sawmill, logs: SiteKind.LogPile,
};

// The kind a &site= names: a kind number or a name; -1 for none.
export function siteKind(spec: string): number {
  const s = spec.trim().toLowerCase();
  if (/^\d+$/.test(s)) return Number(s) < SITE_NAMES.length ? Number(s) : -1;
  return ALIAS[s] ?? SITE_NAMES.indexOf(s);
}

// How far a place reaches from its middle, tiles, for the view's default distance and where a
// scale figure stands; 1.5 for anything not listed (a wreck).
const REACH: Partial<Record<number, number>> = {
  [SiteKind.Base]: 16, [SiteKind.Plane]: 13, [SiteKind.Church]: 9, [SiteKind.Checkpoint]: 12, [SiteKind.Cemetery]: 10, [SiteKind.Camp]: 12,
  [SiteKind.Loco]: 3, [SiteKind.Substation]: 4, [SiteKind.Digger]: 9, [SiteKind.Mast]: 3, [SiteKind.Bunker]: 2.5, [SiteKind.Barn]: 3,
  [SiteKind.Cabin]: 3, [SiteKind.Lookout]: 2, [SiteKind.Windmill]: 2.5, [SiteKind.Heli]: 3, [SiteKind.Silo]: 1.5, [SiteKind.Pylon]: 2.5,
  [SiteKind.House]: 4, [SiteKind.Station]: 4, [SiteKind.Shrine]: 6,
  [SiteKind.Boathouse]: 4, [SiteKind.SurvivorCamp]: 6, [SiteKind.WaterTower]: 3, [SiteKind.PumpHut]: 1.5,
  [SiteKind.Scrapyard]: 10, [SiteKind.Fairground]: 10, [SiteKind.Sawmill]: 11, [SiteKind.Crane]: 5, [SiteKind.FerrisWheel]: 4,
  [SiteKind.Carousel]: 3, [SiteKind.MillShed]: 3, [SiteKind.LogPile]: 3, [SiteKind.YardOffice]: 2.5, [SiteKind.CarStack]: 2.5, [SiteKind.Booth]: 2,
};
const reach = (k: number) => REACH[k] ?? 1.5;

// A place's middle: a walled place's box (the base, the church), else where its prop stands.
export function placeCenter(s: SiteDef): [number, number] {
  if (walled(s.kind) && s.w > 1 && s.kind !== SiteKind.House && s.kind !== SiteKind.Station) return [s.x + s.w / 2, s.y + s.h / 2];
  if (s.kind === SiteKind.Plane) return [s.sx, s.sy];
  return [siteX(s), siteY(s)];
}

// Where the view looks for &site=spec: the first site of that kind, and how far back to stand
// (about the place's size, never under 9). Null if there is none.
export function siteView(sites: SiteDef[], spec: string): { x: number; y: number; dist: number; kind: number } | null {
  const kind = siteKind(spec), s = sites.find((o) => o.kind === kind);
  if (!s) return null;
  const [x, y] = placeCenter(s);
  return { x, y, dist: Math.max(9, reach(kind) * 2.6), kind };
}

// Where a survivor stands beside a place for scale: in front of it (towards the camera, +y) and
// a little to its left.
export function standBy(s: SiteDef): [number, number] {
  const [x, y] = placeCenter(s), r = reach(s.kind);
  return s.kind === SiteKind.Base ? [x - 2, y + 4] : [x - Math.min(1.2, r * 0.4), y + r + 0.6];
}

// The places of #lab=places, in the order they are laid: each the kind it is found by (its
// &site= name) and how much ground round it comes too, tiles; keep: its trees, rocks and water
// come too (the base's walls, the quarry's boulders, the cabin's wood), else they turn to grass.
interface Cut { kind: number; r?: number; box?: (s: SiteDef) => [number, number, number, number]; keep?: boolean }
const CUTS: Cut[] = [
  { kind: SiteKind.Base, box: (s) => [s.x - 3, s.y - 3, s.x + s.w + 2, s.y + s.h + 2], keep: true },
  // The water tower before the farm and the power line: their boxes are big, and would take its
  // pump hut, which stands near the edge of the tower's, into their own cut.
  { kind: SiteKind.WaterTower, r: 6 },
  { kind: SiteKind.Plane, box: (s) => [s.x, s.y, s.x + s.w - 1, s.y + s.h - 1] },
  { kind: SiteKind.Substation, box: (s) => [s.x - 34, s.y - 6, s.x + 34, s.y + 16] },
  { kind: SiteKind.Loco, box: (s) => [s.x - 25, s.y - 5, s.x + 6, s.y + 5] },
  { kind: SiteKind.Digger, r: 13, keep: true },
  { kind: SiteKind.Cabin, r: 12, keep: true },
  { kind: SiteKind.Barn, r: 13, keep: true },
  { kind: SiteKind.Mast, r: 11 },
  { kind: SiteKind.Church, box: (s) => [s.x - 3, s.y - 3, s.x + s.w + 2, s.y + s.h + 5], keep: true },
  { kind: SiteKind.Lookout, r: 6, keep: true },
  // The deck's small places: the boathouse with its lake shore and water, the survivors' camp
  // with its ring (the water tower with its pump hut is cut above).
  { kind: SiteKind.Boathouse, r: 7, keep: true },
  { kind: SiteKind.SurvivorCamp, r: 8 },
  // The deck's later big places: each yard with its parts (the sawmill with its logs' lane).
  { kind: SiteKind.Scrapyard, r: 10 },
  { kind: SiteKind.Fairground, r: 10 },
  { kind: SiteKind.Sawmill, r: 12 },
  ...[SiteKind.APC, SiteKind.BattleTank, SiteKind.Heli, SiteKind.Windmill].map((kind) => ({ kind, r: 4 })),
  ...[SiteKind.Car, SiteKind.Pickup, SiteKind.Police, SiteKind.Ambulance, SiteKind.Bus, SiteKind.Army, SiteKind.Fire, SiteKind.Armored,
    SiteKind.Camper, SiteKind.Moto].map((kind) => ({ kind, r: 3 })),
];

// #lab=places's map: each place of CUTS cut out of the demo's (its tiles, its sites, the stretch
// of railway in it) and laid in rows on plain grass, clear of the base in the middle (keep: the
// box whose tiles stay as they were). Returns the new tiles, sites and lines, and the main site
// of each place laid.
export function placesMap(tiles: Uint8Array, sites: SiteDef[], lines: RailLine[], W: number, H: number, core: [number, number, number, number]):
  { tiles: Uint8Array; sites: SiteDef[]; lines: RailLine[] } {
  const out = new Uint8Array(W * H).fill(Tile.Grass);
  const [kx0, ky0, kx1, ky1] = core;
  for (let y = ky0; y <= ky1; y++) for (let x = kx0; x <= kx1; x++) out[y * W + x] = tiles[y * W + x];
  const taken = new Set<number>(), outSites: SiteDef[] = [], outLines: RailLine[] = [];
  const rects: { box: [number, number, number, number]; keep: boolean }[] = [];
  const inside = (b: number[], x: number, y: number) => x >= b[0] && x <= b[2] + 1 && y >= b[1] && y <= b[3] + 1;
  for (const c of CUTS) {
    const s = sites.find((o, i) => o.kind === c.kind && !taken.has(i) && !rects.some((r) => inside(r.box, ...placeCenter(o))));
    if (!s) continue;
    const [cx, cy] = placeCenter(s);
    const box = c.box ? c.box(s) : [Math.floor(cx) - c.r!, Math.floor(cy) - c.r!, Math.floor(cx) + c.r!, Math.floor(cy) + c.r!] as [number, number, number, number];
    box[0] = Math.max(1, box[0]); box[1] = Math.max(1, box[1]); box[2] = Math.min(W - 2, box[2]); box[3] = Math.min(H - 2, box[3]);
    rects.push({ box, keep: !!c.keep });
    sites.forEach((o, i) => { if (!taken.has(i) && inside(box, ...placeCenter(o))) taken.add(i); });
  }
  // Rows from the north-west, eight tiles apart, past the base in the middle, and well in from
  // the map's edges (the view hazes over near them).
  const M = 40;
  let px = M, py = M, rowH = 0;
  const gap = 8, avoid = [kx0 - gap, ky0 - gap, kx1 + gap, ky1 + gap];
  const moved = new Map<number, [number, number]>();
  for (const { box, keep } of rects) {
    const w = box[2] - box[0] + 1, h = box[3] - box[1] + 1;
    for (;;) {
      if (px + w > W - M) { px = M; py += rowH + gap; rowH = 0; }
      if (px <= avoid[2] && px + w >= avoid[0] && py <= avoid[3] && py + h >= avoid[1]) { px = avoid[2] + 1; continue; }
      break;
    }
    if (py + h > H - M) break; // no room left: the rest are left out
    const dx = px - box[0], dy = py - box[1];
    for (let y = box[1]; y <= box[3]; y++) for (let x = box[0]; x <= box[2]; x++) {
      const t = tiles[y * W + x];
      out[(y + dy) * W + x + dx] = keep || t < Tile.Water ? t : Tile.Grass;
    }
    sites.forEach((o, i) => { if (!moved.has(i) && inside(box, ...placeCenter(o))) moved.set(i, [dx, dy]); });
    for (const l of lines) {
      const at: number[] = [];
      l.pts.forEach(([x, y], i) => { if (inside(box, x, y)) at.push(i); });
      if (at.length < 2) continue;
      let s0 = 0, len = 0;
      for (let i = 1; i <= at[at.length - 1]; i++) {
        const d = Math.hypot(l.pts[i][0] - l.pts[i - 1][0], l.pts[i][1] - l.pts[i - 1][1]);
        if (i <= at[0]) s0 += d; else len += d;
      }
      const clip = ([a, b]: [number, number]): [number, number] | null => (b - s0 <= 0 || a - s0 >= len ? null : [Math.max(0, a - s0), Math.min(len, b - s0)]);
      outLines.push({
        pts: l.pts.slice(at[0], at[at.length - 1] + 1).map(([x, y]) => [x + dx, y + dy]),
        torn: (l.torn ?? []).map(clip).filter((v): v is [number, number] => !!v),
        crossings: (l.crossings ?? []).filter((c) => c.at > s0 && c.at < s0 + len).map((c) => ({ ...c, at: c.at - s0 })),
      });
    }
    px += w + gap; rowH = Math.max(rowH, h);
  }
  sites.forEach((o, i) => {
    const d = moved.get(i);
    if (d) outSites.push({ ...o, x: o.x + d[0], y: o.y + d[1], sx: o.sx + d[0], sy: o.sy + d[1] });
  });
  return { tiles: out, sites: outSites, lines: outLines };
}

// The main site of each place #lab=places laid, in CUTS order.
export function placeSites(sites: SiteDef[]): SiteDef[] {
  // As placesMap finds them: not one that came along inside a place found before it (the base's
  // APC and tank, the farm's windmill).
  const out: SiteDef[] = [], boxes: number[][] = [];
  for (const c of CUTS) {
    const s = sites.find((o) => o.kind === c.kind && !boxes.some((b) => { const [x, y] = placeCenter(o); return x >= b[0] && x <= b[2] + 1 && y >= b[1] && y <= b[3] + 1; }));
    if (!s) continue;
    const [cx, cy] = placeCenter(s);
    boxes.push(c.box ? c.box(s) : [Math.floor(cx) - c.r!, Math.floor(cy) - c.r!, Math.floor(cx) + c.r!, Math.floor(cy) + c.r!]);
    out.push(s);
  }
  return out;
}
