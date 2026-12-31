'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('appApi', {
  getState: () => ipcRenderer.invoke('app:get-state'),
  saveState: (state) => ipcRenderer.invoke('app:save-state', state),
  saveFile: (payload) => ipcRenderer.invoke('app:save-file', payload),
  openText: () => ipcRenderer.invoke('app:open-text'),
  copyText: (text) => ipcRenderer.invoke('app:copy-text', text),
  setDirty: (dirty) => ipcRenderer.invoke('app:set-dirty', dirty),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  onFlushRequest: (cb) => ipcRenderer.on('app:flush-request', () => cb()),
  flushDone: () => ipcRenderer.invoke('app:flush-done'),
});
