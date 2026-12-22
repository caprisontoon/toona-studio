// 위젯별 서버 규칙 시험. 시험 데이터는 개발 서버 응답과 같은 모양의 예시 값이다 (실제 계정 값 아님).
import { describe, expect, it } from 'vitest';
import { DEFAULT_WIDGET_SETTINGS, type WidgetKind, type WidgetOptions } from '../studio/store';
import { WIDGET_API, parsePresetGroups } from './widgetApis';
import { saveCall, type Conf } from './widgetSettings';
import { encodeMultipart, fillPath } from './toonaServer';

const read = (kind: WidgetKind, conf: Conf) => {
  const api = WIDGET_API[kind]!;
  return api.fromServer(api.parse({ conf })!);
};
/** 서버 설정 conf에서 스튜디오 칸을 바꿔 저장할 때 보내는 내용 */
const send = (kind: WidgetKind, conf: Conf, change: WidgetOptions) => {
  const api = WIDGET_API[kind]!;
  const out = api.toServer(change, api.parse({ conf })!, Object.keys(change));
  const call = saveCall(api, out.conf, { group: 7 });
  return { call, skipped: out.skipped, body: (api.save.format === 'data' ? JSON.parse(call.multipart!.data) : call.multipart!) as Record<string, never> };
};

describe('위젯별 서버 규칙', () => {
  it('짝지은 이름은 모두 스튜디오 설정에 있는 이름이다', () => {
    for (const [kind, api] of Object.entries(WIDGET_API)) {
      const fields = Object.keys(DEFAULT_WIDGET_SETTINGS[kind as WidgetKind]);
      expect(api.keys.filter((k) => !fields.includes(k)), kind).toEqual([]);
      expect(new Set(api.keys).size, kind).toBe(api.keys.length);
    }
  });

  it('스튜디오 기본값을 보냈다가 받으면 같은 값이다 (통합 알림창 제외)', () => {
    for (const kind of Object.keys(WIDGET_API).filter((k) => k !== 'toonAlert') as WidgetKind[]) {
      const api = WIDGET_API[kind]!;
      const opts = DEFAULT_WIDGET_SETTINGS[kind];
      const { conf, skipped } = api.toServer(opts, api.parse({ conf: {} })!, api.keys);
      expect(skipped, kind).toEqual([]);
      expect(api.fromServer(conf), kind).toEqual(Object.fromEntries(api.keys.map((k) => [k, k === 'speed' ? String(opts[k]) : opts[k]])));
    }
  });

  it('한 번도 저장하지 않은 계정은 기본값으로, 로그인 페이지·오류는 받지 않는다', () => {
    const api = WIDGET_API.toonChat!;
    expect(api.parse({ conf: null })).toMatchObject({ text_size: 24 });
    expect(api.parse('<html></html>')).toBeNull();
    expect(api.parse({ error: 'x' })).toBeNull();
    expect(WIDGET_API.toonAlert!.parse({ conf: null })).toBeNull();
  });

  it('채팅: 값마다 폼 칸 하나, 숨길 닉네임은 줄바꿈으로 보낸다', () => {
    const conf = { chatblock_style: 'singleline_simple_align', list_filter: 'BotA\\nBotB', text_autohide: 0, text_duration: 24, text_count: 8, text_font: 'Jeju Gothic', idx: 3 };
    expect(read('toonChat', conf)).toMatchObject({ hiddenNicks: 'BotA, BotB', fadeOut: 0, lines: 8 });
    // 스튜디오에 없는 스타일은 받지 않고, 다른 칸을 저장할 때도 그대로 둔다
    expect(read('toonChat', conf)).not.toHaveProperty('style');
    const { body } = send('toonChat', conf, { fadeOut: 10, hiddenNicks: 'BotA, BotC,' });
    expect(body).toMatchObject({ chatblock_style: 'singleline_simple_align', list_filter: 'BotA\nBotC', text_autohide: '1', text_duration: '10', text_font: 'Jeju Gothic' });
    expect(body).not.toHaveProperty('idx');
  });

  it('QR은 data 안에 conf가 있다', () => {
    expect(WIDGET_API.toonQr!.parse({ data: { conf: { text: '후원' } } })).toMatchObject({ text: '후원', text_visible: 1 });
  });

  it('후원목표: 고른 스타일의 값을 읽고 쓴다', () => {
    const conf = { widget_style: 'simple', date_end: '2025/01/01', cash_goal: 1000, detailed_conf: { default: { bar_height: 40, x: 1 }, simple: { bar_height: 20 } } };
    expect(read('toonGoal', conf)).toMatchObject({ layout: 'simple', thickness: 20, endDate: '2025-01-01' });
    const { body } = send('toonGoal', conf, { layout: 'standard', thickness: 64, endDate: '' });
    expect(body).toMatchObject({ widget_style: 'default', date_end: '2099-12-31 00:00', detailed_conf: { default: { bar_height: 64, x: 1 }, simple: { bar_height: 20 } } });
  });

  it('덜 쓴 날짜는 보내지 않는다', () => {
    expect(send('toonTotal', {}, { endDate: '2026-1' }).skipped).toEqual(['endDate']);
    expect(send('toonTotal', {}, { endDate: '2026-12-31', template: '총 {금액}' }).body).toMatchObject({ date_end: '2026-12-31 23:59', text_content: '총 {value}' });
  });

  it('흐르는 속도는 가까운 단계로 보이고, 바꾸지 않으면 서버 값 그대로 보낸다', () => {
    expect(read('toonRecent', { text_speed: 45 })).toMatchObject({ speed: '3' });
    expect(send('toonRecent', { text_speed: 45 }, { count: 7 }).body).toMatchObject({ text_speed: '45', text_count: '7' });
  });

  it('이벤트: 예전 이름을 옮기고 플랫폼 스위치는 한꺼번에 켜고 끈다', () => {
    const { body } = send('toonEvent', { show_follow: 1, show_twitch_subs: 1 }, { showTwitch: false });
    expect(body).toMatchObject({ show_twitch_follow: '0', show_twitch_raid: '0', show_dona: '1' });
    expect(body).not.toHaveProperty('show_follow');
  });

  it('그림: 제한 시간을 켤 때 30초보다 짧으면 30분으로 (서버가 받지 않는 값)', () => {
    expect(send('toonDrawing', { painting_time: 0 }, { limitOn: true }).body).toMatchObject({ painting_time_control: 1, painting_time: 1800 });
    expect(send('toonDrawing', { painting_time: 600 }, { limitOn: true }).body).toMatchObject({ painting_time: 600 });
  });

  it('위시리스트: 상품 목록은 건드리지 않는다', () => {
    const list = [{ name: '예시 상품', cash: 1000 }];
    expect(send('toonWishlist', { list }, { title: '새 제목' }).body).toMatchObject({ title_text: '새 제목', list });
  });

  it('통합 알림창: 1번 텍스트 프리셋만 바꾸고 나머지는 그대로, 활성 프리셋 그룹에 저장한다', () => {
    const conf = {
      donation: { item2: { text_size: 20 }, item1: { text_size: 36, layout: 2, text_template: '{name}님 {amount}원' }, tts: { activated: 1, voice: 'v' }, mediashare: { duration_max: 300, only_twitch: 0 } },
      voting: { enabled: 0, layout: 1 },
      extra_painting_removed: ['item2'],
    };
    expect(read('toonAlert', conf)).toEqual({ layout: 'overlay', fontSize: 36, template: '{닉네임}님 {금액}원', tts: true, videoMax: 300, alertVote: false });
    const { body, call, skipped } = send('toonAlert', conf, { fontSize: 50, alertVote: true, layout: 'text' });
    expect(skipped).toEqual(['layout']);
    expect(body).toMatchObject({ donation: { item1: { text_size: 50, layout: 2 }, item2: { text_size: 20 }, tts: { voice: 'v' }, mediashare: { duration_max: 300 } }, voting: { enabled: 1, layout: 1 }, extra_painting_removed: [] });
    expect(fillPath(call.path, call.vars!)).toBe('/dapi/streamer/submit/conf/alert?idx_preset_group=7');
    const vars = WIDGET_API.toonAlert!.saveVars!;
    expect(vars({ data: { groups: [{ idx: 1, isActive: false }, { idx: 2, isActive: true }] } })).toEqual({ group: 2 });
    expect(vars({ data: { groups: [] } })).toBeNull();
  });

  it('통합 알림창 프리셋: 목록을 읽고, 고른 프리셋만 고친다', () => {
    const conf = { donation: { item2: { donation_min: 5000, cash_type: 1, enabled: 0, layout: 9, text_size: 20 }, item1: { donation_min: 1000, cash_type: 0, enabled: 1, text_size: 36 }, tts: {} } };
    const base = WIDGET_API.toonAlert!;
    expect(base.presets!(conf)).toEqual([{ id: 'item1', no: 1, min: 1000, exact: false, on: true }, { id: 'item2', no: 2, min: 5000, exact: true, on: false }]);
    const second = base.forPreset!('item2');
    // 스튜디오에 없는 값(layout 9)은 '웹에서 정한 값'으로 보이고 그대로 남는다
    expect(second.fromServer(conf)).toMatchObject({ presetOn: false, minAmount: 5000, amountRule: 'exact', layout: 'web', fontSize: 20 });
    const r = second.toServer({ presetOn: true, minAmount: 50, fontSize: 24, layout: 'web' }, conf, ['presetOn', 'minAmount', 'fontSize', 'layout']);
    expect(r.skipped).toEqual(['minAmount']); // 100캐시보다 작으면 서버가 받지 않는다
    expect(r.conf).toMatchObject({ donation: { item1: { text_size: 36, enabled: 1 }, item2: { donation_min: 5000, enabled: 1, layout: 9, text_size: 24 } } });
  });

  it('프리셋 그룹 목록: 순서대로, 모양이 다르면 null', () => {
    const groups = [{ idx: 2, groupName: '둘', sortOrder: 1, isActive: true }, { idx: 1, groupName: '하나', sortOrder: 0, isActive: false }];
    expect(parsePresetGroups({ code: 200, data: { groups } })).toEqual([{ idx: 1, name: '하나', active: false }, { idx: 2, name: '둘', active: true }]);
    expect(parsePresetGroups({ code: 500, message: 'x' })).toBeNull();
  });

  it('multipart 본문', () => {
    expect(encodeMultipart({ a: '1', 'b"': '한글\n둘째 줄' }, 'X')).toBe('--X\r\nContent-Disposition: form-data; name="a"\r\n\r\n1\r\n--X\r\nContent-Disposition: form-data; name="b%22"\r\n\r\n한글\n둘째 줄\r\n--X--\r\n');
  });
});
