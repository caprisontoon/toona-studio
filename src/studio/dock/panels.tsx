// 기능 창 목록 (OBS '독'과 같은 것). 편집기에서 리모컨 위젯처럼 추가·닫기·옮기기·크기 조절을 한다 (TileCanvas.tsx).
// 장면·소스·믹서는 원래 있던 칸(editor/Panels.tsx), 미리보기는 editor/Display.tsx, 나머지 넷은 이 파일에서 만든다.
import { ArrowRight, Circle, Play, Gauge, ListVideo, Monitor, MonitorUp, Radio, Save, SlidersHorizontal, Square, Clapperboard, Volume2, Webcam, Columns2, Settings, Layers, type LucideIcon } from 'lucide-react';
import { useMemo, useRef, type ReactNode } from 'react';
import { useStore } from '../../state/store';
import { useNow } from '../../lib/hooks';
import { DisplayArea } from '../editor/Display';
import { HeadBtn, MixerPanel, Panel, ScenesPanel, SourcesPanel } from '../editor/Panels';
import { DROPPED_WARN, startAll, startOutputs, stopAllTargets, stopOutputs } from '../agent';
import { engineStore, hasEngine, saveReplay, toggleRecording, toggleReplay, toggleVirtualCam } from '../engine';
import { SBtn } from '../parts';
import { openSettings, setTransition, studioStore, transition } from '../store';
import { requestStudioMode } from '../modes';
import { targetLabel } from '../streamTargets';
import { TRANSITION_META, TRANSITION_TYPES, type TransitionType } from '../transitions';
import type { PanelId } from './presets';
import { DraftNumber } from '../../components/ui';

export interface PanelMeta {
  title: string;
  desc: string;
  icon: LucideIcon;
  /** 줄일 수 있는 가장 작은 크기 (CSS 픽셀) */
  min: { w: number; h: number };
  render: () => ReactNode;
}

export const PANELS: Record<PanelId, PanelMeta> = {
  display: { title: '미리보기', desc: '방송 화면 (가로/세로 · 스튜디오 모드)', icon: Monitor, min: { w: 320, h: 200 }, render: () => <DisplayPanel /> },
  scenes: { title: '장면', desc: '장면 목록 · 장면 컬렉션', icon: Layers, min: { w: 180, h: 120 }, render: () => <ScenesPanel /> },
  sources: { title: '소스', desc: '지금 장면의 소스', icon: ListVideo, min: { w: 180, h: 120 }, render: () => <SourcesPanel /> },
  mixer: { title: '오디오 믹서', desc: '소리 크기 · 음소거', icon: Volume2, min: { w: 200, h: 120 }, render: () => <MixerPanel /> },
  transitions: { title: '장면 전환', desc: '전환 효과 · 걸리는 시간', icon: Clapperboard, min: { w: 170, h: 120 }, render: () => <TransitionsPanel /> },
  controls: { title: '제어', desc: '라이브 · 녹화 · 리플레이 · 가상 카메라', icon: SlidersHorizontal, min: { w: 170, h: 150 }, render: () => <ControlsPanel /> },
  stats: { title: '통계', desc: 'CPU · FPS · 비트레이트 · 끊긴 프레임', icon: Gauge, min: { w: 170, h: 120 }, render: () => <StatsPanel /> },
  targets: { title: '다중 송출', desc: '함께 송출 대상과 상태', icon: Radio, min: { w: 180, h: 110 }, render: () => <TargetsPanel /> },
};

// ------------------------------------------------------------------ 미리보기

