// 위젯 설정 동기화 — 로그인한 투네이션 계정의 위젯·통합 알림창 설정과 스튜디오 설정(studioStore.widgetSettings)을 맞춘다.
// 규칙 (리모컨 서버 연동과 같은 원칙):
//  - 로그인하면 계정 설정을 받아 스튜디오에 넣는다 (계정이 기준. 크리에이터 페이지에서 바꾼 값이 그대로 보인다)
//  - 스튜디오에서 바꾸면 0.8초 뒤 한 번에 계정에 저장한다 (슬라이더를 끌 때마다 보내지 않게)
//  - 저장 직전에 계정 설정을 다시 받아 그 위에 '바꾼 칸만' 덮는다 (그 사이 크리에이터 페이지에서 바꾼 값과 스튜디오가 모르는 값을 지키려고)
//  - 계정과 짝이 없는 칸(WidgetApi.keys에 없는 것)은 이 PC에만 저장한다
//  - 운영 서버에는 아직 저장하지 않고 받기만 한다 (canSaveTo)
//  - 저장에 실패하면 이 PC 값은 그대로 두고 '저장 못 함'으로 표시한다 (설정 창에서 다시 시도)
//  - 로그아웃·계정이 바뀌면 세대 번호를 올려, 늦게 끝난 이전 계정의 응답은 버린다
//  - 서버 규칙(WIDGET_API)이 없는 위젯은 지금처럼 이 PC에만 저장한다
import { createStore } from '../../state/store';
import type { HttpResult, ServerCall } from '../../api/toonaServer';
import { PRESET_GROUPS, WIDGET_API, groupCallOk, parsePresetGroups, switchGroupCall, type PresetGroup } from '../../api/widgetApis';
import { canSaveTo, saveCall, webUrlFor, type AlertPreset, type Conf, type WidgetApi } from '../../api/widgetSettings';
import type { WidgetKind, WidgetOptions } from '../store';

/** readonly = 받기만 하는 서버(운영). 바꾼 값은 이 PC에만 있다 */
export type SyncState = 'local' | 'loading' | 'synced' | 'saving' | 'readonly' | 'error';
export interface KindStatus {
  state: SyncState;
  /** 마지막으로 계정과 맞춘 시각 */
  at?: number;
  error?: string;
  /** 실패한 일: 받기(load)·저장(save) — [다시 시도]가 무엇을 다시 할지 */
  failed?: 'load' | 'save';
  /** 서버에 짝이 되는 값이 없어 계정에 못 보낸 칸이 있다 (이 PC에는 저장됨) */
  partial?: boolean;
}

export interface SyncSnapshot {
  /** 지금 연결한 투네이션 서버 주소 (로그인 안 했으면 '') */
  host: string;
  connected: boolean;
  status: Partial<Record<WidgetKind, KindStatus>>;
  /** 통합 알림창의 텍스트 후원 프리셋 그룹 (못 받았으면 빈 목록) */
  groups: PresetGroup[];
  /** 쓰는 그룹의 텍스트 후원 프리셋 목록과, 설정 창에서 고치고 있는 프리셋 */
  presets: AlertPreset[];
  preset: string;
}
const EMPTY: SyncSnapshot = { host: '', connected: false, status: {}, groups: [], presets: [], preset: '' };

export const syncStore = createStore<SyncSnapshot>(EMPTY);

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

/** 고치던 대상이 웹에서 바뀌어 저장할 곳이 없다 → [다시 시도]는 저장이 아니라 계정 설정을 새로 받는다 */
class StaleError extends Error {}

const ok = (r: HttpResult) => r.status >= 200 && r.status < 300;
type Apis = Partial<Record<WidgetKind, WidgetApi>>;

export class WidgetSync {
  private gen = 0;
  /** 계정과 마지막으로 맞춘 스튜디오 값 (이 값과 다른 칸만 저장한다) */
  private base = new Map<WidgetKind, WidgetOptions>();
  private timers = new Map<WidgetKind, ReturnType<typeof setTimeout>>();
  /** 저장 중인 위젯. 저장은 위젯마다 한 번에 하나씩 (먼저 보낸 저장이 나중 저장을 덮지 않게) */
  private saving = new Set<WidgetKind>();
  private applying = false;
  /** 조용히 다시 받는 중 (refresh) */
  private refreshing = false;

  constructor(
    private deps: SyncDeps,
    private apis: Apis = WIDGET_API,
    private store = syncStore,
    private debounceMs = 800,
  ) {}

  private setStatus(kind: WidgetKind, st: KindStatus) {
    this.store.set((s) => ({ status: { ...s.status, [kind]: st } }));
  }

