// 편집기 기능 창: 장면 · 소스 · 믹서 (스트림랩스 SceneSelector / SourceSelector / Mixer 배치). 그 밖의 기능 창은 dock/panels.tsx.
// 칸마다 머리줄(굵은 제목 + 오른쪽 아이콘 버튼)과 목록 상자로 되어 있다.
import { Blend, Check, ChevronDown, ChevronRight, Copy, Folder, FolderOpen, FileUp, FolderCog, Eye, EyeOff, GripVertical, Lock, LockOpen, Monitor, MonitorUp, MoreHorizontal, Pencil, Plus, Settings, Settings2, SlidersHorizontal, Smartphone, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { Fragment, createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../../state/store';
import { engineStore } from '../engine';
import { Popover } from '../../components/ui';
import { SBtn, SrcIcon, Tag } from '../parts';
import { SceneThumb } from './SceneThumb';
import { ProjectorItems, useMonitors } from '../Projector';
import { transitionLabel } from '../transitions';
import { askDeleteSource, openSourceMenu } from './SourceMenu';
import {
  activeScene,
  CHANNEL_META,
  addChannel,
  addScene,
  canAddChannel,
  deleteScene,
  duplicateScene,
  isWidget,
  openChannel,
  openFilters,
  programScene,
  renameScene,
  transition,
  reorderScene,
  reorderSource,
  moveGroupTo,
  removeGroup,
  updateGroup,
  updateGroupSources,
  type SourceGroup,
  selectScene,
  sourceDesc,
  studioStore,
  switchCollection,
  updateChannel,
  updateSource,
  type AudioChannel,
  type ExtraChannelKind,
  type DisplayTarget,
  type StudioSource,
} from '../store';

/**
 * 기능 창 틀이 넘겨 주는 것 (dock/TileCanvas.tsx): 머리줄을 끌면 창 옮기기, [닫기] 버튼.
 * 기능 창 밖(예: 시험)에서 쓰면 없음 → 그냥 칸 머리줄.
 */
export const TileContext = createContext<{ onHeaderPointerDown?: (e: React.PointerEvent) => void; onClose?: () => void; title?: string } | null>(null);

/** 머리줄 안의 버튼·입력을 누를 때는 창 옮기기를 시작하지 않는다 */
const fromControl = (e: React.PointerEvent) => !!(e.target as HTMLElement).closest('button, a, input, select, textarea, label, [role="menu"]');

/** 칸 머리줄 + 목록 상자 */
export function Panel({ title, actions, children, collapsible, testId }: { title: ReactNode; actions?: ReactNode; children: ReactNode; collapsible?: boolean; testId?: string }) {
  const [open, setOpen] = useState(true);
  const tile = useContext(TileContext);
  const drag = tile?.onHeaderPointerDown;
  return (
    <section data-testid={testId} className="h-full min-h-0 min-w-0 flex flex-col">
      <header
        data-tile-header={drag ? '' : undefined}
        onPointerDown={drag ? (e) => !fromControl(e) && drag(e) : undefined}
        className={`h-9 shrink-0 flex items-center gap-1.5 px-1 select-none ${drag ? 'cursor-grab active:cursor-grabbing' : ''}`}
      >
        {collapsible && (
          <button aria-label={open ? '접기' : '펼치기'} onClick={() => setOpen((v) => !v)} className="text-text-tertiary hover:text-text">
            <ChevronDown size={14} className={open ? '' : '-rotate-90'} />
          </button>
        )}
        <h2 className="text-[0.9375rem] font-bold text-text whitespace-nowrap">{title}</h2>
        <div className="flex-1 flex items-center justify-end gap-0.5">
          {actions}
          {tile?.onClose && (
            <HeadBtn label={`${tile.title ?? ''} 기능 창 닫기`} onClick={tile.onClose}>
              <X size={15} />
            </HeadBtn>
          )}
        </div>
      </header>
      {open && <div className="flex-1 min-h-0 rounded-control bg-surface border border-line overflow-hidden flex flex-col">{children}</div>}
    </section>
  );
}

export function HeadBtn({ label, onClick, children, disabled, active }: { label: string; onClick?: () => void; children: ReactNode; disabled?: boolean; active?: boolean }) {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={`w-7 h-7 rounded-control flex items-center justify-center transition-colors disabled:opacity-40 ${active ? 'text-link bg-brand-tint' : 'text-text-secondary hover:text-text hover:bg-surface-raised'}`}
    >
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ 장면

/** 장면 칸 제목: "장면 · 컬렉션 이름 ▾" → 컬렉션 바꾸기 · 관리 · OBS 장면 가져오기 */
function CollectionPicker() {
  const collections = useStore(studioStore, (s) => s.collections);
  const currentId = useStore(studioStore, (s) => s.collectionId);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const current = collections.find((c) => c.id === currentId);
  const pick = (fn: () => void) => {
    setOpen(false);
    fn();
  };
  return (
    <>
      <button ref={anchor} aria-label={`장면 컬렉션: ${current?.name ?? ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex items-center gap-1 min-w-0 rounded-control hover:bg-surface-raised px-1 -mx-1">
        <span>장면</span>
        <span className="max-w-[140px] truncate text-caption font-semibold text-text-tertiary">· {current?.name}</span>
        <ChevronDown size={13} className="shrink-0 text-text-tertiary" />
      </button>
      <Popover anchor={anchor.current} open={open} onClose={() => setOpen(false)} className="w-64 py-1">
        <div role="menu" aria-label="장면 컬렉션">
          <div className="px-3 pt-1 pb-1.5 text-micro font-bold text-text-tertiary">장면 컬렉션</div>
          {collections.map((c) => (
            <button key={c.id} role="menuitemradio" aria-checked={c.id === currentId} onClick={() => pick(() => switchCollection(c.id))} className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-body text-text hover:bg-surface-raised">
              <span className="w-4 shrink-0 text-link">{c.id === currentId && <Check size={14} />}</span>
              <span className="truncate">{c.name}</span>
            </button>
          ))}
          <div className="my-1 border-t border-line" />
          <button role="menuitem" onClick={() => pick(() => studioStore.set({ collectionsOpen: 'manage' }))} className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-body text-text hover:bg-surface-raised">
            <FolderCog size={14} className="text-text-secondary" /> 컬렉션 관리…
          </button>
          <button role="menuitem" onClick={() => pick(() => studioStore.set({ collectionsOpen: 'import' }))} className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-body text-text hover:bg-surface-raised">
            <FileUp size={14} className="text-text-secondary" /> OBS 장면 가져오기…
          </button>
        </div>
      </Popover>
    </>
  );
}

export function ScenesPanel() {
  const scenes = useStore(studioStore, (s) => s.scenes);
  const activeId = useStore(studioStore, (s) => s.activeSceneId);
  const programId = useStore(studioStore, (s) => programScene(s).id);
  const studioMode = useStore(studioStore, (s) => s.studioMode);
  const live = useStore(studioStore, (s) => s.live.state === 'live');
  const [editing, setEditing] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const transitionNow = useStore(studioStore, (s) => s.transition);
  return (
    <Panel
      testId="panel-scenes"
      collapsible
      title={<CollectionPicker />}
      actions={
        <>
          <HeadBtn label={`장면 전환 효과 (${transitionLabel(transitionNow)})`} onClick={() => studioStore.set({ transitionOpen: true })}>
            <Blend size={15} />
          </HeadBtn>
          <HeadBtn label="장면 추가" onClick={() => setEditing(addScene().id)}>
            <Plus size={16} />
          </HeadBtn>
        </>
      }
    >
      <ul className="flex-1 overflow-y-auto py-1">
        {scenes.map((sc, i) => (
          <li
            key={sc.id}
            draggable={editing !== sc.id}
            onDragStart={() => setDrag({ from: i, over: i })}
            onDragOver={(e) => {
              e.preventDefault();
              if (drag) setDrag({ ...drag, over: i });
            }}
            onDrop={() => {
              if (drag && drag.from !== i) reorderScene(drag.from, i > drag.from ? i + 1 : i);
              setDrag(null);
            }}
            onDragEnd={() => setDrag(null)}
            onClick={() => selectScene(sc.id)}
            // 스튜디오 모드: 두 번 누르면 그 장면으로 화면 전환 (OBS와 같음). 이름 바꾸기는 ⋯ 메뉴·F2
            onDoubleClick={() => (studioMode ? transition() : setEditing(sc.id))}
            className={`group relative h-11 mx-1 pl-2.5 pr-1.5 rounded-[4px] flex items-center gap-2.5 cursor-pointer text-body ${sc.id === activeId ? 'bg-surface-raised text-text font-semibold' : 'text-text-secondary hover:bg-surface-raised/60 hover:text-text'} ${drag && drag.over === i && drag.from !== i ? 'shadow-[inset_0_2px_0_rgb(var(--brand-bi))]' : ''}`}
          >
            {sc.id === activeId && <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-brand" />}
            <SceneThumb scene={sc} className={`w-[56px] ${sc.id === activeId ? 'ring-1 ring-brand' : ''}`} />
            {editing === sc.id ? (
              <RenameInput value={sc.name} onDone={(v) => { renameScene(sc.id, v); setEditing(null); }} />
            ) : (
              <span className="flex-1 truncate">{sc.name}</span>
            )}
            {(studioMode || live) && sc.id === programId && <Tag tone={live ? 'danger' : 'muted'}>{live ? '방송 중' : '방송 화면'}</Tag>}
            <SceneMenu id={sc.id} name={sc.name} onRename={() => setEditing(sc.id)} canDelete={scenes.length > 1} />
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function RenameInput({ value, onDone }: { value: string; onDone: (v: string) => void }) {
  const [v, setV] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.select();
  }, []);
  return (
    <input
      ref={ref}
      aria-label="이름"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={() => onDone(v)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onDone(v);
        if (e.key === 'Escape') onDone(value);
      }}
      className="flex-1 min-w-0 h-6 px-1.5 rounded-tag bg-surface-sunken border border-live text-body text-text outline-none"
    />
  );
}

function SceneMenu({ id, name, onRename, canDelete }: { id: string; name: string; onRename: () => void; canDelete: boolean }) {
  const [open, setOpen] = useState(false);
  const [proj, setProj] = useState(false);
  const monitors = useMonitors(open && proj);
  const btn = useRef<HTMLButtonElement>(null);
  const item = 'w-full h-8 px-3 flex items-center gap-2 text-left text-body text-text hover:bg-surface-raised disabled:opacity-40';
  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    // 메뉴는 화면 맨 위(포털)에 그려져도 React 이벤트는 장면 줄까지 올라온다: 두 번 누르기(이름 바꾸기·방송 장면 바꾸기)도 막는다
    <span onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
      <button ref={btn} aria-label="장면 메뉴" onClick={() => setOpen((v) => !v)} className="w-6 h-6 rounded-tag flex items-center justify-center text-text-tertiary opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-text">
        <MoreHorizontal size={15} />
      </button>
      <Popover anchor={btn.current} open={open} onClose={() => setOpen(false)} align="right" className="w-60 py-1">
        <button className={item} onClick={run(onRename)}><Pencil size={14} /> 이름 바꾸기</button>
        <button className={item} onClick={run(() => duplicateScene(id))}><Copy size={14} /> 복제</button>
        <button className={item} onClick={() => setProj((v) => !v)}><MonitorUp size={14} /> 프로젝터로 보기 <ChevronRight size={13} className={`ml-auto transition-transform ${proj ? 'rotate-90' : ''}`} /></button>
        {proj && (
          <div className="pl-3 border-l-2 border-line ml-3">
            <ProjectorItems label={name} sceneId={id} monitors={monitors} onPick={() => setOpen(false)} />
          </div>
        )}
        <button className={`${item} text-danger-text`} disabled={!canDelete} onClick={run(() => deleteScene(id))}><Trash2 size={14} /> 삭제</button>
      </Popover>
    </span>
  );
}

// ------------------------------------------------------------------ 소스

export function SourcesPanel() {
  const scene = useStore(studioStore, (s) => activeScene(s));
  const selected = useStore(studioStore, (s) => s.selectedSourceId);
  const dual = useStore(studioStore, (s) => s.dualOutput);
  const highlight = useStore(studioStore, (s) => (s.highlight?.sceneId === s.activeSceneId ? s.highlight : null));
  const renaming = useStore(studioStore, (s) => s.renamingSourceId);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const sel = scene.sources.find((x) => x.id === selected);
  return (
    <Panel
      testId="panel-sources"
      title="소스"
      actions={
        <>
          <HeadBtn label="소스 추가" onClick={() => studioStore.set({ addSource: { tab: 'media', pick: null } })}>
            <Plus size={16} />
          </HeadBtn>
          <HeadBtn label="선택한 소스 설정" disabled={!sel} onClick={() => sel && openSourceSettings(sel)}>
            <Settings2 size={15} />
          </HeadBtn>
          <HeadBtn label="선택한 소스 삭제" disabled={!sel} onClick={() => sel && askDeleteSource(sel.id)}>
            <Trash2 size={15} />
          </HeadBtn>
        </>
      }
    >
      {scene.sources.length === 0 ? (
        <div className="m-auto px-4 text-center">
          <p className="text-caption text-text-tertiary">이 장면에 아직 소스가 없어요.</p>
          <div className="mt-2 flex justify-center gap-1.5">
            <SBtn size="sm" variant="primary" onClick={() => studioStore.set({ addSource: { tab: 'media', pick: null } })}>
              <Plus size={13} /> 소스 추가
            </SBtn>
            <SBtn size="sm" onClick={() => studioStore.set({ addSource: { tab: 'widgets', pick: 'toonAlert' } })}>
              위젯 추가
            </SBtn>
          </div>
        </div>
      ) : (
        <ul className="flex-1 overflow-y-auto py-1">
          {scene.sources.map((src, i) => {
            const g = src.group ? scene.groups?.find((x) => x.id === src.group) : undefined;
            const head = g && scene.sources[i - 1]?.group !== g.id;
            return (
            <Fragment key={src.id}>
            {head && g && <GroupRow g={g} members={scene.sources.filter((x) => x.group === g.id)} />}
            {!g?.collapsed && (
            <li
              draggable={renaming !== src.id}
              onDragStart={() => setDrag({ from: i, over: i })}
              onDragOver={(e) => {
                e.preventDefault();
                if (drag) setDrag({ ...drag, over: i });
              }}
              onDrop={() => {
                if (drag && drag.from !== i) reorderSource(drag.from, i > drag.from ? i + 1 : i);
                setDrag(null);
              }}
              onDragEnd={() => setDrag(null)}
              onClick={() => studioStore.set({ selectedSourceId: src.id })}
              onDoubleClick={() => openSourceSettings(src)}
              onContextMenu={(e) => openSourceMenu(e, src)}
              className={`group h-8 ${g ? 'ml-5 mr-1' : 'mx-1'} pl-1 pr-1.5 rounded-[4px] flex items-center gap-2 cursor-pointer ${src.id === selected ? 'bg-brand-tint' : 'hover:bg-surface-raised/60'} ${drag && drag.over === i && drag.from !== i ? 'shadow-[inset_0_2px_0_rgb(var(--brand-bi))]' : ''}`}
            >
              <GripVertical size={13} className="shrink-0 text-text-tertiary opacity-0 group-hover:opacity-100" />
              <SrcIcon kind={src.kind} size={20} />
              {renaming === src.id ? (
                <RenameInput
                  value={src.name}
                  onDone={(v) => {
                    if (v.trim()) updateSource(src.id, { name: v.trim() });
                    studioStore.set({ renamingSourceId: null });
                  }}
                />
              ) : (
                <span className={`flex-1 min-w-0 truncate text-body ${src.visible ? 'text-text' : 'text-text-tertiary line-through'}`} title={sourceDesc(src)}>
                  {src.name}
                </span>
              )}
              {highlight?.sourceIds.includes(src.id) && <Tag tone="outline">새로</Tag>}
              {dual && <DisplayToggle src={src} />}
              <RowIcon label={src.locked ? '잠금 해제' : '잠그기'} on={src.locked} onClick={() => updateSource(src.id, { locked: !src.locked })}>
                {src.locked ? <Lock size={13} /> : <LockOpen size={13} />}
              </RowIcon>
              <RowIcon label={src.visible ? '숨기기' : '보이기'} on={!src.visible} onClick={() => updateSource(src.id, { visible: !src.visible })}>
                {src.visible ? <Eye size={14} /> : <EyeOff size={14} />}
              </RowIcon>
            </li>
            )}
            </Fragment>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

/** 소스 목록의 그룹 줄: 접기 · 이름 · 한꺼번에 잠그기/숨기기 · ⋯(이름 바꾸기·맨 위/아래로·그룹 풀기) */
function GroupRow({ g, members }: { g: SourceGroup; members: StudioSource[] }) {
  const selected = useStore(studioStore, (s) => !s.selectedSourceId && s.selectedGroupId === g.id);
  const [renaming, setRenaming] = useState(false);
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const allHidden = members.every((x) => !x.visible);
  const allLocked = members.every((x) => x.locked);
  const item = 'w-full h-8 px-3 flex items-center gap-2 text-left text-body text-text hover:bg-surface-raised';
  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <li
      data-testid={`group-${g.id}`}
      onClick={() => studioStore.set({ selectedGroupId: g.id, selectedSourceId: null })}
      onDoubleClick={() => setRenaming(true)}
      onContextMenu={(e) => {
        e.preventDefault();
        studioStore.set({ selectedGroupId: g.id, selectedSourceId: null });
        setOpen(true);
      }}
      className={`group h-8 mx-1 pl-0.5 pr-1.5 rounded-[4px] flex items-center gap-1.5 cursor-pointer ${selected ? 'bg-brand-tint' : 'hover:bg-surface-raised/60'}`}
    >
      <button
        aria-label={g.collapsed ? '그룹 펼치기' : '그룹 접기'}
        onClick={(e) => {
          e.stopPropagation();
          updateGroup(g.id, { collapsed: !g.collapsed });
        }}
        className="w-5 h-5 rounded-tag flex items-center justify-center text-text-tertiary hover:text-text"
      >
        <ChevronRight size={14} className={`transition-transform ${g.collapsed ? '' : 'rotate-90'}`} />
      </button>
      <span className="w-5 h-5 shrink-0 flex items-center justify-center text-text-secondary">{g.collapsed ? <Folder size={15} /> : <FolderOpen size={15} />}</span>
      {renaming ? (
        <RenameInput
          value={g.name}
          onDone={(v) => {
            if (v.trim()) updateGroup(g.id, { name: v.trim() });
            setRenaming(false);
          }}
        />
      ) : (
        <span className={`flex-1 min-w-0 truncate text-body font-semibold ${allHidden ? 'text-text-tertiary line-through' : 'text-text'}`}>{g.name}</span>
      )}
      <span className="text-micro text-text-tertiary font-num">{members.length}</span>
      <RowIcon label={allLocked ? '그룹 잠금 해제' : '그룹 잠그기'} on={allLocked} onClick={() => updateGroupSources(g.id, { locked: !allLocked })}>
        {allLocked ? <Lock size={13} /> : <LockOpen size={13} />}
      </RowIcon>
      <RowIcon label={allHidden ? '그룹 보이기' : '그룹 숨기기'} on={allHidden} onClick={() => updateGroupSources(g.id, { visible: allHidden })}>
        {allHidden ? <EyeOff size={14} /> : <Eye size={14} />}
      </RowIcon>
      <span onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
        <button ref={btn} aria-label="그룹 메뉴" onClick={() => setOpen((v) => !v)} className="w-6 h-6 rounded-tag flex items-center justify-center text-text-tertiary opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-text">
          <MoreHorizontal size={15} />
        </button>
        <Popover anchor={btn.current} open={open} onClose={() => setOpen(false)} align="right" className="w-48 py-1">
          <button className={item} onClick={run(() => setRenaming(true))}><Pencil size={14} /> 이름 바꾸기</button>
          <button className={item} onClick={run(() => moveGroupTo(g.id, 'top'))}><ChevronDown size={14} className="rotate-180" /> 그룹째 맨 위로</button>
          <button className={item} onClick={run(() => moveGroupTo(g.id, 'bottom'))}><ChevronDown size={14} /> 그룹째 맨 아래로</button>
          <button className={item} onClick={run(() => removeGroup(g.id))}><Trash2 size={14} /> 그룹 풀기 (소스는 그대로)</button>
        </Popover>
      </span>
    </li>
  );
}

export function openSourceSettings(src: StudioSource) {
  studioStore.set(isWidget(src.kind) ? { widgetEditor: src.kind, selectedSourceId: src.id } : { sourceEditor: src.id, selectedSourceId: src.id });
}

function RowIcon({ label, on, onClick, children }: { label: string; on?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      aria-label={label}
      title={label}
      aria-pressed={on}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`w-6 h-6 shrink-0 rounded-tag flex items-center justify-center hover:bg-surface-sunken ${on ? 'text-text' : 'text-text-tertiary opacity-0 group-hover:opacity-100 focus:opacity-100'}`}
    >
      {children}
    </button>
  );
}

/** 가로/세로 모드: 이 소스가 보일 화면 (가로 아이콘, 세로 아이콘) */
function DisplayToggle({ src }: { src: StudioSource }) {
  const d = src.display ?? 'both';
  const flip = (which: 'horizontal' | 'vertical') => {
    const on = { horizontal: d !== 'vertical', vertical: d !== 'horizontal' };
    on[which] = !on[which];
    if (!on.horizontal && !on.vertical) return;
    const next: DisplayTarget = on.horizontal && on.vertical ? 'both' : on.horizontal ? 'horizontal' : 'vertical';
    updateSource(src.id, { display: next });
  };
  const cls = (on: boolean) => `w-6 h-6 shrink-0 rounded-tag flex items-center justify-center hover:bg-surface-sunken ${on ? 'text-link' : 'text-text-tertiary'}`;
  return (
    <span className="flex" onClick={(e) => e.stopPropagation()}>
      <button aria-label="가로 화면에 보이기" title="가로 화면" aria-pressed={d !== 'vertical'} onClick={() => flip('horizontal')} className={cls(d !== 'vertical')}>
        <Monitor size={13} />
      </button>
      <button aria-label="세로 화면에 보이기" title="세로 화면" aria-pressed={d !== 'horizontal'} onClick={() => flip('vertical')} className={cls(d !== 'horizontal')}>
        <Smartphone size={13} />
      </button>
    </span>
  );
}

// ------------------------------------------------------------------ 믹서

const ADD_KINDS: ExtraChannelKind[] = ['input', 'output', 'app', 'alert'];

export function MixerPanel() {
  const mixer = useStore(studioStore, (s) => s.mixer);
  const can = useStore(studioStore, (s) => ADD_KINDS.map((k) => canAddChannel(k, s)));
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const add = (k: ExtraChannelKind) => {
    setOpen(false);
    const ch = addChannel(k);
    // 장치를 골라야 하는 채널은 바로 설정 창을 연다
    if (ch && k !== 'alert') openChannel(ch.id);
  };
  return (
    <Panel
      testId="panel-mixer"
      title="믹서"
      actions={
        <span ref={anchor}>
          <HeadBtn label="오디오 소스 추가" disabled={!can.some(Boolean)} onClick={() => setOpen((v) => !v)}>
            <Plus size={16} />
          </HeadBtn>
          <Popover anchor={anchor.current} open={open} onClose={() => setOpen(false)} align="right" className="w-72 py-1">
            <div role="menu" aria-label="오디오 소스 종류">
              {ADD_KINDS.map((k, i) => (
                <button key={k} role="menuitem" disabled={!can[i]} onClick={() => add(k)} className="w-full px-3 py-2 text-left hover:bg-surface-raised disabled:opacity-40 disabled:hover:bg-transparent">
                  <div className="text-body font-semibold text-text">{CHANNEL_META[k].label}</div>
                  <div className="text-micro text-text-tertiary">{k === 'alert' && !can[i] ? '이미 있어요' : CHANNEL_META[k].desc}</div>
                </button>
              ))}
            </div>
          </Popover>
        </span>
      }
    >
      <ul className="flex-1 overflow-y-auto px-3 py-1.5 space-y-2.5">
        {mixer.map((c) => (
          <Channel key={c.id} c={c} />
        ))}
      </ul>
    </Panel>
  );
}

/** 볼륨(0~100) → dB 표시 (0 = -inf, 100 = 0.0dB) */
const toDb = (v: number) => (v <= 0 ? '-inf dB' : `${(20 * Math.log10(v / 100)).toFixed(1)} dB`);

function Channel({ c }: { c: AudioChannel }) {
  const level = useLevel(c);
  return (
    <li>
      <div className="flex items-center justify-between text-body">
        <button onClick={() => openChannel(c.id)} className="font-semibold text-text truncate hover:underline text-left" title={`${c.device} · 눌러서 설정`}>
          {c.name}
        </button>
        <span className="font-num text-caption text-text-secondary">{c.muted ? '음소거' : toDb(c.volume)}</span>
      </div>
      {/* 소리 크기 미터: 초록 → 노랑 → 빨강 칸 */}
      <div className="mt-1 h-1.5 rounded-full bg-meter-off overflow-hidden relative" aria-hidden>
        <div className="absolute inset-0" style={{ background: 'linear-gradient(to right, rgb(var(--meter-ok)) 0 70%, rgb(var(--warning)) 70% 88%, rgb(var(--danger)) 88% 100%)', clipPath: `inset(0 ${100 - level}% 0 0)` }} />
      </div>
      <div className="mt-1 flex items-center gap-2">
        <input
          type="range"
          aria-label={`${c.name} 볼륨`}
          min={0}
          max={100}
          value={c.volume}
          onChange={(e) => updateChannel(c.id, { volume: Number(e.target.value) })}
          className="slider flex-1"
          style={{ '--fill': `${c.volume}%` } as React.CSSProperties}
        />
        <button aria-label={c.muted ? `${c.name} 음소거 해제` : `${c.name} 음소거`} aria-pressed={c.muted} onClick={() => updateChannel(c.id, { muted: !c.muted })} className={`w-6 h-6 rounded-tag flex items-center justify-center hover:bg-surface-raised ${c.muted ? 'text-danger' : 'text-text-secondary'}`}>
          {c.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
        {c.kind !== 'alert' && (
          <button
            aria-label={`${c.name} 필터`}
            title={c.filters?.length ? `필터 ${c.filters.length}개` : '필터 (잡음 제거 등)'}
            onClick={() => openFilters({ target: 'audio', id: c.id })}
            className={`relative w-6 h-6 rounded-tag flex items-center justify-center hover:bg-surface-raised ${c.filters?.some((f) => f.enabled) ? 'text-brand' : 'text-text-secondary'}`}
          >
            <SlidersHorizontal size={14} />
          </button>
        )}
        <button aria-label={`${c.name} 설정`} title="설정 (장치·이름)" onClick={() => openChannel(c.id)} className="w-6 h-6 rounded-tag flex items-center justify-center text-text-secondary hover:bg-surface-raised">
          <Settings size={14} />
        </button>
      </div>
    </li>
  );
}

/** 목업 소리 크기: 볼륨에 비례해 흔들린다 (실제 레벨은 OBS 엔진 단계에서) */
function useLevel(c: AudioChannel) {
  const [v, setV] = useState(0);
  // 방송 엔진이 있으면 실제 소리 크기
  const real = useStore(engineStore, (e) => (e.status.state === 'ready' ? (e.levels[c.kind === 'mic' ? 'mic' : c.kind === 'desktop' ? 'desktop' : c.id] ?? 0) : null));
  useEffect(() => {
    if (real !== null) return;
    if (c.muted || c.volume === 0) return setV(0);
    const base = c.kind === 'mic' ? 0.55 : 0.45;
    const t = setInterval(() => setV(Math.round(Math.min(100, c.volume * (base + Math.random() * 0.4)))), 120);
    return () => clearInterval(t);
  }, [c.muted, c.volume, c.kind, real]);
  if (real !== null) return c.muted ? 0 : Math.round(real * 100);
  return v;
}
