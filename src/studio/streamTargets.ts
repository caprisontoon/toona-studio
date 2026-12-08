// 함께 송출 (동시 송출): 기본 송출(설정 › 송출) 말고 같이 보낼 곳들. 순수 함수만 (화면·엔진 모두 씀).
// - 대상마다 서버 주소·화면(가로 / 세로)·켜짐을 저장한다. 스트림 키는 저장하지 않는다
//   (입력한 키는 메모리에만, 기억하기를 켜면 메인 프로세스가 대상마다 암호화해 저장 → electron/streamKey.ts).
// - 세로 화면 대상은 가로/세로 모드가 켜져 있어야 보낸다 (세로 화면을 그 모드에서만 만든다).
import type { StreamTargetStart } from './engineSpec';

export interface StreamTarget {
  id: string;
  /** 보기용 이름 (예: 치지직, 세로 쇼츠) */
  name: string;
  server: string;
  /** 보낼 화면 */
  canvas: 'horizontal' | 'vertical';
  enabled: boolean;
  /** 이 PC에 기억해 둔 키가 있음 (켤 때 메인 프로세스에 묻는다, 저장하지 않음) */
  keySaved: boolean;
}

export const MAX_TARGETS = 4;

/** 저장된 값 다듬기: 이상한 값은 버리고 최대 4개, id는 파일 이름에 쓰므로 글자·숫자만 */
export function normalizeTargets(v: unknown): StreamTarget[] {
  if (!Array.isArray(v)) return [];
  const out: StreamTarget[] = [];
  for (const x of v) {
    if (!x || typeof x !== 'object') continue;
    const t = x as Partial<StreamTarget>;
    if (typeof t.id !== 'string' || !/^[a-z0-9-]{1,40}$/i.test(t.id) || out.some((o) => o.id === t.id)) continue;
    out.push({
      id: t.id,
      name: typeof t.name === 'string' ? t.name.slice(0, 40) : '',
      server: typeof t.server === 'string' ? t.server.trim().slice(0, 300) : '',
      canvas: t.canvas === 'vertical' ? 'vertical' : 'horizontal',
      enabled: t.enabled !== false,
      keySaved: false,
    });
    if (out.length >= MAX_TARGETS) break;
  }
  return out;
}

/** 이 대상을 부르는 이름 (비어 있으면 번호) */
export const targetLabel = (t: StreamTarget, i: number) => t.name.trim() || `함께 송출 ${i + 1}`;

export const isRtmpUrl = (url: string) => /^rtmps?:\/\/[^\s/]+/i.test(url.trim());

/**
 * 방송 시작 때 보낼 대상 고르기.
 * keys: 이번 실행에 입력한 키 (대상 id → 키). 키가 없어도 기억해 둔 키가 있으면 메인 프로세스가 채운다.
 */
export function planTargets(targets: StreamTarget[], keys: Record<string, string>, dual: boolean) {
  const start: StreamTargetStart[] = [];
  const skipped: { name: string; reason: string }[] = [];
  targets.forEach((t, i) => {
    if (!t.enabled) return;
    const name = targetLabel(t, i);
    const key = (keys[t.id] ?? '').trim();
    if (!isRtmpUrl(t.server)) return skipped.push({ name, reason: '서버 주소가 rtmp://로 시작하지 않아요' });
    if (key.length < 8 && !t.keySaved) return skipped.push({ name, reason: '스트림 키가 없어요' });
    if (t.canvas === 'vertical' && !dual) return skipped.push({ name, reason: '세로 화면은 가로/세로 모드에서만 보내요' });
    start.push({ id: t.id, name, server: t.server.trim(), key, canvas: t.canvas });
  });
  return { start, skipped };
}

/**
 * 방송 시작 전 검사 (프리즘 라이브의 시작 전 검사를 우리 구조에 맞게, docs/studio/프리즘라이브-분석.md §2).
 * - block: 이것이 있으면 방송을 시작하지 않는다
 * - warnings: 시작은 되지만 알려 줄 것
 * 해상도 상한(1080p) 검사는 넣지 않는다: 우리 송출 화질은 가로 1920×1080 · 세로 1080×1920이 최대다.
 */
export function goLiveCheck(start: Pick<StreamTargetStart, 'canvas'>[], o: { dual: boolean; bitrate: number; encoder: string }) {
  let block: string | null = null;
  const warnings: string[] = [];
  // 가로/세로 모드인데 세로로 보낼 곳이 없으면 세로 화면을 헛되이 만든다 → 막고 고치는 법을 알려 준다
  if (o.dual && !start.some((t) => t.canvas === 'vertical'))
    block = '가로/세로 모드가 켜져 있지만 세로 화면을 보낼 곳이 없어요. 설정 › 송출 › 함께 송출에 [세로] 대상을 넣거나, 가로로만 보내려면 가로/세로 모드를 꺼 주세요.';
  // 우리는 보낼 곳마다 따로 압축해서 따로 올린다 → 압축 부담과 올리는 양이 곳 수만큼 늘어난다
  const outputs = 1 + start.length;
  if (outputs > 1) {
    if (o.encoder === 'x264') warnings.push(`소프트웨어 인코더로 ${outputs}곳에 보내면 컴퓨터가 많이 바빠져요. 하드웨어 인코더를 쓰거나 [자동 최적화]를 해 보세요.`);
    const mbps = Math.round((o.bitrate * outputs) / 100) / 10;
    if (mbps > UPLOAD_WARN_MBPS) warnings.push(`${outputs}곳에 보내면 인터넷으로 올리는 양이 모두 약 ${mbps}Mbps예요. 인터넷 올리기 속도가 이보다 넉넉한지 확인해 주세요.`);
  }
  return { block, warnings };
}

/** 올리는 양 합계가 이보다 크면 알린다 (Mbps) */
export const UPLOAD_WARN_MBPS = 20;
