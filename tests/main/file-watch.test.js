import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import { createWatcher } from '../../src/main/file-watch.js'

let dir, p, events, w
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdfile-watch-'))
  p = path.join(dir, 'a.md')
  fs.writeFileSync(p, 'old')
  events = []
  w = createWatcher((e) => events.push(e), { debounceMs: 50 })
})
afterEach(() => {
  w.close()
  vi.restoreAllMocks()
  fs.rmSync(dir, { recursive: true, force: true })
})

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

test('외부 변경을 알린다', async () => {
  w.watch(p, Buffer.from('old')); fs.writeFileSync(p, 'new')
  await expect.poll(() => events.at(-1)).toMatchObject({ path: p, type: 'changed' })
  expect(events.at(-1).bytes.toString()).toBe('new')
})
test('같은 내용으로 다시 쓰면 알리지 않는다 (자기 저장)', async () => {
  w.watch(p, Buffer.from('old')); w.update(p, Buffer.from('mine')); fs.writeFileSync(p, 'mine')
  await new Promise((r) => setTimeout(r, 400)); expect(events).toEqual([])
})
test('삭제를 알린다', async () => {
  w.watch(p, Buffer.from('old')); fs.unlinkSync(p)
  await expect.poll(() => events.at(-1)).toEqual({ path: p, type: 'deleted' })
})
test('지우고 곧바로 다시 쓰면 변경 한 번으로 본다', async () => {     // Review Focus 2
  w.watch(p, Buffer.from('old')); fs.unlinkSync(p); fs.writeFileSync(p, 'replaced')
  await expect.poll(() => events.length).toBe(1)
  expect(events[0]).toMatchObject({ type: 'changed' }); expect(events[0].bytes.toString()).toBe('replaced')
})
test('임시 파일을 그 이름으로 바꿔치기해도 변경으로 본다', async () => {
  w.watch(p, Buffer.from('old')); fs.writeFileSync(p + '.tmp', 'swapped'); fs.renameSync(p + '.tmp', p)
  await expect.poll(() => events.at(-1)?.bytes?.toString()).toBe('swapped')
})
test('삭제된 뒤 다시 생기면 변경', async () => {
  w.watch(p, Buffer.from('old')); fs.unlinkSync(p)
  await expect.poll(() => events.length).toBe(1)
  fs.writeFileSync(p, 'back'); await expect.poll(() => events.at(-1)).toMatchObject({ type: 'changed' })
})
test('unwatch 뒤에는 알리지 않는다', async () => {
  w.watch(p, Buffer.from('old')); w.unwatch(p); fs.writeFileSync(p, 'new')
  await new Promise((r) => setTimeout(r, 400)); expect(events).toEqual([])
})

const busy = () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }) }

