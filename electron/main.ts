// 투네이션 스튜디오(Electron) 메인 프로세스.
// 창 하나(편집기)를 띄우고, 설치형 전용 기능을 맡는다:
// 창 버튼·위치 기억, 투네이션 서버 로그인·실시간 연결(리모컨에서 가져옴), 자동 업데이트, 방송 중 닫기 확인.
// 방송 엔진(OBS, obs-studio-node)은 엔진 전용 프로세스에서 돌고 여기서 부린다 (electron/engineClient.ts, docs/studio/방송엔진-OBS.md).
import { BrowserWindow, app, crashReporter, dialog, globalShortcut, ipcMain, powerMonitor, screen, session, shell, type IpcMainEvent, type Rectangle } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ToonationFeed } from './toonation';
import { Chear, openChearProbe } from './chear';
import { ToonaServer } from './toonaServer';
import { ChatHub } from './chat';
import { setupUpdater } from './updater';
import { EngineClient } from './engineClient';
import { OverlayServer } from './overlay';
import { StreamKeyStore } from './streamKey';
import { LiveResumeStore } from './liveResume';
import { appLog, initAppLog, logDir } from './appLog';
import { cleanupScript } from './quitCleanup';
import { encodePs } from './updateHelper';
import { spawn } from 'node:child_process';
import { Projectors, listMonitors, type ProjectorTarget } from './projector';
import { SelectionOverlays, cleanPayload, type OverlayName } from './selectionOverlay';
import { withWidgetPages } from './widgetPage';
import type { DeviceKind, DisplayRect, EngineSnapshot, OptimizeRequest, RecordOptions, StreamStart, StreamTargetStart, TargetsStart, VideoConfig } from '../src/studio/engineSpec';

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

// 지난번에 정상적으로 끝났는지: 켤 때 running.json을 남기고 정상 종료 때 지운다.
// 켰는데 남아 있으면 지난번은 강제로 꺼졌거나(작업 관리자·다른 설치 프로그램·전원) 프로그램이 충돌한 것이다.
// 충돌이면 덤프 파일(crashDumps)이 새로 생기므로 둘을 구분해 기록한다.
const runningPath = () => path.join(app.getPath('userData'), 'running.json');
function checkLastRun() {
  try {
    const last = JSON.parse(fs.readFileSync(runningPath(), 'utf8')) as { pid?: number; version?: string; at?: number };
    const since = typeof last.at === 'number' ? last.at : 0;
    const dumps: string[] = [];
    const walk = (dir: string, depth: number) => {
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, f.name);
        if (f.isDirectory() && depth < 3) walk(p, depth + 1);
        else if (f.name.endsWith('.dmp') && fs.statSync(p).mtimeMs >= since) dumps.push(f.name);
      }
    };
    try {
      walk(app.getPath('crashDumps'), 0);
    } catch {
      /* 덤프 폴더 없음 */
    }
    const when = since ? new Date(since).toLocaleString('ko-KR') : '?';
    if (dumps.length) appLog('error', `지난번 실행(${last.version}, ${when} 시작)이 충돌로 꺼졌어요. 덤프 파일: ${dumps.slice(0, 5).join(', ')}`);
    else appLog('warn', `지난번 실행(${last.version}, ${when} 시작)이 정상적으로 끝나지 않았어요. 덤프가 없어서 충돌보다는 밖에서 강제로 끈 것(작업 관리자·다른 프로그램의 설치 파일·전원)으로 보여요`);
  } catch {
    /* 표시가 없으면 지난번은 정상 종료 */
  }
  try {
    fs.writeFileSync(runningPath(), JSON.stringify({ pid: process.pid, version: app.getVersion(), at: Date.now() }));
  } catch {
    /* 무시 */
  }
}
/** 단일 실행 잠금을 가진 프로그램인지 (두 번째로 켠 것은 바로 끝나므로 표시를 건드리지 않는다) */
let primary = false;
app.on('quit', (_e, code) => {
  if (!primary) return;
  appLog('info', `정상 종료 (코드 ${code})`);
  try {
    fs.rmSync(runningPath(), { force: true });
  } catch {
    /* 무시 */
  }
});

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

