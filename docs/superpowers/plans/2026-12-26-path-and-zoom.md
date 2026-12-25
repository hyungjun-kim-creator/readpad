# 파일 경로 표시와 확대·축소 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 맨 아래 줄에 지금 문서의 경로와 `− 100% +` 를 보이고, 확대·축소가 창 전체가 아니라 문서의 글만 키우게 한다.

**Architecture:** 비율은 `app.js` 가 들고 CSS 변수 `--zoom` 으로 미리보기(CSS `zoom`)와 편집기(글자 크기, 줄 높이)에 전한다. `main` 은 비율을 저장만 하고 창은 언제나 100%다. 먼저 확대 방식을 바꾸고(1), 그 위에 맨 아래 줄을 얹고(2), 문서와 설치 파일을 만든다(3).

**Tech Stack:** Electron 45, JavaScript(ESM), esbuild, vitest 5, playwright-core, CodeMirror 6. 새 부품은 없다.

**Spec:** `docs/superpowers/specs/2026-12-26-path-and-zoom-design.md`. 어긋나면 설계 문서가 기준이다. 모습의 규칙은 `docs/design-system.md` 를 따른다.

## Global Constraints

- 비율 단계: `0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3`. 사이 값은 그대로 두고 다음 번에 가까운 단계로 간다.
- 메뉴, 탭, 목차, 맨 아래 줄, 찾기 창, 찾아 바꾸기 줄의 크기는 비율과 상관없이 같다. Windows 창 버튼의 높이는 언제나 42px이다.
- 문구: `축소`, `원래 크기`, `확대`, `저장하지 않은 새 파일`. 축소 버튼의 글자는 `−`(U+2212), 확대는 `+`.
- 색은 `:root` 의 변수로만 쓴다. 새 색, 새 아이콘, 새 npm 부품, 전환 효과는 없다.
- 프로그램 화면의 CSS 규칙은 `body >` 로 시작한다. app.js는 자기 요소를 문서를 그리기 전에 한 번만 찾는다. 문서는 어떤 id와 class도 쓸 수 있기 때문이다.
- 마우스로 눌러도 문서의 초점을 뺏지 않는다.
- 테스트를 지우거나 느슨하게 만들지 않는다. 이 계획이 이름을 적은 것만 고치거나 지우고, 보고서에 무엇을 왜 고쳤는지 적는다.
- 창 테스트는 `npm run build` 를 한 번 한 뒤 `npx vitest run --config vitest.e2e.config.js <파일 이름>` 으로 돌린다. 한 데스크톱에서는 한 번에 하나만 돌린다. 서로 다른 숨은 데스크톱(지시문이 알려 주는 스크립트)에서는 파일을 나눠 동시에 돌린다: `toc-find` / `editor menubar` / `viewer main titlebar` / `save external empty smoke bottombar`. 클립보드를 쓰는 `editor` 와 `menubar` 는 같은 묶음에 둔다. `save.test.js` 의 '창 닫기: 변경 탭마다 묻고 취소하면 닫지 않는다' 는 보통 데스크톱에서만 통과한다.
- `skill/`, `%APPDATA%\Readpad`, `%APPDATA%\mdfile`, 날짜가 붙은 옛 설계·계획은 건드리지 않는다. 설치 파일을 실행하지 않고, push하지 않는다.
- 커밋 메시지 끝에 `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>` 를 넣는다.

## Review Focus

- 예전 버전에서 확대해 둔 PC: 새 버전의 창이 커진 채로 뜨지 않아야 한다. (Task 1)
- 50%에서 찾기 창을 열 때: 문서 첫 줄이 창에 가리지 않아야 한다. (Task 1)
- 터치패드처럼 잘게 나뉜 휠, 한꺼번에 몰려온 휠: 한 번에 끝까지 튀지 않아야 한다. (Task 1)
- 파일 이름 하나가 줄보다 긴 때: 확대 버튼이 창 밖으로 밀려나지 않아야 한다. (Task 2)
- 키보드로 `확대` 를 눌러 300%에 닿은 뒤: 버튼이 흐려져도 초점이 사라지지 않아야 한다. (Task 2)

