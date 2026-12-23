// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
picker.list().then((sources) => {
  document.getElementById('sources').append(...sources.map((source) => {
    const button = document.createElement('button');
    const image = new Image();
    image.src = source.image;
    image.alt = '';
    const name = document.createElement('span');
    name.textContent = source.name;
    button.append(image, name);
    button.onclick = () => picker.choose(source.id);
    return button;
  }));
});
addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
