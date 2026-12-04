// 자동 업데이트: GitHub 릴리스(caprisontoon/toona-studio)의 latest.yml을 보고 새 버전이 있으면 화면에 알린다.
// 사용자가 [업데이트]를 누르면 받아서 조용히 설치하고 다시 실행한다. 설치 파일·latest.yml은 .github/workflows/release.yml이 올린다.
// 설정 > 업데이트: [지금 확인], 자동 확인 켜기/끄기(이 PC에 저장).
// 설치된 앱(app.isPackaged)에서만 동작한다. 개발 실행(npm run dev:desktop)에서는 확인하지 않는다.
import { BrowserWindow, app, ipcMain } from 'electron';
import { autoUpdater } from 'electron-updater';
import fs from 'node:fs';
import path from 'node:path';

export type UpdateStatus =
  | { state: 'idle'; checkedAt?: number }
  | { state: 'checking' }
  | { state: 'latest'; checkedAt: number }
  | { state: 'available'; version: string }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'downloaded'; version: string }
  | { state: 'error'; message: string }
  | { state: 'unsupported' };

let status: UpdateStatus = { state: 'idle' };
/** 확인된 새 버전 (오류 뒤 다시 받기에 쓴다) */
let latest = '';
/** 사용자가 [지금 확인]을 눌렀는지: 그때만 확인 단계 오류를 화면에 알린다 */
let manual = false;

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

export function setupUpdater() {
  // 받을지는 사용자가 정한다 (알림에서 [업데이트])
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;

  autoUpdater.on('update-available', (info) => {
    latest = info.version;
    send({ state: 'available', version: latest });
  });
  autoUpdater.on('update-not-available', () => {
    if (manual || status.state === 'checking') send({ state: 'latest', checkedAt: Date.now() });
  });
  autoUpdater.on('download-progress', (p) => {
    send({ state: 'downloading', version: latest, percent: Math.round(p.percent) });
  });
  autoUpdater.on('update-downloaded', (info) => {
    send({ state: 'downloaded', version: info.version });
    // 다 받으면 바로 설치하고 다시 켠다 (조용히 설치, 설치 후 실행)
    setTimeout(() => autoUpdater.quitAndInstall(true, true), 800);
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
