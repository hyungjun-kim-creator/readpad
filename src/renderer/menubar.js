import { isChecked, isEnabled, matchAccelerator } from './commands.js'

const SWITCHES = [['view.modeView', 'mode-view', '뷰어'], ['view.modeEdit', 'mode-edit', '편집']]

function create(tag, props) {
  return Object.assign(document.createElement(tag), props)
}

function createItem(label, { accel, role = 'menuitem' } = {}) {
  const row = create('div', { role, tabIndex: -1 })
  row.append(create('span', { textContent: label }))
  if (accel) row.append(create('span', { className: 'accel', textContent: accel }))
  return row
}

const itemsOf = (box) => [...box.querySelectorAll('[tabindex]')]

// The mouse never moves the focus. From the keyboard the focus goes into the menus; keepFocus(el) returns what gives it back.
export function createMenubar(navEl, switchEl, { menus, getContext, run, getRecent, openRecent, keepFocus }) {
  let menu = null       // the open menu: {box, top}
  let sub = null        // the open submenu: {box, row}
  let giveBack = null   // returns the focus to what had it before the bar
  let altAlone = false
  let closeTimer

  const hasFocus = () => navEl.contains(document.activeElement)

  navEl.role = 'menubar'
  const tops = menus.map(({ label }, i) => create('button',
    { role: 'menuitem', ariaHasPopup: 'menu', ariaExpanded: 'false', tabIndex: i ? -1 : 0, textContent: label }))
  navEl.append(...tops)

  const switches = SWITCHES.map(([command, id, textContent]) => {
    const button = create('button', { id, textContent })
    button.addEventListener('click', () => run(command))
    switchEl.append(button)
    return [command, button]
  })

  function refresh() {
    const context = getContext()
    for (const [command, button] of switches) {
      button.disabled = !isEnabled(command, context)
      button.ariaPressed = String(!!isChecked(command, context))
    }
  }

  function createBox(label, left, topEdge) {
    const box = create('div', { role: 'menu', ariaLabel: label })
    box.style.left = `${left}px`
    box.style.top = `${topEdge}px`
    navEl.append(box)
    return box
  }

  function openMenu(i) {
    const inBar = hasFocus()
    if (inBar) tops[i].focus()   // before the old menu goes, with what may have the focus in it
    closeMenu()
    const top = tops[i]
    const box = createBox(menus[i].label, top.offsetLeft, top.offsetTop + top.offsetHeight)
    const context = getContext()
    for (const { separator, id, label, accel, radio, check, submenu } of menus[i].items) {
      if (separator) {
        box.append(create('hr'))
        continue
      }
      const role = radio ? 'menuitemradio' : check ? 'menuitemcheckbox' : 'menuitem'
      const row = createItem(label, { accel, role })
      row.dataset.id = id
      if (radio || check) row.ariaChecked = String(!!isChecked(id, context))
      if (!isEnabled(id, context)) row.ariaDisabled = 'true'
      if (submenu) {
        row.dataset.submenu = submenu
        row.ariaHasPopup = 'menu'
        row.ariaExpanded = 'false'
      }
      box.append(row)
    }
    top.ariaExpanded = 'true'
    menu = { box, top }
  }

  // the only submenu: the recent files
  async function openSub(row, focusFirst) {
    if (!sub) {
      const { box } = menu
      const opened = sub = { row, box: createBox(row.firstChild.textContent, box.offsetLeft + box.offsetWidth, box.offsetTop + row.offsetTop - box.scrollTop) }
      opened.box.hidden = true
      row.ariaExpanded = 'true'
      const paths = await getRecent()
      if (sub !== opened) return
      opened.box.append(...paths.map((path) => {
        const item = createItem(path)
        item.dataset.path = path
        return item
      }))
      if (!paths.length) {
        const none = createItem('최근 파일이 없습니다')
        none.ariaDisabled = 'true'
        opened.box.append(none)
      }
      opened.box.hidden = false
      // long paths must not push it out of the window
      opened.box.style.left = `${Math.min(opened.box.offsetLeft, Math.max(innerWidth - opened.box.offsetWidth - 8, 0))}px`
      opened.box.style.maxHeight = `${innerHeight - opened.box.getBoundingClientRect().top - 8}px`
    }
    if (focusFirst) itemsOf(sub.box)[0]?.focus()
  }

  function closeSub() {
    if (!sub) return
    if (sub.box.contains(document.activeElement)) sub.row.focus()
    sub.row.ariaExpanded = 'false'
    sub.box.remove()
    sub = null
  }

  function closeMenu() {
    clearTimeout(closeTimer)
    closeSub()
    if (!menu) return
    if (menu.box.contains(document.activeElement)) menu.top.focus()
    menu.top.ariaExpanded = 'false'
    menu.box.remove()
    menu = null
  }

  // closes everything and gives the focus back
  function close() {
    closeMenu()
    if (!hasFocus()) return
    document.activeElement.blur()
    giveBack?.()
  }

  // Alt and F10
  function toggle() {
    if (document.querySelector('dialog:modal')) return
    if (menu || hasFocus()) close()
    else tops[0].focus()
  }

  function activate(row) {
    if (row.ariaDisabled === 'true') return
    const { id, path, submenu } = row.dataset
    if (submenu) {
      openSub(row, hasFocus())
      return
    }
    close()   // first: paste and undo act on what has the focus
    if (path) openRecent(path)
    else run(id)
  }

  function step(el, list, delta) {
    list[(list.indexOf(el) + delta + list.length) % list.length].focus()
  }

  // false: the key is not used here
  function barKey(key) {
    const top = document.activeElement
    if (key === 'ArrowLeft' || key === 'ArrowRight') step(top, tops, key === 'ArrowLeft' ? -1 : 1)
    else if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) {
      openMenu(tops.indexOf(top))
      itemsOf(menu.box).at(key === 'ArrowUp' ? -1 : 0).focus()
    } else if (key === 'Escape') close()
    else return false
    return true
  }

  function menuKey(key) {
    // opened with the mouse: from the first key on the focus is in the menu, so that nothing is typed elsewhere
    if (!hasFocus()) menu.top.focus()
    const el = document.activeElement
    const box = sub?.box.contains(el) ? sub.box : menu.box
    const items = itemsOf(box)
    const onItem = items.includes(el)
    const turn = (delta) => {
      const i = tops.indexOf(menu.top)
      openMenu((i + delta + tops.length) % tops.length)
      if (onItem) itemsOf(menu.box)[0].focus()
    }
    if (key === 'ArrowDown') step(el, items, 1)
    else if (key === 'ArrowUp') step(el, items, onItem ? -1 : 0)   // from the top button: the last one
    else if (key === 'Home') items[0].focus()
    else if (key === 'End') items.at(-1).focus()
    else if (key === 'ArrowRight') {
      if (el.dataset.submenu) openSub(el, true)
      else turn(1)
    } else if (key === 'ArrowLeft') {
      if (box === sub?.box) closeSub()
      else turn(-1)
    } else if (key === 'Escape') {
      if (sub) closeSub()
      else close()
    } else if (key === 'Enter' || key === ' ') {
      if (onItem) activate(el)
      else items[0].focus()
    }
  }

  // Registered before the app's shortcuts, so a key used here does not reach them.
  window.addEventListener('keydown', (event) => {
    const { key } = event
    if (key === 'Alt') {
      if (!event.repeat) altAlone = !event.ctrlKey && !event.shiftKey && !event.metaKey
      return
    }
    altAlone = false
    const used = () => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    if (key === 'F10' && !event.altKey && !event.ctrlKey && !event.shiftKey) {
      used()
      toggle()
      return
    }
    if (!menu && !hasFocus()) return
    if (matchAccelerator(event)) {
      close()   // the shortcut then runs
      return
    }
    if (['Control', 'Shift', 'Meta'].includes(key)) return
    if (event.altKey) {
      // Not prevented: Alt+F4 and Alt+Space are Windows's. In the menu, the focus lets nothing reach the document.
      if (menu) {
        if (!hasFocus()) menu.top.focus()
        event.stopImmediatePropagation()
      }
      return
    }
    if (menu) {
      used()
      menuKey(key)
    } else if (barKey(key)) used()
  }, true)

  window.addEventListener('keyup', (event) => {
    if (event.key !== 'Alt' || !altAlone) return
    altAlone = false
    event.preventDefault()   // Windows would go into the window's system menu
    toggle()
  }, true)

  window.addEventListener('blur', () => {
    altAlone = false
    close()
  })

  window.addEventListener('mousedown', (event) => {
    altAlone = false
    if (!navEl.contains(event.target)) close()
  }, true)

  navEl.addEventListener('focusin', (event) => {
    if (!navEl.contains(event.relatedTarget)) giveBack = event.relatedTarget && keepFocus(event.relatedTarget)
  })
  // the whole top bar: a click on an empty part of it would take the focus too
  navEl.parentElement.addEventListener('mousedown', (event) => event.preventDefault())

  navEl.addEventListener('click', (event) => {
    const top = tops.indexOf(event.target.closest('button'))
    if (top >= 0) {
      if (menu?.top === tops[top]) close()
      else openMenu(top)
      return
    }
    const row = event.target.closest('[role^=menuitem]')
    if (row) activate(row)
  })

  navEl.addEventListener('mouseover', (event) => {
    if (!menu) return
    const top = tops.indexOf(event.target.closest('button'))
    if (top >= 0) {
      if (menu.top !== tops[top]) openMenu(top)
      return
    }
    clearTimeout(closeTimer)
    const row = menu.box.contains(event.target) && event.target.closest('[role^=menuitem]')
    if (!row) return
    if (row.dataset.submenu) openSub(row, false)
    // late, so that the pointer can cross other items on its way into the submenu
    else if (sub) closeTimer = setTimeout(closeSub, 300)
  })

  refresh()
  return { refresh, close }
}
