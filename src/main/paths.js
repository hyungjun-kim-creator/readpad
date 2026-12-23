import { win32 } from 'node:path'

export const isMarkdownPath = (p) => /\.(md|markdown)$/i.test(p)

export const isUncPath = (p) => /^[\\/]{2}/.test(p)

export function fileArgsFromArgv(argv, cwd) {
  return argv
    .slice(1)
    .filter((a) => !a.startsWith('-') && isMarkdownPath(a))
    .map((a) => win32.resolve(cwd, a))
}

export function createAllowList() {
  const allowed = new Set()
  const key = (p) => win32.resolve(p).toLowerCase()
  return {
    allow: (p) => void allowed.add(key(p)),
    isAllowed: (p) => allowed.has(key(p)),
  }
}

export function resolveLinked(fromPath, relPath) {
  const target = win32.resolve(win32.dirname(fromPath), relPath)
  return isMarkdownPath(target) && !isUncPath(target) ? target : null
}
