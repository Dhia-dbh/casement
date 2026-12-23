#!/usr/bin/env bash
# Copyright (C) 2026 Dhia Ben Hamouda
# SPDX-License-Identifier: AGPL-3.0-only
# Builds one installer into dist/. Windows needs makensis, macOS must be built on a Mac.
# Usage: build.sh <linux|windows|mac> <x64|arm64> [electron version]
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
system=$1 arch=$2
case $system in linux) platform=linux ;; windows) platform=win32 ;; mac) platform=darwin ;; *) exit 2 ;; esac
engine=${3:-$(curl -fsS https://registry.npmjs.org/-/package/electron/dist-tags | grep -o '"latest":"[0-9.]*"' | grep -o '[0-9][0-9.]*')}
version=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' package.json)
name=Casement-$version-$system-$arch
build=${BUILD_DIR:-$PWD/build}
dist=$build/dist
work=$build/$name
rm -rf "$work"
mkdir -p "$work/engine" "$work/app" "$dist"
echo "Building $name with Electron $engine"
bash packaging/fetch-engine.sh "$engine" "$platform" "$arch" "$build/electron-$engine-$platform-$arch.zip"
if [ "$system" = mac ]; then ditto -x -k "$build/electron-$engine-$platform-$arch.zip" "$work/engine"
else unzip -q "$build/electron-$engine-$platform-$arch.zip" -d "$work/engine"; fi
cp -R package.json LICENSE ADDITIONAL-TERMS.md NOTICE src assets data "$work/app/"

case $system in
  linux)
    printf '%s' "$engine" > "$work/engine/version"
    mkdir "$work/app/packaging"
    cp packaging/fetch-engine.sh "$work/app/packaging/"
    cp -R install.sh bin "$work/app/"
    mv "$work/engine" "$work/app/engine"
    tar -czf "$work/payload.tar.gz" --owner=0 --group=0 -C "$work/app" .
    cat packaging/linux-header.sh "$work/payload.tar.gz" > "$dist/$name.run"
    chmod +x "$dist/$name.run"
    ;;
  windows)
    makensis -V2 "-DVERSION=$version" "-DENGINE=$engine" "-DPAYLOAD=$work" "-DOUTPUT=$dist/$name.exe" "-DICON=$PWD/assets/casement.ico" packaging/windows.nsi
    ;;
  mac)
    node -e "require('./src/lib/shortcuts').brandEngine(process.argv[1])" "$work/engine"
    bundle="$work/disk/Install Casement.app/Contents"
    mkdir -p "$bundle/MacOS" "$bundle/Resources"
    mv "$work/engine" "$work/app" "$bundle/Resources/"
    cp assets/casement.icns "$bundle/Resources/"
    cp LICENSE "$work/disk/LICENSE.txt"
    sed "s/@VERSION@/$version/; s/@ARCH@/$([ "$arch" = x64 ] && echo x86_64 || echo arm64)/" packaging/mac-info.plist > "$bundle/Info.plist"
    sed "s/@ENGINE@/$engine/" packaging/mac-install.sh > "$bundle/MacOS/install"
    chmod +x "$bundle/MacOS/install"
    codesign --force --sign - "$work/disk/Install Casement.app"
    hdiutil create -quiet -volname Casement -srcfolder "$work/disk" -format ULMO -ov "$dist/$name.dmg"
    ;;
esac
ls -lh "$dist"
