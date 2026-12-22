// Debug hooks for the art tools, in the demo bundle only (demo.js comes with #demo and #lab):
// window.tdDebug, read by tools/shot.py --tris, --feet and --eval.
//
//   tdDebug.tris(filter?)   triangles of one model each, by name: the props the sites show
//                           (site:<name>, site:<name>:open), the military base's pieces
//                           (base:<piece>, measured from their builders, since the yard draws
//                           them merged; base:yard is the whole yard as drawn), the creeps'
//                           models (creep:<name>:near|far), each survivor as drawn
//                           (hero:<player>, gun in hand), each building (struct:<name>) and
//                           a Huey as drawn, its lamp and rotor too (huey);
//                           frame: the whole frame, F3's tris. filter keeps names containing it.
//   tdDebug.meshes(filter?) the meshes each survivor draws now (hero:<player>, gun in hand):
//                           each a draw call and, casting shadows, one more in the shadow pass
//                           ({ drawn, shadows }).
//   tdDebug.step(k?)        with #lab&fps or &freeze, the clock k frames on, each drawn;
//                           resolves when the last is on the screen (tools/shot.py --step).
//   tdDebug.feet(fig?, s?)  each foot's lowest point above the ground (y 0) over a gait cycle
//                           for a lab figure ('h0', 'k3'; the #lab view's by default): a
//                           survivor sampled from its drawn legs every frame for s seconds
//                           (default 2), a creep posed on the CPU over one cycle from the same
//                           joint tables its shader poses it with.
//   tdDebug.rig(id?)        a survivor's drawn legs now (the first in the scene by default):
//                           each hip, knee and ankle (world m), the knee's angle (deg, 180
//                           straight), the boot's pitch (deg, toe up +) and lowest point, the
//                           pelvis, the chest's and head's place and the trunk's lean (deg).
//   tdDebug.rigs(k, n, id?) n readouts of rig(), the clock k frames on before each (&fps).
import { PROP_SLOTS, propKind } from './protocol';
import {
  ammoStack, armouryProp, armouryWall, barrierArm, fallenFloodlight, fenceTile, fenceTorn, flagPole, fuelDrums, generatorSet, guardHut,
  hangarProp, helipadMarks, sandbagTile, tyreStack, watchtowerProp, windsock, E, W,
} from './scene/base';
import type { CreepRig } from './scene/creepModels';
import { BASE_PLAN } from './scene/places';
import { WAGON_LOOKS } from './scene/rail';
import { J } from './scene/rig';
import { merge, type Part } from './scene/util';
import { SITE_NAMES } from './demo/places';

// What of three.js the hooks touch, by shape: the page's objects come from app.js's copy of
// three, so instanceof would not know them.
interface Attr { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number }
interface Geo { index: { count: number } | null; getAttribute(n: string): Attr | undefined }
interface Obj {
  name: string; visible: boolean; userData: Record<string, unknown>; children: Obj[];
  parent?: Obj | null; isMesh?: boolean; isInstancedMesh?: boolean; castShadow?: boolean; geometry?: Geo; matrixWorld: { elements: number[] };
  updateWorldMatrix(parents: boolean, children: boolean): void;
}
interface Td {
  world: { scene: Obj; renderer: { info: { render: { triangles: number } } } };
  game: { welcome: { creeps: { name: string }[]; structs: { name: string }[] } | null };
}
const td = (): Td => (window as unknown as { td: Td }).td;

const geoTris = (g: Geo) => Math.round((g.index ? g.index.count : g.getAttribute('position')!.count) / 3);
const partsTris = (p: Part[]) => geoTris(merge(p) as unknown as Geo);
function visibleTris(o: Obj): number {
  if (!o.visible) return 0;
  let n = o.isMesh && o.geometry ? geoTris(o.geometry) : 0;
  for (const c of o.children) n += visibleTris(c);
  return n;
}
function walk(o: Obj, f: (o: Obj) => boolean | void): void {
  if (f(o) === false) return;
  for (const c of o.children) walk(c, f);
}

// The name of prop p (loot.ts PROPS): the first site kind showing it; past the table, a
// wagon's other looks.
function propName(p: number): string {
  for (let k = 0; k < SITE_NAMES.length; k++) if (propKind(k) === p) return SITE_NAMES[k];
  const n = p - PROP_SLOTS + 1;
  return n < WAGON_LOOKS.length ? `wagon:look${n}` : `carstack:look${n - WAGON_LOOKS.length + 1}`;
}

