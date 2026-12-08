// 미리보기 선택 표시 그리기 (OBS 미리보기 방식). 순수 함수 → SVG 조각 문자열.
// - 마우스를 올린 소스: 파란 테두리 / 선택한 소스: 빨간 테두리 + 손잡이 8개 + 회전 손잡이 + 캔버스 변까지 거리 선(px)
// - 그룹: 빨간 점선 / 에이전트가 넣은 소스: 파란 점선
// - 화면(편집 미리보기, Display.tsx)과 메인 프로세스(엔진 화면 위 투명한 창, electron/selectionOverlay.ts)가 같이 쓴다.
// - 글자는 숫자(거리)뿐이다 → 사용자 글자가 SVG에 들어가지 않는다.
import { HANDLES, spacingLines, type Box } from './boxMath';

/** 칸 기준 비율(0~1) 상자 + 회전(도) */
export interface DrawBox {
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: number;
}

export interface SelectionDrawing {
  /** 캔버스 크기 (픽셀) — 거리 숫자 계산용 */
  canvasW: number;
  canvasH: number;
  hover?: DrawBox | null;
  sel?: (DrawBox & { locked?: boolean }) | null;
  group?: DrawBox | null;
  hints?: DrawBox[];
}

export const SEL_COLOR = '#ff2b2b';
export const HOVER_COLOR = '#3d8bff';
/** 회전 손잡이: 위 변 가운데에서 위로 */
export const ROT_KNOB = 16;
export const HANDLE_PX = 8;

const n = (v: number) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : 0);

export const hasDrawing = (d: SelectionDrawing | null | undefined) => !!d && !!(d.hover || d.sel || d.group || d.hints?.length);

function boxG(b: DrawBox, width: number, height: number, inner: (w: number, h: number) => string) {
  const w = b.w * width;
  const h = b.h * height;
  const cx = (b.x + b.w / 2) * width;
  const cy = (b.y + b.h / 2) * height;
  const rot = b.rot ? ` rotate(${n(b.rot)})` : '';
  return `<g transform="translate(${n(cx)} ${n(cy)})${rot}">${inner(w, h)}</g>`;
}

const rect = (w: number, h: number, color: string, sw: number, dash = false) =>
  `<rect x="${n(-w / 2)}" y="${n(-h / 2)}" width="${n(w)}" height="${n(h)}" fill="none" stroke="${color}" stroke-width="${sw}"${dash ? ' stroke-dasharray="6 4"' : ''}/>`;

const rotKnob = (h: number) =>
  `<line x1="0" y1="${n(-h / 2)}" x2="0" y2="${n(-h / 2 - ROT_KNOB)}" stroke="${SEL_COLOR}" stroke-width="2"/><circle cx="0" cy="${n(-h / 2 - ROT_KNOB)}" r="4.5" fill="${SEL_COLOR}"/>`;

export const HATCH_COLOR = 'rgba(150,150,150,0.8)';

/** 선택한 소스 중 화면(0,0~width,height) 밖 부분의 빗금. id는 칸 크기로 구분한다 (가로·세로 화면이 한 문서에 같이 있어도 안 섞이게) */
function overflowHatch(s: DrawBox, width: number, height: number) {
  const id = `toona-ov-${Math.round(width)}x${Math.round(height)}`;
  const big = Math.max(width, height) * 4;
  return (
    `<defs><pattern id="${id}-p" patternUnits="userSpaceOnUse" width="14" height="14" patternTransform="rotate(45)"><rect width="7" height="14" fill="${HATCH_COLOR}"/></pattern>` +
    `<mask id="${id}-m" maskUnits="userSpaceOnUse" x="${n(-big)}" y="${n(-big)}" width="${n(big * 2 + width)}" height="${n(big * 2 + height)}"><rect x="${n(-big)}" y="${n(-big)}" width="${n(big * 2 + width)}" height="${n(big * 2 + height)}" fill="#fff"/><rect x="0" y="0" width="${n(width)}" height="${n(height)}" fill="#000"/></mask></defs>` +
    `<g mask="url(#${id}-m)">${boxG(s, width, height, (w, h) => `<rect x="${n(-w / 2)}" y="${n(-h / 2)}" width="${n(w)}" height="${n(h)}" fill="rgba(0,0,0,0.55)"/><rect x="${n(-w / 2)}" y="${n(-h / 2)}" width="${n(w)}" height="${n(h)}" fill="url(#${id}-p)"/>`)}</g>`
  );
}

