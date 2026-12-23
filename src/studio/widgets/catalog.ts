// 투네이션 위젯 목록과 설정 항목 (스트림랩스 위젯 관리 방식).
// - 위젯 메뉴 / 소스 추가의 [투네이션 위젯]·[치어 위젯] 탭: 묶음별 카드 → 고르면 오른쪽에 설명·미리보기·[장면에 추가]
// - 위젯 설정 창: 위쪽 미리보기, 왼쪽 메뉴(탭), 오른쪽 설정 항목, 아래 [웹에서 관리] [변경 되돌리기] [닫기]
// 위젯 설정은 계정 단위다 (같은 위젯을 여러 장면에 넣어도 설정은 하나). 로그인하면 투네이션 계정과 동기화한다 (widgetSync.ts, 짝이 없는 칸은 이 PC에만).
import { CHEAR_HOST } from '../../api/chear';
import type { MediaKind, WidgetKind } from '../store';

export interface WidgetInfo {
  kind: WidgetKind;
  short: string;
  description: string;
  /** 크리에이터 페이지의 이 위젯 설정 주소 (웹에서 관리) */
  web: string;
}

/** 묶음 (투네이션 위젯 갤러리의 추천·전체를 쓰임새별로 나눔). 노래방은 없어진 서비스라 넣지 않는다 */
export const WIDGET_GROUPS: { id: string; title: string; kinds: WidgetKind[] }[] = [
  { id: 'essential', title: '추천', kinds: ['toonAlert', 'toonChat', 'toonGoal', 'toonRank'] },
  { id: 'status', title: '후원 현황', kinds: ['toonTotal', 'toonRecent', 'toonEvent', 'toonQr'] },
  { id: 'interactive', title: '참여 후원', kinds: ['toonVote', 'toonQuest', 'toonWishlist', 'toonMini', 'toonDrawing'] },
  { id: 'games', title: '게임 후원', kinds: ['toonLuckybox', 'toonPlay', 'toonGacha'] },
  { id: 'extra', title: '꾸미기·크루', kinds: ['toonWallpaper', 'toonCrew'] },
];

/** 치어 위젯. 투네이션 위젯과 탭을 나눠 보인다 */
export const CHEAR_GROUPS: { id: string; title: string; kinds: WidgetKind[] }[] = [{ id: 'chear', title: '치어', kinds: ['chearAlert', 'chearChat'] }];

const DASH = 'https://toon.at/streamer';

