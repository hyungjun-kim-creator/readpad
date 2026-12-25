import { indentWithTab, redo, redoDepth, undo, undoDepth } from '@codemirror/commands'
import { markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { syntaxHighlighting } from '@codemirror/language'
import { getSearchQuery, openSearchPanel, search, SearchQuery, searchPanelOpen, setSearchQuery } from '@codemirror/search'
import { Compartment, EditorState, Prec } from '@codemirror/state'
import { Decoration, keymap } from '@codemirror/view'
import { classHighlighter } from '@lezer/highlight'
import { basicSetup, EditorView } from 'codemirror'
import { frontmatterEnd } from './markdown.js'

const PHRASES = {
  'Control character': '제어 문자',
  'Selection deleted': '선택한 글을 지웠습니다',
  'Folded lines': '접은 줄',
  'Unfolded lines': '펼친 줄',
  to: '~',
  'folded code': '접은 내용',
  unfold: '펼치기',
  'Go to line': '줄 번호로 이동',
  go: '이동',
  Find: '찾기',
  Replace: '바꾸기',
  next: '다음',
  previous: '이전',
  all: '모두 선택',
  'match case': '대소문자 구분',
  regexp: '정규식',
  'by word': '단어 단위',
  replace: '바꾸기',
  'replace all': '모두 바꾸기',
  close: '닫기',
  'current match': '현재 항목',
  'on line': '줄',
  'replaced match on line $': '$번째 줄에서 바꾸었습니다',
  'replaced $ matches': '$곳을 바꾸었습니다',
}

// Markdown takes the last lines of front matter for a heading. Its end is looked for once per change,
// and only the lines that are drawn get the class: there can be very many before the next ---.
const frontmatterLine = Decoration.line({ class: 'cm-frontmatter' })
const frontmatter = EditorView.decorations.compute(['doc'], ({ doc }) => {
  const end = frontmatterEnd(doc.iterLines()) + 1
  return ({ viewport }) => {
    const lines = []
    const last = Math.min(end, doc.lineAt(viewport.to).number)
    for (let n = doc.lineAt(viewport.from).number; n <= last; n++) lines.push(frontmatterLine.range(doc.line(n).from))
    return Decoration.set(lines)
  }
})

const textSize = new Compartment()

export function createEditor(parent, { onChange, onScroll }) {
  const extensions = [
    // typing ( or " must not add the closing one
    EditorState.languageData.of(() => [{ closeBrackets: { brackets: [] } }]),
    basicSetup,
    // not markdown(): it also closes HTML tags, suggests them while typing and rewrites pasted addresses
    markdownLanguage,
    Prec.high(keymap.of(markdownKeymap)),
    keymap.of([indentWithTab]),   // Esc and then Tab still leaves the editor
    syntaxHighlighting(classHighlighter),
    frontmatter,
    textSize.of([]),
    search({ top: true }),
    EditorView.lineWrapping,
    EditorState.phrases.of(PHRASES),
    EditorView.updateListener.of((update) => { if (update.docChanged) onChange(update.state.doc.toString()) }),
  ]
  const newState = (text) => EditorState.create({ doc: text, extensions })
  const view = new EditorView({ parent, state: newState('') })
  const { scrollDOM } = view

  // Where scrollToLine left the view. Its scroll event, and the corrections CodeMirror makes
  // when it measures the lines, stay on that line and are not reported.
  let sentLine = null

  // A block is one line, or several when some are folded away. The padding above belongs to the first one.
  function areaOf(block) {
    const { doc } = view.state
    const first = doc.lineAt(block.from).number - 1
    const padding = view.documentPadding.top
    const top = block.from === 0 ? 0 : padding + block.top
    return { first, count: doc.lineAt(block.to).number - first, top, height: padding + block.bottom - top }
  }

  // slack in pixels: positions are rounded to them
  function getTopLine(slack = 0) {
    const y = scrollDOM.scrollTop + slack
    const { first, count, top, height } = areaOf(view.lineBlockAtHeight(y - view.documentPadding.top))
    return first + count * Math.min((y - top) / height, 1)
  }

  // the last line is in view
  const isAtEnd = () => scrollDOM.scrollTop + scrollDOM.clientHeight >= scrollDOM.scrollHeight - view.documentPadding.bottom
  const panelField = (selector) => view.dom.querySelector(`.cm-search ${selector}`)
  const panel = () => view.dom.querySelector('.cm-search')

  function offsetOf(line) {
    const { doc } = view.state
    const { from } = doc.line(Math.min(Math.floor(line), doc.lines - 1) + 1)
    const { first, count, top, height } = areaOf(view.lineBlockAt(from))
    return top + height * Math.min((line - first) / count, 1)
  }

  scrollDOM.addEventListener('scroll', () => {
    if (sentLine !== null && Math.abs(offsetOf(sentLine) - scrollDOM.scrollTop) <= 1) return
    sentLine = null
    onScroll()
  })

  return {
    newState,
    setState(state) {
      view.setState(state)
      // The old position means nothing here; measuring the new lines around it makes CodeMirror chase it in circles.
      scrollDOM.scrollTop = 0
    },

    getState() {
      // ends an unfinished Korean syllable here, so that it does not go on in the next document
      if (view.composing) view.contentDOM.blur()
      return view.state
    },

    getTopLine,

    // Scrolls without a transaction, so an unfinished Korean syllable is left alone.
    scrollToLine(line) {
      // twice: lines never shown before have only an estimated height the first time
      for (let i = 0; i < 2; i++) {
        view.requestMeasure()
        view.lineBlockAtHeight(0)   // measures now instead of in the next frame
        scrollDOM.scrollTop = offsetOf(line)
      }
      sentLine = getTopLine()
      // CodeMirror notes the position on scroll events only, and on focus it leaves the top for the last one noted
      scrollDOM.dispatchEvent(new Event('scroll'))
    },

    // To be called when the text has another size. A text that does not fill the pane keeps its height,
    // and CodeMirror would go on with the old rows. It measures them again for a new theme, even an empty one.
    textResized: () => view.dispatch({ effects: textSize.reconfigure(EditorView.theme({})) }),

    // Typing must start where the reader is looking, not at an old place out of sight.
    bringCursorIntoView() {
      const pane = scrollDOM.getBoundingClientRect()
      const cursor = view.coordsAtPos(view.state.selection.main.head)
      if (cursor && cursor.top >= pane.top && cursor.bottom <= pane.bottom) return
      const rowHeight = view.defaultLineHeight
      const inView = (block) => {
        const y = view.documentTop + block.top
        return y >= pane.top - 1 && y + rowHeight <= pane.bottom
      }
      const line = view.viewportLineBlocks.find(inView)
      // inside a paragraph taller than the window no line starts in view: take a row
      const anchor = line?.from ?? view.posAtCoords({ x: pane.left, y: pane.top + rowHeight * 1.5 }, false)
      view.dispatch({ selection: { anchor } })
    },

    isAtEnd,
    canScroll: () => scrollDOM.scrollHeight > scrollDOM.clientHeight,
    // and not only because all of the text is
    isScrolledToEnd: () => scrollDOM.scrollTop > 0 && isAtEnd(),
    focus: () => view.focus(),
    undo: () => undo(view),
    redo: () => redo(view),
    canUndo: () => undoDepth(view.state) > 0,
    canRedo: () => redoDepth(view.state) > 0,
    openSearch: () => openSearchPanel(view),
    openReplace() {
      openSearchPanel(view)
      panelField('[name=replace]').select()
    },

    // The search panel is part of the state, and a reloaded text comes with a new one.
    saveSearch() {
      if (!searchPanelOpen(view.state)) return null
      const el = document.activeElement
      return {
        // from the fields: what is typed there may not have reached the state yet
        query: new SearchQuery({
          ...getSearchQuery(view.state),
          search: panelField('input[name=search]').value,
          replace: panelField('input[name=replace]').value,
        }),
        focus: panel().contains(el) && {
          selector: `${el.tagName}[name=${el.name}]`, start: el.selectionStart, end: el.selectionEnd,
        },
      }
    },

    restoreSearch({ query, focus }) {
      const held = document.activeElement
      const inside = parent.contains(held)
      // A panel drawn anew takes the focus. From outside the editor, as from a menu, it must not even
      // visit: the menu would take the field for the place to return to.
      parent.inert = !focus && !inside
      openSearchPanel(view)
      view.dispatch({ effects: setSearchQuery.of(query) })
      parent.inert = false
      if (focus) {
        const el = panelField(focus.selector)
        el.focus()
        if (focus.start != null) el.setSelectionRange(focus.start, focus.end)   // a button has none
      } else if (inside) held.focus()
    },

    // false: there is no search panel
    focusSearch() {
      const field = panelField('[name=search]')
      field?.focus()
      return !!field
    },
  }
}
