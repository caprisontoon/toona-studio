// 오른쪽 도크 [AI 에이전트] 탭: 대화 · 계획 카드(승인 → 적용 → 되돌리기) · 점검 결과 카드 · 입력
import { Check, CircleCheck, Send, Sparkles, TriangleAlert, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { EXAMPLES, applyPlan, canUndo, cancelPlan, fixCheck, runAgent, undo } from './agent';
import { SBtn, SrcIcon, Tag } from './parts';
import { studioStore, type AgentMessage } from './store';

const OP_COLOR = { 추가: 'text-success', 변경: 'text-link', 삭제: 'text-danger-text' } as const;

export function AgentPanel({ onOpenStream }: { onOpenStream: () => void }) {
  const messages = useStore(studioStore, (s) => s.agent);
  const busy = useStore(studioStore, (s) => s.agentBusy);
  const focus = useStore(studioStore, (s) => s.agentFocus);
  const [text, setText] = useState('');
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
    setText('');
  };
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3.5">
        {messages.map((m) => (m.role === 'user' ? <UserMsg key={m.id} text={m.text} /> : <AgentMsg key={m.id} m={m} onOpenStream={onOpenStream} />))}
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
        <div className="flex flex-wrap gap-1.5">
          {EXAMPLES.map((e) => (
            <button key={e} disabled={busy} onClick={() => send(e)} className="h-[26px] px-2.5 rounded-pill border border-line-control text-caption text-text-secondary hover:text-text hover:bg-surface-raised disabled:opacity-50">
              {e}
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
          <input ref={input} aria-label="에이전트에게 말하기" value={text} onChange={(e) => setText(e.target.value)} placeholder="예: 롤 방송 장면 만들어 줘" className="flex-1 min-w-0 h-10 px-3 rounded-control bg-surface-raised border border-line text-body text-text placeholder:text-text-tertiary outline-none focus:border-live" />
          <button type="submit" aria-label="보내기" disabled={!text.trim() || busy} className="w-10 h-10 shrink-0 rounded-control bg-brand text-white flex items-center justify-center hover:bg-brand-hover disabled:opacity-50">
            <Send size={16} />
          </button>
        </form>
      </div>
    </div>
  );
}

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
      <div className="max-w-[80%] px-3 py-2 rounded-[12px_12px_2px_12px] bg-brand text-white text-body font-semibold">{text}</div>
    </div>
  );
}

function AgentMsg({ m, onOpenStream }: { m: AgentMessage; onOpenStream: () => void }) {
  return (
    <div className="space-y-2.5">
      <div className="flex gap-2.5">
        <AgentAvatar />
        <p className="text-body text-text-body leading-relaxed">{m.text}</p>
      </div>
      {m.plan && <PlanCard id={m.id} plan={m.plan} />}
      {m.checks && <ChecksCard checks={m.checks} onOpenStream={onOpenStream} />}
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
          {plan.sub && <div className="text-micro text-text-tertiary">{plan.sub}</div>}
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
          {plan.items.map((it) => (
            <li key={it.name} className="flex items-center gap-2.5 px-3 py-2">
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

function ChecksCard({ checks, onOpenStream }: { checks: NonNullable<AgentMessage['checks']>; onOpenStream: () => void }) {
  const bad = checks.filter((c) => !c.ok).length;
  return (
    <div className="ml-8 rounded-card border border-line overflow-hidden bg-surface">
      <div className="h-10 px-3 flex items-center gap-1.5 border-b border-line-subtle">
        <span className="text-body font-bold text-text">방송 전 점검</span>
        <span className="ml-auto flex gap-1">
          {bad > 0 && <Tag tone="warning">확인 필요 {bad}</Tag>}
          <Tag tone="success">정상 {checks.length - bad}</Tag>
        </span>
      </div>
      <ul className="divide-y divide-line-subtle">
        {checks.map((c) => (
          <li key={c.id} className={`flex items-center gap-2.5 px-3 py-2.5 ${c.ok ? '' : 'bg-warning-tint'}`}>
            {c.ok ? <CircleCheck size={16} className="shrink-0 text-success" /> : <TriangleAlert size={16} className="shrink-0 text-warning" />}
            <div className="min-w-0 flex-1">
              <div className="text-caption font-bold text-text">{c.label}</div>
              <div className={`text-micro truncate ${c.ok ? 'text-text-tertiary' : 'text-text-secondary'}`}>{c.detail}</div>
            </div>
            {!c.ok && c.fix && (
              <SBtn size="sm" variant="warning" onClick={() => fixCheck(c.fix!, onOpenStream)}>
                고치기
              </SBtn>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
