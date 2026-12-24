'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('winzapp', {
  switchAccount: (id) => ipcRenderer.send('account:switch', id),
  onState: (callback) => {
    ipcRenderer.on('state', (_event, state) => callback(state));
  },
  ready: () => ipcRenderer.send('renderer:ready'),
  openSettings: () => ipcRenderer.send('settings:open'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch)
});
