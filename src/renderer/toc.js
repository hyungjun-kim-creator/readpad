export function activeHeading(headings, topLine) {
  return (headings.findLast((h) => h.line <= topLine) ?? headings[0])?.id ?? null
}

export function createToc(el, { onJump }) {
  let headings = []
  let drawn = null   // what the list shows, without the line numbers
  let current = null

  // neither an item nor the empty space below takes the focus from the document
  el.addEventListener('mousedown', (event) => event.preventDefault())
  el.addEventListener('click', (event) => {
    const link = event.target.closest('a')
    if (!link) return
    event.preventDefault()
    onJump(headings.find((h) => h.id === link.dataset.id))
  })

  function createLink({ level, text, id }) {
    const link = document.createElement('a')
    link.href = `#${id}`
    link.dataset.level = level
    link.dataset.id = id
    link.textContent = text
    link.style.paddingLeft = `${12 * level}px`
    return link
  }

  return {
    update(next) {
      headings = next
      const key = JSON.stringify(headings.map((h) => [h.level, h.id, h.text]))
      if (key === drawn) return   // typing redraws again and again
      drawn = key
      current = null
      const focused = el.contains(document.activeElement) && document.activeElement.dataset.id
      el.replaceChildren(...headings.map(createLink))
      if (!headings.length) el.append(Object.assign(document.createElement('p'), { textContent: '제목이 없습니다' }))
      if (focused !== false) [...el.querySelectorAll('a')].find((a) => a.dataset.id === focused)?.focus()
    },

    setActive(id) {
      if (id === current) return
      // nothing scrolls while the panel is hidden: then it is done again when it shows
      current = el.hidden ? null : id
      el.querySelector('[aria-current]')?.removeAttribute('aria-current')
      const link = [...el.querySelectorAll('a')].find((a) => a.dataset.id === id)
      if (!link) return
      link.setAttribute('aria-current', 'true')
      link.scrollIntoView({ block: 'nearest' })
    },
  }
}
