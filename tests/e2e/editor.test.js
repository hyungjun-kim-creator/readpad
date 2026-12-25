import { expect, test } from 'vitest'
import { launch } from './helpers.js'

// '제목 N' is on line 4N (counted from 0)
const long = Array.from({ length: 120 }, (_, i) => `## 제목 ${i}\n\n문단 ${i}\n`).join('\n')
const files = { 'long.md': long, 'a.md': '가\n', 'b.md': '나\n' }

async function start(open, extra = {}) {
  const s = await launch({ files: { ...files, ...extra }, open })
  const { page } = s
  const tabs = page.locator('#tabstrip [role=tab]')
  const active = page.locator('#tabstrip [role=tab][aria-selected=true]')
  const content = page.locator('.cm-content')
  const mode = () => page.locator('#workspace').getAttribute('data-mode')
  // the line at the top of the editor, counted from 0
  const topLine = () => page.locator('.cm-scroller').evaluate((el) => {
    const y = el.getBoundingClientRect().top + 2
    const row = [...el.querySelectorAll('.cm-lineNumbers .cm-gutterElement')]
      .find((g) => g.offsetHeight && g.getBoundingClientRect().bottom > y)
    return Number(row.textContent) - 1
  })
  const v = {
    ...s,
    active,
    content,
    mode,
    tab: (name) => tabs.filter({ hasText: name }),
    preview: () => page.locator('#preview').textContent(),
    // only for documents short enough to be drawn completely
    source: () => page.locator('.cm-line').evaluateAll((els) => els.map((el) => el.textContent).join('\n')),
    toggle: async (expected) => {
      await page.keyboard.press('Control+e')
      await expect.poll(mode).toBe(expected)
    },
    typeAtEnd: async (text) => {
      await page.keyboard.press('Control+End')
      await page.keyboard.type(text)
    },
    topLine,
    // every line of long.md takes one row; repeated, because CodeMirror corrects its estimates after a jump
    scrollEditorTo: async (line) => {
      for (let i = 0; i < 10 && await topLine() !== line; i++) {
        await page.locator('.cm-scroller').evaluate((el, rows) => {
          el.scrollTop += rows * el.querySelector('.cm-line').getBoundingClientRect().height
        }, line - await topLine())
        await settle(page)
      }
      expect(await topLine()).toBe(line)
    },
    scrollPreviewTo: (title) => page.getByRole('heading', { name: title, exact: true }).evaluate((el) => {
      const pane = document.getElementById('preview-pane')
      pane.scrollTop += el.getBoundingClientRect().top - pane.getBoundingClientRect().top
    }),
    seen: (title) => page.locator('#preview').getByRole('heading', { name: title, exact: true }).evaluate((el) => {
      const r = el.getBoundingClientRect()
      const pane = document.getElementById('preview-pane').getBoundingClientRect()
      return r.height > 0 && r.top >= pane.top - 2 && r.bottom <= pane.bottom
    }),
  }
  await expect.poll(() => tabs.count()).toBe(open.length)
  return v
}

const near = (actual, expected) => expect(Math.abs(actual - expected), `${actual} should be ${expected}±6`).toBeLessThanOrEqual(6)
const settle = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))

test('Ctrl+E 로 편집 모드가 되고 다시 누르면 돌아온다', async () => {
  const { page, content, mode, toggle, close } = await start(['a.md'])
  expect(await mode()).toBe('view')
  expect(await content.isVisible()).toBe(false)
  await toggle('edit')
  expect(await content.isVisible()).toBe(true)
  expect(await page.locator('#preview').isVisible()).toBe(true)
  await toggle('view')
  expect(await content.isVisible()).toBe(false)
  await close()
})

