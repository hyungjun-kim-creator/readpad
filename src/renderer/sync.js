// anchors는 문서 순서대로다. 이웃끼리 line이나 top이 같을 수 있지만,
// 고른 구간은 항상 a[from] <= x < b[from]이라 0으로 나누지 않는다.
function interpolate(anchors, x, from, to) {
  if (!anchors.length) return 0
  if (x <= anchors[0][from]) return anchors[0][to]
  const i = anchors.findIndex((p) => p[from] > x)
  if (i < 0) return anchors.at(-1)[to]
  const a = anchors[i - 1]
  const b = anchors[i]
  return a[to] + ((x - a[from]) / (b[from] - a[from])) * (b[to] - a[to])
}

export const lineToOffset = (anchors, line) => interpolate(anchors, line, 'line', 'top')
export const offsetToLine = (anchors, offset) => interpolate(anchors, offset, 'top', 'line')
