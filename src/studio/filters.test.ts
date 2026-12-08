import { describe, expect, it } from 'vitest';
import { AUDIO_FILTERS, FILTER_META, VIDEO_FILTERS, cssFilterOf, filterTypeFromObs, hexToObsColor, makeFilter, obsColorToHex, obsFilterSettings } from './filters';
import { addFilter, activeScene, moveFilter, removeFilter, studioStore, targetFilters, updateFilter } from './store';

describe('필터', () => {
  it('OBS 색 값(0xAABBGGRR) ↔ #rrggbb', () => {
    expect(hexToObsColor('#00ff00')).toBe(0xff00ff00);
    expect(hexToObsColor('#ff0000')).toBe(0xff0000ff);
    expect(obsColorToHex(0xff0000ff)).toBe('#ff0000');
    expect(obsColorToHex(hexToObsColor('#1a2b3c'))).toBe('#1a2b3c');
  });
  it('OBS 필터 id로 종류를 찾는다 (버전 꼬리표 무시)', () => {
    expect(filterTypeFromObs('chroma_key_filter')).toBe('chromaKey');
    expect(filterTypeFromObs('chroma_key_filter_v2')).toBe('chromaKey');
    expect(filterTypeFromObs('noise_suppress_filter_v2')).toBe('noiseSuppress');
    expect(filterTypeFromObs('unknown_filter')).toBeNull();
  });
  it('화면 필터·소리 필터 구분과 기본값', () => {
    for (const t of VIDEO_FILTERS) expect(FILTER_META[t].audio).toBe(false);
    for (const t of AUDIO_FILTERS) expect(FILTER_META[t].audio).toBe(true);
    for (const t of [...VIDEO_FILTERS, ...AUDIO_FILTERS]) for (const f of FILTER_META[t].fields) expect(f.key in FILTER_META[t].defaults, `${t}.${f.key}`).toBe(true);
    const f = makeFilter('noiseGate');
    f.settings = { open_threshold: -20 };
    expect(obsFilterSettings(f)).toMatchObject({ open_threshold: -20, close_threshold: -32 });
  });
  it('미리보기 흉내: 켜진 색 보정만 CSS로', () => {
    const c = makeFilter('colorCorrection');
    c.settings.saturation = -1;
    expect(cssFilterOf([c])).toContain('saturate(0.00)');
    expect(cssFilterOf([{ ...c, enabled: false }])).toBeUndefined();
    expect(cssFilterOf([makeFilter('chromaKey')])).toBeUndefined();
  });
  it('소스·믹서 채널에 필터 추가·수정·순서·삭제', () => {
    const src = activeScene().sources[0];
    const t = { target: 'source', id: src.id } as const;
    const a = addFilter(t, 'chromaKey');
    const b = addFilter(t, 'colorCorrection');
    updateFilter(t, a.id, { settings: { similarity: 500 } });
    expect(targetFilters(t)[0].settings).toMatchObject({ similarity: 500, smoothness: 80 });
    moveFilter(t, b.id, -1);
    expect(targetFilters(t).map((f) => f.id)).toEqual([b.id, a.id]);
    removeFilter(t, b.id);
    expect(targetFilters(t).map((f) => f.id)).toEqual([a.id]);

    const mic = studioStore.get().mixer.find((c) => c.kind === 'mic')!;
    const m = { target: 'audio', id: mic.id } as const;
    addFilter(m, 'noiseSuppress');
    expect(targetFilters(m)[0].type).toBe('noiseSuppress');
  });
});
