// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { execFile, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const paths = require('./paths');
const { readJson, writeJson, freeSpace } = require('./files');
const processes = require('./processes');
const { WINDOWS, MAC, LINUX, engineIn } = require('./platform');

const run = promisify(execFile);
const REGISTRY = process.env.CASEMENT_NPM_REGISTRY || 'https://registry.npmjs.org';
const MIRROR = process.env.CASEMENT_ELECTRON_MIRROR || 'https://github.com/electron/electron/releases/download';
const DAY = 24 * 60 * 60 * 1000;
const KEEP_PREVIOUS = 7 * DAY; // an engine takes about 280 MB
// Windows has its own tar, which also reads zip files. Another one may come first in PATH.
const TAR = WINDOWS ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/tar.exe') : 'tar';
const VERSION = /^\d+\.\d+\.\d+$/;

const state = () => readJson(paths.runtimeState, {});
const saveState = (patch) => writeJson(paths.runtimeState, { ...state(), ...patch });

function currentVersion() {
  try {
    return path.basename(fs.readlinkSync(paths.current));
  } catch {
    return null;
  }
}

function installed() {
  if (!fs.existsSync(paths.runtimes)) return [];
  return fs.readdirSync(paths.runtimes).filter((n) => VERSION.test(n)).sort(compare).map((version) => ({
    version,
    ...readJson(path.join(paths.runtimes, version, 'casement-runtime.json'), {}),
  }));
}

function compare(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`${new URL(url).hostname} answered with error ${response.status}.`);
  return response;
}

async function latestVersion() {
  const tags = await (await get(`${REGISTRY}/-/package/electron/dist-tags`)).json();
  if (!VERSION.test(tags.latest)) throw new Error('The npm registry sent an unexpected version number.');
  return tags.latest;
}

// The checksum comes from Electron's npm package and the engine from GitHub,
// so one tampered download is not enough to get a bad engine installed.
async function expectedHash(version, file, work) {
  const meta = await (await get(`${REGISTRY}/electron/${version}`)).json();
  const [algorithm, digest] = meta.dist.integrity.split(/-(.*)/s);
  const tarball = Buffer.from(await (await get(meta.dist.tarball)).arrayBuffer());
  if (algorithm !== 'sha512' || crypto.createHash('sha512').update(tarball).digest('base64') !== digest) {
    throw new Error('The checksum list failed verification.');
  }
  const tgz = path.join(work, 'electron.tgz');
  fs.writeFileSync(tgz, tarball);
  const { stdout } = await run(TAR, ['-xzOf', tgz, 'package/checksums.json']);
  const hash = JSON.parse(stdout)[file];
  if (!/^[0-9a-f]{64}$/.test(hash || '')) throw new Error(`Electron ${version} has no build for this computer.`);
  return hash;
}

async function download(url, file, onProgress) {
  const stall = new AbortController();
  let timer;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stall.abort(new Error('The download stopped responding.')), 60000);
  };
  alive();
  try {
    const response = await fetch(url, { signal: stall.signal });
    if (!response.ok) throw new Error(`The engine download failed with error ${response.status}.`);
    const total = Number(response.headers.get('content-length')) || 0;
    const hash = crypto.createHash('sha256');
    const out = fs.createWriteStream(file);
    let done = 0;
    for await (const chunk of response.body) {
      alive();
      hash.update(chunk);
      done += chunk.length;
      if (!out.write(chunk)) await new Promise((resolve) => out.once('drain', resolve));
      onProgress(total ? done / total : 0);
    }
    await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve())));
    return hash.digest('hex');
  } finally {
    clearTimeout(timer);
  }
}