export const WIDGET_INFO: Record<WidgetKind, WidgetInfo> = {
  toonAlert: { kind: 'toonAlert', short: '후원·플랫폼 알림', description: '모든 후원 알림을 한 위젯에서 띄워요: 텍스트·게임·시그니처·음성·영상·룰렛·위시리스트·투표·퀘스트·그림·기프트·럭키박스·플레이 후원과 유튜브(슈퍼챗·스폰서)·치지직(구독·치즈)·트위치(구독·팔로우·비트·구독선물·레이드) 알림.', web: `${DASH}/widget_alertbox` },
  toonChat: { kind: 'toonChat', short: '방송 채팅 표시', description: '방송 화면에 채팅창을 맞춤 설정해서 넣어요. 통합·트위치·유튜브 채팅 중에 고르고, 한 줄·두 줄 스타일과 숨길 닉네임(봇)을 정해요.', web: `${DASH}/widget_chatbox` },
  toonQr: { kind: 'toonQr', short: '후원 페이지 QR', description: '시청자가 휴대폰으로 찍으면 내 후원 페이지로 가는 QR코드를 방송 화면에 띄워요.', web: `${DASH}/widget_qrcode` },
  toonGoal: { kind: 'toonGoal', short: '후원 목표 막대', description: '후원 금액 목표를 정하고 지금까지 모인 금액을 막대로 보여 줘요. 목표를 세워 시청자와 소통해 보세요.', web: `${DASH}/widget_donation_goal` },
  toonTotal: { kind: 'toonTotal', short: '기간 누적 금액', description: '정한 기간 동안 모인 후원 금액을 방송 화면에 보여 줘요.', web: `${DASH}/widget_donation_accum` },
  toonRecent: { kind: 'toonRecent', short: '흐르는 최근 후원', description: '최근 후원·구독·팔로우를 화면 아래에 흐르는 글자로 보여 줘요.', web: `${DASH}/widget_donation_ticker` },
  toonEvent: { kind: 'toonEvent', short: '후원·알림 목록', description: '후원과 각종 알림(구독·팔로우·비트·슈퍼챗 등)을 채팅처럼 쌓아서 보여 줘요.', web: `${DASH}/widget_eventbox` },
  toonMini: { kind: 'toonMini', short: '소액 후원 흘러가기', description: '1,000캐시 미만의 소액 후원을 받을 수 있게 하고, 받은 메시지를 화면에 흘려 보내거나 말풍선으로 띄워요.', web: `${DASH}/widget_mini_donation` },
  toonRank: { kind: 'toonRank', short: '후원 금액 순위', description: '정한 기간(일간·주간·월간·분기·연간) 후원 금액을 기준으로 순위를 화면에 보여 줘요.', web: `${DASH}/widget_ranking` },
  toonWishlist: { kind: 'toonWishlist', short: '원하는 선물 목록', description: '원하는 것들을 방송을 통해 도네이터들에게 알려 주세요. 상품별로 후원한 사람이 함께 보여요.', web: `${DASH}/widget_wishlist` },
  toonVote: { kind: 'toonVote', short: '시청자 투표', description: '도네이터들의 의견을 투표로 들어요. 투표는 프리셋으로 미리 만들어 두고 리모컨에서 시작해요.', web: `${DASH}/widget_voting` },
  toonQuest: { kind: 'toonQuest', short: '도네이터 요청 수행', description: '도네이터들의 요청을 퀘스트로 받고 수행해요. 성공 상금·남은 시간이 화면에 보이고, 성공·실패는 리모컨에서 정해요.', web: `${DASH}/widget_quest` },
  toonDrawing: { kind: 'toonDrawing', short: '도네이터 그림', description: '도네이터가 직접 그린 그림을 그리는 과정과 함께 방송 화면에 보여 줘요.', web: `${DASH}/widget_painting` },
  toonLuckybox: { kind: 'toonLuckybox', short: '럭키박스 후원', description: '도네이터가 보낸 럭키박스를 열어 당첨·꽝을 함께 확인하며 즐겨요.', web: `${DASH}/widget_luckybox` },
  toonPlay: { kind: 'toonPlay', short: '퀴즈 후원', description: '객관식·초성·그림 퀴즈 같은 재미있는 방법으로 도네이터와 소통해요.', web: `${DASH}/widget_playbox` },
  toonGacha: { kind: 'toonGacha', short: '뽑기 당첨', description: '시청자가 후원으로 뽑기를 하면 당첨 상품을 화면에 보여 줘요. 상품 소진형 뽑기는 남은 수량도 보여요.', web: `${DASH}/widget_randompicker` },
  toonWallpaper: { kind: 'toonWallpaper', short: '고른 후원 모아 붙이기', description: '리모컨에서 [벽지 등록]한 후원 메시지를 방송 화면에 메모처럼 모아 붙여요.', web: `${DASH}/widget_wallpaper` },
  toonCrew: { kind: 'toonCrew', short: '크루 멤버 순위', description: '크루 후원 중 멤버별 점수와 순위를 방송 화면에 보여 줘요.', web: `${DASH}/widget_crew` },
  chearAlert: { kind: 'chearAlert', short: '치어 후원·구독 알림', description: '치어에서 받은 후원·시그니처·구독 알림을 이미지·소리와 함께 띄워요. 모양은 치어 스튜디오의 알림 설정을 그대로 따라요.', web: `${CHEAR_HOST}/studio/alert` },
  chearChat: { kind: 'chearChat', short: '치어 방송 채팅', description: '치어 채팅을 방송 화면에 띄워요. 치어에서 방송 중일 때 채팅이 보여요.', web: `${CHEAR_HOST}/studio/widget` },
};

export const MEDIA_GROUPS: { id: string; title: string; kinds: MediaKind[] }[] = [
  { id: 'capture', title: '화면 캡처', kinds: ['game', 'display', 'window'] },
  { id: 'av', title: '카메라', kinds: ['webcam'] },
  { id: 'media', title: '미디어·글자', kinds: ['image', 'media', 'color', 'text', 'browser'] },
  { id: 'scene', title: '장면', kinds: ['scene'] },
];

