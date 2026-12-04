// 투네이션 위젯 목록과 설정 항목 (스트림랩스 위젯 관리 방식).
// - 위젯 메뉴 / 소스 추가 [위젯] 탭: 묶음별 카드 → 고르면 오른쪽에 설명·미리보기·[장면에 추가]
// - 위젯 설정 창: 위쪽 미리보기, 왼쪽 메뉴(탭), 오른쪽 설정 항목, 아래 [웹에서 관리] [변경 되돌리기] [닫기]
// 위젯 설정은 계정 단위다 (같은 위젯을 여러 장면에 넣어도 설정은 하나). 지금은 이 PC에 저장하고, 서버 API가 열리면 계정에 저장한다.
import type { MediaKind, WidgetKind } from '../store';

export interface WidgetInfo {
  kind: WidgetKind;
  short: string;
  description: string;
  /** 크리에이터 페이지의 이 위젯 설정 주소 (웹에서 관리) */
  web: string;
}

export const WIDGET_GROUPS: { id: string; title: string; kinds: WidgetKind[] }[] = [
  { id: 'essential', title: '필수 위젯', kinds: ['toonAlert', 'toonChat', 'toonVideo'] },
  { id: 'interactive', title: '참여', kinds: ['toonVote', 'toonRoulette', 'toonCrew'] },
  { id: 'goals', title: '목표', kinds: ['toonGoal'] },
  { id: 'flair', title: '꾸미기', kinds: ['toonRank', 'toonTicker'] },
];

const DASH = 'https://toon.at/dashboard';

export const WIDGET_INFO: Record<WidgetKind, WidgetInfo> = {
  toonAlert: { kind: 'toonAlert', short: '후원·구독·팔로우 알림', description: '후원이 들어오면 방송 화면에 알림을 띄우고 메시지를 읽어 줘요. 텍스트·음성·영상 후원과 플랫폼 알림(구독·팔로우)을 한 위젯에서 보여요.', web: `${DASH}/alertbox` },
  toonChat: { kind: 'toonChat', short: '방송 채팅 표시', description: '트위치·치지직·유튜브 채팅을 방송 화면에 보여 줘요. 테마·글자 크기·줄 수를 정하고 봇 채팅을 숨길 수 있어요.', web: `${DASH}/chatbox` },
  toonVideo: { kind: 'toonVideo', short: '영상 후원 재생', description: '시청자가 후원과 함께 보낸 영상을 방송 화면에서 재생해요. 최대 재생 시간과 최소 금액을 정할 수 있어요.', web: `${DASH}/video` },
  toonVote: { kind: 'toonVote', short: '시청자 투표', description: '투표를 열면 시청자가 후원으로 표를 던지고, 결과가 실시간 막대로 보여요.', web: `${DASH}/vote` },
  toonRoulette: { kind: 'toonRoulette', short: '후원 룰렛', description: '정한 금액을 후원하면 룰렛이 돌아가고 당첨 항목이 나와요. 항목과 확률은 웹에서 자세히 정할 수 있어요.', web: `${DASH}/roulette` },
  toonCrew: { kind: 'toonCrew', short: '크루 후원 순위', description: '크루 후원 중 멤버별 점수·순위를 방송 화면에 보여 줘요.', web: `${DASH}/crew` },
  toonGoal: { kind: 'toonGoal', short: '후원 목표 막대', description: '오늘의 후원 목표와 지금까지 모인 금액을 막대로 보여 줘요.', web: `${DASH}/goal` },
  toonRank: { kind: 'toonRank', short: '후원 순위', description: '오늘(또는 이번 달) 가장 많이 후원한 시청자 순위를 보여 줘요.', web: `${DASH}/rank` },
  toonTicker: { kind: 'toonTicker', short: '흐르는 후원 자막', description: '최근 후원을 화면 아래에 흐르는 자막으로 보여 줘요.', web: `${DASH}/ticker` },
};

export const MEDIA_GROUPS: { id: string; title: string; kinds: MediaKind[] }[] = [
  { id: 'capture', title: '화면 캡처', kinds: ['game', 'display', 'window'] },
  { id: 'av', title: '카메라', kinds: ['webcam'] },
  { id: 'media', title: '미디어·글자', kinds: ['image', 'media', 'color', 'text', 'browser'] },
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
};

