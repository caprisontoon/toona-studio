import { describe, expect, it } from 'vitest';
import { isToonaHost, makeMasker, pathShape, summarize, type ProbeEntry } from './widgetProbe';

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
