# MD 뷰어·에디터 (mdfile) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `.md` 파일을 더블클릭하면 서식이 적용된 문서가 탭으로 열리고, 한 번의 조작으로 나란히 보기 편집 모드로 넘어가는 Windows용 프로그램을 만든다.

**Architecture:** Electron 3분할(main / preload / renderer). 순수 로직 모듈을 먼저 TDD로 만들고(Task 2~8), main과 preload 통로를 세운 뒤(Task 9), 화면을 세로 조각으로 하나씩 얹는다(Task 10~15). 화면 쪽은 `window.api` 만 쓰고 Electron·Node를 직접 부르지 않는다.

**Tech Stack:** Electron 45, JavaScript(ESM, 타입스크립트 없음), esbuild, vitest 5(+jsdom), playwright-core(Electron을 직접 구동하는 e2e), markdown-it 15, markdown-it-task-lists, DOMPurify 3, highlight.js 11, github-markdown-css, CodeMirror 6, electron-builder 26.

**Spec:** `docs/superpowers/specs/2026-12-23-md-viewer-editor-design.md` (이 계획은 그 문서를 구현한다. 실행자는 둘 다 읽는다.)

## Global Constraints

- 대상은 Windows 11 뿐이다. 화면에 보이는 글(메뉴, 안내문, 대화상자)은 모두 한국어다.
- 대상 확장자는 `.md`, `.markdown` 이다. 최근 파일은 최대 10개다.
- renderer 코드는 Electron·Node를 직접 부르지 않는다. `window.api`(Task 9)만 쓴다.
- 창 설정: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. preload는 CommonJS 단일 파일(`preload.cjs`)이다 (샌드박스에서는 ESM·로컬 require가 안 됨).
- 렌더링한 HTML은 DOM에 넣기 전에 반드시 정화한다. `script`, 이벤트 속성, `javascript:` 주소, `iframe`, `form`, `style` 태그, `style` 속성을 제거한다.
- 창의 주소 이동과 새 창 열기를 막는다. 외부 브라우저로 넘기는 주소는 `http`, `https` 만 허용한다.
- 저장은 항상 UTF-8이다. BOM 유무와 줄바꿈 방식(CRLF/LF)은 읽을 때 기억해 저장할 때 되돌린다. 고치지 않고 저장하면 원본과 바이트가 같아야 한다 (동의를 받고 변환하는 경우 제외).
- renderer 안에서 문서 글자는 항상 `\n` 줄바꿈만 쓴다. `\r\n` 변환은 `file-codec` 에서만 한다.
- 저장하지 않은 편집 내용이 묻지 않고 사라지는 경로가 없어야 한다. 자동 저장은 없다.
- 창을 다 닫으면 프로그램은 완전히 종료한다 (백그라운드 상주 금지). 꺼진 상태에서 문서가 보일 때까지 약 2초 이내.
- main에서 `dialog`, `shell` 의 함수는 구조 분해해 두지 말고 호출 시점에 `dialog.showMessageBox(...)` 형태로 부른다 (e2e 테스트가 바꿔 끼운다).
- 실행 시 필요한 라이브러리는 모두 esbuild로 묶는다. `dependencies` 는 비우고 전부 `devDependencies` 에 둔다.
- 직접 그리는 메뉴와 탭 줄은 키보드만으로 쓸 수 있어야 하고 ARIA 역할(menubar/menu/menuitem, tablist/tab)을 붙인다.
- 설치한 패키지 버전이 기억하는 API와 다르면 그 패키지의 README·타입 정의를 확인하고 맞춘다.

## Review Focus

명세가 직접 말하지 않지만 실제로 쓰다 걸리기 쉬운 입력들이다. 각 줄의 테스트는 표시한 Task에 넣어 두었다.

1. **한글과 공백이 든 경로·파일명** (`C:\내 문서\설계 문서.md`): 인자 해석, 이미지 주소, 탭 제목이 모두 정상이어야 한다. → Task 3, 6, 10
2. **다른 프로그램의 "지우고 다시 쓰기" 저장**: 파일이 잠깐 없어졌다 생겨도 "삭제"가 아니라 "변경"으로 다뤄야 한다. → Task 4, 13
3. **인코딩된 링크와 한글 링크, `#위치` 가 붙은 링크** (`다른%20문서.md#둘째`): 파일을 찾아 열고 그 위치로 가야 한다. → Task 6, 10
4. **빈 파일(0바이트)**: 오류 없이 열리고, 그대로 저장하면 0바이트여야 한다. → Task 2, 10
5. **"다른 이름으로 저장"의 대상이 이미 다른 탭에 열려 있는 파일**: 같은 파일의 탭이 둘이 되면 안 된다. 알리고 저장하지 않는다. → Task 7, 12

## File Structure

```
package.json            스크립트, electron-builder 설정
build.mjs               esbuild로 renderer를 dist/ 에 묶고 index.html 복사
vitest.config.js        단위 테스트 (tests/main, tests/renderer)
vitest.e2e.config.js    e2e 테스트 (tests/e2e), 순차 실행, 제한 30초
scripts/measure-startup.mjs   기동 시간 측정
src/main/
  main.js               창, 단일 실행, IPC, 보안, 닫기 절차
  file-codec.js         바이트 <-> 글자 (순수)
  file-watch.js         외부 변경·삭제 감지
  settings.js           설정 파일
  paths.js              경로 판별, 허용 목록, 인자 해석 (순수)
src/preload/preload.cjs window.api 노출
src/renderer/
  index.html, styles.css
  app.js                진입점. 부품 연결, runCommand, 전역 단축키
  files.js              열기·저장·닫기·외부 변경 처리 절차
  preview.js            미리보기 그리기, 링크·이미지 처리
  tabstrip.js           탭 줄 DOM
  menubar.js            상단 바 DOM
  findbar.js            뷰어 찾기
  editor.js             CodeMirror 감싸기
  markdown.js           원문 -> 안전한 HTML + 제목 목록 (순수)
  links.js              링크·이미지 주소 분류 (순수)
  tabs.js               탭 상태 규칙 (순수)
  commands.js           메뉴·단축키 정의 (순수)
  sync.js               줄 <-> 화면 위치 계산
  toc.js                목차 패널
tests/main/*.test.js, tests/renderer/*.test.js, tests/e2e/*.test.js, tests/e2e/helpers.js
```

## 공통 타입

```js
/** @typedef {{encoding:'utf8'|'euc-kr'|'utf-16le'|'utf-16be', bom:boolean, eol:'\r\n'|'\n', mixedEol:boolean}} CodecInfo */
/** @typedef {{path:string, text:string, info:CodecInfo}} Doc            text는 \n 줄바꿈 */
/** @typedef {{error:'not-found'|'not-allowed'|'read-failed', path:string, message?:string}} OpenError */
/** @typedef {{recent:string[], tocVisible:boolean, zoom:number, window:{width:number,height:number,x?:number,y?:number,maximized:boolean}}} Settings */
/** @typedef {{level:number, text:string, id:string, line:number}} Heading   line은 원문의 0부터 세는 줄 번호 */
/** @typedef {{id:number, path:string|null, text:string, savedText:string|null, info:CodecInfo, mode:'view'|'edit', topLine:number, editorState:any, disk:'ok'|'conflict'|'kept'|'deleted', pending:{text:string,info:CodecInfo}|null}} Tab */
```

---

### Task 1: 뼈대와 위험 확인

명세 11장의 두 위험(기동 시간, 설치 파일 만들기 권한)을 가장 먼저 잰다. 여기서 만든 뼈대는 버리지 않고 계속 쓴다.

**Files:**
- Create: `.gitignore`, `package.json`, `build.mjs`, `vitest.config.js`, `vitest.e2e.config.js`, `scripts/measure-startup.mjs`, `src/main/main.js`, `src/preload/preload.cjs`, `src/renderer/index.html`, `src/renderer/app.js`, `src/renderer/styles.css`, `tests/e2e/helpers.js`, `tests/e2e/smoke.test.js`, `docs/risk-check.md`

**Interfaces:**
- Produces (테스트 도우미, 이후 모든 e2e가 씀):
  - `launch({files?: Record<string, string|Buffer>, open?: string[], userData?: string}): Promise<{app, page, dir, userData, path(name: string): string, close(): Promise<void>}>` — 새 임시 폴더에 `files` 를 쓰고, `open` 의 이름들을 실행 인자로 넘겨 앱을 띄운다. `MDFILE_USER_DATA` 로 임시 설정 폴더를 준다. `#workspace` 가 나타날 때까지 기다린 뒤 돌려준다. `close()` 는 main에서 `app.exit(0)` 을 불러 강제로 끝낸다 (저장 확인 절차에 막히지 않게).
  - e2e의 단언은 vitest의 `expect` 와 `expect.poll` 로 쓴다 (Playwright의 `expect` 는 쓰지 않는다).
  - `patchDialogs(app, {ask?: string[], save?: (string|null)[], open?: string[][]}): Promise<void>` — main의 `dialog.showMessageBox / showSaveDialog / showOpenDialog` 를 바꿔 끼운다. `ask` 는 누를 버튼의 글자(예: `'저장 안 함'`)를 순서대로 담은 대기열이다.
  - `dialogCalls(app): Promise<{kind:'ask'|'save'|'open', options:object}[]>`
- Produces (환경 변수): `MDFILE_USER_DATA`(설정 폴더 바꾸기), `MDFILE_STARTUP_LOG`(파일 경로. 첫 화면이 그려지면 `startup-ms: <숫자>` 한 줄을 덧붙임)
- Produces (`window.api`): `ready(): void`

- [ ] **Step 1: 저장소와 패키지 준비**

`git init` 후 `.gitignore` 에 `node_modules/`, `dist/`, `release/` 를 넣는다. `package.json`:

```json
{
  "name": "mdfile", "version": "0.1.0", "private": true, "type": "module",
  "main": "src/main/main.js",
  "scripts": {
    "build": "node build.mjs",
    "start": "npm run build && electron .",
    "test": "vitest run",
    "test:e2e": "npm run build && vitest run --config vitest.e2e.config.js",
    "dist": "npm run build && electron-builder --win nsis"
  },
  "build": {
    "appId": "local.mdfile", "productName": "mdfile",
    "directories": { "output": "release" },
    "files": ["src/main/**", "src/preload/**", "dist/**", "package.json"],
    "win": { "target": "nsis" },
    "nsis": { "oneClick": true, "perMachine": false },
    "fileAssociations": [{ "ext": ["md", "markdown"], "name": "Markdown 문서", "role": "Editor" }]
  }
}
```

Run: `npm install --save-dev electron electron-builder esbuild vitest jsdom playwright-core markdown-it markdown-it-task-lists dompurify highlight.js github-markdown-css codemirror @codemirror/state @codemirror/view @codemirror/commands @codemirror/search @codemirror/language @codemirror/lang-markdown @lezer/highlight`

`build.mjs`: `src/renderer/app.js` 를 `dist/app.js`(+`dist/app.css`)로 묶고(`bundle`, `format: 'iife'`), `src/renderer/index.html` 을 `dist/index.html` 로 복사한다.

Commit: `git add -A && git commit -m "chore: project scaffold, spec and plan"`

- [ ] **Step 2: 실패하는 e2e 스모크 테스트 작성** (`tests/e2e/smoke.test.js`)

```js
test('창이 뜨고 기동 시간을 기록한다', async () => {
  const log = path.join(os.tmpdir(), `mdfile-startup-${Date.now()}.log`)
  process.env.MDFILE_STARTUP_LOG = log
  const s = await launch({ files: { 'a.md': '# 안녕\n' }, open: ['a.md'] })
  expect(await s.page.title()).toContain('mdfile')
  expect(await s.page.locator('#workspace').count()).toBe(1)
  expect(await s.page.evaluate(() => typeof require + typeof process)).toBe('undefinedundefined')
  await expect.poll(() => fs.existsSync(log) && fs.readFileSync(log, 'utf8')).toMatch(/startup-ms: \d+/)
  await s.close()
})
```

- [ ] **Step 3: 실패 확인** — Run: `npm run test:e2e` / Expected: FAIL (`helpers.js` 의 `launch` 없음)

- [ ] **Step 4: 최소 구현**

- `tests/e2e/helpers.js`: 위 Interfaces의 세 함수. `playwright-core` 의 `_electron.launch({ args: ['.', ...files], env })` 를 쓴다.
- `src/main/main.js`: `MDFILE_USER_DATA` 가 있으면 `app.setPath('userData', 값)`. 창 하나를 Global Constraints의 창 설정으로 만들고 `dist/index.html` 을 불러온다. `Menu.setApplicationMenu(null)`. renderer가 `ready` 를 보내면 `MDFILE_STARTUP_LOG` 파일에 `startup-ms: ${Date.now() - process.getCreationTime()}` 한 줄을 덧붙인다. 모든 창이 닫히면 `app.quit()`.
- `src/preload/preload.cjs`: `contextBridge.exposeInMainWorld('api', { ready })`.
- `src/renderer/index.html`: `<title>mdfile</title>`, CSP 메타 태그(`default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src file: https: http: data:; font-src 'self'`), `<main id="workspace">`. 전체 구조는 Task 10에서 채운다.
- `src/renderer/app.js`: `requestAnimationFrame` 두 번 뒤에 `window.api.ready()`.

