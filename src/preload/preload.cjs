const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('api', {
  ready: () => ipcRenderer.send('ready'),
})
