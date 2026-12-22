// 제목줄 메뉴 (OBS의 파일 · 편집 · 보기 · 독 · 장면 모음 · 도구 · 도움말 자리를 우리 기능에 맞게).
// - 새 기능을 만들지 않고 이미 있는 동작을 부른다: 단축키 목록에 있는 것은 runHotkey, 나머지는 store 함수.
// - 항목은 메뉴를 열 때마다 지금 상태로 만든다 (menus 함수) → 켜짐 표시·못 쓰는 항목이 늘 맞는다.
// - 키보드: ←/→ 옆 메뉴, ↑/↓ 항목, →/Enter 하위 메뉴, Esc 닫기.
// 엔진 미리보기는 웹 화면보다 위에 그려지는 창이라, 열린 메뉴의 role="menu"를 보고 Display.tsx가 겹친 동안 숨긴다.
import { Check, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { APP_VERSION } from '../../state/data';
import { settingsStore } from '../../state/app';
import { useStore } from '../../state/store';
import { desktop } from '../../platform';
import { PANELS } from '../dock/panels';
import { PANEL_IDS, PRESETS, PRESET_IDS, isFixedPanel, presetTiles } from '../dock/presets';
import { closePanel, openPanel } from '../dock/TileCanvas';
import { askDeleteSource } from '../editor/SourceMenu';
import { openSourceSettings } from '../editor/Panels';
import { hasEngine } from '../engine';
import { keyOf, showKey } from '../hotkeys';
import { dualOutputBlock, requestDualOutput } from '../modes';
import { openProjector, useMonitors } from '../Projector';
import { currentActions, runHotkey } from '../shortcuts';
import { fireAlertTest } from '../testWidgets';
import { isIdentity } from '../transform';
import {
  activeScene,
  addScene,
  alignSource,
  createCollection,
  duplicateCollection,
  duplicateSource,
  findSource,
  fitSource,
  flipSource,
  isWidget,
  moveSource,
  moveSourceTo,
  openFilters,
  openSettings,
  openTransform,
  resetTransform,
  rotateSource,
  studioStore,
  switchCollection,
  updateSource,
  type Page,
  type StudioState,
} from '../store';

interface MenuItem {
  label: string;
  /** 오른쪽에 보일 단축키 */
  hint?: string;
  /** 켜짐/꺼짐 항목 (없으면 그냥 누르는 항목) */
  checked?: boolean;
  disabled?: boolean;
  /** 사용자가 지은 이름 (번역하지 않음) */
  userText?: boolean;
  run?: () => void;
  sub?: Entry[];
}
type Entry = MenuItem | 'sep';

/** 목록이 길어 화면 밖으로 나가지 않게, 메뉴에 바로 보일 컬렉션 수 */
const MAX_COLLECTIONS = 12;

type Monitors = ReturnType<typeof useMonitors>;

const TITLES = ['파일', '편집', '보기', '방송', '장면 컬렉션', '기능 창(독)', '도구', '도움말'] as const;
type Title = (typeof TITLES)[number];

/** 지금 상태로 메뉴 만들기 */
function menus(s: StudioState, theme: string, monitors: Monitors): Record<Title, Entry[]> {
  const set = (patch: Partial<StudioState>) => () => studioStore.set(patch);
  const actions = currentActions(s);
  /** 단축키 목록에 있는 동작 */
  const act = (id: string, label: string, more: Partial<MenuItem> = {}): MenuItem => {
    const a = actions.find((x) => x.id === id);
    const key = a ? keyOf(a, s.hotkeys) : '';
    return { label, run: () => runHotkey(id), ...(key ? { hint: showKey(key) } : {}), ...more };
  };

  const editor = s.page === 'editor';
  const scene = activeScene(s);
  const src = editor ? findSource(s.selectedSourceId, s) : undefined;
  const index = src ? scene.sources.indexOf(src) : -1;
  const last = scene.sources.length - 1;
  /** 고른 소스가 있어야 하는 항목 */
  const onSource = (label: string, run: (id: string) => void, more: Partial<MenuItem> = {}): MenuItem => ({ label, run: () => src && run(src.id), ...more, disabled: !src || more.disabled });
  /** 위치·모양을 바꾸는 항목 (잠긴 소스는 안 됨) */
  const onUnlocked = (label: string, run: (id: string) => void, more: Partial<MenuItem> = {}) => onSource(label, run, { ...more, disabled: src?.locked || more.disabled });

  const page = (id: Page, label: string): MenuItem => ({ label, checked: s.page === id, run: set({ page: id }) });
  const projector = (label: string, sceneId?: string): Entry[] => [
    { label: '창으로 띄우기', run: () => openProjector(label, sceneId) },
    ...monitors.map((m) => ({ label: `${m.label} 전체 화면`, run: () => openProjector(label, sceneId, m.index) })),
  ];
  const live = s.live.state;

  return {
    파일: [
      { label: '설정 내보내기…', run: set({ settingsFile: { mode: 'export' } }) },
      { label: '설정 가져오기 (OBS 설정 포함)…', run: set({ settingsFile: { mode: 'import' } }) },
      'sep',
      act('settings', '설정…'),
      ...(desktop ? (['sep', { label: '끝내기', run: () => desktop?.window.close() }] as Entry[]) : []),
    ],
    편집: [
      { label: '장면 추가', disabled: !editor, run: () => void addScene() },
      { label: '소스 추가…', disabled: !editor, run: set({ addSource: { tab: 'media', pick: null } }) },
      'sep',
      onSource(src && isWidget(src.kind) ? '위젯 설정…' : '소스 속성…', () => src && openSourceSettings(src)),
      onSource('필터…', (id) => openFilters({ target: 'source', id }), { disabled: src?.kind === 'scene' }),
      onSource('이름 바꾸기', (id) => studioStore.set({ renamingSourceId: id }), { hint: 'F2' }),
      onSource('복제', (id) => void duplicateSource(id), { hint: 'Ctrl + D' }),
      'sep',
      {
        label: '변형',
        disabled: !src || src.locked,
        sub: [
          onUnlocked('변형 편집 (자르기 등)…', openTransform, { hint: 'Ctrl + E' }),
          'sep',
          onUnlocked('시계 방향 90° 회전', (id) => rotateSource(id, 90)),
          onUnlocked('반시계 방향 90° 회전', (id) => rotateSource(id, -90)),
          onUnlocked('180° 회전', (id) => rotateSource(id, 180)),
          'sep',
          onUnlocked('좌우 뒤집기', (id) => flipSource(id, 'h')),
          onUnlocked('상하 뒤집기', (id) => flipSource(id, 'v')),
          'sep',
          onUnlocked('회전·뒤집기·자르기 없애기', resetTransform, { disabled: isIdentity(src?.xf) }),
        ],
      },
      {
        label: '정렬',
        disabled: !src || src.locked,
        sub: [
          onUnlocked('화면 가운데로', (id) => fitSource(id, 'center')),
          onUnlocked('화면에 꽉 채우기', (id) => fitSource(id, 'fill')),
          'sep',
          onUnlocked('왼쪽에 붙이기', (id) => alignSource(id, 'left')),
          onUnlocked('가로 가운데', (id) => alignSource(id, 'hcenter')),
          onUnlocked('오른쪽에 붙이기', (id) => alignSource(id, 'right')),
          onUnlocked('위에 붙이기', (id) => alignSource(id, 'top')),
          onUnlocked('세로 가운데', (id) => alignSource(id, 'vcenter')),
          onUnlocked('아래에 붙이기', (id) => alignSource(id, 'bottom')),
        ],
      },
      {
        label: '순서',
        disabled: !src,
        sub: [
          onSource('맨 위로', (id) => moveSourceTo(id, 'top'), { disabled: index <= 0 }),
          onSource('한 칸 위로', (id) => moveSource(id, -1), { disabled: index <= 0 }),
          onSource('한 칸 아래로', (id) => moveSource(id, 1), { disabled: index >= last }),
          onSource('맨 아래로', (id) => moveSourceTo(id, 'bottom'), { disabled: index >= last }),
        ],
      },
      'sep',
      onSource('보이기', (id) => updateSource(id, { visible: !src!.visible }), { checked: !!src?.visible }),
      onSource('잠그기', (id) => updateSource(id, { locked: !src!.locked }), { checked: !!src?.locked }),
      'sep',
      onSource('삭제…', askDeleteSource, { hint: 'Delete' }),
    ],
    보기: [
      page('editor', '편집기'),
      page('layout', '레이아웃'),
      page('widgets', '위젯'),
      'sep',
      // 막힌 이유(방송 중 등)는 requestDualOutput이 알리므로, 여기서는 흐리게만 한다
      { label: '가로/세로 모드', checked: s.dualOutput, disabled: ['live', 'output'].includes(dualOutputBlock(s, !s.dualOutput) ?? ''), run: () => requestDualOutput(!s.dualOutput) && studioStore.set({ page: 'editor' }) },
      act('studioMode', '스튜디오 모드', { checked: s.studioMode, disabled: s.dualOutput }),
      'sep',
      { label: '프로젝터: 방송 화면', disabled: !desktop, sub: projector('방송 화면') },
      { label: '프로젝터: 편집 중인 장면', disabled: !desktop, sub: projector(scene.name, scene.id) },
      'sep',
      act('agent', 'AI 에이전트', { checked: s.dock.open && s.dock.tab === 'agent' }),
      act('stats', '통계 창'),
      { label: '어두운 화면', checked: theme === 'dark', run: () => settingsStore.set({ theme: theme === 'dark' ? 'light' : 'dark' }) },
    ],
    방송: [
      act('golive', live === 'off' ? '라이브 하기…' : '방송 관리 · 끝내기…', { disabled: live === 'starting' || live === 'stopping' }),
      'sep',
      act('record', s.recording ? '녹화 멈추기' : '녹화 시작'),
      act('replay', '리플레이 버퍼', { checked: s.replay !== 'off', disabled: !hasEngine }),
      act('replaySave', '리플레이 저장', { disabled: s.replay !== 'live' }),
      act('vcam', '가상 카메라', { checked: s.vcam !== 'off' }),
      'sep',
      act('away', s.away ? '돌아오기' : '자리 비움'),
      'sep',
      { label: '송출 설정…', run: () => openSettings('stream') },
      { label: '녹화·출력 설정…', run: () => openSettings('output') },
    ],
    '장면 컬렉션': [
      ...s.collections.slice(0, MAX_COLLECTIONS).map((c): Entry => ({ label: c.name, userText: true, checked: c.id === s.collectionId, run: () => switchCollection(c.id) })),
      'sep',
      { label: '새 컬렉션', run: () => void createCollection('새 컬렉션') },
      { label: '지금 컬렉션 복사', run: () => void duplicateCollection(s.collectionId) },
      { label: '컬렉션 관리…', run: set({ collectionsOpen: 'manage' }) },
      'sep',
      { label: '지금 컬렉션 내보내기…', run: set({ settingsFile: { mode: 'export', collectionId: s.collectionId } }) },
      { label: '컬렉션 가져오기…', run: set({ settingsFile: { mode: 'import' } }) },
    ],
    '기능 창(독)': [
      ...PANEL_IDS.map((id): Entry => ({ label: PANELS[id].title, checked: !!s.panels[id], disabled: isFixedPanel(id) || s.panelsLocked, run: () => (s.panels[id] ? closePanel(id) : openPanel(id)) })),
      'sep',
      { label: '기능 창 잠그기', checked: s.panelsLocked, run: set({ panelsLocked: !s.panelsLocked }) },
      { label: '배치 모양', disabled: s.panelsLocked, sub: PRESET_IDS.map((id) => ({ label: PRESETS[id].name, run: set({ panels: presetTiles(id), placingPanel: null, page: 'editor' }) })) },
      { label: '기본 배치로', disabled: s.panelsLocked, run: set({ panels: presetTiles('default'), placingPanel: null, page: 'editor' }) },
    ],
    도구: [
      { label: '자동 최적화…', run: set({ optimizeOpen: true }) },
      { label: '후원 장면 전환…', run: () => openSettings('donationScenes') },
      { label: '장면 전환 효과…', run: set({ transitionOpen: true }) },
      { label: '단축키…', run: () => openSettings('hotkeys') },
      'sep',
      { label: '통합 알림창에 테스트 알림', run: () => void fireAlertTest() },
    ],
    도움말: [
      { label: '시작 안내 다시 보기', run: set({ onboarding: true }) },
      { label: '업데이트 확인…', run: () => openSettings('update') },
      ...(desktop ? [{ label: '오류 기록 폴더 열기', run: () => desktop?.app.openLogs() }] : []),
      'sep',
      { label: `프로그램 정보 (${APP_VERSION})…`, run: () => openSettings('about') },
    ],
  };
}

// ------------------------------------------------------------------ 그리기

export function MenuBar({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const isOpen = open !== null;
  useEffect(() => onOpenChange(isOpen), [isOpen, onOpenChange]);
  useEffect(() => {
    if (!isOpen) return;
    const close = () => setOpen(null);
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close();
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('blur', close);
      // 메뉴 버튼에 초점이 남으면 방향키·스페이스가 편집기 대신 메뉴로 간다
      if (ref.current?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    };
  }, [isOpen]);

  const pick = (it: MenuItem) => {
    setOpen(null);
    it.run?.();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (open === null) return;
    // 메뉴가 열린 동안 누른 키가 단축키(음소거 M, Delete 등)로 가지 않게 여기서 멈춘다
    e.stopPropagation();
    if (e.key === 'Escape') setOpen(null);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') setOpen((open + (e.key === 'ArrowRight' ? 1 : TITLES.length - 1)) % TITLES.length);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') moveFocus(ref.current?.querySelector('[role="menu"]'), e.key === 'ArrowDown' ? 1 : -1);
    else return;
    e.preventDefault();
  };

  return (
    <div ref={ref} role="menubar" aria-label="프로그램 메뉴" className="app-no-drag h-full shrink-0 flex items-center" onKeyDown={onKeyDown} onDoubleClick={(e) => e.stopPropagation()}>
      {TITLES.map((title, i) => (
        <div key={title} className="relative h-full flex items-center">
          <button
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === i}
            onClick={() => setOpen(open === i ? null : i)}
            onPointerEnter={() => isOpen && setOpen(i)}
            className={`h-[24px] px-2 rounded-control whitespace-nowrap text-caption ${open === i ? 'bg-surface-raised text-text' : 'text-text-secondary hover:text-text hover:bg-surface-raised'}`}
          >
            {title}
          </button>
          {open === i && <OpenMenu title={title} onPick={pick} />}
        </div>
      ))}
    </div>
  );
}

