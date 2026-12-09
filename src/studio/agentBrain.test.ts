import { describe, expect, it } from 'vitest';
import { detectIntent, micReminderDue, phaseOf, quoted, similar, splitCommands, suggestions, switchTarget } from './agentBrain';
import { findHelpTopic, troubleshoot, type HelpCtx } from './agentHelp';
import { findGame, pickTemplate, uniqueSceneName } from './sceneTemplates';
import { buildRecap, clock, thanksList } from './streamRecap';
import type { AudioChannel, Scene, StudioSource } from './store';
import type { Donation } from '../types';

const id = (t: string) => detectIntent(t)?.id;

describe('방송 도우미: 말 알아듣기', () => {
  it('자주 쓰는 말', () => {
    expect(id('뭐 할 수 있어?')).toBe('help');
    expect(id('방송 전 점검해 줘')).toBe('checks');
    expect(id('롤 방송 장면 만들어 줘')).toBe('scene');
    expect(id('잠깐 자리 비울게')).toBe('away');
    expect(id('화장실 좀 다녀올게 잠깐 비울게')).toBe('away');
    expect(id('돌아왔어')).toBe('back');
    expect(id('감사 못 한 후원 보여 줘')).toBe('thanks');
    expect(id('오늘 방송 정리해 줘')).toBe('recap');
    expect(id('방금 장면 저장해 줘')).toBe('clip');
    expect(id('마이크 꺼 줘')).toBe('mic');
    expect(detectIntent('마이크 켜 줘')).toEqual({ id: 'mic', muted: false });
    expect(detectIntent('알림 10분 멈춰 줘')).toEqual({ id: 'alerts', pause: true, minutes: 10 });
    expect(id('자동 최적화 해 줘')).toBe('optimize');
    expect(id('왜 끊기는지 봐 줘')).toBe('diagnose');
    expect(id('방송 종료해 줘')).toBe('stop');
    // 설정 말은 agentSettings가 본다
    expect(id('1080p 60프레임으로 바꿔 줘')).toBe('settings');
    expect(id('만 원 넘는 후원 오면 대기 화면으로 10초 바꿔 줘')).toBe('settings');
    // 자리 비움 장면 만들기는 자리 비우기가 아니다
    expect(id('자리 비움 장면 만들어 줘')).toBe('scene');
  });

  it('문제 해결: 상황마다 다른 문제로 (설정 말보다 먼저)', () => {
    expect(detectIntent('마이크 소리가 작아요')).toEqual({ id: 'trouble', topic: 'micQuiet' });
    expect(findHelpTopic('방송에 소리가 안 나가요')).toBe('noSound');
    expect(findHelpTopic('시청자들이 소리가 두 번 들린대요')).toBe('echo');
    expect(findHelpTopic('키보드 소리가 너무 들어가요')).toBe('micNoise');
    expect(findHelpTopic('게임 화면이 검게 나와요')).toBe('blackScreen');
    expect(findHelpTopic('후원 알림이 안 떠요')).toBe('noAlert');
    expect(findHelpTopic('웹캠이 안 나와요')).toBe('noWebcam');
    expect(findHelpTopic('채팅이 안 보여요')).toBe('noChat');
    expect(findHelpTopic('마이크 꺼 줘')).toBeNull();
  });

  it('공지: 따옴표 안 글자, 숨기기', () => {
    expect(quoted('공지 "오늘은 10시까지"로 바꿔 줘')).toBe('오늘은 10시까지');
    expect(detectIntent('공지 「11시에 합방해요」 띄워 줘')).toEqual({ id: 'notice', text: '11시에 합방해요', show: true });
    expect(detectIntent('공지 숨겨 줘')).toEqual({ id: 'notice', text: null, show: false });
  });

  it('한 문장에 여러 명령은 나누고, 모르는 조각이 있으면 나누지 않는다', () => {
    const known = (p: string) => detectIntent(p)?.id !== 'settings' || !!switchTarget(p);
    expect(splitCommands('마이크 끄고 대기 화면으로 바꿔 줘', known)).toEqual(['마이크 끄', '대기 화면으로 바꿔 줘']);
    expect(splitCommands('방송 전 점검해 주고 장면 만들어 줘', known)).toEqual(['방송 전 점검해 주', '장면 만들어 줘']);
    expect(splitCommands('방송하고 싶어', known)).toEqual(['방송하고 싶어']);
    expect(switchTarget('대기 화면으로 바꿔 줘')).toBe('대기');
  });

  it('못 알아들으면 비슷한 명령', () => {
    expect(similar('클립 따는 법').map((c) => c.say)).toContain('방금 장면 저장해 줘');
    expect(similar('아무말')).toEqual([]);
  });

  it('상황과 추천 말', () => {
    expect(phaseOf({ live: true, endedAt: null, now: 0 })).toBe('live');
    expect(phaseOf({ live: false, endedAt: 1000, now: 1000 + 60_000 })).toBe('after');
    expect(phaseOf({ live: false, endedAt: 1000, now: 1000 + 3600_000 })).toBe('before');
    const live = suggestions({ phase: 'live', away: true, micMuted: true, checked: false, unthanked: 3, replayOn: false });
    expect(live.map((x) => x.label)).toEqual(['돌아왔어요', '감사 인사 3명', '클립 준비 (리플레이)', '마이크 켜 줘', '왜 끊기는지 봐 줘']);
    expect(suggestions({ phase: 'before', away: false, micMuted: false, checked: true, unthanked: 0, replayOn: false })[0].label).toBe('다시 점검하기');
  });

  it('마이크 알림: 방송 중 1분 넘게 꺼져 있을 때 한 번 (자리 비움이면 안 함)', () => {
    const base = { live: true, away: false, enabled: true, mutedSince: 0, reminded: false, now: 61_000 };
    expect(micReminderDue(base)).toBe(true);
    expect(micReminderDue({ ...base, now: 30_000 })).toBe(false);
    expect(micReminderDue({ ...base, away: true })).toBe(false);
    expect(micReminderDue({ ...base, reminded: true })).toBe(false);
    expect(micReminderDue({ ...base, live: false })).toBe(false);
  });
});

