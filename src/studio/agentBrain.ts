// 에이전트가 말을 알아듣는 규칙 (순수 함수, 시험: agentBrain.test.ts).
// - 지금은 정해진 말을 규칙으로 알아듣는다. 실제 AI로 바꾸면 detectIntent 자리를 AI의 도구 고르기가 맡는다.
// - 한 번에 여러 가지: "마이크 끄고 대기 화면으로 바꿔 줘" → 두 명령으로 나눠 계획 카드 두 개
// - 못 알아들으면 비슷한 명령을 골라 "이걸 말씀하신 건가요?"로 보여 준다
// - 상황(방송 전 · 방송 중 · 방송 끝)마다 할 만한 일을 먼저 보여 준다
import { findHelpTopic, type HelpTopic } from './agentHelp';

export type Phase = 'before' | 'live' | 'after';

export type Intent =
  | { id: 'help' }
  | { id: 'checks' }
  | { id: 'scene'; text: string }
  | { id: 'away' }
  | { id: 'back' }
  | { id: 'thanks' }
  | { id: 'recap' }
  | { id: 'clip' }
  | { id: 'mic'; muted: boolean }
  | { id: 'alerts'; pause: boolean; minutes: number }
  | { id: 'notice'; text: string | null; show: boolean | null }
  | { id: 'optimize' }
  | { id: 'diagnose' }
  | { id: 'trouble'; topic: HelpTopic }
  | { id: 'start' }
  | { id: 'stop' }
  | { id: 'switch'; name: string }
  | { id: 'settings'; text: string };

/** 따옴표 안 글자 ("…" '…' 「…」 『…』) */
export function quoted(t: string): string | null {
  const m = /["“”'‘’「『]([^"“”'‘’」』]+)["“”'‘’」』]/.exec(t);
  return m ? m[1].trim() : null;
}

