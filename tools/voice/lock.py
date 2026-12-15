"""Write requirements.lock with hashes: lock.py <pins> <out>. <pins> holds name==version lines
(a pip freeze); each gets the SHA-256 of every wheel PyPI has for it that Python 3.12 on Linux
(x86_64 or aarch64) can install, so pip's --require-hashes takes the lock on either machine.
The first three comment lines of <out>, if it exists, are kept."""
import json
import sys
import urllib.request
from pathlib import Path


def fits(fn):
    if not fn.endswith(".whl"):
        return False
    py, abi, plat = fn[:-4].split("-")[-3:]
    pys = py.split(".")
    if not any(p in ("cp312", "py3", "py2", "cp3") for p in pys) and abi != "abi3":
        return False
    if abi not in ("none", "abi3", "cp312"):
        return False
    return plat == "any" or ("linux" in plat and ("x86_64" in plat or "aarch64" in plat))


def main():
    pins, out = Path(sys.argv[1]), Path(sys.argv[2])
    head = []
    if out.exists():
        head = [ln for ln in out.read_text().splitlines() if ln.startswith("#")][:3]
    lines = list(head)
    for ln in pins.read_text().splitlines():
        ln = ln.strip()
        if not ln or ln.startswith("#"):
            continue
        name, ver = ln.split("==")
        url = f"https://pypi.org/pypi/{name}/{ver}/json"
        with urllib.request.urlopen(url) as r:
            files = json.load(r)["urls"]
        hs = sorted({f["digests"]["sha256"] for f in files if fits(f["filename"])})
        if not hs:
            sys.exit(f"{name}=={ver}: no wheel for Python 3.12 on Linux")
        lines.append(f"{name}=={ver} \\")
        lines += [f"    --hash=sha256:{h}" + (" \\" if i < len(hs) - 1 else "")
                  for i, h in enumerate(hs)]
    out.write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
