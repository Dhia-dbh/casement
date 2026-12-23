// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// Last step of the Windows and macOS installers, and first step of uninstalling.
// Runs inside the engine that was just copied into place. (On Linux: cli.js.)
const path = require('node:path');
const paths = require('./lib/paths');
const store = require('./lib/store');
const desktop = require('./lib/desktop');
const runtime = require('./lib/runtime');
const processes = require('./lib/processes');
const { writeJson } = require('./lib/files');

function install() {
  const { electron, chrome, node } = process.versions;
  const current = runtime.currentVersion();
  const known = runtime.installed().some((r) => r.version === current);
  writeJson(path.join(paths.runtimes, electron, 'casement-runtime.json'), { chrome, node, installedAt: Date.now() });
  if (!known || runtime.compare(electron, current) > 0) runtime.activate(electron);
  desktop.writeConsole();
  for (const app of store.list()) desktop.write(app);
}

function uninstall() {
  if (processes.host(paths.root, paths.hostState)) throw new Error('Quit Casement and all its apps first.');
  for (const app of store.list()) desktop.remove(app);
  desktop.removeConsole();
}

module.exports = { install, uninstall };
