import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import electronPath from 'electron'
import { beforeEach, expect, test } from 'vitest'
import { dialogCalls, launch, patchDialogs } from './helpers.js'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const INFO = { encoding: 'utf8', bom: false, eol: '\n', mixedEol: false }

let s, app, page, P
beforeEach(async () => {
  s = await launch({ files: { 'a.md': '# 안녕\r\n', 'b.md': '# 비\n' }, open: ['a.md'] })
  ;({ app, page } = s)
  P = s.path('a.md')
  return s.close
})

const watchEvents = () => page.evaluate(() => {
  window.__events = []
  window.api.onFileEvent((e) => { window.__evt = e; window.__events.push(e) })
})
const closeFromOutside = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())

test('인자로 받은 파일은 허용되고 읽힌다', async () => {
  const d = await page.evaluate((p) => window.api.openPath(p), P)
  expect(d).toMatchObject({ path: P, text: '# 안녕\n', info: { encoding: 'utf8', eol: '\r\n' } })
})

test('허용되지 않은 경로는 거부', async () => {
  expect(await page.evaluate(() => window.api.openPath('C:\\Windows\\win.ini'))).toMatchObject({ error: 'not-allowed' })
  expect(await page.evaluate(() => window.api.save('C:\\Windows\\x.md', 'x', { encoding: 'utf8', bom: false, eol: '\n', mixedEol: false }))).toMatchObject({ ok: false })
})

test('저장은 줄바꿈을 되돌리고 자기 저장은 알리지 않는다', async () => {
  await page.evaluate(() => window.api.onFileEvent((e) => { window.__evt = e }))
  const r = await page.evaluate(async (p) => { const d = await window.api.openPath(p); return window.api.save(p, '# 변경\n', d.info) }, P)
  expect(r.ok).toBe(true)
  expect(fs.readFileSync(P, 'utf8')).toBe('# 변경\r\n')
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => window.__evt)).toBeUndefined()
})

test('외부 변경과 삭제를 알린다', async () => {
  await page.evaluate(() => window.api.onFileEvent((e) => { window.__evt = e }))
  fs.writeFileSync(P, '# 밖에서\n')
  await page.waitForFunction(() => window.__evt?.type === 'changed' && window.__evt.text === '# 밖에서\n')
  fs.unlinkSync(P)
  await page.waitForFunction(() => window.__evt?.type === 'deleted')
})

test('문서의 폴더 이름이 바뀌면 창이 다시 앞으로 올 때 알린다', async () => {
  fs.mkdirSync(s.path('sub'))
  fs.writeFileSync(s.path('sub/c.md'), 'c')
  await watchEvents()
  const { path: c } = await page.evaluate((p) => window.api.openLinked(p, 'sub/c.md'), P)
  fs.renameSync(s.path('sub'), s.path('moved'))
  // emitted by hand: real focus depends on what the user is doing
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].emit('focus') })
  await page.waitForFunction(() => window.__evt)
  expect(await page.evaluate(() => window.__events)).toEqual([{ path: c, type: 'deleted' }])
})

test('closeDoc 뒤에는 변경을 알리지 않는다', async () => {
  await watchEvents()
  await page.evaluate((p) => window.api.closeDoc(p), P)
  await page.evaluate(() => window.api.getSettings())   // closeDoc has been handled once this answers
  fs.writeFileSync(P, '# 밖에서\n')
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => window.__events)).toEqual([])
})

test('아직 알리지 않은 외부 변경은 저장이 덮어쓰지 않는다', async () => {
  await watchEvents()
  const save = () => page.evaluate(([p, info]) => window.api.save(p, '# 내 것\n', info), [P, INFO])
  fs.writeFileSync(P, '# 밖에서\n')
  expect(await save()).toEqual({ ok: false, changed: true, message: '다른 프로그램이 파일을 바꾸었습니다.' })
  expect(fs.readFileSync(P, 'utf8')).toBe('# 밖에서\n')
  await page.waitForFunction(() => window.__evt?.type === 'changed' && window.__evt.text === '# 밖에서\n')
  expect(await save()).toEqual({ ok: true, info: INFO })
  expect(fs.readFileSync(P, 'utf8')).toBe('# 내 것\n')
})

