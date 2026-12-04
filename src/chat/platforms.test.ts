import { describe, expect, it } from 'vitest';
import { chzzkToChat, parseIrc, twitchFragments, twitchToChat } from './platforms';
import { channelsFrom } from '../api/toonaServer';
import { chzzkEmojisFrom, gameFromSocket, gamesFrom } from '../api/serverWidgets';
import { splitEmotes } from '../components/EmoteText';

describe('트위치 IRC', () => {
  const line = '@badge-info=subscriber/8;badges=broadcaster/1,subscriber/0;color=#FF0000;display-name=치즈냥;emotes=25:0-4;id=abc;tmi-sent-ts=1700000000000;user-id=42 :cheese!cheese@cheese.tmi.twitch.tv PRIVMSG #chan :Kappa 안녕하세요';
  it('태그·명령·본문', () => {
    const l = parseIrc(line)!;
    expect(l.command).toBe('PRIVMSG');
    expect(l.params).toEqual(['#chan', 'Kappa 안녕하세요']);
    expect(l.tags['display-name']).toBe('치즈냥');
  });
  it('채팅 메시지로', () => {
    const m = twitchToChat(parseIrc(line)!)!;
    expect(m).toMatchObject({ id: 'tw:abc', platform: 'twitch', t: 1700000000000, user: { nickname: '치즈냥', color: '#FF0000', roles: ['broadcaster', 'subscriber'], subMonths: 8 } });
    expect(m.message.fragments[0]).toMatchObject({ type: 'image', name: 'Kappa' });
    expect(m.message.fragments[1]).toEqual({ type: 'text', text: ' 안녕하세요' });
  });
  it('PING 등 다른 명령은 채팅이 아니다', () => {
    expect(twitchToChat(parseIrc('PING :tmi.twitch.tv')!)).toBeNull();
    expect(twitchFragments('abc', '')).toEqual([{ type: 'text', text: 'abc' }]);
  });
});

describe('치지직 채팅', () => {
  it('프로필·이모지', () => {
    const m = chzzkToChat({ uid: 'u1', msg: '하이 {:d_1:}', msgTime: 1700000000000, profile: JSON.stringify({ nickname: '치지', userRoleCode: 'streaming_chat_manager', streamingProperty: { subscription: { accumulativeMonth: 3 }, nicknameColor: { colorCode: 'AABBCC' } } }), extras: JSON.stringify({ emojis: { d_1: 'https://e/1.png' } }) })!;
    expect(m.user).toMatchObject({ nickname: '치지', roles: ['chatmgr', 'subscriber'], subMonths: 3, color: '#AABBCC' });
    expect(m.message.fragments).toEqual([{ type: 'text', text: '하이 ' }, { type: 'image', url: 'https://e/1.png', name: 'd_1' }]);
  });
});

describe('연결 계정·이모지·게임', () => {
  it('연결 계정 → 채널', () => {
    expect(channelsFrom({ linked_accounts: [{ type: 1, account: 'https://www.twitch.tv/CheeseCat' }, { type: 8, account: 'https://chzzk.naver.com/live/0123456789abcdef0123456789abcdef' }, { type: 2, account: 'https://www.youtube.com/channel/UC123' }] })).toEqual({ twitch: 'cheesecat', chzzk: '0123456789abcdef0123456789abcdef', youtube: 'UC123' });
  });
  it('치지직 이모지 목록', () => {
    expect(chzzkEmojisFrom({ code: 0, data: { emojiPacks: [{ emojis: [{ emojiId: 'a_1', imageUrl: 'https://x/a.png' }] }], subscriptionEmojiPacks: [{ emojis: [{ emojiId: 'b', imageUrl: 'https://x/b.png' }] }] } })).toEqual({ a_1: 'https://x/a.png', b: 'https://x/b.png' });
    expect(splitEmotes('A#emote:25B{:a_1:}C', { a_1: 'https://x/a.png' })).toEqual([
      { type: 'text', text: 'A' },
      { type: 'img', src: 'https://static-cdn.jtvnw.net/emoticons/v1/25/1.0', alt: '#emote:25' },
      { type: 'text', text: 'B' },
      { type: 'img', src: 'https://x/a.png', alt: '{:a_1:}' },
      { type: 'text', text: 'C' },
    ]);
  });
  it('게임 후원', () => {
    expect(gamesFrom({ code: 200, data: [{ donationId: 7, displayName: '겜', donatorAccount: 'g@x.com', amount: 5000, applicationName: '1', characterServerName: '서버1', characterName: '캐릭', productName: '물약', quantity: 3 }] })[0]).toMatchObject({ id: 'g:7', kind: 'game', cash: 5000, quantity: 3, game: { name: 'DK모바일 리본', server: '서버1', character: '캐릭', item: '물약' } });
    expect(gameFromSocket({ account: 'a', name: 'n', amount: 1000, game: { idx_game: 9, game_type: 'X', item_name: 'I', item_count: 1, character_name: 'C', server_name: 'S' } })).toMatchObject({ id: 'g:9', game: { name: 'X', item: 'I' } });
  });
});
