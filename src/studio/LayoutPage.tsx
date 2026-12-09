// 위쪽 메뉴 [레이아웃]: 기능 창 배치. 기본 배치 모양을 고르거나, 기능 창을 켜고 끈다.
// 자세한 자리는 편집기에서 기능 창 머리줄을 끌어 옮기고, 창 사이 경계를 끌어 크기를 바꾼다 (OBS 독 · 리모컨 위젯과 같음).
import { Lock, LockOpen, RotateCcw } from 'lucide-react';
import { useStore } from '../state/store';
import { SBtn } from './parts';
import { studioStore } from './store';
import { PANELS } from './dock/panels';
import { PANEL_IDS, PRESETS, PRESET_IDS, isFixedPanel, presetTiles, type PanelId, type PresetId } from './dock/presets';
import { closePanel, openPanel } from './dock/TileCanvas';
import type { Rect, Tiles } from './dock/types';

/** 배치 모양 작은 그림 */
export function TilesThumb({ tiles, className = '' }: { tiles: Tiles; className?: string }) {
  return (
    <div className={`relative aspect-[16/10] ${className}`}>
      {(Object.entries(tiles) as [PanelId, Rect][]).map(([id, r]) => (
        <span
          key={id}
          title={PANELS[id]?.title}
          className={`absolute rounded-[3px] flex items-center justify-center overflow-hidden text-[9px] font-semibold ${id === 'display' ? 'bg-brand/30 text-link' : 'bg-surface-sunken border border-line text-text-tertiary'}`}
          style={{ left: `calc(${r.x * 100}% + 1.5px)`, top: `calc(${r.y * 100}% + 1.5px)`, width: `calc(${r.w * 100}% - 3px)`, height: `calc(${r.h * 100}% - 3px)` }}
        >
          <span className="truncate px-0.5">{PANELS[id]?.title}</span>
        </span>
      ))}
    </div>
  );
}

const samePreset = (a: Tiles, id: PresetId) => {
  const b = presetTiles(id);
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.join() === kb.join() && ka.every((k) => ['x', 'y', 'w', 'h'].every((p) => Math.abs((a[k] as Rect)[p as keyof Rect] - (b[k] as Rect)[p as keyof Rect]) < 1e-3));
};

export function LayoutPage() {
  const tiles = useStore(studioStore, (s) => s.panels);
  const locked = useStore(studioStore, (s) => s.panelsLocked);
  const toggle = (id: PanelId) => (tiles[id] ? closePanel(id) : openPanel(id));
  return (
    <div className="h-full flex flex-col">
      <header className="shrink-0 h-16 px-5 flex items-center gap-4 border-b border-line">
        <div className="min-w-0 flex-1">
          <h1 className="text-[1.125rem] font-bold text-text">레이아웃</h1>
          <p className="text-caption text-text-tertiary">기능 창을 켜고 끄거나 기본 배치를 골라요. 편집기에서 창 머리줄을 끌어 옮기고, 창 사이 경계를 끌어 크기를 바꿔요.</p>
        </div>
        <SBtn variant="ghost" aria-pressed={locked} onClick={() => studioStore.set({ panelsLocked: !locked })}>
          {locked ? <Lock size={14} /> : <LockOpen size={14} />} {locked ? '기능 창 잠김' : '기능 창 잠그기'}
        </SBtn>
        <SBtn variant="ghost" disabled={locked} onClick={() => studioStore.set({ panels: presetTiles('default'), placingPanel: null })}>
          <RotateCcw size={14} /> 기본 배치로
        </SBtn>
        <SBtn variant="primary" onClick={() => studioStore.set({ page: 'editor' })}>
          편집기에서 보기
        </SBtn>
      </header>
      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 overflow-y-auto p-5 space-y-5">
          <section>
            <h2 className="mb-2 text-body font-bold text-text">지금 배치</h2>
            <div className="max-w-[560px] p-2 rounded-card bg-surface border border-line">
              <TilesThumb tiles={tiles} />
            </div>
          </section>
          <section>
            <h2 className="mb-1 text-body font-bold text-text">기본 배치 모양</h2>
            <p className="mb-2 text-caption text-text-tertiary">고르면 지금 배치 대신 이 모양으로 바뀌어요. 그 뒤에 편집기에서 자유롭게 고쳐요.</p>
            <div className="grid grid-cols-5 gap-3 max-w-[1000px]">
              {PRESET_IDS.map((id) => {
                const on = samePreset(tiles, id);
                return (
                  <button key={id} aria-pressed={on} disabled={locked} onClick={() => studioStore.set({ panels: presetTiles(id), placingPanel: null })} data-testid={`layout-${id}`} className={`text-left rounded-card border p-2.5 bg-surface transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${on ? 'border-brand ring-1 ring-brand' : 'border-line hover:border-line-control'}`}>
                    <TilesThumb tiles={presetTiles(id)} />
                    <div className="mt-2 text-body font-bold text-text">{PRESETS[id].name}</div>
                    <div className="text-micro text-text-tertiary">{PRESETS[id].desc}</div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
        <aside className="w-[320px] shrink-0 border-l border-line bg-surface p-4 overflow-y-auto">
          <h2 className="mb-1 text-body font-bold text-text">기능 창</h2>
          <p className="mb-2 text-micro text-text-tertiary">켜면 편집기 가운데에 떠요. 머리줄을 끌어 놓을 곳의 화살표에 놓으면 들어가요.</p>
          <ul className="space-y-1.5">
            {PANEL_IDS.map((id) => {
              const meta = PANELS[id];
              const Icon = meta.icon;
              const on = !!tiles[id];
              const fixed = isFixedPanel(id);
              return (
                <li key={id}>
                  <label className={`flex items-center gap-2.5 rounded-control border px-2.5 py-2 ${on ? 'border-brand-tint-line bg-brand-tint' : 'border-line bg-surface-raised'} ${fixed || locked ? 'opacity-70' : 'cursor-pointer'}`}>
                    <Icon size={16} className={`shrink-0 ${on ? 'text-link' : 'text-text-tertiary'}`} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-body font-semibold text-text">{meta.title}</span>
                      <span className="block text-micro text-text-tertiary truncate">{fixed ? '늘 보여요 (닫을 수 없어요)' : meta.desc}</span>
                    </span>
                    <input type="checkbox" aria-label={`${meta.title} 기능 창`} checked={on} disabled={fixed || locked} onChange={() => toggle(id)} className="w-4 h-4 accent-[var(--color-brand,#3d8bff)]" />
                  </label>
                </li>
              );
            })}
          </ul>
          {locked && <p className="mt-3 text-micro text-text-tertiary">기능 창이 잠겨 있어요. 위의 [기능 창 잠김]을 누르면 다시 옮기고 켜고 끌 수 있어요.</p>}
        </aside>
      </div>
    </div>
  );
}
