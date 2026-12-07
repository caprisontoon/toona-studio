// 편집기 미리보기 영역 (스트림랩스 Display).
// - 기본: 가로(16:9) 화면 하나
// - 가로/세로 모드: 가로 화면 + 세로(9:16) 화면 나란히. 소스마다 보일 화면을 고른다
// - 스튜디오 모드: 편집 화면(왼쪽) · [전환] · 방송 화면(오른쪽)
// 소스를 누르면 선택(테두리 + 손잡이 + 이름표), 끌면 이동, 오른쪽 아래 손잡이로 크기 조절. 방송 화면은 고칠 수 없다.
// 방송 엔진이 켜져 있으면 가로 화면 위에 OBS가 그린 실제 화면(캡처·카메라 포함)을 겹친다 (EngineSurface).
// OBS 화면은 클릭이 통과하므로 끌기·오른쪽 클릭은 아래 편집 화면이 그대로 받는다.
import { ArrowRight, Info, Plus, Sparkles, SquareArrowOutUpRight } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { desktop } from '../../platform';
import { engineStore } from '../engine';
import { useStore } from '../../state/store';
import { focusAgent } from '../agent';
import { useData } from '../../lib/hooks';
import { dataSource } from '../../lib/dataSource';
import { openSourceMenu } from './SourceMenu';
import { SBtn } from '../parts';
import { XfSourceView } from '../XfSourceView';
import { normRotation, selectionStyle } from '../transform';
import { transitionLabel } from '../transitions';
import { activeScene, groupBounds, isWidget, openSettings, programScene, setHighlight, studioStore, transition, updateSource, updateSources, verticalRect, type Rect, type Scene, type StudioSource } from '../store';

type Orientation = 'horizontal' | 'vertical';

export function DisplayArea() {
  const dual = useStore(studioStore, (s) => s.dualOutput);
  const studio = useStore(studioStore, (s) => s.studioMode);
  const scene = useStore(studioStore, (s) => activeScene(s));
  const program = useStore(studioStore, (s) => programScene(s));
  const same = scene.id === program.id;
  const transitionNow = useStore(studioStore, (s) => s.transition);

  if (studio) {
    return (
      <div className="h-full flex items-stretch gap-3 p-3">
        <Labeled label="편집 화면" sub={scene.name}>
          <Canvases scene={scene} editable dual={dual} />
        </Labeled>
        <div className="shrink-0 flex flex-col items-center justify-center gap-2">
          <SBtn variant="primary" onClick={transition} disabled={same} aria-label="방송 화면으로 전환">
            전환 <ArrowRight size={15} />
          </SBtn>
          <span className="text-micro text-text-tertiary">{same ? '같은 장면' : '편집 → 방송'}</span>
          <button onClick={() => studioStore.set({ transitionOpen: true })} title="장면 전환 효과 바꾸기" className="text-micro text-link hover:underline">
            {transitionLabel(transitionNow)}
          </button>
        </div>
        <Labeled label="방송 화면" sub={program.name} live>
          <Canvases scene={program} editable={false} dual={dual} />
        </Labeled>
      </div>
    );
  }
  return (
    <div className="h-full p-3">
      <Canvases scene={scene} editable dual={dual} />
    </div>
  );
}

