// What a survivor sees on the page (src/sight.ts, which src/vision.ts lights the map by), day
// and night, against the host's sight and cone (internal/game/discover.go; its
// TestDayInTheBreaks, TestWhatIsInSightAtNight and TestBrutalFlashlight try the same cases):
// on hard and brutal every break is day, DAY_SIGHT (12) all round with no flashlight and the
// rifle's scope doubling it; a wave is night, hard's pool of 7 (14 with the scope) and brutal's
// of 3 with an 11 tile beam (22 with the scope). A creep shows on the page exactly where the
// host's shot can find it, so the two must agree. Run by `npm run check`.
import { DAY_SIGHT, dropHeliAt, HUEY_LIGHT, RIFLE_SIGHT, survivorSight } from '../src/sight.ts';
import { load } from './bundle.mts';

let bad = 0;
function want(what: string, got: { all: number; beam: number }, all: number, beam: number): void {
  if (got.all !== all || got.beam !== beam) { bad++; console.error(`vision: ${what}: got ${JSON.stringify(got)}, want all ${all} beam ${beam}`); }
}

const HARD = [7, 0] as const, BRUTAL = [3, 11] as const;
for (const [name, [dark, cone]] of [['hard', HARD], ['brutal', BRUTAL]] as const) {
  // By day (a break, night false): day sight all round, no beam, the scope doubling it.
  want(`${name} by day`, survivorSight(dark, cone, false, false, false), DAY_SIGHT, 0);
  want(`${name} by day with a rifle`, survivorSight(dark, cone, false, false, true), DAY_SIGHT * RIFLE_SIGHT, 0);
  // Goggles: day sight at night too, no beam.
  want(`${name} at night in goggles`, survivorSight(dark, cone, true, true, false), DAY_SIGHT, 0);
  want(`${name} at night in goggles with a rifle`, survivorSight(dark, cone, true, true, true), DAY_SIGHT * RIFLE_SIGHT, 0);
}
// At night: hard's pool, doubled by the scope; brutal's pool and beam, the scope on the beam.
want('hard at night', survivorSight(...HARD, true, false, false), 7, 0);
want('hard at night with a rifle', survivorSight(...HARD, true, false, true), 14, 0);
want('brutal at night', survivorSight(...BRUTAL, true, false, false), 3, 11);
want('brutal at night with a rifle', survivorSight(...BRUTAL, true, false, true), 3, 22);
// Easy and normal have no night: a wave is seen as a break is.
want('no night, in a wave', survivorSight(0, 0, true, false, false), DAY_SIGHT, 0);
want('no night, with a rifle', survivorSight(0, 0, true, false, true), DAY_SIGHT * RIFLE_SIGHT, 0);

// A Huey's searchlight at dusk (discover.go's hueyLights; its TestHueyLightsAtNight tries the
// same cases): HUEY_LIGHT (8, the host's hueyLight) round the ground under a supply drop's
// Huey as it flies in and over the zone, and under the evac's once in sight, on the pad and
// lifting off; never by day, and not inside a walled room under it.
function at(what: string, got: [number, number], x: number): void {
  if (Math.abs(got[0] - x) > 1e-9 || got[1] !== 100) { bad++; console.error(`vision: ${what}: the Huey at ${got}, want ${x},100`); }
}
at('a drop over the zone', dropHeliAt(140, 100, 100, 100, 1, 14), 100);
at('a drop just called', dropHeliAt(140, 100, 100, 100, 14, 14), 140);
// Half way to the hover it has come three quarters of the way: it slows into the hover.
at('a drop half way in', dropHeliAt(140, 100, 100, 100, 8.5, 14), 110);
if (HUEY_LIGHT !== 8) { bad++; console.error(`vision: HUEY_LIGHT ${HUEY_LIGHT}, the host's hueyLight is 8`); }

const { Vision } = await load<typeof import('../src/vision.ts')>('vision.ts');
const { Frame } = await load<typeof import('../src/protocol.ts')>('protocol.ts');
const W = 200, H = 200, X = 100.5, Y = 100.5, HOUSE = 0;
// A house of 6 by 6 west of the spot, its room 4 by 4 inside the walls, within the light.
const wd = {
  w: W, h: H, you: 0, dark: 7, buildRadius: 10, structs: [],
  sites: [{ kind: HOUSE, x: 92, y: 98, w: 6, h: 6 }],
  evac: { pad: { x: 20, y: 20 }, half: 3, reach: 4, board: 1, inbound: 60, flight: 16, settle: 3, wait: 90, last: 10, depart: 10, climb: 2.5 },
} as unknown as ConstructorParameters<typeof Vision>[2];
function sight(what: string, f: InstanceType<typeof Frame>, dusk: boolean, lit: boolean): void {
  const v = new Vision(W, H, wd);
  v.update(f, wd, false, dusk, dusk);
  for (const [dx, dy, on] of [[0, 0, lit], [7, 0, lit], [0, -7, lit], [9, 0, false], [0, 9, false]] as const) {
    if (v.sees(X + dx, Y + dy) !== on) { bad++; console.error(`vision: ${what}: ${dx},${dy} from under the Huey in sight ${!on}`); }
  }
  // The house's room is dark to the light from outside; its own walls are not.
  if (lit && (v.sees(95, 101) || !v.sees(97.5, 101))) { bad++; console.error(`vision: ${what}: the light went past the house's walls, or not to them`); }
}
const drop = (left: number) => {
  const f = new Frame();
  f.nEffects = 1; f.eKind[0] = 4; f.eX0[0] = X + 40; f.eY0[0] = Y; f.eX[0] = X; f.eY[0] = Y; f.eLeft[0] = left; f.eTotal[0] = 140;
  return f;
};
sight('a supply Huey over the zone at night', drop(10), true, true);
sight('a supply Huey over the zone by day', drop(10), false, false);
const evac = (st: number, left: number) => {
  const f = new Frame();
  f.evac = st; f.evacLeft = left; f.evacX = X; f.evacY = Y; f.evacAlt = 1;
  return f;
};
// EvacStage: Inbound 1, Landed 2, Departing 3, Gone 4.
sight('the evac Huey not yet in sight', evac(1, 17), true, false);
sight('the evac Huey flying in', evac(1, 15), true, true);
sight('the evac Huey on the pad', evac(2, 30), true, true);
sight('the evac Huey lifting off', evac(3, 5), true, true);
sight('the evac Huey gone', evac(4, 0), true, false);
sight('the evac Huey on the pad by day', evac(2, 30), false, false);

if (bad) process.exit(1);
console.log('vision: ok');
