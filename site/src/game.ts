// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
// Find WhatsApp among the tabs, then find it again as an app.
import { app, chrome, icon, read, type App } from './apps';
import { Dog } from './dog';
import { calm, controls, element, plus, shell, stow, toolbar, unwrap } from './shell';

const titles: [string, string][] = [
  ['google', 'how to boil an egg'], ['google', 'weather'], ['google', 'is it a holiday today'], ['google', 'google'], ['gmail', 'Inbox (2,481)'], ['gmail', 'Re: Re: Fwd: invoice'],
  ['youtube', 'Cat plays piano'], ['youtube', '10 hours of rain'], ['youtube', 'How to fix a tap'], ['reddit', 'Is it just me or'], ['wikipedia', 'List of cheeses'], ['wikipedia', 'Dachshund'],
  ['airbnb', 'Cabin with a view'], ['ikea', 'BILLY bookcase'], ['ikea', 'Table legs'], ['googledocs', 'Untitled document'], ['googledocs', 'CV final final 2'], ['googlesheets', 'Budget 2023'],
  ['netflix', 'Are you still there?'], ['ebay', 'Vintage lamp'], ['pinterest', 'Small balcony ideas'], ['spotify', 'Web Player'], ['stackoverflow', 'Why is this undefined'], ['duolingo', 'You missed a day'],
  ['googlemaps', 'Pizza near me'], ['paypal', 'Your receipt'], ['discord', 'Friends'], ['notion', 'Getting started'], ['trello', 'To do'], ['instagram', 'Photos'], ['facebook', '1 new memory'],
  ['zoom', 'Launch meeting'], ['bookingdotcom', 'Last room'], ['medium', '7 habits of'], ['etsy', 'Mug, handmade'], ['strava', 'Morning run'], ['github', 'Pull requests'], ['googledrive', 'My Drive'],
  ['soundcloud', 'Lo-fi'], ['twitch', 'Live'], ['telegram', 'Telegram Web'], ['tiktok', 'For you'], ['uber', 'Trip receipt'], ['figma', 'Copy of copy'], ['steam', 'Winter sale'], ['messenger', 'Chats'],
  ['googlecalendar', 'December'], ['x', 'Home'], ['wikipedia', 'Why do cats purr'],
];
const suggestions = ['maps', 'netflix', 'notion', 'gmail', 'discord', 'instagram', 'figma', 'duolingo'];

const shuffled = <T>(list: T[]): T[] => { const l = [...list]; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };

type State = 'ready' | 'hunting' | 'found' | 'turning' | 'again' | 'done';

