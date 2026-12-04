// 미니 피드 (스트림랩스 Mini Feed 자리): 들어온 투네이션 후원 목록 + 알림 제어.
// 머리줄 오른쪽: 필터 · 알림 일시 정지 · 지금 알림 건너뛰기 · 퀵 제어(그림·뽑기) · 대기 중인 후원.
// 로그인 전에는 설정 > 투네이션 연동으로 안내한다.
import { Filter, Pause, Play, RotateCcw, SkipForward, SlidersHorizontal, Hourglass } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '../../state/app';
import { useData, useNow } from '../../lib/hooks';
import { KIND_LABEL, relativeTime } from '../../lib/donation';
import { kindColor } from '../../lib/kindColors';
import { Popover } from '../../components/ui';
import { useStore } from '../../state/store';
import type { Donation, DonationKind, QuickKind } from '../../types';
import { SBtn } from '../parts';
import { openDock, openSettings, studioStore } from '../store';
import { HeadBtn } from './Panels';

const GROUPS: { id: string; label: string; kinds: DonationKind[] }[] = [
  { id: 'cash', label: '후원 (텍스트·음성·시그니처)', kinds: ['text', 'voice', 'signature', 'mini', 'gift'] },
  { id: 'video', label: '영상 후원', kinds: ['video'] },
  { id: 'drawing', label: '그림 후원', kinds: ['drawing'] },
  { id: 'game', label: '게임·룰렛·뽑기', kinds: ['game', 'roulette', 'luckybox', 'play', 'quest', 'vote', 'wishlist'] },
];

