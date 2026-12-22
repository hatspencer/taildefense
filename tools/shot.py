#!/usr/bin/env python3
"""Screenshots of the browser client from a headless Chrome, with nothing but the stdlib
(Pillow too for the sheets and crops below).

    tools/shot.py '#lab=h0&dist=6' screenshots/art-hero0.png
    tools/shot.py '#demo&nosplash&vol=0' screenshots/art-demo.png --wait 30 --size 1600x900
    tools/shot.py '#lab=3' screenshots/art-walk.png --frames 6 --every 0.15   # art-walk-0.png ...
    tools/shot.py '#lab=hb&scene=today-walk-rifle&fps=60&freeze=1&webgl' s/walk.png --frames 12 --step 3   # 0.05 s apart
    tools/shot.py '#demo&nosplash' out.png --eval 'document.title'              # prints the value
    tools/shot.py '#TOKEN&cam=300,200,0,60' out.png --url http://127.0.0.1:PORT/  # a running td's map
    tools/shot.py '#lab=places&site=mast&vol=0&webgl' x.png --tris mast            # triangles, by model
    tools/shot.py '#lab=h0&vol=0&webgl' x.png --feet                               # feet over a gait
    tools/shot.py --list shots.txt --out screenshots/r1- --wait 14                 # a shot list
    tools/shot.py '#lab=3' x.png --frames 8 --every 0.1 --sheet --crop-center 400x400 --zoom 2
    tools/shot.py --sheet-of screenshots/r2-walk screenshots/cmp.png --pair screenshots/r1-walk

A shot list has a shot a line, its name and then its hash ('#' starts a comment); every line
is shot with the same --size and --wait into --out + name + '.png' (--out a directory if it
ends in '/'), at most --jobs at once. Exit 1 naming the lines that failed or came out blank.
After the hash a line may carry its own --frames, --every, --sheet, --sheet-cols, --crop,
--crop-center, --zoom and --pair (LINE_OPTS).

--sheet, --sheet-of, --pair, --crop, --crop-center and --zoom need Pillow (imported only
then). They never overwrite a file: a run whose sheet, pair or crop exists stops before
it shoots.

Loads internal/web/dist/index.html of the checkout this file is in (build it first with
./build.sh web) from file://, waits for the scene (shaders take a while to compile), and
writes PNGs. Each run starts its own Chrome on its own port with its own profile, so any
number can run side by side; but at most SLOTS Chromes shoot at once on the machine, across
every run of this script from any checkout (a lock file each in LOCKS), and the rest wait
their turn, saying so once on stderr. Console errors are printed to stderr. Exit 1 if the
page threw or nothing was drawn.
"""
import argparse
import base64
import concurrent.futures
import ctypes
import fcntl
import json
import os
import pathlib
import re
import shlex
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.request

# Below this the shot is blank (Page.shot).
BLANK = 0.03
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Headless Chromes shooting at once on this machine: each draws in software, and with 3 or
# more, lab shots come out blank (docs/development.md). TD_SHOT_SLOTS for a machine that
# holds more.
SLOTS = max(1, int(os.environ.get('TD_SHOT_SLOTS') or 2))
# The slots' lock files: a fixed place every worktree and every agent's shell shares (not
# $TMPDIR, which a sandbox may set per session). An flock is the kernel's, so a run that dies
# or is killed frees its slot.
LOCKS = f'/tmp/td-shot-slots-{os.getuid()}'
# Set in a --list run's child: its parent took the slot for it and handed the fd down.
HELD = 'TD_SHOT_SLOT_HELD'
_said_wait = []


def take_slot():
    """Blocks until one of the machine's SLOTS is free and returns its open, locked fd; the
    slot is held until every process holding that fd has closed it or died."""
    os.makedirs(LOCKS, mode=0o700, exist_ok=True)
    t0, said = time.time(), False
    while True:
        for i in range(SLOTS):
            fd = os.open(os.path.join(LOCKS, f'{i}.lock'), os.O_RDWR | os.O_CREAT, 0o600)
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                os.close(fd)
                continue
            if said:
                print(f'shot: got a Chrome slot after {time.time() - t0:.0f} s', file=sys.stderr)
            return fd
        # Once a process: a --list run's threads all wait on the same queue.
        if not _said_wait:
            _said_wait.append(1)
            said = True
            print(f'shot: waiting for a Chrome slot ({SLOTS} at once on this machine, TD_SHOT_SLOTS; {LOCKS})',
                  file=sys.stderr)
        time.sleep(0.5)


