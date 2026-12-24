# Readpad 이름·아이콘·화면 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 이미 돌아가는 `mdfile` 을 Readpad라는 이름, 만들어 둔 아이콘, 직접 만든 디자인 시스템으로 바꾼다.

**Architecture:** 동작 코드는 거의 그대로 두고 `src/renderer/styles.css` 를 새 변수 위에 다시 쓴다. Windows 제목 줄은 `titleBarOverlay` 로 바꿔 탭을 그 줄에 올리고, 문서 스타일은 `src/renderer/document.css` 로 떼어 `github-markdown-css` 를 없앤다. 이름과 변수를 먼저 바꾸고(1~2), 화면 부품을 위에서부터(3~6), 문서(7), 마무리(8~9) 순서다.

**Tech Stack:** Electron 45, JavaScript(ESM), esbuild, vitest 5, playwright-core, CodeMirror 6, markdown-it 15, highlight.js 11, electron-builder 26. 새 부품은 없다.

**Spec:** `docs/superpowers/specs/2026-12-24-readpad-redesign-design.md` (그림: 같은 이름 폴더의 `screens-1.png`, `screens-2.png`, 참고 스타일 `mock.css`). 실행자는 둘 다 읽는다. 어긋나면 설계 문서가 기준이다.

## Global Constraints

- 이름은 언제나 `Readpad`. 화면 글은 한국어다. 새 npm 부품은 넣지 않는다.
- 색은 `styles.css` 맨 위 `:root` 의 변수로만 쓴다. 변수 이름과 값은 설계 5.1 표 그대로다: `--mica --bar --paper --sunken --pop --ink --soft --faint --line --field-line --input-line --accent --on-accent --pressed --on-pressed --link --select --found --found-now --on-found-now --toast --on-toast --code-1 --code-2 --code-3 --code-4`. 모두 `light-dark(#밝은값, #어두운값)` 꼴이다. 표에 없는 것은 `mock.css` 의 값으로 `--hover --btn --btn-hover --shadow --focus --quote` 만 더 둔다.
- 글꼴은 `'Pretendard Variable'`(화면, 문서)과 `Consolas`(코드, 편집기. 한글은 Pretendard) 둘뿐이다.
- 모서리 4px(버튼, 칸, 목차 항목), 6px(코드 상자), 8px(떠 있는 창, 탭 위쪽). 그림자는 떠 있는 것에만. 전환 효과와 애니메이션, 그라데이션, 대문자 꼬리표, 가운뎃점·줄표로 이은 문구, 장식 아이콘은 쓰지 않는다.
- 문서는 어떤 id와 class도 쓸 수 있다. 그래서 프로그램 화면의 CSS 규칙은 모두 `body >` 로 시작하고, app.js는 문서를 그리기 전에 자기 요소를 한 번만 찾는다. 이 둘을 지킨다.
- 첫 설계의 동작(키보드 조작, 역할 표시, 마우스로 눌러도 문서의 초점을 뺏지 않는 처리, CSP, 정화, 저장)은 바꾸지 않는다. 바뀌는 동작은 설계 6장이 전부다.
- 테스트를 지우거나 느슨하게 만들지 않는다. 모습이 바뀌어 고친 테스트는 보고서에 무엇을 왜 고쳤는지 적는다.
- e2e 테스트는 사용자 화면에 실제 창을 띄운다. 작업 중에는 관련된 파일만 돌린다(`npm run build && npx vitest run --config vitest.e2e.config.js tests/e2e/<파일>`). 모습은 창이 뜨지 않는 `node scripts/capture.mjs <폴더>` (Task 2)로 본다. e2e 파일들은 서로 창 초점을 뺏으므로 동시에 돌리지 않는다.
- `skill/`, `%APPDATA%\mdfile`, 날짜가 붙은 옛 설계·계획, `docs/decisions.md` 의 옛 기록은 건드리지 않는다. push하지 않는다.
- 커밋 메시지 끝에 `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>` 를 넣는다.

## Review Focus

