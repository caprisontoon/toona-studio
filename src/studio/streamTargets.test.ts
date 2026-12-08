import { describe, expect, it } from 'vitest';
import { goLiveCheck, normalizeTargets, planTargets, type StreamTarget } from './streamTargets';
import { horizontalVisible, planInput, planVertical, type EngineSource } from './engineSpec';

const t = (p: Partial<StreamTarget>): StreamTarget => ({ id: 't1', name: '', server: 'rtmp://example.test/live', canvas: 'horizontal', enabled: true, keySaved: false, ...p });

describe('함께 송출', () => {
  it('저장 값 다듬기: 이상한 id·겹치는 id는 버리고 최대 4개, 기억한 키 표시는 다시 묻는다', () => {
    const list = normalizeTargets([t({ id: 'a', keySaved: true }), t({ id: 'a' }), t({ id: '../x' }), null, t({ id: 'b', canvas: 'vertical' }), t({ id: 'c' }), t({ id: 'd' }), t({ id: 'e' })]);
    expect(list.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(list[0].keySaved).toBe(false);
    expect(list[1].canvas).toBe('vertical');
    expect(normalizeTargets('x')).toEqual([]);
  });

  it('보낼 대상 고르기: 꺼짐은 조용히 빼고, 주소·키·세로 화면 문제는 이유와 함께 뺀다', () => {
    const targets = [
      t({ id: 'ok', name: '두 번째' }),
      t({ id: 'off', enabled: false }),
      t({ id: 'bad', server: 'http://x' }),
      t({ id: 'nokey' }),
      t({ id: 'saved', keySaved: true }),
      t({ id: 'vert', canvas: 'vertical' }),
    ];
    const keys = { ok: 'key-12345678', bad: 'key-12345678', vert: 'key-12345678' };
    const r = planTargets(targets, keys, false);
    expect(r.start.map((x) => x.id)).toEqual(['ok', 'saved']);
    expect(r.start[0]).toEqual({ id: 'ok', name: '두 번째', server: 'rtmp://example.test/live', key: 'key-12345678', canvas: 'horizontal' });
    expect(r.start[1].key).toBe(''); // 기억해 둔 키는 메인 프로세스가 채운다
    expect(r.skipped.map((x) => x.reason)).toEqual(['서버 주소가 rtmp://로 시작하지 않아요', '스트림 키가 없어요', '세로 화면은 가로/세로 모드에서만 보내요']);
    expect(planTargets(targets, keys, true).start.map((x) => x.id)).toContain('vert');
  });
});

describe('세로 화면 항목', () => {
  const base = 'http://127.0.0.1:1/index.html';
  const src = (p: Partial<EngineSource>): EngineSource => ({ id: 's', kind: 'image', visible: true, x: 0, y: 0, w: 0.5, h: 0.5, ...p });
  it('세로 위치(v)가 있을 때만, 가로 전용·장면 소스는 빼고 1080×1920 기준으로', () => {
    const s = src({ v: { x: 0, y: 0.5, w: 1, h: 0.5 }, display: 'both' });
    expect(planVertical(s, planInput(s, base))).toMatchObject({ position: { x: 540, y: 1440 }, boundsType: 2, bounds: { x: 1080, y: 960 } });
    expect(planVertical(src({}), planInput(src({}), base))).toBeNull();
    const h = src({ v: { x: 0, y: 0, w: 1, h: 1 }, display: 'horizontal' });
    expect(planVertical(h, planInput(h, base))).toBeNull();
    const sc = src({ kind: 'scene', options: { scene: 'x' }, v: { x: 0, y: 0, w: 1, h: 1 } });
    expect(planVertical(sc, planInput(sc, base))).toBeNull();
    // 위젯(가로 칸 크기 그대로 그리는 소스)도 세로 화면에서는 칸 안에 맞춘다
    const w = src({ kind: 'text', v: { x: 0, y: 0, w: 1, h: 0.1 } });
    expect(planVertical(w, planInput(w, base))?.boundsType).toBe(2);
  });
  it('세로 전용 소스는 가로 화면에서 숨긴다', () => {
    expect(horizontalVisible(src({ display: 'vertical' }))).toBe(false);
    expect(horizontalVisible(src({ display: 'both' }))).toBe(true);
    expect(horizontalVisible(src({ visible: false }))).toBe(false);
  });
});

describe('방송 시작 전 검사 (goLiveCheck)', () => {
  const o = { dual: false, bitrate: 6000, encoder: 'auto' };
  it('가로/세로 모드인데 세로로 보낼 곳이 없으면 막는다', () => {
    expect(goLiveCheck([], { ...o, dual: true }).block).toContain('세로 화면을 보낼 곳이 없어요');
    expect(goLiveCheck([{ canvas: 'horizontal' }], { ...o, dual: true }).block).not.toBeNull();
    expect(goLiveCheck([{ canvas: 'vertical' }], { ...o, dual: true }).block).toBeNull();
    expect(goLiveCheck([], o).block).toBeNull();
  });
  it('여러 곳에 보낼 때: 소프트웨어 인코더·올리는 양 합계를 알린다', () => {
    expect(goLiveCheck([], { ...o, encoder: 'x264' }).warnings).toEqual([]);
    expect(goLiveCheck([{ canvas: 'horizontal' }], { ...o, encoder: 'x264' }).warnings.join()).toContain('소프트웨어 인코더');
    expect(goLiveCheck([{ canvas: 'horizontal' }, { canvas: 'horizontal' }, { canvas: 'vertical' }], { ...o, bitrate: 6000 }).warnings.join()).toContain('약 24Mbps');
    expect(goLiveCheck([{ canvas: 'horizontal' }], { ...o, bitrate: 6000 }).warnings).toEqual([]);
  });
});
