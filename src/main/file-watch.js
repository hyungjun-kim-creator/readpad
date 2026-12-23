import fs from 'node:fs'
import path from 'node:path'

const RETRIES = 5

export function createWatcher(onEvent, { debounceMs = 100 } = {}) {
  const files = new Map()    // lowercased path (Windows ignores case) -> watched file
  const folders = new Map()  // lowercased folder -> its one FSWatcher
  const keyOf = (p) => path.resolve(p).toLowerCase()
  const filesIn = (dir) => [...files.values()].filter((f) => f.dir === dir)

  function schedule(file, retries = RETRIES) {
    clearTimeout(file.timer)
    file.timer = setTimeout(check, debounceMs, file, retries)
  }

  // shortcut: sync read so it cannot race update/unwatch, but a slow network share stalls the window; go async if that bites
  function check(file, retries) {
    let bytes = null   // null: not on disk
    try {
      bytes = fs.readFileSync(file.path)
    } catch (e) {
      // locked or still being written is not a deletion
      if (e.code !== 'ENOENT') {
        if (retries > 0) schedule(file, retries - 1)
        return
      }
    }
    if (bytes === null ? file.known === null : file.known?.equals(bytes)) return
    file.known = bytes
    onEvent(bytes === null ? { path: file.path, type: 'deleted' } : { path: file.path, type: 'changed', bytes })
  }

  function drop(dir) {
    folders.get(dir)?.close()
    folders.delete(dir)
  }

  // the folder can no longer be watched: let each file's check report what is left
  function lose(dir) {
    drop(dir)
    filesIn(dir).forEach((f) => schedule(f))
  }

  function attach(dir) {
    if (folders.has(dir)) return
    try {
      const watcher = fs.watch(dir, (_, name) => {
        // Windows answers a deleted watched folder with an endless stream of events naming its full path
        if (name && path.isAbsolute(name)) return lose(dir)
        for (const f of filesIn(dir)) if (!name || f.name === name.toLowerCase()) schedule(f)
      })
      watcher.on('error', () => lose(dir))
      folders.set(dir, watcher)
    } catch {
      lose(dir)
    }
  }

  return {
    watch(p, bytes) {
      const key = keyOf(p)
      clearTimeout(files.get(key)?.timer)
      const file = { path: p, dir: path.dirname(key), name: path.basename(key), known: bytes }
      files.set(key, file)
      attach(file.dir)
    },
    update(p, bytes) {
      const file = files.get(keyOf(p))
      if (!file) return
      file.known = bytes
      attach(file.dir)
    },
    // a renamed or moved parent folder raises no event, so the app asks again when its window gets focus
    recheck() {
      files.forEach((f) => schedule(f))
    },
    unwatch(p) {
      const key = keyOf(p)
      const file = files.get(key)
      if (!file) return
      clearTimeout(file.timer)
      files.delete(key)
      if (!filesIn(file.dir).length) drop(file.dir)
    },
    close() {
      files.forEach((f) => clearTimeout(f.timer))
      files.clear()
      for (const dir of [...folders.keys()]) drop(dir)
    },
  }
}
