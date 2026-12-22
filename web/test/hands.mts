// The survivors' hands on what they hold (build spec 2.6), on the bench scenes
// (src/scene/hero/bench) that clip.mts and fluid.mts play. Run by `npm run check`.
//
// Fails in every scene:
// - an arm broken at the elbow or the wrist (the bones at their built lengths, nothing scaled);
// - a hand turning more than a right angle in one frame (in the torso's space, or against the
//   weapon while it holds it in both frames);
// - the taunt's hold without the finger raised over the shoulder and the weapon in the gun hand,
//   and the throw without the grenade in the off hand (by phase name, the today-* scenes).
// Fails in scenes not tagged `report`, and measured in all (spec 2.6), wherever a hand holds the
// weapon (grip weight 1): the palm on its grip within 2.5 mm and its axis within 3 degrees; the
// wrist at most 80 degrees in flexion, 70 in extension, 25 radial, 35 ulnar; the forearm rolled at
// most 90 degrees either way.
//
// Every scene, `report` or not, is held to the baseline (baseline.mts): the worst of each measure
// and the hand-frames past each limit, and past a right angle either way (fold), over the run.
// Self-test first: a palm put on its grip measures 0, one put 5 mm off measures 5 mm.
//
//   node test/hands.mts            the check
//   node test/hands.mts report     the worst of each measure per scene, and where
import { B, THREE, heroOf, play, stage, type HeroRec } from './benchrun.mts';
import { COUNT, DEG as TDEG, MM, m, ratchet } from './baseline.mts';
import { load } from './bundle.mts';

const { palmOf, Ball, Finger, PROP_GRENADE } = await load<typeof import('../src/scene/heroHands.ts')>('scene/heroHands.ts');
const { rigOf, gripAxis } = await load<typeof import('../src/scene/hero/grips.ts')>('scene/hero/grips.ts');

const DEG = Math.PI / 180, S = 1.15;   // the survivor's group scale: the rig's units to metres
const PALM = 0.0025 / S, AXIS = 3 * DEG, FLEX = 80 * DEG, EXT = 70 * DEG, RAD = 25 * DEG, ULN = 35 * DEG, ROLL = 90 * DEG;
const report = process.argv.includes('report');
let bad = 0;
const fails = new Map<string, string>();
function want(key: string, what: string, ok: boolean): void {
  if (ok) return;
  bad++;
  if (!fails.has(key)) fails.set(key, what);
}

// The worst of each measure, per scene and over all.
const MEAS = ['palm', 'axis', 'flex', 'ext', 'radial', 'ulnar', 'roll'] as const;
type Meas = typeof MEAS[number];
type V3 = InstanceType<typeof THREE.Vector3>; type M4 = InstanceType<typeof THREE.Matrix4>;
const LIMIT: Record<Meas, number> = { palm: PALM, axis: AXIS, flex: FLEX, ext: EXT, radial: RAD, ulnar: ULN, roll: ROLL };
const worst = new Map<string, Record<Meas, [number, string]>>();
const all: Record<Meas, [number, string]> = Object.fromEntries(MEAS.map((m) => [m, [0, '']])) as never;

const V = new THREE.Vector3(), AX = new THREE.Vector3(), G = new THREE.Vector3(), F = new THREE.Vector3(), D = new THREE.Vector3(), GA = new THREE.Vector3();
const Q = new THREE.Quaternion(), GQ = new THREE.Quaternion(), TQ = new THREE.Quaternion();
const line = new THREE.Line3(), C = new THREE.Vector3();
let frames = 0, gripped = 0;
// Hand-frames past each limit, and folded (the wrist past a right angle either way).
const past: Record<Meas | 'fold', number> = { palm: 0, axis: 0, flex: 0, ext: 0, radial: 0, ulnar: 0, roll: 0, fold: 0 };

