const { contextBridge, ipcRenderer } = require('electron')

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args)
const send = (channel) => (...args) => ipcRenderer.send(channel, ...args)
// the event object stays here: it would hand the page the whole ipcRenderer
const on = (channel) => (cb) => { ipcRenderer.on(channel, (_event, data) => cb(data)) }

// Main refuses a save that the page sent before it got this event, or the change would be overwritten unasked.
ipcRenderer.on('file-event', () => ipcRenderer.send('file-event-seen'))

contextBridge.exposeInMainWorld('api', {
  ready: send('ready'),
  painted: send('painted'),
  onOpenDoc: on('open-doc'),
  openDialog: call('open-dialog'),
  openPath: call('open-path'),
  openLinked: call('open-linked'),
  save: call('save'),
  saveAsDialog: call('save-as-dialog'),
  closeDoc: send('close-doc'),
  onFileEvent: on('file-event'),
  ask: call('ask'),
  getSettings: call('get-settings'),
  patchSettings: send('patch-settings'),
  openExternal: send('open-external'),
  setZoom: send('set-zoom'),
  edit: send('edit'),
  setDirty: send('set-dirty'),
  onWindowRestored: on('window-restored'),
  onTitleMouseDown: on('title-mousedown'),
  onCloseRequested: on('close-requested'),
  closeWindow: send('close-window'),
  appInfo: call('app-info'),
})