def _die_with_parent():
    """In the Chrome child, before exec: SIGTERM when this script dies (PR_SET_PDEATHSIG), so a
    killed shot does not leave a Chrome drawing beside the ones that took its slot."""
    try:
        ctypes.CDLL(None, use_errno=True).prctl(1, 15)
    except Exception:
        pass


class WS:
    """A minimal RFC 6455 client: text frames, masked on the way out."""

    def __init__(self, url):
        assert url.startswith('ws://')
        hostport, path = url[5:].split('/', 1)
        host, port = hostport.split(':')
        self.s = socket.create_connection((host, int(port)))
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall((f'GET /{path} HTTP/1.1\r\nHost: {hostport}\r\nUpgrade: websocket\r\n'
                        f'Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\n'
                        'Sec-WebSocket-Version: 13\r\n\r\n').encode())
        buf = b''
        while b'\r\n\r\n' not in buf:
            buf += self.s.recv(4096)
        self.buf = bytearray(buf.split(b'\r\n\r\n', 1)[1])
        self.msg = bytearray()  # the fragments of a message not yet whole

    def send(self, text):
        data = text.encode()
        head = bytearray([0x81])
        n = len(data)
        if n < 126:
            head.append(0x80 | n)
        elif n < 65536:
            head.append(0x80 | 126)
            head += struct.pack('>H', n)
        else:
            head.append(0x80 | 127)
            head += struct.pack('>Q', n)
        mask = os.urandom(4)
        head += mask
        self.s.sendall(bytes(head) + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def _frame(self):
        """The first whole frame in the buffer, as (b0, payload), taken out of it; None while
        it is still coming in, with nothing taken, so a recv that times out partway through a
        frame leaves it whole for the next."""
        buf = self.buf
        if len(buf) < 2:
            return None
        n, at = buf[1] & 0x7F, 2
        if n == 126:
            if len(buf) < 4:
                return None
            n, at = struct.unpack('>H', buf[2:4])[0], 4
        elif n == 127:
            if len(buf) < 10:
                return None
            n, at = struct.unpack('>Q', buf[2:10])[0], 10
        if len(buf) < at + n:
            return None
        b0, payload = buf[0], bytes(buf[at:at + n])
        del buf[:at + n]
        return b0, payload

    def recv(self, timeout=None):
        """The next text message, or None if none is whole within timeout seconds. A frame or
        the fragments of a message cut off by the timeout are kept for the next call."""
        end = None if timeout is None else time.time() + timeout
        while True:
            f = self._frame()
            if f is None:
                left = None if end is None else end - time.time()
                if left is not None and left <= 0:
                    return None
                self.s.settimeout(left)
                try:
                    chunk = self.s.recv(1 << 20)
                except socket.timeout:
                    return None
                finally:
                    self.s.settimeout(None)
                if not chunk:
                    raise ConnectionError('chrome closed the socket')
                self.buf += chunk
                continue
            b0, payload = f
            op = b0 & 0x0F
            if op == 8:
                raise ConnectionError('chrome closed the socket')
            if op in (0, 1, 2):
                self.msg += payload
                if b0 & 0x80:
                    msg, self.msg = bytes(self.msg), bytearray()
                    return msg.decode('utf-8', 'replace')


class Page:
    def __init__(self, ws):
        self.ws, self.id, self.errors = ws, 0, []

    def _event(self, m):
        method = m.get('method')
        if method == 'Runtime.exceptionThrown':
            d = m['params']['exceptionDetails']
            self.errors.append(d.get('exception', {}).get('description') or d.get('text', 'exception'))
        elif method == 'Runtime.consoleAPICalled' and m['params']['type'] == 'error':
            self.errors.append(' '.join(str(a.get('value', a.get('description', ''))) for a in m['params']['args']))

    def call(self, method, **params):
        self.id += 1
        self.ws.send(json.dumps({'id': self.id, 'method': method, 'params': params}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get('id') == self.id:
                if 'error' in m:
                    raise RuntimeError(f"{method}: {m['error']}")
                return m.get('result', {})
            self._event(m)

    def wait(self, secs):
        end = time.time() + secs
        while True:
            left = end - time.time()
            if left <= 0:
                return
            raw = self.ws.recv(timeout=left)
            if raw:
                self._event(json.loads(raw))

    def eval(self, expr):
        r = self.call('Runtime.evaluate', expression=expr, returnByValue=True, awaitPromise=True)
        return r.get('result', {}).get('value')

    def shot(self, path):
        """Writes the PNG; returns how much its brightness varies (the standard deviation of
        its luma, 0..1, over a 160 by 100 copy): a shot that drew nothing, only the fog's
        colour under the grain, comes out near 0.01, a scene from 0.05 up."""
        r = self.call('Page.captureScreenshot', format='png')
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        with open(path, 'wb') as f:
            f.write(base64.b64decode(r['data']))
        return self.eval('new Promise((ok) => { const i = new Image(); i.onload = () => {'
                         ' const c = document.createElement("canvas"); c.width = 160; c.height = 100;'
                         ' const x = c.getContext("2d"); x.drawImage(i, 0, 0, 160, 100);'
                         ' const d = x.getImageData(0, 0, 160, 100).data; let s = 0, s2 = 0;'
                         ' for (let k = 0; k < d.length; k += 4) { const l = (0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2]) / 255; s += l; s2 += l * l; }'
                         ' const n = d.length / 4; ok(Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2))); };'
                         ' i.onerror = () => ok(1); i.src = "data:image/png;base64,' + r['data'] + '"; })')


# --- Sheets and crops (Pillow, imported only when one is asked for) ---------------------------

# A sheet is at most about this wide; its cells shrink to fit.
SHEET_W = 2400
GAP = 4
BG = (24, 24, 28)


def _pil():
    try:
        from PIL import Image, ImageDraw, ImageFont
    except ImportError:
        sys.exit('shot: --sheet, --sheet-of, --pair, --crop, --crop-center and --zoom need Pillow '
                 '(python3 -m pip install --user pillow, or the distribution\'s python3-pillow)')
    return Image, ImageDraw, ImageFont


def strip_base(p):
    """A strip's prefix from what names it: 'x.png' and 'x' both give 'x'."""
    return p[:-4] if p.endswith('.png') else p


def strip_frames(prefix):
    """{n: path} of a strip's frames on disk, prefix-0.png, prefix-1.png, ..."""
    d, b = os.path.split(os.path.abspath(prefix))
    pat = re.compile(re.escape(b) + r'-(\d+)\.png$')
    out = {}
    for f in os.listdir(d) if os.path.isdir(d) else ():
        m = pat.match(f)
        if m:
            out[int(m.group(1))] = os.path.join(d, f)
    return out


def crop_box(a, w, h):
    """The box (x0, y0, x1, y1) --crop or --crop-center cuts out of a w by h shot, clamped to it;
    None for neither."""
    if a.crop:
        try:
            x, y, cw, ch = (int(v) for v in a.crop.split(','))
        except ValueError:
            sys.exit(f'shot: --crop {a.crop!r}: X,Y,W,H in pixels')
    elif a.crop_center:
        try:
            cw, ch = (int(v) for v in a.crop_center.lower().split('x'))
        except ValueError:
            sys.exit(f'shot: --crop-center {a.crop_center!r}: WxH in pixels')
        x, y = (w - cw) // 2, (h - ch) // 2
    else:
        return None
    x0, y0, x1, y1 = max(0, x), max(0, y), min(w, x + cw), min(h, y + ch)
    if x1 <= x0 or y1 <= y0:
        sys.exit(f'shot: the crop misses the {w}x{h} shot')
    return x0, y0, x1, y1


def cut(img, a, zoom=None):
    """The image cropped as --crop or --crop-center says, then enlarged zoom times (default
    --zoom), each pixel a block of pixels."""
    Image = _pil()[0]
    box = crop_box(a, *img.size)
    if box:
        img = img.crop(box)
    z = a.zoom if zoom is None else zoom
    if z > 1:
        img = img.resize((img.width * z, img.height * z), Image.NEAREST)
    return img


def crop_path(path):
    return path[:-4] + '-crop.png' if path.endswith('.png') else path + '-crop.png'


def write_crop(path, a):
    Image = _pil()[0]
    out = crop_path(path)
    with Image.open(path) as im:
        cut(im.convert('RGB'), a).save(out)
    print(out)


def _font(px):
    return _pil()[2].load_default(size=max(10, px))


def _label(draw, xy, text, px, corner='tl', cell=None):
    """White text on a black box in a corner of the cell at xy (its size cell)."""
    f = _font(px)
    l, t, r, b = draw.textbbox((0, 0), text, font=f)
    tw, th, pad = r - l, b - t, max(2, px // 5)
    x, y = xy
    if corner == 'tr':
        x += cell[0] - tw - 2 * pad
    draw.rectangle((x, y, x + tw + 2 * pad, y + th + 2 * pad), fill=(0, 0, 0))
    draw.text((x + pad - l, y + pad - t), text, font=f, fill=(255, 255, 255))


def _cells(paths, a, per, gaps):
    """The images at paths cut as the flags say, at one size that lets per of them side by
    side, with gaps pixels between them, fit SHEET_W: the zoom drops to the largest whole number that fits, and below
    1 the cells shrink smoothly. None for a missing path."""
    Image = _pil()[0]
    raw = {}
    for k, p in paths.items():
        if p:
            with Image.open(p) as im:
                raw[k] = cut(im.convert('RGB'), a, zoom=1)
    if not raw:
        sys.exit('shot: no frames for the sheet')
    w = max(i.width for i in raw.values())
    h = max(i.height for i in raw.values())
    fit = (SHEET_W - gaps) / (per * w)
    z = max(1, min(a.zoom, int(fit)))
    scale = min(z, fit)
    cw, ch = max(1, round(w * scale)), max(1, round(h * scale))
    out = {}
    for k, im in raw.items():
        out[k] = im.resize((cw, ch), Image.NEAREST if scale >= 1 else Image.LANCZOS)
    return out, (cw, ch)


def make_sheet(frames, out, a, title):
    """A contact sheet of frames ({n: path}) in reading order, --sheet-cols wide, each cell
    labelled with its frame number."""
    Image, ImageDraw, _ = _pil()
    nums = sorted(frames)
    cols = min(a.sheet_cols, len(nums))
    cells, (cw, ch) = _cells({n: frames[n] for n in nums}, a, cols, GAP * (cols + 1))
    rows = -(-len(nums) // cols)
    px = max(14, cw // 14)
    head = px + 12
    sheet = Image.new('RGB', (GAP + cols * (cw + GAP), head + GAP + rows * (ch + GAP)), BG)
    d = ImageDraw.Draw(sheet)
    d.text((GAP + 2, 4), title, font=_font(px), fill=(230, 230, 230))
    for i, n in enumerate(nums):
        x, y = GAP + (i % cols) * (cw + GAP), head + GAP + (i // cols) * (ch + GAP)
        sheet.paste(cells[n], (x, y))
        _label(d, (x, y), str(n), px)
    sheet.save(out)
    print(out)


def make_pair(frames, other, out, a, title):
    """A sheet whose cells hold the other strip's frame (left) beside this one's (right) with
    the same number; max(1, --sheet-cols / 2) pairs a row. A frame one strip lacks is a grey
    cell marked missing."""
    Image, ImageDraw, _ = _pil()
    nums = sorted(set(frames) | set(other))
    paths = {}
    for n in nums:
        paths[('old', n)] = other.get(n)
        paths[('new', n)] = frames.get(n)
    cols = min(max(1, a.sheet_cols // 2), len(nums))
    cells, (cw, ch) = _cells(paths, a, 2 * cols, GAP * (1 + 4 * cols))
    rows = -(-len(nums) // cols)
    px = max(14, cw // 14)
    head = px + 12
    pw = 2 * cw + GAP
    sheet = Image.new('RGB', (GAP + cols * (pw + 3 * GAP), head + GAP + rows * (ch + GAP)), BG)
    d = ImageDraw.Draw(sheet)
    d.text((GAP + 2, 4), title, font=_font(px), fill=(230, 230, 230))
    for i, n in enumerate(nums):
        x, y = GAP + (i % cols) * (pw + 3 * GAP), head + GAP + (i // cols) * (ch + GAP)
        for side, dx in (('old', 0), ('new', cw + GAP)):
            im = cells.get((side, n))
            if im is None:
                d.rectangle((x + dx, y, x + dx + cw - 1, y + ch - 1), fill=(90, 90, 90))
                _label(d, (x + dx, y), f'{side} {n} missing', px)
            else:
                sheet.paste(im, (x + dx, y))
                _label(d, (x + dx, y), f'{side} {n}', px)
    sheet.save(out)
    print(out)


def sheet_outputs(a, base):
    """The sheet and pair files this run writes for a strip named base."""
    outs = []
    if a.sheet or a.sheet_of:
        outs.append(base + '-sheet.png')
    if a.pair:
        outs.append(base + '-pair.png')
    return outs


def refuse_existing(paths):
    """Stops the run if any of paths is a file already: screenshots are kept."""
    there = [p for p in paths if os.path.exists(p)]
    if there:
        sys.exit('shot: would overwrite ' + ', '.join(there) + ' (screenshots are kept: pick another name)')


def sheets_for(a, base, frames):
    """Writes the sheet and the pair sheet of a strip, as the flags ask."""
    name = os.path.basename(base)
    if a.sheet or a.sheet_of:
        make_sheet(frames, base + '-sheet.png', a, f'{name}  (frame numbers top left)')
    if a.pair:
        other = strip_frames(strip_base(a.pair))
        if not other:
            sys.exit(f'shot: --pair: no {strip_base(a.pair)}-N.png on disk')
        make_pair(frames, other, base + '-pair.png', a,
                  f'left: old = {os.path.basename(strip_base(a.pair))}    right: new = {name}')


# Options a line of a --list file may carry after its hash.
LINE_OPTS = ('--frames', '--every', '--sheet', '--sheet-cols', '--crop', '--crop-center', '--zoom', '--pair')


class _LineError(Exception):
    pass


class _LineParser(argparse.ArgumentParser):
    def error(self, message):
        raise _LineError(message)


def line_parser():
    p = _LineParser(add_help=False)
    p.add_argument('--frames', type=int)
    p.add_argument('--every', type=float)
    p.add_argument('--sheet', action='store_true')
    p.add_argument('--sheet-cols', type=int)
    p.add_argument('--crop')
    p.add_argument('--crop-center')
    p.add_argument('--zoom', type=int)
    p.add_argument('--pair')
    return p


def run_image_opts(a):
    """The image options of a --list run, passed down to every line's child."""
    cmd = []
    if a.sheet:
        cmd.append('--sheet')
    if a.sheet_cols != 4:
        cmd += ['--sheet-cols', str(a.sheet_cols)]
    if a.crop:
        cmd += ['--crop', a.crop]
    if a.crop_center:
        cmd += ['--crop-center', a.crop_center]
    if a.zoom != 1:
        cmd += ['--zoom', str(a.zoom)]
    if a.pair:
        cmd += ['--pair', a.pair]
    return cmd


def shoot_list(a):
    """Every line of the list --list names, at most --jobs at once, each its own run of this
    script with the same size and wait."""
    shots = []
    for n, line in enumerate(open(a.list).read().splitlines(), 1):
        # A comment is a line starting '#', or ' #' after the hash (a hash has a '#' of its own).
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        name, hsh = (line.split(None, 1) + [''])[:2]
        hsh = hsh.split(' #', 1)[0].strip()
        # Options after the hash start at its first ' --'; a line without one is as before.
        opts = []
        if ' --' in hsh:
            hsh, rest = hsh.split(' --', 1)
            hsh = hsh.strip()
            try:
                opts = shlex.split('--' + rest)
                line_parser().parse_args(opts)
            except (ValueError, _LineError) as e:
                sys.exit(f'shot: {a.list}:{n}: {e} (a line takes {", ".join(LINE_OPTS)})')
        if not hsh:
            sys.exit(f'shot: {a.list}:{n}: a name and then a hash')
        shots.append((n, name, hsh, opts))
    out = a.prefix
    if out.endswith('/'):
        os.makedirs(out, exist_ok=True)
    fails = []

    def one(shot):
        n, name, hsh, opts = shot
        path = f'{out}{name}.png'
        cmd = [sys.executable, os.path.abspath(__file__), hsh, path, '--wait', str(a.wait), '--size', a.size, '--fail-blank']
        if a.page:
            cmd += ['--page', a.page]
        if a.url:
            cmd += ['--url', a.url]
        if a.frames != 1:
            cmd += ['--frames', str(a.frames), '--every', str(a.every)]
        run = run_image_opts(a)
        # The run's --pair is a prefix, like --out: this line pairs with the strip of its name.
        if a.pair:
            i = run.index('--pair')
            run[i + 1] = a.pair + name
        cmd += run + opts  # the line's own options come last and win
        lo = line_parser().parse_args(opts)
        frames = lo.frames if lo.frames is not None else a.frames
        every = lo.every if lo.every is not None else a.every
        first = path if frames == 1 else f'{path[:-4]}-0.png'
        # The slot is taken here, so the timeout counts from it; the child inherits the locked
        # fd and holds the slot as long as it lives, even if this run is killed.
        slot = take_slot()
        t0 = time.time()
        try:
            r = subprocess.run(cmd, capture_output=True, text=True, timeout=a.wait * 3 + 90 + frames * (every + 2),
                               pass_fds=(slot,), env={**os.environ, HELD: '1'})
        except subprocess.TimeoutExpired:
            return n, name, [path], f'timed out after {time.time() - t0:.0f} s'
        finally:
            os.close(slot)
        # Every file the child wrote, a line each (the shot, frames, crops, sheets).
        written = [l for l in r.stdout.splitlines() if l.endswith('.png')] or [path]
        if r.returncode == 2:
            return n, name, written, 'blank: nothing drawn (a longer --wait?)'
        if r.returncode != 0:
            return n, name, written, (r.stderr.strip().splitlines() or [f'exit {r.returncode}'])[-1]
        if not os.path.exists(first):
            return n, name, written, 'no PNG written'
        return n, name, written, ''

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, a.jobs)) as ex:
        for n, name, written, err in ex.map(one, shots):
            if err:
                fails.append((n, name, err))
                print(f'FAIL {a.list}:{n} {name}: {err}', file=sys.stderr)
            else:
                print('\n'.join(written))
    if fails:
        print(f'shot: {len(fails)} of {len(shots)} failed: ' + ', '.join(f'{n} ({name})' for n, name, _ in fails), file=sys.stderr)
        sys.exit(1)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('hash', nargs='?', help="the page's hash, e.g. '#lab=h0' or '#demo&nosplash'")
    ap.add_argument('out', nargs='?', help='PNG to write; with --frames, out-0.png, out-1.png, ...')
    ap.add_argument('--wait', type=float, default=22, help='seconds to wait before the first shot (default 22)')
    ap.add_argument('--size', default='1280x800', help='viewport, WxH (default 1280x800)')
    ap.add_argument('--frames', type=int, default=1, help='shots to take')
    ap.add_argument('--every', type=float, default=0.2, help='seconds between frames (real time: a frame drawn in software takes long, so not the scene\'s; see --step)')
    ap.add_argument('--step', type=int, default=0, metavar='K',
                    help="with --frames, the scene's clock K frames on between shots (tdDebug.step) instead of --every: "
                         "frames exactly K/N s of scene time apart on a '#lab...&fps=N&freeze=T' page")
    ap.add_argument('--keys', default='', help="keys to press before the first shot, e.g. 'b,1' (KeyboardEvent.key values)")
    ap.add_argument('--click', default='', help="a click at 'x,y' (viewport pixels) before the first shot")
    ap.add_argument('--eval', default='', help='a JavaScript expression to evaluate after the wait; its value is printed')
    ap.add_argument('--page', default='', help='another HTML file to load instead of the built client')
    ap.add_argument('--url', default='', help="a page to load instead, e.g. a running td's 'http://127.0.0.1:PORT/'; the hash goes after it")
    ap.add_argument('--each', action='store_true', help='with --frames, evaluate --eval at every frame, printed after its PNG')
    ap.add_argument('--tris', nargs='?', const='', default=None, metavar='FILTER',
                    help="print each model's triangles (tdDebug.tris; names containing FILTER), demo and lab only")
    ap.add_argument('--feet', nargs='?', const='', default=None, metavar='FIG',
                    help="print each foot's lowest point over a gait (tdDebug.feet) for FIG, hN or kN (default: the #lab view's)")
    ap.add_argument('--feet-secs', type=float, default=2, help="seconds a survivor's feet are sampled for (default 2)")
    ap.add_argument('--fail-blank', action='store_true', help='exit 2 when a shot drew nothing (--list passes it)')
    ap.add_argument('--list', default='', help="a shot list: a line each, a name and a hash; shoots them all (with --out, --jobs)")
    ap.add_argument('--out', dest='prefix', default='', help="with --list, what goes before each name: a prefix ('screenshots/r1-') or a directory ('shots/r1/')")
    ap.add_argument('--jobs', type=int, default=SLOTS,
                    help=f"with --list, this run's shots at once (default {SLOTS}); never more than the machine's "
                         f'{SLOTS} slots (TD_SHOT_SLOTS) across all runs, which the rest wait for')
    ap.add_argument('--sheet', action='store_true',
                    help='with --frames, also write OUT-sheet.png: the frames in a grid, each labelled with its number')
    ap.add_argument('--sheet-cols', type=int, default=4, help='frames a row on a sheet (default 4); a pair sheet holds half as many pairs')
    ap.add_argument('--sheet-of', default='', metavar='PREFIX',
                    help='no browser: write a sheet of the frames PREFIX-0.png, PREFIX-1.png, ... on disk, '
                         'to OUT-sheet.png if OUT is given, else PREFIX-sheet.png')
    ap.add_argument('--pair', default='', metavar='PREFIX',
                    help="with --sheet or --sheet-of, also write OUT-pair.png: PREFIX's frame (left, old) beside "
                         "this strip's (right, new), frame by frame; with --list a prefix the line's name goes after")
    ap.add_argument('--crop', default='', metavar='X,Y,W,H', help='also write OUT-crop.png, this box of the shot in pixels; on a sheet, cuts each cell')
    ap.add_argument('--crop-center', default='', metavar='WxH', help="as --crop, a box of this size at the shot's centre (where the lab stands the figure)")
    ap.add_argument('--zoom', type=int, default=1, metavar='N',
                    help='enlarge a crop N times, each pixel a block (alone: the whole shot); on a sheet, at most what fits')
    a = ap.parse_args()
    if a.crop and a.crop_center:
        ap.error('--crop or --crop-center, not both')
    if a.zoom < 1 or a.sheet_cols < 1:
        ap.error('--zoom and --sheet-cols are 1 or more')
    if a.pair and not (a.sheet or a.sheet_of):
        ap.error('--pair goes with --sheet or --sheet-of')
    if a.sheet_of and (a.sheet or a.list):
        ap.error('--sheet-of builds from frames on disk: no --sheet, no --list')
    if a.list:
        shoot_list(a)
        return
    if a.sheet_of:
        frames = strip_frames(strip_base(a.sheet_of))
        if not frames:
            sys.exit(f'shot: --sheet-of: no {strip_base(a.sheet_of)}-N.png on disk')
        # One positional is the output's name: the hash slot holds it when no hash is given.
        dest = a.out or (a.hash if a.hash and not a.hash.startswith('#') else '')
        base = strip_base(dest) if dest else strip_base(a.sheet_of)
        refuse_existing(sheet_outputs(a, base))
        sheets_for(a, base, frames)
        return
    if not a.hash or not a.out:
        ap.error('a hash and a PNG to write, or --list, or --sheet-of')
    if a.sheet and a.frames < 2:
        ap.error('--sheet needs --frames 2 or more')
    cropping = bool(a.crop or a.crop_center or a.zoom > 1)
    if cropping or a.sheet:
        _pil()
        base = strip_base(a.out)
        shots = [a.out] if a.frames == 1 else [f'{base}-{i}.png' for i in range(a.frames)]
        refuse_existing(([crop_path(p) for p in shots] if cropping else []) + sheet_outputs(a, base))

    chrome = os.environ.get('CHROME') or shutil.which('google-chrome') or shutil.which('chromium') or shutil.which('chromium-browser')
    if not chrome:
        sys.exit('shot: no google-chrome or chromium on PATH (set CHROME)')
    index = a.page or os.path.join(ROOT, 'internal/web/dist/index.html')
    if not a.url and not os.path.exists(index):
        sys.exit(f'shot: {index} is missing; run ./build.sh web first')
    w, h = (int(v) for v in a.size.split('x'))
    # Held until this process exits; a --list run's child already holds its parent's.
    slot = None if os.environ.get(HELD) else take_slot()
    profile = tempfile.mkdtemp(prefix='td-shot-')
    # No swiftshader flags: the scene renders black with them. The GPU is used when there is one.
    proc = subprocess.Popen(
        [chrome, '--headless=new', '--remote-debugging-port=0', f'--user-data-dir={profile}',
         f'--window-size={w},{h}', '--hide-scrollbars', '--mute-audio', '--no-first-run',
         '--no-default-browser-check', '--allow-file-access-from-files', '--enable-unsafe-webgpu',
         '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
         '--disable-backgrounding-occluded-windows', 'about:blank'],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=_die_with_parent)
    rc = 0
    try:
        port_file = os.path.join(profile, 'DevToolsActivePort')
        for _ in range(100):
            if os.path.exists(port_file) and open(port_file).read().strip():
                break
            time.sleep(0.1)
        else:
            sys.exit('shot: chrome did not start')
        port = open(port_file).read().split()[0]
        tabs = json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json'))
        tab = next(t for t in tabs if t['type'] == 'page')
        page = Page(WS(tab['webSocketDebuggerUrl']))
        page.call('Page.enable')
        page.call('Runtime.enable')
        page.call('Network.enable')
        page.call('Network.setCacheDisabled', cacheDisabled=True)
        page.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=False)
        page.call('Page.navigate', url=(a.url.split('#')[0] if a.url else pathlib.Path(index).resolve().as_uri()) + a.hash)
        page.wait(a.wait)
        if a.click:
            x, y = (float(v) for v in a.click.split(','))
            for kind in ('mousePressed', 'mouseReleased'):
                page.call('Input.dispatchMouseEvent', type=kind, x=x, y=y, button='left', clickCount=1)
            page.wait(0.3)
        for key in [k for k in a.keys.split(',') if k]:
            code = ('Key' + key.upper()) if len(key) == 1 and key.isalpha() else ('Digit' + key) if key.isdigit() else key
            for kind in ('keyDown', 'keyUp'):
                page.call('Input.dispatchKeyEvent', type=kind, key=key, code=code, text=key if kind == 'keyDown' and len(key) == 1 else '')
            page.wait(0.3)
        if a.eval and not a.each:
            print(json.dumps(page.eval(a.eval)))
        if a.tris is not None:
            counts = page.eval(f'window.tdDebug ? tdDebug.tris({json.dumps(a.tris)}) : null')
            if counts is None:
                print('shot: no tdDebug on this page (only #demo and #lab have it)', file=sys.stderr)
                rc = 1
            else:
                for k, v in counts.items():
                    print(f'{k:40} {v:8}')
        if a.feet is not None:
            r = page.eval(f'window.tdDebug ? tdDebug.feet({json.dumps(a.feet)}, {a.feet_secs}).catch((e) => ({{error: String(e)}})) : null')
            if not r or 'error' in r:
                print(f"shot: feet: {(r or {}).get('error', 'no tdDebug on this page')}", file=sys.stderr)
                rc = 1
            else:
                print(r['text'])
                print('left  ' + ' '.join(f'{v:.3f}' for v in r['series']['left']))
                print('right ' + ' '.join(f'{v:.3f}' for v in r['series']['right']))
        base, ext = os.path.splitext(a.out)
        blank = False
        written = {}
        for i in range(a.frames):
            path = a.out if a.frames == 1 else f'{base}-{i}{ext}'
            if (page.shot(path) or 0) < BLANK:
                blank = True
            print(path)
            written[i] = path
            if a.eval and a.each:
                print(json.dumps(page.eval(a.eval)))
            if i + 1 < a.frames and a.step:
                r = page.call('Runtime.evaluate', expression=f'tdDebug.step({a.step})', returnByValue=True, awaitPromise=True)
                if 'exceptionDetails' in r:
                    sys.exit(f"shot: --step: {r['exceptionDetails'].get('exception', {}).get('description', r['exceptionDetails'].get('text'))}")
            elif i + 1 < a.frames:
                page.wait(a.every)
        # After the last frame, so cropping never stretches the time between frames.
        if cropping:
            for path in written.values():
                write_crop(path, a)
        if a.sheet:
            sheets_for(a, strip_base(a.out), written)
        for e in page.errors:
            print('console error:', e, file=sys.stderr)
        if page.errors:
            rc = 1
        if blank:
            print('shot: nothing was drawn, only the fog colour (the shaders still building? a longer --wait)', file=sys.stderr)
            if a.fail_blank and not rc:
                rc = 2
    finally:
        proc.terminate()
        try:
            proc.wait(5)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(profile, ignore_errors=True)
    sys.exit(rc)


if __name__ == '__main__':
    main()
