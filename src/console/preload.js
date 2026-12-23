// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('casement', {
  async call(name, ...args) {
    const { value, error } = await ipcRenderer.invoke('call', name, ...args);
    if (error) throw new Error(error);
    return value;
  },
  request: () => ipcRenderer.invoke('request'),
  onRequest: (listener) => ipcRenderer.on('request', (_event, data) => listener(data)),
});
