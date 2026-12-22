#!/usr/bin/env sh
# Build, test or install taildefense in a container, so Go need not be installed here.
#
#   ./build.sh build      static binary for this machine at ./td, browser client included
#   ./build.sh install    build, then run ./td install -f
#   ./build.sh dist       cross-compile dist/td-<os>-<arch> for macOS and Linux
#   ./build.sh check      gofmt verification, go vet, go test, and the client's type check
#   ./build.sh test       go test only, extra arguments go to go test
#   ./build.sh soak [n]   bots play n more games (default 12) to late waves, checking every tick
#   ./build.sh fuzz [t]   fuzz the commands players give, for t (default 2m)
#   ./build.sh netsim [s] a host and a client through an impaired path, s seconds (default
#                         10) for each delay and loss, tabling frame gaps and round trips
#   ./build.sh golden     rewrite the golden game's record, the launcher's golden frames, the
#                         walk prediction's fixture and the page's frame fixture after a
#                         deliberate change
#   ./build.sh web-baseline
#                         rewrite web/test/baseline.json, the survivors' measures the client's
#                         tests hold every change to, after a deliberate change
#   ./build.sh web        the browser client only, into internal/web/dist
#   ./build.sh go <args>  one off go command, e.g. go test ./internal/ui
#   ./build.sh npm <args> one off npm command in web/, e.g. npm install three@0.170.0
#   ./build.sh voice <tool> <args>
#                         a voice tool from tools/voice in its Python container, e.g.
#                         voice measure clip.wav or voice lines/turtles (tools/voice/README.md)
#   ./build.sh fmt        gofmt -w every source file
#   ./build.sh tidy       go mod tidy
#   ./build.sh shell      a shell inside the build container (interactive only)
#
# The toolchains always run in the golang and node images as your own user, never a Go or
# Node on PATH, so every install of a commit is the same build. Docker and Podman both work,
# Docker first. Override the images with TAILDEFENSE_GO_IMAGE and TAILDEFENSE_NODE_IMAGE and
# the engines with TAILDEFENSE_CONTAINER_ENGINE.
#
# This is also the build half of `taildefense update`: it clones the repository and runs the
# clone's build.sh, then the new binary's install. The host module cache is mounted into the
# Go container, so a warm machine builds with no network beyond the git fetch.
set -eu

cd "$(dirname "$0")"

# Pinned by digest, so a tag moved upstream cannot change what every `td update` builds with.
# The digest is the multi-arch index's, not one platform's, so arm64 and amd64 each pull their
# own image from it; docs/development.md says how to bump it. The tag is there for readers and
# is the one mf, slip and hive build with: while theirs resolves to this same index the layers
# are shared and one pull serves all four, and once the tag moves on, td keeps its own copy
# until the digest here is bumped. Qualified with its registry because Podman enforcing short
# names would otherwise ask which registry "golang" means, and `taildefense update` runs this
# with no terminal to answer on.
GO_PIN=docker.io/library/golang:1.27-alpine@sha256:70bd7ddea8b6cbe5d6943cde279d6b67feb10cc924fb9100d1d8757c1575b280
NODE_PIN=docker.io/library/node:26-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5
IMAGE=${TAILDEFENSE_GO_IMAGE:-$GO_PIN}
NODE_IMAGE=${TAILDEFENSE_NODE_IMAGE:-$NODE_PIN}
BINARY=td
PLATFORMS="darwin/arm64 darwin/amd64 linux/amd64 linux/arm64"

usage() {
  sed -n '2,27p' "$0" | sed 's/^# \{0,1\}//'
  exit "${1:-0}"
}

ENGINE=

engine() {
  [ -n "$ENGINE" ] && return 0
  for candidate in ${TAILDEFENSE_CONTAINER_ENGINE:-docker podman}; do
    command -v "$candidate" >/dev/null 2>&1 || continue
    "$candidate" info >/dev/null 2>&1 || continue
    ENGINE=$candidate
    return 0
  done
  return 1
}

need_engine() {
  if engine; then
    return 0
  fi
  {
    echo "error: no usable container engine."
    echo "  Tried: ${TAILDEFENSE_CONTAINER_ENGINE:-docker podman}, none installed with a reachable daemon."
    echo "  Install Docker or Podman and try again. A local Go toolchain is not used."
  } >&2
  exit 1
}

