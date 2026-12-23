// 치어(CHEAR) 연동 — 메인 프로세스 쪽. 치어 서버와 주고받는 코드는 모두 여기에 둔다.
//  - 로그인: 앱 안 창에서 치어 스튜디오를 열어 로그인 → 그 창의 쿠키로 접속 토큰을 받는다 (치어 웹 화면과 같은 방식)
//  - 받는 것: 내 채널, 송출 서버 주소·스트림 키·권장 화질, 위젯 주소에 들어가는 키
//  - 토큰·스트림 키·알림창 키는 이 프로세스의 메모리에만 두고, 파일·기록·화면(렌더러)으로 보내지 않는다
// 나중에 치어 OAuth(https://chear.live/open/v1/oauth-llms.txt)로 바꿀 때는 login()과 renew()만 바꾸면 된다.
import { BrowserWindow, app, net, session, type Session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { openWidgetProbe, type ProbeResult } from './widgetProbe';
import { CHEAR_HOST, CHEAR_OFF, CHEAR_PATHS, readAccessToken, readIngest, readMe, type ChearInfo, type ChearResult } from '../src/api/chear';

/** 투네이션 로그인과 섞이지 않게 쿠키 저장소를 따로 쓴다 */
const PARTITION = 'persist:chear-dev';
/** 시험용 가짜 서버 주소. 설치본에서는 무시한다 */
const HOST = (!app.isPackaged && process.env.TOONA_CHEAR_HOST) || CHEAR_HOST;
/** 켤 때 서버에 닿지 않으면 이만큼씩 기다려 다시 해 본다 */
const RETRY_MS = [10_000, 30_000, 60_000];

export function openChearProbe(parent: BrowserWindow | null, log: (text: string) => void): Promise<ProbeResult> {
  return openWidgetProbe({ site: 'chear', host: CHEAR_HOST, partition: PARTITION, secrets: {}, parent, log });
}

/** 로그인이 풀림 (다시 로그인해야 함). 인터넷 끊김과 구분한다 */
class SignedOut extends Error {}
/** 서버가 거절함 (연결은 됨) */
class Refused extends Error {}

export class Chear {
  private file = path.join(app.getPath('userData'), 'chear.json');
  /** deviceId: 치어 웹이 브라우저마다 만드는 값. 로그인한 창과 같은 값을 보내야 같은 기기로 본다 (비밀값 아님) */
  private saved: { loggedIn?: boolean; deviceId?: string } = {};
  private token = '';
  private keys = { channelKey: '', alertKey: '' };
  private state: ChearInfo = CHEAR_OFF;
  private renewing: Promise<void> | null = null;
  private loginWin: BrowserWindow | null = null;
  private retry: NodeJS.Timeout | undefined;
  /** 로그아웃·다시 로그인하면 올라간다. 그 전에 보낸 요청의 답은 버린다 */
  private gen = 0;

  constructor(
    private emit: (info: ChearInfo) => void,
    private log: (text: string) => void,
  ) {
    try {
      this.saved = JSON.parse(fs.readFileSync(this.file, 'utf-8'));
    } catch {
      /* 처음 실행 */
    }
    if (this.saved.loggedIn) void this.load();
  }

  info(): ChearInfo {
    return this.state;
  }

  /** 위젯 페이지 주소를 만들 값. 메인 프로세스 안에서만 쓴다 */
  widgetAccount() {
    return this.state.state === 'ready' ? { host: HOST, ...this.keys } : null;
  }

  private get ses(): Session {
    return session.fromPartition(PARTITION);
  }

  private set(info: ChearInfo) {
    this.state = info;
    this.emit(info);
  }

  private persist() {
    try {
      fs.writeFileSync(this.file, JSON.stringify(this.saved));
    } catch {
      /* 저장 실패: 다음 실행에 다시 로그인 */
    }
  }

  // ------------------------------------------------------------------ 요청

  private send(method: 'GET' | 'POST', p: string, auth: boolean): Promise<{ status: number; body: unknown }> {
    return new Promise((resolve, reject) => {
      // no-store: 토큰·스트림 키가 든 답이 디스크 캐시에 남지 않게 한다
      const req = net.request({ url: HOST + p, method, session: this.ses, useSessionCookies: true, cache: 'no-store' });
      req.setHeader('Accept', 'application/json');
      if (method === 'POST') req.setHeader('Origin', HOST);
      if (this.saved.deviceId && p.startsWith('/api/auth/')) req.setHeader('X-Device-Id', this.saved.deviceId);
      if (auth) req.setHeader('Authorization', `Bearer ${this.token}`);
      const timer = setTimeout(() => req.abort(), 15_000);
      const fail = (msg: string) => {
        clearTimeout(timer);
        this.log(`${method} ${p} → ${msg}`);
        reject(new Error('치어 서버에 연결하지 못했어요. 인터넷이나 사내망 연결을 확인해 주세요.'));
      };
      req.on('response', (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('error', () => fail('받는 중 끊김'));
        res.on('end', () => {
          clearTimeout(timer);
          let body: unknown = null;
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf-8'));
          } catch {
            /* 본문 없음·HTML */
          }
          // 본문에는 토큰·키가 있어 상태 번호와 오류 코드만 남긴다
          const code = res.statusCode >= 400 ? (body as { code?: unknown } | null)?.code : undefined;
          this.log(`${method} ${p} → ${res.statusCode}${typeof code === 'string' ? ` (${code.slice(0, 40)})` : ''}`);
          resolve({ status: res.statusCode, body });
        });
      });
      req.on('error', (e) => fail(e.message));
      req.on('abort', () => fail('시간 초과'));
      req.end();
    });
  }

  /** 접속 토큰 새로 받기. 동시에 여러 번 부르면 쿠키가 서로 어긋나므로 하나로 합친다 */
  private renew(): Promise<void> {
    return (this.renewing ??= (async () => {
      const r = await this.send('POST', CHEAR_PATHS.refresh, false);
      const token = readAccessToken(r.body);
      if (r.status === 401 || r.status === 403) throw new SignedOut();
      if (r.status >= 400 || !token) throw new Error(`치어 로그인을 확인하지 못했어요 (${r.status}).`);
      this.token = token;
      // 로그인 쿠키는 받을 때마다 바뀔 수 있다. 크로미움은 30초쯤 모았다 쓰므로, 그 전에 갑자기 꺼져도 로그인이 남게 바로 저장한다
      await this.ses.cookies.flushStore().catch(() => undefined);
    })().finally(() => (this.renewing = null)));
  }

  /** 로그인이 필요한 정보 받기. 토큰이 없거나 끝났으면 한 번 새로 받아 다시 묻는다 */
  private async get(p: string): Promise<unknown> {
    if (!this.token) await this.renew();
    let r = await this.send('GET', p, true);
    if (r.status === 401) {
      await this.renew();
      r = await this.send('GET', p, true);
    }
    if (r.status === 401) throw new SignedOut();
    if (r.status >= 400) throw new Refused(`치어 서버가 요청을 받지 않았어요 (${r.status}).`);
    return r.body;
  }

  // ------------------------------------------------------------------ 정보 받기

  /** 채널·송출·위젯 정보를 모두 다시 받는다 */
  async load(attempt = 0): Promise<ChearResult> {
    clearTimeout(this.retry);
    const gen = this.gen;
    if (this.state.state !== 'ready') this.set({ ...this.state, state: 'checking', error: undefined });
    try {
      const me = readMe(await this.get(CHEAR_PATHS.me));
      // 위젯 정보는 없어도 송출은 되게, 하나가 실패해도 나머지는 쓴다
      const optional = (p: string) => this.get(p).catch((e) => (e instanceof Refused ? null : Promise.reject(e)));
      const [ingest, alert, embed] = await Promise.all([optional(CHEAR_PATHS.ingest), optional(CHEAR_PATHS.alertSetting), optional(CHEAR_PATHS.embedSettings)]);
      if (gen !== this.gen) return { ok: false, error: '연결이 바뀌었어요.' };
      const { quality, problem } = readIngest(ingest);
      const a = (alert ?? {}) as { alertKey?: unknown };
      const e = (embed ?? {}) as { embedEnabled?: unknown; channelKey?: unknown };
      this.keys = { channelKey: me.channelKey || (typeof e.channelKey === 'string' ? e.channelKey : ''), alertKey: typeof a.alertKey === 'string' ? a.alertKey : '' };
      this.set({ state: 'ready', nickname: me.nickname, handle: me.handle, streamProblem: problem, quality, chatOff: e.embedEnabled === false, alertReady: !!this.keys.alertKey });
      return { ok: true };
    } catch (err) {
      if (gen !== this.gen) return { ok: false, error: '연결이 바뀌었어요.' };
      if (err instanceof SignedOut) return this.expired();
      const error = (err as Error).message;
      // 이미 연결돼 있었으면 잠깐 끊긴 것이므로 위젯을 떼지 않는다
      if (this.state.state !== 'ready') {
        this.set({ ...this.state, state: 'error', error });
        if (attempt < RETRY_MS.length) this.retry = setTimeout(() => void this.load(attempt + 1), RETRY_MS[attempt]);
      }
      return { ok: false, error };
    }
  }

  /**
   * 방송을 시작할 때 쓸 서버 주소와 스트림 키. 치어에서 키를 다시 만들면 주소까지 바뀌므로 저장해 두지 않고 그때마다 새로 받는다
   */
  async streamKey(): Promise<{ ok: true; server: string; key: string } | { ok: false; error: string }> {
    if (!this.saved.loggedIn) return { ok: false, error: '치어 계정이 연결되지 않았어요. 설정 › 송출에서 치어에 로그인해 주세요.' };
    const gen = this.gen;
    try {
      const r = readIngest(await this.get(CHEAR_PATHS.ingest));
      if (gen !== this.gen) return { ok: false, error: '치어 연결이 바뀌었어요. 다시 시작해 주세요.' };
      return r.problem ? { ok: false, error: r.problem } : { ok: true, server: r.server, key: r.key };
    } catch (err) {
      if (err instanceof SignedOut) return this.expired();
      return { ok: false, error: (err as Error).message };
    }
  }

  // ------------------------------------------------------------------ 로그인

  /** 치어 스튜디오를 앱 안 창에 띄운다. 로그인이 끝나면 창을 닫고 정보를 받는다 */
  async login(parent: BrowserWindow | null): Promise<ChearResult> {
    if (this.loginWin && !this.loginWin.isDestroyed()) {
      this.loginWin.focus();
      return { ok: false, error: '치어 로그인 창이 이미 열려 있어요.' };
    }
    const prefs = { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true };
    const win = new BrowserWindow({ width: 1000, height: 780, parent: parent ?? undefined, title: '치어 로그인', autoHideMenuBar: true, webPreferences: prefs });
    this.loginWin = win;
    // 구글 같은 SNS 로그인은 같은 쿠키 저장소의 새 창으로 뜬다
    win.webContents.setWindowOpenHandler(({ url }) => (/^(https?:|about:blank)/.test(url) ? { action: 'allow', overrideBrowserWindowOptions: { parent: win, width: 520, height: 720, autoHideMenuBar: true, webPreferences: prefs } } : { action: 'deny' }));
    const signedIn = await new Promise<boolean>((resolve) => {
      // 로그인이 끝나면 치어 화면이 스스로 내 정보를 받는다. 그 요청이 성공한 때가 로그인된 때다 (가입·2단계 인증을 거쳐도 같다)
      this.ses.webRequest.onCompleted({ urls: [`${HOST}${CHEAR_PATHS.me}*`] }, (d) => {
        if (d.statusCode === 200 && d.webContentsId === win.webContents.id) resolve(true);
      });
      win.on('closed', () => resolve(false));
      win.loadURL(HOST + CHEAR_PATHS.studio).catch((e: Error) => this.log(`로그인 창을 열지 못함: ${e.message}`));
    });
    this.ses.webRequest.onCompleted(null);
    this.loginWin = null;
    if (!signedIn) return { ok: false, error: '치어 로그인을 마치지 않고 창을 닫았어요.' };
    // 로그인 화면이 하던 마무리(쿠키 저장 등)를 끝낼 시간을 잠깐 준다
    if (!win.isDestroyed()) win.hide();
    await new Promise((r) => setTimeout(r, 700));
    const deviceId = win.isDestroyed() ? null : await win.webContents.executeJavaScript(`localStorage.getItem('viewer.guestId')`).catch(() => null);
    if (!win.isDestroyed()) win.destroy();
    // 로그인 창의 치어 페이지가 받은 답(토큰·스트림 키)이 디스크 캐시에 남지 않게 한다
    await this.ses.clearCache().catch(() => undefined);
    this.gen++;
    this.token = '';
    this.saved = { loggedIn: true, deviceId: typeof deviceId === 'string' && /^[\w-]{8,80}$/.test(deviceId) ? deviceId : undefined };
    this.persist();
    this.set(CHEAR_OFF);
    return this.load();
  }

  /** 치어가 로그인을 더 받아 주지 않음 → 다시 로그인하게 한다 */
  private expired() {
    const error = '치어 로그인이 풀렸어요. 다시 로그인해 주세요.';
    this.forgetLogin();
    this.set({ ...CHEAR_OFF, error });
    return { ok: false as const, error };
  }

  private forgetLogin() {
    this.gen++;
    this.token = '';
    this.keys = { channelKey: '', alertKey: '' };
    this.saved = {};
    clearTimeout(this.retry);
    this.persist();
  }

  /**
   * 연결 끊기. 치어 쿠키만 지우고 구글 로그인 기록은 남겨, 다시 연결할 때 계정을 고르기만 하면 되게 한다.
   * everything: 여럿이 쓰는 PC에서 구글 기록까지 지운다
   */
  async logout(everything = false): Promise<void> {
    if (this.saved.loggedIn) await this.send('POST', CHEAR_PATHS.logout, !!this.token).catch(() => undefined);
    this.forgetLogin();
    this.set(CHEAR_OFF);
    if (everything) return this.ses.clearStorageData();
    const host = new URL(HOST).hostname;
    for (const c of await this.ses.cookies.get({})) {
      const domain = (c.domain ?? '').replace(/^\./, '');
      if (host === domain || host.endsWith(`.${domain}`)) await this.ses.cookies.remove(`${new URL(HOST).protocol}//${domain}${c.path ?? '/'}`, c.name).catch(() => undefined);
    }
    await this.ses.clearStorageData({ origin: HOST, storages: ['localstorage', 'indexdb', 'serviceworkers', 'cachestorage'] });
  }
}
