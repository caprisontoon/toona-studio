// 투네이션 서버(개발 서버 dev.toon.at 등) 연동: 응답 → 리모컨 상태 변환과 명령 매핑.
// 기존 설치형 리모컨(toonation-controller 1.66.0)을 분석해 확인한 규칙을 그대로 옮겼다 (docs/analysis/기존-설치형-리모컨-분석.md).
// 통신 자체는 설치형 메인 프로세스(electron/toonaServer.ts)가 하고, 여기는 순수 함수만 둔다 (테스트 가능).
import type { AlertKey, Donation, DonationKind, QuickKind, ServerRef, UsageKey, VolumeKey } from '../types';
import { maskAccount } from './toonation';

export const DEFAULT_SERVER_HOST = 'https://dev.toon.at';

/** API 경로 (기존 앱 renderer의 엔드포인트 표). {hash} = 로그인 세션의 알림창 해시 */
export const PATHS = {
  loginPage: '/streamer/login',
  loginSession: '/service/login/session',
  controllerPage: '/widget/controller/{hash}',
  alertList: '/service/alertlist/{hash}',
  alertConf: '/service/alertconf/{hash}',
  blockList: '/service/blocklist/{hash}',
  notice: '/service/notice',
  remoteConfig: '/dapi/v2/configure/streamer/fetch/controller_conf/{hash}',
  switchAlert: '/streamer/submit/alert/switch/{hash}',
  volumeSet: '/streamer/submit/alert/volume/{hash}',
  alertSkip: '/streamer/submit/alert/cancel/{hash}',
  paintingSkip: '/streamer/submit/painting/cancel/{hash}',
  rouletteV2Skip: '/streamer/submit/roulette_v2/cancel/{hash}',
  replay: '/streamer/submit/alert/replay/{hash}/{type}',
  blockDonator: '/service/block/donator/{hash}?block={block}&acc={acc}',
} as const;

export function fillPath(path: string, vars: Record<string, string | number>): string {
  return path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(String(vars[k] ?? '')));
}

