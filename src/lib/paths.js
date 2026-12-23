// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const os = require('node:os');
const path = require('node:path');

const home = os.homedir();
const dataHome = process.env.XDG_DATA_HOME || path.join(home, '.local/share');
const configHome = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
const root = process.env.CASEMENT_HOME || path.join(dataHome, 'casement');

module.exports = {
  home,
  configHome,
  root,
  code: path.join(__dirname, '../..'),
  apps: path.join(root, 'apps'),
  runtimes: path.join(root, 'runtimes'),
  current: path.join(root, 'current'),
  downloads: path.join(root, 'downloads'),
  launcher: path.join(root, 'bin/casement'),
  replacedLaunchers: path.join(root, 'replaced-launchers'),
  config: path.join(root, 'config.json'),
  runtimeState: path.join(root, 'runtime.json'),
  updateLock: path.join(root, 'update.lock'),
  vault: path.join(root, 'vault.json'),
  hostProfile: path.join(root, 'engine-profile'),
  hostState: path.join(root, 'running.json'),
  desktopEntries: path.join(dataHome, 'applications'),
  autostart: path.join(configHome, 'autostart'),
  userBin: path.join(home, '.local/bin'),
};
