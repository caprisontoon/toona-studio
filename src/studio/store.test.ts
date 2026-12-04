import { describe, expect, it } from 'vitest';
import { MAX_DEVICE_CHANNELS, addChannel, bitrateRange, canAddChannel, makeSource, removeChannel, streamReady, studioStore, verticalRect } from './store';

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
  it('세로 화면 자동 배치: 웹캠 · 알림창 · 채팅 · 공지가 서로 겹치지 않는다', () => {
    const kinds = ['webcam', 'toonAlert', 'toonChat', 'text', 'toonGoal', 'toonTicker'] as const;
    const rects = kinds.map((k) => verticalRect(makeSource(k)));
    const overlap = (a: typeof rects[0], b: typeof rects[0]) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(overlap(rects[i], rects[j]), `${kinds[i]} / ${kinds[j]}`).toBe(false);
  });
  it('스트림 키는 8자 이상이어야 방송할 수 있다', () => {
    const base = { platform: 'youtube', method: 'key', channel: '', server: '', resolution: '1280x720', verticalResolution: '720x1280', fps: 30, bitrate: 4000, encoder: 'auto', title: '', privacy: 'public', keySaved: false, rememberKey: true } as const;
    expect(streamReady({ ...base, key: '' })).toBe(false);
    expect(streamReady({ ...base, key: 'abcd-efgh' })).toBe(true);
    // 기억해 둔 키가 있으면 입력하지 않아도 방송할 수 있다
    expect(streamReady({ ...base, key: '', keySaved: true })).toBe(true);
  });
  it('유튜브 권장 비트레이트', () => {
    expect(bitrateRange({ resolution: '1280x720', fps: 30 })).toEqual([1500, 4000]);
    expect(bitrateRange({ resolution: '1920x1080', fps: 60 })).toEqual([4500, 9000]);
  });
  it('오디오 소스 추가: 장치 채널은 6개까지, 위젯 소리는 하나, 마이크·데스크톱은 못 지움', () => {
    const before = studioStore.get().mixer;
    const a = addChannel('input')!;
    const b = addChannel('input')!;
    expect(a.name).toBe('마이크·입력 장치');
    expect(b.name).toBe('마이크·입력 장치 2');
    for (let i = 2; i < MAX_DEVICE_CHANNELS; i++) expect(addChannel(i % 2 ? 'app' : 'output')).not.toBeNull();
    expect(canAddChannel('output')).toBe(false);
    expect(addChannel('app')).toBeNull();
    expect(addChannel('alert')).not.toBeNull();
    expect(addChannel('alert')).toBeNull();
    removeChannel(a.id);
    removeChannel('mic');
    expect(studioStore.get().mixer.some((c) => c.id === 'mic')).toBe(true);
    expect(canAddChannel('output')).toBe(true);
    studioStore.set({ mixer: before });
  });
});