/** multipart/form-data 본문 (글자 칸만) */
export function encodeMultipart(fields: Record<string, string>, boundary: string): string {
  const name = (k: string) => k.replace(/"/g, '%22').replace(/[\r\n]/g, ' ');
  return `${Object.entries(fields).map(([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${name(k)}"\r\n\r\n${v}\r\n`).join('')}--${boundary}--\r\n`;
}

// ------------------------------------------------------------------ 값 변환

/** 서버 시간은 .NET 틱(1/10,000ms, 0001-01-01 기준) */
const TICK_EPOCH = 621355968e9;
export function tickToMs(tick: string | number | undefined): number {
  const n = typeof tick === 'string' ? parseInt(tick, 10) : tick;
  if (!n || !Number.isFinite(n)) return Date.now();
  // 이미 밀리초(13자리 이하)면 그대로
  if (n < 1e14) return n;
  return Math.floor((n - TICK_EPOCH) / 1e4);
}

/** 이름·메시지의 특수문자 표기($0~$7)를 되돌린다 */
export function decodeText(s: unknown): string {
  if (typeof s !== 'string') return '';
  return s
    .replace(/\$7/g, ';')
    .replace(/\$6/g, '\\')
    .replace(/\$5/g, '"')
    .replace(/\$4/g, "'")
    .replace(/\$3/g, '&')
    .replace(/\$2/g, '>')
    .replace(/\$1/g, '<')
    .replace(/\$0/g, '$');
}

/** replay_data = base64url(JSON) */
export function decodeReplayData(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw !== 'string') return null;
  try {
    const b64 = raw.replace(/[-_]/g, (c) => (c === '-' ? '+' : '/')).replace(/[^A-Za-z0-9+/]/g, '');
    const text = typeof atob === 'function' ? new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))) : Buffer.from(b64, 'base64').toString('utf-8');
    const v = JSON.parse(text);
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

const num = (v: unknown, fallback = 0) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/,/g, '')) : NaN;
  return Number.isFinite(n) ? n : fallback;
};
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined);

// ------------------------------------------------------------------ 후원 종류

/** 후원 종류 code_ex (기존 앱 LU 표) → 리모컨 종류 */
const CODE_EX_KIND: Record<number, DonationKind> = {
  100: 'text', 111: 'text', 112: 'text',
  200: 'voice', 300: 'video', 400: 'video', 500: 'mini', 600: 'gift', 601: 'gift',
  700: 'roulette', 701: 'draw', 800: 'wishlist', 900: 'vote', 1100: 'drawing', 1200: 'luckybox',
  1301: 'play', 1302: 'play', 1303: 'play', 1400: 'signature', 1500: 'game', 1600: 'text',
  1010: 'twitchFollow', 1020: 'twitchSubscribe', 1030: 'twitchRaid', 1031: 'twitchRaid', 1032: 'twitchGiftSubCount', 1033: 'twitchGiftSub', 1040: 'twitchBits',
  1110: 'ytSubscribe', 1120: 'ytSuperchat', 1130: 'ytMembership',
  2020: 'chzzkSubscribe', 2040: 'chzzkCheese', 2100: 'creatorTts', 2200: 'quest', 2201: 'quest',
};

/** 웹소켓 알림 code (기존 앱 kU 표) → 리모컨 종류. code_ex가 없을 때 쓴다 */
const ALERT_CODE_KIND: Record<number, DonationKind> = {
  101: 'text', 102: 'twitchSubscribe', 103: 'twitchFollow', 104: 'twitchRaid', 107: 'twitchBits', 113: 'twitchRaid',
  114: 'twitchGiftSubCount', 115: 'twitchGiftSub', 108: 'ytSubscribe', 109: 'ytSuperchat', 110: 'ytMembership',
  123: 'creatorTts', 124: 'drawing', 140: 'chzzkSubscribe', 141: 'chzzkCheese',
};
export const ALERT_CODES = Object.keys(ALERT_CODE_KIND).map(Number);

export function kindOf(codeEx: unknown, code?: unknown): DonationKind {
  const ex = num(codeEx, NaN);
  if (CODE_EX_KIND[ex]) return CODE_EX_KIND[ex];
  return ALERT_CODE_KIND[num(code, NaN)] ?? 'text';
}

/** 다시 재생 요청의 type: 플랫폼 알림(트위치·유튜브·크리에이터TTS·럭키박스)은 2, 그 밖은 1 (기존 앱 규칙) */
const REPLAY_TYPE2_EX = [1010, 1020, 1030, 1040, 1031, 1032, 1033, 1110, 1120, 1130, 2100, 1200];
const REPLAY_TYPE2_CODE = [101, 103, 104, 113, 114, 115, 102, 107, 110, 108, 109, 140, 141];
export function replayTypeOf(replay: Record<string, unknown> | null): 1 | 2 | null {
  if (!replay) return 1;
  const ex = num(replay.code_ex, NaN);
  if (Number.isFinite(ex) && ex) {
    if (ex === 2200 || ex === 2201) return null; // 퀘스트 현상금은 다시 재생 없음
    return REPLAY_TYPE2_EX.includes(ex) ? 2 : 1;
  }
  return REPLAY_TYPE2_CODE.includes(num(replay.code, NaN)) ? 2 : 1;
}

export type { ServerRef };

function videoExtra(replay: Record<string, unknown> | null, content?: Record<string, unknown>): Partial<Donation> {
  const v = (replay?.video_info ?? content?.video_info) as Record<string, unknown> | undefined;
  if (!v || typeof v !== 'object') return {};
  const t = v.thumbnail;
  const thumbnail = t && typeof t === 'object' ? str((t as Record<string, unknown>).medium) : str(t);
  const type = str(v.type) ?? 'youtube';
  // 유튜브는 영상 ID(v)로 온다. 재생 구간은 replay_data의 video_begin·video_length (기존 앱 미리보기와 같다)
  const id = str(v.v) ?? str(v.id);
  const url = str(v.url) ?? str(v.link) ?? (type !== 'twitch' && id ? `https://www.youtube.com/watch?v=${id}` : undefined);
  const begin = num(replay?.video_begin, NaN);
  const length = num(replay?.video_length, NaN);
  const out: Partial<Donation> = { title: str(v.title) ?? '', thumbnail: thumbnail || (type !== 'twitch' && id ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : undefined), platform: type === 'twitch' ? 'Twitch' : 'Youtube', url };
  if (Number.isFinite(begin)) out.start = begin;
  if (Number.isFinite(begin) && Number.isFinite(length) && length > 0) out.end = begin + length;
  return out;
}

