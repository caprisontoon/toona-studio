// 필터: 소스(화면)와 믹서 채널(소리)에 거는 OBS 필터.
// - 값은 OBS 설정 그대로(같은 키·단위) 저장한다 → 엔진에 그대로 넘기고, OBS 장면 가져오기도 그대로 옮긴다.
// - 화면(렌더러)·메인 프로세스(엔진)가 같이 쓰는 순수 모듈.

export type VideoFilterType = 'chromaKey' | 'colorKey' | 'colorCorrection' | 'sharpen' | 'scroll';
export type AudioFilterType = 'noiseSuppress' | 'noiseGate' | 'compressor' | 'gain' | 'limiter';
export type FilterType = VideoFilterType | AudioFilterType;

export type FilterValue = string | number | boolean;

export interface SourceFilter {
  id: string;
  type: FilterType;
  /** 사용자가 붙인 이름 (없으면 종류 이름) */
  name?: string;
  enabled: boolean;
  /** OBS 설정 그대로 */
  settings: Record<string, FilterValue>;
}

export interface FilterField {
  key: string;
  label: string;
  kind: 'range' | 'select' | 'color';
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** 화면에 보일 때 곱할 값 (예: 0~1 → 0~100%) */
  scale?: number;
  options?: [string, string][];
  /** 이 조건일 때만 보인다 */
  when?: (s: Record<string, FilterValue>) => boolean;
  hint?: string;
}

export interface FilterMeta {
  label: string;
  desc: string;
  /** OBS 필터 id */
  obsId: string;
  audio: boolean;
  defaults: Record<string, FilterValue>;
  fields: FilterField[];
}

/** OBS 색 값(0xAABBGGRR 정수) ↔ #rrggbb */
export function obsColorToHex(v: FilterValue | undefined, fallback = '#00ff00'): string {
  if (typeof v !== 'number') return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
  const n = v >>> 0;
  const r = n & 0xff;
  const g = (n >>> 8) & 0xff;
  const b = (n >>> 16) & 0xff;
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}
export function hexToObsColor(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 0xff000000;
  const n = parseInt(m[1], 16);
  const r = (n >>> 16) & 0xff;
  const g = (n >>> 8) & 0xff;
  const b = n & 0xff;
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}

const keyColor: FilterField[] = [
  {
    key: 'key_color_type',
    label: '지울 색',
    kind: 'select',
    options: [
      ['green', '초록'],
      ['blue', '파랑'],
      ['magenta', '자홍'],
      ['custom', '직접 고르기'],
    ],
  },
  { key: 'key_color', label: '색', kind: 'color', when: (s) => s.key_color_type === 'custom' },
  { key: 'similarity', label: '비슷한 색 범위', kind: 'range', min: 1, max: 1000, hint: '높일수록 비슷한 색까지 더 많이 지워요' },
  { key: 'smoothness', label: '가장자리 부드럽게', kind: 'range', min: 1, max: 1000 },
];

