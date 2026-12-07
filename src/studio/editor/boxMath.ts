// 미리보기 편집 계산 (OBS 미리보기와 같은 방식). 순수 함수만.
// - 상자는 캔버스 픽셀(1920×1080 등) 기준, 회전하기 전 상자 + 가운데 기준 회전(도, 시계 방향).
// - 모서리 손잡이는 비율을 지키고(Shift면 자유), 변 손잡이는 한쪽만 늘린다. 반대쪽 모서리·변은 제자리.
// - 옮길 때 캔버스 가장자리·가운데에 가까우면 붙는다(스냅).
// - 선택한 소스에서 캔버스 네 변까지 거리 선(간격 도우미)을 계산한다.

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 손잡이 위치: [-1|0|1, -1|0|1] (가로, 세로). 0이면 그 방향 가운데 */
export type Handle = readonly [number, number];

/** 왼쪽 위부터 시계 방향 8개 */
export const HANDLES: readonly Handle[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
];

const rad = (deg: number) => (deg * Math.PI) / 180;

export function rotatePoint(x: number, y: number, deg: number) {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return { x: x * c - y * s, y: x * s + y * c };
}

/** 회전한 상자를 감싸는 똑바른 상자 */
export function aabb(b: Box, rot: number): Box {
  if (!(rot % 360)) return b;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const pts = [
    rotatePoint(-b.w / 2, -b.h / 2, rot),
    rotatePoint(b.w / 2, -b.h / 2, rot),
    rotatePoint(b.w / 2, b.h / 2, rot),
    rotatePoint(-b.w / 2, b.h / 2, rot),
  ];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return { x: cx + x0, y: cy + y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
}

/**
 * 옮길 때 스냅: 상자(회전했으면 감싸는 상자)의 왼쪽·오른쪽·가운데가 캔버스 왼쪽·오른쪽·가운데에서 thr 픽셀 안이면 붙인다.
 * 세로도 같다. 가장 가까운 것 하나만.
 */
export function snapMove(b: Box, rot: number, W: number, H: number, thr: number): Box {
  const a = aabb(b, rot);
  const pick = (cands: number[]) => {
    let best = 0;
    let bestAbs = thr;
    for (const d of cands)
      if (Math.abs(d) <= bestAbs) {
        best = d;
        bestAbs = Math.abs(d);
      }
    return best;
  };
  const dx = pick([-a.x, W - (a.x + a.w), W / 2 - (a.x + a.w / 2)]);
  const dy = pick([-a.y, H - (a.y + a.h), H / 2 - (a.y + a.h / 2)]);
  return { ...b, x: b.x + dx, y: b.y + dy };
}

/**
 * 손잡이로 크기 조절. dx·dy는 누른 곳에서 움직인 거리(캔버스 픽셀).
 * 반대쪽 손잡이 자리를 그대로 두고, 회전한 상자는 회전한 방향으로 늘린다.
 */
export function resizeBox(start: Box, rot: number, handle: Handle, dx: number, dy: number, keepAspect: boolean, min = 8): Box {
  const [hx, hy] = handle;
  const cx = start.x + start.w / 2;
  const cy = start.y + start.h / 2;
  // 고정점(반대쪽)과 잡은 손잡이의 처음 자리
  const a = rotatePoint((-hx * start.w) / 2, (-hy * start.h) / 2, rot);
  const A = { x: cx + a.x, y: cy + a.y };
  const g = rotatePoint((hx * start.w) / 2, (hy * start.h) / 2, rot);
  const P = { x: cx + g.x + dx, y: cy + g.y + dy };
  // 상자 방향으로 본 고정점 → 손잡이
  const v = rotatePoint(P.x - A.x, P.y - A.y, -rot);
  let w = hx ? Math.max(min, v.x * hx) : start.w;
  let h = hy ? Math.max(min, v.y * hy) : start.h;
  if (keepAspect && hx && hy && start.w > 0 && start.h > 0) {
    const kx = w / start.w;
    const ky = h / start.h;
    let k = Math.abs(kx - 1) > Math.abs(ky - 1) ? kx : ky;
    k = Math.max(k, min / start.w, min / start.h);
    w = start.w * k;
    h = start.h * k;
  }
  const c = rotatePoint((hx * w) / 2, (hy * h) / 2, rot);
  const ncx = A.x + c.x;
  const ncy = A.y + c.y;
  return { x: ncx - w / 2, y: ncy - h / 2, w, h };
}

/** 회전 손잡이: 가운데를 중심으로 누른 곳 → 지금 마우스 각도만큼 돌린다 (도, 0~359 아님) */
export function rotateBy(start: Box, startRot: number, p0: { x: number; y: number }, p: { x: number; y: number }) {
  const cx = start.x + start.w / 2;
  const cy = start.y + start.h / 2;
  const a0 = Math.atan2(p0.y - cy, p0.x - cx);
  const a1 = Math.atan2(p.y - cy, p.x - cx);
  return startRot + ((a1 - a0) * 180) / Math.PI;
}

export interface SpacingLine {
  side: 'left' | 'right' | 'top' | 'bottom';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** 거리 (캔버스 픽셀) */
  px: number;
}

/**
 * 간격 도우미: 선택한 소스(감싸는 상자)의 각 변에서 캔버스 변까지 선.
 * 그 변이 캔버스 안에 있을 때만 (밖으로 나간 쪽, 딱 붙은 쪽은 없음). 선은 상자 가운데 높이·폭에.
 */
export function spacingLines(b: Box, rot: number, W: number, H: number): SpacingLine[] {
  const a = aabb(b, rot);
  const cx = Math.max(0, Math.min(W, a.x + a.w / 2));
  const cy = Math.max(0, Math.min(H, a.y + a.h / 2));
  const r = a.x + a.w;
  const btm = a.y + a.h;
  const out: SpacingLine[] = [];
  const near = (v: number) => Math.round(v) <= 0;
  if (a.x < W && !near(a.x)) out.push({ side: 'left', x1: 0, y1: cy, x2: a.x, y2: cy, px: Math.round(a.x) });
  if (r > 0 && !near(W - r)) out.push({ side: 'right', x1: r, y1: cy, x2: W, y2: cy, px: Math.round(W - r) });
  if (a.y < H && !near(a.y)) out.push({ side: 'top', x1: cx, y1: 0, x2: cx, y2: a.y, px: Math.round(a.y) });
  if (btm > 0 && !near(H - btm)) out.push({ side: 'bottom', x1: cx, y1: btm, x2: cx, y2: H, px: Math.round(H - btm) });
  return out;
}

/** 손잡이 마우스 모양 (회전 각도를 45도 단위로 반영) */
export function handleCursor(h: Handle, rot: number) {
  const names = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
  const base = Math.atan2(h[1], h[0]) * (180 / Math.PI) + rot;
  const i = ((Math.round(base / 45) % 4) + 4) % 4;
  return names[i];
}
