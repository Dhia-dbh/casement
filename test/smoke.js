// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// Checks an installed Casement on Linux, Windows or macOS: launchers, logins, saved
// passwords, and a real engine update. Changes the installation, so it is for CI machines.
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { WINDOWS, MAC, LINUX, engineIn } = require('../src/lib/platform');
const { root, sleep, until, startConsole, startSite, stopAll } = require('./e2e/driver');

const step = (text) => console.log(`- ${text}`);

// Windows may still be closing or scanning the engine that just quit. A Casement process
// that stays behind would be a fault, so say what is running if the wait is too long.
async function renameWhenFree(from, to) {
  const start = Date.now();
  for (;;) {
    try {
      fs.renameSync(from, to);
      if (Date.now() - start > 100) step(`(the engine was in use for ${Date.now() - start} ms after quitting)`);
      return;
    } catch (error) {
      if (!WINDOWS || Date.now() - start > 30000) {
        if (WINDOWS) console.error(spawnSync('tasklist', ['/fi', 'imagename eq electron.exe', '/v'], { encoding: 'utf8' }).stdout);
        throw error;
      }
      await sleep(200);
    }
  }
}

async function main() {
  const site = await startSite();
  const program = startConsole();
  const page = await program.page({ timeout: 60000 });
  await until('the console', () => page.eval('typeof casement === "object" && Boolean(data)'), 20000);
  step('the console opens');

  const id = await page.eval(`(async () => {
    const icon = await bestIcon([], 'Smoke');
    return casement.call('create', { name: 'Smoke', url: '${site.url}/', icon });
  })()`);
  const { launcher } = await page.eval(`casement.call('snapshot').then((s) => s.apps[0])`);
  assert.ok(fs.existsSync(launcher), `no launcher at ${launcher}`);
  if (WINDOWS) spawnSync('cmd', ['/c', 'start', '', launcher]);
  else if (MAC) execFileSync('open', [launcher]);
  else execFileSync(path.join(root, 'bin/casement'), ['run', id]);
  const match = (url) => url.startsWith(site.url);
  let view = await program.page({ match, timeout: 60000 });
  step('its launcher opens the app');

  await view.eval(`document.cookie = 'who=me; path=/'; 0`);
  await page.eval(`casement.call('quit', '${id}')`);
  await page.eval(`casement.call('open', '${id}')`);
  view = await program.page({ match, timeout: 30000 });
  assert.match(await view.eval('document.cookie'), /who=me/);
  step('a login survives closing the app');

  const { running, shared } = await page.eval(`casement.call('activity')`);
  assert.ok(running[id].memory > 5e6 && shared.memory > 2e7, JSON.stringify({ running, shared }));
  step(`memory: app ${Math.round(running[id].memory / 1e6)} MB, engine ${Math.round(shared.memory / 1e6)} MB`);

  // The macOS Keychain may ask a question that nobody can answer here.
  if (WINDOWS) {
    await page.eval(`casement.call('addLogin', { address: '${site.url}', username: 'me', password: 'hunter2' })`);
    assert.equal(fs.readFileSync(path.join(root, 'vault.json'), 'utf8').includes('hunter2'), false);
    step('passwords are stored encrypted');
  }
  await page.eval('reload()');
  await sleep(1500);
  await page.screenshot(`console-${process.platform}-${process.arch}`, 'dark');
  await page.eval(`casement.call('quit', '${id}')`);
  page.eval('window.close()').catch(() => {});
  await until('Casement to quit', () => program.child.exitCode !== null, 20000);
  assert.equal(fs.existsSync(path.join(root, 'running.json')), false);
  step('it quits when the last window closes');

  // Pretend the engine is old, then let Casement download and switch to the real one.
  const current = path.join(root, 'current');
  const real = fs.realpathSync(current);
  const old = path.join(root, 'runtimes/1.0.0');
  await renameWhenFree(real, old);
  fs.unlinkSync(current);
  fs.symlinkSync(LINUX || MAC ? 'runtimes/1.0.0' : old, current, 'junction');
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  const output = execFileSync(engineIn(old), [path.join(root, 'app/src/cli.js'), 'update'], { env, encoding: 'utf8', timeout: 240000 });
  assert.match(output, /Updated Electron 1\.0\.0 to/);
  assert.equal(fs.realpathSync(current), fs.realpathSync(real));
  assert.ok(fs.existsSync(old), 'the earlier engine is kept');
  step('an engine update installs, and the earlier engine is kept');

  if (WINDOWS) {
    const { moveOrCopy } = require('../src/lib/runtime');
    const [from, to] = ['locked', 'moved'].map((name) => path.join(root, 'downloads', name));
    fs.cpSync(old, from, { recursive: true });
    const open = fs.openSync(path.join(from, 'resources.pak'));
    await moveOrCopy(from, to, { tries: 2 });
    assert.ok(fs.existsSync(from), 'the open file did not stop the move, so this checked nothing');
    fs.closeSync(open);
    assert.match(execFileSync(engineIn(to), ['-p', 'process.versions.electron'], { env, encoding: 'utf8' }), /^\d+\./);
    step('an engine with a file in use is copied instead of moved');
  }

  const again = startConsole();
  const updated = await again.page({ timeout: 60000 });
  await until('the updated console', () => updated.eval('typeof casement === "object" && Boolean(data)'), 20000);
  step('Casement opens on the updated engine');
  site.close();
}

const limit = setTimeout(() => {
  console.error('Timed out');
  stopAll();
  process.exit(1);
}, 420000);
main().then(() => 0, (error) => {
  console.error(error);
  return 1;
}).then((code) => {
  clearTimeout(limit);
  stopAll();
  setTimeout(() => process.exit(code), 500);
});