# Rootless Podman already maps this user to root in the container, so --user there would
# pick a subuid the host user does not own; keep-id is its equivalent.
engine_id_flags() {
  if [ "$ENGINE" = podman ] &&
    [ "$(podman info --format '{{.Host.Security.Rootless}}' 2>/dev/null)" = true ]; then
    echo "--userns=keep-id"
  else
    echo "--user $(id -u):$(id -g)"
  fi
}

# :z relabels a Podman bind mount for SELinux; without it every read inside is denied.
engine_mount_suffix() {
  if [ "$ENGINE" = podman ]; then
    echo ":z"
  fi
}

# Commit and dirty flag are read on the host: the container has no git. Untracked files do
# not make a build dirty, the same rule mf follows.
commit() {
  if [ -n "${TAILDEFENSE_COMMIT:-}" ]; then
    echo "$TAILDEFENSE_COMMIT"
  else
    git rev-parse --short HEAD 2>/dev/null || echo unknown
  fi
}

dirty() {
  if [ -n "${TAILDEFENSE_COMMIT:-}" ]; then
    echo false
  elif [ -n "$(git status --porcelain --untracked-files=no 2>/dev/null)" ]; then
    echo true
  else
    echo false
  fi
}

# The commit's date, ISO 8601 with no spaces so it survives -ldflags; empty when git cannot say.
commit_date() {
  git log -1 --format=%cI "$(commit)" 2>/dev/null || true
}

ldflags() {
  echo "-s -w -X taildefense/internal/version.Commit=$(commit) -X taildefense/internal/version.Dirty=$(dirty) -X taildefense/internal/version.CommitDate=$(commit_date)"
}

host_target() {
  os=$(uname -s | tr '[:upper:]' '[:lower:]')
  case "$os" in
    linux | darwin) ;;
    *)
      echo "error: unsupported OS $os (linux and darwin only)" >&2
      exit 1
      ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) arch=amd64 ;;
    arm64 | aarch64) arch=arm64 ;;
    *)
      echo "error: unsupported architecture $(uname -m)" >&2
      exit 1
      ;;
  esac
  echo "$os/$arch"
}

# The host's module cache, so a warm machine builds with no network. The fallback lives
# outside the tree because Go writes the cache read-only, and an update deletes its clone.
# Only the Go container mounts it, writable because a cold cache is filled there; Go checks
# every module it downloads against go.sum.
modcache() {
  if [ -d "${GOMODCACHE:-$HOME/go/pkg/mod}" ]; then
    echo "${GOMODCACHE:-$HOME/go/pkg/mod}"
  else
    mkdir -p "${TAILDEFENSE_MODCACHE:-$HOME/.cache/taildefense-modcache}"
    echo "${TAILDEFENSE_MODCACHE:-$HOME/.cache/taildefense-modcache}"
  fi
}

# The main checkout, which a git worktree shares its caches with; this checkout otherwise.
main_checkout() {
  common=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || common=
  case "$common" in
    */.git) echo "${common%/.git}" ;;
    *) echo "$PWD" ;;
  esac
}

# Compiler cache in the main checkout's .gocache, which a git worktree shares so it does not
# compile from cold; overridable because Go locks it and parallel builds serialise.
GOCACHE_DIR="${TAILDEFENSE_GOCACHE:-$(main_checkout)/.gocache}"
# The voice tools' venv, Piper voices and whisper models, in the main checkout's .voicecache.
VOICECACHE_DIR="${TAILDEFENSE_VOICECACHE:-$(main_checkout)/.voicecache}"

# Every build container is named and labelled after this tool, so none is left behind. --rm
# removes one when it exits; the trap removes the running one when this script is interrupted
# (ctrl+c, a killed background update), before its client can; and each run first removes any
# stopped one a hard kill left. The images are kept, they are the shared build cache, until a
# bumped pin has replaced one (below).
BUILD_LABEL="dev.taildefense.build=$BINARY"
CONTAINER=
BUILD_SEQ=0

