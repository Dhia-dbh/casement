// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { net } = require('electron');
const { registrable } = require('../lib/domains');

const MAX_BYTES = 5e6;

async function load(url, accept) {
  const response = await net.fetch(url, {
    headers: { Accept: accept },
    signal: AbortSignal.timeout(15000),
    credentials: 'omit',
  });
  if (!response.ok) throw new Error(`error ${response.status}`);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_BYTES) break;
    chunks.push(chunk);
  }
  return { url: response.url || url, type: response.headers.get('content-type') || '', body: Buffer.concat(chunks) };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (whole, code) => {
  if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
  const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
});

function attributes(tag) {
  const out = {};
  for (const [, name, a, b, c] of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    out[name.toLowerCase()] = decode(a ?? b ?? c);
  }
  return out;
}

const largest = (sizes) => Math.max(0, ...String(sizes || '').split(/\s+/).map((s) => (s === 'any' ? 1024 : parseInt(s, 10) || 0)));

// "WhatsApp | Secure and Reliable Free Private Messaging" -> "WhatsApp"
function shorten(title) {
  const name = title.trim().split(/\s+[|–—·:-]\s+|:\s/)[0].trim();
  return name.length <= 40 ? name : '';
}

function nameFromHost(host) {
  const label = registrable(host).split('.')[0];
  return label[0].toUpperCase() + label.slice(1);
}

function imageType(body, declared) {
  if (body.subarray(0, 4).toString('latin1') === '\x89PNG') return 'image/png';
  if (body.readUInt32LE(0) === 0x00010000) return 'image/x-icon';
  if (body[0] === 0xff && body[1] === 0xd8) return 'image/jpeg';
  if (body.subarray(0, 3).toString() === 'GIF') return 'image/gif';
  if (body.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (/<svg[\s>]/i.test(body.subarray(0, 2000).toString())) return 'image/svg+xml';
  return /^image\/(avif|bmp)/.test(declared) ? declared.split(';')[0] : null;
}

// Finds a name and icon candidates (as data: addresses, biggest first) for a site.
async function lookUp(url) {
  let page;
  try {
    page = await load(url, 'text/html,application/xhtml+xml');
  } catch {
    // The site may refuse this request and still work in a window.
    return { name: nameFromHost(new URL(url).hostname), icons: [], reached: false };
  }
  const html = page.body.toString('utf8');
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => attributes(m[0]));
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => attributes(m[0]));
  const meta = (key) => metas.find((m) => m.property === key || m.name === key)?.content;
  const resolve = (href, base = page.url) => {
    try {
      return new URL(href, base).href;
    } catch {
      return null;
    }
  };

  const found = links
    .filter((l) => l.href && /\bicon\b|apple-touch-icon/i.test(l.rel || '') && !/mask-icon/i.test(l.rel))
    .map((l) => ({ url: resolve(l.href), size: largest(l.sizes) || (/apple/i.test(l.rel) ? 180 : 32) }));
  let manifestName;
  const manifest = links.find((l) => /\bmanifest\b/i.test(l.rel || ''))?.href;
  if (manifest) {
    try {
      const file = await load(resolve(manifest), 'application/manifest+json,application/json');
      const json = JSON.parse(file.body.toString('utf8'));
      manifestName = json.short_name || json.name;
      for (const icon of json.icons || []) {
        if (/\bany\b/.test(icon.purpose || 'any')) found.push({ url: resolve(icon.src, file.url), size: largest(icon.sizes) });
      }
    } catch { /* a missing manifest only means fewer icons */ }
  }
  found.push({ url: resolve('/favicon.ico'), size: 16 });

  const unique = [...new Map(found.filter((i) => i.url).map((i) => [i.url, i])).values()].sort((a, b) => b.size - a.size).slice(0, 6);
  const icons = (await Promise.all(unique.map(async (icon) => {
    try {
      const { type, body } = await load(icon.url, 'image/*');
      const kind = body.length > 12 && imageType(body, type);
      return kind ? `data:${kind};base64,${body.toString('base64')}` : null;
    } catch {
      return null;
    }
  }))).filter(Boolean);

  const title = decode(html.match(/<title[^>]*>([^<]*)/i)?.[1] || '');
  const name = [manifestName, meta('application-name'), meta('og:site_name'), shorten(title)]
    .map((n) => n?.trim()).find((n) => n && n.length <= 40) || nameFromHost(new URL(url).hostname);
  return { name, icons, reached: true };
}

module.exports = { lookUp, attributes, shorten };
