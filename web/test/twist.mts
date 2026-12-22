// Whether a survivor stays one figure while the legs go one way and the aim another
// (hero/bench/twist.ts): every weapon run at every angle to its aim, held and firing, and the
// aim turned once round. Run by `npm run check`, which holds the worst of each to the baseline
// (baseline.mts). At 60 Hz, a quarter second after each change of heading left out of the turns
// (a body turning is not a pose):
// - waist: how far apart the pelvis and the chest carry the waist they share, cm;
// - chest: the chest joint off the line up from between the hip joints (along the body's lean), to the
//   pelvis's side, cm;
// - twist: the most yaw any one joint takes: the waist (chest on pelvis), either hip (leg on
//   pelvis) and the neck (head on chest), degrees;
// - gap: the least sideways distance between the ankles, across the pelvis, cm (below 0 the feet
//   have crossed); held as what it is short of 25 cm, a straight run's;
// - knee: the deepest knee bend, degrees; held as how much deeper it is than at the angle of the
//   same scene that runs nearest to straight ahead of the chest.
//
//   node test/twist.mts            the check
//   node test/twist.mts --table    each scene, and the pistol's, rifle's and katana's angle by angle
//
// Calibration: a pelvis pushed 5 cm to its side must measure 5 cm at the waist, a chest turned
// 30 degrees must measure 30 more (or less) at the waist, a leg moved 5 cm out must open the gap by
// 5 cm, a shin turned 20 degrees must bend the knee 20 more (or less).
import { B, THREE, heroOf, play, stage, type HeroRec } from './benchrun.mts';
import { CM, DEG, m, ratchet } from './baseline.mts';

type V3 = InstanceType<typeof THREE.Vector3>;
const J_HIP = 0.93, J_WAIST = 1.0;    // heroKit.ts
const OFFS = [0, 45, 90, 135, 180, -135, -90, -45], SETTLE = 0.35;
const A = new THREE.Vector3(), W1 = new THREE.Vector3(), W2 = new THREE.Vector3(), C = new THREE.Vector3(), L = new THREE.Vector3(), UPV = new THREE.Vector3(), Q = new THREE.Quaternion();
const deg = 180 / Math.PI;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
function yaw(o: HeroRec): number { o.getWorldQuaternion(Q); A.set(1, 0, 0).applyQuaternion(Q); return Math.atan2(A.z, A.x); }

// (gap is kept negated, so the worst of everything is the most)
interface One { waist: number; chest: number; spine: number; hip: number; neck: number; gap: number; knee: number }
const HIPW = 25;                       // a straight run's gap, cm
function measure(h: HeroRec): One {
  h.group.updateWorldMatrix(true, true);
  const w0 = h.torso.position as V3;
  // The waist as the hips carry it, and as the torso hangs from it.
  h.hips.localToWorld(W1.copy(w0)); h.torso.getWorldPosition(W2);
  const waist = Math.hypot(W1.x - W2.x, W1.z - W2.z);
  // Between the hip joints, the body's own up from there, and the pelvis's side.
  h.hips.localToWorld(C.set(0, J_HIP / J_WAIST * w0.y, 0));
  const yp = yaw(h.hips);
  UPV.set(0, 1, 0).applyQuaternion(h.body.getWorldQuaternion(Q));
  h.chest.getWorldPosition(W2).sub(C);
  W2.addScaledVector(UPV, -W2.dot(UPV));
  const chest = Math.abs(W2.dot(L.set(-Math.sin(yp), 0, Math.cos(yp))));
  const yc = yaw(h.torso);
  const [l, r] = [h.legL, h.legR].map((g: HeroRec) => [g.upper, g.lower, g.foot].map((o: HeroRec) => o.getWorldPosition(new THREE.Vector3()) as V3));
  const gap = l[2].clone().sub(r[2]).dot(L);
  const knee = Math.max(...[l, r].map(([a, b, c]) => b.clone().sub(a).angleTo(c.clone().sub(b)))) * deg;
  return { gap: -gap * 100, knee, waist: waist * 100, chest: chest * 100, spine: Math.abs(wrap(yc - yp)) * deg,
    hip: Math.max(...[h.legL, h.legR].map((l: HeroRec) => Math.abs(l.hip.rotation.y))) * deg, neck: Math.abs(wrap(yaw(h.head) - yc)) * deg };
}
const worst = (a: One, b: One): One => ({ waist: Math.max(a.waist, b.waist), chest: Math.max(a.chest, b.chest), spine: Math.max(a.spine, b.spine), hip: Math.max(a.hip, b.hip), neck: Math.max(a.neck, b.neck), gap: Math.max(a.gap, b.gap), knee: Math.max(a.knee, b.knee) });
const zero = (): One => ({ waist: 0, chest: 0, spine: 0, hip: 0, neck: 0, gap: -Infinity, knee: 0 });
const row = (n: string, o: One) => `  ${n.padEnd(26)}${[o.waist, o.chest].map((v) => v.toFixed(1).padStart(8)).join('')}${[o.spine, o.hip, o.neck, -o.gap, o.knee].map((v) => (Number.isFinite(v) ? v.toFixed(0) : '-').padStart(8)).join('')}`;

