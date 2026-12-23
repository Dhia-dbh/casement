#!/bin/bash
# Copyright (C) 2026 Dhia Ben Hamouda
# SPDX-License-Identifier: AGPL-3.0-only
# Copies Casement into the user's Library, without administrator rights, and opens it.
set -euo pipefail
resources=$(cd "$(dirname "$0")/../Resources" && pwd)
root="$HOME/Library/Application Support/casement"
engine="$root/runtimes/@ENGINE@"
failed() {
  [ -n "${CASEMENT_UNATTENDED:-}" ] || osascript -e 'display alert "Casement could not be installed" message "Quit Casement if it is open, then try again."'
  exit 1
}
trap failed ERR
mkdir -p "$root/runtimes"
chmod 700 "$root"
[ -d "$engine" ] || ditto --noqtn "$resources/engine" "$engine"
rm -rf "$root/app"
ditto --noqtn "$resources/app" "$root/app"
"$engine/Electron.app/Contents/MacOS/Electron" "$root/app" --casement-setup
[ -n "${CASEMENT_UNATTENDED:-}" ] || open "$HOME/Applications/Casement.app"
