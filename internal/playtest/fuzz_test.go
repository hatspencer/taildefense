package playtest

import (
	"encoding/binary"
	"fmt"
	"math"
	"math/rand/v2"
	"testing"

	"taildefense/internal/game"
	"taildefense/internal/netplay"
)

// numOps is how many ops a client can send, 1 to numOps: every one there is (netplay.NumOps).
// A restart is refused, and a change of difficulty or a longer game is the host's, player
// 0's, as Session.Do has it.
const numOps = netplay.NumOps - 1

// commandSize is how many fuzz bytes make one command: player, op, A, B, X, Y, T, and how many
// ticks to play after it.
const commandSize = 11

// command reads one command from fuzz bytes. Positions run over the whole wire range, far
// off the map included; A, B and T take any value, as a broken or hostile client could send.
// One in sixteen, by the ticks byte, the player leaves or comes back before it (OpAway).
func command(b []byte) (pl uint8, c netplay.Cmd, ticks int, away bool) {
	pl = b[0]
	c = netplay.Cmd{Op: 1 + b[1]%numOps, A: b[2], B: b[3],
		X: float32(binary.LittleEndian.Uint16(b[4:])) / 8, Y: float32(binary.LittleEndian.Uint16(b[6:])) / 8,
		T: binary.LittleEndian.Uint16(b[8:])}
	if c.Op == netplay.OpChat {
		c.Text = "hi"
	}
	return pl, c, int(b[10] % 8), b[10] >= 0xf0
}

// maxCommands bounds one fuzz input.
const maxCommands = 64

// armForFuzz arms the survivors with a kit the seed picks, each seed a different blade first,
// then takes the second survivor's evolutions off again (and Worldbreaker), every track still
// full, so a command to evolve a weapon can land too.
func armForFuzz(t *testing.T, s *Session, seed uint64) {
	t.Helper()
	if err := s.Arm(Kit(len(Blades)) + Kit(seed%uint64(len(Blades)))); err != nil {
		t.Fatal(err)
	}
	p := s.W.Players[1]
	for k := range p.Weapons {
		p.Weapons[k].Evo, p.Weapons[k].Breaker = 0, false
	}
}

// toRadio makes the wave under way a radio game's last and ends it, its queue spent and its
// creeps dead, so the radio opens.
func toRadio(t *testing.T, s *Session) {
	t.Helper()
	w := s.W
	if !w.RadioEvac() {
		t.Fatal("not a radio game")
	}
	w.LastWave, w.QueueHead = w.Wave, len(w.Queue)
	for i := range w.Creeps {
		if w.Creeps[i].Home == 0 {
			w.Creeps[i].HP = 0
		}
	}
	for i := 0; i < 10*game.TickRate && !w.RadioOpen(); i++ {
		if err := s.Step(); err != nil {
			t.Fatal(err)
		}
	}
	if !w.RadioOpen() {
		t.Fatalf("the radio did not open: phase %d, evac stage %d", w.Phase, w.Evac.Stage)
	}
}

// radioHuey sets a standing survivor at the foot of the mast, the creeps about it dead, and
// has them throw its switch with the radio open: the Huey is radioed and inbound.
func radioHuey(t *testing.T, s *Session) {
	t.Helper()
	w := s.W
	mi, _ := w.RadioMast()
	if w.Paused >= 0 {
		_ = s.Do(uint8(w.Paused), netplay.Cmd{Op: netplay.OpPause})
	}
	pl := -1
	for i, o := range w.Players {
		if o.Alive && !o.Connected {
			_ = s.Do(uint8(i), netplay.Cmd{Op: OpAway}) // back
		}
		if o.Alive && o.Connected && pl < 0 {
			pl = i
		}
	}
	if pl < 0 || w.Paused >= 0 {
		t.Fatalf("nobody standing to throw the switch (%d), the game paused by %d", pl, w.Paused)
	}
	m, p := &w.Sites[mi], w.Players[pl]
	x, y := m.SX, m.SY+1.5
	for r := float32(1.5); r <= 4; r += .5 {
		if game.CanStand(w, m.SX, m.SY+r) {
			x, y = m.SX, m.SY+r
			break
		}
	}
	// Set down there, the survivor stays: a leap or a dash under way lands where it was going.
	for i := 0; i < 5*game.TickRate && d2(p.X, p.Y, x, y) > 1; i++ {
		p.X, p.Y = x, y
		if err := s.Step(); err != nil {
			t.Fatal(err)
		}
	}
	for try := 0; try < 4 && w.Phase != game.PhaseEvac; try++ {
		// A hit starts the throw over: the creeps are put down, the mast's guards, an ambush
		// the throw springs and the wave under way.
		for i := range w.Creeps {
			w.Creeps[i].HP = 0
		}
		if err := s.Do(uint8(pl), netplay.Cmd{Op: netplay.OpLoot, T: uint16(mi)}); err != nil {
			t.Fatal(err)
		}
		for i := 0; i < 8*game.TickRate && w.Phase != game.PhaseEvac; i++ {
			if err := s.Step(); err != nil {
				t.Fatal(err)
			}
		}
	}
	if w.Phase != game.PhaseEvac || w.Evac.Stage != game.EvacInbound {
		t.Fatalf("the mast's switch radioed no Huey: phase %d, evac stage %d", w.Phase, w.Evac.Stage)
	}
}

