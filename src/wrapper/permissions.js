// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { dialog } = require('electron');
const { inScope } = require('../lib/domains');

const SETTING = {
  notifications: 'notifications',
  geolocation: 'location',
  'geolocation-approximate': 'location',
  'display-capture': 'screen',
  'clipboard-read': 'clipboard',
  'deprecated-sync-clipboard-read': 'clipboard',
};

const HARMLESS = new Set([
  'fullscreen', 'automatic-fullscreen', 'pointerLock', 'keyboardLock', 'clipboard-sanitized-write', 'screen-wake-lock',
  'system-wake-lock', 'background-sync', 'background-fetch', 'persistent-storage', 'storage-access',
  'top-level-storage-access', 'mediaKeySystem', 'speaker-selection',
]);

const WORDS = {
  notifications: 'show notifications',
  microphone: 'use your microphone',
  camera: 'use your camera',
  screen: 'share your screen',
  location: 'know your location',
  clipboard: 'read your clipboard',
};

// Applies the app's permission settings. Anything not listed above is refused.
// `getApp` returns the current definition, `save` stores an answer, and `asApp`
// runs a function under the app's own desktop identity.
function apply(session, { getApp, learned, save, asApp }) {
  const asking = new Map();

  const ask = (window, keys) => {
    const id = keys.join();
    if (!asking.has(id)) {
      asking.set(id, dialog.showMessageBox(window, {
        type: 'question',
        message: `Let ${getApp().name} ${keys.map((k) => WORDS[k]).join(' and ')}?`,
        detail: 'Casement remembers your answer. You can change it on the app’s page there.',
        buttons: ['Block', 'Allow'],
        defaultId: 1,
        cancelId: 0,
        noLink: true,
      }).then(({ response }) => {
        save(Object.fromEntries(keys.map((k) => [k, response === 1 ? 'allow' : 'block'])));
        return response === 1;
      }).finally(() => asking.delete(id)));
    }
    return asking.get(id);
  };

  const keysFor = (permission, types) => {
    if (permission !== 'media') return SETTING[permission] ? [SETTING[permission]] : null;
    const keys = [];
    if (types.includes('audio')) keys.push('microphone');
    if (types.includes('video')) keys.push('camera');
    return keys.length ? keys : ['microphone', 'camera'];
  };

  session.setPermissionCheckHandler((_contents, permission, origin, details) => {
    if (!inScope(getApp(), origin, learned())) return false;
    if (HARMLESS.has(permission)) return true;
    const keys = keysFor(permission, [details.mediaType]);
    return Boolean(keys) && keys.every((k) => getApp().permissions[k] === 'allow');
  });

  session.setPermissionRequestHandler((contents, permission, callback, details) => {
    const { BrowserWindow, shell } = require('electron');
    const window = BrowserWindow.fromWebContents(contents);
    if (!inScope(getApp(), details.requestingUrl, learned())) return callback(false);
    if (HARMLESS.has(permission)) return callback(true);
    if (permission === 'openExternal') {
      callback(false);
      return openOther(window, details.externalURL, getApp().name, shell);
    }
    const keys = keysFor(permission, details.mediaTypes || []);
    if (!keys) return callback(false);
    const values = keys.map((k) => getApp().permissions[k]);
    if (values.includes('block')) return callback(false);
    const unanswered = keys.filter((_, i) => values[i] === 'ask');
    // A notification is shown during this call, under whatever identity is set then.
    const answer = (allowed) => asApp(() => callback(allowed));
    if (!unanswered.length) return answer(true);
    ask(window, unanswered).then(answer, () => callback(false));
  });
}

// Links such as mailto: or zoommtg: that start another program.
async function openOther(window, url, name, shell) {
  if (/^(mailto|tel):/i.test(url || '')) return shell.openExternal(url);
  if (!url || /^(javascript|data|file|vbscript|blob|chrome|about):/i.test(url)) return;
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    message: `Let ${name} open another program?`,
    detail: url.slice(0, 300),
    buttons: ['Cancel', 'Open'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  if (response === 1) shell.openExternal(url);
}

module.exports = { apply };
