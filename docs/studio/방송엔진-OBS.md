# 투네이션 스튜디오 방송 엔진 (OBS) — 0.2.7

설치형 투네이션 스튜디오(Windows)에서 실제로 화면을 캡처하고 송출·녹화한다.
엔진은 OBS Studio의 엔진(libobs)을 Electron에서 쓰게 해 주는 **obs-studio-node(OSN)** 를 쓴다.

- 버전 고정: **OSN 0.27.41** (Electron **43.7.6**용, libobs 32.1.1). 앱의 Electron 버전을 올리면 그 버전용 OSN으로 함께 올려야 한다.
- 라이선스: GPL-2.0 (OBS Studio, obs-studio-node). 앱도 GPL-2.0 이상. 설정 › 프로그램 정보에 표시.
- 웹 화면(개발용 vite)에는 엔진이 없어 [라이브 하기]·녹화는 예전처럼 흉내만 낸다.

## 구조

```
화면(렌더러)            메인 프로세스                엔진 프로세스(utilityProcess)        OBS (obs64.exe)
src/studio/engine.ts ─▶ electron/engineClient.ts ─▶ electron/engineHost.ts           ◀─IPC(OSN)─▶ 장면·입력·출력
 장면 모습(30ms 모아)     메시지 전달·응답 기다림       electron/obsEngine.ts
src/studio/agent.ts  ─▶  송출·녹화 시작/멈춤           바뀐 것만 OBS에 고침
                     ◀── 상태·송출·녹화·성능(1초)·소리 미터(10Hz) ◀──
위젯 데이터 ─▶ electron/overlay.ts (127.0.0.1 위젯 화면 서버, 메인 프로세스) ◀── OBS 브라우저 소스
```

- **엔진은 별도 프로세스**(Electron `utilityProcess`)에서 돈다. OSN 호출은 동기라서, 창을 가진 메인 프로세스에서 부르면
  미리보기 창을 닫을 때 OBS와 창이 서로 기다리다 앱이 멈춘다(윈도우 서버 시험에서 확인). 별도 프로세스면 창은 멈추지 않는다.
- 엔진 프로세스가 죽으면 상태를 오류로 바꾸고 송출·녹화를 꺼진 상태로 알린다. 앱을 끌 때는 정리를 최대 4초 기다리고 넘으면 끊는다.

- 우리 쪽 상태(`studioStore`)가 기준이다. 엔진에는 "지금 모습"(`EngineSnapshot`)을 통째로 보내고, 엔진이 차이만 OBS에 반영한다.
  OBS 안 이름은 `toona-scene:<장면 id>`, `toona-src:<소스 id>`.
- 좌표: OBS 기준 화면은 1920×1080. 우리 좌표(0~1)에 곱한다. 송출 크기(설정 › 비디오)는 따로 줄인다.
- 장면 항목 기준점은 **상자 가운데**(alignment 0)다. 위치 = 상자 가운데. 그래서 회전(`rotation`)·뒤집기(배율 부호)를 해도 상자가 제자리에 있다.
- 자르기(`StudioSource.xf.crop`)는 원본 비율(0~0.9)로 저장하고, 엔진이 원본 크기(`input.width/height`)를 알면 픽셀로 바꿔 `item.crop`에 넣는다.
  캡처처럼 원본 크기가 늦게 정해지면 1초마다 다시 맞춘다.
- 소스 → OBS 입력 규칙은 `src/studio/engineSpec.ts`(`planInput`, `planTransform`)에 순수 함수로 두고 시험한다.

| 우리 소스 | OBS 입력 | 크기 |
|---|---|---|
| 화면 캡처 | `monitor_capture` (모니터 고르기, 커서 포함) | 칸 안에 비율 유지 |
| 창 캡처 | `window_capture` | 칸 안에 비율 유지 |
| 게임 캡처 | `game_capture` (기본: 전체 화면 게임 자동) | 칸 안에 비율 유지 |
| 웹캠 | `dshow_input` | 칸 안에 비율 유지 |
| 이미지 | `image_source` (파일 고르기) | 칸 안에 비율 유지 |
| 미디어 (동영상·음악) | `ffmpeg_source` (파일 고르기, 반복 재생, 보일 때마다 처음부터, 하드웨어 디코딩) | 칸 안에 비율 유지 |
| 단색 | `color_source_v3` (색, 칸 크기) | 칸 크기 그대로 |
| 브라우저 | `browser_source` (주소) | 칸 안에 비율 유지 |
| 텍스트 · 투네이션 위젯 | `browser_source` (위젯 화면 서버) | 칸 크기 그대로 |
| 데스크톱 소리 / 마이크 | `wasapi_output_capture` (채널 1) / `wasapi_input_capture` (채널 3) | — |

