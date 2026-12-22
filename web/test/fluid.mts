// How smoothly a survivor moves (build spec 2.6): the pelvis, chest, head, both hands, the weapon
// at its grip and its muzzle or tip, and both feet tracked frame by frame through the bench
// scenes, in the survivor's own space (the scenes move the root as a script does, not as a
// body would). A pop is a change of velocity no body makes in one frame:
//   |v(t) - v(t - dt)| > a_max dt + 0.25 m/s, a_max 30 m/s2 trunk and planted feet, 150 hands,
//   400 the weapon's muzzle or tip; turned: |w(t) - w(t - dt)| > al_max dt + 1.5 rad/s,
//   al_max 60 rad/s2 trunk, 500 hands and weapon.
// Also: a planted foot drifts at most 2 cm in a stance, knees and elbows never straighter than
// 178 degrees, nothing NaN, and in scenes tagged `steady` the hands and pelvis at 30 and 144 Hz
// within 2 cm of each other. Every scene is cut into every other of its package at 0, 0.2,
// 0.4, 0.6 and 0.8 of its length and played 1 s on (scenes tagged `steady` or `transition`).
//
// Calibration: a 15 mm one-frame jump of a hand and a 10 degree one-frame snap of the chest,
// put into a walk at 144 Hz, must both be found, or the thresholds are wrong and the test fails.
// And a body moving at a constant 1 m/s, sampled at 30 and 144 Hz, must agree within 0.1 mm.
// The CPU: Heroes.update per survivor-frame with 8 survivors, the median of 7 runs after one to
// warm up; it fails past the 0.35 ms budget.
// Scenes tagged `report` (today's motion) are measured, not failed, but every scene is held to
// the baseline (baseline.mts): the findings, the pops per track, the knees and elbows, the
// drift and the 30 vs 144 Hz distance. Run by `npm run check`.
//
//   node test/fluid.mts            the quick list
//   node test/fluid.mts --full     every scene
//   node test/fluid.mts --scene today-walk   the scenes whose name starts so
import { B, THREE, heroOf, pick, play, stage, step, type HeroRec, type Stage } from './benchrun.mts';
import { CM, COUNT, DEG, m, ratchet } from './baseline.mts';

type Scene = import('../src/scene/hero/bench/index.ts').NamedScene;
type V3 = InstanceType<typeof THREE.Vector3>; type Q = InstanceType<typeof THREE.Quaternion>;
const QUICK = ['today-gun3-evo0', 'today-katana-evo0', 'today-crowbar', 'today-walk-rifle', 'today-run-rifle', 'today-aim-rifle', 'today-walk-katana'];

// The tracks: name, kind (its limits) and how to read it.
type Kind = 'trunk' | 'hand' | 'tip' | 'foot' | 'weapon';
const A_MAX: Record<Kind, number> = { trunk: 30, hand: 150, tip: 400, foot: 30, weapon: 150 };
const AL_MAX: Record<Kind, number> = { trunk: 60, hand: 500, tip: 500, foot: 500, weapon: 500 };
const TRACKS: [string, Kind][] = [['pelvis', 'trunk'], ['chest', 'trunk'], ['head', 'trunk'], ['handR', 'hand'], ['handL', 'hand'],
  ['grip', 'weapon'], ['muzzle', 'tip'], ['footR', 'foot'], ['footL', 'foot']];
