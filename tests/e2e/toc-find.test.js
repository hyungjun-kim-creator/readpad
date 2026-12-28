import fs from 'node:fs'
import { expect, test } from 'vitest'
import { launch } from './helpers.js'

// '제목 N' is on line 4N (counted from 0)
const long = Array.from({ length: 120 }, (_, i) => `## 제목 ${i}\n\n문단 ${i}\n`).join('\n')
// the same, with paragraphs that wrap over several rows
const wrapped = Array.from({ length: 60 }, (_, i) => `## 제목 ${i}\n\n${'긴 문단입니다. '.repeat(20 + (i % 7) * 10)}\n`).join('\n')

async function start(files, open = Object.keys(files), userData) {
  const s = await launch({ files, open, userData })
  const { page } = s
  const tabs = page.locator('#tabstrip [role=tab]')
  const links = page.locator('#toc a')
  const findbar = page.locator('#findbar')
  const v = {
    ...s,
    tabs,
    links,
    findbar,
    tab: (name) => tabs.filter({ hasText: name }),
    toc: page.locator('#toc'),
    link: (name) => page.locator('#toc').getByRole('link', { name, exact: true }),
    current: () => page.locator('#toc a[aria-current=true]').allTextContents(),
    input: findbar.locator('input'),
    count: () => page.locator('.find-count').textContent(),
    mode: () => page.locator('#workspace').getAttribute('data-mode'),
    toggle: async (expected) => {
      await page.keyboard.press('Control+e')
      await expect.poll(v.mode).toBe(expected)
    },
    // what has the keyboard focus
    focused: () => page.evaluate(() => {
      const el = document.activeElement
      if (el.matches('.cm-content')) return 'editor'
      if (el.closest('#findbar')) return `findbar ${el.tagName}`
      if (el.closest('.cm-search')) return `search ${el.name}`
      if (el.closest('#toc')) return `toc ${el.textContent}`
      if (el.matches('.tab')) return `tab ${el.textContent}`
      return el.id || el.tagName
    }),
    source: () => page.locator('.cm-line').evaluateAll((els) => els.map((el) => el.textContent).join('\n')),
    topLine: () => page.locator('.cm-scroller').evaluate((el) => {
      const y = el.getBoundingClientRect().top + 2
      const row = [...el.querySelectorAll('.cm-lineNumbers .cm-gutterElement')]
        .find((g) => g.offsetHeight && g.getBoundingClientRect().bottom > y)
      return Number(row.textContent) - 1
    }),
    scrollPreviewTo: (title) => page.getByRole('heading', { name: title, exact: true }).evaluate((el) => {
      const pane = document.getElementById('preview-pane')
      pane.scrollTop += el.getBoundingClientRect().top - pane.getBoundingClientRect().top
    }),
    seen: (title) => page.locator('#preview').getByRole('heading', { name: title, exact: true }).evaluate((el) => {
      const r = el.getBoundingClientRect()
      const pane = document.getElementById('preview-pane').getBoundingClientRect()
      return r.height > 0 && r.top >= pane.top - 2 && r.bottom <= pane.bottom
    }),
    zoom: () => page.evaluate(() => Number(getComputedStyle(document.documentElement).getPropertyValue('--zoom'))),
    highlighted: () => page.evaluate(() => [...CSS.highlights.get('find') ?? []]
      .map((r) => (r.startContainer.isConnected ? r.toString() : 'gone'))),
  }
  await expect.poll(() => tabs.count()).toBe(open.length)
  return v
}

const near = (actual, expected, by = 6) => expect(Math.abs(actual - expected), `${actual} should be ${expected}±${by}`).toBeLessThanOrEqual(by)
// Asked before what a key press from outside, into the open test window, would spoil.
const untouched = async ({ tabs }) => expect(await tabs.allTextContents(), '원문이 바뀌었다: 밖에서 누른 키?').toEqual(['a.md'])
const settle = async (page) => {
  for (let i = 0; i < 4; i++) await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

test('목차가 단계별로 나열된다', async () => {
  const { links, close } = await start({ 'a.md': '# 큰\n## 중\n### 작\n' })
  expect(await links.evaluateAll((els) => els.map((el) => el.dataset.level))).toEqual(['1', '2', '3'])
  expect(await links.allTextContents()).toEqual(['큰', '중', '작'])
  expect(await links.evaluateAll((els) => els.map((el) => el.dataset.id))).toEqual(['큰', '중', '작'])
  // indented by level
  const left = await links.evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).paddingLeft)))
  expect(left[0]).toBeLessThan(left[1])
  expect(left[1]).toBeLessThan(left[2])
  await close()
})

test('목차를 누르면 그 위치로 간다 (뷰어)', async () => {
  const { page, link, current, seen, focused, close } = await start({ 'long.md': long })
  await link('제목 50').click()
  await settle(page)
  expect(await seen('제목 50')).toBe(true)
  near(await page.getByRole('heading', { name: '제목 50', exact: true }).evaluate((el) =>
    el.getBoundingClientRect().top - document.getElementById('preview-pane').getBoundingClientRect().top), 0)
  await expect.poll(current).toEqual(['제목 50'])
  expect(await focused()).toBe('preview-pane')
  // the last one cannot reach the top, but it is the one that was chosen
  await link('제목 119').click()
  await expect.poll(current).toEqual(['제목 119'])
  expect(await seen('제목 119')).toBe(true)
  // by keyboard: the focus stays in the list
  await link('제목 3').focus()
  await page.keyboard.press('Enter')
  await expect.poll(current).toEqual(['제목 3'])
  expect(await seen('제목 3')).toBe(true)
  expect(await focused()).toBe('toc 제목 3')
  await close()
})

test('접힌 곳 안의 제목도 목차로 갈 수 있다', async () => {
  const { page, tab, link, current, seen, close } = await start({ 'b.md': '나\n', 'a.md': `${long}\n<details><summary>접음</summary>\n\n## 숨은\n\n</details>\n\n${long}` })
  await link('숨은').click()
  await settle(page)
  expect(await seen('숨은')).toBe(true)
  expect(await current()).toEqual(['숨은'])
  // drawn anew, the place is closed again
  await tab('b.md').click()
  await tab('a.md').click()
  await settle(page)
  expect(await page.locator('#preview details').getAttribute('open')).toBe(null)
  expect(await current()).toHaveLength(1)
  expect(await current()).not.toEqual(['숨은'])
  await close()
})

test('목차를 누르면 원문과 미리보기가 함께 간다 (편집)', async () => {
  const { page, link, current, seen, topLine, toggle, focused, close } = await start({ 'long.md': long })
  await toggle('edit')
  await link('제목 50').click()
  await settle(page)
  near(await topLine(), 200)
  expect(await seen('제목 50')).toBe(true)
  await expect.poll(current).toEqual(['제목 50'])
  expect(await focused()).toBe('editor')
  await close()
})

test('스크롤하면 현재 항목이 바뀐다', async () => {
  const { page, current, scrollPreviewTo, toggle, topLine, close } = await start({ 'long.md': long })
  await expect.poll(current).toEqual(['제목 0'])
  await scrollPreviewTo('제목 30')
  await expect.poll(current).toEqual(['제목 30'])
  // the item is brought into view in the list
  const itemSeen = () => page.locator('#toc a[aria-current=true]').evaluate((el) => {
    const r = el.getBoundingClientRect()
    const box = document.getElementById('toc').getBoundingClientRect()
    return r.top >= box.top - 1 && r.bottom <= box.bottom + 1   // scrollTop snaps to whole pixels
  })
  expect(await itemSeen()).toBe(true)
  // also when the place was left while the list was hidden
  await page.keyboard.press('Control+Shift+O')
  await scrollPreviewTo('제목 100')
  await settle(page)
  await page.keyboard.press('Control+Shift+O')
  await expect.poll(current).toEqual(['제목 100'])
  await expect.poll(itemSeen).toBe(true)
  await scrollPreviewTo('제목 30')
  await expect.poll(current).toEqual(['제목 30'])
  // the editor's scroll counts in edit mode
  await toggle('edit')
  await expect.poll(current).toEqual(['제목 30'])
  await page.locator('.cm-scroller').evaluate((el) => { el.scrollTop += 80 * el.querySelector('.cm-line').getBoundingClientRect().height })
  await expect.poll(async () => await current()).not.toEqual(['제목 30'])
  await settle(page)
  expect(await current()).toEqual([`제목 ${Math.floor((await topLine() + 0.5) / 4)}`])
  await close()
})

test('제목이 없으면 안내를 보인다', async () => {
  const { toc, close } = await start({ 'a.md': '본문뿐\n' })
  expect(await toc.textContent()).toBe('제목이 없습니다')
  expect(await toc.isVisible()).toBe(true)
  await close()
})

test('편집 중에 목차가 갱신된다', async () => {
  const { page, links, toggle, close } = await start({ 'a.md': '# 처음\n' })
  await toggle('edit')
  await page.keyboard.press('Control+End')
  await page.keyboard.type('\n# 추가')
  await expect.poll(() => links.allTextContents()).toEqual(['처음', '추가'])
  await close()
})

test('목차는 탭을 따라 바뀐다', async () => {
  const { tab, links, toc, close, page } = await start({ 'a.md': '# 가\n', 'b.md': '# 나\n' })
  expect(await links.allTextContents()).toEqual(['나'])
  await tab('a.md').click()
  expect(await links.allTextContents()).toEqual(['가'])
  await page.keyboard.press('Control+w')
  await page.keyboard.press('Control+w')
  await expect.poll(() => toc.isVisible()).toBe(false)
  await close()
})

