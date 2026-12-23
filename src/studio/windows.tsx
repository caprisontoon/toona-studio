// 편집기에서 여는 안쪽 창들: 소스 추가(스트림랩스 Source Showcase) · 소스 속성 · 라이브 하기 · 방송 종료 확인
import { Radio, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '../state/store';
import { api } from '../state/app';
import { DraftNumber, Toggle } from '../components/ui';
import { SBtn, Seg, Tag, inputCls, RangeField } from './parts';
import { SourceView } from './SourceView';
import { ChildWindow } from './Window';
import { SearchBox, Showcase } from './widgets/Showcase';
import { startStream, stopStream } from './agent';
import { hasEngine, useDevices, useEngineNotice } from './engine';
import { targetKeys, updateTarget } from './streamKey';
import { goLiveCheck, planTarget, planTargets, targetLabel } from './streamTargets';
import { requestDualOutput } from './modes';
import { desktop } from '../platform';
import { KIND_META, activeScene, makeSource, addSource, bitrateRange, canNestScene, findSource, isWidget, openFilters, openSettings, resLabel, streamReady, studioStore, updateSource, type SourceKind, type StreamSettings } from './store';

// ------------------------------------------------------------------ 소스 추가

export function AddSourceWindow({ tab, pick }: { tab: 'media' | 'widgets'; pick: SourceKind | null }) {
  const [q, setQ] = useState('');
  const scene = useStore(studioStore, (s) => activeScene(s).name);
  const close = () => studioStore.set({ addSource: null });
  const set = (patch: Partial<{ tab: 'media' | 'widgets'; pick: SourceKind | null }>) => studioStore.set((s) => ({ addSource: { tab, pick, ...s.addSource, ...patch } }));
  const add = (k: SourceKind) => {
    const src = addSource(k);
    studioStore.set({ addSource: null, selectedSourceId: src.id, ...(isWidget(k) ? { widgetEditor: k } : { sourceEditor: src.id }) });
  };
  const tabBtn = (id: 'media' | 'widgets', label: string) => (
    <button key={id} role="tab" aria-selected={tab === id} onClick={() => set({ tab: id, pick: null })} className={`h-11 px-1 text-body font-semibold border-b-2 -mb-px ${tab === id ? 'border-brand text-text' : 'border-transparent text-text-secondary hover:text-text'}`}>
      {label}
    </button>
  );
  return (
    <ChildWindow
      testId="add-source"
      title={`소스 추가 · 「${scene}」 장면`}
      onClose={close}
      width={1080}
      height={720}
      footer={
        <>
          <span className="flex-1 text-caption text-text-tertiary">카드를 두 번 누르면 바로 추가돼요.</span>
          <SBtn variant="ghost" onClick={close}>
            닫기
          </SBtn>
          <SBtn variant="primary" disabled={!pick} onClick={() => pick && add(pick)}>
            소스 추가
          </SBtn>
        </>
      }
    >
      <div className="h-full flex flex-col">
        <div role="tablist" className="shrink-0 flex items-center gap-6 px-4 border-b border-line">
          {tabBtn('media', '일반 소스')}
          {tabBtn('widgets', '위젯')}
          <span className="flex-1" />
          <SearchBox value={q} onChange={setQ} />
        </div>
        <div className="flex-1 min-h-0">
          <Showcase tab={tab} pick={pick} onPick={(k) => set({ pick: k })} onAdd={add} query={q} />
        </div>
      </div>
    </ChildWindow>
  );
}

// ------------------------------------------------------------------ 소스 속성 (일반 소스)

const CAPTURE: Partial<Record<SourceKind, { label: string; options: string[] }>> = {
  game: { label: '캡처할 게임', options: ['League of Legends', 'VALORANT', 'MapleStory', '전체 화면 게임 자동'] },
  display: { label: '캡처할 모니터', options: ['모니터 1 · 2560×1440', '모니터 2 · 1920×1080'] },
  window: { label: '캡처할 창', options: ['Chrome', 'Discord', '카카오톡', 'Spotify'] },
  webcam: { label: '카메라', options: ['HD Webcam C920', 'OBS 가상 카메라', '내장 카메라'] },
  image: { label: '이미지 파일', options: ['대기화면.png', '배경.jpg', '로고.png'] },
  media: { label: '동영상·음악 파일', options: ['대기 영상.mp4', '오프닝.mp4', '배경 음악.mp3'] },
};

export function SourceEditor({ id }: { id: string }) {
  const src = useStore(studioStore, (s) => findSource(id, s));
  const close = () => studioStore.set({ sourceEditor: null });
  // 방송 엔진이 있으면 이 PC의 실제 장치·창·모니터 목록 (훅이므로 아래 return보다 먼저)
  const deviceKind = src && (src.kind === 'game' || src.kind === 'display' || src.kind === 'window' || src.kind === 'webcam') ? src.kind : null;
  const real = useDevices(deviceKind);
  if (!src) return null;
  const o = src.options ?? {};
  const setOpt = (k: string, v: string | number | boolean) => updateSource(src.id, { options: { ...o, [k]: v } });
  const cap = CAPTURE[src.kind];
  const capValue = String(o.target ?? KIND_META[src.kind].desc);
  return (
    <ChildWindow testId="source-editor" title={`${src.name} 속성`} onClose={close} width={760} height={600} footer={
        <>
          <span className="flex-1 text-caption text-text-tertiary">바꾼 값은 바로 적용돼요.</span>
          {src.kind !== 'scene' && (
            <SBtn
              variant="secondary"
              onClick={() => {
                close();
                openFilters({ target: 'source', id: src.id });
              }}
            >
              필터{src.filters?.length ? ` (${src.filters.length})` : ''}…
            </SBtn>
          )}
          <SBtn variant="primary" onClick={close}>
            닫기
          </SBtn>
        </>
      }>
      <div className="h-full flex flex-col">
        <div className="h-[220px] shrink-0 bg-surface-sunken flex items-center justify-center">
          <div className="relative h-[196px] aspect-video rounded-[4px] overflow-hidden bg-black" style={{ containerType: 'size' }}>
            <div className="absolute inset-0">
              <SourceView src={{ ...src, options: { ...o } }} />
            </div>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4 border-t border-line">
          <label className="block">
            <span className="block text-caption text-text-secondary mb-1">소스 이름</span>
            <input aria-label="소스 이름" value={src.name} onChange={(e) => updateSource(src.id, { name: e.target.value })} onBlur={(e) => !e.target.value.trim() && updateSource(src.id, { name: makeSource(src.kind).name })} className={inputCls} />
          </label>
          {cap && (src.kind === 'image' || src.kind === 'media') && hasEngine && (
            <div>
              <span className="block text-caption text-text-secondary mb-1">{cap.label}</span>
              <div className="flex items-center gap-2">
                <span className={`${inputCls} flex-1 flex items-center truncate`}>{String(o.file ?? '') || '고른 파일이 없어요'}</span>
                <SBtn
                  variant="secondary"
                  onClick={() =>
                    void (src.kind === 'media' ? desktop?.engine.pickMedia() : desktop?.engine.pickImage())?.then((file) => {
                      if (file) updateSource(src.id, { options: { ...o, file, target: file.split(/[\\/]/).pop() ?? file } });
                    })
                  }
                >
                  파일 고르기
                </SBtn>
              </div>
            </div>
          )}
          {cap && real && (
            <label className="block">
              <span className="block text-caption text-text-secondary mb-1">{cap.label}</span>
              <select
                aria-label={cap.label}
                value={String(o.device ?? '')}
                onChange={(e) => updateSource(src.id, { options: { ...o, device: e.target.value, target: real.find((x) => x.value === e.target.value)?.label ?? '' } })}
                className={inputCls}
              >
                <option value="">{src.kind === 'game' ? '전체 화면 게임 자동' : '고르세요'}</option>
                {real.filter((x) => x.value !== 'any_fullscreen').map((x) => (
                  <option key={x.value} value={x.value}>
                    {x.label}
                  </option>
                ))}
              </select>
              {real.length === 0 && <span className="block mt-1 text-micro text-text-tertiary">찾은 항목이 없어요. 장치를 연결하거나 프로그램을 켠 뒤 창을 다시 열어 주세요.</span>}
            </label>
          )}
          {cap && !real && !((src.kind === 'image' || src.kind === 'media') && hasEngine) && (
            <label className="block">
              <span className="block text-caption text-text-secondary mb-1">{cap.label}</span>
              <select aria-label={cap.label} value={capValue} onChange={(e) => setOpt('target', e.target.value)} className={inputCls}>
                {Array.from(new Set([capValue, ...cap.options])).map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
              <span className="block mt-1 text-micro text-text-tertiary">{hasEngine ? '방송 엔진이 켜지면 이 PC의 실제 게임·창·장치가 보여요.' : '목록은 예시예요. 설치형 프로그램에서는 이 PC의 실제 게임·창·장치가 보여요.'}</span>
            </label>
          )}
          {src.kind === 'text' && (
            <>
              <label className="block">
                <span className="block text-caption text-text-secondary mb-1">문구</span>
                <textarea aria-label="문구" rows={2} value={String(o.text ?? '')} onChange={(e) => setOpt('text', e.target.value)} className={`${inputCls} h-auto py-2`} />
              </label>
              <RangeField label="글자 크기" value={Number(o.fontSize ?? 44)} min={16} max={120} unit="px" onChange={(v) => setOpt('fontSize', v)} />
              <label className="flex items-center gap-2">
                <span className="text-caption text-text-secondary">글자 색</span>
                <input type="color" aria-label="글자 색" value={String(o.color ?? '#ffffff')} onChange={(e) => setOpt('color', e.target.value)} className="w-10 h-8 rounded-control border border-line bg-surface-raised p-1" />
              </label>
            </>
          )}
          {src.kind === 'media' && (
            <div className="space-y-2">
              <Check label="반복 재생" desc="끝나면 처음부터 다시 틀어요" on={o.loop !== false} onChange={(v) => setOpt('loop', v)} />
              <Check label="보일 때마다 처음부터" desc="장면을 바꿔 다시 보이면 처음부터 틀어요" on={o.restart !== false} onChange={(v) => setOpt('restart', v)} />
              <p className="text-micro text-text-tertiary">파일의 소리는 방송에 같이 나가요. 소리 크기는 파일 자체 크기를 따라요.</p>
            </div>
          )}
          {src.kind === 'scene' && <NestedScenePicker id={src.id} value={typeof o.scene === 'string' ? o.scene : ''} name={src.name} onChange={(scene, name) => updateSource(src.id, { options: { ...o, scene }, name })} />}
          {src.kind === 'color' && (
            <label className="flex items-center gap-3">
              <span className="text-caption text-text-secondary">색</span>
              <input type="color" aria-label="색" value={typeof o.color === 'string' ? o.color : '#1f2937'} onChange={(e) => setOpt('color', e.target.value)} className="w-12 h-9 rounded-control border border-line bg-surface-raised p-1" />
              <span className="font-num text-caption text-text-tertiary">{String(o.color ?? '')}</span>
            </label>
          )}
          {src.kind === 'browser' && (
            <>
              <label className="block">
                <span className="block text-caption text-text-secondary mb-1">웹페이지 주소</span>
                <input aria-label="웹페이지 주소" value={String(o.url ?? '')} onChange={(e) => setOpt('url', e.target.value)} className={inputCls} placeholder="https://" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                {(['width', 'height'] as const).map((k) => (
                  <label key={k} className="block">
                    <span className="block text-caption text-text-secondary mb-1">{k === 'width' ? '너비' : '높이'} (px)</span>
                    <DraftNumber aria-label={k === 'width' ? '너비' : '높이'} min={8} max={7680} value={Number(o[k] ?? 0)} onCommit={(v) => setOpt(k, v)} className={`${inputCls} font-num`} />
                  </label>
                ))}
              </div>
              <p className="text-micro text-text-tertiary">투네이션 위젯은 브라우저 소스 대신 [위젯]에서 추가하면 주소 없이 자동으로 연결돼요.</p>
            </>
          )}
        </div>
      </div>
    </ChildWindow>
  );
}

// ------------------------------------------------------------------ 라이브 하기 / 방송 종료

export function GoLiveWindow() {
  const live = useStore(studioStore, (s) => s.live);
  const close = () => studioStore.set({ goLiveOpen: false });
  if (live.state === 'live') return <StopConfirm onClose={close} />;
  return <GoLive onClose={close} />;
}

function GoLive({ onClose }: { onClose: () => void }) {
  const engineNotice = useEngineNotice();
  const s = useStore(studioStore, (x) => x.stream);
  const dual = useStore(studioStore, (x) => x.dualOutput);
  const keys = useStore(targetKeys, (k) => k);
  // 시작 전 검사: 막을 것(block)과 알릴 것(warnings) (streamTargets.ts goLiveCheck)
  const check = goLiveCheck(planTargets(s.targets, keys, dual).start, { dual, bitrate: s.bitrate, encoder: s.encoder });
  const ready = streamReady(s) && !check.block;
  const [lo, hi] = bitrateRange(s);
  const set = (patch: Partial<StreamSettings>) => studioStore.set((x) => ({ stream: { ...x.stream, ...patch } }));
  const go = () => {
    if (!startStream()) return;
    onClose();
    if (!hasEngine) api.toast('방송을 시작했어요 (웹 화면: 흉내만 내요. 실제 송출은 설치형 프로그램에서 돼요)');
  };
  return (
    <ChildWindow
      testId="golive-window"
      title="라이브 하기"
      onClose={onClose}
      width={640}
      height={680}
      footer={
        <>
          <span className="flex-1" />
          <SBtn variant="ghost" onClick={onClose}>
            취소
          </SBtn>
          <SBtn variant="live" disabled={!ready} onClick={go} data-testid="golive-confirm">
            <Radio size={14} /> 방송 시작
          </SBtn>
        </>
      }
    >
      <div className="h-full overflow-y-auto p-5 space-y-5">
        {engineNotice && (
          <div className="flex items-start gap-2 rounded-control border border-warning-line bg-warning-tint px-3 py-2 text-caption text-text-secondary">
            <TriangleAlert size={15} className="shrink-0 mt-0.5 text-warning" />
            {engineNotice}
          </div>
        )}
        <section className="space-y-3">
          <h3 className="text-body font-bold text-text">방송 정보</h3>
          <label className="block">
            <span className="block text-caption text-text-secondary mb-1">방송 제목</span>
            <input aria-label="방송 제목" value={s.title} onChange={(e) => set({ title: e.target.value })} placeholder="오늘의 방송 제목" className={inputCls} />
          </label>
          <div className="flex items-center gap-3">
            <span className="text-caption text-text-secondary w-16">공개 범위</span>
            <Seg label="공개 범위" value={s.privacy} options={[['public', '공개'], ['unlisted', '일부 공개'], ['private', '비공개']]} onChange={(privacy) => set({ privacy })} />
          </div>
        </section>
        <section className="space-y-2">
          <h3 className="text-body font-bold text-text">송출</h3>
          <dl className="grid grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-2 text-body">
            <dt className="text-text-secondary">방송 플랫폼</dt>
            <dd className="text-text">{s.platform === 'youtube' ? '유튜브' : s.platform === 'chear' ? '치어' : '직접 입력 (RTMP)'}</dd>
            <dd />
            <dt className="text-text-secondary">스트림 키</dt>
            <dd>{streamReady(s) ? <Tag tone="success">{s.platform === 'chear' ? '치어 계정에서 자동' : s.key.trim() ? '입력됨' : '저장된 키'}</Tag> : <Tag tone="danger">없음</Tag>}</dd>
            <dd>
              <SBtn size="sm" onClick={() => openSettings('stream')}>
                {ready ? '바꾸기' : '입력하기'}
              </SBtn>
            </dd>
            <dt className="text-text-secondary">화질</dt>
            <dd className="text-text font-num">
              {resLabel(s)} {s.fps}fps · {s.bitrate.toLocaleString()}kbps {(s.bitrate < lo || s.bitrate > hi) && <span className="text-warning-text text-caption">(권장 범위 밖)</span>}
            </dd>
            <dd>
              <SBtn size="sm" onClick={() => openSettings('output')}>
                바꾸기
              </SBtn>
            </dd>
          </dl>
        </section>
        <GoLiveTargets dual={dual} />
        {check.warnings.map((w) => (
          <div key={w} data-testid="golive-warning" className="flex items-start gap-2 rounded-control border border-warning-line bg-warning-tint px-3 py-2 text-caption text-text-secondary">
            <TriangleAlert size={15} className="shrink-0 mt-0.5 text-warning" />
            <span className="flex-1">{w}</span>
          </div>
        ))}
        {check.block && (
          <div data-testid="golive-block" className="flex items-start gap-2 rounded-control border border-danger-line bg-danger-tint px-3 py-2 text-caption text-danger-text">
            <TriangleAlert size={15} className="shrink-0 mt-0.5" />
            <div className="flex-1">
              <p>{check.block}</p>
              {dual && (
                <div className="mt-2 flex gap-2">
                  <SBtn size="sm" onClick={() => openSettings('stream')}>
                    함께 송출 설정
                  </SBtn>
                  <SBtn size="sm" onClick={() => requestDualOutput(false)}>
                    가로/세로 모드 끄기
                  </SBtn>
                </div>
              )}
            </div>
          </div>
        )}
        {!streamReady(s) && <p className="text-caption text-danger">{s.platform === 'chear' ? '설정 › 송출에서 치어 계정을 연결해야 방송을 시작할 수 있어요.' : '방송 플랫폼의 스트림 키를 넣어야 방송을 시작할 수 있어요.'}</p>}
      </div>
    </ChildWindow>
  );
}

/** 라이브 하기 창의 함께 송출 목록: [방송 시작]과 같이 시작할 곳을 켜고 끈다 (나머지는 다중 송출 기능 창에서 따로 시작) */
function GoLiveTargets({ dual }: { dual: boolean }) {
  const targets = useStore(studioStore, (x) => x.stream.targets);
  const keys = useStore(targetKeys, (k) => k);
  const vres = useStore(studioStore, (x) => x.stream.verticalResolution);
  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-body font-bold text-text">함께 송출</h3>
        <SBtn size="sm" onClick={() => openSettings('stream')}>
          {targets.length ? '설정' : '추가하기'}
        </SBtn>
      </div>
      {targets.length === 0 ? (
        <p className="text-caption text-text-tertiary">다른 플랫폼이나 세로 화면(쇼츠)도 같이 보내려면 설정 › 송출 › 함께 송출에 추가하세요.</p>
      ) : (
        <>
          <ul className="space-y-1.5">
            {targets.map((t, i) => {
              const name = targetLabel(t, i);
              const together = t.enabled && t.syncStart;
              const r = planTarget(t, i, keys, dual);
              const why = 'reason' in r ? r.reason : null;
              return (
                <li key={t.id} className="flex items-center gap-3 text-body">
                  <Toggle size="sm" label={`${name} 같이 시작`} on={together} onChange={(on) => updateTarget(t.id, on ? { enabled: true, syncStart: true } : { syncStart: false })} />
                  <span className="flex-1 min-w-0 truncate text-text" translate="no">
                    {name}
                  </span>
                  {t.protocol !== 'rtmp' && <Tag tone="muted">{t.protocol.toUpperCase()}</Tag>}
                  <Tag tone="muted">{t.canvas === 'vertical' ? `세로 ${vres.replace('x', '×')}` : '가로'}</Tag>
                  {together ? why ? <span className="text-caption text-danger-text">{why}</span> : <Tag tone="success">같이 시작</Tag> : <span className="text-caption text-text-tertiary">{t.enabled ? '나중에 따로' : '꺼짐'}</span>}
                </li>
              );
            })}
          </ul>
          <p className="text-caption text-text-tertiary">방송 중에도 편집기의 [다중 송출] 기능 창에서 곳마다 따로 시작하고 멈출 수 있어요.</p>
        </>
      )}
    </section>
  );
}

function StopConfirm({ onClose }: { onClose: () => void }) {
  const count = useStore(studioStore, (s) => Object.values(s.targetStatus).filter((t) => t.state !== 'off').length);
  return (
    <ChildWindow
      testId="stop-window"
      title="방송 종료"
      onClose={onClose}
      width={420}
      height={220}
      footer={
        <>
          <span className="flex-1" />
          <SBtn variant="ghost" onClick={onClose}>
            계속 방송
          </SBtn>
          <SBtn
            variant="danger"
            onClick={() => {
              stopStream();
              onClose();
            }}
            data-testid="stop-confirm"
          >
            방송 종료
          </SBtn>
        </>
      }
    >
      <div className="p-5 text-body text-text">{count > 1 ? `지금 나가는 ${count}곳을 모두 멈출까요? 시청자 화면에서 방송이 바로 끝나요. 한 곳만 멈추려면 [다중 송출] 기능 창을 쓰세요.` : '방송을 끝낼까요? 시청자 화면에서 방송이 바로 끝나요.'}</div>
    </ChildWindow>
  );
}

/** 방송 중에 프로그램 창을 닫으려 할 때 */
export function ConfirmCloseWindow({ onClose, onQuit }: { onClose: () => void; onQuit: () => void }) {
  return (
    <ChildWindow
      testId="confirm-close"
      title="방송 중이에요"
      onClose={onClose}
      width={440}
      height={230}
      footer={
        <>
          <span className="flex-1" />
          <SBtn variant="ghost" onClick={onClose}>
            취소
          </SBtn>
          <SBtn variant="danger" onClick={onQuit}>
            방송 끝내고 닫기
          </SBtn>
        </>
      }
    >
      <div className="p-5 text-body text-text">프로그램을 닫으면 방송이 끝나요. 방송을 끝내고 닫을까요?</div>
    </ChildWindow>
  );
}

function Check({ label, desc, on, onChange }: { label: string; desc?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex-1">
        <span className="block text-body text-text">{label}</span>
        {desc && <span className="block text-micro text-text-tertiary">{desc}</span>}
      </span>
      <Toggle on={on} onChange={onChange} label={label} />
    </div>
  );
}

/** 장면 소스: 넣을 장면 고르기 (자기 장면·서로 넣는 장면은 고를 수 없음) */
function NestedScenePicker({ id, value, name, onChange }: { id: string; value: string; name: string; onChange: (scene: string, name: string) => void }) {
  const scenes = useStore(studioStore, (s) => s.scenes);
  const host = scenes.find((sc) => sc.sources.some((x) => x.id === id))?.id ?? '';
  const prev = scenes.find((x) => x.id === value)?.name;
  return (
    <label className="block">
      <span className="block text-caption text-text-secondary mb-1">넣을 장면</span>
      <select
        aria-label="넣을 장면"
        value={value}
        onChange={(e) => {
          const next = scenes.find((x) => x.id === e.target.value);
          // 이름을 따로 바꾸지 않았으면 장면 이름을 따라간다
          onChange(e.target.value, next && (!prev || name === prev || name === '장면') ? next.name : name);
        }}
        className={inputCls}
      >
        {!value && <option value="">장면을 골라 주세요</option>}
        {scenes.map((sc) => {
          const ok = canNestScene(scenes, host, sc.id);
          return (
            <option key={sc.id} value={sc.id} disabled={!ok && sc.id !== value}>
              {sc.name}
              {sc.id === host ? ' (지금 장면)' : !ok ? ' (이 장면을 이미 넣고 있음)' : ''}
            </option>
          );
        })}
      </select>
      <span className="block mt-1 text-micro text-text-tertiary">넣은 장면을 고치면 이 장면에도 바로 반영돼요. 장면끼리 서로 넣을 수는 없어요.</span>
    </label>
  );
}
