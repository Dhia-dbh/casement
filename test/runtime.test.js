// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

// A pretend npm registry and download server with tiny "engines" (shell scripts).
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'casement-runtime-'));
process.env.CASEMENT_HOME = path.join(root, 'casement');
delete process.env.DISPLAY;
delete process.env.WAYLAND_DISPLAY;
const site = { latest: '2.0.0', versions: {}, requests: [] };
let server;
let runtime;
let paths;

function publish(version, { works = true, tamper = false } = {}) {
  const dir = path.join(root, `build-${version}`);
  fs.mkdirSync(path.join(dir, 'package'), { recursive: true });
  const script = works ? `#!/bin/sh\necho '{"electron":"${version}","chrome":"${version}.9","node":"1"}'\n` : '#!/bin/sh\nexit 1\n';
  fs.writeFileSync(path.join(dir, 'electron'), script, { mode: 0o755 });
  const file = `electron-v${version}-linux-${process.arch}.zip`;
  execFileSync('python3', ['-I', '-c', `
import sys, zipfile
info = zipfile.ZipInfo('electron'); info.external_attr = 0o755 << 16
with zipfile.ZipFile(sys.argv[2], 'w') as z: z.writestr(info, open(sys.argv[1]).read())`, path.join(dir, 'electron'), path.join(dir, file)]);
  const zip = fs.readFileSync(path.join(dir, file));
  const hash = crypto.createHash('sha256').update(zip).digest('hex');
  fs.writeFileSync(path.join(dir, 'package/checksums.json'), JSON.stringify({ [file]: tamper ? 'a'.repeat(64) : hash }));
  execFileSync('tar', ['-czf', path.join(dir, 'e.tgz'), '-C', dir, 'package']);
  const tarball = fs.readFileSync(path.join(dir, 'e.tgz'));
  site.versions[version] = { zip, file, tarball, integrity: `sha512-${crypto.createHash('sha512').update(tarball).digest('base64')}` };
}

before(async () => {
  server = http.createServer((request, response) => {
    site.requests.push(request.url);
    const version = request.url.match(/\d+\.\d+\.\d+/)?.[0];
    const found = site.versions[version];
    if (request.url === '/-/package/electron/dist-tags') return response.end(JSON.stringify({ latest: site.latest }));
    if (!found) return response.writeHead(404).end();
    if (request.url === `/electron/${version}`) {
      return response.end(JSON.stringify({ dist: { integrity: found.integrity, tarball: `http://localhost:${server.address().port}/t/${version}` } }));
    }
    if (request.url === `/t/${version}`) return response.end(found.tarball);
    if (request.url === `/dl/v${version}/${found.file}`) return response.writeHead(200, { 'content-length': found.zip.length }).end(found.zip);
    response.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://localhost:${server.address().port}`;
  process.env.CASEMENT_NPM_REGISTRY = base;
  process.env.CASEMENT_ELECTRON_MIRROR = `${base}/dl`;
  runtime = require('../src/lib/runtime');
  paths = require('../src/lib/paths');
});
after(() => {
  server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test('installs, updates, keeps one earlier engine and goes back', async () => {
  for (const v of ['2.0.0', '2.0.1', '10.0.0']) publish(v);
  assert.equal((await runtime.update()).result, 'updated');
  assert.equal(runtime.currentVersion(), '2.0.0');
  assert.equal(runtime.status().chrome, '2.0.0.9');
  assert.equal((await runtime.update()).result, 'current');

  site.latest = '2.0.1';
  await runtime.update();
  site.latest = '10.0.0';
  await runtime.update();
  assert.equal(runtime.currentVersion(), '10.0.0');
  assert.deepEqual(runtime.installed().map((r) => r.version), ['2.0.1', '10.0.0']);
  assert.equal(fs.readdirSync(paths.downloads).length, 0);

  runtime.goBack();
  assert.equal(runtime.currentVersion(), '2.0.1');
  assert.equal((await runtime.update({ auto: true })).result, 'skipped');
  assert.equal(runtime.currentVersion(), '2.0.1');
  assert.equal((await runtime.update()).result, 'updated', 'asking for it explicitly installs it again');
});

test('a tampered download or a broken engine never replaces the working one', async () => {
  const working = runtime.currentVersion();
  publish('11.0.0', { tamper: true });
  site.latest = '11.0.0';
  await assert.rejects(runtime.update(), /failed verification/);
  publish('12.0.0', { works: false });
  site.latest = '12.0.0';
  await assert.rejects(runtime.update());
  assert.equal(runtime.currentVersion(), working);
  assert.match(runtime.status().error, /./);
  assert.equal(fs.existsSync(path.join(paths.runtimes, '12.0.0')), false);
  assert.equal(fs.readdirSync(paths.downloads).length, 0);
});

test('an interrupted update does not block the next one', async () => {
  fs.writeFileSync(paths.updateLock, '999999999');
  site.latest = '2.0.0';
  assert.equal((await runtime.update()).result, 'current');
  assert.equal(fs.existsSync(paths.updateLock), false);
});

test('an engine that Windows refuses to move is copied, and its leftovers go later', async (t) => {
  site.latest = '12.0.0';
  publish('12.0.0');
  const rename = fs.renameSync;
  const remove = fs.rmSync;
  let refused = 0;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (path.basename(from) !== 'engine') return rename(from, to);
    refused += 1;
    throw Object.assign(new Error('locked'), { code: 'EPERM' });
  });
  t.mock.method(fs, 'rmSync', (target, options) => {
    if (path.basename(target).startsWith('update-')) throw Object.assign(new Error('locked'), { code: 'EPERM' });
    return remove(target, options);
  });
  assert.equal((await runtime.update()).result, 'updated');
  assert.equal(refused, 20);
  assert.equal(runtime.currentVersion(), '12.0.0');
  const engine = path.join(paths.runtimes, '12.0.0');
  assert.match(execFileSync(path.join(engine, 'electron'), { encoding: 'utf8' }), /12\.0\.0/);
  assert.ok(fs.existsSync(path.join(engine, 'casement-runtime.json')));
  assert.equal(fs.readdirSync(paths.downloads).length, 1);

  t.mock.restoreAll();
  site.latest = '13.0.0';
  publish('13.0.0');
  assert.equal((await runtime.update()).result, 'updated');
  assert.deepEqual(fs.readdirSync(paths.downloads), []);
});