function build(o: {
  timeRaw: string;
  time: number;
  codeEx: unknown;
  code: unknown;
  cash: unknown;
  name: unknown;
  acc: unknown;
  message: unknown;
  replay: Record<string, unknown> | null;
  content?: Record<string, unknown>;
  decode: boolean;
}): Donation & { server: ServerRef } {
  const kind = kindOf(o.codeEx, o.code);
  const acc = str(o.acc) ?? '';
  const nickname = (o.decode ? decodeText(o.name) : str(o.name)) || '익명';
  const text = o.decode ? decodeText(o.message) : str(o.message) ?? '';
  const d: Donation & { server: ServerRef } = {
    id: `srv-${o.timeRaw || o.time}-${acc || nickname}`,
    kind,
    donorId: acc ? `acc:${acc}` : `nick:${nickname}`,
    nickname,
    account: maskAccount(acc),
    cash: num(o.cash),
    createdAt: o.time,
    text: text || undefined,
    server: { time: o.timeRaw, replay: replayTypeOf(o.replay ?? { code_ex: o.codeEx, code: o.code }), code: num(o.codeEx || o.code), acc },
  };
  if (kind === 'video') Object.assign(d, videoExtra(o.replay, o.content));
  if (kind === 'vote') {
    const v = o.replay?.voting as { hash?: unknown; value?: unknown } | undefined;
    if (v && str(v.hash)) d.server.vote = { hash: str(v.hash)!, value: num(v.value) };
  }
  if (kind === 'drawing') {
    const p = o.replay?.painting as Record<string, unknown> | undefined;
    if (p) d.title = str(p.painting_title);
  }
  return d;
}

/** GET /service/alertlist/{hash} 의 list 항목 하나 */
export function alertItemToDonation(item: Record<string, unknown>): Donation & { server: ServerRef } {
  const replay = decodeReplayData(item.replay_data);
  const timeRaw = str(item.time) ?? '';
  return build({
    timeRaw,
    time: tickToMs(timeRaw),
    codeEx: item.alert_type,
    code: replay?.code,
    cash: item.cash,
    name: item.name,
    acc: item.acc,
    message: item.message,
    replay,
    decode: true,
  });
}

export function alertListToDonations(res: unknown): Donation[] {
  const list = (res as { list?: unknown })?.list;
  if (!Array.isArray(list)) return [];
  return list.filter((x) => x && typeof x === 'object').map((x) => alertItemToDonation(x as Record<string, unknown>));
}

export interface SocketMessage {
  code?: number;
  code_ex?: number;
  time?: string | number;
  donate_time?: string | number;
  content?: Record<string, unknown>;
  replay_data?: string;
  remote?: unknown;
  remote_sync?: unknown;
  value?: unknown;
  intercept?: number;
  [k: string]: unknown;
}

/** 웹소켓 알림 메시지 → 후원. 알림(content 있음)이 아니거나 퀘스트·럭키박스·플레이 진행 메시지면 null */
export function socketToDonation(msg: SocketMessage): (Donation & { server: ServerRef }) | null {
  const c = msg.content;
  if (!c || typeof c !== 'object' || 'remote' in msg || 'remote_sync' in msg || 'voting' in msg) return null;
  if ('luckybox' in c || 'playbox' in c || 'game' in c || 'toonad' in c) return null;
  const code = num(msg.code, NaN);
  const codeEx = num(msg.code_ex, NaN);
  if (!ALERT_CODES.includes(code) && !CODE_EX_KIND[codeEx]) return null;
  const replay = decodeReplayData(msg.replay_data);
  const timeRaw = str(msg.donate_time) ?? str(replay?.donate_time) ?? str(msg.time) ?? '';
  const decode = c.message_ver === 2;
  const cash = code === 141 ? c.count : c.amount;
  return build({
    timeRaw,
    time: timeRaw ? tickToMs(str(msg.time) ?? timeRaw) : Date.now(),
    codeEx: msg.code_ex,
    code,
    cash,
    name: c.name,
    acc: c.account,
    message: c.message,
    replay,
    content: c,
    decode,
  });
}

// ------------------------------------------------------------------ 리모컨 설정 (controller_conf)

/** 볼륨: 리모컨 키 → 서버 키 (요청 type은 `${서버 키}_volume`) */
export const VOLUME_FIELD: Record<VolumeKey, string> = {
  tts: 'tts',
  video: 'video',
  voice: 'recorder',
  roulette: 'roulette',
  luckybox: 'luckybox',
  play: 'playbox',
  draw: 'roulette_v2',
};

