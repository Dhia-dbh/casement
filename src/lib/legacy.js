// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const paths = require('./paths');
const { readJson, writeJson, diskUsage, freeSpace } = require('./files');
const processes = require('./processes');
const store = require('./store');
const { LINUX } = require('./platform');

// Caches and leftovers. Everything else (local storage, databases) is login data.
// Cookies are carried over separately, see readCookies.
const NOT_LOGIN_DATA = /^(Cookies|Cookies-journal|Cache|Code Cache|GPUCache|Dawn\w*Cache|GrShaderCache|ShaderCache|Service Worker|blob_storage|Crashpad|VideoDecodeStats|Singleton\w+|lockfile|window-state\.json|\.org\.chromium\..*)$/;

function launchers() {
  const found = [];
  let names = [];
  try {
    names = fs.readdirSync(paths.desktopEntries).filter((n) => n.endsWith('.desktop'));
  } catch { /* no launchers yet */ }
  for (const name of names) {
    const file = path.join(paths.desktopEntries, name);
    let content;
    try {
      content = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const exec = content.match(/^Exec=(?:"([^"]+)"|(\S+))/m);
    const icon = content.match(/^Icon=(.+)$/m)?.[1];
    if (exec) found.push({ file, name, dir: path.dirname(exec[1] || exec[2]), icon });
  }
  return found;
}

function describe(dir, launcher) {
  const build = path.join(dir, 'resources/app');
  const config = readJson(path.join(build, 'nativefier.json'));
  if (!config?.targetUrl) return null;
  const packageName = readJson(path.join(build, 'package.json'))?.name;
  const profile = packageName && path.join(paths.configHome, packageName);
  const icon = [launcher?.icon, path.join(build, 'icon.png')].find((f) => f?.endsWith('.png') && fs.existsSync(f));
  return {
    dir,
    name: config.name,
    url: config.targetUrl,
    electron: config.electronVersionUsed,
    builtAt: config.buildDate,
    profile: profile && fs.existsSync(profile) ? profile : null,
    icon: icon || null,
    launcher: launcher?.file || null,
    config,
  };
}

// nativefier apps that have a launcher, plus other builds in the same folders.
function find() {
  if (!LINUX) return [];
  const byDir = new Map();
  for (const launcher of launchers()) {
    if (fs.existsSync(path.join(launcher.dir, 'resources/app/nativefier.json'))) byDir.set(launcher.dir, launcher);
  }
  const parents = new Set([path.join(paths.home, 'Applications/nativefier'), ...[...byDir.keys()].map((d) => path.dirname(d))]);
  for (const parent of parents) {
    let names = [];
    try {
      names = fs.readdirSync(parent);
    } catch { /* folder does not exist */ }
    for (const name of names) {
      const dir = path.join(parent, name);
      if (!byDir.has(dir) && fs.existsSync(path.join(dir, 'resources/app/nativefier.json'))) byDir.set(dir, null);
    }
  }
  return [...byDir].map(([dir, launcher]) => describe(dir, launcher)).filter(Boolean)
    .sort((a, b) => Boolean(b.launcher) - Boolean(a.launcher) || a.dir.localeCompare(b.dir));
}

function running() {
  if (!LINUX) return new Map();
  const dirs = new Set(find().map((l) => l.dir));
  return processes.find((program) => (dirs.has(path.dirname(program)) ? path.dirname(program) : null));
}

const isLoginData = (profile) => (file) => {
  const top = path.relative(profile, file).split(path.sep)[0];
  return !NOT_LOGIN_DATA.test(top);
};

// Current engines silently discard cookie files as old as nativefier's, so the
// cookies are read here and the new app stores them again when it first starts.
// Works on a copy, because opening a database can write to its folder.
function readCookies(profile, work) {
  if (!fs.existsSync(path.join(profile, 'Cookies'))) return [];
  const { DatabaseSync } = require('node:sqlite');
  const copy = path.join(work, 'cookies.tmp');
  fs.copyFileSync(path.join(profile, 'Cookies'), copy);
  const journal = path.join(profile, 'Cookies-journal');
  if (fs.existsSync(journal)) fs.copyFileSync(journal, `${copy}-journal`);
  const database = new DatabaseSync(copy);
  try {
    const now = Date.now() / 1000;
    const SAME_SITE = { 0: 'no_restriction', 1: 'lax', 2: 'strict' };
    // Times are microseconds since 1601. Encrypted values cannot be read without
    // the old app, but nativefier never encrypted them.
    return database.prepare(`
      SELECT host_key AS host, name, value, path, is_secure AS secure, is_httponly AS httpOnly, samesite,
        CASE WHEN has_expires THEN expires_utc / 1000000 - 11644473600 END AS expires
      FROM cookies WHERE length(encrypted_value) = 0 AND top_frame_site_key = ''`).all()
      .filter((c) => c.expires === null || c.expires > now)
      .map((c) => ({
        name: c.name,
        value: c.value,
        domain: c.host,
        hostOnly: !c.host.startsWith('.'),
        path: c.path,
        secure: Boolean(c.secure),
        httpOnly: Boolean(c.httpOnly),
        sameSite: SAME_SITE[c.samesite] || 'unspecified',
        expirationDate: c.expires ?? undefined,
      }));
  } finally {
    database.close();
    fs.rmSync(copy, { force: true });
    fs.rmSync(`${copy}-journal`, { force: true });
  }
}

// Creates a Casement app from a nativefier build. The build and its profile are only read.
async function importApp(dir, { copyLogins = true, takeLauncher = true } = {}) {
  const old = find().find((l) => l.dir === dir);
  if (!old) throw new Error('This nativefier app is no longer there.');
  if (copyLogins && running().has(dir)) {
    throw new Error(`Quit ${old.name} first, so its login data is not copied while it is changing.`);
  }
  const keep = old.profile && isLoginData(old.profile);
  if (copyLogins && old.profile) {
    const size = await diskUsage(old.profile, (file) => !keep(file));
    if (freeSpace(paths.root) < size + 200e6) throw new Error('There is not enough free disk space to copy the login data.');
  }
  const app = store.create({
    name: old.name,
    url: old.url,
    icon: old.icon && fs.readFileSync(old.icon),
    importedFrom: dir,
    // The old launcher's file name keeps a dock favourite working.
    desktopFile: takeLauncher && old.launcher ? path.basename(old.launcher) : undefined,
    settings: {
      zoom: old.config.zoom,
      userAgent: old.config.userAgent || '',
      background: ['true', 'start-in-tray', true].includes(old.config.tray),
    },
  });
  try {
    if (copyLogins && old.profile) {
      await fs.promises.cp(old.profile, store.dirs(app.id).profile, {
        recursive: true,
        filter: (file) => file === old.profile || keep(file),
      });
      const files = store.dirs(app.id);
      writeJson(files.importedCookies, readCookies(old.profile, files.dir));
    }
  } catch (error) {
    store.remove(app.id);
    throw error;
  }
  return app;
}

module.exports = { find, running, importApp };
