// 위젯·통합 알림창 설정을 투네이션 계정과 주고받는 규칙 (순수 함수, 단위 시험 있음).
// 투나 스튜디오의 가장 큰 장점: 투네이션 회원이 크리에이터 페이지에서 만든 위젯 설정을 그대로 가져와
// 위젯 주소(URL) 등록 없이 쓰고, 설정도 스튜디오 안에서 바꾸면 계정에 저장된다.
// 이 파일은 틀(규칙 모양·값 이름 표), 위젯별 주소와 짝은 widgetApis.ts에 있다 (docs/server/위젯설정-동기화.md).
// 주소는 서버 주소(개발 dev.toon.at / 운영 toon.at)를 붙이지 않은 경로만 쓴다 → 실서버로 옮길 때 서버 주소만 바꾸면 된다.
import type { WidgetOptions } from '../studio/store';
import { isProductionHost, type ServerCall } from './toonaServer';

/** 서버 설정 원본 (크리에이터 페이지가 conf라고 부르는 것) */
export type Conf = Record<string, unknown>;
type Value = string | number | boolean;

/** 통합 알림창의 텍스트 후원 프리셋 한 줄 (고르기 목록용) */
export interface AlertPreset {
  /** 서버 이름 (item1, item2 …) */
  id: string;
  no: number;
  /** 적용 금액. exact면 딱 그 금액일 때만, 아니면 그 금액 이상 */
  min: number;
  exact: boolean;
  on: boolean;
}

export interface WidgetApi {
  /** 프리셋이 여러 개인 위젯: 목록 읽기 · 고른 프리셋을 고치는 규칙 */
  presets?(conf: Conf): AlertPreset[];
  forPreset?(id: string): WidgetApi;
  /** 설정 받기. 경로의 {hash}는 메인 프로세스가 로그인 세션의 해시로 채운다 */
  load: Pick<ServerCall, 'method' | 'base' | 'path'>;
  /** 설정 저장. data = 폼의 data 칸에 JSON 하나, fields = 값마다 폼 칸 하나 (둘 다 multipart), json = JSON 본문 */
  save: Pick<ServerCall, 'method' | 'base' | 'path'> & { format: 'data' | 'fields' | 'json' };
  /** 저장 주소를 채우는 데 필요한 것을 저장 직전에 받는다 (통합 알림창의 프리셋 그룹) */
  context?: Pick<ServerCall, 'method' | 'base' | 'path'>;
  /** context 응답 → 저장 주소의 {이름} 값 (못 찾으면 null = 저장하지 않음) */
  saveVars?(context: unknown): Record<string, string | number> | null;
  /** 서버 응답 → 온전한 서버 설정 (빠진 값은 기본값으로). 모양이 다르면 null */
  parse(res: unknown): Conf | null;
  /** 계정과 짝이 있는 스튜디오 설정 이름 (나머지 칸은 이 PC에만 저장) */
  keys: string[];
  /** 서버 설정 → 스튜디오 설정 (아는 값만) */
  fromServer(conf: Conf): Partial<WidgetOptions>;
  /** 서버 설정 위에 스튜디오에서 바꾼 칸(changed)만 덮는다. skipped = 서버에 짝이 되는 값이 없어 못 보낸 칸 */
  toServer(opts: WidgetOptions, conf: Conf, changed: string[]): { conf: Conf; skipped: string[] };
  /** 보내기 직전 모양 다듬기 */
  encode?(conf: Conf): Conf;
  /** 저장 응답이 성공인지 (HTTP 200이어도 본문에 error가 올 수 있다) */
  saved?(res: unknown): boolean;
}

/** 저장 요청 만들기 */
export function saveCall(api: WidgetApi, conf: Conf, vars?: Record<string, string | number>): ServerCall {
  const body = api.encode ? api.encode(conf) : conf;
  const { format, ...to } = api.save;
  if (format === 'json') return { ...to, vars, json: body };
  const multipart = format === 'data' ? { data: JSON.stringify(body) } : Object.fromEntries(Object.entries(body).map(([k, v]) => [k, String(v ?? '')]));
  return { ...to, vars, multipart };
}

