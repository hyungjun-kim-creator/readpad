import fs from 'node:fs'
import { expect, test } from 'vitest'
import { dialogCalls, holdDialogs, holdSaves, launch, patchDialogs } from './helpers.js'

const EUCKR = Buffer.from([0xC7, 0xD1, 0xB1, 0xDB])   // '한글'
const RELOAD = '디스크의 내용으로 다시 불러오기'
const KEEP = '내 편집 유지'
const OVERWRITE = '디스크의 파일이 바뀌었습니다. 덮어쓸까요?'
const changed = (title) => `"${title}"이(가) 다른 프로그램에서 변경되었습니다.`
const unsaved = (title) => `"${title}"의 변경 내용을 저장할까요?`

// '제목 N' is on line 4N + 2 (counted from 0)
const long = '# 처음\n\n' + Array.from({ length: 120 }, (_, i) => `## 제목 ${i}\n\n문단 ${i}\n`).join('\n')

async function start(files, open = Object.keys(files)) {
  const s = await launch({ files, open })
  const { app, page } = s
  const tabs = page.locator('#tabstrip [role=tab]')
  const inWindow = (method) => app.evaluate(({ BrowserWindow }, m) => BrowserWindow.getAllWindows()[0][m](), method)
  const v = {
    ...s,
    titles: () => tabs.allTextContents(),
    tab: (name) => tabs.filter({ hasText: name }),
    active: () => page.locator('#tabstrip [role=tab][aria-selected=true] .tab-title').textContent(),
    diskMark: (name) => tabs.filter({ hasText: name }).getAttribute('data-disk'),
    mode: () => page.locator('#workspace').getAttribute('data-mode'),
    preview: () => page.locator('#preview').textContent(),
    status: () => page.locator('#statusbar').textContent(),
    // only for documents short enough to be drawn completely
    source: () => page.locator('.cm-line').evaluateAll((els) => els.map((el) => el.textContent).join('\n')),
    write: (name, content) => fs.writeFileSync(s.path(name), content),
    disk: (name) => fs.readFileSync(s.path(name), 'utf8'),
    press: (keys) => page.keyboard.press(keys),
    // types at the end of the active tab
    edit: async (text) => {
      if (await v.mode() === 'view') await page.keyboard.press('Control+e')
      await expect.poll(v.mode).toBe('edit')
      await page.keyboard.press('Control+End')
      await page.keyboard.type(text)
    },
    answer: (queues) => patchDialogs(app, queues),
    asked: async () => (await dialogCalls(app)).map(({ kind, options }) => (kind === 'ask' ? options.message : kind)),
    // the exact list of dialogs, and nothing more a moment later
    expectAsked: async (messages) => {
      await expect.poll(v.asked).toEqual(messages)
      await v.pause()
      expect(await v.asked()).toEqual(messages)
    },
    inWindow,
    closeWindow: () => inWindow('close'),
    // a second launch with this file
    openAgain: (name) => app.evaluate(({ app }, p) => {
      app.emit('second-instance', {}, [process.execPath, '.', p], process.cwd())
    }, s.path(name)),
    // time for a wrong dialog or reload to show itself, and longer than the watcher waits
    pause: () => page.waitForTimeout(500),
  }
  await expect.poll(() => tabs.count()).toBe(open.length)
  return v
}

const firstLineInEditor = (page) => page.locator('.cm-scroller').evaluate((el) => {
  const y = el.getBoundingClientRect().top + 2
  const row = [...el.querySelectorAll('.cm-lineNumbers .cm-gutterElement')]
    .find((g) => g.offsetHeight && g.getBoundingClientRect().bottom > y)
  return Number(row.textContent) - 1
})
const scrollTop = (page) => page.locator('#preview-pane').evaluate((el) => el.scrollTop)
const scrollTo = (page, top) => page.locator('#preview-pane').evaluate((el, top) => { el.scrollTop = top }, top)
const near = (actual, expected, by) => expect(Math.abs(actual - expected), `${actual} should be ${expected}±${by}`).toBeLessThanOrEqual(by)

