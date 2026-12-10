'use strict';
const { contextBridge, ipcRenderer } = require('electron');

function sync(channel, ...args) {
  const result = ipcRenderer.sendSync(channel, ...args);
  if (!result?.ok) throw Error(result?.error || '本机存档服务不可用');
  return result.value;
}

contextBridge.exposeInMainWorld('MetroDesktop', {
  index: () => sync('metro:index'),
  writeIndex: json => sync('metro:write-index', json),
  put: (key, text) => ipcRenderer.invoke('metro:put', key, text),
  get: key => ipcRenderer.invoke('metro:get', key),
  remove: key => ipcRenderer.invoke('metro:remove', key),
  importFiles: () => ipcRenderer.invoke('metro:import-files'),
  finishImport: (name, digest) => ipcRenderer.invoke('metro:finish-import', name, digest),
  openSaves: () => ipcRenderer.invoke('metro:open-saves'),
  onClose: fn => ipcRenderer.on('metro:request-close', () => fn()),
  completeClose: (ok, message) => ipcRenderer.send('metro:complete-close', ok, message),
});