// kneelAtAltar sets the first two survivors, connected and up, at the shrine's altar, its guards
// dead, and has both search it: both kneel, the altar not yet open.
func kneelAtAltar(t *testing.T, s *Session) {
	t.Helper()
	w := s.W
	if w.Paused >= 0 {
		_ = s.Do(uint8(w.Paused), netplay.Cmd{Op: netplay.OpPause})
	}
	si, _ := w.Altar()
	if si < 0 || w.Phase == game.PhaseOver || w.Phase == game.PhaseEvac {
		t.Fatalf("no altar to open: site %d, phase %d", si, w.Phase)
	}
	st := &w.Sites[si]
	sin, cos := math.Sincos(float64(st.Yaw))
	clear := func() {
		for i := range w.Creeps {
			if c := &w.Creeps[i]; int(c.Home) == si+1 || d2(c.X, c.Y, st.SX, st.SY) < 30*30 {
				c.HP = 0
			}
		}
	}
	clear()
	for pl := range uint8(2) {
		p := w.Players[pl]
		if !p.Connected {
			_ = s.Do(pl, netplay.Cmd{Op: OpAway}) // back
		}
		if !p.Alive {
			p.Alive, p.Respawn = true, 0
		}
		p.HP = p.MaxHP
		p.X, p.Y = st.SX+float32(cos)*3, st.SY+float32(sin)*3 // in the court, off the altar
		if err := s.Do(pl, netplay.Cmd{Op: netplay.OpLoot, T: uint16(si)}); err != nil {
			t.Fatal(err)
		}
	}
	// Through the ambushes that setting foot in the court and kneeling spring.
	for range 2 * game.TickRate {
		clear()
		if err := s.Step(); err != nil {
			t.Fatal(err)
		}
	}
	clear()
}

// stormOverShrine leaves only the shrine's guards on the map and has a storm break on the next
// tick: its first lightning is due then, and strikes one of them.
func stormOverShrine(t *testing.T, s *Session) {
	t.Helper()
	si, _ := s.W.Altar()
	for i := range s.W.Creeps {
		if c := &s.W.Creeps[i]; int(c.Home) != si+1 {
			c.HP = 0
		}
	}
	if err := s.Step(); err != nil {
		t.Fatal(err)
	}
	s.Storm = true
}

// ghostAhead leaves the outline of a wall destroyed in the way of the weapon art survivor pl
// asks for with c, u of the way to where it lands, and the team's wait for Rebuild all over, so
// whoever presses it puts the wall up under the art. It returns its tile, or false for no art or
// no free ground there. Call it before the command.
func (s *Session) ghostAhead(pl uint8, c netplay.Cmd, u float32) (tx, ty int, ok bool) {
	w, p := s.W, s.W.Players[pl]
	if c.Op != netplay.OpAbility || c.A != game.AbDash || !p.Cur.HasArt() || !p.Alive || p.Art != game.ArtNone || p.ArtCool > 0 {
		return 0, 0, false
	}
	dx, dy := c.X-p.X, c.Y-p.Y
	d := float32(math.Hypot(float64(dx), float64(dy)))
	if d < 1 {
		return 0, 0, false
	}
	u *= min(d, game.ArtRange(p)) / d
	tx, ty = int(p.X+dx*u), int(p.Y+dy*u)
	if w.At(tx, ty).Solid() || w.StructAt(tx, ty) >= 0 {
		return 0, 0, false
	}
	w.Structs = append(w.Structs, game.Structure{Kind: game.SWall, X: int16(tx), Y: int16(ty), W: 1, H: 1, Level: 1, Owner: int8(pl), Ghost: true})
	w.FixAt = 0
	return tx, ty, true
}

