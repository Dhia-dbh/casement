// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
// A website in a browser. Take the browser away and an app is left.
import { icon, type App } from './apps';

export const element = <T extends HTMLElement>(html: string): T => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild as T; };
export const stroke = (d: string) => `<svg class="line" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
export const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const controls = `<span class="controls">${stroke('M3 8h10')}${stroke('M3.5 3.5h9v9h-9z')}${stroke('M3.5 3.5l9 9M12.500 3.5l-9 9')}</span>`;
export const plus = `<span class="plus">${stroke('M8 3v10M3 8h10')}</span>`;
export const toolbar = `<div class="toolbar">${stroke('M13 8H3M7.500 3.5L3 8l4.500 4.5')}${stroke('M3 8h10M8.500 3.5L13 8l-4.5 4.5')}${stroke('M13 8a5 5 0 1 1-1.6-3.7M13 2.5V5h-2.5')}<span class="address">${stroke('M4.500 7V5a3.500 3.5 0 0 1 7 0v2M3.500 7h9v6h-9z')}<b></b></span></div>`;

const kinds: Record<string, string> = { whatsapp: 'chat', messenger: 'chat', telegram: 'chat', discord: 'chat', gmail: 'mail', paypal: 'mail', spotify: 'play', youtube: 'play', netflix: 'play', soundcloud: 'play', twitch: 'play', tiktok: 'play', instagram: 'play', googlecalendar: 'days', googlemaps: 'map', uber: 'map', strava: 'map', airbnb: 'map' };
const screens: Record<string, string> = {
  chat: '<i style="width:58%"></i><i class="me" style="width:44%"></i><i style="width:36%"></i><i class="me" style="width:62%"></i>',
  mail: '<p><b></b><i></i></p>'.repeat(4),
  play: '<div><svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg></div><i style="width:46%"></i>',
  days: Array.from({ length: 21 }, (_, i) => `<i${[4, 9, 10, 17].includes(i) ? ' class="on"' : ''}></i>`).join(''),
  map: '<div><svg viewBox="0 0 24 24"><path d="M12 1.5a7.500 7.5 0 0 1 7.5 7.5c0 5.6-7.5 13.5-7.5 13.5S4.500 14.6 4.5 9A7.500 7.5 0 0 1 12 1.5z"/></svg></div>',
  page: '<b></b><i style="width:92%"></i><i style="width:78%"></i><i style="width:86%"></i><div></div>',
};

export function shell(a: App, inBrowser: boolean): HTMLElement {
  const kind = kinds[a.id] ?? 'page';
  const box = element(`<div class="shell"><div class="bar"><span class="name"></span>${controls}</div><div class="screen ${kind}">${screens[kind]}</div></div>`);
  box.style.setProperty('--c', a.color); box.dataset.app = a.id;
  box.querySelector('.bar')!.prepend(icon(a)); box.querySelector('.name')!.textContent = a.name;
  if (inBrowser) {
    const browser = element(`<div class="browser"><div class="strip"><div class="tabs"><span class="tab active"><span></span></span></div>${plus}${controls}</div>${toolbar}</div>`), tab = browser.querySelector('.tab')!;
    tab.prepend(icon(a)); tab.querySelector('span:last-child')!.textContent = a.name; browser.querySelector('b')!.textContent = a.host;
    box.append(browser);
  }
  return box;
}

/** The browser comes loose and drops off the page. */
export async function unwrap(box: HTMLElement): Promise<void> {
  const browser = box.querySelector<HTMLElement>('.browser'); if (!browser) return;
  if (!calm.matches) {
    box.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.04)', offset: .3 }, { transform: 'scale(1)' }], { duration: 600, easing: 'ease-out' });
    await browser.animate([{ transform: 'none' }, { transform: 'translateY(-16px) rotate(-3deg)', offset: .28, easing: 'cubic-bezier(.5, 0, .9, .5)' }, { transform: 'translateY(900px) rotate(16deg)' }], { duration: 950, easing: 'ease-out' }).finished.catch(() => undefined);
  }
  browser.remove();
}

/** Shrinks a window into its icon. */
export async function stow(box: HTMLElement, into?: Element | null): Promise<void> {
  if (into && !calm.matches && box.isConnected) {
    const from = box.getBoundingClientRect(), to = into.getBoundingClientRect();
    box.style.zIndex = '8';
    await box.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${to.left + to.width / 2 - from.left - from.width / 2}px, ${to.top + to.height / 2 - from.top - from.height / 2}px) scale(${to.width / from.width})`, opacity: .2 }], { duration: 420, easing: 'cubic-bezier(.5, 0, .3, 1)' }).finished.catch(() => undefined);
  }
  box.remove();
}
