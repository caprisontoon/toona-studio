// 장면 전환 효과: 컷 · 페이드 · 색으로 페이드 · 밀어내기 · 미끄러지기 · 스팅어(영상).
// 화면(렌더러)·메인 프로세스(엔진)가 같이 쓰는 순수 모듈.
import { hexToObsColor } from './filters';

export type TransitionType = 'cut' | 'fade' | 'fadeColor' | 'swipe' | 'slide' | 'stinger';
export type Direction = 'left' | 'right' | 'up' | 'down';

export interface TransitionSettings {
  type: TransitionType;
  /** 걸리는 시간 (ms). 컷·스팅어는 쓰지 않는다 */
  duration: number;
  /** 밀어내기·미끄러지기 방향 */
  direction: Direction;
  /** 색으로 페이드: 가운데에 보일 색 */
  color: string;
  /** 스팅어: 영상 파일 (투명 배경 webm·mov 추천) */
  stingerFile: string;
  /** 스팅어: 영상 시작 뒤 장면이 바뀌는 때 (ms) */
  stingerPoint: number;
}

export const DEFAULT_TRANSITION: TransitionSettings = { type: 'fade', duration: 300, direction: 'left', color: '#000000', stingerFile: '', stingerPoint: 500 };

export const TRANSITION_META: Record<TransitionType, { label: string; desc: string; obsId: string; duration: boolean; direction: boolean }> = {
  cut: { label: '컷', desc: '바로 바뀌어요', obsId: 'cut_transition', duration: false, direction: false },
  fade: { label: '페이드', desc: '천천히 겹치며 바뀌어요', obsId: 'fade_transition', duration: true, direction: false },
  fadeColor: { label: '색으로 페이드', desc: '한 색(검정 등)으로 어두워졌다가 밝아져요', obsId: 'fade_to_color_transition', duration: true, direction: false },
  swipe: { label: '밀어 덮기', desc: '새 장면이 옆에서 들어와 덮어요', obsId: 'swipe_transition', duration: true, direction: true },
  slide: { label: '밀어내기', desc: '새 장면이 이전 장면을 밀어내요', obsId: 'slide_transition', duration: true, direction: true },
  stinger: { label: '스팅어 (영상)', desc: '짧은 영상이 화면을 가리는 사이에 바뀌어요', obsId: 'obs_stinger_transition', duration: false, direction: false },
};

export const TRANSITION_TYPES = Object.keys(TRANSITION_META) as TransitionType[];

export const DIRECTION_LABEL: Record<Direction, string> = { left: '← 왼쪽으로', right: '오른쪽으로 →', up: '↑ 위로', down: '아래로 ↓' };

/** 저장값 다듬기 (모르는 종류·이상한 값은 기본값으로) */
export function normalizeTransition(t: Partial<TransitionSettings> | undefined): TransitionSettings {
  const v = { ...DEFAULT_TRANSITION, ...t };
  return {
    type: v.type in TRANSITION_META ? v.type : DEFAULT_TRANSITION.type,
    duration: Math.max(50, Math.min(5000, Math.round(Number(v.duration) || DEFAULT_TRANSITION.duration))),
    direction: v.direction in DIRECTION_LABEL ? v.direction : 'left',
    color: /^#[0-9a-f]{6}$/i.test(v.color) ? v.color : '#000000',
    stingerFile: typeof v.stingerFile === 'string' ? v.stingerFile : '',
    stingerPoint: Math.max(0, Math.min(10000, Math.round(Number(v.stingerPoint) || 0))),
  };
}

/** OBS 전환: 종류 id · 설정 · 시작할 때 넘길 시간 (스팅어인데 영상이 없으면 페이드로) */
export function planTransition(input: Partial<TransitionSettings> | undefined): { obsId: string; settings: Record<string, string | number | boolean>; duration: number } {
  const t = normalizeTransition(input);
  switch (t.type) {
    case 'cut':
      return { obsId: TRANSITION_META.cut.obsId, settings: {}, duration: 0 };
    case 'fadeColor':
      return { obsId: TRANSITION_META.fadeColor.obsId, settings: { color: hexToObsColor(t.color), switch_point: 50 }, duration: t.duration };
    case 'swipe':
      return { obsId: TRANSITION_META.swipe.obsId, settings: { direction: t.direction, swipe_in: false }, duration: t.duration };
    case 'slide':
      return { obsId: TRANSITION_META.slide.obsId, settings: { direction: t.direction }, duration: t.duration };
    case 'stinger':
      if (!t.stingerFile) return { obsId: TRANSITION_META.fade.obsId, settings: {}, duration: t.duration };
      // transition_point_type 0 = 시간(ms). 길이는 영상 길이를 따른다
      return { obsId: TRANSITION_META.stinger.obsId, settings: { path: t.stingerFile, transition_point_type: 0, transition_point: t.stingerPoint, audio_fade_style: 0 }, duration: Math.max(t.stingerPoint * 2, 1000) };
    default:
      return { obsId: TRANSITION_META.fade.obsId, settings: {}, duration: t.duration };
  }
}

/** 화면에 보일 짧은 이름 (예: "페이드 · 0.3초") */
export function transitionLabel(t: TransitionSettings): string {
  const m = TRANSITION_META[t.type];
  if (t.type === 'stinger') return t.stingerFile ? `${m.label}` : `${m.label} · 영상 없음`;
  return m.duration ? `${m.label} · ${(t.duration / 1000).toFixed(1).replace(/\.0$/, '')}초` : m.label;
}
