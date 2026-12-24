// A survivor standing still is calm: no elbow, hand or weapon swings out and back again and
// again. An arm's solve that reads its own last answer can chase it for ever (the crowbar's free
// arm did, four times a second), which no single frame shows as a pop, so fluid.mts passes it.
// Every weapon, pair and evolution stands side by side on one stage, each archetype among them,
// at 30, 60 and 144 Hz and with uneven frame times. A point's path in the torso's space is
// measured by its reversals: turns back of more than SWING within QUICK of the last one. Run by
// `npm run check`.
// Self-test first: a 4 Hz swing of 10 mm is counted, the idle's own slow sway is not.
//
//   node test/still.mts            the check
//   node test/still.mts report     each point's reversals, also firing, walking and running
//   ... --secs N                   for N seconds a run
import { B, P, THREE, heroOf, stage, type HeroRec } from './benchrun.mts';

const S = 1.15;                    // the survivor's group scale: the rig's units to metres
const SWING = 0.003, QUICK = 0.5;  // m, s
const SETTLE = 2;                  // s: the stance and the first grips taken
const report = process.argv.includes('report');
const at = process.argv.indexOf('--secs'), SECS = at > 0 ? +process.argv[at + 1] : 6;
// The reversals a point may make in a run, one a second: the katana gives way to the arms' reach
// with a nod of about 10 mm as the slow sway crosses it, 0.6 a second. A chasing arm makes 6 to 8.
const MOST = SECS;
let bad = 0;

// The reversals along one axis, fed a frame at a time.
class Turns {
  n = 0; swing = 0; time = 0;
  private lo = NaN; private hi = NaN; private tLo = 0; private tHi = 0; private dir = 0;
  // A turn counts once the point has come back by SWING from its last extreme.
  add(x: number, t: number): void {
    if (Number.isNaN(this.lo)) { this.lo = this.hi = x; this.tLo = this.tHi = t; return; }
    if (x > this.hi) { this.hi = x; this.tHi = t; }
    if (x < this.lo) { this.lo = x; this.tLo = t; }
    if (this.dir >= 0 && this.hi - x > SWING) { this.turn(this.dir, this.tHi - this.tLo); this.dir = -1; this.lo = x; this.tLo = t; }
    else if (this.dir <= 0 && x - this.lo > SWING) { this.turn(this.dir, this.tLo - this.tHi); this.dir = 1; this.hi = x; this.tHi = t; }
  }
  private turn(dir: number, dt: number): void {
    if (dir !== 0 && dt > 0 && dt < QUICK) { this.n++; this.swing = Math.max(this.swing, this.hi - this.lo); this.time += dt; }
  }
}

{
  const turns = (amp: number, hz: number) => { const s = new Turns(); for (let f = 0; f < 360; f++) s.add(amp / 2 * Math.sin(2 * Math.PI * hz * f / 60), f / 60); return s; };
  const fast = turns(0.01, 4), slow = turns(0.03, 0.3), small = turns(0.002, 4);
  const ok = fast.n >= 45 && fast.n <= 48 && Math.abs(fast.swing - 0.01) < 0.0005 && slow.n === 0 && small.n === 0;
  console.log(`still: self-test: 10 mm at 4 Hz for 6 s ${fast.n} reversals of ${(fast.swing * 1000).toFixed(1)} mm, a slow sway ${slow.n}, 2 mm ${small.n}${ok ? '' : ' (about 47 of 10, 0 and 0 expected: the measure is wrong)'}`);
  if (!ok) bad++;
}

interface Kit { name: string; weapon: number; evo?: number; owned?: number }
const NAMES = ['pistol', 'shotgun', 'smg', 'rifle', 'minigun', 'launcher', 'crowbar', 'katana', 'greatsword'];
const KITS: Kit[] = NAMES.flatMap((name, weapon) => [0, 1, 2].map((evo) => ({ name: evo ? `${name} evo ${evo}` : name, weapon, evo })));
KITS.push({ name: 'pistol pair', weapon: 0, owned: P.OWNED_DUAL }, { name: 'smg pair', weapon: P.SMG, owned: P.OWNED_DUAL_SMG },
  { name: 'katana pair', weapon: P.KATANA, owned: P.OWNED_DUAL_KATANA }, { name: 'greatsword tempered', weapon: P.GREAT, owned: P.OWNED_TEMPERED });

