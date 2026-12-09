// 투네이션 서버(개발 서버) 연동 백엔드.
// 1단계: 로그인, 후원 리스트(알림 목록 + 실시간), 퀵 제어, 다시 재생, 차단, 볼륨, 후원 사용, 알림 설정, 영상 설정,
//        다른 기기·크리에이터 페이지에서 바뀐 설정 받기.
// 2단계: 대기 중인 후원(퀘스트·럭키박스·플레이·영상 수락), 투표, 크루 후원, 뽑기(기록·완료·검색·잔여), 투네애드.
// 채팅·알림(종) 목록·벽지는 아직 목업 동작을 쓴다.
import { MockBackend } from './mock';
import type { DesktopBridge } from '../platform';
import type { RemoteData } from '../state/data';
import type { Store } from '../state/store';
import type { AlertKey, CrewState, Donation, PendingItem, QuickKind, UsageKey, VolumeKey, VoteForm } from '../types';
import type { DrawSearchQuery, DrawSearchResult } from './backend';
import {
  AD_ERROR,
  DRAW_CATEGORY,
  adFrom,
  adsFrom,
  chzzkEmojisFrom,
  gameFromSocket,
  gamesFrom,
  crewConfBody,
  crewEndResult,
  crewFromManage,
  crewLogsFrom,
  crewResult,
  crewStartBody,
  drawFromList,
  luckyResult,
  luckyToPending,
  playAnswer,
  playResultOf,
  playToPending,
  questResult,
  questToPending,
  voteCreateBody,
  voteFromStatus,
  votePresetsFrom,
  voteTableFrom,
  voteTotalSeconds,
  withVoteChoice,
  type VoteTable,
} from './serverWidgets';
import { START_BLOCK_MESSAGE, isCrewLive, startBlockers, validateManual } from '../lib/crew';
import { decompressFromBase64 } from 'lz-string';
import type { DrawingPoint } from '../types';
import { LIST_LIMIT, tabOf } from '../lib/donation';
import {
  ALERT_FIELD,
  PAUSE_TYPE,
  REMOTE_CANCEL,
  SKIP_PATH,
  USAGE_FIELDS,
  VOLUME_FIELD,
  alertListToDonations,
  decodeReplayData,
  configToState,
  isProductionHost,
  remotePacketToState,
  socketToDonation,
  type ServerCall,
  type ServerCommand,
  type ServerEvent,
  type ServerInfo,
} from './toonaServer';

type Server = DesktopBridge['server'];

/** 내가 바꾼 값의 메아리(서버가 모든 기기에 다시 보내는 같은 변경)를 무시하는 시간 */
const ECHO_MS = 1500;
const VOLUME_DEBOUNCE_MS = 400;

export class ServerBackend extends MockBackend {
  private info: ServerInfo | null = null;
  private received = 0;
  /** 이번 로그인에서 웹소켓이 한 번이라도 열렸는지 (다시 연결 때만 목록을 다시 받는다) */
  private socketOpened = false;
  private localAt = new Map<string, number>();
  private volumeTimers = new Map<VolumeKey, ReturnType<typeof setTimeout>>();
  private offEvent?: () => void;
  private voteTable: VoteTable = {};
  /** 마지막으로 받은 투표 상태 원본 (시간 변경에 총 시간을 쓴다) */
  private voteRaw: unknown = null;
  /** 뽑기 당첨 기록 (뽑기 탭). 알림 목록의 뽑기 행 대신 쓴다 */
  private drawRecords: Donation[] = [];
  /** 게임 후원 (게임 탭). 게임 후원 전용 목록을 쓴다 */
  private gameRecords: Donation[] = [];
  /** 수락 대기 영상: 대기 카드 id → 수락·거절에 필요한 값 */
  private videoRefs = new Map<string, { forward: string; time: string; donation: Donation }>();
  /** 수락 대기 그림: 대기 카드 id → 수락·거절에 필요한 값 (p = replay_data 원본, 획 데이터 주소) */
  private drawingRefs = new Map<string, { replayRaw: string; time: string; info: string; donation: Donation }>();
  /** 크루: 방송 정보 원본(시작 요청에 그대로 쓴다)·설정 원본 */
  private crewStream: Record<string, unknown> | null = null;
  private crewConf: Record<string, unknown> | null = null;
  private crewLive = false;
  private crewTimer?: ReturnType<typeof setInterval>;
  private crewNoTokenShown = false;
  private chatOpen = new Set<string>();
  private chatErrorShown = new Set<string>();

  constructor(store: Store<RemoteData>, private srv: Server) {
    super(store);
  }

  // ------------------------------------------------------------------ 세션

  boot() {
    this.offEvent?.();
    this.offEvent = this.srv.onEvent((ev) => this.onEvent(ev));
    void (async () => {
      this.info = await this.srv.info();
      if (this.info.loggedIn) await this.enterServer();
      else this.setPhase('login');
    })();
  }

  async serverLogin(kind: 'web' | 'controller', value?: string) {
    const r = kind === 'web' ? await this.srv.loginWeb() : await this.srv.loginController(value ?? '');
    if (r.ok) await this.enterServer();
    return r;
  }

  async login() {
    // 서버 모드의 로그인은 투네이션 웹 로그인 창으로 한다 (Entry의 서버 로그인 화면)
    return { ok: false as const, reason: 'failed' as const };
  }
  async loginWithSns() {
    const r = await this.serverLogin('web');
    return r.ok ? { ok: true as const } : { ok: false as const, reason: 'failed' as const };
  }

  logout() {
    void this.srv.logout();
    this.leave();
  }

  /** 연결 계정의 트위치·치지직 채널 채팅을 받는다 (유튜브는 아직 지원하지 않는다) */
  private startLiveChat() {
    const ch = this.info?.channels ?? {};
    this.chatOpen.clear();
    this.chatErrorShown.clear();
    if (!ch.twitch && !ch.chzzk) {
      if (ch.youtube) this.toast('유튜브 채팅은 아직 연결하지 않습니다. 트위치·치지직 채널이 연결되어 있으면 채팅이 보입니다.', 'info', 5000);
      return;
    }
    void this.srv.chatStart({ twitch: ch.twitch, chzzk: ch.chzzk });
  }