/** 후원 사용 위젯: 리모컨 키 → 서버 enabled_* (룰렛은 룰렛·뽑기(v2) 두 값을 함께 바꾼다) */
export const USAGE_FIELDS: Record<UsageKey, string[]> = {
  text: ['enabled_tts'],
  mini: ['enabled_mini'],
  voice: ['enabled_recorder'],
  video: ['enabled_mediashare'],
  roulette: ['enabled_roulette', 'enabled_roulette_v2'],
  quest: ['enabled_quest'],
  drawing: ['enabled_painting'],
  gift: ['enabled_gift'],
  luckybox: ['enabled_luckybox'],
  play: ['enabled_playbox'],
  signature: ['enabled_signature'],
  game: ['enabled_game'],
  wishlist: ['enabled_wishlist'],
  vote: ['enabled_voting'],
  crew: ['enabled_crew'],
};

/** 알림 설정 위젯: 리모컨 키 → 서버 키 */
export const ALERT_FIELD: Record<AlertKey, string> = {
  toonation: 'donation',
  toneAd: 'advertise_alert',
  ytSuperchat: 'youtube_schat',
  ytMembership: 'youtube_sponsor',
  chzzkCheese: 'chzzk_donation',
  chzzkSubscribe: 'chzzk_subs',
  twitchBits: 'twitch_cheer',
  twitchSubscribe: 'twitch_subs',
  twitchGiftSub: 'twitch_subgiftone',
  twitchGiftSubCount: 'twitch_subgift',
  twitchRaid: 'twitch_raid',
  twitchFollow: 'twitch_follow',
  twitchHost: 'twitch_host',
  ytSubscribe: 'youtube_subs',
};

/** 퀵 제어: 일시정지 type, 건너뛰기 경로 */
export const PAUSE_TYPE: Record<QuickKind, string> = { alert: 'alert_pause', drawing: 'painting_pause', draw: 'roulette_v2_pause' };
export const SKIP_PATH: Record<QuickKind, string> = { alert: PATHS.alertSkip, drawing: PATHS.paintingSkip, draw: PATHS.rouletteV2Skip };

/** 서버 설정과 맞물리는 리모컨 상태 (state/data.ts RemoteData의 일부. 설치형 메인 프로세스도 이 파일을 쓰므로 직접 import하지 않는다) */
export interface ControlState {
  paused: Record<QuickKind, boolean>;
  volume: Record<VolumeKey, number>;
  usageMaster: boolean;
  usage: Record<UsageKey, boolean>;
  alerts: Record<AlertKey, boolean>;
  video: { autoplay: boolean; audioOnly: boolean };
}
type ConfigPatch = Partial<ControlState>;

/** GET controller_conf 응답(data) → 리모컨 상태. 응답에 없는 값은 현재 값을 유지한다 */
export function configToState(res: unknown, cur: ControlState): ConfigPatch {
  const e = ((res as { data?: unknown })?.data ?? res) as Record<string, unknown> | undefined;
  if (!e || typeof e !== 'object') return {};
  const has = (k: string) => k in e;
  const bool = (k: string, fallback: boolean) => (has(k) ? !!e[k] : fallback);
  const volume = { ...cur.volume };
  for (const [key, field] of Object.entries(VOLUME_FIELD) as [VolumeKey, string][]) {
    if (has(`${field}_volume`)) volume[key] = Math.max(0, Math.min(100, num(e[`${field}_volume`], volume[key])));
  }
  const usage = { ...cur.usage };
  for (const [key, fields] of Object.entries(USAGE_FIELDS) as [UsageKey, string[]][]) {
    const known = fields.filter(has);
    if (known.length) usage[key] = known.some((f) => !!e[f]);
  }
  const alerts = { ...cur.alerts };
  for (const [key, field] of Object.entries(ALERT_FIELD) as [AlertKey, string][]) alerts[key] = bool(field, alerts[key]);
  return {
    volume,
    usage,
    alerts,
    usageMaster: has('disabled_donation') ? !e.disabled_donation : cur.usageMaster,
    paused: {
      alert: bool('alert_pause', cur.paused.alert),
      drawing: bool('painting_pause', cur.paused.drawing),
      draw: bool('roulette_v2_pause', cur.paused.draw),
    },
    video: { autoplay: bool('video_autoplay', cur.video.autoplay), audioOnly: bool('video_hide', cur.video.audioOnly) },
  };
}

// ------------------------------------------------------------------ 다른 기기·크리에이터 페이지에서 바뀐 설정 (웹소켓 remote 패킷)

