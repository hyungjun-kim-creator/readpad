export function activeHeading(headings, topLine) {
  return (headings.findLast((h) => h.line <= topLine) ?? headings[0])?.id ?? null
}
