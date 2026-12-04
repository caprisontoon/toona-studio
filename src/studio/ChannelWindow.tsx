// 오디오 채널 설정 창 (믹서 채널 이름·⚙): 이름 · 장치(또는 프로그램) · 볼륨 · 음소거 · 필터 · 삭제.
// 장치 고르기(ChannelDeviceSelect)는 설정 › 오디오에서도 같이 쓴다.
import { SlidersHorizontal, Trash2 } from 'lucide-react';
import { useStore } from '../state/store';
import { Toggle } from '../components/ui';
import { RangeField, SBtn, inputCls } from './parts';
import { ChildWindow } from './Window';
import { useDevices } from './engine';
import type { DeviceKind } from './engineSpec';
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
      height={520}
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
      </div>
    </ChildWindow>
  );
}