test('입력하면 미리보기와 탭 표시가 바뀐다', async () => {
  const { page, active, toggle, typeAtEnd, close } = await start(['a.md'])
  await toggle('edit')
  expect(await active.textContent()).toBe('a.md')
  await typeAtEnd('\n\n# 새 제목')
  await expect.poll(() => page.locator('#preview h1').allTextContents(), { timeout: 500, interval: 20 }).toEqual(['새 제목'])
  expect(await active.textContent()).toBe('a.md ●')
  expect(await page.title()).toBe('a.md ● - Readpad')
  await close()
})

test('되돌려서 원래와 같아지면 표시가 사라진다', async () => {
  const { page, active, toggle, close } = await start(['a.md'])
  await toggle('edit')
  await page.keyboard.type('x')
  expect(await active.textContent()).toBe('a.md ●')
  await page.keyboard.press('Control+z')
  await expect.poll(() => active.textContent()).toBe('a.md')
  expect(await page.title()).toBe('a.md - Readpad')
  await close()
})

test('Tab 은 들여쓰고 Shift+Tab 은 되돌리며, Esc 다음의 Tab 은 편집기를 나간다', async () => {
  const { page, source, toggle, close } = await start(['list.md'], { 'list.md': '- 가\n- 나' })
  const inEditor = () => page.evaluate(() => document.activeElement.matches('.cm-content'))
  await toggle('edit')
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Tab')
  await page.keyboard.type('다')
  await expect.poll(source).toBe('- 가\n  - 나다')
  await expect.poll(() => page.locator('#preview li li').textContent()).toBe('나다')
  await page.keyboard.press('Shift+Tab')
  await expect.poll(source).toBe('- 가\n- 나다')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Tab')
  await expect.poll(source).toBe('  - 가\n  - 나다')
  await page.keyboard.press('Shift+Tab')
  expect(await inEditor()).toBe(true)

  await page.keyboard.press('Control+End')   // with a selection the first Esc only ends that
  for (const key of ['Tab', 'Shift+Tab']) {
    await page.locator('.cm-content').focus()
    await page.keyboard.press('Escape')
    await page.keyboard.press(key)
    expect(await inEditor(), key).toBe(false)
  }
  expect(await source()).toBe('- 가\n- 나다')
  await close()
})

test('뷰어로 돌아가도 저장 전 내용이 보인다', async () => {
  const { active, preview, toggle, typeAtEnd, close } = await start(['a.md'])
  await toggle('edit')
  await typeAtEnd('저장 전')
  await toggle('view')   // sooner than the delayed redraw
  expect(await preview()).toContain('저장 전')
  expect(await active.textContent()).toBe('a.md ●')
  await close()
})

test('실행 취소 기록은 탭마다 따로', async () => {
  const { page, tab, active, source, toggle, close } = await start(['b.md', 'a.md'])
  await toggle('edit')
  await page.keyboard.type('AAA')
  await tab('b.md').click()
  await toggle('edit')
  await page.keyboard.type('BBB')
  await tab('a.md').click()
  expect(await source()).toBe('AAA가\n')
  await page.keyboard.press('Control+z')
  await expect.poll(source).toBe('가\n')
  expect(await active.textContent()).toBe('a.md')
  await page.keyboard.press('Control+z')   // nothing left to undo here
  expect(await source()).toBe('가\n')
  await tab('b.md').click()
  expect(await source()).toBe('BBB나\n')
  expect(await active.textContent()).toBe('b.md ●')
  await page.keyboard.press('Control+z')
  await expect.poll(source).toBe('나\n')
  await close()
})

test('모드와 위치는 탭마다 따로', async () => {
  const { tab, mode, toggle, topLine, scrollEditorTo, page, close } = await start(['b.md', 'long.md'])
  await toggle('edit')
  await scrollEditorTo(200)
  await settle(page)
  await tab('b.md').click()
  expect(await mode()).toBe('view')
  await tab('long.md').click()
  expect(await mode()).toBe('edit')
  await settle(page)
  expect(await topLine()).toBe(200)
  await tab('b.md').click()
  expect(await mode()).toBe('view')
  await close()
})