- [ ] **Step 5: 통과 확인** — Run: `npm run test:e2e` / Expected: PASS

- [ ] **Step 6: 위험 A — 기동 시간 측정**

`scripts/measure-startup.mjs <exe> <md파일>`: 5번 반복해 exe를 띄우고, `MDFILE_STARTUP_LOG` 에 새 줄이 생기면 그 값을 읽고 프로세스를 끝낸다(제한 15초). 5개 값과 중앙값을 출력한다.

Run: `npm run build; npx electron-builder --win --dir; node scripts/measure-startup.mjs release/win-unpacked/mdfile.exe <아무 .md>`
Expected: 중앙값 2000 이하.

**중앙값이 2000을 넘으면 여기서 멈춘다.** 측정값을 사용자에게 보여주고 (가) 그 속도를 받아들임, (나) Rust와 MSVC를 설치하고 Tauri로 바꿈 중에 고르게 한다. 답을 받기 전에는 다음 Task로 가지 않는다.

- [ ] **Step 7: 위험 B — 설치 파일 만들기**

Run: `npm run dist`
Expected: `release/mdfile Setup 0.1.0.exe` 생성.

**심볼릭 링크 권한 오류(`A required privilege is not held by the client`) 등 권한 문제로 실패하면 멈춘다.** 오류 원문과 필요한 조치(Windows 개발자 모드 켜기 또는 관리자 권한 터미널)를 사용자에게 알리고 동의를 받은 뒤 진행한다. 시스템 설정을 임의로 바꾸지 않는다.

- [ ] **Step 8: 결과 기록 후 커밋**

`docs/risk-check.md` 에 5개 측정값, 중앙값, 설치 파일 생성 성공 여부와 필요한 조치를 적는다.

```bash
git add -A && git commit -m "feat: app skeleton, startup measurement, installer check"
```

---

### Task 2: file-codec (인코딩·BOM·줄바꿈)

**Files:**
- Create: `src/main/file-codec.js`
- Test: `tests/main/file-codec.test.js`

**Interfaces:**
- Produces:
  - `decodeFile(bytes: Buffer): {text: string, info: CodecInfo}`
  - `encodeFile(text: string, info: CodecInfo): Buffer` — 항상 UTF-8. BOM은 `info.encoding === 'utf8' && info.bom` 일 때만 붙인다. `\n` 을 `info.eol` 로 바꾼다.
  - `savedInfo(info: CodecInfo): CodecInfo` — 저장 뒤의 정보: `{encoding:'utf8', bom: info.encoding === 'utf8' && info.bom, eol: info.eol, mixedEol: false}`

- [ ] **Step 1: 실패하는 테스트 작성**

```js
const u8 = (s) => Buffer.from(s, 'utf8')
const bom = Buffer.from([0xEF, 0xBB, 0xBF])
const roundTrip = (b) => { const { text, info } = decodeFile(b); return encodeFile(text, info).equals(b) }

test('UTF-8 LF', () => {
  const { text, info } = decodeFile(u8('# 제목\n본문\n'))
  expect(text).toBe('# 제목\n본문\n')
  expect(info).toEqual({ encoding: 'utf8', bom: false, eol: '\n', mixedEol: false })
  expect(roundTrip(u8('# 제목\n본문\n'))).toBe(true)
})
test('BOM + CRLF 보존', () => {
  const b = Buffer.concat([bom, u8('a\r\nb\r\n')])
  const { text, info } = decodeFile(b)
  expect(text).toBe('a\nb\n')
  expect(info).toEqual({ encoding: 'utf8', bom: true, eol: '\r\n', mixedEol: false })
  expect(roundTrip(b)).toBe(true)
})
test('EUC-KR은 읽고 UTF-8로 저장', () => {
  const { text, info } = decodeFile(Buffer.from([0xC7, 0xD1, 0xB1, 0xDB]))   // '한글'
  expect(text).toBe('한글'); expect(info.encoding).toBe('euc-kr')
  expect(encodeFile(text, info).equals(u8('한글'))).toBe(true)
})
test('UTF-16 LE/BE (BOM 있음)', () => {
  expect(decodeFile(Buffer.from([0xFF, 0xFE, 0x41, 0x00, 0x0A, 0x00]))).toMatchObject({ text: 'A\n', info: { encoding: 'utf-16le' } })
  expect(decodeFile(Buffer.from([0xFE, 0xFF, 0x00, 0x41]))).toMatchObject({ text: 'A', info: { encoding: 'utf-16be' } })
})
test('섞인 줄바꿈은 많은 쪽으로, 동률이면 CRLF', () => {
  const a = decodeFile(u8('a\r\nb\r\nc\nd'))
  expect(a.info).toMatchObject({ eol: '\r\n', mixedEol: true }); expect(a.text).toBe('a\nb\nc\nd')
  expect(encodeFile(a.text, a.info).toString()).toBe('a\r\nb\r\nc\r\nd')
  expect(decodeFile(u8('a\nb\nc\r\nd')).info).toMatchObject({ eol: '\n', mixedEol: true })
  expect(decodeFile(u8('a\r\nb\n')).info.eol).toBe('\r\n')
})
test('줄바꿈이 없으면 CRLF를 기본으로', () => {
  expect(decodeFile(u8('abc')).info).toMatchObject({ eol: '\r\n', mixedEol: false }); expect(roundTrip(u8('abc'))).toBe(true)
})
test('빈 파일', () => {            // Review Focus 4
  const { text, info } = decodeFile(Buffer.alloc(0))
  expect(text).toBe(''); expect(info).toEqual({ encoding: 'utf8', bom: false, eol: '\r\n', mixedEol: false })
  expect(encodeFile('', info).length).toBe(0)
})
test('savedInfo', () => {
  expect(savedInfo({ encoding: 'euc-kr', bom: false, eol: '\n', mixedEol: true })).toEqual({ encoding: 'utf8', bom: false, eol: '\n', mixedEol: false })
  expect(savedInfo({ encoding: 'utf8', bom: true, eol: '\r\n', mixedEol: false }).bom).toBe(true)
})
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run tests/main/file-codec.test.js` / Expected: FAIL (모듈 없음)
- [ ] **Step 3: 구현** — 판별 순서: BOM(EF BB BF / FF FE / FE FF) → `new TextDecoder('utf-8', {fatal: true})` 성공이면 utf8 → 실패하면 `TextDecoder('euc-kr')`. 줄바꿈은 `\r\n` 개수와 혼자 있는 `\n` 개수를 세어 정한다.
- [ ] **Step 4: 통과 확인** — Run: `npx vitest run tests/main/file-codec.test.js` / Expected: PASS
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "feat: file codec preserving BOM and line endings"`

---

### Task 3: settings와 paths

**Files:**
- Create: `src/main/settings.js`, `src/main/paths.js`
- Test: `tests/main/settings.test.js`, `tests/main/paths.test.js`

**Interfaces:**
- Produces (`settings.js`):
  - `DEFAULTS: Settings` = `{recent: [], tocVisible: true, zoom: 1, window: {width: 1100, height: 800, maximized: false}}`
  - `loadSettings(file: string): Settings`, `saveSettings(file: string, s: Settings): void`
  - `addRecent(s: Settings, path: string): Settings` — 맨 앞에 넣고, 대소문자 무시로 중복 제거, 10개로 자름. 새 객체를 돌려준다.
- Produces (`paths.js`):
  - `isMarkdownPath(p: string): boolean`, `isUncPath(p: string): boolean`
  - `fileArgsFromArgv(argv: string[], cwd: string): string[]` — `argv[0]` 과 `-` 로 시작하는 인자를 빼고, Markdown 경로만 절대 경로로 돌려준다.
  - `createAllowList(): {allow(p: string): void, isAllowed(p: string): boolean}` — 정규화하고 대소문자를 무시한다.
  - `resolveLinked(fromPath: string, relPath: string): string | null` — `fromPath` 의 폴더 기준으로 풀어낸 절대 경로. Markdown 확장자가 아니거나 결과가 UNC면 `null`.

- [ ] **Step 1: 실패하는 테스트 작성**

```js
// settings.test.js — 각 테스트는 fs.mkdtempSync 로 만든 임시 폴더를 쓴다
test('파일이 없으면 기본값', () => expect(loadSettings(file)).toEqual(DEFAULTS))
test('깨진 JSON이면 기본값', () => { fs.writeFileSync(file, '{oops'); expect(loadSettings(file)).toEqual(DEFAULTS) })
test('형이 틀린 값은 그 항목만 기본값', () => {
  fs.writeFileSync(file, JSON.stringify({ zoom: 'abc', tocVisible: false }))
  expect(loadSettings(file)).toMatchObject({ zoom: 1, tocVisible: false })
})
test('없어진 최근 파일은 뺀다', () => {
  fs.writeFileSync(file, JSON.stringify({ recent: [existing, path.join(dir, 'gone.md')] }))
  expect(loadSettings(file).recent).toEqual([existing])
})
test('저장 후 다시 읽기', () => { saveSettings(file, { ...DEFAULTS, zoom: 1.21 }); expect(loadSettings(file).zoom).toBe(1.21) })
test('addRecent', () => {
  let s = addRecent(DEFAULTS, 'C:\\a\\x.md'); s = addRecent(s, 'C:\\a\\y.md'); s = addRecent(s, 'c:\\A\\X.md')
  expect(s.recent).toEqual(['c:\\A\\X.md', 'C:\\a\\y.md'])
  for (let i = 0; i < 12; i++) s = addRecent(s, `C:\\a\\${i}.md`)
  expect(s.recent.length).toBe(10); expect(DEFAULTS.recent).toEqual([])
})

// paths.test.js
test('isMarkdownPath', () => {
  expect(isMarkdownPath('a.MD')).toBe(true); expect(isMarkdownPath('a.markdown')).toBe(true); expect(isMarkdownPath('a.txt')).toBe(false)
})
test('isUncPath', () => {
  expect(isUncPath('\\\\srv\\share\\a.md')).toBe(true); expect(isUncPath('//srv/a.md')).toBe(true); expect(isUncPath('C:\\a.md')).toBe(false)
})
test('fileArgsFromArgv', () => {      // Review Focus 1
  expect(fileArgsFromArgv(['C:\\app\\mdfile.exe', '--flag', 'C:\\내 문서\\설계 문서.md'], 'C:\\')).toEqual(['C:\\내 문서\\설계 문서.md'])
  expect(fileArgsFromArgv(['electron.exe', '.', 'a.md', 'b.txt'], 'C:\\work')).toEqual(['C:\\work\\a.md'])
  expect(fileArgsFromArgv(['mdfile.exe'], 'C:\\')).toEqual([])
})
test('허용 목록', () => {
  const l = createAllowList(); l.allow('C:\\A\\b.md')
  expect(l.isAllowed('c:\\a\\B.md')).toBe(true); expect(l.isAllowed('C:\\a\\sub\\..\\b.md')).toBe(true); expect(l.isAllowed('C:\\a\\c.md')).toBe(false)
})
test('resolveLinked', () => {
  expect(resolveLinked('C:\\docs\\a.md', 'sub/다른 문서.md')).toBe('C:\\docs\\sub\\다른 문서.md')
  expect(resolveLinked('C:\\docs\\a.md', '..\\b.markdown')).toBe('C:\\b.markdown')
  expect(resolveLinked('C:\\docs\\a.md', 'x.txt')).toBe(null)
  expect(resolveLinked('C:\\docs\\a.md', '\\\\srv\\share\\x.md')).toBe(null)
})
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run tests/main/settings.test.js tests/main/paths.test.js` / Expected: FAIL
- [ ] **Step 3: 구현** — 경로 처리는 `node:path` 의 `win32` 를 명시적으로 쓴다.
- [ ] **Step 4: 통과 확인** — 같은 명령 / Expected: PASS
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "feat: settings store and path helpers"`

---

### Task 4: file-watch (외부 변경 감지)

**Files:**
- Create: `src/main/file-watch.js`
- Test: `tests/main/file-watch.test.js`

**Interfaces:**
- Produces: `createWatcher(onEvent: (e: {path: string, type: 'changed', bytes: Buffer} | {path: string, type: 'deleted'}) => void, opts?: {debounceMs?: number}): {watch(path: string, bytes: Buffer): void, update(path: string, bytes: Buffer): void, unwatch(path: string): void, close(): void}`
  - `watch` 의 `bytes` 는 앱이 알고 있는 현재 내용이다. `update` 는 앱이 스스로 저장한 뒤 그 내용을 알려준다.

