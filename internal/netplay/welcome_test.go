package netplay

import (
	"math"
	"reflect"
	"testing"

	"taildefense/internal/game"
)

// siteNotWelcomed are the fields of a site a welcome leaves out on purpose: they change as the
// game goes. A frame has the first two, and the last two are the host's alone.
var siteNotWelcomed = map[string]bool{"Guards": true, "Searched": true, "Sprung": true, "Hands": true}

// Every field of a site reaches the client but those above. A field added to game.Site fails
// here until the welcome carries it or it is named above.
func TestTheWelcomeCarriesEveryFieldOfASite(t *testing.T) {
	s := slotServer(0)
	p, err := joinAs(s, "me")
	if err != nil {
		t.Fatal(err)
	}
	// Each field its own value, so two swapped show too. A heading stays under a full turn.
	var want game.Site
	v := reflect.ValueOf(&want).Elem()
	for i := range v.NumField() {
		f, sf := v.Field(i), v.Type().Field(i)
		if !sf.IsExported() {
			continue
		}
		switch n := i + 1; {
		case f.CanInt():
			f.SetInt(int64(n))
		case f.CanUint():
			f.SetUint(uint64(n))
		case f.CanFloat():
			f.SetFloat(1 + float64(n)/4)
		case f.Kind() == reflect.Bool:
			f.SetBool(true)
		default:
			t.Fatalf("Site.%s is a %s: give it a value here", sf.Name, f.Type())
		}
	}
	// Two of them: a field written but not read would shift the second.
	s.world.Sites = []game.Site{want, want}
	wel, err := DecodeWelcome(s.welcome(p).payload)
	if err != nil {
		t.Fatal(err)
	}
	if len(wel.Sites) != 2 {
		t.Fatalf("%d sites, want 2", len(wel.Sites))
	}
	for si := range wel.Sites {
		got := reflect.ValueOf(wel.Sites[si])
		for i := range v.NumField() {
			sf := v.Type().Field(i)
			if !sf.IsExported() || siteNotWelcomed[sf.Name] {
				continue
			}
			g, w := got.Field(i), v.Field(i)
			same := g.Equal(w)
			if w.CanFloat() { // rounded on the way: a place to posQ, a heading to a 256th of a turn
				same = math.Abs(g.Float()-w.Float()) <= max(.5/posQ, math.Pi/256)+1e-6
			}
			if !same {
				t.Errorf("site %d: %s arrived as %v, want %v", si, sf.Name, g, w)
			}
		}
	}
}
