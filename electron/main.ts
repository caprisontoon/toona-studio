// 투네이션 스튜디오(Electron) 메인 프로세스.
// 창 하나(편집기)를 띄우고, 설치형 전용 기능을 맡는다:
// 창 버튼·위치 기억, 투네이션 서버 로그인·실시간 연결(리모컨에서 가져옴), 자동 업데이트, 방송 중 닫기 확인.
// 방송 엔진(OBS, obs-studio-node)은 엔진 전용 프로세스에서 돌고 여기서 부린다 (electron/engineClient.ts, docs/studio/방송엔진-OBS.md).
import { BrowserWindow, app, crashReporter, dialog, globalShortcut, ipcMain, screen, session, shell, type IpcMainEvent, type Rectangle } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { ToonationFeed } from './toonation';
import { ToonaServer } from './toonaServer';
import { ChatHub } from './chat';
import { setupUpdater } from './updater';
import { EngineClient } from './engineClient';
import { OverlayServer } from './overlay';
import { StreamKeyStore } from './streamKey';
import { appLog, initAppLog, logDir } from './appLog';
import { Projectors, listMonitors, type ProjectorTarget } from './projector';
import { SelectionOverlays, cleanPayload, type OverlayName } from './selectionOverlay';
import type { DeviceKind, DisplayRect, EngineSnapshot, OptimizeRequest, RecordOptions, StreamStart, VideoConfig } from '../src/studio/engineSpec';

const DEV_URL = process.env.VITE_DEV_SERVER_URL;

// ---------------------------------------------------------------- 오류 기록·꺼짐 대비
// 프로그램이 꺼지거나 화면이 멈춘 이유를 <사용자 데이터>/logs에 남긴다 (설정 › 프로그램 정보 › [오류 기록 폴더 열기]).
// 프로그램 자체가 갑자기 꺼지는 경우를 위해 덤프 파일도 이 PC에만 남긴다 (어디에도 보내지 않음).
crashReporter.start({ uploadToServer: false });
initAppLog(path.join(app.getPath('userData'), 'logs'));
appLog('info', `시작: 투네이션 스튜디오 ${app.getVersion()} · Electron ${process.versions.electron} · ${process.platform} ${process.getSystemVersion()}`);
// 메인 프로세스에서 잡지 못한 오류: 기록하고 계속 돈다 (기본 동작은 오류 상자를 띄움)
process.on('uncaughtException', (err) => appLog('error', '메인 프로세스 오류:', err));
process.on('unhandledRejection', (err) => appLog('warn', '처리하지 않은 Promise 오류:', err));
app.on('child-process-gone', (_e, d) => appLog(d.reason === 'clean-exit' ? 'info' : 'error', `보조 프로세스 종료: ${d.type}${d.name ? ` (${d.name})` : ''} · ${d.reason} · 코드 ${d.exitCode}`));
/** 화면(렌더러)이 죽은 시각들: 5분 안에 3번까지만 자동으로 다시 불러온다 */
let rendererCrashes: number[] = [];
/** 처음 1440×860, 최소 1200×720 (스트림랩스 데스크톱과 비슷한 편집기 크기) */
const MAIN_SIZE = { width: 1440, height: 860 };
const MAIN_MIN = { width: 1200, height: 720 };

interface SavedState {
  main?: Rectangle;
  maximized?: boolean;
}

const statePath = () => path.join(app.getPath('userData'), 'window-state.json');
function readState(): SavedState {
  try {
    return JSON.parse(fs.readFileSync(statePath(), 'utf8')) as SavedState;
  } catch {
    return {};
  }
}
let state: SavedState = {};
let saveTimer: NodeJS.Timeout | undefined;
function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.writeFileSync(statePath(), JSON.stringify(state, null, 2));
    } catch {
      /* 저장 실패는 무시 (다음 저장 때 재시도) */
    }
  }, 300);
}

let main: BrowserWindow | null = null;
/** 화면이 알려 주는 방송 상태: 방송 중이면 창을 바로 닫지 않고 확인을 묻는다 */
let live = false;
/** 확인 모달에서 [방송 종료하고 닫기]를 누른 뒤 */
let forceClose = false;

const preload = path.join(__dirname, 'preload.cjs');

