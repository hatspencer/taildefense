#!/usr/bin/env python3
"""Screenshots of the browser client from a headless Chrome, with nothing but the stdlib.

    tools/shot.py '#lab=h0&dist=6' screenshots/art-hero0.png
    tools/shot.py '#demo&nosplash&vol=0' screenshots/art-demo.png --wait 30 --size 1600x900
    tools/shot.py '#lab=3' screenshots/art-walk.png --frames 6 --every 0.15   # art-walk-0.png ...
    tools/shot.py '#demo&nosplash' out.png --eval 'document.title'              # prints the value
    tools/shot.py '#TOKEN&cam=300,200,0,60' out.png --url http://127.0.0.1:PORT/  # a running td's map
    tools/shot.py '#lab=places&site=mast&vol=0&webgl' x.png --tris mast            # triangles, by model
    tools/shot.py '#lab=h0&vol=0&webgl' x.png --feet                               # feet over a gait
    tools/shot.py --list shots.txt --out screenshots/r1- --wait 14                 # a shot list

A shot list has a shot a line, its name and then its hash ('#' starts a comment); every line
is shot with the same --size and --wait into --out + name + '.png' (--out a directory if it
ends in '/'), at most --jobs at once. Exit 1 naming the lines that failed or came out blank.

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
        if not hsh:
            sys.exit(f'shot: {a.list}:{n}: a name and then a hash')
        shots.append((n, name, hsh))
    out = a.prefix
    if out.endswith('/'):
        os.makedirs(out, exist_ok=True)
    fails = []

    def one(shot):
        n, name, hsh = shot
        path = f'{out}{name}.png'
        cmd = [sys.executable, os.path.abspath(__file__), hsh, path, '--wait', str(a.wait), '--size', a.size, '--fail-blank']
        if a.page:
            cmd += ['--page', a.page]
        if a.url:
            cmd += ['--url', a.url]
        # The slot is taken here, so the timeout counts from it; the child inherits the locked
        # fd and holds the slot as long as it lives, even if this run is killed.
        slot = take_slot()
        t0 = time.time()
        try:
            r = subprocess.run(cmd, capture_output=True, text=True, timeout=a.wait * 3 + 90,
                               pass_fds=(slot,), env={**os.environ, HELD: '1'})
        except subprocess.TimeoutExpired:
            return n, name, path, f'timed out after {time.time() - t0:.0f} s'
        finally:
            os.close(slot)
        if r.returncode == 2:
            return n, name, path, 'blank: nothing drawn (a longer --wait?)'
        if r.returncode != 0:
            return n, name, path, (r.stderr.strip().splitlines() or [f'exit {r.returncode}'])[-1]
        if not os.path.exists(path):
            return n, name, path, 'no PNG written'
        return n, name, path, ''

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, a.jobs)) as ex:
        for n, name, path, err in ex.map(one, shots):
            if err:
                fails.append((n, name, err))
                print(f'FAIL {a.list}:{n} {name}: {err}', file=sys.stderr)
            else:
                print(path)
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
    ap.add_argument('--every', type=float, default=0.2, help='seconds between frames')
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
    a = ap.parse_args()
    if a.list:
        shoot_list(a)
        return
    if not a.hash or not a.out:
        ap.error('a hash and a PNG to write, or --list')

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
        for i in range(a.frames):
            path = a.out if a.frames == 1 else f'{base}-{i}{ext}'
            if (page.shot(path) or 0) < BLANK:
                blank = True
            print(path)
            if a.eval and a.each:
                print(json.dumps(page.eval(a.eval)))
            if i + 1 < a.frames:
                page.wait(a.every)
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