test('내 변경이 없으면 조용히 다시 불러오고 위치를 지킨다', async () => {
  const { page, titles, answer, write, expectAsked, close } = await start({ 'long.md': long })
  await answer({})
  await scrollTo(page, 1500)
  write('long.md', long.replace('# 처음', '# 바뀐 처음'))
  await expect.poll(() => page.locator('#preview h1').textContent()).toBe('바뀐 처음')
  near(await scrollTop(page), 1500, 60)
  expect(await titles()).toEqual(['long.md'])
  await expectAsked([])
  near(await scrollTop(page), 1500, 60)
  // the keyboard still scrolls the document
  await page.keyboard.press('End')
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(3000)
  await close()
})

test('편집 모드에서도 다시 불러온다', async () => {
  const { page, tab, titles, source, answer, edit, write, press, preview, expectAsked, close } =
    await start({ 'b.md': '나', 'a.md': '가' })
  await answer({})
  await edit('1')
  await press('Control+s')
  await expect.poll(titles).toEqual(['b.md', 'a.md'])
  write('a.md', '밖\n둘')
  await expect.poll(source).toBe('밖\n둘')
  expect(await preview()).toBe('밖\n둘\n')
  expect(await titles()).toEqual(['b.md', 'a.md'])
  // the old text does not come back with the tab or with undo
  await press('Control+z')
  await tab('b.md').click()
  await tab('a.md').click()
  expect(await source()).toBe('밖\n둘')
  await edit('!')
  expect(await source()).toBe('밖\n둘!')
  await expectAsked([])
  await close()
})

test('편집 모드에서 다시 불러와도 보던 위치를 지키고 입력은 보이는 곳에 들어간다', async () => {
  const { page, titles, press, write, mode, close } = await start({ 'long.md': long })
  await scrollTo(page, 1500)
  await press('Control+e')
  await expect.poll(mode).toBe('edit')
  const line = await firstLineInEditor(page)
  expect(line).toBeGreaterThan(20)
  write('long.md', long.replace('# 처음', '# 바뀐 처음'))
  await expect.poll(() => page.locator('#preview h1').textContent()).toBe('바뀐 처음')
  near(await firstLineInEditor(page), line, 1)
  near(await scrollTop(page), 1500, 60)
  await page.keyboard.type('여기')
  await expect.poll(titles).toEqual(['long.md ●'])
  near(await firstLineInEditor(page), line, 1)
  await close()
})

test('끝을 보던 문서 뒤에 글이 붙어도 새 끝으로 튀지 않는다', async () => {
  const { page, tab, press, write, mode, close } = await start({ 'b.md': '나', 'long.md': long })
  await press('Control+e')
  await expect.poll(mode).toBe('edit')
  await press('Control+End')
  await expect.poll(() => firstLineInEditor(page)).toBeGreaterThan(400)
  await page.waitForTimeout(300)
  const line = await firstLineInEditor(page)

  write('long.md', `${long}\n${long}`)
  await expect.poll(() => page.locator('#preview h1').count()).toBe(2)
  near(await firstLineInEditor(page), line, 1)

  await press('Control+End')
  await expect.poll(() => firstLineInEditor(page)).toBeGreaterThan(800)
  await page.waitForTimeout(300)
  const last = await firstLineInEditor(page)
  await tab('b.md').click()
  write('long.md', `${long}\n${long}\n${long}`)
  await page.waitForTimeout(500)
  await tab('long.md').click()
  await expect.poll(() => page.locator('#preview h1').count()).toBe(3)
  near(await firstLineInEditor(page), last, 1)
  await close()
})

test('내 변경이 있으면 묻는다: 다시 불러오기', async () => {
  const { app, titles, source, preview, answer, edit, write, diskMark, expectAsked, close } = await start({ 'a.md': '가' })
  await edit('X')
  await answer({ ask: [RELOAD] })
  write('a.md', '밖')
  await expect.poll(source).toBe('밖')
  expect(await titles()).toEqual(['a.md'])
  expect(await preview()).toBe('밖\n')
  expect(await diskMark('a.md')).not.toBe('conflict')
  await expectAsked([changed('a.md')])
  expect((await dialogCalls(app))[0].options).toMatchObject({ buttons: [RELOAD, KEEP], cancelId: 1, defaultId: 1 })
  await close()
})