## File Structure

| 파일 | 맡는 일 |
|---|---|
| `src/renderer/zoom.js` (새로) | 비율 단계와 다음 단계 계산 |
| `src/renderer/bottombar.js` (새로) | 맨 아래 줄: 경로와 버튼 셋 |
| `src/renderer/app.js` | 비율을 들고 있음, 휠, 두 부품 잇기 |
| `src/renderer/commands.js` | 확대·축소를 쓸 수 있는 조건 |
| `src/renderer/styles.css` | `--zoom`, 맨 아래 줄, 상태 안내의 자리 |
| `src/main/main.js`, `settings.js`, `preload.cjs` | 비율 저장, 창은 언제나 100% |
| `tests/renderer/zoom.test.js`, `tests/e2e/bottombar.test.js` (새로) | 위 둘의 테스트 |

---

### Task 1: 글만 커지는 확대

**Files:** Create: `src/renderer/zoom.js`, `tests/renderer/zoom.test.js`. Modify: `src/renderer/app.js`, `src/renderer/commands.js`, `src/renderer/styles.css`, `src/main/main.js`, `src/main/settings.js`, `src/preload/preload.cjs`, `tests/renderer/commands.test.js`, `tests/main/settings.test.js`, `tests/e2e/{toc-find,titlebar,main}.test.js`

**Interfaces — Produces:**
- `zoom.js`: `ZOOM_STEPS: number[]`, `stepZoom(from: number, direction: 1 | -1): number`
- `settings.js`: `clampZoom(factor: number): number` (0.5~3). `loadSettings` 가 이미 자른 값을 준다.
- `app.js`: `setZoom(next: number)`(위치를 지키며 바꾸고 저장), `showZoom(factor: number)`(변수만 바꿈). `getContext()` 에 `zoom: number`.
- CSS `--zoom`(`:root` 기본값 1, `document.documentElement` 에 씀), `api.patchSettings({ zoom })`. `api.setZoom` 과 `set-zoom` 은 없어진다.

- [x] **Step 1: 단위 테스트를 쓴다.**
  - `zoom.test.js`

```js
test('다음 단계', () => {
  expect(stepZoom(1, 1)).toBe(1.1); expect(stepZoom(1.1, 1)).toBe(1.25); expect(stepZoom(1, -1)).toBe(0.9)
  expect(stepZoom(3, 1)).toBe(3); expect(stepZoom(0.5, -1)).toBe(0.5)
})
test('단계 사이의 값은 가까운 단계로 간다', () => {
  expect(stepZoom(1.21, 1)).toBe(1.25); expect(stepZoom(1.21, -1)).toBe(1.1)
  expect(stepZoom(1.1 * 1.0000001, 1)).toBe(1.25)   // 예전 설정의 반올림 오차
})
```

  - `commands.test.js` '사용 가능 여부': 문맥에 `zoom: 1` 을 넣는다. 파일이 없으면 `view.zoomIn`, `view.zoomOut`, `view.zoomReset` 이 모두 `false`(지금 `true` 를 기대하는 목록에서 `view.zoomIn` 을 뺀다). 파일이 있으면 `zoom: 3` 에서 `zoomIn` 만, `zoom: 0.5` 에서 `zoomOut` 만 `false`.
  - `settings.test.js`: `{ zoom: 1e9 }` 는 3, `{ zoom: 0.1 }` 은 0.5로 읽힌다.
