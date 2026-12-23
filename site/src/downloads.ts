// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
import { version } from '../../package.json';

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

interface Hints { getHighEntropyValues(hints: string[]): Promise<{ architecture?: string }> }

// Phones get no suggestion. Browsers do not reveal the chip of a Mac reliably, so newer ones are assumed.
export async function suggested(): Promise<Download | undefined> {
  const agent = navigator.userAgent;
  if (/Android|iPhone|iPad|Mobile/.test(agent)) return undefined;
  const system = /Windows/.test(agent) ? 'windows' : /Mac/.test(agent) ? 'mac' : /Linux|X11/.test(agent) ? 'linux' : '';
  const hints = (navigator as Navigator & { userAgentData?: Hints }).userAgentData;
  const told = await hints?.getHighEntropyValues(['architecture']).catch(() => undefined);
  const arm = told?.architecture ? told.architecture === 'arm' : system === 'mac' || /aarch64|ARM64/i.test(agent);
  return downloads.find((d) => d.system === system && d.chip === (arm ? 'arm64' : 'x64'));
}