function Labeled({ label, sub, live, children }: { label: string; sub: string; live?: boolean; children: React.ReactNode }) {
  const isLive = useStore(studioStore, (s) => s.live.state === 'live');
  return (
    <div className="flex-1 min-w-0 flex flex-col gap-1.5">
      <div className="h-5 flex items-center gap-2 text-caption">
        <span className="font-bold text-text">{label}</span>
        <span className="text-text-tertiary truncate">{sub}</span>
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
const rectOf = (src: StudioSource, o: Orientation): Rect => (o === 'vertical' ? verticalRect(src) : src);
const shows = (src: StudioSource, o: Orientation) => src.visible && (src.display ?? 'both') !== (o === 'vertical' ? 'horizontal' : 'vertical');

function Canvas({ scene, orientation, editable, chip }: { scene: Scene; orientation: Orientation; editable: boolean; chip?: string }) {
  const selected = useStore(studioStore, (s) => (s.selectedDisplay === orientation || !s.dualOutput ? s.selectedSourceId : null));
  // 소스 목록에서 그룹을 고르면 그룹 전체 상자 (소스를 고르면 풀린다)
  const groupSel = useStore(studioStore, (s) => (!s.selectedSourceId && s.selectedGroupId && (s.selectedDisplay === orientation || !s.dualOutput) ? s.selectedGroupId : null));
  const highlight = useStore(studioStore, (s) => (s.highlight?.sceneId === scene.id ? s.highlight : null));
  const isLive = useStore(studioStore, (s) => s.live.state === 'live');
  const isProgram = useStore(studioStore, (s) => programScene(s).id === scene.id);
  const ref = useRef<HTMLDivElement>(null);
  const W = orientation === 'vertical' ? 1080 : 1920;
  const H = orientation === 'vertical' ? 1920 : 1080;

  const startDrag = (e: React.PointerEvent, src: StudioSource, mode: 'move' | 'resize') => {
    e.stopPropagation();
    if (!editable) return;
    studioStore.set({ selectedSourceId: src.id, selectedDisplay: orientation });
    if (highlight && !highlight.sourceIds.includes(src.id)) setHighlight(null);
    if (src.locked || !ref.current) return;
    const box = ref.current.getBoundingClientRect();
    const sx = e.clientX;
    const sy = e.clientY;
    const start = rectOf(src, orientation);
    const apply = (r: Rect) => (orientation === 'vertical' ? updateSource(src.id, { v: r }) : updateSource(src.id, r));
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / box.width;
      const dy = (ev.clientY - sy) / box.height;
      if (mode === 'move') apply({ ...start, x: clamp(start.x + dx, -0.5, 1), y: clamp(start.y + dy, -0.5, 1) });
      else apply({ ...start, w: clamp(start.w + dx, 0.03, 1.5), h: clamp(start.h + dy, 0.03, 1.5) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** 그룹 옮기기·크기 조절: 그룹 상자 기준으로 잠기지 않은 소스를 같이 움직인다 */
  const startGroupDrag = (e: React.PointerEvent, box0: Rect, mode: 'move' | 'resize') => {
    e.stopPropagation();
    if (!editable || !ref.current || !groupSel) return;
    const box = ref.current.getBoundingClientRect();
    const sx = e.clientX;
    const sy = e.clientY;
    const members = scene.sources.filter((x) => x.group === groupSel && !x.locked).map((x) => ({ id: x.id, r: rectOf(x, orientation) }));
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / box.width;
      const dy = (ev.clientY - sy) / box.height;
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
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const group = groupSel ? scene.groups?.find((g) => g.id === groupSel) : undefined;
  const gbox = group ? groupBounds(scene.sources.filter((x) => shows(x, orientation)), group.id, (x) => rectOf(x, orientation)) : null;

  const sel = scene.sources.find((x) => x.id === selected && shows(x, orientation));
  const selRect = sel && rectOf(sel, orientation);

  // 엔진 실제 화면이 위에 겹치면 아래 선택 표시가 가려지므로, 같은 상자를 엔진 화면 위 투명한 창에도 그린다
  const overlayBoxes: OverlayBox[] = [];
  if (editable) {
    for (const src of scene.sources)
      if (highlight?.sourceIds.includes(src.id) && shows(src, orientation) && src.id !== sel?.id) overlayBoxes.push({ kind: 'hint', ...rectOf(src, orientation) });
    if (group && gbox) overlayBoxes.push({ kind: 'group', ...gbox, label: `그룹 · ${group.name}` });
    if (sel && selRect)
      overlayBoxes.push({ kind: 'sel', ...selRect, rot: normRotation(sel.xf?.rotation ?? 0) || undefined, label: `${sel.name} · ${Math.round(selRect.w * W)}×${Math.round(selRect.h * H)}`, handles: !sel.locked });
  }
  useEngineSelection(orientation, editable, scene.sources.length === 0, ref, overlayBoxes);
  return (
    <div
      ref={ref}
      data-testid={`display-${orientation}${editable ? '' : '-program'}`}
      onPointerDown={() => editable && studioStore.set({ selectedSourceId: null, selectedGroupId: null })}
      onDoubleClick={() => sel && editable && studioStore.set(isWidget(sel.kind) ? { widgetEditor: sel.kind } : { sourceEditor: sel.id })}
      className="absolute inset-0 bg-black overflow-hidden select-none"
      style={{ containerType: 'size' }}
    >
      {[...scene.sources].reverse().map((src) => {
        if (!shows(src, orientation)) return null;
        const r = rectOf(src, orientation);
        return (
          <div
            key={src.id}
            onPointerDown={(e) => e.button === 0 && startDrag(e, src, 'move')}
            onContextMenu={(e) => editable && openSourceMenu(e, src, orientation)}
            className={`absolute ${editable && !src.locked ? 'cursor-move' : ''} ${highlight?.sourceIds.includes(src.id) ? 'outline-2 outline-dashed outline-offset-[3px] outline-brand-bi' : ''}`}
            style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
          >
            <XfSourceView src={src} />
          </div>
        );
      })}

      {/* 선택 표시: 맨 위에 따로 그려 다른 소스에 가리지 않게 */}
      {sel && selRect && editable && (
        <div className="absolute pointer-events-none border-2 border-brand-bi" style={{ left: `${selRect.x * 100}%`, top: `${selRect.y * 100}%`, width: `${selRect.w * 100}%`, height: `${selRect.h * 100}%`, ...selectionStyle(sel.xf) }}>
          <span className="absolute -top-[22px] -left-0.5 h-5 px-2 rounded-t-[4px] bg-brand-bi text-black text-[11px] font-bold leading-5 whitespace-nowrap">
            {sel.name} · {Math.round(selRect.w * W)}×{Math.round(selRect.h * H)}
          </span>
          {!sel.locked && (
            <>
              {['-left-[5px] -top-[5px]', '-right-[5px] -top-[5px]', '-left-[5px] -bottom-[5px]'].map((c) => (
                <span key={c} className={`absolute ${c} w-2 h-2 bg-white border border-brand-bi`} />
              ))}
              <span aria-label="크기 조절" onPointerDown={(e) => startDrag(e, sel, 'resize')} className="pointer-events-auto absolute -right-[6px] -bottom-[6px] w-2.5 h-2.5 bg-white border border-brand-bi cursor-nwse-resize" />
            </>
          )}
        </div>
      )}

      {/* 그룹 선택: 그룹 전체를 감싸는 점선 상자. 끌면 그룹째 옮기고 오른쪽 아래로 크기 조절 */}
      {group && gbox && editable && (
        <div
          data-testid="group-box"
          onPointerDown={(e) => e.button === 0 && startGroupDrag(e, gbox, 'move')}
          className="absolute border-2 border-dashed border-brand-bi cursor-move"
          style={{ left: `${gbox.x * 100}%`, top: `${gbox.y * 100}%`, width: `${gbox.w * 100}%`, height: `${gbox.h * 100}%` }}
        >
          <span className="absolute -top-[22px] -left-0.5 h-5 px-2 rounded-t-[4px] bg-brand-bi text-black text-[11px] font-bold leading-5 whitespace-nowrap">
            그룹 · {group.name}
          </span>
          <span aria-label="그룹 크기 조절" onPointerDown={(e) => startGroupDrag(e, gbox, 'resize')} className="absolute -right-[6px] -bottom-[6px] w-2.5 h-2.5 bg-white border border-brand-bi cursor-nwse-resize" />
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
      {orientation === 'horizontal' ? <EngineLayer editable={editable} empty={scene.sources.length === 0} /> : <VerticalEngineLayer empty={scene.sources.length === 0} />}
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

type OverlayBox = { kind: 'sel' | 'group' | 'hint'; x: number; y: number; w: number; h: number; rot?: number; label?: string; handles?: boolean };

/**
 * 엔진 실제 화면 위에 선택 테두리 그리기 (electron/selectionOverlay.ts).
 * 엔진 화면이 겹쳐 있을 때만 보내고, 창·메뉴가 위에 뜨면 지운다. 칸 위치가 바뀌면(창 크기 등) 다시 보낸다.
 */
function useEngineSelection(orientation: Orientation, editable: boolean, empty: boolean, ref: React.RefObject<HTMLDivElement | null>, boxes: OverlayBox[]) {
  const on = useStore(engineStore, (e) => e.status.state === 'ready' && e.preview === 'engine');
  const studio = useStore(studioStore, (s) => s.studioMode);
  const blocked = useStore(studioStore, (s) => !!(s.settingsTab || s.widgetEditor || s.addSource || s.sourceEditor || s.goLiveOpen || s.statsOpen || s.optimizeOpen || s.contextMenu || s.confirmDeleteId || s.onboarding));
  const name = orientation === 'vertical' ? (studio ? null : 'vertical') : studio ? 'edit' : 'main';
  const active = !!desktop?.engine?.selection && on && editable && !empty && !!name;
  // 상자는 끌 때마다 바뀌므로 ref로 읽는다 (효과를 다시 돌리면 창이 깜빡인다)
  const boxesRef = useRef(boxes);
  boxesRef.current = boxes;
  const sendRef = useRef<() => void>(() => undefined);
  const key = JSON.stringify(boxes);
  useEffect(() => {
    const e = desktop?.engine;
    if (!active || !e || !name) return;
    let last = '';
    const send = () => {
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const list = boxesRef.current;
      const hidden = blocked || r.width < 4 || overlapsFloating(r);
      const payload = hidden || list.length === 0 ? null : { region: { x: r.left, y: r.top, width: r.width, height: r.height }, boxes: list };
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
  // 상자가 바뀌면 바로 보낸다
  useEffect(() => sendRef.current(), [key]);
}

/** 이 칸 위에 떠 있는 메뉴·팝오버·알림이 있는지 */
function overlapsFloating(r: DOMRect) {
  for (const el of document.querySelectorAll('[role="status"], [role="menu"], [role="dialog"], [role="alert"], [data-floating]')) {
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
