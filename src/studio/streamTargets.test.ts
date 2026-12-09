import { describe, expect, it } from 'vitest';
import { exportTargets, goLiveCheck, importTargets, moveTarget, newTarget, normalizeTargets, planTargets, serverProblem, sharesMainEncoder, type StreamTarget } from './streamTargets';
import { horizontalVisible, planInput, planVertical, type EngineSource } from './engineSpec';

const t = (p: Partial<StreamTarget>): StreamTarget => ({ ...newTarget('t1', 'horizontal'), server: 'rtmp://example.test/live', ...p });

describe('다중 송출 (함께 송출)', () => {
  it('저장 값 다듬기: 이상한 id·겹치는 id는 버리고 최대 10개, 기억한 키 표시는 다시 묻는다', () => {
    const many = Array.from({ length: 12 }, (_, i) => t({ id: `m${i}` }));
    const list = normalizeTargets([t({ id: 'a', keySaved: true }), t({ id: 'a' }), t({ id: '../x' }), null, t({ id: 'b', canvas: 'vertical' }), ...many]);
    expect(list.length).toBe(10);
    expect(list.slice(0, 2).map((x) => x.id)).toEqual(['a', 'b']);
    expect(list[0].keySaved).toBe(false);
    expect(list[1].canvas).toBe('vertical');
    expect(normalizeTargets('x')).toEqual([]);
  });

  it('예전(0.5.x) 대상은 RTMP · 같이 시작 · 기본 송출이 멈춰도 계속 · 화질 같게로 옮긴다', () => {
    const [old] = normalizeTargets([{ id: 'o', name: '치지직', server: 'rtmp://a/b', canvas: 'horizontal', enabled: true, keySaved: false }]);
    expect(old).toMatchObject({ protocol: 'rtmp', syncStart: true, syncStop: false, video: { mode: 'same' }, audioBitrate: 160 });
    const [odd] = normalizeTargets([{ id: 'p', protocol: 'ftp', video: { mode: 'custom', encoder: 'zzz', bitrate: 99999999 }, audioBitrate: 7 }]);
    expect(odd).toMatchObject({ protocol: 'rtmp', video: { mode: 'custom', encoder: 'auto', bitrate: 50000 }, audioBitrate: 160 });
  });

  it('보낼 대상 고르기: 꺼짐·같이 시작 안 함은 조용히 빼고, 주소·키·세로 화면 문제는 이유와 함께 뺀다', () => {
    const targets = [
      t({ id: 'ok', name: '두 번째' }),
      t({ id: 'off', enabled: false }),
      t({ id: 'manual', syncStart: false }),
      t({ id: 'bad', server: 'http://x' }),
      t({ id: 'nokey' }),
      t({ id: 'saved', keySaved: true }),
      t({ id: 'vert', canvas: 'vertical' }),
    ];
    const keys = { ok: 'key-12345678', bad: 'key-12345678', vert: 'key-12345678', manual: 'key-12345678', off: 'key-12345678' };
    const r = planTargets(targets, keys, false);
    expect(r.start.map((x) => x.id)).toEqual(['ok', 'saved']);
    expect(r.start[0]).toEqual({ id: 'ok', name: '두 번째', protocol: 'rtmp', server: 'rtmp://example.test/live', key: 'key-12345678', canvas: 'horizontal', syncStop: false, video: null, audioBitrate: 160 });
    expect(r.start[1].key).toBe(''); // 기억해 둔 키는 메인 프로세스가 채운다
    expect(r.skipped.map((x) => x.reason)).toEqual(['서버 주소가 rtmp://로 시작하지 않아요', '스트림 키가 없어요', '세로 화면은 가로/세로 모드에서만 보내요']);
    expect(planTargets(targets, keys, true).start.map((x) => x.id)).toContain('vert');
    // [모두 시작]은 같이 시작 여부와 관계없이 켜진 것 모두, 대상 id를 주면 꺼져 있어도 그것만
    expect(planTargets(targets, keys, false, 'all').start.map((x) => x.id)).toEqual(['ok', 'manual', 'saved']);
    expect(planTargets(targets, keys, false, ['off']).start.map((x) => x.id)).toEqual(['off']);
  });

  it('방식별 주소 검사, SRT·WHIP은 키 없이도 보낸다, 따로 정한 화질은 엔진에 넘긴다', () => {
    expect(serverProblem('srt', 'srt://1.2.3.4:9000')).toBeNull();
    expect(serverProblem('srt', 'rist://1.2.3.4:9000')).toBeNull();
    expect(serverProblem('srt', 'rtmp://x')).toContain('srt://');
    expect(serverProblem('whip', 'https://whip.example/endpoint')).toBeNull();
    expect(serverProblem('whip', 'rtmp://x')).toContain('https://');
    const srt = t({ id: 's', protocol: 'srt', server: 'srt://1.2.3.4:9000', video: { mode: 'custom', encoder: 'nvenc', bitrate: 3000 }, audioBitrate: 128 });
    const r = planTargets([srt], {}, false);
    expect(r.start[0]).toMatchObject({ protocol: 'srt', key: '', video: { encoder: 'nvenc', bitrate: 3000 }, audioBitrate: 128 });
  });

  it('순서 바꾸기·내보내기(키 없음)·가져오기(새 id)', () => {
    const list = [t({ id: 'a' }), t({ id: 'b' }), t({ id: 'c' })];
    expect(moveTarget(list, 'b', -1).map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(moveTarget(list, 'c', 1)).toBe(list);
    const text = exportTargets([t({ id: 'a', name: '유튜브', keySaved: true })]);
    expect(text).not.toContain('keySaved');
    let n = 0;
    const back = importTargets(text, () => `n${++n}`);
    expect(back?.map((x) => [x.id, x.name])).toEqual([['n1', '유튜브']]);
    expect(importTargets('{"kind":"other"}', () => 'x')).toBeNull();
    expect(importTargets('not json', () => 'x')).toBeNull();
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
  it('기본 송출 압축을 같이 쓰는 대상: 가로 + 화질 같게, WHIP는 소리(Opus) 때문에 따로', () => {
    expect(sharesMainEncoder({ canvas: 'horizontal' })).toBe(true);
    expect(sharesMainEncoder({ canvas: 'horizontal', protocol: 'srt', video: null })).toBe(true);
    expect(sharesMainEncoder({ canvas: 'horizontal', protocol: 'whip' })).toBe(false);
    expect(sharesMainEncoder({ canvas: 'vertical' })).toBe(false);
    expect(sharesMainEncoder({ canvas: 'horizontal', video: { encoder: 'auto', bitrate: 3000 } })).toBe(false);
    expect(goLiveCheck([{ canvas: 'horizontal', protocol: 'whip' }], { ...o, encoder: 'x264' }).warnings.join()).toContain('2번 따로 압축');
  });
  it('여러 곳에 보낼 때: 소프트웨어 인코더·올리는 양 합계를 알린다', () => {
    expect(goLiveCheck([], { ...o, encoder: 'x264' }).warnings).toEqual([]);
    // 가로 + 화질 같게는 기본 송출 압축을 같이 쓰니 압축 부담 경고는 없다. 세로·따로 정한 화질은 따로 압축
    expect(goLiveCheck([{ canvas: 'horizontal' }], { ...o, encoder: 'x264' }).warnings).toEqual([]);
    expect(goLiveCheck([{ canvas: 'vertical' }], { ...o, encoder: 'x264' }).warnings.join()).toContain('2번 따로 압축');
    expect(goLiveCheck([{ canvas: 'horizontal', video: { encoder: 'x264', bitrate: 3000 } }], o).warnings.join()).toContain('소프트웨어 인코더');
    expect(goLiveCheck([{ canvas: 'horizontal', video: { encoder: 'nvenc', bitrate: 3000 } }], o).warnings).toEqual([]);
    expect(goLiveCheck([{ canvas: 'horizontal', video: { encoder: 'nvenc', bitrate: 30000 } }], o).warnings.join()).toContain('약 36Mbps');
    expect(goLiveCheck([{ canvas: 'horizontal' }, { canvas: 'horizontal' }, { canvas: 'vertical' }], { ...o, bitrate: 6000 }).warnings.join()).toContain('약 24Mbps');
    expect(goLiveCheck([{ canvas: 'horizontal' }], { ...o, bitrate: 6000 }).warnings).toEqual([]);
  });
});
