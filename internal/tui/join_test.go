package tui

import (
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/cli"
	"taildefense/internal/netplay"
	"taildefense/internal/tailnet"
	"taildefense/internal/tui/scene"
	"taildefense/internal/ui"
	"taildefense/internal/version"
)

// joinGame is a game heard on the tailnet, joinable from this td unless ver says otherwise.
func joinGame(peer, owner string, players []string, wave int, phase string, ms int, path, via, ver string) cli.LsGame {
	if ver == "" {
		ver = version.Current()
	}
	g := cli.GameOf(netplay.Found{Info: netplay.Info{Proto: netplay.Proto, Version: ver, Host: peer, Owner: owner + "@example.com",
		Players: players, Max: 4, Wave: wave, Phase: phase}, Addr: "100.64.0.9:7787", Peer: peer, RTT: time.Duration(ms) * time.Millisecond})
	g.Path, g.Via = path, via
	return g
}

// joinStates are the join screen's states by name, each a change to a model on the join screen
// with the tailnet up and the last scan answered with no game.
var joinStates = map[string]func(m *Model){
	"games": fourGames,
	"one":   oneGame,
	"many": func(m *Model) {
		for i := range 30 {
			m.games = append(m.games, joinGame(fmt.Sprintf("peer-%02d", i), "bob", []string{"bob"}, i, "wave", 10+i*7, tailnet.PathDirect, "x", ""))
		}
		m.jcursor = 12
	},
	"scanning": func(m *Model) { m.scanned, m.scanning = false, true },
	"rescanning": func(m *Model) {
		fourGames(m)
		m.scanning = true
	},
	"empty": func(m *Model) {},
	"tailscale-down": func(m *Model) {
		m.sess.setTailnet(tailnet.Self{}, nil)
	},
	"tailscale-missing": func(m *Model) {
		m.sess.setTailnet(tailnet.Self{}, errors.New("tailscale: not found"))
	},
	"typing": func(m *Model) {
		oneGame(m)
		m.jcursor, m.typing = 1, true
	},
	"typed": func(m *Model) {
		oneGame(m)
		m.jcursor, m.typing = 1, true
		m.addr.set("pal:7787")
	},
	"address": func(m *Model) {
		fourGames(m)
		m.jcursor = len(m.games)
	},
}

// fourGames is four games: one to join, one on another td behind a DERP relay, a full one
// through a peer relay, and one on this machine.
func fourGames(m *Model) {
	m.games = []cli.LsGame{
		joinGame("pal", "bob", []string{"bob", "eve"}, 7, "wave", 14, tailnet.PathDirect, "203.0.113.5:41641", ""),
		joinGame("attic-server-with-a-long-name", "carol", nil, 0, "build", 41, tailnet.PathDERP, "fra", "fff0000"),
		joinGame("den", "dan", []string{"dan", "ann", "lou", "kim"}, 12, "evac", 88, tailnet.PathPeerRelay, "relay", ""),
		joinGame("box", "ada", []string{"ada"}, 2, "build", 0, tailnet.PathLocal, "", ""),
	}
}

// oneGame is one game to join.
func oneGame(m *Model) {
	m.games = []cli.LsGame{joinGame("pal", "bob", []string{"bob"}, 3, "build", 9, tailnet.PathDirect, "x", "")}
}

// joinModel is the join screen in a window w by h in the named state, its countdown 40% on
// and the watch stepped as Frame steps it.
func joinModel(t testing.TB, state string, w, h int) *Model {
	t.Helper()
	m := menuModel(t)
	m.screen, m.width, m.height = screenJoin, w, h
	m.o.Version = "abc1234"
	m.scanned = true
	m.scannedAt = m.now.Add(-rescanEvery * 2 / 5)
	joinStates[state](m)
	m.scene = scene.New(watchSeed)
	m.scene.SetMode(m.sceneMode())
	runScene(m.scene, watchStill)
	return m
}

func TestTheJoinScreenIsTheWindowInEveryState(t *testing.T) {
	sizes := [][2]int{{80, 24}, {104, 26}, {120, 36}, {160, 45}, {60, 16}, {40, 12}, {21, 7}, {200, 60}}
	for _, colour := range []bool{false, true} {
		withColour(t, colour, false)
		for state := range joinStates {
			for _, s := range sizes {
				lines := strings.Split(joinModel(t, state, s[0], s[1]).frame(), "\n")
				if len(lines) != s[1] {
					t.Errorf("colour %v %s %dx%d: %d lines", colour, state, s[0], s[1], len(lines))
				}
				for i, l := range lines {
					if lw := ansi.StringWidth(l); lw > s[0] {
						t.Errorf("colour %v %s %dx%d line %d is %d wide: %q", colour, state, s[0], s[1], i, lw, ansi.Strip(l))
					}
				}
			}
		}
	}
}

