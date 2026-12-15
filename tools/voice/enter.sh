#!/bin/sh
# Runs inside the voice image (./build.sh voice): makes or reuses the venv in /voicecache, then
# runs one of the tools. Each requirements.lock and image has a venv of its own, venv-<stamp>.
#
#   enter.sh measure clip.wav ...   tools/voice/measure.py
#   enter.sh lines/turtles ...      tools/voice/lines/turtles.py
#   enter.sh some/script.py ...     that script, from the checkout's root
#   enter.sh relock                 rewrite requirements.lock, with hashes, from requirements.txt
#   enter.sh python ...             the venv's python
set -eu

V=/src/tools/voice
GRACE=4320 # minutes: three days, as for the build images
stamp="$(cksum <"$V/requirements.lock" | cut -d' ' -f1) ${TD_VOICE_IMAGE:-}"
VENV="/voicecache/venv-$(printf '%s' "$stamp" | cksum | cut -d' ' -f1)"
PIP="--disable-pip-version-check -q --only-binary=:all:"

venv() {
  if [ "$(cat "$VENV/.td-stamp" 2>/dev/null || true)" = "$stamp" ]; then
    touch "$VENV/.td-stamp"
    return 0
  fi
  echo "making the voice venv in .voicecache (once per requirements.lock and image)" >&2
  rm -rf "$VENV"
  python3.12 -m venv "$VENV"
  # shellcheck disable=SC2086
  "$VENV/bin/pip" install $PIP --no-deps --require-hashes -r "$V/requirements.lock"
  printf '%s\n' "$stamp" >"$VENV/.td-stamp"
}

# prune removes the venvs of other stamps that no run has used for GRACE, after a run that
# succeeded, so two checkouts on different requirements.lock files do not undo each other.
prune() {
  for d in /voicecache/venv /voicecache/venv-*; do
    [ -d "$d" ] && [ "$d" != "$VENV" ] || continue
    if [ -z "$(find "$d" -maxdepth 1 -name .td-stamp -mmin -"$GRACE" 2>/dev/null)" ]; then
      rm -rf "$d"
    fi
  done
}

[ $# -gt 0 ] || { sed -n '5,9p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }

case "$1" in
  relock)
    tmp=$(mktemp -d)
    python3.12 -m venv "$tmp/venv"
    # shellcheck disable=SC2086
    "$tmp/venv/bin/pip" install $PIP -r "$V/requirements.txt"
    "$tmp/venv/bin/pip" freeze --exclude pip >"$tmp/pins"
    "$tmp/venv/bin/python" "$V/lock.py" "$tmp/pins" "$V/requirements.lock"
    rm -rf "$tmp"
    echo "rewrote tools/voice/requirements.lock" >&2
    exit 0
    ;;
  python)
    shift
    venv
    "$VENV/bin/python" "$@"
    ;;
  *)
    case "$1" in
      *.py) script=$1 ;;
      *) script=$V/$1.py ;;
    esac
    shift
    venv
    "$VENV/bin/python" "$script" "$@"
    ;;
esac
prune
