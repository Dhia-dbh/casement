// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// Write to a temporary file, then rename, so a crash never leaves half a file.
function writeAtomic(file, content, mode = 0o600) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, content, { mode });
  fs.renameSync(temp, file);
}

const writeJson = (file, value) => writeAtomic(file, JSON.stringify(value, null, 2) + '\n');

// Disk space really used by a folder, in bytes.
async function diskUsage(target, skip = () => false) {
  let stat;
  try {
    stat = await fs.promises.lstat(target);
  } catch {
    return 0;
  }
  let total = stat.blocks ? stat.blocks * 512 : stat.size; // Windows does not count blocks
  if (!stat.isDirectory()) return total;
  const names = await fs.promises.readdir(target).catch(() => []);
  for (const name of names) {
    const child = path.join(target, name);
    if (!skip(child)) total += await diskUsage(child, skip);
  }
  return total;
}

function freeSpace(target) {
  let dir = target;
  while (!fs.existsSync(dir)) dir = path.dirname(dir);
  const stat = fs.statfsSync(dir);
  return stat.bavail * stat.bsize;
}

module.exports = { readJson, writeJson, writeAtomic, diskUsage, freeSpace };