export function play(hero: HTMLElement): void {
  const $ = <T extends HTMLElement>(q: string) => hero.querySelector<T>(q)!;
  const task = $('h1'), clock = $('.clock'), sub = $('.sub'), wall = $('.wall'), next = $('.next'), bar = $('.dock'), icons = $('.icons'), form = $<HTMLFormElement>('.dock form'), input = $<HTMLInputElement>('.dock input'), drum = $('.drum'), get = $('.get'), slots = [...hero.querySelectorAll<HTMLElement>('.slot')], status = $('[role=status]');
  const dog = new Dog(hero), question = task.textContent!;
  let state: State = 'ready', target: HTMLElement, site: HTMLElement | undefined, spent = 0, since = 0, before = 0, visible = true, ticking = 0, stuck = 0, cycle = 0;

  // The clock only runs while the game can be seen.
  const running = () => state === 'hunting' || state === 'again';
  const spend = () => { const now = performance.now(); if (running() && visible && !document.hidden) spent += now - since; since = now; };
  new IntersectionObserver(([seen]) => { spend(); visible = seen.isIntersecting; }, { threshold: .15 }).observe(hero);
  document.addEventListener('visibilitychange', () => { const now = performance.now(); if (document.hidden && running() && visible) spent += now - since; since = now; });
  const seconds = (ms: number) => (ms / 1000).toFixed(1);
  const show = () => { clock.innerHTML = `<span class="digits">${[...seconds(spent)].map((c) => c === '.' ? c : `<i>${c}</i>`).join('')}</span> seconds`; };
  const begin = () => { spent = 0; since = performance.now(); clearInterval(ticking); show(); ticking = window.setInterval(() => { spend(); show(); if (state === 'hunting' && spent > 9000 && !stuck) help(); }, 100); };
  const stop = () => { spend(); clearInterval(ticking); clock.textContent = `${seconds(spent)} seconds`; return spent; };

  // The task never leaves the screen. It makes room for the clock by getting smaller and moving up.
  const timing = (on: boolean, text = task.textContent!) => {
    const from = task.getBoundingClientRect(), was = hero.classList.contains('timing');
    hero.classList.toggle('timing', on); task.textContent = text;
    if (was === on || calm.matches) return;
    const to = task.getBoundingClientRect();
    task.animate([{ transform: `translateY(${from.top - to.top}px) scale(${from.height && to.height ? Math.min(from.width / to.width, 4) : 1})` }, { transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  };

  const tell = (text: string) => { sub.textContent = text; };
  const phase = (to: State) => { state = to; hero.dataset.state = to; };

  function help() {
    stuck = 1;
    const ask = element<HTMLButtonElement>('<button type="button" class="link">Let the dog find it</button>');
    ask.addEventListener('click', () => dog.fetch());
    sub.replaceChildren('Stuck? ', ask);
  }

  function build(deal = false) {
    const wide = hero.clientWidth, across = wide > 1200 ? 10 : wide > 760 ? 7 : 4, plan = Array<number>(innerHeight > 800 && wide > 760 ? 5 : 4).fill(across), total = plan.length * across;
    wall.style.setProperty('--rows', String(plan.length)); wall.classList.toggle('deal', deal); wall.classList.toggle('blank', !deal); wall.inert = !deal; if (!deal) dog.idle = 'Hold my nose';
    const tabs = shuffled(titles).slice(0, total - 1);
    tabs.splice(across + Math.floor(Math.random() * (total - across)), 0, ['whatsapp', 'WhatsApp']);
    tell(deal ? `WhatsApp is in one of these ${total} tabs. Drag the dog’s nose to it, or click it.` : `It is hiding in ${total} tabs. Hold the dog’s nose to start.`);
    wall.replaceChildren(...plan.map((count, row) => {
      const mine = tabs.splice(0, count), others = mine.map((t, i) => t[0] === 'whatsapp' ? -1 : i).filter((i) => i >= 0), active = others[Math.floor(Math.random() * others.length)];
      const win = element(`<div class="window" style="--row:${row}"><div class="strip"><div class="tabs"></div>${plus}${controls}</div>${toolbar}<div class="page"><i></i><i></i></div></div>`);
      win.querySelector('b')!.textContent = app(mine[active][0]).host;
      win.querySelector('.tabs')!.append(...mine.map(([id, text], i) => {
        const tab = element<HTMLButtonElement>('<button type="button" class="tab"><span></span></button>');
        tab.prepend(icon(app(id))); tab.querySelector('span:last-child')!.textContent = text; tab.title = text;
        tab.tabIndex = row + i ? -1 : 0;
        if (i === active) tab.classList.add('active');
        tab.style.setProperty('--wait', `${Math.random() * .3}s`); tab.style.setProperty('--turn', `${Math.random() * 90 - 45}deg`);
        if (id === 'whatsapp') target = tab;
        tab.addEventListener('click', () => pick(tab, text));
        return tab;
      }));
      return win;
    }));
    dog.target = target; dog.onfind = () => found(true); dog.onlift = start;
  }

  // One stop for the Tab key, arrows inside.
  wall.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!step) return;
    const all = [...wall.querySelectorAll<HTMLElement>('.tab')], to = all[all.indexOf(document.activeElement as HTMLElement) + step]; if (!to) return;
    e.preventDefault(); (document.activeElement as HTMLElement).tabIndex = -1; to.tabIndex = 0; to.focus();
  });

  // The tabs stay blank until somebody takes the dog by the nose. That deals them and starts the clock.
  function start() {
    if (state !== 'ready') return;
    dog.idle = ''; build(true); phase('hunting'); timing(true); begin();
  }
  hero.querySelector('.start')!.addEventListener('click', () => { start(); wall.querySelector<HTMLElement>('.tab')!.focus({ preventScroll: true }); });

  function pick(tab: HTMLElement, text: string) {
    if (state !== 'hunting') return;
    if (tab === target) return found(false);
    tab.classList.remove('wrong'); void tab.offsetWidth; tab.classList.add('wrong');
    dog.say(`No, that is “${text}”`);
  }

  function found(byDog: boolean) {
    if (state === 'again') return finish(byDog);
    if (state !== 'hunting') return;
    before = stop(); phase('found'); dog.target = undefined;
    dog.cheer(byDog ? 'Found it!' : 'Good human!');
    const hours = Math.round(before / 1000 * 20 * 365 / 3600);
    tell(hours < 2 ? 'Quick. Now do that 20 times a day, every day.' : `Do that 20 times a day and it adds up to ${hours} hours a year.`);
    timing(true, 'You found WhatsApp');
    // The website stays, still inside its browser, while the other windows drop out of sight.
    const from = target.getBoundingClientRect();
    site = shell(app('whatsapp'), true); next.append(site);
    if (!calm.matches) { const to = site.getBoundingClientRect(); site.animate([{ transform: `translate(${from.left + from.width / 2 - to.left - to.width / 2}px, ${from.top + from.height / 2 - to.top - to.height / 2}px) scale(.3)`, opacity: .4 }, { transform: 'none', opacity: 1 }], { duration: 650, easing: 'cubic-bezier(.22, 1, .36, 1)' }); }
    next.querySelector('button')!.focus({ preventScroll: true });
  }

  const added = new Set<string>();
  const size = () => { const n = icons.children.length; bar.style.setProperty('--n', String(Math.min(n, 12))); bar.classList.toggle('many', n > 8); };
  function put(a: App, fresh: boolean) {
    const b = element<HTMLButtonElement>('<button type="button"></button>');
    b.append(icon(a)); b.title = a.name; b.ariaLabel = a.name; b.dataset.id = a.id; if (fresh) b.className = 'fresh';
    b.addEventListener('click', () => { if (state === 'done') open(a, false); else if (state === 'again') { if (a.id === 'whatsapp') finish(false); else dog.say(`No, that is ${a.name}`); } });
    icons.append(b); added.add(a.id); size(); return b;
  }

  // Windows of apps, one on each side. A third one sends the oldest back into its icon.
  const shut = (box: HTMLElement) => stow(box, icons.querySelector(`[data-id="${CSS.escape(box.dataset.app!)}"]`));
  let side = 0;
  async function open(a: App, fromBrowser: boolean) {
    const roomy = slots[0].offsetWidth > 240, here = hero.querySelector<HTMLElement>(`.desk .shell[data-app="${CSS.escape(a.id)}"], .float[data-app="${CSS.escape(a.id)}"]`);
    if (here) { here.animate([{ transform: 'none' }, { transform: 'scale(1.06)' }, { transform: 'none' }], 260); return; }
    const box = shell(a, fromBrowser);
    if (roomy) {
      const slot = slots.find((s) => !s.querySelector('.shell')) ?? slots[side++ % 2];
      slot.querySelectorAll<HTMLElement>('.shell').forEach(shut); slot.append(box);
    } else { hero.querySelectorAll<HTMLElement>('.float').forEach(shut); box.classList.add('float'); box.style.top = `${bar.getBoundingClientRect().bottom - hero.getBoundingClientRect().top + 16}px`; hero.append(box); }
    box.querySelector<SVGElement>('.bar .controls svg:last-child')!.addEventListener('click', () => shut(box));
    box.classList.add('opening');
    if (fromBrowser) { await new Promise((done) => setTimeout(done, 550)); await unwrap(box); }
    if (!roomy) setTimeout(() => shut(box), 900);
  }

  next.querySelector('button')!.addEventListener('click', async () => {
    if (state !== 'found' || !site) return;
    const box = site; site = undefined;
    phase('turning'); timing(false, 'Quick, find it again'); tell('WhatsApp is an app now. Click it, or drag the dog’s nose to it.');
    icons.replaceChildren(); added.clear();
    const old = element<HTMLButtonElement>('<button type="button" title="Chrome" aria-label="Chrome"></button>'); old.append(chrome());
    old.addEventListener('click', () => dog.say('That is where you lost it')); icons.append(old);
    let goal!: HTMLElement;
    for (const id of ['spotify', 'whatsapp', 'googlecalendar', 'youtube']) { const b = put(app(id), false); if (id === 'whatsapp') goal = b; }
    await unwrap(box);
    if (!calm.matches) await new Promise((done) => setTimeout(done, 350));
    if (phase('again'), !calm.matches) goal.animate([{ transform: 'scale(0)' }, { transform: 'scale(0)', offset: .2 }, { transform: 'scale(1.15)', offset: .65 }, { transform: 'none' }], 380);
    stow(box, goal);
    dog.target = goal; timing(true); begin();
  });

  function finish(byDog: boolean) {
    if (state !== 'again') return;
    const now = stop(); phase('done'); dog.target = undefined; dog.cheer(byDog ? 'Too easy!' : 'Woof!');
    // How much less time it took. Never more than was measured, and nothing at all when it was not faster.
    const saved = Math.floor((1 - now / before) * 100);
    timing(true, 'You found WhatsApp'); clock.textContent = saved > 0 ? `${saved}% faster` : 'Right here';
    tell('Casement turns any website into its own app.');
    if (slots[0].offsetWidth > 240) open(app('whatsapp'), false);
    at = 0; suggest(false);
    clearInterval(cycle); cycle = window.setInterval(() => { if (state === 'done' && visible && !document.hidden && !input.value && document.activeElement !== input) suggest(); }, 3000);
    setTimeout(() => { if (state === 'done' && scrollY < 60) dog.say('There is more down there', 3200); }, 6000);
  }

  let at = 0;
  // The suggestions sit on a drum that turns towards you from below.
  function suggest(turn = true) {
    let word = 'any website', a: App | undefined;
    for (let i = 0; i < suggestions.length; i++) { const w = suggestions[at++ % suggestions.length], b = read(w); if (b && !added.has(b.id)) { word = w; a = b; break; } }
    input.placeholder = word;
    const face = element('<span class="face"><span></span></span>'); face.firstElementChild!.textContent = word; if (a) face.prepend(icon(a));
    const old = [...drum.children] as HTMLElement[]; drum.append(face);
    if (!turn || calm.matches) { old.forEach((o) => o.remove()); return; }
    const roll = { duration: 620, easing: 'cubic-bezier(.6, 0, .2, 1)', fill: 'both' as const };
    face.animate([{ transform: 'translateZ(-28px) rotateX(-90deg) translateZ(28px)', opacity: 0 }, { transform: 'translateZ(-28px) rotateX(0deg) translateZ(28px)', opacity: 1 }], roll);
    for (const o of old) o.animate([{ transform: 'translateZ(-28px) rotateX(0deg) translateZ(28px)', opacity: 1 }, { transform: 'translateZ(-28px) rotateX(90deg) translateZ(28px)', opacity: 0 }], roll).finished.then(() => o.remove(), () => o.remove());
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    // With nothing typed, the suggestion that is showing gets added.
    const a = read(input.value || input.placeholder), say = (text: string) => { dog.say(text, 2600); status.textContent = text; };
    input.setAttribute('aria-invalid', String(!a));
    if (!a) return say('That is not a website');
    const there = icons.querySelector<HTMLElement>(`[data-id="${CSS.escape(a.id)}"]`);
    if (there) { there.classList.remove('fresh'); void there.offsetWidth; there.classList.add('fresh'); say(`${a.name} is already here`); } else { put(a, true); open(a, true); dog.cheer(); say(`${a.name} is an app now`); }
    input.value = ''; suggest();
  });
  input.addEventListener('input', () => input.removeAttribute('aria-invalid'));

  get.querySelector('.again')!.addEventListener('click', () => {
    clearInterval(ticking); clearInterval(cycle); stuck = 0; hero.querySelectorAll('.desk .shell, .float').forEach((n) => n.remove());
    phase('ready'); timing(false, question); clock.textContent = ''; build();
  });

  build(); phase('ready');
}