- 저장된 확대 비율(예: 150%)로 다시 켤 때: 첫 화면부터 Windows 버튼과 맨 윗줄의 높이가 같아야 한다. (Task 3)
- 빈 화면에서 없어진 최근 파일을 키보드로 눌렀을 때: 목록이 새로 그려져도 초점이 사라지지 않아야 한다. (Task 4)
- 가로로 긴 코드 안에서 찾은 곳이 찾기 창 밑에 올 때: 가로로도 세로로도 보여야 한다. (Task 5)
- 첫 줄이 `---` 이지만 닫는 `---` 이 없는 글(그냥 가로줄): 편집기에서 머리말로 칠하지 않아야 한다. (Task 6)
- README에서 흔한 `<h1 align="center">`, 가운데·오른쪽 정렬된 표, 높이만 준 `<img height="20">`: 정렬과 크기가 지켜지고 그림이 찌그러지지 않아야 한다. (Task 7)

## File Structure

| 파일 | 맡는 일 |
|---|---|
| `src/renderer/styles.css` | 변수, 글꼴, 프로그램 화면의 모든 부품 |
| `src/renderer/document.css` (새로) | `.markdown-body` 안의 모습과 코드 색칠. 변수만 가져다 쓴다 |
| `src/renderer/fonts/` (이미 커밋됨) | `PretendardVariable.ttf`, `PretendardVariable-LICENSE.txt` |
| `src/renderer/recent.js` (새로) | 빈 화면의 최근 파일 목록 |
| `scripts/capture.mjs` (새로) | 창을 띄우지 않고 밝은/어두운 화면을 PNG로 찍음 |
| `tests/fixtures/sample.md` (새로) | 견본 문서 |
| `tests/renderer/colors.test.js` (새로) | 변수의 읽기 기준 계산 |
| `docs/design-system.md` (새로) | 디자인 시스템 한 장 |

---

### Task 1: 이름과 아이콘

**Files:** Modify: `package.json`, `package-lock.json`(이름만), `src/main/main.js`, `src/renderer/app.js`, `src/renderer/index.html`, `src/renderer/tabs.js`, `scripts/measure-startup.mjs`, `README.md`, `docs/risk-check.md`, `git grep -i mdfile -- tests` 가 찾는 테스트들

**Interfaces — Produces:** 환경 변수 `READPAD_USER_DATA`, `READPAD_STARTUP_LOG`. 창 제목 `a.md - Readpad`, `a.md ● - Readpad`, 빈 화면 `Readpad`. `tabTitles` 는 겹치는 이름을 `README.md (주간 보고)` 로 돌려준다.

- [ ] **Step 1:** 테스트를 먼저 고친다. `tabs.test.js` 의 기대값은 `['README.md (a)', 'README.md (b)', 'x.md', '제목 없음']`, 창 제목들은 `- Readpad` / `Readpad`, 정보 창은 `Readpad 0.1.0`. 임시 폴더 접두어와 환경 변수 이름도 `readpad-`, `READPAD_*` 로 바꾼다. `smoke.test.js` 에 이름의 근원을 확인하는 단언을 더한다: `expect(await s.app.evaluate(({ app }) => app.getName())).toBe('Readpad')`.
- [ ] **Step 2:** `npm test` 와 e2e `smoke viewer editor menubar` 가 이름 때문에 실패하는지 본다.
- [ ] **Step 3:** 구현. `package.json`: `name: "readpad"`, 맨 위 단계에 `productName: "Readpad"` (`build.productName` 은 뺀다), `build.appId: "local.readpad"`, `build.win.icon: "brand/icon/readpad.ico"`, `fileAssociations[0].icon: "brand/icon/markdown-file.ico"`. 버전은 그대로 0.1.0. README는 이름, `%APPDATA%\Readpad`, 설치 안내를 바꾸고, `docs/risk-check.md` 는 앞으로 할 일(명령, 확인 항목)의 이름만 바꾼다. 지난 측정 기록에 나오는 옛 파일 이름은 그대로 둔다.
- [ ] **Step 4:** 같은 테스트가 통과하는지 본다. `git grep -niE "mdfile" -- . ':!docs/superpowers' ':!docs/decisions.md' ':!package-lock.json'` 에 남은 것은 지난 기록뿐이어야 하고, 보고서에 나열한다.
- [ ] **Step 5:** `npm run build && npx electron-builder --win --dir` 후 `release/win-unpacked/Readpad.exe` 에서 16, 32, 48, 256px 아이콘을 꺼내 `brand/icon/readpad.ico` 의 같은 크기와 픽셀이 같은지 확인한다(일회용 스크립트, 커밋하지 않음). 설정이 관리자 권한이나 개발자 모드를 요구하면 멈추고 BLOCKED로 보고한다.
- [ ] **Step 6:** 커밋 `feat: the program is called Readpad and has its own icons`

