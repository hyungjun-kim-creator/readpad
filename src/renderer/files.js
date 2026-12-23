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

    async closeTab(id) {
      const tab = store.tabs.find((t) => t.id === id)
      if (!tab) return
      store.close(id)
      if (tab.path) api.closeDoc(tab.path)
    },
  }
}
