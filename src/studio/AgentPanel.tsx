// 오른쪽 도크 [방송 도우미(AI 에이전트)] 탭.
// 맨 위: 지금 상황(방송 전 · 방송 중 시간 · 방송 끝) + 자리 비움 띠 + ⋯ 메뉴(먼저 알리기 설정·대화 지우기)
// 가운데: 대화 · 계획 카드(승인 → 적용 → 되돌리기) · 점검 · 문제 해결 · 후원 감사 · 방송 정리 · 장면 고르기 카드.
//         대화를 막 시작했으면 상황에 맞는 큰 버튼(지금 할 만한 일)
// 아래: 승인 대기 계획 [모두 적용] · 상황별 추천 말 · 입력 (↑ 지난 말 다시)
import { Check, CheckCheck, CircleCheck, ClipboardCheck, Coffee, Film, Gauge, Heart, LayoutTemplate, Lightbulb, Mic, MicOff, MoreHorizontal, Send, Sparkles, Trash2, TriangleAlert, Undo2, Wrench } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../state/store';
import { useData } from '../lib/hooks';
import { Popover } from '../components/ui';
import { applyAll, applyPlan, canUndo, cancelPlan, clearAgent, comeBack, fixAll, fixCheck, markThanked, pendingPlans, pickSceneTemplate, runAgent, undo, unthanked } from './agent';
import { CAPABILITIES, HELP_PHASE_LABEL, phaseOf, suggestions, type Phase } from './agentBrain';
import { HELP_TOPICS } from './agentHelp';
import { TEMPLATE_IDS, templateById } from './sceneTemplates';
import { clock, type Recap } from './streamRecap';
import { SBtn, SrcIcon, Tag } from './parts';
import { micChannel, studioStore, type AgentMessage, type AgentPrefs } from './store';

const OP_COLOR = { 추가: 'text-success', 변경: 'text-link', 삭제: 'text-danger-text' } as const;

