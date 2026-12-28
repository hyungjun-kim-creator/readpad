import fs from 'node:fs'
import { expect, test } from 'vitest'
import { dialogCalls, launch, patchDialogs } from './helpers.js'

async function start(files = { 'a.md': '가\n' }, open = Object.keys(files)) {
  const s = await launch({ files, open })
  const { app, page } = s
  const tabs = page.locator('#tabstrip [role=tab]')
  const tops = page.locator('#menubar > [role=menuitem]')
  const menus = page.locator('#menubar [role=menu]')
  const item = (label) => menus.locator('[role^=menuitem]').filter({ has: page.getByText(label, { exact: true }) })
  const top = (label) => tops.filter({ hasText: label })
  const v = {
    ...s,
    tabs,
    tops,
    menus,
    item,
    top,
    titles: () => tabs.allTextContents(),
    mode: () => page.locator('#workspace').getAttribute('data-mode'),
    source: () => page.locator('.cm-line').evaluateAll((els) => els.map((el) => el.textContent).join('\n')),
    press: async (...keys) => { for (const key of keys) await page.keyboard.press(key) },
    // by mouse: the top menu, then each item
    choose: async (menu, ...labels) => {
      await top(menu).click()
      for (const label of labels) await item(label).click()
    },
    toEdit: async () => {
      await page.keyboard.press('Control+e')
      await expect.poll(v.mode).toBe('edit')
    },
    // what has the keyboard focus: a menu label, or the part of the program
    focused: () => page.evaluate(() => {
      const el = document.activeElement
      if (el.closest('#menubar')) return (el.querySelector('span') ?? el).textContent
      if (el.matches('.cm-content')) return 'editor'
      if (el.matches('.tab')) return `tab ${el.textContent}`
      return el.id || el.tagName
    }),
    answer: (queues) => patchDialogs(app, queues),
    // time for something wrong to show itself
    pause: () => page.waitForTimeout(500),
  }
  await expect.poll(() => tabs.count()).toBe(open.length)
  return v
}

// The copy and paste tests go through the real clipboard of the person at this PC: put it back.
async function keepingClipboard(app, fn) {
  await app.evaluate(async ({ clipboard }) => {
    const items = []
    for (const item of await clipboard.read()) {
      const data = {}
      for (const type of item.types) data[type] = await item.getType(type)
      if (item.types.length) items.push(data)
    }
    const types = items.flatMap((data) => Object.keys(data)).sort()
    globalThis.__clipboard = { items, types, text: await clipboard.readText() }
  })
  try {
    await fn()
  } finally {
    // the text is compared in there, so that a failure does not print what was on the clipboard
    const restored = await app.evaluate(async ({ clipboard, ClipboardItem }) => {
      const { items, types, text } = globalThis.__clipboard
      if (items.length) await clipboard.write(items.map((data) => new ClipboardItem(data)))
      else clipboard.clear()
      const now = (await clipboard.read()).flatMap((item) => item.types).sort()
      return { sameText: await clipboard.readText() === text, before: types, now }
    })
    expect(restored.sameText).toBe(true)
    // a marker of Windows without content, which Electron reads but cannot write
    const formats = (types) => types.filter((type) => !type.includes('format="EnterpriseDataProtectionId"'))
    expect(formats(restored.now)).toEqual(formats(restored.before))
  }
}

test('메뉴 네 개와 항목, 단축키 글자가 보인다', async () => {
  const { page, tops, menus, item, top, close } = await start()
  expect(await tops.allTextContents()).toEqual(['파일', '편집', '보기', '도움말'])
  expect(await page.locator('#menubar').getAttribute('role')).toBe('menubar')
  expect(await top('파일').getAttribute('aria-haspopup')).toBe('menu')
  expect(await menus.count()).toBe(0)
  await top('파일').click()
  expect(await menus.count()).toBe(1)
  expect(await top('파일').getAttribute('aria-expanded')).toBe('true')
  expect(await item('다른 이름으로 저장...').locator('.accel').textContent()).toBe('Ctrl+Shift+S')
  expect(await item('최근 파일').getAttribute('aria-haspopup')).toBe('menu')
  await top('파일').click()
  expect(await menus.count()).toBe(0)
  await close()
})

