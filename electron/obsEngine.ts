// 방송 엔진: OBS(libobs)를 obs-studio-node(OSN, 스트림랩스 공개 모듈, GPL-2.0)로 붙인다.
// - 이 클래스는 엔진 전용 프로세스(electron/engineHost.ts, Electron utilityProcess)에서 돈다. 메인 프로세스는 engineClient.ts로 부른다.
//   OSN 호출은 동기라, 창을 가진 메인 프로세스에서 부르면 미리보기 창을 닫을 때 서로 기다리다 멈춘다 (윈도우 창 메시지).
// - OBS 자체는 또 다른 프로세스(obs64.exe)로 돌고 OSN이 IPC로 부린다.
// - 화면이 보내는 장면·소스 모습(EngineSnapshot)을 지금 OBS 상태와 비교해 바뀐 것만 고친다.
// - 송출(RTMP, 스트림 키) · 녹화 · 성능 수치 · 오디오 미터 · 미리보기(OBS 화면을 창 안에 겹쳐 그림).
// - 윈도우 전용. 엔진 파일이 없거나 다른 OS면 'unavailable'로 알리고 아무것도 하지 않는다.
// 엔진 파일 위치: 설치본 resources/obs-studio-node, 개발 vendor/obs-studio-node, 또는 TOONA_OSN_DIR.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { FILTER_META, obsFilterSettings, type SourceFilter } from '../src/studio/filters';
import { clampCrop, cropPixels, hasCrop, type Crop } from '../src/studio/transform';
import type { AudioChannel } from '../src/studio/store';
import { planTransition } from '../src/studio/transitions';
import { MAX_TARGETS, sharesMainEncoder } from '../src/studio/streamTargets';
import {
  CANVAS,
  VCANVAS,
  horizontalVisible,
  planVertical,
  DEVICE_INPUT,
  GAME_ANY,
  dbToLevel,
  obsInputName,
  obsSceneName,
  PROGRAM_COPY_PREFIX,
  outputErrorText,
  pickEncoder,
  RECORD_QUALITY,
  MONITOR_TYPE,
  defaultMonitor,
  mixerMask,
  recordMask,
  syncOffset,
  acceptedNesting,
  planInput,
  planTransform,
  estimateSettings,
  type OptimizeRequest,
  type OptimizeResult,
  type StreamTargetStart,
  type TargetsStart,
  type DeviceKind,
  type DeviceList,
  type DisplayRect,
  type EngineEvent,
  type EngineSnapshot,
  type EngineSource,
  type EngineStatus,
  type OutputState,
  type RecordOptions,
  type StreamStart,
  type VideoConfig,
} from '../src/studio/engineSpec';

/* eslint-disable @typescript-eslint/no-explicit-any */
// OSN 타입은 모듈과 함께 오지만 이 저장소에서는 빌드 때만 받으므로, 쓰는 부분만 느슨하게 적는다.
type Settings = Record<string, unknown>;
interface OsnSource {
  name: string;
  muted: boolean;
  update(s: Settings): void;
  readonly settings: Settings;
  readonly properties: { get(name: string): { details?: { items?: { name: string; value: string | number }[] } } | null };
  release(): void;
  remove(): void;
}
interface OsnInput extends OsnSource {
  readonly width: number;
  readonly height: number;
  volume: number;
  monitoringType: number;
  syncOffset: { sec: number; nsec: number };
  audioMixers: number;
}
interface OsnSceneItem {
  readonly id: number;
  selected: boolean;
  visible: boolean;
  position: { x: number; y: number };
  scale: { x: number; y: number };
  rotation: number;
  crop: { left: number; top: number; right: number; bottom: number };
  alignment: number;
  bounds: { x: number; y: number };
  boundsType: number;
  boundsAlignment: number;
  /** 이 항목을 그리는 화면(캔버스) */
  video: unknown;
  moveTop(): void;
  remove(): void;
}
interface OsnScene extends OsnSource {
  add(input: OsnInput, transform?: unknown, video?: unknown): OsnSceneItem;
  /** 장면을 다른 장면에 넣을 때 쓰는 입력 */
  readonly source: OsnInput;
}
interface OsnVideo {
  video: Record<string, number>;
  destroy(): void;
}
interface OsnOutput {
  signalHandler: (s: { type: string; signal: string; code: number; error: string }) => void;
  start(): void;
  stop(force?: boolean): void;
  [k: string]: any;
}
type Osn = any;

const SERVICE_NAME = 'toona-service';

/** 함께 송출 대상 하나의 출력 */
interface TargetOut {
  out: OsnOutput;
  state: OutputState;
  t: StreamTargetStart;
  /** 화질 같게인 대상이 따로 압축할 때 쓰는 기본 송출 설정 */
  enc: { encoder: StreamStart['encoder']; bitrate: number };
  /** 기본 송출 압축을 같이 씀 */
  shared: boolean;
  /** 따로 압축으로 다시 시작한 것 (또 다시 하지 않는다) */
  retried: boolean;
  /** 한 번이라도 나갔음 */
  live: boolean;
}

/** 엔진이 쓰는 경로 (엔진은 별도 프로세스라 electron app을 못 써서 메인 프로세스가 알려 준다) */
export interface EnginePaths {
  /** 엔진 파일 폴더 후보 (앞에서부터) */
  osnDirs: string[];
  /** OBS 설정·기록 폴더 */
  dataDir: string;
  /** 녹화 파일 폴더 */
  videosDir: string;
  appVersion: string;
}

/** OBS에 붙인 필터 하나 */
interface TrackedFilter {
  filter: any;
  type: string;
  settingsKey: string;
  enabled: boolean;
}
/** 입력 하나에 붙인 필터들 */
interface FilterSet {
  map: Map<string, TrackedFilter>;
  order: string;
}
const newFilterSet = (): FilterSet => ({ map: new Map(), order: '' });

interface Tracked {
  filters: FilterSet;
  input: OsnInput;
  item: OsnSceneItem;
  /** 마지막으로 적용한 입력 설정 (바뀐 경우만 update) */
  settingsKey: string;
  type: string;
  transformKey: string;
  visible: boolean;
  /** 자르기: 원하는 비율 (없으면 null) · 마지막으로 적용한 값(원본 크기 포함) */
  crop: Crop | null;
  cropKey: string;
  /** 위젯 화면(텍스트·투네이션 위젯) 브라우저 소스: 믹서의 위젯 소리 크기를 따른다 */
  overlay: boolean;
  volume: number;
  /** 위젯 소리 크기 조절기 (위젯 화면만, 처음 바꿀 때 만든다) */
  fader: any;
  /** 위젯 소리 모니터링·싱크·트랙 (위젯 화면만) */
  adv: string;
  /** 장면 안에 장면: 다른 장면을 그대로 넣은 항목 (입력을 지우지 않는다) */
  ref?: boolean;
  /** 가로/세로 모드: 같은 입력을 세로 화면에 넣은 항목 · 마지막 위치 · 보임 */
  vitem?: OsnSceneItem | null;
  vKey?: string;
  vVisible?: boolean;
  /** 마지막으로 적용한 위치·크기 (바뀐 속성만 OBS에 보내려고) */
  tr?: Transform;
  vtr?: Transform;
  /** 마지막으로 OBS에 알린 선택 여부 */
  sel?: boolean;
  /** 자르기를 푼 상태를 OBS에 적용했음 */
  cropClear?: boolean;
}

/** OBS 장면 하나와 그 항목들 (소스 id → 항목) · 마지막으로 맞춘 순서 */
interface SceneEntry {
  scene: OsnScene;
  items: Map<string, Tracked>;
  order: string;
}

type Transform = ReturnType<typeof planTransform>;
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * 항목 위치·크기를 OBS에. OSN 속성 하나하나가 OBS 프로세스와 주고받는 호출이라,
 * 끄는 중처럼 위치·크기·회전만 바뀌면 그것만 보낸다. 처음이거나 기준점·크기 방식·뒤집기가 바뀌면 모두 보낸다.
 */
function applyTransform(it: OsnSceneItem, tr: Transform, prev: Transform | undefined) {
  if (prev && prev.alignment === tr.alignment && prev.boundsType === tr.boundsType && sameJson(prev.scale, tr.scale)) {
    if (tr.boundsType && !sameJson(prev.bounds, tr.bounds)) it.bounds = tr.bounds;
    if (prev.rotation !== tr.rotation) it.rotation = tr.rotation;
    if (!sameJson(prev.position, tr.position)) it.position = tr.position;
    return;
  }
  // 기준점(가운데) → 크기 방식 → 상자 → 배율(뒤집기 부호) → 회전 → 위치 순서로
  it.alignment = tr.alignment;
  it.boundsType = tr.boundsType;
  if (tr.boundsType) it.bounds = tr.bounds;
  it.scale = tr.scale;
  it.rotation = tr.rotation;
  it.position = tr.position;
}

interface AudioEntry {
  input: OsnInput;
  fader: any;
  volmeter: any;
  deviceId: string;
  filters: FilterSet;
  /** OBS 오디오 출력 칸 (1 = 데스크톱, 3 = 마이크, 추가 채널은 EXTRA_AUDIO_CHANNELS) */
  channel: number;
  type: string;
  /** 마지막으로 적용한 모니터링·싱크·트랙 (바뀐 경우만 다시 적용) */
  adv: string;
}

/** 추가 오디오 채널 종류 → OBS 입력 */
const EXTRA_AUDIO_TYPES: Partial<Record<AudioChannel['kind'], string>> = { input: 'wasapi_input_capture', output: 'wasapi_output_capture', app: 'wasapi_process_output_capture' };
/** 추가 오디오 채널이 쓰는 OBS 출력 칸 (0 = 장면 전환, 1 = 데스크톱, 3 = 마이크) */
const EXTRA_AUDIO_CHANNELS = [2, 4, 5, 6, 7, 8];

/** 트랙 나누기 녹화의 화질: 인코더마다 화질 고정 방식(CRF/CQP) 값 */
export function recordEncoderSettings(encoderId: string, quality: RecordOptions['quality']): Settings {
  const q = { high: 20, higher: 16, lossless: 0 }[quality] ?? 20;
  if (encoderId === 'obs_x264') return { rate_control: 'CRF', crf: q, keyint_sec: 2, preset: 'veryfast' };
  const cq = Math.max(1, q);
  return { rate_control: 'CQP', cqp: cq, qpi: cq, qpp: cq, qpb: cq, keyint_sec: 2 };
}

/** OBS 화면(캔버스) 설정: 기준 크기 → 송출 크기 */
function videoInfo(base: { width: number; height: number }, width: number, height: number, fps: number) {
  return {
    fpsNum: fps,
    fpsDen: 1,
    baseWidth: base.width,
    baseHeight: base.height,
    outputWidth: width,
    outputHeight: height,
    outputFormat: 2, // NV12
    colorspace: 2, // 709
    range: 1, // Partial
    scaleType: 3, // Bilinear
    fpsType: 2, // Fractional
  };
}

