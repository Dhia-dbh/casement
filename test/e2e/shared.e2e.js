// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { root, sleep, until, startConsole, startApp, startSite, stopAll } = require('./driver');

let one;
let two;
const windows = () => execFileSync('xwininfo', ['-root', '-tree'], { encoding: 'utf8' });
const at = (site) => ({ match: (url) => url.startsWith(site.url) });
const memory = (pid) => {
  try {
    return Number(fs.readFileSync(`/proc/${pid}/status`, 'utf8').match(/^RssAnon:\s+(\d+)/m)?.[1] || 0);
  } catch {
    return 0;
  }
};
const state = () => JSON.parse(fs.readFileSync(path.join(root, 'running.json'), 'utf8'));

before(async () => {
  [one, two] = await Promise.all([startSite(), startSite()]);
  const program = startConsole();
  const page = await program.page();
  await until('the console', () => page.eval('typeof casement === "object"'));
  await page.eval(`casement.call('create', { name: 'One', url: '${one.url}/' })`);
  await page.eval(`casement.call('create', { name: 'Two', url: '${two.url}/' })`);
  await program.quit();
});
after(() => {
  stopAll();
  one.close();
  two.close();
});

test('two apps share one engine but not their logins or dock icons', async () => {
  const program = startApp('one');
  const first = await program.page(at(one));
  const handover = startApp('two');
  const second = await program.page(at(two));
  await until('the second launch to hand over', () => handover.child.exitCode === 0);
  // Same address, so only the separate profiles keep these cookies apart.
  await first.eval(`document.cookie = 'who=one; max-age=999'`);
  assert.equal(await second.eval('document.cookie'), '');
  assert.match(windows(), /"app\.casement\.one"/);
  assert.match(windows(), /"app\.casement\.two"/);
  assert.deepEqual(state().apps, ['one', 'two']);

  // A pop-up belongs to the app that opened it.
  await second.clickOn('document.getElementById("pop")');
  await until('the pop-up', () => windows().match(/"app\.casement\.two" /g).length === 2);

  const main = await program.main();
  await until('the pop-up to load', () => main.eval(`electron.BrowserWindow.getAllWindows().some((w) => w.webContents.getURL() === '${two.url}/login')`));
  await main.eval(`electron.BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === '${two.url}/').close(); 0`);
  await until('one app to close alone', () => state().apps.join() === 'one');
  assert.equal(await first.eval('document.cookie'), 'who=one');
  await program.quit();
  assert.equal(fs.existsSync(path.join(root, 'running.json')), false);
});

test('notifications carry the name of the app that sent them', async () => {
  const service = spawn('/usr/bin/python3', [path.join(__dirname, 'notifications.py')]);
  let seen = '';
  service.stdout.on('data', (data) => { seen += data; });
  await until('the notification service', () => seen.includes('ready'));
  const program = startApp('one');
  const pages = [['one', await program.page(at(one))]];
  startApp('two');
  pages.push(['two', await program.page(at(two))]);
  for (const [id, page] of pages) {
    await page.eval(`new Notification('from ${id}'); 0`);
    await until(`the notification of ${id}`, () => seen.includes(`from ${id}\t`));
    assert.match(seen, new RegExp(`^from ${id}\\tapp\\.casement\\.${id}$`, 'm'));
  }
  service.kill();
  await program.quit();
});

test('an app set to sleep gives its memory back and wakes up where it was', async () => {
  process.env.CASEMENT_SLEEP_AFTER = '300';
  const program = startApp('two');
  delete process.env.CASEMENT_SLEEP_AFTER;
  const page = await program.page(at(two));
  await page.eval("location.href = '/login'").catch(() => {});
  await program.page({ match: (url) => url.endsWith('/login') });
  const main = await program.main();
  const window = 'const w = electron.BrowserWindow.getAllWindows()[0];';
  const pid = await main.eval(`${window} w.webContents.getOSProcessId()`);
  // Half-typed text would be lost, so the app must stay awake until it is gone.
  const form = await program.page({ match: (url) => url.endsWith('/login') });
  await form.eval("document.querySelector('input').value = 'half a message'; 0");
  await main.eval(`${window} w.hide(); 0`);
  await sleep(1500);
  assert.equal(await main.eval(`${window} w.webContents.isCrashed()`), false, 'unsaved text keeps it awake');
  await form.eval("document.querySelector('input').value = ''; 0");
  await main.eval(`${window} w.show(); 0`);
  await main.eval(`${window} w.hide(); 0`);
  await until('the page process to end', () => main.eval(`${window} w.webContents.isCrashed()`));
  assert.equal(memory(pid), 0);
  await sleep(300);
  assert.equal(await main.eval(`${window} w.webContents.isCrashed()`), true, 'it stays asleep');
  await main.eval(`${window} w.show(); 0`);
  await until('the page to be back', () => main.eval(`${window} !w.webContents.isCrashed() && w.webContents.getURL().endsWith('/login') && !w.webContents.isLoading()`));
  await program.quit();
});

test('an app fully covered by another window sleeps, and wakes when used again', async () => {
  process.env.CASEMENT_SLEEP_AFTER = '300';
  const program = startApp('two');
  await program.page(at(two));
  startApp('one');
  await program.page(at(one));
  delete process.env.CASEMENT_SLEEP_AFTER;
  const main = await program.main();
  const find = (site) => `electron.BrowserWindow.getAllWindows().find((w) => w.webContents.session.getStoragePath().includes('/apps/${site}/'))`;
  await main.eval(`${find('two')}.setBounds({ x: 200, y: 200, width: 400, height: 300 }); const top = ${find('one')};
    top.setBounds({ x: 0, y: 0, width: 1200, height: 800 }); top.moveTop(); top.focus(); 0`);
  await until('the covered app to sleep', () => main.eval(`${find('two')}.webContents.isCrashed()`), 8000);
  assert.equal(await main.eval(`${find('one')}.webContents.isCrashed()`), false, 'the visible app stays awake');
  await main.eval(`const w = ${find('two')}; w.moveTop(); w.focus(); 0`);
  await until('the page to be back', () => main.eval(`!${find('two')}.webContents.isCrashed()`));
  await program.quit();
});

test('restarting moves the open apps to the new engine', async () => {
  const current = fs.readlinkSync(path.join(root, 'current'));
  execFileSync('cp', ['-al', path.join(root, current), path.join(root, 'runtimes/99.0.0')]);
  const program = startConsole();
  const page = await program.page();
  await until('the console', () => page.eval('typeof casement === "object" && Boolean(data)'));
  await page.eval("Promise.all(['one', 'two'].map((id) => casement.call('open', id)))");
  await until('both apps', () => state().apps.length === 2);
  const before = state().pid;
  fs.rmSync(path.join(root, 'current'));
  fs.symlinkSync('runtimes/99.0.0', path.join(root, 'current'));
  await page.eval('go("engine"); poll()');
  await until('the offer', () => page.eval('document.body.innerText.includes("Electron 99.0.0 is ready")'));
  page.eval(`[...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Restart Casement')).click()`).catch(() => {});
  await program.exited;
  await until('a new process with both apps', () => state().pid !== before && state().apps.length === 2, 12000);
  assert.match(fs.readlinkSync(`/proc/${state().pid}/exe`), /99\.0\.0/);
  process.kill(state().pid, 'SIGTERM');
  await until('it to quit', () => !fs.existsSync(path.join(root, 'running.json')));
});
