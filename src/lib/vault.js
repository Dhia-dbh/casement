// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const { readJson, writeJson } = require('./files');
const { sameAccount, parse } = require('./domains');

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

// Saved logins, encrypted as one block. `cipher` has async encrypt(text) -> Buffer
// and decrypt(Buffer) -> text; its key lives in the system keyring.
class Vault {
  constructor(file, cipher) {
    this.file = file;
    this.cipher = cipher;
  }

  async read() {
    if (!fs.existsSync(this.file)) return [];
    const stored = readJson(this.file);
    if (!stored?.data) throw new Error('The password file is damaged.');
    return JSON.parse(await this.cipher.decrypt(Buffer.from(stored.data, 'base64')));
  }

  async write(entries) {
    const data = await this.cipher.encrypt(JSON.stringify(entries));
    writeJson(this.file, { version: 1, data: data.toString('base64') });
  }

  // One entry per origin and username. A changed password replaces the old one.
  async merge(logins) {
    const entries = await this.read();
    const key = (e) => `${e.origin}\n${e.username}`;
    const known = new Map(entries.map((e) => [key(e), e]));
    const result = { added: 0, updated: 0, unchanged: 0 };
    for (const login of logins) {
      const old = known.get(key(login));
      if (!old) {
        const entry = { id: crypto.randomUUID(), ...login, updatedAt: Date.now() };
        entries.push(entry);
        known.set(key(entry), entry);
        result.added++;
      } else if (old.password !== login.password) {
        Object.assign(old, login, { updatedAt: Date.now() });
        result.updated++;
      } else result.unchanged++;
    }
    if (result.added || result.updated) await this.write(entries);
    return result;
  }

  // Everything except the passwords.
  async list() {
    return (await this.read()).map(({ password, ...rest }) => rest);
  }

  async reveal(id) {
    return (await this.read()).find((e) => e.id === id)?.password ?? null;
  }

  async remove(id) {
    await this.write((await this.read()).filter((e) => e.id !== id));
  }

  clear() {
    fs.rmSync(this.file, { force: true });
  }

  // Logins that may be offered on this page, best match first. Pages must use
  // HTTPS unless the login was saved for that exact http:// address.
  async match(pageUrl) {
    const page = parse(pageUrl);
    if (!page || !/^https?:$/.test(page.protocol)) return [];
    const secure = page.protocol === 'https:' || LOCAL.has(page.hostname);
    const rank = (e) => (e.origin === page.origin ? 0 : e.host === page.hostname ? 1 : 2);
    return (await this.read())
      .filter((e) => (secure ? sameAccount(e.host, page.hostname) : e.origin === page.origin))
      .sort((a, b) => rank(a) - rank(b) || a.username.localeCompare(b.username));
  }
}

module.exports = { Vault };