describe('장면 만들기 틀', () => {
  it('게임 이름을 알아듣고 웹캠을 게임 화면의 중요한 곳 밖에 둔다', () => {
    expect(findGame('발로란트 방송')?.name).toBe('발로란트');
    const lol = pickTemplate('롤 방송 장면 만들어 줘')!;
    expect(lol.name).toBe('롤 게임');
    const cam = lol.sources.find((x) => x.kind === 'webcam')!;
    // 롤 미니맵(오른쪽 아래)을 피한다
    expect(cam.rect.x < 0.5 && cam.rect.y < 0.5).toBe(true);
    expect(lol.sources.at(-1)!.kind).toBe('game');
    expect(pickTemplate('저챗 장면 만들어 줘')!.id).toBe('talk');
    expect(pickTemplate('노래 방송 장면')!.id).toBe('music');
    expect(pickTemplate('엔딩 장면 만들어 줘')!.id).toBe('ending');
    expect(pickTemplate('장면 만들어 줘')).toBeNull();
    expect(uniqueSceneName('롤 게임', ['롤 게임', '롤 게임 2'])).toBe('롤 게임 3');
  });
});

describe('문제 해결', () => {
  const ch = (p: Partial<AudioChannel> & Pick<AudioChannel, 'id' | 'kind'>): AudioChannel => ({ name: p.id, device: '', volume: 80, muted: false, ...p });
  const src = (p: Partial<StudioSource> & Pick<StudioSource, 'id' | 'kind'>): StudioSource => ({ name: p.id, visible: true, locked: false, x: 0, y: 0, w: 1, h: 1, ...p });
  const ctx = (p: Partial<HelpCtx> = {}): HelpCtx => ({
    mixer: [ch({ id: 'mic', kind: 'mic' }), ch({ id: 'desk', kind: 'desktop' })],
    scene: { id: 's', name: '토크', sources: [src({ id: 'a', kind: 'toonAlert' }), src({ id: 'cam', kind: 'webcam' })] } as Scene,
    live: true,
    alertsPaused: false,
    usageMaster: true,
    loggedIn: true,
    ...p,
  });

  it('소리 없음: 꺼진 채널을 켜는 계획', () => {
    const r = troubleshoot('noSound', ctx({ mixer: [ch({ id: 'mic', kind: 'mic', muted: true }), ch({ id: 'desk', kind: 'desktop', volume: 5 })] }));
    expect(r.findings.filter((f) => !f.ok)).toHaveLength(2);
    expect(r.fix?.mixer).toEqual({ mic: { muted: false, volume: 80 }, desk: { volume: 70 } });
  });

  it('잡음: 없는 필터만 붙인다', () => {
    const r = troubleshoot('micNoise', ctx({ mixer: [ch({ id: 'mic', kind: 'mic', filters: [{ id: 'f', type: 'noiseSuppress', enabled: true, settings: {} }] })] }));
    expect(r.fix?.filters).toEqual([{ channelId: 'mic', types: ['noiseGate'] }]);
  });

  it('두 번 들림: 마이크 모니터링을 끈다 (위젯 소리는 그대로)', () => {
    const r = troubleshoot('echo', ctx({ mixer: [ch({ id: 'mic', kind: 'mic', monitor: 'both' }), ch({ id: 'al', kind: 'alert' })] }));
    expect(r.fix?.mixer).toEqual({ mic: { monitor: 'off' } });
  });

  it('알림이 안 뜸: 일시 정지·후원 끔·알림창 숨김을 한 번에', () => {
    const r = troubleshoot('noAlert', ctx({ alertsPaused: true, usageMaster: false, scene: { id: 's', name: '토크', sources: [src({ id: 'a', kind: 'toonAlert', visible: false })] } as Scene }));
    expect(r.fix).toMatchObject({ resumeAlerts: true, usageOn: true, sources: { a: { visible: true } } });
    expect(r.findings[0].ok).toBe(false);
  });

  it('검은 화면: 빈 장면이면 화면 캡처를 넣고, 정상이면 해 볼 일만', () => {
    expect(troubleshoot('blackScreen', ctx({ scene: { id: 's', name: '빈 장면', sources: [] } as Scene })).fix?.add).toEqual(['display']);
    const ok = troubleshoot('blackScreen', ctx({ scene: { id: 's', name: '게임', sources: [src({ id: 'g', kind: 'game' })] } as Scene }));
    expect(ok.fix).toBeNull();
    expect(ok.tips.some((t) => t.includes('관리자 권한'))).toBe(true);
  });
});