test('목차 켜고 끄기는 기억된다', async () => {
  const first = await start({ 'a.md': '# 가\n' })
  const { page, toc, userData, focused, close } = first
  const checked = async () => {
    await page.locator('#menubar > button', { hasText: '보기' }).click()
    const value = await page.locator('#menubar [data-id="view.toggleToc"]').getAttribute('aria-checked')
    await page.locator('#menubar > button', { hasText: '보기' }).click()
    return value
  }
  expect(await toc.isVisible()).toBe(true)
  expect(await checked()).toBe('true')
  // hiding the list that has the focus gives it to the document
  await page.locator('#toc a').focus()
  await page.keyboard.press('Control+Shift+O')
  expect(await toc.isVisible()).toBe(false)
  expect(await focused()).toBe('preview-pane')
  expect(await checked()).toBe('false')
  await expect.poll(() => page.evaluate(async () => (await window.api.getSettings()).tocVisible)).toBe(false)
  await close()

  const again = await start({ 'a.md': '# 가\n' }, ['a.md'], userData)
  expect(await again.toc.isVisible()).toBe(false)
  await again.page.keyboard.press('Control+Shift+O')
  expect(await again.toc.isVisible()).toBe(true)
  await again.close()
})

test('뷰어에서 찾기', async () => {
  const { page, findbar, input, count, focused, highlighted, close } = await start({ 'long.md': long })
  expect(await findbar.isVisible()).toBe(false)
  await page.keyboard.press('Control+f')
  expect(await findbar.isVisible()).toBe(true)
  expect(await focused()).toBe('findbar INPUT')
  expect(await count()).toBe('0/0')
  await page.keyboard.type('제목 1')
  const n = await page.locator('#preview').evaluate((el) => el.textContent.split('제목 1').length - 1)
  expect(n).toBe(31)
  expect(await count()).toBe(`1/${n}`)
  await page.keyboard.press('Enter')
  expect(await count()).toBe(`2/${n}`)
  await page.keyboard.press('Shift+Enter')
  expect(await count()).toBe(`1/${n}`)
  expect(await page.evaluate(() => CSS.highlights.has('find'))).toBe(true)
  expect(await highlighted()).toEqual(Array(n).fill('제목 1'))
  // the current one is brought into view, wrapping around at the ends
  const currentSeen = () => page.evaluate(() => {
    const [range] = CSS.highlights.get('find-current')
    const r = range.getBoundingClientRect()
    const pane = document.getElementById('preview-pane').getBoundingClientRect()
    return r.top >= pane.top && r.bottom <= pane.bottom
  })
  await page.keyboard.press('Shift+Enter')
  expect(await count()).toBe(`${n}/${n}`)
  expect(await currentSeen()).toBe(true)
  await findbar.getByRole('button', { name: '다음' }).click()
  expect(await count()).toBe(`1/${n}`)
  expect(await currentSeen()).toBe(true)
  await findbar.getByRole('button', { name: '이전' }).click()
  expect(await count()).toBe(`${n}/${n}`)
  expect(await focused()).toBe('findbar INPUT')
  await page.keyboard.press('Escape')
  expect(await findbar.isVisible()).toBe(false)
  expect(await page.evaluate(() => [CSS.highlights.has('find'), CSS.highlights.has('find-current')])).toEqual([false, false])
  expect(await focused()).toBe('preview-pane')

  // opened again: the old query, and the first match from what is in view
  await page.locator('#preview-pane').evaluate((el) => { el.scrollTop = el.scrollHeight })
  await settle(page)
  await page.keyboard.press('Control+f')
  expect(await input.inputValue()).toBe('제목 1')
  expect(Number((await count()).split('/')[0])).toBeGreaterThan(20)
  expect(await currentSeen()).toBe(true)
  // Escape closes it from the document too
  await page.locator('#preview').click()
  await page.keyboard.press('Escape')
  expect(await findbar.isVisible()).toBe(false)
  await page.keyboard.press('Control+f')
  await findbar.getByRole('button', { name: '닫기' }).click()
  expect(await findbar.isVisible()).toBe(false)
  await close()
})

