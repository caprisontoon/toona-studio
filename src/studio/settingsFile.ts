// 설정 파일 내보내기 · 가져오기 (OBS의 프로필·장면 모음 내보내기 자리, 파일 하나로).
// - 부분(part)별로 골라 내보내고, 가져올 때도 골라 가져온다. 화면은 SettingsFileWindow.tsx.
// - 넣지 않는 것: 스트림 키(송출·함께 송출), 서버 주소 속 비밀번호, 투네이션 로그인 → 파일이 남의 손에 가도 방송을 못 하게.
// - 위젯 설정도 넣지 않는다: 투네이션 계정에 저장돼 로그인하면 따라오고, 파일로 덮으면 계정 설정까지 바뀐다 (widgetSync).
// - 장면은 OBS처럼 새 컬렉션으로 더한다 (지금 장면을 덮지 않음). 나머지 부분은 파일 값으로 바꾼다.
// - 파일은 사람이 고쳤을 수 있으니 읽을 때 모든 값을 저장된 설정과 같은 규칙으로 다듬는다.
import { isLang } from '../i18n';
import { APP_VERSION } from '../state/data';
import { settingsStore } from '../state/stores';
import type { Settings } from '../types';
import { normalizePanels } from './dock/presets';
import { clampSync, nestedSceneId, normalizeRecord } from './engineSpec';
import { FILTER_META, type SourceFilter } from './filters';
import { normalizeSceneRules } from './sceneRules';
import { MAX_TARGETS, normalizeTargets, type StreamTarget } from './streamTargets';
import { normalizeQuickTransitions, normalizeStudioOptions } from './studioMode';
import { cleanTransform } from './transform';
import { normalizeTransition } from './transitions';
import { CHANNEL_META, KIND_META, MAX_DEVICE_CHANNELS, createCollection, normalizeAgentPrefs, normalizeGroups, setStudioMode, sid, studioStore, type AudioChannel, type CollectionData, type Rect, type Scene, type SourceKind, type StreamSettings, type StudioSource, type StudioState } from './store';

const KIND = 'toona-studio/settings';
const VERSION = 1;

export type PartId = 'scenes' | 'stream' | 'audio' | 'hotkeys' | 'rules' | 'look';

/** 부분 목록 (화면 순서). replace: 가져오면 지금 값이 파일 값으로 바뀐다 */
export const PARTS: { id: PartId; label: string; desc: string; replace: boolean }[] = [
  { id: 'scenes', label: '장면 컬렉션', desc: '장면 · 소스 · 위치 · 필터 · 그룹', replace: false },
  { id: 'stream', label: '송출 · 녹화', desc: '서버 주소 · 해상도 · FPS · 비트레이트 · 인코더 · 함께 송출 · 녹화', replace: true },
  { id: 'audio', label: '오디오 믹서', desc: '채널 · 장치 · 소리 크기 · 소리 필터', replace: true },
  { id: 'hotkeys', label: '단축키', desc: '바꾼 단축키 · 전역 단축키', replace: true },
  { id: 'rules', label: '후원 장면 전환', desc: '후원이 오면 장면을 바꾸는 규칙', replace: true },
  { id: 'look', label: '화면 배치 · 모양', desc: '기능 창 배치 · 장면 전환 효과 · 테마 · 언어', replace: true },
];

type SavedStream = Omit<StreamSettings, 'key' | 'keySaved' | 'chear' | 'rememberKey' | 'method' | 'channel'>;
type FileCollection = CollectionData & { name: string; current?: boolean };

export interface SettingsParts {
  scenes?: FileCollection[];
  stream?: { stream: SavedStream; record: StudioState['record']; dualOutput: boolean };
  audio?: AudioChannel[];
  hotkeys?: { keys: Record<string, string>; global: boolean };
  rules?: StudioState['sceneRules'];
  look?: Pick<StudioState, 'panels' | 'panelsLocked' | 'transition' | 'studioOptions' | 'quickTransitions' | 'agentPrefs'> & { settings: Partial<Pick<Settings, 'theme' | 'textScale' | 'language'>> };
}

export interface SettingsFile {
  app: string;
  exportedAt: string;
  parts: SettingsParts;
}

// ------------------------------------------------------------------ 내보내기

