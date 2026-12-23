// Copyright (C) 2026 Dhia Ben Hamouda
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const { safeStorage } = require('electron');

// Encryption with a key from the system keyring. Never falls back to Chromium's
// fixed built-in key, which would leave passwords readable by anyone.
function ready() {
  // Windows and macOS always use their own store: DPAPI and the Keychain.
  if (process.platform !== 'linux') return safeStorage.isEncryptionAvailable();
  return safeStorage.getSelectedStorageBackend() !== 'basic_text' && safeStorage.isEncryptionAvailable();
}

function requireReady() {
  if (!ready()) {
    throw new Error('No system keyring is available. Install and unlock GNOME Keyring or KWallet to save passwords.');
  }
}

module.exports = {
  ready,
  encrypt: async (text) => {
    requireReady();
    return safeStorage.encryptString(text);
  },
  decrypt: async (data) => {
    requireReady();
    return safeStorage.decryptString(data);
  },
};
