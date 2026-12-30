// Package config is what td remembers about a player between runs: the name shown to the
// others, the port games are hosted and looked for on, how the games they host are set up,
// sound, the reticle, the browser that opens the game and the Slack channel the games they host
// are announced in.
//
// One table of keys drives showing, reading and writing them, so `td config`, the launcher's
// settings screen and the code that reads a value can never disagree about what a key is
// called, what it accepts or what it defaults to.
//
// Precedence, the same everywhere in this family of tools: flag > environment > file >
// default. The file is KEY=VALUE at ${TAILDEFENSE_CONFIG_DIR:-${XDG_CONFIG_HOME:-~/.config}/
// taildefense}/prefs, the XDG path on macOS too, so there is one documented place on both.
package config

import (
	"bufio"
	"context"
	"fmt"
	"os"
	"os/user"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode"

	"taildefense/internal/endsound"
	"taildefense/internal/game"
	"taildefense/internal/tailnet"
)

// EnvConfigDir overrides the directory the prefs file lives in.
const EnvConfigDir = "TAILDEFENSE_CONFIG_DIR"

// File is the prefs file's name inside the config directory.
const File = "prefs"

// The keys, as they are written in the file and typed after `td config`.
const (
	KeyName         = "NAME"
	KeyPort         = "PORT"
	KeyBrowser      = "BROWSER"
	KeySlackToken   = "SLACK_TOKEN"
	KeySlackChannel = "SLACK_CHANNEL"
	KeyDifficulty   = "DIFFICULTY"
	KeyFog          = "FOG"
	KeyWaves        = "WAVES"
	KeyMode         = "MODE"
	KeyWipe         = "WIPE"
	KeySecondLoot   = "SECOND_LOOT"
	KeyEvac         = "EVAC"
	KeyEndSound     = "END_SOUND"
	KeyVolume       = "VOLUME"
	KeyMusic        = "MUSIC"
	KeyReticle      = "RETICLE"
	KeyReticleSize  = "RETICLE_SIZE"
	KeyTaunts       = "TAUNTS"
	KeyTauntCool    = "TAUNT_COOLDOWN"
	KeyTauntFav     = "TAUNT_FAVOURITE"
)

// DefaultVolume is VOLUME with nothing set: loud enough to hear, not so loud it startles.
const DefaultVolume = 70

// DefaultMusic is MUSIC with nothing set: under the game's own sound, not over it.
const DefaultMusic = 50

// DefaultReticleSize is RETICLE_SIZE with nothing set: the ground reticle at its own size.
// MinReticleSize and MaxReticleSize are the most it shrinks and grows, in percent.
const (
	DefaultReticleSize = 100
	MinReticleSize     = 50
	MaxReticleSize     = 300
)

// DefaultPort is netplay.DefaultPort, repeated here so the prefs do not import the network
// code. A test pins the two together.
const DefaultPort = 7787

// BROWSER values with a meaning of their own; anything else is a command, run with the
// game's URL as its last argument.
const (
	BrowserAuto    = "auto"    // the best browser installed, full screen as an app window
	BrowserDefault = "default" // the system's: open on macOS, xdg-open elsewhere
	BrowserNone    = "none"    // open nothing, print the URL
)

// Source is where a value in force came from. `td config` prints it, because a value nobody
// can account for is what sends someone editing the wrong file.
type Source string

const (
	SourceDefault Source = "default"
	SourceFile    Source = "file"
	SourceEnv     Source = "env"
	SourceFlag    Source = "flag"
)

// Key is one remembered setting.
type Key struct {
	Name string // the file key, upper case
	Env  string // the one-process override
	Help string // one line for `td config` and the settings screen
	// Parse normalises a typed value, or says why it is not one. The same function checks
	// `td config KEY VALUE` and reads the file, so a value the command refuses is also one the
	// file cannot smuggle in.
	Parse func(string) (string, error)
	// Default is the value with nothing set anywhere. A function, because NAME's default asks
	// tailscale, and that should happen only when someone actually needs the name.
	Default func() string
	// Bool marks an on/off key, which the settings screen toggles rather than edits.
	Bool bool
	// Check, when set, is a further test of a value being saved (td config KEY VALUE, the
	// settings screen, a flag) that reading the file does not repeat: END_SOUND's file is read
	// and measured when it is set and again when a game starts, not on every run of td. A
	// file gone bad since is said when the game starts.
	Check func(string) error
	// Secret marks a value never shown in clear: `td config` and the settings screen show it
	// through Show, and the settings screen edits it from an empty field.
	Secret bool
	// Choices, when set, is every value the key takes, in the order the settings screen steps
	// through them: taken from the code that defines them (the game's difficulties, modes
	// and lengths, the browsers installed), so the screen cannot offer one Parse refuses.
	Choices func() []string
	// Custom marks a key with Choices that also takes a value of its own: BROWSER's command,
	// which the settings screen lets be typed.
	Custom bool
	// Host marks a key only a hosted game reads: the launcher lists it on its host screen, with
	// Start hosting, rather than in Settings. td config, the environment and the flags take it
	// like any other.
	Host bool
	// Min, Max and Step make a number in a range, which the settings screen slides Step at a
	// time; zero for a key that is not one.
	Min, Max, Step int
	// Unit follows a ranged key's number on the settings screen; empty is %.
	Unit string
	// Lines marks TAUNTS, a set of switches: the settings screen opens a screen of its own for
	// it, a switch a line, rather than a field to type the list in.
	Lines bool
	// OnLines marks TAUNT_FAVOURITE, picked on that screen among the lines: no row of its own.
	OnLines bool
}

