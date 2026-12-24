import { test, expect } from 'vitest'
import { isMarkdownPath, isUncPath, fileArgsFromArgv, createAllowList, resolveLinked } from '../../src/main/paths.js'

test('isMarkdownPath', () => {
  expect(isMarkdownPath('a.MD')).toBe(true); expect(isMarkdownPath('a.markdown')).toBe(true); expect(isMarkdownPath('a.txt')).toBe(false)
})
test('isUncPath', () => {
  expect(isUncPath('\\\\srv\\share\\a.md')).toBe(true); expect(isUncPath('//srv/a.md')).toBe(true); expect(isUncPath('C:\\a.md')).toBe(false)
})
test('fileArgsFromArgv', () => {      // Review Focus 1
  expect(fileArgsFromArgv(['C:\\app\\Readpad.exe', '--flag', 'C:\\내 문서\\설계 문서.md'], 'C:\\')).toEqual(['C:\\내 문서\\설계 문서.md'])
  expect(fileArgsFromArgv(['electron.exe', '.', 'a.md', 'b.txt'], 'C:\\work')).toEqual(['C:\\work\\a.md'])
  expect(fileArgsFromArgv(['Readpad.exe'], 'C:\\')).toEqual([])
})
test('허용 목록', () => {
  const l = createAllowList(); l.allow('C:\\A\\b.md')
  expect(l.isAllowed('c:\\a\\B.md')).toBe(true); expect(l.isAllowed('C:\\a\\sub\\..\\b.md')).toBe(true); expect(l.isAllowed('C:\\a\\c.md')).toBe(false)
})
test('resolveLinked', () => {
  expect(resolveLinked('C:\\docs\\a.md', 'sub/다른 문서.md')).toBe('C:\\docs\\sub\\다른 문서.md')
  expect(resolveLinked('C:\\docs\\a.md', '..\\b.markdown')).toBe('C:\\b.markdown')
  expect(resolveLinked('C:\\docs\\a.md', 'x.txt')).toBe(null)
  expect(resolveLinked('C:\\docs\\a.md', '\\\\srv\\share\\x.md')).toBe(null)
})
test('resolveLinked: 문서가 공유에 있으면 같은 공유만 허용', () => {
  const from = '\\\\srv\\share\\docs\\a.md'
  expect(resolveLinked(from, 'sub/b.md')).toBe('\\\\srv\\share\\docs\\sub\\b.md')
  expect(resolveLinked(from, '//SRV/Share/b.md')).toBe('\\\\SRV\\Share\\b.md')
  expect(resolveLinked(from, '\\\\srv\\other\\x.md')).toBe(null)
  expect(resolveLinked(from, '\\\\evil\\share\\x.md')).toBe(null)
  // \\?\UNC\ has one root for every server, so it cannot prove "same share"
  expect(resolveLinked('\\\\?\\UNC\\srv\\share\\a.md', '\\\\?\\UNC\\evil\\share\\x.md')).toBe(null)
})
