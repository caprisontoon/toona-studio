# CLAUDE.md

투네이션 스튜디오: 투네이션 방송 프로그램 (Electron 43 · Vite 6 · React 19 · TypeScript · Tailwind 3).
자세한 배경은 `docs/studio/투나스튜디오-인수인계.md`, 화면·파일 구성은 `README.md`.

## 작업 규칙

- 답변·커밋 메시지·코드 주석은 **한국어**. 사용자는 기획자이므로 쉽게 설명한다.
- "대답만 해줘"면 작업하지 않고 답만 한다.
- 작업 브랜치에서 작업하고 푸시한다. main 병합은 사용자가 "병합해줘"라고 할 때만 (PR → merge commit, 제목 끝 ` (#번호)`).
- 릴리스: `package.json`(1곳) · `package-lock.json`(2곳) version을 올리고 `.github/release-notes.md`에 한 줄 → 푸시하면 release 워크플로가 설치 파일을 올린다.
- 확인: `npm run typecheck`, `npx vitest run`, `npm run build && npm run build:electron`, 화면은 Playwright `_electron` + `xvfb-run -s "-screen 0 1920x1080x24"` 스크린샷.
- **보안**: 스트림 키·알림창 해시·세션 토큰 같은 비밀값을 채팅·로그·커밋에 남기지 않는다. 스트림 키는 localStorage에 저장하지 않는다 (기억하기는 `electron/streamKey.ts`가 safeStorage로 암호화, 키는 렌더러로 돌려주지 않음).
- UI에 다른 회사(OBS 기반 방송 프로그램 등)의 로고·이름·브랜드 아이콘을 쓰지 않는다. 배치만 참고한다.

## 구조 요점

