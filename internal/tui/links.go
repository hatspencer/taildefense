package tui

import (
	"net/url"
	"strings"

	"github.com/charmbracelet/x/ansi"

	"taildefense/internal/ui"
)

// linksView is Help & links in room lines: each page a row of its own, its label and its
// address in one column beside the labels, or under the hints where the column is narrow; what
// it is under it, dim; and what the last one opened said. Too long a list scrolls.
func (m *Model) linksView(room int) []string {
	out := []string{gutter + sectionTitle("Help & links", "each opens in your browser"), ""}
	width := m.bodyWidth() - len(gutter) - 2
	labelW := 0
	for _, l := range links {
		labelW = max(labelW, ansi.StringWidth(l.label))
	}
	col := len(selectPad) + labelW + 3
	beside := width-col >= linkMinW
	var rows []string
	at := 0
	for i, l := range links {
		picked := i == m.hcursor
		label := plainItem(l.label)
		if picked {
			label, at = selected(l.label), len(rows)
		}
		if beside {
			rows = append(rows, gutter+padTo(label, col)+linkTo(l.url, urlText(l.url, width-col), picked), gutter+itemNote(l.hint))
			continue
		}
		indent := selectPad + "  "
		rows = append(rows, gutter+label, gutter+itemNote(l.hint),
			gutter+indent+linkTo(l.url, urlText(l.url, width-len(indent)), picked))
	}
	var tail []string
	if m.notice != "" {
		tail = []string{"", gutter + m.noticeText()}
	}
	out = append(out, m.scrolled(rows, at, room-len(out)-len(tail))...)
	return append(out, tail...)
}

// linkMinW is the narrowest the column of addresses beside the labels may be.
const linkMinW = 24

// linkTo is addr as a link to u: the terminal's own hyperlink where colour is on, the link's
// colour when picked out and dim when not; the text alone with colour off.
func linkTo(u, addr string, picked bool) string {
	if !colorOn() {
		return addr
	}
	st := ui.StyleDim
	if picked {
		st = ui.StyleLink
	}
	return ansi.SetHyperlink(u) + st.Render(addr) + ansi.ResetHyperlink()
}

// urlText is u as a person reads it, in at most w cells: the host, without www, and the
// path, without the query or a closing slash, cut at its end when it is longer. The link opens
// the whole address, and choosing it says the whole address.
func urlText(u string, w int) string {
	p, err := url.Parse(u)
	if err == nil && p.Host != "" {
		u = strings.TrimPrefix(p.Host, "www.") + strings.TrimSuffix(p.Path, "/")
	}
	return ansi.Truncate(u, max(w, 1), "…")
}
