// 자동 최적화: 추천값 → 설정 칸, 엔진 측정을 못 할 때의 추정
import { describe, expect, it } from 'vitest';
import { ENCODER_IDS, encoderKeyOf, estimateSettings, optimizeToSettings } from './engineSpec';

describe('encoderKeyOf', () => {
  it('OBS 인코더 id를 설정 값으로', () => {
    expect(encoderKeyOf(ENCODER_IDS.nvenc[0])).toBe('nvenc');
    expect(encoderKeyOf(ENCODER_IDS.qsv[0])).toBe('qsv');
    expect(encoderKeyOf(ENCODER_IDS.amf[0])).toBe('amf');
    expect(encoderKeyOf('obs_x264')).toBe('x264');
    expect(encoderKeyOf('모르는-인코더')).toBe('auto');
  });
});

describe('optimizeToSettings', () => {
  it('해상도·FPS를 설정 칸에 있는 값으로 맞춘다', () => {
    const r = optimizeToSettings({ width: 1664, height: 936, fps: 48, bitrate: 5230, encoderId: 'obs_x264' });
    expect(r).toEqual({ resolution: '1920x1080', fps: 30, bitrate: 5000, encoder: 'x264' });
    expect(optimizeToSettings({ width: 1280, height: 720, fps: 60, bitrate: 4100, encoderId: ENCODER_IDS.nvenc[0] })).toEqual({ resolution: '1280x720', fps: 60, bitrate: 4000, encoder: 'nvenc' });
  });
  it('비트레이트는 권장 범위 안으로', () => {
    expect(optimizeToSettings({ width: 1920, height: 1080, fps: 60, bitrate: 20000, encoderId: 'obs_x264' }).bitrate).toBe(9000);
    expect(optimizeToSettings({ width: 852, height: 480, fps: 30, bitrate: 800, encoderId: 'obs_x264' })).toMatchObject({ resolution: '1280x720', bitrate: 1500 });
  });
});

describe('estimateSettings', () => {
  it('하드웨어 인코더가 있으면 1080p 60', () => {
    const r = estimateSettings(['obs_x264', ENCODER_IDS.nvenc[0]], 4, 0);
    expect(r).toMatchObject({ width: 1920, height: 1080, fps: 60, encoderId: ENCODER_IDS.nvenc[0], confidence: 'low' });
  });
  it('없으면 코어 수로 720p 60/30, 경고를 붙인다', () => {
    expect(estimateSettings(['obs_x264'], 8, 0)).toMatchObject({ width: 1280, fps: 60, encoderId: 'obs_x264' });
    const r = estimateSettings(['obs_x264'], 4, 0);
    expect(r).toMatchObject({ width: 1280, fps: 30 });
    expect(r.warnings.length).toBe(2);
  });
  it('함께 송출이 있으면 비트레이트를 낮게', () => {
    const solo = estimateSettings(['obs_x264'], 4, 0).bitrate;
    const multi = estimateSettings(['obs_x264'], 4, 2).bitrate;
    expect(multi).toBeLessThan(solo);
    expect(multi % 500).toBe(0);
  });
});
