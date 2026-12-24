const SHOWN = 5

// The recent files of the empty screen. Their names come from the user's disk: set as text, never as HTML.
export function createRecentList(el, { getRecent, openRecent }) {
  const fallback = el.parentElement.querySelector('#empty-open')   // now, before any document is drawn
  let reads = 0

  function createEntry(path) {
    const entry = document.createElement('button')
    entry.title = path
    entry.append(Object.assign(document.createElement('img'), { src: 'file-16.svg', alt: '' }))
    const parts = path.split(/[\\/]/)
    for (const textContent of [parts.at(-1), parts.at(-2)]) entry.append(Object.assign(document.createElement('span'), { textContent }))
    // not on the second click of a double click: after a file that is gone, another one is under the pointer
    entry.addEventListener('click', (event) => { if (event.detail <= 1) openRecent(path) })
    const row = document.createElement('li')
    row.append(entry)
    return row
  }

  return {
    async refresh() {
      const read = ++reads
      const paths = await getRecent()
      if (read !== reads) return   // a later call wins
      const held = el.contains(document.activeElement) ? document.activeElement.title : null
      el.replaceChildren(...paths.slice(0, SHOWN).map(createEntry))
      el.hidden = !paths.length
      if (held !== null) ([...el.querySelectorAll('button')].find((b) => b.title === held) ?? fallback).focus()
    },
  }
}
