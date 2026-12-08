// 오류 기록: 프로그램이 꺼지거나 화면이 멈춘 이유를 파일로 남긴다 (설정 › 프로그램 정보 › [오류 기록 폴더 열기]).
// - 위치: <사용자 데이터>/logs/studio-YYYY-MM-DD.log (14일 지난 파일은 지운다, 하루 5MB까지)
// - 비밀값(스트림 키·알림창 해시·세션 토큰)이 섞여 들어오지 않게 길게 이어진 영문·숫자 덩어리는 가려서 적는다.
import fs from 'node:fs';
import path from 'node:path';

const KEEP_DAYS = 14;
const MAX_BYTES = 5 * 1024 * 1024;

let dir = '';

/** 비밀값처럼 보이는 것 가리기: 20자 넘게 이어진 영문·숫자·-_ 덩어리, key=·token= 뒤의 값 */
export function maskLog(text: string) {
  return text
    .replace(/((?:key|token|hash|jwt|secret|password|auth)[^=:\s]*\s*[=:]\s*)[^\s&"',]+/gi, '$1***')
    .replace(/[A-Za-z0-9_-]{20,}/g, (m) => (/^[a-z_-]+$/i.test(m) ? m : '***'));
}

export function initAppLog(logDir: string) {
  dir = logDir;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const limit = Date.now() - KEEP_DAYS * 86_400_000;
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (/^studio-.*\.log$/.test(f) && fs.statSync(p).mtimeMs < limit) fs.unlinkSync(p);
    }
  } catch {
    /* 기록을 못 남겨도 프로그램은 계속 */
  }
}

export function logDir() {
  return dir;
}

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return { day: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` };
}

function text(v: unknown): string {
  if (v instanceof Error) return `${v.name}: ${v.message}${v.stack ? `\n${v.stack.split('\n').slice(1, 8).join('\n')}` : ''}`;
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/** 한 줄 남기기 (level: info · warn · error) */
export function appLog(level: 'info' | 'warn' | 'error', ...parts: unknown[]) {
  const line = maskLog(parts.map(text).join(' '));
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  if (!dir) return;
  try {
    const { day, time } = stamp();
    const file = path.join(dir, `studio-${day}.log`);
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_BYTES) return;
    fs.appendFileSync(file, `${time} [${level}] ${line}\n`);
  } catch {
    /* 무시 */
  }
}
