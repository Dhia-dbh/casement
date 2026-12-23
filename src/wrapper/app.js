// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { app, BrowserWindow, Menu, Tray, clipboard, desktopCapturer, ipcMain, nativeImage, screen, session, shell } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../lib/paths');
const store = require('../lib/store');
const desktop = require('../lib/desktop');
const domains = require('../lib/domains');
const { Vault } = require('../lib/vault');
const cipher = require('./cipher');
const permissions = require('./permissions');
const { keepSignedIn, addImported } = require('./cookies');

const vault = new Vault(paths.vault, cipher);
const OFFLINE = path.join(__dirname, 'offline.html');
const isOffline = (url) => url.startsWith('file:') && url.includes('/wrapper/offline.html');
const SLEEP_AFTER = Number(process.env.CASEMENT_SLEEP_AFTER) || 5 * 60 * 1000;

const WEB_PREFERENCES = {
  preload: path.join(__dirname, 'preload.js'),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  spellcheck: true,
};

// Windows and notifications created inside `work` belong to this app on the desktop.
// The name is read at that moment, so it is put back right after.
function withIdentity(desktopFile, work) {
  app.setDesktopName(desktopFile);
  try {
    return work();
  } finally {
    app.setDesktopName(desktop.CONSOLE_FILE);
  }
}

// One website: its windows, login data and settings.
class SiteApp {
  constructor(id, onClosed) {
    this.id = id;
    this.definition = store.get(id);
    this.files = store.dirs(id);
    this.session = session.fromPath(this.files.profile);
    this.startedAt = Date.now();
    this.onClosed = onClosed;
    this.main = null;
    this.tray = null;
    this.quitting = false;
    this.asleep = false;
    this.learned = []; // domains the start page redirected to
    this.prepareSession();
  }

  inApp(url) {
    return domains.inScope(this.definition, url, this.learned);
  }

  // A session outlives its app's windows, so this may run again for the same one.
  prepareSession() {
    const ses = this.session;
    ses.setUserAgent(this.definition.settings.userAgent || app.userAgentFallback);
    permissions.apply(ses, {
      getApp: () => this.definition,
      learned: () => this.learned,
      asApp: (work) => withIdentity(this.definition.desktopFile, work),
      save: (answers) => { this.definition = store.update(this.id, { permissions: answers }); },
    });
    ses.setDisplayMediaRequestHandler((request, callback) => this.shareScreen(request, callback));
    ses.cookies.removeAllListeners('changed');
    this.saveLogin = keepSignedIn(ses, () => this.definition.settings.staySignedIn);
  }

  async open() {
    store.saveState(this.id, { lastOpenedAt: Date.now() });
    this.watchDefinition();
    this.createWindow();
    this.updateTray();
    await addImported(this.session, this.files.importedCookies);
    if (!this.main.isDestroyed()) this.main.loadURL(this.definition.url);
  }

  windows() {
    return BrowserWindow.getAllWindows().filter((w) => w.webContents.session === this.session);
  }

  pids() {
    const frames = this.windows().flatMap((w) => (w.webContents.isCrashed() ? [] : w.webContents.mainFrame.framesInSubtree));
    return [...new Set(frames.map((f) => f.osProcessId))];
  }

  createWindow() {
    const saved = store.state(this.id);
    const { definition, files } = this;
    const main = withIdentity(definition.desktopFile, () => new BrowserWindow({
      ...visibleBounds(saved.bounds),
      minWidth: 320,
      minHeight: 240,
      title: definition.name,
      icon: files.icon,
      autoHideMenuBar: true,
      backgroundColor: '#ffffff',
      webPreferences: { ...WEB_PREFERENCES, session: this.session },
    }));
    this.main = main;
    main.setMenu(this.menu());
    if (saved.maximized) main.maximize();

    main.on('close', (event) => {
      store.saveState(this.id, { bounds: main.getNormalBounds(), maximized: main.isMaximized() });
      if (this.definition.settings.background && !this.quitting) {
        event.preventDefault();
        main.hide();
      }
    });
    main.on('closed', () => this.closed());
    main.on('page-title-updated', (_event, title) => this.setBadge(Number(title.match(/^\((\d+)\+?\)/)?.[1] || 0)));

    let nap;
    const away = () => {
      clearTimeout(nap);
      nap = setTimeout(() => this.sleep(), SLEEP_AFTER);
    };
    const back = () => {
      clearTimeout(nap);
      this.wake();
    };
    main.on('minimize', away).on('hide', away).on('restore', back).on('show', back).on('focus', back);

    // If the start page redirects to another site (a renamed product, for example),
    // that site counts as part of the app.
    const contents = main.webContents;
    contents.once('did-navigate', (_event, url) => {
      if (domains.isWeb(url) && !this.inApp(url) && !domains.isSignIn(url)) this.learned.push(new URL(url).hostname);
    });
    contents.on('did-fail-load', (_event, code, _description, url, isMainFrame) => {
      const ABORTED = -3;
      if (isMainFrame && code !== ABORTED && !isOffline(url)) {
        main.loadFile(OFFLINE, { query: { name: this.definition.name, url } });
      }
    });
    let lastCrash = 0;
    contents.on('render-process-gone', (_event, { reason }) => {
      if (reason === 'clean-exit' || this.asleep) return;
      if (Date.now() - lastCrash > 30000) contents.reload();
      lastCrash = Date.now();
    });
  }