test('저장 실패는 이유를 한국어로 돌려준다', async () => {
  fs.chmodSync(P, 0o444)
  const r = await page.evaluate(([p, info]) => window.api.save(p, 'x', info), [P, INFO])
  fs.chmodSync(P, 0o666)
  expect(r).toEqual({ ok: false, message: '파일이 읽기 전용이거나 접근 권한이 없습니다.' })
  expect(fs.readFileSync(P, 'utf8')).toBe('# 안녕\r\n')
})

test('연결된 문서 열기', async () => {
  const open = (rel) => page.evaluate(([p, r]) => window.api.openLinked(p, r), [P, rel])
  expect(await open('b.md')).toMatchObject({ text: '# 비\n' })
  expect(await open('none.md')).toMatchObject({ error: 'not-found' })
  expect(await open('x.txt')).toMatchObject({ error: 'not-allowed' })
  expect(await page.evaluate(() => window.api.openLinked('C:\\Windows\\x.md', 'b.md'))).toMatchObject({ error: 'not-allowed' })
})

test('한국어 확장 완성형(CP949) 글자를 읽는다', async () => {
  fs.writeFileSync(s.path('cp949.md'), Buffer.from([0x8C, 0x63, 0x94, 0xEE]))
  const d = await page.evaluate((p) => window.api.openLinked(p, 'cp949.md'), P)
  expect([...d.text].map((c) => c.codePointAt(0))).toEqual([0xB620, 0xBDC1])
  expect(d.info.encoding).toBe('euc-kr')
})

test('열기 대화상자: 여러 개, 취소', async () => {
  await patchDialogs(app, { open: [[s.path('b.md'), s.path('none.md')], null] })
  const open = () => page.evaluate(() => window.api.openDialog())
  expect(await open()).toMatchObject([{ text: '# 비\n' }, { error: 'not-found' }])
  expect(await open()).toEqual([])
  expect((await page.evaluate(() => window.api.getSettings())).recent).toEqual([s.path('b.md'), P])
})

test('다른 이름으로 저장: 고른 경로는 허용되고 감시된다', async () => {
  const target = s.path('새 문서.md')
  await patchDialogs(app, { save: [target, null] })
  await watchEvents()
  expect(await page.evaluate(() => window.api.saveAsDialog('제목 없음.md'))).toBe(target)
  expect(await page.evaluate(() => window.api.saveAsDialog('제목 없음.md'))).toBe(null)
  expect((await dialogCalls(app))[0].options.defaultPath).toBe('제목 없음.md')
  expect(await page.evaluate(([p, info]) => window.api.save(p, 'hi\n', info), [target, INFO])).toMatchObject({ ok: true })
  expect(fs.readFileSync(target, 'utf8')).toBe('hi\n')
  fs.writeFileSync(target, 'out\n')
  await page.waitForFunction((p) => window.__evt?.path === p && window.__evt.text === 'out\n', target)
})

test('ask 는 누른 버튼의 순번을 돌려준다', async () => {
  await patchDialogs(app, { ask: ['취소'] })
  const o = { message: '저장할까요?', detail: '자세히', buttons: ['저장', '취소'], cancelId: 1 }
  expect(await page.evaluate((o) => window.api.ask(o), o)).toBe(1)
  expect((await dialogCalls(app))[0].options).toMatchObject({ ...o, defaultId: 0 })
})

test('ask 는 기본 버튼을 넘기고, 없는 버튼이면 묻지 않고 거절한다', async () => {
  await patchDialogs(app, { ask: Array(5).fill('취소') })
  const ask = (defaultId) => page.evaluate((o) => window.api.ask(o).catch(() => 'rejected'),
    { message: '덮어쓸까요?', buttons: ['덮어쓰기', '취소'], cancelId: 1, defaultId })
  expect(await ask(1)).toBe(1)
  for (const bad of [2, -1, null, {}]) expect(await ask(bad)).toBe('rejected')
  expect((await dialogCalls(app)).map((c) => c.options.defaultId)).toEqual([1])
})

test('없어진 최근 파일은 목록에서 빠진다', async () => {
  const recent = () => JSON.parse(fs.readFileSync(path.join(s.userData, 'settings.json'), 'utf8')).recent
  await page.locator('#tabstrip .tab').waitFor()   // opened, so the settings are written
  expect(recent()).toEqual([P])
  fs.unlinkSync(P)
  expect(await page.evaluate((p) => window.api.openPath(p), P)).toMatchObject({ error: 'not-found', path: P })
  expect(recent()).toEqual([])
})