function load(win: BrowserWindow, hash = '') {
  if (DEV_URL) void win.loadURL(`${DEV_URL}${hash ? `#${hash}` : ''}`);
  else void win.loadFile(path.join(__dirname, '../dist/index.html'), hash ? { hash } : undefined);
}

function guardNavigation(win: BrowserWindow) {
  // 외부 링크는 앱 안이 아니라 기본 브라우저로 연다
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    const allowed = DEV_URL ? url.startsWith(DEV_URL) : url.startsWith('file://');
    if (!allowed) {
      e.preventDefault();
      if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    }
  });
}

const webPreferences = { preload, contextIsolation: true, nodeIntegration: false, sandbox: true };

/** 저장한 위치가 지금 연결된 모니터 안에 있을 때만 쓴다 (모니터를 뺐으면 기본 위치) */
function visibleOnSomeDisplay(b: Rectangle) {
  return screen.getAllDisplays().some(({ workArea: a }) => b.x < a.x + a.width - 40 && b.x + b.width > a.x + 40 && b.y >= a.y - 8 && b.y < a.y + a.height - 40);
}

function rememberMain() {
  if (!main) return;
  const maximized = main.isMaximized();
  state = { ...state, maximized, ...(!maximized && !main.isMinimized() ? { main: main.getBounds() } : {}) };
  saveState();
}

function createMain() {
  const saved = state.main;
  main = new BrowserWindow({
    ...(saved && visibleOnSomeDisplay(saved) ? saved : MAIN_SIZE),
    minWidth: MAIN_MIN.width,
    minHeight: MAIN_MIN.height,
    frame: false,
    show: false,
    title: '투네이션 스튜디오',
    backgroundColor: '#0e0f12',
    webPreferences,
  });
  if (state.maximized) main.maximize();
  guardNavigation(main);
  load(main);
  main.once('ready-to-show', () => main?.show());
  for (const ev of ['moved', 'resized', 'maximize', 'unmaximize'] as const) main.on(ev as 'moved', rememberMain);
  main.on('maximize', () => main?.webContents.send('window:maximized', true));
  main.on('unmaximize', () => main?.webContents.send('window:maximized', false));
  main.on('close', (e) => {
    rememberMain();
    // 방송 중이면 바로 닫지 않고 화면에 확인 모달을 띄운다
    if (live && !forceClose) {
      e.preventDefault();
      main?.webContents.send('app:confirmClose');
    }
  });
  // 화면이 죽으면(메모리 부족·오류) 빈 창으로 두지 않고 다시 불러온다. 방송 엔진은 따로 돌아서 송출은 계속된다
  main.webContents.on('render-process-gone', (_e, d) => {
    appLog('error', `화면 프로세스 종료: ${d.reason} · 코드 ${d.exitCode}`);
    if (d.reason === 'clean-exit' || !main || main.isDestroyed()) return;
    const now = Date.now();
    rendererCrashes = [...rendererCrashes.filter((t) => now - t < 5 * 60_000), now];
    if (rendererCrashes.length <= 3) setTimeout(() => main && !main.isDestroyed() && load(main), 500);
    else
      void dialog.showMessageBox(main, {
        type: 'error',
        title: '투네이션 스튜디오',
        message: '화면에 문제가 반복돼서 다시 불러오지 못했어요.',
        detail: '프로그램을 다시 켜 주세요. 설정 › 프로그램 정보 › [오류 기록 폴더 열기]의 파일을 보내 주시면 원인을 찾는 데 도움이 돼요.',
      });
  });
  main.on('unresponsive', () => appLog('warn', '화면이 응답하지 않음'));
  main.on('responsive', () => appLog('info', '화면이 다시 응답함'));
  main.on('closed', () => {
    main = null;
    projectors?.closeAll();
    app.quit();
  });
}

function showMain() {
  if (!main) return;
  if (main.isMinimized()) main.restore();
  main.show();
  main.focus();
}

// ---------------------------------------------------------------- IPC

const senderWindow = (e: IpcMainEvent) => BrowserWindow.fromWebContents(e.sender);

