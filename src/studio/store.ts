// 투네이션 스튜디오 상태: 장면·소스·믹서·송출 설정·편집기 배치·위젯 설정·AI 에이전트 대화.
// 화면 배치는 스트림랩스 데스크톱(1.22)을 따르고, 내용은 리모컨 안 방송 스튜디오(2.3~2.8)에서 옮겼다.
// 실제 캡처·인코딩·송출은 방송 엔진(OBS)이 이 상태를 받아 한다 (src/studio/engine.ts, electron/obsEngine.ts).
import { CHEAR_OFF, type ChearInfo, type ChearQuality, type ChearWidgetKind } from '../api/chear';
import { DROPPED_OPTIONS } from './widgets/catalog';
import { createStore } from '../state/store';
import { makeFilter, type FilterType, type SourceFilter } from './filters';
import { cleanTransform, type SourceTransform } from './transform';
import { normalizeTransition, type TransitionSettings } from './transitions';
import { normalizeQuickTransitions, normalizeStudioOptions, planStudioTransition, quickTransitionSettings, tbarRelease, type QuickTransition, type StudioOptions } from './studioMode';
import { normalizeTargets, type StreamTarget } from './streamTargets';
import { normalizeSceneRules, type SceneRules } from './sceneRules';
import { normalizePanels, type PanelId } from './dock/presets';
import type { Tiles } from './dock/types';
import { bitrateRangeFor, nestedSceneId, normalizeRecord, sceneReaches, type MonitorMode, type RecordOptions } from './engineSpec';
import type { HelpResult } from './agentHelp';
import type { Recap } from './streamRecap';
export { nestedSceneId, sceneReaches };

/**
 * 투네이션 위젯 (위젯 메뉴·소스 추가의 [투네이션 위젯] 탭). 투네이션 크리에이터 페이지의 위젯 구성과 같다.
 * - 통합 알림창 하나가 후원 알림(텍스트·음성·영상·룰렛·위시리스트·투표·퀘스트·그림·기프트·럭키박스·플레이 등)과
 *   플랫폼 알림(유튜브·치지직·트위치)을 모두 띄운다 → 룰렛·영상 후원은 따로 위젯이 없다.
 * - 커스텀 사운드는 화면에 보이는 위젯이 아니라 TTS 단어를 소리로 바꾸는 설정이라 소스로 넣지 않는다.
 * - 노래방은 없어진 서비스라 넣지 않는다.
 * - 치어(chear…)는 치어 계정을 연결하면 치어 위젯 페이지를 그대로 띄운다 (electron/chear.ts).
 */
export type WidgetKind =
  | 'toonAlert'
  | 'toonChat'
  | 'toonQr'
  | 'toonGoal'
  | 'toonTotal'
  | 'toonRecent'
  | 'toonEvent'
  | 'toonMini'
  | 'toonRank'
  | 'toonWishlist'
  | 'toonVote'
  | 'toonQuest'
  | 'toonDrawing'
  | 'toonLuckybox'
  | 'toonPlay'
  | 'toonGacha'
  | 'toonWallpaper'
  | 'toonCrew'
  | ChearWidgetKind;
/** 일반 소스 (화면·장치·파일) */
export type MediaKind = 'game' | 'display' | 'window' | 'webcam' | 'image' | 'media' | 'color' | 'text' | 'browser' | 'scene';
export type SourceKind = MediaKind | WidgetKind;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 가로/세로 모드에서 어느 화면에 보이는지 */
export type DisplayTarget = 'both' | 'horizontal' | 'vertical';

export interface StudioSource extends Rect {
  id: string;
  kind: SourceKind;
  name: string;
  visible: boolean;
  locked: boolean;
  /** 가로/세로 모드: 세로 화면(9:16)에서의 위치 (없으면 가로 위치를 세로 화면에 맞춰 자동 배치) */
  v?: Rect;
  /** 가로/세로 모드: 보일 화면 */
  display?: DisplayTarget;
  /** 일반 소스 설정 (텍스트 문구, 캡처 대상 등). 위젯 설정은 widgetSettings(계정 단위)에 있다 */
  options?: Record<string, string | number | boolean>;
  /** 화면 필터 (크로마키·색 보정 등, 위에서부터 차례로 적용) */
  filters?: SourceFilter[];
  /** 회전·뒤집기·자르기 (없으면 그대로) */
  xf?: SourceTransform;
  /** 소스 그룹 (Scene.groups의 id). 같은 그룹 소스는 목록에서 붙어 있다 */
  group?: string;
}

/** 소스 그룹: 소스 목록에서 묶어 접고, 한꺼번에 숨기기·잠그기·옮기기 */
export interface SourceGroup {
  id: string;
  name: string;
  collapsed?: boolean;
}

export interface Scene {
  id: string;
  name: string;
  /** 0번이 맨 위 레이어 */
  sources: StudioSource[];
  groups?: SourceGroup[];
}

/** 장면 컬렉션: 장면 묶음 하나 (예: 게임 방송용, 토크 방송용). 믹서·위젯 설정은 모든 컬렉션이 같이 쓴다 */
export interface SceneCollection {
  id: string;
  name: string;
}
/** 지금 열려 있지 않은 컬렉션의 장면 */
export interface CollectionData {
  scenes: Scene[];
  activeSceneId: string;
}

/** 녹화·리플레이 버퍼 설정 (인코더는 송출 설정을 같이 쓴다) */
export type RecordSettings = Omit<RecordOptions, 'encoder'>;

/** 단축키 바꾸기 (key: 키 이름, '' = 없음, null = 기본으로) */
export function setHotkey(id: string, key: string | null) {
  studioStore.set((s) => {
    const next = { ...s.hotkeys };
    if (key === null) delete next[id];
    else next[id] = key;
    return { hotkeys: next };
  });
}

export function setRecord(patch: Partial<RecordSettings>) {
  studioStore.set((s) => ({ record: normalizeRecord({ ...s.record, ...patch }) }));
}

export interface StreamSettings {
  /** chear: 연결한 치어 계정의 서버 주소·스트림 키를 방송 시작할 때 메인 프로세스가 받아 쓴다 */
  platform: 'youtube' | 'chear' | 'custom';
  method: 'account' | 'key';
  /** 계정 연결(목업): 연결된 채널 이름 */
  channel: string;
  /** 지금 입력한 스트림 키 (메모리에만, 저장하지 않음) */
  key: string;
  /** 이 PC에 기억해 둔 스트림 키가 있음 (키 자체는 메인 프로세스에 암호화 저장, 화면에는 오지 않음) */
  keySaved: boolean;
  /** 치어 계정으로 방송할 수 있음 (연결 상태에서 온 값, 저장하지 않음). recommend: 치어 권장 화질 */
  chear: { recommend: ChearQuality | null } | null;
  /** 스트림 키 기억하기 (설치형) */
  rememberKey: boolean;
  server: string;
  resolution: '1920x1080' | '1280x720';
  verticalResolution: '1080x1920' | '720x1280';
  fps: 30 | 60;
  bitrate: number;
  /** auto = 이 PC에서 되는 하드웨어 인코더를 자동으로 (인텔 QuickSync → NVIDIA → AMD → 소프트웨어) */
  encoder: 'auto' | 'nvenc' | 'x264' | 'qsv' | 'amf';
  title: string;
  privacy: 'public' | 'unlisted' | 'private';
  /** 함께 송출 (여러 플랫폼·세로 화면). streamTargets.ts */
  targets: StreamTarget[];
}

export type LiveState = { state: 'off' } | { state: 'starting' } | { state: 'live'; since: number } | { state: 'stopping' };

/** 계획 카드의 할 일 한 줄 */
export interface PlanItem {
  icon: SourceKind | 'scene' | 'stream' | 'mic' | 'bell' | 'heart' | 'gauge' | 'sparkle';
  name: string;
  desc?: string;
  op: '추가' | '변경' | '삭제';
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'agent';
  text: string;
  /** 실행 계획 카드: 승인 대기 / 적용됨 / 취소됨 / 되돌림 */
  plan?: {
    title: string;
    items: PlanItem[];
    status: 'pending' | 'applied' | 'canceled' | 'undone';
    /** 위험한 일(방송 시작 등): 빨강 카드 + [확인하고 실행] */
    risk?: 'confirm';
    summary?: string;
    sub?: string;
    sceneName?: string;
  };
  /** 방송 전 점검 결과 */
  checks?: { id: string; label: string; ok: boolean; detail: string; fix?: string }[];
  undoable?: boolean;
  /** 그 밖의 카드: 할 수 있는 일 · 장면 고르기 · 감사 목록 · 방송 정리 · 문제 해결 · 비슷한 명령 */
  card?: AgentCard;
}

export type AgentCard =
  | { kind: 'help' }
  | { kind: 'templates'; text: string }
  | { kind: 'thanks' }
  | { kind: 'recap'; recap: Recap }
  | { kind: 'trouble'; result: HelpResult; planId?: string }
  | { kind: 'suggest'; items: { label: string; say: string }[] };

/** 에이전트 설정 (설정 › 일반이 아니라 에이전트 ⋯ 메뉴, 이 PC에 저장) */
export interface AgentPrefs {
  /** 방송 중 마이크가 1분 넘게 꺼져 있으면 알려 주기 */
  micReminder: boolean;
  /** 방송이 끝나면 정리 카드 */
  recap: boolean;
  /** 자리 비울 때 알림도 멈추기 (후원은 쌓였다가 돌아오면 나온다) */
  awayPauseAlerts: boolean;
}

export const DEFAULT_AGENT_PREFS: AgentPrefs = { micReminder: true, recap: true, awayPauseAlerts: true };

export function normalizeAgentPrefs(v: unknown): AgentPrefs {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<AgentPrefs>;
  const b = (k: keyof AgentPrefs) => (typeof o[k] === 'boolean' ? o[k]! : DEFAULT_AGENT_PREFS[k]);
  return { micReminder: b('micReminder'), recap: b('recap'), awayPauseAlerts: b('awayPauseAlerts') };
}

/** 자리 비움 중: 돌아올 때 되돌릴 값 */
export interface AwayState {
  since: number;
  sceneId: string;
  /** 자리 비움 장면 */
  awaySceneId: string;
  micMuted: boolean;
  alertsPaused: boolean;
}

