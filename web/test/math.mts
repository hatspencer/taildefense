// The survivors' motion tools (src/scene/hero/math.ts) and limb solvers (hero/ik.ts): springs
// and dampers give the same curve at any frame rate, inertialization dies out without turning
// back, tracks pass through their keys with no break in velocity, rotation vectors round-trip,
// soft reach starts with slope 1 and never arrives, and the two-bone solvers reach what they
// can and keep their bones' lengths. Run by `npm run check`.
import { load } from './bundle.mts';

const M = await load<typeof import('../src/scene/hero/math.ts')>('scene/hero/math.ts');
const IK = await load<typeof import('../src/scene/hero/ik.ts')>('scene/hero/ik.ts');
const THREE = await import('three/webgpu');

let bad = 0;
function want(what: string, ok: boolean): void {
  if (ok) return;
  bad++;
  console.log(`math: ${what}`);
}

// One second of a spring or damper stepped at hz, sampled at the times all rates share.
const RATES = [30, 60, 144];
function run(hz: number, step: (dt: number) => number): Map<number, number> {
  const out = new Map<number, number>(), dt = 1 / hz;
  for (let i = 1; i <= hz; i++) {
    const x = step(dt), t = i / hz;
    // The times on every rate's grid: multiples of 1/6 s.
    if (Math.abs(t * 6 - Math.round(t * 6)) < 1e-9) out.set(Math.round(t * 6), x);
  }
  return out;
}
function sameAtRates(name: string, make: () => (dt: number) => number): void {
  const runs = RATES.map((hz) => run(hz, make()));
  for (const [k, x] of runs[0]) for (let r = 1; r < runs.length; r++) {
    const y = runs[r].get(k)!;
    want(`${name}: at ${k}/6 s, ${RATES[0]} Hz gives ${x}, ${RATES[r]} Hz ${y}`, Math.abs(x - y) < 1e-6);
  }
}
sameAtRates('damp', () => { let x = 1; return (dt) => (x = M.damp(x, 0.2, 0.15, dt)); });
sameAtRates('Crit', () => { const c = new M.Crit(1, 3); return (dt) => c.step(-0.5, 0.12, dt); });
sameAtRates('Under z 0.4', () => { const u = new M.Under(0, 2); return (dt) => u.step(1, 3, 0.4, dt); });
sameAtRates('Under z 1', () => { const u = new M.Under(0, 2); return (dt) => u.step(1, 3, 1, dt); });
sameAtRates('Under z 1.6', () => { const u = new M.Under(0, 2); return (dt) => u.step(1, 3, 1.6, dt); });
sameAtRates('CritQ', () => {
  const c = new M.CritQ(), g = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, -1.1, 0.3));
  c.q.setFromEuler(new THREE.Euler(-0.5, 0.8, 0)); c.v.set(1, -2, 0.5);
  return (dt) => { c.step(g, 0.1, dt); return c.q.angleTo(g) + c.q.x; };
});
sameAtRates('UnderQ', () => {
  const c = new M.UnderQ(), g = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, -1.1, 0.3));
  c.q.setFromEuler(new THREE.Euler(-0.5, 0.8, 0));
  return (dt) => { c.step(g, 2.5, 0.5, dt); return c.q.y + c.q.w; };
});
// The half-life: Crit with no velocity is a little over half way after hl (critical damping
// lags a pure exponential), damp exactly half.
{
  want('damp: half way after hl', Math.abs(M.damp(1, 0, 0.2, 0.2) - 0.5) < 1e-12);
  const c = new M.Crit(1, 0);
  for (let i = 0; i < 60; i++) c.step(0, 0.1, 1 / 600);
  // e^-2ln2 (1 + 2ln2) = 0.597.
  want(`Crit: from rest, ${c.x} left after hl (0.597 expected)`, Math.abs(c.x - 0.25 * (1 + 2 * Math.LN2)) < 1e-9);
}

// Inertialization: the offset goes to 0 and, started moving towards 0 or at rest, never
// crosses it (no turning back).
for (const v0 of [0, -2, -8]) {
  const n = new M.Inertial();
  n.start(1, v0, 0, 0);
  let last = n.apply(0), crossed = false;
  for (let i = 0; i < 144 * 2; i++) {
    n.step(0.1, 1 / 144);
    const x = n.apply(0);
    if (x < -1e-9) crossed = true;
    last = x;
  }
  want(`Inertial: from 1 at velocity ${v0}, ${last} left after 2 s`, Math.abs(last) < 1e-6 && !n.active);
  want(`Inertial: from 1 at velocity ${v0} crosses 0`, !crossed);
}
{
  const n = new M.Inertial(), a = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 0.9, 0)), g = new THREE.Quaternion();
  n.start(a, new THREE.Vector3(), g, new THREE.Vector3());
  const o = new THREE.Quaternion();
  want('Inertial: a rotation starts where it was', n.apply(g, o).angleTo(a) < 1e-6);
  for (let i = 0; i < 120; i++) n.step(0.08, 1 / 60);
  want('Inertial: a rotation ends on the target', n.apply(g, o).angleTo(g) < 1e-6);
}

