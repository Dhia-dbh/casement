// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
// The companion: a small window. Its panes are eyes, its blinds are eyelids, and
// the open sash is an arm. It looks where you point and dozes off like an idle app.

const IDLE = 9000;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const DRAWING = `
<svg viewBox="0 0 300 300" aria-hidden="true">
  <ellipse class="shadow" cx="140" cy="284" rx="96" ry="9"/>
  <g class="body">
    <path class="foot" d="M92 252v24h-18"/><path class="foot" d="M178 252v24h18"/>
    <rect class="frame" x="34" y="44" width="204" height="212" rx="34"/>
    <g class="eye"><rect class="pane" x="58" y="72" width="70" height="96" rx="12"/><g class="pupil"><circle cx="93" cy="120" r="19"/><circle class="glint" cx="100" cy="112" r="6"/></g><rect class="lid" x="56" y="70" width="74" height="100" rx="13"/></g>
    <g class="eye"><rect class="pane" x="144" y="72" width="70" height="96" rx="12"/><g class="pupil"><circle cx="179" cy="120" r="19"/><circle class="glint" cx="186" cy="112" r="6"/></g><rect class="lid" x="142" y="70" width="74" height="100" rx="13"/></g>
    <path class="mouth" d="M112 202q24 22 48 0"/>
    <g class="arm"><path class="sash" d="M238 84l46-20v150l-46-20z"/><path class="bar" d="M238 132l46-4v14l-46 4z"/></g>
  </g>
  <g class="zs"><path d="M222 40h20l-20 22h20"/><path d="M254 8h14l-14 16h14"/></g>
</svg>`;

export class Companion {
  readonly el: HTMLButtonElement;
  private timer = 0;

  constructor(place: Element) {
    this.el = document.createElement('button');
    this.el.type = 'button';
    this.el.className = 'companion';
    this.el.setAttribute('aria-label', 'Say hello to the Casement window');
    this.el.innerHTML = DRAWING;
    this.el.addEventListener('click', () => this.play('hop', 700));
    place.append(this.el);
    addEventListener('pointermove', (event) => this.look(event.clientX, event.clientY), { passive: true });
    for (const name of ['scroll', 'keydown', 'pointerdown']) addEventListener(name, () => this.wake(), { passive: true });
    this.wake();
    if (!calm.matches) this.blink();
  }

  look(x: number, y: number) {
    this.wake();
    const box = this.el.getBoundingClientRect();
    if (!box.width) return;
    const dx = x - (box.x + box.width * 0.45);
    const dy = y - (box.y + box.height * 0.4);
    const far = Math.hypot(dx, dy) || 1;
    const reach = Math.min(1, far / 220);
    this.el.style.setProperty('--x', `${(dx / far) * reach * 13}px`);
    this.el.style.setProperty('--y', `${(dy / far) * reach * 20}px`);
  }

  wake() {
    this.el.classList.remove('asleep');
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.el.classList.add('asleep'), IDLE);
  }

  wave() {
    this.play('waving', 1300);
  }

  private play(name: string, duration: number) {
    this.wake();
    this.el.classList.remove(name);
    void this.el.offsetWidth; // restarts the animation
    this.el.classList.add(name);
    setTimeout(() => this.el.classList.remove(name), duration);
  }

  private blink() {
    setTimeout(() => {
      this.el.classList.add('blinking');
      setTimeout(() => this.el.classList.remove('blinking'), 160);
      this.blink();
    }, 2600 + Math.random() * 3800);
  }
}
