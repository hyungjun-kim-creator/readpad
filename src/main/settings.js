import fs from 'node:fs'
import path from 'node:path'
import { isUncPath } from './paths.js'

const MAX_RECENT = 10

export const DEFAULTS = {
  recent: [],
  tocVisible: true,
  zoom: 1,
  window: { width: 1100, height: 800, maximized: false },
}

export const clampZoom = (factor) => Math.min(Math.max(factor, 0.5), 3)   // the ends of ZOOM_STEPS in zoom.js
const positive = (v, fallback) => (Number.isFinite(v) && v > 0 ? v : fallback)
const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback)

export function loadSettings(file) {
  let raw
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    // missing or broken settings must never stop the app from starting
  }
  const win = raw?.window
  return {
    recent: (Array.isArray(raw?.recent) ? raw.recent : [])
      // checking a network share can stall startup, and startup must not contact other computers
      .filter((p) => typeof p === 'string' && (isUncPath(p) || fs.existsSync(p)))
      .slice(0, MAX_RECENT),
    tocVisible: bool(raw?.tocVisible, DEFAULTS.tocVisible),
    zoom: clampZoom(positive(raw?.zoom, DEFAULTS.zoom)),
    window: {
      width: positive(win?.width, DEFAULTS.window.width),
      height: positive(win?.height, DEFAULTS.window.height),
      // position may be negative (monitor left of the primary one) and is absent until first saved
      ...(Number.isFinite(win?.x) && { x: win.x }),
      ...(Number.isFinite(win?.y) && { y: win.y }),
      maximized: bool(win?.maximized, DEFAULTS.window.maximized),
    },
  }
}

export function saveSettings(file, settings) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(settings, null, 2))
}

export function addRecent(settings, filePath) {
  const key = filePath.toLowerCase()
  const rest = settings.recent.filter((p) => p.toLowerCase() !== key)
  return { ...settings, recent: [filePath, ...rest].slice(0, MAX_RECENT) }
}