---

### Task 2: 디자인 값, 글꼴, 캡처 도구

**Files:** Modify: `src/renderer/styles.css`, `build.mjs`, `src/main/main.js`(`backgroundColor`). Create: `scripts/capture.mjs`, `tests/fixtures/sample.md`, `tests/renderer/colors.test.js`

**Interfaces — Produces:** Global Constraints의 변수들. `dist/` 에 `PretendardVariable.ttf`, `PretendardVariable-LICENSE.txt`, `app-16.svg`, `app-64.svg`, `file-16.svg`(`brand/icon/svg/` 에서 복사). `node scripts/capture.mjs <출력 폴더> [이름...]` 은 `dist/` 를 먼저 빌드한 상태에서 `{light,dark}-{empty,view,find,menu,help,edit,sample}.png`(1100×800)와 `narrow-{empty,view,find,edit}.png`(400×600), `large-view.png`(150%)를 만든다.

- [ ] **Step 1:** `colors.test.js`: `styles.css` 를 읽어 `--이름: light-dark(#……, #……)` 를 모두 뽑고, 밝은/어두운 값마다 WCAG 대비를 계산한다. 테스트 이름과 단언:
  - `'글자는 바탕과 4.5:1 이상이다'`: ink–mica·bar·paper·sunken·pop·select·found, soft–mica·bar·paper·sunken·pop, faint–paper·sunken, link–paper·sunken, code-1~4–paper·sunken, on-accent–accent, on-pressed–pressed, on-found-now–found-now, on-toast–toast
  - `'경계와 선택 표시는 3:1 이상이다'`: input-line–paper·sunken·pop, accent–paper·bar·pressed, faint–select
- [ ] **Step 2:** `npx vitest run tests/renderer/colors.test.js` 가 변수가 없어 실패하는지 본다.
- [ ] **Step 3:** `:root` 를 새 변수로 바꾸고, 옛 변수를 쓰던 규칙을 뜻이 같은 새 변수로 옮긴다(`--bg`→`--paper`, `--bg-bar`→`--bar`, `--bg-hover`→`--hover`, `--fg`→`--ink`, `--fg-muted`→`--soft`, `--border`→`--line`). 배치는 아직 바꾸지 않는다. `@font-face` 는 `font-family: 'Pretendard Variable'; font-weight: 45 920; font-display: block`, 본문 기본은 13px/20px. `:focus-visible` 은 `2px solid var(--focus)`. 고정된 색이 규칙 안에 남지 않게 한다.
- [ ] **Step 4:** `build.mjs`: `.ttf` 는 esbuild `file` 로더(`assetNames: '[name]'`), 라이선스와 그림 셋은 복사. `backgroundColor` 는 `--paper` 의 두 값 `#ffffff`/`#26282c`.
- [ ] **Step 5:** `scripts/capture.mjs`. 창 없는 Edge(`chromium.launch({ channel: 'msedge', headless: true })`)로 `dist/index.html` 을 열고 `window.api` 를 흉내 낸 것으로 채운다. 시작점으로 `C:/Users/Hyungjun/AppData/Local/Temp/claude/s/524522415403/scratchpad/shoot9.mjs` 가 있으면 참고한다(없어도 됨). 화면마다 페이지를 따로 열어 동시에 찍고 1분 안에 끝나야 한다. 페이지 오류가 나면 0이 아닌 값으로 끝난다. `sample.md` 는 설계 5.3의 모든 요소를 담는다(제목 6단계, 겹친 목록과 인용, 체크리스트, 정렬된 표와 넓은 표, 긴 줄 코드, diff, js·python·json·html·css 코드, 머리말, `details`, `kbd`, `sup`, `sub`, `dl`, `mark`, `ins`, `del`, `small`, 가운데 정렬 제목, `width` 만/`height` 만/둘 다 준 그림).
- [ ] **Step 6:** `npm test` 통과, e2e `smoke viewer` 통과, 캡처를 눈으로 확인: 글꼴이 Pretendard이고 어두운 화면에 밝은 조각이 없다.
- [ ] **Step 7:** 커밋 `feat: design values, the Pretendard font and a tool that captures the screens`

