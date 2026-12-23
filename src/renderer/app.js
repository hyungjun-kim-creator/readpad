import './styles.css'
import { isEnabled, matchAccelerator, MENUS } from './commands.js'
import { createEditor } from './editor.js'
import { createFiles } from './files.js'
import { createMenubar } from './menubar.js'
import { createPreview } from './preview.js'
import { createTabStrip } from './tabstrip.js'
import { createTabStore, isDirty, tabTitles } from './tabs.js'

const { api } = window

// Documents may contain any id, so the program's own elements are looked up once, before anything is drawn.
const [menubarEl, switchEl, helpEl, workspaceEl, tabstripEl, editorPaneEl, previewPaneEl, previewEl, emptyOpenEl, statusbarEl] =
  ['menubar', 'mode-switch', 'help-dialog', 'workspace', 'tabstrip', 'editor-pane', 'preview-pane', 'preview', 'empty-open', 'statusbar']
    .map((id) => document.getElementById(id))

const store = createTabStore(refresh)
const files = createFiles({ store, ask: api.ask, status: showStatus })
const preview = createPreview(previewPaneEl, previewEl, { onLink: followLink, onScroll: scrollEditor })
const editor = createEditor(editorPaneEl, { onChange: textEdited, onScroll: scrollPreview })
const tabstrip = createTabStrip(tabstripEl, { store, onActivate: store.activate, onClose: files.closeTab })
const menubar = createMenubar(menubarEl, switchEl, {
  menus: MENUS,
  getContext,
  run: runCommand,
  getRecent: async () => (await api.getSettings()).recent,
  openRecent: async (path) => files.openDocs([await api.openPath(path)]),
  keepFocus,
})

const shortcuts = helpEl.querySelector('table')
for (const { label, accel } of MENUS.flatMap((menu) => menu.items)) {
  if (!accel) continue
  const row = shortcuts.insertRow()
  row.insertCell().textContent = label
  row.insertCell().textContent = accel
}
// The dialog gives the focus back itself, but what had it can have been hidden meanwhile by another document.
helpEl.addEventListener('close', () => {
  const el = document.activeElement
  // at this moment it can still be on the button of the closed dialog
  if (shownTab && (el === document.body || helpEl.contains(el))) focusDocument()
})

let shownTab = null
let shownText = null   // the active tab's text as shown, or as the editor reported it
let drawnPath = null   // pictures are looked up beside this file
let reportedDirty = false
let painted = false
let redrawTimer = null
let statusTimer

const commands = {
  'file.new': files.newFile,
  'file.open': files.openDialog,
  'file.save': () => files.saveTab(store.activeId),
  'file.saveAs': () => files.saveTabAs(store.activeId),
  'file.closeTab': () => files.closeTab(store.activeId),
  'file.quit': files.requestWindowClose,
  'view.nextTab': store.next,
  'view.prevTab': store.prev,
  'view.modeView': () => setMode('view'),
  'view.modeEdit': () => setMode('edit'),
  'view.toggleMode': () => setMode(store.active.mode === 'edit' ? 'view' : 'edit'),
  'edit.undo': () => editor.undo(),
  'edit.redo': () => editor.redo(),
  'edit.cut': () => api.edit('cut'),
  'edit.copy': () => api.edit('copy'),
  'edit.paste': () => api.edit('paste'),
  'help.shortcuts': () => helpEl.showModal(),
  'help.about': async () => files.tell(`mdfile ${(await api.appInfo()).version}`),
}

function getContext() {
  const tab = store.active
  const editing = tab?.mode === 'edit'
  return {
    hasTab: !!tab,
    mode: tab?.mode ?? null,
    dirty: !!tab && isDirty(tab),
    untitled: !!tab && tab.path === null,
    canUndo: editing && editor.canUndo(),
    canRedo: editing && editor.canRedo(),
  }
}

function runCommand(id) {
  if (isEnabled(id, getContext())) commands[id]?.()
}

function showStatus(text) {
  statusbarEl.textContent = text
  clearTimeout(statusTimer)
  statusTimer = setTimeout(() => { statusbarEl.textContent = '' }, 8000)
}

async function followLink(link, href) {
  if (link.type === 'external') api.openExternal(link.url)
  else if (link.type === 'anchor') goToId(link.id)
  else if (link.type === 'markdown') {
    const opened = await files.openLinked(store.active, link, href)
    if (opened && link.fragment) goToId(link.fragment)
  } else showStatus(`열 수 없는 링크입니다: ${href}`)
}

function goToId(id) {
  preview.scrollToId(id)
  scrollEditor()
}

function refresh() {
  // first, so that nothing that goes wrong while drawing can keep it from main
  const dirty = store.tabs.some(isDirty)
  if (dirty !== reportedDirty) api.setDirty(reportedDirty = dirty)

  const tab = store.active
  if (tab !== shownTab) menubar.close()   // it was opened for another document; first, so a tab gets the focus back before it is redrawn
  tabstrip.render()
  document.title = tab ? `${tabTitles(store.tabs)[store.tabs.indexOf(tab)]}${isDirty(tab) ? ' ●' : ''} - mdfile` : 'mdfile'
  if (tab !== shownTab) showTab(tab)
  else if (tab && tab.text !== shownText) showReloaded()
  else if (tab && tab.path !== drawnPath) redraw()
  menubar.refresh()
  files.checkConflict(tab)
}

