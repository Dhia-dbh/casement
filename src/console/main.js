// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { BrowserWindow, dialog, ipcMain, nativeImage, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const paths = require('../lib/paths');
const store = require('../lib/store');
const desktop = require('../lib/desktop');
const legacy = require('../lib/legacy');
const messaging = require('../lib/messaging');
const runtime = require('../lib/runtime');
const { readLogins } = require('../lib/csv');
const { sameAccount } = require('../lib/domains');
const { diskUsage, freeSpace } = require('../lib/files');
const { Vault } = require('../lib/vault');
const cipher = require('../wrapper/cipher');
const host = require('../host');
const { lookUp } = require('./site');

const PAGE = path.join(__dirname, 'index.html');
const CACHES = ['Cache', 'Code Cache', 'GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Service Worker/CacheStorage'];
const vault = new Vault(paths.vault, cipher);
const importedFiles = new Set();
let window;
let waiting = null; // what the page should show once it has loaded

function open(request) {
  if (window) {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    window.webContents.send('request', request);
    return;
  }
  waiting = request;
  register();
  window = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 640,
    minHeight: 480,
    title: 'Casement',
    icon: path.join(paths.code, 'assets/casement.png'),
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true },
  });
  window.once('ready-to-show', () => window.show());
  window.on('closed', () => { window = null; });
  window.loadFile(PAGE);
}

let registered = false;
function register() {
  if (registered) return;
  registered = true;
  ipcMain.handle('call', call);
  ipcMain.handle('request', () => waiting);
}

