// AI 에이전트 설정 대행: 말 → 바꿀 설정
import { describe, expect, it } from 'vitest';
import { diagnose, findScene, parseCash, planSettings, type SettingsCtx } from './agentSettings';
import { DEFAULT_SCENE_RULES } from './sceneRules';

const ctx = (over: Partial<SettingsCtx> = {}): SettingsCtx => ({
  stream: { resolution: '1280x720', fps: 30, bitrate: 4000, encoder: 'auto' },
  record: { format: 'mp4', quality: 'high', replaySeconds: 30, splitMinutes: 0 },
  dualOutput: false,
  globalHotkeys: false,
  scenes: [
    { id: 'a', name: '토크 방송' },
    { id: 'b', name: '축하' },
    { id: 'c', name: '방송 대기 화면' },
  ],
  sceneRules: DEFAULT_SCENE_RULES,
  ...over,
});

describe('parseCash', () => {
  it('한국어 금액', () => {
    expect(parseCash('만 원 넘는 후원')).toBe(10000);
    expect(parseCash('5천원 이상')).toBe(5000);
    expect(parseCash('3만 이상')).toBe(30000);
    expect(parseCash('1.5만원')).toBe(15000);
    expect(parseCash('1만 5천원')).toBe(15000);
    expect(parseCash('10,000캐시')).toBe(10000);
    expect(parseCash('후원 오면')).toBeNull();
  });
});

describe('findScene', () => {
  it('이름이 가장 길게 맞는 장면', () => {
    expect(findScene('방송 대기 화면으로 바꿔', ctx().scenes)?.id).toBe('c');
    expect(findScene('축하 장면', ctx().scenes)?.id).toBe('b');
    expect(findScene('게임 장면', ctx().scenes)).toBeNull();
    expect(findScene('후원 오면 대기 화면으로 바꿔', ctx().scenes)?.id).toBe('c');
    expect(findScene('토크로 돌려 줘', ctx().scenes)?.id).toBe('a');
  });
});

