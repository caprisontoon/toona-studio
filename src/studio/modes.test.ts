import { describe, expect, it } from 'vitest';
import { dualOutputBlock, studioModeBlock } from './modes';
import { planSettings } from './agentSettings';

const st = (p: { dualOutput?: boolean; studioMode?: boolean; live?: 'off' | 'live' } = {}) => ({ dualOutput: p.dualOutput ?? false, studioMode: p.studioMode ?? false, live: { state: p.live ?? 'off' } as never });

describe('가로/세로 모드 ↔ 스튜디오 모드 (스트림랩스와 같은 규칙)', () => {
  it('가로/세로 모드에서는 스튜디오 모드를 켤 수 없다 (끄기는 된다)', () => {
    expect(studioModeBlock(st({ dualOutput: true }), true)).toBe('dual-output');
    expect(studioModeBlock(st({ dualOutput: true, studioMode: true }), false)).toBeNull();
    expect(studioModeBlock(st(), true)).toBeNull();
  });

  it('스튜디오 모드에서는 가로/세로 모드를 켤 수 없다', () => {
    expect(dualOutputBlock(st({ studioMode: true }), true)).toBe('studio-mode');
    expect(dualOutputBlock(st(), true)).toBeNull();
  });

  it('방송 중에는 가로/세로 모드를 바꿀 수 없다 (켜기·끄기 모두), 스튜디오 모드는 된다', () => {
    expect(dualOutputBlock(st({ live: 'live' }), true)).toBe('live');
    expect(dualOutputBlock(st({ dualOutput: true, live: 'live' }), false)).toBe('live');
    expect(studioModeBlock(st({ live: 'live' }), true)).toBeNull();
  });

  it('녹화·리플레이 버퍼·가상 카메라 중에도 가로/세로 모드를 바꿀 수 없다 (프리즘 라이브)', () => {
    expect(dualOutputBlock({ ...st(), recording: { since: 1 } }, true)).toBe('output');
    expect(dualOutputBlock({ ...st({ dualOutput: true }), replay: 'live' }, false)).toBe('output');
    expect(dualOutputBlock({ ...st(), vcam: 'starting' }, true)).toBe('output');
    expect(dualOutputBlock({ ...st(), recording: null, replay: 'off', vcam: 'off' }, true)).toBeNull();
    const base = { stream: { resolution: '1920x1080', fps: 30, bitrate: 6000, encoder: 'x264' }, record: { format: 'mp4', quality: 'stream', replaySeconds: 30, splitMinutes: 0 }, dualOutput: false, globalHotkeys: false, scenes: [], sceneRules: { enabled: false, rules: [] }, outputs: true } as never;
    const p = planSettings('세로 모드 켜 줘', base)!;
    expect(p.patch.dualOutput).toBeUndefined();
    expect(p.notes.join()).toContain('녹화');
  });

  it('에이전트: 스튜디오 모드가 켜져 있으면 끄기를 같은 계획에 넣고, 방송 중이면 바꾸지 않는다', () => {
    const base = { stream: { resolution: '1920x1080', fps: 30, bitrate: 6000, encoder: 'x264' }, record: { format: 'mp4', quality: 'stream', replaySeconds: 30, splitMinutes: 0 }, dualOutput: false, globalHotkeys: false, scenes: [], sceneRules: { enabled: false, rules: [] } } as never;
    const p = planSettings('세로 모드 켜 줘', { ...(base as object), studioMode: true } as never)!;
    expect(p.patch).toMatchObject({ studioMode: false, dualOutput: true });
    expect(p.changes.map((c) => c.label)).toEqual(['스튜디오 모드', '가로/세로 모드']);
    const live = planSettings('세로 모드 켜 줘', { ...(base as object), live: true } as never)!;
    expect(live.patch.dualOutput).toBeUndefined();
    expect(live.notes.join()).toContain('방송 중');
  });
});
