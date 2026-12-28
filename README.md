<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo/readpad-horizontal-on-dark.svg">
    <img src="brand/logo/readpad-horizontal.svg" alt="Readpad" width="420">
  </picture>
</p>

Windows 11용 Markdown 뷰어 겸 에디터입니다.

![Readpad를 처음 열었을 때의 화면](docs/screenshot-start.png)

| 뷰어 | 편집 |
|---|---|
| ![뷰어로 문서를 연 화면](docs/screenshot.png) | ![편집 모드](docs/screenshot-edit.png) |

| 찾기 | 어두운 화면 |
|---|---|
| ![찾기](docs/screenshot-find.png) | ![어두운 화면](docs/screenshot-dark.png) |

## 기능

- 탭으로 여러 문서 열기
- 뷰어 / 편집 모드 전환
- 목차
- 찾기, 바꾸기
- 글 크기 조절
- 최근 파일
- 파일이 바뀌면 자동으로 다시 불러오기

단축키는 도움말 > 단축키 목록에 있습니다.

## 설치

1. [Releases](../../releases/latest)에서 설치 파일(`.exe`)을 받아 실행합니다.
2. 서명을 하지 않아서 Windows가 경고를 띄웁니다. "추가 정보 → 실행"을 누르면 설치됩니다.
3. `.md` 파일을 우클릭 → 연결 프로그램 → 다른 앱 선택 → Readpad → "항상"을 고릅니다. 한 번만 해 두면 그 뒤로는 더블클릭으로 열립니다.

업데이트할 때는 새 설치 파일을 그대로 실행하면 됩니다. 설정은 남습니다.

설치하거나 제거할 때는 Readpad를 먼저 닫아 주세요. 저장하지 않은 글이 있어도 묻지 않고 꺼집니다.

설정은 `%APPDATA%\Readpad\settings.json` 에 있고 제거해도 남습니다. 필요 없으면 폴더째 지우면 됩니다.

## 개발

```
npm install
npm start
```

테스트는 `npm test` 와 `npm run test:e2e`, 설치 파일은 `npm run dist` 로 만듭니다 (`release` 폴더에 생김).

화면을 고칠 때는 [디자인 시스템](docs/design-system.md)을 먼저 봅니다.

## 제작자

[Hyungjun Kim (김형준)](https://github.com/hyungjun-kim-creator)

## 라이선스

[MIT](LICENSE) © 2026 Hyungjun Kim

로고와 아이콘([`brand`](brand) 폴더)은 MIT에 포함되지 않습니다. 고쳐서 따로 배포할 때는 다른 이름과 로고를 써 주세요.

글꼴은 Pretendard를 넣었습니다 (SIL Open Font License 1.1, 라이선스 글은 `src/renderer/fonts/`). 쓴 라이브러리들의 라이선스 글은 빌드할 때 `dist/THIRD-PARTY-NOTICES.txt` 로 모읍니다.
