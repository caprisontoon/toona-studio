// 방송 엔진(OBS, obs-studio-node)과 화면이 주고받는 모양, 그리고 "우리 소스 → OBS 소스" 바꾸는 규칙.
// 화면(렌더러)과 메인 프로세스(electron/obsEngine.ts)가 같이 쓴다. 순수 함수만 두어 리눅스에서도 시험한다.
import type { AudioChannel, MediaKind, SourceKind, StreamSettings } from './store';
import { hexToObsColor, type SourceFilter } from './filters';
import { normRotation, type SourceTransform } from './transform';
import type { TransitionSettings } from './transitions';

/** OBS 캔버스(기준 화면) 크기. 우리 좌표(0~1)를 이 크기에 곱한다. 송출 크기는 따로 줄인다 */
export const CANVAS = { width: 1920, height: 1080 } as const;
/** 세로 화면(가로/세로 모드) 기준 크기 */
export const VCANVAS = { width: 1080, height: 1920 } as const;

/** 엔진 상태 */
export type EngineStatus =
  /** 이 PC에서 엔진을 쓸 수 없음 (웹 화면, 윈도우가 아님, 엔진 파일 없음) */
  | { state: 'unavailable'; reason: string }
  | { state: 'starting' }
  | { state: 'ready'; version: string; encoders: string[] }
  | { state: 'error'; message: string };

export type OutputState = 'off' | 'starting' | 'live' | 'reconnecting' | 'stopping';

export interface EngineStats {
  cpu: number;
  fps: number;
  kbps: number;
  dropped: number;
  total: number;
  /** 통계 창: 그리기 늦어 빠진 프레임 / 그린 프레임 (장면이 무거움) */
  renderLagged?: number;
  renderTotal?: number;
  /** 한 프레임 그리는 데 걸린 평균 시간(ms) */
  renderMs?: number;
  /** 압축이 늦어 건너뛴 프레임 / 압축한 프레임 (인코더 과부하) */
  encodeSkipped?: number;
  encodeTotal?: number;
  memoryMb?: number;
  /** 녹화 폴더 디스크 남은 공간(MB) */
  diskMb?: number;
  /** 출력마다 (main = 기본 송출, 함께 송출 대상 id, recording = 녹화) */
  outputs?: { id: string; kbps: number; dropped: number; total: number }[];
}

/** 자동 최적화 요청: 지금 설정 + 같이 보낼 곳 수 */
export interface OptimizeRequest {
  current: { width: number; height: number; fps: number; bitrate: number; encoder: StreamSettings['encoder'] };
  vertical: { width: number; height: number } | null;
  /** 함께 송출 대상 수 (업로드가 그만큼 늘어난다) */
  targets: number;
}

/** 자동 최적화 결과 */
export type OptimizeResult =
  | {
      ok: true;
      /** engine = 방송 엔진이 이 PC에서 직접 재 봄, estimate = 엔진 측정을 못 해 인코더 종류로 추정 */
      source: 'engine' | 'estimate';
      width: number;
      height: number;
      fps: number;
      bitrate: number;
      encoderId: string;
      /** 측정 믿음 정도 */
      confidence: 'high' | 'medium' | 'low';
      warnings: string[];
    }
  | { ok: false; error: string };

/** 엔진 → 화면 알림 */
export type EngineEvent =
  | { type: 'status'; status: EngineStatus }
  /** crashed: 엔진이 멈춰 끊김 (튕긴 뒤 이어가기 정보를 지우지 않는다, electron/liveResume.ts) */
  | { type: 'stream'; state: OutputState; error?: string; crashed?: boolean }
  /** 함께 송출(동시 송출) 대상 하나의 상태 */
  | { type: 'target'; id: string; state: OutputState; error?: string; /** 기본 송출 압축을 같이 씀 */ shared?: boolean }
  | { type: 'recording'; state: OutputState; error?: string; file?: string }
  /** 리플레이 버퍼: 켜짐/꺼짐, 저장하면 file */
  | { type: 'replay'; state: OutputState; error?: string; file?: string }
  /** 가상 카메라 */
  | { type: 'vcam'; state: OutputState; error?: string }
  | { type: 'stats'; stats: EngineStats }
  /** 자동 최적화 진행 (0~1) */
  | { type: 'optimize'; phase: 'preflight' | 'hardware' | 'bandwidth' | 'recommendation' | 'cleanup'; progress: number }
  /** 오디오 미터: 채널 id → 0~1 */
  | { type: 'levels'; levels: Record<string, number> };

