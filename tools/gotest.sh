#!/bin/sh
# Every Go test, for ./build.sh check: run inside the golang container, from the repository.
#
# internal/game's tests run one after another (none calls t.Parallel) and were most of a
# check, so they are dealt into PARTS parts, each a go test of its own, a few at a time beside
# the other packages. Dealing them round, not in runs, parts slow neighbours. Go caches each
# part by itself, and each part has go test's ten minutes to itself.
set -eu

PKG=taildefense/internal/game
PARTS=16

# Half the machine's threads at most: the other packages run at the same time, and some of
# their tests keep real time.
jobs=$(($(nproc) / 2))
[ "$jobs" -le 8 ] || jobs=8
[ "$jobs" -ge 1 ] || jobs=1

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# An empty -run pattern passes with nothing run, so a list that fails or comes back empty is an error.
if ! go test -list . "$PKG" >"$tmp/list" 2>&1; then
  cat "$tmp/list"
  exit 1
fi
grep -E '^(Test|Example|Fuzz)' "$tmp/list" >"$tmp/tests" || true
if [ "$(wc -l <"$tmp/tests")" -lt "$PARTS" ]; then
  echo "tools/gotest.sh: go test -list found fewer than $PARTS tests in $PKG:"
  cat "$tmp/list"
  exit 1
fi
go list ./... >"$tmp/packages"
grep -vx "$PKG" "$tmp/packages" >"$tmp/others"

i=0
while [ "$i" -lt "$PARTS" ]; do
  awk -v n="$PARTS" -v i="$i" 'NR % n == i' "$tmp/tests" | paste -sd '|' - >"$tmp/part$i"
  i=$((i + 1))
done

status=0
xargs go test <"$tmp/others" >"$tmp/others.out" 2>&1 &
others=$!
seq 0 $((PARTS - 1)) | PKG=$PKG DIR=$tmp xargs -P "$jobs" -I{} sh -c '
  go test -run "^($(cat "$DIR/part$1"))\$" "$PKG" >"$DIR/part$1.out" 2>&1' part {} || status=1
wait "$others" || status=1

cat "$tmp/others.out"
i=0
while [ "$i" -lt "$PARTS" ]; do
  i=$((i + 1))
  # The part's own ok or FAIL line says which part it was; go test's other output is left as is.
  awk -v p="part $i of $PARTS" '/^(ok  |FAIL)\t/ { print $0 "\t" p; next } { print }' "$tmp/part$((i - 1)).out"
done
exit "$status"
