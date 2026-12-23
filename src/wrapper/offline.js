// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const query = new URLSearchParams(location.search);
const target = query.get('url') || '';
const link = document.getElementById('retry');
if (/^https?:/.test(target)) link.href = target;
if (query.get('name')) document.getElementById('title').textContent = `${query.get('name')} did not load`;
addEventListener('online', () => link.click());
