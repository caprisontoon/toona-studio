import { describe, expect, it } from 'vitest';
import { dropOptions, planDrop } from './drop';
import type { Tiles } from './types';

const noMin = () => ({ w: 0.05, h: 0.05 });
// 왼쪽 반 = a, 오른쪽 반 = b
const two: Tiles = { a: { x: 0, y: 0, w: 0.5, h: 1 }, b: { x: 0.5, y: 0, w: 0.5, h: 1 } };

describe('dropOptions', () => {
  it('넉넉하면 모든 방향 · 가장자리를 보여 준다', () => {
    const o = dropOptions(two, 'a', 'tile', noMin, 0.1);
    expect(o.dock.b).toEqual(['top', 'bottom', 'left', 'right', 'center']);
    expect(o.dock.a).toBeUndefined(); // 끄는 창 자신에는 표시가 없다
    expect(o.edge).toEqual(['top', 'bottom', 'left', 'right']);
    expect(o.any).toBe(true);
  });

  it('새로 켜는 창은 자리 바꾸기(가운데)가 없다', () => {
    const o = dropOptions(two, 'c', 'placing', noMin, 0.1);
    expect(o.dock.a).not.toContain('center');
    expect(o.dock.b).not.toContain('center');
  });

  it('가로로 들어갈 자리가 없으면 왼쪽·오른쪽 화살표만 빠진다', () => {
    // 너비 최소 0.4: 창 두 개 + 새 창 하나를 가로로 놓을 수 없다 (0.4 × 3 > 1)
    const wide = () => ({ w: 0.4, h: 0.1 });
    const o = dropOptions(two, 'c', 'placing', wide, 0.1);
    expect(o.dock.a).toEqual(['top', 'bottom']);
    expect(o.dock.b).toEqual(['top', 'bottom']);
    expect(o.edge).toEqual(['top', 'bottom']);
  });

  it('어디에도 못 놓으면 any = false', () => {
    const big = () => ({ w: 0.6, h: 0.6 });
    const o = dropOptions(two, 'c', 'placing', big, 0.1);
    expect(o.any).toBe(false);
    expect(o.edge).toEqual([]);
  });

  it('보여 준 곳은 실제로 놓아도 성공하고, 숨긴 곳은 실패한다 (표시와 결과가 같다)', () => {
    const wide = () => ({ w: 0.4, h: 0.1 });
    const o = dropOptions(two, 'c', 'placing', wide, 0.1);
    for (const target of ['a', 'b']) {
      for (const dir of ['top', 'bottom', 'left', 'right'] as const) {
        const ok = planDrop(two, 'c', { kind: 'dock', target, dir }, 'placing', wide, 0.1) !== null;
        expect(ok).toBe(o.dock[target]!.includes(dir));
      }
    }
  });
});
