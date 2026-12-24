# Readpad

Windows 11용 Markdown(`.md`, `.markdown`) 뷰어·에디터입니다.

## 개발

처음 한 번 `npm install` 을 실행합니다.

| 하는 일 | 명령 |
|---|---|
| 실행 | `npm start` |
| 테스트 | `npm test`, `npm run test:e2e` |
| 설치 파일 만들기 (`release` 폴더에 생김) | `npm run dist` |

화면을 고칠 때는 [디자인 시스템](docs/design-system.md)을 먼저 봅니다.

## 설치

설치 파일은 서명되어 있지 않아 처음 실행할 때 Windows가 경고를 띄웁니다. "추가 정보 → 실행"을 누르면 됩니다.

설치하거나 제거하기 전에는 Readpad를 먼저 닫으세요. 설치·제거 프로그램은 실행 중인 Readpad를 "저장할까요?"라고 묻지 않고 끝냅니다.

제거해도 설정 폴더(최근 파일 목록 포함)는 남습니다. 지우려면 `%APPDATA%\Readpad` 를 직접 삭제하세요.

설치 후 한 번만: `.md` 파일을 우클릭 → 연결 프로그램 → 다른 앱 선택 → Readpad → "항상" 을 고르세요. Windows 11은 프로그램이 기본 앱을 스스로 바꾸지 못하게 막습니다.

## 사용

- 단축키는 도움말 > 단축키 목록에 있습니다.
- 설정(최근 파일, 목차 표시, 창 크기, 확대 비율)은 사용자 데이터 폴더 `%APPDATA%\Readpad` 의 `settings.json` 에 저장됩니다.

## 글꼴

Pretendard를 함께 넣었고 SIL Open Font License 1.1로 배포됩니다. 라이선스 글은 프로그램 안과 `src/renderer/fonts/` 에 있습니다.
