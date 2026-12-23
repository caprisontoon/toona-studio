import { describe, expect, it } from 'vitest';
import { importObsCollection, isObsCollection, itemBox, mulToVolume, widgetFromUrl } from './obsImport';

/** OBS 30.x 장면 컬렉션 파일 모양 (필요한 부분만) */
const SAMPLE = {
  name: '게임 방송',
  current_scene: '게임',
  current_transition: '슬라이드',
  transition_duration: 500,
  transitions: [{ id: 'slide_transition', name: '슬라이드', settings: { direction: 'up' } }],
  scene_order: [{ name: '대기' }, { name: '게임' }],
  DesktopAudioDevice1: { id: 'wasapi_output_capture', name: '데스크탑 오디오', settings: { device_id: 'default' }, volume: 0.5, muted: false },
  AuxAudioDevice1: { id: 'wasapi_input_capture', name: '마이크/보조', settings: { device_id: '{mic-guid}' }, volume: 1, muted: true, filters: [{ id: 'noise_suppress_filter_v2', name: '잡음', enabled: true, settings: { method: 'rnnoise' } }] },
  sources: [
    {
      id: 'scene',
      name: '게임',
      settings: {
        items: [
          // 아래 레이어부터: 게임 → 웹캠(크로마키, 오른쪽 아래) → 알림창 → 음악 앱 소리 → 장면 안 장면
          { name: '게임 캡처', visible: true, locked: true, pos: { x: 0, y: 0 }, rot: 0, scale: { x: 1, y: 1 }, align: 5, bounds_type: 2, bounds: { x: 1920, y: 1080 }, crop_left: 0, crop_top: 0, crop_right: 0, crop_bottom: 0 },
          { name: '웹캠', visible: true, locked: false, pos: { x: 1920, y: 1080 }, rot: 0, scale: { x: 0.25, y: 0.25 }, align: 10, bounds_type: 0, bounds: { x: 0, y: 0 }, crop_left: 128, crop_top: 0, crop_right: 0, crop_bottom: 0 },
          { name: '알림', visible: false, locked: false, pos: { x: 960, y: 100 }, rot: 0, scale: { x: 1, y: 1 }, align: 4, bounds_type: 0, bounds: { x: 0, y: 0 } },
          { name: '음악', visible: true, pos: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, align: 5 },
          { name: '대기', visible: true, pos: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, align: 5 },
        ],
      },
      filters: [],
    },
    { id: 'scene', name: '대기', settings: { items: [{ name: '대기 이미지', visible: true, pos: { x: 960, y: 540 }, rot: 90, scale: { x: -1, y: 1 }, align: 0, bounds_type: 0, bounds: { x: 0, y: 0 } }, { name: '안내 문구', visible: true, pos: { x: 100, y: 900 }, scale: { x: 1, y: 1 }, align: 5, bounds_type: 0 }] } },
    { id: 'game_capture', name: '게임 캡처', settings: { capture_mode: 'window', window: 'League of Legends:RiotWindowClass:League of Legends.exe' } },
    {
      id: 'dshow_input',
      name: '웹캠',
      settings: { video_device_id: 'HD Webcam C920:\\\\?\\usb#vid', resolution: '1280x720' },
      filters: [
        { id: 'chroma_key_filter_v2', name: '초록 지우기', enabled: true, settings: { key_color_type: 'green', similarity: 420 } },
        { id: 'luma_key_filter_v2', name: '밝기 키', enabled: true, settings: {} },
      ],
    },
    { id: 'browser_source', name: '알림', settings: { url: 'https://toon.at/widget/alertbox/SECRETHASH123', width: 800, height: 600 } },
    { id: 'wasapi_process_output_capture', name: '음악', settings: { window: 'Spotify:Chrome_WidgetWin_0:Spotify.exe' }, volume: 0.25, muted: false },
    { id: 'image_source', name: '대기 이미지', settings: { file: 'C:/방송/대기.png' } },
    { id: 'text_gdiplus_v3', name: '안내 문구', settings: { text: '곧 시작해요', font: { face: '맑은 고딕', size: 72 }, color: 0xff00ffff } },
  ],
};

