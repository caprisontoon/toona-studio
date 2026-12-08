// 스튜디오 모드 가운데 칸 (OBS 스튜디오 모드와 같은 배치·동작, 규칙은 studioMode.ts):
// [화면 전환] [⋮]  → ⋮: 장면 복제 · 전환 후 장면 바꾸기
// 빠른 화면 전환 [+] → 버튼마다 효과·시간 (▾: 효과 고르기 · 시간 · 삭제)
// T바 → 끌어서 손으로 전환 (끝 10% 안에서 놓으면 마치고, 처음 10% 안이면 취소, 가운데면 멈춤)
import { Check, ChevronDown, MoreVertical, Plus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { Popover } from '../../components/ui';
import { useStore } from '../../state/store';
import { SBtn } from '../parts';
import { quickLabel, type QuickTransition } from '../studioMode';
import { TRANSITION_META, TRANSITION_TYPES, transitionLabel } from '../transitions';
import { addQuickTransition, releaseTbar, removeQuickTransition, setStudioOptions, setTbar, studioStore, transition, updateQuickTransition } from '../store';

export function StudioControls() {
  const busy = useStore(studioStore, (s) => s.tbar !== null);
  const quick = useStore(studioStore, (s) => s.quickTransitions);
  const dock = useStore(studioStore, (s) => s.transition);
  return (
    <div data-testid="studio-controls" className="w-[212px] shrink-0 flex flex-col justify-center gap-2 pt-6">
      <div className="flex gap-1">
        <SBtn variant="primary" className="flex-1" onClick={() => transition()} disabled={busy} aria-label="화면 전환" title="미리보기 장면을 프로그램(방송)으로 전환해요">
          화면 전환
        </SBtn>
        <StudioMenu />
      </div>
      <button onClick={() => studioStore.set({ transitionOpen: true })} title="[화면 전환]에 쓰는 효과 (장면 전환 창)" className="self-center text-micro text-link hover:underline">
        {transitionLabel(dock)}
      </button>
      <div className="mt-2 flex items-center justify-between">
        <span className="text-micro font-semibold text-text-tertiary">빠른 화면 전환</span>
        <button aria-label="빠른 화면 전환 추가" title="지금 장면 전환 효과로 버튼 하나 더" disabled={quick.length >= 10} onClick={addQuickTransition} className="w-6 h-6 rounded-tag flex items-center justify-center text-text-secondary hover:bg-surface-raised hover:text-text disabled:opacity-40">
          <Plus size={14} />
        </button>
      </div>
      <div className="flex flex-col gap-1">
        {quick.map((q) => (
          <QuickButton key={q.id} q={q} disabled={busy} />
        ))}
      </div>
      <TBar />
    </div>
  );
}

/** ⋮ 메뉴 (OBS와 같은 기본값: 둘 다 켬) */
function StudioMenu() {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const opts = useStore(studioStore, (s) => s.studioOptions);
  const row = (on: boolean, label: string, desc: string, toggle: () => void) => (
    <button role="menuitemcheckbox" aria-checked={on} onClick={toggle} className="w-full px-3 py-2 flex items-start gap-2 text-left hover:bg-surface-raised">
      <span className="w-4 shrink-0 pt-0.5 text-link">{on && <Check size={14} />}</span>
      <span className="min-w-0">
        <span className="block text-body text-text">{label}</span>
        <span className="block text-micro text-text-tertiary">{desc}</span>
      </span>
    </button>
  );
  return (
    <>
      <button ref={btn} aria-label="스튜디오 모드 설정" onClick={() => setOpen((v) => !v)} className="w-8 h-8 shrink-0 rounded-control border border-line bg-surface-raised flex items-center justify-center text-text-secondary hover:text-text">
        <MoreVertical size={15} />
      </button>
      <Popover anchor={btn.current} open={open} onClose={() => setOpen(false)} align="right" className="w-72 py-1">
        <div role="menu" aria-label="스튜디오 모드 설정">
          {row(opts.duplicateScene, '장면 복제', '방송에는 전환한 순간의 장면을 보내요. 미리보기에서 같은 장면을 고쳐도 다시 전환하기 전까지 방송은 그대로예요.', () => setStudioOptions({ duplicateScene: !opts.duplicateScene }))}
          {row(opts.swapScenes, '전환 후 장면 바꾸기', '전환한 뒤 미리보기에 방금까지 방송하던 장면을 띄워요.', () => setStudioOptions({ swapScenes: !opts.swapScenes }))}
        </div>
      </Popover>
    </>
  );
}

/** 빠른 화면 전환 버튼 하나: 누르면 그 효과로 전환, ▾로 효과·시간·삭제 */
function QuickButton({ q, disabled }: { q: QuickTransition; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const black = useStore(studioStore, (s) => !!q.fadeToBlack && s.programBlack);
  const meta = TRANSITION_META[q.type];
  return (
    <div className={`flex h-8 rounded-control border ${black ? 'border-danger-strong bg-danger-strong/10' : 'border-line bg-surface-raised'}`}>
      <button onClick={() => transition(q)} disabled={disabled} title={q.fadeToBlack ? (black ? '다시 누르면 장면이 나타나요' : '방송 화면을 검게 사라지게 해요') : undefined} className="flex-1 min-w-0 px-2 text-left text-caption font-semibold text-text truncate hover:bg-surface-sunken/60 disabled:opacity-50 rounded-l-control">
        {quickLabel(q)}
      </button>
      <button ref={btn} aria-label={`${quickLabel(q)} 설정`} onClick={() => setOpen((v) => !v)} className="w-7 shrink-0 flex items-center justify-center border-l border-line text-text-tertiary hover:text-text rounded-r-control">
        <ChevronDown size={14} />
      </button>
      <Popover anchor={btn.current} open={open} onClose={() => setOpen(false)} align="right" className="w-56 py-1">
        <div role="menu" aria-label="빠른 화면 전환 설정">
          {!q.fadeToBlack &&
            TRANSITION_TYPES.map((k) => (
              <button key={k} role="menuitemradio" aria-checked={q.type === k} onClick={() => updateQuickTransition(q.id, { type: k })} className="w-full h-8 px-3 flex items-center gap-2 text-left text-body text-text hover:bg-surface-raised">
                <span className="w-4 shrink-0 text-link">{q.type === k && <Check size={14} />}</span>
                {TRANSITION_META[k].label}
              </button>
            ))}
          {(q.fadeToBlack || meta.duration) && (
            <label className={`flex items-center gap-2 px-3 py-2 ${q.fadeToBlack ? '' : 'border-t border-line mt-1'}`}>
              <span className="text-caption text-text-secondary shrink-0">시간</span>
              <input aria-label="빠른 화면 전환 시간" type="number" min={50} max={5000} step={50} value={q.duration} onChange={(e) => updateQuickTransition(q.id, { duration: Number(e.target.value) || 300 })} className="w-full h-7 px-2 rounded-control bg-surface-raised border border-line text-caption font-num text-text" />
              <span className="text-caption text-text-tertiary">ms</span>
            </label>
          )}
          <button
            onClick={() => {
              setOpen(false);
              removeQuickTransition(q.id);
            }}
            className="w-full h-8 px-3 flex items-center gap-2 text-left text-body text-danger-text hover:bg-surface-raised border-t border-line"
          >
            <Trash2 size={14} /> 삭제
          </button>
        </div>
      </Popover>
    </div>
  );
}

/** T바: 끌어서 손으로 전환. 컷은 손으로 전환할 수 없다 (OBS와 같음) */
function TBar() {
  const value = useStore(studioStore, (s) => s.tbar);
  const cut = useStore(studioStore, (s) => s.transition.type === 'cut');
  return (
    <label className="mt-3 flex flex-col gap-1" title={cut ? '컷은 T바로 전환할 수 없어요' : '끌어서 직접 전환해요. 끝까지 밀면 전환되고, 처음으로 돌리면 취소돼요'}>
      <span className="text-micro font-semibold text-text-tertiary">T바</span>
      <input
        type="range"
        aria-label="T바"
        min={0}
        max={1}
        step={0.001}
        disabled={cut}
        value={value ?? 0}
        onChange={(e) => setTbar(Number(e.target.value))}
        onPointerUp={releaseTbar}
        onKeyUp={releaseTbar}
        onBlur={releaseTbar}
        className="w-full accent-[rgb(var(--brand))] disabled:opacity-40"
      />
    </label>
  );
}