const N = TRACKS.length;
const IV = new THREE.Matrix4();
// One frame of every track in the survivor's space: positions (metres) and rotations.
function sample(h: HeroRec, p: Float64Array, q: Float64Array): void {
  h.group.updateWorldMatrix(true, true);
  IV.copy(h.group.matrixWorld).invert();
  const objs = [h.hips, h.torso.getObjectByName('chest') ?? h.torso, h.head, h.hand[0], h.hand[1], h.gun, h.flash, h.legR.foot, h.legL.foot];
  const v = new THREE.Vector3(), r = new THREE.Quaternion(), s = new THREE.Vector3(), m = new THREE.Matrix4();
  objs.forEach((o, i) => {
    m.multiplyMatrices(IV, o.matrixWorld).decompose(v, r, s);
    // (the pelvis at the waist: the hips' own origin is the ground under it)
    if (!i) v.copy(h.torso.position).applyMatrix4(m);
    // The group's scale (GROUP) taken back out, so the positions are metres.
    v.multiplyScalar(h.group.scale.x);
    p.set([v.x, v.y, v.z], i * 3); q.set([r.x, r.y, r.z, r.w], i * 4);
  });
}
interface Run { hz: number; p: Float64Array[]; q: Float64Array[]; knee: number[]; elbow: number[]; t0: number }
// Plays sc (or a cut of a into b) at hz, recording every track.
function record(sc: Scene, hz: number, secs = sc.secs, cut?: { a: Scene; at: number }): Run {
  const s = stage(1), run: Run = { hz, p: [], q: [], knee: [], elbow: [], t0: cut ? cut.at : 0 };
  const rec = () => {
    const h = heroOf(s), p = new Float64Array(N * 3), q = new Float64Array(N * 4);
    sample(h, p, q); run.p.push(p); run.q.push(q);
    run.knee.push(Math.max(bend(h.legR.upper, h.legR.lower, h.legR.foot), bend(h.legL.upper, h.legL.lower, h.legL.foot)));
    run.elbow.push(Math.max(bend(h.armR.upper, h.armR.lower, h.hand[0]), bend(h.armL.upper, h.armL.lower, h.hand[1])));
  };
  if (cut) play(s, cut.a, hz, () => {}, cut.at);
  play(s, sc, hz, rec, secs);
  return run;
}
const BA = new THREE.Vector3(), BB = new THREE.Vector3(), BC = new THREE.Vector3();
// The angle at a joint (degrees) between the bone above it and the one below.
function bend(a: { getWorldPosition: (v: V3) => V3 }, b: typeof a, c: typeof a): number {
  a.getWorldPosition(BA); b.getWorldPosition(BB); c.getWorldPosition(BC);
  return BA.sub(BB).angleTo(BC.sub(BB)) * 180 / Math.PI;
}

interface Pop { track: string; frame: number; by: number; what: string }
const QA = new THREE.Quaternion(), QB = new THREE.Quaternion(), QC = new THREE.Quaternion(), W0 = new THREE.Vector3(), W1 = new THREE.Vector3();
const qOf = (r: Run, f: number, i: number, o: Q) => o.set(r.q[f][i * 4], r.q[f][i * 4 + 1], r.q[f][i * 4 + 2], r.q[f][i * 4 + 3]);
// The angular velocity from frame f - 1 to f (rad/s, survivor's space).
function omega(r: Run, f: number, i: number, o: V3): V3 {
  qOf(r, f, i, QA).multiply(qOf(r, f - 1, i, QB).invert());
  if (QA.w < 0) QA.set(-QA.x, -QA.y, -QA.z, -QA.w);
  const len = Math.hypot(QA.x, QA.y, QA.z), k = len < 1e-9 ? 2 : 2 * Math.atan2(len, QA.w) / len;
  return o.set(QA.x * k, QA.y * k, QA.z * k).multiplyScalar(r.hz);
}
// The pops of a run, from frame `from` on; a foot only while planted (moving under 0.3 m/s).
function pops(r: Run, from = 2): Pop[] {
  const out: Pop[] = [], dt = 1 / r.hz;
  const vel = (f: number, i: number, o: V3) => o.set(r.p[f][i * 3] - r.p[f - 1][i * 3], r.p[f][i * 3 + 1] - r.p[f - 1][i * 3 + 1], r.p[f][i * 3 + 2] - r.p[f - 1][i * 3 + 2]).multiplyScalar(r.hz);
  for (let f = Math.max(2, from); f < r.p.length; f++) TRACKS.forEach(([name, kind], i) => {
    vel(f, i, W1); vel(f - 1, i, W0);
    if (kind === 'foot' && (W1.length() > 0.3 || W0.length() > 0.3)) return;
    const dv = W1.distanceTo(W0), lim = A_MAX[kind] * dt + 0.25;
    if (dv > lim) out.push({ track: name, frame: f, by: dv / lim, what: `velocity jumps ${dv.toFixed(2)} m/s (limit ${lim.toFixed(2)})` });
    if (kind === 'foot') return;
    omega(r, f, i, W1); omega(r, f - 1, i, W0);
    const dw = W1.distanceTo(W0), alim = AL_MAX[kind] * dt + 1.5;
    if (dw > alim) out.push({ track: name, frame: f, by: dw / alim, what: `turn rate jumps ${dw.toFixed(1)} rad/s (limit ${alim.toFixed(1)})` });
  });
  return out;
}