  private leave(message?: string) {
    void this.srv.chatStop();
    this.stop();
    clearInterval(this.crewTimer);
    for (const t of this.volumeTimers.values()) clearTimeout(t);
    this.volumeTimers.clear();
    this.crewLive = false;
    this.received = 0;
    this.socketOpened = false;
    this.set((s) => ({ session: { ...s.session, phase: 'login', user: undefined, showAd: false }, live: { state: 'off' }, donations: [], playingIds: [] }));
    if (message) this.toast(message, 'error', 4000);
  }

  private async enterServer() {
    // 연결된 방송 채널(채팅용)을 받아 둔다
    await this.srv.refreshChannels().catch(() => undefined);
    this.info = await this.srv.info();
    const host = new URL(this.info.host).host;
    const how = this.info.method === 'apikey' ? 'API 키' : this.info.method === 'controller' ? '웹 리모컨 주소' : '웹 로그인';
    const prod = isProductionHost(this.info.host);
    this.set((s) => ({
      session: { ...s.session, phase: 'ready', user: { nickname: this.info?.linktag || '투네이션 계정', loginMethod: `${host} · ${how}` }, showAd: false },
      notice: prod
        ? { text: `[운영 서버] ${host}에 연결되었습니다. 일시정지·볼륨·후원 사용 등 조작이 실제 방송에 바로 반영됩니다.` }
        : { text: `투네이션 서버(${host})에 연결되었습니다. 채팅·알림 목록·벽지를 뺀 위젯이 실제 데이터로 동작합니다.` },
      // 가상 데이터는 비우고 서버에서 받는다
      donations: [],
      pending: [],
      playingIds: [],
      unseen: { all: 0, game: 0, draw: 0 },
      alarms: [],
      ads: [],
      chat: [],
      drawBoards: [],
      vote: { status: 'idle' },
      votePresets: [],
      crew: emptyCrew(),
      live: { state: 'connecting' },
    }));
    this.drawRecords = [];
    this.gameRecords = [];
    this.videoRefs.clear();
    this.drawingRefs.clear();
    this.playQueue = [];
    this.socketOpened = false;
    this.start();
    await this.reload();
    void this.srv.connect();
    this.startLiveChat();
  }

  async serverReload() {
    await this.reload();
    this.toast('서버에서 다시 받았습니다.');
  }

  /** 알림 목록·리모컨 설정·차단 목록을 다시 받는다 */
  async reload() {
    const [list, conf, blocks] = await Promise.allSettled([this.srv.fetch('alertList'), this.srv.fetch('remoteConfig'), this.srv.fetch('blockList')]);
    if (list.status === 'fulfilled') {
      this.voteTable = { ...this.voteTable, ...voteTableFrom(list.value.body) };
      const items = alertListToDonations(list.value.body)
        .filter((d) => d.kind !== 'draw' && d.kind !== 'game')
        .map((d) => this.withVote(d));
      this.set({ donations: keepPerTab([...items, ...this.drawRecords, ...this.gameRecords]) });
      if (list.value.status !== 200 || (!items.length && !Array.isArray((list.value.body as { list?: unknown })?.list))) {
        this.toast(`알림 목록 응답을 읽지 못했습니다 (HTTP ${list.value.status}). 설정 > 투네이션 연동에서 연동 기록을 저장해 전달해 주세요.`, 'error', 5000);
      }
    } else this.toast(`알림 목록을 받지 못했습니다: ${errText(list.reason)}`, 'error', 5000);
    if (conf.status === 'fulfilled') {
      this.set((s) => configToState(conf.value.body, s));
      const data = (conf.value.body as { data?: Record<string, unknown> } | null)?.data;
      if (data && 'advertise_autoplay' in data) this.set({ adAutoPlay: !!data.advertise_autoplay });
      if (data && 'painting_autoplay' in data) this.set({ drawingAutoplay: !!data.painting_autoplay });
    }
    else this.toast(`리모컨 설정을 받지 못했습니다: ${errText(conf.reason)}`, 'error', 5000);
    void this.loadVote();
    void this.loadPending();
    void this.loadDraw();
    void this.loadAds();
    void this.loadCrew();
    void this.loadGames();
    void this.loadEmojis();
    if (blocks.status === 'fulfilled') {
      const raw = (blocks.value.body as { list?: unknown })?.list ?? blocks.value.body;
      if (Array.isArray(raw)) {
        const ids = raw.map((b) => (b && typeof b === 'object' ? (b as { acc?: unknown }).acc : b)).filter((x): x is string => typeof x === 'string' && !!x);
        this.set({ blockedDonors: ids.map((a) => `acc:${a}`) });
      }
    }
  }

  /** 서버 모드에서는 가상 후원·대기 후원·채팅을 만들지 않는다. 투표 등 남은 목업 타이머만 돌린다 */
  protected start() {
    if (this.timers.length) return;
    this.timers.push(setInterval(() => this.tick(), 1000));
  }

  // ------------------------------------------------------------------ 실시간