- 창은 하나다 (리모컨처럼 leader/follower 창 없음). 설정·위젯 설정·소스 추가·라이브 하기는 `ChildWindow`(`src/studio/Window.tsx`)로 띄우는 안쪽 창.
- 위쪽 메뉴 페이지는 `studioStore.page`(`editor` | `layout` | `widgets`), 안쪽 창은 `settingsTab` · `widgetEditor` · `addSource` · `sourceEditor` · `filterEditor` · `transformEditor` · `channelEditor` · `transitionOpen` · `collectionsOpen` · `goLiveOpen`.
- 편집기는 기능 창(OBS 독) 타일 배치다 (`src/studio/dock/`, 리모컨 `src/layout/grid.ts`·`splitTree.ts`·`Canvas.tsx`에서 옮김). 기능 창 목록은 `dock/panels.tsx`(`PanelId` 8종, 미리보기는 닫을 수 없음), 배치는 `studioStore.panels`(0~1 비율 사각형, 화면을 빈틈없이 덮음) · `panelsLocked` · `placingPanel`(추가 중). 엔진 미리보기는 네이티브 창이라 끌기 표시·놓을 곳 화살표에는 `data-floating`을 붙여 그 위에서는 엔진 화면을 숨긴다. 화면 전체를 덮는 창(확인 창·업데이트 알림·안쪽 창)은 `data-modal`을 붙인다 (`Display.tsx` `FLOATING_SELECTOR`, 빠뜨리면 창이 엔진 화면 뒤에 숨어 아무것도 못 누른다). 예전 4칸 배치(`layout`)는 `legacyLayoutTiles`로 옮긴다.
- 장면 컬렉션: 지금 컬렉션의 장면은 `scenes`, 나머지는 `collectionData[id]`. 믹서·위젯 설정·전환 효과는 공용. OBS 장면 가져오기는 `src/studio/obsImport.ts`(순수 함수, 투네이션 위젯 주소는 위젯으로 바꾸고 주소는 버림).
- 믹서 채널 종류(`ChannelKind`): mic · desktop(고정) / input · output · app(OBS 출력 칸 2·4~8, 최대 6개) / alert(위젯 브라우저 소스 소리 크기). 채널마다 `monitor`·`syncMs`·`tracks`(2~6, 1번 전체 소리는 늘) → 엔진 `monitoringType`·`syncOffset`·`audioMixers`. 트랙 나누기 녹화(`record.trackSplit`)는 AdvancedRecording(mixer = 채널 트랙 합).
- 소스 다듬기(`src/studio/transform.ts`, `StudioSource.xf`): x·y·w·h는 회전 전 상자, 회전은 상자 가운데 기준(OBS alignment 0), 자르기는 원본 비율로 저장해 엔진이 픽셀로 바꾼다.
- 필터(`src/studio/filters.ts`)는 OBS 설정 키·단위 그대로 저장한다 → 엔진에 그대로 넘기고 OBS 장면 가져오기도 그대로 옮긴다.
- 위젯 설정은 계정 단위(`widgetSettings[kind]`): 같은 종류 위젯 소스는 모두 같은 설정. 지금은 이 PC에 저장, 서버 API가 열리면 계정에 저장.
- 위젯 종류(`WidgetKind`, 18종)는 투네이션 크리에이터 페이지 위젯 메뉴와 같다 (`src/studio/widgets/catalog.ts`에 설명·설정 칸). 룰렛·영상 후원은 통합 알림창의 알림 종류, 노래방은 없어진 서비스라 넣지 않는다. 종류를 바꾸면 `migrateWidgetSources`(store.ts)로 저장된 장면을 옮긴다.
- 방송 엔진은 obs-studio-node 0.27.41(Electron 43.7.6용, `electron/obsEngine.ts`). 미리보기 선택 표시는 OBS 방식(올림 파랑·선택 빨강+손잡이 8개+회전+거리 px, `editor/selectionDraw.ts`·`boxMath.ts`, 붙기·회전 규칙은 OBS 기본값). 엔진 미리보기는 네이티브 창이라 웹 화면을 가리므로 같은 그림을 그 위 투명한 창(`electron/selectionOverlay.ts`)에 그린다 (엔진도 테두리를 그릴 수 있지만 OSN 0.27.41은 색을 못 바꿔 초록이라 drawUI는 끔). 끌 때 엔진은 밀린 장면 중 마지막 것만, 바뀐 속성만 OBS에 보낸다. 엔진은 utilityProcess(`engineHost.ts`)에서 돌고 메인은 `engineClient.ts`로 부른다 (OSN을 메인 프로세스에서 직접 부르면 미리보기 닫을 때 멈춤). 화면은 장면 모습을 통째로 보내고 엔진이 차이만 OBS에 반영한다. 위젯·텍스트는 `electron/overlay.ts` 위젯 화면을 브라우저 소스로. 웹(vite)에는 엔진이 없어 송출·녹화는 흉내. Electron 버전을 올리면 OSN도 같이 올린다. 자세히: `docs/studio/방송엔진-OBS.md`
- 오류 대비: 오류 기록은 `electron/appLog.ts`(<사용자 데이터>/logs, 비밀값은 가려서 적음, 설정 › 프로그램 정보 › [오류 기록 폴더 열기]). 화면이 죽으면 다시 불러오고(5분에 3번까지), 엔진이 죽으면 다시 켜서 마지막 장면을 다시 보낸다(`engineClient.ts`). React 오류는 `AppErrorBoundary`(화면 전체)·`WidgetGuard`(위젯 하나)가 막는다. 덤프 파일은 crashReporter로 이 PC에만 남긴다. 켤 때 `running.json`을 남기고 정상 종료 때 지워서, 남아 있으면 지난번 비정상 종료를 기록한다(덤프가 있으면 충돌, 없으면 밖에서 강제 종료). 엔진의 console.warn·error·info(끄기 단계)도 기록 파일로 간다. 튕긴 뒤 방송 이어가기: 방송을 시작하면 송출 정보(키 포함)를 `electron/liveResume.ts`가 safeStorage로 암호화해 두고, 정상으로 끝나면(종료·연결 실패·정상 종료·윈도우 종료) 지운다. 엔진이 멈췄거나 프로그램이 갑자기 꺼졌으면 엔진이 준비될 때 "방송을 이어갈까요?"를 묻고 같은 설정·원래 시작 시각으로 다시 보낸다 (화면엔 요약만, 12시간 지나면 버림).
- 업데이트: `electron/updater.ts`가 받은 뒤 엔진·보조 창을 먼저 끄고, 설치 폴더 밖 PowerShell 도우미(`updateHelper.ts`)가 프로그램이 끝나길 기다려 조용히 설치한 다음 성공·실패와 관계없이 다시 켠다(단계는 기록 파일의 `[update]` 줄). 다음 실행 때 버전이 그대로면 "지난번 업데이트를 마치지 못함"으로 다시 알린다. `build/installer.nsh`는 electron-builder의 '켜진 앱 끄기'를 고친 것 — 기본은 설치 폴더 경로로 *시작하는* 프로세스를 모두 꺼서 리모컨(`Programs\TOONA`) 설치가 스튜디오(`Programs\ToonationStudio`)를 껐다. 리모컨 저장소에도 같은 파일이 있다.
- 녹화 설정은 `studioStore.record`(`normalizeRecord`, engineSpec.ts). 리플레이 버퍼는 시작하지 않은 SimpleRecording·SimpleStreaming을 붙인 SimpleReplayBuffer, 가상 카메라는 `OBS_service_*VirtualCam`(처음엔 설치, 관리자 확인). OSN 0.27.41에는 녹화 일시정지가 없어 파일 나누기로 대신한다.
- 소스 그룹은 화면 쪽 묶음이다 (`StudioSource.group` + `Scene.groups`, `normalizeGroups`로 같은 그룹을 붙여 둔다). 엔진에는 그룹 없이 평평하게 보낸다. 장면 안에 장면은 `kind: 'scene'`(`options.scene`) → 엔진이 그 장면의 `scene.source`를 넣는다 (화면은 `canNestScene`, 엔진은 `acceptedNesting`으로 서로 넣기 막음). 프로젝터는 `electron/projector.ts` 창 위에 엔진 화면 `proj-N`.
- 가로/세로 모드(`dualOutput`)와 스튜디오 모드는 동시에 켤 수 없다 (스트림랩스와 같음, `src/studio/modes.ts` `requestDualOutput`·`requestStudioMode`로만 바꾼다). 방송·녹화·리플레이 버퍼·가상 카메라 중엔 가로/세로 모드를 못 바꾸고(프리즘 라이브와 같음), 컬렉션을 바꾸면 스튜디오 모드를 끈다. 근거: `docs/studio/설치파일-분석.md` §4
- 스튜디오 모드 장면 전환은 OBS와 같다 (규칙 `src/studio/studioMode.ts` 순수 함수, 화면 `editor/StudioControls.tsx`): [화면 전환]·⋮(장면 복제·전환 후 장면 바꾸기, 기본 켬)·빠른 화면 전환(`quickTransitions`, 그 전환에만 `transitionRun`)·검정 화면으로 페이드(`programBlack`)·T바(`tbar`, 끝 10% 마치기·처음 10% 취소). 장면 복제는 `programCopy`(전환한 순간의 장면 객체를 붙잡아 둠) → 엔진에는 `__program__:번호` 복사본 장면(`copyOf`, 원래 장면의 입력을 같이 쓰고 배치만 따로, 바뀐 이전 복사본은 전환 뒤에 지움). OSN 0.27.41엔 손으로 전환이 없어 T바는 방송 장면 위에 편집 장면을 불투명도 필터로 겹친 임시 장면(페이드처럼 보임). 방송 장면을 바로 바꿀 땐 `setProgramScene`(후원 장면 전환·에이전트), 스튜디오 모드를 끄면 프로그램 장면이 남는다.
- 가로/세로 모드·함께 송출: 엔진이 세로 화면(`vvideo`)을 따로 만들고 같은 입력을 세로 항목(`Tracked.vitem`, `item.video`)으로 한 번 더 넣는다 (`planVertical`). 함께 송출 대상은 `stream.targets`(`streamTargets.ts`, 키는 저장 안 함 → `streamKey.ts`의 `targetKeys`·대상별 암호화 파일), 엔진은 대상마다 출력 하나 + `target` 알림. 자세히: `docs/studio/방송엔진-OBS.md` 방송 시작 전 검사는 `goLiveCheck`(가로/세로 모드인데 세로 대상이 없으면 막음, 여러 곳일 때 소프트웨어 인코더·올리는 양 경고). 기본 송출이 실패해도 함께 송출은 계속하고 모두 끊겨야 방송이 끝난다(엔진 `recomputeStream`, 함께 송출이 있으면 기본 송출도 `target` 'main'으로 알림).
- 단축키: 동작 목록·기본 키·키 이름은 `src/studio/hotkeys.ts`(순수 함수), 실행은 `shortcuts.ts`, 바꾼 키는 `studioStore.hotkeys`(동작 id → 키, '' = 없음). 전역 단축키(`globalHotkeys`)는 메인 프로세스 `globalShortcut`으로, Ctrl·Alt 조합·F키·숫자패드만 등록한다 (글자 키 하나는 다른 프로그램 타자를 막음). 편집 키(Ctrl+D·E, Delete, F2, 방향키)는 고정.
- 화면 언어(설정 › 일반 › 언어, `settings.language`: ko·en·ja·zh-TW·zh-CN, `src/i18n`): 문구는 코드에 한국어로 쓰고, JSX를 만들 때 바꾼다 (vite `jsxImportSource: '@toona-i18n'` → `src/i18n/jsx-runtime.ts`: 글자 자식, 글자+값 자식(이어 붙여 `{0}` 무늬로), HTML 요소의 title·placeholder·aria-label·alt). 번역표는 `src/i18n/locales/<언어>.json`(한국어 → 번역, 없으면 한국어 그대로, 통째로 없으면 · / › : 괄호로 나눠 조각마다). 사용자가 쓴 장면 이름·후원 메시지는 바꾸지 않는다. 언어를 바꾸면 표를 불러와 화면을 다시 그린다(저장된 상태는 그대로). **화면 문구를 새로 쓰거나 고치면** `node scripts/i18n-extract.cjs`로 빠진 문구를 보고 4개 언어 파일에 넣는다. 위젯 문구 속 `{닉네임}`·`{금액}`은 위젯이 채우는 자리라 번역하지 않는다.
- 통계 창·자동 최적화(`src/studio/StatsWindow.tsx`): 엔진 `stats`에 끊김 원인(그리기 `renderLagged`·압축 `encodeSkipped`·인터넷 `dropped`)과 출력별 수치, 기록은 `engineStore.detail`·`history`(웹 흉내 송출도 `recordStats`로). 자동 최적화는 엔진 `optimize`(OSN `AutoOptimizer`, 안 되면 `estimateSettings` 추정) → `optimizeToSettings`로 설정 칸 값, 적용은 사용자가 누를 때만. 방송 중 끊김 알림은 `dropWatch.ts`(1초 사이 늘어난 수로 1% 경고·5% 오류, FPS 95%·80%, 10번 중 3번, 같은 등급 60초 쉼): 경고는 기록만, 오류는 원인·해결법 알림 카드 + [자동 최적화].
- 후원 장면 전환: 규칙 `studioStore.sceneRules`(`sceneRules.ts` 순수 함수: `matchRule` 금액 기준 큰 규칙, `nextRun`·`returnScene`), 실행 `donationScenes.ts`(새 후원 = `dataStore.donations`에 새로 생긴 1분 안 항목, 스튜디오 모드면 programSceneId만, 사용자가 장면을 바꾸면 돌아가지 않음).
- AI 에이전트(`agent.ts`)는 아직 정해진 말만 알아듣는 목업. 바꾸는 일은 모두 계획 카드 → 승인 → 되돌리기. 설정 대행은 `agentSettings.ts`(`planSettings` 말 → `SettingsPatch`, `streamChanges`, `diagnose`), 실제 AI로 바꿀 때 이 함수들이 도구가 된다.
- **OBS·스트림랩스 설치 파일 분석 결과는 `docs/studio/설치파일-분석.md`** (엔진 미리보기 그리기 조건, `OBS_content_*` 인자, 스트림랩스·OBS 편집 규칙, 분석 방법·`scripts/re/`). 미리보기·엔진 기능을 만들 때 먼저 본다.
- **프리즘 라이브 스튜디오 소스 분석은 `docs/studio/프리즘라이브-분석.md`** (가로/세로·스튜디오 모드 대조, 방송 시작 검사, 끊김 경고 수치, 초보자 기능, 안정성). GPL이라 코드는 옮기지 않고 규칙·흐름만 참고한다.
- 엔진 확인은 윈도우 CI `engine-test` 워크플로(방송 화면 PNG·녹화 MP4를 아티팩트로 남김).