// How far hand i's palm is from its grip on the weapon (rig units; V the palm, AX its axis, GA
// the grip's): the gun hand's (or a pair's) grip, the off hand on the rail from the fore-end
// back to the grip (or the scabbard's mouth in Flash Draw). In the torso's space.
function gripOff(h: HeroRec, i: number): number {
  const arm = i ? h.armL : h.armR, hand = h.hand[i];
  const rig = rigOf(h.weapon, h.evo), main = rig.grips.main!, sup = rig.grips.support!;
  const gun = i && h.dual ? h.gun2 : h.gun;
  gun.updateMatrix();
  palmOf(arm.upper, arm.lower, hand, h.shape[i], V, AX);
  if (i === 0 || h.dual) { G.copy(main.p).applyMatrix4(gun.matrix); gripAxis(main, GA).transformDirection(gun.matrix); return V.distanceTo(G); }
  if (h.onSaya > 0.01) { GA.copy(h.axis[i]); return V.distanceTo(h.palm[i]); }
  const rail = sup.slide!;
  F.copy(rail[0]).applyMatrix4(gun.matrix); G.copy(rail[1]).applyMatrix4(gun.matrix);
  line.set(F, G); gripAxis(sup, GA).transformDirection(gun.matrix);
  return line.closestPointToPoint(V, true, C).distanceTo(V);
}

// The self-test: the rifle aimed, its gun hand's palm put on the grip by moving the weapon,
// then 5 mm (world) off it along each axis.
{
  const st = stage(1), sc = B.sceneByName('today-aim-rifle')!;
  play(st, sc, 60, () => {}, 1);
  const h: HeroRec = heroOf(st);
  gripOff(h, 0);
  h.gun.position.add(D.copy(V).sub(G));
  const on = gripOff(h, 0) * S * 1000, off: number[] = [];
  for (const ax of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
    h.gun.position.add(D.set(ax[0], ax[1], ax[2]).multiplyScalar(0.005 / S));
    off.push(gripOff(h, 0) * S * 1000);
    h.gun.position.sub(D);
  }
  const ok = h.grip[0] >= 0.999 && on < 0.01 && off.every((x) => Math.abs(x - 5) < 0.01);
  console.log(`hands: self-test: a palm on its grip ${on.toFixed(2)} mm, 5 mm off ${off.map((x) => x.toFixed(2)).join(', ')} mm${ok ? '' : ' (0 and 5 expected: the measure is wrong)'}`);
  if (!ok) want('self-test', 'the palm measure is wrong', false);
}