// How far apart two runs of a scene at 30 and 144 Hz put the pelvis and the hands (metres), on
// the times both rates hit: every 1/6 s, frame 5k at 30 Hz and 24k at 144 (play() samples
// frame f at t = f / hz).
function agree(a: Run, b: Run): number {
  let d = 0;
  for (let k = 0; k * 5 < a.p.length && k * 24 < b.p.length; k++) for (const i of [0, 3, 4]) {
    const fa = k * 5, fb = k * 24;
    d = Math.max(d, Math.hypot(a.p[fa][i * 3] - b.p[fb][i * 3], a.p[fa][i * 3 + 1] - b.p[fb][i * 3 + 1], a.p[fa][i * 3 + 2] - b.p[fb][i * 3 + 2]));
  }
  return d;
}

let bad = 0;
const lines: string[] = [];
const fail = (line: string, report: boolean) => { lines.push(`  ${report ? '(report) ' : ''}${line}`); if (!report) bad++; };
const start = performance.now();
const scenes = pick(QUICK);

// Calibration.
{
  const walk = B.sceneByName('today-walk-rifle')!;
  const base = record(walk, 144);
  const at = 200, before = new Set(pops(base).map((p) => `${p.track}@${p.frame}`));
  const found = (r: Run, track: string) => pops(r).some((p) => p.track === track && p.frame >= at && p.frame <= at + 2 && !before.has(`${p.track}@${p.frame}`));
  const hand = { ...base, p: base.p.map((x) => x.slice()) };
  hand.p[at][3 * 3] += 0.015;
  const chest = { ...base, q: base.q.map((x) => x.slice()) };
  qOf(chest, at, 1, QC).premultiply(QA.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 10 * Math.PI / 180));
  chest.q[at].set([QC.x, QC.y, QC.z, QC.w], 4);
  const h = found(hand, 'handR'), c = found(chest, 'chest');
  console.log(`fluid: calibration: a 15 mm hand jump ${h ? 'found' : 'NOT found'}, a 10° chest snap ${c ? 'found' : 'NOT found'}; today's walk at 144 Hz has ${before.size} pops`);
  if (!h || !c) { bad++; lines.push('  calibration: a jump was not found, the thresholds are wrong'); }
  // A body at a constant 1 m/s along x, no animation: the same place at the same time.
  const line = (hz: number): Run => {
    const r: Run = { hz, p: [], q: [], knee: [], elbow: [], t0: 0 };
    for (let f = 0; f < 2 * hz; f++) { const p = new Float64Array(N * 3); for (let i = 0; i < N; i++) p[i * 3] = f / hz; r.p.push(p); }
    return r;
  };
  const still = agree(line(30), line(144));
  console.log(`fluid: calibration: a body at a constant 1 m/s, 30 vs 144 Hz ${(still * 1000).toFixed(3)} mm apart (0 expected)`);
  if (still > 0.0001) { bad++; lines.push('  calibration: 30 and 144 Hz do not compare the same times'); }
}

