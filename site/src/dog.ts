// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
// The sausage dog. Hips, chest and head are three points on springs, so he stretches between them.

const coat = '#8f4018', shade = '#5c250b', ink = '#1d0d05';
const head = `<ellipse rx="42" ry="36" fill="currentColor"/><path d="M8-20C46-20 96-8 100 8c2 14-20 20-50 22C20 34 0 30-4 12z" fill="currentColor"/><path d="M34 14c22 2 46 0 64-8 6 16-20 24-48 25-16 1-26-6-16-17z" fill="#f0a75a"/><ellipse cx="97" cy="1" rx="13" ry="11" fill="${ink}"/><circle class="ring" cx="97" cy="1" r="21"/><path d="M52 24q18 6 34-3" stroke="${ink}" stroke-width="4" fill="none" stroke-linecap="round"/><g data-part="eye"><circle cx="26" cy="-9" r="9.5" fill="${ink}"/><circle cx="29" cy="-12" r="3.2" fill="#fff"/></g><path data-part="lid" d="M16-8q10 8 20 0" stroke="${ink}" stroke-width="5" fill="none" stroke-linecap="round" visibility="hidden"/><path data-part="ear" transform="translate(0 0)" d="M-12-28C-44-30-56 14-46 44c5 15 26 13 30-3C-11 20 6-8-12-28z" fill="${shade}"/>`;
const limb = (part: string, color: string, width: number, more = '') => `<path data-part="${part}" stroke="${color}" stroke-width="${width}" ${more}/>`;
const drawing = `<g fill="none" stroke-linecap="round">${limb('tail', '#7a3413', 17)}${limb('hind2', shade, 25)}${limb('fore2', shade, 25)}${limb('body', coat, 90, 'data-grab="back"')}${limb('hind1', coat, 27)}${limb('fore1', coat, 27)}${limb('neck', coat, 70, 'data-grab="head"')}${limb('collar', '#c9f04b', 13)}</g><g data-part="air"/><g data-part="head" data-grab="head" color="${coat}">${head}</g>`;

type Part = 'tail' | 'hind1' | 'hind2' | 'fore1' | 'fore2' | 'body' | 'neck' | 'collar' | 'head' | 'eye' | 'lid' | 'ear' | 'air';
type Parts = Record<Part, SVGElement>;
interface Pose { hips: number; chest: number; x: number; y: number; ground: number; sway: number; step: number; wag: number; flip: number; tilt: number; ear: number; shut: boolean; collar: boolean }

