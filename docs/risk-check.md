# 위험 확인 (설계 11장)

측정일: 2026-12-23, Windows 11, Electron 45.8.2, electron-builder 26.18.0

## 위험 A — 기동 시간: 통과 (기준: 중앙값 2000ms 이하)

명령: `npm run build; npx electron-builder --win --dir; node scripts/measure-startup.mjs release/win-unpacked/mdfile.exe <md파일>`

| 회차 | 1 | 2 | 3 | 4 | 5 | 중앙값 |
|---|---|---|---|---|---|---|
| ms | 600 | 699 | 497 | 536 | 524 | **536** |

이 숫자가 말하지 않는 것:

- 아직 뼈대라서 빈 화면이 그려질 때까지의 시간이다. 문서를 읽고 그리는 시간은 없다 (Task 9, 16에서 다시 잰다).
- 프로세스가 만들어진 때부터 잰다. 탐색기에서 더블클릭해 프로세스가 생기기까지의 시간은 빠져 있다.
- PC를 막 켠 직후(디스크 캐시가 빈 상태)가 아니고, 설치본이 아닌 `release/win-unpacked` 를 쟀다.

## 위험 B — 설치 파일 만들기: 통과

`npm run dist` 가 관리자 권한·Windows 개발자 모드·설정 변경 없이 성공했다.

- 결과: `release/mdfile Setup 0.1.0.exe` (121,448,675 바이트). 만들기만 했고 실행(설치)하지 않았다.
- 필요한 조치: 없음. 포기한 것도 없음.
- 코드 서명은 건너뛰고, 아이콘은 Electron 기본 아이콘이다.