test('찾기는 접힌 곳을 펼치고 넓은 코드의 가로 위치도 맞춘다', async () => {
  const { page, close } = await start({ 'a.md': `<details><summary>접음</summary>\n\n바늘\n\n</details>\n\n\`\`\`\n${'x'.repeat(600)} 실\n\`\`\`\n` })
  await page.keyboard.press('Control+f')
  await page.keyboard.type('바늘')
  expect(await page.locator('#preview details').getAttribute('open')).toBe('')
  await page.locator('#findbar input').fill('실')
  expect(await page.locator('#preview pre').evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  await close()
})

test('굵은 글씨와 색칠한 코드에 걸친 글도 찾아 강조하고 보여 준다', async () => {
  const doc = `**설치**를 합니다.\n\n\`npm\` 명령  \n다음 줄\n\n${long}\n<details><summary>접음</summary>\n\n숨은 **바**늘\n\n</details>\n\n\`\`\`js\nconst x = "a"\n\`\`\`\n`
  const { page, input, count, highlighted, close } = await start({ 'a.md': doc })
  await page.keyboard.press('Control+f')
  for (const [query, text] of [['설치를', '설치를'], ['npm 명령', 'npm 명령'], ['명령 다음', '명령\n다음'], ['const x', 'const x'], ['바늘', '바늘']]) {
    await input.fill(query)
    expect(await count(), query).toBe('1/1')
    expect(await highlighted(), query).toEqual([text])
    expect(await page.evaluate(() => {
      const [range] = CSS.highlights.get('find-current')
      const r = range.getBoundingClientRect()
      const pane = document.getElementById('preview-pane').getBoundingClientRect()
      return r.height > 0 && r.top >= pane.top && r.bottom <= pane.bottom
    }), query).toBe(true)
  }
  await input.fill('합니다. npm')   // two paragraphs
  expect(await count()).toBe('0/0')
  await close()
})

test('찾기 창이 열린 채 탭을 바꾸면 다시 찾고, 뷰어를 벗어나면 닫힌다', async () => {
  const { page, tab, findbar, count, highlighted, toggle, close } =
    await start({ 'b.md': '바늘\n', 'a.md': '바늘 바늘\n' })
  await page.keyboard.press('Control+f')
  await page.keyboard.type('바늘')
  expect(await count()).toBe('1/2')
  await tab('b.md').click()
  expect(await findbar.isVisible()).toBe(true)
  expect(await count()).toBe('1/1')
  expect(await highlighted()).toEqual(['바늘'])
  await toggle('edit')
  expect(await findbar.isVisible()).toBe(false)
  expect(await page.evaluate(() => CSS.highlights.has('find'))).toBe(false)
  await toggle('view')
  expect(await findbar.isVisible()).toBe(false)
  // a tab in edit mode closes it as well
  await toggle('edit')
  await tab('a.md').click()
  await page.keyboard.press('Control+f')
  await tab('b.md').click()
  expect(await findbar.isVisible()).toBe(false)
  // closing the last tab
  await toggle('view')
  await page.keyboard.press('Control+f')
  await page.keyboard.press('Control+w')
  await page.keyboard.press('Control+w')
  await expect.poll(() => findbar.isVisible()).toBe(false)
  expect(await page.evaluate(() => document.activeElement.id)).toBe('empty-open')
  await close()
})

test('디스크에서 다시 불러와도 초점은 찾기 칸에 남고 다시 찾는다', async () => {
  const { page, path, count, focused, highlighted, close } = await start({ 'a.md': '바늘 바늘\n' })
  await page.keyboard.press('Control+f')
  await page.keyboard.type('바늘')
  expect(await count()).toBe('1/2')
  fs.writeFileSync(path('a.md'), '# 새\n\n바늘 바늘 바늘\n')
  await expect.poll(count).toBe('1/3')
  expect(await highlighted()).toEqual(['바늘', '바늘', '바늘'])
  expect(await focused()).toBe('findbar INPUT')
  await page.keyboard.type('!')
  expect(await count()).toBe('0/0')
  await close()
})

test('찾기 칸에서 친 글자와 단축키는 문서를 고치지 않는다', async () => {
  const { page, tabs, source, toggle, input, close } = await start({ 'a.md': '가\n' })
  await toggle('edit')
  await page.keyboard.type('abc')
  await toggle('view')
  await page.keyboard.press('Control+f')
  await page.keyboard.type('xy')
  for (let i = 0; i < 8; i++) await page.keyboard.press('Control+z')
  for (const key of ['Control+y', 'Control+h', 'Control+a', 'Backspace', 'Enter', 'Control+z', 'Control+z', 'Control+z']) await page.keyboard.press(key)
  await settle(page)
  expect(await input.isVisible()).toBe(true)
  expect(await tabs.allTextContents()).toEqual(['a.md ●'])
  await toggle('edit')
  expect(await source()).toBe('abc가\n')
  await close()
})

test('편집 모드의 찾기와 바꾸기', async () => {
  const { page, source, toggle, focused, close } = await start({ 'a.md': '가 가\n' })
  await toggle('edit')
  await page.keyboard.press('Control+f')
  const search = page.locator('.cm-search')
  expect(await search.isVisible()).toBe(true)
  expect(await page.locator('#findbar').isVisible()).toBe(false)
  expect(await focused()).toBe('search search')
  expect(await search.locator('[name=search]').getAttribute('placeholder')).toBe('찾기')
  expect(await search.locator('button[name=replaceAll]').textContent()).toBe('모두 바꾸기')
  await page.keyboard.press('Escape')
  expect(await search.count()).toBe(0)
  await page.keyboard.press('Control+h')
  expect(await focused()).toBe('search replace')
  await page.keyboard.press('Control+f')
  expect(await focused()).toBe('search search')
  await page.keyboard.type('가')
  await page.keyboard.press('Control+h')
  expect(await focused()).toBe('search replace')
  await page.keyboard.type('나')
  await search.locator('button[name=replaceAll]').click()
  await expect.poll(source).toBe('나 나\n')
  await close()
})

test('원문 찾기 창이 열려 있어도 초점을 빼앗거나 잃지 않는다', async () => {
  const { page, path, tab, source, toggle, focused, close } = await start({ 'b.md': '나\n', 'a.md': '가\n' })
  await toggle('edit')
  await page.keyboard.press('Control+f')
  // arrows in the tab strip go on past the tab whose search panel is drawn again
  await tab('a.md').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  expect(await focused()).toBe('tab a.md')
  await close()
})

test('다시 불러와도 원문 찾기 창과 입력 자리는 그대로, 친 글자는 문서에 가지 않는다', async () => {
  const { page, path, tabs, source, toggle, focused, close } = await start({ 'a.md': '하나 둘\n' })
  const search = page.locator('.cm-search input[name=search]')
  const replace = page.locator('.cm-search input[name=replace]')
  const reload = async (text) => {
    fs.writeFileSync(path('a.md'), text)
    await expect.poll(source).toBe(text)
  }
  await toggle('edit')
  await page.keyboard.press('Control+f')
  await page.keyboard.type('하')
  await reload('하나 둘 셋\n')
  expect(await focused()).toBe('search search')
  await page.keyboard.type('나')
  await page.keyboard.press('Enter')
  expect(await search.inputValue()).toBe('하나')
  expect(await source()).toBe('하나 둘 셋\n')
  expect(await tabs.allTextContents()).toEqual(['a.md'])

  // the replace field, and the caret inside it
  await replace.click()
  await page.keyboard.type('가다')
  await page.keyboard.press('ArrowLeft')
  await reload('하나 넷\n')
  expect(await focused()).toBe('search replace')
  await page.keyboard.type('나')
  expect([await search.inputValue(), await replace.inputValue()]).toEqual(['하나', '가나다'])
  expect(await source()).toBe('하나 넷\n')

  // a button of the panel, which has no caret
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.cm-search button[name=next]').click()
  await reload('하나 셋째\n')
  expect(await focused()).toBe('search next')
  expect(errors).toEqual([])

  // typing in the text goes on there, with the panel still open
  await page.locator('.cm-line').first().click()
  await reload('하나 다섯\n')
  expect(await focused()).toBe('editor')
  expect([await search.inputValue(), await replace.inputValue()]).toEqual(['하나', '가나다'])

  // the focus was in a menu or behind the help dialog meanwhile
  await search.focus()
  await page.keyboard.press('Alt')
  await page.keyboard.press('ArrowDown')
  await reload('하나 여섯\n')
  await page.keyboard.press('Escape')
  expect(await focused()).toBe('search search')
  await page.locator('#menubar > button', { hasText: '도움말' }).click()
  await page.locator('#menubar [data-id="help.shortcuts"]').click()
  await reload('하나 일곱\n')
  await page.keyboard.press('Escape')
  await expect.poll(focused).toBe('search search')
  expect(await source()).toBe('하나 일곱\n')
  await close()
})

test('목차, 상태 줄, 찾기 창의 빈 곳을 눌러도 초점은 그대로', async () => {
  const { page, toc, findbar, toggle, focused, source, close } = await start({ 'a.md': '# 가\n\n[기타](mailto:a@b.c)\n' })
  await page.locator('#preview').getByRole('link', { name: '기타' }).click()
  const status = page.locator('body > #statusbar')
  await expect.poll(() => status.textContent()).toContain('열 수 없는 링크')
  await page.locator('#preview-pane').focus()
  const emptyToc = async () => toc.click({ position: { x: 100, y: (await toc.boundingBox()).height - 100 } })
  for (const click of [emptyToc, () => status.click()]) {
    await click()
    expect(await focused()).toBe('preview-pane')
  }
  await page.keyboard.press('Control+f')
  for (const click of [emptyToc, () => status.click(), () => findbar.click({ position: { x: 3, y: 20 } }), () => page.locator('.find-count').click()]) {
    await click()
    expect(await focused()).toBe('findbar INPUT')
  }
  await toggle('edit')
  await emptyToc()
  await status.click()
  await page.locator('#toc a').click()
  expect(await focused()).toBe('editor')
  await page.keyboard.type('Q')
  expect((await source()).split('Q')).toHaveLength(2)
  await close()
})

test('확대와 축소는 기억된다', async () => {
  const first = await start({ 'a.md': '가\n' })
  const { page, zoom, userData, close } = first
  const press = async (key, expected) => {
    await page.keyboard.press(key)
    await expect.poll(zoom).toBeCloseTo(expected, 2)
  }
  await press('Control+=', 1.1)
  await press('Control+0', 1)
  await press('Control+-', 0.9)
  await expect.poll(() => page.evaluate(async () => (await window.api.getSettings()).zoom)).toBeCloseTo(0.9, 2)
  await close()
  const again = await start({ 'a.md': '가\n' }, ['a.md'], userData)
  await expect.poll(again.zoom).toBeCloseTo(0.9, 2)
  await again.close()
})

test('한계를 넘겨 눌러도 쌓이지 않는다', async () => {
  const { page, zoom, close } = await start({ 'a.md': '가\n' })
  for (let i = 0; i < 15; i++) await page.keyboard.press('Control+=')
  await expect.poll(zoom).toBeCloseTo(3, 2)
  await page.keyboard.press('Control+-')
  await expect.poll(zoom).toBeCloseTo(2.5, 2)
  for (let i = 0; i < 25; i++) await page.keyboard.press('Control+-')
  await expect.poll(zoom).toBeCloseTo(0.5, 2)
  await page.keyboard.press('Control+=')
  await expect.poll(zoom).toBeCloseTo(0.67, 2)
  // two steps there and back, then the reset
  for (const key of ['Control+0', 'Control+=', 'Control+=', 'Control+-', 'Control+-', 'Control+0', 'Control+=']) await page.keyboard.press(key)
  await expect.poll(zoom).toBeCloseTo(1.1, 2)
  await close()
})

const zoomTo = async ({ page, zoom }, key, factor) => {
  for (let i = 0; i < 12 && await zoom() !== factor; i++) await page.keyboard.press(key)
  expect(await zoom()).toBe(factor)
  await settle(page)
}

test('확대하면 글만 커진다', async () => {
  const s = await start({ 'a.md': '# 제목\n\n한 줄 문단\n' })
  const { page, toggle, close } = s
  await toggle('edit')
  await page.keyboard.press('Control+h')
  const measure = () => page.evaluate(() => {
    const size = (el) => { const { width, height } = el.getBoundingClientRect(); return [width, height] }
    const font = (selector) => { const { fontSize, lineHeight } = getComputedStyle(document.querySelector(selector)); return [fontSize, lineHeight] }
    return {
      text: document.querySelector('#preview p').getBoundingClientRect().height,
      source: font('.cm-content'),
      numbers: font('.cm-gutters')[0],
      others: ['#topbar button', '.tab', '#toc a', '.cm-search input'].map((selector) => [...document.querySelectorAll(selector)].map(size)),
    }
  })
  await settle(page)
  const before = await measure()
  for (const sizes of before.others) expect(sizes.length).toBeGreaterThan(0)
  await zoomTo(s, 'Control+=', 1.5)
  const after = await measure()
  near(after.text / before.text, 1.5, 0.03)
  expect(after.source).toEqual(['20.25px', '36px'])
  expect(after.numbers).toBe('18px')
  expect(after.others).toEqual(before.others)
  await close()
})

test('어떤 비율에서도 문서 둘레의 여백은 같다', async () => {
  const s = await start({ 'a.md': '# 제목\n\n문단\n' })
  const { page, close } = s
  const margins = () => page.evaluate(() => {
    const rect = (el) => el.getBoundingClientRect()
    const preview = document.getElementById('preview')
    const first = rect(preview.firstElementChild)
    return { top: first.top - rect(document.getElementById('preview-pane')).top, left: first.left - rect(preview).left }
  })
  for (const [key, factor] of [['Control+=', 3], ['Control+-', 0.5]]) {
    await zoomTo(s, key, factor)
    const { top, left } = await margins()
    near(top, 56, 1)
    near(left, 48, 1)
  }
  await page.keyboard.press('Control+f')
  expect(await page.evaluate(() => document.getElementById('preview').firstElementChild.getBoundingClientRect().top
    - document.getElementById('findbar').getBoundingClientRect().bottom)).toBeGreaterThan(0)
  await close()
})

test('목차로 간 제목은 확대하고 축소해도 찾기 창 아래에 있다', async () => {
  const s = await start({ 'short.md': '# 가\n\n## 나\n\n끝\n', 'a.md': long })
  const { page, zoom, link, current, tab, close } = s
  const gap = (title) => page.getByRole('heading', { name: title, exact: true }).evaluate((el) =>
    el.getBoundingClientRect().top - document.querySelector('body > #findbar').getBoundingClientRect().bottom)
  // every step down to 50%, then up to 300%
  const everyStep = async (title, check) => {
    for (const [key, end] of [['Control+-', 0.5], ['Control+=', 3]]) {
      for (let i = 0; i < 12 && await zoom() !== end; i++) {
        await page.keyboard.press(key)
        await settle(page)
        check(await gap(title), `${title} ${await zoom()}`)
        expect(await current(), `${title} ${await zoom()}`).toEqual([title])
      }
      expect(await zoom()).toBe(end)
    }
    await page.keyboard.press('Control+0')
    await settle(page)
  }
  const jump = async (title) => {
    await link(title).click()
    await settle(page)
    near(await gap(title), 8, 2)
  }
  const below = (by, where) => expect(by, where).toBeGreaterThanOrEqual(0)
  const rightBelow = (by, where) => expect(Math.abs(by - 8), `${where}: ${by}`).toBeLessThanOrEqual(2)
  await page.keyboard.press('Control+f')
  await jump('제목 50')
  await everyStep('제목 50', rightBelow)
  // the last one cannot reach the top
  await link('제목 119').click()
  await settle(page)
  await everyStep('제목 119', below)
  await resize(s, 400, 300)
  await jump('제목 50')
  await everyStep('제목 50', rightBelow)
  // nothing to scroll at the smaller sizes
  await tab('short.md').click()
  await link('나').click()
  await settle(page)
  await everyStep('나', below)
  await close()
})

test('Ctrl을 누른 채 휠을 굴리면 한 칸에 한 단계씩 바뀐다', async () => {
  const s = await start({ ...Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`${i}.md`, '가\n'])), 'a.md': long })
  const { page, zoom, tab, toggle, close } = s
  const scrolled = (selector, side = 'scrollTop') => page.locator(selector).evaluate((el, side) => el[side], side)
  const wheel = async (by, factor) => {
    await page.mouse.wheel(0, by)
    await expect.poll(zoom, `${by}`).toBe(factor)
    await settle(page)
    expect(await zoom(), `${by}`).toBe(factor)
  }
  const oneByOne = async (selector) => {
    await page.locator(selector).hover()
    await page.keyboard.down('Control')
    await wheel(-100, 1.1)
    await wheel(-100, 1.25)
    await wheel(100, 1.1)
    await wheel(100, 1)
    await page.keyboard.up('Control')
    expect(await scrolled(selector)).toBe(0)
  }
  await oneByOne('#preview-pane')

  await page.keyboard.down('Control')
  // in pieces, as from a touchpad
  await wheel(-10, 1)
  await wheel(-10, 1)
  await wheel(-10, 1.1)
  await wheel(-10, 1.1)
  await wheel(10, 1.1)
  await wheel(-1000, 1.25)
  await wheel(100, 1.1)
  await wheel(100, 1)
  // what is left of a turn the other way does not count against the next notch
  await wheel(-29, 1)
  await wheel(33, 0.9)
  await wheel(-33, 1)

  // the last tab is the active one, so the strip is scrolled to its end
  const left = await scrolled('#tabstrip', 'scrollLeft')
  expect(left).toBeGreaterThan(200)
  await tab('a.md').hover()
  await wheel(-100, 1.1)
  expect(await scrolled('#tabstrip', 'scrollLeft')).toBe(left)
  await wheel(100, 1)

  await page.evaluate(() => document.getElementById('help-dialog').showModal())
  await page.locator('#help-dialog').hover()
  await wheel(-100, 1)
  await page.keyboard.up('Control')
  await page.keyboard.press('Escape')

  await page.locator('#preview-pane').hover()
  await wheel(300, 1)
  await expect.poll(() => scrolled('#preview-pane')).toBeGreaterThan(100)

  await page.locator('#preview-pane').evaluate((el) => { el.scrollTop = 0 })
  await toggle('edit')
  await oneByOne('.cm-scroller')
  await close()
})