// A game with room is a card of two lines: whose, who sits in it, the wave, the link, and why
// it cannot be joined. Each reads in words and glyphs, without colour.
func TestAGameIsACardWhenThereIsRoom(t *testing.T) {
	withColour(t, false, false)
	got := ansi.Strip(joinModel(t, "games", 120, 36).frame())
	for _, want := range []string{
		"▶ pal · bob", "●●○○", "bob, eve", "wave 7 · fight", "▂▄▆█ 14ms direct",
		"attic-server-with-a-long-name", "○○○○", "nobody yet", "▂▄▆· 41ms relayed · DERP fra",
		"✘ td fff0000 differs from yours",
		"✘ full: every seat is taken", "relayed · through a peer", "wave 12 · evac",
		"local · this machine", "4 games on the air",
		"✘ another td: host and players must run the same one", "DERP: relayed, expect extra lag",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("join lacks %q:\n%s", want, got)
		}
	}
}

// A short window lists a game on one line, and a long list scrolls to keep the one picked out
// in view, with a track.
func TestALongListIsOneLineAGameAndScrolls(t *testing.T) {
	withColour(t, false, false)
	m := joinModel(t, "many", 80, 24)
	got := ansi.Strip(m.frame())
	if !strings.Contains(got, "▶ peer-12") || strings.Contains(got, "peer-00") || !strings.Contains(got, "┃") {
		t.Errorf("the list did not scroll to the 13th game:\n%s", got)
	}
	if strings.Contains(got, "nobody yet") {
		t.Errorf("a long list drew cards:\n%s", got)
	}
	// The address row stays in view whatever the list's length.
	if !strings.Contains(got, "› enter address…") {
		t.Errorf("no address row:\n%s", got)
	}
}

// With nobody hosting, the screen says how a friend hosts; with tailscale down or missing, what
// still works and what to run.
func TestTheEmptyJoinScreenSaysWhatToDo(t *testing.T) {
	withColour(t, false, false)
	for state, wants := range map[string][]string{
		"empty":             {"nobody on the air", "nobody is hosting on your tailnet yet", "Host a game", "td host"},
		"tailscale-down":    {"tailscale is not running", "an address still joins", "tailscale up"},
		"tailscale-missing": {"tailscale is not available here", "install tailscale", "td doctor"},
		"scanning":          {"listening on port 7787", "tuning in"},
	} {
		got := ansi.Strip(joinModel(t, state, 80, 24).frame())
		for _, want := range wants {
			if !strings.Contains(got, want) {
				t.Errorf("%s lacks %q:\n%s", state, want, got)
			}
		}
	}
}

// The line beside the title fills from one scan's answer to the next, by the launcher's clock.
func TestTheRescanLineFills(t *testing.T) {
	withColour(t, false, false)
	m := joinModel(t, "empty", 80, 24)
	for _, c := range []struct {
		ago  time.Duration
		full int
	}{{0, 0}, {rescanEvery / 2, joinMeterW / 2}, {rescanEvery, joinMeterW}, {2 * rescanEvery, joinMeterW}} {
		m.scannedAt = m.now.Add(-c.ago)
		if got := strings.Count(m.rescanMeter(), "━"); got != c.full {
			t.Errorf("%v after the scan: %d of %d filled, want %d", c.ago, got, joinMeterW, c.full)
		}
	}
}

// An empty address field shows an example, after the cursor.
func TestTheAddressFieldShowsAnExample(t *testing.T) {
	withColour(t, false, false)
	m := joinModel(t, "typing", 100, 30)
	v := m.View()
	if v.Cursor == nil {
		t.Fatal("no cursor")
	}
	line := ansi.Strip(strings.Split(v.Content, "\n")[v.Cursor.Y])
	if !strings.HasSuffix(ansi.Strip(before(v.Content, v.Cursor.X, v.Cursor.Y)), "address › ") || !strings.Contains(line, addrPlaceholder) {
		t.Errorf("cursor at %d in %q", v.Cursor.X, line)
	}
	m.addr.set("p")
	if strings.Contains(ansi.Strip(m.frame()), addrPlaceholder) {
		t.Error("the example stays once something is typed")
	}
}

