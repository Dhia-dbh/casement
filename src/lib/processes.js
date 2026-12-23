// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { readJson } = require('./files');
const { LINUX } = require('./platform');

const read = (file) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};

// Memory one process adds to the system. Chromium hides the exact figure (PSS)
// for sandboxed processes, so those count their private and shared-memory pages.
function memoryOf(pid) {
  const pss = read(`/proc/${pid}/smaps_rollup`).match(/^Pss:\s+(\d+) kB/m);
  if (pss) return pss[1] * 1024;
  const status = read(`/proc/${pid}/status`);
  const field = (name) => Number(status.match(new RegExp(`^${name}:\\s+(\\d+) kB`, 'm'))?.[1] || 0);
  return (field('RssAnon') + field('RssShmem')) * 1024;
}

function snapshot() {
  const children = new Map();
  const all = [];
  for (const name of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    const stat = read(`/proc/${name}/stat`);
    if (!stat) continue;
    // The process name is in brackets and may contain spaces.
    const parent = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
    const pid = Number(name);
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(pid);
    all.push(pid);
  }
  return { children, all };
}

// The program a process runs, even if an update has since deleted the file.
function programOf(pid) {
  try {
    return fs.readlinkSync(`/proc/${pid}/exe`).replace(/ \(deleted\)$/, '');
  } catch {
    return '';
  }
}

function describe(pid, program, children) {
  const tree = [];
  const queue = [pid];
  while (queue.length) {
    const next = queue.pop();
    tree.push(next);
    queue.push(...(children.get(next) || []));
  }
  return {
    pid,
    processes: tree.length,
    memory: tree.reduce((sum, p) => sum + memoryOf(p), 0),
    startedAt: startTime(pid),
    version: path.basename(path.dirname(program)),
  };
}

let bootTime;
function startTime(pid) {
  bootTime ??= Number(read('/proc/stat').match(/^btime (\d+)/m)?.[1] || 0);
  const stat = read(`/proc/${pid}/stat`);
  const ticks = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]);
  return (bootTime + ticks / 100) * 1000;
}

// Finds main processes. `key(program, commandLine)` returns a name for the ones to report.
// Chromium rewrites its command line with spaces between arguments, so it is matched as text.
function find(key) {
  const { children, all } = snapshot();
  const found = new Map();
  for (const pid of all) {
    const program = programOf(pid);
    if (!program) continue;
    const commandLine = read(`/proc/${pid}/cmdline`).replaceAll('\0', ' ');
    if (commandLine.includes(' --type=')) continue;
    const name = key(program, commandLine);
    if (name && !found.has(name)) found.set(name, describe(pid, program, children));
  }
  return found;
}

function isAlive(pid) {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    return error.code === 'EPERM';
  }
}

// Engine versions of this installation that a process is using right now.
function enginesInUse(root) {
  if (!LINUX) {
    const running = host(root, path.join(root, 'running.json'));
    return new Set(running ? [running.version] : []);
  }
  const engines = path.join(root, 'runtimes') + path.sep;
  return new Set(find((program) => (program.startsWith(engines) ? path.basename(path.dirname(program)) : null)).keys());
}

// What the running Casement says about itself, or null if it is not running.
function host(root, stateFile) {
  const state = readJson(stateFile);
  if (!LINUX) return state && isAlive(state.pid) ? state : null;
  return state && programOf(state.pid).startsWith(path.join(root, 'runtimes') + path.sep) ? state : null;
}

module.exports = { isAlive, find, memoryOf, enginesInUse, host };