## 장면 전환 (src/studio/transitions.ts)

| 우리 전환 | OBS | 설정 |
|---|---|---|
| 컷 · 페이드 | `cut_transition` · `fade_transition` | 시간(페이드) |
| 색으로 페이드 | `fade_to_color_transition` | `color`, `switch_point` 50 |
| 밀어 덮기 · 밀어내기 | `swipe_transition` · `slide_transition` | `direction` (left/right/up/down) |
| 스팅어 (영상) | `obs_stinger_transition` | `path`, `transition_point_type` 0(시간), `transition_point`(ms). 영상이 없으면 페이드 |

- 전환은 OBS 출력 칸 0에 꽂는다. 종류가 같으면 설정만 고치고, 다르면 새로 만들어 지금 방송 장면을 넣은 뒤 바꿔 끼우고 예전 것을 정리한다.
- 방송 장면이 바뀌면 `transition.start(시간, 장면)`.

## 장면 컬렉션 · OBS 장면 가져오기

- 컬렉션 = 장면 묶음 (`studioStore.collections`, 지금 컬렉션 장면은 `scenes`, 나머지는 `collectionData`). 믹서·위젯 설정·전환 효과는 모든 컬렉션이 같이 쓴다.
- 컬렉션을 바꾸면 엔진에는 장면이 통째로 바뀐 모습이 간다. 엔진은 새 장면을 만들고 → 방송 장면을 바꾸고(전환 효과로) → 없어진 장면을 정리한다 (방송 중인 장면을 먼저 지우지 않게).
- OBS 가져오기 (`src/studio/obsImport.ts`, 순수 함수 · 시험 `obsImport.test.ts`): `%APPDATA%\obs-studio\basic\scenes\*.json`
  - 화면 크기(캔버스)는 파일에 없어서 사용자가 고른다 (1920×1080 기본).
  - 소스 종류: monitor/game/window capture, dshow_input, image, ffmpeg/vlc, color, text(gdiplus·ft2), browser. 투네이션 위젯 주소(toon.at)는 위젯 종류로 바꾸고 **주소(알림창 비밀 값)는 옮기지 않는다**.
  - 위치: OBS 기준점(align 비트)·배율·bounds·회전(기준점 둘레) → 우리 상자(회전 전 상자 + 가운데 기준 회전). 음수 배율 = 뒤집기. 자르기는 원래 크기를 알 때만 비율로.
  - 원래 크기를 모르는 소스(이미지·크기 고정 없는 텍스트)는 크기를 짐작하고 경고한다.
  - 필터: `filterTypeFromObs`로 아는 것만 OBS 설정 그대로, 모르는 필터는 경고.
  - 오디오: 데스크톱 소리 1 → 데스크톱 소리, 마이크/보조 1 → 마이크 (볼륨·음소거·장치·필터), 장면 안 소리·나머지 전역 장치 → 추가 채널(최대 6). 볼륨은 OBS 배율 → IEC 페이더 눈금.
  - 전환 효과: `current_transition` 이름으로 찾아 종류·방향·시간. 모르는 전환은 페이드.
  - 아직 못 옮김: 장면 안 장면, 그룹 (경고로 알려 준다).

## 오디오 채널 (믹서)

| 믹서 채널 | OBS | 출력 칸 |
|---|---|---|
| 데스크톱 소리 · 마이크 (고정) | `wasapi_output_capture` · `wasapi_input_capture` | 1 · 3 |
| 마이크·입력 장치 · 스피커·출력 장치 (추가) | `wasapi_input_capture` · `wasapi_output_capture` (`device_id`) | 2, 4~8 중 빈 칸 (최대 6개) |
| 프로그램 소리 (추가) | `wasapi_process_output_capture` (`window` = 창 제목:클래스:실행 파일, 윈도우 10 2004 이상) | 〃 |
| 위젯 소리 | 따로 없음 — 위젯 화면 브라우저 소스(텍스트·투네이션 위젯)마다 볼륨 조절기(fader)를 붙여 배율 (볼륨/100)² 로 | — |

- 프로그램을 아직 안 고른 프로그램 소리 채널은 OBS에 만들지 않는다. 채널을 지우면 출력 칸을 비우고 입력을 정리한다.
- 소리 미터는 입력 이름 `toona-audio:<채널 id>`로 받는다.

