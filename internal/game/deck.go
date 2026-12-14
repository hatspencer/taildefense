package game

import "math/rand/v2"

// The place deck: a map no longer holds every one-off place. It draws its big places, and the
// kinds of its small ones, from a deck of cards, from a generator of its own seeded off the map
// seed, so the draw changes nothing else that is rolled. A card not drawn leaves nothing behind:
// no tiles cut, no site, no guards, no pumps or engines. The church, the shrine, the
// checkpoint, the outposts, the military base and the rest of the expanse are on every map.

// BigCard is one of the deck's big places.
type BigCard uint8

const (
	CardPlane      BigCard = iota // the crashed plane and its engines (plane.go)
	CardCemetery                  // the cemetery (landmarks.go)
	CardCamp                      // the quarantine camp (landmarks.go)
	CardStation                   // the gas station and its pumps (station.go)
	CardScrapyard                 // the scrapyard: its crane, car stacks and office (bigsites.go)
	CardFairground                // the fairground: its rides, booths and generator
	CardSawmill                   // the sawmill: its sheds and log pile
	NumBigCards
)

// SmallCard is one of the deck's kinds of small place (smallsites.go).
type SmallCard uint8

const (
	CardBoathouse    SmallCard = iota // boathouses on the lakes' shores
	CardSurvivorCamp                  // survivors' camps in open country
	CardWaterTower                    // water towers with their pump huts
	NumSmallCards
)

// bigDraw is how many of the big cards a map draws, and smallDraw how many kinds of small place.
const (
	bigDraw   = 5
	smallDraw = 2
)

// bigSites is the site kind each big card lays as its main site: one a map that drew it.
var bigSites = [NumBigCards]SiteKind{CardPlane: SitePlane, CardCemetery: SiteCemetery, CardCamp: SiteCamp, CardStation: SiteStation,
	CardScrapyard: SiteScrapyard, CardFairground: SiteFairground, CardSawmill: SiteSawmill}

// bigParts is the other site kinds each big card lays round its main site.
var bigParts = [NumBigCards][]SiteKind{
	CardPlane:      {SiteTank},
	CardStation:    {SitePump},
	CardScrapyard:  {SiteCrane, SiteCarStack, SiteYardOffice},
	CardFairground: {SiteFerrisWheel, SiteCarousel, SiteBooth, SiteFairGen},
	CardSawmill:    {SiteMillShed, SiteToolShed, SiteLogPile},
}

// smallSites is the site kinds each small card lays, its main one first.
var smallSites = [NumSmallCards][]SiteKind{
	CardBoathouse:    {SiteBoathouse},
	CardSurvivorCamp: {SiteSurvivorCamp},
	CardWaterTower:   {SiteWaterTower, SitePumpHut},
}

// Deck is what a map drew.
type Deck struct {
	Big   [NumBigCards]bool
	Small [NumSmallCards]bool
}

// DrawDeck is the deck a map of seed draws: bigDraw of the big cards and smallDraw of the small.
func DrawDeck(seed uint64) Deck {
	rng := rand.New(rand.NewPCG(seed, 0xdec4))
	var d Deck
	for i, c := range rng.Perm(int(NumBigCards)) {
		d.Big[c] = i < bigDraw
	}
	for i, c := range rng.Perm(int(NumSmallCards)) {
		d.Small[c] = i < smallDraw
	}
	return d
}

// Holds reports whether the deck drew the card that lays sites of kind k; a kind no card lays
// is on every map.
func (d Deck) Holds(k SiteKind) bool {
	for c, sk := range bigSites {
		if sk == k {
			return d.Big[c]
		}
		for _, pk := range bigParts[c] {
			if pk == k {
				return d.Big[c]
			}
		}
	}
	for c, ks := range smallSites {
		for _, sk := range ks {
			if sk == k {
				return d.Small[c]
			}
		}
	}
	return true
}
