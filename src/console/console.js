// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
/* global casement */
const { call } = casement;
const $ = (id) => document.getElementById(id);

let data;            // apps, nativefier builds and general settings
let activity;        // running processes and engine status, refreshed every few seconds
let sizes = null;    // disk use, measured in the background
let view = { name: 'apps' };
let onActivity = () => {};

// ---- Helpers ----

// h('p', { class: 'quiet', onclick: f }, 'text', child, ...)
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'spellcheck') el.spellcheck = value;
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && key !== 'list') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

function bytes(n) {
  if (n === undefined || n === null) return '…';
  if (n < 1e6) return `${Math.round(n / 1e3)} KB`;
  return n < 1e9 ? `${Math.round(n / 1e6)} MB` : `${(n / 1e9).toFixed(1)} GB`;
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
function ago(time) {
  if (!time) return 'Never';
  const minutes = (time - Date.now()) / 60000;
  if (minutes > -1) return 'Just now';
  if (minutes > -60) return relative.format(Math.round(minutes), 'minute');
  if (minutes > -60 * 24) return relative.format(Math.round(minutes / 60), 'hour');
  if (minutes > -60 * 24 * 30) return relative.format(Math.round(minutes / 60 / 24), 'day');
  return new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
const when = (time) => h('span', { title: time ? new Date(time).toLocaleString('en-GB') : '' }, ago(time));
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const host = (url) => new URL(url).hostname.replace(/^www\./, '');
const picture = (src) => (src ? h('img', { src, alt: '' }) : h('span', { class: 'blank' }, icon('site')));

function notice(text, { error = false, actions = [] } = {}) {
  const box = $('notice');
  box.className = error ? 'error' : '';
  box.setAttribute('role', error ? 'alert' : 'status');
  box.replaceChildren(h('span', {}, text), ...actions, h('button', { class: 'plain', onclick: clearNotice }, 'Dismiss'));
  box.hidden = false;
}
const clearNotice = () => { $('notice').hidden = true; };
// A new action clears an old error, but not an offer such as deleting an imported file.
const clearError = () => { if ($('notice').className === 'error') clearNotice(); };

// Runs a request with its button disabled, and shows what went wrong if it fails.
function act(work) {
  return async (event) => {
    const button = event?.currentTarget instanceof HTMLButtonElement ? event.currentTarget : null;
    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
    }
    clearError();
    try {
      await work(event);
    } catch (error) {
      notice(error.message, { error: true });
    } finally {
      if (button) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
      }
    }
  };
}

function confirmThat({ title, text, action }) {
  const dialog = $('confirm');
  return new Promise((resolve) => {
    const answer = (yes) => () => {
      dialog.close();
      resolve(yes);
    };
    dialog.oncancel = () => resolve(false);
    dialog.replaceChildren(
      h('h2', {}, title),
      h('p', { class: 'quiet' }, text),
      h('div', { class: 'row' },
        h('button', { autofocus: true, onclick: answer(false) }, 'Cancel'),
        h('button', { class: 'danger', onclick: answer(true) }, action)),
    );
    dialog.showModal();
  });
}

const outdated = () => activity.shared.version !== activity.runtime.current;
const percent = (cpu) => `${cpu < 10 ? cpu.toFixed(1) : Math.round(cpu)}%`;

// ---- Data ----

async function reload() {
  [data, activity] = await Promise.all([call('snapshot'), call('activity')]);
  render();
  measure();
}

async function measure() {
  sizes = await call('sizes');
  onActivity();
}

let timer;
async function poll() {
  clearTimeout(timer);
  if (document.hidden) return;
  const before = activity.runtime.current;
  activity = await call('activity').catch(() => activity);
  if (activity.runtime.current !== before) measure();
  engineNote();
  reportUpdate();
  onActivity();
  clearTimeout(timer);
  timer = setTimeout(poll, updating ? 700 : 3000);
}
document.addEventListener('visibilitychange', () => { if (data) poll(); });

function go(name, id) {
  view = { name, id };
  clearNotice();
  render();
  $('view').focus({ preventScroll: true });
  document.querySelector('main').scrollTop = 0;
  if (name === 'apps' || name === 'app') measure();
}

