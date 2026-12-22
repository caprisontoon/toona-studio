// 창 틀 (스트림랩스 데스크톱 1.22 배치):
// 제목줄(심볼 · 프로그램 이름 · 버전 · 창 버튼) / 위쪽 메뉴(편집기 · 레이아웃 · 위젯 | 가로/세로 · 스튜디오 모드 · 설정 · 계정) /
// 아래 상태 줄(성능 · 알림 문구 | 테스트 위젯 · 가상 카메라 · 리플레이 · 녹화 · 라이브 하기)
import { Bell, Circle, Copy, Gauge, History, MonitorUp, Save, Webcam, LayoutGrid, MonitorSmartphone, Minus, Puzzle, Settings, Square, Video, X, Columns2, UserRound, FlaskConical, Radio, Check, PanelsTopLeft } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import symbol64 from '../../assets/brand/toonation-symbol-64.png';
import { APP_VERSION } from '../../state/data';
import { useData, useNow } from '../../lib/hooks';
import { desktop } from '../../platform';
import { Popover } from '../../components/ui';
import { useStore } from '../../state/store';
import { DROPPED_WARN, stopStream } from '../agent';
import { hasEngine, saveReplay, toggleRecording, toggleReplay, toggleVirtualCam } from '../engine';
import { SBtn } from '../parts';
import { activeScene, openSettings, studioStore, type Page } from '../store';
import { MODE_MESSAGES, outputsBusy, requestDualOutput, requestStudioMode } from '../modes';
import { fireAlertTest, fireTest, TESTS } from '../testWidgets';
import { ProjectorItems, useMonitors } from '../Projector';
import { targetLabel } from '../streamTargets';
import { PANELS } from '../dock/panels';
import { PANEL_IDS, isFixedPanel, presetTiles } from '../dock/presets';
import { closePanel, openPanel } from '../dock/TileCanvas';

