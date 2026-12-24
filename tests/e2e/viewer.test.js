import fs from 'node:fs'
import { expect, test } from 'vitest'
import { dialogCalls, launch, patchDialogs } from './helpers.js'

const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const basic = '# 처음\n\n<script>window.__pwned=1</script>\n\n<img src="x" onerror="window.__pwned=1">\n\n' +
  '[다른 문서](다른%20문서.md#둘째) [없는](none.md) [밖](https://example.com/) [기타](mailto:a@b.c)\n\n![그림](img.png)\n\n' +
  Array.from({ length: 80 }, (_, i) => `## 제목 ${i}\n\n문단 ${i}\n`).join('\n')
const files = { 'basic.md': basic, '다른 문서.md': '# 다른\n\n' + '줄\n\n'.repeat(60) + '## 둘째\n\n끝\n', 'img.png': PNG_1X1, 'empty.md': '' }

async function start(open, extra = {}) {
  const s = await launch({ files: { ...files, ...extra }, open })
  const { page } = s
  const tabs = page.locator('#tabstrip [role=tab]')
  const v = {
    ...s,
    tabs,
    active: page.locator('#tabstrip [role=tab][aria-selected=true]'),
    tab: (name) => tabs.filter({ hasText: name }),
    link: (name) => page.locator('#preview').getByRole('link', { name, exact: true }),
    status: () => page.locator('#statusbar').textContent(),
    mode: () => page.locator('#workspace').getAttribute('data-mode'),
    scrollTop: () => page.locator('#preview-pane').evaluate((el) => el.scrollTop),
    scrollTo: (top) => page.locator('#preview-pane').evaluate((el, top) => { el.scrollTop = top }, top),
    seen: (selector) => page.locator(selector).evaluate((el) => {
      const r = el.getBoundingClientRect()
      const pane = document.getElementById('preview-pane').getBoundingClientRect()
      return r.height > 0 && r.top >= pane.top && r.bottom <= pane.bottom
    }),
  }
  await expect.poll(() => tabs.count()).toBe(open.length)
  return v
}

test('열면 서식이 적용되어 보이고 스크립트는 실행되지 않는다', async () => {
  const { page, mode, close } = await start(['basic.md'])
  await expect.poll(() => page.locator('#preview h1').textContent()).toBe('처음')
  await page.waitForFunction(() => document.querySelector('#preview img').complete)   // onerror would have run by now
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined()
  expect(await mode()).toBe('view')
  expect(await page.title()).toBe('basic.md - Readpad')
  await close()
})

test('이름을 모르는 태그 뒤의 글은 보이고 그 안의 위험한 것은 지워진다', async () => {
  const evil = '<path><mi><img src="x" onerror="window.__pwned=1"><iframe src="https://a.b"></iframe><a href="javascript:window.__pwned=1">k</a>'
  const { page, close } = await start(['tags.md'], { 'tags.md': `사용법: tool <path> 다음에 옵션을 적습니다. **지우지 마세요.**\n\n${evil} 뒤\n\n<text>${evil}\n뒤\n` })
  expect(await page.locator('#preview p').first().textContent()).toBe('사용법: tool  다음에 옵션을 적습니다. 지우지 마세요.')
  expect(await page.locator('#preview').textContent()).toMatch(/k 뒤[^]*k\s뒤/)
  expect(await page.locator('#preview').locator('path, mi, text, iframe, [onerror], [href]').count()).toBe(0)
  await page.waitForFunction(() => [...document.querySelectorAll('#preview img')].every((img) => img.complete))
  expect(await page.locator('#preview img').count()).toBe(2)
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined()
  await close()
})

test('파일 없이 실행하면 안내 화면이 보인다', async () => {
  const { app, page, path, tabs, mode, close } = await start([])
  await expect.poll(mode).toBe('empty')
  expect(await page.locator('#empty-state').isVisible()).toBe(true)
  expect(await tabs.count()).toBe(0)
  await patchDialogs(app, { open: [[path('basic.md')]] })
  await page.locator('#empty-open').click()
  await expect.poll(() => tabs.count()).toBe(1)
  expect(await page.locator('#empty-state').isVisible()).toBe(false)
  await close()
})

