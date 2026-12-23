// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { root, sleep, until, start, startConsole, startSite, stopAll } = require('./driver');

// Needs a real nativefier build: LEGACY_BUILD=/path/to/Name-linux-x64
const { LEGACY_BUILD } = process.env;
let site;
before(async () => { site = await startSite(); });
after(() => {
  stopAll();
  site.close();
});

const storeData = `(async () => {
  localStorage.token = 'from the old app';
  await new Promise((resolve, reject) => {
    const open = indexedDB.open('chat', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('messages');
    open.onsuccess = () => {
      const work = open.result.transaction('messages', 'readwrite');
      work.objectStore('messages').put(new Uint8Array(100000).fill(7), 'keys');
      work.oncomplete = resolve;
    };
    open.onerror = reject;
  });
  await fetch('/signin');
  return true;
})()`;
const readData = `(async () => ({
  token: localStorage.token,
  keys: await new Promise((resolve) => {
    const open = indexedDB.open('chat', 1);
    open.onsuccess = () => {
      const get = open.result.transaction('messages').objectStore('messages').get('keys');
      get.onsuccess = () => resolve(get.result?.length);
    };
  }),
}))()`;

test('a login made in a real nativefier app still works after importing it', { skip: !LEGACY_BUILD }, async () => {
  const dir = path.join(os.homedir(), 'Applications/nativefier/Old-linux-x64');
  fs.cpSync(LEGACY_BUILD, dir, { recursive: true });
  const file = path.join(dir, 'resources/app/nativefier.json');
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...config, name: 'Old', targetUrl: `${site.url}/`, disableOldBuildWarning: true }));
  const program = path.join(dir, config.name);
  const launcher = path.join(os.homedir(), '.local/share/applications/old.desktop');
  fs.writeFileSync(launcher, `[Desktop Entry]\nType=Application\nName=Old\nExec=${program}\n`);

  const old = start(program, []);
  const oldPage = await old.page({ match: (url) => url.startsWith(site.url) });
  await oldPage.eval(storeData);
  await sleep(500);

  const program_ = startConsole();
  const page = await program_.page();
  await until('the old app', async () => /Old\nRunning, using \d+ MB/.test(await page.eval('document.body.innerText')));
  await page.screenshot('console-legacy', 'dark');
  const importOld = `casement.call('importLegacy', ${JSON.stringify(dir)}, { copyLogins: true, takeLauncher: true })`;
  await assert.rejects(page.eval(importOld), /Quit Old first/);
  await old.quit();
  assert.equal(await page.eval(importOld), 'old');

  site.seen.cookies.length = 0;
  await page.eval("casement.call('open', 'old')");
  const newPage = await program_.page({ match: (url) => url.startsWith(site.url) });
  assert.deepEqual(await newPage.eval(readData), { token: 'from the old app', keys: 100000 });
  assert.match(site.seen.cookies[0], /pref=1/);
  assert.match(fs.readFileSync(launcher, 'utf8'), /X-Casement-App=old/);
  assert.equal(fs.existsSync(path.join(root, 'replaced-launchers/old.desktop')), true);
  assert.equal(fs.existsSync(path.join(root, 'apps/old/imported-cookies.json')), false);
  await program_.quit();
});
