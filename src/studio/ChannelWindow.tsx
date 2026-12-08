// 오디오 채널 설정 창 (믹서 채널 이름·⚙): 이름 · 장치(또는 프로그램) · 볼륨 · 음소거 · 고급(모니터링·싱크·녹화 트랙) · 필터 · 삭제.
// 장치 고르기(ChannelDeviceSelect)는 설정 › 오디오에서도 같이 쓴다.
import { SlidersHorizontal, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { Toggle } from '../components/ui';
import { RangeField, SBtn, Seg, inputCls } from './parts';
import { ChildWindow } from './Window';
import { useDevices } from './engine';
import { SYNC_MAX, SYNC_MIN, clampSync, defaultMonitor, type DeviceKind, type MonitorMode } from './engineSpec';
import { CHANNEL_META, openFilters, removeChannel, studioStore, updateChannel, type AudioChannel } from './store';

/** 채널 종류 → 이 PC 장치 목록 종류 */
const LIST_KIND: Partial<Record<AudioChannel['kind'], DeviceKind>> = { mic: 'audio_in', input: 'audio_in', desktop: 'audio_out', output: 'audio_out', app: 'audio_app' };

/** 엔진이 없을 때(웹 화면) 보이는 예시 목록 */
const SAMPLE: Partial<Record<AudioChannel['kind'], string[]>> = {
  mic: ['USB 마이크 (Yeti)', '헤드셋 마이크 (USB Audio)', '마이크 배열 (Realtek)'],
  input: ['USB 마이크 (Yeti)', '오디오 인터페이스 (Focusrite)', '캡처보드 (Elgato)'],
  desktop: ['스피커 (Realtek)', '헤드셋 (USB Audio)', 'HDMI 출력'],
  output: ['스피커 (Realtek)', '헤드셋 (USB Audio)', 'HDMI 출력'],
  app: ['League of Legends', 'Spotify', 'Chrome'],
};

export function ChannelDeviceSelect({ c, className = '' }: { c: AudioChannel; className?: string }) {
  const listKind = LIST_KIND[c.kind] ?? null;
  const list = useDevices(listKind);
  if (!listKind) return <span className={`${inputCls} flex items-center text-text-tertiary ${className}`}>{c.device}</span>;
  // 기본 장치는 마이크·데스크톱 소리·추가 장치에만 (프로그램 소리는 꼭 하나 골라야 함)
  const hasDefault = c.kind !== 'app';
  if (list) {
    const value = c.deviceId ?? (hasDefault ? 'default' : '');
    const missing = value && value !== 'default' && !list.some((x) => x.value === value);
    return (
      <select
        aria-label={`${c.name} 장치`}
        value={value}
        onChange={(e) => {
          const v = e.target.value;
          updateChannel(c.id, { deviceId: v || undefined, device: v === 'default' ? '기본 장치' : !v ? CHANNEL_META[c.kind].device : (list.find((x) => x.value === v)?.label ?? v) });
        }}
        className={`${inputCls} ${className}`}
      >
        {hasDefault ? <option value="default">기본 장치</option> : <option value="">프로그램을 골라 주세요</option>}
        {missing && <option value={value}>{c.device} (지금 없음)</option>}
        {list.map((d) => (
          <option key={d.value} value={d.value}>
            {d.label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <select aria-label={`${c.name} 장치`} value={c.device} onChange={(e) => updateChannel(c.id, { device: e.target.value })} className={`${inputCls} ${className}`}>
      {Array.from(new Set([c.device, ...(SAMPLE[c.kind] ?? [])])).map((d) => (
        <option key={d} value={d}>
          {d}
        </option>
      ))}
    </select>
  );
}

export function ChannelWindow({ id }: { id: string }) {
  const c = useStore(studioStore, (s) => s.mixer.find((x) => x.id === id));
  const close = () => studioStore.set({ channelEditor: null });
  if (!c) return null;
  const fixed = c.kind === 'mic' || c.kind === 'desktop';
  const meta = CHANNEL_META[c.kind];
  return (
    <ChildWindow
      testId="channel-window"
      title={`${c.name} 설정`}
      onClose={close}
      width={560}
      height={700}
      footer={
        <>
          {!fixed && (
            <SBtn variant="ghost" onClick={() => removeChannel(c.id)} className="text-danger-text">
              <Trash2 size={14} /> 삭제
            </SBtn>
          )}
          <span className="flex-1" />
          {c.kind !== 'alert' && (
            <SBtn
              variant="secondary"
              onClick={() => {
                close();
                openFilters({ target: 'audio', id: c.id });
              }}
            >
              <SlidersHorizontal size={14} /> 필터{c.filters?.length ? ` (${c.filters.length})` : ''}…
            </SBtn>
          )}
          <SBtn variant="primary" onClick={close}>
            닫기
          </SBtn>
        </>
      }
    >
      <div className="p-5 space-y-4">
        <p className="text-caption text-text-tertiary">
          {meta.label} — {meta.desc}
        </p>
        <label className="block">
          <span className="block text-caption text-text-secondary mb-1">이름</span>
          <input aria-label="이름" value={c.name} onChange={(e) => updateChannel(c.id, { name: e.target.value })} className={inputCls} />
        </label>
        <div>
          <span className="block text-caption text-text-secondary mb-1">{c.kind === 'app' ? '소리를 가져올 프로그램' : c.kind === 'alert' ? '대상' : '장치'}</span>
          <ChannelDeviceSelect c={c} className="w-full" />
          {c.kind === 'app' && <span className="block mt-1 text-micro text-text-tertiary">프로그램을 켠 뒤 이 창을 다시 열면 목록에 보여요. 윈도우 10 (2004) 이상에서 돼요.</span>}
          {c.kind === 'alert' && <span className="block mt-1 text-micro text-text-tertiary">편집 화면의 모든 투네이션 위젯·텍스트 소리 크기를 함께 바꿔요.</span>}
        </div>
        <RangeField label="볼륨" value={c.volume} min={0} max={100} unit="%" onChange={(v) => updateChannel(c.id, { volume: v })} />
        <div className="flex items-center gap-3">
          <span className="flex-1 text-body text-text">음소거</span>
          <Toggle on={c.muted} onChange={(v) => updateChannel(c.id, { muted: v })} label="음소거" />
        </div>
        <AdvancedAudio c={c} />
      </div>
    </ChildWindow>
  );
}

/** 고급 오디오: 모니터링 · 싱크 맞추기 · 녹화 트랙 */
function AdvancedAudio({ c }: { c: AudioChannel }) {
  const trackSplit = useStore(studioStore, (s) => s.record.trackSplit);
  const monitor = c.monitor ?? defaultMonitor(c.kind);
  const loop = monitor !== 'off' && (c.kind === 'desktop' || c.kind === 'output');
  const tracks = c.tracks ?? [];
  const toggleTrack = (t: number) => updateChannel(c.id, { tracks: tracks.includes(t) ? tracks.filter((x) => x !== t) : [...tracks, t].sort() });
  return (
    <div className="pt-3 mt-1 border-t border-line space-y-4">
      <div className="text-caption font-bold text-text-secondary">고급</div>
      <div>
        <span className="block text-caption text-text-secondary mb-1">모니터링 (내 스피커·헤드셋으로 듣기)</span>
        <Seg<MonitorMode>
          label="모니터링"
          value={monitor}
          options={[
            ['off', '끄기'],
            ['monitor', '듣기만'],
            ['both', '듣고 방송에도'],
          ]}
          onChange={(m) => updateChannel(c.id, { monitor: m })}
        />
        <span className="block mt-1 text-micro text-text-tertiary">듣기만: 나만 듣고 방송에는 안 나가요. 듣고 방송에도: 나도 듣고 시청자에게도 나가요.</span>
        {loop && <span className="block mt-1 text-micro text-warning-text">스피커 소리를 다시 스피커로 들으면 소리가 겹치거나 울릴 수 있어요. 헤드셋을 쓸 때만 켜세요.</span>}
      </div>
      <div>
        <span className="block text-caption text-text-secondary mb-1">싱크 맞추기</span>
        <SyncBox value={c.syncMs ?? 0} onChange={(v) => updateChannel(c.id, { syncMs: v || undefined })} />
        <span className="block mt-1 text-micro text-text-tertiary">
          입 모양보다 소리가 빠르면 늦춰요(+). 캡처보드·블루투스처럼 소리가 늦게 오면 빨리(−). {SYNC_MIN}~{SYNC_MAX.toLocaleString()}ms
        </span>
      </div>
      <div>
        <span className="block text-caption text-text-secondary mb-1">녹화 트랙</span>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="녹화 트랙">
          <span className="h-8 px-3 rounded-control border border-brand bg-brand-tint text-caption font-semibold text-link flex items-center" title="1번 트랙에는 모든 소리가 늘 들어가요">1 전체</span>
          {[2, 3, 4, 5, 6].map((t) => (
            <button
              key={t}
              aria-pressed={tracks.includes(t)}
              onClick={() => toggleTrack(t)}
              className={`h-8 w-10 rounded-control border text-caption font-semibold ${tracks.includes(t) ? 'border-brand bg-brand text-white' : 'border-line-control text-text-secondary hover:bg-surface-raised'}`}
            >
              {t}
            </button>
          ))}
        </div>
        <span className="block mt-1 text-micro text-text-tertiary">
          {trackSplit
            ? '녹화 파일에 이 채널 소리를 고른 트랙에 따로 담아요. 편집할 때 마이크·게임 소리를 따로 다룰 수 있어요.'
            : '설정 › 출력 › [트랙 나누기]를 켜면 녹화할 때 쓰여요.'}
        </span>
      </div>
    </div>
  );
}

function SyncBox({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const v = clampSync(Number(text));
    onChange(v);
    setText(String(v));
  };
  return (
    <span className="relative block w-40">
      <input
        aria-label="싱크 맞추기"
        inputMode="numeric"
        value={text}
        onChange={(e) => setText(e.target.value.replace(/[^\d-]/g, ''))}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        className={`${inputCls} pr-10 font-num`}
      />
      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-caption text-text-tertiary">ms</span>
    </span>
  );
}
