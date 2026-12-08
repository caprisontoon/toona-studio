import { describe, expect, it } from 'vitest';
import { cleanTransform, clampCrop, cropInnerStyle, cropPixels, isIdentity, normRotation, xfStyle } from './transform';

describe('소스 다듬기', () => {
  it('각도는 0~359로', () => {
    expect(normRotation(-90)).toBe(270);
    expect(normRotation(450)).toBe(90);
    expect(normRotation(360)).toBe(0);
  });
  it('자르기는 각 변 0~0.9, 마주 보는 두 변 합 0.95까지', () => {
    expect(clampCrop({ l: -1, r: 2 })).toEqual({ l: 0, t: 0, r: 0.9, b: 0 });
    expect(clampCrop({ l: 0.6, r: 0.6 })).toEqual({ l: 0.6, t: 0, r: expect.closeTo(0.35, 5), b: 0 });
    expect(cropPixels({ l: 0.1, t: 0.25, r: 0, b: 0 }, 1920, 1080)).toEqual({ left: 192, top: 270, right: 0, bottom: 0 });
  });
  it('기본값은 빼고 저장 (아무것도 안 바꾸면 없음)', () => {
    expect(cleanTransform({ rotation: 360, flipH: false, crop: { l: 0, t: 0, r: 0, b: 0 } })).toBeUndefined();
    expect(cleanTransform({ rotation: -90, flipV: true })).toEqual({ rotation: 270, flipV: true });
    expect(isIdentity(undefined)).toBe(true);
    expect(isIdentity({ flipH: true })).toBe(false);
  });
  it('편집 화면 흉내: 회전·뒤집기 CSS, 자르기는 안쪽을 키워 밖으로', () => {
    expect(xfStyle({ rotation: 90, flipH: true })?.transform).toBe('rotate(90deg) scale(-1, 1)');
    expect(xfStyle({})).toBeUndefined();
    const c = cropInnerStyle({ l: 0.25, t: 0, r: 0.25, b: 0 })!;
    expect(c.width).toBe('200%');
    expect(c.left).toBe('-50%');
  });
});