const APP_FILE_URL = pathToFileURL(path.join(__dirname, '../dist/index.html')).href;

function guardNavigation(win: BrowserWindow) {
  // 외부 링크는 앱 안이 아니라 기본 브라우저로 연다
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    // 우리 화면(index.html)만 허용한다. file:// 전체를 허용하면 창에 파일을 끌어다 놓았을 때 그 파일로 화면이 바뀌고,
    // 그 페이지에도 preload(window.toona)가 붙는다
    const allowed = DEV_URL ? url.startsWith(DEV_URL) : url.split('#')[0] === APP_FILE_URL;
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
    if (engineDown) return;
    rememberMain();
    appLog('info', `창 닫기${live && !forceClose ? ' (방송 중이라 확인을 물어요)' : ''}`);
    // 방송 중이면 바로 닫지 않고 화면에 확인 모달을 띄운다
    if (live && !forceClose) {
      e.preventDefault();
      // 화면이 죽었거나 멈췄으면 화면의 확인 창을 띄울 수 없다 → 윈도우 확인 창으로 묻는다
      if (main && (main.webContents.isCrashed() || rendererUnresponsive)) {
        const pick = dialog.showMessageBoxSync(main, {
          type: 'warning',
          title: '투네이션 스튜디오',
          message: '방송 중이에요. 프로그램을 끄면 방송이 끝나요.',
          buttons: ['끄기', '취소'],
          defaultId: 1,
          cancelId: 1,
        });
        if (pick === 0) {
          forceClose = true;
          main.close();
        }
        return;
      }
      main?.webContents.send('app:confirmClose');
      return;
    }
    // 창을 없애기 전에 방송 엔진을 먼저 끝낸다. 엔진 미리보기는 엔진 서버(obs64.exe)의 창이 우리 창 안에 붙은 것이라,
    // 엔진이 살아 있는 채로 우리 창을 없애면 두 프로그램이 서로를 기다리며 멈춰 작업 관리자에 남는다.
    e.preventDefault();
    main?.hide();
    void shutdownEngineFirst().then(() => {
      engineDown = true;
      if (main && !main.isDestroyed()) main.close();
    });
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
  // 윈도우 종료·로그아웃으로 꺼지는 경우 (이때는 정상 종료 기록을 못 남길 수도 있다)
  main.on('session-end', () => {
    appLog('info', '윈도우 종료·로그아웃으로 프로그램을 끕니다');
    // 윈도우를 끄면서 끝난 방송은 일부러 끝낸 것으로 본다 (다음에 이어가기를 묻지 않음)
    liveResume.clear();
  });
  main.on('unresponsive', () => {
    rendererUnresponsive = true;
    appLog('warn', '화면이 응답하지 않음');
  });
  main.on('responsive', () => {
    rendererUnresponsive = false;
    appLog('info', '화면이 다시 응답함');
  });
  main.on('closed', () => {
    main = null;
    projectors?.closeAll();
    app.quit();
  });
}

/** 창을 없애기 전에 엔진·보조 창 정리 (한 번만, 최대 8초) */
let engineDown = false;
let needCleanup = false;
let engineShutdown: Promise<void> | null = null;
function shutdownEngineFirst() {
  engineShutdown ??= (async () => {
    const t0 = Date.now();
    projectors?.closeAll();
    overlays.closeAll();
    const done = await Promise.race([engine.shutdown(4000).then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 8000))]);
    // 엔진이 제때 안 꺼졌을 때만 끈 뒤 정리 도우미를 띄운다 (숨은 PowerShell은 보안 프로그램이 의심할 수 있어 매번 쓰지 않음)
    if (!done) needCleanup = true;
    appLog(done ? 'info' : 'warn', done ? `방송 엔진을 껐어요 (${Date.now() - t0}ms)` : '방송 엔진이 8초 안에 꺼지지 않았어요. 프로그램이 꺼진 뒤 남은 것을 정리해요');
  })();
  return engineShutdown;
}

