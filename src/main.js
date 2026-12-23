// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { app, BrowserWindow } = require('electron');

const option = (name) => process.argv.find((a) => a.startsWith(`--casement-${name}=`))?.split(/=(.*)/s)[1];

// Use the desktop's keyring even on desktops Chromium does not recognise,
// so saved passwords can be encrypted there too.
if (!/KDE/i.test(process.env.XDG_CURRENT_DESKTOP || '') && !app.commandLine.hasSwitch('password-store')) {
  app.commandLine.appendSwitch('password-store', 'gnome-libsecret');
}
// The keyring files Casement's encryption key under this name.
app.setName('Casement');

if (process.argv.includes('--casement-selftest')) selfTest();
else require('./host').start({ run: option('run'), show: option('show'), add: option('add'), restore: option('restore') });

// Checks that a new engine can open a window with our preload script and run a page.
function selfTest() {
  const os = require('node:os');
  const fs = require('node:fs');
  const path = require('node:path');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'casement-selftest-'));
  const finish = (code) => {
    fs.rmSync(profile, { recursive: true, force: true });
    app.exit(code);
  };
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
