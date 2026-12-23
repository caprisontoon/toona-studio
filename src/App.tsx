// 투네이션 스튜디오 화면 전체: 제목줄 / 위쪽 메뉴 / (편집기·레이아웃·위젯) + 오른쪽 도크 / 상태 줄, 그리고 안쪽 창들.
import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { useStore } from './state/store';
import { settingsStore } from './state/app';
import { APP_VERSION } from './state/data';
import { Confirm, Toasts } from './components/ui';
import { desktop, type UpdateStatus } from './platform';
import { StatusBar, TitleBar, TopNav } from './studio/shell/Shell';
import { Editor } from './studio/editor/Editor';
import { LayoutPage } from './studio/LayoutPage';
import { WidgetsPage } from './studio/widgets/WidgetsPage';
import { WidgetEditor } from './studio/widgets/WidgetEditor';
import { SettingsWindow } from './studio/settings/SettingsWindow';
import { AddSourceWindow, ConfirmCloseWindow, GoLiveWindow, SourceEditor } from './studio/windows';
import { OptimizeWindow, StatsWindow } from './studio/StatsWindow';
import { initDonationScenes } from './studio/donationScenes';
import { initAgentWatch } from './studio/agentWatch';
import { dataSource } from './lib/dataSource';
import { WidgetSlotContext } from './studio/SourceView';
import { initWidgetSync } from './studio/widgets/widgetSyncInit';
import { DockPanel, DockRail, NoticeCard } from './studio/Dock';
import { DeleteSourceConfirm, SourceContextMenu } from './studio/editor/SourceMenu';
import { Onboarding } from './studio/Onboarding';
import { FiltersWindow } from './studio/FiltersWindow';
import { TransformWindow } from './studio/TransformWindow';
import { ChannelWindow } from './studio/ChannelWindow';
import { TransitionWindow } from './studio/TransitionWindow';
import { CollectionsWindow } from './studio/CollectionsWindow';
import { SettingsFileWindow } from './studio/SettingsFileWindow';
import { useShortcuts } from './studio/shortcuts';
import { stopStream } from './studio/agent';
import { SBtn } from './studio/parts';
import { setStudioMode, studioStore } from './studio/store';
import { acceptResume, dismissResume, initEngine } from './studio/engine';
import { initStreamKey } from './studio/streamKey';
import { initChear } from './studio/chearLink';

/** 서버 모드에서는 편집 화면에 예시 위젯(가짜 후원)을 그리지 않는다 */
export default function App() {
  return (
    <WidgetSlotContext.Provider value={dataSource === 'server' ? 'outline' : 'sample'}>
      <Studio />
    </WidgetSlotContext.Provider>
  );
}

function Studio() {
  const theme = useStore(settingsStore, (s) => s.theme);
  const page = useStore(studioStore, (s) => s.page);
  const settingsTab = useStore(studioStore, (s) => s.settingsTab);
  const widgetEditor = useStore(studioStore, (s) => s.widgetEditor);
  const addSource = useStore(studioStore, (s) => s.addSource);
  const sourceEditor = useStore(studioStore, (s) => s.sourceEditor);
  const filterEditor = useStore(studioStore, (s) => s.filterEditor);
  const transformEditor = useStore(studioStore, (s) => s.transformEditor);
  const channelEditor = useStore(studioStore, (s) => s.channelEditor);
  const transitionOpen = useStore(studioStore, (s) => s.transitionOpen);
  const collectionsOpen = useStore(studioStore, (s) => s.collectionsOpen);
  const settingsFile = useStore(studioStore, (s) => s.settingsFile);
  const goLive = useStore(studioStore, (s) => s.goLiveOpen);
  const statsOpen = useStore(studioStore, (s) => s.statsOpen);
  const optimizeOpen = useStore(studioStore, (s) => s.optimizeOpen);
  const liveState = useStore(studioStore, (s) => s.live.state);
  const recording = useStore(studioStore, (s) => !!s.recording);
  const onboarding = useStore(studioStore, (s) => s.onboarding);
  const [confirmClose, setConfirmClose] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // 방송 엔진 연결 (설치형): 장면·소스를 엔진에 맞추고, 송출·녹화 상태를 받는다
  useEffect(() => initEngine(), []);
  useEffect(() => initStreamKey(), []);
  useEffect(() => initChear(), []);
  useEffect(() => initDonationScenes(), []);
  useEffect(() => initAgentWatch(), []);
  useEffect(() => initWidgetSync(), []);

  // 방송·녹화 중 창 닫기 확인: 메인 프로세스에 상태를 알린다
  useEffect(() => desktop?.app.setLive(liveState !== 'off' || recording), [liveState, recording]);
  useEffect(() => desktop?.app.onConfirmClose(() => setConfirmClose(true)), []);

  // 단축키 (목록: src/studio/shortcuts.ts, 설정 > 단축키)
  useShortcuts();

  return (
    <div className="h-full flex flex-col bg-canvas text-text">
      <TitleBar />
      <TopNav />
      <div className="flex-1 min-h-0 flex">
        <main className="flex-1 min-w-0 min-h-0">{page === 'layout' ? <LayoutPage /> : page === 'widgets' ? <WidgetsPage /> : <Editor />}</main>
        <DockPanel />
        <DockRail />
      </div>
      <StatusBar />
      <NoticeCard />
      <SourceContextMenu />
      {onboarding && <Onboarding />}
      {addSource && <AddSourceWindow tab={addSource.tab} pick={addSource.pick} />}
      {sourceEditor && <SourceEditor id={sourceEditor} />}
      {transformEditor && <TransformWindow id={transformEditor} />}
      {channelEditor && <ChannelWindow id={channelEditor} />}
      {transitionOpen && <TransitionWindow />}
      {collectionsOpen && <CollectionsWindow key={collectionsOpen} />}
      {settingsFile && <SettingsFileWindow key={settingsFile.mode} {...settingsFile} />}
      {filterEditor && <FiltersWindow key={`${filterEditor.target}:${filterEditor.id}`} target={filterEditor} />}
      {widgetEditor && <WidgetEditor key={widgetEditor} kind={widgetEditor} />}
      {goLive && <GoLiveWindow />}
      {statsOpen && <StatsWindow />}
      {optimizeOpen && <OptimizeWindow />}
      {settingsTab && <SettingsWindow tab={settingsTab} />}
      <DeleteSourceConfirm />
      <ModeConflictConfirm />
      <ResumeConfirm />
      {confirmClose && (
        <ConfirmCloseWindow
          onClose={() => setConfirmClose(false)}
          onQuit={() => {
            stopStream();
            setTimeout(() => desktop?.app.closeNow(), 1000);
          }}
        />
      )}
      <UpdatePrompt />
      <Toasts />
    </div>
  );
}

