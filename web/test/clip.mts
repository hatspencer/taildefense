// What goes through what on a survivor (src/scene/hero/clip.ts): every bench scene played on the
// real meshes at 60 Hz (scenes tagged `transition` also at 30 and 144), and in every frame how
// deep a hand goes into what it holds and into the rest, a forearm into a weapon, a weapon into
// the body, a sole into the ground. Reports the worst of each pair with its scene, frame and
// time; fails past the limits (clip.ts LIMIT) except in scenes tagged `report`, which today's
// motion is. Every scene, `report` or not, is held to the baseline (baseline.mts): its worst of
// each pair, and the worst of each over the quick list. Run by `npm run check` on the quick list.
//
//   node test/clip.mts            the quick list
//   node test/clip.mts --full     every scene, with the table
//   node test/clip.mts --scene today-katana   the scenes whose name starts so
//   node test/clip.mts --table    also the worst of each pair per scene, in mm, one row a scene
import { C, THREE, clipBody, heroOf, pick, play, stage } from './benchrun.mts';
import { MM, m, ratchet } from './baseline.mts';
import { load } from './bundle.mts';

type Pair = import('../src/scene/hero/clip.ts').Pair;
const QUICK = ['today-gun3-evo0', 'today-katana-evo0', 'today-crowbar', 'today-walk-rifle'];

