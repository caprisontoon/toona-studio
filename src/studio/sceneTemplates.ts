// 에이전트 장면 만들기 틀 (순수 함수, 시험: agentBrain.test.ts).
// 방송 종류(게임·토크·노래·그림)와 쉬는 장면(대기·자리 비움·엔딩)마다 소스 배치를 정해 둔다.
// 게임은 게임 이름을 알아들으면 그 게임 화면의 중요한 곳(미니맵·스킬창 등)을 피해 웹캠을 둔다.
import type { Rect, SourceKind } from './store';

export type TemplateId = 'game' | 'talk' | 'music' | 'drawing' | 'waiting' | 'away' | 'ending';

export interface TemplateSource {
  kind: SourceKind;
  rect: Rect;
  /** 소스 이름 (없으면 종류 이름) */
  name?: string;
  /** 텍스트 소스 글자 */
  text?: string;
  /** 배경 색 (단색 소스) */
  color?: string;
  locked?: boolean;
  /** 계획 카드에 보일 설명 (어디에 왜) */
  desc: string;
}

export interface SceneTemplate {
  id: TemplateId;
  /** 새 장면 이름 */
  name: string;
  /** 고르기 화면 이름 */
  label: string;
  desc: string;
  sources: TemplateSource[];
}

/** 게임마다 웹캠 둘 곳 (게임 화면의 중요한 곳을 피해서) */
const GAMES: { re: RegExp; name: string; cam: Rect; camDesc: string }[] = [
  { re: /((?<![가-힣])롤|리그\s*오브|lol\b|league)/i, name: '롤', cam: { x: 0.015, y: 0.04, w: 0.2, h: 0.22 }, camDesc: '왼쪽 위 · 미니맵·스킬창을 가리지 않게' },
  { re: /(발로|valorant)/i, name: '발로란트', cam: { x: 0.015, y: 0.62, w: 0.2, h: 0.22 }, camDesc: '왼쪽 아래 · 미니맵·탄창을 가리지 않게' },
  { re: /(배그|배틀\s*그라운드|pubg)/i, name: '배그', cam: { x: 0.015, y: 0.04, w: 0.2, h: 0.22 }, camDesc: '왼쪽 위 · 미니맵·나침반을 가리지 않게' },
  { re: /(메이플)/, name: '메이플', cam: { x: 0.785, y: 0.06, w: 0.2, h: 0.22 }, camDesc: '오른쪽 위 · 스킬창·채팅창을 가리지 않게' },
  { re: /(로아|로스트\s*아크)/, name: '로스트아크', cam: { x: 0.785, y: 0.3, w: 0.2, h: 0.22 }, camDesc: '오른쪽 가운데 · 스킬창·미니맵을 가리지 않게' },
  { re: /(오버\s*워치|overwatch)/i, name: '오버워치', cam: { x: 0.015, y: 0.62, w: 0.2, h: 0.22 }, camDesc: '왼쪽 아래 · 체력·궁극기를 가리지 않게' },
  { re: /(마크|마인\s*크래프트|minecraft)/i, name: '마인크래프트', cam: { x: 0.785, y: 0.04, w: 0.2, h: 0.22 }, camDesc: '오른쪽 위 · 단축 바를 가리지 않게' },
  { re: /(피파|fc\s*온라인|fc\s*24|fc\s*25|축구\s*게임)/i, name: 'FC', cam: { x: 0.785, y: 0.62, w: 0.2, h: 0.22 }, camDesc: '오른쪽 아래 · 점수판·미니맵을 가리지 않게' },
];

const CAM_DEFAULT = { cam: { x: 0.785, y: 0.73, w: 0.2, h: 0.22 }, camDesc: '오른쪽 아래' };

/** 말에서 게임 이름 찾기 (모르는 게임이면 null) */
export function findGame(t: string) {
  return GAMES.find((g) => g.re.test(t)) ?? null;
}

