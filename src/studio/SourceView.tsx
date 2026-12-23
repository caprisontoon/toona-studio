// 소스 모양 그리기 (미리보기·위젯 설정 창·위젯 갤러리가 같이 쓴다).
// 캡처 소스는 아직 실제 화면이 아니라 모양만 그린다 (OBS 엔진 단계에서 실제 화면으로 바뀐다).
// 투네이션 위젯은 로그인한 계정의 데이터(후원·채팅·크루·투표)로 움직이고, 모양은 위젯 설정(계정 단위)을 따른다.
import { AppWindow, Box, Brush, Clapperboard, Film, Gamepad2, Globe, Image as ImageIcon, Video } from 'lucide-react';
import { Component, createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { logError } from '../components/AppErrorBoundary';
import symbol64 from '../assets/brand/toonation-symbol-64.png';
import { useData } from '../lib/hooks';
import { KIND_LABEL } from '../lib/donation';
import type { DonationKind } from '../types';
import { useStore } from '../state/store';
import { DEFAULT_WIDGET_SETTINGS, KIND_META, studioStore, type StudioSource, type WidgetKind, type WidgetOptions } from './store';
import { XfSourceView } from './XfSourceView';

/** 크기에 맞춰 커지는 글자: 화면 높이 기준 (container query 단위). 화면 = containerType: size 인 상자 */
export const cq = (px: number) => `min(${(px / 1080) * 100}cqh, ${(px / 1080) * 100}cqw)`;

function Label({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ fontSize: cq(22), left: cq(26), bottom: cq(26) }} className="absolute text-white/45 font-semibold">
      {children}
    </span>
  );
}

/**
 * 편집 화면에서 투네이션 위젯 자리를 어떻게 그릴지.
 * - sample: 스튜디오가 그린 예시 (체험용 목업, 목업의 방송 화면)
 * - outline: 점선 상자와 이름만 (서버 모드. 실제 위젯은 엔진 화면에만 있어서 가짜 후원 대신 자리만 보인다)
 * - blank: 아무것도 안 그림 (위에 엔진의 실제 화면이 겹치는 곳. 메뉴가 열려 엔진 화면이 잠깐 숨어도 가짜가 비치지 않게)
 */
export const WidgetSlotContext = createContext<'sample' | 'outline' | 'blank'>('sample');

function WidgetSlot({ kind }: { kind: WidgetKind }) {
  const slot = useContext(WidgetSlotContext);
  if (slot === 'sample') return <WidgetView kind={kind} />;
  if (slot === 'blank') return null;
  return (
    <div data-testid="widget-outline" className="w-full h-full border border-dashed border-white/30 flex items-center justify-center overflow-hidden">
      <span style={{ fontSize: cq(24) }} className="font-semibold text-white/45 truncate">{KIND_META[kind].label}</span>
    </div>
  );
}

export function SourceView({ src }: { src: StudioSource }) {
  const o = src.options ?? {};
  switch (src.kind) {
    case 'game':
      return (
        <div className="relative w-full h-full bg-[radial-gradient(circle_at_50%_45%,#1d4a2b,#102a19_55%,#0b1d11)] flex items-center justify-center text-white/30">
          <Gamepad2 style={{ width: cq(110), height: cq(110) }} strokeWidth={1.5} />
        </div>
      );
    case 'display':
    case 'window':
      return (
        <div className="relative w-full h-full bg-[linear-gradient(160deg,#1d2638,#151b28)] flex items-center justify-center text-white/20">
          {src.kind === 'window' && <AppWindow style={{ width: cq(100), height: cq(100) }} strokeWidth={1.5} />}
          <Label>{src.kind === 'display' ? `화면 캡처${o.target ? ` · ${o.target}` : ''}` : `창 캡처${o.target ? ` · ${o.target}` : ''}`}</Label>
        </div>
      );
    case 'webcam':
      return (
        <div className="relative w-full h-full rounded-[1.4cqh] overflow-hidden bg-[#2b303d] flex items-center justify-center text-white/45">
          <Video style={{ width: cq(80), height: cq(80) }} strokeWidth={1.5} />
          {src.w > 0.3 && <Label>웹캠</Label>}
        </div>
      );
    case 'image':
      return (
        <div className="w-full h-full bg-[linear-gradient(135deg,#2a1e3a,#1b1530_60%,#14121f)] flex items-center justify-center text-white/25">
          <ImageIcon style={{ width: cq(90), height: cq(90) }} strokeWidth={1.5} />
        </div>
      );
    case 'media':
      return (
        <div className="w-full h-full bg-[linear-gradient(135deg,#1e2a3a,#141c2a_60%,#0f141f)] flex flex-col items-center justify-center gap-[3%] text-white/30">
          <Film style={{ width: cq(80), height: cq(80) }} strokeWidth={1.5} />
          {o.target ? <span style={{ fontSize: cq(20) }} className="font-semibold truncate max-w-[90%]">{String(o.target)}</span> : null}
        </div>
      );
    case 'color':
      return <div className="w-full h-full" style={{ background: typeof o.color === 'string' ? o.color : '#1f2937' }} />;
    case 'browser':
      return (
        <div className="relative w-full h-full bg-[#1a1f2b]/90 border border-white/10 flex flex-col items-center justify-center gap-[3%] text-white/40">
          <Globe style={{ width: cq(70), height: cq(70) }} strokeWidth={1.5} />
          <span style={{ fontSize: cq(20) }} className="font-semibold truncate max-w-[90%]">{String(o.url ?? '')}</span>
        </div>
      );
    case 'scene':
      return <NestedScene sceneId={typeof o.scene === 'string' ? o.scene : ''} />;
    case 'text':
      return (
        <div style={{ fontSize: cq(Number(o.fontSize ?? 44)), color: String(o.color ?? '#ffffff') }} className="w-full h-full flex items-center justify-center font-black [text-shadow:0_2px_6px_rgba(0,0,0,.8)] text-center leading-tight">
          {String(o.text ?? '')}
        </div>
      );
    default:
      return <WidgetSlot kind={src.kind} />;
  }
}

