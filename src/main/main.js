import fs from 'node:fs'
import path from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, screen, session, shell } from 'electron'
import { decodeFile, encodeFile, savedInfo } from './file-codec.js'
import { createWatcher } from './file-watch.js'
import { createAllowList, fileArgsFromArgv, resolveLinked } from './paths.js'
import { addRecent, DEFAULTS, loadSettings, saveSettings } from './settings.js'

const FILTERS = [{ name: 'Markdown 문서', extensions: ['md', 'markdown'] }]
const NO_ACCESS = '파일이 읽기 전용이거나 접근 권한이 없습니다.'
const DAMAGED = '\n디스크의 파일이 손상되었을 수 있습니다. 다른 이름으로 저장해 주세요.'
const REASONS = {
  EPERM: NO_ACCESS,
  EACCES: NO_ACCESS,
  EROFS: NO_ACCESS,
  EBUSY: '다른 프로그램이 파일을 쓰고 있습니다.',
  ENOSPC: '디스크에 남은 공간이 없습니다.',
  ENOENT: '저장할 폴더를 찾을 수 없습니다.',
}

const { READPAD_USER_DATA, READPAD_STARTUP_LOG } = process.env
if (READPAD_USER_DATA) app.setPath('userData', READPAD_USER_DATA)
app.setAppUserModelId('local.readpad')   // appId in package.json: the shortcuts have it, and the taskbar groups by it

const settingsFile = path.join(app.getPath('userData'), 'settings.json')
const allowList = createAllowList()
const unseen = []            // paths whose file-event is still on its way to the page
const watcher = createWatcher(({ bytes, ...event }) => {
  const message = bytes ? { ...event, ...decodeFile(bytes) } : event
  unseen.push(event.path.toLowerCase())   // after decoding, which can fail: then nothing is on its way
  send('file-event', message)
})

let win = null
let settings
let rendererReady = false    // false again when the renderer dies
let dirty = false            // some tab has unsaved changes
let closeConfirmed = false
const waiting = []           // paths that arrived before the renderer could show them

function send(channel, data) {
  win?.webContents.send(channel, data)
}

function updateSettings(next) {
  settings = next
  try {
    saveSettings(settingsFile, settings)
  } catch (e) {
    // forgetting a setting must not fail the open, save or close that caused it
    console.error('settings not saved:', e)
  }
}

const reason = (e) => REASONS[e.code] ?? e.message
const isString = (v) => typeof v === 'string'
const clampZoom = (factor) => Math.min(Math.max(factor, 0.5), 3)

// The buttons of Windows on the page's own top row: #titlebar in styles.css, --ink for the symbols.
// They do not zoom with the page. Transparent, so that they darken with it behind a dialog.
const titleBar = (zoom) => ({
  color: '#00000000',
  symbolColor: nativeTheme.shouldUseDarkColors ? '#f4f4f4' : '#1b1b1b',
  height: Math.round(42 * zoom),
})

// Reads and writes are synchronous, and the watcher learns the bytes in the same tick:
// no check can run in between and report our own save or an old content.

// The caller has already decided that p may be read.
function readDoc(p) {
  let bytes, doc
  try {
    bytes = fs.readFileSync(p)
    doc = decodeFile(bytes)
  } catch (e) {
    if (e.code !== 'ENOENT') return { error: 'read-failed', path: p, message: reason(e) }
    if (settings.recent.includes(p)) updateSettings({ ...settings, recent: settings.recent.filter((r) => r !== p) })
    return { error: 'not-found', path: p }
  }
  watcher.watch(p, bytes)
  allowList.allow(p)
  updateSettings(addRecent(settings, p))
  return { path: p, ...doc }
}

function openPath(p) {
  if (!isString(p) || !(allowList.isAllowed(p) || settings.recent.includes(p))) return { error: 'not-allowed', path: p }
  return readDoc(p)
}

function openLinked(fromPath, relPath) {
  const target = isString(fromPath) && isString(relPath) && allowList.isAllowed(fromPath)
    ? resolveLinked(fromPath, relPath)
    : null
  return target ? readDoc(target) : { error: 'not-allowed', path: relPath }
}

function overwrite(fd, bytes) {
  for (let at = 0; at < bytes.length;) at += fs.writeSync(fd, bytes, at, bytes.length - at, at)
  fs.ftruncateSync(fd, bytes.length)
}