/** 열린 메뉴 하나. 열려 있을 때만 상태를 따라간다 (소스를 끌 때마다 메뉴를 다시 만들지 않게) */
function OpenMenu({ title, onPick }: { title: Title; onPick: (it: MenuItem) => void }) {
  const s = useStore(studioStore, (x) => x);
  const theme = useStore(settingsStore, (x) => x.theme);
  const monitors = useMonitors(true);
  return <MenuList label={title} items={menus(s, theme, monitors)[title]} onPick={onPick} className="left-0 top-full" />;
}

/** 메뉴 안에서 위아래로 초점 옮기기 (못 쓰는 항목은 건너뜀) */
function moveFocus(menu: Element | null | undefined, step: 1 | -1) {
  if (!menu) return;
  const items = [...menu.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled), :scope > div > button:not(:disabled)')];
  const i = items.indexOf(document.activeElement as HTMLButtonElement);
  items[i < 0 ? (step > 0 ? 0 : items.length - 1) : (i + step + items.length) % items.length]?.focus();
}

function MenuList({ label, items, onPick, className }: { label: string; items: Entry[]; onPick: (it: MenuItem) => void; className: string }) {
  return (
    <div role="menu" aria-label={label} className={`absolute z-popover min-w-[220px] w-max max-w-[340px] py-1 rounded-card bg-surface border border-line shadow-float ${className}`}>
      {items.map((it, i) => (it === 'sep' ? <div key={i} role="separator" className="my-1 h-px bg-line-subtle" /> : it.sub ? <SubMenu key={i} item={it} onPick={onPick} /> : <Item key={i} item={it} onPick={onPick} />))}
    </div>
  );
}

