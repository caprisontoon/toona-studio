# 서버 연동 3차 — 기존 앱에서 확인한 계약 (그림 후원·이모티콘·게임·로그인·채팅)

모두 서버 주소(toon.at) 기준이다. 아이디 로그인만 통합 API 주소(api.toon.at)를 쓴다. `{hash}` = 알림창 해시.

## 그림 후원 수락·거절
- **수락 대기:** 그림 자동 재생(`painting_autoplay`)이 꺼져 있을 때 웹소켓으로 들어온 그림 후원(code_ex 1100)이 수락 대기다. `intercept`는 쓰지 않는다.
- **미리보기 데이터:** `replay_data.painting.painting_info`는 주소다. GET하면 LZString `compressToBase64` 문자열이 오고, 풀면 획 점 배열이 된다.
  - 점 모양: `{x, y, color, size, isRoot, isTransparent}`. 캔버스 크기는 1920×1080.
  - 그리기 규칙:
    - `isRoot`이면 새 획을 시작한다.
    - 다음 점이 없거나 다음 점도 root이면 점(원)으로 찍는다.
    - `isTransparent`이면 지우개(destination-out)다.
    - 선 끝·이음은 둥글게(round) 한다.
- **수락 / 거절:**
  - `POST /streamer/submit/painting/accept|reject/{hash}` 폼 `p=<replay_data 원본 base64url 문자열>`
  - 이어서 `POST /streamer/submit/alert/broadcast/{hash}` 폼 `p=<time_raw>&s=1|2`
- **자동 재생:** `switch` `type=painting_autoplay`. 상태는 `controller_conf.painting_autoplay`, 다른 기기 변경은 remote 248.
- **다른 기기가 수락·거절했을 때:** `{remote_sync: 1|2, payload: <time_raw>}` → 같은 시각의 대기 항목을 처리 완료로 한다. 영상도 같다.

## 후원 사용·알림 추가 항목
- **위시리스트·투표:** `enabled_wishlist`, `enabled_voting`. 기존 앱 화면에는 없었다(서버 값만 있음). remote 236·237은 기존 앱이 처리하지 않았다(1 = 켜짐으로 추정).
- **트위치 팔로우 / 호스팅 / 유튜브 구독:** `twitch_follow` / `twitch_host` / `youtube_subs`. remote 213 / 214 / 221. 호스팅·유튜브 구독은 기존 앱 화면에서 숨겨져 있었다.

## 이모티콘
- **트위치:** 메시지 안 `#emote:<숫자>` → `https://static-cdn.jtvnw.net/emoticons/v1/<숫자>/1.0`. 모든 후원 메시지에 적용한다.
- **치지직:**
  - 이모지 목록: `GET /dapi/streamer/chzzk_get_emoji_packs/{hash}` → `{code:0, data:{emojiPacks:[{emojis:[{emojiId, imageUrl}]}], subscriptionEmojiPacks:[…]}}`
  - 메시지 안 `{:emojiId:}`를 그 이미지로 바꾼다 (치지직 후원 2040·141).

## 게임 후원 목록
- **목록:** `POST /service/fetch/gamedonation/{hash}` (빈 본문) → `{code:200, data:[…]}`
  - 항목 필드: `donatorAccount`, `donationId`, `displayName`, `amount`, `donationDateTime`, `applicationName`("1" = DK모바일 리본), `productName`, `quantity`, `characterName`, `characterServerName`, `message`
- **웹소켓:** `content.game = {idx_game, game_type, item_name, item_count, character_name, server_name}` (+ `content.account`, `name`, `amount`, `message`). 알림 목록이 아니라 게임 목록으로 간다.
- **다시 재생:** `POST /streamer/submit/alert/replay/{idx_game}/3`

## 앱 안 로그인 (아이디·비밀번호) — 참고용, 구현하지 않음

로그인은 투네이션 로그인 창(웹)·웹 리모컨 주소로 한다. 아래는 기존 앱의 흐름 기록이다.

1. **캡차 창:** `/login/captcha?service=controller&action=login`
   - 콘솔 메시지 `[CAPTCHA_POPUP] CAPTCHA_DONE {"statusCode":200,"result":{"token":…}}`로 결과를 받는다.
2. **로그인:** `POST <통합 API>/integration/v2/login` JSON `{username, password}`, 헤더 `X-Turnstile-Token`
   - 응답 `{statusCode, result}`
   - 200 → `result.accessToken`
   - 9200 → 추가 인증 창 `/login/authentication?service=toonation&device=web`
     - 창에 `postMessage({code: accessToken})`를 보낸다
     - `[AUTH_POPUP] AUTH_DONE {statusCode:200, result:{accessToken}}` (9998 = 다시 보내기)
   - 9260·9265 → 캡차 실패
   - 8019 → 아이디·비밀번호 불일치, 8020 → 5회 이상 틀림, 8560 → 탈퇴 계정
