package game

import (
	"math"
	"testing"
)

// roled joins a survivor and puts them in role r, as if dealt that outfit.
func roled(t *testing.T, w *World, name string, r Role) *Player {
	t.Helper()
	p, err := w.Join(name, name+"@example")
	if err != nil {
		t.Fatal(err)
	}
	p.Look = p.Look&^15 | uint32(r)
	w.resetPlayer(p)
	return p
}

func closeTo(a, b float32) bool { return math.Abs(float64(a-b)) < 1e-4 }

func TestRolesFollowTheArchetypes(t *testing.T) {
	want := map[Role]string{RoleParamedic: "paramedic", RoleMechanic: "mechanic", RoleHunter: "hunter", RoleStudent: "student",
		RoleBuilder: "builder", RoleNurse: "nurse", RoleBiker: "biker", RoleFarmer: "farmer", RoleSoldier: "ex-soldier", RoleOffice: "office worker"}
	for r, n := range want {
		if ArchetypeNames[r] != n || RolePassives[r] == "" {
			t.Errorf("role %d is %q with %q", r, ArchetypeNames[r], RolePassives[r])
		}
	}
}

func TestParamedicRevivesFaster(t *testing.T) {
	ticks := func(r Role) int {
		w := NewGame(5, DiffNormal)
		p, m := roled(t, w, "ana", r), roled(t, w, "bo", RoleOffice)
		m.Alive, m.X, m.Y = false, p.X+.5, p.Y
		o := Order{Kind: OrderRevive, Mate: int(m.ID), X: m.X, Y: m.Y}
		n := 1
		for w.actRevive(p, &o) {
			n++
		}
		if !m.Alive {
			t.Fatalf("%s did not revive", ArchetypeNames[r])
		}
		return n
	}
	fast, slow := ticks(RoleParamedic), ticks(RoleNurse)
	if want := int(math.Ceil(reviveTime * paramedicRevive * TickRate)); fast > want+1 || fast >= slow {
		t.Fatalf("a paramedic revives in %d ticks, anyone else in %d", fast, slow)
	}
}

func TestNurseMedkits(t *testing.T) {
	w := NewGame(5, DiffNormal)
	n, o := roled(t, w, "ana", RoleNurse), roled(t, w, "bo", RoleParamedic)
	if n.MedkitMax() != nurseKits || o.MedkitMax() != medkitMax {
		t.Fatalf("medkits carried: nurse %d, paramedic %d", n.MedkitMax(), o.MedkitMax())
	}
	heal := func(p *Player) float32 {
		p.HP, p.Heal, p.Hurt = 10, medkitTime, 0
		w.Step()
		return p.HP - 10
	}
	if hn, ho := heal(n), heal(o); hn <= ho {
		t.Fatalf("a nurse's medkit heals %.3f a tick, a paramedic's %.3f", hn, ho)
	}
}

func TestMechanicRepairsFaster(t *testing.T) {
	gain := func(r Role) float32 {
		w := NewGame(5, DiffNormal)
		p := roled(t, w, "ana", r)
		p.Gold = 100000
		x, y := int(p.X)+1, int(p.Y)+2
		if err := w.Build(p, SWall, x, y); err != nil {
			t.Fatal(err)
		}
		s := &w.Structs[w.StructAt(x, y)]
		s.HP = 1
		w.repair(p, w.StructAt(x, y))
		return s.HP - 1
	}
	if m, o := gain(RoleMechanic), gain(RoleBuilder); !closeTo(m, o*mechanicRepair) {
		t.Fatalf("a mechanic mends %.3f a tick, a builder %.3f", m, o)
	}
}

func TestBuilderBuildsForLess(t *testing.T) {
	w := NewGame(5, DiffNormal)
	p := roled(t, w, "ana", RoleBuilder)
	price := int32(float32(Structs[STurretGun].Price) * builderPrice)
	p.Gold = price
	if err := w.Build(p, STurretGun, int(p.X)+1, int(p.Y)+2); err != nil {
		t.Fatal(err)
	}
	if p.Gold != 0 {
		t.Fatalf("a builder paid %d for a %d turret", price-p.Gold, Structs[STurretGun].Price)
	}
	if o := roled(t, w, "bo", RoleMechanic); o.Price(STurretGun) != Structs[STurretGun].Price {
		t.Fatal("a mechanic builds for less")
	}
}

func TestHunterReachesFurtherWithGunsOnly(t *testing.T) {
	w := NewGame(5, DiffNormal)
	h, o := roled(t, w, "ana", RoleHunter), roled(t, w, "bo", RoleSoldier)
	if hr, or := w.playerStats(h).Range, w.playerStats(o).Range; !closeTo(hr, or*hunterReach) {
		t.Fatalf("a hunter's pistol reaches %.2f, a soldier's %.2f", hr, or)
	}
	for _, p := range []*Player{h, o} {
		p.Weapons[WCrowbar] = WeaponState{Owned: true, Ammo: 1}
		p.Cur = WCrowbar
	}
	if hr, or := w.playerStats(h).Range, w.playerStats(o).Range; hr != or {
		t.Fatalf("a hunter's crowbar reaches %.2f, a soldier's %.2f", hr, or)
	}
}

