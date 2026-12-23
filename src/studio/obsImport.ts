// OBS 장면 컬렉션(JSON) → 투네이션 스튜디오 장면·소스·필터·다듬기·오디오·전환 효과.
// OBS 파일 위치: %APPDATA%\obs-studio\basic\scenes\<컬렉션 이름>.json
// 화면에 의존하지 않는 순수 모듈 (테스트: obsImport.test.ts).
import { filterTypeFromObs, obsColorToHex, type SourceFilter } from './filters';
import { cleanTransform, normRotation } from './transform';
import { normalizeTransition, type Direction, type TransitionSettings } from './transitions';
import { clampSync } from './engineSpec';
import { KIND_META, sid, type AudioChannel, type ExtraChannelKind, type MediaKind, type Scene, type SourceKind, type StudioSource, type WidgetKind } from './store';

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);

export interface ObsCanvas {
  width: number;
  height: number;
}

export interface ObsImportResult {
  /** OBS 컬렉션 이름 */
  name: string;
  scenes: Scene[];
  activeSceneId: string;
  /** 오디오: 기본 데스크톱 소리·마이크에 덮어쓸 값 + 추가 채널 */
  audio: { desktop?: Partial<AudioChannel>; mic?: Partial<AudioChannel>; extra: AudioChannel[] };
  transition?: TransitionSettings;
  /** 못 옮긴 것·확인이 필요한 것 (사용자에게 보여 줄 문장) */
  warnings: string[];
  stats: { scenes: number; sources: number; filters: number; skipped: number };
}

/** OBS 장면 컬렉션 파일인지 대강 확인 */
/** OBS 오디오 고급 값 → 채널: monitoring_type(0·1·2) · sync(나노초) · mixers(트랙 비트, 기본 63 = 모든 트랙이면 옮기지 않음) */
export function audioAdv(src: Json): Pick<AudioChannel, 'monitor' | 'syncMs' | 'tracks'> {
  const out: Pick<AudioChannel, 'monitor' | 'syncMs' | 'tracks'> = {};
  const mon = num(src.monitoring_type, 0);
  if (mon === 1) out.monitor = 'monitor';
  else if (mon === 2) out.monitor = 'both';
  const ms = clampSync(num(src.sync, 0) / 1_000_000);
  if (ms) out.syncMs = ms;
  const mixers = num(src.mixers, 63);
  if ((mixers & 63) !== 63) {
    const tracks = [2, 3, 4, 5, 6].filter((t) => mixers & (1 << (t - 1)));
    if (tracks.length) out.tracks = tracks;
  }
  return out;
}

export function isObsCollection(v: unknown): boolean {
  const o = obj(v);
  return Array.isArray(o.sources) && (Array.isArray(o.scene_order) || arr(o.sources).some((s) => obj(s).id === 'scene'));
}

/** OBS 소리 배율(mul) → 믹서 볼륨 0~100 (엔진의 IEC 페이더 위치와 같은 눈금) */
export function mulToVolume(mul: number): number {
  if (!(mul > 0)) return 0;
  const db = 20 * Math.log10(mul);
  let def: number;
  if (db >= 0) def = 1;
  else if (db >= -9) def = ((db + 9) / 9) * 0.25 + 0.75;
  else if (db >= -20) def = ((db + 20) / 11) * 0.25 + 0.5;
  else if (db >= -30) def = ((db + 30) / 10) * 0.2 + 0.3;
  else if (db >= -40) def = ((db + 40) / 10) * 0.15 + 0.15;
  else if (db >= -50) def = ((db + 50) / 10) * 0.075 + 0.075;
  else if (db >= -60) def = ((db + 60) / 10) * 0.05 + 0.025;
  else if (db >= -114) def = ((db + 150) / 90) * 0.025;
  else def = 0;
  return Math.round(def * 100);
}

