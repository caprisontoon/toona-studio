import { describe, expect, it } from 'vitest';
import { isAuthPath, isChearHost, isToonaHost, makeMasker, pathShape, shapeOnly, summarize, type ProbeEntry } from './widgetProbe';

const HASH = 'a1B2c3D4e5F6g7H8i9J0kLmN'; // 24자
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF123456';

describe('widgetProbe 비밀값 가리기', () => {
  it('세션 해시·토큰은 이름으로 바꾼다', () => {
    const m = makeMasker({ hash: HASH, jwt: JWT });
    expect(m.url(`https://dev.toon.at/dapi/v2/configure/streamer/fetch/alertbox_conf/${HASH}`)).toBe('https://dev.toon.at/dapi/v2/configure/streamer/fetch/alertbox_conf/{hash}');
    expect(m.text(`Bearer ${JWT}`)).toBe('Bearer {jwt}');
  });

  it('그 밖의 긴 무작위 값은 같은 값이면 같은 이름으로 바꾼다', () => {
    const m = makeMasker({ hash: HASH });
    const other = 'Zx9Yw8Vu7Ts6Rq5Po4Nm3Lk2J';
    const out = m.text(`/widget/goal/${other} 와 /widget/rank/${other}`);
    expect(out).toBe('/widget/goal/{key1} 와 /widget/rank/{key1}');
    expect(m.legend()['{key1}']).toBe(`${other.length}자`);
  });

  it('글자만 있는 긴 이름(설정 키)은 그대로 둔다', () => {
    const m = makeMasker({});
    expect(m.text('enabled_roulette_v2_volume_setting_name')).toBe('enabled_roulette_v2_volume_setting_name');
  });

  it('비밀번호·토큰 이름의 값은 *** 로 가린다', () => {
    const m = makeMasker({});
    expect(m.text('{"password":"abc","font":"Pretendard"}')).toBe('{"password":"***","font":"Pretendard"}');
    expect(m.text('https://dev.toon.at/x?token=abc&size=3')).toBe('https://dev.toon.at/x?token=***&size=3');
  });

  it('헤더는 정해진 것만 값을 남긴다', () => {
    const m = makeMasker({});
    expect(m.headers({ Cookie: 'sid=1', 'Content-Type': 'application/json', 'X-CSRF-TOKEN': 'zzz' })).toEqual({ cookie: '(값 가림)', 'content-type': 'application/json', 'x-csrf-token': '(값 가림)' });
  });
});

describe('widgetProbe 기타', () => {
  it('투네이션 주소만 기록한다', () => {
    expect(isToonaHost('dev.toon.at')).toBe(true);
    expect(isToonaHost('devapi.toon.at')).toBe(true);
    expect(isToonaHost('fonts.googleapis.com')).toBe(false);
    expect(isToonaHost('nottoon.at')).toBe(false);
  });

  it('경로 모양은 이름 붙은 값을 유지하고 긴 숫자를 묶는다', () => {
    expect(pathShape('https://dev.toon.at/dapi/x/{hash}?a=1')).toBe('dev.toon.at/dapi/x/{hash}');
    expect(pathShape('https://dev.toon.at/streamer/alert/replay/638700000000000000/1')).toBe('dev.toon.at/streamer/alert/replay/{숫자}/1');
  });

  it('요약은 경로 모양별로 묶는다', () => {
    const e = (n: number, method: string, shape: string, page: string): ProbeEntry => ({ n, at: '', page, kind: 'request', method, shape });
    expect(summarize([e(1, 'GET', 'a', '/dashboard/alertbox'), e(2, 'POST', 'a', '/dashboard/alertbox'), e(3, 'GET', 'b', '/dashboard/goal')])).toEqual([
      { shape: 'a', methods: ['GET', 'POST'], count: 2, pages: ['/dashboard/alertbox'] },
      { shape: 'b', methods: ['GET'], count: 1, pages: ['/dashboard/goal'] },
    ]);
  });
});

describe('치어 기록 (엄격하게 가리기)', () => {
  const KEY = 'ab12-cd34-ef56';
  const leak = (raw: string) => {
    const m = makeMasker({}, true);
    return m.finalize(m.text(raw));
  };

  it.each([
    ['JSON', `{"streamKey":"${KEY}","title":"방송"}`],
    ['글자 안의 JSON', `1:["$","div",{"data":"{\\"streamKey\\":\\"${KEY}\\"}"}]`],
    ['이름과 값이 나뉜 것', `{"name":"stream_key","value":"${KEY}"}`],
    ['송출 주소 뒤', `{"url":"rtmp://ingest.example.com/live/${KEY}"}`],
    ['SRT 주소', `{"url":"srt://ingest.example.com:9000?streamid=${KEY}"}`],
    ['폼 첫 칸', `streamKey=${KEY}&title=a`],
  ])('스트림 키를 가린다: %s', (_name, raw) => {
    expect(leak(raw)).not.toContain(KEY);
  });

  it('한 번 가린 값은 이름 없는 자리에 남아 있어도 지운다', () => {
    const m = makeMasker({}, true);
    const saved = [m.text(`["${KEY}"]`), m.text(`{"streamKey":"${KEY}"}`)].join('\n');
    expect(m.finalize(saved)).not.toContain(KEY);
  });

  it('치어 키·토큰·이메일·전화번호를 가리고 필요한 정보는 남긴다', () => {
    const out = leak('{"a":"chk_live_abcdef","b":"eyJh.eyJz.sig","c":"me@example.com","phone":1012345678,"title":"방송 제목","server":"rtmp://ingest.example.com/live"}');
    for (const v of ['chk_live', 'eyJh', 'me@example', '1012345678']) expect(out).not.toContain(v);
    expect(out).toContain('"title":"방송 제목"');
    expect(out).toContain('rtmp://ingest.example.com/live"');
  });

  it('로그인 요청은 칸 이름과 종류만 남긴다', () => {
    expect(isAuthPath('/api/v1/auth/login')).toBe(true);
    expect(isAuthPath('/api/v1/channel/broadcast')).toBe(false);
    expect(shapeOnly('{"user":{"id":7,"nick":"가"},"list":[{"x":true}]}')).toBe('{"user":{"id":"number","nick":"string"},"list":[{"x":"boolean"}]}');
    expect(shapeOnly('id=a&pw=b')).not.toContain('pw=b');
  });

  it('개발 서버만 기록한다', () => {
    expect(isChearHost('dev.chear.live')).toBe(true);
    expect(isChearHost('api.dev.chear.live')).toBe(true);
    for (const h of ['chear.live', 'www.chear.live', 'player.chear.live', 'dev.chear.live.example.com']) expect(isChearHost(h)).toBe(false);
  });
});