export function TitleBar() {
  const [max, setMax] = useState(false);
  useEffect(() => {
    if (!desktop) return;
    void desktop.window.isMaximized().then(setMax);
    return desktop.window.onMaximized(setMax);
  }, []);
  const btn = 'w-[46px] h-full flex items-center justify-center text-text-secondary hover:text-text hover:bg-surface-raised';
  return (
    <div className={`h-[30px] shrink-0 flex items-center bg-canvas border-b border-line ${desktop ? 'app-drag' : ''}`} onDoubleClick={() => desktop?.window.toggleMaximize()}>
      {/* 심볼은 가로로 긴 그림(174×64)이라 높이만 정하고 너비는 비율대로 */}
      <img src={symbol64} alt="" className="h-3 w-auto ml-3 mr-2 select-none" draggable={false} />
      <span className="text-caption text-text-secondary">투네이션 스튜디오 - {APP_VERSION}</span>
      <span className="flex-1" />
      {desktop && (
        <div className="app-no-drag h-full flex">
          <button aria-label="최소화" onClick={() => desktop?.window.minimize()} className={btn}>
            <Minus size={15} />
          </button>
          <button aria-label={max ? '이전 크기로' : '최대화'} onClick={() => desktop?.window.toggleMaximize()} className={btn}>
            {max ? <Copy size={12} /> : <Square size={12} />}
          </button>
          <button aria-label="닫기" onClick={() => desktop?.window.close()} className={`${btn} hover:!bg-danger hover:!text-white`}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

const PAGES: { id: Page; label: string; icon: typeof Video }[] = [
  { id: 'editor', label: '편집기', icon: Video },
  { id: 'layout', label: '레이아웃', icon: LayoutGrid },
  { id: 'widgets', label: '위젯', icon: Puzzle },
];

export function TopNav() {
  const page = useStore(studioStore, (s) => s.page);
  const dual = useStore(studioStore, (s) => s.dualOutput);
  const studio = useStore(studioStore, (s) => s.studioMode);
  // 방송·녹화·리플레이 버퍼·가상 카메라 중에는 가로/세로 모드를 못 바꾼다 (modes.ts)
  const dualLock = useStore(studioStore, (s) => (s.live.state !== 'off' ? MODE_MESSAGES.dualWhileLive : outputsBusy(s) ? MODE_MESSAGES.dualWhileOutput : null));
  const user = useData((d) => (d.session.phase === 'ready' ? d.session.user : undefined));
  return (
    <nav aria-label="메뉴" className="h-11 shrink-0 flex items-center gap-1 px-2 bg-canvas border-b border-line">
      {PAGES.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          aria-current={page === id ? 'page' : undefined}
          onClick={() => studioStore.set({ page: id })}
          className={`h-8 px-3 rounded-control flex items-center gap-2 text-body font-semibold transition-colors ${page === id ? 'text-link' : 'text-text-secondary hover:text-text hover:bg-surface-raised'}`}
        >
          <Icon size={16} /> {label}
        </button>
      ))}
      <span className="flex-1" />
      {/* 두 모드는 동시에 켤 수 없다 (modes.ts, 스트림랩스와 같음) */}
      <NavToggle label="가로/세로 모드" icon={<MonitorSmartphone size={16} />} on={dual} dimmed={!!dualLock} title={dualLock ?? undefined} onChange={(v) => { if (requestDualOutput(v)) studioStore.set({ page: 'editor' }); }} />
      <NavToggle label="스튜디오 모드" icon={<Columns2 size={16} />} on={studio} dimmed={dual} title={dual ? '가로/세로 모드에서는 쓸 수 없어요' : undefined} onChange={(v) => { if (requestStudioMode(v)) studioStore.set({ page: 'editor' }); }} />
      <ProjectorButton />
      <PanelsMenu />
      <span className="w-px h-5 mx-2 bg-line" />
      <button aria-label="설정" title="설정" onClick={() => openSettings('general')} className="w-8 h-8 rounded-control flex items-center justify-center text-text-secondary hover:text-text hover:bg-surface-raised">
        <Settings size={17} />
      </button>
      <button
        aria-label={user ? `계정: ${user.nickname}` : '투네이션 로그인'}
        title={user ? `${user.nickname} · ${user.loginMethod}` : '투네이션 로그인'}
        onClick={() => openSettings('toonation')}
        className={`ml-1 h-8 rounded-pill flex items-center gap-1.5 transition-colors ${user ? 'pl-1 pr-2.5 bg-surface-raised hover:bg-surface-sunken' : 'px-2.5 border border-line-control text-text-secondary hover:text-text'}`}
      >
        <span className={`w-6 h-6 rounded-pill flex items-center justify-center ${user ? 'bg-brand text-white' : ''}`}>
          <UserRound size={14} />
        </span>
        <span className="text-caption font-semibold max-w-[120px] truncate">{user ? user.nickname : '로그인'}</span>
      </button>
    </nav>
  );
}

/** 위쪽 메뉴 [프로젝터]: 방송 화면 / 편집 중인 장면을 창·모니터에 */
function ProjectorButton() {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const monitors = useMonitors(open);
  const scene = useStore(studioStore, (s) => activeScene(s));
  const close = () => setOpen(false);
  return (
    <>
      <button ref={btn} aria-label="프로젝터" title="프로젝터: 방송 화면이나 장면을 다른 모니터·창에 크게 보기" onClick={() => setOpen((v) => !v)} className="h-8 px-2 rounded-control flex items-center gap-1.5 text-caption font-semibold text-text-secondary hover:text-text hover:bg-surface-raised">
        <MonitorUp size={16} /> 프로젝터
      </button>
      <Popover anchor={btn.current} open={open} onClose={close} align="right" className="w-72 py-1">
        <div className="px-3 pt-1 pb-1 text-micro font-bold text-text-tertiary">방송 화면</div>
        <ProjectorItems label="방송 화면" monitors={monitors} onPick={close} />
        <div className="my-1 border-t border-line" />
        <div className="px-3 pt-1 pb-1 text-micro font-bold text-text-tertiary truncate">편집 중인 장면 · {scene.name}</div>
        <ProjectorItems label={scene.name} sceneId={scene.id} monitors={monitors} onPick={close} />
        {!desktop && <p className="px-3 pt-1.5 pb-1 text-micro text-text-tertiary">웹 화면에서는 프로젝터를 띄우지 않아요. 설치형 프로그램에서 방송 엔진 화면을 보여 줘요.</p>}
      </Popover>
    </>
  );
}

/** [기능 창] 메뉴 (OBS '독' 메뉴): 기능 창 켜고 끄기 · 잠그기 · 기본 배치로 */
function PanelsMenu() {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const tiles = useStore(studioStore, (s) => s.panels);
  const locked = useStore(studioStore, (s) => s.panelsLocked);
  const pick = (fn: () => void) => {
    setOpen(false);
    fn();
  };
  const item = 'w-full px-3 py-1.5 flex items-center gap-2 text-left text-body text-text hover:bg-surface-raised disabled:opacity-50 disabled:hover:bg-transparent';
  return (
    <>
      <button ref={btn} aria-label="기능 창" aria-haspopup="menu" aria-expanded={open} title="기능 창: 장면·소스·믹서·제어 같은 창을 켜고 끄고 잠가요" onClick={() => setOpen((v) => !v)} className="h-8 px-2 rounded-control flex items-center gap-1.5 text-caption font-semibold text-text-secondary hover:text-text hover:bg-surface-raised">
        <PanelsTopLeft size={16} /> 기능 창
      </button>
      <Popover anchor={btn.current} open={open} onClose={() => setOpen(false)} align="right" className="w-64 py-1">
        <div role="menu" aria-label="기능 창">
          <button role="menuitemcheckbox" aria-checked={locked} onClick={() => pick(() => studioStore.set({ panelsLocked: !locked }))} className={item}>
            <span className="w-4 shrink-0 text-link">{locked && <Check size={14} />}</span> 기능 창 잠그기
          </button>
          <button role="menuitem" disabled={locked} onClick={() => pick(() => studioStore.set({ panels: presetTiles('default'), placingPanel: null, page: 'editor' }))} className={item}>
            <span className="w-4 shrink-0" /> 기본 배치로
          </button>
          <button role="menuitem" onClick={() => pick(() => studioStore.set({ page: 'layout' }))} className={item}>
            <span className="w-4 shrink-0" /> 배치 모양 고르기…
          </button>
          <div className="my-1 border-t border-line" />
          {PANEL_IDS.map((id) => {
            const on = !!tiles[id];
            const fixed = isFixedPanel(id);
            return (
              <button key={id} role="menuitemcheckbox" aria-checked={on} disabled={fixed || locked} onClick={() => pick(() => (on ? closePanel(id) : openPanel(id)))} className={item}>
                <span className="w-4 shrink-0 text-link">{on && <Check size={14} />}</span> {PANELS[id].title}
              </button>
            );
          })}
          {locked && <p className="px-3 pt-1.5 pb-1 text-micro text-text-tertiary">잠겨 있어요. [기능 창 잠그기]를 다시 누르면 켜고 끌 수 있어요.</p>}
        </div>
      </Popover>
    </>
  );
}

/** dimmed: 지금은 쓸 수 없음 (누르면 이유를 알린다, 스트림랩스 사이드바처럼) */
function NavToggle({ label, icon, on, onChange, dimmed = false, title }: { label: string; icon: ReactNode; on: boolean; onChange: (v: boolean) => void; dimmed?: boolean; title?: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} aria-disabled={dimmed || undefined} title={title ?? label} onClick={() => onChange(!on)} className={`h-8 px-2 rounded-control flex items-center gap-2 text-text-secondary hover:text-text hover:bg-surface-raised ${dimmed ? 'opacity-45' : ''}`}>
      <span className={on ? 'text-link' : ''}>{icon}</span>
      <span className="text-caption font-semibold">{label}</span>
      <span className={`relative w-8 h-[18px] rounded-pill transition-colors ${on ? 'bg-brand' : 'bg-line-control'}`}>
        <span className={`absolute top-[2px] w-[14px] h-[14px] rounded-pill bg-white transition-all ${on ? 'left-[16px]' : 'left-[2px]'}`} />
      </span>
    </button>
  );
}

// ------------------------------------------------------------------ 아래 상태 줄

export function StatusBar() {
  const live = useStore(studioStore, (s) => s.live);
  const stats = useStore(studioStore, (s) => s.stats);
  const rec = useStore(studioStore, (s) => s.recording);
  const replay = useStore(studioStore, (s) => s.replay);
  const replaySec = useStore(studioStore, (s) => s.record.replaySeconds);
  const vcam = useStore(studioStore, (s) => s.vcam);
  const latest = useData((d) => d.donations[0]);
  const ready = useData((d) => d.session.phase === 'ready');
  const now = useNow();
  const [perfOpen, setPerfOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const perfBtn = useRef<HTMLButtonElement>(null);
  const testBtn = useRef<HTMLButtonElement>(null);
  const on = live.state === 'live';
  const since = live.state === 'live' ? live.since : 0;
  const elapsed = on ? hms(now - since) : '';
  const golive = () => {
    if (live.state === 'off') studioStore.set({ goLiveOpen: true });
    else if (live.state === 'live') studioStore.set({ goLiveOpen: true });
  };
  return (
    <footer className="h-12 shrink-0 flex items-center gap-2 px-3 bg-canvas border-t border-line">
      <button ref={perfBtn} aria-label="성능" title="성능" onClick={() => setPerfOpen((v) => !v)} className={`w-8 h-8 rounded-control flex items-center justify-center hover:bg-surface-raised ${stats.dropped >= DROPPED_WARN ? 'text-warning' : 'text-text-secondary'}`}>
        <Gauge size={17} />
      </button>
      <Popover anchor={perfBtn.current} open={perfOpen} onClose={() => setPerfOpen(false)} side="top" className="w-60 p-3 space-y-1.5 text-body">
        <div className="text-caption font-bold text-text-secondary">성능 {on ? '' : '(방송 전)'}</div>
        <Row k="CPU" v={on ? `${stats.cpu}%` : '-'} />
        <Row k="FPS" v={on ? `${stats.fps}` : '-'} />
        <Row k="비트레이트" v={on ? `${stats.kbps.toLocaleString()} kbps` : '-'} />
        <Row k="끊긴 프레임" v={on ? `${stats.dropped}` : '-'} warn={stats.dropped >= DROPPED_WARN} />
        {!hasEngine && <p className="pt-1 text-micro text-text-tertiary">웹 화면이라 수치는 흉내 값이에요. 설치형 프로그램에서는 방송 엔진의 실제 수치가 보여요.</p>}
        <div className="pt-1.5 flex gap-1.5">
          <SBtn size="sm" variant="secondary" className="flex-1" onClick={() => (setPerfOpen(false), studioStore.set({ statsOpen: true }))}>
            통계 창
          </SBtn>
          <SBtn size="sm" variant="secondary" className="flex-1" onClick={() => (setPerfOpen(false), studioStore.set({ optimizeOpen: true }))}>
            자동 최적화
          </SBtn>
        </div>
      </Popover>
      {on && (
        <span className="h-7 px-2 rounded-control bg-danger-tint border border-danger-line flex items-center gap-1.5 text-caption font-bold text-text">
          <span className="h-[18px] px-1.5 rounded-tag bg-danger-strong text-white text-[10px] font-extrabold flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-pill bg-white" />LIVE</span>
          <span className="font-num">{elapsed}</span>
          <span className="font-num text-text-secondary">{stats.kbps.toLocaleString()}kbps</span>
        </span>
      )}
      {on && <TargetPill />}
      <span className="w-px h-5 bg-line" />
      <Bell size={15} className="shrink-0 text-text-tertiary" />
      <span className="min-w-0 flex-1 truncate text-caption">
        {latest && ready ? (
          <span className="px-2 py-1 rounded-control bg-brand-tint text-link font-semibold">
            {latest.nickname}님 {latest.cash.toLocaleString()}캐시 · {latest.text ?? ''}
          </span>
        ) : (
          <span className="text-text-tertiary">{ready ? '새 알림이 없어요' : '투네이션에 로그인하면 후원 알림이 여기에 보여요'}</span>
        )}
      </span>
      <button ref={testBtn} onClick={() => setTestOpen((v) => !v)} className="h-8 px-3 rounded-control flex items-center gap-1.5 text-body font-semibold text-text hover:bg-surface-raised">
        <FlaskConical size={15} /> 테스트 위젯
      </button>
      <Popover anchor={testBtn.current} open={testOpen} onClose={() => setTestOpen(false)} side="top" align="right" className="w-64 p-2">
        <SBtn size="sm" variant="primary" className="w-full mb-2" onClick={() => void fireAlertTest()}>
          통합 알림창에 테스트 알림
        </SBtn>
        <div className="px-1 pb-1.5 text-caption font-bold text-text-secondary">다른 위젯에 테스트 후원 넣기</div>
        <div className="grid grid-cols-2 gap-1.5">
          {TESTS.map((t) => (
            <SBtn key={t.kind} size="sm" variant="secondary" onClick={() => fireTest(t.kind)}>
              {t.label}
            </SBtn>
          ))}
        </div>
        <p className="px-1 pt-2 text-micro text-text-tertiary">위 버튼은 로그인한 계정의 실제 알림창에 뜨고 하루 횟수가 정해져 있어요. 아래 버튼은 이 PC에서만 흉내 내요.</p>
      </Popover>
      <button
        aria-label={vcam === 'off' ? '가상 카메라 켜기' : '가상 카메라 끄기'}
        title={vcam === 'live' ? '가상 카메라 켜짐 (누르면 꺼요)' : vcam === 'starting' ? '가상 카메라 켜는 중…' : '가상 카메라: 방송 화면을 줌·디스코드 등의 카메라로 써요'}
        onClick={toggleVirtualCam}
        className={`w-8 h-8 rounded-pill flex items-center justify-center border ${vcam === 'live' ? 'bg-brand border-brand text-white' : vcam === 'starting' ? 'border-brand text-link animate-pulse' : 'border-line-control text-text-secondary hover:bg-surface-raised'}`}
      >
        <Webcam size={15} />
      </button>
      <span className={`h-8 rounded-pill flex items-center border ${replay === 'live' ? 'border-brand bg-brand-tint' : 'border-line-control'}`}>
        <button
          aria-label={replay === 'off' ? '리플레이 버퍼 켜기' : '리플레이 버퍼 끄기'}
          title={replay === 'live' ? `리플레이 버퍼 켜짐: 방금 ${replaySec}초를 기억하고 있어요 (누르면 꺼요)` : replay === 'off' ? `리플레이 버퍼 켜기: 방금 ${replaySec}초를 늘 기억했다가 [저장]하면 파일로 남겨요` : '리플레이 버퍼 준비 중…'}
          onClick={toggleReplay}
          className={`h-full w-8 rounded-pill flex items-center justify-center ${replay === 'live' ? 'text-link' : replay === 'off' ? 'text-text-secondary hover:bg-surface-raised' : 'text-link animate-pulse'}`}
        >
          <History size={15} />
        </button>
        {replay === 'live' && (
          <button aria-label="리플레이 저장" title={`방금 ${replaySec}초 저장`} onClick={saveReplay} className="h-full pl-1 pr-3 rounded-r-pill flex items-center gap-1 text-caption font-bold text-link hover:bg-brand-tint-line">
            <Save size={13} /> 저장
          </button>
        )}
      </span>
      <button
        aria-label={rec ? '녹화 중지' : '녹화 시작'}
        title={rec ? `녹화 중 ${hms(now - rec.since)}` : '녹화 (저장 위치·형식은 설정 › 출력)'}
        onClick={toggleRecording}
        className={`h-8 rounded-pill flex items-center justify-center gap-1 text-[10px] font-extrabold border ${rec ? 'px-2.5 bg-danger-strong border-danger-strong text-white' : 'w-8 border-line-control text-danger hover:bg-surface-raised'}`}
      >
        <Circle size={rec ? 8 : 10} fill="currentColor" />
        {rec && <span className="font-num">{hms(now - rec.since)}</span>}
      </button>
      <SBtn
        variant={on ? 'stop' : live.state === 'off' ? 'primary' : 'secondary'}
        className="min-w-[128px] h-9"
        disabled={live.state === 'starting' || live.state === 'stopping'}
        onClick={on ? () => studioStore.set({ goLiveOpen: true }) : golive}
        data-testid="golive"
      >
        {live.state === 'starting' ? '연결 중…' : live.state === 'stopping' ? '종료 중…' : on ? '방송 종료' : '라이브 하기'}
      </SBtn>
    </footer>
  );
}

function Row({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return (
    <div className="flex justify-between">
      <span className="text-text-secondary">{k}</span>
      <span className={`font-num font-semibold ${warn ? 'text-warning' : 'text-text'}`}>{v}</span>
    </div>
  );
}

export const hms = (ms: number) => {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map((n) => String(n).padStart(2, '0')).join(':');
};

export { stopStream };

/** 상태 줄: 다중 송출 상태 (몇 곳 중 몇 곳이 나가는지, 누르면 곳마다). 기본 송출 하나뿐이면 숨긴다 */
function TargetPill() {
  const status = useStore(studioStore, (s) => s.targetStatus);
  const targets = useStore(studioStore, (s) => s.stream.targets);
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // 기본 송출('main')을 맨 위에
  const ids = Object.keys(status).sort((a, b) => Number(b === 'main') - Number(a === 'main'));
  if (!ids.some((id) => id !== 'main')) return null;
  const liveN = ids.filter((id) => status[id].state === 'live').length;
  const bad = ids.some((id) => (status[id].state === 'off' && !!status[id].error) || status[id].state === 'reconnecting');
  const label = (id: string) => {
    if (id === 'main') return '기본 송출';
    const i = targets.findIndex((t) => t.id === id);
    return i >= 0 ? targetLabel(targets[i], i) : '함께 송출';
  };
  const text = { live: '나가는 중', starting: '연결 중…', reconnecting: '다시 연결 중…', stopping: '끝내는 중…', off: '멈춤' } as const;
  return (
    <>
      <button ref={ref} data-testid="target-pill" onClick={() => setOpen((v) => !v)} className={`h-7 px-2 rounded-control border flex items-center gap-1.5 text-caption font-semibold ${bad ? 'border-warning-line bg-warning-tint text-warning-text' : 'border-line-control text-text-secondary hover:bg-surface-raised'}`}>
        <Radio size={13} /> 다중 송출 <span className="font-num">{liveN}/{ids.length}</span>
      </button>
      <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)} side="top" align="left" className="w-72 p-3 space-y-1.5">
        <div className="text-caption font-bold text-text-secondary">다중 송출</div>
        {ids.map((id) => (
          <div key={id} className="text-caption">
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-pill ${status[id].state === 'live' ? 'bg-success' : status[id].state === 'off' ? (status[id].error ? 'bg-danger' : 'bg-line-strong') : 'bg-warning'}`} />
              <span className="flex-1 min-w-0 truncate text-text" translate={id === 'main' ? undefined : 'no'}>
                {label(id)}
              </span>
              <span className="text-text-secondary">{text[status[id].state]}</span>
            </div>
            {status[id].error && <div className="pl-4 text-micro text-danger-text">{status[id].error}</div>}
          </div>
        ))}
      </Popover>
    </>
  );
}
