// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { findMatches } from '../../src/renderer/findbar.js'

const dom = (html) => Object.assign(document.createElement('div'), { innerHTML: html })

test('findMatches', () => {
  const root = dom('<p>Alpha beta ALPHA</p><pre><code>alpha</code></pre>')
  const r = findMatches(root, 'alpha')
  expect(r.length).toBe(3)
  expect(r.map((x) => x.toString())).toEqual(['Alpha', 'ALPHA', 'alpha'])
  expect(findMatches(root, '')).toEqual([])
  expect(findMatches(root, 'zzz')).toEqual([])
  expect(findMatches(root, 'a.c')).toEqual([])
})

test('원문의 줄바꿈은 코드 밖에서는 빈칸이고, hidden 안은 세지 않는다', () => {
  const root = dom('<p>하나\n둘</p><pre>하나\n둘</pre><p hidden>하나 둘</p><p>(a+b)*</p>')
  expect(findMatches(root, '하나 둘').map((r) => r.startContainer.parentElement.tagName)).toEqual(['P'])
  expect(findMatches(root, '(a+b)*')).toHaveLength(1)
})