// Ranged is whether the key is a number in a range, slid rather than typed.
func (k Key) Ranged() bool { return k.Max > k.Min && k.Step > 0 }

// Show is a value as it may be shown: itself, or for a secret key its first five characters
// and its last four with the rest elided, xoxb-…a1b2. A secret too short to keep most of it
// hidden that way is all stars. Nothing set stays empty, so "not set" still reads as such.
func (k Key) Show(v string) string {
	if !k.Secret || v == "" {
		return v
	}
	r := []rune(v)
	if len(r) < 16 {
		return strings.Repeat("*", len(r))
	}
	return string(r[:5]) + "…" + string(r[len(r)-4:])
}

// Keys is every setting, in the order they are shown.
var Keys = []Key{
	{Name: KeyName, Env: "TAILDEFENSE_NAME", Help: "your name in games, as the others see it",
		Parse: parseName, Default: func() string { return DefaultName() }},
	{Name: KeyPort, Env: "TAILDEFENSE_PORT", Help: "port games are hosted and looked for on",
		Parse: parsePort, Default: func() string { return strconv.Itoa(DefaultPort) }},
	{Name: KeyDifficulty, Host: true, Env: "TAILDEFENSE_DIFFICULTY", Help: "how hard the games you host are: easy, normal, hard or brutal",
		Parse: parseDifficulty, Choices: difficultyChoices, Default: func() string { return strings.ToLower(game.DefaultDifficulty.String()) }},
	{Name: KeyFog, Host: true, Env: "TAILDEFENSE_FOG", Help: "fog of war in the games you host: only what the team can see is shown",
		Parse: parseOnOff, Default: func() string { return "off" }, Bool: true},
	{Name: KeyWaves, Host: true, Env: "TAILDEFENSE_WAVES", Help: "how long the games you host are: 15, 20, 30 or 40 waves, then the evac; or endless",
		Parse: parseWaves, Choices: wavesChoices, Default: func() string { return FormatWaves(game.DefaultLastWave) }},
	{Name: KeyMode, Host: true, Env: "TAILDEFENSE_MODE", Help: "the kind of game you host: standard, or blades (no guns; everyone picks a crowbar, katana or greatsword)",
		Parse: parseMode, Choices: modeChoices, Default: func() string { return game.ModeStandard.String() }},
	{Name: KeyWipe, Host: true, Env: "TAILDEFENSE_WIPE", Help: "what happens in the games you host when every survivor is down at once: difficulty (hard and brutal end the game, easy and normal wait out the revive), over (the game ends), or respawn (they come back at the base)",
		Parse: parseWipe, Choices: wipeChoices, Default: func() string { return game.WipeDifficulty.String() }},
	{Name: KeySecondLoot, Host: true, Env: "TAILDEFENSE_SECOND_LOOT", Help: "how often searching a place a second time (searching deeper) finds something in the games you host: sometimes (about 30%), always or off (no second search)",
		Parse: parseSecondLoot, Choices: secondLootChoices, Default: func() string { return game.SecondLootSometimes.String() }},
	{Name: KeyEvac, Host: true, Env: "TAILDEFENSE_EVAC", Help: "how the games you host are got out of after the last wave: pad (the Huey comes to a helipad by the generator) or radio (someone calls it from the radio mast before a deadline, and it lands at the military base)",
		Parse: parseEvac, Choices: evacChoices, Default: func() string { return game.EvacModePad.String() }},
	{Name: KeyTauntCool, Host: true, Env: "TAILDEFENSE_TAUNT_COOLDOWN", Help: "the seconds between a survivor's taunts (J) in the games you host, " + strconv.Itoa(game.MinTauntCool) + " to " + strconv.Itoa(game.MaxTauntCool),
		Parse: parseTauntCool, Default: func() string { return strconv.Itoa(game.DefaultTauntCool) },
		Min: game.MinTauntCool, Max: game.MaxTauntCool, Step: 1, Unit: "s"},
	{Name: KeyVolume, Env: "TAILDEFENSE_VOLUME", Help: "sound in the game, 0 to 100; 0 turns it off",
		Parse: parseVolume, Default: func() string { return strconv.Itoa(DefaultVolume) }, Min: 0, Max: 100, Step: 5},
	{Name: KeyMusic, Env: "TAILDEFENSE_MUSIC", Help: "music in the game, 0 to 100 of the volume; 0 turns it off",
		Parse: parseMusic, Default: func() string { return strconv.Itoa(DefaultMusic) }, Min: 0, Max: 100, Step: 5},
	{Name: KeyEndSound, Env: "TAILDEFENSE_END_SOUND", Help: "your soundbite, played for everyone when you are the game's MVP: the path of " + endsound.Limits + "; empty for none",
		Parse: parseEndSound, Check: checkEndSound, Default: func() string { return "" }},
	{Name: KeyReticle, Env: "TAILDEFENSE_RETICLE", Help: "the reticle on the ground under the cursor, where a dash or an airstrike goes",
		Parse: parseOnOff, Default: func() string { return "on" }, Bool: true},
	{Name: KeyReticleSize, Env: "TAILDEFENSE_RETICLE_SIZE", Help: "the ground reticle's size, 50 to 300 percent of its own",
		Parse: parseReticleSize, Default: func() string { return strconv.Itoa(DefaultReticleSize) },
		Min: MinReticleSize, Max: MaxReticleSize, Step: 10},
	{Name: KeyTaunts, Env: "TAILDEFENSE_TAUNTS", Help: "the lines your survivor shouts on a taunt (J), heard by everyone, from your next join: all, none or a comma list of " + strings.Join(TauntNames(), ", "),
		Parse: parseTaunts, Default: func() string { return FormatTaunts(game.DefaultTauntLines) }, Lines: true},
	{Name: KeyTauntFav, Env: "TAILDEFENSE_TAUNT_FAVOURITE", Help: "the line J pressed twice shouts, from your next game: random (any line on), or one of " + strings.Join(TauntNames(), ", ") + "; a line off in TAUNTS plays random",
		Parse: parseTauntFav, Default: func() string { return TauntRandom }, OnLines: true},
	{Name: KeyBrowser, Env: "TAILDEFENSE_BROWSER", Help: "what opens the game: auto (best browser, full screen), default, chrome, firefox…, none or a command",
		Parse: parseBrowser, Choices: browserChoices, Custom: true, Default: func() string { return BrowserAuto }},
	{Name: KeySlackToken, Host: true, Env: "TAILDEFENSE_SLACK_TOKEN", Help: "the Slack bot token (xoxb-…) that announces the games you host; empty is off",
		Parse: parseSlackToken, Default: func() string { return "" }, Secret: true},
	{Name: KeySlackChannel, Host: true, Env: "TAILDEFENSE_SLACK_CHANNEL", Help: "the Slack channel the games you host are announced in: #name or an ID such as C0123ABCD",
		Parse: parseSlackChannel, Default: func() string { return "" }},
}