test('쓸 수 없는 항목은 흐리게', async () => {
  const { page, path, menus, item, top, choose, titles, toEdit, answer, pause, close } = await start()
  await answer({})
  const before = new Date('2020-01-01')
  fs.utimesSync(path('a.md'), before, before)

  await top('파일').click()
  expect(await item('저장').getAttribute('aria-disabled')).toBe('true')
  expect(await item('열기...').getAttribute('aria-disabled')).toBe(null)
  await item('저장').click({ force: true })
  await pause()
  expect(await menus.count()).toBe(1)
  expect(fs.statSync(path('a.md')).mtimeMs).toBe(before.getTime())
  await top('파일').click()

  await top('편집').click()
  expect(await item('바꾸기').getAttribute('aria-disabled')).toBe('true')
  await item('바꾸기').click({ force: true })
  expect(await menus.count()).toBe(1)
  await top('편집').click()

  // the state is computed again each time a menu opens
  await toEdit()
  await page.keyboard.type('X')
  await top('편집').click()
  expect(await item('바꾸기').getAttribute('aria-disabled')).toBe(null)
  await top('편집').click()
  await top('파일').click()
  expect(await item('저장').getAttribute('aria-disabled')).toBe(null)
  await top('파일').click()
  await choose('파일', '저장')
  await expect.poll(titles).toEqual(['a.md'])
  expect(fs.readFileSync(path('a.md'), 'utf8')).toBe('X가\n')
  expect(await menus.count()).toBe(0)
  await close()
})

test('보기 메뉴로 모드를 바꾼다', async () => {
  const { item, top, choose, mode, close } = await start()
  await choose('보기', '편집 모드')
  expect(await mode()).toBe('edit')
  await top('보기').click()
  expect(await item('편집 모드').getAttribute('role')).toBe('menuitemradio')
  expect(await item('편집 모드').getAttribute('aria-checked')).toBe('true')
  expect(await item('뷰어 모드').getAttribute('aria-checked')).toBe('false')
  expect(await item('목차').getAttribute('role')).toBe('menuitemcheckbox')
  await item('뷰어 모드').click()
  expect(await mode()).toBe('view')
  await close()
})

test('모드 스위치', async () => {
  const { page, tabs, press, mode, focused, close } = await start({ 'a.md': '가\n', 'b.md': '나\n' })
  const viewButton = page.locator('#mode-view')
  const editButton = page.locator('#mode-edit')
  const pressed = async () => [await viewButton.getAttribute('aria-pressed'), await editButton.getAttribute('aria-pressed')]
  expect(await viewButton.textContent()).toBe('뷰어')
  expect(await editButton.textContent()).toBe('편집')
  expect(await pressed()).toEqual(['true', 'false'])

  await editButton.click()
  expect(await mode()).toBe('edit')
  expect(await pressed()).toEqual(['false', 'true'])
  expect(await focused()).toBe('editor')

  // the switch shows the mode of the tab, however it was changed
  await tabs.filter({ hasText: 'a.md' }).click()
  expect(await pressed()).toEqual(['true', 'false'])
  await tabs.filter({ hasText: 'b.md' }).click()
  expect(await pressed()).toEqual(['false', 'true'])
  await press('Control+e')
  expect(await pressed()).toEqual(['true', 'false'])

  await press('Control+w', 'Control+w')
  await expect.poll(mode).toBe('empty')
  expect([await viewButton.isDisabled(), await editButton.isDisabled()]).toEqual([true, true])
  expect(await pressed()).toEqual(['false', 'false'])
  await close()
})

test('키보드만으로 메뉴 조작', async () => {
  const { menus, press, mode, toEdit, focused, close } = await start()
  await toEdit()
  expect(await focused()).toBe('editor')
  await press('Alt')
  expect(await focused()).toBe('파일')
  expect(await menus.count()).toBe(0)
  await press('ArrowRight', 'ArrowRight')
  expect(await focused()).toBe('보기')
  await press('ArrowDown')
  expect(await focused()).toBe('뷰어 모드')
  await press('Enter')
  expect(await mode()).toBe('view')
  expect(await menus.count()).toBe(0)
  expect(await focused()).toBe('preview-pane')

  await toEdit()
  await press('Alt', 'ArrowDown')
  expect(await menus.count()).toBe(1)
  await press('Escape')
  expect(await menus.count()).toBe(0)
  expect(await focused()).toBe('editor')

  // F10, moving around, and leaving the bar without choosing anything
  await press('F10', 'ArrowLeft')
  expect(await focused()).toBe('도움말')
  await press('ArrowDown')
  expect(await focused()).toBe('단축키 목록')
  await press('ArrowDown')
  expect(await focused()).toBe('프로그램 정보')
  await press('ArrowDown')
  expect(await focused()).toBe('단축키 목록')
  await press('ArrowUp')
  expect(await focused()).toBe('프로그램 정보')
  await press('ArrowRight')
  expect(await focused()).toBe('새 파일')
  await press('End')
  expect(await focused()).toBe('끝내기')
  await press('ArrowLeft')
  expect(await focused()).toBe('단축키 목록')
  await press('Escape')
  expect(await focused()).toBe('editor')
  await press('F10', 'F10')
  expect(await focused()).toBe('editor')
  await press('Alt', 'Alt')
  expect(await focused()).toBe('editor')
  await press('Alt', 'Escape')
  expect(await focused()).toBe('editor')
  await close()
})

