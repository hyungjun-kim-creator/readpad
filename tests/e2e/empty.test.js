import fs from 'node:fs'
import { expect, test } from 'vitest'
import { launch } from './helpers.js'

async function start(files = {}, open = Object.keys(files), userData) {
  const s = await launch({ files, open, userData })
  const { page } = s
  const tabs = page.locator('#tabstrip [role=tab]')
  const v = {
    ...s,
    tabs,
    entries: page.locator('#empty-recent button'),
    titles: () => page.locator('#empty-recent button').evaluateAll((els) => els.map((el) => el.title)),
    mode: () => page.locator('#workspace').getAttribute('data-mode'),
    focused: () => page.evaluate(() => document.activeElement.id || document.activeElement.tagName),
    closeAll: async () => {
      for (const _ of open) await page.keyboard.press('Control+w')
      await expect.poll(() => tabs.count()).toBe(0)
    },
  }
  await expect.poll(() => tabs.count()).toBe(open.length)
  return v
}

test('빈 화면에 최근 파일이 새것부터 다섯 개 보인다', async () => {
  const long = `${'아주 긴 이름의 문서 '.repeat(8)}.md`
  // the newest has a name that would read differently as HTML
  const names = ['0.md', '1.md', '2.md', '3.md', '4.md', long, 'a&amp;b.md'].map((name) => `주간 보고/${name}`)
  const { app, page, path, tabs, entries, titles, closeAll, close } = await start(Object.fromEntries(names.map((n) => [n, '가\n'])), names)
  await closeAll()

  const newest = names.slice(2).reverse().map(path)
  await expect.poll(titles).toEqual(newest)
  expect(await page.locator('#empty-recent').getAttribute('aria-label')).toBe('최근 파일')
  expect(await entries.first().locator('span').allTextContents()).toEqual(['a&amp;b.md', '주간 보고'])
  expect(await entries.last().locator('span').allTextContents()).toEqual(['2.md', '주간 보고'])

  // both pictures are in
  const widths = () => page.locator('#empty-state img').evaluateAll((els) => els.map((el) => [el.getAttribute('src'), el.naturalWidth]))
  await expect.poll(widths).toEqual([['app-64.svg', 64], ...Array(5).fill(['file-16.svg', 16])])

  // a long name is cut short, and its folder stays
  const [name, folder] = await entries.nth(1).locator('span').evaluateAll((els) => els.map((el) => ({
    cut: el.scrollWidth > el.clientWidth, right: el.getBoundingClientRect().right, end: el.parentElement.getBoundingClientRect().right,
  })))
  expect([name.cut, folder.cut]).toEqual([true, false])
  expect(folder.right).toBeLessThanOrEqual(folder.end)

  // in the smallest window the top is not cut off, and the last entry can be scrolled to
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(400, 300))
  await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(400)
  expect((await page.locator('#empty-state .mark').boundingBox()).y).toBeGreaterThanOrEqual(84)
  await entries.last().scrollIntoViewIfNeeded()
  const last = await entries.last().boundingBox()
  expect(last.y + last.height).toBeLessThanOrEqual(await page.evaluate(() => innerHeight))

  await entries.nth(2).click()
  await expect.poll(() => tabs.allTextContents()).toEqual(['4.md'])
  await close()
})

test('최근 파일이 없으면 목록이 보이지 않는다', async () => {
  const { page, close } = await start()
  await page.locator('#empty-open').waitFor()
  await page.waitForTimeout(500)   // time for the list to come in
  expect(await page.locator('#empty-state h1').textContent()).toBe('Readpad')
  expect(await page.locator('#empty-state button:visible').allTextContents()).toEqual(['파일 열기', '새 파일'])
  expect(await page.locator('#empty-recent').isVisible()).toBe(false)
  // a tab list without tabs is not announced
  expect(await page.getByRole('tablist').count()).toBe(0)
  await close()
})

test('새 파일 버튼은 편집 모드의 새 탭을 만든다', async () => {
  const { page, tabs, mode, close } = await start()
  await page.locator('#empty-new').click()
  await expect.poll(() => tabs.allTextContents()).toEqual(['제목 없음'])
  expect(await mode()).toBe('edit')
  expect(await page.evaluate(() => document.activeElement.matches('.cm-content'))).toBe(true)
  await close()
})

test('없어진 최근 파일은 안내하고 목록에서 빠지며 초점은 남는다', async () => {
  const { page, path, tabs, entries, titles, focused, closeAll, close } = await start({ 'a.md': '가', 'b.md': '나' })
  const status = () => page.locator('#statusbar').textContent()
  await closeAll()
  await expect.poll(titles).toEqual([path('b.md'), path('a.md')])
  expect(await focused()).toBe('empty-open')

  fs.rmSync(path('b.md'))
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  expect(await entries.first().evaluate((el) => el === document.activeElement)).toBe(true)
  await page.keyboard.press('Enter')
  await expect.poll(status).toBe(`파일을 찾을 수 없습니다: ${path('b.md')}`)
  await expect.poll(titles).toEqual([path('a.md')])
  await expect.poll(focused).toBe('empty-open')
  expect(await tabs.count()).toBe(0)

  // chosen from the menu, it leaves the list on the screen too
  fs.rmSync(path('a.md'))
  await page.locator('#menubar > button', { hasText: '파일' }).click()
  await page.locator('#menubar [data-submenu]').click()
  await page.locator('#menubar [data-path]').click()
  await expect.poll(status).toBe(`파일을 찾을 수 없습니다: ${path('a.md')}`)
  await expect.poll(() => page.locator('#empty-recent').isVisible()).toBe(false)
  await close()
})

test('파일 없이 켜면 초점은 아무 데도 없다', async () => {
  const first = await start({ 'a.md': '가' })
  await first.close()
  const { entries, focused, close } = await start({}, [], first.userData)
  await expect.poll(() => entries.count()).toBe(1)
  expect(await focused()).toBe('BODY')
  await close()
})

test('없어진 최근 파일을 두 번 눌러도 그 자리에 올라온 파일은 열리지 않는다', async () => {
  // six, so that the list stays as long and the next entry moves to exactly the same place
  const names = Array.from({ length: 6 }, (_, i) => `${i}.md`)
  const { page, path, tabs, entries, titles, closeAll, close } = await start(Object.fromEntries(names.map((n) => [n, '가'])), names)
  await closeAll()
  const newest = names.toReversed().map(path)
  await expect.poll(titles).toEqual(newest.slice(0, 5))
  fs.rmSync(path('5.md'))
  await page.evaluate(() => {
    window.__clicks = []
    window.addEventListener('click', (event) => window.__clicks.push([event.detail, event.target.closest('button')?.title]), true)
  })

  const box = await entries.first().boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.up()
  await expect.poll(titles).toEqual(newest.slice(1))
  await page.mouse.down({ clickCount: 2 })
  await page.mouse.up({ clickCount: 2 })
  // it did hit another entry, as the second of a double click
  expect(await page.evaluate(() => window.__clicks)).toEqual([[1, newest[0]], [2, newest[1]]])
  await page.waitForTimeout(500)
  expect(await tabs.count()).toBe(0)
  await close()
})
