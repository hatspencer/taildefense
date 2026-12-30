package game

import "fmt"

// Wounds: going down costs something that a break does not give back. Every time a survivor
// goes down they carry one more wound, up to the difficulty's Wounds, and each takes woundShare
// off the most health they can hold, whoever gets them up and however. A medkit seen through
// without a hit treats one, and a place that patches the searcher up treats them all. So a
// medkit is worth carrying at full health, and the next fall is nearer than the last.

// woundShare is the share of full health one wound keeps a survivor from holding.
const woundShare = .15

// WoundShare is woundShare, for the client.
func WoundShare() float32 { return woundShare }

// HPCap is the most health p can hold with the wounds they carry.
func (p *Player) HPCap() float32 { return p.MaxHP * (1 - woundShare*float32(p.Wounds)) }

// heal gives p hp health, never past what their wounds let them hold.
func (p *Player) heal(hp float32) { p.HP = max(p.HP, min(p.HPCap(), p.HP+hp)) }

// wound is p going down: one more to carry, up to the difficulty's most.
func (w *World) wound(p *Player) {
	if p.Wounds < w.diff().Wounds {
		p.Wounds++
	}
}

// treat is a medkit of p's seen through: one wound the less.
func (w *World) treat(p *Player) {
	if p.Wounds == 0 {
		return
	}
	p.Wounds--
	if p.Wounds == 0 {
		w.toast(p, 1, "your wounds are treated")
		return
	}
	w.toast(p, 1, "a wound treated, %d left", p.Wounds)
}

// maxWounds is the most any difficulty lets a survivor carry: one lowered mid-game leaves the
// wounds already there.
func maxWounds() uint8 {
	var m uint8
	for _, d := range Difficulties {
		m = max(m, d.Wounds)
	}
	return m
}

// woundsNote is what a survivor who went down is told of their wounds, "" when they carry none.
func (p *Player) woundsNote() string {
	switch p.Wounds {
	case 0:
		return ""
	case 1:
		return "  ·  you carry a wound: a medkit treats it"
	}
	return fmt.Sprintf("  ·  you carry %d wounds: a medkit treats one", p.Wounds)
}
