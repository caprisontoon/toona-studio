// 실제 방송 채팅 수신: 트위치 IRC·치지직 채팅 메시지 → 채팅 위젯 메시지(ChatMsg).
// 기존 설치형 리모컨은 채팅을 받지 않아서, 리뉴얼은 플랫폼 공개 채팅에 읽기 전용으로 직접 붙는다.
// 접속은 설치형 메인 프로세스(electron/chat.ts)가 하고, 여기는 메시지 해석만 한다 (테스트 가능).
import type { ChatMsg, Fragment } from './engine';

const BOTS = new Set(['nightbot', 'streamelements', 'moobot', 'fossabot', 'wizebot', 'streamlabs', 'botisimo', 'ssakdook']);

// ------------------------------------------------------------------ 트위치 IRC

export interface IrcLine {
  tags: Record<string, string>;
  prefix: string;
  command: string;
  params: string[];
}

/** IRC 한 줄: @tags :prefix COMMAND params :trailing */
export function parseIrc(line: string): IrcLine | null {
  let rest = line.replace(/\r$/, '');
  if (!rest) return null;
  const tags: Record<string, string> = {};
  if (rest.startsWith('@')) {
    const sp = rest.indexOf(' ');
    for (const kv of rest.slice(1, sp).split(';')) {
      const i = kv.indexOf('=');
      const k = i < 0 ? kv : kv.slice(0, i);
      const v = i < 0 ? '' : kv.slice(i + 1).replace(/\\s/g, ' ').replace(/\\:/g, ';').replace(/\\\\/g, '\\');
      tags[k] = v;
    }
    rest = rest.slice(sp + 1);
  }
  let prefix = '';
  if (rest.startsWith(':')) {
    const sp = rest.indexOf(' ');
    prefix = rest.slice(1, sp);
    rest = rest.slice(sp + 1);
  }
  const ti = rest.indexOf(' :');
  const trailing = ti >= 0 ? rest.slice(ti + 2) : null;
  const head = (ti >= 0 ? rest.slice(0, ti) : rest).split(' ').filter(Boolean);
  const [command, ...params] = head;
  if (trailing !== null) params.push(trailing);
  return { tags, prefix, command: command ?? '', params };
}

/** 트위치 emotes 태그(25:0-4,12-16/1902:6-10)로 메시지를 글자·그림 조각으로 나눈다 (글자 위치는 코드포인트 기준) */
export function twitchFragments(text: string, emotesTag: string): Fragment[] {
  const chars = Array.from(text);
  const ranges: { start: number; end: number; id: string }[] = [];
  for (const part of (emotesTag ?? '').split('/').filter(Boolean)) {
    const [id, pos] = part.split(':');
    for (const r of (pos ?? '').split(',')) {
      const [a, b] = r.split('-').map(Number);
      if (Number.isFinite(a) && Number.isFinite(b)) ranges.push({ start: a, end: b, id });
    }
  }
  ranges.sort((x, y) => x.start - y.start);
  const out: Fragment[] = [];
  let i = 0;
  for (const r of ranges) {
    if (r.start < i) continue;
    if (r.start > i) out.push({ type: 'text', text: chars.slice(i, r.start).join('') });
    out.push({ type: 'image', url: `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(r.id)}/default/dark/1.0`, name: chars.slice(r.start, r.end + 1).join('') });
    i = r.end + 1;
  }
  if (i < chars.length) out.push({ type: 'text', text: chars.slice(i).join('') });
  return out.length ? out : [{ type: 'text', text }];
}