// ------------------------------------------------------------------ 위젯 설정 항목

export type Field =
  | { type: 'range'; key: string; label: string; min: number; max: number; step?: number; unit?: string }
  | { type: 'number'; key: string; label: string; unit?: string }
  | { type: 'text'; key: string; label: string; placeholder?: string; hint?: string }
  | { type: 'toggle'; key: string; label: string; desc?: string }
  | { type: 'select'; key: string; label: string; options: [string, string][] }
  | { type: 'seg'; key: string; label: string; options: [string, string][] }
  | { type: 'color'; key: string; label: string };

export interface WidgetTab {
  id: string;
  label: string;
  fields: Field[];
}

export const WIDGET_TABS: Record<WidgetKind, WidgetTab[]> = {
  toonAlert: [
    {
      id: 'general',
      label: '일반 설정',
      fields: [
        { type: 'seg', key: 'layout', label: '배치', options: [['above', '이미지 위 글자'], ['side', '이미지 옆 글자']] },
        { type: 'range', key: 'duration', label: '표시 시간', min: 2, max: 15, unit: '초' },
        { type: 'seg', key: 'effect', label: '등장 효과', options: [['bounce', '통통'], ['fade', '서서히'], ['slide', '밀어서']] },
        { type: 'range', key: 'fontSize', label: '글자 크기', min: 16, max: 48, unit: 'px' },
        { type: 'color', key: 'highlight', label: '강조 글자 색 (닉네임·금액)' },
        { type: 'color', key: 'textColor', label: '메시지 글자 색' },
      ],
    },
    {
      id: 'donation',
      label: '후원 알림',
      fields: [
        { type: 'number', key: 'minAmount', label: '최소 금액', unit: '캐시 이상' },
        { type: 'toggle', key: 'tts', label: 'TTS로 읽기', desc: '후원 메시지를 음성으로 읽어요' },
        { type: 'select', key: 'ttsVoice', label: 'TTS 목소리', options: [['여성 1', '여성 1'], ['여성 2', '여성 2'], ['남성 1', '남성 1']] },
        { type: 'select', key: 'sound', label: '알림음', options: [['기본 알림음', '기본 알림음'], ['띠링', '띠링'], ['박수', '박수'], ['없음', '없음']] },
        { type: 'range', key: 'soundVolume', label: '알림음 볼륨', min: 0, max: 100, unit: '%' },
      ],
    },
    {
      id: 'video',
      label: '영상 후원',
      fields: [
        { type: 'toggle', key: 'video', label: '영상 후원 알림 보이기' },
        { type: 'range', key: 'videoMax', label: '최대 재생 시간', min: 10, max: 300, step: 10, unit: '초' },
      ],
    },
    {
      id: 'platform',
      label: '플랫폼 알림',
      fields: [
        { type: 'toggle', key: 'follow', label: '팔로우 알림', desc: '트위치 팔로우·치지직 팔로우' },
        { type: 'toggle', key: 'subscribe', label: '구독 알림', desc: '유튜브 구독·트위치 구독' },
      ],
    },
  ],
  toonChat: [
    {
      id: 'display',
      label: '표시',
      fields: [
        { type: 'seg', key: 'theme', label: '테마', options: [['basic', '기본'], ['bubble', '말풍선'], ['neon', '네온'], ['minimal', '깔끔']] },
        { type: 'range', key: 'fontSize', label: '글자 크기', min: 12, max: 36, unit: 'px' },
        { type: 'range', key: 'lines', label: '표시 줄 수', min: 4, max: 30, unit: '줄' },
        { type: 'color', key: 'background', label: '배경색' },
        { type: 'range', key: 'bgOpacity', label: '배경 진하기', min: 0, max: 100, unit: '%' },
        { type: 'range', key: 'fadeOut', label: '채팅 사라지는 시간 (0 = 안 사라짐)', min: 0, max: 60, unit: '초' },
      ],
    },
    {
      id: 'filter',
      label: '필터',
      fields: [
        { type: 'toggle', key: 'hideBots', label: '봇 숨기기', desc: 'Nightbot 같은 봇 채팅을 숨겨요' },
        { type: 'toggle', key: 'showBadges', label: '배지 보이기', desc: '구독·관리자 배지' },
      ],
    },
  ],
  toonGoal: [
    {
      id: 'goal',
      label: '목표 설정',
      fields: [
        { type: 'text', key: 'title', label: '제목' },
        { type: 'number', key: 'target', label: '목표 금액', unit: '캐시' },
        { type: 'number', key: 'current', label: '시작 금액', unit: '캐시' },
        { type: 'text', key: 'endDate', label: '끝나는 날 (비우면 계속)', placeholder: '2026-12-31' },
      ],
    },
    {
      id: 'visual',
      label: '모양',
      fields: [
        { type: 'seg', key: 'layout', label: '배치', options: [['standard', '기본'], ['condensed', '좁게']] },
        { type: 'color', key: 'barColor', label: '막대 색' },
        { type: 'color', key: 'textColor', label: '글자 색' },
        { type: 'range', key: 'thickness', label: '막대 두께', min: 32, max: 128, step: 4, unit: 'px' },
      ],
    },
  ],
  toonVote: [
    {
      id: 'visual',
      label: '모양',
      fields: [
        { type: 'toggle', key: 'showPercent', label: '비율 보이기' },
        { type: 'toggle', key: 'showCount', label: '표 수 보이기' },
        { type: 'color', key: 'barColor', label: '막대 색' },
        { type: 'range', key: 'fontSize', label: '글자 크기', min: 12, max: 32, unit: 'px' },
      ],
    },
  ],
  toonRoulette: [
    {
      id: 'items',
      label: '룰렛 항목',
      fields: [
        { type: 'text', key: 'items', label: '항목 (쉼표로 구분)', hint: '확률은 크리에이터 페이지에서 정해요' },
        { type: 'number', key: 'price', label: '한 번 돌리는 금액', unit: '캐시' },
        { type: 'range', key: 'spinSeconds', label: '돌아가는 시간', min: 2, max: 15, unit: '초' },
      ],
    },
    { id: 'sound', label: '소리', fields: [{ type: 'toggle', key: 'sound', label: '룰렛 소리' }] },
  ],
  toonCrew: [
    {
      id: 'display',
      label: '표시',
      fields: [
        { type: 'range', key: 'rows', label: '표시 인원', min: 3, max: 10, unit: '명' },
        { type: 'toggle', key: 'showScore', label: '점수 보이기' },
        { type: 'seg', key: 'period', label: '기간', options: [['today', '오늘'], ['session', '이번 크루 후원']] },
      ],
    },
  ],
  toonRank: [
    {
      id: 'display',
      label: '표시',
      fields: [
        { type: 'text', key: 'title', label: '제목' },
        { type: 'range', key: 'rows', label: '표시 인원', min: 3, max: 10, unit: '명' },
        { type: 'seg', key: 'period', label: '기간', options: [['today', '오늘'], ['month', '이번 달']] },
        { type: 'toggle', key: 'showAmount', label: '금액 보이기' },
      ],
    },
  ],
  toonTicker: [
    {
      id: 'display',
      label: '표시',
      fields: [
        { type: 'range', key: 'count', label: '보일 후원 수', min: 3, max: 30, unit: '개' },
        { type: 'range', key: 'speed', label: '흐르는 속도', min: 1, max: 10 },
        { type: 'range', key: 'fontSize', label: '글자 크기', min: 14, max: 48, unit: 'px' },
        { type: 'color', key: 'background', label: '배경색' },
        { type: 'range', key: 'bgOpacity', label: '배경 진하기', min: 0, max: 100, unit: '%' },
      ],
    },
  ],
  toonVideo: [
    {
      id: 'play',
      label: '재생',
      fields: [
        { type: 'range', key: 'maxSeconds', label: '최대 재생 시간', min: 10, max: 300, step: 10, unit: '초' },
        { type: 'number', key: 'minAmount', label: '최소 금액', unit: '캐시 이상' },
        { type: 'range', key: 'volume', label: '볼륨', min: 0, max: 100, unit: '%' },
        { type: 'toggle', key: 'showInfo', label: '후원자·제목 보이기' },
      ],
    },
  ],
};
