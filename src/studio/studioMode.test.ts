import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_QUICK_TRANSITIONS, normalizeQuickTransitions, normalizeStudioOptions, planStudioTransition, quickLabel, quickTransitionSettings, tbarRelease, type StudioProgramState } from './studioMode';
import { DEFAULT_TRANSITION } from './transitions';
import { BLACK_SCENE_ID, PROGRAM_COPY_PREFIX } from './engineSpec';
import { buildSnapshot } from './engine';
import { programScene, releaseTbar, selectScene, setProgramScene, setStudioMode, setTbar, setTransition, studioStore, transition, updateSource, type Scene } from './store';

type S = { id: string; v?: number };
const hold = (x: S): S => ({ ...x });
const base = (p: Partial<StudioProgramState<S>> = {}): StudioProgramState<S> => ({
  scenes: [{ id: 'a' }, { id: 'b' }],
  activeSceneId: 'a',
  programSceneId: 'b',
  programCopy: null,
  programBlack: false,
  studioOptions: { duplicateScene: true, swapScenes: true },
  ...p,
});

describe('스튜디오 모드 전환 규칙 (OBS와 같게)', () => {
  it('전환하면 미리보기 장면이 프로그램으로, 미리보기에는 이전 프로그램 장면 (전환 후 장면 바꾸기)', () => {
    const p = planStudioTransition(base(), hold)!;
    expect(p.programSceneId).toBe('a');
    expect(p.programCopy).toEqual({ id: 'a' });
    expect(p.activeSceneId).toBe('b');
  });
  it('장면 바꾸기를 끄면 미리보기는 그대로', () => {
    const p = planStudioTransition(base({ studioOptions: { duplicateScene: true, swapScenes: false } }), hold)!;
    expect(p.activeSceneId).toBeUndefined();
  });
  it('장면 복제를 끄면 복사본이 없고, 같은 장면끼리는 전환하지 않는다', () => {
    const off = { duplicateScene: false, swapScenes: true };
    expect(planStudioTransition(base({ studioOptions: off }), hold)!.programCopy).toBeNull();
    expect(planStudioTransition(base({ studioOptions: off, programSceneId: 'a' }), hold)).toBeNull();
    // 장면 복제가 켜져 있으면 같은 장면도 다시 전환해서 고친 내용을 내보낸다 (장면 바꾸기는 하지 않음)
    const same = planStudioTransition(base({ programSceneId: 'a' }), hold)!;
    expect(same.programSceneId).toBe('a');
    expect(same.activeSceneId).toBeUndefined();
  });
  it('검정 화면으로 페이드: 처음엔 검게(미리보기 장면을 기억), 다시 누르면 그 장면이 나온다', () => {
    const first = planStudioTransition(base(), hold, { fadeToBlack: true })!;
    expect(first).toEqual({ programSceneId: 'a', programCopy: { id: 'a' }, programBlack: true });
    expect(first.activeSceneId).toBeUndefined();
    expect(planStudioTransition(base({ ...first, programBlack: true }), hold, { fadeToBlack: true })).toEqual({ programBlack: false });
  });
  it('검은 화면에서 [화면 전환]을 누르면 미리보기 장면으로 나온다', () => {
    const p = planStudioTransition(base({ programBlack: true, programSceneId: 'a', studioOptions: { duplicateScene: false, swapScenes: true } }), hold)!;
    expect(p).toMatchObject({ programSceneId: 'a', programBlack: false });
  });
  it('T바: 끝 10% 안 = 마치기, 처음 10% 안 = 취소, 가운데 = 멈춤', () => {
    expect(tbarRelease(0.95)).toBe('finish');
    expect(tbarRelease(0.05)).toBe('cancel');
    expect(tbarRelease(0.5)).toBe('hold');
  });
  it('빠른 화면 전환 기본값·글자·효과', () => {
    expect(DEFAULT_QUICK_TRANSITIONS.map(quickLabel)).toEqual(['컷', '페이드 (300ms)', '검정 화면으로 페이드 (300ms)']);
    const s = quickTransitionSettings({ id: 'x', type: 'slide', duration: 700 }, { ...DEFAULT_TRANSITION, direction: 'up' });
    expect(s).toMatchObject({ type: 'slide', duration: 700, direction: 'up' });
    expect(quickTransitionSettings(DEFAULT_QUICK_TRANSITIONS[2], { ...DEFAULT_TRANSITION, type: 'cut' }).type).toBe('fade');
  });
  it('저장값 다듬기', () => {
    expect(normalizeQuickTransitions(undefined)).toEqual(DEFAULT_QUICK_TRANSITIONS);
    expect(normalizeQuickTransitions([{ id: 'a', type: 'nope', duration: 99999 }, { id: 'a' }, null, { id: 'b', fadeToBlack: true, type: 'cut' }])).toEqual([
      { id: 'a', type: 'fade', duration: 5000 },
      { id: 'b', type: 'fade', duration: 300, fadeToBlack: true },
    ]);
    expect(normalizeQuickTransitions([])).toEqual([]);
    expect(normalizeStudioOptions({ swapScenes: false })).toEqual({ duplicateScene: true, swapScenes: false });
  });
});