  private onEvent(ev: ServerEvent) {
    if (ev.type === 'forceLogout') return this.leave(ev.message);
    if (ev.type === 'chat') return void this.set((s) => ({ chat: [...s.chat.slice(-299), ev.msg] }));
    if (ev.type === 'chatStatus') {
      const st = ev.status;
      const name = st.platform === 'twitch' ? '트위치' : '치지직';
      if (st.state === 'open' && !this.chatOpen.has(st.platform)) this.toast(`${name} 채팅에 연결되었습니다.`);
      if (st.state === 'open') this.chatOpen.add(st.platform);
      if (st.state === 'error' && st.message && !this.chatErrorShown.has(st.platform)) {
        this.chatErrorShown.add(st.platform);
        this.toast(st.message, 'error', 5000);
      }
      return;
    }
    if (ev.type === 'socket') {
      if (ev.state === 'open') {
        this.set({ live: { state: 'connected', since: Date.now(), received: this.received } });
        // 다시 연결됐으면 끊긴 동안 온 후원·대기 항목을 다시 받는다 (처음 연결은 들어올 때 이미 받았다)
        if (this.socketOpened) void this.reload();
        this.socketOpened = true;
      }
      else if (ev.state === 'connecting') this.set({ live: { state: 'connecting' } });
      else this.set({ live: { state: 'error', message: ev.message ?? '연결이 끊겼습니다.', retrying: true } });
      return;
    }
    const msg = ev.data;
    if (!msg || typeof msg !== 'object') return;
    const m = msg as Record<string, unknown>;
    // 다른 기기가 영상·그림을 수락(1)·거절(2)함: payload = 그 후원의 시각
    if ('remote_sync' in m) return m.payload ? this.onRemoteDecision(String(m.payload)) : void this.reload();
    if ('voting' in m) return this.applyVote(m.data);
    if (m.eventType === 'CREW_CONF' && m.payload && typeof m.payload === 'object') {
      const p = m.payload as Record<string, unknown>;
      this.crewConf = { ...(this.crewConf ?? {}), ...p };
      if ('isDonation' in p) this.set((s) => ({ usage: { ...s.usage, crew: !!p.isDonation } }));
      return;
    }
    if ('info' in m && m.info && typeof m.info === 'object') return this.onQuest(m.info as Record<string, unknown>);
    const content = (m.content && typeof m.content === 'object' ? m.content : null) as Record<string, unknown> | null;
    if (content?.luckybox && typeof content.luckybox === 'object') return this.onLucky(content.luckybox as Record<string, unknown>);
    if (content?.playbox && typeof content.playbox === 'object') return this.onPlay(Number(m.code), m);
    if (content?.game && typeof content.game === 'object') {
      const g = gameFromSocket(content);
      if (g) {
        this.gameRecords = [g, ...this.gameRecords.filter((x) => x.id !== g.id)];
        this.addToList([g], false);
      }
      return;
    }
    const code0 = Number(m.code);
    if (code0 === 403) return void this.loadDraw();
    if (code0 === 475 && content?.toonad) return this.onAd(content.toonad as Record<string, unknown>, false);
    if (code0 === 463 && content?.toonad) return this.onAd(content.toonad as Record<string, unknown>, true);
    if (code0 === 474 && content?.hash) return void this.set((s) => ({ ads: s.ads.filter((a) => a.id !== String(content.hash)) }));
    if ('remote' in m) {
      const code = Number(m.code);
      if (code === REMOTE_CANCEL) return;
      if (code === 473) return void this.set({ adAutoPlay: !!m.value });
      if (code === 248) return void (this.isEcho({ drawingAutoplay: true }) || this.set({ drawingAutoplay: !!m.value }));
      const patch = remotePacketToState(code, m.value, this.d);
      if (patch && !this.isEcho(patch)) this.set(patch);
      return;
    }
    if (Number(m.code_ex) === 701) return void this.loadDraw();
    const d0 = socketToDonation(m);
    if (d0) {
      // 크루 후원: [멤버] 메시지, UP 유형은 리스트에 넣지 않는다. 점수는 웹소켓으로 오지 않아 방송 정보를 다시 받는다
      if (Number(m.code_ex) === 1600) {
        const crew = (content?.crew ?? {}) as Record<string, unknown>;
        if (this.crewLive) void this.loadCrewManage().catch((e) => this.fail('크루 후원 정보를 받지 못했습니다', e));
        if (crew.crew_donation_type === 'UP') return;
        if (crew.memberName) d0.text = `[${String(crew.memberName)}] ${d0.text ?? ''}`.trim();
      }
      // 수락 대기 영상: 리스트가 아니라 대기 중인 후원으로
      if (m.intercept === 1 && d0.kind === 'video') return this.addPendingVideo(d0, m);
      // 그림 자동 재생이 꺼져 있으면 그림 후원은 수락 대기
      if (d0.kind === 'drawing' && !this.d.drawingAutoplay) return this.addPendingDrawing(d0, m);
      const d = this.withVote(d0);
      this.received++;
      this.addToList([d], false);
      const live = this.d.live;
      if (live.state === 'connected') this.set({ live: { ...live, received: this.received } });
    }
  }

  /** 방금 이 기기에서 바꾼 값이면 서버가 되돌려 보낸 같은 변경이므로 무시한다 */
  private isEcho(patch: Partial<RemoteData>) {
    const now = Date.now();
    const keys = Object.keys(patch);
    return keys.length > 0 && keys.every((k) => now - (this.localAt.get(k) ?? 0) < ECHO_MS);
  }
  private touched(...keys: (keyof RemoteData)[]) {
    const now = Date.now();
    keys.forEach((k) => this.localAt.set(k, now));
  }

  private async send(c: ServerCommand, revert?: () => void) {
    try {
      const r = await this.srv.command(c);
      if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
      const body = r.body as { error?: unknown; code?: unknown } | null;
      if (body && typeof body === 'object' && 'error' in body && body.error) throw new Error(String(body.error));
    } catch (e) {
      revert?.();
      this.toast(`서버에 반영하지 못했습니다: ${errText(e)}`, 'error', 4000);
    }
  }

  // ------------------------------------------------------------------ 후원 리스트

  replay(id: string) {
    // 게임 후원: replay/{idx_game}/3
    if (id.startsWith('g:')) {
      void this.call({ method: 'POST', path: '/streamer/submit/alert/replay/{game}/3', vars: { game: id.slice(2) }, form: {} }).catch((e) => this.fail('다시 재생하지 못했습니다', e));
      return this.toast('게임 후원 다시 재생을 요청했습니다.');
    }
    if (id.startsWith('rv2:')) {
      void this.call({ method: 'POST', path: '/dapi/streamer/submit/roulette_v2/replay/{hash}', form: { idx_log: id.slice(4) } }).catch((e) => this.fail('다시 재생하지 못했습니다', e));
      return this.toast('뽑기 다시 재생을 요청했습니다.');
    }
    const d = this.d.donations.find((x) => x.id === id);
    if (!d?.server) return this.toast('다시 재생할 수 없는 후원입니다.', 'error');
    if (!d.server.replay) return this.toast('이 알림은 다시 재생할 수 없습니다.', 'error');
    void this.send({ name: 'replay', time: d.server.time, replayType: d.server.replay });
    this.toast(`다시 재생을 요청했습니다: ${d.nickname}`);
  }

  block(donorId: string) {
    const acc = accOf(donorId);
    if (!acc) return this.toast('계정 정보가 없어 차단할 수 없습니다.', 'error');
    this.set((s) => ({ blockedDonors: s.blockedDonors.includes(donorId) ? s.blockedDonors : [...s.blockedDonors, donorId] }));
    void this.send({ name: 'block', acc, on: true }, () => this.set((s) => ({ blockedDonors: s.blockedDonors.filter((x) => x !== donorId) })));
  }

