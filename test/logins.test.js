// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readLogins, parseCsv } = require('../src/lib/csv');
const { Vault } = require('../src/lib/vault');

// Stands in for the system keyring.
const cipher = {
  encrypt: async (text) => Buffer.from(text).map((b) => b ^ 0x5a),
  decrypt: async (data) => Buffer.from(data.map((b) => b ^ 0x5a)).toString(),
};
const newVault = () => new Vault(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vault-')), 'vault.json'), cipher);

test('CSV fields may hold commas, quotes and line breaks', () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x,1","say ""hi""\nthere"\r\n'), [['a', 'b'], ['x,1', 'say "hi"\nthere']]);
});

test('exports of the common password managers are understood', () => {
  const exports_ = {
    chrome: 'name,url,username,password,note\nx,https://a.com/login,me,"p,w",\n',
    firefox: '"url","username","password","httpRealm","formActionOrigin","guid"\n"https://a.com","me","p,w",,"https://a.com","{1}"\n',
    bitwarden: 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,,login,x,,,0,https://a.com,me,"p,w",\n',
    onepassword: 'Title,Url,Username,Password,OTPAuth\nx,a.com,me,"p,w",\n',
    lastpass: 'url,username,password,totp,extra,name,grouping,fav\nhttps://a.com,me,"p,w",,,x,,0\n',
    keepass: '"Group","Title","Username","Password","URL","Notes"\n"Root","x","me","p,w","https://a.com",""\n',
    proton: 'type,name,url,email,username,password,note\nlogin,x,https://a.com/,me,,"p,w",\n',
  };
  for (const [from, text] of Object.entries(exports_)) {
    const { logins, skipped } = readLogins(text);
    assert.equal(skipped, 0, from);
    const [{ origin, host, username, password }] = logins;
    assert.deepEqual({ origin, host, username, password }, { origin: 'https://a.com', host: 'a.com', username: 'me', password: 'p,w' }, from);
  }
});

test('rows that are not website logins are counted as skipped', () => {
  const { logins, skipped } = readLogins('name,url,username,password\nx,android://abc@com.app/,me,pw\ny,https://b.com,me,\nz,https://c.com,me,pw\n');
  assert.deepEqual(logins.map((l) => l.host), ['c.com']);
  assert.equal(skipped, 2);
  assert.throws(() => readLogins('a,b\n1,2\n'), /no website and password columns/);
  assert.throws(() => readLogins(''), /empty/);
});

test('importing twice updates instead of duplicating, and the file is not plain text', async () => {
  const vault = newVault();
  const login = (password) => ({ origin: 'https://a.com', host: 'a.com', username: 'me', password, name: '' });
  assert.deepEqual(await vault.merge([login('hunter2')]), { added: 1, updated: 0, unchanged: 0 });
  assert.deepEqual(await vault.merge([login('hunter2')]), { added: 0, updated: 0, unchanged: 1 });
  assert.deepEqual(await vault.merge([login('hunter3')]), { added: 0, updated: 1, unchanged: 0 });
  const [entry] = await vault.list();
  assert.equal('password' in entry, false);
  assert.equal(await vault.reveal(entry.id), 'hunter3');
  assert.equal(fs.readFileSync(vault.file, 'utf8').includes('hunter'), false);
  assert.equal(fs.statSync(vault.file).mode & 0o777, 0o600);
});

test('logins are only offered to the site they belong to', async () => {
  const vault = newVault();
  const login = (origin, username) => ({ origin, host: new URL(origin).hostname, username, password: 'x', name: '' });
  await vault.merge([
    login('https://www.facebook.com', 'fb'), login('https://alice.github.io', 'alice'),
    login('https://shop.example.com', 'shop'), login('https://example.com', 'root'), login('http://router.lan', 'admin'),
  ]);
  const names = async (url) => (await vault.match(url)).map((l) => l.username);
  assert.deepEqual(await names('https://www.messenger.com/login'), ['fb']);
  assert.deepEqual(await names('https://mallory.github.io/'), []);
  assert.deepEqual(await names('https://shop.example.com/'), ['shop', 'root']);
  assert.deepEqual(await names('http://shop.example.com/'), []);
  assert.deepEqual(await names('http://router.lan/'), ['admin']);
  assert.deepEqual(await names('https://example.com.evil.com/'), []);
  assert.deepEqual(await names('about:blank'), []);
});
