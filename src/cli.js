// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const paths = require('./lib/paths');
const store = require('./lib/store');
const desktop = require('./lib/desktop');
const runtime = require('./lib/runtime');
const processes = require('./lib/processes');

const HELP = `Casement: website apps that share one self-updating browser engine

  casement                    open the console
  casement add <address>      open the console to add a website
  casement run <id>           open an app
  casement list               list apps and whether they run
  casement update             update the browser engine now
  casement uninstall          remove Casement but keep apps' login data
  casement uninstall --purge  remove Casement and all login data and passwords
`;

function list() {
  const host = processes.host(paths.root, paths.hostState);
  const rows = store.list().map((app) => [app.id, app.name, host?.apps.includes(app.id) ? 'running' : '-', app.url]);
  if (!rows.length) return console.log('No apps yet. Run "casement" to add one.');
  rows.unshift(['ID', 'NAME', 'STATUS', 'ADDRESS']);
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  for (const row of rows) console.log(row.map((cell, i) => cell.padEnd(widths[i])).join('  ').trimEnd());
}

async function update(auto) {
  if (auto && (!store.config().autoUpdate || !runtime.due())) return;
  const { result, version, before } = await runtime.update({
    auto,
    log: (phase, progress) => {
      if (!auto && process.stdout.isTTY) process.stdout.write(`\r${phase} ${Math.round(progress * 100)}%   `);
    },
  });
  if (auto) return;
  const messages = {
    busy: 'An update is already running.',
    current: `Already up to date (Electron ${version}).`,
    updated: `\nUpdated Electron ${before} to ${version}. Restart Casement to use it.`,
  };
  console.log(messages[result]);
}

// Called by install.sh, also when upgrading.
function setup() {
  fs.rmSync(path.join(paths.root, 'console'), { recursive: true, force: true }); // window cache of version 0.1.0
  desktop.writeConsole();
  for (const app of store.list()) desktop.write(app);
  const link = path.join(paths.userBin, 'casement');
  fs.mkdirSync(paths.userBin, { recursive: true });
  const existing = fs.lstatSync(link, { throwIfNoEntry: false });
  if (existing && !existing.isSymbolicLink()) return console.error(`Left ${link} alone: it is not a Casement link.`);
  fs.rmSync(link, { force: true });
  fs.symlinkSync(paths.launcher, link);
}

function uninstall(purge) {
  if (processes.host(paths.root, paths.hostState)) throw new Error('Quit Casement and all its apps first.');
  for (const app of store.list()) desktop.remove(app);
  desktop.removeConsole();
  const link = path.join(paths.userBin, 'casement');
  if (fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() && fs.readlinkSync(link) === paths.launcher) fs.rmSync(link);
  const program = ['app', 'bin', 'runtimes', 'current', 'downloads', 'engine-profile', 'messaging.json', 'running.json', 'update.lock', 'runtime.json', 'replaced-launchers'];
  const data = ['apps', 'vault.json', 'config.json'];
  for (const name of purge ? [...program, ...data] : program) fs.rmSync(path.join(paths.root, name), { recursive: true, force: true });
  if (purge) {
    try {
      fs.rmdirSync(paths.root);
    } catch { /* something else is stored there: leave it */ }
    console.log('Casement and its data are gone.');
  } else console.log(`Casement is removed. Apps and login data are still in ${paths.root}.`);
}

async function main([command, ...rest]) {
  if (command === 'list') list();
  else if (command === 'update') await update(rest.includes('--auto'));
  else if (command === 'setup') setup();
  else if (command === 'uninstall') uninstall(rest.includes('--purge'));
  else {
    console.log(HELP);
    if (!['help', '--help', '-h'].includes(command)) process.exitCode = 1;
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
