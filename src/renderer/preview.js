import { renderMarkdown } from './markdown.js'
import { classifyLink, resolveImageSrc } from './links.js'
import { lineToOffset, offsetToLine } from './sync.js'

export function createPreview(paneEl, articleEl, { onLink }) {
  let lineCount = 0

  const offsetOf = (el) => el.getBoundingClientRect().top - paneEl.getBoundingClientRect().top + paneEl.scrollTop

  function anchors() {
    const blocks = [...articleEl.querySelectorAll('[data-line]')].filter((el) => el.checkVisibility())   // not inside a closed <details>
    return [
      { line: 0, top: 0 },
      ...blocks.map((el) => ({ line: Number(el.dataset.line), top: offsetOf(el) })),
      { line: lineCount, top: paneEl.scrollHeight },
    ]
  }

  articleEl.addEventListener('click', (event) => {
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
      articleEl.replaceChildren(template.content)
      lineCount = text.split('\n').length
      return headings
    },

    getTopLine: () => offsetToLine(anchors(), paneEl.scrollTop),
    scrollToLine(line) { paneEl.scrollTop = lineToOffset(anchors(), line) },

    scrollToId(id) {
      const name = `"${CSS.escape(id)}"`
      const el = articleEl.querySelector(`[id=${name}], a[name=${name}]`)
      if (el) paneEl.scrollTop = offsetOf(el)
    },
  }
}
