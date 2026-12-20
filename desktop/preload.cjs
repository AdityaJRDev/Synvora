const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('synvoraDesktop', {
  drafts: request => ipcRenderer.sendSync('synvora:drafts', request),
  info: () => ipcRenderer.invoke('library:info'),
  newWindow: () => ipcRenderer.invoke('library:newWindow'),
  exportCode: (code, name) => ipcRenderer.invoke('library:exportCode', { code, name }),
  exportProject: (data, format) => ipcRenderer.invoke('library:exportProject', { data, format }),
  backup: () => ipcRenderer.invoke('library:backup'),
  importCopy: () => ipcRenderer.invoke('library:import'),
  switchLibrary: name => ipcRenderer.invoke('library:switch', name),
  showFolder: () => ipcRenderer.invoke('library:folder'),
});
