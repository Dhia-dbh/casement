// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
import { downloads, nameOf, suggested } from './downloads';
import { Dog, measure } from './dog';
import { play } from './game';

play(document.querySelector<HTMLElement>('.hero')!);
document.querySelectorAll<HTMLElement>('[data-mb]').forEach(measure);

const last = document.querySelector<HTMLElement>('.last')!, dog = new Dog(last), button = last.querySelector('.button')!;
button.addEventListener('pointerenter', () => dog.cheer('Yes, that one!'));

const files = document.querySelector('.files')!;
for (const system of [...new Set(downloads.map((d) => d.system))]) {
  const mine = downloads.filter((d) => d.system === system), item = document.createElement('li'), name = document.createElement('b');
  name.textContent = nameOf(mine[0]); item.append(name);
  for (const d of mine) { const a = document.createElement('a'); a.href = d.url; a.textContent = d.label.replace(/^\w+(, | on )/, ''); a.ariaLabel = d.label; item.append(a); }
  files.append(item);
}

const others = document.querySelector<HTMLDetailsElement>('.others')!;
suggested().then((mine) => {
  if (!mine) { others.open = true; return; }
  document.querySelector('.chip')!.textContent = `For ${mine.label}`;
  for (const a of document.querySelectorAll<HTMLAnchorElement>('[data-download]')) { a.href = mine.url; const word = a.querySelector('[data-system]'); if (word) word.textContent = `for ${nameOf(mine)}`; }
});

// The arrow at the bottom leaves once somebody scrolls.
const more = document.querySelector<HTMLElement>('.more')!, scrolled = () => more.classList.toggle('gone', scrollY > 60);
addEventListener('scroll', scrolled, { passive: true }); scrolled();