test('확대한 편집기에서 누른 자리에 커서가 선다', async () => {
  const lines = Array.from({ length: 16 }, (_, i) => `가나다라마 ${i}`)
  const s = await start({ 'a.md': lines.join('\n') })
  const { page, source, toggle, close } = s
  await toggle('edit')
  await zoomTo(s, 'Control+=', 1.5)
  const { x, y } = await page.locator('.cm-line').nth(14).evaluate((el) => {
    const range = document.createRange()
    range.setStart(el.firstChild, 2)
    range.setEnd(el.firstChild, 3)
    const { left, top, height } = range.getBoundingClientRect()
    return { x: left + 1, y: top + height / 2 }
  })
  await page.mouse.click(x, y)
  await page.keyboard.type('X')
  await expect.poll(source).toBe(lines.with(14, '가나X다라마 14').join('\n'))
  await close()
})

test('확대하거나 축소해도 넓은 코드에서 찾은 곳이 보인다', async () => {
  const s = await start({ 'a.md': `\`\`\`\n${'x'.repeat(150)}바늘${'x'.repeat(300)}바늘${'x'.repeat(100)}\n\`\`\`\n` })
  const { page, count, close } = s
  await page.keyboard.press('Control+f')
  await page.keyboard.type('바늘')
  for (const [key, factor] of [['Control+=', 3], ['Control+-', 0.5]]) {
    await zoomTo(s, key, factor)
    for (const at of ['2/2', '1/2']) {
      await page.keyboard.press('Enter')
      expect(await count()).toBe(at)
      expect(await page.evaluate(() => {
        const [range] = CSS.highlights.get('find-current')
        const { left, right } = range.getBoundingClientRect()
        const box = document.querySelector('#preview pre').getBoundingClientRect()
        return left >= box.left && right <= box.right
      }), `${factor} ${at}`).toBe(true)
    }
  }
  await close()
})

// the paragraph that crosses the top of the preview, and how far into it that is
const reading = (page) => page.evaluate(() => {
  const top = document.getElementById('preview-pane').getBoundingClientRect().top
  const paragraphs = [...document.querySelectorAll('#preview p')]
  const i = paragraphs.findIndex((p) => p.getBoundingClientRect().bottom > top)
  const r = paragraphs[i].getBoundingClientRect()
  return { i, part: (top - r.top) / r.height }
})

async function expectKept(s, change) {
  const { page, mode, topLine } = s
  await settle(page)
  const before = await reading(page)
  const line = await mode() === 'edit' ? await topLine() : null
  for (const [keys, done] of change) {
    await page.keyboard.press(keys)
    await done()
    await settle(page)
    const now = await reading(page)
    expect(now.i, keys).toBe(before.i)
    near(now.part, before.part, 0.15)
    if (line !== null) expect(await topLine(), keys).toBe(line)
  }
}

// paragraphs of several screens each
const tall = Array.from({ length: 16 }, (_, i) => `## 제목 ${i}\n\n${'긴 문단입니다. '.repeat(400)}\n`).join('\n')

for (const editing of [false, true]) {
  test(`목차를 켜고 끄거나 확대해도 보던 위치가 유지된다 (${editing ? '편집' : '뷰어'})`, async () => {
    const s = await start({ 'wrapped.md': editing ? tall : wrapped })
    const { page, toc, zoom, toggle } = s
    if (editing) {
      await toggle('edit')
      await s.scrollPreviewTo('제목 12')
      await settle(page)
      // far into the source line of one paragraph, which the editor wraps over many rows
      await page.locator('.cm-scroller').evaluate((el) => {
        const top = el.getBoundingClientRect().top
        const line = [...el.querySelectorAll('.cm-line')]
          .find((l) => l.textContent.length > 100 && l.getBoundingClientRect().top >= top)
        el.scrollTop += line.getBoundingClientRect().top - top + line.offsetHeight * 0.8
      })
    } else {
      await s.scrollPreviewTo('제목 40')
      await page.locator('#preview-pane').evaluate((el) => { el.scrollTop += 90 })
    }
    const shown = (visible) => () => expect.poll(() => toc.isVisible()).toBe(visible)
    const zoomed = (factor) => () => expect.poll(zoom).toBeCloseTo(factor, 2)
    await expectKept(s, [
      ['Control+Shift+O', shown(false)],
      ['Control+Shift+O', shown(true)],
      ['Control+=', zoomed(1.1)],
      ['Control+=', zoomed(1.25)],
      ['Control+0', zoomed(1)],
      ['Control+-', zoomed(0.9)],
      ['Control+0', zoomed(1)],
    ])
    await s.close()
  })
}

test('문서 끝을 보던 중에 목차를 켜고 끄거나 확대해도 끝이 보인다', async () => {
  const { page, zoom, toc, toggle, seen, close } = await start({ 'wrapped.md': `${wrapped}\n## 끝\n` })
  await toggle('edit')
  await page.keyboard.press('Control+End')
  const atEnd = async () => {
    await settle(page)
    expect(await seen('끝')).toBe(true)
    expect(await page.locator('.cm-scroller').evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(20)
  }
  await atEnd()
  await page.keyboard.press('Control+Shift+O')
  await expect.poll(() => toc.isVisible()).toBe(false)
  await atEnd()
  await page.keyboard.press('Control+=')
  await expect.poll(zoom).toBeCloseTo(1.1, 2)
  await atEnd()
  await close()
})

test('찾기 창이 열려 있어도 메뉴의 Alt, Enter, Esc 는 메뉴가 쓴다', async () => {
  const { page, findbar, count, focused, mode, close } = await start({ 'a.md': '바늘 바늘\n' })
  await page.keyboard.press('Control+f')
  await page.keyboard.type('바늘')
  await page.keyboard.press('Alt')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Escape')
  expect(await findbar.isVisible()).toBe(true)
  expect(await focused()).toBe('findbar INPUT')
  // 편집 > 찾기 by keyboard
  for (const key of ['Alt', 'ArrowRight', 'ArrowDown', 'End', 'ArrowUp']) await page.keyboard.press(key)
  await page.keyboard.press('Enter')
  expect(await page.locator('#menubar [role=menu]').count()).toBe(0)
  expect(await focused()).toBe('findbar INPUT')
  expect(await count()).toBe('1/2')
  expect(await mode()).toBe('view')
  await close()
})

// 60 short sections, the last one is '제목 59'
const short = Array.from({ length: 60 }, (_, i) => `## 제목 ${i}\n\n문단 ${i}\n`).join('\n')
const toEnd = (page) => page.locator('#preview-pane').evaluate((el) => { el.scrollTop = el.scrollHeight })

// how far the bottom of the preview is from the end of the document
const toGo = (page) => page.locator('#preview-pane').evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)
const fromTop = (page, selector) => page.locator(selector).evaluate((el) =>
  el.getBoundingClientRect().top - document.getElementById('preview-pane').getBoundingClientRect().top)

