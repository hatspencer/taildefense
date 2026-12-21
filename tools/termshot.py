#!/usr/bin/env python3
"""Turn terminal frames of td's launcher into PNG images.

Usage: python3 tools/termshot.py (--ansi FILE... | --frame "ARGS"... | --strip "ARGS" --at 0,0.5) -o out.png
       [--theme NAME] [--scale WxH] [--cols N] [--labels a,b] [--bg #hex] [--fg #hex]
"""
import argparse, os, re, subprocess, sys, unicodedata
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASIC = ["#000000", "#cd3131", "#0dbc79", "#e5e510", "#2472c8", "#bc3fbc", "#11a8cd", "#e5e5e5",
         "#666666", "#f14c4c", "#23d18b", "#f5f543", "#3b8eea", "#d670d6", "#29b8db", "#ffffff"]


def hexrgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def c256(n):
    if n < 16:
        return hexrgb(BASIC[n])
    if n < 232:
        n -= 16
        v = [0, 95, 135, 175, 215, 255]
        return (v[n // 36], v[n // 6 % 6], v[n % 6])
    g = 8 + (n - 232) * 10
    return (g, g, g)


_fonts = {}


def font(bold, size):
    key = (bold, size)
    if key in _fonts:
        return _fonts[key]
    cands = []
    for d in ("/usr/share/fonts/jetbrains-mono-fonts/", "/usr/share/fonts/jetbrains-mono/"):
        for n in (("JetBrainsMono-Bold.otf", "JetBrainsMono-Bold.ttf") if bold else ("JetBrainsMono-Regular.otf", "JetBrainsMono-Regular.ttf")):
            cands.append(d + n)
    cands += ["/usr/share/fonts/google-noto-vf/NotoSansMono[wght].ttf",
              "/usr/share/fonts/google-noto/NotoSansMono-Regular.ttf",
              "/usr/share/fonts/dejavu-sans-mono-fonts/DejaVuSansMono.ttf"]
    f = None
    for c in cands:
        if os.path.exists(c):
            try:
                f = ImageFont.truetype(c, size)
                if "wght" in c and bold:
                    try:
                        f.set_variation_by_axes([100, 700])
                    except Exception:
                        pass
                break
            except Exception:
                pass
    if f is None:
        f = ImageFont.load_default()
    _fonts[key] = f
    return f


TOKEN = re.compile(r"\x1b\](?:[^\x07\x1b]|\x1b(?!\\))*(?:\x07|\x1b\\)|\x1b\[([0-9;:?<>=! ]*)([@-~])|\x1b[@-Z\\-_]|\x1b.")


class Cell:
    __slots__ = ("ch", "fg", "bg", "bold", "dim", "ul", "wide_tail")

    def __init__(self, ch=" ", fg=None, bg=None, bold=False, dim=False, ul=False, tail=False):
        self.ch, self.fg, self.bg, self.bold, self.dim, self.ul, self.wide_tail = ch, fg, bg, bold, dim, ul, tail


def width(ch):
    if unicodedata.combining(ch):
        return 0
    return 2 if unicodedata.east_asian_width(ch) in "WF" else 1


def parse_sgr(params, st):
    p = params.replace(":", ";").split(";") if params else ["0"]
    p = [int(x) if x.isdigit() else 0 for x in p]
    i = 0
    while i < len(p):
        n = p[i]
        if n == 0:
            st.update(fg=None, bg=None, bold=False, dim=False, ul=False, rev=False)
        elif n == 1: st["bold"] = True
        elif n == 2: st["dim"] = True
        elif n == 4: st["ul"] = True
        elif n == 7: st["rev"] = True
        elif n == 22: st["bold"] = st["dim"] = False
        elif n == 24: st["ul"] = False
        elif n == 27: st["rev"] = False
        elif 30 <= n <= 37: st["fg"] = hexrgb(BASIC[n - 30])
        elif 90 <= n <= 97: st["fg"] = hexrgb(BASIC[n - 90 + 8])
        elif 40 <= n <= 47: st["bg"] = hexrgb(BASIC[n - 40])
        elif 100 <= n <= 107: st["bg"] = hexrgb(BASIC[n - 100 + 8])
        elif n == 39: st["fg"] = None
        elif n == 49: st["bg"] = None
        elif n in (38, 48):
            key = "fg" if n == 38 else "bg"
            if i + 1 < len(p) and p[i + 1] == 2:
                vals = p[i + 2:i + 5]
                # colon form may carry an empty colourspace id: ESC[38:2::r:g:bm
                if len(vals) == 3:
                    st[key] = tuple(vals)
                i += 4
            elif i + 1 < len(p) and p[i + 1] == 5:
                if i + 2 < len(p): st[key] = c256(p[i + 2])
                i += 2
        i += 1


def parse(text):
    rows = []
    for line in text.replace("\r\n", "\n").split("\n"):
        st = dict(fg=None, bg=None, bold=False, dim=False, ul=False, rev=False)
        row, pos = [], 0
        while pos < len(line):
            if line[pos] == "\x1b":
                m = TOKEN.match(line, pos)
                if m:
                    if m.group(2) == "m":
                        raw = m.group(1)
                        if ":" in raw and "38:2::" in raw or "48:2::" in raw:
                            raw = raw.replace("::", ":")
                        parse_sgr(raw, st)
                    pos = m.end()
                    continue
                pos += 1
                continue
            ch = line[pos]
            pos += 1
            if ch in "\r\x07" or (ord(ch) < 32 and ch != "\t"):
                continue
            if ch == "\t":
                ch = " "
            w = width(ch)
            if w == 0:
                continue
            fg, bg = st["fg"], st["bg"]
            c = Cell(ch, fg, bg, st["bold"], st["dim"], st["ul"])
            if st["rev"]:
                c.fg, c.bg = ("REVBG", bg), ("REVFG", fg)
            row.append(c)
            if w == 2:
                t = Cell(" ", fg, bg, tail=True)
                t.fg, t.bg = c.fg, c.bg
                row.append(t)
        rows.append(row)
    while rows and not rows[-1]:
        rows.pop()
    return rows


def blend(a, b, t=0.5):
    return tuple(int(a[i] * (1 - t) + b[i] * t) for i in range(3))


# block elements as fractional rects (x0,y0,x1,y1) in 0..1, plus alpha
Q = {"▘": [(0, 0)], "▝": [(1, 0)], "▖": [(0, 1)], "▗": [(1, 1)], "▚": [(0, 0), (1, 1)], "▞": [(1, 0), (0, 1)],
     "▙": [(0, 0), (0, 1), (1, 1)], "▛": [(0, 0), (1, 0), (0, 1)], "▜": [(0, 0), (1, 0), (1, 1)], "▟": [(1, 0), (0, 1), (1, 1)]}


def block_rects(ch):
    if ch == "▀": return [(0, 0, 1, .5)]
    if ch == "▄": return [(0, .5, 1, 1)]
    if ch == "█": return [(0, 0, 1, 1)]
    if ch == "▌": return [(0, 0, .5, 1)]
    if ch == "▐": return [(.5, 0, 1, 1)]
    if ch in "▁▂▃▅▆▇":
        k = "▁▂▃▄▅▆▇█".index(ch) + 1
        return [(0, 1 - k / 8, 1, 1)]
    if ch in "▏▎▍▋▊▉":
        k = {"▏": 1, "▎": 2, "▍": 3, "▋": 5, "▊": 6, "▉": 7}[ch]
        return [(0, 0, k / 8, 1)]
    if ch in Q:
        return [(x / 2, y / 2, x / 2 + .5, y / 2 + .5) for x, y in Q[ch]]
    return None


SHADE = {"░": .25, "▒": .5, "▓": .75}
LIGHT = set("─│╭╮╰╯┌┐└┘├┤┬┴┼")
HEAVY = set("━┃")


def draw_box(d, ch, x, y, cw, chh, col, heavy=False):
    cx, cy = x + cw // 2, y + chh // 2
    L, R, T, B = x, x + cw - 1, y, y + chh - 1
    lw = 2 if heavy else 1
    segs = {"─": "LR", "━": "LR", "│": "TB", "┃": "TB", "┌": "RB", "╭": "RB", "┐": "LB", "╮": "LB",
            "└": "RT", "╰": "RT", "┘": "LT", "╯": "LT", "├": "TRB", "┤": "TLB", "┬": "LRB", "┴": "LRT", "┼": "LRTB"}[ch]
    for s in segs:
        if s == "L": d.rectangle([L, cy - lw // 2 if lw > 1 else cy, cx, cy + (lw - 1) // 2 + (0 if lw == 1 else 0)], fill=col)
        if s == "R": d.rectangle([cx, cy - lw // 2 if lw > 1 else cy, R, cy + (lw - 1) // 2], fill=col)
        if s == "T": d.rectangle([cx - lw // 2 if lw > 1 else cx, T, cx + (lw - 1) // 2, cy], fill=col)
        if s == "B": d.rectangle([cx - lw // 2 if lw > 1 else cx, cy, cx + (lw - 1) // 2, B], fill=col)


FALLBACKS = ["/usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf", "/usr/share/fonts/dejavu-sans-fonts/DejaVuSansMono.ttf",
             "/usr/share/fonts/google-noto-vf/NotoSansSymbols[wght].ttf", "/usr/share/fonts/google-noto/NotoSansSymbols2-Regular.ttf",
             "/usr/share/fonts/gdouros-symbola/Symbola.ttf", "/usr/share/fonts/google-noto-emoji-fonts/NotoEmoji[wght].ttf"]
_gf = {}


def has_glyph(f, ch):
    try:
        m = f.getmask(ch)
        nd = f.getmask("\uffff")
        return m.getbbox() is not None and (m.size != nd.size or bytes(m) != bytes(nd))
    except Exception:
        return False


def glyph_font(ch, bold, size, maxw):
    key = (ch, bold, size)
    if key in _gf:
        return _gf[key]
    f = font(bold, size)
    if not has_glyph(f, ch):
        for path in FALLBACKS:
            if not os.path.exists(path):
                continue
            try:
                g = ImageFont.truetype(path, size)
            except Exception:
                continue
            if has_glyph(g, ch):
                w = g.getlength(ch)
                if w > maxw:
                    g = ImageFont.truetype(path, max(6, int(size * maxw / w)))
                f = g
                break
    _gf[key] = f
    return f


def render(rows, cw, chh, bg, fg, min_cols=0, min_rows=0):
    ncols = max([len(r) for r in rows] + [min_cols, 1])
    nrows = max(len(rows), min_rows, 1)
    img = Image.new("RGB", (ncols * cw, nrows * chh), bg)
    d = ImageDraw.Draw(img)
    fsize = max(6, int(cw / 0.6))
    fr, fb = font(False, fsize), font(True, fsize)
    for ry, row in enumerate(rows):
        y = ry * chh
        for rx, c in enumerate(row):
            x = rx * cw
            f_, b_ = c.fg, c.bg
            if isinstance(f_, tuple) and f_ and f_[0] == "REVBG":
                # reverse video: the new foreground is the old background
                f_, b_ = (c.fg[1] or bg), (c.bg[1] or fg)
            fgc = f_ or fg
            bgc = b_ or bg
            if c.dim:
                fgc = blend(fgc, bgc)
            if bgc != bg or b_:
                d.rectangle([x, y, x + cw - 1, y + chh - 1], fill=bgc)
            ch = c.ch
            if c.wide_tail:
                continue
            w = 2 if (rx + 1 < len(row) and row[rx + 1].wide_tail) else 1
            if ch == " ":
                pass
            elif (r := block_rects(ch)) is not None:
                for x0, y0, x1, y1 in r:
                    d.rectangle([x + round(x0 * cw), y + round(y0 * chh), x + round(x1 * cw) - 1, y + round(y1 * chh) - 1], fill=fgc)
            elif ch in SHADE:
                d.rectangle([x, y, x + cw - 1, y + chh - 1], fill=blend(bgc, fgc, SHADE[ch]))
            elif ch in LIGHT or ch in HEAVY:
                draw_box(d, ch, x, y, cw, chh, fgc, ch in HEAVY)
            else:
                d.text((x + cw * w / 2, y + chh / 2), ch, font=glyph_font(ch, c.bold, fsize, cw * w), fill=fgc, anchor="mm")
            if c.ul:
                d.rectangle([x, y + chh - 3, x + cw * w - 1, y + chh - 3], fill=fgc)
    return img


def run_td(args, theme, at=None):
    td = os.path.join(ROOT, "td")
    if not os.path.exists(td):
        sys.exit("termshot: ./td is missing: build it with ./build.sh build")
    import shlex
    cmd = [td, "frame"] + shlex.split(args)
    if theme:
        cmd += ["--theme", theme]
    if at is not None:
        cmd += ["--at", str(at)]
    env = dict(os.environ, TAILDEFENSE_FORCE_COLOR="1", TAILDEFENSE_COLOR_PROFILE="truecolor",
               TAILDEFENSE_DARK_BG="1", COLORTERM="truecolor", TERM="xterm-256color")
    env.pop("NO_COLOR", None)
    p = subprocess.run(cmd, capture_output=True, text=True, env=env, cwd=ROOT)
    if p.returncode != 0:
        sys.exit(f"termshot: {' '.join(cmd)} failed: {p.stderr.strip()}")
    return p.stdout


def dims(args):
    # the canvas is as large as the frame's --width and --height, so a short frame keeps its size
    w = re.search(r"--width[ =](\d+)", args)
    h = re.search(r"--height[ =](\d+)", args)
    return (int(w.group(1)) if w else 0, int(h.group(1)) if h else 0)


def sheet(frames, labels, cols, cw, chh, bg, fg, sizes=None):
    parsed = []
    for name, txt in zip(labels, frames):
        if not txt.strip("\n \x1b"):
            sys.exit(f"termshot: frame {name!r} is empty")
        parsed.append(parse(txt))
    if len(parsed) == 1 and not labels[0].startswith("\0"):
        pass
    sizes = sizes or [(0, 0)] * len(parsed)
    imgs = [render(r, cw, chh, bg, fg, *z) for r, z in zip(parsed, sizes)]
    if len(imgs) == 1:
        return imgs[0]
    gw = max(i.width for i in imgs)
    gh = max(i.height for i in imgs)
    if not cols:
        cols = max(1, min(len(imgs), 2400 // (gw + 10)))
    nr = -(-len(imgs) // cols)
    lab_h, pad = 22, 10
    sheet_img = Image.new("RGB", (cols * (gw + pad) + pad, nr * (gh + lab_h + pad) + pad), (40, 40, 48))
    d = ImageDraw.Draw(sheet_img)
    lf = font(False, 13)
    for i, (im, lab) in enumerate(zip(imgs, labels)):
        x = pad + (i % cols) * (gw + pad)
        y = pad + (i // cols) * (gh + lab_h + pad)
        sheet_img.paste(Image.new("RGB", (gw, gh), bg), (x, y))
        sheet_img.paste(im, (x, y))
        d.text((x, y + gh + 3), lab, font=lf, fill=(220, 220, 230))
    return sheet_img


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--ansi", nargs="+", metavar="FILE")
    ap.add_argument("--frame", action="append", default=[])
    ap.add_argument("--strip")
    ap.add_argument("--at", default="0,0.5,1,1.5")
    ap.add_argument("--theme")
    ap.add_argument("--scale", default="10x20", help="cell size WxH in px")
    ap.add_argument("--cols", type=int, default=0)
    ap.add_argument("--labels")
    ap.add_argument("--bg", default="#101418")
    ap.add_argument("--fg", default="#d8dee9")
    ap.add_argument("-o", "--out", required=True)
    a = ap.parse_args()
    try:
        cw, chh = (int(x) for x in a.scale.lower().split("x"))
    except ValueError:
        cw = int(a.scale); chh = cw * 2
    frames, labels, sizes = [], [], []
    if a.ansi:
        for f in a.ansi:
            try:
                frames.append(open(f, encoding="utf-8", errors="replace").read())
            except OSError as e:
                sys.exit(f"termshot: {e}")
            labels.append(os.path.splitext(os.path.basename(f))[0]); sizes.append((0, 0))
    for fa in a.frame:
        frames.append(run_td(fa, a.theme)); labels.append(fa); sizes.append(dims(fa))
    if a.strip:
        for t in a.at.split(","):
            frames.append(run_td(a.strip, a.theme, t.strip())); labels.append(f"{a.strip} --at {t.strip()}"); sizes.append(dims(a.strip))
    if not frames:
        sys.exit("termshot: give --ansi, --frame or --strip")
    if a.labels:
        ls = a.labels.split(",")
        labels = (ls + labels[len(ls):])[:len(frames)]
    img = sheet(frames, labels, a.cols, cw, chh, hexrgb(a.bg), hexrgb(a.fg), sizes)
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    img.save(a.out)
    print(f"{a.out} {img.width}x{img.height}")


if __name__ == "__main__":
    main()
