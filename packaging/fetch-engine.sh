#!/usr/bin/env bash
# Copyright (C) 2026 Dhia Ben Hamouda
# SPDX-License-Identifier: AGPL-3.0-only
# Downloads one Electron build and checks it against the checksum list in the npm package.
# Usage: fetch-engine.sh <version> <linux|win32|darwin> <x64|arm64> <zip>
set -euo pipefail
version=$1 file=electron-v$1-$2-$3.zip zip=$4
want=$(curl -fsS "https://registry.npmjs.org/electron/-/electron-$version.tgz" | tar -xzO package/checksums.json | grep "\"$file\"" | grep -oE '[0-9a-f]{64}')
[ -n "$want" ]
sum() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
if [ -f "$zip" ] && [ "$(sum "$zip")" = "$want" ]; then exit 0; fi
progress=--silent
[ ! -t 2 ] || progress=--progress-bar
curl -fL --show-error "$progress" -o "$zip" "https://github.com/electron/electron/releases/download/v$version/$file"
[ "$(sum "$zip")" = "$want" ] || { rm -f "$zip"; echo "The download failed verification." >&2; exit 1; }