// InstalledBrowsers lists the browsers installed here by the name BROWSER takes, best for the
// game first. The web package, which knows them and imports this one, sets it.
var InstalledBrowsers = func() []string { return nil }

func difficultyChoices() []string {
	var out []string
	for d := game.Difficulty(0); d < game.NumDifficulties; d++ {
		out = append(out, strings.ToLower(d.String()))
	}
	return out
}

func modeChoices() []string {
	var out []string
	for m := game.Mode(0); m < game.NumModes; m++ {
		out = append(out, m.String())
	}
	return out
}

func wipeChoices() []string {
	var out []string
	for r := game.Wipe(0); r < game.NumWipes; r++ {
		out = append(out, r.String())
	}
	return out
}

func secondLootChoices() []string {
	var out []string
	for l := game.SecondLoot(0); l < game.NumSecondLoots; l++ {
		out = append(out, l.String())
	}
	return out
}

func evacChoices() []string {
	var out []string
	for m := game.EvacMode(0); m < game.NumEvacModes; m++ {
		out = append(out, m.String())
	}
	return out
}

func wavesChoices() []string {
	var out []string
	for _, n := range game.LastWaves {
		out = append(out, FormatWaves(n))
	}
	return out
}

// browserChoices is auto, the system's, each browser installed, and none.
func browserChoices() []string {
	out := []string{BrowserAuto, BrowserDefault}
	out = append(out, InstalledBrowsers()...)
	return append(out, BrowserNone)
}

// Lookup finds a key by name, in any case.
func Lookup(name string) (Key, bool) {
	name = strings.ToUpper(strings.TrimSpace(name))
	for _, k := range Keys {
		if k.Name == name {
			return k, true
		}
	}
	return Key{}, false
}

// KeyNames lists the keys in lower case, the way they are typed.
func KeyNames() []string {
	out := make([]string, len(Keys))
	for i, k := range Keys {
		out[i] = strings.ToLower(k.Name)
	}
	return out
}