// Cold is blue, hot is ember, and in between he has his own colour.
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (from: string, to: string, part: number) => { const a = rgb(from), b = rgb(to); return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * part)).join(' ')})`; };
const shapes = {
  ice: 'M0-1V1M-.87-.5L.87.5M-.87.5L.87-.5M-.3-.8L0-.5L.3-.8M-.3.8L0 .5L.3.8',
  warm: 'M0-.6a.6.6 0 1 0 0 1.2a.6.6 0 1 0 0-1.2z',
  fire: 'M0-1.3C.25-.6.8-.3.7.35.6.85.3 1 0 1S-.6.85-.7.35C-.75-.05-.35-.25-.25-.6-.1-.75 0-1 0-1.3z',
};
interface Speck { node: SVGElement; kind: keyof typeof shapes; x: number; y: number; vx: number; vy: number; age: number; life: number; size: number }
let count = 0;

const between = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function draw(parts: Parts, p: Pose): void {
  const line = (part: Part, d: string, width?: number) => { parts[part].setAttribute('d', d); if (width) parts[part].setAttribute('stroke-width', width.toFixed(1)); };
  const long = p.chest - p.hips, thick = between(92 - (long - 270) * .045, 46, 92), y = p.ground - 46 - thick / 2, s = Math.sin(p.step) * 13;
  line('tail', `M${p.hips - 26} ${y - 14}q-46 -16 ${-46 + p.wag * .4} ${-66 - Math.abs(p.wag) * .2}`);
  line('body', `M${p.hips} ${y}Q${(p.hips + p.chest) / 2} ${y + p.sway + between((long - 420) * .05, 0, 34)} ${p.chest} ${y}`, thick);
  line('hind2', `M${p.hips + 12} ${y + 20}L${p.hips + 12 - s} ${p.ground - 12}`);
  line('hind1', `M${p.hips - 10} ${y + 20}L${p.hips - 10 + s} ${p.ground - 12}h9`);
  line('fore2', `M${p.chest + 14} ${y + 20}L${p.chest + 14 + s} ${p.ground - 12}`);
  line('fore1', `M${p.chest - 8} ${y + 20}L${p.chest - 8 - s} ${p.ground - 12}h9`);
  const far = Math.hypot(p.x - p.chest, p.y - y), wide = between(70 - (far - 120) * .05, 36, 70), bendX = p.chest + (p.x - p.chest) * .2, bendY = (y + p.y) / 2;
  line('neck', `M${p.chest} ${y}Q${bendX} ${bendY} ${p.x} ${p.y + 4}`, wide);
  if (p.collar) {
    // A band low on the neck, where the ear does not hide it.
    const at = .34, u = 1 - at, cx = u * u * p.chest + 2 * u * at * bendX + at * at * p.x, cy = u * u * y + 2 * u * at * bendY + at * at * (p.y + 4);
    const dx = u * (bendX - p.chest) + at * (p.x - bendX), dy = u * (bendY - y) + at * (p.y + 4 - bendY), d = Math.hypot(dx, dy) || 1, half = wide / 2 - 6;
    line('collar', `M${cx - dy / d * half} ${cy + dx / d * half}L${cx + dy / d * half} ${cy - dx / d * half}`);
  }
  parts.head.setAttribute('transform', `translate(${p.x} ${p.y}) scale(${p.flip} 1) rotate(${p.tilt})`);
  parts.ear.setAttribute('transform', `rotate(${p.ear} -20 -22)`);
  parts.eye.setAttribute('visibility', p.shut ? 'hidden' : 'visible');
  parts.lid.setAttribute('visibility', p.shut ? 'visible' : 'hidden');
}

function make(): { svg: SVGSVGElement; group: SVGGElement; parts: Parts } {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  const id = `neck${count++}`;
  svg.innerHTML = `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse"><stop offset=".25" stop-color="${coat}"/><stop offset="1" stop-color="${coat}"/></linearGradient></defs><g>${drawing}</g>`;
  const parts = Object.fromEntries([...svg.querySelectorAll<SVGElement>('[data-part]')].map((n) => [n.dataset.part, n])) as unknown as Parts;
  return { svg, group: svg.lastElementChild as SVGGElement, parts };
}

export class Dog {
  /** What he can smell, and what happens once he has his nose on it. */
  target?: Element;
  onfind?: () => void;
  onlift?: () => void;
  /** What he says when he has nothing else to say. */
  idle = '';

  private made = make();
  private bubble = document.createElement('div');
  private tag = document.createElement('div');
  private specks: Speck[] = []; private mood = 0; private warmth = 0;
  private hips = 130; private chest = 400; private x = 470; private y = 0;
  private chestV = 0; private xV = 0; private yV = 0; private sway = 0; private swayV = 0;
  private step = 0; private joy = 0; private heat = 0; private near = 0;
  private pointer = { x: 600, y: 600 }; private moved = 0; private blink = 0;
  private held: 'hand' | 'self' | null = null;
  private quiet = 0; private last = 0; private frame = 0;