const REMOTE_VOLUME: Record<number, VolumeKey> = { 204: 'video', 208: 'voice', 209: 'roulette', 210: 'tts', 219: 'luckybox', 259: 'play', 410: 'draw' };
const REMOTE_ALERT: Record<number, AlertKey> = {
  211: 'toonation', 212: 'twitchSubscribe', 213: 'twitchFollow', 214: 'twitchHost', 221: 'ytSubscribe', 215: 'twitchBits', 216: 'twitchRaid', 217: 'twitchGiftSubCount', 218: 'twitchGiftSub',
  222: 'ytSuperchat', 223: 'ytMembership', 460: 'chzzkSubscribe', 461: 'chzzkCheese', 472: 'toneAd',
};
const REMOTE_USAGE: Record<number, UsageKey> = {
  231: 'text', 232: 'voice', 233: 'mini', 240: 'video', 241: 'roulette', 400: 'roulette', 238: 'quest', 243: 'drawing', 242: 'gift',
  310: 'luckybox', 250: 'play', 482: 'signature', 1001: 'game', 1002: 'crew', 236: 'wishlist', 237: 'vote',
};
/** 설정 변경 알림이 아닌 원격 명령 */
export const REMOTE_CANCEL = 201;

/** remote 패킷 { code, value } → 상태 패치. 알 수 없는 코드면 null */
export function remotePacketToState(code: number, value: unknown, cur: ControlState): ConfigPatch | null {
  const on = !!value;
  if (REMOTE_VOLUME[code]) return { volume: { ...cur.volume, [REMOTE_VOLUME[code]]: Math.max(0, Math.min(100, num(value, cur.volume[REMOTE_VOLUME[code]]))) } };
  if (REMOTE_ALERT[code]) return { alerts: { ...cur.alerts, [REMOTE_ALERT[code]]: on } };
  if (REMOTE_USAGE[code]) return { usage: { ...cur.usage, [REMOTE_USAGE[code]]: on } };
  switch (code) {
    case 206:
      return { paused: { ...cur.paused, alert: on } };
    case 245:
      return { paused: { ...cur.paused, drawing: on } };
    case 412:
      return { paused: { ...cur.paused, draw: on } };
    case 230:
      return { usageMaster: !on };
    case 249:
      return { video: { ...cur.video, autoplay: on } };
    case 207:
      return { video: { ...cur.video, audioOnly: on } };
    default:
      return null;
  }
}

/** 웹소켓 종료 코드 */
export const CLOSE_REASON: Record<number, string> = {
  4001: '다른 곳에서 로그아웃되었습니다.',
  4002: '탈퇴한 계정입니다.',
  4003: 'SNS 계정 연결이 해제되었습니다.',
};

/** 웹소켓 접속 주소: wss://호스트/base64(JSON{auth: 알림창 해시, service}) */
export function socketUrl(wsBase: string, hash: string): string {
  const json = JSON.stringify({ auth: hash, service: 'alertcontroller' });
  const b64 = typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(json))) : Buffer.from(json).toString('base64');
  return `${wsBase.replace(/\/+$/, '')}/${b64}`;
}

/** 웹 리모컨 페이지 등에서 웹소켓 주소를 찾는다 (외부 플랫폼 주소는 제외) */
export function findSocketBase(html: string): string | null {
  const found = html.match(/wss:\/\/[a-z0-9.-]+(?::\d+)?/gi) ?? [];
  const ok = found.filter((u) => /toon|toona/i.test(u) && !/twitch|youtube|chzzk|naver/i.test(u));
  return ok[0] ?? null;
}

/** 로그인 세션 응답(/service/login/session)을 정리한다 */
export interface ServerSession {
  hash: string;
  linktag?: string;
  jwt?: string;
  /** apikey: 2.6.x까지의 API 키 로그인 (이전에 저장된 세션 호환용) */
  method: 'web' | 'apikey' | 'controller';
  /** 연결된 방송 채널 (채팅 연결에 쓴다): 트위치 로그인 이름, 치지직 채널 ID, 유튜브 채널 ID */
  channels?: { twitch?: string; chzzk?: string; youtube?: string };
}

