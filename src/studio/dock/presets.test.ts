import { describe, expect, it } from 'vitest';
import { isValidLayout } from './grid';
import { PRESET_IDS, legacyLayoutTiles, normalizePanels, presetTiles } from './presets';

describe('기능 창 배치', () => {
  it('기본 배치는 모두 화면을 빈틈없이 덮고 미리보기가 있다', () => {
    for (const id of PRESET_IDS) {
      const t = presetTiles(id);
      expect(isValidLayout(t), id).toBe(true);
      expect(t.display, id).toBeTruthy();
    }
  });

  it('예전 4칸 배치를 옮긴다 (칸에 놓은 요소 그대로, 빈 칸은 빼고 이웃이 메움)', () => {
    const t = legacyLayoutTiles({ id: 'sidebar', slots: ['display', 'mixer', 'sources', 'scenes'] })!;
    expect(t.mixer).toEqual(presetTiles('sidebar').scenes);
    expect(t.scenes).toEqual(presetTiles('sidebar').mixer);
    // 빈 칸이 있으면 화면을 다 덮지 않으므로 그 모양의 기본값으로
    expect(legacyLayoutTiles({ id: 'default', slots: ['display', 'scenes', null, 'mixer'] })).toBeNull();
    expect(normalizePanels(undefined, { id: 'default', slots: ['display', 'scenes', null, 'mixer'] })).toEqual(presetTiles('default'));
  });

  it('저장된 배치 다듬기: 모르는 창·깨진 값·미리보기 없음은 기본 배치', () => {
    const ok = presetTiles('obs');
    expect(normalizePanels(ok)).toEqual(ok);
    expect(normalizePanels({ ...presetTiles('default'), foo: { x: 0, y: 0, w: 1, h: 1 } })).toEqual(presetTiles('default'));
    expect(normalizePanels({ scenes: { x: 0, y: 0, w: 1, h: 1 } })).toEqual(presetTiles('default'));
    expect(normalizePanels({ display: { x: 0, y: 0, w: 0.5, h: 1 } })).toEqual(presetTiles('default'));
    expect(normalizePanels('x')).toEqual(presetTiles('default'));
  });
});