- [x] **Step 2:** `npm test` 가 새 테스트에서 실패하는지 본다.
- [x] **Step 3: 창 테스트를 고치고 더한다.** `toc-find.test.js` 의 `zoom()` 은 창 비율 대신 `Number(getComputedStyle(document.documentElement).getPropertyValue('--zoom'))` 를 읽는다.
  - 값만 고칠 것: '확대와 축소는 기억된다'(0.909 → 0.9), '한계를 넘겨 눌러도 쌓이지 않는다'(3에서 한 번 축소 2.5, 0.5에서 한 번 확대 0.67), '목차를 켜고 끄거나 확대해도 보던 위치가 유지된다'(1.21 → 1.25, 1/1.1 → 0.9), `main.test.js` '확대 비율은 0.5~3으로 자르고…'(`patchSettings({ zoom: 99 })`, `getSettings().zoom` 을 읽음), '잘못된 인자는 main을 멈추지 않는다'(목록에서 `setZoom` 을 뺀다. `patchSettings({ zoom: 'big' })` 은 이미 있다)
  - 지울 것: '확대가 한 번 실패해도 다음 확대는 된다'. 확대할 때 `get-settings` 를 부르지 않게 되어 그 실패가 생길 길이 없다.
  - `titlebar.test.js` '확대해도 Windows 버튼과 맨 윗줄의 높이가 같다': `Control+=` 네 번 뒤 `--zoom` 1.75, 창 비율(`getZoomFactor`) 1, 두 높이 42. 다시 켜도 셋이 같다. '창이 닫힌 뒤에 온 신호…' 는 `set-zoom` 대신 `patch-settings` 에 `{ zoom: 1.5 }` 를 보낸다.
  - 새로 `titlebar.test.js` '예전 버전이 남긴 창 확대는 지워진다': `app.evaluate` 로 `webContents.setZoomFactor(1.4641)`, `BrowserWindow.close()` 로 닫고 프로세스가 끝나기를 기다린다. 전제로 `<userData>/Preferences` 의 `partition.per_host_zoom_levels` 에 값이 있음을 단언한다. 같은 `userData` 로 다시 켜면 창 비율이 1이고 `innerWidth` 가 확대하기 전과 같다.
  - 새로 `toc-find.test.js`
    - '확대하면 글만 커진다': 150%에서 미리보기 `p` 의 높이가 100%의 1.5배(±2%, 한 줄짜리 문단), `.cm-content` 글자 20.25px에 줄 높이 36px, `.cm-gutters` 18px. `#topbar button`, `.tab`, `#toc a`, `.cm-search input` 의 너비와 높이는 100%일 때와 같다.
    - '어떤 비율에서도 문서 둘레의 여백은 같다': 50%와 300%에서 `#preview` 의 첫 요소가 문서 칸 위에서 56px, `#preview` 왼쪽에서 48px(±1). 50%에서 `Control+f` 로 연 `#findbar` 의 아래쪽이 첫 요소의 위쪽보다 위에 있다.
    - 'Ctrl을 누른 채 휠을 굴리면 한 칸에 한 단계씩 바뀐다': 미리보기 위에서 -100 → 1.1, -100 → 1.25, +100 → 1.1. `scrollTop` 은 그대로. -10을 세 번 보내면 정확히 한 단계. -1000 한 번도 한 단계. 편집기 위에서도 같고 `.cm-scroller` 의 `scrollTop` 이 그대로다. 탭이 넘친 탭 줄 위에서도 비율만 바뀌고 `scrollLeft` 는 그대로다. 단축키 창이 열려 있으면 바뀌지 않는다. `Ctrl` 없이 굴리면 비율은 그대로이고 문서가 움직인다.
    - '확대한 편집기에서 누른 자리에 커서가 선다': 150%에서 아래쪽 줄의 셋째 글자 앞을 마우스로 누르고 `X` 를 치면 그 자리에 들어간다.