- [ ] **Step 1: 실패하는 테스트 작성** (실제 임시 폴더 사용. `events` 는 `onEvent` 가 받은 것을 쌓는 배열, `debounceMs: 50`)

```js
test('외부 변경을 알린다', async () => {
  w.watch(p, Buffer.from('old')); fs.writeFileSync(p, 'new')
  await expect.poll(() => events.at(-1)).toMatchObject({ path: p, type: 'changed' })
  expect(events.at(-1).bytes.toString()).toBe('new')
})
test('같은 내용으로 다시 쓰면 알리지 않는다 (자기 저장)', async () => {
  w.watch(p, Buffer.from('old')); w.update(p, Buffer.from('mine')); fs.writeFileSync(p, 'mine')
  await new Promise((r) => setTimeout(r, 400)); expect(events).toEqual([])
})
test('삭제를 알린다', async () => {
  w.watch(p, Buffer.from('old')); fs.unlinkSync(p)
  await expect.poll(() => events.at(-1)).toEqual({ path: p, type: 'deleted' })
})
test('지우고 곧바로 다시 쓰면 변경 한 번으로 본다', async () => {     // Review Focus 2
  w.watch(p, Buffer.from('old')); fs.unlinkSync(p); fs.writeFileSync(p, 'replaced')
  await expect.poll(() => events.length).toBe(1)
  expect(events[0]).toMatchObject({ type: 'changed' }); expect(events[0].bytes.toString()).toBe('replaced')
})
test('임시 파일을 그 이름으로 바꿔치기해도 변경으로 본다', async () => {
  w.watch(p, Buffer.from('old')); fs.writeFileSync(p + '.tmp', 'swapped'); fs.renameSync(p + '.tmp', p)
  await expect.poll(() => events.at(-1)?.bytes?.toString()).toBe('swapped')
})
test('삭제된 뒤 다시 생기면 변경', async () => {
  w.watch(p, Buffer.from('old')); fs.unlinkSync(p)
  await expect.poll(() => events.length).toBe(1)
  fs.writeFileSync(p, 'back'); await expect.poll(() => events.at(-1)).toMatchObject({ type: 'changed' })
})
test('unwatch 뒤에는 알리지 않는다', async () => {
  w.watch(p, Buffer.from('old')); w.unwatch(p); fs.writeFileSync(p, 'new')
  await new Promise((r) => setTimeout(r, 400)); expect(events).toEqual([])
})
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run tests/main/file-watch.test.js` / Expected: FAIL
- [ ] **Step 3: 구현** — 파일이 아니라 **그 파일의 폴더**를 `fs.watch` 로 감시하고 파일 이름으로 거른다 (바꿔치기 저장에서도 감시가 끊기지 않게). 이벤트가 오면 `debounceMs` 만큼 조용해진 뒤 파일을 읽어, 없으면 `deleted`(한 번만), 알고 있던 바이트와 다르면 `changed` 를 낸다. 같으면 아무것도 내지 않는다. 자기 저장 무시는 이 비교로 해결되므로 별도 깃발을 두지 않는다.
- [ ] **Step 4: 통과 확인** — 같은 명령 / Expected: PASS
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "feat: file watcher with content comparison"`

---

### Task 5: markdown (원문 -> 안전한 HTML + 제목 목록)

**Files:**
- Create: `src/renderer/markdown.js`
- Test: `tests/renderer/markdown.test.js` (파일 첫 줄에 `// @vitest-environment jsdom`)

**Interfaces:**
- Produces:
  - `splitFrontmatter(src: string): {frontmatter: string | null, bodyStartLine: number}` — 첫 줄이 정확히 `---` 이고 뒤에 정확히 `---` 인 줄이 있을 때만 머리말로 본다.
  - `renderMarkdown(src: string): {html: string, headings: Heading[]}` — `html` 은 정화가 끝난 것이다. 블록 요소에 `data-line`(원문 기준 줄 번호, 머리말 줄 수 포함)이 붙고, 제목 요소에 `id` 가 붙는다.
  - 제목 id 규칙: 소문자로, 앞뒤 공백 제거, 글자(`\p{L}`)·숫자(`\p{N}`)·공백·`-`·`_` 외에는 삭제, 공백은 `-` 로. 비면 `section`. 겹치면 `-1`, `-2` 를 붙인다.

- [ ] **Step 1: 실패하는 테스트 작성**

```js
const dom = (src) => { const d = document.createElement('div'); d.innerHTML = renderMarkdown(src).html; return d }

test('블록에 줄 번호가 붙는다', () => {
  const d = dom('# A\n\n본문\n\n- 하나\n- 둘\n\n```js\nconst a = 1\n```')
  expect(d.querySelector('h1').dataset.line).toBe('0'); expect(d.querySelector('p').dataset.line).toBe('2')
  expect(d.querySelectorAll('li')[1].dataset.line).toBe('5'); expect(d.querySelector('pre [data-line], pre[data-line]')).not.toBe(null)
})
test('GitHub 방식 문법', () => {
  expect(dom('| a | b |\n|---|---|\n| 1 | 2 |').querySelector('table td').textContent).toBe('1')
  expect(dom('~~x~~').querySelector('s, del').textContent).toBe('x')
  expect(dom('https://example.com').querySelector('a').getAttribute('href')).toBe('https://example.com')
})
test('체크리스트는 표시만', () => {
  const boxes = dom('- [x] 완료\n- [ ] 할 일').querySelectorAll('input[type=checkbox]')
  expect(boxes.length).toBe(2); expect(boxes[0].checked).toBe(true); expect([...boxes].every((b) => b.disabled)).toBe(true)
})
test('코드 색칠, 모르는 언어도 오류 없음', () => {
  expect(dom('```js\nconst a = 1\n```').querySelector('pre code .hljs-keyword')).not.toBe(null)
  expect(dom('```nolang\n<b>x</b>\n```').querySelector('pre code').textContent).toContain('<b>x</b>')
})
test('위험한 것은 제거한다', () => {
  const d = dom('<script>window.x=1</script>\n\n<img src="x" onerror="window.x=1">\n\n[k](javascript:alert(1))\n\n' +
    '<iframe src="https://a.b"></iframe><form><button>b</button></form><style>p{color:red}</style>\n\n' +
    '<p style="color:red">s</p>\n\n<input type="text">\n\n<input type="checkbox">')
  expect(d.querySelector('script, iframe, form, style, button')).toBe(null)
  expect(d.querySelector('img').hasAttribute('onerror')).toBe(false)
  expect(d.querySelector('a[href^="javascript:"]')).toBe(null); expect(d.querySelector('[style]')).toBe(null)
  expect(d.querySelector('input[type=text]')).toBe(null); expect(d.querySelector('input[type=checkbox]').disabled).toBe(true)
})
test('안전한 HTML은 남긴다', () => {
  const d = dom('<details><summary>더 보기</summary>\n\n내용\n\n</details>\n\n<img src="a.png" width="10">')
  expect(d.querySelector('details summary').textContent).toBe('더 보기'); expect(d.querySelector('img').getAttribute('width')).toBe('10')
})
test('YAML 머리말은 상자로', () => {
  const r = renderMarkdown('---\nname: x\n---\n# A'); const d = dom('---\nname: x\n---\n# A')
  expect(d.firstElementChild.matches('pre.frontmatter')).toBe(true); expect(d.firstElementChild.textContent).toBe('name: x')
  expect(d.firstElementChild.dataset.line).toBe('0'); expect(d.querySelector('h1').dataset.line).toBe('3'); expect(r.headings[0].line).toBe(3)
})
test('닫히지 않은 머리말과 빈 입력', () => {
  expect(dom('---\nname: x\n# A').querySelector('.frontmatter')).toBe(null)
  expect(() => renderMarkdown('---')).not.toThrow(); expect(renderMarkdown('')).toEqual({ html: '', headings: [] })
})
test('제목 목록과 id', () => {
  const src = '# A\n## B b\n# A\n```\n# not\n```\n#\n## 한글 제목!\n### **굵게** `코드`'
  expect(renderMarkdown(src).headings).toEqual([
    { level: 1, text: 'A', id: 'a', line: 0 }, { level: 2, text: 'B b', id: 'b-b', line: 1 },
    { level: 1, text: 'A', id: 'a-1', line: 2 }, { level: 1, text: '', id: 'section', line: 6 },
    { level: 2, text: '한글 제목!', id: '한글-제목', line: 7 }, { level: 3, text: '굵게 코드', id: '굵게-코드', line: 8 },
  ])
  expect(dom(src).querySelector('h2#b-b')).not.toBe(null)
})
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run tests/renderer/markdown.test.js` / Expected: FAIL
- [ ] **Step 3: 구현** — `markdown-it`(`html: true`, `linkify: true`) + `markdown-it-task-lists` + `highlight.js/lib/common`. 체크리스트 플러그인이 markdown-it 15와 맞지 않으면 같은 결과를 내는 작은 규칙을 직접 쓴다. 줄 번호는 `map` 이 있는 블록 여는 토큰에 `data-line` 속성으로 붙인다. 마지막에 `DOMPurify.sanitize` 를 거친다: `FORBID_TAGS: ['style','form','button','textarea','select']`, `FORBID_ATTR: ['style']`, 그리고 훅으로 `input` 은 `type=checkbox` 만 남기고 `disabled` 를 강제한다.
- [ ] **Step 4: 통과 확인** — 같은 명령 / Expected: PASS
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "feat: sanitized markdown rendering with line map and headings"`

---

### Task 6: links (링크와 이미지 주소 분류)

**Files:**
- Create: `src/renderer/links.js`
- Test: `tests/renderer/links.test.js`

**Interfaces:**
- Produces:
  - `classifyLink(href: string): {type:'anchor', id: string} | {type:'external', url: string} | {type:'markdown', path: string, fragment: string | null} | {type:'other'}` — `path` 와 `id`, `fragment` 는 URI 디코딩된 값이다.
  - `resolveImageSrc(src: string, docPath: string | null): string | null` — 불러와도 되는 주소(`file:///...`, `https:`, `http:`, `data:`)를 돌려주고, 막아야 하면 `null`.

- [ ] **Step 1: 실패하는 테스트 작성**

```js
test('classifyLink', () => {       // Review Focus 3
  expect(classifyLink('#제목')).toEqual({ type: 'anchor', id: '제목' })
  expect(classifyLink('#%EC%A0%9C%EB%AA%A9')).toEqual({ type: 'anchor', id: '제목' })
  expect(classifyLink('https://a.com/x')).toEqual({ type: 'external', url: 'https://a.com/x' })
  expect(classifyLink('http://a.com')).toEqual({ type: 'external', url: 'http://a.com' })
  expect(classifyLink('other.md')).toEqual({ type: 'markdown', path: 'other.md', fragment: null })
  expect(classifyLink('./하위/문서.md#둘째')).toEqual({ type: 'markdown', path: './하위/문서.md', fragment: '둘째' })
  expect(classifyLink('다른%20문서.md#%EB%91%98%EC%A7%B8')).toEqual({ type: 'markdown', path: '다른 문서.md', fragment: '둘째' })
  expect(classifyLink('a.MARKDOWN?x=1')).toEqual({ type: 'markdown', path: 'a.MARKDOWN', fragment: null })
  expect(classifyLink('C:\\docs\\a.md')).toEqual({ type: 'markdown', path: 'C:\\docs\\a.md', fragment: null })
  for (const h of ['mailto:a@b.c', 'javascript:alert(1)', 'file:///C:/a.md', 'notes.txt', '%E0%A4%A.md', ''])
    expect(classifyLink(h)).toEqual({ type: 'other' })
})
test('resolveImageSrc', () => {    // Review Focus 1
  expect(resolveImageSrc('img/a.png', 'C:\\내 문서\\a.md')).toBe('file:///C:/%EB%82%B4%20%EB%AC%B8%EC%84%9C/img/a.png')
  expect(resolveImageSrc('C:\\pics\\a.png', 'C:\\d\\a.md')).toBe('file:///C:/pics/a.png')
  expect(resolveImageSrc('file:///C:/a.png', 'C:\\d\\a.md')).toBe('file:///C:/a.png')
  for (const s of ['https://x/y.png', 'http://x/y.png', 'data:image/png;base64,AAAA']) expect(resolveImageSrc(s, 'C:\\d\\a.md')).toBe(s)
  for (const s of ['\\\\srv\\share\\a.png', '//srv/a.png', 'file://srv/share/a.png', 'javascript:alert(1)'])
    expect(resolveImageSrc(s, 'C:\\d\\a.md')).toBe(null)
  expect(resolveImageSrc('a.png', '\\\\srv\\docs\\a.md')).toBe(null)
  expect(resolveImageSrc('a.png', null)).toBe(null)
})
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run tests/renderer/links.test.js` / Expected: FAIL
- [ ] **Step 3: 구현** — 주소 방식은 `/^[a-zA-Z][a-zA-Z0-9+.-]+:/`(두 글자 이상)로 판별해 `C:\` 같은 드라이브 문자를 방식으로 오인하지 않게 한다. Node 모듈을 쓰지 않고 문자열 연산으로 만든다.
- [ ] **Step 4: 통과 확인** — 같은 명령 / Expected: PASS
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "feat: link classification and image source resolution"`