test('모드를 바꿔도 보던 위치가 유지된다', async () => {
  const { page, toggle, topLine, scrollPreviewTo, seen, close } = await start(['long.md'])
  await scrollPreviewTo('제목 60')
  await toggle('edit')
  await settle(page)
  near(await topLine(), 240)
  expect(await seen('제목 60')).toBe(true)
  await toggle('view')
  await settle(page)
  expect(await seen('제목 60')).toBe(true)
  await close()
})

test('스크롤이 함께 움직인다', async () => {
  const { page, toggle, topLine, scrollEditorTo, scrollPreviewTo, seen, close } = await start(['long.md'])
  await toggle('edit')
  await scrollEditorTo(300)
  await expect.poll(() => seen('제목 75')).toBe(true)
  await settle(page)
  expect(await topLine()).toBe(300)   // the preview's own scroll event did not come back
  await scrollPreviewTo('제목 20')
  await expect.poll(async () => Math.abs(await topLine() - 80)).toBeLessThanOrEqual(6)
  await settle(page)
  expect(await seen('제목 20')).toBe(true)
  // the same place as an earlier programmatic one is not taken for an echo
  await scrollEditorTo(300)
  await expect.poll(() => seen('제목 75')).toBe(true)
  await scrollEditorTo(80)
  await expect.poll(() => seen('제목 20')).toBe(true)
  await close()
})

test('맨 위를 보다가 편집 모드로 바꾸면 맨 위 그대로다', async () => {
  const { page, tab, mode, toggle, topLine, scrollEditorTo, scrollPreviewTo, close } = await start(['b.md', 'other.md', 'long.md'], { 'other.md': long })
  const pane = page.locator('#preview-pane')
  const expectTop = async () => {
    for (let i = 0; i < 3; i++) await settle(page)
    expect(await topLine()).toBe(0)
    expect(await pane.evaluate((el) => el.scrollTop)).toBe(0)
  }
  // the same tab
  await scrollPreviewTo('제목 5')
  await toggle('edit')
  await settle(page)
  expect(await topLine()).toBe(20)
  await toggle('view')
  await pane.evaluate((el) => { el.scrollTop = 0 })
  await settle(page)
  await toggle('edit')
  await expectTop()
  // another tab
  await scrollEditorTo(20)
  await tab('other.md').click()
  await toggle('edit')
  await expectTop()
  // with the keys in the tab strip, past a tab in view mode: the editor gets the focus only later
  await tab('long.md').click()
  await scrollEditorTo(20)
  await tab('long.md').focus()
  await page.keyboard.press('ArrowRight')
  expect(await mode()).toBe('view')
  await page.keyboard.press('ArrowRight')
  await expectTop()
  await page.locator('.cm-line').nth(2).click()
  await expectTop()
  await close()
})

test('문서 중간에서 편집 모드로 바꾸면 커서가 보이는 자리에 있다', async () => {
  const { page, active, preview, toggle, scrollPreviewTo, close } = await start(['long.md'])
  const cursorLine = () => page.locator('.cm-lineNumbers .cm-activeLineGutter').textContent().then((n) => Number(n) - 1)
  await scrollPreviewTo('제목 60')
  await toggle('edit')
  expect(await cursorLine()).toBe(240)
  expect(await active.textContent()).toBe('long.md')
  await page.keyboard.press('Control+z')   // nothing to undo
  expect(await cursorLine()).toBe(240)
  const scrollTop = () => page.locator('.cm-scroller').evaluate((el) => el.scrollTop)
  const before = await scrollTop()
  await page.keyboard.type('x')
  await expect.poll(preview).toContain('x## 제목 60')
  expect(Math.abs(await scrollTop() - before)).toBeLessThanOrEqual(6)   // CodeMirror keeps 5 px above the cursor
  await page.keyboard.press('Control+z')
  await expect.poll(() => active.textContent()).toBe('long.md')

  // a cursor in view stays, also in the middle of a line
  await page.locator('.cm-line', { hasText: '문단 62' }).click()
  await page.keyboard.press('End')
  await toggle('view')
  await toggle('edit')
  expect(await cursorLine()).toBe(250)
  await page.keyboard.type('!')
  await expect.poll(preview).toContain('문단 62!')

  // out of view: moved again
  await toggle('view')
  await scrollPreviewTo('제목 10')
  await toggle('edit')
  expect(await cursorLine()).toBe(40)
  await close()
})

