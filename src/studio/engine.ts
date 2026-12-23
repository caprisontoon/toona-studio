// 화면 ↔ 방송 엔진(OBS) 연결.
// - 장면·소스·믹서가 바뀌면 모습(EngineSnapshot)을 엔진에 보낸다. 엔진은 바뀐 것만 OBS에 고친다.
// - 송출 해상도·fps를 엔진에 알린다. 위젯 데이터(후원·채팅·위젯 설정)는 위젯 화면(브라우저 소스)에 보낸다.
// - 엔진이 알리는 상태·송출·녹화·성능·소리 크기를 화면 상태에 넣는다.
// 웹(개발용)에는 엔진이 없어 송출·녹화를 흉내만 낸다 (agent.ts).
import { api } from '../state/app';
import { createStore } from '../state/store';
import { dataStore } from '../state/stores';
import { dataSource } from '../lib/dataSource';
import { desktop } from '../platform';
import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { BLACK_SCENE_ID, PROGRAM_COPY_PREFIX, parseResolution, type DeviceKind, type DeviceList, type EngineEvent, type EngineSnapshot, type EngineStats, type EngineStatus, type OptimizeResult, type OverlayState, estimateSettings } from './engineSpec';
import { isChearKind } from '../api/chear';
import { isWidget, sid, studioStore, verticalRect, type Scene, type StudioState } from './store';
import { targetLabel } from './streamTargets';
import { DropWatch, dropAlertText } from './dropWatch';

export interface EngineUi {
  status: EngineStatus;
  /** 오디오 미터: 채널 id → 0~1 (엔진이 있을 때만) */
  levels: Record<string, number>;
  /** 미리보기: engine = OBS 화면(실제 캡처), editor = 편집 화면(가벼움) */
  preview: 'engine' | 'editor';
  /** 통계 창: 엔진의 자세한 수치 (1초마다) · 최근 2분 기록 */
  detail: EngineStats | null;
  history: { t: number; cpu: number; kbps: number; fps: number }[];
  /** 자동 최적화 진행 (없으면 안 하는 중) */
  optimize: { phase: Extract<EngineEvent, { type: 'optimize' }>['phase']; progress: number } | null;
}

const PREVIEW_KEY = 'toona.studio.preview';
function readPreview(): EngineUi['preview'] {
  try {
    return localStorage.getItem(PREVIEW_KEY) === 'editor' ? 'editor' : 'engine';
  } catch {
    return 'engine';
  }
}

export const engineStore = createStore<EngineUi>({
  status: desktop?.engine ? { state: 'starting' } : { state: 'unavailable', reason: '웹 화면에는 방송 엔진이 없어요. 설치형 프로그램에서 송출할 수 있어요.' },
  levels: {},
  preview: readPreview(),
  detail: null,
  history: [],
  optimize: null,
});

export const hasEngine = !!desktop?.engine;
export const engineReady = () => engineStore.get().status.state === 'ready';

export function setPreviewMode(preview: EngineUi['preview']) {
  engineStore.set({ preview });
  try {
    localStorage.setItem(PREVIEW_KEY, preview);
  } catch {
    /* noop */
  }
}

/** 엔진이 준비되지 않았을 때 보여 줄 이유 */
export function engineProblem(): string | null {
  const s = engineStore.get().status;
  if (s.state === 'ready') return null;
  if (s.state === 'starting') return '방송 엔진을 켜는 중이에요. 잠시 뒤 다시 눌러 주세요.';
  if (s.state === 'error') return `방송 엔진 오류: ${s.message}`;
  return s.reason;
}

/** 송출 화면에 띄울 안내: 웹이면 흉내라는 안내, 설치형인데 엔진이 준비 안 됐으면 그 이유, 준비됐으면 null */
export function useEngineNotice(): string | null {
  const status = useStore(engineStore, (e) => e.status);
  if (!hasEngine) return '웹 화면에서는 [라이브 하기]·녹화를 흉내만 내요. 실제 송출은 설치형 프로그램에서 돼요.';
  if (status.state === 'ready') return null;
  if (status.state === 'starting') return '방송 엔진을 켜는 중이에요.';
  if (status.state === 'error') return `방송 엔진 오류: ${status.message}`;
  return status.reason;
}