  unblock(donorId: string) {
    const acc = accOf(donorId);
    this.set((s) => ({ blockedDonors: s.blockedDonors.filter((x) => x !== donorId) }));
    if (acc) void this.send({ name: 'block', acc, on: false });
  }

  // ------------------------------------------------------------------ 퀵 제어

  togglePause(kind: QuickKind) {
    const on = !this.d.paused[kind];
    this.touched('paused');
    this.set((s) => ({ paused: { ...s.paused, [kind]: on } }));
    void this.send({ name: 'pause', type: PAUSE_TYPE[kind], on }, () => this.set((s) => ({ paused: { ...s.paused, [kind]: !on } })));
  }

  skip(kind: QuickKind) {
    void this.send({ name: 'skip', path: SKIP_PATH[kind] });
    this.toast('건너뛰기를 보냈습니다.');
  }

  // ------------------------------------------------------------------ 제어 위젯

  setVolume(key: VolumeKey, value: number) {
    const v = Math.max(0, Math.min(100, Math.round(value)));
    this.touched('volume');
    this.set((s) => ({ volume: { ...s.volume, [key]: v } }));
    clearTimeout(this.volumeTimers.get(key));
    this.volumeTimers.set(
      key,
      setTimeout(() => {
        this.touched('volume');
        void this.send({ name: 'volume', type: `${VOLUME_FIELD[key]}_volume`, value: v });
      }, VOLUME_DEBOUNCE_MS),
    );
  }

  setUsageMaster(on: boolean) {
    this.touched('usageMaster');
    this.set({ usageMaster: on });
    void this.send({ name: 'switch', type: 'disabled_donation', on: !on }, () => this.set({ usageMaster: !on }));
  }

  setUsage(key: UsageKey, on: boolean) {
    // 크루 후원은 크루 설정 API로 바꾼다 (기존 앱과 같다)
    if (key === 'crew') return void this.switchCrew(on);
    this.touched('usage');
    this.set((s) => ({ usage: { ...s.usage, [key]: on } }));
    for (const type of USAGE_FIELDS[key]) void this.send({ name: 'switch', type, on }, () => this.set((s) => ({ usage: { ...s.usage, [key]: !on } })));
  }

  setAlert(key: AlertKey, on: boolean) {
    this.touched('alerts');
    this.set((s) => ({ alerts: { ...s.alerts, [key]: on } }));
    void this.send({ name: 'switch', type: ALERT_FIELD[key], on }, () => this.set((s) => ({ alerts: { ...s.alerts, [key]: !on } })));
  }

  setVideo(patch: Partial<RemoteData['video']>) {
    this.touched('video');
    const before = this.d.video;
    this.set((s) => ({ video: { ...s.video, ...patch } }));
    const revert = () => this.set({ video: before });
    if (patch.autoplay !== undefined) void this.send({ name: 'switch', type: 'video_autoplay', on: patch.autoplay }, revert);
    if (patch.audioOnly !== undefined) void this.send({ name: 'switch', type: 'video_hide', on: patch.audioOnly }, revert);
  }

  // ------------------------------------------------------------------ 범용 요청

  /** 2단계 위젯 요청. HTTP 오류면 예외 */
  private async call(c: ServerCall): Promise<unknown> {
    const r = await this.srv.call(c);
    if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
    return r.body;
  }
  private fail(what: string, e: unknown) {
    this.toast(`${what}: ${errText(e)}`, 'error', 4000);
  }

  // ------------------------------------------------------------------ 투표

  private async loadVote() {
    try {
      const [presets, cur] = await Promise.all([
        this.call({ method: 'GET', path: '/service/voting/preset/{hash}' }),
        this.call({ method: 'GET', path: '/service/voting/current/{hash}' }),
      ]);
      this.set({ votePresets: votePresetsFrom(presets) });
      this.applyVote(cur);
    } catch (e) {
      this.fail('투표 정보를 받지 못했습니다', e);
    }
  }

  private applyVote(cur: unknown) {
    this.voteRaw = cur;
    this.set({ vote: voteFromStatus(cur) });
  }

  /** 투표 후원에 투표 제목·고른 항목을 채운다. 모르는 투표면 받아 와서 다시 채운다 */
  private withVote(d: Donation): Donation {
    const v = d.server?.vote;
    if (d.kind !== 'vote' || !v) return d;
    if (!this.voteTable[v.hash]) void this.fetchVoteInfo(v.hash);
    return withVoteChoice(d, v, this.voteTable);
  }
  private fetching = new Set<string>();
  private async fetchVoteInfo(hash: string) {
    if (this.fetching.has(hash)) return;
    this.fetching.add(hash);
    try {
      const r = (await this.call({ method: 'GET', path: '/streamer/fetch/voting/hash/{vote}', vars: { vote: hash } })) as { title_text?: string; items?: unknown[] } | null;
      if (!r?.title_text) return;
      this.voteTable[hash] = { title: r.title_text, items: Array.isArray(r.items) ? r.items.map(String) : [] };
      this.set((s) => ({ donations: s.donations.map((d) => (d.server?.vote?.hash === hash ? withVoteChoice(d, d.server.vote, this.voteTable) : d)) }));
    } catch {
      /* 제목 없이 둔다 */
    } finally {
      this.fetching.delete(hash);
    }
  }

  startVote(form: VoteForm) {
    void (async () => {
      try {
        const r = (await this.call({ method: 'POST', path: '/streamer/submit/voting/create/{hash}', form: voteCreateBody(form) })) as { code?: unknown; message?: unknown } | null;
        if (r && typeof r === 'object' && 'code' in r) {
          return this.toast(`투표를 시작하지 못했습니다. 크리에이터 페이지 > 위젯 > 투표 > 투표위젯 설정에서 '투표 사용하기'가 켜져 있는지 확인해 주세요.${r.message ? ` (${String(r.message)})` : ''}`, 'error', 6000);
        }
        await this.loadVote();
      } catch (e) {
        this.fail('투표를 시작하지 못했습니다', e);
      }
    })();
  }

