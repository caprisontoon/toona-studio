// 오른쪽 도크: [AI 에이전트] · [대기 중인 후원]. 맨 오른쪽 세로 막대의 아이콘으로 열고 닫는다 (Ctrl+K = 에이전트).
// 방송 중 에이전트가 먼저 거는 알림(끊긴 프레임 등)은 도크가 닫혀 있어도 오른쪽 아래 카드로 보인다.
import { Hourglass, Sparkles, TriangleAlert, X } from 'lucide-react';
import { useStore } from '../state/store';
import { useData } from '../lib/hooks';
import { PendingView } from '../widgets/Pending';
import { Badge } from '../components/ui';
import { AgentPanel } from './AgentPanel';
import { dismissNotice, focusAgent, noticeToPlan } from './agent';
import { SBtn } from './parts';
import { openSettings, studioStore, type DockTab } from './store';

const TABS: { id: DockTab; label: string; icon: typeof Sparkles }[] = [
  { id: 'agent', label: 'AI 에이전트', icon: Sparkles },
  { id: 'pending', label: '대기 중인 후원', icon: Hourglass },
];

export function toggleDock(tab: DockTab) {
  const d = studioStore.get().dock;
  studioStore.set({ dock: { open: !(d.open && d.tab === tab), tab } });
  if (tab === 'agent') focusAgent();
}

/** 맨 오른쪽 세로 막대 */
export function DockRail() {
  const dock = useStore(studioStore, (s) => s.dock);
  const pending = useData((d) => d.pending.length);
  return (
    <div className="w-11 shrink-0 flex flex-col items-center gap-1 py-2 bg-canvas border-l border-line">
      {TABS.map(({ id, label, icon: Icon }) => {
        const on = dock.open && dock.tab === id;
        return (
          <button key={id} aria-label={label} title={id === 'agent' ? `${label} (Ctrl+K)` : label} aria-pressed={on} onClick={() => toggleDock(id)} className={`relative w-8 h-8 rounded-control flex items-center justify-center ${on ? 'bg-brand-tint text-link' : 'text-text-secondary hover:text-text hover:bg-surface-raised'}`}>
            <Icon size={17} />
            {id === 'pending' && pending > 0 && <Badge count={pending} className="absolute -top-1 -right-1" />}
          </button>
        );
      })}
    </div>
  );
}

/** 도크 내용 (열렸을 때) */
export function DockPanel() {
  const dock = useStore(studioStore, (s) => s.dock);
  const ready = useData((d) => d.session.phase === 'ready');
  if (!dock.open) return null;
  const tab = TABS.find((t) => t.id === dock.tab)!;
  return (
    <aside aria-label={tab.label} className="slide-in w-[360px] shrink-0 flex flex-col bg-surface border-l border-line" data-testid="dock">
      <header className="h-11 shrink-0 flex items-center gap-2 pl-4 pr-1.5 border-b border-line">
        <tab.icon size={15} className="text-link" />
        <h2 className="flex-1 text-body font-bold text-text">{tab.label}</h2>
        <button aria-label="도크 닫기" onClick={() => studioStore.set((s) => ({ dock: { ...s.dock, open: false } }))} className="w-8 h-8 rounded-control flex items-center justify-center text-text-secondary hover:text-text hover:bg-surface-raised">
          <X size={16} />
        </button>
      </header>
      {dock.tab === 'agent' ? (
        <AgentPanel onOpenStream={() => openSettings('stream')} />
      ) : ready ? (
        <div className="flex-1 min-h-0">
          <PendingView studio emptyText="대기 중인 후원이 없어요." />
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center text-caption text-text-tertiary">
          투네이션에 로그인하면 승인을 기다리는 영상·그림·게임 후원이 여기에 보여요.
          <SBtn size="sm" variant="primary" onClick={() => openSettings('toonation')}>
            로그인
          </SBtn>
        </div>
      )}
    </aside>
  );
}

/** 방송 중 에이전트 알림 카드 */
export function NoticeCard() {
  const notice = useStore(studioStore, (s) => s.notice);
  const dock = useStore(studioStore, (s) => s.dock);
  if (!notice) return null;
  return (
    <div role="alert" className={`pop fixed bottom-16 z-popover w-[340px] rounded-card border border-warning-line bg-surface shadow-float p-3.5 ${dock.open ? 'right-[416px]' : 'right-14'}`}>
      <div className="flex items-start gap-2">
        <TriangleAlert size={16} className="shrink-0 mt-0.5 text-warning" />
        <div className="flex-1 min-w-0">
          <div className="text-body font-bold text-text">{notice.title}</div>
          <p className="mt-1 text-caption text-text-secondary leading-relaxed">{notice.text}</p>
          <div className="mt-2.5 flex gap-2">
            <SBtn
              size="sm"
              variant="primary"
              onClick={() => {
                noticeToPlan();
                studioStore.set({ dock: { open: true, tab: 'agent' } });
              }}
            >
              <Sparkles size={13} /> 계획 보기
            </SBtn>
            <SBtn size="sm" variant="ghost" onClick={dismissNotice}>
              괜찮아요
            </SBtn>
          </div>
        </div>
      </div>
    </div>
  );
}