var joinShots = flag.String("joinshots", "", "write the join screen's states as ANSI frames into this directory, for tools/termshot.py")
var joinThemes = flag.String("jointhemes", "", "the themes for -joinshots, comma-separated; the default theme when empty")

// TestJoinShots writes every join state at four sizes as ANSI files, one set per theme, when
// -joinshots names a directory:
//
//	./build.sh go test ./internal/tui -run TestJoinShots -args -joinshots /src/screenshots/join-ansi
func TestJoinShots(t *testing.T) {
	if *joinShots == "" {
		t.Skip("no -joinshots directory")
	}
	// Registered first, so it runs after the variables below are put back.
	t.Cleanup(func() { _ = ui.SetTheme(ui.DefaultTheme) })
	t.Setenv(ui.EnvForceColor, "1")
	t.Setenv("TAILDEFENSE_COLOR_PROFILE", "truecolor")
	themes := []string{""}
	if *joinThemes != "" {
		themes = strings.Split(*joinThemes, ",")
	}
	if err := os.MkdirAll(*joinShots, 0o755); err != nil {
		t.Fatal(err)
	}
	for _, theme := range themes {
		if theme != "" {
			if err := ui.SetTheme(theme); err != nil {
				t.Fatal(err)
			}
		} else {
			ui.InitColor(false)
		}
		withColour(t, true, false)
		for state := range joinStates {
			for _, s := range [][2]int{{80, 24}, {104, 26}, {120, 36}, {160, 45}} {
				name := fmt.Sprintf("%s-%dx%d.ans", state, s[0], s[1])
				if theme != "" {
					name = theme + "-" + name
				}
				if err := os.WriteFile(filepath.Join(*joinShots, name), []byte(joinModel(t, state, s[0], s[1]).frame()), 0o644); err != nil {
					t.Fatal(err)
				}
			}
		}
	}
}

// The rescan meter ticks the launcher on its own, slowly, where no watch does: an 80x24 window
// with motion and focus fills it.
func TestTheRescanMeterTicksWithoutTheWatch(t *testing.T) {
	withColour(t, true, true)
	m := joinModel(t, "empty", 80, 24)
	if m.watchShown() {
		t.Fatal("80x24 shows the watch")
	}
	m.scanning = true
	send(m, scanMsg{gen: m.scanGen})
	if !m.ticking || !m.meterLive() {
		t.Fatalf("a scan's answer did not start the meter: ticking %v, live %v", m.ticking, m.meterLive())
	}
	if !m.animating() {
		t.Fatal("the meter does not keep the launcher animating")
	}
	// One tick a cell of the meter, not the watch's twenty a second.
	at := m.scannedAt
	filled := 0
	for i := 0; i < 2*joinMeterW && m.ticking; i++ {
		send(m, tickMsg(at.Add(time.Duration(i+1)*meterTick)))
		filled = strings.Count(ansi.Strip(m.joinTitle(0)), "━")
	}
	if filled != joinMeterW {
		t.Errorf("the meter filled %d of %d", filled, joinMeterW)
	}
	if m.ticking || m.animating() {
		t.Error("a full meter kept ticking")
	}
	if !strings.Contains(ansi.Strip(m.joinTitle(0)), "r now") {
		t.Error("no r now hint")
	}
}

// Without motion, or blurred, the meter could not move: it is not drawn and asks for no frames;
// the "r now" hint stays.
func TestNoRescanMeterThatCannotMove(t *testing.T) {
	for _, c := range []struct {
		name            string
		motion, blurred bool
	}{{"motion off", false, false}, {"blurred", true, true}} {
		withColour(t, true, c.motion)
		m := joinModel(t, "empty", 80, 24)
		m.scannedAt = time.Now()
		m.now = m.scannedAt
		if c.blurred {
			send(m, tea.BlurMsg{})
		}
		if m.meterLive() || m.animating() || m.ensureTick() != nil {
			t.Errorf("%s: the meter ticks", c.name)
		}
		title := ansi.Strip(m.joinTitle(0))
		if strings.ContainsAny(title, "━─") || !strings.Contains(title, "r now") {
			t.Errorf("%s: title %q", c.name, title)
		}
	}
}
