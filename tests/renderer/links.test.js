import { test, expect } from 'vitest'
import { classifyLink, resolveImageSrc } from '../../src/renderer/links.js'

test('classifyLink', () => {       // Review Focus 3
  expect(classifyLink('#제목')).toEqual({ type: 'anchor', id: '제목' })
  expect(classifyLink('#%EC%A0%9C%EB%AA%A9')).toEqual({ type: 'anchor', id: '제목' })
  expect(classifyLink('https://a.com/x')).toEqual({ type: 'external', url: 'https://a.com/x' })
  expect(classifyLink('http://a.com')).toEqual({ type: 'external', url: 'http://a.com' })
  expect(classifyLink('other.md')).toEqual({ type: 'markdown', path: 'other.md', fragment: null })
  expect(classifyLink('./하위/문서.md#둘째')).toEqual({ type: 'markdown', path: './하위/문서.md', fragment: '둘째' })
  expect(classifyLink('다른%20문서.md#%EB%91%98%EC%A7%B8')).toEqual({ type: 'markdown', path: '다른 문서.md', fragment: '둘째' })
  expect(classifyLink('a.MARKDOWN?x=1')).toEqual({ type: 'markdown', path: 'a.MARKDOWN', fragment: null })
  expect(classifyLink('C:\\docs\\a.md')).toEqual({ type: 'markdown', path: 'C:\\docs\\a.md', fragment: null })
  for (const h of ['mailto:a@b.c', 'javascript:alert(1)', 'file:///C:/a.md', 'notes.txt', '%E0%A4%A.md', ''])
    expect(classifyLink(h)).toEqual({ type: 'other' })
})
test('classifyLink: markdown-it 인코딩, EUC-KR 주소', () => {
  expect(classifyLink('C:%5Cdocs%5Ca.md')).toEqual({ type: 'markdown', path: 'C:\\docs\\a.md', fragment: null })
  expect(classifyLink('https://a.com/?q=%C7%D1')).toEqual({ type: 'external', url: 'https://a.com/?q=%C7%D1' })
})
test('resolveImageSrc', () => {    // Review Focus 1
  expect(resolveImageSrc('img/a.png', 'C:\\내 문서\\a.md')).toBe('file:///C:/%EB%82%B4%20%EB%AC%B8%EC%84%9C/img/a.png')
  expect(resolveImageSrc('C:\\pics\\a.png', 'C:\\d\\a.md')).toBe('file:///C:/pics/a.png')
  expect(resolveImageSrc('file:///C:/a.png', 'C:\\d\\a.md')).toBe('file:///C:/a.png')
  for (const s of ['https://x/y.png', 'http://x/y.png', 'data:image/png;base64,AAAA']) expect(resolveImageSrc(s, 'C:\\d\\a.md')).toBe(s)
  for (const s of ['\\\\srv\\share\\a.png', '//srv/a.png', 'file://srv/share/a.png', 'javascript:alert(1)'])
    expect(resolveImageSrc(s, 'C:\\d\\a.md')).toBe(null)
  expect(resolveImageSrc('a.png', '\\\\srv\\docs\\a.md')).toBe(null)
  expect(resolveImageSrc('a.png', null)).toBe(null)
})
test('resolveImageSrc: 다른 컴퓨터에 닿는 표기는 모두 차단', () => {
  for (const s of ['%5C%5Csrv%5Cshare%5Ca.png', '/\\srv/a.png', '\\/srv/a.png', '%2F%2Fsrv/a.png', ' //srv/a.png',
    'file:////srv/share/a.png', 'file:///%5C%5Csrv/a.png', 'file:\\\\srv\\a.png', 'file%3A%2F%2Fsrv/a.png',
    '\\\\?\\UNC\\srv\\share\\a.png', '%5C%5C%3F%5CUNC%5Csrv%5Cshare%5Ca.png', 'http:%5C%5Csrv%5Ca.png', '%E0%A4%A.png'])
    expect(resolveImageSrc(s, 'C:\\d\\a.md'), s).toBe(null)
})
test('resolveImageSrc: 경로 풀기', () => {
  const doc = 'C:\\d\\sub\\a.md'
  expect(resolveImageSrc('C:%5Cpics%5Ca.png', doc)).toBe('file:///C:/pics/a.png')
  expect(resolveImageSrc('img%5Ca.png', doc)).toBe('file:///C:/d/sub/img/a.png')
  expect(resolveImageSrc('../a.png', doc)).toBe('file:///C:/d/a.png')
  expect(resolveImageSrc('../../../../a.png', doc)).toBe('file:///C:/a.png')
  expect(resolveImageSrc('a.png?raw=true', doc)).toBe('file:///C:/d/sub/a.png')
  expect(resolveImageSrc('a%23b.png', doc)).toBe('file:///C:/d/sub/a%23b.png')
  expect(resolveImageSrc('/img/a.png', doc)).toBe('file:///C:/img/a.png')
})
