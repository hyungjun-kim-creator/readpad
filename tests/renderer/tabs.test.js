import { test, expect } from 'vitest'
import { createTabStore, isDirty, tabTitles, saveNotices } from '../../src/renderer/tabs.js'

const info = { encoding: 'utf8', bom: false, eol: '\n', mixedEol: false }
const doc = (path, text = 'x') => ({ path, text, info })

test('열기', () => {
  const s = createTabStore(); const t = s.open(doc('C:\\a\\x.md'))
  expect(s.tabs.length).toBe(1); expect(s.activeId).toBe(t.id)
  expect(t).toMatchObject({ mode: 'view', topLine: 0, disk: 'ok' }); expect(isDirty(t)).toBe(false)
})
test('이미 열린 파일은 그 탭으로', () => {
  const s = createTabStore(); const a = s.open(doc('C:\\a\\x.md')); s.open(doc('C:\\a\\y.md'))
  expect(s.open(doc('c:/A/X.md', 'other')).id).toBe(a.id); expect(s.tabs.length).toBe(2); expect(s.activeId).toBe(a.id); expect(a.text).toBe('x')
})
test('새 파일', () => {
  const t = createTabStore().newUntitled()
  expect(t).toMatchObject({ path: null, mode: 'edit', text: '' }); expect(t.info.eol).toBe('\r\n'); expect(isDirty(t)).toBe(false)
})
test('닫기와 옆 탭 선택', () => {
  const s = createTabStore(); const [a, b, c] = ['a', 'b', 'c'].map((n) => s.open(doc(`C:\\${n}.md`)))
  s.activate(b.id); s.close(b.id); expect(s.activeId).toBe(c.id)
  s.close(c.id); expect(s.activeId).toBe(a.id)
  s.close(a.id); expect(s.activeId).toBe(null); expect(s.tabs).toEqual([])
})
test('활성이 아닌 탭을 닫아도 활성은 그대로', () => {
  const s = createTabStore(); const a = s.open(doc('C:\\a.md')); const b = s.open(doc('C:\\b.md')); s.close(a.id); expect(s.activeId).toBe(b.id)
})
test('다음/이전은 순환', () => {
  const s = createTabStore(); const a = s.open(doc('C:\\a.md')); const b = s.open(doc('C:\\b.md'))
  s.next(); expect(s.activeId).toBe(a.id); s.prev(); expect(s.activeId).toBe(b.id)
})
test('변경 여부', () => {
  const s = createTabStore(); const t = s.open(doc('C:\\a.md', 'x'))
  s.setText(t.id, 'y'); expect(isDirty(t)).toBe(true); s.setText(t.id, 'x'); expect(isDirty(t)).toBe(false)
  s.setText(t.id, 'z'); s.markSaved(t.id, { path: 'C:\\b.md', info }); expect(isDirty(t)).toBe(false); expect(t.path).toBe('C:\\b.md')
})
test('이미 열린 경로로는 저장 불가', () => {      // Review Focus 5
  const s = createTabStore(); const a = s.open(doc('C:\\a.md')); const b = s.newUntitled()
  expect(s.canSaveTo(b.id, 'c:/A.md')).toBe(false); expect(s.canSaveTo(a.id, 'C:\\a.md')).toBe(true); expect(s.canSaveTo(b.id, 'C:\\new.md')).toBe(true)
})
test('탭 제목', () => {
  const tabs = ['C:\\a\\README.md', 'C:\\b\\README.md', 'C:\\a\\x.md', null].map((path) => ({ path }))
  expect(tabTitles(tabs)).toEqual(['README.md (a)', 'README.md (b)', 'x.md', '제목 없음'])
})
test('외부 변경: 내 변경이 없으면 다시 불러온다', () => {
  const s = createTabStore(); const t = s.open(doc('C:\\a.md', 'x')); t.editorState = {}
  expect(s.applyDiskEvent({ path: 'c:\\A.md', type: 'changed', text: 'y', info })).toBe('reloaded')
  expect(t).toMatchObject({ text: 'y', savedText: 'y', editorState: null, disk: 'ok' })
  expect(s.applyDiskEvent({ path: 'C:\\a.md', type: 'changed', text: 'y', info })).toBe('none')
  expect(s.applyDiskEvent({ path: 'C:\\zzz.md', type: 'changed', text: 'y', info })).toBe('none')
})
test('외부 변경: 내 변경이 있으면 충돌', () => {
  const s = createTabStore(); const t = s.open(doc('C:\\a.md', 'x')); s.setText(t.id, 'mine')
  expect(s.applyDiskEvent({ path: 'C:\\a.md', type: 'changed', text: 'theirs', info })).toBe('conflict')
  expect(t).toMatchObject({ text: 'mine', disk: 'conflict', pending: { text: 'theirs' } })
  s.resolveConflict(t.id, 'keep'); expect(t).toMatchObject({ text: 'mine', disk: 'kept', pending: null })
  s.applyDiskEvent({ path: 'C:\\a.md', type: 'changed', text: 'theirs2', info }); s.resolveConflict(t.id, 'reload')
  expect(t).toMatchObject({ text: 'theirs2', savedText: 'theirs2', disk: 'ok', pending: null, editorState: null })
})
test('외부 삭제', () => {
  const s = createTabStore(); const t = s.open(doc('C:\\a.md', 'x'))
  expect(s.applyDiskEvent({ path: 'C:\\a.md', type: 'deleted' })).toBe('deleted'); expect(t.disk).toBe('deleted'); expect(isDirty(t)).toBe(true)
})
test('저장 전 알림', () => {
  expect(saveNotices(info)).toEqual([]); expect(saveNotices({ ...info, encoding: 'euc-kr' })).toEqual(['encoding'])
  expect(saveNotices({ ...info, mixedEol: true })).toEqual(['eol']); expect(saveNotices({ ...info, encoding: 'utf-16le', mixedEol: true })).toEqual(['encoding', 'eol'])
})

