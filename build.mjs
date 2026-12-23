import { build } from 'esbuild'
import { copyFile, rm } from 'node:fs/promises'

await rm('dist', { recursive: true, force: true })
await build({ entryPoints: ['src/renderer/app.js'], outdir: 'dist', bundle: true, format: 'iife' })
await copyFile('src/renderer/index.html', 'dist/index.html')