// ------------------------------------------------------------------ 모습 만들기

/** 투네이션 서버 모드로 로그인했는지. 그러면 위젯은 스튜디오가 그리지 않고 투네이션 위젯 페이지를 그대로 띄운다 (주소는 electron/widgetPage.ts) */
export const accountLinked = () => dataSource === 'server' && dataStore.get().session.phase === 'ready';

export function buildSnapshot(s: StudioState, linked = accountLinked()): EngineSnapshot {
  // 가로/세로 모드: 세로 화면 위치(v)와 보일 화면(display)을 같이 보낸다. 끄면 세로 전용 소스는 뺀다
  const sources = (sc: Scene) =>
    sc.sources
      .filter((x) => s.dualOutput || x.display !== 'vertical')
      .map((x) => ({
        id: x.id,
        kind: x.kind,
        visible: x.visible,
        x: x.x,
        y: x.y,
        w: x.w,
        h: x.h,
        // 치어 위젯 설정은 위젯 주소에 붙는다 (계정이 아니라 이 PC에 저장)
        options: isChearKind(x.kind) ? s.widgetSettings[x.kind] : x.options,
        filters: x.filters,
        xf: x.xf,
        ...(isWidget(x.kind) && (isChearKind(x.kind) ? chearReady : linked) ? { account: true } : {}),
        ...(s.dualOutput ? { display: x.display ?? 'both', v: verticalRect(x) } : {}),
      }));
  const chearReady = s.chear.state === 'ready';
  const scenes: EngineSnapshot['scenes'] = s.scenes.map((sc) => ({ id: sc.id, sources: sources(sc) }));
  let programSceneId = s.activeSceneId;
  if (s.studioMode) {
    // 스튜디오 모드: 검정 화면 장면은 늘 두고, 장면 복제면 복사본 장면을 원래 장면들 뒤에 붙인다 (엔진이 원래 장면의 입력을 찾아 쓴다)
    scenes.push({ id: BLACK_SCENE_ID, sources: [] });
    const copy = s.programCopy && s.programCopy.id === s.programSceneId && s.scenes.some((x) => x.id === s.programCopy!.id) ? s.programCopy : null;
    const copyId = `${PROGRAM_COPY_PREFIX}${s.programSeq}`;
    if (copy) scenes.push({ id: copyId, copyOf: copy.id, sources: sources(copy) });
    programSceneId = s.programBlack ? BLACK_SCENE_ID : copy ? copyId : s.programSceneId;
  }
  return {
    scenes,
    programSceneId,
    editSceneId: s.activeSceneId,
    selectedSourceId: s.selectedSourceId,
    mixer: s.mixer.map((c) => ({ id: c.id, kind: c.kind, volume: c.volume, muted: c.muted, deviceId: c.deviceId, filters: c.filters, monitor: c.monitor, syncMs: c.syncMs, tracks: c.tracks })),
    transition: s.studioMode && s.transitionRun ? s.transitionRun : s.transition,
    ...(s.studioMode && s.tbar !== null ? { tbar: s.tbar } : {}),
  };
}

function buildOverlay(s: StudioState): OverlayState {
  const d = dataStore.get();
  const sources: OverlayState['sources'] = {};
  // 스튜디오가 그린 예시 위젯은 체험용 목업에서만 방송 화면에 보낸다. 서버 모드에서는 로그인 전이라도 가짜 후원이 방송에 나가지 않게 비워 둔다
  const drawn = dataSource === 'mock';
  for (const sc of s.scenes) for (const x of sc.sources) if ((drawn && isWidget(x.kind)) || x.kind === 'text') sources[x.id] = { kind: x.kind, w: x.w, h: x.h, options: x.options };
  return {
    data: { donations: d.donations.slice(0, 50), chat: d.chat.slice(-60), crew: d.crew, vote: d.vote },
    widgetSettings: s.widgetSettings,
    sources,
  };
}

// ------------------------------------------------------------------ 연결

let started = false;
/** 방송 중 끊김 판정 (dropWatch.ts: 1%/5%, 10번 중 3번, 60초 쉬기) */
const dropWatch = new DropWatch();

