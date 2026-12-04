package netplay

import (
	"strings"
	"testing"

	"taildefense/internal/tailnet"
)

// The host's log of a join names the player by their tailnet display name, never the login,
// which is usually an email: td serve writes it to a journal that gets pasted into issues.
func TestTheJoinLogLeavesOutTheLogin(t *testing.T) {
	for _, c := range []struct {
		name string
		id   tailnet.Identity
		want string
	}{
		{"ada", tailnet.Identity{Login: "ada@example.com", Name: "Ada Lovelace"}, "ada (Ada Lovelace) joined from 100.64.0.7:41000"},
		{"ada", tailnet.Identity{Login: "ada@example.com", Name: "ada"}, "ada joined from 100.64.0.7:41000"},
		{"ada", tailnet.Identity{Login: "ada@example.com"}, "ada joined from 100.64.0.7:41000"},
		{"ada", tailnet.Identity{Login: "ada@example.com", Name: "Ada\x1b[2J"}, "ada (Ada) joined from 100.64.0.7:41000"},
	} {
		got := joinLine(c.name, c.id, "100.64.0.7:41000")
		if strings.Contains(got, "@") || got != c.want {
			t.Errorf("%+v: %q, want %q", c.id, got, c.want)
		}
	}
}