/** 서버 주소에서 비밀번호 값만 지운다 (srt://…?passphrase=비밀 → srt://…?passphrase=) */
export const withoutSecret = (url: string) => url.replace(/([?&](?:passphrase|password|secret|token)=)[^&#]*/gi, '$1');

/** 컬렉션 하나의 장면 (지금 컬렉션은 scenes에, 나머지는 collectionData에 있다) */
const dataOf = (id: string, s: StudioState): CollectionData | undefined => (id === s.collectionId ? { scenes: s.scenes, activeSceneId: s.activeSceneId } : s.collectionData[id]);

/** collectionId를 주면 그 컬렉션만, 없으면 모든 컬렉션 */
export function buildSettingsFile(ids: PartId[], collectionId?: string): string {
  const s = studioStore.get();
  const app = settingsStore.get();
  const parts: SettingsParts = {};
  if (ids.includes('scenes'))
    parts.scenes = s.collections.flatMap((c) => {
      const d = dataOf(c.id, s);
      return d && (!collectionId || c.id === collectionId) ? [{ name: c.name, scenes: d.scenes, activeSceneId: d.activeSceneId, ...(c.id === s.collectionId ? { current: true } : {}) }] : [];
    });
  if (ids.includes('stream')) {
    const { platform, server, resolution, verticalResolution, fps, bitrate, encoder, title, privacy, targets } = s.stream;
    parts.stream = {
      stream: { platform, server: withoutSecret(server), resolution, verticalResolution, fps, bitrate, encoder, title, privacy, targets: targets.map((t) => ({ ...t, server: withoutSecret(t.server), keySaved: false })) },
      record: s.record,
      dualOutput: s.dualOutput,
    };
  }
  if (ids.includes('audio')) parts.audio = s.mixer;
  if (ids.includes('hotkeys')) parts.hotkeys = { keys: s.hotkeys, global: s.globalHotkeys };
  if (ids.includes('rules')) parts.rules = s.sceneRules;
  if (ids.includes('look'))
    parts.look = {
      panels: s.panels,
      panelsLocked: s.panelsLocked,
      transition: s.transition,
      studioOptions: s.studioOptions,
      quickTransitions: s.quickTransitions,
      agentPrefs: s.agentPrefs,
      settings: { theme: app.theme, textScale: app.textScale, language: app.language },
    };
  return JSON.stringify({ kind: KIND, version: VERSION, app: APP_VERSION, exportedAt: new Date().toISOString(), parts }, null, 2);
}

/** 브라우저 소스 수. 주소에 개인 주소(알림창 등)가 들어 있을 수 있어 내보낼 때 알린다 */
export function browserSourceCount(collectionId?: string): number {
  const s = studioStore.get();
  return s.collections.filter((c) => !collectionId || c.id === collectionId).reduce((n, c) => n + (dataOf(c.id, s)?.scenes ?? []).reduce((m, sc) => m + sc.sources.filter((x) => x.kind === 'browser').length, 0), 0);
}

// ------------------------------------------------------------------ 읽기 (다듬기)

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const oneOf = <T extends string | number>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);

/** 글자·숫자·켬끔만 남긴다 (소스 설정·필터 설정) */
const flat = (v: unknown) => Object.fromEntries(Object.entries(obj(v) ?? {}).filter(([, x]) => typeof x === 'string' || typeof x === 'boolean' || isNum(x))) as Record<string, string | number | boolean>;

function readRect(v: unknown): Rect | null {
  const r = obj(v);
  return r && isNum(r.x) && isNum(r.y) && isNum(r.w) && isNum(r.h) && r.w > 0 && r.h > 0 ? { x: r.x, y: r.y, w: r.w, h: r.h } : null;
}

function readFilters(v: unknown): SourceFilter[] | undefined {
  const out = arr(v).flatMap((x): SourceFilter[] => {
    const f = obj(x);
    if (!f || typeof f.type !== 'string' || !Object.hasOwn(FILTER_META, f.type)) return [];
    return [{ id: sid('f'), type: f.type as SourceFilter['type'], enabled: f.enabled !== false, settings: flat(f.settings), ...(typeof f.name === 'string' ? { name: f.name } : {}) }];
  });
  return out.length ? out : undefined;
}

function readSource(v: unknown): StudioSource | null {
  const x = obj(v);
  if (!x || typeof x.kind !== 'string' || !Object.hasOwn(KIND_META, x.kind)) return null;
  const kind = x.kind as SourceKind;
  const [dx, dy, dw, dh] = KIND_META[kind].defaultRect;
  const xf = obj(x.xf);
  const src: StudioSource = { id: sid(), kind, name: text(x.name) || KIND_META[kind].label, visible: x.visible !== false, locked: x.locked === true, ...(readRect(x) ?? { x: dx, y: dy, w: dw, h: dh }) };
  const vertical = readRect(x.v);
  if (vertical) src.v = vertical;
  if (x.display === 'both' || x.display === 'horizontal' || x.display === 'vertical') src.display = x.display;
  if (obj(x.options)) src.options = flat(x.options);
  const filters = readFilters(x.filters);
  if (filters) src.filters = filters;
  if (xf) src.xf = cleanTransform({ rotation: isNum(xf.rotation) ? xf.rotation : 0, flipH: xf.flipH === true, flipV: xf.flipV === true, crop: (obj(xf.crop) ?? undefined) as never });
  if (typeof x.group === 'string') src.group = x.group;
  return src;
}

/** 장면 id는 파일에 적힌 그대로 둔다 (단축키·후원 규칙·장면 안 장면이 가리키므로). 새 id는 적용할 때 붙인다 */
function readScene(v: unknown): Scene | null {
  const x = obj(v);
  if (!x || typeof x.id !== 'string') return null;
  const groups = arr(x.groups).flatMap((g) => {
    const o = obj(g);
    return o && typeof o.id === 'string' ? [{ id: o.id, name: text(o.name, '그룹'), ...(o.collapsed === true ? { collapsed: true } : {}) }] : [];
  });
  const sources = arr(x.sources).flatMap((s) => readSource(s) ?? []);
  return normalizeGroups({ id: x.id, name: text(x.name) || '장면', sources, ...(groups.length ? { groups } : {}) });
}

function readCollections(v: unknown): FileCollection[] {
  return arr(v).flatMap((c) => {
    const o = obj(c);
    const scenes = arr(o?.scenes).flatMap((s) => readScene(s) ?? []);
    return scenes.length ? [{ name: text(o!.name) || '가져온 장면', scenes, activeSceneId: text(o!.activeSceneId), ...(o!.current === true ? { current: true } : {}) }] : [];
  });
}

function readMixer(v: unknown): AudioChannel[] {
  const out: AudioChannel[] = [];
  let devices = 0;
  for (const x of arr(v)) {
    const c = obj(x);
    if (!c || typeof c.kind !== 'string' || !Object.hasOwn(CHANNEL_META, c.kind) || typeof c.id !== 'string' || out.some((o) => o.id === c.id)) continue;
    const kind = c.kind as AudioChannel['kind'];
    // 마이크·데스크톱·위젯 소리는 하나씩, 나머지 장치는 엔진이 받는 수까지
    if (kind === 'mic' || kind === 'desktop' || kind === 'alert') {
      if (out.some((o) => o.kind === kind)) continue;
    } else if (++devices > MAX_DEVICE_CHANNELS) continue;
    const filters = readFilters(c.filters);
    const tracks = arr(c.tracks).filter((t): t is number => Number.isInteger(t) && (t as number) >= 2 && (t as number) <= 6);
    out.push({
      id: c.id,
      kind,
      name: text(c.name) || CHANNEL_META[kind].label,
      device: text(c.device) || CHANNEL_META[kind].device,
      volume: isNum(c.volume) ? Math.max(0, Math.min(100, c.volume)) : 80,
      muted: c.muted === true,
      ...(typeof c.deviceId === 'string' ? { deviceId: c.deviceId } : {}),
      ...(filters ? { filters } : {}),
      ...(c.monitor === 'off' || c.monitor === 'monitor' || c.monitor === 'both' ? { monitor: c.monitor } : {}),
      ...(isNum(c.syncMs) ? { syncMs: clampSync(c.syncMs) } : {}),
      ...(tracks.length ? { tracks } : {}),
    });
  }
  return out;
}

function readStream(v: unknown): SettingsParts['stream'] | undefined {
  const p = obj(v);
  const s = obj(p?.stream);
  if (!p || !s) return undefined;
  return {
    stream: {
      platform: oneOf(s.platform, ['youtube', 'chear', 'custom'] as const, 'custom'),
      server: text(s.server).trim().slice(0, 500),
      resolution: oneOf(s.resolution, ['1920x1080', '1280x720'] as const, '1280x720'),
      verticalResolution: oneOf(s.verticalResolution, ['1080x1920', '720x1280'] as const, '720x1280'),
      fps: oneOf(s.fps, [30, 60] as const, 30),
      bitrate: isNum(s.bitrate) ? Math.max(500, Math.min(50000, Math.round(s.bitrate))) : 4000,
      encoder: oneOf(s.encoder, ['auto', 'nvenc', 'x264', 'qsv', 'amf'] as const, 'auto'),
      title: text(s.title),
      privacy: oneOf(s.privacy, ['public', 'unlisted', 'private'] as const, 'public'),
      targets: normalizeTargets(s.targets),
    },
    record: normalizeRecord(obj(p.record) ?? undefined),
    dualOutput: p.dualOutput === true,
  };
}

function readLook(v: unknown): SettingsParts['look'] | undefined {
  const l = obj(v);
  if (!l) return undefined;
  const set = obj(l.settings) ?? {};
  return {
    panels: normalizePanels(l.panels),
    panelsLocked: l.panelsLocked === true,
    transition: normalizeTransition(obj(l.transition) ?? undefined),
    studioOptions: normalizeStudioOptions(l.studioOptions),
    quickTransitions: normalizeQuickTransitions(l.quickTransitions),
    agentPrefs: normalizeAgentPrefs(l.agentPrefs),
    settings: {
      ...(set.theme === 'light' || set.theme === 'dark' ? { theme: set.theme } : {}),
      ...(set.textScale === 100 || set.textScale === 125 || set.textScale === 150 ? { textScale: set.textScale } : {}),
      ...(isLang(set.language) ? { language: set.language } : {}),
    },
  };
}

export const isSettingsFile = (json: unknown) => obj(json)?.kind === KIND;

/** 설정 파일 읽기. 우리 파일이 아니거나 더 새 버전의 파일이면 null (화면이 이유를 알린다) */
export function readSettingsFile(json: unknown): SettingsFile | null {
  const root = obj(json);
  if (!root || root.kind !== KIND || !isNum(root.version) || root.version > VERSION) return null;
  const p = obj(root.parts) ?? {};
  const parts: SettingsParts = {};
  const scenes = readCollections(p.scenes);
  if (scenes.length) parts.scenes = scenes;
  const stream = readStream(p.stream);
  if (stream) parts.stream = stream;
  const audio = readMixer(p.audio);
  if (audio.length) parts.audio = audio;
  const hk = obj(p.hotkeys);
  if (hk) parts.hotkeys = { keys: Object.fromEntries(Object.entries(obj(hk.keys) ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string')), global: hk.global === true };
  if (obj(p.rules)) parts.rules = normalizeSceneRules(p.rules);
  const look = readLook(p.look);
  if (look) parts.look = look;
  return { app: text(root.app), exportedAt: text(root.exportedAt), parts };
}

// ------------------------------------------------------------------ 적용

/** 장면을 새 컬렉션으로 더하고, 파일의 장면 id → 새 id 표를 돌려준다 */
function addCollections(list: FileCollection[]): Map<string, string> {
  const ids = new Map<string, string>();
  // 만들 때마다 그 컬렉션이 열리므로, 파일에서 쓰던 컬렉션을 마지막에 만들어 열린 채로 둔다
  for (const c of [...list].sort((a, b) => Number(!!a.current) - Number(!!b.current))) {
    const own = new Map(c.scenes.map((sc) => [sc.id, sid('scene')] as const));
    own.forEach((to, from) => ids.set(from, to));
    const scenes = c.scenes.map((sc) => ({
      ...sc,
      id: own.get(sc.id)!,
      sources: sc.sources.map((x) => (nestedSceneId(x) ? { ...x, options: { ...x.options, scene: own.get(nestedSceneId(x)) ?? '' } } : x)),
    }));
    createCollection(c.name, { scenes, activeSceneId: own.get(c.activeSceneId) ?? scenes[0].id });
  }
  return ids;
}

/**
 * 함께 송출 대상 합치기: 같은 대상(id·서버가 같음)은 파일 값으로, 나머지는 뒤에 더한다.
 * 지금 있는 대상은 지우지 않는다 (기억해 둔 키까지 사라지므로). 서버가 다르면 새 대상으로 넣어 기억한 키가 다른 서버로 가지 않게 한다.
 */
export function mergeTargets(now: StreamTarget[], file: StreamTarget[], newId: () => string): StreamTarget[] {
  const out = [...now];
  for (const t of file) {
    const i = out.findIndex((x) => x.id === t.id);
    if (i >= 0 && withoutSecret(out[i].server) === withoutSecret(t.server) && !out[i].chear === !t.chear && out[i].protocol === t.protocol) out[i] = { ...t, server: out[i].server, keySaved: out[i].keySaved };
    else if (out.length < MAX_TARGETS) out.push({ ...t, id: newId(), keySaved: false });
  }
  return out;
}

/** 고른 부분을 적용한다. 돌려주는 값: 적용 뒤 확인할 것 (사용자에게 보여 줄 문장) */
export function applySettingsFile(file: SettingsFile, ids: PartId[]): string[] {
  const notes: string[] = [];
  const p = file.parts;
  const on = (id: PartId) => ids.includes(id);
  const sceneIds = on('scenes') && p.scenes ? addCollections(p.scenes) : new Map<string, string>();

  if (on('stream') && p.stream) {
    const { stream, record, dualOutput } = p.stream;
    // 가로/세로 모드와 스튜디오 모드는 같이 켤 수 없다 (modes.ts)
    if (dualOutput) setStudioMode(false);
    const { stream: now, record: { folder: before } } = studioStore.get();
    const sameServer = withoutSecret(now.server) === stream.server;
    studioStore.set({ dualOutput, record, stream: { ...now, ...stream, server: sameServer ? now.server : stream.server, targets: mergeTargets(now.targets, stream.targets, () => sid('t')).map((t) => (t.chear ? { ...t, keySaved: !!now.chear } : t)) } });
    if (!sameServer) notes.push('송출 서버가 바뀌었어요. 설정 › 송출에서 이 서버의 스트림 키인지 확인해 주세요.');
    if (record.folder && record.folder !== before) notes.push('녹화 폴더가 바뀌었어요. 이 컴퓨터에 있는 폴더인지 설정 › 출력에서 확인해 주세요.');
  }

  if (on('audio') && p.audio) {
    // 마이크·데스크톱 소리는 늘 있어야 하므로 파일에 없으면 지금 채널을 남긴다
    const keep = studioStore.get().mixer.filter((c) => (c.kind === 'mic' || c.kind === 'desktop') && !p.audio!.some((x) => x.kind === c.kind));
    studioStore.set({ mixer: [...keep, ...p.audio] });
    if (p.audio.some((c) => c.deviceId)) notes.push('다른 컴퓨터에서 만든 파일이면 설정 › 오디오에서 마이크·스피커를 다시 골라 주세요.');
  }

  if (on('hotkeys') && p.hotkeys) {
    const s = studioStore.get();
    // 장면·채널·송출 대상 단축키(이름에 ':')는 여기 있는 것만 바뀌고, 나머지 동작은 파일과 똑같이 맞춘다
    const own = Object.fromEntries(Object.entries(s.hotkeys).filter(([id]) => id.includes(':')));
    const keys = Object.fromEntries(Object.entries(p.hotkeys.keys).map(([id, k]) => [id.startsWith('scene:') ? `scene:${sceneIds.get(id.slice(6)) ?? id.slice(6)}` : id, k]));
    studioStore.set({ hotkeys: { ...own, ...keys }, globalHotkeys: p.hotkeys.global });
  }

  if (on('rules') && p.rules) {
    const rules = p.rules.rules.map((r) => ({ ...r, sceneId: sceneIds.get(r.sceneId) ?? r.sceneId }));
    studioStore.set({ sceneRules: { ...p.rules, rules } });
    const scenes = studioStore.get().scenes;
    if (rules.some((r) => !scenes.some((sc) => sc.id === r.sceneId))) notes.push('장면을 찾지 못한 후원 장면 전환 규칙이 있어요. 설정 › 후원 장면 전환에서 장면을 다시 골라 주세요.');
  }

  if (on('look') && p.look) {
    const { settings, ...studio } = p.look;
    studioStore.set({ ...studio, placingPanel: null, transitionRun: null, tbar: null });
    settingsStore.set(settings);
  }
  return notes;
}