// The harness itself: 10 cm cubes 1, 4 and 7 mm into each other and apart, a torus (not
// convex) round a rod it does not touch and one inside its tube (its edges 5 to 10 mm from the
// faces), a plate into a cube (and none into it). Then the whole measure on a body of cubes: a
// hand 3 mm into the weapon it holds, a sole 6 mm under the ground, and the same body clear.
{
  const U = await load<typeof import('../src/scene/util.ts')>('scene/util.ts');
  const mesh = (parts: import('../src/scene/util.ts').Part[], x = 0) => { const m = new THREE.Mesh(U.merge(parts)); m.position.x = x; m.updateMatrixWorld(); return m as never; };
  const cube = () => [U.part(U.box(0.1, 0.1, 0.1), 0)];
  const d = (a: never, b: never) => C.pairDepth(a, b, C.STEP, { d: 0, at: new THREE.Vector3() }).d;
  const ring = mesh([U.part(U.torus(0.05, 0.01, 8, 16), 0)]);
  const checks: [string, number, number, number?][] = [
    ['cubes 1 mm into each other', d(mesh(cube()), mesh(cube(), 0.099)), 0.001],
    ['cubes 4 mm into each other', d(mesh(cube()), mesh(cube(), 0.096)), 0.004],
    ['cubes 7 mm into each other', d(mesh(cube()), mesh(cube(), 0.093)), 0.007],
    ['cubes apart', d(mesh(cube()), mesh(cube(), 0.11)), 0],
    ['a thin rod through a ring', d(ring, mesh([U.part(U.box(0.01, 0.01, 0.3), 0)])), 0],
    ['a rod in a ring\'s tube', d(ring, mesh([U.part(U.box(0.006, 0.3, 0.006), 0)], 0.05)), 0.005, 0.01],
    ['a plate through a cube', d(mesh([U.part(U.box(0.2, 0.2, 0.0), 0)]), mesh(cube())), 0.048],
  ];
  // A body of 4 cm cubes: the right hand holding the weapon 3 mm into it, the left hand, the
  // forearms and the body far off; the feet 6 mm under the ground or 1 cm over it.
  const body = (into: number, sole: number) => {
    const root = new THREE.Group(), g = (x: number, y: number, z: number, parts = 1) => {
      const o = new THREE.Group();
      o.position.set(x, y, z);
      for (let i = 0; i < parts; i++) o.add(new THREE.Mesh(U.merge([U.part(U.box(0.04, 0.04, 0.04), 0)])));
      root.add(o);
      return o;
    };
    const b: import('../src/scene/hero/clip.ts').ClipBody = {
      hands: [g(0, 1, 0), g(0, 1, 1)], fores: [g(0, 1.5, 0), g(0, 1.5, 1)], weapons: [g(0.04 - into, 1, 0)], inHand: [0, -1],
      torso: g(2, 1, 0), head: g(2, 2, 0), thighs: [g(3, 1, 0)], shins: [g(4, 1, 0)], feet: [g(5, 0.02 - sole, 0), g(5, 0.02 - sole, 1)],
    };
    root.updateMatrixWorld(true);
    const out = C.measure(b, C.hits());
    return Object.fromEntries(C.PAIRS.map((k) => [k, out[k].d])) as Record<string, number>;
  };
  const deep = body(0.003, 0.006), clear = body(-0.01, -0.01);
  checks.push(['measure: a hand 3 mm into the weapon it holds', deep['hand-held'], 0.003]);
  checks.push(['measure: a sole 6 mm under the ground', deep['foot-ground'], 0.006]);
  for (const k of C.PAIRS) if (k !== 'hand-held' && k !== 'foot-ground') checks.push([`measure: ${k} beside them`, deep[k], 0]);
  for (const k of C.PAIRS) checks.push([`measure: ${k} with all clear`, clear[k], 0]);
  // Each to within 1 mm (the plate 1.5), and 0 exactly for none; or in [lo, hi].
  let n = 0;
  for (const [what, got, lo, hi] of checks) {
    n++;
    if (hi === undefined ? (lo === 0 ? got === 0 : Math.abs(got - lo) <= (what.startsWith('a plate') ? 0.0015 : 0.001)) : got >= lo && got <= hi) continue;
    console.log(`clip: the harness: ${what}: ${(got * 1000).toFixed(1)} mm, ${(lo * 1000).toFixed(1)}${hi ? ` to ${(hi * 1000).toFixed(1)}` : ''} expected`);
    process.exitCode = 1;
  }
  console.log(`clip: self-test: ${n} cases; 1, 4, 7 mm cubes ${checks.slice(0, 3).map((c) => (c[1] * 1000).toFixed(2)).join(', ')} mm; measure: hand-held ${(deep['hand-held'] * 1000).toFixed(2)} mm (3), foot-ground ${(deep['foot-ground'] * 1000).toFixed(2)} mm (6), all clear ${Math.max(...Object.values(clear))} mm`);
}
const start = performance.now();
const scenes = pick(QUICK);
const worst = new Map<Pair, { d: number; where: string }>();
const perScene: string[] = [], table: string[] = [];
const held: import('./baseline.mts').Measure[] = [];
let bad = 0, frames = 0;
for (const sc of scenes) {
  for (const hz of sc.tags.includes('transition') ? [60, 30, 144] : [60]) {
    const s = stage(1), out = C.hits(), mine = new Map<Pair, { d: number; where: string }>();
    play(s, sc, hz, (t, f) => {
      const h = heroOf(s);
      frames++;
      C.measure(clipBody(h), out);
      const lying = h.down || h.downAmt > 0.01 || s.players[0].held || s.players[0].airborne;
      for (const k of C.PAIRS) {
        if ((k === 'weapon-body' || k === 'foot-ground') && lying) continue;
        const d = out[k].d;
        if (d <= (mine.get(k)?.d ?? 0)) continue;
        mine.set(k, { d, where: `${sc.name} @${hz} Hz frame ${f} t ${t.toFixed(3)}${sc.phaseAt ? ` (${sc.phaseAt(t)})` : ''}` });
      }
    });
    const id = `${sc.name}@${hz}`;
    for (const k of C.PAIRS) held.push(m(`${id} ${k}`, (mine.get(k)?.d ?? 0) * 1000, 'mm', MM));
    table.push(`  ${id.padEnd(34)}${C.PAIRS.map((k) => ((mine.get(k)?.d ?? 0) * 1000).toFixed(1).padStart(12)).join('')}`);
    const over = [...mine].filter(([k, v]) => v.d > C.LIMIT[k]);
    if (over.length) {
      perScene.push(`  ${sc.name} @${hz}: ${over.map(([k, v]) => `${k} ${(v.d * 1000).toFixed(1)} mm`).join(', ')}`);
      if (!sc.tags.includes('report')) bad += over.length;
    }
    for (const [k, v] of mine) if (v.d > (worst.get(k)?.d ?? 0)) worst.set(k, v);
  }
}
const secs = (performance.now() - start) / 1000;
console.log(`clip: ${scenes.length} scenes, ${frames} frames in ${secs.toFixed(1)} s; worst per pair (limit):`);
for (const k of C.PAIRS) {
  const w = worst.get(k);
  console.log(`  ${k.padEnd(12)} ${w ? `${(w.d * 1000).toFixed(1).padStart(6)} mm` : '     0 mm'} (${(C.LIMIT[k] * 1000).toFixed(0)})${w ? `  ${w.where}` : ''}`);
}
if (perScene.length) console.log(`clip: past a limit (scenes tagged report are measured, not failed):\n${perScene.join('\n')}`);
if (process.argv.includes('--table') || process.argv.includes('--full')) {
  console.log(`clip: the worst of each pair per scene, mm:\n  ${'scene@Hz'.padEnd(34)}${C.PAIRS.map((k) => k.padStart(12)).join('')}`);
  console.log(table.join('\n'));
}
for (const k of C.PAIRS) held.push(m(`all ${k}`, (worst.get(k)?.d ?? 0) * 1000, 'mm', MM));
const quick = !process.argv.includes('--full') && !process.argv.includes('--scene');
bad += ratchet('clip', held, quick);
if (bad) { console.log(`clip: ${bad} failed`); process.exit(1); }
console.log('clip: ok');