function render() {
  onActivity = () => {};
  const section = view.name === 'app' ? 'apps' : view.name;
  for (const button of document.querySelectorAll('nav button')) {
    if (button.dataset.view === section) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (view.name === 'app' && !data.apps.some((a) => a.id === view.id)) view = { name: 'apps' };
  const views = { apps: appsView, app: appView, passwords: passwordsView, engine: engineView };
  $('view').replaceChildren(...[views[view.name]()].flat().filter(Boolean));
  engineNote();
  onActivity();
}

function engineNote() {
  const { runtime } = activity;
  const text = {
    checking: 'Checking for an engine update',
    downloading: `Downloading engine update, ${Math.round(runtime.progress * 100)}%`,
    testing: 'Testing the new engine',
  }[runtime.phase] || `Chromium ${runtime.chrome?.split('.')[0] || 'unknown'}, ${runtime.error ? 'last update failed' : 'updates itself'}`;
  const note = outdated() ? 'Restart to finish the engine update'
    : data.config.autoUpdate || runtime.phase ? text : `Chromium ${runtime.chrome?.split('.')[0]}, automatic updates off`;
  if ($('engine-note').textContent !== note) $('engine-note').textContent = note;
}

// ---- Apps ----

function appsView() {
  const total = h('p', { class: 'quiet' });
  const rows = data.apps.map(appRow);
  onActivity = () => {
    rows.forEach((r) => r.refresh());
    const running = data.apps.map((a) => activity.running[a.id]).filter(Boolean);
    const sum = (key) => running.reduce((all, p) => all + p[key], 0);
    total.textContent = running.length
      ? `${running.length} of ${data.apps.length} running. Memory: ${bytes(sum('memory'))} for the sites, ${bytes(activity.shared.memory)} for the engine they share.`
      : data.apps.length ? 'None running' : '';
    legacyRows.forEach((r) => r.refresh());
  };
  const legacyRows = data.legacy.map(legacyRow);

  return [
    h('div', { class: 'head' }, h('h1', {}, 'Apps'), total),
    addForm(),
    rows.length
      ? h('div', { class: 'table' }, h('table', {},
        h('thead', {}, h('tr', {},
          h('th', {}, 'App'), h('th', {}, 'Status'), h('th', { class: 'num' }, 'Memory'), h('th', { class: 'num' }, 'Processor'), h('th', { class: 'num' }, 'Storage'),
          h('th', { class: 'optional' }, 'Last opened'), h('th', { title: 'Apps that are not always on go to sleep after 5 minutes out of sight' }, 'Always on'), h('th', { 'aria-label': 'Actions' }))),
        h('tbody', {}, rows.map((r) => r.el))))
      : h('div', { class: 'empty' },
        h('h2', {}, 'Turn a website into an app'),
        h('p', { class: 'quiet' }, 'Enter its address above. The app gets its own window, icon, applications menu entry and login, and stays signed in between launches.')),
    data.legacy.length ? legacySection(legacyRows) : null,
  ];
}

function appRow(app) {
  const status = h('td');
  const memory = h('td', { class: 'num' });
  const storage = h('td', { class: 'num' });
  const cpu = h('td', { class: 'num' });
  const opened = h('td', { class: 'optional' });
  const action = h('span');
  const update = updateButton(app);
  const open = (event) => {
    event.preventDefault();
    go('app', app.id);
  };
  const el = h('tr', { class: 'link', onclick: (event) => { if (!event.target.closest('button, label')) open(event); } },
    h('td', {}, h('div', { class: 'name' }, picture(app.icon),
      h('div', {}, h('a', { href: '#', onclick: open }, app.name), h('small', {}, host(app.url))))),
    status, memory, cpu, storage,
    opened, h('td', {}, alwaysOnSwitch(app)), h('td', {}, h('div', { class: 'actions' }, update.el, action)));
  let shown;
  const refresh = () => {
    const p = activity.running[app.id];
    update.refresh();
    memory.textContent = p ? bytes(p.memory) : '–';
    storage.textContent = bytes(sizes?.apps[app.id]?.total);
    cpu.textContent = p ? percent(p.cpu) : '–';
    opened.replaceChildren(when(activity.opened[app.id]));
    const now = p ? (p.asleep ? 'asleep' : 'running') : 'stopped';
    if (now === shown) return;
    shown = now;
    status.replaceChildren({
      running: h('span', { class: 'on' }, 'Running'),
      asleep: h('span', { class: 'quiet' }, 'Asleep'),
      stopped: h('span', { class: 'quiet' }, 'Not running'),
    }[now]);
    action.replaceChildren(h('button', { onclick: act(() => call('open', app.id)) }, p ? 'Show' : 'Open'));
  };
  return { el, refresh };
}

// All apps share one engine, so updating from one app brings the others along.
let updating = null; // the app whose button was pressed
function updateButton(app) {
  const el = h('button', { class: 'plain update', 'data-tip': 'Update', 'aria-label': `Update ${app.name}`, onclick: act(async () => {
    if (outdated()) return offerRestart(app);
    updating = app;
    await call('checkForUpdate');
    refresh();
    await new Promise((resolve) => setTimeout(resolve, 600));
    await poll();
  }) }, icon('engine'));
  const refresh = () => {
    const busy = Boolean(activity.runtime.phase) || updating?.id === app.id;
    el.classList.toggle('ready', outdated());
    el.classList.toggle('working', updating?.id === app.id);
    el.setAttribute('aria-disabled', String(busy));
  };
  return { el, refresh };
}

function offerRestart(app) {
  notice(`${app.name} is updated to Chromium ${activity.runtime.chrome?.split('.')[0]}. Restart to use it. The old version is deleted after 7 days.`, {
    actions: [h('button', { class: 'primary', onclick: act(() => call('restartAll')) }, 'Restart open apps')],
  });
}

function reportUpdate() {
  if (!updating || activity.runtime.phase) return;
  const app = updating;
  updating = null;
  if (activity.runtime.error) notice(`${app.name} was not updated. ${activity.runtime.error}`, { error: true });
  else if (outdated()) offerRestart(app);
  else notice(`${app.name} is up to date.`);
}

// Changing the switch by hand overrides the list of messaging apps.
function alwaysOnSwitch(app) {
  return h('label', { class: 'switch', title: app.messaging ? 'Messaging app: on unless you turn it off' : 'Off: sleeps after 5 minutes out of sight' },
    h('input', { type: 'checkbox', role: 'switch', checked: app.alwaysOn, 'aria-label': `Keep ${app.name} always on`, onchange: (event) => {
      const input = event.target;
      act(async () => {
        await call('update', app.id, { settings: { alwaysOn: input.checked ? 'on' : 'off' } });
        data = await call('snapshot');
      })();
    } }));
}

let draftAddress = '';
function addForm() {
  const input = h('input', {
    type: 'text', name: 'address', inputMode: 'url', value: draftAddress, placeholder: 'web.whatsapp.com', spellcheck: false, 'aria-label': 'Website address',
  });
  const button = h('button', { class: 'primary', type: 'submit' }, 'Add website');
  const place = h('div');
  const form = h('form', {
    class: 'add',
    onsubmit: async (event) => {
      event.preventDefault();
      button.disabled = true;
      button.textContent = 'Looking it up';
      clearNotice();
      try {
        const site = await call('lookUp', input.value);
        const image = await bestIcon(site.icons, site.name);
        place.replaceChildren(draft(site, image, () => place.replaceChildren()));
        place.querySelector('input').focus();
      } catch (error) {
        notice(error.message, { error: true });
      }
      button.disabled = false;
      button.textContent = 'Add website';
    },
  }, input, button);
  draftAddress = '';
  return h('div', {}, form, place);
}

function draft(site, image, cancel) {
  let chosen = image;
  const preview = h('img', { src: image, alt: '' });
  const name = h('input', { value: site.name, maxLength: 60 });
  const category = h('select', {}, data.categories.map((c) => h('option', { value: c, selected: c === 'Other' }, c)));
  return h('form', {
    class: 'draft',
    onsubmit: (event) => {
      event.preventDefault();
      act(async () => {
        const id = await call('create', { name: name.value, url: site.url, icon: chosen, settings: { category: category.value } });
        await reload();
        const app = data.apps.find((a) => a.id === id);
        notice(`${app.name} is ready. It is in your applications menu too.`, {
          actions: [h('button', { class: 'primary', onclick: act(() => call('open', id)) }, `Open ${app.name}`)],
        });
      })();
    },
  },
  h('button', {
    type: 'button', class: 'icon-button', title: 'Choose another icon', 'aria-label': 'Choose another icon',
    onclick: act(async () => {
      const file = await call('chooseIcon');
      if (!file) return;
      chosen = await bestIcon([file], name.value);
      preview.src = chosen;
    }),
  }, preview),
  h('div', { class: 'fields' },
    h('div', { class: 'pair' },
      h('label', { class: 'field' }, h('span', {}, 'Name'), name),
      h('label', { class: 'field' }, h('span', {}, 'Menu category'), category)),
    h('p', { class: 'quiet' }, [
      site.url,
      site.reached ? '' : ' did not answer. You can still create the app.',
      site.logins ? `. ${plural(site.logins, 'saved login')} can be filled in here.` : '',
    ].join('')),
    h('div', { class: 'row' },
      h('button', { class: 'primary', type: 'submit' }, 'Create app'),
      h('button', { type: 'button', onclick: cancel }, 'Cancel'))));
}

// Draws the sharpest usable icon as a 256 px PNG, or the site's initial if there is none.
async function bestIcon(sources, name) {
  const images = (await Promise.all(sources.map((src) => new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  })))).filter(Boolean);
  const isVector = (i) => i.src.startsWith('data:image/svg');
  const score = (i) => (isVector(i) ? 256 : Math.min(i.naturalWidth, 256));
  images.sort((a, b) => score(b) - score(a));
  const canvas = h('canvas', { width: 256, height: 256 });
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  const [image] = images;
  if (image) {
    const width = image.naturalWidth || 256;
    const height = image.naturalHeight || 256;
    const scale = 256 / Math.max(width, height);
    context.drawImage(image, (256 - width * scale) / 2, (256 - height * scale) / 2, width * scale, height * scale);
  } else {
    context.fillStyle = '#1f6b59';
    context.beginPath();
    context.roundRect(12, 12, 232, 232, 44);
    context.fill();
    context.fillStyle = '#ffffff';
    context.font = '600 132px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText((name || '?').trim()[0]?.toUpperCase() || '?', 128, 138);
  }
  return canvas.toDataURL('image/png');
}

