// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
// Works out the system and the processor from what a browser gives away.

export interface Clues { agent: string; architecture?: string; gpu?: string; astc?: boolean; touch?: number }
export interface Computer { system: 'windows' | 'mac' | 'linux'; chip: 'x64' | 'arm64' }

export function computer({ agent, architecture, gpu = '', astc = false, touch = 0 }: Clues): Computer | undefined {
  if (/Android|iPhone|iPad|Mobile|CrOS/.test(agent)) return undefined;
  const system = /Windows/.test(agent) ? 'windows' : /Mac/.test(agent) ? 'mac' : /Linux|X11/.test(agent) ? 'linux' : undefined;
  // An iPad says it is a Mac, but no Mac has a touch screen.
  if (!system || (system === 'mac' && touch > 1)) return undefined;
  let arm: boolean;
  if (architecture) arm = architecture === 'arm';
  else if (/aarch64|arm64/i.test(agent)) arm = true;
  else if (system === 'mac') arm = /Apple M\d/.test(gpu) || astc || !/Intel|AMD|Radeon|NVIDIA/i.test(gpu);
  else arm = system === 'windows' && /Adreno|Qualcomm|Snapdragon/i.test(gpu);
  return { system, chip: arm ? 'arm64' : 'x64' };
}

interface Hints { getHighEntropyValues(hints: string[]): Promise<{ architecture?: string }> }

export async function clues(): Promise<Clues> {
  // Chromium browsers simply tell. For the others the graphics chip gives it away.
  const hints = (navigator as Navigator & { userAgentData?: Hints }).userAgentData;
  const told = await hints?.getHighEntropyValues(['architecture']).catch(() => undefined);
  const found: Clues = { agent: navigator.userAgent, architecture: told?.architecture, touch: navigator.maxTouchPoints };
  if (found.architecture) return found;
  const gl = document.createElement('canvas').getContext('webgl');
  if (gl) {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    found.gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    found.astc = gl.getSupportedExtensions()?.includes('WEBGL_compressed_texture_astc');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return found;
}