/** PRIVMSG → 채팅 메시지. 다른 명령이면 null */
export function twitchToChat(l: IrcLine, now = Date.now()): ChatMsg | null {
  if (l.command !== 'PRIVMSG') return null;
  let text = l.params[1] ?? '';
  // /me 메시지
  const action = /^\u0001ACTION (.*)\u0001$/.exec(text);
  if (action) text = action[1];
  const login = l.prefix.split('!')[0] ?? '';
  const badges = Object.fromEntries((l.tags.badges ?? '').split(',').filter(Boolean).map((b) => b.split('/') as [string, string]));
  const info = Object.fromEntries((l.tags['badge-info'] ?? '').split(',').filter(Boolean).map((b) => b.split('/') as [string, string]));
  const roles = ['broadcaster', 'moderator', 'vip', 'subscriber', 'artist-badge', 'bits', 'turbo', 'premium']
    .filter((k) => badges[k] !== undefined)
    .map((k) => (k === 'artist-badge' ? 'artist' : k === 'premium' ? 'prime' : k));
  const months = Number(info.subscriber ?? badges.subscriber);
  return {
    id: `tw:${l.tags.id ?? `${now}-${Math.random().toString(36).slice(2, 8)}`}`,
    platform: 'twitch',
    type: 'chat',
    user: {
      id: l.tags['user-id'] ?? login,
      nickname: l.tags['display-name'] || login,
      color: l.tags.color || null,
      roles,
      subMonths: Number.isFinite(months) && months > 0 ? months : null,
      toonationTier: null,
      isBot: BOTS.has(login.toLowerCase()),
    },
    message: { text, fragments: twitchFragments(text, l.tags.emotes ?? '') },
    t: Number(l.tags['tmi-sent-ts']) || now,
  };
}

// ------------------------------------------------------------------ 치지직

const CHZZK_ROLE: Record<string, string> = {
  streamer: 'streamer',
  streaming_channel_owner: 'streamer',
  streaming_channel_manager: 'channelmgr',
  streaming_chat_manager: 'chatmgr',
  manager: 'channelmgr',
};

const parseJson = (v: unknown): Record<string, unknown> => {
  if (v && typeof v === 'object') return v as Record<string, unknown>;
  if (typeof v !== 'string' || !v) return {};
  try {
    const o = JSON.parse(v);
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
};

/** 치지직 메시지 속 {:이름:}을 extras.emojis(이름 → 그림 주소)로 바꾼다 */
export function chzzkFragments(text: string, emojis: Record<string, unknown>): Fragment[] {
  const out: Fragment[] = [];
  for (const part of text.split(/(\{:[^:{}]+:\})/g)) {
    if (!part) continue;
    const m = /^\{:([^:{}]+):\}$/.exec(part);
    const url = m ? emojis[m[1]] : undefined;
    out.push(typeof url === 'string' ? { type: 'image', url, name: m![1] } : { type: 'text', text: part });
  }
  return out.length ? out : [{ type: 'text', text }];
}

/** 치지직 채팅(cmd 93101)·후원(93102) 본문 한 건 → 채팅 메시지 */
export function chzzkToChat(item: Record<string, unknown>, now = Date.now()): ChatMsg | null {
  const text = typeof item.msg === 'string' ? item.msg : typeof item.content === 'string' ? item.content : '';
  if (!text) return null;
  const profile = parseJson(item.profile);
  const extras = parseJson(item.extras);
  const uid = String(item.uid ?? item.userId ?? '');
  const prop = (profile.streamingProperty ?? {}) as { subscription?: { accumulativeMonth?: number }; nicknameColor?: { colorCode?: string } };
  const roles = [CHZZK_ROLE[String(profile.userRoleCode ?? '')]].filter(Boolean) as string[];
  if (prop.subscription) roles.push('subscriber');
  if (profile.verifiedMark) roles.push('verified');
  const color = prop.nicknameColor?.colorCode && /^#?[0-9a-f]{6}$/i.test(prop.nicknameColor.colorCode) ? `#${prop.nicknameColor.colorCode.replace('#', '')}` : null;
  const time = Number(item.msgTime ?? item.messageTime);
  return {
    id: `cz:${uid}:${Number.isFinite(time) ? time : now}:${text.length}`,
    platform: 'chzzk',
    type: 'chat',
    user: {
      id: uid,
      nickname: String(profile.nickname ?? '익명'),
      color,
      roles,
      subMonths: prop.subscription?.accumulativeMonth ?? null,
      toonationTier: null,
      isBot: false,
    },
    message: { text, fragments: chzzkFragments(text, (extras.emojis ?? {}) as Record<string, unknown>) },
    t: Number.isFinite(time) && time > 0 ? time : now,
  };
}