// ---- nativefier ----

function legacySection(rows) {
  return h('section', { class: 'section' },
    h('h2', {}, 'Made with nativefier'),
    h('p', { class: 'quiet' }, 'These apps run on a browser engine that no longer gets security fixes. Import one to keep its login and move it to the current engine.'),
    h('div', { class: 'table' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'App'), h('th', {}, 'Engine'), h('th', { class: 'optional' }, 'Built'),
        h('th', { class: 'num' }, 'Program'), h('th', { class: 'num' }, 'Data'), h('th', {}))),
      h('tbody', {}, rows.map((r) => r.el)))));
}

function legacyRow(old) {
  const program = h('td', { class: 'num' });
  const profile = h('td', { class: 'num' });
  const status = h('small');
  const buttons = h('div', { class: 'row', style: 'justify-content: flex-end' });
  const main = h('tr', {},
    h('td', {}, h('div', { class: 'name' }, picture(old.icon), h('div', {}, h('strong', {}, old.name), status))),
    h('td', {}, h('span', { class: 'warn' }, `Electron ${old.electron}`)),
    h('td', { class: 'optional' }, when(old.builtAt)), program, profile, h('td', {}, buttons));
  const place = h('tr', { hidden: true }, h('td', { class: 'expand', colSpan: 6 }));

  const trash = h('button', {
    class: 'danger',
    onclick: act(async () => {
      const yes = await confirmThat({
        title: `Move this copy of ${old.name} to the Trash?`,
        text: `${old.dir} goes to the Trash${old.launcher ? ', along with its launcher' : ''}. Its login data in ${old.profile || 'your home folder'} is not touched.`,
        action: 'Move to Trash',
      });
      if (!yes) return;
      await call('trashLegacy', old.dir);
      await reload();
    }),
  }, 'Move to Trash');
  buttons.append(...[old.launcher && !old.imported && h('button', { onclick: () => {
    place.hidden = !place.hidden;
    if (!place.hidden) place.firstChild.replaceChildren(importForm(old, () => { place.hidden = true; }));
  } }, 'Import'), trash].filter(Boolean));

  const refresh = () => {
    const p = activity.legacyRunning[old.dir];
    const note = old.imported ? 'Imported, no longer needed' : old.launcher ? host(old.url) : 'Old copy without a launcher';
    status.textContent = p ? `Running, using ${bytes(p.memory)}` : note;
    program.textContent = bytes(sizes?.legacy[old.dir]?.program);
    profile.textContent = old.launcher ? bytes(sizes?.legacy[old.dir]?.profile) : '–';
  };
  const rows = document.createDocumentFragment();
  rows.append(main, place);
  return { el: rows, refresh };
}