test('잠깐 잠겨 있으면 다시 읽어서 알린다', async () => {
  w.watch(p, Buffer.from('old'))
  vi.spyOn(fs, 'readFileSync').mockImplementationOnce(busy).mockImplementationOnce(busy)
  fs.writeFileSync(p, 'new')
  await expect.poll(() => events.length).toBe(1)
  expect(events[0].bytes.toString()).toBe('new')
})
test('계속 읽을 수 없으면 삭제로 보지 않고 아무것도 알리지 않는다', async () => {
  w.watch(p, Buffer.from('old'))
  const read = vi.spyOn(fs, 'readFileSync').mockImplementation(busy)
  fs.writeFileSync(p, 'new')
  await sleep(800)
  expect(events).toEqual([])
  const tries = read.mock.calls.length
  expect(tries).toBeGreaterThan(1)
  await sleep(300)
  expect(read.mock.calls.length).toBe(tries)   // gives up instead of polling forever
})
test('파일 이름의 대소문자는 구분하지 않는다', async () => {
  const upper = path.join(dir, 'A.MD')
  w.watch(upper, Buffer.from('old')); fs.writeFileSync(p, 'new')
  await expect.poll(() => events.at(-1)).toMatchObject({ path: upper, type: 'changed' })
})
test('한 폴더의 파일들은 감시기 하나를 함께 쓰고 마지막에 닫는다', async () => {
  const q = path.join(dir, 'b.md'); fs.writeFileSync(q, 'old')
  const watch = vi.spyOn(fs, 'watch')
  w.watch(p, Buffer.from('old')); w.watch(q, Buffer.from('old'))
  expect(watch).toHaveBeenCalledTimes(1)
  const close = vi.spyOn(watch.mock.results[0].value, 'close')
  w.unwatch(p); expect(close).not.toHaveBeenCalled()
  fs.writeFileSync(p, 'new'); fs.writeFileSync(q, 'new')
  await expect.poll(() => events.length).toBe(1)
  expect(events[0]).toMatchObject({ path: q, type: 'changed' })
  w.unwatch(q); expect(close).toHaveBeenCalledTimes(1)
})
test.each([['unwatch', () => w.unwatch(p)], ['close', () => w.close()]])('기다리던 알림은 %s 뒤에 나가지 않는다', async (_, stop) => {
  w = createWatcher((e) => events.push(e), { debounceMs: 300 })
  w.watch(p, Buffer.from('old')); fs.writeFileSync(p, 'new')
  await sleep(100)
  stop()
  await sleep(500); expect(events).toEqual([])
})
test('감시 중인 폴더가 지워지면 삭제를 한 번 알리고 감시기를 닫는다', async () => {
  const sub = path.join(dir, 'sub'); fs.mkdirSync(sub)
  const q = path.join(sub, 'b.md'); fs.writeFileSync(q, 'old')
  const watch = vi.spyOn(fs, 'watch')
  w.watch(q, Buffer.from('old'))
  const close = vi.spyOn(watch.mock.results[0].value, 'close')
  fs.rmSync(sub, { recursive: true })
  // Windows floods events at a deleted folder until the watcher is closed
  await expect.poll(() => close.mock.calls.length).toBe(1)
  await sleep(300); expect(events).toEqual([{ path: q, type: 'deleted' }])
})
test('감시기 error는 죽지 않고 삭제를 알리며, 저장하면 다시 감시한다', async () => {
  const watch = vi.spyOn(fs, 'watch')
  w.watch(p, Buffer.from('old'))
  fs.unlinkSync(p)
  watch.mock.results[0].value.emit('error', Object.assign(new Error('gone'), { code: 'EPERM' }))
  await expect.poll(() => events).toEqual([{ path: p, type: 'deleted' }])
  fs.writeFileSync(p, 'mine'); w.update(p, Buffer.from('mine'))
  fs.writeFileSync(p, 'theirs')
  await expect.poll(() => events.at(-1)?.bytes?.toString()).toBe('theirs')
})
test('폴더가 없는 파일을 감시해도 던지지 않고 삭제로 알린다', async () => {
  const q = path.join(dir, 'none', 'c.md')
  w.watch(q, Buffer.from('old'))
  await expect.poll(() => events).toEqual([{ path: q, type: 'deleted' }])
})
test('폴더 이름이 바뀌면 recheck 전까지 조용하고, recheck 뒤 삭제를 한 번 알린다', async () => {
  const sub = path.join(dir, 'sub'); fs.mkdirSync(sub)
  const q = path.join(sub, 'b.md'); fs.writeFileSync(q, 'old')
  w.watch(q, Buffer.from('old'))
  fs.renameSync(sub, sub + '2')
  await sleep(300); expect(events).toEqual([])   // Windows raises no event here
  w.recheck()
  await expect.poll(() => events).toEqual([{ path: q, type: 'deleted' }])
  w.recheck()
  await sleep(300); expect(events).toHaveLength(1)
})
test('바뀐 것이 없으면 recheck는 알리지 않는다', async () => {
  w.watch(p, Buffer.from('old'))
  const read = vi.spyOn(fs, 'readFileSync')
  w.recheck()
  await sleep(300)
  expect(read).toHaveBeenCalledWith(p)
  expect(events).toEqual([])
})
