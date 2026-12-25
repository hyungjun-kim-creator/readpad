import { ZOOM_STEPS } from './zoom.js'

const sep = { separator: true }
const item = (id, label, accel, extra) => ({ id, label, ...(accel && { accel }), ...extra })

export const MENUS = [
  { label: '파일', items: [
    item('file.new', '새 파일', 'Ctrl+N'),
    item('file.open', '열기...', 'Ctrl+O'),
    item('file.recent', '최근 파일', null, { submenu: 'recent' }),
    sep,
    item('file.save', '저장', 'Ctrl+S'),
    item('file.saveAs', '다른 이름으로 저장...', 'Ctrl+Shift+S'),
    sep,
    item('file.closeTab', '탭 닫기', 'Ctrl+W'),
    item('file.quit', '끝내기', 'Alt+F4'),
  ] },
  { label: '편집', items: [
    item('edit.undo', '실행 취소', 'Ctrl+Z'),
    item('edit.redo', '다시 실행', 'Ctrl+Y'),
    sep,
    item('edit.cut', '잘라내기', 'Ctrl+X'),
    item('edit.copy', '복사', 'Ctrl+C'),
    item('edit.paste', '붙여넣기', 'Ctrl+V'),
    sep,
    item('edit.find', '찾기', 'Ctrl+F'),
    item('edit.replace', '바꾸기', 'Ctrl+H'),
  ] },
  { label: '보기', items: [
    item('view.modeView', '뷰어 모드', 'Ctrl+E', { radio: true }),
    item('view.modeEdit', '편집 모드', 'Ctrl+E', { radio: true }),
    sep,
    item('view.toggleToc', '목차', 'Ctrl+Shift+O', { check: true }),
    sep,
    item('view.nextTab', '다음 탭', 'Ctrl+Tab'),
    item('view.prevTab', '이전 탭', 'Ctrl+Shift+Tab'),
    sep,
    item('view.zoomIn', '확대', 'Ctrl+='),
    item('view.zoomOut', '축소', 'Ctrl+-'),
    item('view.zoomReset', '원래 크기', 'Ctrl+0'),
  ] },
  { label: '도움말', items: [
    item('help.shortcuts', '단축키 목록'),
    item('help.about', '프로그램 정보'),
  ] },
]

// 편집기와 브라우저가 스스로 처리하는 키는 가로채지 않는다.
const NATIVE = ['edit.undo', 'edit.redo', 'edit.cut', 'edit.copy', 'edit.paste']

const ACCELS = new Map(MENUS.flatMap((m) => m.items)
  .filter((i) => i.accel && !NATIVE.includes(i.id))
  .map((i) => [i.accel, i.id]))
// Ctrl+E는 두 모드 항목에 함께 표시되지만 실제 동작은 전환이다.
ACCELS.set('Ctrl+E', 'view.toggleMode')
// '+'는 자판에 따라 Shift와 함께 오거나(=키) 없이 온다(숫자판).
ACCELS.set('Ctrl++', 'view.zoomIn').set('Ctrl+Shift++', 'view.zoomIn')

export function matchAccelerator({ key, ctrlKey, shiftKey, altKey }) {
  if (!ctrlKey || altKey) return null
  const name = key.length === 1 ? key.toUpperCase() : key
  return ACCELS.get(`Ctrl+${shiftKey ? 'Shift+' : ''}${name}`) ?? null
}

export function isEnabled(id, { hasTab, mode, dirty, untitled, canUndo, canRedo, zoom }) {
  const editing = hasTab && mode === 'edit'
  switch (id) {
    case 'file.save': return hasTab && (dirty || untitled)
    case 'edit.undo': return editing && canUndo
    case 'edit.redo': return editing && canRedo
    case 'view.zoomIn': return hasTab && zoom < ZOOM_STEPS.at(-1)
    case 'view.zoomOut': return hasTab && zoom > ZOOM_STEPS[0]
    case 'edit.cut':
    case 'edit.paste':
    case 'edit.replace': return editing
    case 'file.saveAs':
    case 'file.closeTab':
    case 'edit.copy':
    case 'edit.find':
    case 'view.modeView':
    case 'view.modeEdit':
    case 'view.toggleMode':
    case 'view.toggleToc':
    case 'view.nextTab':
    case 'view.prevTab':
    case 'view.zoomReset': return hasTab
    default: return true
  }
}

export function isChecked(id, { mode, tocVisible }) {
  if (id === 'view.modeView') return mode === 'view'
  if (id === 'view.modeEdit') return mode === 'edit'
  return id === 'view.toggleToc' && tocVisible
}
