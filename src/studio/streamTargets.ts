// 다중 송출 (함께 송출): 기본 송출(설정 › 송출) 말고 같이 보낼 곳들. 순수 함수만 (화면·엔진 모두 씀).
// 기능은 OBS 다중 송출 플러그인(obs-multi-rtmp, GPL)과 같게 맞췄다 — 코드는 옮기지 않고 기능·규칙만 참고:
// - 대상마다 따로 시작·멈춤, [모두 시작]·[모두 멈춤], 방송을 시작/기본 송출을 멈출 때 같이 시작/멈춤(syncStart·syncStop)
// - 보내는 방식: RTMP(S) · SRT/RIST · WebRTC(WHIP)
// - 화질: 기본 송출과 같게(가로 화면이면 압축을 같이 써서 컴퓨터 부담이 늘지 않음) / 따로 정하기(인코더·비트레이트)
// - 소리: 비트레이트
// - 켜짐(enabled)을 끄면 [모두 시작]·같이 시작에서 빠진다 (설정은 그대로)
// 스트림 키는 저장하지 않는다 (입력한 키는 메모리에만, 기억하기를 켜면 메인 프로세스가 대상마다 암호화해 저장 → electron/streamKey.ts).
// 세로 화면 대상은 가로/세로 모드가 켜져 있어야 보낸다 (세로 화면을 그 모드에서만 만든다).
import type { StreamTargetStart } from './engineSpec';

export type TargetProtocol = 'rtmp' | 'srt' | 'whip';
export type TargetEncoder = 'auto' | 'qsv' | 'nvenc' | 'amf' | 'x264';

export interface StreamTarget {
  id: string;
  /** 보기용 이름 (예: 치지직, 세로 쇼츠) */
  name: string;
  /** 보내는 방식: RTMP(S) / SRT·RIST / WebRTC(WHIP) */
  protocol: TargetProtocol;
  server: string;
  /** 연결한 치어 계정으로 보냄: 서버 주소·키는 시작할 때 메인 프로세스가 받는다. keySaved는 '연결됨'을 뜻한다 (chearLink.ts) */
  chear?: boolean;
  /** 보낼 화면 */
  canvas: 'horizontal' | 'vertical';
  /** 끄면 [모두 시작]·같이 시작에서 빠진다 (설정은 그대로) */
  enabled: boolean;
  /** [라이브 하기]로 방송을 시작할 때 같이 시작 */
  syncStart: boolean;
  /** 기본 송출이 멈추면 같이 멈춤 ([방송 종료]는 언제나 모두 멈춤) */
  syncStop: boolean;
  /** 화질: same = 기본 송출과 같게, custom = 아래 인코더·비트레이트 */
  video: { mode: 'same' | 'custom'; encoder: TargetEncoder; bitrate: number };
  /** 소리 비트레이트(kbps) */
  audioBitrate: number;
  /** 이 PC에 기억해 둔 키가 있음 (켤 때 메인 프로세스에 묻는다, 저장하지 않음) */
  keySaved: boolean;
}

export const MAX_TARGETS = 10;
export const AUDIO_BITRATES = [96, 128, 160, 192, 256, 320] as const;
export const PROTOCOL_LABEL: Record<TargetProtocol, string> = { rtmp: 'RTMP', srt: 'SRT / RIST', whip: 'WebRTC (WHIP)' };
const ENCODERS: TargetEncoder[] = ['auto', 'qsv', 'nvenc', 'amf', 'x264'];

/** 새 대상 기본값 */
export function newTarget(id: string, canvas: StreamTarget['canvas']): StreamTarget {
  return { id, name: '', protocol: 'rtmp', server: '', canvas, enabled: true, syncStart: true, syncStop: false, video: { mode: 'same', encoder: 'auto', bitrate: 6000 }, audioBitrate: 160, keySaved: false };
}

const clampInt = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);