// paragraphs of about 100 rows
const huge = Array.from({ length: 12 }, (_, i) => `## 제목 ${i}\n\n${'아주 긴 문단입니다. '.repeat(400)}\n`).join('\n')

// Lines without blank lines between them are one paragraph: the preview is much shorter than the source.
test('끝을 보던 편집기는 탭을 바꾸거나 모드를 바꿨다 와도 끝과 커서를 지킨다', async () => {
  const wrapped = Array.from({ length: 100 }, (_, i) => `줄 ${i}`).join('\n')
  const { page, tab, toggle, close } = await start(['b.md', 'wrapped.md'], { 'wrapped.md': wrapped })
  await toggle('edit')
  await page.keyboard.press('Control+End')
  await settle(page)
  const look = () => page.evaluate(() => {
    const el = document.querySelector('.cm-scroller')
    return { fromEnd: el.scrollHeight - el.clientHeight - el.scrollTop, line: document.querySelector('.cm-lineNumbers .cm-activeLineGutter')?.textContent }
  })
  const expectEnd = async () => {
    await settle(page)
    const { fromEnd, line } = await look()
    expect(fromEnd).toBeLessThanOrEqual(20)
    expect(line).toBe('100')
  }
  await expectEnd()
  await tab('b.md').click()
  await tab('wrapped.md').click()
  await expectEnd()
  await toggle('view')
  await toggle('edit')
  await expectEnd()
  // by way of view mode and another tab
  await toggle('view')
  await tab('b.md').click()
  await tab('wrapped.md').click()
  await toggle('edit')
  await expectEnd()
  await page.keyboard.type('!')
  await expect.poll(() => page.locator('.cm-line').last().textContent()).toBe('줄 99!')
  await close()
})

test('아주 긴 문단 안에서도 스크롤과 커서가 맞는다', async () => {
  const { page, preview, toggle, scrollPreviewTo, close } = await start(['huge.md'], { 'huge.md': huge })
  const warnings = []
  page.on('console', (m) => warnings.push(m.text()))
  const pane = page.locator('#preview-pane')
  const scrollTop = () => pane.evaluate((el) => el.scrollTop)
  const scrollBy = (selector, y) => page.locator(selector).evaluate((el, y) => { el.scrollTop += y }, y)
  await scrollPreviewTo('제목 4')
  await scrollBy('#preview-pane', 500)
  await toggle('edit')
  await settle(page)
  // nothing but the inside of one paragraph is in view
  await page.keyboard.type('여기다')
  await expect.poll(preview).toContain('여기다')
  const typedAt = (await preview()).split('여기다')[0].split('제목').length - 2
  expect(typedAt).toBe(4)
  for (let i = 0; i < 3; i++) await settle(page)
  // two rows are a small part of this paragraph
  const before = await scrollTop()
  await scrollBy('.cm-scroller', 45)
  await expect.poll(scrollTop).toBeGreaterThan(before + 10)

  for (const title of ['제목 11', '제목 10', '제목 9']) {
    await toggle('view')
    await scrollPreviewTo(title)
    await scrollBy('#preview-pane', 1500)
    await toggle('edit')
    await settle(page)
  }
  await toggle('view')
  await pane.evaluate((el) => { el.scrollTop = el.scrollHeight })
  await toggle('edit')
  for (let i = 0; i < 3; i++) await settle(page)
  expect(warnings).toEqual([])
  await close()
})

