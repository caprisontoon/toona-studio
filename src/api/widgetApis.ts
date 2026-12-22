// 위젯 종류별 서버 규칙 (받기·저장 주소, 서버 값 ↔ 스튜디오 설정 칸).
// 근거: 개발 서버 크리에이터 페이지 분석 기록(2026-12-22)과 그 페이지 스크립트의 기본값 채우기·저장 코드.
// 저장은 크리에이터 페이지와 같은 모양으로 보낸다: multipart 폼의 data 칸에 JSON(format 'data') 또는 값마다 폼 칸 하나('fields').
// 여기에 없는 위젯(뽑기 후원·벽지·크루 후원)은 스튜디오 설정 칸과 짝이 되는 서버 값이 없어 이 PC에 저장한다.
import type { ServerCall } from './toonaServer';
import type { WidgetKind } from '../studio/store';
import { type AlertPreset, byFields, getPath, setPath, type Conf, type FieldRule, type WidgetApi } from './widgetSettings';

// ------------------------------------------------------------------ 값 바꾸기

const isOn = (v: unknown) => v === 1 || v === '1' || v === true;
const FONT = 'Noto Sans CJK';

/** 켜기/끄기 (서버는 1·0) */
const flag = (local: string, server: string): FieldRule => ({ local, server, read: isOn, write: (v) => (v ? 1 : 0) });
/** 이름만 다르고 값은 같은 것 */
const same = (local: string, server: string): FieldRule => ({ local, server });
/** 숫자 */
const num = (local: string, server: string): FieldRule => ({ local, server, read: (v) => (v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined), write: Number });
/** 고르는 값 [스튜디오, 서버]. 스튜디오에 없는 서버 값은 받지 않는다 (바꾸지 않는 한 서버 값이 그대로 남는다) */
const pick = (local: string, server: string, pairs: [string, string | number][]): FieldRule => ({
  local,
  server,
  read: (v) => pairs.find((p) => String(p[1]) === String(v))?.[0],
  write: (v) => pairs.find((p) => p[0] === v)?.[1],
});

/** 흐르는 속도: 서버는 클수록 느림 (매우 느리게 100 … 매우 빠르게 10), 스튜디오는 1~5. 목록에 없는 값은 가까운 단계로 보인다 */
const FLOW = [100, 70, 50, 30, 10];
const flowSpeed = (local: string, server: string): FieldRule => ({
  local,
  server,
  read: (v) => (Number.isFinite(Number(v)) ? String(FLOW.reduce((best, x, i) => (Math.abs(x - Number(v)) < Math.abs(FLOW[best] - Number(v)) ? i : best), 0) + 1) : undefined),
  write: (v) => FLOW[Number(v) - 1],
});

/** 나타날 때·사라질 때 효과: 서버는 animate.css 이름(fadeInUp 등), 스튜디오는 큰 갈래만 */
const effect = (local: string, server: string, names: Record<string, string>): FieldRule => ({
  local,
  server,
  read: (v) => Object.keys(names).find((k) => String(v).startsWith(k)),
  write: (v) => names[String(v)],
});

/** 자동으로 감추기: 서버는 켜기(text_autohide)와 초(text_duration) 두 값, 스튜디오는 초 하나 (0 = 감추지 않음) */
const autoHide: FieldRule = {
  local: 'fadeOut',
  from: (c) => (c.text_autohide === undefined ? undefined : isOn(c.text_autohide) ? Number(c.text_duration) || 0 : 0),
  to: (v, c) => (Number(v) > 0 ? { ...c, text_autohide: 1, text_duration: Number(v) } : { ...c, text_autohide: 0 }),
};

/** 여러 서버 값을 켜기/끄기 하나로 (하나라도 켜져 있으면 켜짐) */
const flags = (local: string, keys: string[]): FieldRule => ({
  local,
  from: (c) => (keys.some((k) => c[k] !== undefined) ? keys.some((k) => isOn(c[k])) : undefined),
  to: (v, c) => ({ ...c, ...Object.fromEntries(keys.map((k) => [k, v ? 1 : 0])) }),
});

/** 글자 크기 단계(작게·보통·크게)를 여러 칸에 같이 */
const sizeStep = (keys: string[]): FieldRule => ({
  local: 'fontScale',
  from: (c) => ['small', 'normal', 'large'][Number(c[keys[0]])],
  to: (v, c) => ({ ...c, ...Object.fromEntries(keys.map((k) => [k, Math.max(0, ['small', 'normal', 'large'].indexOf(String(v)))])) }),
});

