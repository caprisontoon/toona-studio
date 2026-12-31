# 투네이션 스튜디오

투네이션 방송 프로그램(Windows, Electron). 장면·소스·오디오 믹서·투네이션 위젯·송출 설정을 한 창에서 다룹니다.
투네이션 크리에이터 리모컨(caprisontoon/remote01) 안에 있던 「방송 스튜디오」를 별도 프로그램으로 옮겼습니다.

- 화면 배치: 제목줄(파일 · 편집 · 보기 · 방송 · 장면 컬렉션 · 기능 창(독) · 도구 · 도움말 메뉴) / 위쪽 메뉴(**편집기 · 레이아웃 · 위젯** | **가로/세로 모드 · 스튜디오 모드 · 설정 · 계정**) / 편집기 / 아래 상태 줄
- 디자인: 투네이션 디자인 토큰(`docs/design/toona-design-tokens.md`), 다크 기본 + 라이트
- 방송 엔진: OBS 엔진(obs-studio-node 0.27.41)으로 실제 캡처·송출(RTMP)·녹화(MP4·MKV·MOV·FLV, 화질·폴더·파일 나누기)·리플레이 버퍼·가상 카메라, 오디오 모니터링·싱크·트랙 나누기, 소스 그룹·장면 안에 장면·프로젝터. 웹 화면(개발용)은 흉내만 냅니다 → `docs/studio/방송엔진-OBS.md`

## 받기

- 최신 설치 파일: https://github.com/caprisontoon/toona-studio/releases/latest/download/ToonationStudio-Setup.exe
- 설치한 뒤에는 실행할 때 새 버전을 확인하고 자동으로 업데이트합니다.

## 화면

| 화면 | 내용 | 파일 |
|---|---|---|
| 편집기 | 기능 창(OBS 독처럼): 미리보기(가로/세로·스튜디오 모드) · 장면 · 소스 · 오디오 믹서 · 장면 전환 · 제어 · 통계 · 다중 송출. 맨 위 메뉴 [기능 창(독)]에서 추가·닫기·잠그기, 머리줄을 끌어 옮기고 경계를 끌어 크기 조절 | `src/studio/editor/*`, `src/studio/dock/*` |
| 레이아웃 | 기본 배치 모양 5가지, 기능 창 켜고 끄기, 잠그기 | `src/studio/LayoutPage.tsx` |
| 위젯 | 투네이션 위젯 18종 갤러리(카드 + 자세히) · 위젯 설정 창. 통합 알림창(후원 13종 + 유튜브·치지직·트위치 알림) · 채팅창 · 후원 QR코드 · 후원 목표 · 후원 누적 금액 · 최근 알림 · 이벤트 · 미니후원 · 후원 랭킹 · 위시리스트 · 투표 · 퀘스트 · 그림 후원 · 럭키박스 · 플레이 · 뽑기 후원 · 벽지 · 크루 후원 (노래방은 없어진 서비스라 뺌, 커스텀 사운드는 화면 위젯이 아니라 [웹에서 관리]) | `src/studio/widgets/catalog.ts`, `src/studio/SourceView.tsx` |
| 소스 추가 · 소스 속성 · 라이브 하기 | 안쪽 창 | `src/studio/windows.tsx` |
| 설정 | 일반 · 투네이션 연동(로그인) · 송출 · 출력 · 비디오 · 오디오 · 모양 · 업데이트 · 프로그램 정보 | `src/studio/settings/SettingsWindow.tsx` |
| 오른쪽 도크 | AI 에이전트(Ctrl+K): 장면 만들기·점검·설정 바꾸기(해상도·FPS·비트레이트·인코더·녹화·가로/세로·전역 단축키)·자동 최적화·끊김 진단·후원 장면 규칙, 늘 계획 카드 → 승인 → 되돌리기 | `src/studio/Dock.tsx`, `src/studio/AgentPanel.tsx`, `src/studio/agent.ts`, `src/studio/agentSettings.ts`(말 → 바꿀 설정) |
| 아이콘 · 버튼 | 자체 아이콘 129종과 버튼 상태(기본·올림·누름·켜짐·사용 불가) | `src/icons/*`, `src/components/controls.css` |
| 창 틀 | 제목줄 · 위쪽 메뉴 · 상태 줄 | `src/studio/shell/Shell.tsx` |
| 맨 위 메뉴 | 제목줄의 파일 · 편집 · 보기 등 8개 메뉴 (이미 있는 동작을 부름) | `src/studio/shell/MenuBar.tsx` |
| 설정 내보내기 · 가져오기 | [파일] 메뉴 · 설정 › 일반. 우리 설정 파일, OBS 프로필 폴더, OBS 장면 모음 | `src/studio/SettingsFileWindow.tsx`, `src/studio/settingsFile.ts`, `src/studio/obsProfile.ts` |
| 시작 안내 | 처음 켤 때: 투네이션 로그인 → 장면 고르기 → 스트림 키 | `src/studio/Onboarding.tsx` |
| 필터 | 소스(크로마키·색 보정 등) · 믹서 채널(잡음 제거·노이즈 게이트·컴프레서 등) | `src/studio/FiltersWindow.tsx`, `src/studio/filters.ts` |
| 장면 전환 효과 | 장면 칸 위 전환 버튼 · 스튜디오 모드 [전환] 아래 이름 | `src/studio/TransitionWindow.tsx`, `src/studio/transitions.ts` |
| 장면 컬렉션 · OBS 장면 가져오기 | 장면 칸 제목 [장면 · 컬렉션 이름 ▾] | `src/studio/CollectionsWindow.tsx`, `src/studio/obsImport.ts` |
| 오디오 채널 설정 | 믹서 [+] (입력·출력 장치, 프로그램 소리, 위젯 소리) · 채널 이름/⚙ | `src/studio/ChannelWindow.tsx` |
| 변형 편집 (Ctrl+E) | 위치·크기(픽셀) · 회전 · 뒤집기 · 자르기 | `src/studio/TransformWindow.tsx`, `src/studio/transform.ts` |
| 소스 오른쪽 클릭 메뉴 · 삭제 확인 | 소스 목록·미리보기에서 | `src/studio/editor/SourceMenu.tsx` |
| 다중 송출(함께 송출) · 세로 송출 | 설정 > 송출 > 함께 송출 · 편집기 [다중 송출] 기능 창 · 라이브 하기 창 · 상태 줄 [다중 송출 n/m] | `src/studio/streamTargets.ts`, `src/studio/streamKey.ts`, `electron/obsEngine.ts` |
| 통계 창 · 자동 최적화 | 상태 줄 성능 버튼 · 설정 > 출력 > 자동으로 맞추기. 끊김 원인 3가지(그리기·압축·인터넷)와 고치는 법, 이 PC에 맞는 송출 설정 추천 | `src/studio/StatsWindow.tsx`, `src/studio/engineSpec.ts`(`optimizeToSettings`·`estimateSettings`) |
| 후원 장면 전환 | 설정 > 후원 장면 전환: 「이런 후원이 오면 이 장면으로 N초」 규칙 (금액·종류, 끝나면 원래 장면으로) | `src/studio/sceneRules.ts`(규칙·계산), `src/studio/donationScenes.ts`(실행) |
| 단축키 | 설정 > 단축키에서 키 바꾸기·전역 단축키 | `src/studio/hotkeys.ts`(목록·기본 키), `src/studio/shortcuts.ts`(실행) |

