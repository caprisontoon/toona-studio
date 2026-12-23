// 투네이션 서버(기본: 개발 서버 https://dev.toon.at) 연동 — 설치형 메인 프로세스.
// 기존 설치형 리모컨과 같은 방식으로 통신한다 (브라우저 CORS 제약이 없는 메인 프로세스에서 호출).
//  - 로그인: 투네이션 웹 로그인 창(캡차·SNS는 웹페이지가 처리) → 쿠키로 /service/login/session → 알림창 해시
//           또는 웹 리모컨 주소(/widget/controller/{hash})
//  - 요청: 알림 목록·리모컨 설정 받기, 일시정지·건너뛰기·볼륨·켜기/끄기 명령 보내기
//  - 실시간: wss://…/base64({auth: 해시, service:"alertcontroller"}), 12초마다 #ping
//  - 연동 기록: 요청·응답·웹소켓 메시지를 최근 400개까지 보관하고, 비밀값을 가려 파일로 내보낸다
// 응답을 리모컨 화면 상태로 바꾸는 일은 렌더러(src/api/serverBackend.ts)가 한다.
import { BrowserWindow, app, dialog, net, safeStorage, session, type Session } from 'electron';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { openWidgetProbe, type ProbeResult } from './widgetProbe';
import {
  CLOSE_REASON,
  isProductionHost,
  DEFAULT_SERVER_HOST,
  PATHS,
  encodeMultipart,
  fillPath,
  findSocketBase,
  maskSecrets,
  channelsFrom,
  parseControllerUrl,
  parseLoginSession,
  socketUrl,
  type HttpResult,
  type LoginResult,
  type ServerCommand,
  type ServerEvent,
  type ServerFetch,
  type ServerInfo,
  type ServerCall,
  type ServerSession,
} from '../src/api/toonaServer';

const PARTITION = 'persist:toona-server';
/** 로그인 직후 세션 확인: 바로 한 번, 그 뒤 잠깐씩 기다리며 다시 (모두 약 11초) */
/** 기록용: 응답 모양만 (값은 남기지 않는다) */
function describeBody(b: unknown): string {
  if (b === null || b === undefined) return '빈 응답';
  if (typeof b === 'string') return `페이지 ${b.length}자`;
  if (typeof b === 'object') return `JSON 키: ${Object.keys(b as object).slice(0, 12).join(', ') || '(없음)'}`;
  return typeof b;
}
/** 서버가 보낸 안내 문구가 있으면 꺼낸다 */
function serverMessage(b: unknown): string {
  if (!b || typeof b !== 'object') return '';
  const r = b as Record<string, unknown>;
  const m = [r.message, r.msg, r.error, r.reason].find((x) => typeof x === 'string' && x.trim());
  return typeof m === 'string' ? m.trim().slice(0, 120) : '';
}
/** 로그인 뒤 페이지가 다 뜬 다음 세션을 묻기 전에 기다리는 시간 (리모컨 2.17.x와 같음) */
const SESSION_SETTLE_MS = 1500;
const SESSION_RETRY_MS = [0, 400, 700, 1200, 2000, 3000, 4000];
const PING_MS = 12_000;
const RECONNECT_MS = 10_000;
const LOG_MAX = 400;

interface Saved {
  host: string;
  /** 통합 API 주소 (크루 후원 등). 비우면 서버 주소에서 정한다 */
  apiHost?: string;
  /** 직접 지정한 웹소켓 주소 (비우면 자동으로 찾는다) */
  wsBase: string;
  /** 자동으로 찾아 연결에 성공했던 주소 */
  wsDetected?: string;
  /** 로그인 세션 (safeStorage로 암호화한 base64) */
  session?: string;
}

interface LogEntry {
  at: string;
  kind: 'http' | 'ws' | 'info';
  text: string;
  body?: string;
}

export class ToonaServer {
  private file = path.join(app.getPath('userData'), 'toona-server.json');
  private saved: Saved = { host: DEFAULT_SERVER_HOST, wsBase: '' };
  private sess: ServerSession | null = null;
  private ws: WebSocket | null = null;
  private pingTimer: NodeJS.Timeout | undefined;
  private retryTimer: NodeJS.Timeout | undefined;
  private missedPongs = 0;
  private socketWanted = false;
  private log: LogEntry[] = [];
  private loginWin: BrowserWindow | null = null;
  /** 로그아웃 때 지우는 쿠키·저장소 정리. 끝나기 전에 다시 로그인하면 새 로그인 쿠키까지 지워지므로 기다린다 */
  private clearing: Promise<void> | null = null;

