// 소스 오른쪽 클릭 메뉴 (소스 목록·미리보기 화면에서 연다)와 소스 삭제 확인.
import { ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronUp, Copy, Eye, EyeOff, Lock, LockOpen, Maximize, Pencil, Settings2, SlidersHorizontal, Trash2, Crosshair } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../../state/store';
import { Confirm } from '../../components/ui';
import { duplicateSource, findSource, fitSource, isWidget, moveSource, moveSourceTo, openFilters, removeSource, studioStore, updateSource, type StudioSource } from '../store';
import { openSourceSettings } from './Panels';

/** 오른쪽 클릭으로 메뉴 열기 */
export function openSourceMenu(e: React.MouseEvent, src: StudioSource, display?: 'horizontal' | 'vertical') {
  e.preventDefault();
  e.stopPropagation();
  studioStore.set({ contextMenu: { x: e.clientX, y: e.clientY, sourceId: src.id }, selectedSourceId: src.id, ...(display ? { selectedDisplay: display } : {}) });
}

export const askDeleteSource = (id: string) => studioStore.set({ confirmDeleteId: id, contextMenu: null });

export function SourceContextMenu() {
  const menu = useStore(studioStore, (s) => s.contextMenu);
  const src = useStore(studioStore, (s) => (s.contextMenu ? findSource(s.contextMenu.sourceId, s) : undefined));
  const index = useStore(studioStore, (s) => (s.contextMenu ? (s.scenes.find((x) => x.id === s.activeSceneId)?.sources.findIndex((x) => x.id === s.contextMenu!.sourceId) ?? -1) : -1));
  const count = useStore(studioStore, (s) => s.scenes.find((x) => x.id === s.activeSceneId)?.sources.length ?? 0);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const close = () => studioStore.set({ contextMenu: null });

  // 창 밖으로 나가지 않게 자리 잡기
  useLayoutEffect(() => {
    if (!menu || !ref.current) return setPos(null);
    const r = ref.current.getBoundingClientRect();
    setPos({ left: Math.min(menu.x, window.innerWidth - r.width - 8), top: Math.min(menu.y, window.innerHeight - r.height - 8) });
  }, [menu]);
  useEffect(() => {
    if (!menu) return;
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
      window.removeEventListener('blur', close);
    };
  }, [menu]);
  if (!menu || !src) return null;
  const run = (fn: () => void) => () => {
    close();
    fn();
  };
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={`${src.name} 메뉴`}
      data-testid="source-menu"
      onContextMenu={(e) => e.preventDefault()}
      style={pos ?? { left: menu.x, top: menu.y, visibility: 'hidden' }}
      className="fixed z-popover w-56 py-1 rounded-card bg-surface border border-line shadow-float"
    >
      <div className="px-3 pt-1 pb-1.5 text-micro font-semibold text-text-tertiary truncate">{src.name}</div>
      <Item icon={<Settings2 size={14} />} onClick={run(() => openSourceSettings(src))} hint="두 번 클릭">
        {isWidget(src.kind) ? '위젯 설정' : '속성'}
      </Item>
      <Item icon={<SlidersHorizontal size={14} />} onClick={run(() => openFilters({ target: 'source', id: src.id }))}>
        필터{src.filters?.length ? ` (${src.filters.length})` : ''}
      </Item>
      <Item icon={<Pencil size={14} />} onClick={run(() => studioStore.set({ renamingSourceId: src.id }))} hint="F2">
        이름 바꾸기
      </Item>
      <Item icon={<Copy size={14} />} onClick={run(() => duplicateSource(src.id))} hint="Ctrl+D">
        복제
      </Item>
      <Sep />
      <Item icon={<ArrowUpToLine size={14} />} disabled={index <= 0} onClick={run(() => moveSourceTo(src.id, 'top'))}>
        맨 위로
      </Item>
      <Item icon={<ChevronUp size={14} />} disabled={index <= 0} onClick={run(() => moveSource(src.id, -1))}>
        한 칸 위로
      </Item>
      <Item icon={<ChevronDown size={14} />} disabled={index >= count - 1} onClick={run(() => moveSource(src.id, 1))}>
        한 칸 아래로
      </Item>
      <Item icon={<ArrowDownToLine size={14} />} disabled={index >= count - 1} onClick={run(() => moveSourceTo(src.id, 'bottom'))}>
        맨 아래로
      </Item>
      <Sep />
      <Item icon={<Crosshair size={14} />} disabled={src.locked} onClick={run(() => fitSource(src.id, 'center'))}>
        화면 가운데로
      </Item>
      <Item icon={<Maximize size={14} />} disabled={src.locked} onClick={run(() => fitSource(src.id, 'fill'))}>
        화면에 꽉 채우기
      </Item>
      <Sep />
      <Item icon={src.visible ? <EyeOff size={14} /> : <Eye size={14} />} onClick={run(() => updateSource(src.id, { visible: !src.visible }))}>
        {src.visible ? '숨기기' : '보이기'}
      </Item>
      <Item icon={src.locked ? <LockOpen size={14} /> : <Lock size={14} />} onClick={run(() => updateSource(src.id, { locked: !src.locked }))}>
        {src.locked ? '잠금 풀기' : '잠그기'}
      </Item>
      <Sep />
      <Item icon={<Trash2 size={14} />} danger onClick={() => askDeleteSource(src.id)} hint="Delete">
        삭제
      </Item>
    </div>
  );
}

function Item({ icon, children, onClick, disabled, danger, hint }: { icon: ReactNode; children: ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean; hint?: string }) {
  return (
    <button role="menuitem" disabled={disabled} onClick={onClick} className={`w-full h-8 px-3 flex items-center gap-2.5 text-left text-body hover:bg-surface-raised disabled:opacity-40 disabled:hover:bg-transparent ${danger ? 'text-danger-text' : 'text-text'}`}>
      <span className="shrink-0 text-text-secondary">{icon}</span>
      <span className="flex-1">{children}</span>
      {hint && <span className="text-micro text-text-tertiary">{hint}</span>}
    </button>
  );
}

const Sep = () => <div className="my-1 h-px bg-line-subtle" />;

/** 소스 삭제 확인 */
export function DeleteSourceConfirm() {
  const id = useStore(studioStore, (s) => s.confirmDeleteId);
  const src = useStore(studioStore, (s) => findSource(s.confirmDeleteId, s));
  if (!id || !src) return null;
  return (
    <Confirm
      danger
      confirmLabel="삭제"
      message={`「${src.name}」 소스를 삭제할까요?`}
      note="이 장면에서만 빠지고, 다른 장면과 위젯 설정은 그대로예요."
      onCancel={() => studioStore.set({ confirmDeleteId: null })}
      onConfirm={() => {
        removeSource(id);
        studioStore.set({ confirmDeleteId: null });
      }}
    />
  );
}