export class ObsEngine {
  private osn: Osn = null;
  private status: EngineStatus = { state: 'starting' };
  private video: OsnVideo | null = null;
  /** 가로/세로 모드의 세로 화면 (videoConfig.vertical이 있을 때만) */
  private vvideo: OsnVideo | null = null;
  /** 마지막으로 쓴 녹화 폴더 (통계 창 디스크 남은 공간) */
  /** 마지막으로 맞춘 믹서 · 그 뒤 새 항목이 생겼는지 */
  private mixerKey = '';
  private itemsAdded = false;
  private lastRecordFolder = '';
  /** 함께 송출: 대상 id → 출력 */
  private extra = new Map<string, TargetOut>();
  /** 세로 화면이 만들어지기 전에 온 세로 미리보기 요청 (만들어지면 연다) */
  private pendingVertical: { handle: Buffer; rect: DisplayRect; dark: boolean } | null = null;
  private videoConfig: VideoConfig = { width: 1280, height: 720, fps: 30 };
  private transition: OsnSource | null = null;
  /** 지금 전환 종류·설정 (바뀌면 다시 만든다) · 시작할 때 넘길 시간 */
  private transitionKey = '';
  private transitionMs = 300;
  private scenes = new Map<string, SceneEntry>();
  private audio = new Map<string, AudioEntry>();
  private programSceneId = '';
  /** 스튜디오 모드 장면 복제: 새 복사본으로 바뀐 이전 복사본은 전환이 끝날 때까지 남겨 두었다가 지운다 */
  private retired = new Set<{ entry: SceneEntry; timer: NodeJS.Timeout }>();
  /**
   * 스튜디오 모드 T바: OSN 0.27.41에는 손으로 전환(obs_transition_set_manual_time)이 없어서,
   * 지금 방송 장면 위에 편집 장면을 불투명도 필터로 겹친 임시 장면을 방송에 내보낸다 (효과는 페이드처럼 보인다)
   */
  private tbar: { scene: OsnScene; wrap: OsnScene; filter: any; from: string; to: string; t: number } | null = null;
  private overlayBase = '';
  private stream: OsnOutput | null = null;
  private recording: OsnOutput | null = null;
  /** 송출 전체 상태 (기본 송출 + 함께 송출 중 하나라도 나가면 방송 중, 프리즘 라이브처럼) */
  private streamState: OutputState = 'off';
  /** 기본 송출(설정 › 방송)만의 상태 */
  private mainState: OutputState = 'off';
  private mainError: string | undefined;
  /** 사용자가 [방송 종료]를 눌렀음 (이때 끝나는 건 오류로 알리지 않는다) */
  private userStopping = false;
  private recordingState: OutputState = 'off';
  /** 리플레이 버퍼 (설정용 녹화·송출 객체를 같이 들고 있다: OSN 단순 리플레이 버퍼가 인코더를 거기서 가져간다) */
  private replay: { rb: OsnOutput; rec: OsnOutput; str: OsnOutput } | null = null;
  private replayState: OutputState = 'off';
  private vcamState: OutputState = 'off';
  private statsTimer: NodeJS.Timeout | undefined;
  private levels: Record<string, number> = {};
  private levelsTimer: NodeJS.Timeout | undefined;
  private displays = new Map<string, { scene?: string; handle: Buffer; rect: DisplayRect; dark: boolean }>();
  private lastSnapshot: EngineSnapshot | null = null;

  constructor(
    private readonly emit: (ev: EngineEvent) => void,
    private readonly paths: EnginePaths,
  ) {}

  getStatus() {
    return this.status;
  }

  private setStatus(s: EngineStatus) {
    this.status = s;
    this.emit({ type: 'status', status: s });
  }

  /** 엔진 파일 폴더 찾기 (후보는 메인 프로세스가 준다: TOONA_OSN_DIR → 설치본 resources → 개발 vendor) */
  private findDir(): string | null {
    return this.paths.osnDirs.find((d) => d && fs.existsSync(path.join(d, 'obs_studio_client.node'))) ?? null;
  }

  /** 엔진 켜기. 실패해도 앱은 계속 쓰고, 상태로 이유를 알린다 */
  start(overlayBase: string, video: VideoConfig) {
    this.overlayBase = overlayBase;
    this.videoConfig = video;
    if (process.platform !== 'win32') return this.setStatus({ state: 'unavailable', reason: '방송 엔진은 윈도우에서만 돌아가요.' });
    const dir = this.findDir();
    if (!dir) return this.setStatus({ state: 'unavailable', reason: '방송 엔진 파일이 없어요. 설치 파일을 다시 받아 설치해 주세요.' });
    this.setStatus({ state: 'starting' });
    try {
      const req = createRequire(__filename);
      const osn: Osn = req(dir);
      this.osn = osn;
      const code = osn.NodeObs.IPC.host(`toona-studio-${process.pid}-${Date.now()}`);
      if (code !== 0) throw new Error(`엔진 프로세스를 띄우지 못했어요 (코드 ${code}).`);
      osn.NodeObs.SetWorkingDirectory(dir);
      const dataDir = this.paths.dataDir;
      fs.mkdirSync(dataDir, { recursive: true });
      const init = osn.NodeObs.OBS_API_initAPI({
        language: 'ko-KR',
        appDataPath: dataDir,
        version: this.paths.appVersion,
        // 빈 문자열이면 스트림랩스 오류 수집 서버로 보낸다 → 이 PC 밖으로 나가지 않게 막아 둔다
        crashServerUrl: 'http://127.0.0.1:9/',
      });
      if (init !== 0) throw new Error(`엔진 초기화에 실패했어요 (코드 ${init}). 그래픽 드라이버를 업데이트해 보세요.`);
      osn.AudioFactory.audioContext = { sampleRate: 48000, speakers: 2 };
      this.video = osn.VideoFactory.create();
      this.applyVideo();
      this.transition = osn.TransitionFactory.create('fade_transition', 'toona-transition', {});
      this.transitionKey = JSON.stringify({ obsId: 'fade_transition', settings: {} });
      osn.Global.setOutputSource(0, this.transition);
      this.setupAudio();
      const encoders: string[] = osn.VideoEncoderFactory.types();
      this.setStatus({ state: 'ready', version: String(osn.NodeObs.OBS_API_getVersion?.() ?? ''), encoders });
      this.statsTimer = setInterval(() => {
        this.sendStats();
        // 원본 크기가 늦게 정해지거나 바뀌면(창 크기 변경 등) 자르기를 다시 맞춘다
        for (const entry of this.scenes.values()) for (const t of entry.items.values()) if (t.crop) this.applyCrop(t);
      }, 1000);
      if (this.lastSnapshot) this.sync(this.lastSnapshot);
    } catch (e) {
      this.setStatus({ state: 'error', message: e instanceof Error ? e.message : String(e) });
      this.safeDisconnect();
    }
  }

  /** 끄는 중: 장면 맞추기·화면 설정 바꾸기·새 출력 시작을 하지 않는다 (정리하는 동안 엔진을 다시 건드리지 않게) */
  private closing = false;

  private ready() {
    return this.status.state === 'ready' && !!this.osn && !this.closing;
  }

  // ---------------------------------------------------------------- 비디오·오디오

  private applyVideo() {
    if (!this.video || this.closing) return;
    const { width, height, fps } = this.videoConfig;
    this.video.video = videoInfo(CANVAS, width, height, fps);
    this.applyVertical();
  }

  /** 세로 화면 만들기·크기 바꾸기·없애기 */
  private applyVertical() {
    const v = this.videoConfig.vertical;
    if (!v) {
      if (this.vvideo) this.dropVertical();
      return;
    }
    const created = !this.vvideo;
    if (!this.vvideo) {
      this.vvideo = this.osn.VideoFactory.create() as OsnVideo;
      // 화면이 둘이 됐으니 가로 항목은 가로 화면에만 그리게 한다
      for (const entry of this.scenes.values()) for (const t of entry.items.values()) this.setCanvas(t.item, this.video);
    }
    this.vvideo.video = videoInfo(VCANVAS, v.width, v.height, this.videoConfig.fps);
    if (created && this.lastSnapshot && this.ready()) this.sync(this.lastSnapshot);
    const p = this.pendingVertical;
    if (created && p) this.showDisplay(p.handle, 'vertical', p.rect, p.dark);
  }

  private dropVertical() {
    for (const entry of this.scenes.values())
      for (const t of entry.items.values())
        if (t.vitem) {
          try {
            t.vitem.remove();
          } catch {
            /* 이미 없음 */
          }
          t.vitem = null;
          t.vKey = '';
          entry.order = '';
        }
    this.hideDisplay('vertical');
    try {
      this.vvideo?.destroy();
    } catch {
      /* 이미 없음 */
    }
    this.vvideo = null;
  }

  private setCanvas(item: OsnSceneItem, video: OsnVideo | null) {
    if (!video) return;
    try {
      item.video = video;
    } catch (e) {
      console.warn('[engine] 항목 화면 지정 실패', e);
    }
  }

  /** 송출 해상도·fps 바꾸기 (방송·녹화 중에는 다음에 끝난 뒤 적용) */
  setVideo(v: VideoConfig) {
    this.videoConfig = v;
    if (this.ready()) this.applyVideoIfIdle();
  }

  private setupAudio() {
    const osn = this.osn;
    // 채널 1 = 데스크톱 소리, 3 = 마이크 (OBS 기본 배치)
    this.createAudio('desktop', 'wasapi_output_capture', 1, { device_id: 'default' }, 'default');
    this.createAudio('mic', 'wasapi_input_capture', 3, { device_id: 'default' }, 'default');
    osn.NodeObs.RegisterVolmeterCallback?.((objs: { sourceName: string; peak: number[] }[]) => {
      for (const o of objs) {
        const id = o.sourceName.replace(/^toona-audio:/, '');
        this.levels[id] = dbToLevel(Math.max(...o.peak));
      }
    });
    this.levelsTimer = setInterval(() => {
      if (Object.keys(this.levels).length) this.emit({ type: 'levels', levels: { ...this.levels } });
    }, 100);
  }

  /**
   * 전환 효과 맞추기: 종류가 같으면 설정만 고치고, 다르면 새로 만들어 지금 방송 장면을 넣은 뒤 바꿔 끼운다.
   */
  private applyTransition(snap: EngineSnapshot) {
    const plan = planTransition(snap.transition);
    this.transitionMs = plan.duration;
    const key = JSON.stringify({ obsId: plan.obsId, settings: plan.settings });
    if (key === this.transitionKey || !this.transition) return;
    const osn = this.osn;
    const prev = JSON.parse(this.transitionKey || '{}') as { obsId?: string };
    try {
      if (prev.obsId === plan.obsId) {
        this.transition.update(plan.settings);
      } else {
        const next = osn.TransitionFactory.create(plan.obsId, `toona-transition:${plan.obsId}`, plan.settings);
        const current = this.tbar ? this.tbar.scene : this.programSceneId ? this.scenes.get(this.programSceneId)?.scene : null;
        if (current) next.set(current);
        osn.Global.setOutputSource(0, next);
        const old = this.transition;
        this.transition = next;
        try {
          old.release();
        } catch {
          /* 이미 정리됨 */
        }
      }
      this.transitionKey = key;
    } catch (e) {
      console.warn('[engine] 전환 효과를 바꾸지 못했어요', plan.obsId, e);
      this.transitionKey = key; // 같은 실패를 계속 되풀이하지 않게
    }
  }

  /** 오디오 입력 하나 만들기: OBS 출력 칸에 꽂고 볼륨 조절기·소리 미터를 붙인다 */
  private createAudio(id: string, type: string, channel: number, settings: Settings, deviceId: string): AudioEntry {
    const osn = this.osn;
    const input: OsnInput = osn.InputFactory.create(type, `toona-audio:${id}`, settings);
    osn.Global.setOutputSource(channel, input);
    const fader = osn.FaderFactory.create(1); // IEC
    fader.attach(input);
    const volmeter = osn.VolmeterFactory.create(1);
    volmeter.attach(input);
    const a: AudioEntry = { input, fader, volmeter, deviceId, filters: newFilterSet(), channel, type, adv: '' };
    this.audio.set(id, a);
    return a;
  }

  private releaseAudio(id: string) {
    const a = this.audio.get(id);
    if (!a) return;
    this.audio.delete(id);
    delete this.levels[id];
    try {
      for (const f of a.filters.map.values()) this.dropFilter(a.input, f);
      a.filters.map.clear();
      this.osn.Global.setOutputSource(a.channel, null);
      a.volmeter.detach();
      a.volmeter.destroy();
      a.fader.detach();
      a.fader.destroy();
      a.input.release();
    } catch (e) {
      console.warn('[engine] 오디오 정리 실패', e);
    }
  }

  /** 모니터링·싱크·트랙 적용 (바뀐 경우만). 돌려준 값을 adv로 기억한다 */
  private applyAudioAdv(input: OsnInput, ch: EngineSnapshot['mixer'][number] | undefined, kind: AudioChannel['kind'], before: string) {
    const mon = MONITOR_TYPE[ch?.monitor ?? defaultMonitor(kind)] ?? 0;
    const sync = ch?.syncMs ?? 0;
    const mask = mixerMask(ch?.tracks);
    const key = `${mon}|${sync}|${mask}`;
    if (key === before) return before;
    try {
      input.monitoringType = mon;
      input.syncOffset = syncOffset(sync);
      input.audioMixers = mask;
    } catch (e) {
      console.warn('[engine] 모니터링·싱크·트랙을 바꾸지 못했어요', e);
    }
    return key;
  }

