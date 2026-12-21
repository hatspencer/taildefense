package tui

import (
	"strings"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/ui"
)

// uninstallView asks how to uninstall: Cancel, picked out to begin with, or one of the two
// ways, each with what it removes under it; and, a way chosen, whether that is really meant,
// No picked out to begin with. It is the one screen that destroys something, so it looks like
// no other: everything in a panel with a thick border in the theme's red, the ways a list
// as any other, and the answer to "are you sure?" two buttons, the destructive one red.
func (m *Model) uninstallView() []string {
	out := []string{gutter + sectionTitle("Uninstall td", "the launcher closes after, and says what went"), ""}
	choices := [uninstallChoices][2]string{
		uninstallCancel: {"Cancel", "keep td as it is"},
		uninstallKeep:   {"Uninstall, keep my settings", "td, its link on PATH and its records go; settings and screenshots stay"},
		uninstallPurge:  {"Uninstall and remove everything", "td and all it wrote go: settings, screenshots, browser profiles"},
	}
	// The panel's inside: the column less the gutter, the border and a cell of padding each
	// side.
	inner := max(m.bodyWidth()-len(gutter)-4, 20)
	// A line of air between choices where the window has the room for it.
	room := max(m.height, 6) - len(m.header(m.bodyWidth(), max(m.height, 6))) - 1 - len(out)
	var body []string
	if m.usure {
		c := choices[m.ucursor]
		body = append(body, ui.StyleFail.Render("Are you sure?")+"  "+ui.StyleBold.Render(c[0]))
		for _, l := range clauses(c[1], inner) {
			body = append(body, ui.StyleDim.Render(l))
		}
		yes := "Yes, uninstall"
		if m.ucursor == uninstallPurge {
			yes = "Yes, remove everything"
		}
		body = append(body, "", button("No, keep td", !m.uyes, false)+"   "+button(yes, m.uyes, true))
	} else {
		air := room >= 2+len(choices)*3+1
		for i, c := range choices {
			if i > 0 && air {
				body = append(body, "")
			}
			row := plainItem(c[0])
			if i == m.ucursor {
				row = selected(c[0])
			}
			body = append(body, row)
			for _, l := range clauses(c[1], inner-len(selectPad)-2) {
				body = append(body, selectPad+"  "+ui.StyleDim.Render(l))
			}
		}
	}
	for i, l := range body {
		body[i] = padTo(ansi.Truncate(l, inner, "…"), inner)
	}
	panel := lipgloss.NewStyle().
		Border(lipgloss.ThickBorder()).
		BorderForeground(ui.StyleFail.GetForeground()).
		Padding(0, 1).
		Render(strings.Join(body, "\n"))
	for _, l := range strings.Split(panel, "\n") {
		out = append(out, gutter+l)
	}
	return out
}

// clauses is text in lines width cells wide: whole where it fits, else a line a clause, broken
// after "; " (what goes, then what stays), and wrapped where a clause is still too wide.
func clauses(text string, width int) []string {
	if ansi.StringWidth(text) <= width {
		return []string{text}
	}
	var out []string
	parts := strings.Split(text, "; ")
	for i, p := range parts {
		if i < len(parts)-1 {
			p += ";"
		}
		out = append(out, hanging(p, width, 0)...)
	}
	return out
}