  private setSynced(kind: WidgetKind, partial = false) {
    this.setStatus(kind, { state: canSaveTo(this.store.get().host) ? 'synced' : 'readonly', at: Date.now(), ...(partial ? { partial } : {}) });
  }

  private kinds(): WidgetKind[] {
    return Object.keys(this.apis) as WidgetKind[];
  }

  /** 위젯의 서버 규칙. 프리셋이 있는 위젯이면 고른 프리셋을 고치는 규칙 */
  private apiOf(kind: WidgetKind): WidgetApi | undefined {
    const api = this.apis[kind];
    const preset = this.store.get().preset;
    return api?.forPreset && preset ? api.forPreset(preset) : api;
  }

  /** 받은 설정의 프리셋 목록을 넣는다. 고르던 프리셋이 없어졌으면 1번으로 옮기고, 그 값을 모두 새로 받게 한다 */
  private setPresets(kind: WidgetKind, conf: Conf) {
    const list = this.apis[kind]?.presets?.(conf);
    if (!list) return;
    const s = this.store.get();
    const preset = list.some((p) => p.id === s.preset) ? s.preset : (list[0]?.id ?? '');
    if (preset !== s.preset && s.preset) this.base.delete(kind);
    if (preset !== s.preset || JSON.stringify(list) !== JSON.stringify(s.presets)) this.store.set({ presets: list, preset });
  }

  /** 계정과 짝이 있는 칸 중 마지막으로 맞춘 뒤 바뀐 것 */
  private changedKeys(kind: WidgetKind, opts = this.deps.read(kind)): string[] {
    const base = this.base.get(kind);
    return base ? this.apis[kind]!.keys.filter((k) => opts[k] !== base[k]) : [];
  }

  /** 계정에서 받은 값을 스튜디오에 넣는다 (이때의 변경은 저장하지 않는다) */
  private apply(kind: WidgetKind, patch: Partial<WidgetOptions>) {
    this.applying = true;
    try {
      this.deps.write(kind, patch);
    } finally {
      this.applying = false;
    }
  }

  /** 스튜디오에만 있는 값을 고른 칸 (알림 레이아웃 '글자만' 등). 계정에 못 보내므로 계정 값으로 덮지도 않는다 */
  private pcOnly(api: WidgetApi, opts: WidgetOptions, conf: Conf): string[] {
    return api.toServer(opts, conf, api.keys).skipped;
  }

  /** 로그인한 뒤: 서버 규칙이 있는 위젯의 설정을 모두 받는다 */
  async enter(host: string) {
    this.leave();
    const gen = ++this.gen;
    this.store.set({ ...EMPTY, host, connected: true });
    await Promise.all([...this.kinds().map((k) => this.load(k, gen)), ...(this.apis.toonAlert ? [this.loadGroups(gen)] : [])]);
  }

  /** 로그아웃: 진행 중인 저장 예약을 버리고 상태를 비운다 */
  leave() {
    this.gen += 1;
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
    this.saving.clear();
    this.base.clear();
    this.store.set(EMPTY);
  }

  /** 계정 설정 다시 받기 ([다시 시도], 위젯 설정 창을 열 때). 아직 계정에 못 보낸 칸은 덮지 않는다 */
  reload(kind: WidgetKind) {
    const st = this.store.get().status[kind];
    if (!this.store.get().connected || !this.apis[kind] || st?.state === 'loading' || st?.state === 'saving' || st?.failed === 'save') return;
    void this.load(kind, this.gen);
    if (kind === 'toonAlert') void this.loadGroups(this.gen);
  }

  private async loadGroups(gen: number) {
    try {
      const res = await this.deps.call({ ...PRESET_GROUPS });
      const groups = ok(res) ? parsePresetGroups(res.body) : null;
      if (gen === this.gen && groups && JSON.stringify(groups) !== JSON.stringify(this.store.get().groups)) this.store.set({ groups });
    } catch {
      /* 목록을 못 받으면 고르기 칸만 안 보인다 */
    }
  }

