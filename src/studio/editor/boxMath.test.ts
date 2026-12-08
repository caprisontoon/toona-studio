import { describe, expect, it } from 'vitest';
import { aabb, handleCursor, resizeBox, rotateBy, snapMove, snapRotation, spacingLines, hitBox, nextAtPoint } from './boxMath';
import { cleanDrawing, hasDrawing, selectionSvg } from './selectionDraw';

const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(0.01);

describe('boxMath', () => {
  it('회전한 상자를 감싸는 상자', () => {
    const a = aabb({ x: 0, y: 0, w: 200, h: 100 }, 90);
    close(a.x, 50);
    close(a.y, -50);
    close(a.w, 100);
    close(a.h, 200);
  });

  it('옮길 때 가장자리에 붙는다 (OBS 기본: 가운데는 안 붙음)', () => {
    expect(snapMove({ x: 6, y: 300, w: 100, h: 100 }, 0, 1920, 1080, 10)).toMatchObject({ x: 0, y: 300 });
    expect(snapMove({ x: 1816, y: 975, w: 100, h: 100 }, 0, 1920, 1080, 10)).toMatchObject({ x: 1820, y: 980 });
    expect(snapMove({ x: 905, y: 485, w: 100, h: 100 }, 0, 1920, 1080, 10)).toMatchObject({ x: 905, y: 485 });
    expect(snapMove({ x: 905, y: 485, w: 100, h: 100 }, 0, 1920, 1080, 10, [], true)).toMatchObject({ x: 910, y: 490 });
    expect(snapMove({ x: 300, y: 300, w: 100, h: 100 }, 0, 1920, 1080, 10)).toMatchObject({ x: 300, y: 300 });
  });

  it('다른 소스 맞은편 변에 붙는다 (옆에 나란히 있을 때만)', () => {
    const other = { x: 500, y: 300, w: 200, h: 200 };
    // 내 오른쪽(495)이 그 왼쪽(500)에 붙음
    expect(snapMove({ x: 395, y: 350, w: 100, h: 100 }, 0, 1920, 1080, 10, [other])).toMatchObject({ x: 400 });
    // 내 왼쪽(706)이 그 오른쪽(700)에 붙음
    expect(snapMove({ x: 706, y: 350, w: 100, h: 100 }, 0, 1920, 1080, 10, [other])).toMatchObject({ x: 700 });
    // 세로로 겹치지 않으면 안 붙음
    expect(snapMove({ x: 395, y: 800, w: 100, h: 100 }, 0, 1920, 1080, 10, [other])).toMatchObject({ x: 395 });
    // 아래 변에 붙음
    expect(snapMove({ x: 550, y: 504, w: 100, h: 100 }, 0, 1920, 1080, 10, [other])).toMatchObject({ y: 500 });
  });

  it('점이 상자 안에 있는지 · 겹친 소스 돌아가며 고르기', () => {
    expect(hitBox({ x: 0, y: 0, w: 200, h: 100 }, 0, 150, 50)).toBe(true);
    expect(hitBox({ x: 0, y: 0, w: 200, h: 100 }, 90, 180, 50)).toBe(false);
    expect(hitBox({ x: 0, y: 0, w: 200, h: 100 }, 90, 100, -40)).toBe(true);
    expect(nextAtPoint(['a', 'b', 'c'], 'a')).toBe('b');
    expect(nextAtPoint(['a', 'b', 'c'], 'c')).toBe('a');
    expect(nextAtPoint(['a'], 'a')).toBeNull();
    expect(nextAtPoint(['a', 'b'], 'x')).toBeNull();
  });

  it('회전 붙기', () => {
    expect(snapRotation(43, false, false)).toBe(45);
    expect(snapRotation(38, false, false)).toBe(38);
    expect(snapRotation(38, true, false)).toBe(45);
    expect(snapRotation(43, false, true)).toBe(43);
  });

  it('오른쪽 아래 모서리: 왼쪽 위는 제자리, 비율 유지', () => {
    const b = resizeBox({ x: 100, y: 100, w: 200, h: 100 }, 0, [1, 1], 200, 10, true);
    close(b.x, 100);
    close(b.y, 100);
    close(b.w, 400);
    close(b.h, 200);
  });

  it('Shift(비율 자유)·변 손잡이', () => {
    const free = resizeBox({ x: 100, y: 100, w: 200, h: 100 }, 0, [1, 1], 200, 10, false);
    expect(free).toMatchObject({ x: 100, y: 100, w: 400, h: 110 });
    const left = resizeBox({ x: 100, y: 100, w: 200, h: 100 }, 0, [-1, 0], -50, 999, true);
    expect(left).toMatchObject({ x: 50, y: 100, w: 250, h: 100 });
    const top = resizeBox({ x: 100, y: 100, w: 200, h: 100 }, 0, [0, -1], 999, 30, true);
    expect(top).toMatchObject({ x: 100, y: 130, w: 200, h: 70 });
  });

  it('너무 작게는 안 줄어든다', () => {
    const b = resizeBox({ x: 100, y: 100, w: 200, h: 100 }, 0, [1, 0], -500, 0, false);
    expect(b.w).toBe(8);
    expect(b.x).toBe(100);
  });

  it('회전한 상자: 반대쪽 모서리가 제자리', () => {
    const start = { x: 0, y: 0, w: 200, h: 100 };
    // 90도 회전한 상자의 [1,0] 손잡이는 화면 아래쪽을 향한다 → 아래로 끌면 늘어난다
    const b = resizeBox(start, 90, [1, 0], 0, 50, false);
    close(b.w, 250);
    close(b.h, 100);
    // 고정점(왼쪽 변 가운데 = 회전 후 위쪽)은 그대로
    const before = { x: 100, y: 50 - 100 };
    const after = { x: b.x + b.w / 2, y: b.y + b.h / 2 - b.w / 2 };
    close(after.x, before.x);
    close(after.y, before.y);
  });

  it('회전 손잡이', () => {
    const deg = rotateBy({ x: 0, y: 0, w: 100, h: 100 }, 0, { x: 50, y: -20 }, { x: 120, y: 50 });
    close(deg, 90);
  });

  it('거리 선: 캔버스 안에 있는 변만', () => {
    const l = spacingLines({ x: 540, y: 0, w: 1380, h: 1080 }, 0, 1920, 1080);
    expect(l.map((x) => x.side)).toEqual(['left']);
    expect(l[0]).toMatchObject({ px: 540, x1: 0, x2: 540, y1: 540 });
    const all = spacingLines({ x: 100, y: 100, w: 100, h: 100 }, 0, 1920, 1080);
    expect(all.map((x) => [x.side, x.px])).toEqual([
      ['left', 100],
      ['right', 1720],
      ['top', 100],
      ['bottom', 880],
    ]);
    // 밖으로 나간 쪽은 없음
    expect(spacingLines({ x: -50, y: 100, w: 100, h: 100 }, 0, 1920, 1080).some((x) => x.side === 'left')).toBe(false);
  });

  it('손잡이 마우스 모양', () => {
    expect(handleCursor([1, 1], 0)).toBe('nwse-resize');
    expect(handleCursor([1, 0], 0)).toBe('ew-resize');
    expect(handleCursor([1, 0], 90)).toBe('ns-resize');
  });
});