/** 장면 안에 장면: 넣은 장면의 소스를 이 상자 크기로 줄여 그린다 (몇 겹까지만) */
const NestDepth = createContext(0);
function NestedScene({ sceneId }: { sceneId: string }) {
  const depth = useContext(NestDepth);
  const scene = useStore(studioStore, (s) => s.scenes.find((x) => x.id === sceneId));
  if (!scene || depth >= 3)
    return (
      <div className="w-full h-full bg-[#1a1f2b]/80 border border-dashed border-white/25 flex flex-col items-center justify-center gap-[3%] text-white/40">
        <Clapperboard style={{ width: cq(70), height: cq(70) }} strokeWidth={1.5} />
        <span style={{ fontSize: cq(22) }} className="font-semibold">{scene ? scene.name : '장면을 골라 주세요'}</span>
      </div>
    );
  return (
    <NestDepth.Provider value={depth + 1}>
      <div className="relative w-full h-full overflow-hidden" style={{ containerType: 'size' }}>
        {[...scene.sources].reverse().map((c) =>
          c.visible && c.display !== 'vertical' ? (
            <div key={c.id} className="absolute" style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` }}>
              <XfSourceView src={c} />
            </div>
          ) : null,
        )}
      </div>
    </NestDepth.Provider>
  );
}

/** 위젯 하나 그리기 (계정 단위 설정을 읽는다) */
export function WidgetView({ kind, options }: { kind: WidgetKind; options?: WidgetOptions }) {
  // 줄 높이를 글자 크기에 비례하게: 앱의 고정 줄 높이(20px)를 물려받으면 작게 그릴 때 글자가 넘쳐 막대 등이 눌린다
  return (
    <div className="w-full h-full leading-[1.25]">
      <WidgetGuard kind={kind}>
        <WidgetBody kind={kind} options={options} />
      </WidgetGuard>
    </div>
  );
}

/** 위젯 하나가 오류를 내도 화면 전체가 꺼지지 않게: 그 위젯 자리만 비우고 오류 기록에 남긴 뒤 5초마다 다시 그려 본다 */
class WidgetGuard extends Component<{ kind: WidgetKind; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private logged = false;

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    if (!this.logged) logError(`위젯 오류(${this.props.kind})`, error);
    this.logged = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.setState({ error: null }), 5000);
  }

  componentWillUnmount() {
    clearTimeout(this.timer);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <div className="w-full h-full" />;
  }
}

function WidgetBody({ kind, options }: { kind: WidgetKind; options?: WidgetOptions }) {
  const stored = useStore(studioStore, (s) => s.widgetSettings[kind]);
  const o = options ?? stored;
  switch (kind) {
    case 'toonAlert':
      return <AlertWidget o={o} />;
    case 'toonChat':
      return <ChatWidget o={o} />;
    case 'toonQr':
      return <QrWidget o={o} />;
    case 'toonGoal':
      return <GoalWidget o={o} />;
    case 'toonTotal':
      return <TotalWidget o={o} />;
    case 'toonRecent':
      return <RecentWidget o={o} />;
    case 'toonEvent':
      return <EventWidget o={o} />;
    case 'toonMini':
      return <MiniWidget o={o} />;
    case 'toonRank':
      return <RankWidget o={o} />;
    case 'toonWishlist':
      return <WishlistWidget o={o} />;
    case 'toonVote':
      return <VoteWidget o={o} />;
    case 'toonQuest':
      return <QuestWidget o={o} />;
    case 'toonDrawing':
      return <DrawingWidget o={o} />;
    case 'toonLuckybox':
      return <LuckyboxWidget o={o} />;
    case 'toonPlay':
      return <PlayWidget o={o} />;
    case 'toonGacha':
      return <GachaWidget o={o} />;
    case 'toonWallpaper':
      return <WallpaperWidget o={o} />;
    case 'toonCrew':
      return <CrewWidget o={o} />;
    case 'chearAlert':
      return <AlertWidget o={CHEAR_ALERT_SAMPLE} />;
    case 'chearChat':
      return <ChatWidget o={chearChatSample(o)} />;
  }
}

/** 치어 위젯의 예시 그림: 비슷한 투네이션 위젯 모양을 빌려 쓴다 (방송 화면에는 치어 페이지가 그대로 뜬다) */
const CHEAR_ALERT_SAMPLE: WidgetOptions = { ...DEFAULT_WIDGET_SETTINGS.toonAlert, highlight: '#ff5b84', layout: 'text', template: '{닉네임}님이 {금액}젤리 후원!' };
const chearChatSample = (o: WidgetOptions): WidgetOptions => ({
  ...DEFAULT_WIDGET_SETTINGS.toonChat,
  source: 'chear',
  style: 'line-none',
  fontSize: Number(o.fontSize ?? 14) * 1.4,
  showBadges: o.badges !== false,
  background: o.theme === 'light' ? '#ffffff' : '#14141c',
  bgOpacity: o.theme === 'transparent' ? 0 : 100,
});

const n = (o: WidgetOptions, k: string, d: number) => Number(o[k] ?? d);
const str = (o: WidgetOptions, k: string, d: string) => String(o[k] ?? d);
const on = (o: WidgetOptions, k: string) => o[k] !== false;
/** 글자 크기 단계 (작게·보통·크게) */
const SCALE: Record<string, number> = { small: 0.8, normal: 1, large: 1.25 };
const fill = (tpl: string, nick: string, cash: number) => tpl.replaceAll('{닉네임}', nick).replaceAll('{금액}', cash.toLocaleString());

/** 투네이션 심볼: 공식 이미지 사용 (토큰 문서 §6 — 로고를 CSS로 그리지 않는다) */
function ToonMark({ size }: { size: string }) {
  return <img src={symbol64} alt="" style={{ height: size }} className="w-auto select-none" draggable={false} />;
}

function rgba(hex: string, opacityPct: number) {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  const v = m ? parseInt(m[1], 16) : 0;
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${opacityPct / 100})`;
}

/** 통합 알림창 설정의 알림 종류 켜기/끄기 키 */
const ALERT_KEY: Partial<Record<DonationKind, string>> = {
  text: 'alertText', game: 'alertGame', signature: 'alertSignature', voice: 'alertVoice', video: 'alertVideo', roulette: 'alertRoulette',
  wishlist: 'alertWishlist', vote: 'alertVote', quest: 'alertQuest', drawing: 'alertDrawing', gift: 'alertGift', luckybox: 'alertLuckybox', play: 'alertPlay',
  ytSuperchat: 'ytSuperchat', ytMembership: 'ytSponsor', chzzkSubscribe: 'chzzkSubscribe', chzzkCheese: 'chzzkCheese',
  twitchSubscribe: 'twitchSubscribe', twitchFollow: 'twitchFollow', twitchBits: 'twitchBits', twitchGiftSub: 'twitchGiftSub', twitchGiftSubCount: 'twitchGiftSubCount', twitchRaid: 'twitchRaid',
};
const PLATFORM_KIND = (k: DonationKind) => (k.startsWith('yt') ? 'youtube' : k.startsWith('chzzk') ? 'chzzk' : k.startsWith('twitch') ? 'twitch' : 'donation');

/** 통합 알림창: 켜 둔 종류의 최근 후원·알림을 몇 초마다 번갈아 보여 준다 */
function AlertWidget({ o }: { o: WidgetOptions }) {
  const all = useData((d) => d.donations);
  const min = n(o, 'minAmount', 0);
  const donations = all.filter((d) => {
    const key = ALERT_KEY[d.kind];
    return key ? on(o, key) && (PLATFORM_KIND(d.kind) !== 'donation' || d.cash >= min) : false;
  });
  const [i, setI] = useState(0);
  const dur = n(o, 'duration', 5);
  useEffect(() => {
    const t = setInterval(() => setI((v) => v + 1), Math.max(2, dur) * 1000);
    return () => clearInterval(t);
  }, [dur]);
  const d = donations.length ? donations[i % Math.min(donations.length, 8)] : null;
  const fs = n(o, 'fontSize', 28);
  const layout = str(o, 'layout', 'above');
  const anim = { bounce: 'pop', fade: 'fade-in', slide: 'slide-in' }[str(o, 'effect', 'bounce')] ?? 'pop';
  const tpl = str(o, 'template', '{닉네임}님이 {금액}캐시 후원!');
  const title = d ? (PLATFORM_KIND(d.kind) === 'donation' ? fill(tpl, d.nickname, d.cash) : `${d.nickname}님 ${KIND_LABEL[d.kind]}!`) : fill(tpl, '치즈냥', 5000);
  return (
    <div key={i} className={`${anim} w-full h-full rounded-[1.6cqh] bg-[#0d0f13]/95 border border-white/10 flex ${layout === 'side' ? 'flex-row gap-[4%]' : 'flex-col'} items-center justify-center text-center px-[4%]`}>
      {layout !== 'text' && <ToonMark size={cq(fs * (layout === 'side' ? 1.6 : 0.85))} />}
      <div className={layout === 'side' ? 'text-left min-w-0' : 'min-w-0 max-w-full'}>
        {d && d.kind !== 'text' && (
          <div style={{ fontSize: cq(fs * 0.6) }} className="mt-[2%] text-white/60 font-bold">
            {KIND_LABEL[d.kind]}
          </div>
        )}
        <div translate={d ? 'no' : undefined} style={{ fontSize: cq(fs * 1.3), color: str(o, 'highlight', '#18c9ff') }} className="mt-[1%] font-black leading-tight truncate">
          {title}
        </div>
        <div translate={d ? 'no' : undefined} style={{ fontSize: cq(fs * 0.9), color: str(o, 'textColor', '#ffffff') }} className="mt-[1.5%] font-semibold line-clamp-2">
          {d ? (d.item ? `「${d.item}」 ` : '') + (d.text ?? '') : '방송 잘 보고 있어요!'}
        </div>
      </div>
    </div>
  );
}

const PLATFORM_DOT: Record<string, string> = { youtube: '#ff0033', twitch: '#9146ff', chzzk: '#00ffa3', toonation: '#18c9ff' };

/** 채팅창·이벤트가 같이 쓰는 한 줄 (스타일: 한 줄/두 줄 × 테두리 없음/상자/심플/메신저) */
function ChatLine({ o, nick, color, text, platform, fs, raw }: { o: WidgetOptions; nick: string; color: string; text: string; platform: string; fs: number; raw?: boolean }) {
  const style = str(o, 'style', 'line-box');
  const two = style.startsWith('two');
  const box = style.endsWith('box') || style.endsWith('messenger');
  const nickColor = o.nickColorOn ? str(o, 'nickColor', '#ffffff') : color;
  const nickBg = str(o, 'nickBg', 'never');
  const dark = /^#?[0-4]/.test(nickColor);
  const bgOn = nickBg === 'always' || (nickBg === 'dark' && dark);
  return (
    <div style={{ fontSize: cq(fs) }} className={`shrink-0 text-white leading-snug [text-shadow:0_1px_2px_rgba(0,0,0,.9)] ${two ? 'flex flex-col' : 'truncate'} ${box ? 'bg-black/55 rounded-[0.8cqh] px-[3%] py-[1%]' : ''} ${style.endsWith('messenger') ? 'self-start max-w-[90%] rounded-[1.4cqh]' : ''}`}>
      <span className="inline-flex items-center gap-[0.4em]">
        {!o.hideIcons && <span style={{ background: PLATFORM_DOT[platform] ?? '#18c9ff' }} className="inline-block w-[0.6em] h-[0.6em] rounded-full shrink-0" />}
        <b translate={raw === false ? undefined : 'no'} style={{ color: nickColor }} className={bgOn ? 'bg-white px-[0.3em] rounded-[0.2em]' : ''}>
          {nick}
        </b>
      </span>{' '}
      {/* raw: 시청자가 쓴 채팅이라 번역하지 않는다 (false = 예시 글이라 번역, 닉네임은 예시일 때만 번역) */}
      <span translate={raw ? 'no' : undefined} className={two ? 'truncate' : ''}>
        {text}
      </span>
    </div>
  );
}

function ChatWidget({ o }: { o: WidgetOptions }) {
  const chat = useData((d) => d.chat);
  const lines = n(o, 'lines', 8);
  const source = str(o, 'source', 'all');
  const hidden = str(o, 'hiddenNicks', '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const recent = chat.filter((m) => m.type === 'chat' && (source === 'all' || m.platform === source) && !hidden.includes(m.user.nickname.toLowerCase())).slice(-lines);
  const list = recent.length ? recent.map((m) => ({ id: m.id, nick: m.user.nickname, color: m.user.color ?? '#9fd6ff', text: m.message.text, platform: m.platform, raw: true })) : [{ id: 'x', nick: '시청자', color: '#7fd1ff', text: '채팅이 여기에 보여요', platform: 'youtube', raw: false }];
  return (
    <div style={{ background: rgba(str(o, 'background', '#000000'), n(o, 'bgOpacity', 60)) }} className="w-full h-full flex flex-col justify-end gap-[1.2%] p-[5%] rounded-[1.6cqh] overflow-hidden">
      {list.map((m) => (
        <ChatLine key={m.id} o={o} {...m} fs={n(o, 'fontSize', 20) * 1.15} />
      ))}
    </div>
  );
}

/** 후원 QR코드: 후원 페이지 주소로 만드는 QR (지금은 모양만) */
function QrWidget({ o }: { o: WidgetOptions }) {
  const fg = str(o, 'fg', '#000000');
  // 고정 무늬 (실제 주소로 만든 QR이 아님)
  const cells = Array.from({ length: 21 * 21 }, (_, i) => {
    const x = i % 21;
    const y = Math.floor(i / 21);
    const finder = (a: number, b: number) => x >= a && x < a + 7 && y >= b && y < b + 7 && (x === a || x === a + 6 || y === b || y === b + 6 || (x >= a + 2 && x <= a + 4 && y >= b + 2 && y <= b + 4));
    if (finder(0, 0) || finder(14, 0) || finder(0, 14)) return true;
    if ((x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12)) return false;
    return ((x * 7 + y * 13 + x * y) % 5) < 2;
  });
  return (
    <div style={{ background: str(o, 'bg', '#ffffff') }} className="w-full h-full rounded-[1.4cqh] p-[8%] flex flex-col items-center justify-center gap-[4%]">
      <div className="relative aspect-square h-[78%] max-w-full grid" style={{ gridTemplateColumns: 'repeat(21, 1fr)' }}>
        {cells.map((c, i) => (
          <span key={i} style={{ background: c ? fg : 'transparent' }} />
        ))}
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="bg-white p-[3%] rounded-[0.6cqh]">
            <ToonMark size={cq(26)} />
          </span>
        </span>
      </div>
      {on(o, 'showCaption') && (
        <div style={{ fontSize: cq(18), color: fg }} className="font-bold truncate max-w-full">
          {str(o, 'caption', 'QR로 후원하기')}
        </div>
      )}
    </div>
  );
}

function GoalWidget({ o }: { o: WidgetOptions }) {
  const target = n(o, 'target', 1);
  const current = n(o, 'current', 0);
  const pct = Math.min(100, Math.round((current / Math.max(1, target)) * 100));
  const layout = str(o, 'layout', 'standard');
  const color = str(o, 'textColor', '#ffffff');
  const outline = o.outline ? '[text-shadow:0_0_2px_#000,0_0_2px_#000,0_0_3px_#000]' : '';
  const amount = `${current.toLocaleString()} / ${target.toLocaleString()}${on(o, 'showPercent') ? ` (${pct}%)` : ''}`;
  return (
    <div className={`w-full h-full flex flex-col justify-center gap-[6%] px-[5%] rounded-[1.4cqh] ${layout === 'simple' ? '' : 'bg-[#0d0f13]/90'} ${outline}`}>
      {layout !== 'condensed' && (
        <div style={{ fontSize: cq(20), color }} className="flex justify-between gap-[4%] font-bold">
          <span className="truncate">{str(o, 'title', '')}</span>
          {layout === 'simple' && <span className="font-num shrink-0">{amount}</span>}
        </div>
      )}
      <div style={{ height: `${Math.min(70, n(o, 'thickness', 40) / 1.6)}%`, background: str(o, 'barBg', '#ffffff') }} className={`relative shrink-0 overflow-hidden ${layout === 'simple' ? 'rounded-[0.3cqh]' : 'rounded-full'}`}>
        <div className="h-full" style={{ width: `${pct}%`, background: str(o, 'barColor', '#18c9ff') }} />
        {layout !== 'simple' && (
          <span style={{ fontSize: cq(16), color }} className="absolute inset-0 px-[3%] flex items-center justify-between gap-[3%] font-bold [text-shadow:0_0_3px_#000]">
            <span className="truncate">{layout === 'condensed' ? str(o, 'title', '') : ''}</span>
            <span className="font-num shrink-0">{amount}</span>
          </span>
        )}
      </div>
    </div>
  );
}

/** 후원 누적 금액: 정한 기간 후원 합 (지금은 받은 후원 목록으로 계산) */
function TotalWidget({ o }: { o: WidgetOptions }) {
  const donations = useData((d) => d.donations);
  const fromTo = (k: string) => {
    const t = Date.parse(str(o, k, ''));
    return Number.isFinite(t) ? t : null;
  };
  const start = fromTo('startDate');
  const end = fromTo('endDate');
  const sum = donations.filter((d) => PLATFORM_KIND(d.kind) === 'donation' && (start === null || d.createdAt >= start) && (end === null || d.createdAt <= end + 86400000)).reduce((a, d) => a + d.cash, 0);
  const fs = n(o, 'fontSize', 24);
  return (
    <div className="w-full h-full flex flex-col items-center justify-center text-center [text-shadow:0_1px_3px_rgba(0,0,0,.9)]">
      <div style={{ fontSize: cq(fs * 0.8), color: str(o, 'titleColor', '#ffffff') }} className="font-bold truncate max-w-full">
        {str(o, 'title', '후원누적금액')}
      </div>
      <div style={{ fontSize: cq(fs * 1.3), color: str(o, 'valueColor', '#18c9ff') }} className="font-black font-num truncate max-w-full">
        {str(o, 'template', '{금액}원').replaceAll('{금액}', (sum || 125000).toLocaleString())}
      </div>
    </div>
  );
}

/** 최근 알림: 최근 후원·알림을 흐르는 글자로 */
function RecentWidget({ o }: { o: WidgetOptions }) {
  const donations = useData((d) => d.donations);
  const source = str(o, 'source', 'all');
  const list = donations.filter((d) => source === 'all' || PLATFORM_KIND(d.kind) === source).slice(0, n(o, 'count', 5));
  const tpl = str(o, 'template', '{닉네임}: {금액}원 기부!');
  const items = list.length ? list.map((d) => [d.id, d.nickname, d.cash] as const) : ([['a', '치즈냥', 5000], ['b', '피곤한고양이', 1000]] as const);
  const nickColor = str(o, 'nickColor', '#18c9ff');
  const sec = [0, 30, 20, 14, 9, 6][Math.min(5, Math.max(1, n(o, 'speed', 2)))];
  return (
    <div style={{ background: rgba(str(o, 'background', '#000000'), n(o, 'bgOpacity', 0)) }} className="w-full h-full overflow-hidden flex items-center">
      {/* 처음부터 글자가 보이도록 흐름 중간에서 시작 (위젯 카드 미리보기가 비어 보이지 않게) */}
      <div style={{ fontSize: cq(n(o, 'fontSize', 24)), animationDuration: `${sec}s`, animationDelay: `${-sec * 0.3}s`, gap: cq(n(o, 'gap', 10) * 3), color: str(o, 'textColor', '#ffffff') }} className="ticker flex whitespace-nowrap font-bold pl-[100%] [text-shadow:0_1px_3px_rgba(0,0,0,.9)]">
        {items.map(([id, nick, cash]) => {
          const parts = tpl.split(/(\{닉네임\}|\{금액\})/);
          return (
            <span key={id}>
              {parts.map((p, i) => (p === '{닉네임}' ? <b key={i} translate="no" style={{ color: nickColor }}>{nick}</b> : p === '{금액}' ? <b key={i} style={{ color: nickColor }}>{cash.toLocaleString()}</b> : p))}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** 이벤트: 후원·플랫폼 알림을 채팅처럼 쌓는다 */
function EventWidget({ o }: { o: WidgetOptions }) {
  const donations = useData((d) => d.donations);
  const show: Record<string, boolean> = { donation: on(o, 'showDonation'), twitch: on(o, 'showTwitch'), youtube: !!o.showYoutube, chzzk: on(o, 'showChzzk') };
  let list = donations.filter((d) => show[PLATFORM_KIND(d.kind)]).slice(0, n(o, 'lines', 20));
  const topDown = str(o, 'order', 'bottomUp') === 'topDown';
  if (!topDown) list = [...list].reverse();
  const rows = list.length
    ? list.map((d) => ({ id: d.id, nick: d.nickname, text: PLATFORM_KIND(d.kind) === 'donation' ? `${d.cash.toLocaleString()}캐시 ${KIND_LABEL[d.kind]} 후원` : KIND_LABEL[d.kind], platform: PLATFORM_KIND(d.kind) === 'donation' ? 'toonation' : PLATFORM_KIND(d.kind) }))
    : [{ id: 'x', nick: '치즈냥', text: '5,000캐시 텍스트 후원', platform: 'toonation' }];
  return (
    <div className={`w-full h-full flex flex-col gap-[1.5%] p-[4%] overflow-hidden ${topDown ? 'justify-start' : 'justify-end'}`}>
      {rows.map((r) => (
        <ChatLine key={r.id} o={o} nick={r.nick} color="#ffffff" text={r.text} platform={r.platform} fs={n(o, 'fontSize', 20)} />
      ))}
    </div>
  );
}

/** 미니후원: 소액 후원 메시지가 흘러가거나(스크롤) 말풍선으로(버블) */
function MiniWidget({ o }: { o: WidgetOptions }) {
  const donations = useData((d) => d.donations);
  const list = donations.filter((d) => d.kind === 'mini').slice(0, 4);
  const items = list.length ? list.map((d) => [d.id, d.nickname, d.cash, d.text ?? ''] as const) : ([['a', '치즈냥', 500, 'ㅋㅋㅋㅋ'], ['b', '새벽감성', 300, '굿굿']] as const);
  const bubble = str(o, 'style', 'scroll') === 'bubble';
  const fs = n(o, 'fontSize', 48) * 0.8;
  const pos = str(o, 'startPos', 'random');
  const nickColor = o.nickColorOn ? str(o, 'nickColor', '#ffd84d') : '#ffd84d';
  const sec = [0, 16, 12, 9, 6, 4][Math.min(5, Math.max(1, n(o, 'speed', 2)))];
  return (
    <div className="relative w-full h-full overflow-hidden">
      {items.map(([id, nick, cash, text], i) => {
        const top = pos === 'top' ? 5 + i * 18 : pos === 'bottom' ? 75 - i * 18 : [15, 55, 35, 70][i];
        const content = (
          <>
            {on(o, 'showNick') && <b translate="no" style={{ color: nickColor }}>{nick}</b>}
            {on(o, 'showAmount') && <span className="text-white/70"> ({cash.toLocaleString()})</span>} <span translate={list.length ? 'no' : undefined}>{text}</span>
          </>
        );
        return bubble ? (
          <span key={id} style={{ fontSize: cq(fs), top: `${top}%`, left: `${[10, 55, 30, 65][i]}%`, color: str(o, 'textColor', '#ffffff') }} className="pop absolute px-[1em] py-[0.3em] rounded-full bg-black/60 font-bold whitespace-nowrap">
            {content}
          </span>
        ) : (
          <span key={id} style={{ fontSize: cq(fs), top: `${top}%`, color: str(o, 'textColor', '#ffffff'), animationDuration: `${sec}s`, animationDelay: `${-sec * (0.35 + i * 0.2)}s`, animationDirection: str(o, 'direction', 'rtl') === 'ltr' ? 'reverse' : 'normal' }} className="ticker absolute left-0 pl-[100%] font-black whitespace-nowrap [text-shadow:0_2px_4px_rgba(0,0,0,.9)]">
            {content}
          </span>
        );
      })}
    </div>
  );
}

function RankWidget({ o }: { o: WidgetOptions }) {
  const donations = useData((d) => d.donations);
  const byAccount = str(o, 'nameType', 'account') === 'account';
  const sums = new Map<string, number>();
  for (const d of donations) if (PLATFORM_KIND(d.kind) === 'donation') sums.set(byAccount ? d.account || d.nickname : d.nickname, (sums.get(byAccount ? d.account || d.nickname : d.nickname) ?? 0) + d.cash);
  const top = [...sums].sort((a, b) => b[1] - a[1]).slice(0, n(o, 'rows', 5));
  const style = str(o, 'style', 'simple');
  const fs = n(o, 'fontSize', 24) * 0.8;
  const rows = top.length ? top : ([['치즈냥', 50000], ['새벽감성', 30000]] as [string, number][]);
  const line = (name: string, cash: number, i: number) => (
    <>
      <span style={{ color: i === 0 ? str(o, 'firstColor', '#ffd84d') : str(o, 'otherColor', '#ffffff') }} className="truncate">
        {i + 1}. {name}
      </span>
      {on(o, 'showAmount') && <span className="font-num shrink-0 text-white/90">{cash.toLocaleString()}</span>}
    </>
  );
  if (style === 'scroll')
    return (
      <div className="w-full h-full overflow-hidden flex items-center bg-black/50 rounded-[1cqh]">
        <div style={{ fontSize: cq(fs) }} className="ticker flex gap-[3em] whitespace-nowrap font-bold pl-[100%]">
          <b style={{ color: str(o, 'titleColor', '#ffffff') }}>{str(o, 'title', '후원랭킹')}</b>
          {rows.map(([name, cash], i) => (
            <span key={name} className="flex gap-[0.5em]">
              {line(name, cash, i)}
            </span>
          ))}
        </div>
      </div>
    );
  return (
    <div className={`w-full h-full p-[6%] flex flex-col gap-[3%] [text-shadow:0_1px_3px_rgba(0,0,0,.9)] ${style === 'text' ? '' : 'rounded-[1.4cqh] bg-[#0d0f13]/90'}`}>
      <div style={{ fontSize: cq(fs * 1.15), color: str(o, 'titleColor', '#ffffff') }} className="font-black truncate">
        {str(o, 'title', '후원랭킹')}
      </div>
      {rows.map(([name, cash], i) => (
        <div key={name} style={{ fontSize: cq(fs) }} className={`shrink-0 flex justify-between gap-[4%] font-semibold ${style === 'box' ? 'border border-white/30 rounded-[0.6cqh] px-[3%] py-[1%]' : ''}`}>
          {line(name, cash, i)}
        </div>
      ))}
    </div>
  );
}

function WishlistWidget({ o }: { o: WidgetOptions }) {
  const donations = useData((d) => d.donations);
  const items = str(o, 'items', '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 5);
  const latest = donations.find((d) => d.kind === 'wishlist');
  return (
    <div style={{ background: rgba(str(o, 'background', '#808080'), n(o, 'opacity', 80)) }} className="w-full h-full p-[6%] rounded-[1.4cqh] flex flex-col gap-[4%]">
      <div style={{ fontSize: cq(22), color: str(o, 'titleColor', '#ffffff') }} className="font-black truncate">
        {str(o, 'title', '내 위시리스트')}
      </div>
      {(items.length ? items : ['상품']).map((it, i) => (
        <div key={it + i} style={{ fontSize: cq(17) }} className="shrink-0 flex items-center gap-[4%]">
          <span className="w-[14%] aspect-square rounded-[0.6cqh] bg-white/25 shrink-0" />
          <span className="min-w-0 flex-1">
            <span style={{ color: str(o, 'itemColor', '#ffffff') }} className="block font-bold truncate">
              {it}
            </span>
            <span className="block h-[0.35em] rounded-full bg-black/30 overflow-hidden mt-[2%]">
              <span className="block h-full bg-[#18c9ff]" style={{ width: `${[72, 40, 15, 60, 25][i]}%` }} />
            </span>
          </span>
        </div>
      ))}
      <div style={{ fontSize: cq(14), color: str(o, 'donorColor', '#ffffff') }} className="mt-auto truncate">
        최근 후원: {latest ? `${latest.nickname} ${latest.cash.toLocaleString()}캐시` : '치즈냥 10,000캐시'}
      </div>
    </div>
  );
}

function VoteWidget({ o }: { o: WidgetOptions }) {
  const vote = useData((d) => d.vote);
  const items = vote.form?.items?.length ? vote.form.items : ['짜장면', '짬뽕'];
  const fs = n(o, 'fontSize', 18);
  return (
    <div className="w-full h-full p-[6%] rounded-[1.4cqh] bg-[#0d0f13]/90 flex flex-col gap-[5%]">
      <div style={{ fontSize: cq(fs * 1.2) }} className="text-white font-black truncate">{vote.form?.name || '투표'}</div>
      {items.slice(0, 4).map((it, i) => {
        const pct = [58, 42, 20, 10][i];
        return (
          <div key={it} className="relative shrink-0 h-[18%] rounded bg-white/15 overflow-hidden">
            <div className="absolute inset-y-0 left-0" style={{ width: `${pct}%`, background: str(o, 'barColor', '#18c9ff') }} />
            <span style={{ fontSize: cq(fs) }} className="relative h-full px-[3%] text-white font-semibold flex items-center justify-between gap-[3%]">
              <span className="truncate">{it}</span>
              <span className="font-num shrink-0">
                {o.showCount !== false && `${[29, 21, 10, 5][i]}표`} {on(o, 'showPercent') && `${pct}%`}
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** 퀘스트: 진행 중인 퀘스트(요청·상금·남은 시간) */
function QuestWidget({ o }: { o: WidgetOptions }) {
  const donations = useData((d) => d.donations);
  const q = donations.find((d) => d.kind === 'quest');
  const fancy = str(o, 'style', 'fancy') === 'fancy';
  return (
    <div
      style={{ background: fancy ? 'linear-gradient(135deg,#3b1e66,#1b2a6b 60%,#0f3d5c)' : rgba(str(o, 'background', '#000000'), n(o, 'bgOpacity', 40)) }}
      className={`w-full h-full px-[4%] py-[3%] rounded-[1.4cqh] flex items-center gap-[4%] ${fancy ? 'border-[0.3cqh] border-[#ffd84d]/70' : ''}`}
    >
      <span style={{ fontSize: cq(20) }} className="shrink-0 px-[2%] py-[1%] rounded bg-[#ffd84d] text-black font-black">
        QUEST
      </span>
      <div className="min-w-0 flex-1">
        <div style={{ fontSize: cq(20), color: str(o, 'titleColor', '#ffffff') }} className="font-black truncate">
          {q?.text ?? '노래 한 곡 불러 주세요'}
        </div>
        <div style={{ fontSize: cq(16) }} className="flex gap-[6%] font-bold">
          <span style={{ color: str(o, 'timeColor', '#ffffff') }} className="font-num">
            남은 시간 09:42
          </span>
          <span style={{ color: str(o, 'prizeColor', '#ffd84d') }} className="font-num">
            상금 {(q?.cash ?? 10000).toLocaleString()}캐시
          </span>
        </div>
      </div>
    </div>
  );
}

/** 그림 후원: 도네이터 그림이 그려지는 모습 */
function DrawingWidget({ o }: { o: WidgetOptions }) {
  const donations = useData((d) => d.donations);
  const d = donations.find((x) => x.kind === 'drawing');
  return (
    <div className="w-full h-full rounded-[1.4cqh] bg-white flex flex-col overflow-hidden">
      <svg viewBox="0 0 100 70" className="flex-1 min-h-0 w-full">
        <path d="M15 50 Q30 15 50 35 T85 25" stroke="#ff5b8a" strokeWidth="3" fill="none" strokeLinecap="round" />
        <circle cx="70" cy="48" r="9" stroke="#18c9ff" strokeWidth="3" fill="none" />
        <path d="M20 60 L40 58" stroke="#ffb020" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <div style={{ fontSize: cq(16) }} className="shrink-0 px-[4%] py-[2%] bg-black/80 text-white font-bold truncate">
        {d ? `${d.nickname}님의 그림` : '치즈냥님의 그림'} · {n(o, 'showSeconds', 3)}초 전시
      </div>
    </div>
  );
}

/** 럭키박스: 상자를 열어 당첨/꽝 */
function LuckyboxWidget({ o }: { o: WidgetOptions }) {
  const donations = useData((d) => d.donations);
  const d = donations.find((x) => x.kind === 'luckybox');
  const s = SCALE[str(o, 'fontScale', 'normal')] ?? 1;
  const win = d ? d.result !== 'lose' : true;
  return (
    <div style={{ background: `rgba(13,15,19,${n(o, 'bgOpacity', 100) / 100 * 0.92})` }} className="w-full h-full rounded-[1.4cqh] flex flex-col items-center justify-center gap-[4%] text-center px-[5%]">
      <Box style={{ width: cq(90), height: cq(90) }} className="text-[#ffd84d]" strokeWidth={1.6} />
      <div style={{ fontSize: cq(20 * s), color: str(o, 'nickColor', '#ffffff') }} className="font-bold truncate max-w-full">
        {d?.nickname ?? '치즈냥'}님의 럭키박스
      </div>
      <div style={{ fontSize: cq(30 * s), color: win ? str(o, 'prizeColor', '#ffd84d') : '#9aa3b2' }} className="font-black font-num">
        {win ? `${(d?.cash ?? 10000).toLocaleString()}캐시 당첨!` : '꽝'}
      </div>
    </div>
  );
}

/** 플레이: 퀴즈 (객관식·초성·그림) */
function PlayWidget({ o }: { o: WidgetOptions }) {
  const game = str(o, 'previewGame', 'initial');
  const s = SCALE[str(o, 'fontScale', 'normal')] ?? 1;
  return (
    <div style={{ background: `rgba(16,24,48,${n(o, 'bgOpacity', 100) / 100 * 0.94})` }} className="w-full h-full rounded-[1.4cqh] p-[5%] flex flex-col gap-[4%]">
      <div style={{ fontSize: cq(16 * s) }} className="flex justify-between font-bold">
        <span style={{ color: str(o, 'nickColor', '#ffffff') }}>치즈냥님의 {game === 'choice' ? '객관식' : game === 'drawing' ? '그림' : '초성'} 퀴즈</span>
        <span style={{ color: str(o, 'prizeColor', '#ffd84d') }} className="font-num">
          상금 5,000캐시
        </span>
      </div>
      <div className="flex-1 min-h-0 rounded-[1cqh] bg-white/10 flex items-center justify-center">
        {game === 'choice' ? (
          <div style={{ fontSize: cq(17 * s) }} className="grid grid-cols-2 gap-[4%] w-[90%] text-white font-bold">
            {['① 사과', '② 바나나', '③ 포도', '④ 수박'].map((x) => (
              <span key={x} className="bg-white/15 rounded-[0.6cqh] px-[6%] py-[3%] truncate">
                {x}
              </span>
            ))}
          </div>
        ) : game === 'drawing' ? (
          <Brush style={{ width: cq(70), height: cq(70) }} className="text-white/70" />
        ) : (
          <span style={{ fontSize: cq(56 * s) }} className="text-white font-black tracking-[0.2em]">
            ㅌㄴㅇㅅ
          </span>
        )}
      </div>
    </div>
  );
}

/** 뽑기 후원: 뽑기판의 최근 당첨과 남은 수량 */
function GachaWidget({ o }: { o: WidgetOptions }) {
  const boards = useData((d) => d.drawBoards);
  const donations = useData((d) => d.donations);
  const board = boards[0];
  const last = donations.find((d) => d.kind === 'draw');
  const fs = n(o, 'fontSize', 22) * 1.3;
  const prizes = board?.prizes.length ? board.prizes : [{ name: '노래 한 곡', remain: 3, total: 10 }, { name: '댄스', remain: 1, total: 5 }];
  return (
    <div className="w-full h-full rounded-[1.4cqh] bg-[#0d0f13]/90 p-[6%] flex flex-col gap-[4%]">
      <div style={{ fontSize: cq(fs * 0.8) }} className="text-white/70 font-bold truncate">
        {board?.name ?? '뽑기판'}
      </div>
      <div style={{ fontSize: cq(fs * 1.2), color: str(o, 'highlight', '#ffd84d') }} className="font-black truncate">
        {last ? `${last.nickname} → ${last.item ?? '당첨'}` : '치즈냥 → 노래 한 곡'}
      </div>
      {on(o, 'showRemain') && (board?.consumable ?? true) && (
        <div style={{ fontSize: cq(fs * 0.7) }} className="mt-auto flex flex-col gap-[0.3em] text-white/85">
          {prizes.slice(0, 4).map((p) => (
            <span key={p.name} className="flex justify-between gap-[4%]">
              <span className="truncate">{p.name}</span>
              <span className="font-num shrink-0">
                {p.remain}/{p.total}
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** 벽지: 리모컨에서 [벽지 등록]한 후원을 메모처럼 붙인다 */
function WallpaperWidget({ o }: { o: WidgetOptions }) {
  const ids = useData((d) => d.wallpaper);
  const donations = useData((d) => d.donations);
  const picked = ids.map((id) => donations.find((d) => d.id === id)).filter((d): d is NonNullable<typeof d> => !!d);
  const notes = picked.length ? picked.map((d) => [d.id, d.nickname, d.text ?? ''] as const) : ([['a', '치즈냥', '오늘 방송 최고!'], ['b', '새벽감성', '화이팅'], ['c', '라면한그릇', '굿밤']] as const);
  const cols = Math.max(2, n(o, 'columns', 4));
  return (
    <div className="w-full h-full p-[2%] grid content-start gap-[2%]" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {notes.map(([id, nick, text], i) => (
        <div key={id} style={{ background: rgba(str(o, 'cardColor', '#fff6b3'), n(o, 'cardOpacity', 90)), transform: `rotate(${[-2, 1.5, -1, 2][i % 4]}deg)`, fontSize: cq(30) }} className="aspect-square p-[8%] rounded-[0.6cqh] shadow-[0_0.6cqh_1cqh_rgba(0,0,0,.4)] text-[#3a3020] flex flex-col overflow-hidden">
          {on(o, 'showNick') && <b translate="no" className="truncate">{nick}</b>}
          <span translate={picked.length ? 'no' : undefined} className="line-clamp-4">
            {text}
          </span>
        </div>
      ))}
    </div>
  );
}

function CrewWidget({ o }: { o: WidgetOptions }) {
  const members = useData((d) => d.crew.members);
  const top = [...members].sort((a, b) => b.score - a.score).slice(0, n(o, 'rows', 5));
  return (
    <div className="w-full h-full p-[6%] rounded-[1.4cqh] bg-[#0d0f13]/90 flex flex-col gap-[4%]">
      <div style={{ fontSize: cq(22) }} className="text-[#ffd84d] font-black">크루 순위</div>
      {top.map((m, i) => (
        <div key={m.id} style={{ fontSize: cq(19) }} className="flex justify-between text-white font-semibold">
          <span className="truncate">
            {i + 1}. {m.name}
          </span>
          {o.showScore !== false && <span className="font-num">{m.score.toLocaleString()}</span>}
        </div>
      ))}
      {!top.length && <div style={{ fontSize: cq(16) }} className="text-white/60">크루 정보가 없습니다</div>}
    </div>
  );
}

/**
 * 위젯을 크게 보여 주는 틀 (위젯 카드·위젯 설정 미리보기).
 * 방송 화면(16:9) 위 제자리에 그린 뒤 그 자리를 확대해 가운데로 옮긴다. 글자도 함께 커져서 작은 위젯도 읽힌다.
 */
export function ZoomFrame({ rect, fill = 0.86, max = 4, children }: { rect: { x: number; y: number; w: number; h: number }; fill?: number; max?: number; children: ReactNode }) {
  const { x, y, w, h } = rect;
  const z = Math.max(1, Math.min(fill / w, fill / h, max));
  const cx = x + w / 2;
  const cy = y + h / 2;
  return (
    <div
      className="absolute inset-0 pointer-events-none"
      style={{ containerType: 'size', transformOrigin: `${cx * 100}% ${cy * 100}%`, transform: `translate(${(0.5 - cx) * 100}%, ${(0.5 - cy) * 100}%) scale(${z})` }}
    >
      <div className="absolute" style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}>
        {children}
      </div>
    </div>
  );
}
