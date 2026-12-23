// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('./paths');
const { writeAtomic } = require('./files');
const { LINUX } = require('./platform');

const CONSOLE_FILE = 'app.casement.Console.desktop';

const MENU = {
  Chat: 'Network;InstantMessaging;',
  Email: 'Network;Email;',
  Work: 'Office;',
  Media: 'AudioVideo;',
  Development: 'Development;',
  Games: 'Game;',
  Other: 'Network;',
};

// Escaping rules from the Desktop Entry Specification.
const text = (s) => String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');
const arg = (s) => text(`"${String(s).replace(/(["`$\\])/g, '\\$1').replace(/%/g, '%%')}"`);
const command = (...args) => args.map(arg).join(' ');

function entry(fields, actions = {}) {
  const lines = ['[Desktop Entry]', 'Type=Application', ...Object.entries(fields).map(([k, v]) => `${k}=${v}`)];
  if (Object.keys(actions).length) lines.push(`Actions=${Object.keys(actions).join(';')};`);
  for (const [id, fieldsOfAction] of Object.entries(actions)) {
    lines.push('', `[Desktop Action ${id}]`, ...Object.entries(fieldsOfAction).map(([k, v]) => `${k}=${v}`));
  }
  return lines.join('\n') + '\n';
}

function appEntry(app) {
  return entry({
    Name: text(app.name),
    Comment: text(`${new URL(app.url).hostname} as a desktop app`),
    Exec: command(paths.launcher, 'run', app.id),
    Icon: text(path.join(paths.apps, app.id, 'icon.png')),
    Terminal: 'false',
    Categories: MENU[app.settings.category] || MENU.Other,
    StartupWMClass: text(app.desktopFile.replace(/\.desktop$/, '')),
    StartupNotify: 'true',
    'X-Casement-App': app.id,
  }, {
    manage: { Name: 'Manage in Casement', Exec: command(paths.launcher, 'show', app.id) },
  });
}

let refresh;
function refreshMenu() {
  clearTimeout(refresh);
  refresh = setTimeout(() => {
    execFile('update-desktop-database', [paths.desktopEntries], () => {});
  }, 200);
}

const isOwn = (content) => content.includes('X-Casement-App=');

// If another program's launcher has this name, it is kept and given back on removal.
function write(app) {
  const file = path.join(paths.desktopEntries, app.desktopFile);
  if (fs.existsSync(file) && !isOwn(fs.readFileSync(file, 'utf8'))) {
    fs.mkdirSync(paths.replacedLaunchers, { recursive: true });
    fs.copyFileSync(file, path.join(paths.replacedLaunchers, app.desktopFile));
  }
  writeAtomic(file, appEntry(app), 0o644);
  const autostart = path.join(paths.autostart, app.desktopFile);
  if (app.settings.autostart) writeAtomic(autostart, appEntry(app), 0o644);
  else removeOwn(autostart);
  refreshMenu();
}

// Deletes a launcher only if Casement wrote it.
function removeOwn(file) {
  let content = '';
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  if (isOwn(content)) fs.rmSync(file);
}

function remove(app) {
  const file = path.join(paths.desktopEntries, app.desktopFile);
  removeOwn(file);
  removeOwn(path.join(paths.autostart, app.desktopFile));
  const old = path.join(paths.replacedLaunchers, app.desktopFile);
  if (fs.existsSync(old)) {
    if (!fs.existsSync(file)) fs.copyFileSync(old, file);
    fs.rmSync(old);
  }
  refreshMenu();
}

function writeConsole() {
  writeAtomic(path.join(paths.desktopEntries, CONSOLE_FILE), entry({
    Name: 'Casement',
    Comment: 'Create and manage website apps',
    Exec: command(paths.launcher),
    Icon: text(path.join(paths.root, 'app/assets/casement.svg')),
    Terminal: 'false',
    Categories: 'Network;',
    Keywords: 'web;apps;nativefier;website;passwords;',
    StartupWMClass: CONSOLE_FILE.replace(/\.desktop$/, ''),
    'X-Casement-App': 'console',
  }), 0o644);
  refreshMenu();
}

const removeConsole = () => removeOwn(path.join(paths.desktopEntries, CONSOLE_FILE));

const launcherOf = (app) => path.join(paths.desktopEntries, app.desktopFile);

if (LINUX) module.exports = { CONSOLE_FILE, appEntry, write, remove, writeConsole, removeConsole, refreshMenu, launcherOf };
else {
  const shortcuts = require('./shortcuts');
  module.exports = {
    CONSOLE_FILE,
    appEntry,
    write: shortcuts.write,
    remove: shortcuts.remove,
    writeConsole: shortcuts.writeConsole,
    removeConsole: shortcuts.removeConsole,
    refreshMenu() {},
    launcherOf: shortcuts.placeOf,
  };
}
