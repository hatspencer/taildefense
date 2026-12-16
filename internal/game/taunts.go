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
	{"headshot", "Boom, headshot!"},
}

// NumTauntLines is how many lines there are: one bit each in a mask of them, a uint16.
const NumTauntLines = 15

// AllTauntLines is the mask with every line on. DefaultTauntLines is what a survivor shouts
// whose player chose nothing, or whose td said nothing (a join, a record or a welcome without
// a mask): every line but "Fuck you!" and "Star Warz is overrated!", as the owner asked. The
// page has the same mask as DEFAULT_TAUNT_LINES (internal/web/taunts_test.go holds the two
// equal).
const (
	AllTauntLines     uint16 = 1<<NumTauntLines - 1
	DefaultTauntLines uint16 = AllTauntLines &^ (1<<0 | 1<<4)
)