// mess plays a wave on a world while players give the commands in data between its ticks,
// and fails on the first panic or broken invariant. The seed picks the map, the difficulty
// (Hard and Brutal are played at night), the kit the survivors are armed with and, one time
// in four, a radio game: its radio open, or (half of those) its Huey radioed and inbound.
// One time in two the host has chosen the least taunt cooldown, and in a pad game two survivors
// kneel at the shrine's altar, for the commands to break off or let be. One time in two a storm
// breaks over the shrine as the commands begin. One time in two every weapon art has a destroyed
// wall's outline where it lands (ghostAhead), for a Rebuild all to put up.
func mess(t *testing.T, seed uint64, data []byte) *Session {
	nd := uint64(game.NumDifficulties)
	evac := game.EvacModePad
	if seed/nd/64%4 == 1 {
		evac = game.EvacModeRadio
	}
	s := NewEvac(seed/nd%64, game.Difficulty(seed%nd), 3, evac)
	w := s.W
	if seed/nd/256%2 == 1 {
		w.TauntCool = game.MinTauntCool // the host's TAUNT_COOLDOWN at its least
	}
	armForFuzz(t, s, seed)
	// The third survivor is down, to be revived; the wave is under way, with creeps about.
	w.Players[2].Alive, w.Players[2].HP, w.Players[2].Respawn = false, 0, 60
	w.PhaseLeft = game.Dt
	for i := 0; i < 3*game.TickRate; i++ {
		if err := s.Step(); err != nil {
			t.Fatal(err)
		}
	}
	if w.RadioEvac() {
		toRadio(t, s)
		if seed/nd/256%2 == 1 {
			radioHuey(t, s)
		}
	} else if seed/nd/512%2 == 1 {
		kneelAtAltar(t, s)
	}
	if seed/nd/1024%2 == 1 {
		stormOverShrine(t, s)
	}
	for _, p := range w.Players {
		p.Gold = 50000
		p.Ult = 1
	}
	for len(data) >= commandSize {
		pl, c, ticks, away := command(data)
		data = data[commandSize:]
		if away {
			_ = s.Do(pl%uint8(len(w.Players)), netplay.Cmd{Op: OpAway})
		}
		if seed/nd/2048%2 == 1 {
			s.ghostAhead(pl%uint8(len(w.Players)), c, 1)
		}
		_ = s.Do(pl%uint8(len(w.Players)), c)
		if err := s.W.Check(); err != nil {
			t.Fatalf("after %+v between ticks: %v", c, err)
		}
		for i := 0; i < ticks; i++ {
			if err := s.Step(); err != nil {
				t.Fatalf("after %+v: %v", c, err)
			}
		}
	}
	for i := 0; i < game.TickRate; i++ {
		if err := s.Step(); err != nil {
			t.Fatal(err)
		}
	}
	return s
}

// letBe is commands enough for the altar to open, every one from the third survivor, who is down.
func letBe() []byte {
	b := make([]byte, commandSize*30)
	for i := 0; i < len(b); i += commandSize {
		b[i], b[i+10] = 2, 7
	}
	return b
}

// dropsOut is commands in which the first two survivors, all that stand, drop out one after the
// other and come back, the third down all the while.
func dropsOut() []byte {
	b := make([]byte, commandSize*4)
	for i, pl := range []byte{0, 1, 0, 1} {
		b[i*commandSize], b[i*commandSize+10] = pl, 0xf7
	}
	return b
}

// The last ones up dropping out of the fuzzer's game, on Hard, does not end it.
func TestTheFuzzersDropsEndNoGame(t *testing.T) {
	s := mess(t, uint64(game.DiffHard), dropsOut())
	if w := s.W; w.Phase == game.PhaseOver || w.Players[2].Alive || !w.Players[0].Connected || !w.Players[1].Connected {
		t.Fatalf("phase %s, the third up %v, the others here %v %v", w.Phase, w.Players[2].Alive, w.Players[0].Connected, w.Players[1].Connected)
	}
}