let rendererUnresponsive = false;
let relaunchQueued = false;

function showMain() {
  if (!main) return;
  // 끄는 중(창은 숨겼고 엔진을 끄는 중)에 다시 켜면 곧 닫힐 창을 띄우지 않고, 다 꺼진 뒤 다시 켠다
  if (engineShutdown) {
    if (!relaunchQueued) {
      relaunchQueued = true;
      app.relaunch();
      appLog('info', '끄는 중에 다시 켜서, 꺼진 뒤 다시 켜요');
    }
    return;
  }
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
ipcMain.handle('server:widgetProbe', () => srv().openWidgetProbe(main));
ipcMain.handle('server:chearProbe', () => openChearProbe(main, (t) => appLog('info', '[chear]', t)));

// 치어 연동 (electron/chear.ts): 화면에는 연결 상태만 보내고, 토큰·스트림 키·알림창 키는 메인 프로세스에만 둔다
let chearLink: Chear | null = null;
const chear = () => (chearLink ??= new Chear((info) => main?.webContents.send('chear:info', info), (t) => appLog('info', '[chear]', t)));
ipcMain.handle('chear:info', () => chear().info());
ipcMain.handle('chear:login', () => chear().login(main));
ipcMain.handle('chear:reload', () => chear().load());
ipcMain.handle('chear:logout', (_e, everything?: boolean) => chear().logout(everything === true));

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
ipcMain.on('app:quit', () => {
  appLog('info', '화면에서 프로그램 끄기를 요청했어요');
  app.quit();
});
// 화면 쪽 오류 기록 (React 오류·잡지 못한 오류)
ipcMain.on('app:log', (_e, level: 'info' | 'warn' | 'error', text: string) => {
  if (typeof text === 'string') appLog(level === 'error' || level === 'warn' ? level : 'info', '[화면]', text.slice(0, 4000));
});
ipcMain.on('app:openLogs', () => void shell.openPath(logDir()));
ipcMain.on('app:reload', () => main && load(main));

// ---------------------------------------------------------------- 방송 엔진 (OBS)

const overlay = new OverlayServer(path.join(__dirname, '../dist'));
const engine = new EngineClient(
  (ev) => {
    // 방송이 끝나면 이어가기 정보를 지운다 (엔진이 멈춰 끊긴 경우만 남긴다)
    if (ev.type === 'stream' && ev.state === 'off' && !ev.crashed) liveResume.clear();
    main?.webContents.send('engine:event', ev);
  },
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
ipcMain.on('engine:sync', (_e, snap: EngineSnapshot) => engine.sync(withWidgetPages(snap, { toona: srv().widgetAccount(), chear: chear().widgetAccount() })));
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
/** 함께 송출: 입력한 키가 없으면 그 대상에 기억해 둔 키 (키는 화면으로 돌려주지 않는다) */
const fillTargetKeys = (list: unknown): StreamTargetStart[] =>
  (Array.isArray(list) ? (list as StreamTargetStart[]) : []).filter((t) => t && typeof t.id === 'string').map((t) => ({ ...t, key: (typeof t.key === 'string' ? t.key.trim() : '') || streamKey.load(keyId(t.id)) }));
/** 치어로 보내는 곳이면 치어 계정에서 서버 주소와 스트림 키를 받아 채운다 */
async function fillChear<T extends { chear?: boolean; server: string; key: string }>(o: T): Promise<T | { error: string }> {
  if (!o.chear) return o;
  const r = await chear().streamKey();
  return r.ok ? { ...o, server: r.server, key: r.key } : { error: r.error };
}
async function fillTargets(list: unknown): Promise<{ list: StreamTargetStart[] } | { error: string }> {
  const out: StreamTargetStart[] = [];
  for (const t of fillTargetKeys(list)) {
    const r = await fillChear(t);
    if ('error' in r) return { error: `${t.name}: ${r.error}` };
    out.push(r);
  }
  return { list: out };
}
/** 화면에서 받은 송출 정보에 비밀값(기억해 둔 키, 치어 계정의 주소·키)을 채운다 */
async function fillStart(opts: StreamStart): Promise<{ ok: true; full: StreamStart } | { ok: false; error: string }> {
  const main = await fillChear({ ...opts, key: (typeof opts.key === 'string' ? opts.key.trim() : '') || (opts.chear ? '' : streamKey.load()) });
  if ('error' in main) return { ok: false, error: main.error };
  if (main.key.length < 8) return { ok: false, error: '스트림 키가 없어요. 설정 › 송출에서 스트림 키를 넣어 주세요.' };
  const targets = await fillTargets(opts.targets);
  if ('error' in targets) return { ok: false, error: targets.error };
  return { ok: true, full: { ...main, targets: targets.list } };
}
/** 치어 키는 디스크에 남기지 않는다. 이어갈 때 다시 받는다 (그 사이 키가 바뀌었어도 이어진다) */
const withoutChearKeys = (o: StreamStart): StreamStart => ({
  ...o,
  ...(o.chear ? { server: '', key: '' } : {}),
  targets: o.targets?.map((t) => (t.chear ? { ...t, server: '', key: '' } : t)),
});
ipcMain.handle('engine:startStream', async (_e, opts: StreamStart) => {
  const f = await fillStart(opts);
  if (!f.ok) return f;
  const r = await engine.startStream(f.full);
  // 튕긴 뒤 이어가기: 송출 정보를 암호화해 둔다 (정상으로 끝나면 지움)
  if (r.ok) liveResume.save({ startedAt: Date.now(), opts: withoutChearKeys(f.full) });
  // 답보다 '끝남' 신호가 먼저 온 경우 (바로 실패) 남기지 않는다
  if (r.ok && !engine.isStreaming()) liveResume.clear();
  return r;
});
// 튕긴 뒤 방송 이어가기 (liveResume.ts): 화면은 요약만 받고, 키는 메인 프로세스에서만 쓴다
const liveResume = new LiveResumeStore(() => app.getPath('userData'), () => streamKey.available());
ipcMain.handle('live:resumeInfo', () => (engine.isStreaming() ? null : liveResume.info()));
ipcMain.handle('live:resume', async () => {
  const s = liveResume.load();
  if (!s) return { ok: false, error: '이어갈 방송 정보가 없어요. [라이브 하기]로 새로 시작해 주세요.' };
  if (engine.isStreaming()) return { ok: false, error: '이미 방송 중이에요.' };
  appLog('info', `[이어가기] 지난 방송을 이어서 보냅니다 (함께 송출 ${s.opts.targets?.length ?? 0}곳)`);
  const f = await fillStart(s.opts);
  // 치어 서버에 잠깐 닿지 못한 것일 수 있어 정보를 지우지 않는다
  if (!f.ok) return f;
  const r = await engine.startStream(f.full);
  if (r.ok && engine.isStreaming()) liveResume.save(s);
  else liveResume.clear();
  return r.ok ? { ok: true, startedAt: s.startedAt } : r;
});
ipcMain.handle('live:resumeDismiss', () => {
  appLog('info', '[이어가기] 지난 방송을 이어가지 않음');
  liveResume.clear();
});
ipcMain.on('engine:stopStream', () => engine.stopStream());
// 다중 송출: 대상만 시작·멈추기, 기본 송출만 멈추기
ipcMain.handle('engine:startTargets', async (_e, opts: TargetsStart) => {
  const targets = await fillTargets(opts?.targets);
  return 'error' in targets ? { ok: false, error: targets.error } : engine.startTargets({ ...opts, targets: targets.list });
});
ipcMain.on('engine:stopTargets', (_e, ids?: unknown) => engine.stopTargets(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : undefined));
ipcMain.on('engine:stopMain', () => engine.stopMain());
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
// 두 번째로 켠 프로그램은 준비 전에 바로 끝나므로 준비됐을 때만 (준비 전에 부르면 오류)
app.on('will-quit', () => app.isReady() && globalShortcut.unregisterAll());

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

/** 끌 때 남는 엔진 프로세스 정리 도우미 (설치본 윈도우만, quitCleanup.ts) */
function startCleanupHelper() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  try {
    const ps = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const script = cleanupScript({ pid: process.pid, installDir: path.dirname(process.execPath), logDir: logDir() });
    const child = spawn(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encodePs(script)], { detached: true, stdio: 'ignore', windowsHide: true });
    child.once('error', (err) => appLog('warn', '끄기 정리 도우미를 띄우지 못했어요:', err));
    child.unref();
  } catch (err) {
    appLog('warn', '끄기 정리 도우미를 띄우지 못했어요:', err);
  }
}

