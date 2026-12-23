#!/bin/sh
# Casement installer. Installs for the current user only and needs no root.
# Copyright (C) 2026 Dhia Ben Hamouda, AGPL-3.0-only: https://github.com/Dhia-dbh/casement
set -e
work=$(mktemp -d "${TMPDIR:-/tmp}/casement-install.XXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' INT TERM
echo "Unpacking Casement"
start=$(awk '/^__PAYLOAD__$/ { print NR + 1; exit }' "$0")
tail -n +"$start" "$0" | tar -xz -C "$work"
bash "$work/install.sh"
exit
__PAYLOAD__
