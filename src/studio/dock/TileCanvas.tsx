// 편집기 기능 창 배치 화면 (리모컨 src/shell/Canvas.tsx와 같은 방식, OBS의 '독'처럼).
// - 기능 창 머리줄을 끌면 창마다 가운데에 5방향 표시(위·아래·왼쪽·오른쪽 = 반 나눠 놓기, 가운데 = 자리 바꾸기)와
//   화면 가장자리 4곳 표시가 나온다. 놓은 곳에 들어가고, 원래 자리는 이웃 창이 메운다.
//   들어갈 수 없는 곳(최소 크기를 못 지킴)의 표시는 끌기 시작할 때 미리 계산해 숨긴다 (dock/drop.ts).
// - 창 사이 경계를 끌면 크기 조절 (맞닿은 창부터 줄고, 되돌리면 원래대로: dock/splitTree.ts organicResize).
// - [기능 창] 메뉴에서 켜면 가운데에 떠 있고, 머리줄을 끌어 놓을 곳에 놓는다 (ESC = 취소). 닫기는 머리줄 [X].
// - 잠그면(기능 창 잠그기) 옮기기·크기 조절·닫기를 막는다.
// - 방송 엔진 미리보기는 웹 화면 위에 그려지는 창이라, 끄는 동안 표시들은 data-floating으로 미리보기를 잠깐 숨긴다 (Display.tsx overlapsFloating).
import { ArrowLeftRight, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, PanelBottom, PanelLeft, PanelRight, PanelTop } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../state/app';
import { useStore } from '../../state/store';
import { TileContext } from '../editor/Panels';
import { studioStore } from '../store';
import { dropOptions, planDrop, type DropSource } from './drop';
import { removeTile, resizableEdges, type MinSize } from './grid';
import { PANELS } from './panels';
import { PANEL_IDS, isFixedPanel, type PanelId } from './presets';
import { organicResize } from './splitTree';
import type { CanvasEdge, DockDirection, DropTarget, Rect, Tiles } from './types';

const GAP = 10;
const FLOAT_W = 340;
const FLOAT_H = 280;
/** 경계를 끌 때 같은 묶음 크기의 10%까지 줄어든다 (리모컨과 같음) */
const MIN_RATIO = 0.1;

type Source = DropSource;
interface Drag {
  id: PanelId;
  source: Source;
  x: number;
  y: number;
  ox: number;
  oy: number;
  w: number;
  h: number;
}

function readDrop(clientX: number, clientY: number): DropTarget | null {
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    const raw = (el as HTMLElement).dataset?.drop;
    if (raw) return JSON.parse(raw) as DropTarget;
  }
  return null;
}

const setPanels = (panels: Tiles) => studioStore.set({ panels });

/** 기능 창 닫기 (미리보기는 닫지 않는다) */
export function closePanel(id: PanelId) {
  if (isFixedPanel(id)) return;
  setPanels(removeTile(studioStore.get().panels, id));
}

/** 기능 창 켜기: 편집기 가운데에 띄우고 놓을 곳을 고르게 한다 */
export function openPanel(id: PanelId) {
  const s = studioStore.get();
  if (s.panels[id]) return;
  studioStore.set({ placingPanel: id, page: 'editor' });
}