// Tracks: through every key, the velocity continuous through the inner keys, held outside,
// and with no overshoot where the keys are monotone.
{
  const keys = [{ t: 0, v: [0, 1] }, { t: 0.3, v: [1, 1.5] }, { t: 0.5, v: [1.2, 0.2], vel: [0, -4] }, { t: 1, v: [3, 0] }];
  const o: number[] = [];
  for (const k of keys) {
    M.track(keys, k.t, o);
    want(`track: at key ${k.t}, ${o} for ${k.v}`, o.every((x, c) => Math.abs(x - k.v[c]) < 1e-9));
  }
  const h = 1e-6;
  for (const k of keys.slice(1, -1)) for (let c = 0; c < 2; c++) {
    const a = M.track(keys, k.t - h, [])[c], m = M.track(keys, k.t, [])[c], b = M.track(keys, k.t + h, [])[c];
    const l = (m - a) / h, r = (b - m) / h;
    want(`track: velocity at key ${k.t} channel ${c}, ${l} before and ${r} after`, Math.abs(l - r) < 1e-3 * Math.max(1, Math.abs(l)));
  }
  want('track: held before the first key', M.track(keys, -1, o)[0] === 0);
  want('track: held after the last key', M.track(keys, 2, o)[0] === 3);
  let prev = -Infinity, mono = true;
  for (let t = 0; t <= 0.5; t += 0.005) { const x = M.track(keys, t, o)[0]; if (x < prev - 1e-12 || x > 1.2 + 1e-9) mono = false; prev = x; }
  want('track: overshoots or turns back between monotone keys', mono);
}
{
  const keys = [{ t: 0, q: new THREE.Quaternion() }, { t: 0.4, q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 1.2, 0)) },
    { t: 1, q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.7, 1.4, -0.3)) }];
  const o = new THREE.Quaternion();
  for (const k of keys) want(`trackQ: at key ${k.t}`, M.trackQ(keys, k.t, o).angleTo(k.q) < 1e-6);
  // The angular velocity just before and after the middle key.
  const h = 1e-5, a = M.trackQ(keys, 0.4 - h, new THREE.Quaternion()), m = M.trackQ(keys, 0.4, new THREE.Quaternion()), b = M.trackQ(keys, 0.4 + h, new THREE.Quaternion());
  const wl = M.qLog(m.clone().multiply(a.invert()), new THREE.Vector3(), true).divideScalar(h);
  const wr = M.qLog(b.clone().multiply(m.clone().invert()), new THREE.Vector3(), true).divideScalar(h);
  want(`trackQ: angular velocity at the middle key ${wl.toArray()} before, ${wr.toArray()} after`, wl.distanceTo(wr) < 1e-2 * Math.max(1, wl.length()));
}

// Rotation vectors: exp then log gives the vector back under pi.
{
  let worst = 0;
  const v = new THREE.Vector3(), q = new THREE.Quaternion(), back = new THREE.Vector3();
  for (let i = 0; i < 2000; i++) {
    v.set(Math.sin(i * 1.3), Math.cos(i * 2.7), Math.sin(i * 0.37 + 1)).normalize().multiplyScalar((i / 2000) * (Math.PI - 1e-3));
    worst = Math.max(worst, M.qLog(M.qExp(v, q), back).distanceTo(v));
  }
  want(`qLog(qExp(v)): ${worst} off`, worst < 1e-6);
  want('qExp(0) is the identity', M.qExp(new THREE.Vector3(), q).angleTo(new THREE.Quaternion()) < 1e-12);
  // slerpVia: the way kept when the short way changes side.
  const a = new THREE.Quaternion(), path = new THREE.Quaternion(), out = new THREE.Quaternion();
  const y = (r: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r);
  M.slerpVia(a, y(3.0), 0.5, path.copy(y(3.0)), out);
  const first = M.qLog(out, new THREE.Vector3(), true).y;
  M.slerpVia(a, y(3.3), 0.5, path, out);
  const second = M.qLog(out, new THREE.Vector3(), true).y;
  want(`slerpVia: half way to 3.0 then 3.3 rad gives ${first} then ${second}`, Math.abs(second - first - 0.15) < 1e-6);
}

// Soft reach: slope 1 where it starts, under D, increasing (to D + 10 S: past that it is D to
// a double's precision).
{
  const D = 0.6, S = 0.036, h = 1e-7, ds = D - S;
  const slope = (M.softReach(ds + h, D, S) - M.softReach(ds, D, S)) / h;
  want(`softReach: slope ${slope} where it starts`, Math.abs(slope - 1) < 1e-4);
  want('softReach: d itself below D - S', M.softReach(0.3, D, S) === 0.3);
  let prev = 0, ok = true;
  for (let d = 0; d < D + 10 * S; d += 0.0001) { const r = M.softReach(d, D, S); if (r >= D || r < prev) ok = false; prev = r; }
  want('softReach: reaches D or turns back', ok);
}