for (const sc of B.SCENES) {
  const st = stage(1), rep = sc.tags.includes('report');
  const w: Record<Meas, [number, string]> = Object.fromEntries(MEAS.map((m) => [m, [0, '']])) as never;
  worst.set(sc.name, w);
  const last = [new THREE.Quaternion(), new THREE.Quaternion()], was = [0, 0], wasOn = [false, false];
  let first = true, phase = '', from = 0;
  play(st, sc, 60, (t) => {
    const h: HeroRec = heroOf(st);
    frames++;
    const ph = sc.phaseAt?.(t) ?? '';
    if (ph !== phase) { phase = ph; from = t; }
    const pt = t - from, where = `${sc.name}${ph ? ` ${ph}` : ''} at ${t.toFixed(2)} s`;
    // The taunt's hold: the finger raised above the shoulder by the off hand, the weapon kept in
    // the other. The throw: the grenade in the off hand as it draws back.
    if ((ph === 'taunt' || ph === 'taunt walking') && pt > (h.dual ? 0.8 : 0.62) && pt < 1) {
      want(`${sc.name}, ${ph}, finger`, `the off hand is not raised with the finger (shape ${h.shape[1]}) at ${pt.toFixed(2)} s`, h.shape[1] === Finger && h.palm[1].y > h.armL.upper.position.y + 0.2);
      want(`${sc.name}, ${ph}, weapon`, 'the weapon is not in the gun hand', h.gun.visible && h.grip[0] >= 0.999);
    }
    if (ph === 'throw' && !h.dual && pt > 0.4 && pt < 0.55) want(`${sc.name}, throw`, `no grenade in the off hand at ${pt.toFixed(2)} s`, h.props[PROP_GRENADE].visible && h.shape[1] === Ball);
    const arms = [h.armR, h.armL];
    for (let i = 0; i < 2; i++) {
      const key = `${sc.name}, ${i ? 'off' : 'gun'} hand`, hand = h.hand[i], arm = arms[i];
      want(key + ' chain', 'the arm is broken at the elbow or the wrist', Math.abs(arm.lower.position.y + h.info.upper) < 1e-6 && Math.abs(hand.position.y + h.info.fore) < 1e-6 &&
        Math.abs(arm.lower.position.x) + Math.abs(arm.lower.position.z) + Math.abs(hand.position.x) + Math.abs(hand.position.z) < 1e-6 &&
        [arm.upper, arm.lower, hand].every((o: HeroRec) => Math.abs(o.scale.x - 1) + Math.abs(o.scale.y - 1) + Math.abs(o.scale.z - 1) < 1e-6));
      arm.upper.updateMatrix(); arm.lower.updateMatrix(); hand.updateMatrix();
      // No flip: the hand's turn in the torso's space from one frame to the next, or against the
      // weapon while it holds it in both frames.
      Q.copy(arm.upper.quaternion).multiply(arm.lower.quaternion).multiply(hand.quaternion);
      const on = h.grip[i] >= 0.999 && was[i] >= 0.999;
      if (on) Q.premultiply(GQ.copy(h.held[i]).invert());
      if (on !== wasOn[i]) last[i].copy(Q);
      wasOn[i] = on; was[i] = h.grip[i];
      if (!first) want(key + ' flips', `turns ${(Q.angleTo(last[i]) / DEG).toFixed(0)}° in a frame (${where})`, Q.angleTo(last[i]) < Math.PI / 2);
      last[i].copy(Q);
      if (h.grip[i] < 0.999 || !h.gun.visible) continue;
      gripped++;
      const d = gripOff(h, i);
      const a = Math.acos(Math.min(1, Math.abs(AX.dot(GA))));
      // The wrist: the way from the wrist to the elbow seen from the hand. x is the handle's axis
      // and the thumb's side (the same sign as the solver's dev), the palm faces +z on the left
      // hand and -z on the right. Radial and ulnar are the lean along x; flexion and extension
      // the turn towards the palm or the back, up to 180 where the hand is folded back.
      const hq = hand.quaternion;
      D.set(0, 1, 0).applyQuaternion(TQ.copy(hq).invert());
      const flexA = Math.atan2(i ? D.z : -D.z, D.y), radA = Math.asin(Math.max(-1, Math.min(1, D.x)));
      // The forearm's roll: the hand's twist about the forearm's length against the forearm,
      // whose own twist the elbow's hinge sets.
      const roll = 2 * Math.atan2(hq.y, hq.w);
      const mv: Record<Meas, number> = { palm: d, axis: a, flex: Math.max(0, flexA), ext: Math.max(0, -flexA), radial: Math.max(0, radA), ulnar: Math.max(0, -radA), roll: Math.abs(Math.atan2(Math.sin(roll), Math.cos(roll))) };
      if (Math.abs(flexA) > Math.PI / 2) past.fold++;
      for (const k of MEAS) {
        if (mv[k] > LIMIT[k]) past[k]++;
        if (mv[k] > w[k][0]) w[k] = [mv[k], `${i ? 'off' : 'gun'} hand, ${where}`];
        if (mv[k] > all[k][0]) all[k] = [mv[k], `${i ? 'off' : 'gun'} hand, ${where}`];
        if (!rep) want(`${key} ${k}`, `${k} ${fmt(k, mv[k])} (limit ${fmt(k, LIMIT[k])}) at ${where}`, mv[k] <= LIMIT[k]);
      }
    }
    first = false;
  });
}
function fmt(k: Meas, v: number): string { return k === 'palm' ? `${(v * S * 1000).toFixed(1)} mm` : `${(v / DEG).toFixed(0)}°`; }

