// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
// Real websites. Needs the internet, so it can fail when a site changes.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { sleep, until, startConsole, startApp, stopAll } = require('./driver');

after(stopAll);
const SITES = [
  ['https://web.whatsapp.com', /WhatsApp/, 'canvas, [data-ref]'],
  ['https://www.messenger.com', /Messenger/, 'input[type=password], input[name=email]'],
  ['https://monkeytype.com', /Monkeytype/i, '#words, #typingTest'],
];

for (const [address, name, proof] of SITES) {
  test(`${address} gets its name and icon, and accepts the engine`, async () => {
    const program = startConsole();
    const page = await program.page();
    await until('the console', () => page.eval('typeof casement === "object"'));
    const found = await page.eval(`(async () => {
      const site = await casement.call('lookUp', ${JSON.stringify(address)});
      const icon = await bestIcon(site.icons, site.name);
      const id = await casement.call('create', { name: site.name, url: site.url, icon });
      return { id, name: site.name, icons: site.icons.length };
    })()`);
    await page.eval('reload()');
    await sleep(500);
    await page.screenshot(`console-${found.id}`, 'dark');
    await program.quit();
    assert.match(found.name, name);
    assert.ok(found.icons > 0, 'no icon found');
    const app = startApp(found.id);
    const view = await app.page({ ready: 'interactive', timeout: 20000 });
    try {
      await until(`${found.name} to work`, () => view.eval(`Boolean(document.querySelector(${JSON.stringify(proof)}))`), 20000);
      await sleep(1000);
    } finally {
      await view.screenshot(`site-${found.id}`);
      await app.quit();
    }
  });
}