- [x] **Step 4:** 창 테스트 `toc-find titlebar main` 이 확대와 관련된 것만 실패하는지 본다.
- [x] **Step 5: 화면 쪽을 구현한다.**
  - `app.js`: `zooming` 과 옛 `zoom()` 을 지우고 `let zoom = 1` 을 둔다. `setZoom(next)`: 같으면 돌아가고, 아니면 `position()` → `showZoom(next)` → `restore()` → `menubar.refresh()` → `api.patchSettings({ zoom })`. 목차 켜고 끄기(`toggleToc`)와 같은 순서다. 시작할 때는 `showToc` 를 부르는 그 자리에서 `showZoom(settings.zoom)` 을 함께 부른다. 그래야 첫 문서가 처음부터 맞는 크기로 그려진다.
  - 휠: `window` 의 `wheel`, `{ capture: true, passive: false }`. `ctrlKey` 일 때만 `preventDefault` 와 `stopPropagation`. `deltaY` 를 모아 크기가 30 이상이 되면 `view.zoomIn`/`view.zoomOut` 을 `runCommand` 로 한 번 부르고 0으로 되돌린다(`shortcut:` 주석으로 30의 뜻을 남긴다: 휠 한 칸은 33~100, 터치패드는 1~20). 단축키 창이 열려 있으면 부르지 않는다.
  - `commands.js` 의 `isEnabled`: 세 명령 모두 `hasTab`, `zoomIn` 은 `zoom < ZOOM_STEPS.at(-1)`, `zoomOut` 은 `zoom > ZOOM_STEPS[0]`.
  - `styles.css`: 아래 값만 바뀐다. 여백을 `--zoom` 으로 나누는 까닭(여백은 커지지 않고, 위 56px은 찾기 창을 피하는 값)을 주석 한 줄로 남긴다.

```css
#preview       zoom: var(--zoom); --side: calc(48px / var(--zoom));
               max-width: calc(680px + 96px / var(--zoom));
               padding: calc(56px / var(--zoom)) var(--side) calc(112px / var(--zoom));
편집할 때       --side: calc(36px / var(--zoom))        720px 아래   --side: calc(24px / var(--zoom))
.cm-scroller   font: calc(13.5px * var(--zoom))/calc(24px * var(--zoom)) var(--font-mono)
.cm-gutters    font-size: calc(12px * var(--zoom))
```

- [x] **Step 6: main 쪽을 구현한다.** `titleBar()` 는 인자 없이 높이 42. `webPreferences.zoomFactor`, `set-zoom`, `api.setZoom` 을 없앤다. `clampZoom` 은 `settings.js` 로 옮겨 `loadSettings` 와 `patch-settings`(`Number.isFinite(patch?.zoom)` 일 때)에서 쓴다. `createWindow` 에서 `webContents.on('did-navigate', () => webContents.setZoomFactor(1))` 을 `loadFile` 전에 건다. 주석: Chromium이 예전 버전의 창 확대를 자기 설정에 적어 두었고, `webPreferences` 로는 지워지지 않는다.
- [x] **Step 7:** `npm test` 와 창 테스트 전부를 돌려 통과하는지 본다. `git grep -n "setZoom\b\|set-zoom\|zooming" -- src tests` 에 남은 것은 `app.js` 의 새 `setZoom` 뿐이다.
- [x] **Step 8:** 커밋 `feat: zoom enlarges the text only, in fixed steps, also with Ctrl and the wheel`

---

### Task 2: 맨 아래 줄

**Files:** Create: `src/renderer/bottombar.js`, `tests/e2e/bottombar.test.js`. Modify: `src/renderer/index.html`, `src/renderer/app.js`, `src/renderer/styles.css`, `scripts/capture.mjs`, `tests/e2e/toc-find.test.js`

**Interfaces — Consumes:** Task 1의 명령 `view.zoomIn`, `view.zoomOut`, `view.zoomReset`, `getContext().zoom`, `isEnabled`, `showZoom`.
**Produces:** `createBottombar(el, { getContext, run }) → { render(path: string | null) }`. DOM: `<footer id="bottombar">` 를 `#workspace` 바로 뒤에 두고, 안에 `.path`(폴더 `span`, 이름 `span`)와 `.zoom`(버튼 셋: 축소, 비율, 확대).

