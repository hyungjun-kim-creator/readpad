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

let headingIds = new Set()

DOMPurify.addHook('uponSanitizeElement', (node, { tagName }) => {
  if (tagName === 'input' && node.getAttribute('type')?.toLowerCase() !== 'checkbox') node.remove()
})
// DOMPurify drops ids such as "title" or "links" that shadow document properties; headings cannot clobber them.
DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
  if (data.attrName === 'id' && /^H[1-6]$/.test(node.nodeName) && headingIds.has(data.attrValue)) data.forceKeepAttr = true
})
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.nodeName === 'INPUT') node.setAttribute('disabled', '')
})

export function splitFrontmatter(src) {
  const lines = src.split('\n')
  const end = lines[0] === '---' ? lines.indexOf('---', 1) : -1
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
  headingIds = new Set()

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
    let id = base
    for (let n = 1; headingIds.has(id); n++) id = `${base}-${n}`
    headingIds.add(id)
    token.attrSet('id', id)
    headings.push({ level: Number(token.tag.slice(1)), text, id, line })
  })

  const box = frontmatter === null ? '' : `<pre class="frontmatter" data-line="0">${md.utils.escapeHtml(frontmatter)}</pre>\n`
  const html = DOMPurify.sanitize(box + md.renderer.render(tokens, md.options, env), {
    // svg, srcset, poster and background would load files without passing resolveImageSrc (network shares).
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'svg'],
    FORBID_ATTR: ['style', 'srcset', 'poster', 'background'],
    ALLOWED_URI_REGEXP: URI,
  })
  return { html, headings }
}