---

### Task 7: tabs (탭 상태 규칙)

**Files:**
- Create: `src/renderer/tabs.js`
- Test: `tests/renderer/tabs.test.js`

**Interfaces:**
- Produces:
  - `createTabStore(onChange?: () => void)` 가 돌려주는 객체:
    - `tabs: Tab[]`, `activeId: number | null`, `active: Tab | null`(getter)
    - `open(doc: Doc): Tab` — 같은 경로(대소문자·`/` `\` 무시)가 이미 있으면 새로 만들지 않고 그 탭을 활성화해 돌려준다. 새 탭은 `mode: 'view'`, 맨 오른쪽, 활성.
    - `newUntitled(): Tab` — `path: null`, `mode: 'edit'`, `text: ''`, `savedText: ''`, `info: {encoding:'utf8', bom:false, eol:'\r\n', mixedEol:false}`
    - `close(id): void` — 닫은 것이 활성 탭이면 오른쪽 옆, 없으면 왼쪽 옆을 활성화. 탭이 없어지면 `activeId = null`.
    - `activate(id)`, `next()`, `prev()`(끝에서 순환), `findByPath(path): Tab | undefined`
    - `setText(id, text)`, `markSaved(id, {path, info})`(`savedText = text`, `disk = 'ok'`, `pending = null`)
    - `canSaveTo(id, path): boolean` — 다른 탭이 그 경로를 쓰고 있으면 `false`
    - `applyDiskEvent(e: {path, type:'changed', text, info} | {path, type:'deleted'}): 'reloaded' | 'conflict' | 'deleted' | 'none'`
    - `resolveConflict(id, choice: 'reload' | 'keep'): void`
  - `isDirty(tab: Tab): boolean` — `tab.text !== tab.savedText`
  - `tabTitles(tabs: Tab[]): string[]` — 파일명. 같은 파일명이 둘 이상이면 `'README.md — docs'` 처럼 폴더 이름을 붙인다. 경로가 없으면 `'제목 없음'`.
  - `saveNotices(info: CodecInfo): ('encoding' | 'eol')[]`

- [ ] **Step 1: 실패하는 테스트 작성**

```js
const info = { encoding: 'utf8', bom: false, eol: '\n', mixedEol: false }
const doc = (path, text = 'x') => ({ path, text, info })

test('열기', () => {
  const s = createTabStore(); const t = s.open(doc('C:\\a\\x.md'))
  expect(s.tabs.length).toBe(1); expect(s.activeId).toBe(t.id)
  expect(t).toMatchObject({ mode: 'view', topLine: 0, disk: 'ok' }); expect(isDirty(t)).toBe(false)
})
test('이미 열린 파일은 그 탭으로', () => {
  const s = createTabStore(); const a = s.open(doc('C:\\a\\x.md')); s.open(doc('C:\\a\\y.md'))
  expect(s.open(doc('c:/A/X.md', 'other')).id).toBe(a.id); expect(s.tabs.length).toBe(2); expect(s.activeId).toBe(a.id); expect(a.text).toBe('x')
})
test('새 파일', () => {
  const t = createTabStore().newUntitled()
  expect(t).toMatchObject({ path: null, mode: 'edit', text: '' }); expect(t.info.eol).toBe('\r\n'); expect(isDirty(t)).toBe(false)
})
test('닫기와 옆 탭 선택', () => {
  const s = createTabStore(); const [a, b, c] = ['a', 'b', 'c'].map((n) => s.open(doc(`C:\\${n}.md`)))
  s.activate(b.id); s.close(b.id); expect(s.activeId).toBe(c.id)
  s.close(c.id); expect(s.activeId).toBe(a.id)
  s.close(a.id); expect(s.activeId).toBe(null); expect(s.tabs).toEqual([])
})
test('활성이 아닌 탭을 닫아도 활성은 그대로', () => {
  const s = createTabStore(); const a = s.open(doc('C:\\a.md')); const b = s.open(doc('C:\\b.md')); s.close(a.id); expect(s.activeId).toBe(b.id)
})
test('다음/이전은 순환', () => {
  const s = createTabStore(); const a = s.open(doc('C:\\a.md')); const b = s.open(doc('C:\\b.md'))
  s.next(); expect(s.activeId).toBe(a.id); s.prev(); expect(s.activeId).toBe(b.id)
})
test('변경 여부', () => {
  const s = createTabStore(); const t = s.open(doc('C:\\a.md', 'x'))
  s.setText(t.id, 'y'); expect(isDirty(t)).toBe(true); s.setText(t.id, 'x'); expect(isDirty(t)).toBe(false)
  s.setText(t.id, 'z'); s.markSaved(t.id, { path: 'C:\\b.md', info }); expect(isDirty(t)).toBe(false); expect(t.path).toBe('C:\\b.md')
})
test('이미 열린 경로로는 저장 불가', () => {      // Review Focus 5
  const s = createTabStore(); const a = s.open(doc('C:\\a.md')); const b = s.newUntitled()
  expect(s.canSaveTo(b.id, 'c:/A.md')).toBe(false); expect(s.canSaveTo(a.id, 'C:\\a.md')).toBe(true); expect(s.canSaveTo(b.id, 'C:\\new.md')).toBe(true)
})
test('탭 제목', () => {
  const tabs = ['C:\\a\\README.md', 'C:\\b\\README.md', 'C:\\a\\x.md', null].map((path) => ({ path }))
  expect(tabTitles(tabs)).toEqual(['README.md — a', 'README.md — b', 'x.md', '제목 없음'])
})
test('외부 변경: 내 변경이 없으면 다시 불러온다', () => {
  const s = createTabStore(); const t = s.open(doc('C:\\a.md', 'x')); t.editorState = {}
  expect(s.applyDiskEvent({ path: 'c:\\A.md', type: 'changed', text: 'y', info })).toBe('reloaded')
  expect(t).toMatchObject({ text: 'y', savedText: 'y', editorState: null, disk: 'ok' })
  expect(s.applyDiskEvent({ path: 'C:\\a.md', type: 'changed', text: 'y', info })).toBe('none')
  expect(s.applyDiskEvent({ path: 'C:\\zzz.md', type: 'changed', text: 'y', info })).toBe('none')
})
test('외부 변경: 내 변경이 있으면 충돌', () => {
  const s = createTabStore(); const t = s.open(doc('C:\\a.md', 'x')); s.setText(t.id, 'mine')
  expect(s.applyDiskEvent({ path: 'C:\\a.md', type: 'changed', text: 'theirs', info })).toBe('conflict')
  expect(t).toMatchObject({ text: 'mine', disk: 'conflict', pending: { text: 'theirs' } })
  s.resolveConflict(t.id, 'keep'); expect(t).toMatchObject({ text: 'mine', disk: 'kept', pending: null })
  s.applyDiskEvent({ path: 'C:\\a.md', type: 'changed', text: 'theirs2', info }); s.resolveConflict(t.id, 'reload')
  expect(t).toMatchObject({ text: 'theirs2', savedText: 'theirs2', disk: 'ok', pending: null, editorState: null })
})
test('외부 삭제', () => {
  const s = createTabStore(); const t = s.open(doc('C:\\a.md', 'x'))
  expect(s.applyDiskEvent({ path: 'C:\\a.md', type: 'deleted' })).toBe('deleted'); expect(t.disk).toBe('deleted'); expect(isDirty(t)).toBe(true)
})
test('저장 전 알림', () => {
  expect(saveNotices(info)).toEqual([]); expect(saveNotices({ ...info, encoding: 'euc-kr' })).toEqual(['encoding'])
  expect(saveNotices({ ...info, mixedEol: true })).toEqual(['eol']); expect(saveNotices({ ...info, encoding: 'utf-16le', mixedEol: true })).toEqual(['encoding', 'eol'])
})
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run tests/renderer/tabs.test.js` / Expected: FAIL
- [ ] **Step 3: 구현** — 상태가 바뀌는 메서드마다 끝에 `onChange?.()` 를 부른다. 삭제 이벤트는 `savedText = null` 로 두어 변경 있음으로 만든다.
- [ ] **Step 4: 통과 확인** — 같은 명령 / Expected: PASS
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "feat: tab store with disk-change rules"`

---

### Task 8: commands, sync, toc 계산 (순수 함수)

**Files:**
- Create: `src/renderer/commands.js`, `src/renderer/sync.js`, `src/renderer/toc.js`
- Test: `tests/renderer/commands.test.js`, `tests/renderer/sync.test.js`, `tests/renderer/toc.test.js`

**Interfaces:**
- Produces (`commands.js`):
  - `MENUS: {label: string, items: ({id: string, label: string, accel?: string, radio?: boolean, check?: boolean, submenu?: 'recent'} | {separator: true})[]}[]`
  - `matchAccelerator(e: {key: string, ctrlKey?: boolean, shiftKey?: boolean, altKey?: boolean}): string | null` — 프로그램이 가로채는 단축키의 명령 id. 편집기가 스스로 처리하는 `Ctrl+Z/Y/X/C/V` 는 `null`.
  - `isEnabled(id: string, ctx: Ctx): boolean`, `isChecked(id: string, ctx: Ctx): boolean`
  - `Ctx = {hasTab: boolean, mode: 'view'|'edit'|null, dirty: boolean, untitled: boolean, canUndo: boolean, canRedo: boolean, tocVisible: boolean}`
- Produces (`sync.js`): `lineToOffset(anchors: {line: number, top: number}[], line: number): number`, `offsetToLine(anchors, offset: number): number` — 이웃한 두 기준점 사이를 직선 보간한다. 범위 밖은 양 끝 값으로 자른다. 기준점이 없으면 `0`.
- Produces (`toc.js`): `activeHeading(headings: Heading[], topLine: number): string | null` — `line <= topLine` 인 마지막 제목의 id. 첫 제목보다 위면 첫 제목의 id. 제목이 없으면 `null`.

메뉴 정의 (명세 5.2의 표 그대로. 이 순서와 글자를 쓴다):

| 메뉴 | id | 글자 | 단축키 |
|---|---|---|---|
| 파일 | `file.new` | 새 파일 | `Ctrl+N` |
| | `file.open` | 열기... | `Ctrl+O` |
| | `file.recent` | 최근 파일 (`submenu: 'recent'`) | |
| | (구분선) | | |
| | `file.save` | 저장 | `Ctrl+S` |
| | `file.saveAs` | 다른 이름으로 저장... | `Ctrl+Shift+S` |
| | (구분선) | | |
| | `file.closeTab` | 탭 닫기 | `Ctrl+W` |
| | `file.quit` | 끝내기 | `Alt+F4` |
| 편집 | `edit.undo` / `edit.redo` | 실행 취소 / 다시 실행 | `Ctrl+Z` / `Ctrl+Y` |
| | (구분선) | | |
| | `edit.cut` / `edit.copy` / `edit.paste` | 잘라내기 / 복사 / 붙여넣기 | `Ctrl+X` / `Ctrl+C` / `Ctrl+V` |
| | (구분선) | | |
| | `edit.find` | 찾기 | `Ctrl+F` |
| | `edit.replace` | 바꾸기 | `Ctrl+H` |
| 보기 | `view.modeView` / `view.modeEdit` | 뷰어 모드 / 편집 모드 (`radio`) | `Ctrl+E` (둘 다에 표시) |
| | (구분선) | | |
| | `view.toggleToc` | 목차 (`check`) | `Ctrl+Shift+O` |
| | (구분선) | | |
| | `view.nextTab` / `view.prevTab` | 다음 탭 / 이전 탭 | `Ctrl+Tab` / `Ctrl+Shift+Tab` |
| | (구분선) | | |
| | `view.zoomIn` / `view.zoomOut` / `view.zoomReset` | 확대 / 축소 / 원래 크기 | `Ctrl+=` / `Ctrl+-` / `Ctrl+0` |
| 도움말 | `help.shortcuts` | 단축키 목록 | |
| | `help.about` | 프로그램 정보 | |

`Ctrl+E` 는 메뉴에 없는 명령 `view.toggleMode` 로 연결한다.

- [ ] **Step 1: 실패하는 테스트 작성**

```js
// commands.test.js
const ids = (m) => m.items.filter((i) => !i.separator).map((i) => i.id)
test('메뉴 구성', () => {
  expect(MENUS.map((m) => m.label)).toEqual(['파일', '편집', '보기', '도움말'])
  expect(ids(MENUS[0])).toEqual(['file.new', 'file.open', 'file.recent', 'file.save', 'file.saveAs', 'file.closeTab', 'file.quit'])
  expect(ids(MENUS[1])).toEqual(['edit.undo', 'edit.redo', 'edit.cut', 'edit.copy', 'edit.paste', 'edit.find', 'edit.replace'])
  expect(ids(MENUS[2])).toEqual(['view.modeView', 'view.modeEdit', 'view.toggleToc', 'view.nextTab', 'view.prevTab', 'view.zoomIn', 'view.zoomOut', 'view.zoomReset'])
  expect(ids(MENUS[3])).toEqual(['help.shortcuts', 'help.about'])
  expect(MENUS[0].items.find((i) => i.id === 'file.saveAs')).toMatchObject({ label: '다른 이름으로 저장...', accel: 'Ctrl+Shift+S' })
})
test('단축키 해석', () => {
  const m = (key, mods = {}) => matchAccelerator({ key, ...mods }); const C = { ctrlKey: true }; const CS = { ctrlKey: true, shiftKey: true }
  expect(m('e', C)).toBe('view.toggleMode'); expect(m('E', C)).toBe('view.toggleMode')
  expect(m('n', C)).toBe('file.new'); expect(m('o', C)).toBe('file.open'); expect(m('s', C)).toBe('file.save'); expect(m('S', CS)).toBe('file.saveAs')
  expect(m('w', C)).toBe('file.closeTab'); expect(m('f', C)).toBe('edit.find'); expect(m('h', C)).toBe('edit.replace'); expect(m('O', CS)).toBe('view.toggleToc')
  expect(m('Tab', C)).toBe('view.nextTab'); expect(m('Tab', CS)).toBe('view.prevTab')
  expect(m('=', C)).toBe('view.zoomIn'); expect(m('+', CS)).toBe('view.zoomIn'); expect(m('-', C)).toBe('view.zoomOut'); expect(m('0', C)).toBe('view.zoomReset')
  for (const k of ['z', 'y', 'x', 'c', 'v']) expect(m(k, C)).toBe(null)
  expect(m('e')).toBe(null); expect(m('e', { ctrlKey: true, altKey: true })).toBe(null)
})
test('사용 가능 여부', () => {
  const none = { hasTab: false, mode: null, dirty: false, untitled: false, canUndo: false, canRedo: false, tocVisible: true }
  const view = { ...none, hasTab: true, mode: 'view' }; const edit = { ...view, mode: 'edit', dirty: true, canUndo: true }
  for (const id of ['file.new', 'file.open', 'file.quit', 'view.zoomIn', 'help.about']) expect(isEnabled(id, none)).toBe(true)
  for (const id of ['file.save', 'file.saveAs', 'file.closeTab', 'edit.copy', 'edit.find', 'view.modeEdit', 'view.toggleToc', 'view.nextTab']) expect(isEnabled(id, none)).toBe(false)
  expect(isEnabled('file.save', view)).toBe(false); expect(isEnabled('file.save', edit)).toBe(true); expect(isEnabled('file.save', { ...view, untitled: true })).toBe(true)
  for (const id of ['edit.replace', 'edit.cut', 'edit.paste', 'edit.undo']) { expect(isEnabled(id, view)).toBe(false); expect(isEnabled(id, edit)).toBe(true) }
  expect(isEnabled('edit.redo', edit)).toBe(false); expect(isEnabled('edit.copy', view)).toBe(true)
})
test('선택 표시', () => {
  const ctx = { hasTab: true, mode: 'edit', dirty: false, untitled: false, canUndo: false, canRedo: false, tocVisible: true }
  expect(isChecked('view.modeEdit', ctx)).toBe(true); expect(isChecked('view.modeView', ctx)).toBe(false); expect(isChecked('view.toggleToc', ctx)).toBe(true)
})

// sync.test.js
const A = [{ line: 0, top: 0 }, { line: 10, top: 200 }, { line: 20, top: 600 }]
test('줄 -> 위치', () => { expect([5, 10, 15, 25, -1].map((l) => lineToOffset(A, l))).toEqual([100, 200, 400, 600, 0]); expect(lineToOffset([], 5)).toBe(0) })
test('위치 -> 줄', () => { expect([100, 400, 9999, -5].map((o) => offsetToLine(A, o))).toEqual([5, 15, 20, 0]); expect(offsetToLine([], 5)).toBe(0) })
test('서로 역함수', () => expect(offsetToLine(A, lineToOffset(A, 7))).toBeCloseTo(7))

// toc.test.js
const H = [{ level: 1, text: 'A', id: 'a', line: 2 }, { level: 2, text: 'B', id: 'b', line: 10 }]
test('현재 제목', () => {
  expect(activeHeading(H, 0)).toBe('a'); expect(activeHeading(H, 2)).toBe('a'); expect(activeHeading(H, 9.5)).toBe('a')
  expect(activeHeading(H, 10)).toBe('b'); expect(activeHeading(H, 999)).toBe('b'); expect(activeHeading([], 5)).toBe(null)
})
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run tests/renderer/commands.test.js tests/renderer/sync.test.js tests/renderer/toc.test.js` / Expected: FAIL
- [ ] **Step 3: 구현** — 세 파일의 순수 함수.
- [ ] **Step 4: 통과 확인** — 같은 명령 / Expected: PASS
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "feat: command table, scroll mapping, active heading"`

---

### Task 9: main과 preload (창, 통로, 보안)

**Files:**
- Modify: `src/main/main.js`, `src/preload/preload.cjs`
- Test: `tests/e2e/main.test.js`

**Interfaces:**
- Consumes: `decodeFile`, `encodeFile`, `savedInfo`(Task 2), `loadSettings`, `saveSettings`, `addRecent`(Task 3), `fileArgsFromArgv`, `createAllowList`, `resolveLinked`(Task 3), `createWatcher`(Task 4)
- Produces (`window.api`, 이후 renderer Task가 모두 이것만 쓴다):

```js
api.ready(): void                                   // 첫 화면 준비 완료. main은 이때 실행 인자의 문서를 보낸다
api.onOpenDoc(cb: (d: Doc | OpenError) => void): void          // 실행 인자, 두 번째 실행에서 온 문서
api.openDialog(): Promise<(Doc | OpenError)[]>      // 여러 개 선택 가능. 취소면 []
api.openPath(path: string): Promise<Doc | OpenError>           // 허용 목록 또는 최근 파일에 있는 경로만
api.openLinked(fromPath: string, relPath: string): Promise<Doc | OpenError>
api.save(path: string, text: string, info: CodecInfo): Promise<{ok: true, info: CodecInfo} | {ok: false, message: string}>
api.saveAsDialog(defaultName: string): Promise<string | null>  // 고른 경로는 허용 목록에 들어간다
api.closeDoc(path: string): void                    // 감시 해제
api.onFileEvent(cb: (e: {path: string, type: 'changed', text: string, info: CodecInfo} | {path: string, type: 'deleted'}) => void): void
api.ask(o: {message: string, detail?: string, buttons: string[], cancelId: number}): Promise<number>   // 누른 버튼의 순번
api.getSettings(): Promise<Settings>
api.patchSettings(patch: Partial<Settings>): void
api.openExternal(url: string): void                 // http, https 만
api.setZoom(factor: number): void                   // 0.5~3 으로 자르고 저장
api.edit(cmd: 'cut' | 'copy' | 'paste'): void
api.onCloseRequested(cb: () => void): void
api.closeWindow(): void                             // 확인이 끝난 닫기
api.appInfo(): Promise<{name: string, version: string}>
```

main이 지켜야 할 동작:

- **단일 실행**: `app.requestSingleInstanceLock()`. `second-instance` 에서 `fileArgsFromArgv(argv, workingDirectory)` 의 파일들을 읽어 `onOpenDoc` 으로 보내고, 창을 복원해 앞으로 가져온다.
- **읽기**: 읽기 → `decodeFile` → 허용 목록에 추가 → 감시 시작 → 최근 파일에 추가·저장. 없으면 `not-found`, 그 밖의 실패는 `read-failed`.
- **허용**: `openPath` 는 허용 목록이나 설정의 최근 파일에 없으면 `not-allowed`. `openLinked` 는 `fromPath` 가 허용 목록에 없거나 `resolveLinked` 가 `null` 이면 `not-allowed`. `save` 는 허용 목록에 없는 경로면 `{ok: false}`.
- **저장**: `encodeFile` → 쓰기 → `watcher.update`(새 경로면 `watch`) → 최근 파일 추가 → `{ok: true, info: savedInfo(info)}`.
- **닫기 절차**: 창의 `close` 에서 확인 전이면 `preventDefault` 하고 `onCloseRequested` 를 보낸다. `closeWindow` 가 오면 확인됨으로 표시하고 닫는다. 닫을 때 창 크기·위치·최대화 여부를 설정에 저장한다. 저장된 위치가 현재 화면 밖이면 기본 크기로 가운데에 띄운다.
- **보안**: `setWindowOpenHandler(() => ({action: 'deny'}))`, `will-navigate` 차단(파일을 창에 끌어다 놓아도 아무 일도 없어야 함), 권한 요청 전부 거부, `file:` 주소에 호스트가 있으면(네트워크 공유) `webRequest.onBeforeRequest` 에서 취소.
- 설정 파일은 `path.join(app.getPath('userData'), 'settings.json')`.

- [ ] **Step 1: 실패하는 e2e 테스트 작성**

각 테스트는 `launch({files: {'a.md': '# 안녕\r\n', 'b.md': '# 비\n'}, open: ['a.md']})` 로 시작한다. `P = s.path('a.md')`.

```js
test('인자로 받은 파일은 허용되고 읽힌다', async () => {
  const d = await page.evaluate((p) => window.api.openPath(p), P)
  expect(d).toMatchObject({ path: P, text: '# 안녕\n', info: { encoding: 'utf8', eol: '\r\n' } })
})
test('허용되지 않은 경로는 거부', async () => {
  expect(await page.evaluate(() => window.api.openPath('C:\\Windows\\win.ini'))).toMatchObject({ error: 'not-allowed' })
  expect(await page.evaluate(() => window.api.save('C:\\Windows\\x.md', 'x', { encoding: 'utf8', bom: false, eol: '\n', mixedEol: false }))).toMatchObject({ ok: false })
})
test('저장은 줄바꿈을 되돌리고 자기 저장은 알리지 않는다', async () => {
  await page.evaluate(() => window.api.onFileEvent((e) => { window.__evt = e }))
  const r = await page.evaluate(async (p) => { const d = await window.api.openPath(p); return window.api.save(p, '# 변경\n', d.info) }, P)
  expect(r.ok).toBe(true); expect(fs.readFileSync(P, 'utf8')).toBe('# 변경\r\n')
  await page.waitForTimeout(500); expect(await page.evaluate(() => window.__evt)).toBeUndefined()
})
test('외부 변경과 삭제를 알린다', async () => {
  await page.evaluate(() => window.api.onFileEvent((e) => { window.__evt = e }))
  fs.writeFileSync(P, '# 밖에서\n')
  await page.waitForFunction(() => window.__evt?.type === 'changed' && window.__evt.text === '# 밖에서\n')
  fs.unlinkSync(P); await page.waitForFunction(() => window.__evt?.type === 'deleted')
})
test('연결된 문서 열기', async () => {
  const open = (rel) => page.evaluate(([p, r]) => window.api.openLinked(p, r), [P, rel])
  expect(await open('b.md')).toMatchObject({ text: '# 비\n' }); expect(await open('none.md')).toMatchObject({ error: 'not-found' })
  expect(await open('x.txt')).toMatchObject({ error: 'not-allowed' })
})
test('이동과 새 창은 막힌다', async () => {
  const url = page.url()
  await page.evaluate(() => { window.open('https://example.com'); location.href = 'https://example.com' })
  await page.waitForTimeout(500); expect(page.url()).toBe(url); expect(app.windows().length).toBe(1)
})
test('외부 링크는 http(s)만 넘긴다', async () => {
  await app.evaluate(({ shell }) => { globalThis.__ext = []; shell.openExternal = async (u) => { globalThis.__ext.push(u) } })
  await page.evaluate(() => { window.api.openExternal('https://a.com/'); window.api.openExternal('file:///C:/x'); window.api.openExternal('javascript:1') })
  await expect.poll(() => app.evaluate(() => globalThis.__ext)).toEqual(['https://a.com/'])
})
test('두 번째 실행은 첫 창으로 파일을 넘긴다', async () => {
  await page.evaluate(() => window.api.onOpenDoc((d) => { window.__opened = d }))
  spawnSync(electronPath, ['.', s.path('b.md')], { cwd: projectRoot, env: { ...process.env, MDFILE_USER_DATA: s.userData } })
  await page.waitForFunction(() => window.__opened?.path?.endsWith('b.md'))
})
test('창 닫기는 renderer를 거쳐 끝난다', async () => {
  const closed = app.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); await closed
})
// 변경이 있을 때 닫기가 막히는지는 Task 12의 테스트가 확인한다.
test('설정과 창 크기를 기억한다', async () => {
  await page.evaluate(() => window.api.patchSettings({ tocVisible: false }))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 700))
  const closed = app.waitForEvent('close'); await page.evaluate(() => window.api.closeWindow()); await closed
  const s2 = await launch({ userData: s.userData })
  expect(await s2.page.evaluate(() => window.api.getSettings())).toMatchObject({ tocVisible: false, window: { width: 900, height: 700 } })
})
```

- [ ] **Step 2: 실패 확인** — Run: `npm run test:e2e -- tests/e2e/main.test.js` / Expected: FAIL (`window.api.openPath` 없음)
- [ ] **Step 3: 구현** — 위 Interfaces와 동작 목록대로. `app.js` 에는 임시로 `api.onCloseRequested(() => api.closeWindow())` 를 걸어 둔다 (창의 닫기 버튼이 동작하게). 이 임시 처리는 Task 12에서 실제 확인 절차로 바뀐다.
- [ ] **Step 4: 통과 확인** — 같은 명령 / Expected: PASS
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "feat: main process, preload bridge, security policy"`