/**
 * 이 서버에 위젯 설정을 저장해도 되는지. 저장 규칙은 개발 서버에서만 확인했으므로 운영 서버(toon.at)에서는 받기만 한다
 * (잘못 저장하면 실제 방송 화면이 바뀐다). 개발 서버 확인이 끝나면 늘 true를 돌려주게 바꾼다.
 */
export const canSaveTo = (host: string): boolean => !isProductionHost(host);

// ------------------------------------------------------------------ 값 이름 표로 fromServer·toServer 만들기

export interface FieldRule {
  /** 스튜디오 설정 이름 (catalog.ts의 설정 칸 key) */
  local: string;
  /** 서버 값 위치 (점으로 구분: 'donation.tts.activated') */
  server?: string;
  /** 서버 값 → 스튜디오 값 (없으면 그대로). undefined = 스튜디오에 없는 값이라 받지 않음 */
  read?: (v: unknown) => Value | undefined;
  /** 스튜디오 값 → 서버 값 (없으면 그대로). undefined = 서버에 없는 값이라 보내지 않음 */
  write?: (v: Value) => unknown;
  /** 서버 값 하나와 짝이 안 되는 칸: 서버 설정 전체를 보고 읽고 쓴다 (server·read·write 대신) */
  from?: (conf: Conf) => Value | undefined;
  to?: (v: Value, conf: Conf) => Conf | undefined;
}

export function getPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), obj);
}

export function setPath(obj: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
  const keys = path.split('.');
  const root: Record<string, unknown> = { ...obj };
  let cur = root;
  keys.forEach((k, i) => {
    if (i === keys.length - 1) {
      cur[k] = value;
      return;
    }
    const next = cur[k];
    cur[k] = next && typeof next === 'object' && !Array.isArray(next) ? { ...(next as Record<string, unknown>) } : {};
    cur = cur[k] as Record<string, unknown>;
  });
  return root;
}

const asPrimitive = (v: unknown): string | number | boolean | undefined => (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : undefined);

const readRule = (r: FieldRule, conf: Conf): Value | undefined => {
  if (r.from) return r.from(conf);
  const raw = r.server ? getPath(conf, r.server) : undefined;
  if (raw === undefined || raw === null) return undefined;
  return r.read ? r.read(raw) : asPrimitive(raw);
};
const writeRule = (r: FieldRule, v: Value, conf: Conf): Conf | undefined => {
  if (r.to) return r.to(v, conf);
  const out = r.write ? r.write(v) : v;
  return r.server && out !== undefined ? setPath(conf, r.server, out) : undefined;
};

/**
 * 값 이름 표로 받기·보내기 함수를 만든다.
 * - 받을 때 서버에 없는 값은 스튜디오 값을 건드리지 않는다
 * - 보낼 때 바꾼 칸만 덮는다 → 스튜디오가 모르는 값, 대강만 옮긴 값(속도·효과)이 엉뚱하게 바뀌지 않는다
 */
export function byFields(rules: FieldRule[]): Pick<WidgetApi, 'keys' | 'fromServer' | 'toServer'> {
  return {
    keys: rules.map((r) => r.local),
    fromServer(conf) {
      const out: Partial<WidgetOptions> = {};
      for (const r of rules) {
        const v = readRule(r, conf);
        if (v !== undefined) out[r.local] = v;
      }
      return out;
    },
    toServer(opts, conf, changed) {
      const skipped: string[] = [];
      let body = conf;
      for (const r of rules) {
        const v = opts[r.local];
        if (v === undefined || !changed.includes(r.local)) continue;
        const next = writeRule(r, v, body);
        if (next) body = next;
        else skipped.push(r.local);
      }
      return { conf: body, skipped };
    },
  };
}

// ------------------------------------------------------------------ 크리에이터 페이지(웹에서 관리) 주소

/** 운영 크리에이터 페이지 기준 주소 (catalog.ts의 web) → 지금 연결한 서버 주소로 바꾼다 (개발 서버면 dev.toon.at) */
export function webUrlFor(prodUrl: string, host: string | undefined): string {
  if (!host) return prodUrl;
  try {
    const u = new URL(prodUrl);
    const h = new URL(host);
    if (!/(^|\.)toon\.at$/.test(u.hostname)) return prodUrl;
    return `${h.origin}${u.pathname}${u.search}`;
  } catch {
    return prodUrl;
  }
}
