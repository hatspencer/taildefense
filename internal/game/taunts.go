package game

// The lines a taunt shouts (J), in the order of the page's recordings (web/src/sound/taunt.ts,
// TAUNT_LINES): a short name each, as the TAUNTS setting writes them, and the words. Which of
// them a survivor shouts is their player's own choice (Player.TauntLines), carried to every
// page; the sim never reads it, so a taunt with every line off still pulls the creeps and
// still counts, and is only silent.
var TauntLines = [NumTauntLines]struct{ Name, Text string }{
	{"fuck-you", "Fuck you!"},
	{"turtles", "I like turtles!"},
	{"name", "What is your name?"},
	{"creep", "'Cause I'm a creep, I'm a weirdo..."},
	{"starwarz", "Star Warz is overrated!"},
	{"brother", "Brother, eww!"},
	{"scum", "Stop right there, criminal scum!"},
	{"bankruptcy", "I declare bankruptcy!"},
	{"cookie", "Put that cookie down!"},
	{"britney", "It's Britney, bitch!"},
	{"christmas", "Merry Christmas, you filthy animal!"},
	{"english", "English, motherfucker, do you speak it?"},
	{"lobby", "Back to the lobby, Bobby!"},
	{"loot", "Loot or shoot, that is the question."},
}

// NumTauntLines is how many lines there are: one bit each in a mask of them, a uint16.
const NumTauntLines = 14

// AllTauntLines is the mask with every line on. DefaultTauntLines is what a survivor shouts
// whose player chose nothing, or whose td said nothing (a join, a record or a welcome without
// a mask): every line but "Fuck you!" and "Star Warz is overrated!", as the owner asked. The
// page has the same mask as DEFAULT_TAUNT_LINES (internal/web/taunts_test.go holds the two
// equal).
const (
	AllTauntLines     uint16 = 1<<NumTauntLines - 1
	DefaultTauntLines uint16 = AllTauntLines &^ (1<<0 | 1<<4)
)

// TauntChoice is the line a taunt shouts as the frame carries it (Player.TauntLine): line,
// i+1 for line i, when line i is on in mask, else 0, the pages' own walk over the lines on.
// A line the player has off, or past the last, is not refused: their TAUNTS stays the limit.
func TauntChoice(mask uint16, line uint8) uint8 {
	if line == 0 || line > NumTauntLines || mask&(1<<(line-1)) == 0 {
		return 0
	}
	return line
}

// SetTauntLines gives p the lines their TAUNTS has now (a join brings it), and forgets a
// chosen line that is no longer among them.
func (p *Player) SetTauntLines(m uint16) {
	p.TauntLines = m
	p.TauntLine = TauntChoice(m, p.TauntLine)
}
