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
 * 옮길 때 스냅 (OBS 미리보기 GetSnapOffset · GetSourceSnapOffset과 같은 규칙, 기본 설정 그대로):
 * - 화면 가장자리: 왼쪽 → 없으면 오른쪽 (위 → 없으면 아래)
 * - 다른 소스: 화면 가장자리에 안 붙은 방향만, 다른 소스의 맞은편 변에 붙는다 (내 오른쪽 ↔ 그 왼쪽, 내 왼쪽 ↔ 그 오른쪽).
 *   다른 축으로 겹쳐 있어야 한다 (옆에 나란히 있을 때만)
 * - 가운데 붙기는 OBS 기본값처럼 끔 (center = true면 켬)
 * 회전했으면 감싸는 상자로 본다. thr = 캔버스 픽셀.
 */
export function snapMove(b: Box, rot: number, W: number, H: number, thr: number, others: Box[] = [], center = false): Box {
  const a = aabb(b, rot);
  const r = a.x + a.w;
  const btm = a.y + a.h;
  let dx = 0;
  let dy = 0;
  if (Math.abs(a.x) < thr) dx = -a.x;
  else if (Math.abs(W - r) < thr) dx = W - r;
  if (center && Math.abs(W - a.w) > thr && Math.abs(W / 2 - (a.x + a.w / 2)) < thr) dx = W / 2 - (a.x + a.w / 2);
  if (Math.abs(a.y) < thr) dy = -a.y;
  else if (Math.abs(H - btm) < thr) dy = H - btm;
  if (center && Math.abs(H - a.h) > thr && Math.abs(H / 2 - (a.y + a.h / 2)) < thr) dy = H / 2 - (a.y + a.h / 2);
  let sx: number | null = null;
  let sy: number | null = null;
  const nearer = (cur: number | null, d: number) => (Math.abs(d) < thr && (cur === null || Math.abs(d) < Math.abs(cur)) ? d : cur);
  for (const o of others) {
    const or = o.x + o.w;
    const ob = o.y + o.h;
    if (!dx && a.y < ob && btm > o.y) {
      sx = nearer(sx, o.x - r);
      sx = nearer(sx, or - a.x);
    }
    if (!dy && a.x < or && r > o.x) {
      sy = nearer(sy, o.y - btm);
      sy = nearer(sy, ob - a.y);
    }
  }
  if (sx !== null) dx = sx;
  if (sy !== null) dy = sy;
  return { ...b, x: b.x + dx, y: b.y + dy };
}

/** 점이 (회전한) 상자 안에 있는지 */
export function hitBox(b: Box, rot: number, px: number, py: number) {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const p = rotatePoint(px - cx, py - cy, -rot);
  return Math.abs(p.x) <= b.w / 2 && Math.abs(p.y) <= b.h / 2;
}

/**
 * 겹친 소스 돌아가며 고르기 (스트림랩스 editor.handleMouseUp): 이미 고른 소스를 움직이지 않고 누르면 그 자리에 겹친 다음(아래) 소스를 고른다.
 * ids: 그 자리에 있는 소스들, 위에서 아래 순서
 */
export function nextAtPoint(ids: string[], current: string | null) {
  if (ids.length < 2 || !current) return null;
  const i = ids.indexOf(current);
  return i < 0 ? null : ids[(i + 1) % ids.length];
}

/** 회전 붙기 (OBS RotateItem): Shift = 15도마다(7.5도 안), Ctrl = 안 붙음, 그 밖에는 45도마다 5도 안이면 붙는다 */
export function snapRotation(deg: number, shift: boolean, ctrl: boolean) {
  if (shift) return Math.round(deg / 15) * 15;
  if (ctrl) return deg;
  const near = Math.round(deg / 45) * 45;
  return Math.abs(deg - near) < 5 ? near : deg;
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