const worstPop = new Map<string, Pop & { scene: string }>();
const popCount = new Map<string, number>(), popTrack = new Map<string, number>(TRACKS.map(([t]) => [t, 0]));
const agreeOf = new Map<string, number>();
let worstKnee = 0, worstElbow = 0, worstDrift = 0, worstAgree = 0, nan = 0;
const kneeAt: string[] = [];
for (const sc of scenes) {
  const report = sc.tags.includes('report');
  for (const hz of sc.tags.includes('transition') ? [60, 30, 144] : [60]) {
    const r = record(sc, hz);
    for (const x of r.p) if (x.some(Number.isNaN)) nan++;
    const ps = pops(r);
    popCount.set(sc.name, (popCount.get(sc.name) ?? 0) + ps.length);
    for (const p of ps) popTrack.set(p.track, popTrack.get(p.track)! + 1);
    for (const p of ps) {
      const w = worstPop.get(p.track);
      if (!w || p.by > w.by) worstPop.set(p.track, { ...p, scene: `${sc.name} @${hz} t ${(p.frame / hz).toFixed(3)}${sc.phaseAt ? ` (${sc.phaseAt(p.frame / hz)})` : ''}` });
    }
    if (ps.length) fail(`${sc.name} @${hz}: ${ps.length} pops, the worst ${ps.sort((a, b) => b.by - a.by)[0].track} ${ps[0].what} at ${(ps[0].frame / hz).toFixed(3)} s`, report);
    const k = Math.max(...r.knee), e = Math.max(...r.elbow);
    worstKnee = Math.max(worstKnee, k); worstElbow = Math.max(worstElbow, e);
    if (k > 178 || e > 178) { fail(`${sc.name} @${hz}: knee ${k.toFixed(1)}°, elbow ${e.toFixed(1)}° (178 at most)`, report); kneeAt.push(sc.name); }
  }
  if (sc.tags.includes('steady')) {
    // Frame-rate agreement on the times both rates hit (every 1/6 s).
    const d = agree(record(sc, 30), record(sc, 144));
    agreeOf.set(sc.name, d);
    worstAgree = Math.max(worstAgree, d);
    if (d > 0.02) fail(`${sc.name}: 30 and 144 Hz ${(d * 100).toFixed(1)} cm apart`, report);
    // Planted feet's drift, in the world (the scene moves the root as a walk does).
    const s = stage(1), plant: (V3 | null)[] = [null, null];
    let drift = 0;
    const prev = [new THREE.Vector3(), new THREE.Vector3()], cur = new THREE.Vector3();
    play(s, sc, 60, (_t, f) => {
      const h = heroOf(s);
      [h.legR.foot, h.legL.foot].forEach((o: { getWorldPosition: (v: V3) => V3 }, i: number) => {
        o.getWorldPosition(cur);
        const still = f > 0 && cur.distanceTo(prev[i]) * 60 < 0.3;
        if (still) { if (!plant[i]) plant[i] = cur.clone(); drift = Math.max(drift, Math.hypot(cur.x - plant[i]!.x, cur.z - plant[i]!.z)); } else plant[i] = null;
        prev[i].copy(cur);
      });
    });
    worstDrift = Math.max(worstDrift, drift);
    if (drift > 0.02) fail(`${sc.name}: a planted foot drifts ${(drift * 100).toFixed(1)} cm`, report);
  }
}
// The transition matrix: each scene of a package cut into every other at 5 points of its length.
const cuttable = scenes.filter((s) => s.tags.includes('steady') || s.tags.includes('transition'));
let cuts = 0, cutPops = 0;
for (const a of cuttable) for (const b of cuttable) {
  if (a === b || a.pkg !== b.pkg) continue;
  for (const u of [0, 0.2, 0.4, 0.6, 0.8]) {
    const r = record(b, 60, 1, { a, at: u * a.secs });
    const ps = pops(r);
    cuts++; cutPops += ps.length;
    for (const p of ps) popTrack.set(p.track, popTrack.get(p.track)! + 1);
    if (ps.length) {
      const w = ps.sort((x, y) => y.by - x.by)[0];
      fail(`cut ${a.name} at ${u} into ${b.name}: ${ps.length} pops, the worst ${w.track} ${w.what} ${(w.frame / 60).toFixed(3)} s on`, a.tags.includes('report') || b.tags.includes('report'));
    }
  }
}
if (nan) { bad++; lines.push(`  ${nan} frames with NaN`); }