test('인자 두 개는 탭 두 개', async () => {
  const { path, tabs, close } = await start(['basic.md', 'empty.md'])
  const read = (name) => tabs.evaluateAll((els, name) => els.map((el) => el.getAttribute(name)), name)
  expect(await read('title')).toEqual([path('basic.md'), path('empty.md')])
  expect(await read('aria-selected')).toEqual(['false', 'true'])
  await close()
})

test('탭을 누르면 문서가 바뀌고 보던 위치가 돌아온다', async () => {
  const { page, tab, active, scrollTo, scrollTop, close } = await start(['empty.md', 'basic.md'])
  await scrollTo(1500)
  await tab('empty.md').click()
  expect(await active.textContent()).toBe('empty.md')
  expect(await page.locator('#preview > *').count()).toBe(0)
  await tab('basic.md').click()
  expect(await page.locator('#preview h1').textContent()).toBe('처음')
  expect(Math.abs(await scrollTop() - 1500)).toBeLessThanOrEqual(40)
  await close()
})

test('Ctrl+Tab, Ctrl+W, 마지막 탭 닫기', async () => {
  const { page, tabs, active, mode, close } = await start(['basic.md', '다른 문서.md', 'empty.md'])
  const press = async (keys, name) => {
    await page.keyboard.press(keys)
    await expect.poll(() => active.textContent()).toBe(name)
  }
  await press('Control+Tab', 'basic.md')
  await press('Control+Shift+Tab', 'empty.md')
  await press('Control+w', '다른 문서.md')
  await press('Control+Shift+Tab', 'basic.md')
  await page.keyboard.press('Control+w')
  await page.keyboard.press('Control+w')
  await expect.poll(mode).toBe('empty')
  expect(await tabs.count()).toBe(0)
  expect(await page.locator('#empty-state').isVisible()).toBe(true)
  expect(await page.title()).toBe('Readpad')

  const errors = []
  page.on('pageerror', (e) => errors.push(e))
  for (const keys of ['Control+w', 'Control+Tab', 'Control+Shift+Tab']) await page.keyboard.press(keys)
  expect(await mode()).toBe('empty')
  expect(errors).toEqual([])
  await close()
})

test('탭의 닫기 버튼', async () => {
  const { page, tabs, tab, active, close } = await start(['basic.md', 'empty.md'])
  const button = tab('basic.md').locator('.tab-close')
  expect(await button.getAttribute('aria-label')).toBe('닫기')
  await button.click()
  await expect.poll(() => tabs.count()).toBe(1)
  expect(await active.textContent()).toBe('empty.md')
  expect(await page.title()).toBe('empty.md - Readpad')
  await close()
})

test('한글과 공백이 든 파일명', async () => {
  const { page, active, close } = await start(['다른 문서.md'])
  expect(await active.textContent()).toBe('다른 문서.md')
  expect(await page.locator('#preview h1').textContent()).toBe('다른')
  await close()
})

test('빈 파일', async () => {
  const { app, page, path, tabs, mode, status, close } = await start([])
  await patchDialogs(app, { open: [[path('empty.md')]] })
  await page.keyboard.press('Control+o')
  await expect.poll(() => tabs.count()).toBe(1)
  expect(await mode()).toBe('view')
  expect(await page.locator('#preview > *').count()).toBe(0)
  expect(await status()).toBe('')
  expect((await dialogCalls(app)).map((c) => c.kind)).toEqual(['open'])
  await close()
})