  constructor(private stage: HTMLElement) {
    this.made.svg.classList.add('dog');
    this.bubble.className = 'say'; this.tag.className = 'heat';
    stage.append(this.made.svg, this.tag, this.bubble);
    this.y = stage.clientHeight / this.scale - 190;
    addEventListener('pointermove', (e) => { this.point(e); this.moved = performance.now(); });
    for (const part of this.made.svg.querySelectorAll<SVGElement>('[data-grab]')) part.addEventListener('pointerdown', (e) => {
      e.preventDefault(); this.point(e); this.moved = performance.now();
      if (part.dataset.grab === 'back') return this.pet();
      this.held = 'hand'; this.stage.classList.add('holding');
      this.onlift?.();
      if (!this.target) this.say(['Boop', 'Sniff', 'That is my nose'][Math.floor(Math.random() * 3)]);
    });
    const drop = () => { if (this.held === 'hand') { this.held = null; this.swayV -= 14; this.stage.classList.remove('holding'); } };
    addEventListener('pointerup', drop); addEventListener('pointercancel', drop);
    new IntersectionObserver(([seen]) => {
      cancelAnimationFrame(this.frame);
      if (seen.isIntersecting) { this.last = performance.now(); this.frame = requestAnimationFrame(this.run); }
    }).observe(stage);
  }

  say(text: string, time = 1900): void { this.bubble.textContent = text; this.quiet = performance.now() + time; }
  cheer(text?: string): void { this.joy = 1; if (text) this.say(text); }
  pet(): void { this.swayV += 16; this.cheer(['Aah, there', 'Scratch more', 'Hehe'][Math.floor(Math.random() * 3)]); }
  /** He goes and finds it without help. */
  fetch(): void { this.held = 'self'; this.near = 0; }

  private get scale(): number { return between(Math.min(this.stage.clientWidth / 1100, this.stage.clientHeight / 840), .46, 1); }
  private point(e: PointerEvent): void { const box = this.stage.getBoundingClientRect(); this.pointer = { x: (e.clientX - box.x) / this.scale, y: (e.clientY - box.y) / this.scale }; }

  private run = (now: number): void => {
    // The springs move in steps of 1/60 second, so he is equally quick on every screen.
    for (let i = 0; now - this.last >= 16 && i < 5; i++) { this.last += 1000 / 60; this.advance(now); }
    if (now - this.last > 100) this.last = now;
    this.show(now);
    this.frame = requestAnimationFrame(this.run);
  };

  private smell(): { x: number; y: number; away: number } | undefined {
    if (!this.target?.isConnected) return undefined;
    const t = this.target.getBoundingClientRect(), box = this.stage.getBoundingClientRect(), k = this.scale;
    const left = (t.left - box.left) / k, right = (t.right - box.left) / k, top = (t.top - box.top) / k, bottom = (t.bottom - box.top) / k;
    const nose = this.held ? { x: this.x + 92, y: this.y - 14 } : this.pointer;
    return { x: (left + right) / 2, y: (top + bottom) / 2, away: Math.hypot(nose.x - between(nose.x, left, right), nose.y - between(nose.y, top, bottom)) };
  }

  private advance(now: number): void {
    const W = this.stage.clientWidth / this.scale, ground = this.stage.clientHeight / this.scale - 24, scent = this.smell();
    if (this.held === 'self' && !scent) this.held = null;
    const goal = this.held === 'self' ? { x: scent!.x, y: scent!.y } : this.pointer, up = this.held !== null, still = calm.matches && !up;
    // He holds still for a hand that reaches for his nose.
    const shy = !up && Math.hypot(goal.x - this.x - 40, goal.y - this.y) < 170;
    const tx = shy ? this.x : up ? goal.x - 92 : still ? this.hips + 340 : between(goal.x - 150, this.hips + 300, Math.max(this.hips + 300, W - 190));
    const ty = up ? between(goal.y + 14, 40, ground - 30) : ground - 150 - (still ? 0 : between((ground - goal.y) * .12, 0, 46));
    const pull = this.held === 'hand' ? .16 : this.held === 'self' ? .035 : .03;
    this.xV = (this.xV + (tx - this.x) * pull) * .72; this.yV = (this.yV + (ty - this.y) * (up ? pull : .05)) * .72;
    this.x += this.xV; this.y += this.yV;
    const chest = between(this.x - 78, this.hips + 190, Math.max(this.hips + 190, W - 240));
    this.chestV = (this.chestV + (chest - this.chest) * .05) * .78; this.chest += this.chestV;
    const go = between(this.chest - 270, 90, Math.max(90, W - 500)) - this.hips;
    this.hips += go * (up ? .012 : .035);
    this.step += Math.abs(this.chestV) * .05 + Math.abs(go) * .004;
    this.swayV = (this.swayV - this.sway * .16) * .88; this.sway += this.swayV; this.joy *= .985;
    this.heat = scent ? between(1 - scent.away / 560, 0, 1) : 0;
    if (up && scent) {
      this.near = scent.away < 16 ? this.near + 1 : 0;
      if (this.near > 22) { this.near = 0; if (this.held === 'self') this.held = null; this.onfind?.(); }
    }
    this.mood += ((up && scent ? 1 : 0) - this.mood) * .12; this.warmth += (this.heat - this.warmth) * .15;
    this.weather();
    if (now > this.quiet && this.bubble.textContent !== this.idle) this.bubble.textContent = this.held ? '' : this.idle;
    if (now > this.blink) this.blink = now + 2500 + Math.random() * 3000;
  }