  private voteAction(path: string, label: string, vars?: Record<string, string | number>) {
    void (async () => {
      try {
        await this.call({ method: 'GET', path, vars });
        await this.loadVote();
      } catch (e) {
        this.fail(`${label}하지 못했습니다`, e);
      }
    })();
  }
  pauseVote() {
    this.voteAction('/streamer/submit/voting/pause/{hash}', '투표를 정지');
  }
  resumeVote() {
    this.voteAction('/streamer/submit/voting/resume/{hash}', '투표를 재개');
  }
  endVote() {
    this.voteAction('/streamer/submit/voting/abort/{hash}', '투표를 종료');
  }
  /** 시간 변경은 새 총 시간(초)을 보낸다 */
  extendVote(seconds: number) {
    const total = Math.max(60, voteTotalSeconds(this.voteRaw) + seconds);
    this.voteAction('/streamer/submit/voting/changetime/{hash}?duration={dur}', '투표 시간을 바꾸', { dur: total });
  }

  // ------------------------------------------------------------------ 대기 중인 후원

  private async loadPending() {
    const [q, l, p] = await Promise.allSettled([
      this.call({ method: 'GET', path: '/streamer/fetch/quest/list/{hash}' }),
      this.call({ method: 'GET', path: '/streamer/fetch/luckybox/list/{hash}' }),
      this.call({ method: 'GET', path: '/streamer/fetch/playbox/list/{hash}' }),
    ]);
    const arr = (r: PromiseSettledResult<unknown>, key: string) =>
      r.status === 'fulfilled' && Array.isArray((r.value as Record<string, unknown> | null)?.[key]) ? ((r.value as Record<string, unknown>)[key] as Record<string, unknown>[]) : [];
    const items: PendingItem[] = [
      ...arr(q, 'quest_active').map(questToPending),
      ...arr(l, 'luckybox_pending').map(luckyToPending),
      ...arr(p, 'playbox_pending').map((x) => playToPending(x)),
    ].filter((x): x is PendingItem => !!x);
    // 수락 대기 영상·그림은 목록 API가 없어 웹소켓으로 받은 것을 유지한다
    this.set((s) => ({ pending: [...items, ...s.pending.filter((x) => x.kind === 'video' || x.kind === 'drawing')] }));
    const failed = [q, l, p].filter((r) => r.status === 'rejected').length;
    if (failed) this.toast(`대기 중인 후원 일부를 받지 못했습니다 (${failed}건).`, 'error', 4000);
  }

  private upsertPending(item: PendingItem) {
    this.set((s) => ({ pending: s.pending.some((x) => x.id === item.id) ? s.pending.map((x) => (x.id === item.id ? item : x)) : [...s.pending, item] }));
  }
  private dropPending(id: string) {
    this.set((s) => ({ pending: s.pending.filter((x) => x.id !== id) }));
  }

  private onQuest(info: Record<string, unknown>) {
    const id = `q:${String(info.quest_id ?? '')}`;
    const p = questToPending(info);
    if (p) return this.upsertPending(p);
    this.dropPending(id);
    const r = questResult(info);
    if (r) this.addToList([r], false);
  }

  private onLucky(lb: Record<string, unknown>) {
    const p = luckyToPending(lb);
    if (p) return this.upsertPending(p);
    this.dropPending(`lb:${String(lb.luckybox_id ?? '')}`);
    const r = luckyResult(lb);
    if (r) this.addToList([r], false);
  }

  private onPlay(code: number, msg: Record<string, unknown>) {
    const pb = (msg.content as { playbox: Record<string, unknown> }).playbox;
    const id = `pb:${String(pb.playbox_id ?? '')}`;
    if (code === 251 || code === 252) {
      const p = playToPending(code === 252 ? { ...msg, content: { ...(msg.content as object), playbox: { ...pb, state: 2 } } } : msg);
      if (p) this.upsertPending(p);
      return;
    }
    const old = this.d.pending.find((x) => x.id === id);
    if (code === 256 || code === 254 || code === 255 || code === 257 || code === 258) this.dropPending(id);
    const result = playResultOf(code);
    if (result) {
      const base = old ?? playToPending(msg);
      if (base) this.addToList([{ id: `pr:${pb.playbox_id}`, kind: 'play', donorId: base.donorId, nickname: base.nickname, account: base.account, cash: base.cash, createdAt: Date.now(), title: base.kind === 'play' ? { choice: '객관식', initial: '초성', drawing: '그림' }[base.mode] : '', result }], false);
    }
  }

  private addPendingVideo(d: Donation, msg: Record<string, unknown>) {
    const time = d.server?.time ?? '';
    const id = `v:${time}`;
    this.videoRefs.set(id, { forward: String(msg.forward_data ?? ''), time, donation: d });
    this.upsertPending({ id, kind: 'video', donorId: d.donorId, nickname: d.nickname, account: d.account, cash: d.cash, createdAt: d.createdAt, title: d.title ?? '', platform: d.platform ?? 'Youtube', thumbnail: d.thumbnail ?? '', url: d.url ?? '', start: d.start, end: d.end, deadline: Infinity });
  }

  private addPendingDrawing(d: Donation, msg: Record<string, unknown>) {
    const time = d.server?.time ?? '';
    const id = `d:${time}`;
    const painting = (decodeReplayData(msg.replay_data)?.painting ?? {}) as { painting_title?: unknown; painting_info?: unknown };
    this.drawingRefs.set(id, { replayRaw: String(msg.replay_data ?? ''), time, info: String(painting.painting_info ?? ''), donation: d });
    this.upsertPending({ id, kind: 'drawing', donorId: d.donorId, nickname: d.nickname, account: d.account, cash: d.cash, createdAt: d.createdAt, title: String(painting.painting_title ?? d.title ?? ''), deadline: Infinity });
  }

  /** 그림 수락: painting/accept, 거절: painting/reject (p = replay_data 원본). 그다음 broadcast(p=time, s=1|2) */
  private async decideDrawing(id: string, allow: boolean) {
    const ref = this.drawingRefs.get(id);
    const card = this.d.pending.find((x) => x.id === id);
    this.dropPending(id);
    if (!ref) return;
    const ok = await this.pendingCall(allow ? '그림을 수락' : '그림을 거절', { method: 'POST', path: allow ? '/streamer/submit/painting/accept/{hash}' : '/streamer/submit/painting/reject/{hash}', form: { p: ref.replayRaw } });
    // 실패하면 카드를 되살려 다시 누를 수 있게 한다 (영상·그림은 목록 API가 없어 다시 받을 수 없다)
    if (!ok) return void (card && this.drawingRefs.has(id) && this.upsertPending(card));
    await this.pendingCall('그림 처리 결과를 알리', { method: 'POST', path: '/streamer/submit/alert/broadcast/{hash}', form: { p: ref.time, s: allow ? 1 : 2 } });
    this.drawingRefs.delete(id);
    this.addToList([ref.donation], false);
  }

