// 자동 업데이트: GitHub 릴리스(caprisontoon/toona-studio)의 latest.yml을 보고 새 버전이 있으면 화면에 알린다.
// 사용자가 [업데이트]를 누르면 받아서, 방송 엔진까지 먼저 끈 뒤 조용히 설치하고 다시 실행한다 (updateHelper.ts).
// 설치 파일·latest.yml은 .github/workflows/release.yml이 올린다.
// 업데이트 전후는 오류 기록에 남기고, 다음 실행 때 버전이 안 바뀌었으면 "지난번 업데이트를 마치지 못함"으로 다시 알린다.
// 설정 > 업데이트: [지금 확인], 자동 확인 켜기/끄기(이 PC에 저장).
// 설치된 앱(app.isPackaged)에서만 동작한다. 개발 실행(npm run dev:desktop)에서는 확인하지 않는다.
import { BrowserWindow, app, ipcMain } from 'electron';
import { autoUpdater, type UpdateDownloadedEvent } from 'electron-updater';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { appLog, logDir } from './appLog';
import { encodePs, relaunchScript } from './updateHelper';

export type UpdateStatus =
  | { state: 'idle'; checkedAt?: number }
  | { state: 'checking' }
  | { state: 'latest'; checkedAt: number }
  /** retry: 지난번에 설치하다 실패해서 다시 알리는 것 */
  | { state: 'available'; version: string; retry?: boolean }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'downloaded'; version: string }
  | { state: 'error'; message: string }
  | { state: 'unsupported' };

let status: UpdateStatus = { state: 'idle' };
/** 확인된 새 버전 (오류 뒤 다시 받기에 쓴다) */
let latest = '';
/** 사용자가 [지금 확인]을 눌렀는지: 그때만 확인 단계 오류를 화면에 알린다 */
let manual = false;
/** 지난 실행에서 업데이트하다 실패한 버전 (다시 알릴 때 표시) */
let failedVersion = '';

/** 설치 직전에 남기는 표시: 다음 실행 때 버전이 바뀌었는지 보고 결과를 기록한다 */
const markerPath = () => path.join(app.getPath('userData'), 'update-pending.json');
function checkLastUpdate() {
  try {
    const m = JSON.parse(fs.readFileSync(markerPath(), 'utf8')) as { from?: string; to?: string; at?: number };
    fs.rmSync(markerPath(), { force: true });
    if (m.to && app.getVersion() === m.to) appLog('info', `[업데이트] ${m.from} → ${m.to} 설치를 마쳤어요`);
    else {
      failedVersion = m.to ?? '';
      appLog('warn', `[업데이트] ${m.from} → ${m.to} 설치를 마치지 못했어요 (지금 버전 ${app.getVersion()}). 위의 [update] 줄에서 설치 파일 결과를 볼 수 있어요`);
    }
  } catch {
    /* 표시가 없으면 업데이트한 적 없음 */
  }
}

const prefPath = () => path.join(app.getPath('userData'), 'update.json');
function readAuto(): boolean {
  try {
    return JSON.parse(fs.readFileSync(prefPath(), 'utf8')).auto !== false;
  } catch {
    return true;
  }
}
function writeAuto(on: boolean) {
  try {
    fs.writeFileSync(prefPath(), JSON.stringify({ auto: on }));
  } catch {
    /* 저장 실패는 무시 */
  }
}

function send(next: UpdateStatus) {
  status = next;
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('update:status', status);
}

async function check(byUser: boolean) {
  if (!app.isPackaged) return send({ state: 'unsupported' });
  if (status.state === 'downloading' || status.state === 'checking') return;
  manual = byUser;
  if (byUser) send({ state: 'checking' });
  try {
    const r = await autoUpdater.checkForUpdates();
    // 새 버전이 없으면 update-available이 오지 않는다
    if (!r?.isUpdateAvailable && (status as UpdateStatus).state === 'checking') send({ state: 'latest', checkedAt: Date.now() });
  } catch (e) {
    if (byUser) send({ state: 'error', message: String((e as Error)?.message ?? e).slice(0, 200) });
  }
}

export interface InstallHooks {
  /** 설치 전에 방송 엔진·보조 창을 정리한다 (설치 파일이 켜진 프로그램을 강제로 끄지 않게) */
  beforeInstall: () => Promise<void>;
  /** 정리가 끝난 뒤 프로그램을 끈다 (방송 중 닫기 확인 없이) */
  quit: () => void;
  /** 기본 방식(quitAndInstall)으로 끄기 전에 방송 중 닫기 확인을 끈다 */
  allowQuit: () => void;
  /** 방송·녹화·리플레이 버퍼 중인지 (그동안은 설치를 미룬다) */
  isBusy: () => boolean;
}

/** 방송·녹화가 끝날 때까지 기다린다 (10초마다 확인) */
async function waitIdle(hooks: InstallHooks) {
  if (!hooks.isBusy()) return;
  appLog('info', '[업데이트] 방송·녹화 중이라 끝난 뒤에 설치해요');
  while (hooks.isBusy()) await new Promise((r) => setTimeout(r, 10_000));
  appLog('info', '[업데이트] 방송·녹화가 끝나 설치를 시작해요');
}