async function call(event, name, ...args) {
  if (event.senderFrame?.url.split(/[?#]/)[0] !== pathToFileURL(PAGE).href) throw new Error('Refused.');
  if (!Object.hasOwn(methods, name)) throw new Error(`Unknown request: ${name}`);
  try {
    return { value: await methods[name](...args) };
  } catch (error) {
    return { error: error.message };
  }
}

// Works on the login data of open and closed apps alike.
function sessionOf(id) {
  if (!store.exists(id)) throw new Error('This app no longer exists.');
  return session.fromPath(store.dirs(id).profile);
}

const iconUrl = (file) => {
  try {
    return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
  } catch {
    return null;
  }
};

const pngFrom = (dataUrl) => (dataUrl ? nativeImage.createFromDataURL(dataUrl).toPNG() : undefined);

function describeApp(definition) {
  const files = store.dirs(definition.id);
  return {
    ...definition,
    icon: iconUrl(files.icon),
    alwaysOn: messaging.staysAwake(definition),
    messaging: messaging.isMessaging(definition),
    location: files.dir,
    launcher: desktop.launcherOf(definition),
  };
}

const methods = {
  snapshot: () => ({
    version: require('../../package.json').version,
    root: paths.root,
    freeSpace: freeSpace(paths.root),
    categories: store.CATEGORIES,
    apps: store.list().map(describeApp),
    legacy: legacy.find().map(({ config, ...old }) => ({
      ...old,
      icon: old.icon && iconUrl(old.icon),
      imported: store.list().some((a) => a.importedFrom === old.dir),
    })),
    config: store.config(),
  }),

  // Cheap enough to poll.
  activity: () => ({
    ...host.activity(),
    legacyRunning: Object.fromEntries(legacy.running()),
    opened: Object.fromEntries(store.list().map(({ id }) => [id, store.state(id).lastOpenedAt])),
    runtime: runtime.status(),
  }),

  async sizes() {
    const caches = (id) => CACHES.map((name) => path.join(store.dirs(id).profile, name));
    const measure = async (id) => {
      const total = await diskUsage(store.dirs(id).dir);
      const cache = (await Promise.all(caches(id).map((c) => diskUsage(c)))).reduce((a, b) => a + b, 0);
      return [id, { total, cache }];
    };
    const [apps, old, engines] = await Promise.all([
      Promise.all(store.list().map((a) => measure(a.id))),
      Promise.all(legacy.find().map(async (l) => [l.dir, {
        program: await diskUsage(l.dir), profile: l.profile ? await diskUsage(l.profile) : 0,
      }])),
      diskUsage(paths.runtimes),
    ]);
    return { apps: Object.fromEntries(apps), legacy: Object.fromEntries(old), engines };
  },

  async lookUp(address) {
    const url = store.cleanUrl(address);
    const site = await lookUp(url);
    const logins = cipher.ready() ? (await vault.match(url).catch(() => [])).length : 0;
    return { url, ...site, logins };
  },

  create: ({ icon, ...input }) => store.create({ ...input, icon: pngFrom(icon) }).id,
  update: (id, { icon, ...patch }) => { store.update(id, { ...patch, icon: pngFrom(icon) }); },
  async remove(id) {
    await host.quit(id);
    await sessionOf(id).clearStorageData();
    store.remove(id);
  },

  open: (id) => host.open(id),
  quit: (id) => host.quit(id),
  async restart(id) {
    await host.quit(id);
    host.open(id);
  },
  restartAll: () => host.restart(),

  openLicense: () => shell.openPath(path.join(paths.code, 'LICENSE')),
  openTerms: () => shell.openPath(path.join(paths.code, 'ADDITIONAL-TERMS.md')),
  openSource: () => shell.openExternal('https://github.com/Dhia-dbh/casement'),
  openFolder: (id) => shell.openPath(store.dirs(id).dir),
  async clearCache(id) {
    const ses = sessionOf(id);
    await Promise.all([ses.clearCache(), ses.clearCodeCaches({}), ses.clearStorageData({ storages: ['cachestorage', 'shadercache'] })]);
  },
  async signOut(id) {
    const open = host.isOpen(id);
    await host.quit(id);
    const ses = sessionOf(id);
    await ses.clearStorageData();
    await ses.clearCache();
    if (open) host.open(id);
  },
  async chooseIcon() {
    const { filePaths: [file] } = await dialog.showOpenDialog(window, {
      title: 'Choose an icon',
      filters: [{ name: 'Images', extensions: ['png', 'svg', 'jpg', 'jpeg', 'webp', 'ico'] }],
    });
    if (!file) return null;
    const type = { '.svg': 'svg+xml', '.jpg': 'jpeg', '.ico': 'x-icon' }[path.extname(file).toLowerCase()] || path.extname(file).slice(1).toLowerCase();
    return `data:image/${type};base64,${fs.readFileSync(file).toString('base64')}`;
  },

  importLegacy: async (dir, options) => (await legacy.importApp(dir, options)).id,
  async trashLegacy(dir) {
    const old = legacy.find().find((l) => l.dir === dir);
    if (!old) throw new Error('This nativefier app is no longer there.');
    if (legacy.running().has(dir)) throw new Error(`Quit ${old.name} first.`);
    await shell.trashItem(dir);
    if (old.launcher) await shell.trashItem(old.launcher);
  },

  async logins() {
    const encrypted = cipher.ready();
    const apps = store.list();
    const entries = encrypted ? await vault.list() : [];
    return {
      encrypted,
      entries: entries
        .map((e) => ({ ...e, apps: apps.filter((a) => sameAccount(e.host, new URL(a.url).hostname)).map((a) => a.id) }))
        .sort((a, b) => a.host.localeCompare(b.host) || a.username.localeCompare(b.username)),
    };
  },
  async importCsv() {
    const { filePaths: [file] } = await dialog.showOpenDialog(window, {
      title: 'Choose a password export',
      filters: [{ name: 'CSV files', extensions: ['csv'] }, { name: 'All files', extensions: ['*'] }],
    });
    if (!file) return null;
    const { logins, skipped } = readLogins(fs.readFileSync(file, 'utf8'));
    const result = await vault.merge(logins);
    importedFiles.add(file);
    return { ...result, skipped, file };
  },
  deleteCsv(file) {
    if (!importedFiles.delete(file)) throw new Error('Only a file imported in this session can be deleted here.');
    fs.rmSync(file);
  },
  async addLogin({ address, username, password }) {
    const { origin, hostname } = new URL(store.cleanUrl(address));
    if (!password) throw new Error('Enter a password.');
    return vault.merge([{ origin, host: hostname, username: String(username || ''), password: String(password), name: '' }]);
  },
  revealLogin: (id) => vault.reveal(id),
  removeLogin: (id) => vault.remove(id),
  clearLogins: () => vault.clear(),

  checkForUpdate: () => runtime.startUpdate({ auto: false }),
  configure: ({ autoUpdate, hardwareAcceleration }) => store.saveConfig({
    ...(typeof autoUpdate === 'boolean' && { autoUpdate }),
    ...(typeof hardwareAcceleration === 'boolean' && { hardwareAcceleration }),
  }),
  goBack: () => {
    if (runtime.busy()) throw new Error('An update is running. Try again when it is done.');
    runtime.goBack();
  },
};

module.exports = { open };
