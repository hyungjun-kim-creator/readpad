import { test, expect } from 'vitest'
import { MENUS, matchAccelerator, isEnabled, isChecked } from '../../src/renderer/commands.js'

const ids = (m) => m.items.filter((i) => !i.separator).map((i) => i.id)
test('메뉴 구성', () => {
  expect(MENUS.map((m) => m.label)).toEqual(['파일', '편집', '보기', '도움말'])
  expect(ids(MENUS[0])).toEqual(['file.new', 'file.open', 'file.recent', 'file.save', 'file.saveAs', 'file.closeTab', 'file.quit'])
  expect(ids(MENUS[1])).toEqual(['edit.undo', 'edit.redo', 'edit.cut', 'edit.copy', 'edit.paste', 'edit.find', 'edit.replace'])
  expect(ids(MENUS[2])).toEqual(['view.modeView', 'view.modeEdit', 'view.toggleToc', 'view.nextTab', 'view.prevTab', 'view.zoomIn', 'view.zoomOut', 'view.zoomReset'])
  expect(ids(MENUS[3])).toEqual(['help.shortcuts', 'help.about'])
  expect(MENUS[0].items.find((i) => i.id === 'file.saveAs')).toMatchObject({ label: '다른 이름으로 저장...', accel: 'Ctrl+Shift+S' })
})
test('단축키 해석', () => {
  const m = (key, mods = {}) => matchAccelerator({ key, ...mods }); const C = { ctrlKey: true }; const CS = { ctrlKey: true, shiftKey: true }
  expect(m('e', C)).toBe('view.toggleMode'); expect(m('E', C)).toBe('view.toggleMode')
  expect(m('n', C)).toBe('file.new'); expect(m('o', C)).toBe('file.open'); expect(m('s', C)).toBe('file.save'); expect(m('S', CS)).toBe('file.saveAs')
  expect(m('w', C)).toBe('file.closeTab'); expect(m('f', C)).toBe('edit.find'); expect(m('h', C)).toBe('edit.replace'); expect(m('O', CS)).toBe('view.toggleToc')
  expect(m('Tab', C)).toBe('view.nextTab'); expect(m('Tab', CS)).toBe('view.prevTab')
  expect(m('=', C)).toBe('view.zoomIn'); expect(m('+', CS)).toBe('view.zoomIn'); expect(m('-', C)).toBe('view.zoomOut'); expect(m('0', C)).toBe('view.zoomReset')
  for (const k of ['z', 'y', 'x', 'c', 'v']) expect(m(k, C)).toBe(null)
  expect(m('e')).toBe(null); expect(m('e', { ctrlKey: true, altKey: true })).toBe(null)
})
test('사용 가능 여부', () => {
  const none = { hasTab: false, mode: null, dirty: false, untitled: false, canUndo: false, canRedo: false, tocVisible: true, zoom: 1 }
  const view = { ...none, hasTab: true, mode: 'view' }; const edit = { ...view, mode: 'edit', dirty: true, canUndo: true }
  for (const id of ['file.new', 'file.open', 'file.quit', 'help.about']) expect(isEnabled(id, none)).toBe(true)
  for (const id of ['file.save', 'file.saveAs', 'file.closeTab', 'edit.copy', 'edit.find', 'view.modeEdit', 'view.toggleToc', 'view.nextTab', 'view.zoomIn', 'view.zoomOut', 'view.zoomReset']) expect(isEnabled(id, none)).toBe(false)
  expect(isEnabled('file.save', view)).toBe(false); expect(isEnabled('file.save', edit)).toBe(true); expect(isEnabled('file.save', { ...view, untitled: true })).toBe(true)
  for (const id of ['edit.replace', 'edit.cut', 'edit.paste', 'edit.undo']) { expect(isEnabled(id, view)).toBe(false); expect(isEnabled(id, edit)).toBe(true) }
  expect(isEnabled('edit.redo', edit)).toBe(false); expect(isEnabled('edit.copy', view)).toBe(true)
  const zooms = (zoom) => ['view.zoomIn', 'view.zoomOut', 'view.zoomReset'].map((id) => isEnabled(id, { ...view, zoom }))
  expect(zooms(1)).toEqual([true, true, true]); expect(zooms(3)).toEqual([false, true, true]); expect(zooms(0.5)).toEqual([true, false, true])
})
test('선택 표시', () => {
  const ctx = { hasTab: true, mode: 'edit', dirty: false, untitled: false, canUndo: false, canRedo: false, tocVisible: true }
  expect(isChecked('view.modeEdit', ctx)).toBe(true); expect(isChecked('view.modeView', ctx)).toBe(false); expect(isChecked('view.toggleToc', ctx)).toBe(true)
})