// Dir is the config directory: TAILDEFENSE_CONFIG_DIR, else $XDG_CONFIG_HOME/taildefense,
// else ~/.config/taildefense.
func Dir() (string, error) {
	if v := os.Getenv(EnvConfigDir); v != "" {
		return v, nil
	}
	if v := os.Getenv("XDG_CONFIG_HOME"); v != "" {
		return filepath.Join(v, "taildefense"), nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, ".config", "taildefense"), nil
}

// Path is the prefs file.
func Path() (string, error) {
	dir, err := Dir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, File), nil
}

// Value is one setting in force.
type Value struct {
	Key    Key
	Value  string
	Source Source
}

// Prefs is every setting in force for this process.
type Prefs struct {
	values map[string]Value
	// Err is a file that exists but could not be read. The values are still usable (they are
	// the defaults and the environment), because refusing to start a game over a broken
	// prefs file has its priorities wrong; `td config` shows it so it can be fixed.
	Err error
}

// Load reads the file and the environment over the defaults. A missing file is the
// defaults, not an error: most machines never write one. A value that does not parse keeps
// the layer below it, so a typo never silently turns a feature off.
func Load() *Prefs {
	p := &Prefs{values: map[string]Value{}}
	file, err := readFile()
	p.Err = err
	for _, k := range Keys {
		v := Value{Key: k, Source: SourceDefault}
		if raw, ok := file[k.Name]; ok {
			if n, err := k.Parse(raw); err == nil {
				v.Value, v.Source = n, SourceFile
			}
		}
		if n, ok := envValue(k); ok {
			v.Value, v.Source = n, SourceEnv
		}
		p.values[k.Name] = v
	}
	return p
}

// envValue reads a key's override.
func envValue(k Key) (string, bool) {
	raw, ok := os.LookupEnv(k.Env)
	if !ok || strings.TrimSpace(raw) == "" {
		return "", false
	}
	n, err := k.Parse(raw)
	if err != nil {
		return "", false
	}
	return n, true
}

// Override sets a value from a command-line flag, for this process only.
func (p *Prefs) Override(name, raw string) error {
	k, ok := Lookup(name)
	if !ok {
		return unknownKey(name)
	}
	n, err := k.Parse(raw)
	if err == nil && n != "" && k.Check != nil {
		err = k.Check(n)
	}
	if err != nil {
		return fmt.Errorf("--%s: %v", strings.ToLower(k.Name), err)
	}
	p.values[k.Name] = Value{Key: k, Value: n, Source: SourceFlag}
	return nil
}

// Reload reads the file and the environment again after a change, keeping the values flags
// gave this process: a flag still wins over a setting saved from the launcher.
func (p *Prefs) Reload() {
	n := Load()
	for name, v := range p.values {
		if v.Source == SourceFlag {
			n.values[name] = v
		}
	}
	p.values, p.Err = n.values, n.Err
}

// Get is a setting in force with its source. A default is resolved here, on first use.
func (p *Prefs) Get(name string) Value {
	k, _ := Lookup(name)
	v, ok := p.values[k.Name]
	if !ok {
		v = Value{Key: k, Source: SourceDefault}
	}
	if v.Source == SourceDefault && v.Value == "" && k.Default != nil {
		v.Value = k.Default()
		p.values[k.Name] = v
	}
	return v
}

// All is every setting, in table order.
func (p *Prefs) All() []Value {
	out := make([]Value, 0, len(Keys))
	for _, k := range Keys {
		out = append(out, p.Get(k.Name))
	}
	return out
}

// Name is the player's name.
func (p *Prefs) Name() string { return p.Get(KeyName).Value }

// Port is the game port.
func (p *Prefs) Port() int {
	n, _ := strconv.Atoi(p.Get(KeyPort).Value)
	if n <= 0 {
		return DefaultPort
	}
	return n
}

// Browser is what opens the game page: BrowserDefault, BrowserNone or a command.
func (p *Prefs) Browser() string { return p.Get(KeyBrowser).Value }

// Difficulty is what games are hosted at.
func (p *Prefs) Difficulty() game.Difficulty {
	d, _ := game.ParseDifficulty(p.Get(KeyDifficulty).Value)
	return d
}

// Fog is whether games are hosted with fog of war.
func (p *Prefs) Fog() bool { return ParseOnOff(p.Get(KeyFog).Value, false) }

// Mode is the kind of game hosted: standard, or blades.
func (p *Prefs) Mode() game.Mode {
	m, _ := game.ParseMode(p.Get(KeyMode).Value)
	return m
}

// Wipe is what every survivor down at once does in the games hosted.
func (p *Prefs) Wipe() game.Wipe {
	r, _ := game.ParseWipe(p.Get(KeyWipe).Value)
	return r
}

// SecondLoot is how often a second search of a site finds anything in the games hosted.
func (p *Prefs) SecondLoot() game.SecondLoot {
	l, _ := game.ParseSecondLoot(p.Get(KeySecondLoot).Value)
	return l
}

