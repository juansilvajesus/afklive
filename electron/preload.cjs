'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,

  getConfig: () => ipcRenderer.invoke('app:get-config'),

  getSources: () => ipcRenderer.invoke('display:get-sources'),

  chooseDisplaySource: (requestId, sourceId, withAudio) =>
    ipcRenderer.invoke('display:choose-source', { requestId, sourceId, withAudio }),

  onDisplayMediaRequest: (cb) => {
    const listener = (_event, request) => cb(request);
    ipcRenderer.on('display:request', listener);
    return () => ipcRenderer.removeListener('display:request', listener);
  },

  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximize: () => ipcRenderer.invoke('window:maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
  isFullscreen: () => ipcRenderer.invoke('window:is-fullscreen'),
  onFullscreenChange: (cb) => {
    const listener = (_event, value) => cb(value);
    ipcRenderer.on('window:fullscreen-change', listener);
    return () => ipcRenderer.removeListener('window:fullscreen-change', listener);
  },

  getUpdateState: () => ipcRenderer.invoke('update:get-state'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  setUpdateSource: (signalingUrl) => ipcRenderer.invoke('update:set-source', signalingUrl),
  onUpdateState: (cb) => {
    const listener = (_event, state) => cb(state);
    ipcRenderer.on('update:state', listener);
    return () => ipcRenderer.removeListener('update:state', listener);
  },
});