// The fuzzer's game with two at the altar is one: let be, the altar opens to them.
func TestTheFuzzersAltarOpensToTwo(t *testing.T) {
	if s := mess(t, uint64(game.NumDifficulties)*512+1, letBe()); s.Altars != 1 {
		t.Fatalf("%d altars opened together", s.Altars)
	}
}

// twoLeave is the second and third survivors leaving between the same two ticks.
func twoLeave() []byte {
	b := make([]byte, commandSize*2)
	b[0], b[10] = 1, 0xf0
	b[commandSize], b[commandSize+10] = 2, 0xf7
	return b
}

// A team down to one survivor as lightning strikes: its shrine's second guards go on the tick
// one of the others is struck, and the strike finds those still there.
func TestLightningAsATeamLeaves(t *testing.T) {
	for seed := uint64(1); seed <= 4; seed++ {
		s := New(seed, game.DiffNormal, 2)
		if err := s.Step(); err != nil {
			t.Fatal(err)
		}
		stormOverShrine(t, s)
		was := len(s.W.Creeps)
		_ = s.Do(1, netplay.Cmd{Op: OpAway})
		if err := s.Step(); err != nil {
			t.Fatalf("seed %d: %v", seed, err)
		}
		struck := false
		for _, b := range s.W.Blasts {
			struck = struck || b.Kind == 8
		}
		if len(s.W.Creeps) >= was || !struck {
			t.Errorf("seed %d: %d creeps became %d, lightning %v: want fewer as it strikes", seed, was, len(s.W.Creeps), struck)
		}
	}
}

// walledArt is a seed and commands for mess: the first survivor draws a Flash Draw out of the
// armory's door, takes the launcher in hand, and a teammate's Rebuild all puts a wall up where
// it lands.
func walledArt() (uint64, []byte) {
	seed := uint64(game.NumDifficulties) * 2048
	for Blades[Kit(seed).Blade(0)].Kind != game.WKatana {
		seed++
	}
	var b []byte
	give := func(pl, op, a uint8, x, y float32, ticks byte) {
		b = append(b, pl, op-1, a, 0)
		b = binary.LittleEndian.AppendUint16(b, uint16(x*8))
		b = binary.LittleEndian.AppendUint16(b, uint16(y*8))
		b = append(b, 0, 0, ticks)
	}
	w := NewEvac(seed/uint64(game.NumDifficulties)%64, game.Difficulty(seed%uint64(game.NumDifficulties)), 1, game.EvacModePad).W
	a := &w.Structs[w.Armory]
	give(0, netplay.OpAbility, game.AbDash, a.CX(), a.CY()+20, 1)
	give(0, netplay.OpSelect, uint8(game.WLauncher), 0, 0, 1)
	give(1, netplay.OpFixAll, 0, 0, 0, 7)
	return seed, b
}

// The fuzzer's game with a wall in an art's way is one: the art is drawn, the wall goes up.
func TestTheFuzzersArtMeetsAWall(t *testing.T) {
	seed, b := walledArt()
	s := mess(t, seed, b)
	if p := s.W.Players[0]; p.Swings == 0 || p.Cur != game.WLauncher {
		t.Errorf("%d swings, weapon %d in hand", p.Swings, p.Cur)
	}
	for i := range s.W.Structs {
		if st := &s.W.Structs[i]; st.Alive && st.Kind == game.SWall && st.Owner == 0 {
			return
		}
	}
	t.Error("no wall went up in the art's way")
}

// Any commands, in any order, any number between two ticks, leave the world sound. Run the
// fuzzer with ./build.sh fuzz [time].
func FuzzCommands(f *testing.F) {
	r := rand.New(rand.NewPCG(1, 2))
	for n := 0; n < 8; n++ {
		b := make([]byte, commandSize*40)

		for i := range b {
			b[i] = byte(r.Uint32())
		}
		f.Add(uint64(n), b)
	}
	// Radio games (mess): one with the radio open, one with the Huey radioed.
	nd := uint64(game.NumDifficulties)
	f.Add(nd*64+1, make([]byte, commandSize*8))
	f.Add(nd*320+1, make([]byte, commandSize*8))
	// Two at the shrine's altar.
	f.Add(nd*512+1, letBe())
	// A team down to one as a storm breaks.
	f.Add(nd*1024+1, twoLeave())
	// The last ones up drop out, on Hard.
	f.Add(uint64(game.DiffHard), dropsOut())
	// A wall rebuilt where an art lands.
	seed, b := walledArt()
	f.Add(seed, b)
	f.Fuzz(func(t *testing.T, seed uint64, data []byte) {
		// A long input is many short ones played end to end; the fuzzer learns faster from these.
		if len(data) > maxCommands*commandSize {
			data = data[:maxCommands*commandSize]
		}
		mess(t, seed, data)
	})
}

