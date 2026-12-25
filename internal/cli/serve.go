package cli

import (
	"cmp"
	"context"
	"fmt"
	"io"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"taildefense/internal/config"
	"taildefense/internal/game"
	"taildefense/internal/netplay"
	"taildefense/internal/ui"
)

// serveRows is td serve's header. The owner is named by the tailnet's display name, never the
// login, which is usually an email and this output goes to a journal that gets pasted into
// issues (td doctor, td ls and the launcher keep it out for the same reason).
func serveRows(addrs []string, plan HostPlan, version string) [][2]string {
	return [][2]string{
		{"listening", strings.Join(addrs, ", ")},
		{"host", plan.Config.Host},
		{"owner", plan.Config.LocalName},
		{"seed", fmt.Sprint(plan.Config.Seed)},
		{"difficulty", plan.Config.Difficulty.String()},
		{"fog of war", map[bool]string{false: "off", true: "on"}[plan.Config.FogOfWar]},
		{"waves", config.FormatWaves(plan.Config.LastWave)},
		{"mode", plan.Config.Mode.String()},
		{"everyone down", plan.Config.Wipe.String()},
		{"second loot", plan.Config.SecondLoot.String()},
		{"evac", plan.Config.Evac.String()},
		{"taunt cooldown", fmt.Sprintf("%ds", cmp.Or(plan.Config.TauntCool, game.DefaultTauntCool))},
		{"bots", fmt.Sprint(plan.Config.Bots)},
		{"version", version},
	}
}

// Serve runs a dedicated host with no player of its own until SIGINT or SIGTERM: a game that
// keeps going on an always-on machine while people come and go. Every event is one line, so
// the output reads the same in a terminal, a log file or journalctl. With Slack on in prefs the
// game is announced, and each game's end is a line of text in the announcement's thread, as
// there is no page to draw the scoreboard.
func Serve(w io.Writer, o HostOptions, prefs *config.Prefs) int {
	p := ui.New(w)
	if !ui.BannerSuppressed() {
		p.Step("td serve")
	}
	log := func(format string, a ...any) {
		p.Plain("  %s %s", ui.StyleDim.Render(time.Now().Format("15:04:05")), oneLine(fmt.Sprintf(format, a...)))
	}
	o.Slack = NewSlack(prefs, log)
	defer o.Slack.Close() // after srv.Close, which runs first, so a last game over is queued
	if o.Slack != nil {
		o.GameOver = func(e netplay.GameEnd) { o.Slack.Over(GameOverText(e)) }
	}
	srv, plan, err := StartHost(context.Background(), o, log)
	for _, n := range plan.Notes {
		p.Warn("%s", n)
	}
	if err != nil {
		p.Fail("%v", err)
		return 1
	}
	defer srv.Close()

	p.Fields(serveRows(srv.Addrs(), plan, o.Version))
	if plan.Hint != "" {
		p.OK("friends join with: %s", ui.StyleBold.Render(plan.Hint))
	} else {
		p.Warn("only this machine can join: td join localhost")
	}
	p.Note("ctrl+c stops the game and disconnects everyone")

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	defer signal.Stop(sig)
	s := <-sig
	p.Plain("")
	in := srv.Info()
	log("%s: stopping at wave %d with %s connected", s, in.Wave, plural(len(in.Players), "player"))
	return 0
}

// plural is "1 player", "3 players".
func plural(n int, noun string) string {
	if n == 1 {
		return fmt.Sprintf("1 %s", noun)
	}
	return fmt.Sprintf("%d %ss", n, noun)
}
