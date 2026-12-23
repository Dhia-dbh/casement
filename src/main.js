// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { app, BrowserWindow } = require('electron');
const { WINDOWS, LINUX } = require('./lib/platform');

const option = (name) => process.argv.find((a) => a.startsWith(`--casement-${name}=`))?.split(/=(.*)/s)[1];

// Use the desktop's keyring even on desktops Chromium does not recognise,
// so saved passwords can be encrypted there too.
if (LINUX && !/KDE/i.test(process.env.XDG_CURRENT_DESKTOP || '') && !app.commandLine.hasSwitch('password-store')) {
  app.commandLine.appendSwitch('password-store', 'gnome-libsecret');
}
// The keyring files Casement's encryption key under this name.
app.setName('Casement');

if (option('selftest')) selfTest(option('selftest'));
else if (process.argv.includes('--casement-setup')) setup('install');
else if (process.argv.includes('--casement-uninstall')) setup('uninstall');
else if (!movedToRealFolder()) require('./host').start({ run: option('run'), show: option('show'), add: option('add'), restore: option('restore') });

function setup(step) {
  app.whenReady().then(() => {
    require('./setup')[step]();
    app.exit(0);
  }).catch((error) => {
    console.error(error.message);
    app.exit(1);
  });
}

// Windows shortcuts go through the `current` link, which an update moves to a new
// engine. Running from the engine's own folder keeps this process on one version.
function movedToRealFolder() {
  if (!WINDOWS) return false;
  const fs = require('node:fs');
  const real = fs.realpathSync(process.execPath);
  if (real.toLowerCase() === process.execPath.toLowerCase()) return false;
  require('node:child_process').spawn(real, process.argv.slice(1), { detached: true, stdio: 'ignore' }).unref();
  app.exit(0);
  return true;
}

// Checks that a new engine can open a window with our preload script and run a page.
// The caller deletes the profile folder: Windows would not let this process do it.
function selfTest(profile) {
  const path = require('node:path');
  const finish = (code) => app.exit(code);
  app.setPath('userData', profile);
  app.whenReady().then(async () => {
    const window = new BrowserWindow({
      show: false,
      webPreferences: { preload: path.join(__dirname, 'wrapper/preload.js'), sandbox: true, contextIsolation: true },
    });
    let failed = false;
    window.webContents.on('preload-error', () => { failed = true; });
    await window.loadFile(path.join(__dirname, 'wrapper/offline.html'));
    const title = await window.webContents.executeJavaScript('document.title');
    finish(title && !failed ? 0 : 1);
  }).catch(() => finish(1));
}