describe('planSettings', () => {
  it('설정 이야기가 아니면 null', () => {
    expect(planSettings('마이크 꺼 줘', ctx())).toBeNull();
    expect(planSettings('안녕', ctx())).toBeNull();
  });

  it('해상도·FPS·비트레이트를 한 번에', () => {
    const p = planSettings('1080p 60프레임 비트레이트 6000으로 바꿔 줘', ctx())!;
    expect(p.patch.stream).toEqual({ resolution: '1920x1080', fps: 60, bitrate: 6000 });
    expect(p.changes.map((c) => c.label)).toEqual(['해상도', 'FPS', '비트레이트']);
    expect(p.streamChanged).toBe(true);
  });

  it('비트레이트 낮춰 → 1000 낮게 (권장 범위 안)', () => {
    expect(planSettings('비트레이트 좀 낮춰 줘', ctx())!.patch.stream).toEqual({ bitrate: 3000 });
    const low = planSettings('비트레이트 낮춰', ctx({ stream: { resolution: '1280x720', fps: 30, bitrate: 1500, encoder: 'auto' } }))!;
    expect(low.patch.stream).toBeUndefined();
    expect(low.notes[0]).toContain('가장 낮아요');
    expect(planSettings('3500kbps로 해 줘', ctx())!.patch.stream).toEqual({ bitrate: 3500 });
    expect(planSettings('비트레이트 6천으로', ctx())!.patch.stream).toEqual({ bitrate: 6000 });
  });

  it('해상도만 올리면 비트레이트를 권장 범위로 맞춘다', () => {
    const p = planSettings('해상도 올려 줘', ctx({ stream: { resolution: '1280x720', fps: 30, bitrate: 2000, encoder: 'auto' } }))!;
    expect(p.patch.stream).toEqual({ resolution: '1920x1080', bitrate: 3000 });
  });

  it('인코더', () => {
    expect(planSettings('엔비디아 인코더로 바꿔', ctx())!.patch.stream).toEqual({ encoder: 'nvenc' });
    expect(planSettings('인코더 소프트웨어로', ctx())!.patch.stream).toEqual({ encoder: 'x264' });
    expect(planSettings('인코더 자동으로', ctx({ stream: { resolution: '1280x720', fps: 30, bitrate: 4000, encoder: 'x264' } }))!.patch.stream).toEqual({ encoder: 'auto' });
  });

  it('녹화 형식·화질·리플레이·파일 나누기', () => {
    const p = planSettings('녹화는 mkv로 하고 리플레이 1분, 30분마다 파일 나눠 줘', ctx())!;
    expect(p.patch.record).toEqual({ format: 'mkv', replaySeconds: 60, splitMinutes: 30 });
    expect(p.streamChanged).toBe(false);
    expect(planSettings('녹화 무손실로', ctx())!.patch.record).toEqual({ quality: 'lossless' });
  });

  it('가로/세로 모드·전역 단축키', () => {
    expect(planSettings('세로 모드 켜 줘', ctx())!.patch.dualOutput).toBe(true);
    expect(planSettings('가로/세로 모드 꺼 줘', ctx({ dualOutput: true }))!.patch.dualOutput).toBe(false);
    expect(planSettings('게임 중에도 단축키 되게 켜 줘', ctx())!.patch.globalHotkeys).toBe(true);
    const same = planSettings('세로 모드 켜', ctx({ dualOutput: true }))!;
    expect(same.changes).toHaveLength(0);
    expect(same.notes[0]).toContain('이미');
  });

  it('후원 장면 규칙: 금액·장면·시간·종류', () => {
    const p = planSettings('만 원 넘는 후원 오면 축하 장면으로 15초 바꿔 줘', ctx())!;
    expect(p.patch.addRule).toEqual({ enabled: true, kind: 'any', minCash: 10000, sceneId: 'b', seconds: 15 });
    expect(p.patch.sceneRulesEnabled).toBe(true);
    expect(p.patch.stream).toBeUndefined();
    const v = planSettings('음성 후원 5천원 이상이면 축하 화면 띄워 줘', ctx())!;
    expect(v.patch.addRule).toMatchObject({ kind: 'voice', minCash: 5000, seconds: 10 });
    const keep = planSettings('시그니처 후원 오면 축하 장면으로 계속 바꿔 줘', ctx())!;
    expect(keep.patch.addRule).toMatchObject({ kind: 'signature', seconds: 0 });
    const odd = planSettings('후원 오면 축하 장면으로 20초 바꿔', ctx())!;
    expect(odd.patch.addRule?.seconds).toBe(30);
  });

  it('후원 장면: 장면을 못 찾으면 묻는다, 켜기/끄기', () => {
    const p = planSettings('후원 오면 게임 장면으로 바꿔 줘', ctx())!;
    expect(p.changes).toHaveLength(0);
    expect(p.notes[0]).toContain('어느 장면');
    const off = planSettings('후원 장면 전환 꺼 줘', ctx({ sceneRules: { ...DEFAULT_SCENE_RULES, enabled: true } }))!;
    expect(off.patch).toEqual({ sceneRulesEnabled: false });
  });
});

describe('diagnose', () => {
  const st = { resolution: '1920x1080' as const, fps: 60 as const, bitrate: 6000, encoder: 'x264' as const };
  it('인터넷 끊김 → 비트레이트 25% 낮춤', () => {
    const r = diagnose(st, { renderLagged: 0, renderTotal: 1000, encodeSkipped: 0, encodeTotal: 1000, dropped: 50, total: 1000 }, false);
    expect(r.bad.map((c) => c.id)).toEqual(['network']);
    expect(r.want).toEqual({ bitrate: 4500 });
  });
  it('압축 늦음 → 하드웨어 인코더가 있으면 자동, 없으면 FPS부터', () => {
    const d = { renderTotal: 1000, encodeSkipped: 100, encodeTotal: 900, dropped: 0, total: 1000 };
    expect(diagnose(st, d, true).want).toEqual({ encoder: 'auto' });
    expect(diagnose(st, d, false).want).toEqual({ fps: 30 });
    expect(diagnose({ ...st, fps: 30 }, d, false).want).toEqual({ resolution: '1280x720' });
  });
  it('그리기 늦음은 안내만, 1% 안 되면 괜찮음', () => {
    const r = diagnose(st, { renderLagged: 30, renderTotal: 1000, dropped: 0, total: 1000 }, false);
    expect(r.want).toEqual({});
    expect(r.tips[0]).toContain('소스');
    expect(diagnose(st, { renderLagged: 5, renderTotal: 1000, dropped: 5, total: 1000 }, false).bad).toHaveLength(0);
  });
});
