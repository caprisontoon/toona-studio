import { describe, expect, it } from 'vitest';
import { DEFAULT_TRANSITION, normalizeTransition, planTransition, transitionLabel } from './transitions';

describe('장면 전환 효과', () => {
  it('종류별 OBS 전환과 시간', () => {
    expect(planTransition({ type: 'cut' })).toEqual({ obsId: 'cut_transition', settings: {}, duration: 0 });
    expect(planTransition({ type: 'fade', duration: 700 })).toEqual({ obsId: 'fade_transition', settings: {}, duration: 700 });
    expect(planTransition({ type: 'swipe', direction: 'up' }).settings).toEqual({ direction: 'up', swipe_in: false });
    expect(planTransition({ type: 'slide', direction: 'right' })).toMatchObject({ obsId: 'slide_transition', settings: { direction: 'right' } });
    expect(planTransition({ type: 'fadeColor', color: '#ffffff' }).settings).toEqual({ color: 0xffffffff, switch_point: 50 });
  });
  it('스팅어: 영상이 있으면 시간 기준 바뀌는 때, 없으면 페이드', () => {
    expect(planTransition({ type: 'stinger', stingerFile: 'C:/s.webm', stingerPoint: 800 })).toEqual({
      obsId: 'obs_stinger_transition',
      settings: { path: 'C:/s.webm', transition_point_type: 0, transition_point: 800, audio_fade_style: 0 },
      duration: 1600,
    });
    expect(planTransition({ type: 'stinger', stingerFile: '' }).obsId).toBe('fade_transition');
  });
  it('저장값 다듬기 · 이름', () => {
    expect(normalizeTransition(undefined)).toEqual(DEFAULT_TRANSITION);
    expect(normalizeTransition({ type: 'zoom' as never, duration: 99999, color: 'red' })).toMatchObject({ type: 'fade', duration: 5000, color: '#000000' });
    expect(transitionLabel(normalizeTransition({ type: 'fade', duration: 300 }))).toBe('페이드 · 0.3초');
    expect(transitionLabel(normalizeTransition({ type: 'slide', duration: 1000 }))).toBe('밀어내기 · 1초');
    expect(transitionLabel(normalizeTransition({ type: 'cut' }))).toBe('컷');
  });
});
