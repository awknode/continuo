#!/usr/bin/env bash
# Full renderer parity gate. --fast skips only the two historically long suites.
# No install, live backend or generation is involved: checks own their fake I/O.
set -u
set -o pipefail
fast=0
for arg in "$@"; do
  case "$arg" in
    --fast) fast=1 ;;
    *) printf 'usage: bash checks/run-bundle-parity.sh [--fast]\n' >&2; exit 2 ;;
  esac
done
repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd) || exit 2
cd "$repo" || exit 2
node_exe=${NODE_EXE:-node}
if ! command -v "$node_exe" >/dev/null 2>&1; then
  printf 'Node not found; set NODE_EXE to the executable.\n' >&2
  exit 2
fi
scratch_base=${HERMES_SCRATCH_DIR:-${LOCALAPPDATA:+$LOCALAPPDATA/hermes/cache/scratch}}
if [ -z "$scratch_base" ]; then scratch_base=${TMPDIR:-}; fi
if [ -z "$scratch_base" ]; then
  printf 'Set HERMES_SCRATCH_DIR (native absolute path) for bundle/log output.\n' >&2
  exit 2
fi
# Normalize once through Node: native tools need C:/... rather than /c/... on Windows.
export TMPDIR="$scratch_base"
export FILM_SUITE_PARITY_DIR
FILM_SUITE_PARITY_DIR=$("$node_exe" -e 'process.stdout.write(require("path").resolve(process.argv[1], "stage1"))' "$scratch_base") || exit 2
mkdir -p "$FILM_SUITE_PARITY_DIR/parity-logs" || exit 2
bundle="$FILM_SUITE_PARITY_DIR/bundle.js"
source_target=desktop/film-suite/plugin.js
printf 'Building %s\n' "$bundle"
"$node_exe" -e '
  const path = require("path")
  const nm = process.env.HERMES_NODE_MODULES || process.env.NODE_PATH?.split(path.delimiter)[0]
  const esbuild = nm ? require(path.join(nm,"esbuild")) : require("esbuild")
  esbuild.buildSync({entryPoints:["desktop/film-suite/plugin.js"],bundle:true,format:"esm",platform:"browser",external:["@hermes/plugin-sdk","react","react/jsx-runtime"],charset:"utf8",outfile:path.join(process.env.FILM_SUITE_PARITY_DIR,"bundle.js"),logLevel:"warning"})
' || { printf 'FAIL: bundle build\n' >&2; exit 1; }
passed=0
failed=0
skipped=0
printf '\n%-36s %-10s %-6s %s\n' CHECK TARGET RESULT EXIT
# The glob includes model-agnostic, radius-scale, catalog-only-model and submit-equivalence;
# these are mandatory in BOTH full and --fast mode.
for check_file in checks/*.cjs; do
  name=${check_file##*/}
  name=${name%.cjs}
  for target_kind in plugin.js bundle.js; do
    if [ "$fast" -eq 1 ] && { [ "$name" = film-suite-page-live ] || [ "$name" = music-map-phase3 ]; }; then
      printf '%-36s %-10s %-6s %s\n' "$name" "$target_kind" SKIP --fast
      skipped=$((skipped+1))
      continue
    fi
    if [ "$target_kind" = plugin.js ]; then target="$source_target"; else target="$bundle"; fi
    log="$FILM_SUITE_PARITY_DIR/parity-logs/$name.$target_kind.log"
    # Each checker finishes before another starts; candidate bytes stay fixed.
    "$node_exe" "$check_file" "$target" >"$log" 2>&1
    rc=$?
    printf '\nrc=%s\n' "$rc" >>"$log"
    if [ "$rc" -eq 0 ]; then
      result=PASS
      passed=$((passed+1))
    else
      result=FAIL
      failed=$((failed+1))
    fi
    printf '%-36s %-10s %-6s %s\n' "$name" "$target_kind" "$result" "$rc"
    if [ "$rc" -ne 0 ]; then printf '  Evidence: %s\n' "$log"; fi
  done
done
printf '\nPASS=%s FAIL=%s SKIP=%s\nLogs: %s/parity-logs\n' "$passed" "$failed" "$skipped" "$FILM_SUITE_PARITY_DIR"
[ "$failed" -eq 0 ]