export const MEDIA_INFO: Record<MediaKind, string> = {
  game: '게임 화면만 잡아 방송해요. 다른 창이 게임을 가려도 게임만 나가요.',
  display: '모니터 화면 전체를 방송해요.',
  window: '고른 프로그램 창 하나만 방송해요.',
  webcam: '웹캠·캡처보드 영상을 넣어요.',
  image: '대기 화면·배경 같은 이미지 파일을 넣어요.',
  media: '동영상·음악 파일을 틀어요. 반복 재생, 보일 때마다 처음부터 재생을 고를 수 있어요.',
  color: '한 가지 색으로 채운 판이에요. 배경이나 가림막으로 써요.',
  text: '방송 공지·자막 같은 글자를 넣어요.',
  browser: '웹페이지 주소를 넣어 화면에 보여 줘요.',
  scene: '다른 장면을 통째로 넣어요. 웹캠·위젯 묶음을 장면 하나로 만들어 여러 장면에서 같이 쓸 때 좋아요. 넣은 장면을 고치면 모든 곳에 같이 반영돼요.',
};

// ------------------------------------------------------------------ 위젯 설정 항목

export type Field =
  | { type: 'range'; key: string; label: string; min: number; max: number; step?: number; unit?: string }
  | { type: 'number'; key: string; label: string; unit?: string }
  | { type: 'text'; key: string; label: string; placeholder?: string; hint?: string }
  | { type: 'toggle'; key: string; label: string; desc?: string }
  | { type: 'select'; key: string; label: string; options: [string, string][] }
  | { type: 'seg'; key: string; label: string; options: [string, string][] }
  | { type: 'color'; key: string; label: string }
  /** 안내 글 (값 없음) */
  | { type: 'note'; key: string; text: string };

export interface WidgetTab {
  id: string;
  label: string;
  fields: Field[];
}

const SPEED: [string, string][] = [
  ['1', '매우 느리게'],
  ['2', '느리게'],
  ['3', '보통'],
  ['4', '빠르게'],
  ['5', '매우 빠르게'],
];
const FONT_SCALE: [string, string][] = [
  ['small', '작게'],
  ['normal', '보통'],
  ['large', '크게'],
];
const CHAT_STYLES: [string, string][] = [
  ['line-none', '한 줄 테두리 없음'],
  ['line-box', '한 줄 상자 테두리'],
  ['line-simple', '한 줄 심플'],
  ['two-none', '두 줄 테두리 없음'],
  ['two-box', '두 줄 상자 테두리'],
  ['two-messenger', '두 줄 메신저'],
];

/**
 * 스튜디오에 두지 않고 크리에이터 페이지에서 정하는 것 (설정 창에 안내로 보인다).
 * 스튜디오에는 방송 화면에 보이는 모양과 방송 전·중에 자주 바꾸는 값만 둔다. 한 번 정하면 되는 후원 규칙·목록·파일 등록·글꼴은 웹에서 한다.
 */
export const WEB_ONLY: Partial<Record<WidgetKind, string>> = {
  toonAlert: '글꼴, 알림 이미지·효과음, 보이스, 영상 최대 길이, 시그니처·룰렛 목록, 프리셋 추가·삭제는 [웹에서 관리]에서 정해요.',
  toonChat: '글꼴과 채팅이 나타나고 사라지는 효과는 [웹에서 관리]에서 정해요.',
  toonQr: '코드 스타일, 테두리 색, 로고, QR 내려받기는 [웹에서 관리]에서 해요.',
  toonGoal: '글꼴, 글자 외곽선, 시작하는 날은 [웹에서 관리]에서 정해요.',
  toonTotal: '글꼴은 [웹에서 관리]에서 정해요.',
  toonRecent: '글꼴, 표시 간격, 알림별 메시지는 [웹에서 관리]에서 정해요.',
  toonEvent: '글꼴, 닉네임 컬러, 숨길 닉네임, 트위치 알림별 표시는 [웹에서 관리]에서 정해요.',
  toonMini: '글꼴, 닉네임 컬러, 최소 후원 금액은 [웹에서 관리]에서 정해요.',
  toonRank: '글꼴, 이름 유형, 표시 문구, 스크롤 속도는 [웹에서 관리]에서 정해요.',
  toonWishlist: '상품 목록(이미지·금액·메시지)과 글꼴은 [웹에서 관리]에서 정해요.',
  toonVote: '투표 이름·시간·참여 금액·항목은 [웹에서 관리]에서 만들고, 리모컨에서 시작해요.',
  toonQuest: '최소 캐시, 페널티 비율, 최대 개수, 등록 간격, 시간 연장은 [웹에서 관리]에서 정해요.',
  toonDrawing: '제한 시간, 최소 캐시, 잉크 설정은 [웹에서 관리]에서 정해요.',
  toonLuckybox: '당첨 상금, 꽝 비율, 자동 환불, 대기열 모양은 [웹에서 관리]에서 정해요.',
  toonPlay: '정답 상금, 오답 비율, 자동 환불, 대기열·게임별 글자 모양은 [웹에서 관리]에서 정해요.',
  toonGacha: '뽑기판(상품·확률·수량)과 당첨 리스트 모양은 [웹에서 관리]에서 정해요.',
  toonWallpaper: '벽지 모양은 [웹에서 관리]에서 정해요. 리모컨 후원 목록에서 [벽지 등록]한 후원이 붙어요.',
  toonCrew: '크루원, 점수 규칙, 리더보드 모양은 [웹에서 관리]에서 정해요.',
  chearAlert: '알림 이미지·효과음·문구·보이스는 [웹에서 관리]를 눌러 치어 스튜디오에서 정해요.',
};

