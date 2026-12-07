// 기능 창 목록 · 기본 배치 (순수 함수만). 화면은 panels.tsx, 끌어 놓기는 TileCanvas.tsx.
// OBS의 '독'처럼 편집기의 장면·소스·믹서 등을 기능 창으로 두고, 리모컨 위젯처럼 추가·닫기·옮기기·크기 조절을 한다.
import { isValidLayout } from './grid';
import type { Rect, Tiles } from './types';

export type PanelId = 'display' | 'scenes' | 'sources' | 'mixer' | 'transitions' | 'controls' | 'stats' | 'targets';

/** 기능 창 메뉴 순서 (OBS 독 메뉴와 비슷하게) */
export const PANEL_IDS: PanelId[] = ['display', 'scenes', 'sources', 'mixer', 'transitions', 'controls', 'stats', 'targets'];

/** 미리보기는 닫을 수 없다 (편집기의 중심) */
export const isFixedPanel = (id: string) => id === 'display';

export type PresetId = 'default' | 'classic' | 'sidebar' | 'pyramid' | 'obs';

const B = 0.3; // 아래 줄 높이 비율
const C = 0.24; // 옆 열 폭 비율
const third = 1 / 3;

/** 기본 배치 모양 (레이아웃 메뉴에서 고른다) */
export const PRESETS: Record<PresetId, { name: string; desc: string; tiles: Partial<Record<PanelId, Rect>> }> = {
  default: {
    name: '기본',
    desc: '미리보기 · 아래 장면 · 소스 · 믹서',
    tiles: { display: { x: 0, y: 0, w: 1, h: 1 - B }, scenes: { x: 0, y: 1 - B, w: third, h: B }, sources: { x: third, y: 1 - B, w: third, h: B }, mixer: { x: 2 * third, y: 1 - B, w: 1 - 2 * third, h: B } },
  },
  obs: {
    name: 'OBS처럼',
    desc: '미리보기 · 아래 장면 · 소스 · 믹서 · 전환 · 제어',
    tiles: {
      display: { x: 0, y: 0, w: 1, h: 1 - B },
      scenes: { x: 0, y: 1 - B, w: 0.2, h: B },
      sources: { x: 0.2, y: 1 - B, w: 0.2, h: B },
      mixer: { x: 0.4, y: 1 - B, w: 0.3, h: B },
      transitions: { x: 0.7, y: 1 - B, w: 0.15, h: B },
      controls: { x: 0.85, y: 1 - B, w: 0.15, h: B },
    },
  },
  classic: {
    name: '왼쪽 열',
    desc: '왼쪽 세로 3칸 · 큰 미리보기',
    tiles: { scenes: { x: 0, y: 0, w: C, h: third }, sources: { x: 0, y: third, w: C, h: third }, mixer: { x: 0, y: 2 * third, w: C, h: 1 - 2 * third }, display: { x: C, y: 0, w: 1 - C, h: 1 } },
  },
  sidebar: {
    name: '오른쪽 열',
    desc: '큰 미리보기 · 오른쪽 세로 3칸',
    tiles: { display: { x: 0, y: 0, w: 1 - C, h: 1 }, scenes: { x: 1 - C, y: 0, w: C, h: third }, sources: { x: 1 - C, y: third, w: C, h: third }, mixer: { x: 1 - C, y: 2 * third, w: C, h: 1 - 2 * third } },
  },
  pyramid: {
    name: '피라미드',
    desc: '미리보기 · 넓은 소스 · 장면 · 믹서',
    tiles: { display: { x: 0, y: 0, w: 1, h: 1 - B }, sources: { x: 0, y: 1 - B, w: 0.5, h: B }, scenes: { x: 0.5, y: 1 - B, w: 0.5, h: B / 2 }, mixer: { x: 0.5, y: 1 - B / 2, w: 0.5, h: B / 2 } },
  },
};

export const PRESET_IDS = Object.keys(PRESETS) as PresetId[];

export const presetTiles = (id: PresetId): Tiles => Object.fromEntries(Object.entries(PRESETS[id].tiles).map(([k, r]) => [k, { ...r }]));

/** 0.4.6까지의 배치(4칸 모양 + 칸마다 요소) → 기능 창 배치 */
export function legacyLayoutTiles(old: { id?: string; slots?: (string | null)[] } | undefined): Tiles | null {
  if (!old || !old.id || !Array.isArray(old.slots) || !(old.id in PRESETS) || old.id === 'obs') return null;
  const base = PRESETS[old.id as PresetId];
  // 모양마다 칸 순서: 처음 기본값과 같은 순서로 칸 위치를 꺼낸다
  const order: PanelId[] = old.id === 'pyramid' ? ['display', 'sources', 'scenes', 'mixer'] : ['display', 'scenes', 'sources', 'mixer'];
  const out: Tiles = {};
  const used = new Set<string>();
  old.slots.forEach((el, i) => {
    const rect = base.tiles[order[i]];
    if (rect && el && PANEL_IDS.includes(el as PanelId) && !used.has(el)) {
      used.add(el);
      out[el] = { ...rect };
    }
  });
  if (!out.display || !isValidLayout(out)) return null;
  return out;
}

/** 저장된 배치 다듬기: 모르는 창은 빼고, 화면을 빈틈없이 덮지 않거나 미리보기가 없으면 기본 배치 */
export function normalizePanels(saved: unknown, legacy?: { id?: string; slots?: (string | null)[] }): Tiles {
  if (saved && typeof saved === 'object') {
    const t: Tiles = {};
    for (const [k, r] of Object.entries(saved as Record<string, Rect>)) {
      if (PANEL_IDS.includes(k as PanelId) && r && [r.x, r.y, r.w, r.h].every((v) => typeof v === 'number' && Number.isFinite(v))) t[k] = { x: r.x, y: r.y, w: r.w, h: r.h };
    }
    if (t.display && isValidLayout(t)) return t;
  }
  return legacyLayoutTiles(legacy) ?? presetTiles('default');
}
