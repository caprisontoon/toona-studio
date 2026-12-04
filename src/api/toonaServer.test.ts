import { describe, expect, it } from 'vitest';
import { initialData } from './mock';
import {
  alertItemToDonation,
  alertListToDonations,
  configToState,
  decodeReplayData,
  decodeText,
  fillPath,
  findSocketBase,
  kindOf,
  maskSecrets,
  isProductionHost,
  parseControllerUrl,
  parseLoginSession,
  remotePacketToState,
  replayTypeOf,
  socketToDonation,
  socketUrl,
  tickToMs,
} from './toonaServer';

const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TICK = (ms: number) => String(ms * 1e4 + 621355968e9);

describe('값 변환', () => {
  it('.NET 틱을 밀리초로', () => {
    const ms = Date.UTC(2026, 11, 3, 1, 2, 3);
    expect(tickToMs(TICK(ms))).toBe(ms);
    expect(tickToMs(ms)).toBe(ms);
  });
  it('특수문자 표기를 되돌린다', () => {
    expect(decodeText('$1b$2안녕$3$0')).toBe('<b>안녕&$');
  });
  it('replay_data(base64url JSON)', () => {
    expect(decodeReplayData(b64url({ code_ex: 300, video_info: { title: '영상' } }))).toEqual({ code_ex: 300, video_info: { title: '영상' } });
    expect(decodeReplayData('!!!')).toBeNull();
  });
  it('경로 채우기', () => {
    expect(fillPath('/a/{hash}/{type}', { hash: 'h1', type: 2 })).toBe('/a/h1/2');
  });
});

describe('후원 종류', () => {
  it('code_ex 우선, 없으면 알림 code', () => {
    expect(kindOf(1600)).toBe('text');
    expect(kindOf(701)).toBe('draw');
    expect(kindOf(1301)).toBe('play');
    expect(kindOf(undefined, 109)).toBe('ytSuperchat');
    expect(kindOf(undefined, 141)).toBe('chzzkCheese');
  });
  it('다시 재생 type', () => {
    expect(replayTypeOf({ code_ex: 100 })).toBe(1);
    expect(replayTypeOf({ code_ex: 1120 })).toBe(2);
    expect(replayTypeOf({ code_ex: 2200 })).toBeNull();
  });
});

describe('알림 목록', () => {
  it('목록 항목 → 후원', () => {
    const ms = Date.UTC(2026, 0, 1);
    const d = alertItemToDonation({
      time: TICK(ms),
      alert_type: 300,
      cash: 5000,
      name: '시청자$1',
      acc: 'viewer01@gmail.com',
      message: '보고 가요',
      replay_data: b64url({ code_ex: 300, video_info: { title: '노래', thumbnail: { medium: 'http://t' }, type: 'youtube' } }),
    });
    expect(d).toMatchObject({ kind: 'video', nickname: '시청자<', cash: 5000, createdAt: ms, text: '보고 가요', title: '노래', thumbnail: 'http://t', account: 'view***@gmail.com' });
    expect(d.server).toMatchObject({ time: TICK(ms), replay: 1, acc: 'viewer01@gmail.com' });
  });
  it('list가 없으면 빈 목록', () => {
    expect(alertListToDonations({})).toEqual([]);
    expect(alertListToDonations({ list: [{ time: '1', alert_type: 100, name: 'a' }] })).toHaveLength(1);
  });
});

describe('웹소켓 메시지', () => {
  it('후원 알림(101)', () => {
    const d = socketToDonation({ code: 101, code_ex: 100, time: TICK(1000), content: { name: '닉', account: 'abc', amount: 1000, message: '하이' } });
    expect(d).toMatchObject({ kind: 'text', nickname: '닉', cash: 1000, text: '하이' });
  });
  it('치지직 치즈는 count가 금액', () => {
    expect(socketToDonation({ code: 141, content: { name: 'a', count: 300 } })?.cash).toBe(300);
  });
  it('설정 변경·진행 메시지는 후원이 아니다', () => {
    expect(socketToDonation({ code: 206, remote: 1, value: 1 })).toBeNull();
    expect(socketToDonation({ code: 101, content: { luckybox: {} } })).toBeNull();
    expect(socketToDonation({ code: 999, content: { name: 'x' } })).toBeNull();
  });
});

describe('리모컨 설정', () => {
  it('controller_conf → 상태', () => {
    const cur = initialData(0);
    const s = configToState(
      { data: { alert_pause: 1, tts_volume: 30, recorder_volume: 40, roulette_v2_volume: 20, enabled_tts: 0, enabled_roulette: 0, enabled_roulette_v2: 1, disabled_donation: 1, twitch_cheer: 0, video_hide: 1 } },
      cur,
    );
    expect(s.paused?.alert).toBe(true);
    expect(s.volume).toMatchObject({ tts: 30, voice: 40, draw: 20, video: cur.volume.video });
    expect(s.usage).toMatchObject({ text: false, roulette: true, mini: cur.usage.mini });
    expect(s.usageMaster).toBe(false);
    expect(s.alerts?.twitchBits).toBe(false);
    expect(s.video).toEqual({ autoplay: cur.video.autoplay, audioOnly: true });
  });
  it('원격 패킷 → 상태', () => {
    const cur = initialData(0);
    expect(remotePacketToState(206, 1, cur)?.paused?.alert).toBe(true);
    expect(remotePacketToState(210, 15, cur)?.volume?.tts).toBe(15);
    expect(remotePacketToState(230, 1, cur)?.usageMaster).toBe(false);
    expect(remotePacketToState(1002, 0, cur)?.usage?.crew).toBe(false);
    expect(remotePacketToState(12345, 1, cur)).toBeNull();
  });
});

describe('로그인·접속', () => {
  it('세션 응답', () => {
    expect(parseLoginSession({ hash: 'h', linktag: 'l', toonnation_api_jwt: 'j' })).toEqual({ hash: 'h', linktag: 'l', jwt: 'j', method: 'web' });
    expect(parseLoginSession('<html>')).toBeNull();
  });
  it('웹 리모컨 주소', () => {
    expect(parseControllerUrl('https://dev.toon.at/widget/controller/abcDEF123456')).toEqual({ host: 'https://dev.toon.at', hash: 'abcDEF123456' });
    expect(parseControllerUrl(' toon.at/widget/controller/abcDEF123456/ ')).toEqual({ host: 'https://toon.at', hash: 'abcDEF123456' });
    expect(parseControllerUrl('https://toon.at/widget/alertbox/abcDEF123456')).toBeNull();
    expect(parseControllerUrl('아무 글자')).toBeNull();
    expect(isProductionHost('https://toon.at')).toBe(true);
    expect(isProductionHost('https://dev.toon.at')).toBe(false);
  });
  it('웹소켓 주소', () => {
    const url = socketUrl('wss://ws.example/', 'HASH');
    expect(JSON.parse(Buffer.from(url.split('/').pop()!, 'base64').toString())).toEqual({ auth: 'HASH', service: 'alertcontroller' });
    expect(findSocketBase('a "wss://irc-ws.chat.twitch.tv" b "wss://dev-ws.toon.at/x"')).toBe('wss://dev-ws.toon.at');
  });
  it('기록에서 비밀값을 가린다', () => {
    expect(maskSecrets('/x/ABCDEFGH/y', ['ABCDEFGH'])).toBe('/x/ABC…(가림)/y');
  });
});