// Thousands of random commands, aimed at the things in the world rather than anywhere, so
// they mostly land: attacks on creeps that exist, sales of structures that stand, builds and
// casts next to the survivor, the ultimate with its meter full.
func TestRandomCommandsBreakNothing(t *testing.T) {
	n := 4
	if testing.Short() {
		n = 1
	}
	var carpet carpetMet
	var arts artsMet
	for seed := uint64(1); seed <= uint64(n); seed++ {
		// A subtest a seed, so a panic says which.
		t.Run(fmt.Sprintf("seed %d", seed), func(t *testing.T) { randomCommands(t, seed, &carpet, &arts) })
	}
	t.Logf("another weapon taken in hand in %d arts, a wall rebuilt in the way of %d", arts.swapped, arts.walled)
	if !t.Failed() && (arts.swapped == 0 || arts.walled == 0) {
		t.Errorf("another weapon taken in hand in %d arts, a wall rebuilt in the way of %d", arts.swapped, arts.walled)
	}
	// Over the seeds together: a run is called a few times a seed, and one seed in six calls none.
	if !t.Failed() && (carpet.locked == 0 || carpet.sold == 0 || carpet.runs == 0) {
		t.Errorf("carpet bombing refused while locked %d times, sold %d, called %d", carpet.locked, carpet.sold, carpet.runs)
	}
}

// carpetMet counts how often the random commands met carpet bombing: refused while locked, sold
// and called.
type carpetMet struct{ locked, sold, runs int }

// artsMet counts how often the random commands met a weapon art under way: with another weapon
// taken in hand, and with a wall rebuilt in its way.
type artsMet struct{ swapped, walled int }

// draw has survivor pl begin the weapon art of a blade they own at a point about them. Half the
// time another weapon is taken in hand at once, and half the time a wall is rebuilt in its way;
// the team's wait for Rebuild all is left as it was, for the commands to meet.
func (m *artsMet) draw(s *Session, pl uint8, r *rand.Rand) {
	w, p := s.W, s.W.Players[pl]
	k := game.WeaponKind(r.IntN(int(game.NumWeapons)))
	for n := 0; n < int(game.NumWeapons) && !(k.HasArt() && p.Weapons[k].Owned); n++ {
		k = (k + 1) % game.NumWeapons
	}
	if !p.Alive || w.Paused >= 0 || s.Do(pl, netplay.Cmd{Op: netplay.OpSelect, A: uint8(k)}) != nil {
		return
	}
	p.ArtCool = 0
	c := netplay.Cmd{Op: netplay.OpAbility, A: game.AbDash, X: p.X + (r.Float32()*2-1)*8, Y: p.Y + (r.Float32()*2-1)*8}
	tx, ty, ghost, fixAt := 0, 0, false, w.FixAt
	if r.IntN(2) == 0 {
		tx, ty, ghost = s.ghostAhead(pl, c, .4+.6*r.Float32())
	}
	defer func() { w.FixAt = fixAt }()
	if s.Do(pl, c) != nil || p.Art == game.ArtNone {
		return
	}
	if in := game.WeaponKind(r.IntN(int(game.NumWeapons))); r.IntN(2) == 0 && in != k && s.Do(pl, netplay.Cmd{Op: netplay.OpSelect, A: uint8(in)}) == nil {
		m.swapped++
	}
	if !ghost {
		return
	}
	for i := range w.Players {
		if s.Do(uint8(i), netplay.Cmd{Op: netplay.OpFixAll}) == nil {
			break
		}
	}
	if w.StructAt(tx, ty) >= 0 {
		m.walled++
	}
}