  /** 트랙 나누기 녹화에 담을 트랙 (마지막 믹서 기준) */
  private trackMask = 1;

  /** 믹서 맞추기: 볼륨·음소거·장치·모니터링·싱크·트랙, 추가 채널 만들기/지우기, 위젯 소리 크기 */
  private syncMixer(mixer: EngineSnapshot['mixer']) {
    const wanted = new Set<string>(['desktop', 'mic']);
    let widgetVolume = 1;
    const alert = mixer.find((c) => c.kind === 'alert');
    this.trackMask = recordMask(mixer);
    for (const ch of mixer) {
      if (ch.kind === 'alert') {
        // 위젯 소리: 볼륨 막대(0~100)를 소리 크기 배율로 (제곱이 귀로 듣기에 자연스럽다)
        widgetVolume = ch.muted ? 0 : (Math.max(0, Math.min(100, ch.volume)) / 100) ** 2;
        continue;
      }
      const extraType = EXTRA_AUDIO_TYPES[ch.kind];
      const key = ch.kind === 'mic' || ch.kind === 'desktop' ? ch.kind : ch.id;
      const devKey = ch.kind === 'app' ? 'window' : 'device_id';
      const dev = ch.deviceId || (ch.kind === 'app' ? '' : 'default');
      let a = this.audio.get(key);
      if (extraType) {
        wanted.add(key);
        if (a && a.type !== extraType) {
          this.releaseAudio(key);
          a = undefined;
        }
        if (!a) {
          if (!dev) continue; // 프로그램을 아직 안 골랐다
          const used = new Set([...this.audio.values()].map((x) => x.channel));
          const free = EXTRA_AUDIO_CHANNELS.find((n) => !used.has(n));
          if (!free) continue;
          try {
            a = this.createAudio(key, extraType, free, { [devKey]: dev }, dev);
          } catch (e) {
            console.warn('[engine] 오디오 채널을 만들지 못했어요', ch.kind, e);
            continue;
          }
        }
      }
      if (!a) continue;
      a.fader.deflection = Math.max(0, Math.min(1, ch.volume / 100));
      a.input.muted = ch.muted;
      a.adv = this.applyAudioAdv(a.input, ch, ch.kind, a.adv);
      if (dev !== a.deviceId) {
        if (!dev) {
          this.releaseAudio(key); // 프로그램 고르기를 지웠다
          continue;
        }
        a.input.update({ [devKey]: dev });
        a.deviceId = dev;
      }
      this.syncFilters(a.input, a.filters, ch.filters, `audio-${ch.id}`);
    }
    for (const id of [...this.audio.keys()]) if (!wanted.has(id)) this.releaseAudio(id);
    // 위젯·텍스트(위젯 화면 브라우저 소스) 소리 크기
    for (const entry of this.scenes.values())
      for (const t of entry.items.values()) {
        if (t.overlay) t.adv = this.applyAudioAdv(t.input, alert, 'alert', t.adv);
        if (t.overlay && t.volume !== widgetVolume) {
          try {
            if (!t.fader) {
              t.fader = this.osn.FaderFactory.create(1);
              t.fader.attach(t.input);
            }
            t.fader.mul = widgetVolume; // 배율 (1 = 그대로, 0 = 무음)
            t.volume = widgetVolume;
          } catch (e) {
            console.warn('[engine] 위젯 소리 크기를 바꾸지 못했어요', e);
            t.volume = widgetVolume;
          }
        }
      }
  }

  // ---------------------------------------------------------------- 장면·소스 맞추기

  sync(snap: EngineSnapshot) {
    this.lastSnapshot = snap;
    if (!this.ready()) return;
    const osn = this.osn;
    try {
      const seen = new Set<string>();
      // 장면을 먼저 모두 만들어 둔다 (장면 안에 넣은 장면이 뒤에 있어도 찾을 수 있게)
      for (const sc of snap.scenes) {
        seen.add(sc.id);
        if (!this.scenes.has(sc.id)) this.scenes.set(sc.id, { scene: osn.SceneFactory.create(obsSceneName(sc.id)), items: new Map(), order: '' });
      }
      const nesting = acceptedNesting(snap.scenes);
      // 장면 복제 복사본은 원래 장면의 입력을 쓰므로 원래 장면들을 먼저 맞춘다
      const ordered = [...snap.scenes].sort((a, b) => Number(!!a.copyOf) - Number(!!b.copyOf));
      // 장면 하나가 실패해도 나머지 장면·방송 장면 바꾸기는 계속한다
      for (const sc of ordered)
        try {
          this.syncScene(this.scenes.get(sc.id)!, sc.sources, sc.copyOf ? null : snap.selectedSourceId, sc.id, nesting, sc.copyOf);
        } catch (e) {
          console.warn('[engine] 장면 맞추기 실패', sc.id, e);
        }
      this.applyTransition(snap);
      // 스튜디오 모드 T바
      let tbarDone = false;
      if (typeof snap.tbar === 'number') this.syncTbar(snap.tbar, snap.editSceneId);
      else if (this.tbar) {
        tbarDone = true;
        // 취소(방송 장면 그대로)면 원래 방송 장면으로 되돌린다. 마치면 아래에서 새 방송 장면을 바로 넣는다 (이미 다 넘어간 모습이라 효과 없이)
        const cur = snap.programSceneId === this.programSceneId ? this.scenes.get(this.programSceneId) : null;
        if (cur && this.transition) (this.transition as any).set(cur.scene);
      }
      // 방송 장면 바꾸기 (고른 전환 효과로)
      if (snap.programSceneId !== this.programSceneId) {
        const target = this.scenes.get(snap.programSceneId);
        if (target && this.transition) {
          if (this.programSceneId && !tbarDone) (this.transition as any).start(this.transitionMs, target.scene);
          else (this.transition as any).set(target.scene);
          this.programSceneId = snap.programSceneId;
        }
      }
      if (tbarDone) this.dropTbar();
      // 없어진 장면 정리 (장면 삭제·컬렉션 바꾸기). 방송 장면을 먼저 바꾼 뒤에 지운다
      for (const [id, entry] of this.scenes) {
        if (seen.has(id)) continue;
        // 이전 프로그램 복사본: 지금 전환이 그 장면에서 넘어가는 중이므로 전환이 끝난 뒤에 지운다
        if (id.startsWith(PROGRAM_COPY_PREFIX)) {
          this.scenes.delete(id);
          this.retire(entry);
          continue;
        }
        for (const t of entry.items.values()) this.dropItem(t);
        // 이 장면을 보던 프로젝터 화면은 닫는다 (창은 검게 남는다)
        for (const [name, d] of this.displays) if (name.startsWith('proj-') && d.scene === id) this.hideDisplay(name);
        entry.scene.release();
        this.scenes.delete(id);
      }
      // 믹서는 바뀌었거나 새 항목(위젯 화면 소리 크기 맞추기)이 생겼을 때만. 소스를 끄는 동안 매번 소리 장치를 건드리지 않게
      const mixerKey = JSON.stringify(snap.mixer);
      if (mixerKey !== this.mixerKey || this.itemsAdded) {
        this.syncMixer(snap.mixer);
        this.mixerKey = mixerKey;
        this.itemsAdded = false;
      }
      // 스튜디오 모드 미리보기 칸이 보는 장면
      const edit = this.displays.get('edit');
      if (edit && edit.scene !== snap.editSceneId) this.reopenEditDisplay();
    } catch (e) {
      console.warn('[engine] sync 실패', e);
    }
  }

  /** copyOf: 스튜디오 모드 장면 복제 복사본이면 원래 장면 id (입력은 원래 장면 것을 같이 쓰고 배치만 따로) */
  private syncScene(entry: SceneEntry, sources: EngineSource[], selected: string | null, sceneId: string, nesting: Set<string>, copyOf?: string) {
    const osn = this.osn;
    const seen = new Set<string>();
    // 아래(마지막)부터 추가해야 OBS 순서가 맞는다
    for (const src of [...sources].reverse()) {
      // 소스 하나가 실패해도(장치 없음 등) 다른 소스는 계속 맞춘다. 이미 있던 항목은 지우지 않는다
      try {
        const plan = planInput(src, this.overlayBase);
        // 장면 안에 장면: 없는 장면·돌고 도는 넣기는 건너뛴다 (있던 항목은 아래에서 정리)
        const nested = plan.type.startsWith('scene:') ? plan.type.slice(6) : null;
        if (nested !== null && (!this.scenes.has(nested) || !nesting.has(`${sceneId}/${src.id}`))) continue;
        // 복사본: 원래 장면에 아직(또는 이제) 없는 입력은 건너뛴다
        const shared = copyOf && nested === null ? this.scenes.get(copyOf)?.items.get(src.id) : undefined;
        if (copyOf && nested === null && !shared) continue;
        seen.add(src.id);
        const settingsKey = JSON.stringify(plan.settings);
        let t = entry.items.get(src.id);
        if (t && (t.type !== plan.type || (shared && t.input !== shared.input))) {
          this.dropItem(t);
          entry.items.delete(src.id);
          t = undefined;
        }
        if (!t && nested) {
          const input = this.scenes.get(nested)!.scene.source;
          const item = entry.scene.add(input);
          // 항목을 가로 화면(캔버스)에 붙인다. 엔진은 미리보기와 같은 캔버스의 항목에만 선택 테두리를 그린다 (설치 파일 분석: OSN DrawSelectedSource)
          this.setCanvas(item, this.video);
          item.boundsAlignment = 0;
          t = { input, item, settingsKey, type: plan.type, transformKey: '', visible: true, filters: newFilterSet(), crop: null, cropKey: '', overlay: false, volume: 1, fader: null, adv: '', ref: true };
          entry.items.set(src.id, t);
          entry.order = '';
          this.itemsAdded = true;
        } else if (!t && shared) {
          // 복사본 항목: 원래 장면의 입력을 그대로 넣는다 (속성·필터·소리는 원래 장면 쪽에서 맞춘다)
          const item = entry.scene.add(shared.input);
          this.setCanvas(item, this.video);
          item.boundsAlignment = 0;
          t = { input: shared.input, item, settingsKey, type: plan.type, transformKey: '', visible: true, filters: newFilterSet(), crop: null, cropKey: '', overlay: false, volume: 1, fader: null, adv: '', ref: true };
          entry.items.set(src.id, t);
          entry.order = '';
        } else if (!t) {
          const input: OsnInput = osn.InputFactory.create(plan.type, obsInputName(src.id), plan.settings);
          // 위젯 소리(TTS·영상 후원)는 방송에 섞고 스트리머도 듣게 한다 (위젯 화면만: 사용자가 넣은 웹 페이지는 다른 소스처럼)
          if (plan.type === 'browser_source' && plan.fit === 'exact') input.monitoringType = 2;
          // 장면 소스 소리(미디어·웹 페이지 등)는 1번 트랙(전체 소리)에만. 위젯 화면은 믹서의 위젯 소리 설정을 따른다
          else
            try {
              input.audioMixers = 1;
            } catch {
              /* 소리가 없는 소스 */
            }
          // 캔버스가 하나라 지정하지 않는다 (지정하려면 transform도 함께 줘야 함)
          const item = entry.scene.add(input);
          // 항목을 가로 화면(캔버스)에 붙인다. 엔진은 미리보기와 같은 캔버스의 항목에만 선택 테두리를 그린다 (설치 파일 분석: OSN DrawSelectedSource)
          this.setCanvas(item, this.video);
          item.boundsAlignment = 0;
          t = { input, item, settingsKey, type: plan.type, transformKey: '', visible: true, filters: newFilterSet(), crop: null, cropKey: '', overlay: plan.type === 'browser_source' && plan.fit === 'exact', volume: 1, fader: null, adv: '' };
          entry.items.set(src.id, t);
          entry.order = '';
          this.itemsAdded = true;
        } else if (t.settingsKey !== settingsKey && !t.ref) {
          t.input.update(plan.settings);
          t.settingsKey = settingsKey;
        }
        const tr = planTransform(src, plan);
        const transformKey = JSON.stringify(tr);
        if (t.transformKey !== transformKey) {
          applyTransform(t.item, tr, t.transformKey ? t.tr : undefined);
          t.tr = tr;
          t.transformKey = transformKey;
        }
        this.syncVertical(entry, t, src, plan);
        t.crop = hasCrop(src.xf?.crop) ? clampCrop(src.xf?.crop) : null;
        this.applyCrop(t);
        const hv = horizontalVisible(src);
        if (t.visible !== hv) {
          t.item.visible = hv;
          t.visible = hv;
        }
        // (선택 표시는 화면 위 투명한 창이 그린다. OBS에도 알려 두되, 값을 읽지 않고 바뀔 때만 보낸다)
        // 선택 여부 (엔진 쪽 상태 맞추기). 값을 읽지 않고 바뀔 때만 보낸다
        const sel = src.id === selected;
        if (t.sel !== sel) {
          t.item.selected = sel;
          if (t.vitem) t.vitem.selected = sel;
          t.sel = sel;
        }
        // 장면에 건 필터는 그 장면을 쓰는 모든 곳에 걸리므로 장면 소스에는 필터를 쓰지 않는다
        if (!t.ref) this.syncFilters(t.input, t.filters, src.filters, src.id);
      } catch (e) {
        if (entry.items.has(src.id)) seen.add(src.id);
        console.warn('[engine] 소스 맞추기 실패', src.id, e);
      }
    }
    for (const [id, t] of entry.items) {
      if (seen.has(id)) continue;
      this.dropItem(t);
      entry.items.delete(id);
      entry.order = '';
    }
    // 순서가 바뀌었으면 아래부터 차례로 맨 위로 올려 다시 쌓는다
    const order = sources.map((s) => s.id).join(',');
    if (order !== entry.order) {
      for (const src of [...sources].reverse()) {
        const t = entry.items.get(src.id);
        t?.item.moveTop();
        t?.vitem?.moveTop();
      }
      entry.order = order;
    }
  }

