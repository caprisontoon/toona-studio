// 위젯 설정 동기화 — 로그인한 투네이션 계정의 위젯·통합 알림창 설정과 스튜디오 설정(studioStore.widgetSettings)을 맞춘다.
// 규칙 (리모컨 서버 연동과 같은 원칙):
//  - 로그인하면 계정 설정을 받아 스튜디오에 넣는다 (계정이 기준. 크리에이터 페이지에서 바꾼 값이 그대로 보인다)
//  - 스튜디오에서 바꾸면 0.8초 뒤 한 번에 계정에 저장한다 (슬라이더를 끌 때마다 보내지 않게)
//  - 저장에 실패하면 이 PC 값은 그대로 두고 '저장 못 함'으로 표시한다 (설정 창에서 다시 시도)
//  - 로그아웃·계정이 바뀌면 세대 번호를 올려, 늦게 끝난 이전 계정의 응답은 버린다
//  - 서버 규칙(WIDGET_API)이 없는 위젯은 지금처럼 이 PC에만 저장한다
import { createStore } from '../../state/store';
import type { HttpResult, ServerCall } from '../../api/toonaServer';
import { WIDGET_API, webUrlFor, type WidgetApi } from '../../api/widgetSettings';
import type { WidgetKind, WidgetOptions } from '../store';

export type SyncState = 'local' | 'loading' | 'synced' | 'saving' | 'error';
export interface KindStatus {
  state: SyncState;
  /** 마지막으로 계정과 맞춘 시각 */
  at?: number;
  error?: string;
  /** 실패한 일: 받기(load)·저장(save) — [다시 시도]가 무엇을 다시 할지 */
  failed?: 'load' | 'save';
}

export interface SyncSnapshot {
  /** 지금 연결한 투네이션 서버 주소 (로그인 안 했으면 '') */
  host: string;
  connected: boolean;
  status: Partial<Record<WidgetKind, KindStatus>>;
}

export const syncStore = createStore<SyncSnapshot>({ host: '', connected: false, status: {} });

/** 위젯 하나의 동기화 상태 (서버 규칙이 없거나 로그인 전이면 'local') */
export function statusOf(s: SyncSnapshot, kind: WidgetKind, apis: Partial<Record<WidgetKind, WidgetApi>> = WIDGET_API): KindStatus {
  if (!s.connected || !apis[kind]) return { state: 'local' };
  return s.status[kind] ?? { state: 'loading' };
}

/** 크리에이터 페이지(웹에서 관리) 주소: 연결한 서버를 따라간다 */
export const widgetWebUrl = (prodUrl: string) => webUrlFor(prodUrl, syncStore.get().host || undefined);

export interface SyncDeps {
  call(c: ServerCall): Promise<HttpResult>;
  read(kind: WidgetKind): WidgetOptions;
  /** 계정에서 받은 값을 스튜디오에 넣는다 (이때의 변경은 다시 저장하지 않는다) */
  write(kind: WidgetKind, patch: Partial<WidgetOptions>): void;
  notify(message: string): void;
}

const ok = (r: HttpResult) => r.status >= 200 && r.status < 300;

export class WidgetSync {
  private gen = 0;
  private raw = new Map<WidgetKind, unknown>();
  /** 계정과 마지막으로 맞춘 값 (이 값과 같으면 저장하지 않는다) */
  private synced = new Map<WidgetKind, string>();
  private timers = new Map<WidgetKind, ReturnType<typeof setTimeout>>();
  private applying = false;

  constructor(
    private deps: SyncDeps,
    private apis: Partial<Record<WidgetKind, WidgetApi>> = WIDGET_API,
    private store = syncStore,
    private debounceMs = 800,
  ) {}

  private setStatus(kind: WidgetKind, st: KindStatus) {
    this.store.set((s) => ({ status: { ...s.status, [kind]: st } }));
  }

  private kinds(): WidgetKind[] {
    return Object.keys(this.apis) as WidgetKind[];
  }

  /** 로그인한 뒤: 서버 규칙이 있는 위젯의 설정을 모두 받는다 */
  async enter(host: string) {
    this.leave();
    const gen = ++this.gen;
    this.store.set({ host, connected: true, status: {} });
    await Promise.all(this.kinds().map((k) => this.load(k, gen)));
  }