- 오류 기록·꺼짐 대비: `electron/appLog.ts`(<사용자 데이터>/logs), 화면 자동 다시 불러오기·엔진 자동 다시 켜기(`electron/main.ts`, `electron/engineClient.ts`), 화면 오류 안내(`src/components/AppErrorBoundary.tsx`)
- 상태: `src/studio/store.ts` (장면·소스·믹서·송출·배치·위젯 설정, 이 PC에 저장 / 스트림 키는 여기 말고 윈도우 보안 저장소에 암호화: `electron/streamKey.ts`)
- 투네이션 데이터(로그인·후원): 리모컨의 데이터 계층을 그대로 씀 (`src/api/*`, `src/state/*`, `electron/toonaServer.ts`)
- 설치형은 투네이션 서버(기본: 개발 서버 dev.toon.at)에 로그인하고, 설정 > 투네이션 연동에서 「예시 데이터로 체험」으로 바꿀 수 있습니다. 웹(개발용)은 예시 데이터로 뜹니다.

## 명령어

```bash
npm install
npm run dev            # 웹으로 화면 보기 (예시 데이터)
npm run dev:desktop    # Electron으로 실행
npm run typecheck      # 타입 검사 (앱 + electron)
npm test               # vitest
npm run build:desktop  # 웹 빌드 + electron 번들
npm run dist:win       # Windows 설치 파일 (release/)
```

## 배포

`package.json`의 `version`을 올려 푸시하면 GitHub Actions(`.github/workflows/release.yml`)가 Windows 설치 파일을 만들어 릴리스 `v<버전>`에 올립니다.
버전을 올릴 때 `.github/release-notes.md`에 한 줄을 더합니다.

## 라이선스

GPL-2.0 이상 (OBS Studio · obs-studio-node를 쓰므로 OBS 라이선스를 따릅니다).