/** 메시지 속 자리 이름: 서버의 예전 이름({name}·{amount}·{value})도 스튜디오 이름으로 읽는다 */
const template = (local: string, server: string, amountOut = '{금액}'): FieldRule => ({
  local,
  server,
  read: (v) => String(v).replaceAll('{name}', '{닉네임}').replaceAll('{amount}', '{금액}').replaceAll('{value}', '{금액}'),
  write: (v) => String(v).replaceAll('{금액}', amountOut),
});

const day = (v: unknown) => /^(\d{4})[-/](\d{2})[-/](\d{2})/.exec(String(v))?.slice(1, 4).join('-');
/** 날짜: 서버는 'YYYY-MM-DD HH:mm', 스튜디오는 'YYYY-MM-DD'. 서버에는 '기한 없음'이 없어 빈 칸은 blank 날짜로 보낸다. 덜 쓴 날짜는 보내지 않는다 */
const date = (local: string, server: string, time: string, blank: string): FieldRule => ({
  local,
  server,
  read: (v) => (day(v) === blank ? '' : day(v)),
  write: (v) => (v === '' ? `${blank} ${time}` : /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(v)) ? `${v} ${time}` : undefined),
});
/** 예전 모양 날짜('2025/01/01')를 지금 모양으로 */
const fixDate = (v: unknown) => (/^\d{4}[-/]\d{2}[-/]\d{2}$/.test(String(v)) ? `${day(v)} 00:00` : v);

/** 숨길 닉네임: 서버는 줄바꿈(또는 글자 그대로 \n), 스튜디오는 쉼표 */
const lines = (v: unknown) => String(v ?? '').split(/\\n|\r?\n/).map((x) => x.trim()).filter(Boolean);
const hiddenNicks: FieldRule = {
  local: 'hiddenNicks',
  server: 'list_filter',
  read: (v) => lines(v).join(', '),
  write: (v) => String(v).split(',').map((x) => x.trim()).filter(Boolean).join('\\n'),
};

// ------------------------------------------------------------------ 받기·저장 틀

const isObj = (v: unknown): v is Conf => !!v && typeof v === 'object' && !Array.isArray(v);

/** 저장 응답: 크리에이터 페이지처럼 error가 있으면 실패. 로그인이 풀리면 200으로 HTML이 오므로 객체인지도 본다 */
const savedOk = (res: unknown) => isObj(res) && !('error' in res);

interface PageOptions {
  /** 받기: /dapi/streamer/widget_<page> */
  page: string;
  /** 저장: /dapi/streamer/submit/conf/<conf> */
  conf: string;
  rules: FieldRule[];
  /** 계정에 값이 없을 때 채우는 크리에이터 페이지 기본값 (한 번도 저장하지 않은 계정은 응답이 비어 있다) */
  defaults: Conf;
  /** 예전 모양 값을 지금 모양으로 */
  upgrade?: (c: Conf) => Conf;
  /** 값마다 폼 칸 하나로 보내는 화면: 보내는 칸 이름 (없으면 data 칸에 JSON 하나) */
  fields?: string[];
}

function page(o: PageOptions): WidgetApi {
  return {
    load: { method: 'GET', path: `/dapi/streamer/widget_${o.page}` },
    save: { method: 'POST', path: `/dapi/streamer/submit/conf/${o.conf}`, format: o.fields ? 'fields' : 'data' },
    parse(res) {
      let c = getPath(res, 'conf') ?? getPath(res, 'data.conf');
      // 한 번도 저장하지 않은 계정: conf 칸은 있는데 비어 있다 → 기본값으로 시작한다
      if (isObj(res) && !('error' in res) && (res.conf === null || res.conf === '')) c = {};
      if (!isObj(c)) return null;
      const up = o.upgrade ? o.upgrade({ ...c }) : c;
      return { ...o.defaults, ...up };
    },
    ...byFields(o.rules),
    ...(o.fields ? { encode: (c: Conf) => Object.fromEntries(o.fields!.map((k) => [k, k === 'list_filter' ? lines(c[k]).join('\n') : (c[k] ?? '')])) } : {}),
    saved: savedOk,
  };
}

const drop = (c: Conf, keys: string[]) => Object.fromEntries(Object.entries(c).filter(([k]) => !keys.includes(k)));

const CHAT_STYLE: [string, string][] = [
  ['line-none', 'singleline_borderless'],
  ['line-box', 'singleline_box'],
  ['line-simple', 'singleline_simple'],
  ['two-none', 'doubleline_borderless'],
  ['two-box', 'doubleline_box'],
  ['two-messenger', 'doubleline_messenger'],
];
const CHAT_FIELDS = ['alert_ani_begin', 'alert_ani_end', 'text_font', 'text_size', 'text_color', 'text_highlight_color_override', 'text_highlight_color', 'chatblock_style', 'text_count', 'whitename_type', 'text_autohide', 'text_duration', 'platform_hide', 'list_filter'];
const CHAT_DEFAULTS: Conf = {
  alert_ani_begin: 'fadeIn', alert_ani_end: 'fadeOut', text_font: FONT, text_size: 24, text_color: '#FFFFFF', text_highlight_color_override: 0, text_highlight_color: '#519CFF',
  chatblock_style: 'singleline_borderless', text_count: 20, whitename_type: 'auto', text_autohide: 0, text_duration: 24, platform_hide: 0, list_filter: '',
};

