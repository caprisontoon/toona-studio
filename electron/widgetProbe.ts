// 위젯 API 분석 창 (직원용, 개발 서버 전용).
// 로그인한 세션(persist:toona-server) 그대로 크리에이터 대시보드를 앱 안의 창으로 열고,
// 그 창이 투네이션 서버와 주고받는 요청·응답·웹소켓 메시지를 Chrome 개발자 도구 프로토콜(CDP)로 기록한다.
// 창을 닫을 때 비밀값을 가린 기록 파일을 저장한다 → 그 파일로 위젯 설정을 받는·저장하는 주소를 알아낸다 (src/api/widgetSettings.ts).
// 가리는 규칙·요약은 src/api/widgetProbe.ts (순수 함수, 단위 시험 있음).
import { BrowserWindow, Menu, app, dialog, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { clip, isToonaHost, makeMasker, pathShape, summarize, type ProbeEntry } from '../src/api/widgetProbe';

export interface ProbeOptions {
  host: string;
  partition: string;
  secrets: Record<string, string | undefined>;
  parent: BrowserWindow | null;
  log: (text: string) => void;
}

export type ProbeResult = { ok: true; path?: string; count: number } | { ok: false; error: string };

/** 처음 여는 화면: 크리에이터 페이지 대시보드 (로그인이 끝나면 넘어가는 곳과 같다. /dashboard는 빈 화면) */
export const PROBE_START_PATH = '/streamer/dashboard';

/** 스크립트 파일은 모두 합쳐 이만큼까지만 담는다 (기록 파일이 너무 커지지 않게) */
const SCRIPT_BUDGET = 15 * 1024 * 1024;
const ENTRY_MAX = 3000;

let current: BrowserWindow | null = null;

export function openWidgetProbe(o: ProbeOptions): Promise<ProbeResult> {
  // 이미 열려 있으면 앞으로 꺼낸다 (최소화했거나 다른 창 뒤에 숨은 경우)
  if (current && !current.isDestroyed()) {
    if (current.isMinimized()) current.restore();
    current.show();
    current.focus();
    return Promise.resolve({ ok: false, error: '분석 창을 앞으로 꺼냈어요. 다 했으면 창 위 [다 했어요]를 눌러 주세요.' });
  }
  const mask = makeMasker(o.secrets);
  const entries: ProbeEntry[] = [];
  const scripts: Record<string, string> = {};
  let scriptBytes = 0;
  let page = '/';
  const pending = new Map<string, ProbeEntry>();
  const sockets = new Map<string, string>();
  /** 가리기 전 주소 (스크립트를 다시 받을 때만 쓴다. 기록에는 남기지 않는다) */
  const rawUrls = new Map<string, string>();
  const startedAt = new Date().toISOString();

  const win = new BrowserWindow({
    width: 1280,
    height: 900,
    // 메인 창에 붙이지 않는다: 붙이면 작업 표시줄 버튼이 없어 최소화했을 때 다시 찾을 수 없다
    title: '위젯 API 분석 — 기록 중',
    webPreferences: { partition: o.partition, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  current = win;
  const wc = win.webContents;
  // 주소 칸이 없는 창이라 길을 잃지 않게 이동 메뉴를 둔다
  const start = `${o.host}${PROBE_START_PATH}`;
  win.setMenu(
    Menu.buildFromTemplate([
      { label: '◀ 뒤로', click: () => wc.navigationHistory.canGoBack() && wc.navigationHistory.goBack() },
      { label: '앞으로 ▶', click: () => wc.navigationHistory.canGoForward() && wc.navigationHistory.goForward() },
      { label: '새로고침', click: () => wc.reload() },
      { label: '대시보드 처음으로', click: () => void wc.loadURL(start) },
      { label: '다 했어요 (저장하고 닫기)', click: () => win.close() },
    ]),
  );
  // page: 요청을 보낸 때의 화면 (응답은 화면을 옮긴 뒤에 끝날 수 있다)
  const push = (e: Omit<ProbeEntry, 'n' | 'at' | 'page'> & { page?: string }) => {
    if (entries.length >= ENTRY_MAX) return;
    entries.push({ ...e, n: entries.length + 1, at: new Date().toISOString(), page: e.page ?? page });
    if (!win.isDestroyed()) win.setTitle(`위젯 API 분석 — 기록 중 (${entries.length}건) · 다 했으면 창을 닫으면 저장해요`);
  };
  const onPage = (url: string) => {
    try {
      const u = new URL(url);
      if (!isToonaHost(u.hostname)) return;
      page = mask.text(u.pathname);
      push({ kind: 'page', url: mask.url(`${u.origin}${u.pathname}`) });
    } catch {
      /* about:blank 등 */
    }
  };
  // 화면 HTML은 길어서, 그 안의 서버 주소·설정 단서(투네이션 주소, /dapi/·/service/ 같은 경로)만 남긴다
  const pushDocument = (e: ProbeEntry, html: string) => {
    const hints = [...html.matchAll(/(?:https?:)?\/\/[^"'\s<>]*toon\.at[^"'\s<>]*|\/(?:dapi|service|streamer|api|integration|widget)\/[^"'\s<>]+/g)].map((m) => m[0]);
    push({ ...e, responseBody: clip(mask.text([...new Set(hints)].join('\n')) || '(단서 없음)', 20_000) });
  };
  // 스크립트: 위젯 설정 주소가 코드 안에 있으므로 따로 모은다 (이름 붙은 비밀값만 가림)
  const pushScript = (e: ProbeEntry, text: string) => {
    const key = e.url ?? '';
    if (!scripts[key] && scriptBytes + text.length <= SCRIPT_BUDGET) {
      scripts[key] = mask.named(text);
      scriptBytes += text.length;
    }
    push({ ...e, responseBody: `(스크립트 ${text.length}자 — scripts에 담음)` });
  };
  wc.on('did-navigate', (_e, url) => onPage(url));
  wc.on('did-navigate-in-page', (_e, url) => onPage(url));
  // 새 창(미리보기·새 탭)은 같은 창에서 연다. 투네이션 밖 주소는 기본 브라우저로
  wc.setWindowOpenHandler(({ url }) => {
    try {
      if (isToonaHost(new URL(url).hostname)) void wc.loadURL(url);
      else void shell.openExternal(url);
    } catch {
      /* 잘못된 주소 */
    }
    return { action: 'deny' };
  });

  try {
    wc.debugger.attach('1.3');
  } catch (e) {
    win.destroy();
    current = null;
    return Promise.resolve({ ok: false, error: `기록 도구를 붙이지 못했어요: ${(e as Error).message}` });
  }
  void wc.debugger.sendCommand('Network.enable', { maxPostDataSize: 65536 });

  wc.debugger.on('message', (_e, method: string, p: Record<string, any>) => {
    try {
      if (method === 'Network.requestWillBeSent') {
        const req = p.request as { url: string; method: string; headers: Record<string, unknown>; postData?: string };
        const u = new URL(req.url);
        if (!isToonaHost(u.hostname) || u.protocol === 'data:') return;
        const type = String(p.type ?? '');
        const entry: ProbeEntry = {
          n: 0,
          at: '',
          page,
          kind: 'request',
          method: req.method,
          url: mask.url(req.url),
          shape: pathShape(mask.url(req.url)),
          resourceType: type,
          requestHeaders: mask.headers(req.headers ?? {}),
          requestBody: req.postData ? clip(mask.text(req.postData), 20_000) : undefined,
        };
        pending.set(p.requestId, entry);
        rawUrls.set(p.requestId, req.url);
      } else if (method === 'Network.responseReceived') {
        let e = pending.get(p.requestId);
        // 화면을 읽으면서 미리 받은 스크립트는 requestWillBeSent 없이 응답만 오기도 한다 → 응답으로 항목을 만든다
        if (!e && p.response?.url) {
          const u = new URL(p.response.url);
          if (!isToonaHost(u.hostname)) return;
          e = { n: 0, at: '', page, kind: 'request', method: 'GET', url: mask.url(p.response.url), shape: pathShape(mask.url(p.response.url)), resourceType: String(p.type ?? '') };
          pending.set(p.requestId, e);
          rawUrls.set(p.requestId, p.response.url);
        }
        if (e) {
          e.status = p.response?.status;
          e.responseType = p.response?.mimeType;
        }
      } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
        const e = pending.get(p.requestId);
        if (!e) return;
        pending.delete(p.requestId);
        if (method === 'Network.loadingFailed') {
          push({ ...e, status: e.status ?? 0, responseBody: `(실패: ${p.errorText ?? '알 수 없음'})` });
          return;
        }
        // 그림·글꼴·스타일은 주소만 남긴다. 요청(XHR·fetch)은 응답 본문까지, 스크립트는 따로 모은다 (위젯 설정 주소를 코드에서 찾기 위해)
        const rawUrl = rawUrls.get(p.requestId);
        rawUrls.delete(p.requestId);
        const wantBody = e.resourceType === 'XHR' || e.resourceType === 'Fetch' || e.resourceType === 'Script' || e.resourceType === 'Document';
        if (!wantBody) return push(e);
        void wc.debugger
          .sendCommand('Network.getResponseBody', { requestId: p.requestId })
          .then((r: { body: string; base64Encoded: boolean }) => {
            const text = r.base64Encoded ? Buffer.from(r.body, 'base64').toString('utf-8') : r.body;
            if (e.resourceType === 'Document') return pushDocument(e, text);
            if (e.resourceType === 'Script') {
              pushScript(e, text);
            } else {
              push({ ...e, responseBody: clip(mask.text(text), 20_000) });
            }
          })
          .catch(() => {
            // 화면 HTML은 다음 요청이 시작되면 못 읽을 때가 있다 → 지금 화면의 HTML로 대신한다
            if (e.resourceType === 'Document' && !win.isDestroyed())
              return void wc
                .executeJavaScript('document.documentElement.outerHTML')
                .then((html: string) => pushDocument(e, html))
                .catch(() => push({ ...e, responseBody: '(본문을 읽지 못함)' }));
            // 미리 받은 스크립트는 본문을 못 읽는다 → 같은 로그인 세션으로 한 번 더 받는다 (스크립트는 정적 파일)
            if (e.resourceType === 'Script' && rawUrl)
              return void session
                .fromPartition(o.partition)
                .fetch(rawUrl)
                .then((r) => r.text())
                .then((text) => pushScript(e, text))
                .catch(() => push({ ...e, responseBody: '(본문을 읽지 못함)' }));
            push({ ...e, responseBody: '(본문을 읽지 못함)' });
          });
      } else if (method === 'Network.webSocketCreated') {
        try {
          if (isToonaHost(new URL(p.url).hostname)) sockets.set(p.requestId, mask.url(p.url));
        } catch {
          /* 무시 */
        }
      } else if (method === 'Network.webSocketFrameSent' || method === 'Network.webSocketFrameReceived') {
        const url = sockets.get(p.requestId);
        if (!url) return;
        const data = String(p.response?.payloadData ?? '');
        if (data === '#ping' || data === '#pong') return;
        push({ kind: method === 'Network.webSocketFrameSent' ? 'ws-send' : 'ws-recv', url, responseBody: clip(mask.text(data), 8000) });
      }
    } catch {
      /* 기록 중 오류는 무시 (분석 창 동작에 영향 없게) */
    }
  });

  // 화면을 못 열면 기록에 남긴다 (빈 화면일 때 원인을 알 수 있게)
  wc.on('did-fail-load', (_e, code, desc, url, isMain) => {
    if (isMain && code !== -3) push({ kind: 'page', url: mask.url(url), responseBody: `(화면을 열지 못함: ${desc})` });
  });
  void wc.loadURL(start);
  o.log('위젯 API 분석 창을 열었어요');

  return new Promise((resolve) => {
    let closing = false;
    win.on('close', (ev) => {
      if (closing) return;
      ev.preventDefault();
      closing = true;
      void (async () => {
        let saved: string | undefined;
        if (entries.length > 0) {
          const ask = await dialog.showMessageBox(win, {
            type: 'question',
            buttons: ['파일로 저장', '저장하지 않고 닫기', '계속 기록'],
            defaultId: 0,
            cancelId: 2,
            title: '위젯 API 분석',
            message: `기록 ${entries.length}건을 파일로 저장할까요?`,
            detail: '알림창 해시·토큰·쿠키는 가려서 저장해요. 저장한 파일을 Claude에게 전달해 주세요.',
          });
          if (ask.response === 2) {
            closing = false;
            return;
          }
          if (ask.response === 0) {
            const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
            const r = await dialog.showSaveDialog(win, {
              defaultPath: path.join(app.getPath('downloads'), `toona-위젯API기록-${stamp}.json`),
              filters: [{ name: 'JSON', extensions: ['json'] }],
            });
            if (!r.canceled && r.filePath) {
              const data = {
                what: '투나 스튜디오 위젯 API 분석 기록',
                app: app.getVersion(),
                host: o.host,
                startedAt,
                exportedAt: new Date().toISOString(),
                legend: mask.legend(),
                summary: summarize(entries),
                entries,
                scripts,
              };
              fs.writeFileSync(r.filePath, JSON.stringify(data, null, 2));
              saved = r.filePath;
              o.log(`위젯 API 분석 기록 저장: ${entries.length}건, 스크립트 ${Object.keys(scripts).length}개`);
            }
          }
        }
        try {
          wc.debugger.detach();
        } catch {
          /* 이미 떨어짐 */
        }
        win.destroy();
        current = null;
        resolve({ ok: true, path: saved, count: entries.length });
      })();
    });
  });
}
