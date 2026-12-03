package cli

import (
	"context"
	"fmt"
	"io"
	"os/exec"
	"strconv"
	"strings"
	"time"

	"taildefense/internal/config"
	"taildefense/internal/install"
	"taildefense/internal/netplay"
	"taildefense/internal/platform"
	"taildefense/internal/slack"
	"taildefense/internal/tailnet"
	"taildefense/internal/ui"
	"taildefense/internal/version"
	"taildefense/internal/web"
)

// Doctor checks what td needs on this machine: tailscale to find and reach friends, a
// browser to play in, and the pieces `td update` uses. Exit 1 when tailscale cannot
// be used, because then the game is single-machine only; everything else is a warning, since
// the game still runs without it.
func Doctor(w io.Writer) int {
	p := ui.New(w)
	p.Banner("")
	p.Step("td doctor")
	return DoctorReport(p)
}

// DoctorReport runs the checks without the banner and heading, as the launcher shows them,
// and returns Doctor's exit code.
func DoctorReport(p *ui.Printer) int {
	if checkTailscale(p) {
		checkConnectivity(p)
	}
	checkBrowser(p)
	checkUpdates(p)
	checkSlack(p, config.Load())
	p.Plain("")
	if n := p.Failures(); n > 0 {
		p.Fail("%s to fix before friends can join: games are this machine only until then", plural(n, "thing"))
		return 1
	}
	p.OK("ready: td opens the launcher, td host starts a game")
	return 0
}

// tailnetNetcheck is tailnet.Netcheck, a variable so tests can stand in for tailscale.
var tailnetNetcheck = tailnet.Netcheck