let bad = 0;
{
  const s = stage(1), sc = B.sceneByName('twist-pistol')!;
  play(s, sc, 60, () => {}, 0.9);
  const h = heroOf(s), a = measure(h);
  const p = h.hips.position.clone(), yp = h.hips.rotation.y, k = h.group.scale.x;
  h.hips.position.x += Math.sin(yp) * 0.05 / k; h.hips.position.z += Math.cos(yp) * 0.05 / k;
  h.hips.updateMatrixWorld(true);
  const b = measure(h).waist; h.hips.position.copy(p);
  h.torso.rotation.y += Math.PI / 6;
  const c = measure(h).spine;
  h.torso.rotation.y -= Math.PI / 6;
  h.legL.hip.position.z += 0.05 / k;
  const g = a.gap - measure(h).gap; h.legL.hip.position.z -= 0.05 / k;
  const kn = [h.legL, h.legR].map((q: HeroRec) => { const v = measure(h).knee; q.lower.rotation.z += Math.PI / 9; const w = Math.abs(measure(h).knee - v); q.lower.rotation.z -= Math.PI / 9; return w; });
  const kd = Math.max(...kn);
  const sg = Math.min(Math.abs(c - a.spine - 30), Math.abs(c + a.spine - 30));
  console.log(`twist: calibration: a pelvis 5 cm aside reads ${b.toFixed(1)} cm (${a.waist.toFixed(1)} before), a chest turned 30° reads ${c.toFixed(0)}° (${a.spine.toFixed(0)}° before), a leg 5 cm out opens the gap ${g.toFixed(1)} cm, a shin turned 20° bends the knee ${kd.toFixed(0)}°`);
  if (Math.abs(b - 5) > a.waist + 0.5 || sg > 1.5 || Math.abs(g - 5) > 0.5 || Math.abs(kd - 20) > 1.5) { bad++; console.log('twist: the measure is wrong'); }
}

const table = process.argv.includes('--table');
if (table) console.log(`  ${'scene'.padEnd(26)}${['waist', 'chest', 'spine', 'hip', 'neck', 'gap', 'knee'].map((x) => x.padStart(8)).join('')}`);
let all = zero(), deeper = 0;
const scenes = B.SCENES.filter((s) => s.pkg === 'twist');
for (const sc of scenes) {
  const s = stage(1), by = OFFS.map(zero), away = OFFS.map(() => 0), was = new THREE.Vector3();
  let w = zero();
  const angled = sc.phaseAt !== undefined;
  play(s, sc, 60, (t) => {
    const h = heroOf(s), o = measure(h), P = h.group.position as V3;
    if (angled && t % 1 < SETTLE) { o.spine = o.hip = o.neck = o.knee = 0; o.gap = -Infinity; }
    const go = Math.atan2(P.z - was.z, P.x - was.x); was.copy(P);
    if (t < 0.2) return;
    w = worst(w, o);
    if (angled) { const k = Math.min(OFFS.length - 1, Math.floor(t)); by[k] = worst(by[k], o); if (t % 1 >= SETTLE) away[k] += Math.abs(wrap(go - yaw(h.torso))); }
  });
  // (a turn on the spot and a scene of one heading say nothing of the feet's tracks)
  if (!angled) { w.gap = -Infinity; w.knee = 0; }
  else deeper = Math.max(deeper, w.knee - by[away.indexOf(Math.min(...away))].knee);
  all = worst(all, w);
  if (table) { console.log(row(sc.name, w)); if (/^twist-(pistol|rifle-fire|katana-fire)/.test(sc.name) && angled) OFFS.forEach((a, k) => console.log(row(`    ${a}°`, by[k]))); }
}
const one = Math.max(all.spine, all.hip, all.neck);
bad += ratchet('twist', [m('all worst waist apart', all.waist, 'cm', CM), m('all worst chest off the pelvis', all.chest, 'cm', CM), m('all worst twist of the waist', all.spine, '°', DEG),
  m('all worst twist of a hip', all.hip, '°', DEG), m('all worst twist of the neck', all.neck, '°', DEG),
  m(`all worst ankles short of ${HIPW} cm apart`, Math.max(0, HIPW + all.gap), 'cm', CM), m('all worst knee deeper than straight ahead', deeper, '°', DEG)], true);
console.log(`twist: ${scenes.length} scenes: the waist at most ${all.waist.toFixed(1)} cm apart, the chest ${all.chest.toFixed(1)} cm off the pelvis; the most one joint turns ${one.toFixed(0)}° (waist ${all.spine.toFixed(0)}, hip ${all.hip.toFixed(0)}, neck ${all.neck.toFixed(0)}); the ankles at least ${(-all.gap).toFixed(0)} cm apart across the pelvis, a knee at most ${deeper.toFixed(0)}° deeper than straight ahead${table ? '' : ' (--table for each)'}`);
if (bad) process.exit(1);