## 필터 (src/studio/filters.ts)

- 소스와 믹서 채널(마이크·데스크톱 소리)에 OBS 필터를 건다. 값은 **OBS 설정 키·단위 그대로** 저장해 엔진에 그대로 넘긴다.
- 엔진은 소스마다 필터를 `toona-filter:<주인>:<필터 id>` 이름으로 만들고, 값이 바뀐 것만 고치고, 켜짐·순서(목록 위부터 적용)·삭제를 맞춘다.
- 편집 화면(가벼운 미리보기)은 색 보정만 CSS로 비슷하게 보여 준다. 크로마키 등은 실제 화면(OBS)에서만 보인다.

| 우리 필터 | OBS 필터 id |
|---|---|
| 크로마키 · 색 키 · 색 보정 · 선명하게 · 흐르기 | `chroma_key_filter_v2` · `color_key_filter_v2` · `color_filter_v2` · `sharpness_filter_v2` · `scroll_filter` |
| 잡음 제거(AI=rnnoise / 가벼운=speex) · 노이즈 게이트 · 컴프레서 · 볼륨 키우기 · 리미터 | `noise_suppress_filter_v2` · `noise_gate_filter` · `compressor_filter` · `gain_filter` · `limiter_filter` |

## 위젯 화면 (electron/overlay.ts, src/overlay/OverlayApp.tsx)

- 메인 프로세스가 **이 PC 안에서만**(127.0.0.1, 빈 포트) 작은 서버를 연다. 앱 화면 파일(`dist/`)을 주고, 웹소켓(`/overlay-ws`)으로 위젯 데이터를 나눠 준다.
- 브라우저 소스 주소: `http://127.0.0.1:<포트>/index.html?ws=<포트>#/overlay?source=<소스 id>`
- 위젯 화면은 미리보기와 **같은 React 위젯**(`SourceView`)을 1920×1080 기준으로 그린다 → 미리보기와 방송 모양이 같다.
- 보안: Host가 `127.0.0.1:<포트>`/`localhost:<포트>`인 요청만 받는다(DNS 리바인딩 방지). GET/HEAD만, `dist/` 밖 경로는 거절.

## 미리보기 (실제 화면)

- 엔진이 준비되면 미리보기 칸 위에 OBS가 그린 실제 화면(네이티브 창)을 겹친다. 클릭은 아래 편집 화면이 받는다(선택·이동·크기).
- 선택 표시는 OBS 미리보기와 같다: 마우스를 올린 소스는 파란 테두리, 선택한 소스는 빨간 테두리 + 손잡이 8개 + 위쪽 회전 손잡이 + 캔버스 네 변까지 거리 선(`N px`, 캔버스 1920×1080 기준). 그림은 `src/studio/editor/selectionDraw.ts`(SVG), 계산은 `boxMath.ts`(모서리 = 비율 유지·Shift 자유, 변 = 한쪽만, 회전 = Shift 15도씩, 옮기기 = 가장자리·가운데 10px 안이면 붙음·Ctrl 안 붙음).
- 이 그림을 OBS가 아니라 **실제 화면 위 투명한 창**(`electron/selectionOverlay.ts`)에도 그린다. 웹 화면에 그린 표시는 네이티브 창에 가려지기 때문. 화면(`Display.tsx` `useEngineSelection`)이 칸 위치와 그림 값을 `engine:selection`으로 보내고, 창은 마우스를 통과시킨다(주인 창이 본 창이라 늘 위). OBS 쪽 표시(`setShouldDrawUI`)는 꺼 둔다. 스튜디오 모드면 왼쪽(편집)은 편집 장면, 오른쪽은 방송 장면.
- 끌기 속도: 화면은 마우스 움직임을 한 프레임에 한 번만 반영하고, 엔진으로 보내는 장면은 16ms마다(미루지 않음) 보낸다. 엔진 프로세스는 밀린 장면 맞추기 중 마지막 것만 하고(`engineHost.ts`), 위치·크기·회전처럼 바뀐 속성만 OBS에 보낸다(`applyTransform`). 믹서는 바뀌었을 때만, 자르기 없는 소스는 원본 크기를 묻지 않는다.
- 메뉴·창·알림이 미리보기 위에 뜨면 실제 화면과 선택 테두리 창을 잠깐 숨긴다(네이티브 창은 항상 위에 그려지기 때문).
- 설정 › 비디오 › 미리보기에서 **편집 화면**으로 바꾸면 OBS 화면 대신 가벼운 편집 화면만 보인다.

