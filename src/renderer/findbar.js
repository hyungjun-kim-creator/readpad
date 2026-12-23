const SPECIAL = /[.*+?^${}()|[\]\\]/g

// shortcut: 글자 노드 단위로만 찾음, 경계를 넘는 검색이 필요해지면 노드를 이어 붙여 찾도록 바꿀 것
export function findMatches(root, query) {
  const ranges = []
  if (!query) return ranges
  const pattern = new RegExp(query.replace(SPECIAL, '\\$&'), 'giu')
  const walker = root.ownerDocument.createTreeWalker(root, 4)   // text nodes
  for (let node; (node = walker.nextNode());) {
    if (node.parentElement.closest('[hidden]')) continue
    // outside code a line break of the source shows as a space
    const text = node.parentElement.closest('pre') ? node.data : node.data.replaceAll('\n', ' ')
    for (const { index, 0: found } of text.matchAll(pattern)) {
      const range = root.ownerDocument.createRange()
      range.setStart(node, index)
      range.setEnd(node, index + found.length)
      ranges.push(range)
    }
  }
  return ranges
}

// The bar at the bottom that searches root, which fills its scrolling parent.
export function createFindbar(el, root, { reveal, onClose }) {
  const create = (tag, props) => Object.assign(document.createElement(tag), props)
  const input = create('input', { type: 'text', ariaLabel: '찾기', placeholder: '찾기', spellcheck: false })
  const count = create('span', { className: 'find-count', ariaLive: 'polite' })
  const button = (textContent, onclick) => create('button', { type: 'button', textContent, onclick })
  el.append(input, count, button('이전', () => step(-1)), button('다음', () => step(1)), button('닫기', close))

  let ranges = []
  let index = 0

  function showCurrent() {
    // one by one: thousands of arguments would overflow the call
    const current = new Highlight()
    if (ranges[index]) current.add(ranges[index])
    current.priority = 1
    CSS.highlights.set('find-current', current)
    count.textContent = `${ranges.length ? index + 1 : 0}/${ranges.length}`
  }

  // keep: the current match stays if it is in view. Otherwise it is the first one from the top of the view on.
  function search(keep) {
    ranges = findMatches(root, input.value)
    const all = new Highlight()
    for (const range of ranges) all.add(range)
    CSS.highlights.set('find', all)
    const { top, bottom } = root.parentElement.getBoundingClientRect()
    const box = keep && ranges[index]?.getBoundingClientRect()
    if (!(box && box.bottom > top && box.top < bottom)) {
      index = Math.max(ranges.findIndex((r) => r.getBoundingClientRect().bottom > top), 0)
    }
    showCurrent()
  }

  function step(delta) {
    if (!ranges.length) return
    index = (index + delta + ranges.length) % ranges.length
    showCurrent()
    reveal(ranges[index])
  }

  function find() {
    search(false)
    if (ranges[index]) reveal(ranges[index])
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
    // after the preview was drawn anew
    refresh() {
      if (!el.hidden) search(true)
    },
  }
}
