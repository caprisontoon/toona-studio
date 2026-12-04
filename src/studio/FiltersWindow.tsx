// 필터 창: 소스(화면 필터) 또는 믹서 채널(소리 필터)에 OBS 필터를 걸고 값을 바꾼다.
// 왼쪽: 필터 목록(켜기/끄기·순서·삭제·추가) / 오른쪽: 미리보기(화면 필터) + 고른 필터의 값.
import { ArrowDown, ArrowUp, Eye, EyeOff, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '../state/store';
import { SBtn, inputCls, RangeField } from './parts';
import { SourceView } from './SourceView';
import { ChildWindow } from './Window';
import { engineStore, hasEngine } from './engine';
import { AUDIO_FILTERS, FILTER_META, VIDEO_FILTERS, cssFilterOf, filterName, hexToObsColor, obsColorToHex, obsFilterSettings, type FilterField, type FilterType, type FilterValue, type SourceFilter } from './filters';
import { addFilter, findSource, moveFilter, removeFilter, studioStore, targetFilters, updateFilter, type FilterTarget } from './store';

export function FiltersWindow({ target }: { target: FilterTarget }) {
  const filters = useStore(studioStore, (s) => targetFilters(target, s));
  const src = useStore(studioStore, (s) => (target.target === 'source' ? findSource(target.id, s) : undefined));
  const channel = useStore(studioStore, (s) => (target.target === 'audio' ? s.mixer.find((c) => c.id === target.id) : undefined));
  const realPreview = useStore(engineStore, (e) => e.status.state === 'ready' && e.preview === 'engine');
  const [selId, setSelId] = useState<string | null>(filters[0]?.id ?? null);
  const [menuOpen, setMenuOpen] = useState(false);
  const close = () => studioStore.set({ filterEditor: null });
  const audio = target.target === 'audio';
  const name = src?.name ?? channel?.name;
  if (!name) return null;
  const sel = filters.find((f) => f.id === selId) ?? filters[0];
  const kinds = audio ? AUDIO_FILTERS : VIDEO_FILTERS;
  const add = (t: FilterType) => {
    setMenuOpen(false);
    setSelId(addFilter(target, t).id);
  };

  return (
    <ChildWindow
      testId="filters-window"
      title={`${name} 필터`}
      onClose={close}
      width={900}
      height={audio ? 560 : 640}
      footer={
        <>
          <span className="flex-1 text-caption text-text-tertiary">바꾼 값은 바로 적용돼요. 필터는 목록 위에서부터 차례로 걸려요.</span>
          <SBtn variant="primary" onClick={close}>
            닫기
          </SBtn>
        </>
      }
    >
      <div className="h-full flex">
        {/* 왼쪽: 목록 */}
        <aside className="w-[260px] shrink-0 flex flex-col border-r border-line bg-surface">
          <ul aria-label="필터 목록" className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
            {filters.map((f) => (
              <li key={f.id}>
                <div
                  role="button"
                  tabIndex={0}
                  aria-selected={f.id === sel?.id}
                  onClick={() => setSelId(f.id)}
                  onKeyDown={(e) => e.key === 'Enter' && setSelId(f.id)}
                  className={`h-9 pl-2 pr-1 flex items-center gap-2 rounded-control cursor-pointer ${f.id === sel?.id ? 'bg-brand-tint text-text' : 'hover:bg-surface-raised text-text-secondary'}`}
                >
                  <button
                    aria-label={f.enabled ? `${filterName(f)} 끄기` : `${filterName(f)} 켜기`}
                    aria-pressed={f.enabled}
                    onClick={(e) => {
                      e.stopPropagation();
                      updateFilter(target, f.id, { enabled: !f.enabled });
                    }}
                    className="w-6 h-6 rounded-tag flex items-center justify-center hover:bg-surface-raised"
                  >
                    {f.enabled ? <Eye size={14} /> : <EyeOff size={14} className="text-text-tertiary" />}
                  </button>
                  <span className={`flex-1 truncate text-body ${f.enabled ? 'font-semibold' : 'text-text-tertiary line-through'}`}>{filterName(f)}</span>
                </div>
              </li>
            ))}
          </ul>
          <div className="relative shrink-0 p-2 border-t border-line-subtle flex items-center gap-1">
            {/* 필터 종류 메뉴: 안쪽 창 위에 뜨도록 창 안에 그린다 */}
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-10" onPointerDown={() => setMenuOpen(false)} />
                <div role="menu" aria-label="필터 종류" className="absolute left-2 bottom-full mb-1 z-20 w-72 py-1 rounded-card bg-surface border border-line shadow-float">
                  {kinds.map((k) => (
                    <button key={k} role="menuitem" onClick={() => add(k)} className="w-full px-3 py-2 text-left hover:bg-surface-raised">
                      <div className="text-body font-semibold text-text">{FILTER_META[k].label}</div>
                      <div className="text-micro text-text-tertiary">{FILTER_META[k].desc}</div>
                    </button>
                  ))}
                </div>
              </>
            )}
            <SBtn size="sm" variant="secondary" onClick={() => setMenuOpen((v) => !v)} aria-haspopup="menu" aria-expanded={menuOpen}>
              <Plus size={14} /> 필터 추가
            </SBtn>
            <span className="flex-1" />
            <IconBtn label="위로" disabled={!sel || filters[0]?.id === sel.id} onClick={() => sel && moveFilter(target, sel.id, -1)}>
              <ArrowUp size={14} />
            </IconBtn>
            <IconBtn label="아래로" disabled={!sel || filters[filters.length - 1]?.id === sel.id} onClick={() => sel && moveFilter(target, sel.id, 1)}>
              <ArrowDown size={14} />
            </IconBtn>
            <IconBtn label="필터 삭제" disabled={!sel} onClick={() => sel && removeFilter(target, sel.id)}>
              <Trash2 size={14} />
            </IconBtn>
          </div>
        </aside>

        {/* 오른쪽: 미리보기 + 값 */}
        <section className="flex-1 min-w-0 flex flex-col">
          {src && (
            <div className="h-[220px] shrink-0 bg-surface-sunken flex flex-col items-center justify-center gap-1.5 border-b border-line">
              <div className="relative h-[180px] aspect-video rounded-[4px] overflow-hidden bg-[repeating-conic-gradient(#2a2d33_0_25%,#1c1e22_0_50%)] bg-[length:16px_16px]" style={{ containerType: 'size' }}>
                <div className="absolute inset-0" style={{ filter: cssFilterOf(filters) }}>
                  <SourceView src={src} />
                </div>
              </div>
              <span className="text-micro text-text-tertiary">
                {realPreview ? '크로마키 같은 필터는 편집기의 실제 화면에서 바로 확인할 수 있어요.' : hasEngine ? '색 보정만 여기서 비슷하게 보여요. 크로마키 등은 실제 화면(설정 › 비디오 › 미리보기)에서 보여요.' : '색 보정만 비슷하게 보여요. 크로마키 등은 설치형 프로그램의 실제 화면에서 보여요.'}
              </span>
            </div>
          )}
          <div className="flex-1 min-h-0 overflow-y-auto p-5">
            {sel ? (
              <FilterFields target={target} f={sel} />
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center gap-3">
                <SlidersHorizontal size={28} className="text-text-tertiary" />
                <p className="text-body text-text-secondary">아직 필터가 없어요.</p>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {(audio ? (['noiseSuppress', 'noiseGate', 'compressor'] as FilterType[]) : (['chromaKey', 'colorCorrection'] as FilterType[])).map((k) => (
                    <SBtn key={k} size="sm" onClick={() => add(k)}>
                      <Plus size={13} /> {FILTER_META[k].label}
                    </SBtn>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </ChildWindow>
  );
}

function IconBtn({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button aria-label={label} title={label} disabled={disabled} onClick={onClick} className="w-7 h-7 rounded-control flex items-center justify-center text-text-secondary hover:text-text hover:bg-surface-raised disabled:opacity-30 disabled:hover:bg-transparent">
      {children}
    </button>
  );
}

function FilterFields({ target, f }: { target: FilterTarget; f: SourceFilter }) {
  const meta = FILTER_META[f.type];
  const s = obsFilterSettings(f);
  const set = (key: string, v: FilterValue) => updateFilter(target, f.id, { settings: { [key]: v } });
  return (
    <div className="space-y-4 max-w-[520px]">
      <div>
        <div className="text-body font-bold text-text">{meta.label}</div>
        <div className="text-caption text-text-tertiary">{meta.desc}</div>
      </div>
      <label className="block">
        <span className="block text-caption text-text-secondary mb-1">필터 이름</span>
        <input aria-label="필터 이름" value={f.name ?? ''} placeholder={meta.label} onChange={(e) => updateFilter(target, f.id, { name: e.target.value })} className={inputCls} />
      </label>
      {meta.fields
        .filter((fd) => !fd.when || fd.when(s))
        .map((fd) => (
          <Field key={fd.key} fd={fd} value={s[fd.key]} onChange={(v) => set(fd.key, v)} />
        ))}
      <SBtn size="sm" variant="ghost" onClick={() => updateFilter(target, f.id, { settings: { ...meta.defaults } })}>
        기본값으로
      </SBtn>
    </div>
  );
}

function Field({ fd, value, onChange }: { fd: FilterField; value: FilterValue | undefined; onChange: (v: FilterValue) => void }) {
  if (fd.kind === 'select')
    return (
      <label className="block">
        <span className="block text-caption text-text-secondary mb-1">{fd.label}</span>
        <select aria-label={fd.label} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className={inputCls}>
          {fd.options!.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
    );
  if (fd.kind === 'color')
    return (
      <label className="flex items-center gap-2">
        <span className="text-caption text-text-secondary">{fd.label}</span>
        <input type="color" aria-label={fd.label} value={obsColorToHex(value)} onChange={(e) => onChange(hexToObsColor(e.target.value))} className="w-10 h-8 rounded-control border border-line bg-surface-raised p-1" />
      </label>
    );
  const k = fd.scale ?? 1;
  const v = Number(value ?? 0);
  const step = (fd.step ?? 1) * k;
  return (
    <div>
      <RangeField label={fd.label} value={Number((v * k).toFixed(step < 1 ? 2 : 0))} min={(fd.min ?? 0) * k} max={(fd.max ?? 100) * k} step={step} unit={fd.unit} onChange={(x) => onChange(x / k)} />
      {fd.hint && <span className="block mt-0.5 text-micro text-text-tertiary">{fd.hint}</span>}
    </div>
  );
}
