import { describe, expect, it } from 'vitest';
import { encoderFromObs, parseIni, parseObsProfile } from './obsProfile';

const SIMPLE = '\uFEFF[General]\r\nName=게임 방송\r\n\r\n[Video]\r\nBaseCX=2560\r\nBaseCY=1440\r\nOutputCX=1920\r\nOutputCY=1080\r\nFPSType=0\r\nFPSCommon=59.94\r\n\r\n[Output]\r\nMode=Simple\r\n\r\n[SimpleOutput]\r\nVBitrate=8000\r\nStreamEncoder=nvenc\r\nRecFormat2=hybrid_mp4\r\nRecQuality=HQ\r\nFilePath=D:\\\\Videos\\\\new\r\nRecRBTime=45\r\n';

describe('OBS 프로필 읽기', () => {
  it('간단 출력: 해상도·FPS·비트레이트·인코더·녹화', () => {
    const p = parseObsProfile({ 'basic.ini': SIMPLE })!;
    expect(p.name).toBe('게임 방송');
    expect(p.canvas).toEqual({ width: 2560, height: 1440 });
    expect(p.stream).toEqual({ resolution: '1920x1080', fps: 60, bitrate: 8000, encoder: 'nvenc' });
    expect(p.record).toEqual({ format: 'mp4', folder: 'D:\\Videos\\new', quality: 'higher', replaySeconds: 45 });
    expect(p.warnings).toEqual([]);
  });

  it('고급 출력: 비트레이트는 streamEncoder.json, 파일 나누기', () => {
    const ini = '[Video]\nOutputCX=1664\nOutputCY=936\nFPSType=1\nFPSInt=48\n[Output]\nMode=Advanced\n[AdvOut]\nEncoder=obs_nvenc_hevc_tex\nRecFormat2=mkv\nRecSplitFile=true\nRecSplitFileType=Time\nRecSplitFileTime=20\n';
    const p = parseObsProfile({ 'basic.ini': ini, 'streamEncoder.json': '{"bitrate":6500}' })!;
    expect(p.stream).toEqual({ resolution: '1920x1080', fps: 60, bitrate: 6500, encoder: 'nvenc' });
    expect(p.record).toEqual({ format: 'mkv', splitMinutes: 20 });
    expect(p.warnings).toHaveLength(3); // 해상도 · FPS · HEVC
    expect(parseObsProfile({ 'basic.ini': ini })!.warnings.join()).toContain('streamEncoder.json');
  });

  it('서비스: 유튜브 자동 서버, 다른 플랫폼은 주소를 비운다', () => {
    const yt = parseObsProfile({ 'service.json': JSON.stringify({ type: 'rtmp_common', settings: { service: 'YouTube - RTMPS', server: 'auto', key: 'abcd-1234-efgh' } }) })!;
    expect(yt.stream).toEqual({ platform: 'youtube', server: 'rtmp://a.rtmp.youtube.com/live2' });
    expect(yt.streamKey).toBe('abcd-1234-efgh');
    const tw = parseObsProfile({ 'service.json': JSON.stringify({ type: 'rtmp_common', settings: { service: 'Twitch', server: 'auto', key: 'live_secret_key' } }) })!;
    expect(tw.stream).toEqual({ platform: 'custom', server: '' });
    // 경고 문장에 키가 섞이지 않는다
    expect(tw.warnings.join()).not.toContain('live_secret_key');
  });

  it('프로필이 아니면 null, 깨진 파일도 멈추지 않는다', () => {
    expect(parseObsProfile({})).toBeNull();
    expect(parseObsProfile({ 'basic.ini': 'hello', 'service.json': '{oops' })).toBeNull();
    expect(parseIni('; 설명\n[A]\nk=a=b')).toEqual({ A: { k: 'a=b' } });
  });

  it('인코더 이름', () => {
    expect(['obs_qsv11_v2', 'h264_texture_amf', 'x264_lowcpu', 'jim_nvenc', '몰라'].map(encoderFromObs)).toEqual(['qsv', 'amf', 'x264', 'nvenc', 'auto']);
  });
});
