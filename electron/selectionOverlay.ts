// 미리보기 선택 표시 창.
// 방송 엔진이 그린 실제 화면(OBS 미리보기)은 별도 네이티브 창이라 웹 화면보다 위에 그려진다.
// 그래서 웹 화면에 그린 선택 테두리·손잡이·이름표가 가려진다 → 그 위에 투명한 창을 하나 더 띄워 테두리만 그린다.
// - 마우스는 통과한다 (setIgnoreMouseEvents). 끌기·크기 조절은 그대로 아래 웹 화면이 받는다.
// - 미리보기 칸마다(main · edit · vertical) 하나. 화면이 보낸 칸 위치(창 안 CSS 픽셀)를 화면 좌표로 바꿔 겹친다.
// - 그리는 내용은 상자 위치·이름표 글자뿐이다 (비밀값 없음).
import { BrowserWindow } from 'electron';

export type OverlayName = 'main' | 'edit' | 'vertical';

export interface OverlayBox {
  /** sel = 선택한 소스, group = 그룹 상자(점선), hint = 에이전트가 넣은 소스(점선) */
  kind: 'sel' | 'group' | 'hint';
  /** 칸 기준 비율 (0~1) */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 회전(도), 선택 상자만 */
  rot?: number;
  label?: string;
  /** 모서리 손잡이 (잠긴 소스는 없음) */
  handles?: boolean;
}

export interface OverlayPayload {
  /** 미리보기 칸 위치 (창 안, CSS 픽셀) */
  region: { x: number; y: number; width: number; height: number };
  boxes: OverlayBox[];
}

const HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent;font-family:'Pretendard','Malgun Gothic',sans-serif}
.b{position:absolute;box-sizing:border-box;border:2px solid #519CFF;transform-origin:center}
.b.d{border-style:dashed}
.l{position:absolute;left:-2px;top:-22px;height:20px;padding:0 8px;border-radius:4px 4px 0 0;background:#519CFF;color:#000;font-size:11px;font-weight:700;line-height:20px;white-space:nowrap}
.h{position:absolute;width:8px;height:8px;background:#fff;border:1px solid #519CFF;box-sizing:border-box}
</style></head><body><div id="r"></div><script>
window.draw=function(boxes){var r=document.getElementById('r');r.textContent='';
boxes.forEach(function(b){var e=document.createElement('div');e.className='b'+(b.kind==='sel'?'':' d');
e.style.left=(b.x*100)+'%';e.style.top=(b.y*100)+'%';e.style.width=(b.w*100)+'%';e.style.height=(b.h*100)+'%';
if(b.rot)e.style.transform='rotate('+b.rot+'deg)';
if(b.label){var l=document.createElement('span');l.className='l';l.textContent=b.label;e.appendChild(l);}
if(b.handles)[['-5px','-5px',0,0],['','-5px','-5px',0],['-5px','',0,'-5px'],['','','-6px','-6px']].forEach(function(p){var h=document.createElement('span');h.className='h';
if(p[0])h.style.left=p[0];if(p[1])h.style.top=p[1];if(p[2])h.style.right=p[2];if(p[3])h.style.bottom=p[3];e.appendChild(h);});
r.appendChild(e);});};
</script></body></html>`;

/** 보낸 값 다듬기: 숫자가 아니거나 너무 많으면 버린다 */
export function cleanPayload(p: unknown): OverlayPayload | null {
  if (!p || typeof p !== 'object') return null;
  const { region, boxes } = p as OverlayPayload;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (!region || ![region.x, region.y, region.width, region.height].every(num) || region.width < 4 || region.height < 4) return null;
  const out: OverlayBox[] = [];
  for (const b of Array.isArray(boxes) ? boxes.slice(0, 40) : []) {
    if (!b || !['sel', 'group', 'hint'].includes(b.kind) || ![b.x, b.y, b.w, b.h].every(num)) continue;
    out.push({
      kind: b.kind,
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      rot: num(b.rot) ? b.rot : undefined,
      label: typeof b.label === 'string' ? b.label.slice(0, 80) : undefined,
      handles: b.handles === true,
    });
  }
  return { region: { x: region.x, y: region.y, width: region.width, height: region.height }, boxes: out };
}

export class SelectionOverlays {
  private wins = new Map<OverlayName, { win: BrowserWindow; ready: boolean; last: OverlayPayload | null }>();
  private hooked: BrowserWindow | null = null;

  update(parent: BrowserWindow, name: OverlayName, payload: OverlayPayload | null) {
    this.hook(parent);
    let o = this.wins.get(name);
    if (!payload || payload.boxes.length === 0) {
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
    const o = { win, ready: false, last: null as OverlayPayload | null };
    win.webContents.once('did-finish-load', () => {
      o.ready = true;
      this.place(parent, o);
    });
    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(HTML)}`);
    win.on('closed', () => this.wins.delete(name));
    this.wins.set(name, o);
    return o;
  }

  /** 칸 위치를 화면 좌표로 바꿔 겹치고 상자를 그린다 */
  private place(parent: BrowserWindow, o: { win: BrowserWindow; ready: boolean; last: OverlayPayload | null }) {
    const p = o.last;
    if (!p || !o.ready || o.win.isDestroyed() || parent.isDestroyed()) return;
    if (parent.isMinimized() || !parent.isVisible()) {
      if (o.win.isVisible()) o.win.hide();
      return;
    }
    const c = parent.getContentBounds();
    // 이름표가 칸 위로 22px 나오므로 위쪽을 조금 넓게 잡고 그만큼 안쪽으로 그린다
    const pad = 24;
    const bounds = { x: Math.round(c.x + p.region.x - pad), y: Math.round(c.y + p.region.y - pad), width: Math.round(p.region.width + pad * 2), height: Math.round(p.region.height + pad * 2) };
    o.win.setBounds(bounds);
    const scaleX = p.region.width / bounds.width;
    const scaleY = p.region.height / bounds.height;
    const ox = pad / bounds.width;
    const oy = pad / bounds.height;
    const boxes = p.boxes.map((b) => ({ ...b, x: ox + b.x * scaleX, y: oy + b.y * scaleY, w: b.w * scaleX, h: b.h * scaleY }));
    void o.win.webContents.executeJavaScript(`window.draw(${JSON.stringify(boxes)})`).catch(() => undefined);
    if (!o.win.isVisible()) o.win.showInactive();
    // 엔진 미리보기 창보다 위에 (미리보기를 다시 만들면 순서가 바뀔 수 있다)
    o.win.moveTop();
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
