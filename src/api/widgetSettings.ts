// 위젯·통합 알림창 설정을 투네이션 계정과 주고받는 규칙 (순수 함수, 단위 시험 있음).
// 투나 스튜디오의 가장 큰 장점: 투네이션 회원이 크리에이터 페이지에서 만든 위젯 설정을 그대로 가져와
// 위젯 주소(URL) 등록 없이 쓰고, 설정도 스튜디오 안에서 바꾸면 계정에 저장된다.
//
// [서버 연결] 실서버: 위젯 종류별 '설정 받기'·'설정 저장' 주소와 값 이름 — 지금은 비어 있다(개발 서버 분석 전).
//   비어 있는 위젯은 지금처럼 이 PC에만 저장한다. 채우는 방법: 설정 > 투네이션 연동 > [위젯 API 분석 창 열기]로 만든
//   기록 파일에서 대시보드가 부르는 주소를 찾아 WIDGET_API에 넣는다 (docs/server/위젯설정-동기화.md).
// 주소는 서버 주소(개발 dev.toon.at / 운영 toon.at)를 붙이지 않은 경로만 쓴다 → 실서버로 옮길 때 서버 주소만 바꾸면 된다.
import type { WidgetKind, WidgetOptions } from '../studio/store';
import type { ServerCall } from './toonaServer';

export interface WidgetApi {
  /** 설정 받기. 경로의 {hash}는 메인 프로세스가 로그인 세션의 해시로 채운다 */
  load: Pick<ServerCall, 'method' | 'base' | 'path'> & { form?: Record<string, unknown> };
  /** 설정 저장 */
  save: Pick<ServerCall, 'method' | 'base' | 'path'> & { format: 'form' | 'json' };
  /** 서버 응답 → 스튜디오 설정 (아는 값만. 응답 모양이 다르면 null) */
  fromServer(res: unknown): Partial<WidgetOptions> | null;
  /** 스튜디오 설정 → 서버로 보낼 본문. raw = 마지막으로 받은 서버 원본 (스튜디오가 모르는 값을 지우지 않게 그대로 실어 보낸다) */
  toServer(opts: WidgetOptions, raw: unknown): Record<string, unknown>;
  /** 저장 응답이 성공인지 (HTTP 2xx 말고도 본문에 결과 코드가 있는 경우) */
  saved?(res: unknown): boolean;
}

/** 위젯 종류별 서버 규칙. 분석이 끝난 위젯부터 채운다 */
export const WIDGET_API: Partial<Record<WidgetKind, WidgetApi>> = {};

export const hasServerApi = (kind: WidgetKind, apis: Partial<Record<WidgetKind, WidgetApi>> = WIDGET_API) => !!apis[kind];

// ------------------------------------------------------------------ 값 이름 표로 fromServer·toServer 만들기

export interface FieldRule {
  /** 스튜디오 설정 이름 (catalog.ts의 설정 칸 key) */
  local: string;
  /** 서버 값 위치 (점으로 구분: 'data.alertbox.font_size') */
  server: string;
  /** 서버 값 → 스튜디오 값 (없으면 그대로) */
  read?: (v: unknown) => string | number | boolean | undefined;
  /** 스튜디오 값 → 서버 값 (없으면 그대로) */
  write?: (v: string | number | boolean) => unknown;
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

/**
 * 값 이름 표로 받기·보내기 함수를 만든다.
 * - root: 응답에서 설정이 들어 있는 위치 ('data' 등). 보낼 때는 이 위치 안쪽 모양으로 보낸다
 * - 받을 때 서버에 없는 값은 스튜디오 값을 건드리지 않는다
 */
export function byFields(rules: FieldRule[], root = ''): Pick<WidgetApi, 'fromServer' | 'toServer'> {
  const inner = (res: unknown) => (root ? getPath(res, root) : res);
  return {
    fromServer(res) {
      const src = inner(res);
      if (!src || typeof src !== 'object') return null;
      const out: Partial<WidgetOptions> = {};
      for (const r of rules) {
        const raw = getPath(src, r.server);
        if (raw === undefined || raw === null) continue;
        const v = r.read ? r.read(raw) : asPrimitive(raw);
        if (v !== undefined) out[r.local] = v;
      }
      return out;
    },
    toServer(opts, raw) {
      const base = inner(raw);
      let body: Record<string, unknown> = base && typeof base === 'object' ? { ...(base as Record<string, unknown>) } : {};
      for (const r of rules) {
        const v = opts[r.local];
        if (v === undefined) continue;
        body = setPath(body, r.server, r.write ? r.write(v) : v);
      }
      return body;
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