  constructor(private emit: (ev: ServerEvent) => void) {
    try {
      this.saved = { ...this.saved, ...JSON.parse(fs.readFileSync(this.file, 'utf-8')) };
    } catch {
      /* 처음 실행 */
    }
    if (this.saved.session) {
      try {
        const raw = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(this.saved.session, 'base64')) : Buffer.from(this.saved.session, 'base64').toString();
        this.sess = JSON.parse(raw);
      } catch {
        this.sess = null;
      }
    }
  }

  private get ses(): Session {
    return session.fromPartition(PARTITION);
  }

  private persist() {
    try {
      fs.writeFileSync(this.file, JSON.stringify(this.saved, null, 2));
    } catch {
      /* 저장 실패는 무시 (다음 실행에 다시 로그인) */
    }
  }

  /** 로그인 직후: 연결된 방송 채널(채팅용)을 받아 세션에 넣는다 */
  async refreshChannels() {
    if (!this.sess) return;
    try {
      const r = await this.request(this.url('/service/login/linked_accounts/{hash}'), { method: 'POST', form: {} });
      const channels = channelsFrom(r.body);
      if (this.sess) this.saveSession({ ...this.sess, channels });
    } catch {
      /* 채널 없이 둔다 (채팅만 연결되지 않는다) */
    }
  }

  private saveSession(s: ServerSession | null) {
    this.sess = s;
    if (!s) delete this.saved.session;
    else {
      const raw = JSON.stringify(s);
      // 알림창 해시·토큰은 비밀값: 암호화할 수 없으면(리눅스 평문 저장 등) 디스크에 남기지 않는다 (다음 실행에 다시 로그인)
      if (canEncrypt()) this.saved.session = safeStorage.encryptString(raw).toString('base64');
      else delete this.saved.session;
    }
    this.persist();
  }

  info(): ServerInfo {
    return { host: this.saved.host, wsBase: this.saved.wsBase, apiHost: this.saved.apiHost ?? '', apiDefault: defaultApiHost(this.saved.host), loggedIn: !!this.sess, method: this.sess?.method, linktag: this.sess?.linktag, hasToken: !!this.sess?.jwt, channels: this.sess?.channels ?? {} };
  }

  /** 위젯 페이지 주소를 만들 계정 정보. 메인 프로세스 안에서만 쓴다 (화면으로 돌려주지 않음) */
  widgetAccount() {
    return this.sess ? { host: this.saved.host, hash: this.sess.hash } : null;
  }

  /** 서버 주소 바꾸기. 주소가 바뀌면 로그인 세션은 지운다 */
  configure(host: string, wsBase: string, apiHost?: string) {
    const h = normalizeHost(host) ?? DEFAULT_SERVER_HOST;
    const w = wsBase.trim().replace(/\/+$/, '');
    if (w && !/^wss?:\/\//.test(w)) throw new Error('웹소켓 주소는 wss:// 로 시작해야 합니다.');
    if (h !== this.saved.host) {
      this.logout();
      delete this.saved.wsDetected;
    }
    this.saved.host = h;
    this.saved.wsBase = w;
    if (apiHost !== undefined) {
      const a = normalizeHost(apiHost) ?? '';
      // 토큰을 실어 보내는 주소가 바뀌면 로그인을 다시 받는다 (오타·낯선 주소로 토큰이 가지 않게)
      if (a !== (this.saved.apiHost ?? '') && this.sess) this.logout();
      this.saved.apiHost = a;
    }
    this.persist();
    return this.info();
  }

  // ------------------------------------------------------------------ 기록

  private record(kind: LogEntry['kind'], text: string, body?: unknown) {
    const secrets = [this.sess?.hash, this.sess?.jwt];
    let b: string | undefined;
    if (body !== undefined) {
      b = typeof body === 'string' ? body : JSON.stringify(body);
      if (b.length > 8000) b = `${b.slice(0, 8000)}…(${b.length}자 중 8000자)`;
      b = maskSecrets(b, secrets);
    }
    this.log.unshift({ at: new Date().toISOString(), kind, text: maskFields(maskSecrets(text, secrets)), body: b && maskFields(b) });
    if (this.log.length > LOG_MAX) this.log.length = LOG_MAX;
  }

  async exportLog(parent: BrowserWindow | null): Promise<{ ok: boolean; path?: string }> {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    const opts = { defaultPath: path.join(app.getPath('downloads'), `toona-연동기록-${stamp}.json`), filters: [{ name: 'JSON', extensions: ['json'] }] };
    const r = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return { ok: false };
    const data = {
      app: app.getVersion(),
      exportedAt: new Date().toISOString(),
      host: this.saved.host,
      wsBase: this.saved.wsBase || this.saved.wsDetected || '(자동)',
      loggedIn: !!this.sess,
      loginMethod: this.sess?.method,
      socket: this.ws ? ['연결 중', '연결됨', '끊는 중', '끊김'][this.ws.readyState] : '없음',
      entries: this.log,
    };
    fs.writeFileSync(r.filePath, JSON.stringify(data, null, 2));
    return { ok: true, path: r.filePath };
  }

  // ------------------------------------------------------------------ HTTP

  private url(p: string, vars: Record<string, string | number> = {}) {
    return this.saved.host + fillPath(p, { hash: this.sess?.hash ?? '', ...vars });
  }

  /** 통합 API 주소: 직접 지정한 값 → 운영 api.toon.at, 개발 devapi.toon.at(확인됨), 스테이징 stgapi.toon.at */
  apiBase(): string {
    if (this.saved.apiHost) return this.saved.apiHost;
    return defaultApiHost(this.saved.host);
  }

  request(
    url: string,
    o: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; form?: Record<string, unknown>; json?: unknown; multipart?: Record<string, string>; headers?: Record<string, string>; binary?: boolean; noAuth?: boolean } = {},
  ): Promise<HttpResult & { buffer?: Buffer; fileName?: string }> {
    // 설정한 서버·통합 API 주소로만 보낸다
    if (!url.startsWith(`${this.saved.host}/`) && !url.startsWith(`${this.apiBase()}/`)) return Promise.reject(new Error(`허용되지 않은 주소: ${url}`));
    const method = o.method ?? (o.form || o.multipart || o.json !== undefined ? 'POST' : 'GET');
    const boundary = `----ToonaStudio${randomBytes(12).toString('hex')}`;
    const body = o.json !== undefined ? JSON.stringify(o.json) : o.multipart ? encodeMultipart(o.multipart, boundary) : o.form ? encodeForm(o.form) : undefined;
    // 위젯 설정은 길고 개인 문구가 들어 있어 기록에는 칸 이름만 남긴다
    const sent = o.multipart ? `폼 칸: ${Object.keys(o.multipart).join(', ')} · ${body?.length}자` : body?.slice(0, 2000);
    return new Promise((resolve, reject) => {
      // no-store: 계정 정보가 든 답이 디스크 캐시에 남지 않게 한다
      const req = net.request({ url, method, session: this.ses, useSessionCookies: true, cache: 'no-store' });
      req.setHeader('Content-Type', o.json !== undefined ? 'application/json; charset=UTF-8' : o.multipart ? `multipart/form-data; boundary=${boundary}` : 'application/x-www-form-urlencoded; charset=UTF-8');
      req.setHeader('Accept', o.binary ? '*/*' : 'application/json, text/plain, */*');
      if (this.sess?.jwt && !o.noAuth) req.setHeader('Authorization', `Bearer ${this.sess.jwt}`);
      for (const [k, v] of Object.entries(o.headers ?? {})) req.setHeader(k, v);
      const timer = setTimeout(() => req.abort(), 15_000);
      req.on('response', (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => {
          clearTimeout(timer);
          const buf = Buffer.concat(chunks);
          if (o.binary && res.statusCode === 200) {
            const cd = String(res.headers['content-disposition'] ?? '');
            const fileName = /filename\*=UTF-8''([^;]+)/i.exec(cd)?.[1] ?? /filename="?([^";]+)"?/i.exec(cd)?.[1];
            this.record('http', `${method} ${url} → ${res.statusCode} (파일 ${buf.length}바이트)`);
            return resolve({ status: res.statusCode, body: null, buffer: buf, fileName: fileName ? decodeURIComponent(fileName) : undefined });
          }
          const text = buf.toString('utf-8');
          let parsed: unknown = text;
          try {
            parsed = text ? JSON.parse(text) : null;
          } catch {
            /* HTML 등은 문자열 그대로 */
          }
          this.record('http', `${method} ${url} → ${res.statusCode}${sent ? ` (보냄: ${sent})` : ''}`, parsed);
          resolve({ status: res.statusCode, body: parsed });
        });
      });
      req.on('error', (err) => {
        clearTimeout(timer);
        this.record('http', `${method} ${url} → 오류 ${err.message}`);
        reject(err);
      });
      req.on('abort', () => {
        clearTimeout(timer);
        this.record('http', `${method} ${url} → 시간 초과`);
        reject(new Error('서버 응답이 없습니다 (15초).'));
      });
      req.end(body);
    });
  }

  /** 투네이션 도메인의 텍스트 받기 (그림 후원 획 데이터 등). 쿠키·토큰은 보내지 않는다 */
  fetchText(url: string): Promise<string | null> {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return Promise.resolve(null);
    }
    const sameServer = u.origin === new URL(this.saved.host).origin;
    if (!sameServer && (u.protocol !== 'https:' || !/(^|\.)(toon\.at|toona\.xyz)$/.test(u.hostname))) return Promise.resolve(null);
    return new Promise((resolve) => {
      const req = net.request({ url: u.toString(), method: 'GET' });
      const timer = setTimeout(() => req.abort(), 15_000);
      req.on('response', (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => {
          clearTimeout(timer);
          this.record('http', `GET ${u.origin}${u.pathname} → ${res.statusCode} (${chunks.reduce((n, c) => n + c.length, 0)}바이트)`);
          resolve(res.statusCode === 200 ? Buffer.concat(chunks).toString('utf-8') : null);
        });
      });
      req.on('error', () => resolve(null));
      req.on('abort', () => resolve(null));
      req.end();
    });
  }

  /**
   * 범용 요청 (2단계 위젯). 경로는 정해진 접두어만 허용하고, {hash}는 로그인 세션의 해시로 채운다.
   * download가 있으면 응답을 파일로 저장한다 (저장 창).
   */
  async call(c: ServerCall, parent: BrowserWindow | null): Promise<HttpResult & { saved?: string }> {
    if (!this.sess) throw new Error('로그인이 필요합니다.');
    if (!CALL_PREFIXES.some((p) => c.path.startsWith(p))) throw new Error(`허용되지 않은 경로: ${c.path}`);
    const base = c.base === 'api' ? this.apiBase() : this.saved.host;
    const url = base + fillPath(c.path, { hash: this.sess.hash, ...(c.vars ?? {}) });
    // 폼 값 '{hash}'는 세션 해시로 채운다 (렌더러는 해시를 모른다)
    const form = c.form ? Object.fromEntries(Object.entries(c.form).map(([k, v]) => [k, v === '{hash}' ? this.sess!.hash : v])) : undefined;
    const r = await this.request(url, { method: c.method, form, json: c.json, multipart: c.multipart, binary: !!c.download });
    if (!c.download || !r.buffer) return { status: r.status, body: r.body };
    const opts = { defaultPath: path.join(app.getPath('downloads'), r.fileName ?? c.download), filters: [{ name: '파일', extensions: [path.extname(r.fileName ?? c.download).slice(1) || '*'] }] };
    const d = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts);
    if (d.canceled || !d.filePath) return { status: r.status, body: null };
    fs.writeFileSync(d.filePath, r.buffer);
    return { status: r.status, body: null, saved: d.filePath };
  }

  /** 로그인된 상태에서 데이터 받기 */
  async fetch(what: ServerFetch): Promise<HttpResult> {
    if (!this.sess && what !== 'notice') throw new Error('로그인이 필요합니다.');
    return this.request(this.url(PATHS[what]));
  }

  async command(c: ServerCommand): Promise<HttpResult> {
    if (!this.sess) throw new Error('로그인이 필요합니다.');
    switch (c.name) {
      case 'pause':
        return this.request(this.url(PATHS.switchAlert), { form: { type: c.type, on: c.on ? 1 : 0 } });
      case 'switch':
        return this.request(this.url(PATHS.switchAlert), { form: { type: c.type, on: c.on ? 1 : 0, platform_version: '' } });
      case 'volume':
        return this.request(this.url(PATHS.volumeSet), { form: { type: c.type, volume: Math.round(c.value) } });
      case 'skip':
        return this.request(this.url(c.path));
      case 'replay':
        return this.request(this.url(PATHS.replay, { hash: c.time, type: c.replayType }), { method: 'POST', form: {} });
      case 'block': {
        // 개발 서버는 block 값을 숫자(1/0)로 읽는다 ('true'를 보내면 FormatException).
        // 기존 앱은 true/false를 보냈으므로, 숫자가 거절되면 true/false로 한 번 더 보낸다
        const r = await this.request(this.url(PATHS.blockDonator, { block: c.on ? '1' : '0', acc: c.acc }));
        const bad = r.status >= 400 || (typeof r.body === 'string' && /Exception/.test(r.body));
        return bad ? this.request(this.url(PATHS.blockDonator, { block: String(c.on), acc: c.acc })) : r;
      }
    }
  }

  // ------------------------------------------------------------------ 로그인

  /** 투네이션 웹 로그인 창. 로그인이 끝나 크리에이터 페이지로 넘어가면 세션을 받아 창을 닫는다 */
  /**
   * 위젯 API 분석 창 (직원용, 개발 서버 전용): 로그인한 세션으로 크리에이터 대시보드를 열고 요청을 기록한다.
   * 해시를 알아야 기록에서 가릴 수 있어 로그인이 필요하다. 운영 서버는 설정 변경이 실제 방송에 반영되므로 막는다.
   */
  openWidgetProbe(parent: BrowserWindow | null): Promise<ProbeResult> {
    if (!this.sess) return Promise.resolve({ ok: false, error: '먼저 투네이션에 로그인해 주세요.' });
    if (isProductionHost(this.saved.host)) return Promise.resolve({ ok: false, error: '개발 서버에서만 쓸 수 있어요. 운영 서버에서는 설정을 바꾸면 실제 방송에 반영돼요.' });
    return openWidgetProbe({
      site: 'toona',
      host: this.saved.host,
      partition: PARTITION,
      secrets: { hash: this.sess.hash, jwt: this.sess.jwt },
      parent,
      log: (t) => this.record('info', t),
    });
  }

  async loginWithWeb(parent: BrowserWindow | null): Promise<LoginResult> {
    if (this.loginWin && !this.loginWin.isDestroyed()) {
      this.loginWin.focus();
      return { ok: false, error: '로그인 창이 이미 열려 있습니다.' };
    }
    if (this.clearing) {
      this.record('info', '로그아웃 정리가 끝나기를 기다린 뒤 로그인 창을 엽니다');
      await this.clearing;
    }
    const host = new URL(this.saved.host);
    // 로그아웃으로 쿠키를 지운 뒤 첫 로그인은 서버 세션이 만들어지지 않는 일이 있었다 (리모컨 2026-12-04 연동 기록:
    // 대시보드는 로그인된 채로 /service/login/session이 계속 {} → 같은 창에서 한 번 더 로그인하면 성공).
    // 서버 세션 쿠키가 없을 때 로그인하면 로그인 정보가 서버 세션에 묶이지 않는 것으로 보여, 로그인 전에 세션 쿠키를 먼저 받아 둔다
    await this.recordCookies('로그인 창 열기 전');
    try {
      // 서버에 닿지 않으면 로그인 창이 늦게 뜨지 않도록 3초까지만 기다린다 (접속 오류 안내는 로그인 창이 한다)
      await Promise.race([this.request(`${this.saved.host}${PATHS.loginSession}`, { noAuth: true }), new Promise((_, rej) => setTimeout(() => rej(new Error('3초 안에 응답 없음')), 3000))]);
    } catch (e) {
      this.record('info', `로그인 전 세션 준비 실패: ${(e as Error).message}`);
    }
    await this.recordCookies('세션 준비 뒤');
    return new Promise((resolve) => {
      let done = false;
      // 세션 없이 대시보드까지 간 경우, 창을 닫지 않고 로그인 화면으로 한 번 되돌려 다시 로그인하게 한다
      let relogged = false;
      const finish = (r: LoginResult) => {
        if (done) return;
        done = true;
        this.ses.webRequest.onCompleted(null);
        if (this.loginWin && !this.loginWin.isDestroyed()) this.loginWin.close();
        this.loginWin = null;
        resolve(r);
      };
      const win = new BrowserWindow({
        width: 480,
        height: 780,
        parent: parent ?? undefined,
        title: `투네이션 로그인 (${host.host})`,
        autoHideMenuBar: true,
        webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true },
      });
      this.loginWin = win;
      // 진단용 기록: 로그인 창이 지나가는 페이지와 요청 결과 (주소는 호스트·경로만, 쿼리는 남기지 않는다)
      const wcId = win.webContents.id;
      this.ses.webRequest.onCompleted({ urls: ['*://*/*'] }, (d) => {
        if (d.webContentsId !== wcId || !['mainFrame', 'subFrame', 'xhr'].includes(d.resourceType)) return;
        let where = d.url;
        try {
          const x = new URL(d.url);
          where = `${x.host}${x.pathname}`;
        } catch {
          /* 그대로 */
        }
        this.record('info', `로그인 창 ${d.resourceType === 'mainFrame' ? '페이지' : '요청'}: ${d.method} ${where} → ${d.statusCode}`);
      });
      // SNS 로그인 팝업은 같은 세션의 새 창으로 연다
      win.webContents.setWindowOpenHandler(() => ({
        action: 'allow',
        overrideBrowserWindowOptions: { parent: win, autoHideMenuBar: true, webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true } },
      }));
      let checking = false;
      const check = async (raw: string) => {
        let u: URL;
        try {
          u = new URL(raw);
        } catch {
          return;
        }
        if (u.host !== host.host) return;
        if (u.pathname.startsWith('/streamer/login') && u.searchParams.get('error') === '10') {
          return finish({ ok: false, error: '탈퇴 신청한 계정입니다. 투네이션 웹사이트에서 계정을 복구한 뒤 다시 로그인해 주세요.' });
        }
        // 로그인이 끝나면 /streamer/… (대시보드 등)로 넘어간다. SNS 로그인이 돌아오는 /streamer/redirect는 세션을 만드는 중이라 다음 페이지를 기다린다
        if (!u.pathname.startsWith('/streamer') || u.pathname.startsWith('/streamer/login') || u.pathname.startsWith('/streamer/redirect') || checking) return;
        checking = true;
        this.record('info', `로그인 창 이동: ${u.origin}${u.pathname}`);
        void this.recordCookies('로그인 뒤');
        // 로그인 정보를 확인하는 동안(1~2초) 크리에이터 페이지가 보이지 않게 창을 숨긴다. 확인에 실패해 창을 계속 쓸 때만 다시 보여 준다
        if (!win.isDestroyed()) win.hide();
        const showAgain = () => {
          if (!done && !win.isDestroyed()) win.show();
        };
        try {
          // 페이지가 스스로 로그인 마무리(쿠키 정리·로그인 확인)를 끝낼 때까지 기다렸다가 묻는다.
          // 너무 일찍 /service/login/session을 부르면 개발 서버에서 막 만든 로그인이 풀리는 일이 있었다 (리모컨 2026-12-04 연동 기록:
          // 대시보드 이동 0.02초 뒤에 물으면 그 뒤로 계속 {} → 페이지도 로그인 화면으로, 페이지가 먼저 끝난 뒤 물으면 정상)
          if (!win.isDestroyed() && win.webContents.isLoading()) {
            await new Promise<void>((r) => {
              const t = setTimeout(r, 10_000);
              win.webContents.once('did-finish-load', () => {
                clearTimeout(t);
                r();
              });
            });
          }
          await new Promise((r) => setTimeout(r, SESSION_SETTLE_MS));
          if (done) return;
          // 로그인 직후에는 서버가 세션을 만드는 중이라 첫 요청에 세션이 없을 수 있다 → 잠깐씩 기다리며 다시 묻는다
          let last: HttpResult | null = null;
          for (const wait of SESSION_RETRY_MS) {
            if (done) return;
            if (wait) await new Promise((r) => setTimeout(r, wait));
            if (done) return;
            // 새 로그인이므로 이전 세션의 토큰은 보내지 않는다 (쿠키로만 확인)
            last = await this.request(`${this.saved.host}${PATHS.loginSession}`, { noAuth: true });
            const s = parseLoginSession(last.body);
            if (s) {
              this.saveSession(s);
              this.record('info', `로그인 성공 (웹, linktag=${s.linktag ?? '-'}, ${SESSION_RETRY_MS.indexOf(wait) + 1}번째 확인)`);
              return finish({ ok: true });
            }
            // 로그인 창 페이지에서 직접 물어본다 (창이 가진 쿠키 그대로). 앱 쪽 요청과 결과가 다르면 기록에 남긴다
            const viaPage = win.isDestroyed()
              ? null
              : await win.webContents.executeJavaScript(`fetch(${JSON.stringify(PATHS.loginSession)}, { credentials: 'include' }).then((r) => r.json()).catch(() => null)`, true).catch(() => null);
            const s2 = parseLoginSession(viaPage);
            if (s2) {
              this.saveSession(s2);
              this.record('info', `로그인 성공 (웹, 로그인 창에서 확인, linktag=${s2.linktag ?? '-'}, ${SESSION_RETRY_MS.indexOf(wait) + 1}번째 확인)`);
              return finish({ ok: true });
            }
            // 해시가 없는 JSON이 와도 서버가 세션을 만드는 중일 수 있어 끝까지 다시 확인한다 (실제 개발 서버에서 간헐적으로 발생)
            this.record('info', `세션 확인 ${SESSION_RETRY_MS.indexOf(wait) + 1}/${SESSION_RETRY_MS.length}: 해시 없음 (HTTP ${last.status}, ${describeBody(last.body)})`);
          }
          const isObject = !!last?.body && typeof last.body === 'object';
          this.record('info', `세션 없음 (${u.pathname}, HTTP ${last?.status}, ${isObject ? 'JSON' : '페이지'})`);
          await this.recordCookies('세션 없음');
          // 빈 세션({})이면 이번 로그인이 서버 세션에 묶이지 않은 것. 이제는 세션 쿠키가 생겼으니 같은 창에서 한 번 더 로그인하게 한다
          const empty = isObject && !Array.isArray(last!.body) && Object.keys(last!.body as object).length === 0;
          if (empty && !relogged && !win.isDestroyed()) {
            relogged = true;
            this.record('info', '빈 세션 → 로그인 화면으로 되돌려 한 번 더 로그인 요청');
            win.webContents.once('did-finish-load', () => {
              if (win.isDestroyed()) return;
              void win.webContents.executeJavaScript(bannerScript('로그인 확인이 끝나지 않았어요. 한 번만 더 로그인해 주세요.'), true).catch(() => undefined);
            });
            void win.loadURL(`${this.saved.host}${PATHS.loginPage}`);
            showAgain();
            return;
          }
          if (isObject) {
            const msg = serverMessage(last!.body);
            return finish({ ok: false, error: `로그인은 되었지만 크리에이터(알림창) 정보를 받지 못했습니다. 크리에이터 계정인지 확인해 주세요.${msg ? ` (서버: ${msg})` : ''} 크리에이터 계정이 맞다면 다시 로그인해 주시고, 계속되면 로그인 화면 아래 [연동 기록 저장]으로 기록을 보내 주세요.` });
          }
          // 세션 대신 페이지가 온다 = 아직 로그인되지 않음
          if (u.pathname.startsWith('/streamer/dashboard')) {
            return finish({ ok: false, error: '로그인 상태를 확인하지 못했습니다. 잠시 뒤 다시 로그인해 주세요. 계속되면 로그인 화면 아래 [연동 기록 저장]으로 기록을 보내 주세요.' });
          }
          // 대시보드가 아닌 중간 페이지면 창을 닫지 않고 다음 이동을 기다린다
          showAgain();
        } catch (e) {
          finish({ ok: false, error: `세션을 받지 못했습니다: ${(e as Error).message}` });
        } finally {
          checking = false;
        }
      };
      win.webContents.on('did-navigate', (_e, url) => void check(url));
      win.webContents.on('did-navigate-in-page', (_e, url) => void check(url));
      win.webContents.on('did-fail-load', (_e, code, desc, url, isMain) => {
        if (isMain && code !== -3) {
          this.record('info', `로그인 창 불러오기 실패: ${desc} (${url})`);
          let failed = host.host;
          try {
            failed = new URL(url).host || host.host;
          } catch {
            /* 주소를 못 읽으면 서버 주소로 안내 */
          }
          finish({ ok: false, error: `${failed}에 접속할 수 없습니다 (${desc}). ${failed === host.host ? '사내망에 연결되어 있는지 확인해 주세요.' : '인터넷 연결을 확인해 주세요.'}` });
        }
      });
      win.on('closed', () => finish({ ok: false, error: '로그인 창을 닫았습니다.' }));
      void win.loadURL(`${this.saved.host}${PATHS.loginPage}`);
    });
  }

  /** 진단용: 서버 주소에 붙는 쿠키 이름만 기록한다 (값은 남기지 않는다) */
  private async recordCookies(when: string) {
    try {
      const list = await this.ses.cookies.get({ url: this.saved.host });
      const names = [...new Set(list.map((c) => c.name))].sort();
      this.record('info', `쿠키(${when}): ${names.length ? names.join(', ') : '없음'}`);
    } catch {
      /* 기록 실패는 무시 */
    }
  }

  /** 웹 리모컨 주소로 연결: 주소의 서버로 바꾸고 해시를 세션으로 쓴다. 알림 목록을 받아 보고 맞는지 확인한다 */
  async loginWithController(input: string): Promise<LoginResult> {
    const c = parseControllerUrl(input);
    if (!c) return { ok: false, error: '웹 리모컨 주소(https://…/widget/controller/…)를 확인해 주세요.' };
    const prev = { saved: { ...this.saved }, sess: this.sess };
    // 확인하는 동안만 새 주소·해시를 쓴다. 기존 실시간 연결은 확인이 끝난 뒤에 끊는다
    if (c.host !== this.saved.host) {
      this.saved.host = c.host;
      delete this.saved.wsDetected;
      this.saved.wsBase = '';
    }
    this.sess = { hash: c.hash, method: 'controller' };
    try {
      const r = await this.request(this.url(PATHS.alertList));
      const ok = r.status === 200 && !!r.body && typeof r.body === 'object' && Array.isArray((r.body as { list?: unknown }).list);
      if (!ok) throw new Error(r.status === 200 ? '알림 목록을 받지 못했습니다. 주소를 확인해 주세요.' : `서버 응답 ${r.status}`);
    } catch (e) {
      // 실패하면 서버 주소·웹소켓 주소·세션을 그대로 되돌린다
      this.saved = prev.saved;
      this.sess = prev.sess;
      return { ok: false, error: `연결하지 못했습니다: ${(e as Error).message}` };
    }
    this.disconnect();
    this.saveSession({ hash: c.hash, method: 'controller' });
    this.record('info', `연결 성공 (웹 리모컨 주소, ${c.host})`);
    return { ok: true };
  }

  logout() {
    this.disconnect();
    this.saveSession(null);
    // 로그인 쿠키·저장소를 지운다. 오래 걸릴 수 있어(캐시 포함 시) 캐시는 빼고, 끝날 때까지 다음 로그인 창을 열지 않는다
    const started = Date.now();
    const p: Promise<void> = this.ses
      .clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage'] })
      .catch(() => undefined)
      .then(() => {
        this.record('info', `로그아웃: 로그인 정보 지움 (${Date.now() - started}ms)`);
        if (this.clearing === p) this.clearing = null;
      });
    this.clearing = p;
    this.record('info', '로그아웃');
  }

  // ------------------------------------------------------------------ 웹소켓

  private async socketCandidates(): Promise<string[]> {
    if (this.saved.wsBase) return [this.saved.wsBase];
    const list: string[] = [];
    if (this.saved.wsDetected) list.push(this.saved.wsDetected);
    const host = new URL(this.saved.host).host;
    // 확인된 주소: 운영 wss://ws.toon.at, 개발 서버 wss://dev.toon.at:8444 (웹 리모컨이 쓰는 주소)
    if (host === 'toon.at') list.push('wss://ws.toon.at');
    if (/^(dev\d*|stg)\.toon\.at$/.test(host)) list.push(`wss://${host}:8444`);
    // 웹 리모컨 페이지에 들어 있는 웹소켓 주소를 찾는다
    try {
      const r = await this.request(this.url(PATHS.controllerPage));
      const found = typeof r.body === 'string' ? findSocketBase(r.body) : null;
      if (found) list.push(found);
    } catch {
      /* 다음 후보 */
    }
    const sub = host.split('.')[0];
    const rest = host.split('.').slice(1).join('.');
    if (sub && rest) list.push(`wss://${sub}-ws.${rest}`, `wss://ws-${sub}.${rest}`, `wss://${sub}ws.${rest}`, `wss://ws.${host}`, `wss://${host}`);
    return [...new Set(list)];
  }

  /** 연결 시도 번호: 연결 중에 로그아웃하거나 다시 연결하면 앞선 시도는 버린다 (연결이 둘 남거나 로그아웃 뒤에도 남지 않게) */
  private connGen = 0;

  async connect() {
    if (!this.sess) return;
    const gen = ++this.connGen;
    // 이전 연결이 남아 있으면 닫고 새로 연결한다
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    this.ws?.removeAllListeners();
    this.ws?.terminate();
    this.ws = null;
    this.socketWanted = true;
    const candidates = await this.socketCandidates();
    for (const base of candidates) {
      if (!this.socketWanted || gen !== this.connGen) return;
      const ok = await this.open(base, gen);
      if (ok) {
        if (!this.saved.wsBase && this.saved.wsDetected !== base) {
          this.saved.wsDetected = base;
          this.persist();
        }
        return;
      }
    }
    if (!this.socketWanted || gen !== this.connGen) return;
    this.emit({ type: 'socket', state: 'closed', message: `실시간 연결 주소를 찾지 못했습니다 (시도: ${candidates.join(', ')}). 설정에서 웹소켓 주소를 직접 입력할 수 있습니다.` });
    this.retryTimer = setTimeout(() => void this.connect(), RECONNECT_MS * 3);
  }

  private open(base: string, gen: number): Promise<boolean> {
    return new Promise((resolve) => {
      if (!this.sess) return resolve(false);
      const url = socketUrl(base, this.sess.hash);
      this.emit({ type: 'socket', state: 'connecting', url: base });
      this.record('ws', `연결 시도 ${base}/…`);
      const ws = new WebSocket(url, { headers: { Origin: this.saved.host }, handshakeTimeout: 6000 });
      let opened = false;
      ws.on('open', () => {
        if (gen !== this.connGen || !this.socketWanted) {
          // 연결되는 동안 로그아웃했거나 새 연결을 시작함 → 이 연결은 버린다
          ws.removeAllListeners();
          ws.terminate();
          return resolve(false);
        }
        opened = true;
        this.ws = ws;
        this.missedPongs = 0;
        this.record('ws', `연결됨 ${base}`);
        this.emit({ type: 'socket', state: 'open', url: base });
        clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          if (++this.missedPongs > 3) {
            this.record('ws', '#pong 응답 없음 → 다시 연결');
            ws.terminate();
            return;
          }
          ws.send('#ping');
        }, PING_MS);
        resolve(true);
      });
      ws.on('message', (raw) => {
        const text = raw.toString();
        if (text === '#pong') {
          this.missedPongs = 0;
          return;
        }
        let data: unknown = text;
        try {
          data = JSON.parse(text);
        } catch {
          /* 문자열 그대로 */
        }
        this.record('ws', '받음', data);
        this.emit({ type: 'message', data });
      });
      ws.on('close', (code, reason) => {
        clearInterval(this.pingTimer);
        if (this.ws === ws) this.ws = null;
        this.record('ws', `닫힘 code=${code} ${reason.toString()}`);
        if (!opened) return resolve(false);
        if (CLOSE_REASON[code]) {
          this.socketWanted = false;
          this.saveSession(null);
          this.emit({ type: 'forceLogout', message: CLOSE_REASON[code] });
          return;
        }
        if (!this.socketWanted) return;
        this.emit({ type: 'socket', state: 'closed', message: '연결이 끊겼습니다. 10초 뒤 다시 연결합니다.' });
        this.retryTimer = setTimeout(() => void this.connect(), RECONNECT_MS);
      });
      ws.on('error', (err) => {
        this.record('ws', `오류 ${err.message}`);
        if (!opened) {
          ws.removeAllListeners();
          ws.terminate();
          resolve(false);
        }
      });
    });
  }

  disconnect() {
    this.socketWanted = false;
    this.connGen++;
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    this.ws?.removeAllListeners();
    this.ws?.terminate();
    this.ws = null;
  }
}