let installing = false;
async function install(info: UpdateDownloadedEvent, hooks: InstallHooks) {
  if (installing) return;
  installing = true;
  // 방송 중에 엔진을 끄면 송출이 끊긴다: 끝날 때까지 미룬다
  await waitIdle(hooks);
  const from = app.getVersion();
  const to = info.version;
  const file = info.downloadedFile;
  appLog('info', `[업데이트] ${from} → ${to} 설치를 시작해요`);
  try {
    fs.writeFileSync(markerPath(), JSON.stringify({ from, to, at: Date.now() }));
  } catch {
    /* 표시를 못 남겨도 설치는 한다 */
  }
  try {
    await hooks.beforeInstall();
  } catch (e) {
    appLog('warn', '[업데이트] 설치 전 정리 실패:', e);
  }
  // 윈도우: 설치 폴더 밖의 도우미가 설치를 끝까지 지켜보고 다시 켠다
  if (process.platform === 'win32' && file && fs.existsSync(file)) {
    const ps = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const startedFile = path.join(app.getPath('temp'), `toona-studio-update-${process.pid}.ok`);
    fs.rmSync(startedFile, { force: true });
    const script = relaunchScript({ pid: process.pid, installer: file, exe: process.execPath, logDir: logDir(), from, to, startedFile });
    let helper: ReturnType<typeof spawn> | null = null;
    const spawned = await new Promise<boolean>((resolve) => {
      try {
        const child = spawn(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', encodePs(script)], { detached: true, stdio: 'ignore', windowsHide: true });
        helper = child;
        child.once('spawn', () => resolve(true));
        child.once('error', (e) => {
          appLog('warn', '[업데이트] 설치 도우미를 띄우지 못했어요:', e);
          resolve(false);
        });
        child.unref();
      } catch (e) {
        appLog('warn', '[업데이트] 설치 도우미를 띄우지 못했어요:', e);
        resolve(false);
      }
    });
    // 띄운 것만으로는 모른다: 보안 프로그램이 숨은 PowerShell을 막으면 프로세스는 생겨도 아무것도 안 한다.
    // 도우미가 첫 줄에서 표시 파일을 만들 때까지 8초 기다리고, 안 생기면 도우미를 끄고 기본 방식으로 설치한다.
    let started = false;
    if (spawned) {
      for (let i = 0; i < 40 && !started; i++) {
        await new Promise((r) => setTimeout(r, 200));
        started = fs.existsSync(startedFile);
      }
      if (!started) {
        appLog('warn', '[업데이트] 설치 도우미가 8초 안에 시작하지 않았어요 (보안 프로그램이 막았을 수 있어요). 기본 방식으로 설치해요');
        try {
          (helper as ReturnType<typeof spawn> | null)?.kill();
        } catch {
          /* 이미 끝남 */
        }
      }
    }
    fs.rmSync(startedFile, { force: true });
    if (started) {
      appLog('info', '[업데이트] 설치 도우미를 띄웠어요. 프로그램을 끄고 설치해요');
      hooks.quit();
      return;
    }
  }
  // 도우미를 못 띄우면 electron-updater 기본 방식 (조용히 설치, 설치 후 실행)
  appLog('info', '[업데이트] 기본 방식으로 설치해요');
  hooks.allowQuit();
  autoUpdater.quitAndInstall(true, true);
}

export function setupUpdater(hooks: InstallHooks) {
  // electron-updater 자체 기록도 오류 기록 파일에 남긴다 (받기·설치 실패 원인)
  autoUpdater.logger = {
    info: (m?: unknown) => appLog('info', '[updater]', m),
    warn: (m?: unknown) => appLog('warn', '[updater]', m),
    error: (m?: unknown) => appLog('error', '[updater]', m),
    debug: () => undefined,
  };
  if (app.isPackaged) checkLastUpdate();
  if (process.argv.includes('--updated')) appLog('info', '[업데이트] 업데이트 뒤 다시 켜졌어요');

  // 받을지는 사용자가 정한다 (알림에서 [업데이트])
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;

  autoUpdater.on('update-available', (info) => {
    latest = info.version;
    send({ state: 'available', version: latest, ...(failedVersion ? { retry: true } : {}) });
  });
  autoUpdater.on('update-not-available', () => {
    if (manual || status.state === 'checking') send({ state: 'latest', checkedAt: Date.now() });
  });
  autoUpdater.on('download-progress', (p) => {
    send({ state: 'downloading', version: latest, percent: Math.round(p.percent) });
  });
  autoUpdater.on('update-downloaded', (info) => {
    send({ state: 'downloaded', version: info.version });
    // 다 받으면 바로 설치하고 다시 켠다
    setTimeout(() => void install(info, hooks), 800);
  });
  autoUpdater.on('error', (e) => {
    // 자동 확인의 오류(오프라인 등)는 조용히 넘긴다. 받는 중·직접 확인 중 오류만 화면에 알린다
    if (manual || status.state === 'downloading' || status.state === 'available') send({ state: 'error', message: String(e?.message ?? e).slice(0, 200) });
  });

  ipcMain.handle('update:status', () => (app.isPackaged ? status : { state: 'unsupported' }));
  ipcMain.handle('update:check', () => check(true));
  ipcMain.handle('update:getAuto', () => readAuto());
  ipcMain.handle('update:setAuto', (_e, on: boolean) => writeAuto(on));
  ipcMain.handle('update:download', async () => {
    if (!latest || (status.state !== 'available' && status.state !== 'error')) return;
    send({ state: 'downloading', version: latest, percent: 0 });
    try {
      await autoUpdater.downloadUpdate();
    } catch (e) {
      send({ state: 'error', message: String((e as Error)?.message ?? e).slice(0, 200) });
    }
  });
  ipcMain.handle('update:dismiss', () => {
    if (status.state === 'available' || status.state === 'error') send({ state: 'idle' });
  });

  // 첫 화면이 뜬 뒤에 확인한다 (자동 확인을 끈 PC는 [지금 확인]으로만)
  if (app.isPackaged && readAuto()) setTimeout(() => void check(false), 3000);
}
