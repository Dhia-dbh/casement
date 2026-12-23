// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'casement home-'));
process.env.XDG_DATA_HOME = path.join(home, 'share');
process.env.XDG_CONFIG_HOME = path.join(home, 'config');
delete process.env.CASEMENT_HOME;
const paths = require('../src/lib/paths');
paths.home = home;
const store = require('../src/lib/store');
const legacy = require('../src/lib/legacy');

const launcher = (app) => path.join(paths.desktopEntries, app.desktopFile);

test('creating an app writes a valid launcher', () => {
  const app = store.create({ name: 'Déjà "Vu" 100% $HOME', url: 'example.com', settings: { category: 'Chat' } });
  assert.equal(app.id, 'deja-vu-100-home');
  assert.equal(app.url, 'https://example.com/');
  const file = launcher(app);
  const content = fs.readFileSync(file, 'utf8');
  assert.match(content, /^StartupWMClass=app\.casement\.deja-vu-100-home$/m);
  assert.match(content, /^Categories=Network;InstantMessaging;$/m);
  try {
    execFileSync('desktop-file-validate', [file], { encoding: 'utf8' });
  } catch (error) {
    if (error.code !== 'ENOENT') assert.fail(error.stdout);
  }
  store.remove(app.id);
  assert.equal(fs.existsSync(file), false);
});

test('names are unique and ids never leave the apps folder', () => {
  store.create({ name: 'Same', url: 'https://a.com' });
  assert.throws(() => store.create({ name: 'same', url: 'https://b.com' }), /already have/);
  assert.throws(() => store.dirs('../../etc'), /valid app id/);
  assert.throws(() => store.create({ name: 'x', url: 'file:///etc/passwd' }), /web address/);
  assert.equal(store.create({ name: '微信', url: 'https://wx.qq.com' }).id, 'app');
  assert.equal(store.create({ name: '9GAG', url: 'https://9gag.com' }).id, 'app-9gag');
});

test('updates keep unrelated settings and drop unknown values', () => {
  const app = store.create({ name: 'Keep', url: 'https://a.com', settings: { zoom: 1.5 } });
  store.update(app.id, { permissions: { camera: 'allow', bogus: 'allow', location: 'maybe' }, settings: { autostart: true, evil: 1, extraDomains: ['https://X.com/a', '!!'] } });
  const next = store.get(app.id);
  assert.equal(next.settings.zoom, 1.5);
  assert.deepEqual(next.settings.extraDomains, ['x.com']);
  assert.equal('evil' in next.settings, false);
  assert.equal(next.permissions.camera, 'allow');
  assert.equal(next.permissions.location, 'ask');
  assert.equal('bogus' in next.permissions, false);
  const autostart = path.join(paths.autostart, app.desktopFile);
  assert.equal(fs.existsSync(autostart), true);
  store.update(app.id, { settings: { autostart: false } });
  assert.equal(fs.existsSync(autostart), false);
});

function nativefierBuild(name) {
  const dir = path.join(home, 'Applications/nativefier', `${name}-linux-x64`);
  const profile = path.join(paths.configHome, `${name.toLowerCase()}-nativefier-abc123`);
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  write(path.join(dir, 'resources/app/nativefier.json'), JSON.stringify({ name, targetUrl: 'https://chat.example/', electronVersionUsed: '25.7.0', buildDate: 1, zoom: 1.2, tray: 'false' }));
  write(path.join(dir, 'resources/app/package.json'), JSON.stringify({ name: `${name.toLowerCase()}-nativefier-abc123` }));
  fs.mkdirSync(profile, { recursive: true });
  const { DatabaseSync } = require('node:sqlite');
  const cookies = new DatabaseSync(path.join(profile, 'Cookies'));
  cookies.exec(`CREATE TABLE cookies (host_key TEXT, top_frame_site_key TEXT, name TEXT, value TEXT, encrypted_value BLOB, path TEXT,
    expires_utc INTEGER, is_secure INTEGER, is_httponly INTEGER, has_expires INTEGER, samesite INTEGER);
    INSERT INTO cookies VALUES ('.chat.example', '', 'sid', 'abc', x'', '/', 15000000000000000, 1, 1, 1, 0),
      ('chat.example', '', 'temporary', 'x', x'', '/', 0, 0, 0, 0, -1),
      ('chat.example', '', 'expired', 'x', x'', '/', 13000000000000000, 0, 0, 1, 1),
      ('chat.example', '', 'secret', '', x'763131', '/', 15000000000000000, 0, 0, 1, 1);`);
  cookies.close();
  write(path.join(profile, 'IndexedDB/https_chat/1.ldb'), 'messages');
  write(path.join(profile, 'Cache/big'), 'junk');
  write(path.join(profile, 'Service Worker/CacheStorage/big'), 'junk');
  write(path.join(profile, '.org.chromium.Chromium.abc'), 'junk');
  write(path.join(paths.desktopEntries, `${name.toLowerCase()}.desktop`), `[Desktop Entry]\nName=${name}\nExec=${dir.includes(' ') ? `"${dir}/${name}"` : `${dir}/${name}`}\nType=Application\n`);
  return { dir, profile };
}

test('importing a nativefier app copies its logins, not its caches, and changes nothing old', async () => {
  const { dir, profile } = nativefierBuild('Chatty');
  const oldLauncher = path.join(paths.desktopEntries, 'chatty.desktop');
  const before = fs.readFileSync(oldLauncher, 'utf8');
  const [found] = legacy.find();
  assert.equal(found.dir, dir);
  assert.equal(found.profile, profile);

  const app = await legacy.importApp(dir);
  const copy = store.dirs(app.id).profile;
  assert.deepEqual(fs.readdirSync(copy), ['IndexedDB']);
  assert.deepEqual(JSON.parse(fs.readFileSync(store.dirs(app.id).importedCookies)), [
    { name: 'sid', value: 'abc', domain: '.chat.example', hostOnly: false, path: '/', secure: true, httpOnly: true, sameSite: 'no_restriction', expirationDate: 15000000000000000 / 1e6 - 11644473600 },
    { name: 'temporary', value: 'x', domain: 'chat.example', hostOnly: true, path: '/', secure: false, httpOnly: false, sameSite: 'unspecified' },
  ]);
  assert.deepEqual(fs.readdirSync(store.dirs(app.id).dir).filter((n) => n.includes('tmp')), []);
  assert.equal(fs.readFileSync(path.join(copy, 'IndexedDB/https_chat/1.ldb'), 'utf8'), 'messages');
  assert.equal(store.get(app.id).settings.zoom, 1.2);
  assert.equal(fs.existsSync(path.join(profile, 'Cache/big')), true);
  assert.equal(app.desktopFile, 'chatty.desktop');
  assert.match(fs.readFileSync(oldLauncher, 'utf8'), /X-Casement-App=chatty/);

  store.update(app.id, { settings: { zoom: 1 } });
  store.remove(app.id);
  assert.equal(fs.readFileSync(oldLauncher, 'utf8'), before, 'the old launcher comes back');
});