// The preview follows the editor line by line, so in both modes it knows the position.
// Only at the end the two sides show different lines, and the editor's line counts.
function lineInView() {
  return shownTab.mode === 'edit' && preview.isSentToEnd() ? editor.getTopLine() : preview.getTopLine()
}

function rememberView(tab) {
  tab.endLine = lineInView()
  tab.topLine = preview.isSentToEnd() ? Infinity : tab.endLine
  if (tab.mode === 'edit') tab.editorState = editor.getState()
}

// The store has replaced the text and dropped the editor state.
function showReloaded() {
  const { activeElement } = document
  const inDocument = previewPaneEl.contains(activeElement) || !!activeElement?.closest('.cm-content')
  const atEnd = preview.isSentToEnd()
  shownTab.topLine = lineInView()
  shownText = shownTab.text
  drawPreview()
  showMode(inDocument)
  if (atEnd) scrollPreview()
}

function showTab(tab) {
  const leftTab = shownTab
  if (leftTab) rememberView(leftTab)
  shownTab = tab
  shownText = tab?.text
  drawPreview()
  if (!tab) {
    workspaceEl.dataset.mode = 'empty'
    if (leftTab) emptyOpenEl.focus()   // what had the focus is gone
    return
  }
  showMode()
  if (painted) return
  painted = true
  // two frames: the document is on the screen by then
  requestAnimationFrame(() => requestAnimationFrame(() => api.painted()))
}

function showMode(takeFocus = !tabstripEl.contains(document.activeElement)) {
  const { mode, text, topLine } = shownTab
  workspaceEl.dataset.mode = mode
  if (mode === 'edit') {
    const isNew = !shownTab.editorState
    editor.setState(shownTab.editorState ??= editor.newState(text))
    editor.scrollToLine(topLine)
    if (isNew) editor.bringCursorIntoView()
  }
  preview.scrollToLine(topLine)
  if (takeFocus) focusDocument()
}

function focusDocument() {
  if (shownTab.mode === 'edit') editor.focus()
  else previewPaneEl.focus()
}

// For the menus, which are about to take the focus from el: returns what gives it back.
function keepFocus(el) {
  const wasTab = tabstripEl.contains(el)   // asked now: a detached element is in neither place
  return () => {
    if (!el.isConnected) {
      // the tab strip and the preview are drawn anew when a document changes
      if (wasTab) tabstripEl.querySelector('[aria-selected=true]')?.focus()
      else if (shownTab) focusDocument()
    } else if (editorPaneEl.contains(el) && el.matches('.cm-content')) editor.focus()
    else el.focus({ preventScroll: true })
  }
}

function setMode(mode) {
  if (mode === shownTab.mode) return
  if (redrawTimer) redraw()
  rememberView(shownTab)
  shownTab.mode = mode
  menubar.refresh()   // the store does not hear of it
  showMode()
  if (mode === 'edit') editor.bringCursorIntoView()
}

function drawPreview() {
  clearTimeout(redrawTimer)
  redrawTimer = null
  drawnPath = shownTab?.path ?? null
  preview.render(shownTab?.text ?? '', drawnPath)
}

function redraw() {
  const line = preview.isSentToEnd() ? Infinity : preview.getTopLine()
  drawPreview()
  preview.scrollToLine(line)
}

function textEdited(text) {
  if (shownTab?.mode !== 'edit') return   // the editor is hidden and holds the text of an earlier tab
  shownText = text
  store.setText(shownTab.id, text)
  clearTimeout(redrawTimer)
  redrawTimer = setTimeout(redraw, 150)
}

function scrollEditor() {
  if (shownTab?.mode === 'edit') editor.scrollToLine(preview.getTopLine())
}

function scrollPreview() {
  if (shownTab?.mode !== 'edit') return
  // The same text is taller in the preview: at the end, show its end, or what is typed there stays out of sight.
  preview.scrollToLine(editor.isAtEnd() ? Infinity : editor.getTopLine())
}

window.addEventListener('keydown', (event) => {
  const id = matchAccelerator(event)
  if (!id) return
  event.preventDefault()
  if (!helpEl.open) runCommand(id)
}, true)

// Dropped files are not opened. Without this the editor would insert their text.
for (const type of ['dragover', 'drop']) {
  window.addEventListener(type, (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'none'
  }, true)
}

emptyOpenEl.addEventListener('click', () => runCommand('file.open'))

api.onOpenDoc((doc) => files.openDocs([doc]))
api.onFileEvent(files.handleFileEvent)
api.onWindowRestored(() => files.checkConflict(store.active))
api.onCloseRequested(files.requestWindowClose)
api.ready()
// Documents given on the command line arrive before this answer, so the empty screen does not flash first.
api.getSettings().then(() => { if (!store.active) showTab(null) })
