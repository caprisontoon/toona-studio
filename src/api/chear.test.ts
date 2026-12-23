import { describe, expect, it } from 'vitest';
import { chearWidgetUrl, qualityToStream, readAccessToken, readIngest, readMe } from './chear';

const ready = { status: 'READY', serverUrl: 'rtmp://ingest.example/relay', streamKey: 'secret-key', quality: { currentStages: [{ width: 1920, height: 1080, fps: 30, videoBitrateKbps: 8000 }, { width: 1280, height: 720, fps: 30, videoBitrateKbps: 4500 }] } };

describe('치어 송출 정보', () => {
  it('서버 주소·스트림 키·가장 높은 화질을 읽는다', () => {
    expect(readIngest(ready)).toEqual({ server: 'rtmp://ingest.example/relay', key: 'secret-key', quality: { width: 1920, height: 1080, fps: 30, kbps: 8000 }, problem: null });
    expect(qualityToStream(readIngest(ready).quality!)).toEqual({ resolution: '1920x1080', fps: 30, bitrate: 8000 });
  });
  it('보낼 수 없으면 이유를 알려 준다', () => {
    expect(readIngest({ ...ready, status: 'PREPARING' }).problem).toContain('준비');
    expect(readIngest({ ...ready, status: 'SUSPENDED' }).problem).toContain('정지');
    expect(readIngest({ status: 'NOT_READY' }).problem).toContain('스트림 키');
    expect(readIngest({ ...ready, serverUrl: 'https://x' }).problem).toContain('서버 주소');
    expect(readIngest('<html>').problem).not.toBeNull();
  });
});

describe('치어 로그인 답', () => {
  it('모양이 다르면 빈 값', () => {
    expect(readAccessToken({ accessToken: 't' })).toBe('t');
    expect(readAccessToken('<html>')).toBe('');
    expect(readMe({ nickname: '고양이', handle: 'cat', channelId: '1', channelKey: 'ck' })).toEqual({ nickname: '고양이', handle: 'cat', channelId: '1', channelKey: 'ck' });
    expect(readMe(null).channelKey).toBe('');
  });
});

describe('치어 위젯 주소', () => {
  const a = { host: 'https://dev.example', channelKey: 'ck', alertKey: 'a/k' };
  it('채팅창은 설정을 주소에 붙이고 범위를 벗어난 값은 맞춘다', () => {
    expect(chearWidgetUrl('chearChat', a, { theme: 'transparent', fontSize: 99, badges: false, donation: true, fade: 10 })).toBe('https://dev.example/embed/ck/overlay?theme=transparent&fontSize=24&badges=0&donation=1&fade=10');
  });
  it('알림창은 키를 안전하게 넣고, 키가 없으면 주소를 만들지 않는다', () => {
    expect(chearWidgetUrl('chearAlert', a)).toBe('https://dev.example/alert/a%2Fk');
    expect(chearWidgetUrl('chearAlert', { ...a, alertKey: '' })).toBeNull();
    expect(chearWidgetUrl('chearChat', { ...a, channelKey: '' })).toBeNull();
  });
});
