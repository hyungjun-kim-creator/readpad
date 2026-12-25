export const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]

// What shows as the same percentage counts as the same step.
const SAME = 0.005

export function stepZoom(from, direction) {
  return direction > 0
    ? ZOOM_STEPS.find((step) => step > from + SAME) ?? ZOOM_STEPS.at(-1)
    : ZOOM_STEPS.findLast((step) => step < from - SAME) ?? ZOOM_STEPS[0]
}
