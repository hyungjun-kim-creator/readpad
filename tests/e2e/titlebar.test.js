import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { launch } from './helpers.js'

const many = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`문서 ${i}.md`, `# ${i}\n`]))

async function start(files = { 'a.md': '가\n' }) {
  const s = await launch({ files, open: Object.keys(files) })
  await expect.poll(() => s.page.locator('#tabstrip .tab').count()).toBe(Object.keys(files).length)
  return s
}

const openMenu = (page, label) => page.locator('#menubar > button', { hasText: label }).click()
const rect = (locator) => locator.evaluate((el) => {
  const { left, right, top, bottom, width } = el.getBoundingClientRect()
  return { left, right, top, bottom, width }
})

test('맨 윗줄에서 탭만 끌리지 않는다', async () => {
  const { page, close } = await start(many)
  const region = (selector) => page.locator(selector).evaluateAll((els) => els.map((el) => getComputedStyle(el).appRegion))
  for (const selector of ['#titlebar', '#app-icon', '#grip']) expect(await region(selector)).toEqual(['drag'])
  expect(await region('#tabstrip .tab')).toEqual(Array(15).fill('no-drag'))
  expect(await region('#help-dialog')).toEqual(['no-drag'])
  // A later element wins, also over the tabs that are scrolled out of sight.
  expect(await page.evaluate(() => ['app-icon', 'grip'].map((id) => !!(document.getElementById('tabstrip')
    .compareDocumentPosition(document.getElementById(id)) & Node.DOCUMENT_POSITION_FOLLOWING)))).toEqual([true, true])
  expect((await rect(page.locator('#app-icon'))).width).toBe(44)
  expect((await rect(page.locator('#grip'))).width).toBe(48)
  // the rest belongs to the buttons of Windows
  expect(await page.evaluate(() => innerWidth) - (await rect(page.locator('#titlebar'))).width).toBeGreaterThan(100)
  await close()
})

const windowZoom = (app) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor())

test('확대해도 Windows 버튼과 맨 윗줄의 높이가 같다', async () => {
  const zoom = (page) => page.evaluate(() => Number(getComputedStyle(document.documentElement).getPropertyValue('--zoom')))
  const sameHeight = async (page) => {
    await page.evaluate(() => {
      const el = document.createElement('div')
      el.id = 'overlay-height'
      el.style.cssText = 'position: fixed; height: env(titlebar-area-height)'
      document.body.append(el)
    })
    const heights = () => page.evaluate(() => ['titlebar', 'overlay-height']
      .map((id) => document.getElementById(id).getBoundingClientRect().height))
    await expect.poll(async () => Math.abs((await heights())[1] - 42)).toBeLessThanOrEqual(1)
    expect((await heights())[0]).toBeCloseTo(42, 1)
    await page.evaluate(() => document.getElementById('overlay-height').remove())
  }
  const first = await start()
  await sameHeight(first.page)
  for (let i = 0; i < 4; i++) await first.page.keyboard.press('Control+=')
  await expect.poll(() => zoom(first.page)).toBe(1.75)
  expect(await windowZoom(first.app)).toBe(1)
  await sameHeight(first.page)
  await first.close()

  const again = await launch({ userData: first.userData })
  await expect.poll(() => zoom(again.page)).toBe(1.75)
  expect(await windowZoom(again.app)).toBe(1)
  await sameHeight(again.page)
  await again.close()
})

test('예전 버전이 남긴 창 확대는 지워진다', async () => {
  const { app, page, userData } = await start()
  const width = await page.evaluate(() => innerWidth)
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.webContents.setZoomFactor(1.4641)
    win.close()
  })
  await closed
  const { partition } = JSON.parse(fs.readFileSync(path.join(userData, 'Preferences'), 'utf8'))
  expect(Object.values(partition.per_host_zoom_levels).flatMap(Object.keys)).not.toEqual([])

  const again = await launch({ userData })
  await expect.poll(() => windowZoom(again.app)).toBe(1)
  await expect.poll(() => again.page.evaluate(() => innerWidth)).toBe(width)
  await again.close()
})

test('Windows가 어두워지면 창 버튼 기호도 따라간다', async () => {
  const { app, close } = await start()
  await app.evaluate(({ BrowserWindow }) => {
    globalThis.__overlays = []
    BrowserWindow.getAllWindows()[0].setTitleBarOverlay = (options) => { globalThis.__overlays.push(options) }
  })
  const setTheme = (theme) => app.evaluate(({ nativeTheme }, theme) => { nativeTheme.themeSource = theme }, theme)
  const symbol = () => app.evaluate(() => globalThis.__overlays.at(-1)?.symbolColor)
  await setTheme('light')   // whatever this PC is set to, the next one is a change
  await setTheme('dark')
  await expect.poll(symbol).toBe('#f4f4f4')
  await setTheme('light')
  await expect.poll(symbol).toBe('#1b1b1b')
  await close()
})

test('창이 닫힌 뒤에 온 신호는 오류를 내지 않는다', async () => {
  const { app, close } = await start()
  // an error here would be a message box of Electron; emitted by hand, it comes back to the test
  await app.evaluate(({ app, BrowserWindow, ipcMain, nativeTheme }) => {
    app.removeAllListeners('window-all-closed')
    app.on('window-all-closed', () => {})
    BrowserWindow.getAllWindows()[0].destroy()
    nativeTheme.emit('updated')
    ipcMain.emit('patch-settings', {}, { zoom: 1.5 })
    ipcMain.emit('edit', {}, 'copy')
  })
  await close()
})