function importForm(old, close) {
  const copyLogins = h('input', { type: 'checkbox', checked: Boolean(old.profile), disabled: !old.profile });
  const takeLauncher = h('input', { type: 'checkbox', checked: true });
  const button = h('button', { class: 'primary', type: 'button' }, 'Import');
  button.addEventListener('click', act(async () => {
    button.textContent = 'Copying';
    try {
      const id = await call('importLegacy', old.dir, { copyLogins: copyLogins.checked, takeLauncher: takeLauncher.checked });
      await reload();
      notice(`${old.name} is imported. The nativefier version is still on your disk until you move it to the Trash.`, {
        actions: [h('button', { class: 'primary', onclick: act(() => call('open', id)) }, `Open ${old.name}`)],
      });
    } finally {
      button.textContent = 'Import';
    }
  }));
  return h('div', {},
    h('label', { class: 'check' }, copyLogins, h('span', {}, 'Stay signed in',
      h('small', {}, old.profile ? `Copies the login data. Quit ${old.name} first. Its caches are left behind.` : 'This app has no login data.'))),
    h('label', { class: 'check' }, takeLauncher, h('span', {}, 'Replace the old launcher',
      h('small', {}, 'Your menu entry and dock favourite open the new version. The old launcher comes back if you remove the app.'))),
    h('div', { class: 'row' }, button, h('button', { type: 'button', onclick: close }, 'Cancel')));
}

// ---- One app ----

const PERMISSIONS = {
  notifications: ['Notifications', 'Message alerts on your desktop'],
  microphone: ['Microphone', 'Voice messages and calls'],
  camera: ['Camera', 'Video calls'],
  screen: ['Screen sharing', 'You always choose which window or screen'],
  location: ['Location', 'Your approximate position'],
  clipboard: ['Read clipboard', 'Pasting with Ctrl+V always works'],
};

