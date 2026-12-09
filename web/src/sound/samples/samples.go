// Package samples is the few of the page's recordings that td itself plays: the taunt lines,
// which the launcher's Taunts screen plays on p so a player hears what they switch on.
//
// The page inlines every recording in this folder into its bundle (web/build.mjs), and a
// go:embed cannot reach up out of a package's own folder, so this file sits beside them: one
// copy in git, embedded straight from here, with no build step between.
package samples

import (
	"embed"
	"fmt"
)

//go:embed impacts/shout_*.mp3
var shouts embed.FS

// Voices are the taunt's two voices, as the page names its recording sets: shout_m, shout_f.
const Voices = "mf"

// Shout is the recording of taunt line in voice 'm' or 'f'; line is an index into
// game.TauntLines, which is in the same order.
func Shout(voice byte, line int) ([]byte, error) {
	return shouts.ReadFile(fmt.Sprintf("impacts/shout_%c_%d.mp3", voice, line))
}