/** 통합 알림창에서 고른 프리셋마다 다른 탭 (위에 프리셋 고르기가 붙는다) */
export const PRESET_TABS = ['general', 'message'];
/** 계정(프리셋)에만 있는 칸: 로그인 전에는 숨긴다 */
export const ACCOUNT_ONLY_KEYS = ['presetOn', 'amountRule'];
/** 계정에 없는 선택지: 골라도 방송 화면에 반영되지 않으므로 로그인하면 숨긴다 (설정 칸 key → 값) */
export const PC_ONLY_OPTIONS: Partial<Record<WidgetKind, Record<string, string>>> = { toonAlert: { layout: 'text', effectOut: 'none' } };

/** 설정 창에서 뺀 칸 중 계정에도 없는 값. 예전에 바꿔 둔 값이 남아 못 고치는 일이 없게 저장된 값을 버리고 기본값을 쓴다 */
export const DROPPED_OPTIONS: Partial<Record<WidgetKind, string[]>> = {
  toonAlert: ['ttsVoice', 'sound'],
  toonChat: ['showBadges'],
  toonQr: ['fg', 'bg'],
  toonWishlist: ['items'],
  toonVote: ['showPercent', 'showCount', 'barColor'],
  toonGacha: ['showRemain', 'fontSize', 'highlight'],
  toonWallpaper: ['columns', 'cardColor', 'cardOpacity', 'showNick'],
  toonCrew: ['rows', 'showScore', 'period'],
};