---

### Task 3: 창 맨 윗줄, 탭, 메뉴 바

**Files:** Modify: `src/main/main.js`, `src/preload/preload.cjs`, `src/renderer/index.html`, `src/renderer/app.js`, `src/renderer/tabstrip.js`, `src/renderer/styles.css`, 필요하면 `src/renderer/menubar.js`. Test: `tests/e2e/titlebar.test.js`(새로), `tests/e2e/menubar.test.js`

**Interfaces — Produces:** HTML 구조(이 순서가 중요하다. 끌 수 있는 요소가 탭보다 뒤에 와야 탭이 넘쳐도 끌 자리가 남는다):

```html
<div id="titlebar">
  <div id="tabstrip" role="tablist"></div>
  <div id="app-icon"><img src="app-16.svg" alt=""></div>
  <div id="grip"></div>
</div>
<header id="topbar"><nav id="menubar"></nav><div id="mode-switch"></div></header>
```

`#titlebar` 42px, `#topbar` 42px(그래서 본문은 84px부터). main→page 신호 `'title-mousedown'`, preload `onTitleMouseDown(cb)`.

- [ ] **Step 1:** `titlebar.test.js` 에 테스트를 쓴다.
  - `'맨 윗줄에서 탭만 끌리지 않는다'`: 탭 15개. `app-region` 계산값이 `#titlebar`·`#app-icon`·`#grip` 은 `drag`, 모든 `.tab` 과 `#help-dialog` 는 `no-drag`. `#app-icon` 과 `#grip` 이 `#tabstrip` 보다 문서에서 뒤에 있다. 폭은 `#app-icon` 44, `#grip` 48, `#titlebar` 의 폭은 창 폭보다 100 넘게 작다(Windows 버튼 자리).
  - `'확대해도 Windows 버튼과 맨 윗줄의 높이가 같다'`: `height: env(titlebar-area-height)` 를 준 임시 요소의 높이와 `#titlebar` 의 높이(42)가 ±1 안에서 같다. 100%, `Control+=` 네 번 뒤, 같은 `userData` 로 다시 켠 직후 세 번 확인한다.
  - `'Windows가 어두워지면 창 버튼 기호도 따라간다'`: main에서 창의 `setTitleBarOverlay` 를 기록하는 함수로 바꾸고 `nativeTheme.themeSource` 를 `'dark'`, `'light'` 로 바꾸면 `symbolColor` 가 `#f4f4f4`, `#1b1b1b` 로 온다.
  - `'제목 줄을 누르면 열린 메뉴가 닫힌다'`: 메뉴를 열고 main에서 창에 `title-mousedown` 을 보내면 메뉴가 0개, 초점은 편집기에 그대로.
  - `'넘치는 탭은 휠로 넘긴다'`: 탭 15개, 탭 위에서 `mouse.wheel(0, 300)` → `#tabstrip` 의 `scrollLeft` 가 커지고, `-600` → 0.
  - `'창은 400×300보다 작아지지 않는다'`: `getMinimumSize()` 가 `[400, 300]`.
  - `'가장 작은 창에서도 메뉴와 스위치를 누를 수 있다'`: 400×300에서 메뉴 네 개와 스위치 두 개가 창 안에 있고 서로 겹치지 않는다. 파일 메뉴를 열면 끝까지 스크롤된다.
