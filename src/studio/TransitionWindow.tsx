// 장면 전환 효과 창 (장면 칸 위 [전환 효과] 버튼, 스튜디오 모드 [전환] 아래 이름).
// 왼쪽: 종류 / 오른쪽: 미리 보기(장면 A → B 흉내) + 시간·방향·색·스팅어 영상.
import { Play } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useStore } from '../state/store';
import { desktop } from '../platform';
import { RangeField, SBtn, Seg, inputCls } from './parts';
import { ChildWindow } from './Window';
import { hasEngine } from './engine';
import { DIRECTION_LABEL, TRANSITION_META, TRANSITION_TYPES, type Direction, type TransitionSettings } from './transitions';
import { setTransition, studioStore } from './store';

export function TransitionWindow() {
  const t = useStore(studioStore, (s) => s.transition);
  const close = () => studioStore.set({ transitionOpen: false });
  const meta = TRANSITION_META[t.type];
  return (
    <ChildWindow
      testId="transition-window"
      title="장면 전환 효과"
      onClose={close}
      width={860}
      height={600}
      footer={
        <>
          <span className="flex-1 text-caption text-text-tertiary">장면을 바꿀 때와 스튜디오 모드 [전환]에 쓰여요.</span>
          <SBtn variant="primary" onClick={close}>
            닫기
          </SBtn>
        </>
      }
    >
      <div className="h-full flex">
        <ul role="radiogroup" aria-label="전환 종류" className="w-[260px] shrink-0 border-r border-line bg-surface p-2 space-y-1 overflow-y-auto">
          {TRANSITION_TYPES.map((k) => (
            <li key={k}>
              <button
                role="radio"
                aria-checked={t.type === k}
                onClick={() => setTransition({ type: k })}
                className={`w-full px-3 py-2 rounded-control text-left ${t.type === k ? 'bg-brand-tint' : 'hover:bg-surface-raised'}`}
              >
                <div className={`text-body ${t.type === k ? 'font-bold text-text' : 'font-semibold text-text-secondary'}`}>{TRANSITION_META[k].label}</div>
                <div className="text-micro text-text-tertiary">{TRANSITION_META[k].desc}</div>
              </button>
            </li>
          ))}
        </ul>
        <section className="flex-1 min-w-0 overflow-y-auto p-5 space-y-5">
          <Preview t={t} />
          {meta.duration && <RangeField label="걸리는 시간" value={t.duration} min={100} max={3000} step={50} unit="ms" onChange={(v) => setTransition({ duration: v })} />}
          {meta.direction && (
            <div>
              <span className="block text-caption text-text-secondary mb-1">방향</span>
              <Seg<Direction> value={t.direction} label="방향" options={(Object.keys(DIRECTION_LABEL) as Direction[]).map((d) => [d, DIRECTION_LABEL[d]])} onChange={(v) => setTransition({ direction: v })} />
            </div>
          )}
          {t.type === 'fadeColor' && (
            <label className="flex items-center gap-3">
              <span className="text-caption text-text-secondary">가운데 색</span>
              <input type="color" aria-label="가운데 색" value={t.color} onChange={(e) => setTransition({ color: e.target.value })} className="w-12 h-9 rounded-control border border-line bg-surface-raised p-1" />
            </label>
          )}
          {t.type === 'stinger' && (
            <div className="space-y-4">
              <div>
                <span className="block text-caption text-text-secondary mb-1">스팅어 영상</span>
                <div className="flex items-center gap-2">
                  <span className={`${inputCls} flex-1 flex items-center truncate`}>{t.stingerFile ? t.stingerFile.split(/[\\/]/).pop() : '고른 영상이 없어요'}</span>
                  {hasEngine ? (
                    <SBtn variant="secondary" onClick={() => void desktop?.engine.pickMedia().then((f) => f && setTransition({ stingerFile: f }))}>
                      영상 고르기
                    </SBtn>
                  ) : (
                    <SBtn variant="secondary" onClick={() => setTransition({ stingerFile: '스팅어.webm' })}>
                      예시 영상
                    </SBtn>
                  )}
                </div>
                <span className="block mt-1 text-micro text-text-tertiary">배경이 투명한 webm·mov 영상을 추천해요. 영상이 없으면 페이드로 바뀌어요.</span>
              </div>
              <RangeField label="장면이 바뀌는 때 (영상 시작 뒤)" value={t.stingerPoint} min={0} max={3000} step={50} unit="ms" onChange={(v) => setTransition({ stingerPoint: v })} />
            </div>
          )}
        </section>
      </div>
    </ChildWindow>
  );
}

