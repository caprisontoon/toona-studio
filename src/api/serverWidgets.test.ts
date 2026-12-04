import { describe, expect, it } from 'vitest';
import {
  adsFrom,
  crewConfBody,
  crewEndResult,
  crewFromManage,
  crewLogsFrom,
  crewResult,
  crewStartBody,
  drawFromList,
  durationSeconds,
  luckyResult,
  luckyToPending,
  parseServerTime,
  playAnswer,
  playToPending,
  questResult,
  questToPending,
  toServerTime,
  voteCreateBody,
  voteFromStatus,
  votePresetsFrom,
  withVoteChoice,
} from './serverWidgets';
import type { CrewState, Donation, PendingItem } from '../types';

const emptyCrew = (): CrewState => ({ members: [], event: { on: false, score: 1, contribution: 1 }, goal: { on: false, score: 0 }, totalCash: 0, logs: [] });

describe('시간', () => {
  it('UTC 문자열 ↔ 밀리초', () => {
    const ms = Date.UTC(2026, 11, 3, 4, 5, 6);
    expect(parseServerTime('2026-12-03 04:05:06')).toBe(ms);
    expect(toServerTime(ms)).toBe('2026-12-03 04:05:06');
    expect(durationSeconds('01:02:03')).toBe(3723);
    expect(durationSeconds(90)).toBe(90);
  });
});

describe('투표', () => {
  it('프리셋', () => {
    expect(votePresetsFrom([{ title_text: '점심', duration: '00:05:00', price: 1000, freetickets: 1, items: ['a', 'b'] }])).toEqual([{ name: '점심', items: ['a', 'b'], price: 1000, freeTickets: 1, seconds: 300 }]);
  });
  it('상태: 없음 / 진행 / 정지 / 예약', () => {
    const now = Date.UTC(2026, 0, 1, 0, 1, 0);
    const base = { hash: 'v1', info: { title_text: 'T', duration: 600, price: 1000, freetickets: 0, items: ['x', 'y'] }, time_start: '2026-01-01 00:00:00', time_finish: '2026-01-01 00:10:00' };
    expect(voteFromStatus(null).status).toBe('idle');
    expect(voteFromStatus({}).status).toBe('idle');
    const run = voteFromStatus(base, now);
    expect(run).toMatchObject({ status: 'running', endsAt: Date.UTC(2026, 0, 1, 0, 10, 0) });
    expect(run.form).toMatchObject({ name: 'T', minutes: '10', items: ['x', 'y'] });
    expect(voteFromStatus({ ...base, time_pause: '2026-01-01 00:04:00' }, now)).toMatchObject({ status: 'paused', remainingMs: 360_000 });
    expect(voteFromStatus({ ...base, time_start: '2026-01-01 01:00:00' }, now).status).toBe('reserved');
  });
  it('시작 요청은 data=JSON', () => {
    const body = voteCreateBody({ name: ' 투표 ', hours: '0', minutes: '1', seconds: '30', price: '1000', freeTickets: '2', items: ['a', ' ', 'b'], reserve: false, reserveAt: '' }, Date.UTC(2026, 0, 1));
    expect(JSON.parse(body.data)).toEqual({ title_text: '투표', duration: 90, price: 1000, freetickets: 2, reserve: false, reserve_time: '2026-01-01 00:00:00', items: ['a', 'b'] });
  });
  it('투표 후원에 항목 이름', () => {
    const d = { id: '1', kind: 'vote', donorId: 'x', nickname: 'n', account: '', cash: 1000, createdAt: 0 } as Donation;
    expect(withVoteChoice(d, { hash: 'h', value: 1 }, { h: { title: '점심', items: ['짜장', '짬뽕'] } })).toMatchObject({ title: '점심', item: '짬뽕' });
  });
});

describe('대기 중인 후원', () => {
  it('퀘스트: 대기·수락·결과', () => {
    const q = { quest_id: 7, state: 1, quest_title: '노래$1', bounty: 5000, duration: 120, time_created: '2026-01-01T00:00:00Z', extra_quest_account: 'abcd1234@x.com', extra_quest_nickname: '닉' };
    const p = questToPending(q) as Extract<PendingItem, { kind: 'quest' }>;
    expect(p).toMatchObject({ id: 'q:7', kind: 'quest', title: '노래<', cash: 5000, accepted: false, nickname: '닉' });
    expect(p.deadline).toBe(Infinity);
    const acc = questToPending({ ...q, state: 3, time_accepted: '2026-01-01T00:01:00Z' });
    expect(acc).toMatchObject({ accepted: true, deadline: Date.parse('2026-01-01T00:03:00Z') });
    expect(questToPending({ ...q, state: 10 })).toBeNull();
    expect(questResult({ ...q, state: 10 })).toMatchObject({ kind: 'quest', result: 'success' });
    expect(questResult({ ...q, state: 11 })).toMatchObject({ result: 'fail' });
  });
  it('럭키박스', () => {
    const lb = { luckybox_id: 3, state: 1, time_created: '2026-01-01T00:00:00Z', duration: 60, box_count: 4, bounty: 3000, extra_luckybox_donate_name: '럭키' };
    expect(luckyToPending(lb)).toMatchObject({ id: 'lb:3', boxes: 4, cash: 3000, deadline: Date.parse('2026-01-01T00:01:00Z') });
    expect(luckyResult({ ...lb, state: 2 })?.result).toBe('win');
    expect(luckyResult({ ...lb, state: 99 })?.result).toBe('timeout');
  });
  it('플레이: 객관식 답은 보기 번호', () => {
    const now = Date.UTC(2026, 0, 1);
    const item = { code: 251, code_ex: 1301, content: { account: 'a@b.c', amount: 2000, name: '플', playbox: { playbox_id: 9, state: 1, playbox_type: 1, playbox_question: '질문', playbox_hint: ['가', '나', '다'], duration: 30, time_created_number: now } } };
    const p = playToPending(item, now) as Extract<PendingItem, { kind: 'play' }>;
    expect(p).toMatchObject({ id: 'pb:9', mode: 'choice', choices: ['가', '나', '다'], challenging: false, deadline: now + 30_000 });
    expect(playAnswer(p, '다')).toBe('3');
  });
});

