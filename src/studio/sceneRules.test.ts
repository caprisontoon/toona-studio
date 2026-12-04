// 후원 연동 장면 전환 규칙
import { describe, expect, it } from 'vitest';
import { matchRule, nextRun, normalizeSceneRules, returnScene, ruleSummary, type SceneRule } from './sceneRules';

const rule = (o: Partial<SceneRule>): SceneRule => ({ id: 'r', enabled: true, kind: 'any', minCash: 0, sceneId: 'b', seconds: 10, ...o });

describe('normalizeSceneRules', () => {
  it('이상한 값은 버리고 기본값', () => {
    expect(normalizeSceneRules(null)).toEqual({ enabled: false, liveOnly: true, rules: [] });
    const r = normalizeSceneRules({ enabled: true, liveOnly: false, rules: [{ id: 'a', kind: '???', minCash: -5, sceneId: 's', seconds: 7 }, { id: 'a' }, 'x'] });
    expect(r.enabled).toBe(true);
    expect(r.liveOnly).toBe(false);
    expect(r.rules).toEqual([{ id: 'a', enabled: true, kind: 'any', minCash: 0, sceneId: 's', seconds: 10 }]);
  });
});

describe('matchRule', () => {
  const rules = [rule({ id: '1', minCash: 1000, sceneId: 'b' }), rule({ id: '2', minCash: 10000, sceneId: 'c' }), rule({ id: '3', kind: 'voice', sceneId: 'd' })];
  const ids = ['a', 'b', 'c', 'd'];
  it('금액 기준이 큰 규칙', () => {
    expect(matchRule(rules, { kind: 'text', cash: 50000 }, ids)?.id).toBe('2');
    expect(matchRule(rules, { kind: 'text', cash: 5000 }, ids)?.id).toBe('1');
    expect(matchRule(rules, { kind: 'text', cash: 500 }, ids)).toBeNull();
  });
  it('종류·꺼진 규칙·없는 장면', () => {
    expect(matchRule(rules, { kind: 'voice', cash: 0 }, ids)?.id).toBe('3');
    expect(matchRule([rule({ enabled: false })], { kind: 'text', cash: 0 }, ids)).toBeNull();
    expect(matchRule([rule({ sceneId: 'zz' })], { kind: 'text', cash: 0 }, ids)).toBeNull();
    expect(matchRule([rule({ kind: 'platform' })], { kind: 'twitchFollow', cash: 0 }, ids)).not.toBeNull();
    expect(matchRule([rule({ kind: 'platform' })], { kind: 'text', cash: 0 }, ids)).toBeNull();
  });
});

describe('nextRun · returnScene', () => {
  it('처음 바꿀 때 돌아갈 장면을 기억하고, 이어서 오면 그대로 두고 시간만 늘린다', () => {
    const r1 = nextRun(null, rule({ sceneId: 'b', seconds: 10 }), 'a', 1000)!;
    expect(r1).toEqual({ returnTo: 'a', sceneId: 'b', until: 11000 });
    const r2 = nextRun(r1, rule({ sceneId: 'c', seconds: 5 }), 'b', 3000)!;
    expect(r2).toEqual({ returnTo: 'a', sceneId: 'c', until: 8000 });
  });
  it('그대로 두기(0초)·이미 그 장면이면 돌아갈 게 없다', () => {
    expect(nextRun(null, rule({ seconds: 0 }), 'a', 0)).toBeNull();
    expect(nextRun(null, rule({ sceneId: 'a' }), 'a', 0)).toBeNull();
  });
  it('그사이 사용자가 장면을 바꾸면 돌아가지 않는다', () => {
    const r = { returnTo: 'a', sceneId: 'b', until: 0 };
    expect(returnScene(r, 'b', ['a', 'b'])).toBe('a');
    expect(returnScene(r, 'c', ['a', 'b', 'c'])).toBeNull();
    expect(returnScene(r, 'b', ['b'])).toBeNull();
  });
  it('규칙 설명', () => {
    expect(ruleSummary(rule({ kind: 'voice', minCash: 5000, seconds: 0 }), '축하')).toBe('음성 후원 5,000캐시 이상 → 「축하」 그대로 두기');
  });
});
