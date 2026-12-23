import './styles.css'

// two frames: the first screen has been painted by then
requestAnimationFrame(() => requestAnimationFrame(() => window.api.ready()))