test('미리보기를 움직여도 따라온 편집기가 미리보기를 되밀지 않는다', async () => {
  const { page, toggle, close } = await start(['long.md'])
  await toggle('edit')
  const pane = page.locator('#preview-pane')
  const bottom = await pane.evaluate((el) => el.scrollHeight - el.clientHeight)
  // near the bottom the editor cannot scroll as far as the preview
  for (const top of [5003, bottom - 150, bottom - 60, 3001]) {
    await pane.evaluate((el, top) => { el.scrollTop = top }, top)
    for (let i = 0; i < 3; i++) await settle(page)
    expect(await pane.evaluate((el) => Math.round(el.scrollTop))).toBe(Math.round(top))
  }
  await close()
})

test('여러 줄로 접히는 긴 문단에서도 같은 줄을 맞춘다', async () => {
  const wrapped = Array.from({ length: 80 }, (_, i) => `## 제목 ${i}\n\n${'긴 문단입니다. '.repeat(10 + (i % 7) * 15)}\n`).join('\n')
  const { page, toggle, topLine, scrollPreviewTo, seen, close } = await start(['wrapped.md'], { 'wrapped.md': wrapped })
  await scrollPreviewTo('제목 60')
  await toggle('edit')
  await settle(page)
  near(await topLine(), 240)
  expect(await seen('제목 60')).toBe(true)
  await scrollPreviewTo('제목 20')
  await expect.poll(async () => Math.abs(await topLine() - 80)).toBeLessThanOrEqual(1)
  await settle(page)
  expect(await seen('제목 20')).toBe(true)
  await close()
})

test('문서 안 위치 링크를 누르면 원문도 따라온다', async () => {
  const { page, toggle, topLine, seen, close } = await start(['link.md'], { 'link.md': `[가기](#제목-50)\n\n\n\n${long}` })
  await toggle('edit')
  await page.locator('#preview').getByRole('link', { name: '가기' }).click()
  await expect.poll(() => seen('제목 50')).toBe(true)
  await expect.poll(topLine).toBe(204)
  await close()
})

test('편집기에 줄 번호와 Markdown 색칠이 있다', async () => {
  const { page, content, toggle, close } = await start(['long.md'])
  await toggle('edit')
  expect(await page.locator('.cm-lineNumbers').isVisible()).toBe(true)
  await expect.poll(() => content.locator('.tok-heading').count()).toBeGreaterThan(0)
  const look = (selector) => content.locator(selector).first().evaluate((el) => {
    const { color, fontWeight } = getComputedStyle(el)
    return { color, fontWeight }
  })
  const plain = await look('.cm-line:nth-child(3)')
  expect(plain.fontWeight).toBe('400')
  expect(await look('.tok-heading:not(.tok-meta)')).toEqual({ color: plain.color, fontWeight: '700' })
  expect((await look('.tok-heading.tok-meta')).color).not.toBe(plain.color)
  await close()
})

