import { describe, expect, it } from 'vitest';
import { DROP_RULES, DropWatch } from './dropWatch';

/** 1초마다 30프레임 보내고 그중 drop개가 끊긴 통계를 차례로 만든다 */
function feed(w: DropWatch, drops: number[], startAt = 0, fps = 30) {
  let total = 0;
  let dropped = 0;
  const out = [];
  // 첫 통계는 기준값
  w.push({ fps, total, dropped }, 30, startAt);
  for (let i = 0; i < drops.length; i++) {
    total += 30;
    dropped += drops[i];
    out.push(...w.push({ fps, total, dropped }, 30, startAt + (i + 1) * 1000));
  }
  return out;
}

describe('끊김 알림 규칙 (프리즘 라이브)', () => {
  it('1% 넘으면 경고, 5% 넘으면 오류 — 10번 중 3번 걸려야 알린다', () => {
    // 30프레임 중 1개 = 3.3% → 경고 단계
    expect(feed(new DropWatch(), [1, 0, 1])).toEqual([]);
    expect(feed(new DropWatch(), [1, 0, 1, 0, 1])).toEqual([{ kind: 'network', level: 1, hits: 3 }]);
    // 30프레임 중 2개 = 6.7% → 오류
    expect(feed(new DropWatch(), [2, 2, 2])).toEqual([{ kind: 'network', level: 2, hits: 3 }]);
  });

  it('같은 등급은 60초 안에 다시 알리지 않고, 정상으로 돌아오면 처음부터', () => {
    const w = new DropWatch();
    const first = feed(w, Array(20).fill(2));
    expect(first).toHaveLength(1);
    const w2 = new DropWatch();
    const long = feed(w2, Array(70).fill(2));
    expect(long.map((a) => a.level)).toEqual([2, 2]);
    // 끊김이 멈춰 10초 동안 정상이면 다시 알릴 수 있다
    const w3 = new DropWatch();
    const again = feed(w3, [...Array(3).fill(2), ...Array(10).fill(0), ...Array(3).fill(2)]);
    expect(again.map((a) => a.level)).toEqual([2, 2]);
  });

  it('경고 뒤에 오류가 되면 바로 알린다', () => {
    const r = feed(new DropWatch(), [1, 1, 1, 2, 2, 2]);
    expect(r.map((a) => a.level)).toEqual([1, 2]);
  });

  it('FPS: 설정의 80%보다 낮으면 오류 (켠 직후 몇 초는 보지 않음)', () => {
    const w = new DropWatch();
    const out = [];
    for (let i = 0; i <= DROP_RULES.warmupSec + 3; i++) out.push(...w.push({ fps: 20, total: i * 20, dropped: 0 }, 30, i * 1000));
    expect(out).toEqual([{ kind: 'fps', level: 2, hits: 3 }]);
  });

  it('그리기·압축 비율은 5초 분량이 쌓인 뒤부터 잰다', () => {
    const w = new DropWatch();
    const out = [];
    for (let i = 0; i <= 12; i++) out.push(...w.push({ fps: 30, total: i * 30, dropped: 0, renderTotal: i * 30, renderLagged: i * 3, encodeTotal: i * 30, encodeSkipped: 0 }, 30, i * 1000));
    // 10% 늦음: 5초(150프레임)부터 재서 3번째에 알림
    expect(out).toEqual([{ kind: 'render', level: 2, hits: 3 }]);
  });
});
