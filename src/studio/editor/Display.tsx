// 편집기 미리보기 영역 (스트림랩스 Display).
// - 기본: 가로(16:9) 화면 하나
// - 가로/세로 모드: 가로 화면 + 세로(9:16) 화면 나란히. 소스마다 보일 화면을 고른다
// - 스튜디오 모드: 미리보기(왼쪽) · 전환 칸(StudioControls.tsx) · 프로그램(오른쪽), OBS와 같은 배치
// OBS 미리보기처럼: 마우스를 올리면 파란 테두리, 누르면 선택(빨간 테두리 + 손잡이 8개 + 회전 손잡이 + 캔버스 변까지 거리 px).
// 끌면 이동(화면 가장자리·다른 소스 변에 붙음, Ctrl = 안 붙음), 모서리 손잡이는 비율 유지(Shift = 자유), 변 손잡이는 한쪽만,
// 회전은 45도 근처에서 붙음(Shift = 15도씩). 붙기·회전 규칙은 OBS 소스와 스트림랩스 설치 파일 분석 결과를 따랐다. 방송 화면은 고칠 수 없다.
// 방송 엔진이 켜져 있으면 가로 화면 위에 OBS가 그린 실제 화면(캡처·카메라 포함)을 겹친다 (EngineSurface).
// OBS 화면은 클릭이 통과하므로 끌기·오른쪽 클릭은 아래 편집 화면이 그대로 받는다.
import { Info, Plus, Sparkles, SquareArrowOutUpRight } from 'lucide-react';
import { useContext, useEffect, useRef, useState } from 'react';
import { desktop } from '../../platform';
import { engineStore } from '../engine';
import { useStore } from '../../state/store';
import { focusAgent } from '../agent';
import { useData } from '../../lib/hooks';
import { dataSource } from '../../lib/dataSource';
import { openSourceMenu } from './SourceMenu';
import { SBtn } from '../parts';
import { WidgetSlotContext } from '../SourceView';
import { XfSourceView } from '../XfSourceView';
import { cleanTransform, normRotation } from '../transform';
import { HANDLES, aabb, handleCursor, hitBox, nextAtPoint, resizeBox, rotateBy, snapMove, snapRotation, type Box, type Handle } from './boxMath';
import { ROT_KNOB, hasDrawing, selectionSvg, type SelectionDrawing } from './selectionDraw';
import { StudioControls } from './StudioControls';
import { activeScene, findSource, groupBounds, isWidget, openSettings, programScene, setHighlight, studioStore, updateSource, updateSources, verticalRect, type Rect, type Scene, type StudioSource } from '../store';

type Orientation = 'horizontal' | 'vertical';

export function DisplayArea() {
  const dual = useStore(studioStore, (s) => s.dualOutput);
  const studio = useStore(studioStore, (s) => s.studioMode);
  const scene = useStore(studioStore, (s) => activeScene(s));
  const program = useStore(studioStore, (s) => programScene(s));
  const black = useStore(studioStore, (s) => s.programBlack);

  // 스튜디오 모드는 가로 화면 하나만 (가로/세로 모드와 동시에 켤 수 없다, modes.ts). 배치는 OBS와 같다: 미리보기 · 전환 칸 · 프로그램
  if (studio) {
    return (
      <div className="h-full flex items-stretch gap-3 p-3">
        <Labeled label="미리보기" sub={scene.name} onPointerDown={deselectOutside}>
          <Canvases scene={scene} editable dual={false} />
        </Labeled>
        <StudioControls />
        <Labeled label="프로그램" sub={black ? `${program.name} · 검정 화면` : program.name} live>
          <ProgramView scene={program} preview={scene} />
        </Labeled>
      </div>
    );
  }
  return (
    <div className="h-full p-3" data-testid="display-area" onPointerDown={deselectOutside}>
      <Canvases scene={scene} editable dual={dual} />
    </div>
  );
}

