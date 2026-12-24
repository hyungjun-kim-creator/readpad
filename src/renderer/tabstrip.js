import { isDirty, tabTitles } from './tabs.js'

export function createTabStrip(el, { store, onActivate, onClose }) {
  const idOf = (target) => Number(target.closest('.tab')?.dataset.id)

  // a mouse click, on a tab or beside them, leaves the keyboard focus in the document
  el.addEventListener('mousedown', (event) => event.preventDefault())
  el.addEventListener('click', (event) => {
    const id = idOf(event.target)
    if (!id) return
    if (event.target.closest('.tab-close')) onClose(id)
    else onActivate(id)
  })
  // with Shift the browser scrolls sideways by itself
  el.addEventListener('wheel', (event) => { if (!event.shiftKey) el.scrollLeft += event.deltaY })
  el.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step) return
    event.preventDefault()   // the strip would scroll as well
    const i = store.tabs.findIndex((t) => t.id === store.activeId)
    onActivate(store.tabs[(i + step + store.tabs.length) % store.tabs.length].id)
  })

  function createTab(tab, title) {
    const active = tab.id === store.activeId
    const tabEl = document.createElement('div')
    tabEl.className = 'tab'
    tabEl.role = 'tab'
    tabEl.ariaSelected = String(active)
    tabEl.tabIndex = active ? 0 : -1
    tabEl.title = tab.path ?? title
    tabEl.dataset.id = tab.id
    tabEl.dataset.disk = tab.disk

    const label = document.createElement('span')
    label.className = 'tab-title'
    label.textContent = title
    const close = document.createElement('button')
    close.className = 'tab-close'
    close.ariaLabel = '닫기'
    close.tabIndex = -1
    tabEl.append(label, isDirty(tab) ? ' ●' : '', close)
    return tabEl
  }

  return {
    render() {
      const hadFocus = el.contains(document.activeElement)
      const titles = tabTitles(store.tabs)
      el.replaceChildren(...store.tabs.map((tab, i) => createTab(tab, titles[i])))
      const active = el.querySelector('[aria-selected=true]')
      active?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      if (hadFocus) active?.focus()
    },
  }
}
