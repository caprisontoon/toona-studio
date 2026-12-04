// 위쪽 메뉴 [레이아웃] (스트림랩스 레이아웃 편집기): 배치 모양을 고르고, 오른쪽 요소를 칸에 끌어다 놓는다.
import { GripVertical, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '../state/store';
import { SBtn } from './parts';
import { LAYOUTS, studioStore, type ElementId, type LayoutId } from './store';

const ELEMENTS: { id: ElementId; label: string; desc: string }[] = [
  { id: 'display', label: '미리보기', desc: '방송 화면 (가로/세로 · 스튜디오 모드)' },
  { id: 'minifeed', label: '미니 피드', desc: '최근 후원 알림' },
  { id: 'scenes', label: '장면', desc: '장면 목록' },
  { id: 'sources', label: '소스', desc: '지금 장면의 소스' },
  { id: 'mixer', label: '오디오 믹서', desc: '소리 크기 · 음소거' },
];
const label = (id: ElementId | null) => ELEMENTS.find((e) => e.id === id)?.label ?? '빈 칸';

/** 배치 모양별 칸 위치 (CSS grid-area: 행 시작 / 열 시작 / 행 끝 / 열 끝), 6×6 격자 */
const SHAPES: Record<LayoutId, string[]> = {
  default: ['1/1/4/7', '4/1/5/7', '5/1/7/3', '5/3/7/5', '5/5/7/7'],
  classic: ['1/1/5/7', '5/1/7/2', '5/2/7/4', '5/4/7/6', '5/6/7/7'],
  sidebar: ['1/1/6/5', '6/1/7/5', '1/5/3/7', '3/5/5/7', '5/5/7/7'],
  pyramid: ['1/1/4/7', '4/1/5/4', '4/4/5/7', '5/1/7/4', '5/4/7/7'],
};

export function LayoutPage() {
  const layout = useStore(studioStore, (s) => s.layout);
  const [drag, setDrag] = useState<ElementId | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const choose = (id: LayoutId) => studioStore.set({ layout: { id, slots: id === layout.id ? layout.slots : [...LAYOUTS[id].defaults] } });
  /** 칸에 요소 놓기: 같은 요소가 다른 칸에 있으면 두 칸을 바꾼다 */
  const place = (slot: number, el: ElementId | null) => {
    const slots = [...layout.slots];
    const prev = slots.indexOf(el);
    if (el && prev >= 0) slots[prev] = slots[slot];
    slots[slot] = el;
    studioStore.set({ layout: { ...layout, slots } });
  };
  return (
    <div className="h-full flex flex-col">
      <header className="shrink-0 h-16 px-5 flex items-center gap-4 border-b border-line">
        <div className="min-w-0 flex-1">
          <h1 className="text-[1.125rem] font-bold text-text">레이아웃</h1>
          <p className="text-caption text-text-tertiary">편집기 화면의 배치를 고르고, 오른쪽 요소를 원하는 칸에 끌어다 놓아요</p>
        </div>
        <SBtn variant="ghost" onClick={() => studioStore.set({ layout: { id: layout.id, slots: [...LAYOUTS[layout.id].defaults] } })}>
          <RotateCcw size={14} /> 기본 배치로
        </SBtn>
        <SBtn variant="primary" onClick={() => studioStore.set({ page: 'editor' })}>
          편집기에서 보기
        </SBtn>
      </header>
      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 overflow-y-auto p-5 space-y-5">
          <section>
            <h2 className="mb-2 text-body font-bold text-text">배치 모양</h2>
            <div className="grid grid-cols-4 gap-3 max-w-[880px]">
              {(Object.keys(LAYOUTS) as LayoutId[]).map((id) => (
                <button key={id} aria-pressed={layout.id === id} onClick={() => choose(id)} data-testid={`layout-${id}`} className={`text-left rounded-card border p-2.5 bg-surface transition-colors ${layout.id === id ? 'border-brand ring-1 ring-brand' : 'border-line hover:border-line-control'}`}>
                  <div className="grid grid-cols-6 grid-rows-6 gap-1 aspect-[16/10]">
                    {SHAPES[id].map((area, i) => (
                      <span key={i} style={{ gridArea: area }} className={`rounded-[3px] ${i === 0 ? 'bg-brand/30' : 'bg-surface-sunken border border-line'}`} />
                    ))}
                  </div>
                  <div className="mt-2 text-body font-bold text-text">{LAYOUTS[id].name}</div>
                  <div className="text-micro text-text-tertiary">{LAYOUTS[id].desc}</div>
                </button>
              ))}
            </div>
          </section>
          <section>
            <h2 className="mb-2 text-body font-bold text-text">칸 배치 · {LAYOUTS[layout.id].name}</h2>
            <div className="grid grid-cols-6 grid-rows-6 gap-2 h-[380px] max-w-[880px] p-2 rounded-card bg-surface-sunken border border-line">
              {SHAPES[layout.id].map((area, i) => (
                <div
                  key={i}
                  style={{ gridArea: area }}
                  data-testid={`slot-${i}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOver(i);
                  }}
                  onDragLeave={() => setOver((v) => (v === i ? null : v))}
                  onDrop={(e) => {
                    e.preventDefault();
                    const el = (e.dataTransfer.getData('text/plain') || drag) as ElementId | null;
                    if (el) place(i, el);
                    setOver(null);
                    setDrag(null);
                  }}
                  className={`min-h-0 rounded-control border-2 flex flex-col items-center justify-center gap-1.5 transition-colors ${over === i ? 'border-brand bg-brand-tint' : layout.slots[i] ? 'border-line bg-surface' : 'border-dashed border-line-control bg-transparent'}`}
                >
                  <span className="text-micro text-text-tertiary">칸 {i + 1}</span>
                  <select aria-label={`칸 ${i + 1}`} value={layout.slots[i] ?? ''} onChange={(e) => place(i, (e.target.value || null) as ElementId | null)} className="h-8 px-2 rounded-control bg-surface-raised border border-line text-body font-semibold text-text">
                    <option value="">빈 칸</option>
                    {ELEMENTS.map((el) => (
                      <option key={el.id} value={el.id}>
                        {el.label}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            <p className="mt-2 text-caption text-text-tertiary">요소를 이미 다른 칸에 놓았다면 두 칸이 서로 바뀌어요. 아래 줄 높이는 편집기에서 손잡이를 끌어 바꿔요.</p>
          </section>
        </div>
        <aside className="w-[300px] shrink-0 border-l border-line bg-surface p-4 overflow-y-auto">
          <h2 className="mb-2 text-body font-bold text-text">요소</h2>
          <ul className="space-y-2">
            {ELEMENTS.map((el) => {
              const at = layout.slots.indexOf(el.id);
              return (
                <li
                  key={el.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', el.id);
                    setDrag(el.id);
                  }}
                  onDragEnd={() => setDrag(null)}
                  className="flex items-center gap-2 rounded-control border border-line bg-surface-raised px-2.5 py-2 cursor-grab active:cursor-grabbing"
                >
                  <GripVertical size={14} className="shrink-0 text-text-tertiary" />
                  <div className="flex-1 min-w-0">
                    <div className="text-body font-semibold text-text">{el.label}</div>
                    <div className="text-micro text-text-tertiary truncate">{el.desc}</div>
                  </div>
                  <span className={`text-micro font-semibold ${at >= 0 ? 'text-link' : 'text-text-tertiary'}`}>{at >= 0 ? `칸 ${at + 1}` : '안 씀'}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-micro text-text-tertiary">지금 배치: {layout.slots.map((s, i) => `${i + 1}.${label(s)}`).join(' · ')}</p>
        </aside>
      </div>
    </div>
  );
}
