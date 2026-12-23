// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('picker', {
  list: () => ipcRenderer.invoke('picker:list'),
  choose: (id) => ipcRenderer.send('picker:choose', id),
});