ipcMain.on('window:minimize', (e) => senderWindow(e)?.minimize());
ipcMain.on('window:toggleMaximize', (e) => {
  const w = senderWindow(e);
  if (w) w.isMaximized() ? w.unmaximize() : w.maximize();
});
ipcMain.on('window:close', (e) => senderWindow(e)?.close());
ipcMain.handle('window:isMaximized', (e) => BrowserWindow.fromWebContents(e.sender)?.isMaximized() ?? false);

// 방송 상태 (화면 → 메인): 방송 중 닫기 확인에 쓴다
ipcMain.on('app:setLive', (_e, on: boolean) => {
  live = on;
});
ipcMain.on('app:closeNow', () => {
  forceClose = true;
  main?.close();
});

// 투네이션 실시간 후원 수신 (알림창 웹소켓). 받은 원본 메시지 20개는 필드 확인(진단)용으로 보관한다.
const rawMessages: unknown[] = [];
const toonation = new ToonationFeed(
  (status) => main?.webContents.send('toonation:status', status),
  (donation) => main?.webContents.send('toonation:donation', donation),
  (raw) => {
    rawMessages.unshift(raw);
    rawMessages.length = Math.min(rawMessages.length, 20);
  },
);
ipcMain.handle('toonation:connect', (_e, input: string) => toonation.connect(input));
ipcMain.handle('toonation:disconnect', () => toonation.disconnect());
ipcMain.handle('toonation:rawMessages', () => rawMessages);

// 투네이션 서버(개발 서버) 로그인·통신 (리모컨과 같은 코드: electron/toonaServer.ts)
let server: ToonaServer | null = null;
const srv = () => (server ??= new ToonaServer((ev) => main?.webContents.send('server:event', ev)));
ipcMain.handle('server:info', () => srv().info());
ipcMain.handle('server:configure', (_e, host: string, wsBase: string, apiHost?: string) => srv().configure(host, wsBase, apiHost));
ipcMain.handle('server:call', (_e, c: Parameters<ToonaServer['call']>[0]) => srv().call(c, main));
ipcMain.handle('server:fetchText', (_e, url: string) => srv().fetchText(url));
ipcMain.handle('server:loginWeb', () => srv().loginWithWeb(main));
ipcMain.handle('server:refreshChannels', () => srv().refreshChannels());
ipcMain.handle('server:loginController', (_e, url: string) => srv().loginWithController(url));
ipcMain.handle('server:logout', () => srv().logout());
ipcMain.handle('server:connect', () => srv().connect());
ipcMain.handle('server:disconnect', () => srv().disconnect());
ipcMain.handle('server:fetch', (_e, what: Parameters<ToonaServer['fetch']>[0]) => srv().fetch(what));
ipcMain.handle('server:command', (_e, c: Parameters<ToonaServer['command']>[0]) => srv().command(c));
ipcMain.handle('server:exportLog', () => srv().exportLog(main));

const chat = new ChatHub(
  (msg) => main?.webContents.send('server:event', { type: 'chat', msg }),
  (status) => main?.webContents.send('server:event', { type: 'chatStatus', status }),
  (text) => console.warn(text),
);
ipcMain.handle('server:chatStart', (_e, channels: { twitch?: string; chzzk?: string }) => chat.start(channels));
ipcMain.handle('server:chatStop', () => chat.stop());

