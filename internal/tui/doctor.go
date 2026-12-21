package tui

import (
	"strings"
	"sync"
)

// doctorWriter takes td doctor's report as it is written and puts each finished line into the
// session at once, so the Doctor screen shows each check as it comes in rather than all of
// them when the slowest has answered.
type doctorWriter struct {
	sess *Session
	mu   sync.Mutex
	part string   // a line not yet finished
	all  []string // every finished line
}

// doctorStream empties the session's report for a run of the checks starting now and returns
// the writer that fills it.
func (s *Session) doctorStream() *doctorWriter {
	s.mu.Lock()
	s.doc = []string{}
	s.mu.Unlock()
	return &doctorWriter{sess: s}
}

func (w *doctorWriter) Write(p []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.part += string(p)
	i := strings.LastIndexByte(w.part, '\n')
	if i < 0 {
		return len(p), nil
	}
	w.all = append(w.all, strings.Split(w.part[:i], "\n")...)
	w.part = w.part[i+1:]
	lines := append([]string(nil), w.all...)
	w.sess.mu.Lock()
	if w.sess.docRunning {
		w.sess.doc = lines
	}
	w.sess.mu.Unlock()
	return len(p), nil
}

// lines is the whole report, a line not finished by a newline included.
func (w *doctorWriter) lines() []string {
	w.mu.Lock()
	defer w.mu.Unlock()
	out := append([]string(nil), w.all...)
	if w.part != "" {
		out = append(out, w.part)
	}
	for len(out) > 0 && out[len(out)-1] == "" {
		out = out[:len(out)-1]
	}
	return out
}