function gameTemplate(t: string): SceneTemplate {
  const g = findGame(t);
  const { cam, camDesc } = g ?? CAM_DEFAULT;
  const left = cam.x < 0.5;
  return {
    id: 'game',
    name: g ? `${g.name} 게임` : '게임 방송',
    label: '게임 방송',
    desc: '게임 화면을 크게, 웹캠·알림·채팅은 가장자리에',
    sources: [
      { kind: 'toonAlert', rect: { x: 0.31, y: 0.06, w: 0.38, h: 0.3 }, desc: '위쪽 가운데 · 후원 알림' },
      { kind: 'webcam', rect: cam, desc: camDesc },
      { kind: 'toonChat', rect: left ? { x: 0.785, y: 0.3, w: 0.2, h: 0.4 } : { x: 0.015, y: 0.3, w: 0.2, h: 0.4 }, desc: `${left ? '오른쪽' : '왼쪽'} 가운데 · 채팅` },
      { kind: 'toonGoal', rect: { x: 0.36, y: 0.9, w: 0.28, h: 0.07 }, desc: '아래쪽 가운데 · 후원 목표' },
      { kind: 'game', rect: { x: 0, y: 0, w: 1, h: 1 }, locked: true, desc: g ? `화면 전체 · ${g.name}` : '화면 전체 · 게임 창' },
    ],
  };
}

const T: Record<Exclude<TemplateId, 'game'>, SceneTemplate> = {
  talk: {
    id: 'talk',
    name: '토크 방송',
    label: '토크 · 저챗',
    desc: '웹캠을 크게, 채팅을 옆에 두고 이야기하는 방송',
    sources: [
      { kind: 'toonAlert', rect: { x: 0.31, y: 0.04, w: 0.38, h: 0.28 }, desc: '위쪽 가운데 · 후원 알림' },
      { kind: 'toonGoal', rect: { x: 0.04, y: 0.04, w: 0.25, h: 0.08 }, desc: '왼쪽 위 · 후원 목표' },
      { kind: 'toonChat', rect: { x: 0.7, y: 0.18, w: 0.27, h: 0.66 }, desc: '오른쪽 · 채팅' },
      { kind: 'webcam', rect: { x: 0.04, y: 0.18, w: 0.63, h: 0.72 }, desc: '왼쪽 크게 · 얼굴' },
      { kind: 'color', rect: { x: 0, y: 0, w: 1, h: 1 }, color: '#111827', locked: true, desc: '배경' },
    ],
  },
  music: {
    id: 'music',
    name: '노래 방송',
    label: '노래 · 연주',
    desc: '웹캠을 가운데, 신청곡을 받는 후원 알림과 채팅',
    sources: [
      { kind: 'toonAlert', rect: { x: 0.31, y: 0.03, w: 0.38, h: 0.26 }, desc: '위쪽 가운데 · 신청곡 알림' },
      { kind: 'toonRecent', rect: { x: 0.04, y: 0.9, w: 0.5, h: 0.07 }, desc: '아래쪽 · 최근 후원' },
      { kind: 'toonChat', rect: { x: 0.74, y: 0.2, w: 0.23, h: 0.62 }, desc: '오른쪽 · 채팅' },
      { kind: 'webcam', rect: { x: 0.14, y: 0.16, w: 0.58, h: 0.7 }, desc: '가운데 크게 · 노래하는 모습' },
      { kind: 'color', rect: { x: 0, y: 0, w: 1, h: 1 }, color: '#1e1b4b', locked: true, desc: '배경' },
    ],
  },
  drawing: {
    id: 'drawing',
    name: '그림 방송',
    label: '그림 · 작업',
    desc: '작업 화면을 크게, 웹캠은 작게 구석에',
    sources: [
      { kind: 'toonAlert', rect: { x: 0.31, y: 0.04, w: 0.38, h: 0.26 }, desc: '위쪽 가운데 · 후원 알림' },
      { kind: 'webcam', rect: { x: 0.81, y: 0.76, w: 0.17, h: 0.2 }, desc: '오른쪽 아래 작게 · 손·얼굴' },
      { kind: 'toonChat', rect: { x: 0.81, y: 0.06, w: 0.17, h: 0.66 }, desc: '오른쪽 · 채팅' },
      { kind: 'window', rect: { x: 0.01, y: 0.02, w: 0.78, h: 0.96 }, locked: true, desc: '왼쪽 크게 · 그림 프로그램 창' },
    ],
  },
  waiting: {
    id: 'waiting',
    name: '방송 대기 화면',
    label: '방송 대기 화면',
    desc: '방송을 켜고 시작하기 전까지 보여 줄 화면',
    sources: [
      { kind: 'text', rect: { x: 0.2, y: 0.42, w: 0.6, h: 0.1 }, text: '잠시 후 방송이 시작됩니다', desc: '가운데 · 안내 글' },
      { kind: 'toonChat', rect: { x: 0.7, y: 0.6, w: 0.27, h: 0.36 }, desc: '오른쪽 아래 · 채팅 (먼저 온 시청자와 인사)' },
      { kind: 'toonAlert', rect: { x: 0.31, y: 0.06, w: 0.38, h: 0.28 }, desc: '위쪽 가운데 · 후원 알림' },
      { kind: 'color', rect: { x: 0, y: 0, w: 1, h: 1 }, color: '#0f172a', locked: true, desc: '배경' },
    ],
  },
  away: {
    id: 'away',
    name: '잠시 자리 비움',
    label: '자리 비움',
    desc: '화장실·식사 등 잠깐 쉴 때 보여 줄 화면',
    sources: [
      { kind: 'text', rect: { x: 0.2, y: 0.42, w: 0.6, h: 0.1 }, text: '잠시 자리를 비웠어요. 곧 돌아올게요!', desc: '가운데 · 안내 글' },
      { kind: 'toonChat', rect: { x: 0.7, y: 0.6, w: 0.27, h: 0.36 }, desc: '오른쪽 아래 · 채팅' },
      { kind: 'toonAlert', rect: { x: 0.31, y: 0.06, w: 0.38, h: 0.28 }, desc: '위쪽 가운데 · 후원 알림' },
      { kind: 'color', rect: { x: 0, y: 0, w: 1, h: 1 }, color: '#172554', locked: true, desc: '배경' },
    ],
  },
  ending: {
    id: 'ending',
    name: '방송 엔딩',
    label: '엔딩',
    desc: '방송을 마치며 후원해 준 분들께 인사하는 화면',
    sources: [
      { kind: 'text', rect: { x: 0.15, y: 0.12, w: 0.7, h: 0.1 }, text: '오늘도 함께해 주셔서 감사해요!', desc: '위쪽 · 인사 글' },
      { kind: 'toonRank', rect: { x: 0.3, y: 0.28, w: 0.4, h: 0.5 }, desc: '가운데 · 오늘의 후원 순위' },
      { kind: 'toonChat', rect: { x: 0.74, y: 0.3, w: 0.23, h: 0.6 }, desc: '오른쪽 · 채팅' },
      { kind: 'color', rect: { x: 0, y: 0, w: 1, h: 1 }, color: '#0f172a', locked: true, desc: '배경' },
    ],
  },
};