---

### Task 10: 뷰어와 탭

**Files:**
- Modify: `src/renderer/index.html`, `src/renderer/styles.css`, `src/renderer/app.js`
- Create: `src/renderer/preview.js`, `src/renderer/tabstrip.js`, `src/renderer/files.js`
- Test: `tests/e2e/viewer.test.js`

**Interfaces:**
- Consumes: `window.api`(Task 9), `renderMarkdown`(Task 5), `classifyLink`, `resolveImageSrc`(Task 6), `createTabStore`, `tabTitles`, `isDirty`(Task 7), `matchAccelerator`(Task 8), `lineToOffset`, `offsetToLine`(Task 8)
- Produces:
  - 화면 구조 (이후 Task와 e2e가 이 id를 쓴다):

```html
<header id="topbar"><nav id="menubar"></nav><div id="mode-switch"></div></header>
<div id="tabstrip" role="tablist"></div>
<main id="workspace" data-mode="view">           <!-- data-mode: view | edit | empty -->
  <aside id="toc" aria-label="목차"></aside>
  <section id="editor-pane"></section>
  <section id="preview-pane"><article id="preview" class="markdown-body"></article></section>
  <div id="empty-state"><p>Markdown 파일을 열어 주세요.</p><button id="empty-open">파일 열기</button></div>
</main>
<div id="findbar" hidden></div>
<div id="statusbar" role="status"></div>
```

  - `preview.js`: `createPreview(paneEl, articleEl, {onLink(link, href)}): {render(text: string, docPath: string | null): Heading[], getTopLine(): number, scrollToLine(line: number): void, scrollToId(id: string): void}` — 스크롤은 `#preview-pane` 이 맡는다. 기준점은 `[data-line]` 요소들의 위치에서 만든다.
  - `tabstrip.js`: `createTabStrip(el, {store, onActivate(id), onClose(id)}): {render(): void}` — 각 탭은 `role="tab"`, `aria-selected`, `title`=전체 경로, 닫기 버튼 `.tab-close`(`aria-label="닫기"`). 변경이 있으면 제목 뒤에 ` ●`. 좌우 방향키로 이동한다.
  - `files.js`: `createFiles({store, ask, status}): {openDocs(docs: (Doc | OpenError)[]): void, openDialog(): Promise<void>, openLinked(fromTab: Tab, link): Promise<void>, closeTab(id: number): Promise<void>}` — Task 12, 13에서 메서드가 늘어난다.
  - `app.js`: `runCommand(id: string): void`, `showStatus(text: string): void`. 이 Task에서 연결하는 명령: `file.open`, `file.closeTab`, `view.nextTab`, `view.prevTab`.
