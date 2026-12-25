import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DEFAULTS, loadSettings, saveSettings, addRecent } from '../../src/main/settings.js'

let dir, file, existing
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'readpad-settings-'))
  file = path.join(dir, 'settings.json')
  existing = path.join(dir, 'here.md')
  fs.writeFileSync(existing, '')
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

test('파일이 없으면 기본값', () => expect(loadSettings(file)).toEqual(DEFAULTS))
test('깨진 JSON이면 기본값', () => { fs.writeFileSync(file, '{oops'); expect(loadSettings(file)).toEqual(DEFAULTS) })
test('형이 틀린 값은 그 항목만 기본값', () => {
  fs.writeFileSync(file, JSON.stringify({ zoom: 'abc', tocVisible: false }))
  expect(loadSettings(file)).toMatchObject({ zoom: 1, tocVisible: false })
})
test('확대 비율은 0.5~3으로 자른다', () => {
  for (const [saved, read] of [[1e9, 3], [0.1, 0.5]]) {
    fs.writeFileSync(file, JSON.stringify({ zoom: saved }))
    expect(loadSettings(file).zoom).toBe(read)
  }
})
test('없어진 최근 파일은 뺀다', () => {
  fs.writeFileSync(file, JSON.stringify({ recent: [existing, path.join(dir, 'gone.md')] }))
  expect(loadSettings(file).recent).toEqual([existing])
})
test('저장 후 다시 읽기', () => { saveSettings(file, { ...DEFAULTS, zoom: 1.21 }); expect(loadSettings(file).zoom).toBe(1.21) })
test('addRecent', () => {
  let s = addRecent(DEFAULTS, 'C:\\a\\x.md'); s = addRecent(s, 'C:\\a\\y.md'); s = addRecent(s, 'c:\\A\\X.md')
  expect(s.recent).toEqual(['c:\\A\\X.md', 'C:\\a\\y.md'])
  for (let i = 0; i < 12; i++) s = addRecent(s, `C:\\a\\${i}.md`)
  expect(s.recent.length).toBe(10); expect(DEFAULTS.recent).toEqual([])
})

test('창 설정은 틀린 칸만 기본값', () => {
  fs.writeFileSync(file, JSON.stringify({ window: { width: 'wide', height: 600, x: 10, y: null, maximized: 1 } }))
  expect(loadSettings(file).window).toEqual({ width: 1100, height: 600, x: 10, maximized: false })
})
test('JSON이 객체가 아니면 기본값', () => { fs.writeFileSync(file, 'null'); expect(loadSettings(file)).toEqual(DEFAULTS) })
test('설정 폴더가 없어도 저장', () => {
  const nested = path.join(dir, 'a', 'b', 'settings.json')
  saveSettings(nested, DEFAULTS)
  expect(loadSettings(nested)).toEqual(DEFAULTS)
})
test('네트워크 공유의 최근 파일은 확인 없이 남긴다', () => {
  const unc = '\\\\readpad-test.invalid\\share\\a.md'
  fs.writeFileSync(file, JSON.stringify({ recent: [unc, existing] }))
  // answers for UNC paths so that the test never reaches the network
  const real = fs.existsSync
  const spy = vi.spyOn(fs, 'existsSync').mockImplementation((p) => !p.startsWith('\\\\') && real(p))
  try {
    expect(loadSettings(file).recent).toEqual([unc, existing])
    expect(spy).not.toHaveBeenCalledWith(unc)
  } finally {
    spy.mockRestore()
  }
})