// In place: a temporary file that takes the name of the old one would drop its permissions and links.
// A failure leaves the disk as it was. If not even that is possible, the error is marked as damaged.
function writeFile(p, bytes) {
  let fd
  try {
    fd = fs.openSync(p, 'r+')   // 'w' would empty the file first, and is refused for hidden files
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    createFile(p, bytes)
    return
  }
  try {
    const old = fs.readFileSync(fd)
    if (bytes.length > old.length) fs.ftruncateSync(fd, bytes.length)   // a full disk fails here, before anything is written
    try {
      overwrite(fd, bytes)
    } catch (e) {
      try { overwrite(fd, old) } catch { e.damaged = true }
      throw e
    }
  } finally {
    fs.closeSync(fd)
  }
}

function createFile(p, bytes) {
  try {
    fs.writeFileSync(p, bytes, { flag: 'wx' })
  } catch (e) {
    // EEXIST: someone else has just made it
    if (e.code !== 'EEXIST') try { fs.rmSync(p, { force: true }) } catch { e.damaged = true }
    throw e
  }
}

function save(p, text, info) {
  if (!isString(p) || !allowList.isAllowed(p)) return { ok: false, message: '이 위치에는 저장할 수 없습니다.' }
  if (!isString(text) || !['\r\n', '\n'].includes(info?.eol)) return { ok: false, message: '잘못된 저장 요청입니다.' }
  if (unseen.includes(p.toLowerCase()) || !watcher.matchesDisk(p)) {
    return { ok: false, changed: true, message: '다른 프로그램이 파일을 바꾸었습니다.' }
  }
  let bytes
  try {
    bytes = encodeFile(text, info)
    writeFile(p, bytes)
  } catch (e) {
    return { ok: false, message: reason(e) + (e.damaged ? DAMAGED : '') }
  }
  watcher.watch(p, bytes)   // not update(): that ignores a path which is not watched yet
  updateSettings(addRecent(settings, p))
  return { ok: true, info: savedInfo(info) }
}

// for files that come from outside the renderer: program arguments and second launches
function openFromArgs(paths) {
  paths.forEach(allowList.allow)
  if (!rendererReady) waiting.push(...paths)
  else for (const p of paths) send('open-doc', readDoc(p))
}

// canWait: over a minimized window nothing is asked and the answer is null; 'window-restored' tells when to try again
// defaultId: the button that Enter and Space press. A question can come up while the user types, so it must not lose anything.
async function ask({ message, detail, buttons, cancelId, defaultId = 0, canWait } = {}) {
  const valid = isString(message) && (detail === undefined || isString(detail))
    && Array.isArray(buttons) && buttons.every(isString) && isString(buttons[cancelId]) && isString(buttons[defaultId])
  if (!valid) throw new TypeError('ask: bad arguments')
  if (canWait === true && win.isMinimized()) return null
  if (win.isMinimized()) win.restore()   // closed from the taskbar: the question must be seen
  const { response } = await dialog.showMessageBox(win, { message, detail, buttons, cancelId, defaultId, noLink: true })
  return response
}

async function openDialog() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: FILTERS })
  return canceled ? [] : filePaths.map(readDoc)
}

async function saveAsDialog(defaultName) {
  if (!isString(defaultName)) throw new TypeError('saveAsDialog: bad arguments')
  const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: defaultName, filters: FILTERS })
  if (canceled) return null
  allowList.allow(filePath)
  return filePath
}

// Everything the page sends is untrusted: each handler checks the types of what it uses.
function registerIpc() {
  const calls = {
    'open-dialog': openDialog,
    'open-path': openPath,
    'open-linked': openLinked,
    save,
    'save-as-dialog': saveAsDialog,
    ask,
    'get-settings': () => settings,
    'app-info': () => ({ version: app.getVersion() }),
  }
  const messages = {
    ready() {
      rendererReady = true
      openFromArgs(waiting.splice(0))
    },
    'file-event-seen': () => { unseen.shift() },
    'close-doc': (p) => { if (isString(p)) watcher.unwatch(p) },
    // the other settings change only through what the user does (recent files, zoom, window)
    'patch-settings': (patch) => {
      if (typeof patch?.tocVisible === 'boolean') updateSettings({ ...settings, tocVisible: patch.tocVisible })
    },
    'open-external': (address) => {
      const url = isString(address) && URL.parse(address)
      if (url && ['http:', 'https:'].includes(url.protocol)) {
        shell.openExternal(url.href).catch((e) => console.error('openExternal failed:', e))
      }
    },
    'set-zoom': (factor) => {
      if (!Number.isFinite(factor)) return
      const zoom = clampZoom(factor)
      win.webContents.setZoomFactor(zoom)
      win.setTitleBarOverlay(titleBar(zoom))
      updateSettings({ ...settings, zoom })
    },
    edit: (cmd) => { if (['cut', 'copy', 'paste'].includes(cmd)) win.webContents[cmd]() },
    'set-dirty': (value) => { if (typeof value === 'boolean') dirty = value },
    'close-window': () => {
      closeConfirmed = true
      win.close()
    },
  }
  for (const [channel, fn] of Object.entries(calls)) ipcMain.handle(channel, (_event, ...args) => fn(...args))
  for (const [channel, fn] of Object.entries(messages)) {
    ipcMain.on(channel, (_event, ...args) => { if (win) fn(...args) })   // a last one can arrive after the window is gone
  }
  ipcMain.once('painted', () => {
    if (!READPAD_STARTUP_LOG) return
    const elapsed = Math.round(Date.now() - process.getCreationTime())
    fs.appendFileSync(READPAD_STARTUP_LOG, `startup-ms: ${elapsed}\n`)
  })
}

