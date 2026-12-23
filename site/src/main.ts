// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
import '@fontsource-variable/gabarito';
import '@fontsource-variable/figtree';
import { Companion } from './companion';
import { downloads, nameOf, suggested } from './downloads';

const all = <T extends Element>(selector: string) => [...document.querySelectorAll<T>(selector)];
const one = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;

// Downloads
one('.files').append(...downloads.map((d) => {
  const item = document.createElement('li');
  const link = Object.assign(document.createElement('a'), { href: d.url, textContent: d.label });
  item.append(link);
  return item;
}));
const buttons = all<HTMLAnchorElement>('[data-download]');
void suggested().then((d) => {
  if (!d) return;
  for (const button of buttons) {
    button.href = d.url;
    button.textContent = `Download for ${nameOf(d)}`;
  }
});

// Companions: a large one in the hero, and a small one that comes along while you scroll.
const large = new Companion(one('[data-companion=large]'));
const small = new Companion(one('[data-companion=small]'));
for (const button of buttons) {
  for (const name of ['pointerenter', 'focus']) button.addEventListener(name, () => { large.wave(); small.wave(); });
}

const dock = one<HTMLElement>('.dock');
const bubble = one<HTMLElement>('.dock p');
new IntersectionObserver(([entry]) => { dock.hidden = entry.isIntersecting; }).observe(large.el);
let hush = 0;
const sections = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    const line = (target as HTMLElement).dataset.say!;
    if (!isIntersecting || bubble.textContent === line) continue;
    bubble.textContent = line;
    bubble.classList.remove('quiet');
    clearTimeout(hush);
    hush = window.setTimeout(() => bubble.classList.add('quiet'), 4500);
    small.wave();
  }
}, { rootMargin: '-45% 0px -45% 0px' });
for (const section of all('[data-say]')) sections.observe(section);

// One engine or three
const house = one<HTMLElement>('.house');
for (const button of all<HTMLButtonElement>('[data-mode]')) {
  button.addEventListener('click', () => {
    house.dataset.house = button.dataset.mode;
    for (const other of all('[data-mode]')) other.setAttribute('aria-pressed', String(other === button));
  });
}