test('.md 링크는 새 탭으로 열고 위치로 간다', async () => {
  const { tabs, tab, active, link, seen, close } = await start(['basic.md'])
  await link('다른 문서').click()
  await expect.poll(() => tabs.count()).toBe(2)
  expect(await active.textContent()).toBe('다른 문서.md')
  await expect.poll(() => seen('#preview h2#둘째')).toBe(true)
  await tab('basic.md').click()
  await link('다른 문서').click()
  await expect.poll(() => active.textContent()).toBe('다른 문서.md')
  expect(await tabs.count()).toBe(2)
  await expect.poll(() => seen('#preview h2#둘째')).toBe(true)
  await close()
})

test('문서 안 위치 링크', async () => {
  const { page, link, seen, close } = await start(['in.md'], {
    'in.md': `[아래로](#둘째) [이름](#here)\n\n${'줄\n\n'.repeat(60)}## 둘째\n\n${'줄\n\n'.repeat(60)}<a name="here"></a>여기\n\n${'줄\n\n'.repeat(60)}`,
  })
  await link('아래로').click()
  await expect.poll(() => seen('#preview h2')).toBe(true)
  await page.locator('#preview-pane').evaluate((el) => { el.scrollTop = 0 })
  await link('이름').click()
  await expect.poll(() => page.locator('#preview p', { hasText: '여기' }).evaluate((el) => {
    const { top } = el.getBoundingClientRect()
    return top >= 0 && top < innerHeight / 2
  })).toBe(true)
  await close()
})

// 12 sections, each with a tall image that arrives late
const sections = Array.from({ length: 12 }, (_, i) => `## s${i}\n\n![그림 ${i}](tall.svg?${i})\n\n문단 ${i}\n`).join('\n')
const pics = {
  'pics.md': sections,
  'tall.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="900"><rect width="800" height="900" fill="teal"/></svg>',
  'to.md': '[열 번째](pics.md#s10)\n',
}
async function startWithSlowImages(open) {
  const v = await start(open, pics)
  // without the memory cache every drawing loads the images again, as after some time in another tab
  const cdp = await v.page.context().newCDPSession(v.page)
  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await v.app.evaluate(({ session }) => {
    session.defaultSession.webRequest.onBeforeRequest(({ url }, callback) => {
      setTimeout(() => callback({}), url.includes('tall.svg') ? 300 : 0)
    })
  })
  return {
    ...v,
    imagesLoaded: () => v.page.waitForFunction(() => {
      const imgs = [...document.querySelectorAll('#preview img')]
      return imgs.length === 12 && imgs.every((img) => img.naturalHeight > 0)
    }),
    topOf: (selector) => v.page.locator(selector).evaluate((el) => new Promise((resolve) => {
      // two frames: a late correction has been applied by then
      requestAnimationFrame(() => requestAnimationFrame(() =>
        resolve(el.getBoundingClientRect().top - document.getElementById('preview-pane').getBoundingClientRect().top)))
    })),
  }
}

test('위치 링크는 그림이 늦게 떠도 그 위치에 머문다', async () => {
  const { page, link, active, imagesLoaded, topOf, scrollTop, scrollTo, close } = await startWithSlowImages(['to.md'])
  await link('열 번째').click()
  await expect.poll(() => active.textContent()).toBe('pics.md')
  await imagesLoaded()
  expect(Math.abs(await topOf('#preview h2#s10'))).toBeLessThanOrEqual(2)

  // once the user has scrolled, a layout change must not pull the view back
  await scrollTo(3000)
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.locator('#preview').evaluate((el) => {
    const tall = document.createElement('div')
    tall.style.height = '500px'
    el.append(tall)
  })
  await page.waitForTimeout(100)
  expect(await scrollTop()).toBe(3000)
  await close()
})

test('그림을 다시 불러와야 해도 탭의 보던 위치가 돌아온다', async () => {
  const { page, tab, imagesLoaded, topOf, scrollTo, close } = await startWithSlowImages(['empty.md', 'pics.md'])
  await imagesLoaded()
  await scrollTo(9500)
  const before = await topOf('#preview h2#s10')
  await tab('empty.md').click()
  await tab('pics.md').click()
  expect(await page.locator('#preview img').last().evaluate((img) => img.naturalHeight)).toBe(0)
  // leaving again before the images are there must not save a wrong position
  await tab('empty.md').click()
  await tab('pics.md').click()
  await imagesLoaded()
  expect(Math.abs(await topOf('#preview h2#s10') - before)).toBeLessThanOrEqual(40)
  await close()
})