/** 화면 밖 회색 칸을 누르면 선택 해제 (OBS와 같음). 화면 안·손잡이는 각자 처리하고 여기까지 올라오지 않는다 */
function deselectOutside(e: React.PointerEvent) {
  if (e.button !== 0) return;
  const s = studioStore.get();
  if (s.selectedSourceId || s.selectedGroupId) studioStore.set({ selectedSourceId: null, selectedGroupId: null });
}

/** 프로그램(방송) 화면: T바를 끄는 중이면 미리보기 장면을 그만큼 겹쳐 보이고, 검정 화면으로 페이드면 검게 */
function ProgramView({ scene, preview }: { scene: Scene; preview: Scene }) {
  const res = useStore(studioStore, (s) => s.stream);
  const tbar = useStore(studioStore, (s) => s.tbar);
  const black = useStore(studioStore, (s) => s.programBlack);
  return (
    <Fit ratio={16 / 9}>
      <Canvas scene={scene} orientation="horizontal" editable={false} chip={`${res.resolution.replace('x', '×')} · ${res.fps}fps`} />
      {black && <div data-testid="program-black" className="absolute inset-0 bg-black pointer-events-none" />}
      {tbar !== null && (
        <div data-testid="program-tbar" className="absolute inset-0 pointer-events-none" style={{ opacity: tbar }}>
          <Canvas scene={preview} orientation="horizontal" editable={false} noEngine />
        </div>
      )}
    </Fit>
  );
}

function Labeled({ label, sub, live, onPointerDown, children }: { label: string; sub: string; live?: boolean; onPointerDown?: (e: React.PointerEvent) => void; children: React.ReactNode }) {
  const isLive = useStore(studioStore, (s) => s.live.state === 'live');
  return (
    <div className="flex-1 min-w-0 flex flex-col gap-1.5" onPointerDown={onPointerDown}>
      <div className="h-5 flex items-center gap-1 text-caption">
        <span className="font-bold text-text">{label}:</span>
        <span className="text-text-secondary truncate">{sub}</span>
        {live && isLive && <span className="ml-auto h-[18px] px-1.5 rounded-tag bg-danger-strong text-white text-[10px] font-extrabold leading-[18px]">LIVE</span>}
      </div>
      <div className="flex-1 min-h-0">{children}</div>
    </div>
  );
}

/** 가로 화면 (+ 가로/세로 모드면 세로 화면) */
function Canvases({ scene, editable, dual }: { scene: Scene; editable: boolean; dual: boolean }) {
  const res = useStore(studioStore, (s) => s.stream);
  if (!dual) return <Fit ratio={16 / 9}><Canvas scene={scene} orientation="horizontal" editable={editable} chip={`${res.resolution.replace('x', '×')} · ${res.fps}fps`} /></Fit>;
  return (
    <div className="h-full flex gap-3">
      <div className="flex-[16] min-w-0 flex flex-col gap-1">
        <span className="text-micro font-semibold text-text-tertiary">가로 · {res.resolution.replace('x', '×')}</span>
        <div className="flex-1 min-h-0"><Fit ratio={16 / 9}><Canvas scene={scene} orientation="horizontal" editable={editable} /></Fit></div>
      </div>
      <div className="flex-[6] min-w-0 flex flex-col gap-1">
        <span className="text-micro font-semibold text-text-tertiary">세로 · {res.verticalResolution.replace('x', '×')}</span>
        <div className="flex-1 min-h-0"><Fit ratio={9 / 16}><Canvas scene={scene} orientation="vertical" editable={editable} /></Fit></div>
      </div>
    </div>
  );
}