const EVENT_TWITCH = ['show_twitch_subs', 'show_twitch_follow', 'show_twitch_cheer', 'show_twitch_subgiftone', 'show_twitch_subgift', 'show_twitch_raid'];
const EVENT_YOUTUBE = ['show_youtube_schat', 'show_youtube_sponsor'];
const EVENT_OLD: [string, string][] = [['show_subs', 'show_twitch_subs'], ['show_follow', 'show_twitch_follow'], ['show_host', 'show_twitch_hosting'], ['show_cheer', 'show_twitch_cheer'], ['show_raid', 'show_twitch_raid'], ['show_subgift', 'show_twitch_subgift']];

const TICKER_TEMPLATES: Conf = {
  text_template_donation: '{닉네임}: {금액}캐시 기부!',
  text_template_twitch_subs: '{닉네임}님이 {개월 수}개월 구독 하셨습니다!',
  text_template_twitch_follow: '{닉네임}님이 팔로우하셨습니다!',
  text_template_twitch_cheer: '{닉네임}님이 {받은 비트 수}비트를 주셨습니다!',
  text_template_twitch_subgift: '{닉네임}님이 구독권 {구독권 수}개를 선물해주셨습니다!',
  text_template_twitch_subgiftone: '{닉네임}님이 {유저 닉네임}님에게 구독권을 선물하셨습니다!',
  text_template_twitch_raid: '{닉네임}님이 {인원수}명을 레이드 해주셨습니다!',
  text_template_youtube_schat: '{닉네임}님이 슈퍼챗으로 {금액}{화폐 기호}을 주셨습니다!',
  text_template_youtube_sponsor: '{닉네임}님이 VIP 가입해주셨습니다!!',
  text_template_youtube_subs: '{닉네임}님이 구독하셨습니다!',
  text_template_twitch_hosting: '{닉네임}님이 {인원}명을 호스팅 해주셨습니다!',
};

const MINI: Conf = {
  enabled: 1, show_name: 0, show_amount: 0, allow_text_effect: 0, allow_customized_color: 0, display_type: 'scroll', cash_min: 100, cash_min_effect: 500, text_font: FONT, text_size: 48, text_color: '#FFFFFF',
  text_highlight_color_override: 0, text_highlight_color: '#FFFFFF', ani_bubble_begin: 'fadeIn', ani_bubble_end: 'fadeOut', ani_bubble_duration: 3, ani_scroll_direction: 'right_to_left', ani_scroll_speed: 'slow', ani_scroll_position: 'randomized',
};

const RANK: Conf = {
  title_text: '후원랭킹', title_font: FONT, title_size: 24, title_color: '#000000', widget_style: 'simple', group_by: 'account', target_period: 'monthly', target_from: '2016-01-01 00:00', target_to: '2025-12-31 00:00', show_cash: 1, display_count: 5,
  template_name: '{name}', template_rank: '{rank}등', template_cash: '{amount}캐시', flow_spacing: 10, flow_speed: 20, head_font: FONT, head_size: 24, head_rank_color: '#FFFFFF', head_name_color: '#FFFFFF', tail_font: FONT, tail_size: 24, tail_rank_color: '#FFFFFF', tail_name_color: '#FFFFFF',
};

const GAME_BOX: Conf = {
  enabled: 1, background_opacity: 100, nickname_font: FONT, nickname_size_type: 1, nickname_color: '#519CFF', reword_font: FONT, reword_size_type: 1, reword_color: '#FFFFFF', queue_background_color: '#FFFFFF', queue_background_opacity: 40,
  queue_nickname_font: FONT, queue_nickname_size_type: 1, queue_reword_font: FONT, queue_reword_size_type: 1, queue_remain_font: FONT, queue_remain_size_type: 1, queue_remain_color: '#FFFFFF', donation_min: 5000, fail_ratio: 10,
};
const GAME_RULES = (min: string, ratio: string): FieldRule[] => [
  num('bgOpacity', 'background_opacity'),
  sizeStep(['nickname_size_type', 'reword_size_type']),
  same('nickColor', 'nickname_color'),
  same('prizeColor', 'reword_color'),
  num(min, 'donation_min'),
  num(ratio, 'fail_ratio'),
  { local: 'refundMinutes', server: 'refund_time', read: String, write: Number },
];