test('문서에 적힌 data-line 은 위치 계산을 흔들지 않는다', async () => {
  const fake = ['99999', 'x', '1.5', '-3'].map((v) => `<p data-line="${v}">가짜</p>\n\n`).join('')
  const { tab, scrollTo, scrollTop, close } = await start(['empty.md', 'fake.md'], { 'fake.md': fake + basic })
  await scrollTo(1500)
  await tab('empty.md').click()
  await tab('fake.md').click()
  expect(Math.abs(await scrollTop() - 1500)).toBeLessThanOrEqual(40)
  await close()
})

test('없는 파일 링크는 알린다', async () => {
  const { path, tabs, link, status, close } = await start(['basic.md'])
  await link('없는').click()
  await expect.poll(status).toBe(`파일을 찾을 수 없습니다: ${path('none.md')}`)
  expect(await tabs.count()).toBe(1)
  await close()
})

test('웹 링크는 브라우저로 넘기고 창은 그대로', async () => {
  const { app, page, tabs, link, close } = await start(['basic.md'])
  await app.evaluate(({ shell }) => { globalThis.__ext = []; shell.openExternal = async (u) => { globalThis.__ext.push(u) } })
  const url = page.url()
  await link('밖').click()
  await expect.poll(() => app.evaluate(() => globalThis.__ext)).toEqual(['https://example.com/'])
  expect(page.url()).toBe(url)
  expect(await tabs.count()).toBe(1)
  expect(app.windows().length).toBe(1)
  await close()
})

test('기타 링크는 상태 표시만', async () => {
  const { page, tabs, link, status, close } = await start(['basic.md'])
  const url = page.url()
  await link('기타').click()
  await expect.poll(status).toBe('열 수 없는 링크입니다: mailto:a@b.c')
  expect(page.url()).toBe(url)
  expect(await tabs.count()).toBe(1)
  await close()
})

test('main이 거부한 문서 링크도 열 수 없는 링크로 알린다', async () => {
  const { tabs, link, status, close } = await start(['unc.md'], { 'unc.md': '[공유](//srv/share/a.md)\n' })
  await link('공유').click()
  await expect.poll(status).toBe('열 수 없는 링크입니다: //srv/share/a.md')
  expect(await tabs.count()).toBe(1)
  await close()
})

test('상대 경로 이미지가 보인다', async () => {
  const { page, close } = await start(['basic.md'])
  await expect.poll(() => page.getByAltText('그림').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0)
  await close()
})

test('네트워크 공유의 이미지는 주소가 남지 않고 요청도 하지 않는다', async () => {
  const { app, path, page, tabs, close } = await start([], {
    'unc.md': '<img src="//srv/share/a.png">\n\n<img srcset="//srv/share/a.png 1x">\n\n<video poster="//srv/share/a.png" src="//srv/share/a.mp4"><source src="//srv/share/b.mp4"></video>\n\n![그림](img.png)\n',
  })
  await app.evaluate(({ session }) => {
    globalThis.__urls = []
    const note = ({ url }) => { globalThis.__urls.push(url) }
    session.defaultSession.webRequest.onErrorOccurred(note)
    session.defaultSession.webRequest.onCompleted(note)
  })
  await patchDialogs(app, { open: [[path('unc.md')]] })
  await page.keyboard.press('Control+o')
  await expect.poll(() => tabs.count()).toBe(1)
  await expect.poll(() => page.getByAltText('그림').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0)
  expect(await page.locator('#preview img').evaluateAll((els) => els.map((el) => el.getAttributeNames()))).toEqual([[], [], ['src', 'alt']])
  expect(await page.locator('#preview').innerHTML()).not.toContain('srv')
  const urls = await app.evaluate(() => globalThis.__urls)
  expect(urls.some((u) => u.endsWith('img.png'))).toBe(true)
  expect(urls.filter((u) => u.includes('srv'))).toEqual([])
  await close()
})