export function initEngine() {
  const e = desktop?.engine;
  if (!e || started) return;
  started = true;
  void e.status().then((status) => engineStore.set({ status }));
  e.onEvent(onEvent);

  // 장면·소스·믹서 → 엔진 (한 프레임 정도 모아서).
  // 기다리는 동안 또 바뀌어도 타이머를 다시 걸지 않는다: 끄는 동안 계속 미루면 손을 뗄 때까지 엔진 화면이 안 움직인다.
  let snapTimer: ReturnType<typeof setTimeout> | undefined;
  let lastSnapKey = '';
  const pushSnapshot = () => {
    if (snapTimer) return;
    snapTimer = setTimeout(() => {
      snapTimer = undefined;
      const snap = buildSnapshot(studioStore.get());
      const key = JSON.stringify(snap);
      if (key === lastSnapKey) return;
      lastSnapKey = key;
      e.sync(snap);
    }, 16);
  };

  // 송출 해상도·fps → 엔진
  let lastVideo = '';
  const pushVideo = () => {
    const { stream: st, dualOutput, live, recording } = studioStore.get();
    const v = { ...parseResolution(st.resolution), fps: st.fps, vertical: dualOutput ? parseResolution(st.verticalResolution) : null };
    const key = JSON.stringify(v);
    if (key === lastVideo) return;
    // 방송·녹화 중에는 엔진이 화면 설정을 끝난 뒤에 바꾼다 → 세로 화면을 켜고 끄는 것도 그때
    if (lastVideo && (live.state !== 'off' || recording) && JSON.parse(lastVideo).vertical?.width !== v.vertical?.width) api.toast('세로 화면은 방송·녹화가 끝난 뒤에 만들어지거나 없어져요.', 'info', 5000);
    lastVideo = key;
    e.setVideo(v);
  };

  // 위젯 데이터 → 위젯 화면 (초당 최대 5번)
  let overlayTimer: ReturnType<typeof setTimeout> | undefined;
  let lastOverlay = '';
  const pushOverlay = () => {
    if (overlayTimer) return;
    overlayTimer = setTimeout(() => {
      overlayTimer = undefined;
      const st = buildOverlay(studioStore.get());
      const key = JSON.stringify(st);
      if (key === lastOverlay) return;
      lastOverlay = key;
      e.publishOverlay(st);
    }, 200);
  };

  studioStore.subscribe(() => {
    pushSnapshot();
    pushVideo();
    pushOverlay();
  });
  dataStore.subscribe(pushOverlay);
  // 로그인·로그아웃하면 계정 위젯 페이지를 띄우거나 뗀다
  let linked = accountLinked();
  dataStore.subscribe(() => {
    if (linked === accountLinked()) return;
    linked = !linked;
    pushSnapshot();
  });
  // 엔진이 다시 준비되면 처음부터 다시 보낸다. 준비될 때마다 이어갈 방송이 있는지 묻는다 (켤 때·엔진이 멈췄다 다시 켜졌을 때)
  let wasReady = false;
  engineStore.subscribe(() => {
    const ready = engineStore.get().status.state === 'ready';
    if (ready && !lastSnapKey) pushSnapshot();
    if (ready && !wasReady) void checkResume();
    wasReady = ready;
  });
  pushVideo();
  pushSnapshot();
  pushOverlay();
}