  /** 가로/세로 모드: 같은 입력을 세로 화면에도 넣고 위치·보임을 맞춘다 (세로 화면이 없거나 넣지 않을 소스면 뺀다) */
  private syncVertical(entry: { scene: OsnScene; order: string }, t: Tracked, src: EngineSource, plan: ReturnType<typeof planInput>) {
    const tr = this.vvideo ? planVertical(src, plan) : null;
    if (!tr) {
      if (t.vitem) {
        try {
          t.vitem.remove();
        } catch {
          /* 이미 없음 */
        }
        t.vitem = null;
        t.vKey = '';
        entry.order = '';
      }
      return;
    }
    if (!t.vitem) {
      t.vitem = entry.scene.add(t.input);
      this.setCanvas(t.vitem, this.vvideo);
      if (t.sel) t.vitem.selected = true;
      t.vitem.boundsAlignment = 0;
      t.vKey = '';
      t.vVisible = true;
      t.cropKey = ''; // 자르기를 세로 항목에도
      entry.order = '';
    }
    const key = JSON.stringify(tr);
    if (t.vKey !== key) {
      applyTransform(t.vitem, tr, t.vKey ? t.vtr : undefined);
      t.vtr = tr;
      t.vKey = key;
    }
    if (t.vVisible !== src.visible) {
      t.vitem.visible = src.visible;
      t.vVisible = src.visible;
    }
  }

  /**
   * 자르기: 비율 × 원본 크기(픽셀). 원본 크기를 아직 모르면(캡처가 막 시작됨) 1초마다 다시 해 본다.
   */
  private applyCrop(t: Tracked) {
    // 자르기가 없고 이미 풀어 둔 항목은 원본 크기를 묻지 않는다 (매번 OBS에 묻는 호출이라)
    if (!t.crop && t.cropKey === '' && t.cropClear) return;
    const w = t.input.width;
    const h = t.input.height;
    const key = t.crop ? `${JSON.stringify(t.crop)}|${w}x${h}` : '';
    if (key === t.cropKey) return;
    if (t.crop && (!w || !h)) return; // 크기를 알 때까지 기다림
    try {
      const c = t.crop ? cropPixels(t.crop, w, h) : { left: 0, top: 0, right: 0, bottom: 0 };
      t.item.crop = c;
      if (t.vitem) t.vitem.crop = c;
      t.cropKey = key;
      t.cropClear = !t.crop;
    } catch (e) {
      console.warn('[engine] 자르기 실패', e);
    }
  }

  /** 필터 맞추기: 없는 건 만들고, 바뀐 설정·켜짐만 고치고, 빠진 건 떼고, 순서를 맞춘다 */
  private syncFilters(input: OsnInput, set: FilterSet, list: SourceFilter[] | undefined, owner: string) {
    const osn = this.osn;
    const want = (list ?? []).filter((f) => FILTER_META[f.type]);
    const seen = new Set<string>();
    for (const f of want) {
      seen.add(f.id);
      const meta = FILTER_META[f.type];
      const settings = obsFilterSettings(f);
      const settingsKey = JSON.stringify(settings);
      let t = set.map.get(f.id);
      if (t && t.type !== meta.obsId) {
        this.dropFilter(input, t);
        set.map.delete(f.id);
        t = undefined;
      }
      if (!t) {
        try {
          const filter = osn.FilterFactory.create(meta.obsId, `toona-filter:${owner}:${f.id}`, settings);
          if (!filter) continue;
          (input as any).addFilter(filter);
          t = { filter, type: meta.obsId, settingsKey, enabled: true };
          set.map.set(f.id, t);
          set.order = '';
        } catch (e) {
          console.warn('[engine] 필터를 만들지 못했어요', meta.obsId, e);
          continue;
        }
      } else if (t.settingsKey !== settingsKey) {
        t.filter.update(settings);
        t.settingsKey = settingsKey;
      }
      if (t.enabled !== f.enabled) {
        t.filter.enabled = f.enabled;
        t.enabled = f.enabled;
      }
    }
    for (const [id, t] of set.map) {
      if (seen.has(id)) continue;
      this.dropFilter(input, t);
      set.map.delete(id);
      set.order = '';
    }
    // 순서: 차례로 맨 아래로 보내면 목록 순서와 같아진다 (위에서부터 적용)
    const order = want.map((f) => f.id).join(',');
    if (order !== set.order) {
      for (const f of want) {
        const t = set.map.get(f.id);
        if (t) (input as any).setFilterOrder(t.filter, 3 /* Bottom */);
      }
      set.order = order;
    }
  }

  private dropFilter(input: OsnInput, t: TrackedFilter) {
    try {
      (input as any).removeFilter(t.filter);
      t.filter.release();
    } catch {
      /* 이미 없음 */
    }
  }

  /** 이 입력을 장면 복제 복사본(지금 것·지우기를 기다리는 것)이 쓰고 있는지 */
  private shownByCopy(input: OsnInput) {
    const uses = (e: SceneEntry) => [...e.items.values()].some((x) => x.ref && x.input === input);
    for (const [id, e] of this.scenes) if (id.startsWith(PROGRAM_COPY_PREFIX) && uses(e)) return true;
    for (const r of this.retired) if (uses(r.entry)) return true;
    return false;
  }

  /** 장면 하나 지우기 (항목을 빼고 장면을 놓는다) */
  private dropScene(entry: SceneEntry) {
    try {
      for (const t of entry.items.values()) this.dropItem(t);
      entry.scene.release();
    } catch {
      /* 이미 정리됨 */
    }
  }

  /** 이전 프로그램 복사본: 전환이 끝날 만큼 기다렸다가 지운다 */
  private retire(entry: SceneEntry) {
    const rec = {
      entry,
      timer: setTimeout(() => {
        this.retired.delete(rec);
        if (this.osn) this.dropScene(entry);
      }, this.transitionMs + 1500),
    };
    this.retired.add(rec);
  }

  /**
   * T바 모습 맞추기: 지금 방송 장면(아래) + 편집 장면(위, 불투명도 t)을 겹친 임시 장면을 방송에 내보낸다.
   * 편집 장면에는 필터를 걸 수 없으므로(편집 화면에도 걸린다) 편집 장면을 한 번 더 감싼 장면에 불투명도 필터를 건다
   */
  private syncTbar(t: number, toId: string) {
    const from = this.scenes.get(this.programSceneId);
    const to = this.scenes.get(toId);
    if (!from || !to || !this.transition) return;
    const osn = this.osn;
    if (!this.tbar || this.tbar.from !== this.programSceneId || this.tbar.to !== toId) {
      const n = Date.now();
      const scene: OsnScene = osn.SceneFactory.create(`toona-tbar:${n}`);
      const wrap: OsnScene = osn.SceneFactory.create(`toona-tbar-top:${n}`);
      this.setCanvas(scene.add(from.scene.source), this.video);
      this.setCanvas(wrap.add(to.scene.source), this.video);
      const filter = osn.FilterFactory.create('color_filter_v2', `toona-tbar-filter:${n}`, { opacity: t });
      (wrap.source as any).addFilter(filter);
      this.setCanvas(scene.add(wrap.source), this.video);
      (this.transition as any).set(scene);
      this.dropTbar();
      this.tbar = { scene, wrap, filter, from: this.programSceneId, to: toId, t };
      return;
    }
    if (this.tbar.t !== t) {
      this.tbar.filter.update({ opacity: t });
      this.tbar.t = t;
    }
  }

  /** T바 임시 장면 정리 (방송 화면을 먼저 다른 장면으로 바꾼 뒤에 부른다) */
  private dropTbar() {
    const tb = this.tbar;
    if (!tb) return;
    this.tbar = null;
    try {
      (tb.wrap.source as any).removeFilter(tb.filter);
      tb.filter.release();
    } catch {
      /* 이미 정리됨 */
    }
    try {
      tb.scene.release();
      tb.wrap.release();
    } catch {
      /* 이미 정리됨 */
    }
  }

  private dropItem(t: Tracked) {
    try {
      // 이 항목이 붙인 필터도 놓는다 (안 놓으면 엔진 쪽에 남는다)
      // 방송 중인 장면 복제 복사본이 아직 보여 주는 입력이면 필터도 그대로 둔다 (방송 화면이 바뀌지 않게)
      if (!t.ref && !this.shownByCopy(t.input)) {
        for (const f of t.filters.map.values()) this.dropFilter(t.input, f);
        t.filters.map.clear();
      }
      if (t.fader) {
        t.fader.detach();
        t.fader.destroy();
        t.fader = null;
      }
      t.vitem?.remove();
      t.vitem = null;
      t.item.remove();
      if (t.ref) return; // 넣어 둔 장면·복사본이 같이 쓰는 입력은 지우지 않는다
      // 방송 중인 장면 복제 복사본이 아직 보여 주는 입력이면 OBS에서 빼지 않고 손만 놓는다 (복사본이 사라질 때 같이 없어진다)
      if (!this.shownByCopy(t.input)) t.input.remove();
      t.input.release();
    } catch {
      /* 이미 지워짐 */
    }
  }

  // ---------------------------------------------------------------- 장치 목록

  /** 소스 속성 창: 이 PC의 카메라·모니터·창 목록 (OBS 속성에서 읽는다) */
  listDevices(kind: DeviceKind): DeviceList {
    if (!this.ready()) return { items: [] };
    const d = DEVICE_INPUT[kind];
    if (!d) return { items: [] };
    const probe: OsnInput = this.osn.InputFactory.create(d.type, `toona-probe:${kind}:${Date.now()}`, kind === 'game' ? { capture_mode: 'window' } : {});
    try {
      const items = probe.properties.get(d.key)?.details?.items ?? [];
      const list = items.filter((x) => String(x.value) !== '' && (d.key !== 'device_id' || String(x.value) !== 'default')).map((x) => ({ value: String(x.value), label: x.name }));
      return { items: kind === 'game' ? [{ value: GAME_ANY, label: '전체 화면 게임 자동' }, ...list] : list };
    } finally {
      probe.release();
    }
  }