describe('selectionDraw', () => {
  it('선택은 빨강 + 손잡이 8개 + 회전 손잡이 + 거리 글자, 마우스 올림은 파랑', () => {
    const svg = selectionSvg({ canvasW: 1920, canvasH: 1080, sel: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, hover: { x: 0, y: 0, w: 0.1, h: 0.1 } }, 960, 540);
    expect(svg).toContain('#ff2b2b');
    expect(svg).toContain('#3d8bff');
    expect(svg.match(/width="8"/g)?.length).toBe(8);
    expect(svg).toContain('<circle');
    expect(svg).toContain('480 px');
    expect(svg).toContain('270 px');
  });

  it('잠긴 소스는 손잡이 없음', () => {
    const svg = selectionSvg({ canvasW: 1920, canvasH: 1080, sel: { x: 0.25, y: 0.25, w: 0.5, h: 0.5, locked: true } }, 960, 540);
    expect(svg).not.toContain('<circle');
  });

  it('받은 값 다듬기', () => {
    expect(cleanDrawing(null)).toBeNull();
    expect(cleanDrawing({ canvasW: 'x' })).toBeNull();
    const d = cleanDrawing({ canvasW: 1920, canvasH: 1080, sel: { x: 0, y: 0, w: 1, h: 'a' }, hover: { x: 0, y: 0, w: 1, h: 1, rot: 'z' }, hints: [{ x: 0, y: 0, w: 1, h: 1 }, 3] });
    expect(d?.sel).toBeNull();
    expect(d?.hover).toEqual({ x: 0, y: 0, w: 1, h: 1, rot: undefined });
    expect(d?.hints).toHaveLength(1);
    expect(hasDrawing(d)).toBe(true);
    expect(hasDrawing({ canvasW: 1, canvasH: 1, hints: [] })).toBe(false);
  });
});

describe('화면 밖 빗금 (OBS와 같음)', () => {
  it('선택한 소스가 화면 밖으로 나가면 빗금을 그리고, 안에 있으면 안 그린다', () => {
    const out = selectionSvg({ canvasW: 1920, canvasH: 1080, sel: { x: 0.7, y: 0.2, w: 0.5, h: 0.5 } }, 960, 540);
    expect(out).toContain('toona-ov-960x540-p');
    expect(out).toContain('mask="url(#toona-ov-960x540-m)"');
    const inside = selectionSvg({ canvasW: 1920, canvasH: 1080, sel: { x: 0.2, y: 0.2, w: 0.5, h: 0.5 } }, 960, 540);
    expect(inside).not.toContain('toona-ov');
  });
  it('마우스만 올린 소스는 밖으로 나가도 빗금이 없다', () => {
    expect(selectionSvg({ canvasW: 1920, canvasH: 1080, hover: { x: 0.8, y: 0, w: 0.5, h: 0.5 } }, 960, 540)).not.toContain('toona-ov');
  });
});