// Runs the new engine before anything depends on it: first as plain Node, then,
// when a display is available, by opening a hidden window with this program's code.
async function selfTest(dir, profile) {
  const engine = engineIn(dir);
  const { stdout } = await run(engine, ['-p', 'JSON.stringify(process.versions)'], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    timeout: 30000,
  });
  const versions = JSON.parse(stdout);
  if (!LINUX || process.env.DISPLAY || process.env.WAYLAND_DISPLAY) {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    try {
      await run(engine, [paths.code, `--casement-selftest=${profile}`], { env, timeout: 45000 });
    } catch (error) {
      throw new Error(`The new engine did not start correctly (${error.killed ? 'timed out' : `exit code ${error.code}`}).`);
    }
  }
  return versions;
}

function activate(version) {
  if (!fs.existsSync(engineIn(path.join(paths.runtimes, version)))) throw new Error(`Engine ${version} is not installed.`);
  if (WINDOWS) {
    // A junction works without special rights, but cannot be replaced in one step.
    if (fs.lstatSync(paths.current, { throwIfNoEntry: false })) fs.unlinkSync(paths.current);
    return fs.symlinkSync(path.join(paths.runtimes, version), paths.current, 'junction');
  }
  const link = `${paths.current}.${process.pid}`;
  fs.rmSync(link, { force: true });
  fs.symlinkSync(path.join('runtimes', version), link);
  fs.renameSync(link, paths.current);
}

// Deletes engines except the given ones and any still in use.
function prune(keep) {
  const inUse = processes.enginesInUse(paths.root);
  for (const { version } of installed()) {
    if (!keep.includes(version) && !inUse.has(version)) {
      try {
        fs.rmSync(path.join(paths.runtimes, version), { recursive: true, force: true });
      } catch { /* Windows refuses while a program in it runs: the next update tries again */ }
    }
  }
}

async function unpack(zip, target) {
  if (LINUX) return run('unzip', ['-q', zip, '-d', target]);
  if (MAC) return run('/usr/bin/ditto', ['-x', '-k', zip, target]);
  fs.mkdirSync(target, { recursive: true });
  return run(TAR, ['-xf', zip, '-C', target]);
}

// Windows refuses to move a folder while any file in it is open, for example during a
// virus scan. Such files can still be read, so after some tries the engine is copied.
// Its program goes last: a folder without it does not count as an installed engine.
async function moveOrCopy(from, to, { tries = 20, pause = 250 } = {}) {
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      return fs.renameSync(from, to);
    } catch (error) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      if (attempt < tries) await new Promise((resolve) => { setTimeout(resolve, pause); });
    }
  }
  const program = engineIn(from);
  fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true, filter: (file) => path.resolve(file) !== path.resolve(program) });
  fs.copyFileSync(program, `${engineIn(to)}.new`);
  fs.renameSync(`${engineIn(to)}.new`, engineIn(to));
}

