// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';

// RFC 4180 parser: quoted fields may hold commas, line breaks and doubled quotes.
function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const firstLine = text.slice(0, text.search(/[\r\n]|$/));
  const count = (c) => firstLine.split(c).length;
  const delimiter = [',', ';', '\t'].reduce((best, c) => (count(c) > count(best) ? c : best), ',');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const endRow = () => {
    row.push(field);
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
    field = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[++i];
      else quoted = false;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n') endRow();
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length) endRow();
  return rows;
}

// Column names used by Chrome, Edge, Brave, Firefox, Safari, Bitwarden,
// 1Password, LastPass, KeePassXC, Dashlane and Proton Pass.
const COLUMNS = {
  url: ['url', 'login_uri', 'website', 'web site', 'login url', 'urls'],
  username: ['username', 'login_username', 'user name', 'login', 'login name', 'email'],
  password: ['password', 'login_password'],
  name: ['name', 'title', 'account'],
};

// Returns { logins, skipped }. Rows without a web address or a password are skipped.
function readLogins(text) {
  const [header, ...rows] = parseCsv(text);
  if (!header) throw new Error('The file is empty.');
  const names = header.map((h) => h.trim().toLowerCase());
  const columns = (key) => COLUMNS[key].map((n) => names.indexOf(n)).filter((i) => i >= 0);
  const urls = columns('url');
  const passwords = columns('password');
  if (!urls.length || !passwords.length) {
    throw new Error('This CSV has no website and password columns. Export it from your browser or password manager and try again.');
  }
  // Take the first column that has a value, so an empty "username" falls back to "email".
  const pick = (row, indexes) => indexes.map((i) => row[i] ?? '').find((v) => v !== '') ?? '';
  const logins = [];
  let skipped = 0;
  for (const row of rows) {
    const password = pick(row, passwords);
    let found = 0;
    for (const part of pick(row, urls).split(/[\s,]+/)) {
      if (!part || !password) continue;
      let parsed;
      try {
        parsed = new URL(part.includes('://') ? part : `https://${part}`);
      } catch {
        continue;
      }
      if (!/^https?:$/.test(parsed.protocol)) continue;
      logins.push({
        origin: parsed.origin,
        host: parsed.hostname,
        username: pick(row, columns('username')),
        password,
        name: pick(row, columns('name')),
      });
      found++;
    }
    if (!found) skipped++;
  }
  return { logins, skipped };
}

module.exports = { parseCsv, readLogins };