3. **계정 목록:** `GET /dapi/streamer/social/accounts?itoken=<accessToken>` → `{statusCode:200, result:[{socialType, nickname, withdrawState, withdrawRequestedAt}]}`
   - 0개 → 연결된 계정 없음
   - 1개 → 바로 진행
   - 여러 개 → 선택
4. **선택한 계정 로그인:** `POST /dapi/streamer/social/login` 폼 `itoken, social_type` → `result[선택 번호] = {hash, link_tag}`
5. **연결 계정:** `POST /service/login/linked_accounts/{hash}` → `{linked_accounts:[{type(1 트위치, 2 구글, 8 네이버/치지직), account}]}`
6. **탈퇴 복구:** `withdrawState === "PENDING"` → `/login/restore_account?popup=1&service=controller` 창
   - `RESTORE_INIT` / `RESTORE_REQUEST` 메시지를 주고받는다
   - 복구 요청: `POST /dapi/streamer/withdraw/revoke` JSON `{itoken, socialType}` (응답 `code === 200`)

## SNS 로그인 — 참고용 (2.6.0에 넣었다가 2.7.0에서 삭제)

SNS 로그인은 투네이션 로그인 창 안에서 한다. 아래는 2.6.0의 [유튜브] [치지직] [트위치] 버튼이 쓰던 기존 앱의 흐름 기록이다.

1. **state 받기:** `GET /service/login/payload` → `{payload_twitch, payload_google, payload_mixer, payload_naver}` (로그인 창과 같은 쿠키 세션으로 요청)
2. **플랫폼 로그인 페이지를 로그인 창에 연다** (리모컨 앱의 작은 창, 웹 로그인 창과 같은 세션)
   - 트위치: `https://id.twitch.tv/oauth2/authorize?state=…&response_type=code&client_id=…&redirect_uri=…&scope=user_read+chat:read+channel_subscriptions+channel_read+moderator:read:followers`
   - 구글(유튜브): `https://accounts.google.com/o/oauth2/v2/auth?access_type=offline&prompt=consent&response_type=code&state=…&client_id=…&redirect_uri=…&scope=email+profile+https://www.googleapis.com/auth/youtube.readonly`
   - 네이버(치지직): `https://nid.naver.com/oauth2.0/authorize?state=…&response_type=code&client_id=…&redirect_uri=…&scope=email+profile_image`
   - `redirect_uri` = `<서버>/streamer/redirect`
   - 클라이언트 ID는 기존 앱에 들어 있는 공개 값을 쓴다. 운영(toon.at)과 개발 서버 값이 다르다 (2.6.0 커밋 `0b1731f`의 `snsLoginUrl`).
3. **돌아오기:** 서버 `/streamer/redirect`가 세션을 만들고 `/streamer/…`로 넘긴다. 그다음 페이지에서 `/service/login/session` → 알림창 해시. 웹 로그인과 같다.
   - 세션 대신 페이지(문자열)가 오면 투네이션 ID와 연결되지 않은 SNS 계정이다. "SNS 로그인은 투네이션 ID와 연결해야 로그인할 수 있습니다" 안내를 띄운다.
   - `/streamer/login?error=10`이면 탈퇴 신청 계정이다.
- **카카오:** 기존 앱에도 바로 가기가 없다. 그래서 투네이션 로그인 창을 연다.
- 확인 필요: 기존 앱 문구에 "네이버는 현재 준비중입니다"가 남아 있다. 치지직(네이버) 로그인이 서버에서 열려 있는지 사내망에서 확인해야 한다.
- 구글은 앱 안 창(임베디드 브라우저)의 로그인을 막을 수 있다. 막히면 개발팀이 정식 앱 로그인(시스템 브라우저 → 앱으로 돌아오기)을 열어 줘야 한다.

## 채팅
- **기존 앱은 채팅을 받지 않는다.** 웹소켓 코드 131~133은 정의만 있고 쓰는 곳이 없다.
- 그래서 리뉴얼은 플랫폼 채팅에 직접 붙는다. 대상 채널은 연결 계정(5번)에서 얻는다.
  - **트위치:** 공개 IRC `wss://irc-ws.chat.twitch.tv:443`에 익명(justinfan)으로 읽기 전용 접속한다.
  - **치지직:** 공개 채팅 서버에 읽기 전용으로 접속한다.
    - `api.chzzk.naver.com` 방송 상태로 chatChannelId를 얻는다.
    - `comm-api.game.naver.com` 접속 토큰을 받는다.
    - `wss://kr-ss1.chat.naver.com/chat`에 접속한다.
  - **유튜브:** API 키가 필요해 이번에는 제외한다.