// 후원목표: 스타일마다 막대·글자 설정이 따로 있다 → 지금 고른 스타일의 값을 읽고 쓴다
const goalStyle = (c: Conf) => String(c.widget_style ?? 'default');
const goalDetail = (local: string, key: string, read: (v: unknown) => string | number | boolean, write: (v: string | number | boolean) => unknown): FieldRule => ({
  local,
  from: (c) => {
    const v = getPath(c, `detailed_conf.${goalStyle(c)}.${key}`);
    return v === undefined ? undefined : read(v);
  },
  to: (v, c) => setPath(c, `detailed_conf.${goalStyle(c)}.${key}`, write(v)),
});
const goalContent = { bar_height: 40, content_color: '#FFFFFF', content_font: FONT, content_font_size: 24, content_outline: 1 };
const goalTitled = { ...goalContent, title_color: '#FFFFFF', title_font: FONT, title_font_size: 24 };

// ------------------------------------------------------------------ 통합 알림창

/** 텍스트 후원 프리셋 목록 (번호 순) */
function textPresets(c: Conf): AlertPreset[] {
  const d = c.donation;
  if (!isObj(d)) return [];
  return Object.keys(d)
    .filter((k) => /^item\d+$/.test(k) && isObj(d[k]))
    .map((id) => {
      const p = d[id] as Conf;
      return { id, no: Number(id.slice(4)), min: Number(p.donation_min) || 0, exact: String(p.cash_type) === '1', on: p.enabled === undefined || isOn(p.enabled) };
    })
    .sort((a, b) => a.no - b.no);
}

/** 웹에서만 고를 수 있는 값(스튜디오 목록에 없는 효과 등). 화면에 '웹에서 정한 값'으로 보이고, 저장해도 서버 값을 바꾸지 않는다 */
export const WEB_VALUE = 'web';
/** 알림 최소 금액의 하한 (크리에이터 페이지와 같음) */
const PRESET_MIN_CASH = 100;

/** 규칙 하나를 프리셋 안의 값에 적용한다 (preset이 없으면 1번) */
const inPreset = (preset: string | undefined, rule: FieldRule): FieldRule => {
  const at = (c: Conf) => {
    const id = preset ?? textPresets(c)[0]?.id;
    return id && getPath(c, `donation.${id}`) !== undefined ? `donation.${id}.${rule.server}` : null;
  };
  return {
    local: rule.local,
    from: (c) => {
      const p = at(c);
      const v = p ? getPath(c, p) : undefined;
      if (v === undefined || v === null) return undefined;
      return rule.read ? (rule.read(v) ?? WEB_VALUE) : (v as string | number | boolean);
    },
    to: (v, c) => {
      if (v === WEB_VALUE) return c;
      const p = at(c);
      const out = rule.write ? rule.write(v) : v;
      return p && out !== undefined ? setPath(c, p, out) : undefined;
    },
  };
};

export interface PresetGroup {
  idx: number;
  name: string;
  active: boolean;
}
/** 텍스트 후원 프리셋 그룹 목록 (groupType 1 = 텍스트, 2 = 시그니처) */
export const PRESET_GROUPS: ServerCall = { method: 'GET', path: '/dapi/v2/preset-group/list?groupType=1' };
export function parsePresetGroups(res: unknown): PresetGroup[] | null {
  const groups = getPath(res, 'data.groups');
  if (!Array.isArray(groups)) return null;
  return groups
    .filter((g) => isObj(g) && typeof g.idx === 'number')
    .sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0))
    .map((g) => ({ idx: g.idx, name: String(g.groupName ?? ''), active: !!g.isActive }));
}
/** 쓰는 프리셋 그룹 바꾸기. 주소·값은 크리에이터 페이지 스크립트에서 확인했다 (분석 기록에 실제로 누른 요청은 없음) */
export const switchGroupCall = (idx: number): ServerCall => ({ method: 'POST', path: '/dapi/v2/preset-group/switch', json: { idx, groupType: 1 } });
/** 프리셋 그룹 API 응답: HTTP 200이어도 code가 400 이상이면 실패 */
export const groupCallOk = (res: unknown) => isObj(res) && !('error' in res) && !(Number(res.code) >= 400);

/** 지운 프리셋 목록. 저장할 때마다 비워 보낸다 (남아 있으면 같은 번호의 새 프리셋이 지워질 수 있다) */
const REMOVED = ['extra_image_removed_list', 'extra_donation_removed', 'extra_twitch_subs_removed', 'extra_twitch_subgift_removed', 'extra_twitch_hosting_removed', 'extra_twitch_cheer_removed', 'extra_twitch_raid_removed', 'extra_painting_removed', 'extra_chzzk_donation_removed', 'extra_chzzk_subs_removed'];