## 송출 · 녹화

- 송출: 설정 › 송출의 서버 주소 + 스트림 키로 RTMP(`rtmp_custom`). 스트림 키는 기록에 남기지 않는다.
- 스트림 키 기억하기(기본 켜짐, `electron/streamKey.ts`): 메인 프로세스가 윈도우 보안 저장소(DPAPI, `safeStorage`)로 암호화해 `사용자 폴더/stream-key.bin`에 둔다.
  화면에는 "저장됨" 여부만 오고 키는 오지 않는다. 송출할 때 입력한 키가 없으면 메인 프로세스가 저장된 키를 꺼내 엔진에 넘긴다.
  암호화를 못 쓰는 PC면 저장하지 않는다(평문으로 남기지 않음). localStorage에는 절대 넣지 않는다.
- 인코더(설정 › 출력): 자동 = 인텔 QuickSync → NVIDIA NVENC → AMD AMF → 소프트웨어(x264). CBR, 키프레임 2초.
- 끊기면 5초 뒤 다시 연결(최대 20번), 네트워크가 느리면 비트레이트 자동 조절.
- 녹화: MP4, `동영상/투네이션 스튜디오` 폴더. 끝나면 파일이 있는 폴더를 연다.
- 송출·녹화 중에는 송출 해상도·fps를 바꾸지 않는다(끝난 뒤 적용).
- 최근 1분 사이 끊긴 프레임이 50개 넘게 늘면 AI 에이전트가 비트레이트 낮추기를 제안한다.

## 엔진 파일과 설치 파일

- `npm run fetch:osn` (`scripts/fetch-osn.mjs`): 스트림랩스가 공개 배포하는 OSN 윈도우 빌드를 `vendor/obs-studio-node`에 받는다(저장소에는 넣지 않음).
- electron-builder가 이 폴더를 설치 파일의 `resources/obs-studio-node`로 넣는다(`package.json` › `build.extraResources`). release 워크플로가 `dist:win` 전에 받는다.
- 엔진 폴더 찾는 순서(메인 프로세스가 후보를 넘김): 환경 변수 `TOONA_OSN_DIR` → 설치본 `resources/obs-studio-node` → 개발 실행 `vendor/obs-studio-node`.
- 엔진을 못 켜면(윈도우가 아님, 파일 없음, 초기화 실패) 설정 › 출력·프로그램 정보에 이유가 보이고, [라이브 하기]·녹화는 오류 알림을 띄운다(흉내 내지 않음).

## 자동 시험 (engine-test 워크플로)

윈도우 서버(GitHub Actions `windows-latest`)에서 `scripts/engine-smoke.ts`를 Electron으로 실행한다. 실제 앱과 같이 엔진 프로세스를 띄워 메시지로 부린다.

1. 위젯 화면 서버와 엔진 켜기 (`ready` 상태와 인코더 목록 확인)
2. 장면 구성: 텍스트 · 후원 목표 위젯 · 이미지 · 화면 캡처, 두 번째 장면, 믹서
   - 전환 효과: 밀어내기 0.4초 → 방향만 바꾸기(설정만 고침) → 영상 없는 스팅어(페이드로)
   - 새 소스: 단색(칸 크기)·미디어(시험용 WAV 파일) / 오디오: 추가 입력 장치(출력 칸 2), 고르지 않은 프로그램 소리(만들지 않음), 위젯 소리 50%(위젯 배율 0.25), 채널 지우기
   - 다듬기: 두 번째 이미지에 90° 회전·좌우 뒤집기·왼쪽 30% 자르기 → OBS 항목의 실제 각도·배율·가운데 위치·자르기 픽셀 확인
   - 필터: 이미지에 색 보정(흑백)·꺼진 크로마키, 마이크에 잡음 제거·노이즈 게이트·컴프레서 → OBS에 실제로 걸린 이름·순서·켜짐 확인, 순서 바꾸기·삭제 반영 확인
   - 장면 컬렉션 바꾸기: 장면을 통째로 바꿨다가 되돌리기 → 새 장면이 생기고 예전 장면이 정리되는지 확인
3. 미리보기 화면 만들기, 방송 화면 PNG 캡처 → 장면 고친 뒤 다시 캡처
4. 장치 목록(모니터·웹캠·창·마이크·스피커)
5. 녹화 5초 → MP4 파일 크기 확인
6. 없는 서버로 송출 → 오류 문구로 끝나는지 확인
7. 미리보기 숨기기·보이기 반복 뒤에도 엔진이 응답하는지, 엔진 끄기가 4초 안에 끝나는지

