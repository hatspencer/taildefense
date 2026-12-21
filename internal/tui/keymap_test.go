package tui

import (
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"
)

// A footer too long for the window drops whole keys and says so, rather than cutting one.
func TestTheFooterDropsWholeKeys(t *testing.T) {
	m := menuModel(t)
	m.screen, m.width, m.height = screenJoin, 40, 20
	got := ansi.Strip(m.footer()[0])
	if ansi.StringWidth(got) > 40 || !strings.HasPrefix(got, gutter+"↑↓ move · enter join") || !strings.HasSuffix(got, " …") {
		t.Errorf("footer at 40: %q", got)
	}
	m.width = 120
	if got := ansi.Strip(m.footer()[0]); got != gutter+"↑↓ move · enter join · a address · r rescan · esc back · ? help" {
		t.Errorf("footer at 120: %q", got)
	}
}

func TestTheScrollbarShowsWhereTheListIs(t *testing.T) {
	plain := func(at, shown, total, h int) string {
		return ansi.Strip(strings.Join(scrollbar(at, shown, total, h), ""))
	}
	for _, c := range []struct {
		at, shown, total, h int
		want                string
	}{
		{0, 10, 10, 10, "          "},
		{0, 5, 10, 4, "┃┃││"},
		{5, 5, 10, 4, "││┃┃"},
		{2, 4, 100, 4, "┃│││"},
		{96, 4, 100, 4, "│││┃"},
		{99, 4, 100, 4, "│││┃"},
		{0, 5, 10, 0, ""},
	} {
		if got := plain(c.at, c.shown, c.total, c.h); got != c.want {
			t.Errorf("scrollbar(%d, %d, %d, %d) = %q, want %q", c.at, c.shown, c.total, c.h, got, c.want)
		}
	}
	rows := withScrollbar([]string{"  a", "  " + strings.Repeat("b", 50)}, 0, 4, 20)
	for i, r := range rows {
		if ansi.StringWidth(r) != 20 {
			t.Errorf("row %d is %d wide: %q", i, ansi.StringWidth(r), ansi.Strip(r))
		}
	}
}
