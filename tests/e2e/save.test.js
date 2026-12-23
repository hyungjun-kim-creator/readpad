import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { expect, test } from 'vitest'
import { dialogCalls, launch, patchDialogs } from './helpers.js'

const CLOSE_BUTTONS = ['저장', '저장 안 함', '취소']
const EUCKR = Buffer.from([0xC7, 0xD1, 0xB1, 0xDB])   // '한글'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

async function start(files, open = Object.keys(files)) {
  const s = await launch({ files, open })
  const { app, page } = s
  const tabs = page.locator('#tabstrip [role=tab]')
  const v = {
    ...s,
    titles: () => tabs.allTextContents(),
    tab: (name) => tabs.filter({ hasText: name }),
    mode: () => page.locator('#workspace').getAttribute('data-mode'),
    source: () => page.locator('.cm-line').evaluateAll((els) => els.map((el) => el.textContent).join('\n')),
    bytes: (name) => fs.readFileSync(s.path(name)),
    disk: (name) => fs.readFileSync(s.path(name), 'utf8'),
    // types at the end of the active tab
    edit: async (text) => {
      if (await v.mode() === 'view') await page.keyboard.press('Control+e')
      await expect.poll(v.mode).toBe('edit')
      await page.keyboard.press('Control+End')
      await page.keyboard.type(text)
    },
    answer: (queues) => patchDialogs(app, queues),
    asked: async () => (await dialogCalls(app)).map(({ kind, options }) => (kind === 'ask' ? options.message : kind)),
    waitForDialogs: (n) => expect.poll(async () => (await dialogCalls(app)).length).toBe(n),
    closeWindow: () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()),
    windows: () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length),
    // time for a wrong close or dialog to show itself
    pause: () => page.waitForTimeout(500),
  }
  await expect.poll(() => tabs.count()).toBe(open.length)
  return v
}

const question = (title) => `"${title}"의 변경 내용을 저장할까요?`

