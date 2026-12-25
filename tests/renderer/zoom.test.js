import { expect, test } from 'vitest'
import { stepZoom } from '../../src/renderer/zoom.js'

test('다음 단계', () => {
  expect(stepZoom(1, 1)).toBe(1.1); expect(stepZoom(1.1, 1)).toBe(1.25); expect(stepZoom(1, -1)).toBe(0.9)
  expect(stepZoom(3, 1)).toBe(3); expect(stepZoom(0.5, -1)).toBe(0.5)
})
test('단계 사이의 값은 가까운 단계로 간다', () => {
  expect(stepZoom(1.21, 1)).toBe(1.25); expect(stepZoom(1.21, -1)).toBe(1.1)
  expect(stepZoom(1.1 * 1.0000001, 1)).toBe(1.25)   // 예전 설정의 반올림 오차
  expect(stepZoom(1.1 ** -3, -1)).toBe(0.67)   // 75%로 보이던 것이 75%로 남지 않는다
})