test('머리말은 제목처럼 칠하지 않는다', async () => {
  const { page, content, tab, toggle, close } = await start(['open.md', 'long-matter.md', 'a.md'], {
    'a.md': '---\nname: a\ndescription: b\n---\n# 제목',
    'open.md': '---\n\n# 제목\n\n글',
    // the end is far below what is drawn at first
    'long-matter.md': `---\n${Array.from({ length: 400 }, (_, i) => `key${i}: *a*`).join('\n')}\n---\n# 제목`,
  })
  // each line as its text, the weights and the colors in it
  const lines = () => content.locator('.cm-line').evaluateAll((els) => els.map((line) => {
    const styles = [line, ...line.querySelectorAll('span')].map((el) => getComputedStyle(el))
    return { text: line.textContent, bold: styles.some((s) => s.fontWeight > 400), colors: [...new Set(styles.map((s) => s.color))] }
  }))
  const soft = await page.evaluate(() => {
    const el = document.body.appendChild(document.createElement('i'))
    el.style.color = 'var(--soft)'
    const { color } = getComputedStyle(el)
    el.remove()
    return color
  })
  const matter = (text) => ({ text, bold: false, colors: [soft] })
  const isBold = async (text) => (await lines()).find((line) => line.text === text)?.bold

  await toggle('edit')
  await expect.poll(() => isBold('# 제목')).toBe(true)
  const closed = ['---', 'name: a', 'description: b', '---'].map(matter)
  expect((await lines()).slice(0, 4)).toEqual(closed)

  // without its closing line it is ordinary text, at once
  await content.locator('.cm-line').nth(3).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Backspace')
  expect(await content.locator('.cm-frontmatter').count()).toBe(0)
  expect((await lines())[1].colors).not.toContain(soft)
  await page.keyboard.type('-')
  expect((await lines()).slice(0, 4)).toEqual(closed)

  // a match in it keeps the colors of a match
  await page.keyboard.press('Control+f')
  await page.keyboard.type('name')
  await page.keyboard.press('Enter')
  expect(await content.locator('.cm-searchMatch-selected, .cm-searchMatch-selected *').evaluateAll((els) =>
    [...new Set(els.map((el) => getComputedStyle(el).color))])).toEqual(['rgb(0, 0, 0)'])

  await tab('open.md').click()
  await toggle('edit')
  await expect.poll(() => isBold('# 제목')).toBe(true)
  expect(await content.locator('.cm-frontmatter').count()).toBe(0)

  // lines that are drawn only later are marked as well
  await tab('long-matter.md').click()
  await toggle('edit')
  await page.keyboard.press('Control+End')
  await expect.poll(() => isBold('# 제목')).toBe(true)
  const end = await lines()
  expect(end.length).toBeLessThan(400)
  expect(end.slice(-4)).toEqual([matter('key398: *a*'), matter('key399: *a*'), matter('---'), expect.objectContaining({ text: '# 제목' })])
  await close()
})

test('입력 칸과 버튼은 Pretendard 글꼴을 쓴다', async () => {
  const { page, toggle, close } = await start(['a.md'])
  await toggle('edit')
  await page.keyboard.press('Control+h')
  await expect.poll(() => page.locator('.cm-search').isVisible()).toBe(true)
  // inputs do not inherit the font by themselves
  expect(await page.locator('input, button').evaluateAll((els) => [...new Set(els.map((el) => getComputedStyle(el).fontFamily))]))
    .toEqual(['"Pretendard Variable", sans-serif'])
  await close()
})

test('입력해도 보던 위치는 움직이지 않는다', async () => {
  const { page, preview, toggle, topLine, scrollEditorTo, seen, close } = await start(['long.md'])
  await toggle('edit')
  await scrollEditorTo(200)
  await expect.poll(() => seen('제목 50')).toBe(true)
  await page.locator('.cm-line', { hasText: '문단 52' }).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' 고침')
  await expect.poll(preview).toContain('문단 52 고침')
  await settle(page)
  expect(await topLine()).toBe(200)
  expect(await seen('제목 50')).toBe(true)
  await close()
})

test('문서 끝에 덧붙이는 글은 미리보기에서도 보인다', async () => {
  const { page, source, toggle, typeAtEnd, seen, close } = await start(['long.md'])
  await toggle('edit')
  await typeAtEnd('\n# 하나\n\n# 둘\n\n# 셋\n\n# 넷\n\n# 다섯\n\n# 끝')
  // the editor first, so that a failure says which half broke
  await expect.poll(source).toContain('# 하나\n\n# 둘\n\n# 셋\n\n# 넷\n\n# 다섯\n\n# 끝')
  await expect.poll(() => page.locator('#preview h1').count()).toBe(6)
  await settle(page)
  expect(await seen('끝')).toBe(true)
  await close()
})

// @codemirror/view 6.44.4 hangs here and loses the first character, so package.json pins 6.44.3
test('커서를 화면 밖에 두고 스크롤한 뒤 입력해도 글자가 들어간다', async () => {
  const { page, preview, source, toggle, scrollEditorTo, close } = await start(['long.md'])
  const errors = []
  page.on('pageerror', (e) => errors.push(e))
  await toggle('edit')
  await page.keyboard.press('Control+End')
  await page.locator('.cm-line', { hasText: '문단 118' }).click()
  await page.keyboard.press('End')
  await scrollEditorTo(100)
  await page.keyboard.type('XYZ')
  await expect.poll(source).toContain('문단 118XYZ')   // the editor first, so that a failure says which half broke
  await expect.poll(preview).toContain('문단 118XYZ')
  expect(errors).toEqual([])
  await close()
})