// The base's pieces, from their builders: the yard (places.ts baseYard) and the terrain's walls
// draw them merged. base:armoury is the building as the plan lays it: a wall tile on each of its
// 'a' cells and the insides.
function baseTris(): Record<string, number> {
  const cells = (c: string) => BASE_PLAN.reduce((n, row) => n + [...row].filter((ch) => ch === c).length, 0);
  const wall = partsTris(armouryWall());
  return {
    'base:armoury': cells('a') * wall + partsTris(armouryProp(false)), 'base:armoury:insides': partsTris(armouryProp(false)),
    'base:armoury:insides:open': partsTris(armouryProp(true)), 'base:armoury:wall-tile': wall,
    'base:hangar': partsTris(hangarProp()), 'base:watchtower': partsTris(watchtowerProp()), 'base:guardhut': partsTris(guardHut()),
    'base:barrier': partsTris(barrierArm()), 'base:helipad': partsTris(helipadMarks()), 'base:windsock': partsTris(windsock()),
    'base:flag': partsTris(flagPole()), 'base:ammo': partsTris(ammoStack()), 'base:fueldrums': partsTris(fuelDrums()),
    'base:generator': partsTris(generatorSet()), 'base:floodlight': partsTris(fallenFloodlight()), 'base:tyres': partsTris(tyreStack()),
    'base:fence-tile': partsTris(fenceTile(E | W)), 'base:fence-torn': partsTris(fenceTorn()), 'base:sandbag-tile': partsTris(sandbagTile(E | W)),
  };
}

function tris(filter = ''): Record<string, number> {
  const { world, game } = td(), wd = game.welcome, out: Record<string, number> = {};
  const put = (k: string, n: number) => { out[k] = Math.max(out[k] ?? 0, n); };
  walk(world.scene, (o) => {
    const u = o.userData;
    if (o.name === 'loot' && o.geometry) put(`site:${propName(u.prop as number)}${u.open ? ':open' : ''}`, geoTris(o.geometry));
    else if (o.name === 'creep' && o.geometry && u.lod !== 'heat') put(`creep:${wd?.creeps[u.kind as number]?.name ?? u.kind}:${u.lod}`, geoTris(o.geometry));
    else if (o.name === 'baseYard' && o.geometry) put('base:yard', geoTris(o.geometry));
    else if (o.name === 'fair' && o.geometry) put(`fair:${u.key}`, geoTris(o.geometry));
    else if (o.name === 'hero') { put(`hero:${u.id}`, visibleTris(o)); return false; }
    else if (o.name === 'heli') { put('huey', visibleTris(o)); return false; }
    else if (o.name === 'struct') { put(`struct:${wd?.structs[u.kind as number]?.name ?? u.kind}`, visibleTris(o)); return false; }
    return undefined;
  });
  Object.assign(out, baseTris());
  out.frame = world.renderer.info.render.triangles;
  const f = filter.toLowerCase();
  return Object.fromEntries(Object.entries(out).filter(([k]) => k.toLowerCase().includes(f)).sort(([a], [b]) => a.localeCompare(b)));
}

