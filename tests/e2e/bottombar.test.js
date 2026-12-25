import fs from 'node:fs'
import { expect, test } from 'vitest'
import { launch, patchDialogs } from './helpers.js'

async function start(files) {
  const s = await launch({ files, open: Object.keys(files) })
  const { page } = s
  const tabs = page.locator('#tabstrip [role=tab]')
  const path = page.locator('#bottombar .path')
  const buttons = page.locator('#bottombar .zoom button')
  await expect.poll(() => tabs.count()).toBe(Object.keys(files).length)
  return {
    ...s,
    tabs,
    bar: page.locator('#bottombar'),
    shown: async () => [await path.textContent(), await path.getAttribute('title')],
    buttons,
    out: buttons.nth(0),
    ratio: buttons.nth(1),
    into: buttons.nth(2),
    focused: () => page.evaluate(() => document.activeElement.ariaLabel ?? document.activeElement.id),
  }
}

async function resize({ app, page }, width, height) {
  // the size of the page in a window of the size asked for
  const content = await app.evaluate(({ BrowserWindow }, size) => {
    const [win] = BrowserWindow.getAllWindows()
    win.setSize(...size)
    return win.getContentSize()
  }, [width, height])
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual(content)
}

test('지금 문서의 경로가 보인다', async () => {
  const { app, page, path, tabs, bar, shown, close } = await start({ 'a.md': '가\n', 'b.md': '나\n' })
  await expect.poll(shown).toEqual([path('b.md'), path('b.md')])
  const box = await bar.boundingBox()
  expect(box.height).toBe(30)
  expect(box.y + box.height).toBe(await page.evaluate(() => innerHeight))
  await page.keyboard.press('Control+Tab')
  await expect.poll(shown).toEqual([path('a.md'), path('a.md')])
  await page.keyboard.press('Control+n')
  await expect.poll(shown).toEqual(['저장하지 않은 새 파일', ''])
  await patchDialogs(app, { save: [path('new.md')], ask: ['저장 안 함'] })
  await page.keyboard.press('Control+s')
  await expect.poll(shown).toEqual([path('new.md'), path('new.md')])
  fs.unlinkSync(path('new.md'))
  await expect.poll(() => page.locator('#statusbar').textContent()).toBe(`파일이 없어졌습니다: ${path('new.md')}`)
  expect(await shown()).toEqual([path('new.md'), path('new.md')])
  for (const left of [2, 1, 0]) {
    await page.keyboard.press('Control+w')
    await expect.poll(() => tabs.count()).toBe(left)
  }
  expect(await bar.isVisible()).toBe(false)
  expect((await shown())[0]).toBe('')   // no file is no new file
  await close()
})

test('자리가 모자라면 폴더를 줄이고 파일 이름은 다 보인다', async () => {
  const deep = '아주 긴 이름의 첫째 폴더/아주 긴 이름의 둘째 폴더/회의록.md'
  const long = `${'긴'.repeat(117)}.md`
  const s = await start({ [long]: '가\n', [deep]: '나\n' })
  const { page, bar, shown, buttons, close } = s
  await resize(s, 400, 300)
  const cut = () => page.locator('#bottombar .path span').evaluateAll((els) => els.map((el) => el.scrollWidth > el.clientWidth))
  const inside = async () => {
    expect(await bar.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    expect(await buttons.evaluateAll((els) => els.map((el) => {
      const { left, right, width } = el.getBoundingClientRect()
      return left >= 0 && right <= innerWidth && width >= 28
    }))).toEqual([true, true, true])
  }
  expect(await cut()).toEqual([true, false])
  await inside()
  await page.keyboard.press('Control+Tab')
  await expect.poll(async () => (await shown())[0].endsWith(long)).toBe(true)
  expect((await cut())[1]).toBe(true)
  await inside()
  await close()
})

test('버튼으로 확대하고 축소하고 되돌린다', async () => {
  const { page, buttons, out, ratio, into, close } = await start({ 'a.md': '\n' })
  const source = () => page.locator('.cm-line').first().textContent()
  await page.keyboard.press('Control+e')
  await page.keyboard.type('a')
  await into.click()
  await expect.poll(() => ratio.textContent()).toBe('110%')
  await page.keyboard.type('b')
  expect(await source()).toBe('ab')
  await out.click()
  await out.click()
  await expect.poll(() => ratio.textContent()).toBe('90%')
  await ratio.click()
  await expect.poll(() => ratio.textContent()).toBe('100%')
  await page.locator('#bottombar .path').click()
  await page.keyboard.type('c')
  expect(await source()).toBe('abc')
  expect([await out.textContent(), await into.textContent()]).toEqual(['−', '+'])
  expect(await buttons.evaluateAll((els) => els.map((el) => [el.ariaLabel, el.title]))).toEqual([
    ['축소', '축소 (Ctrl+-)'], [null, '원래 크기 (Ctrl+0)'], ['확대', '확대 (Ctrl+=)'],
  ])
  await page.keyboard.press('Control+=')
  await expect.poll(() => ratio.textContent()).toBe('110%')
  await close()
})

test('끝에 닿은 버튼은 흐려지고 초점은 남는다', async () => {
  const { page, out, ratio, into, focused, close } = await start({ 'a.md': '가\n' })
  const off = (button) => button.getAttribute('aria-disabled')
  const color = (button) => button.evaluate((el) => getComputedStyle(el).color)
  await into.focus()
  for (let i = 0; i < 7; i++) await page.keyboard.press('Enter')
  await expect.poll(() => ratio.textContent()).toBe('300%')
  expect(await off(into)).toBe('true')
  expect(await off(out)).toBe('false')
  expect(await color(into)).not.toBe(await color(out))
  expect(await focused()).toBe('확대')
  const view = page.locator('#menubar > button', { hasText: '보기' })
  await view.click()
  expect(await page.locator('#menubar [data-id="view.zoomIn"]').getAttribute('aria-disabled')).toBe('true')
  await view.click()
  await page.keyboard.press('Enter')
  expect(await ratio.textContent()).toBe('300%')
  await out.click()
  await expect.poll(() => ratio.textContent()).toBe('250%')
  expect(await off(into)).toBe('false')
  for (let i = 0; i < 11; i++) await page.keyboard.press('Control+-')
  await expect.poll(() => ratio.textContent()).toBe('50%')
  expect(await off(out)).toBe('true')
  await close()
})

test('찾기 창이 열려 있으면 문서에서 Tab은 찾기 창이 먼저다', async () => {
  const { page, focused, close } = await start({ 'a.md': '가\n' })
  await page.keyboard.press('Control+f')
  await page.locator('#preview-pane').focus()
  await page.keyboard.press('Tab')
  expect(await focused()).toBe('찾기')
  await close()
})

test('키보드로 가면 테두리가 보인다', async () => {
  const { page, focused, close } = await start({ 'a.md': '가\n' })
  await page.locator('#preview-pane').focus()
  await page.keyboard.press('Tab')
  expect(await focused()).toBe('축소')
  expect(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle)).toBe('solid')
  await close()
})