test('Alt 는 혼자 눌렀다 뗄 때만 메뉴로 간다', async () => {
  const { page, press, toEdit, focused, source, close } = await start()
  await toEdit()
  await page.keyboard.down('Alt')
  await press('x')
  await page.keyboard.up('Alt')
  expect(await focused()).toBe('editor')

  await page.keyboard.down('Alt')
  await page.locator('#preview').click()
  await page.keyboard.up('Alt')
  expect(await focused()).not.toBe('파일')

  await page.locator('.cm-content').click()
  await page.keyboard.down('Alt')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))   // Alt+Tab
  await page.keyboard.up('Alt')
  expect(await focused()).toBe('editor')

  expect(await source()).toBe('가\n')
  await press('Alt')
  expect(await focused()).toBe('파일')
  await close()
})

test('편집 메뉴의 실행 취소는 편집기에 적용된다', async () => {
  const { page, choose, press, titles, source, toEdit, focused, close } = await start()
  await toEdit()
  await page.keyboard.type('abc')
  await choose('편집', '실행 취소')
  await expect.poll(source).toBe('가\n')
  expect(await focused()).toBe('editor')
  expect(await titles()).toEqual(['a.md'])
  await choose('편집', '다시 실행')
  await expect.poll(source).toBe('abc가\n')
  expect(await focused()).toBe('editor')

  // the same by keyboard: the focus is back before the command runs
  await press('Alt', 'ArrowRight', 'ArrowDown')
  expect(await focused()).toBe('실행 취소')
  await press('Enter')
  await expect.poll(source).toBe('가\n')
  expect(await focused()).toBe('editor')
  await page.keyboard.type('!')
  expect(await source()).toBe('!가\n')
  await close()
})

test('편집 메뉴의 복사와 붙여넣기', async () => {
  const { app, page, choose, press, source, toEdit, focused, close } = await start({ 'a.md': '가나' })
  await toEdit()
  await keepingClipboard(app, async () => {
    await press('Control+a')
    await choose('편집', '복사')
    expect(await focused()).toBe('editor')
    await press('Control+End')
    await choose('편집', '붙여넣기')
    await expect.poll(source).toBe('가나가나')
    expect(await focused()).toBe('editor')

    await press('Control+a')
    await choose('편집', '잘라내기')
    await expect.poll(source).toBe('')
    // by keyboard, so the focus has to come back from the menu first
    await press('Alt', 'ArrowRight', 'ArrowDown')
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown')
    expect(await focused()).toBe('붙여넣기')
    await press('Enter')
    await expect.poll(source).toBe('가나가나')
  })
  await close()
})

test('최근 파일 목록에서 연다', async () => {
  const { page, path, menus, item, choose, press, titles, focused, pause, close } = await start({ 'a.md': '가', 'b.md': '나' })
  await press('Control+w', 'Control+w')
  await expect.poll(titles).toEqual([])

  await choose('파일', '최근 파일')
  await expect.poll(() => menus.nth(1).locator('[role=menuitem]').allTextContents()).toEqual([path('b.md'), path('a.md')])
  expect(await item('최근 파일').getAttribute('aria-expanded')).toBe('true')
  await item(path('a.md')).click()
  await expect.poll(titles).toEqual(['a.md'])
  expect(await menus.count()).toBe(0)

  // by keyboard: a level down and back, one Escape per level
  await press('Alt', 'ArrowDown', 'ArrowDown', 'ArrowDown')
  expect(await focused()).toBe('최근 파일')
  await press('ArrowRight')
  await expect.poll(focused).toBe(path('a.md'))
  await press('ArrowLeft')
  expect(await focused()).toBe('최근 파일')
  expect(await menus.count()).toBe(1)
  await press('Enter')
  await expect.poll(focused).toBe(path('a.md'))
  await press('Escape')
  expect(await focused()).toBe('최근 파일')
  expect(await menus.count()).toBe(1)
  await press('ArrowRight')
  await expect.poll(focused).toBe(path('a.md'))
  await press('ArrowDown', 'Enter')
  await expect.poll(titles).toEqual(['a.md', 'b.md'])
  expect(await menus.count()).toBe(0)

  // a file that is gone is reported like any other
  await press('Control+w')
  fs.rmSync(path('b.md'))
  await choose('파일', '최근 파일', path('b.md'))
  await expect.poll(() => page.locator('#statusbar').textContent()).toBe(`파일을 찾을 수 없습니다: ${path('b.md')}`)
  await pause()
  expect(await titles()).toEqual(['a.md'])
  await close()
})

