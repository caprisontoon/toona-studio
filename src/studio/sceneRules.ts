// 후원 연동 장면 전환: "이런 후원이 오면 이 장면으로 N초" 규칙. 순수 함수만 (화면·실행 쪽은 donationScenes.ts).
// - 규칙은 계정이 아니라 이 PC 설정이다 (studioStore.sceneRules, 저장됨).
// - 여러 규칙이 맞으면 금액 기준이 가장 큰 규칙, 같으면 목록 위쪽.
// - 장면은 지금 장면 컬렉션의 id로 가리킨다. 없는 장면(지운 장면·다른 컬렉션)을 가리키는 규칙은 건너뛴다.
import type { Donation, DonationKind } from '../types';

/** 후원 종류 묶음 (규칙에서 고르는 단위) */
export type RuleKind = 'any' | 'text' | 'voice' | 'video' | 'signature' | 'roulette' | 'mini' | 'drawing' | 'mission' | 'platform';

export const RULE_KINDS: { id: RuleKind; label: string; kinds: DonationKind[] | 'all' }[] = [
  { id: 'any', label: '모든 후원·알림', kinds: 'all' },
  { id: 'text', label: '텍스트 후원', kinds: ['text', 'creatorTts'] },
  { id: 'voice', label: '음성 후원', kinds: ['voice'] },
  { id: 'video', label: '영상 후원', kinds: ['video'] },
  { id: 'signature', label: '시그니처 후원', kinds: ['signature'] },
  { id: 'roulette', label: '룰렛', kinds: ['roulette'] },
  { id: 'mini', label: '미니후원', kinds: ['mini'] },
  { id: 'drawing', label: '그림 후원', kinds: ['drawing'] },
  { id: 'mission', label: '퀘스트·투표·위시리스트·럭키박스', kinds: ['quest', 'vote', 'wishlist', 'luckybox', 'gift'] },
  {
    id: 'platform',
    label: '다른 플랫폼 구독·후원 알림',
    kinds: ['ytSubscribe', 'ytSuperchat', 'ytMembership', 'chzzkSubscribe', 'chzzkCheese', 'twitchSubscribe', 'twitchFollow', 'twitchBits', 'twitchGiftSub', 'twitchGiftSubCount', 'twitchRaid'],
  },
];

/** 장면을 띄워 둘 시간(초). 0 = 돌아가지 않고 그대로 둠 */
export const RULE_SECONDS = [5, 10, 15, 30, 60, 0] as const;
export const MAX_RULES = 10;

export interface SceneRule {
  id: string;
  enabled: boolean;
  kind: RuleKind;
  /** 이 금액(캐시) 이상일 때만. 0 = 금액 상관없음 */
  minCash: number;
  sceneId: string;
  seconds: number;
}

export interface SceneRules {
  /** 기능 전체 켜기 */
  enabled: boolean;
  /** 방송 중일 때만 바꾸기 */
  liveOnly: boolean;
  rules: SceneRule[];
}

export const DEFAULT_SCENE_RULES: SceneRules = { enabled: false, liveOnly: true, rules: [] };

const KIND_IDS = new Set(RULE_KINDS.map((k) => k.id));

/** 저장된 값 다듬기 */
export function normalizeSceneRules(v: unknown): SceneRules {
  const r = (v && typeof v === 'object' ? v : {}) as Partial<SceneRules>;
  const rules: SceneRule[] = [];
  for (const x of Array.isArray(r.rules) ? r.rules : []) {
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || rules.some((o) => o.id === x.id)) continue;
    rules.push({
      id: x.id,
      enabled: x.enabled !== false,
      kind: KIND_IDS.has(x.kind) ? x.kind : 'any',
      minCash: Math.max(0, Math.min(10_000_000, Math.round(Number(x.minCash) || 0))),
      sceneId: typeof x.sceneId === 'string' ? x.sceneId : '',
      seconds: (RULE_SECONDS as readonly number[]).includes(Number(x.seconds)) ? Number(x.seconds) : 10,
    });
    if (rules.length >= MAX_RULES) break;
  }
  return { enabled: r.enabled === true, liveOnly: r.liveOnly !== false, rules };
}

export const kindMatches = (kind: RuleKind, d: DonationKind) => {
  const k = RULE_KINDS.find((x) => x.id === kind);
  return !!k && (k.kinds === 'all' || k.kinds.includes(d));
};

/** 이 후원에 맞는 규칙 (없으면 null) */
export function matchRule(rules: SceneRule[], d: Pick<Donation, 'kind' | 'cash'>, sceneIds: string[]): SceneRule | null {
  let best: SceneRule | null = null;
  for (const r of rules) {
    if (!r.enabled || !sceneIds.includes(r.sceneId) || !kindMatches(r.kind, d.kind) || (d.cash || 0) < r.minCash) continue;
    if (!best || r.minCash > best.minCash) best = r;
  }
  return best;
}

export const ruleKindLabel = (k: RuleKind) => RULE_KINDS.find((x) => x.id === k)?.label ?? k;
export const secondsLabel = (s: number) => (s === 0 ? '그대로 두기' : `${s}초`);

/** 규칙 한 줄 설명: "텍스트 후원 5,000캐시 이상 → 「축하」 10초" */
export function ruleSummary(r: SceneRule, sceneName: string | undefined) {
  const cash = r.minCash > 0 ? ` ${r.minCash.toLocaleString()}캐시 이상` : '';
  return `${ruleKindLabel(r.kind)}${cash} → ${sceneName ? `「${sceneName}」` : '(장면 없음)'} ${secondsLabel(r.seconds)}`;
}

// ------------------------------------------------------------------ 실행 상태 (순수 계산)

/**
 * 지금 후원 장면을 띄우고 있는지.
 * returnTo: 끝나면 돌아갈 장면 (처음 후원 장면으로 바꾸기 전 장면), sceneId: 띄운 장면, until: 끝나는 시각 (0 = 돌아가지 않음)
 */
export interface RuleRun {
  returnTo: string;
  sceneId: string;
  until: number;
}

/**
 * 후원이 맞는 규칙을 찾았을 때 다음 상태.
 * - 이미 띄우는 중이면 돌아갈 장면은 그대로 두고 장면·시간만 바꾼다 (같은 장면이면 시간 연장).
 * - 시간이 0이면 돌아가지 않으므로 상태를 비운다.
 */
export function nextRun(run: RuleRun | null, rule: SceneRule, current: string, now: number): RuleRun | null {
  if (rule.seconds === 0) return null;
  const returnTo = run ? run.returnTo : current;
  if (returnTo === rule.sceneId) return null;
  return { returnTo, sceneId: rule.sceneId, until: now + rule.seconds * 1000 };
}

/** 시간이 다 됐을 때 돌아갈 장면. 그사이 사용자가 장면을 직접 바꿨거나 돌아갈 장면이 없으면 null */
export function returnScene(run: RuleRun, current: string, sceneIds: string[]): string | null {
  if (current !== run.sceneId || !sceneIds.includes(run.returnTo)) return null;
  return run.returnTo;
}