test('내 변경이 있으면 묻는다: 내 편집 유지 후 저장은 한 번 더 묻는다', async () => {
  const { app, titles, source, answer, edit, write, disk, press, expectAsked, close } = await start({ 'a.md': '가' })
  await edit('X')
  await answer({ ask: [KEEP, '덮어쓰기'] })
  write('a.md', '밖')
  await expectAsked([changed('a.md')])
  expect(await source()).toBe('가X')
  expect(await titles()).toEqual(['a.md ●'])
  expect(disk('a.md')).toBe('밖')
  await press('Control+s')
  await expect.poll(titles).toEqual(['a.md'])
  expect(disk('a.md')).toBe('가X')
  await expectAsked([changed('a.md'), OVERWRITE])
  expect((await dialogCalls(app))[1].options).toMatchObject({ buttons: ['덮어쓰기', '취소'], cancelId: 1, defaultId: 1 })
  // agreed once, saved once: the next save is an ordinary one
  await edit('Y')
  await press('Control+s')
  await expect.poll(titles).toEqual(['a.md'])
  expect(disk('a.md')).toBe('가XY')
  await expectAsked([changed('a.md'), OVERWRITE])
  await close()
})

test('덮어쓰기를 취소하면 파일은 디스크 내용 그대로', async () => {
  const { titles, source, answer, edit, write, disk, press, expectAsked, close } = await start({ 'a.md': '가' })
  await edit('X')
  await answer({ ask: [KEEP, '취소'] })
  write('a.md', '밖')
  await expectAsked([changed('a.md')])
  await press('Control+s')
  await expectAsked([changed('a.md'), OVERWRITE])
  expect(disk('a.md')).toBe('밖')
  expect(await titles()).toEqual(['a.md ●'])
  expect(await source()).toBe('가X')
  await close()
})

test('내 편집을 유지한 뒤에 또 바뀌면 다시 묻는다', async () => {
  const { titles, source, answer, edit, write, disk, press, expectAsked, close } = await start({ 'a.md': '가' })
  await edit('X')
  await answer({ ask: [KEEP, KEEP, '취소', RELOAD] })
  write('a.md', '밖1')
  await expectAsked([changed('a.md')])
  write('a.md', '밖2')
  await expectAsked([changed('a.md'), changed('a.md')])
  await press('Control+s')
  await expectAsked([changed('a.md'), changed('a.md'), OVERWRITE])
  expect(disk('a.md')).toBe('밖2')
  write('a.md', '밖3')
  await expect.poll(source).toBe('밖3')
  expect(await titles()).toEqual(['a.md'])
  await close()
})

test('보고 있지 않은 탭은 표시만 하고 그 탭으로 갔을 때 묻는다', async () => {
  const { tab, source, answer, edit, write, diskMark, expectAsked, close } = await start({ 'b.md': '나', 'a.md': '가' })
  await edit('X')
  await tab('b.md').click()
  await answer({ ask: [KEEP] })
  write('a.md', '밖')
  await expect.poll(() => diskMark('a.md')).toBe('conflict')
  expect(await tab('a.md').locator('.tab-title').evaluate((el) => getComputedStyle(el, '::before').content)).toContain('⚠')
  await expectAsked([])
  await tab('a.md').click()
  await expectAsked([changed('a.md')])
  expect(await source()).toBe('가X')
  expect(await diskMark('a.md')).not.toBe('conflict')
  await tab('b.md').click()
  await tab('a.md').click()
  await expectAsked([changed('a.md')])
  await close()
})

test('보고 있지 않은 탭도 내 변경이 없으면 조용히 갱신', async () => {
  const { page, tab, titles, preview, answer, write, expectAsked, close } = await start({ 'a.md': '가', 'b.md': '나' })
  await answer({})
  await page.evaluate(() => window.api.onFileEvent((e) => { window.__evt = e.text }))
  write('a.md', '밖')
  await expect.poll(() => page.evaluate(() => window.__evt)).toBe('밖')
  expect(await preview()).toBe('나\n')
  await tab('a.md').click()
  expect(await preview()).toBe('밖\n')
  expect(await titles()).toEqual(['a.md', 'b.md'])
  await expectAsked([])
  await close()
})