const ITEM = 'w-full h-7 pl-2 pr-3 flex items-center gap-2 text-left text-body text-text outline-none hover:bg-surface-raised focus-visible:bg-surface-raised disabled:opacity-40 disabled:hover:bg-transparent';

function Item({ item, onPick }: { item: MenuItem; onPick: (it: MenuItem) => void }) {
  const check = item.checked !== undefined;
  return (
    <button role={check ? 'menuitemcheckbox' : 'menuitem'} aria-checked={check ? item.checked : undefined} disabled={item.disabled} onClick={() => onPick(item)} className={ITEM}>
      <span className="w-4 shrink-0 text-link">{item.checked && <Check size={14} />}</span>
      <span className="flex-1 min-w-0 truncate" translate={item.userText ? 'no' : undefined}>
        {item.label}
      </span>
      {item.hint && <span className="pl-6 text-micro text-text-tertiary">{item.hint}</span>}
    </button>
  );
}

/** 하위 메뉴: 올리거나 →·Enter를 누르면 옆에 열린다 */
function SubMenu({ item, onPick }: { item: MenuItem; onPick: (it: MenuItem) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const subList = () => ref.current?.querySelector('[role="menu"]');
  return (
    <div
      ref={ref}
      className="relative"
      onPointerEnter={() => !item.disabled && setOpen(true)}
      onPointerLeave={() => setOpen(false)}
      onKeyDown={(e) => {
        if (!open && e.key === 'ArrowRight') {
          setOpen(true);
          // 그려진 다음에 첫 항목으로
          requestAnimationFrame(() => moveFocus(subList(), 1));
        } else if (open && (e.key === 'ArrowLeft' || e.key === 'Escape')) {
          setOpen(false);
          button.current?.focus();
        } else if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) moveFocus(subList(), e.key === 'ArrowDown' ? 1 : -1);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <button ref={button} role="menuitem" aria-haspopup="menu" aria-expanded={open} disabled={item.disabled} onClick={() => setOpen(true)} className={`${ITEM} ${open ? 'bg-surface-raised' : ''}`}>
        <span className="w-4 shrink-0" />
        <span className="flex-1">{item.label}</span>
        <ChevronRight size={14} className="text-text-tertiary" />
      </button>
      {open && <MenuList label={item.label} items={item.sub!} onPick={onPick} className="left-full top-[-5px]" />}
    </div>
  );
}
