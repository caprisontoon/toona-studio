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

describe('장면 컬렉션', () => {
  it('새 컬렉션 → 바꾸기 → 원래 장면이 그대로 돌아온다', async () => {
    const { createCollection, switchCollection, collectionSceneCount } = await import('./store');
    const s0 = studioStore.get();
    const first = s0.collectionId;
    const names = s0.scenes.map((x) => x.name);
    const col = createCollection('게임 방송');
    let s = studioStore.get();
    expect(s.collectionId).toBe(col.id);
    expect(s.scenes.map((x) => x.name)).toEqual(['장면 1']);
    expect(s.activeSceneId).toBe(s.scenes[0].id);
    expect(collectionSceneCount(first)).toBe(names.length);
    switchCollection(first);
    s = studioStore.get();
    expect(s.scenes.map((x) => x.name)).toEqual(names);
    expect(s.collectionData[col.id].scenes).toHaveLength(1);
    expect(s.collectionData[first]).toBeUndefined();
  });
  it('같은 이름은 번호, 복사는 새 id, 마지막 하나는 못 지움', async () => {
    const { createCollection, duplicateCollection, deleteCollection, renameCollection } = await import('./store');
    const a = createCollection('토크');
    const b = createCollection('토크');
    expect(b.name).toBe('토크 2');
    renameCollection(b.id, '  저녁 토크 ');
    expect(studioStore.get().collections.find((c) => c.id === b.id)?.name).toBe('저녁 토크');
    const srcIds = studioStore.get().scenes.map((x) => x.id);
    const c = duplicateCollection(b.id)!;
    expect(studioStore.get().collectionId).toBe(c.id);
    expect(studioStore.get().scenes.map((x) => x.id)).not.toEqual(srcIds);
    deleteCollection(c.id);
    expect(studioStore.get().collections.some((x) => x.id === c.id)).toBe(false);
    expect(studioStore.get().collectionId).not.toBe(c.id);
    for (const x of studioStore.get().collections.slice(1)) deleteCollection(x.id);
    expect(studioStore.get().collections).toHaveLength(1);
    deleteCollection(studioStore.get().collections[0].id);
    expect(studioStore.get().collections).toHaveLength(1);
    void a;
  });
  it('가져온 오디오 합치기: 같은 이름은 건너뛰고 장치 채널은 6개까지', async () => {
    const { mergeImportedAudio } = await import('./store');
    const before = studioStore.get().mixer.filter((c) => c.kind === 'input' || c.kind === 'output' || c.kind === 'app').length;
    const extra = Array.from({ length: 10 }, (_, i) => ({ id: `x${i}`, name: `입력 ${i}`, device: '기본 장치', kind: 'input' as const, volume: 50, muted: false }));
    const added = mergeImportedAudio({ mic: { volume: 33, muted: true }, extra: [...extra, extra[0]] });
    expect(added).toBe(MAX_DEVICE_CHANNELS - before);
    const mic = studioStore.get().mixer.find((c) => c.kind === 'mic')!;
    expect([mic.volume, mic.muted, mic.device]).toEqual([33, true, '기본 장치']);
  });
});