test('잘못된 인자는 main을 멈추지 않는다', async () => {
  // an uncaught error in main would open a dialog box, so count those instead of blocking on one
  await app.evaluate(({ dialog }) => { globalThis.__crashes = 0; process.on('uncaughtException', () => globalThis.__crashes++); dialog.showErrorBox = () => {} })
  const results = await page.evaluate(async (p) => {
    const { api } = window
    for (const bad of [undefined, null, true, {}, [], '\0', NaN, 'x']) {
      for (const f of ['closeDoc', 'patchSettings', 'openExternal', 'setZoom', 'edit']) api[f](bad)
    }
    api.patchSettings({ tocVisible: 'yes', zoom: 'big', recent: ['C:\\Windows\\win.ini'], window: null })
    const tries = [
      ...[undefined, 7, {}, '\0'].map((v) => api.openPath(v)),
      api.openPath('C:\\Windows\\win.ini'),
      api.openLinked(7, 'b.md'), api.openLinked(p, 7), api.openLinked(p, '\0.md'),
      api.save(7, 'x', {}), api.save(p, 7, { encoding: 'utf8', bom: false, eol: '\n' }),
      api.save(p, 'x', null), api.save(p, 'x', { encoding: 'utf8', bom: false, eol: 'zz' }),
      ...[undefined, {}, { message: 'm', buttons: [], cancelId: 0 }, { message: 'm', buttons: ['a'], cancelId: 5 }].map((v) => api.ask(v)),
      api.saveAsDialog(7),
    ]
    return (await Promise.allSettled(tries)).map((r) => r.value?.error ?? r.value?.ok ?? r.status)
  }, P)
  expect(results).toEqual([
    ...Array(4).fill('not-allowed'),
    'not-allowed',
    'not-allowed', 'not-allowed', 'read-failed',
    false, false, false, false,
    ...Array(4).fill('rejected'),
    'rejected',
  ])
  expect(fs.readFileSync(P, 'utf8')).toBe('# 안녕\r\n')
  expect(await page.evaluate(() => window.api.getSettings())).toMatchObject({ tocVisible: true, zoom: 1, recent: [P] })
  expect(await app.evaluate(() => globalThis.__crashes)).toBe(0)
})

test('이동과 새 창은 막힌다', async () => {
  const url = page.url()
  await page.evaluate(() => { window.open('https://example.com'); location.href = 'https://example.com' })
  await page.waitForTimeout(500)
  expect(page.url()).toBe(url)
  expect(app.windows().length).toBe(1)
})

test('로컬 파일로도 이동하지 않는다', async () => {
  const url = page.url()
  await page.evaluate((href) => { location.href = href }, pathToFileURL(s.path('b.md')).href)
  await page.waitForTimeout(500)
  expect(page.url()).toBe(url)
  expect(app.windows().length).toBe(1)
})

test('권한 요청은 거부된다', async () => {
  expect(await page.evaluate(() => Notification.requestPermission())).toBe('denied')
  expect(await page.evaluate(() => navigator.permissions.query({ name: 'geolocation' }).then((r) => r.state))).toBe('denied')
})

test('네트워크 공유의 이미지는 요청하지 않는다', async () => {
  await app.evaluate(({ session }) => {
    globalThis.__failed = {}
    session.defaultSession.webRequest.onErrorOccurred((d) => { globalThis.__failed[d.url] = d.error })
  })
  const srcs = ['file://srv/share/1.png', 'file:////srv/share/2.png', 'file:///\\\\srv\\share\\3.png', '//srv/share/4.png', 'file:///C:/none/5.png']
  await page.evaluate((srcs) => {
    for (const src of srcs) document.body.append(Object.assign(new Image(), { src }))
  }, srcs)
  await expect.poll(() => app.evaluate(() => Object.keys(globalThis.__failed).length)).toBe(5)
  const failed = Object.entries(await app.evaluate(() => globalThis.__failed))
  for (const n of [1, 2, 3, 4]) expect(failed.find(([url]) => url.endsWith(`${n}.png`))[1]).toBe('net::ERR_BLOCKED_BY_CLIENT')
  // a missing file on a drive gets as far as the disk
  expect(failed.find(([url]) => url.endsWith('5.png'))[1]).toBe('net::ERR_FILE_NOT_FOUND')
})

test('외부 링크는 http(s)만 넘긴다', async () => {
  await app.evaluate(({ shell }) => { globalThis.__ext = []; shell.openExternal = async (u) => { globalThis.__ext.push(u) } })
  await page.evaluate(() => { window.api.openExternal('https://a.com/'); window.api.openExternal('file:///C:/x'); window.api.openExternal('javascript:1') })
  await expect.poll(() => app.evaluate(() => globalThis.__ext)).toEqual(['https://a.com/'])
})