export interface EngineSource {
  id: string;
  kind: SourceKind;
  visible: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  options?: Record<string, string | number | boolean>;
  filters?: SourceFilter[];
  /** 회전·뒤집기·자르기 */
  xf?: SourceTransform;
  /** 가로/세로 모드: 보일 화면 (없으면 가로만) */
  display?: 'both' | 'horizontal' | 'vertical';
  /** 가로/세로 모드: 세로 화면 위치 (있을 때만 세로 화면에 넣는다) */
  v?: { x: number; y: number; w: number; h: number };
  /** 로그인한 계정의 투네이션·치어 위젯 페이지를 그대로 띄울 소스 (화면이 표시 → 메인 프로세스가 주소를 채운다) */
  account?: boolean;
  /** 투네이션 위젯 페이지 주소. 계정 비밀값(해시)이 들어 있어 화면(렌더러)·기록에는 남기지 않는다 (electron/widgetPage.ts) */
  page?: string;
}

export interface EngineScene {
  id: string;
  /** 위에서 아래 순서 (sources[0]이 맨 위) */
  sources: EngineSource[];
  /**
   * 스튜디오 모드 장면 복제: 이 장면은 copyOf 장면의 복사본이다. 입력(카메라·화면 캡처 등)은 원래 장면 것을 같이 쓰고
   * 위치·보임·자르기만 따로 가진다 (OBS 장면 복제와 같음: 소스 속성은 같이, 배치는 따로)
   */
  copyOf?: string;
}

/** 스튜디오 모드: 프로그램 복사본 장면 id 앞부분 (전환할 때마다 번호가 바뀐다) · 검정 화면 장면 */
export const PROGRAM_COPY_PREFIX = '__program__:';
export const BLACK_SCENE_ID = '__black__';

/** 화면 → 엔진: 장면·소스·믹서 전체 모습. 엔진이 지금 OBS 상태와 비교해 바뀐 것만 고친다 */
export interface EngineSnapshot {
  scenes: EngineScene[];
  /** 방송에 나가는 장면 */
  programSceneId: string;
  /** 편집 중인 장면 (스튜디오 모드일 때 왼쪽 미리보기) */
  editSceneId: string;
  selectedSourceId: string | null;
  mixer: Pick<AudioChannel, 'id' | 'kind' | 'volume' | 'muted' | 'deviceId' | 'filters' | 'monitor' | 'syncMs' | 'tracks'>[];
  /** 장면 전환 효과 (없으면 페이드 0.3초) */
  transition?: TransitionSettings;
  /** 스튜디오 모드 T바 0~1: 방송 화면이 지금 방송 장면 → 편집 장면(editSceneId)으로 이만큼 넘어간 모습 (null = 쓰지 않음) */
  tbar?: number | null;
}

/** 송출 화면 설정 (방송·녹화 중이 아닐 때만 바꾼다) */
export interface VideoConfig {
  width: number;
  height: number;
  fps: number;
  /** 가로/세로 모드: 세로 화면 송출 크기 (없으면 세로 화면을 만들지 않는다) */
  vertical?: { width: number; height: number } | null;
}

