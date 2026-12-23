package web

import (
	"encoding/json"
	"io"
	"net/http"

	"taildefense/internal/config"
)

// maxFlagBody caps a flag write's body: a value of config.MaxPageFlag bytes, however escaped,
// is under it.
const maxFlagBody = 4 << 10

// readFlags gives the page the flags it kept in earlier games (config.PageFlags). A request of
// its own, not part of the welcome: the page must know what WebGPU did here before it starts
// the renderer, and it opens the socket only after that.
func readFlags(token string, origins map[string]bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !fromPage(w, r, token, origins) {
			return
		}
		flags, err := config.PageFlags()
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(flags)
	}
}

// saveFlag keeps one flag for the page's next game. They are this machine's: nothing of them
// goes to the host.
func saveFlag(token string, origins map[string]bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !fromPage(w, r, token, origins) {
			return
		}
		var f struct {
			Key   string `json:"key"`
			Value string `json:"value"`
		}
		err := json.NewDecoder(io.LimitReader(r.Body, maxFlagBody)).Decode(&f)
		if err == nil {
			err = config.CheckPageFlag(f.Key, f.Value)
		}
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		if err := config.SetPageFlag(f.Key, f.Value); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}