// Each survivor's meshes drawn now (shown, with a parent chain shown), and how many of them
// cast shadows.
function meshes(filter = ''): Record<string, { drawn: number; shadows: number }> {
  const out: Record<string, { drawn: number; shadows: number }> = {};
  walk(td().world.scene, (o) => {
    if (o.name !== 'hero') return undefined;
    const n = { drawn: 0, shadows: 0 };
    walk(o, (c) => { if (!c.visible) return false; if (c.isMesh) { n.drawn++; if (c.castShadow) n.shadows++; } return undefined; });
    out[`hero:${o.userData.id}`] = n;
    return false;
  });
  const f = filter.toLowerCase();
  return Object.fromEntries(Object.entries(out).filter(([k]) => k.includes(f)).sort(([a], [b]) => a.localeCompare(b)));
}
// A survivor's legs and trunk as drawn: world places from the scene graph's matrices.
type Pt = [number, number, number];
interface RigRead { t: number; root: Pt; pelvis: Pt; chest: Pt; head: Pt; lean: number; legs: { hip: Pt; knee: Pt; ankle: Pt; kneeDeg: number; pitch: number; low: number; gv: number[][] }[] }
function rig(id?: number): RigRead {
  let hero: Obj | null = null;
  walk(td().world.scene, (o) => { if (o.name === 'hero' && (id === undefined || o.userData.id === id) && !hero) hero = o; });
  if (!hero) throw new Error('no survivor in the scene');
  const h = hero as Obj;
  h.updateWorldMatrix(true, true);
  const at = (o: Obj): Pt => { const e = o.matrixWorld.elements; return [r3(e[12]), r3(e[13]), r3(e[14])]; };
  const find = (n: string) => { let r: Obj | null = null; walk(h, (o) => { if (o.name === n) r = o; }); return r as Obj | null; };
  const legs = ['legL', 'legR'].map((n) => {
    const up = find(n)!, kn = up.children.find((c) => c.children.some((d) => /^foot/.test(d.name)))!, ft = kn.children.find((d) => /^foot/.test(d.name))!;
    const H = at(up), Kp = at(kn), A = at(ft), e = ft.matrixWorld.elements;
    const a = [H[0] - Kp[0], H[1] - Kp[1], H[2] - Kp[2]], b = [A[0] - Kp[0], A[1] - Kp[1], A[2] - Kp[2]];
    const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2], la = Math.hypot(a[0], a[1], a[2]), lb = Math.hypot(b[0], b[1], b[2]);
    const kneeDeg = Math.acos(Math.max(-1, Math.min(1, dot / (la * lb)))) * 180 / Math.PI;
    const pitch = Math.atan2(e[1], Math.hypot(e[0], e[2])) * 180 / Math.PI;
    // The boot's points within 15 mm of the ground (an id each, world x, z): a planted one that moves slides.
    const gv: number[][] = [];
    let m = 0;
    walk(ft, (c) => {
      if (!c.isMesh || !c.geometry || !c.visible) return;
      const e2 = c.matrixWorld.elements, p = c.geometry.getAttribute('position')!;
      for (let i = 0; i < p.count; i += 1) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), wy = e2[1] * x + e2[5] * y + e2[9] * z + e2[13];
        if (wy < 0.015) gv.push([m * 100000 + i, r3(e2[0] * x + e2[4] * y + e2[8] * z + e2[12]), r3(e2[2] * x + e2[6] * y + e2[10] * z + e2[14]), r3(wy)]);
      }
      m++;
    });
    return { hip: H, knee: Kp, ankle: A, kneeDeg: r3(kneeDeg), pitch: r3(pitch), low: r3(lowest(ft)), gv };
  });
  const torso = find('chest')!.parent!;
  const te = torso.matrixWorld.elements, tl = Math.hypot(te[4], te[5], te[6]);
  const headO = find('head');
  const hips = find('legL')!.parent!;
  return { t: performance.now(), root: at(h), pelvis: at(hips), chest: at(find('chest')!), head: headO ? at(headO) : [0, 0, 0], lean: r3(Math.acos(te[5] / tl) * 180 / Math.PI), legs };
}
async function rigs(k = 1, n = 12, id?: number): Promise<RigRead[]> {
  const out: RigRead[] = [];
  for (let i = 0; i < n; i++) { await step(k); out.push(rig(id)); }
  return out;
}
function step(k = 1): Promise<void> {
  const c = (window as unknown as { tdClock?: { step(k: number): Promise<void> } }).tdClock;
  return c ? c.step(k) : Promise.reject(new Error('no fixed clock: add &fps=N or &freeze=T to the hash'));
}

