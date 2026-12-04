// 투네이션 서버 연동 2단계: 위젯별 응답 변환 (순수 함수, 테스트 가능).
// 규칙은 기존 설치형 리모컨(1.66.0) 코드에서 확인한 것이다 (docs/server/개발서버연동.md).
import type { CrewLog, CrewMember, CrewMultiplier, CrewState, Donation, DrawBoard, PendingItem, ToneAd, VoteForm, VoteState } from '../types';
import { decodeReplayData, decodeText, tickToMs } from './toonaServer';
import { maskAccount } from './toonation';
import { voteDurationSeconds } from '../lib/vote';

const num = (v: unknown, fallback = 0) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/,/g, '')) : NaN;
  return Number.isFinite(n) ? n : fallback;
};
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined);
const pad = (n: number) => String(n).padStart(2, '0');

/** 서버 시각: 'YYYY-MM-DD HH:MM:SS'는 UTC, 시간대가 있는 ISO 문자열은 그대로 */
export function parseServerTime(v: unknown): number | null {
  const s = str(v);
  if (!s) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(\.\d+)?$/.exec(s.trim());
  const t = m ? Date.parse(`${m[1]}T${m[2]}${m[3] ?? ''}Z`) : Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

/** 시각 → 'YYYY-MM-DD HH:MM:SS' (UTC) — 투표 예약 시각을 보낼 때 */
export function toServerTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

/** 'HH:MM:SS' 또는 초 → 초 */
export function durationSeconds(v: unknown): number {
  if (typeof v === 'string' && /^\d+:\d{1,2}:\d{1,2}$/.test(v.trim())) {
    const [h, m, s] = v.trim().split(':').map(Number);
    return h * 3600 + m * 60 + s;
  }
  return Math.max(0, Math.round(num(v)));
}

// ------------------------------------------------------------------ 투표

/** GET /service/voting/preset/{hash} → 프리셋 (응답은 배열) */
export function votePresetsFrom(res: unknown): { name: string; items: string[]; price: number; freeTickets: number; seconds: number }[] {
  const list = Array.isArray(res) ? res : Array.isArray((res as { list?: unknown })?.list) ? (res as { list: unknown[] }).list : [];
  return list
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
    .map((p) => ({
      name: str(p.title_text) ?? '',
      items: Array.isArray(p.items) ? p.items.map((x) => String(x)) : [],
      price: num(p.price),
      freeTickets: num(p.freetickets),
      seconds: durationSeconds(p.duration),
    }));
}

function localInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 진행 중 투표의 총 시간(초). 시간 변경 요청에 쓴다 */
export function voteTotalSeconds(cur: unknown): number {
  const c = cur as { duration?: unknown; info?: { duration?: unknown } } | null;
  return durationSeconds(c?.duration ?? c?.info?.duration);
}

/**
 * GET /service/voting/current/{hash} 또는 웹소켓 voting 패킷의 data → 투표 위젯 상태.
 * hash가 없으면 진행 중인 투표가 없다. 정지 = time_pause, 예약 = 시작 전.
 */
export function voteFromStatus(cur: unknown, now = Date.now()): VoteState {
  const c = cur as Record<string, unknown> | null;
  if (!c || typeof c !== 'object' || !c.hash) return { status: 'idle' };
  const info = (c.info ?? {}) as Record<string, unknown>;
  const seconds = voteTotalSeconds(c);
  const start = parseServerTime(c.time_start);
  const finish = parseServerTime(c.time_finish);
  const pausedAt = c.time_pause ? parseServerTime(c.time_pause) : null;
  const form: VoteForm = {
    name: str(info.title_text) ?? '',
    hours: String(Math.floor(seconds / 3600)),
    minutes: String(Math.floor(seconds / 60) % 60),
    seconds: String(seconds % 60),
    price: String(num(info.price)),
    freeTickets: String(num(info.freetickets)),
    items: Array.isArray(info.items) ? info.items.map((x) => String(x)) : [],
    reserve: !!info.reserve,
    reserveAt: localInput(parseServerTime(info.reserve_time) ?? start ?? now),
  };
  if (c.time_pause) {
    const remainingMs = finish && pausedAt ? Math.max(0, finish - pausedAt) : seconds * 1000;
    return { status: 'paused', form, startedAt: start ?? undefined, remainingMs };
  }
  if (start && start > now) return { status: 'reserved', form, reservedAt: start, remainingMs: seconds * 1000 };
  return { status: 'running', form, startedAt: start ?? now, endsAt: finish ?? (start ?? now) + seconds * 1000 };
}

/** 투표 시작 요청 본문: 폼 필드 data에 JSON 문자열 (기존 앱과 같은 방식) */
export function voteCreateBody(f: VoteForm, now = Date.now()): { data: string } {
  const reserveAt = f.reserve ? Date.parse(f.reserveAt) : now;
  return {
    data: JSON.stringify({
      title_text: f.name.trim(),
      duration: voteDurationSeconds(f) ?? 60,
      price: parseInt(f.price, 10) || 0,
      freetickets: parseInt(f.freeTickets || '0', 10) || 0,
      reserve: !!f.reserve,
      reserve_time: toServerTime(Number.isFinite(reserveAt) ? reserveAt : now),
      items: f.items.map((i) => i.trim()).filter(Boolean),
    }),
  };
}

export type VoteTable = Record<string, { title: string; items: string[] }>;

/** 알림 목록의 voting(투표 해시 → 제목·항목) */
export function voteTableFrom(res: unknown): VoteTable {
  const v = (res as { voting?: unknown })?.voting;
  if (!v || typeof v !== 'object') return {};
  const out: VoteTable = {};
  for (const [hash, x] of Object.entries(v as Record<string, unknown>)) {
    const o = x as { title?: unknown; title_text?: unknown; items?: unknown };
    out[hash] = { title: str(o?.title) ?? str(o?.title_text) ?? '', items: Array.isArray(o?.items) ? o.items.map(String) : [] };
  }
  return out;
}

/** 투표 후원의 투표 해시·고른 항목 번호 (replay_data.voting) */
export function voteChoiceOf(replayRaw: unknown): { hash: string; value: number } | null {
  const r = decodeReplayData(replayRaw);
  const v = r?.voting as { hash?: unknown; value?: unknown } | undefined;
  const hash = str(v?.hash);
  return hash ? { hash, value: num(v?.value) } : null;
}

/** 투표 후원에 투표 제목·고른 항목을 채운다 */
export function withVoteChoice(d: Donation, choice: { hash: string; value: number } | null, table: VoteTable): Donation {
  if (d.kind !== 'vote' || !choice) return d;
  const t = table[choice.hash];
  return t ? { ...d, title: t.title, item: t.items[choice.value] ?? `${choice.value + 1}번` } : { ...d, title: d.title ?? '투표', item: d.item ?? `${choice.value + 1}번` };
}

// ------------------------------------------------------------------ 공통

/** 기존 앱이 new Date(문자열)로 읽던 시각 (시간대가 없으면 PC 현지 시각) */
export function parseLocalTime(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = str(v);
  if (!s) return null;
  const t = Date.parse(/^\d{4}-\d{2}-\d{2} \d/.test(s) ? s.replace(' ', 'T') : s);
  return Number.isFinite(t) ? t : null;
}

const listOf = (res: unknown, key: string): Record<string, unknown>[] => {
  const v = (res as Record<string, unknown> | null)?.[key] ?? (res as { data?: Record<string, unknown> } | null)?.data?.[key];
  return Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : [];
};

// ------------------------------------------------------------------ 대기 중인 후원

const QUEST = { pending: 1, canceled: 2, accepted: 3, rejected: 4, cleared: 10, failed: 11 };

/** 퀘스트 목록 항목 또는 웹소켓 info → 대기 카드. 대기(1)·수락(3)이 아니면 null */
export function questToPending(info: Record<string, unknown>): PendingItem | null {
  const state = num(info.state);
  if (state !== QUEST.pending && state !== QUEST.accepted) return null;
  const acc = str(info.extra_quest_account) ?? '';
  const nickname = decodeText(info.extra_quest_nickname || info.extra_quest_qname || info.extra_quest_name) || '익명';
  const created = parseLocalTime(info.time_created) ?? Date.now();
  const acceptedAt = parseLocalTime(info.time_accepted);
  const duration = num(info.duration) * 1000;
  return {
    id: `q:${str(info.quest_id)}`,
    kind: 'quest',
    donorId: acc ? `acc:${acc}` : `nick:${nickname}`,
    nickname,
    account: maskAccount(acc),
    cash: num(info.bounty),
    createdAt: created,
    title: decodeText(info.quest_title),
    accepted: state === QUEST.accepted,
    // 미션 시간은 수락한 때부터. 수락 전 자동 환불 시각은 서버가 주지 않는다
    deadline: state === QUEST.accepted && acceptedAt && duration ? acceptedAt + duration : Infinity,
  };
}

/** 퀘스트 결과(성공 10·실패 11) → 후원 리스트 행 */
export function questResult(info: Record<string, unknown>): Donation | null {
  const state = num(info.state);
  if (state !== QUEST.cleared && state !== QUEST.failed) return null;
  const p = questToPending({ ...info, state: QUEST.accepted });
  if (!p) return null;
  return { id: `qr:${str(info.quest_id)}`, kind: 'quest', donorId: p.donorId, nickname: p.nickname, account: p.account, cash: p.cash, createdAt: Date.now(), title: p.kind === 'quest' ? p.title : '', result: state === QUEST.cleared ? 'success' : 'fail' };
}

const LUCKY = { pending: 1, cleared: 2, failed: 3, canceled: 98, expired: 99 };

export function luckyToPending(lb: Record<string, unknown>): PendingItem | null {
  if (num(lb.state) !== LUCKY.pending) return null;
  const acc = str(lb.extra_luckybox_account) ?? '';
  const nickname = decodeText(lb.extra_luckybox_donate_name) || '익명';
  const created = parseLocalTime(lb.time_created) ?? Date.now();
  return {
    id: `lb:${str(lb.luckybox_id)}`,
    kind: 'luckybox',
    donorId: acc ? `acc:${acc}` : `nick:${nickname}`,
    nickname,
    account: maskAccount(acc),
    cash: num(lb.bounty || lb.donate_amount),
    createdAt: created,
    boxes: Math.max(1, num(lb.box_count, 3)),
    deadline: num(lb.duration) ? created + num(lb.duration) * 1000 : Infinity,
  };
}

/** 럭키박스 결과 → 후원 리스트 행 (2 완료 = 당첨, 3 실패 = 꽝, 99 시간 만료) */
export function luckyResult(lb: Record<string, unknown>): Donation | null {
  const state = num(lb.state);
  const result = state === LUCKY.cleared ? 'win' : state === LUCKY.failed ? 'lose' : state === LUCKY.expired ? 'timeout' : null;
  if (!result) return null;
  const p = luckyToPending({ ...lb, state: LUCKY.pending });
  if (!p) return null;
  return { id: `lr:${str(lb.luckybox_id)}`, kind: 'luckybox', donorId: p.donorId, nickname: p.nickname, account: p.account, cash: p.cash, createdAt: Date.now(), result };
}

/** 플레이 목록 항목(= 웹소켓 메시지 모양) → 대기 카드 */
export function playToPending(item: Record<string, unknown>, now = Date.now()): PendingItem | null {
  const c = (item.content ?? item) as Record<string, unknown>;
  const pb = c.playbox as Record<string, unknown> | undefined;
  if (!pb || typeof pb !== 'object') return null;
  const type = num(pb.playbox_type, num(item.code_ex) - 1300);
  const mode = type === 1 ? 'choice' : type === 2 ? 'initial' : 'drawing';
  const acc = str(c.account) ?? '';
  const nickname = decodeText(c.name) || '익명';
  const created = num(pb.time_created_number) || parseLocalTime(pb.time_created) || now;
  const challenging = num(pb.state) === 2;
  const limit = parseLocalTime(pb.limit_time);
  const hint = pb.playbox_hint;
  return {
    id: `pb:${str(pb.playbox_id)}`,
    kind: 'play',
    donorId: acc ? `acc:${acc}` : `nick:${nickname}`,
    nickname,
    account: maskAccount(acc),
    cash: num(c.amount),
    createdAt: created,
    challenging,
    mode,
    question: decodeText(pb.playbox_question),
    choices: mode === 'choice' && Array.isArray(hint) ? hint.map((h) => decodeText(h)) : undefined,
    hint: mode === 'initial' && typeof hint === 'string' ? hint : undefined,
    answerLength: num(pb.playbox_word_count) || undefined,
    limitSeconds: limit ? Math.max(1, Math.round((limit - now) / 1000)) : num(pb.duration, 60),
    deadline: challenging ? (limit ?? Infinity) : num(pb.duration) ? created + num(pb.duration) * 1000 : Infinity,
  };
}

/** 플레이 결과 코드 → 리스트 결과 (255 성공, 254 실패·258 포기, 257 시간 초과) */
export function playResultOf(code: number): Donation['result'] | null {
  return code === 255 ? 'correct' : code === 254 || code === 258 ? 'wrong' : code === 257 ? 'timeout' : null;
}

/** 객관식 답은 1부터 시작하는 보기 번호로 보낸다 */
export function playAnswer(p: Extract<PendingItem, { kind: 'play' }>, answer: string): string {
  if (p.mode !== 'choice' || !p.choices) return answer.trim();
  const i = p.choices.indexOf(answer);
  return String(i >= 0 ? i + 1 : answer);
}

// ------------------------------------------------------------------ 뽑기 (룰렛 v2)

export function drawRecord(r: Record<string, unknown>): Donation {
  const acc = str(r.acc) ?? '';
  const nickname = decodeText(r.donator_name) || '익명';
  return {
    id: `rv2:${str(r.idx)}`,
    kind: 'draw',
    donorId: acc ? `acc:${acc}` : `nick:${nickname}`,
    nickname,
    account: maskAccount(acc),
    cash: num(r.price),
    createdAt: parseLocalTime(r.time) ?? Date.now(),
    title: decodeText(r.name),
    item: decodeText(r.reward_name),
    completed: !!num(r.is_checked),
  };
}

/** 뽑기 목록 응답 → 당첨 기록·뽑기판(잔여) */
export function drawFromList(res: unknown): { records: Donation[]; boards: DrawBoard[]; overLimit: boolean } {
  const records = listOf(res, 'roulette_v2_pending').concat(listOf(res, 'roulette_rewards')).map(drawRecord);
  const remain = listOf(res, 'roulette_v2_remaining_list').concat(listOf(res, 'roulette_remaining_list'));
  const boards: DrawBoard[] = listOf(res, 'roulette_v2_search_list').map((b) => {
    const hash = str(b.hash) ?? '';
    return {
      id: hash,
      name: decodeText(b.name),
      consumable: !!num(b.is_expendable) || b.is_expendable === true,
      prizes: remain
        .filter((x) => str(x.hash) === hash)
        .map((x) => ({ name: decodeText(x.reward_name), total: num(x.limit_count), remain: Math.max(0, num(x.limit_count) - num(x.rewards_count)) })),
    };
  });
  const flag = (res as Record<string, unknown> | null)?.is_limit_over ?? (res as { data?: Record<string, unknown> } | null)?.data?.is_limit_over;
  return { records, boards, overLimit: !!flag };
}

export const DRAW_CATEGORY = { all: 0, nickname: 1, cash: 2, prize: 3 } as const;

// ------------------------------------------------------------------ 투네애드

export function adFrom(a: Record<string, unknown>): ToneAd | null {
  const id = str(a.hash);
  if (!id) return null;
  const log = num(a.data_type) === 1;
  return {
    id,
    advertiser: a.name ? '투네이션' : '익명',
    title: decodeText(a.ad_title),
    cash: num(a.cash_sum),
    durationSec: num(a.duration),
    thumbnail: str(a.ad_thumbnail) ?? '',
    playedAt: log ? tickToMs(str(a.time)) : undefined,
    playable: !log,
  };
}

export function adsFrom(res: unknown): ToneAd[] {
  return listOf(res, 'toonation_ad_list').map(adFrom).filter((x): x is ToneAd => !!x);
}

export const AD_ERROR: Record<number, string> = {
  500: '유효하지 않은 광고입니다.',
  501: '재생이 가능하지 않은 상태 입니다. (알림창이 숨겨져 있거나 방송 중이 아닙니다)',
};

// ------------------------------------------------------------------ 크루 후원 (통합 API, 응답 봉투 {statusCode, result})

export function crewResult<T = Record<string, unknown>>(res: unknown): { status: number; result: T | null } {
  const r = res as { statusCode?: unknown; result?: unknown } | null;
  return { status: num(r?.statusCode, 0), result: (r?.result ?? null) as T | null };
}

const MULT = [1, 1.5, 2, 3, 5] as const;
const mult = (v: unknown): CrewMultiplier => {
  const n = num(v, 1);
  return (MULT.includes(n as CrewMultiplier) ? n : 1) as CrewMultiplier;
};

/** GET /crewdonation/creator/stream/manage → 크루 위젯 상태 (점수 내역·결과·방송 시작 시각은 유지) */
export function crewFromManage(result: unknown, cur: CrewState, live: boolean, now = Date.now()): CrewState {
  const r = (result ?? {}) as { streamInfo?: Record<string, unknown> | null; memberList?: unknown };
  const s = r.streamInfo ?? null;
  const members: CrewMember[] = (Array.isArray(r.memberList) ? r.memberList : [])
    .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object')
    .map((m) => ({ id: str(m.memberId) ?? '', rank: decodeText(m.position), name: decodeText(m.nickname), joined: m.isOpen !== false, score: num(m.score), contribution: num(m.contribution) }));
  return {
    ...cur,
    season: s ? { name: decodeText(s.seasonName), open: true, cashPerUnit: num(s.cashUnit, 1) || 1, pointsPerUnit: num(s.pointUnit, 1) || 1, rounding: 'round' } : undefined,
    title: s ? decodeText(s.title) : undefined,
    members,
    event: { on: !!s?.isScoreEvent, score: mult(s?.eventScoreMultiply), contribution: mult(s?.eventContributionMultiply) },
    goal: { on: !!s?.isTargetScore, score: num(s?.targetScore) },
    liveSince: live ? (cur.liveSince ?? now) : undefined,
  };
}

/** 방송 시작 요청 본문 (기존 앱과 같은 필드) */
export function crewStartBody(streamInfo: Record<string, unknown>, memberIds: string[]) {
  const s = streamInfo;
  return {
    streamTitle: s.title,
    seasonId: s.seasonId,
    cashUnit: s.cashUnit,
    eventContributionMultiply: num(s.eventContributionMultiply, 1),
    eventScoreMultiply: num(s.eventScoreMultiply, 1),
    isScoreEvent: s.isScoreEvent,
    isTargetScore: s.isTargetScore,
    pointUnit: num(s.pointUnit, 1),
    targetScore: s.targetScore,
    streamMembers: memberIds,
  };
}

/** DELETE broadcast 응답 → 결과 화면 */
export function crewEndResult(result: unknown, cur: CrewState, now = Date.now()): CrewState['result'] {
  const r = (result ?? {}) as Record<string, unknown>;
  const board = Array.isArray(r.leaderboard) ? (r.leaderboard as Record<string, unknown>[]) : [];
  const byName = new Map(cur.members.map((m) => [m.name, m]));
  return {
    title: `[${decodeText(r.seasonName) || cur.season?.name || ''}] ${decodeText(r.title) || cur.title || ''}`,
    startedAt: parseLocalTime(r.startDateTime) ?? cur.liveSince ?? now,
    endedAt: parseLocalTime(r.endDateTime) ?? now,
    totalCash: num(r.totalCash),
    ranking: board.map((x, i) => {
      const name = decodeText(x.nickname);
      return { id: byName.get(name)?.id ?? `r${i}`, rank: decodeText(x.position), name, joined: true, score: num(x.score), contribution: num(x.contribution) };
    }),
  };
}

/** 점수 수정 내역 → 크루 기록 */
export function crewLogsFrom(result: unknown, members: CrewMember[]): CrewLog[] {
  const content = (result as { content?: unknown } | null)?.content;
  if (!Array.isArray(content)) return [];
  const byName = new Map(members.map((m) => [m.name, m.id]));
  return content
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((x, i) => {
      const md = Array.isArray(x.multiplyDescription) ? (x.multiplyDescription as { type?: unknown; multiply?: unknown }[]) : [];
      const note = md.map((m) => `${m.type === 'SCORE' ? '후원 점수' : m.type === 'CONTRIBUTION' ? '기여도' : 'UP'} X${m.multiply}`).join(', ');
      const name = decodeText(x.memberName);
      return {
        id: `cl:${str(x.index) ?? i}`,
        kind: x.adjustType === 'CUSTOM_ADJUST' ? ('manual' as const) : ('donation' as const),
        memberId: byName.get(name) ?? '',
        name,
        score: num(x.score),
        contribution: num(x.contribution),
        note: note || undefined,
        at: parseLocalTime(x.createdDateTime) ?? Date.now(),
      };
    });
}

/** 크루 설정 PUT 본문: 받은 설정에 사용 여부만 바꾼다 (기존 앱과 같은 모양) */
export function crewConfBody(conf: Record<string, unknown> | null, isDonation: boolean) {
  const c = conf ?? {};
  const lb = (c.leaderboard ?? {}) as Record<string, unknown>;
  const styles = lb.leaderboardStyle;
  const sel = (Array.isArray(styles) ? styles.find((x) => x?.isSelected) ?? styles[0] : styles) as Record<string, unknown> | undefined;
  const scopes = (sel?.scopes ?? {}) as { base?: Record<string, unknown>; header?: unknown; rank?: { property?: unknown }[] };
  return {
    isDonation,
    isContribution: c.isContribution,
    textConf: c.textConf,
    upConf: c.upConf,
    deleteMemberIds: [],
    leaderboard: {
      ...lb,
      style: sel ? { ...sel, type: sel.styleType, base: { ...(scopes.base ?? {}), isDeleteBackgroundImg: false }, header: scopes.header, rank: (scopes.rank ?? []).map((r) => r?.property) } : undefined,
    },
  };
}

// ------------------------------------------------------------------ 치지직 이모지

/** GET /dapi/streamer/chzzk_get_emoji_packs/{hash} → {emojiId: imageUrl} */
export function chzzkEmojisFrom(res: unknown): Record<string, string> {
  const r = res as { code?: unknown; data?: { emojiPacks?: unknown; subscriptionEmojiPacks?: unknown } } | null;
  const out: Record<string, string> = {};
  for (const packs of [r?.data?.emojiPacks, r?.data?.subscriptionEmojiPacks]) {
    if (!Array.isArray(packs)) continue;
    for (const pack of packs as { emojis?: unknown }[]) {
      if (!Array.isArray(pack?.emojis)) continue;
      for (const e of pack.emojis as { emojiId?: unknown; imageUrl?: unknown }[]) {
        const id = str(e?.emojiId);
        const url = str(e?.imageUrl);
        if (id && url) out[id] = url;
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ 게임 후원

const gameName = (v: unknown) => (str(v) === '1' ? 'DK모바일 리본' : str(v) ?? '');

/** POST /service/fetch/gamedonation/{hash} 항목 → 게임 탭 행 */
export function gameFromList(g: Record<string, unknown>): Donation {
  const acc = str(g.donatorAccount) ?? '';
  const nickname = decodeText(g.displayName) || '익명';
  return {
    id: `g:${str(g.donationId)}`,
    kind: 'game',
    donorId: acc ? `acc:${acc}` : `nick:${nickname}`,
    nickname,
    account: maskAccount(acc),
    cash: num(g.amount),
    createdAt: parseLocalTime(g.donationDateTime) ?? Date.now(),
    text: decodeText(g.message) || undefined,
    quantity: num(g.quantity, 1),
    game: { name: gameName(g.applicationName), server: decodeText(g.characterServerName), character: decodeText(g.characterName), item: decodeText(g.productName) },
  };
}

/** 웹소켓 content.game → 게임 탭 행 */
export function gameFromSocket(c: Record<string, unknown>): Donation | null {
  const g = c.game as Record<string, unknown> | undefined;
  if (!g || typeof g !== 'object') return null;
  return gameFromList({
    donatorAccount: c.account,
    donationId: g.idx_game,
    displayName: c.name,
    amount: c.amount,
    message: c.message,
    applicationName: g.game_type,
    productName: g.item_name,
    quantity: g.item_count,
    characterName: g.character_name,
    characterServerName: g.server_name,
  });
}

export function gamesFrom(res: unknown): Donation[] {
  const r = res as { code?: unknown; data?: unknown } | null;
  return Array.isArray(r?.data) ? (r!.data as unknown[]).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object').map(gameFromList) : [];
}
