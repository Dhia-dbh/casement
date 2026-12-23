// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// Offers saved logins on sign-in forms. Runs apart from the page's own scripts:
// the page cannot read the list, and only sees a login after a real click or key press.
const { ipcRenderer } = require('electron');

const USERNAME = /^(user(name|id)?|login(id|fmt|name)?|email(address)?|e-mail|identifier|account(name)?|session_key|session\[username_or_email\])$/i;

const isVisible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const isUsable = (el) => el instanceof HTMLInputElement && !el.disabled && !el.readOnly && isVisible(el);
const hint = (el) => (el.getAttribute('autocomplete') || '').toLowerCase();

const isPassword = (el) => isUsable(el) && el.type === 'password' && !hint(el).includes('new-password') && !hint(el).includes('one-time-code');
const isTextual = (el) => isUsable(el) && ['text', 'email', 'tel', ''].includes(el.type);

function inputsAround(el) {
  return [...(el.form || el.getRootNode()).querySelectorAll('input')];
}

// The text field just before the password is the username.
function usernameFor(password) {
  const inputs = inputsAround(password);
  return inputs.slice(0, inputs.indexOf(password)).filter(isTextual).pop() || null;
}

function isUsername(el) {
  if (!isTextual(el)) return false;
  if (hint(el).includes('username') || USERNAME.test(el.name) || USERNAME.test(el.id)) return true;
  return inputsAround(el).some((other) => isPassword(other) && usernameFor(other) === el);
}

function setValue(el, value) {
  el.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
  el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText', data: value }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function fill(field, login) {
  const password = isPassword(field) ? field : inputsAround(field).find(isPassword);
  const username = isPassword(field) ? usernameFor(field) : field;
  if (username && login.username) setValue(username, login.username);
  if (password) setValue(password, login.password);
  close();
}

let panel = null;
let lastField = null;

function close() {
  panel?.host.remove();
  panel = null;
}

const STYLE = `
  :host { all: initial; }
  .list { box-sizing: border-box; font: 14px/1.35 system-ui, sans-serif; background: #fff; color: #16201d;
    border: 1px solid #c3ccc8; border-radius: 8px; box-shadow: 0 6px 20px rgb(0 0 0 / .18); overflow: auto; max-height: 260px; padding: 4px; }
  button { all: unset; box-sizing: border-box; display: block; width: 100%; padding: 7px 10px; border-radius: 5px; cursor: pointer; }
  button:hover, button:focus { background: #dcebe6; }
  b, small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  b { font-weight: 600; } small { font-size: 12px; color: #4c5a55; }
  @media (prefers-color-scheme: dark) {
    .list { background: #1d2422; color: #e8eeeb; border-color: #3b4642; }
    button:hover, button:focus { background: #2c3f39; } small { color: #a9b6b1; }
  }`;

function position() {
  if (!panel) return;
  if (!panel.field.isConnected || !isVisible(panel.field)) return close();
  const box = panel.field.getBoundingClientRect();
  const width = Math.max(240, Math.min(box.width, 420));
  const height = panel.list.offsetHeight;
  const below = box.bottom + 4 + height <= innerHeight || box.top < height + 4;
  Object.assign(panel.host.style, {
    left: `${Math.max(4, Math.min(box.left, innerWidth - width - 4))}px`,
    top: `${below ? box.bottom + 4 : box.top - height - 4}px`,
    width: `${width}px`,
  });
}

async function offer(field) {
  if (panel?.field === field) return;
  const logins = await ipcRenderer.invoke('logins:list');
  if (!logins.length || !field.isConnected || field.getRootNode().activeElement !== field) return;
  close();
  const host = document.createElement('div');
  Object.assign(host.style, { all: 'initial', position: 'fixed', zIndex: '2147483647' });
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = STYLE;
  const list = document.createElement('div');
  list.className = 'list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Saved logins');
  for (const login of logins) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'option');
    const name = document.createElement('b');
    name.textContent = login.username || 'No username';
    const site = document.createElement('small');
    site.textContent = `Saved for ${login.host}`;
    button.append(name, site);
    // Keep the focus in the field, so the page does not react to it leaving.
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', async (event) => {
      if (!event.isTrusted) return;
      const chosen = await ipcRenderer.invoke('logins:get', login.id);
      if (chosen) fill(field, chosen);
    });
    list.append(button);
  }
  list.addEventListener('keydown', (event) => {
    const buttons = [...list.children];
    const index = buttons.indexOf(root.activeElement);
    if (event.key === 'ArrowDown') buttons[Math.min(index + 1, buttons.length - 1)].focus();
    else if (event.key === 'ArrowUp') (buttons[index - 1] || field).focus();
    else if (event.key === 'Escape') { field.focus(); close(); }
    else if (event.key === 'Enter') root.activeElement.click();
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  root.append(style, list);
  document.documentElement.append(host);
  panel = { host, list, field };
  position();
}

function consider(el) {
  if (!(el instanceof HTMLInputElement)) return;
  lastField = el;
  if (isPassword(el) || isUsername(el)) offer(el);
}

addEventListener('focusin', (event) => {
  const el = event.composedPath()[0];
  if (panel && el !== panel.field && event.target !== panel.host) close();
  consider(el);
}, true);
addEventListener('mousedown', (event) => {
  if (panel && event.target !== panel.host && event.composedPath()[0] !== panel.field) close();
  else if (!panel) consider(event.composedPath()[0]);
}, true);
addEventListener('keydown', (event) => {
  if (!panel || !event.isTrusted || event.composedPath()[0] !== panel.field) return;
  if (event.key === 'ArrowDown') panel.list.firstChild.focus();
  else if (event.key === 'Escape') close();
  else return;
  event.preventDefault();
  event.stopPropagation();
}, true);
addEventListener('scroll', position, { capture: true, passive: true });
addEventListener('resize', position, { passive: true });

// Pages that focus their login field while loading.
addEventListener('DOMContentLoaded', () => setTimeout(() => {
  if (document.activeElement) consider(document.activeElement);
}, 300));

ipcRenderer.on('logins:insert', (_event, login) => {
  if (lastField?.isConnected) fill(lastField, login);
});

// Lets Casement put a page to sleep once nobody can see it. A window that is
// minimised, or completely covered by others, counts as hidden.
if (window === window.top) {
  document.addEventListener('visibilitychange', () => ipcRenderer.send('page:hidden', document.hidden));
}