// The hand's mesh in every pose it is drawn in, both hands, posed as handRig skins it: printed,
// not failed. Poses: the shapes the weapons hold and the presets; and the fist with the wrist
// bent, as far as the hold lets it (flexion 80, extension 70, radial 25, ulnar 35 degrees) and
// as far as the bench's wrist scenes bend it.
// - stretch: a posed edge's length over its length at rest (the open hand the mesh is bound in);
// - aspect: a posed triangle's longest edge over its shortest height, where that is over 12 and
//   more than 1.5 times its aspect at rest;
// - decal: how far a flat plate's corners (the back panel, the seam, the strap) stand off the
//   piece under them; and how far the knuckle ridge's corners stand off the palm (a solid).
const HH = await load<typeof import('../src/scene/heroHands.ts')>('scene/heroHands.ts');
const HR = await load<typeof import('../src/scene/hero/handRig.ts')>('scene/hero/handRig.ts');
type Worst = { lo: number; hi: [number, string]; aspect: [number, string]; decal: [number, string]; ridge: number };
const GROUPS = ['hand poses', 'wrist in the hold', 'wrist on the bench'] as const;
const mesh = new Map<string, Worst>(GROUPS.map((g) => [g, { lo: 1, hi: [1, ''], aspect: [0, ''], decal: [0, ''], ridge: 0 }]));
{
  const poses: [typeof GROUPS[number], string, Float32Array, [number, number] | null][] = [];
  const solvedP = (f: object) => (f as Record<symbol, { p: Float32Array }>)[Symbol.for('td.hands.solved')]?.p;
  for (const [n, f] of Object.entries(HR.PRESETS)) poses.push(['hand poses', `preset ${n}`, solvedP(f) ?? HH.curlPose(f.curl, f.spread, f.thumb), null]);
  ['grip', 'wide', 'cup', 'open', 'finger', 'ball'].forEach((n, k) => poses.push(['hand poses', `shape ${n}`, solvedP(HR.SHAPES[k])!, null]));
  const fist = solvedP(HR.PRESETS.fist)!;
  for (const [n, fl, ra] of [['flex80', 80, 0], ['ext70', -70, 0], ['radial25', 0, 25], ['ulnar35', 0, -35], ['flex80-ulnar35', 80, -35], ['ext70-radial25', -70, 25]] as const) poses.push(['wrist in the hold', `fist, wrist ${n}`, fist, [fl * DEG, ra * DEG]]);
  for (const [n, fl, ra] of [['flex60', 60, 0], ['ext60', -60, 0], ['ulnar60', 0, -60], ['flex60-ulnar60', 60, -60], ['ext60-radial25', -60, 25]] as const) poses.push(['wrist on the bench', `fist, wrist ${n}`, fist, [fl * DEG, ra * DEG]]);
  const MM = 1000 * HH.HAND_S, A = new THREE.Vector3(), Bv = new THREE.Vector3();
  const aspect = (a: V3, b: V3, c: V3) => {
    const l = Math.max(a.distanceToSquared(b), b.distanceToSquared(c), c.distanceToSquared(a));
    const ar = A.subVectors(b, a).cross(Bv.subVectors(c, a)).length();
    return ar < 1e-14 ? Infinity : l / ar;
  };
  // The distance from p to the nearest of triangles v.
  const tri = new THREE.Triangle(), CP = new THREE.Vector3();
  const toTris = (p: V3, v: V3[]) => { let d = Infinity; for (let i = 0; i < v.length; i += 3) { tri.set(v[i], v[i + 1], v[i + 2]); d = Math.min(d, tri.closestPointToPoint(p, CP).distanceTo(p)); } return d; };
  for (const s of [-1, 1]) {
    const { parts, bone, vb } = HH.handPieces(s, 0xc68a64, 0x3a2414);
    const rest = parts.map((pt) => { const a = pt.geo.getAttribute('position'); return Array.from({ length: a.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(a as never, i)); });
    const bind = HH.handMatrices(s, HH.shapePose(HH.Open), HH.matrices());
    // A corner posed by bone matrices m: on its bone, or shared between a blended piece's two.
    const at = (m: M4[], k: number, i: number, v: V3) => {
      const b = vb[k];
      if (!b) return v.clone().applyMatrix4(m[bone[k]]);
      return v.clone().applyMatrix4(m[b.a]).multiplyScalar(1 - b.w[i]).add(v.clone().applyMatrix4(m[b.b]).multiplyScalar(b.w[i]));
    };
    const R = rest.map((vs, k) => vs.map((v, i) => at(bind, k, i, v)));
    const M = HH.matrices(), BM = HH.matrices(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0);
    for (const [group, name, p, wrist] of poses) {
      const w = mesh.get(group)!, where = `${s < 0 ? 'right' : 'left'} hand, ${name}`;
      HH.handMatrices(s, p, M);
      for (let b = 0; b < HH.BONES; b++) BM[b].copy(bind[b]).invert().premultiply(M[b]);
      // The cuff's top on the forearm (handRig holdCuff): turned back by the wrist's bend.
      if (wrist) { Q.setFromEuler(new THREE.Euler(wrist[0], 0, wrist[1])); BM[HH.FORE_B].makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(U, U.clone().applyQuaternion(Q.clone().invert()))); }
      const P = R.map((vs, k) => vs.map((v, i) => at(BM, k, i, v)));
      P.forEach((vs, k) => {
        for (let i = 0; i < vs.length; i += 3) {
          for (let e = 0; e < 3; e++) {
            const r = R[k][i + e].distanceTo(R[k][i + (e + 1) % 3]), q = vs[i + e].distanceTo(vs[i + (e + 1) % 3]);
            if (r < 1e-7) continue;
            if (q / r > w.hi[0]) w.hi = [q / r, `${where}, piece ${k}`];
            w.lo = Math.min(w.lo, q / r);
          }
          const a = aspect(vs[i], vs[i + 1], vs[i + 2]), a0 = aspect(R[k][i], R[k][i + 1], R[k][i + 2]);
          const over = a > 12 && a > 1.5 * a0 ? a : 0;
          if (over > w.aspect[0]) w.aspect = [over, `${where}, piece ${k} (at rest ${a0.toFixed(1)})`];
        }
      });
      // The plates on what they lie on: the panel and the seam on the palm (2), the strap on the
      // cuff (0); the ridge (4) on the palm.
      for (const [k, on] of [[3, 2], [5, 2], [1, 0], [4, 2]] as const) {
        for (const v of P[k]) {
          const d = toTris(v, P[on]) * MM;
          if (k === 4) w.ridge = Math.max(w.ridge, d); else if (d > w.decal[0]) w.decal = [d, `${where}, piece ${k}`];
        }
      }
    }
  }
}
for (const [g, w] of mesh) {
  console.log(`hands: mesh, ${g}: edge stretch ${w.lo.toFixed(2)} to ${w.hi[0].toFixed(2)} (limits 0.4, 1.6; worst ${w.hi[1] || 'none'}); triangle aspect over 12 and 1.5x its rest ${w.aspect[0] ? `${w.aspect[0].toFixed(1)} (${w.aspect[1]})` : 'none'}; decal corners off their surface ${w.decal[0].toFixed(2)} mm (limit 1.5; ${w.decal[1]}); knuckle ridge corners ${w.ridge.toFixed(1)} mm off the palm`);
}

