// How far a survivor sees, as the host's sight and cone (internal/game/discover.go): the one
// rule the page's vision (vision.ts) and the fog's haze (scene/fow.ts) both go by, kept apart
// from the wire's types so a test can load it. Keep it in step with discover.go: a creep shows
// on the page exactly where the host's shot can find it.

// How much further a survivor with a rifle in hand sees: the host's rifleSight.
export const RIFLE_SIGHT = 2;
// How far a survivor sees by day, and at night in night vision goggles: discover.go's daySight.
export const DAY_SIGHT = 12;
// Half the flashlight's beam, in radians: discover.go's flashCone.
export const FLASH_CONE = 0.45;

// How far round the ground under it a Huey's searchlight lights at dusk, in tiles (world.ts,
// fow.ts). Only a look: it puts nothing in sight and finds no ground (vision.ts, discover.go).
export const HUEY_LIGHT = 8;

// What a living survivor sees, before the weather shortens it: all, the radius all round;
// beam, how far their flashlight reaches down their aim, 0 for none.
export interface Sight { all: number; beam: number }

// sight is survivor sight on a difficulty whose night sight is dark (0: none) and flashlight
// cone (brutal's), night or day now (World.Night: on hard and brutal every break is day). By
// day, or in goggles, DAY_SIGHT all round and no beam; at night the pool, and brutal's beam.
// The rifle's scope doubles the sight all round, or with a beam, the beam.
export function survivorSight(dark: number, cone: number, night: boolean, goggles: boolean, rifle: boolean): Sight {
  const day = goggles || !night || !dark;
  const all = day ? DAY_SIGHT : dark, beam = day ? 0 : cone;
  const scope = rifle ? RIFLE_SIGHT : 1;
  return beam ? { all, beam: beam * scope } : { all: all * scope, beam: 0 };
}
