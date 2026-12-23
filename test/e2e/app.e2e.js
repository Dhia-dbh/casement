// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { root, sleep, until, startConsole, startApp, startSite, stopAll } = require('./driver');

let site;
const opened = () => {
  try {
    return fs.readFileSync(path.join(os.homedir(), 'opened'), 'utf8').trim().split('\n');
  } catch {
    return [];
  }
};
const definition = () => JSON.parse(fs.readFileSync(path.join(root, 'apps/chatter/app.json'), 'utf8'));
const change = (patch) => {
  const app = definition();
  Object.assign(app.settings, patch.settings);
  Object.assign(app.permissions, patch.permissions);
  const file = path.join(root, 'apps/chatter/app.json');
  fs.writeFileSync(`${file}.t`, JSON.stringify(app));
  fs.renameSync(`${file}.t`, file);
};

before(async () => {
  site = await startSite();
  const program = startConsole();
  const page = await program.page();
  await until('the console', () => page.eval('typeof casement === "object"'));
  await page.eval(`casement.call('create', { name: 'Chatter', url: '${site.url}/' })`);
  await page.eval(`casement.call('addLogin', { address: '${site.url}', username: 'alice', password: 'pa"ss' })`);
  await page.eval("casement.call('addLogin', { address: 'https://elsewhere.example', username: 'mallory', password: 'no' })");
  await program.quit();
});
after(() => {
  stopAll();
  site.close();
});

test('logins, cookies and storage survive a restart', async () => {
  let app = startApp('chatter');
  let page = await app.page();
  await page.eval(`fetch('/signin').then(() => { localStorage.token = 'kept'; })`);
  await sleep(300);
  await app.quit();
  site.seen.cookies.length = 0;
  app = startApp('chatter');
  page = await app.page();
  await until('the page', () => page.eval('document.readyState === "complete"'));
  assert.equal(await page.eval('localStorage.token'), 'kept');
  assert.match(site.seen.cookies[0], /sid=abc/, 'the temporary login cookie is kept');
  assert.match(site.seen.agents.at(-1), /Chrome\/\d+\.0\.0\.0 Safari\/537\.36$/);

  // With the setting off, the site decides again.
  change({ settings: { staySignedIn: false } });
  await sleep(400);
  await page.eval("fetch('/signin')");
  await sleep(300);
  await app.quit();
  site.seen.cookies.length = 0;
  app = startApp('chatter');
  await app.page();
  await until('a request', () => site.seen.cookies.length);
  assert.doesNotMatch(site.seen.cookies[0], /sid=abc/);
  assert.match(site.seen.cookies[0], /pref=1/);
  await app.quit();
  change({ settings: { staySignedIn: true } });
});

test('offers the saved login for this site only and fills it on a click', async () => {
  const app = startApp('chatter');
  const page = await app.page();
  await page.eval("location.href = '/login'").catch(() => {});
  await until('the form', () => page.eval('Boolean(document.getElementById("user"))'));
  await sleep(400);
  await page.clickOn('document.getElementById("user")');
  await sleep(500);
  await page.screenshot('app-login');
  assert.equal(await page.eval('document.getElementById("user").value + document.getElementById("pass").value'), '', 'nothing is filled before a choice');
  assert.equal(await page.eval('document.documentElement.lastElementChild.shadowRoot'), null, 'the page cannot look inside the list');
  const box = await page.eval('document.getElementById("user").getBoundingClientRect().toJSON()');
  await page.click(box.x + 40, box.bottom + 24);
  await until('the password', () => page.eval('document.getElementById("pass").value === \'pa"ss\''));
  assert.equal(await page.eval('document.getElementById("user").value'), 'alice');
  assert.deepEqual(await page.eval('[...new Set(events)]'), ['user', 'pass'], 'the page is told about the change');
  assert.equal(await page.eval('typeof require + typeof process + typeof ipcRenderer'), 'undefinedundefinedundefined');
  await app.quit();
});