test('파일이 지워지면 알리고 내용은 남긴다', async () => {
  const { path, titles, status, preview, answer, disk, press, expectAsked, close } = await start({ 'a.md': '가\r\n' })
  await answer({})
  fs.unlinkSync(path('a.md'))
  await expect.poll(status).toBe(`파일이 없어졌습니다: ${path('a.md')}`)
  expect(await titles()).toEqual(['a.md ●'])
  expect(await preview()).toBe('가\n')
  await press('Control+s')
  await expect.poll(titles).toEqual(['a.md'])
  expect(disk('a.md')).toBe('가\r\n')
  await expectAsked([])
  await close()
})

test('지우고 다시 쓰는 저장은 변경으로 다룬다', async () => {
  const { page, path, titles, status, preview, answer, write, expectAsked, close } = await start({ 'a.md': '가' })
  await answer({})
  await page.evaluate(() => {
    window.__status = []
    new MutationObserver(() => window.__status.push(document.getElementById('statusbar').textContent))
      .observe(document.getElementById('statusbar'), { childList: true })
  })
  fs.unlinkSync(path('a.md'))
  write('a.md', '밖')
  await expect.poll(preview).toBe('밖\n')
  await expectAsked([])
  expect(await status()).toBe('')
  expect(await page.evaluate(() => window.__status)).toEqual([])
  expect(await titles()).toEqual(['a.md'])
  await close()
})

test('바뀐 파일을 곧바로 다시 열면 새 내용이 보이고, 내 변경이 있으면 묻는다', async () => {
  const { titles, path, source, preview, answer, edit, write, disk, press, expectAsked, close } = await start({ 'a.md': '가' })
  await answer({ open: [[path('a.md')]] })
  write('a.md', '밖1')
  await press('Control+o')
  await expect.poll(preview).toBe('밖1\n')
  await expectAsked(['open'])

  await edit('X')
  await answer({ open: [[path('a.md')]], ask: [KEEP] })
  write('a.md', '밖2')
  await press('Control+o')
  await expectAsked(['open', changed('a.md')])
  expect(await source()).toBe('밖1X')
  expect(await titles()).toEqual(['a.md ●'])
  expect(disk('a.md')).toBe('밖2')
  await close()
})

test('열기 대화상자가 떠 있는 동안 밖에서 바뀌면 닫힌 뒤에 묻는다', async () => {
  const { app, path, titles, tab, active, edit, write, diskMark, press, expectAsked, close } =
    await start({ 'b.md': '나', 'a.md': '가' })
  await edit('X')
  await app.evaluate(({ dialog }) => {
    globalThis.__dialogCalls = []
    dialog.showMessageBox = async (_win, options) => {
      globalThis.__dialogCalls.push({ kind: 'ask', options })
      return { response: options.cancelId }
    }
    dialog.showOpenDialog = () => new Promise((resolve) => {
      globalThis.__dialogCalls.push({ kind: 'open' })
      globalThis.__closeOpen = (filePaths) => resolve({ canceled: !filePaths.length, filePaths })
    })
  })
  const closeOpen = (...names) => app.evaluate((_, p) => globalThis.__closeOpen(p), names.map(path))
  const changeWhileOpen = async (content) => {
    await app.evaluate(() => { globalThis.__dialogCalls = [] })
    await press('Control+o')
    await expectAsked(['open'])
    write('a.md', content)
    await expect.poll(() => diskMark('a.md')).toBe('conflict')
    await expectAsked(['open'])
  }
  await changeWhileOpen('밖1')
  await closeOpen()
  await expectAsked(['open', changed('a.md')])
  // the edited file itself is chosen, or one that is gone
  await changeWhileOpen('밖2')
  await closeOpen('a.md')
  await expectAsked(['open', changed('a.md')])
  await changeWhileOpen('밖3')
  await closeOpen('none.md')
  await expectAsked(['open', changed('a.md')])
  // another tab comes to the front: asked on return
  await changeWhileOpen('밖4')
  await closeOpen('b.md')
  await expect.poll(active).toBe('b.md')
  await expectAsked(['open'])
  await tab('a.md').click()
  await expectAsked(['open', changed('a.md')])
  // a conflict tab in the background is brought to the front by the dialog
  await tab('b.md').click()
  await app.evaluate(() => { globalThis.__dialogCalls = [] })
  write('a.md', '밖5')
  await expect.poll(() => diskMark('a.md')).toBe('conflict')
  await press('Control+o')
  await expectAsked(['open'])
  await closeOpen('a.md')
  await expectAsked(['open', changed('a.md')])
  expect(await titles()).toEqual(['b.md', 'a.md ●'])
  await close()
})