- [ ] **Step 2:** 실패를 확인한다.
- [ ] **Step 3:** main. `titleBarStyle: 'hidden'`, `minWidth: 400`, `minHeight: 300`, `titleBarOverlay` 는 함수 하나 `titleBar(zoom)` 이 만든다: `{ color: '#00000000', symbolColor: 어두우면 '#f4f4f4' 아니면 '#1b1b1b', height: Math.round(42 * zoom) }`. 창을 만들 때, `'set-zoom'` 에서, `nativeTheme` 의 `'updated'` 에서 `win.setTitleBarOverlay(titleBar(settings.zoom))`. `win.hookWindowMessage(0x00A1, …)` 가 `'title-mousedown'` 을 보낸다. 창이 닫힌 뒤 `nativeTheme` 이벤트가 와도 오류가 없어야 한다.
- [ ] **Step 4:** 화면. `api.onTitleMouseDown(menubar.close)`. 휠은 탭 줄에서 `deltaY` 를 `scrollLeft` 에 더한다. 모습은 설계 5.2의 처음 다섯 줄과 `mock.css`: 줄 폭은 `env(titlebar-area-width, 100%)`, 탭 34px 높이·150~260px 폭·위 모서리 8px·선택된 탭은 `--bar`, 스크롤 막대 없음, 닫기는 선택된 탭·마우스 올린 탭·키보드 초점이 있는 탭에 보임(자리는 늘 있어 폭이 흔들리지 않음), `●` 와 `⚠` 유지. 메뉴 상자 8px 모서리·6px 여백, 체크 표시는 글자가 아니라 그린 것, 단축키는 `--soft`. 메뉴의 최대 높이는 새 위치에 맞춘다. 스위치는 28px, 켜진 쪽 `--pressed`·`--on-pressed`·`--accent` 테두리.
- [ ] **Step 5:** `menubar.test.js` 의 '긴 최근 파일 목록…'은 창 맨 위 요소가 `#titlebar` 로 바뀐 것만 고친다. e2e `titlebar menubar viewer main external` 통과.
- [ ] **Step 6:** 캡처를 시안 두 장과 견준다. 커밋 `feat: tabs in the title bar, new menus and switch`

---

### Task 4: 빈 화면, 단축키 목록, 목차, 상태 안내

**Files:** Create: `src/renderer/recent.js`. Modify: `src/renderer/index.html`, `src/renderer/app.js`, `src/renderer/styles.css`. Test: `tests/e2e/empty.test.js`(새로), `tests/e2e/menubar.test.js`, `tests/e2e/toc-find.test.js`

**Interfaces — Produces:** `createRecentList(el, { getRecent, openRecent }): { refresh(): Promise<void> }`. `getRecent`, `openRecent` 는 메뉴에 넘기는 것과 같은 함수다. 빈 화면의 HTML은 `img.mark`(`app-64.svg`), `h1` `Readpad`, `#empty-open` `파일 열기`, `#empty-new` `새 파일`, `ul#empty-recent`(aria-label `최근 파일`).

- [ ] **Step 1:** `empty.test.js`:
  - `'빈 화면에 최근 파일이 새것부터 다섯 개 보인다'`: 7개를 열고 모두 닫으면 5개, 순서는 마지막에 연 것부터, 글은 파일 이름과 폴더 이름, `title` 은 전체 경로. 누르면 그 파일이 열린다.
  - `'최근 파일이 없으면 목록이 보이지 않는다'`
  - `'새 파일 버튼은 편집 모드의 새 탭을 만든다'`: 탭 `제목 없음`, 모드 `edit`.
  - `'없어진 최근 파일은 안내하고 목록에서 빠지며 초점은 남는다'`: 파일을 지우고 키보드로 그 항목에 가서 `Enter` → 상태 안내 `파일을 찾을 수 없습니다: <경로>`, 목록에서 사라짐, 초점은 `#empty-open`.
  - `'파일 없이 켜면 초점은 아무 데도 없다'`: `document.activeElement` 가 `body`.
