package netplay

import (
	"errors"
	"math"
	"slices"
	"sort"

	"taildefense/internal/endsound"
	"taildefense/internal/game"
)

// Soundbites: each player may bring one MP3 of their own (END_SOUND), sent to the host once when
// they join. When a game ends the host sends the MVP's, and only theirs, to everyone, and each
// page plays it in place of the victory or defeat cue. Everyone is told which players have one
// (MsgSoundbites), so a page that sees the game end knows whether to wait for the MVP's or play
// its own cue at once.
//
// The MVP is the one the page's field report names (web/src/hud/mvp.ts), worked out here from the
// same numbers the frames carry; web/test/mvp-fixture.json pins the two to the same answers. The
// page plays what comes only if it names the MVP the page found itself, so the two can never
// play different sounds, only fall back to the cue.

// standing is what the MVP is chosen by, as a frame carries it to the page.
type standing struct {
	ID        uint8
	Connected bool
	Kills     uint32
	Damage    uint32
}

// standings reads the players of w as the page sees them: in the frame's order, with kills and
// damage clamped to the page's u32.
func standings(w *game.World) []standing {
	out := make([]standing, 0, len(w.Players))
	for _, p := range w.Players {
		out = append(out, standing{ID: p.ID, Connected: p.Connected, Kills: p.Kills,
			Damage: uint32(min(uint64(max(p.Damage, 0)), math.MaxUint32))})
	}
	return out
}

// mvp is the field report's MVP: the players ranked as the report lists them (those still here
// first, then by kills, then by damage, ties kept in the frame's order), and of those the first
// with the most of kills plus damage over a billion, if that is more than nothing. Floating
// point on purpose, as the page reckons it.
func mvp(ps []standing) (uint8, bool) {
	s := slices.Clone(ps)
	sort.SliceStable(s, func(i, j int) bool {
		a, b := s[i], s[j]
		if a.Connected != b.Connected {
			return a.Connected
		}
		if a.Kills != b.Kills {
			return a.Kills > b.Kills
		}
		return a.Damage > b.Damage
	})
	best, bv := -1, 0.0
	for i, p := range s {
		if v := float64(p.Kills) + float64(p.Damage)/1e9; v > bv {
			best, bv = i, v
		}
	}
	if best < 0 {
		return 0, false
	}
	return s[best].ID, true
}

// biteMsg is a soundbite a player's reader took, checked, for the tick loop.
type biteMsg struct {
	p   *peer
	mp3 []byte
	err error // why it is not one
}

// soundbite keeps a player's soundbite, or tells them why it was not taken.
func (s *Server) soundbite(m biteMsg) {
	p := m.p
	if p.gone {
		return
	}
	if m.err != nil {
		s.cfg.Log("%s's soundbite was not taken: it %v", p.name, m.err)
		s.toast(p, 2, "your soundbite was not taken: the file %v", m.err)
		return
	}
	s.bites[p.player.ID] = m.mp3
	s.cfg.Log("%s brought a soundbite of %d KiB", p.name, len(m.mp3)>>10)
	s.tellBites()
}

// biteMask is a bit per player ID with a soundbite.
func (s *Server) biteMask() uint8 {
	var m uint8
	for id, b := range s.bites {
		if b != nil {
			m |= 1 << id
		}
	}
	return m
}

// tellBites tells everyone who has a soundbite now.
func (s *Server) tellBites() {
	m := outMsg{MsgSoundbites, []byte{s.biteMask()}}
	for _, q := range s.peers {
		if q.gone {
			continue
		}
		select {
		case q.out <- m:
		default:
		}
	}
}

// sendMVPSound sends everyone the soundbite of the game's MVP, if they have one. It goes
// before the frame that ends the game in each TCP queue; over UDP that frame may come first, and
// the page waits a moment for it.
func (s *Server) sendMVPSound(w *game.World) {
	id, ok := mvp(standings(w))
	if !ok || int(id) >= len(s.bites) || s.bites[id] == nil {
		return
	}
	m := outMsg{MsgMVPSound, append([]byte{id}, s.bites[id]...)}
	for _, q := range s.peers {
		if q.gone {
			continue
		}
		select {
		case q.out <- m:
		default:
		}
	}
}

// SendSoundbite sends the host this player's soundbite, once, after joining.
func (c *Client) SendSoundbite(mp3 []byte) error { return c.writeTCP(MsgSoundbite, mp3) }

// DecodeSoundbites reads who has a soundbite: a bit per player ID.
func DecodeSoundbites(p []byte) (uint8, error) {
	if len(p) != 1 {
		return 0, errShort
	}
	return p[0], nil
}

// DecodeMVPSound reads the MVP's soundbite: their ID and the MP3, checked as the END_SOUND
// setting checks a file, since the host is not trusted to have.
func DecodeMVPSound(p []byte) (uint8, []byte, error) {
	if len(p) < 2 {
		return 0, nil, errShort
	}
	if p[0] >= game.MaxPlayers {
		return 0, nil, errors.New("a soundbite for no player")
	}
	if _, err := endsound.Check(p[1:]); err != nil {
		return 0, nil, errors.New("the MVP's soundbite " + err.Error())
	}
	return p[0], p[1:], nil
}

// hostLimit is the most bytes a message from the host of type typ may claim: the MVP's
// soundbite no more than a soundbite can be, everything else maxMessage.
func hostLimit(typ byte) uint64 {
	switch typ {
	case MsgMVPSound:
		return 1 + endsound.MaxBytes
	case MsgSoundbites:
		return 1
	}
	return maxMessage
}
