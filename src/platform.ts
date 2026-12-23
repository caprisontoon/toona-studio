// 설치형(Electron) 투네이션 스튜디오에서만 있는 기능의 브리지. 웹(개발용 vite)에서는 window.toona가 없다.
import type { ChearInfo, ChearResult } from './api/chear';
import type { Donation } from './types';
import type { LiveStatus } from './api/toonation';
import type { HttpResult, LoginResult, ServerCall, ServerCommand, ServerEvent, ServerFetch, ServerInfo } from './api/toonaServer';
import type { SelectionDrawing } from './studio/editor/selectionDraw';
import type { DeviceKind, DeviceList, DisplayRect, EngineEvent, EngineSnapshot, EngineStatus, OptimizeRequest, OptimizeResult, OverlayState, RecordOptions, StreamStart, TargetsStart, VideoConfig } from './studio/engineSpec';

export type UpdateStatus =
  | { state: 'idle'; checkedAt?: number }
  | { state: 'checking' }
  | { state: 'latest'; checkedAt: number }
  /** retry: 지난번에 설치하다 실패해서 다시 알리는 것 */
  | { state: 'available'; version: string; retry?: boolean }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'downloaded'; version: string }
  | { state: 'error'; message: string }
  /** 개발 실행: 설치된 앱에서만 업데이트를 확인한다 */
  | { state: 'unsupported' };

export interface AppInfo {
  version: string;
  electron: string;
  chrome: string;
  platform: string;
  packaged: boolean;
}