- [ ] **Step 2:** `menubar.test.js` 의 단축키 테스트에 더한다: 대화상자의 `h3` 가 `['파일', '편집', '보기']`, 창을 400×300으로 줄여도 닫기 버튼이 창 안에 있다. 실패를 확인한다.
- [ ] **Step 3:** 구현. 목록은 `showTab(null)` 때마다 새로 읽고, 나중에 부른 것이 이긴다. 단축키는 `MENUS` 에서 단축키가 있는 항목을 메뉴별 `section > h3 + table` 로, 두 단(`columns: 2`), 폭 640px, 좁거나 낮은 창에서는 안에서 스크롤.
- [ ] **Step 4:** 목차 모습: 폭 232px(편집 196px, 창 720px 미만 180px), 안쪽 14px 10px, 항목 4px 모서리, 현재 항목은 옅은 바탕과 왼쪽 3px `--accent` 막대. 상태 안내: 아래에서 24px, 가운데, `--toast`·`--on-toast`, 8px 모서리, 단축키 창보다 뒤에 있다. 지금의 `#findbar + #statusbar` 규칙은 Task 5가 지운다.
- [ ] **Step 5:** e2e `empty menubar toc-find viewer` 통과, 캡처 확인, 커밋 `feat: new empty screen, grouped shortcuts, table of contents and status message`

---

### Task 5: 뷰어의 찾기 창

**Files:** Modify: `src/renderer/styles.css`, `src/renderer/preview.js`(`showRange`), `src/renderer/app.js`. Test: `tests/e2e/toc-find.test.js`

**Interfaces — Produces:** `preview.showRange(range, cover?: DOMRect)`: `cover` 와 겹치는 범위도 보이지 않는 것으로 보고 화면을 움직인다. app.js가 `findbarEl.getBoundingClientRect()` 를 넘긴다.

- [ ] **Step 1:** 테스트:
  - `'찾기 창은 지금 찾은 곳을 가리지 않는다'`: 오른쪽 끝까지 차는 긴 줄 문단 여러 개에 찾을 말을 흩어 놓고, `Enter` 와 `Shift+Enter` 로 전부 돌며 매번 현재 하이라이트의 사각형과 `#findbar` 의 사각형이 겹치지 않는지 본다. 첫 줄의 것과, 가로로 긴 코드 오른쪽 끝의 것을 포함한다. 1100×800과 400×600에서 모두.
  - `'상태 안내가 찾기 창을 가리지 않는다'`(기존)를 고친다: 두 사각형이 겹치지 않는다. 기본 크기와 400×300에서.
  - `'가장 작은 창에서도 찾기 창의 버튼을 누를 수 있다'`: 400×300에서 입력 칸과 버튼 셋이 창 안에 있고, 다음을 누르면 번호가 바뀐다.
- [ ] **Step 2:** 실패를 확인한다.
- [ ] **Step 3:** 구현. 찾기 창은 `position: fixed`, 위 92px, 오른쪽 28px(720px 미만 8px), 8px 모서리, 안쪽 5px, 입력 칸 200px(좁으면 줄어듦), 번호와 버튼은 `--soft`. 입력 칸에 초점이 있으면 아래에 2px `--accent` 선. 움직일 때 찾은 곳의 새 위치는 창 높이의 1/3과 `cover` 아래 8px 중 더 아래쪽이다. 문서의 위 여백 56px도 여기서 넣는다.
- [ ] **Step 4:** e2e `toc-find` 전체 통과, 캡처 확인, 커밋 `feat: the find bar floats over the document and never covers the match`

---

### Task 6: 편집기

**Files:** Modify: `src/renderer/editor.js`, `src/renderer/styles.css`. Test: `tests/e2e/editor.test.js`, `tests/e2e/toc-find.test.js`