/** 명령 하나 알아듣기. 설정 바꾸기는 agentSettings.planSettings가 따로 본다 → 'settings' */
export function detectIntent(raw: string): Intent | null {
  const t = raw.trim();
  if (!t) return null;
  if (/^(도움말|도와\s*줘|help|\?)$|뭐\s*(할\s*수|해\s*줄\s*수|가\s*돼|되)|할\s*수\s*있는\s*(거|일|것)|사용법|명령어/.test(t)) return { id: 'help' };
  if (/(돌아왔|복귀|다시\s*시작할게|자리\s*비움\s*(끝|해제|풀))/.test(t)) return { id: 'back' };
  if (/(자리\s*비|잠깐|잠시).*(비울|쉴|갔다|다녀|화장실|밥|식사)|자리\s*비움(?!\s*(장면|화면))|brb/i.test(t)) return { id: 'away' };
  if (/(감사|고마|인사).*(목록|리스트|못\s*한|안\s*한|할\s*사람|누구)|누가\s*후원|후원\s*(목록|리스트|온\s*거|들어온)|놓친\s*후원/.test(t)) return { id: 'thanks' };
  if (/(정리|요약|결산|리포트|보고서|어땠|통계\s*요약)/.test(t) && /(방송|오늘|후원)/.test(t)) return { id: 'recap' };
  if (/(클립|하이라이트|방금.*(저장|남겨)|리플레이\s*저장|명장면)/.test(t)) return { id: 'clip' };
  // 공지: 공지 글 안의 낱말("점검 후 9시 시작")이 다른 명령으로 읽히지 않게 먼저 본다
  if (/공지/.test(t)) {
    const show = /(숨겨|숨기|꺼|내려|지워|없애)/.test(t) ? false : /(띄워|보여|켜|올려)/.test(t) ? true : null;
    const q = quoted(t) ?? /공지\s*(?:를|을)?\s*[:：]\s*(.+)$/.exec(t)?.[1]?.trim() ?? /(.+?)\s*(?:라고|이라고|로|으로)\s*공지/.exec(t)?.[1]?.trim() ?? null;
    return { id: 'notice', text: q, show };
  }
  // 문제 해결: 설정 이야기보다 먼저 ("마이크 소리가 작아요"를 볼륨 설정으로 읽지 않게)
  const topic = findHelpTopic(t);
  if (topic) return { id: 'trouble', topic };
  if (/점검|체크|확인해|준비\s*됐|이상\s*없/.test(t)) return { id: 'checks' };
  // "마이크 꺼져 있어?"·"방송 시작한 지 얼마나 됐어?" 같은 물음은 켜고 끄는 명령이 아니다
  const asking = isQuestion(t);
  // 푸는 말(풀어·해제·다시 켜)을 먼저 본다: "음소거 풀어 줘"를 끄기로 읽지 않게
  if (!asking && /알림.*(풀|해제|재개|다시|켜)/.test(t)) return { id: 'alerts', pause: false, minutes: 0 };
  if (!asking && /알림.*(멈|정지|일시|꺼|끄)/.test(t)) return { id: 'alerts', pause: true, minutes: pauseMinutes(t) };
  if (!asking && /마이크.*(풀|해제|켜|켬|살려)/.test(t)) return { id: 'mic', muted: false };
  if (!asking && /마이크.*(꺼|끄|끔|음소거|뮤트)/.test(t)) return { id: 'mic', muted: true };
  if (!asking && /방송\s*(시작|켜)(?!한\s*지)/.test(t)) return { id: 'start' };
  if (!asking && /방송\s*(종료|끝내|끄|꺼|마칠|마무리\s*할게)/.test(t)) return { id: 'stop' };
  if (/최적화/.test(t)) return { id: 'optimize' };
  if (/(끊김|끊겨|끊기|끊긴|버벅|렉|프레임\s*드랍|드롭|통계)/.test(t)) return { id: 'diagnose' };
  // 장면 만들기. "게임 장면으로 바꿔 줘"(장면 바꾸기)·"후원 오면 … 장면으로"(후원 장면 규칙)는 빼고 설정 쪽에서 본다
  const making = /(만들|구성|추가|짜\s*줘|세팅)/.test(t);
  const switching = !making && (!!switchTarget(t) || /후원.*(오면|들어오면)/.test(t));
  if (!switching && /(장면|화면|씬).*(만들|구성|추가|짜\s*줘|세팅)|(방송|게임).*(세팅|장면)/.test(t)) return { id: 'scene', text: t };
  return { id: 'settings', text: t };
}

/** 물음인지 (해 달라는 말 없이 물음표·"있어?"·"됐어?"로 끝남) */
function isQuestion(t: string) {
  if (/(줘|주세요|해\s*봐|하자|할게|해$)/.test(t)) return false;
  return /\?$|(있어|있나|있니|됐어|됐나|돼\s*있어|인가|일까|얼마나|언제)\s*[?요]?$/.test(t);
}

/** 알림 멈출 시간 (분). "1시간" → 60, 말이 없으면 5분 */
function pauseMinutes(t: string) {
  const h = /(\d+)\s*시간/.exec(t);
  if (h) return Number(h[1]) * 60;
  return Number(/(\d+)\s*분/.exec(t)?.[1] ?? 5);
}

/** 장면 이름으로 바꾸기 ("대기 화면으로 바꿔 줘")는 설정 말이 아닐 때만 본다 */
export function switchTarget(t: string): string | null {
  const m = /(.+?)\s*(?:장면|화면|씬)?\s*(?:으로|로)\s*(?:바꿔|전환|넘어가|가\s*줘|가자|변경)/.exec(t);
  return m ? m[1].trim() : null;
}

/**
 * 한 문장에 여러 명령: "마이크 끄고 대기 화면으로 바꿔 줘" → ["마이크 끄", "대기 화면으로 바꿔 줘"].
 * 나눈 조각이 모두 명령으로 알아들어질 때만 나눈다 (아니면 [원문]).
 */