function appView() {
  const app = data.apps.find((a) => a.id === view.id);
  const save = (patch) => act(async () => {
    try {
      await call('update', app.id, patch);
    } finally {
      data = await call('snapshot');
    }
  })();
  const restartNote = (saved) => saved.then(() => {
    if (activity.running[app.id] && $('notice').hidden) {
      notice('Saved. This takes effect when the app is opened again.', { actions: [h('button', { onclick: act(async () => { await call('restart', app.id); }) }, `Restart ${app.name}`)] });
    }
  });

  const buttons = h('div', { class: 'row' });
  const status = h('dd');
  const memory = h('dd');
  const cpu = h('dd');
  const engine = h('dd');
  const storage = h('dd');
  const opened = h('dd');
  const cacheButton = h('button', { onclick: act(async () => { await call('clearCache', app.id); await measure(); }) }, 'Clear cache');
  let shown;
  onActivity = () => {
    const p = activity.running[app.id];
    status.textContent = p ? `${p.asleep ? 'Asleep, open' : 'Running'} since ${new Date(p.startedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : 'Not running';
    memory.textContent = p ? `${bytes(p.memory)} in ${plural(p.processes, 'process', 'processes')}` : '–';
    cpu.textContent = p ? percent(p.cpu) : '–';
    engine.textContent = `Electron ${activity.shared.version}, Chromium ${activity.runtime.installed.find((r) => r.version === activity.shared.version)?.chrome.split('.')[0]}`;
    opened.replaceChildren(when(activity.opened[app.id]));
    const size = sizes?.apps[app.id];
    storage.textContent = size ? `${bytes(size.total)}, of which ${bytes(size.cache)} cache` : 'Measuring';
    if (Boolean(p) === shown) return;
    shown = Boolean(p);
    buttons.replaceChildren(...(p ? [
      h('button', { onclick: act(() => call('restart', app.id)) }, 'Restart'),
      h('button', { onclick: act(() => call('quit', app.id)) }, 'Quit'),
      h('button', { class: 'primary', onclick: act(() => call('open', app.id)) }, 'Show window'),
    ] : [h('button', { class: 'primary', onclick: act(() => call('open', app.id)) }, 'Open')]));
  };

  const text = (key, props = {}) => h('input', { value: app[key], onchange: (e) => save({ [key]: e.target.value }), ...props });
  const toggle = (key, label, note) => h('label', { class: 'setting' },
    h('span', {}, label, note && h('small', {}, note)),
    h('input', { type: 'checkbox', checked: app.settings[key], onchange: (e) => save({ settings: { [key]: e.target.checked } }) }));

  const zoom = h('select', { onchange: (e) => save({ settings: { zoom: Number(e.target.value) } }) },
    [...new Set([0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, app.settings.zoom])].sort((a, b) => a - b)
      .map((z) => h('option', { value: z, selected: z === app.settings.zoom }, `${Math.round(z * 100)}%`)));

  const logins = h('p', { class: 'quiet' }, 'Checking');
  call('logins').then(({ entries }) => {
    const mine = entries.filter((e) => e.apps.includes(app.id));
    logins.textContent = mine.length
      ? `${plural(mine.length, 'login')} for this site: ${mine.slice(0, 4).map((e) => e.username || 'no username').join(', ')}${mine.length > 4 ? ' and more' : ''}. Click a sign-in field in the app to fill one in.`
      : 'No saved logins for this site.';
  }).catch((error) => { logins.textContent = error.message; });

  return [
    h('button', { class: 'plain row', style: 'margin-left: -10px', onclick: () => go('apps') }, icon('back'), 'Apps'),
    h('div', { class: 'title' }, picture(app.icon), h('div', {}, h('h1', {}, app.name), h('p', { class: 'quiet' }, app.url)), buttons),
    h('div', { class: 'columns' },
      h('div', { class: 'stack' },
        h('section', {}, h('h2', {}, 'Permissions'),
          Object.entries(PERMISSIONS).map(([key, [label, note]]) => h('fieldset', { class: 'setting', 'aria-label': label },
            h('span', {}, label, h('small', {}, note)),
            h('div', { class: 'choice' }, ['allow', 'ask', 'block'].map((value) => h('label', {},
              h('input', { type: 'radio', name: key, value, checked: app.permissions[key] === value, onchange: () => save({ permissions: { [key]: value } }) }),
              value[0].toUpperCase() + value.slice(1))))))),
        h('section', {}, h('h2', {}, 'Settings'),
          h('label', { class: 'setting' }, h('span', {}, 'Name'), text('name', { maxLength: 60 })),
          h('label', { class: 'setting' }, h('span', {}, 'Address'), text('url', { spellcheck: false })),
          h('label', { class: 'setting' }, h('span', {}, 'Menu category'),
            h('select', { onchange: (e) => save({ settings: { category: e.target.value } }) },
              data.categories.map((c) => h('option', { value: c, selected: c === app.settings.category }, c)))),
          h('label', { class: 'setting' }, h('span', {}, 'Zoom'), zoom),
          toggle('staySignedIn', 'Stay signed in', 'Keeps logins that the site would normally forget when the app closes'),
          toggle('background', 'Keep running when closed', 'Closing the window hides it. A tray icon brings it back.'),
          toggle('autostart', 'Open when I log in to this computer'),
          h('div', { class: 'setting' }, h('span', {}, 'Always on', h('small', {}, app.messaging
            ? 'Recognised as a messaging app, so this starts switched on. If you turn it off, no messages arrive while the app sleeps.'
            : 'When off, the app goes to sleep after 5 minutes minimised or fully covered, which frees its memory. It loads again when you return.')),
          alwaysOnSwitch(app)),
          h('label', { class: 'setting tall' }, h('span', {}, 'Other sites that open inside this app',
            h('small', {}, 'One per line. Links anywhere else open in your browser. Add a company login page here if signing in ends up in the browser.')),
          h('textarea', { spellcheck: false, value: app.settings.extraDomains.join('\n'), placeholder: 'login.example.com',
            onchange: (e) => save({ settings: { extraDomains: e.target.value.split(/[\s,]+/).filter(Boolean) } }) })),
          h('label', { class: 'setting tall' }, h('span', {}, 'Custom CSS', h('small', {}, 'Changes how the site looks in this app')),
            h('textarea', { spellcheck: false, value: app.settings.customCss, onchange: (e) => save({ settings: { customCss: e.target.value } }) })),
          h('label', { class: 'setting tall' }, h('span', {}, 'User agent', h('small', {}, 'What the app tells sites it is. Leave empty to appear as the current Chrome.')),
            h('input', { spellcheck: false, value: app.settings.userAgent, onchange: (e) => restartNote(save({ settings: { userAgent: e.target.value.trim() } })) })))),
      h('div', { class: 'stack' },
        h('section', {}, h('h2', {}, 'Status'), h('dl', { class: 'facts' },
          h('dt', {}, 'State'), status, h('dt', {}, 'Memory'), memory, h('dt', {}, 'Processor'), cpu, h('dt', {}, 'Engine'), engine,
          h('dt', {}, 'Created'), h('dd', {}, when(app.createdAt)), h('dt', {}, 'Changed'), h('dd', {}, when(app.updatedAt)),
          h('dt', {}, 'Last opened'), opened)),
        h('section', {}, h('h2', {}, 'Storage'), h('dl', { class: 'facts', style: 'margin-bottom: 12px' },
          h('dt', {}, 'Size'), storage, h('dt', {}, 'Folder'), h('dd', {}, app.location), h('dt', {}, 'Launcher'), h('dd', {}, app.launcher)),
        h('div', { class: 'row' }, h('button', { onclick: act(() => call('openFolder', app.id)) }, 'Open folder'), cacheButton)),
        h('section', {}, h('h2', {}, 'Saved logins'), logins),
        h('section', {}, h('h2', {}, 'Remove'), h('div', { class: 'row' },
          h('button', { class: 'danger', onclick: act(async () => {
            const yes = await confirmThat({ title: `Sign out of ${app.name}?`, text: 'This erases the app’s cookies, saved site data and cache on this computer. The app itself stays.', action: 'Sign out and erase' });
            if (!yes) return;
            await call('signOut', app.id);
            await measure();
            notice(`${app.name} is signed out.`);
          }) }, 'Sign out'),
          h('button', { class: 'danger', onclick: act(async () => {
            const yes = await confirmThat({ title: `Remove ${app.name}?`, text: 'This deletes the app, its launcher and its login data from this computer. Your account on the site is not affected.', action: `Remove ${app.name}` });
            if (!yes) return;
            await call('remove', app.id);
            view = { name: 'apps' };
            await reload();
            notice(`${app.name} is removed.`);
          }) }, 'Remove app'))))),
  ];
}

// ---- Passwords ----

function passwordsView() {
  const content = h('div', {}, h('p', { class: 'quiet' }, 'Unlocking'));
  const importButton = h('button', { class: 'primary', onclick: act(async () => {
    const result = await call('importCsv');
    if (!result) return;
    await show();
    const parts = [`${plural(result.added, 'login')} added`];
    if (result.updated) parts.push(`${result.updated} updated`);
    if (result.unchanged) parts.push(`${result.unchanged} already saved`);
    if (result.skipped) parts.push(`${plural(result.skipped, 'row')} skipped, without a web address or password`);
    notice(`${parts.join(', ')}. The CSV file still holds these passwords as plain text.`, {
      actions: [h('button', { class: 'danger', onclick: act(async () => {
        const yes = await confirmThat({ title: 'Delete the CSV file?', text: `${result.file} is deleted for good, not moved to the Trash.`, action: 'Delete file' });
        if (!yes) return;
        await call('deleteCsv', result.file);
        notice('The CSV file is deleted. The logins stay in Casement.');
      }) }, 'Delete the file')],
    });
  }) }, 'Import CSV');

  async function show() {
    const { encrypted, entries } = await call('logins');
    importButton.disabled = !encrypted;
    if (!encrypted) {
      content.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'No keyring found'),
        h('p', {}, 'Casement encrypts passwords with a key from your system keyring, and none is available. Install or unlock GNOME Keyring or KWallet, then open Casement again.')));
      return;
    }
    content.replaceChildren(addLogin(show), entries.length ? loginTable(entries, show) : h('div', { class: 'empty' },
      h('h2', {}, 'Bring your passwords along'),
      h('p', {}, 'Import a CSV file from your browser or password manager. When you click a sign-in field in one of your apps, Casement offers the logins saved for that site.'),
      h('ul', {},
        h('li', {}, 'Chrome, Edge, Brave: open Password Manager, then Settings, then Export passwords'),
        h('li', {}, 'Firefox: open Passwords, then the menu, then Export passwords'),
        h('li', {}, 'Bitwarden, 1Password, LastPass, KeePassXC, Dashlane, Proton Pass: export as CSV')),
      h('p', { class: 'quiet' }, 'Passwords are encrypted on this computer and never sent anywhere except the site you fill them in on.')));
  }
  show().catch((error) => content.replaceChildren(h('p', { class: 'warn' }, error.message)));
  return [h('div', { class: 'head' }, h('h1', {}, 'Passwords')), h('div', { class: 'row' }, importButton), content];
}

function addLogin(done) {
  const address = h('input', { placeholder: 'example.com', spellcheck: false });
  const username = h('input', { autocomplete: 'off', spellcheck: false });
  const password = h('input', { type: 'password', autocomplete: 'off' });
  return h('details', { style: 'margin-top: 14px' }, h('summary', {}, 'Add one login by hand'),
    h('form', {
      class: 'fields', style: 'max-width: 420px; margin-top: 12px',
      onsubmit: (event) => {
        event.preventDefault();
        act(async () => {
          await call('addLogin', { address: address.value, username: username.value, password: password.value });
          await done();
          notice('Login saved.');
        })();
      },
    },
    h('label', { class: 'field' }, h('span', {}, 'Website'), address),
    h('label', { class: 'field' }, h('span', {}, 'Username or email'), username),
    h('label', { class: 'field' }, h('span', {}, 'Password'), password),
    h('div', {}, h('button', { type: 'submit' }, 'Save login'))));
}

function loginTable(entries, done) {
  const LIMIT = 200;
  const body = h('tbody');
  const count = h('p', { class: 'quiet' });
  const search = h('input', { type: 'search', class: 'search', placeholder: 'Search site or username', 'aria-label': 'Search saved logins', oninput: () => fill() });
  const nameOf = (id) => data.apps.find((a) => a.id === id)?.name;
  function row(entry) {
    const password = h('code', {}, '••••••••');
    const reveal = h('button', { class: 'plain', onclick: act(async () => {
      const hidden = reveal.textContent === 'Show';
      password.textContent = hidden ? await call('revealLogin', entry.id) : '••••••••';
      reveal.textContent = hidden ? 'Hide' : 'Show';
    }) }, 'Show');
    return h('tr', {},
      h('td', {}, entry.host), h('td', {}, entry.username || h('span', { class: 'quiet' }, 'No username')),
      h('td', {}, password, ' ', reveal),
      h('td', { class: 'optional quiet' }, entry.apps.map(nameOf).filter(Boolean).join(', ') || '–'),
      h('td', {}, h('button', { class: 'plain danger', 'aria-label': `Delete the login for ${entry.host}`, onclick: act(async () => {
        const yes = await confirmThat({ title: `Delete the login for ${entry.host}?`, text: `${entry.username || 'This login'} is removed from Casement. Your account on the site is not affected.`, action: 'Delete login' });
        if (!yes) return;
        await call('removeLogin', entry.id);
        await done();
      }) }, 'Delete')));
  }
  function fill() {
    const words = search.value.trim().toLowerCase();
    const matches = entries.filter((e) => !words || `${e.host} ${e.username} ${e.name}`.toLowerCase().includes(words));
    // Logins your apps can use come first.
    matches.sort((a, b) => Boolean(b.apps.length) - Boolean(a.apps.length));
    body.replaceChildren(...matches.slice(0, LIMIT).map(row));
    count.textContent = !matches.length ? 'No login matches your search.'
      : matches.length > LIMIT ? `Showing ${LIMIT} of ${matches.length.toLocaleString('en')}. Search to find the rest.` : plural(matches.length, 'login');
  }
  fill();
  return h('div', { style: 'margin-top: 18px' }, h('div', { class: 'row' }, search, count,
    h('button', { class: 'plain danger', style: 'margin-left: auto', onclick: act(async () => {
      const yes = await confirmThat({ title: 'Delete all saved logins?', text: `All ${entries.length.toLocaleString('en')} logins are removed from Casement. Your browser and password manager keep theirs.`, action: 'Delete all' });
      if (!yes) return;
      await call('clearLogins');
      await done();
    }) }, 'Delete all')),
  h('div', { class: 'table', style: 'margin-top: 8px' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'Site'), h('th', {}, 'Username'), h('th', {}, 'Password'), h('th', { class: 'optional' }, 'Used by'), h('th', {}))), body)));
}

// ---- Browser engine ----

function engineView() {
  const status = h('div');
  const waiting = h('div');
  const storage = h('dd');
  const check = h('button', { class: 'primary', onclick: act(async () => {
    await call('checkForUpdate');
    await new Promise((resolve) => setTimeout(resolve, 600));
    activity = await call('activity');
    onActivity();
  }) }, 'Check for updates');
  const option = (key, label, note) => h('label', { class: 'setting' }, h('span', {}, label, h('small', {}, note)),
    h('input', { type: 'checkbox', checked: data.config[key], onchange: (e) => act(async () => {
      await call('configure', { [key]: e.target.checked });
      data.config[key] = e.target.checked;
      engineNote();
    })() }));
  const facts = h('dl', { class: 'facts', style: 'margin: 18px 0 20px; max-width: 520px' });
  const back = h('div');

  onActivity = () => {
    const { runtime } = activity;
    check.disabled = Boolean(runtime.phase);
    storage.textContent = `${bytes(sizes?.engines)}, shared by all apps`;
    facts.replaceChildren(
      h('dt', {}, 'Version'), h('dd', {}, `Electron ${runtime.current}`),
      h('dt', {}, 'Memory'), h('dd', {}, `${bytes(activity.shared.memory)}, shared by all open windows`),
      h('dt', {}, 'Chromium'), h('dd', {}, runtime.chrome || 'Unknown'),
      h('dt', {}, 'Last checked'), h('dd', {}, when(runtime.lastCheckedAt)),
      h('dt', {}, 'Last updated'), h('dd', {}, when(runtime.updatedAt || runtime.installed.find((r) => r.version === runtime.current)?.installedAt)),
      h('dt', {}, 'Storage'), storage);

    if (runtime.phase) {
      status.replaceChildren(h('p', { style: 'margin-bottom: 8px' }, $('engine-note').textContent),
        h('progress', runtime.phase === 'downloading' ? { max: 1, value: runtime.progress } : {}));
    } else if (runtime.error) {
      status.replaceChildren(h('p', { class: 'warn' }, `The last update did not finish. ${runtime.error} Your apps keep working on the current engine, and Casement tries again tomorrow.`));
    } else if (runtime.skipped) {
      status.replaceChildren(h('p', {}, `You went back from ${runtime.skipped}. Automatic updates continue with the next version. Check for updates to install ${runtime.skipped} again.`));
    } else {
      status.replaceChildren(h('p', {}, runtime.latest === runtime.current ? 'Your apps run on the newest engine.' : 'Casement has not checked for updates yet.'));
    }

    waiting.replaceChildren(...(outdated() ? [
      h('p', { style: 'margin: 16px 0 8px' }, `Electron ${runtime.current} is ready. Casement and your open apps still run on ${activity.shared.version}.`),
      h('button', { class: 'primary', onclick: act(() => call('restartAll')) }, 'Restart Casement and open apps'),
    ] : []));

    back.replaceChildren(...(runtime.previous ? [h('section', { class: 'section' },
      h('h2', {}, 'Go back'),
      h('p', { class: 'quiet' }, `If an app misbehaves since the last update, return to Electron ${runtime.previous}. It has fewer security fixes.`),
      h('button', { disabled: Boolean(runtime.phase), onclick: act(async () => { await call('goBack'); await reload(); notice('Restart Casement to finish going back.', { actions: [h('button', { onclick: act(() => call('restartAll')) }, 'Restart')] }); }) }, `Use ${runtime.previous} again`))] : []));
  };

  return [
    h('div', { class: 'head' }, h('h1', {}, 'Browser engine')),
    h('p', { class: 'quiet', style: 'margin-bottom: 16px' }, 'All your apps share one copy of Chromium. When it is updated, every app is updated.'),
    status, waiting, facts,
    h('div', { class: 'row' }, check),
    h('div', { style: 'max-width: 620px; margin-top: 20px' },
      option('autoUpdate', 'Update automatically', 'Checks once a day while Casement or one of your apps is open. Each update is verified and tested before your apps use it. The earlier engine is deleted after a week.'),
      option('hardwareAcceleration', 'Use the graphics card', 'Turn this off if windows flicker or stay blank. Takes effect after a restart.')),
    back,
    h('section', { class: 'section', style: 'max-width: 620px' },
      h('h2', {}, 'About'),
      h('p', {}, `Casement ${data.version}. Copyright © 2026 Dhia Ben Hamouda.`),
      h('p', { class: 'quiet', style: 'margin: 8px 0 12px' }, 'You may share and change Casement under the GNU Affero General Public License 3, as long as you keep this credit. It comes with no warranty.'),
      h('div', { class: 'row' },
        h('button', { onclick: act(() => call('openLicense')) }, 'License'),
        h('button', { onclick: act(() => call('openTerms')) }, 'Credit terms'),
        h('button', { onclick: act(() => call('openSource')) }, 'Source code')),
      h('p', { class: 'quiet', style: 'margin-top: 16px' }, `Everything is stored in ${data.root}.`)),
  ];
}

// ---- Start ----

for (const button of document.querySelectorAll('nav button')) button.addEventListener('click', () => go(button.dataset.view));

function handle(request) {
  if (request?.add) {
    draftAddress = request.add;
    go('apps');
    document.querySelector('.add').requestSubmit();
  } else if (request?.show) go('app', request.show);
}
casement.onRequest(async (request) => {
  await reload();
  handle(request);
});

reload().then(async () => {
  handle(await casement.request());
  poll();
}).catch((error) => notice(error.message, { error: true }));