/** 통합 알림창 규칙. 알림 모양 칸은 고른 프리셋(기본 1번)의 값이고, 보이스·알림 종류 켜기는 계정 전체 값이다 */
const alertApiFor = (preset?: string): WidgetApi => ({
  presets: textPresets,
  forPreset: alertApiFor,
  load: { method: 'GET', path: '/dapi/streamer/widget_alertbox' },
  // 저장할 프리셋 그룹 번호를 알아야 한다 (지금 쓰는 그룹 = isActive)
  context: PRESET_GROUPS,
  save: { method: 'POST', path: '/dapi/streamer/submit/conf/alert?idx_preset_group={group}', format: 'data' },
  parse(res) {
    const c = getPath(res, 'conf');
    return isObj(c) && textPresets(c).length ? c : null;
  },
  saveVars(ctx) {
    const active = parsePresetGroups(ctx)?.find((g) => g.active);
    return active ? { group: active.idx } : null;
  },
  ...byFields([
    // 스튜디오 '글자만'은 서버에 없다 (로그인하면 고르기에서 숨긴다: catalog.ts PC_ONLY_OPTIONS)
    inPreset(preset, pick('layout', 'layout', [['above', 1], ['overlay', 2], ['side', 3]])),
    inPreset(preset, effect('effect', 'alert_ani_begin', { bounce: 'bounceIn', fade: 'fadeIn', slide: 'slideInUp' })),
    inPreset(preset, effect('effectOut', 'alert_ani_end', { fade: 'fadeOut', slide: 'slideOutUp' })),
    inPreset(preset, pick('textAnim', 'text_ani', [['pulse', 'pulse']])),
    inPreset(preset, num('duration', 'alert_remaining_time')),
    inPreset(preset, template('template', 'text_template')),
    inPreset(preset, num('fontSize', 'text_size')),
    inPreset(preset, same('highlight', 'text_highlight_color')),
    inPreset(preset, same('textColor', 'text2_color')),
    inPreset(preset, flag('presetOn', 'enabled')),
    inPreset(preset, { ...num('minAmount', 'donation_min'), write: (v) => (Number(v) >= PRESET_MIN_CASH ? Number(v) : undefined) }),
    inPreset(preset, pick('amountRule', 'cash_type', [['min', 0], ['exact', 1]])),
    inPreset(preset, num('soundVolume', 'sound_volume')),
    flag('tts', 'donation.tts.activated'),
    num('videoMax', 'donation.mediashare.duration_max'),
    // 크리에이터 페이지의 '알림 표시'. 프리셋마다 켜고 끄는 알림(텍스트·그림·치지직·트위치 구독 등)은 스위치 하나로 옮길 수 없어 이 PC에만 둔다
    ...(
      [
        ['alertVoice', 'donation.recorder'],
        ['alertVideo', 'donation.video_noti'],
        ['alertWishlist', 'wishlist'],
        ['alertVote', 'voting'],
        ['alertQuest', 'quest'],
        ['alertGift', 'gift'],
        ['alertLuckybox', 'luckybox'],
        ['alertPlay', 'playbox'],
        ['ytSuperchat', 'youtube_schat'],
        ['ytSponsor', 'youtube_sponsor'],
        ['twitchFollow', 'twitch_follow'],
        ['twitchGiftSub', 'twitch_subgiftone'],
      ] as const
    ).map(([local, at]) => flag(local, `${at}.enabled`)),
  ]),
  encode(c) {
    const media = getPath(c, 'donation.mediashare');
    // 페이지도 only_twitch는 빼고 보낸다
    const conf = isObj(media) ? setPath(c, 'donation.mediashare', drop(media, ['only_twitch'])) : c;
    return { ...conf, ...Object.fromEntries(REMOVED.map((k) => [k, []])) };
  },
  saved: savedOk,
});

// ------------------------------------------------------------------ 위젯별 규칙

