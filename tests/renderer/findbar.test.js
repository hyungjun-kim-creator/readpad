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

const found = (html, query) => findMatches(dom(html), query).map((r) => r.toString())

test('굵은 글씨, 코드, 색칠한 코드의 경계를 넘어 찾는다', () => {
  expect(found('<p><strong>설치</strong>를 한다</p>', '설치를')).toEqual(['설치를'])
  expect(found('<p><code>npm</code> 명령</p>', 'NPM 명령')).toEqual(['npm 명령'])
  expect(found('<pre><code><span>const</span> x = <span>1</span></code></pre>', 'const x = 1')).toEqual(['const x = 1'])
  expect(found('<p>가<b>나<i>다</i></b>라 <a>가나</a>다라</p>', '가나다라')).toEqual(['가나다라', '가나다라'])
  const [range] = findMatches(dom('<p>앞 <b>설치</b>를</p>'), '설치를')
  expect([range.startContainer.data, range.startOffset, range.endContainer.data, range.endOffset]).toEqual(['설치', 0, '를', 1])
})

test('블록의 경계는 넘지 않는다', () => {
  for (const html of [
    '<p>가</p><p>나</p>', '<ul><li>가</li><li>나</li></ul>', '<h2>가</h2>나', '<ul><li>가<ul><li>나</li></ul></li></ul>',
    '<ul><li><ul><li>가</li></ul>나</li></ul>', '<table><tr><td>가</td><td>나</td></tr><tr><th>가</th></tr></table>',
    '<div>가<hr>나</div>', '<details><summary>가</summary>나</details>', '<pre>가</pre>나', '가<div>나</div>', '<dl><dt>가</dt><dd>나</dd></dl>',
  ]) {
    expect(found(html, '가나'), html).toEqual([])
    expect(found(html, '나'), html).toEqual(['나'])
  }
})

test('<br> 과 이어진 빈칸은 빈칸 하나로 보고, 숨긴 글은 건너뛴다', () => {
  expect(found('<p>하나<br>둘</p>', '하나 둘')).toHaveLength(1)
  expect(found('<p>하나<br>\n<b>둘</b></p>', '하나 둘')).toHaveLength(1)
  expect(found('<p>하나<br>둘</p>', '하나둘')).toEqual([])
  expect(found('<p>하나  둘</p>', '하나 둘')).toHaveLength(1)
  expect(found('<pre>하나  둘</pre>', '하나 둘')).toEqual([])
  expect(found('<p>하<span hidden>숨김</span>나</p>', '하나')).toHaveLength(1)
  expect(found('<p>하<span hidden>숨김</span>나</p>', '숨김')).toEqual([])
  // a match that begins or ends at a line break, and one that is nothing else
  expect(found('<p>하나<br>둘<br></p>', ' 둘')).toEqual(['둘'])
  expect(found('<p>하나<br>둘<br></p>', '둘 ')).toEqual(['둘'])
  expect(() => found('<p><br>하나<br></p><p><br></p>', ' ')).not.toThrow()
})
