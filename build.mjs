import { build } from 'esbuild'
import { copyFile, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'

await rm('dist', { recursive: true, force: true })
const { metafile } = await build({
  entryPoints: ['src/renderer/app.js'], outdir: 'dist', bundle: true, format: 'iife',
  loader: { '.ttf': 'file' }, assetNames: '[name]', metafile: true,
})
for (const file of [
  'src/renderer/index.html',
  'src/renderer/fonts/PretendardVariable-LICENSE.txt',
  'brand/icon/svg/app-16.svg',
  'brand/icon/svg/app-64.svg',
  'brand/icon/svg/file-16.svg',
]) await copyFile(file, `dist/${basename(file)}`)

// the licenses of the libraries in the bundle have to go out with it
const dirs = [...new Set(Object.keys(metafile.inputs)
  .map((file) => file.match(/^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]).filter(Boolean))].sort()
const notices = await Promise.all(dirs.map(async (dir) => {
  const file = (await readdir(dir)).find((name) => /^licen[sc]e/i.test(name))
  if (!file) throw new Error(`no license file in ${dir}`)
  return `${dir.replace(/^.*node_modules\//, '')}\n\n${(await readFile(`${dir}/${file}`, 'utf8')).trim()}\n`
}))
await writeFile('dist/THIRD-PARTY-NOTICES.txt', notices.join(`\n${'-'.repeat(70)}\n\n`))