# remove_container removes this run's container by its name and td's label both, so another
# project's container that happened to hold the name is never one.
remove_container() {
  if [ -n "$CONTAINER" ]; then
    # shellcheck disable=SC2046
    set -- $("$ENGINE" ps -aq --filter "name=^$CONTAINER\$" --filter "label=$BUILD_LABEL" \
      2>/dev/null || true)
    if [ $# -gt 0 ]; then
      "$ENGINE" rm -f "$@" >/dev/null 2>&1 || true
    fi
    CONTAINER=
  fi
}

sweep_containers() {
  # shellcheck disable=SC2046
  set -- $("$ENGINE" ps -aq --filter "label=$BUILD_LABEL" --filter status=exited \
    --filter status=created 2>/dev/null || true)
  if [ $# -gt 0 ]; then
    "$ENGINE" rm -f "$@" >/dev/null 2>&1 || true
  fi
}

# Which pinned images this machine has built with, so the one a bumped digest replaced does not
# stay for good: one file per engine and image under ~/.cache, where every checkout and every
# `td update` clone of this user finds it, holding the reference, its mtime the last build that
# used it. Only a pin is recorded, never an override, and only one of the shape the pins have
# (docker.io/library/golang or node, a tag, a sha256 digest); a record of any other shape is
# deleted unread, so a hand-edited file cannot name an image to remove. After a run that
# succeeded with the pin, an earlier pin of the same kind and engine that no build has used for
# IMAGE_GRACE is removed with a plain rmi by repository@digest, never -f, and only while it is
# td's alone (image_alone). The grace keeps two checkouts that pin different digests at once, a
# bump's branch and main, from removing each other's image on every switch. One kept or one
# that would not go stays recorded and is tried again a grace later; none fails the build or
# says a word. `td uninstall` reads the same records (internal/cli/buildimages.go).
IMAGE_RECORD="${TAILDEFENSE_IMAGE_RECORD:-$HOME/.cache/taildefense-images}"
IMAGE_GRACE=4320 # minutes: three days
USED_GO=
USED_NODE=

# pinned_repo names the repository of a reference of the shape a pin of this kind has, and
# fails for anything else.
pinned_repo() {
  case "$1" in
    go) repo=golang ;;
    node) repo=node ;;
    *) return 1 ;;
  esac
  printf '%s\n' "$2" | grep -Eqx "docker\\.io/library/$repo:[A-Za-z0-9._-]+@sha256:[0-9a-f]{64}" ||
    return 1
  echo "$repo"
}

image_file() {
  echo "$IMAGE_RECORD/$1-$ENGINE-$(printf '%s' "$2" | cksum | cut -d' ' -f1)"
}

# record_image notes a successful run with this kind's image, when the image is the pin. The
# file is written beside and renamed over, so a concurrent run reads the old one or the new.
record_image() {
  if [ "$2" != "$3" ] || ! pinned_repo "$1" "$2" >/dev/null; then
    return 0
  fi
  f=$(image_file "$1" "$2")
  tmp="$IMAGE_RECORD/.new-$$"
  {
    mkdir -p "$IMAGE_RECORD" && printf '%s\n' "$2" >"$tmp" && mv -f "$tmp" "$f"
  } 2>/dev/null || rm -f "$tmp" 2>/dev/null || true
}

# image_alone says the image $1 (repository@digest) is td's alone: it carries no tag (one
# pulled by digest has none, so a tag is someone else's, golang:1.27-alpine pulled by another
# project onto the same image), every digest it is known by is of repository $2 (Podman keeps
# the index's and the platform manifest's), and no container uses it, running or stopped, td's
# or not. Then rmi deletes it rather than only untagging a name, and nothing else is named by
# it. Any command that fails says no.
image_alone() {
  want=$2
  info=$("$ENGINE" image inspect \
    --format '{{.Id}} {{len .RepoTags}}{{range .RepoDigests}} {{.}}{{end}}' "$1" 2>/dev/null) ||
    return 1
  # shellcheck disable=SC2086
  set -- $info
  if [ $# -lt 3 ] || [ "$2" != 0 ]; then
    return 1
  fi
  id=$1
  shift 2
  for d in "$@"; do
    case "${d#docker.io/}" in
      "library/$want@sha256:"* | "$want@sha256:"*) ;;
      *) return 1 ;;
    esac
  done
  users=$("$ENGINE" ps -aq --filter "ancestor=$id" 2>/dev/null) || return 1
  [ -z "$users" ]
}