test('최근 파일이 없으면 흐린 항목 하나를 보인다', async () => {
  const { menus, item, choose, close } = await start({})
  await choose('파일', '최근 파일')
  await expect.poll(() => menus.nth(1).locator('[role=menuitem]').allTextContents()).toEqual(['최근 파일이 없습니다'])
  expect(await item('최근 파일이 없습니다').getAttribute('aria-disabled')).toBe('true')
  await item('최근 파일이 없습니다').click({ force: true })
  expect(await menus.count()).toBe(2)
  await close()
})

test('끝내기는 닫기 절차를 따른다', async () => {
  const { app, page, choose, press, titles, toEdit, answer, pause, path } = await start()
  await toEdit()
  await page.keyboard.type('X')
  await answer({ ask: ['취소'] })
  await choose('파일', '끝내기')
  await expect.poll(async () => (await dialogCalls(app)).length).toBe(1)
  await pause()
  expect((await dialogCalls(app))[0].options.message).toBe('"a.md"의 변경 내용을 저장할까요?')
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  expect(await titles()).toEqual(['a.md ●'])

  await press('Control+s')
  await expect.poll(titles).toEqual(['a.md'])
  const closed = app.waitForEvent('close')
  await choose('파일', '끝내기')
  await closed
  expect(fs.readFileSync(path('a.md'), 'utf8')).toBe('X가\n')
})

test('단축키 목록과 프로그램 정보', async () => {
  // the heading gets the id a title of the dialog could have
  const { app, page, menus, choose, press, titles, toEdit, focused, answer, pause, close } = await start({ 'a.md': '# Help title\n' })
  await toEdit()
  await choose('도움말', '단축키 목록')
  const dialog = page.locator('dialog#help-dialog[open]')
  expect(await dialog.count()).toBe(1)
  expect(await page.getByRole('dialog', { name: '단축키 목록' }).count()).toBe(1)
  expect(await dialog.locator('tr').filter({ hasText: '다른 이름으로 저장...' }).locator('td').allTextContents())
    .toEqual(['다른 이름으로 저장...', 'Ctrl+Shift+S'])
  expect(await dialog.textContent()).toContain('Ctrl+E')
  expect(await dialog.locator('h3').allTextContents()).toEqual(['파일', '편집', '보기'])
  // nothing happens behind the dialog
  await press('Control+w', 'Alt', 'F10')
  await pause()
  expect(await titles()).toEqual(['a.md'])
  expect(await menus.count()).toBe(0)
  await press('Escape')
  expect(await dialog.count()).toBe(0)
  expect(await focused()).toBe('editor')

  await answer({ ask: ['확인'] })
  await choose('도움말', '프로그램 정보')
  await expect.poll(async () => (await dialogCalls(app)).length).toBe(1)
  expect((await dialogCalls(app))[0].options).toMatchObject({ message: 'Readpad 0.2.0', buttons: ['확인'], cancelId: 0 })

  // in the smallest window the list scrolls inside the dialog, and the button that closes it stays in view
  await choose('도움말', '단축키 목록')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(400, 300))
  await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(400)
  const inside = () => dialog.getByRole('button', { name: '닫기' }).evaluate((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect()
    return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight
  })
  expect(await inside()).toBe(true)
  expect(await dialog.evaluate((el) => [el.scrollHeight > el.clientHeight, el.scrollWidth > el.clientWidth])).toEqual([true, false])
  await dialog.evaluate((el) => { el.scrollTop = el.scrollHeight })
  expect(await inside()).toBe(true)
  await close()
})

