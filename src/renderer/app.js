import './styles.css'
import { matchAccelerator } from './commands.js'
import { createFiles } from './files.js'
import { createPreview } from './preview.js'
import { createTabStrip } from './tabstrip.js'
import { createTabStore, tabTitles } from './tabs.js'

const { api } = window

// Documents may contain any id, so the program's own elements are looked up once, before anything is drawn.
const [workspaceEl, tabstripEl, previewPaneEl, previewEl, emptyOpenEl, statusbarEl] =
  ['workspace', 'tabstrip', 'preview-pane', 'preview', 'empty-open', 'statusbar'].map((id) => document.getElementById(id))

const store = createTabStore(refresh)
const files = createFiles({ store, ask: api.ask, status: showStatus })
const preview = createPreview(previewPaneEl, previewEl, { onLink: followLink })
const tabstrip = createTabStrip(tabstripEl, { store, onActivate: store.activate, onClose: files.closeTab })

let shownTab = null
let painted = false
let statusTimer

const commands = {
  'file.open': files.openDialog,
  'file.closeTab': () => files.closeTab(store.activeId),
  'view.nextTab': store.next,
  'view.prevTab': store.prev,
}

function runCommand(id) {
  commands[id]?.()
}

function showStatus(text) {
  statusbarEl.textContent = text
  clearTimeout(statusTimer)
  statusTimer = setTimeout(() => { statusbarEl.textContent = '' }, 8000)
}

async function followLink(link, href) {
  if (link.type === 'external') api.openExternal(link.url)
  else if (link.type === 'anchor') preview.scrollToId(link.id)
  else if (link.type === 'markdown') {
    const opened = await files.openLinked(store.active, link, href)
    if (opened && link.fragment) preview.scrollToId(link.fragment)
  } else showStatus(`열 수 없는 링크입니다: ${href}`)
}

function refresh() {
  const tab = store.active
  tabstrip.render()
  document.title = tab ? `${tabTitles(store.tabs)[store.tabs.indexOf(tab)]} - mdfile` : 'mdfile'
  if (tab !== shownTab) showTab(tab)
}

function showTab(tab) {
  const leftTab = shownTab
  if (leftTab) leftTab.topLine = preview.getTopLine()
  shownTab = tab
  workspaceEl.dataset.mode = tab?.mode ?? 'empty'
  preview.render(tab?.text ?? '', tab?.path ?? null)
  if (!tab) {
    if (leftTab) emptyOpenEl.focus()   // what had the focus is gone
    return
  }
  preview.scrollToLine(tab.topLine)
  if (!tabstripEl.contains(document.activeElement)) previewPaneEl.focus()
  if (painted) return
  painted = true
  // two frames: the document is on the screen by then
  requestAnimationFrame(() => requestAnimationFrame(() => api.painted()))
}

window.addEventListener('keydown', (event) => {
  const id = matchAccelerator(event)
  if (!id) return
  event.preventDefault()
  runCommand(id)
}, true)
emptyOpenEl.addEventListener('click', () => runCommand('file.open'))

api.onOpenDoc((doc) => files.openDocs([doc]))
api.onCloseRequested(() => api.closeWindow())
api.ready()
// Documents given on the command line arrive before this answer, so the empty screen does not flash first.
api.getSettings().then(() => { if (!store.active) showTab(null) })