/** 저장된 값 다듬기: 이상한 값은 버리고 최대 10개, id는 파일 이름에 쓰므로 글자·숫자만. 예전(0.5.x) 대상은 같이 시작·화질 같게로 옮긴다 */
export function normalizeTargets(v: unknown): StreamTarget[] {
  if (!Array.isArray(v)) return [];
  const out: StreamTarget[] = [];
  for (const x of v) {
    if (!x || typeof x !== 'object') continue;
    const t = x as Partial<StreamTarget> & { video?: Partial<StreamTarget['video']> };
    if (typeof t.id !== 'string' || !/^[a-z0-9-]{1,40}$/i.test(t.id) || out.some((o) => o.id === t.id)) continue;
    const d = newTarget(t.id, t.canvas === 'vertical' ? 'vertical' : 'horizontal');
    const vid: Partial<StreamTarget['video']> = t.video && typeof t.video === 'object' ? t.video : {};
    out.push({
      ...d,
      name: typeof t.name === 'string' ? t.name.slice(0, 40) : '',
      protocol: t.protocol === 'srt' || t.protocol === 'whip' ? t.protocol : 'rtmp',
      ...(t.chear === true ? { chear: true } : {}),
      server: typeof t.server === 'string' ? t.server.trim().slice(0, 500) : '',
      enabled: t.enabled !== false,
      syncStart: t.syncStart !== false,
      syncStop: t.syncStop === true,
      video: { mode: vid.mode === 'custom' ? 'custom' : 'same', encoder: ENCODERS.includes(vid.encoder as TargetEncoder) ? (vid.encoder as TargetEncoder) : 'auto', bitrate: clampInt(vid.bitrate, 500, 50000, 6000) },
      audioBitrate: (AUDIO_BITRATES as readonly number[]).includes(t.audioBitrate as number) ? (t.audioBitrate as number) : 160,
      keySaved: false,
    });
    if (out.length >= MAX_TARGETS) break;
  }
  return out;
}

/** 이 대상을 부르는 이름 (비어 있으면 번호) */
export const targetLabel = (t: StreamTarget, i: number) => t.name.trim() || `함께 송출 ${i + 1}`;

export const isRtmpUrl = (url: string) => /^rtmps?:\/\/[^\s/]+/i.test(url.trim());

/** 방식에 맞는 주소인지. 틀리면 고치는 법 문구 */
export function serverProblem(protocol: TargetProtocol, url: string): string | null {
  const u = url.trim();
  if (!u) return '서버 주소가 비어 있어요';
  if (protocol === 'rtmp') return isRtmpUrl(u) ? null : '서버 주소가 rtmp://로 시작하지 않아요';
  if (protocol === 'srt') return /^(srt|rist):\/\/[^\s/]+/i.test(u) ? null : '서버 주소가 srt:// 또는 rist://로 시작하지 않아요';
  return /^https?:\/\/[^\s/]+/i.test(u) ? null : 'WHIP 주소가 https://로 시작하지 않아요';
}

/** 키 칸 이름: RTMP는 스트림 키, SRT는 스트림 ID, WHIP은 Bearer 토큰 */
export const KEY_LABEL: Record<TargetProtocol, string> = { rtmp: '스트림 키', srt: '스트림 ID (없으면 비워 두기)', whip: 'Bearer 토큰 (없으면 비워 두기)' };
/** 키가 꼭 있어야 하는지 (SRT·WHIP은 주소만으로 되는 서버가 많다) */
export const keyRequired = (p: TargetProtocol) => p === 'rtmp';
/** 기억하기·키 확인에 쓰는 최소 길이 */
export const minKeyLength = (p: TargetProtocol) => (p === 'rtmp' ? 8 : 1);

/** 주소에 비밀번호(passphrase 등)가 들어 있으면 주소는 이 PC에 그냥 저장되니 알린다 */
export const serverHasSecret = (url: string) => /[?&](passphrase|password|secret|token)=/i.test(url);

/** 대상 하나를 엔진에 보낼 값으로. 보낼 수 없으면 이유 */
export function planTarget(t: StreamTarget, i: number, keys: Record<string, string>, dual: boolean): { start: StreamTargetStart } | { reason: string; name: string } {
  const name = targetLabel(t, i);
  const key = (keys[t.id] ?? '').trim();
  if (t.chear && !t.keySaved) return { name, reason: '치어 계정이 연결되지 않았어요' };
  const bad = t.chear ? null : serverProblem(t.protocol, t.server);
  if (bad) return { name, reason: bad };
  if (keyRequired(t.protocol) && key.length < minKeyLength(t.protocol) && !t.keySaved) return { name, reason: '스트림 키가 없어요' };
  if (t.canvas === 'vertical' && !dual) return { name, reason: '세로 화면은 가로/세로 모드에서만 보내요' };
  return {
    start: { id: t.id, name, ...(t.chear ? { chear: true } : {}), protocol: t.protocol, server: t.server.trim(), key, canvas: t.canvas, syncStop: t.syncStop, video: t.video.mode === 'custom' ? { encoder: t.video.encoder, bitrate: t.video.bitrate } : null, audioBitrate: t.audioBitrate },
  };
}

/**
 * 보낼 대상 고르기.
 * keys: 이번 실행에 입력한 키 (대상 id → 키). 키가 없어도 기억해 둔 키가 있으면 메인 프로세스가 채운다.
 * which: sync = [라이브 하기]로 같이 시작할 것(켜짐 + 같이 시작), all = [모두 시작](켜짐), 또는 대상 id 목록(켜짐과 관계없이 그 대상만)
 */
