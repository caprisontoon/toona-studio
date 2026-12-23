import { describe, expect, it } from 'vitest';
import { DEFAULT_WIDGET_SETTINGS, KIND_META, MAX_DEVICE_CHANNELS, WIDGET_KINDS, addChannel, bitrateRange, canAddChannel, makeSource, removeChannel, migrateWidgetSources, streamReady, studioStore, verticalRect, withoutDropped, type Scene } from './store';
import { CHEAR_GROUPS, DROPPED_OPTIONS, WEB_ONLY, WIDGET_GROUPS, WIDGET_INFO, WIDGET_TABS } from './widgets/catalog';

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
    const kinds = ['webcam', 'toonAlert', 'toonChat', 'text', 'toonGoal', 'toonRecent'] as const;
    const rects = kinds.map((k) => verticalRect(makeSource(k)));
    const overlap = (a: typeof rects[0], b: typeof rects[0]) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(overlap(rects[i], rects[j]), `${kinds[i]} / ${kinds[j]}`).toBe(false);
  });
  it('스트림 키는 8자 이상이어야 방송할 수 있다', () => {
    const base = { platform: 'youtube', method: 'key', channel: '', server: '', resolution: '1280x720', verticalResolution: '720x1280', fps: 30, bitrate: 4000, encoder: 'auto', title: '', privacy: 'public', keySaved: false, chear: null, rememberKey: true, targets: [] as never[] } as const;
    expect(streamReady({ ...base, key: '' })).toBe(false);
    expect(streamReady({ ...base, key: 'abcd-efgh' })).toBe(true);
    // 기억해 둔 키가 있으면 입력하지 않아도 방송할 수 있다
    expect(streamReady({ ...base, key: '', keySaved: true })).toBe(true);
    // 치어는 스트림 키 칸 대신 계정 연결로 정한다
    expect(streamReady({ ...base, platform: 'chear', key: 'abcd-efgh', keySaved: true })).toBe(false);
    expect(streamReady({ ...base, platform: 'chear', key: '', chear: { recommend: null } })).toBe(true);
  });
  it('유튜브 권장 비트레이트', () => {
    expect(bitrateRange({ resolution: '1280x720', fps: 30 })).toEqual([1500, 4000]);
    expect(bitrateRange({ resolution: '1920x1080', fps: 60 })).toEqual([4500, 9000]);
    expect(bitrateRange({ resolution: '1920x1080', fps: 30, platform: 'chear', chear: { recommend: { width: 1920, height: 1080, fps: 30, kbps: 8000 } } })).toEqual([3000, 8000]);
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
  it('위젯 20종(투네이션 18 + 치어 2): 모든 종류에 이름·설명·설정·기본값이 있고 묶음에 한 번씩 들어간다 (노래방 없음)', () => {
    expect(WIDGET_KINDS).toHaveLength(20);
    expect(WIDGET_KINDS.map((k) => KIND_META[k].label)).not.toContain('노래방');
    const grouped = [...WIDGET_GROUPS, ...CHEAR_GROUPS].flatMap((g) => g.kinds);
    expect([...grouped].sort()).toEqual([...WIDGET_KINDS].sort());
    for (const k of WIDGET_KINDS) {
      expect(KIND_META[k].widget, k).toBe(true);
      expect(WIDGET_INFO[k].kind).toBe(k);
      // 설정 칸이 없는 위젯은 웹에서 정한다는 안내가 있어야 한다
      expect(WIDGET_TABS[k].length || WEB_ONLY[k], k).toBeTruthy();
      // 설정 칸의 키는 모두 기본값이 있다 (안내 글 제외)
      for (const f of WIDGET_TABS[k].flatMap((t) => t.fields)) if (f.type !== 'note') expect(DEFAULT_WIDGET_SETTINGS[k], `${k}.${f.key}`).toHaveProperty(f.key);
    }
  });
  it('설정 창에서 뺀 칸의 옛 저장값은 버리고, 남은 칸은 지킨다', () => {
    expect(withoutDropped('toonQr', { fg: '#123456', caption: '내 문구' })).toEqual({ caption: '내 문구' });
    // 뺀 칸이 설정 창에 다시 들어가면 값이 켤 때마다 지워지므로 겹치면 안 된다
    for (const k of WIDGET_KINDS) for (const f of WIDGET_TABS[k].flatMap((t) => t.fields)) expect(DROPPED_OPTIONS[k] ?? [], k).not.toContain(f.key);
  });
  it('예전 위젯 소스 옮기기: 후원 자막 → 최근 알림, 룰렛·영상 후원 → 통합 알림창(이미 있으면 뺌)', () => {
    const src = (id: string, kind: string, name: string) => ({ ...makeSource('text'), id, kind, name }) as unknown as Scene['sources'][0];
    const scenes = [
      { id: 'a', name: 'A', sources: [src('1', 'toonTicker', '후원 자막'), src('2', 'toonRoulette', '룰렛'), src('3', 'toonVideo', '영상 후원'), src('4', 'toonKaraoke', '노래방')] },
      { id: 'b', name: 'B', sources: [src('5', 'toonAlert', '알림'), src('6', 'toonVideo', '영상 후원')] },
      { id: 'c', name: 'C', sources: [src('7', 'text', '글자')] },
    ] as unknown as Scene[];
    const out = migrateWidgetSources(scenes);
    expect(out[0].sources.map((x) => [x.kind, x.name])).toEqual([
      ['toonRecent', '최근 알림'],
      ['toonAlert', '통합 알림창'],
    ]);
    expect(out[1].sources.map((x) => x.kind)).toEqual(['toonAlert']);
    // 바뀐 게 없는 장면은 그대로
    expect(out[2]).toBe(scenes[2]);
  });
});