  // Ends the page's processes while nobody is looking at it. Only for apps set to do so.
  // No other app is affected: processes are never shared between logins.
  sleep() {
    const contents = this.main.webContents;
    if (!this.definition.settings.sleep || this.asleep || this.windows().length > 1 || contents.isCurrentlyAudible()) return;
    this.asleep = true;
    for (const pid of this.pids()) process.kill(pid, 'SIGKILL');
  }

  wake() {
    if (!this.asleep) return;
    this.asleep = false;
    this.main.webContents.reload();
  }

  show() {
    const { main } = this;
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
  }

  // Closes the app and waits until its login data is on disk.
  async quit() {
    this.quitting = true;
    const closed = new Promise((resolve) => { this.whenClosed = resolve; });
    this.main.close();
    const late = new Promise((resolve) => { setTimeout(resolve, 10000, 'late'); });
    if (await Promise.race([closed, late]) !== 'late') return;
    this.quitting = false;
    throw new Error('The app is still open. It may be asking you to confirm something in its window.');
  }

  async closed() {
    this.watcher?.close();
    this.tray?.destroy();
    this.setBadge(0);
    for (const window of this.windows()) window.destroy();
    await this.saveLogin().catch(() => {});
    this.onClosed();
    this.whenClosed?.();
  }

  // Shows the unread count on docks that support it. Electron can only do this
  // for one app per process, so the message is sent directly.
  setBadge(count) {
    if (count === (this.badge || 0)) return;
    this.badge = count;
    execFile('gdbus', ['emit', '--session', '--object-path', '/app/casement', '--signal', 'com.canonical.Unity.LauncherEntry.Update',
      `application://${this.definition.desktopFile}`, `{'count': <int64 ${count}>, 'count-visible': <${count > 0}>}`], () => {});
  }