/** 주어진 비율로 칸 안에 가장 크게 (가운데 정렬) */
function Fit({ ratio, children }: { ratio: number; children: React.ReactNode }) {
  return (
    <div className="w-full h-full flex items-center justify-center" style={{ containerType: 'size' }}>
      <div style={{ aspectRatio: String(ratio), width: `min(100cqw, calc(100cqh * ${ratio}))` }} className="relative">
        {children}
      </div>
    </div>
  );
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** 옮길 때 붙는 거리 (화면 픽셀, OBS 기본값 10) */
const SNAP_PX = 10;
const rectOf = (src: StudioSource, o: Orientation): Rect => (o === 'vertical' ? verticalRect(src) : src);
const shows = (src: StudioSource, o: Orientation) => src.visible && (src.display ?? 'both') !== (o === 'vertical' ? 'horizontal' : 'vertical');

/** noEngine: OBS 실제 화면을 겹치지 않는다 (프로그램 칸 T바 겹침용, 같은 엔진 화면을 두 번 열지 않게) */
function Canvas({ scene, orientation, editable, chip, noEngine }: { scene: Scene; orientation: Orientation; editable: boolean; chip?: string; noEngine?: boolean }) {
  const selected = useStore(studioStore, (s) => (s.selectedDisplay === orientation || !s.dualOutput ? s.selectedSourceId : null));
  // 소스 목록에서 그룹을 고르면 그룹 전체 상자 (소스를 고르면 풀린다)
  const groupSel = useStore(studioStore, (s) => (!s.selectedSourceId && s.selectedGroupId && (s.selectedDisplay === orientation || !s.dualOutput) ? s.selectedGroupId : null));
  const highlight = useStore(studioStore, (s) => (s.highlight?.sceneId === scene.id ? s.highlight : null));
  const isLive = useStore(studioStore, (s) => s.live.state === 'live');
  const isProgram = useStore(studioStore, (s) => programScene(s).id === scene.id);
  const ref = useRef<HTMLDivElement>(null);
  const W = orientation === 'vertical' ? 1080 : 1920;
  const H = orientation === 'vertical' ? 1920 : 1080;

  // 실제 화면이 겹치는 칸이면 위젯 자리를 비운다 (서버 모드에서만. 체험용은 예시 위젯이 방송 화면과 같다)
  const engineOn = useStore(engineStore, (e) => e.status.state === 'ready' && e.preview === 'engine');
  const slot = useContext(WidgetSlotContext);
  const widgetSlot = slot !== 'sample' && engineOn && !noEngine ? 'blank' : slot;

  const [hoverId, setHoverId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const size = useSize(ref);

  /**
   * 끌기 공통: 마우스 움직임은 화면 한 프레임에 한 번만 반영한다 (매 움직임마다 장면 전체를 다시 보내면 무거움).
   * step(dx, dy, ev): 누른 곳에서 움직인 거리(캔버스 픽셀)
   */
  const dragLoop = (e: React.PointerEvent, step: (dx: number, dy: number, ev: PointerEvent) => void, onClick?: () => void) => {
    const el = ref.current!.getBoundingClientRect();
    const k = W / el.width;
    const sx = e.clientX;
    const sy = e.clientY;
    let last: PointerEvent | null = null;
    let raf = 0;
    // 3px 넘게 움직여야 끌기로 본다 (그 전에는 누르기)
    let moved = false;
    const run = () => {
      raf = 0;
      if (last && moved) step((last.clientX - sx) * k, (last.clientY - sy) * k, last);
    };
    const move = (ev: PointerEvent) => {
      last = ev;
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
      moved = true;
      if (!raf) raf = requestAnimationFrame(run);
    };
    const up = (ev?: PointerEvent) => {
      if (raf) cancelAnimationFrame(raf);
      const canceled = ev?.type === 'pointercancel';
      if (!canceled) run();
      if (!moved && !canceled) onClick?.();
      setDragging(false);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    setDragging(true);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    // 터치·펜은 끌기 중에 pointercancel이 올 수 있다: 이것도 끝으로 본다 (안 그러면 소스가 마우스를 계속 따라다님)
    window.addEventListener('pointercancel', up);
    return { k, el };
  };

  /** 소스 끌기: 옮기기 · 손잡이로 크기 조절(모서리는 비율 유지, Shift = 자유) · 회전 손잡이(Shift = 15도씩) */
  const startDrag = (e: React.PointerEvent, src: StudioSource, mode: 'move' | 'resize' | 'rotate', handle: Handle = [1, 1]) => {
    e.stopPropagation();
    if (!editable || e.button !== 0) return;
    const wasSelected = selected === src.id;
    studioStore.set({ selectedSourceId: src.id, selectedGroupId: null, selectedDisplay: orientation });
    if (highlight && !highlight.sourceIds.includes(src.id)) setHighlight(null);
    if (!ref.current) return;
    // 잠긴 소스는 움직이지 않는다. 고른 채로 다시 누르면 겹친 다음 소스로
    if (src.locked) {
      if (wasSelected && mode === 'move') selectBelow(e, src.id);
      return;
    }
    const r0 = rectOf(src, orientation);
    const start: Box = { x: r0.x * W, y: r0.y * H, w: r0.w * W, h: r0.h * H };
    const rot0 = src.xf?.rotation ?? 0;
    // 붙을 수 있는 다른 소스 (보이는 것, 감싸는 상자)
    const others = scene.sources
      .filter((x) => x.id !== src.id && shows(x, orientation))
      .map((x) => {
        const r = rectOf(x, orientation);
        return aabb({ x: r.x * W, y: r.y * H, w: r.w * W, h: r.h * H }, x.xf?.rotation ?? 0);
      });
    const apply = (b: Box) => {
      // 가운데가 캔버스에서 너무 멀리 나가지 않게
      const cx = clamp(b.x + b.w / 2, -0.25 * W, 1.25 * W);
      const cy = clamp(b.y + b.h / 2, -0.25 * H, 1.25 * H);
      const r: Rect = { x: (cx - b.w / 2) / W, y: (cy - b.h / 2) / H, w: b.w / W, h: b.h / H };
      if (orientation === 'vertical') updateSource(src.id, { v: r });
      else updateSource(src.id, r);
    };
    const { k, el } = dragLoop(e, (dx, dy, ev) => {
      if (mode === 'move') {
        const moved = { ...start, x: start.x + dx, y: start.y + dy };
        // Ctrl을 누르면 붙지 않게 (OBS·스트림랩스와 같음)
        apply(ev.ctrlKey ? moved : snapMove(moved, rot0, W, H, SNAP_PX * k, others));
      } else if (mode === 'resize') {
        apply(resizeBox(start, rot0, handle, dx, dy, !!handle[0] && !!handle[1] && !ev.shiftKey));
      } else {
        const p0 = { x: (e.clientX - el.left) * k, y: (e.clientY - el.top) * k };
        const deg = snapRotation(rotateBy(start, rot0, p0, { x: p0.x + dx, y: p0.y + dy }), ev.shiftKey, ev.ctrlKey);
        const cur = findSource(src.id);
        updateSource(src.id, { xf: cleanTransform({ ...(cur?.xf ?? {}), rotation: normRotation(deg) }) });
      }
    }, mode === 'move' && wasSelected ? () => selectBelow(e, src.id) : undefined);
  };

  /** 고른 소스를 누르기만 했을 때: 그 자리에 겹친 다음 소스를 고른다 (스트림랩스와 같음) */
  const selectBelow = (e: React.PointerEvent, current: string) => {
    const el = ref.current?.getBoundingClientRect();
    if (!el) return;
    const px = ((e.clientX - el.left) / el.width) * W;
    const py = ((e.clientY - el.top) / el.height) * H;
    const ids = scene.sources
      .filter((x) => shows(x, orientation))
      .filter((x) => {
        const r = rectOf(x, orientation);
        return hitBox({ x: r.x * W, y: r.y * H, w: r.w * W, h: r.h * H }, x.xf?.rotation ?? 0, px, py);
      })
      .map((x) => x.id);
    const next = nextAtPoint(ids, current);
    if (next) studioStore.set({ selectedSourceId: next, selectedGroupId: null, selectedDisplay: orientation });
  };

  /** 그룹 옮기기·크기 조절: 그룹 상자 기준으로 잠기지 않은 소스를 같이 움직인다 */
  const startGroupDrag = (e: React.PointerEvent, box0: Rect, mode: 'move' | 'resize') => {
    e.stopPropagation();
    if (!editable || !ref.current || !groupSel || e.button !== 0) return;
    const members = scene.sources.filter((x) => x.group === groupSel && !x.locked).map((x) => ({ id: x.id, r: rectOf(x, orientation) }));
    dragLoop(e, (px, py) => {
      const dx = px / W;
      const dy = py / H;
      const kx = mode === 'resize' ? Math.max(0.05, (box0.w + dx) / box0.w) : 1;
      const ky = mode === 'resize' ? Math.max(0.05, (box0.h + dy) / box0.h) : 1;
      const patches: Record<string, Partial<StudioSource>> = {};
      for (const m of members) {
        const r: Rect =
          mode === 'move'
            ? { ...m.r, x: clamp(m.r.x + dx, -0.5 - box0.w, 1.5), y: clamp(m.r.y + dy, -0.5 - box0.h, 1.5) }
            : { x: box0.x + (m.r.x - box0.x) * kx, y: box0.y + (m.r.y - box0.y) * ky, w: m.r.w * kx, h: m.r.h * ky };
        patches[m.id] = orientation === 'vertical' ? { v: r } : r;
      }
      updateSources(patches);
    });
  };
  const group = groupSel ? scene.groups?.find((g) => g.id === groupSel) : undefined;
  const gbox = group ? groupBounds(scene.sources.filter((x) => shows(x, orientation)), group.id, (x) => rectOf(x, orientation)) : null;

  const sel = scene.sources.find((x) => x.id === selected && shows(x, orientation));
  const selRect = sel && rectOf(sel, orientation);
  const selRot = sel ? normRotation(sel.xf?.rotation ?? 0) : 0;
  const hover = !dragging && hoverId && hoverId !== sel?.id ? scene.sources.find((x) => x.id === hoverId && shows(x, orientation)) : undefined;

  // 선택 표시 (OBS 방식): 마우스 올림 파랑, 선택 빨강 + 손잡이 + 거리 선. 편집 화면에 그리고, 엔진 화면이 겹치면 그 위 투명한 창에도 같은 그림
  const drawing: SelectionDrawing | null = editable
    ? {
        canvasW: W,
        canvasH: H,
        hover: hover ? { ...rectOf(hover, orientation), rot: normRotation(hover.xf?.rotation ?? 0) || undefined } : null,
        sel: sel && selRect ? { ...selRect, rot: selRot || undefined, locked: !!sel.locked } : null,
        group: group && gbox ? gbox : null,
        hints: highlight ? scene.sources.filter((x) => highlight.sourceIds.includes(x.id) && shows(x, orientation) && x.id !== sel?.id).map((x) => rectOf(x, orientation)) : [],
      }
    : null;
  useEngineSelection(orientation, editable, scene.sources.length === 0, ref, drawing);
  const svg = drawing && size ? selectionSvg(drawing, size.w, size.h) : '';
  return (
    <div
      ref={ref}
      data-testid={`display-${orientation}${editable ? '' : '-program'}`}
      onPointerDown={() => editable && studioStore.set({ selectedSourceId: null, selectedGroupId: null })}
      onDoubleClick={() => sel && editable && studioStore.set(isWidget(sel.kind) ? { widgetEditor: sel.kind } : { sourceEditor: sel.id })}
      className="absolute inset-0 bg-black select-none touch-none"
      style={{ containerType: 'size' }}
    >
      {/* 소스 그림은 화면 안만 보인다. 선택 상자·손잡이·빗금은 화면 밖 회색 칸까지 나온다 (OBS와 같음: 밖으로 나간 소스도 잡을 수 있다) */}
      <div className="absolute inset-0 overflow-hidden">
      <WidgetSlotContext.Provider value={widgetSlot}>
      {[...scene.sources].reverse().map((src) => {
        if (!shows(src, orientation)) return null;
        const r = rectOf(src, orientation);
        return (
          <div
            key={src.id}
            data-source-id={src.id}
            onPointerDown={(e) => startDrag(e, src, 'move')}
            onPointerEnter={() => editable && setHoverId(src.id)}
            onPointerLeave={() => setHoverId((h) => (h === src.id ? null : h))}
            onContextMenu={(e) => editable && openSourceMenu(e, src, orientation)}
            className={`absolute ${editable && !src.locked ? 'cursor-move' : ''}`}
            style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
          >
            <XfSourceView src={src} />
          </div>
        );
      })}
      </WidgetSlotContext.Provider>
      </div>

      {/* 선택 표시 그림 (마우스는 통과) */}
      {svg && <svg aria-hidden className="absolute inset-0 pointer-events-none overflow-visible" width={size!.w} height={size!.h} dangerouslySetInnerHTML={{ __html: svg }} />}

      {/* 선택한 소스 잡는 곳: 상자 안(옮기기) · 손잡이 8개(크기) · 위 동그라미(회전). 겹친 소스 아래에 있어도 선택한 소스를 잡는다 (OBS와 같음) */}
      {sel && selRect && editable && !sel.locked && (
        <div
          data-testid="selection-box"
          className="absolute"
          style={{ left: `${selRect.x * 100}%`, top: `${selRect.y * 100}%`, width: `${selRect.w * 100}%`, height: `${selRect.h * 100}%`, transform: selRot ? `rotate(${selRot}deg)` : undefined }}
        >
          <div className="absolute inset-0 cursor-move" onPointerDown={(e) => startDrag(e, sel, 'move')} onContextMenu={(e) => openSourceMenu(e, sel, orientation)} />
          {HANDLES.map((h) => (
            <span
              key={h.join()}
              aria-label="크기 조절"
              onPointerDown={(e) => startDrag(e, sel, 'resize', h)}
              className="absolute w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${(h[0] + 1) * 50}%`, top: `${(h[1] + 1) * 50}%`, cursor: handleCursor(h, selRot) }}
            />
          ))}
          <span aria-label="회전" onPointerDown={(e) => startDrag(e, sel, 'rotate')} className="absolute left-1/2 w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 cursor-grab" style={{ top: -ROT_KNOB }} />
        </div>
      )}

      {/* 그룹 선택: 그룹 전체를 감싸는 점선 상자. 끌면 그룹째 옮기고 오른쪽 아래로 크기 조절 */}
      {group && gbox && editable && (
        <div
          data-testid="group-box"
          onPointerDown={(e) => startGroupDrag(e, gbox, 'move')}
          className="absolute cursor-move"
          style={{ left: `${gbox.x * 100}%`, top: `${gbox.y * 100}%`, width: `${gbox.w * 100}%`, height: `${gbox.h * 100}%` }}
        >
          <span aria-label="그룹 크기 조절" onPointerDown={(e) => startGroupDrag(e, gbox, 'resize')} className="absolute -right-[7px] -bottom-[7px] w-3.5 h-3.5 cursor-nwse-resize" />
        </div>
      )}

      {/* 방송 중: 방송에 나가는 화면 테두리 빨강 */}
      <span aria-hidden className={`absolute inset-0 pointer-events-none ${isLive && isProgram ? 'ring-2 ring-inset ring-danger-strong' : ''}`} />
      {editable && <DataChip hasWidget={scene.sources.some((x) => isWidget(x.kind) && shows(x, orientation))} />}
      {chip && <span className="absolute top-2 right-2 h-6 px-2 rounded-tag bg-black/70 text-white/85 text-[11px] font-num leading-6 pointer-events-none">{chip}</span>}
      {highlight && editable && (
        <span className="absolute bottom-3 left-1/2 -translate-x-1/2 h-7 px-3 rounded-pill bg-black/80 border border-brand-bi text-white text-caption font-semibold flex items-center gap-1.5 whitespace-nowrap pointer-events-none">
          <Sparkles size={13} className="text-brand-bi" /> 에이전트가 추가한 소스 {highlight.sourceIds.length}개
        </span>
      )}
      {scene.sources.length === 0 && editable && <EmptyScene />}
      {noEngine ? null : orientation === 'horizontal' ? <EngineLayer editable={editable} empty={scene.sources.length === 0} /> : <VerticalEngineLayer empty={scene.sources.length === 0} />}
    </div>
  );
}

/** 가로 화면에 OBS 실제 화면을 겹칠지: 엔진 준비 + 미리보기 '실제 화면' + 빈 장면 아님 */
function EngineLayer({ editable, empty }: { editable: boolean; empty: boolean }) {
  const on = useStore(engineStore, (e) => e.status.state === 'ready' && e.preview === 'engine');
  const studio = useStore(studioStore, (s) => s.studioMode);
  if (!on || empty) return null;
  // 스튜디오 모드: 왼쪽(편집) = 편집 장면, 오른쪽 = 방송 화면. 아니면 하나뿐인 화면이 방송 화면
  return <EngineSurface name={studio && editable ? 'edit' : 'main'} />;
}

/** 세로 화면(가로/세로 모드)에 엔진의 세로 화면을 겹친다. 세로 화면은 방송 장면을 그리므로 스튜디오 모드에서는 겹치지 않는다 */
function VerticalEngineLayer({ empty }: { empty: boolean }) {
  const on = useStore(engineStore, (e) => e.status.state === 'ready' && e.preview === 'engine');
  const studio = useStore(studioStore, (s) => s.studioMode);
  if (!on || empty || studio) return null;
  return <EngineSurface name="vertical" />;
}

/** 이 칸의 위치를 엔진에 알려 OBS 화면을 겹친다. 창·메뉴·알림이 위에 뜨면 잠깐 숨긴다 (OBS 화면은 웹 화면보다 위에 그려지므로) */
function EngineSurface({ name }: { name: 'main' | 'edit' | 'vertical' }) {
  const ref = useRef<HTMLDivElement>(null);
  const blocked = useStore(studioStore, (s) => !!(s.settingsTab || s.widgetEditor || s.addSource || s.sourceEditor || s.goLiveOpen || s.statsOpen || s.optimizeOpen || s.contextMenu || s.confirmDeleteId || s.onboarding));
  useEffect(() => {
    const e = desktop?.engine;
    if (!e) return;
    let last = '';
    const tick = () => {
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const hidden = blocked || r.width < 4 || overlapsFloating(r);
      const rect = hidden ? null : { x: r.left * dpr, y: r.top * dpr, width: r.width * dpr, height: r.height * dpr };
      const dark = document.documentElement.classList.contains('dark');
      const key = JSON.stringify([rect, dark]);
      if (key === last) return;
      last = key;
      e.display(name, rect, dark);
    };
    tick();
    const t = setInterval(tick, 150);
    return () => {
      clearInterval(t);
      e.display(name, null, false);
    };
  }, [name, blocked]);
  return <div ref={ref} data-testid={`engine-surface-${name}`} className="absolute inset-0 pointer-events-none" />;
}

/** 칸 크기 (CSS 픽셀) */
function useSize(ref: React.RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize((o) => (o && o.w === el.clientWidth && o.h === el.clientHeight ? o : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/**
 * 엔진 실제 화면 위에 선택 표시 그리기 (electron/selectionOverlay.ts).
 * 엔진 화면이 겹쳐 있을 때만 보내고, 창·메뉴가 위에 뜨면 지운다. 칸 위치가 바뀌면(창 크기 등) 다시 보낸다.
 */
function useEngineSelection(orientation: Orientation, editable: boolean, empty: boolean, ref: React.RefObject<HTMLDivElement | null>, drawing: SelectionDrawing | null) {
  const on = useStore(engineStore, (e) => e.status.state === 'ready' && e.preview === 'engine');
  const studio = useStore(studioStore, (s) => s.studioMode);
  const blocked = useStore(studioStore, (s) => !!(s.settingsTab || s.widgetEditor || s.addSource || s.sourceEditor || s.goLiveOpen || s.statsOpen || s.optimizeOpen || s.contextMenu || s.confirmDeleteId || s.onboarding));
  const name = orientation === 'vertical' ? (studio ? null : 'vertical') : studio ? 'edit' : 'main';
  const active = !!desktop?.engine?.selection && on && editable && !empty && !!name;
  // 그림은 끌 때마다 바뀌므로 ref로 읽는다 (효과를 다시 돌리면 창이 깜빡인다)
  const drawRef = useRef(drawing);
  drawRef.current = drawing;
  const sendRef = useRef<() => void>(() => undefined);
  const key = JSON.stringify(drawing);
  useEffect(() => {
    const e = desktop?.engine;
    if (!active || !e || !name) return;
    let last = '';
    const send = () => {
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const d = drawRef.current;
      const hidden = blocked || r.width < 4 || overlapsFloating(r);
      const payload = hidden || !hasDrawing(d) ? null : { region: { x: r.left, y: r.top, width: r.width, height: r.height }, draw: d! };
      const k = JSON.stringify(payload);
      if (k === last) return;
      last = k;
      e.selection(name, payload);
    };
    sendRef.current = send;
    send();
    const t = setInterval(send, 150);
    return () => {
      clearInterval(t);
      sendRef.current = () => undefined;
      e.selection(name, null);
    };
  }, [active, name, blocked, ref]);
  // 그림이 바뀌면 바로 보낸다
  useEffect(() => sendRef.current(), [key]);
}

/**
 * 이 칸 위에 떠 있는 메뉴·팝오버·알림·창이 있는지.
 * 엔진 화면은 웹 화면보다 위에 그려지는 창이라, 겹치면 숨겨야 그 아래 창이 보이고 눌린다.
 * 확인 창(alertdialog)·업데이트 알림처럼 화면 전체를 덮는 창(data-modal)도 포함한다.
 * (0.5.0까지 alertdialog가 빠져 있어서, 업데이트 알림이 엔진 화면 뒤에 숨고 반투명 막만 보여 아무것도 못 누르는 일이 있었다)
 */
export const FLOATING_SELECTOR = '[role="status"], [role="menu"], [role="dialog"], [role="alertdialog"], [role="alert"], [data-floating], [data-modal]';
function overlapsFloating(r: DOMRect) {
  for (const el of document.querySelectorAll(FLOATING_SELECTOR)) {
    const b = el.getBoundingClientRect();
    if (b.width && b.height && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top) return true;
  }
  return false;
}

/** 왼쪽 위 안내: 로그인 전이면 위젯에 내 후원이 안 보인다는 것, 예시 데이터면 예시라는 것 */
function DataChip({ hasWidget }: { hasWidget: boolean }) {
  const ready = useData((d) => d.session.phase === 'ready');
  if (!hasWidget || (ready && dataSource === 'server')) return null;
  return (
    <button
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => openSettings('toonation')}
      className="absolute top-2 left-2 h-6 px-2 rounded-tag bg-black/70 border border-white/15 text-white/85 text-[11px] font-semibold flex items-center gap-1 hover:bg-black/85"
    >
      <Info size={12} /> {ready ? '위젯은 예시 데이터예요' : '로그인하면 위젯에 내 후원이 보여요'}
    </button>
  );
}

function EmptyScene() {
  return (
    <div className="absolute inset-4 rounded-[8px] border border-dashed border-white/25 flex flex-col items-center justify-center text-center" onPointerDown={(e) => e.stopPropagation()}>
      <span className="w-[52px] h-[52px] rounded-card bg-white/10 flex items-center justify-center text-white/80">
        <SquareArrowOutUpRight size={22} />
      </span>
      <div className="mt-4 text-[18px] font-bold text-white">아직 소스가 없어요</div>
      <div className="mt-1 text-body text-white/70">소스를 추가하거나 AI 에이전트에게 장면 구성을 맡겨 보세요</div>
      <div className="mt-4 flex gap-2">
        <SBtn variant="primary" size="lg" onClick={() => studioStore.set({ addSource: { tab: 'media', pick: null } })}>
          <Plus size={15} /> 소스 추가
        </SBtn>
        <SBtn variant="secondary" size="lg" onClick={focusAgent}>
          <Sparkles size={15} /> 에이전트에게 맡기기
        </SBtn>
      </div>
    </div>
  );
}
