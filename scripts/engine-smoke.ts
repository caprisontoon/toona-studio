// 방송 엔진 자동 시험 (윈도우 CI에서 Electron으로 실행: electron dist-electron/engine-smoke.cjs).
// 엔진 켜기 → 위젯 화면 서버 → 장면(화면 캡처·이미지·텍스트·후원 목표 위젯) → 방송 화면 캡처(PNG)
// → 장치 목록 → 녹화 5초(MP4 확인) → 없는 서버로 송출(오류 처리 확인) → 끄기.
// 결과(log.txt, PNG, MP4)는 TOONA_SMOKE_OUT 폴더에 남기고, 실패하면 종료 코드 1.
import { BrowserWindow, app, desktopCapturer, nativeImage, screen } from 'electron';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { EngineClient } from '../electron/engineClient';
import { OverlayServer } from '../electron/overlay';
import { withWidgetPages } from '../electron/widgetPage';
import { StreamKeyStore } from '../electron/streamKey';
import { cleanupScript } from '../electron/quitCleanup';
import { encodePs } from '../electron/updateHelper';
import { execFile, spawn } from 'node:child_process';
import { initialData } from '../src/api/mock';
import { DEFAULT_WIDGET_SETTINGS } from '../src/studio/store';
import { BLACK_SCENE_ID, PROGRAM_COPY_PREFIX, type EngineEvent, type EngineSnapshot, type OverlayState } from '../src/studio/engineSpec';

// 시험 끝에 창을 닫아도 바로 끝나지 않게 (남은 프로세스 확인을 마치고 app.exit로 끝낸다)
app.on('window-all-closed', () => undefined);
const out = path.resolve(process.env.TOONA_SMOKE_OUT ?? 'smoke-out');
fs.mkdirSync(out, { recursive: true });

/** 미디어 소스 시험용 소리 파일: 1초짜리 440Hz WAV (16비트 모노 22.05kHz) */
const wavFile = path.join(out, 'tone.wav');
{
  const rate = 22050;
  const n = rate;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), 44 + i * 2);
  fs.writeFileSync(wavFile, buf);
}
const log = (...a: unknown[]) => {
  const line = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  console.log(line);
  fs.appendFileSync(path.join(out, 'log.txt'), line + '\n');
};
const names2 = (fr: Record<string, [string, boolean][]>, k: string) => (fr[k] ?? []).map(([n]) => n.split(':').pop()).join(',');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (ok: boolean, what: string) => {
  log(ok ? 'OK  ' : 'FAIL', what);
  if (!ok) failed = true;
};

const events: EngineEvent[] = [];
function waitFor(pred: (e: EngineEvent) => boolean, ms: number): Promise<EngineEvent | null> {
  const start = events.length;
  return new Promise((resolve) => {
    const t0 = Date.now();
    const iv = setInterval(() => {
      const hit = events.slice(start).find(pred);
      if (hit || Date.now() - t0 > ms) {
        clearInterval(iv);
        resolve(hit ?? null);
      }
    }, 100);
  });
}

/** 창이 있는 화면을 찍어 창 안쪽만 잘라 저장 (네이티브 미리보기 창까지 함께 찍힌다) */
async function captureWindow(win: BrowserWindow, file: string): Promise<string | null> {
  try {
    const b = win.getContentBounds();
    const d = screen.getDisplayMatching(b);
    const k = d.scaleFactor;
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: d.size.width * k, height: d.size.height * k } });
    const src = sources.find((s) => s.display_id === String(d.id)) ?? sources[0];
    if (!src) return null;
    const crop = src.thumbnail.crop({ x: Math.round((b.x - d.bounds.x) * k), y: Math.round((b.y - d.bounds.y) * k), width: Math.round(b.width * k), height: Math.round(b.height * k) });
    fs.writeFileSync(file, crop.toPNG());
    return file;
  } catch (e) {
    log('화면 캡처 실패', String(e));
    return null;
  }
}

/** OBS 기본 선택 테두리 색(초록) 점 세기 */
function countGreen(file: string) {
  const bmp = nativeImage.createFromPath(file).toBitmap(); // BGRA
  let n = 0;
  for (let i = 0; i < bmp.length; i += 4) if (bmp[i + 1] > 150 && bmp[i + 2] < 120 && bmp[i] > 100 && bmp[i] < 200) n++;
  return n;
}

/** 실행 기록에서 바로 볼 수 있게 캡처를 작은 JPEG(base64)로 찍어 둔다 (아티팩트를 못 받는 환경용) */
function dumpImage(file: string | null, name: string) {
  if (!file || !fs.existsSync(file)) return;
  const jpg = nativeImage.createFromPath(file).resize({ width: 640 }).toJPEG(70).toString('base64');
  console.log(`IMG-BEGIN ${name}`);
  for (let i = 0; i < jpg.length; i += 4000) console.log(`IMG ${jpg.slice(i, i + 4000)}`);
  console.log(`IMG-END ${name}`);
}

process.on('uncaughtException', (e) => {
  log('FAIL 예외', String(e?.stack ?? e));
  app.exit(1);
});
// 시험 코드의 오류로 멈춘 채 300초를 기다리지 않게 바로 실패로 끝낸다
process.on('unhandledRejection', (e) => {
  log('FAIL 예외', String((e as Error)?.stack ?? e));
  app.exit(1);
});
setTimeout(() => {
  log('FAIL 시간 초과 (300초)');
  app.exit(1);
}, 300_000);