/**
 * 믹서 채널 종류
 * - mic / desktop: 기본 마이크 · 데스크톱 소리 (지울 수 없음)
 * - input / output: 다른 마이크·입력 장치 / 다른 스피커·출력 장치
 * - app: 프로그램 하나의 소리만 (게임·음악 앱 등, 윈도우 10 2004 이상)
 * - alert: 투네이션 위젯 소리 (알림음·TTS·영상 후원) 크기
 */
export type ChannelKind = 'mic' | 'desktop' | 'input' | 'output' | 'app' | 'alert';

export interface AudioChannel {
  id: string;
  name: string;
  /** 장치 이름 (화면에 보이는 값) */
  device: string;
  /** 방송 엔진의 장치 id (없으면 기본 장치). 프로그램 소리는 OBS 창 값(제목:클래스:실행 파일) */
  deviceId?: string;
  kind: ChannelKind;
  volume: number;
  muted: boolean;
  /** 소리 필터 (잡음 제거·노이즈 게이트·컴프레서 등) */
  filters?: SourceFilter[];
  /** 모니터링 (없으면 종류별 기본: 위젯 소리는 듣고 내보내기, 나머지는 끄기) */
  monitor?: MonitorMode;
  /** 싱크 맞추기: 이만큼(ms) 늦게 (음수면 빨리) */
  syncMs?: number;
  /** 녹화 트랙 나누기: 이 채널을 따로 담을 트랙 (2~6, 1번 전체 소리에는 늘 들어감) */
  tracks?: number[];
}

/** 에이전트가 방금 바꾼 것: 미리보기 점선 */
export interface AgentHighlight {
  sceneId: string;
  sourceIds: string[];
  newScene: boolean;
  until: number;
}

/** 방송 중 에이전트가 먼저 거는 알림 */
export interface AgentNotice {
  id: string;
  title: string;
  text: string;
  /** 카드 버튼: optimize = [자동 최적화], bitrate = [비트레이트 낮추기 계획], mic = [마이크 켜기] (없으면 bitrate) */
  actions?: ('optimize' | 'bitrate' | 'mic')[];
}

/** 0.4.6까지의 편집기 배치 (4칸 모양). 저장된 값을 기능 창 배치로 옮길 때만 읽는다 */
interface LegacyLayout {
  id: string;
  slots: (string | null)[];
}

export type Page = 'editor' | 'layout' | 'widgets';
/** 위젯을 서비스별로 나눈 탭 */
export type WidgetTab = 'toona' | 'chear';
/** 소스 추가 창의 탭 */
export type SourceTab = 'media' | WidgetTab;
export type SettingsTab = 'general' | 'toonation' | 'chear' | 'stream' | 'output' | 'video' | 'audio' | 'hotkeys' | 'donationScenes' | 'appearance' | 'update' | 'about';
export type DockTab = 'agent';

export type WidgetOptions = Record<string, string | number | boolean>;

export interface StudioState {
  page: Page;
  /** 장면 컬렉션 목록 (지금 컬렉션의 장면은 scenes에, 나머지는 collectionData에) */
  collections: SceneCollection[];
  collectionId: string;
  collectionData: Record<string, CollectionData>;
  /** 장면 컬렉션 관리 창 (import = OBS 장면 가져오기 화면으로 열기) */
  collectionsOpen: null | 'manage' | 'import';
  /** 설정 파일 내보내기·가져오기 창 (collectionId: 그 컬렉션만 내보내기) */
  settingsFile: null | { mode: 'export' | 'import'; collectionId?: string };
  scenes: Scene[];
  /** 편집 중인 장면 (스튜디오 모드가 꺼져 있으면 방송에도 이 장면이 나간다) */
  activeSceneId: string;
  /** 스튜디오 모드: 지금 방송에 나가는 장면 */
  programSceneId: string;
  /** 스튜디오 모드 장면 복제: 전환한 순간의 장면 (미리보기에서 고쳐도 방송은 그대로, 저장하지 않음) */
  programCopy: Scene | null;
  /** 복사본 번호 (엔진에 새 장면으로 알리려고 전환할 때마다 늘린다) */
  programSeq: number;
  /** 검정 화면으로 페이드 중 (다시 누르면 programSceneId로 돌아온다) */
  programBlack: boolean;
  /** 이번 전환에만 쓰는 효과 (빠른 화면 전환). null = 장면 전환 기능 창 효과 */
  transitionRun: TransitionSettings | null;
  /** T바 위치 0~1 (끄는 중이거나 가운데 멈춰 있을 때만, null = 쓰지 않음) */
  tbar: number | null;
  /** 스튜디오 모드 ⋮ 메뉴: 장면 복제 · 전환 후 장면 바꾸기 */
  studioOptions: StudioOptions;
  /** 빠른 화면 전환 버튼 */
  quickTransitions: QuickTransition[];
  selectedSourceId: string | null;
  /** 소스 목록에서 고른 그룹 (미리보기에 그룹 전체 테두리) */
  selectedGroupId: string | null;
  /** 가로/세로 모드에서 선택한 화면 */
  selectedDisplay: 'horizontal' | 'vertical';
  dualOutput: boolean;
  /** 스튜디오 모드: 가로/세로 모드와 동시에 켤 수 없다 (modes.ts, 스트림랩스와 같음) */
  studioMode: boolean;
  /** 스튜디오 모드가 켜진 채로 가로/세로 모드를 켜려 할 때 띄우는 창 */
  modeConflict: boolean;
  /** 튕긴 뒤 방송 이어가기 묻기 (electron/liveResume.ts 요약, 저장하지 않음) */
  resumeOffer: { startedAt: number; targets: { id: string; canvas: 'horizontal' | 'vertical' }[] } | null;
  /** 편집기 기능 창 배치 (OBS 독처럼, 리모컨 위젯처럼): 창 id → 화면 비율 상자. dock/presets.ts */
  panels: Tiles;
  /** 기능 창 잠그기: 옮기기·크기 조절·닫기를 막는다 (OBS '독 잠그기') */
  panelsLocked: boolean;
  /** 추가하려고 가운데 띄운 기능 창 (끌어서 놓을 곳에 놓는다, 저장하지 않음) */
  placingPanel: PanelId | null;
  /** 위젯 설정 (계정 단위: 같은 위젯 소스는 모두 같은 설정, 스트림랩스와 같다) */
  widgetSettings: Record<WidgetKind, WidgetOptions>;
  live: LiveState;
  /** 출력마다 상태 ('main' = 기본 송출, 나머지는 함께 송출 대상 id. 방송 중에만, 저장하지 않음) */
  targetStatus: Record<string, { state: 'off' | 'starting' | 'live' | 'reconnecting' | 'stopping'; error?: string; /** 나가기 시작한 시각 */ since?: number; /** 기본 송출 압축을 같이 씀 */ shared?: boolean }>;
  recording: { since: number } | null;
  /** 녹화·리플레이 버퍼 설정 (설정 › 출력) */
  record: RecordSettings;
  /** 바꾼 단축키 (동작 id → 키 이름, '' = 없음). 없는 동작은 기본 키 (hotkeys.ts) */
  hotkeys: Record<string, string>;
  /** 프로그램이 뒤에 있어도 단축키 쓰기 (Ctrl·Alt 조합, F키, 숫자패드만) */
  globalHotkeys: boolean;
  /** 후원 연동 장면 전환 규칙 (sceneRules.ts) */
  sceneRules: SceneRules;
  /** 리플레이 버퍼 (방금 장면 저장) */
  replay: 'off' | 'starting' | 'live' | 'stopping';
  /** 가상 카메라 */
  vcam: 'off' | 'starting' | 'live';
  stats: { fps: number; kbps: number; cpu: number; dropped: number };
  mixer: AudioChannel[];
  stream: StreamSettings;
  // 창·모달
  settingsTab: SettingsTab | null;
  /** 위젯 설정 창: 위젯 종류 */
  /** 치어 계정 연결 상태 (chearLink.ts) */
  chear: ChearInfo;
  widgetEditor: WidgetKind | null;
  /** 소스 추가 창 (스트림랩스 Source Showcase) */
  /** 위젯 페이지에서 보고 있는 탭 (저장하지 않음) */
  widgetTab: WidgetTab;
  addSource: { tab: SourceTab; pick: SourceKind | null } | null;
  /** 소스 속성 창 (일반 소스) */
  sourceEditor: string | null;
  /** 필터 창: 소스(지금 장면) 또는 믹서 채널 */
  filterEditor: FilterTarget | null;
  /** 변형 편집 창 (소스 id) */
  transformEditor: string | null;
  /** 오디오 채널 설정 창 (채널 id) */
  channelEditor: string | null;
  /** 장면 전환 효과 (스튜디오 모드 [전환]·장면 바꾸기에 쓰임) */
  transition: TransitionSettings;
  /** 장면 전환 효과 창 */
  transitionOpen: boolean;
  goLiveOpen: boolean;
  /** 통계 창 · 자동 최적화 창 */
  statsOpen: boolean;
  optimizeOpen: boolean;
  /** 소스 오른쪽 클릭 메뉴 (화면 좌표) */
  contextMenu: { x: number; y: number; sourceId: string } | null;
  /** 소스 목록에서 이름 바꾸는 중인 소스 */
  renamingSourceId: string | null;
  /** 소스 삭제 확인 */
  confirmDeleteId: string | null;
  /** 첫 실행 안내 (로그인 → 장면 → 스트림 키) */
  onboarding: boolean;
  /** 오른쪽 도크 (AI 에이전트) */
  dock: { open: boolean; tab: DockTab };
  agent: AgentMessage[];
  agentBusy: boolean;
  agentFocus: number;
  highlight: AgentHighlight | null;
  notice: AgentNotice | null;
  checksRun: boolean;
  agentPrefs: AgentPrefs;
  /** 감사 인사를 한 후원 id (이번 실행 동안) */
  agentThanked: string[];
  away: AwayState | null;
  /** 지금 방송 시작 시각 · 마지막 방송 (정리 카드·상황 판단) */
  lastLive: { since: number; until: number | null } | null;
}

let seq = 1;
export const sid = (p = 's') => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

export interface KindMeta {
  label: string;
  desc: string;
  widget?: boolean;
  defaultRect: [number, number, number, number];
}

