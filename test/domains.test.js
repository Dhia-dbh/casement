// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const d = require('../src/lib/domains');

test('registrable domain follows the public suffix list', () => {
  const cases = {
    'mail.google.com': 'google.com',
    'www.bbc.co.uk': 'bbc.co.uk',
    'alice.github.io': 'alice.github.io',
    'a.b.alice.github.io': 'alice.github.io',
    'co.uk': 'co.uk',
    'www.ck': 'www.ck',
    'foo.bar.ck': 'foo.bar.ck',
    localhost: 'localhost',
    '192.168.1.10': '192.168.1.10',
    'www.site.com.tn': 'site.com.tn',
    'x.unknowntld': 'x.unknowntld',
  };
  for (const [host, expected] of Object.entries(cases)) assert.equal(d.registrable(host), expected, host);
});

test('different owners on a shared suffix are different sites', () => {
  assert.equal(d.sameSite('alice.github.io', 'mallory.github.io'), false);
  assert.equal(d.sameSite('10.0.0.1', '11.0.0.1'), false);
  assert.equal(d.sameAccount('www.messenger.com', 'm.facebook.com'), true);
  assert.equal(d.sameAccount('facebook.com.evil.com', 'facebook.com'), false);
  assert.equal(d.sameAccount('notfacebook.com', 'facebook.com'), false);
});

test('scope decides which links stay in the app', () => {
  const app = { url: 'https://web.whatsapp.com/', settings: { extraDomains: ['login.corp.example'] } };
  assert.equal(d.inScope(app, 'https://www.whatsapp.com/faq'), true);
  assert.equal(d.inScope(app, 'https://sso.login.corp.example/x'), true);
  assert.equal(d.inScope(app, 'https://corp.example/'), false);
  assert.equal(d.inScope(app, 'https://news.example/'), false);
  assert.equal(d.inScope(app, 'https://news.example/', ['www.news.example']), true);
  assert.equal(d.inScope(app, 'javascript:alert(1)'), false);
  assert.equal(d.inScope(app, 'file:///etc/passwd'), false);
  assert.equal(d.isSignIn('https://accounts.google.com/o/oauth2'), true);
  assert.equal(d.isSignIn('https://accounts.google.com.evil.com/'), false);
});

test('domains typed by hand are cleaned', () => {
  assert.equal(d.cleanDomain(' https://Login.Example.com/path '), 'login.example.com');
  assert.equal(d.cleanDomain('*.example.com'), 'example.com');
  assert.equal(d.cleanDomain('nonsense'), null);
  assert.equal(d.cleanDomain(''), null);
});
