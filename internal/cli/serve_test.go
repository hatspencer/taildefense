package cli

import (
	"strings"
	"testing"

	"taildefense/internal/netplay"
)

// td serve's header does not carry the tailnet login, usually an email: it goes to a terminal
// or a journal that gets pasted into issues, as td doctor and td ls already keep it out.
func TestServeRowsLeaveOutTheLogin(t *testing.T) {
	plan := HostPlan{Config: netplay.ServerConfig{Host: "box", Owner: "ada@example.com", LocalName: "Ada"}}
	for _, r := range serveRows([]string{"100.64.0.7:7777"}, plan, "abc1234") {
		if strings.Contains(r[1], "ada@example.com") {
			t.Errorf("row %q shows the login", r[0])
		}
	}
}