test('저장 중에 더 친 글자는 저장 안 된 것으로 남는다', () => {
  const s = createTabStore(); const t = s.open(doc('C:\\a.md', 'x')); s.setText(t.id, 'ab')
  s.markSaved(t.id, { path: 'C:\\a.md', info, text: 'a' })
  expect(t.savedText).toBe('a'); expect(t.text).toBe('ab'); expect(isDirty(t)).toBe(true)
})
test('디스크가 내 글자와 같으면 어떤 상태였든 깨끗해진다', () => {
  const s = createTabStore(); const t = s.open(doc('C:\\a.md', 'x')); const state = t.editorState = {}
  const crlf = { ...info, eol: '\r\n' }
  const same = (text) => s.applyDiskEvent({ path: 'C:\\a.md', type: 'changed', text, info: crlf })
  const clean = (text) => { expect(t).toMatchObject({ savedText: text, info: crlf, disk: 'ok', pending: null }); expect(t.editorState).toBe(state) }
  expect(same('x')).toBe('none'); clean('x')                       // 줄바꿈·BOM만 바뀜
  s.applyDiskEvent({ path: 'C:\\a.md', type: 'deleted' }); expect(same('x')).toBe('none'); clean('x')   // 지워졌다 그대로 돌아옴
  s.setText(t.id, 'mine'); expect(same('mine')).toBe('none'); clean('mine')
  s.setText(t.id, 'mine2'); s.applyDiskEvent({ path: 'C:\\a.md', type: 'changed', text: 'theirs', info })
  expect(same('mine2')).toBe('none'); clean('mine2')                // conflict
  s.setText(t.id, 'mine3'); s.applyDiskEvent({ path: 'C:\\a.md', type: 'changed', text: 'theirs', info }); s.resolveConflict(t.id, 'keep')
  expect(same('mine3')).toBe('none'); clean('mine3')                // kept
})
test('충돌 뒤에는 편집을 되돌려도 디스크와 다르면 저장 안 된 상태', () => {
  const s = createTabStore(); const t = s.open(doc('C:\\a.md', 'x')); s.setText(t.id, 'mine')
  s.applyDiskEvent({ path: 'C:\\a.md', type: 'changed', text: 'theirs', info })
  s.setText(t.id, 'x'); expect(isDirty(t)).toBe(true)
  s.resolveConflict(t.id, 'keep'); expect(isDirty(t)).toBe(true)
})
test('읽지 못한 바이트가 있던 파일은 인코딩 알림', () => {
  expect(saveNotices({ ...info, lossy: true })).toEqual(['encoding'])
  expect(saveNotices({ ...info, encoding: 'euc-kr', lossy: true })).toEqual(['encoding'])
})
test('상태가 바뀌면 알린다', () => {
  let n = 0; const s = createTabStore(() => n++)
  const t = s.open(doc('C:\\a.md', 'x')); expect(n).toBe(1)
  s.setText(t.id, 'y'); expect(n).toBe(2)
  s.close(t.id); expect(n).toBe(3)
})
test('끝을 보던 탭은 다시 불러오면 새 끝이 아니라 보던 줄에 머문다', () => {
  const s = createTabStore(); const t = s.open(doc('C:\\a.md', 'x')); const reload = (text) => s.applyDiskEvent({ path: 'C:\\a.md', type: 'changed', text, info })
  Object.assign(t, { topLine: Infinity, endLine: 7 }); reload('y'); expect(t.topLine).toBe(7)
  Object.assign(t, { topLine: 3, endLine: 9 }); reload('z'); expect(t.topLine).toBe(3)
})