test('저장이 거절된 뒤 파일이 원래대로 돌아오면 상태 표시줄로 알린다', async () => {
  const { titles, status, answer, edit, write, disk, press, expectAsked, close } = await start({ 'a.md': '가' })
  await edit('X')
  await answer({})
  write('a.md', '밖')
  await press('Control+s')
  write('a.md', '가')
  await expect.poll(status).toBe('파일이 방금 바뀌어 저장하지 않았습니다. 다시 저장해 주세요.')
  await expectAsked([])
  expect(await titles()).toEqual(['a.md ●'])
  await press('Control+s')
  await expect.poll(titles).toEqual(['a.md'])
  expect(disk('a.md')).toBe('가X')
  await close()
})

test('줄바꿈만 바뀐 파일을 곧바로 다시 열어도 묻는다', async () => {
  const { path, titles, source, answer, edit, write, press, expectAsked, close } = await start({ 'a.md': '가\n나' })
  await edit('X')
  await answer({ open: [[path('a.md')]], ask: [KEEP] })
  write('a.md', '가\r\n나')
  await press('Control+o')
  await expectAsked(['open', changed('a.md')])
  // a file without line breaks has no line ending that could have changed
  await press('Control+a')
  await edit('')
  await press('Control+a')
  await press('Delete')
  await edit('한 줄')
  await answer({ ask: ['덮어쓰기'], open: [[path('a.md')]] })
  await press('Control+s')
  await expect.poll(titles).toEqual(['a.md'])
  await edit('!')
  await press('Control+o')
  await expectAsked([OVERWRITE, 'open'])
  expect(await source()).toBe('한 줄!')
  await close()
})

test('조용한 갱신은 문서 밖에 있는 초점을 빼앗지 않는다', async () => {
  const { page, titles, preview, source, press, mode, write, close } = await start({ 'a.md': '[링크](b.md)' })
  await page.evaluate(() => document.body.append(Object.assign(document.createElement('input'), { id: 'probe' })))
  const probe = page.locator('#probe')
  await probe.focus()
  write('a.md', '밖1')
  await expect.poll(preview).toBe('밖1\n')
  await page.keyboard.type('ab')
  await press('Control+e')
  await expect.poll(mode).toBe('edit')
  await probe.focus()
  write('a.md', '밖2')
  await expect.poll(source).toBe('밖2')
  await page.keyboard.type('cd')
  expect((await probe.inputValue()).split('').sort().join('')).toBe('abcd')
  expect(await titles()).toEqual(['a.md'])
  await close()
})

test('디스크가 그대로면 고친 문서를 다시 열어도 묻지 않는다', async () => {
  const { path, titles, source, answer, edit, press, expectAsked, close } = await start({ 'a.md': '가' })
  await edit('X')
  await answer({ open: [[path('a.md')]] })
  await press('Control+o')
  await expectAsked(['open'])
  expect(await source()).toBe('가X')
  expect(await titles()).toEqual(['a.md ●'])
  await close()
})

test('창 닫기: 보고 있지 않은 충돌 탭도 묻지 않고 덮어쓰지 않으며 대화상자는 하나씩 뜬다', async () => {
  const { app, tab, active, asked, edit, write, disk, diskMark, expectAsked, closeWindow } =
    await start({ 'b.md': '나', 'a.md': '가' })
  await edit('X')
  await tab('b.md').click()
  write('a.md', '밖')
  await expect.poll(() => diskMark('a.md')).toBe('conflict')

  const release = await holdDialogs(app)
  await closeWindow()
  await expectAsked([unsaved('a.md')])
  expect(await active()).toBe('a.md')
  // the conflict question that was held back comes after a cancelled close
  await release('취소')
  await expectAsked([unsaved('a.md'), changed('a.md')])
  await release(KEEP)

  await tab('b.md').click()
  write('a.md', '밖2')
  await expect.poll(() => diskMark('a.md')).toBe('conflict')
  await holdDialogs(app)
  await closeWindow()
  await expectAsked([unsaved('a.md')])
  await release('저장')
  await expectAsked([unsaved('a.md'), changed('a.md')])
  await release(KEEP)
  await expectAsked([unsaved('a.md'), changed('a.md'), OVERWRITE])
  expect(disk('a.md')).toBe('밖2')
  const closed = app.waitForEvent('close')
  await release('덮어쓰기')
  await closed
  expect(disk('a.md')).toBe('가X')
})

