// 위젯 API 분석 기록 (직원용) — 순수 함수.
// 개발 서버의 크리에이터 대시보드(위젯 설정 화면)를 앱 안의 창으로 열고, 그 창이 서버와 주고받는 요청을 기록한다.
// 목적: 회원의 위젯·통합 알림창 설정을 '어떤 주소로 받고 어떤 주소로 저장하는지' 알아내 위젯 설정 동기화(widgetSettings.ts)에 채운다.
// 기록 파일은 채팅·메신저로 전달되므로 비밀값을 남기지 않는다:
//  - 로그인 세션의 알림창 해시 → {hash}, 토큰(JWT) → {jwt}
//  - 그 밖에 비밀처럼 보이는 긴 무작위 문자열 → {key1}, {key2}… (같은 값은 같은 이름이라 '같은 키인지'는 알 수 있다)
//  - 쿠키·Authorization 같은 헤더는 값을 버리고 이름만 남긴다
//  - 비밀번호·토큰 이름의 폼·쿼리 값은 *** 로

/** 기록하는 주소: 투네이션 도메인만 (글꼴·광고 등 다른 사이트는 버린다) */
export function isToonaHost(hostname: string): boolean {
  return /(^|\.)(toon\.at|toona\.xyz|toonation\.co\.kr)$/i.test(hostname);
}

/** 헤더 중 값을 남겨도 되는 것 (나머지는 이름만) */
const KEEP_HEADERS = new Set(['content-type', 'accept', 'x-requested-with', 'origin', 'referer']);
/** 값을 *** 로 가리는 이름 (폼·쿼리·JSON 키) */
const SECRET_KEY = /(pass(word)?|pw|token|jwt|secret|captcha|session|cookie|auth|otp|code_verifier)/i;
/** 긴 무작위 문자열: 24자 이상, 숫자와 글자가 섞인 것 */
const RANDOM_TOKEN = /[A-Za-z0-9_-]{24,}/g;

export interface Masker {
  text(s: string): string;
  /** 이름 붙은 비밀값(해시·토큰)만 바꾼다 — 스크립트 파일처럼 긴 무작위 글자가 코드인 경우 */
  named(s: string): string;
  url(u: string): string;
  headers(h: Record<string, unknown>): Record<string, string>;
  /** 이름이 붙은 비밀값 목록 (이름 → 처음 4글자가 아닌 길이만) */
  legend(): Record<string, string>;
}

export function makeMasker(named: Record<string, string | undefined>): Masker {
  const fixed = Object.entries(named).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].length >= 6);
  // 긴 값부터 바꾼다 (짧은 값이 긴 값 안에 들어 있을 때 대비)
  fixed.sort((a, b) => b[1].length - a[1].length);
  const keys = new Map<string, string>();
  const keyOf = (v: string) => {
    let k = keys.get(v);
    if (!k) {
      k = `{key${keys.size + 1}}`;
      keys.set(v, k);
    }
    return k;
  };
  // 무작위 값: 숫자와 글자가 섞여 있고, 소문자 낱말을 _·-로 이은 이름(enabled_roulette_v2_volume 같은 설정 키)이 아닌 것
  const looksRandom = (v: string) => /\d/.test(v) && /[A-Za-z]/.test(v) && !/^[a-z]+([_-][a-z0-9]+)+$/.test(v);

  const text = (s: string): string => {
    let out = s;
    for (const [name, v] of fixed) out = out.split(v).join(`{${name}}`);
    out = out.replace(RANDOM_TOKEN, (m) => (looksRandom(m) ? keyOf(m) : m));
    // "password":"…" / password=… 같은 값
    out = out.replace(/("([^"]+)"\s*:\s*)"([^"]*)"/g, (all, pre: string, key: string) => (SECRET_KEY.test(key) ? `${pre}"***"` : all));
    out = out.replace(/([?&]([^=&\s]+)=)([^&\s"]*)/g, (all, pre: string, key: string) => (SECRET_KEY.test(decodeURIComponent(key)) ? `${pre}***` : all));
    return out;
  };

  return {
    text,
    named: (s) => fixed.reduce((out, [name, v]) => out.split(v).join(`{${name}}`), s),
    url: (u) => text(u),
    headers: (h) => {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(h)) {
        const name = k.toLowerCase();
        out[name] = KEEP_HEADERS.has(name) ? text(String(v)) : '(값 가림)';
      }
      return out;
    },
    legend: () => Object.fromEntries([...fixed.map(([n, v]) => [`{${n}}`, `${v.length}자`]), ...[...keys.entries()].map(([v, k]) => [k, `${v.length}자`])]),
  };
}

/** 응답 본문을 기록용으로 줄인다 (JSON은 그대로, 길면 자름) */
export function clip(s: string, max = 20_000): string {
  return s.length > max ? `${s.slice(0, max)}…(${s.length}자 중 ${max}자)` : s;
}

/** 주소에서 경로 모양만: /dapi/v2/configure/streamer/fetch/alertbox_conf/{hash} 처럼 비교하기 쉽게 */
export function pathShape(maskedUrl: string): string {
  try {
    const u = new URL(maskedUrl.replace(/\{(\w+)\}/g, '__$1__'));
    return `${u.host}${u.pathname}`.replace(/__(\w+)__/g, '{$1}').replace(/\/\d{5,}(?=\/|$)/g, '/{숫자}');
  } catch {
    return maskedUrl;
  }
}

export interface ProbeEntry {
  /** 기록 순서 */
  n: number;
  at: string;
  /** 이 요청을 보낸 화면 (대시보드 경로) */
  page: string;
  kind: 'request' | 'ws-send' | 'ws-recv' | 'page';
  method?: string;
  url?: string;
  shape?: string;
  status?: number;
  resourceType?: string;
  requestHeaders?: Record<string, string>;
  requestBody?: string;
  responseType?: string;
  responseBody?: string;
}

/** 분석 파일 요약: 경로 모양별로 몇 번, 어떤 방식으로 불렸는지 (사람이 먼저 훑어보는 표) */
export function summarize(entries: ProbeEntry[]): { shape: string; methods: string[]; count: number; pages: string[] }[] {
  const map = new Map<string, { methods: Set<string>; count: number; pages: Set<string> }>();
  for (const e of entries) {
    if (e.kind !== 'request' || !e.shape) continue;
    const m = map.get(e.shape) ?? { methods: new Set(), count: 0, pages: new Set() };
    if (e.method) m.methods.add(e.method);
    m.count += 1;
    m.pages.add(e.page);
    map.set(e.shape, m);
  }
  return [...map.entries()].map(([shape, v]) => ({ shape, methods: [...v.methods], count: v.count, pages: [...v.pages] }));
}