// The lab figure the page looks at: #lab=hN or #lab=kN.
function labFig(): string {
  const m = /(?:^|[#&])lab=([hk]\d+)/.exec(location.hash);
  return m ? m[1] : 'h0';
}

// The lowest world y of the meshes under o.
function lowest(o: Obj): number {
  let low = Infinity;
  walk(o, (c) => {
    if (!c.visible) return false;
    if (!c.isMesh || !c.geometry) return undefined;
    c.updateWorldMatrix(true, false);
    const e = c.matrixWorld.elements, p = c.geometry.getAttribute('position')!;
    for (let i = 0; i < p.count; i++) low = Math.min(low, e[1] * p.getX(i) + e[5] * p.getY(i) + e[9] * p.getZ(i) + e[13]);
    return undefined;
  });
  return low;
}

type Feet = { fig: string; left: { min: number; max: number }; right: { min: number; max: number }; samples: number; series: { left: number[]; right: number[] }; rest?: { left: number; right: number }; text: string };
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const verdict = (v: number) => (v < -0.01 ? 'sinks' : v > 0.03 ? 'never touches' : 'on the ground');
function report(fig: string, left: number[], right: number[], rest?: { left: number; right: number }): Feet {
  const span = (a: number[]) => ({ min: r3(Math.min(...a)), max: r3(Math.max(...a)) });
  const L = span(left), R = span(right);
  let text = `${fig}: left foot min ${L.min.toFixed(3)} m (${verdict(L.min)}), max ${L.max.toFixed(3)}; right foot min ${R.min.toFixed(3)} m (${verdict(R.min)}), max ${R.max.toFixed(3)}`;
  if (rest) text += `; at rest left ${rest.left.toFixed(3)} right ${rest.right.toFixed(3)}`;
  return { fig, left: L, right: R, samples: left.length, series: { left: left.map(r3), right: right.map(r3) }, rest, text };
}

// A survivor's feet, sampled as drawn every frame for secs seconds.
async function heroFeet(fig: string, id: number, secs: number): Promise<Feet> {
  let hero: Obj | null = null;
  walk(td().world.scene, (o) => { if (o.name === 'hero' && o.userData.id === id) hero = o; });
  if (!hero) throw new Error(`no survivor ${id} in the scene`);
  const leg = (n: string) => { let l: Obj | null = null; walk(hero!, (o) => { if (o.name === n) l = o; }); return l!; };
  const legL = leg('legL'), legR = leg('legR'), left: number[] = [], right: number[] = [];
  const end = performance.now() + secs * 1000;
  do {
    await new Promise((ok) => requestAnimationFrame(ok));
    // A frame with the leg hidden (a pose that drops the figure) is left out.
    const l = lowest(legL), r = lowest(legR);
    if (Number.isFinite(l) && Number.isFinite(r)) { left.push(l); right.push(r); }
  } while (performance.now() < end);
  if (!left.length) throw new Error(`survivor ${id}'s legs were hidden the whole time`);
  return report(fig, left, right);
}

// A creep's feet over one gait cycle, posed on the CPU from its kind's joint tables as the
// shader in creeps.ts poses it walking (nothing wound up, struck, burning or dying), at time t
// and seed 0.5 for the idle sway and the loll.
function creepFeet(fig: string, kind: number, steps = 48): Feet {
  let mesh: Obj | null = null;
  walk(td().world.scene, (o) => { if (o.name === 'creep' && o.userData.kind === kind && o.userData.lod === 'near') mesh = o; });
  if (!mesh) throw new Error(`no creep kind ${kind} in the scene`);
  const m = mesh as Obj, r = m.userData.rig as CreepRig, scale = m.userData.scale as number;
  const pos = m.geometry!.getAttribute('position')!, rj = m.geometry!.getAttribute('rj')!;
  const t = 0, seed = 0.5;
  const side = (i: number) => { const j = rj.getX(i); return j === J.THIGH_L || j === J.SHIN_L ? 0 : j === J.THIGH_R || j === J.SHIN_R ? 1 : -1; };
  const pose = (phase: number, move: number): [number, number] => {
    const low = [Infinity, Infinity];
    for (let i = 0; i < pos.count; i++) {
      const sd = side(i);
      if (sd < 0) continue;
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      for (const id of [rj.getX(i), rj.getY(i), rj.getZ(i)]) {
        if (id < 0) continue;
        const d = r.joints[id], P0 = d?.walk ?? [0, 0, 0, 0], P1 = d?.flex ?? [0, 0, 0, 0], P6 = d?.tilt ?? [0, 0, 0, 0], piv = d?.p ?? [0, 0, 0];
        const ph = phase + P0[1], s = Math.sin(ph), idle = Math.sin(t * 1.7 + seed * 6.28 + id) * P1[3];
        const az = P0[3] + P0[0] * s * move + P1[0] * Math.max(Math.sin(ph + P1[1]), 0) * move + idle;
        const loll = t * 1.1 + seed * 9.1 + id * 2.3;
        const ax = P0[2] * s * move + P6[0] + P6[2] * Math.sin(loll), ay = P1[2] * s * move + P6[1] + P6[3] * Math.cos(loll * 0.8);
        // creeps.ts rot: about z (az), then x (ax), then y (ay).
        const vx = x - piv[0], vy = y - piv[1], vz = z - piv[2];
        const cz = Math.cos(az), sz = Math.sin(az), cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay);
        const x1 = vx * cz - vy * sz, y1 = vx * sz + vy * cz, y2 = y1 * cx - vz * sx, z2 = y1 * sx + vz * cx;
        x = x1 * cy + z2 * sy + piv[0]; y = y2 + piv[1]; z = -x1 * sy + z2 * cy + piv[2];
      }
      const bob = (1 - Math.abs(Math.sin(phase))) * move * r.bob;
      low[sd] = Math.min(low[sd], (y + bob) * scale);
    }
    return low as [number, number];
  };
  const left: number[] = [], right: number[] = [];
  for (let k = 0; k < steps; k++) { const [l, rr] = pose((k / steps) * Math.PI * 2, 1); left.push(l); right.push(rr); }
  const [rl, rr] = pose(0, 0);
  return report(fig, left, right, { left: r3(rl), right: r3(rr) });
}

async function feet(fig = '', secs = 2): Promise<Feet> {
  const f = fig || labFig();
  if (/^k\d+$/.test(f)) return creepFeet(f, Number(f.slice(1)));
  if (/^h\d+$/.test(f)) return heroFeet(f, Number(f.slice(1)), secs);
  throw new Error(`feet: '${f}' is not a lab figure (hN or kN)`);
}

export function installDebug(): void {
  (window as unknown as { tdDebug: unknown }).tdDebug = { tris, feet, meshes, step, rig, rigs };
}