// Files that are still open stay behind, and the next update deletes them.
function clearDownloads() {
  for (const name of fs.readdirSync(paths.downloads).filter((n) => n.startsWith('update-'))) {
    try {
      fs.rmSync(path.join(paths.downloads, name), { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch { /* still open */ }
  }
}

async function install(version, onProgress = () => {}) {
  if (!VERSION.test(version)) throw new Error(`Not a version number: ${version}`);
  if (freeSpace(paths.root) < 700e6) throw new Error('The update needs 700 MB of free disk space.');
  const target = path.join(paths.runtimes, version);
  const file = `electron-v${version}-${process.platform}-${process.arch}.zip`;
  fs.mkdirSync(paths.downloads, { recursive: true });
  clearDownloads();
  const work = fs.mkdtempSync(path.join(paths.downloads, 'update-'));
  try {
    const expected = await expectedHash(version, file, work);
    const zip = path.join(work, file);
    const actual = await download(`${MIRROR}/v${version}/${file}`, zip, (p) => onProgress('downloading', p));
    if (actual !== expected) throw new Error('The engine download failed verification and was deleted.');
    onProgress('testing', 1);
    const staged = path.join(work, 'engine');
    await unpack(zip, staged);
    if (MAC) require('./shortcuts').brandEngine(staged);
    const versions = await selfTest(staged, path.join(work, 'profile'));
    writeJson(path.join(staged, 'casement-runtime.json'), {
      chrome: versions.chrome, node: versions.node, installedAt: Date.now(),
    });
    fs.mkdirSync(paths.runtimes, { recursive: true });
    fs.rmSync(target, { recursive: true, force: true });
    await moveOrCopy(staged, target);
  } finally {
    clearDownloads();
  }
}

function lock() {
  fs.mkdirSync(paths.root, { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(paths.updateLock, String(process.pid), { flag: 'wx' });
      return true;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (busy()) return false;
      fs.rmSync(paths.updateLock, { force: true });
    }
  }
  return false;
}

// Is an update running? A lock left by a process that died does not count.
function busy() {
  let pid;
  try {
    pid = Number(fs.readFileSync(paths.updateLock, 'utf8'));
  } catch {
    return false;
  }
  try {
    process.kill(pid, 0);
    if (!LINUX) return true;
    return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('cli.js');
  } catch {
    return false;
  }
}

// `auto` is the unattended run: it stays quiet and skips a version the user went back from.
async function update({ auto = false, log = () => {} } = {}) {
  if (!lock()) return { result: 'busy' };
  try {
    saveState({ phase: 'checking', progress: 0, error: null });
    const latest = await latestVersion();
    saveState({ latest, lastCheckedAt: Date.now() });
    const before = currentVersion();
    if (before && compare(latest, before) <= 0) {
      if (state().previous && Date.now() - state().updatedAt > KEEP_PREVIOUS) {
        saveState({ previous: null });
        prune([before]);
      }
      return { result: 'current', version: before };
    }
    if (auto && state().skipped === latest) return { result: 'skipped', version: latest };
    if (!fs.existsSync(engineIn(path.join(paths.runtimes, latest)))) {
      let shown = 0;
      await install(latest, (phase, progress) => {
        if (phase === 'downloading' && progress - shown < 0.01) return;
        shown = progress;
        saveState({ phase, progress });
        log(phase, progress);
      });
    }
    activate(latest);
    saveState({ previous: before, skipped: null, updatedAt: Date.now() });
    prune([latest, before]);
    return { result: 'updated', version: latest, before };
  } catch (error) {
    // Undici hides the useful part of network errors in `cause`.
    const message = error.message === 'fetch failed' ? 'Could not reach the update server.' : error.message;
    saveState({ error: message, lastCheckedAt: Date.now() });
    throw new Error(message);
  } finally {
    saveState({ phase: null, progress: 0 });
    fs.rmSync(paths.updateLock, { force: true });
  }
}

function goBack() {
  const { previous } = state();
  const current = currentVersion();
  if (!previous) throw new Error('There is no earlier engine to go back to.');
  activate(previous);
  saveState({ previous: null, skipped: current });
}

const due = () => Date.now() - (state().lastCheckedAt || 0) > DAY;

// Updates run in their own process, so closing a window does not interrupt them.
function startUpdate({ auto }) {
  spawn(engineIn(fs.realpathSync(paths.current)), [path.join(paths.code, 'src/cli.js'), 'update', ...(auto ? ['--auto'] : [])], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_USE_ENV_PROXY: '1', CASEMENT_HOME: paths.root },
  }).unref();
}

function status() {
  const s = state();
  const active = busy();
  return {
    current: currentVersion(),
    chrome: installed().find((r) => r.version === currentVersion())?.chrome || null,
    installed: installed(),
    previous: s.previous && fs.existsSync(path.join(paths.runtimes, s.previous)) ? s.previous : null,
    latest: s.latest || null,
    skipped: s.skipped || null,
    lastCheckedAt: s.lastCheckedAt || null,
    updatedAt: s.updatedAt || null,
    error: s.error || null,
    phase: active ? s.phase : null,
    progress: active ? s.progress : 0,
  };
}

module.exports = { moveOrCopy, compare, currentVersion, installed, install, activate, update, goBack, due, startUpdate, status, busy };