test('창 닫기: 충돌 탭을 저장 안 함으로 답하면 더 묻지 않고 닫힌다', async () => {
  const { app, tab, edit, write, disk, diskMark, closeWindow } = await start({ 'b.md': '나', 'a.md': '가' })
  await edit('X')
  await tab('b.md').click()
  write('a.md', '밖')
  await expect.poll(() => diskMark('a.md')).toBe('conflict')
  // outlives the page: a dialog on the closing window would be reported here
  await holdDialogs(app)
  const lines = []
  app.process().stdout.on('data', (d) => lines.push(String(d)))
  await app.evaluate(({ dialog, app }) => {
    const { showMessageBox } = dialog
    dialog.showMessageBox = (...args) => {
      setTimeout(() => globalThis.__release('저장 안 함'), 50)
      return showMessageBox(...args)
    }
    app.on('will-quit', () => process.stdout.write(`dialogs: ${globalThis.__dialogCalls.length}\n`))
  })
  const closed = app.waitForEvent('close')
  await closeWindow()
  await closed
  expect(disk('a.md')).toBe('밖')
  expect(lines.join('')).toContain('dialogs: 1')
})

test('탭을 닫으며 저장할 때 다시 불러오기를 고르면 파일은 그대로 두고 닫는다', async () => {
  const { tab, titles, answer, edit, write, disk, diskMark, expectAsked, close } = await start({ 'b.md': '나', 'a.md': '가' })
  await edit('X')
  await tab('b.md').click()
  write('a.md', '밖')
  await expect.poll(() => diskMark('a.md')).toBe('conflict')
  await answer({ ask: ['저장', RELOAD] })
  await tab('a.md').locator('.tab-close').click()
  await expect.poll(titles).toEqual(['b.md'])
  await expectAsked([unsaved('a.md'), changed('a.md')])
  expect(disk('a.md')).toBe('밖')
  await close()
})

test('인코딩을 묻는 동안 밖에서 바뀌면 덮어쓰기 전에 묻는다', async () => {
  const { app, titles, source, edit, write, disk, diskMark, press, expectAsked, close } = await start({ 'euckr.md': EUCKR })
  const encoding = '이 파일은 UTF-8로 바꿔 저장됩니다.'
  await edit('X')
  const release = await holdDialogs(app)
  await press('Control+s')
  await expectAsked([encoding])
  write('euckr.md', '밖')
  await expect.poll(() => diskMark('euckr.md')).toBe('conflict')
  await expectAsked([encoding])
  await release('저장')
  await expectAsked([encoding, changed('euckr.md')])
  await release(KEEP)
  await expectAsked([encoding, changed('euckr.md'), OVERWRITE])
  // and once more while that question is open
  write('euckr.md', '밖2')
  await expect.poll(() => diskMark('euckr.md')).toBe('conflict')
  await release('덮어쓰기')
  await expectAsked([encoding, changed('euckr.md'), OVERWRITE, changed('euckr.md')])
  expect(disk('euckr.md')).toBe('밖2')
  await release(RELOAD)
  await expect.poll(source).toBe('밖2')
  expect(disk('euckr.md')).toBe('밖2')
  expect(await titles()).toEqual(['euckr.md'])
  await close()
})

test('자기 이름으로 다른 이름 저장을 해도 바뀐 파일을 묻지 않고 덮어쓰지는 않는다', async () => {
  const { path, titles, answer, edit, write, disk, press, expectAsked, close } = await start({ 'a.md': '가' })
  await edit('X')
  await answer({ ask: [KEEP, '취소'], save: [path('A.md')] })
  write('a.md', '밖')
  await expectAsked([changed('a.md')])
  await press('Control+Shift+s')
  await expectAsked([changed('a.md'), 'save', OVERWRITE])
  expect(disk('a.md')).toBe('밖')
  expect(await titles()).toEqual(['a.md ●'])
  await close()
})

