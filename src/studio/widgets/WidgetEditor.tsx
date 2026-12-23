// 위젯 설정 창 (스트림랩스 WidgetLayout과 같은 배치):
// 위쪽 미리보기(250px) / 왼쪽 메뉴(탭) / 오른쪽 설정 항목 / 아래 [웹에서 관리] [변경 되돌리기] … [닫기]
// 바꾼 값은 바로 적용된다(스트림랩스처럼 저장 버튼 없음). 서버 규칙(widgetApis.ts)이 있는 위젯은 로그인한 투네이션 계정에 자동 저장되고(widgetSync.ts), 없는 위젯은 이 PC에 저장한다.
import { ExternalLink, Plus, RefreshCw, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { openUrl } from '../../platform';
import { useStore } from '../../state/store';
import { Toggle } from '../../components/primitives';
import { RangeField, SBtn, Seg, Tag, inputCls } from '../parts';
import { WidgetView, ZoomFrame } from '../SourceView';
import { ChildWindow } from '../Window';
import { KIND_META, activeScene, addSource, setWidgetOption, studioStore, updateSource, type WidgetKind, type WidgetOptions } from '../store';
import { ACCOUNT_ONLY_KEYS, PC_ONLY_OPTIONS, PRESET_TABS, WEB_ONLY, WIDGET_INFO, WIDGET_TABS, type Field } from './catalog';
import { fireAlertTest, fireTest } from '../testWidgets';
import { DraftNumber } from '../../components/ui';
import { statusOf, syncStore, widgetWebUrl } from './widgetSync';
import { widgetSync } from './widgetSyncInit';
import { WEB_VALUE, WIDGET_API } from '../../api/widgetApis';
import { api } from '../../state/app';
import { isChearKind } from '../../api/chear';

/** 설정 창이 열려 있는 동안 계정 설정을 다시 받는 간격 */
const REFRESH_MS = 3000;

export function WidgetEditor({ kind }: { kind: WidgetKind }) {
  const options = useStore(studioStore, (s) => s.widgetSettings[kind]);
  // 계정과 연결된 위젯은 방송 화면에 투네이션 위젯 페이지가 그대로 뜬다 → 계정에 짝이 없는 칸은 바꿔도 소용없으니 숨긴다
  const linked = useStore(syncStore, (s) => statusOf(s, kind).state !== 'local');
  const tabs = useMemo(() => {
    if (!linked) return WIDGET_TABS[kind].map((t) => ({ ...t, fields: t.fields.filter((f) => !ACCOUNT_ONLY_KEYS.includes(f.key)) }));
    const works = (f: Field) => f.type === 'note' || !!WIDGET_API[kind]?.keys.includes(f.key);
    const hidden = PC_ONLY_OPTIONS[kind] ?? {};
    const trim = (f: Field): Field => ('options' in f && hidden[f.key] ? { ...f, options: f.options.filter(([v]) => v !== hidden[f.key]) } : f);
    return WIDGET_TABS[kind].map((t) => ({ ...t, fields: t.fields.filter(works).map(trim) })).filter((t) => t.fields.some((f) => f.type !== 'note'));
  }, [kind, linked]);
  const [tab, setTab] = useState(tabs[0]?.id ?? 'source');
  // [변경 되돌리기]: 이 창에서 직접 바꾼 칸의 바꾸기 전 값. 웹에서 들어온 값은 되돌리지 않는다.
  // 프리셋·그룹을 옮기면 비운다 (이전 프리셋의 값이 다른 프리셋에 들어가지 않게)
  const target = useStore(syncStore, (s) => (kind === 'toonAlert' ? `${s.groups.find((g) => g.active)?.idx ?? ''}/${s.preset}` : ''));
  const [undo, setUndo] = useState<{ target: string; values: WidgetOptions }>({ target, values: {} });
  const before = undo.target === target ? undo.values : {};
  const changed = Object.keys(before).some((k) => before[k] !== options[k]);
  const edit = (key: string, v: string | number | boolean) => {
    if (key === 'presetOn' && !v && isLastPreset()) return api.toast('프리셋은 하나 이상 켜 두어야 해요.', 'error');
    if (!(key in before)) setUndo({ target, values: { ...before, [key]: options[key] } });
    setWidgetOption(kind, key, v);
  };
  const revert = () => {
    studioStore.set((s) => ({ widgetSettings: { ...s.widgetSettings, [kind]: { ...s.widgetSettings[kind], ...before } } }));
    setUndo({ target, values: {} });
  };
  const close = () => studioStore.set({ widgetEditor: null });
  const current = tabs.find((t) => t.id === tab) ?? tabs[0];
  // 크리에이터 페이지에서 바꾼 값이 있을 수 있어 창을 열 때 계정 설정을 다시 받는다
  // 열려 있는 동안에도 몇 초마다 받아, 웹에서 바꾸면 바로 따라 바뀐다 (설정 변경을 알려 주는 신호를 스튜디오 연결로는 받지 못한다)
  useEffect(() => {
    widgetSync.reload(kind);
    const t = setInterval(() => widgetSync.refresh(kind), REFRESH_MS);
    return () => clearInterval(t);
  }, [kind]);
  return (
    <ChildWindow
      testId="widget-editor"
      title={`${KIND_META[kind].label} 설정`}
      onClose={close}
      width={960}
      height={700}
      footer={
        <>
          <SBtn variant="ghost" onClick={() => openUrl(widgetWebUrl(WIDGET_INFO[kind].web))}>
            <ExternalLink size={14} /> 웹에서 관리
          </SBtn>
          {changed && (
            <SBtn variant="ghost" onClick={revert}>
              <RotateCcw size={14} /> 변경 되돌리기
            </SBtn>
          )}
          <SyncNote kind={kind} />
          <SBtn variant="primary" onClick={close}>
            닫기
          </SBtn>
        </>
      }
    >
      <div className="h-full flex flex-col">
        <Preview kind={kind} options={options} />
        {isChearKind(kind) && <ChearNotice kind={kind} />}
        <div className="flex-1 min-h-0 flex border-t border-line">
          <nav aria-label="위젯 설정 메뉴" className="w-[220px] shrink-0 border-r border-line bg-surface py-2">
            {tabs.map((t) => (
              <button
                key={t.id}
                aria-current={t.id === tab ? 'page' : undefined}
                onClick={() => setTab(t.id)}
                className={`w-full h-10 px-4 text-left text-body ${t.id === tab ? 'bg-surface-raised font-bold text-text shadow-[inset_-2px_0_0_rgb(var(--brand))]' : 'text-text-secondary hover:bg-surface-raised/60 hover:text-text'}`}
              >
                {t.label}
              </button>
            ))}
            <button
              aria-current={tab === 'source' ? 'page' : undefined}
              onClick={() => setTab('source')}
              className={`w-full h-10 px-4 text-left text-body ${tab === 'source' ? 'bg-surface-raised font-bold text-text shadow-[inset_-2px_0_0_rgb(var(--brand))]' : 'text-text-secondary hover:bg-surface-raised/60 hover:text-text'}`}
            >
              소스 위치·크기
            </button>
          </nav>
          <div className="flex-1 min-w-0 overflow-y-auto p-5">
            {tab === 'source' ? (
              <>
                <SourceSection kind={kind} />
                {!tabs.length && <WebOnlyNote kind={kind} />}
              </>
            ) : (
              <div className="max-w-[560px] space-y-4">
                {kind === 'toonAlert' && tab === tabs[0].id && <PresetGroupField />}
                {kind === 'toonAlert' && PRESET_TABS.includes(tab) && <PresetPicker />}
                {current.fields.map((f) => (
                  <FieldRow key={f.key} f={f} value={options[f.key]} onChange={(v) => edit(f.key, v)} />
                ))}
                {linked && <p className="text-caption text-text-tertiary">위 미리보기는 예시 그림이에요. 방송 화면에는 투네이션 위젯이 그대로 떠서 이미지·소리까지 계정 설정대로 나와요.</p>}
                {tab === tabs[0].id && <WebOnlyNote kind={kind} />}
              </div>
            )}
          </div>
        </div>
      </div>
    </ChildWindow>
  );
}

/** 치어 위젯: 계정을 연결해야 방송 화면에 나온다 */
export function ChearNotice({ kind }: { kind: WidgetKind }) {
  const chear = useStore(studioStore, (s) => s.chear);
  const text = chear.state !== 'ready' ? '치어 계정을 연결하면 방송 화면에 나와요.' : kind === 'chearChat' && chear.chatOff ? '치어 스튜디오에서 외부 위젯이 꺼져 있어 채팅창이 비어 보여요.' : null;
  if (!text) return null;
  return (
    <div data-testid="chear-notice" className="shrink-0 flex items-center gap-3 border-t border-warning-line bg-warning-tint px-4 py-2 text-caption text-text-secondary">
      <span className="flex-1">{text}</span>
      <SBtn size="sm" onClick={() => studioStore.set({ widgetEditor: null, addSource: null, settingsTab: 'chear' })}>
        치어 연동
      </SBtn>
    </div>
  );
}

/** 스튜디오에 없는 설정은 어디서 하는지 */
function WebOnlyNote({ kind }: { kind: WidgetKind }) {
  const text = WEB_ONLY[kind];
  return text ? <p className="max-w-[560px] mt-4 text-caption text-text-tertiary bg-surface-sunken rounded-control px-3 py-2">{text}</p> : null;
}

/** 통합 알림창: 쓸 프리셋 그룹 고르기 (계정에 그룹이 둘 이상일 때) */
function PresetGroupField() {
  const groups = useStore(syncStore, (s) => s.groups);
  const state = useStore(syncStore, (s) => statusOf(s, 'toonAlert').state);
  if (groups.length < 2) return null;
  return (
    <label className="block">
      <span className="block text-caption text-text-secondary mb-1">프리셋 그룹</span>
      <select aria-label="프리셋 그룹" value={groups.find((g) => g.active)?.idx ?? ''} disabled={state !== 'synced'} onChange={(e) => widgetSync.switchGroup(Number(e.target.value))} className={inputCls}>
        {groups.map((g) => (
          <option key={g.idx} value={g.idx} translate="no">
            {g.name}
          </option>
        ))}
      </select>
      <span className="block mt-1 text-micro text-text-tertiary">바꾸면 방송 중인 알림도 바로 이 그룹의 모양으로 나와요.</span>
    </label>
  );
}

/** 켜진 프리셋이 지금 고른 것 하나뿐인지 (모두 끄면 서버가 저장을 받지 않는다) */
const isLastPreset = () => {
  const { presets, preset } = syncStore.get();
  return !presets.some((p) => p.on && p.id !== preset);
};

/** 통합 알림창: 고칠 프리셋 고르기 (후원 금액마다 다른 알림). 추가·삭제는 웹에서 */
function PresetPicker() {
  const presets = useStore(syncStore, (s) => s.presets);
  const preset = useStore(syncStore, (s) => s.preset);
  const state = useStore(syncStore, (s) => statusOf(s, 'toonAlert').state);
  if (!presets.length) return null;
  return (
    <div>
      <span className="block text-caption text-text-secondary mb-1">프리셋</span>
      <div role="radiogroup" aria-label="프리셋" className="max-h-[164px] overflow-y-auto rounded-control border border-line divide-y divide-line">
        {presets.map((p) => (
          <button
            key={p.id}
            role="radio"
            aria-checked={p.id === preset}
            disabled={p.id !== preset && state !== 'synced' && state !== 'readonly'}
            onClick={() => widgetSync.selectPreset(p.id)}
            className={`w-full h-10 px-3 flex items-center gap-2 text-left text-body ${p.id === preset ? 'bg-brand-tint font-bold text-text' : 'text-text-secondary hover:bg-surface-raised'}`}
          >
            <span className="w-6 font-num">{p.no}</span>
            <span className="flex-1">{p.exact ? <>{p.min.toLocaleString()}캐시</> : <>{p.min.toLocaleString()}캐시 이상</>}</span>
            {!p.on && <Tag tone="muted">꺼짐</Tag>}
          </button>
        ))}
      </div>
      <span className="block mt-1 text-micro text-text-tertiary">후원 금액에 맞는 프리셋이 떠요. 고른 프리셋의 설정이 아래에 나와요.</span>
    </div>
  );
}

/** [테스트 알림]으로 바로 모습이 바뀌는 위젯 (후원이 들어오면 반응하는 위젯) */
const TEST_KINDS: WidgetKind[] = ['toonAlert', 'toonRecent', 'toonEvent', 'toonRank', 'toonTotal', 'toonGoal', 'toonMini'];

/** 위쪽 미리보기: 실제 모양으로, 작은 위젯은 확대해서 */
function Preview({ kind, options }: { kind: WidgetKind; options: WidgetOptions }) {
  const [x, y, w, h] = KIND_META[kind].defaultRect;
  return (
    <div className="h-[250px] shrink-0 relative bg-surface-sunken flex items-center justify-center">
      <div className="relative h-[226px] aspect-video bg-[radial-gradient(circle_at_30%_20%,#1c2433,#0b0d12)] rounded-[4px] overflow-hidden">
        <ZoomFrame rect={{ x, y, w, h }} fill={0.8} max={3}>
          <WidgetView kind={kind} options={options} />
        </ZoomFrame>
      </div>
      {TEST_KINDS.includes(kind) && (
        <SBtn size="sm" variant="secondary" className="absolute right-3 bottom-3" onClick={() => (kind === 'toonAlert' ? void fireAlertTest() : fireTest('text'))}>
          테스트 알림
        </SBtn>
      )}
    </div>
  );
}

function FieldRow({ f, value, onChange }: { f: Field; value: string | number | boolean | undefined; onChange: (v: string | number | boolean) => void }) {
  if (f.type === 'note') return <p className="text-caption text-text-tertiary bg-surface-sunken rounded-control px-3 py-2">{f.text}</p>;
  if (f.type === 'range') return <RangeField label={f.label} value={Number(value ?? f.min)} min={f.min} max={f.max} step={f.step} unit={f.unit} onChange={onChange} />;
  if (f.type === 'toggle')
    return (
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <div className="text-body font-semibold text-text">{f.label}</div>
          {f.desc && <div className="text-micro text-text-tertiary">{f.desc}</div>}
        </div>
        <Toggle on={!!value} onChange={onChange} label={f.label} />
      </div>
    );
  return (
    <label className="block">
      <span className="block text-caption text-text-secondary mb-1">{f.label}</span>
      {f.type === 'seg' ? (
        <Seg label={f.label} value={String(value ?? f.options[0][0])} options={f.options} onChange={onChange} />
      ) : f.type === 'select' ? (
        <select aria-label={f.label} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className={inputCls}>
          {value === WEB_VALUE && (
            <option value={WEB_VALUE} disabled>
              웹에서 정한 값
            </option>
          )}
          {f.options.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      ) : f.type === 'color' ? (
        <span className="flex items-center gap-2">
          <input type="color" aria-label={f.label} value={String(value ?? '#ffffff').slice(0, 7)} onChange={(e) => onChange(e.target.value)} className="w-10 h-9 rounded-control border border-line bg-surface-raised p-1" />
          <input aria-label={`${f.label} 값`} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className={`${inputCls} font-num w-32`} />
        </span>
      ) : f.type === 'number' ? (
        <span className="relative block">
          <input inputMode="numeric" aria-label={f.label} value={Number(value ?? 0).toLocaleString()} onChange={(e) => onChange(Number(e.target.value.replace(/[^\d]/g, '')) || 0)} className={`${inputCls} pr-20 font-num font-semibold`} />
          {f.unit && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-caption text-text-tertiary">{f.unit}</span>}
        </span>
      ) : (
        <>
          <input aria-label={f.label} value={String(value ?? '')} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} className={inputCls} />
          {f.hint && <span className="block mt-1 text-micro text-text-tertiary">{f.hint}</span>}
        </>
      )}
    </label>
  );
}

/** 지금 장면에서 이 위젯 소스의 위치·크기 (스트림랩스 '브라우저 소스 설정' 자리) */
function SourceSection({ kind }: { kind: WidgetKind }) {
  const scene = useStore(studioStore, (s) => activeScene(s));
  const selected = useStore(studioStore, (s) => s.selectedSourceId);
  const src = scene.sources.find((x) => x.id === selected && x.kind === kind) ?? scene.sources.find((x) => x.kind === kind);
  if (!src)
    return (
      <div className="max-w-[560px] space-y-3">
        <p className="text-body text-text-secondary">「{scene.name}」 장면에 이 위젯이 없어요.</p>
        <SBtn variant="primary" onClick={() => addSource(kind)}>
          <Plus size={14} /> 지금 장면에 추가
        </SBtn>
      </div>
    );
  return (
    <div className="max-w-[560px] space-y-4">
      <p className="text-caption text-text-tertiary">「{scene.name}」 장면의 「{src.name}」 소스</p>
      <label className="block">
        <span className="block text-caption text-text-secondary mb-1">소스 이름</span>
        <input aria-label="소스 이름" value={src.name} onChange={(e) => updateSource(src.id, { name: e.target.value })} className={inputCls} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        {(
          [
            ['X', 'x', 1920],
            ['Y', 'y', 1080],
            ['너비', 'w', 1920],
            ['높이', 'h', 1080],
          ] as const
        ).map(([l, k, base]) => (
          <label key={k} className="block">
            <span className="block text-caption text-text-secondary mb-1">{l} (px)</span>
            <DraftNumber aria-label={l} disabled={src.locked} min={k === 'w' || k === 'h' ? 8 : -base} max={base * 2} value={Math.round(src[k] * base)} onCommit={(v) => updateSource(src.id, { [k]: v / base })} className={`${inputCls} font-num`} />
          </label>
        ))}
      </div>
      {src.locked && <p className="text-micro text-text-tertiary">잠긴 소스는 위치를 바꿀 수 없어요.</p>}
    </div>
  );
}

/** 설정 창 아래: 이 위젯 설정이 어디에 저장되는지 (계정 동기화 상태) */
function SyncNote({ kind }: { kind: WidgetKind }) {
  const st = useStore(syncStore, (s) => statusOf(s, kind));
  // 스튜디오에 설정 칸이 없는 위젯(위치·크기만)은 저장할 설정이 없다
  if (!WIDGET_TABS[kind].length) return <span className="flex-1" />;
  const body = {
    local: (
      <>
        <Tag tone="muted" className="mr-1.5">이 PC에 저장</Tag>
        {isChearKind(kind) ? '방송 화면의 치어 채팅창에 바로 반영돼요.' : '투네이션에 로그인하면 계정 설정과 맞춰져요.'}
      </>
    ),
    loading: (
      <>
        <Tag tone="muted" className="mr-1.5">받는 중</Tag>
        투네이션 계정의 설정을 받고 있어요.
      </>
    ),
    synced: (
      <>
        <Tag tone="success" className="mr-1.5">계정과 동기화됨</Tag>
        {st.partial ? '계정 설정에 없는 값을 고른 칸은 이 PC에만 저장돼요.' : '바꾼 값은 투네이션 계정에 바로 저장돼요.'}
      </>
    ),
    readonly: (
      <>
        <Tag tone="muted" className="mr-1.5">계정에서 받기만</Tag>
        운영 서버에는 아직 저장하지 않아요. 바꾼 값은 이 PC에만 있어요.
      </>
    ),
    saving: (
      <>
        <Tag tone="brand" className="mr-1.5">저장 중</Tag>
        투네이션 계정에 저장하고 있어요.
      </>
    ),
    error: (
      <>
        <Tag tone="danger" className="mr-1.5">저장 못 함</Tag>
        <span className="mr-1.5">{st.error ?? '투네이션 계정과 맞추지 못했어요.'}</span>
        <button className="font-semibold text-link inline-flex items-center gap-1" onClick={() => (st.failed === 'load' ? widgetSync.reload(kind) : widgetSync.retry(kind))}>
          <RefreshCw size={11} /> 다시 시도
        </button>
      </>
    ),
  }[st.state];
  return (
    <span data-testid="widget-sync-note" data-state={st.state} className="flex-1 min-w-0 text-micro text-text-tertiary">
      {body}
    </span>
  );
}
