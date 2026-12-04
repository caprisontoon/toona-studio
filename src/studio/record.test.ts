import { describe, expect, it } from 'vitest';
import { DEFAULT_RECORD, normalizeRecord } from './engineSpec';

describe('녹화 설정 정리', () => {
  it('저장값이 없으면 기본값', () => {
    expect(normalizeRecord(undefined)).toEqual(DEFAULT_RECORD);
  });
  it('이상한 값은 바로잡는다', () => {
    const r = normalizeRecord({ format: 'avi', quality: 'ultra', folder: 3, splitMinutes: 9999, replaySeconds: 1 } as never);
    expect(r).toEqual({ ...DEFAULT_RECORD, splitMinutes: 240, replaySeconds: 5 });
  });
  it('올바른 값은 그대로', () => {
    const v = { format: 'mkv', quality: 'lossless', folder: 'D:\\녹화', splitMinutes: 30, replaySeconds: 120 } as const;
    expect(normalizeRecord(v)).toEqual(v);
  });
});