function startBounds({ x, y, width, height }) {
  // enough of the title bar must be on a screen to grab the window; a snapped window starts a few pixels outside
  const area = screen.getAllDisplays().map((d) => d.workArea).find((a) =>
    x + width > a.x + 100 && x < a.x + a.width - 100 && y > a.y - 20 && y < a.y + a.height - 50)
  const size = area ? { width, height } : DEFAULTS.window
  const max = area ?? screen.getPrimaryDisplay().workArea
  return {
    ...(area && { x: Math.round(x), y: Math.round(y) }),
    width: Math.round(Math.min(Math.max(size.width, 400), max.width)),
    height: Math.round(Math.min(Math.max(size.height, 300), max.height)),
  }
}

function createWindow() {
  win = new BrowserWindow({
    ...startBounds(settings.window),
    minWidth: 400,
    minHeight: 300,
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBar(settings.zoom),
    // --paper in styles.css, so that a dark start does not flash white
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#26282c' : '#ffffff',
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      zoomFactor: settings.zoom,
    },
  })
  if (settings.window.maximized) win.maximize()

  const { webContents } = win
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  webContents.on('will-navigate', (event) => event.preventDefault())
  webContents.on('render-process-gone', () => { rendererReady = false })

  // WM_NCLBUTTONDOWN: the page never hears of a press where the window can be dragged, and an open menu has to close
  win.hookWindowMessage(0x00A1, () => send('title-mousedown'))
  win.on('focus', () => watcher.recheck())
  win.on('restore', () => send('window-restored'))
  win.on('close', (event) => {
    // a renderer that never started or has died cannot answer, and has nothing left to lose
    if (rendererReady && !closeConfirmed) {
      event.preventDefault()
      send('close-requested')
      return
    }
    updateSettings({ ...settings, window: { ...win.getNormalBounds(), maximized: win.isMaximized() } })
  })
  // shutdown and log-off do not raise 'close'
  win.on('query-session-end', (event) => {
    if (!rendererReady || !dirty) return
    event.preventDefault()
    send('close-requested')
  })
  win.on('closed', () => {
    win = null
    watcher.close()
  })
  win.loadFile(path.join(import.meta.dirname, '../../dist/index.html'))
}

function start() {
  settings = loadSettings(settingsFile)
  settings.zoom = clampZoom(settings.zoom)
  openFromArgs(fileArgsFromArgv(process.argv, process.cwd()))
  Menu.setApplicationMenu(null)
  registerIpc()

  app.on('second-instance', (_event, argv, cwd) => {
    openFromArgs(fileArgsFromArgv(argv, cwd))
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  app.on('window-all-closed', () => app.quit())

  app.whenReady().then(() => {
    const ses = session.defaultSession
    ses.setSpellCheckerLanguages([])   // or Chromium downloads a dictionary at the first start
    ses.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false))
    ses.setPermissionCheckHandler(() => false)
    ses.webRequest.onBeforeRequest(({ url }, callback) => {
      // only drive paths: every other file: address can reach another computer, which must not happen by opening a document
      callback({ cancel: /^file:/i.test(url) && !/^file:\/\/\/[a-z]:\//i.test(url) })
    })
    createWindow()
    nativeTheme.on('updated', () => win?.setTitleBarOverlay(titleBar(settings.zoom)))
  })
}

if (app.requestSingleInstanceLock()) start()
else app.quit()