function onEvent(ev: EngineEvent) {
  switch (ev.type) {
    case 'status':
      engineStore.set({ status: ev.status });
      if (ev.status.state === 'error') api.toast(`방송 엔진 오류: ${ev.status.message}`, 'error', 6000);
      break;
    case 'stream': {
      const live = studioStore.get().live;
      if (ev.state === 'starting') studioStore.set({ live: { state: 'starting' } });
      else if (ev.state === 'live') {
        if (live.state !== 'live') {
          studioStore.set({ live: { state: 'live', since: resumeSince ?? Date.now() } });
          resumeSince = null;
          dropWatch.reset();
          api.toast('방송을 시작했어요');
        } else api.toast('방송 서버에 다시 연결했어요');
      } else if (ev.state === 'reconnecting') api.toast('방송 서버와 연결이 끊겨 다시 연결하는 중이에요…', 'error', 5000);
      else if (ev.state === 'stopping') studioStore.set({ live: { state: 'stopping' } });
      else {
        // 방송이 끝나면 함께 송출 대상 상태도 비운다 (다음 방송에 지난 상태가 남지 않게)
        studioStore.set({ live: { state: 'off' }, stats: { fps: 0, kbps: 0, cpu: 0, dropped: 0 }, notice: null, targetStatus: {} });
        if (ev.error) api.toast(ev.error, 'error', 8000);
      }
      break;
    }
    case 'target': {
      const s = studioStore.get();
      const i = s.stream.targets.findIndex((t) => t.id === ev.id);
      // 'main' = 기본 송출 (엔진이 대상처럼 알린다)
      const name = ev.id === 'main' ? '기본 송출' : i >= 0 ? targetLabel(s.stream.targets[i], i) : '함께 송출';
      const prev = s.targetStatus[ev.id];
      const since = ev.state === 'live' ? (prev?.state === 'live' || prev?.state === 'reconnecting' ? prev.since : undefined) ?? Date.now() : ev.state === 'reconnecting' ? prev?.since : undefined;
      const next = { ...s.targetStatus, [ev.id]: { state: ev.state, error: ev.error ?? (ev.state === 'off' ? prev?.error : undefined), since, shared: ev.shared ?? prev?.shared } };
      studioStore.set({ targetStatus: next });
      // 한 곳이 끊겨도 다른 곳이 나가고 있으면 방송은 계속된다 (engine: 모두 끊겨야 끝)
      const others = Object.entries(next).some(([id, t]) => id !== ev.id && (t.state === 'live' || t.state === 'starting' || t.state === 'reconnecting'));
      // 기본 송출 하나만 나갈 때는 방송 전체 알림('stream')이 같은 내용을 알리므로 겹쳐 알리지 않는다
      if (ev.id === 'main' && !others) break;
      if (ev.error) api.toast(`「${name}」 송출: ${ev.error}${others ? ' · 다른 곳으로는 계속 보내요' : ''}`, 'error', 8000);
      else if (ev.state === 'reconnecting') api.toast(`「${name}」 연결이 끊겨 다시 연결하는 중이에요…`, 'error', 5000);
      break;
    }
    case 'recording':
      if (ev.state === 'live') studioStore.set({ recording: { since: Date.now() } });
      else if (ev.state === 'off') {
        studioStore.set({ recording: null });
        if (ev.error) api.toast(ev.error, 'error', 6000);
        else if (ev.file) {
          api.toast(`녹화 파일을 저장했어요: ${ev.file.split(/[\\/]/).pop()}`, 'info', 5000);
          desktop?.engine.showFile(ev.file);
        }
      }
      break;
    case 'replay':
      if (ev.state === 'live' || ev.state === 'off' || ev.state === 'starting' || ev.state === 'stopping') {
        const was = studioStore.get().replay;
        studioStore.set({ replay: ev.state });
        if (ev.state === 'live' && was !== 'live') api.toast('리플레이 버퍼를 켰어요. [저장]을 누르면 방금 장면을 파일로 남겨요.');
      }
      if (ev.error) api.toast(ev.error, 'error', 6000);
      else if (ev.file) {
        // 방송 중 포커스를 뺏지 않게 폴더는 열지 않고 알림만
        api.toast(`리플레이를 저장했어요: ${ev.file.split(/[\\/]/).pop()}`, 'info', 5000);
      }
      break;
    case 'vcam':
      studioStore.set({ vcam: ev.state === 'live' ? 'live' : ev.state === 'off' ? 'off' : 'starting' });
      if (ev.state === 'live') api.toast('가상 카메라를 켰어요. 줌·디스코드 등에서 카메라를 「OBS Virtual Camera」로 고르세요.', 'info', 6000);
      if (ev.error) api.toast(ev.error, 'error', 6000);
      break;
    case 'stats': {
      const s = studioStore.get();
      studioStore.set({ stats: { fps: ev.stats.fps, kbps: ev.stats.kbps, cpu: ev.stats.cpu, dropped: ev.stats.dropped } });
      recordStats(ev.stats);
      if (s.live.state === 'live') watchDrops(ev.stats);
      break;
    }
    case 'levels':
      engineStore.set({ levels: ev.levels });
      break;
    case 'optimize':
      engineStore.set({ optimize: { phase: ev.phase, progress: ev.progress } });
      break;
  }
}