test('편집 모드에 들어갔다 나와도 고치지 않은 문서는 그대로다', async () => {
  const odd = {
    'tab.md': '\t\n가\t나\n\t', 'space.md': '줄 끝  \n  \n', 'noeol.md': '끝', 'empty.md': '',
    'crlf.md': '가\r\n\r\n나\r\n', 'cr.md': '가\r나\r\n다\n', 'special.md': '\u200b\u2028가\u0000\u0085\u00a0\n',
  }
  const names = Object.keys(odd)
  const { page, active, tab, source, toggle, close } = await start(names, odd)
  for (const name of names) {
    await tab(name).click()
    await toggle('edit')
    expect(await page.locator('.cm-line').count()).toBe(odd[name].split(/\r\n?|\n/).length)
    // typing and undoing shows that the editor holds exactly the saved text
    await page.keyboard.type('x')
    expect(await active.textContent()).toBe(`${name} ●`)
    await page.keyboard.press('Control+z')
    await expect.poll(() => active.textContent()).toBe(name)
    await toggle('view')
    await toggle('edit')
    await toggle('view')
    expect(await active.textContent()).toBe(name)
  }
  await tab('tab.md').click()
  await toggle('edit')
  expect(await source()).toBe('\t\n가\t나\n\t')
  await close()
})