  /** 로그아웃: 진행 중인 저장 예약을 버리고 상태를 비운다 */
  leave() {
    this.gen += 1;
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
    this.raw.clear();
    this.synced.clear();
    this.store.set({ host: '', connected: false, status: {} });
  }

  /** 설정 창의 [다시 받기] */
  reload(kind: WidgetKind) {
    if (this.store.get().connected) void this.load(kind, this.gen);
  }

  private async load(kind: WidgetKind, gen: number) {
    const api = this.apis[kind];
    if (!api) return;
    this.setStatus(kind, { state: 'loading' });
    try {
      const res = await this.deps.call({ method: api.load.method, base: api.load.base, path: api.load.path, form: api.load.form });
      if (gen !== this.gen) return;
      const patch = ok(res) ? api.fromServer(res.body) : null;
      if (!patch) throw new Error(ok(res) ? '설정 모양이 예상과 달라요' : `서버 응답 ${res.status}`);
      this.raw.set(kind, res.body);
      this.applying = true;
      try {
        this.deps.write(kind, patch);
      } finally {
        this.applying = false;
      }
      this.synced.set(kind, JSON.stringify(this.deps.read(kind)));
      this.setStatus(kind, { state: 'synced', at: Date.now() });
    } catch (e) {
      if (gen !== this.gen) return;
      this.setStatus(kind, { state: 'error', failed: 'load', error: `계정 설정을 받지 못했어요: ${(e as Error).message}` });
    }
  }

  /** 스튜디오에서 설정이 바뀌었을 때 (studioStore 구독에서 부른다) */
  changed(kind: WidgetKind) {
    if (this.applying || !this.store.get().connected || !this.apis[kind]) return;
    // 계정 설정을 아직 못 받았으면 저장하지 않는다 (받기 전 값으로 계정 설정을 덮지 않게)
    if (!this.synced.has(kind)) return;
    if (JSON.stringify(this.deps.read(kind)) === this.synced.get(kind)) {
      // 바꿨다가 되돌린 경우: 예약한 저장을 취소한다
      if (this.timers.has(kind)) {
        clearTimeout(this.timers.get(kind));
        this.timers.delete(kind);
        this.setStatus(kind, { state: 'synced', at: Date.now() });
      }
      return;
    }
    clearTimeout(this.timers.get(kind));
    this.setStatus(kind, { state: 'saving' });
    this.timers.set(
      kind,
      setTimeout(() => void this.save(kind, this.gen), this.debounceMs),
    );
  }

  /** 설정 창의 [다시 시도] */
  retry(kind: WidgetKind) {
    if (this.store.get().connected && this.synced.has(kind)) void this.save(kind, this.gen);
  }

  private async save(kind: WidgetKind, gen: number) {
    this.timers.delete(kind);
    const api = this.apis[kind];
    if (!api) return;
    const opts = this.deps.read(kind);
    const snapshot = JSON.stringify(opts);
    const body = api.toServer(opts, this.raw.get(kind));
    try {
      const res = await this.deps.call({
        method: api.save.method,
        base: api.save.base,
        path: api.save.path,
        ...(api.save.format === 'json' ? { json: body } : { form: body }),
      });
      if (gen !== this.gen) return;
      if (!ok(res) || (api.saved && !api.saved(res.body))) throw new Error(`서버 응답 ${res.status}`);
      this.synced.set(kind, snapshot);
      // 다음 저장 때 쓸 원본도 방금 보낸 값으로 (서버가 모르는 값 보존)
      this.raw.set(kind, body);
      // 저장하는 동안 또 바뀌었으면 '저장 중'을 유지한다 (예약된 저장이 이어서 보낸다)
      if (!this.timers.has(kind)) this.setStatus(kind, { state: 'synced', at: Date.now() });
    } catch (e) {
      if (gen !== this.gen) return;
      this.setStatus(kind, { state: 'error', failed: 'save', error: `계정에 저장하지 못했어요: ${(e as Error).message}` });
      this.deps.notify('위젯 설정을 투네이션 계정에 저장하지 못했어요. 이 PC에는 저장돼 있어요.');
    }
  }
}
