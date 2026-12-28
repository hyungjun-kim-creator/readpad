import './styles.css'
import { createBottombar } from './bottombar.js'
import { isEnabled, matchAccelerator, MENUS } from './commands.js'
import { createEditor } from './editor.js'
import { createFiles } from './files.js'
import { createFindbar } from './findbar.js'
import { createMenubar } from './menubar.js'
import { createPreview } from './preview.js'
import { createRecentList } from './recent.js'
import { createTabStrip } from './tabstrip.js'
import { createTabStore, isDirty, tabTitles } from './tabs.js'
import { activeHeading, createToc } from './toc.js'
import { stepZoom } from './zoom.js'

const { api } = window
const SLACK = 2   // pixels: a heading at the very top counts, though positions are rounded
// shortcut: one notch of a wheel is 33 to 100 and a move on a touchpad 1 to 20, until a wheel turns in smaller notches
const WHEEL_STEP = 30

// Documents may contain any id, so the program's own elements are looked up once, before anything is drawn.
const [menubarEl, switchEl, helpEl, workspaceEl, tabstripEl, tocEl, editorPaneEl, previewPaneEl, previewEl, emptyOpenEl, emptyNewEl, emptyRecentEl, findbarEl, statusbarEl, bottombarEl] =
  ['menubar', 'mode-switch', 'help-dialog', 'workspace', 'tabstrip', 'toc', 'editor-pane', 'preview-pane', 'preview', 'empty-open', 'empty-new', 'empty-recent', 'findbar', 'statusbar', 'bottombar']
    .map((id) => document.getElementById(id))

const store = createTabStore(refresh)
const files = createFiles({ store, ask: api.ask, status: showStatus })
const preview = createPreview(previewPaneEl, previewEl, { onLink: followLink, onScroll: previewScrolled })
const toc = createToc(tocEl, { onJump: (heading) => jumped(preview.scrollToHeading(heading.id, coveredRoom())) })
const findbar = createFindbar(findbarEl, previewEl, {
  reveal: (range) => preview.showRange(range, findbarEl.getBoundingClientRect()),
  onClose: () => shownTab && focusDocument(),
})
const editor = createEditor(editorPaneEl, { onChange: textEdited, onScroll: editorScrolled })
const tabstrip = createTabStrip(tabstripEl, { store, onActivate: store.activate, onClose: files.closeTab })
const getRecent = async () => (await api.getSettings()).recent
const openRecent = async (path) => {
  files.openDocs([await api.openPath(path)])
  if (!store.active) recent.refresh()   // a file that is gone has left the list on the screen
}
const recent = createRecentList(emptyRecentEl, { getRecent, openRecent })
const menubar = createMenubar(menubarEl, switchEl, {
  menus: MENUS,
  getContext,
  run: runCommand,
  getRecent,
  openRecent,
  keepFocus,
})

const bottombar = createBottombar(bottombarEl, { getContext, run: runCommand })

const shortcuts = helpEl.querySelector('.groups')
for (const menu of MENUS) {
  const keyed = menu.items.filter((item) => item.accel)
  if (!keyed.length) continue
  const group = shortcuts.appendChild(document.createElement('section'))
  group.appendChild(document.createElement('h3')).textContent = menu.label
  const table = group.appendChild(document.createElement('table'))
  for (const { label, accel } of keyed) {
    const row = table.insertRow()
    row.insertCell().textContent = label
    row.insertCell().textContent = accel
  }
}
// The dialog gives the focus back itself, but what had it can have been hidden meanwhile by another document.
helpEl.addEventListener('close', () => {
  const el = document.activeElement
  // at this moment it can still be on the button of the closed dialog
  if (!shownTab || !(el === document.body || helpEl.contains(el))) return
  // a search field that had the focus is gone after a reload: typing must not move on to the text
  if (!(shownTab.mode === 'edit' && editor.focusSearch())) focusDocument()
})

let shownTab = null
let shownText = null   // the active tab's text as shown, or as the editor reported it
let drawnPath = null   // pictures are looked up beside this file
let reportedDirty = false
let painted = false
let redrawTimer = null
let statusTimer
let headings = []      // of the document in the preview
let tocVisible = true
let zoom = 1
let wheeled = 0        // with Ctrl, since the last step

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
  'edit.find': () => (store.active.mode === 'edit' ? editor.openSearch() : findbar.open()),
  'edit.replace': () => editor.openReplace(),
  'view.toggleToc': toggleToc,
  'view.zoomIn': () => setZoom(stepZoom(zoom, 1)),
  'view.zoomOut': () => setZoom(stepZoom(zoom, -1)),
  'view.zoomReset': () => setZoom(1),
  'help.shortcuts': () => helpEl.showModal(),
  'help.about': async () => files.tell(`Readpad ${(await api.appInfo()).version}`),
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
    tocVisible,
    zoom,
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

