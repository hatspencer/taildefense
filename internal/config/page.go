package config

import (
	"fmt"
	"strings"
	"unicode"
)

// The game page's own flags, kept for it in the prefs file between games: td serves each game
// on a new port, and a browser keeps a page's localStorage by the port too, so the page itself
// remembers nothing. They are this machine's, never sent to a host, and no settings: `td config`
// and the launcher do not list them, and a write of a setting keeps them as it does any key it
// does not know.

// pageKeys are the flags the page may keep, by the name it uses, with their key in the file.
var pageKeys = map[string]string{
	"td.firstrun":      "PAGE_FIRSTRUN",      // 1 once the first steps were shown
	"td.pixel":         "PAGE_PIXEL",         // the pixel view: auto or off
	"td.webgpu-failed": "PAGE_WEBGPU_FAILED", // the browser that lost its WebGPU device, and when
	"td.webgpu-proven": "PAGE_WEBGPU_PROVEN", // the browser whose WebGPU passed its trial
}

// MaxPageFlag is the longest value kept, in bytes: the longest holds a browser's user agent.
const MaxPageFlag = 512

// PageFlags are the flags the page has kept, by its own names.
func PageFlags() (map[string]string, error) {
	file, err := readFile()
	if err != nil {
		return nil, err
	}
	out := map[string]string{}
	for name, key := range pageKeys {
		if v := file[key]; v != "" {
			out[name] = v
		}
	}
	return out, nil
}

// CheckPageFlag says why the page may not keep value under name, nil when it may. A value the
// file would not give back as it is, a line break above all, is refused.
func CheckPageFlag(name, value string) error {
	switch {
	case pageKeys[name] == "":
		return fmt.Errorf("unknown page flag %q", name)
	case len(value) > MaxPageFlag:
		return fmt.Errorf("%s: longer than %d bytes", name, MaxPageFlag)
	case strings.ContainsFunc(value, unicode.IsControl), trimQuotes(strings.TrimSpace(value)) != value:
		return fmt.Errorf("%s: not a value the prefs file can hold", name)
	}
	return nil
}

// SetPageFlag keeps one flag for the page, or forgets it when value is empty.
func SetPageFlag(name, value string) error {
	if err := CheckPageFlag(name, value); err != nil {
		return err
	}
	return change(func(file map[string]string) {
		if value == "" {
			delete(file, pageKeys[name])
		} else {
			file[pageKeys[name]] = value
		}
	})
}