- [x] **Step 1: `bottombar.test.js` 를 쓴다.**
  - '지금 문서의 경로가 보인다': 두 파일을 열면 `.path` 의 글과 `title` 이 뒤 파일의 전체 경로다. `Control+Tab` 뒤에는 앞 파일. `Control+n` 뒤에는 글이 `저장하지 않은 새 파일`, `title` 은 빈 글. 다른 이름으로 저장하면 그 경로. 밖에서 파일을 지워도 경로가 남는다. 줄의 높이는 30이고 아래 끝이 `innerHeight` 와 같다. 탭을 모두 닫으면 보이지 않는다.
  - '자리가 모자라면 폴더를 줄이고 파일 이름은 다 보인다': 400×300 창, 깊은 폴더의 파일. 이름 `span` 은 `scrollWidth <= clientWidth`, 폴더 `span` 은 `scrollWidth > clientWidth`. 이름이 120자인 파일에서도 줄이 옆으로 넘치지 않고(`scrollWidth === clientWidth`) 버튼 셋이 모두 창 안에 있다.
  - '버튼으로 확대하고 축소하고 되돌린다': 편집 모드에서 글을 치고 `확대` 를 누르면 `110%`, 이어서 친 글자가 원문에 들어간다. `축소` 두 번이면 `90%`, 비율을 누르면 `100%`. `aria-label` 은 `축소`, `확대`. `title` 은 `축소 (Ctrl+-)`, `원래 크기 (Ctrl+0)`, `확대 (Ctrl+=)`. `Control+=` 를 눌러도 비율 글자가 따라 바뀐다.
  - '끝에 닿은 버튼은 흐려지고 초점은 남는다': `확대` 에 초점을 두고 `Enter` 를 `300%` 가 될 때까지 누른다. `aria-disabled` 가 `true`, 초점은 그 버튼, 보기 메뉴의 `확대` 도 `aria-disabled`. 한 번 더 눌러도 그대로다. `축소` 를 누르면 다시 켜진다.
  - '키보드로 가면 테두리가 보인다': 문서 칸에서 `Tab` 한 번이면 `축소` 버튼이고 `outline-style` 이 `solid`.
- [x] **Step 2:** `toc-find.test.js` 에서 문서 칸이 30px 낮아져 어긋나는 둘을 고친다. '미리보기를 스크롤하면 편집기가 먼저 끝에 닿아도…' 의 `큰 제목 30` 을 모두 `큰 제목 36` 으로, '목차의 폭과 현재 항목의 표시, 상태 안내의 자리' 의 24를 54로.
- [x] **Step 3:** 새 테스트와 고친 둘이 실패하는지 본다. '미리보기를…' 은 구현 전에도 통과할 수 있다.
- [x] **Step 4: 구현한다.**
  - 경로는 `path.search(/[^\\/]*$/)` 에서 폴더와 이름으로 나눈다. `render` 는 `app.js` 의 `refresh()` 와 `showZoom()` 이 부른다. 비율 글자는 `` `${Math.round(zoom * 100)}%` ``.
  - 쓸 수 없는 버튼은 `disabled` 가 아니라 `aria-disabled` 로 둔다. `disabled` 는 초점을 잃는다. 누름은 `runCommand` 가 막는다.
  - 줄의 `mousedown` 은 `preventDefault` 한다.
  - 모습: 높이 30px, 안쪽 여백 `0 12px 0 17px`, 바탕 `--bar`, 위쪽 1px `--line`, 글자 `--soft`, `white-space: pre`, `user-select: none`. 폴더는 줄어들며 `…`, 이름은 `flex: none; max-width: 100%` 로 넘칠 때만 `…`. 버튼은 최소 28×24px, 모서리 4px, 바탕 없음, 마우스를 올리면 `--hover`. `−` 와 `+` 는 16px, 비율은 최소 52px에 `tabular-nums`(숫자가 바뀌어도 버튼이 움직이지 않게). 쓸 수 없으면 글자색만 40%로 흐리게 하고(전체를 흐리면 초점 테두리도 흐려진다), 고대비에서는 `GrayText`.
  - `[data-mode='empty']` 이면 숨긴다. `#statusbar` 의 `bottom` 은 54px.