- 안내 글자: 없는 파일 `파일을 찾을 수 없습니다: <경로>`, 열 수 없는 링크 `열 수 없는 링크입니다: <href>`, 읽기 실패 `파일을 읽지 못했습니다: <경로>`.
- 창 제목: `<탭 제목> - mdfile`, 탭이 없으면 `mdfile`.

- [ ] **Step 1: 실패하는 e2e 테스트 작성**

```js
const basic = '# 처음\n\n<script>window.__pwned=1</script>\n\n<img src="x" onerror="window.__pwned=1">\n\n' +
  '[다른 문서](다른%20문서.md#둘째) [없는](none.md) [밖](https://example.com/) [기타](mailto:a@b.c)\n\n![그림](img.png)\n\n' +
  Array.from({ length: 80 }, (_, i) => `## 제목 ${i}\n\n문단 ${i}\n`).join('\n')
const files = { 'basic.md': basic, '다른 문서.md': '# 다른\n\n' + '줄\n\n'.repeat(60) + '## 둘째\n\n끝\n', 'img.png': PNG_1X1, 'empty.md': '' }

test('열면 서식이 적용되어 보이고 스크립트는 실행되지 않는다', ...)
//   await expect.poll(() => page.locator('#preview h1').textContent()).toBe('처음'); expect(await page.evaluate(() => window.__pwned)).toBeUndefined()
//   expect(await page.locator('#workspace').getAttribute('data-mode')).toBe('view'); expect(await page.title()).toBe('basic.md - mdfile')
test('파일 없이 실행하면 안내 화면이 보인다', ...)
//   open: [] -> data-mode=empty, #empty-state 보임, 탭 0개. patchDialogs open: [[basic 경로]] -> #empty-open 클릭 -> 탭 1개
test('인자 두 개는 탭 두 개', ...)             // open: ['basic.md', 'empty.md'] -> #tabstrip [role=tab] 2개, 마지막이 aria-selected=true, 각 탭의 title 속성이 전체 경로
test('탭을 누르면 문서가 바뀌고 보던 위치가 돌아온다', ...)
//   basic 탭에서 #preview-pane.scrollTop = 1500 -> empty 탭 클릭 -> basic 탭 클릭 -> scrollTop 이 1500±40
test('Ctrl+Tab, Ctrl+W, 마지막 탭 닫기', ...)   // Ctrl+W 두 번 -> data-mode=empty, #empty-state 보임, 제목 'mdfile'
test('한글과 공백이 든 파일명', ...)            // Review Focus 1: open: ['다른 문서.md'] -> 탭 글자 '다른 문서.md', h1 '다른'
test('빈 파일', ...)                            // Review Focus 4: open: ['empty.md'] -> #preview 자식 0개, 오류 대화상자 없음
test('.md 링크는 새 탭으로 열고 위치로 간다', ...)  // Review Focus 3
//   '다른 문서' 클릭 -> 탭 2개, 활성 탭 '다른 문서.md', h2#둘째 가 화면 안에 보임. basic 탭으로 가서 다시 클릭 -> 탭은 여전히 2개
test('없는 파일 링크는 알린다', ...)            // #statusbar 글자에 '파일을 찾을 수 없습니다'
test('웹 링크는 브라우저로 넘기고 창은 그대로', ...)  // shell.openExternal 을 바꿔 끼워 ['https://example.com/'] 확인
test('기타 링크는 상태 표시만', ...)            // #statusbar 글자에 '열 수 없는 링크입니다'
test('상대 경로 이미지가 보인다', ...)          // img.naturalWidth > 0
test('탭 줄 키보드 조작', ...)                  // 탭에 초점 -> ArrowRight -> 다음 탭이 aria-selected=true
test('어두운 화면 설정을 따른다', ...)
//   page.emulateMedia({ colorScheme: 'dark' }) -> body 배경색의 밝기가 0.5 미만, light 에서는 0.5 초과
test('파일 > 열기로 여러 파일', ...)            // patchDialogs open: [[두 경로]] -> Ctrl+O -> 탭 2개
```

- [ ] **Step 2: 실패 확인** — Run: `npm run test:e2e -- tests/e2e/viewer.test.js` / Expected: FAIL
- [ ] **Step 3: 구현**
  - `styles.css`: `github-markdown-css` 와 highlight.js의 `github` / `github-dark` 테마를 `prefers-color-scheme` 로 나눠 쓴다. 색은 CSS 변수로 두고 밝은/어두운 값을 준다. `#workspace` 는 `data-mode` 로 배치를 바꾼다 (view: 목차+미리보기, edit: 목차+편집기+미리보기 반반, empty: 안내만). 본문 폭은 읽기 편하게 최대 약 900px.
  - `preview.js`: 그린 뒤 `img` 마다 `resolveImageSrc` 를 적용하고(`null` 이면 `src` 제거), `a` 클릭을 가로채 `classifyLink` 결과를 `onLink` 로 넘긴다.
  - `app.js`: 전역 `keydown`(capture)에서 `matchAccelerator` → `runCommand`. 탭을 바꿀 때 떠나는 탭의 `topLine` 을 저장하고, 들어오는 탭을 그린 뒤 그 `topLine` 으로 스크롤한다. `.md` 링크로 연 탭은 `fragment` 가 있으면 그 id로 스크롤한다.
  - `files.js`: `closeTab` 은 이 Task에서는 묻지 않고 닫으며 `api.closeDoc(path)` 를 부른다 (묻는 절차는 Task 12).
- [ ] **Step 4: 통과 확인** — Run: `npm test; npm run test:e2e` / Expected: PASS
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "feat: viewer with tabs, links, images"`

---

### Task 11: 편집 모드

**Files:**
- Create: `src/renderer/editor.js`
- Modify: `src/renderer/app.js`, `src/renderer/styles.css`
- Test: `tests/e2e/editor.test.js`

**Interfaces:**
- Consumes: `createPreview` 결과의 `render`, `getTopLine`, `scrollToLine`(Task 10), 탭 저장소(Task 7)
- Produces (`editor.js`): `createEditor(parent: HTMLElement, {onChange(text: string): void, onScroll(): void}): {newState(text: string): any, setState(state: any): void, getState(): any, getText(): string, getTopLine(): number, scrollToLine(line: number): void, focus(): void, undo(): void, redo(): void, canUndo(): boolean, canRedo(): boolean, openSearch(): void, openReplace(): void}`
  - `getTopLine` 은 화면 맨 위에 보이는 줄(0부터, 소수 가능)이다.
- Produces (`app.js`): 명령 `view.toggleMode`, `view.modeView`, `view.modeEdit`. `getContext(): Ctx`(Task 8의 `Ctx`).

- [ ] **Step 1: 실패하는 e2e 테스트 작성**

```js
// long.md = Array.from({length: 120}, (_, i) => `## 제목 ${i}\n\n문단 ${i}\n`).join('\n')   (제목 N 은 4N 번째 줄)
test('Ctrl+E 로 편집 모드가 되고 다시 누르면 돌아온다', ...)   // data-mode edit -> .cm-content 보임 -> view
test('입력하면 미리보기와 탭 표시가 바뀐다', ...)
//   편집 모드에서 문서 끝에 '\n\n# 새 제목' 입력 -> #preview h1 에 '새 제목' (500ms 안), 활성 탭 글자가 ' ●' 로 끝남, 창 제목에도 ●
test('되돌려서 원래와 같아지면 표시가 사라진다', ...)          // 한 글자 입력 -> Ctrl+Z -> ● 없음
test('뷰어로 돌아가도 저장 전 내용이 보인다', ...)             // 입력 -> Ctrl+E -> #preview 에 입력한 내용
test('실행 취소 기록은 탭마다 따로', ...)
//   A에 'AAA' 입력 -> B탭으로 가서 Ctrl+E, 'BBB' 입력 -> A탭 -> Ctrl+Z -> A에서 'AAA' 만 사라지고, B탭에는 'BBB' 가 그대로
test('모드와 위치는 탭마다 따로', ...)                         // A는 편집, B는 뷰어인 채로 오가도 각자의 data-mode 유지
test('모드를 바꿔도 보던 위치가 유지된다', ...)
//   뷰어에서 '제목 60' 을 맨 위로 스크롤 -> Ctrl+E -> 편집기의 맨 위 줄이 240±6, 미리보기에서도 '제목 60' 이 보임 -> Ctrl+E -> 뷰어에서도 보임
test('스크롤이 함께 움직인다', ...)
//   편집기를 300번째 줄로 스크롤 -> 미리보기에 '제목 75' 가 보임. 미리보기를 '제목 20' 으로 스크롤 -> 편집기 맨 위 줄이 80±6
test('편집기에 줄 번호와 Markdown 색칠이 있다', ...)           // .cm-lineNumbers 존재, .cm-content 안에 .tok-heading 존재
```

- [ ] **Step 2: 실패 확인** — Run: `npm run test:e2e -- tests/e2e/editor.test.js` / Expected: FAIL
- [ ] **Step 3: 구현**
  - `editor.js`: `codemirror` 의 `basicSetup` + `markdown()` + `EditorView.lineWrapping`. 색칠은 `syntaxHighlighting(classHighlighter)`(`@lezer/highlight`)로 `tok-*` 클래스를 내고 색은 `styles.css` 에서 밝은/어두운 값으로 준다 (테마 패키지를 더하지 않기 위함). 탭마다 `EditorState` 를 따로 만들어 `setState` 로 갈아 끼운다 (실행 취소 기록이 탭별로 유지됨).
  - `app.js`: 탭의 `editorState` 는 처음 편집 모드에 들어갈 때 `tab.text` 로 만든다. `onChange` 는 `store.setText` 후 150ms 뒤에 미리보기를 다시 그린다. 스크롤 맞춤은 `sync.js` 의 두 함수로 하고, 한쪽이 다른 쪽을 움직인 직후의 스크롤 이벤트는 무시해 되먹임을 막는다. 모드를 바꿀 때는 바꾸기 전 `topLine` 을 읽어 두고, 배치가 바뀐 다음 프레임에 양쪽을 그 줄로 스크롤한다.
- [ ] **Step 4: 통과 확인** — Run: `npm run test:e2e` / Expected: PASS
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "feat: split-view edit mode with scroll sync"`