/** 미리 보기: 장면 A → 장면 B를 고른 효과로 (실제 방송 화면도 같은 방식으로 바뀐다) */
function Preview({ t }: { t: TransitionSettings }) {
  const a = useRef<HTMLDivElement>(null);
  const b = useRef<HTMLDivElement>(null);
  const mid = useRef<HTMLDivElement>(null);
  const play = () => {
    const A = a.current;
    const B = b.current;
    const M = mid.current;
    if (!A || !B || !M) return;
    for (const el of [A, B, M]) el.getAnimations().forEach((x) => x.cancel());
    const ms = TRANSITION_META[t.type].duration ? t.duration : 1000;
    const off = { left: ['100%', '0'], right: ['-100%', '0'], up: ['0', '100%'], down: ['0', '-100%'] }[t.direction];
    const to = (x: string, y: string) => `translate(${x}, ${y})`;
    const opt: KeyframeAnimationOptions = { duration: ms, easing: 'ease-in-out', fill: 'forwards' };
    switch (t.type) {
      case 'cut':
        B.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1, fill: 'forwards' });
        break;
      case 'fade':
        B.animate([{ opacity: 0 }, { opacity: 1 }], opt);
        break;
      case 'fadeColor':
        M.style.background = t.color;
        M.animate([{ opacity: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], opt);
        B.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1, offset: 0.5001 }, { opacity: 1 }], opt);
        break;
      case 'swipe':
        B.animate([{ opacity: 1, transform: to(off[0], off[1]) }, { opacity: 1, transform: 'translate(0, 0)' }], opt);
        break;
      case 'slide': {
        const out = { left: ['-100%', '0'], right: ['100%', '0'], up: ['0', '-100%'], down: ['0', '100%'] }[t.direction];
        A.animate([{ transform: 'translate(0, 0)' }, { transform: to(out[0], out[1]) }], opt);
        B.animate([{ opacity: 1, transform: to(off[0], off[1]) }, { opacity: 1, transform: 'translate(0, 0)' }], opt);
        break;
      }
      case 'stinger': {
        // 영상이 화면을 가로질러 덮는 동안(바뀌는 때) 장면이 바뀐다
        const total = Math.max(t.stingerPoint * 2, 1000);
        const p = Math.min(0.95, t.stingerPoint / total);
        M.style.background = 'linear-gradient(90deg, transparent, rgb(var(--brand)) 30%, rgb(var(--brand)) 70%, transparent)';
        M.animate([{ opacity: 1, transform: 'translateX(-110%)' }, { opacity: 1, transform: 'translateX(110%)' }], { duration: total, easing: 'linear', fill: 'forwards' });
        B.animate([{ opacity: 0 }, { opacity: 0, offset: p }, { opacity: 1, offset: Math.min(1, p + 0.0001) }, { opacity: 1 }], { duration: total, fill: 'forwards' });
        break;
      }
    }
  };
  // 종류·값을 바꾸면 한 번 보여 준다
  useEffect(() => {
    const id = setTimeout(play, 150);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);
  return (
    <div className="flex items-end gap-3">
      <div aria-label="전환 미리 보기" className="relative w-[360px] aspect-video rounded-[4px] overflow-hidden bg-black border border-line">
        <div ref={a} className="absolute inset-0 flex items-center justify-center bg-[linear-gradient(135deg,#1e3a5f,#0f1f33)] text-white text-title font-bold">
          장면 A
        </div>
        <div ref={b} style={{ opacity: 0 }} className="absolute inset-0 flex items-center justify-center bg-[linear-gradient(135deg,#5b2a6e,#2a1236)] text-white text-title font-bold">
          장면 B
        </div>
        <div ref={mid} style={{ opacity: 0 }} className="absolute inset-0 pointer-events-none" />
      </div>
      <SBtn size="sm" variant="secondary" onClick={play}>
        <Play size={13} /> 다시 보기
      </SBtn>
    </div>
  );
}
