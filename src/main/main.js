import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, ipcMain, Menu } from 'electron'

const { MDFILE_USER_DATA, MDFILE_STARTUP_LOG } = process.env
if (MDFILE_USER_DATA) app.setPath('userData', MDFILE_USER_DATA)

Menu.setApplicationMenu(null)

ipcMain.once('ready', () => {
  if (!MDFILE_STARTUP_LOG) return
  const elapsed = Math.round(Date.now() - process.getCreationTime())
  fs.appendFileSync(MDFILE_STARTUP_LOG, `startup-ms: ${elapsed}\n`)
})

app.on('window-all-closed', () => app.quit())

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1100,
    height: 800,
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  win.loadFile(path.join(import.meta.dirname, '../../dist/index.html'))
})