export function planTargets(targets: StreamTarget[], keys: Record<string, string>, dual: boolean, which: 'sync' | 'all' | string[] = 'sync') {
  const start: StreamTargetStart[] = [];
  const skipped: { name: string; reason: string }[] = [];
  targets.forEach((t, i) => {
    if (Array.isArray(which) ? !which.includes(t.id) : !t.enabled || (which === 'sync' && !t.syncStart)) return;
    const r = planTarget(t, i, keys, dual);
    if ('start' in r) start.push(r.start);
    else skipped.push(r);
  });
  return { start, skipped };
}

/** 순서 바꾸기 (위로 -1 / 아래로 +1) */
export function moveTarget(targets: StreamTarget[], id: string, dir: -1 | 1): StreamTarget[] {
  const i = targets.findIndex((t) => t.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= targets.length) return targets;
  const next = [...targets];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

// ------------------------------------------------------------------ 내보내기 · 가져오기 (키는 넣지 않는다)

const EXPORT_KIND = 'toona-studio/stream-targets';

/** 설정 파일로 내보내기: 스트림 키·기억 표시는 넣지 않는다 (보안) */
export function exportTargets(targets: StreamTarget[]): string {
  return JSON.stringify({ kind: EXPORT_KIND, version: 1, targets: targets.map(({ keySaved: _k, ...t }) => t) }, null, 2);
}

/** 설정 파일 읽기: 새 id를 붙여 지금 목록 뒤에 더할 대상들. 파일이 아니면 null */
export function importTargets(text: string, newId: () => string): StreamTarget[] | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const list = data && typeof data === 'object' && (data as { kind?: unknown }).kind === EXPORT_KIND ? (data as { targets?: unknown }).targets : null;
  if (!Array.isArray(list)) return null;
  return normalizeTargets(list.map((x) => (x && typeof x === 'object' ? { ...x, id: newId() } : x)));
}

/**
 * 방송 시작 전 검사 (프리즘 라이브의 시작 전 검사를 우리 구조에 맞게, docs/studio/프리즘라이브-분석.md §2).
 * - block: 이것이 있으면 방송을 시작하지 않는다
 * - warnings: 시작은 되지만 알려 줄 것
 * 해상도 상한(1080p) 검사는 넣지 않는다: 우리 송출 화질은 가로 1920×1080 · 세로 1080×1920이 최대다.
 */
export function goLiveCheck(start: Pick<StreamTargetStart, 'canvas' | 'video' | 'protocol'>[], o: { dual: boolean; bitrate: number; encoder: string }) {
  let block: string | null = null;
  const warnings: string[] = [];
  // 가로/세로 모드인데 세로로 보낼 곳이 없으면 세로 화면을 헛되이 만든다 → 막고 고치는 법을 알려 준다
  if (o.dual && !start.some((t) => t.canvas === 'vertical'))
    block = '가로/세로 모드가 켜져 있지만 세로 화면을 보낼 곳이 없어요. 설정 › 송출 › 함께 송출에 [세로] 대상을 넣거나, 가로로만 보내려면 가로/세로 모드를 꺼 주세요.';
  const outputs = 1 + start.length;
  if (outputs > 1) {
    // 가로 화면 + 화질 같게인 대상은 기본 송출의 압축을 같이 쓴다 → 따로 압축하는 곳만 센다
    const encodes = 1 + start.filter((t) => !sharesMainEncoder(t)).length;
    const softEncodes = (o.encoder === 'x264' ? 1 : 0) + start.filter((t) => !sharesMainEncoder(t) && (t.video ? t.video.encoder === 'x264' : o.encoder === 'x264')).length;
    if (softEncodes > 0 && encodes > 1) warnings.push(`소프트웨어 인코더로 ${encodes}번 따로 압축하면 컴퓨터가 많이 바빠져요. 하드웨어 인코더를 쓰거나, 함께 송출 화질을 [기본 송출과 같게]로 두세요.`);
    const kbps = o.bitrate + start.reduce((n, t) => n + (t.video ? t.video.bitrate : o.bitrate), 0);
    const mbps = Math.round(kbps / 100) / 10;
    if (mbps > UPLOAD_WARN_MBPS) warnings.push(`${outputs}곳에 보내면 인터넷으로 올리는 양이 모두 약 ${mbps}Mbps예요. 인터넷 올리기 속도가 이보다 넉넉한지 확인해 주세요.`);
  }
  return { block, warnings };
}

/** 기본 송출 압축을 같이 쓰는 대상: 가로 화면 + 화질 같게 (WHIP는 소리를 Opus로 따로 압축해야 해서 빼고) */
export const sharesMainEncoder = (t: Pick<StreamTargetStart, 'canvas' | 'video' | 'protocol'>) => t.canvas === 'horizontal' && !t.video && t.protocol !== 'whip';

/** 올리는 양 합계가 이보다 크면 알린다 (Mbps) */
export const UPLOAD_WARN_MBPS = 20;
