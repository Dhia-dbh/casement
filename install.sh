#!/usr/bin/env bash
# Copyright (C) 2026 Dhia Ben Hamouda
# SPDX-License-Identifier: AGPL-3.0-only
# Installs or upgrades Casement for the current user. No root needed.
set -euo pipefail

source_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
root=${CASEMENT_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/casement}
registry=https://registry.npmjs.org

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

describe_engine() {
  ELECTRON_RUN_AS_NODE=1 "$1/electron" -e '
    const { chrome, node } = process.versions;
    require("fs").writeFileSync(process.argv[1], JSON.stringify({ chrome, node, installedAt: Date.now() }));
  ' "$1/casement-runtime.json"
}

if [ -d "$source_dir/engine" ]; then
  # The downloadable installer brings its engine along. A newer one already here stays.
  version=$(cat "$source_dir/engine/version")
  version=${version#v}
  current=$(basename "$(readlink "$root/current" || echo 0)")
  if [ "$(printf '%s\n' "$version" "$current" | sort -V | tail -1)" != "$current" ]; then
    rm -rf "$root/runtimes/$version"
    cp -a "$source_dir/engine" "$root/runtimes/$version"
    describe_engine "$root/runtimes/$version"
    ln -sfn "runtimes/$version" "$root/current"
  fi
elif [ ! -x "$root/current/electron" ]; then
  version=$(curl -fsS "$registry/-/package/electron/dist-tags" | grep -o '"latest":"[0-9.]*"' | grep -o '[0-9][0-9.]*')
  zip=$root/downloads/electron-v$version-linux-$arch.zip
  echo "Downloading the browser engine (Electron $version)"
  "$source_dir/packaging/fetch-engine.sh" "$version" linux "$arch" "$zip"
  rm -rf "$root/runtimes/$version"
  unzip -q "$zip" -d "$root/runtimes/$version"
  describe_engine "$root/runtimes/$version"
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

if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" = 1 ] && [ ! -e /etc/apparmor.d/casement ]; then
  cat <<TEXT

One more step on this system: Ubuntu blocks the sandbox that keeps websites away from
your files. Casement will not start until you allow it once, with your password:

  sudo cp "$root/app/data/casement.apparmor" /etc/apparmor.d/casement
  sudo apparmor_parser -r /etc/apparmor.d/casement
TEXT
fi
