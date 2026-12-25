// Package playtest plays whole games of taildefense with nobody at the keys: bots give the
// commands a client would, through the host's own command path, and after every tick the
// world's invariants are checked and a replica is rebuilt from the wire to see it agrees.
// Every command is logged with its tick, so a game replays exactly from its seed and log.
package playtest

import (
	"errors"
	"fmt"
	"math"
	"math/rand/v2"
	"slices"
	"strings"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// Entry is one command as it was given: before the tick after Tick.
type Entry struct {
	Tick   uint32
	Player uint8
	Cmd    netplay.Cmd
}

// OpAway is no client's op but the playtest's own, logged as the others are: the player
// leaves, or, gone, comes back (game.World.Leave, game.World.Join), as a dropped connection
// does. What a survivor left behind on the map, and the world built round them while they
// were away, are then played as a real game has them.
const OpAway uint8 = 0

// Session is a game being played. W is the host's world.
type Session struct {
	W   *game.World
	Log []Entry
	// Hold keeps the generator standing and the bots in money: it is mended before every
	// tick, and every break each survivor has gold to arm and build as the wave asks, so a
	// game of bots that play worse than people still reaches the late waves and their bosses.
	// Only on the tick the evac Huey leaves is it down to nothing instead, as a last blow would
	// have it: a mended generator never tries that the evac's end stands.
	Hold bool
	// Kit is how the survivors were armed (Arm), and Tally what they did with it, per player.
	Kit   Kit
	Tally []Tally
	// Drowned counts the creeps that went into water, thrown there by a catapult.
	Drowned int
	// Freed is how many times a bait pit took a creep with a survivor in its hands.
	Freed int
	// Flares is how many flares the survivors dropped, armed or not.
	Flares int
	// NoHash spares Play hashing the world after every tick (Result.Hashes): only the last
	// tick is hashed. A long soak game spent a tenth of its time on hashes nobody reads.
	NoHash bool
	// Storm holds a storm over the map before every tick, its first lightning due at once and
	// the next every few seconds: a storm of its own comes up in 3 waves of 103.
	Storm bool
	// Altars is how many times survivors opened a shrine's altar together.
	Altars int

	// broke is the first broken rule a command met between ticks (coreHeld), which the next
	// Step returns: Do's own error is a refusal, which callers rightly ignore.
	broke error
	// end is how the game ended, once it has: it never changes after.
	end *ending
	// Picked and Deeper count the choices of two made and the deeper searches begun, by command;
	// Lapsed the choices that ran out and took the first; Treated the wounds a medkit or a place
	// treated. The soak checks the bots meet them all.
	Picked, Deeper, Lapsed, Treated int

	rng     *rand.Rand      // the kit's nudges
	stances []stance        // the armed survivors' weapon arts (swap)
	planted map[uint16]bool // the heavies the kit set down that are still alive, by id
	enc     netplay.Encoder
	replica *netplay.Replica
}

// New starts a game on a seed and difficulty with players survivors joined.
func New(seed uint64, diff game.Difficulty, players int) *Session {
	return NewEvac(seed, diff, players, game.EvacModePad)
}

// NewEvac is New for a game whose evac is had as evac says (game.EvacMode): its map is dealt
// for it, as a host deals one.
func NewEvac(seed uint64, diff game.Difficulty, players int, evac game.EvacMode) *Session {
	w := game.NewGameEvac(seed, diff, evac)
	for i := 0; i < players; i++ {
		name := string(rune('a' + i))
		p, err := w.Join(name, name+"@playtest")
		if err != nil {
			panic(err)
		}
		// Each survivor's TAUNTS as a bot's would be (netplay.BotTauntLines), so the replica
		// below is checked to carry every kind of mask.
		p.TauntLines = netplay.BotTauntLines(i)
	}
	s := &Session{W: w}
	s.replica = netplay.NewReplica(w.W, w.H, w.Terrain, 0, w.Seed)
	if err := s.replica.Apply(s.enc.Key(w, w.AtArmory)); err != nil {
		panic(err)
	}
	return s
}

// Do gives a command as player pl, logged for the replay. A refusal is not a failure: bots
// ask for things they cannot have, as players do. Player 0 is the host: what only the server
// carries out, a change of difficulty and a longer game, it carries out as the server does
// for the host (netplay.Server), and refuses to anyone else; a restart, which needs a new
// world, it refuses.
func (s *Session) Do(pl uint8, c netplay.Cmd) error {
	s.Log = append(s.Log, Entry{s.W.Tick, pl, c})
	w, p := s.W, s.W.Players[pl]
	switch {
	case c.Op == OpAway && p.Connected:
		w.Leave(p)
		return nil
	case c.Op == OpAway:
		_, err := w.Join(p.Name, p.Login)
		return err
	case !p.Connected:
		return errors.New("not connected") // the server hears nothing from one who left
	}
	w.Touch(p)
	cur := p.Cur
	var err error
	switch c.Op {
	case netplay.OpRestart:
		err = errors.New("no restarts in a playtest")
	case netplay.OpDifficulty, netplay.OpExtendWaves:
		switch {
		case pl != 0:
			err = errors.New("only the host")
		case c.Op == netplay.OpDifficulty:
			err = w.SetDifficulty(p, game.Difficulty(c.A))
		default:
			err = w.ExtendWaves(p)
		}
	default:
		held := s.coreHeld()
		_, err = netplay.Exec(w, p, c)
		if e := held(); e != nil && s.broke == nil {
			s.broke = fmt.Errorf("tick %d: %w, by %+v", w.Tick, e, c)
		}
	}
	if err == nil && c.Op == netplay.OpFlare {
		s.Flares++
	}
	if err == nil && c.Op == netplay.OpPickWeapon {
		s.Picked++
	}
	if err == nil && c.Op == netplay.OpDeeper {
		s.Deeper++
	}
	if s.Tally != nil && err == nil && c.Op == netplay.OpAbility {
		t := &s.Tally[pl]
		switch {
		case c.A == game.AbUltimate:
			t.Ults[cur]++
			if cur == game.WGreat && p.Weapons[cur].Breaker {
				t.Breaker++
			}
		case c.A == game.AbDash && cur.HasArt():
			t.Arts[cur]++
		case c.A == game.AbAirstrike && p.Abil[c.A].Lv > game.AbilityTop(game.AbAirstrike, false):
			t.Carpets++
		}
	}
	return err
}

// Step plays one tick, then checks the world and the replica the wire builds of it.
func (s *Session) Step() error {
	if s.broke != nil {
		return s.broke
	}
	if s.Hold {
		c := &s.W.Structs[s.W.Core]
		c.HP = c.MaxHP
		if e := &s.W.Evac; s.W.Phase == game.PhaseEvac && e.Stage == game.EvacDeparting && e.Left <= game.Dt {
			c.HP = 0
		}
		if s.W.Phase == game.PhaseBuild {
			for _, p := range s.W.Players {
				p.Gold = max(p.Gold, int32(600*(s.W.Wave+1)))
			}
		}
	}
	if s.Storm {
		s.W.Weather, s.W.WeatherAmt = game.WStorm, 1
	}
	s.charge()
	s.heavies()
	held := s.coreHeld()
	altar, team := s.W.Altar()
	falls := s.falls()
	var offering [game.MaxPlayers]bool
	var wounds [game.MaxPlayers]uint8
	for i, p := range s.W.Players {
		offering[i], wounds[i] = p.Offering(), p.Wounds
	}
	freed := s.holders()
	s.W.Step()
	s.Freed += freed()
	for i, p := range s.W.Players {
		if offering[i] && !p.Offering() {
			s.Lapsed++ // a pick is a command, between ticks: in a tick a choice only runs out
		}
		if p.Wounds < wounds[i] {
			s.Treated++
		}
	}
	if wiped(s.W) && s.falls() == falls {
		return fmt.Errorf("tick %d, wave %d: everyone down ended the game on a tick nobody went down", s.W.Tick, s.W.Wave)
	}
	if err := held(); err != nil {
		return fmt.Errorf("tick %d, wave %d: %w", s.W.Tick, s.W.Wave, err)
	}
	if altar >= 0 && s.W.Sites[altar].Searched {
		hands := s.W.Sites[altar].Hands
		if team && hands < game.AltarHands {
			return fmt.Errorf("tick %d, wave %d: a team's altar opened to %d", s.W.Tick, s.W.Wave, hands)
		}
		if hands >= game.AltarHands {
			s.Altars++
		}
	}
	for _, b := range s.W.Blasts {
		if b.Kind == game.BlastSplash {
			s.Drowned++
		}
	}
	s.forget()
	if err := s.W.Check(); err != nil {
		return fmt.Errorf("tick %d, wave %d: %w", s.W.Tick, s.W.Wave, err)
	}
	if err := s.ended(); err != nil {
		return fmt.Errorf("tick %d, wave %d: %w", s.W.Tick, s.W.Wave, err)
	}
	if err := s.replica.Apply(s.enc.Delta(s.W, s.W.AtArmory)); err != nil {
		return fmt.Errorf("tick %d: replica: %w", s.W.Tick, err)
	}
	if err := agree(s.W, s.replica); err != nil {
		return fmt.Errorf("tick %d, wave %d: replica: %w", s.W.Tick, s.W.Wave, err)
	}
	return nil
}

// falls is how many times survivors have gone down.
func (s *Session) falls() (n int) {
	for _, p := range s.W.Players {
		n += int(p.Tally.Downs)
	}
	return n
}

// wiped reports whether the last tick ended the game for everyone being down (game.World.Wipes),
// told by the note that says so: a generator the creeps brought down leaves none.
func wiped(w *game.World) bool {
	return w.Phase == game.PhaseOver && slices.ContainsFunc(w.Notes, func(n game.Note) bool {
		return strings.HasPrefix(n.Text, "everyone is down")
	})
}

// ending is what a game over is told by.
type ending struct {
	best     int
	stage    game.EvacStage
	uncalled bool
}

// ended reports a game over that went on, or whose end changed: by a later tick, or by a command
// since the last one.
func (s *Session) ended() error {
	w := s.W
	now := ending{w.Best, w.Evac.Stage, w.Evac.Uncalled}
	switch {
	case s.end == nil && w.Phase == game.PhaseOver:
		s.end = &now
	case s.end != nil && w.Phase != game.PhaseOver:
		return fmt.Errorf("the game was over and is in phase %s", w.Phase)
	case s.end != nil && *s.end != now:
		return fmt.Errorf("the game ended as %+v and is now %+v", *s.end, now)
	}
	return nil
}

// coreHeld notes the generator's hit points now, and returns a check for later that it was not
// mended meanwhile while it could not be repaired (game.World.CoreFixWait). What it lacks of its
// most is what is compared, so a tier paid in, which raises both, is no mend.
func (s *Session) coreHeld() func() error {
	w := s.W
	core := &w.Structs[w.Core]
	at, short := w.CoreFixAt, core.MaxHP-core.HP
	return func() error {
		// A tick is counted before survivors act in it, so a wait that ran out with it held
		// for none of it.
		if at <= w.Tick || w.Phase == game.PhaseOver {
			return nil
		}
		if now := core.MaxHP - core.HP; now < short-.01 {
			return fmt.Errorf("the generator was mended from %.2f short to %.2f short while it could not be repaired", short, now)
		}
		return nil
	}
}

// agree reports where a replica differs from the world beyond the wire's rounding.
func agree(w *game.World, r *netplay.Replica) error {
	if r.Tick != w.Tick || r.Phase != w.Phase || r.Wave != w.Wave {
		return fmt.Errorf("tick %d phase %s wave %d, world tick %d phase %s wave %d", r.Tick, r.Phase, r.Wave, w.Tick, w.Phase, w.Wave)
	}
	if r.People != w.People() {
		return fmt.Errorf("people %b, world %b", r.People, w.People())
	}
	if r.WaitingOn != w.WaitingOn() {
		return fmt.Errorf("waiting on %b, world %b", r.WaitingOn, w.WaitingOn())
	}
	if r.Carpet != w.Carpet {
		return fmt.Errorf("carpet bombing found %v, world %v", r.Carpet, w.Carpet)
	}
	if c := w.Closest; w.Phase == game.PhaseOver && (r.ClosePct != c.CorePct() || r.CloseWave != c.Wave || r.LateBy != c.By || r.LateOf != c.Of || r.LateLeft < c.Left-.001 || r.LateLeft > c.Left+.101) {
		return fmt.Errorf("closest calls %d%% in wave %d, %d got %d up with %vs, world %+v", r.ClosePct, r.CloseWave, r.LateBy, r.LateOf, r.LateLeft, c)
	}
	if r.Evac.Stage != w.Evac.Stage || far(r.Evac.X, w.Evac.X) || far(r.Evac.Y, w.Evac.Y) {
		return fmt.Errorf("evac %+v, world %+v", r.Evac, w.Evac)
	}
	if r.Count != len(w.Creeps) {
		return fmt.Errorf("%d creeps, world %d", r.Count, len(w.Creeps))
	}
	for i := range w.Creeps {
		c := &w.Creeps[i]
		if game.CreepKind(r.Kind[c.ID]) != c.Kind {
			return fmt.Errorf("creep %d kind %d, world %d", c.ID, r.Kind[c.ID], c.Kind)
		}
		if far(r.CX[c.ID], c.X) || far(r.CY[c.ID], c.Y) {
			return fmt.Errorf("creep %d at %.2f,%.2f, world %.2f,%.2f", c.ID, r.CX[c.ID], r.CY[c.ID], c.X, c.Y)
		}
	}
	for i := range w.Structs {
		s, v := &w.Structs[i], r.Structs[i]
		if v.Alive != s.Alive || (s.Alive && (v.Kind != s.Kind || v.Level != s.Level || v.Lv != s.Lv || int(v.HP) != int(math.Ceil(float64(max(s.HP, 0)))))) {
			return fmt.Errorf("structure %d %+v, world %+v", i, v, *s)
		}
	}
	if len(r.Players) != len(w.Players) {
		return fmt.Errorf("%d players, world %d", len(r.Players), len(w.Players))
	}
	for i, p := range w.Players {
		v := &r.Players[i]
		if v.Alive != p.Alive || v.Aboard != p.Aboard || v.Lone != p.Lone() || v.Gold != uint64(p.Gold) || v.Kills != uint64(p.Kills) || far(v.X, p.X) || far(v.Y, p.Y) {
			return fmt.Errorf("player %s alive %v waiting %v gold %d kills %d at %.2f,%.2f, world %v %v %d %d %.2f,%.2f",
				p.Name, v.Alive, v.Lone, v.Gold, v.Kills, v.X, v.Y, p.Alive, p.Lone(), p.Gold, p.Kills, p.X, p.Y)
		}
		// What a delta leaves out when it has not changed must still be what the world says.
		if err := agreeKit(p, v); err != nil {
			return fmt.Errorf("player %s: %w", p.Name, err)
		}
	}
	for i, st := range w.Sites {
		if r.Searched[i] != st.Searched || r.Guards[i] != st.Guards {
			return fmt.Errorf("site %d searched %v guards %d, world %v %d", i, r.Searched[i], r.Guards[i], st.Searched, st.Guards)
		}
	}
	return nil
}

func far(a, b float32) bool { return math.Abs(float64(a-b)) > .1 }

// agreeKit compares the slow parts of a player's record, the ones a delta sends only when
// they change.
func agreeKit(p *game.Player, v *netplay.PlayerView) error {
	if v.Name != p.Name || v.Look != p.Look || v.TauntLines != p.TauntLines || v.TauntLine != p.TauntLine {
		return fmt.Errorf("name %q look %x taunt lines %015b line %d, world %q %x %015b %d", v.Name, v.Look, v.TauntLines, v.TauntLine, p.Name, p.Look, p.TauntLines, p.TauntLine)
	}
	if v.Cur != p.Cur || int(v.Ammo) != int(max(p.Weapons[p.Cur].Ammo, 0)) || v.MaxHP != uint16(p.MaxHP) || v.Medkits != p.Medkits || v.Flares != p.Flares || v.Gear != p.Gear {
		return fmt.Errorf("weapon %d ammo %d max hp %d medkits %d flares %d gear %v, world %d %d %.0f %d %d %v",
			v.Cur, v.Ammo, v.MaxHP, v.Medkits, v.Flares, v.Gear, p.Cur, p.Weapons[p.Cur].Ammo, p.MaxHP, p.Medkits, p.Flares, p.Gear)
	}
	for k := range p.Weapons {
		ws := &p.Weapons[k]
		if v.Owned[k] != ws.Owned || (ws.Owned && v.Lv[k] != ws.Lv) {
			return fmt.Errorf("weapon %d owned %v levels %v, world %v %v", k, v.Owned[k], v.Lv[k], ws.Owned, ws.Lv)
		}
	}
	var offer [2]uint8
	if p.Offering() {
		offer = [2]uint8{uint8(p.Offer[0]) + 1, uint8(p.Offer[1]) + 1}
	}
	if v.Wounds != p.Wounds {
		return fmt.Errorf("%d wounds, world %d", v.Wounds, p.Wounds)
	}
	if v.Offer != offer || int(v.DeeperSite) != p.DeeperSite || v.Deepening != (p.Order.Kind == game.OrderLoot && p.Order.Deeper) {
		return fmt.Errorf("offer %v, deeper site %d, deepening %v, world %v %d %v", v.Offer, v.DeeperSite, v.Deepening, offer, p.DeeperSite, p.Order.Deeper)
	}
	for a := range p.Abil {
		if v.Abil[a].Lv != p.Abil[a].Lv {
			return fmt.Errorf("ability %d level %d, world %d", a, v.Abil[a].Lv, p.Abil[a].Lv)
		}
	}
	t, s := &p.Tally, &v.Stats
	if s.Downs != uint64(t.Downs) || s.Revives != uint64(t.Revives) || s.Built != uint64(t.Built) || s.Searched != uint64(t.Searched) ||
		s.Bosses != uint64(t.Bosses) || s.Taken != uint64(t.Taken) || s.Turret != uint64(t.Turret) || v.Damage != uint64(p.Damage) {
		return fmt.Errorf("stats %+v damage %d, world %+v %.0f", *s, v.Damage, *t, p.Damage)
	}
	return nil
}

// Replay plays a logged game again from its seed, checking as it goes, and returns the
// world's hash after every tick.
func Replay(seed uint64, diff game.Difficulty, players int, hold bool, log []Entry, ticks int) ([]uint64, error) {
	s := New(seed, diff, players)
	s.Hold = hold
	hashes := make([]uint64, 0, ticks)
	for i := 0; i < ticks; i++ {
		for len(log) > 0 && log[0].Tick == s.W.Tick {
			_ = s.Do(log[0].Player, log[0].Cmd)
			log = log[1:]
		}
		if err := s.Step(); err != nil {
			return hashes, err
		}
		hashes = append(hashes, s.W.Hash())
	}
	return hashes, nil
}
