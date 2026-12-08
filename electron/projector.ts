// 프로젝터: 방송 화면이나 장면 하나를 다른 모니터(전체 화면) 또는 따로 띄운 창에 크게 보여 준다.
// 창 안은 비워 두고 방송 엔진이 그 창 위에 OBS 화면(proj-N)을 그린다. Esc를 누르면 닫힌다.
import { BrowserWindow, screen } from 'electron';
import type { EngineClient } from './engineClient';

export interface ProjectorTarget {
  /** 없으면 방송 화면 */
  sceneId?: string;
  /** 창 제목에 쓸 이름 */
  label: string;
  /** 모니터 번호(0부터), 없으면 창으로 */
  monitor?: number;
}

export function listMonitors() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({ index: i, label: `모니터 ${i + 1} · ${d.size.width}×${d.size.height}${d.id === primary ? ' (주 모니터)' : ''}` }));
}

const HTML = `<!doctype html><meta charset="utf-8"><title>프로젝터</title>
<style>html,body{margin:0;height:100%;background:#000;color:#9ca3af;font:14px 'Malgun Gothic',sans-serif;overflow:hidden;user-select:none}
#h{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);padding:6px 12px;border-radius:999px;background:rgba(255,255,255,.08);transition:opacity 1s}</style>
<div id="h">Esc를 누르면 닫혀요 · 방송 엔진이 준비되면 화면이 보여요</div>
<script>setTimeout(()=>document.getElementById('h').style.opacity=0,4000);addEventListener('keydown',e=>{if(e.key==='Escape')close()})</script>`;

export class Projectors {
  private wins = new Map<string, BrowserWindow>();
  private next = 1;

  constructor(private engine: EngineClient) {}

  open(t: ProjectorTarget) {
    const name = `proj-${this.next++}`;
    const displays = screen.getAllDisplays();
    const mon = t.monitor !== undefined ? displays[t.monitor] : undefined;
    const win = new BrowserWindow({
      ...(mon ? { ...mon.bounds, frame: false, fullscreen: true } : { width: 960, height: 540 }),
      title: `프로젝터 - ${t.label}`,
      backgroundColor: '#000000',
      autoHideMenuBar: true,
      show: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    win.setMenu(null);
    // 페이지 제목이 창 제목을 덮지 않게
    win.on('page-title-updated', (e) => e.preventDefault());
    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(HTML)}`);
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('before-input-event', (e, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        e.preventDefault();
        win.close();
      }
    });
    // 창 크기(화면 픽셀)에 맞춰 OBS 화면을 그린다
    const place = () => {
      if (win.isDestroyed()) return;
      const [w, h] = win.getContentSize();
      const sf = screen.getDisplayMatching(win.getBounds()).scaleFactor || 1;
      this.engine.showDisplay(win, name, { x: 0, y: 0, width: Math.round(w * sf), height: Math.round(h * sf) }, true, t.sceneId);
    };
    win.once('ready-to-show', () => {
      win.show();
      place();
    });
    for (const ev of ['resize', 'move', 'enter-full-screen', 'leave-full-screen'] as const) win.on(ev as 'resize', place);
    win.on('closed', () => {
      this.engine.hideDisplay(name);
      this.wins.delete(name);
    });
    this.wins.set(name, win);
    return name;
  }

  closeAll() {
    for (const w of this.wins.values()) if (!w.isDestroyed()) w.close();
  }
}
