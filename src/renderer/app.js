import './styles.css'

const { api } = window

api.onCloseRequested(() => api.closeWindow())
api.ready()
// two frames: the first screen has been painted by then
requestAnimationFrame(() => requestAnimationFrame(() => api.painted()))