- [x] **Step 5:** `scripts/capture.mjs`: `SHOTS` 의 `zoom`(기본 1)을 가짜 설정에 넣는다. 배율로 흉내 내던 `large-view` 를 1100×800에 `zoom: 1.5` 로 바꾸고 `large-edit`(1.5), `small-find`(0.5), `narrow-large`(400×600, 1.5)를 더한다. `npm run build && node scripts/capture.mjs <폴더>` 로 찍어 밝은 화면, 어두운 화면, 고대비, 400px을 눈으로 본다.
- [x] **Step 6:** `npm test` 와 창 테스트 전부가 통과하는지 본다.
- [x] **Step 7:** 커밋 `feat: a bottom row with the path of the document and buttons to zoom`

---

### Task 3: 문서, 0.2.0, 설치 파일

**Files:** Modify: `package.json`, `package-lock.json`(버전만), `scripts/capture.mjs`(가짜 버전), `tests/e2e/menubar.test.js`(`Readpad 0.2.0`), `docs/design-system.md`, `docs/decisions.md`, `docs/risk-check.md`, `README.md`

- [ ] **Step 1:** 버전을 0.2.0으로 올리고 `menubar.test.js` '단축키 목록과 프로그램 정보' 가 통과하는지 본다.
- [ ] **Step 2: 문서를 고친다.**
  - `design-system.md`: 요소 표에 맨 아래 줄, 간격에 30px 줄과 "문서 둘레의 여백은 확대해도 그대로", 글자 표에 "문서와 편집기의 크기는 100%일 때" , `--bar` 를 쓰는 곳에 맨 아래 줄, 상태 안내의 자리, 캡처 설명(150%는 글 확대, 50% 찾기).
  - `decisions.md`: 새 절 "경로와 확대를 더하면서 정한 것". 글만 커진다, 단계, 창 확대를 켤 때마다 지운다, 휠 30, 여백은 그대로, 지운 테스트 하나와 까닭. 한계: 큰 문서에서 한 단계에 걸리는 시간, 메뉴와 목차는 Windows 배율로만 커진다.
  - `risk-check.md`: 7절의 `Ctrl+=` 항목을 새 동작으로 바꾸고, 새 절 "경로와 확대"에 직접 확인할 것을 적는다: 휠 한 칸에 한 단계, 터치패드로 두 손가락 벌리기, 깊은 폴더의 파일, 0.1.0에서 확대해 둔 채 0.2.0을 설치했을 때 창이 커지지 않음.
  - `README.md` 사용: 맨 아래 줄의 경로와 확대 버튼, `Ctrl` + 휠 한 줄.
- [ ] **Step 3:** `npm test` 와 창 테스트 전부. 결과를 `risk-check.md` 에 적는다.
- [ ] **Step 4:** `npm run dist` → `release/Readpad Setup 0.2.0.exe`. 실행하지 않는다. 0.1.0 설치 파일은 남긴다. 크기를 `risk-check.md` 에 적는다.
- [ ] **Step 5:** `scripts/measure-startup.mjs` 로 기동 시간을 잰다(방법은 `risk-check.md` 의 지난 기록과 같게). 중앙값이 2000ms를 넘으면 멈추고 보고한다.
- [ ] **Step 6:** 커밋 `docs: path and zoom, version 0.2.0`

---

## 진행

작업마다 새 구현자와 새 검토자를 쓰고, 끝나면 전체를 한 번 더 검토한다. 작업 브랜치에서 하고, `main` 에 합칠지는 사용자에게 묻는다.