  // ---------------------------------------------------------------- 송출
  //
  // 다중 송출: 기본 송출(설정 › 방송)과 함께 송출 대상은 하나씩 따로 켜고 끌 수 있다.
  // 하나라도 나가면 방송 중이고 모두 꺼져야 방송이 끝난다 (프리즘 라이브와 같음).
  // 가로 화면 + 화질 같게인 대상은 기본 송출이 나가는 동안 그 압축(인코더)을 같이 쓴다 → 컴퓨터가 덜 바쁘다.
  // 기본 송출이 아직 연결 중이면 연결될 때까지 기다렸다가 시작한다 (기본 송출이 실패하면 따로 압축해서 시작).

  /** 연 출력 → 우리가 만든 인코더·서비스 (OSN getter는 매번 새 객체를 돌려줘서 직접 들고 있는다) */
  private outParts = new Map<OsnOutput, { v: any; a: any; svc: any; shared: boolean }>();
  /** 인코더 → 쓰는 출력 수 (0이 되어야 놓아준다) */
  private encRefs = new Map<any, number>();
  /** 기본 송출이 연결되길 기다리는 대상 (연결되면 압축을 같이 써서 시작) */
  private pending = new Map<string, { t: StreamTargetStart; enc: { encoder: StreamStart['encoder']; bitrate: number } }>();
  /** 사용자가 기본 송출만 멈춤 (이때 끝나는 건 오류로 알리지 않는다) */
  private mainUserStop = false;
  /** 이번 기본 송출이 한 번이라도 나갔음 (연결도 못 하고 끝나면 '같이 멈춤'을 적용하지 않는다) */
  private mainEverLive = false;

