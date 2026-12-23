import { renderMarkdown } from './markdown.js'
import { classifyLink, resolveImageSrc } from './links.js'
import { lineToOffset, offsetToLine } from './sync.js'

export function createPreview(paneEl, articleEl, { onLink, onScroll }) {
  let lineCount = 0
  // Where the view was last sent: {line} or {el}. Images that load later change the layout,
  // so the view is sent there again until the user scrolls.
  let target = null
  let sentTo = 0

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

  function setTarget(next) {
    target = next
    // the browser's own correction would hold on to whatever is at the top now
    paneEl.style.overflowAnchor = target ? 'none' : ''
    applyTarget()
  }

  function applyTarget() {
    if (!target) return
    paneEl.scrollTop = target.el ? offsetOf(target.el) : lineToOffset(anchors(), target.line)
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
      return headings
    },

    getTopLine() {
      dropTargetIfScrolled()   // the scroll event may still be on its way
      if (Number.isFinite(target?.line)) return target.line
      return offsetToLine(anchors(), target?.el ? offsetOf(target.el) : paneEl.scrollTop)
    },

    // scrollToLine(Infinity) still holds
    isSentToEnd() {
      dropTargetIfScrolled()
      return target?.line === Infinity
    },

    scrollToLine(line) { setTarget({ line }) },

    scrollToId(id) {
      const name = `"${CSS.escape(id)}"`
      const el = articleEl.querySelector(`[id=${name}], a[name=${name}]`)
      if (!el) return
      unfold(el)
      setTarget({ el })
    },

    // Scrolls only as far as needed to show the range: a match of the search.
    showRange(range) {
      const start = range.startContainer.parentElement
      if (!start.checkVisibility()) unfold(start)
      // wide code and tables scroll sideways by themselves
      for (let el = start; el !== paneEl; el = el.parentElement) {
        if (el.scrollWidth <= el.clientWidth) continue
        const box = el.getBoundingClientRect()
        const { left, right } = range.getBoundingClientRect()
        if (left < box.left || right > box.right) el.scrollLeft += left - box.left - el.clientWidth / 2
      }
      const pane = paneEl.getBoundingClientRect()
      const { top, bottom } = range.getBoundingClientRect()
      if (top >= pane.top && bottom <= pane.bottom) return
      setTarget(null)
      paneEl.scrollTop += top - pane.top - paneEl.clientHeight / 3
    },
  }
}
