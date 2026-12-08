// 기능 창(장면·소스·믹서 등) 배치 타입. 리모컨의 위젯 배치(src/layout)와 같은 모양이다.
// 좌표는 편집기 화면 기준 0~1 비율 → 창 크기가 바뀌어도 비율이 유지된다.

/** 기능 창 id (panels.tsx의 PANELS 키) */
export type WidgetId = string;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Tiles = Partial<Record<WidgetId, Rect>>;

export type DockDirection = 'top' | 'bottom' | 'left' | 'right' | 'center';
export type CanvasEdge = 'top' | 'bottom' | 'left' | 'right';

/** 끄는 중 놓일 곳: 기능 창 위 5방향 표시 또는 화면 가장자리 표시 */
export type DropTarget = { kind: 'dock'; target: WidgetId; dir: DockDirection } | { kind: 'edge'; edge: CanvasEdge };