ipcMain.handle('app:info', () => ({ version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, platform: process.platform, packaged: app.isPackaged }));
ipcMain.on('app:openExternal', (_e, url: string) => {
  if (/^https?:\/\//.test(url)) void shell.openExternal(url);
});
ipcMain.on('app:quit', () => app.quit());
// 화면 쪽 오류 기록 (React 오류·잡지 못한 오류)
ipcMain.on('app:log', (_e, level: 'info' | 'warn' | 'error', text: string) => {
  if (typeof text === 'string') appLog(level === 'error' || level === 'warn' ? level : 'info', '[화면]', text.slice(0, 4000));
});
ipcMain.on('app:openLogs', () => void shell.openPath(logDir()));
ipcMain.on('app:reload', () => main && load(main));

// ---------------------------------------------------------------- 방송 엔진 (OBS)

const overlay = new OverlayServer(path.join(__dirname, '../dist'));
const engine = new EngineClient(
  (ev) => main?.webContents.send('engine:event', ev),
  () => ({
    osnDirs: [process.env.TOONA_OSN_DIR ?? '', app.isPackaged ? path.join(process.resourcesPath, 'obs-studio-node') : '', path.join(app.getAppPath(), 'vendor', 'obs-studio-node')],
    dataDir: path.join(app.getPath('userData'), 'obs'),
    videosDir: path.join(app.getPath('videos'), '투네이션 스튜디오'),
    appVersion: app.getVersion(),
  }),
  path.join(__dirname, 'engine-host.cjs'),
);
let videoConfig: VideoConfig = { width: 1280, height: 720, fps: 30 };

async function startEngine() {
  try {
    await overlay.start();
  } catch (e) {
    console.warn('[overlay] 서버를 열지 못했어요', e);
  }
  engine.start(overlay.base(DEV_URL), videoConfig);
}

ipcMain.handle('engine:status', () => {
  // 화면을 다시 불러온 경우를 위해 송출·녹화 상태도 다시 알려 준다
  setTimeout(() => engine.replayState(), 0);
  return engine.getStatus();
});
ipcMain.on('engine:sync', (_e, snap: EngineSnapshot) => engine.sync(snap));
ipcMain.on('engine:video', (_e, v: VideoConfig) => {
  videoConfig = v;
  engine.setVideo(v);
});
ipcMain.on('engine:overlay', (_e, state: unknown) => overlay.publish(state));
// 스트림 키: 화면에서 넣은 키가 있으면 그것, 없으면 기억해 둔 키(암호화 저장)를 꺼내 엔진에 넘긴다. 기록에 남기지 않는다
const streamKey = new StreamKeyStore(() => app.getPath('userData'));
const keyId = (id: unknown) => (typeof id === 'string' && id ? id : undefined);
ipcMain.handle('streamKey:status', (_e, id?: string) => streamKey.status(keyId(id)));
ipcMain.handle('streamKey:save', (_e, key: string, id?: string) => streamKey.save(key, keyId(id)));
ipcMain.handle('streamKey:clear', (_e, id?: string) => streamKey.clear(keyId(id)));
ipcMain.handle('engine:startStream', (_e, opts: StreamStart) => {
  const key = (typeof opts.key === 'string' ? opts.key.trim() : '') || streamKey.load();
  if (key.length < 8) return { ok: false, error: '스트림 키가 없어요. 설정 › 방송에서 스트림 키를 넣어 주세요.' };
  // 함께 송출: 입력한 키가 없으면 그 대상에 기억해 둔 키 (키는 화면으로 돌려주지 않는다)
  const targets = (Array.isArray(opts.targets) ? opts.targets : []).map((t) => ({ ...t, key: (typeof t.key === 'string' ? t.key.trim() : '') || streamKey.load(keyId(t.id)) }));
  return engine.startStream({ ...opts, key, targets });
});
ipcMain.on('engine:stopStream', () => engine.stopStream());
ipcMain.handle('engine:startRecording', (_e, opts: RecordOptions) => engine.startRecording(opts));
ipcMain.handle('engine:startReplay', (_e, opts: RecordOptions) => engine.startReplay(opts));
ipcMain.on('engine:stopReplay', () => engine.stopReplay());
ipcMain.handle('engine:saveReplay', () => engine.saveReplay());
ipcMain.handle('engine:optimize', (_e, req: OptimizeRequest) => engine.optimize(req));
ipcMain.handle('engine:startVirtualCam', () => engine.startVirtualCam());
ipcMain.on('engine:stopVirtualCam', () => engine.stopVirtualCam());
ipcMain.handle('engine:pickFolder', async () => {
  const r = await dialog.showOpenDialog(main!, { title: '녹화 파일 저장 폴더', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : (r.filePaths[0] ?? null);
});
ipcMain.on('engine:stopRecording', () => engine.stopRecording());
ipcMain.handle('engine:devices', (_e, kind: DeviceKind) => engine.listDevices(kind));
ipcMain.on('engine:display', (e, name: 'main' | 'edit' | 'vertical', rect: DisplayRect | null, dark: boolean) => {
  const win = senderWindow(e);
  if (!win || !['main', 'edit', 'vertical'].includes(name)) return;
  if (rect && rect.width > 0 && rect.height > 0) engine.showDisplay(win, name, rect, dark);
  else engine.hideDisplay(name);
});
// 미리보기 선택 표시: 엔진 화면 위에 투명한 창으로 선택 테두리를 그린다 (selectionOverlay.ts)
const overlays = new SelectionOverlays();
ipcMain.on('engine:selection', (e, name: OverlayName, payload: unknown) => {
  const win = senderWindow(e);
  if (!win || !['main', 'edit', 'vertical'].includes(name)) return;
  overlays.update(win, name, cleanPayload(payload));
});
// 전역 단축키: 화면이 준 목록으로 다시 등록하고, 눌리면 화면에 동작 id를 알린다. 등록 못 한 키 이름을 돌려준다
ipcMain.handle('hotkeys:setGlobal', (_e, list: { accelerator: string; id: string }[]) => {
  globalShortcut.unregisterAll();
  const failed: string[] = [];
  for (const h of Array.isArray(list) ? list.slice(0, 100) : []) {
    if (typeof h?.accelerator !== 'string' || typeof h.id !== 'string') continue;
    try {
      if (!globalShortcut.register(h.accelerator, () => main?.webContents.send('hotkeys:fire', h.id))) failed.push(h.accelerator);
    } catch {
      failed.push(h.accelerator);
    }
  }
  return failed;
});
app.on('will-quit', () => globalShortcut.unregisterAll());

// 프로젝터 (다른 모니터·창에 방송 화면이나 장면 크게 보기)
let projectors: Projectors | null = null;
ipcMain.handle('projector:monitors', () => listMonitors());
ipcMain.handle('projector:open', (_e, t: ProjectorTarget) => {
  projectors ??= new Projectors(engine);
  const label = typeof t?.label === 'string' ? t.label.slice(0, 60) : '방송 화면';
  const sceneId = typeof t?.sceneId === 'string' ? t.sceneId : undefined;
  const monitor = Number.isInteger(t?.monitor) ? t.monitor : undefined;
  projectors.open({ label, sceneId, monitor });
  return true;
});
ipcMain.handle('engine:pickImage', async () => {
  const r = await dialog.showOpenDialog(main!, { title: '이미지 고르기', properties: ['openFile'], filters: [{ name: '이미지', extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'] }] });
  return r.canceled ? null : (r.filePaths[0] ?? null);
});
ipcMain.handle('engine:pickMedia', async () => {
  const r = await dialog.showOpenDialog(main!, {
    title: '동영상·음악 파일 고르기',
    properties: ['openFile'],
    filters: [{ name: '동영상·음악', extensions: ['mp4', 'mkv', 'mov', 'webm', 'avi', 'flv', 'ts', 'gif', 'mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'] }],
  });
  return r.canceled ? null : (r.filePaths[0] ?? null);
});
ipcMain.on('engine:showFile', (_e, file: string) => {
  if (typeof file === 'string' && file && fs.existsSync(file)) shell.showItemInFolder(file);
});

// ---------------------------------------------------------------- 앱 수명주기

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showMain());
  app.whenReady().then(() => {
    // 영상 후원 미리보기: 유튜브 embed는 Referer가 없으면(file:// 페이지) 재생을 막으므로 embed 요청에만 붙인다
    session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube.com/embed/*', 'https://www.youtube-nocookie.com/embed/*'] }, (d, cb) => {
      if (!d.requestHeaders.Referer) d.requestHeaders.Referer = 'https://toon.at/';
      cb({ requestHeaders: d.requestHeaders });
    });
    state = readState();
    createMain();
    setupUpdater();
    // 창이 먼저 뜨고 나서 엔진을 켠다 (엔진 시작에 1~2초 걸린다)
    main?.once('ready-to-show', () => setTimeout(() => void startEngine(), 300));
  });
  app.on('window-all-closed', () => app.quit());
  // 끌 때 엔진 정리를 기다린다 (최대 4초, 넘으면 엔진 프로세스를 끊는다)
  let engineClosed = false;
  app.on('will-quit', (e) => {
    overlay.stop();
    if (engineClosed) return;
    e.preventDefault();
    void engine.shutdown().finally(() => {
      engineClosed = true;
      app.quit();
    });
  });
}
