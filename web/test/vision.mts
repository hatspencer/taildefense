// What a survivor sees on the page (src/sight.ts, which src/vision.ts lights the map by), day
// and night, against the host's sight and cone (internal/game/discover.go; its
// TestDayInTheBreaks, TestWhatIsInSightAtNight and TestBrutalFlashlight try the same cases):
// on hard and brutal every break is day, DAY_SIGHT (12) all round with no flashlight and the
// rifle's scope doubling it; a wave is night, hard's pool of 7 (14 with the scope) and brutal's
// of 3 with an 11 tile beam (22 with the scope). A creep shows on the page exactly where the
// host's shot can find it, so the two must agree. Run by `npm run check`.
import { DAY_SIGHT, RIFLE_SIGHT, survivorSight } from '../src/sight.ts';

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

if (bad) process.exit(1);
console.log('vision: ok');