/** 함께 송출 대상 하나 (엔진에 넘기는 값). 키는 메인 프로세스 메모리에만 */
export interface StreamTargetStart {
  id: string;
  name: string;
  /** 보내는 방식 (예전 이어가기 정보에는 없을 수 있음 → rtmp) */
  protocol?: 'rtmp' | 'srt' | 'whip';
  server: string;
  /** 치어 계정으로 보냄: 메인 프로세스가 server·key를 치어에서 받아 채운다 */
  chear?: boolean;
  /** RTMP 스트림 키 · SRT 스트림 ID · WHIP Bearer 토큰 (메인 프로세스에만, 기록하지 않음) */
  key: string;
  canvas: 'horizontal' | 'vertical';
  /** 기본 송출이 멈추면 같이 멈춤 */
  syncStop?: boolean;
  /** 따로 압축할 때 인코더·비트레이트. 없으면 기본 송출과 같게 (가로 화면이면 기본 송출 압축을 같이 씀) */
  video?: { encoder: StreamSettings['encoder']; bitrate: number } | null;
  /** 소리 비트레이트(kbps), 없으면 160 */
  audioBitrate?: number;
}

/** 대상만 따로 시작 (기본 송출과 관계없이) */
export interface TargetsStart {
  targets: StreamTargetStart[];
  /** 화질 같게인 대상에 쓸 기본 송출 설정 */
  encoder: StreamSettings['encoder'];
  bitrate: number;
}

export interface StreamStart {
  /** 치어 계정으로 보냄: 메인 프로세스가 server·key를 치어에서 받아 채운다 */
  chear?: boolean;
  server: string;
  /** 스트림 키: 메인 프로세스에만 둔다. 기록하지 않고, 튕긴 뒤 이어가기용으로만 safeStorage로 암호화해 둔다 (liveResume.ts) */
  key: string;
  encoder: StreamSettings['encoder'];
  bitrate: number;
  /** 함께 송출(여러 플랫폼·세로 화면) */
  targets?: StreamTargetStart[];
}

/** 녹화·리플레이 버퍼 설정 (설정 › 출력) */
export interface RecordOptions {
  encoder: StreamSettings['encoder'];
  format: 'mp4' | 'mkv' | 'mov' | 'flv';
  /** high = 높음(파일 보통), higher = 더 높음(파일 큼), lossless = 무손실(파일 아주 큼) */
  quality: 'high' | 'higher' | 'lossless';
  /** 비우면 내 동영상\투네이션 스튜디오 */
  folder: string;
  /** 0이면 나누지 않음, 아니면 N분마다 새 파일 */
  splitMinutes: number;
  /** 리플레이 버퍼: 저장할 길이(초) */
  replaySeconds: number;
  /** 트랙 나누기: 1번 트랙(전체 소리) + 채널마다 고른 2~6번 트랙을 따로 녹화 (MP4·MKV·MOV) */
  trackSplit: boolean;
}

export const DEFAULT_RECORD: Omit<RecordOptions, 'encoder'> = { format: 'mp4', quality: 'high', folder: '', splitMinutes: 0, replaySeconds: 30, trackSplit: false };

/** OSN ERecordingQuality: 0 Stream, 1 HighQuality, 2 HigherQuality, 3 Lossless */
export const RECORD_QUALITY: Record<RecordOptions['quality'], number> = { high: 1, higher: 2, lossless: 3 };

/** 저장된 녹화 설정 다듬기 (잘못된 값은 기본값으로) */
export function normalizeRecord(v: Partial<RecordOptions> | undefined): Omit<RecordOptions, 'encoder'> {
  const r = { ...DEFAULT_RECORD, ...(v ?? {}) };
  return {
    format: (['mp4', 'mkv', 'mov', 'flv'] as const).includes(r.format) ? r.format : 'mp4',
    quality: r.quality in RECORD_QUALITY ? r.quality : 'high',
    folder: typeof r.folder === 'string' ? r.folder : '',
    splitMinutes: Math.max(0, Math.min(240, Math.round(Number(r.splitMinutes) || 0))),
    replaySeconds: Math.max(5, Math.min(600, Math.round(Number(r.replaySeconds) || 30))),
    trackSplit: r.trackSplit === true,
  };
}

// ------------------------------------------------------------------ 오디오 고급 (모니터링 · 싱크 · 트랙)

