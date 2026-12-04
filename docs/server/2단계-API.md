# 서버 연동 2단계 — 기존 앱에서 확인한 API 계약

기존 설치형 리모컨(1.66.0)을 분석해 확인한 내용이다. `{hash}` = 로그인 세션의 알림창 해시.
- 기본 호스트는 서버 주소(toon.at·dev.toon.at)이다. **크루 후원만 통합 API 주소**(api.toon.at, 개발은 devapi.toon.at — 개발 크리에이터 페이지 요청에서 확인)를 쓰고, `Authorization: Bearer <JWT>`가 필요하다.
- 폼 전송은 qs 방식이다.

## 대기 중인 후원

### 퀘스트
- **목록:** `GET /streamer/fetch/quest/list/{hash}` → `quest_active[]`
  - 필드: `quest_id`, `state`, `quest_title`, `bounty`, `duration`(초, 수락 시각부터), `time_created`, `time_accepted`, `extra_quest_account`, `extra_quest_nickname`(없으면 `extra_quest_qname`/`extra_quest_name`), `self_control`(1일 때만 성공 처리 가능), `tier`
  - `state`: 1 대기, 2 취소, 3 수락, 4 거절, 10 성공, 11 실패
- **수락 / 거절:** `POST /streamer/submit/quest/accept|reject/{quest_id}` 폼 `hash`
- **결과:** `POST /streamer/submit/quest/finalize/{quest_id}` 폼 `hash`, `quest_result` = 1 성공 / 0 실패
- **웹소켓:** `{code, info:{…목록 항목과 같은 필드}}`
  - 51 생성, 52 취소, 53 수락, 54 거절, 55 성공, 56 실패, 57·58·59 현상금·시간 변경 → `info.state`로 판단

### 럭키박스
- **목록:** `GET /streamer/fetch/luckybox/list/{hash}` → `luckybox_pending[]`
  - 필드: `luckybox_id`, `state`, `time_created`, `duration`(초, 생성 시각부터), `box_count`, `bounty`(없으면 `donate_amount`), `extra_luckybox_donate_name`, `extra_luckybox_account`
  - `state`: 1 대기, 2 완료, 3 실패, 98 취소, 99 시간 만료
- **상자 고르기:** `POST /streamer/submit/luckybox/finalize/{luckybox_id}` 폼 `hash`, `box_num`(1부터)
- **웹소켓:** `code_ex 1200` + `content.luckybox.state`

### 플레이
- **목록:** `GET /streamer/fetch/playbox/list/{hash}` → `playbox_pending[]`
  - 항목: `{code, code_ex, content:{account, amount, name, playbox:{…}}}`
  - `playbox` 필드: `playbox_id`, `state`(1 대기, 2 도전 중), `playbox_type`(1 객관식, 2 초성, 3 그림), `playbox_question`, `playbox_hint`(객관식은 보기 배열, 초성은 문자열, 그림은 이미지 URL), `playbox_word_count`, `playbox_chance`, `duration`(초), `time_created_number`, `limit_time`
- **요청:** 모두 POST이고 값은 주소에 넣는다.
  - 수락 `/streamer/submit/playbox/accept/{id}?hash=` → `{code:200, limit_time}`
  - 답 제출 `/solve/{id}?hash=&answer=` (객관식은 1부터 시작하는 번호)
  - 포기 `/giveup/{id}?hash=`
  - 맞힘/틀림은 응답이 아니라 웹소켓으로 온다
- **웹소켓:** `content.playbox`
  - 251 생성, 252 수락(`limit_time`), 254 실패, 255 성공, 256 만료, 257 시간 초과, 258 포기

### 영상 수락 대기
- 웹소켓 알림의 `intercept === 1`이면 수락 대기 영상이다. `forward_data`, `donate_time` 또는 `time`을 함께 받는다.
- **수락:** `POST /streamer/submit/alert/forward/{hash}` 폼 `p=forward_data` → 그다음 `POST /streamer/submit/alert/broadcast/{hash}` 폼 `p=time_raw`, `s=1`
- **거절:** `POST /streamer/submit/alert/deny/{time_raw}` (빈 본문) → 그다음 `broadcast` `s=2`

## 투표
- **프리셋:** `GET /service/voting/preset/{hash}` → 배열 `[{title_text, duration("HH:MM:SS" 또는 초), price, freetickets, items[]}]`
- **현재 상태:** `GET /service/voting/current/{hash}`
  - 응답: `{hash, info:{title_text, duration, price, freetickets, items, reserve, reserve_time}, duration, time_start, time_finish, time_pause}`
  - `hash`가 없으면 진행 중인 투표가 없다
  - 시각은 UTC `YYYY-MM-DD HH:MM:SS`
- **시작:** `POST /streamer/submit/voting/create/{hash}` 폼 `data=<JSON>`
  - JSON: `{title_text, duration(초), price, freetickets, reserve, reserve_time(UTC), items}`
  - 응답에 `code`가 있으면 실패 (투표 위젯 사용이 꺼져 있을 때)
- **정지·재개·종료:** `GET /streamer/submit/voting/pause|resume|abort/{hash}`
- **시간 변경:** `GET /streamer/submit/voting/changetime/{hash}?duration=<새 총 시간(초)>`
- **웹소켓:** `voting` 키가 있는 메시지면 `data` = 현재 상태와 같은 모양
- **투표 후원:** `replay_data.voting = {hash, value(항목 번호, 0부터)}`
  - 투표 제목·항목은 알림 목록의 `voting` 표 또는 `GET /streamer/fetch/voting/hash/{투표 해시}`에서 얻는다