/** SVG 조각 (바깥 <svg>는 쓰는 쪽이 감싼다). width·height = 칸 크기(CSS 픽셀) */
export function selectionSvg(d: SelectionDrawing, width: number, height: number): string {
  if (!(width > 0 && height > 0)) return '';
  let out = '';
  for (const b of d.hints ?? []) out += boxG(b, width, height, (w, h) => rect(w, h, HOVER_COLOR, 2, true));
  if (d.hover) out += boxG(d.hover, width, height, (w, h) => rect(w, h, HOVER_COLOR, 2));
  if (d.group)
    out += boxG(d.group, width, height, (w, h) => rect(w, h, SEL_COLOR, 2, true) + `<rect x="${n(w / 2 - 4)}" y="${n(h / 2 - 4)}" width="8" height="8" fill="${SEL_COLOR}"/>`);
  if (d.sel) {
    const s = d.sel;
    // 화면 밖으로 나간 부분은 빗금 (OBS와 같음). 화면 안은 가리고(mask) 선택 상자 넓이만큼 칠한다
    if (s.x < 0 || s.y < 0 || s.x + s.w > 1 || s.y + s.h > 1 || s.rot) out += overflowHatch(s, width, height);
    // 거리 선: 캔버스 픽셀로 계산해 칸 크기로 줄인다
    const kx = width / d.canvasW;
    const ky = height / d.canvasH;
    const cb: Box = { x: s.x * d.canvasW, y: s.y * d.canvasH, w: s.w * d.canvasW, h: s.h * d.canvasH };
    for (const l of spacingLines(cb, s.rot ?? 0, d.canvasW, d.canvasH)) {
      const x1 = l.x1 * kx;
      const y1 = l.y1 * ky;
      const x2 = l.x2 * kx;
      const y2 = l.y2 * ky;
      out += `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${SEL_COLOR}" stroke-width="1.5"/>`;
      const horiz = l.side === 'left' || l.side === 'right';
      const tx = horiz ? (x1 + x2) / 2 : x1 + 6;
      const ty = horiz ? y1 - 6 : (y1 + y2) / 2 + 4;
      out += `<text x="${n(tx)}" y="${n(ty)}" text-anchor="${horiz ? 'middle' : 'start'}" font-size="12" font-weight="700" font-family="Pretendard, 'Malgun Gothic', sans-serif" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${l.px} px</text>`;
    }
    out += boxG(s, width, height, (w, h) => {
      let g = rect(w, h, SEL_COLOR, 2);
      if (!s.locked) {
        const r = HANDLE_PX / 2;
        g += rotKnob(h);
        for (const [hx, hy] of HANDLES) g += `<rect x="${n((hx * w) / 2 - r)}" y="${n((hy * h) / 2 - r)}" width="${HANDLE_PX}" height="${HANDLE_PX}" fill="${SEL_COLOR}"/>`;
      }
      return g;
    });
  }
  return out;
}

/** 받은 값 다듬기 (메인 프로세스에서): 숫자가 아니면 버린다 */
export function cleanDrawing(v: unknown): SelectionDrawing | null {
  if (!v || typeof v !== 'object') return null;
  const d = v as SelectionDrawing;
  const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
  const box = (b: unknown): DrawBox | null => {
    if (!b || typeof b !== 'object') return null;
    const o = b as DrawBox;
    if (![o.x, o.y, o.w, o.h].every(num)) return null;
    return { x: o.x, y: o.y, w: o.w, h: o.h, rot: num(o.rot) ? o.rot : undefined };
  };
  if (!num(d.canvasW) || !num(d.canvasH) || d.canvasW < 1 || d.canvasH < 1) return null;
  const sel = box(d.sel);
  return {
    canvasW: d.canvasW,
    canvasH: d.canvasH,
    hover: box(d.hover),
    sel: sel ? { ...sel, locked: (d.sel as { locked?: unknown }).locked === true } : null,
    group: box(d.group),
    hints: Array.isArray(d.hints) ? (d.hints.slice(0, 40).map(box).filter(Boolean) as DrawBox[]) : [],
  };
}
