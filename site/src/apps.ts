// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
// The websites the page knows, and how it reads one that somebody types. Icon shapes come from Simple Icons (CC0).
import known from './apps.json';

export interface App { id: string; name: string; host: string; color: string; path?: string }

const table: Record<string, Omit<App, 'id'>> = known;
export const app = (id: string): App => ({ id, ...table[id] });

const colors = ['#c2410c', '#0b7285', '#2f6f3e', '#7a3e9d', '#1f5fd0', '#b4233c'];
let turn = 0;

export function read(text: string): App | undefined {
  let typed = text.trim().toLowerCase();
  if (!typed) return undefined;
  const named = Object.keys(table).find((id) => id === typed || table[id].name.toLowerCase() === typed);
  if (named) return app(named);
  if (/\s/.test(typed)) return undefined;
  if (!/[.:/]/.test(typed)) typed += '.com';
  let host: string;
  try {
    host = new URL(/^https?:\/\//.test(typed) ? typed : `https://${typed}`).hostname.replace(/^www\./, '');
  } catch { return undefined; }
  if (!/^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(host)) return undefined;
  const same = Object.keys(table).find((id) => {
    const own = table[id].host;
    return host === own || host.endsWith(`.${own}`) || (own.endsWith(`.${host}`) && host !== 'google.com');
  });
  if (same) return app(same);
  const parts = host.split('.');
  const second = parts.length > 2 && /^(co|com|org|gov|ac|net)$/.test(parts.at(-2)!) ? 3 : 2;
  const word = parts.at(-second)!;
  const name = word.length < 4 ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1, 20);
  return { id: host, name, host, color: colors[turn++ % colors.length] };
}

export function icon(a: App): HTMLElement {
  const box = document.createElement('span');
  box.className = 'icon';
  box.style.setProperty('--c', a.color);
  if (a.path) box.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${a.path}"/></svg>`;
  else box.textContent = a.name[0];
  return box;
}

// One arm of the Chrome icon, turned twice.
const arm = 'M24 24V13h19.050A22 22 0 0 0 4.95 13l9.520 16.5z';
export function chrome(): HTMLElement {
  const box = document.createElement('span');
  box.className = 'icon chrome';
  box.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" fill="#fff"/><path fill="#ea4335" d="${arm}"/><path fill="#fbbc04" d="${arm}" transform="rotate(120 24 24)"/><path fill="#34a853" d="${arm}" transform="rotate(240 24 24)"/><circle cx="24" cy="24" r="11" fill="#fff"/><circle cx="24" cy="24" r="8.7" fill="#4285f4"/></svg>`;
  return box;
}
