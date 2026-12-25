import { isEnabled, MENUS } from './commands.js'

const UNTITLED = '저장하지 않은 새 파일'
// the text of each button; the one in the middle shows the ratio instead
const BUTTONS = [['view.zoomOut', '−'], ['view.zoomReset'], ['view.zoomIn', '+']]

const create = (tag, props) => Object.assign(document.createElement(tag), props)

// The row below the document: the path of the document at the left, the zoom at the right.
export function createBottombar(el, { getContext, run }) {
  const items = MENUS.flatMap((menu) => menu.items)
  const folder = create('span')
  const name = create('span')
  const pathEl = create('div', { className: 'path' })
  pathEl.append(folder, name)

  const buttons = BUTTONS.map(([id, textContent = '']) => {
    const { label, accel } = items.find((item) => item.id === id)
    const button = create('button', { textContent, title: `${label} (${accel})` })
    if (textContent) button.ariaLabel = label
    button.addEventListener('click', () => run(id))
    return [id, button]
  })
  const zoomEl = create('div', { className: 'zoom' })
  zoomEl.append(...buttons.map(([, button]) => button))
  const ratio = buttons[1][1]

  el.append(pathEl, zoomEl)
  // the mouse leaves the keyboard focus where it is
  el.addEventListener('mousedown', (event) => event.preventDefault())

  return {
    render(path) {
      const context = getContext()
      // no tab yet at start: the row can be on the screen for a moment then
      const text = path ?? (context.hasTab ? UNTITLED : '')
      const cut = path === null ? 0 : path.search(/[^\\/]*$/)
      folder.textContent = text.slice(0, cut)
      name.textContent = text.slice(cut)
      pathEl.title = path ?? ''
      ratio.textContent = `${Math.round(context.zoom * 100)}%`
      // not disabled: that would take the focus from a button that reaches the end
      for (const [id, button] of buttons) button.ariaDisabled = String(!isEnabled(id, context))
    },
  }
}