// Evac is how the games hosted are got out of: the pad by the generator, or radioed for.
func (p *Prefs) Evac() game.EvacMode {
	m, _ := game.ParseEvacMode(p.Get(KeyEvac).Value)
	return m
}

// Waves is the last wave of the games hosted, the one that ends with the evac; 0 is endless.
func (p *Prefs) Waves() int {
	n, err := ParseWaves(p.Get(KeyWaves).Value)
	if err != nil {
		return game.DefaultLastWave
	}
	return n
}

// TauntCool is the seconds between a survivor's taunts in the games hosted.
func (p *Prefs) TauntCool() int {
	n, err := strconv.Atoi(p.Get(KeyTauntCool).Value)
	if err != nil {
		return game.DefaultTauntCool
	}
	return n
}

// EndSound is the path of the player's soundbite, "" for none. The file is checked when it is
// set, not here: endsound.Load reads it again when a game starts.
func (p *Prefs) EndSound() string { return p.Get(KeyEndSound).Value }

// Volume is the game's sound, 0 (off) to 100.
func (p *Prefs) Volume() int {
	n, err := strconv.Atoi(p.Get(KeyVolume).Value)
	if err != nil {
		return DefaultVolume
	}
	return n
}

// Music is the game's music, 0 (off) to 100, as a share of the volume.
func (p *Prefs) Music() int {
	n, err := strconv.Atoi(p.Get(KeyMusic).Value)
	if err != nil {
		return DefaultMusic
	}
	return n
}

// Reticle is whether the page draws the reticle on the ground under the cursor.
func (p *Prefs) Reticle() bool { return ParseOnOff(p.Get(KeyReticle).Value, true) }

// ReticleSize is the ground reticle's size, MinReticleSize to MaxReticleSize percent.
func (p *Prefs) ReticleSize() int {
	n, err := strconv.Atoi(p.Get(KeyReticleSize).Value)
	if err != nil {
		return DefaultReticleSize
	}
	return n
}

// Taunts is the taunt lines this player's survivor shouts, a bit a line (game.TauntLines).
// The host takes it when they join, so a change applies from their next join.
func (p *Prefs) Taunts() uint16 {
	m, err := ParseTaunts(p.Get(KeyTaunts).Value)
	if err != nil {
		return game.DefaultTauntLines
	}
	return m
}

// TauntFavourite is the name of the line a double tap of J shouts, "" for a random one. It may
// be a line off in Taunts: the page then plays a random one.
func (p *Prefs) TauntFavourite() string {
	v := p.Get(KeyTauntFav).Value
	if v == TauntRandom {
		return ""
	}
	return v
}

// SlackToken is the Slack bot token, "" when none is set.
func (p *Prefs) SlackToken() string { return p.Get(KeySlackToken).Value }

// SlackChannel is the channel hosted games are announced in, "" when none is set: an ID as
// typed, or a name starting with #.
func (p *Prefs) SlackChannel() string { return p.Get(KeySlackChannel).Value }

// Slack is the token and the channel, and whether both are set, which announcing a game
// needs: one without the other is not half an announcement, it is none.
func (p *Prefs) Slack() (token, channel string, on bool) {
	token, channel = p.SlackToken(), p.SlackChannel()
	return token, channel, token != "" && channel != ""
}

// Set validates a value and writes it to the file. It returns the normalised value. A value
// that normalises to nothing, which only a key whose default is nothing accepts, is taken out
// of the file as Unset does, rather than written as a blank.
func Set(name, raw string) (string, error) {
	k, ok := Lookup(name)
	if !ok {
		return "", unknownKey(name)
	}
	n, err := k.Parse(raw)
	if err != nil {
		return "", err
	}
	if n != "" && k.Check != nil {
		if err := k.Check(n); err != nil {
			return "", err
		}
	}
	return n, change(func(file map[string]string) {
		if n == "" {
			delete(file, k.Name)
		} else {
			file[k.Name] = n
		}
	})
}

// Unset removes a key from the file, so the default applies again.
func Unset(name string) error {
	k, ok := Lookup(name)
	if !ok {
		return unknownKey(name)
	}
	return change(func(file map[string]string) { delete(file, k.Name) })
}