/** 고르기 카드 순서 */
export const TEMPLATE_IDS: TemplateId[] = ['game', 'talk', 'music', 'drawing', 'waiting', 'away', 'ending'];

/** 말에서 장면 종류 고르기 (모르면 null → 고르기 카드) */
export function pickTemplate(t: string): SceneTemplate | null {
  if (findGame(t) || /게임/.test(t)) return gameTemplate(t);
  if (/(토크|저챗|저스트\s*채팅|소통|수다|이야기)/.test(t)) return T.talk;
  if (/(노래|음악|연주|노방|싱잉)/.test(t)) return T.music;
  if (/(그림|드로잉|작업|일러스트|공부|캠\s*스터디)/.test(t)) return T.drawing;
  if (/(자리\s*비움|잠깐|쉬는|휴식|brb)/i.test(t)) return T.away;
  if (/(엔딩|마무리|끝인사|종료\s*화면)/.test(t)) return T.ending;
  if (/(대기|시작\s*전|오프닝)/.test(t)) return T.waiting;
  return null;
}

export function templateById(id: TemplateId, t = ''): SceneTemplate {
  return id === 'game' ? gameTemplate(t) : T[id];
}

/** 같은 이름이 있으면 "이름 2"처럼 */
export function uniqueSceneName(name: string, taken: string[]) {
  if (!taken.includes(name)) return name;
  for (let i = 2; ; i++) if (!taken.includes(`${name} ${i}`)) return `${name} ${i}`;
}