  /** 통합 알림창에서 쓸 프리셋 그룹 바꾸기 → 새 그룹의 설정을 받는다. 아직 저장하지 못한 값이 있으면 다른 그룹에 들어가지 않게 막는다 */
  async switchGroup(idx: number) {
    const gen = this.gen;
    if (this.store.get().status.toonAlert?.state !== 'synced' || !this.base.has('toonAlert')) return;
    this.setStatus('toonAlert', { state: 'loading' });
    try {
      const res = await this.deps.call(switchGroupCall(idx));
      if (gen !== this.gen) return;
      if (!ok(res) || !groupCallOk(res.body)) throw new Error('switch');
    } catch {
      if (gen !== this.gen) return;
      this.deps.notify('프리셋 그룹을 바꾸지 못했어요. 잠시 뒤 다시 해 주세요.');
    }
    // 다른 그룹의 프리셋이므로 1번부터 모두 새로 받는다
    this.base.delete('toonAlert');
    this.store.set({ preset: '' });
    // 실패했어도 서버에서 실제로 쓰는 그룹과 설정을 다시 받아 맞춘다
    await Promise.all([this.load('toonAlert', gen), this.loadGroups(gen)]);
  }

  /** 설정 창에서 고칠 프리셋 고르기. 저장 중이거나 못 한 값이 있으면 다른 프리셋에 섞이지 않게 막는다 */
  selectPreset(id: string) {
    const s = this.store.get();
    const state = s.status.toonAlert?.state;
    if (id === s.preset || !s.presets.some((p) => p.id === id) || (state !== 'synced' && state !== 'readonly')) return;
    this.base.delete('toonAlert');
    this.store.set({ preset: id });
    void this.load('toonAlert', this.gen);
  }

  /**
   * 조용히 다시 받기: 설정 창이 열려 있는 동안 몇 초마다 불러, 크리에이터 페이지에서 바꾼 값을 바로 보여 준다.
   * 상태 표시를 바꾸지 않고, 저장할 것이 있거나 바쁘면 건너뛴다. 실패해도 다음 차례에 다시 받으므로 알리지 않는다.
   */
  async refresh(kind: WidgetKind) {
    const api = this.apis[kind];
    const gen = this.gen;
    const preset = this.store.get().preset;
    const idle = () => {
      const state = this.store.get().status[kind]?.state;
      return gen === this.gen && preset === this.store.get().preset && this.base.has(kind) && (state === 'synced' || state === 'readonly') && !this.timers.has(kind) && !this.saving.has(kind);
    };
    if (!api || this.refreshing || !idle()) return;
    this.refreshing = true;
    try {
      const [conf] = await Promise.all([this.fetchConf(api), kind === 'toonAlert' ? this.loadGroups(gen) : null]);
      if (idle()) this.take(kind, conf);
    } catch {
      /* 다음 차례에 다시 받는다 */
    } finally {
      this.refreshing = false;
    }
  }

  /** 서버에서 지금 설정을 받는다 */
  private async fetchConf(api: WidgetApi) {
    const res = await this.deps.call({ ...api.load });
    if (!ok(res)) throw new Error(`서버 응답 ${res.status}`);
    const conf = api.parse(res.body);
    if (!conf) throw new Error('설정 모양이 예상과 달라요');
    return conf;
  }

  private async load(kind: WidgetKind, gen: number) {
    const api = this.apis[kind];
    if (!api) return;
    this.setStatus(kind, { state: 'loading' });
    try {
      const conf = await this.fetchConf(api);
      if (gen !== this.gen) return;
      this.take(kind, conf);
    } catch (e) {
      if (gen !== this.gen) return;
      this.setStatus(kind, { state: 'error', failed: 'load', error: `계정 설정을 받지 못했어요: ${(e as Error).message}` });
    }
  }

  /** 받은 계정 설정을 스튜디오에 넣고 '맞춤'으로 표시한다 */
  private take(kind: WidgetKind, conf: Conf) {
    this.setPresets(kind, conf);
    const api = this.apiOf(kind)!;
    const patch = api.fromServer(conf);
    const now = this.deps.read(kind);
    // 다시 받을 때: 아직 계정에 못 보낸 칸은 덮지 않는다 (로그인·프리셋 고르기 뒤 처음 받을 때는 계정이 기준이라 모두 덮는다)
    const mine = this.changedKeys(kind, now);
    const pcOnly = this.base.has(kind) ? this.pcOnly(api, now, conf) : [];
    this.base.set(kind, { ...now, ...omit(patch, pcOnly) } as WidgetOptions);
    const next = omit(patch, [...mine, ...pcOnly]);
    if (Object.keys(next).some((k) => next[k] !== now[k])) this.apply(kind, next);
    const st = this.store.get().status[kind];
    if ((st?.state !== 'synced' && st?.state !== 'readonly') || !!st.partial !== pcOnly.length > 0) this.setSynced(kind, pcOnly.length > 0);
    if (mine.length) this.changed(kind);
  }

