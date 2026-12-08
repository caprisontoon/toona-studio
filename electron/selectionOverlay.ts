// 미리보기 선택 표시 창.
// 방송 엔진이 그린 실제 화면(OBS 미리보기)은 별도 네이티브 창이라 웹 화면보다 위에 그려진다.
// 그래서 웹 화면에 그린 선택 표시가 가려진다 → 그 위에 투명한 창을 하나 더 띄워 선택 표시만 그린다.
// - 그림은 편집 미리보기와 같은 함수(src/studio/editor/selectionDraw.ts)로 만든다: 마우스 올림 파랑 / 선택 빨강 + 손잡이 + 거리 선.
// - 마우스는 통과한다 (setIgnoreMouseEvents). 끌기·크기 조절·회전은 그대로 아래 웹 화면이 받는다.
// - 미리보기 칸마다(main · edit · vertical) 하나. 화면이 보낸 칸 위치(창 안 CSS 픽셀)를 화면 좌표로 바꿔 겹친다.
// - 이 창은 본 창이 주인(parent)인 창이라 늘 본 창(과 그 안의 엔진 화면)보다 위에 있다.
import { BrowserWindow } from 'electron';
import { cleanDrawing, hasDrawing, selectionSvg, type SelectionDrawing } from '../src/studio/editor/selectionDraw';

export type OverlayName = 'main' | 'edit' | 'vertical';

export interface OverlayPayload {
  /** 미리보기 칸 위치 (창 안, CSS 픽셀) */
  region: { x: number; y: number; width: number; height: number };
  draw: SelectionDrawing;
}

/** 거리 숫자·회전 손잡이가 칸 밖으로 조금 나오므로 둘레를 넓게 잡는다 */
const PAD = 28;

const HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}
svg{position:absolute;left:0;top:0;overflow:visible}
</style></head><body><svg id="s"></svg><script>
window.draw=function(w,h,inner){var s=document.getElementById('s');s.setAttribute('width',w);s.setAttribute('height',h);s.innerHTML=inner;};
</script></body></html>`;

/** 보낸 값 다듬기: 숫자가 아니면 버린다 */
export function cleanPayload(p: unknown): OverlayPayload | null {
  if (!p || typeof p !== 'object') return null;
  const { region, draw } = p as OverlayPayload;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (!region || ![region.x, region.y, region.width, region.height].every(num) || region.width < 4 || region.height < 4) return null;
  const d = cleanDrawing(draw);
  if (!d) return null;
  return { region: { x: region.x, y: region.y, width: region.width, height: region.height }, draw: d };
}

interface Overlay {
  win: BrowserWindow;
  ready: boolean;
  last: OverlayPayload | null;
  /** 마지막으로 맞춘 창 위치 (같으면 다시 옮기지 않음) */
  bounds: string;
}

export class SelectionOverlays {
  private wins = new Map<OverlayName, Overlay>();
  private hooked: BrowserWindow | null = null;

  update(parent: BrowserWindow, name: OverlayName, payload: OverlayPayload | null) {
    this.hook(parent);
    let o = this.wins.get(name);
    if (!payload || !hasDrawing(payload.draw)) {
      if (o) {
        o.last = null;
        if (o.win.isVisible()) o.win.hide();
      }
      return;
    }
    if (!o) o = this.create(parent, name);
    o.last = payload;
    this.place(parent, o);
  }

  private create(parent: BrowserWindow, name: OverlayName) {
    const win = new BrowserWindow({
      parent,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    win.setIgnoreMouseEvents(true);
    win.setMenu(null);
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const o: Overlay = { win, ready: false, last: null, bounds: '' };
    win.webContents.once('did-finish-load', () => {
      o.ready = true;
      this.place(parent, o);
    });
    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(HTML)}`);
    win.on('closed', () => this.wins.delete(name));
    this.wins.set(name, o);
    return o;
  }

  /** 칸 위치를 화면 좌표로 바꿔 겹치고 그린다. 끄는 중에는 매 프레임 불리므로 바뀐 것만 고친다 */
  private place(parent: BrowserWindow, o: Overlay) {
    const p = o.last;
    if (!p || !o.ready || o.win.isDestroyed() || parent.isDestroyed()) return;
    if (parent.isMinimized() || !parent.isVisible()) {
      if (o.win.isVisible()) o.win.hide();
      return;
    }
    const c = parent.getContentBounds();
    const bounds = { x: Math.round(c.x + p.region.x - PAD), y: Math.round(c.y + p.region.y - PAD), width: Math.round(p.region.width + PAD * 2), height: Math.round(p.region.height + PAD * 2) };
    const key = JSON.stringify(bounds);
    if (key !== o.bounds) {
      o.win.setBounds(bounds);
      o.bounds = key;
    }
    // 엔진 화면(칸) 안만 그린다: 칸 밖(회색 칸)은 웹 화면이 그대로 보이고 거기서 같은 그림을 그린다 (겹쳐 그리면 빗금이 진해짐)
    const inner = `<svg x="${PAD}" y="${PAD}" width="${p.region.width}" height="${p.region.height}" overflow="hidden">${selectionSvg(p.draw, p.region.width, p.region.height)}</svg>`;
    void o.win.webContents.executeJavaScript(`window.draw(${bounds.width},${bounds.height},${JSON.stringify(inner)})`).catch(() => undefined);
    if (!o.win.isVisible()) o.win.showInactive();
  }

  /** 창을 옮기거나 크기를 바꾸면 따라간다 */
  private hook(parent: BrowserWindow) {
    if (this.hooked === parent) return;
    this.hooked = parent;
    const follow = () => {
      for (const o of this.wins.values()) this.place(parent, o);
    };
    parent.on('move', follow);
    parent.on('resize', follow);
    parent.on('restore', follow);
    parent.on('show', follow);
    parent.on('minimize', () => {
      for (const o of this.wins.values()) if (!o.win.isDestroyed()) o.win.hide();
    });
    parent.on('closed', () => this.closeAll());
  }

  closeAll() {
    for (const o of this.wins.values()) if (!o.win.isDestroyed()) o.win.destroy();
    this.wins.clear();
    this.hooked = null;
  }
}
