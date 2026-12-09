// 화면 언어 (설정 › 일반 › 언어): 한국어 · English · 日本語 · 繁體中文 · 简体中文.
// 화면 문구는 코드에 한국어로 적고, 화면에 그리는 순간(JSX를 만들 때, ./jsx-runtime.ts) 고른 언어로 바꾼다.
// - 번역표: locales/<언어>.json — 한국어 문구 → 번역. '{0}'이 든 키는 무늬(템플릿 문자열·JSX 글자+값)라 실제 값과 맞춰 본다
// - 번역표에 없는 문구는 한국어 그대로 보인다 (사용자가 입력한 장면 이름·후원 메시지 등)
// - 번역표 만들기: scripts/i18n-extract.cjs 로 문구를 모은 뒤 번역해서 locales에 넣는다
import { LANGUAGES, isLang, type Lang } from './lang';

export { LANGUAGES, isLang, type Lang };

const LOADERS = import.meta.glob<Record<string, string>>('./locales/*.json', { import: 'default' });

interface Pattern {
  re: RegExp;
  /** 정규식 묶음 순서 → 자리표시 번호 */
  slots: number[];
  out: string;
  /** 글자 길이 (긴 무늬부터 맞춰 본다) */
  weight: number;
}

let lang: Lang = 'ko';
let exact = new Map<string, string>();
let patterns: Pattern[] = [];
let cache = new Map<string, string>();
const HAN = /[가-힣]/;
/** 나눠 볼 구분 기호 (나눈 기호도 남긴다) */
const SEPARATORS = /(\s*[·/›>|:]\s*|\s*[()]\s*)/;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(key: string, out: string): Pattern {
  const slots: number[] = [];
  const parts = key.split(/\{(\d+)\}/);
  let src = '^';
  parts.forEach((p, i) => {
    if (i % 2) {
      slots.push(Number(p));
      src += '([\\s\\S]*?)';
    } else src += esc(p).replace(/ /g, '\\s+');
  });
  return { re: new RegExp(src + '$'), slots, out, weight: key.replace(/\{\d+\}/g, '').length };
}

let loadSeq = 0;
/** 언어 바꾸기: 번역표를 불러온 뒤에 바꾼다 (한국어는 표가 없다). 빨리 여러 번 바꾸면 마지막 것만 반영한다 */
export async function loadLanguage(next: Lang): Promise<void> {
  const seq = ++loadSeq;
  const map = next === 'ko' ? {} : await (LOADERS[`./locales/${next}.json`]?.() ?? Promise.resolve({}));
  if (seq !== loadSeq) return;
  exact = new Map();
  const pats: Pattern[] = [];
  for (const [k, v] of Object.entries(map)) {
    if (/\{\d+\}/.test(k)) pats.push(compile(k, v));
    else exact.set(k, v);
  }
  patterns = pats.sort((a, b) => b.weight - a.weight);
  cache = new Map();
  lang = next;
  if (typeof document !== 'undefined') document.documentElement.lang = next;
}

export const currentLang = () => lang;
export const translating = () => lang !== 'ko';

/** 문구 하나 번역 (앞뒤 빈칸은 그대로 둔다). depth: 무늬에 들어간 값도 한 번 더 번역 */
export function tr(text: string, depth = 0): string {
  if (lang === 'ko' || !HAN.test(text)) return text;
  // 안쪽(값) 번역은 덜 번역된 결과라 기억하지 않는다 (같은 글자를 바깥에서 부르면 다시 번역)
  const hit = depth === 0 ? cache.get(text) : undefined;
  if (hit !== undefined) return hit;
  const lead = text.match(/^\s*/)![0];
  const tail = text.slice(lead.length).match(/\s*$/)![0];
  const core = text.slice(lead.length, text.length - tail.length).replace(/\s+/g, ' ');
  let res = exact.get(core);
  if (res === undefined) {
    for (const p of patterns) {
      const m = p.re.exec(core);
      if (!m) continue;
      const vals: Record<number, string> = {};
      p.slots.forEach((n, i) => (vals[n] = depth < 1 ? tr(m[i + 1], depth + 1) : m[i + 1]));
      res = p.out.replace(/\{(\d+)\}/g, (_, n) => vals[Number(n)] ?? '');
      break;
    }
  }
  // 통째로도 무늬로도 없으면 구분 기호(· / › > : 괄호)로 나눠 조각마다 번역 (예: "페이드 (300ms)")
  if (res === undefined && depth < 1) {
    const parts = core.split(SEPARATORS);
    if (parts.length > 1) {
      let changed = false;
      const joined = parts.map((p) => {
        const t = HAN.test(p) ? tr(p, depth + 1) : p;
        if (t !== p) changed = true;
        return t;
      });
      if (changed) res = joined.join('');
    }
  }
  const out = res === undefined ? text : lead + res + tail;
  if (depth === 0) {
    if (cache.size > 5000) cache.clear();
    cache.set(text, out);
  }
  return out;
}

/** 시험용: 번역표 바로 넣기 */
export function setDictionaryForTest(next: Lang, map: Record<string, string>) {
  exact = new Map();
  const pats: Pattern[] = [];
  for (const [k, v] of Object.entries(map)) (/\{\d+\}/.test(k) ? pats.push(compile(k, v)) : exact.set(k, v));
  patterns = pats.sort((a, b) => b.weight - a.weight);
  cache = new Map();
  lang = next;
}