  /** 다른 기기에서 영상·그림을 처리했으면 이 기기의 대기 항목도 끝낸다 */
  private onRemoteDecision(time: string) {
    for (const [id, refs] of [[`v:${time}`, this.videoRefs], [`d:${time}`, this.drawingRefs]] as const) {
      const ref = refs.get(id);
      if (!ref) continue;
      refs.delete(id);
      this.dropPending(id);
      this.addToList([ref.donation], false);
    }
  }

  async drawingStrokes(id: string): Promise<DrawingPoint[] | null> {
    const ref = this.drawingRefs.get(id);
    if (!ref?.info) return null;
    const text = await this.srv.fetchText(ref.info);
    if (!text) return null;
    try {
      const pts = JSON.parse(decompressFromBase64(text.trim()) || '[]');
      return Array.isArray(pts) ? pts : null;
    } catch {
      return null;
    }
  }

  setDrawingAutoplay(on: boolean) {
    this.touched('drawingAutoplay');
    this.set({ drawingAutoplay: on });
    void this.send({ name: 'switch', type: 'painting_autoplay', on }, () => this.set({ drawingAutoplay: !on }));
  }

  /** 대기 카드 요청: 실패하면 알리고 목록을 다시 받는다 */
  private async pendingCall(label: string, c: ServerCall, check?: (body: unknown) => string | null) {
    try {
      const body = await this.call(c);
      const err = check?.(body);
      if (err) throw new Error(err);
      return true;
    } catch (e) {
      this.fail(`${label}하지 못했습니다`, e);
      void this.loadPending();
      return false;
    }
  }

  acceptPending(id: string) {
    const p = this.d.pending.find((x) => x.id === id);
    if (!p) return;
    if (p.kind === 'quest') {
      void this.pendingCall('퀘스트를 수락', { method: 'POST', path: '/streamer/submit/quest/accept/{quest}', vars: { quest: id.slice(2) }, form: { hash: '{hash}' } });
      return;
    }
    if (p.kind === 'video') void this.decideVideo(id, true);
    if (p.kind === 'drawing') void this.decideDrawing(id, true);
  }

  rejectPending(id: string) {
    const p = this.d.pending.find((x) => x.id === id);
    if (!p) return;
    if (p.kind === 'quest') {
      this.dropPending(id);
      void this.pendingCall('퀘스트를 거절', { method: 'POST', path: '/streamer/submit/quest/reject/{quest}', vars: { quest: id.slice(2) }, form: { hash: '{hash}' } });
      return;
    }
    if (p.kind === 'video') void this.decideVideo(id, false);
    if (p.kind === 'drawing') void this.decideDrawing(id, false);
  }

  /** 영상 수락: forward(p=forward_data) / 거절: deny/{time}. 그다음 broadcast(p=time, s=1|2) */
  private async decideVideo(id: string, allow: boolean) {
    const ref = this.videoRefs.get(id);
    const card = this.d.pending.find((x) => x.id === id);
    this.dropPending(id);
    if (!ref) return;
    const first = allow
      ? await this.pendingCall('영상을 수락', { method: 'POST', path: '/streamer/submit/alert/forward/{hash}', form: { p: ref.forward } })
      : await this.pendingCall('영상을 거절', { method: 'POST', path: '/streamer/submit/alert/deny/{time}', vars: { time: ref.time }, form: {} });
    if (!first) return void (card && this.videoRefs.has(id) && this.upsertPending(card));
    await this.pendingCall('영상 처리 결과를 알리', { method: 'POST', path: '/streamer/submit/alert/broadcast/{hash}', form: { p: ref.time, s: allow ? 1 : 2 } });
    this.videoRefs.delete(id);
    this.addToList([ref.donation], false);
  }

  resolveQuest(id: string, success: boolean) {
    void this.pendingCall(success ? '퀘스트를 성공 처리' : '퀘스트를 실패 처리', {
      method: 'POST',
      path: '/streamer/submit/quest/finalize/{quest}',
      vars: { quest: id.slice(2) },
      form: { hash: '{hash}', quest_result: success ? 1 : 0 },
    });
  }

  /** 상자 번호는 1부터 */
  pickLuckyBox(id: string, box: number) {
    void this.pendingCall('럭키박스를 열', { method: 'POST', path: '/streamer/submit/luckybox/finalize/{box}', vars: { box: id.slice(3) }, form: { hash: '{hash}', box_num: box } });
  }

  startPlay(id: string) {
    void this.pendingCall(
      '플레이 도전을 시작',
      { method: 'POST', path: '/streamer/submit/playbox/accept/{play}?hash={hash}', vars: { play: id.slice(3) } },
      (b) => {
        const r = b as { code?: unknown; limit_time?: unknown } | null;
        if (Number(r?.code) === 406) return '이미 도전 중인 플레이입니다.';
        if (r && 'code' in r && Number(r.code) !== 200) return `응답 코드 ${String(r.code)}`;
        return null;
      },
    );
  }

  submitPlay(id: string, answer: string) {
    const p = this.d.pending.find((x) => x.id === id);
    if (!p || p.kind !== 'play') return;
    void this.pendingCall(
      '정답을 제출',
      { method: 'POST', path: '/streamer/submit/playbox/solve/{play}?hash={hash}&answer={answer}', vars: { play: id.slice(3), answer: playAnswer(p, answer) } },
      (b) => {
        const r = b as { code?: unknown } | null;
        if (Number(r?.code) === 404) return '이미 끝난 플레이입니다.';
        if (r && 'code' in r && Number(r.code) !== 200) return `응답 코드 ${String(r.code)}`;
        return null;
      },
    );
  }

  giveUpPlay(id: string) {
    void this.pendingCall('플레이를 포기', { method: 'POST', path: '/streamer/submit/playbox/giveup/{play}?hash={hash}', vars: { play: id.slice(3) } });
  }

  // ------------------------------------------------------------------ 게임 후원·치지직 이모지