# prune_images removes this kind's earlier pins once a run with the current pin has succeeded.
prune_images() {
  if [ "$2" != "$3" ] || [ ! -d "$IMAGE_RECORD" ]; then
    return 0
  fi
  kind=$1
  pin=$2
  current=$(image_file "$kind" "$pin")
  find "$IMAGE_RECORD" -type f -name "$kind-$ENGINE-*" -mmin +"$IMAGE_GRACE" 2>/dev/null |
    while IFS= read -r f; do
      [ "$f" != "$current" ] || continue
      ref=$(head -n 1 "$f" 2>/dev/null) || continue
      [ "$ref" != "$pin" ] || continue
      if ! repo=$(pinned_repo "$kind" "$ref"); then
        rm -f "$f" 2>/dev/null || true
        continue
      fi
      old="docker.io/library/$repo@${ref#*@}"
      if image_alone "$old" "$repo" && "$ENGINE" rmi "$old" 2>/dev/null | grep -q '^Deleted'; then
        echo "removed the old build image $ref"
      fi
      if "$ENGINE" image inspect "$old" >/dev/null 2>&1; then
        touch "$f" 2>/dev/null || true
      else
        rm -f "$f" 2>/dev/null || true
      fi
    done || true
}

# contain runs one container as the calling user with the checkout at /src and HOME at the
# directory given first: a mounted one, not /tmp, so tests that shorten $HOME to ~ see a
# realistic home. The commit is stamped on the host (above) and nothing inside needs git, so
# .git is mounted over itself read-only; in a git worktree that is the file naming the main
# checkout's git directory, which is never mounted at all.
contain() {
  home=$1
  shift
  mkdir -p "$home"
  need_engine
  z=$(engine_mount_suffix)
  if [ -e .git ]; then
    set -- -v "$PWD/.git:/src/.git:ro${z:+,z}" "$@"
  fi
  sweep_containers
  BUILD_SEQ=$((BUILD_SEQ + 1))
  CONTAINER="$BINARY-build-$$-$BUILD_SEQ"
  trap 'remove_container; exit 130' INT TERM HUP
  status=0
  # shellcheck disable=SC2086
  "$ENGINE" run --rm --name "$CONTAINER" --label "$BUILD_LABEL" \
    $(engine_id_flags) \
    -e HOME=/gohome \
    -v "$PWD:/src$z" \
    -v "$home:/gohome$z" \
    -w /src \
    ${TTY_FLAGS:-} \
    "$@" || status=$?
  trap - INT TERM HUP
  remove_container
  return "$status"
}

# run executes a command in the golang image, with the compiler and module caches.
# -d=fmahash=qn quietly keeps the compiler from fusing a*b+c into one rounding on arm64,
# which amd64 never does, so the game plays the same tick for tick on every machine and the
# golden game recorded on one passes on the other.
run() {
  mkdir -p "$GOCACHE_DIR/build"
  z=$(engine_mount_suffix)
  contain "$GOCACHE_DIR/home" \
    -e CGO_ENABLED=0 \
    -e "GOFLAGS=-mod=readonly -gcflags=all=-d=fmahash=qn" \
    -e GOCACHE=/gobuild \
    -e GOMODCACHE=/gomodcache \
    -e TD_SOAK -e TD_SOAK_ONE -e TD_GOLDEN -e TD_NETSIM -e TD_NETSIM_SECS \
    -v "$GOCACHE_DIR/build:/gobuild$z" \
    -v "$(modcache):/gomodcache$z" \
    "$@" || return
  record_image go "$IMAGE" "$GO_PIN"
  USED_GO=1
}

# run_node executes a command in web/ in the node image. Its home, where npm keeps its cache,
# is its own, and none of Go's caches is mounted.
run_node() {
  contain "$GOCACHE_DIR/node" -w /src/web "$NODE_IMAGE" "$@" || return
  record_image node "$NODE_IMAGE" "$NODE_PIN"
  USED_NODE=1
}

# voice_image builds the voice tools' image from tools/voice/Containerfile once per change to
# that file, tagged with its checksum. A failed build stops here, before anything is pruned.
VOICE_REPO=localhost/taildefense-voice
voice_image() {
  tag="$VOICE_REPO:$(cksum <tools/voice/Containerfile | cut -d' ' -f1)"
  if ! "$ENGINE" image inspect "$tag" >/dev/null 2>&1; then
    echo "building the voice image $tag" >&2
    "$ENGINE" build -q --label "$BUILD_LABEL" -t "$tag" -f tools/voice/Containerfile \
      tools/voice >/dev/null || exit 1
  fi
  echo "$tag"
}