for (const [k, v] of fails) console.error(`hands: ${k}: ${v}`);
if (report) {
  console.log(`hands: ${frames} frames, ${gripped} hands holding; the worst per scene (limits ${MEAS.map((k) => `${k} ${fmt(k, LIMIT[k])}`).join(', ')}):`);
  for (const [n, w] of worst) console.log(`  ${n}: ${MEAS.map((k) => `${k} ${fmt(k, w[k][0])}`).join(', ')}`);
  for (const k of MEAS) console.log(`  worst ${k} ${fmt(k, all[k][0])}: ${all[k][1]}`);
}
// The ratchet: the worst palm and axis and the hand-frames past them, and the folded wrists.
// The wrist's angles are printed and not held: their counts follow how many scenes run.
const HELD: (Meas | 'fold')[] = ['palm', 'axis', 'fold'];
const NAME: Record<Meas | 'fold', string> = { palm: 'palm', axis: 'axis', flex: 'wrist flexion', ext: 'wrist extension', radial: 'wrist radial', ulnar: 'wrist ulnar', roll: 'forearm roll', fold: 'wrist folded' };
const held = [
  ...MEAS.filter((k) => HELD.includes(k)).map((k) => k === 'palm' ? m('all worst palm', all.palm[0] * S * 1000, 'mm', MM) : m(`all worst ${NAME[k]}`, all[k][0] / DEG, '°', TDEG)),
  ...HELD.map((k) => m(`all frames past ${NAME[k]}${k === 'fold' ? ' 90°' : ` ${fmt(k as Meas, LIMIT[k as Meas])}`}`, past[k], '', COUNT)),
];
bad += ratchet('hands', held, true);
if (report) console.log(`  hand-frames past the limits: ${(Object.keys(past) as (Meas | 'fold')[]).map((k) => `${NAME[k]} ${past[k]}`).join(', ')}`);
if (bad) { console.error(`hands: ${bad} failures`); process.exit(1); }
console.log(`hands: ok, ${frames} frames (${gripped} hands holding); measured on scenes tagged report: worst palm ${fmt('palm', all.palm[0])}, axis ${fmt('axis', all.axis[0])}, wrist flexion ${fmt('flex', all.flex[0])}, extension ${fmt('ext', all.ext[0])}, radial ${fmt('radial', all.radial[0])}, ulnar ${fmt('ulnar', all.ulnar[0])}, forearm roll ${fmt('roll', all.roll[0])}`);
