// The ten survivor archetypes standing with the rifle, idle and aiming: how the body stacks up
// and what it costs. Run by `npm run check`, which holds the worst stack to the baseline
// (baseline.mts) and prints one line.
//
// Measured in the survivor's own space (x forward, z to its left), in world centimetres, as the
// mean over the last second of 2.5 s:
// - chest: the chest joint's offset from the pelvis's, along the ground;
// - pelvis: the pelvis's offset from the midpoint of the two ankles, along the ground;
// - yaw: the chest's heading against the pelvis's, degrees.
//
//   node test/figures.mts           the check
//   node test/figures.mts --table   each archetype's stack, idle and aiming
//   node test/figures.mts --tris    triangles of each archetype without a weapon (the hand
//                                   shapes shown, the goggles off) and of each weapon model
import { B, P, THREE, heroOf, play, stage, type HeroRec } from './benchrun.mts';
import { CM, m, ratchet } from './baseline.mts';
import { load } from './bundle.mts';

const L = await load<typeof import('../src/scene/look.ts')>('scene/look.ts');
const N_ARCH = 10, SECS = 2.5, AVG = 1;
type Scene = import('../src/scene/hero/bench/index.ts').NamedScene;
const lookOf = (a: number) => (B.BENCH_LOOK & ~15) | a;

const IV = new THREE.Matrix4(), M4 = new THREE.Matrix4(), V = new THREE.Vector3(), Qd = new THREE.Quaternion(), Sd = new THREE.Vector3();
// Where o is in the survivor's space (metres), and which way its x points (radians, about y).
function at(h: HeroRec, o: InstanceType<typeof THREE.Object3D>): { p: InstanceType<typeof THREE.Vector3>; yaw: number } {
  M4.multiplyMatrices(IV, o.matrixWorld).decompose(V, Qd, Sd);
  const p = V.clone().multiplyScalar(h.group.scale.x), f = new THREE.Vector3(1, 0, 0).applyQuaternion(Qd);
  return { p, yaw: Math.atan2(-f.z, f.x) };
}
// The pelvis: between the hip joints (the hips' own origin is the ground under them, blind to a
// pelvis rolled out from under the chest).
const mid = new THREE.Vector3(), hipB = new THREE.Vector3();
function pelvisAt(h: HeroRec): ReturnType<typeof at> {
  const o = at(h, h.hips);
  h.legL.hip.getWorldPosition(mid).add(h.legR.hip.getWorldPosition(hipB)).multiplyScalar(0.5).applyMatrix4(IV);
  return { p: mid.clone().multiplyScalar(h.group.scale.x), yaw: o.yaw };
}
interface Stack { chest: [number, number]; pelvis: [number, number]; yaw: number }
function stack(a: number, aim: boolean): Stack {
  const sc: Scene = { name: `figure-${a}-${aim ? 'aim' : 'idle'}`, pkg: 'figures', kit: { weapon: P.RIFLE, look: lookOf(a) }, secs: SECS, tags: ['report'],
    set: (p) => { if (aim) p.flags |= P.PF_FIRING; } };
  const s = stage(1), sum: Stack = { chest: [0, 0], pelvis: [0, 0], yaw: 0 };
  let n = 0;
  play(s, sc, 60, (t) => {
    if (t < SECS - AVG) return;
    const h = heroOf(s);
    h.group.updateWorldMatrix(true, true);
    IV.copy(h.group.matrixWorld).invert();
    const pel = pelvisAt(h), ch = at(h, h.torso.getObjectByName('chest') ?? h.torso), fl = at(h, h.legL.foot).p, fr = at(h, h.legR.foot).p;
    sum.chest[0] += ch.p.x - pel.p.x; sum.chest[1] += ch.p.z - pel.p.z;
    sum.pelvis[0] += pel.p.x - (fl.x + fr.x) / 2; sum.pelvis[1] += pel.p.z - (fl.z + fr.z) / 2;
    sum.yaw += Math.atan2(Math.sin(ch.yaw - pel.yaw), Math.cos(ch.yaw - pel.yaw));
    n++;
  });
  return { chest: [sum.chest[0] / n * 100, sum.chest[1] / n * 100], pelvis: [sum.pelvis[0] / n * 100, sum.pelvis[1] / n * 100], yaw: sum.yaw / n * 180 / Math.PI };
}