for (const mode of ['view', 'edit']) {
  test(`미리보기를 손으로 끝까지 내리고 확대해도 끝이 보인다 (${mode})`, async () => {
    const s = await start({ 'b.md': '나\n', 'a.md': short })
    const { page, zoom, tab, toggle, close } = s
    if (mode === 'edit') await toggle('edit')
    await toEnd(page)
    await settle(page)
    const atEnd = async (when) => {
      await settle(page)
      expect(await toGo(page), when).toBeLessThanOrEqual(2)
    }
    for (const key of ['Control+=', 'Control+=', 'Control+=', 'Control+=', 'Control+-', 'Control+Shift+O']) {
      await page.keyboard.press(key)
      await atEnd(`${key} ${await zoom()}`)
    }
    await tab('b.md').click()
    await tab('a.md').click()
    await atEnd('another tab')
    // a little up by hand: from then on that place is kept
    await page.locator('#preview-pane').evaluate((el) => { el.scrollTop -= 200 })
    await settle(page)
    await page.keyboard.press('Control+=')
    await settle(page)
    expect(await toGo(page)).toBeGreaterThan(200)
    await close()
  })
}

test('끝을 보다가 다 보일 때까지 축소하고 다시 확대하면 끝이 보인다', async () => {
  const s = await start({ 'b.md': '나\n', 'a.md': Array.from({ length: 8 }, (_, i) => `## 제목 ${i}\n\n문단 ${i}\n`).join('\n') })
  const { page, tab, close } = s
  for (const leave of [false, true]) {
    await toEnd(page)
    await settle(page)
    await zoomTo(s, 'Control+-', 0.5)
    expect(await page.locator('#preview-pane').evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
    if (leave) {
      await tab('b.md').click()
      await tab('a.md').click()
    }
    await zoomTo(s, 'Control+=', 1.25)
    expect(await toGo(page), `${leave}`).toBeLessThanOrEqual(2)
    expect(await page.locator('#preview-pane').evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  }
  await close()
})

test('끝에서 확대하거나 목차를 끈 뒤 접힌 곳에서 찾은 말이 화면에 남는다', async () => {
  // the match in the folded part comes out in view, with several screens below it
  const doc = `${short}\n바늘\n\n<details><summary>접음</summary>\n\n바늘 속말\n\n${short.slice(0, short.indexOf('## 제목 20'))}\n</details>\n\n끝\n`
  for (const key of ['Control+=', 'Control+Shift+O']) {
    for (const [word, found] of [['속말', '1/1'], ['바늘', '2/2']]) {
      const s = await start({ 'a.md': doc })
      const { page, input, count, close } = s
      await toEnd(page)
      await settle(page)
      await page.keyboard.press(key)
      await settle(page)
      await page.keyboard.press('Control+f')
      await input.fill(word)   // at once, as when it is pasted
      if (found === '2/2') await page.keyboard.press('Enter')
      await settle(page)
      expect(await count()).toBe(found)
      const [top, bottom, height] = await page.evaluate(() => {
        const pane = document.getElementById('preview-pane').getBoundingClientRect()
        const [range] = CSS.highlights.get('find-current')
        const r = range.getBoundingClientRect()
        return [r.top - pane.top, r.bottom - pane.top, pane.height]
      })
      expect.soft(top, `${key} ${word}`).toBeGreaterThanOrEqual(0)
      expect.soft(bottom, `${key} ${word}`).toBeLessThanOrEqual(height)
      await close()
    }
  }
})

test('끝 가까이에서 축소했다가 되돌리면 보던 제목이 맨 위로 돌아온다', async () => {
  const s = await start({ 'a.md': short })
  const { page, scrollPreviewTo, close } = s
  await scrollPreviewTo('제목 53')
  await settle(page)
  await zoomTo(s, 'Control+-', 0.5)
  expect(await toGo(page)).toBeLessThanOrEqual(2)   // the heading cannot be at the top here
  expect(await fromTop(page, '#preview h2 >> nth=53')).toBeGreaterThan(50)
  await zoomTo(s, 'Control+=', 1)
  near(await fromTop(page, '#preview h2 >> nth=53'), 0, 2)
  await close()
})

test('목차나 링크로 간 곳은 문서 끝이 함께 보여도 확대할 때 남는다', async () => {
  const s = await start({ 'a.md': `[가기](#여기)\n\n${short}\n<a id="여기">닻</a>\n\n${short.slice(0, short.indexOf('## 제목 3')).replaceAll('제목', '끝')}` })
  const { page, link, close } = s
  await page.locator('#preview a').first().click()
  await settle(page)
  expect(await toGo(page)).toBeLessThanOrEqual(2)
  await zoomTo(s, 'Control+=', 3)
  near(await fromTop(page, '#preview [id="여기"]'), 0, 12)
  await zoomTo(s, 'Control+-', 1)
  // a window in which the heading is at the top and the end at the bottom
  await link('끝 0').click()
  await settle(page)
  const [width, height] = await page.evaluate(() => [innerWidth, innerHeight])
  await resize(s, width, height - Math.round(await fromTop(page, '#preview h2 >> nth=60')))
  await link('끝 0').click()
  await settle(page)
  near(await fromTop(page, '#preview h2 >> nth=60'), 0, 1)
  expect(await toGo(page)).toBeLessThanOrEqual(1)
  await zoomTo(s, 'Control+=', 1.5)
  near(await fromTop(page, '#preview h2 >> nth=60'), 0, 2)
  await close()
})

test('목차로 간 제목 위에 글을 치고 확대해도 친 글이 미리보기에 남는다', async () => {
  const s = await start({ 'a.md': long })
  const { page, link, scrollPreviewTo, toggle, close } = s
  await toggle('edit')
  await scrollPreviewTo('제목 48')
  await settle(page)
  await page.locator('.cm-line').filter({ hasText: /^## 제목 50$/ }).click()
  await page.keyboard.press('Home')
  await link('제목 50').click()
  await settle(page)
  await page.keyboard.type('새 글\n\n'.repeat(8))
  const typed = page.locator('#preview p', { hasText: '새 글' })
  await expect.poll(() => typed.count()).toBe(8)
  await settle(page)
  const before = await fromTop(page, '#preview p:text-is("새 글") >> nth=0')
  expect(before).toBeGreaterThanOrEqual(0)
  await page.keyboard.press('Control+=')
  await settle(page)
  near(await fromTop(page, '#preview p:text-is("새 글") >> nth=0'), before, 6)
  await close()
})

test('문서 끝에서는 마지막 제목이 현재 항목이다', async () => {
  const s = await start({ 'b.md': '나\n', 'a.md': short })
  const { page, tab, current, toggle, close } = s
  const last = () => expect.poll(current).toEqual(['제목 59'])
  // by hand in view mode, and back from another tab
  await toEnd(page)
  await last()
  await tab('b.md').click()
  await tab('a.md').click()
  await settle(page)
  await last()
  // Ctrl+End in edit mode, then another tab, then view mode
  await page.locator('#preview-pane').evaluate((el) => { el.scrollTop = 0 })
  await expect.poll(current).toEqual(['제목 0'])
  await toggle('edit')
  await page.keyboard.press('Control+End')
  await last()
  await tab('b.md').click()
  await tab('a.md').click()
  await settle(page)
  await last()
  await toggle('view')
  await settle(page)
  await last()
  // by hand in the preview in edit mode
  await page.locator('#preview-pane').evaluate((el) => { el.scrollTop = 0 })
  await toggle('edit')
  await expect.poll(current).toEqual(['제목 0'])
  await toEnd(page)
  await settle(page)
  await last()
  await close()
})

test('목차로 간 제목은 끝이라 못 올라가도 스크롤하기 전까지 현재 항목이다', async () => {
  for (const mode of ['view', 'edit']) {
    const s = await start({ 'a.md': short })
    const { page, link, current, toggle, close } = s
    if (mode === 'edit') await toggle('edit')
    await link('제목 57').click()
    await settle(page)
    expect(await current()).toEqual(['제목 57'])
    await page.keyboard.press('Control+Shift+O')
    await page.keyboard.press('Control+Shift+O')
    await settle(page)
    expect(await current()).toEqual(['제목 57'])
    // the user scrolls: a little up, and back to the end
    await page.locator('#preview-pane').evaluate((el) => { el.scrollTop -= 200 })
    await expect.poll(current).not.toEqual(['제목 57'])
    await toEnd(page)
    await expect.poll(current).toEqual(['제목 59'])
    await close()
  }
})

test('창에 다 들어가는 문서는 끝이 아니라 처음 제목이 현재 항목이다', async () => {
  const { page, current, toggle, close } = await start({ 'a.md': '# 가\n\n## 나\n\n글\n' })
  await settle(page)
  expect(await current()).toEqual(['가'])
  await toggle('edit')
  await page.keyboard.press('Control+End')
  await settle(page)
  expect(await current()).toEqual(['가'])
  await close()
})

test('긴 문단 뒤의 제목은 맨 위에 닿아야 현재 항목이 된다', async () => {
  const doc = `## 앞\n\n${'긴 문단입니다. '.repeat(400)}\n\n## 뒤\n\n${short}`
  const { page, current, scrollPreviewTo, close } = await start({ 'a.md': doc })
  await scrollPreviewTo('뒤')
  await expect.poll(current).toEqual(['뒤'])
  await page.locator('#preview-pane').evaluate((el) => { el.scrollTop -= 100 })
  await expect.poll(current).toEqual(['앞'])
  await close()
})

test('제목과 같은 id 를 가진 HTML 이 위에 있어도 목차는 제목으로 간다', async () => {
  const doc = `<div id="사용법">위</div>\n\n${short}\n## 사용법\n\n${short}`
  const { page, link, current, seen, close } = await start({ 'a.md': doc })
  await link('사용법').click()
  await settle(page)
  expect(await seen('사용법')).toBe(true)
  expect(await current()).toEqual(['사용법'])
  await close()
})

test('원문은 다 들어가고 미리보기는 끝일 때 목차를 꺼도 미리보기는 그대로다', async () => {
  const doc = Array.from({ length: 18 }, (_, i) => `# 큰 제목 ${i}`).join('\n')
  const { page, toc, toggle, close } = await start({ 'a.md': doc })
  await toggle('edit')
  const pane = page.locator('#preview-pane')
  expect(await page.locator('.cm-scroller').evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
  await toEnd(page)
  await settle(page)
  const before = await pane.evaluate((el) => el.scrollTop)
  expect(before).toBeGreaterThan(0)
  for (const visible of [false, true]) {
    await page.keyboard.press('Control+Shift+O')
    await expect.poll(() => toc.isVisible()).toBe(visible)
    await settle(page)
    near(await pane.evaluate((el) => el.scrollTop), before, 2)
  }
  await close()
})

test('초점이 있던 목차 항목이 다시 불러오며 없어지면 초점은 문서로 간다', async () => {
  for (const mode of ['view', 'edit']) {
    const { page, path, link, links, toggle, focused, close } = await start({ 'a.md': '# 가\n\n## 나\n' })
    if (mode === 'edit') await toggle('edit')
    await link('나').focus()
    fs.writeFileSync(path('a.md'), '# 가\n\n## 다\n')
    await expect.poll(() => links.allTextContents()).toEqual(['가', '다'])
    // the preview: nothing typed there changes the source
    await expect.poll(focused).toBe('preview-pane')
    await close()
  }
})

test('탭을 바꾸면 찾기의 현재 번호는 이어받지 않는다', async () => {
  const { page, tab, count, close } = await start({ 'b.md': '바늘 바늘 바늘 바늘\n', 'a.md': '바늘 바늘 바늘 바늘\n' })
  await page.keyboard.press('Control+f')
  await page.keyboard.type('바늘')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  expect(await count()).toBe('3/4')
  await tab('b.md').click()
  expect(await count()).toBe('1/4')
  await close()
})

// A match at the right edge of each of 200 lines, where the bar is, in the middle of the document.
// Line 150 has 'neex' instead, and a closed <details> at the top has one more.
async function startNeedles() {
  const lines = Array.from({ length: 200 }, (_, i) => `<p align="right">${i === 150 ? 'neex' : 'needle'}</p>`)
  const doc = ['<details><summary>접음</summary>\n\n<p>needle</p>\n\n</details>', ...lines].join('\n\n')
  const s = await start({ 'a.md': doc })
  const { page, count } = s
  const pane = page.locator('#preview-pane')
  await pane.evaluate((el) => { el.scrollTop = el.scrollHeight / 2 })
  await settle(page)
  return {
    ...s,
    scroll: () => pane.evaluate((el) => el.scrollTop),
    scrollBy: async (by) => {
      await pane.evaluate((el, by) => { el.scrollTop += by }, by)
      await settle(page)
    },
    number: async () => Number((await count()).split('/')[0]),
    // the numbers of the matches that are in the pane now: match n is in the n-th paragraph
    inView: () => page.evaluate(() => {
      const pane = document.querySelector('body > #workspace > #preview-pane').getBoundingClientRect()
      return [...document.querySelectorAll('#preview p')].flatMap((p, i) => {
        const r = p.getBoundingClientRect()
        return r.height && r.bottom > pane.top && r.top < pane.bottom ? [i + 1] : []
      })
    }),
  }
}

test('찾는 말을 한 글자씩 쳐도 문서는 처음 자리에 있다', async () => {
  const { page, scroll, scrollBy, number, inView, count, close } = await startNeedles()
  const before = await inView()
  await page.keyboard.press('Control+f')
  await page.keyboard.type('n')
  const [first, at] = [await number(), await scroll()]
  expect(before).toContain(first)
  const stays = async (how) => expect([await number(), await scroll()], how).toEqual([first, at])
  for (const letter of 'eedle') {
    await page.keyboard.type(letter)
    await stays(letter)
  }
  // through a state without matches, as Korean text is composed
  await page.keyboard.type('z')
  expect(await count()).toBe('0/0')
  expect(await scroll()).toBe(at)
  await page.keyboard.press('Backspace')
  await stays('after no match')
  // a state that matches only far away does not move the place where the word began
  for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace')
  await page.keyboard.type('x')
  expect(await count()).toBe('1/1')
  await page.keyboard.press('Backspace')
  expect(await number()).toBe(first)
  expect(await inView()).toContain(first)

  // a longer word goes on from the match that was stepped to
  await page.keyboard.press('Enter')
  const next = await number()
  expect(next).toBe(first + 1)
  await page.keyboard.type('dle')
  expect(await number()).toBe(next)
  // after the user has scrolled away, from the top of the view
  await scrollBy(-2000)
  const seen = await inView()
  await page.keyboard.press('Backspace')
  expect(seen).toContain(await number())
  await close()
})

test('찾기 창을 다시 열어도 지금 찾은 곳에 있고 문서는 그대로다', async () => {
  const { page, path, scroll, scrollBy, number, inView, count, close } = await startNeedles()
  await page.keyboard.press('Control+f')
  await page.keyboard.type('needle')
  const stays = async (how, expected) => expect([await number(), await scroll()], how).toEqual(expected)
  let expected = [await number(), await scroll()]
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Control+f')
    await stays(`Ctrl+F ${i}`, expected)
  }
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  expected = [await number(), await scroll()]
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+f')
  await stays('closed and opened', expected)
  // scrolled a little, with the match still in view
  await scrollBy(-100)
  expected = [expected[0], await scroll()]
  await page.keyboard.press('Control+f')
  await stays('scrolled a little', expected)
  // drawn anew while the bar is closed: the match that was gone to is no longer there to go on from
  await page.keyboard.press('Escape')
  fs.writeFileSync(path('a.md'), fs.readFileSync(path('a.md'), 'utf8') + '\n\n끝\n')
  await expect.poll(() => page.locator('#preview > p').last().textContent()).toBe('끝')
  await settle(page)
  const seen = await inView()
  await page.keyboard.press('Control+f')
  expect(await count()).toMatch(/\/200$/)
  expect(seen).toContain(await number())

  // drawn anew while the bar is open, at the top, where the scroll position stays exactly the same
  await scrollBy(-1e6)
  await page.keyboard.press('Control+f')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
  const stepped = await number()
  fs.writeFileSync(path('a.md'), fs.readFileSync(path('a.md'), 'utf8') + '\n\n또\n')
  await expect.poll(() => page.locator('#preview > p').last().textContent()).toBe('또')
  await settle(page)
  expect(await scroll()).toBe(0)
  await page.locator('#findbar input').press('End')
  await page.keyboard.press('Backspace')
  expect(await number()).toBe(stepped)
  await close()
})

async function resize({ app, page }, width, height) {
  // the size of the page in a window of the size asked for
  const content = await app.evaluate(({ BrowserWindow }, size) => {
    const [win] = BrowserWindow.getAllWindows()
    win.setSize(...size)
    return win.getContentSize()
  }, [width, height])
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual(content)
}

test('찾기 창은 지금 찾은 곳을 가리지 않는다', async () => {
  const para = '바늘 가나 다라마 바사아 자차 카타파하 '.repeat(6)
  // at the right end of the first line, at the far end of wide code, and all over long lines
  const doc = ['<p align="right">바늘</p>', para, para, `\`\`\`\n${'x '.repeat(300)}바늘\n\`\`\``, para, para, '끝\n\n'.repeat(30)].join('\n\n')
  const s = await start({ 'a.md': doc })
  const { page, input, count, close } = s
  // inside the pane, apart from the bar, and not cut off by a box that scrolls sideways
  const seen = () => page.evaluate(() => {
    const [range] = CSS.highlights.get('find-current')
    const r = range.getBoundingClientRect()
    const bar = document.querySelector('body > #findbar').getBoundingClientRect()
    const pane = document.querySelector('body > #workspace > #preview-pane').getBoundingClientRect()
    const apart = r.right <= bar.left || r.left >= bar.right || r.top >= bar.bottom || r.bottom <= bar.top
    return apart && r.top >= pane.top && r.bottom <= pane.bottom &&
      document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === range.startContainer.parentElement
  })
  // moves the view so that the match is behind the bar, if the document scrolls that far
  const hide = (i) => page.evaluate((i) => {
    const range = [...CSS.highlights.get('find')][i]
    const code = range.startContainer.parentElement.closest('pre')
    if (code) code.scrollLeft = 0
    document.querySelector('body > #workspace > #preview-pane').scrollTop += range.getBoundingClientRect().top - 100
  }, i)

  for (const [width, height] of [[1100, 800], [400, 600]]) {
    await resize(s, width, height)
    await page.keyboard.press('Escape')
    await page.locator('#preview-pane').evaluate((el) => { el.scrollTop = 0 })
    await page.keyboard.press('Control+f')
    await input.fill('바늘')
    const n = Number((await count()).split('/')[1])
    expect(n).toBe(26)
    const covered = []
    const check = async (how) => {
      expect(await input.inputValue(), '찾는 말이 바뀌었다: 밖에서 누른 키?').toBe('바늘')
      if (!await seen()) covered.push(`${width} ${how} ${await count()}`)
    }
    await check('open')   // on the first line, with nothing to scroll back
    for (let i = 0; i < n; i++) {
      await page.keyboard.press('Enter')
      await check('Enter')
    }
    for (let i = n - 1; i >= 0; i--) {
      await hide(i)
      await page.keyboard.press('Shift+Enter')
      await check('Shift+Enter')
    }
    expect(covered).toEqual([])
  }
  await close()
})

test('탭을 바꾸거나 다시 불러온 뒤에도 찾기 창은 지금 찾은 곳을 가리지 않는다', async () => {
  // Every other match is at the right edge, where the bar is. The ones between are beside it or behind its left end,
  // and some lie where only the longer count of this document makes the bar reach.
  const lines = Array.from({ length: 1200 }, (_, i) => `<p align="right">바늘${i % 2 ? '' : 'i'.repeat(80 + (i / 2 % 6) * 8)}</p>`)
  const { page, path, tab, count, close } = await start({ 'b.md': '바늘\n', 'a.md': [...lines, '끝'].join('\n\n') })
  const pane = page.locator('#preview-pane')
  await page.keyboard.press('Control+f')
  await page.keyboard.type('바늘')
  // the matches down to the current one that can be read, and where the view is
  const state = () => page.evaluate(() => {
    const bar = document.querySelector('body > #findbar').getBoundingClientRect()
    const pane = document.querySelector('body > #workspace > #preview-pane')
    const view = pane.getBoundingClientRect()
    const [current] = CSS.highlights.get('find-current')
    const all = [...CSS.highlights.get('find')]
    const number = all.findIndex((r) => r.startContainer === current.startContainer)
    const readable = all.slice(0, number + 1).flatMap((range, i) => {
      const r = range.getBoundingClientRect()
      const beside = r.bottom > view.top && (r.right <= bar.left || r.left >= bar.right)
      return r.top < view.bottom && (r.top >= bar.bottom || beside) ? [i] : []
    })
    return { number, readable, top: pane.scrollTop }
  })
  const wrong = []
  const check = async (how, top) => {
    await settle(page)
    const s = await state()
    if (s.readable.join() !== String(s.number)) wrong.push(`${how}: ${s.number}, readable ${s.readable}`)
    near(s.top, top, 2)
  }
  for (let i = 0; i < 14; i++) {
    const top = 44000 + i * 36   // over twelve lines
    await pane.evaluate((el, top) => { el.scrollTop = top }, top)
    await settle(page)
    await tab('b.md').click()
    expect(await count()).toBe('1/1')
    await tab('a.md').click()
    expect(await count()).toMatch(/\/1200$/)
    await check(`tab ${top}`, top)
  }
  // the current match itself is moved behind the bar before the document is loaded anew
  await page.keyboard.press('Control+f')
  for (let i = 0; i < 2; i++) {
    do await page.keyboard.press('Enter')
    while ((await state()).number % 2 === 0)
    const top = await pane.evaluate((el) => {
      const [range] = CSS.highlights.get('find-current')
      return el.scrollTop += range.getBoundingClientRect().top - document.querySelector('body > #findbar').getBoundingClientRect().top - 8
    })
    await settle(page)
    fs.writeFileSync(path('a.md'), [...lines, `끝 ${i}`].join('\n\n'))   // as long as before: the view stays
    await expect.poll(() => page.locator('#preview > p').last().textContent()).toBe(`끝 ${i}`)
    await check(`reload ${i}`, top)
  }
  expect(wrong).toEqual([])
  await close()
})

test('찾기 창이 열려 있을 때 목차나 위치 링크로 간 제목은 그 밑에 놓이지 않는다', async () => {
  const s = await start({ 'b.md': '나\n', 'a.md': long.replace('문단 40', '[다음](#제목-41-넓은-제목-넓은-제목-넓은-제목)').replaceAll(/제목 \d+/g, '$& 넓은 제목 넓은 제목 넓은 제목') })
  const { page, tab, close } = s
  const pane = page.locator('#preview-pane')
  const title = (i) => `제목 ${i} 넓은 제목 넓은 제목 넓은 제목`
  // how far below the bar the heading starts
  const below = (i) => page.getByRole('heading', { name: title(i), exact: true }).evaluate((el) =>
    el.getBoundingClientRect().top - document.querySelector('body > #findbar').getBoundingClientRect().bottom)
  for (const size of [[1100, 800], [400, 600]]) {
    await resize(s, ...size)
    await page.keyboard.press('Control+f')
    await s.link(title(40)).click()
    await settle(page)
    near(await below(40), 8)
    expect(await s.current()).toEqual([title(40)])
    // it stays the current one and in sight
    await pane.evaluate((el) => { el.scrollTop += 10 })
    await settle(page)
    expect(await s.current()).toEqual([title(40)])
    await page.locator('#preview').getByRole('link', { name: '다음' }).click()
    await settle(page)
    near(await below(41), 8)
    await page.keyboard.press('Control+Shift+O')
    await page.keyboard.press('Control+Shift+O')
    await tab('b.md').click()
    await tab('a.md').click()
    await settle(page)
    near(await below(41), 8)
    expect(await s.current()).toEqual([title(41)])
    // without the bar at the very top, as ever
    await page.keyboard.press('Escape')
    await s.link(title(40)).click()
    await settle(page)
    near(await page.getByRole('heading', { name: title(40), exact: true }).evaluate((el) =>
      el.getBoundingClientRect().top - document.getElementById('preview-pane').getBoundingClientRect().top), 0)
  }
  await close()
})

test('상태 안내가 찾기 창을 가리지 않는다', async () => {
  const s = await start({ 'a.md': '[기타](mailto:a@b.c)\n' })
  const { page, findbar, close } = s
  const status = page.locator('body > #statusbar')
  await page.keyboard.press('Control+f')
  for (const size of [null, [400, 300]]) {
    if (size) await resize(s, ...size)
    await page.locator('#preview').getByRole('link', { name: '기타' }).click()
    await expect.poll(() => status.textContent()).toContain('열 수 없는 링크')
    const [a, b] = [await status.boundingBox(), await findbar.boundingBox()]
    expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true)
  }
  await close()
})

test('가장 작은 창에서도 찾기 창의 버튼을 누를 수 있다', async () => {
  // the message about this link is tall enough to reach the bar
  const s = await start({ 'a.md': `[긴 주소](mailto:${'a'.repeat(400)}@b.c)\n\n바늘 바늘\n` })
  const { page, findbar, count, close } = s
  await resize(s, 400, 300)
  await page.locator('#preview').getByRole('link', { name: '긴 주소' }).click()
  await page.keyboard.press('Control+f')
  await page.keyboard.type('바늘')
  const controls = await findbar.locator('input, button').all()
  expect(controls).toHaveLength(4)
  for (const control of controls) {
    expect(await control.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
        document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el
    })).toBe(true)
  }
  await findbar.getByRole('button', { name: '다음' }).click()
  expect(await count()).toBe('2/2')
  await close()
})

// the controls of the editor's search panel, each with its place (an option with its label)
const panelControls = (page) => page.evaluate(() => {
  const place = (el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect()
    return { left, top, right, bottom }
  }
  const panel = document.querySelector('.cm-search')
  return {
    pane: place(document.querySelector('#editor-pane')),
    controls: Object.fromEntries([...panel.querySelectorAll('input, button')]
      .map((el) => [`${el.type} ${el.name}`, place(el.closest('label') ?? el)])),
  }
})

test('찾기와 바꾸기 줄은 두 줄로 놓이고 겹치지 않는다', async () => {
  const s = await start({ 'a.md': '# 가\n' })
  const { page, toggle, close } = s
  await toggle('edit')
  await page.keyboard.press('Control+h')
  // the second one leaves the pane just above the 420px from which on the rows are a grid
  for (const width of [1100, 1040, 720]) {
    await resize(s, width, 800)
    const { pane, controls } = await panelControls(page)
    if (width === 1040) near(pane.right - pane.left, 424, 3)
    const all = Object.entries(controls)
    expect(all).toHaveLength(11)
    for (const [i, [name, a]] of all.entries()) {
      expect(a.left >= pane.left && a.right <= pane.right && a.top >= pane.top && a.bottom <= pane.bottom, `${width} ${name}`).toBe(true)
      for (const [other, b] of all.slice(i + 1)) {
        expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, `${width} ${name}, ${other}`).toBe(true)
      }
    }
    const row = (name) => (controls[name].top + controls[name].bottom) / 2
    const [find, replace] = [row('text search'), row('text replace')]
    expect(replace, `${width}`).toBeGreaterThan(find + 20)
    for (const name of ['button prev', 'button next', 'button select']) near(row(name), find, 1)
    for (const name of ['button replace', 'button replaceAll']) near(row(name), replace, 1)
    expect(controls['button prev'].left).toBeLessThan(controls['button next'].left)

    // the Tab key goes the way the eye does: along the rows
    await page.locator('.cm-search input[name=search]').focus()
    const stops = []
    for (let i = 0; i < 11; i++) {
      const stop = await page.evaluate(() => `${document.activeElement.type} ${document.activeElement.name}`)
      stops.push({ stop, top: controls[stop].top, left: controls[stop].left })
      await page.keyboard.press('Tab')
    }
    const byRow = stops.toSorted((a, b) => (Math.abs(a.top - b.top) > 12 ? a.top - b.top : a.left - b.left))
    expect(stops.map((x) => x.stop), `${width}`).toEqual(byRow.map((x) => x.stop))
  }
  await close()
})