  private async loadGames() {
    try {
      this.gameRecords = gamesFrom(await this.call({ method: 'POST', path: '/service/fetch/gamedonation/{hash}', form: {} }));
      this.set((s) => ({ donations: keepPerTab([...s.donations.filter((d) => d.kind !== 'game'), ...this.gameRecords]) }));
    } catch (e) {
      this.fail('게임 후원 목록을 받지 못했습니다', e);
    }
  }

  private async loadEmojis() {
    try {
      this.set({ emojis: chzzkEmojisFrom(await this.call({ method: 'GET', path: '/dapi/streamer/chzzk_get_emoji_packs/{hash}' })) });
    } catch {
      /* 이모지 없이 글자로 보여 준다 */
    }
  }

  // ------------------------------------------------------------------ 뽑기 (룰렛 v2)

  private async loadDraw() {
    try {
      const r = drawFromList(await this.call({ method: 'GET', path: '/streamer/fetch/roulette_v2/list/{hash}' }));
      this.drawRecords = r.records;
      this.set((s) => ({ drawBoards: r.boards, donations: keepPerTab([...s.donations.filter((d) => d.kind !== 'draw'), ...r.records]) }));
    } catch (e) {
      this.fail('뽑기 기록을 받지 못했습니다', e);
    }
  }

  completeDraws(ids: string[]) {
    const idx = ids.filter((i) => i.startsWith('rv2:')).map((i) => i.slice(4));
    if (!idx.length) return;
    this.set((s) => ({ donations: s.donations.map((d) => (ids.includes(d.id) ? { ...d, completed: true } : d)) }));
    void (async () => {
      try {
        await this.call({ method: 'POST', path: '/dapi/streamer/submit/roulette_v2/reward_check/{hash}', form: { target: idx.join(',') } });
      } catch (e) {
        this.fail('완료 처리하지 못했습니다', e);
      }
      await this.loadDraw();
    })();
  }

  async searchDraws(q: DrawSearchQuery): Promise<DrawSearchResult> {
    try {
      const body = await this.call({
        method: 'POST',
        path: '/dapi/streamer/submit/roulette_v2/search/{hash}',
        form: { hash: q.boardId === 'all' ? '' : q.boardId, category: DRAW_CATEGORY[q.field], from: q.from, to: q.to, keyword: q.keyword.trim() },
      });
      const r = drawFromList(body);
      return { items: r.records.sort((a, b) => b.createdAt - a.createdAt), overLimit: r.overLimit };
    } catch (e) {
      this.fail('뽑기 검색에 실패했습니다', e);
      return { items: [], overLimit: false };
    }
  }

  // ------------------------------------------------------------------ 투네애드

  private async loadAds() {
    try {
      this.set({ ads: adsFrom(await this.call({ method: 'GET', path: '/service/toonadlist/{hash}' })) });
    } catch (e) {
      this.fail('투네애드 목록을 받지 못했습니다', e);
    }
  }

  private onAd(raw: Record<string, unknown>, finished: boolean) {
    const ad = adFrom(finished ? { ...raw, data_type: 1 } : raw);
    if (!ad) return;
    this.set((s) => ({ ads: [ad, ...s.ads.filter((a) => a.id !== ad.id)] }));
  }

  private async adState(id: string, play: boolean) {
    const body = (await this.call({ method: 'POST', path: '/service/toonaad/manual/changed/state/{state}/{hash}', vars: { state: play ? 1 : 2 }, form: { hash: id } })) as { code?: unknown } | null;
    const code = Number(body?.code ?? 200);
    if (code !== 200) throw new Error(AD_ERROR[code] ?? (play ? '광고를 재생하지 못했습니다. 다시 시도해 주세요.' : '데이터 처리 중 문제가 발생했습니다.'));
  }

  playAd(id: string) {
    const ad = this.d.ads.find((a) => a.id === id);
    if (!ad || ad.playedAt) return;
    void (async () => {
      try {
        await this.adState(id, true);
        this.toast(`광고를 재생합니다: ${ad.title}`);
        this.set((s) => ({ ads: s.ads.map((a) => (a.id === id ? { ...a, playedAt: Date.now(), playable: false } : a)) }));
      } catch (e) {
        this.toast(errText(e), 'error', 4000);
      }
    })();
  }

  skipAd(id: string) {
    void (async () => {
      try {
        await this.adState(id, false);
        this.set((s) => ({ ads: s.ads.filter((a) => a.id !== id) }));
      } catch (e) {
        this.toast(errText(e), 'error', 4000);
      }
    })();
  }

  setAdAutoPlay(on: boolean) {
    this.set({ adAutoPlay: on });
    void (async () => {
      try {
        await this.call({ method: 'POST', path: '/dapi/streamer/toonaad/autoplay', form: { advertise_autoplay: on ? 1 : 0, hash: '{hash}' } });
        if (!on) this.toast('광고 수동 재생 모드로 전환되었습니다.');
      } catch (e) {
        this.set({ adAutoPlay: !on });
        this.fail('자동 재생 설정을 바꾸지 못했습니다', e);
      }
    })();
  }

  // ------------------------------------------------------------------ 크루 후원 (통합 API + 로그인 토큰)

  private crewCall(c: Omit<ServerCall, 'base'>) {
    return this.call({ ...c, base: 'api' }).then((body) => {
      const r = crewResult(body);
      if (r.status === 401) throw new Error('로그인이 만료되었습니다. 다시 로그인해 주세요.');
      if (r.status && r.status !== 200) throw new Error(`응답 코드 ${r.status}`);
      return r.result;
    });
  }

  private crewReady(action: boolean): boolean {
    if (this.info?.hasToken) return true;
    if (action || !this.crewNoTokenShown) {
      this.crewNoTokenShown = true;
      this.toast('크루 후원은 [투네이션 로그인]으로 연결해야 사용할 수 있습니다. (웹 리모컨 주소 연결에는 로그인 토큰이 없습니다)', 'error', 6000);
    }
    return false;
  }

