import { describe, expect, it } from 'vitest';
import { DEFAULT_RECORD, clampSync, defaultMonitor, mixerMask, normalizeRecord, recordMask, syncOffset } from './engineSpec';

describe('녹화 설정 정리', () => {
  it('저장값이 없으면 기본값', () => {
    expect(normalizeRecord(undefined)).toEqual(DEFAULT_RECORD);
  });
  it('이상한 값은 바로잡는다', () => {
    const r = normalizeRecord({ format: 'avi', quality: 'ultra', folder: 3, splitMinutes: 9999, replaySeconds: 1, trackSplit: 'yes' } as never);
    expect(r).toEqual({ ...DEFAULT_RECORD, splitMinutes: 240, replaySeconds: 5 });
  });
  it('올바른 값은 그대로', () => {
    const v = { format: 'mkv', quality: 'lossless', folder: 'D:\\녹화', splitMinutes: 30, replaySeconds: 120, trackSplit: true } as const;
    expect(normalizeRecord(v)).toEqual(v);
  });
  it('예전 저장값(트랙 나누기 없음)은 꺼진 채로', () => {
    expect(normalizeRecord({ format: 'mp4' }).trackSplit).toBe(false);
  });
});

describe('오디오 고급', () => {
  it('싱크: ms → OBS 시간 값 (음수 포함)', () => {
    expect(syncOffset(0)).toEqual({ sec: 0, nsec: 0 });
    expect(syncOffset(250)).toEqual({ sec: 0, nsec: 250_000_000 });
    expect(syncOffset(1500)).toEqual({ sec: 1, nsec: 500_000_000 });
    expect(syncOffset(-200)).toEqual({ sec: -1, nsec: 800_000_000 });
  });
  it('싱크 범위는 -950 ~ 20000ms', () => {
    expect(clampSync(-5000)).toBe(-950);
    expect(clampSync(99999)).toBe(20000);
    expect(clampSync(NaN)).toBe(0);
  });
  it('트랙: 1번은 늘, 2~6번만 더한다', () => {
    expect(mixerMask(undefined)).toBe(0b1);
    expect(mixerMask([2])).toBe(0b11);
    expect(mixerMask([3, 6])).toBe(0b100101);
    expect(mixerMask([1, 7, 0])).toBe(0b1);
    expect(recordMask([{ tracks: [2] }, { tracks: [3] }, {}])).toBe(0b111);
  });
  it('모니터링 기본값: 위젯 소리만 듣고 내보내기', () => {
    expect(defaultMonitor('alert')).toBe('both');
    expect(defaultMonitor('mic')).toBe('off');
  });
});
