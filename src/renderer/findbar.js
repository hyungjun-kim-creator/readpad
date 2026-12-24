const SPECIAL = /[.*+?^${}()|[\]\\]/g
// A match does not reach over the edge of these. All other elements are part of the text around them.
const BLOCKS = new Set(('ADDRESS ARTICLE ASIDE BLOCKQUOTE CAPTION CENTER DD DETAILS DIALOG DIR DIV DL DT FIELDSET FIGCAPTION FIGURE FOOTER ' +
  'H1 H2 H3 H4 H5 H6 HEADER HGROUP HR LEGEND LI MAIN MENU NAV OL P PRE SECTION SUMMARY TABLE TBODY TD TFOOT TH THEAD TR UL').split(' '))

export function findMatches(root, query) {
  const ranges = []
  if (!query) return ranges
  const literal = query.replace(SPECIAL, '\\$&')
  const inCode = new RegExp(literal, 'giu')
  // outside code any number of spaces and line breaks shows as one space
  const inText = new RegExp(literal.replace(/\s+/g, '\\s+'), 'giu')

  // a run: text nodes of one block that follow each other
  let block = null
  let pieces = []   // {node, at: where it starts in text}
  let text = ''

  function searchRun() {
    let i = 0
    // positions only go up. One in a <br>, which has no text node, becomes the end of the text before it.
    const pieceAt = (position) => {
      while (pieces[i + 1]?.at <= position) i++
      return pieces[i]
    }
    const offsetIn = ({ node, at }, position) => Math.min(position - at, node.length)
    if (text) {
      for (const { index, 0: found } of text.matchAll(block.closest('pre') ? inCode : inText)) {
        const range = root.ownerDocument.createRange()
        const end = index + found.length
        const first = pieceAt(index)
        range.setStart(first.node, offsetIn(first, index))
        const last = pieceAt(end - 1)
        range.setEnd(last.node, offsetIn(last, end))
        ranges.push(range)
      }
    }
    pieces = []
    text = ''
  }

  const walker = root.ownerDocument.createTreeWalker(root, 5)   // elements and text nodes
  for (let node; (node = walker.nextNode());) {
    if (node.nodeType === 1) {
      if (BLOCKS.has(node.tagName)) searchRun()
      else if (node.tagName === 'BR' && text) text += '\n'
      continue
    }
    const parent = node.parentElement
    if (parent.closest('[hidden]')) continue
    let own = parent
    while (own !== root && !BLOCKS.has(own.tagName)) own = own.parentElement
    if (own !== block) {
      searchRun()
      block = own
    }
    pieces.push({ node, at: text.length })
    text += node.data
  }
  searchRun()
  return ranges
}

// The floating bar that searches root, which fills its scrolling parent.
export function createFindbar(el, root, { reveal, onClose }) {
  const create = (tag, props) => Object.assign(document.createElement(tag), props)
  const input = create('input', { type: 'text', ariaLabel: '찾기', placeholder: '찾기', spellcheck: false })
  const count = create('span', { className: 'find-count', ariaLive: 'polite' })
  const button = (textContent, onclick) => create('button', { type: 'button', textContent, onclick })
  el.append(input, count, button('이전', () => step(-1)), button('다음', () => step(1)), button('닫기', close))

  const pane = root.parentElement
  let ranges = []
  let index = 0
  // What is typed is looked for from one place, or each letter would move on from where the last one led:
  // from the match the user went to (mark), or else from the height `from` in the document.
  let mark = null
  let from = 0
  let left = null   // the scroll position the search left the view at
  let last = null   // the last current match; kept while there is none

  function showCurrent() {
    // one by one: thousands of arguments would overflow the call
    const current = new Highlight()
    if (ranges[index]) current.add(ranges[index])
    current.priority = 1
    CSS.highlights.set('find-current', current)
    last = ranges[index] ?? last
    count.textContent = `${ranges.length ? index + 1 : 0}/${ranges.length}`
  }

  // not one in text that is gone: its rectangle is all zeros
  function inView(range) {
    const box = range?.getBoundingClientRect()
    const { top, bottom } = pane.getBoundingClientRect()
    return box?.bottom > top && box.top < bottom
  }

  // starts below the bar, or is in view beside it
  function isClear(range) {
    const box = range.getBoundingClientRect()
    const bar = el.getBoundingClientRect()
    return box.top >= bar.bottom || (inView(range) && (box.right <= bar.left || box.left >= bar.right))
  }

  // the first match that reaches below y, a height in the window
  const firstBelow = (y) => Math.max(ranges.findIndex((r) => r.getBoundingClientRect().bottom > y), 0)

  function search() {
    ranges = findMatches(root, input.value)
    const all = new Highlight()
    for (const range of ranges) all.add(range)
    CSS.highlights.set('find', all)
  }

  function show() {
    if (ranges[index]) reveal(ranges[index])
    left = pane.scrollTop
  }

  function step(delta) {
    if (!ranges.length) return
    index = (index + delta + ranges.length) % ranges.length
    showCurrent()
    mark = ranges[index]
    show()
  }

  function find() {
    // The user has scrolled, or the document is drawn anew: go on from the current match
    // if it is in view, or else from the top of the view.
    if (pane.scrollTop !== left) {
      mark = inView(last) ? last : null
      from = pane.scrollTop
    }
    search()
    index = mark
      ? Math.max(ranges.findIndex((r) => r.compareBoundaryPoints(Range.START_TO_START, mark) >= 0), 0)
      : firstBelow(pane.getBoundingClientRect().top - pane.scrollTop + from)
    showCurrent()
    show()
  }

  function close() {
    if (el.hidden) return
    const hadFocus = el.contains(document.activeElement)
    el.hidden = true
    ranges = []
    CSS.highlights.delete('find')
    CSS.highlights.delete('find-current')
    if (hadFocus) onClose()
  }

  input.addEventListener('input', find)
  // only the field takes the focus from the document
  el.addEventListener('mousedown', (event) => { if (event.target !== input) event.preventDefault() })
  window.addEventListener('keydown', (event) => {
    if (el.hidden || event.isComposing || document.querySelector('dialog:modal')) return
    if (event.key === 'Escape') close()
    else if (event.key === 'Enter' && event.target === input) step(event.shiftKey ? -1 : 1)
    else return
    event.preventDefault()
  })

  return {
    open() {
      el.hidden = false
      input.select()   // focuses it too
      find()
    },
    close,
    // another document: its current match is not the one with the same number
    forget() { index = -1 },
    // After the preview was drawn anew: the current match stays if it can be seen.
    // The view does not move here, so another one must not lie under the bar.
    refresh() {
      left = null   // the mark may be gone with the old text
      if (el.hidden) return
      search()
      count.textContent = `${ranges.length}/${ranges.length}`   // the bar at its widest
      if (!inView(ranges[index]) || !isClear(ranges[index])) index = Math.max(ranges.findIndex(isClear), 0)
      showCurrent()
    },
  }
}
