// 위젯 화면: OBS 브라우저 소스가 여는 페이지 (…/index.html?ws=<포트>#/overlay?source=<소스 id>).
// 편집기 미리보기와 같은 React 위젯(SourceView)을 그린다. 데이터는 앱이 웹소켓으로 보내 준다 (electron/overlay.ts).
// 서버·목업 연결(state/app.ts)은 불러오지 않는다: 후원 데이터는 편집기 한 곳에서만 받는다.
import { useEffect, useState } from 'react';
import { dataStore } from '../state/stores';
import { CANVAS, type OverlayState } from '../studio/engineSpec';
import { SourceView } from '../studio/SourceView';
import { studioStore, type StudioSource, type WidgetKind, type WidgetOptions } from '../studio/store';
import type { RemoteData } from '../state/data';

function params() {
  const hashQuery = location.hash.split('?')[1] ?? '';
  return { source: new URLSearchParams(hashQuery).get('source') ?? '', ws: new URLSearchParams(location.search).get('ws') ?? '' };
}

export function OverlayApp() {
  const { source, ws } = params();
  const [src, setSrc] = useState<OverlayState['sources'][string] | null>(null);

  useEffect(() => {
    // 방송 화면에 배경이 비치도록 페이지를 투명하게
    for (const el of [document.documentElement, document.body, document.getElementById('root')]) if (el) el.style.background = 'transparent';
    let sock: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const connect = () => {
      sock = new WebSocket(`ws://127.0.0.1:${ws}/overlay-ws`);
      sock.onmessage = (e) => {
        try {
          const st = JSON.parse(String(e.data)) as OverlayState;
          dataStore.set(st.data as unknown as Partial<RemoteData>);
          studioStore.set({ widgetSettings: st.widgetSettings as Record<WidgetKind, WidgetOptions> });
          setSrc(st.sources[source] ?? null);
        } catch {
          /* 잘못된 메시지는 무시 */
        }
      };
      sock.onclose = () => {
        if (!closed) timer = setTimeout(connect, 2000);
      };
    };
    if (ws) connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      sock?.close();
    };
  }, [source, ws]);

  if (!src) return null;
  const view: StudioSource = { id: source, kind: src.kind, name: '', visible: true, locked: false, x: 0, y: 0, w: src.w, h: src.h, options: src.options };
  // 위젯 글자 크기 단위(cq)가 미리보기와 같도록 1920×1080 기준 화면을 만들고 그 왼쪽 위에 소스 칸을 둔다
  return (
    <div style={{ position: 'fixed', left: 0, top: 0, width: CANVAS.width, height: CANVAS.height, containerType: 'size', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: `${src.w * 100}%`, height: `${src.h * 100}%` }}>
        <SourceView src={view} />
      </div>
    </div>
  );
}
