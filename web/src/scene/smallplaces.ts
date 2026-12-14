import { survivorCampModel } from './survivorcamp';
import { type Part } from './util';
import { boathouse } from './boathouse';

// The deck's small places (internal/game/smallsites.go): their models are boathouse.ts,
// survivorcamp.ts and watertower.ts; this file hands loot.ts their props, which it registers
// in PROPS under their kinds' slots (protocol.ts PROP 38 to 41).
//
// Built in tiles (scale 1 in loot.ts PROPS), standing on y = 0, facing +x (the site's yaw),
// centred on the site's spot. The host makes each solid as a box of half length (along +x) by
// half width (along z) in tiles (internal/game/wreck.go wreckHalf); a model keeps its solid
// body inside it, and what reaches past it is looks only:
//   38 SiteBoathouse     lootable, 1.5 x 1.1. Its front (+x) stands on a lake's shore line;
//                        the jetty runs out from it over the water, up to 4 tiles, view only.
//   39 SiteSurvivorCamp  lootable, 1.3 x 1.0: the supply tent. Its barricade ring, the other
//                        tents, the campfire and the pickup are dressing within CAMP_RING (6)
//                        tiles round it, on open grass the host keeps clear of other sites.
//   40 SiteWaterTower    scenery, 1.0 x 1.0: a steel tank on four legs, the legs at the box's
//                        corners; the tank may overhang a little.
//   41 SitePumpHut       lootable, 0.7 x 0.6: a small hut 1 to 2 tiles from its tower's box,
//                        its door on +x, away from the tower.
// Open is searched.

export function boathouseProp(open: boolean): Part[] { return boathouse(open); }

// The survivors' camp, its tent and the ring round it: survivorcamp.ts.
export const survivorCampProp = survivorCampModel;

// The water tower and the pump hut are built in watertower.ts.
export { pumpHutProp, waterTowerProp } from './watertower';