/** 끊김 판정: 경고는 기록만, 오류는 원인·해결법과 [자동 최적화]가 있는 알림 카드 (프리즘 라이브와 같은 규칙) */
export function watchDrops(stats: EngineStats) {
  const fps = studioStore.get().stream.fps;
  for (const a of dropWatch.push(stats, fps, Date.now())) {
    const { title, text } = dropAlertText(a, fps);
    if (a.level === 1) {
      desktop?.app.log('warn', `[끊김] 경고: ${title} (최근 10초 중 ${a.hits}번)`);
      continue;
    }
    desktop?.app.log('warn', `[끊김] 오류: ${title} (최근 10초 중 ${a.hits}번)`);
    studioStore.set({ notice: { id: sid('n'), title, text, actions: a.kind === 'network' ? ['optimize', 'bitrate'] : ['optimize'] } });
  }
}

// ------------------------------------------------------------------ 튕긴 뒤 방송 이어가기 (electron/liveResume.ts)

/** 이어간 방송의 원래 시작 시각 (방송 시간이 이어지게) */
let resumeSince: number | null = null;

/** 엔진이 준비되면: 지난 방송이 갑자기 끊겼으면 이어갈지 묻는다 */
export async function checkResume() {
  const live = desktop?.live;
  if (!live || studioStore.get().live.state !== 'off') return;
  const info = await live.resumeInfo();
  if (info && studioStore.get().live.state === 'off') studioStore.set({ resumeOffer: info });
}

/** [방송 이어가기]: 저장된 같은 설정(키는 메인 프로세스에만)으로 다시 보낸다 */
export async function acceptResume() {
  const offer = studioStore.get().resumeOffer;
  const live = desktop?.live;
  studioStore.set({ resumeOffer: null });
  if (!offer || !live) return;
  resumeSince = offer.startedAt;
  studioStore.set({ live: { state: 'starting' }, targetStatus: Object.fromEntries(['main', ...offer.targets.map((t) => t.id)].map((id) => [id, { state: 'starting' as const }])) });
  const r = await live.resume();
  if (!r.ok) {
    resumeSince = null;
    studioStore.set({ live: { state: 'off' }, targetStatus: {} });
    api.toast(r.error, 'error', 8000);
  }
}

/** [이어가지 않기]: 저장된 송출 정보를 지운다 */
export function dismissResume() {
  studioStore.set({ resumeOffer: null });
  void desktop?.live.resumeDismiss();
}

// ------------------------------------------------------------------ 녹화

export function toggleRecording() {
  const s = studioStore.get();
  if (desktop?.engine) {
    if (s.recording) return desktop.engine.stopRecording();
    const problem = engineProblem();
    if (problem) return api.toast(problem, 'error', 5000);
    void desktop.engine.startRecording({ ...s.record, encoder: s.stream.encoder }).then((r) => {
      if (!r.ok) api.toast(r.error, 'error', 6000);
    });
    return;
  }
  // 웹(개발용): 흉내
  studioStore.set({ recording: s.recording ? null : { since: Date.now() } });
  api.toast(s.recording ? '녹화를 멈췄어요 (웹 화면: 파일은 만들지 않아요)' : '녹화를 시작했어요 (웹 화면: 파일은 만들지 않아요)');
}

// ------------------------------------------------------------------ 리플레이 버퍼 · 가상 카메라

/** 리플레이 버퍼 켜기/끄기: 켜 두면 방금 N초를 늘 기억했다가 [저장]하면 파일로 남긴다 */
export function toggleReplay() {
  const s = studioStore.get();
  if (!desktop?.engine) return api.toast('리플레이 버퍼는 설치형 프로그램에서 쓸 수 있어요.', 'error', 4000);
  if (s.replay === 'live' || s.replay === 'starting') return desktop.engine.stopReplay();
  const problem = engineProblem();
  if (problem) return api.toast(problem, 'error', 5000);
  studioStore.set({ replay: 'starting' });
  void desktop.engine.startReplay({ ...s.record, encoder: s.stream.encoder }).then((r) => {
    if (!r.ok) {
      studioStore.set({ replay: 'off' });
      api.toast(r.error, 'error', 6000);
    }
  });
}