test('알림이 화면에 닿기 전에 누른 저장도 밖의 내용을 덮어쓰지 않는다', async () => {
  const { app, page, titles, source, answer, edit, write, disk, press, pause, expectAsked, close } = await start({ 'a.md': '가' })
  await edit('X')
  await answer({ ask: [KEEP] })
  // the watcher has seen the change, but its message is still on the way
  await app.evaluate(({ BrowserWindow }) => {
    const { webContents } = BrowserWindow.getAllWindows()[0]
    const send = webContents.send.bind(webContents)
    globalThis.__held = []
    globalThis.__deliver = () => { webContents.send = send; for (const args of globalThis.__held) send(...args) }
    webContents.send = (...args) => { globalThis.__held.push(args) }
  })
  write('a.md', '밖')
  await expect.poll(() => app.evaluate(() => globalThis.__held.length)).toBe(1)
  await press('Control+s')
  await pause()
  expect(disk('a.md')).toBe('밖')
  await app.evaluate(() => globalThis.__deliver())
  await expectAsked([changed('a.md')])
  expect(await source()).toBe('가X')
  expect(await titles()).toEqual(['a.md ●'])
  // once the page knows, saving works again
  await answer({ ask: ['덮어쓰기'] })
  await page.keyboard.press('Control+s')
  await expect.poll(titles).toEqual(['a.md'])
  expect(disk('a.md')).toBe('가X')
  await close()
})

test('저장의 답이 늦는 동안 밖에서 바뀌어도 놓치지 않는다', async () => {
  const { app, page, titles, source, answer, edit, write, disk, press, pause, expectAsked, close } = await start({ 'a.md': '가' })
  await answer({ ask: [RELOAD] })
  const saves = await holdSaves(app)
  await edit('1')
  await press('Control+s')
  await saves.waiting()
  write('a.md', '밖1')
  await pause()
  await saves.release()
  await expect.poll(source).toBe('밖1')
  expect(await titles()).toEqual(['a.md'])
  await expectAsked([])

  await edit('2')
  await press('Control+s')
  await saves.waiting()
  await page.keyboard.type('3')
  write('a.md', '밖2')
  await pause()
  expect(await source()).toBe('밖123')
  await saves.release()
  await expectAsked([changed('a.md')])
  expect(await source()).toBe('밖2')
  expect(disk('a.md')).toBe('밖2')
  await close()
})

test('최소화된 창은 되살리지 않고, 다시 보일 때 묻는다', async () => {
  const { answer, edit, write, diskMark, inWindow, expectAsked, close } = await start({ 'a.md': '가' })
  await edit('X')
  await answer({ ask: [KEEP] })
  await inWindow('minimize')
  await expect.poll(() => inWindow('isMinimized')).toBe(true)
  write('a.md', '밖')
  await expect.poll(() => diskMark('a.md')).toBe('conflict')
  await expectAsked([])
  expect(await inWindow('isMinimized')).toBe(true)
  await inWindow('restore')
  await expectAsked([changed('a.md')])
  await close()
})

test('다른 이름으로 저장하는 동안 같은 파일을 열어도 탭은 하나다', async () => {
  const { app, page, path, titles, active, source, answer, edit, disk, press, openAgain, close } =
    await start({ 'a.md': '가', 'b.md': '나', 'c.md': '다' }, ['b.md', 'a.md'])
  await edit('X')
  await answer({ save: [path('c.md')] })
  const saves = await holdSaves(app)
  await press('Control+Shift+s')
  await saves.waiting()
  await openAgain('c.md')
  await expect.poll(titles).toEqual(['b.md', 'a.md ●', 'c.md'])
  await saves.release()
  await expect.poll(titles).toEqual(['b.md', 'c.md'])
  expect(await active()).toBe('c.md')
  expect(await source()).toBe('가X')
  expect(disk('c.md')).toBe('가X')
  // and it is still watched
  fs.writeFileSync(path('c.md'), '밖')
  await expect.poll(source).toBe('밖')
  await close()
})