/** 스튜디오 모드가 켜진 채로 가로/세로 모드를 켜려 할 때 (스트림랩스: "Studio Mode Enabled" 창과 같음) */
function ModeConflictConfirm() {
  const open = useStore(studioStore, (s) => s.modeConflict);
  if (!open) return null;
  return (
    <Confirm
      confirmLabel="스튜디오 모드 끄기"
      message="스튜디오 모드가 켜져 있어요"
      note={'스튜디오 모드에서는 가로/세로 모드를 켤 수 없어요.\n스튜디오 모드를 끈 뒤에 가로/세로 모드를 켜 주세요.'}
      onCancel={() => studioStore.set({ modeConflict: false })}
      onConfirm={() => {
        setStudioMode(false);
        studioStore.set({ modeConflict: false });
      }}
    />
  );
}

/** 튕긴 뒤 방송 이어가기 (프리즘 라이브와 같음): 지난 방송이 갑자기 끊겼으면 같은 설정으로 다시 보낼지 묻는다 */
function ResumeConfirm() {
  const offer = useStore(studioStore, (s) => s.resumeOffer);
  if (!offer) return null;
  const at = new Date(offer.startedAt);
  const time = `${at.getMonth() + 1}월 ${at.getDate()}일 ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const extra = offer.targets.length ? ` (함께 송출 ${offer.targets.length}곳 포함)` : '';
  return (
    <Confirm
      confirmLabel="방송 이어가기"
      cancelLabel="이어가지 않기"
      backdropCancel={false}
      message="방송을 이어갈까요?"
      note={`${time}에 시작한 방송이 갑자기 끊겼어요 (프로그램이나 방송 엔진이 꺼짐).\n같은 설정${extra}으로 바로 다시 보내고, 방송 시간도 이어서 세요.`}
      onCancel={dismissResume}
      onConfirm={() => void acceptResume()}
    />
  );
}

/** 새 버전 알림 (electron/updater.ts). [나중에]는 이번 실행 동안 다시 묻지 않는다. 방송 중에는 묻지 않는다 */
function UpdatePrompt() {
  const [s, setS] = useState<UpdateStatus>({ state: 'idle' });
  const live = useStore(studioStore, (x) => x.live.state !== 'off');
  useEffect(() => {
    if (!desktop?.updates) return;
    void desktop.updates.status().then(setS);
    return desktop.updates.onStatus(setS);
  }, []);
  if (!desktop?.updates || live || !(s.state === 'available' || s.state === 'downloading' || s.state === 'downloaded')) return null;
  return (
    <div data-modal className="fixed inset-0 z-alert flex items-center justify-center bg-scrim p-4">
      <div role="alertdialog" aria-label="업데이트" className="pop w-[380px] max-w-full rounded-card bg-surface border border-line shadow-float p-5 text-text">
        {s.state === 'available' ? (
          <>
            <div className="flex items-center gap-2">
              <Download size={18} className="shrink-0 text-link" />
              <p className="text-[0.9375rem] font-bold">새 버전이 있어요</p>
            </div>
            <p className="mt-2 text-body text-text-secondary">
              <span className="font-num">v{APP_VERSION}</span> → <span className="font-num font-semibold text-text">v{s.version}</span>
            </p>
            {s.retry && <p className="mt-1.5 text-caption text-warning-text">지난번 업데이트를 마치지 못했어요. 다시 시도해 주세요.</p>}
            <p className="mt-1.5 text-caption text-text-tertiary">업데이트하면 프로그램이 잠시 닫혔다가 다시 켜져요.</p>
            <div className="mt-5 flex justify-end gap-2">
              <SBtn variant="ghost" onClick={() => void desktop!.updates.dismiss()}>
                나중에
              </SBtn>
              <SBtn variant="primary" onClick={() => void desktop!.updates.download()}>
                업데이트
              </SBtn>
            </div>
          </>
        ) : (
          <>
            <p className="text-[0.9375rem] font-bold">
              투네이션 스튜디오 <span className="font-num">v{s.version}</span>
            </p>
            <div className="mt-4 h-2 rounded-pill bg-surface-raised border border-line overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.state === 'downloaded' ? 100 : s.percent}>
              <div className="h-full bg-brand transition-all" style={{ width: `${s.state === 'downloaded' ? 100 : s.percent}%` }} />
            </div>
            <p className="mt-2 flex justify-between text-caption text-text-secondary">
              <span>{s.state === 'downloaded' ? '설치하고 다시 켜요.' : '업데이트 파일을 받는 중이에요.'}</span>
              <span className="font-num">{s.state === 'downloaded' ? 100 : Math.round(s.percent)}%</span>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
