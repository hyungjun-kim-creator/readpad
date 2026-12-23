import { test, expect } from 'vitest'
import { activeHeading } from '../../src/renderer/toc.js'

const H = [{ level: 1, text: 'A', id: 'a', line: 2 }, { level: 2, text: 'B', id: 'b', line: 10 }]
test('현재 제목', () => {
  expect(activeHeading(H, 0)).toBe('a'); expect(activeHeading(H, 2)).toBe('a'); expect(activeHeading(H, 9.5)).toBe('a')
  expect(activeHeading(H, 10)).toBe('b'); expect(activeHeading(H, 999)).toBe('b'); expect(activeHeading([], 5)).toBe(null)
})
