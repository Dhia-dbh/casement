// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

// Sites run by one company that share the same account.
const SAME_ACCOUNT = [
  ['facebook.com', 'messenger.com', 'fb.com', 'meta.com'],
  ['google.com', 'youtube.com', 'gmail.com'],
  ['microsoft.com', 'live.com', 'microsoftonline.com', 'office.com', 'office365.com', 'outlook.com', 'cloud.microsoft'],
  ['x.com', 'twitter.com'],
  ['apple.com', 'icloud.com'],
  ['atlassian.com', 'trello.com', 'bitbucket.org'],
];

// Pages that sign people in to other sites. They must open inside the app,
// otherwise the login ends up in the default browser.
const SIGN_IN_HOSTS = [
  'accounts.google.com', 'accounts.youtube.com', 'appleid.apple.com', 'login.microsoftonline.com', 'login.live.com',
  'login.microsoft.com', 'login.yahoo.com', 'www.facebook.com', 'm.facebook.com', 'github.com', 'gitlab.com',
  'www.linkedin.com', 'api.twitter.com', 'x.com', 'id.atlassian.com', 'discord.com', 'slack.com',
  'okta.com', 'oktapreview.com', 'auth0.com', 'onelogin.com', 'duosecurity.com', 'pingidentity.com', 'pingone.com',
];

let rules;
function loadRules() {
  if (rules) return rules;
  rules = new Set();
  const file = path.join(__dirname, '../../data/public_suffix_list.dat');
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const rule = line.split(/\s/)[0];
    if (!rule || rule.startsWith('//')) continue;
    const mark = rule.match(/^(!|\*\.)?/)[0];
    const ascii = new URL(`http://${rule.slice(mark.length)}`).hostname;
    rules.add(mark + ascii);
  }
  return rules;
}

// The part of a host name that one owner controls: mail.google.co.uk -> google.co.uk.
// IP addresses, single labels and bare public suffixes are returned unchanged.
function registrable(host) {
  host = host.toLowerCase().replace(/\.$/, '');
  if (net.isIP(host.replace(/^\[|\]$/g, '')) || !host.includes('.')) return host;
  const list = loadRules();
  const labels = host.split('.');
  let suffix = 1;
  for (let i = 0; i < labels.length; i++) {
    const name = labels.slice(i).join('.');
    if (list.has('!' + name)) {
      suffix = labels.length - i - 1;
      break;
    }
    if (list.has(name) || (i + 1 < labels.length && list.has('*.' + labels.slice(i + 1).join('.')))) {
      suffix = labels.length - i;
      break;
    }
  }
  return labels.slice(-Math.min(suffix + 1, labels.length)).join('.');
}

const sameSite = (a, b) => registrable(a) === registrable(b);

function sameAccount(a, b) {
  const x = registrable(a);
  const y = registrable(b);
  return x === y || SAME_ACCOUNT.some((group) => group.includes(x) && group.includes(y));
}

const within = (host, domain) => host === domain || host.endsWith('.' + domain);

function parse(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

const isWeb = (url) => /^https?:$/.test(parse(url)?.protocol || '');
const isSignIn = (url) => isWeb(url) && SIGN_IN_HOSTS.some((h) => within(parse(url).hostname, h));

// Does this address belong to the app, or should the default browser open it?
// `learned` holds domains the start page redirected to.
function inScope(app, url, learned = []) {
  if (!isWeb(url)) return false;
  const host = parse(url).hostname;
  const own = parse(app.url).hostname;
  if (sameAccount(host, own)) return true;
  if (learned.some((h) => sameSite(host, h))) return true;
  return (app.settings?.extraDomains || []).some((d) => within(host, d));
}

// Accepts "example.com", "https://example.com/path" or "*.example.com".
function cleanDomain(text) {
  const value = String(text).trim().replace(/^\*\./, '');
  const host = parse(value.includes('://') ? value : `https://${value}`)?.hostname;
  return host && (host.includes('.') || host === 'localhost') ? host : null;
}

module.exports = { registrable, sameSite, sameAccount, inScope, isSignIn, isWeb, cleanDomain, parse };
