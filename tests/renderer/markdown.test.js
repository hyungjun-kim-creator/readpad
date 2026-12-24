// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { Text } from '@codemirror/state'
import { frontmatterEnd, renderMarkdown } from '../../src/renderer/markdown.js'

const dom = (src) => { const d = document.createElement('div'); d.innerHTML = renderMarkdown(src).html; return d }

test('블록에 줄 번호가 붙는다', () => {
  const d = dom('# A\n\n본문\n\n- 하나\n- 둘\n\n```js\nconst a = 1\n```')
  expect(d.querySelector('h1').dataset.line).toBe('0'); expect(d.querySelector('p').dataset.line).toBe('2')
  expect(d.querySelectorAll('li')[1].dataset.line).toBe('5'); expect(d.querySelector('pre [data-line], pre[data-line]')).not.toBe(null)
})
test('GitHub 방식 문법', () => {
  expect(dom('| a | b |\n|---|---|\n| 1 | 2 |').querySelector('table td').textContent).toBe('1')
  expect(dom('~~x~~').querySelector('s, del').textContent).toBe('x')
  expect(dom('https://example.com').querySelector('a').getAttribute('href')).toBe('https://example.com')
})
test('체크리스트는 표시만', () => {
  const boxes = dom('- [x] 완료\n- [ ] 할 일').querySelectorAll('input[type=checkbox]')
  expect(boxes.length).toBe(2); expect(boxes[0].checked).toBe(true); expect([...boxes].every((b) => b.disabled)).toBe(true)
})
test('코드 색칠, 모르는 언어도 오류 없음', () => {
  expect(dom('```js\nconst a = 1\n```').querySelector('pre code .hljs-keyword')).not.toBe(null)
  expect(dom('```nolang\n<b>x</b>\n```').querySelector('pre code').textContent).toContain('<b>x</b>')
})
test('위험한 것은 제거한다', () => {
  const d = dom('<script>window.x=1</script>\n\n<img src="x" onerror="window.x=1">\n\n[k](javascript:alert(1))\n\n' +
    '<iframe src="https://a.b"></iframe><form><button>b</button></form><style>p{color:red}</style>\n\n' +
    '<p style="color:red">s</p>\n\n<input type="text">\n\n<input type="checkbox">')
  expect(d.querySelector('script, iframe, form, style, button')).toBe(null)
  expect(d.querySelector('img').hasAttribute('onerror')).toBe(false)
  expect(d.querySelector('a[href^="javascript:"]')).toBe(null); expect(d.querySelector('[style]')).toBe(null)
  expect(d.querySelector('input[type=text]')).toBe(null); expect(d.querySelector('input[type=checkbox]').disabled).toBe(true)
})
test('안전한 HTML은 남긴다', () => {
  const d = dom('<details><summary>더 보기</summary>\n\n내용\n\n</details>\n\n<img src="a.png" width="10">')
  expect(d.querySelector('details summary').textContent).toBe('더 보기'); expect(d.querySelector('img').getAttribute('width')).toBe('10')
})
test('YAML 머리말은 상자로', () => {
  const r = renderMarkdown('---\nname: x\n---\n# A'); const d = dom('---\nname: x\n---\n# A')
  expect(d.firstElementChild.matches('pre.frontmatter')).toBe(true); expect(d.firstElementChild.textContent).toBe('name: x')
  expect(d.firstElementChild.dataset.line).toBe('0'); expect(d.querySelector('h1').dataset.line).toBe('3'); expect(r.headings[0].line).toBe(3)
})
test('닫히지 않은 머리말과 빈 입력', () => {
  expect(dom('---\nname: x\n# A').querySelector('.frontmatter')).toBe(null)
  expect(() => renderMarkdown('---')).not.toThrow(); expect(renderMarkdown('')).toEqual({ html: '', headings: [] })
})
test.each([
  ['--- 뿐', '---', -1],
  ['빈 머리말', '---\n---\n글', 1],
  ['닫는 줄 뒤의 빈칸', '---\nname: x\n--- \n글', -1],
  ['... 로 끝남', '---\nname: x\n...\n글', -1],
  ['글의 끝에서 닫힘', '---\nname: x\n---', 2],
  ['머리말 없음', '# 가\n\n---\n글\n\n---', -1],
])('머리말의 끝: %s', (_, src, end) => {
  const lines = src.split('\n')
  expect(frontmatterEnd(lines)).toBe(end)
  expect(frontmatterEnd(Text.of(lines).iterLines())).toBe(end)   // as the editor asks
})
test('제목 목록과 id', () => {
  const src = '# A\n## B b\n# A\n```\n# not\n```\n#\n## 한글 제목!\n### **굵게** `코드`'
  expect(renderMarkdown(src).headings).toEqual([
    { level: 1, text: 'A', id: 'a', line: 0 }, { level: 2, text: 'B b', id: 'b-b', line: 1 },
    { level: 1, text: 'A', id: 'a-1', line: 2 }, { level: 1, text: '', id: 'section', line: 6 },
    { level: 2, text: '한글 제목!', id: '한글-제목', line: 7 }, { level: 3, text: '굵게 코드', id: '굵게-코드', line: 8 },
  ])
  expect(dom(src).querySelector('h2#b-b')).not.toBe(null)
})
test('document 속성과 겹치는 제목도 id로 찾을 수 있고, 그 밖의 겹침은 계속 막는다', () => {
  const src = '# Links\n# Title\n# Images\n# Location'
  const d = dom(src)
  expect(renderMarkdown(src).headings.map((h) => h.id)).toEqual(['links', 'title', 'images', 'location'])
  for (const { id } of renderMarkdown(src).headings) expect(d.querySelector(`h1[id="${id}"]`)).not.toBe(null)
  const raw = dom('# Title\n\n<p id="title">p</p>\n\n<img src="a.png" name="images">\n\n<h2 id="location">h</h2>')
  expect(raw.querySelector('p[id], img[name], h2[id]')).toBe(null)
})
test('제목 id는 끝까지 겹치지 않는다', () => {
  expect(renderMarkdown('# A\n# A 1\n# A').headings.map((h) => h.id)).toEqual(['a', 'a-1', 'a-2'])
})
test('드라이브 경로와 file: 주소는 남긴다', () => {
  const src = (s) => dom(s).querySelector('img').getAttribute('src')
  expect(src('![x](C:\\pics\\a.png)')).toBe('C:%5Cpics%5Ca.png')
  expect(src('<img src="C:\\pics\\a.png">')).toBe('C:\\pics\\a.png')
  expect(src('![x](file:///C:/a.png)')).toBe('file:///C:/a.png')
  expect(src('![x](data:image/png;base64,AAAA)')).toBe('data:image/png;base64,AAAA')
  expect(dom('[d](C:\\docs\\a.md)').querySelector('a').getAttribute('href')).toBe('C:%5Cdocs%5Ca.md')
  expect(dom('<a href="file:///C:/a.md">d</a>').querySelector('a').getAttribute('href')).toBe('file:///C:/a.md')
})
test('javascript:, vbscript:, 이미지가 아닌 data: 는 막는다', () => {
  for (const url of ['javascript:alert(1)', 'JavaScript:alert(1)', 'vbscript:x', 'data:text/html,x']) {
    for (const s of [`[k](${url})`, `![k](${url})`, `<a href="${url}">k</a>`, `<a href=" ${url}">k</a>`, `<img src="${url}">`]) {
      expect(dom(s).querySelector('[href], [src]'), s).toBe(null)
    }
  }
})
test('표 정렬은 align 속성으로', () => {
  const d = dom('| a | b | c |\n|:-|:-:|-:|\n| 1 | 2 | 3 |')
  expect([...d.querySelectorAll('th')].map((c) => c.getAttribute('align'))).toEqual(['left', 'center', 'right'])
  expect([...d.querySelectorAll('td')].map((c) => c.getAttribute('align'))).toEqual(['left', 'center', 'right'])
})
test('img src 말고 다른 길로 파일을 불러오는 것은 제거한다', () => {
  const d = dom('<img src="a.png" srcset="//srv/a.png 1x">\n\n<video poster="//srv/p.png"></video>\n\n' +
    '<table background="//srv/b.png"><tr><td>x</td></tr></table>\n\n<svg><image href="//srv/c.png"/></svg>')
  expect(d.querySelector('[srcset], [poster], [background], svg, image')).toBe(null)
})
test('문서는 떠 있는 창을 열거나 Tab 순서를 바꾸지 못한다', () => {
  const d = dom('<dialog open popover="manual">글</dialog>\n\n<div popover id="a">상자</div>\n\n<p tabindex="1">문단</p>\n\n' +
    '<input type="button" popovertarget="a">\n\n' +
    '<input type="checkbox" popovertarget="a" popovertargetaction="show" command="show-popover" commandfor="a">')
  expect(d.querySelector('[popover], [popovertarget], [popovertargetaction], [command], [commandfor], [tabindex], [type=button]')).toBe(null)
  for (const part of ['글', '상자', '문단']) expect(d.textContent).toContain(part)
})
test.each(['title', 'textarea', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'script', 'plaintext', 'template', 'select', 'svg', 'math'])(
  '닫지 않은 <%s> 언급 뒤의 내용이 사라지지 않는다', (tag) => {
    for (const mention of [`<${tag}>`, `<${tag.toUpperCase()} a="1">`]) {
      const src = `Use the ${mention} tag here.\n\n# Next\n\nbody text`
      const d = dom(src)
      expect(d.querySelector(tag)).toBe(null)
      expect(d.querySelector('p').textContent).toBe(`Use the ${mention} tag here.`)
      expect(renderMarkdown(src).headings.map((h) => h.id)).toEqual(['next'])
      expect(d.querySelector('h1#next + p').textContent).toBe('body text')
    }
  })
