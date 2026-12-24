import MarkdownIt from 'markdown-it'
import taskLists from 'markdown-it-task-lists'
import DOMPurify from 'dompurify'
import hljs from 'highlight.js/lib/common'

const md = new MarkdownIt({
  html: true,
  linkify: true,
  highlight: (code, lang) => (hljs.getLanguage(lang) ? hljs.highlight(code, { language: lang, ignoreIllegals: true }).value : ''),
}).use(taskLists)

// markdown-it also blocks file: by default; links.js decides about file: and drive paths.
md.validateLink = (url) => {
  const s = url.trim().toLowerCase()
  return !/^(javascript|vbscript|data):/.test(s) || /^data:image\/(gif|png|jpeg|webp);/.test(s)
}

// DOMPurify's default URI pattern plus file: and drive letters (C:\, C:/, C:%5C).
const URI = /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix|file):|[a-z]:(?:[\\/]|%5c)|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i

// A tag merely mentioned in prose would make the HTML parser swallow or hide the rest of the document,
// so these show as text (GFM "tagfilter"). svg and math are filtered only when left unclosed.
const TAG = /<(\/?)(title|textarea|style|xmp|iframe|noembed|noframes|noscript|script|plaintext|template|select|svg|math)(?=[\s/>]|$)(?=([^<>]*))/gi

function filterTags(tokens) {
  const html = tokens.flatMap((t) => t.children ?? [t]).filter((t) => t.type === 'html_inline' || t.type === 'html_block')
  const unclosed = { svg: [], math: [] }
  const escaped = new Set()
  let n = 0
  for (const { content } of html) {
    for (const [, slash, name, rest] of content.matchAll(TAG)) {
      const open = unclosed[name.toLowerCase()]
      if (!open) escaped.add(n)
      else if (slash) open.pop()
      else if (!rest.endsWith('/')) open.push(n)
      n++
    }
  }
  for (const i of [...unclosed.svg, ...unclosed.math]) escaped.add(i)

  n = 0
  for (const token of html) {
    token.content = token.content.replace(TAG, (tag, slash, name, rest, offset) => {
      if (!escaped.has(n++)) return tag
      // an inline token is one tag: as text it is escaped on output and also counts in heading text
      if (token.type === 'html_inline' && offset === 0) {
        token.type = 'text'
        return tag
      }
      return `&lt;${tag.slice(1)}`
    })
  }
}

let headingIds = new Set()

DOMPurify.addHook('uponSanitizeElement', (node, { tagName }) => {
  // "tool <path>": DOMPurify drops names it knows from SVG and MathML together with all the text that follows.
  if (node instanceof HTMLUnknownElement) {
    // behind the node: the walk goes on from here, and in front of it they would not be sanitized
    while (node.lastChild) node.after(node.lastChild)
    node.remove()
  }
  if (tagName === 'input' && node.getAttribute('type')?.toLowerCase() !== 'checkbox') node.remove()
})
// DOMPurify drops ids such as "title" or "links" that shadow document properties; headings cannot clobber them.
DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
  if (data.attrName === 'id' && /^H[1-6]$/.test(node.nodeName) && headingIds.has(data.attrValue)) data.forceKeepAttr = true
  // DOMPurify lets any data: through on img.
  if ((data.attrName === 'src' || data.attrName === 'href') && /^data:(?!image\/)/i.test(data.attrValue)) data.keepAttr = false
})
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.nodeName === 'INPUT') node.setAttribute('disabled', '')
})

// The index of the line that closes the front matter, or -1. The editor asks as well, with an iterator over its lines.
export function frontmatterEnd(lines) {
  let i = 0
  for (const line of lines) {
    if (i === 0 && line !== '---') return -1
    if (i > 0 && line === '---') return i
    i++
  }
  return -1
}

export function splitFrontmatter(src) {
  const lines = src.split('\n')
  const end = frontmatterEnd(lines)
  return end < 0
    ? { frontmatter: null, bodyStartLine: 0 }
    : { frontmatter: lines.slice(1, end).join('\n'), bodyStartLine: end + 1 }
}

const slug = (text) => text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-') || 'section'

export function renderMarkdown(src) {
  const { frontmatter, bodyStartLine } = splitFrontmatter(src)
  const env = {}
  const tokens = md.parse(src.split('\n').slice(bodyStartLine).join('\n'), env)
  const headings = []
  const nextSuffix = new Map()
  headingIds = new Set()
  filterTags(tokens)

  tokens.forEach((token, i) => {
    const line = token.map && token.map[0] + bodyStartLine
    if (token.map && token.nesting >= 0) token.attrSet('data-line', String(line))
    // style attributes are removed later, so table alignment moves to align
    const style = token.attrGet('style')
    if (style) token.attrs = token.attrs.map(([k, v]) => (k === 'style' ? ['align', v.replace('text-align:', '')] : [k, v]))
    if (token.type !== 'heading_open') return
    const inline = tokens[i + 1].children.filter((t) => t.type !== 'html_inline')
    const text = md.renderer.renderInlineAsText(inline, md.options, env).trim()
    const base = slug(text)
    let n = nextSuffix.get(base) ?? 0
    let id = n ? `${base}-${n}` : base
    while (headingIds.has(id)) id = `${base}-${++n}`
    nextSuffix.set(base, n)
    headingIds.add(id)
    token.attrSet('id', id)
    headings.push({ level: Number(token.tag.slice(1)), text, id, line })
  })

  const box = frontmatter === null ? '' : `<pre class="frontmatter" data-line="0">${md.utils.escapeHtml(frontmatter)}</pre>\n`
  const html = DOMPurify.sanitize(box + md.renderer.render(tokens, md.options, env), {
    // svg, srcset, poster and background would load files without passing resolveImageSrc (network shares).
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'svg'],
    // The popover ones open a box above everything, and tabindex puts a document before the tabs.
    FORBID_ATTR: ['style', 'srcset', 'poster', 'background',
      'popover', 'popovertarget', 'popovertargetaction', 'command', 'commandfor', 'tabindex'],
    ALLOWED_URI_REGEXP: URI,
  })
  return { html, headings }
}