test('좁거나 낮은 창에서도 원문 찾기의 모든 버튼에 닿고 화면이 옆으로 밀리지 않는다', async () => {
  const s = await start({ 'a.md': long })
  const { page, toggle, close } = s
  await toggle('edit')
  await page.keyboard.press('Control+h')
  for (const size of [[400, 600], [720, 300]]) {
    await resize(s, ...size)
    const controls = await page.locator('.cm-search').locator('input, button').all()
    expect(controls).toHaveLength(11)
    for (const control of controls) {
      await control.focus()
      const at = await control.evaluate((el) => {
        const r = el.getBoundingClientRect()
        const pane = document.querySelector('#editor-pane').getBoundingClientRect()
        return {
          name: `${el.type} ${el.name}`,
          reached: r.left >= pane.left && r.right <= pane.right && r.bottom <= pane.bottom &&
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el,
        }
      })
      expect(at, `${size}`).toEqual({ name: at.name, reached: true })
    }
    // some of the text is left in view
    expect(await page.locator('.cm-scroller').evaluate((el) => el.clientHeight), `${size}`).toBeGreaterThan(60)
    expect(await page.evaluate(() => {
      const el = document.scrollingElement
      el.scrollLeft = 100
      return [el.scrollLeft, el.scrollWidth - el.clientWidth]
    }), `${size}`).toEqual([0, 0])
  }
  await close()
})

