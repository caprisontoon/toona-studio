// 소스 모양 그리기 (미리보기·위젯 설정 창·위젯 갤러리가 같이 쓴다).
// 캡처 소스는 아직 실제 화면이 아니라 모양만 그린다 (OBS 엔진 단계에서 실제 화면으로 바뀐다).
// 투네이션 위젯은 로그인한 계정의 데이터(후원·채팅·크루·투표)로 움직이고, 모양은 위젯 설정(계정 단위)을 따른다.
import { AppWindow, Film, Gamepad2, Globe, Image as ImageIcon, Play, Video } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import symbol64 from '../assets/brand/toonation-symbol-64.png';
import { useData } from '../lib/hooks';
import { useStore } from '../state/store';
import { studioStore, type StudioSource, type WidgetKind, type WidgetOptions } from './store';

/** 크기에 맞춰 커지는 글자: 화면 높이 기준 (container query 단위). 화면 = containerType: size 인 상자 */
export const cq = (px: number) => `min(${(px / 1080) * 100}cqh, ${(px / 1080) * 100}cqw)`;

function Label({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ fontSize: cq(22), left: cq(26), bottom: cq(26) }} className="absolute text-white/45 font-semibold">
      {children}
    </span>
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
    case 'text':
      return (
        <div style={{ fontSize: cq(Number(o.fontSize ?? 44)), color: String(o.color ?? '#ffffff') }} className="w-full h-full flex items-center justify-center font-black [text-shadow:0_2px_6px_rgba(0,0,0,.8)] text-center leading-tight">
          {String(o.text ?? '')}
        </div>
      );
    default:
      return <WidgetView kind={src.kind} />;
  }
}

/** 위젯 하나 그리기 (계정 단위 설정을 읽는다) */
export function WidgetView({ kind, options }: { kind: WidgetKind; options?: WidgetOptions }) {
  // 줄 높이를 글자 크기에 비례하게: 앱의 고정 줄 높이(20px)를 물려받으면 작게 그릴 때 글자가 넘쳐 막대 등이 눌린다
  return (
    <div className="w-full h-full leading-[1.25]">
      <WidgetBody kind={kind} options={options} />
    </div>
  );
}

function WidgetBody({ kind, options }: { kind: WidgetKind; options?: WidgetOptions }) {
  const stored = useStore(studioStore, (s) => s.widgetSettings[kind]);
  const o = options ?? stored;
  switch (kind) {
    case 'toonAlert':
      return <AlertWidget o={o} />;
    case 'toonChat':
      return <ChatWidget o={o} />;
    case 'toonGoal':
      return <GoalWidget o={o} />;
    case 'toonCrew':
      return <CrewWidget o={o} />;
    case 'toonVote':
      return <VoteWidget o={o} />;
    case 'toonRoulette':
      return <RouletteWidget o={o} />;
    case 'toonRank':
      return <RankWidget o={o} />;
    case 'toonTicker':
      return <TickerWidget o={o} />;
    case 'toonVideo':
      return <VideoWidget o={o} />;
  }
}

const n = (o: WidgetOptions, k: string, d: number) => Number(o[k] ?? d);
const str = (o: WidgetOptions, k: string, d: string) => String(o[k] ?? d);

/** 투네이션 심볼: 공식 이미지 사용 (토큰 문서 §6 — 로고를 CSS로 그리지 않는다) */
function ToonMark({ size }: { size: string }) {
  return <img src={symbol64} alt="" style={{ height: size }} className="w-auto select-none" draggable={false} />;
}

