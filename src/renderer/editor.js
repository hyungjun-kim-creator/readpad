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

  // The line where scrollToLine left the view. Its scroll event, and the small corrections
  // CodeMirror makes when it measures the lines, stay on that line and are not reported.
  let sentLine = null

  // A block is one line, or several when some are folded away.
  function linesOf(block) {
    const { doc } = view.state
    const first = doc.lineAt(block.from).number - 1
    return { first, count: doc.lineAt(block.to).number - first }
  }

  function getTopLine() {
    const y = scrollDOM.scrollTop - view.documentPadding.top
    const block = view.lineBlockAtHeight(y)
    const { first, count } = linesOf(block)
    return first + count * Math.min(Math.max((y - block.top) / block.height, 0), 1)
  }

  scrollDOM.addEventListener('scroll', () => {
    if (sentLine !== null && Math.abs(getTopLine() - sentLine) < 0.05) return
    sentLine = null
    onScroll()
  })

  return {
    newState,
    setState: (state) => view.setState(state),

    getState() {
      // ends an unfinished Korean syllable here, so that it does not go on in the next document
      if (view.composing) view.contentDOM.blur()
      return view.state
    },

    getText,
    getTopLine,

    // Scrolls without a transaction, so an unfinished Korean syllable is left alone.
    scrollToLine(line) {
      const { doc } = view.state
      const { from } = doc.line(Math.min(Math.floor(line), doc.lines - 1) + 1)
      // twice: lines never shown before have only an estimated height the first time
      for (let i = 0; i < 2; i++) {
        view.requestMeasure()
        view.lineBlockAtHeight(0)   // measures now instead of in the next frame
        const block = view.lineBlockAt(from)
        const { first, count } = linesOf(block)
        const top = view.documentPadding.top + block.top + block.height * Math.min((line - first) / count, 1)
        scrollDOM.scrollTop = line > 0 ? top : 0
      }
      sentLine = getTopLine()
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