test('Windows 줄바꿈이 든 글을 붙여넣어도 줄바꿈은 \\n 하나다', async () => {
  const { page, active, content, source, toggle, close } = await start(['two.md'], { 'two.md': '하나\n둘\n' })
  await toggle('edit')
  await page.keyboard.press('Control+a')
  await page.keyboard.type('x')
  expect(await active.textContent()).toBe('two.md ●')
  await page.keyboard.press('Control+a')
  // a made-up event, so that the user's clipboard is left alone
  await content.evaluate((el) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', '하나\r\n둘\r\n')
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  expect(await source()).toBe('하나\n둘\n')
  // no mark: tab.text is exactly the saved text, which has only \n
  await expect.poll(() => active.textContent()).toBe('two.md')
  await close()
})

test('탭을 바꾼 뒤에 앞 탭의 늦은 갱신이 끼어들지 않는다', async () => {
  const { page, tab, preview, toggle, close } = await start(['b.md', 'a.md'])
  await toggle('edit')
  await page.keyboard.type('AAA')
  await tab('b.md').click()
  expect((await preview()).trim()).toBe('나')
  await page.waitForTimeout(400)
  expect((await preview()).trim()).toBe('나')
  await tab('a.md').click()
  expect((await preview()).trim()).toBe('AAA가')
  await close()
})

test('파일을 끌어다 놓아도 문서는 바뀌지 않는다', async () => {
  const { page, active, content, source, toggle, close } = await start(['a.md'])
  await toggle('edit')
  const drop = (kind) => content.evaluate((el, kind) => {
    const dataTransfer = new DataTransfer()
    if (kind === 'file') dataTransfer.items.add(new File(['끼어든 글'], 'x.txt', { type: 'text/plain' }))
    else dataTransfer.setData('text/plain', '옮긴 글')
    const { left, top } = el.querySelector('.cm-line').getBoundingClientRect()
    const init = { dataTransfer, bubbles: true, cancelable: true, clientX: left + 1, clientY: top + 5 }
    el.dispatchEvent(new DragEvent('dragover', init))
    el.dispatchEvent(new DragEvent('drop', init))
  }, kind)
  await drop('file')
  await page.waitForTimeout(300)   // the file would be read in the background
  expect(await source()).toBe('가\n')
  expect(await active.textContent()).toBe('a.md')
  await drop('text')
  expect(await source()).toBe('옮긴 글가\n')
  await close()
})

test('괄호와 따옴표, 태그를 저절로 채우지 않는다', async () => {
  const { page, source, toggle, close } = await start(['empty.md'], { 'empty.md': '' })
  await toggle('edit')
  const text = '(한글 [표 {값 "말 \'인용 `코드 <b>굵게 <'
  await page.keyboard.type(text)
  await page.waitForTimeout(300)
  expect(await page.locator('.cm-tooltip').count()).toBe(0)
  await page.keyboard.press('Enter')
  expect(await source()).toBe(`${text}\n`)
  await close()
})

test('한글 조합 중에 미리보기가 갱신되거나 탭을 바꿔도 글자가 깨지지 않는다', async () => {
  const { page, tab, active, content, preview, source, toggle, close } = await start(['b.md', 'a.md'])
  // both in edit mode: the focus stays in the editor when the tab changes
  await tab('b.md').click()
  await toggle('edit')
  await tab('a.md').click()
  const cdp = await page.context().newCDPSession(page)
  const compose = (text) => cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
  await toggle('edit')
  await page.keyboard.press('Home')
  for (const text of ['ㅎ', '하', '한']) await compose(text)
  await expect.poll(async () => (await preview()).trim()).toBe('한가')   // drawn while still composing
  for (const text of ['한ㄱ', '한그', '한글']) await compose(text)
  await cdp.send('Input.insertText', { text: '한글' })
  expect(await source()).toBe('한글가\n')

  await compose('ㄴ')
  await compose('누')
  await content.evaluate((el) => {
    el.addEventListener('compositionend', () => { window.__endedIn = el.textContent }, { once: true })
  })
  await page.keyboard.press('Control+Tab')   // a click would end the syllable by itself
  // a syllable that goes on after the switch would end up in the other document
  expect(await page.evaluate(() => window.__endedIn)).toBe('한글누가')
  await page.waitForTimeout(100)
  expect(await source()).toBe('나\n')
  expect(await active.textContent()).toBe('b.md')
  for (const text of ['ㄷ', '다']) await compose(text)
  await cdp.send('Input.insertText', { text: '다' })
  expect(await source()).toBe('다나\n')
  await tab('a.md').click()
  expect(await source()).toBe('한글누가\n')
  await page.keyboard.press('Control+z')
  await expect.poll(source).not.toContain('누')
  await close()
})

test('한글 조합 중에 확대해도 조합이 끊기지 않는다', async () => {
  const { page, content, source, toggle, close } = await start(['a.md'])
  const cdp = await page.context().newCDPSession(page)
  const compose = (text) => cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
  const zoom = () => page.evaluate(() => Number(getComputedStyle(document.documentElement).getPropertyValue('--zoom')))
  await toggle('edit')
  await page.keyboard.press('Home')
  for (const text of ['ㅎ', '하']) await compose(text)
  await content.evaluate((el) => el.addEventListener('compositionend', () => { window.__ended = true }))
  await page.keyboard.press('Control+=')
  await expect.poll(zoom).toBe(1.1)
  await compose('한')
  await content.hover()
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -100)
  await page.keyboard.up('Control')
  await expect.poll(zoom).toBe(1.25)
  for (const text of ['한ㄱ', '한그', '한글']) await compose(text)
  expect(await page.evaluate(() => window.__ended)).toBeUndefined()
  await cdp.send('Input.insertText', { text: '한글' })
  expect(await source()).toBe('한글가\n')
  await close()
})

test('쓸 수 없는 명령의 단축키는 아무 일도 하지 않는다', async () => {
  const { page, mode, close } = await start([])
  await expect.poll(mode).toBe('empty')
  const errors = []
  page.on('pageerror', (e) => errors.push(e))
  await page.keyboard.press('Control+e')
  expect(await mode()).toBe('empty')
  expect(errors).toEqual([])
  await close()
})