/** 모니터링: off 끄기 / monitor 내 스피커로만 듣기(방송엔 안 나감) / both 듣고 방송에도 내보내기 */
export type MonitorMode = 'off' | 'monitor' | 'both';
/** OSN EMonitoringType */
export const MONITOR_TYPE: Record<MonitorMode, number> = { off: 0, monitor: 1, both: 2 };
/** 위젯 소리(TTS·영상 후원)는 스트리머도 듣도록 기본이 듣고 내보내기, 나머지는 끄기 */
export const defaultMonitor = (kind: AudioChannel['kind']): MonitorMode => (kind === 'alert' ? 'both' : 'off');
/** 싱크 맞추기 범위 (OBS와 같음, ms) */
export const SYNC_MIN = -950;
export const SYNC_MAX = 20000;
export const clampSync = (ms: number) => Math.max(SYNC_MIN, Math.min(SYNC_MAX, Math.round(Number(ms) || 0)));
/** ms → OBS 시간 값 (음수도 sec는 내림, nsec는 0 이상) */
export function syncOffset(ms: number) {
  const v = clampSync(ms);
  const sec = Math.floor(v / 1000);
  return { sec, nsec: (v - sec * 1000) * 1_000_000 };
}
/** 채널이 들어갈 녹화 트랙(OBS audioMixers 비트): 1번(전체 소리)은 늘 켜고, 고른 2~6번을 더한다 */
export function mixerMask(tracks?: number[]) {
  return (tracks ?? []).reduce((m, t) => (Number.isInteger(t) && t >= 2 && t <= 6 ? m | (1 << (t - 1)) : m), 1);
}
/** 트랙 나누기 녹화에 담을 트랙: 채널들이 쓰는 트랙을 모두 합친다 */
export function recordMask(mixer: { tracks?: number[] }[]) {
  return mixer.reduce((m, c) => m | mixerMask(c.tracks), 1);
}

/** 소스 속성 창의 장치·창·모니터 목록 */
export interface DeviceList {
  items: { value: string; label: string }[];
}

/** 미리보기 칸 위치 (창 안 물리 픽셀) */
export interface DisplayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// ------------------------------------------------------------------ 이름

/** OBS 안 이름은 겹치면 안 되므로 우리 id로 만든다 */
export const obsSceneName = (sceneId: string) => `toona-scene:${sceneId}`;
export const obsInputName = (sourceId: string) => `toona-src:${sourceId}`;

// ------------------------------------------------------------------ 소스 → OBS 입력

/** 장치 목록을 받을 수 있는 것: 소스 종류 + 마이크(audio_in)·스피커(audio_out) */
export type DeviceKind = MediaKind | 'audio_in' | 'audio_out' | 'audio_app';

/** 장치를 고르는 소스: OBS 입력 종류와 설정 키 */
export const DEVICE_INPUT: Partial<Record<DeviceKind, { type: string; key: string }>> = {
  audio_in: { type: 'wasapi_input_capture', key: 'device_id' },
  audio_out: { type: 'wasapi_output_capture', key: 'device_id' },
  audio_app: { type: 'wasapi_process_output_capture', key: 'window' },
  webcam: { type: 'dshow_input', key: 'video_device_id' },
  display: { type: 'monitor_capture', key: 'monitor_id' },
  window: { type: 'window_capture', key: 'window' },
  game: { type: 'game_capture', key: 'window' },
};

/** 게임 캡처 기본값: 전체 화면 게임 자동 */
export const GAME_ANY = 'any_fullscreen';

export interface InputPlan {
  type: string;
  settings: Record<string, string | number | boolean>;
  /** exact: 소스 픽셀 = 칸 크기 (브라우저·위젯·텍스트), fit: 칸 안에 비율 유지해 맞춤 (캡처·카메라·이미지) */
  fit: 'exact' | 'fit';
  /** 위젯·텍스트 화면: 믹서의 '위젯 소리' 채널을 따른다 (사용자가 넣은 웹 페이지와 구분) */
  widget?: boolean;
}

