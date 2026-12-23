// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const { readJson } = require('../lib/files');

// Many sites sign you in with a cookie that a browser forgets on exit. This gives
// those cookies an end date, so the login is still there the next time.
const KEEP_FOR = 90 * 24 * 60 * 60;

// Stores a cookie with its own end date, or a new one if it has none.
async function keep(cookies, cookie) {
  const { name, value, domain, hostOnly, path, secure, httpOnly, sameSite, expirationDate } = cookie;
  await cookies.set({
    url: `http${secure ? 's' : ''}://${domain.replace(/^\./, '')}${path}`,
    name,
    value,
    path,
    secure,
    httpOnly,
    sameSite,
    ...(hostOnly ? {} : { domain }),
    expirationDate: expirationDate || Date.now() / 1000 + KEEP_FOR,
  }).catch(() => {}); // A cookie the engine refuses to store again just stays temporary.
}

function keepSignedIn(session, enabled) {
  const { cookies } = session;
  cookies.on('changed', (_event, cookie, _cause, removed) => {
    if (!removed && cookie.session && enabled()) keep(cookies, cookie);
  });
  return async function beforeQuit() {
    if (enabled()) await Promise.all((await cookies.get({ session: true })).map((c) => keep(cookies, c)));
    await cookies.flushStore();
  };
}

// Cookies brought over from a nativefier app. The file goes once they are stored.
async function addImported(session, file) {
  const imported = readJson(file);
  if (!imported) return;
  await Promise.all(imported.map((cookie) => keep(session.cookies, cookie)));
  await session.cookies.flushStore();
  fs.rmSync(file);
}

module.exports = { keepSignedIn, addImported };
