// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

process.env.CASEMENT_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'casement-messaging-'));
let answer;
const server = http.createServer((_request, response) => response.end(answer));

test('recognises messaging apps, and follows the fetched list', async (t) => {
  t.after(() => {
    server.close();
    fs.rmSync(process.env.CASEMENT_HOME, { recursive: true });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.CASEMENT_MESSAGING_LIST = `http://127.0.0.1:${server.address().port}/`;
  const m = require('../src/lib/messaging');
  const app = (name, url, alwaysOn = 'auto') => ({ name, url, settings: { alwaysOn } });

  assert.equal(m.valid(require('../data/messaging.json')), true, 'the bundled list is well formed');
  assert.equal(m.isMessaging(app('Chat', 'https://web.whatsapp.com/')), true);
  assert.equal(m.isMessaging(app('Work', 'https://team.slack.com/x')), true, 'subdomains count');
  assert.equal(m.isMessaging(app(' signal ', 'https://example.com/')), true, 'the name alone is enough');
  assert.equal(m.isMessaging(app('Facebook', 'https://www.facebook.com/')), false);
  assert.equal(m.isMessaging(app('Facebook', 'https://www.facebook.com/messages/t/1')), true);
  assert.equal(m.isMessaging(app('Fake', 'https://notslack.com/')), false);
  assert.equal(m.staysAwake(app('Chat', 'https://web.whatsapp.com/', 'off')), false, 'a choice beats the list');
  assert.equal(m.staysAwake(app('Maps', 'https://example.com/', 'on')), true);

  const mine = app('Mine', 'https://chat.example.org/');
  for (answer of ['<html>', '{"updated":"2999-01-01","apps":[{"name":"x","sites":["javascript:alert(1)"]}]}']) {
    await m.refresh();
    assert.equal(m.isMessaging(mine), false, 'a damaged list is ignored');
  }
  answer = '{"updated":"2999-01-01","apps":[{"name":"New","sites":["chat.example.org"]}]}';
  await m.refresh();
  assert.equal(m.isMessaging(mine), true);
});
