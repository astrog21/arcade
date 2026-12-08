'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('arcade', {
  init: () => ipcRenderer.invoke('init'),
  games: () => ipcRenderer.invoke('games'),
  hide: (id, on) => ipcRenderer.invoke('hide', id, on),
  toggleFavourite: (id) => ipcRenderer.invoke('favourite', id),
  play: (id, how) => ipcRenderer.invoke('play', id, how),
  saveControls: (mapping) => ipcRenderer.invoke('controls:save', mapping),
  settings: (patch) => ipcRenderer.invoke('settings', patch),
  volume: (pct) => ipcRenderer.invoke('volume', pct),
  status: () => ipcRenderer.invoke('status'),
  action: (name) => ipcRenderer.invoke('action', name),
  ready: () => ipcRenderer.send('ready'),
  activity: (screen) => ipcRenderer.send('activity', screen),
  marquee: (m) => ipcRenderer.send('marquee', m),
  saveSettings: (values) => ipcRenderer.invoke('settings:set', values),
  on: (event, fn) => ipcRenderer.on(event, (_e, data) => fn(data)),
});
