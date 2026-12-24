import { build } from 'esbuild'
import { copyFile, rm } from 'node:fs/promises'
import { basename } from 'node:path'

await rm('dist', { recursive: true, force: true })
await build({
  entryPoints: ['src/renderer/app.js'], outdir: 'dist', bundle: true, format: 'iife',
  loader: { '.ttf': 'file' }, assetNames: '[name]',
})
for (const file of [
  'src/renderer/index.html',
  'src/renderer/fonts/PretendardVariable-LICENSE.txt',
  'brand/icon/svg/app-16.svg',
  'brand/icon/svg/app-64.svg',
  'brand/icon/svg/file-16.svg',
]) await copyFile(file, `dist/${basename(file)}`)