// The CPU: 8 survivors through the rifle's states, one run to warm up, then the median of 7
// (one run's mean swings 4x from one test to the next).
const cpuRuns: number[] = [];
{
  const sc = B.sceneByName('today-gun3-evo0')!;
  for (let rep = 0; rep < 8; rep++) {
    const s: Stage = stage(8);
    let spent = 0, n = 0;
    for (let f = 0; f < sc.secs * 60; f++) {
      const t0 = performance.now();
      step(s, sc, f / 60, 1 / 60);
      if (f > 60) { spent += performance.now() - t0; n++; }
    }
    if (rep) cpuRuns.push(spent / n / 8);
  }
  cpuRuns.sort((a, b) => a - b);
}
const cpu = cpuRuns[cpuRuns.length >> 1];
if (cpu > 0.35) { bad++; lines.push(`  Heroes.update takes ${cpu.toFixed(3)} ms per survivor-frame, the median of ${cpuRuns.length} (0.35 at most)`); }

const secs = (performance.now() - start) / 1000;
console.log(`fluid: ${scenes.length} scenes, ${cuts} cuts, in ${secs.toFixed(1)} s`);
console.log(`  pops per scene: ${[...popCount].map(([k, v]) => `${k} ${v}`).join(', ')}; ${cutPops} in the cuts`);
for (const [k, w] of worstPop) console.log(`  worst ${k.padEnd(7)} ${w.what}  ${w.scene}`);
console.log(`  knee at most ${worstKnee.toFixed(1)}°, elbow ${worstElbow.toFixed(1)}° (178); planted foot drift ${(worstDrift * 100).toFixed(1)} cm (2); 30 vs 144 Hz ${(worstAgree * 100).toFixed(2)} cm (2)`);
console.log(`  Heroes.update: ${cpu.toFixed(3)} ms per survivor-frame, the median of ${cpuRuns.length} (min ${cpuRuns[0].toFixed(3)}, max ${cpuRuns[cpuRuns.length - 1].toFixed(3)}), 8 survivors (budget 0.35)`);
console.log(`  pops per track: ${[...popTrack].map(([k, v]) => `${k} ${v}`).join(', ')}`);
const held = [
  m('all findings', lines.length, '', COUNT), m('all pops in the cuts', cutPops, '', COUNT),
  ...[...popTrack].map(([k, v]) => m(`all pops ${k}`, v, '', COUNT)),
  ...[...popCount].map(([k, v]) => m(`${k} pops`, v, '', COUNT)),
  ...[...agreeOf].map(([k, v]) => m(`${k} 30 vs 144 Hz`, v * 100, 'cm', CM)),
  m('all knee', worstKnee, '°', DEG), m('all elbow', worstElbow, '°', DEG),
  m('all planted foot drift', worstDrift * 100, 'cm', CM), m('all 30 vs 144 Hz', worstAgree * 100, 'cm', CM),
];
bad += ratchet('fluid', held, !process.argv.includes('--full') && !process.argv.includes('--scene'));
if (process.argv.includes('--verbose') || bad) console.log(lines.join('\n'));
if (bad) { console.log(`fluid: ${bad} failed`); process.exit(1); }
console.log(`fluid: ok (${lines.length} findings in scenes tagged report; --verbose lists them)`);
