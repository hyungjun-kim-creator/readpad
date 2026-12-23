import { redo, redoDepth, undo, undoDepth } from '@codemirror/commands'
import { markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown'
import { syntaxHighlighting } from '@codemirror/language'
import { openSearchPanel } from '@codemirror/search'
import { EditorState, Prec } from '@codemirror/state'
import { keymap } from '@codemirror/view'
import { classHighlighter } from '@lezer/highlight'
import { basicSetup, EditorView } from 'codemirror'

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

export function createEditor(parent, { onChange, onScroll }) {
  const extensions = [
    // typing ( or " must not add the closing one
    EditorState.languageData.of(() => [{ closeBrackets: { brackets: [] } }]),
    basicSetup,
    // not markdown(): it also closes HTML tags, suggests them while typing and rewrites pasted addresses
    markdownLanguage,
    Prec.high(keymap.of(markdownKeymap)),
    syntaxHighlighting(classHighlighter),
    EditorView.lineWrapping,
    EditorState.phrases.of(PHRASES),
    EditorView.updateListener.of((update) => { if (update.docChanged) onChange(getText()) }),
  ]
  const newState = (text) => EditorState.create({ doc: text, extensions })
  const view = new EditorView({ parent, state: newState('') })
  const { scrollDOM } = view
  const getText = () => view.state.doc.toString()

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

  function getTopLine() {
    const { first, count, top, height } = areaOf(view.lineBlockAtHeight(scrollDOM.scrollTop - view.documentPadding.top))
    return first + count * Math.min((scrollDOM.scrollTop - top) / height, 1)
  }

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

    getText,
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

    // the last line is in view
    isAtEnd: () => scrollDOM.scrollTop + scrollDOM.clientHeight >= scrollDOM.scrollHeight - view.documentPadding.bottom,
    focus: () => view.focus(),
    undo: () => undo(view),
    redo: () => redo(view),
    canUndo: () => undoDepth(view.state) > 0,
    canRedo: () => redoDepth(view.state) > 0,
    openSearch: () => openSearchPanel(view),
    openReplace() {
      openSearchPanel(view)
      view.dom.querySelector('.cm-search [name=replace]').select()
    },
  }
}
