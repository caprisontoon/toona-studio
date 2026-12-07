// 후원 감사 목록 · 방송 정리 (순수 함수, 시험: agentBrain.test.ts).
// - 감사 목록: 이번 방송(방송 중이 아니면 최근 3시간)에 들어온 후원 중 아직 감사 인사를 안 한 것. 게임하다 놓치지 않게.
// - 방송 정리: 방송이 끝나면 시간·후원·감사할 사람·다시 보기 편집에 쓸 순간(큰 후원·후원이 몰린 때)·끊김을 한 장으로.
import type { Donation } from '../types';
import { KIND_LABEL, contentText, formatCash } from '../lib/donation';

/** 감사 목록에서 빼는 종류 (크리에이터가 직접 보낸 TTS) */
const SKIP = new Set<Donation['kind']>(['creatorTts']);

export interface ThanksItem {
  id: string;
  nickname: string;
  /** "10,000캐시" · "구독 3개월" 같은 금액·종류 */
  amount: string;
  cash: number;
  message: string;
  at: number;
}

export const amountOf = (d: Donation) => d.amountLabel ?? (d.cash > 0 ? `${formatCash(d.cash)}캐시` : KIND_LABEL[d.kind]);

/** 감사 인사할 후원 (오래된 것부터: 먼저 온 분께 먼저 인사) */
export function thanksList(donations: Donation[], since: number, thanked: ReadonlySet<string>): ThanksItem[] {
  return donations
    .filter((d) => d.createdAt >= since && !SKIP.has(d.kind) && !thanked.has(d.id))
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((d) => ({ id: d.id, nickname: d.nickname, amount: amountOf(d), cash: d.cash, message: (d.text ?? contentText(d) ?? '').trim(), at: d.createdAt }));
}

/** 감사 목록을 셀 때부터 (방송 중이면 방송 시작, 아니면 3시간 전) */
export const thanksSince = (liveSince: number | null, now: number) => liveSince ?? now - 3 * 3600_000;

/** 1:02:03 · 12:03 */
export function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export interface RecapStats {
  /** 보낸 화면 수 · 끊긴 화면 수 (인터넷) */
  total: number;
  dropped: number;
}

export interface Recap {
  since: number;
  until: number;
  durationMs: number;
  count: number;
  /** 캐시 후원 합계 */
  total: number;
  /** 후원을 많이 한 분 (합계 순, 3명) */
  top: { nickname: string; total: number; count: number }[];
  /** 다시 보기 편집에 쓸 순간: 방송 시작부터 몇 분 */
  moments: { offsetMs: number; label: string }[];
  /** 인터넷 끊김 (%), 기록이 없으면 null */
  dropPct: number | null;
  /** 아직 감사 인사를 안 한 후원 */
  unthanked: number;
}

/** 방송 하나 정리 */
export function buildRecap(p: { since: number; until: number; donations: Donation[]; thanked: ReadonlySet<string>; stats?: RecapStats | null }): Recap {
  const list = p.donations.filter((d) => d.createdAt >= p.since && d.createdAt <= p.until && !SKIP.has(d.kind));
  const total = list.reduce((a, d) => a + Math.max(0, d.cash), 0);
  const by = new Map<string, { nickname: string; total: number; count: number }>();
  for (const d of list) {
    const k = d.donorId || d.nickname;
    const v = by.get(k) ?? { nickname: d.nickname, total: 0, count: 0 };
    v.total += Math.max(0, d.cash);
    v.count += 1;
    by.set(k, v);
  }
  const top = [...by.values()].filter((v) => v.total > 0).sort((a, b) => b.total - a.total || b.count - a.count).slice(0, 3);
  const moments: Recap['moments'] = [];
  // 큰 후원 (1만 캐시 이상 중 큰 것 3개)
  for (const d of [...list].filter((x) => x.cash >= 10000).sort((a, b) => b.cash - a.cash).slice(0, 3)) moments.push({ offsetMs: d.createdAt - p.since, label: `${d.nickname}님 ${amountOf(d)}` });
  // 후원이 가장 몰린 5분 (3개 이상일 때)
  const W = 5 * 60_000;
  let best = { at: 0, n: 0 };
  const sorted = [...list].sort((a, b) => a.createdAt - b.createdAt);
  for (let i = 0, j = 0; i < sorted.length; i++) {
    while (sorted[i].createdAt - sorted[j].createdAt > W) j++;
    if (i - j + 1 > best.n) best = { at: sorted[j].createdAt, n: i - j + 1 };
  }
  if (best.n >= 3) moments.push({ offsetMs: best.at - p.since, label: `후원이 몰린 때 (5분 동안 ${best.n}개)` });
  moments.sort((a, b) => a.offsetMs - b.offsetMs);
  const dropPct = p.stats && p.stats.total > 0 ? (p.stats.dropped / p.stats.total) * 100 : null;
  return { since: p.since, until: p.until, durationMs: p.until - p.since, count: list.length, total, top, moments, dropPct, unthanked: list.filter((d) => !p.thanked.has(d.id)).length };
}
