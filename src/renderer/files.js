import { isDirty, saveNotices, tabTitles } from './tabs.js'

const { api } = window

const OPEN_ERRORS = {
  'not-found': '파일을 찾을 수 없습니다',
  'not-allowed': '파일을 열 수 없습니다',
  'read-failed': '파일을 읽지 못했습니다',
}

export function createFiles({ store, ask, status }) {
  function openDocs(docs) {
    for (const doc of docs) if (!doc.error) store.open(doc)
    const errors = docs.filter((doc) => doc.error)
    if (errors.length) status(errors.map((e) => `${OPEN_ERRORS[e.error]}: ${e.path}`).join('\n'))
  }

  const tabById = (id) => store.tabs.find((t) => t.id === id)
  const tell = (message, detail) => ask({ message, detail, buttons: ['확인'], cancelId: 0 })

  // One save or close at a time: a request that comes while another waits for an answer or the disk is ignored.
  let busy = false
  const exclusive = (fn) => async (...args) => {
    if (busy) return false
    busy = true
    try {
      return await fn(...args)
    } finally {
      busy = false
    }
  }

  async function acceptsChanges({ info }) {
    const messages = {
      encoding: '이 파일은 UTF-8로 바꿔 저장됩니다.',
      eol: `줄바꿈이 ${info.eol === '\r\n' ? 'CRLF' : 'LF'}로 통일됩니다.`,
    }
    for (const notice of saveNotices(info)) {
      if (await ask({ message: messages[notice], buttons: ['저장', '취소'], cancelId: 1 }) !== 0) return false
    }
    return true
  }

  async function write(tab, path) {
    const { text, path: oldPath } = tab
    const result = await api.save(path, text, tab.info)
    if (!result.ok) {
      await tell('저장하지 못했습니다.', result.message)
      return false
    }
    if (!tabById(tab.id)) return true
    store.markSaved(tab.id, { path, info: result.info, text })
    if (oldPath && !store.findByPath(oldPath)) api.closeDoc(oldPath)
    return true
  }

  async function save(tab) {
    if (tab.path === null) return saveAs(tab)
    return await acceptsChanges(tab) && write(tab, tab.path)
  }

  async function saveAs(tab) {
    if (!await acceptsChanges(tab)) return false
    const path = await api.saveAsDialog(tab.path ?? '제목 없음.md')
    if (path === null) return false
    if (!store.canSaveTo(tab.id, path)) {
      await tell('이미 열려 있는 파일입니다. 다른 이름을 골라 주세요.')
      return false
    }
    return write(tab, path)
  }

  // true: the unsaved text was saved, or the user agreed to lose it
  async function settle(tab) {
    const title = tabTitles(store.tabs)[store.tabs.indexOf(tab)]
    const answer = await ask({
      message: `"${title}"의 변경 내용을 저장할까요?`, buttons: ['저장', '저장 안 함', '취소'], cancelId: 2,
    })
    // still dirty after the save: something was typed meanwhile
    if (answer === 0) return await save(tab) && !isDirty(tab)
    return answer === 1
  }

  return {
    openDocs,

    async openDialog() {
      openDocs(await api.openDialog())
    },

    // the tab that now shows the linked document, or null
    async openLinked(fromTab, link, href) {
      const doc = await api.openLinked(fromTab.path, link.path)
      if (doc.error === 'not-allowed') status(`열 수 없는 링크입니다: ${href}`)
      else openDocs([doc])
      return doc.error ? null : store.active
    },

    newFile() {
      store.newUntitled()
    },

    saveTab: exclusive(async (id) => {
      const tab = tabById(id)
      return !!tab && save(tab)
    }),

    saveTabAs: exclusive(async (id) => {
      const tab = tabById(id)
      return !!tab && saveAs(tab)
    }),

    closeTab: exclusive(async (id) => {
      const tab = tabById(id)
      if (!tab || (isDirty(tab) && !await settle(tab))) return
      store.close(id)
      if (tab.path) api.closeDoc(tab.path)
    }),

    requestWindowClose: exclusive(async () => {
      const dropped = new Map()   // tab id -> the text the user agreed to lose
      const unsettled = () => store.tabs.find((t) => isDirty(t) && dropped.get(t.id) !== t.text)
      // looked up again each time: text can change while a question or a save is pending
      for (let tab = unsettled(); tab; tab = unsettled()) {
        store.activate(tab.id)
        const { text } = tab
        if (!await settle(tab)) return
        if (isDirty(tab)) dropped.set(tab.id, text)
      }
      api.closeWindow()
    }),
  }
}