describe('후원 감사 · 방송 정리', () => {
  const T0 = 1_000_000;
  const don = (i: number, cash: number, at: number, nick = `시청자${i}`): Donation => ({ id: `d${i}`, kind: 'text', donorId: nick, nickname: nick, account: '', cash, createdAt: T0 + at, text: `메시지 ${i}` });
  const list = [don(1, 1000, 60_000), don(2, 50000, 120_000, '큰손'), don(3, 3000, 130_000), don(4, 2000, 140_000, '큰손'), don(5, 500, -60_000)];

  it('감사 목록: 방송 시작 뒤, 인사 안 한 것만, 먼저 온 순서', () => {
    const t = thanksList(list, T0, new Set(['d3']));
    expect(t.map((x) => x.id)).toEqual(['d1', 'd2', 'd4']);
    expect(t[1].amount).toBe('50,000캐시');
  });

  it('정리: 합계·많이 후원한 분·큰 후원 순간·몰린 때', () => {
    const r = buildRecap({ since: T0, until: T0 + 3600_000, donations: list, thanked: new Set(['d1']), stats: { total: 1000, dropped: 20 } });
    expect(r).toMatchObject({ count: 4, total: 56000, unthanked: 3, dropPct: 2 });
    expect(r.top[0]).toEqual({ nickname: '큰손', total: 52000, count: 2 });
    expect(r.moments.map((m) => clock(m.offsetMs))).toEqual(['1:00', '2:00']);
    expect(r.moments[1].label).toContain('큰손');
    expect(clock(3723_000)).toBe('1:02:03');
  });
});