export const KIND_META: Record<SourceKind, KindMeta> = {
  game: { label: '게임 캡처', desc: 'League of Legends', defaultRect: [0, 0, 1, 1] },
  display: { label: '화면 캡처', desc: '모니터 1 · 2560×1440', defaultRect: [0, 0, 1, 1] },
  window: { label: '창 캡처', desc: 'Chrome', defaultRect: [0.1, 0.1, 0.8, 0.8] },
  webcam: { label: '웹캠', desc: 'HD Webcam C920', defaultRect: [0.74, 0.66, 0.24, 0.3] },
  image: { label: '이미지', desc: '대기화면.png', defaultRect: [0.35, 0.35, 0.3, 0.3] },
  media: { label: '미디어', desc: '동영상·음악 파일', defaultRect: [0.25, 0.25, 0.5, 0.5] },
  color: { label: '단색', desc: '색으로 채운 판', defaultRect: [0.3, 0.3, 0.4, 0.4] },
  text: { label: '텍스트', desc: '텍스트', defaultRect: [0.03, 0.88, 0.4, 0.08] },
  browser: { label: '브라우저 소스', desc: '웹페이지', defaultRect: [0.25, 0.25, 0.5, 0.5] },
  scene: { label: '장면', desc: '다른 장면을 통째로 넣기', defaultRect: [0.6, 0.6, 0.36, 0.36] },
  toonAlert: { label: '통합 알림창', desc: '후원·플랫폼 알림', widget: true, defaultRect: [0.3, 0.05, 0.4, 0.3] },
  toonChat: { label: '채팅창', desc: '실시간 채팅', widget: true, defaultRect: [0.02, 0.3, 0.24, 0.55] },
  toonQr: { label: '후원 QR코드', desc: '후원 페이지 QR', widget: true, defaultRect: [0.84, 0.6, 0.14, 0.33] },
  toonGoal: { label: '후원 목표', desc: '진행 막대', widget: true, defaultRect: [0.02, 0.03, 0.22, 0.08] },
  toonTotal: { label: '후원 누적 금액', desc: '기간 누적 금액', widget: true, defaultRect: [0.02, 0.12, 0.24, 0.07] },
  toonRecent: { label: '최근 알림', desc: '흐르는 최근 후원', widget: true, defaultRect: [0, 0.93, 1, 0.06] },
  toonEvent: { label: '이벤트', desc: '후원·알림 목록', widget: true, defaultRect: [0.74, 0.3, 0.24, 0.45] },
  toonMini: { label: '미니후원', desc: '소액 후원 흘러가기', widget: true, defaultRect: [0, 0.12, 1, 0.5] },
  toonRank: { label: '후원 랭킹', desc: '후원 금액 순위', widget: true, defaultRect: [0.02, 0.03, 0.2, 0.3] },
  toonWishlist: { label: '위시리스트', desc: '원하는 선물 목록', widget: true, defaultRect: [0.72, 0.05, 0.26, 0.32] },
  toonVote: { label: '투표', desc: '시청자 투표', widget: true, defaultRect: [0.74, 0.4, 0.24, 0.22] },
  toonQuest: { label: '퀘스트', desc: '도네이터 요청 수행', widget: true, defaultRect: [0.35, 0.04, 0.3, 0.13] },
  toonDrawing: { label: '그림 후원', desc: '도네이터 그림', widget: true, defaultRect: [0.33, 0.18, 0.34, 0.56] },
  toonLuckybox: { label: '럭키박스', desc: '럭키박스 후원', widget: true, defaultRect: [0.36, 0.2, 0.28, 0.32] },
  toonPlay: { label: '플레이', desc: '퀴즈 후원', widget: true, defaultRect: [0.32, 0.2, 0.36, 0.38] },
  toonGacha: { label: '뽑기 후원', desc: '뽑기 당첨', widget: true, defaultRect: [0.38, 0.2, 0.24, 0.42] },
  toonWallpaper: { label: '벽지', desc: '고른 후원 모아 붙이기', widget: true, defaultRect: [0.1, 0.1, 0.8, 0.8] },
  toonCrew: { label: '크루 후원', desc: '크루 멤버 순위', widget: true, defaultRect: [0.76, 0.03, 0.22, 0.35] },
  chearAlert: { label: '치어 후원 알림창', desc: '치어 후원·구독 알림', widget: true, defaultRect: [0.3, 0.05, 0.4, 0.4] },
  chearChat: { label: '치어 채팅창', desc: '치어 실시간 채팅', widget: true, defaultRect: [0.02, 0.3, 0.24, 0.55] },
};

export const WIDGET_KINDS: WidgetKind[] = ['toonAlert', 'toonChat', 'toonQr', 'toonGoal', 'toonTotal', 'toonRecent', 'toonEvent', 'toonMini', 'toonRank', 'toonWishlist', 'toonVote', 'toonQuest', 'toonDrawing', 'toonLuckybox', 'toonPlay', 'toonGacha', 'toonWallpaper', 'toonCrew', 'chearAlert', 'chearChat'];
export const MEDIA_KINDS: MediaKind[] = ['game', 'display', 'window', 'webcam', 'image', 'media', 'color', 'text', 'browser', 'scene'];
export const isWidget = (k: SourceKind): k is WidgetKind => !!KIND_META[k].widget;

export const DEFAULT_WIDGET_SETTINGS: Record<WidgetKind, WidgetOptions> = {
  toonAlert: {
    layout: 'above',
    effect: 'bounce',
    effectOut: 'fade',
    textAnim: 'pulse',
    duration: 5,
    fontSize: 28,
    textColor: '#ffffff',
    highlight: '#18c9ff',
    template: '{닉네임}님이 {금액}캐시 후원!',
    presetOn: true,
    minAmount: 1000,
    amountRule: 'min',
    tts: true,
    ttsVoice: '여성 1',
    sound: '기본 알림음',
    soundVolume: 70,
    // 후원 알림 종류
    alertText: true,
    alertGame: true,
    alertSignature: true,
    alertVoice: true,
    alertVideo: true,
    alertRoulette: true,
    alertWishlist: true,
    alertVote: true,
    alertQuest: true,
    alertDrawing: true,
    alertGift: true,
    alertLuckybox: true,
    alertPlay: true,
    videoMax: 60,
    // 플랫폼 알림
    ytSuperchat: true,
    ytSponsor: true,
    chzzkSubscribe: true,
    chzzkCheese: true,
    twitchSubscribe: true,
    twitchFollow: true,
    twitchBits: true,
    twitchGiftSub: true,
    twitchGiftSubCount: true,
    twitchRaid: true,
  },
  toonChat: { source: 'all', style: 'line-box', fontSize: 20, lines: 8, nickColorOn: false, nickColor: '#18c9ff', nickBg: 'dark', fadeOut: 0, hideIcons: false, hiddenNicks: 'Nightbot, MooBot, StreamElements', background: '#000000', bgOpacity: 60, showBadges: true },
  toonQr: { caption: 'QR로 후원하기', fg: '#000000', bg: '#ffffff', showCaption: true },
  toonGoal: { title: '오늘의 후원 목표', target: 500000, current: 190000, endDate: '', layout: 'standard', showPercent: true, barColor: '#18c9ff', barBg: '#ffffff', textColor: '#ffffff', thickness: 40, outline: true },
  toonTotal: { title: '후원누적금액', template: '{금액}원', startDate: '', endDate: '', fontSize: 24, titleColor: '#ffffff', valueColor: '#18c9ff' },
  toonRecent: { source: 'all', template: '{닉네임}: {금액}원 기부!', count: 5, gap: 10, speed: 2, fontSize: 24, textColor: '#ffffff', nickColor: '#18c9ff', background: '#000000', bgOpacity: 0 },
  toonEvent: { style: 'line-none', order: 'bottomUp', fontSize: 20, textColor: '#ffffff', nickColorOn: false, nickColor: '#ff0000', lines: 20, fadeOut: 0, hideIcons: false, showDonation: true, showTwitch: true, showYoutube: false, showChzzk: true },
  toonMini: { style: 'scroll', direction: 'rtl', speed: 2, startPos: 'random', duration: 3, showAmount: false, showNick: false, nickColorOn: false, nickColor: '#ffffff', donorColor: false, minCash: 100, minCashColor: 500, fontSize: 48, textColor: '#ffffff' },
  toonRank: { style: 'simple', title: '후원랭킹', nameType: 'account', period: 'month', showAmount: true, rows: 5, firstColor: '#ffffff', otherColor: '#ffffff', titleColor: '#ffffff', fontSize: 24 },
  toonWishlist: { title: '내 위시리스트', items: '그래픽카드, 메인보드, CPU', background: '#808080', opacity: 80, titleColor: '#ffffff', donorColor: '#18c9ff', itemColor: '#18c9ff' },
  toonVote: { showPercent: true, showCount: true, barColor: '#18c9ff', fontSize: 18 },
  toonQuest: { style: 'fancy', background: '#000000', bgOpacity: 40, titleColor: '#ffffff', timeColor: '#ffffff', prizeColor: '#ffffff', minCash: 3000, cancelPenalty: 10, failPenaltyCreator: 10, failPenaltyDonor: 10, maxCount: 5, interval: 60, extendTime: true, creatorDecide: true },
  toonDrawing: { playSeconds: 3, showSeconds: 3, limitOn: true, limitMinutes: 30, minCash: 1000, cashPerL: 100, maxInk: 80 },
  toonLuckybox: { bgOpacity: 100, nickColor: '#18c9ff', prizeColor: '#ffffff', fontScale: 'normal', minPrize: 5000, loseRate: 10, refundMinutes: '60' },
  toonPlay: { previewGame: 'initial', bgm: true, bgOpacity: 100, nickColor: '#18c9ff', prizeColor: '#ffffff', fontScale: 'normal', minPrize: 5000, wrongRate: 10, refundMinutes: '60' },
  toonGacha: { showRemain: true, fontSize: 22, highlight: '#ffd84d' },
  toonWallpaper: { columns: 4, cardColor: '#fff6b3', cardOpacity: 90, showNick: true },
  toonCrew: { rows: 5, showScore: true, period: 'today' },
  chearAlert: {},
  // 치어 스튜디오의 방송 화면용 채팅 기본값과 같다
  chearChat: { theme: 'transparent', fontSize: 14, badges: true, donation: true, fade: 0 },
};