type Move = 'idle' | 'firing' | 'walk' | 'run';
const POINTS = ['right elbow', 'left elbow', 'right hand', 'left hand', 'weapon', 'weapon tip', 'second weapon'];
const V = new THREE.Vector3();
let rnd = 12345;
const rand = () => { rnd = (rnd * 1103515245 + 12345) & 0x7fffffff; return rnd / 0x7fffffff; };

// Every kit standing (or firing, walking slowly or running) for SECS at hz, frame times uneven by jitter;
// hurt: low on health.
function run(move: Move, hz: number, jitter: number, hurt = false): void {
  const st = stage(KITS.length), end = SETTLE + SECS;
  const all = KITS.map(() => POINTS.map(() => [new Turns(), new Turns(), new Turns()]));
  for (let t = 0; t < end;) {
    const dt = (1 + jitter * (rand() - 0.5)) / hz;
    t += dt;
    KITS.forEach((k, i) => {
      const p = st.players[i];
      B.benchFrame(p, { ...B.SCENES[0], kit: { ...k, look: ((B.BENCH_LOOK & ~15) | i % 10) >>> 0 }, set: (q, u) => {
        q.aim = 0.4; q.maxHp = 100; q.hp = hurt ? 10 : 100;
        if (move === 'firing') q.flags |= P.PF_FIRING;
        if (move === 'walk' || move === 'run') { q.flags |= P.PF_MOVING; q.x = 10 + u * (move === 'run' ? 6 : 1.2); }
      } }, t, i);
      p.y += i * 3;
      st.game.prx[i] = p.x; st.game.pry[i] = p.y; st.game.paim[i] = p.aim;
    });
    st.now += dt * 1000;
    st.heroes.update(st.game as never, st.now, dt);
    if (t < SETTLE) continue;
    KITS.forEach((_, i) => {
      const h: HeroRec = heroOf(st, i);
      h.group.updateWorldMatrix(true, true);
      [h.armR.lower, h.armL.lower, h.hand[0], h.hand[1], h.gun, h.gun, h.gun2].forEach((o, j) => {
        if (j === 6 && !h.dual) return;
        h.torso.worldToLocal(j === 5 ? o.localToWorld(V.set(0.5, 0, 0)) : o.getWorldPosition(V)).multiplyScalar(S);
        all[i][j][0].add(V.x, t); all[i][j][1].add(V.y, t); all[i][j][2].add(V.z, t);
      });
    });
  }
  const where = `${hurt ? 'hurt, ' : ''}${move} at ${hz} Hz${jitter ? ', uneven frames' : ''}`;
  let calm = true;
  all.forEach((pts, i) => pts.forEach((ax, j) => {
    const w = ax.reduce((a, b) => (b.n > a.n ? b : a));
    if (w.n <= (report ? 0 : MOST)) return;
    calm = false;
    const line = `still: ${KITS[i].name}, ${where}: ${POINTS[j]} ${w.n} reversals in ${SECS} s, up to ${(w.swing * 1000).toFixed(0)} mm, ${(w.time / w.n).toFixed(2)} s apart`;
    if (move === 'idle' && w.n > MOST) { bad++; console.error(line); } else console.log(line);
  }));
  if (report && calm) console.log(`still: ${where}: nothing turns back`);
}

const RATES: [number, number][] = [[30, 0], [60, 0], [144, 0], [60, 0.5]];
for (const [hz, j] of RATES) run('idle', hz, j);
run('idle', 60, 0, true);   // hunched over, breathing faster
if (report) for (const move of ['firing', 'walk', 'run'] as const) run(move, 60, 0);
if (bad) process.exit(1);
if (!report) console.log(`still: ${KITS.length} kits stand calm for ${SECS} s at 30, 60 and 144 Hz and with uneven frames, and hurt`);