/** 로그인 응답의 해시·토큰, 주소 속 API 키·컨트롤러 해시를 가린다 (세션을 받기 전 기록에도 적용) */
function maskFields(text: string): string {
  return text
    .replace(/("(?:hash|toonnation_api_jwt|accessToken|access_token|token|jwt|itoken)"\s*:\s*")([^"]{0,3})[^"]*"/g, '$1$2…(가림)"')
    .replace(/(streamingapp\/v3\/|widget\/controller\/|widget\/alertbox\/)([^/?\s"]{0,3})[^/?\s"]*/g, '$1$2…(가림)');
}

/** 로그인 창 맨 위에 파란 안내 띠를 띄우는 스크립트 (페이지 동작에는 영향 없음) */
function bannerScript(text: string): string {
  return `(() => { const d = document.createElement('div'); d.textContent = ${JSON.stringify(text)}; d.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:2147483647;padding:12px 16px;background:#3b82f6;color:#fff;font:600 14px/1.4 sans-serif;text-align:center;pointer-events:none'; document.body.appendChild(d); })()`;
}

/** 범용 요청(call)이 쓸 수 있는 경로 */
const CALL_PREFIXES = ['/streamer/', '/service/', '/dapi/', '/crewdonation/', '/integration/'];

export function defaultApiHost(host: string): string {
  const h = new URL(host).host;
  if (h === 'toon.at' || h === 'www.toon.at') return 'https://api.toon.at';
  if (/^stg\.toon\.at$/.test(h)) return 'https://stgapi.toon.at';
  // 개발 서버: 크리에이터 페이지(dev.toon.at)의 크루 후원 요청에서 확인 (2026-12-04)
  if (/^dev\d*\.toon\.at$/.test(h)) return 'https://devapi.toon.at';
  return host;
}

/** qs.stringify(기존 앱이 쓰던 방식)와 같은 폼 인코딩: 배열·객체는 a[0]=x, a[b]=y */
export function encodeForm(obj: Record<string, unknown>): string {
  const out: string[] = [];
  const walk = (key: string, v: unknown) => {
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) return v.forEach((x, i) => walk(`${key}[${i}]`, x));
    if (typeof v === 'object') return Object.entries(v as Record<string, unknown>).forEach(([k, x]) => walk(`${key}[${k}]`, x));
    out.push(`${encodeURIComponent(key)}=${encodeURIComponent(typeof v === 'boolean' ? String(v) : String(v))}`);
  };
  Object.entries(obj).forEach(([k, v]) => walk(k, v));
  return out.join('&');
}

/** 비밀값을 안전하게 암호화할 수 있는지 (리눅스의 basic_text는 사실상 평문이라 뺀다) */
function canEncrypt() {
  if (!safeStorage.isEncryptionAvailable()) return false;
  return process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text';
}

export function normalizeHost(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//.test(s) ? s : `https://${s}`);
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}