export function splitCommands(t: string, known: (piece: string) => boolean): string[] {
  // 따옴표 안("오늘은 10시까지, 내일은 쉬어요")은 나누지 않는다: 자리표시로 바꿨다가 되돌린다
  const quotes: string[] = [];
  const masked = t.replace(/["“'‘「『][^"“”'‘’」』]*["”'’」』]/g, (q) => `\u0000${quotes.push(q) - 1}\u0000`);
  const unmask = (x: string) => x.replace(/\u0000(\d+)\u0000/g, (_, i) => quotes[Number(i)]);
  const parts = masked
    .split(/\s*(?:그리고|그\s*다음에?|다음에|그러고\s*나서|,|·|\n)\s*|(?<=[끄켜바꾸줄높낮올내멈숨띄])고\s+|(?<=해\s?주)고\s+|(?<=[하해])고\s+/)
    .map((x) => unmask(x).trim())
    .filter((x) => x.length > 1);
  if (parts.length < 2) return [t];
  return parts.every(known) ? parts : [t];
}

// ------------------------------------------------------------------ 할 수 있는 일 (도움말 카드 · 비슷한 명령 찾기)

export interface Capability {
  label: string;
  /** 눌렀을 때 보낼 말 */
  say: string;
  /** 비슷한 말 찾기에 쓰는 낱말 */
  words: string[];
}

export const CAPABILITIES: { group: string; items: Capability[] }[] = [
  {
    group: '방송 준비',
    items: [
      { label: '방송 전 점검', say: '방송 전 점검해 줘', words: ['점검', '확인', '준비', '체크', '시작 전'] },
      { label: '장면 만들기 (게임·토크·노래·그림)', say: '장면 만들어 줘', words: ['장면', '화면', '씬', '구성', '배치', '레이아웃', '만들'] },
      { label: '자동 최적화', say: '자동 최적화 해 줘', words: ['최적화', '화질', '추천', '설정', '컴퓨터', '사양'] },
      { label: '송출 화질 바꾸기', say: '1080p 60프레임으로 바꿔 줘', words: ['1080', '720', '프레임', 'fps', '비트레이트', '해상도', '화질', '인코더'] },
    ],
  },
  {
    group: '방송 중',
    items: [
      { label: '잠깐 자리 비우기', say: '잠깐 자리 비울게', words: ['자리', '비움', '쉬', '화장실', '밥', '잠깐', '휴식'] },
      { label: '후원 감사 목록', say: '감사 못 한 후원 보여 줘', words: ['감사', '후원', '목록', '고마', '인사', '놓친'] },
      { label: '방금 장면 저장 (클립)', say: '방금 장면 저장해 줘', words: ['클립', '저장', '하이라이트', '리플레이', '방금', '명장면'] },
      { label: '공지 바꾸기', say: '공지 "오늘은 10시까지 방송해요"로 바꿔 줘', words: ['공지', '안내', '문구', '글자', '텍스트'] },
      { label: '마이크 끄기·켜기', say: '마이크 꺼 줘', words: ['마이크', '음소거', '뮤트', '목소리'] },
      { label: '알림 잠깐 멈추기', say: '알림 5분 멈춰 줘', words: ['알림', '멈춰', '정지', '일시'] },
      { label: '후원 오면 장면 바꾸기', say: '만 원 넘는 후원 오면 대기 화면으로 10초 바꿔 줘', words: ['후원', '오면', '규칙', '장면 전환'] },
    ],
  },
  {
    group: '문제 해결',
    items: [
      { label: '방송이 끊겨요', say: '왜 끊기는지 봐 줘', words: ['끊김', '끊겨', '렉', '버벅', '드랍', '프레임'] },
      { label: '소리가 안 나가요', say: '방송에 소리가 안 나가요', words: ['소리', '안 나가', '안 들려', '무음', '오디오'] },
      { label: '소리가 두 번 들려요', say: '소리가 두 번 들려요', words: ['두 번', '에코', '겹쳐', '울려'] },
      { label: '마이크 잡음', say: '마이크 잡음이 들어가요', words: ['잡음', '노이즈', '키보드', '지직'] },
      { label: '화면이 검게 나와요', say: '방송 화면이 검게 나와요', words: ['검게', '까맣', '블랙', '안 잡혀', '게임 캡처'] },
      { label: '후원 알림이 안 떠요', say: '후원 알림이 안 떠요', words: ['알림', '안 떠', '안 나와', '도네'] },
      { label: '웹캠이 안 나와요', say: '웹캠이 안 나와요', words: ['웹캠', '캠', '카메라', '얼굴'] },
    ],
  },
  {
    group: '방송 뒤',
    items: [{ label: '오늘 방송 정리', say: '오늘 방송 정리해 줘', words: ['정리', '요약', '결산', '오늘', '리포트'] }],
  },
];