/** 1초마다 다시 그리기 (on일 때만) */
function useNow(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

function usePhase(): Phase {
  const live = useStore(studioStore, (s) => s.live.state === 'live' || s.live.state === 'starting');
  const endedAt = useStore(studioStore, (s) => s.lastLive?.until ?? null);
  return phaseOf({ live, endedAt, now: Date.now() });
}

/** 감사 인사를 안 한 후원 (후원·감사 표시가 바뀌면 다시 센다) */
function useUnthanked() {
  const donations = useData((d) => d.donations);
  const thanked = useStore(studioStore, (s) => s.agentThanked);
  const live = useStore(studioStore, (s) => s.live);
  const last = useStore(studioStore, (s) => s.lastLive);
  return useMemo(() => unthanked(), [donations, thanked, live, last]);
}

export function AgentPanel({ onOpenStream }: { onOpenStream: () => void }) {
  const messages = useStore(studioStore, (s) => s.agent);
  const busy = useStore(studioStore, (s) => s.agentBusy);
  const focus = useStore(studioStore, (s) => s.agentFocus);
  const away = useStore(studioStore, (s) => !!s.away);
  const micMuted = useStore(studioStore, (s) => micChannel(s).muted);
  const checked = useStore(studioStore, (s) => s.checksRun);
  const replayOn = useStore(studioStore, (s) => s.replay === 'live');
  const phase = usePhase();
  const thanks = useUnthanked();
  const waiting = pendingPlans();
  const [text, setText] = useState('');
  const sent = useRef<string[]>([]);
  const back = useRef(-1);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages, busy]);
  useEffect(() => {
    if (focus) input.current?.focus();
  }, [focus]);
  const send = (t: string) => {
    if (busy || !t.trim()) return;
    runAgent(t);
    sent.current = [t, ...sent.current.filter((x) => x !== t)].slice(0, 20);
    back.current = -1;
    setText('');
  };
  const chips = suggestions({ phase, away, micMuted, checked, unthanked: thanks.length, replayOn });
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <StatusBar phase={phase} />
      <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3.5" data-testid="agent-messages">
        {messages.map((m) => (m.role === 'user' ? <UserMsg key={m.id} text={m.text} /> : <AgentMsg key={m.id} m={m} onOpenStream={onOpenStream} send={send} />))}
        {messages.length <= 1 && <HomeCards phase={phase} away={away} micMuted={micMuted} thanks={thanks.length} send={send} />}
        {busy && (
          <div className="flex items-center gap-2.5">
            <AgentAvatar />
            <span className="flex gap-1" aria-hidden>
              {[0, 1, 2].map((i) => (
                <span key={i} className="w-1.5 h-1.5 rounded-pill bg-text-tertiary animate-bounce" style={{ animationDelay: `${i * 0.15}s` }} />
              ))}
            </span>
            <span className="text-caption text-text-tertiary">생각하는 중…</span>
          </div>
        )}
        <div ref={end} />
      </div>
      <div className="shrink-0 border-t border-line p-3 space-y-2.5">
        {waiting.length > 1 && (
          <div className="flex items-center gap-2 rounded-control bg-brand-tint px-3 py-2">
            <span className="flex-1 text-caption font-semibold text-text">승인 대기 계획 {waiting.length}개</span>
            <SBtn size="sm" variant="primary" onClick={applyAll}>
              <CheckCheck size={13} /> 모두 적용
            </SBtn>
          </div>
        )}
        <div className="flex flex-wrap gap-1.5" aria-label="추천 말">
          {chips.map((c) => (
            <button key={c.say + c.label} disabled={busy} onClick={() => send(c.say)} className="h-[26px] px-2.5 rounded-pill border border-line-control text-caption text-text-secondary hover:text-text hover:bg-surface-raised disabled:opacity-50">
              {c.label}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
          className="flex gap-2"
        >
          <input
            ref={input}
            aria-label="에이전트에게 말하기"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // ↑ ↓: 지난 말 다시 쓰기
              if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
              if (!sent.current.length || (e.key === 'ArrowUp' && text && back.current === -1)) return;
              e.preventDefault();
              back.current = Math.max(-1, Math.min(sent.current.length - 1, back.current + (e.key === 'ArrowUp' ? 1 : -1)));
              setText(back.current === -1 ? '' : sent.current[back.current]);
            }}
            placeholder={phase === 'live' ? '예: 잠깐 자리 비울게 · 마이크 꺼 줘' : '예: 롤 방송 장면 만들어 줘 · 소리가 안 나가요'}
            className="flex-1 min-w-0 h-10 px-3 rounded-control bg-surface-raised border border-line text-body text-text placeholder:text-text-tertiary outline-none focus:border-live"
          />
          <button type="submit" aria-label="보내기" disabled={!text.trim() || busy} className="w-10 h-10 shrink-0 rounded-control bg-brand text-white flex items-center justify-center hover:bg-brand-hover disabled:opacity-50">
            <Send size={16} />
          </button>
        </form>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 맨 위 상황 띠

function StatusBar({ phase }: { phase: Phase }) {
  const since = useStore(studioStore, (s) => (s.live.state === 'live' ? s.live.since : null));
  const away = useStore(studioStore, (s) => s.away);
  const now = useNow(!!since || !!away);
  return (
    <div className="shrink-0 border-b border-line-subtle">
      <div className="h-10 px-3.5 flex items-center gap-2">
        {phase === 'live' ? (
          <span className="flex items-center gap-1.5 text-caption font-bold text-danger-text">
            <span className="w-2 h-2 rounded-pill bg-danger-strong animate-pulse" />
            방송 중{since ? <span className="font-num">{clock(now - since)}</span> : null}
          </span>
        ) : (
          <span className="text-caption font-semibold text-text-secondary">{HELP_PHASE_LABEL[phase]}</span>
        )}
        <span className="ml-auto" />
        <AgentMenu />
      </div>
      {away && (
        <div className="mx-3 mb-2.5 rounded-control bg-warning-tint border border-warning-line px-3 py-2 flex items-center gap-2" role="status">
          <Coffee size={15} className="shrink-0 text-warning" />
          <span className="flex-1 min-w-0 text-caption text-text">
            자리 비움 중 · <span className="font-num">{clock(now - away.since)}</span>
          </span>
          <SBtn size="sm" variant="warning" onClick={comeBack}>
            돌아왔어요
          </SBtn>
        </div>
      )}
    </div>
  );
}

function AgentMenu() {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const prefs = useStore(studioStore, (s) => s.agentPrefs);
  const toggle = (k: keyof AgentPrefs) => studioStore.set((s) => ({ agentPrefs: { ...s.agentPrefs, [k]: !s.agentPrefs[k] } }));
  const row = (k: keyof AgentPrefs, label: string, desc: string) => (
    <button role="menuitemcheckbox" aria-checked={prefs[k]} onClick={() => toggle(k)} className="w-full px-3 py-2 flex items-start gap-2 text-left hover:bg-surface-raised">
      <span className="w-4 shrink-0 pt-0.5 text-link">{prefs[k] && <Check size={14} />}</span>
      <span className="min-w-0">
        <span className="block text-body text-text">{label}</span>
        <span className="block text-micro text-text-tertiary">{desc}</span>
      </span>
    </button>
  );
  return (
    <>
      <button ref={btn} aria-label="방송 도우미 설정" onClick={() => setOpen((v) => !v)} className="w-7 h-7 rounded-control flex items-center justify-center text-text-secondary hover:text-text hover:bg-surface-raised">
        <MoreHorizontal size={16} />
      </button>
      <Popover anchor={btn.current} open={open} onClose={() => setOpen(false)} align="right" className="w-72 py-1">
        <div role="menu" aria-label="방송 도우미 설정">
          <div className="px-3 pt-1.5 pb-1 text-micro font-semibold text-text-tertiary">먼저 알리기</div>
          {row('micReminder', '마이크가 꺼진 채 방송하면 알리기', '방송 중 마이크가 1분 넘게 꺼져 있으면 알려 줘요. 자리 비움 중엔 알리지 않아요.')}
          {row('recap', '방송이 끝나면 정리하기', '시간·후원·감사할 사람·다시 보기에 쓸 순간을 정리해요.')}
          {row('awayPauseAlerts', '자리 비울 때 알림도 멈추기', '후원은 쌓였다가 돌아오면 차례로 나와요.')}
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              clearAgent();
            }}
            className="w-full h-9 px-3 mt-1 flex items-center gap-2 text-left text-body text-text-secondary hover:bg-surface-raised border-t border-line"
          >
            <Trash2 size={14} /> 대화 지우기
          </button>
        </div>
      </Popover>
    </>
  );
}

