import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { dialogCalls, launch, patchDialogs } from './helpers.js'

test('창이 뜨고 기동 시간을 기록한다', async () => {
  const log = path.join(os.tmpdir(), `readpad-startup-${Date.now()}.log`)
  process.env.READPAD_STARTUP_LOG = log
  onTestFinished(() => {
    delete process.env.READPAD_STARTUP_LOG
    fs.rmSync(log, { force: true, maxRetries: 10 })
  })
  const s = await launch({ files: { 'a.md': '# 안녕\n' }, open: ['a.md'] })
  expect(await s.page.title()).toContain('Readpad')
  expect(await s.app.evaluate(({ app }) => app.getName())).toBe('Readpad')
  expect(await s.page.locator('#workspace').count()).toBe(1)
  expect(await s.page.evaluate(() => typeof require + typeof process)).toBe('undefinedundefined')
  await expect.poll(() => fs.existsSync(log) && fs.readFileSync(log, 'utf8')).toMatch(/startup-ms: \d+/)
  await s.close()
})

test('도우미: 대화상자를 버튼 글자로 답하고 호출을 기록하며, 받은 설정 폴더를 쓴다', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'readpad-given-'))
  let s
  onTestFinished(async () => {
    await s?.close()
    fs.rmSync(userData, { recursive: true, force: true, maxRetries: 10 })
  })
  s = await launch({ userData })
  // otherwise the tests would write to the user's real profile
  expect(await s.app.evaluate(({ app }) => app.getPath('userData'))).toBe(userData)
  // the stylesheet loads under the CSP on a file:// page
  expect(await s.page.evaluate(() => getComputedStyle(document.body).marginTop)).toBe('0px')
  // and so does the font
  expect(await s.page.evaluate(async () => {
    await document.fonts.ready
    return [...document.fonts].find((f) => f.family.includes('Pretendard'))?.status
  })).toBe('loaded')
  await patchDialogs(s.app, { ask: ['저장 안 함'], save: ['C:\\x.md', null], open: [['C:\\a.md']] })
  const results = await s.app.evaluate(async ({ dialog, BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    return [
      await dialog.showMessageBox(win, { message: '질문', buttons: ['저장', '저장 안 함', '취소'] }),
      await dialog.showSaveDialog(win, { defaultPath: 'a.md' }),
      await dialog.showSaveDialog({ title: '둘' }),
      await dialog.showOpenDialog(win, { properties: ['openFile'] }),
      await dialog.showOpenDialog({ title: '넷' }),
    ]
  })
  expect(results).toMatchObject([
    { response: 1 },
    { canceled: false, filePath: 'C:\\x.md' },
    { canceled: true },
    { canceled: false, filePaths: ['C:\\a.md'] },
    { canceled: true, filePaths: [] },
  ])
  expect(await dialogCalls(s.app)).toEqual([
    { kind: 'ask', options: { message: '질문', buttons: ['저장', '저장 안 함', '취소'] } },
    { kind: 'save', options: { defaultPath: 'a.md' } },
    { kind: 'save', options: { title: '둘' } },
    { kind: 'open', options: { properties: ['openFile'] } },
    { kind: 'open', options: { title: '넷' } },
  ])
  await s.close()
  await s.close()
})
