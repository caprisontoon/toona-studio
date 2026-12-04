// 위젯·소스 고르기 화면 (스트림랩스 Source Showcase 방식): 묶음별 카드 + 오른쪽 자세히 보기.
// 위젯 메뉴(페이지)와 소스 추가 창이 같이 쓴다.
import { ChevronDown, ExternalLink, Plus, Search, Settings2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { openUrl } from '../../platform';
import { useStore } from '../../state/store';
import { SBtn, SrcIcon, Tag } from '../parts';
import { SourceView, WidgetView } from '../SourceView';
import { KIND_META, isWidget, makeSource, studioStore, type MediaKind, type SourceKind, type WidgetKind } from '../store';
import { MEDIA_GROUPS, MEDIA_INFO, WIDGET_GROUPS, WIDGET_INFO } from './catalog';

/** 위젯이 들어 있는 장면 이름들 */
export function useWidgetUsage() {
  const scenes = useStore(studioStore, (s) => s.scenes);
  return useMemo(() => {
    const m = new Map<SourceKind, string[]>();
    for (const sc of scenes) for (const src of sc.sources) if (!m.get(src.kind)?.includes(sc.name)) m.set(src.kind, [...(m.get(src.kind) ?? []), sc.name]);
    return m;
  }, [scenes]);
}

export function Showcase({ tab, pick, onPick, onAdd, query = '' }: { tab: 'media' | 'widgets'; pick: SourceKind | null; onPick: (k: SourceKind) => void; onAdd: (k: SourceKind) => void; query?: string }) {
  const usage = useWidgetUsage();
  const groups = tab === 'widgets' ? WIDGET_GROUPS : MEDIA_GROUPS;
  const q = query.trim();
  const match = (k: SourceKind) => !q || KIND_META[k].label.includes(q) || (isWidget(k) ? WIDGET_INFO[k].short.includes(q) : MEDIA_INFO[k as MediaKind].includes(q));
  const selected = pick ?? null;
  return (
    <div className="h-full min-h-0 flex">
      <div className="flex-1 min-w-0 overflow-y-auto p-4 space-y-4">
        {groups.map((g) => {
          const kinds = (g.kinds as SourceKind[]).filter(match);
          if (!kinds.length) return null;
          return <Group key={g.id} title={g.title} kinds={kinds} selected={selected} usage={usage} onPick={onPick} onAdd={onAdd} />;
        })}
      </div>
      <aside className="w-[340px] shrink-0 border-l border-line bg-surface overflow-y-auto">
        {selected ? <Detail kind={selected} usage={usage.get(selected)} onAdd={onAdd} /> : <div className="h-full flex items-center justify-center p-6 text-center text-caption text-text-tertiary">카드를 고르면 설명과 미리보기가 여기에 보여요.</div>}
      </aside>
    </div>
  );
}

function Group({ title, kinds, selected, usage, onPick, onAdd }: { title: string; kinds: SourceKind[]; selected: SourceKind | null; usage: Map<SourceKind, string[]>; onPick: (k: SourceKind) => void; onAdd: (k: SourceKind) => void }) {
  const [open, setOpen] = useState(true);
  return (
    <section>
      <button onClick={() => setOpen((v) => !v)} className="h-8 flex items-center gap-1.5 text-body font-bold text-text">
        <ChevronDown size={15} className={`text-text-tertiary transition-transform ${open ? '' : '-rotate-90'}`} /> {title}
        <span className="text-caption font-medium text-text-tertiary">{kinds.length}</span>
      </button>
      {open && (
        <div className="mt-1 grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
          {kinds.map((k) => (
            <button
              key={k}
              data-testid={`card-${k}`}
              onClick={() => onPick(k)}
              onDoubleClick={() => onAdd(k)}
              className={`group text-left rounded-card border bg-surface overflow-hidden transition-colors ${selected === k ? 'border-brand ring-1 ring-brand' : 'border-line hover:border-line-control'}`}
            >
              <Thumb kind={k} />
              <div className="px-3 py-2.5 flex items-start gap-2">
                <SrcIcon kind={k} size={22} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-body font-bold text-text truncate">{KIND_META[k].label}</span>
                    {usage.get(k) && <Tag tone="success">사용 중</Tag>}
                  </div>
                  <div className="text-micro text-text-tertiary truncate">{isWidget(k) ? WIDGET_INFO[k].short : MEDIA_INFO[k as MediaKind]}</div>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/** 카드 위 작은 미리보기 (16:9 검은 화면에 실제 위젯 모양) */
function Thumb({ kind, big }: { kind: SourceKind; big?: boolean }) {
  const [x, y, w, h] = KIND_META[kind].defaultRect;
  // 작은 칸에서 잘 보이게 위젯을 가운데에 크게 놓는다
  const scale = Math.min(0.86 / w, 0.86 / h, 2.4);
  const fw = Math.min(1, w * scale);
  const fh = Math.min(1, h * scale);
  const full = w >= 0.99 && h >= 0.99;
  const r = full ? { x: 0, y: 0, w: 1, h: 1 } : { x: (1 - fw) / 2, y: (1 - fh) / 2, w: fw, h: fh };
  void x;
  void y;
  return (
    <div className={`relative w-full aspect-video bg-[radial-gradient(circle_at_30%_20%,#1c2433,#0b0d12)] overflow-hidden ${big ? 'rounded-card' : ''}`} style={{ containerType: 'size' }}>
      <div className="absolute pointer-events-none" style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}>
        {isWidget(kind) ? <WidgetView kind={kind} /> : <SourceView src={makeSource(kind)} />}
      </div>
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
          {widget && <Tag tone="brand">투네이션 위젯</Tag>}
        </div>
        <p className="mt-2 text-body text-text-secondary leading-relaxed">{widget ? WIDGET_INFO[kind].description : MEDIA_INFO[kind as MediaKind]}</p>
      </div>
      {widget && (
        <p className="rounded-control bg-brand-tint border border-brand-tint-line px-3 py-2 text-caption text-text-secondary">
          로그인한 계정의 위젯이 자동으로 연결돼요. 위젯 주소를 붙여 넣지 않아도 돼요.
        </p>
      )}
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
            <SBtn variant="ghost" onClick={() => openUrl(WIDGET_INFO[kind as WidgetKind].web)}>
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
