#!/usr/bin/env bash
# Copyright (C) 2026 Dhia Ben Hamouda
# SPDX-License-Identifier: AGPL-3.0-only
# Runs one end-to-end test file against a real engine, on a virtual display, with a
# throwaway home folder and its own keyring. The real desktop is never touched.
# Usage: test/e2e/run.sh <console|app|legacy> [test name pattern]
# The engine comes from the installed Casement, or from the folder in $ENGINE_FROM.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
engine_from=${ENGINE_FROM:-${XDG_DATA_HOME:-$HOME/.local/share}/casement}
home=$(mktemp -d "${E2E_TMP:-${TMPDIR:-/tmp}}/casement-e2e-$1-XXXX")
root=$home/.local/share/casement
out=${E2E_OUT:-$home/out}
cleanup() {
  pkill -KILL -f "$home/" || true
  sleep 0.2
  [ -z "${VERBOSE:-}" ] || cat "$home/log"
  rm -rf "$home"
}
trap cleanup EXIT
mkdir -p "$root" "$home/stubs" "$out"
mkdir -m 700 "$home/run"
cp -al "$engine_from/runtimes" "$root/" 2>/dev/null || cp -a "$engine_from/runtimes" "$root/"
cp -a "$engine_from/current" "$root/"
# Links that leave an app are recorded instead of opening a browser.
printf '#!/bin/sh\necho "$1" >> "%s/opened"\n' "$home" > "$home/stubs/xdg-open"
chmod +x "$home/stubs/xdg-open"
node=$(dirname "$(command -v node)")

env -i HOME="$home" PATH="$home/stubs:$node:/usr/bin:/bin" LANG=C.UTF-8 XDG_RUNTIME_DIR="$home/run" \
  XDG_CURRENT_DESKTOP=GNOME E2E_OUT="$out" LEGACY_BUILD="${LEGACY_BUILD:-}" VERBOSE="${VERBOSE:-}" \
  xvfb-run -a -s '-screen 0 1400x900x24' bash -c 'exec dbus-run-session -- bash -c "$@" 2>"$HOME/log"' _ '
    set -e
    printf test | gnome-keyring-daemon --unlock --components=secrets >/dev/null
    "$1/../../install.sh" >/dev/null
    exec timeout 50 node --test-reporter=tap --test-name-pattern="$3" "$1/$2.e2e.js"' _ "$here" "$1" "${2:-.}"