test('제목 안의 태그 언급은 글자로 남는다', () => {
  const src = '# About <title>\n\nbody text'
  expect(renderMarkdown(src).headings).toEqual([{ level: 1, text: 'About <title>', id: 'about-title', line: 0 }])
  expect(dom(src).querySelector('h1#about-title').textContent).toBe('About <title>')
  expect(dom(src).querySelector('p').textContent).toBe('body text')
})
test('줄 처음의 태그 언급 뒤도 글자로 보인다', () => {
  for (const tag of ['script', 'style', 'textarea', 'title', 'iframe']) {
    const d = dom(`<${tag}> is a tag.\n\n# Next\n\nbody text`)
    expect(d.querySelector(tag)).toBe(null)
    for (const part of [`<${tag}> is a tag.`, 'Next', 'body text']) expect(d.textContent).toContain(part)
  }
})
test('닫힌 svg 는 내용까지 버린다', () => {
  // a blank line ends the HTML block, so what follows it is text of the document again
  for (const svg of ['a <svg><text>hid</text></svg> b', '<svg>\n<text>hid</text>\n\n<text>shown</text>\n</svg>', 'a <svg /> b']) {
    const d = dom(`Use <svg> here.\n\n${svg}\n\nafter`)
    expect(d.querySelector('svg')).toBe(null); expect(d.textContent).not.toContain('hid')
    expect(d.textContent).toContain('Use <svg> here.'); expect(d.textContent).toContain('after')
    expect(d.textContent.includes('shown')).toBe(svg.includes('shown'))
  }
})
test.each(['path', 'text', 'line', 'pattern', 'filter', 'view', 'mask', 'metadata', 'desc', 'symbol', 'feImage', 'foreignObject', 'mi', 'mo', 'mtext', 'annotation-xml'])(
  'SVG 나 MathML 의 이름과 같은 <%s> 언급 뒤의 글이 사라지지 않는다', (tag) => {
    const d = dom(`사용법: tool <${tag}> 다음에 옵션을 적습니다. **지우지 마세요.**\n\n<${tag}>\n줄 처음\n</${tag}>\n\n끝`)
    expect(d.querySelector(tag)).toBe(null)
    expect(d.querySelector('p').textContent).toBe('사용법: tool  다음에 옵션을 적습니다. 지우지 마세요.')
    expect(d.querySelector('p strong').textContent).toBe('지우지 마세요.')
    for (const part of ['줄 처음', '끝']) expect(d.textContent).toContain(part)
  })
test('이름을 모르는 태그 안의 내용도 정화한다', () => {
  const evil = '<img src=x onerror="window.x=1"><script>window.x=1</script><a href="javascript:alert(1)">k</a><iframe src="https://a.b"></iframe><svg><image href="//srv/c.png"/></svg>'
  for (const open of ['<path>', '<path><mi>', '<text><b><desc><view>', '<path onload="window.x=1" style="color:red">']) {
    for (const src of [`앞 ${open}${evil} 뒤`, `${open}${evil}\n뒤`, `<div>${open}${evil}</div>뒤`]) {
      const d = dom(src)
      expect(d.querySelector('script, iframe, svg, image, path, mi, text, desc, view, [onerror], [onload], [style], [href]'), src).toBe(null)
      expect(d.querySelector('img'), src).not.toBe(null)
      for (const part of ['k', '뒤']) expect(d.textContent, src).toContain(part)
    }
  }
})