# prune_voice_images works as prune_images does for the Go and Node images: each successful run
# touches a record of its image in .voicecache/images, and a voice image of another tag whose
# record no run has touched for IMAGE_GRACE is removed with a plain rmi, never -f. A record
# whose content is not a tag of VOICE_REPO is deleted unread.
prune_voice_images() {
  dir="$VOICECACHE_DIR/images"
  mkdir -p "$dir"
  cur="$dir/${1##*:}"
  printf '%s\n' "$1" >"$cur.new" && mv -f "$cur.new" "$cur"
  find "$dir" -type f -mmin +"$IMAGE_GRACE" 2>/dev/null | while IFS= read -r f; do
    [ "$f" != "$cur" ] || continue
    ref=$(head -n 1 "$f" 2>/dev/null) || continue
    if ! printf '%s\n' "$ref" | grep -Eqx "$VOICE_REPO:[0-9]+"; then
      rm -f "$f"
      continue
    fi
    "$ENGINE" rmi "$ref" >/dev/null 2>&1 && echo "removed the old voice image $ref"
    "$ENGINE" image inspect "$ref" >/dev/null 2>&1 || rm -f "$f"
  done || true
}

# canon prints the canonical form of an absolute path (symlinks and .. resolved, no trailing
# slash) and the folder to mount for it: the path itself if it is a folder, else the folder it
# is in or would be written in, which must exist.
canon() {
  if [ -d "$1" ]; then
    d=$(cd "$1" && pwd -P) || return 1
    echo "$d $d"
  else
    d=$(cd "$(dirname "$1")" 2>/dev/null && pwd -P) || return 1
    echo "$d/$(basename "$1") $d"
  fi
}

# run_voice runs tools/voice/enter.sh in the voice image with .voicecache at /voicecache. Each
# absolute path among the arguments, alone or after an option's "=", is canonicalised. One in
# this checkout is rewritten to its place under /src. One outside it is mounted at the same
# path, each folder once: the folder it names, or the one it is in. /, $HOME, $HOME's parent and
# the dot-folders right under $HOME are refused, as are paths with a space. SELinux labelling is
# off for this container instead of relabelling those folders.
run_voice() {
  tag=$(voice_image) || exit 1
  mkdir -p "$VOICECACHE_DIR"
  here=$(pwd -P)
  home=$(cd "$HOME" && pwd -P)
  mounts=
  seen=" "
  n=$#
  for arg in "$@"; do
    pre=
    val=$arg
    case "$arg" in
      -*=/*)
        pre="${arg%%=*}="
        val=${arg#*=}
        ;;
    esac
    case "$val" in
      /*)
        case "$val" in
          *" "*)
            echo "error: $val: a path with a space cannot be mounted" >&2
            exit 2
            ;;
        esac
        c=$(canon "$val") || {
          echo "error: $val: no folder $(dirname "$val")" >&2
          exit 2
        }
        path=${c% *}
        d=${c#* }
        case "$path" in
          "$here")
            val=/src
            ;;
          "$here"/*)
            val="/src/${path#"$here"/}"
            ;;
          *)
            case "$d" in
              / | "$home" | "$(dirname "$home")")
                echo "error: $val: refusing to mount $d; put it in a folder of its own" >&2
                exit 2
                ;;
              "$home"/.*)
                case "${d#"$home"/}" in
                  */*) ;;
                  *)
                    echo "error: $val: refusing to mount $d, a dot-folder of your home" >&2
                    exit 2
                    ;;
                esac
                ;;
            esac
            case "$seen" in
              *" $d "*) ;;
              *)
                mounts="$mounts -v $d:$d"
                seen="$seen$d "
                ;;
            esac
            val=$path
            ;;
        esac
        ;;
    esac
    set -- "$@" "$pre$val"
  done
  shift "$n"
  z=$(engine_mount_suffix)
  # shellcheck disable=SC2086
  contain "$VOICECACHE_DIR/home" \
    --security-opt label=disable \
    -e TD_VOICE_IMAGE="$tag" \
    -e TD_VOICE_MODELS=/voicecache/voices \
    -e HF_HOME=/voicecache/hf \
    -e PYTHONDONTWRITEBYTECODE=1 \
    -e PIP_CACHE_DIR=/voicecache/pip \
    -v "$VOICECACHE_DIR:/voicecache$z" \
    $mounts \
    "$tag" sh /src/tools/voice/enter.sh "$@" || return
  prune_voice_images "$tag"
}

build_one() {
  os=${1%/*}
  arch=${1#*/}
  out=$2
  echo "  $os/$arch -> $out"
  run -e "GOOS=$os" -e "GOARCH=$arch" "$IMAGE" \
    go build -mod=readonly -trimpath -ldflags "$(ldflags)" -o "$out" .
}