  /** Small flakes, warm dots or flames. They stay behind his head, so the tabs in front of his nose stay clear. */
  private weather(): void {
    const air = this.made.parts.air, t = this.warmth;
    if (this.mood > .5 && !calm.matches) {
      const kind = t < .46 ? 'ice' : t < .74 ? 'warm' : 'fire', often = kind === 'ice' ? .1 + (.46 - t) * .5 : kind === 'warm' ? .12 : .35 + (t - .74) * 1.5;
      if (Math.random() < often && this.specks.length < 22) {
        const node = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        node.setAttribute('d', shapes[kind]); node.setAttribute('class', `speck ${kind}`);
        if (kind === 'fire' && Math.random() < .5) node.classList.add('core');
        air.append(node);
        const low = kind === 'ice';
        this.specks.push({ node, kind, x: this.x - 52 + Math.random() * 74, y: this.y + (low ? -34 : -18) + Math.random() * 14, vx: low ? -.5 + Math.random() * .4 : -.3 + Math.random() * .6, vy: low ? .7 + Math.random() * .7 : -1.1 - Math.random() * 1.1, age: 0, life: low ? 60 : 26 + Math.random() * 12, size: low ? 7 + Math.random() * 4 : kind === 'warm' ? 4 : 10 + Math.random() * 7 });
      }
    }
    this.specks = this.specks.filter((s) => {
      s.age++; s.x += s.vx + (s.kind === 'ice' ? Math.sin(s.age * .12) * .5 : 0); s.y += s.vy;
      const part = s.age / s.life; if (part >= 1) { s.node.remove(); return false; }
      const size = s.kind === 'ice' ? s.size : s.size * (1 - part * .75);
      s.node.setAttribute('transform', `translate(${s.x.toFixed(1)} ${s.y.toFixed(1)}) rotate(${s.kind === 'ice' ? s.age * 2 : 0}) scale(${size.toFixed(2)})`);
      s.node.setAttribute('opacity', Math.min(1, (1 - part) * 2.5).toFixed(2));
      return true;
    });
  }

  private paint(y: number, k: number, up: boolean): void {
    const t = this.warmth, cold = between(1 - t / .46, 0, 1), hot = between((t - .46) / .54, 0, 1);
    const now = cold > 0 ? mix(coat, '#6cc6f2', cold * .9 * this.mood) : mix(coat, '#f0441a', hot * .95 * this.mood);
    this.made.parts.head.setAttribute('color', now);
    const gradient = this.made.svg.querySelector('linearGradient')!;
    for (const [name, value] of [['x1', this.chest], ['y1', y], ['x2', this.x], ['y2', this.y]] as const) gradient.setAttribute(name, value.toFixed(1));
    gradient.lastElementChild!.setAttribute('stop-color', now);
    // A round line without height has no box to paint a gradient in, and he does not need one at rest.
    this.made.parts.neck.setAttribute('stroke', this.mood > .02 ? `url(#${gradient.id})` : coat);
    const shown = up && this.target !== undefined;
    this.tag.hidden = !shown; if (!shown) return;
    const level = t < .2 ? 'freezing' : t < .46 ? 'cold' : t < .74 ? 'warm' : 'hot';
    if (this.tag.dataset.level !== level) { this.tag.dataset.level = level; this.tag.textContent = { freezing: 'Freezing', cold: 'Cold', warm: 'Warm', hot: 'Hot!' }[level]; }
    // The word hangs on his neck, where no tab can be seen anyway.
    const along = between(74 / Math.max(80, Math.hypot(this.x - this.chest, this.y - y)), .2, .62);
    this.tag.style.transform = `translate(${(this.x + (this.chest - this.x) * along) * k}px, ${(this.y + (y - this.y) * along) * k}px) translate(-50%, -50%)`;
  }

