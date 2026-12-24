// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { createRecentList } from '../../src/renderer/recent.js'

test('늦게 온 앞선 읽기는 버린다', async () => {
  document.body.innerHTML = '<div><button id="empty-open"></button><ul></ul></div>'
  const el = document.querySelector('ul')
  const answers = []
  const list = createRecentList(el, { getRecent: () => new Promise((resolve) => answers.push(resolve)) })
  const first = list.refresh()
  const second = list.refresh()
  answers[1](['C:\\b\\새.md'])
  answers[0](['C:\\a\\옛.md'])
  await Promise.all([first, second])
  expect([...el.querySelectorAll('button')].map((b) => b.title)).toEqual(['C:\\b\\새.md'])
})