// ------------------------------------------------------------------ 지금 할 만한 일 (대화를 막 시작했을 때)

function HomeCards({ phase, away, micMuted, thanks, send }: { phase: Phase; away: boolean; micMuted: boolean; thanks: number; send: (t: string) => void }) {
  const tiles: { icon: ReactNode; title: string; desc: string; say: string }[] =
    phase === 'live'
      ? [
          away ? { icon: <Coffee size={18} />, title: '돌아왔어요', desc: '장면·마이크·알림을 원래대로', say: '돌아왔어' } : { icon: <Coffee size={18} />, title: '잠깐 자리 비우기', desc: '자리 비움 장면 · 마이크 끄기 · 알림 멈춤', say: '잠깐 자리 비울게' },
          { icon: <Heart size={18} />, title: thanks ? `감사 인사 ${thanks}명` : '후원 감사 목록', desc: '게임하다 놓친 후원을 먼저 온 순서로', say: '감사 못 한 후원 보여 줘' },
          { icon: <Film size={18} />, title: '방금 장면 저장', desc: '명장면을 클립 파일로 남기기', say: '방금 장면 저장해 줘' },
          micMuted ? { icon: <Mic size={18} />, title: '마이크 켜기', desc: '지금 마이크가 꺼져 있어요', say: '마이크 켜 줘' } : { icon: <MicOff size={18} />, title: '마이크 끄기', desc: '단축키 M으로도 돼요', say: '마이크 꺼 줘' },
        ]
      : phase === 'after'
        ? [
            { icon: <ClipboardCheck size={18} />, title: '오늘 방송 정리', desc: '시간 · 후원 · 다시 보기에 쓸 순간', say: '오늘 방송 정리해 줘' },
            { icon: <Heart size={18} />, title: thanks ? `감사 인사 ${thanks}명` : '후원 감사 목록', desc: '아직 인사 못 한 후원', say: '감사 못 한 후원 보여 줘' },
            { icon: <LayoutTemplate size={18} />, title: '엔딩 장면 만들기', desc: '후원 순위와 끝인사', say: '엔딩 장면 만들어 줘' },
          ]
        : [
            { icon: <ClipboardCheck size={18} />, title: '방송 전 점검', desc: '소리 · 장면 · 알림 · 송출을 한 번에', say: '방송 전 점검해 줘' },
            { icon: <LayoutTemplate size={18} />, title: '장면 만들기', desc: '게임 · 토크 · 노래 · 그림 방송', say: '장면 만들어 줘' },
            { icon: <Wrench size={18} />, title: '문제 해결', desc: '소리 · 화면 · 알림이 이상할 때', say: '뭐 할 수 있어?' },
            { icon: <Gauge size={18} />, title: '자동 최적화', desc: '이 PC에 맞는 화질 찾기', say: '자동 최적화 해 줘' },
          ];
  return (
    <div className="ml-8 space-y-2" data-testid="agent-home">
      <div className="text-micro font-semibold text-text-tertiary">지금 할 만한 일</div>
      <div className="grid grid-cols-2 gap-2">
        {tiles.map((t) => (
          <button key={t.title} onClick={() => send(t.say)} className="text-left rounded-card border border-line bg-surface-raised hover:border-line-strong hover:bg-surface-sunken p-2.5">
            <span className="text-link">{t.icon}</span>
            <span className="mt-1.5 block text-caption font-bold text-text">{t.title}</span>
            <span className="block text-micro text-text-tertiary leading-snug">{t.desc}</span>
          </button>
        ))}
      </div>
      {phase === 'before' && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {HELP_TOPICS.slice(0, 5).map((h) => (
            <button key={h.id} onClick={() => send(h.ask)} className="h-[26px] px-2.5 rounded-pill bg-surface-raised text-caption text-text-secondary hover:text-text">
              {h.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ 말풍선

function AgentAvatar() {
  return (
    <span className="w-6 h-6 shrink-0 rounded-pill bg-brand-tint text-link flex items-center justify-center">
      <Sparkles size={12} />
    </span>
  );
}

function UserMsg({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <div translate="no" className="max-w-[80%] px-3 py-2 rounded-[12px_12px_2px_12px] bg-brand text-white text-body font-semibold">{text}</div>
    </div>
  );
}

function AgentMsg({ m, onOpenStream, send }: { m: AgentMessage; onOpenStream: () => void; send: (t: string) => void }) {
  return (
    <div className="space-y-2.5">
      <div className="flex gap-2.5">
        <AgentAvatar />
        <p className="text-body text-text-body leading-relaxed">{m.text}</p>
      </div>
      {m.plan && <PlanCard id={m.id} plan={m.plan} />}
      {m.checks && <ChecksCard checks={m.checks} onOpenStream={onOpenStream} />}
      {m.card?.kind === 'help' && <HelpCard send={send} />}
      {m.card?.kind === 'suggest' && <ChipsCard items={m.card.items} send={send} />}
      {m.card?.kind === 'templates' && <TemplatesCard text={m.card.text} />}
      {m.card?.kind === 'thanks' && <ThanksCard />}
      {m.card?.kind === 'recap' && <RecapCard recap={m.card.recap} send={send} />}
      {m.card?.kind === 'trouble' && <TroubleCard result={m.card.result} />}
      {m.undoable && (
        <div className="ml-8">
          <SBtn size="sm" variant="outline" onClick={() => undo(m.id)}>
            <Undo2 size={13} /> 되돌리기
          </SBtn>
        </div>
      )}
    </div>
  );
}

const Card = ({ title, right, children, tone = 'line' }: { title: ReactNode; right?: ReactNode; children: ReactNode; tone?: 'line' | 'danger' }) => (
  <div className={`ml-8 rounded-card border overflow-hidden bg-surface ${tone === 'danger' ? 'border-danger-line' : 'border-line'}`}>
    <div className="min-h-10 px-3 py-2 flex items-center gap-1.5 border-b border-line-subtle">
      <span className="text-body font-bold text-text min-w-0 truncate">{title}</span>
      {right && <span className="ml-auto flex shrink-0 gap-1">{right}</span>}
    </div>
    {children}
  </div>
);

// ------------------------------------------------------------------ 계획 카드

function PlanCard({ id, plan }: { id: string; plan: NonNullable<AgentMessage['plan']> }) {
  const risk = plan.risk === 'confirm';
  if (plan.status === 'applied')
    return (
      <div className="ml-8 rounded-card border border-line bg-surface-raised px-3 py-2.5 flex items-center gap-2.5">
        <span className="w-6 h-6 shrink-0 rounded-pill bg-success-tint text-success flex items-center justify-center">
          <Check size={14} strokeWidth={3} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-body font-bold text-text truncate">{plan.summary}</div>
          {plan.sub && <div className="text-micro text-text-tertiary truncate">{plan.sub}</div>}
        </div>
        {!risk && canUndo(id) && (
          <SBtn size="sm" variant="outline" onClick={() => undo(id)}>
            <Undo2 size={13} /> 되돌리기
          </SBtn>
        )}
      </div>
    );
  if (plan.status === 'canceled' || plan.status === 'undone')
    return <div className="ml-8 rounded-card border border-dashed border-line-control px-3 py-2.5 text-caption text-text-tertiary">{plan.summary}</div>;

  return (
    <div className={`ml-8 rounded-card border overflow-hidden ${risk ? 'border-danger-line' : 'border-line'}`}>
      <div className={`h-10 px-3 flex items-center gap-2 ${risk ? 'bg-danger-tint' : 'bg-brand-tint'}`}>
        <Tag tone={risk ? 'danger' : 'brand'}>{risk ? '확인 필요' : '계획'}</Tag>
        <span className="text-body font-bold text-text truncate">{plan.title}</span>
        {!risk && <span className="ml-auto shrink-0 text-micro font-semibold text-link">승인 대기</span>}
      </div>
      {risk ? (
        <ul className="px-3 py-2.5 space-y-1 bg-surface">
          {plan.items.map((it) => (
            <li key={it.name} className="text-caption text-text-body">
              · {it.name}
            </li>
          ))}
        </ul>
      ) : (
        <ul className="bg-surface divide-y divide-line-subtle">
          {plan.items.map((it, i) => (
            <li key={`${it.name}${i}`} className="flex items-center gap-2.5 px-3 py-2">
              <SrcIcon kind={it.icon} size={22} />
              <div className="min-w-0 flex-1">
                <div className="text-caption font-semibold text-text truncate">{it.name}</div>
                {it.desc && <div className="text-micro text-text-tertiary truncate">{it.desc}</div>}
              </div>
              <span className={`shrink-0 text-micro font-bold ${OP_COLOR[it.op]}`}>{it.op}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="px-3 py-2.5 flex items-center gap-2 bg-surface border-t border-line-subtle">
        {!risk && <span className="text-micro text-text-tertiary">적용한 뒤에도 되돌릴 수 있어요</span>}
        <span className="ml-auto flex gap-1.5">
          <SBtn variant="outline" onClick={() => cancelPlan(id)}>
            취소
          </SBtn>
          <SBtn variant={risk ? 'danger' : 'primary'} onClick={() => applyPlan(id)}>
            {risk ? '확인하고 실행' : '적용'}
          </SBtn>
        </span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 점검 · 문제 해결

function ChecksCard({ checks, onOpenStream }: { checks: NonNullable<AgentMessage['checks']>; onOpenStream: () => void }) {
  const bad = checks.filter((c) => !c.ok);
  const fixable = bad.filter((c) => c.fix && c.fix !== 'openStream').length;
  return (
    <Card
      title="방송 전 점검"
      right={
        <>
          {bad.length > 0 && <Tag tone="warning">확인 필요 {bad.length}</Tag>}
          <Tag tone="success">정상 {checks.length - bad.length}</Tag>
        </>
      }
    >
      <ul className="divide-y divide-line-subtle">
        {checks.map((c) => (
          <li key={c.id} className={`flex items-center gap-2.5 px-3 py-2.5 ${c.ok ? '' : 'bg-warning-tint'}`}>
            {c.ok ? <CircleCheck size={16} className="shrink-0 text-success" /> : <TriangleAlert size={16} className="shrink-0 text-warning" />}
            <div className="min-w-0 flex-1">
              <div className="text-caption font-bold text-text">{c.label}</div>
              <div className={`text-micro ${c.ok ? 'text-text-tertiary truncate' : 'text-text-secondary'}`}>{c.detail}</div>
            </div>
            {!c.ok && c.fix && (
              <SBtn size="sm" variant="warning" onClick={() => fixCheck(c.fix!, onOpenStream)}>
                고치기
              </SBtn>
            )}
          </li>
        ))}
      </ul>
      {fixable > 1 && (
        <div className="px-3 py-2.5 border-t border-line-subtle flex justify-end">
          <SBtn size="sm" variant="primary" onClick={() => fixAll(onOpenStream)}>
            <Wrench size={13} /> 모두 고치기 ({fixable})
          </SBtn>
        </div>
      )}
    </Card>
  );
}

function TroubleCard({ result }: { result: Extract<NonNullable<AgentMessage['card']>, { kind: 'trouble' }>['result'] }) {
  const bad = result.findings.filter((f) => !f.ok).length;
  return (
    <Card title={result.title} right={bad ? <Tag tone="warning">걸린 것 {bad}</Tag> : <Tag tone="success">설정 정상</Tag>}>
      <ul className="divide-y divide-line-subtle">
        {result.findings.map((f, i) => (
          <li key={`${f.label}${i}`} className={`flex items-start gap-2.5 px-3 py-2 ${f.ok ? '' : 'bg-warning-tint'}`}>
            {f.ok ? <CircleCheck size={15} className="shrink-0 mt-0.5 text-success" /> : <TriangleAlert size={15} className="shrink-0 mt-0.5 text-warning" />}
            <div className="min-w-0">
              <div className="text-caption font-bold text-text">{f.label}</div>
              <div className="text-micro text-text-secondary">{f.detail}</div>
            </div>
          </li>
        ))}
      </ul>
      {result.tips.length > 0 && (
        <div className="px-3 py-2.5 border-t border-line-subtle space-y-1.5">
          <div className="flex items-center gap-1.5 text-micro font-semibold text-text-tertiary">
            <Lightbulb size={12} /> 해 볼 일
          </div>
          {result.tips.map((t) => (
            <p key={t} className="text-micro text-text-secondary leading-relaxed">
              · {t}
            </p>
          ))}
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ 할 수 있는 일 · 비슷한 명령 · 장면 고르기

function HelpCard({ send }: { send: (t: string) => void }) {
  return (
    <div className="ml-8 space-y-3">
      {CAPABILITIES.map((g) => (
        <div key={g.group}>
          <div className="mb-1.5 text-micro font-semibold text-text-tertiary">{g.group}</div>
          <div className="flex flex-wrap gap-1.5">
            {g.items.map((c) => (
              <button key={c.label} onClick={() => send(c.say)} title={c.say} className="h-7 px-2.5 rounded-pill border border-line bg-surface-raised text-caption text-text hover:border-line-strong">
                {c.label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ChipsCard({ items, send }: { items: { label: string; say: string }[]; send: (t: string) => void }) {
  return (
    <div className="ml-8 flex flex-wrap gap-1.5">
      {items.map((c) => (
        <button key={c.label} onClick={() => send(c.say)} className="h-7 px-2.5 rounded-pill border border-brand/40 bg-brand-tint text-caption font-semibold text-link hover:brightness-110">
          {c.label}
        </button>
      ))}
    </div>
  );
}

function TemplatesCard({ text }: { text: string }) {
  return (
    <div className="ml-8 grid grid-cols-2 gap-2">
      {TEMPLATE_IDS.map((id) => {
        const t = templateById(id, text);
        return (
          <button key={id} onClick={() => pickSceneTemplate(id, text)} className="text-left rounded-card border border-line bg-surface-raised hover:border-line-strong p-2.5">
            <span className="block text-caption font-bold text-text">{t.label}</span>
            <span className="block text-micro text-text-tertiary leading-snug">{t.desc}</span>
          </button>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ 후원 감사 · 방송 정리

function ThanksCard() {
  const list = useUnthanked();
  const since = useStore(studioStore, (s) => (s.live.state === 'live' ? s.live.since : (s.lastLive?.since ?? null)));
  const [more, setMore] = useState(false);
  if (!list.length)
    return (
      <div className="ml-8 rounded-card border border-line bg-surface-raised px-3 py-2.5 flex items-center gap-2 text-caption text-text-secondary">
        <CircleCheck size={15} className="text-success" /> 모두 감사 인사를 했어요
      </div>
    );
  const shown = more ? list : list.slice(0, 6);
  return (
    <Card
      title="후원 감사 목록"
      right={
        <SBtn size="sm" variant="ghost" onClick={() => markThanked(list.map((x) => x.id))}>
          <CheckCheck size={13} /> 모두 인사함
        </SBtn>
      }
    >
      <ul className="divide-y divide-line-subtle" data-testid="thanks-list">
        {shown.map((d) => (
          <li key={d.id} className="flex items-start gap-2.5 px-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-1.5">
                <span className="text-caption font-bold text-text truncate">{d.nickname}</span>
                <span className="shrink-0 text-micro font-semibold text-link">{d.amount}</span>
                <span className="ml-auto shrink-0 text-micro font-num text-text-tertiary">{since && d.at >= since ? clock(d.at - since) : new Date(d.at).toTimeString().slice(0, 5)}</span>
              </div>
              {d.message && <div className="text-micro text-text-secondary line-clamp-2">{d.message}</div>}
            </div>
            <button aria-label={`${d.nickname} 감사 인사함`} title="감사 인사함" onClick={() => markThanked([d.id])} className="w-7 h-7 shrink-0 rounded-control border border-line flex items-center justify-center text-text-tertiary hover:text-success hover:border-success">
              <Check size={14} />
            </button>
          </li>
        ))}
      </ul>
      {list.length > shown.length && (
        <button onClick={() => setMore(true)} className="w-full h-8 border-t border-line-subtle text-caption text-link hover:bg-surface-raised">
          {list.length - shown.length}개 더 보기
        </button>
      )}
    </Card>
  );
}

function RecapCard({ recap, send }: { recap: Recap; send: (t: string) => void }) {
  const stat = (label: string, value: string) => (
    <div className="rounded-control bg-surface-raised px-2.5 py-2">
      <div className="text-micro text-text-tertiary">{label}</div>
      <div className="text-body font-bold text-text font-num">{value}</div>
    </div>
  );
  return (
    <Card title="방송 정리" right={<span className="text-micro text-text-tertiary font-num">{new Date(recap.since).toTimeString().slice(0, 5)} ~ {new Date(recap.until).toTimeString().slice(0, 5)}</span>}>
      <div className="p-3 grid grid-cols-3 gap-2">
        {stat('방송 시간', clock(recap.durationMs))}
        {stat('후원', `${recap.count}개`)}
        {stat('후원 캐시', recap.total.toLocaleString())}
      </div>
      {recap.top.length > 0 && (
        <div className="px-3 pb-2.5">
          <div className="mb-1 text-micro font-semibold text-text-tertiary">많이 후원해 주신 분</div>
          {recap.top.map((t, i) => (
            <div key={t.nickname} className="flex items-center gap-2 py-0.5 text-caption">
              <span className="w-4 text-text-tertiary font-num">{i + 1}</span>
              <span className="flex-1 min-w-0 truncate text-text font-semibold">{t.nickname}</span>
              <span className="text-text-secondary font-num">{t.total.toLocaleString()}캐시 · {t.count}번</span>
            </div>
          ))}
        </div>
      )}
      {recap.moments.length > 0 && (
        <div className="px-3 pb-2.5">
          <div className="mb-1 text-micro font-semibold text-text-tertiary">다시 보기 편집에 쓸 순간</div>
          {recap.moments.map((m) => (
            <div key={`${m.offsetMs}${m.label}`} className="flex items-center gap-2 py-0.5 text-caption">
              <span className="w-14 shrink-0 font-num text-link">{clock(m.offsetMs)}</span>
              <span className="min-w-0 truncate text-text-secondary">{m.label}</span>
            </div>
          ))}
        </div>
      )}
      <div className="px-3 py-2.5 border-t border-line-subtle flex items-center gap-2">
        <span className={`flex-1 text-micro ${recap.dropPct !== null && recap.dropPct >= 1 ? 'text-warning' : 'text-text-tertiary'}`}>
          {recap.dropPct === null ? '끊김 기록 없음' : recap.dropPct >= 1 ? `인터넷 끊김 ${recap.dropPct.toFixed(1)}% · 다음 방송 전 자동 최적화를 해 보세요` : `끊김 ${recap.dropPct.toFixed(1)}% · 안정적이었어요`}
        </span>
        {recap.unthanked > 0 && (
          <SBtn size="sm" variant="primary" onClick={() => send('감사 못 한 후원 보여 줘')}>
            <Heart size={13} /> 감사 인사 {recap.unthanked}
          </SBtn>
        )}
      </div>
    </Card>
  );
}