---

### Task 12: 저장과 닫기

**Files:**
- Modify: `src/renderer/files.js`, `src/renderer/app.js`
- Test: `tests/e2e/save.test.js`

**Interfaces:**
- Consumes: `api.save`, `api.saveAsDialog`, `api.ask`, `api.onCloseRequested`, `api.closeWindow`(Task 9), `saveNotices`, `canSaveTo`, `markSaved`(Task 7)
- Produces (`files.js` 에 추가): `saveTab(id: number): Promise<boolean>`, `saveTabAs(id: number): Promise<boolean>`(성공하면 `true`), `closeTab(id)`(이제 묻는다), `newFile(): void`, `requestWindowClose(): Promise<void>`
- Produces (`app.js`): 명령 `file.new`, `file.save`, `file.saveAs`, `file.quit`(= 창 닫기 절차).

대화상자 글자 (이대로 쓴다):

| 상황 | message | buttons (cancelId) |
|---|---|---|
| 변경이 있는 탭 닫기 / 창 닫기 | `"<탭 제목>"의 변경 내용을 저장할까요?` | `['저장', '저장 안 함', '취소']` (2) |
| EUC-KR·UTF-16 파일 저장 | `이 파일은 UTF-8로 바꿔 저장됩니다.` | `['저장', '취소']` (1) |
| 줄바꿈이 섞인 파일 저장 | `줄바꿈이 CRLF로 통일됩니다.` 또는 `줄바꿈이 LF로 통일됩니다.` | `['저장', '취소']` (1) |
| 저장 실패 | `저장하지 못했습니다.` (detail: 오류 글자) | `['확인']` (0) |
| 이미 열린 파일로 저장 | `이미 열려 있는 파일입니다. 다른 이름을 골라 주세요.` | `['확인']` (0) |

규칙:

- 경로가 없는 탭의 "저장"은 "다른 이름으로 저장"과 같다. 기본 이름은 `제목 없음.md`.
- 알림에서 "취소"를 고르면 저장하지 않고 변경 표시도 그대로 둔다.
- 창을 닫을 때: 변경이 있는 탭을 차례로 활성화하며 묻는다. "저장"은 그 자리에서 저장하고(실패하면 중단), "저장 안 함"은 다음 탭으로, "취소"는 중단이다. 끝까지 가면 `api.closeWindow()`. 중단되면 탭과 편집 내용은 모두 그대로 남는다.

- [ ] **Step 1: 실패하는 e2e 테스트 작성**

```js
test('저장하면 줄바꿈이 보존되고 표시가 사라진다', ...)
//   'crlf.md' = '# A\r\n본문\r\n' -> 편집 모드, 끝에 'X' 입력 -> Ctrl+S -> 파일 바이트가 '# A\r\n본문\r\nX', 탭에 ● 없음
test('고치지 않으면 저장 메뉴가 꺼져 있고 Ctrl+S 는 아무것도 쓰지 않는다', ...)    // 파일 수정 시각이 그대로
test('새 파일은 편집 모드로 열리고 처음 저장할 때 위치를 묻는다', ...)
//   Ctrl+N -> 탭 '제목 없음', data-mode=edit -> 'hi' 입력 -> patchDialogs save: [dir\new.md] -> Ctrl+S
//   -> new.md 내용 'hi', 탭 글자 'new.md', dialogCalls 의 save 호출 defaultPath 가 '제목 없음.md' 로 끝남
test('저장 위치 선택을 취소하면 그대로', ...)                     // save: [null] -> 탭 '제목 없음 ●' 유지
test('EUC-KR 파일은 알리고 동의하면 UTF-8로 저장', ...)
//   'euckr.md' = Buffer [C7 D1 B1 DB] -> 입력 -> ask: ['저장'] -> Ctrl+S -> 파일이 UTF-8 '한글...' , 호출된 message 가 '이 파일은 UTF-8로 바꿔 저장됩니다.'
//   다시 한 글자 입력 후 Ctrl+S -> 이번에는 묻지 않는다
test('변환 알림에서 취소하면 파일은 그대로', ...)                 // ask: ['취소'] -> 파일 바이트 변화 없음, ● 유지
test('줄바꿈이 섞인 파일은 통일을 알린다', ...)                   // 'a\r\nb\r\nc\nd' -> message '줄바꿈이 CRLF로 통일됩니다.' -> 저장 후 '\r\n' 만 남음
test('읽기 전용 파일 저장 실패는 알리고 내용을 지킨다', ...)      // fs.chmodSync(p, 0o444) -> ask: ['확인'], message '저장하지 못했습니다.' -> ● 유지, 편집기 내용 그대로
test('변경이 있는 탭 닫기: 취소 / 저장 안 함 / 저장', ...)
//   취소 -> 탭 남음. 저장 안 함 -> 탭 닫힘, 파일 그대로. 저장 -> 파일 바뀌고 탭 닫힘. buttons 가 ['저장','저장 안 함','취소']
test('다른 이름으로 저장이 이미 열린 파일을 가리키면 막는다', ...)   // Review Focus 5
//   a.md, b.md 열림 -> b 편집 -> save: [a.md 경로] -> Ctrl+Shift+S -> message '이미 열려 있는 파일입니다...' , a.md 내용 그대로, 탭 2개
test('창 닫기: 변경 탭마다 묻고 취소하면 닫지 않는다', ...)
//   두 탭 모두 편집 -> ask: ['저장 안 함', '취소'] -> 창 닫기 요청 -> 창 1개 유지, 두 탭 모두 ● 유지, 두 파일 그대로
test('창 닫기: 모두 답하면 닫힌다', ...)                          // ask: ['저장', '저장 안 함'] -> 앱 종료, 첫 파일만 바뀜
test('변경이 없으면 묻지 않고 닫힌다', ...)
```

- [ ] **Step 2: 실패 확인** — Run: `npm run test:e2e -- tests/e2e/save.test.js` / Expected: FAIL
- [ ] **Step 3: 구현** — 위 표와 규칙대로. Task 9에서 걸어 둔 임시 닫기 처리를 `api.onCloseRequested(() => files.requestWindowClose())` 로 바꾼다. `saveTab` 순서: `saveNotices` 로 필요한 알림을 차례로 묻기 → `api.save` → 성공하면 `store.markSaved(id, {path, info: 결과.info})`, 실패하면 저장 실패 알림.
- [ ] **Step 4: 통과 확인** — Run: `npm run test:e2e` / Expected: PASS
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "feat: save, save-as, new file, close confirmation"`

---

### Task 13: 외부 변경 처리

**Files:**
- Modify: `src/renderer/files.js`, `src/renderer/app.js`, `src/renderer/tabstrip.js`
- Test: `tests/e2e/external.test.js`

**Interfaces:**
- Consumes: `api.onFileEvent`(Task 9), `applyDiskEvent`, `resolveConflict`(Task 7), `saveTab`(Task 12)
- Produces (`files.js` 에 추가): `handleFileEvent(e): void`, `checkConflict(tab: Tab): Promise<void>`(탭이 활성화될 때도 부른다)
- 대화상자와 안내 글자:

| 상황 | message | buttons (cancelId) |
|---|---|---|
| 내 변경이 있는데 디스크가 바뀜 | `"<탭 제목>"이(가) 다른 프로그램에서 변경되었습니다.` | `['디스크의 내용으로 다시 불러오기', '내 편집 유지']` (1) |
| "내 편집 유지" 뒤 저장 | `디스크의 파일이 바뀌었습니다. 덮어쓸까요?` | `['덮어쓰기', '취소']` (1) |
| 파일 삭제 (상태 표시줄) | `파일이 없어졌습니다: <경로>` | |

- 충돌 상태(`disk === 'conflict'`)인 탭은 탭 줄에서 `data-disk="conflict"` 로 표시한다.

- [ ] **Step 1: 실패하는 e2e 테스트 작성**

```js
test('내 변경이 없으면 조용히 다시 불러오고 위치를 지킨다', ...)
//   long.md 에서 scrollTop=1500 -> 외부에서 첫 줄만 바꿔 쓰기 -> #preview 첫 제목이 바뀜, scrollTop 1500±60, 대화상자 호출 0번
test('편집 모드에서도 다시 불러온다', ...)                        // 편집기 내용이 디스크 내용으로 바뀜, ● 없음
test('내 변경이 있으면 묻는다: 다시 불러오기', ...)               // ask: ['디스크의 내용으로 다시 불러오기'] -> 편집기 = 디스크 내용, ● 없음
test('내 변경이 있으면 묻는다: 내 편집 유지 후 저장은 한 번 더 묻는다', ...)
//   ask: ['내 편집 유지', '덮어쓰기'] -> 외부 변경 -> 편집기는 내 내용 -> Ctrl+S -> 두 번째 message '디스크의 파일이 바뀌었습니다. 덮어쓸까요?' -> 파일 = 내 내용
test('덮어쓰기를 취소하면 파일은 디스크 내용 그대로', ...)
test('보고 있지 않은 탭은 표시만 하고 그 탭으로 갔을 때 묻는다', ...)
//   A 편집 후 B탭으로 -> A 파일 외부 변경 -> 대화상자 0번, A탭에 data-disk=conflict -> A탭 클릭 -> 대화상자 1번
test('보고 있지 않은 탭도 내 변경이 없으면 조용히 갱신', ...)     // B탭에 있는 동안 A 외부 변경 -> A탭으로 가면 새 내용
test('파일이 지워지면 알리고 내용은 남긴다', ...)                 // #statusbar '파일이 없어졌습니다', 탭에 ●, #preview 내용 그대로 -> Ctrl+S 로 다시 만들어짐
test('지우고 다시 쓰는 저장은 변경으로 다룬다', ...)              // Review Focus 2: unlink 후 즉시 write -> '파일이 없어졌습니다' 없음, 새 내용 표시
```

- [ ] **Step 2: 실패 확인** — Run: `npm run test:e2e -- tests/e2e/external.test.js` / Expected: FAIL
- [ ] **Step 3: 구현** — `handleFileEvent` 는 `store.applyDiskEvent` 결과에 따라: `reloaded` 면 (활성 탭일 때) 보던 `topLine` 을 지키며 다시 그리고, `conflict` 면 활성 탭일 때만 곧바로 `checkConflict`, `deleted` 면 상태 표시. `saveTab` 앞머리에 `disk === 'kept'` 확인을 넣는다.
- [ ] **Step 4: 통과 확인** — Run: `npm run test:e2e` / Expected: PASS
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "feat: external change handling"`

---

### Task 14: 상단 바 (메뉴와 모드 스위치)

**Files:**
- Create: `src/renderer/menubar.js`
- Modify: `src/renderer/app.js`, `src/renderer/index.html`, `src/renderer/styles.css`
- Test: `tests/e2e/menubar.test.js`

**Interfaces:**
- Consumes: `MENUS`, `isEnabled`, `isChecked`(Task 8), `runCommand`, `getContext`(Task 10, 11), `api.getSettings`, `api.openPath`, `api.edit`, `api.appInfo`, `api.ask`(Task 9), 편집기의 `undo`, `redo`(Task 11)
- Produces (`menubar.js`): `createMenubar(navEl, switchEl, {menus, getContext(): Ctx, run(id: string): void, getRecent(): Promise<string[]>, openRecent(path: string): void}): {refresh(): void}`
  - 구조: `#menubar` 는 `role="menubar"`, 최상위 항목은 `role="menuitem"` + `aria-haspopup="menu"`, 펼친 목록은 `role="menu"`, 항목은 `role="menuitem"`(라디오는 `menuitemradio`, 체크는 `menuitemcheckbox` + `aria-checked`). 쓸 수 없는 항목은 `aria-disabled="true"`. 단축키 글자는 항목 오른쪽에 `.accel` 로 보인다.
  - 모드 스위치: `<button id="mode-view" aria-pressed>뷰어</button><button id="mode-edit" aria-pressed>편집</button>`. 탭이 없으면 둘 다 `disabled`.
