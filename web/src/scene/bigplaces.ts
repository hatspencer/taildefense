import { type Part } from './util';
// The scrapyard's (43 to 46) are scrapyard.ts's.
export { carStackProp, craneProp, scrapyardProp, yardOfficeProp } from './scrapyard';

// The deck's later big places (internal/game/bigsites.go): their models are scrapyard.ts,
// fairground.ts and sawmill.ts; this file hands loot.ts their props.
//
// Built in tiles (scale 1 in loot.ts PROPS), standing on y = 0, facing +x (the site's yaw),
// centred on the site's spot. Each part is solid as a box of half length (along +x) by half
// width (along z) (internal/game/wreck.go wreckHalf). The half sizes below, half length by half
// width; a yard's size is whole tiles:
//   43 SiteScrapyard   the yard, 13 x 11 tiles along and across its yaw: not solid, never
//                      searched; its gate faces +x. The site's w, h is its ground on the map.
//   44 SiteCrane       scenery, 1.2 x 1.2. Its car hulk hangs 3 tiles out along +x; searched
//                      means dropped, the hulk on the ground there.
//   45 SiteCarStack    lootable, 1.6 x 0.9, three or four a yard.
//   46 SiteYardOffice  lootable, 1.4 x 1.0.
//   47 SiteFairground  the midway, 14 x 10, as the scrapyard's yard; its gate faces east or
//                      west only.
//   48 SiteFerrisWheel scenery, 2.4 x 0.8: the wheel stands along x, thin in z; its yaw is
//                      always 0 on the map, its face to the camera.
//   49 SiteCarousel    scenery, round, 1.6 across its middle.
//   50 SiteBooth       lootable, 0.7 x 1.0, three or four a fair, its counter at +x.
//   51 SiteFairGen     the fair's generator, a switch, 0.6 x 0.5: searched means running, the
//                      midway lit (every part of the fair's yard).
//   52 SiteSawmill     the yard, 13 x 9, as the scrapyard's.
//   53 SiteMillShed    lootable, 2.0 x 1.2.
//   54 SiteToolShed    lootable, 0.8 x 0.7.
//   55 SiteLogPile     scenery, 1.6 x 0.8: searched means let go, its logs spread down its
//                      lane, 1.6 wide and 8 long from its front along +x.

// The fair's (47 to 51) are fairground.ts's, laid by its FairSites, lit by the generator.
export function fairgroundProp(_open: boolean): Part[] { return []; }

export const ferrisWheelProp = fairgroundProp, carouselProp = fairgroundProp, boothProp = fairgroundProp, fairGenProp = fairgroundProp;

// The sawmill's (sawmill.ts).
export { logPileProp, millShedProp, sawmillProp, toolShedProp } from './sawmill';