if (!app.requestSingleInstanceLock()) {
  appLog('info', '이미 켜져 있어서 켜져 있는 창을 앞으로 가져오고 끝냅니다');
  app.quit();
} else {
  primary = true;
  app.on('second-instance', () => showMain());
  app.whenReady().then(() => {
    // 영상 후원 미리보기: 유튜브 embed는 Referer가 없으면(file:// 페이지) 재생을 막으므로 embed 요청에만 붙인다
    session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube.com/embed/*', 'https://www.youtube-nocookie.com/embed/*'] }, (d, cb) => {
      if (!d.requestHeaders.Referer) d.requestHeaders.Referer = 'https://toon.at/';
      cb({ requestHeaders: d.requestHeaders });
    });
    checkLastRun();
    powerMonitor.on('suspend', () => appLog('info', 'PC가 절전 모드로 들어가요'));
    powerMonitor.on('resume', () => appLog('info', 'PC가 절전 모드에서 깨어났어요'));
    state = readState();
    createMain();
    setupUpdater({
      // 설치 전에 방송 엔진(OBS 엔진 프로세스 포함)과 보조 창을 먼저 정리한다.
      // 그래야 설치 파일이 켜진 프로그램을 강제로 끄다가 파일이 잠겨 설치가 실패하는 일이 줄어든다.
      beforeInstall: async () => {
        projectors?.closeAll();
        overlays.closeAll();
        await engine.shutdown(6000);
        overlay.stop();
      },
      quit: () => {
        forceClose = true;
        app.quit();
      },
      allowQuit: () => {
        forceClose = true;
      },
      isBusy: () => live || engine.isBusy(),
    });
    // 창이 먼저 뜨고 나서 엔진을 켠다 (엔진 시작에 1~2초 걸린다)
    main?.once('ready-to-show', () => setTimeout(() => void startEngine(), 300));
  });
  app.on('window-all-closed', () => app.quit());
  // 끌 때 엔진 정리를 기다린다 (최대 4초, 넘으면 엔진 프로세스를 끊는다)
  let engineClosed = false;
  let quitStarted = false;
  app.on('will-quit', (e) => {
    if (!quitStarted) {
      quitStarted = true;
      appLog('info', '프로그램을 끕니다');
      if (needCleanup) startCleanupHelper();
      // 정리가 어디서 멈춰도 프로그램은 반드시 끝낸다 (작업 관리자에 남지 않게)
      setTimeout(() => {
        appLog('warn', '끄기가 10초 넘게 걸려 강제로 끝냅니다');
        app.exit(0);
      }, 10_000);
    }
    overlay.stop();
    // 정상으로 끄면 방송도 끝낸 것 (다음에 이어가기를 묻지 않음)
    liveResume.clear();
    if (engineClosed) return;
    e.preventDefault();
    void engine.shutdown().finally(() => {
      engineClosed = true;
      app.quit();
    });
  });
}