/**
 * 투네이션 위젯 페이지를 여는 최소 크기(px) [가로, 세로]. 페이지의 글자·이미지가 px로 정해져 있어
 * 소스 칸이 작으면 페이지는 이 크기로 열고 엔진이 칸에 맞춰 줄인다 (글자가 잘리지 않게).
 * 여기 없는 위젯(알림·그림·뽑기처럼 가운데에 크게 뜨는 것)은 PAGE_MIN. 알림 이미지 권장 720×390 + 글자 두 줄이 들어가는 크기다.
 * 목록·막대 위젯의 값은 기본 글자 크기로 잡은 어림값이라, 실제로 보고 잘리거나 작으면 여기만 고친다.
 */
const PAGE_MIN: [number, number] = [800, 600];
const PAGE_MIN_BY_KIND: Partial<Record<SourceKind, [number, number]>> = {
  toonChat: [300, 200],
  toonQr: [400, 400],
  toonGoal: [600, 150],
  toonTotal: [400, 120],
  toonRecent: [800, 60],
  toonEvent: [400, 300],
  toonRank: [400, 300],
  toonWishlist: [400, 300],
  toonVote: [400, 300],
  toonQuest: [600, 200],
  toonCrew: [400, 300],
  chearChat: [300, 200],
};
/** OBS 브라우저 소스 기본 CSS와 같음: 배경 투명, 스크롤 막대 없음 */
const PAGE_CSS = 'body { background-color: rgba(0, 0, 0, 0); margin: 0px auto; overflow: hidden; }';

function planWidgetPage(url: string, kind: SourceKind, w: number, h: number): InputPlan {
  const [minW, minH] = PAGE_MIN_BY_KIND[kind] ?? PAGE_MIN;
  const k = Math.max(1, minW / w, minH / h);
  return {
    type: 'browser_source',
    // shutdown: 화면에 안 보이는 장면의 위젯은 꺼 둔다. 켜 두면 장면마다 넣은 알림창이 같은 소리를 겹쳐 낸다
    settings: { url, width: Math.round(w * k), height: Math.round(h * k), reroute_audio: true, shutdown: true, css: PAGE_CSS },
    fit: 'fit',
    widget: true,
  };
}

/** 위젯·텍스트는 앱이 띄우는 로컬 화면(같은 React 위젯)을 브라우저 소스로 넣는다 → 미리보기와 방송 모양이 같다 */
/** base 예: http://127.0.0.1:<포트>/index.html?ws=<포트> (electron/overlay.ts) */
export function overlayUrl(base: string, sourceId: string) {
  return `${base}#/overlay?source=${encodeURIComponent(sourceId)}`;
}

/** 화면 → 위젯 화면(브라우저 소스): 위젯을 그리는 데 필요한 것만 */
export interface OverlayState {
  data: { donations: unknown[]; chat: unknown[]; crew: unknown; vote: unknown };
  widgetSettings: Record<string, Record<string, string | number | boolean>>;
  /** 소스 id → 종류·옵션 (텍스트 문구 등) */
  sources: Record<string, { kind: SourceKind; w: number; h: number; options?: Record<string, string | number | boolean> }>;
}

const px = (v: number, max: number) => Math.max(2, Math.round(v * max));