// change reads the file, applies f and writes it back, holding a lock on the directory's
// lock file throughout: two tds writing at once (a game page saving VOLUME while the launcher
// in another terminal saves a setting) would otherwise each rename a whole file over the
// other's, and the later one would drop the other's change.
func change(f func(file map[string]string)) error {
	path, err := Path()
	if err != nil {
		return err
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	lock, err := os.OpenFile(filepath.Join(dir, LockFile), os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		return err
	}
	defer lock.Close() // closing lets go of the lock
	if err := syscall.Flock(int(lock.Fd()), syscall.LOCK_EX); err != nil {
		return fmt.Errorf("cannot lock %s: %w", lock.Name(), err)
	}
	file, err := readFile()
	if err != nil {
		return err
	}
	f(file)
	return writeFile(file)
}

// LockFile is what change locks, beside the prefs: never the prefs file itself, which a
// write replaces by a rename.
const LockFile = ".prefs.lock"

func unknownKey(name string) error {
	return fmt.Errorf("unknown setting %q; settings: %s", name, strings.Join(KeyNames(), ", "))
}

// retired are keys an older td wrote that mean nothing now. Reading one is no error, and the
// next write leaves it out. AUTOUPDATE went with the background update: td now only says
// when a newer one is out.
var retired = map[string]bool{"AUTOUPDATE": true}

// readFile reads the raw KEY=VALUE pairs. Unknown keys are kept, so a newer td's setting
// survives an older td writing the file; retired ones are dropped.
func readFile() (map[string]string, error) {
	out := map[string]string{}
	path, err := Path()
	if err != nil {
		return out, err
	}
	f, err := os.Open(path)
	if os.IsNotExist(err) {
		return out, nil
	}
	if err != nil {
		return out, fmt.Errorf("cannot read %s: %w", path, err)
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		name := strings.ToUpper(strings.TrimSpace(key))
		if retired[name] {
			continue
		}
		out[name] = trimQuotes(strings.TrimSpace(value))
	}
	if err := sc.Err(); err != nil {
		return out, fmt.Errorf("cannot read %s: %w", path, err)
	}
	return out, nil
}

// writeFile writes the whole file through a temporary file and a rename: a file half written
// by an interrupted command would be read as a broken one on every run afterwards. Mode 600,
// because SLACK_TOKEN is a secret; a file an older td wrote 644 is tightened on its next write,
// since the rename puts this file, mode and all, in its place.
func writeFile(values map[string]string) error {
	path, err := Path()
	if err != nil {
		return err
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	var b strings.Builder
	b.WriteString("# td preferences. Change with: td config KEY VALUE, or the launcher's settings.\n")
	known := map[string]bool{}
	for _, k := range Keys {
		known[k.Name] = true
		if v, ok := values[k.Name]; ok {
			fmt.Fprintf(&b, "%s=%s\n", k.Name, v)
		}
	}
	var rest []string
	for k := range values {
		if !known[k] {
			rest = append(rest, k)
		}
	}
	sort.Strings(rest)
	for _, k := range rest {
		fmt.Fprintf(&b, "%s=%s\n", k, values[k])
	}
	tmp, err := os.CreateTemp(dir, ".prefs-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.WriteString(b.String()); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Chmod(tmp.Name(), 0o600); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

func trimQuotes(s string) string {
	if len(s) >= 2 && (s[0] == '"' || s[0] == '\'') && s[len(s)-1] == s[0] {
		return s[1 : len(s)-1]
	}
	return s
}

// maxName is the longest name kept. The host shortens names further for its HUD; this only
// stops a pasted paragraph from becoming somebody's name.
const maxName = 24

func parseName(s string) (string, error) {
	s = strings.Join(strings.Fields(s), " ")
	if s == "" {
		return "", fmt.Errorf("a name cannot be empty")
	}
	for _, r := range s {
		if r < 0x20 || r == 0x7f {
			return "", fmt.Errorf("a name cannot hold control characters")
		}
	}
	if r := []rune(s); len(r) > maxName {
		s = string(r[:maxName])
	}
	return s, nil
}

func parseDifficulty(s string) (string, error) {
	d, err := game.ParseDifficulty(s)
	if err != nil {
		return "", err
	}
	return strings.ToLower(d.String()), nil
}

func parseMode(s string) (string, error) {
	m, err := game.ParseMode(s)
	if err != nil {
		return "", err
	}
	return m.String(), nil
}

func parseWipe(s string) (string, error) {
	r, err := game.ParseWipe(s)
	if err != nil {
		return "", err
	}
	return r.String(), nil
}

func parseSecondLoot(s string) (string, error) {
	l, err := game.ParseSecondLoot(s)
	if err != nil {
		return "", err
	}
	return l.String(), nil
}

func parseEvac(s string) (string, error) {
	m, err := game.ParseEvacMode(s)
	if err != nil {
		return "", err
	}
	return m.String(), nil
}

// parseEndSound takes a path to an MP3, made absolute so it means the same file whichever
// directory td runs in, with ~ for the home directory; or nothing for none.
func parseEndSound(s string) (string, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return "", nil
	}
	if strings.ContainsAny(s, "\n\r") {
		return "", fmt.Errorf("%q is not a path", s)
	}
	if s == "~" || strings.HasPrefix(s, "~/") {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", err
		}
		s = filepath.Join(home, s[1:])
	}
	return filepath.Abs(s)
}

// checkEndSound reads the file and measures it, so a file that will not do is refused when it
// is set rather than found out at the end of a game.
func checkEndSound(path string) error {
	_, err := endsound.Load(path)
	return err
}

// ParseWaves reads a game length: 15, 20, 30, 40 or endless (0 reads as endless too).
func ParseWaves(s string) (int, error) {
	s = strings.ToLower(strings.TrimSpace(s))
	if s == "endless" || s == "0" {
		return 0, nil
	}
	n, err := strconv.Atoi(s)
	if err != nil || n == 0 || !game.ValidLastWave(n) {
		return 0, fmt.Errorf("%q is not a game length: 15, 20, 30, 40 or endless", s)
	}
	return n, nil
}

// FormatWaves writes a game length the way ParseWaves reads it.
func FormatWaves(n int) string {
	if n == 0 {
		return "endless"
	}
	return strconv.Itoa(n)
}

func parseWaves(s string) (string, error) {
	n, err := ParseWaves(s)
	if err != nil {
		return "", err
	}
	return FormatWaves(n), nil
}

func parsePort(s string) (string, error) {
	n, err := strconv.Atoi(strings.TrimSpace(s))
	if err != nil || n < 1 || n > 65535 {
		return "", fmt.Errorf("%q is not a port: 1 to 65535", s)
	}
	return strconv.Itoa(n), nil
}

func parseBrowser(s string) (string, error) {
	s = strings.TrimSpace(s)
	switch strings.ToLower(s) {
	case "", BrowserAuto, "fullscreen":
		return BrowserAuto, nil
	case BrowserDefault, "system":
		return BrowserDefault, nil
	case BrowserNone, "off", "no":
		return BrowserNone, nil
	}
	if strings.ContainsAny(s, "\n\r") {
		return "", fmt.Errorf("%q is not a command", s)
	}
	return s, nil
}

// parseSlackToken takes a Slack bot token, or nothing for none. Only a bot token: a user
// token (xoxp-) would post as whoever pasted it, and an app token (xapp-) cannot post at all.
func parseSlackToken(s string) (string, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return "", nil
	}
	if !strings.HasPrefix(s, "xoxb-") || len(s) == len("xoxb-") || strings.IndexFunc(s, unicode.IsSpace) >= 0 {
		return "", fmt.Errorf("not a Slack bot token: a bot token (xoxb-…) is wanted, with no spaces in it")
	}
	return s, nil
}

// parseSlackChannel takes a channel ID as Slack shows it (C0123ABCD), kept as typed, or a
// channel name with or without its #, kept with it; or nothing for none.
func parseSlackChannel(s string) (string, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return "", nil
	}
	if strings.IndexFunc(s, unicode.IsSpace) >= 0 {
		return "", fmt.Errorf("%q is not a Slack channel: a channel has no spaces", s)
	}
	if IsChannelID(s) {
		return s, nil
	}
	name := strings.TrimPrefix(s, "#")
	if name == "" || strings.Contains(name, "#") {
		return "", fmt.Errorf("%q is not a Slack channel: #name or an ID such as C0123ABCD", s)
	}
	return "#" + name, nil
}