- [ ] **Step 1:** 테스트:
  - `'편집기에 줄 번호와 Markdown 색칠이 있다'`(기존)를 고친다: 제목은 색이 아니라 굵기(700)로 보통 줄과 다르고, `#` 기호의 색은 보통 줄과 다르다.
  - `'머리말은 제목처럼 칠하지 않는다'`: `---\nname: a\ndescription: b\n---\n# 제목` 에서 앞의 네 줄에는 굵은 글자가 없고 색이 `--soft` 하나이며, `# 제목` 은 굵다. 여는 `---` 만 있고 닫는 줄이 없으면 그 아래 `# 제목` 이 굵다. 닫는 `---` 을 지웠다 다시 치면 곧바로 바뀐다.
  - `'찾기와 바꾸기 줄은 두 줄로 놓이고 겹치지 않는다'`: 창 1100과 720에서 `.cm-search` 안의 모든 입력 칸, 버튼, 선택 사항이 서로 겹치지 않고 편집기 칸 안에 있다. 이전·다음·모두 선택은 찾을 말과 같은 줄, 바꾸기·모두 바꾸기는 바꿀 말과 같은 줄이다.
- [ ] **Step 2:** 실패를 확인한다.
- [ ] **Step 3:** 구현. 머리말은 `EditorView.decorations.compute(['doc'], …)` 로 해당 줄에 `cm-frontmatter` 클래스를 붙이고, 범위는 `markdown.js` 의 `splitFrontmatter` 와 같은 규칙이다. 찾기 줄은 위에 둔다(`search({ top: true })`). 편집기 칸은 `container-type: inline-size`, 420px 미만이면 격자 대신 `flex-wrap`. 글 13.5px/24px, 위 여백 56px, 줄 번호 12px `--faint`, 지금 줄은 번호만 `--ink`(줄 바탕색 없음), 커서 2px `--accent`, 선택 `--select`, 버튼 28~32px `--btn`, 입력 칸 테두리 `--input-line`.
- [ ] **Step 4:** e2e `editor toc-find save` 통과(스크롤 맞춤과 위치 유지 테스트가 그대로 통과해야 한다), 캡처 확인, 커밋 `feat: calmer editor, front matter is not a heading, tidy search panel`

---

### Task 7: 문서 스타일

**Files:** Create: `src/renderer/document.css`. Modify: `src/renderer/styles.css`(`@import` 두 줄을 `@import './document.css'` 하나로), `package.json`·`package-lock.json`(`npm uninstall github-markdown-css`), `tests/fixtures/sample.md`(빠진 것이 있으면). Test: `tests/e2e/viewer.test.js`

- [ ] **Step 1:** 테스트:
  - `'정렬을 지킨다'`: `| a | b |\n|:-:|-:|` 표의 칸이 `center`, `right`, `<h1 align="center">` 와 `<p align="center">` 가 가운데(`text-align` 계산값이 `center` 로 끝남).
  - `'그림은 찌그러지지 않고 폭을 넘지 않는다'`: 200×100짜리 그림에 `height="20"` → 40×20, `width="100"` → 100×50, `width="4000" height="2000"` → 폭은 글 폭 이하이고 비율 2:1.
  - `'문서의 class 는 화면 모양을 빌리지 못한다'`: `<div class="tab primary recent btn cm-editor">글</div>` 의 계산된 배경, 테두리, 여백이 class 없는 `div` 와 같다.
  - `'넓은 표와 코드는 안에서만 옆으로 움직인다'`: 긴 표와 코드가 있어도 `#preview-pane` 의 `scrollWidth` 가 `clientWidth` 이하.
- [ ] **Step 2:** 실패하는 것과 이미 통과하는 것을 보고서에 적는다.
- [ ] **Step 3:** 구현. 값은 설계 5.1과 `mock.css` 의 `.markdown-body`: 폭 776px, 여백 56px 48px 112px(편집 양옆 36px, 창 720px 미만 24px), 본문 16px/28px, 제목 32/22/18/16px, `word-break: keep-all`. 설계 5.3의 요소를 모두 챙긴다. 정렬 속성은 CSS가 이기므로 `th`·`td` 의 `[align]` 을 따로 적는다. `hljs-*` 는 `node_modules/highlight.js/styles/github-adaptive.css` 에 나오는 모든 종류를 code 1~4, `--soft`, `--ink` 로 나눈다. `ins`·`del` 과 diff의 더한 줄·뺀 줄은 색만으로 구별하지 않는다.
- [ ] **Step 4:** `npm test`, e2e `viewer toc-find` 통과. 견본 문서를 밝은/어두운 화면, 150%, 400px에서 캡처해 요소마다 본다.
- [ ] **Step 5:** 커밋 `feat: own document style instead of the GitHub one`

