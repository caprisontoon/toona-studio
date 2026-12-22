import { beforeEach, describe, expect, it } from 'vitest';
import { settingsStore } from '../state/stores';
import { PARTS, applySettingsFile, buildSettingsFile, mergeTargets, readSettingsFile, withoutSecret, type PartId } from './settingsFile';
import { DEFAULT_SCENE_RULES } from './sceneRules';
import { newTarget } from './streamTargets';
import { studioStore, type Scene } from './store';

const ALL = PARTS.map((p) => p.id);
const initial = studioStore.get();
const src = (id: string, extra = {}) => ({ id, kind: 'text' as const, name: id, visible: true, locked: false, x: 0.1, y: 0.1, w: 0.2, h: 0.2, ...extra });
const A: Scene = { id: 'scA', name: '게임', sources: [src('s1', { group: 'g1', filters: [{ id: 'f1', type: 'colorCorrection', enabled: true, settings: { gamma: 0.2 } }], xf: { rotation: 90 } }), { ...src('s2'), kind: 'scene', options: { scene: 'scB' } }], groups: [{ id: 'g1', name: '묶음' }] };
const B: Scene = { id: 'scB', name: '대기', sources: [{ ...src('b1'), kind: 'browser', options: { url: 'https://example.com' } }] };

const roundTrip = (ids: PartId[]) => readSettingsFile(JSON.parse(buildSettingsFile(ids)))!;

beforeEach(() => {
  studioStore.set({
    ...initial,
    scenes: [A, B],
    activeSceneId: 'scA',
    collections: [{ id: 'c1', name: '내 방송' }, { id: 'c2', name: '토크' }],
    collectionId: 'c1',
    collectionData: { c2: { scenes: [{ id: 'scT', name: '토크', sources: [] }], activeSceneId: 'scT' } },
    hotkeys: { 'scene:scA': 'F5', record: 'F9' },
    sceneRules: { ...DEFAULT_SCENE_RULES, enabled: true, rules: [{ id: 'r1', enabled: true, kind: 'any', minCash: 1000, sceneId: 'scB', seconds: 10 }] },
    stream: { ...initial.stream, key: 'SECRET-STREAM-KEY', keySaved: true, server: 'srt://a.example:1?passphrase=SECRET-PASS', bitrate: 7000 },
  });
});