  private async loadCrew() {
    if (!this.info?.hasToken) return;
    try {
      const [live, conf] = await Promise.all([
        this.crewCall({ method: 'GET', path: '/crewdonation/creator/stream/broadcast' }),
        this.crewCall({ method: 'GET', path: '/crewdonation/creator/conf' }),
      ]);
      this.crewLive = !!(live as { isLive?: unknown } | null)?.isLive;
      this.crewConf = (conf as Record<string, unknown> | null) ?? null;
      if (this.crewConf && 'isDonation' in this.crewConf) this.set((s) => ({ usage: { ...s.usage, crew: !!this.crewConf?.isDonation } }));
      await this.loadCrewManage();
      this.watchCrew();
    } catch (e) {
      this.fail('크루 후원 정보를 받지 못했습니다', e);
    }
  }

  /** 점수는 웹소켓으로 오지 않으므로 방송 중에는 15초마다 다시 받는다 */
  private watchCrew() {
    clearInterval(this.crewTimer);
    if (this.crewLive) this.crewTimer = setInterval(() => void this.loadCrewManage().catch((e) => this.fail('크루 후원 정보를 받지 못했습니다', e)), 15_000);
  }

  private async loadCrewManage() {
    const r = (await this.crewCall({ method: 'GET', path: '/crewdonation/creator/stream/manage' })) as { streamInfo?: Record<string, unknown> | null } | null;
    this.crewStream = r?.streamInfo ?? null;
    let crew: CrewState = crewFromManage(r, this.d.crew, this.crewLive);
    if (this.crewLive && this.crewStream?.streamId !== undefined) {
      try {
        const h = await this.crewCall({ method: 'GET', path: '/crewdonation/creator/stream/adjust/history/{stream}?pageNo=1&pageSize=100', vars: { stream: String(this.crewStream.streamId) } });
        crew = { ...crew, logs: crewLogsFrom(h, crew.members) };
      } catch {
        /* 내역 없이 둔다 */
      }
    }
    this.set({ crew });
  }

  startCrew() {
    if (!this.crewReady(true)) return;
    const blocks = startBlockers({ usageMaster: this.d.usageMaster, usageCrew: this.d.usage.crew, crew: this.d.crew });
    if (blocks.length) return this.toast(START_BLOCK_MESSAGE[blocks[0]], 'error');
    if (!this.crewStream) return this.toast('크리에이터 페이지 > 위젯 > 크루 후원에서 방송 정보를 먼저 설정해 주세요.', 'error', 5000);
    const members = this.d.crew.members.filter((m) => m.joined).map((m) => m.id);
    void (async () => {
      try {
        await this.crewCall({ method: 'POST', path: '/crewdonation/creator/stream/broadcast', json: crewStartBody(this.crewStream!, members) });
        this.crewLive = true;
        this.set((s) => ({ crew: { ...s.crew, liveSince: Date.now(), result: undefined, totalCash: 0, logs: [] } }));
        await this.loadCrewManage();
        this.watchCrew();
      } catch (e) {
        this.fail('크루 방송을 시작하지 못했습니다', e);
      }
    })();
  }

  endCrew() {
    if (!this.crewReady(true) || !isCrewLive(this.d.crew)) return;
    void this.finishCrew();
  }

  private async finishCrew() {
    try {
      const result = await this.crewCall({ method: 'DELETE', path: '/crewdonation/creator/stream/broadcast' });
      this.crewLive = false;
      this.watchCrew();
      this.set((s) => ({ crew: { ...s.crew, liveSince: undefined, result: crewEndResult(result, s.crew) } }));
      return true;
    } catch (e) {
      this.fail('크루 방송을 종료하지 못했습니다', e);
      return false;
    }
  }

  adjustCrew(memberId: string, field: 'score' | 'contribution', delta: number) {
    if (!this.crewReady(true)) return;
    const c = this.d.crew;
    const m = c.members.find((x) => x.id === memberId);
    if (!m || !isCrewLive(c) || !this.crewStream) return this.toast('방송 중에만 수정할 수 있습니다.', 'error');
    const check = validateManual(field, m[field], delta < 0 ? -1 : 1, String(Math.abs(delta)));
    if (!check.ok) return this.toast(check.error, 'error');
    void (async () => {
      try {
        await this.crewCall({
          method: 'PUT',
          path: '/crewdonation/creator/stream/adjust/{member}',
          vars: { member: memberId },
          json: { streamId: this.crewStream!.streamId, adjustTarget: field === 'score' ? 'SCORE' : 'CONTRIBUTION', adjustAmount: Math.abs(delta), type: delta < 0 ? 'MINUS' : 'PLUS' },
        });
        await this.loadCrewManage();
        this.toast('반영되었습니다.');
      } catch (e) {
        this.fail('점수를 수정하지 못했습니다', e);
      }
    })();
  }

  /** 크루 후원 켜기/끄기: 크루 설정(isDonation)을 바꾼다. 방송 중에 끄면 방송을 먼저 끝낸다 (화면에서 확인을 받는다) */
  private async switchCrew(on: boolean) {
    if (!this.crewReady(true)) return;
    this.set((s) => ({ usage: { ...s.usage, crew: on } }));
    try {
      if (!on && this.crewLive) {
        if (!(await this.finishCrew())) throw new Error('방송 종료 실패');
        await new Promise((r) => setTimeout(r, 500));
      }
      await this.crewCall({ method: 'PUT', path: '/crewdonation/creator/conf', json: crewConfBody(this.crewConf, on) });
      if (this.crewConf) this.crewConf = { ...this.crewConf, isDonation: on };
    } catch (e) {
      this.set((s) => ({ usage: { ...s.usage, crew: !on } }));
      this.fail('크루 후원 사용을 바꾸지 못했습니다', e);
    }
  }

  // ------------------------------------------------------------------ 기존 알림창 키 연동과 겹치지 않게

  setLiveStatus(live: RemoteData['live']) {
    this.set({ live });
  }
}

function emptyCrew(): CrewState {
  return { members: [], event: { on: false, score: 1, contribution: 1 }, goal: { on: false, score: 0 }, totalCash: 0, logs: [] };
}

function keepPerTab(items: Donation[]): Donation[] {
  const count = { all: 0, game: 0, draw: 0 };
  const kept: Donation[] = [];
  for (const d of [...items].sort((a, b) => b.createdAt - a.createdAt)) {
    const t = tabOf(d.kind);
    if (count[t] < LIST_LIMIT) {
      kept.push(d);
      count[t]++;
    }
  }
  return kept;
}

const accOf = (donorId: string) => (donorId.startsWith('acc:') ? donorId.slice(4) : '');
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