test('문서 안의 id가 프로그램 화면과 겹쳐도 된다', async () => {
  const { page, link, close } = await start(['ids.md'], {
    'ids.md': '# preview\n\n<p id="statusbar">가짜</p>\n\n## toc\n\n## findbar\n\n[기타](mailto:a@b.c)\n',
  })
  await link('기타').click()
  await expect.poll(() => page.locator('body > #statusbar').textContent()).toContain('열 수 없는 링크입니다')
  expect(await page.locator('#preview p#statusbar').textContent()).toBe('가짜')
  // the program's own styles must not reach them either
  expect(await page.locator('#preview > [id]').evaluateAll((els) => els.map((el) => {
    const { position, display } = getComputedStyle(el)
    return `${position} ${display}`
  }))).toEqual(Array(4).fill('static block'))
  await close()
})

test('문서 안의 창은 탭, 메뉴, 스위치, 목차를 덮지 못한다', async () => {
  const text = '글 '.repeat(5000)
  const after = '\n\n## 제목\n\n## 제목\n\n## 제목\n'   // for contents entries at the height of the box
  const { page, active, close } = await start(['button.md', 'dialog.md', 'fixed.md'], {
    'dialog.md': `# 처음\n\n<dialog open>${text}</dialog>${after}`,
    'fixed.md': `# 처음\n\n<dialog open popover="manual">${text}</dialog>${after}`,
    'button.md': `# 처음\n\n<div id="box" popover>${text}</div><input type="button" popovertarget="box" value="펼치기">` +
      '<input type="checkbox" popovertarget="box" command="show-popover" commandfor="box">' + after,
  })
  for (const name of ['button.md', 'dialog.md', 'fixed.md']) {
    await page.keyboard.press('Control+Tab')
    await expect.poll(() => active.textContent()).toBe(name)
    if (name === 'button.md') await page.locator('#preview input').evaluateAll((els) => els.forEach((el) => el.click()))
    else expect(await page.locator('#preview dialog').isVisible()).toBe(true)
    expect.soft(await page.evaluate(() => {
      const own = document.querySelectorAll('body > #titlebar [aria-selected=true], body > #topbar > #menubar > button, ' +
        'body > #topbar > #mode-switch > button, body > #workspace > #toc > a')
      return [...own].map((el) => {
        const r = el.getBoundingClientRect()
        return `${el.textContent}${el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) ? '' : ' 덮임'}`
      })
    }), name).toEqual([name, '파일', '편집', '보기', '도움말', '뷰어', '편집', '처음', '제목', '제목', '제목'])
  }
  await close()
})

test('정렬을 지킨다', async () => {
  const { page, close } = await start(['align.md'], {
    'align.md': '| a | b | c |\n|:-:|-:|---|\n| 1 | 2 | 3 |\n\n<h1 align="center">제목</h1>\n\n<p align="center">문단</p>\n\n' +
      '<table align="center"><tr align="right"><th>가</th><td>나</td></tr></table>\n',
  })
  const aligns = (selector) => page.locator(`#preview ${selector}`).evaluateAll((els) => els.map((el) => getComputedStyle(el).textAlign))
  for (const row of ['thead', 'tbody']) {
    expect(await aligns(`table:first-child ${row} :is(th, td)`)).toEqual([expect.stringMatching(/center$/), expect.stringMatching(/right$/), 'start'])
  }
  expect(await aligns('> [align=center]:not(table)')).toEqual(Array(2).fill(expect.stringMatching(/center$/)))
  expect(await aligns('[align=right] > *')).toEqual(Array(2).fill(expect.stringMatching(/right$/)))
  const [left, right] = await page.locator('#preview > table[align]').evaluate((el) => {
    const [box, around] = [el, el.previousElementSibling].map((e) => e.getBoundingClientRect())
    return [box.left - around.left, around.right - box.right]
  })
  expect(left).toBeGreaterThan(50)
  expect(Math.abs(left - right)).toBeLessThanOrEqual(1)
  await close()
})

