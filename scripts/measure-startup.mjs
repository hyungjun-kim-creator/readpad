// node scripts/measure-startup.mjs <exe> <md파일>
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const [exe, md] = process.argv.slice(2)
if (!exe || !md) {
  console.error('사용법: node scripts/measure-startup.mjs <exe> <md파일>')
  process.exit(1)
}

async function measureOnce() {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'readpad-measure-'))
  const log = path.join(userData, 'startup.log')
  const env = { ...process.env, READPAD_USER_DATA: userData, READPAD_STARTUP_LOG: log }
  delete env.ELECTRON_RUN_AS_NODE
  // without these a window hidden behind other windows may never paint
  const args = [
    '--disable-features=CalculateNativeWinOcclusion',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    path.resolve(md),
  ]
  const child = spawn(path.resolve(exe), args, { env, stdio: 'ignore' })
  let failed = null
  child.once('error', (e) => (failed = e))
  const running = () => child.exitCode === null && child.signalCode === null
  try {
    const deadline = Date.now() + 15000
    while (Date.now() < deadline) {
      const found = fs.existsSync(log) && fs.readFileSync(log, 'utf8').match(/startup-ms: (\d+)\n/)
      if (found) return Number(found[1])
      if (failed) throw failed
      if (!running()) throw new Error(`기록 없이 종료됨 (exit ${child.exitCode})`)
      await sleep(50)
    }
    throw new Error('15초 안에 기록이 없음')
  } finally {
    if (child.pid && running()) {
      const exited = new Promise((resolve) => child.once('exit', resolve))
      // the whole tree of the process started here, never by image name
      try {
        execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' })
      } catch {
        child.kill()   // taskkill also fails when the process has just exited by itself
      }
      await Promise.race([exited, sleep(5000, null, { ref: false })])
    }
    try {
      fs.rmSync(userData, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 })
    } catch (e) {
      // a throw in finally would replace the measured value
      console.error(`임시 폴더를 지우지 못함: ${userData} (${e.code})`)
    }
  }
}

const values = []
for (let i = 1; i <= 5; i++) {
  values.push(await measureOnce())
  console.log(`${i}회: ${values.at(-1)} ms`)
}
console.log(`중앙값: ${values.toSorted((a, b) => a - b)[2]} ms`)