export const FILTER_META: Record<FilterType, FilterMeta> = {
  chromaKey: {
    label: '크로마키',
    desc: '초록·파랑 배경을 지워요',
    obsId: 'chroma_key_filter_v2',
    audio: false,
    defaults: { key_color_type: 'green', key_color: 0xff00ff00, similarity: 400, smoothness: 80, spill: 100, opacity: 1, contrast: 0, brightness: 0, gamma: 0 },
    fields: [...keyColor, { key: 'spill', label: '배경색 번짐 줄이기', kind: 'range', min: 1, max: 1000 }, { key: 'opacity', label: '불투명도', kind: 'range', min: 0, max: 1, step: 0.01, scale: 100, unit: '%' }],
  },
  colorKey: {
    label: '색 키',
    desc: '고른 색 하나를 지워요 (크로마키보다 단순)',
    obsId: 'color_key_filter_v2',
    audio: false,
    defaults: { key_color_type: 'green', key_color: 0xff00ff00, similarity: 80, smoothness: 50, opacity: 1, contrast: 0, brightness: 0, gamma: 0 },
    fields: [...keyColor, { key: 'opacity', label: '불투명도', kind: 'range', min: 0, max: 1, step: 0.01, scale: 100, unit: '%' }],
  },
  colorCorrection: {
    label: '색 보정',
    desc: '밝기·대비·채도·색조를 바꿔요',
    obsId: 'color_filter_v2',
    audio: false,
    defaults: { gamma: 0, contrast: 0, brightness: 0, saturation: 0, hue_shift: 0, opacity: 1 },
    fields: [
      { key: 'brightness', label: '밝기', kind: 'range', min: -1, max: 1, step: 0.01 },
      { key: 'contrast', label: '대비', kind: 'range', min: -4, max: 4, step: 0.01 },
      { key: 'saturation', label: '채도', kind: 'range', min: -1, max: 5, step: 0.01 },
      { key: 'gamma', label: '감마', kind: 'range', min: -3, max: 3, step: 0.01 },
      { key: 'hue_shift', label: '색조', kind: 'range', min: -180, max: 180, unit: '°' },
      { key: 'opacity', label: '불투명도', kind: 'range', min: 0, max: 1, step: 0.01, scale: 100, unit: '%' },
    ],
  },
  sharpen: {
    label: '선명하게',
    desc: '흐린 카메라 화면을 또렷하게',
    obsId: 'sharpness_filter_v2',
    audio: false,
    defaults: { sharpness: 0.08 },
    fields: [{ key: 'sharpness', label: '선명도', kind: 'range', min: 0, max: 1, step: 0.01, scale: 100, unit: '%' }],
  },
  scroll: {
    label: '흐르기',
    desc: '글자·이미지가 옆이나 위로 계속 흘러가요',
    obsId: 'scroll_filter',
    audio: false,
    defaults: { speed_x: 100, speed_y: 0, loop: true, limit_size: false },
    fields: [
      { key: 'speed_x', label: '가로 속도', kind: 'range', min: -500, max: 500, unit: 'px/초' },
      { key: 'speed_y', label: '세로 속도', kind: 'range', min: -500, max: 500, unit: 'px/초' },
    ],
  },
  noiseSuppress: {
    label: '잡음 제거',
    desc: '키보드·선풍기 같은 배경 소음을 줄여요',
    obsId: 'noise_suppress_filter_v2',
    audio: true,
    defaults: { method: 'rnnoise', suppress_level: -30 },
    fields: [
      {
        key: 'method',
        label: '방식',
        kind: 'select',
        options: [
          ['rnnoise', 'AI 잡음 제거 (추천, 품질 좋음)'],
          ['speex', '가벼운 잡음 제거 (CPU 적게)'],
        ],
      },
      { key: 'suppress_level', label: '줄이는 정도', kind: 'range', min: -60, max: 0, unit: 'dB', when: (s) => s.method === 'speex' },
    ],
  },
  noiseGate: {
    label: '노이즈 게이트',
    desc: '말하지 않을 때는 마이크를 자동으로 닫아요',
    obsId: 'noise_gate_filter',
    audio: true,
    defaults: { open_threshold: -26, close_threshold: -32, attack_time: 25, hold_time: 200, release_time: 150 },
    fields: [
      { key: 'close_threshold', label: '닫히는 크기', kind: 'range', min: -96, max: 0, unit: 'dB', hint: '이보다 작은 소리는 막아요' },
      { key: 'open_threshold', label: '열리는 크기', kind: 'range', min: -96, max: 0, unit: 'dB', hint: '이보다 큰 소리가 나면 열려요' },
      { key: 'attack_time', label: '열리는 시간', kind: 'range', min: 0, max: 10000, step: 5, unit: 'ms' },
      { key: 'hold_time', label: '유지 시간', kind: 'range', min: 0, max: 10000, step: 10, unit: 'ms' },
      { key: 'release_time', label: '닫히는 시간', kind: 'range', min: 0, max: 10000, step: 10, unit: 'ms' },
    ],
  },
  compressor: {
    label: '컴프레서',
    desc: '갑자기 커지는 소리를 눌러 크기를 고르게',
    obsId: 'compressor_filter',
    audio: true,
    defaults: { ratio: 10, threshold: -18, attack_time: 6, release_time: 60, output_gain: 0 },
    fields: [
      { key: 'ratio', label: '누르는 비율', kind: 'range', min: 1, max: 32, step: 0.5, unit: ':1' },
      { key: 'threshold', label: '시작 크기', kind: 'range', min: -60, max: 0, unit: 'dB' },
      { key: 'attack_time', label: '반응 시간', kind: 'range', min: 1, max: 500, unit: 'ms' },
      { key: 'release_time', label: '풀리는 시간', kind: 'range', min: 1, max: 1000, unit: 'ms' },
      { key: 'output_gain', label: '출력 키우기', kind: 'range', min: -32, max: 32, unit: 'dB' },
    ],
  },
  gain: {
    label: '볼륨 키우기',
    desc: '작은 마이크 소리를 키워요',
    obsId: 'gain_filter',
    audio: true,
    defaults: { db: 0 },
    fields: [{ key: 'db', label: '키우기', kind: 'range', min: -30, max: 30, step: 0.5, unit: 'dB' }],
  },
  limiter: {
    label: '리미터',
    desc: '소리가 정한 크기를 넘지 않게 막아요',
    obsId: 'limiter_filter',
    audio: true,
    defaults: { threshold: -6, release_time: 60 },
    fields: [
      { key: 'threshold', label: '최대 크기', kind: 'range', min: -60, max: 0, step: 0.5, unit: 'dB' },
      { key: 'release_time', label: '풀리는 시간', kind: 'range', min: 1, max: 1000, unit: 'ms' },
    ],
  },
};

