import { renderMarkdown } from './markdown.js'
import { classifyLink, resolveImageSrc } from './links.js'
import { lineToOffset, offsetToLine } from './sync.js'

export function createPreview(paneEl, articleEl, { onLink, onScroll }) {
  let lineCount = 0
  // Where the view was last sent: {line}, {el} with room above it, or the {end}. Images that load later change the layout,
  // so the view is sent there again until the user scrolls.
  let target = null
  let sentTo = 0
  let headingEls = []   // {id, el} of the headings of the list, in document order

  const offsetOf = (el) => el.getBoundingClientRect().top - paneEl.getBoundingClientRect().top + paneEl.scrollTop

  function anchors() {
    const points = [{ line: 0, top: 0 }]
    for (const el of articleEl.querySelectorAll('[data-line]')) {
      const line = Number(el.dataset.line)
      // the document's own HTML may contain data-line too
      if (!Number.isInteger(line) || line < points.at(-1).line || line >= lineCount) continue
      if (el.checkVisibility()) points.push({ line, top: offsetOf(el) })   // not inside a closed <details>
    }
    return [...points, { line: lineCount, top: paneEl.scrollHeight }]
  }

  // a closed <details> around el would keep it out of sight
  function unfold(el) {
    for (let box = el.closest('details'); box; box = box.parentElement.closest('details')) box.open = true
  }

  function jumpTo(el, room) {
    if (!el) return null
    unfold(el)
    setTarget({ el, room })
    return headingEls.find((h) => h.el === el)?.id ?? null
  }

  function setTarget(next) {
    target = next
    // the browser's own correction would hold on to whatever is at the top now
    paneEl.style.overflowAnchor = target ? 'none' : ''
    applyTarget()
  }

  // the last of the document is in view, and not only because all of it is
  const isAtEnd = () => paneEl.scrollTop > 0 && paneEl.scrollTop + paneEl.clientHeight >= paneEl.scrollHeight - 2

  function targetTop() {
    if (target.end) return paneEl.scrollHeight
    return target.el ? offsetOf(target.el) - target.room : lineToOffset(anchors(), target.line)
  }

  function applyTarget() {
    if (!target) return
    paneEl.scrollTop = targetTop()
    sentTo = paneEl.scrollTop
  }

  function dropTargetIfScrolled() {
    if (target && Math.abs(paneEl.scrollTop - sentTo) > 1) setTarget(null)
  }

  paneEl.addEventListener('scroll', () => {
    dropTargetIfScrolled()
    if (!target) onScroll()
  })
  new ResizeObserver(applyTarget).observe(articleEl)

  articleEl.addEventListener('click', (event) => {
    setTarget(null)   // opening a <details> must not move the view
    const href = event.target.closest('[href]')?.getAttribute('href').trim()
    if (href === undefined) return
    event.preventDefault()
    onLink(classifyLink(href), href)
  })

  return {
    render(text, docPath) {
      const { html, headings } = renderMarkdown(text)
      // Nothing loads inside a template, so no address is requested before it has been checked.
      // srcset, poster and svg, which also load files, are removed by the sanitizer.
      const template = document.createElement('template')
      template.innerHTML = html
      for (const el of template.content.querySelectorAll('[src]')) {
        const src = resolveImageSrc(el.getAttribute('src'), docPath)
        if (src) el.setAttribute('src', src)
        else el.removeAttribute('src')
      }
      setTarget(null)
      articleEl.replaceChildren(template.content)
      lineCount = text.split('\n').length
      // by line and id: the document's own HTML may have the same id higher up
      const found = new Map([...articleEl.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((el) => [`${el.dataset.line} ${el.id}`, el]))
      headingEls = headings.flatMap(({ line, id }) => {
        const el = found.get(`${line} ${id}`)
        return el ? [{ id, el }] : []
      })
      return headings
    },

    getTopLine() {
      dropTargetIfScrolled()   // the scroll event may still be on its way
      if (Number.isFinite(target?.line)) return target.line
      // zoomed out until all is in view: the end is to be there again when that is undone
      if (target?.end && paneEl.scrollHeight <= paneEl.clientHeight) return lineCount
      return offsetToLine(anchors(), target?.el ? targetTop() : paneEl.scrollTop)
    },

    // scrollToLine(Infinity) still holds
    isSentToEnd() {
      dropTargetIfScrolled()
      return target?.line === Infinity
    },

    isAtEnd,

    // Scrolled there by hand, or held there. A line sent to the top that is only too near to the end to get there is not.
    isReaderAtEnd() {
      dropTargetIfScrolled()
      return isAtEnd() && (!target || target.end || targetTop() <= paneEl.scrollTop + 2)
    },

    // The last heading at or above the top of the view, slack in pixels. This runs on every scroll,
    // so only the few headings of a binary search are measured.
    headingAtTop(slack) {
      const limit = paneEl.getBoundingClientRect().top + slack
      let low = 0
      let high = headingEls.length   // the first one below the limit
      while (low < high) {
        const mid = (low + high) >> 1
        let box = headingEls[mid].el
        while (!box.checkVisibility()) box = box.parentElement   // in a closed <details>: where that one is
        if (box.getBoundingClientRect().top <= limit) low = mid + 1
        else high = mid
      }
      let i = Math.max(low - 1, 0)
      while (i > 0 && !headingEls[i].el.checkVisibility()) i--
      return headingEls[i]?.id ?? null
    },

    // some of this heading of the list is in view
    shows(id) {
      const el = headingEls.find((h) => h.id === id)?.el
      if (!el?.checkVisibility()) return false   // in a closed <details>
      const box = el.getBoundingClientRect()
      const pane = paneEl.getBoundingClientRect()
      return box.bottom > pane.top && box.top < pane.bottom
    },

    scrollToLine(line) { setTarget({ line }) },

    // Only for a new size of the text: isSentToEnd() stays false, so another text or mode goes on from the line in view.
    holdEnd() { setTarget({ end: true }) },

    // Both jumps leave room pixels free above, and return the id of the heading they went to, if it is one of the list.
    scrollToHeading(id, room) {
      return jumpTo(headingEls.find((h) => h.id === id)?.el, room)
    },

    scrollToId(id, room) {
      const name = `"${CSS.escape(id)}"`
      return jumpTo(articleEl.querySelector(`[id=${name}], a[name=${name}]`), room)
    },

    // Scrolls only if the range, a match of the search, is out of view or under cover.
    showRange(range, cover) {
      const start = range.startContainer.parentElement
      if (!start.checkVisibility()) {
        setTarget(null)   // the text that comes out must not move the view
        unfold(start)
      }
      // wide code and tables scroll sideways by themselves; first, as that can bring the range under cover
      for (let el = start; el !== paneEl; el = el.parentElement) {
        if (el.scrollWidth <= el.clientWidth) continue
        const box = el.getBoundingClientRect()
        const { left, right } = range.getBoundingClientRect()
        if (left < box.left || right > box.right) el.scrollLeft += (left - box.left) / el.currentCSSZoom - el.clientWidth / 2
      }
      const pane = paneEl.getBoundingClientRect()
      const { top, bottom, left, right } = range.getBoundingClientRect()
      const covered = top < cover?.bottom && bottom > cover.top && left < cover.right && right > cover.left
      if (top >= pane.top && bottom <= pane.bottom && !covered) return
      setTarget(null)
      // a third down the pane, but not behind cover in a low window
      paneEl.scrollTop += top - Math.max(pane.top + paneEl.clientHeight / 3, (cover?.bottom ?? 0) + 8)
    },
  }
}
