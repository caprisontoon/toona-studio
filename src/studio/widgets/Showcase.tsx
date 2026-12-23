// 위젯·소스 고르기 화면 (스트림랩스 Source Showcase 방식): 묶음 칩 + 카드 격자 + 오른쪽 자세히 보기.
// 위젯 메뉴(페이지)와 소스 추가 창이 같이 쓴다.
import { ExternalLink, Plus, Search, Settings2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { openUrl } from '../../platform';
import { useStore } from '../../state/store';
import { SBtn, SrcIcon, Tag } from '../parts';
import { SourceView, WidgetView, ZoomFrame } from '../SourceView';
import { KIND_META, isWidget, makeSource, studioStore, type MediaKind, type SourceKind, type SourceTab, type WidgetKind } from '../store';
import { CHEAR_GROUPS, MEDIA_GROUPS, MEDIA_INFO, WIDGET_GROUPS, WIDGET_INFO } from './catalog';
import { widgetWebUrl } from './widgetSync';
import { ChearNotice } from './WidgetEditor';
import { isChearKind } from '../../api/chear';

const GROUPS = { media: MEDIA_GROUPS, toona: WIDGET_GROUPS, chear: CHEAR_GROUPS };

/** 위젯이 들어 있는 장면 이름들 */
export function useWidgetUsage() {
  const scenes = useStore(studioStore, (s) => s.scenes);
  return useMemo(() => {
    const m = new Map<SourceKind, string[]>();
    for (const sc of scenes) for (const src of sc.sources) if (!m.get(src.kind)?.includes(sc.name)) m.set(src.kind, [...(m.get(src.kind) ?? []), sc.name]);
    return m;
  }, [scenes]);
}

/** 탭을 바꾸면 고른 묶음도 처음으로 돌아가게, 쓰는 쪽에서 key={tab}을 준다 */
export function Showcase({ tab, pick, onPick, onAdd, query = '' }: { tab: SourceTab; pick: SourceKind | null; onPick: (k: SourceKind) => void; onAdd: (k: SourceKind) => void; query?: string }) {
  const usage = useWidgetUsage();
  const groups: { id: string; title: string; kinds: SourceKind[] }[] = GROUPS[tab];
  const [group, setGroup] = useState<string>('all');
  const q = query.trim();
  const match = (k: SourceKind) => !q || KIND_META[k].label.includes(q) || (isWidget(k) ? WIDGET_INFO[k].short.includes(q) : MEDIA_INFO[k as MediaKind].includes(q));
  const shown = groups.filter((g) => group === 'all' || g.id === group);
  // 묶음별로 줄을 나누면 카드가 적은 묶음 오른쪽이 비어 보여서, 한 격자에 이어 붙이고 묶음은 위쪽 칩으로 고른다
  const kinds = shown.flatMap((g) => g.kinds.filter(match).map((k) => ({ k, group: g.title })));
  const chip = (id: string, label: string, n: number) => (
    <button key={id} aria-pressed={group === id} onClick={() => setGroup(id)} className={`h-8 px-3 rounded-pill text-caption font-semibold border transition-colors ${group === id ? 'bg-brand-tint border-brand text-link' : 'border-line text-text-secondary hover:text-text hover:border-line-control'}`}>
      {label} <span className="font-num opacity-70">{n}</span>
    </button>
  );
  return (
    <div className="h-full min-h-0 flex">
      <div className="flex-1 min-w-0 flex flex-col">
        {/* 묶음이 하나면 고를 것이 없어 칩을 숨긴다 */}
        {groups.length > 1 && (
          <div className="shrink-0 flex flex-wrap gap-1.5 px-4 pt-3 pb-2">
            {chip('all', '전체', groups.reduce((a, g) => a + g.kinds.length, 0))}
            {groups.map((g) => chip(g.id, g.title, g.kinds.length))}
          </div>
        )}
        <div className={`flex-1 min-h-0 overflow-y-auto px-4 pb-4 ${groups.length > 1 ? '' : 'pt-4'}`}>
          {kinds.length === 0 ? (
            <div className="h-40 flex items-center justify-center text-caption text-text-tertiary">「{q}」에 맞는 항목이 없어요.</div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3">
              {kinds.map(({ k, group: g }) => (
                <Card key={k} kind={k} group={groups.length > 1 && group === 'all' ? g : undefined} selected={pick === k} used={!!usage.get(k)} onPick={onPick} onAdd={onAdd} />
              ))}
            </div>
          )}
        </div>
      </div>
      <aside className="w-[340px] shrink-0 border-l border-line bg-surface overflow-y-auto">
        {pick ? <Detail kind={pick} usage={usage.get(pick)} onAdd={onAdd} /> : <div className="h-full flex items-center justify-center p-6 text-center text-caption text-text-tertiary">카드를 고르면 설명과 미리보기가 여기에 보여요.</div>}
      </aside>
    </div>
  );
}

function Card({ kind: k, group, selected, used, onPick, onAdd }: { kind: SourceKind; group?: string; selected: boolean; used: boolean; onPick: (k: SourceKind) => void; onAdd: (k: SourceKind) => void }) {
  return (
    <button
      data-testid={`card-${k}`}
      onClick={() => onPick(k)}
      onDoubleClick={() => onAdd(k)}
      className={`group text-left rounded-card border bg-surface overflow-hidden transition-colors ${selected ? 'border-brand ring-1 ring-brand' : 'border-line hover:border-line-control'}`}
    >
      <Thumb kind={k} />
      <div className="px-3 py-2.5 flex items-start gap-2">
        <SrcIcon kind={k} size={22} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-body font-bold text-text truncate">{KIND_META[k].label}</span>
            {used && <Tag tone="success">사용 중</Tag>}
          </div>
          <div className="text-micro text-text-tertiary truncate">
            {group && <span className="text-text-secondary">{group} · </span>}
            {isWidget(k) ? WIDGET_INFO[k].short : MEDIA_INFO[k as MediaKind]}
          </div>
        </div>
      </div>
    </button>
  );
}

/** 카드 위 미리보기 (16:9 화면에 실제 위젯 모양, 작은 위젯은 확대해서) */
function Thumb({ kind, big }: { kind: SourceKind; big?: boolean }) {
  const [x, y, w, h] = KIND_META[kind].defaultRect;
  return (
    <div className={`relative w-full aspect-video bg-[radial-gradient(circle_at_30%_20%,#1c2433,#0b0d12)] overflow-hidden ${big ? 'rounded-card' : ''}`}>
      <ZoomFrame rect={{ x, y, w, h }}>{isWidget(kind) ? <WidgetView kind={kind} /> : <SourceView src={makeSource(kind)} />}</ZoomFrame>
    </div>
  );
}

function Detail({ kind, usage, onAdd }: { kind: SourceKind; usage?: string[]; onAdd: (k: SourceKind) => void }) {
  const widget = isWidget(kind);
  return (
    <div className="p-4 space-y-4">
      <Thumb kind={kind} big />
      <div>
        <div className="flex items-center gap-2">
          <SrcIcon kind={kind} size={26} />
          <h3 className="text-[1rem] font-bold text-text">{KIND_META[kind].label}</h3>
          {widget && <Tag tone="brand">{isChearKind(kind) ? '치어 위젯' : '투네이션 위젯'}</Tag>}
        </div>
        <p className="mt-2 text-body text-text-secondary leading-relaxed">{widget ? WIDGET_INFO[kind].description : MEDIA_INFO[kind as MediaKind]}</p>
      </div>
      {widget && (
        <p className="rounded-control bg-brand-tint border border-brand-tint-line px-3 py-2 text-caption text-text-secondary">
          로그인한 계정의 위젯이 자동으로 연결돼요. 위젯 주소를 붙여 넣지 않아도 돼요.
        </p>
      )}
      {isChearKind(kind) && <ChearNotice kind={kind} />}
      {usage && <p className="text-caption text-text-tertiary">사용 중인 장면: {usage.join(', ')}</p>}
      <div className="flex flex-col gap-2">
        <SBtn variant="primary" size="lg" onClick={() => onAdd(kind)} data-testid="add-to-scene">
          <Plus size={15} /> 지금 장면에 추가
        </SBtn>
        {widget && (
          <>
            <SBtn variant="secondary" size="lg" onClick={() => studioStore.set({ widgetEditor: kind as WidgetKind })}>
              <Settings2 size={15} /> 위젯 설정
            </SBtn>
            <SBtn variant="ghost" onClick={() => openUrl(widgetWebUrl(WIDGET_INFO[kind as WidgetKind].web))}>
              웹에서 관리 <ExternalLink size={13} />
            </SBtn>
          </>
        )}
      </div>
    </div>
  );
}

export function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="relative">
      <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-tertiary" />
      <input aria-label="검색" value={value} onChange={(e) => onChange(e.target.value)} placeholder="검색" className="h-8 w-56 pl-8 pr-3 rounded-control bg-surface-raised border border-line text-body text-text placeholder:text-text-tertiary outline-none focus:border-live" />
    </label>
  );
}