결과(log.txt, PNG, 녹화 MP4)는 실행 결과의 `engine-smoke` 아티팩트로 남고, 방송 화면 캡처는 실행 기록에도 작은 JPEG(base64, `IMG-BEGIN` ~ `IMG-END`)로 찍힌다. GPU가 없는 서버라 하드웨어 인코더는 시험하지 못한다.

## 가로/세로 모드 · 함께 송출 (0.4.0)

- 가로/세로 모드를 켜면 엔진이 세로 화면(기준 1080×1920, 송출 크기는 설정 › 비디오 › 세로 화면 해상도)을 하나 더 만든다 (`VideoFactory.create()`).
- 소스 하나 = OBS 입력 하나. 같은 입력을 같은 장면에 항목으로 두 번 넣고, 가로 항목은 `item.video = 가로 화면`, 세로 항목은 `item.video = 세로 화면`. 세로 위치는 화면의 `verticalRect`(소스마다 따로 옮길 수 있음).
  - 세로 전용 소스: 가로 항목을 숨긴다. 가로 전용 소스: 세로 항목을 만들지 않는다. 장면 소스(장면 안에 장면)는 세로 화면에 넣지 않는다.
  - 위젯(브라우저 소스)은 가로 칸 크기로 그리므로 세로 화면에서는 칸 안에 비율을 지켜 맞춘다.
- 함께 송출: 기본 송출 + 대상마다 SimpleStreaming 출력 하나씩(인코더도 따로, 최대 4곳). 세로 대상은 `stream.video = 세로 화면`. 대상마다 상태를 `target` 알림으로 알리고, 하나가 실패해도 나머지는 계속, 기본 송출이 끝나면 모두 끝낸다.
- 대상 스트림 키는 기본 키와 같은 방식(윈도우 보안 저장소, `stream-key-<대상 id>.bin`)으로 기억하고, 화면으로 돌려주지 않는다.
- 방송·녹화 중에는 화면 설정을 바꾸지 않으므로 세로 화면 만들기·없애기도 끝난 뒤에 된다.
- 연결에 실패한 송출은 OBS가 `deactivate` 신호 없이 `stop`만 보낸다 → 3초 뒤에도 남아 있으면 엔진이 직접 정리한다 (안 그러면 '방송 중'으로 남아 해상도·세로 화면 바꾸기가 계속 미뤄짐). 다음 송출 시작 때도 남은 출력을 먼저 정리한다.

## 통계 창 · 자동 최적화 (0.4.1, src/studio/StatsWindow.tsx)

- 엔진이 1초마다 보내는 `stats`에 끊김 원인 세 가지를 나눠 담는다: 그리기 늦음(`Global.laggedFrames / totalFrames`, 장면이 무거움), 압축 늦음(`video.skippedFrames / encodedFrames`, 인코더 과부하), 인터넷 늦음(송출 출력 `droppedFrames / totalFrames`). 메모리·디스크 남은 공간·출력마다(기본 송출·함께 송출 대상) 비트레이트도 같이.
- 통계 창은 그리기·압축은 창을 연 뒤부터 센다([다시 세기]). 1% 넘으면 주의, 5% 넘으면 문제로 보고 고치는 법을 보여 준다. 최근 2분 CPU·비트레이트 그래프는 `engineStore.history`.
- 자동 최적화: `NodeObs.AutoOptimizer.run`(이 PC에서 인코더 성능을 재는 OSN 기능)에 지금 설정을 넘겨 해상도·FPS·비트레이트·인코더 추천을 받는다. 기능이 없거나 실패·90초 넘으면 인코더 종류와 CPU 코어 수로 추정한다(`estimateSettings`, '추정값'으로 표시). 방송·녹화 중에는 하지 않는다.
- 추천값은 설정 칸에 있는 값으로 맞춘다(`optimizeToSettings`: 1080p/720p, 60/30, 비트레이트 500 단위·권장 범위 안). [추천 설정 적용]을 눌러야 바뀐다.
- 여는 곳: 상태 줄 성능(게이지) 버튼 › [통계 창]·[자동 최적화], 설정 › 출력 › [자동으로 맞추기], 단축키 '통계 창 열기'(기본 없음).

## 아직 안 되는 것

- 세로 화면 녹화 (녹화는 가로 화면만)
- 투네이션 계정 연결 방식 송출(지금은 스트림 키 방식만)
- 실제 노트북(하드웨어 인코더·게임 캡처·웹캠)에서의 확인 — 사용자 시험 필요