test('그림은 찌그러지지 않고 폭을 넘지 않는다', async () => {
  const sizes = ['', 'height="20"', 'width="100"', 'width="4000" height="2000"', 'width="100" height="100"']
  const { page, close } = await start(['sizes.md'], {
    'wide.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="teal"/></svg>',
    'sizes.md': sizes.map((size) => `<p><img src="wide.svg" ${size}></p>\n`).join('\n'),
  })
  await page.waitForFunction(() => [...document.querySelectorAll('#preview img')].every((img) => img.naturalWidth > 0))
  const shown = await page.locator('#preview img').evaluateAll((els) => els.map((el) => {
    const { width, height } = el.getBoundingClientRect()
    return [width, height]
  }))
  const room = await page.locator('#preview p').first().evaluate((el) => el.clientWidth)
  expect(shown).toEqual([[200, 100], [40, 20], [100, 50], [room, room / 2], [100, 50]])
  await close()
})

test('문서의 class 는 화면 모양을 빌리지 못한다', async () => {
  const { page, close } = await start(['class.md'], {
    'class.md': '첫 문단\n\n<div>글</div>\n\n<div class="tab primary recent btn cm-editor frontmatter">글</div>\n\n끝\n',
  })
  const [plain, named] = await page.locator('#preview > div').evaluateAll((els) => els.map((el) => {
    const { background, border, borderRadius, padding, margin, color, font, display } = getComputedStyle(el)
    return { background, border, borderRadius, padding, margin, color, font, display }
  }))
  expect(named).toEqual(plain)
  await close()
})

test('넓은 표와 코드는 안에서만 옆으로 움직인다', async () => {
  const long = 'abcdefghij'.repeat(30)
  const { page, close } = await start(['wide.md'], {
    'wide.md': `| ${long} | b |\n|---|---|\n| 1 | 2 |\n\n\`\`\`\n${long}\n\`\`\`\n\n# ${long}\n\nhttps://example.com/${long}\n\n` +
      `- \`${long}\`\n\n> ${long}\n\n<fieldset><legend>묶음</legend>${long}</fieldset>\n\n<kbd>${long}</kbd>\n`,
  })
  const overflow = (selector) => page.locator(selector).evaluate((el) => el.scrollWidth - el.clientWidth)
  for (const mode of ['view', 'edit']) {
    expect(await page.locator('#workspace').getAttribute('data-mode')).toBe(mode)
    expect(await overflow('#preview-pane')).toBeLessThanOrEqual(0)
    for (const wide of ['table', 'pre']) expect(await overflow(`#preview ${wide}`)).toBeGreaterThan(100)
    await page.keyboard.press('Control+e')
  }
  await close()
})

test('탭 줄 키보드 조작', async () => {
  const { page, active, close } = await start(['basic.md', '다른 문서.md', 'empty.md'])
  await active.focus()
  for (const [key, name] of [['ArrowRight', 'basic.md'], ['ArrowRight', '다른 문서.md'], ['ArrowLeft', 'basic.md'], ['ArrowLeft', 'empty.md']]) {
    await page.keyboard.press(key)
    expect(await active.textContent()).toBe(name)
    expect(await active.evaluate((el) => el === document.activeElement)).toBe(true)
  }
  await close()
})

test('탭 줄에서 마지막 탭을 닫으면 초점이 파일 열기 버튼으로 간다', async () => {
  const { page, active, mode, close } = await start(['basic.md'])
  await active.focus()
  await page.keyboard.press('Control+w')
  await expect.poll(mode).toBe('empty')
  expect(await page.evaluate(() => document.activeElement.id)).toBe('empty-open')
  await close()
})