/** 방금 장면 저장 */
export function saveReplay() {
  const s = studioStore.get();
  if (s.replay !== 'live') return api.toast('먼저 리플레이 버퍼를 켜 주세요.', 'error', 4000);
  void desktop?.engine.saveReplay().then((r) => {
    if (!r.ok) api.toast(r.error, 'error', 5000);
    else api.toast(`방금 ${s.record.replaySeconds}초를 저장하는 중이에요…`, 'info', 2500);
  });
}

/** 가상 카메라: 방송 화면을 줌·디스코드 같은 프로그램의 카메라로 쓴다 */
export function toggleVirtualCam() {
  const s = studioStore.get();
  if (!desktop?.engine) return api.toast('가상 카메라는 설치형 프로그램에서 쓸 수 있어요.', 'error', 4000);
  if (s.vcam !== 'off') return desktop.engine.stopVirtualCam();
  const problem = engineProblem();
  if (problem) return api.toast(problem, 'error', 5000);
  studioStore.set({ vcam: 'starting' });
  void desktop.engine.startVirtualCam().then((r) => {
    if (!r.ok) {
      studioStore.set({ vcam: 'off' });
      api.toast(r.error, 'error', 7000);
    }
  });
}

// ------------------------------------------------------------------ 장치 목록

/** 이 PC의 실제 장치 목록 (엔진이 준비됐을 때만, 아니면 null) */
export function useDevices(kind: DeviceKind | null): DeviceList['items'] | null {
  const ready = useStore(engineStore, (e) => e.status.state === 'ready');
  const [items, setItems] = useState<DeviceList['items'] | null>(null);
  useEffect(() => {
    if (!ready || !kind || !desktop?.engine) return setItems(null);
    let alive = true;
    void desktop.engine.devices(kind).then((r) => alive && setItems(r.items));
    return () => {
      alive = false;
    };
  }, [ready, kind]);
  return items;
}

// ------------------------------------------------------------------ 자동 최적화

/** 자동 최적화 실행: 설치형은 엔진이 이 PC에서 재 보고, 웹은 흉내(인코더 종류 추정) */
/** 통계 창용: 자세한 수치와 최근 2분 기록 (웹 흉내 송출도 여기에 넣는다) */
export function recordStats(stats: EngineStats) {
  const now = Date.now();
  engineStore.set((e) => ({ detail: stats, history: [...e.history.filter((h) => now - h.t < 120_000), { t: now, cpu: stats.cpu, kbps: stats.kbps, fps: stats.fps }] }));
}

export async function runOptimize(): Promise<OptimizeResult> {
  const s = studioStore.get();
  const req = {
    current: { ...parseResolution(s.stream.resolution), fps: s.stream.fps, bitrate: s.stream.bitrate, encoder: s.stream.encoder },
    vertical: s.dualOutput ? parseResolution(s.stream.verticalResolution) : null,
    targets: s.stream.targets.filter((t) => t.enabled).length,
  };
  engineStore.set({ optimize: { phase: 'preflight', progress: 0 } });
  try {
    if (desktop?.engine) {
      const problem = engineProblem();
      if (problem) return { ok: false, error: problem };
      return await desktop.engine.optimize(req);
    }
    // 웹: 단계만 흉내 내고 추정값을 보여 준다
    const phases = ['preflight', 'hardware', 'bandwidth', 'recommendation', 'cleanup'] as const;
    for (let i = 0; i < phases.length; i++) {
      engineStore.set({ optimize: { phase: phases[i], progress: i / phases.length } });
      await new Promise((r) => setTimeout(r, 500));
    }
    const e = estimateSettings(['obs_x264'], navigator.hardwareConcurrency || 4, req.targets);
    return { ok: true, source: 'estimate', ...e, warnings: ['웹 화면이라 실제로 재지 않고 흉내 낸 값이에요. 설치형 프로그램에서 하면 이 PC를 직접 재요.', ...e.warnings] };
  } finally {
    engineStore.set({ optimize: null });
  }
}