const table = process.argv.includes('--table');
let worstChest = 0, worstPelvis = 0, worstYaw = 0;
const rows: string[] = [];
const f1 = (v: number) => v.toFixed(1).padStart(7);
for (let a = 0; a < N_ARCH; a++) for (const aim of [false, true]) {
  const s = stack(a, aim), c = Math.hypot(...s.chest), p = Math.hypot(...s.pelvis);
  worstChest = Math.max(worstChest, c); worstPelvis = Math.max(worstPelvis, p); worstYaw = Math.max(worstYaw, Math.abs(s.yaw));
  rows.push(`  ${L.archetypeName(lookOf(a)).replace(/^an? /, '').padEnd(14)}${(aim ? 'aim' : 'idle').padEnd(6)}${f1(s.chest[0])}${f1(s.chest[1])}${f1(c)}   ${f1(s.pelvis[0])}${f1(s.pelvis[1])}${f1(p)}   ${f1(s.yaw)}`);
}
if (table) {
  console.log('figures: chest over pelvis and pelvis over the ankles (cm, x forward, z left), chest yaw on the pelvis (degrees):');
  console.log(`  ${'archetype'.padEnd(14)}${'pose'.padEnd(6)}${'fwd'.padStart(7)}${'left'.padStart(7)}${'chest'.padStart(7)}   ${'fwd'.padStart(7)}${'left'.padStart(7)}${'pelvis'.padStart(7)}   ${'yaw'.padStart(7)}`);
  console.log(rows.join('\n'));
}

if (process.argv.includes('--tris')) {
  const { gunParts } = await load<typeof import('../src/scene/heroGuns.ts')>('scene/heroGuns.ts');
  const { merge } = await load<typeof import('../src/scene/util.ts')>('scene/util.ts');
  type Geo = InstanceType<typeof THREE.BufferGeometry>;
  const geoTris = (g: Geo) => Math.round((g.index ? g.index.count : g.getAttribute('position').count) / 3);
  const shown = (o: HeroRec): number => o.visible ? (o.isMesh ? geoTris(o.geometry) : 0) + o.children.reduce((n: number, c: HeroRec) => n + shown(c), 0) : 0;
  console.log('figures: triangles of each archetype without a weapon (idle, as drawn):');
  for (let a = 0; a < N_ARCH; a++) {
    const s = stage(1), sc: Scene = { name: 'tris', pkg: 'figures', kit: { weapon: P.RIFLE, look: lookOf(a) }, secs: 0.1, tags: ['report'], set: () => {} };
    play(s, sc, 60, () => {});
    const h = heroOf(s), hide = [h.gun, h.gun2, ...h.saya].map((o: HeroRec) => [o, o.visible] as const);
    for (const [o] of hide) o.visible = false;
    console.log(`  ${L.archetypeName(lookOf(a)).replace(/^an? /, '').padEnd(14)}${String(shown(h.group)).padStart(7)}`);
    for (const [o, v] of hide) o.visible = v;
  }
  console.log('figures: triangles of each weapon model by evolution (0 none; the greatsword\'s t is tempered):');
  const NAMES = ['pistol', 'shotgun', 'SMG', 'rifle', 'minigun', 'launcher', 'crowbar', 'katana', 'greatsword'];
  const tri = (w: number, e: number, temper = false) => {
    const g = gunParts(w, 0x808080, e, temper), parts = [...g.body, ...g.spin, ...g.glow];
    return parts.length ? geoTris(merge(parts) as Geo) : 0;
  };
  console.log(`  ${'weapon'.padEnd(12)}${[0, 1, 2, 3].map((e) => `evo ${e}`.padStart(8)).join('')}${'t'.padStart(8)}`);
  NAMES.forEach((n, w) => console.log(`  ${n.padEnd(12)}${[0, 1, 2, 3].map((e) => String(tri(w, e)).padStart(8)).join('')}${(w === 8 ? String(tri(w, 0, true)) : '').padStart(8)}`));
}

const bad = ratchet('figures', [m('all worst chest over pelvis', worstChest, 'cm', CM), m('all worst pelvis over ankles', worstPelvis, 'cm', CM)], true);
console.log(`figures: ${N_ARCH} archetypes idle and aiming: chest over pelvis at most ${worstChest.toFixed(1)} cm, pelvis over the ankles ${worstPelvis.toFixed(1)} cm, chest yaw on the pelvis ${worstYaw.toFixed(1)}°${table ? '' : ' (--table for each)'}`);
if (bad) process.exit(1);