function rgba(hex: string, opacityPct: number) {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  const v = m ? parseInt(m[1], 16) : 0;
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${opacityPct / 100})`;
}

/** 통합 알림창: 들어온 최근 후원을 몇 초마다 번갈아 보여 준다 */
function AlertWidget({ o }: { o: WidgetOptions }) {
  const donations = useData((d) => d.donations);
  const [i, setI] = useState(0);
  const dur = n(o, 'duration', 5);
  useEffect(() => {
    const t = setInterval(() => setI((v) => v + 1), Math.max(2, dur) * 1000);
    return () => clearInterval(t);
  }, [dur]);
  const d = donations.length ? donations[i % Math.min(donations.length, 8)] : null;
  const fs = n(o, 'fontSize', 28);
  const side = str(o, 'layout', 'above') === 'side';
  const anim = { bounce: 'pop', fade: 'fade-in', slide: 'slide-in' }[str(o, 'effect', 'bounce')] ?? 'pop';
  return (
    <div key={i} className={`${anim} w-full h-full rounded-[1.6cqh] bg-[#0d0f13]/95 border border-white/10 flex ${side ? 'flex-row gap-[4%]' : 'flex-col'} items-center justify-center text-center px-[4%]`}>
      <ToonMark size={cq(fs * (side ? 1.6 : 0.85))} />
      <div className={side ? 'text-left min-w-0' : 'min-w-0 max-w-full'}>
        <div style={{ fontSize: cq(fs * 1.45), color: str(o, 'highlight', '#ffd84d') }} className="mt-[2%] font-black leading-tight truncate">
          {d ? `${d.nickname}님 ${d.cash.toLocaleString()}캐시 후원!` : '치즈냥님 5,000캐시 후원!'}
        </div>
        <div style={{ fontSize: cq(fs * 0.9), color: str(o, 'textColor', '#ffffff') }} className="mt-[1.5%] font-semibold line-clamp-2">
          {d?.text ?? '방송 잘 보고 있어요!'}
        </div>
      </div>
    </div>
  );
}

const CHAT_STYLE: Record<string, string> = { basic: '', bubble: 'self-start px-[3%] rounded-full bg-black/60', neon: '[text-shadow:0_0_6px_#b48cff]', minimal: '' };

function ChatWidget({ o }: { o: WidgetOptions }) {
  const chat = useData((d) => d.chat);
  const lines = n(o, 'lines', 12);
  const recent = chat.filter((m) => m.type === 'chat').slice(-lines);
  const theme = str(o, 'theme', 'basic');
  const bg = theme === 'bubble' || theme === 'minimal' ? 'transparent' : rgba(str(o, 'background', '#000000'), n(o, 'bgOpacity', 60));
  return (
    <div style={{ background: bg }} className="w-full h-full flex flex-col justify-end gap-[1.2%] p-[6%] rounded-[1.6cqh] overflow-hidden">
      {(recent.length ? recent : [{ id: 'x', user: { nickname: '시청자', color: '#7fd1ff' }, message: { text: '채팅이 여기에 보여요' } }]).map((m) => (
        <div key={m.id} style={{ fontSize: cq(n(o, 'fontSize', 20) * 1.15) }} className={`text-white leading-snug truncate [text-shadow:0_1px_2px_rgba(0,0,0,.9)] ${CHAT_STYLE[theme] ?? ''}`}>
          <b style={{ color: m.user.color ?? '#9fd6ff' }}>{m.user.nickname}</b> {m.message.text}
        </div>
      ))}
    </div>
  );
}