function DisplayPanel() {
  const res = useStore(studioStore, (s) => s.stream);
  return (
    <Panel title="미리보기" testId="panel-display" actions={<span className="px-1 text-micro font-num text-text-tertiary">{res.resolution.replace('x', '×')} · {res.fps}fps</span>}>
      <div className="flex-1 min-h-0 bg-surface-sunken/40">
        <DisplayArea />
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------------ 장면 전환

function TransitionsPanel() {
  const t = useStore(studioStore, (s) => s.transition);
  const studio = useStore(studioStore, (s) => s.studioMode);
  const busy = useStore(studioStore, (s) => s.tbar !== null);
  const meta = TRANSITION_META[t.type];
  return (
    <Panel
      title="장면 전환"
      testId="panel-transitions"
      actions={
        <HeadBtn label="전환 효과 자세히" onClick={() => studioStore.set({ transitionOpen: true })}>
          <Settings size={14} />
        </HeadBtn>
      }
    >
      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2.5">
        <label className="block">
          <span className="block mb-1 text-micro font-semibold text-text-tertiary">효과</span>
          <select aria-label="전환 효과" value={t.type} onChange={(e) => setTransition({ type: e.target.value as TransitionType })} className="w-full h-8 px-2 rounded-control bg-surface-raised border border-line text-body text-text">
            {TRANSITION_TYPES.map((k) => (
              <option key={k} value={k}>
                {TRANSITION_META[k].label}
              </option>
            ))}
          </select>
        </label>
        {meta.duration && (
          <label className="block">
            <span className="block mb-1 text-micro font-semibold text-text-tertiary">걸리는 시간</span>
            <span className="flex items-center gap-1.5">
              <DraftNumber aria-label="걸리는 시간" min={100} max={3000} step={50} value={t.duration} onCommit={(v) => setTransition({ duration: v })} className="w-full h-8 px-2 rounded-control bg-surface-raised border border-line text-body font-num text-text" />
              <span className="text-caption text-text-tertiary">ms</span>
            </span>
          </label>
        )}
        {studio && (
          <SBtn variant="primary" className="w-full" disabled={busy} onClick={() => transition()}>
            화면 전환 <ArrowRight size={15} />
          </SBtn>
        )}
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------------ 제어

function ControlsPanel() {
  const live = useStore(studioStore, (s) => s.live.state);
  const rec = useStore(studioStore, (s) => !!s.recording);
  const replay = useStore(studioStore, (s) => s.replay);
  const vcam = useStore(studioStore, (s) => s.vcam);
  const studio = useStore(studioStore, (s) => s.studioMode);
  const dual = useStore(studioStore, (s) => s.dualOutput);
  const row = 'w-full justify-start';
  return (
    <Panel title="제어" testId="panel-controls">
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5">
        <SBtn variant={live === 'off' ? 'primary' : 'stop'} className={row} onClick={() => studioStore.set({ goLiveOpen: true })}>
          <Radio size={15} /> {live === 'off' ? '라이브 하기' : live === 'live' ? '방송 관리 · 끝내기' : '연결 중…'}
        </SBtn>
        <SBtn variant={rec ? 'stop' : 'outline'} className={row} onClick={toggleRecording}>
          {rec ? <Square size={14} /> : <Circle size={14} />} {rec ? '녹화 멈추기' : '녹화 시작'}
        </SBtn>
        <div className="flex gap-1.5">
          <SBtn variant={replay === 'live' ? 'secondary' : 'outline'} className="flex-1 justify-start" onClick={toggleReplay} disabled={!hasEngine}>
            <MonitorUp size={14} /> {replay === 'live' ? '리플레이 끄기' : replay === 'off' ? '리플레이 켜기' : '준비 중…'}
          </SBtn>
          <SBtn variant="outline" aria-label="방금 장면 저장" title="방금 장면 저장" onClick={saveReplay} disabled={replay !== 'live'}>
            <Save size={14} />
          </SBtn>
        </div>
        <SBtn variant={vcam === 'live' ? 'secondary' : 'outline'} className={row} onClick={toggleVirtualCam}>
          <Webcam size={14} /> {vcam === 'live' ? '가상 카메라 끄기' : vcam === 'starting' ? '켜는 중…' : '가상 카메라 켜기'}
        </SBtn>
        <SBtn variant={studio ? 'secondary' : 'outline'} className={`${row} ${dual ? 'opacity-45' : ''}`} aria-pressed={studio} aria-disabled={dual || undefined} title={dual ? '가로/세로 모드에서는 쓸 수 없어요' : undefined} onClick={() => requestStudioMode(!studio)}>
          <Columns2 size={14} /> 스튜디오 모드 {studio ? '끄기' : '켜기'}
        </SBtn>
        <SBtn variant="ghost" className={row} onClick={() => openSettings('general')}>
          <Settings size={14} /> 설정
        </SBtn>
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------------ 통계

function StatsPanel() {
  const stats = useStore(studioStore, (s) => s.stats);
  const live = useStore(studioStore, (s) => s.live.state === 'live');
  const since = useStore(studioStore, (s) => (s.live.state === 'live' ? s.live.since : 0));
  const now = useNow();
  const cell = (k: string, v: string, warn = false) => (
    <div className="rounded-control bg-surface-raised px-2 py-1.5">
      <div className="text-micro text-text-tertiary">{k}</div>
      <div className={`text-body font-bold font-num ${warn ? 'text-warning-text' : 'text-text'}`}>{v}</div>
    </div>
  );
  const sec = live ? Math.floor((now - since) / 1000) : 0;
  return (
    <Panel
      title="통계"
      testId="panel-stats"
      actions={
        <HeadBtn label="통계 창 열기" onClick={() => studioStore.set({ statsOpen: true })}>
          <Gauge size={14} />
        </HeadBtn>
      }
    >
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5">
        <div className="grid grid-cols-2 gap-1.5">
          {cell('CPU', live ? `${stats.cpu}%` : '-')}
          {cell('FPS', live ? `${stats.fps}` : '-')}
          {cell('비트레이트', live ? `${stats.kbps.toLocaleString()}` : '-')}
          {cell('끊긴 프레임', live ? `${stats.dropped}` : '-', stats.dropped >= DROPPED_WARN)}
        </div>
        <p className="text-micro text-text-tertiary">{live ? `방송 ${Math.floor(sec / 3600)}:${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')} · ` : '방송을 시작하면 수치가 보여요 · '}끊김 원인은 [통계 창]에서 봐요.</p>
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------------ 다중 송출

const OUT_TEXT = { live: '나가는 중', starting: '연결 중…', reconnecting: '다시 연결 중…', stopping: '끝내는 중…', off: '멈춤' } as const;

/** 출력마다 초당 프레임 (엔진 통계의 보낸 프레임 수 차이로 잰다) */
function useOutputFps() {
  const detail = useStore(engineStore, (e) => e.detail);
  const prev = useRef<Record<string, { total: number; t: number; fps: number }>>({});
  return useMemo(() => {
    const now = Date.now();
    const out: Record<string, { kbps: number; fps: number }> = {};
    for (const o of detail?.outputs ?? []) {
      const p = prev.current[o.id];
      const dt = p ? (now - p.t) / 1000 : 0;
      const fps = p && dt > 0.3 && o.total >= p.total ? Math.round((o.total - p.total) / dt) : (p?.fps ?? 0);
      prev.current[o.id] = { total: o.total, t: now, fps };
      out[o.id] = { kbps: o.kbps, fps };
    }
    return out;
  }, [detail]);
}

const clock = (sec: number) => `${Math.floor(sec / 3600)}:${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

function TargetsPanel() {
  const targets = useStore(studioStore, (s) => s.stream.targets);
  const status = useStore(studioStore, (s) => s.targetStatus);
  const liveState = useStore(studioStore, (s) => s.live.state);
  const rates = useOutputFps();
  const now = useNow();
  const on = (id: string) => (status[id]?.state ?? 'off') !== 'off';
  const anyTargetOn = targets.some((t) => on(t.id));
  const startable = targets.some((t) => t.enabled && !on(t.id)) || !on('main');
  const row = (id: string, name: string, tags: string[], dim: boolean) => {
    const st = status[id];
    const state = st?.state ?? 'off';
    const busy = state === 'stopping' || liveState === 'stopping';
    const r = rates[id];
    const active = state === 'live' || state === 'reconnecting';
    return (
      <div key={id} className={`px-2 py-1.5 rounded-control bg-surface-raised ${dim ? 'opacity-60' : ''}`} data-testid={`out-${id}`}>
        <div className="flex items-center gap-2 text-caption">
          <span
            className={`w-2 h-2 shrink-0 rounded-pill ${state === 'live' ? 'bg-success' : state === 'off' ? (st?.error ? 'bg-danger' : 'bg-line-strong') : 'bg-warning'}`}
            title={OUT_TEXT[state]}
          />
          <span className="flex-1 min-w-0 truncate font-semibold text-text" translate={id === 'main' ? undefined : 'no'}>
            {name}
          </span>
          {tags.map((t) => (
            <span key={t} className="shrink-0 text-micro text-text-tertiary">
              {t}
            </span>
          ))}
          <span className="shrink-0 text-micro text-text-secondary">{OUT_TEXT[state]}</span>
          {state === 'off' ? (
            <button
              type="button"
              aria-label={`${name} 시작`}
              title="시작"
              disabled={busy}
              onClick={() => startOutputs(id === 'main' ? { main: true, targets: [] } : { main: false, targets: [id] })}
              className="w-6 h-6 shrink-0 rounded-control flex items-center justify-center text-text-secondary hover:text-success-text hover:bg-surface disabled:opacity-40"
            >
              <Play size={13} />
            </button>
          ) : (
            <button
              type="button"
              aria-label={`${name} 멈춤`}
              title="멈춤"
              disabled={busy}
              onClick={() => stopOutputs([id])}
              className="w-6 h-6 shrink-0 rounded-control flex items-center justify-center text-text-secondary hover:text-danger-text hover:bg-surface disabled:opacity-40"
            >
              <Square size={12} />
            </button>
          )}
        </div>
        {active && (
          <div className="pl-4 flex flex-wrap gap-x-2 text-micro text-text-tertiary font-num">
            <span>{clock(st?.since ? Math.max(0, Math.floor((now - st.since) / 1000)) : 0)}</span>
            {r && <span>{r.kbps.toLocaleString()} kbps</span>}
            {r && r.fps > 0 && <span>{r.fps} fps</span>}
            {st?.shared && <span title="기본 송출의 압축을 같이 써서 컴퓨터가 덜 바빠요">압축 같이 씀</span>}
          </div>
        )}
        {st?.error && state === 'off' && <div className="pl-4 text-micro text-danger-text">{st.error}</div>}
      </div>
    );
  };
  return (
    <Panel
      title="다중 송출"
      testId="panel-targets"
      actions={
        <>
          <HeadBtn label="모두 시작" onClick={startAll} disabled={!startable || liveState === 'stopping'}>
            <Play size={14} />
          </HeadBtn>
          <HeadBtn label="함께 송출 모두 멈춤" onClick={stopAllTargets} disabled={!anyTargetOn}>
            <Square size={13} />
          </HeadBtn>
          <HeadBtn label="함께 송출 설정" onClick={() => openSettings('stream')}>
            <Settings size={14} />
          </HeadBtn>
        </>
      }
    >
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
        {row('main', '기본 송출', [], false)}
        {targets.map((t, i) => row(t.id, targetLabel(t, i), [...(t.protocol !== 'rtmp' ? [t.protocol.toUpperCase()] : []), t.canvas === 'vertical' ? '세로' : '가로'], !t.enabled && !on(t.id)))}
        {targets.length === 0 && <p className="px-1 py-2 text-caption text-text-tertiary">함께 송출할 곳이 없어요. 설정 › 송출에서 다른 플랫폼을 더하면 한 번에 같이 내보내요.</p>}
      </div>
    </Panel>
  );
}