func randomCommands(t *testing.T, seed uint64, carpet *carpetMet, arts *artsMet) {
	r := rand.New(rand.NewPCG(seed, 3))
	ra := rand.New(rand.NewPCG(seed, 4)) // what is done to the weapon arts
	// Seed 4 is a radio game: its radio open from the start, its Huey radioed halfway.
	evac := game.EvacModePad
	if seed == 4 {
		evac = game.EvacModeRadio
	}
	s := NewEvac(seed, game.Difficulty(seed%uint64(game.NumDifficulties)), 3, evac)
	w := s.W
	armForFuzz(t, s, seed)
	w.PhaseLeft = game.Dt
	if evac == game.EvacModeRadio {
		for i := 0; i < 3*game.TickRate; i++ {
			if err := s.Step(); err != nil {
				t.Fatal(err)
			}
		}
		toRadio(t, s)
	}
	for _, p := range w.Players {
		p.Gold = 1 << 20
	}
	// Rebuild all is met done and refused while the team waits for it, and the generator's
	// repair ordered and refused while it waits after a hit.
	fixes, waits, mends, held := 0, 0, 0, 0
	// Flares are dropped, and refused now and then.
	unlit := 0
	// Carpet bombing is asked for while it is locked, then sold and called once it is found.
	locked, sold, runs := 0, 0, 0
	w.Carpet = false
	for _, p := range w.Players {
		p.Abil[game.AbAirstrike].Lv = game.AbilityTop(game.AbAirstrike, false)
	}
	defer func() {
		if !t.Failed() && (fixes == 0 || waits == 0) {
			t.Errorf("seed %d: rebuild all done %d times, refused for the wait %d", seed, fixes, waits)
		}
		if !t.Failed() && (mends == 0 || held == 0) {
			t.Errorf("seed %d: the generator's repair ordered %d times, refused after a hit %d", seed, mends, held)
		}
		carpet.locked, carpet.sold, carpet.runs = carpet.locked+locked, carpet.sold+sold, carpet.runs+runs
		t.Logf("carpet bombing refused while locked %d times, sold %d, called %d", locked, sold, runs)
	}()
	defer func() {
		t.Logf("%d flares dropped, %d refused", s.Flares, unlit)
		if !t.Failed() && (s.Flares == 0 || unlit == 0) {
			t.Errorf("seed %d: flares dropped %d times, refused %d", seed, s.Flares, unlit)
		}
	}()
	for i := 0; i < 2000; i++ {
		if i == 1000 && w.RadioOpen() {
			radioHuey(t, s)
		}
		if i%500 == 250 && seed == 3 && w.Phase != game.PhaseOver {
			// Seed 3 has two at the shrine's altar now and then, till it is open.
			if si, _ := w.Altar(); si >= 0 {
				kneelAtAltar(t, s)
			}
		}
		if i == 1000 {
			w.Carpet = true // the mast found (game.World.findCarpet)
		}
		pl := uint8(r.IntN(len(w.Players)))
		p := w.Players[pl]
		if r.IntN(40) == 0 {
			// Gone a while, or back: what was built and fought round them meanwhile is met.
			_ = s.Do(pl, netplay.Cmd{Op: OpAway})
		}
		if ra.IntN(25) == 0 {
			arts.draw(s, pl, ra)
		}
		c := netplay.Cmd{Op: 1 + uint8(r.IntN(int(numOps))), A: uint8(r.IntN(10)), B: uint8(r.IntN(5)),
			X: p.X + (r.Float32()*2-1)*12, Y: p.Y + (r.Float32()*2-1)*12}
		if o := w.Players[r.IntN(len(w.Players))]; o != p && r.IntN(8) == 0 {
			// A wall right on a teammate, there or gone, up or down: to be refused.
			c.Op, c.A, c.X, c.Y = netplay.OpBuild, uint8(game.SWall), o.X, o.Y
		}
		switch r.IntN(3) {
		case 0:
			if len(w.Creeps) > 0 {
				c.T = w.Creeps[r.IntN(len(w.Creeps))].ID
			}
		case 1:
			c.T = uint16(r.IntN(len(w.Structs)))
		case 2:
			c.T = uint16(r.IntN(len(w.Sites)))
		}
		switch c.Op {
		case netplay.OpPause:
			if r.IntN(4) > 0 {
				continue // a game paused most of the time plays nothing
			}
		case netplay.OpRestart:
			continue // refused in a playtest (Session.Do): a draw wasted
		case netplay.OpDifficulty:
			c.A %= uint8(game.NumDifficulties)
		case netplay.OpTaunt:
			// A line from the dice already drawn, 0 to 19: the walk, lines on and off in the
			// survivor's mask, and past the last line (game.TauntChoice).
			c.A = c.A*2 + c.B%2
		case netplay.OpAbility:
			c.A %= game.NumAbilities
			p.Ult = 1
			if r.IntN(3) == 0 {
				c.A, p.Abil[game.AbAirstrike].Cool = game.AbAirstrike, 0
			}
		case netplay.OpBuyAbility:
			// The airstrike's next level half the time, at the armory's door: locked, sold, or
			// at its top.
			if a := &w.Structs[w.Armory]; r.IntN(2) == 0 && p.Alive {
				c.A = game.AbAirstrike
				// On the first free ground out from the door: something may have been built on it.
				for y := a.CY() + float32(a.H)/2 + 1; y < a.CY()+game.ShopRadius; y += .5 {
					if game.CanStand(w, a.CX(), y) {
						p.X, p.Y = a.CX(), y
						break
					}
				}
			}
		case netplay.OpFlare:
			// One in hand most of the time: few of these survivors ever stand at the armory.
			if p.Flares == 0 && r.IntN(4) > 0 {
				p.Flares = 1
			}
		case netplay.OpRepair:
			// The generator half the time, hurt if it is not, and now and then a brute set on
			// it to keep hitting it while the survivors try to mend it.
			if r.IntN(2) == 0 {
				c.T = uint16(w.Core)
				core := &w.Structs[w.Core]
				if core.HP > core.MaxHP*.9 {
					core.HP = core.MaxHP * .7
				}
				if r.IntN(3) == 0 && w.Phase != game.PhaseOver && w.SpawnCreep(game.CBrute, float32(core.X)-1, core.CY()) {
					b := &w.Creeps[len(w.Creeps)-1]
					b.Siege, b.SiegeLeft = int16(w.Core), 10
				}
			}
		case netplay.OpPickWeapon:
			// One of the two when a choice is up, most of the time; else whatever A was.
			if p.Offering() && r.IntN(4) > 0 {
				c.A = uint8(p.Offer[r.IntN(2)])
			}
		case netplay.OpDeeper:
			if p.DeeperSite > 0 && r.IntN(4) > 0 {
				c.T = uint16(p.DeeperSite - 1)
			}
		case netplay.OpFixAll:
			// Something knocked down first, most of the time, so there is a ghost to put back
			// in the wave, a creep perhaps on its ground.
			if si := r.IntN(len(w.Structs)); r.IntN(4) > 0 && si != w.Core && w.Structs[si].Alive {
				w.Structs[si].HP = 0
				if err := s.Step(); err != nil {
					t.Fatalf("seed %d: knocking down %d: %v", seed, si, err)
				}
			}
		}
		waited, hit := w.FixWait() > 0, w.CoreFixWait() > 0
		top := game.AbilityTop(game.AbAirstrike, false)
		err := s.Do(pl, c)
		if c.Op == netplay.OpFlare && err != nil {
			unlit++
		}
		if c.A == game.AbAirstrike && p.Abil[c.A].Lv >= top {
			switch {
			case c.Op == netplay.OpBuyAbility && err != nil && !w.Carpet && w.AtArmory(p):
				locked++
			case c.Op == netplay.OpBuyAbility && err == nil && p.Abil[c.A].Lv > top:
				sold++
			case c.Op == netplay.OpAbility && err == nil && p.Abil[c.A].Lv > top:
				runs++
			}
		}
		if c.Op == netplay.OpFixAll {
			switch {
			case err == nil:
				fixes++
			case waited:
				waits++
			}
		}
		if c.Op == netplay.OpRepair && int(c.T) == w.Core && p.Alive {
			switch {
			case err == nil:
				mends++
			case hit:
				held++
			}
		}
		if err := s.W.Check(); err != nil {
			t.Fatalf("seed %d: after %+v between ticks: %v", seed, c, err)
		}
		for k := r.IntN(4); k > 0; k-- {
			if err := s.Step(); err != nil {
				t.Fatalf("seed %d: after %+v: %v", seed, c, err)
			}
		}
	}
}