- 항목별 득표 수는 기존 앱도 보여 주지 않는다

## 크루 후원 (통합 API, JWT)
- 응답 봉투: `{statusCode, result}`. `statusCode` 401이면 로그아웃.
- **방송 중 여부:** `GET /crewdonation/creator/stream/broadcast` → `result.isLive`
- **방송 시작:** `POST /crewdonation/creator/stream/broadcast` JSON
  - 본문: `{streamTitle, seasonId, cashUnit, eventContributionMultiply, eventScoreMultiply, isScoreEvent, isTargetScore, pointUnit, targetScore, streamMembers:[memberId]}`
- **방송 종료:** `DELETE /crewdonation/creator/stream/broadcast`
  - 응답 `result`: `{seasonName, title, startDateTime, endDateTime, totalCash, leaderboard:[{rank, position, nickname, upCount, score, contribution}]}`
- **방송 정보:** `GET /crewdonation/creator/stream/manage`
  - `result.streamInfo`: `{streamId, seasonId, seasonName, title, cashUnit, pointUnit, eventScoreMultiply, eventContributionMultiply, isScoreEvent, isTargetScore, targetScore}`
  - `result.memberList`: `[{memberId, isOpen, position, nickname, score, contribution}]`
- **설정:** `GET /crewdonation/creator/conf`, `PUT` 같은 주소 (`isDonation` = 크루 후원 사용)
  - PUT 본문은 받은 설정 전체에 일부를 덮어쓴 것
- **점수 수정:** `PUT /crewdonation/creator/stream/adjust/{memberId}` JSON `{streamId, adjustTarget: SCORE|CONTRIBUTION, adjustAmount(양수), type: PLUS|MINUS}`
- **수정 내역:** `GET /crewdonation/creator/stream/adjust/history/{streamId}?pageNo=&pageSize=`
  - `result.content[]`: `{adjustType(CUSTOM_ADJUST = 수동), memberName, score, contribution, multiplyDescription, createdDateTime}`
  - 엑셀은 주소 끝에 `/excel`
- **웹소켓:** `eventType === "CREW_CONF"` → `payload.isDonation`. 점수는 실시간으로 오지 않는다(방송 정보를 다시 받아야 한다).
- **크루 후원 알림:** `code_ex 1600`, `content.crew = {memberName, crew_donation_type(TEXT|SIGNATURE|UP), seasonName, broadcastName}`. UP은 목록에 넣지 않는다.

## 뽑기 (룰렛 v2) — 서버 주소
- **목록:** `GET /streamer/fetch/roulette_v2/list/{hash}`. 최상위 키로 온다.
  - `roulette_v2_pending[]` 당첨 기록
  - `roulette_v2_remaining_list[]` 상품별 잔여
  - `roulette_v2_search_list[]` 뽑기판
  - `is_limit_over`
- **당첨 기록 필드:** `idx`, `time`(날짜 문자열), `donator_name`, `acc`, `price`, `name`(뽑기판), `reward_name`, `is_checked`(확인 완료)
- **잔여 필드:** `hash`(뽑기판), `reward_name`, `limit_count`, `rewards_count` (잔여 = limit − rewards)
- **뽑기판 필드:** `hash`, `name`, `is_expendable`(소진형)
- **완료 처리:** `POST /dapi/streamer/submit/roulette_v2/reward_check/{hash}` 폼 `target=idx1,idx2` (되돌릴 수 없음)
- **다시 재생:** `POST /dapi/streamer/submit/roulette_v2/replay/{hash}` 폼 `idx_log=idx`
- **검색:** `POST /dapi/streamer/submit/roulette_v2/search/{hash}`
  - 폼: `hash`(뽑기판, 전체는 빈 값), `category`(0 전체, 1 닉네임, 2 금액, 3 상품), `from`·`to`(YYYY-MM-DD), `keyword`
  - 응답: `data.roulette_rewards`, `data.roulette_remaining_list`, `data.is_limit_over`(최근 1,000건 제한)
- **웹소켓:** code 403, code_ex 701 → 목록을 다시 받는다

## 투네애드 — 서버 주소
- **목록:** `GET /service/toonadlist/{hash}` → `toonation_ad_list[]`
  - 필드: `hash`, `name`, `cash_sum`, `ad_title`, `ad_thumbnail`, `ad_url`, `duration`(초), `time`(틱), `expire_ticks`, `data_type`(2 수동 재생 대기, 1 기록)
- **재생 / 건너뛰기:** `POST /service/toonaad/manual/changed/state/{1|2}/{hash}` 폼 `hash=<광고 hash>`
  - 응답 `code`: 200 성공, 500 유효하지 않은 광고, 501 재생할 수 없는 상태(알림창 숨김·방송 중 아님)
- **자동 재생:** `POST /dapi/streamer/toonaad/autoplay` 폼 `advertise_autoplay=1|0&hash=`
  - 리모컨 설정의 `advertise_autoplay`, 웹소켓 remote 473
- **웹소켓:** 475 `content.toonad` 추가, 474 `content.{hash,state}` 제거, 463 `content.toonad` 재생 기록

## 벽지 (참고, 2단계에서 제외)
- 설정: `GET /dapi/streamer/get/wallpapers/{hash}` → `{code, message:"<JSON>"}`
- 저장: `POST /dapi/streamer/wallpaper/update/{hash}` 폼 `data=<JSON>`
- 별도 편집 창이 있어 범위가 커서 이번에는 목업으로 둔다