/** 못 알아들은 말과 비슷한 명령 (많이 겹치는 순서, 최대 3개) */
export function similar(t: string, max = 3): Capability[] {
  const s = t.replace(/\s+/g, ' ');
  const scored = CAPABILITIES.flatMap((g) => g.items).map((c) => ({ c, n: c.words.filter((w) => s.includes(w)).length }));
  return scored
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map((x) => x.c);
}

/** 상황 판단: 방송 중 → live, 방송이 끝나고 30분 안 → after, 나머지 → before */
export function phaseOf(p: { live: boolean; endedAt: number | null; now: number }): Phase {
  if (p.live) return 'live';
  if (p.endedAt && p.now - p.endedAt < 30 * 60_000) return 'after';
  return 'before';
}

export interface Suggestion {
  label: string;
  say: string;
}

/** 입력칸 위 추천 말 (상황마다 4개 안팎) */
export function suggestions(p: { phase: Phase; away: boolean; micMuted: boolean; checked: boolean; unthanked: number; replayOn: boolean }): Suggestion[] {
  if (p.phase === 'live') {
    const out: Suggestion[] = [];
    out.push(p.away ? { label: '돌아왔어요', say: '돌아왔어' } : { label: '잠깐 자리 비울게', say: '잠깐 자리 비울게' });
    out.push({ label: p.unthanked ? `감사 인사 ${p.unthanked}명` : '후원 감사 목록', say: '감사 못 한 후원 보여 줘' });
    out.push({ label: p.replayOn ? '방금 장면 저장' : '클립 준비 (리플레이)', say: '방금 장면 저장해 줘' });
    out.push(p.micMuted ? { label: '마이크 켜 줘', say: '마이크 켜 줘' } : { label: '마이크 꺼 줘', say: '마이크 꺼 줘' });
    out.push({ label: '왜 끊기는지 봐 줘', say: '왜 끊기는지 봐 줘' });
    return out;
  }
  if (p.phase === 'after') return [
    { label: '오늘 방송 정리', say: '오늘 방송 정리해 줘' },
    { label: p.unthanked ? `감사 인사 ${p.unthanked}명` : '후원 감사 목록', say: '감사 못 한 후원 보여 줘' },
    { label: '엔딩 장면 만들기', say: '엔딩 장면 만들어 줘' },
    { label: '할 수 있는 일', say: '뭐 할 수 있어?' },
  ];
  return [
    { label: p.checked ? '다시 점검하기' : '방송 전 점검', say: '방송 전 점검해 줘' },
    { label: '장면 만들기', say: '장면 만들어 줘' },
    { label: '소리가 안 나가요', say: '방송에 소리가 안 나가요' },
    { label: '자동 최적화', say: '자동 최적화 해 줘' },
    { label: '할 수 있는 일', say: '뭐 할 수 있어?' },
  ];
}

/** 마이크 알림: 방송 중 마이크가 이만큼 넘게 꺼져 있으면 */
export const MIC_REMIND_MS = 60_000;

/** 마이크가 오래 꺼져 있다고 알릴 때인지 (자리 비움 중이거나 이번에 끈 뒤 이미 알렸으면 아님) */
export function micReminderDue(p: { live: boolean; away: boolean; enabled: boolean; mutedSince: number | null; reminded: boolean; now: number }) {
  return p.live && !p.away && p.enabled && !p.reminded && p.mutedSince !== null && p.now - p.mutedSince >= MIC_REMIND_MS;
}

export const HELP_PHASE_LABEL: Record<Phase, string> = { before: '방송 전', live: '방송 중', after: '방송 끝 · 수고하셨어요' };