| 작업 | 구현 | 검토 |
|---|---|---|
| 1 | Opus 5.6, high (여러 파일을 잇고 스크롤 위치가 걸림) | Opus 5.6, high |
| 2 | Sonnet 5.6, high | Opus 5.6, high |
| 3 | Sonnet 5.6, medium | Sonnet 5.6, high |
| 고친 부분 재검토 | | Sonnet 5.6, medium |
| 최종 전체 검토 | | Opus 5.6, xhigh |

## 이어서 할 때 (2026-12-26에 멈춘 자리)

브랜치 `path-and-zoom` (`main` bb71a8a에서 갈라짐). 자세한 기록은 `.superpowers/sdd/2026-12-26-path-and-zoom/progress.md` 에 있다. 그 폴더는 git에 들어가지 않으므로 `git clean -fdx` 로 지우지 않는다. 창 테스트를 보이지 않는 데스크톱에서 돌리는 `e2e.sh`, 기동 시간을 잴 때 여는 `measure-100-headings.md` 도 거기에 있다.

**된 것**

- Task 1 (3f45afa): 글만 커지는 확대. 검토 통과.
- Task 2 (f0f9d25): 맨 아래 줄. 검토 통과.
- 두 검토에서 나온 작은 지적 다섯 가지를 고침 (b8b1bc3). **아직 재검토하지 않았다.** 이 커밋에서 단위 테스트 157개 모두, 창 테스트 256개 중 255개 통과 (나머지 하나는 아래 5번).

**남은 것, 이 순서로**

1. f0f9d25..b8b1bc3 재검토 (Sonnet, medium).
2. Task 3의 1, 2, 3, 6단계: 0.2.0, 문서, 테스트 결과 기록.
3. 브랜치 전체 검토 (Opus, xhigh). 나온 것은 한 번에 모아 고친다.
4. Task 3의 4, 5단계: 설치 파일과 기동 시간. 검토에서 고칠 것이 나오면 설치 파일을 다시 만들어야 하므로 검토 뒤로 미뤘다.
5. `save.test.js` 의 '창 닫기: 변경 탭마다 묻고 취소하면 닫지 않는다' 를 보통 데스크톱에서 한 번 돌린다. 보이지 않는 데스크톱에서는 늘 실패한다. 창이 뜨므로 사용자에게 먼저 알린다.
6. 사용자에게 보고하고 `main` 에 합칠지 묻는다.

**진행하며 정한 것** (마지막 보고에 모두 싣는다)

1. `setZoom` 은 `menubar.refresh()` 를 부르지 않는다. 메뉴는 열 때 새로 그려진다.
2. 위 5번 테스트는 마지막에 보통 데스크톱에서 돌린다.
3. 계획에 없던 고침 둘을 받아들였다. 짧은 글을 확대한 뒤 누른 줄이 어긋나던 것 (`editor.textResized`), 확대한 채 가로로 긴 코드에서 찾은 곳이 화면 밖에 남던 것 (`preview.showRange`).
4. 커밋의 공동 작성자는 실제로 쓴 모델로 적는다.
5. 맨 아래 줄은 `index.html` 에서 찾기 창 뒤에 둔다. 앞에 두면 `Tab` 이 확대 버튼 셋을 먼저 지난다.
6. 작은 지적은 마지막까지 미루지 않고 설치 파일을 만들기 전에 고친다.
7. Task 3을 나누어 설치 파일을 전체 검토 뒤에 만든다.

**알고 두는 것**

- 확대할 때마다 편집기에 빈 테마가 하나씩 생긴다. 부담은 무시할 만하다.
- 줄이 접히는 긴 문서를 축소하면 콘솔에 "Measure loop restarted more than 5 times" 가 가끔 찍힌다. 화면에는 문제가 없다. `decisions.md` 에 한계로 적는다.
