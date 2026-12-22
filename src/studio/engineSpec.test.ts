import { describe, expect, it } from 'vitest';
import { GAME_ANY, dbToLevel, obsInputName, outputErrorText, overlayUrl, parseResolution, pickEncoder, planInput, planTransform, type EngineSource } from './engineSpec';

const base = 'http://127.0.0.1:5000/index.html?ws=5000';
const src = (kind: EngineSource['kind'], extra: Partial<EngineSource> = {}): EngineSource => ({ id: 's1', kind, visible: true, x: 0.1, y: 0.2, w: 0.5, h: 0.25, ...extra });

describe('소스 → OBS 입력', () => {
  it('위젯·텍스트는 로컬 위젯 화면을 칸 크기 그대로 브라우저 소스로', () => {
    for (const kind of ['toonAlert', 'toonChat', 'text'] as const) {
      const p = planInput(src(kind), base);
      expect(p.type).toBe('browser_source');
      expect(p.fit).toBe('exact');
      expect(p.settings.url).toBe(`${base}#/overlay?source=s1`);
      expect(p.settings.width).toBe(960);
      expect(p.settings.height).toBe(270);
    }
  });

  it('계정 위젯 페이지: 작은 칸이면 크게 열어 칸에 맞춰 줄이고, 안 보일 때는 끈다', () => {
    const s = src('toonAlert', { page: 'https://dev.example/widget/alertbox/h' });
    const p = planInput(s, base); // 칸 960×270 → 높이 600에 맞춰 2.22배
    expect(p).toMatchObject({ type: 'browser_source', fit: 'fit', widget: true, settings: { url: s.page, width: 2133, height: 600, shutdown: true } });
    expect(planTransform(s, p)).toMatchObject({ boundsType: 2, bounds: { x: 960, y: 270 } });
    // 채팅창은 칸이 충분하면 1:1 (글자 크기가 계정 설정 px 그대로)
    expect(planInput(src('toonChat', { page: s.page }), base).settings).toMatchObject({ width: 960, height: 270 });
    expect(planInput({ ...s, w: 0.5, h: 0.75 }, base).settings).toMatchObject({ width: 960, height: 810 });
  });

  it('캡처·카메라는 고른 장치를 설정 키에 넣고 칸 안에 맞춘다', () => {
    expect(planInput(src('webcam', { options: { device: 'cam:1' } }), base)).toEqual({ type: 'dshow_input', settings: { video_device_id: 'cam:1' }, fit: 'fit' });
    expect(planInput(src('display', { options: { device: 'm1' } }), base).settings).toEqual({ monitor_id: 'm1', capture_cursor: true });
    expect(planInput(src('window', { options: { device: 'chrome' } }), base).settings).toEqual({ window: 'chrome' });
    expect(planInput(src('webcam'), base).settings).toEqual({});
  });

  it('게임 캡처: 기본은 전체 화면 게임 자동, 창을 고르면 그 창', () => {
    expect(planInput(src('game'), base).settings).toEqual({ capture_mode: GAME_ANY });
    expect(planInput(src('game', { options: { device: GAME_ANY } }), base).settings).toEqual({ capture_mode: GAME_ANY });
    expect(planInput(src('game', { options: { device: 'lol' } }), base).settings).toEqual({ capture_mode: 'window', window: 'lol' });
  });

  it('이미지·브라우저', () => {
    expect(planInput(src('image', { options: { file: 'C:\\a.png' } }), base)).toEqual({ type: 'image_source', settings: { file: 'C:\\a.png' }, fit: 'fit' });
    expect(planInput(src('browser', { options: { url: 'https://toon.at', width: 800, height: 600 } }), base).settings).toMatchObject({ url: 'https://toon.at', width: 800, height: 600 });
  });

  it('위치·크기: 상자 가운데 기준, exact는 위치만, fit은 비율 유지 상자(ScaleInner)', () => {
    const s = src('webcam');
    const id = { alignment: 0, scale: { x: 1, y: 1 }, rotation: 0 };
    expect(planTransform(s, planInput(s, base))).toEqual({ ...id, position: { x: 672, y: 351 }, boundsType: 2, bounds: { x: 960, y: 270 } });
    const t = src('text');
    expect(planTransform(t, planInput(t, base))).toEqual({ ...id, position: { x: 672, y: 351 }, boundsType: 0, bounds: { x: 0, y: 0 } });
  });
  it('회전·뒤집기: 각도는 0~359, 뒤집기는 배율 부호', () => {
    const s = src('image', { xf: { rotation: -90, flipH: true } });
    const tr = planTransform(s, planInput(s, base));
    expect(tr.rotation).toBe(270);
    expect(tr.scale).toEqual({ x: -1, y: 1 });
    expect(tr.position).toEqual({ x: 672, y: 351 });
  });

  it('미디어는 ffmpeg 파일 재생(반복·처음부터), 단색은 칸 크기 그대로', () => {
    const m = planInput(src('media', { options: { file: 'C:/a.mp4', loop: false } }), base);
    expect(m).toMatchObject({ type: 'ffmpeg_source', fit: 'fit', settings: { is_local_file: true, local_file: 'C:/a.mp4', looping: false, restart_on_activate: true } });
    expect(planInput(src('media'), base).settings).toEqual({ is_local_file: true });
    const c = planInput(src('color', { options: { color: '#ff0000' } }), base);
    expect(c).toEqual({ type: 'color_source_v3', fit: 'exact', settings: { color: 0xff0000ff, width: 960, height: 270 } });
  });

  it('OBS 이름은 id로 만들어 겹치지 않는다', () => {
    expect(obsInputName('abc')).toBe('toona-src:abc');
    expect(overlayUrl(base, 'a b')).toBe(`${base}#/overlay?source=a%20b`);
  });
});

describe('인코더 고르기', () => {
  const all = ['obs_x264', 'jim_nvenc', 'obs_qsv11_v2', 'h264_texture_amf'];
  it('자동: QuickSync → NVIDIA → AMD → x264', () => {
    expect(pickEncoder('auto', all)).toBe('obs_qsv11_v2');
    expect(pickEncoder('auto', ['obs_x264', 'jim_nvenc'])).toBe('jim_nvenc');
    expect(pickEncoder('auto', ['obs_x264'])).toBe('obs_x264');
  });
  it('고른 인코더가 없으면 x264', () => {
    expect(pickEncoder('nvenc', ['obs_x264', 'obs_qsv11'])).toBe('obs_x264');
    expect(pickEncoder('amf', all)).toBe('h264_texture_amf');
    expect(pickEncoder('auto', [])).toBe('obs_x264');
  });
});

describe('기타', () => {
  it('해상도·미터·오류 문구', () => {
    expect(parseResolution('1920x1080')).toEqual({ width: 1920, height: 1080 });
    expect(parseResolution('?')).toEqual({ width: 1280, height: 720 });
    expect(dbToLevel(0)).toBe(1);
    expect(dbToLevel(-60)).toBe(0);
    expect(dbToLevel(-Infinity)).toBe(0);
    expect(outputErrorText(-3, '')).toContain('스트림 키');
    expect(outputErrorText(-99, 'x')).toContain('x');
  });
});