function showToc(visible) {
  tocVisible = visible
  tocEl.hidden = !visible
}

function toggleToc() {
  const at = position()
  const hadFocus = tocEl.contains(document.activeElement)
  showToc(!tocVisible)
  restore(at)
  if (hadFocus && !tocVisible) focusDocument()
  api.patchSettings({ tocVisible })
}

function showZoom(factor) {
  zoom = factor
  document.documentElement.style.setProperty('--zoom', zoom)
  bottombar.render(store.active?.path ?? null)
}

function setZoom(next) {
  if (next === zoom) return
  const at = position()
  // A heading that was jumped to is sent below the open find bar again: zooming out would slide it underneath.
  const held = at && coveredRoom() && at.preview !== Infinity && preview.shows(shownTab.chosen) ? shownTab.chosen : null
  showZoom(next)
  editor.textResized()
  restore(at)
  if (held) {
    preview.scrollToHeading(held, coveredRoom())
    markHeading()
  }
  api.patchSettings({ zoom })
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
  jumped(preview.scrollToId(id, coveredRoom()))
}

// The height at the top of the preview that the find bar takes. Closed, it has no place, and the result is 0.
function coveredRoom() {
  return Math.max(findbarEl.getBoundingClientRect().bottom + 8 - previewPaneEl.getBoundingClientRect().top, 0)
}

// A tab keeps the heading it jumped to (chosen), current until the user scrolls,
// and which side the user scrolled last (editorLeads).
function setLead(chosen, editorLeads) {
  if (shownTab) Object.assign(shownTab, { chosen, editorLeads })
}

function jumped(id) {
  setLead(id, false)
  scrollEditor()
}

// both are called for the user's scrolling only
function previewScrolled() {
  setLead(null, false)
  scrollEditor()
}

function editorScrolled() {
  if (shownTab?.mode !== 'edit') return
  setLead(null, true)
  scrollPreview()
}