function GoalWidget({ o }: { o: WidgetOptions }) {
  const target = n(o, 'target', 1);
  const current = n(o, 'current', 0);
  const pct = Math.min(100, Math.round((current / Math.max(1, target)) * 100));
  const condensed = str(o, 'layout', 'standard') === 'condensed';
  const color = str(o, 'textColor', '#ffffff');
  return (
    <div className="w-full h-full flex flex-col justify-center gap-[8%] px-[5%] rounded-[1.4cqh] bg-[#0d0f13]/90">
      {!condensed && (
        <div style={{ fontSize: cq(20), color }} className="flex justify-between font-bold">
          <span className="truncate">{str(o, 'title', '')}</span>
          <span className="font-num">{pct}%</span>
        </div>
      )}
      <div style={{ height: `${Math.min(80, n(o, 'thickness', 48) / 2)}%`, background: str(o, 'barBg', '#ffffff33') }} className="relative shrink-0 rounded-full overflow-hidden">
        <div className="h-full" style={{ width: `${pct}%`, background: str(o, 'barColor', '#519cff') }} />
        {condensed && (
          <span style={{ fontSize: cq(16), color }} className="absolute inset-0 px-[3%] flex items-center justify-between font-bold">
            <span className="truncate">{str(o, 'title', '')}</span>
            <span className="font-num">{current.toLocaleString()} / {target.toLocaleString()}</span>
          </span>
        )}
      </div>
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
            <div className="absolute inset-y-0 left-0" style={{ width: `${pct}%`, background: str(o, 'barColor', '#519cff') }} />
            <span style={{ fontSize: cq(fs) }} className="relative h-full px-[3%] text-white font-semibold flex items-center justify-between">
              <span className="truncate">{it}</span>
              {o.showPercent !== false && <span className="font-num">{pct}%</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

const WHEEL = ['#519cff', '#ffd84d', '#ff7a7a', '#7be3a3', '#c49bff', '#ffb36b'];
function RouletteWidget({ o }: { o: WidgetOptions }) {
  const items = str(o, 'items', '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 8);
  const list = items.length ? items : ['꽝', '당첨'];
  const step = 360 / list.length;
  const grad = list.map((_, i) => `${WHEEL[i % WHEEL.length]} ${i * step}deg ${(i + 1) * step}deg`).join(',');
  return (
    <div className="w-full h-full flex flex-col items-center justify-center gap-[4%]">
      <div className="relative aspect-square h-[78%]">
        <div className="absolute inset-0 rounded-full border-[0.6cqh] border-white/80 shadow-[0_0_2cqh_rgba(0,0,0,.6)]" style={{ background: `conic-gradient(${grad})` }} />
        <div className="absolute left-1/2 -top-[4%] -translate-x-1/2 w-0 h-0 border-x-[1.4cqh] border-x-transparent border-t-[2.6cqh] border-t-white" />
      </div>
      <div style={{ fontSize: cq(18) }} className="px-[6%] rounded-full bg-black/70 text-white font-bold">
        {n(o, 'price', 3000).toLocaleString()}캐시 룰렛
      </div>
    </div>
  );
}

function RankWidget({ o }: { o: WidgetOptions }) {
  const donations = useData((d) => d.donations);
  const sums = new Map<string, number>();
  for (const d of donations) sums.set(d.nickname, (sums.get(d.nickname) ?? 0) + d.cash);
  const top = [...sums].sort((a, b) => b[1] - a[1]).slice(0, n(o, 'rows', 5));
  return (
    <div className="w-full h-full p-[6%] rounded-[1.4cqh] bg-[#0d0f13]/90 flex flex-col gap-[4%]">
      <div style={{ fontSize: cq(22) }} className="text-[#ffd84d] font-black truncate">{str(o, 'title', '후원 순위')}</div>
      {(top.length ? top : [['치즈냥', 50000] as [string, number]]).map(([name, cash], i) => (
        <div key={name} style={{ fontSize: cq(19) }} className="flex justify-between gap-[4%] text-white font-semibold">
          <span className="truncate">
            {i + 1}. {name}
          </span>
          {o.showAmount !== false && <span className="font-num shrink-0">{cash.toLocaleString()}</span>}
        </div>
      ))}
    </div>
  );
}

function TickerWidget({ o }: { o: WidgetOptions }) {
  const donations = useData((d) => d.donations);
  const list = donations.slice(0, n(o, 'count', 10));
  const text = list.length ? list.map((d) => `${d.nickname} ${d.cash.toLocaleString()}캐시`).join('   ·   ') : '치즈냥 5,000캐시   ·   피곤한고양이 1,000캐시';
  return (
    <div style={{ background: rgba(str(o, 'background', '#000000'), n(o, 'bgOpacity', 70)) }} className="w-full h-full overflow-hidden flex items-center">
      <div style={{ fontSize: cq(n(o, 'fontSize', 22)), animationDuration: `${Math.max(4, 40 / Math.max(1, n(o, 'speed', 6)))}s` }} className="ticker whitespace-nowrap text-white font-bold pl-[100%]">
        {text}
      </div>
    </div>
  );
}

function VideoWidget({ o }: { o: WidgetOptions }) {
  return (
    <div className="relative w-full h-full rounded-[1.4cqh] overflow-hidden bg-[linear-gradient(135deg,#1b1b1b,#2b0f0f)] flex items-center justify-center">
      <span className="w-[22%] aspect-square rounded-full bg-[#ff0033] flex items-center justify-center text-white">
        <Play style={{ width: cq(40), height: cq(40) }} fill="currentColor" />
      </span>
      {o.showInfo !== false && (
        <span style={{ fontSize: cq(16) }} className="absolute left-[4%] right-[4%] bottom-[5%] text-white font-semibold truncate">
          영상 후원 · 최대 {n(o, 'maxSeconds', 60)}초
        </span>
      )}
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