describe('방송 도우미: 헷갈리기 쉬운 말 (검토에서 찾은 것)', () => {
  it('푸는 말은 켜기로 알아듣는다', () => {
    expect(detectIntent('마이크 음소거 풀어 줘')).toEqual({ id: 'mic', muted: false });
    expect(detectIntent('마이크 뮤트 해제해 줘')).toEqual({ id: 'mic', muted: false });
    expect(detectIntent('알림 일시 정지 풀어 줘')).toEqual({ id: 'alerts', pause: false, minutes: 0 });
    expect(detectIntent('알림 멈춘 거 다시 켜 줘')).toEqual({ id: 'alerts', pause: false, minutes: 0 });
    expect(detectIntent('마이크 꺼 줘')).toEqual({ id: 'mic', muted: true });
    expect(detectIntent('알림 5분 멈춰 줘')).toEqual({ id: 'alerts', pause: true, minutes: 5 });
    expect(detectIntent('알림 1시간 멈춰')).toEqual({ id: 'alerts', pause: true, minutes: 60 });
  });

  it('물음은 켜고 끄는 명령이 아니다', () => {
    expect(id('마이크 꺼져 있어?')).not.toBe('mic');
    expect(id('오늘 방송 시작한 지 얼마나 됐어?')).not.toBe('start');
    expect(id('방송 시작해 줘')).toBe('start');
    expect(id('방송 시작하자 지금')).toBe('start');
  });

  it('장면 바꾸기·후원 규칙은 장면 만들기가 아니다', () => {
    expect(id('게임 장면으로 바꿔 줘')).toBe('settings');
    expect(id('방송 대기 장면으로 바꿔 줘')).toBe('settings');
    expect(id('만 원 넘는 후원 오면 게임 장면으로 10초 바꿔 줘')).toBe('settings');
    expect(id('게임 방송 장면 만들어 줘')).toBe('scene');
  });

  it('문제 해결: 알맞은 원인', () => {
    expect(findHelpTopic('후원 알림 소리가 안 나요')).toBe('noAlert');
    expect(findHelpTopic('알림이 두 번 떠요')).not.toBe('echo');
    expect(findHelpTopic('목소리가 두 번 들려요')).toBe('echo');
    expect(findHelpTopic('마이크 볼륨 좀 낮춰 줘')).not.toBe('micQuiet');
    expect(findHelpTopic('마이크 소리가 작아요')).toBe('micQuiet');
  });

  it('공지 글 안의 쉼표·낱말', () => {
    expect(detectIntent('공지 "점검 후 9시 시작"으로 바꿔 줘')).toMatchObject({ id: 'notice', text: '점검 후 9시 시작' });
    expect(splitCommands('공지 "오늘은 10시까지, 내일은 쉬어요"로 바꿔 줘', () => true)).toEqual(['공지 "오늘은 10시까지, 내일은 쉬어요"로 바꿔 줘']);
    expect(splitCommands('마이크 끄고 대기 화면으로 바꿔 줘', () => true)).toHaveLength(2);
  });

  it('롤은 낱말 속 글자(컨트롤러·스크롤)에 걸리지 않는다', () => {
    expect(findGame('컨트롤러 장면 만들어 줘')?.name).not.toBe('롤');
    expect(findGame('스크롤 방송')?.name).not.toBe('롤');
    expect(findGame('롤 방송 장면 만들어 줘')?.name).toBe('롤');
  });
});