test('탭이 많아도 활성 탭은 보인다', async () => {
  const many = Array.from({ length: 25 }, (_, i) => `문서 번호 ${i}.md`)
  const { page, active, close } = await start(many, Object.fromEntries(many.map((n) => [n, `# ${n}\n`])))
  const inside = () => active.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return r.width >= 80 && r.left >= -1 && r.right <= innerWidth + 1
  })
  expect(await active.textContent()).toBe('문서 번호 24.md')
  expect(await inside()).toBe(true)
  await page.keyboard.press('Control+Tab')
  expect(await active.textContent()).toBe('문서 번호 0.md')
  expect(await inside()).toBe(true)
  await active.focus()
  for (const [key, i] of [['ArrowLeft', 24], ['ArrowRight', 0], ['ArrowRight', 1]]) {
    await page.keyboard.press(key)
    await page.waitForTimeout(200)   // a native scroll of the strip would be animated
    expect(await active.textContent()).toBe(`문서 번호 ${i}.md`)
    expect(await inside()).toBe(true)
  }
  await close()
})

test('문서를 열면 바로 키보드로 스크롤된다', async () => {
  const { page, scrollTop, close } = await start(['basic.md'])
  await page.keyboard.press('PageDown')
  await expect.poll(scrollTop).toBeGreaterThan(0)
  await close()
})

test('어두운 화면 설정을 따른다', async () => {
  const { page, close } = await start(['basic.md'])
  const brightness = () => page.evaluate(() => {
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.fillStyle = getComputedStyle(document.body).backgroundColor
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
    if (a !== 255) throw new Error('body has no background')
    return (r + g + b) / 3 / 255
  })
  await page.emulateMedia({ colorScheme: 'dark' })
  expect(await brightness()).toBeLessThan(0.5)
  await page.emulateMedia({ colorScheme: 'light' })
  expect(await brightness()).toBeGreaterThan(0.5)
  await close()
})

test('파일 > 열기로 여러 파일', async () => {
  const { app, page, path, tabs, close } = await start([])
  await patchDialogs(app, { open: [[path('basic.md'), path('다른 문서.md')]] })
  await page.keyboard.press('Control+o')
  await expect.poll(() => tabs.count()).toBe(2)
  await close()
})

test('열지 못한 파일은 모두 알리고 나머지는 연다', async () => {
  const { app, page, path, tabs, status, close } = await start([])
  fs.mkdirSync(path('폴더.md'))
  await patchDialogs(app, { open: [[path('none.md'), path('폴더.md'), path('basic.md')]] })
  await page.keyboard.press('Control+o')
  await expect.poll(() => tabs.count()).toBe(1)
  expect(await status()).toBe(`파일을 찾을 수 없습니다: ${path('none.md')}\n파일을 읽지 못했습니다: ${path('폴더.md')}`)
  await close()
})

test('허용되지 않은 파일은 열 수 없다고 알린다', async () => {
  const { app, tabs, status, close } = await start([])
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.send('open-doc', { error: 'not-allowed', path: 'C:\\x.md' })
  })
  await expect.poll(status).toBe('파일을 열 수 없습니다: C:\\x.md')
  expect(await tabs.count()).toBe(0)
  await close()
})

test('선택한 글은 문서에서도 찾기 칸에서도 프로그램의 색이다', async () => {
  const { page, close } = await start(['basic.md'])
  await page.keyboard.press('Control+f')
  const { wanted, seen } = await page.evaluate(() => {
    const colors = ({ backgroundColor, color }) => [backgroundColor, color]
    const el = document.createElement('div')
    el.style.cssText = 'background: var(--select); color: var(--ink)'
    document.body.append(el)
    return {
      wanted: colors(getComputedStyle(el)),
      seen: ['#preview p', 'body > #findbar > input'].map((s) => colors(getComputedStyle(document.querySelector(s), '::selection'))),
    }
  })
  expect(seen).toEqual([wanted, wanted])
  await close()
})