describe('뽑기', () => {
  it('목록 → 기록·뽑기판', () => {
    const r = drawFromList({
      roulette_v2_pending: [{ idx: 11, time: '2026-01-01T00:00:00Z', donator_name: '뽑', acc: 'x@y.z', price: 1000, name: '판1', reward_name: '상품A', is_checked: 1 }],
      roulette_v2_remaining_list: [{ hash: 'b1', reward_name: '상품A', limit_count: 10, rewards_count: 3 }],
      roulette_v2_search_list: [{ hash: 'b1', name: '판1', is_expendable: 1 }],
      is_limit_over: false,
    });
    expect(r.records[0]).toMatchObject({ id: 'rv2:11', kind: 'draw', title: '판1', item: '상품A', completed: true, cash: 1000 });
    expect(r.boards).toEqual([{ id: 'b1', name: '판1', consumable: true, prizes: [{ name: '상품A', total: 10, remain: 7 }] }]);
  });
  it('검색 응답은 data 안', () => {
    expect(drawFromList({ data: { roulette_rewards: [{ idx: 1 }], is_limit_over: true } })).toMatchObject({ overLimit: true, records: [{ id: 'rv2:1' }] });
  });
});

describe('투네애드', () => {
  it('목록', () => {
    expect(adsFrom({ toonation_ad_list: [{ hash: 'h1', name: 1, cash_sum: 500, ad_title: '광고', duration: 30, data_type: 2 }, { hash: 'h2', data_type: 1, time: '639000000000000000' }] })).toMatchObject([
      { id: 'h1', advertiser: '투네이션', cash: 500, playable: true, playedAt: undefined },
      { id: 'h2', playable: false },
    ]);
  });
});

describe('크루 후원', () => {
  const manage = {
    streamInfo: { streamId: 5, seasonId: 2, seasonName: '시즌', title: '방송', cashUnit: 1000, pointUnit: 1, eventScoreMultiply: 2, eventContributionMultiply: 1, isScoreEvent: true, isTargetScore: true, targetScore: 50000 },
    memberList: [{ memberId: 'm1', isOpen: true, position: '대장', nickname: '가', score: 10, contribution: 20 }, { memberId: 'm2', isOpen: false, position: '막내', nickname: '나', score: 0, contribution: 5 }],
  };
  it('봉투', () => {
    expect(crewResult({ statusCode: 200, result: { isLive: true } })).toEqual({ status: 200, result: { isLive: true } });
  });
  it('방송 정보 → 위젯', () => {
    const c = crewFromManage(manage, emptyCrew(), true, 1000);
    expect(c.season).toMatchObject({ name: '시즌', cashPerUnit: 1000 });
    expect(c.members).toEqual([
      { id: 'm1', rank: '대장', name: '가', joined: true, score: 10, contribution: 20 },
      { id: 'm2', rank: '막내', name: '나', joined: false, score: 0, contribution: 5 },
    ]);
    expect(c.event).toEqual({ on: true, score: 2, contribution: 1 });
    expect(c.liveSince).toBe(1000);
    expect(crewStartBody(manage.streamInfo, ['m1'])).toMatchObject({ streamTitle: '방송', seasonId: 2, streamMembers: ['m1'] });
  });
  it('종료 결과·내역·설정', () => {
    const cur = crewFromManage(manage, emptyCrew(), true);
    const res = crewEndResult({ seasonName: '시즌', title: '방송', startDateTime: '2026-01-01T00:00:00Z', endDateTime: '2026-01-01T01:00:00Z', totalCash: 9000, leaderboard: [{ rank: 1, position: '대장', nickname: '가', score: 10, contribution: 20 }] }, cur);
    expect(res).toMatchObject({ title: '[시즌] 방송', totalCash: 9000, ranking: [{ id: 'm1', name: '가', score: 10 }] });
    expect(crewLogsFrom({ content: [{ adjustType: 'CUSTOM_ADJUST', memberName: '가', score: -5, contribution: 0, createdDateTime: '2026-01-01T00:00:00Z' }] }, cur.members)[0]).toMatchObject({ kind: 'manual', memberId: 'm1', score: -5 });
    const body = crewConfBody({ isContribution: true, leaderboard: { leaderboardStyle: [{ isSelected: true, styleType: 'A', scopes: { base: { x: 1 }, header: 'h', rank: [{ property: 'p' }] } }] } }, false);
    expect(body).toMatchObject({ isDonation: false, isContribution: true, deleteMemberIds: [], leaderboard: { style: { type: 'A', base: { x: 1, isDeleteBackgroundImg: false }, header: 'h', rank: ['p'] } } });
  });
});
