// 방송 중 끊김 알림 규칙 (프리즘 라이브의 통계 판정을 옮김, docs/studio/프리즘라이브-분석.md §3). 순수 함수만.
// - 1초마다 엔진 통계(stats)를 넣으면, 그 1초 사이에 늘어난 수로 끊김 비율을 잰다.
//   인터넷 끊김(dropped/total) · 그리기 늦음(renderLagged/renderTotal) · 압축 밀림(encodeSkipped/encodeTotal) · 실제 FPS
// - 비율 1% 넘으면 경고, 5% 넘으면 오류 (FPS는 설정의 95% 아래 경고, 80% 아래 오류)
// - 최근 10번 중 3번 넘게 걸려야 알린다. 같은 등급은 60초 안에 다시 알리지 않는다. 정상으로 돌아오면 처음부터.
// - 경고는 기록만, 오류만 화면에 알린다 (engine.ts).
import type { EngineStats } from './engineSpec';

export type DropKind = 'network' | 'render' | 'encode' | 'fps';
export type DropLevel = 0 | 1 | 2;
export interface DropAlert {
  kind: DropKind;
  level: 1 | 2;
  /** 최근 10번 중 걸린 횟수 */
  hits: number;
}

export const DROP_RULES = {
  warn: 0.01,
  error: 0.05,
  fpsWarn: 0.95,
  fpsError: 0.8,
  /** 최근 몇 번을 볼지 */
  window: 10,
  /** 그중 몇 번 걸리면 알릴지 */
  hits: 3,
  cooldownMs: 60_000,
  /** 그리기·압축 비율은 이만큼(초) 쌓인 뒤부터 잰다 */
  warmupSec: 5,
} as const;

const KINDS: DropKind[] = ['network', 'render', 'encode', 'fps'];

type Sample = Pick<EngineStats, 'fps' | 'dropped' | 'total' | 'renderLagged' | 'renderTotal' | 'encodeSkipped' | 'encodeTotal'>;

const ratioLevel = (r: number): DropLevel => (r > DROP_RULES.error ? 2 : r > DROP_RULES.warn ? 1 : 0);

export class DropWatch {
  private prev: Sample | null = null;
  private samples = 0;
  private hist: Record<DropKind, DropLevel[]> = { network: [], render: [], encode: [], fps: [] };
  private told: Record<DropKind, { level: DropLevel; at: number }> = { network: { level: 0, at: 0 }, render: { level: 0, at: 0 }, encode: { level: 0, at: 0 }, fps: { level: 0, at: 0 } };

  reset() {
    this.prev = null;
    this.samples = 0;
    for (const k of KINDS) {
      this.hist[k] = [];
      this.told[k] = { level: 0, at: 0 };
    }
  }

  /** 1초마다 통계 하나. 지금 알릴 것을 돌려준다 */
  push(s: Sample, targetFps: number, now: number): DropAlert[] {
    const p = this.prev;
    this.prev = s;
    this.samples++;
    // 엔진이 다시 켜지는 등 수가 줄면 처음부터 다시 잰다
    if (!p || s.total < p.total || s.dropped < p.dropped) return [];
    const levels: Record<DropKind, DropLevel | null> = { network: null, render: null, encode: null, fps: null };
    const dTotal = s.total - p.total;
    if (dTotal > 0) levels.network = ratioLevel((s.dropped - p.dropped) / dTotal);
    const warm = targetFps * DROP_RULES.warmupSec;
    if (s.renderTotal !== undefined && p.renderTotal !== undefined && s.renderTotal >= warm && s.renderTotal > p.renderTotal)
      levels.render = ratioLevel(((s.renderLagged ?? 0) - (p.renderLagged ?? 0)) / (s.renderTotal - p.renderTotal));
    if (s.encodeTotal !== undefined && p.encodeTotal !== undefined && s.encodeTotal >= warm && s.encodeTotal > p.encodeTotal)
      levels.encode = ratioLevel(((s.encodeSkipped ?? 0) - (p.encodeSkipped ?? 0)) / (s.encodeTotal - p.encodeTotal));
    if (targetFps > 0 && this.samples > DROP_RULES.warmupSec) {
      const r = s.fps / targetFps;
      levels.fps = r < DROP_RULES.fpsError ? 2 : r < DROP_RULES.fpsWarn ? 1 : 0;
    }
    const alerts: DropAlert[] = [];
    for (const k of KINDS) {
      const lv = levels[k];
      if (lv === null) continue;
      const h = this.hist[k];
      h.push(lv);
      if (h.length > DROP_RULES.window) h.shift();
      const errors = h.filter((x) => x === 2).length;
      const warns = h.filter((x) => x >= 1).length;
      const level: DropLevel = errors >= DROP_RULES.hits ? 2 : warns >= DROP_RULES.hits ? 1 : 0;
      const told = this.told[k];
      if (level === 0) {
        this.told[k] = { level: 0, at: 0 };
        continue;
      }
      // 더 높은 등급이면 바로, 같은 등급이면 60초 뒤에 다시 (오류를 알렸으면 경고는 알린 셈)
      if (level > told.level || (level === told.level && now - told.at >= DROP_RULES.cooldownMs)) {
        this.told[k] = { level, at: now };
        alerts.push({ kind: k, level, hits: level === 2 ? errors : warns });
      }
    }
    return alerts;
  }
}

/** 오류 알림 문구: 원인과 해결법 */
export function dropAlertText(a: DropAlert, fps: number): { title: string; text: string } {
  switch (a.kind) {
    case 'network':
      return { title: '인터넷 끊김이 많아요', text: `최근 10초 중 ${a.hits}번, 보낸 화면의 5% 넘게 끊겼어요. 유선 인터넷으로 바꾸거나 비트레이트를 낮춰 보세요.` };
    case 'render':
      return { title: '장면 그리기가 늦어요', text: `최근 10초 중 ${a.hits}번, 장면이 무거워 화면이 5% 넘게 빠졌어요. 소스(특히 브라우저·캡처)를 줄이거나 해상도·FPS를 낮춰 보세요.` };
    case 'encode':
      return { title: '압축이 밀리고 있어요', text: `최근 10초 중 ${a.hits}번, 인코더가 버거워 화면을 5% 넘게 건너뛰었어요. 하드웨어 인코더를 쓰거나 해상도·FPS를 낮춰 보세요.` };
    case 'fps':
      return { title: '화면이 끊겨 보여요', text: `최근 10초 중 ${a.hits}번, 실제 FPS가 설정(${fps})의 80%보다 낮았어요. 무거운 소스를 줄이거나 [자동 최적화]를 해 보세요.` };
  }
}