// The next dialogs stay open until release() is called with the text of a button.
async function holdDialogs(app) {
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
async function holdSaves(app) {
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

test('저장하면 줄바꿈이 보존되고 표시가 사라진다', async () => {
  const { page, titles, edit, answer, asked, bytes, close } = await start({ 'crlf.md': '# A\r\n본문\r\n' })
  await answer({})
  await edit('X')
  expect(await titles()).toEqual(['crlf.md ●'])
  await page.keyboard.press('Control+s')
  await expect.poll(titles).toEqual(['crlf.md'])
  expect(bytes('crlf.md')).toEqual(Buffer.from('# A\r\n본문\r\nX'))
  expect(await asked()).toEqual([])
  await close()
})

test('BOM 은 저장해도 남는다', async () => {
  const { page, titles, edit, bytes, close } = await start({ 'bom.md': '\uFEFFa\n' })
  await edit('X')
  await page.keyboard.press('Control+s')
  await expect.poll(titles).toEqual(['bom.md'])
  expect(bytes('bom.md')).toEqual(Buffer.from('\uFEFFa\nX'))
  await close()
})

test('고치지 않으면 저장 메뉴가 꺼져 있고 Ctrl+S 는 아무것도 쓰지 않는다', async () => {
  const { page, path, pause, answer, asked, titles, close } = await start({ 'a.md': 'a\r\nb\n' })
  await answer({})
  const before = new Date('2020-01-01')
  fs.utimesSync(path('a.md'), before, before)
  await page.keyboard.press('Control+s')
  await pause()
  expect(fs.statSync(path('a.md')).mtimeMs).toBe(before.getTime())
  expect(await asked()).toEqual([])
  expect(await titles()).toEqual(['a.md'])
  await close()
})

test('새 파일은 편집 모드로 열리고 처음 저장할 때 위치를 묻는다', async () => {
  const { app, page, path, titles, mode, answer, disk, close } = await start({})
  await page.locator('#empty-open').waitFor()
  await page.keyboard.press('Control+n')
  await expect.poll(titles).toEqual(['제목 없음'])
  expect(await mode()).toBe('edit')
  await page.keyboard.type('hi')
  await answer({ save: [path('new.md')] })
  await page.keyboard.press('Control+s')
  await expect.poll(titles).toEqual(['new.md'])
  expect(disk('new.md')).toBe('hi')
  const calls = await dialogCalls(app)
  expect(calls.map((c) => c.kind)).toEqual(['save'])
  expect(calls[0].options.defaultPath).toMatch(/제목 없음\.md$/)
  // from now on it is an ordinary file, with the line endings of a new one
  await page.keyboard.type('\n!')
  await page.keyboard.press('Control+s')
  await expect.poll(titles).toEqual(['new.md'])
  expect(disk('new.md')).toBe('hi\r\n!')
  expect(await dialogCalls(app)).toHaveLength(1)
  await close()
})

test('저장 위치 선택을 취소하면 그대로', async () => {
  const { page, dir, titles, source, answer, asked, waitForDialogs, close } = await start({})
  await page.locator('#empty-open').waitFor()
  await page.keyboard.press('Control+n')
  await expect.poll(titles).toEqual(['제목 없음'])
  await page.keyboard.type('hi')
  await answer({ save: [null] })
  await page.keyboard.press('Control+s')
  await waitForDialogs(1)
  expect(await asked()).toEqual(['save'])
  expect(await titles()).toEqual(['제목 없음 ●'])
  expect(await source()).toBe('hi')
  expect(fs.readdirSync(dir)).toEqual([])
  await close()
})

test('EUC-KR 파일은 알리고 동의하면 UTF-8로 저장', async () => {
  const { app, page, titles, edit, answer, bytes, close } = await start({ 'euckr.md': EUCKR })
  await edit('X')
  await answer({ ask: ['저장'] })
  await page.keyboard.press('Control+s')
  await expect.poll(titles).toEqual(['euckr.md'])
  expect(bytes('euckr.md')).toEqual(Buffer.from('한글X', 'utf8'))
  expect((await dialogCalls(app)).map((c) => c.options)).toMatchObject([
    { message: '이 파일은 UTF-8로 바꿔 저장됩니다.', buttons: ['저장', '취소'], cancelId: 1 },
  ])
  await page.keyboard.type('Y')
  await page.keyboard.press('Control+s')
  await expect.poll(titles).toEqual(['euckr.md'])
  expect(bytes('euckr.md')).toEqual(Buffer.from('한글XY', 'utf8'))
  expect(await dialogCalls(app)).toHaveLength(1)
  await close()
})

test('변환 알림에서 취소하면 파일은 그대로', async () => {
  const { page, titles, source, edit, answer, waitForDialogs, pause, bytes, close } = await start({ 'euckr.md': EUCKR })
  await edit('X')
  await answer({ ask: ['취소'] })
  await page.keyboard.press('Control+s')
  await waitForDialogs(1)
  await pause()
  expect(bytes('euckr.md')).toEqual(EUCKR)
  expect(await titles()).toEqual(['euckr.md ●'])
  expect(await source()).toBe('한글X')
  await close()
})

test('줄바꿈이 섞인 파일은 통일을 알린다', async () => {
  const { app, page, tab, titles, edit, answer, asked, disk, close } =
    await start({ 'crlf.md': 'a\r\nb\r\nc\nd', 'lf.md': 'a\nb\nc\r\nd' })
  await edit('X')
  await answer({ ask: ['저장', '저장'] })
  await page.keyboard.press('Control+s')
  await expect.poll(titles).toEqual(['crlf.md', 'lf.md'])
  expect(disk('lf.md')).toBe('a\nb\nc\ndX')
  await tab('crlf.md').click()
  await edit('X')
  await page.keyboard.press('Control+s')
  await expect.poll(titles).toEqual(['crlf.md', 'lf.md'])
  expect(disk('crlf.md')).toBe('a\r\nb\r\nc\r\ndX')
  expect(await asked()).toEqual(['줄바꿈이 LF로 통일됩니다.', '줄바꿈이 CRLF로 통일됩니다.'])
  expect((await dialogCalls(app))[1].options).toMatchObject({ buttons: ['저장', '취소'], cancelId: 1 })
  await close()
})

test('읽기 전용 파일 저장 실패는 알리고 내용을 지킨다', async () => {
  const { app, page, path, titles, source, edit, answer, waitForDialogs, disk, close } = await start({ 'a.md': '가' })
  await edit('X')
  await answer({ ask: ['확인'] })
  fs.chmodSync(path('a.md'), 0o444)
  await page.keyboard.press('Control+s')
  await waitForDialogs(1)
  fs.chmodSync(path('a.md'), 0o666)
  expect((await dialogCalls(app))[0].options).toMatchObject({
    message: '저장하지 못했습니다.', detail: '파일이 읽기 전용이거나 접근 권한이 없습니다.', buttons: ['확인'], cancelId: 0,
  })
  expect(await titles()).toEqual(['a.md ●'])
  expect(await source()).toBe('가X')
  expect(disk('a.md')).toBe('가')
  await close()
})

test('저장 직전에 밖에서 바뀐 파일은 덮어쓰지 않는다', async () => {
  const { page, path, titles, source, edit, answer, asked, waitForDialogs, disk, close } = await start({ 'a.md': '가' })
  await edit('X')
  await answer({ ask: ['확인'] })
  fs.writeFileSync(path('a.md'), '밖')
  await page.keyboard.press('Control+s')
  await waitForDialogs(1)
  expect(await asked()).toEqual(['저장하지 못했습니다.'])
  expect(await titles()).toEqual(['a.md ●'])
  expect(await source()).toBe('가X')
  expect(disk('a.md')).toBe('밖')
  await close()
})

test('변경이 있는 탭 닫기: 취소 / 저장 안 함 / 저장', async () => {
  const { app, page, tab, titles, source, edit, answer, waitForDialogs, disk, close } = await start({ 'a.md': '가', 'b.md': '나' })
  await edit('X')
  await answer({ ask: ['취소', '저장 안 함', '저장'] })
  await page.keyboard.press('Control+w')
  await waitForDialogs(1)
  expect(await titles()).toEqual(['a.md', 'b.md ●'])
  expect(await source()).toBe('나X')

  await tab('b.md').locator('.tab-close').click()
  await expect.poll(titles).toEqual(['a.md'])
  expect(disk('b.md')).toBe('나')

  await edit('Y')
  await tab('a.md').locator('.tab-close').click()
  await expect.poll(titles).toEqual([])
  expect(disk('a.md')).toBe('가Y')

  const options = (await dialogCalls(app)).map((c) => c.options)
  expect(options.map((o) => o.message)).toEqual([question('b.md'), question('b.md'), question('a.md')])
  for (const o of options) expect(o).toMatchObject({ buttons: CLOSE_BUTTONS, cancelId: 2 })
  await close()
})

test('탭을 닫으며 저장하다 그만두거나 실패하면 탭이 남는다', async () => {
  const { page, path, titles, answer, asked, waitForDialogs, edit, disk, close } = await start({ 'a.md': '가' })
  await edit('X')
  fs.chmodSync(path('a.md'), 0o444)
  await answer({ ask: ['저장', '확인'] })
  await page.keyboard.press('Control+w')
  await waitForDialogs(2)
  fs.chmodSync(path('a.md'), 0o666)
  expect(await asked()).toEqual([question('a.md'), '저장하지 못했습니다.'])
  expect(await titles()).toEqual(['a.md ●'])
  expect(disk('a.md')).toBe('가')

  await page.keyboard.press('Control+n')
  await expect.poll(titles).toEqual(['a.md ●', '제목 없음'])
  await page.keyboard.type('hi')
  await answer({ ask: ['저장'], save: [null] })
  await page.keyboard.press('Control+w')
  await waitForDialogs(2)
  expect(await asked()).toEqual([question('제목 없음'), 'save'])
  expect(await titles()).toEqual(['a.md ●', '제목 없음 ●'])
  await close()
})

test('다른 이름으로 저장이 이미 열린 파일을 가리키면 막는다', async () => {
  const { app, page, path, titles, edit, answer, waitForDialogs, pause, disk, close } = await start({ 'a.md': '가', 'b.md': '나' })
  await edit('X')
  await answer({ save: [path('A.MD')], ask: ['확인'] })
  await page.keyboard.press('Control+Shift+s')
  await waitForDialogs(2)
  await pause()
  const calls = await dialogCalls(app)
  expect(calls[0]).toMatchObject({ kind: 'save', options: { defaultPath: path('b.md') } })
  expect(calls[1].options).toMatchObject({ message: '이미 열려 있는 파일입니다. 다른 이름을 골라 주세요.', buttons: ['확인'], cancelId: 0 })
  expect(disk('a.md')).toBe('가')
  expect(disk('b.md')).toBe('나')
  expect(await titles()).toEqual(['a.md', 'b.md ●'])
  await close()
})

test('다른 이름으로 저장하면 탭이 새 파일로 옮겨 가고 옛 파일은 그대로', async () => {
  const { page, path, titles, edit, answer, disk, pause, close } =
    await start({ 'a.md': '![](p.png)\n', 'sub/p.png': PNG }, ['a.md'])
  await page.evaluate(() => {
    window.__events = []
    window.api.onFileEvent((e) => window.__events.push(e.path))
  })
  const imageWidth = () => page.locator('#preview img').evaluate((el) => el.naturalWidth)
  expect(await imageWidth()).toBe(0)
  await edit('X')
  await answer({ save: [path('sub\\c.md')] })
  await page.keyboard.press('Control+Shift+s')
  await expect.poll(titles).toEqual(['c.md'])
  expect(disk('sub/c.md')).toBe('![](p.png)\nX')
  expect(disk('a.md')).toBe('![](p.png)\n')
  await expect.poll(imageWidth).toBe(1)   // pictures are looked up beside the new file

  // only the new file is watched
  fs.writeFileSync(path('a.md'), 'out')
  fs.writeFileSync(path('sub/c.md'), 'out')
  await expect.poll(() => page.evaluate(() => window.__events)).toEqual([path('sub\\c.md')])
  await pause()
  expect(await page.evaluate(() => window.__events)).toEqual([path('sub\\c.md')])
  await close()
})

test('대소문자만 다른 자기 이름으로 저장해도 계속 감시한다', async () => {
  const { page, path, titles, edit, answer, disk, close } = await start({ 'a.md': '가' })
  await page.evaluate(() => window.api.onFileEvent((e) => { window.__evt = e.text }))
  await edit('X')
  await answer({ save: [path('A.md')] })
  await page.keyboard.press('Control+Shift+s')
  await expect.poll(titles).toEqual(['A.md'])
  expect(disk('a.md')).toBe('가X')
  await page.evaluate(() => window.api.getSettings())   // a wrong closeDoc has been handled once this answers
  fs.writeFileSync(path('a.md'), 'out')
  await expect.poll(() => page.evaluate(() => window.__evt)).toBe('out')
  await close()
})

test('다른 이름으로 저장도 변환을 알린다', async () => {
  const lossy = Buffer.from([0xEF, 0xBB, 0xBF, 0x61, 0xFF, 0x0D, 0x0A, 0x62, 0x0A])
  const { page, path, titles, answer, asked, waitForDialogs, bytes, disk, pause, close } =
    await start({ 'utf16.md': Buffer.from('\uFEFF글', 'utf16le'), 'lossy.md': lossy })
  await answer({ ask: ['저장', '취소'] })
  await page.keyboard.press('Control+Shift+s')
  await waitForDialogs(2)
  await pause()
  expect(await asked()).toEqual(['이 파일은 UTF-8로 바꿔 저장됩니다.', '줄바꿈이 CRLF로 통일됩니다.'])
  expect(bytes('lossy.md')).toEqual(lossy)

  await page.keyboard.press('Control+Tab')
  await answer({ ask: ['저장'], save: [path('new.md')] })
  await page.keyboard.press('Control+Shift+s')
  await expect.poll(titles).toEqual(['new.md', 'lossy.md'])
  expect(await asked()).toEqual(['이 파일은 UTF-8로 바꿔 저장됩니다.', 'save'])
  expect(disk('new.md')).toBe('글')
  await close()
})

test('창 닫기: 변경 탭마다 묻고 취소하면 닫지 않는다', async () => {
  const { app, tab, titles, source, edit, answer, asked, waitForDialogs, windows, pause, disk, closeWindow } =
    await start({ 'a.md': '가', 'b.md': '나' })
  await edit('X')
  await tab('a.md').click()
  await edit('Y')
  await answer({ ask: ['저장 안 함', '취소'] })
  await closeWindow()
  await waitForDialogs(2)
  await pause()
  expect(await windows()).toBe(1)
  expect(await titles()).toEqual(['a.md ●', 'b.md ●'])
  expect(await source()).toBe('나X')   // the tab that was asked about last is shown
  expect([disk('a.md'), disk('b.md')]).toEqual(['가', '나'])

  // The title bar button and Alt+F4 end in this Windows message. It asks about everything again.
  await answer({ ask: ['취소'] })
  const pid = await app.evaluate(() => process.pid)   // app.process() is a cmd.exe around it
  spawnSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).CloseMainWindow()`])
  await waitForDialogs(1)
  await pause()
  expect(await asked()).toEqual([question('a.md')])
  expect(await windows()).toBe(1)
  expect(await titles()).toEqual(['a.md ●', 'b.md ●'])

  const closed = app.waitForEvent('close')
  await answer({ ask: ['저장 안 함', '저장 안 함'] })
  await closeWindow()
  await closed
  expect([disk('a.md'), disk('b.md')]).toEqual(['가', '나'])
})

test('창 닫기: 모두 답하면 닫힌다', async () => {
  const { app, tab, edit, answer, disk, closeWindow } = await start({ 'a.md': '가', 'b.md': '나' })
  await edit('X')
  await tab('a.md').click()
  await edit('Y')
  await answer({ ask: ['저장', '저장 안 함'] })
  const closed = app.waitForEvent('close')
  await closeWindow()
  await closed
  expect([disk('a.md'), disk('b.md')]).toEqual(['가Y', '나'])
})

test('창 닫기: 저장에 실패하면 닫지 않는다', async () => {
  const { path, titles, edit, answer, asked, waitForDialogs, windows, pause, disk, closeWindow, close } = await start({ 'a.md': '가' })
  await edit('X')
  fs.chmodSync(path('a.md'), 0o444)
  await answer({ ask: ['저장', '확인'] })
  await closeWindow()
  await waitForDialogs(2)
  await pause()
  fs.chmodSync(path('a.md'), 0o666)
  expect(await asked()).toEqual([question('a.md'), '저장하지 못했습니다.'])
  expect(await windows()).toBe(1)
  expect(await titles()).toEqual(['a.md ●'])
  expect(disk('a.md')).toBe('가')
  await close()
})

test('변경이 없으면 묻지 않고 닫힌다', async () => {
  const { app, page, titles, answer, disk, closeWindow } = await start({ 'a.md': '가', 'b.md': '나' })
  await page.keyboard.press('Control+n')
  await expect.poll(titles).toEqual(['a.md', 'b.md', '제목 없음'])
  await answer({ ask: ['취소'] })   // a question would keep the window open
  const closed = app.waitForEvent('close')
  await closeWindow()
  await closed
  expect([disk('a.md'), disk('b.md')]).toEqual(['가', '나'])
})

test('묻는 동안 온 닫기 요청은 무시하고, 최소화된 창은 되살려 묻는다', async () => {
  const { app, page, titles, edit, asked, waitForDialogs, windows, pause, closeWindow, close } = await start({ 'a.md': '가' })
  await edit('X')
  const release = await holdDialogs(app)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize())
  await closeWindow()
  await waitForDialogs(1)
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(false)
  await closeWindow()
  await page.keyboard.press('Control+w')
  await page.keyboard.press('Control+s')
  await pause()
  expect(await asked()).toEqual([question('a.md')])
  await release('취소')
  await pause()
  expect(await asked()).toHaveLength(1)
  expect(await windows()).toBe(1)
  expect(await titles()).toEqual(['a.md ●'])

  await page.keyboard.press('Control+w')
  await waitForDialogs(2)
  await release('저장 안 함')
  await expect.poll(titles).toEqual([])
  await close()
})

test('저장하는 동안 친 글자는 저장 안 됨으로 남고 닫히지 않는다', async () => {
  const { app, page, titles, edit, answer, asked, windows, pause, disk, closeWindow, close } = await start({ 'a.md': '가' })
  const saves = await holdSaves(app)
  await edit('1')
  await page.keyboard.press('Control+s')
  await saves.waiting()
  await page.keyboard.type('2')
  await saves.release()
  await pause()
  expect(disk('a.md')).toBe('가1')
  expect(await titles()).toEqual(['a.md ●'])

  await answer({ ask: ['저장', '저장'] })
  await page.keyboard.press('Control+w')
  await saves.waiting()
  await page.keyboard.type('3')
  await saves.release()
  await pause()
  expect(disk('a.md')).toBe('가12')
  expect(await titles()).toEqual(['a.md ●'])

  await closeWindow()
  await saves.waiting()
  await page.keyboard.type('4')
  await saves.release()
  await pause()
  expect(disk('a.md')).toBe('가123')
  expect(await windows()).toBe(1)
  expect(await titles()).toEqual(['a.md ●'])
  expect(await asked()).toEqual([question('a.md'), question('a.md')])
  await close()
})

test('Windows 종료는 저장하지 않은 내용이 있을 때만 붙잡고 묻는다', async () => {
  const { app, page, titles, edit, answer, asked, waitForDialogs, windows, pause, disk } = await start({ 'a.md': '가' })
  const endSession = async () => {
    await page.evaluate(() => window.api.getSettings())   // what the page reported before has arrived once this answers
    return app.evaluate(({ BrowserWindow }) => {
      const event = { reasons: ['shutdown'], held: false, preventDefault() { this.held = true } }
      BrowserWindow.getAllWindows()[0].emit('query-session-end', event)
      return event.held
    })
  }
  await answer({ ask: ['취소'] })
  expect(await endSession()).toBe(false)
  await edit('X')
  await page.evaluate(() => { for (const bad of [{}, 'x', 0, undefined]) window.api.setDirty(bad) })
  expect(await endSession()).toBe(true)
  await waitForDialogs(1)
  await pause()
  expect(await asked()).toEqual([question('a.md')])
  expect(await windows()).toBe(1)
  expect(await titles()).toEqual(['a.md ●'])

  await page.keyboard.press('Control+s')
  await expect.poll(titles).toEqual(['a.md'])
  expect(await endSession()).toBe(false)

  await page.keyboard.type('Y')
  await answer({ ask: ['저장'] })
  const closed = app.waitForEvent('close')
  expect(await endSession()).toBe(true)
  await closed
  expect(disk('a.md')).toBe('가XY')
})
