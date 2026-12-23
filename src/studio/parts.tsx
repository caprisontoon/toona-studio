// 투네이션 스튜디오 공용 조각: 소스 아이콘, 버튼, 태그, 세그먼트, 접는 묶음, 입력칸
import {
  AppWindow,
  Bell,
  Clapperboard,
  Box,
  Brush,
  Coins,
  Dices,
  Gift,
  History,
  Joystick,
  QrCode,
  Rows3,
  StickyNote,
  Swords,
  Users,
  Film,
  PaintBucket,
  Gamepad2,
  Globe,
  ListOrdered,
  Gauge,
  Heart,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  Monitor,
  Radio,
  Sparkles,
  SquareCheck,
  Target,
  TextQuote,
  Type,
  Video,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { KIND_META, type PlanItem, type SourceKind } from './store';

export const ICONS: Record<PlanItem['icon'], LucideIcon> = {
  game: Gamepad2,
  display: Monitor,
  window: AppWindow,
  webcam: Video,
  image: ImageIcon,
  media: Film,
  color: PaintBucket,
  text: Type,
  browser: Globe,
  toonAlert: Bell,
  toonChat: MessageSquare,
  toonQr: QrCode,
  toonGoal: Target,
  toonTotal: Coins,
  toonRecent: TextQuote,
  toonEvent: Rows3,
  toonMini: History,
  toonRank: ListOrdered,
  toonWishlist: Gift,
  toonVote: SquareCheck,
  toonQuest: Swords,
  toonDrawing: Brush,
  toonLuckybox: Box,
  toonPlay: Joystick,
  toonGacha: Dices,
  toonWallpaper: StickyNote,
  toonCrew: Users,
  chearAlert: Bell,
  chearChat: MessageSquare,
  scene: Clapperboard,
  stream: Radio,
  mic: Mic,
  bell: Bell,
  heart: Heart,
  gauge: Gauge,
  sparkle: Sparkles,
};

const isToon = (k: PlanItem['icon']) => k in KIND_META && !!KIND_META[k as SourceKind].widget;

/**
 * 소스 아이콘 칸. 투네이션 위젯 = brand 채움 (variant 'T'면 흰 "T" 800, 아니면 위젯 아이콘), 다른 소스 = raised 칸 + sec 아이콘.
 */
export function SrcIcon({ kind, size = 26, variant = 'icon' }: { kind: PlanItem['icon']; size?: number; variant?: 'T' | 'icon' }) {
  const Icon = ICONS[kind];
  const toon = isToon(kind);
  return (
    <span
      style={{ width: size, height: size }}
      className={`shrink-0 rounded-control flex items-center justify-center ${toon ? 'bg-brand text-white' : 'bg-surface-raised border border-line text-text-secondary'}`}
    >
      {toon && variant === 'T' ? <b className="text-[12px] font-extrabold leading-none">T</b> : <Icon size={Math.round(size * 0.55)} />}
    </span>
  );
}

type BtnVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'live' | 'stop' | 'warning' | 'danger';
const BTN: Record<BtnVariant, string> = {
  primary: 'bg-brand text-text-on-brand hover:bg-brand-hover',
  secondary: 'bg-surface-raised border border-line-strong text-text hover:bg-surface-sunken',
  outline: 'border border-line-control text-text hover:bg-surface-raised',
  ghost: 'text-text-secondary hover:text-text hover:bg-surface-raised',
  live: 'bg-danger-strong text-white hover:brightness-110',
  stop: 'bg-danger-tint border border-danger-line text-danger-text hover:brightness-110',
  warning: 'bg-warning text-text-on-warning hover:brightness-105',
  danger: 'bg-danger-strong text-white hover:brightness-110',
};

/** 스튜디오 버튼: 높이 32(sm 28), 모서리 6, 아이콘 + 글자 한 줄 */
export function SBtn({ variant = 'secondary', size = 'md', className = '', ...props }: React.ComponentProps<'button'> & { variant?: BtnVariant; size?: 'sm' | 'md' | 'lg' }) {
  const dim = size === 'sm' ? 'h-7 px-2.5 text-caption' : size === 'lg' ? 'h-10 px-4 text-body' : 'h-8 px-3 text-body';
  return (
    <button
      type="button"
      className={`${dim} inline-flex items-center justify-center gap-1.5 rounded-control font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${BTN[variant]} ${className}`}
      {...props}
    />
  );
}

/** 작은 태그 (10~11 / 700) */
export function Tag({ tone, children, className = '' }: { tone: 'brand' | 'danger' | 'warning' | 'success' | 'muted' | 'outline'; children: ReactNode; className?: string }) {
  const c = {
    brand: 'bg-brand text-white',
    danger: 'bg-danger-strong text-white',
    warning: 'bg-warning-tint text-warning-text',
    success: 'bg-success-tint text-success',
    muted: 'bg-surface-sunken text-text-tertiary border border-line',
    outline: 'bg-black text-brand-bi border border-brand-bi',
  }[tone];
  return <span className={`shrink-0 inline-flex items-center h-[18px] px-1.5 rounded-tag text-[10px] font-bold leading-none whitespace-nowrap ${c} ${className}`}>{children}</span>;
}

/** 세그먼트 (높이 32): 선택 = brand 채움 */
export function Seg<T extends string | number>({ value, options, onChange, label, disabled = [] }: { value: T; options: [T, string][]; onChange: (v: T) => void; label?: string; disabled?: T[] }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex h-[34px] p-0.5 gap-0.5 rounded-control bg-surface-raised border border-line">
      {options.map(([v, l]) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={value === v}
          disabled={disabled.includes(v)}
          onClick={() => onChange(v)}
          className={`flex-1 min-w-[64px] px-3 rounded-[4px] text-caption whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${value === v ? 'bg-brand text-white font-bold' : 'text-text-secondary hover:text-text'}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

/** 접히는 묶음: 머리 40 + 내용, 접혀 있으면 머리 오른쪽에 현재 값 요약 */
export function Group({ title, summary, defaultOpen = true, children }: { title: string; summary?: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="rounded-[8px] border border-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="w-full h-10 px-3 flex items-center gap-2 text-left">
        <span className="text-body font-bold text-text">{title}</span>
        {!open && summary && <span className="ml-auto text-micro text-text-tertiary truncate">{summary}</span>}
        <svg viewBox="0 0 24 24" width="14" height="14" className={`${open || !summary ? 'ml-auto' : ''} shrink-0 text-text-secondary transition-transform ${open ? '' : '-rotate-90'}`} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && <div className="px-3 pb-3 space-y-3">{children}</div>}
    </section>
  );
}

/** 라벨 + 오른쪽 값 + 슬라이더 (+ 최소·최대 글자) */
export function RangeField({ label, value, min, max, step = 1, unit = '', onChange, ends }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; ends?: boolean }) {
  return (
    <label className="block">
      <span className="flex items-center justify-between text-caption">
        <span className="text-text-secondary">{label}</span>
        <span className="font-num font-semibold text-text">
          {value.toLocaleString()}
          {unit}
        </span>
      </span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="slider w-full mt-1" style={{ '--fill': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} />
      {ends && (
        <span className="flex justify-between text-micro text-text-tertiary font-num">
          <span>
            {min}
            {unit}
          </span>
          <span>
            {max}
            {unit}
          </span>
        </span>
      )}
    </label>
  );
}

/** 입력칸 공통 클래스 (높이 36, 포커스 live 테두리) */
export const inputCls = 'h-9 w-full px-3 rounded-control bg-surface-raised border border-line text-body text-text placeholder:text-text-tertiary outline-none focus:border-live disabled:opacity-50';

/** 밑줄 탭 (소스 추가 창, 위젯 페이지) */
export function TabBar<T extends string>({ value, tabs, onChange }: { value: T; tabs: [T, string][]; onChange: (id: T) => void }) {
  return (
    <div role="tablist" className="flex items-center gap-6">
      {tabs.map(([id, label]) => (
        <button key={id} role="tab" aria-selected={value === id} onClick={() => onChange(id)} className={`h-11 px-1 text-body font-semibold border-b-2 -mb-px ${value === id ? 'border-brand text-text' : 'border-transparent text-text-secondary hover:text-text'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}
