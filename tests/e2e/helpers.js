import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'
import { afterAll, expect } from 'vitest'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const closers = []
const tempDirs = []

// Runs after each test file, not in close(): a test may relaunch with a previous launch's userData.
// It also closes windows that a failed test left open.
afterAll(async () => {
  for (const close of closers.splice(0)) await close()
  for (const d of tempDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10 })
})

function makeTempDir(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(d)
  return d
}

export async function launch({ files = {}, open = [], userData } = {}) {
  const dir = makeTempDir('readpad-doc-')
  userData ??= makeTempDir('readpad-data-')
  const file = (name) => path.join(dir, name)
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true })
    fs.writeFileSync(file(name), content)
  }
  const env = { ...process.env, READPAD_USER_DATA: userData }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await _electron.launch({
    // keep drawing while the user's own windows cover the test window
    args: [
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '.',
      ...open.map(file),
    ],
    cwd: root,
    env,
  })
  const exited = new Promise((resolve) => app.process().once('exit', resolve))
  const close = async () => {
    // rejects when the app is already gone, or goes before it can answer
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await exited
  }
  closers.push(close)
  const page = await app.firstWindow()
  // app.js builds the menu bar and registers its key handlers in one go: before that a key press is lost
  await page.locator('#menubar > [role=menuitem]').first().waitFor({ state: 'attached' })
  return { app, page, dir, userData, path: file, close }
}

// a second call starts over: new answers, and dialogCalls no longer returns the earlier calls
export async function patchDialogs(app, { ask = [], save = [], open = [] } = {}) {
  await app.evaluate(({ dialog }, queues) => {
    const calls = (globalThis.__dialogCalls = [])
    // every dialog function takes (window?, options), so the options come last
    const record = (kind, args) => {
      calls.push({ kind, options: args.at(-1) })
      return args.at(-1)
    }
    dialog.showMessageBox = async (...args) => {
      const { buttons = [] } = record('ask', args)
      const answer = queues.ask.shift()
      const response = buttons.indexOf(answer)
      if (response < 0) throw new Error(`patchDialogs: no button '${answer}' in [${buttons}]`)
      return { response, checkboxChecked: false }
    }
    dialog.showSaveDialog = async (...args) => {
      record('save', args)
      const filePath = queues.save.shift()
      return filePath ? { canceled: false, filePath } : { canceled: true, filePath: '' }
    }
    dialog.showOpenDialog = async (...args) => {
      record('open', args)
      const filePaths = queues.open.shift()
      return filePaths ? { canceled: false, filePaths } : { canceled: true, filePaths: [] }
    }
  }, { ask, save, open })
}

export function dialogCalls(app) {
  return app.evaluate(() => globalThis.__dialogCalls ?? [])
}

// The next dialogs stay open until release() is called with the text of a button.
export async function holdDialogs(app) {
  await app.evaluate(({ dialog }) => {
    globalThis.__dialogCalls = []
    dialog.showMessageBox = (_win, options) => new Promise((resolve) => {
      globalThis.__dialogCalls.push({ kind: 'ask', options })
      globalThis.__release = (button) => resolve({ response: options.buttons.indexOf(button) })
    })
  })
  return (button) => app.evaluate((_, b) => globalThis.__release(b), button)
}

// Saves write at once, but the page does not get the answer before release() is called.
// Relies on Electron's private ipcMain._invokeHandlers: there is no public way to reach the real handler.
export async function holdSaves(app) {
  await app.evaluate(({ ipcMain }) => {
    const save = ipcMain._invokeHandlers.get('save')
    ipcMain.removeHandler('save')
    ipcMain.handle('save', async (...args) => {
      const result = save(...args)
      await new Promise((resolve) => { globalThis.__releaseSave = resolve })
      return result
    })
  })
  return {
    waiting: () => expect.poll(() => app.evaluate(() => !!globalThis.__releaseSave)).toBe(true),
    release: () => app.evaluate(() => { globalThis.__releaseSave(); globalThis.__releaseSave = null }),
  }
}