test('메뉴 밖을 누르면 닫힌다', async () => {
  const { page, menus, top, press, toEdit, focused, close } = await start()
  await toEdit()
  await top('파일').click()
  expect(await focused()).toBe('editor')   // the mouse does not move the focus
  await page.locator('#preview').click()
  expect(await menus.count()).toBe(0)
  expect(await top('파일').getAttribute('aria-expanded')).toBe('false')

  await page.locator('.cm-content').click()
  await press('Alt', 'ArrowDown')
  await page.locator('#tabstrip').click({ position: { x: 600, y: 10 } })
  expect(await menus.count()).toBe(0)

  // another program comes to the front
  await page.locator('.cm-content').click()
  await press('Alt', 'ArrowDown')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  expect(await menus.count()).toBe(0)
  expect(await focused()).toBe('editor')

  // pointing at another top menu switches to it
  await top('파일').click()
  await top('보기').hover()
  expect(await top('보기').getAttribute('aria-expanded')).toBe('true')
  expect(await menus.count()).toBe(1)
  expect(await focused()).toBe('editor')
  await close()
})

test('메뉴가 열려 있는 동안 친 글자는 문서에 가지 않고, 단축키는 메뉴를 닫고 실행된다', async () => {
  const { page, path, menus, top, press, titles, source, toEdit, focused, pause, close } = await start()
  await toEdit()
  await page.keyboard.type('X')

  await top('편집').click()
  await press('y', 'Enter', 'Backspace', 'Delete', 'Tab', 'Control+z', 'Control+a')
  expect(await menus.count()).toBe(1)
  expect(await source()).toBe('X가\n')
  await press('Escape')
  expect(await focused()).toBe('editor')

  await press('Alt', 'ArrowDown', 'y', 'Tab', 'Control+z')
  expect(await menus.count()).toBe(1)
  expect(await focused()).toBe('새 파일')
  expect(await source()).toBe('X가\n')

  await press('Control+s')
  await expect.poll(titles).toEqual(['a.md'])
  expect(await menus.count()).toBe(0)
  expect(await focused()).toBe('editor')
  expect(fs.readFileSync(path('a.md'), 'utf8')).toBe('X가\n')

  // Alt and AltGr: opened by mouse, the focus is still in the editor when the key comes
  const cdp = await page.context().newCDPSession(page)
  const altGr = async (char) => {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: 3, key: char, text: char })
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 3, key: char })
  }
  await altGr('@')   // without a menu it does type
  expect(await source()).toContain('@')
  await press('Backspace')
  await expect.poll(source).toBe('X가\n')
  await press('Control+Home')
  for (const send of [() => press('Alt+ArrowDown'), () => press('Shift+Alt+ArrowDown'), () => altGr('@')]) {
    await top('편집').click()
    expect(await focused()).toBe('editor')
    await send()
    expect(await source()).toBe('X가\n')
    expect(await menus.count()).toBe(1)
    await press('Escape')
  }
  // what Windows does with Alt stays
  await top('편집').click()
  expect(await page.evaluate(() => ['F4', ' '].map((key) => {
    const event = new KeyboardEvent('keydown', { key, altKey: true, cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }))).toEqual([false, false])
  await press('Escape')

  await top('파일').click()
  await press('Control+n')
  await expect.poll(titles).toEqual(['a.md', '제목 없음'])
  expect(await menus.count()).toBe(0)
  await pause()
  expect(await focused()).toBe('editor')
  await close()
})

test('다시 불러와도 메뉴의 초점은 그대로', async () => {
  const { page, path, menus, press, toEdit, source, focused, pause, close } = await start()
  const preview = () => page.locator('#preview').textContent()
  await toEdit()
  await press('Alt', 'ArrowDown', 'ArrowDown')
  expect(await focused()).toBe('열기...')
  fs.writeFileSync(path('a.md'), '밖\n')
  await expect.poll(preview).toContain('밖')
  await pause()
  expect(await focused()).toBe('열기...')
  expect(await menus.count()).toBe(1)
  await press('Escape')
  expect(await focused()).toBe('editor')
  expect(await source()).toBe('밖\n')

  // the tab that had the focus is drawn anew by the reload
  await page.locator('#tabstrip [role=tab]').focus()
  await press('Alt', 'ArrowDown')
  fs.writeFileSync(path('a.md'), '또\n')
  await expect.poll(preview).toContain('또')
  await press('Escape')
  expect(await focused()).toBe('tab a.md')
  await close()
})