  private show(now: number): void {
    const k = this.scale, up = this.held !== null, still = calm.matches, ground = this.stage.clientHeight / k - 24, goal = this.pointer;
    const flip = goal.x < this.x - 40 && !up && !still ? -1 : 1;
    this.made.group.setAttribute('transform', `scale(${k})`);
    const shiver = still ? 0 : Math.sin(now * .09) * 1.6 * this.mood * between(1 - this.warmth / .3, 0, 1);
    this.paint(ground - 90, k, up);
    draw(this.made.parts, {
      hips: this.hips, chest: this.chest, x: this.x + shiver, y: this.y, ground, sway: this.sway, step: this.step, flip, collar: false,
      wag: still ? 0 : Math.sin(now * (.006 + this.heat * .03 + this.joy * .03)) * (12 + this.heat * 26 + this.joy * 26),
      tilt: up ? -10 : still ? 0 : between(Math.atan2(goal.y - this.y, Math.abs(goal.x - this.x)) * 22, -24, 16),
      ear: between(this.xV * flip * 2.2 - this.yV, -50, 50) + (still ? 0 : Math.sin(now * .02) * this.joy * 16),
      shut: this.joy > .6 || this.blink - now < 140 || (!up && now - this.moved > 9000),
    });
    const room = this.stage.clientWidth - this.bubble.offsetWidth - 10;
    this.bubble.style.transform = `translate(${between(this.x * k + 26, 10, Math.max(10, room))}px, ${between(this.y * k - 60 * k - 40, 8, 9999)}px)`;
  }
}

/** A dog that is exactly as long as the number he stands for. He grows once, when he comes into view. */
export function measure(box: HTMLElement): void {
  const { svg, group, parts } = make(), share = Number(box.dataset.mb) / 705, ours = box.hasAttribute('data-ours');
  if (!ours) parts.collar.remove();
  svg.classList.add('ruler');
  box.append(svg);
  let grown = calm.matches ? 1 : 0, wag = 0;
  // The widest dog is 1580 units long. Tail and nose reach 268 past the distance between hips and chest.
  const full = 1580 * share, least = Math.min(360, full);
  const paint = (now = 0) => {
    const k = box.clientWidth / 1580, chest = 80 + least + (full - least) * grown - 268;
    svg.setAttribute('height', String(236 * k)); group.setAttribute('transform', `scale(${k})`);
    draw(parts, { hips: 80, chest, x: chest + 78, y: 56, ground: 226, sway: 0, step: grown < 1 ? now * .03 : 0, wag: Math.sin(now * .02) * wag, flip: 1, tilt: 0, ear: 0, shut: false, collar: ours });
  };
  const animate = (time: number, each: (part: number) => void) => { const start = performance.now(); const tick = (now: number) => { const part = Math.min(1, (now - start) / time); each(part); paint(now); if (part < 1) requestAnimationFrame(tick); }; requestAnimationFrame(tick); };
  if (!grown) { const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen.disconnect(); animate(1100, (t) => { grown = 1 - (1 - t) ** 4; if (t === 1) grown = 1; }); } }, { threshold: .4 }); seen.observe(box); }
  svg.addEventListener('pointerenter', () => { if (grown === 1 && !calm.matches) animate(900, (t) => { wag = 26 * (1 - t); }); });
  new ResizeObserver(() => requestAnimationFrame(() => paint())).observe(box);
}