/** 연결 계정 응답 → 방송 채널 (1 트위치, 2 구글, 8 네이버/치지직) */
export function channelsFrom(res: unknown): NonNullable<ServerSession['channels']> {
  const list = (res as { linked_accounts?: unknown } | null)?.linked_accounts;
  const out: NonNullable<ServerSession['channels']> = {};
  if (!Array.isArray(list)) return out;
  for (const a of list as { type?: unknown; account?: unknown }[]) {
    const acc = str(a?.account) ?? '';
    const type = num(a?.type, 0);
    if (type === 1) out.twitch = /twitch\.tv\/([^/?#]+)/.exec(acc)?.[1]?.toLowerCase() ?? (acc && !acc.includes('/') ? acc.toLowerCase() : undefined);
    if (type === 2) out.youtube = /channel\/([^/?#]+)/.exec(acc)?.[1];
    if (type === 8) out.chzzk = /(?:channel|live)\/([^/?#]+)/.exec(acc)?.[1] ?? (/^[0-9a-f]{32}$/.test(acc) ? acc : undefined);
  }
  return out;
}

export function parseLoginSession(res: unknown): ServerSession | null {
  if (!res || typeof res !== 'object') return null;
  const r = res as Record<string, unknown>;
  const hash = str(r.hash);
  if (!hash) return null;
  return { hash, linktag: str(r.linktag), jwt: str(r.toonnation_api_jwt), method: 'web' };
}

/**
 * 웹 리모컨 주소(https://<서버>/widget/controller/<알림창 해시>)에서 서버 주소와 해시를 꺼낸다.
 * 이 해시는 로그인 후 받는 세션 해시와 같은 값이다 (기존 앱의 API 키 로그인도 이 주소에서 해시를 꺼낸다).
 */
export function parseControllerUrl(input: string): { host: string; hash: string } | null {
  const s = input.trim();
  let u: URL;
  try {
    u = new URL(/^https?:\/\//.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const hash = /^\/widget\/controller\/([A-Za-z0-9_-]{8,})\/?$/.exec(u.pathname)?.[1];
  return hash ? { host: `${u.protocol}//${u.host}`, hash } : null;
}

/** 운영 서버면 true (조작이 실제 방송에 반영된다) */
export const isProductionHost = (host: string) => /^https:\/\/(www\.)?toon\.at$/.test(host);

/** 로그 기록에 남기기 전에 해시·토큰을 가린다 */
export function maskSecrets(text: string, secrets: (string | undefined)[]): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 6) out = out.split(s).join(`${s.slice(0, 3)}…(가림)`);
  return out;
}

// ------------------------------------------------------------------ 설치형 메인 프로세스와 주고받는 모양

export type ServerEvent =
  | { type: 'chat'; msg: import('../chat/engine').ChatMsg }
  | { type: 'chatStatus'; status: { platform: 'twitch' | 'chzzk'; state: 'connecting' | 'open' | 'error'; message?: string } }
  | { type: 'socket'; state: 'connecting' | 'open' | 'closed'; message?: string; url?: string }
  | { type: 'message'; data: unknown }
  | { type: 'forceLogout'; message: string };

export interface ServerInfo {
  host: string;
  wsBase: string;
  /** 통합 API 주소 (직접 지정한 값, 비면 apiDefault 사용) */
  apiHost: string;
  apiDefault: string;
  /** 로그인 토큰(JWT)이 있는지. 웹 리모컨 주소 연결에는 없다 */
  hasToken: boolean;
  /** 연결된 방송 채널 (채팅 연결용) */
  channels: NonNullable<ServerSession['channels']>;
  loggedIn: boolean;
  method?: ServerSession['method'];
  linktag?: string;
}

export interface HttpResult {
  status: number;
  body: unknown;
}

export type ServerFetch = 'alertList' | 'remoteConfig' | 'blockList' | 'alertConf' | 'notice';

export type ServerCommand =
  | { name: 'pause'; type: string; on: boolean }
  | { name: 'skip'; path: string }
  | { name: 'replay'; time: string; replayType: number }
  | { name: 'volume'; type: string; value: number }
  | { name: 'switch'; type: string; on: boolean }
  | { name: 'block'; acc: string; on: boolean };

/** 2단계 위젯의 범용 요청. base: 'site' = 서버 주소(toon.at), 'api' = 통합 API 주소 */
export interface ServerCall {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  base?: 'site' | 'api';
  path: string;
  vars?: Record<string, string | number>;
  /** 폼 전송 (기존 앱의 api.post, qs 방식) */
  form?: Record<string, unknown>;
  /** JSON 전송 (기존 앱의 api.post.json / api.put.json) */
  json?: unknown;
  /** multipart 폼 전송 (크리에이터 페이지의 위젯 설정 저장) */
  multipart?: Record<string, string>;
  /** 응답을 파일로 저장 (기본 파일 이름) */
  download?: string;
}

export type LoginResult = { ok: true } | { ok: false; error: string };

