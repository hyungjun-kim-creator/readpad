import { isDirty, saveNotices, tabTitles } from './tabs.js'

const { api } = window

const OPEN_ERRORS = {
  'not-found': '파일을 찾을 수 없습니다',
  'not-allowed': '파일을 열 수 없습니다',
  'read-failed': '파일을 읽지 못했습니다',
}

// a text without line breaks looks the same with every line ending
const sameFormat = (a, b, text) => a.encoding === b.encoding && a.bom === b.bom
  && (!text.includes('\n') || (a.eol === b.eol && a.mixedEol === b.mixedEol))

export function createFiles({ store, ask, status }) {
  function openDocs(docs) {
    for (const doc of docs) {
      if (doc.error) continue
      const tab = store.findByPath(doc.path)
      // Main has read the file again and will not report what it found as a change.
      // Unsaved text over an unchanged file is not a conflict, though.
      const unchanged = tab?.savedText === doc.text && sameFormat(tab.info, doc.info, doc.text)
      if (tab && !(isDirty(tab) && unchanged)) handleFileEvent({ ...doc, type: 'changed' })
      store.open(doc)
    }
    const errors = docs.filter((doc) => doc.error)
    if (errors.length) status(errors.map((e) => `${OPEN_ERRORS[e.error]}: ${e.path}`).join('\n'))
  }

  const tabById = (id) => store.tabs.find((t) => t.id === id)
  const titleOf = (tab) => tabTitles(store.tabs)[store.tabs.indexOf(tab)]
  const tell = (message, detail) => ask({ message, detail, buttons: ['확인'], cancelId: 0 })

  // One save, close, open dialog or conflict question at a time: a request that comes while another waits for an answer
  // or the disk is ignored. A conflict stays marked on its tab, so its question comes afterwards.
  let busy = false
  const exclusive = (fn) => async (...args) => {
    if (busy) return false
    busy = true
    let result
    try {
      result = await fn(...args)
    } finally {
      busy = false
    }
    if (result !== null) checkConflict(store.active)   // null: put off until the window is restored
    return result
  }

  // false: the user took the disk's content instead. null: not asked, because the window is minimized
  async function keepsEdits(tab, canWait) {
    const answer = await ask({
      message: `"${titleOf(tab)}"이(가) 다른 프로그램에서 변경되었습니다.`,
      buttons: ['디스크의 내용으로 다시 불러오기', '내 편집 유지'], cancelId: 1, defaultId: 1, canWait,
    })
    if (answer === null) return null
    store.resolveConflict(tab.id, answer === 0 ? 'reload' : 'keep')
    return answer === 1
  }

  const askConflict = exclusive((tab) => keepsEdits(tab, true))

  async function checkConflict(tab) {
    await null   // when several tabs are activated in a row, only the last one is looked at
    if (tab?.disk === 'conflict' && tab === store.active) await askConflict(tab)
  }

  // true: nothing on the disk would be overwritten without the user's consent
  async function mayOverwrite(tab) {
    if (tab.disk === 'conflict' && !await keepsEdits(tab)) return false
    if (tab.disk === 'kept' && await ask({
      message: '디스크의 파일이 바뀌었습니다. 덮어쓸까요?', buttons: ['덮어쓰기', '취소'], cancelId: 1, defaultId: 1,
    }) !== 0) return false
    return tab.disk !== 'conflict' || mayOverwrite(tab)   // changed again during a question
  }

  let saving = null   // the save whose answer is not here yet

  function handleFileEvent(e) {
    // the answer to the save tells an older state of the disk than this event, so it goes first
    const again = () => handleFileEvent(e)
    if (saving) saving.then(again, again)
    else if (store.applyDiskEvent(e) === 'deleted') status(`파일이 없어졌습니다: ${e.path}`)
  }

  async function acceptsChanges({ info }) {
    const questions = {
      encoding: {
        message: '이 파일은 UTF-8로 바꿔 저장됩니다.',
        ...(info.lossy && { detail: '읽지 못한 글자(\uFFFD로 보이는 곳)는 사라지고 되살릴 수 없습니다.', defaultId: 1 }),
      },
      eol: { message: `줄바꿈이 ${info.eol === '\r\n' ? 'CRLF' : 'LF'}로 통일됩니다.` },
    }
    for (const notice of saveNotices(info)) {
      if (await ask({ ...questions[notice], buttons: ['저장', '취소'], cancelId: 1 }) !== 0) return false
    }
    return true
  }

  async function write(tab, path) {
    const { text, path: oldPath } = tab
    let result
    try {
      result = await (saving = api.save(path, text, tab.info))
    } finally {
      saving = null
    }
    if (!result.ok) {
      // changed: a file event raises the conflict question, but none comes if the file is back to what it was
      if (result.changed) status('파일이 방금 바뀌어 저장하지 않았습니다. 다시 저장해 주세요.')
      else await tell('저장하지 못했습니다.', result.message)
      return false
    }
    if (!tabById(tab.id)) return true
    // a second launch can open the new path while it is being written
    const twin = store.findByPath(path)
    if (twin && twin !== tab && !isDirty(twin)) {
      store.close(twin.id)
      store.activate(tab.id)
    }
    store.markSaved(tab.id, { path, info: result.info, text })
    if (oldPath && !store.findByPath(oldPath)) api.closeDoc(oldPath)
    return true
  }

  async function save(tab) {
    if (tab.path === null) return saveAs(tab)
    if (!await mayOverwrite(tab) || !await acceptsChanges(tab)) return false
    // the file can have changed while the last question was open
    if (tab.disk === 'conflict' && !await mayOverwrite(tab)) return false
    return write(tab, tab.path)
  }

  async function saveAs(tab) {
    if (!await acceptsChanges(tab)) return false
    const path = await api.saveAsDialog(tab.path ?? '제목 없음.md')
    if (path === null) return false
    if (!store.canSaveTo(tab.id, path)) {
      await tell('이미 열려 있는 파일입니다. 다른 이름을 골라 주세요.')
      return false
    }
    if (store.findByPath(path) === tab && !await mayOverwrite(tab)) return false
    return write(tab, path)
  }

  // true: the unsaved text was saved, or the user agreed to lose it
  async function settle(tab) {
    const answer = await ask({
      message: `"${titleOf(tab)}"의 변경 내용을 저장할까요?`, buttons: ['저장', '저장 안 함', '취소'], cancelId: 2,
    })
    if (answer !== 0) return answer === 1
    await save(tab)
    // Dirty: not saved, or something was typed meanwhile. Clean without a save: the user took the disk's content.
    return !isDirty(tab)
  }

  return {
    openDocs,
    handleFileEvent,
    checkConflict,
    tell: exclusive(tell),

    openDialog: exclusive(async () => {
      openDocs(await api.openDialog())
    }),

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
      await new Promise(() => {})   // stays locked: no question may come up in the closing window
    }),
  }
}