export const VIDEO_FILTERS: VideoFilterType[] = ['chromaKey', 'colorKey', 'colorCorrection', 'sharpen', 'scroll'];
export const AUDIO_FILTERS: AudioFilterType[] = ['noiseSuppress', 'noiseGate', 'compressor', 'gain', 'limiter'];

/** OBS 필터 id → 우리 종류 (OBS 장면 가져오기) */
export function filterTypeFromObs(obsId: string): FilterType | null {
  const id = obsId.replace(/_v\d+$/, '');
  for (const [k, m] of Object.entries(FILTER_META)) if (m.obsId.replace(/_v\d+$/, '') === id) return k as FilterType;
  return null;
}

let n = 1;
export function makeFilter(type: FilterType): SourceFilter {
  return { id: `f${Date.now().toString(36)}${(n++).toString(36)}`, type, enabled: true, settings: { ...FILTER_META[type].defaults } };
}

/** 엔진에 넘길 OBS 설정 (기본값 + 저장값) */
export function obsFilterSettings(f: SourceFilter): Record<string, FilterValue> {
  return { ...FILTER_META[f.type].defaults, ...f.settings };
}

export const filterName = (f: SourceFilter) => f.name || FILTER_META[f.type].label;

/**
 * 편집 화면(미리보기) 흉내: 색 보정을 CSS filter로 비슷하게 보여 준다.
 * 크로마키 등은 실제 화면(엔진)에서만 보인다.
 */
export function cssFilterOf(filters: SourceFilter[] | undefined): string | undefined {
  const parts: string[] = [];
  for (const f of filters ?? []) {
    if (!f.enabled || f.type !== 'colorCorrection') continue;
    const s = obsFilterSettings(f);
    const num = (k: string) => Number(s[k] ?? 0);
    parts.push(`brightness(${(1 + num('brightness')).toFixed(2)})`, `contrast(${Math.max(0, 1 + num('contrast') / 2).toFixed(2)})`, `saturate(${Math.max(0, 1 + num('saturation')).toFixed(2)})`);
    if (num('hue_shift')) parts.push(`hue-rotate(${num('hue_shift')}deg)`);
    if (num('opacity') < 1) parts.push(`opacity(${num('opacity')})`);
  }
  return parts.length ? parts.join(' ') : undefined;
}