test('두 번째 실행은 첫 창으로 파일을 넘긴다', async () => {
  await page.evaluate(() => window.api.onOpenDoc((d) => { window.__opened = d }))
  const env = { ...process.env, READPAD_USER_DATA: s.userData }
  delete env.ELECTRON_RUN_AS_NODE
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize())
  spawnSync(electronPath, ['.', s.path('b.md')], { cwd: projectRoot, env })
  await page.waitForFunction(() => window.__opened?.path?.endsWith('b.md'))
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.isMinimized()))).toEqual([false])
})

test('창 닫기는 renderer를 거쳐 끝난다', async () => {
  const closed = app.waitForEvent('close')
  await closeFromOutside()
  await closed
})
// 변경이 있을 때 닫기가 막히는지는 Task 12의 테스트가 확인한다.

test('화면 프로세스가 죽어도 창을 닫을 수 있다', async () => {
  await app.evaluate(({ BrowserWindow }) => {
    const { webContents } = BrowserWindow.getAllWindows()[0]
    const gone = new Promise((resolve) => webContents.once('render-process-gone', resolve))
    webContents.forcefullyCrashRenderer()
    return gone.then(() => {})
  })
  const closed = app.waitForEvent('close')
  await closeFromOutside()
  await closed
})

test('설정과 창 크기, 위치를 기억한다', async () => {
  await page.evaluate(() => window.api.patchSettings({ tocVisible: false }))
  const bounds = await app.evaluate(({ BrowserWindow, screen }) => {
    const { x, y } = screen.getPrimaryDisplay().workArea
    BrowserWindow.getAllWindows()[0].setBounds({ x: x + 70, y: y + 50, width: 900, height: 700 })
    return { x: x + 70, y: y + 50, width: 900, height: 700 }
  })
  const closed = app.waitForEvent('close')
  await page.evaluate(() => window.api.closeWindow())
  await closed
  const s2 = await launch({ userData: s.userData })
  expect(await s2.page.evaluate(() => window.api.getSettings())).toMatchObject({ tocVisible: false, window: bounds })
  expect(await s2.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())).toEqual(bounds)
  await s2.close()
})

test('확대 비율은 0.5~3으로 자르고 다시 켜도 유지된다', async () => {
  const zoom = (a) => a.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor())
  await page.evaluate(() => window.api.setZoom(99))
  await expect.poll(() => zoom(app)).toBeCloseTo(3)
  await page.evaluate(() => window.api.setZoom(0.1))
  await expect.poll(() => zoom(app)).toBeCloseTo(0.5)
  await s.close()
  const s2 = await launch({ userData: s.userData })
  await expect.poll(() => zoom(s2.app)).toBeCloseTo(0.5)
  await s2.close()
})

test('화면 밖이거나 터무니없는 창 설정은 바로잡는다', async () => {
  const file = path.join(s.userData, 'settings.json')
  const boundsWith = async (window) => {
    await s.close()
    fs.writeFileSync(file, JSON.stringify({ zoom: 1e9, window }))
    s = await launch({ userData: s.userData })
    return s.app.evaluate(({ BrowserWindow, screen }) => {
      const b = BrowserWindow.getAllWindows()[0].getBounds()
      const { workArea: a } = screen.getDisplayMatching(b)
      return { ...b, inside: b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height }
    })
  }
  expect(await boundsWith({ x: 90000, y: 90000, width: 700, height: 500, maximized: false })).toMatchObject({ width: 1100, inside: true })
  expect(await boundsWith({ x: 0, y: 0, width: 1e300, height: 0.5, maximized: false })).toMatchObject({ inside: true })
  expect((await s.page.evaluate(() => window.api.getSettings())).zoom).toBe(3)
  await boundsWith({ x: 0, y: 0, width: 800, height: 600, maximized: true })
  expect(await s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMaximized())).toBe(true)
})

test('프로그램 정보', async () => {
  const { version } = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'))
  expect(await page.evaluate(() => window.api.appInfo())).toEqual({ version })
})

test('맞춤법 사전을 내려받지 않는다', async () => {
  // for each of these languages Chromium fetches a dictionary from Google
  expect(await app.evaluate(({ session }) => session.defaultSession.getSpellCheckerLanguages())).toEqual([])
})
