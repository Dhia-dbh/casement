// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// Which apps are messaging apps. The list ships with Casement, and a newer one is
// fetched once a day from the project's repository.
const fs = require('node:fs');
const path = require('node:path');
const paths = require('./paths');
const { readJson, writeJson } = require('./files');

const SOURCE = process.env.CASEMENT_MESSAGING_LIST || 'https://raw.githubusercontent.com/Dhia-dbh/casement/main/data/messaging.json';
const DAY = 24 * 60 * 60 * 1000;
const SITE = /^([a-z0-9-]+\.)+[a-z][a-z0-9-]*(\/[\w./-]*)?$/;

// The list comes from the internet, so anything unexpected rejects all of it.
function valid(list) {
  return /^\d{4}-\d{2}-\d{2}$/.test(list?.updated) && Array.isArray(list.apps) && list.apps.length <= 2000
    && list.apps.every((a) => typeof a?.name === 'string' && a.name && Array.isArray(a.sites) && a.sites.every((s) => SITE.test(s)));
}

let cached;
function current() {
  if (cached) return cached;
  const bundled = readJson(path.join(paths.code, 'data/messaging.json'));
  const fetched = readJson(paths.messagingList);
  cached = valid(fetched) && fetched.updated >= bundled.updated ? fetched : bundled;
  return cached;
}

function matches(site, url) {
  const [domain, ...rest] = site.split('/');
  const folder = rest.length ? `/${rest.join('/')}` : '';
  const { hostname, pathname } = new URL(url);
  return (hostname === domain || hostname.endsWith(`.${domain}`))
    && (!folder || pathname === folder || pathname.startsWith(`${folder}/`));
}

function isMessaging({ name, url }) {
  const wanted = name.trim().toLowerCase();
  return current().apps.some((a) => a.name.toLowerCase() === wanted || a.sites.some((s) => matches(s, url)));
}

// The person's own choice wins over the list.
const staysAwake = (app) => (app.settings.alwaysOn === 'auto' ? isMessaging(app) : app.settings.alwaysOn === 'on');

const age = () => Date.now() - (fs.statSync(paths.messagingList, { throwIfNoEntry: false })?.mtimeMs || 0);

async function refresh() {
  if (age() < DAY) return;
  try {
    const response = await fetch(SOURCE, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) return;
    const text = await response.text();
    const list = text.length < 1e6 && JSON.parse(text);
    if (!valid(list)) return;
    writeJson(paths.messagingList, list);
    cached = null;
  } catch { /* offline: the list we have still works */ }
}

module.exports = { isMessaging, staysAwake, refresh, valid };