  startStream(opts: StreamStart): { ok: true } | { ok: false; error: string } {
    if (!this.ready() || !this.video) return { ok: false, error: '방송 엔진이 준비되지 않았어요.' };
    this.sweepOutputs();
    if (this.mainState !== 'off') return { ok: false, error: '이미 방송 중이에요.' };
    // 다시 시작하면 [방송 종료] 중이던 것은 취소된 것으로 본다 (남은 출력이 끝나는 중이어도 전체 상태는 출력들로 다시 따진다)
    this.userStopping = false;
    this.mainError = undefined;
    this.mainUserStop = false;
    this.mainEverLive = false;
    try {
      this.applyVideoIfIdle();
      const stream = this.makeStream({ ...opts, protocol: 'rtmp', audioBitrate: 160 }, this.video, 'main');
      // 이미 정리한 예전 출력의 늦은 신호는 무시
      stream.signalHandler = (s) => {
        if (this.stream === stream) this.onStreamSignal(s);
      };
      this.stream = stream;
      this.setMain('starting');
      stream.start();
    } catch (e) {
      this.releaseStream();
      this.setMain('off', e instanceof Error ? e.message : String(e));
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    // 같이 시작할 대상: 하나가 실패해도 나머지는 계속 (대상마다 상태를 따로 알린다)
    this.startTargetList(opts.targets ?? [], opts);
    return { ok: true };
  }

  /** 대상만 시작 (기본 송출과 관계없이, 이미 나가는 대상은 그대로) */
  startTargets(opts: TargetsStart): { ok: true } | { ok: false; error: string } {
    if (!this.ready() || !this.video) return { ok: false, error: '방송 엔진이 준비되지 않았어요.' };
    this.sweepOutputs();
    this.userStopping = false;
    if (this.streamState === 'off') this.mainError = undefined;
    if (this.extra.size + this.pending.size === 0) this.applyVideoIfIdle();
    this.startTargetList(opts.targets ?? [], opts);
    return { ok: true };
  }

  private startTargetList(list: StreamTargetStart[], enc: { encoder: StreamStart['encoder']; bitrate: number }) {
    const seen = new Set<string>();
    for (const t of list) {
      if (!t || typeof t.id !== 'string' || !t.id || t.id === 'main' || seen.has(t.id)) continue;
      seen.add(t.id);
      if (this.extra.has(t.id) || this.pending.has(t.id)) continue;
      if (this.extra.size + this.pending.size >= MAX_TARGETS) {
        this.emitTarget(t.id, 'off', `함께 송출은 ${MAX_TARGETS}곳까지 할 수 있어요.`);
        continue;
      }
      this.startTarget(t, enc);
    }
  }

  /** 끝났는데 아직 정리 전인 출력은 지금 정리한다 (연결 실패로 끝난 출력 등) */
  private sweepOutputs() {
    if (this.mainState === 'off' && this.stream) this.releaseStream();
    for (const [id, x] of this.extra)
      if (x.state === 'off') {
        this.extra.delete(id);
        this.releaseOutput(x.out);
      }
  }

  /** 기본 송출 출력의 압축을 같이 쓸 수 있는지 (기본 송출이 나가는 중이어야 한다) */
  private mainParts() {
    if (!this.stream || this.mainState !== 'live') return null;
    return this.outParts.get(this.stream) ?? null;
  }

  /**
   * 송출 출력 하나 만들기 (아직 시작 전). tag는 OBS 객체 이름을 겹치지 않게.
   * share가 있으면 그 인코더를 같이 쓴다 (가로 화면 + 화질 같게)
   */
  private makeStream(
    o: { server: string; key: string; encoder: StreamStart['encoder']; bitrate: number; protocol: 'rtmp' | 'srt' | 'whip'; audioBitrate: number },
    video: OsnVideo,
    tag: string,
    share?: { v: any; a: any } | null,
  ): OsnOutput {
    const osn = this.osn;
    const stream: OsnOutput = osn.SimpleStreamingFactory.create();
    let v: any;
    let a: any;
    let svc: any;
    try {
      if (share) {
        v = share.v;
        a = share.a;
      } else {
        const encoderId = pickEncoder(o.encoder, this.status.state === 'ready' ? this.status.encoders : []);
        v = osn.VideoEncoderFactory.create(encoderId, `toona-stream-video-${tag}`, { rate_control: 'CBR', bitrate: o.bitrate, keyint_sec: 2, bf: 0 });
        // WHIP(웹RTC)는 소리를 Opus로 보내야 한다
        a = osn.AudioEncoderFactory.create(o.protocol === 'whip' ? 'ffmpeg_opus' : 'ffmpeg_aac', `toona-stream-audio-${tag}`);
        a.bitrate = o.audioBitrate;
      }
      stream.videoEncoder = v;
      stream.audioEncoder = a;
      // SRT·RIST는 OBS처럼 사용자 지정 서버(rtmp_custom)에 srt:// 주소를 넣으면 엔진이 MPEG-TS로 보낸다
      svc =
        o.protocol === 'whip'
          ? osn.ServiceFactory.create('whip_custom', `${SERVICE_NAME}-${tag}`, { server: o.server, bearer_token: o.key })
          : osn.ServiceFactory.create('rtmp_custom', `${SERVICE_NAME}-${tag}`, { server: o.server, key: o.key, use_auth: false });
      stream.service = svc;
      stream.enforceServiceBitrate = false;
      stream.video = video;
      stream.delay = osn.DelayFactory.create();
      const reconnect = osn.ReconnectFactory.create();
      reconnect.enabled = true;
      reconnect.retryDelay = 5;
      reconnect.maxRetries = 20;
      stream.reconnect = reconnect;
      const network = osn.NetworkFactory.create();
      network.enableDynamicBitrate = !share;
      stream.network = network;
    } catch (e) {
      // 만들다 실패하면 이 출력이 만든 것만 정리 (같이 쓰는 인코더는 건드리지 않는다)
      try {
        osn.SimpleStreamingFactory.destroy(stream);
        if (!share) {
          v?.release?.();
          a?.release?.();
        }
        if (svc) osn.ServiceFactory.destroy(svc);
      } catch {
        /* 무시 */
      }
      throw e;
    }
    for (const enc of [v, a]) this.encRefs.set(enc, (this.encRefs.get(enc) ?? 0) + 1);
    this.outParts.set(stream, { v, a, svc, shared: !!share });
    return stream;
  }

  private startTarget(t: StreamTargetStart, enc: { encoder: StreamStart['encoder']; bitrate: number }, own = false): void {
    const video = t.canvas === 'vertical' ? this.vvideo : this.video;
    if (!video) return this.emitTarget(t.id, 'off', '세로 화면이 없어요. 위쪽 메뉴에서 [가로/세로 모드]를 켜 주세요.');
    // 스트림 키는 RTMP만 꼭 있어야 한다 (SRT 스트림 ID · WHIP 토큰은 없어도 되는 서버가 있다)
    if (!t.server || (!t.key && (t.protocol ?? 'rtmp') === 'rtmp')) return this.emitTarget(t.id, 'off', '서버 주소나 스트림 키가 비어 있어요.');
    const canShare = !own && sharesMainEncoder(t);
    // 기본 송출이 연결 중이면 연결될 때까지 기다린다 (그때 압축을 같이 쓴다)
    if (canShare && this.stream && (this.mainState === 'starting' || this.mainState === 'reconnecting')) {
      this.pending.set(t.id, { t, enc });
      this.emitTarget(t.id, 'starting');
      return;
    }
    const share = canShare ? this.mainParts() : null;
    let out: OsnOutput | null = null;
    try {
      const video2 = t.video ?? enc;
      out = this.makeStream(
        { server: t.server, key: t.key, encoder: video2.encoder, bitrate: video2.bitrate, protocol: t.protocol ?? 'rtmp', audioBitrate: t.audioBitrate ?? 160 },
        video,
        `t-${t.id.replace(/[^\w-]/g, '').slice(0, 24)}-${++this.outSeq}`,
        share,
      );
      const o = out;
      const x = { out: o, state: 'starting' as OutputState, t, enc, shared: !!share, retried: own, live: false };
      o.signalHandler = (s) => this.onTargetSignal(t.id, x, s);
      this.extra.set(t.id, x);
      this.emitTarget(t.id, 'starting', undefined, !!share);
      o.start();
    } catch (e) {
      this.extra.delete(t.id);
      if (out) this.releaseOutput(out);
      // 같이 쓰기로 시작하지 못하면 한 번은 따로 압축해서 다시
      if (share && !own) return this.startTarget(t, enc, true);
      this.emitTarget(t.id, 'off', e instanceof Error ? e.message : String(e));
    }
  }
  private outSeq = 0;

  /** 대상 하나의 상태를 알리고 전체 상태를 다시 따진다 */
  private emitTarget(id: string, state: OutputState, error?: string, shared?: boolean) {
    this.emit({ type: 'target', id, state, error, ...(shared !== undefined ? { shared } : {}) });
    this.recomputeStream();
  }

  private onTargetSignal(id: string, x: TargetOut, s: { type: string; signal: string; code: number; error: string }) {
    if (this.extra.get(id) !== x) return;
    const set = (state: OutputState, error?: string) => {
      x.state = state;
      this.emitTarget(id, state, error, x.shared);
    };
    switch (s.signal) {
      case 'start':
      case 'activate':
      case 'reconnect_success':
        x.live = true;
        set('live');
        break;
      case 'reconnect':
        set('reconnecting');
        break;
      case 'stop': {
        // 압축을 같이 쓰다 인코더 문제로 시작하지 못했으면 한 번은 따로 압축해서 다시 (-4 오류, -6 지원 안 함, -8·-65 인코더)
        if (s.code && x.shared && !x.live && !x.retried && [-4, -6, -8, -65].includes(s.code)) {
          console.warn(`[engine] 함께 송출 ${id}: 압축 같이 쓰기 실패(${s.code}) → 따로 압축해서 다시`);
          this.extra.delete(id);
          setTimeout(() => this.releaseOutput(x.out), 3000);
          this.startTarget(x.t, x.enc, true);
          break;
        }
        const stoppedByUser = x.state === 'stopping';
        set('off', s.code && !stoppedByUser ? outputErrorText(s.code, s.error) : undefined);
        // 연결에 실패하면 deactivate 신호가 오지 않는다 → 잠시 뒤에도 남아 있으면 직접 정리
        setTimeout(() => {
          if (this.extra.get(id) !== x || x.state !== 'off') return;
          this.extra.delete(id);
          this.releaseOutput(x.out);
          this.recomputeStream();
          this.applyVideoIfIdle();
        }, 3000);
        break;
      }
      case 'deactivate':
        this.extra.delete(id);
        this.releaseOutput(x.out);
        if (x.state !== 'off') set('off');
        else this.recomputeStream();
        this.applyVideoIfIdle();
        break;
    }
  }

  /** 대상 멈추기 (ids가 없으면 모두). 기다리던 대상은 바로 끈다 */
  stopTargets(ids?: string[]) {
    const want = ids ? new Set(ids) : null;
    for (const id of [...this.pending.keys()])
      if (!want || want.has(id)) {
        this.pending.delete(id);
        this.emitTarget(id, 'off');
      }
    for (const [id, x] of this.extra) {
      if (want && !want.has(id)) continue;
      if (x.state === 'off' || x.state === 'stopping') continue;
      x.state = 'stopping';
      this.emitTarget(id, 'stopping', undefined, x.shared);
      try {
        x.out.stop();
      } catch {
        this.extra.delete(id);
        this.releaseOutput(x.out);
        x.state = 'off';
        this.emitTarget(id, 'off');
      }
    }
    this.recomputeStream();
  }

  /** 기본 송출만 멈추기 (함께 송출은 대상마다 '기본 송출과 같이 멈춤'을 따른다) */
  stopMain() {
    if (!this.stream || this.mainState === 'off' || this.mainState === 'stopping') return;
    this.mainUserStop = true;
    this.setMain('stopping');
    try {
      this.stream.stop();
    } catch {
      this.releaseStream();
      this.setMain('off');
    }
  }

  /** 모두 멈추기 ([방송 종료]) */
  stopStream() {
    this.userStopping = true;
    this.stopTargets();
    this.stopMain();
    this.recomputeStream();
  }

  private onStreamSignal(s: { type: string; signal: string; code: number; error: string }) {
    switch (s.signal) {
      case 'start':
      case 'activate':
      case 'reconnect_success':
        this.setMain('live');
        break;
      case 'reconnect':
        this.setMain('reconnecting');
        break;
      case 'stop': {
        this.setMain('off', s.code && !this.mainUserStop ? outputErrorText(s.code, s.error) : undefined);
        // 연결에 실패하면 deactivate 신호가 오지 않는다 → 잠시 뒤에도 남아 있으면 직접 정리
        // (안 그러면 '방송 중'으로 여겨져 해상도·세로 화면 바꾸기가 계속 미뤄진다)
        const out = this.stream;
        setTimeout(() => {
          if (!out || this.stream !== out || this.mainState !== 'off') return;
          this.releaseStream();
          this.applyVideoIfIdle();
        }, 3000);
        break;
      }
      case 'deactivate':
        this.releaseStream();
        if (this.mainState !== 'off') this.setMain('off');
        this.applyVideoIfIdle();
        break;
    }
  }

  /** 기본 송출 상태 바꾸기: 'main' 대상으로도 알리고, 기다리던 대상·같이 멈출 대상을 처리한다 */
  private setMain(state: OutputState, error?: string) {
    const prev = this.mainState;
    this.mainState = state;
    if (error) this.mainError = error;
    this.emit({ type: 'target', id: 'main', state, error });
    if (state === 'live') this.mainEverLive = true;
    if (state === 'live' && prev !== 'live') {
      // 기다리던 대상을 압축을 같이 써서 시작
      const list = [...this.pending.values()];
      this.pending.clear();
      for (const p of list) this.startTarget(p.t, p.enc);
    }
    if (state === 'off' && prev !== 'off') {
      // '기본 송출과 같이 멈춤' 대상은 멈추고, 기다리던 대상은 따로 압축해서 시작
      const sync = this.mainEverLive ? [...this.extra].filter(([, x]) => x.t.syncStop).map(([id]) => id) : [];
      const list = [...this.pending.values()];
      this.pending.clear();
      for (const p of list) {
        if (p.t.syncStop && this.mainUserStop) this.emitTarget(p.t.id, 'off');
        else this.startTarget(p.t, p.enc, true);
      }
      if (sync.length) this.stopTargets(sync);
    }
    this.recomputeStream();
  }

  /** 전체 송출 상태: 하나라도 나가면 방송 중, 모두 꺼져야 끝 */
  private recomputeStream() {
    const states = [this.mainState, ...[...this.extra.values()].map((x) => x.state), ...[...this.pending.keys()].map(() => 'starting' as OutputState)];
    let next: OutputState;
    if (states.every((x) => x === 'off')) next = 'off';
    else if (this.userStopping) next = 'stopping';
    else if (states.includes('live')) next = 'live';
    else if (states.includes('reconnecting')) next = 'reconnecting';
    else if (states.includes('starting')) next = 'starting';
    else next = 'stopping';
    if (next === this.streamState) return;
    this.streamState = next;
    // 사용자가 끈 게 아니면 기본 송출 오류를 같이 알린다 (모두 끊겼을 때만)
    this.emit({ type: 'stream', state: next, error: next === 'off' && !this.userStopping ? this.mainError : undefined });
    if (next === 'off') this.userStopping = false;
  }

  private releaseStream() {
    const s = this.stream;
    this.stream = null;
    if (s) this.releaseOutput(s);
  }

  /** 출력 정리: 인코더는 쓰는 출력이 없을 때만 놓아준다 (함께 송출이 같이 쓰고 있을 수 있음) */
  private releaseOutput(s: OsnOutput) {
    const parts = this.outParts.get(s);
    this.outParts.delete(s);
    try {
      const v = parts ? parts.v : s.videoEncoder;
      const a = parts ? parts.a : s.audioEncoder;
      const svc = parts ? parts.svc : s.service;
      this.osn.SimpleStreamingFactory.destroy(s);
      for (const enc of [v, a]) {
        if (!enc) continue;
        const n = (this.encRefs.get(enc) ?? 1) - 1;
        if (n > 0) {
          this.encRefs.set(enc, n);
          continue;
        }
        this.encRefs.delete(enc);
        enc.release?.();
      }
      if (svc) this.osn.ServiceFactory.destroy(svc);
    } catch {
      /* 정리 실패는 무시 */
    }
  }

  // ---------------------------------------------------------------- 녹화

  /** 지금 녹화가 트랙 나누기(고급 녹화)인지 */
  private recordingAdvanced = false;

  /** 녹화 폴더: 정한 폴더가 없으면 내 동영상\투네이션 스튜디오 */
  private recordDir(opts: RecordOptions) {
    const dir = opts.folder && path.isAbsolute(opts.folder) ? opts.folder : this.paths.videosDir;
    this.lastRecordFolder = dir;
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private encoderId(encoder: RecordOptions['encoder']) {
    return pickEncoder(encoder, this.status.state === 'ready' ? this.status.encoders : []);
  }

  /** 녹화 객체 만들기 (녹화·리플레이 버퍼가 같이 쓴다) */
  private makeRecording(opts: RecordOptions, tag: string): OsnOutput {
    const osn = this.osn;
    const rec: OsnOutput = osn.SimpleRecordingFactory.create();
    rec.path = this.recordDir(opts);
    rec.format = opts.format;
    rec.quality = RECORD_QUALITY[opts.quality] ?? 1;
    rec.video = this.video;
    rec.videoEncoder = osn.VideoEncoderFactory.create(this.encoderId(opts.encoder), `toona-${tag}-video`);
    rec.audioEncoder = osn.AudioEncoderFactory.create('ffmpeg_aac', `toona-${tag}-audio`);
    rec.lowCPU = false;
    rec.overwrite = false;
    rec.noSpace = false;
    return rec;
  }

  /** 트랙 나누기 녹화: 고급 녹화 객체로 여러 오디오 트랙을 한 파일에 담는다 */
  private makeTrackRecording(opts: RecordOptions): OsnOutput {
    const osn = this.osn;
    const mask = this.trackMask;
    // 오디오 트랙(1~6) 준비: 이미 있으면 그대로 쓴다 (새로 만들면 다른 출력이 쓰는 트랙이 바뀐다)
    for (let i = 1; i <= 6; i++) {
      if (!(mask & (1 << (i - 1)))) continue;
      let has = false;
      try {
        has = !!osn.AudioTrackFactory.getAtIndex(i);
      } catch {
        has = false;
      }
      if (!has) osn.AudioTrackFactory.setAtIndex(osn.AudioTrackFactory.create(160, `track${i}`), i);
    }
    const id = this.encoderId(opts.encoder);
    const rec: OsnOutput = osn.AdvancedRecordingFactory.create();
    rec.path = this.recordDir(opts);
    rec.format = opts.format;
    rec.video = this.video;
    rec.videoEncoder = osn.VideoEncoderFactory.create(id, 'toona-rec-video', recordEncoderSettings(id, opts.quality));
    rec.mixer = mask;
    rec.useStreamEncoders = false;
    rec.rescaling = false;
    rec.overwrite = false;
    rec.noSpace = false;
    // 고급 녹화는 송출 객체를 같이 받는다 (시작하지 않음)
    const str: OsnOutput = osn.AdvancedStreamingFactory.create();
    str.videoEncoder = osn.VideoEncoderFactory.create(id, 'toona-rec-str-video', { rate_control: 'CBR', bitrate: 6000, keyint_sec: 2 });
    str.audioTrack = 1;
    str.video = this.video;
    rec.streaming = str;
    return rec;
  }

  startRecording(opts: RecordOptions): { ok: true } | { ok: false; error: string } {
    if (!this.ready() || !this.video) return { ok: false, error: '방송 엔진이 준비되지 않았어요.' };
    if (this.recordingState !== 'off') return { ok: false, error: '이미 녹화 중이에요.' };
    try {
      this.applyVideoIfIdle();
      const tracks = opts.trackSplit && opts.format !== 'flv';
      const rec = tracks ? this.makeTrackRecording(opts) : this.makeRecording(opts, 'rec');
      this.recordingAdvanced = tracks;
      // 바로 붙잡아 둔다: 아래에서 실패해도 releaseRecording이 정리한다
      this.recording = rec;
      if (opts.splitMinutes > 0) {
        rec.enableFileSplit = true;
        rec.splitType = 0; // 시간마다
        rec.splitTime = opts.splitMinutes;
        rec.fileResetTimestamps = true;
      }
      rec.signalHandler = (s) => this.onRecordingSignal(s);
      this.setRecording('starting');
      rec.start();
      return { ok: true };
    } catch (e) {
      this.releaseRecording();
      this.setRecording('off', e instanceof Error ? e.message : String(e));
      this.applyVideoIfIdle();
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  stopRecording() {
    if (!this.recording || this.recordingState === 'off') return;
    this.setRecording('stopping');
    try {
      this.recording.stop();
    } catch {
      this.releaseRecording();
      this.setRecording('off');
    }
  }

  private onRecordingSignal(s: { type: string; signal: string; code: number; error: string }) {
    switch (s.signal) {
      case 'start':
        this.setRecording('live');
        break;
      case 'stop':
        // 정상 종료면 파일을 다 쓴 뒤('wrote') 끝낸다
        if (s.code) this.finishRecording(outputErrorText(s.code, s.error, 'record'));
        break;
      case 'wrote':
        this.finishRecording();
        break;
      case 'writing_error':
        this.finishRecording('녹화 파일을 쓰지 못했어요.');
        break;
    }
  }

  private finishRecording(error?: string) {
    let file: string | undefined;
    try {
      file = this.recording?.lastFile() || undefined;
    } catch {
      /* 파일 이름을 못 읽음 */
    }
    this.releaseRecording();
    this.setRecording('off', error, error ? undefined : file);
    this.applyVideoIfIdle();
  }

  private setRecording(state: OutputState, error?: string, file?: string) {
    this.recordingState = state;
    this.emit({ type: 'recording', state, error, file });
  }

  private releaseRecording() {
    const r = this.recording;
    this.recording = null;
    if (!r) return;
    try {
      const v = r.videoEncoder;
      const a = this.recordingAdvanced ? null : r.audioEncoder;
      const str = this.recordingAdvanced ? r.streaming : null;
      if (this.recordingAdvanced) this.osn.AdvancedRecordingFactory.destroy(r);
      else this.osn.SimpleRecordingFactory.destroy(r);
      v?.release?.();
      a?.release?.();
      if (str) {
        const sv = str.videoEncoder;
        this.osn.AdvancedStreamingFactory.destroy(str);
        sv?.release?.();
      }
    } catch {
      /* 정리 실패는 무시 */
    }
  }

  private applyVideoIfIdle() {
    // 가상 카메라도 화면 설정을 쓰므로 켜져 있으면 바꾸지 않는다 (끌 때 다시 맞춘다)
    if (this.streamState === 'off' && this.recordingState === 'off' && this.replayState === 'off' && this.vcamState === 'off' && !this.stream && !this.recording && !this.replay && !this.extra.size && !this.pending.size) this.applyVideo();
  }

  // ---------------------------------------------------------------- 리플레이 버퍼 (방금 장면 저장)

  startReplay(opts: RecordOptions): { ok: true } | { ok: false; error: string } {
    if (!this.ready() || !this.video) return { ok: false, error: '방송 엔진이 준비되지 않았어요.' };
    if (this.replayState !== 'off') return { ok: false, error: '리플레이 버퍼가 이미 켜져 있어요.' };
    const osn = this.osn;
    // 만든 것을 기억해 두고, 다 만들기 전에 실패하면 여기서 정리한다
    let rec: OsnOutput | null = null;
    let str: OsnOutput | null = null;
    try {
      this.applyVideoIfIdle();
      // 단순 리플레이 버퍼는 녹화 객체(화질·인코더)와 송출 객체를 같이 받는다. 둘 다 시작하지 않는다
      const recOut = this.makeRecording(opts, 'replay-rec');
      rec = recOut;
      const strOut: OsnOutput = osn.SimpleStreamingFactory.create();
      str = strOut;
      strOut.videoEncoder = osn.VideoEncoderFactory.create(this.encoderId(opts.encoder), 'toona-replay-str-video', { rate_control: 'CBR', bitrate: 6000, keyint_sec: 2 });
      strOut.audioEncoder = osn.AudioEncoderFactory.create('ffmpeg_aac', 'toona-replay-str-audio');
      strOut.video = this.video;
      const rb: OsnOutput = osn.SimpleReplayBufferFactory.create();
      rb.path = recOut.path;
      rb.format = opts.format;
      rb.fileFormat = '%CCYY-%MM-%DD %hh-%mm-%ss';
      rb.overwrite = false;
      rb.noSpace = false;
      rb.prefix = 'Replay';
      rb.suffix = '';
      rb.duration = opts.replaySeconds;
      rb.usesStream = false;
      rb.recording = recOut;
      rb.streaming = strOut;
      rb.video = this.video;
      rb.signalHandler = (s) => this.onReplaySignal(s);
      this.replay = { rb, rec: recOut, str: strOut };
      this.setReplay('starting');
      rb.start();
      return { ok: true };
    } catch (e) {
      if (!this.replay) {
        try {
          if (rec) this.osn.SimpleRecordingFactory.destroy(rec);
          if (str) this.osn.SimpleStreamingFactory.destroy(str);
        } catch {
          /* 정리 실패는 무시 */
        }
      }
      this.releaseReplay();
      this.setReplay('off', e instanceof Error ? e.message : String(e));
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  stopReplay() {
    if (!this.replay || this.replayState === 'off') return;
    this.setReplay('stopping');
    try {
      this.replay.rb.stop();
    } catch {
      this.releaseReplay();
      this.setReplay('off');
    }
  }

  /** 방금 장면(정한 길이만큼)을 파일로 저장 */
  saveReplay(): { ok: true } | { ok: false; error: string } {
    if (!this.replay || this.replayState !== 'live') return { ok: false, error: '리플레이 버퍼가 켜져 있지 않아요.' };
    try {
      this.replay.rb.save();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  private onReplaySignal(s: { type: string; signal: string; code: number; error: string }) {
    switch (s.signal) {
      case 'start':
        this.setReplay('live');
        break;
      case 'wrote': {
        let file: string | undefined;
        try {
          file = this.replay?.rb.lastFile() || undefined;
        } catch {
          /* 파일 이름을 못 읽음 */
        }
        this.emit({ type: 'replay', state: this.replayState, file });
        break;
      }
      case 'writing_error':
        this.emit({ type: 'replay', state: this.replayState, error: '리플레이 파일을 쓰지 못했어요.' });
        break;
      case 'stop':
        this.releaseReplay();
        this.setReplay('off', s.code ? outputErrorText(s.code, s.error, 'record') : undefined);
        this.applyVideoIfIdle();
        break;
    }
  }

  private setReplay(state: OutputState, error?: string) {
    this.replayState = state;
    this.emit({ type: 'replay', state, error });
  }

  private releaseReplay() {
    const r = this.replay;
    this.replay = null;
    if (!r) return;
    try {
      this.osn.SimpleReplayBufferFactory.destroy(r.rb);
      for (const o of [r.rec, r.str]) {
        const v = o.videoEncoder;
        const a = o.audioEncoder;
        if (o === r.rec) this.osn.SimpleRecordingFactory.destroy(o);
        else this.osn.SimpleStreamingFactory.destroy(o);
        v?.release?.();
        a?.release?.();
      }
    } catch {
      /* 정리 실패는 무시 */
    }
  }

  // ---------------------------------------------------------------- 가상 카메라

  /** 가상 카메라 켜기: 처음이면 윈도우에 가상 카메라 장치를 설치한다 (관리자 권한 확인 창이 뜬다) */
  startVirtualCam(): { ok: true } | { ok: false; error: string } {
    if (!this.ready()) return { ok: false, error: '방송 엔진이 준비되지 않았어요.' };
    if (this.vcamState === 'live') return { ok: true };
    const n = this.osn.NodeObs;
    try {
      // EVcamInstalledStatus: 0 설치 안 됨, 1 예전 버전, 2 설치됨
      if (n.OBS_service_isVirtualCamPluginInstalled() !== 2) {
        n.OBS_service_installVirtualCamPlugin();
        if (n.OBS_service_isVirtualCamPluginInstalled() !== 2) return { ok: false, error: '가상 카메라 장치를 설치하지 못했어요. 관리자 권한 확인 창에서 [예]를 눌러 주세요.' };
      }
      n.OBS_service_startVirtualCam();
      this.vcamState = 'live';
      this.emit({ type: 'vcam', state: 'live' });
      return { ok: true };
    } catch (e) {
      this.vcamState = 'off';
      this.emit({ type: 'vcam', state: 'off', error: e instanceof Error ? e.message : String(e) });
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  stopVirtualCam() {
    if (this.vcamState === 'off') return;
    try {
      this.osn.NodeObs.OBS_service_stopVirtualCam();
    } catch {
      /* 무시 */
    }
    this.vcamState = 'off';
    this.emit({ type: 'vcam', state: 'off' });
    this.applyVideoIfIdle();
  }

  // ---------------------------------------------------------------- 성능 수치

  /** 녹화 폴더 디스크 남은 공간(MB): 직접 재고, 안 되면 엔진 값("77.4 GB" 같은 글자)을 읽는다 */
  private diskMb(engineValue: unknown): number {
    try {
      const dir = this.lastRecordFolder || this.paths.videosDir;
      if (dir && fs.existsSync(dir)) {
        const st = fs.statfsSync(dir);
        return (st.bavail * st.bsize) / 1024 / 1024;
      }
    } catch {
      /* 못 잼 → 엔진 값 */
    }
    const m = /([\d.]+)\s*(TB|GB|MB|KB)?/i.exec(String(engineValue ?? ''));
    if (!m) return 0;
    const unit = { TB: 1024 * 1024, GB: 1024, MB: 1, KB: 1 / 1024 }[(m[2] ?? 'MB').toUpperCase() as 'TB' | 'GB' | 'MB' | 'KB'];
    return Number(m[1]) * unit;
  }

  private sendStats() {
    if (!this.ready()) return;
    try {
      const g = this.osn.Global;
      const s = this.stream;
      const num = (v: unknown) => Number(v) || 0;
      const out = (id: string, o: OsnOutput | null) => {
        if (!o) return null;
        try {
          return { id, kbps: Math.round(num(o.kbitsPerSec)), dropped: num(o.droppedFrames), total: num(o.totalFrames) };
        } catch {
          return null;
        }
      };
      const outputs = [out('main', s), ...[...this.extra].map(([id, x]) => out(id, x.out))].filter((x): x is NonNullable<typeof x> => !!x);
      const disk = this.diskMb(g.diskSpaceAvailable);
      this.emit({
        type: 'stats',
        stats: {
          cpu: Math.round(num(g.cpuPercentage)),
          fps: Math.round(num(g.currentFrameRate)),
          kbps: s ? Math.round(num(s.kbitsPerSec)) : 0,
          dropped: s ? num(s.droppedFrames) : 0,
          total: s ? num(s.totalFrames) : 0,
          renderLagged: num(g.laggedFrames),
          renderTotal: num(g.totalFrames),
          renderMs: Math.round(num(g.averageFrameRenderTime) * 10) / 10,
          encodeSkipped: num((this.video as any)?.skippedFrames),
          encodeTotal: num((this.video as any)?.encodedFrames),
          memoryMb: Math.round(num(g.memoryUsage)),
          diskMb: Math.round(disk),
          outputs,
        },
      });
    } catch {
      /* 수치를 못 읽으면 다음에 다시 */
    }
  }

  // ---------------------------------------------------------------- 자동 최적화

  private optimizing = false;

  /** 이 PC에서 인코더 성능을 재 보고 해상도·FPS·비트레이트·인코더를 추천한다 (방송·녹화 중에는 안 함) */
  async optimize(req: OptimizeRequest): Promise<OptimizeResult> {
    if (!this.ready()) return { ok: false, error: '방송 엔진이 준비되지 않았어요.' };
    if (this.isBusy()) return { ok: false, error: '방송·녹화 중에는 자동 최적화를 할 수 없어요. 끝난 뒤에 해 주세요.' };
    if (this.optimizing) return { ok: false, error: '이미 자동 최적화 중이에요.' };
    const encoders = this.status.state === 'ready' ? this.status.encoders : [];
    const estimate = (why: string): OptimizeResult => {
      const e = estimateSettings(encoders, os.cpus().length, req.targets);
      return { ok: true, source: 'estimate', ...e, warnings: [why, ...e.warnings] };
    };
    const ao = this.osn.NodeObs?.AutoOptimizer;
    if (!ao?.run) return estimate('방송 엔진의 측정 기능을 쓸 수 없어 인코더 종류로 추정했어요.');
    this.optimizing = true;
    try {
      const c = req.current;
      const current = { width: c.width, height: c.height, fpsNum: c.fps, fpsDen: 1, bitrateKbps: c.bitrate, encoderId: pickEncoder(c.encoder, encoders), canvasId: (this.video as any)?.canvasId };
      const request = {
        streamSetup: req.vertical ? 'dual-output' : req.targets > 0 ? 'mixed' : 'custom-rtmp',
        outputs: [
          {
            outputId: 'main',
            display: req.vertical ? 'both' : 'horizontal',
            outputKind: 'standard',
            destinations: ['custom'],
            current,
            estimateReason: req.vertical ? 'dual_output' : 'custom_rtmp',
            ...(req.vertical && this.vvideo ? { additionalVideo: { display: 'vertical', current: { ...current, width: req.vertical.width, height: req.vertical.height, canvasId: (this.vvideo as any)?.canvasId } } } : {}),
          },
        ],
      };
      const run = ao.run(request, (ev: { type: string; phase: string; progress: number }) => {
        if (ev?.phase) this.emit({ type: 'optimize', phase: ev.phase as any, progress: Math.max(0, Math.min(1, Number(ev.progress) || 0)) });
      });
      const timeout = new Promise<null>((r) => setTimeout(() => r(null), 90_000));
      const result: any = await Promise.race([run.result, timeout]);
      if (!result) {
        void run.cancel?.().catch(() => undefined);
        return estimate('측정이 너무 오래 걸려 멈추고 인코더 종류로 추정했어요.');
      }
      const o = result.outputs?.find((x: any) => x.outputId === 'main') ?? result.outputs?.[0];
      const v = o?.videos?.find((x: any) => x.display === 'horizontal') ?? o?.videos?.[0];
      if (!o || !v || !o.encoding || result.status === 'failed' || result.status === 'cancelled') {
        return estimate(`방송 엔진이 측정을 끝내지 못했어요${result.error?.code ? ` (${result.error.code})` : ''}. 인코더 종류로 추정했어요.`);
      }
      const warnings: string[] = [];
      if (o.measurement?.mode !== 'active') warnings.push('인터넷 속도는 직접 재지 않고 추정했어요. 방송 중 끊긴 프레임이 늘면 비트레이트를 낮춰 주세요.');
      if (req.targets > 0) warnings.push(`함께 송출 ${req.targets}곳이 있어 업로드가 ${req.targets + 1}배로 늘어요.`);
      return {
        ok: true,
        source: 'engine',
        width: Number(v.width) || c.width,
        height: Number(v.height) || c.height,
        fps: Math.round((Number(v.fpsNum) || c.fps) / (Number(v.fpsDen) || 1)),
        bitrate: Number(o.encoding.bitrateKbps) || c.bitrate,
        encoderId: String(o.encoding.encoderId || current.encoderId),
        confidence: o.measurement?.confidence ?? 'low',
        warnings,
      };
    } catch (e) {
      console.warn('[engine] 자동 최적화 실패', e);
      return estimate('방송 엔진 측정 중 오류가 나 인코더 종류로 추정했어요.');
    } finally {
      this.optimizing = false;
    }
  }

  // ---------------------------------------------------------------- 미리보기 (OBS 화면을 창 위에 겹친다)

  /**
   * 엔진이 미리보기에 그리는 선택 표시는 끈다. 화면 위 투명한 창(selectionOverlay.ts)이 빨간 테두리·손잡이·거리 선을 그린다.
   * 설치 파일 분석(docs/studio/설치파일-분석.md): 엔진도 선택 테두리를 그릴 수 있지만(항목이 같은 캔버스에 붙어 있을 때),
   * OSN 0.27.41 클라이언트는 테두리 색 함수(setOutlineColor)를 열어 두지 않아 OBS 기본 초록으로만 그려진다 → 빨강을 쓰려고 끈다.
   */
  private setDisplayUI(name: string) {
    this.osn.NodeObs.OBS_content_setShouldDrawUI(name, false);
  }

  /**
   * name: 'main'(방송 화면) | 'edit'(스튜디오 모드의 편집 장면) | 'vertical'(세로 화면) | 'proj-N'(프로젝터 창: scene이 있으면 그 장면, 없으면 방송 화면)
   */
  showDisplay(handle: Buffer, name: string, rect: DisplayRect, dark: boolean, scene?: string) {
    if (!this.ready()) return;
    const n = this.osn.NodeObs;
    const projector = name.startsWith('proj-');
    try {
      if (!this.displays.has(name) && name === 'vertical') {
        // 가로/세로 모드의 세로 화면
        if (!this.vvideo) {
          this.pendingVertical = { handle, rect, dark };
          return;
        }
        this.pendingVertical = null;
        n.OBS_content_createDisplay(handle, name, 0, false, this.vvideo);
        this.displays.set(name, { handle, rect, dark });
        this.setDisplayUI(name);
        n.OBS_content_setPaddingSize(name, 0);
      } else if (!this.displays.has(name)) {
        const sceneId = name === 'edit' ? this.lastSnapshot?.editSceneId : projector ? scene : undefined;
        if (sceneId && this.scenes.has(sceneId)) {
          n.OBS_content_createSourcePreviewDisplay(handle, obsSceneName(sceneId), name, false, this.video);
          this.displays.set(name, { scene: sceneId, handle, rect, dark });
        } else {
          n.OBS_content_createDisplay(handle, name, 0, false, this.video);
          this.displays.set(name, { handle, rect, dark });
        }
        this.setDisplayUI(name);
        n.OBS_content_setPaddingSize(name, 0);
      }
      const d = this.displays.get(name);
      if (d) Object.assign(d, { rect, dark });
      if (projector) n.OBS_content_setPaddingColor(name, 0, 0, 0);
      else n.OBS_content_setPaddingColor(name, dark ? 14 : 241, dark ? 15 : 243, dark ? 18 : 246);
      n.OBS_content_setDayTheme?.(!dark);
      n.OBS_content_resizeDisplay(name, Math.max(1, Math.round(rect.width)), Math.max(1, Math.round(rect.height)));
      n.OBS_content_moveDisplay(name, Math.max(0, Math.round(rect.x)), Math.max(0, Math.round(rect.y)));
    } catch (e) {
      console.warn('[engine] 미리보기 실패', e);
    }
  }

  hideDisplay(name: string) {
    if (name === 'vertical') this.pendingVertical = null;
    if (!this.displays.has(name)) return;
    this.displays.delete(name);
    try {
      this.osn.NodeObs.OBS_content_destroyDisplay(name);
    } catch {
      /* 이미 없음 */
    }
  }

  /** 편집 장면이 바뀌면 스튜디오 모드 왼쪽 미리보기를 같은 자리에 다시 연다 */
  private reopenEditDisplay() {
    const d = this.displays.get('edit');
    if (!d) return;
    this.hideDisplay('edit');
    this.showDisplay(d.handle, 'edit', d.rect, d.dark);
  }

  /** 시험용: OBS에 실제로 걸린 필터 (소스·소리 입력별 [이름, 켜짐]) */
  filterReport(): Record<string, [string, boolean][]> {
    const out: Record<string, [string, boolean][]> = {};
    const read = (key: string, input: OsnInput) => {
      try {
        const list = ((input as any).filters ?? []) as any[];
        if (list.length) out[key] = list.map((f) => [String(f.name), !!f.enabled]);
      } catch (e) {
        out[key] = [[`오류: ${String(e)}`, false]];
      }
    };
    for (const [sceneId, entry] of this.scenes) for (const [id, t] of entry.items) read(`${sceneId}/${id}`, t.input);
    for (const [id, a] of this.audio) read(`audio/${id}`, a.input);
    return out;
  }

  /** 시험용: OBS 장면 항목의 실제 위치·회전·배율·자르기 */
  itemReport(sceneId: string, sourceId: string) {
    const t = this.scenes.get(sceneId)?.items.get(sourceId);
    if (!t) return null;
    const it = t.item;
    const v = t.vitem;
    return {
      type: t.type,
      position: it.position,
      rotation: it.rotation,
      scale: it.scale,
      crop: it.crop,
      alignment: it.alignment,
      size: { w: t.input.width, h: t.input.height },
      volume: t.fader ? Number(t.fader.mul) : 1,
      visible: it.visible,
      vertical: v ? { position: v.position, bounds: v.bounds, visible: v.visible } : null,
    };
  }

  /** 시험용: 지금 전환 효과 (OBS 종류 id·설정·시간) */
  transitionReport() {
    const k = JSON.parse(this.transitionKey || '{}') as { obsId?: string; settings?: Record<string, unknown> };
    return { obsId: k.obsId ?? '', settings: k.settings ?? {}, ms: this.transitionMs, live: (this.transition as any)?.name ?? '' };
  }

  /** 시험용: 스튜디오 모드 (방송 장면 id · 방송 화면에 들어 있는 OBS 장면 이름 · T바 · 지우기를 기다리는 복사본 수) */
  studioReport() {
    let live = '';
    try {
      live = String((this.transition as any)?.getActiveSource()?.name ?? '');
    } catch (e) {
      live = `오류: ${String(e)}`;
    }
    return { program: this.programSceneId, live, tbar: this.tbar ? this.tbar.t : null, retired: this.retired.size };
  }

  /** 시험용: 오디오 채널 (OBS 출력 칸·입력 종류·장치·볼륨 조절기) */
  audioReport() {
    return Object.fromEntries([...this.audio].map(([id, a]) => [id, { channel: a.channel, type: a.type, deviceId: a.deviceId, deflection: Math.round(a.fader.deflection * 100) / 100, muted: a.input.muted, monitoring: a.input.monitoringType, sync: a.input.syncOffset, mixers: a.input.audioMixers }]));
  }

  /** 방송 화면 캡처 파일 (자동 시험·진단용). 만든 파일 경로 */
  async screenshot(dir: string, vertical = false): Promise<string | null> {
    const video = vertical ? this.vvideo : this.video;
    if (!this.ready() || !video) return null;
    try {
      const r = await this.osn.NodeObs.OBS_content_takeScreenshot(video, dir, 'toona-%CCYY%MM%DD-%hh%mm%ss');
      return r?.path ?? null;
    } catch (e) {
      console.warn('[engine] 화면 캡처 실패', e);
      return null;
    }
  }

  // ---------------------------------------------------------------- 끄기

  isBusy() {
    return this.streamState !== 'off' || this.recordingState !== 'off' || this.replayState !== 'off' || this.vcamState !== 'off' || this.extra.size > 0 || this.pending.size > 0;
  }

  /**
   * 엔진 정리. disconnect=false면 엔진 서버와의 연결은 끊지 않는다
   * (윈도우: 메인이 엔진 프로세스를 OBS 엔진 서버까지 한꺼번에 끝낸다 → engineClient.shutdown).
   * 돌려주는 값: 녹화·리플레이 버퍼가 돌고 있었는지 (녹화 파일 마무리를 기다려야 하는지)
   */
  shutdown(disconnect = true): { busy: boolean } {
    clearInterval(this.statsTimer);
    clearInterval(this.levelsTimer);
    this.closing = true;
    if (!this.osn) return { busy: false };
    const busy = this.recordingState !== 'off' || this.replayState !== 'off';
    // 단계마다 기록을 남겨 어디서 멈추는지 알 수 있게 한다 (OSN 호출은 동기라 멈추면 앱도 멈춘다)
    const step = (name: string, fn: () => void) => {
      console.info(`[engine] 끄기: ${name}`);
      try {
        fn();
      } catch (e) {
        console.warn(`[engine] 끄기 실패 (${name})`, e);
      }
    };
    // 참고: 스트림랩스는 먼저 InitShutdownSequence를 부르지만, 우리 순서에선 그 뒤 정리가 4초 넘게 멈춰서 부르지 않는다 (엔진 시험)
    if (this.mainState !== 'off') step('송출 멈추기', () => this.stream?.stop(true));
    if (this.extra.size) step('함께 송출 멈추기', () => this.extra.forEach((x) => x.out.stop(true)));
    if (this.recordingState !== 'off') step('녹화 멈추기', () => this.recording?.stop(true));
    if (this.replayState !== 'off') step('리플레이 버퍼 멈추기', () => this.replay?.rb.stop(true));
    if (this.vcamState !== 'off') step('가상 카메라 끄기', () => this.osn.NodeObs.OBS_service_stopVirtualCam());
    step('출력 정리', () => {
      this.releaseStream();
      this.extra.forEach((x) => this.releaseOutput(x.out));
      this.extra.clear();
      this.pending.clear();
      this.releaseRecording();
      this.releaseReplay();
    });
    step('미리보기 닫기', () => {
      for (const name of [...this.displays.keys()]) this.hideDisplay(name);
    });
    step('소리 정리', () => {
      for (const id of [...this.audio.keys()]) this.releaseAudio(id);
    });
    // 전환 효과가 방송 장면을 붙잡고 있으면 장면 항목이 안 지워져 화면 정리가 실패한다 (스트림랩스도 전환을 먼저 정리)
    step('전환 정리', () => {
      this.osn.Global.setOutputSource(0, null);
      this.transition?.release();
      this.transition = null;
    });
    step('장면 정리', () => {
      this.dropTbar();
      for (const r of this.retired) {
        clearTimeout(r.timer);
        this.dropScene(r.entry);
      }
      this.retired.clear();
      for (const entry of this.scenes.values()) {
        for (const t of entry.items.values()) this.dropItem(t);
        entry.scene.release();
      }
      this.scenes.clear();
    });
    step('화면 정리', () => {
      this.vvideo?.destroy();
      this.video?.destroy();
    });
    step('알림 끊기', () => this.osn.NodeObs.OBS_service_removeCallback?.());
    if (disconnect) step('엔진 연결 끊기', () => this.safeDisconnect());
    console.info('[engine] 끄기: 끝');
    return { busy };
  }

  private safeDisconnect() {
    try {
      this.osn?.NodeObs?.IPC?.disconnect();
    } catch {
      /* 무시 */
    }
    this.osn = null;
  }
}
