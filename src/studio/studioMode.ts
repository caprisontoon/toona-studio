// 스튜디오 모드 장면 전환 규칙 (OBS 스튜디오 모드와 같게, 순수 함수).
// - [화면 전환]: 미리보기 장면을 프로그램(방송)으로. 장면 전환 기능 창의 효과·시간을 쓴다.
// - 장면 복제(기본 켬): 프로그램은 전환한 순간의 장면 복사본을 보여 준다 → 미리보기에서 같은 장면을 고쳐도 방송은 그대로, 다시 전환해야 나간다.
// - 전환 후 장면 바꾸기(기본 켬): 전환한 뒤 미리보기에 방금까지 방송하던 장면을 띄운다.
// - 빠른 화면 전환: 버튼마다 효과·시간을 따로 (기본: 컷 · 페이드 300ms · 검정 화면으로 페이드 300ms).
//   검정 화면으로 페이드는 한 번 누르면 방송이 검게 사라지고, 다시 누르면 처음 누를 때 미리보기였던 장면이 나타난다 (OBS와 같음).
// - T바: 끌어서 손으로 전환. 놓을 때 끝에서 10% 안이면 전환을 마치고, 처음에서 10% 안이면 취소, 가운데면 그대로 멈춰 있다.
// 근거: OBS 33 소스 OBSBasic::TransitionToScene · TriggerQuickTransition · TBarReleased, 기본값 SceneDuplicationMode·SwapScenesMode = true
import { TRANSITION_META, normalizeTransition, type TransitionSettings, type TransitionType } from './transitions';

export interface QuickTransition {
  id: string;
  type: TransitionType;
  /** ms (컷은 쓰지 않음) */
  duration: number;
  /** 검정 화면으로 페이드 (효과는 페이드로 고정) */
  fadeToBlack?: boolean;
}

export interface StudioOptions {
  /** 장면 복제: 프로그램에 장면 복사본을 보낸다 */
  duplicateScene: boolean;
  /** 전환한 뒤 미리보기·프로그램 장면 바꾸기 */
  swapScenes: boolean;
}

export const DEFAULT_STUDIO_OPTIONS: StudioOptions = { duplicateScene: true, swapScenes: true };

export const DEFAULT_QUICK_TRANSITIONS: QuickTransition[] = [
  { id: 'qt-cut', type: 'cut', duration: 300 },
  { id: 'qt-fade', type: 'fade', duration: 300 },
  { id: 'qt-black', type: 'fade', duration: 300, fadeToBlack: true },
];

/** 빠른 화면 전환은 이만큼까지 */
export const QUICK_MAX = 10;
/** T바: 끝에서 이만큼 안에서 놓으면 끝까지(또는 취소) */
export const TBAR_CLAMP = 0.1;

const clampMs = (v: unknown) => Math.max(50, Math.min(5000, Math.round(Number(v) || 300)));

export function normalizeStudioOptions(v: unknown): StudioOptions {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<StudioOptions>;
  return {
    duplicateScene: typeof o.duplicateScene === 'boolean' ? o.duplicateScene : DEFAULT_STUDIO_OPTIONS.duplicateScene,
    swapScenes: typeof o.swapScenes === 'boolean' ? o.swapScenes : DEFAULT_STUDIO_OPTIONS.swapScenes,
  };
}

export function normalizeQuickTransitions(v: unknown): QuickTransition[] {
  if (!Array.isArray(v)) return DEFAULT_QUICK_TRANSITIONS.map((q) => ({ ...q }));
  const seen = new Set<string>();
  const out: QuickTransition[] = [];
  for (const x of v) {
    if (!x || typeof x !== 'object') continue;
    const q = x as Partial<QuickTransition>;
    if (typeof q.id !== 'string' || !q.id || seen.has(q.id)) continue;
    const fadeToBlack = q.fadeToBlack === true;
    const type: TransitionType = fadeToBlack ? 'fade' : q.type && q.type in TRANSITION_META ? q.type : 'fade';
    seen.add(q.id);
    out.push({ id: q.id, type, duration: clampMs(q.duration), ...(fadeToBlack ? { fadeToBlack: true } : {}) });
    if (out.length >= QUICK_MAX) break;
  }
  return out;
}

/** 버튼 글자: "컷", "페이드 (300ms)", "검정 화면으로 페이드 (300ms)" */
export function quickLabel(q: QuickTransition): string {
  if (q.fadeToBlack) return `검정 화면으로 페이드 (${q.duration}ms)`;
  const meta = TRANSITION_META[q.type];
  return meta.duration ? `${meta.label} (${q.duration}ms)` : meta.label;
}

/** 빠른 화면 전환에 쓸 효과 (방향·색·스팅어 파일은 장면 전환 기능 창 설정을 따른다) */
export function quickTransitionSettings(q: QuickTransition, base: TransitionSettings): TransitionSettings {
  return normalizeTransition({ ...base, type: q.fadeToBlack ? 'fade' : q.type, duration: q.duration });
}

/** 장면 하나 (복사본 만들기에 필요한 만큼) */
export interface SceneLike {
  id: string;
}

export interface StudioProgramState<S extends SceneLike> {
  scenes: S[];
  activeSceneId: string;
  programSceneId: string;
  programCopy: S | null;
  programBlack: boolean;
  studioOptions: StudioOptions;
}

export type StudioTransitionPatch<S extends SceneLike> = Partial<Pick<StudioProgramState<S>, 'activeSceneId' | 'programSceneId' | 'programCopy' | 'programBlack'>>;

/**
 * 전환하면 바뀌는 값 (바뀔 게 없으면 null). OBS TransitionToScene와 같은 규칙:
 * - 장면 복제가 꺼져 있고 미리보기와 프로그램이 같은 장면이면 아무것도 하지 않는다
 * - 전환 후 장면 바꾸기: 이전 프로그램 장면이 미리보기와 다르면 미리보기에 이전 프로그램 장면
 * - 검정 화면으로 페이드: 처음 = 검게 (미리보기 장면을 기억), 다시 = 기억한 장면. 장면 바꾸기는 하지 않는다
 */
export function planStudioTransition<S extends SceneLike>(s: StudioProgramState<S>, clone: (scene: S) => S, opts: { fadeToBlack?: boolean } = {}): StudioTransitionPatch<S> | null {
  const preview = s.scenes.find((x) => x.id === s.activeSceneId);
  if (!preview) return null;
  const dup = s.studioOptions.duplicateScene;
  if (opts.fadeToBlack) {
    // 다시 누름: 검은 화면 → 처음 누를 때 기억한 장면 (복사본도 그때 것)
    if (s.programBlack) return { programBlack: false };
    return { programSceneId: preview.id, programCopy: dup ? clone(preview) : null, programBlack: true };
  }
  const prev = s.programSceneId;
  if (!dup && prev === preview.id && !s.programBlack) return null;
  const patch: StudioTransitionPatch<S> = { programSceneId: preview.id, programCopy: dup ? clone(preview) : null, programBlack: false };
  if (s.studioOptions.swapScenes && prev !== preview.id && s.scenes.some((x) => x.id === prev)) patch.activeSceneId = prev;
  return patch;
}

/** T바를 놓았을 때: 'finish' 전환 마치기 · 'cancel' 취소 · 'hold' 그 자리에 멈춤 */
export function tbarRelease(t: number): 'finish' | 'cancel' | 'hold' {
  if (t >= 1 - TBAR_CLAMP) return 'finish';
  if (t <= TBAR_CLAMP) return 'cancel';
  return 'hold';
}