describe('OBS 장면 가져오기', () => {
  it('OBS 장면 컬렉션 파일인지 알아본다', () => {
    expect(isObsCollection(SAMPLE)).toBe(true);
    expect(isObsCollection({ scenes: [] })).toBe(false);
    expect(isObsCollection(null)).toBe(false);
  });

  it('장면 순서·지금 장면·이름', () => {
    const r = importObsCollection(SAMPLE);
    expect(r.name).toBe('게임 방송');
    expect(r.scenes.map((s) => s.name)).toEqual(['대기', '게임']);
    expect(r.activeSceneId).toBe(r.scenes[1].id);
  });

  it('레이어 순서는 뒤집고(우리는 0번이 맨 위), 소리·장면 안 장면은 뺀다', () => {
    const game = importObsCollection(SAMPLE).scenes[1];
    expect(game.sources.map((s) => s.name)).toEqual(['알림', '웹캠', '게임 캡처']);
    expect(game.sources.map((s) => s.kind)).toEqual(['toonAlert', 'webcam', 'game']);
  });

  it('투네이션 위젯 주소는 위젯으로 바꾸고 비밀 주소는 옮기지 않는다', () => {
    const r = importObsCollection(SAMPLE);
    const alert = r.scenes[1].sources[0];
    expect(alert.kind).toBe('toonAlert');
    expect(alert.visible).toBe(false);
    expect(JSON.stringify(r)).not.toContain('SECRETHASH123');
    expect(widgetFromUrl('https://player.chear.live/embed/ck/overlay?fade=5')).toBe('chearChat');
    expect(widgetFromUrl('https://dev.chear.live/alert/ak')).toBe('chearAlert');
    expect(widgetFromUrl('https://chear.live/studio')).toBeNull();
    expect(widgetFromUrl('https://toon.at/widget/chatbox/abc')).toBe('toonChat');
    expect(widgetFromUrl('https://example.com/alert')).toBeNull();
    // 없어진·합쳐진 위젯 주소
    expect(widgetFromUrl('https://toon.at/widget/roulette/abc')).toBe('toonAlert');
    expect(widgetFromUrl('https://toon.at/widget/roulette_v2/abc')).toBe('toonGacha');
    expect(widgetFromUrl('https://toon.at/widget/ticker/abc')).toBe('toonRecent');
    expect(widgetFromUrl('https://toon.at/widget/luckybox/abc')).toBe('toonLuckybox');
    expect(widgetFromUrl('https://toon.at/widget/wishlist/abc')).toBe('toonWishlist');
  });

  it('칸에 맞춘 항목은 bounds 크기 그대로, 잠금·캡처 대상도 옮긴다', () => {
    const g = importObsCollection(SAMPLE).scenes[1].sources[2];
    expect([g.x, g.y, g.w, g.h]).toEqual([0, 0, 1, 1]);
    expect(g.locked).toBe(true);
    expect(g.options).toMatchObject({ device: 'League of Legends:RiotWindowClass:League of Legends.exe', target: 'League of Legends' });
  });

  it('배율·오른쪽 아래 기준점·자르기: 웹캠이 화면 오른쪽 아래 구석에', () => {
    const cam = importObsCollection(SAMPLE).scenes[1].sources[1];
    // 1280×720에서 왼쪽 128px 자름 → 1152×720 × 0.25 = 288×180
    expect(cam.w * 1920).toBeCloseTo(288);
    expect(cam.h * 1080).toBeCloseTo(180);
    expect(cam.x + cam.w).toBeCloseTo(1);
    expect(cam.y + cam.h).toBeCloseTo(1);
    expect(cam.xf?.crop?.l).toBeCloseTo(0.1);
  });

  it('필터: 아는 필터는 OBS 설정 그대로, 모르는 필터는 경고', () => {
    const r = importObsCollection(SAMPLE);
    const cam = r.scenes[1].sources[1];
    expect(cam.filters).toHaveLength(1);
    expect(cam.filters![0]).toMatchObject({ type: 'chromaKey', name: '초록 지우기', enabled: true, settings: { key_color_type: 'green', similarity: 420 } });
    expect(r.warnings.some((w) => w.includes('밝기 키'))).toBe(true);
    expect(r.warnings.some((w) => w.includes('장면 안 장면'))).toBe(true);
  });

  it('회전·뒤집기: 가운데 기준 항목은 상자 가운데가 그대로', () => {
    const img = importObsCollection(SAMPLE).scenes[0].sources[1];
    expect(img.kind).toBe('image');
    expect(img.xf).toMatchObject({ rotation: 90, flipH: true });
    expect(img.options).toMatchObject({ file: 'C:/방송/대기.png', target: '대기.png' });
    expect((img.x + img.w / 2) * 1920).toBeCloseTo(960);
    expect((img.y + img.h / 2) * 1080).toBeCloseTo(540);
  });

  it('왼쪽 위 기준점 + 90° 회전: 상자 가운데가 기준점 둘레로 돈다', () => {
    const b = itemBox({ pos: { x: 100, y: 100 }, rot: 90, scale: { x: 1, y: 1 }, align: 5, bounds_type: 0 }, { w: 200, h: 100 }, { width: 1000, height: 1000 });
    // 회전 전 가운데 (200,150) → 기준점(100,100) 둘레로 90° → (50, 200)
    expect((b.x + b.w / 2) * 1000).toBeCloseTo(50);
    expect((b.y + b.h / 2) * 1000).toBeCloseTo(200);
    expect(b.w * 1000).toBeCloseTo(200);
    expect(b.rotation).toBe(90);
  });

  it('텍스트: 문구·글자 크기·색, 원래 크기를 모르면 경고', () => {
    const r = importObsCollection(SAMPLE);
    const t = r.scenes[0].sources[0];
    expect(t.options).toMatchObject({ text: '곧 시작해요', fontSize: 72, color: '#ffff00' });
    expect(r.warnings.some((w) => w.includes('안내 문구') && w.includes('크기'))).toBe(true);
  });

  it('오디오: 데스크톱·마이크는 값만, 장면 안 소리는 추가 채널로', () => {
    const { audio } = importObsCollection(SAMPLE);
    expect(audio.desktop).toMatchObject({ volume: mulToVolume(0.5), muted: false });
    expect(audio.desktop).not.toHaveProperty('deviceId');
    expect(audio.mic).toMatchObject({ deviceId: '{mic-guid}', muted: true });
    expect(audio.mic?.filters?.[0].type).toBe('noiseSuppress');
    expect(audio.extra).toHaveLength(1);
    expect(audio.extra[0]).toMatchObject({ name: '음악', kind: 'app', deviceId: 'Spotify:Chrome_WidgetWin_0:Spotify.exe', device: 'Spotify', volume: mulToVolume(0.25) });
  });

  it('소리 배율 → 볼륨 눈금 (IEC)', () => {
    expect(mulToVolume(1)).toBe(100);
    expect(mulToVolume(0)).toBe(0);
    expect(mulToVolume(10 ** (-9 / 20))).toBe(75);
    expect(mulToVolume(10 ** (-20 / 20))).toBe(50);
  });

  it('전환 효과: 이름으로 찾아서 종류·방향·시간', () => {
    expect(importObsCollection(SAMPLE).transition).toMatchObject({ type: 'slide', direction: 'up', duration: 500 });
    expect(importObsCollection({ ...SAMPLE, current_transition: 'Cut', transitions: [] }).transition?.type).toBe('cut');
    const luma = importObsCollection({ ...SAMPLE, current_transition: '루마', transitions: [{ id: 'wipe_transition', name: '루마' }] });
    expect(luma.transition?.type).toBe('fade');
    expect(luma.warnings.some((w) => w.includes('루마'))).toBe(true);
  });

  it('캔버스 해상도를 고르면 비율로 바꾼다 (1280×720)', () => {
    const g = importObsCollection({ ...SAMPLE, sources: SAMPLE.sources.map((s) => (s.name === '게임' ? { ...s, settings: { items: [{ name: '게임 캡처', pos: { x: 640, y: 0 }, scale: { x: 1, y: 1 }, align: 5, bounds_type: 2, bounds: { x: 640, y: 360 } }] } } : s)) }, { width: 1280, height: 720 }).scenes[1].sources[0];
    expect([g.x, g.y, g.w, g.h]).toEqual([0.5, 0, 0.5, 0.5]);
  });

  it('장면이 없거나 이상한 파일도 멈추지 않는다', () => {
    const r = importObsCollection({ sources: [] });
    expect(r.scenes).toHaveLength(1);
    expect(r.warnings.length).toBeGreaterThan(0);
    expect(() => importObsCollection('x')).not.toThrow();
  });
});

describe('OBS 오디오 고급 값 옮기기', () => {
  it('모니터링·싱크·트랙', async () => {
    const { audioAdv } = await import('./obsImport');
    expect(audioAdv({ monitoring_type: 1, sync: 250_000_000, mixers: 0b11 })).toEqual({ monitor: 'monitor', syncMs: 250, tracks: [2] });
    expect(audioAdv({ monitoring_type: 2, sync: -100_000_000, mixers: 63 })).toEqual({ monitor: 'both', syncMs: -100 });
    expect(audioAdv({})).toEqual({});
  });
});