test('제목 줄을 누르면 열린 메뉴가 닫힌다', async () => {
  const { app, page, close } = await start()
  await page.keyboard.press('Control+e')
  const inEditor = () => page.evaluate(() => document.activeElement.matches('.cm-content'))
  await expect.poll(inEditor).toBe(true)
  for (const open of [() => openMenu(page, '파일'), async () => {
    await page.keyboard.press('Alt')
    await page.keyboard.press('ArrowDown')
  }]) {
    await open()
    expect(await page.locator('#menubar [role=menu]').count()).toBe(1)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('title-mousedown'))
    await expect.poll(() => page.locator('#menubar [role=menu]').count()).toBe(0)
    expect(await inEditor()).toBe(true)
  }
  await close()
})

test('넘치는 탭은 휠로 넘긴다', async () => {
  const { page, close } = await start(many)
  await page.keyboard.press('Control+Tab')   // from the last tab to the first
  const strip = page.locator('#tabstrip')
  const left = () => strip.evaluate((el) => el.scrollLeft)
  await expect.poll(left).toBe(0)
  await strip.locator('.tab').first().hover()
  await page.mouse.wheel(0, 300)
  await expect.poll(left).toBeGreaterThan(0)
  await page.mouse.wheel(0, -600)
  await expect.poll(left).toBe(0)
  // with Shift the browser scrolls sideways by itself: as far, not twice as far
  await page.keyboard.down('Shift')
  await page.mouse.wheel(0, 100)
  await page.keyboard.up('Shift')
  await expect.poll(left).toBeGreaterThan(0)
  await page.waitForTimeout(500)
  expect(await left()).toBeLessThanOrEqual(110)
  await close()
})

test('창은 400×300보다 작아지지 않는다', async () => {
  const { app, close } = await start()
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getMinimumSize())).toEqual([400, 300])
  await close()
})

test('가장 작은 창에서도 메뉴와 스위치를 누를 수 있다', async () => {
  const { app, page, close } = await start()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(400, 300))
  await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(400)
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  const buttons = page.locator('#menubar > button, #mode-switch > button')
  expect(await buttons.count()).toBe(6)
  let end = 0
  for (const button of await buttons.all()) {
    const { left, right, top, bottom } = await rect(button)
    expect(left).toBeGreaterThanOrEqual(end - 1)   // the two sides of the switch share a border
    expect(top).toBeGreaterThanOrEqual(42)
    expect(bottom).toBeLessThanOrEqual(84)
    end = right
  }
  expect(end).toBeLessThanOrEqual(size.width)

  const menu = page.locator('#menubar [role=menu]')
  for (const label of ['편집', '보기', '도움말', '파일']) {
    await page.keyboard.press('Escape')
    await openMenu(page, label)
    const box = await rect(menu)
    expect(box.left, label).toBeGreaterThanOrEqual(0)
    expect(box.right, label).toBeLessThanOrEqual(size.width)
    expect(box.bottom, label).toBeLessThanOrEqual(size.height)
    await menu.hover()
    const last = menu.locator('[role^=menuitem]').last()
    await expect.poll(async () => {
      await page.mouse.wheel(0, 1000)   // again: one right after the menu opened can be lost
      return (await rect(last)).bottom
    }, label).toBeLessThanOrEqual(box.bottom)
  }

  // also in a scrolled menu the submenu starts beside its item
  const recent = menu.locator('[data-submenu]')
  await recent.click()
  await expect.poll(() => menu.count()).toBe(2)
  const first = menu.nth(1).locator('[role=menuitem]').first()
  await expect.poll(async () => Math.abs((await rect(first)).top - (await rect(recent)).top)).toBeLessThanOrEqual(1)
  await close()
})

test('고대비에서도 켜진 것이 구별된다', async () => {
  const { page, close } = await start({ 'a.md': '가\n', 'b.md': '# 나\n\n## 다\n' })
  await page.emulateMedia({ forcedColors: 'active' })
  // its background and its four borders, as far as they stand out from the page
  const look = (selector) => page.locator(selector).first().evaluate((el) => {
    const rgb = (color) => color.match(/[\d.]+/g).slice(0, 3).join()
    const page = rgb(getComputedStyle(document.querySelector('body > #workspace')).backgroundColor)
    const seen = (color) => (/^rgba.*, 0\)$/.test(color) || rgb(color) === page ? 'none' : rgb(color))
    const style = getComputedStyle(el)
    return [style.backgroundColor, ...['Top', 'Right', 'Bottom', 'Left']
      .map((side) => (parseFloat(style[`border${side}Width`]) ? style[`border${side}Color`] : 'rgba(0, 0, 0, 0)'))].map(seen)
  })
  await expect.poll(() => page.locator('#toc a[aria-current=true]').count()).toBe(1)
  const same = []
  for (const [on, off] of [
    ['#tabstrip [aria-selected=true]', '#tabstrip [aria-selected=false]'],
    ['#mode-switch [aria-pressed=true]', '#mode-switch [aria-pressed=false]'],
    ['#toc a[aria-current=true]', '#toc a:not([aria-current])'],
  ]) if (String(await look(on)) === String(await look(off))) same.push(on)
  expect(same).toEqual([])

  await page.keyboard.press('Control+w')
  await page.keyboard.press('Control+w')
  await page.locator('#empty-open').waitFor()
  for (const button of ['#empty-open', '#empty-new']) expect((await look(button)).slice(1), button).not.toContain('none')
  await close()
})
