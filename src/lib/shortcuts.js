// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// Start menu shortcuts on Windows and small launcher apps on macOS. The Linux
// counterpart is desktop.js.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('./paths');
const { WINDOWS, engineIn } = require('./platform');
const { writeAtomic } = require('./files');

const CONSOLE = { id: null, name: 'Casement', settings: {} };
const identity = (id) => (id ? `app.casement.${id}` : 'app.casement.Console');
const iconOf = (app, type) => (app.id ? path.join(paths.apps, app.id, `icon.${type}`) : path.join(paths.code, `assets/casement.${type}`));
// Characters that file names cannot contain on one of the two systems.
const fileName = (name) => name.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/[. ]+$/, '').trim() || 'App';

// Both formats can simply wrap a 256 px PNG.
function wrapIcon(png, type) {
  if (type === 'ico') {
    const header = Buffer.from([0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 32, 0, 0, 0, 0, 0, 22, 0, 0, 0]);
    header.writeUInt32LE(png.length, 14);
    return Buffer.concat([header, png]);
  }
  const header = Buffer.from('icns\0\0\0\0ic08\0\0\0\0', 'latin1');
  header.writeUInt32BE(png.length + 16, 4);
  header.writeUInt32BE(png.length + 8, 12);
  return Buffer.concat([header, png]);
}

function writeIcon(app, type) {
  const file = iconOf(app, type);
  if (app.id && fs.existsSync(iconOf(app, 'png'))) fs.writeFileSync(file, wrapIcon(fs.readFileSync(iconOf(app, 'png')), type));
  return fs.existsSync(file) ? file : null;
}

// ---- Windows ----

const startup = path.join(paths.menu, 'Startup');
const casementMenu = path.join(paths.menu, 'Casement apps');

function writeShortcut(file, app) {
  const { shell } = require('electron');
  const icon = writeIcon(app, 'ico');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const written = shell.writeShortcutLink(file, 'create', {
    target: engineIn(paths.current),
    args: `"${paths.code}"${app.id ? ` --casement-run=${app.id}` : ''}`,
    cwd: paths.root,
    description: app.id ? `${app.name} as a desktop app` : 'Create and manage website apps',
    appUserModelId: identity(app.id),
    ...(icon && { icon, iconIndex: 0 }),
  });
  if (!written) throw new Error(`Windows did not accept the shortcut ${file}.`);
}

// ---- macOS ----

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const plist = (fields) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
${Object.entries(fields).map(([k, v]) => `<key>${k}</key>${v === true ? '<true/>' : Array.isArray(v) ? `<array>${v.map((i) => `<string>${xml(i)}</string>`).join('')}</array>` : `<string>${xml(v)}</string>`}`).join('\n')}
</dict></plist>
`;

const quote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const openEngine = (app) => `exec /usr/bin/open -n "$(cd ${quote(paths.current)} && pwd -P)/Electron.app" --args ${quote(paths.code)}${app.id ? ` --casement-run=${app.id}` : ''}`;

function writeBundle(dir, app) {
  const contents = path.join(dir, 'Contents');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(contents, 'Resources'), { recursive: true });
  const icon = writeIcon(app, 'icns');
  if (icon) fs.copyFileSync(icon, path.join(contents, 'Resources/icon.icns'));
  writeAtomic(path.join(contents, 'Info.plist'), plist({
    CFBundleName: app.name,
    CFBundleDisplayName: app.name,
    CFBundleIdentifier: `${identity(app.id)}.launcher`,
    CFBundleExecutable: 'launch',
    CFBundleIconFile: 'icon',
    CFBundlePackageType: 'APPL',
    CFBundleShortVersionString: require('../../package.json').version,
    LSUIElement: true, // the engine shows its own Dock icon
    LSArchitecturePriority: [process.arch === 'arm64' ? 'arm64' : 'x86_64'],
    CasementApp: app.id || 'console',
  }), 0o644);
  writeAtomic(path.join(contents, 'MacOS/launch'), `#!/bin/sh\n${openEngine(app)}\n`, 0o755);
}

const agent = (app) => path.join(paths.home, 'Library/LaunchAgents', `${identity(app.id)}.plist`);

// ---- Both ----

const extension = WINDOWS ? '.lnk' : '.app';
const placeOf = (app) => (app.id
  ? path.join(WINDOWS ? casementMenu : paths.menu, `${fileName(app.name)}${extension}`)
  : path.join(WINDOWS ? paths.menu : path.dirname(paths.menu), `Casement${extension}`));

// Where the launcher was put last time, so a renamed app does not leave its old one behind.
const noteOf = (app) => path.join(paths.apps, app.id, 'launcher.txt');
function forget(app) {
  let old;
  try {
    old = fs.readFileSync(noteOf(app), 'utf8');
  } catch {
    return;
  }
  fs.rmSync(old, { recursive: true, force: true });
  fs.rmSync(noteOf(app), { force: true });
}

function write(app) {
  if (app.id) forget(app);
  let place = placeOf(app);
  if (app.id && fs.existsSync(place)) place = place.replace(/(\.\w+)$/, ` (${app.id})$1`);
  if (WINDOWS) writeShortcut(place, app);
  else writeBundle(place, app);
  if (!app.id) return;
  writeAtomic(noteOf(app), place);
  setAutostart(app, app.settings.autostart);
}

function setAutostart(app, on) {
  const file = WINDOWS ? path.join(startup, `Casement ${app.id}.lnk`) : agent(app);
  if (!on) fs.rmSync(file, { force: true });
  else if (WINDOWS) writeShortcut(file, app);
  else writeAtomic(file, plist({ Label: identity(app.id), ProgramArguments: ['/bin/sh', '-c', openEngine(app)], RunAtLoad: true }), 0o644);
}

function remove(app) {
  setAutostart(app, false);
  forget(app);
}

// Gives the engine Casement's name and icon in the Dock and menu bar. Changing the
// bundle breaks its signature, so it is signed again for this computer only.
function brandEngine(dir) {
  const bundle = path.join(dir, 'Electron.app');
  const info = path.join(bundle, 'Contents/Info.plist');
  for (const [key, value] of Object.entries({ CFBundleName: 'Casement', CFBundleDisplayName: 'Casement', CFBundleIdentifier: 'app.casement.Casement' })) {
    execFileSync('/usr/bin/plutil', ['-replace', key, '-string', value, info]);
  }
  fs.copyFileSync(path.join(paths.code, 'assets/casement.icns'), path.join(bundle, 'Contents/Resources/electron.icns'));
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'pipe' });
}

module.exports = {
  identity, wrapIcon, placeOf, write, remove, brandEngine, writeConsole: () => write(CONSOLE), removeConsole: () => fs.rmSync(placeOf(CONSOLE), { recursive: true, force: true }),
};
