import { test, expect } from 'vitest'
import { lineToOffset, offsetToLine } from '../../src/renderer/sync.js'

const A = [{ line: 0, top: 0 }, { line: 10, top: 200 }, { line: 20, top: 600 }]
test('줄 -> 위치', () => { expect([5, 10, 15, 25, -1].map((l) => lineToOffset(A, l))).toEqual([100, 200, 400, 600, 0]); expect(lineToOffset([], 5)).toBe(0) })
test('위치 -> 줄', () => { expect([100, 400, 9999, -5].map((o) => offsetToLine(A, o))).toEqual([5, 15, 20, 0]); expect(offsetToLine([], 5)).toBe(0) })
test('서로 역함수', () => expect(offsetToLine(A, lineToOffset(A, 7))).toBeCloseTo(7))
test('같은 줄이나 같은 위치의 기준점이 겹쳐도 유한한 값', () => {
  const D = [{ line: 0, top: 0 }, { line: 0, top: 30 }, { line: 4, top: 30 }, { line: 6, top: 30 }, { line: 8, top: 90 }, { line: 8, top: 120 }]
  for (const v of [-1, 0, 2, 4, 5, 8, 30, 60, 90, 120, 999]) {
    expect(Number.isFinite(lineToOffset(D, v))).toBe(true); expect(Number.isFinite(offsetToLine(D, v))).toBe(true)
  }
  expect(lineToOffset(D, 2)).toBe(30); expect(offsetToLine(D, 30)).toBe(6); expect(offsetToLine(D, 60)).toBe(7)
})