// IsChannelID is whether s reads as a Slack conversation ID: C for a channel, G for a private
// one, D for a direct message, then upper-case letters and digits, nine or more in all.
func IsChannelID(s string) bool {
	if len(s) < 9 || !strings.ContainsRune("CGD", rune(s[0])) {
		return false
	}
	for _, r := range s {
		if (r < 'A' || r > 'Z') && (r < '0' || r > '9') {
			return false
		}
	}
	return true
}

// parseVolume takes 0 to 100, with or without a %, and off and on for 0 and the default.
func parseVolume(s string) (string, error) { return parseLevel(s, DefaultVolume) }

// parseMusic is parseVolume with the music's default.
func parseMusic(s string) (string, error) { return parseLevel(s, DefaultMusic) }

func parseLevel(s string, def int) (string, error) {
	v := strings.TrimSuffix(strings.ToLower(strings.TrimSpace(s)), "%")
	switch v {
	case "off", "mute", "no":
		return "0", nil
	case "on", "yes":
		return strconv.Itoa(def), nil
	}
	n, err := strconv.Atoi(strings.TrimSpace(v))
	if err != nil || n < 0 || n > 100 {
		return "", fmt.Errorf("%q is not a volume: 0 (off) to 100", s)
	}
	return strconv.Itoa(n), nil
}

// parseReticleSize takes 50 to 300, with or without a %.
func parseReticleSize(s string) (string, error) {
	v := strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(s), "%"))
	n, err := strconv.Atoi(v)
	if err != nil || n < MinReticleSize || n > MaxReticleSize {
		return "", fmt.Errorf("%q is not a reticle size: %d to %d percent", s, MinReticleSize, MaxReticleSize)
	}
	return strconv.Itoa(n), nil
}