export function planInput(src: EngineSource, overlayBase: string): InputPlan {
  const o = src.options ?? {};
  const device = typeof o.device === 'string' ? o.device : '';
  const w = px(src.w, CANVAS.width);
  const h = px(src.h, CANVAS.height);
  switch (src.kind) {
    case 'webcam':
    case 'display':
    case 'window': {
      const d = DEVICE_INPUT[src.kind]!;
      return { type: d.type, settings: device ? { [d.key]: device, ...(src.kind === 'display' ? { capture_cursor: true } : {}) } : src.kind === 'display' ? { capture_cursor: true } : {}, fit: 'fit' };
    }
    case 'game':
      return { type: 'game_capture', settings: !device || device === GAME_ANY ? { capture_mode: GAME_ANY } : { capture_mode: 'window', window: device }, fit: 'fit' };
    case 'image':
      return { type: 'image_source', settings: typeof o.file === 'string' && o.file ? { file: o.file } : {}, fit: 'fit' };
    case 'media':
      // 동영상·음악 파일: 반복 재생, 보일 때마다 처음부터. 소리는 OBS가 방송에 섞는다
      return {
        type: 'ffmpeg_source',
        settings: typeof o.file === 'string' && o.file ? { is_local_file: true, local_file: o.file, looping: o.loop !== false, restart_on_activate: o.restart !== false, close_when_inactive: false, hw_decode: true } : { is_local_file: true },
        fit: 'fit',
      };
    case 'color':
      return { type: 'color_source_v3', settings: { color: hexToObsColor(typeof o.color === 'string' ? o.color : '#1f2937'), width: w, height: h }, fit: 'exact' };
    case 'scene':
      // 장면 안에 장면: 입력을 새로 만들지 않고 그 장면을 그대로 넣는다 (엔진이 type으로 알아본다)
      return { type: `scene:${typeof o.scene === 'string' ? o.scene : ''}`, settings: {}, fit: 'fit' };
    case 'browser':
      return { type: 'browser_source', settings: { url: String(o.url ?? 'about:blank'), width: Number(o.width ?? w), height: Number(o.height ?? h), reroute_audio: true }, fit: 'fit' };
    default:
      // 텍스트·투네이션 위젯
      if (src.page) return planWidgetPage(src.page, src.kind, w, h);
      return { type: 'browser_source', settings: { url: overlayUrl(overlayBase, src.id), width: w, height: h, reroute_audio: true, shutdown: false, css: '' }, fit: 'exact', widget: true };
  }
}

/** 칸 위치·크기 → OBS 장면 항목 변환 (위치는 왼쪽 위 기준, fit이면 bounds 안에 비율 유지) */
/**
 * 소스 상자 → OBS 장면 항목 위치.
 * 기준점은 상자 가운데(alignment 0)라서 회전·뒤집기를 해도 상자가 제자리에 있다.
 * 뒤집기는 크기 배율의 부호로 (칸에 맞추기를 써도 OBS가 부호는 지킨다).
 */
export function planTransform(src: EngineSource, plan: InputPlan, canvas: { width: number; height: number } = CANVAS) {
  const position = { x: Math.round((src.x + src.w / 2) * canvas.width), y: Math.round((src.y + src.h / 2) * canvas.height) };
  const scale = { x: src.xf?.flipH ? -1 : 1, y: src.xf?.flipV ? -1 : 1 };
  const rotation = normRotation(src.xf?.rotation ?? 0);
  if (plan.fit === 'exact') return { position, alignment: 0, boundsType: 0, bounds: { x: 0, y: 0 }, scale, rotation };
  // boundsType 2 = ScaleInner (비율 유지, 칸 안에 맞춤)
  return { position, alignment: 0, boundsType: 2, bounds: { x: Math.max(2, Math.round(src.w * canvas.width)), y: Math.max(2, Math.round(src.h * canvas.height)) }, scale, rotation };
}

/** 세로 화면 항목 위치 (넣지 않을 소스면 null). 세로 화면은 늘 칸 안에 비율을 지켜 맞춘다 (위젯 화면 크기는 가로 칸 기준이라)
 *  장면 소스는 넣은 장면의 가로 화면 항목만 그려지므로 세로 화면에는 넣지 않는다 */
export function planVertical(src: EngineSource, plan: InputPlan) {
  if (!src.v || src.display === 'horizontal' || plan.type.startsWith('scene:')) return null;
  return planTransform({ ...src, ...src.v }, { ...plan, fit: 'fit' }, VCANVAS);
}

/** 가로 화면 항목이 보이는지 (세로 전용 소스는 가로에서 숨긴다) */
export const horizontalVisible = (src: EngineSource) => src.visible && src.display !== 'vertical';

// ------------------------------------------------------------------ 인코더

/** 인코더 설정값 → OBS 인코더 id 후보 (앞에서부터 이 PC에 있는 것을 쓴다) */
export const ENCODER_IDS: Record<Exclude<StreamSettings['encoder'], 'auto'>, string[]> = {
  qsv: ['obs_qsv11_v2', 'obs_qsv11'],
  nvenc: ['obs_nvenc_h264_tex', 'jim_nvenc', 'ffmpeg_nvenc'],
  amf: ['h264_texture_amf', 'amd_amf_h264'],
  x264: ['obs_x264'],
};