describe('설정 파일', () => {
  it('스트림 키·주소 속 비밀번호는 파일에 들어가지 않는다', () => {
    const text = buildSettingsFile(ALL);
    expect(text).not.toContain('SECRET');
    expect(text).not.toContain('keySaved": true');
    expect(withoutSecret('srt://x?mode=caller&passphrase=abc&latency=1')).toBe('srt://x?mode=caller&passphrase=&latency=1');
  });

  it('장면은 새 컬렉션으로 더하고, 단축키·규칙·장면 안 장면이 새 장면을 가리킨다', () => {
    const file = roundTrip(ALL);
    studioStore.set({ hotkeys: {}, sceneRules: DEFAULT_SCENE_RULES });
    applySettingsFile(file, ALL);
    const s = studioStore.get();
    expect(s.collections.map((c) => c.name)).toEqual(['내 방송', '토크', '토크 2', '내 방송 2']);
    // 쓰던 컬렉션이 열린 채로, 원래 컬렉션은 그대로
    expect(s.collections.find((c) => c.id === s.collectionId)?.name).toBe('내 방송 2');
    expect(s.collectionData.c1.scenes).toEqual([A, B]);
    const [a, b] = s.scenes;
    expect(a.id).not.toBe('scA');
    expect(a.sources[0]).toMatchObject({ name: 's1', group: 'g1', xf: { rotation: 90 }, filters: [{ type: 'colorCorrection', settings: { gamma: 0.2 } }] });
    expect(a.sources[1].options?.scene).toBe(b.id);
    expect(s.hotkeys).toEqual({ [`scene:${a.id}`]: 'F5', record: 'F9' });
    expect(s.sceneRules.rules[0].sceneId).toBe(b.id);
  });

  it('고른 부분만 바꾼다', () => {
    const file = roundTrip(ALL);
    studioStore.set({ hotkeys: { record: 'F1' }, stream: { ...studioStore.get().stream, bitrate: 3000 } });
    applySettingsFile(file, ['stream']);
    const s = studioStore.get();
    expect(s.stream.bitrate).toBe(7000);
    expect(s.hotkeys).toEqual({ record: 'F1' });
    expect(s.collections).toHaveLength(2);
  });

  it('같은 서버면 키와 주소를 그대로 두고, 서버가 바뀌면 알린다', () => {
    const file = roundTrip(['stream']);
    expect(applySettingsFile(file, ['stream'])).toEqual([]);
    expect(studioStore.get().stream).toMatchObject({ key: 'SECRET-STREAM-KEY', server: 'srt://a.example:1?passphrase=SECRET-PASS' });
    studioStore.set({ stream: { ...studioStore.get().stream, server: 'rtmp://other/live' } });
    expect(applySettingsFile(file, ['stream']).join()).toContain('스트림 키');
  });

  it('함께 송출: 같은 대상은 바꾸고 기억한 키 표시를 지키며, 서버가 다르면 새 대상으로', () => {
    const t = { ...newTarget('t1', 'horizontal'), server: 'rtmp://a/live', keySaved: true };
    const other = { ...newTarget('t2', 'horizontal'), server: 'rtmp://b/live', keySaved: true };
    const r = mergeTargets([t, other], [{ ...t, name: '새 이름', keySaved: false }, { ...other, server: 'rtmp://evil/live', keySaved: false }], () => 'n1');
    expect(r.map((x) => [x.id, x.name, x.server, x.keySaved])).toEqual([
      ['t1', '새 이름', 'rtmp://a/live', true],
      ['t2', '', 'rtmp://b/live', true],
      ['n1', '', 'rtmp://evil/live', false],
    ]);
  });

  it('망가진 값은 다듬고, 다른 파일·더 새 버전은 읽지 않는다', () => {
    const wrap = (parts: unknown, version = 1) => ({ kind: 'toona-studio/settings', version, parts });
    expect(readSettingsFile({ kind: 'x' })).toBeNull();
    expect(readSettingsFile(wrap({}, 99))).toBeNull();
    const f = readSettingsFile(wrap({ scenes: [{ name: 'x', scenes: [{ id: 'a', sources: [{ kind: 'constructor' }, { kind: 'text', x: 'no', options: { text: 'hi', bad: { a: 1 } } }, null] }] }, { scenes: 'no' }, null], audio: [{ id: 'm', kind: 'mic', volume: 900 }, { id: 'm2', kind: 'mic' }], stream: { stream: { fps: 144, bitrate: 1, resolution: '4k' } }, look: { panels: { display: 1 } } }))!;
    expect(f.parts.scenes).toHaveLength(1);
    expect(f.parts.scenes![0].scenes[0].sources).toMatchObject([{ kind: 'text', name: '텍스트', options: { text: 'hi' } }]);
    expect(f.parts.audio).toMatchObject([{ id: 'm', volume: 100 }]);
    expect(f.parts.stream?.stream).toMatchObject({ fps: 30, bitrate: 500, resolution: '1280x720', targets: [] });
    expect(f.parts.look?.panels.display).toBeTruthy();
    // 데스크톱 소리가 파일에 없어도 남는다
    applySettingsFile(f, ['audio']);
    expect(studioStore.get().mixer.map((c) => c.kind).sort()).toEqual(['desktop', 'mic']);
  });

  it('화면 모양: 테마·언어도 옮기되 다른 앱 설정은 넣지 않는다', () => {
    settingsStore.set({ theme: 'light', liveAlertbox: 'SECRET-ALERT' });
    const text = buildSettingsFile(ALL);
    expect(text).not.toContain('SECRET-ALERT');
    settingsStore.set({ theme: 'dark' });
    applySettingsFile(readSettingsFile(JSON.parse(text))!, ['look']);
    expect(settingsStore.get()).toMatchObject({ theme: 'light', liveAlertbox: 'SECRET-ALERT' });
  });

  it('컬렉션 하나만 내보내기', () => {
    const f = readSettingsFile(JSON.parse(buildSettingsFile(['scenes'], 'c2')))!;
    expect(f.parts.scenes!.map((c) => c.name)).toEqual(['토크']);
  });
});