- Produces (`app.js`): 명령 `edit.undo`, `edit.redo`, `edit.cut`, `edit.copy`, `edit.paste`, `help.shortcuts`, `help.about`. `help.shortcuts` 는 `<dialog id="help-dialog">` 에 `MENUS` 의 글자와 단축키를 표로 보여준다. `help.about` 은 `api.ask({message: 'mdfile <버전>', buttons: ['확인'], cancelId: 0})`.

키보드와 초점 규칙:

- `Alt`(단독으로 눌렀다 뗌) 또는 `F10` 으로 첫 메뉴에 초점. 좌우 방향키로 메뉴 사이 이동, 아래 방향키나 `Enter` 로 펼침, 위아래로 항목 이동, `Enter` 로 실행, `Esc` 로 닫기.
- 메뉴를 열 때 직전에 초점이 있던 요소를 기억하고, 닫거나 명령을 실행하기 **전에** 그 요소로 초점을 되돌린다 (그래야 "붙여넣기", "실행 취소"가 편집기에 적용된다). 마우스로 누를 때는 `mousedown` 에서 `preventDefault` 로 초점 이동을 막는다.
- 메뉴 밖을 누르면 닫힌다.

- [ ] **Step 1: 실패하는 e2e 테스트 작성**

```js
test('메뉴 네 개와 항목, 단축키 글자가 보인다', ...)
//   #menubar > [role=menuitem] 글자 ['파일','편집','보기','도움말']. '파일' 클릭 -> [role=menu] 안에 '다른 이름으로 저장...' 과 'Ctrl+Shift+S'
test('쓸 수 없는 항목은 흐리게', ...)        // 변경 없는 문서: '저장' aria-disabled=true. 뷰어 모드: '바꾸기' aria-disabled=true. 눌러도 아무 일 없음
test('보기 메뉴로 모드를 바꾼다', ...)       // 보기 > 편집 모드 -> data-mode=edit, 다시 열면 '편집 모드' aria-checked=true
test('모드 스위치', ...)
//   #mode-edit 클릭 -> data-mode=edit, #mode-edit[aria-pressed=true], #mode-view[aria-pressed=false]. 탭을 바꾸면 그 탭의 모드를 보여줌. 탭이 없으면 disabled
test('키보드만으로 메뉴 조작', ...)
//   편집 모드에서 편집기에 초점 -> Alt -> '파일' 에 초점 -> ArrowRight x2 -> '보기' -> ArrowDown -> Enter('뷰어 모드') -> data-mode=view
//   Alt -> ArrowDown -> Escape -> 메뉴 닫힘, 초점이 원래 요소로 돌아옴
test('편집 메뉴의 실행 취소는 편집기에 적용된다', ...)   // 'abc' 입력 -> 편집 > 실행 취소 클릭 -> 편집기에서 사라짐, 초점은 여전히 편집기
test('편집 메뉴의 복사와 붙여넣기', ...)     // 전체 선택 후 편집 > 복사 -> 끝으로 이동 -> 편집 > 붙여넣기 -> 내용이 두 배
test('최근 파일 목록에서 연다', ...)         // a.md 를 연 뒤 탭 닫기 -> 파일 > 최근 파일 > a.md -> 탭이 다시 생김
test('끝내기는 닫기 절차를 따른다', ...)     // 변경 있는 채 파일 > 끝내기 -> ask: ['취소'] -> 창 유지
test('단축키 목록과 프로그램 정보', ...)     // 도움말 > 단축키 목록 -> dialog#help-dialog[open] 에 'Ctrl+E'. 프로그램 정보 -> ask message 가 'mdfile 0.1.0'
test('메뉴 밖을 누르면 닫힌다', ...)
```

- [ ] **Step 2: 실패 확인** — Run: `npm run test:e2e -- tests/e2e/menubar.test.js` / Expected: FAIL
- [ ] **Step 3: 구현** — 메뉴는 펼칠 때마다 `getContext()` 로 상태를 다시 계산한다. 탭 저장소가 바뀔 때 `refresh()` 로 모드 스위치를 갱신한다. `edit.undo/redo` 는 편집기의 `undo()/redo()`, `edit.cut/copy/paste` 는 `api.edit(...)`.
- [ ] **Step 4: 통과 확인** — Run: `npm run test:e2e` / Expected: PASS
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "feat: top bar with menus and mode switch"`

---

### Task 15: 목차, 찾기, 확대

**Files:**
- Create: `src/renderer/findbar.js`
- Modify: `src/renderer/toc.js`, `src/renderer/app.js`, `src/renderer/styles.css`
- Test: `tests/renderer/findbar.test.js`(jsdom), `tests/e2e/toc-find.test.js`

**Interfaces:**
- Consumes: `activeHeading`(Task 8), `createPreview` 결과(Task 10), 편집기의 `scrollToLine`, `openSearch`, `openReplace`(Task 11), `api.getSettings`, `api.patchSettings`, `api.setZoom`(Task 9)
- Produces (`toc.js` 에 추가): `createToc(el: HTMLElement, {onJump(h: Heading): void}): {update(headings: Heading[]): void, setActive(id: string | null): void}` — 항목은 `<a data-level="2" data-id="...">`, 현재 항목에 `aria-current="true"`. 제목이 없으면 `제목이 없습니다` 를 보인다.
- Produces (`findbar.js`):
  - `findMatches(root: Element, query: string): Range[]` — 대소문자를 무시하고 글자 노드 안에서 찾는다. 빈 검색어는 `[]`.
  - `createFindbar(el: HTMLElement, root: Element): {open(): void, close(): void}` — 입력칸, `이전`·`다음`·`닫기` 버튼, 개수 표시 `.find-count`(`2/5`, 없으면 `0/0`). `Enter` 다음, `Shift+Enter` 이전, `Esc` 닫기.
- Produces (`app.js`): 명령 `view.toggleToc`, `edit.find`, `edit.replace`, `view.zoomIn`, `view.zoomOut`, `view.zoomReset`. 확대는 1.1배씩, 축소는 1.1로 나눔, 원래 크기는 1.

- [ ] **Step 1: 실패하는 테스트 작성**

```js
// tests/renderer/findbar.test.js  (// @vitest-environment jsdom)
test('findMatches', () => {
  const root = document.createElement('div'); root.innerHTML = '<p>Alpha beta ALPHA</p><pre><code>alpha</code></pre>'
  const r = findMatches(root, 'alpha'); expect(r.length).toBe(3); expect(r.map((x) => x.toString())).toEqual(['Alpha', 'ALPHA', 'alpha'])
  expect(findMatches(root, '')).toEqual([]); expect(findMatches(root, 'zzz')).toEqual([]); expect(findMatches(root, 'a.c')).toEqual([])
})

// tests/e2e/toc-find.test.js   (long.md 사용. 제목 N 은 4N 번째 줄)
test('목차가 단계별로 나열된다', ...)          // '# 큰\n## 중\n### 작\n' -> #toc a 의 data-level ['1','2','3'], 글자 ['큰','중','작']
test('목차를 누르면 그 위치로 간다 (뷰어)', ...)    // '제목 50' 클릭 -> #preview 의 그 제목이 화면 위쪽에 보임
test('목차를 누르면 원문과 미리보기가 함께 간다 (편집)', ...)   // 편집기 맨 위 줄 200±6, 미리보기에도 보임
test('스크롤하면 현재 항목이 바뀐다', ...)     // '제목 30' 으로 스크롤 -> #toc a[aria-current=true] 글자 '제목 30'
test('제목이 없으면 안내를 보인다', ...)       // '본문뿐' -> #toc 글자 '제목이 없습니다'
test('편집 중에 목차가 갱신된다', ...)         // '\n# 추가' 입력 -> #toc 에 '추가'
test('목차는 탭을 따라 바뀐다', ...)
test('목차 켜고 끄기는 기억된다', ...)         // Ctrl+Shift+O -> #toc 숨김 -> 닫고 같은 userData 로 다시 실행 -> 여전히 숨김
test('뷰어에서 찾기', ...)
//   '제목 1' 이 여러 번 나오는 문서 -> Ctrl+F -> #findbar 보임 -> '제목 1' 입력 -> .find-count 가 '1/N' (N = 본문에서 센 수, 입력칸의 글자는 세지 않음)
//   Enter -> '2/N', Shift+Enter -> '1/N', CSS.highlights.has('find') 가 true -> Escape -> #findbar 숨김, 강조 해제
test('편집 모드의 찾기와 바꾸기', ...)         // Ctrl+F -> .cm-search 보임. Ctrl+H -> .cm-search input[name=replace] 에 초점
test('확대와 축소는 기억된다', ...)
//   Ctrl+= -> webContents.getZoomFactor() 가 1.1±0.01 -> Ctrl+0 -> 1 -> Ctrl+- -> 0.909±0.01 -> 다시 실행해도 유지
```

- [ ] **Step 2: 실패 확인** — Run: `npx vitest run tests/renderer/findbar.test.js; npm run test:e2e -- tests/e2e/toc-find.test.js` / Expected: FAIL
- [ ] **Step 3: 구현**
  - 찾기 강조는 CSS Custom Highlight API(`new Highlight(...ranges)`, `CSS.highlights.set('find', ...)`, 현재 항목은 `'find-current'`)로 한다. 검색 범위가 `#preview` 뿐이라 입력칸의 글자가 잡히지 않는다. 여러 요소에 걸친 글자(예: 굵은 글씨 경계)는 찾지 못한다: 코드에 `// shortcut: 글자 노드 단위로만 찾음, 경계를 넘는 검색이 필요해지면 노드를 이어 붙여 찾도록 바꿀 것` 주석을 단다.
  - 목차의 현재 항목은 미리보기(편집 모드에서는 편집기) 스크롤 때 `activeHeading(headings, topLine)` 으로 정한다.
  - 시작할 때 `api.getSettings()` 로 `tocVisible` 을 적용한다.
- [ ] **Step 4: 통과 확인** — Run: `npm test; npm run test:e2e` / Expected: PASS
- [ ] **Step 5: 커밋** — `git add -A && git commit -m "feat: table of contents, find, zoom"`

---

### Task 16: 포장과 마무리 확인

**Files:**
- Create: `README.md`
- Modify: `package.json`(필요하면 `build` 설정), `docs/risk-check.md`

**Interfaces:**
- Consumes: Task 1의 `scripts/measure-startup.mjs`, `npm run dist`

- [ ] **Step 1: 전체 테스트** — Run: `npm test; npm run test:e2e` / Expected: 모두 PASS

- [ ] **Step 2: 최종 묶음으로 기동 시간 다시 측정**

Run: `npx electron-builder --win --dir; node scripts/measure-startup.mjs release/win-unpacked/mdfile.exe <제목 100개쯤 되는 .md>`
Expected: 중앙값 2000 이하. 값을 `docs/risk-check.md` 에 덧붙인다. **넘으면 멈추고** Task 1 Step 6과 같은 선택지를 사용자에게 묻는다.

- [ ] **Step 3: 설치 파일 만들기** — Run: `npm run dist` / Expected: `release/mdfile Setup 0.1.0.exe`

- [ ] **Step 4: README 작성**

들어갈 내용: 실행(`npm start`), 테스트(`npm test`, `npm run test:e2e`), 설치 파일 만들기(`npm run dist`), 그리고 아래 두 안내를 그대로 넣는다.

> 설치 후 한 번만: `.md` 파일을 우클릭 → 연결 프로그램 → 다른 앱 선택 → mdfile → "항상" 을 고르세요. Windows 11은 프로그램이 기본 앱을 스스로 바꾸지 못하게 막습니다.
>
> 설치 파일은 서명되어 있지 않아 처음 실행할 때 Windows가 경고를 띄웁니다. "추가 정보 → 실행"을 누르면 됩니다.

- [ ] **Step 5: 직접 확인** (설치한 프로그램으로. 결과를 `docs/risk-check.md` 에 체크로 남긴다)

  - 탐색기에서 `.md` 더블클릭으로 열림 / 프로그램이 떠 있을 때 다른 `.md` 를 더블클릭하면 새 탭으로 열리고 창이 앞으로 나옴
  - 창을 닫은 뒤 작업 관리자에 `mdfile` 프로세스가 남지 않음
  - Windows를 어두운 모드로 바꾸면 화면이 따라 바뀜 (뷰어, 편집기, 메뉴, 탭)
  - Claude Code로 열려 있는 파일을 고쳤을 때 뷰어가 갱신됨
  - 마우스 없이 `Alt` 로 메뉴를 열어 파일을 열고, 모드를 바꾸고, 탭을 닫을 수 있음
  - 네트워크 공유 경로의 이미지를 가리키는 문서를 열어도 그 이미지를 불러오지 않음

- [ ] **Step 6: 커밋** — `git add -A && git commit -m "docs: readme, final checks"`