test('원문 찾기를 열고 닫아도 글은 그 높이만큼만 움직이고, 찾은 곳은 가려지지 않는다', async () => {
  const { page, toggle, topLine, scrollPreviewTo, close } = await start({ 'a.md': wrapped })
  const scrollTop = (selector) => page.locator(selector).evaluate((el) => el.scrollTop)
  await toggle('edit')
  await scrollPreviewTo('제목 30')
  await settle(page)
  const look = async () => ({
    line: await topLine(), editor: await scrollTop('.cm-scroller'), preview: await scrollTop('#preview-pane'),
  })
  const before = await look()
  expect(before.line).toBeGreaterThan(100)
  await page.keyboard.press('Control+f')
  await settle(page)
  const panel = await page.locator('.cm-search').boundingBox()
  const pane = await page.locator('#editor-pane').boundingBox()
  near(panel.y, pane.y, 1)
  expect(await look()).toEqual(before)
  await page.keyboard.press('Escape')
  await settle(page)
  expect(await look()).toEqual(before)

  await page.keyboard.press('Control+f')
  await page.keyboard.type('제목')
  await page.keyboard.press('End')   // Korean text comes without key events, and the panel reads its field on one
  for (const key of [...Array(8).fill('Enter'), ...Array(16).fill('Shift+Enter')]) {
    await page.keyboard.press(key)
    await settle(page)
    const [match, text] = [await page.locator('.cm-searchMatch-selected').boundingBox(), await page.locator('.cm-scroller').boundingBox()]
    expect(text.y).toBeGreaterThanOrEqual(panel.y + panel.height)
    expect(match.y >= text.y && match.y + match.height <= text.y + text.height, key).toBe(true)
  }
  await close()
})