// Noise: in [-1, 1] and continuous.
{
  let lo = 1, hi = -1, jump = 0, prev = M.noise1(0, 3);
  for (let t = 0.001; t < 50; t += 0.001) { const x = M.noise1(t, 3); lo = Math.min(lo, x); hi = Math.max(hi, x); jump = Math.max(jump, Math.abs(x - prev)); prev = x; }
  want(`noise1: range ${lo}..${hi}`, lo >= -1 && hi <= 1);
  want(`noise1: jumps ${jump} in 1 ms`, jump < 0.02);
}

// The limbs on a plain rig: reach what is in reach with the bones' lengths kept, stay soft out
// of reach, the swivel continuous as the target sweeps round.
{
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const rig = { shoulder: [V(0, 0.4, -0.18), V(0, 0.4, 0.18)], hip: [V(0, -0.05, -0.09), V(0, -0.05, 0.09)], upper: 0.28, fore: 0.26,
    thigh: 0.4, shin: 0.4, ankleH: 0.08, hasChest: false, height: 1.6, width: 1, clav: [V(0, 0.42, -0.04), V(0, 0.42, 0.04)], chestY: 0.3, footLen: 0.2 } as unknown as import('../src/scene/hero/types.ts').RigInfo;
  const st = IK.limbState(), out = IK.armOut(), hq = new THREE.Quaternion();
  let worstLen = 0, worstMiss = 0, worstSwing = 0, prevElbow: InstanceType<typeof THREE.Vector3> | null = null;
  for (let i = 0; i <= 240; i++) {
    const a = (i / 240) * Math.PI * 1.5, w = V(0.25 * Math.cos(a), 0.2 + 0.2 * Math.sin(a), -0.3);
    IK.solveArm(rig, 0, w, hq, null, st, 1 / 60, out);
    worstLen = Math.max(worstLen, Math.abs(out.shoulder.distanceTo(out.elbow) - rig.upper * out.stretch), Math.abs(out.elbow.distanceTo(out.wrist) - rig.fore * out.stretch));
    worstMiss = Math.max(worstMiss, out.wrist.distanceTo(w));
    if (prevElbow) worstSwing = Math.max(worstSwing, prevElbow.distanceTo(out.elbow));
    prevElbow = out.elbow.clone();
  }
  want(`solveArm: a bone off its length by ${worstLen}`, worstLen < 1e-6);
  want(`solveArm: a wrist in reach missed by ${worstMiss}`, worstMiss < 1e-6);
  want(`solveArm: the elbow moved ${worstSwing} in one frame`, worstSwing < 0.03);
  // Out of reach: short of the target, never past it, the stretch at most 3 %.
  IK.solveArm(rig, 0, V(2, 0.4, -0.18), hq, null, st, 1 / 60, out);
  want(`solveArm: out of reach, stretch ${out.stretch} miss ${out.miss}`, out.stretch <= 1 + IK.STRETCH + 1e-9 && out.miss > 0);
  // The bones' turns put the wrist where the solver says (upperQ in the clavicle's space).
  {
    IK.solveArm(rig, 1, V(0.3, 0.1, 0.1), hq, V(0, -1, 1), st, 1 / 60, out);
    const piv = rig.clav[1], sh = rig.shoulder[1].clone().sub(piv).applyQuaternion(out.clavQ).add(piv);
    const up = out.clavQ.clone().multiply(out.upperQ), el = sh.clone().add(V(0, -rig.upper * out.stretch, 0).applyQuaternion(up));
    const wr = el.clone().add(V(0, -rig.fore * out.stretch, 0).applyQuaternion(up.multiply(out.foreQ)));
    want(`solveArm: the turns put the wrist ${wr.distanceTo(out.wrist)} off`, wr.distanceTo(out.wrist) < 1e-6 && el.distanceTo(out.elbow) < 1e-6);
  }
  const lo = IK.legOut();
  IK.solveLeg(rig, 0, V(0.1, -0.7, -0.09), V(1, 0, 0), null, lo);
  want(`solveLeg: the ankle ${lo.ankle.distanceTo(V(0.1, -0.7, -0.09))} off`, lo.ankle.distanceTo(V(0.1, -0.7, -0.09)) < 1e-6);
  want('solveLeg: the knee not forward', lo.knee.x > 0);
  const y = IK.pelvisHeight(rig, 0.9, 0, 0, [V(0.3, 0.08, -0.09), V(-0.3, 0.08, 0.09)], [true, true]);
  const reach = Math.hypot(0.3, y - 0.05 - 0.08);
  want(`pelvisHeight: ${y}, the legs asked for ${reach} of ${rig.thigh + rig.shin}`, y < 0.9 && reach < rig.thigh + rig.shin);
}

if (bad) { console.log(`math: ${bad} failed`); process.exit(1); }
console.log('math: ok');
