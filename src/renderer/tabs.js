/** @typedef {{id:number, path:string|null, text:string, savedText:string|null, info:object, mode:'view'|'edit', topLine:number, endLine:number, editorState:any, chosen?:string|null, editorLeads?:boolean, disk:'ok'|'conflict'|'kept'|'deleted', pending:{text:string,info:object}|null}} Tab */

// Windows 경로: 대소문자와 구분자를 무시하고 비교한다
const pathKey = (path) => path.replaceAll('/', '\\').toLowerCase()

export const isDirty = (tab) => tab.text !== tab.savedText

export function tabTitles(tabs) {
  const parts = tabs.map((t) => t.path?.split(/[\\/]/))
  const names = parts.map((p) => p?.at(-1).toLowerCase())
  return parts.map((p, i) => {
    if (!p) return '제목 없음'
    const duplicated = names.indexOf(names[i]) !== names.lastIndexOf(names[i])
    return duplicated ? `${p.at(-1)} (${p.at(-2)})` : p.at(-1)
  })
}

export function saveNotices(info) {
  const notices = []
  if (info.encoding !== 'utf8' || info.lossy) notices.push('encoding')
  if (info.mixedEol) notices.push('eol')
  return notices
}

export function createTabStore(onChange) {
  const tabs = []
  let nextId = 1

  const get = (id) => tabs.find((t) => t.id === id)
  const findByPath = (path) => tabs.find((t) => t.path !== null && pathKey(t.path) === pathKey(path))

  function activate(id) {
    if (!get(id)) return
    store.activeId = id
    onChange?.()
  }

  function add(fields) {
    const tab = { id: nextId++, topLine: 0, endLine: 0, editorState: null, disk: 'ok', pending: null, ...fields }
    tabs.push(tab)
    activate(tab.id)
    return tab
  }

  function step(delta) {
    if (!tabs.length) return
    const i = tabs.findIndex((t) => t.id === store.activeId)
    activate(tabs[(i + delta + tabs.length) % tabs.length].id)
  }

  function reload(tab, { text, info }) {
    // topLine Infinity: the end was in view. The new text may end elsewhere, so stay at the line seen there
    const topLine = tab.topLine === Infinity ? tab.endLine : tab.topLine
    Object.assign(tab, { text, savedText: text, info, disk: 'ok', pending: null, editorState: null, topLine })
  }

  const store = {
    tabs,
    activeId: null,
    get active() { return get(store.activeId) ?? null },
    activate,
    findByPath,
    next: () => step(1),
    prev: () => step(-1),

    open({ path, text, info }) {
      const existing = findByPath(path)
      if (!existing) return add({ path, text, savedText: text, info, mode: 'view' })
      activate(existing.id)
      return existing
    },

    newUntitled() {
      const info = { encoding: 'utf8', bom: false, eol: '\r\n', mixedEol: false }
      return add({ path: null, text: '', savedText: '', info, mode: 'edit' })
    },

    close(id) {
      const i = tabs.findIndex((t) => t.id === id)
      if (i < 0) return
      tabs.splice(i, 1)
      if (store.activeId === id) store.activeId = (tabs[i] ?? tabs[i - 1])?.id ?? null
      onChange?.()
    },

    setText(id, text) {
      get(id).text = text
      onChange?.()
    },

    // text는 실제로 쓴 내용. 저장하는 동안 더 친 글자는 저장 안 됨으로 남아야 한다
    markSaved(id, { path, info, text }) {
      const tab = get(id)
      Object.assign(tab, { path, info, savedText: text ?? tab.text, disk: 'ok', pending: null })
      onChange?.()
    },

    canSaveTo(id, path) {
      const other = findByPath(path)
      return !other || other.id === id
    },

    applyDiskEvent(e) {
      const tab = findByPath(e.path)
      if (!tab) return 'none'
      let result = 'none'
      if (e.type === 'deleted') {
        Object.assign(tab, { savedText: null, disk: 'deleted', pending: null })
        result = 'deleted'
      } else if (e.text === tab.text) {
        Object.assign(tab, { savedText: e.text, info: e.info, disk: 'ok', pending: null })
      } else if (!isDirty(tab)) {
        reload(tab, e)
        result = 'reloaded'
      } else {
        // savedText는 디스크 내용을 따라간다: 편집을 되돌려도 묻지 않고 닫히면 안 된다
        Object.assign(tab, { savedText: e.text, disk: 'conflict', pending: { text: e.text, info: e.info } })
        result = 'conflict'
      }
      onChange?.()
      return result
    },

    resolveConflict(id, choice) {
      const tab = get(id)
      if (!tab?.pending) return
      if (choice === 'reload') reload(tab, tab.pending)
      else Object.assign(tab, { disk: 'kept', pending: null })
      onChange?.()
    },
  }
  return store
}