// checkTailscale reports whether tailscale is up, so the connectivity check runs only then.
func checkTailscale(p *ui.Printer) bool {
	bin, err := tailnet.Binary()
	if err != nil {
		p.Fail("tailscale: %v", err)
		p.Detail("install it from https://tailscale.com/download, then: tailscale up")
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	self, peers, err := tailnetStatus(ctx)
	if err != nil {
		p.Fail("tailscale at %s does not answer: %s", tilde(bin), oneLine(err.Error()))
		p.Detail("is tailscaled running? start it, then: tailscale up")
		return false
	}
	if !self.Running {
		state := self.State
		if state == "" {
			state = "not running"
		}
		p.Fail("tailscale is %s", strings.ToLower(state))
		p.Detail("connect with: tailscale up")
		return false
	}
	ip := self.IPv4()
	if ip == "" {
		p.Fail("tailscale is up but this machine has no tailnet IPv4 address")
		return false
	}
	online := 0
	for _, pe := range peers {
		if pe.Online {
			online++
		}
	}
	// No login here: it is usually an email address, and doctor's output gets pasted into public issues.
	p.Pass("tailscale %s  %s", ip, ui.StyleBold.Render(self.Host))
	p.Detail("%s online on %s; friends join you with: %s", plural(online, "peer"), orDash(self.Tailnet),
		JoinCommand(shortHost(self, self.Host), netplay.DefaultPort))
	return true
}

// checkConnectivity says how likely direct paths to friends are. A game through a DERP relay
// still plays, just with tens of milliseconds more, so everything here is a warning at most.
func checkConnectivity(p *ui.Printer) {
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	r, err := tailnetNetcheck(ctx)
	if err != nil {
		p.Warn("netcheck: %s", oneLine(err.Error()))
		return
	}
	self, peers, _ := tailnetStatus(ctx)
	switch {
	case !r.UDP:
		p.Warn("UDP blocked: every friend will be relayed through DERP")
		p.Detail("allow outbound UDP (3478 for STUN, 41641 for tailscale) on this network")
	case r.MappingVariesByDestIP != nil && *r.MappingVariesByDestIP:
		p.Warn("hard NAT: the router gives each destination another port, so direct paths often fail")
	case r.MappingVariesByDestIP != nil:
		p.Pass("UDP works and the NAT is easy: friends can usually reach you directly")
	default:
		p.Pass("UDP works")
	}
	isTrue := func(b *bool) bool { return b != nil && *b }
	if r.UDP && !isTrue(r.UPnP) && !isTrue(r.PMP) && !isTrue(r.PCP) {
		p.Info("no UPnP, NAT-PMP or PCP: enable UPnP or NAT-PMP on the router, or forward UDP 41641")
	}
	if r.PreferredDERP != 0 {
		region := self.Relay
		if region == "" {
			region = "region " + strconv.Itoa(r.PreferredDERP)
		}
		line := "nearest DERP relay " + region
		if l := r.PreferredLatency(); l > 0 {
			line += fmt.Sprintf(", %dms", l.Milliseconds())
		}
		p.Detail("%s", line)
	}
	var relayed []string
	for _, pe := range peers {
		if pe.Path == tailnet.PathDERP {
			relayed = append(relayed, pe.Host+" (DERP "+pe.Via+")")
		}
	}
	if len(relayed) > 0 {
		// A few names say enough on a big tailnet; the rest is a count.
		names := strings.Join(relayed, ", ")
		if len(relayed) > 4 {
			names = strings.Join(relayed[:4], ", ") + fmt.Sprintf(" and %d more", len(relayed)-4)
		}
		p.Warn("relayed through DERP right now: %s", names)
		p.Detail("tailscale ping HOST nudges a direct path and shows which one it took")
	}
}

func checkBrowser(p *ui.Printer) {
	setting := config.Load().Browser()
	found := web.Browsers()
	var names []string
	for _, b := range found {
		n := b.Name
		if !b.Fullscreen() {
			n += " (windowed)"
		}
		names = append(names, n)
	}
	switch {
	case setting == config.BrowserNone:
		p.Info("browser: none; td prints the game's links to open yourself")
	case setting == config.BrowserAuto && len(found) > 0:
		p.Pass("browser: %s, full screen in a window of its own", found[0].Name)
	case setting == config.BrowserAuto:
		p.Warn("browser: none td knows is installed; the game opens in the system's browser")
	case web.IsBrowserID(setting):
		if b, ok := web.FindBrowser(setting); ok {
			p.Pass("browser: %s, full screen", b.Name)
		} else {
			p.Warn("browser: %s is not installed; td will print the game's links instead", setting)
		}
	default:
		argv := web.Opener(setting)
		if path, err := exec.LookPath(argv[0]); err == nil {
			p.Pass("browser opens with %s", tilde(path))
		} else {
			p.Warn("browser: %s is not installed; td will print the game's links instead", argv[0])
		}
	}
	if len(names) > 0 {
		p.Detail("installed: %s; td config browser auto, default or one of them", strings.Join(names, ", "))
	}
	p.Detail("the game runs on WebGPU where the browser has it, WebGL 2 elsewhere")
}

func checkUpdates(p *ui.Printer) {
	if engine, ok := platform.ContainerEngine(); ok {
		p.Pass("container engine %s, for td update", engine)
	} else {
		p.Warn("no container engine answers: td update builds in Docker or Podman")
	}
	if _, err := exec.LookPath("git"); err == nil {
		p.Pass("git, for td update")
	} else {
		p.Warn("git is not installed: td update clones with it")
	}
	paths, err := install.Resolve()
	switch {
	case err != nil:
		p.Warn("install: %v", err)
	case install.IsInstalled():
		line := "installed " + tilde(paths.BinaryPath()) + " at " + version.Current()
		if b := paths.Branch(); b != "" {
			line += ", following " + b
		}
		if c := paths.Pin(); c != "" {
			line += ", pinned to " + short(c)
		}
		p.Pass("%s", line)
		if paths.Replaced() {
			p.Info("the installed binary is not the one td installed: it was replaced by hand since; td update puts a clean build back")
		}
		if !install.InPath(paths.BinDir) {
			p.Warn("%s is not on your PATH", tilde(paths.BinDir))
		}
	default:
		p.Info("not installed, running from %s; install with: td install", tilde(install.Root()))
	}
	prefs := config.Load()
	if prefs.Err != nil {
		p.Warn("preferences: %v", prefs.Err)
	}
	p.Info("updates: td says when a newer one is out; td update installs it")
}

// newSlackClient is the client td doctor checks the token with, a variable so tests point it
// at a stand-in for Slack.
var newSlackClient = func(token string) *slack.Client { return &slack.Client{Token: token} }

// checkSlack asks Slack who the token is, when one is set. Slack is optional, so anything wrong
// is a warning; with neither setting there is nothing to say.
func checkSlack(p *ui.Printer, prefs *config.Prefs) {
	token, channel, on := prefs.Slack()
	switch {
	case token == "" && channel == "":
		return
	case !on && token == "":
		p.Warn("slack: a channel is set but no token, so nothing is announced; td config slack_token xoxb-…")
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), slackDoctorTimeout)
	defer cancel()
	team, user, err := newSlackClient(token).Whoami(ctx)
	switch {
	case err != nil:
		p.Warn("slack: %s", oneLine(err.Error()))
		if !on {
			p.Detail("and no channel is set: td config slack_channel C0123ABCD")
		}
	case !on:
		p.Warn("slack: %s as %s, but no channel is set, so nothing is announced; td config slack_channel C0123ABCD", team, user)
	default:
		p.Pass("slack: %s as %s, announcing in %s", team, user, channel)
	}
}

func orDash(s string) string {
	if s == "" {
		return "—"
	}
	return s
}
