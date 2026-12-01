package game

// Role is what a survivor's archetype does in the game: each of the ten outfits carries one
// small passive that fits it, dealt with the outfit (dealLook) and kept on a reconnect. The
// passives are small on purpose, about one level of gear each, so a dealt outfit flavours a
// survivor without deciding who is worth having on a team.
type Role uint8

// The roles, in the order of ArchetypeNames and the look's low bits.
const (
	RoleParamedic Role = iota
	RoleMechanic
	RoleHunter
	RoleStudent
	RoleBuilder
	RoleNurse
	RoleBiker
	RoleFarmer
	RoleSoldier
	RoleOffice
)

// RolePassives describe each role's passive, in the order of ArchetypeNames.
var RolePassives = [Archetypes]string{
	"revives in 40% less time",
	"repairs 50% faster",
	"guns reach 10% further",
	"sprints 30% longer",
	"builds for 15% less",
	"medkits heal 50%, carries 4",
	"moves 8% faster",
	"+20 max HP",
	"reloads 15% faster",
	"+10% gold from kills",
}

// The passives' numbers.
const (
	paramedicRevive = .6       // of the revive time
	mechanicRepair  = 1.5      // times the repair speed, at the same gold per hit point
	hunterReach     = 1.1      // times a gun's range; melee is left alone
	studentDrain    = 1. / 1.3 // of the sprint's stamina drain
	builderPrice    = .85      // of a structure's price
	nurseHeal       = .5       // of max HP per medkit
	nurseKits       = 4        // medkits carried
	bikerSpeed      = .08      // more move speed, as one level of Boots
	farmerHP        = 20       // more max HP
	soldierReload   = .85      // of the reload time
	officeGold      = 1.1      // times a kill's own bounty; a shared one is the team's
)

// Role is p's archetype's role.
func (p *Player) Role() Role { return Role(int(p.Look&15) % Archetypes) }

// Passive describes p's passive.
func (p *Player) Passive() string { return RolePassives[p.Role()] }

// ReviveTime is how long p takes to get a teammate back on their feet.
func (p *Player) ReviveTime() float32 {
	if p.Role() == RoleParamedic {
		return reviveTime * paramedicRevive
	}
	return reviveTime
}

// medkitHeal is the share of max HP one of p's medkits heals.
func (p *Player) medkitHeal() float32 {
	if p.Role() == RoleNurse {
		return nurseHeal
	}
	return medkitHeal
}

// MedkitMax is how many medkits p can carry.
func (p *Player) MedkitMax() uint8 {
	if p.Role() == RoleNurse {
		return nurseKits
	}
	return medkitMax
}

// repairMul is how much faster than anyone p repairs.
func (p *Player) repairMul() float32 {
	if p.Role() == RoleMechanic {
		return mechanicRepair
	}
	return 1
}

// Price is what building k costs p. Selling still pays back half of the listed price, which
// is less than a builder paid, so the discount cannot be sold for gold.
func (p *Player) Price(k StructKind) int32 {
	if p.Role() == RoleBuilder {
		return int32(float32(Structs[k].Price) * builderPrice)
	}
	return Structs[k].Price
}

// sprintDrain is how fast a sprint spends p's stamina, a bar a second.
func (p *Player) sprintDrain() float32 {
	if p.Role() == RoleStudent {
		return sprintDrain * studentDrain
	}
	return sprintDrain
}

// speedBonus is the share of move speed p's role adds.
func (p *Player) speedBonus() float32 {
	if p.Role() == RoleBiker {
		return bikerSpeed
	}
	return 0
}

// baseHP is p's max HP before any armor.
func (p *Player) baseHP() float32 {
	if p.Role() == RoleFarmer {
		return 100 + farmerHP
	}
	return 100
}

// ReloadMul is the share of a reload's time p takes.
func (p *Player) ReloadMul() float32 {
	if p.Role() == RoleSoldier {
		return soldierReload
	}
	return 1
}

// rangeMul is how much further p's guns reach; melee reach is the blade's own.
func (p *Player) rangeMul() float32 {
	if p.Role() == RoleHunter && Weapons[p.Cur].Fire != FireMelee {
		return hunterReach
	}
	return 1
}

// bounty is the gold a kill by p's own hand pays them. An office worker's tenth is carried
// in bountyOwed until it makes a whole coin, the way repairs charge theirs, so the small kills
// of a few coins each add up to the tenth more as the big ones do.
func (p *Player) bounty(g int32) int32 {
	if p.Role() != RoleOffice {
		return g
	}
	owed := p.bountyOwed + float32(g)*(officeGold-1)
	coins := int32(owed)
	p.bountyOwed = owed - float32(coins)
	return g + coins
}