/** 위젯별 설정 항목. 비어 있으면 스튜디오에서는 위치·크기만 정하는 위젯 */
export const WIDGET_TABS: Record<WidgetKind, WidgetTab[]> = {
  toonAlert: [
    {
      id: 'general',
      label: '프리셋 설정',
      fields: [
        { type: 'toggle', key: 'presetOn', label: '이 프리셋 사용' },
        { type: 'number', key: 'minAmount', label: '알림 금액', unit: '캐시' },
        { type: 'seg', key: 'amountRule', label: '금액 조건', options: [['min', '이상'], ['exact', '해당 금액만']] },
        { type: 'seg', key: 'layout', label: '알림 레이아웃', options: [['above', '이미지 아래 글자'], ['overlay', '이미지에 겹친 글자'], ['text', '글자만'], ['side', '이미지 옆 글자']] },
        { type: 'select', key: 'effect', label: '나타날 때 효과', options: [['bounce', '통통 (Bounce In)'], ['fade', '서서히 (Fade In)'], ['slide', '밀어서 (Slide In)']] },
        { type: 'select', key: 'effectOut', label: '사라질 때 효과', options: [['fade', '서서히 (Fade Out)'], ['slide', '밀어서 (Slide Out)'], ['none', '바로']] },
        { type: 'range', key: 'duration', label: '알림 노출 시간', min: 3, max: 15, unit: '초' },
        { type: 'range', key: 'soundVolume', label: '알림 효과음 볼륨', min: 0, max: 100, unit: '%' },
      ],
    },
    {
      id: 'message',
      label: '알림 메시지',
      fields: [
        { type: 'text', key: 'template', label: '메시지 템플릿', hint: '{닉네임} = 도네이터 닉네임, {금액} = 후원 금액' },
        { type: 'range', key: 'fontSize', label: '글자 크기', min: 16, max: 48, unit: 'px' },
        { type: 'color', key: 'highlight', label: '닉네임·금액 색' },
        { type: 'color', key: 'textColor', label: '메시지 글자 색' },
      ],
    },
    {
      id: 'kinds',
      label: '후원 알림 종류',
      fields: [
        { type: 'note', key: 'kindsNote', text: '방송 화면에 띄울 후원 알림을 골라요. 꺼 둔 후원도 리모컨 후원 목록에는 들어와요.' },
        { type: 'toggle', key: 'alertText', label: '텍스트 후원 알림' },
        { type: 'toggle', key: 'alertGame', label: '게임 후원' },
        { type: 'toggle', key: 'alertSignature', label: '시그니처 후원 알림' },
        { type: 'toggle', key: 'alertVoice', label: '음성 후원 알림' },
        { type: 'toggle', key: 'alertVideo', label: '영상 후원 알림' },
        { type: 'toggle', key: 'alertRoulette', label: '룰렛 후원 알림' },
        { type: 'toggle', key: 'alertWishlist', label: '위시리스트 알림' },
        { type: 'toggle', key: 'alertVote', label: '투표 알림' },
        { type: 'toggle', key: 'alertQuest', label: '퀘스트 알림' },
        { type: 'toggle', key: 'alertDrawing', label: '그림 후원 알림' },
        { type: 'toggle', key: 'alertGift', label: '기프트 후원 알림' },
        { type: 'toggle', key: 'alertLuckybox', label: '럭키박스 알림' },
        { type: 'toggle', key: 'alertPlay', label: '플레이 후원 알림' },
      ],
    },
    {
      id: 'donation',
      label: '보이스',
      fields: [
        { type: 'toggle', key: 'tts', label: 'TTS(보이스)로 읽기', desc: '후원 메시지를 음성으로 읽어요' },
      ],
    },
    {
      id: 'youtube',
      label: '유튜브 알림',
      fields: [
        { type: 'toggle', key: 'ytSuperchat', label: '슈퍼챗 알림', desc: '슈퍼챗으로 받은 후원을 알려 줘요' },
        { type: 'toggle', key: 'ytSponsor', label: '스폰서 알림', desc: '새로운 스폰서(멤버십)를 알려 줘요' },
      ],
    },
    {
      id: 'chzzk',
      label: '치지직 알림',
      fields: [
        { type: 'toggle', key: 'chzzkSubscribe', label: '치지직 구독 알림', desc: '새로운 구독자를 알려 줘요' },
        { type: 'toggle', key: 'chzzkCheese', label: '치즈 알림', desc: '치즈로 받은 후원을 알려 줘요' },
      ],
    },
    {
      id: 'twitch',
      label: '트위치 알림',
      fields: [
        { type: 'toggle', key: 'twitchSubscribe', label: '구독 알림' },
        { type: 'toggle', key: 'twitchFollow', label: '팔로우 알림' },
        { type: 'toggle', key: 'twitchBits', label: '비트 알림' },
        { type: 'toggle', key: 'twitchGiftSub', label: '구독선물 알림' },
        { type: 'toggle', key: 'twitchGiftSubCount', label: '구독선물개수 알림' },
        { type: 'toggle', key: 'twitchRaid', label: '레이드 알림' },
      ],
    },
  ],
  toonChat: [
    {
      id: 'style',
      label: '기본 설정',
      fields: [
        { type: 'seg', key: 'source', label: '채팅', options: [['all', '통합'], ['twitch', '트위치'], ['youtube', '유튜브'], ['chzzk', '치지직']] },
        { type: 'select', key: 'style', label: '위젯 스타일', options: CHAT_STYLES },
        { type: 'range', key: 'fontSize', label: '글자 크기', min: 12, max: 48, unit: 'px' },
        { type: 'range', key: 'lines', label: '채팅 최대 표시 줄', min: 3, max: 30, unit: '줄' },
        { type: 'color', key: 'background', label: '배경색' },
        { type: 'range', key: 'bgOpacity', label: '배경 진하기', min: 0, max: 100, unit: '%' },
      ],
    },
    {
      id: 'nick',
      label: '닉네임',
      fields: [
        { type: 'toggle', key: 'nickColorOn', label: '닉네임 컬러 사용하기', desc: '켜면 모든 닉네임에 같은 색, 끄면 플랫폼 기본 색' },
        { type: 'color', key: 'nickColor', label: '닉네임 컬러' },
        { type: 'seg', key: 'nickBg', label: '닉네임 배경 (흰색)', options: [['always', '항상 사용하기'], ['dark', '어두운 닉네임일 때'], ['never', '사용하지 않기']] },
      ],
    },
    {
      id: 'filter',
      label: '숨기기',
      fields: [
        { type: 'range', key: 'fadeOut', label: '자동으로 감추기 (0 = 감추지 않음)', min: 0, max: 60, unit: '초' },
        { type: 'toggle', key: 'hideIcons', label: '플랫폼 아이콘 감추기' },
        { type: 'text', key: 'hiddenNicks', label: '숨길 닉네임 (쉼표로 구분)', hint: '봇 채팅 등을 숨겨요' },
      ],
    },
  ],
  toonQr: [
    {
      id: 'visual',
      label: '모양',
      fields: [
        { type: 'toggle', key: 'showCaption', label: '안내 문구 보이기' },
        { type: 'text', key: 'caption', label: '안내 문구' },
        { type: 'note', key: 'qrNote', text: '로그인한 계정의 후원 페이지 주소로 QR을 만들어요. 지금은 예시 모양이에요.' },
      ],
    },
  ],
  toonGoal: [
    {
      id: 'goal',
      label: '기본 설정',
      fields: [
        { type: 'seg', key: 'layout', label: '위젯 스타일', options: [['standard', '기본'], ['condensed', '기본 한 줄'], ['simple', '심플']] },
        { type: 'text', key: 'title', label: '목표 제목' },
        { type: 'number', key: 'current', label: '시작 금액', unit: '캐시' },
        { type: 'number', key: 'target', label: '목표 금액', unit: '캐시' },
        { type: 'text', key: 'endDate', label: '끝나는 날 (비우면 계속)', placeholder: '2026-12-31' },
        { type: 'toggle', key: 'showPercent', label: '목표 금액 달성 비율 표시하기 (%)' },
      ],
    },
    {
      id: 'visual',
      label: '모양',
      fields: [
        { type: 'color', key: 'barColor', label: '바 컬러' },
        { type: 'color', key: 'barBg', label: '바 배경 컬러' },
        { type: 'range', key: 'thickness', label: '바 세로 크기', min: 16, max: 96, step: 4, unit: 'px' },
        { type: 'color', key: 'textColor', label: '글자 색' },
      ],
    },
  ],
  toonTotal: [
    {
      id: 'basic',
      label: '기본 설정',
      fields: [
        { type: 'text', key: 'title', label: '제목' },
        { type: 'text', key: 'template', label: '내용', hint: '{금액} = 정한 기간 동안 받은 후원 금액의 합' },
        { type: 'text', key: 'startDate', label: '산정 시작 (비우면 처음부터)', placeholder: '2026-01-01' },
        { type: 'text', key: 'endDate', label: '산정 끝 (비우면 지금까지)', placeholder: '2026-12-31' },
      ],
    },
    {
      id: 'font',
      label: '폰트',
      fields: [
        { type: 'range', key: 'fontSize', label: '글자 크기', min: 14, max: 64, unit: 'px' },
        { type: 'color', key: 'titleColor', label: '제목 색' },
        { type: 'color', key: 'valueColor', label: '내용(금액) 색' },
      ],
    },
  ],
  toonRecent: [
    {
      id: 'basic',
      label: '기본 설정',
      fields: [
        { type: 'select', key: 'source', label: '보일 알림', options: [['all', '통합 최근 알림'], ['donation', '최근 후원 알림'], ['twitch', '최근 트위치 알림'], ['youtube', '최근 유튜브 알림'], ['chzzk', '최근 치지직 알림']] },
        { type: 'range', key: 'count', label: '표시 개수', min: 1, max: 20, unit: '개' },
        { type: 'seg', key: 'speed', label: '흐르는 속도', options: SPEED },
        { type: 'range', key: 'fontSize', label: '글자 크기', min: 14, max: 48, unit: 'px' },
        { type: 'color', key: 'textColor', label: '글자 색' },
        { type: 'color', key: 'nickColor', label: '닉네임·금액 컬러' },
        { type: 'color', key: 'background', label: '배경색' },
        { type: 'range', key: 'bgOpacity', label: '배경 진하기', min: 0, max: 100, unit: '%' },
      ],
    },
  ],
  toonEvent: [
    {
      id: 'basic',
      label: '기본 설정',
      fields: [
        { type: 'select', key: 'style', label: '위젯 스타일', options: CHAT_STYLES.slice(0, 5) },
        { type: 'seg', key: 'order', label: '표시 순서', options: [['bottomUp', '아래에서 위로'], ['topDown', '위에서 아래로']] },
        { type: 'range', key: 'fontSize', label: '글자 크기', min: 12, max: 40, unit: 'px' },
        { type: 'color', key: 'textColor', label: '글자 색' },
        { type: 'range', key: 'lines', label: '이벤트 최대 표시 줄', min: 3, max: 30, unit: '줄' },
        { type: 'range', key: 'fadeOut', label: '자동으로 감추기 (0 = 감추지 않음)', min: 0, max: 60, unit: '초' },
      ],
    },
    {
      id: 'show',
      label: '이벤트 표시',
      fields: [
        { type: 'toggle', key: 'showDonation', label: '후원 표시' },
        { type: 'toggle', key: 'showTwitch', label: '트위치 알림 표시', desc: '구독·팔로우·구독선물·비트' },
        { type: 'toggle', key: 'showYoutube', label: '유튜브 알림 표시', desc: '슈퍼챗·스폰서' },
        { type: 'toggle', key: 'showChzzk', label: '치지직 알림 표시', desc: '구독·치즈' },
      ],
    },
  ],
  toonMini: [
    {
      id: 'basic',
      label: '기본 설정',
      fields: [
        { type: 'seg', key: 'style', label: '위젯 스타일', options: [['scroll', '스크롤 미니 후원'], ['bubble', '버블 미니 후원']] },
        { type: 'seg', key: 'direction', label: '움직이는 방향 (스크롤)', options: [['ltr', '왼쪽에서 오른쪽으로'], ['rtl', '오른쪽에서 왼쪽으로']] },
        { type: 'seg', key: 'speed', label: '움직이는 속도 (스크롤)', options: SPEED },
        { type: 'seg', key: 'startPos', label: '텍스트 시작 위치', options: [['random', '랜덤'], ['bottom', '아래'], ['top', '위']] },
        { type: 'range', key: 'duration', label: '유지 시간 (버블)', min: 1, max: 15, unit: '초' },
      ],
    },
    {
      id: 'text',
      label: '글자',
      fields: [
        { type: 'toggle', key: 'showAmount', label: '금액 표시하기' },
        { type: 'toggle', key: 'showNick', label: '닉네임 표시하기' },
        { type: 'range', key: 'fontSize', label: '글자 크기', min: 16, max: 96, unit: 'px' },
        { type: 'color', key: 'textColor', label: '글자 색' },
      ],
    },
  ],
  toonRank: [
    {
      id: 'display',
      label: '기본 설정',
      fields: [
        { type: 'seg', key: 'style', label: '위젯 스타일', options: [['text', '텍스트'], ['scroll', '스크롤되는 텍스트'], ['simple', '심플'], ['box', '한 줄 상자 테두리']] },
        { type: 'text', key: 'title', label: '위젯 제목' },
        { type: 'select', key: 'period', label: '산정 기간', options: [['today', '일간'], ['week', '주간'], ['month', '월간'], ['quarter', '분기'], ['year', '연간']] },
        { type: 'toggle', key: 'showAmount', label: '금액 표시하기' },
        { type: 'range', key: 'rows', label: '표시 등수', min: 1, max: 50, unit: '등까지' },
      ],
    },
    {
      id: 'font',
      label: '폰트',
      fields: [
        { type: 'range', key: 'fontSize', label: '글자 크기', min: 14, max: 48, unit: 'px' },
        { type: 'color', key: 'titleColor', label: '제목 색' },
        { type: 'color', key: 'firstColor', label: '1등 닉네임 컬러' },
        { type: 'color', key: 'otherColor', label: '2등 이하 닉네임 컬러' },
      ],
    },
  ],
  toonWishlist: [
    {
      id: 'basic',
      label: '기본 설정',
      fields: [
        { type: 'text', key: 'title', label: '위시리스트 제목' },
        { type: 'color', key: 'background', label: '위젯 배경 컬러' },
        { type: 'range', key: 'opacity', label: '위젯 투명도', min: 0, max: 100, unit: '%' },
        { type: 'color', key: 'titleColor', label: '제목 색' },
        { type: 'color', key: 'donorColor', label: '후원자 색' },
        { type: 'color', key: 'itemColor', label: '상품명 색' },
      ],
    },
  ],
  toonVote: [
    {
      id: 'visual',
      label: '기본 설정',
      fields: [
        { type: 'range', key: 'fontSize', label: '항목 글자 크기', min: 12, max: 40, unit: 'px' },
      ],
    },
  ],
  toonQuest: [
    {
      id: 'visual',
      label: '기본 설정',
      fields: [
        { type: 'seg', key: 'style', label: '위젯 스타일', options: [['fancy', '화려한'], ['simple', '심플한']] },
        { type: 'color', key: 'background', label: '배경 컬러 (심플한)' },
        { type: 'range', key: 'bgOpacity', label: '배경 투명도 (심플한)', min: 0, max: 100, unit: '%' },
        { type: 'color', key: 'titleColor', label: '제목 색' },
        { type: 'color', key: 'timeColor', label: '남은 시간 색' },
        { type: 'color', key: 'prizeColor', label: '상금 색' },
        { type: 'note', key: 'remoteNote', text: '미션 확인 및 수락은 리모컨에서만 할 수 있어요.' },
      ],
    },
  ],
  toonDrawing: [
    {
      id: 'basic',
      label: '기본 설정',
      fields: [
        { type: 'range', key: 'playSeconds', label: '그리기 재생 시간', min: 3, max: 30, unit: '초' },
        { type: 'range', key: 'showSeconds', label: '그림 전시 시간', min: 3, max: 60, unit: '초' },
      ],
    },
  ],
  toonLuckybox: [
    {
      id: 'basic',
      label: '기본 설정',
      fields: [
        { type: 'range', key: 'bgOpacity', label: '배경 투명도', min: 0, max: 100, unit: '%' },
        { type: 'seg', key: 'fontScale', label: '글자 크기', options: FONT_SCALE },
        { type: 'color', key: 'nickColor', label: '닉네임 색' },
        { type: 'color', key: 'prizeColor', label: '상금 색' },
      ],
    },
  ],
  toonPlay: [
    {
      id: 'basic',
      label: '기본 설정',
      fields: [
        { type: 'seg', key: 'previewGame', label: '미리 보기 게임', options: [['choice', '객관식 퀴즈'], ['initial', '초성 퀴즈'], ['drawing', '그림 퀴즈']] },
        { type: 'toggle', key: 'bgm', label: 'BGM 사용하기' },
        { type: 'range', key: 'bgOpacity', label: '배경 투명도', min: 0, max: 100, unit: '%' },
        { type: 'seg', key: 'fontScale', label: '글자 크기', options: FONT_SCALE },
        { type: 'color', key: 'nickColor', label: '닉네임 색' },
        { type: 'color', key: 'prizeColor', label: '상금 색' },
      ],
    },
  ],
  toonGacha: [],
  toonWallpaper: [],
  toonCrew: [],
  chearAlert: [],
  // 치어 위젯 페이지 주소에 붙이는 값 (src/api/chear.ts chearWidgetUrl)
  chearChat: [
    {
      id: 'look',
      label: '모양',
      fields: [
        { type: 'seg', key: 'theme', label: '배경', options: [['transparent', '투명'], ['dark', '어둡게'], ['light', '밝게']] },
        { type: 'range', key: 'fontSize', label: '글자 크기', min: 12, max: 24, unit: 'px' },
        { type: 'range', key: 'fade', label: '채팅이 사라지는 시간 (0 = 계속 보이기)', min: 0, max: 60, unit: '초' },
        { type: 'toggle', key: 'badges', label: '배지 보이기' },
        { type: 'toggle', key: 'donation', label: '후원·구독 메시지 보이기' },
      ],
    },
  ],
};
