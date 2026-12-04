// 편집기 화면 (스트림랩스 Editor): 레이아웃 편집기에서 고른 배치대로 요소(미리보기·미니 피드·장면·소스·믹서)를 칸에 놓는다.
// 칸 사이 손잡이를 끌어 아래 줄 높이를 바꾼다.
import { useStore } from '../../state/store';
import { studioStore, type ElementId, type LayoutId } from '../store';
import { DisplayArea } from './Display';
import { MiniFeed } from './MiniFeed';
import { MixerPanel, ScenesPanel, SourcesPanel } from './Panels';

export function renderElement(id: ElementId | null) {
  switch (id) {
    case 'display':
      return <DisplayArea />;
    case 'minifeed':
      return <MiniFeed />;
    case 'scenes':
      return <ScenesPanel />;
    case 'sources':
      return <SourcesPanel />;
    case 'mixer':
      return <MixerPanel />;
    default:
      return <div className="h-full rounded-control border border-dashed border-line" />;
  }
}

export function Editor() {
  const layout = useStore(studioStore, (s) => s.layout);
  const bottom = useStore(studioStore, (s) => s.bottomHeight);
  const feedCollapsed = useStore(studioStore, (s) => s.feedCollapsed);
  const [a, b, c, d, e] = layout.slots.map((x) => renderElement(x));
  /** 미니 피드가 들어간 가로 띠 칸의 높이: 접으면 머리줄만 */
  const bandH = (slot: number) => (layout.slots[slot] === 'minifeed' && feedCollapsed ? 40 : 128);
  return <EditorGrid id={layout.id} bottom={bottom} bandH={bandH} cells={[a, b, c, d, e]} />;
}

function EditorGrid({ id, bottom, bandH, cells: [a, b, c, d, e] }: { id: LayoutId; bottom: number; bandH: (slot: number) => number; cells: React.ReactNode[] }) {
  const cell = 'min-h-0 min-w-0';
  switch (id) {
    case 'classic':
      return (
        <div className="h-full flex flex-col">
          <div className={`flex-1 ${cell} bg-surface-sunken/40`}>{a}</div>
          <Resizer />
          <div style={{ height: bottom }} className="shrink-0 grid grid-cols-4 gap-3 px-3 pb-2">
            <div className={cell}>{b}</div>
            <div className={cell}>{c}</div>
            <div className={cell}>{d}</div>
            <div className={cell}>{e}</div>
          </div>
        </div>
      );
    case 'sidebar':
      return (
        <div className="h-full grid grid-cols-[1fr_340px]">
          <div className="min-h-0 flex flex-col">
            <div className={`flex-1 ${cell} bg-surface-sunken/40`}>{a}</div>
            <div style={{ height: bandH(1) }} className="shrink-0 px-3 pb-2">{b}</div>
          </div>
          <div className="min-h-0 grid grid-rows-3 gap-2 pr-3 py-2 border-l border-line pl-3">
            <div className={cell}>{c}</div>
            <div className={cell}>{d}</div>
            <div className={cell}>{e}</div>
          </div>
        </div>
      );
    case 'pyramid':
      return (
        <div className="h-full flex flex-col">
          <div className={`flex-1 ${cell} bg-surface-sunken/40`}>{a}</div>
          <Resizer />
          <div style={{ height: bottom }} className="shrink-0 grid grid-rows-2 gap-2 px-3 pb-2">
            <div className="min-h-0 grid grid-cols-2 gap-3">
              <div className={cell}>{b}</div>
              <div className={cell}>{c}</div>
            </div>
            <div className="min-h-0 grid grid-cols-2 gap-3">
              <div className={cell}>{d}</div>
              <div className={cell}>{e}</div>
            </div>
          </div>
        </div>
      );
    default:
      // 기본 (스트림랩스 1.22 기본 배치): 미리보기 · 미니 피드 띠 · 아래 3칸
      return (
        <div className="h-full flex flex-col">
          <div className={`flex-1 ${cell} bg-surface-sunken/40`}>{a}</div>
          <Resizer />
          <div style={{ height: bandH(1) }} className="shrink-0 px-3">{b}</div>
          <div aria-hidden className="h-2 shrink-0" />
          <div style={{ height: bottom }} className="shrink-0 grid grid-cols-3 gap-3 px-3 pb-2">
            <div className={cell}>{c}</div>
            <div className={cell}>{d}</div>
            <div className={cell}>{e}</div>
          </div>
        </div>
      );
  }
}

/** 손잡이: 위아래로 끌어 아래 줄 높이를 바꾼다 (160~460px) */
function Resizer() {
  const start = (e: React.PointerEvent) => {
    const y0 = e.clientY;
    const h0 = studioStore.get().bottomHeight;
    const move = (ev: PointerEvent) => studioStore.set({ bottomHeight: Math.max(160, Math.min(460, h0 - (ev.clientY - y0))) });
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div role="separator" aria-label="높이 조절" onPointerDown={start} className="h-3 shrink-0 flex items-center justify-center cursor-row-resize group">
      <span className="w-6 h-[3px] rounded-full bg-line-control group-hover:bg-text-secondary" />
    </div>
  );
}