test('links: outside goes to the browser, inside stays', async () => {
  const app = startApp('chatter');
  const page = await app.page();
  await until('the page', () => page.eval('Boolean(document.getElementById("out"))'));
  await page.clickOn('document.getElementById("out")');
  await until('the browser', () => opened().includes('http://outside.example/page'));
  assert.equal(await page.eval('location.pathname'), '/');
  await page.clickOn('document.getElementById("shim")');
  await until('the browser again', () => opened().includes('http://outside.example/'));
  await until('the pop-up to close', async () => (await app.pages()).length === 1);
  await page.clickOn('document.getElementById("pop")');
  await until('a second window', async () => (await app.pages()).filter((u) => u.endsWith('/login')).length === 1);
  await app.quit();
});

test('permissions: asks once, remembers, and follows changes from the console', async () => {
  const app = startApp('chatter');
  const main = await app.main();
  const page = await app.page();
  await until('the page', () => page.eval('document.readyState === "complete"'));
  await main.eval(`global.asked = []; electron.dialog.showMessageBox = async (w, o) => { asked.push(o.message); return { response: 1 }; }; 0`);
  assert.equal(await page.eval('Notification.permission'), 'granted');
  const locate = "navigator.permissions.query({ name: 'geolocation' }).then((p) => p.state)";
  assert.notEqual(await page.eval(locate), 'granted');
  await page.eval('navigator.geolocation.getCurrentPosition(() => {}, () => {}); navigator.geolocation.getCurrentPosition(() => {}, () => {}); 0');
  await until('the question', () => main.eval('asked.length > 0'));
  await until('the answer to be saved', () => definition().permissions.location === 'allow');
  await sleep(300);
  assert.deepEqual(await main.eval('asked'), ['Let Chatter know your location?']);
  assert.equal(await page.eval(locate), 'granted');
  change({ permissions: { notifications: 'block', location: 'block' } });
  await until('the change to apply', async () => await page.eval('Notification.permission') === 'denied');
  await main.eval('asked.length = 0');
  assert.match(await page.eval("navigator.mediaDevices.getUserMedia({ audio: true }).then(() => 'ok', (e) => e.name)"), /ok|NotFoundError|NotReadableError/);
  assert.deepEqual(await main.eval('asked'), ['Let Chatter use your microphone?']);
  await app.quit();
});

test('has its own window identity, applies zoom and CSS live, runs once', async () => {
  const app = startApp('chatter');
  const main = await app.main();
  const page = await app.page();
  await until('the page', () => page.eval('document.readyState === "complete"'));
  const windows = execFileSync('xwininfo', ['-root', '-tree'], { encoding: 'utf8' });
  assert.match(windows, /"app\.casement\.chatter"/, windows);
  change({ settings: { zoom: 1.5, customCss: 'body { background: rgb(1, 2, 3) !important }' } });
  await until('the style', () => page.eval('getComputedStyle(document.body).backgroundColor === "rgb(1, 2, 3)"'));
  assert.equal(await main.eval('electron.BrowserWindow.getAllWindows()[0].webContents.getZoomFactor()'), 1.5);
  const second = startApp('chatter');
  await until('the second copy to leave', () => second.child.exitCode !== null);
  assert.equal(app.child.exitCode, null);
  change({ settings: { background: true } });
  await sleep(400);
  await main.eval('electron.BrowserWindow.getAllWindows()[0].close()');
  await sleep(300);
  assert.equal(await main.eval('electron.BrowserWindow.getAllWindows()[0].isVisible()'), false, 'closing hides the window');
  await app.quit();
});

test('shows a helpful page when the site cannot be reached', async () => {
  const app = definition();
  fs.writeFileSync(path.join(root, 'apps/chatter/app.json'), JSON.stringify({ ...app, url: 'http://127.0.0.1:9/' }));
  const program = startApp('chatter');
  const page = await program.page({ match: (url) => url.startsWith('file:') });
  await until('the message', async () => (await page.eval('document.body.innerText')).includes('Chatter did not load'));
  assert.equal(await page.eval('document.getElementById("retry").href'), 'http://127.0.0.1:9/');
  await page.screenshot('app-offline');
  await program.quit();
});