test('보이는 탭이 바뀌면 메뉴가 닫힌다', async () => {
  const { app, path, menus, press, titles, toEdit, focused, close } = await start({ 'a.md': '가', 'b.md': '나' }, ['a.md'])
  await toEdit()
  await press('Alt', 'ArrowDown')
  await app.evaluate(({ app }, p) => {
    app.emit('second-instance', {}, [process.execPath, '.', p], process.cwd())
  }, path('b.md'))
  await expect.poll(titles).toEqual(['a.md', 'b.md'])
  expect(await menus.count()).toBe(0)
  expect(await focused()).toBe('preview-pane')
  await close()
})

test('바와 탭 줄의 빈 곳을 눌러도 초점은 그대로', async () => {
  const { page, menus, top, press, source, toEdit, focused, close } = await start()
  await toEdit()
  const spots = [['#topbar', { x: 600, y: 18 }], ['#tabstrip', { x: 700, y: 18 }]]
  const opens = [async () => {}, () => top('파일').click(), () => press('Alt', 'ArrowDown')]
  let typed = ''
  for (const open of opens) {
    for (const [selector, position] of spots) {
      await open()
      await page.locator(selector).click({ position })
      expect(await menus.count()).toBe(0)
      expect(await focused()).toBe('editor')
      await page.keyboard.type('Q')
      typed += 'Q'
      expect(await source()).toBe(`${typed}가\n`)
    }
  }
  await close()
})

test('도움말 창 뒤에서 다른 문서가 열려도 닫은 뒤 초점이 문서에 있다', async () => {
  const { app, path, press, choose, titles, toEdit, focused, close } = await start({ 'a.md': '가', 'b.md': '나' }, ['a.md'])
  await toEdit()
  await choose('도움말', '단축키 목록')
  await app.evaluate(({ app }, p) => {
    app.emit('second-instance', {}, [process.execPath, '.', p], process.cwd())
  }, path('b.md'))
  await expect.poll(titles).toEqual(['a.md', 'b.md'])
  await press('Escape')
  await expect.poll(focused).toBe('preview-pane')
  await close()
})

test('긴 최근 파일 목록도 창 안에서 끝까지 고를 수 있다', async () => {
  const names = Array.from({ length: 10 }, (_, i) => `${'아주 긴 이름의 문서 '.repeat(12)}${i}.md`)
  const { app, page, path, menus, item, choose, press, titles, focused, close } =
    await start(Object.fromEntries(names.map((name) => [name, '가'])))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(800, 600))
  await expect.poll(() => page.evaluate(() => innerHeight)).toBeLessThanOrEqual(600)
  const oldest = item(path(names[0]))
  // how far the list and the item reach past the window, and how far the program has moved up
  const outside = () => oldest.evaluate((el) => ({
    list: Math.max(el.parentElement.getBoundingClientRect().bottom - innerHeight, 0),
    item: Math.max(el.getBoundingClientRect().bottom - innerHeight, 0),
    program: Math.abs(document.getElementById('titlebar').getBoundingClientRect().top),
  }))

  await press('Alt', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight')
  await expect.poll(() => menus.nth(1).locator('[role=menuitem]').count()).toBe(10)
  await press('End')
  expect(await focused()).toBe(path(names[0]))
  expect(await outside()).toEqual({ list: 0, item: 0, program: 0 })
  await press('Escape', 'Escape')

  await press('Control+w')
  await expect.poll(async () => (await titles()).length).toBe(9)
  await choose('파일', '최근 파일')
  await expect.poll(() => menus.nth(1).locator('[role=menuitem]').count()).toBe(10)
  // the scrollbar answers only once the list has been drawn
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const list = await menus.nth(1).boundingBox()
  await page.mouse.click(list.x + list.width - 8, list.y + list.height - 30)   // the scrollbar, under its thumb
  await expect.poll(() => menus.nth(1).evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  expect(await menus.count()).toBe(2)
  const closed = item(path(names[9]))
  await closed.click()
  await expect.poll(async () => (await titles()).length).toBe(10)
  await close()
})

test('문서의 tab 클래스는 탭이 아니다', async () => {
  const { page, path, press, toEdit, focused, close } = await start({ 'a.md': '<a class="tab" href="#x">링크</a>\n' })
  await page.locator('#preview a.tab').focus()
  await press('Alt', 'ArrowDown')
  fs.writeFileSync(path('a.md'), '<a class="tab" href="#x">새 링크</a>\n')
  await expect.poll(() => page.locator('#preview a.tab').textContent()).toBe('새 링크')
  await press('Escape')
  expect(await focused()).toBe('preview-pane')
  await close()
})
