const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]+:/ // two or more letters, so C:\ is a drive
const WEB = /^https?:\/\//i
const DRIVE = /^[a-z]:\//i

// null when the percent-encoding is not valid UTF-8
function decode(s) {
  try { return decodeURIComponent(s) } catch { return null }
}

export function classifyLink(href) {
  // web addresses stay as written: their queries need not be UTF-8
  if (WEB.test(href)) return { type: 'external', url: href }
  if (href.startsWith('#')) {
    const id = decode(href.slice(1))
    return id === null ? { type: 'other' } : { type: 'anchor', id }
  }
  const [, rawPath, rawFragment = ''] = href.match(/^([^?#]*)(?:\?[^#]*)?(?:#(.*))?$/s)
  const path = decode(rawPath)
  const fragment = decode(rawFragment)
  if (path === null || fragment === null || SCHEME.test(path) || !/\.(md|markdown)$/i.test(path)) return { type: 'other' }
  return { type: 'markdown', path, fragment: fragment || null }
}

// Local results are only ever file:///X:/..., so no spelling can reach another computer.
export function resolveImageSrc(src, docPath) {
  const s = src.trim()
  if (WEB.test(s) || /^data:/i.test(s)) return s
  let path = decode(s.split(/[?#]/)[0])?.replaceAll('\\', '/')
  if (!path) return null
  path = path.replace(/^file:\/\/\/(?=[a-z]:\/)/i, '')
  if (!DRIVE.test(path)) {
    const doc = docPath?.replaceAll('\\', '/')
    if (path.startsWith('//') || SCHEME.test(path) || /^[a-z]:/i.test(path) || !doc || !DRIVE.test(doc)) return null
    path = path.startsWith('/') ? doc.slice(0, 2) + path : `${doc.slice(0, doc.lastIndexOf('/'))}/${path}`
  }
  const [drive, ...parts] = path.split('/')
  const out = []
  for (const part of parts) {
    if (part === '..') out.pop()
    else if (part && part !== '.') out.push(part)
  }
  return `file:///${drive}/${out.map(encodeURIComponent).join('/')}`
}
