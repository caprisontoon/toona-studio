// 방송 엔진 전용 프로세스 (Electron utilityProcess). 메인 프로세스(engineClient.ts)가 띄운다.
// 메인 프로세스와 메시지로만 주고받는다:
//   받기  { type: 'init', paths } → { id?, method, args }
//   보내기 { type: 'event', event } (엔진 알림) · { type: 'reply', id, result | error }
// OSN 호출이 오래 걸리거나 멈춰도 창(메인 프로세스)은 멈추지 않는다.
import type {} from 'electron';
import { ObsEngine, type EnginePaths } from './obsEngine';
import type { EngineEvent } from '../src/studio/engineSpec';

type Msg = { type: 'init'; paths: EnginePaths } | { type: 'call'; id?: number; method: string; args: unknown[] };

const port = process.parentPort;
let engine: ObsEngine | null = null;
const post = (m: unknown) => port.postMessage(m);
// 엔진 쪽에서 잡지 못한 오류: 오류 기록에 남기고 엔진은 계속 돌린다 (그냥 두면 엔진 프로세스가 꺼진다)
process.on('uncaughtException', (err) => post({ type: 'log', level: 'error', text: `잡지 못한 오류: ${err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err)}` }));
process.on('unhandledRejection', (err) => post({ type: 'log', level: 'warn', text: `처리하지 않은 Promise 오류: ${err instanceof Error ? err.message : String(err)}` }));

// 엔진의 경고·오류·끄기 단계(console.warn·error·info)를 오류 기록 파일에도 남긴다 (같은 줄이 10초 안에 반복되면 한 번만)
const recent = new Map<string, number>();
const fmt = (a: unknown[]) => a.map((v) => (v instanceof Error ? v.message : typeof v === 'string' ? v : (() => { try { return JSON.stringify(v); } catch { return String(v); } })())).join(' ').slice(0, 2000);
for (const [name, level] of [['warn', 'warn'], ['error', 'error'], ['info', 'info']] as const) {
  const orig = console[name].bind(console);
  console[name] = (...a: unknown[]) => {
    orig(...a);
    const text = fmt(a);
    const now = Date.now();
    if ((recent.get(text) ?? 0) > now - 10_000) return;
    recent.set(text, now);
    if (recent.size > 200) recent.clear();
    post({ type: 'log', level, text });
  };
}

/** 메인 프로세스가 부를 수 있는 것만 */
const METHODS = new Set(['start', 'sync', 'setVideo', 'startStream', 'stopStream', 'startTargets', 'stopTargets', 'stopMain', 'startRecording', 'stopRecording', 'startReplay', 'stopReplay', 'saveReplay', 'startVirtualCam', 'stopVirtualCam', 'listDevices', 'showDisplay', 'hideDisplay', 'screenshot', 'filterReport', 'itemReport', 'audioReport', 'transitionReport', 'studioReport', 'optimize', 'shutdown', 'teardown', 'getStatus']);

let pendingSync: unknown = null;
function flushSync() {
  if (pendingSync === null || !engine) return;
  const snap = pendingSync;
  pendingSync = null;
  try {
    (engine as unknown as { sync(s: unknown): void }).sync(snap);
  } catch (err) {
    console.warn('[engine] sync 실패', err);
  }
}

port.on('message', async (e: { data: Msg }) => {
  const m = e.data;
  if (m.type === 'init') {
    engine = new ObsEngine((event: EngineEvent) => post({ type: 'event', event }), m.paths);
    return;
  }
  if (m.type !== 'call' || !engine || !METHODS.has(m.method)) return;
  // 장면 맞추기는 밀려 있으면 마지막 것만 한다 (끄는 중에 쌓이면 엔진 화면이 점점 늦게 따라온다)
  if (m.method === 'sync') {
    const first = pendingSync === null;
    pendingSync = m.args[0];
    if (first) setImmediate(flushSync);
    return;
  }
  // 다른 일은 앞서 온 장면 맞추기를 먼저 끝낸 뒤에 (순서 지키기)
  flushSync();
  try {
    const args = [...m.args];
    // 창 핸들은 메시지로 오면서 Uint8Array가 된다 → OSN이 받는 Buffer로
    if (m.method === 'showDisplay' && args[0] instanceof Uint8Array) args[0] = Buffer.from(args[0]);
    // teardown = 연결은 두고 정리만 (메인이 이 프로세스를 OBS 엔진 서버까지 한꺼번에 끝낸다)
    const result = m.method === 'teardown' ? engine.shutdown(false) : await (engine as unknown as Record<string, (...a: unknown[]) => unknown>)[m.method].apply(engine, args);
    if (m.id !== undefined) post({ type: 'reply', id: m.id, result });
    if (m.method === 'shutdown') setTimeout(() => process.exit(0), 50);
  } catch (err) {
    if (m.id !== undefined) post({ type: 'reply', id: m.id, error: err instanceof Error ? err.message : String(err) });
  }
});