/** 소스 행 설명줄 */
export const sourceDesc = (s: StudioSource) =>
  isWidget(s.kind) ? '위젯 · 자동 연결' : s.kind === 'text' ? String(s.options?.text ?? '텍스트') : s.kind === 'color' ? String(s.options?.color ?? '') : s.options?.target ? String(s.options.target) : KIND_META[s.kind].desc;

export const DEFAULT_OPTIONS: Partial<Record<MediaKind, Record<string, string | number | boolean>>> = {
  text: { text: '오늘도 와 주셔서 감사합니다!', fontSize: 44, color: '#ffffff' },
  browser: { url: 'https://toon.at', width: 800, height: 600 },
  media: { loop: true, restart: true },
  color: { color: '#1f2937' },
};

export function makeSource(kind: SourceKind, rect?: Partial<Rect>): StudioSource {
  const [x, y, w, h] = KIND_META[kind].defaultRect;
  const opts = isWidget(kind) ? undefined : DEFAULT_OPTIONS[kind];
  return { id: sid(), kind, name: KIND_META[kind].label, visible: true, locked: false, display: 'both', x, y, w, h, ...rect, options: opts ? { ...opts } : undefined };
}

// ------------------------------------------------------------------ 장면 안에 장면

/** host 장면 안에 target 장면을 넣어도 되는지 (자기 자신·서로 돌고 도는 넣기는 안 됨) */
export const canNestScene = (scenes: Scene[], host: string, target: string) => host !== target && scenes.some((x) => x.id === target) && !sceneReaches(scenes, target, host);

// ------------------------------------------------------------------ 처음 장면

const notice = makeSource('text', { x: 0.03, y: 0.88, w: 0.4, h: 0.07 });
notice.name = '방송 공지 텍스트';
notice.visible = false;
notice.options = { ...notice.options, text: '오늘은 9시까지 방송해요' };
const screen = makeSource('display');
screen.locked = true;
const talk: Scene = {
  id: 'scene-talk',
  name: '토크 방송',
  sources: [makeSource('toonAlert', { x: 0.31, y: 0.06, w: 0.4, h: 0.3 }), makeSource('toonChat', { x: 0.7, y: 0.2, w: 0.26, h: 0.64 }), notice, makeSource('webcam', { x: 0.06, y: 0.2, w: 0.58, h: 0.64 }), screen],
};
const waiting: Scene = { id: 'scene-wait', name: '방송 대기 화면', sources: [makeSource('text', { x: 0.25, y: 0.45, w: 0.5, h: 0.1 }), makeSource('image', { x: 0, y: 0, w: 1, h: 1 })] };
waiting.sources[0].options = { ...waiting.sources[0].options, text: '잠시 후 방송이 시작됩니다' };

/**
 * 장면·소스·오디오·송출 설정·배치·위젯 설정을 이 PC(localStorage)에 남긴다.
 * 스트림 키는 여기에 남기지 않는다 (기억하기는 메인 프로세스가 윈도우 보안 저장소로 암호화해 저장, src/studio/streamKey.ts).
 */
const SAVE_KEY = 'toona.studio';
/** 설정 창에서 뺀 칸의 옛 저장값은 버린다 (기본값으로) */
export const withoutDropped = (kind: WidgetKind, o: WidgetOptions = {}): WidgetOptions => Object.fromEntries(Object.entries(o).filter(([k]) => !DROPPED_OPTIONS[kind]?.includes(k)));

type Saved = Pick<StudioState, 'agentPrefs' | 'scenes' | 'activeSceneId' | 'mixer' | 'stream' | 'record' | 'hotkeys' | 'globalHotkeys' | 'sceneRules' | 'panels' | 'panelsLocked' | 'widgetSettings' | 'dualOutput' | 'transition' | 'studioOptions' | 'quickTransitions' | 'collections' | 'collectionId' | 'collectionData'>;
function loadSaved(): Partial<Saved> & { layout?: LegacyLayout } {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(SAVE_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<Saved> & { layout?: LegacyLayout }) : {};
    if (!(Array.isArray(v.scenes) && v.scenes.length && Array.isArray(v.mixer))) return {};
    // 저장 파일 일부가 깨졌어도 켤 때마다 흰 화면이 되지 않게: 장면마다 소스 목록이 배열인지 다듬는다
    const fix = (list: unknown): Scene[] =>
      (Array.isArray(list) ? list : []).filter((x): x is Scene => !!x && typeof x === 'object' && typeof (x as Scene).id === 'string').map((x) => (Array.isArray(x.sources) ? x : { ...x, sources: [] }));
    v.scenes = fix(v.scenes);
    if (!v.scenes.length) return {};
    if (v.collectionData && typeof v.collectionData === 'object') v.collectionData = Object.fromEntries(Object.entries(v.collectionData).map(([id, d]) => [id, { ...d, scenes: fix(d?.scenes) }]));
    return v;
  } catch {
    return {};
  }
}
/**
 * 0.2.7 이하에 있던 위젯 옮기기 (투네이션 위젯 구성에 맞춤):
 * 후원 자막 → 최근 알림, 룰렛·영상 후원 → 통합 알림창(같은 장면에 이미 있으면 뺀다).
 */
export function migrateWidgetSources(scenes: Scene[]): Scene[] {
  return scenes.map((sc) => {
    let hasAlert = sc.sources.some((x) => x.kind === 'toonAlert');
    const sources: StudioSource[] = [];
    for (const x of sc.sources) {
      const k = x.kind as string;
      if (k === 'toonTicker') sources.push({ ...x, kind: 'toonRecent', name: x.name === '후원 자막' ? '최근 알림' : x.name });
      else if (k === 'toonRoulette' || k === 'toonVideo') {
        if (hasAlert) continue;
        hasAlert = true;
        sources.push({ ...x, kind: 'toonAlert', name: '통합 알림창' });
      } else if (k in KIND_META) sources.push(x);
    }
    return sources.length === sc.sources.length && sources.every((x, i) => x === sc.sources[i]) ? sc : { ...sc, sources };
  });
}

const saved = (() => {
  const v = loadSaved();
  if (v.scenes) v.scenes = migrateWidgetSources(v.scenes);
  if (v.collectionData) v.collectionData = Object.fromEntries(Object.entries(v.collectionData).map(([id, d]) => [id, { ...d, scenes: migrateWidgetSources(d.scenes ?? []) }]));
  return v;
})();

/** 첫 실행 안내를 본 적 있는지 */
export const ONBOARDED_KEY = 'toona.studio.onboarded';
function readFlag(key: string) {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}
export function finishOnboarding() {
  try {
    localStorage.setItem(ONBOARDED_KEY, '1');
  } catch {
    /* noop */
  }
  studioStore.set({ onboarding: false });
}
/** 저장된 컬렉션 목록 다듬기 (0.2.6 이하는 컬렉션이 없어 지금 장면을 '기본 장면' 컬렉션으로) */
function loadCollections(v: Partial<Saved>): Pick<StudioState, 'collections' | 'collectionId' | 'collectionData'> {
  const list = Array.isArray(v.collections) ? v.collections.filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string') : [];
  if (!list.length || !list.some((c) => c.id === v.collectionId)) return { collections: [{ id: 'col-default', name: '기본 장면' }], collectionId: 'col-default', collectionData: {} };
  const data: Record<string, CollectionData> = {};
  for (const c of list) {
    const d = v.collectionData?.[c.id];
    if (c.id !== v.collectionId) data[c.id] = d && Array.isArray(d.scenes) && d.scenes.length ? d : { scenes: [{ id: sid('scene'), name: '장면 1', sources: [] }], activeSceneId: '' };
  }
  return { collections: list, collectionId: v.collectionId!, collectionData: data };
}

const firstScene = saved.scenes?.some((x) => x.id === saved.activeSceneId) ? saved.activeSceneId! : (saved.scenes?.[0].id ?? talk.id);

export const studioStore = createStore<StudioState>({
  page: 'editor',
  ...loadCollections(saved),
  collectionsOpen: null,
  settingsFile: null,
  scenes: saved.scenes ?? [talk, waiting],
  activeSceneId: firstScene,
  programSceneId: firstScene,
  programCopy: null,
  programSeq: 0,
  programBlack: false,
  transitionRun: null,
  tbar: null,
  studioOptions: normalizeStudioOptions(saved.studioOptions),
  quickTransitions: normalizeQuickTransitions(saved.quickTransitions),
  selectedSourceId: null,
  selectedGroupId: null,
  selectedDisplay: 'horizontal',
  dualOutput: saved.dualOutput ?? false,
  studioMode: false,
  modeConflict: false,
  resumeOffer: null,
  // 0.4.6까지의 4칸 배치(saved.layout)는 기능 창 배치로 옮긴다
  panels: normalizePanels(saved.panels, saved.layout),
  panelsLocked: saved.panelsLocked === true,
  placingPanel: null,
  widgetSettings: Object.fromEntries(Object.entries(DEFAULT_WIDGET_SETTINGS).map(([k, v]) => [k, { ...v, ...withoutDropped(k as WidgetKind, saved.widgetSettings?.[k as WidgetKind]) }])) as Record<WidgetKind, WidgetOptions>,
  live: { state: 'off' },
  targetStatus: {},
  recording: null,
  record: normalizeRecord(saved.record),
  hotkeys: saved.hotkeys && typeof saved.hotkeys === 'object' ? Object.fromEntries(Object.entries(saved.hotkeys).filter(([, v]) => typeof v === 'string')) : {},
  globalHotkeys: saved.globalHotkeys === true,
  sceneRules: normalizeSceneRules(saved.sceneRules),
  replay: 'off',
  vcam: 'off',
  stats: { fps: 0, kbps: 0, cpu: 0, dropped: 0 },
  mixer: migrateMixer(saved.mixer) ?? [
    { id: 'desktop', name: '데스크톱 소리', device: '스피커 (Realtek)', kind: 'desktop', volume: 64, muted: false },
    { id: 'mic', name: '마이크', device: 'USB 마이크 (Yeti)', kind: 'mic', volume: 80, muted: false },
  ],
  stream: {
    platform: 'youtube',
    method: 'key',
    channel: '',
    server: 'rtmp://a.rtmp.youtube.com/live2',
    // 노트북 기준 기본값: 720p 30fps (유튜브 권장 1,500~4,000kbps), 인코더 자동
    resolution: '1280x720',
    verticalResolution: '720x1280',
    fps: 30,
    bitrate: 4000,
    encoder: 'auto',
    title: '',
    privacy: 'public',
    rememberKey: true,
    ...saved.stream,
    targets: normalizeTargets(saved.stream?.targets),
    key: '',
    // 저장 여부는 켤 때 메인 프로세스에 물어본다 (src/studio/streamKey.ts)
    keySaved: false,
    chear: null,
  },
  chear: CHEAR_OFF,
  settingsTab: null,
  widgetEditor: null,
  widgetTab: 'toona',
  addSource: null,
  sourceEditor: null,
  filterEditor: null,
  transformEditor: null,
  channelEditor: null,
  transition: normalizeTransition(saved.transition),
  transitionOpen: false,
  goLiveOpen: false,
  statsOpen: false,
  optimizeOpen: false,
  contextMenu: null,
  renamingSourceId: null,
  confirmDeleteId: null,
  onboarding: !readFlag(ONBOARDED_KEY),
  dock: { open: false, tab: 'agent' },
  agent: [
    {
      id: 'hello',
      role: 'agent',
      text: '안녕하세요, 방송 도우미예요. 방송 준비부터 방송 중 급한 일, 문제 해결, 방송 뒤 정리까지 말로 시켜 주세요. 바꾸는 일은 먼저 보여 드리고, 승인해야 적용해요.',
    },
  ],
  agentBusy: false,
  agentFocus: 0,
  highlight: null,
  notice: null,
  checksRun: false,
  agentPrefs: normalizeAgentPrefs(saved.agentPrefs),
  agentThanked: [],
  away: null,
  lastLive: null,
});

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let lastSaved: Saved | null = null;
const SAVED_KEYS: (keyof Saved)[] = ['agentPrefs', 'scenes', 'activeSceneId', 'mixer', 'stream', 'record', 'hotkeys', 'globalHotkeys', 'sceneRules', 'panels', 'panelsLocked', 'widgetSettings', 'dualOutput', 'transition', 'studioOptions', 'quickTransitions', 'collections', 'collectionId', 'collectionData'];
studioStore.subscribe(() => {
  const s = studioStore.get();
  if (lastSaved && SAVED_KEYS.every((k) => lastSaved![k] === s[k])) return;
  lastSaved = Object.fromEntries(SAVED_KEYS.map((k) => [k, s[k]])) as unknown as Saved;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ ...lastSaved, stream: { ...lastSaved!.stream, key: '' } }));
    } catch {
      /* 저장 실패는 무시 */
    }
  }, 400);
});