app.whenReady().then(async () => {
  // 실제 앱과 같은 길: 엔진 전용 프로세스(engine-host.cjs)를 띄워 메시지로 부린다
  const engine = new EngineClient(
    (ev) => {
      events.push(ev);
      if (ev.type !== 'levels' && ev.type !== 'stats') log('event', ev);
    },
    () => ({ osnDirs: [process.env.TOONA_OSN_DIR ?? ''], dataDir: path.join(out, 'obs-data'), videosDir: path.join(out, 'videos'), appVersion: '0.0.0-smoke' }),
    path.join(__dirname, 'engine-host.cjs'),
  );
  // 스트림 키 기억하기: 윈도우 보안 저장소(DPAPI)로 실제 암호화·복호화 (시험용 가짜 키)
  {
    const keyFile = path.join(out, 'stream-key.bin');
    const sk = new StreamKeyStore(() => out);
    check(sk.available(), '스트림 키 암호화 저장 사용 가능');
    check(sk.save('smoke-test-key-0000').ok, '스트림 키 저장');
    check(!fs.readFileSync(keyFile).toString('latin1').includes('smoke-test-key'), '저장 파일에 키가 그대로 없음');
    check(new StreamKeyStore(() => out).load() === 'smoke-test-key-0000', '저장한 키 다시 꺼내기');
    sk.clear();
    check(!sk.status().saved, '스트림 키 지우기');
  }

  const overlay = new OverlayServer(path.resolve('dist'));
  const port = await overlay.start();
  check(port > 0, `위젯 화면 서버 포트 ${port}`);

  const t0 = Date.now();
  engine.start(overlay.base(), { width: 1280, height: 720, fps: 30 });
  await waitFor((e) => e.type === 'status' && e.status.state !== 'starting', 60_000);
  const st = engine.getStatus();
  check(st.state === 'ready', `엔진 켜기 (${Date.now() - t0}ms) ${JSON.stringify(st)}`);
  if (st.state !== 'ready') {
    app.exit(1);
    return;
  }
  log('인코더', st.encoders);

  const data = initialData();
  const overlayState: OverlayState = {
    data: { donations: data.donations, chat: data.chat, crew: data.crew, vote: data.vote },
    widgetSettings: DEFAULT_WIDGET_SETTINGS,
    sources: {
      t1: { kind: 'text', w: 0.7, h: 0.14, options: { text: '투네이션 스튜디오 엔진 시험', fontSize: 72, color: '#ffffff' } },
      g1: { kind: 'toonGoal', w: 0.4, h: 0.1 },
      ac: { kind: 'toonAlert', w: 0.15, h: 0.15 },
      t2: { kind: 'text', w: 0.4, h: 0.2, options: { text: '두 번째 장면', fontSize: 64, color: '#ffffff' } },
    },
  };
  overlay.publish(overlayState);
  const snap: EngineSnapshot = {
    scenes: [
      {
        id: 'smoke',
        sources: [
          { id: 't1', kind: 'text', visible: true, x: 0.15, y: 0.08, w: 0.7, h: 0.14, options: overlayState.sources.t1.options },
          { id: 'g1', kind: 'toonGoal', visible: true, x: 0.05, y: 0.82, w: 0.4, h: 0.1 },
          {
            id: 'img',
            kind: 'image',
            visible: true,
            x: 0.7,
            y: 0.45,
            w: 0.22,
            h: 0.39,
            options: { file: path.resolve('build/icon.png') },
            // 필터: 색 보정(흑백) + 크로마키(꺼 둠)
            filters: [
              { id: 'fc', type: 'colorCorrection', enabled: true, settings: { saturation: -1 } },
              { id: 'fk', type: 'chromaKey', enabled: false, settings: {} },
            ],
          },
          // 다듬기: 90° 회전 + 좌우 뒤집기 + 왼쪽 30% 자르기
          { id: 'img2', kind: 'image', visible: true, x: 0.42, y: 0.4, w: 0.2, h: 0.36, options: { file: path.resolve('build/icon.png') }, xf: { rotation: 90, flipH: true, crop: { l: 0.3, t: 0, r: 0, b: 0 } } },
          // 단색 판(왼쪽 아래)과 미디어(시험용 소리 파일, 반복 재생)
          { id: 'col', kind: 'color', visible: true, x: 0.02, y: 0.55, w: 0.15, h: 0.2, options: { color: '#ff3366' } },
          { id: 'med', kind: 'media', visible: true, x: 0.2, y: 0.55, w: 0.1, h: 0.1, options: { file: wavFile, loop: true, restart: true } },
          // (아래 시험이 앞의 소스를 순서 번호로 찾으므로 새 소스는 뒤에 넣는다)
          { id: 'ac', kind: 'toonAlert', visible: true, x: 0.5, y: 0.24, w: 0.15, h: 0.15 },
          { id: 'dsp', kind: 'display', visible: true, x: 0, y: 0, w: 1, h: 1 },
        ],
      },
      { id: 'second', sources: [{ id: 't2', kind: 'text', visible: true, x: 0.3, y: 0.4, w: 0.4, h: 0.2, options: { text: '두 번째 장면' } }] },
    ],
    programSceneId: 'smoke',
    editSceneId: 'smoke',
    // 전환 효과: 밀어내기 0.4초 (왼쪽으로)
    transition: { type: 'slide', duration: 400, direction: 'left', color: '#000000', stingerFile: '', stingerPoint: 500 },
    selectedSourceId: 'img',
    mixer: [
      { id: 'desktop', kind: 'desktop', volume: 60, muted: false },
      // 추가 채널: 다른 입력 장치(기본 장치), 프로그램 소리(아직 안 고름 → 만들지 않음), 위젯 소리 50%
      // 오디오 고급: 추가 입력은 200ms 빨리 + 3번 트랙
      { id: 'in2', kind: 'input', volume: 70, muted: false, syncMs: -200, tracks: [3] },
      { id: 'app1', kind: 'app', volume: 70, muted: false },
      { id: 'wsnd', kind: 'alert', volume: 50, muted: false },
      // 마이크: 내 스피커로만 듣기 + 250ms 늦게 + 2번 트랙
      { id: 'mic', kind: 'mic', volume: 80, muted: true, monitor: 'monitor', syncMs: 250, tracks: [2], filters: [{ id: 'ns', type: 'noiseSuppress', enabled: true, settings: {} }, { id: 'ng', type: 'noiseGate', enabled: true, settings: {} }, { id: 'cp', type: 'compressor', enabled: true, settings: {} }] },
    ],
  };
  engine.sync(snap);
  check(true, '장면 맞추기 (예외 없음)');

  // 필터가 OBS에 실제로 걸렸는지 (이름·순서·켜짐)
  await sleep(500);
  const fr = await engine.filterReport();
  log('필터', fr);
  const names = (k: string) => (fr[k] ?? []).map(([n]) => n.split(':').pop());
  check(names('smoke/img').join(',') === 'fc,fk' && fr['smoke/img']?.[1]?.[1] === false, '소스 필터 (색 보정 + 꺼진 크로마키)');
  check(names('audio/mic').join(',') === 'ns,ng,cp', '마이크 필터 (잡음 제거·노이즈 게이트·컴프레서)');

  // 새 소스 종류: 단색(칸 크기 그대로) · 미디어(ffmpeg)
  const col = await engine.itemReport('smoke', 'col');
  check(!!col && col.type === 'color_source_v3' && col.size.w === Math.round(0.15 * 1920) && col.size.h === Math.round(0.2 * 1080), `단색 소스 ${JSON.stringify(col?.size)}`);
  const med = await engine.itemReport('smoke', 'med');
  check(!!med && med.type === 'ffmpeg_source', `미디어 소스 ${med?.type}`);
  // 오디오 채널: 추가 입력은 빈 출력 칸(2)에, 고르지 않은 프로그램 소리는 만들지 않음, 위젯 소리 50% → 위젯 브라우저 소스 배율 0.25
  const ar = await engine.audioReport();
  log('오디오', ar);
  check(ar.in2?.type === 'wasapi_input_capture' && ar.in2.channel === 2 && ar.in2.deviceId === 'default', '추가 입력 장치 채널 (OBS 출력 칸 2)');
  check(!ar.app1, '프로그램을 안 고른 프로그램 소리는 만들지 않음');
  const sec = (t?: { sec: number; nsec: number }) => (t ? t.sec * 1000 + t.nsec / 1e6 : NaN);
  check(ar.mic?.monitoring === 1 && sec(ar.mic.sync) === 250 && ar.mic.mixers === 0b11, `마이크 모니터링·싱크·트랙 ${JSON.stringify(ar.mic)}`);
  check(ar.in2?.monitoring === 0 && sec(ar.in2.sync) === -200 && ar.in2.mixers === 0b101, `입력 장치 싱크(-200ms)·트랙 ${JSON.stringify(ar.in2)}`);
  check(ar.desktop?.monitoring === 0 && sec(ar.desktop.sync) === 0 && ar.desktop.mixers === 1, `데스크톱 소리 기본값 ${JSON.stringify(ar.desktop)}`);
  const g = await engine.itemReport('smoke', 'g1');
  check(!!g && Math.abs(g.volume - 0.25) < 0.01, `위젯 소리 크기 ${g?.volume}`);
  log('프로그램 소리 목록', (await engine.listDevices('audio_app')).items.slice(0, 5));

  // 전환 효과
  const tr1 = await engine.transitionReport();
  check(!!tr1 && tr1.obsId === 'slide_transition' && tr1.ms === 400 && tr1.settings.direction === 'left' && tr1.live === 'toona-transition:slide_transition', `전환 효과: 밀어내기 0.4초 ${JSON.stringify(tr1)}`);
  engine.sync({ ...snap, transition: { ...snap.transition!, direction: 'up' } });
  await sleep(200);
  const tr2 = await engine.transitionReport();
  check(!!tr2 && tr2.obsId === 'slide_transition' && tr2.settings.direction === 'up', '같은 종류는 설정만 바꾸기 (방향 위로)');
  engine.sync({ ...snap, transition: { ...snap.transition!, type: 'stinger', stingerFile: '' } });
  await sleep(200);
  const tr3 = await engine.transitionReport();
  check(!!tr3 && tr3.obsId === 'fade_transition', '영상 없는 스팅어는 페이드로');
  engine.sync(snap);

  // 다듬기: 회전·뒤집기·자르기·가운데 기준 위치 (자르기는 원본 크기를 알아야 해서 1초 뒤 다시 맞춘다)
  await sleep(1500);
  const it = await engine.itemReport('smoke', 'img2');
  log('다듬기', it);
  check(!!it && it.rotation === 90 && it.scale.x < 0 && it.scale.y > 0, '회전 90° + 좌우 뒤집기');
  check(!!it && it.alignment === 0 && Math.abs(it.position.x - Math.round(0.52 * 1920)) <= 1 && Math.abs(it.position.y - Math.round(0.58 * 1080)) <= 1, '상자 가운데 기준 위치');
  check(!!it && it.size.w > 0 && it.crop.left === Math.round(0.3 * it.size.w) && it.crop.right === 0, `왼쪽 30% 자르기 (${it?.crop.left}px / 원본 ${it?.size.w}px)`);

  // 미리보기 창 붙이기 (예외만 확인)
  const win = new BrowserWindow({ width: 1280, height: 800, show: true, backgroundColor: '#0e0f12' });
  await win.loadURL('about:blank');
  engine.showDisplay(win, 'main', { x: 0, y: 0, width: 1280, height: 720 }, true);
  check(true, '미리보기 화면 만들기');

  log('위젯 화면이 뜨기를 8초 기다림');
  await sleep(8000);
  const shot = await engine.screenshot(out);
  check(!!shot && fs.existsSync(shot), `방송 화면 캡처 ${shot}`);
  dumpImage(shot, 'shot1');

  // 계정 위젯 페이지: 로그인하면 스튜디오가 그린 알림창 대신 투네이션 페이지(시험에서는 초록 한 장)를 같은 자리에 띄운다
  {
    let size = '';
    const page = http.createServer((q, r) => {
      if (q.url?.startsWith('/size')) size = q.url;
      r.setHeader('content-type', 'text/html');
      r.end('<body style="background:#00ff00 !important"><div style="position:fixed;inset:0;background:#00ff00"></div><script>fetch("/size?" + innerWidth + "x" + innerHeight)</script>');
    });
    await new Promise<void>((ok) => page.listen(0, '127.0.0.1', () => ok()));
    const account = { host: `http://127.0.0.1:${(page.address() as { port: number }).port}`, hash: 'smoke' };
    const marked = { ...snap, scenes: snap.scenes.map((sc) => ({ ...sc, sources: sc.sources.map((x) => (x.id === 'ac' ? { ...x, account: true } : x)) })) };
    engine.sync(withWidgetPages(marked, { toona: account, chear: null }));
    for (let i = 0; i < 40 && !size; i++) await sleep(250);
    await sleep(1000);
    // 칸 288×162 → 최소 800×600에 맞춰 1067×600으로 열고 줄여서 넣는다
    check(size === '/size?1067x600', `알림창 페이지 열림 ${size}`);
    const ac = await engine.itemReport('smoke', 'ac');
    check(!!ac && Math.abs(ac.volume - 0.25) < 0.01, `알림창 페이지도 위젯 소리 크기를 따름 ${ac?.volume}`);
    const acShot = await engine.screenshot(out);
    if (acShot) {
      const img = nativeImage.createFromPath(acShot);
      const { width, height } = img.getSize();
      const at = (x: number, y: number) => [...img.crop({ x: Math.round(x * width), y: Math.round(y * height), width: 1, height: 1 }).toBitmap()];
      const green = (p: number[]) => p[1] > 200 && p[0] < 60 && p[2] < 60;
      check(green(at(0.575, 0.315)) && green(at(0.51, 0.26)) && !green(at(0.49, 0.315)), `알림창 페이지가 소스 칸에 맞게 나옴 ${at(0.575, 0.315)}`);
      dumpImage(acShot, 'alert-page');
    } else check(false, '알림창 페이지 화면 캡처');
    engine.sync(snap);
    page.close();
    page.closeAllConnections();
    await sleep(1500);
  }

  // 미리보기 선택 표시: 엔진은 선택 테두리를 그리지 않는다 (OSN이 색을 못 바꿔 초록으로만 그림 → 화면 위 창이 빨강으로 그림).
  // 선택 있을 때와 없을 때 화면 캡처의 초록(OBS 기본 테두리 색) 점 수가 같아야 한다
  {
    const file = await captureWindow(win, path.join(out, 'preview-selection.png'));
    const g1 = file ? countGreen(file) : -1;
    engine.sync({ ...snap, selectedSourceId: null });
    await sleep(1000);
    const none = await captureWindow(win, path.join(out, 'preview-noselection.png'));
    const g0 = none ? countGreen(none) : -1;
    engine.sync(snap);
    check(file !== null && Math.abs(g1 - g0) < 200, `엔진은 선택 테두리를 그리지 않음 (초록 점 선택 ${g1} / 선택 없음 ${g0})`);
    dumpImage(file, 'preview-selection');
  }

  // 스튜디오 모드 (OBS와 같게): 장면 복제 복사본은 입력을 같이 쓰고 위치만 따로 · T바(불투명도로 겹친 임시 장면) · 검정 화면 · 이전 복사본은 전환 뒤에 지움
  {
    const copyId = `${PROGRAM_COPY_PREFIX}1`;
    const fade = { ...snap.transition!, type: 'fade' as const, duration: 300 };
    const copyScene = { id: copyId, copyOf: 'smoke', sources: snap.scenes[0].sources.map((x) => (x.id === 'img' ? { ...x, x: 0.6 } : x)) };
    const studio: EngineSnapshot = { ...snap, transition: fade, scenes: [...snap.scenes, { id: BLACK_SCENE_ID, sources: [] }, copyScene], programSceneId: copyId, editSceneId: 'second' };
    engine.sync(studio);
    await sleep(1000);
    const s1 = await engine.studioReport();
    check(!!s1 && s1.program === copyId && s1.live === `toona-scene:${copyId}`, `장면 복제: 방송에 복사본 ${JSON.stringify(s1)}`);
    const oi = await engine.itemReport('smoke', 'img');
    const ci = await engine.itemReport(copyId, 'img');
    check(!!oi && !!ci && ci.type === oi.type && ci.size.w === oi.size.w && ci.position.x !== oi.position.x, `복사본은 같은 입력, 위치는 따로 (원래 x ${oi?.position.x} / 복사본 x ${ci?.position.x})`);
    engine.sync({ ...studio, tbar: 0.5 });
    await sleep(800);
    const s2 = await engine.studioReport();
    check(!!s2 && s2.tbar === 0.5 && s2.live.startsWith('toona-tbar:'), `T바 절반: 겹친 장면을 방송 ${JSON.stringify(s2)}`);
    const tshot = await engine.screenshot(out);
    dumpImage(tshot, 'studio-tbar');
    engine.sync({ ...studio, tbar: 0.8 });
    await sleep(300);
    check((await engine.studioReport())?.tbar === 0.8, 'T바 옮기기 (불투명도만 바꾸기)');
    // T바 마치기: 새 방송 장면을 효과 없이 바로 넣고, 복사본은 빠지므로 전환 뒤에 지운다
    const done: EngineSnapshot = { ...studio, scenes: [...snap.scenes, { id: BLACK_SCENE_ID, sources: [] }], programSceneId: 'second' };
    engine.sync(done);
    await sleep(300);
    const s3 = await engine.studioReport();
    check(!!s3 && s3.tbar === null && s3.live === 'toona-scene:second' && s3.retired === 1, `T바 마치기 ${JSON.stringify(s3)}`);
    // 검정 화면으로 페이드
    engine.sync({ ...done, programSceneId: BLACK_SCENE_ID });
    await sleep(2500);
    const s4 = await engine.studioReport();
    check(!!s4 && s4.live === `toona-scene:${BLACK_SCENE_ID}` && s4.retired === 0, `검정 화면 · 이전 복사본 지움 ${JSON.stringify(s4)}`);
    const bshot = await engine.screenshot(out);
    dumpImage(bshot, 'studio-black');
    // T바 취소: 원래 방송(검정)으로 되돌린다
    engine.sync({ ...done, programSceneId: BLACK_SCENE_ID, tbar: 0.3 });
    await sleep(300);
    engine.sync({ ...done, programSceneId: BLACK_SCENE_ID });
    await sleep(300);
    const s5 = await engine.studioReport();
    check(!!s5 && s5.tbar === null && s5.live === `toona-scene:${BLACK_SCENE_ID}`, `T바 취소 ${JSON.stringify(s5)}`);
    engine.sync(snap);
    await sleep(1000);
  }

  // 장면 고치기: 위치 바꾸기·숨기기·순서·삭제
  engine.sync({ ...snap, scenes: [{ ...snap.scenes[0], sources: [snap.scenes[0].sources[2], { ...snap.scenes[0].sources[0], x: 0.2, y: 0.3 }, { ...snap.scenes[0].sources[1], visible: false }] }, snap.scenes[1]], programSceneId: 'second' });
  await sleep(3000);
  const shot2 = await engine.screenshot(out);
  check(!!shot2, `장면 바꾼 뒤 캡처 ${shot2}`);
  dumpImage(shot2, 'shot2');
  engine.sync(snap);

  // 필터 순서 바꾸기 · 하나 빼기
  const img = snap.scenes[0].sources[2];
  engine.sync({
    ...snap,
    scenes: [{ ...snap.scenes[0], sources: snap.scenes[0].sources.map((x) => (x === img ? { ...img, filters: [img.filters![1], img.filters![0]] } : x)) }, snap.scenes[1]],
    mixer: snap.mixer.map((c) => (c.id === 'mic' ? { ...c, filters: c.filters!.slice(1) } : c)),
  });
  await sleep(500);
  const fr2 = await engine.filterReport();
  check(names2(fr2, 'smoke/img') === 'fk,fc' && names2(fr2, 'audio/mic') === 'ng,cp', `필터 순서·삭제 반영 ${JSON.stringify(fr2)}`);
  // 오디오 채널 지우기
  engine.sync({ ...snap, mixer: snap.mixer.filter((c) => c.id !== 'in2') });
  await sleep(300);
  check(!(await engine.audioReport()).in2, '오디오 채널 지우기');
  engine.sync(snap);

  // 장면 안에 장면: inner 장면(단색)을 smoke 장면에 넣는다. inner에 smoke를 다시 넣는 건(돌고 도는 넣기) 건너뛰어야 한다
  const inner: EngineSnapshot['scenes'][number] = { id: 'inner', sources: [{ id: 'ic', kind: 'color' as const, visible: true, x: 0, y: 0, w: 1, h: 1, options: { color: '#22aa55' } }, { id: 'loop', kind: 'scene' as const, visible: true, x: 0, y: 0, w: 0.3, h: 0.3, options: { scene: 'smoke' } }] };
  const nestSnap: EngineSnapshot = { ...snap, scenes: [{ ...snap.scenes[0], sources: [{ id: 'nest', kind: 'scene' as const, visible: true, x: 0.6, y: 0.6, w: 0.35, h: 0.35, options: { scene: 'inner' } }, ...snap.scenes[0].sources] }, inner] };
  engine.sync(nestSnap);
  await sleep(800);
  const nest = await engine.itemReport('smoke', 'nest');
  const loop = await engine.itemReport('inner', 'loop');
  check(!!nest && nest.type === 'scene:inner' && nest.size.w === 1920, `장면 안에 장면 ${JSON.stringify(nest)}`);
  check(!loop, '돌고 도는 장면 넣기는 건너뜀');
  const nestShot = await engine.screenshot(out);
  check(!!nestShot, `장면 안에 장면 캡처 ${nestShot}`);
  engine.sync(snap);
  await sleep(800);
  check(!(await engine.itemReport('smoke', 'nest')) && !(await engine.itemReport('inner', 'ic')), '장면 소스·넣은 장면 정리');

  // 장면 컬렉션 바꾸기: 장면이 통째로 바뀐다 → 방송 장면을 먼저 바꾸고 예전 장면은 정리
  engine.sync({ ...snap, scenes: [{ id: 'col2', sources: [{ id: 'c2', kind: 'color', visible: true, x: 0, y: 0, w: 0.5, h: 0.5, options: { color: '#3366ff' } }] }], programSceneId: 'col2', editSceneId: 'col2', selectedSourceId: null });
  await sleep(800);
  const c2 = await engine.itemReport('col2', 'c2');
  const old = await engine.itemReport('smoke', 'img');
  check(!!c2 && c2.type === 'color_source_v3' && !old, `장면 컬렉션 바꾸기 (새 장면 ${c2?.type}, 예전 장면 정리 ${!old})`);
  engine.sync(snap);
  await sleep(800);
  check(!!(await engine.itemReport('smoke', 'img')) && !(await engine.itemReport('col2', 'c2')), '원래 컬렉션으로 돌아오기');

  for (const k of ['display', 'webcam', 'window', 'audio_in', 'audio_out'] as const) log('장치', k, (await engine.listDevices(k)).items.slice(0, 5));

  // 녹화 5초
  const recOpts = { encoder: 'x264' as const, format: 'mp4' as const, quality: 'high' as const, folder: out, splitMinutes: 0, replaySeconds: 10, trackSplit: false };
  const r = await engine.startRecording(recOpts);
  check(r.ok, `녹화 시작 ${JSON.stringify(r)}`);
  const live = await waitFor((e) => e.type === 'recording' && (e.state === 'live' || e.state === 'off'), 15_000);
  check(!!live && live.type === 'recording' && live.state === 'live', '녹화 시작 신호');
  await sleep(5000);
  engine.stopRecording();
  const done = await waitFor((e) => e.type === 'recording' && e.state === 'off', 20_000);
  const file = done && done.type === 'recording' ? done.file : undefined;
  const size = file && fs.existsSync(file) ? fs.statSync(file).size : 0;
  check(size > 20_000, `녹화 파일 ${file} (${size} bytes)`);
  if (file && size && path.dirname(file) !== out) fs.copyFileSync(file, path.join(out, 'recording.mp4'));

  // 트랙 나누기 녹화 (MKV, 트랙 1·2·3): 고급 녹화로 파일이 생겨야 한다
  const tr = await engine.startRecording({ ...recOpts, format: 'mkv', trackSplit: true });
  check(tr.ok, `트랙 나누기 녹화 시작 ${JSON.stringify(tr)}`);
  const trLive = await waitFor((e) => e.type === 'recording' && (e.state === 'live' || e.state === 'off'), 15_000);
  check(!!trLive && trLive.type === 'recording' && trLive.state === 'live', `트랙 나누기 녹화 시작 신호 ${JSON.stringify(trLive)}`);
  await sleep(4000);
  engine.stopRecording();
  const trDone = await waitFor((e) => e.type === 'recording' && e.state === 'off', 20_000);
  const tfile = trDone && trDone.type === 'recording' ? trDone.file : undefined;
  const tsize = tfile && fs.existsSync(tfile) ? fs.statSync(tfile).size : 0;
  check(tsize > 20_000, `트랙 나누기 녹화 파일 ${tfile} (${tsize} bytes) ${trDone && trDone.type === 'recording' && trDone.error ? trDone.error : ''}`);

  // 리플레이 버퍼: 켜고 6초 뒤 저장 → 파일이 생겨야 한다
  const rb = await engine.startReplay(recOpts);
  check(rb.ok, `리플레이 버퍼 켜기 ${JSON.stringify(rb)}`);
  const rbLive = await waitFor((e) => e.type === 'replay' && (e.state === 'live' || e.state === 'off'), 15_000);
  check(!!rbLive && rbLive.type === 'replay' && rbLive.state === 'live', `리플레이 버퍼 시작 신호 ${JSON.stringify(rbLive)}`);
  await sleep(6000);
  const sv = await engine.saveReplay();
  check(sv.ok, `리플레이 저장 호출 ${JSON.stringify(sv)}`);
  const saved = await waitFor((e) => e.type === 'replay' && (!!e.file || !!e.error), 20_000);
  const rfile = saved && saved.type === 'replay' ? saved.file : undefined;
  const rsize = rfile && fs.existsSync(rfile) ? fs.statSync(rfile).size : 0;
  check(rsize > 20_000, `리플레이 파일 ${rfile} (${rsize} bytes) ${saved && saved.type === 'replay' && saved.error ? saved.error : ''}`);
  engine.stopReplay();
  const rbOff = await waitFor((e) => e.type === 'replay' && e.state === 'off', 20_000);
  check(!!rbOff, '리플레이 버퍼 끄기');

  // 가상 카메라: 서버에 장치 설치까지 해 보고 켜고 끈다 (설치가 막히면 오류 문구만 기록)
  const vc = await engine.startVirtualCam();
  log(vc.ok ? 'OK  ' : 'INFO', `가상 카메라 켜기 ${JSON.stringify(vc)}`);
  if (vc.ok) {
    await sleep(2000);
    engine.stopVirtualCam();
    const vcOff = await waitFor((e) => e.type === 'vcam' && e.state === 'off', 10_000);
    check(!!vcOff, '가상 카메라 끄기');
  }

  // 없는 서버로 송출: 오류로 끝나야 한다
  const s = await engine.startStream({ server: 'rtmp://127.0.0.1:1/live', key: 'smoke-test', encoder: 'auto', bitrate: 2500 });
  check(s.ok, `송출 시작 호출 ${JSON.stringify(s)}`);
  const end = await waitFor((e) => e.type === 'stream' && e.state === 'off', 40_000);
  check(!!end && end.type === 'stream' && !!end.error, `송출 실패 처리: ${end && end.type === 'stream' ? end.error : '신호 없음'}`);

  // 연결 실패로 끝난 송출은 deactivate 신호 없이 끝난다 → 엔진이 3초 뒤 직접 정리해야 해상도·세로 화면을 바꿀 수 있다
  await sleep(4000);
  // 가로/세로 모드: 세로 화면을 만들면 소스마다 세로 화면 항목이 생긴다 (세로 전용은 가로에서 숨김, 가로 전용은 세로에 없음)
  engine.setVideo({ width: 1280, height: 720, fps: 30, vertical: { width: 720, height: 1280 } });
  const dualSnap: EngineSnapshot = {
    ...snap,
    scenes: snap.scenes.map((sc) =>
      sc.id !== 'smoke'
        ? sc
        : {
            ...sc,
            sources: [
              { id: 'vonly', kind: 'color' as const, visible: true, x: 0, y: 0, w: 0.2, h: 0.2, options: { color: '#00ccff' }, display: 'vertical' as const, v: { x: 0.1, y: 0.1, w: 0.8, h: 0.3 } },
              ...sc.sources.map((x) => ({ ...x, display: x.id === 'col' ? ('horizontal' as const) : ('both' as const), v: { x: 0, y: 0.5, w: 1, h: 0.5 } })),
            ],
          },
    ),
  };
  engine.sync(dualSnap);
  await sleep(1200);
  const vo = await engine.itemReport('smoke', 'vonly');
  check(!!vo && vo.visible === false && !!vo.vertical?.visible && vo.vertical.bounds.x === 864 && vo.vertical.bounds.y === 576, `세로 전용 소스: 가로 숨김·세로 위치 ${JSON.stringify(vo?.vertical)}`);
  const ho = await engine.itemReport('smoke', 'col');
  check(!!ho && ho.visible && !ho.vertical, '가로 전용 소스는 세로 화면에 없음');
  const bo = await engine.itemReport('smoke', 'img');
  check(!!bo?.vertical && bo.vertical.position.x === 540 && bo.vertical.position.y === 1440, `두 화면 소스의 세로 위치 ${JSON.stringify(bo?.vertical)}`);
  const vshot = await engine.screenshot(out, true);
  check(!!vshot, `세로 화면 캡처 ${vshot}`);
  engine.showDisplay(win, 'vertical', { x: 0, y: 0, width: 360, height: 640 }, true);
  await sleep(500);
  engine.hideDisplay('vertical');

  // 함께 송출: 기본(가로) + 세로 대상 + 가로 대상. 없는 서버라 대상마다 실패 신호가 따로 와야 한다
  const ev0 = events.length;
  const ds = await engine.startStream({
    server: 'rtmp://127.0.0.1:1/live',
    key: 'smoke-test',
    encoder: 'auto',
    bitrate: 2500,
    targets: [
      { id: 'tv', name: '세로', server: 'rtmp://127.0.0.1:1/v', key: 'smoke-test-v', canvas: 'vertical' },
      { id: 'th', name: '가로2', server: 'rtmp://127.0.0.1:1/h', key: 'smoke-test-h', canvas: 'horizontal' },
    ],
  });
  check(ds.ok, `함께 송출 시작 호출 ${JSON.stringify(ds)}`);
  const offOf = (id: string) => events.slice(ev0).find((e) => e.type === 'target' && e.id === id && e.state === 'off');
  for (let i = 0; i < 90 && !(offOf('tv') && offOf('th') && events.slice(ev0).some((e) => e.type === 'stream' && e.state === 'off')); i++) await sleep(500);
  const tv = offOf('tv');
  const th = offOf('th');
  check(!!tv && tv.type === 'target' && !!tv.error, `세로 대상 실패 처리: ${tv && tv.type === 'target' ? tv.error : '신호 없음'}`);
  check(!!th && th.type === 'target' && !!th.error, `가로 대상 실패 처리: ${th && th.type === 'target' ? th.error : '신호 없음'}`);
  check(events.slice(ev0).some((e) => e.type === 'target' && e.id === 'tv' && e.state === 'starting'), '세로 대상 연결 시도');
  // 기본 송출이 실패해도 함께 송출은 계속하고, 모두 끊긴 뒤에야 방송이 끝난다 (프리즘 라이브와 같음)
  {
    const evs = events.slice(ev0);
    const mainOff = evs.findIndex((e) => e.type === 'target' && e.id === 'main' && e.state === 'off');
    const streamOff = evs.findIndex((e) => e.type === 'stream' && e.state === 'off');
    const lastTargetOff = Math.max(evs.indexOf(tv!), evs.indexOf(th!));
    check(mainOff >= 0 && !!(evs[mainOff] as { error?: string }).error, '기본 송출 실패도 대상처럼 알림');
    check(streamOff > lastTargetOff && streamOff > mainOff, `모두 끊긴 뒤에 방송 끝 (기본 ${mainOff} · 대상 ${lastTargetOff} · 끝 ${streamOff})`);
  }
  await sleep(4000);
  // 세로 화면 없애기: 세로 항목이 모두 빠진다
  engine.setVideo({ width: 1280, height: 720, fps: 30 });
  await sleep(800);
  const bo2 = await engine.itemReport('smoke', 'img');
  check(!!bo2 && !bo2.vertical, '세로 화면 끄면 세로 항목 정리');
  engine.sync(snap);
  await sleep(500);

  // 다중 송출 (실제로 나가기): 엔진에 딸린 ffmpeg.exe를 이 PC의 받는 서버(RTMP·SRT)로 띄우고
  // 기본 송출 + 가로 대상(압축 같이 씀, 기본 송출과 같이 멈춤) + SRT 대상(따로 압축)을 보낸 뒤 하나씩 멈춰 본다
  {
    const ffmpeg = path.join(process.env.TOONA_OSN_DIR ?? '', 'ffmpeg.exe');
    if (!fs.existsSync(ffmpeg)) log('INFO', `다중 송출 실제 시험 건너뜀: ${ffmpeg} 없음`);
    else {
      const listeners: ReturnType<typeof spawn>[] = [];
      const listen = (url: string, name: string) => {
        const p = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...(url.startsWith('rtmp') ? ['-listen', '1'] : []), '-i', url, '-c', 'copy', '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'] });
        p.stderr?.on('data', (d) => log('INFO', `[받는 서버 ${name}] ${String(d).trim().slice(0, 200)}`));
        listeners.push(p);
        return p;
      };
      listen('rtmp://127.0.0.1:19350/live/smoke-main', '기본');
      listen('rtmp://127.0.0.1:19351/live/smoke-h', '가로');
      listen('srt://127.0.0.1:19352?mode=listener', 'SRT');
      await sleep(1500);
      const ev1 = events.length;
      const stateOf = (id: string) => [...events.slice(ev1)].reverse().find((e) => e.type === 'target' && e.id === id) as Extract<EngineEvent, { type: 'target' }> | undefined;
      const waitState = async (id: string, state: string, ms: number) => {
        for (let i = 0; i < ms / 250 && stateOf(id)?.state !== state; i++) await sleep(250);
        return stateOf(id);
      };
      const enc = { encoder: 'x264' as const, bitrate: 2500 };
      const tH = { id: 'mh', name: '가로', server: 'rtmp://127.0.0.1:19351/live', key: 'smoke-h', canvas: 'horizontal' as const, syncStop: true, video: null };
      const tS = { id: 'ms', name: 'SRT', protocol: 'srt' as const, server: 'srt://127.0.0.1:19352', key: '', canvas: 'horizontal' as const, syncStop: false, video: { encoder: 'x264' as const, bitrate: 1000 }, audioBitrate: 128 };
      const r = await engine.startStream({ server: 'rtmp://127.0.0.1:19350/live', key: 'smoke-main', ...enc, targets: [tH, tS] });
      check(r.ok, `다중 송출 시작 호출 ${JSON.stringify(r)}`);
      const m = await waitState('main', 'live', 20_000);
      check(m?.state === 'live', `기본 송출 나감 (${m?.state} ${m?.error ?? ''})`);
      const h = await waitState('mh', 'live', 20_000);
      check(h?.state === 'live' && h.shared === true, `가로 대상: 기본 송출 압축을 같이 써서 나감 (${h?.state} shared=${h?.shared} ${h?.error ?? ''})`);
      const sr = await waitState('ms', 'live', 20_000);
      check(sr?.state === 'live' && sr.shared === false, `SRT 대상: 따로 압축해서 나감 (${sr?.state} shared=${sr?.shared} ${sr?.error ?? ''})`);
      await sleep(4000);
      const st = [...events].reverse().find((e) => e.type === 'stats');
      const outs = st?.type === 'stats' ? (st.stats.outputs ?? []) : [];
      log('INFO', `출력별 수치 ${JSON.stringify(outs)}`);
      check(['main', 'mh', 'ms'].every((id) => (outs.find((o) => o.id === id)?.total ?? 0) > 0), '세 곳 모두 프레임을 보냄');
      // 가로 대상만 멈춤: 나머지는 계속
      engine.stopTargets(['mh']);
      const hOff = await waitState('mh', 'off', 15_000);
      check(hOff?.state === 'off' && !hOff.error, '가로 대상만 멈춤 (오류 없이)');
      await sleep(1500);
      check(stateOf('main')?.state === 'live' && stateOf('ms')?.state === 'live', '가로 대상을 멈춰도 기본 송출·SRT는 계속 (압축을 같이 써도 기본 송출 인코더가 살아 있음)');
      // 가로 대상 다시 시작 (기본 송출이 나가는 중 → 다시 압축 같이 씀)
      listen('rtmp://127.0.0.1:19351/live/smoke-h', '가로 2');
      await sleep(1500);
      const r2 = await engine.startTargets({ targets: [tH], ...enc });
      check(r2.ok, `대상만 다시 시작 호출 ${JSON.stringify(r2)}`);
      const h2 = await waitState('mh', 'live', 20_000);
      check(h2?.state === 'live' && h2.shared === true, `가로 대상 다시 나감 (shared=${h2?.shared})`);
      await sleep(2000);
      // 기본 송출만 멈춤: '같이 멈춤'인 가로 대상도 멈추고, SRT는 계속 → 방송은 계속
      engine.stopMain();
      const mOff = await waitState('main', 'off', 15_000);
      check(mOff?.state === 'off' && !mOff.error, '기본 송출만 멈춤 (오류 없이)');
      const h3 = await waitState('mh', 'off', 15_000);
      check(h3?.state === 'off', '기본 송출이 멈추면 같이 멈춤 대상도 멈춤');
      await sleep(1500);
      check(stateOf('ms')?.state === 'live' && !events.slice(ev1).some((e) => e.type === 'stream' && e.state === 'off'), 'SRT 대상은 계속 나가고 방송도 계속');
      // [방송 종료]: 모두 멈춤, 오류 없이 끝
      engine.stopStream();
      const end2 = await waitFor((e) => e.type === 'stream' && e.state === 'off', 20_000);
      check(!!end2 && end2.type === 'stream' && !end2.error, `모두 멈춤 → 방송 끝 ${end2 && end2.type === 'stream' ? (end2.error ?? '') : '신호 없음'}`);
      for (const p of listeners) p.kill();
      await sleep(4000);
    }
  }

  // 장면을 바꾸고 미리보기를 숨겼다가(메뉴가 뜰 때처럼) 다시 보이기: 멈추지 않아야 한다
  engine.hideDisplay('main');
  engine.showDisplay(win, 'main', { x: 0, y: 0, width: 1280, height: 720 }, false);
  engine.hideDisplay('main');
  engine.showDisplay(win, 'main', { x: 0, y: 0, width: 1280, height: 720 }, true);
  // 프로젝터 화면 (장면 하나 / 방송 화면): 만들고 지워도 엔진이 멈추지 않아야 한다
  engine.showDisplay(win, 'proj-1', { x: 0, y: 0, width: 640, height: 360 }, true, 'smoke');
  engine.showDisplay(win, 'proj-2', { x: 0, y: 0, width: 640, height: 360 }, true);
  await sleep(500);
  engine.hideDisplay('proj-1');
  engine.hideDisplay('proj-2');
  const back = await engine.listDevices('display');
  check(back.items.length > 0, '미리보기 숨기기·보이기·프로젝터 뒤에도 엔진 응답');

  // 통계: 끊김 원인(그리기·압축)과 출력별 수치가 같이 온다
  const statEv = [...events].reverse().find((e) => e.type === 'stats');
  check(!!statEv && statEv.type === 'stats' && typeof statEv.stats.renderTotal === 'number' && typeof statEv.stats.encodeTotal === 'number' && (statEv.stats.diskMb ?? 0) > 0, `통계 자세히(디스크 남은 공간 포함) ${statEv && statEv.type === 'stats' ? JSON.stringify(statEv.stats) : '없음'}`);

  // 자동 최적화: 엔진이 이 PC에서 재 보고(못 하면 추정) 추천값을 돌려준다
  const ev1 = events.length;
  const tOpt = Date.now();
  const opt = await engine.optimize({ current: { width: 1280, height: 720, fps: 30, bitrate: 2500, encoder: 'auto' }, vertical: null, targets: 0 });
  check(opt.ok && opt.width > 0 && opt.bitrate > 0, `자동 최적화 (${Math.round((Date.now() - tOpt) / 1000)}초) ${JSON.stringify(opt)}`);
  const phases = [...new Set(events.slice(ev1).flatMap((e) => (e.type === 'optimize' ? [e.phase] : [])))];
  log('자동 최적화 단계', phases.join(' → ') || '(신호 없음)');

  const t1 = Date.now();
  await engine.shutdown();
  check(Date.now() - t1 < 4000, `엔진 끄기 (${Date.now() - t1}ms)`);
  overlay.stop();
  // 엔진을 끈 뒤 미리보기가 붙어 있던 창을 닫아도 멈추지 않아야 한다 (예전엔 여기서 프로그램이 멈춰 남았다)
  const tc = Date.now();
  win.destroy();
  check(Date.now() - tc < 2000, `엔진 끈 뒤 창 닫기 (${Date.now() - tc}ms)`);
  if (process.platform === 'win32') await checkLeftovers();
  log(failed ? '결과: 실패' : '결과: 모두 통과');
  app.exit(failed ? 1 : 0);
});