func TestStudentSprintsLonger(t *testing.T) {
	w := NewGame(5, DiffNormal)
	drain := func(r Role) float32 {
		p := roled(t, w, ArchetypeNames[r], r)
		p.Stamina, p.Sprint, p.Moving = 1, true, true
		p.stepStamina()
		return 1 - p.Stamina
	}
	if s, o := drain(RoleStudent), drain(RoleBiker); !closeTo(s, o*studentDrain) {
		t.Fatalf("a student spends %.4f a tick, a biker %.4f", s, o)
	}
}

func TestBikerMovesFaster(t *testing.T) {
	w := NewGame(5, DiffNormal)
	b, o := roled(t, w, "ana", RoleBiker), roled(t, w, "bo", RoleStudent)
	if !closeTo(b.Speed(), o.Speed()*(1+bikerSpeed)) {
		t.Fatalf("a biker walks %.2f, a student %.2f", b.Speed(), o.Speed())
	}
}

func TestFarmerIsTougher(t *testing.T) {
	w := NewGame(5, DiffNormal)
	f, o := roled(t, w, "ana", RoleFarmer), roled(t, w, "bo", RoleOffice)
	if f.MaxHP != o.MaxHP+farmerHP || f.HP != f.MaxHP {
		t.Fatalf("a farmer has %.0f of %.0f HP, an office worker %.0f", f.HP, f.MaxHP, o.MaxHP)
	}
}

func TestSoldierReloadsFaster(t *testing.T) {
	w := NewGame(5, DiffNormal)
	s, o := roled(t, w, "ana", RoleSoldier), roled(t, w, "bo", RoleHunter)
	if sr, or := w.playerStats(s).Reload, w.playerStats(o).Reload; !closeTo(sr, or*soldierReload) {
		t.Fatalf("a soldier reloads in %.2f, a hunter in %.2f", sr, or)
	}
	for _, p := range []*Player{s, o} {
		p.Weapons[p.Cur].Ammo = 0
		w.Reload(p)
	}
	if s.Weapons[s.Cur].Reload >= o.Weapons[o.Cur].Reload {
		t.Fatalf("a soldier's reload runs %.2f, a hunter's %.2f", s.Weapons[s.Cur].Reload, o.Weapons[o.Cur].Reload)
	}
}

// A gun picked up empty starts reloading at once, in the picker's own time.
func TestSoldierReloadsAGunPickedUpEmpty(t *testing.T) {
	w := NewGame(5, DiffNormal)
	s, o := roled(t, w, "ana", RoleSoldier), roled(t, w, "bo", RoleHunter)
	for _, p := range []*Player{s, o} {
		w.Guns = append(w.Guns, Gun{Kind: WRifle, X: p.X, Y: p.Y})
		w.pickUp(p, len(w.Guns)-1)
	}
	want := tunedTimer(WeaponStats(WRifle, [NumTracks]uint8{}).Reload * soldierReload)
	if sr, or := s.Weapons[WRifle].Reload, o.Weapons[WRifle].Reload; sr != want || or <= sr {
		t.Fatalf("an empty rifle picked up reloads in %.2f for a soldier (want %.2f), %.2f for a hunter", sr, want, or)
	}
}

func TestOfficeWorkerEarnsMore(t *testing.T) {
	w := NewGame(5, DiffNormal)
	if g := roled(t, w, "ana", RoleOffice).bounty(100); g != 110 {
		t.Fatalf("an office worker's 100 gold kill pays %d", g)
	}
	if g := roled(t, w, "bo", RoleFarmer).bounty(100); g != 100 {
		t.Fatalf("a farmer's 100 gold kill pays %d", g)
	}
}

// The tenth is carried from kill to kill, so the small bounties, of a few coins each, pay it
// too and not only the kills of ten gold and up.
func TestOfficeWorkerEarnsMoreFromSmallKills(t *testing.T) {
	w := NewGame(5, DiffNormal)
	p := roled(t, w, "ana", RoleOffice)
	for _, g := range []int32{1, 2, 3, 5, 6, 8} {
		var sum int32
		for range 1000 {
			sum += p.bounty(g)
		}
		if want := 1100 * g; sum < want-1 || sum > want+1 {
			t.Errorf("a thousand %d gold kills pay an office worker %d, want %d", g, sum, want)
		}
	}
}

func TestRestartKeepsTheRole(t *testing.T) {
	w := NewGame(5, DiffNormal)
	p := roled(t, w, "ana", RoleFarmer)
	nw := w.Restart(6)
	if q := nw.Players[p.ID]; q.Role() != RoleFarmer || q.MaxHP != 100+farmerHP {
		t.Fatalf("after a restart: %s with %.0f HP", q.Archetype(), q.MaxHP)
	}
}