// ------------------------------------------------------------------ 편의 함수

export const activeScene = (s = studioStore.get()) => s.scenes.find((x) => x.id === s.activeSceneId) ?? s.scenes[0];
/** 방송에 나가는 장면: 스튜디오 모드면 따로 고른 장면, 아니면 편집 중인 장면 */
export const programScene = (s = studioStore.get()) => {
  if (!s.studioMode) return activeScene(s);
  // 장면 복제: 전환한 순간의 장면 (미리보기에서 고친 것은 다시 전환해야 나간다)
  if (s.programCopy && s.programCopy.id === s.programSceneId) return s.programCopy;
  return s.scenes.find((x) => x.id === s.programSceneId) ?? activeScene(s);
};

export function updateScene(sceneId: string, fn: (scene: Scene) => Scene) {
  studioStore.set((s) => ({ scenes: s.scenes.map((x) => (x.id === sceneId ? fn(x) : x)) }));
}

export function updateSource(id: string, patch: Partial<StudioSource>) {
  const scene = activeScene();
  updateScene(scene.id, (sc) => ({ ...sc, sources: sc.sources.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
}

/** 여러 소스를 한 번에 바꾸기 (그룹 옮기기·크기 조절) */
export function updateSources(patches: Record<string, Partial<StudioSource>>) {
  updateScene(activeScene().id, (sc) => ({ ...sc, sources: sc.sources.map((x) => (patches[x.id] ? { ...x, ...patches[x.id] } : x)) }));
}

export function findSource(id: string | null, s = studioStore.get()) {
  if (!id) return undefined;
  return activeScene(s).sources.find((x) => x.id === id);
}

/** 소스를 지금 장면 맨 위에 추가하고 선택한다 */
export function addSource(kind: SourceKind) {
  const src = makeSource(kind);
  // 장면 소스: 넣을 수 있는 첫 장면을 미리 고른다 (자기 자신·서로 넣기는 안 됨)
  if (kind === 'scene') {
    const s = studioStore.get();
    const host = activeScene(s).id;
    const target = s.scenes.find((x) => canNestScene(s.scenes, host, x.id));
    src.options = { scene: target?.id ?? '' };
    if (target) src.name = target.name;
  }
  updateScene(activeScene().id, (sc) => ({ ...sc, sources: [src, ...sc.sources] }));
  studioStore.set({ selectedSourceId: src.id });
  return src;
}

export function removeSource(id: string) {
  updateScene(activeScene().id, (sc) => normalizeGroups({ ...sc, sources: sc.sources.filter((x) => x.id !== id) }));
  if (studioStore.get().selectedSourceId === id) studioStore.set({ selectedSourceId: null });
}

/** 소스 복제: 바로 위에 넣고 조금 옮겨서 겹쳐도 보이게 */
export function duplicateSource(id: string) {
  const sc = activeScene();
  const i = sc.sources.findIndex((x) => x.id === id);
  if (i < 0) return;
  const src = sc.sources[i];
  const copy: StudioSource = { ...src, id: sid(), name: `${src.name} 복사본`, x: Math.min(1 - src.w, src.x + 0.02), y: Math.min(1 - src.h, src.y + 0.02), options: src.options && { ...src.options }, v: src.v && { ...src.v }, filters: src.filters?.map((f) => ({ ...f, settings: { ...f.settings } })) };
  updateScene(sc.id, (s) => ({ ...s, sources: [...s.sources.slice(0, i), copy, ...s.sources.slice(i)] }));
  studioStore.set({ selectedSourceId: copy.id });
  return copy;
}

/** 소스 순서: 맨 위로 / 맨 아래로 */
export function moveSourceTo(id: string, where: 'top' | 'bottom') {
  updateScene(activeScene().id, (sc) => {
    const src = sc.sources.find((x) => x.id === id);
    if (!src) return sc;
    const rest = sc.sources.filter((x) => x.id !== id);
    // 그룹 안의 소스는 그룹 안에서 맨 위·맨 아래로
    if (src.group) {
      const start = rest.findIndex((x) => x.group === src.group);
      if (start >= 0) {
        const end = start + rest.filter((x) => x.group === src.group).length;
        const at = where === 'top' ? start : end;
        return { ...sc, sources: [...rest.slice(0, at), src, ...rest.slice(at)] };
      }
    }
    return { ...sc, sources: where === 'top' ? [src, ...rest] : [...rest, src] };
  });
}

/** 위치 맞추기: 화면 가운데로 / 화면에 꽉 채우기 (세로 화면을 고른 상태면 세로 위치를 바꾼다) */
export function fitSource(id: string, how: 'center' | 'fill') {
  const s = studioStore.get();
  const src = findSource(id, s);
  if (!src || src.locked) return;
  const vertical = s.dualOutput && s.selectedDisplay === 'vertical';
  const r = vertical ? verticalRect(src) : src;
  const next: Rect = how === 'fill' ? { x: 0, y: 0, w: 1, h: 1 } : { x: (1 - r.w) / 2, y: (1 - r.h) / 2, w: r.w, h: r.h };
  updateSource(id, vertical ? { v: next } : next);
}

// ------------------------------------------------------------------ 소스 다듬기 (회전·뒤집기·자르기·정렬)

/** 변형 바꾸기: 기본값은 빼고 저장 (잠근 소스는 그대로) */
export function setTransform(id: string, patch: Partial<SourceTransform>) {
  const src = findSource(id);
  if (!src || src.locked) return;
  updateSource(id, { xf: cleanTransform({ ...src.xf, ...patch }) });
}
export const rotateSource = (id: string, deg: number) => setTransform(id, { rotation: (findSource(id)?.xf?.rotation ?? 0) + deg });
export const flipSource = (id: string, axis: 'h' | 'v') => {
  const xf = findSource(id)?.xf;
  setTransform(id, axis === 'h' ? { flipH: !xf?.flipH } : { flipV: !xf?.flipV });
};
/** 회전·뒤집기·자르기 모두 없애기 (위치·크기는 그대로) */
export function resetTransform(id: string) {
  const src = findSource(id);
  if (src && !src.locked) updateSource(id, { xf: undefined });
}
export const openTransform = (id: string) => studioStore.set({ transformEditor: id, contextMenu: null });

export type AlignTo = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';
/** 화면 가장자리·가운데에 맞추기 (지금 고른 화면: 가로 또는 세로) */
export function alignSource(id: string, to: AlignTo) {
  const s = studioStore.get();
  const src = findSource(id, s);
  if (!src || src.locked) return;
  const vertical = s.dualOutput && s.selectedDisplay === 'vertical';
  const r = vertical ? verticalRect(src) : src;
  const next: Rect = { x: r.x, y: r.y, w: r.w, h: r.h };
  if (to === 'left') next.x = 0;
  if (to === 'hcenter') next.x = (1 - r.w) / 2;
  if (to === 'right') next.x = 1 - r.w;
  if (to === 'top') next.y = 0;
  if (to === 'vcenter') next.y = (1 - r.h) / 2;
  if (to === 'bottom') next.y = 1 - r.h;
  updateSource(id, vertical ? { v: next } : next);
}

/** 지금 고른 화면(가로/세로)에서의 위치 바꾸기 (변형 편집 창) */
export function setSourceRect(id: string, r: Rect) {
  const s = studioStore.get();
  const src = findSource(id, s);
  if (!src || src.locked) return;
  const vertical = s.dualOutput && s.selectedDisplay === 'vertical';
  updateSource(id, vertical ? { v: r } : r);
}

/** 방향키로 선택한 소스 옮기기 (가로 화면 1px = 1/1920) */
export function nudgeSource(id: string, dx: number, dy: number) {
  const s = studioStore.get();
  const src = findSource(id, s);
  if (!src || src.locked) return;
  const vertical = s.dualOutput && s.selectedDisplay === 'vertical';
  const [W, H] = vertical ? [1080, 1920] : [1920, 1080];
  const r = vertical ? verticalRect(src) : src;
  const next = { x: r.x + dx / W, y: r.y + dy / H, w: r.w, h: r.h };
  updateSource(id, vertical ? { v: next } : next);
}

const move = <T,>(list: T[], from: number, to: number) => {
  const next = [...list];
  const [it] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, it);
  return next;
};

export function moveSource(id: string, dir: -1 | 1) {
  updateScene(activeScene().id, (sc) => {
    const i = sc.sources.findIndex((x) => x.id === id);
    if (i < 0 || i + dir < 0 || i + dir >= sc.sources.length) return sc;
    return normalizeGroups({ ...sc, sources: move(sc.sources, i, i + dir) });
  });
}

/** 끌어서 순서 바꾸기: from 자리의 소스를 to 자리(놓인 줄 앞)로 */
export function reorderSource(from: number, to: number) {
  updateScene(activeScene().id, (sc) => {
    const k = to > from ? to - 1 : to;
    const sources = move(sc.sources, from, k);
    // 그룹: 같은 그룹 사이에 놓으면 그 그룹에 들어가고, 그룹 밖으로 끌어내면 그룹에서 빠진다
    const at = Math.max(0, Math.min(sources.length - 1, k));
    const me = sources[at];
    const up = sources[at - 1]?.group;
    const down = sources[at + 1]?.group;
    let group = me.group;
    if (up && up === down) group = up;
    else if (me.group && up !== me.group && down !== me.group) group = undefined;
    sources[at] = { ...me, group };
    return normalizeGroups({ ...sc, sources });
  });
}

// ------------------------------------------------------------------ 소스 그룹

/** 그룹 정리: 같은 그룹 소스를 첫 소스 자리에 붙이고, 빈 그룹·없는 그룹 표시는 지운다 */
export function normalizeGroups(sc: Scene): Scene {
  const ids = new Set((sc.groups ?? []).map((g) => g.id));
  const src = sc.sources.map((x) => (x.group && !ids.has(x.group) ? { ...x, group: undefined } : x));
  const out: StudioSource[] = [];
  const placed = new Set<string>();
  for (const x of src) {
    if (!x.group) out.push(x);
    else if (!placed.has(x.group)) {
      placed.add(x.group);
      out.push(...src.filter((y) => y.group === x.group));
    }
  }
  const groups = (sc.groups ?? []).filter((g) => placed.has(g.id));
  return { ...sc, sources: out, ...(groups.length || sc.groups ? { groups } : {}) };
}

/** 소스를 그룹에 넣기 (groupId 'new'면 새 그룹을 만든다). 만든·넣은 그룹 id */
export function groupSource(sourceId: string, groupId: string | 'new') {
  const sc = activeScene();
  let id = groupId;
  let groups = sc.groups ?? [];
  if (groupId === 'new') {
    id = sid('grp');
    let n = groups.length + 1;
    while (groups.some((g) => g.name === `그룹 ${n}`)) n++;
    groups = [...groups, { id, name: `그룹 ${n}` }];
  }
  updateScene(sc.id, (x) => normalizeGroups({ ...x, groups, sources: x.sources.map((y) => (y.id === sourceId ? { ...y, group: id } : y)) }));
  return id;
}

export function ungroupSource(sourceId: string) {
  updateScene(activeScene().id, (x) => normalizeGroups({ ...x, sources: x.sources.map((y) => (y.id === sourceId ? { ...y, group: undefined } : y)) }));
}

/** 그룹 풀기: 소스는 그대로 두고 묶음만 없앤다 */
export function removeGroup(groupId: string) {
  updateScene(activeScene().id, (x) => normalizeGroups({ ...x, groups: (x.groups ?? []).filter((g) => g.id !== groupId), sources: x.sources.map((y) => (y.group === groupId ? { ...y, group: undefined } : y)) }));
  if (studioStore.get().selectedGroupId === groupId) studioStore.set({ selectedGroupId: null });
}

export function updateGroup(groupId: string, patch: Partial<Omit<SourceGroup, 'id'>>) {
  updateScene(activeScene().id, (x) => ({ ...x, groups: (x.groups ?? []).map((g) => (g.id === groupId ? { ...g, ...patch } : g)) }));
}

/** 그룹 소스 모두에 같은 값 (숨기기·잠그기) */
export function updateGroupSources(groupId: string, patch: Partial<Pick<StudioSource, 'visible' | 'locked'>>) {
  updateScene(activeScene().id, (x) => ({ ...x, sources: x.sources.map((y) => (y.group === groupId ? { ...y, ...patch } : y)) }));
}

/** 그룹째 맨 위로 / 맨 아래로 */
export function moveGroupTo(groupId: string, where: 'top' | 'bottom') {
  updateScene(activeScene().id, (x) => {
    const inG = x.sources.filter((y) => y.group === groupId);
    const rest = x.sources.filter((y) => y.group !== groupId);
    return { ...x, sources: where === 'top' ? [...inG, ...rest] : [...rest, ...inG] };
  });
}

/** 그룹 소스들을 감싸는 상자 (가로 화면 기준, 보이는 소스만) */
export function groupBounds(sources: StudioSource[], groupId: string, rectOf: (s: StudioSource) => Rect = (s) => s): Rect | null {
  const list = sources.filter((x) => x.group === groupId && x.visible).map(rectOf);
  if (!list.length) return null;
  const x = Math.min(...list.map((r) => r.x));
  const y = Math.min(...list.map((r) => r.y));
  return { x, y, w: Math.max(...list.map((r) => r.x + r.w)) - x, h: Math.max(...list.map((r) => r.y + r.h)) - y };
}

export function reorderScene(from: number, to: number) {
  studioStore.set((s) => ({ scenes: move(s.scenes, from, to > from ? to - 1 : to) }));
}

export function addScene(name?: string): Scene {
  const s = studioStore.get();
  let n = 1;
  while (!name && s.scenes.some((x) => x.name === `새 장면 ${n}`)) n++;
  const scene: Scene = { id: sid('scene'), name: name ?? `새 장면 ${n}`, sources: [] };
  studioStore.set((st) => ({ scenes: [...st.scenes, scene] }));
  selectScene(scene.id);
  return scene;
}

export function renameScene(id: string, name: string) {
  if (name.trim()) updateScene(id, (sc) => ({ ...sc, name: name.trim() }));
}

/** 소스 깊은 복사 (새 id) */
const cloneSources = (list: StudioSource[]): StudioSource[] =>
  list.map((x) => ({ ...x, id: sid(), options: x.options && { ...x.options }, v: x.v && { ...x.v }, filters: x.filters?.map((f) => ({ ...f, settings: { ...f.settings } })), xf: x.xf && { ...x.xf, crop: x.xf.crop && { ...x.xf.crop } } }));

export function duplicateScene(id: string) {
  const s = studioStore.get();
  const i = s.scenes.findIndex((x) => x.id === id);
  if (i < 0) return;
  const src = s.scenes[i];
  const copy: Scene = { id: sid('scene'), name: `${src.name} 복사본`, sources: cloneSources(src.sources), ...(src.groups ? { groups: src.groups.map((g) => ({ ...g })) } : {}) };
  const scenes = [...s.scenes];
  scenes.splice(i + 1, 0, copy);
  studioStore.set({ scenes });
}

export function deleteScene(id: string) {
  const s = studioStore.get();
  if (s.scenes.length <= 1) return;
  // 지운 장면을 넣어 둔 장면 소스도 같이 뺀다
  const removedIds = new Set<string>();
  const scenes = s.scenes
    .filter((x) => x.id !== id)
    .map((sc) => {
      if (!sc.sources.some((x) => nestedSceneId(x) === id)) return sc;
      sc.sources.filter((x) => nestedSceneId(x) === id).forEach((x) => removedIds.add(x.id));
      // 빈 그룹이 남지 않게 그룹도 다시 맞춘다
      return normalizeGroups({ ...sc, sources: sc.sources.filter((x) => nestedSceneId(x) !== id) });
    });
  const lostSelection = s.activeSceneId === id || (s.selectedSourceId !== null && removedIds.has(s.selectedSourceId));
  studioStore.set({
    scenes,
    ...(lostSelection ? { selectedSourceId: null } : {}),
    ...(s.activeSceneId === id ? { activeSceneId: scenes[0].id, selectedSourceId: null } : {}),
    ...(s.programSceneId === id ? { programSceneId: s.activeSceneId === id ? scenes[0].id : s.activeSceneId, programCopy: null, programBlack: false, transitionRun: null } : {}),
  });
}

/** 장면 고르기: 스튜디오 모드가 꺼져 있으면 방송 장면도 같이 바뀐다 */
export function selectScene(id: string) {
  studioStore.set((s) => ({ activeSceneId: id, ...(s.studioMode ? {} : { programSceneId: id }), selectedSourceId: null, highlight: s.highlight?.sceneId === id ? s.highlight : null }));
}

// ------------------------------------------------------------------ 스튜디오 모드 전환 (OBS와 같게, 규칙은 studioMode.ts)

/** 복사본: 장면은 고칠 때마다 새 객체로 바뀌므로(제자리에서 고치지 않음) 지금 객체를 그대로 붙잡아 두면 된다 */
const holdScene = (sc: Scene): Scene => ({ ...sc });

/** 전환 결과를 상태에 넣기 (복사본 번호·미리보기가 바뀌면 선택 풀기) */
function applyStudioPatch(s: StudioState, patch: ReturnType<typeof planStudioTransition<Scene>>, extra: Partial<StudioState>) {
  const p = patch ?? {};
  studioStore.set({
    ...p,
    ...(p.programCopy ? { programSeq: s.programSeq + 1 } : {}),
    ...(p.activeSceneId && p.activeSceneId !== s.activeSceneId ? { selectedSourceId: null, selectedGroupId: null } : {}),
    ...extra,
  });
}

/**
 * 스튜디오 모드 [화면 전환]: 미리보기 장면을 프로그램(방송)으로.
 * quick = 빠른 화면 전환 버튼 (그 버튼의 효과·시간으로, 검정 화면으로 페이드 포함). T바를 쥐고 있으면 누를 수 없다 (OBS와 같음)
 */
export function transition(quick?: QuickTransition) {
  const s = studioStore.get();
  if (!s.studioMode || s.tbar !== null) return;
  const patch = planStudioTransition(s, holdScene, { fadeToBlack: quick?.fadeToBlack });
  if (!patch) return;
  applyStudioPatch(s, patch, { transitionRun: quick ? quickTransitionSettings(quick, s.transition) : null });
}

/** 스튜디오 모드에서 방송 장면을 바로 바꾸기 (후원 장면 전환·에이전트). 장면 전환 기능 창 효과로, 미리보기는 그대로 */
export function setProgramScene(id: string) {
  const s = studioStore.get();
  const sc = s.scenes.find((x) => x.id === id);
  if (!s.studioMode || !sc) return;
  const dup = s.studioOptions.duplicateScene;
  studioStore.set({ programSceneId: id, programCopy: dup ? holdScene(sc) : null, programSeq: s.programSeq + 1, programBlack: false, transitionRun: null, tbar: null });
}

/** T바 끌기 (0~1). 컷은 손으로 전환할 수 없다 (OBS와 같음) */
export function setTbar(v: number) {
  const s = studioStore.get();
  if (!s.studioMode || s.transition.type === 'cut') return;
  studioStore.set({ tbar: Math.max(0, Math.min(1, v)), transitionRun: null });
}

/** T바 놓기: 끝 10% 안 = 전환 마치기, 처음 10% 안 = 취소, 가운데 = 그 자리에 멈춤 */
export function releaseTbar() {
  const s = studioStore.get();
  if (s.tbar === null) return;
  const r = tbarRelease(s.tbar);
  if (r === 'hold') return;
  if (r === 'cancel') return studioStore.set({ tbar: null });
  applyStudioPatch(s, planStudioTransition(s, holdScene), { tbar: null, transitionRun: null });
}

export function setStudioOptions(patch: Partial<StudioOptions>) {
  studioStore.set((s) => ({ studioOptions: { ...s.studioOptions, ...patch } }));
}

export function addQuickTransition() {
  studioStore.set((s) => (s.quickTransitions.length >= 10 ? {} : { quickTransitions: [...s.quickTransitions, { id: sid('qt'), type: s.transition.type, duration: s.transition.duration }] }));
}

export function updateQuickTransition(id: string, patch: Partial<Omit<QuickTransition, 'id' | 'fadeToBlack'>>) {
  studioStore.set((s) => ({ quickTransitions: normalizeQuickTransitions(s.quickTransitions.map((q) => (q.id === id ? { ...q, ...patch } : q))) }));
}

export function removeQuickTransition(id: string) {
  studioStore.set((s) => ({ quickTransitions: s.quickTransitions.filter((q) => q.id !== id) }));
}

export function setTransition(patch: Partial<TransitionSettings>) {
  studioStore.set((s) => {
    const transition = normalizeTransition({ ...s.transition, ...patch });
    // 컷에는 T바가 없다: T바를 반쯤 민 채 컷으로 바꾸면 T바가 꺼진 채 전환이 모두 막히므로 비운다
    return { transition, transitionRun: null, ...(transition.type === 'cut' ? { tbar: null } : {}) };
  });
}

/** 스튜디오 모드가 꺼질 때 비우는 값 */
const STUDIO_RESET = { programCopy: null, programBlack: false, transitionRun: null, tbar: null } as const;

/**
 * 스튜디오 모드 켜기/끄기. 가로/세로 모드에서는 켜지 않는다 (화면 알림은 modes.ts requestStudioMode).
 * OBS처럼: 켜면 지금 장면이 미리보기·프로그램 둘 다에, 끄면 방송하던(프로그램) 장면이 그대로 남는다 (끄는 순간 방송 장면이 바뀌지 않게)
 */
export function setStudioMode(on: boolean) {
  const s = studioStore.get();
  if (on === s.studioMode || (on && s.dualOutput)) return;
  if (on) {
    const sc = activeScene(s);
    studioStore.set({ ...STUDIO_RESET, studioMode: true, programSceneId: sc.id, programCopy: s.studioOptions.duplicateScene ? holdScene(sc) : null, programSeq: s.programSeq + 1 });
    return;
  }
  const keep = s.scenes.some((x) => x.id === s.programSceneId) ? s.programSceneId : s.activeSceneId;
  studioStore.set({ ...STUDIO_RESET, studioMode: false, activeSceneId: keep, programSceneId: keep, ...(keep !== s.activeSceneId ? { selectedSourceId: null, selectedGroupId: null } : {}) });
}

export function updateChannel(id: string, patch: Partial<AudioChannel>) {
  studioStore.set((s) => ({ mixer: s.mixer.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
}

export type ExtraChannelKind = 'input' | 'output' | 'app' | 'alert';
export const CHANNEL_META: Record<ChannelKind, { label: string; desc: string; device: string }> = {
  mic: { label: '마이크', desc: '기본 마이크', device: '기본 장치' },
  desktop: { label: '데스크톱 소리', desc: '이 PC에서 들리는 소리 전체', device: '기본 장치' },
  input: { label: '마이크·입력 장치', desc: '다른 마이크, 오디오 인터페이스, 캡처보드 소리', device: '장치를 골라 주세요' },
  output: { label: '스피커·출력 장치', desc: '다른 스피커·헤드셋으로 나오는 소리', device: '장치를 골라 주세요' },
  app: { label: '프로그램 소리', desc: '게임·음악 앱 같은 프로그램 하나의 소리만', device: '프로그램을 골라 주세요' },
  alert: { label: '위젯 소리', desc: '투네이션 알림음·TTS·영상 후원 소리 크기', device: '투네이션 위젯' },
};
/** 마이크·데스크톱 소리 말고 더 넣을 수 있는 장치 채널 수 (OBS 오디오 출력 칸) */
export const MAX_DEVICE_CHANNELS = 6;
const deviceChannels = (s: StudioState) => s.mixer.filter((c) => c.kind === 'input' || c.kind === 'output' || c.kind === 'app').length;
export const canAddChannel = (kind: ExtraChannelKind, s = studioStore.get()) => (kind === 'alert' ? !s.mixer.some((c) => c.kind === 'alert') : deviceChannels(s) < MAX_DEVICE_CHANNELS);

/** 오디오 소스 추가. 이름은 종류 이름 (같은 종류가 있으면 번호) */
export function addChannel(kind: ExtraChannelKind): AudioChannel | null {
  const s = studioStore.get();
  if (!canAddChannel(kind, s)) return null;
  const meta = CHANNEL_META[kind];
  const same = s.mixer.filter((c) => c.kind === kind).length;
  const ch: AudioChannel = { id: sid('ch'), name: same ? `${meta.label} ${same + 1}` : meta.label, device: meta.device, kind, volume: kind === 'alert' ? 70 : 80, muted: false };
  studioStore.set({ mixer: [...s.mixer, ch] });
  return ch;
}
/** 오디오 소스 지우기 (마이크·데스크톱 소리는 지우지 않는다) */
export function removeChannel(id: string) {
  studioStore.set((s) => ({ mixer: s.mixer.filter((c) => c.id !== id || c.kind === 'mic' || c.kind === 'desktop'), channelEditor: s.channelEditor === id ? null : s.channelEditor }));
}
export const openChannel = (id: string) => studioStore.set({ channelEditor: id });

/** 예전(0.2.4 이하) 목업 채널 옮기기: 게임 소리 → 프로그램 소리(아직 안 고름), 알림 소리 → 위젯 소리 */
function migrateMixer(list: AudioChannel[] | undefined): AudioChannel[] | undefined {
  if (!list) return undefined;
  return list.map((c) => {
    const k = c.kind as string;
    if (k === 'game') return { ...c, kind: 'app', device: CHANNEL_META.app.device, deviceId: undefined };
    if (k === 'alert' && c.name === '알림 소리') return { ...c, name: CHANNEL_META.alert.label };
    return c;
  });
}

export const micChannel = (s = studioStore.get()) => s.mixer.find((c) => c.kind === 'mic') ?? s.mixer[0];

export const streamReady = (s = studioStore.get().stream) => (s.platform === 'chear' ? !!s.chear : s.method === 'account' ? !!s.channel : s.key.trim().length >= 8 || s.keySaved);

/** 권장 비트레이트 범위 (kbps). 유튜브 기준이고, 치어로 보낼 때는 치어 권장값까지 늘린다 */
export function bitrateRange(s: Pick<StreamSettings, 'resolution' | 'fps'> & Partial<Pick<StreamSettings, 'platform' | 'chear'>>): [number, number] {
  const [lo, hi] = bitrateRangeFor(s.resolution, s.fps);
  return [lo, s.platform === 'chear' ? Math.max(hi, s.chear?.recommend?.kbps ?? 0) : hi];
}
export const resLabel = (s: Pick<StreamSettings, 'resolution'>) => (s.resolution === '1920x1080' ? '1080p' : '720p');

export function setWidgetOption(kind: WidgetKind, key: string, value: string | number | boolean) {
  studioStore.set((s) => ({ widgetSettings: { ...s.widgetSettings, [kind]: { ...s.widgetSettings[kind], [key]: value } } }));
}

/**
 * 세로 화면(9:16)에서 종류별 기본 자리: 위에서부터 목표 → 웹캠 → 알림·영상 → 채팅·순위·투표 → 공지 → 자막 순서로
 * 겹치지 않게 나눠 놓는다. 가로 화면 위치를 그대로 옮기면 알림창과 채팅이 겹치기 때문.
 */
const VERTICAL_SLOT: Partial<Record<SourceKind, Rect>> = {
  toonGoal: { x: 0.06, y: 0.02, w: 0.88, h: 0.045 },
  webcam: { x: 0.04, y: 0.075, w: 0.92, h: 0.28 },
  toonAlert: { x: 0.06, y: 0.37, w: 0.88, h: 0.15 },
  chearAlert: { x: 0.06, y: 0.37, w: 0.88, h: 0.15 },
  toonQuest: { x: 0.06, y: 0.37, w: 0.88, h: 0.08 },
  toonLuckybox: { x: 0.15, y: 0.37, w: 0.7, h: 0.18 },
  toonPlay: { x: 0.1, y: 0.37, w: 0.8, h: 0.2 },
  toonGacha: { x: 0.2, y: 0.37, w: 0.6, h: 0.2 },
  toonDrawing: { x: 0.1, y: 0.37, w: 0.8, h: 0.24 },
  toonChat: { x: 0.06, y: 0.54, w: 0.88, h: 0.32 },
  chearChat: { x: 0.06, y: 0.54, w: 0.88, h: 0.32 },
  toonRank: { x: 0.06, y: 0.58, w: 0.6, h: 0.22 },
  toonCrew: { x: 0.34, y: 0.58, w: 0.6, h: 0.22 },
  toonVote: { x: 0.1, y: 0.6, w: 0.8, h: 0.16 },
  text: { x: 0.05, y: 0.875, w: 0.9, h: 0.055 },
  toonRecent: { x: 0, y: 0.95, w: 1, h: 0.035 },
  toonTotal: { x: 0.06, y: 0.07, w: 0.88, h: 0.035 },
};

/** 세로 화면 위치: 저장된 값이 없으면 종류별 기본 자리, 그것도 없으면 가로 위치를 9:16 화면 안에 맞춘다 */
export function verticalRect(src: StudioSource): Rect {
  if (src.v) return src.v;
  // 화면 전체 소스(게임·화면 캡처·배경 이미지)는 세로 화면도 꽉 채운다
  if (src.w >= 0.99 && src.h >= 0.99) return { x: 0, y: 0, w: 1, h: 1 };
  const slot = VERTICAL_SLOT[src.kind];
  if (slot) return slot;
  // 가로 화면(16×9) 위 크기를 그대로 세로 화면(9×16)에 옮기고, 폭이 넘치면 비율을 지켜 줄인다
  const pw = src.w * 16;
  const ph = src.h * 9;
  const k = Math.min(1, 9 / pw);
  const w = (pw * k) / 9;
  const h = Math.min(1, (ph * k) / 16);
  const cx = src.x + src.w / 2;
  return { x: Math.max(0, Math.min(1 - w, cx - w / 2)), y: Math.max(0, Math.min(1 - h, src.y)), w, h };
}

/** 에이전트가 바꾼 소스 표시: 8초 뒤 자동으로 사라진다 */
let hlTimer: ReturnType<typeof setTimeout> | undefined;
export function setHighlight(h: Omit<AgentHighlight, 'until'> | null) {
  clearTimeout(hlTimer);
  if (!h) return studioStore.set({ highlight: null });
  studioStore.set({ highlight: { ...h, until: Date.now() + 8000 } });
  hlTimer = setTimeout(() => studioStore.set({ highlight: null }), 8000);
}

export const openSettings = (tab: SettingsTab = 'general') => studioStore.set({ settingsTab: tab });

// ------------------------------------------------------------------ 필터

/** 필터를 거는 대상: 지금 장면의 소스 또는 믹서 채널 */
export type FilterTarget = { target: 'source'; id: string } | { target: 'audio'; id: string };

export const openFilters = (t: FilterTarget) => studioStore.set({ filterEditor: t, contextMenu: null });

export function targetFilters(t: FilterTarget, s = studioStore.get()): SourceFilter[] {
  return (t.target === 'source' ? findSource(t.id, s)?.filters : s.mixer.find((c) => c.id === t.id)?.filters) ?? [];
}

function setFilters(t: FilterTarget, fn: (list: SourceFilter[]) => SourceFilter[]) {
  const list = fn(targetFilters(t));
  if (t.target === 'source') updateSource(t.id, { filters: list });
  else updateChannel(t.id, { filters: list });
}

export function addFilter(t: FilterTarget, type: FilterType) {
  const f = makeFilter(type);
  setFilters(t, (l) => [...l, f]);
  return f;
}
export function updateFilter(t: FilterTarget, filterId: string, patch: Partial<SourceFilter>) {
  setFilters(t, (l) => l.map((f) => (f.id === filterId ? { ...f, ...patch, settings: patch.settings ? { ...f.settings, ...patch.settings } : f.settings } : f)));
}
export function removeFilter(t: FilterTarget, filterId: string) {
  setFilters(t, (l) => l.filter((f) => f.id !== filterId));
}
export function moveFilter(t: FilterTarget, filterId: string, dir: -1 | 1) {
  setFilters(t, (l) => {
    const i = l.findIndex((f) => f.id === filterId);
    return i < 0 || i + dir < 0 || i + dir >= l.length ? l : move(l, i, i + dir);
  });
}

// ------------------------------------------------------------------ 장면 컬렉션

/** 컬렉션 바꾸기: 지금 장면을 넣어 두고 고른 컬렉션의 장면을 꺼낸다 */
export function switchCollection(id: string) {
  const s = studioStore.get();
  if (id === s.collectionId || !s.collections.some((c) => c.id === id)) return;
  const next = s.collectionData[id] ?? { scenes: [{ id: sid('scene'), name: '장면 1', sources: [] }], activeSceneId: '' };
  const scenes = next.scenes.length ? next.scenes : [{ id: sid('scene'), name: '장면 1', sources: [] }];
  const active = scenes.some((x) => x.id === next.activeSceneId) ? next.activeSceneId : scenes[0].id;
  const data = { ...s.collectionData, [s.collectionId]: { scenes: s.scenes, activeSceneId: s.activeSceneId } };
  delete data[id];
  studioStore.set({
    collectionId: id,
    collectionData: data,
    scenes,
    activeSceneId: active,
    programSceneId: active,
    // 컬렉션을 바꾸면 스튜디오 모드를 끈다 (스트림랩스와 같음)
    studioMode: false,
    ...STUDIO_RESET,
    selectedSourceId: null,
    sourceEditor: null,
    filterEditor: s.filterEditor?.target === 'audio' ? s.filterEditor : null,
    transformEditor: null,
    contextMenu: null,
    renamingSourceId: null,
    confirmDeleteId: null,
    highlight: null,
  });
}

/** 같은 이름이 있으면 뒤에 번호 */
function uniqueName(name: string, list: SceneCollection[]) {
  const base = name.trim() || '새 컬렉션';
  if (!list.some((c) => c.name === base)) return base;
  let n = 2;
  while (list.some((c) => c.name === `${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** 새 컬렉션 만들고 바로 연다 (장면을 주지 않으면 빈 장면 하나) */
export function createCollection(name: string, data?: CollectionData): SceneCollection {
  const s = studioStore.get();
  const col: SceneCollection = { id: sid('col'), name: uniqueName(name, s.collections) };
  const scenes = data?.scenes.length ? data.scenes : [{ id: sid('scene'), name: '장면 1', sources: [] }];
  studioStore.set({ collections: [...s.collections, col], collectionData: { ...s.collectionData, [col.id]: { scenes, activeSceneId: data?.activeSceneId ?? scenes[0].id } } });
  switchCollection(col.id);
  return col;
}

export function renameCollection(id: string, name: string) {
  if (!name.trim()) return;
  studioStore.set((s) => ({ collections: s.collections.map((c) => (c.id === id ? { ...c, name: name.trim() } : c)) }));
}

/** 컬렉션 복사 (장면·소스는 새 id로) */
export function duplicateCollection(id: string): SceneCollection | null {
  const s = studioStore.get();
  const src = s.collections.find((c) => c.id === id);
  if (!src) return null;
  const d = id === s.collectionId ? { scenes: s.scenes, activeSceneId: s.activeSceneId } : s.collectionData[id];
  if (!d) return null;
  // 장면 id가 새로 생기므로 장면 소스가 가리키는 장면도 새 id로 바꾼다
  const ids = new Map(d.scenes.map((sc) => [sc.id, sid('scene')] as const));
  const scenes = d.scenes.map((sc): Scene => ({
    id: ids.get(sc.id)!,
    name: sc.name,
    sources: cloneSources(sc.sources).map((x) => (nestedSceneId(x) ? { ...x, options: { ...x.options, scene: ids.get(nestedSceneId(x)) ?? '' } } : x)),
    ...(sc.groups ? { groups: sc.groups.map((g) => ({ ...g })) } : {}),
  }));
  const active = ids.get(d.activeSceneId) ?? '';
  return createCollection(`${src.name} 복사본`, { scenes, activeSceneId: active });
}

/** 컬렉션 지우기 (마지막 하나는 못 지움). 지금 컬렉션이면 다른 컬렉션을 먼저 연다 */
export function deleteCollection(id: string) {
  const s = studioStore.get();
  if (s.collections.length <= 1 || !s.collections.some((c) => c.id === id)) return;
  if (id === s.collectionId) switchCollection(s.collections.find((c) => c.id !== id)!.id);
  studioStore.set((st) => {
    const data = { ...st.collectionData };
    delete data[id];
    return { collections: st.collections.filter((c) => c.id !== id), collectionData: data };
  });
}

/** 컬렉션별 장면 수 (관리 창 표시용) */
export const collectionSceneCount = (id: string, s = studioStore.get()) => (id === s.collectionId ? s.scenes.length : (s.collectionData[id]?.scenes.length ?? 0));

/**
 * OBS에서 가져온 오디오를 믹서에 반영: 데스크톱 소리·마이크는 값만 덮어쓰고,
 * 나머지는 같은 이름이 없을 때만 추가 (장치 채널은 최대 6개). 추가한 채널 수를 돌려준다.
 */
export function mergeImportedAudio(audio: { desktop?: Partial<AudioChannel>; mic?: Partial<AudioChannel>; extra: AudioChannel[] }): number {
  const s = studioStore.get();
  // 장치 이름과 장치 id가 어긋나지 않게: OBS가 기본 장치면 id를 지우고, 장치를 골라 뒀으면 이름도 OBS 쪽(없으면 id)으로
  const merge = (c: AudioChannel, a: Partial<AudioChannel>): AudioChannel => ({ ...c, ...a, deviceId: a.deviceId || undefined, device: a.deviceId ? (a.device ?? (a.deviceId === c.deviceId ? c.device : 'OBS에서 고른 장치')) : '기본 장치' });
  let mixer = s.mixer.map((c) => (c.kind === 'desktop' && audio.desktop ? merge(c, audio.desktop) : c.kind === 'mic' && audio.mic ? merge(c, audio.mic) : c));
  let added = 0;
  for (const ch of audio.extra) {
    if (mixer.some((c) => c.name === ch.name)) continue;
    if (mixer.filter((c) => c.kind === 'input' || c.kind === 'output' || c.kind === 'app').length >= MAX_DEVICE_CHANNELS) break;
    mixer = [...mixer, ch];
    added++;
  }
  studioStore.set({ mixer });
  return added;
}
