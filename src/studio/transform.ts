// 소스 다듬기: 회전 · 뒤집기 · 자르기.
// - 위치·크기(x, y, w, h)는 회전하기 전 상자다. 회전은 상자 가운데를 중심으로 한다 (OBS와 같음).
// - 자르기는 원본의 비율(0~1)로 저장한다. 엔진이 원본 크기(픽셀)를 알면 픽셀로 바꿔 OBS에 넘긴다.
// - 화면(렌더러)·메인 프로세스(엔진)가 같이 쓰는 순수 모듈.
import type { CSSProperties } from 'react';

export interface Crop {
  l: number;
  t: number;
  r: number;
  b: number;
}

export interface SourceTransform {
  /** 시계 방향 각도 (0~359) */
  rotation?: number;
  /** 좌우 뒤집기 */
  flipH?: boolean;
  /** 상하 뒤집기 */
  flipV?: boolean;
  /** 자르기: 각 변에서 잘라 낼 비율 (0~0.9) */
  crop?: Crop;
}

export const NO_CROP: Crop = { l: 0, t: 0, r: 0, b: 0 };

/** 각도를 0~359로 */
export const normRotation = (deg: number) => ((Math.round(deg) % 360) + 360) % 360;

/** 잘라 낼 비율 다듬기: 각 변 0~0.9, 마주 보는 두 변 합은 0.95까지 (조금은 남긴다) */
export function clampCrop(c: Partial<Crop> | undefined): Crop {
  const v = (x: number | undefined) => Math.max(0, Math.min(0.9, Number.isFinite(x) ? (x as number) : 0));
  let { l, t, r, b } = { l: v(c?.l), t: v(c?.t), r: v(c?.r), b: v(c?.b) };
  if (l + r > 0.95) r = Math.max(0, 0.95 - l);
  if (t + b > 0.95) b = Math.max(0, 0.95 - t);
  return { l, t, r, b };
}

export const hasCrop = (c: Crop | undefined) => !!c && (c.l > 0 || c.t > 0 || c.r > 0 || c.b > 0);

/** 아무것도 안 바꾼 상태인가 */
export const isIdentity = (xf: SourceTransform | undefined) => !xf || (!normRotation(xf.rotation ?? 0) && !xf.flipH && !xf.flipV && !hasCrop(xf.crop));

/** 변형 정리: 기본값은 빼서 저장한다 (없으면 undefined) */
export function cleanTransform(xf: SourceTransform): SourceTransform | undefined {
  const out: SourceTransform = {};
  const rot = normRotation(xf.rotation ?? 0);
  if (rot) out.rotation = rot;
  if (xf.flipH) out.flipH = true;
  if (xf.flipV) out.flipV = true;
  const c = clampCrop(xf.crop);
  if (hasCrop(c)) out.crop = c;
  return Object.keys(out).length ? out : undefined;
}

/** OBS 자르기 픽셀 (원본 크기를 알아야 한다) */
export function cropPixels(c: Crop | undefined, width: number, height: number) {
  const k = clampCrop(c);
  return { left: Math.round(k.l * width), top: Math.round(k.t * height), right: Math.round(k.r * width), bottom: Math.round(k.b * height) };
}

/** 편집 화면: 소스 상자에 거는 회전·뒤집기 */
export function xfStyle(xf: SourceTransform | undefined): CSSProperties | undefined {
  if (!xf) return undefined;
  const rot = normRotation(xf.rotation ?? 0);
  const parts: string[] = [];
  if (rot) parts.push(`rotate(${rot}deg)`);
  if (xf.flipH || xf.flipV) parts.push(`scale(${xf.flipH ? -1 : 1}, ${xf.flipV ? -1 : 1})`);
  return parts.length ? { transform: parts.join(' '), transformOrigin: 'center' } : undefined;
}

/** 편집 화면: 자르기 흉내 — 안쪽을 키워 잘린 부분이 상자 밖으로 나가게 한다 (상자는 overflow: hidden) */
export function cropInnerStyle(c: Crop | undefined): CSSProperties | undefined {
  if (!hasCrop(c)) return undefined;
  const k = clampCrop(c);
  const w = 1 - k.l - k.r;
  const h = 1 - k.t - k.b;
  return { position: 'absolute', left: `${(-k.l / w) * 100}%`, top: `${(-k.t / h) * 100}%`, width: `${100 / w}%`, height: `${100 / h}%` };
}

/** 선택 테두리: 회전만 따라간다 (뒤집기는 모양이 같으니 무시) */
export function selectionStyle(xf: SourceTransform | undefined): CSSProperties | undefined {
  const rot = normRotation(xf?.rotation ?? 0);
  return rot ? { transform: `rotate(${rot}deg)`, transformOrigin: 'center' } : undefined;
}