  // Decides which links stay in the app. Applies to the main window and pop-ups.
  guard(contents) {
    contents.on('will-attach-webview', (event) => event.preventDefault());

    const isPopup = () => contents !== this.main?.webContents;
    const leave = (event, url) => {
      event.preventDefault();
      if (domains.isWeb(url)) shell.openExternal(url);
      if (isPopup()) BrowserWindow.fromWebContents(contents)?.close();
    };

    contents.on('will-navigate', (event) => {
      if (!event.isMainFrame) return;
      const { url } = event;
      if (this.inApp(url) || domains.isSignIn(url)) return;
      // A sign-in page may hand over to a company's own login server.
      if (domains.isWeb(url) && domains.isSignIn(contents.getURL())) return;
      if (url.startsWith('file:') || domains.isWeb(url)) leave(event, url);
    });
    contents.on('will-redirect', (event) => {
      const { url, isMainFrame } = event;
      if (!isMainFrame || !isPopup() || contents.signIn) return;
      if (!this.inApp(url) && !domains.isSignIn(url)) leave(event, url);
    });

    contents.setWindowOpenHandler(({ url }) => {
      const blank = !url || url === 'about:blank' || url.startsWith('blob:');
      if (blank || this.inApp(url) || domains.isSignIn(url)) {
        app.setDesktopName(this.definition.desktopFile); // until did-create-window
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            show: blank,
            icon: this.files.icon,
            autoHideMenuBar: true,
            webPreferences: WEB_PREFERENCES,
          },
        };
      }
      if (domains.isWeb(url) || /^(mailto|tel):/i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    contents.on('did-create-window', (window, { url }) => {
      app.setDesktopName(desktop.CONSOLE_FILE);
      window.setMenu(this.menu());
      window.webContents.signIn = domains.isSignIn(url);
      // Stay hidden until the page is known: links that lead outside close again at once.
      const reveal = () => { if (!window.isDestroyed()) window.show(); };
      window.webContents.once('did-navigate', reveal);
      setTimeout(reveal, 4000);
    });

    contents.on('context-menu', (_event, params) => this.contextMenu(contents, params));

    let cssKey;
    contents.refreshStyle = async () => {
      if (cssKey) await contents.removeInsertedCSS(cssKey).catch(() => {});
      cssKey = this.definition.settings.customCss && this.inApp(contents.getURL())
        ? await contents.insertCSS(this.definition.settings.customCss, { cssOrigin: 'user' }).catch(() => null)
        : null;
    };
    contents.on('dom-ready', () => {
      cssKey = null;
      contents.refreshStyle();
      if (!isPopup()) contents.setZoomFactor(this.definition.settings.zoom);
    });
  }

  setZoom(zoom) {
    this.definition = store.update(this.definition.id, { settings: { zoom } });
    this.main.webContents.setZoomFactor(this.definition.settings.zoom);
  }

  menu() {
    const page = (action) => (_item, window) => window && action(window.webContents);
    const zoomBy = (step) => () => this.setZoom(Math.round((this.definition.settings.zoom + step) * 10) / 10);
    return Menu.buildFromTemplate([
      {
        label: this.definition.name,
        submenu: [
          { label: 'Home', accelerator: 'Alt+Home', click: () => this.main.loadURL(this.definition.url) },
          { label: 'Copy Page Address', click: page((c) => clipboard.writeText(c.getURL())) },
          { label: 'Open Page in Browser', click: page((c) => domains.isWeb(c.getURL()) && shell.openExternal(c.getURL())) },
          { type: 'separator' },
          { label: 'Manage in Casement', click: () => require('../console/main').open({ show: this.id }) },
          { label: 'Quit', accelerator: 'Ctrl+Q', click: () => this.quit().catch(() => {}) },
        ],
      },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          { label: 'Back', accelerator: 'Alt+Left', click: page((c) => c.navigationHistory.goBack()) },
          { label: 'Forward', accelerator: 'Alt+Right', click: page((c) => c.navigationHistory.goForward()) },
          { role: 'reload' },
          { role: 'forceReload' },
          { type: 'separator' },
          { label: 'Zoom In', accelerator: 'Ctrl+=', click: zoomBy(0.1) },
          { label: 'Zoom In', accelerator: 'Ctrl+Plus', click: zoomBy(0.1), visible: false },
          { label: 'Zoom Out', accelerator: 'Ctrl+-', click: zoomBy(-0.1) },
          { label: 'Actual Size', accelerator: 'Ctrl+0', click: () => this.setZoom(1) },
          { type: 'separator' },
          { role: 'togglefullscreen' },
          { role: 'toggleDevTools' },
        ],
      },
    ]);
  }

  async contextMenu(contents, params) {
    const items = [];
    const group = (...list) => {
      const visible = list.filter(Boolean);
      if (visible.length && items.length) items.push({ type: 'separator' });
      items.push(...visible);
    };
    const can = params.editFlags;
    if (params.misspelledWord) {
      group(
        ...params.dictionarySuggestions.map((word) => ({ label: word, click: () => contents.replaceMisspelling(word) })),
        { label: 'Add to Dictionary', click: () => contents.session.addWordToSpellCheckerDictionary(params.misspelledWord) },
      );
    }
    if (params.isEditable) {
      const matches = await loginsFor(contents);
      group(matches.length && {
        label: 'Fill Saved Login',
        submenu: matches.map((login) => ({
          label: login.username || '(no username)',
          sublabel: login.host,
          click: () => contents.send('logins:insert', { username: login.username, password: login.password }),
        })),
      });
    }
    if (domains.isWeb(params.linkURL)) {
      group(
        { label: 'Open Link in Browser', click: () => shell.openExternal(params.linkURL) },
        { label: 'Copy Link Address', click: () => clipboard.writeText(params.linkURL) },
      );
    }
    if (params.mediaType === 'image') {
      group(
        { label: 'Copy Image', click: () => contents.copyImageAt(params.x, params.y) },
        { label: 'Save Image As…', click: () => contents.downloadURL(params.srcURL) },
      );
    }
    group(
      can.canCut && params.isEditable && { role: 'cut' },
      can.canCopy && params.selectionText && { role: 'copy' },
      can.canPaste && params.isEditable && { role: 'paste' },
      can.canSelectAll && params.isEditable && { role: 'selectAll' },
    );
    if (!items.length) {
      group(
        { label: 'Back', enabled: contents.navigationHistory.canGoBack(), click: () => contents.navigationHistory.goBack() },
        { label: 'Reload', click: () => contents.reload() },
      );
    }
    Menu.buildFromTemplate(items).popup({ window: BrowserWindow.fromWebContents(contents) });
  }

  // Shows a window to pick a screen or window to share.
  async shareScreen(request, callback) {
    const allowed = this.inApp(request.securityOrigin) && this.definition.permissions.screen !== 'block';
    const sources = allowed
      ? await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 } }).catch(() => [])
      : [];
    if (!sources.length) return callback(null);
    const picker = withIdentity(this.definition.desktopFile, () => new BrowserWindow({
      width: 760,
      height: 560,
      parent: this.main,
      modal: true,
      title: `Share with ${this.definition.name}`,
      autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, 'picker-preload.js'), sandbox: true, contextIsolation: true },
    }));
    let chosen = null;
    const list = () => sources.map((s) => ({ id: s.id, name: s.name, image: s.thumbnail.toDataURL() }));
    picker.webContents.ipc.handle('picker:list', list);
    picker.webContents.ipc.on('picker:choose', (_event, id) => {
      chosen = sources.find((s) => s.id === id) || null;
      picker.close();
    });
    picker.on('closed', () => callback(chosen ? { video: chosen } : null));
    picker.loadFile(path.join(__dirname, 'picker.html'));
  }

  updateTray() {
    if (!this.definition.settings.background) {
      this.tray?.destroy();
      this.tray = null;
      return;
    }
    if (this.tray) return;
    this.tray = new Tray(nativeImage.createFromPath(this.files.icon).resize({ width: 22, height: 22 }));
    this.tray.setToolTip(this.definition.name);
    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: `Show ${this.definition.name}`, click: () => this.show() },
      { label: 'Quit', click: () => this.quit().catch(() => {}) },
    ]));
    this.tray.on('click', () => this.show());
  }

  // Settings changed in the console apply at once. The folder is watched because
  // the file is replaced, not edited, on every change.
  watchDefinition() {
    let timer;
    this.watcher = fs.watch(this.files.dir, (_event, name) => {
      if (name !== 'app.json') return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const next = store.get(this.definition.id);
        if (!next) return;
        const previous = this.definition;
        this.definition = next;
        this.updateTray();
        if (next.settings.zoom !== previous.settings.zoom) this.main.webContents.setZoomFactor(next.settings.zoom);
        if (next.settings.customCss !== previous.settings.customCss) {
          for (const window of this.windows()) window.webContents.refreshStyle?.();
        }
      }, 100);
    });
  }
}