export interface DesktopBridge {
  platform: string;
  window: {
    minimize(): void;
    toggleMaximize(): void;
    close(): void;
    isMaximized(): Promise<boolean>;
    onMaximized(cb: (on: boolean) => void): () => void;
  };
  /** 전역 단축키: 프로그램이 뒤에 있어도 동작 (등록 못 한 키 이름을 돌려준다) */
  hotkeys?: {
    setGlobal(list: { accelerator: string; id: string }[]): Promise<string[]>;
    onFire(cb: (id: string) => void): () => void;
  };
  /** 프로젝터: 방송 화면이나 장면을 다른 모니터(전체 화면)·창에 크게 */
  projector: {
    monitors(): Promise<{ index: number; label: string }[]>;
    open(t: { sceneId?: string; label: string; monitor?: number }): Promise<boolean>;
  };
  app: {
    info(): Promise<AppInfo>;
    /** 방송 상태를 메인 프로세스에 알린다 (방송 중 창 닫기 확인) */
    setLive(live: boolean): void;
    /** 방송 중에 창을 닫으려 함 → 확인 모달 */
    onConfirmClose(cb: () => void): () => void;
    closeNow(): void;
    /** 오류 기록 파일에 한 줄 남기기 (설치형) */
    log(level: 'info' | 'warn' | 'error', text: string): void;
    /** 오류 기록 폴더 열기 */
    openLogs(): void;
    /** 화면 다시 불러오기 */
    reload(): void;
  };
  /** 투네이션 실시간 후원 수신 (알림창 웹소켓) */
  toonation: {
    connect(alertboxUrlOrKey: string): Promise<{ ok: true } | { ok: false; error: string }>;
    disconnect(): Promise<void>;
    rawMessages(): Promise<unknown[]>;
    onStatus(cb: (s: LiveStatus) => void): () => void;
    onDonation(cb: (d: Donation) => void): () => void;
  };
  /** 투네이션 서버(개발 서버) 연동 (electron/toonaServer.ts) */
  server: {
    info(): Promise<ServerInfo>;
    configure(host: string, wsBase: string, apiHost?: string): Promise<ServerInfo>;
    /** 2단계 위젯의 범용 요청 */
    call(c: ServerCall): Promise<HttpResult & { saved?: string }>;
    /** 투네이션 도메인의 텍스트 받기 (그림 후원 획 데이터) */
    fetchText(url: string): Promise<string | null>;
    /** 투네이션 웹 로그인 창 (캡차·SNS는 웹페이지가 처리) */
    loginWeb(): Promise<LoginResult>;
    /** 연결된 방송 채널(채팅용)을 다시 받는다 */
    refreshChannels(): Promise<void>;
    /** 웹 리모컨 주소(…/widget/controller/<해시>)로 연결 */
    loginController(url: string): Promise<LoginResult>;
    logout(): Promise<void>;
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    fetch(what: ServerFetch): Promise<HttpResult>;
    command(c: ServerCommand): Promise<HttpResult>;
    /** 연동 기록(요청·응답·웹소켓 메시지)을 파일로 저장 */
    exportLog(): Promise<{ ok: boolean; path?: string }>;
    /** 위젯 API 분석 창 (직원용, 개발 서버 전용). 창을 닫으면 비밀값을 가린 기록 파일을 저장한다 */
    widgetProbe(): Promise<{ ok: true; path?: string; count: number } | { ok: false; error: string }>;
    /** 치어 API 분석 창 (직원용, 치어 개발 서버 전용). 치어 로그인은 그 창에서 한다 */
    chearProbe(): Promise<{ ok: true; path?: string; count: number } | { ok: false; error: string }>;
    /** 실제 방송 채팅 연결 (트위치 IRC·치지직 채팅, 읽기 전용) */
    chatStart(channels: { twitch?: string; chzzk?: string }): Promise<void>;
    chatStop(): Promise<void>;
    onEvent(cb: (ev: ServerEvent) => void): () => void;
  };
  /** 치어 연동 (electron/chear.ts). 상태만 받고 토큰·키는 오지 않는다 */
  chear: {
    info(): Promise<ChearInfo>;
    /** 앱 안 로그인 창을 띄우고, 연결이 끝나면 돌아온다 */
    login(): Promise<ChearResult>;
    /** 송출·위젯 정보를 다시 받는다 */
    reload(): Promise<ChearResult>;
    /** everything: 로그인 창에 남은 구글 계정 기록까지 지운다 */
    logout(everything?: boolean): Promise<void>;
    onInfo(cb: (info: ChearInfo) => void): () => void;
  };
  /** 자동 업데이트 (electron/updater.ts). 설치된 앱에서만 새 버전을 확인한다 */
  updates: {
    status(): Promise<UpdateStatus>;
    /** 설정 > 업데이트 [지금 확인] */
    check(): Promise<void>;
    /** 받기 시작. 다 받으면 앱이 닫히고 설치된 뒤 다시 실행된다 */
    download(): Promise<void>;
    /** [나중에]: 이번 실행 동안 다시 묻지 않는다 */
    dismiss(): Promise<void>;
    getAuto(): Promise<boolean>;
    setAuto(on: boolean): Promise<void>;
    onStatus(cb: (s: UpdateStatus) => void): () => void;
  };
  /** 방송 엔진 (OBS, electron/obsEngine.ts) */
  /** 튕긴 뒤 방송 이어가기 (electron/liveResume.ts). 화면은 요약만 받는다 (키·서버 주소 없음) */
  live: {
    resumeInfo(): Promise<{ startedAt: number; targets: { id: string; canvas: 'horizontal' | 'vertical' }[] } | null>;
    resume(): Promise<{ ok: true; startedAt: number } | { ok: false; error: string }>;
    resumeDismiss(): Promise<void>;
  };
  /** 스트림 키 기억하기 (윈도우 보안 저장소로 암호화). 저장된 키는 화면으로 돌려주지 않는다 */
  streamKey: {
    /** id: 함께 송출 대상 (없으면 기본 송출) */
    status(id?: string): Promise<{ saved: boolean; available: boolean }>;
    save(key: string, id?: string): Promise<{ ok: true } | { ok: false; error: string }>;
    clear(id?: string): Promise<void>;
  };
  engine: {
    status(): Promise<EngineStatus>;
    sync(snap: EngineSnapshot): void;
    setVideo(v: VideoConfig): void;
    /** 위젯 화면(브라우저 소스)에 보낼 데이터 */
    publishOverlay(state: OverlayState): void;
    startStream(opts: StreamStart): Promise<{ ok: true } | { ok: false; error: string }>;
    stopStream(): void;
    /** 함께 송출 대상만 시작 (기본 송출과 관계없이) */
    startTargets(opts: TargetsStart): Promise<{ ok: true } | { ok: false; error: string }>;
    /** 함께 송출 대상 멈추기 (ids가 없으면 모두) */
    stopTargets(ids?: string[]): void;
    /** 기본 송출만 멈추기 */
    stopMain(): void;
    startRecording(opts: RecordOptions): Promise<{ ok: true } | { ok: false; error: string }>;
    /** 리플레이 버퍼 (방금 장면 저장) */
    startReplay(opts: RecordOptions): Promise<{ ok: true } | { ok: false; error: string }>;
    stopReplay(): void;
    saveReplay(): Promise<{ ok: true } | { ok: false; error: string }>;
    /** 자동 최적화: 이 PC 성능을 재 보고 송출 설정 추천 */
    optimize(req: OptimizeRequest): Promise<OptimizeResult>;
    /** 가상 카메라 (처음 켤 때 장치 설치) */
    startVirtualCam(): Promise<{ ok: true } | { ok: false; error: string }>;
    stopVirtualCam(): void;
    pickFolder(): Promise<string | null>;
    stopRecording(): void;
    devices(kind: DeviceKind): Promise<DeviceList>;
    /** OBS 미리보기를 이 자리에 (null이면 숨김) */
    display(name: 'main' | 'edit' | 'vertical', rect: DisplayRect | null, dark: boolean): void;
    /** 엔진 화면 위에 선택 테두리 그리기 (null = 지우기). 칸 위치는 창 안 CSS 픽셀, 상자는 칸 기준 비율 */
    selection(
      name: 'main' | 'edit' | 'vertical',
      payload: { region: { x: number; y: number; width: number; height: number }; draw: SelectionDrawing } | null,
    ): void;
    pickImage(): Promise<string | null>;
    pickMedia(): Promise<string | null>;
    showFile(file: string): void;
    onEvent(cb: (ev: EngineEvent) => void): () => void;
  };
  openExternal(url: string): void;
  quit(): void;
}

declare global {
  interface Window {
    toona?: DesktopBridge;
  }
}

export const desktop: DesktopBridge | undefined = typeof window === 'undefined' ? undefined : window.toona;
export const isDesktop = !!desktop;

/** 새 창 링크. 설치형에서는 기본 브라우저로 연다. */
export function openUrl(url: string) {
  if (desktop) desktop.openExternal(url);
  else window.open(url, '_blank', 'noopener');
}