function refresh() {
  // first, so that nothing that goes wrong while drawing can keep it from main
  const dirty = store.tabs.some(isDirty)
  if (dirty !== reportedDirty) api.setDirty(reportedDirty = dirty)

  const tab = store.active
  if (tab !== shownTab) menubar.close()   // it was opened for another document; first, so a tab gets the focus back before it is redrawn
  tabstrip.render()
  document.title = tab ? `${tabTitles(store.tabs)[store.tabs.indexOf(tab)]}${isDirty(tab) ? ' ●' : ''} - Readpad` : 'Readpad'
  bottombar.render(tab?.path ?? null)   // with the title, so that both name the same document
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

// What a change of the text width, which wraps the lines anew, has to bring back. Each side keeps
// its own place, as they do not always show the same lines. An end stays an end, unless all is in view.
function position() {
  if (!shownTab) return null
  return {
    preview: preview.isSentToEnd() && preview.isAtEnd() ? Infinity : preview.getTopLine(),
    holdEnd: !shownTab.chosen && preview.isReaderAtEnd(),
    editor: shownTab.mode === 'edit' ? (editor.isScrolledToEnd() ? Infinity : editor.getTopLine()) : null,
  }
}

function restore(at) {
  if (!at) return
  if (shownTab.mode === 'edit' && at.editor !== null) editor.scrollToLine(at.editor)
  if (at.holdEnd) preview.holdEnd()
  else preview.scrollToLine(at.preview)
  markHeading()
}

function markHeading() {
  if (shownTab && headings.length) toc.setActive(currentHeading())
}

function currentHeading() {
  // not the jumped one once it is out of view, as after a reload
  if (preview.shows(shownTab.chosen)) return shownTab.chosen
  // The side that follows can be at its end early, being the shorter one. An editor with nothing to scroll leads nothing.
  const byEditor = shownTab.editorLeads && editor.canScroll()
  if (byEditor ? editor.isScrolledToEnd() : preview.isAtEnd()) return headings.at(-1).id
  return byEditor ? activeHeading(headings, editor.getTopLine(SLACK)) : preview.headingAtTop(coveredRoom() + SLACK)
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
  const inToc = tocEl.contains(activeElement)
  const search = shownTab.mode === 'edit' ? editor.saveSearch() : null
  const atEnd = preview.isSentToEnd()
  shownTab.topLine = lineInView()
  shownText = shownTab.text
  drawPreview()
  // The focused item went with its heading: to the preview, where typing changes nothing.
  if (inToc && document.activeElement === document.body) previewPaneEl.focus()
  showMode(inDocument)
  if (search) editor.restoreSearch(search)
  if (atEnd) scrollPreview()
}

function showTab(tab) {
  const leftTab = shownTab
  if (leftTab) rememberView(leftTab)
  shownTab = tab
  shownText = tab?.text
  findbar.forget()
  drawPreview()
  if (!tab) {
    workspaceEl.dataset.mode = 'empty'
    findbar.close()
    recent.refresh()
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
  const held = document.activeElement
  workspaceEl.dataset.mode = mode
  if (mode === 'view') shownTab.editorLeads = false
  if (mode === 'edit') {
    const isNew = !shownTab.editorState
    editor.setState(shownTab.editorState ??= editor.newState(text))
    editor.scrollToLine(topLine)
    if (isNew) editor.bringCursorIntoView()
  }
  preview.scrollToLine(topLine)
  markHeading()
  if (mode === 'edit') findbar.close()
  else findbar.refresh()
  if (takeFocus) focusDocument()
  // a search panel of the editor grabs the focus when it is drawn again
  else if (editorPaneEl.contains(document.activeElement)) held.focus()
}

function focusDocument() {
  if (shownTab.mode === 'edit') editor.focus()
  else previewPaneEl.focus()
}

// For the menus, which are about to take the focus from el: returns what gives it back.
function keepFocus(el) {
  // asked now: a detached element is in none of these places
  const wasTab = tabstripEl.contains(el)
  const wasToc = tocEl.contains(el)
  const wasField = editorPaneEl.contains(el) && el.name   // of the editor's search panel
  return () => {
    if (!el.isConnected) {
      // the tab strip and the preview are drawn anew when a document changes
      if (wasTab) tabstripEl.querySelector('[aria-selected=true]')?.focus()
      else if (wasToc) previewPaneEl.focus()
      else if (wasField) editorPaneEl.querySelector(`${el.tagName}[name=${el.name}]`)?.focus()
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
  headings = preview.render(shownTab?.text ?? '', drawnPath)
  toc.update(headings)
}

function redraw() {
  const line = preview.isSentToEnd() ? Infinity : preview.getTopLine()
  drawPreview()
  preview.scrollToLine(line)
  markHeading()
  findbar.refresh()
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
  markHeading()
}

function scrollPreview() {
  if (shownTab?.mode !== 'edit') return
  // The same text is taller in the preview: at the end, show its end, or what is typed there stays out of sight.
  preview.scrollToLine(editor.isAtEnd() ? Infinity : editor.getTopLine())
  markHeading()
}

window.addEventListener('keydown', (event) => {
  const id = matchAccelerator(event)
  if (!id) return
  event.preventDefault()
  if (!helpEl.open) runCommand(id)
}, true)

// first of all, or the tab strip would scroll as well
window.addEventListener('wheel', (event) => {
  if (!event.ctrlKey) return
  event.preventDefault()
  event.stopPropagation()
  if (wheeled * event.deltaY < 0) wheeled = 0   // turned back: what is left must not swallow the next notch
  wheeled += event.deltaY
  if (Math.abs(wheeled) < WHEEL_STEP) return
  if (!helpEl.open) runCommand(wheeled < 0 ? 'view.zoomIn' : 'view.zoomOut')
  wheeled = 0
}, { capture: true, passive: false })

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
emptyNewEl.addEventListener('click', () => runCommand('file.new'))
// a click on the message would take the focus from the document
statusbarEl.addEventListener('mousedown', (event) => event.preventDefault())

api.onOpenDoc((doc) => files.openDocs([doc]))
api.onFileEvent(files.handleFileEvent)
api.onWindowRestored(() => files.checkConflict(store.active))
api.onTitleMouseDown(menubar.close)
api.onCloseRequested(files.requestWindowClose)
// Asked before ready(), so the answer is here before the first document: the panel does not vanish, nor the text change its size, under the reader.
api.getSettings().then((settings) => {
  showToc(settings.tocVisible)
  showZoom(settings.zoom)
})
api.ready()
// Documents given on the command line arrive before this answer, so the empty screen does not flash first.
api.getSettings().then(() => { if (!store.active) showTab(null) })