func parseTauntCool(s string) (string, error) {
	v := strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(s), "s"))
	n, err := strconv.Atoi(v)
	if err != nil || n < game.MinTauntCool || n > game.MaxTauntCool {
		return "", fmt.Errorf("%q is not a taunt cooldown: %d to %d seconds", s, game.MinTauntCool, game.MaxTauntCool)
	}
	return strconv.Itoa(n), nil
}

// TauntNames are the taunt lines' names, in line order, the way TAUNTS takes them.
func TauntNames() []string {
	out := make([]string, len(game.TauntLines))
	for i, l := range game.TauntLines {
		out[i] = l.Name
	}
	return out
}

// retiredTaunts are the names of lines td no longer has. A TAUNTS saved before one was
// dropped still parses: ParseTaunts skips the name and keeps the rest of the choice.
var retiredTaunts = map[string]bool{"headshot": true}

// ParseTaunts reads TAUNTS as a mask, bit i for line i: all, none, default, or the names of
// the lines on, separated by commas or spaces, in any case and order, a name twice as once.
// A retired line's name is skipped.
func ParseTaunts(s string) (uint16, error) {
	words := strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return r == ',' || unicode.IsSpace(r) })
	if len(words) == 1 {
		switch words[0] {
		case "all":
			return game.AllTauntLines, nil
		case "none":
			return 0, nil
		case "default":
			return game.DefaultTauntLines, nil
		}
	}
	if len(words) == 0 {
		return 0, fmt.Errorf("no taunt lines named: all, none, or some of %s", strings.Join(TauntNames(), ", "))
	}
	var m uint16
	for _, w := range words {
		if retiredTaunts[w] {
			continue
		}
		i := -1
		for k, l := range game.TauntLines {
			if l.Name == w {
				i = k
			}
		}
		if i < 0 {
			return 0, fmt.Errorf("%q is not a taunt line: all, none, or some of %s", w, strings.Join(TauntNames(), ", "))
		}
		m |= 1 << i
	}
	return m, nil
}

// FormatTaunts writes a mask the way ParseTaunts reads it: all, none, or the names of the
// lines on, in line order.
func FormatTaunts(m uint16) string {
	switch m {
	case game.AllTauntLines:
		return "all"
	case 0:
		return "none"
	}
	var on []string
	for i, l := range game.TauntLines {
		if m&(1<<i) != 0 {
			on = append(on, l.Name)
		}
	}
	return strings.Join(on, ",")
}

func parseTaunts(s string) (string, error) {
	m, err := ParseTaunts(s)
	if err != nil {
		return "", err
	}
	return FormatTaunts(m), nil
}

// TauntRandom is TAUNT_FAVOURITE with no favourite: a random line of those on.
const TauntRandom = "random"

// parseTauntFav reads TAUNT_FAVOURITE: random, or one line's name, in any case.
func parseTauntFav(s string) (string, error) {
	s = strings.ToLower(strings.TrimSpace(s))
	if s == TauntRandom {
		return s, nil
	}
	for _, l := range game.TauntLines {
		if l.Name == s {
			return s, nil
		}
	}
	return "", fmt.Errorf("%q is not a taunt line: %s, or one of %s", s, TauntRandom, strings.Join(TauntNames(), ", "))
}

func parseOnOff(s string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "on", "yes", "true", "1":
		return "on", nil
	case "off", "no", "false", "0":
		return "off", nil
	}
	return "", fmt.Errorf("%q is not on or off", s)
}

// ParseOnOff reads a switch the way people type one: on/off, yes/no, true/false, 1/0.
// Anything else is the fallback, so a hand-edited file with a typo keeps the default rather
// than silently turning something off.
func ParseOnOff(s string, fallback bool) bool {
	v, err := parseOnOff(s)
	if err != nil {
		return fallback
	}
	return v == "on"
}

// TailnetName is asked for the default NAME: the tailnet display name of this machine's
// user. A variable so tests answer without running tailscale.
var TailnetName = func() string {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	self, _, err := tailnet.Status(ctx)
	if err != nil {
		return ""
	}
	return self.Name
}

var (
	nameOnce    sync.Once
	defaultName string
)

// DefaultName is the first word of the tailnet display name, else the login name of the
// user running td, else "player". Asked once per process.
func DefaultName() string {
	nameOnce.Do(func() { defaultName = resolveName(TailnetName) })
	return defaultName
}

func resolveName(fromTailnet func() string) string {
	if f := strings.Fields(fromTailnet()); len(f) > 0 {
		if n, err := parseName(f[0]); err == nil {
			return n
		}
	}
	return LocalUser()
}

// LocalUser is $USER, else the account name, else "player".
func LocalUser() string {
	if v := strings.TrimSpace(os.Getenv("USER")); v != "" {
		return v
	}
	if u, err := user.Current(); err == nil && u.Username != "" {
		return u.Username
	}
	return "player"
}