/** 자동: 인텔 QuickSync → NVIDIA → AMD → 소프트웨어(x264) */
export function pickEncoder(pref: StreamSettings['encoder'], available: string[]): string {
  const order: (keyof typeof ENCODER_IDS)[] = pref === 'auto' ? ['qsv', 'nvenc', 'amf', 'x264'] : [pref, 'x264'];
  for (const k of order) {
    const id = ENCODER_IDS[k].find((x) => available.includes(x));
    if (id) return id;
  }
  return 'obs_x264';
}

export const ENCODER_LABEL: Record<string, string> = {
  obs_qsv11_v2: '인텔 QuickSync',
  obs_qsv11: '인텔 QuickSync',
  obs_nvenc_h264_tex: 'NVIDIA NVENC',
  jim_nvenc: 'NVIDIA NVENC',
  ffmpeg_nvenc: 'NVIDIA NVENC',
  h264_texture_amf: 'AMD AMF',
  amd_amf_h264: 'AMD AMF',
  obs_x264: '소프트웨어 (x264)',
};

/** 오디오 미터: dB(-60~0) → 0~1 */
export const dbToLevel = (db: number) => (Number.isFinite(db) ? Math.max(0, Math.min(1, (db + 60) / 60)) : 0);

/** 송출 해상도 문자열 → 숫자 */
export function parseResolution(r: string): { width: number; height: number } {
  const m = /^(\d+)x(\d+)$/.exec(r);
  return m ? { width: Number(m[1]), height: Number(m[2]) } : { width: 1280, height: 720 };
}

/** OBS 출력 오류 코드 → 쉬운 문구 */
export function outputErrorText(code: number, error: string, kind: 'stream' | 'record' = 'stream'): string {
  // 녹화·리플레이 버퍼: 서버 관련 코드는 해당하지 않으니 녹화용 문구로
  if (kind === 'record') {
    if (code === -7) return '디스크 공간이 부족해요. 녹화 폴더의 공간을 비워 주세요.';
    if (code === -8 || code === -65) return '인코더를 시작하지 못했어요. 설정 › 출력에서 녹화 인코더를 소프트웨어(x264)로 바꿔 보세요.';
    if (code === -1 || code === -2 || code === -3) return '녹화 파일을 만들지 못했어요. 설정 › 출력의 녹화 폴더를 확인해 주세요.';
    return error ? `녹화 오류: ${error}` : `녹화 오류 (코드 ${code})`;
  }
  switch (code) {
    case -1:
      return '송출 주소가 잘못됐어요. 설정 › 방송의 서버 주소를 확인해 주세요.';
    case -2:
      return '방송 서버에 연결하지 못했어요. 인터넷 연결과 스트림 키를 확인해 주세요.';
    case -3:
      return '방송 서버가 스트림 키를 받지 않았어요. 스트림 키를 다시 확인해 주세요.';
    case -5:
      return '방송 서버와 연결이 끊겼어요.';
    case -7:
      return '디스크 공간이 부족해요.';
    case -8:
    case -65:
      return '인코더를 시작하지 못했어요. 설정 › 출력에서 인코더를 소프트웨어(x264)로 바꿔 보세요.';
    default:
      return error ? `송출 오류: ${error}` : `송출 오류 (코드 ${code})`;
  }
}

// ------------------------------------------------------------------ 장면 안에 장면

type NestSource = { id?: string; kind: string; options?: Record<string, string | number | boolean> };
type NestScene = { id: string; sources: NestSource[] };

/** 장면 소스가 보여 주는 장면 id (장면 소스가 아니면 '') */
export const nestedSceneId = (src: NestSource) => (src.kind === 'scene' && typeof src.options?.scene === 'string' ? src.options.scene : '');

/** from 장면이 (안에 넣은 장면을 따라가며) to 장면을 보여 주는지 */
/** 엔진이 실제로 넣을 장면 넣기 ("장면id/소스id"). 앞에서부터 받아들이고, 이미 받아들인 것과 돌고 도는 넣기가 되는 것만 뺀다
 *  (화면에서는 canNestScene이 막지만, 저장된 데이터가 꼬여 있어도 한쪽은 보이게) */
