#!/usr/bin/env bash
# Copyright (C) 2026 Dhia Ben Hamouda
# SPDX-License-Identifier: AGPL-3.0-only
# Installs or upgrades Casement for the current user. No root needed.
set -euo pipefail

source_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
root=${CASEMENT_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/casement}
registry=https://registry.npmjs.org
mirror=https://github.com/electron/electron/releases/download

for tool in curl tar unzip sha256sum; do
  command -v "$tool" >/dev/null || { echo "Please install $tool first." >&2; exit 1; }
done
case $(uname -m) in
  x86_64) arch=x64 ;;
  aarch64) arch=arm64 ;;
  *) echo "Electron has no Linux build for $(uname -m)." >&2; exit 1 ;;
esac

mkdir -p "$root/bin" "$root/runtimes" "$root/downloads"
chmod 700 "$root"

if [ ! -x "$root/current/electron" ]; then
  version=$(curl -fsS "$registry/-/package/electron/dist-tags" | grep -o '"latest":"[0-9.]*"' | grep -o '[0-9][0-9.]*')
  file=electron-v$version-linux-$arch.zip
  echo "Downloading the browser engine (Electron $version)"
  want=$(curl -fsS "$registry/electron/-/electron-$version.tgz" | tar -xzO package/checksums.json | grep "\"$file\"" | grep -oE '[0-9a-f]{64}')
  [ -n "$want" ]
  zip=$root/downloads/$file
  if ! echo "$want  $zip" | sha256sum -c --status 2>/dev/null; then
    curl -fL --progress-bar -o "$zip" "$mirror/v$version/$file"
    echo "$want  $zip" | sha256sum -c --status || { rm -f "$zip"; echo "The download failed verification." >&2; exit 1; }
  fi
  rm -rf "$root/runtimes/$version"
  unzip -q "$zip" -d "$root/runtimes/$version"
  ELECTRON_RUN_AS_NODE=1 "$root/runtimes/$version/electron" -e '
    const { chrome, node } = process.versions;
    require("fs").writeFileSync(process.argv[1], JSON.stringify({ chrome, node, installedAt: Date.now() }));
  ' "$root/runtimes/$version/casement-runtime.json"
  ln -sfn "runtimes/$version" "$root/current"
  rm -f "$zip"
fi

rm -rf "$root/app.new"
mkdir "$root/app.new"
cp -r "$source_dir"/{package.json,LICENSE,ADDITIONAL-TERMS.md,NOTICE,src,assets,data} "$root/app.new/"
rm -rf "$root/app"
mv "$root/app.new" "$root/app"
install -m 755 "$source_dir/bin/casement" "$root/bin/casement"

CASEMENT_HOME=$root "$root/bin/casement" setup
echo "Casement is installed. Open it from your applications menu or run: casement"