---

### Task 8: 디자인 시스템 문서와 전체 점검

**Files:** Create: `docs/design-system.md`. Modify: `src/renderer/styles.css`, `src/renderer/document.css`, `scripts/capture.mjs`(고대비 화면 추가), 점검에서 드러난 곳. Test: `tests/e2e/titlebar.test.js`

- [ ] **Step 1:** 테스트 `'고대비에서도 켜진 것이 구별된다'`: `page.emulateMedia({ forcedColors: 'active' })` 에서 선택된 탭, 켜진 스위치, 현재 목차 항목의 테두리나 바탕 계산값이 켜지지 않은 것과 다르고, `#empty-open`·`#empty-new` 에 보이는 테두리가 있다. 실패를 확인하고 `@media (forced-colors: active)` 로 고친다.
- [ ] **Step 2:** 설계 5.2 표의 모든 줄과 6장의 7항목을 캡처와 코드로 하나씩 대조해 보고서에 표로 남긴다: 요소, 밝은/어두운 화면, 400px, 150%, 결과. 시안과 다른 곳, 옛 모습이 남은 곳, 변수 대신 쓴 고정 색(`:root` 밖의 `#` 값과 `rgb`), 쓰지 않게 된 규칙을 고친다. 키보드로 모든 조작 요소를 돌며 초점 테두리가 보이는지 본다.
- [ ] **Step 3:** `docs/design-system.md`(한국어, 한 장): 값의 뜻과 쓰는 곳(값은 `styles.css` 의 이름으로 가리킴), 글자 크기 단계, 간격과 모서리, 요소별 모습, 아이콘 규칙(`brand/README.md` 로 연결), 문구 규칙, 쓰지 않는 것, 새 요소를 더할 때의 순서(변수 고르기 → 밝은/어두운 캡처 → 대비 테스트).
- [ ] **Step 4:** `npm test` 와 전체 `npm run test:e2e` 통과. 커밋 `docs: design system; fix: last differences from the approved look`

---

### Task 9: 설치 파일과 측정

**Files:** Modify: `docs/risk-check.md`, `docs/decisions.md`(새 절 추가), `README.md`(필요하면)

- [ ] **Step 1:** `npm run dist` 로 `release/Readpad Setup 0.1.0.exe` 를 만든다. 실행(설치)하지 않는다. 만들어졌으면 옛 `release/mdfile Setup 0.1.0.exe` 와 `.blockmap` 을 지운다.
- [ ] **Step 2:** `release/win-unpacked` 에 글꼴 라이선스가 들어갔는지(`npx asar list`), exe 아이콘과 `resources/markdown-file.ico` 가 `brand/` 와 같은지 확인한다.
- [ ] **Step 3:** `node scripts/measure-startup.mjs release/win-unpacked/Readpad.exe <risk-check.md의 지난 측정과 같은 크기의 문서>` 로 5번 잰다. 중앙값이 2000ms를 넘으면 BLOCKED로 보고한다.
- [ ] **Step 4:** `docs/risk-check.md` 에 결과와 새 직접 확인 항목을 넣는다: 시작 메뉴·작업 표시줄·탐색기의 아이콘, 맨 윗줄을 끌고 두 번 눌러 최대화하기(탭이 많을 때 포함), 제목 줄을 눌러 메뉴 닫기, 최대화 버튼에 마우스를 올려 창 나누기, Windows 밝은/어두운 화면 바꾸기, 확대한 채로 다시 켜기. `docs/decisions.md` 에 `## Readpad로 바꾸면서 정한 것` 절을 만들어 진행 기록의 결정들을 옮긴다(조정자가 목록을 준다).
- [ ] **Step 5:** 커밋 `docs: Readpad build, startup time and manual checks`