describe('스튜디오 모드 상태·엔진 모습', () => {
  const scenes: Scene[] = [
    { id: 's1', name: '장면 1', sources: [{ id: 'x', kind: 'image', name: '그림', visible: true, locked: false, x: 0, y: 0, w: 0.5, h: 0.5 }] },
    { id: 's2', name: '장면 2', sources: [] },
  ];
  beforeEach(() => {
    studioStore.set({ scenes, activeSceneId: 's1', programSceneId: 's1', studioMode: false, dualOutput: false, programCopy: null, programBlack: false, tbar: null, transitionRun: null, studioOptions: { duplicateScene: true, swapScenes: true }, transition: { ...DEFAULT_TRANSITION } });
  });

  it('장면 복제: 전환한 뒤 미리보기에서 고쳐도 프로그램은 그대로, 엔진에는 원래 장면의 복사본으로', () => {
    setStudioMode(true);
    updateSource('x', { x: 0.3 });
    expect(programScene().sources[0].x).toBe(0);
    const snap = buildSnapshot(studioStore.get());
    const copy = snap.scenes.find((x) => x.copyOf === 's1')!;
    expect(copy.id.startsWith(PROGRAM_COPY_PREFIX)).toBe(true);
    expect(copy.sources[0].x).toBe(0);
    expect(snap.programSceneId).toBe(copy.id);
    expect(snap.scenes.some((x) => x.id === BLACK_SCENE_ID)).toBe(true);
    // 다시 전환하면 고친 것이 나가고, 엔진에는 새 복사본(다른 id)
    transition();
    expect(programScene().sources[0].x).toBe(0.3);
    expect(buildSnapshot(studioStore.get()).programSceneId).not.toBe(copy.id);
  });

  it('빠른 화면 전환은 그 전환에만 효과를 쓰고, 검정 화면으로 페이드는 엔진에 검정 장면을 보낸다', () => {
    setStudioMode(true);
    selectScene('s2');
    transition({ id: 'q', type: 'cut', duration: 300 });
    let snap = buildSnapshot(studioStore.get());
    expect(snap.transition?.type).toBe('cut');
    expect(studioStore.get().activeSceneId).toBe('s1');
    transition({ id: 'b', type: 'fade', duration: 500, fadeToBlack: true });
    snap = buildSnapshot(studioStore.get());
    expect(snap.programSceneId).toBe(BLACK_SCENE_ID);
    expect(snap.transition).toMatchObject({ type: 'fade', duration: 500 });
    // 장면 전환 창에서 효과를 바꾸면 다음 전환부터 그 효과
    setTransition({ type: 'slide' });
    expect(buildSnapshot(studioStore.get()).transition?.type).toBe('slide');
  });

  it('T바: 끄는 동안 엔진에 위치를 보내고, 끝까지 밀어 놓으면 전환, 가운데서 놓으면 멈춤, 처음으로 돌리면 취소', () => {
    setStudioMode(true);
    selectScene('s2');
    setTbar(0.5);
    expect(buildSnapshot(studioStore.get()).tbar).toBe(0.5);
    // T바를 쥐고 있으면 버튼 전환은 막힌다
    transition();
    expect(studioStore.get().programSceneId).toBe('s1');
    releaseTbar();
    expect(studioStore.get().tbar).toBe(0.5);
    setTbar(0.02);
    releaseTbar();
    expect(studioStore.get()).toMatchObject({ tbar: null, programSceneId: 's1' });
    setTbar(0.97);
    releaseTbar();
    expect(studioStore.get()).toMatchObject({ tbar: null, programSceneId: 's2', activeSceneId: 's1' });
    expect(buildSnapshot(studioStore.get()).tbar).toBeUndefined();
  });

  it('컷이면 T바를 쓸 수 없다', () => {
    setStudioMode(true);
    setTransition({ type: 'cut' });
    setTbar(0.5);
    expect(studioStore.get().tbar).toBeNull();
  });

  it('스튜디오 모드를 끄면 방송하던 장면이 그대로 남는다 (OBS와 같음)', () => {
    setStudioMode(true);
    selectScene('s2');
    setStudioMode(false);
    expect(studioStore.get()).toMatchObject({ studioMode: false, activeSceneId: 's1', programSceneId: 's1', programCopy: null });
    expect(buildSnapshot(studioStore.get()).scenes.some((x) => x.copyOf || x.id === BLACK_SCENE_ID)).toBe(false);
  });

  it('후원 장면 전환(방송 장면 바로 바꾸기)은 미리보기를 그대로 두고 T바를 푼다', () => {
    setStudioMode(true);
    setTbar(0.5);
    setProgramScene('s2');
    expect(studioStore.get()).toMatchObject({ programSceneId: 's2', activeSceneId: 's1', tbar: null });
    expect(programScene().id).toBe('s2');
  });
});