/** 위젯 종류별 서버 규칙 */
export const WIDGET_API: Partial<Record<WidgetKind, WidgetApi>> = {
  toonAlert: alertApiFor(),
  toonChat: page({
    page: 'chatbox',
    conf: 'chat',
    defaults: { ...CHAT_DEFAULTS, list_filter: 'Nightbot\\nMooBot\\nStreamElements' },
    fields: CHAT_FIELDS,
    rules: [
      pick('style', 'chatblock_style', CHAT_STYLE),
      num('fontSize', 'text_size'),
      num('lines', 'text_count'),
      flag('nickColorOn', 'text_highlight_color_override'),
      same('nickColor', 'text_highlight_color'),
      pick('nickBg', 'whitename_type', [['always', 'always'], ['dark', 'auto'], ['never', 'never']]),
      autoHide,
      flag('hideIcons', 'platform_hide'),
      hiddenNicks,
    ],
  }),
  toonQr: page({
    page: 'qrcode',
    conf: 'qrcode',
    defaults: { style: 0, logo_style: 0, text_visible: 1, text_position: 0, text: '후원하기', text_font: FONT, text_color: '#519CFF', border_color: '#519CFF' },
    rules: [flag('showCaption', 'text_visible'), same('caption', 'text')],
  }),
  toonGoal: page({
    page: 'donation_goal',
    conf: 'donation_goal',
    defaults: { cash_base: 0, widget_style: 'default', show_percentage: 1, bar_color: '#519CFF', bar_background_color: '#FFFFFF', text_title: '후원 목표', detailed_conf: { default: goalTitled, 'default-single-line': goalTitled, simple: goalContent } },
    // 예전 모양(bar_style 등)으로 저장된 계정이 있다: 크리에이터 페이지도 열 때 이렇게 바꾼다
    upgrade: (c) => ({ ...drop(c, ['bar_style', 'text_color', 'text_highlight_color']), ...('date_begin' in c ? { date_begin: fixDate(c.date_begin) } : {}), ...('date_end' in c ? { date_end: fixDate(c.date_end) } : {}) }),
    rules: [
      // 스타일을 먼저 바꿔야 아래 값이 새 스타일 자리에 들어간다
      pick('layout', 'widget_style', [['standard', 'default'], ['condensed', 'default-single-line'], ['simple', 'simple']]),
      same('title', 'text_title'),
      num('current', 'cash_base'),
      num('target', 'cash_goal'),
      date('endDate', 'date_end', '00:00', '2099-12-31'),
      flag('showPercent', 'show_percentage'),
      same('barColor', 'bar_color'),
      same('barBg', 'bar_background_color'),
      goalDetail('thickness', 'bar_height', Number, Number),
      goalDetail('outline', 'content_outline', isOn, (v) => (v ? 1 : 0)),
      goalDetail('textColor', 'content_color', String, String),
    ],
  }),
  toonTotal: page({
    page: 'donation_accum',
    conf: 'accum',
    defaults: { text_title: '후원누적금액', text_content: '{value}캐시', date_begin: '2016-01-01 00:00', date_end: '2099-12-31 23:59', title_font: FONT, title_size: 24, title_color: '#FFFFFF', content_font: FONT, content_size: 24, content_color: '#519CFF' },
    rules: [
      same('title', 'text_title'),
      template('template', 'text_content', '{value}'),
      date('startDate', 'date_begin', '00:00', '2016-01-01'),
      date('endDate', 'date_end', '23:59', '2099-12-31'),
      { local: 'fontSize', from: (c) => Number(c.content_size) || undefined, to: (v, c) => ({ ...c, title_size: Number(v), content_size: Number(v) }) },
      same('titleColor', 'title_color'),
      same('valueColor', 'content_color'),
    ],
  }),
  toonRecent: page({
    page: 'donation_ticker',
    conf: 'donation_ticker',
    defaults: { alert_ani_begin: 'fadeIn', alert_ani_end: 'fadeOut', text_count: 5, text_spacing: 10, text_speed: 30, text_font: FONT, text_size: 24, text_color: '#FFFFFF', text_highlight_color: '#519CFF', ...TICKER_TEMPLATES },
    // 예전 이름의 템플릿 → 지금 이름
    upgrade: (c) => {
      const old: [string, string][] = [['text_template', 'text_template_donation'], ['text_template_subscription', 'text_template_twitch_subs'], ['text_template_follow', 'text_template_twitch_follow']];
      const moved = Object.fromEntries(old.filter(([a, b]) => c[a] && !c[b]).map(([a, b]) => [b, c[a]]));
      const kept = Object.fromEntries(Object.entries(drop(c, old.map(([a]) => a))).filter(([k, v]) => !(k in TICKER_TEMPLATES) || !!v));
      return { ...kept, ...moved };
    },
    fields: ['alert_ani_begin', 'alert_ani_end', 'text_count', 'text_spacing', 'text_speed', 'text_font', 'text_size', 'text_color', 'text_highlight_color', ...Object.keys(TICKER_TEMPLATES)],
    rules: [
      num('count', 'text_count'),
      num('gap', 'text_spacing'),
      flowSpeed('speed', 'text_speed'),
      num('fontSize', 'text_size'),
      same('textColor', 'text_color'),
      same('nickColor', 'text_highlight_color'),
      template('template', 'text_template_donation'),
    ],
  }),
  toonEvent: page({
    page: 'eventbox',
    conf: 'event',
    defaults: { ...CHAT_DEFAULTS, show_dona: 1, display_order: 'up', ...Object.fromEntries(EVENT_TWITCH.map((k) => [k, 1])), ...Object.fromEntries(EVENT_YOUTUBE.map((k) => [k, 0])) },
    upgrade: (c) => ({ ...drop(c, EVENT_OLD.map(([a]) => a)), ...Object.fromEntries(EVENT_OLD.filter(([a, b]) => a in c && !(b in c)).map(([a, b]) => [b, c[a]])) }),
    fields: ['show_dona', ...EVENT_TWITCH, ...EVENT_YOUTUBE, 'display_order', ...CHAT_FIELDS],
    rules: [
      pick('style', 'chatblock_style', CHAT_STYLE.slice(0, 5)),
      pick('order', 'display_order', [['bottomUp', 'up'], ['topDown', 'down']]),
      num('fontSize', 'text_size'),
      same('textColor', 'text_color'),
      flag('nickColorOn', 'text_highlight_color_override'),
      same('nickColor', 'text_highlight_color'),
      num('lines', 'text_count'),
      autoHide,
      flag('hideIcons', 'platform_hide'),
      flag('showDonation', 'show_dona'),
      flags('showTwitch', EVENT_TWITCH),
      flags('showYoutube', EVENT_YOUTUBE),
    ],
  }),
  toonMini: page({
    page: 'mini_donation',
    conf: 'minidona',
    defaults: MINI,
    fields: Object.keys(MINI),
    rules: [
      pick('style', 'display_type', [['scroll', 'scroll'], ['bubble', 'bubble']]),
      pick('direction', 'ani_scroll_direction', [['ltr', 'left_to_right'], ['rtl', 'right_to_left']]),
      // 서버는 6단계(slower2·slower·slow·normal·fast·faster). 스튜디오 5단계와 이름이 같은 뜻끼리 짝짓고, 'slower'는 '느리게'로 보인다
      { local: 'speed', server: 'ani_scroll_speed', read: (v) => ({ slower2: '1', slower: '2', slow: '2', normal: '3', fast: '4', faster: '5' })[String(v)], write: (v) => ['slower2', 'slow', 'normal', 'fast', 'faster'][Number(v) - 1] },
      pick('startPos', 'ani_scroll_position', [['random', 'randomized'], ['bottom', 'bottom'], ['top', 'top']]),
      num('duration', 'ani_bubble_duration'),
      flag('showAmount', 'show_amount'),
      flag('showNick', 'show_name'),
      flag('nickColorOn', 'text_highlight_color_override'),
      same('nickColor', 'text_highlight_color'),
      flag('donorColor', 'allow_customized_color'),
      num('fontSize', 'text_size'),
      same('textColor', 'text_color'),
      num('minCash', 'cash_min'),
      num('minCashColor', 'cash_min_effect'),
    ],
  }),
  toonRank: page({
    page: 'ranking',
    conf: 'ranking',
    defaults: RANK,
    fields: Object.keys(RANK),
    rules: [
      pick('style', 'widget_style', [['text', 'text'], ['scroll', 'flow'], ['simple', 'simple'], ['box', 'oneline']]),
      same('title', 'title_text'),
      pick('nameType', 'group_by', [['account', 'account'], ['nickname', 'display-name']]),
      // '기간 설정'(manual)은 스튜디오에 없다
      pick('period', 'target_period', [['today', 'daily'], ['week', 'weekly'], ['month', 'monthly'], ['quarter', 'quarter'], ['year', 'year']]),
      flag('showAmount', 'show_cash'),
      num('rows', 'display_count'),
      { local: 'fontSize', from: (c) => Number(c.tail_size) || undefined, to: (v, c) => ({ ...c, title_size: Number(v), head_size: Number(v), tail_size: Number(v) }) },
      same('titleColor', 'title_color'),
      same('firstColor', 'head_name_color'),
      same('otherColor', 'tail_name_color'),
    ],
  }),
  toonWishlist: page({
    page: 'wishlist',
    conf: 'wishlist',
    defaults: { enabled: 0, title_text: '내 위시리스트', title_font: FONT, title_size: 36, title_color: '#FFFFFF', content_size: 24, background_color: '#808080', donator_font: FONT, donator_color: '#519CFF', product_font: FONT, product_color: '#519CFF', opacity: 80, list: [] },
    // 상품은 이미지·금액·메시지가 함께 있어 이름만으로 만들거나 지울 수 없다 → 스튜디오의 상품 칸은 이 PC에만 남는다
    rules: [same('title', 'title_text'), same('background', 'background_color'), num('opacity', 'opacity'), same('titleColor', 'title_color'), same('donorColor', 'donator_color'), same('itemColor', 'product_color')],
  }),
  toonVote: page({
    page: 'voting',
    conf: 'voting',
    defaults: { enabled: 1, title_font: FONT, title_size: 36, title_color: '#FFFFFF', info_font: FONT, info_size: 24, info_color: '#FFFFFF', item_font: FONT, item_size: 24, item_color: '#FFFFFF', list: [] },
    rules: [num('fontSize', 'item_size')],
  }),
  toonQuest: page({
    page: 'quest',
    conf: 'quest',
    defaults: {
      enabled: 1, style: 2, title_size: 16, title_font: FONT, title_color: '#FFFFFF', background_color: '#000000', background_transparency: 40, time_size: 14, time_font: FONT, time_color: '#FFFFFF', bounty_size: 14, bounty_font: FONT, bounty_color: '#FFFFFF',
      bounty_minimum: 3000, bounty_cancel_ratio: 10, bounty_fail_ratio_donator: 10, bounty_fail_ratio_streamer: 10, quest_registration_delay: 60, quest_active_maximum: 5, quest_allow_time_extension: 1, quest_show_self_control_menu: 1,
    },
    upgrade: (c) => drop(c, ['name_size', 'name_font', 'name_color']),
    rules: [
      pick('style', 'style', [['fancy', 2], ['simple', 1]]),
      same('background', 'background_color'),
      num('bgOpacity', 'background_transparency'),
      same('titleColor', 'title_color'),
      same('timeColor', 'time_color'),
      same('prizeColor', 'bounty_color'),
      num('minCash', 'bounty_minimum'),
      num('cancelPenalty', 'bounty_cancel_ratio'),
      num('failPenaltyCreator', 'bounty_fail_ratio_streamer'),
      num('failPenaltyDonor', 'bounty_fail_ratio_donator'),
      num('maxCount', 'quest_active_maximum'),
      num('interval', 'quest_registration_delay'),
      flag('extendTime', 'quest_allow_time_extension'),
      flag('creatorDecide', 'quest_show_self_control_menu'),
    ],
  }),
  toonDrawing: page({
    page: 'painting',
    conf: 'painting',
    defaults: { enabled: 1, painting_action_time: 5, painting_display_time: 5, painting_time_control: 0, painting_time: 0, ink_maximum: 100, cash_per_percent: 40, painting_minimum: 1000 },
    upgrade: (c) => drop(c, ['title', 'title_position', 'ink_default']),
    rules: [
      num('playSeconds', 'painting_action_time'),
      num('showSeconds', 'painting_display_time'),
      // 켤 때 제한 시간이 30초보다 짧으면(처음엔 0) 서버가 받지 않는다 → 30분으로
      { local: 'limitOn', from: (c) => isOn(c.painting_time_control), to: (v, c) => ({ ...c, painting_time_control: v ? 1 : 0, ...(v && !(Number(c.painting_time) >= 30) ? { painting_time: 1800 } : {}) }) },
      // 서버는 초, 스튜디오는 분
      { local: 'limitMinutes', server: 'painting_time', read: (v) => (Number(v) > 0 ? Math.max(1, Math.round(Number(v) / 60)) : undefined), write: (v) => Number(v) * 60 },
      num('minCash', 'painting_minimum'),
      num('cashPerL', 'cash_per_percent'),
      num('maxInk', 'ink_maximum'),
    ],
  }),
  toonLuckybox: page({
    page: 'luckybox',
    conf: 'luckybox',
    defaults: { ...GAME_BOX, queue_nickname_color: '#000000', queue_reword_color: '#000000', refund_time: 30 },
    rules: GAME_RULES('minPrize', 'loseRate'),
  }),
  toonPlay: page({
    page: 'playbox',
    conf: 'playbox',
    defaults: {
      ...GAME_BOX, nickname_color: '#18C9FF', queue_nickname_color: '#FFFFFF', queue_reword_color: '#FFFFFF', refund_time: 60,
      multiple_choice_questions_font: FONT, multiple_choice_questions_size_type: 1, multiple_choice_questions_color: '#000000', multiple_choice_view_font: FONT, multiple_choice_view_size_type: 1, multiple_choice_view_color: '#FFFFFF',
      consonant_questions_font: FONT, consonant_questions_font_size_type: 1, consonant_questions_font_color: '#000000', consonant_hint_font: FONT, consonant_hint_size_type: 1, consonant_hint_color: '#FFFFFF',
      painting_questions_font: FONT, painting_questions_size_type: 1, painting_questions_color: '#000000', version: 1, sound_onoff: 1,
    },
    rules: [flag('bgm', 'sound_onoff'), ...GAME_RULES('minPrize', 'wrongRate')],
  }),
};
