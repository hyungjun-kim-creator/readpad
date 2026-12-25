// Screenshots of the built page in a headless Edge, so that no window opens. Run `npm run build` first.
//   node scripts/capture.mjs <output folder> [name...]
// A name is a screen (view, edit, ...) or a file (dark-view, large-view, ...). Without names all are taken.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const root = fileURLToPath(new URL('..', import.meta.url))
const WORD = '문서'   // occurs many times in the sample

const doc = (file, text) => ({ path: file, text, info: { encoding: 'utf8', bom: false, eol: '\n', mixedEol: false } })
const sample = path.join(root, 'tests/fixtures/sample.md')   // its real path, so that its pictures load
const DOCS = [
  doc('C:\\업무\\주간 보고\\정리 규칙.md', '# 정리 규칙\n'),
  doc('C:\\업무\\지난 보고서\\2026-12-18 아주 긴 이름의 보고서 파일.md', '# 지난 보고서\n'),
  doc(sample, fs.readFileSync(sample, 'utf8').replaceAll('\r\n', '\n')),   // the last one is the active tab
]
const SETTINGS = {
  tocVisible: true,
  recent: ['주간 보고\\정리 규칙.md', '주간 보고\\README.md', '회의록\\2026-12-21.md', '메모\\할 일.md',
    '지난 보고서\\2026-12-18 아주 긴 이름의 보고서 파일.md'].map((p) => `C:\\업무\\${p}`),
}

// what leads from the opened documents to each screen; empty opens none
const SCREENS = {
  empty: null,
  view: () => {},
  async find(page) {
    await page.keyboard.press('Control+f')
    await page.keyboard.type(WORD)
    await page.keyboard.press('Enter')   // the current match among the others
  },
  menu: (page) => page.locator('#menubar > button', { hasText: '보기' }).click(),
  help: (page) => page.evaluate(() => document.querySelector('#help-dialog').showModal()),
  async edit(page) {
    await page.keyboard.press('Control+e')
    await page.keyboard.press('Control+h')
    await page.locator('.cm-search [name=search]').pressSequentially(WORD)
    await page.keyboard.press('End')     // Korean text comes without key events, and the panel reads its field on one
    await page.keyboard.press('Enter')   // makes one of the matches the current one
  },
  // the whole document: the window grows until nothing is left to scroll
  async sample(page, { width, height }) {
    await settle(page)
    const rest = await page.locator('#preview-pane').evaluate((el) => el.scrollHeight - el.clientHeight)
    await page.setViewportSize({ width, height: height + rest })
  },
}

const SHOTS = [
  ...['light', 'dark'].flatMap((theme) => Object.keys(SCREENS)
    .map((screen) => ({ name: `${theme}-${screen}`, screen, theme, width: 1100, height: 800 }))),
  ...['empty', 'view', 'find', 'edit'].map((screen) => ({ name: `narrow-${screen}`, screen, width: 400, height: 600 })),
  // the high contrast mode of Windows
  ...['empty', 'view', 'find', 'edit', 'menu'].map((screen) => ({ name: `contrast-${screen}`, screen, theme: 'dark', forcedColors: 'active', width: 1100, height: 800 })),
  // the text larger and smaller
  { name: 'large-view', screen: 'view', width: 1100, height: 800, zoom: 1.5 },
  { name: 'large-edit', screen: 'edit', width: 1100, height: 800, zoom: 1.5 },
  { name: 'small-find', screen: 'find', width: 1100, height: 800, zoom: 0.5 },
  { name: 'narrow-large', screen: 'view', width: 400, height: 600, zoom: 1.5 },
]

// fonts and pictures are in, and the page is drawn
const settle = (page) => page.evaluate(async () => {
  await Promise.all([...document.images].map((img) => img.decode().catch(() => {})))
  await document.fonts.ready
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  if (![...document.fonts].some((f) => f.family.includes('Pretendard') && f.status === 'loaded')) throw new Error('Pretendard is not loaded')
})

async function take(browser, shot, out, errors) {
  const { name, screen, theme = 'light', forcedColors = 'none', width, height, zoom = 1 } = shot
  const page = await browser.newPage({ viewport: { width, height }, colorScheme: theme, forcedColors })
  page.on('pageerror', (error) => errors.push(`${name}: ${error.message}`))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`${name}: ${message.text()}`) })
  await page.addInitScript((settings) => {
    const fake = {
      onOpenDoc: (cb) => { window.openDoc = cb },
      getSettings: async () => settings,
      appInfo: async () => ({ version: '0.1.0' }),
      ask: async () => 1,
    }
    // whatever else the page calls does nothing
    window.api = new Proxy(fake, { get: (target, key) => target[key] ?? (async () => {}) })
  }, { ...SETTINGS, zoom })
  await page.goto(pathToFileURL(path.join(root, 'dist/index.html')).href)
  await page.locator('#workspace[data-mode=empty]').waitFor()
  if (SCREENS[screen]) {
    await page.evaluate((docs) => docs.forEach(window.openDoc), DOCS)
    await SCREENS[screen](page, shot)
  }
  await settle(page)
  await page.screenshot({ path: path.join(out, `${name}.png`) })
  await page.close()
}

const [out, ...names] = process.argv.slice(2)
const shots = SHOTS.filter((s) => !names.length || names.includes(s.name) || names.includes(s.screen))
if (!out || !shots.length) {
  console.error(`usage: node scripts/capture.mjs <output folder> [${Object.keys(SCREENS).join('|')}|<file name>...]`)
  process.exit(1)
}
fs.mkdirSync(out, { recursive: true })
const errors = []
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  await Promise.all(shots.map((shot) => take(browser, shot, out, errors)))
  console.log(`${shots.length} screenshots in ${path.resolve(out)}`)
} catch (error) {
  errors.push(error.message)   // after the page errors, which are likely its cause
} finally {
  await browser.close()
}
if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
}