export function MiniFeed() {
  const ready = useData((d) => d.session.phase === 'ready');
  const donations = useData((d) => d.donations);
  const paused = useData((d) => d.paused);
  const pending = useData((d) => d.pending.length);
  const collapsed = useStore(studioStore, (s) => s.feedCollapsed);
  const [hidden, setHidden] = useState<string[]>([]);
  const [filterOpen, setFilterOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const filterBtn = useRef<HTMLButtonElement>(null);
  const quickBtn = useRef<HTMLButtonElement>(null);
  const now = useNow(30_000);
  const hiddenKinds = new Set(GROUPS.filter((g) => hidden.includes(g.id)).flatMap((g) => g.kinds));
  const list = donations.filter((d) => !hiddenKinds.has(d.kind)).slice(0, 50);

  return (
    <section data-testid="minifeed" className="h-full min-h-0 flex flex-col">
      <header className="h-9 shrink-0 flex items-center gap-1.5 px-1">
        <button onClick={() => studioStore.set({ feedCollapsed: !collapsed })} className="text-[0.9375rem] font-bold text-text">
          미니 피드
        </button>
        {paused.alert && <span className="h-[18px] px-1.5 rounded-tag bg-warning-tint text-warning-text text-[10px] font-bold leading-[18px]">알림 일시 정지됨</span>}
        <div className="flex-1 flex items-center justify-end gap-0.5">
          <span ref={filterBtn as never}>
            <HeadBtn label="필터" active={hidden.length > 0} onClick={() => setFilterOpen((v) => !v)}>
              <Filter size={15} />
            </HeadBtn>
          </span>
          <HeadBtn label={paused.alert ? '알림 다시 시작' : '알림 일시 정지'} active={paused.alert} disabled={!ready} onClick={() => api.togglePause('alert')}>
            {paused.alert ? <Play size={15} /> : <Pause size={15} />}
          </HeadBtn>
          <HeadBtn label="지금 알림 건너뛰기" disabled={!ready} onClick={() => api.skip('alert')}>
            <SkipForward size={15} />
          </HeadBtn>
          <span ref={quickBtn as never}>
            <HeadBtn label="퀵 제어 (그림·뽑기)" active={paused.drawing || paused.draw} disabled={!ready} onClick={() => setQuickOpen((v) => !v)}>
              <SlidersHorizontal size={15} />
            </HeadBtn>
          </span>
          <button
            onClick={() => openDock('pending')}
            disabled={!ready}
            className={`ml-1 h-7 px-2 rounded-control flex items-center gap-1 text-caption font-semibold disabled:opacity-40 ${pending ? 'bg-warning-tint text-warning-text' : 'text-text-secondary hover:bg-surface-raised'}`}
          >
            <Hourglass size={13} /> 대기 중인 후원 <b className="font-num">{pending}</b>
          </button>
        </div>
      </header>
      <Popover anchor={filterBtn.current} open={filterOpen} onClose={() => setFilterOpen(false)} align="right" className="w-56 p-2 space-y-1">
        <div className="px-1 pb-1 text-caption font-bold text-text-secondary">미니 피드에 보일 후원</div>
        {GROUPS.map((g) => (
          <label key={g.id} className="h-8 px-1 flex items-center gap-2 rounded-tag hover:bg-surface-raised text-body cursor-pointer">
            <input type="checkbox" checked={!hidden.includes(g.id)} onChange={() => setHidden((h) => (h.includes(g.id) ? h.filter((x) => x !== g.id) : [...h, g.id]))} />
            {g.label}
          </label>
        ))}
      </Popover>
      <Popover anchor={quickBtn.current} open={quickOpen} onClose={() => setQuickOpen(false)} align="right" className="w-64 p-2">
        <div className="px-1 pb-1.5 text-caption font-bold text-text-secondary">퀵 제어</div>
        {(['alert', 'drawing', 'draw'] as QuickKind[]).map((k) => (
          <div key={k} className="h-9 px-1 flex items-center gap-2">
            <span className="flex-1 text-body text-text">{{ alert: '후원 알림', drawing: '그림 후원', draw: '뽑기' }[k]}</span>
            <SBtn size="sm" variant={paused[k] ? 'warning' : 'outline'} onClick={() => api.togglePause(k)}>
              {paused[k] ? <Play size={12} /> : <Pause size={12} />} {paused[k] ? '다시 시작' : '일시 정지'}
            </SBtn>
            <SBtn size="sm" variant="ghost" aria-label={`${k} 건너뛰기`} onClick={() => api.skip(k)}>
              <SkipForward size={13} />
            </SBtn>
          </div>
        ))}
      </Popover>
      {!collapsed && (
        <div className="flex-1 min-h-0 rounded-control bg-surface border border-line overflow-hidden">
          {!ready ? (
            <div className="h-full flex items-center justify-center gap-3 text-caption text-text-tertiary">
              투네이션에 로그인하면 후원이 여기에 보여요
              <SBtn size="sm" variant="primary" onClick={() => openSettings('toonation')}>
                로그인
              </SBtn>
            </div>
          ) : list.length === 0 ? (
            <div className="h-full flex items-center justify-center text-caption text-text-tertiary">표시할 이벤트 없음</div>
          ) : (
            <ul className="h-full overflow-y-auto divide-y divide-line-subtle">
              {list.map((d) => (
                <FeedRow key={d.id} d={d} now={now} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function FeedRow({ d, now }: { d: Donation; now: number }) {
  const playing = useData((x) => x.playingIds.includes(d.id));
  return (
    <li className={`group h-9 px-3 flex items-center gap-2.5 text-body ${playing ? 'playing-row' : ''}`}>
      <span className="shrink-0 w-1.5 h-1.5 rounded-pill" style={{ background: kindColor(d.kind) }} />
      <b className="shrink-0 text-text font-semibold max-w-[160px] truncate">{d.nickname}</b>
      <span className="shrink-0 font-num font-semibold text-text">{d.cash.toLocaleString()}캐시</span>
      <span className="shrink-0 text-micro text-text-tertiary">{KIND_LABEL[d.kind]}</span>
      <span className="flex-1 min-w-0 truncate text-text-secondary">{d.text ?? d.title ?? d.item ?? ''}</span>
      <span className="shrink-0 text-micro text-text-tertiary">{relativeTime(d.createdAt, now)}</span>
      <button aria-label="다시 재생" title="다시 재생" onClick={() => api.replay(d.id)} className="shrink-0 w-6 h-6 rounded-tag flex items-center justify-center text-text-tertiary opacity-0 group-hover:opacity-100 hover:text-text hover:bg-surface-raised">
        <RotateCcw size={13} />
      </button>
    </li>
  );
}