// Saved bounds are ignored if that screen is no longer connected.
function visibleBounds(bounds) {
  const fallback = { width: 1200, height: 800 };
  if (!bounds) return fallback;
  const area = screen.getDisplayMatching(bounds).workArea;
  const visible = bounds.x < area.x + area.width && bounds.x + bounds.width > area.x
    && bounds.y < area.y + area.height && bounds.y + bounds.height > area.y;
  return visible ? bounds : fallback;
}

async function loginsFor(contents) {
  try {
    return await vault.match(contents.getURL());
  } catch (error) {
    console.error('Saved logins are not available:', error.message);
    return [];
  }
}

// The page's address is taken from the engine, never from the message, and only
// top-level pages are served. Passwords leave this process once one is chosen.
function listenForLogins() {
  const fromTopPage = ({ sender, senderFrame }) => senderFrame && senderFrame === sender.mainFrame;
  ipcMain.handle('logins:list', async (event) => {
    if (!fromTopPage(event)) return [];
    return (await loginsFor(event.sender)).map(({ id, username, host }) => ({ id, username, host }));
  });
  ipcMain.handle('logins:get', async (event, id) => {
    if (!fromTopPage(event)) return null;
    const login = (await loginsFor(event.sender)).find((l) => l.id === id);
    return login ? { username: login.username, password: login.password } : null;
  });
}

module.exports = { SiteApp, listenForLogins };