  /** 스튜디오에서 설정이 바뀌었을 때 (studioStore 구독에서 부른다) */
  changed(kind: WidgetKind) {
    // 계정 설정을 아직 못 받았으면 저장하지 않는다 (받기 전 값으로 계정 설정을 덮지 않게)
    if (this.applying || !this.store.get().connected || !this.apis[kind] || !this.base.has(kind)) return;
    if (!canSaveTo(this.store.get().host)) return;
    const waiting = this.timers.has(kind);
    clearTimeout(this.timers.get(kind));
    this.timers.delete(kind);
    if (!this.changedKeys(kind).length) {
      // 바꿨다가 되돌린 경우: 예약한 저장을 취소한다. 저장이 이미 나갔으면 끝난 뒤에 다시 비교한다
      if (!this.saving.has(kind) && (waiting || this.store.get().status[kind]?.failed === 'save')) this.setSynced(kind);
      return;
    }
    // 받는 중이면 받기가 끝난 뒤(load) 바뀐 칸을 저장한다
    if (this.store.get().status[kind]?.state === 'loading') return;
    this.setStatus(kind, { state: 'saving' });
    this.timers.set(
      kind,
      setTimeout(() => void this.save(kind, this.gen), this.debounceMs),
    );
  }

  /** 설정 창의 [다시 시도] */
  retry(kind: WidgetKind) {
    if (this.store.get().connected && this.base.has(kind)) void this.save(kind, this.gen);
  }

  private async save(kind: WidgetKind, gen: number) {
    this.timers.delete(kind);
    const api = this.apiOf(kind);
    if (!api || this.saving.has(kind)) return; // 저장 중이면 끝난 뒤 이어서 보낸다
    const opts = this.deps.read(kind);
    const keys = this.changedKeys(kind, opts);
    this.saving.add(kind);
    this.setStatus(kind, { state: 'saving' });
    let done = false;
    try {
      const latest = await this.fetchConf(api);
      if (gen !== this.gen) return;
      const preset = this.store.get().preset;
      if (api.presets && preset && !api.presets(latest).some((p) => p.id === preset)) throw new StaleError('고른 프리셋이 웹에서 지워졌어요');
      const { conf, skipped } = api.toServer(opts, latest, keys);
      if (keys.length > skipped.length) {
        const ctx = api.context ? await this.deps.call({ ...api.context }) : null;
        if (gen !== this.gen) return;
        const vars = ctx && api.saveVars ? api.saveVars(ctx.body) : undefined;
        if (vars === null) throw new Error('저장할 프리셋 그룹을 찾지 못했어요');
        // 그 사이 웹에서 다른 그룹으로 바꿨으면 엉뚱한 프리셋을 덮지 않게 멈춘다
        const known = this.store.get().groups.find((g) => g.active)?.idx;
        if (vars && known !== undefined && vars.group !== known) throw new StaleError('웹에서 프리셋 그룹이 바뀌었어요');
        const res = await this.deps.call(saveCall(api, conf, vars));
        if (gen !== this.gen) return;
        if (!ok(res)) throw new Error(`서버 응답 ${res.status}`);
        if (api.saved && !api.saved(res.body)) throw new Error('서버가 저장을 받지 않았어요');
      }
      // 이번에 보내지 않은 칸은 방금 받은 계정 값으로 맞춘다 (크리에이터 페이지에서 바꾼 값). 보낸 칸은 쓰는 중일 수 있어 건드리지 않는다
      this.setPresets(kind, conf);
      const now = this.deps.read(kind);
      const fresh = api.fromServer(conf);
      const pcOnly = this.pcOnly(api, opts, conf);
      const others = omit(fresh, [...keys, ...pcOnly, ...Object.keys(fresh).filter((k) => now[k] !== opts[k])]);
      this.base.set(kind, { ...opts, ...others } as WidgetOptions);
      this.apply(kind, others);
      this.setSynced(kind, pcOnly.length > 0);
      done = true;
    } catch (e) {
      if (gen !== this.gen) return;
      const stale = e instanceof StaleError;
      if (stale) this.base.delete(kind);
      this.setStatus(kind, { state: 'error', failed: stale ? 'load' : 'save', error: `계정에 저장하지 못했어요: ${(e as Error).message}` });
      this.deps.notify('위젯 설정을 투네이션 계정에 저장하지 못했어요. 이 PC에는 저장돼 있어요.');
    } finally {
      if (gen === this.gen) this.saving.delete(kind);
    }
    // 저장하는 동안 또 바뀌었으면 이어서 저장한다
    if (done && this.changedKeys(kind).length) this.changed(kind);
  }
}

const omit = (o: Partial<WidgetOptions>, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k))) as Partial<WidgetOptions>;