test('원문을 지워 다 들어가게 된 뒤 목차를 꺼도 미리보기는 끝에 남는다', async () => {
  const doc = Array.from({ length: 40 }, (_, i) => `# 큰 제목 ${i}`).join('\n')
  const { page, toc, toggle, close } = await start({ 'a.md': doc })
  await toggle('edit')
  await page.keyboard.press('Control+End')
  await settle(page)
  for (let i = 0; i < 22; i++) await page.keyboard.press('Shift+ArrowUp')
  await page.keyboard.press('Backspace')
  await expect.poll(() => page.locator('#preview h1').count()).toBe(18)
  await settle(page)
  const fromEnd = () => page.locator('#preview-pane').evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)
  expect(await page.locator('.cm-scroller').evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
  near(await fromEnd(), 0, 2)
  // an editor with nothing to scroll does not decide the current heading
  await expect.poll(() => page.locator('#toc a[aria-current=true]').textContent()).toBe('큰 제목 17')
  await page.keyboard.press('Control+Shift+O')
  await expect.poll(() => toc.isVisible()).toBe(false)
  await settle(page)
  near(await fromEnd(), 0, 2)
  await close()
})

const scrollEditorTo = async (s, line) => {
  for (let i = 0; i < 10 && await s.topLine() !== line; i++) {
    await s.page.locator('.cm-scroller').evaluate((el, rows) => {
      el.scrollTop += rows * el.querySelector('.cm-line').getBoundingClientRect().height
    }, line - await s.topLine())
    await settle(s.page)
  }
  expect(await s.topLine()).toBe(line)
}
const editorAtEnd = (page) => page.locator('.cm-scroller').evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop < 30)
const previewLeft = (page) => page.locator('#preview-pane').evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)

test('미리보기를 스크롤하면 편집기가 먼저 끝에 닿아도 미리보기의 제목이 현재 항목이다', async () => {
  // one line of source is a tall heading in the preview
  const doc = Array.from({ length: 60 }, (_, i) => `# 큰 제목 ${i}`).join('\n')
  const s = await start({ 'a.md': doc })
  const { page, current, toc, zoom, toggle, scrollPreviewTo, close } = s
  await toggle('edit')
  await scrollPreviewTo('큰 제목 36')
  await settle(page)
  await untouched(s)
  expect(await editorAtEnd(page)).toBe(true)
  expect(await previewLeft(page)).toBeGreaterThan(1000)
  expect(await current()).toEqual(['큰 제목 36'])
  for (const visible of [false, true]) {
    await page.keyboard.press('Control+Shift+O')
    await expect.poll(() => toc.isVisible()).toBe(visible)
    await settle(page)
    await untouched(s)
    expect(await current()).toEqual(['큰 제목 36'])
  }
  await page.keyboard.press('Control+=')
  await expect.poll(zoom).toBeCloseTo(1.1, 2)
  await settle(page)
  await untouched(s)
  expect(await current()).toEqual(['큰 제목 36'])
  await page.locator('#preview-pane').evaluate((el) => { el.scrollTop = el.scrollHeight })
  await expect.poll(current).toEqual(['큰 제목 59'])
  await page.locator('#preview-pane').evaluate((el) => { el.scrollTop = 0 })
  await expect.poll(current).toEqual(['큰 제목 0'])
  await close()
})

test('원문을 스크롤하면 미리보기가 먼저 끝에 닿아도 원문의 제목이 현재 항목이다', async () => {
  // many lines of source are one line in the preview. A section is 15 lines.
  const doc = Array.from({ length: 20 }, (_, i) => `## 제목 ${i}\n\n${Array(12).fill('줄').join('\n')}\n`).join('\n')
  const s = await start({ 'a.md': doc })
  const { page, current, toc, toggle, close } = s
  await toggle('edit')
  await scrollEditorTo(s, 15 * 15)   // depends on the heights in document.css
  await untouched(s)
  expect(await previewLeft(page)).toBeLessThanOrEqual(2)
  expect(await editorAtEnd(page)).toBe(false)
  expect(await current()).toEqual(['제목 15'])
  for (const visible of [false, true]) {
    await page.keyboard.press('Control+Shift+O')
    await expect.poll(() => toc.isVisible()).toBe(visible)
    await settle(page)
    await untouched(s)
    expect(await current()).toEqual(['제목 15'])
  }
  await page.locator('.cm-scroller').evaluate((el) => { el.scrollTop = el.scrollHeight })
  await expect.poll(current).toEqual(['제목 19'])
  await page.locator('.cm-scroller').evaluate((el) => { el.scrollTop = 0 })
  await expect.poll(current).toEqual(['제목 0'])
  await close()
})

test('원문 찾기 창이 열린 채 메뉴가 열려 있을 때 다시 불러와도 초점은 원문으로 돌아간다', async () => {
  const { page, path, source, toggle, focused, close } = await start({ 'a.md': '가\n' })
  await toggle('edit')
  await page.keyboard.press('Control+f')
  await page.locator('.cm-line').first().click()
  expect(await focused()).toBe('editor')
  await page.keyboard.press('Alt')
  await page.keyboard.press('ArrowDown')
  fs.writeFileSync(path('a.md'), '밖\n')
  await expect.poll(source).toBe('밖\n')
  expect(await focused()).not.toContain('search')
  await page.keyboard.press('Escape')
  expect(await focused()).toBe('editor')
  expect(await page.locator('.cm-search').count()).toBe(1)
  await close()
})

test('목차로 간 제목은 탭과 모드를 바꿨다 와도 현재 항목이다', async () => {
  const { page, tab, link, current, toggle, close } = await start({ 'b.md': '나\n', 'a.md': short })
  const stays = async () => {
    await settle(page)
    expect(await current()).toEqual(['제목 57'])
  }
  const away = async () => {
    await tab('b.md').click()
    await tab('a.md').click()
    await stays()
  }
  await link('제목 57').click()
  await away()
  await toggle('edit')
  await stays()
  await away()
  await toggle('view')
  await stays()
  await close()
})

test('다시 불러온 글에서 화면 밖으로 밀려난 제목은 현재 항목이 아니다', async () => {
  for (const mode of ['view', 'edit']) {
    const { page, path, link, current, toggle, close } = await start({ 'a.md': short })
    if (mode === 'edit') await toggle('edit')
    await link('제목 57').click()
    await settle(page)
    expect(await current()).toEqual(['제목 57'])
    // 160 lines above: the line that was at the top is now one of section 17
    fs.writeFileSync(path('a.md'), '새 글\n\n'.repeat(80) + short)
    await expect.poll(current, mode).toEqual(['제목 17'])
    await close()
  }
})

test('목차의 폭과 현재 항목의 표시, 상태 안내의 자리', async () => {
  const { app, page, toc, toggle, close } = await start({ 'a.md': '# 가\n\n## 나\n\n[기타](mailto:a@b.c)\n' })
  const width = async () => (await toc.boundingBox()).width
  expect(await width()).toBe(232)
  // the current one has a bar at its left edge, whatever its indent
  const bar = () => toc.locator('a').evaluateAll((els) => els.map((el) => {
    const { content, width, left } = getComputedStyle(el, '::before')
    return content === 'none' ? null : `${width} ${left}`
  }))
  expect(await bar()).toEqual(['3px 0px', null])
  await page.locator('#toc a').last().click()
  expect(await bar()).toEqual([null, '3px 0px'])
  await toggle('edit')
  expect(await width()).toBe(196)
  await toggle('view')

  await page.locator('#preview').getByRole('link', { name: '기타' }).click()
  const status = page.locator('body > #statusbar')
  await expect.poll(() => status.textContent()).toContain('열 수 없는 링크')
  const box = await status.boundingBox()
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  near(box.x + box.width / 2, size.width / 2, 1)
  near(size.height - box.y - box.height, 54, 1)
  // the list of shortcuts lies over it
  await page.evaluate(() => document.querySelector('body > #help-dialog').showModal())
  expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y).closest('#statusbar'),
    { x: box.x + box.width / 2, y: box.y + box.height / 2 })).toBe(false)
  await page.keyboard.press('Escape')

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(700, 600))
  await expect.poll(width).toBe(180)
  await toggle('edit')
  expect(await width()).toBe(180)
  await close()
})
