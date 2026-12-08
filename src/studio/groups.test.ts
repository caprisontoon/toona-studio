import { describe, expect, it } from 'vitest';
import { activeScene, addSource, canNestScene, deleteScene, duplicateCollection, groupBounds, groupSource, makeSource, moveSourceTo, normalizeGroups, removeGroup, reorderSource, studioStore, ungroupSource, type Scene } from './store';

const src = (id: string, group?: string) => ({ ...makeSource('color'), id, ...(group ? { group } : {}) });
const ids = (sc: Scene) => sc.sources.map((x) => x.id).join(',');

/** 시험용 장면 하나로 바꾸기 */
function useScene(sc: Scene, more: Scene[] = []) {
  studioStore.set({ scenes: [sc, ...more], activeSceneId: sc.id, programSceneId: sc.id, selectedSourceId: null });
}

describe('소스 그룹', () => {
  it('정리: 같은 그룹은 첫 소스 자리에 붙고, 빈 그룹·없는 그룹 표시는 지운다', () => {
    const sc = normalizeGroups({ id: 's', name: 's', groups: [{ id: 'g', name: 'g' }, { id: 'empty', name: 'e' }], sources: [src('a', 'g'), src('b'), src('c', 'g'), src('d', 'ghost')] });
    expect(ids(sc)).toBe('a,c,b,d');
    expect(sc.groups?.map((g) => g.id)).toEqual(['g']);
    expect(sc.sources.find((x) => x.id === 'd')?.group).toBeUndefined();
  });
  it('새 그룹 만들기 · 다른 소스 넣기 · 빼기 · 풀기', () => {
    useScene({ id: 's', name: 's', sources: [src('a'), src('b'), src('c')] });
    const g = groupSource('a', 'new');
    expect(activeScene().groups?.[0]).toMatchObject({ id: g, name: '그룹 1' });
    groupSource('c', g);
    expect(ids(activeScene())).toBe('a,c,b');
    ungroupSource('a');
    expect(activeScene().sources.filter((x) => x.group === g).map((x) => x.id)).toEqual(['c']);
    removeGroup(g);
    expect(activeScene().groups).toEqual([]);
    expect(activeScene().sources.every((x) => !x.group)).toBe(true);
  });
  it('끌어서 놓기: 그룹 사이에 놓으면 들어가고, 밖으로 끌어내면 빠진다', () => {
    useScene({ id: 's', name: 's', groups: [{ id: 'g', name: 'g' }], sources: [src('a', 'g'), src('b', 'g'), src('c')] });
    reorderSource(2, 1); // c를 a와 b 사이로
    expect(activeScene().sources.find((x) => x.id === 'c')?.group).toBe('g');
    useScene({ id: 's', name: 's', groups: [{ id: 'g', name: 'g' }], sources: [src('a', 'g'), src('b', 'g'), src('c')] });
    reorderSource(0, 3); // a를 그룹 밖 맨 아래(c 밑)로
    expect(ids(activeScene())).toBe('b,c,a');
    expect(activeScene().sources.find((x) => x.id === 'a')?.group).toBeUndefined();
  });
  it('그룹 안 소스의 맨 위·맨 아래는 그룹 안에서', () => {
    useScene({ id: 's', name: 's', groups: [{ id: 'g', name: 'g' }], sources: [src('x'), src('a', 'g'), src('b', 'g'), src('y')] });
    moveSourceTo('b', 'top');
    expect(ids(activeScene())).toBe('x,b,a,y');
    moveSourceTo('b', 'bottom');
    expect(ids(activeScene())).toBe('x,a,b,y');
  });
  it('그룹 상자: 보이는 소스만 감싼다', () => {
    const list = [{ ...src('a', 'g'), x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, { ...src('b', 'g'), x: 0.5, y: 0.4, w: 0.1, h: 0.1 }, { ...src('c', 'g'), visible: false, x: 0.9, y: 0.9, w: 0.1, h: 0.1 }];
    const r = groupBounds(list, 'g')!;
    expect([r.x, r.y, +(r.w).toFixed(3), +(r.h).toFixed(3)]).toEqual([0.1, 0.1, 0.5, 0.4]);
  });
});

describe('장면 안에 장면', () => {
  const nest = (id: string, scene: string) => ({ ...makeSource('scene'), id, options: { scene } });
  it('자기 자신·서로 넣기는 안 된다', () => {
    const scenes: Scene[] = [
      { id: 'A', name: 'A', sources: [nest('n1', 'B')] },
      { id: 'B', name: 'B', sources: [nest('n2', 'C')] },
      { id: 'C', name: 'C', sources: [] },
    ];
    expect(canNestScene(scenes, 'A', 'A')).toBe(false);
    expect(canNestScene(scenes, 'C', 'A')).toBe(false); // A → B → C 이므로 C에 A를 넣으면 돈다
    expect(canNestScene(scenes, 'C', 'B')).toBe(false);
    expect(canNestScene(scenes, 'A', 'C')).toBe(true);
    expect(canNestScene(scenes, 'A', 'nope')).toBe(false);
  });
  it('장면 소스를 추가하면 넣을 수 있는 장면을 미리 고른다', () => {
    useScene({ id: 'A', name: 'A', sources: [] }, [{ id: 'B', name: '웹캠 묶음', sources: [] }]);
    const s = addSource('scene');
    expect(s.options?.scene).toBe('B');
    expect(s.name).toBe('웹캠 묶음');
  });
  it('장면을 지우면 그 장면을 넣은 장면 소스도 빠진다', () => {
    useScene({ id: 'A', name: 'A', sources: [nest('n1', 'B'), src('k')] }, [{ id: 'B', name: 'B', sources: [] }]);
    deleteScene('B');
    expect(ids(studioStore.get().scenes[0])).toBe('k');
  });
  it('컬렉션 복사: 장면 소스가 새 장면을 가리킨다', () => {
    useScene({ id: 'A', name: 'A', sources: [nest('n1', 'B')] }, [{ id: 'B', name: 'B', sources: [] }]);
    const c = duplicateCollection(studioStore.get().collectionId)!;
    const data = studioStore.get().collectionData[c.id] ?? { scenes: studioStore.get().scenes };
    const [a, b] = data.scenes;
    expect(a.id).not.toBe('A');
    expect(a.sources[0].options?.scene).toBe(b.id);
  });
});

describe('엔진의 장면 넣기 (꼬인 데이터)', () => {
  it('서로 넣은 두 장면은 앞의 넣기만 받아들인다', async () => {
    const { acceptedNesting } = await import('./engineSpec');
    const scenes = [
      { id: 'a', sources: [{ id: 'n', kind: 'scene', options: { scene: 'b' } }] },
      { id: 'b', sources: [{ id: 'x', kind: 'color' }, { id: 'loop', kind: 'scene', options: { scene: 'a' } }, { id: 'self', kind: 'scene', options: { scene: 'b' } }, { id: 'gone', kind: 'scene', options: { scene: 'zz' } }] },
    ];
    expect([...acceptedNesting(scenes)]).toEqual(['a/n']);
  });
});
