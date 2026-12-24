import fs from 'node:fs'
import { expect, test } from 'vitest'

const css = fs.readFileSync(new URL('../../src/renderer/styles.css', import.meta.url), 'utf8')
const pairs = css.matchAll(/--([\w-]+):\s*light-dark\((#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\)/gi)
const colors = Object.fromEntries([...pairs].map(([, name, light, dark]) => [name, [light, dark]]))

// relative luminance and contrast ratio as WCAG 2.1 defines them
function luminance(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map((part) => {
    const c = parseInt(part, 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a, b) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

// {name: 'backgrounds it is drawn on'} → what falls short, in words
function tooLow(wanted, min) {
  return Object.entries(wanted).flatMap(([fg, list]) => list.split(' ').flatMap((bg) => {
    const missing = [fg, bg].filter((name) => !colors[name])
    if (missing.length) return [`${fg}/${bg}: ${missing.join(', ')} 없음`]
    return ['light', 'dark'].flatMap((theme, i) => {
      const ratio = contrast(colors[fg][i], colors[bg][i])
      return ratio >= min ? [] : [`${fg}/${bg} ${theme}: ${ratio.toFixed(2)}`]
    })
  }))
}

test('글자는 바탕과 4.5:1 이상이다', () => {
  expect(tooLow({
    ink: 'mica bar paper sunken pop select found',
    soft: 'mica bar paper sunken pop select',
    faint: 'paper sunken',
    link: 'paper sunken select',
    'code-1': 'paper sunken select',
    'code-2': 'paper sunken select',
    'code-3': 'paper sunken select',
    'code-4': 'paper sunken select',
    'on-accent': 'accent',
    'on-pressed': 'pressed',
    'on-found-now': 'found-now',
    'on-toast': 'toast',
  }, 4.5)).toEqual([])
})

test('경계와 선택 표시는 3:1 이상이다', () => {
  expect(tooLow({
    'input-line': 'paper sunken pop',
    accent: 'paper bar pressed',
    faint: 'select',
  }, 3)).toEqual([])
})
