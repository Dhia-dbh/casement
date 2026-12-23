// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const paths = require('./paths');
const { readJson, writeJson, writeAtomic } = require('./files');
const { isWeb, cleanDomain } = require('./domains');
const desktop = require('./desktop');

const PERMISSIONS = ['notifications', 'microphone', 'camera', 'screen', 'location', 'clipboard'];
const CATEGORIES = ['Chat', 'Email', 'Work', 'Media', 'Development', 'Games', 'Other'];

const DEFAULT_PERMISSIONS = {
  notifications: 'allow',
  microphone: 'ask',
  camera: 'ask',
  screen: 'ask',
  location: 'ask',
  clipboard: 'ask',
};

const DEFAULT_SETTINGS = {
  category: 'Other',
  extraDomains: [],
  zoom: 1,
  background: false,
  autostart: false,
  staySignedIn: true,
  alwaysOn: 'auto', // 'auto' follows the list of messaging apps
  userAgent: '',
  customCss: '',
};

const validId = (id) => /^[a-z][a-z0-9-]{0,39}$/.test(id);

function dirs(id) {
  if (!validId(id)) throw new Error(`Not a valid app id: ${id}`);
  const dir = path.join(paths.apps, id);
  return {
    dir,
    definition: path.join(dir, 'app.json'),
    state: path.join(dir, 'state.json'),
    icon: path.join(dir, 'icon.png'),
    profile: path.join(dir, 'profile'),
    importedCookies: path.join(dir, 'imported-cookies.json'),
  };
}

function get(id) {
  const app = readJson(dirs(id).definition);
  if (!app) return null;
  return {
    ...app,
    settings: { ...DEFAULT_SETTINGS, ...app.settings },
    permissions: { ...DEFAULT_PERMISSIONS, ...app.permissions },
  };
}

const exists = (id) => validId(id) && fs.existsSync(dirs(id).definition);

function list() {
  if (!fs.existsSync(paths.apps)) return [];
  return fs.readdirSync(paths.apps)
    .filter(validId)
    .map(get)
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
}

function cleanUrl(text) {
  const value = String(text || '').trim();
  const url = value.includes('://') ? value : `https://${value}`;
  if (!value || !isWeb(url)) throw new Error('Enter a web address, for example https://web.whatsapp.com');
  return new URL(url).href;
}

function cleanName(text, exceptId) {
  const name = String(text || '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 60);
  if (!name) throw new Error('Give the app a name.');
  if (list().some((a) => a.id !== exceptId && a.name.toLowerCase() === name.toLowerCase())) {
    throw new Error(`You already have an app called ${name}.`);
  }
  return name;
}

function cleanSettings(input) {
  const out = {};
  for (const [key, value] of Object.entries(input || {})) {
    if (!(key in DEFAULT_SETTINGS)) continue;
    if (key === 'extraDomains') out[key] = [...new Set(value.map(cleanDomain).filter(Boolean))];
    else if (key === 'zoom') out[key] = Math.min(3, Math.max(0.3, Number(value) || 1));
    else if (key === 'alwaysOn') out[key] = ['on', 'off'].includes(value) ? value : 'auto';
    else if (key === 'category') out[key] = CATEGORIES.includes(value) ? value : 'Other';
    else if (typeof DEFAULT_SETTINGS[key] === 'boolean') out[key] = Boolean(value);
    else out[key] = String(value).slice(0, 100000);
  }
  return out;
}

function cleanPermissions(input) {
  return Object.fromEntries(Object.entries(input || {})
    .filter(([key, value]) => PERMISSIONS.includes(key) && ['allow', 'ask', 'block'].includes(value)));
}

function newId(name) {
  let base = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32).replace(/-+$/, '');
  if (!/^[a-z]/.test(base)) base = base ? `app-${base}` : 'app';
  let id = base;
  for (let n = 2; fs.existsSync(path.join(paths.apps, id)); n++) id = `${base}-${n}`;
  return id;
}

// `icon` is a PNG buffer.
function create({ name, url, icon, settings, permissions, importedFrom, desktopFile }) {
  const app = {
    name: cleanName(name),
    url: cleanUrl(url),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    settings: { ...DEFAULT_SETTINGS, ...cleanSettings(settings) },
    permissions: { ...DEFAULT_PERMISSIONS, ...cleanPermissions(permissions) },
  };
  app.id = newId(app.name);
  app.desktopFile = desktopFile || `app.casement.${app.id}.desktop`;
  if (importedFrom) app.importedFrom = importedFrom;
  const { icon: iconFile, definition } = dirs(app.id);
  if (icon) writeAtomic(iconFile, icon, 0o644);
  writeJson(definition, app);
  desktop.write(app);
  return app;
}

// Reads the file again first, so a change made by the running app is not lost.
function update(id, patch) {
  const app = get(id);
  if (!app) throw new Error('This app no longer exists.');
  if (patch.name !== undefined) app.name = cleanName(patch.name, id);
  if (patch.url !== undefined) app.url = cleanUrl(patch.url);
  Object.assign(app.settings, cleanSettings(patch.settings));
  Object.assign(app.permissions, cleanPermissions(patch.permissions));
  if (patch.icon) writeAtomic(dirs(id).icon, patch.icon, 0o644);
  app.updatedAt = Date.now();
  writeJson(dirs(id).definition, app);
  desktop.write(app);
  return app;
}

// An open session can write to its folder again while its app is being removed.
function removeLeftovers() {
  if (!fs.existsSync(paths.apps)) return;
  for (const id of fs.readdirSync(paths.apps).filter(validId)) {
    if (!exists(id)) fs.rmSync(dirs(id).dir, { recursive: true, force: true });
  }
}

function remove(id) {
  const app = get(id);
  if (!app) return;
  desktop.remove(app);
  fs.rmSync(dirs(id).dir, { recursive: true, force: true });
}

const state = (id) => readJson(dirs(id).state, {});
const saveState = (id, patch) => writeJson(dirs(id).state, { ...state(id), ...patch });

const config = () => ({ autoUpdate: true, hardwareAcceleration: true, ...readJson(paths.config, {}) });
const saveConfig = (patch) => writeJson(paths.config, { ...config(), ...patch });

module.exports = {
  PERMISSIONS, CATEGORIES, dirs, exists, get, list, create, update, remove, removeLeftovers, state, saveState, config, saveConfig, cleanUrl,
};