export function TileCanvas() {
  const tiles = useStore(studioStore, (s) => s.panels);
  const locked = useStore(studioStore, (s) => s.panelsLocked);
  const placing = useStore(studioStore, (s) => s.placingPanel);
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1, h: 1 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const [resizing, setResizing] = useState<'col' | 'row' | null>(null);

  useLayoutEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.max(1, e.contentRect.width), h: Math.max(1, e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const min: MinSize = useCallback((id) => {
    const m = PANELS[id as PanelId]?.min ?? { w: 160, h: 100 };
    return { w: Math.min(0.9, m.w / size.w), h: Math.min(0.9, m.h / size.h) };
  }, [size]);

  /** 놓기. 최소 크기를 못 지키면 놓지 않는다 */
  const place = useCallback(
    (id: PanelId, d: DropTarget, source: Source): boolean => {
      const next = planDrop(studioStore.get().panels, id, d, source, min, MIN_RATIO);
      // 들어갈 수 없는 곳은 화살표를 숨기므로 보통은 오지 않는다 (끄는 사이 창 크기가 바뀐 경우 대비)
      if (!next) {
        api.toast('자리가 좁아 여기에 놓을 수 없어요. 다른 곳에 놓아 주세요.', 'error');
        return false;
      }
      setPanels(next);
      return true;
    },
    [min],
  );

  // ESC: 기능 창 추가 취소
  useEffect(() => {
    if (!placing) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && studioStore.set({ placingPanel: null });
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [placing]);

  // 잠그면 추가 중이던 것도 취소
  useEffect(() => {
    if (locked && placing) studioStore.set({ placingPanel: null });
  }, [locked, placing]);

  const startDrag = (e: React.PointerEvent, id: PanelId, source: Source) => {
    if (e.button !== 0) return;
    const box = ref.current!.getBoundingClientRect();
    const frame = (e.currentTarget as HTMLElement).closest('[data-frame]')!.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    let active = false;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      if (!active && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;
      active = true;
      setDrag({ id, source, x: ev.clientX - box.left, y: ev.clientY - box.top, ox: start.x - frame.left, oy: start.y - frame.top, w: Math.min(frame.width, 420), h: Math.min(frame.height, 300) });
      setDrop(readDrop(ev.clientX, ev.clientY));
    };
    const up = (ev: PointerEvent) => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      setDrag(null);
      setDrop(null);
      if (!active) return;
      const d = readDrop(ev.clientX, ev.clientY);
      if (!d) return;
      if (place(id, d, source) && source === 'placing') studioStore.set({ placingPanel: null });
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  /** 경계 끌기: 끌기 시작한 배치를 기준으로 계산 → 되돌리면 밀렸던 창도 원래 크기 */
  const startResize = (e: React.PointerEvent, id: PanelId, edge: CanvasEdge) => {
    e.preventDefault();
    e.stopPropagation();
    const base = studioStore.get().panels;
    const sx = e.clientX;
    const sy = e.clientY;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    setResizing(edge === 'left' || edge === 'right' ? 'col' : 'row');
    let raf = 0;
    let last: PointerEvent | null = null;
    const apply = () => {
      raf = 0;
      if (!last) return;
      const delta = edge === 'left' || edge === 'right' ? (last.clientX - sx) / size.w : (last.clientY - sy) / size.h;
      setPanels(organicResize(base, id, edge, delta, min, MIN_RATIO));
    };
    const move = (ev: PointerEvent) => {
      last = ev;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const up = () => {
      if (raf) cancelAnimationFrame(raf);
      apply();
      setResizing(null);
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  const showIndicators = !!drag || !!placing;
  const indicatorSource: Source | null = drag?.source ?? (placing ? 'placing' : null);
  const movingId: PanelId | null = drag?.id ?? placing ?? null;
  // 놓을 수 있는 곳만 화살표를 보여 준다 (끄는 동안 배치는 그대로라 한 번만 계산)
  const options = useMemo(
    () => (showIndicators && movingId && indicatorSource ? dropOptions(tiles, movingId, indicatorSource, min, MIN_RATIO) : null),
    [showIndicators, movingId, indicatorSource, tiles, min],
  );
  // 미리보기 = 실제로 놓였을 때 그 창의 자리 (이웃을 밀어 자리를 만드는 경우도 그대로 보인다)
  const preview = drop && movingId && indicatorSource ? (planDrop(tiles, movingId, drop, indicatorSource, min, MIN_RATIO)?.[movingId] ?? null) : null;
  const px = (r: Rect) => ({
    left: r.x * size.w + GAP / 2,
    top: r.y * size.h + GAP / 2,
    width: Math.max(0, r.w * size.w - GAP),
    height: Math.max(0, r.h * size.h - GAP),
  });

  return (
    <div className={`h-full p-1 ${resizing === 'col' ? 'cursor-ew-resize select-none' : resizing === 'row' ? 'cursor-ns-resize select-none' : ''}`}>
      <div ref={ref} data-testid="tile-canvas" className="relative h-full">
        {/* 순서를 고정한다: 배치 객체의 키 순서가 바뀌어 DOM이 옮겨지면 끌던 포인터를 놓친다 */}
        {PANEL_IDS.filter((id) => tiles[id]).map((id) => {
          const r = tiles[id] as Rect;
          const meta = PANELS[id];
          if (!meta) return null;
          const edges = resizableEdges(r);
          const isDragged = drag?.id === id && drag.source === 'tile';
          return (
            <div key={id} data-frame data-panel={id} className={`absolute transition-[left,top,width,height] ease-out ${isDragged ? 'opacity-40' : ''}`} style={{ ...px(r), transitionDuration: drag || resizing ? '0ms' : '180ms' }}>
              <TileContext.Provider value={locked ? null : { title: meta.title, onHeaderPointerDown: (e) => startDrag(e, id, 'tile'), onClose: isFixedPanel(id) ? undefined : () => closePanel(id) }}>{meta.render()}</TileContext.Provider>
              {!drag && !locked && (
                <>
                  {edges.top && <div role="separator" aria-label={`${meta.title} 위쪽 크기 조절`} className="absolute -top-[7px] inset-x-2 h-[9px] cursor-ns-resize z-10" onPointerDown={(e) => startResize(e, id, 'top')} />}
                  {edges.bottom && <div role="separator" aria-label={`${meta.title} 아래쪽 크기 조절`} className="absolute -bottom-[7px] inset-x-2 h-[9px] cursor-ns-resize z-10" onPointerDown={(e) => startResize(e, id, 'bottom')} />}
                  {edges.left && <div role="separator" aria-label={`${meta.title} 왼쪽 크기 조절`} className="absolute -left-[7px] inset-y-2 w-[9px] cursor-ew-resize z-10" onPointerDown={(e) => startResize(e, id, 'left')} />}
                  {edges.right && <div role="separator" aria-label={`${meta.title} 오른쪽 크기 조절`} className="absolute -right-[7px] inset-y-2 w-[9px] cursor-ew-resize z-10" onPointerDown={(e) => startResize(e, id, 'right')} />}
                </>
              )}
              {showIndicators && !isDragged && !!options?.dock[id]?.length && <DockIndicator target={id} active={drop?.kind === 'dock' && drop.target === id ? drop.dir : null} allowed={options.dock[id]!} />}
            </div>
          );
        })}

        {preview && <div data-floating className="absolute pointer-events-none rounded-control bg-brand/20 border-2 border-brand z-30 transition-all duration-150" style={px(preview)} />}

        {showIndicators && options && <EdgeIndicators active={drop?.kind === 'edge' ? drop.edge : null} allowed={options.edge} />}

        {/* 추가 중인 기능 창: 가운데에 떠 있다. 끄는 동안에도 머리줄이 포인터를 잡고 있어야 해서 숨기기만 한다 */}
        {placing && PANELS[placing] && (
          <div
            data-frame
            data-floating
            data-testid="placing-panel"
            className={`absolute z-40 rounded-card bg-surface border-2 border-brand shadow-float p-2 ${drag?.source === 'placing' ? 'opacity-0 pointer-events-none' : ''}`}
            style={{ left: (size.w - FLOAT_W) / 2, top: (size.h - FLOAT_H) / 2, width: FLOAT_W, height: FLOAT_H }}
          >
            <TileContext.Provider value={{ title: PANELS[placing].title, onHeaderPointerDown: (e) => startDrag(e, placing, 'placing'), onClose: () => studioStore.set({ placingPanel: null }) }}>{PANELS[placing].render()}</TileContext.Provider>
          </div>
        )}

        {/* 끄는 중인 창: 반투명 상자가 포인터를 따라다닌다 */}
        {drag && (
          <div data-floating className="absolute z-50 pointer-events-none rounded-card bg-surface/90 border-2 border-brand shadow-float flex flex-col" style={{ left: drag.x - Math.min(drag.ox, drag.w - 20), top: drag.y - Math.min(drag.oy, 30), width: drag.w, height: drag.h }}>
            <div className="h-9 px-3 flex items-center text-[0.9375rem] font-bold text-text">{PANELS[drag.id].title}</div>
            <div className="flex-1 flex items-center justify-center px-3 text-center text-caption text-text-tertiary">{options && !options.any ? '놓을 자리가 없어요. 다른 기능 창을 닫거나 프로그램 창을 키워 주세요' : '놓을 곳의 화살표나 화면 가장자리 표시에 놓아 주세요'}</div>
          </div>
        )}
      </div>
      {placing && !drag && (
        <div data-floating className="fixed top-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-control bg-brand text-white text-caption font-semibold shadow-float pointer-events-none whitespace-nowrap">
          {options && !options.any ? '놓을 자리가 없어요. 다른 기능 창을 닫거나 프로그램 창을 키워 주세요 (ESC: 취소)' : '기능 창 머리줄을 끌어 놓을 곳의 화살표에 놓아 주세요 (ESC: 취소)'}
        </div>
      )}
    </div>
  );
}

const DIRS: { dir: Exclude<DockDirection, 'center'>; Icon: typeof ChevronUp; cls: string; label: string }[] = [
  { dir: 'top', Icon: ChevronUp, cls: 'left-1/2 -translate-x-1/2 top-0', label: '위쪽에 놓기' },
  { dir: 'bottom', Icon: ChevronDown, cls: 'left-1/2 -translate-x-1/2 bottom-0', label: '아래쪽에 놓기' },
  { dir: 'left', Icon: ChevronLeft, cls: 'top-1/2 -translate-y-1/2 left-0', label: '왼쪽에 놓기' },
  { dir: 'right', Icon: ChevronRight, cls: 'top-1/2 -translate-y-1/2 right-0', label: '오른쪽에 놓기' },
];

/** 창 가운데 5방향 표시. 들어갈 수 없는 방향은 그리지 않는다 (추가할 때는 가운데 = 자리 바꾸기도 없음) */
function DockIndicator({ target, active, allowed }: { target: PanelId; active: DockDirection | null; allowed: DockDirection[] }) {
  const btn = (on: boolean) => `absolute w-10 h-10 rounded-control border flex items-center justify-center shadow-float transition-all ${on ? 'bg-brand border-brand text-white scale-110' : 'bg-surface-raised border-line-strong text-text-secondary'}`;
  return (
    <div data-floating className="absolute inset-0 flex items-center justify-center z-20 pointer-events-none">
      <div className="relative w-[136px] h-[136px] pointer-events-auto">
        {DIRS.filter((d) => allowed.includes(d.dir)).map(({ dir, Icon, cls, label }) => (
          <div key={dir} data-drop={JSON.stringify({ kind: 'dock', target, dir })} data-testid={`drop-${target}-${dir}`} aria-label={`${PANELS[target].title} ${label}`} className={`${btn(active === dir)} ${cls}`}>
            <Icon size={20} className="pointer-events-none" />
          </div>
        ))}
        {allowed.includes('center') && (
          <div
            data-drop={JSON.stringify({ kind: 'dock', target, dir: 'center' })}
            data-testid={`drop-${target}-center`}
            aria-label={`${PANELS[target].title}와 자리 바꾸기`}
            className={`${btn(active === 'center')} left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2`}
          >
            <ArrowLeftRight size={18} className="pointer-events-none" />
          </div>
        )}
      </div>
    </div>
  );
}

/** 화면 가장자리 4곳 표시: 놓으면 그 가장자리에 긴 띠로 들어간다. 들어갈 수 없는 가장자리는 그리지 않는다 */
function EdgeIndicators({ active, allowed }: { active: CanvasEdge | null; allowed: CanvasEdge[] }) {
  const items: { edge: CanvasEdge; Icon: typeof PanelTop; cls: string; label: string }[] = [
    { edge: 'top', Icon: PanelTop, cls: 'top-1 left-1/2 -translate-x-1/2', label: '맨 위' },
    { edge: 'bottom', Icon: PanelBottom, cls: 'bottom-1 left-1/2 -translate-x-1/2', label: '맨 아래' },
    { edge: 'left', Icon: PanelLeft, cls: 'left-1 top-1/2 -translate-y-1/2', label: '맨 왼쪽' },
    { edge: 'right', Icon: PanelRight, cls: 'right-1 top-1/2 -translate-y-1/2', label: '맨 오른쪽' },
  ];
  return (
    <>
      {items.filter((it) => allowed.includes(it.edge)).map(({ edge, Icon, cls, label }) => (
        <div
          key={edge}
          data-floating
          data-drop={JSON.stringify({ kind: 'edge', edge })}
          data-testid={`drop-edge-${edge}`}
          aria-label={`${label}에 길게 놓기`}
          className={`absolute z-40 w-11 h-11 rounded-control border-2 flex items-center justify-center shadow-float ${cls} ${active === edge ? 'bg-brand border-brand text-white' : 'bg-surface-raised border-brand text-link'}`}
        >
          <Icon size={20} className="pointer-events-none" />
        </div>
      ))}
    </>
  );
}
