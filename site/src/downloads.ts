// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
import { version } from '../../package.json';
import { clues, computer } from './chip';

export interface Download { system: string; chip: string; label: string; url: string }

const file = (system: string, chip: string, ending: string, label: string): Download => ({
  system, chip, label, url: `https://github.com/Dhia-dbh/casement/releases/download/v${version}/Casement-${version}-${system}-${chip}.${ending}`,
});

export const downloads = [
  file('windows', 'x64', 'exe', 'Windows, Intel or AMD'),
  file('windows', 'arm64', 'exe', 'Windows on ARM'),
  file('mac', 'arm64', 'dmg', 'Mac, Apple chip'),
  file('mac', 'x64', 'dmg', 'Mac, Intel chip'),
  file('linux', 'x64', 'run', 'Linux, Intel or AMD'),
  file('linux', 'arm64', 'run', 'Linux on ARM'),
];

const names: Record<string, string> = { windows: 'Windows', mac: 'Mac', linux: 'Linux' };
export const nameOf = (d: Download) => names[d.system];

/** The installer for this computer. Phones get no suggestion. */
export async function suggested(): Promise<Download | undefined> {
  const mine = computer(await clues());
  return mine && downloads.find((d) => d.system === mine.system && d.chip === mine.chip);
}
