// 기능 창 놓기 계산 (순수 함수).
// 놓을 곳(창 위 5방향·화면 가장자리 4곳)마다 결과 배치를 미리 계산해서,
// 들어갈 수 없는 곳의 화살표는 아예 보여 주지 않는다 (놓은 뒤 "자리가 좁아요" 알림을 띄우지 않게).
import { insertAtEdge, isValidLayout, moveToEdge, removeTile, swapTiles, type MinSize } from './grid';
import { dockInto } from './splitTree';
import type { CanvasEdge, DockDirection, DropTarget, Tiles, WidgetId } from './types';

/** tile = 이미 놓인 창을 옮김, placing = [기능 창] 메뉴에서 새로 켜서 놓음 */
export type DropSource = 'tile' | 'placing';

const DIRS: DockDirection[] = ['top', 'bottom', 'left', 'right', 'center'];
const EDGES: CanvasEdge[] = ['top', 'bottom', 'left', 'right'];

/** 놓았을 때의 배치. 들어갈 수 없으면 null */
export function planDrop(tiles: Tiles, id: WidgetId, d: DropTarget, source: DropSource, min: MinSize, minRatio: number): Tiles | null {
  const next = planRaw(tiles, id, d, source, min, minRatio);
  // 빈틈·겹침·화면 밖이 생기는 결과는 "놓을 수 없음"으로 본다
  return next && isValidLayout(next) ? next : null;
}

function planRaw(tiles: Tiles, id: WidgetId, d: DropTarget, source: DropSource, min: MinSize, minRatio: number): Tiles | null {
  if (d.kind === 'edge') return source === 'tile' ? moveToEdge(tiles, id, d.edge, min) : insertAtEdge(tiles, id, d.edge, min);
  if (d.target === id) return null;
  // 가운데 = 자리 바꾸기: 이미 놓인 창끼리만
  if (d.dir === 'center') return source === 'tile' ? swapTiles(tiles, id, d.target) : null;
  const base = source === 'tile' ? removeTile(tiles, id) : tiles;
  return dockInto(base, d.target, id, d.dir, min, minRatio);
}

export interface DropOptions {
  /** 창마다 놓을 수 있는 방향 */
  dock: Partial<Record<WidgetId, DockDirection[]>>;
  /** 놓을 수 있는 화면 가장자리 */
  edge: CanvasEdge[];
  /** 놓을 수 있는 곳이 하나라도 있는지 */
  any: boolean;
}

/** 지금 배치에서 id 창을 놓을 수 있는 곳을 모두 구한다 (창 8개 × 5방향 + 가장자리 4곳 정도라 끌기 시작할 때 한 번 계산) */
export function dropOptions(tiles: Tiles, id: WidgetId, source: DropSource, min: MinSize, minRatio: number): DropOptions {
  const dock: DropOptions['dock'] = {};
  let any = false;
  for (const target of Object.keys(tiles)) {
    if (target === id) continue;
    const ok = DIRS.filter((dir) => planDrop(tiles, id, { kind: 'dock', target, dir }, source, min, minRatio) !== null);
    dock[target] = ok;
    if (ok.length) any = true;
  }
  const edge = EDGES.filter((e) => planDrop(tiles, id, { kind: 'edge', edge: e }, source, min, minRatio) !== null);
  return { dock, edge, any: any || edge.length > 0 };
}
