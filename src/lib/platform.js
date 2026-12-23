// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// What differs between Linux, Windows and macOS about the engine's files.
const path = require('node:path');

const WINDOWS = process.platform === 'win32';
const MAC = process.platform === 'darwin';
const LINUX = !WINDOWS && !MAC;

// The program inside an engine folder.
const PROGRAM = WINDOWS ? 'electron.exe' : MAC ? 'Electron.app/Contents/MacOS/Electron' : 'electron';
const engineIn = (dir) => path.join(dir, PROGRAM);

module.exports = { WINDOWS, MAC, LINUX, engineIn };
