package game

import "testing"

// A taunt keeps the line its player chose (TauntChoice) for the pages: a line on in their
// mask is kept, a line off or past the last is the walk, and a taunt without a choice clears
// the last. A refused taunt keeps what was. World.Check holds the line to the mask, and a
// join with fewer lines forgets one no longer on.
func TestATauntKeepsTheLineChosen(t *testing.T) {
	w := newBare(7)
	p, _ := w.Join("ana", "ana@example")
	p.TauntLines = 1<<1 | 1<<3 | 1<<13
	for _, c := range []struct {
		line, want uint8
		why        string
	}{
		{2, 2, "line 1, on"},
		{0, 0, "the walk after a chosen line"},
		{14, 14, "the last line, on"},
		{1, 0, "line 0, off"},
		{4, 4, "line 3, on"},
		{15, 0, "one past the last line"},
		{255, 0, "far past the last line"},
	} {
		p.TauntCool = 0
		if err := w.Taunt(p, c.line); err != nil {
			t.Fatalf("%s: %v", c.why, err)
		}
		if p.TauntLine != c.want {
			t.Errorf("%s: chose %d, kept %d, want %d", c.why, c.line, p.TauntLine, c.want)
		}
		if err := w.Check(); err != nil {
			t.Fatalf("%s: %v", c.why, err)
		}
	}
	p.TauntCool = 0
	if err := w.Taunt(p, 4); err != nil {
		t.Fatal(err)
	}
	if err := w.Taunt(p, 2); err == nil || p.TauntLine != 4 {
		t.Errorf("a taunt still cooling: %v, line %d, want refused and 4", err, p.TauntLine)
	}
	p.SetTauntLines(1 << 3)
	if p.TauntLine != 4 {
		t.Errorf("a join keeping line 3 on forgot it: %d", p.TauntLine)
	}
	p.SetTauntLines(1 << 1)
	if p.TauntLine != 0 {
		t.Errorf("a join with line 3 off kept it: %d", p.TauntLine)
	}
	p.TauntLine = 2
	p.TauntLines = 0
	if err := w.Check(); err == nil {
		t.Error("the check let a line off in the mask pass")
	}
}
