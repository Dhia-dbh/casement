// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { root, until, startConsole, startSite, stopAll } = require('./driver');

let site;
let program;
let page;
let main;
const text = () => page.eval('document.body.innerText');
const button = (label, scope = 'document') => `[...${scope}.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(label)} && b.checkVisibility())`;
const press = async (label, scope) => {
  await until(`the button "${label}"`, () => page.eval(`Boolean(${button(label, scope)}) && !${button(label, scope)}.disabled`));
  await page.clickOn(button(label, scope));
};

before(async () => {
  site = await startSite();
  program = startConsole();
  main = await program.main();
  page = await program.page();
  await until('the console', async () => (await text()).includes('Turn a website into an app'));
});
after(() => {
  stopAll();
  site.close();
});

test('adds a website, with its name and icon', async () => {
  await page.screenshot('console-empty');
  await page.eval(`document.querySelector('.add input').value = ${JSON.stringify(`${site.url}/`)}`);
  await press('Add website');
  await until('the draft', () => page.eval('document.querySelector(".draft input")?.value === "Chatter"'));
  await page.screenshot('console-draft', 'dark');
  await press('Create app');
  await until('the new row', async () => (await text()).includes('Chatter is ready'));
  const launcher = fs.readFileSync(path.join(os.homedir(), '.local/share/applications/app.casement.chatter.desktop'), 'utf8');
  assert.match(launcher, /^Name=Chatter$/m);
  const icon = fs.readFileSync(path.join(root, 'apps/chatter/icon.png'));
  assert.equal(icon.readUInt32BE(16), 256, 'the SVG icon was drawn at 256 px');
});

test('opens the app and reports its memory, engine and sizes', async () => {
  assert.equal(await page.eval('document.hidden'), false);
  await press('Open Chatter');
  // The app's window covers the console, which stops refreshing until it is visible again.
  await until('the app window', () => execFileSync('xwininfo', ['-root', '-tree'], { encoding: 'utf8' }).includes('"app.casement.chatter"'));
  await until('the console to be covered', () => page.eval('document.hidden'));
  const id = await main.eval('electron.BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith("file:")).getNativeWindowHandle().readUInt32LE()');
  execFileSync('xdotool', ['windowraise', String(id)]);
  await until('the console in front', () => page.eval('!document.hidden'));
  await until('the app to run', async () => /1 of 1 running\. Memory: \d+ MB for the sites, \d+ MB/.test(await text()));
  const { running, shared } = await page.eval('casement.call("activity")');
  assert.ok(running.chatter.memory > 10e6 && running.chatter.memory < 500e6, `memory ${running.chatter.memory}`);
  assert.equal(running.chatter.processes, 1);
  assert.ok(shared.memory > 50e6 && shared.memory < 1e9, `shared memory ${shared.memory}`);
  assert.match(execFileSync(path.join(root, 'bin/casement'), ['list'], { encoding: 'utf8' }), /chatter +Chatter +running/);
  assert.equal(shared.version, path.basename(fs.realpathSync(path.join(root, 'current'))));
  await until('sizes', async () => page.eval('casement.call("sizes").then((s) => s.apps.chatter.total > 0 && s.engines > 1e8)'));
  await page.screenshot('console-apps', 'dark');
});

test('changes permissions and settings, then quits the app', async () => {
  await page.eval('document.querySelector("td a").click()');
  await until('the app page', async () => (await text()).includes('Saved logins'));
  await page.clickOn('document.querySelector("input[name=camera][value=block]")');
  await until('the change', () => JSON.parse(fs.readFileSync(path.join(root, 'apps/chatter/app.json'), 'utf8')).permissions.camera === 'block');
  await page.screenshot('console-app', 'dark');
  await press('Quit');
  await until('the app to stop', async () => (await text()).includes('Not running'));
  await press('Clear cache');
  assert.equal(await page.eval('document.getElementById("notice").hidden'), true);
});

test('imports a CSV, encrypts it, reveals and deletes', async () => {
  const csv = path.join(os.homedir(), 'export.csv');
  const rows = Array.from({ length: 1500 }, (_, i) => `n${i},https://site${i}.example/,user${i},secret-${i}`);
  fs.writeFileSync(csv, ['name,url,username,password', `Chatter,${site.url}/login,alice,"s3cret,""x"""`, ...rows].join('\n'));
  await main.eval(`electron.dialog.showOpenDialog = async () => ({ filePaths: [${JSON.stringify(csv)}] }); 0`);
  await page.clickOn('document.querySelector("nav [data-view=passwords]")');
  await until('the empty state', async () => (await text()).includes('Bring your passwords along'));
  await page.screenshot('console-passwords-empty');
  await press('Import CSV');
  await until('the result', async () => (await text()).includes('1,501 logins added'));
  await page.screenshot('console-passwords');
  assert.equal(fs.readFileSync(path.join(root, 'vault.json'), 'utf8').includes('secret'), false);
  assert.equal(await page.eval('document.querySelector("tbody tr").innerText.includes("Chatter")'), true, 'logins used by an app come first');
  await press('Show', 'document.querySelector("tbody tr")');
  await until('the password', async () => (await text()).includes('s3cret,"x"'));
  await press('Delete the file');
  await press('Delete file');
  await until('the file to go', () => !fs.existsSync(csv));
});

test('keeps messaging apps on by default, and lets each switch be changed', async () => {
  await page.eval(`Promise.all([['Ping', 'https://web.telegram.org/'], ['Notes', 'https://notes.example/']].map(([name, url]) => casement.call('create', { name, url })))`);
  await page.eval('reload()');
  await page.eval('go("apps")');
  const on = (name) => page.eval(`document.querySelector('[aria-label="Keep ${name} always on"]').checked`);
  assert.deepEqual([await on('Ping'), await on('Notes')], [true, false]);
  await page.clickOn(`document.querySelector('[aria-label="Keep Ping always on"]')`);
  const saved = () => JSON.parse(fs.readFileSync(path.join(root, 'apps/ping/app.json'), 'utf8')).settings.alwaysOn;
  await until('the choice to be saved', () => saved() === 'off');
  const hint = await page.eval(`getComputedStyle(document.querySelector('[aria-label="Update Ping"]'), '::after').content`);
  assert.equal(hint, '"Update"');
  await page.screenshot('console-list', 'dark');
  await page.clickOn(`document.querySelector('[aria-label="Update Notes"]')`);
  await until('the answer', async () => /Notes (is up to date|is updated to Chromium|was not updated)/.test(await text()), 20000);
  assert.match(await text(), /Notes is up to date/);
  await page.eval(`Promise.all(['ping', 'notes'].map((id) => casement.call('remove', id)))`);
  await page.eval('reload()');
});

test('shows the engine page and removes an app', async () => {
  await page.clickOn('document.querySelector("nav [data-view=engine]")');
  await until('the engine page', async () => (await text()).includes('Update automatically'));
  await page.screenshot('console-engine', 'dark');
  await page.clickOn('document.querySelector("nav [data-view=apps]")');
  await page.eval('document.querySelector("td a").click()');
  await press('Remove app');
  await page.screenshot('console-confirm');
  await press('Remove Chatter');
  await until('the app to go', async () => (await text()).includes('Chatter is removed'));
  assert.equal(fs.existsSync(path.join(root, 'apps/chatter')), false);
  assert.equal(fs.existsSync(path.join(os.homedir(), '.local/share/applications/app.casement.chatter.desktop')), false);
});
