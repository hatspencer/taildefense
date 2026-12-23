package web

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"taildefense/internal/config"
	"taildefense/internal/netplay"
)

// flagsPage is a page's half of /flags, for one session.
type flagsPage struct {
	t           *testing.T
	base, token string
}

func (p flagsPage) do(method, token, origin, body string) (int, string) {
	p.t.Helper()
	r, err := http.NewRequest(method, p.base+"/flags?token="+token, strings.NewReader(body))
	if err != nil {
		p.t.Fatal(err)
	}
	if origin != "" {
		r.Header.Set("Origin", origin)
	}
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		p.t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, string(b)
}

func (p flagsPage) set(key, value string) int {
	p.t.Helper()
	b, _ := json.Marshal(map[string]string{"key": key, "value": value})
	code, _ := p.do(http.MethodPost, p.token, p.base, string(b))
	return code
}

func (p flagsPage) get() map[string]string {
	p.t.Helper()
	code, body := p.do(http.MethodGet, p.token, "", "")
	m := map[string]string{}
	if err := json.Unmarshal([]byte(body), &m); code != http.StatusOK || err != nil {
		p.t.Fatalf("the flags came as %d %.80q: %v", code, body, err)
	}
	return m
}

// flagsSession joins srv's game as td does and hands play the page it serves, until play is done.
func flagsSession(t *testing.T, srv *netplay.Server, play func(p flagsPage)) (base string) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	urls, done := make(chan string, 1), make(chan error, 1)
	go func() {
		_, err := Run(ctx, Options{Addr: srv.Addrs()[0], Name: "ana", Version: "test", Host: "box", Ready: func(p Page) { urls <- p.URL }})
		done <- err
	}()
	defer func() { cancel(); <-done }()
	select {
	case url := <-urls:
		base, token, _ := strings.Cut(url, "/#")
		play(flagsPage{t, base, token})
		return base
	case err := <-done:
		done <- err // for the deferred wait: Fatalf runs it
		t.Fatalf("Run ended early: %v", err)
		return ""
	}
}

// What the page keeps between games (the first steps seen, the pixel view, what WebGPU has
// shown) is there in the next game. Each game has a port of its own, so a browser's
// localStorage, which goes by the port too, was empty every time.
func TestThePagesFlagsOutliveTheGame(t *testing.T) {
	t.Setenv(config.EnvConfigDir, t.TempDir())
	srv, err := netplay.Listen(netplay.ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 3, Version: "test", Host: "box", LocalLogin: "me", LocalName: "me"})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	const ua = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"
	want := map[string]string{
		"td.firstrun":      "1",
		"td.pixel":         "off",
		"td.webgpu-failed": `{"ua":"` + ua + `","at":1798000000000}`,
	}
	first := flagsSession(t, srv, func(p flagsPage) {
		if m := p.get(); len(m) != 0 {
			t.Errorf("a new machine has flags: %v", m)
		}
		for k, v := range want {
			if c := p.set(k, v); c != http.StatusNoContent {
				t.Errorf("setting %s got %d", k, c)
			}
		}
		// An empty value forgets a flag.
		if c := p.set("td.webgpu-proven", ua); c != http.StatusNoContent {
			t.Errorf("setting td.webgpu-proven got %d", c)
		}
		if c := p.set("td.webgpu-proven", ""); c != http.StatusNoContent {
			t.Errorf("forgetting td.webgpu-proven got %d", c)
		}
	})
	// A setting saved in between leaves the flags alone.
	if _, err := config.Set(config.KeyVolume, "30"); err != nil {
		t.Fatal(err)
	}
	// The next game is a new host: the first one may not have seen its player go yet, and
	// would refuse the same login.
	next, err := netplay.Listen(netplay.ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 3, Version: "test", Host: "box", LocalLogin: "me", LocalName: "me"})
	if err != nil {
		t.Fatal(err)
	}
	defer next.Close()
	second := flagsSession(t, next, func(p flagsPage) {
		got := p.get()
		if len(got) != len(want) {
			t.Errorf("the next game has %v, want %v", got, want)
		}
		for k, v := range want {
			if got[k] != v {
				t.Errorf("%s is %q in the next game, want %q", k, got[k], v)
			}
		}
	})
	if first == second {
		t.Fatalf("both games were served at %s: the test needs two ports", first)
	}
	if v := config.Load().Volume(); v != 30 {
		t.Errorf("VOLUME is %d after the flags, want 30", v)
	}
}

// The page can write its own flags and nothing else: not another key, not a value that would
// be a second line of the file, and only with the token and from this origin.
func TestOnlyThePagesFlagsAreTaken(t *testing.T) {
	dir := t.TempDir()
	t.Setenv(config.EnvConfigDir, dir)
	if _, err := config.Set(config.KeyName, "ana"); err != nil {
		t.Fatal(err)
	}
	was, err := os.ReadFile(filepath.Join(dir, config.File))
	if err != nil {
		t.Fatal(err)
	}
	srv, err := netplay.Listen(netplay.ServerConfig{Addrs: []string{"127.0.0.1:0"}, Seed: 3, Version: "test", Host: "box", LocalLogin: "me", LocalName: "me"})
	if err != nil {
		t.Fatal(err)
	}
	defer srv.Close()
	flagsSession(t, srv, func(p flagsPage) {
		for _, c := range []struct{ what, key, value string }{
			{"an unknown key", "td.other", "1"},
			{"a setting", "NAME", "eve"},
			{"a flag by its name in the file", "PAGE_PIXEL", "off"},
			{"no key", "", "1"},
			{"a value too long", "td.pixel", strings.Repeat("x", config.MaxPageFlag+1)},
			{"a second line", "td.pixel", "off\nSLACK_TOKEN=xoxb-1"},
			{"a control character", "td.pixel", "off\x00"},
			{"a value the file would trim", "td.pixel", " off"},
			{"a value the file would unquote", "td.pixel", `"off"`},
		} {
			if code := p.set(c.key, c.value); code != http.StatusBadRequest {
				t.Errorf("%s got %d, want 400", c.what, code)
			}
		}
		ok := `{"key":"td.pixel","value":"off"}`
		for _, c := range []struct {
			what, method, token, origin, body string
			want                              int
		}{
			{"a write with a wrong token", http.MethodPost, "nope", p.base, ok, http.StatusForbidden},
			{"a write from elsewhere", http.MethodPost, p.token, "https://evil.example", ok, http.StatusForbidden},
			{"a read with a wrong token", http.MethodGet, "nope", "", "", http.StatusForbidden},
			{"a read from elsewhere", http.MethodGet, p.token, "https://evil.example", "", http.StatusForbidden},
			{"not JSON", http.MethodPost, p.token, p.base, "td.pixel=off", http.StatusBadRequest},
			{"a body too big", http.MethodPost, p.token, p.base, `{"key":"td.pixel","value":"off","x":"` + strings.Repeat("x", 1<<20) + `"}`, http.StatusBadRequest},
		} {
			if code, _ := p.do(c.method, c.token, c.origin, c.body); code != c.want {
				t.Errorf("%s got %d, want %d", c.what, code, c.want)
			}
		}
	})
	if now, _ := os.ReadFile(filepath.Join(dir, config.File)); !bytes.Equal(now, was) {
		t.Errorf("a refused write changed the file:\n%s", now)
	}
}
