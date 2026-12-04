import { describe, expect, it } from 'vitest';
import { bitrateRange, makeSource, streamReady, verticalRect } from './store';

describe('스튜디오 상태', () => {
  it('세로 화면 위치: 화면 전체 소스는 세로도 꽉 채운다', () => {
    expect(verticalRect(makeSource('display'))).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
  it('세로 화면 위치: 9:16 화면 안에 들어가고 저장된 값이 있으면 그 값을 쓴다', () => {
    const r = verticalRect(makeSource('toonAlert', { x: 0.3, y: 0.05, w: 0.4, h: 0.3 }));
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.w).toBeLessThanOrEqual(1.0001);
    expect(r.y + r.h).toBeLessThanOrEqual(1.0001);
    const v = { x: 0.1, y: 0.2, w: 0.5, h: 0.1 };
    expect(verticalRect({ ...makeSource('text'), v })).toBe(v);
  });
  it('스트림 키는 8자 이상이어야 방송할 수 있다', () => {
    const base = { platform: 'youtube', method: 'key', channel: '', server: '', resolution: '1280x720', verticalResolution: '720x1280', fps: 30, bitrate: 4000, encoder: 'auto', title: '', privacy: 'public' } as const;
    expect(streamReady({ ...base, key: '' })).toBe(false);
    expect(streamReady({ ...base, key: 'abcd-efgh' })).toBe(true);
  });
  it('유튜브 권장 비트레이트', () => {
    expect(bitrateRange({ resolution: '1280x720', fps: 30 })).toEqual([1500, 4000]);
    expect(bitrateRange({ resolution: '1920x1080', fps: 60 })).toEqual([4500, 9000]);
  });
});
