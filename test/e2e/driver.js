// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { root } = require('../../src/lib/paths');
const { engineIn } = require('../../src/lib/platform');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const started = new Set();

async function until(what, check, timeout = 6000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${what}${last ? `: ${last.message}` : ''}`);
}

class Target {
  constructor(url) {
    this.socket = new WebSocket(url);
    this.pending = new Map();
    this.next = 1;
    this.socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      this.pending.get(message.id)?.(message);
    };
    this.open = new Promise((resolve, reject) => {
      this.socket.onopen = resolve;
      this.socket.onerror = () => reject(new Error('no connection'));
    });
  }

  async send(method, params = {}) {
    await this.open;
    const id = this.next++;
    const { result, error } = await new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.socket.send(JSON.stringify({ id, method, params }));
    });
    if (error) throw new Error(`${method}: ${error.message}`);
    return result;
  }

  async eval(expression, extra = {}) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true, userGesture: true, ...extra,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }

  async click(x, y) {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await this.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
  }

  async clickOn(expression) {
    const { x, y } = await this.eval(`(() => { const el = ${expression}; el.scrollIntoView({ block: 'nearest' });
      const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await this.click(x, y);
  }

  async type(text) {
    await this.send('Input.insertText', { text });
  }

  async screenshot(name, scheme = 'light') {
    await this.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await sleep(250); // Colours fade over.
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(process.env.E2E_OUT, `${name}.png`), Buffer.from(data, 'base64'));
  }
}

let port = 20000 + Math.floor(Math.random() * 20000);

// Starts any Electron program with its page and main process open to the test.
function start(command, args, env = {}) {
  const pagePort = port++;
  const mainPort = port++;
  const child = spawn(command, [...args, `--remote-debugging-port=${pagePort}`, `--inspect=${mainPort}`], {
    env: { ...process.env, ...env },
    stdio: ['ignore', 'ignore', process.env.VERBOSE ? 'inherit' : 'ignore'],
  });
  started.add(child);
  const exited = new Promise((resolve) => child.on('exit', (code) => {
    started.delete(child);
    resolve(code);
  }));
  const debuggers = [];
  const targets = async (p) => (await fetch(`http://127.0.0.1:${p}/json/list`)).json();
  return {
    child,
    exited,
    page: ({ match = (url) => /^(https?|file):/.test(url), ready = 'complete', timeout } = {}) => until('a page', async () => {
      const found = (await targets(pagePort)).find((t) => t.type === 'page' && match(t.url));
      if (!found) return null;
      // The list shows an address before the page itself has arrived.
      const target = new Target(found.webSocketDebuggerUrl);
      const loaded = await target.eval(`(document.readyState === ${JSON.stringify(ready)} || document.readyState === 'complete') && location.href`);
      return loaded && match(loaded) && target;
    }, timeout),
    pages: async () => (await targets(pagePort)).filter((t) => t.type === 'page').map((t) => t.url),
    // Code run here can use `electron`.
    main: () => until('the main process', async () => {
      const [found] = await targets(mainPort);
      const target = new Target(found.webSocketDebuggerUrl);
      debuggers.push(target);
      const evaluate = target.eval.bind(target);
      target.eval = (code) => evaluate(`{ const electron = process.mainModule.require('electron'); ${code} }`, { includeCommandLineAPI: true });
      await target.eval('electron.app.whenReady().then(() => true)');
      return target;
    }),
    async quit() {
      // Node does not exit while a debugger is attached.
      for (const target of debuggers) target.socket.close();
      child.kill('SIGTERM');
      await until('the program to quit', () => child.exitCode !== null || child.signalCode !== null);
    },
  };
}

const engine = () => engineIn(fs.realpathSync(path.join(root, 'current')));
const startConsole = (...args) => start(engine(), [path.join(root, 'app'), ...args], { CASEMENT_HOME: root });
const startApp = (id) => start(engine(), [path.join(root, 'app'), `--casement-run=${id}`], { CASEMENT_HOME: root });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#c33"/></svg>';

// A small site with a login form, cookies and storage.
async function startSite() {
  const seen = { cookies: [], agents: [] };
  const server = http.createServer((request, response) => {
    seen.cookies.push(request.headers.cookie || '');
    seen.agents.push(request.headers['user-agent']);
    const send = (type, body, headers = {}) => response.writeHead(200, { 'content-type': type, ...headers }).end(body);
    const page = (body, headers) => send('text/html', `<!doctype html><title>(3) Chatter | Talk to people</title>
      <link rel="icon" href="/small.png" sizes="16x16"><link rel="manifest" href="/manifest.json"><body style="margin:40px">${body}`, headers);
    if (request.url === '/manifest.json') return send('application/json', JSON.stringify({ short_name: 'Chatter', icons: [{ src: '/icon.svg', sizes: 'any' }] }));
    if (request.url === '/icon.svg') return send('image/svg+xml', SVG);
    if (request.url.endsWith('.png')) return send('image/png', PNG);
    if (request.url === '/login') {
      return page(`<form onsubmit="return false"><p><input id="user" name="email" style="width:260px;height:30px">
        <p style="margin-top:120px"><input id="pass" type="password" style="width:260px;height:30px"></form>
        <script>window.events=[];document.addEventListener('input',e=>events.push(e.target.id));</script>`);
    }
    if (request.url === '/signin') return page('signed in', { 'set-cookie': ['sid=abc; Path=/; HttpOnly', 'pref=1; Path=/; Max-Age=9999'] });
    if (request.url === '/away') return response.writeHead(302, { location: 'http://outside.example/' }).end();
    return page('<a id="out" href="http://outside.example/page">out</a> <a id="pop" target="_blank" href="/login">pop</a> <a id="shim" target="_blank" href="/away">shim</a>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, seen, close: () => { server.closeAllConnections(); server.close(); } };
}

function stopAll() {
  for (const child of started) child.kill('SIGKILL');
}

module.exports = { root, sleep, until, start, startConsole, startApp, startSite, stopAll };