/** 투네이션·치어 위젯 주소 → 위젯 종류 (알림창 주소의 비밀 값은 옮기지 않고 계정 위젯으로 자동 연결) */
export function widgetFromUrl(url: string): WidgetKind | null {
  if (/^https?:\/\/([a-z0-9-]+\.)*chear\.live\//i.test(url)) return /\/embed\/[^/]+\/overlay/i.test(url) ? 'chearChat' : /\.live\/alert\//i.test(url) ? 'chearAlert' : null;
  if (!/(^|\/\/|\.)toon\.at\//i.test(url) && !/toonation/i.test(url)) return null;
  const u = url.toLowerCase();
  const rules: [RegExp, WidgetKind][] = [
    // 순서가 중요하다: 더 구체적인 이름을 먼저 본다 (roulette_v2 → 뽑기, 그냥 roulette·video → 통합 알림창)
    [/roulette_?v2|gacha|draw_?board/, 'toonGacha'],
    [/alert|roulette|video|media/, 'toonAlert'],
    [/chat/, 'toonChat'],
    [/qr/, 'toonQr'],
    [/goal/, 'toonGoal'],
    [/accum|total|sum/, 'toonTotal'],
    [/recent|ticker|subtitle|marquee/, 'toonRecent'],
    [/event/, 'toonEvent'],
    [/mini/, 'toonMini'],
    [/rank/, 'toonRank'],
    [/wish/, 'toonWishlist'],
    [/vote|poll/, 'toonVote'],
    [/quest|mission/, 'toonQuest'],
    [/drawing|paint/, 'toonDrawing'],
    [/lucky/, 'toonLuckybox'],
    [/play|quiz/, 'toonPlay'],
    [/wallpaper/, 'toonWallpaper'],
    [/crew/, 'toonCrew'],
  ];
  return rules.find(([re]) => re.test(u))?.[1] ?? null;
}

/** OBS 소스 종류 → 우리 소스 종류 (소리만 있는 소스는 'audio') */
function kindOf(id: string): MediaKind | 'audio' | 'scene' | 'group' | null {
  const base = id.replace(/_v\d+$/, '');
  if (/^(monitor_capture|screen_capture|xshm_input|pipewire-desktop-capture-source|display_capture)$/.test(base)) return 'display';
  if (base === 'game_capture') return 'game';
  if (/^(window_capture|xcomposite_input|pipewire-window-capture-source)$/.test(base)) return 'window';
  if (/^(dshow_input|av_capture_input|v4l2_input|macos-avcapture)/.test(base)) return 'webcam';
  if (base === 'image_source' || base === 'slideshow') return 'image';
  if (base === 'ffmpeg_source' || base === 'vlc_source') return 'media';
  if (base === 'color_source') return 'color';
  if (/^text_(gdiplus|ft2_source)/.test(base)) return 'text';
  if (base === 'browser_source') return 'browser';
  if (/^(wasapi_|coreaudio_|pulse_|alsa_|jack_)/.test(base)) return 'audio';
  if (base === 'scene') return 'scene';
  if (base === 'group') return 'group';
  return null;
}

/** OBS 창 값 "제목:클래스:실행파일" → 보기 좋은 이름 */
const windowLabel = (w: string) => w.split(':')[0]?.replace(/#3A/g, ':') || w;

/** OBS 필터 목록 → 우리 필터 (모르는 필터는 이름을 경고로) */
function convertFilters(list: unknown, owner: string, warn: (m: string) => void): SourceFilter[] {
  const out: SourceFilter[] = [];
  for (const f of arr(list)) {
    const o = obj(f);
    const type = filterTypeFromObs(str(o.id) || str(o.versioned_id));
    if (!type) {
      warn(`'${owner}'의 필터 '${str(o.name, str(o.id))}'는 아직 지원하지 않아 빼고 가져왔어요.`);
      continue;
    }
    const settings: SourceFilter['settings'] = {};
    for (const [k, v] of Object.entries(obj(o.settings))) if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') settings[k] = v;
    out.push({ id: sid('f'), type, name: str(o.name) || undefined, enabled: o.enabled !== false, settings });
  }
  return out;
}

/** 원래 크기를 설정에서 알 수 있으면 (모르면 null) */
function nativeSize(kind: MediaKind, s: Json, canvas: ObsCanvas): { w: number; h: number; known: boolean } {
  switch (kind) {
    case 'browser':
      return { w: num(s.width, 800), h: num(s.height, 600), known: true };
    case 'color':
      return { w: num(s.width, canvas.width), h: num(s.height, canvas.height), known: true };
    case 'display':
    case 'game':
    case 'window':
    case 'media':
      return { w: canvas.width, h: canvas.height, known: true };
    case 'webcam': {
      const m = /^(\d+)x(\d+)$/.exec(str(s.resolution));
      return m ? { w: Number(m[1]), h: Number(m[2]), known: true } : { w: 1280, h: 720, known: true };
    }
    case 'text':
      if (s.extents) return { w: num(s.extents_cx, 400), h: num(s.extents_cy, 100), known: true };
      return { w: canvas.width * 0.3, h: canvas.height * 0.08, known: false };
    default:
      return { w: canvas.width * 0.3, h: canvas.height * 0.3, known: false };
  }
}

/** 소스 설정 → 우리 옵션 */
function convertOptions(kind: MediaKind, s: Json): Record<string, string | number | boolean> | undefined {
  switch (kind) {
    case 'display': {
      const id = str(s.monitor_id);
      return id ? { device: id } : undefined;
    }
    case 'window': {
      const w = str(s.window);
      return w ? { device: w, target: windowLabel(w) } : undefined;
    }
    case 'game': {
      const w = str(s.window);
      return s.capture_mode === 'window' && w ? { device: w, target: windowLabel(w) } : undefined;
    }
    case 'webcam': {
      const d = str(s.video_device_id);
      return d ? { device: d, target: windowLabel(d) } : undefined;
    }
    case 'image': {
      const f = str(s.file) || str(arr(s.files).map(obj)[0]?.value);
      return f ? { file: f, target: f.split(/[\\/]/).pop() ?? f } : undefined;
    }
    case 'media': {
      const f = str(s.local_file);
      return { loop: !!s.looping, restart: s.restart_on_activate !== false, ...(f ? { file: f, target: f.split(/[\\/]/).pop() ?? f } : {}) };
    }
    case 'color':
      return { color: obsColorToHex(num(s.color, 0xff1f2937 >>> 0), '#1f2937') };
    case 'text': {
      const font = obj(s.font);
      const color = s.color ?? s.color1;
      return { text: str(s.text), fontSize: Math.max(8, Math.round(num(font.size, 44))), color: typeof color === 'number' ? obsColorToHex(color, '#ffffff') : '#ffffff' };
    }
    case 'browser':
      return { url: str(s.url, 'about:blank'), width: num(s.width, 800), height: num(s.height, 600) };
    default:
      return undefined;
  }
}

/** OBS 정렬 비트(왼1·오2·위4·아래8) → 기준점이 상자 안 어디인지 (0, 0.5, 1) */
function alignFrac(align: number): { fx: number; fy: number } {
  return { fx: align & 1 ? 0 : align & 2 ? 1 : 0.5, fy: align & 4 ? 0 : align & 8 ? 1 : 0.5 };
}

/**
 * OBS 장면 항목 위치 → 우리 상자 (화면 비율 0~1, 회전 전 상자 + 가운데 기준 회전).
 * OBS는 기준점(pos)을 중심으로 회전하므로, 상자 가운데가 회전 뒤 어디에 놓이는지 계산한다.
 */
export function itemBox(item: Json, native: { w: number; h: number }, canvas: ObsCanvas) {
  const pos = obj(item.pos);
  const scale = obj(item.scale);
  const bounds = obj(item.bounds);
  const sx = num(scale.x, 1);
  const sy = num(scale.y, 1);
  const rot = num(item.rot);
  const { fx, fy } = alignFrac(num(item.align, 5));
  const cropW = Math.max(1, native.w - num(item.crop_left) - num(item.crop_right));
  const cropH = Math.max(1, native.h - num(item.crop_top) - num(item.crop_bottom));
  let bw: number, bh: number, lx: number, ly: number;
  if (num(item.bounds_type) !== 0 && num(bounds.x) > 0 && num(bounds.y) > 0) {
    // 칸 크기 고정: 상자 = bounds, 뒤집기는 칸 안에서만
    bw = num(bounds.x);
    bh = num(bounds.y);
    lx = (0.5 - fx) * bw;
    ly = (0.5 - fy) * bh;
  } else {
    bw = Math.abs(sx) * cropW;
    bh = Math.abs(sy) * cropH;
    // 배율이 음수면 상자가 기준점 반대쪽으로 펼쳐진다
    lx = (0.5 - fx) * cropW * sx;
    ly = (0.5 - fy) * cropH * sy;
  }
  const r = (rot * Math.PI) / 180;
  const cx = num(pos.x) + lx * Math.cos(r) - ly * Math.sin(r);
  const cy = num(pos.y) + lx * Math.sin(r) + ly * Math.cos(r);
  return {
    x: (cx - bw / 2) / canvas.width,
    y: (cy - bh / 2) / canvas.height,
    w: Math.max(1, bw) / canvas.width,
    h: Math.max(1, bh) / canvas.height,
    rotation: normRotation(rot),
    flipH: sx < 0,
    flipV: sy < 0,
  };
}

const AUDIO_KIND: Record<string, ExtraChannelKind> = { wasapi_input_capture: 'input', wasapi_output_capture: 'output', wasapi_process_output_capture: 'app', coreaudio_input_capture: 'input', coreaudio_output_capture: 'output', pulse_input_capture: 'input', pulse_output_capture: 'output' };

/** OBS 전환 효과 → 우리 전환 효과 */
function convertTransition(root: Json, warn: (m: string) => void): TransitionSettings | undefined {
  const name = str(root.current_transition);
  const duration = num(root.transition_duration, 300);
  if (!name) return undefined;
  const t = arr(root.transitions).map(obj).find((x) => x.name === name);
  const id = t ? str(t.id) : /cut|컷/i.test(name) ? 'cut_transition' : 'fade_transition';
  const s = obj(t?.settings);
  const dir = (['left', 'right', 'up', 'down'].includes(str(s.direction)) ? str(s.direction) : 'left') as Direction;
  switch (id) {
    case 'cut_transition':
      return normalizeTransition({ type: 'cut', duration });
    case 'fade_transition':
      return normalizeTransition({ type: 'fade', duration });
    case 'fade_to_color_transition':
      return normalizeTransition({ type: 'fadeColor', duration, color: obsColorToHex(num(s.color, 0xff000000), '#000000') });
    case 'swipe_transition':
      return normalizeTransition({ type: 'swipe', duration, direction: dir });
    case 'slide_transition':
      return normalizeTransition({ type: 'slide', duration, direction: dir });
    case 'obs_stinger_transition':
      return normalizeTransition({ type: 'stinger', duration, stingerFile: str(s.path), stingerPoint: num(s.transition_point, 500) });
    default:
      warn(`전환 효과 '${name}'는 아직 지원하지 않아 페이드로 가져왔어요.`);
      return normalizeTransition({ type: 'fade', duration });
  }
}

/**
 * OBS 장면 컬렉션 JSON → 가져오기 결과.
 * canvas: OBS 설정 › 비디오의 기본(캔버스) 해상도 (파일에 없어서 사용자가 고른다).
 */
export function importObsCollection(json: unknown, canvas: ObsCanvas = { width: 1920, height: 1080 }): ObsImportResult {
  const root = obj(json);
  const warnings: string[] = [];
  const warn = (m: string) => {
    if (!warnings.includes(m)) warnings.push(m);
  };
  const stats = { scenes: 0, sources: 0, filters: 0, skipped: 0 };
  const sources = arr(root.sources).map(obj);
  const byName = new Map(sources.map((s) => [str(s.name), s]));
  const byUuid = new Map(sources.filter((s) => s.uuid).map((s) => [str(s.uuid), s]));

  // 장면 순서: scene_order → 없으면 sources 안의 장면 순서
  const sceneSources = sources.filter((s) => s.id === 'scene');
  const order = arr(root.scene_order)
    .map((x) => byName.get(str(obj(x).name)))
    .filter((s): s is Json => !!s && s.id === 'scene');
  const sceneList = order.length ? order : sceneSources;

  const audio: ObsImportResult['audio'] = { extra: [] };
  const audioSeen = new Set<string>();
  const addAudio = (src: Json, fallbackKind?: ExtraChannelKind) => {
    const name = str(src.name);
    if (audioSeen.has(name)) return;
    audioSeen.add(name);
    const kind = AUDIO_KIND[str(src.id).replace(/_v\d+$/, '')] ?? fallbackKind;
    if (!kind) return;
    const s = obj(src.settings);
    const deviceId = kind === 'app' ? str(s.window) : str(s.device_id);
    const filters = convertFilters(src.filters, name, warn);
    stats.filters += filters.length;
    audio.extra.push({
      id: sid('ch'),
      name,
      kind,
      device: deviceId && deviceId !== 'default' ? (kind === 'app' ? windowLabel(deviceId) : name) : '기본 장치',
      ...(deviceId && deviceId !== 'default' ? { deviceId } : {}),
      volume: mulToVolume(num(src.volume, 1)),
      muted: !!src.muted,
      ...(filters.length ? { filters } : {}),
      ...audioAdv(src),
    });
  };

  const scenes: Scene[] = [];
  let activeSceneId = '';
  for (const sc of sceneList) {
    const scene: Scene = { id: sid('scene'), name: str(sc.name, `장면 ${scenes.length + 1}`), sources: [] };
    const items = arr(obj(sc.settings).items).map(obj);
    // OBS 목록은 아래 레이어부터, 우리는 0번이 맨 위
    for (const item of [...items].reverse()) {
      const src: Json | undefined = (item.source_uuid ? byUuid.get(str(item.source_uuid)) : undefined) ?? byName.get(str(item.name));
      const itemName = str(item.name, '소스');
      if (!src) {
        warn(`'${scene.name}'의 '${itemName}'을(를) 파일에서 찾지 못해 뺐어요.`);
        stats.skipped++;
        continue;
      }
      const k = kindOf(str(src.versioned_id) || str(src.id)) ?? kindOf(str(src.id));
      if (k === 'audio') {
        addAudio(src);
        continue;
      }
      if (!k || k === 'scene' || k === 'group') {
        warn(k === 'scene' ? `장면 안 장면('${itemName}')은 아직 지원하지 않아 뺐어요.` : k === 'group' ? `그룹('${itemName}')은 아직 지원하지 않아 뺐어요.` : `'${itemName}' (${str(src.id)}) 소스는 아직 지원하지 않아 뺐어요.`);
        stats.skipped++;
        continue;
      }
      const settings = obj(src.settings);
      // 투네이션 위젯 브라우저 소스는 위젯으로 (주소의 비밀 값은 옮기지 않음)
      const widget = k === 'browser' ? widgetFromUrl(str(settings.url)) : null;
      const kind: SourceKind = widget ?? k;
      const native = nativeSize(k, settings, canvas);
      const bounded = num(item.bounds_type) !== 0;
      if (!native.known && !bounded) warn(`'${itemName}'은(는) 원래 크기를 알 수 없어 크기를 짐작했어요. 위치·크기를 확인해 주세요.`);
      const box = itemBox(item, native, canvas);
      const crop = native.known
        ? { l: num(item.crop_left) / native.w, t: num(item.crop_top) / native.h, r: num(item.crop_right) / native.w, b: num(item.crop_bottom) / native.h }
        : undefined;
      if (!native.known && (num(item.crop_left) || num(item.crop_top) || num(item.crop_right) || num(item.crop_bottom))) warn(`'${itemName}'의 자르기는 원래 크기를 몰라 빼고 가져왔어요.`);
      const filters = convertFilters(src.filters, itemName, warn);
      stats.filters += filters.length;
      const xf = cleanTransform({ rotation: box.rotation, flipH: box.flipH, flipV: box.flipV, crop });
      const s: StudioSource = {
        id: sid(),
        kind,
        name: itemName || KIND_META[kind].label,
        visible: item.visible !== false,
        locked: !!item.locked,
        display: 'both',
        x: box.x,
        y: box.y,
        w: box.w,
        h: box.h,
        ...(widget ? {} : { options: convertOptions(k, settings) }),
        ...(filters.length ? { filters } : {}),
        ...(xf ? { xf } : {}),
      };
      if (!s.options) delete s.options;
      // 미디어 소스의 소리 크기는 우리 믹서에 칸이 없어 그대로 둔다
      scene.sources.push(s);
      stats.sources++;
    }
    scenes.push(scene);
    stats.scenes++;
    if (sc.name === root.current_scene) activeSceneId = scene.id;
  }

  // 전역 오디오 장치 (설정 › 오디오): 데스크톱 소리 1 → 데스크톱 소리, 마이크 1 → 마이크, 나머지 → 추가 채널
  const global = (key: string) => obj(root[key]);
  const toBase = (src: Json): Partial<AudioChannel> | undefined => {
    if (!src.id) return undefined;
    const dev = str(obj(src.settings).device_id);
    const filters = convertFilters(src.filters, str(src.name), warn);
    stats.filters += filters.length;
    audioSeen.add(str(src.name));
    return { volume: mulToVolume(num(src.volume, 1)), muted: !!src.muted, ...(dev && dev !== 'default' ? { deviceId: dev } : {}), ...(filters.length ? { filters } : {}), ...audioAdv(src) };
  };
  audio.desktop = toBase(global('DesktopAudioDevice1'));
  audio.mic = toBase(global('AuxAudioDevice1'));
  if (!audio.desktop) delete audio.desktop;
  if (!audio.mic) delete audio.mic;
  for (const key of ['DesktopAudioDevice2', 'AuxAudioDevice2', 'AuxAudioDevice3', 'AuxAudioDevice4']) {
    const src = global(key);
    if (src.id) addAudio(src, key.startsWith('Desktop') ? 'output' : 'input');
  }

  if (!scenes.length) {
    warn('파일에 장면이 없어 빈 장면 하나를 만들었어요.');
    scenes.push({ id: sid('scene'), name: '장면 1', sources: [] });
  }
  return {
    name: str(root.name, 'OBS 장면'),
    scenes,
    activeSceneId: activeSceneId || scenes[0].id,
    audio,
    transition: convertTransition(root, warn),
    warnings,
    stats,
  };
}