export function acceptedNesting(scenes: NestScene[]): Set<string> {
  const ok = new Set<string>();
  const graph: NestScene[] = scenes.map((sc) => ({ id: sc.id, sources: [] }));
  for (const sc of scenes) {
    const g = graph.find((x) => x.id === sc.id)!;
    for (const src of sc.sources) {
      const id = nestedSceneId(src);
      if (!id || !scenes.some((x) => x.id === id) || sceneReaches(graph, id, sc.id)) continue;
      ok.add(`${sc.id}/${src.id}`);
      g.sources.push(src);
    }
  }
  return ok;
}

export function sceneReaches(scenes: NestScene[], from: string, to: string, seen = new Set<string>()): boolean {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  const sc = scenes.find((x) => x.id === from);
  return !!sc?.sources.some((x) => {
    const id = nestedSceneId(x);
    return !!id && sceneReaches(scenes, id, to, seen);
  });
}

// ------------------------------------------------------------------ 자동 최적화

/** 해상도·FPS별 권장 비트레이트 범위 (유튜브 권장값 기준) */
export function bitrateRangeFor(resolution: StreamSettings['resolution'], fps: number): [number, number] {
  if (resolution === '1920x1080') return fps === 60 ? [4500, 9000] : [3000, 6000];
  return fps === 60 ? [2250, 6000] : [1500, 4000];
}

/** OBS 인코더 id → 설정의 인코더 값 */
export function encoderKeyOf(id: string): StreamSettings['encoder'] {
  for (const [k, ids] of Object.entries(ENCODER_IDS)) if (ids.includes(id)) return k as StreamSettings['encoder'];
  return 'auto';
}

/** 추천값 → 설정 칸 (해상도는 1080p/720p, FPS는 60/30, 비트레이트는 500 단위로 권장 범위 안) */
export function optimizeToSettings(r: { width: number; height: number; fps: number; bitrate: number; encoderId: string }) {
  const resolution: StreamSettings['resolution'] = r.width >= 1600 || r.height >= 900 ? '1920x1080' : '1280x720';
  const fps: 30 | 60 = r.fps >= 50 ? 60 : 30;
  const [lo, hi] = bitrateRangeFor(resolution, fps);
  const bitrate = Math.min(hi, Math.max(lo, Math.round(r.bitrate / 500) * 500));
  return { resolution, fps, bitrate, encoder: encoderKeyOf(r.encoderId) };
}

/**
 * 엔진 측정을 못 할 때의 추정: 하드웨어 인코더가 있으면 1080p, 없으면 CPU 코어 수로 720p 60/30.
 * 함께 송출이 있으면 업로드가 늘어나므로 비트레이트를 범위 아래쪽으로.
 */
export function estimateSettings(encoders: string[], cores: number, targets: number): Omit<Extract<OptimizeResult, { ok: true }>, 'ok' | 'source'> {
  const hw = (['nvenc', 'qsv', 'amf'] as const).find((k) => ENCODER_IDS[k].some((id) => encoders.includes(id)));
  const encoderId = hw ? ENCODER_IDS[hw].find((id) => encoders.includes(id))! : 'obs_x264';
  const [width, height, fps] = hw ? [1920, 1080, 60] : cores >= 8 ? [1280, 720, 60] : [1280, 720, 30];
  const [lo, hi] = bitrateRangeFor(width === 1920 ? '1920x1080' : '1280x720', fps);
  const bitrate = Math.round((targets > 0 ? lo + (hi - lo) * 0.3 : lo + (hi - lo) * 0.6) / 500) * 500;
  const warnings = ['인터넷 속도는 재지 않았어요. 방송 중 끊긴 프레임이 늘면 비트레이트를 낮춰 주세요.'];
  if (!hw) warnings.push('하드웨어 인코더가 없어 컴퓨터(CPU)로 압축해요. 게임과 같이 하면 버거울 수 있어요.');
  return { width, height, fps, bitrate, encoderId, confidence: 'low', warnings };
}