// ---------------------------------------------------------------- 끈 뒤 남는 프로세스

const powershell = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const runPs = (script: string, timeout = 60_000) =>
  new Promise<string>((resolve) => {
    execFile(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodePs(script)], { windowsHide: true, timeout }, (_e, stdout) => resolve(String(stdout ?? '')));
  });
/** 폴더 안의 실행 파일로 도는 프로세스 이름 목록 */
const procsIn = async (dir: string) =>
  (await runPs(`$d = '${dir.replace(/'/g, "''").replace(/\\?$/, '\\')}'; Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($d, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { [IO.Path]::GetFileName($_.ExecutablePath) + ':' + $_.ProcessId }`))
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);

async function checkLeftovers() {
  // 1) 엔진을 끈 뒤 엔진 폴더의 프로세스(obs64.exe·브라우저 소스·오류 수집 등)가 10초 안에 모두 끝나야 한다
  const osnDir = process.env.TOONA_OSN_DIR;
  if (osnDir) {
    let rest: string[] = [];
    for (let i = 0; i < 20; i++) {
      rest = await procsIn(osnDir);
      if (!rest.length) break;
      await sleep(500);
    }
    check(rest.length === 0, `엔진 끈 뒤 남은 엔진 프로세스 없음 ${rest.length ? rest.join(' ') : ''}`);
  }
  // 2) 끄기 정리 도우미: 설치 폴더(시험용 폴더)에 켜 둔 프로그램을 끝내고, 끄기 뒤에 켠 것은 두는지
  const fake = path.join(out, 'fake-install');
  fs.mkdirSync(fake, { recursive: true });
  const ping = path.join(fake, 'ping.exe');
  fs.copyFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'PING.EXE'), ping);
  const old = spawn(ping, ['-n', '120', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
  const oldExit = new Promise<void>((r) => old.once('exit', () => r()));
  // 이미 끝난 프로세스 번호를 "메인 프로세스"로 준다 (기다릴 것 없음)
  const gone = spawn(powershell, ['-NoProfile', '-Command', 'exit 0'], { stdio: 'ignore', windowsHide: true });
  await new Promise<void>((r) => gone.once('exit', () => r()));
  await sleep(1500);
  const t0 = Date.now();
  const helper = runPs(cleanupScript({ pid: gone.pid ?? 1, installDir: fake, logDir: out, waitMainSec: 1, graceSec: 3 }));
  // 도우미가 시작한 뒤에 켠 프로세스는 남아야 한다
  await sleep(500);
  const fresh = spawn(ping, ['-n', '30', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
  await helper;
  const killed = await Promise.race([oldExit.then(() => true), sleep(3000).then(() => false)]);
  check(killed, `끄기 정리 도우미가 남은 프로세스를 끝냄 (${Date.now() - t0}ms)`);
  check(fresh.exitCode === null, '끄기 정리 도우미는 끄기 뒤에 켠 프로세스는 두기');
  fresh.kill();
  const logFile = fs.readdirSync(out).find((f) => /^studio-.*\.log$/.test(f));
  if (logFile) log('정리 도우미 기록:', fs.readFileSync(path.join(out, logFile), 'utf8').trim().replace(/\r?\n/g, ' | '));
}
