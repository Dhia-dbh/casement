// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// The one process behind the console and every app. Each app has its own windows
// and login data, but the browser engine underneath is shared, which is what
// keeps memory use down.
const { app, Menu, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('./lib/paths');
const store = require('./lib/store');
const runtime = require('./lib/runtime');
const desktop = require('./lib/desktop');
const messaging = require('./lib/messaging');
const { memoryOf } = require('./lib/processes');
const { WINDOWS, MAC, LINUX, engineIn } = require('./lib/platform');
const { identity } = require('./lib/shortcuts');
const { writeJson } = require('./lib/files');
const { SiteApp, listenForLogins } = require('./wrapper/app');

const sites = new Map(); // open apps, by id
const startedAt = Date.now();
let restarting = false;
let exiting = false;

// Sites such as WhatsApp turn away browsers they do not know, so look like plain Chrome.
function userAgent() {
  const system = {
    win32: 'Windows NT 10.0; Win64; x64',
    darwin: 'Macintosh; Intel Mac OS X 10_15_7',
  }[process.platform] || `X11; Linux ${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}`;
  return `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome.split('.')[0]}.0.0.0 Safari/537.36`;
}

// `request` is one of { run: id }, { show: id }, { add: address }, { restore: 'id,id' } or {}.
function start(request) {
  if (LINUX) app.setDesktopName(desktop.CONSOLE_FILE);
  if (WINDOWS) app.setAppUserModelId(identity(null));
  app.setPath('userData', paths.hostProfile);
  app.userAgentFallback = userAgent();
  app.commandLine.appendSwitch('disk-cache-size', String(200 * 1024 * 1024));
  // Chromium keeps an extra empty page process ready. Apps rarely need one.
  app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess');
  if (!store.config().hardwareAcceleration) app.disableHardwareAcceleration();
  if (!app.requestSingleInstanceLock(request)) return app.exit(0);

  app.on('second-instance', (_event, _argv, _cwd, data) => handle(data));
  app.on('web-contents-created', (_event, contents) => {
    const site = siteOf(contents);
    if (site) return site.guard(contents);
    // Casement's own pages never go anywhere.
    contents.on('will-navigate', (event) => event.preventDefault());
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
  app.on('window-all-closed', () => {
    if (!sites.size) app.quit();
  });
  let saved = false;
  app.on('before-quit', (event) => {
    for (const site of sites.values()) site.quitting = true;
    if (saved) return;
    event.preventDefault();
    Promise.allSettled([...sites.values()].map((site) => site.saveLogin())).then(() => {
      saved = true;
      app.quit();
    });
  });
  // Quitting was refused, for example by a page with unsaved changes.
  app.on('browser-window-focus', () => {
    saved = false;
    for (const site of sites.values()) site.quitting = false;
  });
  app.on('will-quit', () => {
    exiting = true;
    fs.rmSync(paths.hostState, { force: true });
    if (!restarting) return;
    if (LINUX) app.relaunch({ execPath: paths.launcher, args: ['restore', restarting] });
    else app.relaunch({ execPath: engineIn(fs.realpathSync(paths.current)), args: [paths.code, `--casement-restore=${restarting}`] });
  });

  app.whenReady().then(() => {
    // On macOS the menu also carries shortcuts such as copy and paste.
    Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
    app.on('activate', (_event, visible) => { if (!visible) openConsole({}); });
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    store.removeLeftovers();
    listenForLogins();
    remember();
    handle(request);
    setTimeout(updateIfDue, 30000);
    setInterval(updateIfDue, 6 * 60 * 60 * 1000);
  });
}

function updateIfDue() {
  messaging.refresh();
  if (store.config().autoUpdate && runtime.due()) runtime.startUpdate({ auto: true });
}

const siteOf = (contents) => [...sites.values()].find((site) => site.session === contents.session);

function handle(request) {
  if (request.restore !== undefined) {
    const ids = request.restore.split(',').filter((id) => id && store.exists(id));
    ids.forEach(open);
    if (!ids.length) openConsole({});
  } else if (request.run && store.exists(request.run)) open(request.run);
  else openConsole(request);
}

const openConsole = (request) => require('./console/main').open(request);

function open(id) {
  const running = sites.get(id);
  if (running) return running.show();
  const site = new SiteApp(id, () => {
    sites.delete(id);
    remember();
    if (!sites.size && !require('electron').BrowserWindow.getAllWindows().length) app.quit();
  });
  sites.set(id, site);
  site.open();
  remember();
}

// Lets the command line and the updater know what is running.
function remember() {
  if (exiting) return;
  writeJson(paths.hostState, { pid: process.pid, version: process.versions.electron, apps: [...sites.keys()] });
}

async function quit(id) {
  await sites.get(id)?.quit();
}

// Starts again on the newest engine, with the same apps open.
function restart() {
  restarting = [...sites.keys()].join(',') || ',';
  app.quit();
}

// Windows tells which memory is a process's own. macOS only gives the total in use.
const reported = (m) => (m?.memory.privateBytes ?? m?.memory.workingSetSize ?? 0) * 1024;

// Memory and processor use of each open app, and of what they share.
function activity() {
  const metrics = new Map(app.getAppMetrics().map((m) => [m.pid, m]));
  const measure = (pids) => ({
    processes: pids.length,
    memory: pids.reduce((sum, pid) => sum + (LINUX ? memoryOf(pid) : reported(metrics.get(pid))), 0),
    cpu: pids.reduce((sum, pid) => sum + (metrics.get(pid)?.cpu.percentCPUUsage || 0), 0),
  });
  const running = {};
  for (const [id, site] of sites) {
    const pids = site.pids().filter((pid) => metrics.has(pid));
    running[id] = { ...measure(pids), startedAt: site.startedAt, asleep: site.asleep };
    pids.forEach((pid) => metrics.delete(pid));
  }
  return { running, shared: { ...measure([...metrics.keys()]), startedAt, version: process.versions.electron } };
}

module.exports = { start, open, quit, restart, activity, isOpen: (id) => sites.has(id) };