# web_build bundles the browser client into internal/web/dist, which the binary embeds. npm's
# cache lives in the mounted home, so a warm machine installs with no network. No package's
# install script runs: esbuild's is the only one, and esbuild's binary comes as an optional
# dependency without it.
NPM_CI='npm ci --ignore-scripts --no-audit --no-fund --loglevel=error'
web_build() {
  echo "  client -> internal/web/dist"
  run_node sh -c "$NPM_CI && npm run --silent build"
}

GO_FILES='find . -name "*.go" -not -path "./.gocache/*" -not -path "./.voicecache/*" -not -path "./dist/*" -not -path "./web/node_modules/*"'

cmd=${1:-build}
[ $# -gt 0 ] && shift

case "$cmd" in
  -h | --help | help)
    usage 0
    ;;
  build)
    need_engine
    web_build
    build_one "$(host_target)" "./$BINARY"
    echo "built ./$BINARY ($(commit))"
    ;;
  install)
    need_engine
    web_build
    build_one "$(host_target)" "./$BINARY"
    "./$BINARY" install -f
    ;;
  dist)
    need_engine
    rm -rf dist && mkdir -p dist
    web_build
    for p in $PLATFORMS; do
      build_one "$p" "dist/$BINARY-${p%/*}-${p#*/}"
    done
    # Bare names: the glob expands before the redirect creates SHA256SUMS.
    (cd dist && (shasum -a 256 -- * >SHA256SUMS 2>/dev/null || sha256sum -- * >SHA256SUMS))
    ls -l dist
    ;;
  check)
    need_engine
    run "$IMAGE" sh -c '
      out=$(gofmt -l $('"$GO_FILES"'));
      if [ -n "$out" ]; then echo "gofmt needed:"; echo "$out"; exit 1; fi
      go vet -mod=readonly ./... && sh tools/gotest.sh'
    run_node sh -c "$NPM_CI && npm run --silent check"
    ;;
  web)
    need_engine
    web_build
    ;;
  npm)
    need_engine
    run_node npm "$@"
    ;;
  voice)
    need_engine
    run_voice "$@"
    ;;
  test)
    need_engine
    run "$IMAGE" go test -mod=readonly "$@" ./...
    ;;
  soak)
    need_engine
    export TD_SOAK="${1:-12}"
    run "$IMAGE" go test -mod=readonly -timeout 60m -run Soak -v ./internal/playtest
    ;;
  fuzz)
    need_engine
    run "$IMAGE" go test -mod=readonly -run '^$' -fuzz FuzzCommands -fuzztime "${1:-2m}" ./internal/playtest
    ;;
  netsim)
    need_engine
    export TD_NETSIM=1 TD_NETSIM_SECS="${1:-10}"
    run "$IMAGE" go test -mod=readonly -timeout 60m -run Netcode -v ./internal/netsim
    ;;
  golden)
    need_engine
    export TD_GOLDEN=update
    run "$IMAGE" go test -mod=readonly -run Golden ./internal/playtest ./internal/tui ./internal/game ./internal/web
    git status --short -- internal/playtest/testdata internal/tui/testdata web/test 2>/dev/null || true
    ;;
  web-baseline)
    need_engine
    run_node sh -c "$NPM_CI && TD_BASELINE=update npm run --silent baseline"
    git status --short -- web/test/baseline.json 2>/dev/null || true
    ;;
  go)
    need_engine
    run "$IMAGE" go "$@"
    ;;
  fmt)
    need_engine
    run "$IMAGE" sh -c 'gofmt -l -w $('"$GO_FILES"')'
    ;;
  tidy)
    need_engine
    run -e GOFLAGS= "$IMAGE" go mod tidy
    ;;
  shell)
    need_engine
    # A shell with no terminal starts, reads nothing and hangs silently.
    if [ ! -t 0 ] || [ ! -t 1 ]; then
      echo "build.sh shell needs a terminal: stdin or stdout is not a tty." >&2
      echo "Run one command instead: ./build.sh check, or ./build.sh go test ./internal/ui" >&2
      exit 2
    fi
    TTY_FLAGS="-it" run "$IMAGE" sh
    ;;
  *)
    echo "unknown command: $cmd" >&2
    usage 1
    ;;
esac

# Reached only when every step succeeded: set -e leaves at the first that fails.
if [ -n "$USED_GO" ]; then
  prune_images go "$IMAGE" "$GO_PIN"
fi
if [ -n "$USED_NODE" ]; then
  prune_images node "$NODE_IMAGE" "$NODE_PIN"
fi
